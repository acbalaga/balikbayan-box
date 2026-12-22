/**
 * Films the README's pictures and clips (docs/media/) from the real game.
 *
 * The page gets a clock this script steps by hand, so every frame is drawn at
 * full quality and played back smoothly even on a machine with no GPU. The run
 * in the film is a real one: a signed seed from the local Worker, a scripted
 * player, and a score the Worker checked.
 *
 * Usage: npm run build && npm run serve (port 8787), then, in any order or together:
 *   npx tsx scripts/readme-media.ts run     gameplay.mp4 and gameplay.webp (takes over 3 minutes)
 *   npx tsx scripts/readme-media.ts cards   share-card.jpg and link-card.jpg, with the live address on them
 *   npx tsx scripts/readme-media.ts sobra   sobra.webp, the overweight weigh-in on a phone
 *   npx tsx scripts/readme-media.ts stills  note, half-packed box and one room per city
 * Needs ffmpeg with libx264 and libwebp. BASE overrides http://127.0.0.1:8787.
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, type Browser, type BrowserContextOptions, type Page } from "@playwright/test";
import { footprintAt, nudge, type Cell } from "../apps/web/src/input/mapping.ts";
import { assembleCard, decodeBand, decodeGlyphs, drawNumbers } from "../apps/worker/src/png.ts";
import { playBot, type BotOptions } from "../packages/core/test/bot.ts";
import {
  BOX_D,
  BOX_W,
  catalogById,
  fillPercent,
  generatePile,
  LIMIT_GRAMS,
  LOCATION_IDS,
  locationOf,
  orientedDims,
  prettyDate,
  Run,
  type LocationId,
  type LogEvent,
  type Rot,
  type RunResult,
} from "../packages/core/src/index.ts";

const BASE = process.env["BASE"] ?? "http://127.0.0.1:8787";
const SITE = "https://box.acbalaga.dev";
const OUT = "docs/media";
const FPS = 25;
const FRAME = 1000 / FPS;

interface Clock {
  __step(ms: number): void;
}

/** Replaces the page's clock, timers and frame loop with one that moves only when told to. */
function installClock(): void {
  const epoch = Date.now();
  let now = 0;
  let nextId = 1;
  let frames = new Map<number, FrameRequestCallback>();
  const timers = new Map<number, { at: number; fn: () => void }>();
  performance.now = () => now;
  Date.now = () => epoch + now;
  window.requestAnimationFrame = (f) => (frames.set(nextId, f), nextId++);
  window.cancelAnimationFrame = (id) => void frames.delete(id);
  window.setTimeout = ((f: () => void, ms = 0) => (timers.set(nextId, { at: now + ms, fn: f }), nextId++)) as typeof window.setTimeout;
  window.clearTimeout = (id) => void timers.delete(id as number);
  (window as unknown as Clock).__step = (ms) => {
    now += ms;
    for (const [id, t] of [...timers]) {
      if (t.at > now) continue;
      timers.delete(id);
      t.fn();
    }
    const due = frames;
    frames = new Map();
    for (const f of due.values()) f(now);
  };
}

/** A page on the stepped clock, plus the frames filmed so far. */
class Film {
  readonly dir = mkdtempSync(join(tmpdir(), "bb-film-"));
  frames = 0;
  /** Game clock, ms. */
  now = 0;
  /** Off: moves are played but not drawn, and the next skip() covers their time. */
  filming = true;
  private constructor(readonly page: Page) {}

  static async open(browser: Browser, opts: BrowserContextOptions, path: string, base = BASE): Promise<Film> {
    // bypassCSP only lets this script hide the ?dev button; the game itself runs as shipped.
    const page = await (await browser.newContext({ ...opts, bypassCSP: true })).newPage();
    await page.addInitScript({ content: `(${installClock.toString()})()` });
    const film = new Film(page);
    // Any other address is answered by the local server, so a card can carry the live one.
    if (base !== BASE) await page.route(`${base}/**`, async (r) => r.fulfill({ response: await r.fetch({ url: r.request().url().replace(base, BASE) }) }));
    await page.goto(base + path);
    await page.addStyleTag({ content: ".dev, .dev-note { display: none !important }" });
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    // Let the shaders finish compiling before the first frame that counts.
    for (let i = 0; i < 4; i++) {
      await film.skip(FRAME);
      await page.waitForTimeout(250);
    }
    return film;
  }

  /** Move the clock without filming. */
  async skip(ms: number): Promise<void> {
    this.now += ms;
    await this.page.evaluate((d) => (window as unknown as Clock).__step(d), ms);
  }

