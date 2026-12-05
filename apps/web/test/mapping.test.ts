import { describe, expect, it } from "vitest";
import { BOX_D, BOX_W } from "@balikbayan/core";
import { cellToWorld, footprintAt, nudge, nextRot, worldToGrid } from "../src/input/mapping.ts";

describe("world and grid", () => {
  it("centres the box on the origin, one world unit per cell", () => {
    expect(worldToGrid(0, 0)).toEqual({ gx: BOX_W / 2, gz: BOX_D / 2 });
    expect(cellToWorld(0, 0, { w: 1, d: 1 })).toEqual({ x: -BOX_W / 2 + 0.5, z: -BOX_D / 2 + 0.5 });
    expect(cellToWorld(0, 0, { w: BOX_W, d: BOX_D })).toEqual({ x: 0, z: 0 });
  });
});

describe("footprintAt", () => {
  it("centres the footprint under the pointer", () => {
    expect(footprintAt(4.2, 3.1, { w: 1, d: 1 })).toEqual({ x: 4, z: 3 });
    expect(footprintAt(4.0, 3.0, { w: 2, d: 2 })).toEqual({ x: 3, z: 2 });
    expect(footprintAt(4.6, 3.2, { w: 3, d: 1 })).toEqual({ x: 3, z: 3 });
  });

  it("clamps inside the box when the pointer is near or past an edge", () => {
    expect(footprintAt(-3, -3, { w: 2, d: 2 })).toEqual({ x: 0, z: 0 });
    expect(footprintAt(99, 99, { w: 3, d: 2 })).toEqual({ x: BOX_W - 3, z: BOX_D - 2 });
    expect(footprintAt(7.9, 0.1, { w: 4, d: 1 })).toEqual({ x: BOX_W - 4, z: 0 });
  });

  it("always returns whole cells inside the box", () => {
    for (let gx = -2; gx <= 10; gx += 0.37) {
      for (let gz = -2; gz <= 8; gz += 0.41) {
        const f = footprintAt(gx, gz, { w: 3, d: 2 });
        expect(Number.isInteger(f.x) && Number.isInteger(f.z)).toBe(true);
        expect(f.x).toBeGreaterThanOrEqual(0);
        expect(f.x + 3).toBeLessThanOrEqual(BOX_W);
        expect(f.z).toBeGreaterThanOrEqual(0);
        expect(f.z + 2).toBeLessThanOrEqual(BOX_D);
      }
    }
  });
});

describe("keyboard", () => {
  it("nudges by one cell and stays inside", () => {
    expect(nudge({ x: 2, z: 2 }, 1, 0, { w: 1, d: 1 })).toEqual({ x: 3, z: 2 });
    expect(nudge({ x: 0, z: 0 }, -1, -1, { w: 1, d: 1 })).toEqual({ x: 0, z: 0 });
    expect(nudge({ x: 5, z: 4 }, 1, 1, { w: 3, d: 2 })).toEqual({ x: 5, z: 4 });
  });

  it("re-clamps after a rotation makes the item wider", () => {
    expect(nudge({ x: 7, z: 0 }, 0, 0, { w: 3, d: 1 })).toEqual({ x: 5, z: 0 });
  });

  it("cycles rotation 0 to 3", () => {
    expect([0, 1, 2, 3].map((r) => nextRot(r as 0 | 1 | 2 | 3))).toEqual([1, 2, 3, 0]);
  });
});
