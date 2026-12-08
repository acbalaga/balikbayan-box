/**
 * Scripted attacks against the real Worker and local D1 (spec, Security:
 * forged token, replayed token, tampered log, oversized payload).
 * API only, so it runs once (desktop project).
 */
import { expect, test, type APIRequestContext } from "@playwright/test";

test.skip(({ browserName, isMobile }) => isMobile || browserName !== "chromium", "API tests run once");

const TURNSTILE_TEST = "XXXX.DUMMY.TOKEN.XXXX";
interface Ticket {
  token: string;
  seed: number;
}

async function ticket(request: APIRequestContext, mode = "free"): Promise<Ticket> {
  const r = await request.get(`/api/seed?mode=${mode}`);
  expect(r.status()).toBe(200);
  return (await r.json()) as Ticket;
}

// wrangler dev passes CF-Connecting-IP through, so each test gets its own rate
// limit key and doesn't eat the browser tests' budget. (In production Cloudflare
// sets this header itself; a client cannot choose it.)
const submit = (request: APIRequestContext, body: unknown, contentType = "application/json", ip = "10.66.0.1") =>
  request.post("/api/result", {
    data: typeof body === "string" ? body : JSON.stringify(body),
    headers: { "Content-Type": contentType, "CF-Connecting-IP": ip },
  });

const b64 = (s: string) => Buffer.from(s).toString("base64url");
const unb64 = (s: string) => Buffer.from(s, "base64url").toString();

test("forged, reused, tampered and oversized submissions are rejected", async ({ request }) => {
  test.setTimeout(60_000);
  const honest = await ticket(request);
  const forgedBase = await ticket(request);
  const tamperBase = await ticket(request);
  // A legal run must last 20 s, and the server checks that much real time passed.
  await new Promise((r) => setTimeout(r, 20_500));
  const sealOnly = [{ t: 20_000, op: "seal" }];

  // Honest run: accepted once.
  const ok = await submit(request, { token: honest.token, turnstile: TURNSTILE_TEST, events: sealOnly });
  expect(ok.status()).toBe(200);
  const okBody = (await ok.json()) as { id: string; result: { seed: number; score: number } };
  expect(okBody.id).toMatch(/^[A-Za-z0-9]{10}$/);
  expect(okBody.result.seed).toBe(honest.seed);

  // Replayed token.
  const again = await submit(request, { token: honest.token, turnstile: TURNSTILE_TEST, events: sealOnly });
  expect(again.status()).toBe(409);
  expect(await again.json()).toEqual({ error: "token_used" });

  // Forged token: choose an easier seed, keep the old signature.
  const [body, sig] = forgedBase.token.split(".") as [string, string];
  const p = JSON.parse(unb64(body));
  p.seed = 1;
  const forged = await submit(request, { token: `${b64(JSON.stringify(p))}.${sig}`, turnstile: TURNSTILE_TEST, events: sealOnly });
  expect(forged.status()).toBe(403);
  expect(await forged.json()).toEqual({ error: "bad_token" });
  // Unsigned token.
  expect((await submit(request, { token: `${body}.${"A".repeat(43)}`, turnstile: TURNSTILE_TEST, events: sealOnly })).status()).toBe(403);

  // Tampered logs: an item that isn't in the tray, an out-of-box position, a score smuggled in.
  for (const events of [
    [{ t: 1000, op: "place", id: 999, x: 0, z: 0, rot: 0, tip: false }, { t: 20_000, op: "seal" }],
    [{ t: 1000, op: "place", id: 0, x: 40, z: 0, rot: 0, tip: false }, { t: 20_000, op: "seal" }],
    [{ t: 20_000, op: "seal", score: 1000 }],
  ]) {
    const r = await submit(request, { token: tamperBase.token, turnstile: TURNSTILE_TEST, events });
    expect(r.status()).toBe(400);
  }
  // The rejected attempts did not burn the token.
  expect((await submit(request, { token: tamperBase.token, turnstile: TURNSTILE_TEST, events: sealOnly })).status()).toBe(200);

  // Score or seed in the body.
  expect((await submit(request, { token: forgedBase.token, turnstile: TURNSTILE_TEST, events: sealOnly, seed: 1 })).status()).toBe(400);

  // Oversized and wrong type.
  // (A second address: this test already sent 10 submits from the first.)
  const ip = "10.66.0.4";
  expect((await submit(request, "x".repeat(17 * 1024), "application/json", ip)).status()).toBe(413);
  expect((await submit(request, "{}", "text/plain", ip)).status()).toBe(415);
  expect((await submit(request, "{not json", "application/json", ip)).status()).toBe(400);
});

test("more than 10 submits a minute from one address are refused", async ({ request }) => {
  const codes: number[] = [];
  for (let i = 0; i < 11; i++) codes.push((await submit(request, "{}", "application/json", "10.66.0.2")).status());
  expect(codes.slice(0, 10).every((c) => c === 400)).toBe(true);
  expect(codes[10]).toBe(429);
  // Another address is unaffected.
  expect((await submit(request, "{}", "application/json", "10.66.0.3")).status()).toBe(400);
});

test("API responses carry the security headers and are never cached", async ({ request }) => {
  const r = await request.get("/api/seed?mode=daily");
  const h = r.headers();
  expect(h["cache-control"]).toBe("no-store");
  expect(h["content-security-policy"]).toContain("frame-ancestors 'none'");
  expect(h["x-content-type-options"]).toBe("nosniff");
  expect(h["x-frame-options"]).toBe("DENY");
  expect(h["referrer-policy"]).toBe("strict-origin-when-cross-origin");
});

test("result pages: bad ids never reach the database, wrong methods are refused, headers are strict", async ({ request }) => {
  for (const bad of ["x", "AbCdEf12345", "%27%20OR%201%3D1--", "..%2F..%2Fetc", "A".repeat(4000)]) {
    const r = await request.get(`/r/${bad}`);
    expect(r.status(), bad).toBe(404);
    expect(r.headers()["content-type"]).toContain("text/html");
  }
  const missing = await request.get("/r/Zzzzzzzzz9");
  expect(missing.status()).toBe(404);
  expect(missing.headers()["content-security-policy"]).toContain("script-src 'none'");
  expect(missing.headers()["strict-transport-security"]).toContain("max-age=63072000");
  expect((await request.post("/r/Zzzzzzzzz9")).status()).toBe(405);
});

test("preview cards: bad ids 404, the card's raw parts are not served, wrong methods are refused", async ({ request }) => {
  for (const bad of ["x.png", "AbCdEf12345.png", "%27%20OR%201%3D1--.png", "Zzzzzzzzz9.jpg", `${"A".repeat(4000)}.png`]) {
    expect((await request.get(`/og/${bad}`)).status(), bad).toBe(404);
  }
  // The pre-built bands are in the static assets, but only the Worker reads them.
  for (const part of ["top-tokyo.bin", "title-pro.bin", "glyphs.bin"]) {
    expect((await request.get(`/og/${part}`)).status(), part).toBe(404);
  }
  expect((await request.get("/og/Zzzzzzzzz9.png")).status()).toBe(404);
  expect((await request.post("/og/Zzzzzzzzz9.png")).status()).toBe(405);
});

test("static pages carry HSTS and the strict headers", async ({ request }) => {
  for (const path of ["/", "/privacy.html"]) {
    const h = (await request.get(path)).headers();
    expect(h["strict-transport-security"], path).toContain("max-age=63072000");
    expect(h["content-security-policy"], path).toContain("frame-ancestors 'none'");
  }
});
