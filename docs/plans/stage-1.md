# Stage 1 plan: core logic (no graphics)

Status: **built** (plan approved by Fred on 2026-12-05)

## Scope

One shared, pure TypeScript package, `packages/core`, used later by both the client and the Worker so a replay on the server matches the client exactly. No DOM, no I/O, no runtime dependencies.

In scope:

1. PRNG: xoshiro128** seeded from one 32-bit seed (via splitmix32 expansion).
2. Catalog: about 60 fictional items in 4 tiers.
3. Pile generator: seed in, pile + Nanay's 3 requests + 2 to 4 chat interruptions out.
4. Packing: 8 × 6 × 8 voxel grid, drop-to-rest, rotation, rim limit, top-item removal.
5. Replay: a placement log run against a seed, rejecting the whole run on any illegal event.
6. Scoring and title.
7. A small `sim` script that prints band and item-count stats across seeds, for tuning now and in Stage 2.

Out of scope: rendering, Worker routes, tokens, D1, Valibot schemas (Stage 3 wraps the log type defined here).

## Decisions made with Fred (spec was silent)

| Question | Decision |
| --- | --- |
| Tray | Player may place any of the 3 tray items, or tap **Iwan** to leave one behind for good. The next pile item fills the slot. No direct penalty |
| Chat request items | The requested item arrives with the chat, inserted at the front of the tray (the 3rd tray item goes back to the head of the queue). Chat items are drawn at generation and counted in the volume and weight bands |
| Title precedence | Overweight after unpack → Naiwan sa bodega; else any unmet request → May magtatampo; else fill: 95%+ Certified Balikbayan Pro, 80 to 94% Pwede na, Tita-approved, under 80% Kulang pa daw |
| Pace | Keep the 8 × 6 × 8 grid. Catalog sizes aim for about 45 to 60 items per pile. Staples are mostly small multi-cell bundles (a 3-pack of luncheon meat is 3 × 1 × 1) |

## Routine calls (mine, noted here)

- **Integers only.** Weights in grams, volume in cells, time in milliseconds, score computed with integer arithmetic and floored. Nothing in the replay path depends on floating-point rounding.
- **Bands in integers.** Volume 423 to 499 cells (110 to 130% of 384). Weight 46,000 to 56,000 g (115 to 140% of 40 kg). Pile + chat items together must land inside both.
- **Tier share is by item count**, drawn by tier weight (55 / 25 / 15 / 5) then by item weight within the tier.
- **Tail redraw.** Draw until volume reaches the band. If either band is missed, drop the last few items and redraw from a derived sub-stream. Bounded attempts with a deterministic fallback; tests run 10,000 seeds to prove every seed lands inside.
- **Per-item weight variation** of ±10% drawn from the seed, rounded to whole grams.
- **Requests.** Nanay's 3 are distinct catalog items picked from the drawn pile. Chat requests use items not already requested. A request is met if at least one item of that catalog type is in the box at the end. A swap removes one of Nanay's requests from the total and adds the new one.
- **Chat timing.** 2 to 4 chats at seeded times between 0:20 and 2:30 of the timer, at least 25 s apart. A chat fires before the first log event at or after its time. Chats due after the seal never fire.
- **Orientation.** `rot` 0 to 3 is the yaw in 90° steps; odd values swap width and depth. `tip` lays the item on its long side, swapping depth and height, and is only legal for items marked tippable. `rot` is kept in the log for the renderer even when it does not change the footprint.
- **Placement.** The log gives the footprint's min corner (x, z). The item rests on the highest occupied cell under its footprint (gaps under overhangs stay empty, as in a real box). Out of bounds or above the rim is illegal.
- **Removal (overweight unpack only).** An item can come out only if nothing rests on any of its top cells.
- **Log shape.** Events carry `t` (ms since timer start, non-decreasing) and reference pile items by instance id, not tray slot: `place {id, x, z, rot, tip}`, `iwan {id}`, `seal`, `remove {id}`. Packing events must be at or before 180,000 ms; removals within 20,000 ms of the seal and only if the box was over 40 kg at the seal. A run under 20 s is rejected.
- **Daily seed.** `dailySeed("YYYY-MM-DD")` hashes the date string (FNV-1a then splitmix32). Stage 3 decides how the Worker gets the Manila date.
- **Tie-break.** Replay output includes `secondsUsed` (seal time, rounded up). Score stays 0 to 1,000.

## Catalog draft (names only; sizes and grams live in code and get tuned by `sim`)

No real brands. Labels in the render will be fictional.

- **Staples (about 24):** luncheon meat 3-pack, corned beef 3-pack, single luncheon meat can, coffee jar, powdered milk can, toothpaste bundle, bath soap 6-pack, lotion bottle, vitamins, shampoo, sardines 4-pack, tuna 6-pack, Vienna sausage 6-pack, peanut butter jars, instant coffee sachets, hot chocolate tin, deodorant 3-pack, baby powder, pancake mix, cooking oil, hand sanitizer, sponge pack, and a few more.
- **Comfort (about 16):** triangle chocolate, cookies tin, instant noodles bundle, towel set, rubber shoes, folded jacket, chocolate assortment bag, gummy candy bag, bedsheet set, t-shirt pack, jeans, nuts tin, toy box, slippers bundle, perfume gift set, canned ham.
- **Awkward (about 12):** rice cooker, basketball, electric fan, folded comforter, kettle, stand mixer, toaster oven, air pot, flat-pack shoe rack, and a few more.
- **Wildcard (about 5):** karaoke mic set, framed family photo, "pasalubong for the whole barangay" bag, jumbo triangle chocolate, lechon plushie.

## Files

