/**
 * Talks to the Worker twice per run: a signed seed before Nanay's note, and the
 * placement log after the weigh-in. The client never sends a score or a seed.
 */
import type { LogEvent, RunResult } from "@balikbayan/core";

export type Mode = "daily" | "free";

export interface Ticket {
  token: string;
  seed: number;
  mode: Mode;
  expiresAt: number;
  sitekey: string;
}

export type SubmitResult =
  | { ok: true; id: string; result: RunResult }
  | { ok: false; error: string };

/** Cloudflare's published always-pass test site key (local dev and CI). */
const TEST_SITEKEY = "1x00000000000000000000AA";
const TEST_RESPONSE = "XXXX.DUMMY.TOKEN.XXXX";
const TURNSTILE_SRC = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";

export async function fetchTicket(mode: Mode): Promise<Ticket> {
  const r = await fetch(`/api/seed?mode=${mode}`, { cache: "no-store" });
  if (!r.ok) throw new Error(`seed ${r.status}`);
  const t = (await r.json()) as Ticket;
  if (!Number.isInteger(t.seed) || typeof t.token !== "string") throw new Error("bad seed response");
  return t;
}

export async function submitRun(ticket: Ticket, events: readonly LogEvent[]): Promise<SubmitResult> {
  let turnstile: string;
  try {
    turnstile = await turnstileResponse(ticket.sitekey);
  } catch {
    return { ok: false, error: "turnstile" };
  }
  try {
    const r = await fetch("/api/result", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token: ticket.token, turnstile, events }),
    });
    const body = (await r.json()) as { id?: string; result?: RunResult; error?: string };
    if (r.ok && body.id && body.result) return { ok: true, id: body.id, result: body.result };
    return { ok: false, error: body.error ?? `http_${r.status}` };
  } catch {
    return { ok: false, error: "network" };
  }
}

// ---- Turnstile, loaded only at submit time.

interface TurnstileApi {
  render(el: HTMLElement, opts: Record<string, unknown>): string;
  remove(id: string): void;
}
declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

let loading: Promise<TurnstileApi> | null = null;

function loadTurnstile(): Promise<TurnstileApi> {
  if (window.turnstile) return Promise.resolve(window.turnstile);
  loading ??= new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = TURNSTILE_SRC;
    s.async = true;
    s.onload = () => (window.turnstile ? resolve(window.turnstile) : reject(new Error("turnstile missing")));
    s.onerror = () => {
      loading = null;
      reject(new Error("turnstile load failed"));
    };
    document.head.append(s);
  });
  return loading;
}

async function turnstileResponse(sitekey: string): Promise<string> {
  // The test key always passes at Cloudflare too; skip the network for it.
  if (sitekey === TEST_SITEKEY) return TEST_RESPONSE;
  if (!sitekey) throw new Error("no sitekey");
  const api = await loadTurnstile();
  const host = document.createElement("div");
  host.className = "turnstile-host";
  document.body.append(host);
  try {
    return await new Promise<string>((resolve, reject) => {
      const timer = window.setTimeout(() => reject(new Error("turnstile timeout")), 30_000);
      const done = (fn: () => void) => {
        window.clearTimeout(timer);
        fn();
      };
      const id = api.render(host, {
        sitekey,
        action: "submit",
        callback: (tok: string) => done(() => resolve(tok)),
        "error-callback": () => done(() => reject(new Error("turnstile error"))),
        "expired-callback": () => done(() => reject(new Error("turnstile expired"))),
      });
      void id;
    });
  } finally {
    host.remove();
  }
}
