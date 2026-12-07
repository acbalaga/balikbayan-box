# Stage 4 plan: the look

Status: **approved by Fred on 2026-12-06; milestone 1 in progress**

## Goal

Turn the grey box into the warm, late-afternoon Filipino sala from the spec, built almost entirely from procedural shaders and code-built meshes, while holding the budgets: 60 fps target and 30 fps floor on a mid-range Android, under 100 draw calls, first load under 1.5 MB, JS under 250 KB gzipped. Gameplay, core, replay and the server do not change.

## Scope

1. **Sala set.** Floor (tile or wood plank shader), back wall with a jalousie window, a few low-poly props for depth (a sofa edge, a side table with a framed photo silhouette), all procedural. Late-afternoon key light through the jalousie slats casts stripes across the box; warm bounce fill.
2. **Box.** Corrugated cardboard shader: flute ridges from a sine in the normal, fibre noise in colour, darker torn edges on the flaps, a marker handwriting decal ("FOR: NANAY, Brgy. San Roque") drawn once to a small canvas texture at load (no image download). Open flaps at rest; flaps close for the seal.
3. **Items: procedural meshes by shape family, still instanced.** About 60 catalog items map to roughly 12 families (can, jar, bottle, tin box, carton, bar/triangle, bag/pouch, folded cloth, shoe pair, appliance block, ball, odd/wildcard). One `InstancedMesh` per family, so items cost about 12 draw calls whatever the pile. Each family's mesh fills its item's grid block, so what you see is exactly what the grid uses (no visual overhang that misleads aiming).
   - Per-instance attributes carry colour, a label hue and a variant id, so a corned beef tin and a luncheon meat tin share a mesh but read differently. Fictional labels only (stripes, blocks, a made-up wordmark shape), no real brands.