```
package.json              npm workspaces root, scripts: test, typecheck, sim
package-lock.json
tsconfig.base.json        strict, ES2022, noUncheckedIndexedAccess
packages/core/
  package.json
  tsconfig.json
  src/prng.ts             xoshiro128**, splitmix32, int helpers
  src/catalog.ts          item table and types
  src/generator.ts        pile, requests, chats
  src/grid.ts             voxel grid, orientation, drop, remove
  src/replay.ts           log types, state machine, validation
  src/score.ts            score and title
  src/daily.ts            dailySeed
  src/index.ts
  scripts/sim.ts          stats across N seeds
  test/*.test.ts
```

## Dependencies (dev only, exact versions)

| Package | Version | Why |
| --- | --- | --- |
| typescript | 7.0.2 | Strict typing and `tsc --noEmit` checks |
| vitest | 5.1.2 | Test runner named in CLAUDE.md |
| tsx | latest stable, pinned | Runs the `sim` script without a build step |

No runtime dependencies in `core`.

## Tests (written before the code)

- **PRNG:** known-answer vectors from the reference C implementation of xoshiro128** (I'll compile it here to produce them); range helpers stay in range; same seed gives the same stream.
- **Generator:** same seed gives an identical pile; 1,000 random seeds give 1,000 different piles (spec acceptance test); 10,000 seeds all inside both bands; no catalog item more than 3 times including chat items; requests are distinct and present in the pile; 2 to 4 chats, inside the time window, 25 s apart; item count mostly in 45 to 60.
- **Grid:** drop rests on the highest cell under the footprint; overhang leaves gaps; out of bounds and above rim rejected; tip only for tippable items; removal blocked when something rests on top.
- **Replay:** a scripted greedy bot plays many seeds and its logs replay to the same result every time; tampered logs (wrong item, item not in tray, bad position, out-of-order time, past 3:00, removal without overweight, removal after 20 s, under-20 s run) are each rejected; chats fire at the right event; overweight after unpack scores 0 with Naiwan sa bodega.
- **Score and title:** table tests for each ending and the precedence order, and the formula at the edges (empty box, perfect box, weight cap).

## Runnable at the end

`npm test`, `npm run typecheck`, and `npm run sim` (prints band, item count and tier stats for 10,000 seeds).

## Risks

- **Band too tight for some seeds.** Two bands at once with lumpy item sizes can fail to converge. Mitigation: catalog density tuned with `sim` so average g/cell sits near the band's 110 g/cell, plus the deterministic fallback and the 10,000-seed test.
- **TypeScript 7 is new** (native compiler). If it causes friction I'll drop to the latest 5.x and note it.
- **Bot-only replay tests can miss human-shaped logs.** Stage 2 adds real logs from play as fixtures.

## Process note

CLAUDE.md asks for a `stage-1-core` branch. This cloud session is set to push only to `claude/focused-rubin-qxam7q`, so Stage 1 work goes there and reaches `main` by PR.

## What was built

- `packages/core` with `prng`, `catalog` (60 items), `generator`, `grid`, `replay` (the `Run` engine and `replay()`), `score`, `daily`, `constants`.
- `Run` is the one engine for both sides: the client will call `advance(t)` from its timer and `apply(event)` per move; the Worker calls `replay(seed, events)`.
- `npm run sim [-- count metaSeed]` prints pile stats.
- 74 tests: PRNG reference vectors, generator invariants over 10,000 seeds, the 1,000-distinct-piles acceptance test, grid rules, scoring and titles, replay determinism over 200 bot-played seeds, and 20+ tamper cases.
- `.github/workflows/test.yml`: `npm ci`, `npm audit --audit-level=high`, typecheck, tests on PRs and on `main`. Actions pinned by commit SHA. No deploy step; that stays in Stage 3.

## Changes from the plan

- Added `@types/node` (dev only, 26.6.11) so test and sim files typecheck with Node globals. `src` is checked separately with no Node or DOM types, which keeps core pure.
- `allowImportingTsExtensions` in the base tsconfig so imports use `.ts` paths that run unbundled under tsx and Vitest.
- Unpack ends on its own the moment the box drops to 40 kg or under; any later removal is rejected. Removed items are gone, not returned to the tray.
- The item-count test threshold is 75% in 45 to 60 (sim gives 79%, p5 to p95 is 44 to 65). The spread comes from how many awkward items a pile draws.

## Sim results (10,000 seeds)

| Measure | p5 | p50 | p95 |
| --- | --- | --- | --- |
| Items per pile | 44 | 54 | 65 |
| Volume, cells (box = 384) | 423 | 427 | 447 |
| Weight, g | 46,265 | 50,202 | 55,551 |

Tier share 52 / 26 / 17 / 5.5%. No seed failed to land in both bands. About 0.9 ms per pile.

## For Stage 2 tuning (not changed, needs play)

- **Volume clusters at the bottom of the band** (110 to 116%), because the generator stops as soon as it reaches 110%. If piles feel too easy, draw a target volume inside the band per seed.
- **The greedy test bot scores high.** With no time pressure and perfect placement it reaches a median 85% fill and score 905. Titles over 500 runs: Pwede na 250, May magtatampo 213, Kulang pa daw 30, Pro 7. Real drag-and-drop over 3 minutes should land lower, but if "Kulang pa daw" is meant to be the default ending, the bands or the box may need to tighten after Stage 2 playtests.
- Catalog sizes and grams are first-pass numbers for an average density near 117 g/cell.

## Deferred

- Valibot schema for the log (Stage 3, wraps `LogEvent` and `MAX_LOG_EVENTS`).
- Manila-date logic for the Daily Box (Stage 3; `dailySeed` takes the date string).
- Human-played logs as replay fixtures (Stage 2).
