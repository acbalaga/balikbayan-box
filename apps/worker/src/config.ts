/**
 * Reads the Worker's secrets. A secret can arrive as plain text (Workers
 * Secrets, .dev.vars) or as a Secrets Store binding (an object with get()).
 * When something is wrong the reason is reported, never the value.
 */
import { isTestSecret } from "./turnstile.ts";

export type SecretValue = string | { get(): Promise<string> } | undefined | null;

export type ConfigProblem = "hmac_missing" | "hmac_too_short" | "hmac_unreadable" | "turnstile_missing" | "turnstile_test_key";

export const MIN_HMAC_LENGTH = 32;

export async function readSecret(v: unknown): Promise<string | null | "unreadable"> {
  if (v === undefined || v === null) return null;
  if (typeof v === "string") return v.trim();
  if (typeof v === "object" && typeof (v as { get?: unknown }).get === "function") {
    try {
      const s = await (v as { get(): Promise<unknown> }).get();
      return typeof s === "string" ? s.trim() : "unreadable";
    } catch {
      return "unreadable";
    }
  }
  return "unreadable";
}

export async function hmacKey(v: unknown): Promise<{ ok: true; key: string } | { ok: false; problem: ConfigProblem }> {
  const s = await readSecret(v);
  if (s === null || s === "") return { ok: false, problem: "hmac_missing" };
  if (s === "unreadable") return { ok: false, problem: "hmac_unreadable" };
  if (s.length < MIN_HMAC_LENGTH) return { ok: false, problem: "hmac_too_short" };
  return { ok: true, key: s };
}

export async function turnstileConfig(
  secretV: unknown,
  sitekeyV: unknown,
  localHost: boolean,
): Promise<{ ok: true; secret: string; sitekey: string } | { ok: false; problem: ConfigProblem }> {
  const secret = await readSecret(secretV);
  const sitekey = await readSecret(sitekeyV);
  if (!secret || secret === "unreadable" || !sitekey || sitekey === "unreadable") return { ok: false, problem: "turnstile_missing" };
  // Test secrets always pass; refuse them anywhere but a local dev server.
  if (isTestSecret(secret) && !localHost) return { ok: false, problem: "turnstile_test_key" };
  return { ok: true, secret, sitekey };
}
