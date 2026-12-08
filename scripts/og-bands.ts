/**
 * Renders the link-preview card's fixed parts into apps/web/public/og/:
 *   top-{city}.bin    wordmark and the sealed box in that city's room (game renderer)
 *   title-{key}.bin   the title band, one per title
 *   glyphs.bin        coverage masks the Worker draws the numbers with
 * Bands are row-filtered and deflated here, ready to join (apps/worker/src/png.ts).
 *
 * Usage: start the client (cd apps/web && npx vite --port 5199), then
 *   tsx scripts/og-bands.ts [http://localhost:5199] [samples-dir]
 * With a samples dir, also writes a full sample card per city there, for a look.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { constants, deflateRawSync } from "node:zlib";
import { chromium, type Page } from "@playwright/test";
import { LIMIT_GRAMS, LOCATION_IDS, locationById, locationOf, TITLES, type LocationId, type TitleKey } from "../packages/core/src/index.ts";
import {
  adler32,
  assembleCard,
  CARD_W,
  chunk,
  COLORS,
  decodeBand,
  drawNumbers,
  encodeBand,
  encodeGlyphs,
  ihdr,
  PNG_SIGNATURE,
  STRIDE,
  TITLE_H,
  TOP_H,
  ZLIB_HEADER,
  type GlyphSheet,
} from "../apps/worker/src/png.ts";

const base = process.argv[2] ?? "http://localhost:5199";
const samples = process.argv[3];
const OUT = "apps/web/public/og";
const hex = (c: readonly number[]) => `#${c.map((v) => v.toString(16).padStart(2, "0")).join("")}`;

/** First seed from 1000 up whose run is in each city. */
function seedFor(city: LocationId): number {
  for (let s = 1000; ; s++) if (locationOf(s) === city) return s;
}

/** PNG row filters 0 to 4, chosen per row by the smallest sum of absolute values. */
function filterRows(rgb: Uint8Array, rows: number): Uint8Array {
  const bpp = 3;
  const w = CARD_W * 3;
  const out = new Uint8Array(rows * STRIDE);
  const cand = Array.from({ length: 5 }, () => new Uint8Array(w));
  for (let y = 0; y < rows; y++) {
    const cur = rgb.subarray(y * w, (y + 1) * w);
    const up = y > 0 ? rgb.subarray((y - 1) * w, y * w) : new Uint8Array(w);
    let best = 0;
    let bestSum = Infinity;
    for (let f = 0; f < 5; f++) {
      const c = cand[f]!;
      let sum = 0;
      for (let i = 0; i < w; i++) {
        const a = i >= bpp ? cur[i - bpp]! : 0;
        const b = up[i]!;
        const d = i >= bpp ? up[i - bpp]! : 0;
        let pred = 0;
        if (f === 1) pred = a;
        else if (f === 2) pred = b;
        else if (f === 3) pred = (a + b) >> 1;
        else if (f === 4) {
          const p = a + b - d;
          const pa = Math.abs(p - a);
          const pb = Math.abs(p - b);
          const pc = Math.abs(p - d);
          pred = pa <= pb && pa <= pc ? a : pb <= pc ? b : d;
        }
        const v = (cur[i]! - pred) & 0xff;
        c[i] = v;
        sum += v < 128 ? v : 256 - v;
      }
      if (sum < bestSum) {
        bestSum = sum;
        best = f;
      }
    }
    out[y * STRIDE] = best;
    out.set(cand[best]!, y * STRIDE + 1);
  }
  return out;
}

/** A band's raw rows deflated with a full flush: byte-aligned, no final block, joinable. */
function band(rgb: Uint8Array, rows: number, first: boolean): Uint8Array {
  const raw = filterRows(rgb, rows);
  const deflated = deflateRawSync(raw, { level: 9, memLevel: 9, finishFlush: constants.Z_FULL_FLUSH });
  const data = first ? Buffer.concat([ZLIB_HEADER, deflated]) : deflated;
  const idat = chunk("IDAT", data);
  const bytes = first ? Buffer.concat([PNG_SIGNATURE, ihdr(), idat]) : idat;
  return encodeBand({ adler: adler32(raw), rawLength: raw.length, bytes });
}

