/** D1 access. Parameterised statements only. Nothing personal is stored. */
import type { StoredResult } from "./submit.ts";

export async function claimToken(db: D1Database, jti: string, expiresAt: number): Promise<boolean> {
  const r = await db.prepare("INSERT INTO tokens (jti, expires_at) VALUES (?1, ?2) ON CONFLICT (jti) DO NOTHING").bind(jti, expiresAt).run();
  return r.meta.changes === 1;
}

export async function saveResult(db: D1Database, r: StoredResult): Promise<void> {
  const { result } = r;
  const stats = {
    location: result.location,
    filledCells: result.filledCells,
    fillPercent: result.fillPercent,
    grams: result.grams,
    itemsPacked: result.itemsPacked,
    requestsMet: result.requestsMet,
    requestsTotal: result.requestsTotal,
    overweightAtSeal: result.overweightAtSeal,
    overweight: result.overweight,
    sealMs: result.sealMs,
    secondsUsed: result.secondsUsed,
  };
  await db
    .prepare(
      "INSERT INTO results (id, mode, seed, log, stats, score, title, created_at, expires_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
    )
    .bind(r.id, r.mode, r.seed, JSON.stringify(r.events), JSON.stringify(stats), result.score, result.title, r.createdAt, r.expiresAt)
    .run();
}

/** Daily cleanup: used tokens past expiry, results past 180 days. */
export async function purgeExpired(db: D1Database, now: number): Promise<void> {
  await db.batch([
    db.prepare("DELETE FROM tokens WHERE expires_at < ?1").bind(now),
    db.prepare("DELETE FROM results WHERE expires_at < ?1").bind(now),
  ]);
}
