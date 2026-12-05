import { dailySeed } from "@balikbayan/core";

/** Today's date in Manila as YYYY-MM-DD. */
export function manilaDate(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

export function todaysDailySeed(now: Date = new Date()): number {
  return dailySeed(manilaDate(now));
}

/** Local Free Pack seed. Stage 3 replaces this with the server's signed token. */
export function randomSeed(): number {
  const a = new Uint32Array(1);
  crypto.getRandomValues(a);
  return a[0]!;
}
