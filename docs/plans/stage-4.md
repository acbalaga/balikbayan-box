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