  async shoot(count = 1): Promise<void> {
    if (!this.filming) return;
    for (let i = 0; i < count; i++) {
      await this.skip(FRAME);
      await this.page.screenshot({ path: join(this.dir, `${String(this.frames++).padStart(5, "0")}.jpg`), type: "jpeg", quality: 95 });
    }
  }

  /** Repeat the last frame: a pause in the film that costs nothing to draw. */
  hold(count: number): void {
    const last = join(this.dir, `${String(this.frames - 1).padStart(5, "0")}.jpg`);
    for (let i = 0; i < count; i++) execFileSync("cp", [last, join(this.dir, `${String(this.frames++).padStart(5, "0")}.jpg`)]);
  }

  async still(name: string): Promise<void> {
    await this.skip(FRAME);
    await this.page.screenshot({ path: `${OUT}/${name}.jpg`, type: "jpeg", quality: 85 });
  }

  encode(args: string[], out: string): void {
    execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-framerate", String(FPS), "-i", join(this.dir, "%05d.jpg"), ...args, `${OUT}/${out}`], { stdio: "inherit" });
  }

  close(): void {
    rmSync(this.dir, { recursive: true });
  }
}

/** Presses a button without moving the mouse: a cursor left over the box would steer the item. */
async function tap(page: Page, name: string | RegExp): Promise<void> {
  await page.getByRole("button", { name }).evaluate((b: HTMLButtonElement) => b.click());
}

/** The game must have made the same moves as the plan. */
async function check(page: Page, plan: Run): Promise<void> {
  const want = `${fillPercent(plan.filledCells)}%`;
  const got = (await page.locator(".topbar").innerText()).match(/\d+%/)?.[0];
  if (got !== want) throw new Error(`planned ${want} full, the game shows ${got}`);
}

/** Plays a planned log on the keyboard, filming each move and skipping the thinking time in between. */
async function pack(film: Film, seed: number, events: readonly LogEvent[], beginAt: number, filmFrom = 0): Promise<void> {
  const mirror = new Run(generatePile(seed));
  let aim = { gx: BOX_W / 2, gz: BOX_D / 2 };
  const key = (k: string) => film.page.keyboard.press(k);
  for (const [i, e] of events.entries()) {
    if (i === filmFrom && i > 0) film.filming = true;
    if (e.op !== "place" && e.op !== "iwan") break;
    const item = mirror.itemOf(e.id)!;
    const cat = catalogById(item.itemId);
    const steps: (() => Promise<void>)[] = [];
    if (e.op === "place") {
      const dims = orientedDims(cat, e.rot as Rot, e.tip);
      for (let r = 0; r < e.rot; r++) steps.push(() => key("e"));
      if (e.tip) steps.push(() => key("r"));
      let cell: Cell = footprintAt(aim.gx, aim.gz, dims);
      while (cell.x !== e.x || cell.z !== e.z) {
        const dx = Math.sign(e.x - cell.x);
        const dz = Math.sign(e.z - cell.z);
        cell = nudge(cell, dx, dz, dims);
        steps.push(async () => {
          if (dx) await key(dx > 0 ? "ArrowRight" : "ArrowLeft");
          if (dz) await key(dz > 0 ? "ArrowDown" : "ArrowUp");
        });
        aim = { gx: cell.x + dims.w / 2, gz: cell.z + dims.d / 2 };
      }
    }
    // Jump to just before the move, then film it.
    const lead = film.filming ? (steps.length + 1) * FRAME : 0;
    const wait = beginAt + e.t - film.now - lead;
    if (wait < 0) throw new Error("moves are planned too close together to film");
    await film.skip(wait);
    mirror.advance(e.t - lead);
    await key(String(1 + mirror.tray().findIndex((i) => i.iid === e.id)));
    await film.shoot();
    for (const s of steps) {
      await s();
      await film.shoot();
    }
    await key(e.op === "place" ? " " : "l");
    await film.shoot(e.op === "place" ? 5 : 1);
    const r = mirror.apply(e);
    if (!r.ok) throw new Error(`plan went off script: ${r.reason}`);
    if (film.filming) await check(film.page, mirror);
  }
  await film.skip(FRAME);
  await check(film.page, mirror);
}

async function seal(film: Film): Promise<void> {
  await film.page.locator(".btn-seal").evaluate((b: HTMLButtonElement) => (b.click(), b.click()));
}

interface Ticket {
  token: string;
  seed: number;
}

