import { readFileSync } from "node:fs";
import { join } from "node:path";
import { inflateSync } from "node:zlib";
import { beforeEach, describe, expect, it } from "vitest";
import { LOCATION_IDS, TITLES, type TitleKey } from "@balikbayan/core";
import worker, { type Env } from "../src/index.ts";
import { cardHost, renderCard, resetCardParts } from "../src/og.ts";
import {
  adler32,
  adler32Combine,
  CARD_H,
  CARD_W,
  COLORS,
  COLUMNS,
  crc32,
  decodeBand,
  decodeGlyphs,
  NUMBERS_H,
  readU32,
  STRIDE,
  TITLE_H,
  TOP_H,
} from "../src/png.ts";
import type { ResultRow } from "../src/store.ts";

const OG = join(import.meta.dirname, "../../web/public/og");
const T = Date.UTC(2026, 11, 8, 4, 0, 0);

function row(over: Partial<ResultRow> = {}): ResultRow {
  return {
    id: "AbCdEf1234",
    mode: "daily",
    score: 889,
    title: "pwede",
    createdAt: T,
    stats: { location: "tokyo", fillPercent: 92, grams: 38_600, itemsPacked: 43, requestsMet: 3, requestsTotal: 4, overweight: false, sealMs: 96_000 },
    ...over,
  };
}

/** The static assets, read from apps/web/public; counts fetches. */
function assets() {
  let fetches = 0;
  return {
    fetches: () => fetches,
    fetch: async (input: Request | string) => {
      fetches++;
      const path = new URL(typeof input === "string" ? input : input.url).pathname;
      expect(path).toMatch(/^\/og\/[a-z-]+\.bin$/);
      try {
        return new Response(readFileSync(join(OG, path.slice("/og/".length))));
      } catch {
        return new Response(null, { status: 404 });
      }
    },
  };
}

interface Decoded {
  width: number;
  height: number;
  colorType: number;
  /** Unfiltered RGB, width × height × 3. */
  rgb: Uint8Array;
  chunks: string[];
}

/** A small PNG reader for 8-bit RGB: checks every CRC, inflates (zlib checks Adler-32), unfilters. */
function decodePng(png: Uint8Array): Decoded {
  expect([...png.subarray(0, 8)]).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
  const chunks: string[] = [];
  const idat: Uint8Array[] = [];
  let width = 0;
  let height = 0;
  let colorType = -1;
  for (let at = 8; at < png.length; ) {
    const len = readU32(png, at);
    const type = String.fromCharCode(...png.subarray(at + 4, at + 8));
    const data = png.subarray(at + 8, at + 8 + len);
    expect(readU32(png, at + 8 + len), `${type} CRC`).toBe(crc32(png.subarray(at + 4, at + 8 + len)));
    chunks.push(type);
    if (type === "IHDR") {
      width = readU32(data, 0);
      height = readU32(data, 4);
      expect(data[8]).toBe(8);
      colorType = data[9]!;
      expect([data[10], data[11], data[12]]).toEqual([0, 0, 0]);
    }
    if (type === "IDAT") idat.push(data);
    at += 12 + len;
  }
  const raw = inflateSync(Buffer.concat(idat));
  expect(raw.length).toBe(height * (width * 3 + 1));
  const w = width * 3;
  const rgb = new Uint8Array(w * height);
  for (let y = 0; y < height; y++) {
    const f = raw[y * (w + 1)]!;
    for (let i = 0; i < w; i++) {
      const x = raw[y * (w + 1) + 1 + i]!;
      const a = i >= 3 ? rgb[y * w + i - 3]! : 0;
      const b = y > 0 ? rgb[(y - 1) * w + i]! : 0;
      const c = i >= 3 && y > 0 ? rgb[(y - 1) * w + i - 3]! : 0;
      let p = 0;
      if (f === 1) p = a;
      else if (f === 2) p = b;
      else if (f === 3) p = (a + b) >> 1;
      else if (f === 4) {
        const q = a + b - c;
        const pa = Math.abs(q - a);
        const pb = Math.abs(q - b);
        const pc = Math.abs(q - c);
        p = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      } else expect(f).toBe(0);
      rgb[y * w + i] = (x + p) & 0xff;
    }
  }
  return { width, height, colorType, rgb, chunks };
}

const px = (d: Decoded, x: number, y: number) => [...d.rgb.subarray((y * d.width + x) * 3, (y * d.width + x) * 3 + 3)];

/** Pixels in a rectangle that differ from a colour. */
function inked(d: Decoded, x0: number, y0: number, x1: number, y1: number, bg: readonly number[]): number {
  let n = 0;
  const [r, g, b] = bg as [number, number, number];
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const o = (y * d.width + x) * 3;
      if (d.rgb[o] !== r || d.rgb[o + 1] !== g || d.rgb[o + 2] !== b) n++;
    }
  }
  return n;
}

