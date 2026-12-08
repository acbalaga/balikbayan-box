/**
 * The link-preview card, 1200 × 630, built for the Free plan's 10 ms of CPU.
 *
 * The card is one PNG made of horizontal bands, top to bottom:
 *   1. top:     the wordmark and the sealed box in that city's room (one per city)
 *   2. title:   the run's title (one per title)
 *   3. numbers: score, weight, fill, requests, date, drawn here per result
 *
 * Bands 1 and 2 are rendered and deflated at build time (scripts/og-bands.ts)
 * and stored as ready-to-join IDAT chunks. Their deflate data ends on a byte
 * boundary without a final block, so the next band's data can follow it
 * directly inside the same zlib stream. At request time this module draws
 * only the numbers band, deflates it last (its final block ends the stream),
 * combines the bands' Adler-32 checksums, and adds IEND.
 *
 * Pure functions over byte arrays; no Worker API besides CompressionStream.
 */

export const CARD_W = 1200;
export const CARD_H = 630;
export const TOP_H = 400;
export const TITLE_H = 90;
export const NUMBERS_H = CARD_H - TOP_H - TITLE_H;
/** One row of RGB pixels plus PNG's filter-type byte. */
export const STRIDE = CARD_W * 3 + 1;

// ---- checksums ------------------------------------------------------------

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(data: Uint8Array, crc = 0): number {
  let c = ~crc >>> 0;
  for (let i = 0; i < data.length; i++) c = CRC_TABLE[(c ^ data[i]!) & 0xff]! ^ (c >>> 8);
  return ~c >>> 0;
}

const ADLER_MOD = 65521;

export function adler32(data: Uint8Array): number {
  let a = 1;
  let b = 0;
  for (let i = 0; i < data.length; ) {
    // 5552 is the most bytes that can be summed before b can overflow 2^32.
    const end = Math.min(i + 5552, data.length);
    for (; i < end; i++) {
      a += data[i]!;
      b += a;
    }
    a %= ADLER_MOD;
    b %= ADLER_MOD;
  }
  return ((b << 16) | a) >>> 0;
}

/** Adler-32 of A followed by B, from adler(A), adler(B) and B's length (zlib's adler32_combine). */
export function adler32Combine(adlerA: number, adlerB: number, lengthB: number): number {
  const rem = lengthB % ADLER_MOD;
  let a = adlerA & 0xffff;
  let b = (rem * a) % ADLER_MOD;
  a += (adlerB & 0xffff) + ADLER_MOD - 1;
  b += ((adlerA >>> 16) & 0xffff) + ((adlerB >>> 16) & 0xffff) + ADLER_MOD - rem;
  a %= ADLER_MOD;
  b %= ADLER_MOD;
  return ((b << 16) | a) >>> 0;
}

// ---- PNG structure ---------------------------------------------------------

export const PNG_SIGNATURE = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
/** zlib header: deflate, 32 KB window, no preset dictionary (0x7801 % 31 === 0). */
export const ZLIB_HEADER = new Uint8Array([0x78, 0x01]);

const ascii = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0));

function u32(out: Uint8Array, at: number, v: number): void {
  out[at] = v >>> 24;
  out[at + 1] = (v >>> 16) & 0xff;
  out[at + 2] = (v >>> 8) & 0xff;
  out[at + 3] = v & 0xff;
}

export function readU32(b: Uint8Array, at: number): number {
  return ((b[at]! << 24) | (b[at + 1]! << 16) | (b[at + 2]! << 8) | b[at + 3]!) >>> 0;
}

/** length, type, data, CRC over type and data. */
export function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  u32(out, 0, data.length);
  out.set(ascii(type), 4);
  out.set(data, 8);
  u32(out, 8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}

/** IHDR for the card: 8-bit truecolour RGB, no interlace. */
export function ihdr(): Uint8Array {
  const d = new Uint8Array(13);
  u32(d, 0, CARD_W);
  u32(d, 4, CARD_H);
  d[8] = 8; // bit depth
  d[9] = 2; // colour type: RGB
  return chunk("IHDR", d);
}

/**
 * A pre-built band as stored in apps/web/public/og/*.bin:
 *   "BBOG", Adler-32 of the band's raw (filtered) rows, raw length, then the
 *   PNG bytes to splice in as they are. The top band's bytes start with the
 *   PNG signature, IHDR and the zlib header.
 */
