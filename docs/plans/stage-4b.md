# Stage 4b plan: overseas locations

Status: **approved by Fred on 2026-12-07 (draft item lists accepted); all four milestones built and checked on Fred's phone; playtest fixtures from desktop and phone in (2026-12-08)**

## Decisions with Fred (2026-12-07)

| Question | Choice |
|---|---|
| Place names | One city each: **Dubai** (Middle East), **Milan** (Europe), **Tokyo** (Japan), **Los Angeles** (US). Shown on the note, HUD and result card |
| Room style | The OFW's real rented place (modest flat, dorm, shared apartment), not a postcard. Window shadow pattern is the main cue |
| Local items | 10 per location |
| Item lists | Build with the draft lists below; Fred edits after playing |

## Goal

The box gets packed where the OFW works, not in the Philippine sala. Four locations to start (Middle East, Europe, Japan, US), each with its own room and light, and each adding its own local items to the pile. The run's location comes from its seed, so the token, the log format and the Worker's replay do not change. Budgets hold: JS under 250 KB gzipped (174.7 KB now), first load under 1.5 MB (802 KB now), under 100 draw calls, 30 fps floor on Fred's phone.

## Scope

1. **Location from the seed (core).** `locationOf(seed)` derives a location index from the seed with its own PRNG tag, evenly across the four. Free Pack: random per run. Daily Box: the date's seed fixes one location for everyone that day. The generator, the Worker and the client all call the same function, so replay matches with no token change.
2. **Local catalog (core).** About 10 local items per location (spec says about 8; 10 keeps repeats down, see Risks), spread across the four tiers so a local pile still has staples, comfort items, awkward ones and a wildcard. Each catalog row gets an optional `location`; shared rows stay as they are.
3. **Generator (core).** Each draw first picks shared or local at 2 : 1, then the tier, then the item, so about a third of the pile is local. Same volume and weight bands, same `MAX_PER_ITEM`, same request and chat rules. Nanay's requests and chat items can name local items (they're drawn from the same pile).
4. **Item looks (web).** The ~40 new items map onto the existing shape families, with fictional labels per the brand rule. A new family only if an item truly doesn't fit (a rolled rug, a lantern); each new family is one more draw call.
5. **Rooms (web).** One room module with four presets, each changing:
   - **Floor and wall shaders:** existing procedural materials with new parameters (marble tile, tatami, herringbone parquet, carpet).
   - **The window shadow:** the occluder that cuts the sun into the floor stripes gets a different pattern per place (lattice screen, shoji grid, sash window, slatted blinds). This is the cheapest strong cue, since the camera looks down into the box and the window itself is never in frame.
   - **Light:** sun colour, angle and time of day per place.
   - **One or two props at the frame edge** for depth (low-poly, procedural).
6. **Copy (web).** A location line on Nanay's note screen and in the HUD, and on the result screen. Two or three chat lines per location that fit the place. Box decal stays "FOR: NANAY, Brgy. San Roque".
7. **Result.** `stats` gains the location so Stage 5's card and result page can show it. Computed from the seed on the server, never sent by the client.

## Routine calls (mine)

- **No generator version flag.** Nothing is in production yet, so old seeds simply get new piles. The `fred-playtest-2026-12-06` and `bot-baseline` fixtures get regenerated; seed tokens issued before the deploy will fail replay once (a "Not verified" for anyone mid-run at deploy time).
- **Landing screen** (before a seed exists) shows the room of the Daily Box's location for today, so the first thing a player sees matches what Daily Box will give them.
- **Dev panel** gets a location override for Free Pack (`?loc=jp` etc.) for testing and screenshots; ignored by the server, which always derives from the seed.

## Draft local item lists (for Fred to edit)

Generic names only, no brands. Sizes in grid cells (w × d × h), grams before the ±10% spread. Tuned in milestone 1 against the bands.

