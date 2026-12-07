import { describe, expect, it } from "vitest";
import { catalogById } from "../src/catalog.ts";
import { dailySeed } from "../src/daily.ts";
import { generatePile } from "../src/generator.ts";
import { LOCATIONS, LOCATION_IDS, isLocationId, locationById, locationOf } from "../src/location.ts";
import { Rng } from "../src/prng.ts";

function seeds(n: number, meta: number): number[] {
  const rng = new Rng(meta);
  return Array.from({ length: n }, () => rng.nextU32());
}

describe("locations", () => {
  it("are the four cities Fred picked", () => {
    expect(LOCATIONS.map((l) => l.city)).toEqual(["Dubai", "Milan", "Tokyo", "Los Angeles"]);
    expect(locationById("la").region).toBe("US");
    expect(isLocationId("tokyo")).toBe(true);
    expect(isLocationId("manila")).toBe(false);
  });

  it("come from the seed, the same every time", () => {
    for (const s of seeds(200, 3)) expect(locationOf(s)).toBe(locationOf(s));
    expect(generatePile(12345).location).toBe(locationOf(12345));
  });

  it("spread evenly across seeds", () => {
    const counts = new Map<string, number>();
    const n = 10_000;
    for (const s of seeds(n, 11)) counts.set(locationOf(s), (counts.get(locationOf(s)) ?? 0) + 1);
    for (const id of LOCATION_IDS) {
      expect(Math.abs(counts.get(id)! / n - 0.25), id).toBeLessThan(0.02);
    }
  });

  it("fix one city for everyone on a Daily Box date", () => {
    const seed = dailySeed("2026-12-25");
    expect(generatePile(seed).location).toBe(locationOf(seed));
  });
});

describe("local items in the pile", () => {
  const piles = seeds(1000, 29).map(generatePile);

  it("only come from the run's own location", () => {
    for (const p of piles) {
      const all = [...p.queue, ...p.chats.map((c) => c.item)];
      const named = [...p.requests, ...p.chats.map((c) => c.request)];
      for (const id of [...all.map((i) => i.itemId), ...named.map((r) => r.itemId)]) {
        const loc = catalogById(id).location;
        expect(loc === null || loc === p.location, `${id} in ${p.location}`).toBe(true);
      }
    }
  });

  it("make up about a third of each location's piles", () => {
    for (const loc of LOCATION_IDS) {
      let local = 0;
      let total = 0;
      for (const p of piles.filter((x) => x.location === loc)) {
        const all = [...p.queue, ...p.chats.map((c) => c.item)];
        total += all.length;
        local += all.filter((i) => catalogById(i.itemId).location !== null).length;
      }
      const share = local / total;
      expect(share, loc).toBeGreaterThan(0.25);
      expect(share, loc).toBeLessThan(0.4);
    }
  });

  it("can be named in requests", () => {
    const named = piles.flatMap((p) => [...p.requests, ...p.chats.map((c) => c.request)]);
    expect(named.some((r) => catalogById(r.itemId).location !== null)).toBe(true);
  });
});
