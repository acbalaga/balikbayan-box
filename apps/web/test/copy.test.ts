import { describe, expect, it } from "vitest";
import { CATALOG, generatePile } from "@balikbayan/core";
import { allStaticCopy, chatLine, requestLine, shortName } from "../src/copy.ts";
import { manilaDate } from "../src/game/seeds.ts";

// Real brands and couriers that must never appear (spec brand rule).
const BRANDS = [
  "spam", "toblerone", "milo", "nido", "bear brand", "colgate", "safeguard", "nivea", "jergens", "vaseline",
  "nike", "adidas", "lbc", "forex", "ovaltine", "hershey", "nutella", "jollibee", "skippy", "argentina",
  "century tuna", "palm", "libby", "del monte", "johnson", "centrum", "pringles", "kirkland", "ferrero",
  "oster", "kitchenaid", "hanabishi", "dove", "lux", "ponds", "carnation", "folgers", "nescafe", "starbucks",
];

function corpus(): string[] {
  const lines = [...allStaticCopy(), ...CATALOG.map((c) => c.name)];
  for (let seed = 0; seed < 200; seed++) {
    const p = generatePile(seed);
    lines.push(...p.requests.map(requestLine));
    p.chats.forEach((c, i) => lines.push(chatLine(c, i, seed, p.requests)));
  }
  return lines;
}

describe("copy rules", () => {
  const lines = corpus();

  it("has no em dashes", () => {
    for (const l of lines) expect(l, l).not.toMatch(/—/);
  });

  it("names no real brands", () => {
    for (const l of lines) for (const b of BRANDS) expect(l.toLowerCase(), l).not.toMatch(new RegExp(`\\b${b}\\b`));
  });

  it("builds readable request and chat lines", () => {
    expect(shortName("lotion-2")).toBe("Lotion");
    const p = generatePile(5);
    expect(requestLine(p.requests[0]!)).toMatch(/ for /);
    for (const [i, c] of p.chats.entries()) {
      const line = chatLine(c, i, 5, p.requests);
      expect(line).toContain(c.request.relative);
      expect(line).toContain(shortName(c.request.itemId));
    }
  });
});

describe("manilaDate", () => {
  it("uses Manila time (UTC+8)", () => {
    expect(manilaDate(new Date("2026-12-05T15:59:00Z"))).toBe("2026-12-05");
    expect(manilaDate(new Date("2026-12-05T16:00:00Z"))).toBe("2026-12-06");
  });
});
