/**
 * The game's Worker. Static assets are served before this script runs; only
 * /api/*, /r/* and /og/* reach it (run_worker_first in wrangler.jsonc).
 * The preview card's parts sit in the assets under /og/ too, so they are
 * reachable through the ASSETS binding only, never directly.
 */
import * as v from "valibot";
import { dailySeed, manilaDate as manilaDay } from "@balikbayan/core";
import { readCapped } from "./body.ts";
import { manilaDate, MAX_BODY_BYTES, newResultId, rateLimitKey } from "./util.ts";
import { html, json } from "./headers.ts";
import { png, renderCard, type AssetFetcher } from "./og.ts";
import { notFoundPage, resultPage } from "./pages.ts";
import { ModeSchema } from "./schema.ts";
import { claimToken, getResult, purgeExpired, saveResult, type ResultRow } from "./store.ts";
import { submit } from "./submit.ts";
import { importKey, newJti, randomBytes, signToken, TOKEN_TTL_MS, type Mode } from "./token.ts";
import { verifyTurnstile } from "./turnstile.ts";
import { hmacKey, readSecret, turnstileConfig, type SecretValue } from "./config.ts";

export interface Env {
  DB: D1Database;
  /** The static assets, for the preview card's pre-built parts. */
  ASSETS: AssetFetcher;
  SUBMIT_LIMIT: RateLimit;
  /** Plain-text secret or a Secrets Store binding; see config.ts. */
  TOKEN_HMAC_KEY: SecretValue;
  TURNSTILE_SECRET: SecretValue;
  TURNSTILE_SITEKEY: SecretValue;
}

/** A database failure, so the catch-all can report which kind without a message. */
class DbError extends Error {
  constructor(readonly code: "db_unbound" | "db_schema" | "db") {
    super(code);
  }
}

/** Run a D1 call; turn any failure into a short code (never the driver's message). */
async function db<T>(env: Env, f: (d: D1Database) => Promise<T>): Promise<T> {
  if (!env.DB) throw new DbError("db_unbound");
  try {
    return await f(env.DB);
  } catch (e) {
    throw new DbError(/no such table/i.test(String(e)) ? "db_schema" : "db");
  }
}

function isLocal(hostname: string): boolean {
  return hostname === "localhost" || hostname === "127.0.0.1" || hostname === "[::1]";
}

async function seed(env: Env, url: URL, hmac: string): Promise<Response> {
  const mode = v.safeParse(ModeSchema, url.searchParams.get("mode"));
  if (!mode.success) return json(400, { error: "bad_request" });
  const now = Date.now();
  const m: Mode = mode.output;
  const s = m === "daily" ? dailySeed(manilaDate(now)) : new Uint32Array(randomBytes(4).buffer)[0]!;
  const token = await signToken(await importKey(hmac), { v: 1, jti: newJti(), seed: s, mode: m, iat: now });
  const sitekey = await readSecret(env.TURNSTILE_SITEKEY);
  return json(200, { token, seed: s, mode: m, expiresAt: now + TOKEN_TTL_MS, sitekey: typeof sitekey === "string" && sitekey !== "unreadable" ? sitekey : "" });
}

async function result(req: Request, env: Env, url: URL, hmac: string, turnstileSecret: string): Promise<Response> {
  const ip = req.headers.get("CF-Connecting-IP") ?? "local";
  // The IP is the rate limiter's key only. It is never stored or logged.
  const { success } = await env.SUBMIT_LIMIT.limit({ key: rateLimitKey(ip) });
  if (!success) return json(429, { error: "rate_limited" }, { "Retry-After": "60" });

  const type = req.headers.get("Content-Type") ?? "";
  if (!/^application\/json(;|$)/i.test(type)) return json(415, { error: "bad_request" });
  const text = await readCapped(req, MAX_BODY_BYTES);
  if (text === null) return json(413, { error: "too_large" });

  const out = await submit(
    {
      key: await importKey(hmac),
      now: () => Date.now(),
      verifyTurnstile: (r) => verifyTurnstile(turnstileSecret, r, url.hostname),
      claimToken: (jti, exp) => db(env, (d) => claimToken(d, jti, exp)),
      saveResult: (r) => db(env, (d) => saveResult(d, r)),
      newId: newResultId,
    },
    text,
  );
  return json(out.status, out.body);
}

