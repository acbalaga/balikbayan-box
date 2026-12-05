/**
 * Deterministic PRNG shared by client and server.
 * xoshiro128** 1.1 (Blackman and Vigna), state seeded with splitmix32.
 * All arithmetic is 32-bit integer math via Math.imul and >>> 0.
 */

const GOLDEN = 0x9e3779b9;

function isU32(n: number): boolean {
  return Number.isInteger(n) && n >= 0 && n <= 0xffffffff;
}

function assertU32(n: number, what: string): void {
  if (!isU32(n)) throw new RangeError(`${what} must be a 32-bit unsigned integer, got ${n}`);
}

/** One splitmix32 mixing step applied to a value (stateless). */
export function mix32(x: number): number {
  let z = x >>> 0;
  z = Math.imul(z ^ (z >>> 16), 0x85ebca6b);
  z = Math.imul(z ^ (z >>> 13), 0xc2b2ae35);
  return (z ^ (z >>> 16)) >>> 0;
}

/** Derive a stable sub-seed from a seed and an integer tag. */
export function deriveSeed(seed: number, tag: number): number {
  return mix32((mix32((seed + GOLDEN) >>> 0) ^ Math.imul(tag >>> 0, 0x2545f491)) >>> 0);
}

function rotl(x: number, k: number): number {
  return ((x << k) | (x >>> (32 - k))) >>> 0;
}

export class Rng {
  private s0: number;
  private s1: number;
  private s2: number;
  private s3: number;

  constructor(seed: number) {
    assertU32(seed, "seed");
    let sm = seed;
    const next = (): number => {
      sm = (sm + GOLDEN) >>> 0;
      return mix32(sm);
    };
    this.s0 = next();
    this.s1 = next();
    this.s2 = next();
    this.s3 = next();
  }

  /** Build from a raw state. For reference-vector tests only. */
  static fromState(a: number, b: number, c: number, d: number): Rng {
    const rng = new Rng(0);
    rng.s0 = a >>> 0;
    rng.s1 = b >>> 0;
    rng.s2 = c >>> 0;
    rng.s3 = d >>> 0;
    return rng;
  }

  nextU32(): number {
    const result = Math.imul(rotl(Math.imul(this.s1, 5) >>> 0, 7), 9) >>> 0;
    const t = (this.s1 << 9) >>> 0;
    this.s2 = (this.s2 ^ this.s0) >>> 0;
    this.s3 = (this.s3 ^ this.s1) >>> 0;
    this.s1 = (this.s1 ^ this.s2) >>> 0;
    this.s0 = (this.s0 ^ this.s3) >>> 0;
    this.s2 = (this.s2 ^ t) >>> 0;
    this.s3 = rotl(this.s3, 11);
    return result;
  }

  /** Unbiased integer in [0, n), n in [1, 2^32]. Rejection sampling, no floats. */
  int(n: number): number {
    if (!Number.isInteger(n) || n < 1 || n > 0x100000000) throw new RangeError(`bad bound ${n}`);
    const limit = 0x100000000 - (0x100000000 % n);
    for (;;) {
      const x = this.nextU32();
      if (x < limit) return x % n;
    }
  }

  /** Integer in [min, max], inclusive. */
  range(min: number, max: number): number {
    if (max < min) throw new RangeError(`empty range ${min}..${max}`);
    return min + this.int(max - min + 1);
  }

  /** Index chosen with probability proportional to non-negative integer weights. */
  weighted(weights: readonly number[]): number {
    let total = 0;
    for (const w of weights) {
      if (!Number.isInteger(w) || w < 0) throw new RangeError(`bad weight ${w}`);
      total += w;
    }
    if (total <= 0) throw new RangeError("all weights are zero");
    let r = this.int(total);
    for (let i = 0; i < weights.length; i++) {
      r -= weights[i]!;
      if (r < 0) return i;
    }
    throw new Error("unreachable");
  }

  pick<T>(items: readonly T[]): T {
    if (items.length === 0) throw new RangeError("pick from empty list");
    return items[this.int(items.length)]!;
  }
}
