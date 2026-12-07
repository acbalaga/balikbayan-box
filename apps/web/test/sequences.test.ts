import { describe, expect, it } from "vitest";
import { LIMIT_GRAMS, UNPACK_MS } from "@balikbayan/core";
import { DIAL_SWEEP_DEG, LIMIT_ANGLE, needleAngle, sealDuration, sealPose, type SealKind } from "../src/scene/sequences.ts";

const KINDS: SealKind[] = ["pass", "over", "fail"];

describe("seal and weigh-in timelines", () => {
  it("start open and end in the right state", () => {
    for (const reduced of [false, true]) {
      for (const k of KINDS) {
        const end = sealPose(k, sealDuration(k, reduced) + 1, reduced);
        // Over: the box is open again for the unpack. Otherwise it's shut.
        expect(end.sides, `${k} ${reduced}`).toBe(k === "over" ? 0 : 1);
        expect(end.lids, `${k} ${reduced}`).toBe(k === "over" ? 0 : 1);
        expect(end.tape, `${k} ${reduced}`).toBe(k === "pass" ? 1 : 0);
        expect(end.stamp, `${k} ${reduced}`).toBe(k === "pass" ? 1 : 0);
        expect(end.dial && end.banner, `${k} ${reduced}`).toBe(true);
        expect(end.needle, `${k} ${reduced}`).toBeCloseTo(1, 5);
      }
      expect(sealPose("pass", 0, false).lids).toBe(0);
    }
  });

  it("closes the short side flaps before the long lids, and tapes only a shut box", () => {
    for (let t = 0; t <= sealDuration("pass", false); t += 10) {
      const p = sealPose("pass", t, false);
      expect(p.lids).toBeLessThanOrEqual(p.sides + 1e-9);
      if (p.tape > 0) expect(p.lids).toBe(1);
      if (p.stamp > 0) expect(p.tape).toBe(1);
    }
  });

  it("leaves almost all of the 20 s unpack window to the player", () => {
    expect(sealDuration("over", false)).toBeLessThanOrEqual(1500);
    expect(sealDuration("over", true)).toBeLessThanOrEqual(1500);
    expect(sealDuration("over", false) / UNPACK_MS).toBeLessThan(0.08);
  });

  it("never moves parts in reduced motion: every value is a cut", () => {
    for (const k of KINDS)
      for (let t = 0; t <= sealDuration(k, true) + 100; t += 10) {
        const p = sealPose(k, t, true);
        for (const v of [p.sides, p.lids, p.tape, p.needle, p.stamp]) expect([0, 1]).toContain(v);
        expect(p.glint).toBe(0);
      }
  });

  it("puts 40 kg at the start of the red zone and clamps the dial", () => {
    expect(needleAngle(0)).toBe(-DIAL_SWEEP_DEG / 2);
    expect(needleAngle(LIMIT_GRAMS)).toBe(LIMIT_ANGLE);
    expect(LIMIT_ANGLE).toBeGreaterThan(0);
    expect(needleAngle(LIMIT_GRAMS - 1)).toBeLessThan(LIMIT_ANGLE);
    expect(needleAngle(999_999)).toBe(DIAL_SWEEP_DEG / 2);
    expect(needleAngle(-5)).toBe(-DIAL_SWEEP_DEG / 2);
  });
});
