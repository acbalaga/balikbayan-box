import { describe, expect, it } from "vitest";
import { TAP_SLOP_PX, ZOOM_MAX, ZOOM_MIN, clampZoom, isTap, pinchZoom, stepZoom } from "../src/input/gestures.ts";
import { isoShape } from "../src/ui/shape.ts";

describe("tap vs drag", () => {
  it("is a tap while the pointer stays within the slop", () => {
    expect(isTap({ x: 10, y: 10 }, { x: 10 + TAP_SLOP_PX - 1, y: 10 })).toBe(true);
    expect(isTap({ x: 10, y: 10 }, { x: 10, y: 10 + TAP_SLOP_PX + 1 })).toBe(false);
  });
});

describe("zoom", () => {
  it("clamps to the allowed range", () => {
    expect(clampZoom(0.1)).toBe(ZOOM_MIN);
    expect(clampZoom(99)).toBe(ZOOM_MAX);
    expect(clampZoom(1.5)).toBe(1.5);
  });

  it("pinch scales with finger distance", () => {
    expect(pinchZoom(1, 100, 150)).toBeCloseTo(1.5);
    expect(pinchZoom(2, 200, 100)).toBeCloseTo(1);
    expect(pinchZoom(1, 100, 1000)).toBe(ZOOM_MAX);
    expect(pinchZoom(1, 0, 50)).toBe(1); // degenerate start distance
  });

  it("steps in and out and stays in range", () => {
    expect(stepZoom(1, 1)).toBeGreaterThan(1);
    expect(stepZoom(1, -1)).toBe(ZOOM_MIN);
    let z = 1;
    for (let i = 0; i < 20; i++) z = stepZoom(z, 1);
    expect(z).toBe(ZOOM_MAX);
  });
});

describe("isoShape", () => {
  it("fits inside the icon box for every size the game uses", () => {
    for (const [w, d, h] of [[1, 1, 1], [3, 2, 1], [1, 3, 2], [6, 1, 1], [4, 4, 2], [3, 3, 3], [4, 2, 4], [5, 1, 2]] as const) {
      const s = isoShape({ w, d, h }, 56);
      const nums = [s.top, s.left, s.right].join(" ").split(/[ ,]/).map(Number);
      for (const n of nums) {
        expect(Number.isFinite(n)).toBe(true);
        expect(n).toBeGreaterThanOrEqual(-0.01);
        expect(n).toBeLessThanOrEqual(56.01);
      }
    }
  });

  it("draws bigger items bigger, up to the box", () => {
    const span = (s: ReturnType<typeof isoShape>) => {
      const xs = [s.top, s.left, s.right].join(" ").split(" ").map((p) => Number(p.split(",")[0]));
      return Math.max(...xs) - Math.min(...xs);
    };
    expect(span(isoShape({ w: 1, d: 1, h: 1 }, 56))).toBeLessThan(span(isoShape({ w: 3, d: 2, h: 1 }, 56)));
  });

  it("changes when the item is rotated", () => {
    expect(isoShape({ w: 3, d: 1, h: 1 }, 56)).not.toEqual(isoShape({ w: 1, d: 3, h: 1 }, 56));
  });

  it("has one cell line per internal cell boundary", () => {
    // 3x2x1: top has 2 + 1 lines, right face (d x h) 1 + 0, front face (w x h) 2 + 0
    expect(isoShape({ w: 3, d: 2, h: 1 }, 56).lines).toHaveLength(6);
  });
});
