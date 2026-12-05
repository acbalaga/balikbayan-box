import { describe, expect, it } from "vitest";
import { TITLES, computeScore, fillPercent, pickTitle, type ScoreInput } from "../src/score.ts";
import { BOX_CELLS, LIMIT_GRAMS } from "../src/constants.ts";

const base: ScoreInput = { filledCells: 0, grams: 0, requestsMet: 0, requestsTotal: 3, overweight: false };
const cellsFor = (pct: number) => Math.ceil((BOX_CELLS * pct) / 100);

describe("computeScore", () => {
  it("is 0 for an empty box", () => {
    expect(computeScore(base)).toBe(0);
  });

  it("is 1000 for a full box, all requests met, at the limit", () => {
    expect(computeScore({ ...base, filledCells: BOX_CELLS, grams: LIMIT_GRAMS, requestsMet: 3 })).toBe(1000);
  });

  it("weights fill 0.5, requests 0.3, weight 0.2", () => {
    expect(computeScore({ ...base, filledCells: BOX_CELLS })).toBe(500);
    expect(computeScore({ ...base, requestsMet: 3 })).toBe(300);
    expect(computeScore({ ...base, grams: LIMIT_GRAMS })).toBe(200);
    expect(computeScore({ ...base, filledCells: 192, grams: 20_000, requestsMet: 1 })).toBe(250 + 100 + 100);
  });

  it("caps the weight term at the limit", () => {
    expect(computeScore({ ...base, grams: LIMIT_GRAMS + 5000 })).toBe(200);
  });

  it("floors fractional scores", () => {
    // 0.5 * 1/384 * 1000 = 1.302...
    expect(computeScore({ ...base, filledCells: 1 })).toBe(1);
    // 0.3 * 1/7 * 1000 = 42.857...
    expect(computeScore({ ...base, requestsMet: 1, requestsTotal: 7 })).toBe(42);
  });

  it("is 0 when still overweight", () => {
    expect(computeScore({ ...base, filledCells: BOX_CELLS, grams: 45_000, requestsMet: 3, overweight: true })).toBe(0);
  });
});

describe("pickTitle", () => {
  const allMet = { ...base, requestsMet: 3 };
  it.each([
    [{ ...allMet, filledCells: cellsFor(95) }, "pro"],
    [{ ...allMet, filledCells: BOX_CELLS }, "pro"],
    [{ ...allMet, filledCells: cellsFor(95) - 1 }, "pwede"],
    [{ ...allMet, filledCells: cellsFor(80) }, "pwede"],
    [{ ...allMet, filledCells: cellsFor(80) - 1 }, "kulang"],
    [{ ...allMet, filledCells: 0 }, "kulang"],
  ] as const)("fill tiers %#", (input, key) => {
    expect(pickTitle(input)).toBe(key);
  });

  it("a skipped request beats any fill tier", () => {
    expect(pickTitle({ ...base, requestsMet: 2, filledCells: BOX_CELLS })).toBe("magtatampo");
    expect(pickTitle({ ...base, requestsMet: 2, filledCells: 10 })).toBe("magtatampo");
  });

  it("overweight beats everything", () => {
    expect(pickTitle({ ...base, requestsMet: 3, filledCells: BOX_CELLS, overweight: true })).toBe("naiwan");
    expect(pickTitle({ ...base, requestsMet: 0, overweight: true })).toBe("naiwan");
  });

  it("has copy for every title, from the spec, with no em dashes", () => {
    expect(TITLES).toEqual({
      pro: "Certified Balikbayan Pro",
      pwede: "Pwede na, Tita-approved",
      kulang: "Kulang pa daw",
      magtatampo: "May magtatampo",
      naiwan: "Naiwan sa bodega",
    });
    for (const t of Object.values(TITLES)) expect(t).not.toContain("—");
  });
});

describe("fillPercent", () => {
  it("floors to a whole percent", () => {
    expect(fillPercent(0)).toBe(0);
    expect(fillPercent(BOX_CELLS)).toBe(100);
    expect(fillPercent(cellsFor(95))).toBe(95);
    expect(fillPercent(cellsFor(95) - 1)).toBe(94);
  });
});
