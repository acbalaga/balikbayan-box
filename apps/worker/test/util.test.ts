import { describe, expect, it } from "vitest";
import { dailySeed } from "@balikbayan/core";
import { manilaDate } from "../src/util.ts";

describe("Daily Box date", () => {
  it("uses Manila time (UTC+8)", () => {
    expect(manilaDate(Date.parse("2026-12-05T15:59:00Z"))).toBe("2026-12-05");
    expect(manilaDate(Date.parse("2026-12-05T16:00:00Z"))).toBe("2026-12-06");
  });
  it("matches the pile Fred played as the Daily Box on 2026-12-06", () => {
    expect(dailySeed(manilaDate(Date.parse("2026-12-06T03:00:00Z")))).toBe(1330958780);
  });
});
