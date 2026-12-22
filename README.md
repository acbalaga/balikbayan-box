<h1 align="center">Balikbayan Box</h1>

<p align="center">Pack the box before the weight limit (and the relatives) get you.</p>

<p align="center"><a href="https://box.acbalaga.dev"><strong>Play at box.acbalaga.dev</strong></a></p>

<p align="center">
  <a href="https://box.acbalaga.dev"><img src="docs/media/gameplay.webp" width="800" alt="A sped-up run: Nanay's list slides in, items drop into an open balikbayan box in a sunlit room, the box is taped shut, weighed and stamped, and the result shows a score."></a>
</p>

<p align="center"><sub>One full run, with the thinking time cut out. <a href="docs/media/gameplay.mp4">Watch it as a video</a> (no sound).</sub></p>

A balikbayan box is the big cardboard box an overseas Filipino worker fills with gifts (pasalubong) and ships home. This is a 3-minute browser game about packing one. You get a random pile that never quite fits, a 40 kg limit, and a group chat that keeps adding requests. No account, no ads, nothing to install.

## How a run goes

| 1. Nanay sends her list | 2. Pack before the timer ends | 3. The counter weighs it |
| :---: | :---: | :---: |
| <img src="docs/media/note.jpg" width="250" alt="A handwritten note from Mama with three requests, over an open box."> | <img src="docs/media/packing.jpg" width="250" alt="A half-packed box on a phone, with the timer, scale and fill at the top and three items in the tray below."> | <img src="docs/media/sobra.webp" width="250" alt="An overweight box is sealed, the dial swings into the red, and the counter says: Sobra po, Ma'am."> |
| Three named requests, all of them somewhere in the pile. | Turn it, tip it, drop it. Relatives message mid-run to add or swap a request. | Over 40 kg, the box pops open and you have 20 seconds to take things out. |

**Daily Box** gives everyone the same pile and city that day (Manila time). **Free Pack** is a new random pile every time.

## Four rooms, picked by the seed

You pack where the OFW lives, and each city adds its own local items to the pile and its own lines to the group chat.

| Dubai | Milan |
| :---: | :---: |
| <img src="docs/media/room-dubai.jpg" width="400" alt="Dubai: grey porcelain tiles, with the shadow of a diagonal lattice screen."> | <img src="docs/media/room-milan.jpg" width="400" alt="Milan: worn oak herringbone floor, with the shadow of a casement window."> |
| **Tokyo** | **Los Angeles** |
| <img src="docs/media/room-tokyo.jpg" width="400" alt="Tokyo: tatami with dark cloth borders, with the shadow of a shoji grid."> | <img src="docs/media/room-la.jpg" width="400" alt="Los Angeles: beige carpet, with the striped shadow of half-open blinds."> |

There are no model or texture downloads. The cardboard, tape, tins, floors and light are GLSL shaders, and every item is built from code.

## Share the result

| The image your phone makes | The link preview the server draws |
| :---: | :---: |
| <img src="docs/media/share-card.jpg" width="260" alt="A portrait share card with the sealed box, title, score, weight, fill and requests met."> | <img src="docs/media/link-card.jpg" width="480" alt="A landscape link preview card with the sealed box, title, score, weight, fill and requests met."> |

The server draws its card from the numbers it checked. It never accepts an image, a score or text from a player.

## How it works

The phone plays the whole game locally and calls the server twice: once for a signed seed, once to hand in its list of moves. The server rebuilds the pile from the seed, replays the moves with the same code the game uses, and works out the score itself.

```mermaid
sequenceDiagram
    participant P as Phone
    participant W as Cloudflare Worker
    participant D as D1
    P->>W: GET /api/seed
    W-->>P: Signed seed, single use, 15 minutes
    Note over P: Plays the run, logs every move
    P->>W: POST /api/result (seed token + moves)
    Note over W: Checks signature and Turnstile,<br/>replays the moves, scores them
    W->>D: Marks the token used, stores the result
    W-->>P: Verified score and result link
```

| Folder | What is in it |
| --- | --- |
| [`packages/core`](packages/core) | Random numbers, item catalog, pile generator, packing rules, scoring. Pure TypeScript, shared by the game and the server |
| [`apps/web`](apps/web) | The game: three.js, custom shaders, plain DOM for the interface |
| [`apps/worker`](apps/worker) | The API, result pages and link preview cards, on Cloudflare Workers with D1 |
| [`docs`](docs) | The [spec](docs/SPEC.md) and a [plan for each stage](docs/plans), with what was built and why |

The spec sets a budget, and CI fails if the build goes over it: under 1.5 MB on first load, under 250 KB of gzipped JavaScript, under 100 draw calls.

## Privacy and security

No accounts, cookies, analytics or stored IP addresses. A finished run keeps its moves and its numbers for 180 days, then it is deleted. The threat model is in the [spec](docs/SPEC.md#security-end-to-end). To report a problem, see [SECURITY.md](SECURITY.md).

## Run it yourself

You need Node 22.12 or later. No Cloudflare account is needed to play locally.

```bash
npm ci
npm run build
npm run serve
```

Then open http://localhost:8787. `serve` runs the built game and the API through Wrangler, with a local database and the real security headers. The first time, it copies `apps/worker/.dev.vars.example` to `.dev.vars`. That file holds a dummy signing key and Cloudflare's published Turnstile test keys, and the Worker refuses all of them on any host but localhost.

| Command | Does |
| --- | --- |
| `npm test` | Unit tests for every workspace |
| `npm run typecheck` | TypeScript, strict |
| `npm run e2e` | Full runs in a real browser, plus scripted attacks on the API |
| `npm run sim` | Pile statistics across 10,000 seeds |
| `npm run budget` | Checks the build against the size budget |
| `npm run dev --workspace @balikbayan/web` | Vite dev server (no API, so use `serve` for a full run) |

Add `?dev` to the URL for the playtest panel, and `&seed=123` to force a practice pile, which is never submitted.

The pictures on this page come from the game itself: [`scripts/readme-media.ts`](scripts/readme-media.ts) films them.

## Deploy

Workers Builds deploys `main` with `npm run deploy` (deploy, then apply D1 migrations). New code goes live a few seconds before a migration runs, so migrations must be additive: add tables and columns, never drop or rename in the same release.

To deploy your own copy, change `routes` in `apps/worker/wrangler.jsonc` to your domain (or remove it), create a Turnstile widget for that hostname, and set `TOKEN_HMAC_KEY`, `TURNSTILE_SECRET` and `TURNSTILE_SITEKEY` as Workers Secrets.

## Credits

Built by Fred with Claude. Part of [acbalaga.dev](https://acbalaga.dev), a collection of fun builds made with AI.

Every brand, label and courier in the game is made up. The 40 kg limit is a game rule, not a real courier's limit.

## Licence

The code and the pictures on this page are under the [MIT licence](LICENSE). The fonts are not: Atkinson Hyperlegible Next, Big Shoulders and Kalam stay under the [SIL Open Font License](apps/web/public/font-licenses.txt).
