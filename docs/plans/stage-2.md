# Stage 2 plan: playable grey box

Status: **draft, waiting for Fred's OK**

## Goal

A playable 3-minute run on a phone with plain boxes for items, deployed to a workers.dev URL, so Fred can playtest and we can tune the pile, catalog and bands from real play. No shaders, no server API yet.

## Decisions with Fred

| Question | Decision |
| --- | --- |
| How Fred plays it | Fred connects the repo to a Cloudflare Worker with **Workers Builds** (Cloudflare's Git integration). Pushes to `main` deploy to the workers.dev URL. Preview branch builds can be turned on for per-branch URLs. Cloudflare holds the deploy token; nothing goes into GitHub secrets. `box.acbalaga.dev` is attached only in Stage 5, per the spec |
| Who playtests | Just Fred. Logs are kept in the browser and exported from a dev panel |

**Spec change to confirm:** the architecture diagram says "GitHub Actions: tests, npm audit, wrangler deploy on merge to main". With Workers Builds, Cloudflare deploys and GitHub Actions keeps tests and audit. On your OK I'll update that line in `docs/SPEC.md` and the "main deploys once Stage 3 sets up CI" line in `CLAUDE.md` (main deploys from Stage 2 on, so it must stay green).

## Scope

1. **`apps/web`**: Vite + three.js client using `@balikbayan/core`'s `Run` engine for every rule. The client never decides legality itself.
2. **Scene**: plain room, the box as an open 8 × 6 × 8 wireframe-and-floor, items as flat-coloured blocks (colour by tier), one directional light with shadows, a grid ghost showing where the item will land.
3. **Items as one instanced mesh** (a unit cube scaled per instance), so items cost 1 draw call from day one. Stage 4 swaps the geometry and materials, not the structure.
4. **Controls** (spec): touch drag from the tray onto the box, release to drop; buttons for rotate and tip. Desktop: mouse drag, arrow keys move, R rotates, T tips, Space drops.
5. **HUD** (HTML over the canvas, 16 px minimum): timer, scale reading in kg with the limit, fill %, tray of 3 with Iwan, Nanay's list with met/unmet, chat bubbles, Seal button. Numbers shown as text, not only as colour.
6. **Run flow**: start screen (Daily Box / Free Pack) → Nanay's note → packing → seal → weigh-in → unpack (tap a removable item) if over → plain result screen (score, title, stats, Play again).
7. **Seeds, locally for now**: Daily from `dailySeed()` with today's Manila date; Free Pack from `crypto.getRandomValues`. Stage 3 replaces both with the server's signed token.
8. **Dev panel** (`?dev`): set a seed, pause the timer, show pile stats, show draw calls and frame time, export the last run's log as JSON. The last 20 run logs are kept in `localStorage` (no personal data in them: seed, events, result).
9. **Copy**: Nanay's note and chat bubbles from fixed templates in English with Filipino terms, no em dashes. I'll draft them; Fred reviews the list.
10. **Static Worker**: `apps/worker/wrangler.jsonc`, assets-only for now (no script), serving `apps/web/dist`. Same Worker name Stage 3 adds the API to, so the URL never changes.
11. **WebGL2 missing**: a short text note instead of a broken canvas (the still render comes with Stage 4).
12. **Reduced motion**: camera moves become cuts.

## Routine calls (mine)

- Camera: fixed three-quarter view above the box, easing upward as the top layer rises so it stays visible.
- Screen-to-grid mapping: ray from the pointer to the box's top plane, snapped to the item's footprint and clamped inside the box. Pure function, unit-tested.
- Game state lives in `Run`; the UI reads from it after each event. The renderer only mirrors it.
- Timer from `performance.now()`, paused when the tab is hidden, so log times match what the player saw.

## Files

```
apps/web/
  index.html, vite.config.ts, package.json, tsconfig.json
  src/main.ts            boot, WebGL2 check, screens
  src/scene/             renderer, camera, box, instanced items, ghost
  src/input/             pointer and keyboard → grid moves
  src/ui/                HUD, tray, list, chats, screens, dev panel
  src/game/session.ts    wraps Run, timer, log recording
  src/copy.ts            Nanay and chat templates
  test/                  unit tests (mapping, session, copy rules)
  e2e/smoke.spec.ts      loads the page, plays a few moves, seals
apps/worker/
  wrangler.jsonc         assets-only Worker
scripts/budget.ts        size budget check on apps/web/dist
```

## Dependencies (exact versions)

| Package | Version | Where | Why |
| --- | --- | --- | --- |
| three | 0.187.0 | runtime | Renderer, bundled and self-hosted |
| @types/three | 0.187.0 | dev | Types |
| vite | 8.4.1 | dev | Client build with hashed filenames |
| wrangler | 4.171.0 | dev | Local dev and the version Workers Builds uses to deploy |
| @playwright/test | matched to the CI browser | dev | One smoke test in a real browser |

## Tests

- **Unit:** pointer-to-grid mapping, keyboard moves, session timer and pause, log recording (a recorded session replays through `replay()` to the same result), copy has no em dashes and no brand names.
- **Smoke (Playwright, Chromium):** page loads, WebGL2 path works, a scripted run places items, seals, shows a result whose numbers match `replay()` of the exported log.
- **Budgets as tests** (spec): first load under 1.5 MB and JS under 250 KB gzipped, checked on the built `dist`; under 100 draw calls read from `renderer.info` in the smoke test.
- **Fixtures:** logs Fred exports from real play go into `packages/core/test/fixtures/` and must keep replaying to the same result.

CI runs unit tests, the budget check and the smoke test.

## How the playtest works

1. Merge to `main`, Workers Builds deploys, Fred plays on his phone.
2. Fred exports logs from the dev panel when a run feels too easy, too hard or broken, and sends notes.
3. I tune the catalog, bands and timing in `core`, re-run `sim` and the fixtures, and push again.
4. Target from the spec: "kulang pa" should be the usual ending, and a perfect pack rare.

## Risks

- **three.js size.** It takes a large part of the 250 KB gzipped JS budget. Mitigation: import only what's used, measure from the first build, fail CI on overrun.
- **Touch drag feel on small screens.** The box, tray and HUD compete for space in portrait. Expect a few iterations with Fred.
- **Playwright in CI.** The browser download adds CI time. If it gets heavy, the smoke test runs on PRs only.
- **The workers.dev URL is public.** Anyone with the link can play. Acceptable: no data, no API. Basic security headers wait for Stage 3.

## Later stages (sketch only; each gets its own plan)

- **Stage 3, server and security:** add the Worker script to the same Worker: `/api/seed` (HMAC-signed, 15-minute, single-use tokens), `/api/result` (Turnstile, Valibot schema around `LogEvent`, `replay()`, D1 insert), headers and CSP, rate limit rule. The client switches seeds to the token. Constraint on Stage 2: no inline script or styles in `index.html`, so the CSP works without exceptions.
- **Stage 4, the look:** custom GLSL materials, sala lighting, procedural item meshes per catalog item (still instanced, grouped by shape), post-processing, seal and weigh-in animations, low-power mode. Constraint on Stage 2: keep the item renderer instanced and the draw-call test in place.
- **Stage 5, sharing and launch:** on-device 1080 × 1350 card, `/r/{id}` and `/og/{id}.png`, privacy page, security audit and scripted attacks, attach `box.acbalaga.dev`. Constraint on Stage 2: the scene must support a clean final frame without HUD (render target, not a DOM screenshot).