/** Result ids are exactly 10 characters of [A-Za-z0-9]; nothing else reaches the database. */
const RESULT_ID = /^[A-Za-z0-9]{10}$/;

/**
 * How long a result page may be cached. A Daily Box page made today says
 * "Can you beat it?" only until Manila midnight, so it expires then.
 */
export function pageTtl(mode: "daily" | "free", createdAt: number, now: number): number {
  const DAY = 86_400;
  if (mode !== "daily" || manilaDay(createdAt) !== manilaDay(now)) return DAY;
  // Manila is UTC+8 with no daylight saving.
  const manilaMs = now + 8 * 3_600_000;
  const untilMidnight = Math.ceil((86_400_000 - (manilaMs % 86_400_000)) / 1000);
  return Math.max(60, Math.min(DAY, untilMidnight));
}

/** The edge cache works on the custom domain (not on workers.dev); tests have none. */
function edgeCache(): Cache | null {
  return typeof caches !== "undefined" ? (caches as unknown as { default: Cache }).default : null;
}

/**
 * GET or HEAD for a stored result: /r/{id} (page) and /og/{id}.png (card).
 * Bad ids get a 404 without touching the database; 404s are never cached.
 */
async function resultRoute(
  req: Request,
  env: Env,
  url: URL,
  ctx: ExecutionContext | undefined,
  id: string,
  render: (row: ResultRow, now: number) => Promise<Response>,
): Promise<Response> {
  if (req.method !== "GET" && req.method !== "HEAD") return json(405, { error: "method" }, { Allow: "GET, HEAD" });
  if (!RESULT_ID.test(id)) return html(404, notFoundPage(), 0);
  const cache = edgeCache();
  const key = new Request(url.origin + url.pathname);
  const hit = await cache?.match(key);
  if (hit) return hit;
  const now = Date.now();
  const row = await db(env, (d) => getResult(d, id, now));
  if (!row) return html(404, notFoundPage(), 0);
  const res = await render(row, now);
  if (cache && ctx) ctx.waitUntil(cache.put(key, res.clone()));
  return res;
}

export default {
  async fetch(req, env, ctx): Promise<Response> {
    const url = new URL(req.url);
    try {
      if (url.pathname.startsWith("/r/")) {
        return await resultRoute(req, env, url, ctx, url.pathname.slice("/r/".length), async (row, now) =>
          html(200, resultPage(row, url.origin, now), pageTtl(row.mode, row.createdAt, now)),
        );
      }
      if (url.pathname.startsWith("/og/")) {
        const m = /^\/og\/([^/]*)\.png$/.exec(url.pathname);
        // A result never changes, so its card can be cached for a day.
        return await resultRoute(req, env, url, ctx, m?.[1] ?? "", async (row) => png(await renderCard(env.ASSETS, url.origin, row), 86_400));
      }
      if (url.pathname === "/api/seed" || url.pathname === "/api/result") {
        if (url.pathname === "/api/seed") {
          if (req.method !== "GET") return json(405, { error: "method" }, { Allow: "GET" });
          // Seeds need only the HMAC key, so the game stays playable while Turnstile is set up.
          const k = await hmacKey(env.TOKEN_HMAC_KEY, isLocal(url.hostname));
          if (!k.ok) return json(503, { error: "not_configured", problem: k.problem });
          return await seed(env, url, k.key);
        }
        if (req.method !== "POST") return json(405, { error: "method" }, { Allow: "POST" });
        const k = await hmacKey(env.TOKEN_HMAC_KEY, isLocal(url.hostname));
        if (!k.ok) return json(503, { error: "not_configured", problem: k.problem });
        const ts = await turnstileConfig(env.TURNSTILE_SECRET, env.TURNSTILE_SITEKEY, isLocal(url.hostname));
        if (!ts.ok) return json(503, { error: "not_configured", problem: ts.problem });
        return await result(req, env, url, k.key, ts.secret);
      }
      return json(404, { error: "not_found" });
    } catch (e) {
      // db_schema: the tables are missing (D1 migrations not applied to this database).
      if (e instanceof DbError) return json(500, { error: e.code });
      return json(500, { error: "server" });
    }
  },

  async scheduled(_event, env, ctx): Promise<void> {
    ctx.waitUntil(purgeExpired(env.DB, Date.now()));
  },
} satisfies ExportedHandler<Env>;