describe("checksums", () => {
  it("crc32 and adler32 match zlib's known values", () => {
    const abc = new TextEncoder().encode("123456789");
    expect(crc32(abc)).toBe(0xcbf43926);
    expect(adler32(abc)).toBe(0x091e01de);
  });

  it("adler32Combine equals the checksum of the joined data", () => {
    const a = new Uint8Array(70_000).map((_, i) => (i * 31) & 0xff);
    const b = new Uint8Array(123_457).map((_, i) => (i * 7 + 3) & 0xff);
    const joined = new Uint8Array(a.length + b.length);
    joined.set(a);
    joined.set(b, a.length);
    expect(adler32Combine(adler32(a), adler32(b), b.length)).toBe(adler32(joined));
    expect(adler32Combine(adler32(a), adler32(new Uint8Array(0)), 0)).toBe(adler32(a));
  });
});

describe("preview card", () => {
  beforeEach(() => resetCardParts());

  it("is a valid 1200 × 630 RGB PNG for every city and title, with the numbers drawn", async () => {
    const keys = Object.keys(TITLES) as TitleKey[];
    for (const [i, location] of LOCATION_IDS.entries()) {
      const r = row({ title: keys[i % keys.length]!, stats: { ...row().stats, location } });
      const card = decodePng(await renderCard(assets(), "https://box.acbalaga.dev", r));
      expect([card.width, card.height, card.colorType]).toEqual([CARD_W, CARD_H, 2]);
      expect(card.chunks[0]).toBe("IHDR");
      expect(card.chunks.at(-1)).toBe("IEND");
      // Top band: a rendered room, not one flat colour.
      const corner = px(card, 600, 200);
      expect(inked(card, 0, 0, CARD_W, TOP_H, corner)).toBeGreaterThan(CARD_W * TOP_H * 0.5);
      // Title band: paper, with ink where the title is.
      const paper = px(card, CARD_W - 10, TOP_H + TITLE_H - 10);
      expect(inked(card, 40, TOP_H + 12, 700, TOP_H + TITLE_H - 4, paper)).toBeGreaterThan(2_000);
      // Numbers band: ink background, every column has text, the right edge has the date and host.
      const y0 = TOP_H + TITLE_H;
      expect(px(card, 20, y0 + 5)).toEqual([...COLORS.ink]);
      expect(px(card, CARD_W - 5, CARD_H - 5)).toEqual([...COLORS.ink]);
      for (const x of COLUMNS) expect(inked(card, x, y0 + 20, x + 120, CARD_H - 10, COLORS.ink)).toBeGreaterThan(500);
      expect(inked(card, 900, y0 + 50, CARD_W - 50, CARD_H - 10, COLORS.ink)).toBeGreaterThan(500);
    }
  }, 30_000);

  it("draws the result's own numbers: different scores give different pixels only in the numbers band", async () => {
    const a = decodePng(await renderCard(assets(), "https://box.acbalaga.dev", row({ score: 889 })));
    const b = decodePng(await renderCard(assets(), "https://box.acbalaga.dev", row({ score: 512 })));
    const w = CARD_W * 3;
    expect(Buffer.compare(a.rgb.subarray(0, (TOP_H + TITLE_H) * w), b.rgb.subarray(0, (TOP_H + TITLE_H) * w))).toBe(0);
    expect(Buffer.compare(a.rgb.subarray((TOP_H + TITLE_H) * w), b.rgb.subarray((TOP_H + TITLE_H) * w))).not.toBe(0);
  });

  it("fetches each part once per isolate", async () => {
    const a = assets();
    await renderCard(a, "https://box.acbalaga.dev", row());
    await renderCard(a, "https://box.acbalaga.dev", row({ score: 10 }));
    expect(a.fetches()).toBe(3);
  });

  it("has a well-formed band for every city and every title", () => {
    for (const city of LOCATION_IDS) {
      const b = decodeBand(readFileSync(join(OG, `top-${city}.bin`)))!;
      expect(b.rawLength, city).toBe(STRIDE * TOP_H);
      expect([...b.bytes.subarray(1, 4)], city).toEqual([80, 78, 71]); // starts the PNG
    }
    for (const key of Object.keys(TITLES)) {
      const b = decodeBand(readFileSync(join(OG, `title-${key}.bin`)))!;
      expect(b.rawLength, key).toBe(STRIDE * TITLE_H);
      expect(String.fromCharCode(...b.bytes.subarray(4, 8)), key).toBe("IDAT");
    }
  });

  it("covers the characters the numbers band needs", () => {
    const sheet = decodeGlyphs(readFileSync(join(OG, "glyphs.bin")))!;
    for (const ch of "0123456789.%/") expect(sheet.fonts.big.glyphs[ch], ch).toBeDefined();
    for (const ch of "SCOREWIGHTFLQUDaily BoxFree Pack, JanFebMarAprMayJunJulAugSepOctNovDec0123456789/.kg-") {
      expect(sheet.fonts.small.glyphs[ch], ch).toBeDefined();
    }
  });

  it("only draws a plain host name", () => {
    expect(cardHost("box.acbalaga.dev")).toBe("box.acbalaga.dev");
    expect(cardHost("balikbayan-box.example.workers.dev")).toBe("balikbayan-box.example.workers.dev");
    expect(cardHost("xn--evil.com<script>")).toBe("");
    expect(cardHost("a".repeat(41))).toBe("");
  });

  it("keeps the Worker's own work well under the 10 ms CPU limit", async () => {
    const a = assets();
    await renderCard(a, "https://box.acbalaga.dev", row()); // parts fetched, code warm
    const times: number[] = [];
    for (let i = 0; i < 15; i++) {
      const t = performance.now();
      await renderCard(a, "https://box.acbalaga.dev", row({ score: 100 + i }));
      times.push(performance.now() - t);
    }
    times.sort((x, y) => x - y);
    const median = times[7]!;
    console.log(`card render: median ${median.toFixed(2)} ms, fastest ${times[0]!.toFixed(2)} ms`);
    // Wall time here includes the event loop; the Worker's CPU time is lower.
    expect(median).toBeLessThan(8);
  });

  it("numbers band size matches the layout", () => {
    expect(TOP_H + TITLE_H + NUMBERS_H).toBe(CARD_H);
    expect(STRIDE).toBe(CARD_W * 3 + 1);
  });
});

