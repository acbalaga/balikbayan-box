/**
 * Signed seed tokens: base64url(payload) "." base64url(HMAC-SHA256(payload)).
 * The client can read the seed (it needs it to build the pile) but cannot
 * choose or change it. Single use is enforced by the store, not here.
 */
import * as v from "valibot";

export type Mode = "daily" | "free";

export interface TokenPayload {
  readonly v: 1;
  readonly jti: string;
  readonly seed: number;
  readonly mode: Mode;
  /** Issued at, ms since epoch (server clock). */
  readonly iat: number;
}

export const TOKEN_TTL_MS = 15 * 60_000;
export const TOKEN_RE = /^[A-Za-z0-9_-]{20,200}\.[A-Za-z0-9_-]{43}$/;

const PayloadSchema = v.strictObject({
  v: v.literal(1),
  jti: v.pipe(v.string(), v.regex(/^[A-Za-z0-9_-]{22}$/)),
  seed: v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(0xffffffff)),
  mode: v.picklist(["daily", "free"]),
  iat: v.pipe(v.number(), v.integer(), v.minValue(0)),
});

const enc = new TextEncoder();
const dec = new TextDecoder();

export function b64url(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function unb64url(s: string): Uint8Array {
  const pad = s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4);
  const bin = atob(pad);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function randomBytes(n: number): Uint8Array {
  const a = new Uint8Array(n);
  crypto.getRandomValues(a);
  return a;
}

export function newJti(): string {
  return b64url(randomBytes(16));
}

/** The HMAC key from the TOKEN_HMAC_KEY secret. Refuses short keys. */
export async function importKey(secret: string): Promise<CryptoKey> {
  if (secret.length < 32) throw new Error("TOKEN_HMAC_KEY must be at least 32 characters");
  return crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
}

export async function signToken(key: CryptoKey, p: TokenPayload): Promise<string> {
  const body = b64url(enc.encode(JSON.stringify(p)));
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", key, enc.encode(body)));
  return `${body}.${b64url(sig)}`;
}

export type VerifyResult = { ok: true; payload: TokenPayload } | { ok: false; reason: "bad_token" | "expired" };

export async function verifyToken(key: CryptoKey, token: string, now: number): Promise<VerifyResult> {
  if (!TOKEN_RE.test(token)) return { ok: false, reason: "bad_token" };
  const [body, sig] = token.split(".") as [string, string];
  let good: boolean;
  try {
    // subtle.verify compares in constant time.
    good = await crypto.subtle.verify("HMAC", key, unb64url(sig), enc.encode(body));
  } catch {
    return { ok: false, reason: "bad_token" };
  }
  if (!good) return { ok: false, reason: "bad_token" };
  let raw: unknown;
  try {
    raw = JSON.parse(dec.decode(unb64url(body)));
  } catch {
    return { ok: false, reason: "bad_token" };
  }
  const parsed = v.safeParse(PayloadSchema, raw);
  if (!parsed.success) return { ok: false, reason: "bad_token" };
  const p = parsed.output;
  if (p.iat > now + 60_000) return { ok: false, reason: "bad_token" };
  if (now - p.iat > TOKEN_TTL_MS) return { ok: false, reason: "expired" };
  return { ok: true, payload: p };
}