async function renderCity(page: Page, city: LocationId): Promise<string> {
  await page.goto(`${base}/?dev&q=0&seed=${seedFor(city)}`);
  await page.getByRole("button", { name: /Free Pack/ }).click();
  await page.getByRole("button", { name: "Start packing" }).click();
  for (let k = 0; k < 16; k++) {
    await page.keyboard.press(String(1 + (k % 3)));
    for (let m = 0; m < (k * 3) % 7; m++) await page.keyboard.press("ArrowRight");
    for (let m = 0; m < (k * 2) % 5; m++) await page.keyboard.press("ArrowDown");
    await page.keyboard.press(" ");
  }
  // A seal is legal after 20 s.
  await page.waitForFunction(() => {
    const [m, s] = (document.querySelector(".topbar .stat-value")?.textContent ?? "3:00").split(":").map(Number);
    return m! * 60 + s! <= 158;
  }, undefined, { timeout: 180_000 });
  await page.locator(".btn-seal").evaluate((b: HTMLButtonElement) => {
    b.click();
    b.click();
  });
  await page.getByLabel("Result").waitFor({ timeout: 30_000 });
  return page.evaluate(() => {
    const w = window as unknown as { __bbCapture: (w: number, h: number, t?: string) => string };
    return w.__bbCapture(1200, 400, "image/png");
  });
}

/** Browser-side drawing helpers, run in the game page so its fonts are loaded. */
async function loadFonts(page: Page): Promise<void> {
  await page.evaluate(async () => {
    await Promise.all([
      document.fonts.load('800 48px "Big Shoulders Stencil Display"'),
      document.fonts.load('700 64px "Big Shoulders Display"'),
      document.fonts.load('700 24px "Atkinson Hyperlegible Next"'),
    ]);
  });
}

const rgbOf = (page: Page, fn: string, arg: unknown): Promise<Uint8Array> =>
  page
    .evaluate(
      ([src, a]) => {
        const AsyncFunction = (async () => {}).constructor as FunctionConstructor;
        const draw = new AsyncFunction("ctx", "arg", src as string) as (ctx: CanvasRenderingContext2D, arg: unknown) => Promise<void> | void;
        const { w, h } = a as { w: number; h: number };
        const c = document.createElement("canvas");
        c.width = w;
        c.height = h;
        const ctx = c.getContext("2d")!;
        return Promise.resolve(draw(ctx, a)).then(() => {
          const px = ctx.getImageData(0, 0, w, h).data;
          const rgb = new Uint8Array(w * h * 3);
          for (let i = 0, j = 0; i < px.length; i += 4, j += 3) {
            rgb[j] = px[i]!;
            rgb[j + 1] = px[i + 1]!;
            rgb[j + 2] = px[i + 2]!;
          }
          let s = "";
          for (let i = 0; i < rgb.length; i += 0x8000) s += String.fromCharCode(...rgb.subarray(i, i + 0x8000));
          return btoa(s);
        });
      },
      [fn, arg] as const,
    )
    .then((b64) => new Uint8Array(Buffer.from(b64, "base64")));

const TOP_DRAW = `
  const img = new Image();
  img.src = arg.shot;
  await img.decode();
  ctx.drawImage(img, 0, 0, arg.w, arg.h);
  // Soft shade under the tags so they read on any room.
  const g = ctx.createLinearGradient(0, 0, 0, 120);
  g.addColorStop(0, "rgba(20,12,6,0.35)");
  g.addColorStop(1, "rgba(20,12,6,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, arg.w, 120);
  const tag = (text, font, x, y, padX, h, fill, ink, line) => {
    ctx.font = font;
    const w = Math.ceil(ctx.measureText(text).width) + padX * 2;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 10);
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = line;
    ctx.stroke();
    ctx.fillStyle = ink;
    ctx.textBaseline = "middle";
    ctx.fillText(text, x + padX, y + h / 2 + 2);
  };
  tag("BALIKBAYAN BOX", '800 44px "Big Shoulders Stencil Display"', 40, 32, 18, 60, arg.paper, arg.ink, arg.ink);
  tag("Packed in " + arg.city, '700 26px "Atkinson Hyperlegible Next"', 40, arg.h - 76, 16, 46, arg.paper, arg.ink, arg.ink);
`;

const TITLE_DRAW = `
  ctx.fillStyle = arg.paper;
  ctx.fillRect(0, 0, arg.w, arg.h);
  ctx.fillStyle = arg.accent;
  ctx.fillRect(0, 0, arg.w, 6);
  ctx.fillStyle = arg.ink;
  ctx.font = '800 60px "Big Shoulders Stencil Display"';
  ctx.textBaseline = "alphabetic";
  ctx.fillText(arg.title.toUpperCase(), 56, 70);
`;

