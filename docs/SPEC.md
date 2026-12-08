# Balikbayan Box: End-to-End Build Spec

Source of truth for the build. Exported from the planning doc on Dec 5, 2026, with the domain decision updated (acbalaga.dev registered).

## Summary and success criteria

Balikbayan Box is a 3-minute browser game: pack a randomly drawn pile of pasalubong into a 3D balikbayan box under a weight limit while relatives keep adding requests, then share a result card. It is rendered in real-time WebGL with custom shaders, runs on mid-range phones, and deploys on Cloudflare with no accounts and no personal data.

| Criterion | Measured as | Target |
| --- | --- | --- |
| Visually appealing | Frame rate on a mid-range Android phone; first-load size; render quality review | 60 fps target, 30 fps floor; under 1.5 MB first load; passes a side-by-side look against the shader demos that inspired it |
| Randomness of items | Distinct item piles across seeds; repeat rate in a run | No two of 1,000 test seeds give the same pile; no item more than 3 times in one run |
| Secure end to end | Server-verified scores, no PII, strict headers, rate limits | Every shared score re-computed by the server; 0 high or critical findings in a pre-launch security review |
| Shareable results | Result image with box render and weight; link preview | One-tap share on mobile; link unfurls with a server-made card on LinkedIn, Messenger, Facebook and X |

The joke works only if the pile is always slightly too big for the box. Every seed is tuned so that roughly 110 to 130% of the box volume arrives, which makes "kulang pa" the default ending and a perfect pack something to brag about.

## Player experience

One run takes about 3 to 4 minutes: a 3:00 packing timer plus the intro and the weigh-in. Language is English with Filipino terms.

1. **The OFW's room abroad, late afternoon.** An open box sits on the floor of a rented place in Dubai, Milan, Tokyo or Los Angeles, sunlight through the window, dust in the light. The start screen shows the room of today's Daily Box city. Two buttons: **Daily Box** (everyone gets the same pile and city today) and **Free Pack** (a fresh random pile in a random city).
2. **The list from Nanay.** A handwritten note slides in with 3 named requests for this run ("Lotion for Tita Baby", "Shoes for Kuya, size 11"). Timer starts.
3. **Packing.** A tray shows the next 3 items from the pile. Drag an item over the box, rotate it with a tap or a button, release to drop it. It settles on whatever is below. The scale reading and fill percentage update live.
4. **Group chat interruptions.** 2 to 4 times per run, a chat bubble arrives from a relative and adds a request or swaps one ("Pasabay daw ng rice cooker si Tito Boy"). Fulfilling it means finding room for something awkward. When the request is a local item, the relative says where you are ("Nasa Milan ka pala! Hard cheese naman, para sosyal kami dito").
5. **Seal.** At 0:00, or when the player taps Seal, the flaps close and a tape gun runs across in one pass.
6. **Weigh-in at the cargo counter.** The box lands on a dial scale. Over the limit: "Sobra po, Ma'am", the box opens, and the player gets 20 seconds to pull items out. Under the limit: the box is stamped and slides away.
7. **Result.** A final render of the sealed box with the weight, fill %, requests met and a title, plus Share and Play again.

**Endings (titles on the result card)**

| Outcome | Title |
| --- | --- |
| 95% fill or more, all requests met, under the limit | Certified Balikbayan Pro |
| 80 to 94% fill, under the limit | Pwede na, Tita-approved |
| Under 80% fill | Kulang pa daw |
| A request skipped | May magtatampo |
| Overweight and could not fix it in time | Naiwan sa bodega |

Titles are picked by the server from this fixed list. Players never type text, which removes moderation as a problem.

## Visual direction

The look is a warm, photographic-feeling rented room abroad, where an OFW packs the box home, made almost entirely from procedural shaders, so it stays light: no texture downloads beyond a few small decals. Three.js handles the scene. The materials are custom GLSL. Item meshes are fully procedural (built from code, no model downloads).

**Hero materials (procedural, written as shaders)**

- **Corrugated cardboard:** flute ridges from a sine pattern in the normal map, fibre noise for colour variation, darker torn edges on the flaps, marker handwriting decal ("FOR: NANAY, Brgy. San Roque").
- **Packing tape:** semi-transparent with an anisotropic sheen and small air-bubble wrinkles. The seal moment should glint.
- **Tin cans and foil:** brushed metal with roughness variation. Chocolate bars get crinkled foil.
- **Plastic bottles:** fake transmission with Fresnel edges and a tinted body, which is far cheaper than real refraction.
- **Light:** low sun through the room's window, so the window's shadow pattern falls across the box. Volumetric dust motes in the beam. Soft contact shadows under every item.

