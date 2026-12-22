import { describe, expect, it, vi } from "vitest";
import worker, { type Env } from "../src/index.ts";
import { TEST_SECRET_PASS, TEST_SITEKEY_PASS } from "../src/turnstile.ts";

/** Just enough D1 for the two INSERTs the submit path runs. */
function fakeDb() {
  const jtis = new Set<string>();
  const rows: unknown[][] = [];
  return {
    rows,
    prepare(sql: string) {
      return {
        bind(...args: unknown[]) {
          return {
            async run() {
              if (sql.startsWith("INSERT INTO tokens")) {
                const fresh = !jtis.has(args[0] as string);
                jtis.add(args[0] as string);
                return { meta: { changes: fresh ? 1 : 0 } };
              }
              rows.push(args);
              return { meta: { changes: 1 } };
            },
          };
        },
      };
    },
  };
}

function env(over: Partial<Env> = {}, limit = 10) {
  let calls = 0;
  const db = fakeDb();
  const e = {
    DB: db as unknown as D1Database,
    SUBMIT_LIMIT: { limit: async () => ({ success: ++calls <= limit }) } as RateLimit,
    TOKEN_HMAC_KEY: "local-dev-only-key-not-a-secret-0123456789",
    TURNSTILE_SECRET: TEST_SECRET_PASS,
    TURNSTILE_SITEKEY: TEST_SITEKEY_PASS,
    ASSETS: { fetch: async () => new Response(null, { status: 404 }) },
    ...over,
  } satisfies Env;
  return { e, db };
}

const call = (e: Env, path: string, init?: RequestInit, host = "127.0.0.1:8788") =>
  worker.fetch(new Request(`http://${host}${path}`, init) as Request<unknown, IncomingRequestCfProperties>, e, undefined as unknown as ExecutionContext);
const post = (body: string, type = "application/json"): RequestInit => ({ method: "POST", body, headers: { "Content-Type": type } });