| Location | Staple | Comfort | Awkward | Wildcard |
|---|---|---|---|---|
| Middle East | Dates gift box (3×2×1, 1.0 kg); Pistachios, big bag (2×2×1, 0.8 kg); Cardamom coffee, 2 tins (2×1×2, 0.5 kg) | Tea glass set (3×2×1, 0.9 kg); Oud perfume set (2×2×1, 0.7 kg); Camel milk chocolate (3×1×1, 0.3 kg); Gold-look jewelry box (1×1×1, 0.3 kg) | Brass lantern (2×2×3, 1.4 kg); Rolled rug (6×2×2, 3.0 kg) | Camel plushie (3×2×2, 0.5 kg) |
| Europe | Chocolate bars, 10-pack (3×2×1, 1.0 kg); Olive oil tin (1×1×3, 1.0 kg); Dried pasta, 5 bags (3×2×1, 2.5 kg); Butter biscuits (3×2×1, 0.5 kg) | Hard cheese, vacuum-packed (2×1×1, 1.0 kg); Wool scarves, 3 (3×2×1, 0.45 kg); Stovetop coffee pot (1×1×2, 0.6 kg) | Winter boots, boxed (3×2×2, 1.6 kg); Souvenir mugs, 6 (3×2×2, 2.0 kg) | Landmark tower model (2×2×5, 0.8 kg) |
| Japan | Cup noodles, 12 (3×2×2, 1.0 kg); Rice crackers tin (2×2×1, 0.5 kg); Green tea, 3 tins (3×1×1, 0.4 kg); Curry roux, 6 boxes (3×2×1, 1.3 kg) | Matcha cookies (3×2×1, 0.5 kg); Bento box set (2×2×1, 0.6 kg); Mascot plushie (2×2×2, 0.3 kg); Folding umbrellas, 3 (3×1×1, 0.9 kg) | Fancy rice cooker (3×3×3, 4.0 kg); Heated table blanket (4×3×2, 2.5 kg) | Waving cat figure (2×2×3, 1.2 kg) |
| US | Protein powder tub (2×2×2, 2.3 kg); Beef jerky, 4 bags (2×2×1, 0.45 kg); Mac and cheese, 12 boxes (3×2×2, 2.5 kg); Mixed nuts, warehouse jug (2×2×2, 1.1 kg) | Hoodie, college-style (3×2×1, 0.7 kg); Peanut butter cups, bulk bag (3×2×1, 1.3 kg); Pain relief tablets, giant bottle (1×1×1, 0.4 kg) | Air fryer (3×3×3, 4.5 kg); Coffee maker (2×2×3, 2.0 kg) | Giant teddy bear, vacuum-packed (4×3×2, 1.2 kg) |

## Files

