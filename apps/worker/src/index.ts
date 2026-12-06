/**
 * The game's Worker. Static assets are served before this script runs; only
 * /api/* reaches it (run_worker_first in wrangler.jsonc).
 */
import * as v from "valibot";
import { dailySeed } from "@balikbayan/core";
import { readCapped } from "./body.ts";
import { manilaDate, MAX_BODY_BYTES, newResultId } from "./util.ts";
import { json } from "./headers.ts";
import { ModeSchema } from "./schema.ts";
import { claimToken, purgeExpired, saveResult } from "./store.ts";
import { submit } from "./submit.ts";
import { importKey, newJti, randomBytes, signToken, TOKEN_TTL_MS, type Mode } from "./token.ts";
import { isTestSecret, verifyTurnstile } from "./turnstile.ts";

export interface Env {
  DB: D1Database;
  SUBMIT_LIMIT: RateLimit;
  TOKEN_HMAC_KEY: string;
  TURNSTILE_SECRET: string;
  TURNSTILE_SITEKEY: string;
}

function isLocal(hostname: string): boolean {
  return hostname === "localhost" || hostname === "127.0.0.1" || hostname === "[::1]";
}

/** Seeds need only the HMAC key, so the game stays playable while Turnstile is being set up. */
function canIssue(env: Env): boolean {
  return typeof env.TOKEN_HMAC_KEY === "string" && env.TOKEN_HMAC_KEY.length >= 32;
}

function canVerify(env: Env, url: URL): boolean {
  if (!canIssue(env) || !env.TURNSTILE_SECRET || !env.TURNSTILE_SITEKEY) return false;
  // Test secrets always pass; refuse them anywhere but a local dev server.
  return !(isTestSecret(env.TURNSTILE_SECRET) && !isLocal(url.hostname));
}

async function seed(env: Env, url: URL): Promise<Response> {
  const mode = v.safeParse(ModeSchema, url.searchParams.get("mode"));
  if (!mode.success) return json(400, { error: "bad_request" });
  const now = Date.now();
  const m: Mode = mode.output;
  const s = m === "daily" ? dailySeed(manilaDate(now)) : new Uint32Array(randomBytes(4).buffer)[0]!;
  const token = await signToken(await importKey(env.TOKEN_HMAC_KEY), { v: 1, jti: newJti(), seed: s, mode: m, iat: now });
  return json(200, { token, seed: s, mode: m, expiresAt: now + TOKEN_TTL_MS, sitekey: env.TURNSTILE_SITEKEY ?? "" });
}

async function result(req: Request, env: Env, url: URL): Promise<Response> {
  const ip = req.headers.get("CF-Connecting-IP") ?? "local";
  // The IP is the rate limiter's key only. It is never stored or logged.
  const { success } = await env.SUBMIT_LIMIT.limit({ key: ip });
  if (!success) return json(429, { error: "rate_limited" }, { "Retry-After": "60" });

  const type = req.headers.get("Content-Type") ?? "";
  if (!/^application\/json(;|$)/i.test(type)) return json(415, { error: "bad_request" });
  const text = await readCapped(req, MAX_BODY_BYTES);
  if (text === null) return json(413, { error: "too_large" });

  const out = await submit(
    {
      key: await importKey(env.TOKEN_HMAC_KEY),
      now: () => Date.now(),
      verifyTurnstile: (r) => verifyTurnstile(env.TURNSTILE_SECRET, r, url.hostname),
      claimToken: (jti, exp) => claimToken(env.DB, jti, exp),
      saveResult: (r) => saveResult(env.DB, r),
      newId: newResultId,
    },
    text,
  );
  return json(out.status, out.body);
}

export default {
  async fetch(req, env): Promise<Response> {
    const url = new URL(req.url);
    try {
      if (url.pathname === "/api/seed" || url.pathname === "/api/result") {
        if (url.pathname === "/api/seed") {
          if (req.method !== "GET") return json(405, { error: "method" }, { Allow: "GET" });
          if (!canIssue(env)) return json(503, { error: "not_configured" });
          return await seed(env, url);
        }
        if (req.method !== "POST") return json(405, { error: "method" }, { Allow: "POST" });
        if (!canVerify(env, url)) return json(503, { error: "not_configured" });
        return await result(req, env, url);
      }
      return json(404, { error: "not_found" });
    } catch {
      return json(500, { error: "server" });
    }
  },

  async scheduled(_event, env, ctx): Promise<void> {
    ctx.waitUntil(purgeExpired(env.DB, Date.now()));
  },
} satisfies ExportedHandler<Env>;
