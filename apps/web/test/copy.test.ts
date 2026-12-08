import { describe, expect, it } from "vitest";
import { CATALOG, catalogById, generatePile } from "@balikbayan/core";
import { BRANDS } from "./brands.ts";
import { allStaticCopy, chatMessage, requestLine, shortName, uiCopy } from "../src/copy.ts";

function corpus(): string[] {
  const lines = [...allStaticCopy(), ...CATALOG.map((c) => c.name)];
  for (let seed = 0; seed < 200; seed++) {
    const p = generatePile(seed);
    lines.push(...p.requests.map(requestLine));
    p.chats.forEach((c, i) => lines.push(chatMessage(c, i, seed, p.requests).text));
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
      const msg = chatMessage(c, i, 5, p.requests);
      expect(msg.from).toBe(c.request.relative);
      expect(msg.text.toLowerCase()).toContain(shortName(c.request.itemId).toLowerCase());
    }
  });
});

describe("local chat lines", () => {
  // How each city's lines refer to the place (city, country or region).
  const PLACE = { dubai: /Dubai/, milan: /Milan|Europe/, tokyo: /Tokyo|Japan/, la: /LA|States|America/ } as const;

  it("mention where the OFW is when a relative asks for a local item", () => {
    let seen = 0;
    for (let seed = 0; seed < 400; seed++) {
      const p = generatePile(seed);
      p.chats.forEach((c, i) => {
        const loc = catalogById(c.request.itemId).location;
        if (!loc || c.kind !== "add") return;
        seen++;
        expect(chatMessage(c, i, seed, p.requests).text, `${seed} ${c.request.itemId}`).toMatch(PLACE[loc]);
      });
    }
    expect(seen).toBeGreaterThan(50);
  });
});

describe("plain-English UI", () => {
  // Filipino words that belong in scripts (Nanay, chats, counter, titles), never on buttons or labels.
  const TAGALOG = /\b(na|po|ng|naman|daw|lang|iwan|ikot|tagilid|hulog|sige|isa|pa|talaga|sobra|tapos)\b/i;
  it("buttons and labels have no Tagalog", () => {
    for (const l of uiCopy()) expect(l, l).not.toMatch(TAGALOG);
  });
});
