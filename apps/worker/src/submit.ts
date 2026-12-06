/**
 * POST /api/result, minus the transport. Every dependency is passed in so the
 * whole pipeline runs in unit tests without Cloudflare.
 * Any failed check rejects the run. Cheap checks first; the single-use claim
 * comes last so a failed Turnstile check does not burn the player's token.
 */
import * as v from "valibot";
import { replay, type LogEvent, type RunResult } from "@balikbayan/core";
import { SubmitSchema } from "./schema.ts";
import { TOKEN_TTL_MS, verifyToken, type Mode } from "./token.ts";

export const RESULT_TTL_MS = 180 * 24 * 60 * 60_000;

export interface StoredResult {
  id: string;
  mode: Mode;
  seed: number;
  events: readonly LogEvent[];
  result: RunResult;
  createdAt: number;
  expiresAt: number;
}

export interface SubmitDeps {
  key: CryptoKey;
  now(): number;
  verifyTurnstile(response: string): Promise<boolean>;
  /** Records the token id. False if it was already used. */
  claimToken(jti: string, expiresAt: number): Promise<boolean>;
  saveResult(r: StoredResult): Promise<void>;
  newId(): string;
}

export type ErrorCode =
  | "bad_json"
  | "bad_request"
  | "bad_token"
  | "expired"
  | "too_fast"
  | "turnstile"
  | "bad_log"
  | "token_used";

export type SubmitOutcome =
  | { status: 200; body: { id: string; mode: Mode; result: RunResult } }
  | { status: 400 | 403 | 409; body: { error: ErrorCode } };

const err = (status: 400 | 403 | 409, error: ErrorCode): SubmitOutcome => ({ status, body: { error } });

export async function submit(deps: SubmitDeps, text: string): Promise<SubmitOutcome> {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return err(400, "bad_json");
  }
  const parsed = v.safeParse(SubmitSchema, raw);
  if (!parsed.success) return err(400, "bad_request");
  const { token, turnstile, events } = parsed.output;

  const now = deps.now();
  const tok = await verifyToken(deps.key, token, now);
  if (!tok.ok) return err(403, tok.reason);
  const p = tok.payload;

  // The run cannot have lasted longer than the time since the seed was issued.
  const lastT = events[events.length - 1]!.t;
  if (now - p.iat < lastT) return err(400, "too_fast");

  if (!(await deps.verifyTurnstile(turnstile))) return err(403, "turnstile");

  const out = replay(p.seed, events as LogEvent[]);
  if (!out.ok) return err(400, "bad_log");

  if (!(await deps.claimToken(p.jti, p.iat + TOKEN_TTL_MS))) return err(409, "token_used");

  const id = deps.newId();
  await deps.saveResult({
    id,
    mode: p.mode,
    seed: p.seed,
    events: events as LogEvent[],
    result: out.result,
    createdAt: now,
    expiresAt: now + RESULT_TTL_MS,
  });
  return { status: 200, body: { id, mode: p.mode, result: out.result } };
}
