# Stage 3 plan: server and security

Status: **draft, waiting for Fred's OK**

## Goal

The Worker becomes the authority. The client gets its seed inside a signed token and submits only that token plus the placement log; the Worker replays the log with `@balikbayan/core`, scores it, stores the verified result in D1 and returns a result id. Deployed to the same workers.dev URL. Share links and OG cards stay in Stage 5.

## Scope

1. **Worker script** added to the existing `balikbayan-box` Worker (`apps/worker/src/`). Assets stay asset-first; `run_worker_first: ["/api/*"]` sends only the API to the script.
2. **`GET /api/seed?mode=daily|free`** returns `{ token, seed, mode, expiresAt }`.
   - Daily: seed from `dailySeed()` with today's Manila date, computed on the server. Free: 32 random bits from `crypto.getRandomValues`.
   - Token = `base64url(payload).base64url(HMAC-SHA256(payload))`, payload `{ v: 1, jti, seed, mode, iat }`, `jti` 16 random bytes. Key from the `TOKEN_HMAC_KEY` secret. Constant-time compare via `crypto.subtle.verify`.
   - Returning the seed in clear is fine: the seed is not secret (Daily is public, and the client needs it to generate the pile). What the client cannot do is choose it.
3. **`POST /api/result`**, body `{ token, turnstile, events }`. Checks run cheapest first, and any failure rejects the whole run:
   1. Rate limit (10 per minute per IP, see decision below). IP used as the limiter key only, never stored or logged.
   2. Body at most 16 KB (Content-Length and actual bytes), `Content-Type: application/json`.
   3. Valibot schema: token string pattern, Turnstile string, `events` array of at most `MAX_LOG_EVENTS` matching the `LogEvent` union exactly (no extra keys).
   4. Token signature, version, age at most 15 minutes.
   5. Plausibility: time since `iat` must be at least the run's last event time (a 3:00 run cannot be submitted 40 seconds after the token was issued).
   6. Turnstile `siteverify` with the `TURNSTILE_SECRET`.
   7. `replay(seed, events)` from core. Must end in phase `done` (sealed, unpack finished).
   8. Single use: `INSERT INTO tokens (jti, ...)`; a primary-key conflict means reuse, rejected. Done last so a failed Turnstile check does not burn the player's token.
   9. Insert the result with a 10-character random id (`[A-Za-z0-9]`), return `{ id, result }`.
   Errors return `{ error: "<code>" }` with 400/403/409/413/429, never stack traces or internal messages.
4. **D1** (`migrations/0001_init.sql`), parameterised queries only:
   - `tokens(jti TEXT PRIMARY KEY, expires_at INTEGER)`
   - `results(id TEXT PRIMARY KEY, mode TEXT, seed INTEGER, log TEXT, stats TEXT, score INTEGER, title TEXT, created_at INTEGER, expires_at INTEGER)`, index on `expires_at`.
   - No IP, no user agent, nothing personal (spec).
5. **Cleanup**: a daily cron trigger deletes used tokens past expiry and results older than 180 days (spec).
6. **Headers on API responses** set in code: the same CSP and hardening headers `_headers` gives static assets, plus `Cache-Control: no-store`. HSTS added in Stage 5 when the custom domain is attached (workers.dev already sends HSTS).
7. **CSP gains Turnstile**, the one allowed exception: `script-src 'self' https://challenges.cloudflare.com; frame-src https://challenges.cloudflare.com`. Turnstile loads only when the player seals, so the rest of the game never touches a third-party origin.
8. **Client changes**:
   - Daily Box / Free Pack call `/api/seed` before Nanay's note. If the counter cannot be reached, a plain "Can't reach the server. Try again." with a retry button (no offline play that could never be submitted).
   - On the result screen: submit, show the server's score and title. If the server's numbers differ from the local replay, the server wins and the dev panel logs the mismatch.
   - `?dev&seed=N` keeps working, but local-seed runs are marked "practice, not submitted".