describe("router", () => {
  it("issues seeds with strict, uncached headers", async () => {
    const { e } = env();
    const r = await call(e, "/api/seed?mode=free");
    expect(r.status).toBe(200);
    expect(r.headers.get("Cache-Control")).toBe("no-store");
    expect(r.headers.get("Content-Security-Policy")).toContain("default-src 'self'");
    expect(r.headers.get("X-Frame-Options")).toBe("DENY");
    const body = (await r.json()) as { token: string; seed: number; mode: string };
    expect(body.mode).toBe("free");
    expect(Number.isInteger(body.seed)).toBe(true);
  });

  it("rejects bad modes and wrong methods", async () => {
    const { e } = env();
    expect((await call(e, "/api/seed")).status).toBe(400);
    expect((await call(e, "/api/seed?mode=easy")).status).toBe(400);
    expect((await call(e, "/api/seed?mode=free", { method: "POST" })).status).toBe(405);
    expect((await call(e, "/api/result")).status).toBe(405);
    expect((await call(e, "/api/anything")).status).toBe(404);
  });

  it("rate-limits submits before reading the body", async () => {
    const { e } = env({}, 2);
    expect((await call(e, "/api/result", post("{}"))).status).toBe(400);
    expect((await call(e, "/api/result", post("{}"))).status).toBe(400);
    const r = await call(e, "/api/result", post("{}"));
    expect(r.status).toBe(429);
    expect(r.headers.get("Retry-After")).toBe("60");
  });

  it("wants JSON under 16 KB", async () => {
    const { e } = env();
    expect((await call(e, "/api/result", post("{}", "text/plain"))).status).toBe(415);
    expect((await call(e, "/api/result", post("x".repeat(16 * 1024 + 1)))).status).toBe(413);
  });

  it("refuses Turnstile test secrets anywhere but localhost", async () => {
    const { e } = env({ TOKEN_HMAC_KEY: "k".repeat(48) });
    const r = await call(e, "/api/result", post("{}"), "balikbayan-box.example.workers.dev");
    expect(r.status).toBe(503);
    expect(await r.json()).toEqual({ error: "not_configured", problem: "turnstile_test_key" });
    // Seeds still work, so the game stays playable while Turnstile is set up.
    expect((await call(e, "/api/seed?mode=daily", undefined, "balikbayan-box.example.workers.dev")).status).toBe(200);
  });

  it("refuses the published dev HMAC key anywhere but localhost", async () => {
    const { e } = env();
    expect((await call(e, "/api/seed?mode=daily")).status).toBe(200);
    for (const [path, init] of [["/api/seed?mode=daily", undefined], ["/api/result", post("{}")]] as const) {
      const r = await call(e, path, init, "box.example.com");
      expect(r.status).toBe(503);
      expect(await r.json()).toEqual({ error: "not_configured", problem: "hmac_dev_key" });
    }
  });

  it("rate-limits an IPv6 connection by its /64", async () => {
    const keys: string[] = [];
    const { e } = env({ SUBMIT_LIMIT: { limit: async ({ key }: { key: string }) => (keys.push(key), { success: true }) } as RateLimit });
    for (const ip of ["2001:db8:1:2::1", "2001:db8:1:2:aaaa::9"]) {
      await call(e, "/api/result", { ...post("{}"), headers: { "Content-Type": "application/json", "CF-Connecting-IP": ip } });
    }
    expect(keys).toEqual(["2001:db8:1:2::/64", "2001:db8:1:2::/64"]);
  });

  it("refuses to run without a proper HMAC key, and says which check failed", async () => {
    const { e } = env({ TOKEN_HMAC_KEY: "short" });
    const r = await call(e, "/api/seed?mode=daily");
    expect(r.status).toBe(503);
    expect(await r.json()).toEqual({ error: "not_configured", problem: "hmac_too_short" });
    expect((await call(e, "/api/result", post("{}"))).status).toBe(503);
    const missing = await call(env({ TOKEN_HMAC_KEY: undefined }).e, "/api/seed?mode=daily");
    expect(await missing.json()).toEqual({ error: "not_configured", problem: "hmac_missing" });
  });

  it("works with keys from a Secrets Store binding", async () => {
    const { e } = env({ TOKEN_HMAC_KEY: { get: async () => "local-dev-only-key-not-a-secret-0123456789" } });
    const r = await call(e, "/api/seed?mode=free");
    expect(r.status).toBe(200);
  });

  it("round-trips a real run: seed, play log, verified result stored", async () => {
    const { e, db } = env();
    const seed = (await (await call(e, "/api/seed?mode=free")).json()) as { token: string; seed: number };
    // Seal straight away after the 20 s minimum would be "too_fast" right now,
    // so this checks the error path; the full happy path is in submit.test.ts.
    const r = await call(e, "/api/result", post(JSON.stringify({ token: seed.token, turnstile: "XXXX.DUMMY.TOKEN.XXXX", events: [{ t: 20_000, op: "seal" }] })));
    expect(r.status).toBe(400);
    expect(await r.json()).toEqual({ error: "too_fast" });
    expect(db.rows).toHaveLength(0);
  });

  it("names a database failure with a short code, never the driver's message", async () => {
    const submitAfter25s = async (over: Partial<Env>) => {
      const { e } = env(over);
      const seed = (await (await call(e, "/api/seed?mode=free")).json()) as { token: string };
      const now = Date.now();
      const spy = vi.spyOn(Date, "now").mockReturnValue(now + 25_000);
      try {
        const r = await call(e, "/api/result", post(JSON.stringify({ token: seed.token, turnstile: "XXXX.DUMMY.TOKEN.XXXX", events: [{ t: 20_000, op: "seal" }] })));
        return { status: r.status, body: await r.json() };
      } finally {
        spy.mockRestore();
      }
    };
    const throwing = (msg: string) =>
      ({ prepare: () => ({ bind: () => ({ run: async () => { throw new Error(msg); } }) }) }) as unknown as D1Database;

    expect(await submitAfter25s({ DB: throwing("D1_ERROR: no such table: tokens: SQLITE_ERROR") })).toEqual({ status: 500, body: { error: "db_schema" } });
    expect(await submitAfter25s({ DB: throwing("D1_ERROR: network lost") })).toEqual({ status: 500, body: { error: "db" } });
    expect(await submitAfter25s({ DB: undefined as unknown as D1Database })).toEqual({ status: 500, body: { error: "db_unbound" } });
  });
});
