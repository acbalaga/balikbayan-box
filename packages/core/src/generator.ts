/**
 * Pile generator. One 32-bit seed in, the whole run's content out:
 * item queue, per-item weights, Nanay's requests and the chat interruptions.
 */

import { TIERS, TIER_SHARE, catalogFor, volumeOf, type CatalogItem, type Tier } from "./catalog.ts";
import { locationOf, type LocationId } from "./location.ts";
import {
  CHAT_GAP_MS,
  CHAT_MAX,
  CHAT_MIN,
  CHAT_WINDOW_END_MS,
  CHAT_WINDOW_START_MS,
  MAX_PER_ITEM,
  NANAY_REQUESTS,
  VOLUME_MAX,
  VOLUME_MIN,
  WEIGHT_MAX,
  WEIGHT_MIN,
} from "./constants.ts";
import { Rng, deriveSeed } from "./prng.ts";

/** Fictional relatives who send requests. Fixed list, no user text. */
export const RELATIVES: readonly string[] = Object.freeze([
  "Tita Baby",
  "Kuya Jun",
  "Lola Ising",
  "Ate Joy",
  "Tito Boy",
  "Pinsan Migs",
  "Inday",
  "Lolo Pedring",
  "Tita Cora",
  "Bunso",
]);

export interface PileItem {
  /** Instance id, unique within the run. Log events reference this. */
  readonly iid: number;
  readonly itemId: string;
  readonly grams: number;
}

export interface Request {
  readonly itemId: string;
  readonly relative: string;
}

export interface Chat {
  /** When the chat lands, in ms since the timer started. */
  readonly atMs: number;
  readonly kind: "add" | "swap";
  /** For a swap, the index of the Nanay request it replaces. */
  readonly replaces: number | null;
  readonly request: Request;
  /** The item that arrives with the chat, at the front of the tray. */
  readonly item: PileItem;
}

export interface Pile {
  readonly seed: number;
  /** Where the box is packed; decides the room and the local items. */
  readonly location: LocationId;
  /** Starting queue; the tray shows the first 3. */
  readonly queue: readonly PileItem[];
  /** Nanay's 3 requests, all present in the queue. */
  readonly requests: readonly Request[];
  readonly chats: readonly Chat[];
  /** Totals over queue and chat items. */
  readonly totalCells: number;
  readonly totalGrams: number;
}

const TAG_PILE = 0x50494c45; // "PILE"
const RESTARTS = 64;
const TAIL_ATTEMPTS = 200;

/** Tier weights for chat items: something awkward to find room for. */
const CHAT_TIER_SHARE: Readonly<Record<Tier, number>> = { staple: 0, comfort: 40, awkward: 45, wildcard: 15 };
/** Shared core to local items, by draw: about a third of the pile is local. */
const SOURCE_SHARE = { shared: 2, local: 1 } as const;

/** Tier weights for Nanay's requests: mostly everyday things. */
const REQUEST_TIER_SHARE: Readonly<Record<Tier, number>> = { staple: 3, comfort: 3, awkward: 1, wildcard: 1 };

interface Drawn {
  readonly item: CatalogItem;
  readonly grams: number;
}

class Drawer {
  private readonly counts = new Map<string, number>();
  private readonly pools: readonly (readonly CatalogItem[])[];

  constructor(private readonly rng: Rng, location: LocationId) {
    const items = catalogFor(location);
    this.pools = [items.filter((i) => i.location === null), items.filter((i) => i.location !== null)];
  }

  count(id: string): number {
    return this.counts.get(id) ?? 0;
  }

  release(id: string): void {
    this.counts.set(id, this.count(id) - 1);
  }

  /** Shared or local first, then the tier, then the item. */
  draw(share: Readonly<Record<Tier, number>>, exclude?: ReadonlySet<string>): Drawn {
    const open = (pool: readonly CatalogItem[], tier: Tier) =>
      pool.filter((i) => i.tier === tier && share[tier] > 0 && this.count(i.id) < MAX_PER_ITEM && !exclude?.has(i.id));
    const hasAny = (pool: readonly CatalogItem[]) => TIERS.some((t) => open(pool, t).length > 0);
    const sourceWeights = [hasAny(this.pools[0]!) ? SOURCE_SHARE.shared : 0, hasAny(this.pools[1]!) ? SOURCE_SHARE.local : 0];
    const pool = this.pools[this.rng.weighted(sourceWeights)]!;
    const weights = TIERS.map((t) => (open(pool, t).length > 0 ? share[t] : 0));
    const tier = TIERS[this.rng.weighted(weights)]!;
    const items = open(pool, tier);
    const item = items[this.rng.weighted(items.map((i) => i.draw))]!;
    const spread = Math.floor(item.grams / 10);
    const grams = item.grams + this.rng.range(-spread, spread);
    this.counts.set(item.id, this.count(item.id) + 1);
    return { item, grams };
  }
}

function sum(list: readonly Drawn[], f: (d: Drawn) => number): number {
  let s = 0;
  for (const d of list) s += f(d);
  return s;
}

function inBands(cells: number, grams: number): boolean {
  return cells >= VOLUME_MIN && cells <= VOLUME_MAX && grams >= WEIGHT_MIN && grams <= WEIGHT_MAX;
}