async function glyphSheet(page: Page): Promise<GlyphSheet> {
  const spec = {
    big: { font: '700 72px "Big Shoulders Display"', chars: "0123456789.%/" },
    small: { font: '700 24px "Atkinson Hyperlegible Next"', chars: Array.from({ length: 95 }, (_, i) => String.fromCharCode(32 + i)).join("") },
  };
  const out = await page.evaluate((spec) => {
    const pad = 4;
    const fonts: Record<string, { height: number; ascent: number; pad: number; top: number; glyphs: Record<string, [number, number, number]> }> = {};
    const m = document.createElement("canvas").getContext("2d")!;
    let width = 0;
    let top = 0;
    const layout: [string, string, string, number, number][] = [];
    for (const [name, { font, chars }] of Object.entries(spec)) {
      m.font = font;
      const probe = m.measureText("Hg0");
      const ascent = Math.ceil(probe.fontBoundingBoxAscent);
      const height = ascent + Math.ceil(probe.fontBoundingBoxDescent);
      const glyphs: Record<string, [number, number, number]> = {};
      let x = 0;
      for (const ch of chars) {
        const adv = Math.round(m.measureText(ch).width);
        const w = adv + pad * 2;
        glyphs[ch] = [x, w, adv];
        layout.push([name, ch, font, x + pad, top + ascent]);
        x += w;
      }
      fonts[name] = { height, ascent, pad, top, glyphs };
      width = Math.max(width, x);
      top += height;
    }
    const c = document.createElement("canvas");
    c.width = width;
    c.height = top;
    const ctx = c.getContext("2d", { willReadFrequently: true })!;
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, width, top);
    ctx.fillStyle = "#fff";
    ctx.textBaseline = "alphabetic";
    for (const [, ch, font, x, y] of layout) {
      ctx.font = font;
      ctx.fillText(ch, x, y);
    }
    const px = ctx.getImageData(0, 0, width, top).data;
    const alpha: number[] = [];
    for (let i = 0; i < px.length; i += 4) alpha.push(px[i]!);
    return { width, height: top, fonts, alpha };
  }, spec);
  return {
    width: out.width,
    height: out.height,
    fonts: out.fonts as unknown as GlyphSheet["fonts"],
    alpha: Uint8Array.from(out.alpha),
  };
}

mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ args: ["--enable-unsafe-swiftshader"] });
const page = await browser.newPage({ viewport: { width: 720, height: 900 } });
const palette = { paper: hex(COLORS.paper), ink: hex(COLORS.ink), accent: "#c2502b" };

const tops = new Map<LocationId, Uint8Array>();
for (const city of LOCATION_IDS) {
  const shot = await renderCity(page, city);
  await loadFonts(page);
  const rgb = await rgbOf(page, TOP_DRAW, { w: CARD_W, h: TOP_H, shot, city: locationById(city).city, ...palette });
  const file = band(rgb, TOP_H, true);
  writeFileSync(`${OUT}/top-${city}.bin`, file);
  tops.set(city, file);
  console.log(`top-${city}: ${(file.length / 1024).toFixed(0)} KB`);
}

await loadFonts(page);
const titles = new Map<TitleKey, Uint8Array>();
for (const key of Object.keys(TITLES) as TitleKey[]) {
  const rgb = await rgbOf(page, TITLE_DRAW, { w: CARD_W, h: TITLE_H, title: TITLES[key], ...palette });
  const file = band(rgb, TITLE_H, false);
  writeFileSync(`${OUT}/title-${key}.bin`, file);
  titles.set(key, file);
  console.log(`title-${key}: ${(file.length / 1024).toFixed(1)} KB`);
}

const sheet = await glyphSheet(page);
const glyphs = encodeGlyphs(sheet);
writeFileSync(`${OUT}/glyphs.bin`, glyphs);
console.log(`glyphs: ${(glyphs.length / 1024).toFixed(1)} KB (${sheet.width}×${sheet.height})`);
await browser.close();

// Sample cards for a visual check, outside the deployed folder.
const keys = Object.keys(TITLES) as TitleKey[];
if (samples) mkdirSync(samples, { recursive: true });
for (const [i, city] of samples ? LOCATION_IDS.entries() : []) {
  const numbers = drawNumbers(sheet, {
    score: 889 - i * 97,
    grams: 38_600 - i * 1_150,
    limitGrams: LIMIT_GRAMS,
    fillPercent: 92 - i * 6,
    requestsMet: 3,
    requestsTotal: 4,
    dateLine: i % 2 ? "Free Pack, Dec 18, 2026" : "Daily Box, Dec 8, 2026",
    host: "box.acbalaga.dev",
  });
  const png = await assembleCard(decodeBand(tops.get(city)!)!, decodeBand(titles.get(keys[i]!)!)!, numbers);
  writeFileSync(`${samples}/sample-${city}.png`, png);
}
console.log(`wrote ${OUT}`);
