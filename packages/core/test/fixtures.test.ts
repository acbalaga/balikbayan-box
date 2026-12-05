/**
 * Real-play fixtures. Drop a dev-panel export (one log or an array of logs) into
 * test/fixtures/*.json. Every log must keep replaying to the exact stored result,
 * so a rule change that would alter past scores fails here first.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { replay, type LogEvent, type RunResult } from "../src/index.ts";

interface Logged {
  seed: number;
  events: LogEvent[];
  result: RunResult;
}

const dir = join(import.meta.dirname, "fixtures");
const files = readdirSync(dir).filter((f) => f.endsWith(".json"));

describe("recorded runs replay to their stored results", () => {
  it("has at least one fixture", () => {
    expect(files.length).toBeGreaterThan(0);
  });
  for (const f of files) {
    const raw = JSON.parse(readFileSync(join(dir, f), "utf8")) as Logged | Logged[];
    const logs = Array.isArray(raw) ? raw : [raw];
    logs.forEach((log, k) => {
      it(`${f} #${k} (seed ${log.seed})`, () => {
        expect(replay(log.seed, log.events)).toEqual({ ok: true, result: log.result });
      });
    });
  }
});