export interface Band {
  readonly adler: number;
  readonly rawLength: number;
  readonly bytes: Uint8Array;
}

const BAND_MAGIC = "BBOG";

export function encodeBand(b: Band): Uint8Array {
  const out = new Uint8Array(12 + b.bytes.length);
  out.set(ascii(BAND_MAGIC), 0);
  u32(out, 4, b.adler);
  u32(out, 8, b.rawLength);
  out.set(b.bytes, 12);
  return out;
}

export function decodeBand(file: Uint8Array): Band | null {
  if (file.length < 12 || String.fromCharCode(...file.subarray(0, 4)) !== BAND_MAGIC) return null;
  return { adler: readU32(file, 4), rawLength: readU32(file, 8), bytes: file.subarray(12) };
}

// ---- glyph sheet -----------------------------------------------------------

/** Coverage masks for two sizes of text, rendered at build time with the game's fonts. */
export interface GlyphFont {
  /** Strip height in pixels; every glyph cell is this tall. */
  readonly height: number;
  /** Baseline offset from the top of the strip. */
  readonly ascent: number;
  /** Blank columns left of the glyph's origin in each cell, for ink that overhangs. */
  readonly pad: number;
  /** char → [x of the cell in the sheet, cell width, advance]; all whole pixels. */
  readonly glyphs: Readonly<Record<string, readonly [number, number, number]>>;
  /** Row of the strip's top in the sheet. */
  readonly top: number;
}

export interface GlyphSheet {
  readonly width: number;
  readonly height: number;
  readonly fonts: { readonly big: GlyphFont; readonly small: GlyphFont };
  /** width × height coverage bytes, 0 to 255. */
  readonly alpha: Uint8Array;
}

const GLYPH_MAGIC = "BBGL";

export function encodeGlyphs(g: GlyphSheet): Uint8Array {
  const meta = new TextEncoder().encode(JSON.stringify({ width: g.width, height: g.height, fonts: g.fonts }));
  const out = new Uint8Array(8 + meta.length + g.alpha.length);
  out.set(ascii(GLYPH_MAGIC), 0);
  u32(out, 4, meta.length);
  out.set(meta, 8);
  out.set(g.alpha, 8 + meta.length);
  return out;
}

export function decodeGlyphs(file: Uint8Array): GlyphSheet | null {
  if (file.length < 8 || String.fromCharCode(...file.subarray(0, 4)) !== GLYPH_MAGIC) return null;
  const n = readU32(file, 4);
  const meta = JSON.parse(new TextDecoder().decode(file.subarray(8, 8 + n))) as Omit<GlyphSheet, "alpha">;
  const alpha = file.subarray(8 + n);
  if (alpha.length !== meta.width * meta.height) return null;
  return { ...meta, alpha };
}

// ---- the numbers band ------------------------------------------------------

type RGB = readonly [number, number, number];

/** Same palette as the game (style.css). */
export const COLORS = {
  ink: [0x2b, 0x1d, 0x12] as RGB,
  paper: [0xf3, 0xe6, 0xd3] as RGB,
  line: [0xb8, 0x9f, 0x80] as RGB,
  accent: [0xe0, 0x7a, 0x52] as RGB,
};

export interface CardNumbers {
  readonly score: number;
  readonly grams: number;
  readonly limitGrams: number;
  readonly fillPercent: number;
  readonly requestsMet: number;
  readonly requestsTotal: number;
  /** "Daily Box, Dec 8, 2026" */
  readonly dateLine: string;
  /** The site's address as shown, e.g. "box.acbalaga.dev". */
  readonly host: string;
}

/** Width of a string in a font; characters missing from the sheet are skipped. */
export function textWidth(font: GlyphFont, s: string): number {
  let w = 0;
  for (const ch of s) w += font.glyphs[ch]?.[2] ?? 0;
  return w;
}

