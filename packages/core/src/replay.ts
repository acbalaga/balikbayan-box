/**
 * The run engine. The client drives it live; the Worker feeds it the
 * submitted log. Same code, same seed, same log: same result.
 * Any illegal event rejects the whole run.
 */

import { catalogById } from "./catalog.ts";
import { LIMIT_GRAMS, MIN_RUN_MS, PACK_MS, TRAY_SIZE, UNPACK_MS } from "./constants.ts";
import type { LocationId } from "./location.ts";
import { generatePile, type Chat, type Pile, type PileItem, type Request } from "./generator.ts";
import { Grid, orientedDims, type Rot } from "./grid.ts";
import { computeScore, fillPercent, pickTitle, type TitleKey } from "./score.ts";

export type LogEvent =
  | { readonly t: number; readonly op: "place"; readonly id: number; readonly x: number; readonly z: number; readonly rot: Rot; readonly tip: boolean }
  | { readonly t: number; readonly op: "iwan"; readonly id: number }
  | { readonly t: number; readonly op: "seal" }
  | { readonly t: number; readonly op: "remove"; readonly id: number };

/** Upper bound on log length; a real run has far fewer events. */
export const MAX_LOG_EVENTS = 512;

export type Phase = "packing" | "unpacking" | "done";

export type StepResult = { ok: true } | { ok: false; reason: string };

export interface ActiveRequest extends Request {
  readonly met: boolean;
}

export interface RunResult {
  readonly seed: number;
  /** From the seed, never from the client. */
  readonly location: LocationId;
  readonly filledCells: number;
  readonly fillPercent: number;
  readonly grams: number;
  readonly itemsPacked: number;
  readonly requestsMet: number;
  readonly requestsTotal: number;
  /** Over the limit when sealed (the unpack happened). */
  readonly overweightAtSeal: boolean;
  /** Still over the limit at the end. Scores 0. */
  readonly overweight: boolean;
  readonly sealMs: number;
  /** Tie-break: fewer is better. */
  readonly secondsUsed: number;
  readonly score: number;
  readonly title: TitleKey;
}

export type ReplayOutcome = { ok: true; result: RunResult } | { ok: false; reason: string; index: number };

const fail = (reason: string): StepResult => ({ ok: false, reason });
const isInt = (n: unknown): n is number => typeof n === "number" && Number.isInteger(n);

export class Run {
  readonly pile: Pile;
  private readonly grid = new Grid();
  private readonly queue: PileItem[];
  private readonly items = new Map<number, PileItem>();
  private readonly fired: Chat[] = [];
  private nextChat = 0;
  private lastT = 0;
  private sealT: number | null = null;
  private overweightAtSeal = false;
  private gramsInBox = 0;
  private _phase: Phase = "packing";

  constructor(pile: Pile) {
    this.pile = pile;
    this.queue = [...pile.queue];
    for (const i of pile.queue) this.items.set(i.iid, i);
    for (const c of pile.chats) this.items.set(c.item.iid, c.item);
  }

  get phase(): Phase {
    return this._phase;
  }

  get grams(): number {
    return this.gramsInBox;
  }

  get filledCells(): number {
    return this.grid.filledCells;
  }

  /** The items the player can act on now (up to 3). */
  tray(): PileItem[] {
    return this.queue.slice(0, TRAY_SIZE);
  }

  /** Items still waiting in the pile, tray included. */
  remaining(): number {
    return this.queue.length;
  }

  firedChats(): readonly Chat[] {
    return this.fired;
  }

  /** Read-only view of the box for rendering and bots. */
  get box(): Pick<Grid, "probe" | "canRemove" | "placementOf" | "placedIds" | "columnHeight" | "cellAt"> {
    return this.grid;
  }

  itemOf(iid: number): PileItem | undefined {
    return this.items.get(iid);
  }

  activeRequests(): ActiveRequest[] {
    const replaced = new Set(this.fired.filter((c) => c.replaces !== null).map((c) => c.replaces!));
    const list: Request[] = [
      ...this.pile.requests.filter((_, k) => !replaced.has(k)),
      ...this.fired.map((c) => c.request),
    ];
    const inBox = new Set(this.grid.placedIds().map((iid) => this.items.get(iid)!.itemId));
    return list.map((r) => ({ ...r, met: inBox.has(r.itemId) }));
  }

  /**
   * Fire every chat due at or before time t while packing. The client calls
   * this from its timer; apply() calls it before each event, so both agree.
   */
  advance(t: number): Chat[] {
    const out: Chat[] = [];
    if (this._phase !== "packing") return out;
    while (this.nextChat < this.pile.chats.length && this.pile.chats[this.nextChat]!.atMs <= t) {
      const chat = this.pile.chats[this.nextChat++]!;
      this.queue.unshift(chat.item);
      this.fired.push(chat);
      out.push(chat);
    }
    return out;
  }

