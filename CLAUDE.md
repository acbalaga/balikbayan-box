# CLAUDE.md — Balikbayan Box

Instructions for Claude Code working in this repo. Read `docs/SPEC.md` first; it is the source of truth. If this file and the spec disagree, the spec wins. Ask Fred before changing anything the spec states as a decision.

## What this is

A 3-minute, shader-rendered browser game: pack a random pile of pasalubong into a 3D balikbayan box under a 40 kg limit while relatives add requests, then share a result card. Deployed as one Cloudflare Worker (static assets + API) with D1. Production URL: https://box.acbalaga.dev.

## How to work

1. **Plan before code.** At the start of each stage, write a short plan in `docs/plans/stage-N.md` (scope, files, tests, risks) and get Fred's OK before implementing.
2. **One stage at a time,** in the order of the spec's Build plan. Each stage ends with passing tests and something runnable.
3. **Small commits on a branch per stage** (`stage-1-core`, etc.), merged to `main` by PR. From Stage 2 on, Workers Builds deploys `main` to the workers.dev URL (and to box.acbalaga.dev after Stage 5), so keep it green.
4. **Test first for the core logic.** PRNG, pile generator, packing and scoring must be deterministic and covered by unit tests before any rendering work.
5. **Ask when the spec is silent** on something that changes gameplay, cost, security or the look. Make the call yourself for routine implementation details and note it in the stage plan.

## Proposed stack (confirm in the Stage 1 plan)

- TypeScript everywhere, strict mode.
- Vite for the client build; three.js bundled (no CDN).
- `packages/core` (shared, pure, no DOM): PRNG, catalog, generator, packing, scoring. Imported by both client and Worker so replays match exactly.
- `apps/web`: the game client.
- `apps/worker`: Cloudflare Worker with static assets, D1 binding, Turnstile verification.
- Vitest for tests; Wrangler for local dev and deploy.

## Non-negotiable rules

- **Server is the authority.** The client never sends a score, a seed, text or an image. It sends a signed seed token and a placement log; the Worker replays and scores.
- **No secrets in the repo.** HMAC key and Turnstile secret live in Workers Secrets only; the deploy token stays with Workers Builds on Cloudflare. `.dev.vars` is gitignored.
- **No personal data.** No cookies, no accounts, no IP storage, no user-typed text.
- **No third-party origins at runtime.** CSP `default-src 'self'` (Turnstile is the only allowed exception, scoped to its own origin).
- **No real brands.** No real product names, logos, packaging designs or courier names in code, assets or copy.
- **Performance budget** from the spec is a test, not a wish: first load under 1.5 MB, JS under 250 KB gzipped, under 100 draw calls.
- **Dependencies:** exact versions, lockfile committed, justify each new package in the stage plan.

## Copy and tone

English with Filipino terms, funny without being corny. No em dashes in user-facing copy.

## Definition of done for each stage

- Tests pass locally and in CI.
- The stage's items in the spec's Acceptance tests are checked where they apply.
- `docs/plans/stage-N.md` updated with what was built and anything deferred.
