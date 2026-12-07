/**
 * Playtest panel, shown only with ?dev in the URL.
 * Saves run logs to localStorage (seed, moves, result; nothing personal) for export.
 */
import { generatePile } from "@balikbayan/core";
import type { ExportedLog } from "../game/session.ts";
import { h, kg, setText } from "./dom.ts";

const KEY = "bb.logs";
const KEEP = 20;

export function savedLogs(): ExportedLog[] {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as ExportedLog[]) : [];
  } catch {
    return [];
  }
}

export function saveLog(log: ExportedLog): void {
  const logs = [...savedLogs(), log].slice(-KEEP);
  try {
    localStorage.setItem(KEY, JSON.stringify(logs));
  } catch {
    /* storage full or blocked: playtest still works */
  }
}

function download(name: string, data: unknown): void {
  const blob = new Blob([JSON.stringify(data, null, 1)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = h("a", { attrs: { href: url, download: name } });
  document.body.append(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export interface DevHooks {
  startWithSeed(seed: number): void;
  togglePause(): boolean;
}

export class DevPanel {
  readonly root: HTMLElement;
  private readonly stats = h("pre", { class: "dev-stats", attrs: { id: "dev-stats" } });
  private readonly calls = h("span", { attrs: { id: "dev-calls" } });
  private frameMs = 16;
  private last = 0;

  constructor(hooks: DevHooks) {
    const seedInput = h("input", { attrs: { type: "number", min: "0", max: "4294967295", placeholder: "seed", "aria-label": "Seed" } });
    const pauseBtn = h("button", { class: "btn btn-small", text: "Pause" });
    pauseBtn.addEventListener("click", () => setText(pauseBtn, hooks.togglePause() ? "Resume" : "Pause"));
    const body = h(
      "div",
      { class: "dev-body" },
      h("div", { class: "dev-row" }, h("span", { text: "Draw calls " }), this.calls),
      this.stats,
      h("div", { class: "dev-row" }, seedInput, h("button", {
        class: "btn btn-small",
        text: "Start seed",
        on: {
          click: () => {
            const n = Number(seedInput.value);
            if (Number.isInteger(n) && n >= 0 && n <= 0xffffffff) hooks.startWithSeed(n);
          },
        },
      })),
      h("div", { class: "dev-row" }, pauseBtn, h("button", {
        class: "btn btn-small",
        text: "Download logs",
        on: { click: () => download(`balikbayan-logs-${Date.now()}.json`, savedLogs()) },
      })),
    );
    const toggle = h("button", { class: "dev-toggle", text: "dev", attrs: { "aria-expanded": "false" } });
    toggle.addEventListener("click", () => {
      const open = body.classList.toggle("open");
      toggle.setAttribute("aria-expanded", String(open));
    });
    this.root = h("aside", { class: "dev", attrs: { "aria-label": "Playtest tools" } }, toggle, body);
  }

  frame(now: number, drawCalls: number, quality = ""): void {
    if (this.last) this.frameMs = this.frameMs * 0.9 + (now - this.last) * 0.1;
    this.last = now;
    setText(this.calls, `${drawCalls} · ${this.frameMs.toFixed(1)} ms/frame${quality ? ` · ${quality}` : ""}`);
  }

  setPile(seed: number): void {
    const p = generatePile(seed);
    const n = p.queue.length + p.chats.length;
    setText(this.stats, `seed ${seed}\nitems ${n} · cells ${p.totalCells} · ${kg(p.totalGrams)} kg\nchats ${p.chats.map((c) => Math.round(c.atMs / 1000) + "s").join(", ")}`);
  }
}
