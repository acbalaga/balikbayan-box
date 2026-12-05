import { describe, expect, it } from "vitest";
import { LIMIT_GRAMS, catalogById, PACK_MS, UNPACK_MS, generatePile, replay } from "@balikbayan/core";
import { Session } from "../src/game/session.ts";

class FakeClock {
  now = 1000; // arbitrary origin
  read = () => this.now;
  advance(ms: number) {
    this.now += ms;
  }
}

function setup(seed = 321) {
  const clock = new FakeClock();
  const s = new Session(generatePile(seed), clock.read);
  return { s, clock };
}

describe("Session timer", () => {
  it("counts whole ms from start and stops while paused", () => {
    const { s, clock } = setup();
    expect(s.elapsed()).toBe(0);
    clock.advance(1500.7);
    expect(s.elapsed()).toBe(1500);
    s.pause();
    clock.advance(10_000);
    expect(s.elapsed()).toBe(1500);
    s.resume();
    clock.advance(500);
    expect(s.elapsed()).toBe(2000);
  });

  it("reports chats as they land", () => {
    const { s, clock } = setup();
    const first = s.pile.chats[0]!;
    clock.advance(first.atMs - 1);
    expect(s.tick().chats).toEqual([]);
    clock.advance(1);
    expect(s.tick().chats).toEqual([first]);
    expect(s.run.tray()[0]).toEqual(first.item);
  });
});

describe("Session log", () => {
  it("records only accepted moves, timestamped, and replays to the same result", () => {
    const { s, clock } = setup();
    clock.advance(3000);
    const item = s.run.tray()[0]!;
    expect(s.place(item.iid, 99, 0, 0, false).ok).toBe(false); // illegal, not logged
    expect(s.place(item.iid, 0, 0, 0, false).ok).toBe(true);
    clock.advance(2000);
    expect(s.leave(s.run.tray()[0]!.iid).ok).toBe(true);
    clock.advance(20_000);
    expect(s.seal().ok).toBe(true);
    expect(s.events.map((e) => [e.op, e.t])).toEqual([
      ["place", 3000],
      ["iwan", 5000],
      ["seal", 25_000],
    ]);
    const result = s.finish();
    expect(replay(s.pile.seed, s.events)).toEqual({ ok: true, result });
    expect(s.exportLog()).toEqual({ seed: s.pile.seed, events: s.events, result });
  });

  it("seals itself when the 3:00 timer runs out, stamped at exactly 3:00", () => {
    const { s, clock } = setup();
    clock.advance(PACK_MS + 4000);
    const t = s.tick();
    expect(t.sealed).toBe(true);
    expect(s.events.at(-1)).toEqual({ t: PACK_MS, op: "seal" });
    expect(replay(s.pile.seed, s.events).ok).toBe(true);
  });

  it("ends the unpack after 20 s even if still overweight", () => {
    const { s, clock } = setup(2024);
    // pack anything that fits, ignoring the limit, to force an overweight seal
    for (let i = 0; i < 200 && s.run.remaining() > 0 && s.run.grams <= LIMIT_GRAMS + 5000; i++) {
      clock.advance(500);
      const placed = s.run.tray().some((it) => {
        const dims = catalogById(it.itemId);
        let best: { x: number; z: number; y: number } | null = null;
        for (let x = 0; x + dims.w <= 8; x++)
          for (let z = 0; z + dims.d <= 6; z++) {
            const p = s.run.box.probe(dims, x, z);
            if (p.ok && (!best || p.y < best.y)) best = { x, z, y: p.y };
          }
        return best !== null && s.place(it.iid, best.x, best.z, 0, false).ok;
      });
      if (!placed) s.leave(s.run.tray()[0]!.iid);
    }
    clock.advance(1000);
    expect(s.seal().ok).toBe(true);
    expect(s.run.phase).toBe("unpacking");
    clock.advance(UNPACK_MS + 1);
    expect(s.tick().finished).toBe(true);
    const out = replay(s.pile.seed, s.events);
    expect(out.ok && out.result.title).toBe("naiwan");
  });

  it("times every event from the session clock, not the caller", () => {
    const { s, clock } = setup();
    clock.advance(21_000);
    s.seal();
    expect(s.events).toEqual([{ t: 21_000, op: "seal" }]);
  });
});