4. **Materials (custom GLSL via `onBeforeCompile` on three's standard material,** so shadows and tone mapping keep working):
   - Brushed metal with roughness variation for cans and tins; crinkled foil for chocolate.
   - Fake-transmission plastic for bottles: Fresnel rim, tinted body, no real refraction.
   - Packing tape: semi-transparent with an anisotropic sheen and bubble wrinkles; glints during the seal.
   - Fabric for towels, comforter, jackets: soft weave noise.
5. **Light and atmosphere.** One shadow-casting key light (the sun) with a tight shadow frustum around the box; slat stripes from a light cookie computed in the shader (no texture). Dust motes in the beam as one instanced point/sprite draw. Soft contact shadows under items from a cheap baked blob per instance rather than extra shadow maps.
6. **Post-processing, light.** Filmic tone mapping (ACES), a half-resolution bloom on highlights, light screen-space AO, a slight vignette. Written as a small custom pass chain in one module, not three's full `EffectComposer` stack, to protect the JS budget. No depth of field.
7. **Motion.** Short squash on landing; the box flexes slightly as weight goes in; camera eases upward as layers rise (already there). Seal: flaps fold, tape gun runs across in one pass, tape glints. Weigh-in: box lands on a dial scale at the cargo counter, needle swings and settles, red past 40 kg; "Sobra po, Ma'am" opens the box; under the limit a stamp lands and the box slides away.
8. **Low-power mode.** If frame time stays over 33 ms for about 2 seconds, step down in order: dust off, bloom off, AO off, then render scale down to 0.75 then 0.6. Steps back up only after a sustained good stretch, so it doesn't oscillate. Visible in the dev panel.
9. **Reduced motion.** Camera moves become cuts; dust, squash, flex and the tape-gun run switch off (the seal becomes a fade).
10. **No-WebGL2 still.** A small pre-rendered image of the sealed box (generated once from the game's own renderer by a script, committed as a compressed WebP under 60 KB) shown with the existing note.
11. **Clean final frame for Stage 5.** A render-to-target path that draws the sealed box on the scale without HUD, used later for the 1080 × 1350 share card.

## Routine calls (mine)

- Geometry built from code at startup (merged primitives, lathe for bottles and cans, extruded profiles for triangle chocolate and shoes). Built once per family, cached.
- Shader chunks live in `apps/web/src/scene/shaders/*.glsl`, imported as strings by Vite (no runtime fetch).
- Loading order per spec: the sala and box render first; item families and shader variants compile in the background while Nanay's note is up, using `renderer.compileAsync` so the first drop doesn't hitch.
- Colour and lighting tuned in linear space with sRGB output; palette kept warm and limited so it reads on cheap phone screens.
- Grid and gameplay stay authoritative: meshes only mirror `Run` state.

## Files

```
apps/web/src/scene/
  scene.ts            orchestration (shrinks: delegates to the modules below)
  sala.ts             room, window, props, sun and slat cookie
  box.ts              cardboard box, flaps, decal canvas, flex
  items/families.ts   catalog item → family, per-instance variant data
  items/geometry.ts   procedural family meshes
  items/instanced.ts  one InstancedMesh per family, drop and squash
  materials.ts        onBeforeCompile material builders
  shaders/*.glsl      cardboard, metal, foil, plastic, tape, fabric, dust, post
  post.ts             tone map, bloom, AO, vignette
  sequences.ts        seal, weigh-in, stamp, unpack open
  quality.ts          low-power controller
scripts/still.ts      renders the no-WebGL2 still
```

## Dependencies

None new. three's addons are imported file by file only where they save real work (for example a lathe or rounded-box helper), and each is listed in the build notes.

## Tests

- **Unit:** every catalog item maps to a family; each family mesh fits inside its item's block in every orientation (rot and tip), so visuals never overhang the grid; low-power controller steps down and back up on scripted frame times without oscillating; reduced-motion switches.
- **Browser (existing smoke tests keep passing):** draw calls under 100 with a full box (raised from the current check by packing many items); no shader compile errors or console errors; the seal and weigh-in sequences complete and the result appears; the no-WebGL2 page shows the still.
- **Budgets as tests:** first load under 1.5 MB, JS under 250 KB gzipped, and a new check that the landing view's assets stay under 600 KB (spec, Loading).
- **Performance on a real phone:** Fred plays the deployed build on his mid-range Android with `?dev` showing frame time and the current quality step. This is the spec's 30 fps acceptance test; it can't be faked in CI.
- **Look review:** screenshots at fixed seeds and camera positions committed to the plan for Fred's side-by-side review against the reference demos.

## Milestones (each one deployed for Fred to look at on his phone)

1. **Light and box:** sala, sun through the jalousie, cardboard box, tone mapping. Items still plain blocks. First real-phone frame-time reading.
2. **Items:** shape families, materials, contact shadows, drop squash.
3. **Atmosphere:** dust, bloom, AO, vignette, low-power mode.
4. **Sequences:** seal with tape, weigh-in, stamp, unpack, reduced-motion versions, still render, clean final frame.

## Risks

- **Phone GPU cost.** Shadows, bloom and AO are the expensive parts. Mitigation: one shadow map with a tight frustum, half-res post, low-power steps, and a real-phone reading at milestone 1 before building more on top.
- **Shader compile hitches** on first use, worst on Android. Mitigation: `compileAsync` during Nanay's note; family count kept small.
- **Readability vs looks.** A pretty scene can make it harder to see where an item lands, which was the main pain in rounds 1 and 2. Mitigation: the landing ghost, outlines and layer tint stay; any visual that hurts aiming loses.
- **JS budget.** 145.6 KB gzipped now, limit 250 KB. Post-processing written in-house to avoid pulling in large addon chains. Measured at every milestone.
- **"No real brands"** gets harder once items look real. Labels are abstract shapes and invented marks; the copy test's brand list also runs against any text drawn into textures.

## Decisions with Fred (2026-12-06)

| Question | Decision |
| --- | --- |
| Item mesh detail | About 12 shape families with per-item colour and fictional label variants |
| Look reference | The spec's description; Fred reviews screenshots and the phone build at each milestone |
| Review cadence | Phone check per milestone (4 milestones), frame rate read before moving on |

## Milestone 1: light and box (built)

- **Sala** (`scene/sala.ts`): varnished plank floor and plaster wall with baseboard, both procedural (`scene/materials.ts`). Warm hemisphere light for the room's shade.
- **Sun through a jalousie:** a distant spotlight with no falloff (near-parallel rays, and the cone keeps light off the rest of the room). The window frame and 7 slats are one instanced mesh on a layer only the sun's shadow camera renders, so they are never drawn but cut the light into stripes that land correctly on the floor, the box and every item.
- **Sun direction changed from the plan's "behind the box":** from behind, the back wall shaded the whole inside and the stripes fell on the floor in front. The sun now comes from the camera side, a little left, about 58° up. Only the see-through front wall (which casts no shadow) stands between it and the packing.
- **Box** (`scene/box.ts`): corrugated cardboard shader (fibre noise, blotches, faint flute ridges as a bump, pale cut edge on the rim, darker torn edge on the flaps). Back and side walls solid; front wall see-through below a solid rim strip so the low layers stay visible; four flaps open outward, the front one hanging down so it doesn't hide the top layer. "FOR: NANAY / Brgy. San Roque" in the note's handwriting font, drawn once to a canvas.
- **Tone mapping:** ACES filmic. The landing ghost and held item are not tone mapped, so green, red and the item colour stay crisp.
- Items are still plain blocks (milestone 2).

Numbers: 29 draw calls in play (limit 100), 681 KB total, 148.4 KB JS gzipped. Frame time can't be judged here (software rendering); Fred's phone reading is the check for this milestone.

### Milestone 1 phone check (Fred, 2026-12-06)

- **Frame time: 16.7 ms** in play on Fred's mid-range Android, the screen's refresh cap (60 fps). Passes the 30 fps floor with room for milestones 2 and 3.
- **Cardboard poking into the box (fixed):** the side flaps were built with their width along x and then rotated about z, which stood each one up as a sheet across the middle of the box. They are now built with their width along the hinge (z). A unit test (`apps/web/test/box.test.ts`) checks that no wall, flap or decal reaches into the packing space.
- **Box not opaque enough (fixed):** front wall opacity 0.3 → 0.8, and the front flap is solid like the others. Low layers now show only faintly, as through thin cardboard. To keep aiming low workable, the landing ghost's outline draws on top of everything. The address decal draws after the wall so the marker stays crisp.
- **Front wall, second pass (Fred, same day):** 0.8 was too hard to see through. Front wall and front flap now both 0.5. Side flaps fine as fixed.

### Turnstile "Not verified" (2026-12-06, open)

- Live checks from this session: an empty submit gets past the config check (both Turnstile secrets present and not test keys); a real seed token with a valid log and a fake Turnstile response is rejected at Turnstile (`403 turnstile`). So token, schema and timing work in production.
- A Turnstile failure shows "Couldn't reach the server to verify this run" with Retry; "Not verified" means a later step refused the run (replay or token reuse). Which one Fred saw is not known yet.
- The result screen now shows the server's short reason code under the status line (no personal data), so the next failed run names its own cause.

## Milestone 2: items (built)

**Fred's direction (2026-12-06):** "use familiar brand colors but change their names." Read as: colour pairings a Filipino shopper knows from the grocery shelf (blue and yellow luncheon meat, red corned beef, green chocolate drink tin, gold triangle bar with red ends), with invented names on the labels and plain band and block layouts. No real names, logos or copied package designs, so the CLAUDE.md brand rule still holds. The tray cards keep their generic names ("Corned beef, 3-pack").

- **Looks** (`scene/items/looks.ts`): every catalog item is a few parts, each a shape family filling a sub-box of the item's grid block. Multi-packs are several parts (three cans in a 3-pack, 24 rolls of toilet paper), appliances are built from a few (stand mixer: base, column, head, steel bowl). Unit tests check every part stays inside its block and round shapes get square footprints.
- **10 shape families** (11 after the phone check added `flask`) (`scene/items/geometry.ts`), built from code in a unit cube: can, jar, bottle, carton, triangle bar, pouch, folded cloth, appliance drum, ball, flat tin. The plan said about 12; shoes and bags ended up as boxed cartons, and rolls are a can pattern, so 10 covers the catalog.
- **One instanced mesh per family** (`scene/items/instanced.ts`): 10 meshes whatever the pile, so draw calls stay flat (35 to 37 in play with several families; worst case about 29 + 2 × 10). A unit test pins the mesh count.
- **Materials** (`scene/items/itemMaterial.ts`): one patched standard material per family; per-instance colour, accent, ink, pattern, label slot and tint. Patterns per pixel: label bands, printed lids, tinplate rims, glass with fake Fresnel, clear plastic, crimped foil, woven plaid (the barangay bag), towel stripes, denim, florals, quilting, a window box with a toy robot, a framed family snapshot, basketball seams, a plush lechon with eyes, ears and an apple.
- **Invented label names** (`scene/items/labels.ts`): 40 names drawn once into a 1024 × 1024 canvas atlas in the display font (renamed after the phone check, see below). Lettering is fitted to each part's real size so it never stretches. The brand test now covers these names, with the shelf brands whose colours the looks borrow added to its list.
- **Pose:** items draw with the rotation and tip the player chose (the session records them; the grid keeps only sizes). Tipping lays an item on its back, label up. A unit test checks every legal pose puts every part inside the placed block.
- **Drop squash:** items fall in and squash briefly about their base on landing (off with reduced motion).
- **Shader warm-up:** all family shaders compile with `compileAsync` at startup, while the start screen and Nanay's note are up.
- **Contact shadows:** not built. The sun's shadow map already grounds items in the light, and the soft contact cue in the shade is the AO pass in milestone 3.
- **Dev gallery** (`apps/web/gallery.html`, `npm run dev --workspace @balikbayan/web`, then `/gallery.html`): every item laid out on the sala floor for review. Filters: `?tier=staple`, `?tip`, `?rot=1`, `?only=kettle,basketball`. Not part of the build.

Bugs found on the way: labels smeared into lines because the label slot arrived as an interpolated float (fixed by rounding before splitting into row and column); high metalness read as black without reflections (metals capped near 0.6).

Numbers: 35 to 37 draw calls in play (limit 100), 167.9 KB JS gzipped (was 148.4; most of the increase is three's extrude and shape code for tins and triangle bars, the first thing to trim if the budget gets tight). Frame time is Fred's phone check.

### Milestone 2 phone check (Fred, 2026-12-06)

- **"Not verified", code `server`:** the Worker's catch-all. Fred's six exported runs all replay cleanly and match their scores, and earlier live checks passed the token, schema, timing and Turnstile steps, so the throw comes from D1 (claiming the token or saving the result). Most likely the production database has no tables: `npm run deploy` applies migrations after `wrangler deploy`, but only if Workers Builds runs that command. The Worker now names D1 failures with their own short codes (`db_schema` for missing tables, `db_unbound` for no binding, `db` for anything else; never the driver's message), and the client treats them as retryable. Router test covers all three.
- **"Tap again to seal" spilled out of its button:** the four action buttons share the row in quarters. The armed label is now "Tap again" (plain English, per the copy rule), the action buttons use less side padding and clip instead of spilling, and the smoke test checks the armed label fits.
- **Shampoo didn't read as shampoo:** new `flask` family, a squeeze bottle: oval body (thinner front to back), soft shoulder, flip-top cap with a hinge line and thumb notch, a wave band low on the body, the name on the front. 11 families now; the shampoo adds its mesh's draw calls only when one is in the box.
- **Review sheets:** every item rendered alone, numbered, with its tray name, label name, shape families and colours, one sheet per tier, so Fred can call out items by number. The gallery takes `?min=N` for close framing of a single item.

### Label names and setting (Fred, 2026-12-06)

- **Label names are playful nods.** Fred asked about letter-swapped brand names (Tolberone, Necsafe). Agreed instead: names that hint at the product or a Filipino in-joke, never a respelled brand, because letter swaps still read as the brand and, with the shelf colours, invite takedowns. 30 labels renamed: ULAM AGAD (luncheon meat), BAKA NAMAN (corned beef), GISING NA (coffee), TANGKAD (powdered milk), SMILE PO (toothpaste), BANGO ULI (soap), KINIS (lotion), SIGLA PA (vitamins), BANLAW (shampoo), TIPID ULAM (sardines), TUNA-TUNAY (tuna), PULUTAN (Vienna sausage), SIGE TAKBO (chocolate drink), KILI-KILI OK (deodorant), BEBE BANGO (baby powder), GISA GISA (cooking oil), HUGAS KAMAY (sanitizer), KUSKOS LANG (sponges), PALAMAN KING (chocolate spread), TRIYANGGULO (triangle chocolate), SEWING KIT? (butter cookies tin), PANCIT AGAD (noodles), PORMA (rubber shoes), AGAWAN (assorted chocolates), HAMON PASKO (ham), PANG-MALL (shoulder bag), SAING MASTER (rice cooker), PURO HANGIN (stand fan), INIT ULO (air pot), BIRIT QUEEN (karaoke). Kept: HOTKEYK, KAPE TAYO, MANI-MANI, OATSKI, SALU-SALO, KULIT, KUTKUTIN, BAKAL BOY, AMOY ABROAD, BUUIN MO. The spec's brand rule now says this.
- **Overseas setting:** the box gets packed where the OFW works (Middle East, Europe, Japan, US to start), location random per run from the seed, shared core items plus about a third local items. Recorded in the spec as Stage 4b, after milestone 3 of this stage, with its own plan.
- **`server` traced (2026-12-07):** production D1 has a `tokens` table (8 token claims, 0 errors in D1 metrics) but no `d1_migrations` table, so `wrangler d1 migrations apply` has never run there and `results` was never created: every verified run claimed its token, then failed to save. `0001_init.sql` now uses `IF NOT EXISTS`, so applying it to this half-made database creates `results`, keeps `tokens` and records the migration (checked against a local copy in the same state). Fred sets the Workers Builds deploy command to `npm run deploy` so migrations run on every deploy.

## Milestone 3: atmosphere (built)

- **Post-processing** (`scene/post.ts`), in-house rather than three's EffectComposer: the scene renders into a 4× MSAA half-float target with a depth texture (8-bit if the GPU can't render to half float); a half-res ambient obscurance pass from depth only (8 spiral taps, normals rebuilt from depth); a half-res bloom (bright pass, horizontal and vertical 9-tap blur); a final pass that multiplies in the AO, adds the bloom, then applies ACES and sRGB. 5 extra draw calls.
- **Vignette:** a CSS radial gradient over the canvas and under the UI, so it costs no shader time and survives every quality level.
- **Aiming aids stay crisp:** the held item, landing ghost and guide lines moved to an overlay scene drawn after post-processing, straight to the screen. Through the post chain, tone mapping and AO had washed out the green and red landing cue (the plan's rule: anything that hurts aiming loses).
- **Dust** (`scene/dust.ts`): 320 motes in the sun beam, one Points draw, all motion in the vertex shader, fading at the beam's edge and ends. Off with reduced motion.
- **Low-power mode** (`scene/quality.ts`): steps down after about 2 s of frames over 33 ms, in the plan's order: dust, bloom, AO, render scale 0.75, 0.6. Steps back up after 8 s of good frames, and each failed try doubles that wait (to 2 minutes), so a phone on the edge settles instead of flickering. With AO and bloom both off, the scene renders straight to the screen. 8 unit tests with scripted frame times. `?q=N` pins a level for testing; the dev panel shows the current one.
- **Shader warm-up** now compiles the scene for the post target, the post passes and the overlay.

Numbers: 41 draw calls at full quality with items in play, 35 at level 3 (limit 100). JS 172.0 KB gzipped (was 167.9), first load 758 KB. A new browser test pins full quality and checks it compiles without errors and stays under 100 draw calls. Frame time on a real phone is Fred's check; in CI's software renderer the controller steps down by itself, as it should.

## Milestone 4: sequences (built)

- **Timelines are pure** (`scene/sequences.ts`): `sealPose(kind, t, reduced)` says where every moving part is at time t, and the scene and HUD only apply it. Three kinds: `pass` (sealed under the limit, or unpacked back under it), `over` (sealed over the limit) and `fail` (unpack ran out still over). Unit tests check the end states, that side flaps close before the long flaps, that tape only runs on a shut box and the stamp only on tape, the 40 kg mark on the dial, and that reduced motion has no in-between values.
- **Seal:** the short side flaps fold under, the long flaps fold over them, the front flap swings up from where it hangs and the see-through front wall turns plain cardboard (it's a shut box now, and it writes depth again so AO doesn't trace the hidden items onto it). Packing tape runs along the seam in one pass, then a glint crosses it once (a band in the tape's emissive, so bloom catches it). Box test checks no flap reaches into the packing space open, closing or sealed, and that sealed flaps cover the whole opening with the long flaps over the side flaps.
- **Weigh-in, a deviation to confirm:** the plan put the box on a 3D dial scale. Built instead as a dial in the HUD (top right, 0 to 60 kg, green to 40, red past it, kg readout under the needle), because the camera looks down into the box and a scale under it would be off screen or cost the framing. The needle swings in on a spring and settles. During the unpack it stays up and follows the weight down as items come out.
- **Over:** flaps shut, needle into the red, "Sobra po, Ma'am." with the unpack help, flaps pop back open. 1.4 s, because the 20 s unpack window starts at the seal; taps on items wait until the flaps are open.
- **Under:** flaps, tape, dial, then the PASOK stamp lands on the front flap (stencil letters in a double frame, worn red ink, seeded speckle) with "Okay na po. Pasok!". 2.6 s, then a 0.7 s beat, then the result. **Second deviation:** no slide-away; the sealed, stamped box stays in the scene behind the result.
- **Still over after the unpack:** flaps shut, needle in the red, no tape or stamp, "Sobra pa rin po. Next!" (new counter line), then the result.
- **Banner** moved low on the screen during sequences, clear of the stamp.
- **Reduced motion:** the same states as cuts (shut at once, dial and needle at the reading, stamp at 0.7 s, result at 1.5 s; over reopens at 0.7 s). No glint.
- **Fixed on the way (older bug):** a tap on Seal ends the packing phase inside the click, so the frame loop never saw the change: the tray and buttons stayed up after an under-limit seal, and over the limit "Sobra po" never showed. The game now tracks the phase across frames.
- **Clean final frame** (`GameScene.captureFrame(w, h)`): renders the box at any size at full quality with no HUD, aiming aids or dust, camera settled and pulled back a little, and returns a data URL. Stage 5's share card uses it. Dev builds expose it as `window.__bbCapture`.
- **No-WebGL2 still** (`apps/web/public/still.webp`, 720 × 480, 35 KB): made by `scripts/still.ts`, which plays a practice run in a browser, seals it, waits for the stamp and captures a frame. Shown on the no-WebGL2 screen above the note. The browser test checks it loads under the CSP and stays under 60 KB.
- **Not built:** the box flexing as weight goes in (left out of this milestone's list).

Numbers: JS 174.6 KB gzipped (was 172.0), first load 802 KB with the still. Tape and stamp add 2 draw calls only while visible. Unit tests: core 81, web 55, worker 40. Browser tests: 14 passed, 4 skipped (touch on desktop, as before).

## Feedback fix: desktop keyboard shortcuts

- Keys remapped at Fred's request: E rotates, R tips the item on its side (T still works), Space or Enter drops, 1 to 3 pick from the tray, L leaves the picked item.
- Buttons and tray cards show key hints (`<kbd>`) only under `(hover: hover) and (pointer: fine)`, so phones and tablets never see them. Buttons carry `aria-keyshortcuts`.
- Spec Controls line updated to match.
