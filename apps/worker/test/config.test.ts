import { describe, expect, it } from "vitest";
import { hmacKey, turnstileConfig } from "../src/config.ts";
import { TEST_SECRET_PASS, TEST_SITEKEY_PASS } from "../src/turnstile.ts";

const LONG = "x".repeat(40);
const store = (v: string) => ({ get: async () => v });

describe("HMAC key config", () => {
  it("accepts a plain-text secret of 32+ characters", async () => {
    expect(await hmacKey(LONG)).toEqual({ ok: true, key: LONG });
  });
  it("accepts a Secrets Store binding", async () => {
    expect(await hmacKey(store(LONG))).toEqual({ ok: true, key: LONG });
  });
  it("ignores surrounding whitespace pasted with the value", async () => {
    expect(await hmacKey(`  ${LONG}\n`)).toEqual({ ok: true, key: LONG });
  });
  it("says why it refuses, without the value", async () => {
    expect(await hmacKey(undefined)).toEqual({ ok: false, problem: "hmac_missing" });
    expect(await hmacKey("   ")).toEqual({ ok: false, problem: "hmac_missing" });
    expect(await hmacKey("short")).toEqual({ ok: false, problem: "hmac_too_short" });
    expect(await hmacKey(store("short"))).toEqual({ ok: false, problem: "hmac_too_short" });
    expect(await hmacKey({ get: async () => { throw new Error("no access"); } })).toEqual({ ok: false, problem: "hmac_unreadable" });
    expect(await hmacKey(42)).toEqual({ ok: false, problem: "hmac_unreadable" });
  });
});

describe("Turnstile config", () => {
  it("needs both keys", async () => {
    expect(await turnstileConfig(undefined, "site", false)).toEqual({ ok: false, problem: "turnstile_missing" });
    expect(await turnstileConfig("secret", undefined, false)).toEqual({ ok: false, problem: "turnstile_missing" });
    expect(await turnstileConfig(store("secret"), store("site"), false)).toEqual({ ok: true, secret: "secret", sitekey: "site" });
  });
  it("allows the test keys only on localhost", async () => {
    expect((await turnstileConfig(TEST_SECRET_PASS, TEST_SITEKEY_PASS, true)).ok).toBe(true);
    expect(await turnstileConfig(TEST_SECRET_PASS, TEST_SITEKEY_PASS, false)).toEqual({ ok: false, problem: "turnstile_test_key" });
  });
});
