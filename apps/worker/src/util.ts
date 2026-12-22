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

/**
 * What the submit limiter counts by. An IPv4 address is used whole. An IPv6
 * address is cut to its /64, the block one connection normally gets: counting
 * whole addresses would let one player rotate through 2^64 of them.
 */
export function rateLimitKey(ip: string): string {
  if (!ip.includes(":") || ip.includes(".")) return ip;
  const [head = "", tail] = ip.toLowerCase().split("::");
  const groups = head === "" ? [] : head.split(":");
  if (tail !== undefined) {
    const rest = tail === "" ? [] : tail.split(":");
    while (groups.length + rest.length < 8) groups.push("0");
    groups.push(...rest);
  }
  return `${groups.slice(0, 4).map((g) => g.replace(/^0+(?=.)/, "")).join(":")}::/64`;
}

export { manilaDate } from "@balikbayan/core";
