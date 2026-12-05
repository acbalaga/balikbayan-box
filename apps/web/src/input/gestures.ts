/** Pure gesture helpers: tap detection and zoom. */

/** A pointer that moves less than this (px) between down and up is a tap. */
export const TAP_SLOP_PX = 10;

export const ZOOM_MIN = 1;
export const ZOOM_MAX = 1.7;
const ZOOM_STEP = 1.2;

export interface Point {
  readonly x: number;
  readonly y: number;
}

export function isTap(down: Point, up: Point): boolean {
  return Math.hypot(up.x - down.x, up.y - down.y) < TAP_SLOP_PX;
}

export function clampZoom(z: number): number {
  return Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, z));
}

/** Zoom after a pinch, from the zoom and finger distance when the pinch began. */
export function pinchZoom(startZoom: number, startDist: number, dist: number): number {
  if (startDist <= 0) return clampZoom(startZoom);
  return clampZoom(startZoom * (dist / startDist));
}

/** One step in (+1) or out (-1), for buttons and the mouse wheel. */
export function stepZoom(z: number, dir: 1 | -1): number {
  return clampZoom(dir > 0 ? z * ZOOM_STEP : z / ZOOM_STEP);
}
