import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { DEV_HMAC_KEY, hmacKey, turnstileConfig } from "../src/config.ts";
import { TEST_SECRET_PASS, TEST_SITEKEY_PASS } from "../src/turnstile.ts";

const LONG = "x".repeat(40);
const store = (v: string) => ({ get: async () => v });

describe("HMAC key config", () => {
  it("accepts a plain-text secret of 32+ characters", async () => {
    expect(await hmacKey(LONG, false)).toEqual({ ok: true, key: LONG });
  });
  it("accepts a Secrets Store binding", async () => {
    expect(await hmacKey(store(LONG), false)).toEqual({ ok: true, key: LONG });
  });
  it("ignores surrounding whitespace pasted with the value", async () => {
    expect(await hmacKey(`  ${LONG}\n`, false)).toEqual({ ok: true, key: LONG });
  });
  it("says why it refuses, without the value", async () => {
    expect(await hmacKey(undefined, false)).toEqual({ ok: false, problem: "hmac_missing" });
    expect(await hmacKey("   ", false)).toEqual({ ok: false, problem: "hmac_missing" });
    expect(await hmacKey("short", false)).toEqual({ ok: false, problem: "hmac_too_short" });
    expect(await hmacKey(store("short"), false)).toEqual({ ok: false, problem: "hmac_too_short" });
    expect(await hmacKey({ get: async () => { throw new Error("no access"); } }, false)).toEqual({ ok: false, problem: "hmac_unreadable" });
    expect(await hmacKey(42, false)).toEqual({ ok: false, problem: "hmac_unreadable" });
  });
});

describe("published dev HMAC key", () => {
  it("is the one in .dev.vars.example", () => {
    const example = readFileSync(new URL("../.dev.vars.example", import.meta.url).pathname, "utf8");
    expect(example).toContain(`TOKEN_HMAC_KEY=${DEV_HMAC_KEY}\n`);
  });
  it("works only on localhost", async () => {
    expect((await hmacKey(DEV_HMAC_KEY, true)).ok).toBe(true);
    expect(await hmacKey(DEV_HMAC_KEY, false)).toEqual({ ok: false, problem: "hmac_dev_key" });
    expect(await hmacKey(store(` ${DEV_HMAC_KEY}\n`), false)).toEqual({ ok: false, problem: "hmac_dev_key" });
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
