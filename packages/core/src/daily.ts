/**
 * Daily Box seed from a calendar date string ("YYYY-MM-DD").
 * Public and deterministic: everyone gets the same pile that day.
 * Which date counts as "today" (Manila time) is the Worker's job.
 */

import { mix32 } from "./prng.ts";

const DATE_RE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

export function dailySeed(date: string): number {
  if (!DATE_RE.test(date)) throw new RangeError(`expected YYYY-MM-DD, got ${date}`);
  // FNV-1a over the ASCII bytes, then one splitmix32 round.
  let h = 0x811c9dc5;
  for (let i = 0; i < date.length; i++) {
    h ^= date.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return mix32(h);
}

/** Today's date in Manila ("YYYY-MM-DD"): the Daily Box changes at Manila midnight. */
export function manilaDate(now: number): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}
