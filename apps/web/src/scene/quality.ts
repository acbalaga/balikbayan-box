/**
 * Low-power controller. Watches frame times and steps the look down when the
 * phone can't keep up, in the order the plan sets: dust, bloom, AO, then
 * render scale 0.75 and 0.6. Steps back up only after a long good stretch,
 * and each step back down doubles the wait before the next try, so a phone on
 * the edge settles instead of flickering between levels.
 *
 * Pure: no DOM or three, so it is unit tested with scripted frame times.
 */

export interface QualityLevel {
  name: string;
  dust: boolean;
  bloom: boolean;
  ao: boolean;
  /** Multiplier on the base pixel ratio. */
  scale: number;
}

export const LEVELS: readonly QualityLevel[] = [
  { name: "full", dust: true, bloom: true, ao: true, scale: 1 },
  { name: "no dust", dust: false, bloom: true, ao: true, scale: 1 },
  { name: "no bloom", dust: false, bloom: false, ao: true, scale: 1 },
  { name: "no AO", dust: false, bloom: false, ao: false, scale: 1 },
  { name: "scale 0.75", dust: false, bloom: false, ao: false, scale: 0.75 },
  { name: "scale 0.6", dust: false, bloom: false, ao: false, scale: 0.6 },
];

export interface QualityOptions {
  /** Frames slower than this count as slow (ms). */
  slowMs: number;
  /** How long frames must stay slow before stepping down (ms). */
  downAfterMs: number;
  /** Frames faster than this count as good (ms). */
  goodMs: number;
  /** How long frames must stay good before trying a step up (ms), at first. */
  upAfterMs: number;
  /** Longest wait before trying a step up (ms). */
  maxUpAfterMs: number;
}

const DEFAULTS: QualityOptions = { slowMs: 33, downAfterMs: 2000, goodMs: 22, upAfterMs: 8000, maxUpAfterMs: 120_000 };

/** Gaps longer than this are a paused tab or a hitch, not a frame rate. */
const IGNORE_GAP_MS = 250;

export class QualityController {
  private level: number;
  private slowFor = 0;
  private goodFor = 0;
  private upAfter: number;
  /** The last change was a step up, so a quick fall back counts as a failed try. */
  private triedUp = false;
  /** Smoothed frame time, so one slow frame doesn't count as a slow stretch. */
  private avg = 16.7;
  private readonly opt: QualityOptions;

  constructor(
    opt: Partial<QualityOptions> = {},
    /** A fixed level (dev override): never changes. */
    private readonly pinned: number | null = null,
  ) {
    this.opt = { ...DEFAULTS, ...opt };
    this.upAfter = this.opt.upAfterMs;
    this.level = pinned ?? 0;
  }

  get current(): QualityLevel {
    return LEVELS[this.level]!;
  }

  get index(): number {
    return this.level;
  }

  /** Feed one frame's duration. Returns true if the level changed. */
  frame(ms: number): boolean {
    if (this.pinned !== null || !(ms > 0) || ms > IGNORE_GAP_MS) return false;
    this.avg = this.avg * 0.8 + ms * 0.2;
    if (this.avg > this.opt.slowMs) {
      this.slowFor += ms;
      this.goodFor = 0;
    } else if (this.avg < this.opt.goodMs) {
      this.goodFor += ms;
      this.slowFor = 0;
    } else {
      // In between: neither stretch grows, and neither resets.
    }

    if (this.slowFor >= this.opt.downAfterMs && this.level < LEVELS.length - 1) {
      this.level++;
      this.slowFor = 0;
      this.goodFor = 0;
      // Fell back down after trying a higher level: wait longer next time.
      if (this.triedUp) this.upAfter = Math.min(this.upAfter * 2, this.opt.maxUpAfterMs);
      this.triedUp = false;
      this.avg = this.opt.goodMs;
      return true;
    }
    if (this.goodFor >= this.upAfter && this.level > 0) {
      this.level--;
      this.goodFor = 0;
      this.slowFor = 0;
      this.triedUp = true;
      return true;
    }
    return false;
  }
}

/** `?q=N` in the URL pins a level (0 = full) for testing on a phone. */
export function pinnedLevel(search: string): number | null {
  const q = new URLSearchParams(search).get("q");
  if (q === null) return null;
  const n = Number(q);
  return Number.isInteger(n) && n >= 0 && n < LEVELS.length ? n : null;
}