/** Asks the Worker for seeds until the scripted player gets a good box out of one. */
async function goodTicket(opts: BotOptions, city?: LocationId): Promise<{ ticket: Ticket; events: LogEvent[]; result: RunResult }> {
  let best: { ticket: Ticket; events: LogEvent[]; result: RunResult } | null = null;
  for (let i = 0; i < 300; i++) {
    const ticket = (await (await fetch(`${BASE}/api/seed?mode=free`)).json()) as Ticket;
    if (city && locationOf(ticket.seed) !== city) continue;
    const { events, result } = playBot(ticket.seed, opts);
    if (result.title === "magtatampo" || result.overweightAtSeal) continue;
    if (!best || result.score > best.result.score) best = { ticket, events, result };
  }
  if (!best) throw new Error("no good seed in 300");
  return best;
}

async function filmRun(browser: Browser): Promise<void> {
  const { ticket, events, result } = await goodTicket({ stepMs: 4000 });
  const issued = Date.now();
  console.log(`run: seed ${ticket.seed}, ${result.location}, ${result.title}, ${result.score}`);
  const film = await Film.open(browser, { viewport: { width: 1120, height: 700 } }, "/?q=0");
  const { page } = film;
  // Hand the game the ticket picked above; it is one the Worker signed.
  await page.route("**/api/seed?*", (r) => r.fulfill({ json: ticket }));
  await film.shoot(1);
  film.hold(24);
  await tap(page, /Free Pack/);
  await page.getByLabel("Nanay's list").waitFor();
  await film.shoot(1);
  film.hold(50);
  await tap(page, "Start packing");
  const begin = film.now;
  await film.shoot(3);
  await pack(film, ticket.seed, events, begin);

  // The Worker checks that a run's length really passed since the seed was issued.
  const sealT = events.find((e) => e.op === "seal")!.t;
  await page.waitForTimeout(Math.max(0, issued + sealT + 2000 - Date.now()));
  await film.skip(Math.max(0, begin + sealT - film.now - FRAME));
  await seal(film);
  await film.shoot(Math.ceil(2700 / FRAME));
  await film.skip(1000);
  await page.locator('.verify[data-state="ok"]').waitFor();
  await film.shoot(1);
  film.hold(62);

  const shown = Number(await page.locator(".result-score .score").textContent());
  if (shown !== result.score) throw new Error(`planned ${result.score}, the Worker says ${shown}`);
  film.encode(["-c:v", "libx264", "-crf", "23", "-preset", "slow", "-pix_fmt", "yuv420p", "-movflags", "+faststart"], "gameplay.mp4");
  film.encode(["-vf", "fps=12.5,scale=800:-2:flags=lanczos", "-c:v", "libwebp_anim", "-quality", "62", "-compression_level", "5", "-loop", "0"], "gameplay.webp");
  console.log(`run: ${film.frames} frames`);
  film.close();
}

async function cards(browser: Browser): Promise<void> {
  const { ticket, events, result } = await goodTicket({ stepMs: 4000 }, "tokyo");
  const film = await Film.open(browser, { viewport: { width: 1120, height: 700 } }, "/?q=0", SITE);
  const { page } = film;
  await page.route("**/api/seed?*", (r) => r.fulfill({ json: ticket }));
  // Played too fast for the Worker to accept; the card needs only the run.
  await page.route("**/api/result", (r) => r.abort());
  await tap(page, /Free Pack/);
  await page.getByLabel("Nanay's list").waitFor();
  await tap(page, "Start packing");
  const begin = film.now;
  await film.skip(FRAME);
  film.filming = false;
  await pack(film, ticket.seed, events, begin);
  await film.skip(begin + events.find((e) => e.op === "seal")!.t - film.now - FRAME);
  await seal(film);
  for (let i = 0; i < 12; i++) await film.skip(300);
  await page.locator(".share-row[data-ready]").waitFor();
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Download image" }).click()]);
  await download.saveAs(join(film.dir, "share"));
  jpeg(join(film.dir, "share"), "share-card.jpg", ["-vf", "scale=720:-2"]);

  // The link card, put together by the Worker's own code.
  const part = (name: string) => new Uint8Array(readFileSync(`apps/web/public/og/${name}.bin`));
  const numbers = drawNumbers(decodeGlyphs(part("glyphs"))!, {
    score: result.score,
    grams: result.grams,
    limitGrams: LIMIT_GRAMS,
    fillPercent: result.fillPercent,
    requestsMet: result.requestsMet,
    requestsTotal: result.requestsTotal,
    dateLine: `Free Pack, ${prettyDate(Date.now())}`,
    host: new URL(SITE).hostname,
  });
  writeFileSync(join(film.dir, "link"), await assembleCard(decodeBand(part(`top-${result.location}`))!, decodeBand(part(`title-${result.title}`))!, numbers));
  jpeg(join(film.dir, "link"), "link-card.jpg");
  film.close();
}

