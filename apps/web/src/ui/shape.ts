/**
 * Isometric icon of an item's block, in its current orientation, for tray cards.
 * Pure geometry: returns SVG polygon point lists and cell lines.
 */
import type { Dims } from "@balikbayan/core";

export interface IsoShape {
  readonly top: string;
  readonly left: string;
  readonly right: string;
  /** Cell boundary lines [x1, y1, x2, y2]. */
  readonly lines: readonly (readonly [number, number, number, number])[];
}

const COS = Math.cos(Math.PI / 6);
const SIN = 0.5;
/** Cap on pixels per cell, so small items stay small and sizes compare. */
const MAX_CELL_PX = 11;

export function isoShape(d: Dims, box: number): IsoShape {
  const proj = (x: number, y: number, z: number): [number, number] => [(x - z) * COS, (x + z) * SIN - y];
  const corners = [0, d.w].flatMap((x) => [0, d.h].flatMap((y) => [0, d.d].map((z) => proj(x, y, z))));
  const xs = corners.map((c) => c[0]);
  const ys = corners.map((c) => c[1]);
  const minX = Math.min(...xs);
  const minY = Math.min(...ys);
  const spanX = Math.max(...xs) - minX;
  const spanY = Math.max(...ys) - minY;
  const pad = 2;
  const scale = Math.min((box - pad * 2) / spanX, (box - pad * 2) / spanY, MAX_CELL_PX);
  const offX = (box - spanX * scale) / 2;
  const offY = (box - spanY * scale) / 2;
  const P = (x: number, y: number, z: number): [number, number] => {
    const [px, py] = proj(x, y, z);
    return [+((px - minX) * scale + offX).toFixed(2), +((py - minY) * scale + offY).toFixed(2)];
  };
  const poly = (pts: [number, number][]) => pts.map((p) => p.join(",")).join(" ");

  const { w, d: dd, h } = d;
  const lines: [number, number, number, number][] = [];
  const seg = (a: [number, number], b: [number, number]) => lines.push([a[0], a[1], b[0], b[1]]);
  for (let x = 1; x < w; x++) seg(P(x, h, 0), P(x, h, dd)), seg(P(x, 0, dd), P(x, h, dd));
  for (let z = 1; z < dd; z++) seg(P(0, h, z), P(w, h, z)), seg(P(w, 0, z), P(w, h, z));
  for (let y = 1; y < h; y++) seg(P(0, y, dd), P(w, y, dd)), seg(P(w, y, 0), P(w, y, dd));

  return {
    top: poly([P(0, h, 0), P(w, h, 0), P(w, h, dd), P(0, h, dd)]),
    left: poly([P(0, 0, dd), P(w, 0, dd), P(w, h, dd), P(0, h, dd)]),
    right: poly([P(w, 0, 0), P(w, 0, dd), P(w, h, dd), P(w, h, 0)]),
    lines,
  };
}
