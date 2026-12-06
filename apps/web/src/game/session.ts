/**
 * A live run: the core Run engine plus a pausable clock and the move log.
 * No DOM here, so it is unit-tested with a fake clock.
 */
import {
  PACK_MS,
  Run,
  UNPACK_MS,
  type Chat,
  type LogEvent,
  type Pile,
  type Rot,
  type RunResult,
  type StepResult,
} from "@balikbayan/core";

export interface TickResult {
  /** Chats that landed since the last tick. */
  chats: Chat[];
  /** True on the tick the timer sealed the box. */
  sealed: boolean;
  /** True once the run is over (sealed under the limit, unpack done, or unpack timed out). */
  finished: boolean;
}

export interface ExportedLog {
  seed: number;
  events: LogEvent[];
  result: RunResult;
}

export class Session {
  readonly run: Run;
  readonly events: LogEvent[] = [];
  private readonly start: number;
  private pausedAt: number | null = null;
  private pausedTotal = 0;
  private sealT: number | null = null;
  private result: RunResult | null = null;
  /** How each placed item was turned, for drawing it (the grid keeps only its size). */
  private readonly poses = new Map<number, { rot: Rot; tip: boolean }>();

  constructor(
    readonly pile: Pile,
    private readonly now: () => number,
  ) {
    this.run = new Run(pile);
    this.start = now();
  }

  elapsed(): number {
    const t = (this.pausedAt ?? this.now()) - this.start - this.pausedTotal;
    return Math.max(0, Math.floor(t));
  }

  get paused(): boolean {
    return this.pausedAt !== null;
  }

  pause(): void {
    if (this.pausedAt === null) this.pausedAt = this.now();
  }

  resume(): void {
    if (this.pausedAt === null) return;
    this.pausedTotal += this.now() - this.pausedAt;
    this.pausedAt = null;
  }

  /** Packing time left in ms. */
  timeLeft(): number {
    return Math.max(0, PACK_MS - this.elapsed());
  }

  /** Unpack time left in ms, or null when not unpacking. */
  unpackLeft(): number | null {
    if (this.run.phase !== "unpacking" || this.sealT === null) return null;
    return Math.max(0, this.sealT + UNPACK_MS - this.elapsed());
  }

  get finished(): boolean {
    return this.result !== null;
  }

  tick(): TickResult {
    const out: TickResult = { chats: [], sealed: false, finished: this.finished };
    if (this.finished) return out;
    const t = this.elapsed();
    if (this.run.phase === "packing") {
      if (t >= PACK_MS) {
        this.record({ t: PACK_MS, op: "seal" }, PACK_MS);
        out.sealed = true;
      } else {
        out.chats = this.run.advance(t);
      }
    }
    if (this.run.phase === "unpacking" && t > this.sealT! + UNPACK_MS) this.finish();
    if (this.run.phase === "done" && this.sealT !== null) this.finish();
    out.finished = this.finished;
    return out;
  }

  place(id: number, x: number, z: number, rot: Rot, tip: boolean): StepResult {
    const t = this.packT();
    return this.record({ t, op: "place", id, x, z, rot, tip });
  }

  /** Leave a tray item behind for good (logged as the core "iwan" op). */
  leave(id: number): StepResult {
    return this.record({ t: this.packT(), op: "iwan", id });
  }

  seal(): StepResult {
    const t = this.packT();
    return this.record({ t, op: "seal" }, t);
  }

  remove(id: number): StepResult {
    return this.record({ t: this.elapsed(), op: "remove", id });
  }

  /** The rotation and tip an item was placed with, if it's been placed. */
  poseOf(iid: number): { rot: Rot; tip: boolean } | undefined {
    return this.poses.get(iid);
  }

  finish(): RunResult {
    if (!this.result) this.result = this.run.finish();
    return this.result;
  }

  exportLog(): ExportedLog {
    return { seed: this.pile.seed, events: [...this.events], result: this.finish() };
  }

  private packT(): number {
    return Math.min(this.elapsed(), PACK_MS);
  }

  private record(e: LogEvent, sealAt?: number): StepResult {
    if (this.finished) return { ok: false, reason: "run already finished" };
    const r = this.run.apply(e);
    if (r.ok) {
      this.events.push(e);
      if (e.op === "place") this.poses.set(e.id, { rot: e.rot, tip: e.tip });
      if (sealAt !== undefined) this.sealT = sealAt;
    }
    return r;
  }
}
