# Stage 2 plan: playable grey box

Status: **playable build done; playtest and tuning next** (plan approved by Fred on 2026-12-05)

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

## What was built (part 1: playable build)

- `apps/web`: start screen, Nanay's note, packing HUD (timer, scale, fill, list, chats, tray with Iwan, Ikot / Tagilid / Hulog / Seal na), weigh-in and unpack, result screen. Every rule goes through `Run`; `Session` adds the pausable clock and the log.
- Scene: one instanced mesh for all items (1 draw call), ghost preview (green fits, red doesn't), short drop animation, camera framed to the space the HUD leaves free on any screen shape. 9 draw calls in play.
- Controls: drag from the tray and release over the box to drop; tap or drag on the box to aim, then Hulog. Keys: arrows, R, T, Space/Enter, 1 to 3 to pick, I for Iwan. Seal needs a second tap within 3 s.
- Dev panel (`?dev`, plus `&seed=N` to force the Free Pack seed): draw calls and frame time, pile stats, seed restart, pause, download of the last 20 logs.
- `apps/worker/wrangler.jsonc`: assets-only Worker `balikbayan-box`. `public/_headers` already sets the strict CSP, nosniff, referrer, permissions, frame and cache headers for static assets.
- Spec and CLAUDE.md updated for Workers Builds deploys.

## Tests and budgets

- Web unit tests (17): pointer and keyboard mapping, session clock and log, copy rules (no em dashes, no brand names across all copy and 200 seeds of chats), Manila date.
- Core fixtures test: every log in `packages/core/test/fixtures/*.json` must replay to its stored result. Seeded with two bot runs; Fred's exports go here.
- Playwright smoke test (phone and desktop viewports) served through `wrangler dev` so the real CSP applies: full run, seal, result on screen equals `replay()` of the exported log, under 100 draw calls, no console errors; and the no-WebGL2 note.
- Budget: 568 KB total (limit 1.5 MB), 142 KB JS gzipped (limit 250 KB). CI runs typecheck, unit tests, build, budget and the smoke test.

## Changes from the plan

- Wrangler is a root dev dependency (not in `apps/worker`) so Workers Builds finds it from the repo root. `.node-version` pins Node 22 for the build image.
- `@playwright/test` pinned to 1.63.0 to match the browser in this environment; CI installs Chromium.
- Security headers for static assets came early via `_headers` (cheap, and it proves the client runs under the strict CSP). Headers for API responses stay in Stage 3.
- Run logs are saved to `localStorage` only in `?dev` mode.

## Not yet done (part 2)

- Fred's playtest on a phone, then tuning of bands, catalog and timing from his notes and exported logs.
- The overweight unpack is covered by unit tests but not yet by the browser smoke test.

## Playtest round 1 (Fred, 2026-12-05)

Feedback: fonts looked generic; too much cringy Taglish in the UI; aiming, rotating and seeing where an item lands were hard.

Decisions with Fred:
- **Language:** UI (buttons, labels, instructions) is plain English. Characters keep Taglish: Nanay's note, group chat messages, the cargo counter lines and the result titles from the spec.
- **Placing:** keep drag and release, refined (not a new model).
- **Fonts:** "shipping label" direction.

What changed:
- **Fonts**, self-hosted, 74 KB, SIL Open Font License (licenses served at `/font-licenses.txt`): Big Shoulders Stencil Display for the title, result title and counter banner; Big Shoulders Display for timer, scale and score; Atkinson Hyperlegible Next for UI text; Kalam for Nanay's handwritten note.
- **Copy:** UI rewritten in English (Leave, Rotate, Tip over, Drop, Seal box, Start packing, Play again). Chats now show the sender and read like a family group chat ("Pasabay naman ng rice cooker. Bayaran ko na lang pag-uwi mo."). New test: no Tagalog words in UI strings.
- **Aiming:** the held item floats just above the rim under the aim point, see-through with an outline; a green (fits) or red (doesn't) landing ghost with an outline sits where it will land, joined by corner guides. A status line says "Fits", "Sticks out above the rim" or "Fits, but goes over 40 kg". Touch lift raised to 90 px. Sticky snapping: the footprint only moves once the pointer is 0.3 cell past a boundary (unit-tested).
- **Rotating:** turns keep the item centred on the aim point instead of pivoting on a corner. While dragging, a second finger tap rotates; on desktop R, right click or the mouse wheel. Rotate button kept.
- **Cancel:** releasing a tray drag over the tray or buttons cancels instead of dropping.
- **Seeing the stack:** higher layers are tinted lighter so height reads at a glance.
- Browser test added for drag-drop, cancel and rotate mid-drag. Real touch gestures (lift, second-finger rotate) still need checking on a phone.

## Playtest round 2 (Fred, phone, 2026-12-05)

Feedback: after dragging an item, rotating it meant tapping its card again; cards should show the item's shape; add zoom for the box, because on a phone the menus crowd the view and it is hard to see where the item goes.

What changed:
- **Shape on the card:** each card draws the item as a small isometric block in its current orientation, one tick line per cell, scaled so a 1×1×1 looks small next to a 4×4×2. The size line (`w×d×h`) follows the orientation too.
- **Turn without re-picking:** tapping the card that is already picked turns it (a ↻ badge marks it). Each tray item remembers its own orientation, so switching between cards no longer resets a turn you set up. A tap is a press that moves less than 10 px; anything more is a drag.
- **Zoom:** pinch on the box, `+`/`−` buttons on the right edge, or the mouse wheel (the wheel used to rotate; rotate stays on R and right click). Zoom runs 1× to 1.7×. When zoomed, the camera leans part way toward the held item so the landing spot stays in view without losing the walls. Zoom resets each run.
- **Less clutter:** the requests list folds into a "Requests 0/3" chip (open by default on wide screens), the top bar and cards are slimmer, and narrow phones stack the card as icon + size on top, name underneath, so names no longer break mid-word.

Self-critique fixes found while testing:
- **Bug: touches on the box never reached the game on phones.** A CSS rule (`#ui > *`) out-ranked `.hud { pointer-events: none }`, so the whole HUD layer sat over the canvas. Mouse play hid it because aiming followed hover. One-finger aiming and pinch on the box now work; a CDP touch test (one-finger drag in, second-finger turn, pinch zoom) covers it.
- First zoom cap (2.6×) filled a phone screen with floor and no walls; capped at 1.7× with a partial lean.

Still open: tuning from exported logs, browser test for the overweight unpack.

## Playtest round 3 (Fred, exported logs, 2026-12-06)

Fred: "So far it's okay." Three exports, 4 unique runs, saved to `packages/core/test/fixtures/fred-playtest-2026-12-06.json`. All 4 replay through `replay()` to exactly the stored result.

| Seed | Placed | Left | Sealed at | Fill | Weight | Requests | Score | Title |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 3280610981 | 30 | 4 | 3:00 (timer) | 58% | 27.1 kg | 5/6 | 679 | May magtatampo |
| 1330958780 | 34 | 0 | 3:00 (timer) | 71% | 29.4 kg | 5/6 | 753 | May magtatampo |
| 2965104765 | 37 | 0 | 3:00 (timer) | 68% | 33.2 kg | 4/5 | 749 | May magtatampo |
| 1123596156 | 27 | 9 | 2:59 | 68% | 27.4 kg | 3/4 | 705 | May magtatampo |

What the numbers say:
- **Time is the binding limit, not space or weight.** Every run ended at the timer with 12 to 21 items never reached (one run cleared the pile by leaving 9). Fill topped out at 71%.
- **The weigh-in never bit.** Heaviest box was 33.2 kg against 40 kg, so "Sobra po, Ma'am" and the unpack never happened. At about 105 g per cell, a box only goes over 40 kg near full fill, which nobody reaches in 3:00.
- **Every run got the same title.** One request always slipped, and "May magtatampo" outranks the fill titles, so "Kulang pa daw" (the intended default ending) never showed.
