import { describe, expect, it } from "vitest";
import { Grid, orientedDims } from "../src/grid.ts";
import { BOX_CELLS, BOX_D, BOX_H, BOX_W } from "../src/constants.ts";

const cube = (n: number) => ({ w: n, d: n, h: n });

describe("orientedDims", () => {
  const shoes = { w: 3, d: 2, h: 1 };
  it("odd yaw swaps width and depth", () => {
    expect(orientedDims(shoes, 0, false)).toEqual({ w: 3, d: 2, h: 1 });
    expect(orientedDims(shoes, 1, false)).toEqual({ w: 2, d: 3, h: 1 });
    expect(orientedDims(shoes, 2, false)).toEqual({ w: 3, d: 2, h: 1 });
    expect(orientedDims(shoes, 3, false)).toEqual({ w: 2, d: 3, h: 1 });
  });
  it("tip lays the item on its long side (depth and height swap)", () => {
    expect(orientedDims(shoes, 0, true)).toEqual({ w: 3, d: 1, h: 2 });
    expect(orientedDims(shoes, 1, true)).toEqual({ w: 1, d: 3, h: 2 });
  });
});

describe("Grid", () => {
  it("drops an item to the floor of an empty box", () => {
    const g = new Grid();
    expect(g.place(0, cube(1), 0, 0)).toEqual({ ok: true, y: 0 });
    expect(g.filledCells).toBe(1);
  });

  it("rests on the highest occupied cell under the footprint and leaves gaps under overhangs", () => {
    const g = new Grid();
    g.place(0, { w: 1, d: 1, h: 3 }, 0, 0); // a tall bottle in the corner
    const r = g.place(1, { w: 3, d: 2, h: 1 }, 0, 0); // shoes over it
    expect(r).toEqual({ ok: true, y: 3 });
    expect(g.cellAt(1, 0, 0)).toBe(-1); // gap under the overhang
    expect(g.cellAt(1, 3, 0)).toBe(1);
    expect(g.columnHeight(2, 1)).toBe(4);
    expect(g.columnHeight(5, 5)).toBe(0);
    expect(g.filledCells).toBe(3 + 6);
  });

  it("rejects out-of-bounds placements", () => {
    const g = new Grid();
    expect(g.place(0, cube(2), BOX_W - 1, 0).ok).toBe(false);
    expect(g.place(0, cube(2), 0, BOX_D - 1).ok).toBe(false);
    expect(g.place(0, cube(1), -1, 0).ok).toBe(false);
    expect(g.place(0, cube(1), 0.5, 0).ok).toBe(false);
    expect(g.filledCells).toBe(0);
  });

  it("rejects an item that would stick out above the rim", () => {
    const g = new Grid();
    expect(g.place(0, { w: 1, d: 1, h: 6 }, 0, 0).ok).toBe(true);
    expect(g.place(1, { w: 1, d: 1, h: 3 }, 0, 0).ok).toBe(false);
    expect(g.place(2, { w: 1, d: 1, h: 2 }, 0, 0)).toEqual({ ok: true, y: 6 });
    expect(g.columnHeight(0, 0)).toBe(BOX_H);
  });

  it("rejects a duplicate instance id", () => {
    const g = new Grid();
    g.place(0, cube(1), 0, 0);
    expect(g.place(0, cube(1), 3, 3).ok).toBe(false);
  });

  it("can fill the whole box exactly", () => {
    const g = new Grid();
    let id = 0;
    for (let y = 0; y < BOX_H; y++)
      for (let z = 0; z < BOX_D; z++)
        for (let x = 0; x < BOX_W; x++) expect(g.place(id++, cube(1), x, z)).toEqual({ ok: true, y });
    expect(g.filledCells).toBe(BOX_CELLS);
  });

  it("only removes items with nothing resting on them", () => {
    const g = new Grid();
    g.place(0, { w: 2, d: 2, h: 1 }, 0, 0);
    g.place(1, cube(1), 1, 1); // sits on item 0
    g.place(2, cube(1), 4, 4); // alone
    expect(g.canRemove(0)).toBe(false);
    expect(g.remove(0)).toBe(false);
    expect(g.canRemove(1)).toBe(true);
    expect(g.remove(1)).toBe(true);
    expect(g.canRemove(0)).toBe(true);
    expect(g.remove(0)).toBe(true);
    expect(g.remove(0)).toBe(false); // already gone
    expect(g.filledCells).toBe(1);
    expect(g.placedIds()).toEqual([2]);
  });

  it("an item resting on several others blocks all of them", () => {
    const g = new Grid();
    g.place(0, cube(1), 0, 0);
    g.place(1, cube(1), 1, 0);
    g.place(2, { w: 2, d: 1, h: 1 }, 0, 0); // bridges 0 and 1
    expect(g.canRemove(0)).toBe(false);
    expect(g.canRemove(1)).toBe(false);
    expect(g.canRemove(2)).toBe(true);
  });
});
