import { describe, expect, it } from "vitest";
import { LIMIT_GRAMS, MAX_LOG_EVENTS, PACK_MS, UNPACK_MS, catalogById, generatePile, replay, Run, type LogEvent } from "../src/index.ts";
import { Rng } from "../src/prng.ts";
import { playBot } from "./bot.ts";

const seeds = (n: number, meta: number) => {
  const r = new Rng(meta);
  return Array.from({ length: n }, () => r.nextU32());
};

function expectReject(seed: number, events: LogEvent[], reason?: RegExp) {
  const out = replay(seed, events);
  expect(out.ok).toBe(false);
  if (!out.ok && reason) expect(out.reason).toMatch(reason);
}

describe("replay matches live play", () => {
  it("same seed and log always give the same result, and match the live run", () => {
    for (const seed of seeds(200, 31)) {
      const { events, result } = playBot(seed);
      const a = replay(seed, events);
      const b = replay(seed, JSON.parse(JSON.stringify(events)) as LogEvent[]);
      expect(a).toEqual({ ok: true, result });
      expect(b).toEqual(a);
    }
  }, 60_000);

  it("the bot packs a plausible box", () => {
    const { result } = playBot(12345);
    expect(result.overweight).toBe(false);
    expect(result.grams).toBeLessThanOrEqual(LIMIT_GRAMS);
    expect(result.fillPercent).toBeGreaterThan(50);
    expect(result.score).toBeGreaterThan(0);
  });
});

describe("chats", () => {
  it("the chat item lands at the front of the tray exactly at its time", () => {
    const pile = generatePile(777);
    const chat = pile.chats[0]!;
    const run = new Run(pile);
    run.advance(chat.atMs - 1);
    expect(run.tray().map((i) => i.iid)).not.toContain(chat.item.iid);
    expect(run.advance(chat.atMs)).toEqual([chat]);
    expect(run.tray()[0]).toEqual(chat.item);
    expect(run.activeRequests().map((r) => r.itemId)).toContain(chat.request.itemId);
  });

  it("placing a chat item before its chat lands is rejected", () => {
    const pile = generatePile(777);
    const chat = pile.chats[0]!;
    expectReject(777, [{ t: chat.atMs - 1, op: "place", id: chat.item.iid, x: 0, z: 0, rot: 0, tip: false }], /tray/);
  });

  it("a swap removes Nanay's request and adds the new one; adds just add", () => {
    for (const seed of seeds(300, 4)) {
      const { result, run } = playBot(seed);
      const fired = run.firedChats();
      const adds = fired.filter((c) => c.kind === "add").length;
      expect(result.requestsTotal).toBe(3 + adds);
      for (const c of fired.filter((c) => c.kind === "swap")) {
        const gone = run.pile.requests[c.replaces!]!.itemId;
        expect(run.activeRequests().map((r) => r.itemId)).not.toContain(gone);
      }
    }
  }, 30_000);

  it("chats due after the seal never fire", () => {
    const { run } = playBot(99, { sealAtMs: 20_000 });
    const firstChat = run.pile.chats[0]!.atMs;
    expect(run.firedChats().length).toBe(firstChat <= 20_000 ? 1 : 0);
  });
});

describe("overweight unpack", () => {
  it("an overweight box that is never unpacked scores 0 and is left in the warehouse", () => {
    const { result } = playBot(2024, { respectLimit: false, unpack: false });
    expect(result.overweightAtSeal).toBe(true);
    expect(result.overweight).toBe(true);
    expect(result.score).toBe(0);
    expect(result.title).toBe("naiwan");
  });

  it("unpacking under the limit within 20 s saves the run", () => {
    let saved = 0;
    let unpacked = 0;
    for (const seed of seeds(50, 8)) {
      const { events, result } = playBot(seed, { respectLimit: false });
      expect(replay(seed, events)).toEqual({ ok: true, result });
      if (!result.overweightAtSeal) continue;
      unpacked++;
      if (!result.overweight) {
        saved++;
        expect(result.grams).toBeLessThanOrEqual(LIMIT_GRAMS);
        expect(result.title).not.toBe("naiwan");
      }
    }
    expect(unpacked).toBeGreaterThan(10);
    expect(saved).toBeGreaterThan(0);
  });

  it("removals stop being accepted once the box is under the limit", () => {
    const seed = seeds(50, 8).find((s) => {
      const r = playBot(s, { respectLimit: false }).result;
      return r.overweightAtSeal && !r.overweight;
    })!;
    const { events, run } = playBot(seed, { respectLimit: false });
    const last = events.at(-1)!;
    const another = run.box.placedIds().find((id) => run.box.canRemove(id))!;
    expectReject(seed, [...events, { t: last.t + 1, op: "remove", id: another }], /finished/);
  });

  it("a removal after the 20 s window is rejected", () => {
    const seed = 2024;
    const { events } = playBot(seed, { respectLimit: false, unpack: false });
    const sealT = events.at(-1)!.t;
    const { run } = playBot(seed, { respectLimit: false, unpack: false });
    const loose = run.box.placedIds().find((id) => run.box.canRemove(id))!;
    expect(replay(seed, [...events, { t: sealT + UNPACK_MS, op: "remove", id: loose }]).ok).toBe(true);
    expectReject(seed, [...events, { t: sealT + UNPACK_MS + 1, op: "remove", id: loose }], /window/);
  });

  it("removing an item with something on top is rejected", () => {
    const seed = 2024;
    const { events, run } = playBot(seed, { respectLimit: false, unpack: false });
    const buried = run.box.placedIds().find((id) => !run.box.canRemove(id))!;
    expectReject(seed, [...events, { t: events.at(-1)!.t + 100, op: "remove", id: buried }], /resting/);
  });
});

