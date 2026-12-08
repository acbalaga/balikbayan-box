import { describe, expect, it } from "vitest";
import type { RunResult } from "@balikbayan/core";
import { shareText } from "../src/copy.ts";
import { CARD_H, CARD_W, cardInfo, drawCard, shareButtons, shareTextFor } from "../src/ui/share.ts";

const T = Date.UTC(2026, 11, 8, 4, 0, 0); // Dec 8 in Manila

const result: RunResult = {
  location: "milan",
  score: 889,
  title: "pwede",
  grams: 38_600,
  fillPercent: 92,
  requestsMet: 3,
  requestsTotal: 4,
  itemsPacked: 43,
  overweight: false,
  sealMs: 96_000,
} as RunResult;

describe("share card text", () => {
  it("comes from the result and fixed copy only", () => {
    const info = cardInfo(result, "daily", T, "box.acbalaga.dev");
    expect(info).toEqual({
      mode: "DAILY BOX",
      place: "Packed in Milan",
      title: "PWEDE NA, TITA-APPROVED",
      score: "889",
      stats: [
        ["WEIGHT", "38.6 / 40.0 kg"],
        ["FILL", "92%"],
        ["REQUESTS", "3 of 4"],
      ],
      date: "Dec 8, 2026",
      host: "box.acbalaga.dev",
    });
    expect(cardInfo(result, "free", T, "x").mode).toBe("FREE PACK");
    expect(cardInfo(result, "practice", T, "x").mode).toBe("PRACTICE");
  });

  it("share text adds the link only once there is one, and the dare only for the Daily Box", () => {
    expect(shareText("Kulang pa daw", 512, "Tokyo", false, null)).toBe("Kulang pa daw: 512/1000 packing a balikbayan box in Tokyo.");
    expect(shareTextFor(result, "daily")("https://box.acbalaga.dev/r/AbCdEf1234")).toBe(
      "Pwede na, Tita-approved: 889/1000 packing a balikbayan box in Milan. Same pile as today's Daily Box. Kaya mo ba? https://box.acbalaga.dev/r/AbCdEf1234",
    );
  });
});

describe("share buttons", () => {
  it("phones share; desktops download; copy appears with a link", () => {
    expect(shareButtons({ canShareFiles: true, finePointer: false, hasLink: false })).toEqual(["share"]);
    expect(shareButtons({ canShareFiles: true, finePointer: false, hasLink: true })).toEqual(["share", "copy"]);
    expect(shareButtons({ canShareFiles: false, finePointer: true, hasLink: true })).toEqual(["download", "copy"]);
    // A desktop that can share files keeps the download too.
    expect(shareButtons({ canShareFiles: true, finePointer: true, hasLink: false })).toEqual(["share", "download"]);
    // A phone without file sharing still gets the image.
    expect(shareButtons({ canShareFiles: false, finePointer: false, hasLink: false })).toEqual(["download"]);
  });
});

describe("drawCard", () => {
  /** A 2D context stand-in that records text, with widths from a rough per-character estimate. */
  function fakeCtx() {
    const texts: { text: string; x: number; y: number; align: string; width: number }[] = [];
    let px = 16;
    const ctx = {
      fillStyle: "",
      strokeStyle: "",
      lineWidth: 1,
      textBaseline: "",
      textAlign: "left",
      set font(f: string) {
        px = Number(/(\d+)px/.exec(f)![1]);
      },
      get font() {
        return `${px}px`;
      },
      measureText: (t: string) => ({ width: t.length * px * 0.55 }),
      fillRect() {},
      drawImage() {},
      beginPath() {},
      roundRect() {},
      fill() {},
      stroke() {},
      fillText(text: string, x: number, y: number) {
        texts.push({ text, x, y, align: ctx.textAlign, width: text.length * px * 0.55 });
      },
    };
    return { ctx: ctx as unknown as CanvasRenderingContext2D, texts };
  }

  it("puts every string on the card, inside the canvas", () => {
    const info = cardInfo({ ...result, title: "pro" } as RunResult, "free", T, "box.acbalaga.dev");
    const { ctx, texts } = fakeCtx();
    drawCard(ctx, {} as CanvasImageSource, info);
    const drawn = texts.map((t) => t.text);
    for (const s of [info.mode, info.place, info.title, info.score, info.date, info.host, ...info.stats.flat()]) expect(drawn).toContain(s);
    for (const t of texts) {
      const left = t.align === "right" ? t.x - t.width : t.x;
      expect(left, t.text).toBeGreaterThanOrEqual(0);
      expect(left + t.width, t.text).toBeLessThanOrEqual(CARD_W);
      expect(t.y, t.text).toBeLessThanOrEqual(CARD_H);
    }
  });
});