- `packages/core/src/location.ts` (new): location ids, `locationOf(seed)`.
- `packages/core/src/catalog.ts`: `location` field, local rows.
- `packages/core/src/generator.ts`: shared/local split; `Pile` gains `location`.
- `packages/core/src/replay.ts`, `score.ts`: `stats.location`.
- `apps/web/src/scene/sala.ts` → `room.ts` with four presets; `materials.ts` floor and wall parameters.
- `apps/web/src/scene/items/looks.ts`, `labels.ts`, `geometry.ts`: new items.
- `apps/web/src/copy.ts`, `ui/screens.ts`, `ui/hud.ts`: location lines.
- `apps/worker/src/*`: nothing beyond passing `stats.location` through (it's in the stats JSON already stored).
- `docs/SPEC.md`: Visual direction paragraph rewritten for the four rooms once Fred approves the looks.

## Dependencies

None new.

## Tests

- **Core:** `locationOf` is deterministic and spreads evenly (each location 25% ± 2% over 10,000 seeds); every local item belongs to exactly one location and every location has items in all four tiers; 1,000 seeds per location stay inside the bands and are all distinct; local share is 25 to 40% of items on average per location; requests and chats only name items from the shared list or the run's own location; Daily Box location is the same on client and Worker. Fixtures regenerated, replay tests still prove same seed and log give the same score.
- **Difficulty parity:** the existing bot sim run per location; mean score per location within 5% of the others, so no location is the easy one.
- **Web:** every catalog item maps to a shape family and fits its block in every orientation (existing test picks up the new rows); each room preset builds and keeps the box test's no-intrusion rule; draw calls under 100 in each room with a full box.
- **Browser:** smoke test runs once per location via the dev override; screenshots of each room at a fixed seed for Fred's review.
- **Budgets:** existing JS and first-load checks.

## Milestones (each deployed for Fred to check on his phone)

1. **Core:** locations, local catalog, generator, stats, tests, fixtures. Items render as their nearest existing family; the room is still the sala. Playable, with local items already in the pile.
2. **Item looks:** proper shapes, colours and fictional labels for the new items.
3. **Rooms:** four presets (floor, wall, light, window shadow, props), landing room, location lines on note, HUD and result.
4. **Copy and polish:** per-location chat lines, phone frame-time check in all four rooms, spec Visual direction updated.

## Risks

- **Repeats.** About 54 items per pile, so a third local is ~18 items from a pool of 10, each up to 3 times. Expect most local items to appear twice. If that reads as samey, raise the pool or lower the local share; the sim will show it.
- **Balance.** Local items shift the volume and weight mix per location; the band check and the per-location bot sim catch a location that's too easy or too hard.
- **Brand rule.** Some local items are strongly tied to famous brands (cup noodles, peanut butter cups, chocolate bars). Labels stay fictional and the shapes generic, same as the core catalog.
- **Phone GPU.** New floor shaders could cost more than the current wood. Measured in each room at milestone 4; low-power mode already covers the overrun.
- **Cultural accuracy.** Rooms should feel like an OFW's real rented place (a shared flat, a dorm, a small apartment), not a tourist postcard. Fred's eye is the check.

## Milestone 1: core (built)

- **Locations** (`packages/core/src/location.ts`): Dubai, Milan, Tokyo, Los Angeles. `locationOf(seed)` uses its own PRNG tag, 25% ± 2% each over 10,000 seeds. Daily Box gets its city from the date's seed.
- **Catalog:** 40 local rows (10 per city, every tier). The draft Tokyo list had 11; **Folding umbrellas** dropped to keep 10. `catalogFor(location)` is the shared core plus that city's items.
- **Generator:** each draw picks shared or local at 2 : 1, then tier, then item. `Pile.location` and `RunResult.location`; the Worker stores `location` in the result's stats JSON.
- **Sim, 2,000 seeds** (bot score is the greedy test bot, not a human):

  | City | Items per pile | Local share | Distinct local items per run | Pile weight | Bot score |
  |---|---|---|---|---|---|
  | Dubai | 54.9 | 33.7% | 8.4 | 51.8 kg | 888 |
  | Milan | 53.9 | 31.8% | 8.5 | 53.9 kg | 853 |
  | Tokyo | 49.9 | 32.7% | 8.2 | 50.4 kg | 889 |
  | Los Angeles | 47.6 | 31.0% | 7.9 | 54.2 kg | 858 |

  The bot scored 887 before the change. Spread is about 4%, inside the 5% target. Milan and LA carry denser items (pasta, protein tub, mac and cheese, air fryer), so their piles are heavier for the same volume.
- **Looks:** every new item has a look from the existing shape families, so milestone 2 is refinement rather than first pass. 24 new invented labels fill the label atlas to its 64 slots; cloth, plush and appliances go unlabelled. The rolled rug is a folded-cloth stand-in for now.
- **Fixtures:** `fred-playtest-2026-12-06.json` retired (its logs name item ids that now point at other items). `bot-baseline.json` regenerated; new `bot-locations.json` holds one bot run per city and backs the Worker's submit tests. Fred to export a fresh playtest from the dev panel once this is deployed.
- **Small extras pulled forward:** "Packing in Tokyo" on Nanay's note and a "Packed in" row on the result, so the city is visible while testing. The room is still the sala.
- **Touch e2e** moved from seed 777 to 778 (777's new pile no longer lands the turned item in that spot).

Numbers: JS 177.1 KB gzipped (was 174.7), first load 811 KB. Unit tests: core 91, web 55, worker 40. Browser tests: 14 passed, 4 skipped.

## Milestone order changed (2026-12-07)

Fred expected to see the setting after milestone 1. Rooms moved up to milestone 2; item-look refinement becomes milestone 3.

## Milestone 2: rooms (built)

- **`scene/room.ts`** replaces `sala.ts`. One floor, one wall, one sun, one window occluder, switched in place per city (no extra meshes or draw calls). The sun's direction is the same in every room, so the dust beam, framing and box tests don't move.

  | City | Floor | Wall / baseboard | Window shadow | Light |
  |---|---|---|---|---|
  | Dubai | Large polished porcelain tiles, faint veins | Warm off-white / white | Diagonal lattice screen | Hot, white-gold, strongest sun |
  | Milan | Worn oak herringbone | Pale cream / white | Casement window, two leaves, three panes | Late afternoon, cool sky fill |
  | Tokyo | Tatami with dark cloth borders | Beige / dark wood | Shoji grid | Softer white sun, more room light (as through paper) |
  | Los Angeles | Beige wall-to-wall carpet | White / white | Mini blinds, half open | Golden-hour orange |

- **Landing screen** shows today's Daily Box city (Manila date, same as the Worker; `manilaDate` moved to core). Free Pack switches to its own city when Nanay's note comes up. `?dev&loc=tokyo` pins the landing room for testing.
- **HUD:** city pill top right under the top bar; the chat bubble moved down to clear it.
- **Deferred: props.** The plan had one or two props per room at the frame edge. The camera looks down into the box and little of the room edge is in frame, so they'd cost draw calls for little. Left out unless Fred wants them after seeing the rooms.
- The old varnished-plank sala floor and plaster wall are removed.

Numbers: JS 178.9 KB gzipped (was 177.1), first load 816 KB, no new draw calls. Unit tests: core 91, web 59 (new `room.test.ts`), worker 40. Browser tests: 14 passed, 4 skipped. No console errors in any room.

## Milestone 3: item looks (built)

- **Dubai contrast fix (Fred, 2026-12-07: "the one with the shiny tiles is where the box is difficult to see").** Tiles went from pale, near-mirror beige to a cool mid grey with a satin finish (roughness 0.4 to 0.55), grout and veins darkened to match; sun 5.0 → 4.3; lattice pitch 1.7 → 2.3 so the shadow is less busy. The warm kraft box now stands clear of the floor.
- **New shape family `roll`** (a cylinder lying along x) for the rolled rug: woven bands and a diamond field along the length, a spiral of layers on the ends, cream fringe. One more instanced mesh, so one more draw call only when a rug is in play. Test: rolls get round ends.
- **Rebuilt from parts:** brass lantern (brass base, glass body, brass dome), camel plushie (body, hump, neck, head, four legs; the first version read as a hat), waving cat (ears and a raised paw), coffee maker (base, back tank, hood, glass carafe in front; the first version hid the carafe).
- **Reviewed in the dev gallery** per city (`gallery.html?loc=tokyo`, new filter). The rest of the first-pass looks read fine and are unchanged.
- No new labels: the atlas stays at 64 of 64.

Numbers: JS 179.5 KB gzipped (was 178.9). Unit tests: core 91, web 60, worker 40. Browser tests: 14 passed, 4 skipped.

Left for milestone 4: per-city chat lines, spec Visual direction rewrite, and Fred's phone frame-time check in all four rooms.

## Milestone 4: copy and spec (built)

- **Local chat lines** (`copy.ts`): when a relative's chat asks for a local item, one of three lines for that city names the place ("Nasa Milan ka pala! Hard cheese naman, para sosyal kami dito.", "Nasa States ka na, giant teddy bear na. Yung jumbo ha, para sulit."). Shared-core items keep the old lines. Cosmetic only: picked from the seed and chat index, no effect on replay. No line opens with "Anak," because the sender can be Bunso or a cousin. Test: every local "add" chat over 400 seeds mentions its city, country or region; the copy rules (no em dashes, no brands) cover the new lines.
- **Spec updated** (Fred's Dec 6 setting decision, now written through): landing screen is the OFW's room abroad showing today's Daily Box city; Visual direction describes the rented room abroad; a Rooms table (floor, window shadow, light per city) with the rule that the floor stays darker or cooler than the kraft box; local chat lines in the Player experience; Loading and the 4b build-plan line updated (10 local items, link to this plan).

Numbers: JS 179.9 KB gzipped. Unit tests: core 91, web 61, worker 40. Browser tests: 14 passed, 4 skipped.

## Still open for Stage 4b

- ~~**Fred's phone check**~~ Done 2026-12-08: **16.7 ms** on his mid-range Android (the screen's 60 Hz cap) and **8.4 ms** on his MacBook, across the rooms. Passes the 30 fps floor with room to spare.
- **Fresh playtest fixture:** desktop export added 2026-12-08 as `packages/core/test/fixtures/fred-playtest-2026-12-08-desktop.json` (two Tokyo runs, scores 499 and 649) and `fred-playtest-2026-12-08-phone.json` (two Tokyo runs, 598 and 685). All four replay exactly.
- **Props per room:** deferred in milestone 2; only if the rooms feel bare on the phone.
