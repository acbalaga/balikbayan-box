/**
 * Pure mapping between world space and box grid cells.
 * The box is centred on the origin, one world unit per cell, floor at y = 0.
 */
import { BOX_D, BOX_W, type Rot } from "@balikbayan/core";

export interface Footprint {
  readonly w: number;
  readonly d: number;
}

export interface Cell {
  readonly x: number;
  readonly z: number;
}

/** World x/z to continuous grid coordinates (0..BOX_W, 0..BOX_D across the box). */
export function worldToGrid(x: number, z: number): { gx: number; gz: number } {
  return { gx: x + BOX_W / 2, gz: z + BOX_D / 2 };
}

/** World centre of a footprint whose min corner is at cell (x, z). */
export function cellToWorld(x: number, z: number, f: Footprint): { x: number; z: number } {
  return { x: x + f.w / 2 - BOX_W / 2, z: z + f.d / 2 - BOX_D / 2 };
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Min corner of a footprint centred under a grid-space point, clamped inside the box. */
export function footprintAt(gx: number, gz: number, f: Footprint): Cell {
  return {
    x: clamp(Math.round(gx - f.w / 2), 0, BOX_W - f.w),
    z: clamp(Math.round(gz - f.d / 2), 0, BOX_D - f.d),
  };
}

/** Move by whole cells, staying inside the box. Also re-clamps after a rotation. */
export function nudge(c: Cell, dx: number, dz: number, f: Footprint): Cell {
  return { x: clamp(c.x + dx, 0, BOX_W - f.w), z: clamp(c.z + dz, 0, BOX_D - f.d) };
}

export function nextRot(r: Rot): Rot {
  return ((r + 1) % 4) as Rot;
}