describe("tampered logs are rejected", () => {
  const seed = 4242;
  const { events } = playBot(seed);
  const firstPlace = events.findIndex((e) => e.op === "place");
  const edit = (i: number, patch: Record<string, unknown>): LogEvent[] =>
    events.map((e, k) => (k === i ? ({ ...e, ...patch } as LogEvent) : e));

  it("the untouched log is accepted", () => {
    expect(replay(seed, events).ok).toBe(true);
  });

  it("position outside the box", () => {
    expectReject(seed, edit(firstPlace, { x: 7, z: 5 }), /outside/);
    expectReject(seed, edit(firstPlace, { x: -1 }));
    expectReject(seed, edit(firstPlace, { x: 1.5 }), /position/);
  });

  it("an item that is not in the tray", () => {
    const pile = generatePile(seed);
    expectReject(seed, edit(firstPlace, { id: pile.queue[10]!.iid }), /tray/);
    expectReject(seed, edit(firstPlace, { id: 99_999 }), /tray/);
  });

  it("the same item placed twice", () => {
    const e = events[firstPlace]!;
    expectReject(seed, [...events.slice(0, firstPlace + 1), { ...e, t: e.t + 1 }, ...events.slice(firstPlace + 1)], /tray/);
  });

  it("tipping an item that cannot tip", () => {
    const pile = generatePile(seed);
    const run = new Run(pile);
    const stiff = run.tray().find((i) => !catalogById(i.itemId).tip);
    if (stiff) {
      expectReject(seed, [{ t: 1000, op: "place", id: stiff.iid, x: 0, z: 0, rot: 0, tip: true }], /tipped/);
    } else {
      // pick another seed with a non-tippable item up front
      const s2 = seeds(200, 3).find((s) => new Run(generatePile(s)).tray().some((i) => !catalogById(i.itemId).tip))!;
      const it2 = new Run(generatePile(s2)).tray().find((i) => !catalogById(i.itemId).tip)!;
      expectReject(s2, [{ t: 1000, op: "place", id: it2.iid, x: 0, z: 0, rot: 0, tip: true }], /tipped/);
    }
  });

  it("bad rotation or tip values", () => {
    expectReject(seed, edit(firstPlace, { rot: 4 }), /rotation/);
    expectReject(seed, edit(firstPlace, { tip: 1 }), /tip/);
  });

  it("time going backwards", () => {
    expectReject(seed, edit(firstPlace + 1, { t: events[firstPlace]!.t - 1 }), /backwards/);
    expectReject(seed, edit(firstPlace, { t: -5 }), /time/);
    expectReject(seed, edit(firstPlace, { t: 10.5 }), /time/);
  });

  it("events after the 3:00 timer", () => {
    const sealAt = events.length - 1;
    expectReject(seed, edit(sealAt, { t: PACK_MS + 1 }), /timer/);
  });

  it("a run shorter than 20 seconds", () => {
    expectReject(seed, [{ t: 19_999, op: "seal" }], /short/);
    expect(replay(seed, [{ t: 20_000, op: "seal" }]).ok).toBe(true);
  });

  it("no seal", () => {
    expectReject(seed, events.slice(0, -1), /sealed/);
  });

  it("remove while packing, or remove when not overweight", () => {
    expectReject(seed, edit(firstPlace, { op: "remove" }), /packing/);
    expectReject(seed, [...events, { t: events.at(-1)!.t + 1, op: "remove", id: 0 }], /finished/);
  });

  it("unknown op, junk events, and overlong logs", () => {
    expectReject(seed, edit(firstPlace, { op: "teleport" }), /packing/);
    expectReject(seed, [null as unknown as LogEvent]);
    expectReject(seed, "nope" as unknown as LogEvent[]);
    const long = Array.from({ length: MAX_LOG_EVENTS + 1 }, (_, k) => ({ t: k, op: "iwan", id: k }) as LogEvent);
    expectReject(seed, long, /too long/);
  });

  it("an invalid seed", () => {
    expectReject(-1, events, /seed/);
  });
});
