import { describe, expect, it } from "vitest";
import { Rng, deriveSeed } from "../src/prng.ts";

// Vectors from the reference C implementation of xoshiro128** 1.1
// (Blackman and Vigna), seeded through splitmix32. See docs/plans/stage-1.md.
const VECTORS: Record<number, number[]> = {
  0: [3809008728, 1133695204, 53579671, 2891528803, 139681546, 2203266335, 104831812, 1587294886],
  1: [2442144158, 3238099751, 3819917871, 2104621829, 2021136066, 4223536128, 1515984730, 2298887649],
  42: [2837322924, 544945897, 479756282, 3500138142, 339756180, 113173290, 65323186, 1112262688],
  0xdeadbeef: [2306529437, 2576298207, 1250671110, 2699168992, 2319502352, 3183738783, 713926983, 3696815687],
  0xffffffff: [835879718, 1921286648, 2356205009, 1885780724, 980451116, 1053911718, 3677392737, 2464361898],
};

describe("xoshiro128**", () => {
  it("matches the reference output for raw state {1,2,3,4}", () => {
    const rng = Rng.fromState(1, 2, 3, 4);
    const out = Array.from({ length: 8 }, () => rng.nextU32());
    expect(out).toEqual([11520, 0, 5927040, 70819200, 2031721883, 1637235492, 1287239034, 3734860849]);
  });

  for (const [seed, expected] of Object.entries(VECTORS)) {
    it(`matches the reference output for seed ${seed}`, () => {
      const rng = new Rng(Number(seed));
      expect(Array.from({ length: 8 }, () => rng.nextU32())).toEqual(expected);
    });
  }

  it("rejects seeds that are not 32-bit unsigned integers", () => {
    for (const bad of [-1, 2 ** 32, 1.5, Number.NaN]) {
      expect(() => new Rng(bad)).toThrow();
    }
  });
});

describe("helpers", () => {
  it("int(n) stays in [0, n) and hits every value", () => {
    const rng = new Rng(7);
    const seen = new Set<number>();
    for (let i = 0; i < 5000; i++) {
      const v = rng.int(7);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(7);
      expect(Number.isInteger(v)).toBe(true);
      seen.add(v);
    }
    expect(seen.size).toBe(7);
  });

  it("range(min, max) is inclusive", () => {
    const rng = new Rng(9);
    const seen = new Set<number>();
    for (let i = 0; i < 2000; i++) seen.add(rng.range(-2, 2));
    expect([...seen].sort((a, b) => a - b)).toEqual([-2, -1, 0, 1, 2]);
  });

  it("weighted() follows integer weights and never picks a zero weight", () => {
    const rng = new Rng(11);
    const counts = [0, 0, 0, 0];
    const n = 40000;
    for (let i = 0; i < n; i++) counts[rng.weighted([55, 25, 0, 20])]!++;
    expect(counts[2]).toBe(0);
    expect(counts[0]! / n).toBeCloseTo(0.55, 1);
    expect(counts[1]! / n).toBeCloseTo(0.25, 1);
    expect(counts[3]! / n).toBeCloseTo(0.2, 1);
  });

  it("deriveSeed gives independent, stable sub-seeds", () => {
    expect(deriveSeed(42, 1)).toBe(deriveSeed(42, 1));
    expect(deriveSeed(42, 1)).not.toBe(deriveSeed(42, 2));
    expect(deriveSeed(42, 1)).not.toBe(deriveSeed(43, 1));
    const d = deriveSeed(0xffffffff, 0xffffffff);
    expect(d >>> 0).toBe(d);
  });
});