function jpeg(from: string, to: string, args: string[] = []): void {
  execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-i", from, ...args, "-q:v", "3", `${OUT}/${to}`]);
}

async function filmSobra(browser: Browser): Promise<void> {
  // Ignore the limit, seal when the pile runs out, and pick a seed that ends up well over.
  let plan = playBot(1, { respectLimit: false, unpack: false, stepMs: 3500 });
  let seed = 1;
  for (let s = 2; s < 400; s++) {
    const p = playBot(s, { respectLimit: false, unpack: false, stepMs: 3500 });
    if (p.result.grams > plan.result.grams) [plan, seed] = [p, s];
  }
  console.log(`sobra: seed ${seed}, ${plan.result.grams} g`);
  const film = await Film.open(browser, { viewport: { width: 390, height: 760 }, isMobile: true, hasTouch: true }, `/?dev&q=0&seed=${seed}`);
  const { page } = film;
  await tap(page, /Free Pack/);
  await film.skip(FRAME);
  await tap(page, "Start packing");
  const begin = film.now;
  await film.skip(FRAME);
  const moves = plan.events.filter((e) => e.op !== "seal");
  // Film only the last few moves.
  film.filming = false;
  await pack(film, seed, moves, begin, moves.length - 5);
  await film.shoot(8);
  await seal(film);
  await film.shoot(Math.ceil(1100 / FRAME));
  film.hold(20);
  await film.shoot(Math.ceil(800 / FRAME));
  film.hold(25);
  film.encode(
    ["-vf", "fps=12.5,scale=360:-2:flags=lanczos", "-c:v", "libwebp_anim", "-quality", "65", "-compression_level", "5", "-loop", "0"],
    "sobra.webp",
  );
  film.close();
}

async function stills(browser: Browser): Promise<void> {
  const phone = { viewport: { width: 390, height: 760 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
  const film = await Film.open(browser, phone, "/?dev&q=0&seed=777");
  await tap(film.page, /Free Pack/);
  await film.still("note");
  film.close();
  const mid = playBot(777, { stepMs: 4000 }).events.filter((e) => e.op !== "seal").slice(0, 22);
  const half = await Film.open(browser, phone, "/?dev&q=0&seed=777");
  await tap(half.page, /Free Pack/);
  await half.skip(FRAME);
  await tap(half.page, "Start packing");
  const began = half.now;
  await half.skip(FRAME);
  half.filming = false;
  await pack(half, 777, mid, began);
  await half.still("packing");
  half.close();
  for (const city of LOCATION_IDS) {
    let seed = 1;
    for (let best = 0, s = 1; s < 400; s++) {
      if (locationOf(s) !== city) continue;
      const { score } = playBot(s, { sealAtMs: 130_000, stepMs: 4000 }).result;
      if (score > best) [best, seed] = [score, s];
    }
    const { events } = playBot(seed, { sealAtMs: 130_000, stepMs: 4000 });
    const room = await Film.open(browser, { viewport: { width: 900, height: 640 } }, `/?dev&q=0&seed=${seed}`);
    await tap(room.page, /Free Pack/);
    await room.skip(FRAME);
    await tap(room.page, "Start packing");
    const begin = room.now;
    await room.skip(FRAME);
    room.filming = false;
    await pack(room, seed, events, begin);
    await room.skip(9000); // any chat bubble has gone
    // Holding a tray card away from the box hides the placement ghost.
    const card = (await room.page.locator(".card").first().boundingBox())!;
    await room.page.mouse.move(card.x + 20, card.y + 20);
    await room.page.mouse.down();
    await room.page.addStyleTag({ content: "#ui { visibility: hidden }" });
    await room.still(`room-${city}`);
    room.close();
    console.log(`room ${city}: seed ${seed}`);
  }
}

const jobs = { run: filmRun, cards, sobra: filmSobra, stills };
const job = jobs[process.argv[2] as keyof typeof jobs];
if (!job) throw new Error(`usage: tsx scripts/readme-media.ts ${Object.keys(jobs).join("|")}`);
mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ args: ["--enable-unsafe-swiftshader"] });
try {
  await job(browser);
} finally {
  await browser.close();
}
