import { describe, expect, it } from "vitest";
import { catalogById, volumeOf } from "../src/catalog.ts";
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
} from "../src/constants.ts";
import { generatePile, pileFingerprint, type Pile } from "../src/generator.ts";
import { Rng } from "../src/prng.ts";
import { LOCATION_IDS, locationOf } from "../src/location.ts";

function randomSeeds(n: number, metaSeed: number): number[] {
  const rng = new Rng(metaSeed);
  return Array.from({ length: n }, () => rng.nextU32());
}

function allItems(p: Pile) {
  return [...p.queue, ...p.chats.map((c) => c.item)];
}

function checkInvariants(p: Pile): void {
  const items = allItems(p);
  const cells = items.reduce((s, i) => s + volumeOf(catalogById(i.itemId)), 0);
  const grams = items.reduce((s, i) => s + i.grams, 0);
  expect(cells).toBe(p.totalCells);
  expect(grams).toBe(p.totalGrams);
  expect(cells).toBeGreaterThanOrEqual(VOLUME_MIN);
  expect(cells).toBeLessThanOrEqual(VOLUME_MAX);
  expect(grams).toBeGreaterThanOrEqual(WEIGHT_MIN);
  expect(grams).toBeLessThanOrEqual(WEIGHT_MAX);

  // instance ids are 0..n-1, unique
  expect(items.map((i) => i.iid).sort((a, b) => a - b)).toEqual(items.map((_, k) => k));

  // max 3 of any item, chat items included
  const counts = new Map<string, number>();
  for (const i of items) counts.set(i.itemId, (counts.get(i.itemId) ?? 0) + 1);
  for (const [id, n] of counts) expect(n, id).toBeLessThanOrEqual(MAX_PER_ITEM);

  // per-item weight within ±10%
  for (const i of items) {
    const base = catalogById(i.itemId).grams;
    expect(Number.isInteger(i.grams)).toBe(true);
    expect(Math.abs(i.grams - base)).toBeLessThanOrEqual(Math.floor(base / 10));
  }

  // Nanay's requests: 3, distinct, present in the starting pile
  expect(p.requests).toHaveLength(NANAY_REQUESTS);
  const queueIds = new Set(p.queue.map((i) => i.itemId));
  for (const r of p.requests) expect(queueIds.has(r.itemId)).toBe(true);

  // every request (Nanay + chats) names a different item and a different relative
  const reqItems = [...p.requests, ...p.chats.map((c) => c.request)].map((r) => r.itemId);
  expect(new Set(reqItems).size).toBe(reqItems.length);
  const rels = [...p.requests, ...p.chats.map((c) => c.request)].map((r) => r.relative);
  expect(new Set(rels).size).toBe(rels.length);

  // chats: 2 to 4, in window, spaced, item matches request, swaps target distinct Nanay requests
  expect(p.chats.length).toBeGreaterThanOrEqual(CHAT_MIN);
  expect(p.chats.length).toBeLessThanOrEqual(CHAT_MAX);
  const swapped = new Set<number>();
  p.chats.forEach((c, k) => {
    expect(c.atMs).toBeGreaterThanOrEqual(CHAT_WINDOW_START_MS);
    expect(c.atMs).toBeLessThanOrEqual(CHAT_WINDOW_END_MS);
    if (k > 0) expect(c.atMs - p.chats[k - 1]!.atMs).toBeGreaterThanOrEqual(CHAT_GAP_MS);
    expect(c.request.itemId).toBe(c.item.itemId);
    if (c.kind === "swap") {
      expect(c.replaces).not.toBeNull();
      expect(swapped.has(c.replaces!)).toBe(false);
      swapped.add(c.replaces!);
    } else {
      expect(c.replaces).toBeNull();
    }
  });
}

describe("generatePile", () => {
  it("is deterministic: the same seed gives the identical pile", () => {
    for (const seed of [0, 1, 42, 0xdeadbeef, 0xffffffff]) {
      expect(generatePile(seed)).toEqual(generatePile(seed));
    }
  });

  it("gives 1,000 different piles for 1,000 random seeds, all inside the bands", () => {
    const seeds = randomSeeds(1000, 2026);
    expect(new Set(seeds).size).toBe(1000);
    const prints = new Set<string>();
    for (const seed of seeds) {
      const p = generatePile(seed);
      checkInvariants(p);
      prints.add(pileFingerprint(p));
    }
    expect(prints.size).toBe(1000);
  }, 30_000);

  it("keeps every city inside the bands, 1,000 distinct piles each", () => {
    const byLoc = new Map<string, Set<string>>(LOCATION_IDS.map((l) => [l, new Set()]));
    const rng = new Rng(4242);
    while ([...byLoc.values()].some((s) => s.size < 1000)) {
      const seed = rng.nextU32();
      const prints = byLoc.get(locationOf(seed))!;
      if (prints.size >= 1000) continue;
      const p = generatePile(seed);
      checkInvariants(p);
      prints.add(pileFingerprint(p));
    }
  }, 120_000);

  it("holds every invariant across 10,000 seeds", () => {
    for (const seed of randomSeeds(10_000, 7)) checkInvariants(generatePile(seed));
  }, 60_000);

  it("lands mostly in the 45 to 60 item range", () => {
    const counts = randomSeeds(2000, 99).map((s) => allItems(generatePile(s)).length);
    const inRange = counts.filter((n) => n >= 45 && n <= 60).length;
    // Tuning target from the Stage 1 plan, not a spec rule. Stage 2 retunes by play.
    expect(inRange / counts.length).toBeGreaterThan(0.75);
  }, 30_000);

  it("roughly follows the tier shares by count", () => {
    const tally = { staple: 0, comfort: 0, awkward: 0, wildcard: 0 };
    let total = 0;
    for (const s of randomSeeds(1000, 5)) {
      for (const i of generatePile(s).queue) {
        tally[catalogById(i.itemId).tier]++;
        total++;
      }
    }
    expect(tally.staple / total).toBeGreaterThan(0.45);
    expect(tally.staple / total).toBeLessThan(0.65);
    expect(tally.wildcard / total).toBeGreaterThan(0.02);
    expect(tally.wildcard / total).toBeLessThan(0.09);
  }, 30_000);

  it("rejects bad seeds", () => {
    expect(() => generatePile(-1)).toThrow();
    expect(() => generatePile(1.5)).toThrow();
  });
});
