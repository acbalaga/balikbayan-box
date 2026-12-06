/**
 * Turnstile siteverify. Cloudflare's published test secrets are answered
 * locally (they always pass or always fail at Cloudflare too), so local dev
 * and CI never depend on reaching Cloudflare. The router refuses the test
 * secrets on any non-local host, so a forgotten production secret fails loud.
 */

export const TEST_SECRET_PASS = "1x0000000000000000000000000000000AA";
export const TEST_SECRET_FAIL = "2x0000000000000000000000000000000AA";
export const TEST_SITEKEY_PASS = "1x00000000000000000000AA";
export const ACTION = "submit";

const VERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

export function isTestSecret(secret: string): boolean {
  return secret === TEST_SECRET_PASS || secret === TEST_SECRET_FAIL;
}

export async function verifyTurnstile(secret: string, response: string, hostname: string): Promise<boolean> {
  if (secret === TEST_SECRET_PASS) return true;
  if (secret === TEST_SECRET_FAIL) return false;
  const body = new FormData();
  body.append("secret", secret);
  body.append("response", response);
  // No remoteip: the spec keeps IPs out of everything except the rate limiter.
  try {
    const r = await fetch(VERIFY_URL, { method: "POST", body, signal: AbortSignal.timeout(8000) });
    if (!r.ok) return false;
    const out = (await r.json()) as { success?: unknown; hostname?: unknown; action?: unknown };
    return out.success === true && out.hostname === hostname && out.action === ACTION;
  } catch {
    return false;
  }
}