describe("/og/{id}.png route", () => {
  beforeEach(() => resetCardParts());

  function env(rows: Record<string, ResultRow>) {
    let queries = 0;
    const db = {
      prepare: () => ({
        bind: (id: string) => ({
          async first() {
            queries++;
            const r = rows[id];
            return r ? { id: r.id, mode: r.mode, stats: JSON.stringify(r.stats), score: r.score, title: r.title, created_at: r.createdAt } : null;
          },
        }),
      }),
    };
    return { e: { DB: db as unknown as D1Database, ASSETS: assets() } as unknown as Env, queries: () => queries };
  }
  const get = (e: Env, path: string, method = "GET") =>
    worker.fetch(new Request(`https://box.acbalaga.dev${path}`, { method }) as Request<unknown, IncomingRequestCfProperties>, e, undefined as unknown as ExecutionContext);

  it("serves the card as a cacheable PNG with the security headers", async () => {
    const { e } = env({ AbCdEf1234: row() });
    const r = await get(e, "/og/AbCdEf1234.png");
    expect(r.status).toBe(200);
    expect(r.headers.get("Content-Type")).toBe("image/png");
    expect(r.headers.get("Cache-Control")).toBe("public, max-age=86400");
    expect(r.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(r.headers.get("Strict-Transport-Security")).toContain("max-age=63072000");
    const body = new Uint8Array(await r.arrayBuffer());
    expect(Number(r.headers.get("Content-Length"))).toBe(body.length);
    expect(decodePng(body).width).toBe(CARD_W);
    // Unfurlers want small images; the card stays well under every platform's limit.
    expect(body.length).toBeLessThan(1024 * 1024);
  });

  it("404s unknown ids and never queries for bad ones", async () => {
    const { e, queries } = env({});
    expect((await get(e, "/og/AbCdEf1234.png")).status).toBe(404);
    expect(queries()).toBe(1);
    for (const p of ["/og/short.png", "/og/AbCdEf1234.jpg", "/og/AbCdEf1234", "/og/AbCdEf12345.png", "/og/Ab'dEf1234.png", "/og/a/b.png", "/og/top-tokyo.bin", "/og/glyphs.bin", "/og/"]) {
      const r = await get(e, p);
      expect(r.status, p).toBe(404);
      expect(r.headers.get("Cache-Control"), p).toBe("no-store");
    }
    expect(queries()).toBe(1);
  });

  it("allows GET and HEAD only", async () => {
    const { e } = env({ AbCdEf1234: row() });
    expect((await get(e, "/og/AbCdEf1234.png", "HEAD")).status).toBe(200);
    const r = await get(e, "/og/AbCdEf1234.png", "POST");
    expect(r.status).toBe(405);
    expect(r.headers.get("Allow")).toBe("GET, HEAD");
  });

  it("answers 500 without details when the parts are missing", async () => {
    const { e } = env({ AbCdEf1234: row() });
    (e as unknown as { ASSETS: unknown }).ASSETS = { fetch: async () => new Response(null, { status: 404 }) };
    const r = await get(e, "/og/AbCdEf1234.png");
    expect(r.status).toBe(500);
    expect(await r.json()).toEqual({ error: "server" });
  });
});
