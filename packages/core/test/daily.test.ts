import { describe, expect, it } from "vitest";
import { dailySeed } from "../src/daily.ts";
import { generatePile } from "../src/generator.ts";

describe("dailySeed", () => {
  it("is stable for a date and differs across dates", () => {
    expect(dailySeed("2026-12-05")).toBe(dailySeed("2026-12-05"));
    const year = new Set<number>();
    const d = new Date(Date.UTC(2027, 0, 1));
    for (let i = 0; i < 365; i++) {
      year.add(dailySeed(d.toISOString().slice(0, 10)));
      d.setUTCDate(d.getUTCDate() + 1);
    }
    expect(year.size).toBe(365);
  });

  it("gives a valid pile", () => {
    expect(() => generatePile(dailySeed("2026-12-25"))).not.toThrow();
  });

  it("rejects anything that is not YYYY-MM-DD", () => {
    for (const bad of ["2026-13-01", "2026-1-5", "05/12/2026", "", "2026-12-05T00:00"]) {
      expect(() => dailySeed(bad)).toThrow();
    }
  });
});