**Rooms (one per city, picked by the run's seed).** A modest rented flat, dorm or shared apartment, not a tourist postcard. The camera looks down into the box, so the floor, the light and the window's shadow carry the place. The sun comes from the same direction in every room.

| City | Floor | Window shadow | Light |
| --- | --- | --- | --- |
| Dubai | Large porcelain tiles, cool mid grey, satin | Diagonal lattice screen | Hot, white-gold |
| Milan | Worn oak herringbone | Casement window, two leaves, three panes | Late afternoon, cool fill |
| Tokyo | Tatami with dark cloth borders | Shoji grid | Softer, as through paper |
| Los Angeles | Beige wall-to-wall carpet | Half-open mini blinds | Golden hour |

The floor must stay darker or cooler than the kraft box so the box always reads (the first Dubai tiles were pale and glossy and the box got lost).

**Post-processing:** filmic tone mapping, subtle bloom on highlights, light ambient occlusion, a slight vignette. No heavy depth of field (it costs too much on phones).

**Motion:** items drop with a short squash on landing; the box flexes slightly as weight goes in; the camera eases around the box as layers rise so the player always sees the top layer.

**Brand rule:** no real brand names, logos or packaging designs. Items read as "luncheon meat", "corned beef", "triangle chocolate" through shape and colour alone, with fictional labels. The courier is fictional too. Label names are playful nods: a hint at the product or a Filipino in-joke (BAKA NAMAN, SEWING KIT?), never a real brand respelled or with letters swapped.

**Performance budget**

| Item | Budget |
| --- | --- |
| First load, all assets | Under 1.5 MB |
| JavaScript, gzipped | Under 250 KB |
| Draw calls per frame | Under 100 (instanced items) |
| Frame rate, mid-range Android | 60 fps target, 30 fps floor |
| Low-power mode | Auto-drops resolution, bloom and dust when frame time stays over 33 ms |

If WebGL2 is not available, the page shows a still render of the box with a short note rather than a broken canvas.

## Item randomness

Every run's pile comes from one 32-bit seed fed into a deterministic PRNG (xoshiro128**), so the same seed always gives the same items, order, requests and chat interruptions. The client and the server run the same code, which is what makes scores verifiable.

**Catalog: about 60 items in 4 tiers**

| Tier | Share of a pile | Examples | Role in the game |
| --- | --- | --- | --- |
| Staples | About 55% | Luncheon meat, corned beef, coffee jars, toothpaste, bath soap, lotion, vitamins | Small, dense, easy to fill gaps with |
| Comfort | About 25% | Triangle chocolate, cookies tin, instant noodles, towels, rubber shoes, jackets | Medium size, mixed weight |
| Awkward | About 15% | Rice cooker, basketball, electric fan, folded comforter, kettle | Large or odd shapes that break neat layers |
| Wildcard | About 5% | Karaoke mic set, framed family photo, "pasalubong for the whole barangay" bag | Rare, funny, and worth a shareable mention on the result card |

**Draw rules**

- Weighted draw by tier, then by item within the tier.
- No item appears more than 3 times in one run.
- Total pile volume lands between 110% and 130% of the box's volume, and total weight between 115% and 140% of the limit. The generator re-draws the tail of the pile until both are inside the band.
- Each item has its own small random variation in weight (plus or minus 10%), so the same item is not always the same weight. This is also drawn from the seed.
- Nanay's 3 requests are drawn from items guaranteed to be in the pile. Chat interruptions (2 to 4) add or swap a request at seeded times.

**Two modes**

- **Daily Box:** the seed is derived from the date in Manila time, so everyone packs the same pile that day and results are comparable.
- **Free Pack:** the server issues a random seed per run.

In both modes the seed comes from the server inside a signed token, never from the client. See Security.

## Packing and weight rules

The box is a voxel grid with a height map, which keeps the physics simple enough to replay exactly on the server and still looks like real packing on screen.

- **Grid:** the box interior is 8 wide × 6 deep × 8 high cells. Each item occupies a block of cells (a can is 1×1×1, a rice cooker 3×3×3, shoes 3×2×1).
- **Placement:** the player picks a column position (x, z) and a rotation. The item drops until it rests on the highest occupied cell under its footprint. No floating, no overlap.
- **Rotation:** 90-degree turns on the vertical axis, plus a "tip on its side" toggle for items that allow it (shoes yes, rice cooker no).
- **Limits:** an item that would stick out above the box rim cannot be placed. Items cannot be moved once dropped, except during the overweight unpack, where only the top item in a column can come out.
- **Weight limit:** 40 kg, a game rule and not a claim about any courier's real limit. The scale shows the live total; the needle turns red past the limit.

**Scoring** (0 to 1,000, computed only from the verified placement log)

```
Score = 1000 × (0.5·F + 0.3·R + 0.2·W)
```

F is the fraction of box volume filled, R the fraction of requests met, and W the weight used divided by the limit (capped at 1). A box still overweight at the end of the unpack scores 0 and gets the "Naiwan sa bodega" title. Ties break by fewer seconds used.

## Shareable results

Sharing has two layers: a screenshot the player's phone shares directly, and a link whose preview the server draws. The server never accepts an image from a player, which closes off image uploads as an abuse route.

**1. The screenshot (made on the device)**

- After the seal, the game renders one final frame of the sealed box on the scale and composes a 1080×1350 portrait card on a canvas: the render, the weight ("38.6 kg / 40 kg"), fill %, requests met, the title, the date, and the site address.
- **Share** uses the Web Share API with the image file on phones. On desktop it falls back to Download image plus Copy link.

**2. The link (made on the server)**

- Submitting a run returns a short result link: `/r/{id}`, where the id is 10 random characters.
- That page serves Open Graph tags pointing to `/og/{id}.png`, a 1200×630 card the Worker draws from the verified numbers (weight, fill %, title, score), using a pre-rendered illustration of the sealed box in the run's city as the background. Everything but the numbers is built ahead of time, so drawing a card fits the Workers Free plan's 10 ms of CPU.
- Opening the link shows the result and a "Pack your own" button. Daily Box links also say "Same pile as today's challenge. Can you beat 38.6 kg?"

**What a result stores:** id, mode, seed, the placement log, the computed stats, the title, and the created time. No name, no IP address, no device data. Results expire after 180 days.

## Architecture on Cloudflare

One Cloudflare Worker serves the static game files and a four-route API, with D1 for results and the edge cache for share cards. There is no other server.

```
Player's phone ──HTTPS──┐
Link preview bots ──────┤
                        ▼
        ┌──────────── Cloudflare ────────────┐
        │ Edge protection: WAF rate limit,   │
        │ Turnstile, strict headers          │
        │        │                 │         │
        │  Static assets      Worker API     │
        │  (HTML, JS,         /api/seed      │
        │   shaders)          /api/result    │
        │                     /r/{id}        │
        │                     /og/{id}.png   │
        │                  │      │      │   │
        │               D1  Secrets  Edge cache
        └────────────────────────────────────┘
                        ▲
   GitHub Actions: tests, npm audit
   Workers Builds (Cloudflare Git integration): wrangler deploy on merge to main
```

The phone plays the whole game locally and talks to the Worker only twice per run: once for a signed seed, once to submit the placement log.

| Route | Does | Cached |
| --- | --- | --- |
| `GET /api/seed?mode=daily\|free` | Returns a signed, 15-minute, single-use seed token | No |
| `POST /api/result` | Checks Turnstile and token, replays the log, stores the verified result, returns the result link | No |
| `GET /r/{id}` | Result page with Open Graph tags | Yes, at the edge |
| `GET /og/{id}.png` | 1200×630 share card drawn from stored numbers | Yes, at the edge |

Expected cost: within Cloudflare's free tiers for Workers, D1 and Turnstile at launch traffic.

## Security end to end

The design holds nothing worth stealing and trusts nothing the browser sends: no accounts, no personal data, no user text, no user images, and every score re-computed on the server.

| Threat | What could happen | Control |
| --- | --- | --- |
| Faked scores | Someone posts a perfect 1,000 without playing | Client sends only the seed token and the placement log. The Worker replays the log with the shared packing code and computes the score itself. Illegal moves reject the whole run |
| Chosen seeds | A player farms an easy pile | Seeds come from the server inside a token signed with HMAC-SHA256 (secret in Workers Secrets). The token carries the seed, mode, and issue time, expires after 15 minutes, and is single-use (its id recorded in D1) |
| Bots and spam | Thousands of fake results fill storage | Cloudflare Turnstile (invisible) on submit; rate limiting rule of 10 submits per minute per IP; payload capped at 16 KB; runs shorter than 20 seconds rejected |
| Malicious input | Oversized or malformed JSON, injection | Schema validation on every request (Valibot); parameterised D1 queries only; result ids checked against a fixed pattern before any lookup |
| Cross-site scripting | Injected script in the result page | No user-supplied text anywhere; titles from a fixed list; strict CSP: `default-src 'self'`, no inline script, no third-party origins |
| Clickjacking and leaks | Site framed or referrers leaked | `frame-ancestors 'none'`, HSTS with preload, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, a tight `Permissions-Policy` |
| Abusive share images | Offensive picture shown under the site's name | Server draws every preview card from numbers; no image upload endpoint exists |
| Supply chain | A compromised npm package | Lockfile committed, exact versions, Dependabot alerts, three.js bundled and self-hosted (no CDN script), `npm audit` in CI |
| Secret exposure | HMAC key or API token in the repo | Secrets only in Workers Secrets; the deploy token is held by Workers Builds on Cloudflare, not in GitHub; secret scanning on the repo |
| Privacy | Personal data collected without need | No cookies, no analytics beyond cookieless Cloudflare Web Analytics, IPs used only transiently by the rate limiter and never stored |

**Before launch:** audit the repo for security issues, test each control above with a scripted attack (forged token, replayed token, tampered log, oversized payload), and check the headers with an external scanner.

## Performance, accessibility, privacy

- **Loading:** the landing scene and its room render first (under 600 KB). Item geometry and shader variants load in the background while Nanay's note is on screen.
- **Caching:** static assets get hashed filenames with year-long cache headers; the result page and OG image are cached at the edge after first render.
- **Controls:** touch first (drag, tap to rotate), with mouse and keyboard on desktop (arrow keys move, E rotates, R tips the item on its side, Space drops, 1 to 3 pick from the tray, L leaves an item; key hints show on the buttons on desktop only).
- **Reduced motion:** honours the system setting. Camera moves become cuts, dust and squash animations switch off.
- **Readability:** UI text at 16 px minimum, contrast at WCAG AA, and the scale and fill read as numbers too, not only as a needle or colour.
- **Screen readers:** the result page has a text summary of the run; the game canvas itself is labelled as a game.
- **Privacy notice:** one short page stating that nothing personal is collected and results expire after 180 days.

## Build plan

Five stages. Each ends with something playable or deployable.

1. **Core logic (no graphics).** Shared TypeScript module: PRNG, catalog, pile generator, height-map packing, scoring. Unit tests prove the same seed and log always give the same score.
2. **Playable grey box.** Three.js scene with plain boxes for items, drag, rotate, drop, timer, scale. Tune pile size and weight bands by playing it.
3. **Server and security.** Worker routes, signed seed tokens, replay verification, D1 tables, Turnstile, rate limits, headers. Deployed to a preview URL.
4. **The look.** Shaders, sala lighting, procedural item meshes, post-processing, seal and weigh-in animations, low-power mode.
4b. **Overseas locations.** The box is packed where the OFW works, not in the Philippine sala: Dubai, Milan, Tokyo and Los Angeles to start, each its own room and window shadow. Each run's location comes from its seed (random per Free Pack; the Daily Box seed fixes it for everyone that day), so the server replays it with no change to the token. The pile keeps the shared pasalubong core and adds 10 local items per location, roughly a third of the pile; requests can name local items. Plan and results in `docs/plans/stage-4b.md`.
5. **Sharing and launch.** On-device result card, OG image route, result page, privacy page, security audit, then production deploy to box.acbalaga.dev.

## Acceptance tests

- [ ] 1,000 random seeds produce 1,000 different piles, all inside the volume and weight bands
- [ ] A tampered placement log, a forged token and a reused token are each rejected
- [ ] A full run holds 30 fps or better on a mid-range Android phone
- [ ] First load stays under 1.5 MB
- [ ] A pasted result link unfurls with the server card on LinkedIn, Messenger and X
- [ ] The share button sends the image to Messenger from an Android and an iPhone
- [ ] Security headers score A or better on an external scanner

## Decisions

| Decision | Choice |
| --- | --- |
| Name | Balikbayan Box |
| Daily Box leaderboard | None. Share cards are the only competition, so no leaderboard table or query is built |
| Item models | Fully procedural, built from code with no model downloads |
| Domain | acbalaga.dev (registered on Cloudflare). This game lives at box.acbalaga.dev; build and test on a workers.dev preview first |
| Launch | When it's ready, with no seasonal deadline |
| Link from the 5-Minute Pantry | Decide once both exist |
| Deploys | Workers Builds (Cloudflare's Git integration) deploys `main` from Stage 2 on; GitHub Actions runs tests and audit only. Decided Dec 5, 2026 |
| Label names | Playful nods to the product or a Filipino joke, never a misspelled real brand (letter swaps read as the brand and invite takedowns). Decided Dec 6, 2026 |
| Setting | Packed overseas, in the OFW's place: Middle East, Europe, Japan, US to start, picked at random per run from the seed. Shared core items plus about a third local items. Built as Stage 4b, after Stage 4 and before sharing and launch. Decided Dec 6, 2026 |