9. **Scripted attacks** (spec's before-launch list, done now so they guard every later change): forged token, tampered token payload, expired token, reused token, tampered log (illegal move, changed time, extra key), oversized payload, too-short run, wrong content type, rate limit.

## Routine calls (mine)

- Token, schema and the submit pipeline are pure functions with the D1, Turnstile and clock passed in, so they are unit-tested in plain Vitest under Node (WebCrypto is built in). No `@cloudflare/vitest-pool-workers`.
- The scripted attacks run against `wrangler dev` with local D1 and Cloudflare's published Turnstile test keys (always-pass / always-fail), the same way the smoke test already runs.
- `.dev.vars.example` holds the Turnstile test secret and a dummy HMAC key for local dev. `.dev.vars` stays gitignored.
- Turnstile site key goes in `wrangler.jsonc` `vars` (it is public by design).
- Branch: this session's `claude/vigilant-carson-stbwlk`, merged to `main` by PR as before.

## Files

```
apps/worker/
  src/index.ts          router, headers, cron cleanup
  src/token.ts          sign / verify
  src/schema.ts         Valibot schemas
  src/submit.ts         the 9-step pipeline, dependencies injected
  src/store.ts          D1 queries
  migrations/0001_init.sql
  test/                 token, schema, submit unit tests
  wrangler.jsonc        main, run_worker_first, D1, rate limit, cron, vars
apps/web/src/game/api.ts   seed fetch, submit, Turnstile loader
apps/web/e2e/attacks.spec.ts   scripted attacks against wrangler dev
.dev.vars.example
```

## Dependencies (exact versions)

| Package | Where | Why |
| --- | --- | --- |
| valibot | worker runtime | Named in the spec for schema validation; tree-shakes to a few KB |
| @cloudflare/workers-types | dev | Types for D1, rate limit binding, `ExecutionContext` |

Nothing new in the client bundle. Turnstile's script loads from Cloudflare at seal time, not bundled.

## What Fred does on Cloudflare (once, with a checklist I'll write)

1. Create a D1 database `balikbayan-box` and paste its id into `wrangler.jsonc` (the id is not secret).
2. In Workers Builds, set the deploy command to apply migrations, then deploy.
3. Add secrets `TOKEN_HMAC_KEY` (I'll give the command to generate one) and `TURNSTILE_SECRET`.
4. Create a Turnstile widget (Invisible) for the workers.dev hostname and send me the site key.

## Tests

- Unit: token round trip, every tamper of payload or signature fails, expiry edge; schema rejects extra keys, wrong types, oversize logs; the submit pipeline with a fake store covers every error code and the happy path; Fred's fixtures submitted through the pipeline give the same results as `replay()`.
- Browser: existing smoke test now goes through `/api/seed` and `/api/result`; the attacks spec above.
- Budget unchanged (client grows by a few hundred bytes).
- Acceptance test from the spec checked here: "A tampered placement log, a forged token and a reused token are each rejected".

## Risks

- **Rate limit binding counts per Cloudflare location**, not globally. Enough for spam control at this scale; a zone WAF rule can add a global cap once box.acbalaga.dev is attached.
- **Turnstile on workers.dev**: the widget's hostname list must include the exact workers.dev host, or every submit fails in production. The smoke test uses test keys, so it would not catch this; I'll add a post-deploy check to the checklist.
- **Token expiry vs a slow player**: 15 minutes covers the note, 3:00 packing, 20 s unpack and the weigh-in with a wide margin. A player who leaves the tab on Nanay's note for 15 minutes gets "this box expired, start again".
- **Workers Builds and migrations**: if the deploy command runs migrations first, a bad migration blocks deploys rather than breaking prod. That's the right failure.

## Open decisions for Fred

See the questions sent with this plan: tuning before or after Stage 3, and the rate limiting approach.
