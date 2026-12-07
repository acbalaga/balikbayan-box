import { describe, expect, it } from "vitest";
import { LEVELS, pinnedLevel, QualityController } from "../src/scene/quality.ts";

/** Feed `ms`-long frames for `forMs`; return the level after each change. */
function run(q: QualityController, ms: number, forMs: number): number[] {
  const seen: number[] = [];
  for (let t = 0; t < forMs; t += ms) if (q.frame(ms)) seen.push(q.index);
  return seen;
}

describe("low-power controller", () => {
  it("steps down in the plan's order: dust, bloom, AO, then render scale", () => {
    expect(LEVELS.map((l) => l.name)).toEqual(["full", "no dust", "no bloom", "no AO", "scale 0.75", "scale 0.6"]);
    for (let i = 1; i < LEVELS.length; i++) {
      const a = LEVELS[i - 1]!;
      const b = LEVELS[i]!;
      // Each step only takes something away.
      expect(b.scale <= a.scale && (!b.dust || a.dust) && (!b.bloom || a.bloom) && (!b.ao || a.ao)).toBe(true);
    }
  });

  it("holds at full quality at 60 fps", () => {
    const q = new QualityController();
    expect(run(q, 16.7, 60_000)).toEqual([]);
    expect(q.index).toBe(0);
  });

  it("steps down after about 2 s of slow frames, one level at a time", () => {
    const q = new QualityController();
    expect(run(q, 40, 1500)).toEqual([]);
    expect(run(q, 40, 1000)).toEqual([1]);
    // Still slow: the next step comes after another slow stretch, not at once.
    expect(run(q, 40, 1000)).toEqual([]);
    expect(run(q, 40, 1500)).toEqual([2]);
  });

  it("ignores a single hitch and paused-tab gaps", () => {
    const q = new QualityController();
    for (let i = 0; i < 600; i++) {
      q.frame(i % 120 === 0 ? 120 : 16.7);
      q.frame(5000); // tab came back after a pause
    }
    expect(q.index).toBe(0);
  });

  it("bottoms out at the last level", () => {
    const q = new QualityController();
    run(q, 60, 60_000);
    expect(q.index).toBe(LEVELS.length - 1);
  });

  it("steps back up after a long good stretch", () => {
    const q = new QualityController();
    run(q, 40, 2600);
    expect(q.index).toBe(1);
    expect(run(q, 12, 7000)).toEqual([]);
    expect(run(q, 12, 2000)).toEqual([0]);
  });

  it("doesn't oscillate on a phone that can only just hold a level", () => {
    // Fast at level 1, slow at level 0: each failed try up doubles the wait.
    const q = new QualityController();
    const changes: number[] = [];
    let t = 0;
    while (t < 300_000) {
      const ms = q.index === 0 ? 40 : 12;
      if (q.frame(ms)) changes.push(t);
      t += ms;
    }
    // Down once, then tries up at roughly 8, 16, 32, 64 and 120 s apart: a handful, not hundreds.
    expect(changes.length).toBeLessThan(14);
    const gaps = changes.slice(1).map((c, i) => c - changes[i]!);
    const upGaps = gaps.filter((_, i) => i % 2 === 0);
    for (let i = 1; i < upGaps.length; i++) expect(upGaps[i]!).toBeGreaterThanOrEqual(upGaps[i - 1]!);
  });

  it("a pinned level never changes", () => {
    const q = new QualityController({}, 3);
    run(q, 60, 30_000);
    run(q, 8, 300_000);
    expect(q.index).toBe(3);
    expect(pinnedLevel("?q=3")).toBe(3);
    expect(pinnedLevel("?q=9")).toBeNull();
    expect(pinnedLevel("?dev")).toBeNull();
  });
});
