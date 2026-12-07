import { describe, expect, it } from "vitest";
import { CATALOG, TIERS, TIER_SHARE, catalogById, catalogFor } from "../src/catalog.ts";
import { LOCATION_IDS } from "../src/location.ts";
import { BOX_D, BOX_H, BOX_W } from "../src/constants.ts";

describe("catalog", () => {
  it("has about 60 shared items and unique ids", () => {
    const shared = CATALOG.filter((i) => i.location === null);
    expect(shared.length).toBeGreaterThanOrEqual(55);
    expect(shared.length).toBeLessThanOrEqual(65);
    expect(new Set(CATALOG.map((i) => i.id)).size).toBe(CATALOG.length);
  });

  it("has 10 local items per location, in every tier", () => {
    for (const loc of LOCATION_IDS) {
      const local = CATALOG.filter((i) => i.location === loc);
      expect(local, loc).toHaveLength(10);
      for (const tier of TIERS) expect(local.some((i) => i.tier === tier), `${loc} ${tier}`).toBe(true);
    }
    expect(CATALOG.every((i) => i.location === null || LOCATION_IDS.includes(i.location))).toBe(true);
  });

  it("gives each location the shared core plus only its own items", () => {
    for (const loc of LOCATION_IDS) {
      const items = catalogFor(loc);
      expect(items.every((i) => i.location === null || i.location === loc)).toBe(true);
      expect(items.length).toBe(CATALOG.filter((i) => i.location === null).length + 10);
    }
  });

  it("covers every tier", () => {
    for (const tier of Object.keys(TIER_SHARE)) {
      expect(CATALOG.some((i) => i.tier === tier)).toBe(true);
    }
  });

  it("has sane integer sizes and weights that fit the box upright", () => {
    for (const item of CATALOG) {
      for (const v of [item.w, item.d, item.h, item.grams, item.draw]) {
        expect(Number.isInteger(v), `${item.id}`).toBe(true);
        expect(v, `${item.id}`).toBeGreaterThan(0);
      }
      const fits = (item.w <= BOX_W && item.d <= BOX_D) || (item.d <= BOX_W && item.w <= BOX_D);
      expect(fits && item.h <= BOX_H, `${item.id} fits`).toBe(true);
      // ±10% variation must stay a positive whole number of grams
      expect(item.grams).toBeGreaterThanOrEqual(50);
    }
  });

  it("looks items up by id", () => {
    expect(catalogById("rice-cooker").tier).toBe("awkward");
    expect(() => catalogById("nope")).toThrow();
  });
});
