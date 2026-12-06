# Stage 3 plan: server and security

Status: **built and tested locally; waiting on Fred's Cloudflare setup before merge** (plan approved by Fred on 2026-12-06)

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

## Decisions with Fred (2026-12-06)

| Question | Decision |
| --- | --- |
| Tune from the round 3 logs first? | No. Proceed with Stage 3, tune later with more logs (findings are in `stage-2.md`, round 3) |
| Rate limiting | Workers rate limit binding now (10 per minute per IP, per location); a zone WAF rule at Stage 5 when box.acbalaga.dev is attached |

## What was built

- **Worker** (`apps/worker/src/`): `index.ts` router and cron, `token.ts`, `schema.ts`, `submit.ts` (the pipeline, dependencies injected), `store.ts` (D1), `turnstile.ts`, `headers.ts`, `body.ts` (16 KB capped reader), `util.ts` (result ids, Manila date).
- **wrangler.jsonc**: script added to the same Worker; `run_worker_first: ["/api/*"]`; D1 binding by name (created on first deploy); rate limit binding; daily cron at 03:17 Manila.
- **D1 migration** `0001_init.sql`: `tokens` and `results`, nothing personal.
- **Client**: Daily Box and Free Pack fetch a signed seed first ("Getting your box ready...", or "Can't reach the server" with Try again). The result screen submits during the stamp banner and shows "Verified by the server", "Not verified" or, for `?dev&seed=` practice seeds, "Practice run, not submitted". If the server's numbers differ, the server's are shown.
- **CSP** on static assets and API responses allows `https://challenges.cloudflare.com` for `script-src` and `frame-src` only.
- **Deploy**: root `npm run deploy` deploys, then applies D1 migrations (migrations must stay additive; see README).

## Tests

- Worker unit tests (32): token round trip and every tamper (changed seed, other key, flipped signature, expired, issued in the future, wrong shape, junk); submit pipeline with all 4 of Fred's playtest runs scoring exactly like `replay()`, the token's seed winning, reused, forged, expired, too fast, tampered logs and failed Turnstile (neither burns the token), 14 malformed bodies; router with a fake env (headers, 400/404/405, rate limit 429, 413, 415, test secret refused off localhost, short HMAC key refused); body reader cap; Manila date and today's Daily seed.
- Browser (Playwright through `wrangler dev` with local D1): the full-run smoke test now goes through `/api/seed` and `/api/result` and checks the result is verified with a 10-character id; `attacks.spec.ts` runs the spec's scripted attacks (forged token, unsigned token, reused token, three tampered logs, seed or score smuggled in the body, oversized, wrong content type, bad JSON), the rate limit (11th submit from one address refused, another address unaffected) and the API headers.
- Spec acceptance test checked: **"A tampered placement log, a forged token and a reused token are each rejected."**
- Budget: 674 KB total (limit 1.5 MB), 145.6 KB JS gzipped (limit 250 KB). `npm audit`: 0 vulnerabilities.

## Changes from the plan

- **Turnstile test keys are answered locally.** This sandbox (and possibly CI) cannot reach Cloudflare, so when the Worker holds Cloudflare's published always-pass or always-fail test secret, it returns that answer without calling siteverify, and the client skips loading the widget for the test site key. This opens no hole: Cloudflare answers the same for those keys. The Worker refuses the test secrets on any host other than localhost, so a forgotten production secret fails closed.
- **Siteverify also checks hostname and action** (`submit`), not only `success`.
- **Seeds work without Turnstile.** `/api/seed` needs only the HMAC key, so the game stays playable while the Turnstile widget is set up; submits return "Not verified" until it is.
- **Retry on transient failures.** Rate limited, network, Turnstile or server errors leave the token unused, so the result screen offers Try again.
- **valibot pinned to 1.5.0**, not the latest 1.6.0, which was two days old (supply-chain caution). Zero dependencies.
- **D1 created on first deploy** by name (Wrangler's automatic provisioning), so there is no database id to paste. Deploy runs before migrations, which is why migrations must be additive.
- **Browser tests set `CF-Connecting-IP`** so each attack test has its own rate limit key. `wrangler dev` passes that header through; Cloudflare's edge sets it itself, so production clients cannot choose it.
- The Manila date moved from the client to the Worker (it decides "today" now); dead client seed code removed.

## Cloudflare checklist for Fred (before merging this PR)

Order matters: step 1 must be done before merge, or the live game shows "Can't reach the server".

1. **HMAC key** (Workers & Pages → `balikbayan-box` → Settings → Variables and Secrets → Add, type **Secret**):
   - Name `TOKEN_HMAC_KEY`, value from `openssl rand -base64 48` (any 48 random bytes; keep no copy).
2. **Turnstile widget** (Turnstile → Add widget): name "Balikbayan Box", hostname = the Worker's workers.dev host (for example `balikbayan-box.<your-subdomain>.workers.dev`), widget mode **Invisible**. Then add two more Secrets on the Worker:
   - `TURNSTILE_SITEKEY` = the widget's site key (public, but kept as a secret so deploys don't overwrite it)
   - `TURNSTILE_SECRET` = the widget's secret key
3. **Workers Builds** (Settings → Builds): build command `npm run build`, deploy command `npm run deploy`. If the first deploy fails creating the D1 database (build token without D1 permission), create a D1 database named `balikbayan-box` in the dashboard and re-run the build; Wrangler finds it by name.
4. **After the deploy**, play one Free Pack run on your phone and check the result says "Verified by the server". If it says "Not verified", the Turnstile hostname in step 2 is the usual cause.

## Still open

- Real Turnstile widget only runs on the deployed Worker (tests use the test keys). Step 4 above is the check.
- Zone WAF rate limit rule and HSTS preload: Stage 5, with box.acbalaga.dev.
- Tuning from the round 3 findings, with more logs.
