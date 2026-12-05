/**
 * Score and title, from verified numbers only.
 * Score = 1000 × (0.5·F + 0.3·R + 0.2·W), floored, in exact integer arithmetic.
 */

import { BOX_CELLS, LIMIT_GRAMS } from "./constants.ts";

export type TitleKey = "pro" | "pwede" | "kulang" | "magtatampo" | "naiwan";

export const TITLES: Readonly<Record<TitleKey, string>> = Object.freeze({
  pro: "Certified Balikbayan Pro",
  pwede: "Pwede na, Tita-approved",
  kulang: "Kulang pa daw",
  magtatampo: "May magtatampo",
  naiwan: "Naiwan sa bodega",
});

export interface ScoreInput {
  readonly filledCells: number;
  readonly grams: number;
  readonly requestsMet: number;
  readonly requestsTotal: number;
  /** Still over the limit after the unpack. */
  readonly overweight: boolean;
}

/** Whole-percent fill, floored. */
export function fillPercent(filledCells: number): number {
  return Math.floor((filledCells * 100) / BOX_CELLS);
}

export function computeScore(s: ScoreInput): number {
  if (s.overweight) return 0;
  const T = s.requestsTotal;
  if (T <= 0) throw new RangeError("requestsTotal must be positive");
  const g = Math.min(s.grams, LIMIT_GRAMS);
  // Common denominator BOX_CELLS · T · LIMIT_GRAMS. All terms stay well below 2^53.
  const num = 500 * s.filledCells * T * LIMIT_GRAMS + 300 * s.requestsMet * BOX_CELLS * LIMIT_GRAMS + 200 * g * BOX_CELLS * T;
  const den = BOX_CELLS * T * LIMIT_GRAMS;
  return Math.floor(num / den);
}

/** Title precedence agreed for Stage 1: overweight, then skipped request, then fill. */
export function pickTitle(s: ScoreInput): TitleKey {
  if (s.overweight) return "naiwan";
  if (s.requestsMet < s.requestsTotal) return "magtatampo";
  if (s.filledCells * 100 >= BOX_CELLS * 95) return "pro";
  if (s.filledCells * 100 >= BOX_CELLS * 80) return "pwede";
  return "kulang";
}