  apply(e: LogEvent): StepResult {
    if (typeof e !== "object" || e === null) return fail("event is not an object");
    if (!isInt(e.t) || e.t < 0) return fail("bad time");
    if (e.t < this.lastT) return fail("time went backwards");
    if (this._phase === "done") return fail("run already finished");

    if (this._phase === "packing") {
      if (e.t > PACK_MS) return fail("after the timer ran out");
      this.advance(e.t);
      this.lastT = e.t;
      switch (e.op) {
        case "place":
          return this.place(e);
        case "iwan":
          return this.iwan(e.id);
        case "seal":
          return this.seal(e.t);
        default:
          return fail("only place, iwan and seal while packing");
      }
    }

    // unpacking
    if (e.op !== "remove") return fail("only remove while unpacking");
    if (e.t > this.sealT! + UNPACK_MS) return fail("after the unpack window");
    this.lastT = e.t;
    return this.remove(e.id);
  }

  private fromTray(id: unknown): PileItem | null {
    if (!isInt(id)) return null;
    const k = this.queue.findIndex((i) => i.iid === id);
    if (k < 0 || k >= TRAY_SIZE) return null;
    return this.queue.splice(k, 1)[0]!;
  }

  private place(e: Extract<LogEvent, { op: "place" }>): StepResult {
    if (!isInt(e.x) || !isInt(e.z)) return fail("bad position");
    if (!isInt(e.rot) || e.rot < 0 || e.rot > 3) return fail("bad rotation");
    if (typeof e.tip !== "boolean") return fail("bad tip");
    const k = this.queue.findIndex((i) => i.iid === e.id);
    if (k < 0 || k >= TRAY_SIZE) return fail("item not in the tray");
    const item = this.queue[k]!;
    const cat = catalogById(item.itemId);
    if (e.tip && !cat.tip) return fail("item cannot be tipped");
    const r = this.grid.place(item.iid, orientedDims(cat, e.rot, e.tip), e.x, e.z);
    if (!r.ok) return fail(r.reason);
    this.queue.splice(k, 1);
    this.gramsInBox += item.grams;
    return { ok: true };
  }

  private iwan(id: unknown): StepResult {
    return this.fromTray(id) ? { ok: true } : fail("item not in the tray");
  }

  private seal(t: number): StepResult {
    if (t < MIN_RUN_MS) return fail("run too short");
    this.sealT = t;
    this.overweightAtSeal = this.gramsInBox > LIMIT_GRAMS;
    this._phase = this.overweightAtSeal ? "unpacking" : "done";
    return { ok: true };
  }

  private remove(id: unknown): StepResult {
    if (!isInt(id)) return fail("bad item id");
    const item = this.items.get(id);
    if (!item || !this.grid.placementOf(id)) return fail("item not in the box");
    if (!this.grid.remove(id)) return fail("something is resting on that item");
    this.gramsInBox -= item.grams;
    if (this.gramsInBox <= LIMIT_GRAMS) this._phase = "done";
    return { ok: true };
  }

  /** Close the run. Requires a seal. An unfinished unpack counts as still overweight. */
  finish(): RunResult {
    if (this.sealT === null) throw new Error("run not sealed");
    this._phase = "done";
    const reqs = this.activeRequests();
    const input = {
      filledCells: this.grid.filledCells,
      grams: this.gramsInBox,
      requestsMet: reqs.filter((r) => r.met).length,
      requestsTotal: reqs.length,
      overweight: this.gramsInBox > LIMIT_GRAMS,
    };
    return {
      seed: this.pile.seed,
      location: this.pile.location,
      filledCells: input.filledCells,
      fillPercent: fillPercent(input.filledCells),
      grams: input.grams,
      itemsPacked: this.grid.placedIds().length,
      requestsMet: input.requestsMet,
      requestsTotal: input.requestsTotal,
      overweightAtSeal: this.overweightAtSeal,
      overweight: input.overweight,
      sealMs: this.sealT,
      secondsUsed: Math.ceil(this.sealT / 1000),
      score: computeScore(input),
      title: pickTitle(input),
    };
  }
}

/** Server-side check: regenerate the pile from the seed and replay the whole log. */
export function replay(seed: number, events: readonly LogEvent[]): ReplayOutcome {
  if (!Array.isArray(events)) return { ok: false, reason: "log is not a list", index: -1 };
  if (events.length > MAX_LOG_EVENTS) return { ok: false, reason: "log too long", index: -1 };
  let run: Run;
  try {
    run = new Run(generatePile(seed));
  } catch {
    return { ok: false, reason: "bad seed", index: -1 };
  }
  for (let i = 0; i < events.length; i++) {
    const r = run.apply(events[i]!);
    if (!r.ok) return { ok: false, reason: r.reason, index: i };
  }
  const sealed = events.some((e) => e.op === "seal");
  if (!sealed) return { ok: false, reason: "run not sealed", index: events.length };
  return { ok: true, result: run.finish() };
}
