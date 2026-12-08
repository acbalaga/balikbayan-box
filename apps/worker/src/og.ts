/**
 * GET /og/{id}.png: the link-preview card for a stored result.
 * Fixed bands come from the static assets (apps/web/public/og, built by
 * scripts/og-bands.ts); see png.ts for how the card is put together.
 */
import { LIMIT_GRAMS } from "@balikbayan/core";
import { SECURITY_HEADERS } from "./headers.ts";
import { prettyDate } from "./pages.ts";
import { assembleCard, decodeBand, decodeGlyphs, drawNumbers, type Band, type GlyphSheet } from "./png.ts";
import type { ResultRow } from "./store.ts";

export interface AssetFetcher {
  fetch(input: Request | string): Promise<Response>;
}

/** Card parts never change within a deployment, so each isolate fetches each one once. */
const parts = new Map<string, Promise<unknown>>();

function part<T>(assets: AssetFetcher, origin: string, name: string, decode: (b: Uint8Array) => T | null): Promise<T> {
  let p = parts.get(name) as Promise<T> | undefined;
  if (!p) {
    p = (async () => {
      const res = await assets.fetch(new Request(`${origin}/og/${name}`));
      if (!res.ok) throw new Error(`og part ${name}: ${res.status}`);
      const v = decode(new Uint8Array(await res.arrayBuffer()));
      if (v === null) throw new Error(`og part ${name}: bad file`);
      return v;
    })();
    parts.set(name, p);
    // A failed fetch is retried by the next request, not remembered.
    p.catch(() => parts.delete(name));
  }
  return p;
}

/** Only a plain host name is drawn on the card; anything else is left off. */
export function cardHost(hostname: string): string {
  return /^[a-z0-9.-]{1,40}$/.test(hostname) ? hostname : "";
}

export async function renderCard(assets: AssetFetcher, origin: string, row: ResultRow): Promise<Uint8Array> {
  const [top, title, glyphs] = await Promise.all([
    part<Band>(assets, origin, `top-${row.stats.location}.bin`, decodeBand),
    part<Band>(assets, origin, `title-${row.title}.bin`, decodeBand),
    part<GlyphSheet>(assets, origin, "glyphs.bin", decodeGlyphs),
  ]);
  const s = row.stats;
  const numbers = drawNumbers(glyphs, {
    score: row.score,
    grams: s.grams,
    limitGrams: LIMIT_GRAMS,
    fillPercent: s.fillPercent,
    requestsMet: s.requestsMet,
    requestsTotal: s.requestsTotal,
    dateLine: `${row.mode === "daily" ? "Daily Box" : "Free Pack"}, ${prettyDate(row.createdAt)}`,
    host: cardHost(new URL(origin).hostname),
  });
  return assembleCard(top, title, numbers);
}

export function png(body: Uint8Array, cacheSeconds: number): Response {
  return new Response(body, {
    status: 200,
    headers: {
      ...SECURITY_HEADERS,
      "Content-Type": "image/png",
      "Content-Length": String(body.length),
      // Link previews are fetched by other sites' servers and sometimes shown in their pages.
      "Cross-Origin-Resource-Policy": "cross-origin",
      "Cache-Control": `public, max-age=${cacheSeconds}`,
    },
  });
}

/** Test hook: forget fetched parts. */
export function resetCardParts(): void {
  parts.clear();
}