/** Blend a string's coverage onto the band in one colour. x is the pen start, y the baseline. */
function drawText(band: Uint8Array, rows: number, sheet: GlyphSheet, font: GlyphFont, s: string, x: number, y: number, fg: RGB, bg: RGB): void {
  let pen = Math.round(x);
  const top = Math.round(y) - font.ascent;
  for (const ch of s) {
    const g = font.glyphs[ch];
    if (!g) continue;
    const [gx, gw, adv] = g;
    for (let r = 0; r < font.height; r++) {
      const by = top + r;
      if (by < 0 || by >= rows) continue;
      const src = (font.top + r) * sheet.width + gx;
      const row = by * STRIDE + 1;
      for (let c = 0; c < gw; c++) {
        const a = sheet.alpha[src + c]!;
        if (a === 0) continue;
        const bx = pen - font.pad + c;
        if (bx < 0 || bx >= CARD_W) continue;
        const o = row + bx * 3;
        // Blend from the background colour: text never overlaps other text.
        band[o] = bg[0] + (((fg[0] - bg[0]) * a + 127) / 255 | 0);
        band[o + 1] = bg[1] + (((fg[1] - bg[1]) * a + 127) / 255 | 0);
        band[o + 2] = bg[2] + (((fg[2] - bg[2]) * a + 127) / 255 | 0);
      }
    }
    pen += adv;
  }
}

const kg = (g: number) => (g / 1000).toFixed(1);

/** Column layout of the numbers band: x of each stat's left edge. */
export const COLUMNS = [56, 270, 520, 700] as const;

/** Raw rows (filter byte 0 + RGB) of the numbers band. */
export function drawNumbers(sheet: GlyphSheet, n: CardNumbers): Uint8Array<ArrayBuffer> {
  const rows = NUMBERS_H;
  const band = new Uint8Array(STRIDE * rows);
  const bg = COLORS.ink;
  // Fill one row, then copy it down.
  for (let x = 0; x < CARD_W; x++) band.set(bg, 1 + x * 3);
  for (let y = 1; y < rows; y++) band.copyWithin(y * STRIDE, 0, STRIDE);

  const { big, small } = sheet.fonts;
  const labelY = 44;
  const valueY = 112;
  const stats: [string, string, string][] = [
    ["SCORE", String(n.score), "/1000"],
    ["WEIGHT", kg(n.grams), ` / ${kg(n.limitGrams)} kg`],
    ["FILL", `${n.fillPercent}%`, ""],
    ["REQUESTS", `${n.requestsMet}/${n.requestsTotal}`, ""],
  ];
  stats.forEach(([label, value, unit], i) => {
    const x = COLUMNS[i]!;
    drawText(band, rows, sheet, small, label, x, labelY, COLORS.line, bg);
    drawText(band, rows, sheet, big, value, x, valueY, i === 0 ? COLORS.accent : COLORS.paper, bg);
    if (unit) drawText(band, rows, sheet, small, unit, x + textWidth(big, value) + 4, valueY, COLORS.line, bg);
  });
  // Right column: date and address, right-aligned.
  const right = CARD_W - 56;
  drawText(band, rows, sheet, small, n.dateLine, right - textWidth(small, n.dateLine), labelY + 30, COLORS.paper, bg);
  drawText(band, rows, sheet, small, n.host, right - textWidth(small, n.host), labelY + 68, COLORS.line, bg);
  return band;
}

// ---- assembly --------------------------------------------------------------

async function deflateRaw(data: Uint8Array<ArrayBuffer>): Promise<Uint8Array> {
  const stream = new Blob([data]).stream().pipeThrough(new CompressionStream("deflate-raw"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** Join the pre-built bands and the fresh numbers band into one PNG. */
export async function assembleCard(top: Band, title: Band, numbersRaw: Uint8Array<ArrayBuffer>): Promise<Uint8Array> {
  if (top.rawLength !== STRIDE * TOP_H || title.rawLength !== STRIDE * TITLE_H || numbersRaw.length !== STRIDE * NUMBERS_H) {
    throw new RangeError("band size");
  }
  const deflated = await deflateRaw(numbersRaw);
  let adler = adler32Combine(top.adler, title.adler, title.rawLength);
  adler = adler32Combine(adler, adler32(numbersRaw), numbersRaw.length);
  const tail = new Uint8Array(deflated.length + 4);
  tail.set(deflated, 0);
  u32(tail, deflated.length, adler);
  const last = chunk("IDAT", tail);
  const end = chunk("IEND", new Uint8Array(0));
  const out = new Uint8Array(top.bytes.length + title.bytes.length + last.length + end.length);
  let at = 0;
  for (const part of [top.bytes, title.bytes, last, end]) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}
