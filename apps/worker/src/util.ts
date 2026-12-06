import { randomBytes } from "./token.ts";

export const MAX_BODY_BYTES = 16 * 1024;
const ID_CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";

/** 10 random characters from [A-Za-z0-9], without modulo bias. */
export function newResultId(): string {
  let out = "";
  while (out.length < 10) {
    for (const b of randomBytes(16)) {
      if (b < 248 && out.length < 10) out += ID_CHARS[b % 62];
    }
  }
  return out;
}

export function manilaDate(now: number): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}
