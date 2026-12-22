import { describe, expect, it } from "vitest";
import { dailySeed } from "@balikbayan/core";
import { manilaDate, rateLimitKey } from "../src/util.ts";

describe("Daily Box date", () => {
  it("uses Manila time (UTC+8)", () => {
    expect(manilaDate(Date.parse("2026-12-05T15:59:00Z"))).toBe("2026-12-05");
    expect(manilaDate(Date.parse("2026-12-05T16:00:00Z"))).toBe("2026-12-06");
  });
  it("matches the pile Fred played as the Daily Box on 2026-12-06", () => {
    expect(dailySeed(manilaDate(Date.parse("2026-12-06T03:00:00Z")))).toBe(1330958780);
  });
});

describe("rate limit key", () => {
  it("keeps IPv4 addresses whole", () => {
    expect(rateLimitKey("203.0.113.7")).toBe("203.0.113.7");
    expect(rateLimitKey("::ffff:203.0.113.7")).toBe("::ffff:203.0.113.7");
    expect(rateLimitKey("local")).toBe("local");
  });
  it("counts every address in an IPv6 /64 as one", () => {
    const key = "2001:db8:1:2::/64";
    expect(rateLimitKey("2001:db8:1:2:3:4:5:6")).toBe(key);
    expect(rateLimitKey("2001:0DB8:0001:0002:ffff::1")).toBe(key);
    expect(rateLimitKey("2001:db8:1:2::")).toBe(key);
  });
  it("keeps different /64s apart, with :: in any position", () => {
    expect(rateLimitKey("2001:db8:1:3::1")).toBe("2001:db8:1:3::/64");
    expect(rateLimitKey("2001:db8::1")).toBe("2001:db8:0:0::/64");
    expect(rateLimitKey("2001:db8::2:0:0:0:1")).toBe("2001:db8:0:2::/64");
    expect(rateLimitKey("::1")).toBe("0:0:0:0::/64");
  });
});
