# Stage 5 plan: sharing and launch

Status: **approved by Fred on 2026-12-08; built and merged (PR #20); launch PR adds the domain to `wrangler.jsonc`; Fred's checklist below**

## Decisions with Fred (2026-12-08)

| Question | Choice |
|---|---|
| Workers plan | **Free**: 10 ms CPU per request. The preview card must be cheap to draw |
| Preview card renderer | **Hand-rolled**, no new package (see Scope 3) |
| Analytics | **None**. CSP keeps Turnstile as its only third-party origin |
| Launch | **Separate launch PR** after Fred's scanner, unfurl and share checks. Update 2026-12-08: box.acbalaga.dev is already live (attached in the dashboard), so the launch PR only records the domain in `wrangler.jsonc` and carries the checklist. Edge caching works now |

## Goal

A finished run can be shared two ways (spec, Shareable results): an image the phone shares directly, and a short link whose preview card the server draws from the verified numbers. Then a security pass and launch on box.acbalaga.dev. The server still never accepts an image, a score or text from a player.

## Scope

1. **On-device share card (web).** After the stamp, the game renders the sealed box with `captureFrame` and composes a 1080 × 1350 portrait card on a canvas: the render, weight ("38.6 kg / 40 kg"), fill %, requests met, title, city, date (Manila), and the site address. All text comes from the result and fixed copy.
   - **Share** on phones: Web Share API with the image file and the result link.
   - **Desktop fallback:** Download image, plus Copy link.
   - Practice runs (no server result) get the image but no link.
2. **Result page `GET /r/{id}` (Worker).** Id checked against `^[A-Za-z0-9]{10}$` before any lookup. Server-rendered HTML from the stored stats with no inline script or style: title, score, city, weight, fill, requests met, items packed, date, a text summary for screen readers, and a **Pack your own** button to `/`. Daily Box links add "Same pile as today's challenge. Can you beat 38.6 kg?" while that day's Daily Box is still on. Open Graph and Twitter card tags point to `/og/{id}.png`. Unknown or expired id: a plain 404 page with the same button.
3. **Preview card `GET /og/{id}.png` (Worker), 1200 × 630, built for the 10 ms CPU limit.**
   - The card is stacked in horizontal bands. Every band that doesn't depend on the numbers is **pre-rendered and pre-compressed at build time**: a header band, an illustration band per city (the sealed box in that city's room, from the game's own renderer), and a title band per title (5). A build script renders them in a browser with the game's fonts and writes each band as ready-to-join compressed PNG data plus its checksum.
   - At request time the Worker only draws the **numbers band** at the bottom (weight, fill, requests, score, date) from a pre-rendered glyph sheet, compresses that one small band with the platform's built-in `CompressionStream`, joins the bands into one PNG, and fixes up the checksums. No image library, no font rasteriser.
   - Bands are served to the Worker from the static assets (`ASSETS` binding), not bundled into the script.
   - A unit test decodes the PNG in Node and checks size, colour type and pixels in each band; a timing test keeps the Worker's own work well under 10 ms.
4. **Caching.** `/r/{id}` and `/og/{id}.png` get `Cache-Control: public, max-age=86400` and go through the Workers Cache API. Note: the Cache API does nothing on workers.dev, so edge caching only starts once box.acbalaga.dev is attached; until then every request renders (still cheap).
5. **Privacy page.** Static `/privacy.html`, linked from the start screen and result page: nothing personal is collected, no cookies, no analytics, IPs used only by the rate limiter and never stored, results deleted after 180 days, Turnstile runs on submit.
6. **Security pass (spec, Before launch).**
   - **Missing today:** `Strict-Transport-Security` (spec asks for HSTS with preload). Add to static and API headers.
   - New routes get the same header set; the result page's CSP is the strict one (no Turnstile needed there).
   - Scripted attacks extended to the new routes: bad id patterns, SQL-like ids, very long paths, HEAD and POST on GET routes.
   - Repo audit: secrets, `.dev.vars` ignored, dependency list, `npm audit`; findings and fixes written into this plan.
7. **Launch PR (separate, after this stage's PR).** `routes: [{ pattern: "box.acbalaga.dev", custom_domain: true }]` in `wrangler.jsonc`, so the deploy attaches the domain. A launch checklist for Fred's dashboard steps: Turnstile hostname, the zone WAF rate-limit rule (spec), HSTS preload submission, the external header scanner, and the unfurl and share checks.

## Routine calls (mine)

- **`run_worker_first`** grows to `["/api/*", "/r/*", "/og/*"]`; everything else stays plain static assets.
- **Result link format:** `/r/{id}` on the current host, so workers.dev links keep working until launch.
- **Card copy** stays English with Filipino titles, no em dashes; the site address on the card is the request's host.
- **No new dependencies.** PNG writing, CRC32 and Adler-32 are about 150 lines in the Worker; band generation reuses Playwright, already a dev dependency.

## Files

- `apps/web/src/ui/share.ts` (new): card composition, Web Share and fallbacks; `ui/screens.ts` result screen gets Share, Download and Copy link.
- `apps/web/public/privacy.html`, `apps/web/public/page.css` (new): privacy page and the server pages' stylesheet.
- `scripts/og-bands.ts` (new): renders and pre-compresses the card bands and glyph sheet into `apps/web/public/og/`.
- `apps/worker/src/png.ts` (new): band joining, CRC32, Adler-32, numbers band.
- `apps/worker/src/pages.ts` (new): `/r/{id}` and 404 HTML, escaped through one function even though every value is from a fixed list or a number.
- `apps/worker/src/index.ts`, `store.ts`: routes, result lookup (parameterised).
- `apps/worker/wrangler.jsonc`: `run_worker_first`, `ASSETS` binding.
- `apps/worker/src/headers.ts`, `apps/web/public/_headers`: HSTS.

## Tests

- **Worker:** `/r/{id}` renders the stored numbers and the right OG tags; bad and unknown ids get 404 with no database call for bad patterns; Daily line only for daily results; HTML contains no `<script>`. `/og/{id}.png` is a valid 1200 × 630 PNG that decodes in Node, with the numbers band drawn; checksums verify.
- **Web:** card composition at a fixed seed (canvas size, text present); share falls back to download and copy when `navigator.share` is missing.
- **Browser (e2e):** finish a run against the local Worker, follow the result link, page shows the same score; the PNG route returns an image; privacy page loads under the CSP; share button present.
- **Spec acceptance (Fred, on real devices after launch):** link unfurls on LinkedIn, Messenger and X; Share sends the image to Messenger from Android and iPhone; header scanner scores A or better.
- **Budgets:** existing JS and first-load checks; band assets are served only to the Worker and link previews, so they don't count toward first load.

## Milestones

1. **Result page and privacy page:** routes, lookup, HTML, HSTS, attacks extended. Links work on workers.dev.
2. **Preview card:** band script, PNG writer, `/og/{id}.png`, CPU timing.
3. **On-device card and Share:** composition, Web Share, fallbacks.
4. **Audit write-up and launch PR:** findings, fixes, then the custom-domain PR and Fred's checklist.

## Risks

- **10 ms CPU.** Joining pre-compressed bands keeps runtime work to one small band. If a cold render still runs over, the fallback is a numbers band with fewer pixels (smaller text area), not a paid plan.
- **Unfurl caches.** Platforms cache previews hard; a broken first preview sticks. Fred tests with fresh result links, and the debug tools each platform offers.
- **No edge cache on workers.dev.** Fine at preview-testing traffic; real caching starts at launch.
- **iPhone Web Share with files** needs a user tap in the same task; the Share button calls it directly from the click.

## Milestone 1: result page and privacy page (built)

- **`GET /r/{id}`** (`apps/worker/src/pages.ts`, `store.ts` `getResult`): ids must match `^[A-Za-z0-9]{10}$` before any lookup; one parameterised query that also skips expired rows; stats and title re-checked against the fixed lists on the way out. Page shows title, score, city, weight, fill, requests, items, mode, Manila date, a screen-reader summary, Open Graph and Twitter tags pointing at `/og/{id}.png`, and **Pack your own**. GET and HEAD only.
- **Daily line** "Same pile as today's challenge. Can you beat 38.6 kg?" only while that Daily Box is still today's (Manila). Cache lifetime follows it: a Daily page made today is cached until Manila midnight, everything else for a day.
- **Edge cache** through the Workers Cache API on the custom domain; 404s are never cached.
- **Strictest CSP on server pages:** `script-src 'none'`, `connect-src 'none'`, no Turnstile exception. No inline style or script (a test checks).
- **HSTS** (`max-age=63072000; includeSubDomains; preload`) on static files, API and pages. **Preload needs a decision from Fred:** the HSTS preload list only takes a registrable domain, so submitting means `acbalaga.dev` and every subdomain becomes HTTPS-only in browsers for good. Fine if everything on acbalaga.dev is HTTPS; hard to undo. **Decided 2026-12-08:** Fred confirmed everything on acbalaga.dev runs on HTTPS, so preload goes ahead. Submission at hstspreload.org is Fred's step on the launch checklist, after the launch PR is live.
- **Privacy page** `/privacy.html` with `/page.css` (system fonts, nothing else loaded), linked from the start screen and server pages.
- **Game result screen** shows "Open your result page" once the server verifies the run.
- **Budget script** leaves out server-only files (privacy page, page CSS, the preview card parts to come).
- **Tests:** worker `pages.test.ts` (rendering, OG tags, no script, bad ids never queried, 404 uncached, methods, daily line, cache lifetime, Manila date, escaping). Browser: the full-run test follows the result link and the privacy link; attacks on `/r/` (bad ids, POST) and HSTS on static pages.

Numbers: JS 180.0 KB gzipped. Unit tests: core 91, web 61, worker 48. Browser tests: 16 passed, 6 skipped.

## Milestone 2: preview card (built)

- **`GET /og/{id}.png`** (`apps/worker/src/og.ts`, `png.ts`): same id check, lookup, GET/HEAD rule and edge cache as `/r/{id}`. A result never changes, so the card is cached for a day. `Cross-Origin-Resource-Policy: cross-origin` on the image only, since other sites show it.
- **Layout, 1200 × 630:** top band 400 px (wordmark tag, the sealed box in the city's room from the game's own renderer, "Packed in {city}" tag), title band 90 px (stencil title on paper, accent rule), numbers band 140 px (score in accent, weight with "/ 40.0 kg", fill, requests, then "Daily Box, Dec 8, 2026" and the site address on the right).
- **Pre-built parts** (`scripts/og-bands.ts`, output committed in `apps/web/public/og/`, 2.3 MB in all): 4 top bands (400 to 590 KB each), 5 title bands (about 10 KB), and a glyph sheet (two sizes: Big Shoulders Display for values, Atkinson Hyperlegible Next for labels). Bands are row-filtered (best of the five PNG filters per row), deflated with a full flush so they join byte-aligned, and stored as ready IDAT chunks with their Adler-32. Re-run the script when titles, cities, fonts or the rooms change; a test fails if a city or title has no band.
- **At request time** the Worker draws the numbers band from the glyph sheet, deflates it with `CompressionStream` as the stream's last block, combines the three Adler-32s, CRCs only the new chunk, and adds IEND. Parts are fetched once per isolate through the `ASSETS` binding.
- **Parts are not public:** `/og/*` runs the Worker first, and it answers 404 to anything but `/og/{id}.png`. The binding reads the assets directly.
- **Site address on the card** is the request's host, drawn only if it is a plain host name (letters, digits, dots, hyphens, up to 40 characters).
- **CPU:** 4.6 ms median wall time in Node for draw, deflate and join, warm (draw 0.5, Adler 0.6, deflate 2.5). A cold isolate pays JIT and the three part fetches once; the edge cache absorbs repeat unfurls on the custom domain.
- **Card size:** about 0.4 to 0.6 MB, under every unfurler's limit (test caps it at 1 MB).
- **Tests:** worker `og.test.ts` decodes every city's card in Node with a small PNG reader (every CRC checked, zlib checks the Adler-32, all five filters undone), checks each band's pixels, that only the numbers band changes between scores, one fetch per part per isolate, glyph coverage, host filtering, timing (median under 8 ms), and route behaviour (headers, 404 with no query for bad ids or raw part names, HEAD, 405, 500 without details when parts are missing). Browser: the full run fetches its card from real Wrangler and checks PNG and size; attacks check bad ids, raw parts unreachable, POST refused.

Numbers: JS 180.0 KB gzipped (unchanged; card parts are server-only). Unit tests: core 91, web 61, worker 62. Browser tests: 17 passed, 7 skipped.

## Milestone 3: on-device card and Share (built)

- **Card** (`apps/web/src/ui/share.ts`), 1080 × 1350 JPEG made on the device: wordmark and mode (Daily Box, Free Pack or Practice), one frame of the sealed box in the city's room with a "Packed in {city}" tag, the title (shrunk to fit one line), the score, weight, fill and requests, then the Manila date and the site's address. Every string comes from the result and fixed copy (`cardInfo`).
- **Made in the background** as soon as the result shows (the frame is captured while the stamped box is on screen), so the Share tap calls `navigator.share` with no wait before it, as iPhone requires.
- **Buttons:** Share where the browser can share image files; Download image on desktops (fine pointer) or where sharing is missing; Copy link once the server has verified the run. Practice runs get the image and no link. Closing the share sheet does nothing; any other share failure falls back to a download.
- **Share text:** "Pwede na, Tita-approved: 889/1000 packing a balikbayan box in Milan." plus, for the Daily Box, "Same pile as today's Daily Box. Kaya mo ba?" and the link when there is one. The link goes in the text, not the `url` field, because some share targets drop one of file and url.
- **CSP unchanged:** the browser test caught the captured frame being loaded as a `data:` image, which `img-src 'self' blob:` blocks. The capture is turned into a Blob URL instead of widening the policy.
- `prettyDate` moved to core so the phone card and the server pages print the same date.
- **Tests:** web `share.test.ts` (card strings, share text with and without link and dare, which buttons show where, every string drawn inside the canvas). Browser: the full run waits for the card, downloads it (JPEG, named `balikbayan-box.jpg`), and Copy link puts the verified `/r/{id}` on the clipboard. Real-device Share to Messenger stays on Fred's checklist (headless Chromium can't share files).

Numbers: JS 181.8 KB gzipped. Unit tests: core 91, web 65, worker 62. Browser tests: 17 passed, 7 skipped.

## Milestone 4: security audit (2026-12-08)

| Check | Result |
|---|---|
| Secrets in the tree | None. Only `apps/worker/.dev.vars.example`, holding a dev-only HMAC key and Cloudflare's published Turnstile test keys; the Worker refuses the test keys off localhost |
| Secrets in history | None found (searched all commits for key-shaped strings and private key headers) |
| `.dev.vars` | Ignored by `.gitignore` |
| Dependencies | All exact versions, lockfile committed. Runtime: `three` (client), `valibot` (Worker). This stage added none |
| `npm audit` | 0 vulnerabilities, with and without dev dependencies |
| Headers | CSP, HSTS, nosniff, frame denial, referrer and permissions policies, COOP and CORP on static files, API, pages and cards (browser tests check each route kind). Server pages: `script-src 'none'`, `connect-src 'none'`. Card image: CORP `cross-origin` only |
| Input surface | `/api/seed` (mode only), `/api/result` (JSON capped, schema-checked, replayed), `/r/{id}` and `/og/{id}.png` (id pattern checked before any query). No route takes text, images or scores from a player |
| Personal data | None stored. The rate limiter keys on IP in memory only; no cookies, no analytics |
| Card parts | Served only through the `ASSETS` binding; `/og/*.bin` answers 404 to the public |
| Live headers | Not checked from this session (its network can't reach box.acbalaga.dev). Covered by the external scanner on the checklist |

No findings needed a fix beyond what milestones 1 to 3 already did (HSTS added, strict page CSP, Blob URL instead of a wider `img-src`).

## Launch checklist (Fred)

The launch PR adds `routes: [{ pattern: "box.acbalaga.dev", custom_domain: true }]` to `wrangler.jsonc`, so deploys keep the domain attached. Then, on Cloudflare and real devices:

- [ ] **Turnstile:** widget hostnames include `box.acbalaga.dev` (fixes the desktop error from the 4b feedback)
- [ ] **WAF rate-limit rule** on the zone: `/api/result`, 10 requests per minute per IP, block (the Worker's own limiter counts per location)
- [ ] **External header scanner** (for example securityheaders.com) on `https://box.acbalaga.dev/`: A or better
- [ ] **HSTS preload:** submit `acbalaga.dev` at hstspreload.org (decided 2026-12-08; every subdomain is HTTPS)
- [ ] **Unfurls:** paste a fresh result link in LinkedIn (Post Inspector), Messenger, Facebook (Sharing Debugger) and X; each shows the card
- [ ] **Share:** from Android Chrome and iPhone Safari, Share sends the image to Messenger
- [ ] **Edge cache:** open a result link twice; the second response has `cf-cache-status: HIT`

## Going public: second security pass (2026-12-22)

Checked before making the repository public: every branch and pull request ref (gitleaks), PR text and comments, tokens and replay, rate limits, D1 queries, result pages, headers, CI permissions and dependencies.

| Severity | Finding | Status |
|---|---|---|
| Medium (only if misconfigured) | The dev HMAC key in `.dev.vars.example` would work in production. Once the repo is public, anyone could sign their own seeds against a Worker set up with it | Fixed: refused off localhost (`hmac_dev_key`), like the Turnstile test keys |
| Low | The submit limiter counted whole IPv6 addresses, so one connection could rotate through its /64. Turnstile still applied | Fixed: IPv6 is counted by /64 |
| Low | `.gitignore` covered `.dev.vars` but not `.dev.vars.staging` and similar | Fixed |
| Low | The workers.dev address skips the zone's WAF rule and the edge cache, so preview cards there are redrawn on every request and eat the Free plan's daily quota | Fixed: Fred turned off `workers_dev` and `preview_urls` (2026-12-22). Result links shared from that address stop working |
| Info | `/api/seed` has no limit in the Worker, so a player can ask for many Free Pack seeds and play the easiest. Results have no leaderboard, so nothing is gained | Accepted |

Secrets: none in any commit. gitleaks flags two strings, both made-up keys in unit tests. `npm audit`: 0 vulnerabilities.

**CI was failing on `main` since the launch commit.** With `box.acbalaga.dev` in `routes`, `wrangler dev` shows the Worker that hostname instead of localhost, so it refused the test keys and `npm run serve` could not verify a run. Fixed with `--infer-origin-from-routes=false`. Production was not affected.

README rewritten for the public, with pictures and clips filmed from the real game by `scripts/readme-media.ts` (output in `docs/media/`, not part of the build). No new packages.
