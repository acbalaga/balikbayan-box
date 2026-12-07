/**
 * The seal and weigh-in, as pure timelines: given the time since the sequence
 * started, where every moving part is. The scene and HUD only apply a pose, so
 * the timing is unit tested without a renderer.
 *
 *   pass   flaps fold (sides, then front and back), tape runs along the seam,
 *          the dial settles under 40 kg, the PASOK stamp lands. Then the result.
 *   over   flaps fold, the needle swings into the red, "Sobra po", the flaps pop
 *          open again for the unpack. Kept short: the 20 s unpack window starts
 *          at the seal (core/replay.ts), so every millisecond here is the
 *          player's.
 *   fail   the unpack ran out still over: flaps fold, needle in the red, no
 *          tape and no stamp. Then the result.
 *
 * Reduced motion: no tweening. Parts cut straight to their end state at a few
 * fixed moments, so the player still reads the dial and the stamp.
 */
import { LIMIT_GRAMS } from "@balikbayan/core";

export type SealKind = "pass" | "over" | "fail";

export interface SealPose {
  /** 0 open, 1 closed: the short side flaps (they go under). */
  sides: number;
  /** 0 open, 1 closed: the long front and back flaps. */
  lids: number;
  /** 0..1 how far the tape has run along the seam. */
  tape: number;
  /** 0..1 where the glint is on its one sweep along the fresh tape (0 or 1 = gone). */
  glint: number;
  /** Whether the dial is on screen. */
  dial: boolean;
  /** 0..1 how far the needle has swung toward the reading. */
  needle: number;
  /** 0 hidden, then 0..1 the stamp landing (1 = at rest). */
  stamp: number;
  /** Show the counter's line ("Sobra po" or "Pasok"). */
  banner: boolean;
}

interface Span {
  from: number;
  to: number;
}

const SPANS: Record<SealKind, Record<"sides" | "lids" | "tape" | "needle" | "stamp" | "reopen", Span | null> & { end: number; banner: number; dial: number }> = {
  pass: {
    sides: { from: 0, to: 380 },
    lids: { from: 260, to: 700 },
    tape: { from: 700, to: 1150 },
    needle: { from: 1000, to: 1700 },
    stamp: { from: 1750, to: 2000 },
    reopen: null,
    dial: 950,
    banner: 1800,
    end: 2600,
  },
  over: {
    sides: { from: 0, to: 250 },
    lids: { from: 150, to: 450 },
    tape: null,
    needle: { from: 350, to: 950 },
    stamp: null,
    reopen: { from: 1100, to: 1400 },
    dial: 300,
    banner: 950,
    end: 1400,
  },
  fail: {
    sides: { from: 0, to: 380 },
    lids: { from: 260, to: 700 },
    tape: null,
    needle: { from: 700, to: 1400 },
    stamp: null,
    reopen: null,
    dial: 650,
    banner: 1400,
    end: 2200,
  },
};

/** Reduced motion: when each part cuts to its end state. */
const CUTS: Record<SealKind, { closed: number; dial: number; stamp: number; reopen: number; end: number }> = {
  pass: { closed: 0, dial: 200, stamp: 700, reopen: Infinity, end: 1500 },
  over: { closed: 0, dial: 0, stamp: Infinity, reopen: 700, end: 700 },
  fail: { closed: 0, dial: 200, stamp: Infinity, reopen: Infinity, end: 1300 },
};

/** How long the sequence runs before the result (or the unpack) takes over. */
export function sealDuration(kind: SealKind, reduced: boolean): number {
  return reduced ? CUTS[kind].end : SPANS[kind].end;
}

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const progress = (t: number, s: Span | null) => (s ? clamp01((t - s.from) / (s.to - s.from)) : 0);
/** Smooth in and out. */
const ease = (x: number) => x * x * (3 - 2 * x);
/** A needle on a spring: overshoots a little, then settles. */
const spring = (x: number) => (x >= 1 ? 1 : 1 - Math.exp(-6 * x) * Math.cos(9 * x));

export function sealPose(kind: SealKind, t: number, reduced: boolean): SealPose {
  if (reduced) {
    const c = CUTS[kind];
    const closed = t >= c.closed && t < c.reopen ? 1 : 0;
    const stamped = t >= c.stamp ? 1 : 0;
    return {
      sides: closed,
      lids: closed,
      tape: kind === "pass" ? closed : 0,
      glint: 0,
      dial: t >= c.dial,
      needle: t >= c.dial ? 1 : 0,
      stamp: stamped,
      banner: kind === "over" ? true : stamped === 1 || (kind === "fail" && t >= c.dial),
    };
  }
  const s = SPANS[kind];
  const reopen = ease(progress(t, s.reopen));
  const tape = progress(t, s.tape);
  return {
    sides: ease(progress(t, s.sides)) * (1 - reopen),
    lids: ease(progress(t, s.lids)) * (1 - reopen),
    tape,
    // Once the tape is down, a glint crosses the whole strip.
    glint: s.tape ? progress(t, { from: s.tape.to, to: s.tape.to + 450 }) : 0,
    dial: t >= s.dial,
    needle: spring(progress(t, s.needle)),
    stamp: progress(t, s.stamp),
    banner: t >= s.banner,
  };
}

/** Dial range: 0 to 60 kg over 240°, so 40 kg sits two thirds round. */
export const DIAL_MAX_GRAMS = 60_000;
export const DIAL_SWEEP_DEG = 240;

/** Needle angle in degrees from straight up (negative = left) for a weight. */
export function needleAngle(grams: number): number {
  const f = Math.min(1, Math.max(0, grams / DIAL_MAX_GRAMS));
  return -DIAL_SWEEP_DEG / 2 + f * DIAL_SWEEP_DEG;
}

/** Where the red zone starts on the dial. */
export const LIMIT_ANGLE = needleAngle(LIMIT_GRAMS);
