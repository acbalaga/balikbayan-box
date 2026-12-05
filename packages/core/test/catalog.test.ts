import { describe, expect, it } from "vitest";
import { CATALOG, TIER_SHARE, catalogById } from "../src/catalog.ts";
import { BOX_D, BOX_H, BOX_W } from "../src/constants.ts";

describe("catalog", () => {
  it("has about 60 items with unique ids", () => {
    expect(CATALOG.length).toBeGreaterThanOrEqual(55);
    expect(CATALOG.length).toBeLessThanOrEqual(65);
    expect(new Set(CATALOG.map((i) => i.id)).size).toBe(CATALOG.length);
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
