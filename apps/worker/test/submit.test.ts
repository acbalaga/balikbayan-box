import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { MAX_LOG_EVENTS, type LogEvent, type RunResult } from "@balikbayan/core";
import { newResultId } from "../src/util.ts";
import { submit, type StoredResult, type SubmitDeps } from "../src/submit.ts";
import { importKey, newJti, signToken, type Mode } from "../src/token.ts";

interface Logged {
  seed: number;
  events: LogEvent[];
  result: RunResult;
}
const fixtures = JSON.parse(
  readFileSync(join(import.meta.dirname, "../../../packages/core/test/fixtures/fred-playtest-2026-12-06.json"), "utf8"),
) as Logged[];
const run = fixtures[1]!;

const KEY = "test-key-0123456789-0123456789-0123456789";
const T0 = 1_800_000_000_000;

function world(opts: { turnstile?: boolean } = {}) {
  const used = new Set<string>();
  const saved: StoredResult[] = [];
  let clock = T0 + 200_000;
  let turnstile = opts.turnstile ?? true;
  const deps = async (): Promise<SubmitDeps> => ({
    key: await importKey(KEY),
    now: () => clock,
    verifyTurnstile: async () => turnstile,
    claimToken: async (jti) => (used.has(jti) ? false : (used.add(jti), true)),
    saveResult: async (r) => void saved.push(r),
    newId: newResultId,
  });
  return {
    used,
    saved,
    setClock: (t: number) => (clock = t),
    setTurnstile: (ok: boolean) => (turnstile = ok),
    token: async (seed: number, mode: Mode = "free", iat = T0) => signToken(await importKey(KEY), { v: 1, jti: newJti(), seed, mode, iat }),
    send: async (body: unknown) => submit(await deps(), typeof body === "string" ? body : JSON.stringify(body)),
  };
}

describe("POST /api/result pipeline", () => {
  it("accepts each of Fred's playtest runs and scores it exactly like replay()", async () => {
    for (const f of fixtures) {
      const w = world();
      const out = await w.send({ token: await w.token(f.seed, "daily"), turnstile: "ok", events: f.events });
      expect(out.status).toBe(200);
      if (out.status !== 200) continue;
      expect(out.body.result).toEqual(f.result);
      expect(out.body.id).toMatch(/^[A-Za-z0-9]{10}$/);
      expect(w.saved).toHaveLength(1);
      expect(w.saved[0]).toMatchObject({ id: out.body.id, mode: "daily", seed: f.seed, result: f.result });
    }
  });

  it("scores the seed in the token, not anything the client says", async () => {
    const w = world();
    // Same log against another seed's pile: either illegal or a different run.
    const out = await w.send({ token: await w.token(run.seed + 1), turnstile: "ok", events: run.events });
    if (out.status === 200) expect(out.body.result.seed).toBe(run.seed + 1);
    else expect(out.body).toEqual({ error: "bad_log" });
  });

  it("rejects a reused token", async () => {
    const w = world();
    const token = await w.token(run.seed);
    expect((await w.send({ token, turnstile: "ok", events: run.events })).status).toBe(200);
    expect(await w.send({ token, turnstile: "ok", events: run.events })).toEqual({ status: 409, body: { error: "token_used" } });
  });

  it("rejects a forged token", async () => {
    const w = world();
    const forged = await signToken(await importKey(KEY + "-attacker"), { v: 1, jti: newJti(), seed: run.seed, mode: "free", iat: T0 });
    expect(await w.send({ token: forged, turnstile: "ok", events: run.events })).toEqual({ status: 403, body: { error: "bad_token" } });
  });

  it("rejects an expired token", async () => {
    const w = world();
    w.setClock(T0 + 16 * 60_000);
    expect(await w.send({ token: await w.token(run.seed), turnstile: "ok", events: run.events })).toEqual({ status: 403, body: { error: "expired" } });
  });

  it("rejects a run submitted faster than it could have been played", async () => {
    const w = world();
    w.setClock(T0 + 60_000); // the log runs to 3:00
    expect(await w.send({ token: await w.token(run.seed), turnstile: "ok", events: run.events })).toEqual({ status: 400, body: { error: "too_fast" } });
  });

  it("rejects tampered logs without burning the token", async () => {
    const w = world();
    const token = await w.token(run.seed);
    const place = run.events.findIndex((e) => e.op === "place");
    const tampered: LogEvent[][] = [
      run.events.map((e, i) => (i === place ? { ...e, x: 7, z: 5 } : e)) as LogEvent[], // illegal or moved
      run.events.filter((e) => e.op !== "seal"), // never sealed
      [{ t: 1000, op: "seal" }], // sealed too early
      run.events.map((e, i) => (i === 3 ? { ...e, t: 0 } : e)) as LogEvent[], // time goes backwards
    ];
    for (const events of tampered) {
      const out = await w.send({ token, turnstile: "ok", events });
      expect(out.status).toBe(400);
    }
    expect(w.used.size).toBe(0);
    expect((await w.send({ token, turnstile: "ok", events: run.events })).status).toBe(200);
  });

  it("rejects a failed Turnstile check without burning the token", async () => {
    const w = world({ turnstile: false });
    const token = await w.token(run.seed);
    expect(await w.send({ token, turnstile: "bad", events: run.events })).toEqual({ status: 403, body: { error: "turnstile" } });
    w.setTurnstile(true);
    expect((await w.send({ token, turnstile: "ok", events: run.events })).status).toBe(200);
  });

  it("rejects malformed bodies", async () => {
    const w = world();
    const token = await w.token(run.seed);
    const good = { token, turnstile: "ok", events: run.events };
    const bad: unknown[] = [
      "not json",
      "null",
      [],
      { ...good, seed: 1 },
      { ...good, score: 1000 },
      { token, events: run.events },
      { ...good, events: [] },
      { ...good, events: [{ ...run.events[0], extra: true }] },
      { ...good, events: [{ t: "1", op: "seal" }] },
      { ...good, events: [{ t: 1.5, op: "seal" }] },
      { ...good, events: [{ t: 100, op: "teleport" }] },
      { ...good, events: Array.from({ length: MAX_LOG_EVENTS + 1 }, () => ({ t: 1, op: "seal" })) },
      { ...good, turnstile: "" },
      { ...good, token: "x" },
    ];
    for (const b of bad) {
      const out = await w.send(b);
      expect(out.status, JSON.stringify(b).slice(0, 80)).toBe(400);
    }
  });
});

describe("result ids", () => {
  it("are 10 characters from [A-Za-z0-9] and don't repeat", () => {
    const ids = new Set(Array.from({ length: 2000 }, newResultId));
    expect(ids.size).toBe(2000);
    for (const id of ids) expect(id).toMatch(/^[A-Za-z0-9]{10}$/);
  });
});
