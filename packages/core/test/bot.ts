/** A simple greedy player used to produce valid logs for replay tests. */
import { catalogById } from "../src/catalog.ts";
import { BOX_D, BOX_W, LIMIT_GRAMS, MIN_RUN_MS, PACK_MS, UNPACK_MS } from "../src/constants.ts";
import { generatePile } from "../src/generator.ts";
import { orientedDims, type Rot } from "../src/grid.ts";
import { Run, type LogEvent, type RunResult } from "../src/replay.ts";

export interface BotOptions {
  /** Time between actions. */
  stepMs?: number;
  /** Skip items that would push the box over the limit. */
  respectLimit?: boolean;
  /** Seal at this time at the latest. */
  sealAtMs?: number;
  /** During an unpack, remove items until under the limit. */
  unpack?: boolean;
}

export function playBot(seed: number, opts: BotOptions = {}): { events: LogEvent[]; result: RunResult; run: Run } {
  const { stepMs = 2000, respectLimit = true, sealAtMs = PACK_MS, unpack = true } = opts;
  const run = new Run(generatePile(seed));
  const events: LogEvent[] = [];
  const push = (e: LogEvent) => {
    const r = run.apply(e);
    if (!r.ok) throw new Error(`bot made an illegal move: ${r.reason} ${JSON.stringify(e)}`);
    events.push(e);
  };

  let t = 0;
  for (;;) {
    t += stepMs;
    if (t >= sealAtMs || run.remaining() === 0) break;
    run.advance(t);
    let best: { e: LogEvent; y: number; vol: number } | null = null;
    for (const item of run.tray()) {
      if (respectLimit && run.grams + item.grams > LIMIT_GRAMS) continue;
      const cat = catalogById(item.itemId);
      for (const rot of [0, 1] as Rot[]) {
        for (const tip of cat.tip ? [false, true] : [false]) {
          const dims = orientedDims(cat, rot, tip);
          for (let x = 0; x + dims.w <= BOX_W; x++) {
            for (let z = 0; z + dims.d <= BOX_D; z++) {
              const p = run.box.probe(dims, x, z);
              if (!p.ok) continue;
              const vol = dims.w * dims.d * dims.h;
              if (!best || p.y < best.y || (p.y === best.y && vol > best.vol)) {
                best = { e: { t, op: "place", id: item.iid, x, z, rot, tip }, y: p.y, vol };
              }
            }
          }
        }
      }
    }
    push(best ? best.e : { t, op: "iwan", id: run.tray()[0]!.iid });
  }

  const sealT = Math.min(Math.max(t, MIN_RUN_MS), sealAtMs);
  push({ t: sealT, op: "seal" });

  if (unpack) {
    let u = sealT;
    while (run.phase === "unpacking" && u + 500 <= sealT + UNPACK_MS) {
      u += 500;
      const removable = run.box
        .placedIds()
        .filter((id) => run.box.canRemove(id))
        .sort((a, b) => run.itemOf(b)!.grams - run.itemOf(a)!.grams || a - b);
      push({ t: u, op: "remove", id: removable[0]! });
    }
  }

  return { events, result: run.finish(), run };
}
