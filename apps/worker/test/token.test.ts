import { describe, expect, it } from "vitest";
import { b64url, importKey, newJti, signToken, TOKEN_TTL_MS, unb64url, verifyToken, type TokenPayload } from "../src/token.ts";

const KEY = "test-key-0123456789-0123456789-0123456789";
const NOW = 1_800_000_000_000;
const payload = (over: Partial<TokenPayload> = {}): TokenPayload => ({ v: 1, jti: newJti(), seed: 12345, mode: "free", iat: NOW, ...over });

describe("seed tokens", () => {
  it("round-trips", async () => {
    const key = await importKey(KEY);
    const p = payload();
    const t = await signToken(key, p);
    expect(await verifyToken(key, t, NOW + 1000)).toEqual({ ok: true, payload: p });
  });

  it("refuses short keys", async () => {
    await expect(importKey("short")).rejects.toThrow();
  });

  it("rejects a changed seed with the old signature", async () => {
    const key = await importKey(KEY);
    const t = await signToken(key, payload());
    const [body, sig] = t.split(".") as [string, string];
    const p = JSON.parse(new TextDecoder().decode(unb64url(body)));
    p.seed = 1;
    const forged = `${b64url(new TextEncoder().encode(JSON.stringify(p)))}.${sig}`;
    expect(await verifyToken(key, forged, NOW)).toEqual({ ok: false, reason: "bad_token" });
  });

  it("rejects a token signed with another key", async () => {
    const t = await signToken(await importKey(KEY + "x"), payload());
    expect(await verifyToken(await importKey(KEY), t, NOW)).toEqual({ ok: false, reason: "bad_token" });
  });

  it("rejects a flipped signature character", async () => {
    const key = await importKey(KEY);
    const t = await signToken(key, payload());
    const flipped = t.slice(0, -2) + (t.at(-2) === "A" ? "B" : "A") + t.at(-1);
    expect((await verifyToken(key, flipped, NOW)).ok).toBe(false);
  });

  it("expires after 15 minutes, not before", async () => {
    const key = await importKey(KEY);
    const t = await signToken(key, payload());
    expect((await verifyToken(key, t, NOW + TOKEN_TTL_MS)).ok).toBe(true);
    expect(await verifyToken(key, t, NOW + TOKEN_TTL_MS + 1)).toEqual({ ok: false, reason: "expired" });
  });

  it("rejects a token issued in the future", async () => {
    const key = await importKey(KEY);
    const t = await signToken(key, payload({ iat: NOW + 5 * 60_000 }));
    expect((await verifyToken(key, t, NOW)).ok).toBe(false);
  });

  it("rejects a validly signed payload with the wrong shape", async () => {
    const key = await importKey(KEY);
    const bad = await signToken(key, { ...payload(), extra: 1 } as unknown as TokenPayload);
    expect((await verifyToken(key, bad, NOW)).ok).toBe(false);
    const neg = await signToken(key, payload({ seed: -1 }));
    expect((await verifyToken(key, neg, NOW)).ok).toBe(false);
  });

  it("rejects junk", async () => {
    const key = await importKey(KEY);
    for (const junk of ["", "a.b", "x".repeat(300), "....", "abc.def.ghi"]) {
      expect((await verifyToken(key, junk, NOW)).ok).toBe(false);
    }
  });
});