function shuffle<T>(rng: Rng, list: T[]): void {
  for (let i = list.length - 1; i > 0; i--) {
    const j = rng.int(i + 1);
    const tmp = list[i]!;
    list[i] = list[j]!;
    list[j] = tmp;
  }
}

function tryBuild(seed: number, location: LocationId, restart: number): Pile | null {
  const rng = new Rng(deriveSeed(seed, TAG_PILE + restart));
  const drawer = new Drawer(rng, location);

  // Chat items first, distinct from each other, so they count toward the bands.
  const nChats = rng.range(CHAT_MIN, CHAT_MAX);
  const chatDrawn: Drawn[] = [];
  const chatIds = new Set<string>();
  for (let k = 0; k < nChats; k++) {
    const d = drawer.draw(CHAT_TIER_SHARE, chatIds);
    chatDrawn.push(d);
    chatIds.add(d.item.id);
  }
  const chatCells = sum(chatDrawn, (d) => volumeOf(d.item));
  const chatGrams = sum(chatDrawn, (d) => d.grams);

  const pile: Drawn[] = [];
  let cells = chatCells;
  let grams = chatGrams;
  const fill = () => {
    while (cells < VOLUME_MIN) {
      const d = drawer.draw(TIER_SHARE);
      pile.push(d);
      cells += volumeOf(d.item);
      grams += d.grams;
    }
  };

  fill();
  let ok = inBands(cells, grams);
  for (let attempt = 0; !ok && attempt < TAIL_ATTEMPTS; attempt++) {
    const drop = Math.min(pile.length, 1 + (attempt % 8));
    for (let k = 0; k < drop; k++) {
      const d = pile.pop()!;
      drawer.release(d.item.id);
      cells -= volumeOf(d.item);
      grams -= d.grams;
    }
    fill();
    ok = inBands(cells, grams);
  }
  if (!ok) return null;

  shuffle(rng, pile);
  const queue: PileItem[] = pile.map((d, iid) => ({ iid, itemId: d.item.id, grams: d.grams }));

  // Nanay's requests: distinct items from the queue, not already a chat item.
  const candidates: CatalogItem[] = [];
  const seen = new Set<string>();
  for (const d of pile) {
    if (!seen.has(d.item.id) && !chatIds.has(d.item.id)) {
      seen.add(d.item.id);
      candidates.push(d.item);
    }
  }
  if (candidates.length < NANAY_REQUESTS) return null;

  const relatives = [...RELATIVES];
  shuffle(rng, relatives);

  const requests: Request[] = [];
  for (let k = 0; k < NANAY_REQUESTS; k++) {
    const idx = rng.weighted(candidates.map((c) => REQUEST_TIER_SHARE[c.tier]));
    const [chosen] = candidates.splice(idx, 1);
    requests.push({ itemId: chosen!.id, relative: relatives[k]! });
  }

  // Chat times: n slots in the window, at least CHAT_GAP_MS apart, whole seconds.
  const startS = CHAT_WINDOW_START_MS / 1000;
  const gapS = CHAT_GAP_MS / 1000;
  const slackS = CHAT_WINDOW_END_MS / 1000 - startS - (nChats - 1) * gapS;
  const offsets = Array.from({ length: nChats }, () => rng.range(0, slackS)).sort((a, b) => a - b);

  const unswapped = Array.from({ length: NANAY_REQUESTS }, (_, k) => k);
  const chats: Chat[] = chatDrawn.map((d, k) => {
    const swap = unswapped.length > 0 && rng.int(3) === 0;
    let replaces: number | null = null;
    if (swap) {
      [replaces] = unswapped.splice(rng.int(unswapped.length), 1) as [number];
    }
    const item: PileItem = { iid: queue.length + k, itemId: d.item.id, grams: d.grams };
    return {
      atMs: (startS + offsets[k]! + k * gapS) * 1000,
      kind: swap ? "swap" : "add",
      replaces,
      request: { itemId: d.item.id, relative: relatives[NANAY_REQUESTS + k]! },
      item,
    };
  });

  return { seed, location, queue, requests, chats, totalCells: cells, totalGrams: grams };
}

/** Build the run's pile from its seed. Same seed, same pile, on every machine. */
export function generatePile(seed: number): Pile {
  if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) {
    throw new RangeError(`seed must be a 32-bit unsigned integer, got ${seed}`);
  }
  const location = locationOf(seed);
  for (let r = 0; r < RESTARTS; r++) {
    const pile = tryBuild(seed, location, r);
    if (pile) return pile;
  }
  // Not seen across the test seeds; the Worker should issue another seed if it ever happens.
  throw new Error(`no pile inside the bands for seed ${seed}`);
}

/** Compact string that identifies a pile's content, for distinctness checks. */
export function pileFingerprint(p: Pile): string {
  const q = p.queue.map((i) => `${i.itemId}:${i.grams}`).join(",");
  const c = p.chats.map((ch) => `${ch.atMs}:${ch.kind}:${ch.item.itemId}:${ch.item.grams}`).join(",");
  const r = p.requests.map((x) => x.itemId).join(",");
  return `${p.location}|${q}|${c}|${r}`;
}
