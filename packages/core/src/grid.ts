/**
 * The box as a voxel grid. Items are axis-aligned blocks of cells.
 * x runs across the width, z across the depth, y up from the floor.
 */

import { BOX_D, BOX_H, BOX_W } from "./constants.ts";

export interface Dims {
  readonly w: number;
  readonly d: number;
  readonly h: number;
}

export type Rot = 0 | 1 | 2 | 3;

/**
 * Size of an item in the box for a given orientation.
 * `tip` lays it on its long side (depth and height swap); odd yaw swaps width and depth.
 */
export function orientedDims(size: Dims, rot: Rot, tip: boolean): Dims {
  const base = tip ? { w: size.w, d: size.h, h: size.d } : { w: size.w, d: size.d, h: size.h };
  return rot % 2 === 1 ? { w: base.d, d: base.w, h: base.h } : base;
}

export interface Placement {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly dims: Dims;
}

export type PlaceResult = { ok: true; y: number } | { ok: false; reason: string };

const EMPTY = -1;

function idx(x: number, y: number, z: number): number {
  return x + z * BOX_W + y * BOX_W * BOX_D;
}

export class Grid {
  private readonly cells = new Int32Array(BOX_W * BOX_D * BOX_H).fill(EMPTY);
  private readonly placements = new Map<number, Placement>();
  private filled = 0;

  get filledCells(): number {
    return this.filled;
  }

  /** Instance id at a cell, or -1. */
  cellAt(x: number, y: number, z: number): number {
    return this.cells[idx(x, y, z)]!;
  }

  /** One above the highest occupied cell in a column (0 when empty). */
  columnHeight(x: number, z: number): number {
    for (let y = BOX_H - 1; y >= 0; y--) if (this.cells[idx(x, y, z)] !== EMPTY) return y + 1;
    return 0;
  }

  placementOf(iid: number): Placement | undefined {
    return this.placements.get(iid);
  }

  placedIds(): number[] {
    return [...this.placements.keys()].sort((a, b) => a - b);
  }

  /** Where the item would come to rest, or a reason it cannot go there. Does not change the grid. */
  probe(dims: Dims, x: number, z: number): PlaceResult {
    if (!Number.isInteger(x) || !Number.isInteger(z)) return { ok: false, reason: "position not an integer" };
    if (x < 0 || z < 0 || x + dims.w > BOX_W || z + dims.d > BOX_D) return { ok: false, reason: "outside the box" };
    let y = 0;
    for (let dx = 0; dx < dims.w; dx++) for (let dz = 0; dz < dims.d; dz++) y = Math.max(y, this.columnHeight(x + dx, z + dz));
    if (y + dims.h > BOX_H) return { ok: false, reason: "sticks out above the rim" };
    return { ok: true, y };
  }

  place(iid: number, dims: Dims, x: number, z: number): PlaceResult {
    if (this.placements.has(iid)) return { ok: false, reason: "item already in the box" };
    const r = this.probe(dims, x, z);
    if (!r.ok) return r;
    this.fill(x, r.y, z, dims, iid);
    this.placements.set(iid, { x, y: r.y, z, dims });
    this.filled += dims.w * dims.d * dims.h;
    return r;
  }

  /** True when the item is in the box and nothing rests on any of its top cells. */
  canRemove(iid: number): boolean {
    const p = this.placements.get(iid);
    if (!p) return false;
    const above = p.y + p.dims.h;
    if (above >= BOX_H) return true;
    for (let dx = 0; dx < p.dims.w; dx++)
      for (let dz = 0; dz < p.dims.d; dz++) if (this.cells[idx(p.x + dx, above, p.z + dz)] !== EMPTY) return false;
    return true;
  }

  remove(iid: number): boolean {
    if (!this.canRemove(iid)) return false;
    const p = this.placements.get(iid)!;
    this.fill(p.x, p.y, p.z, p.dims, EMPTY);
    this.placements.delete(iid);
    this.filled -= p.dims.w * p.dims.d * p.dims.h;
    return true;
  }

  private fill(x: number, y: number, z: number, dims: Dims, value: number): void {
    for (let dy = 0; dy < dims.h; dy++)
      for (let dz = 0; dz < dims.d; dz++)
        for (let dx = 0; dx < dims.w; dx++) this.cells[idx(x + dx, y + dy, z + dz)] = value;
  }
}
