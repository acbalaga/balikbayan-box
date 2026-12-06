import { describe, expect, it } from "vitest";
import { readCapped } from "../src/body.ts";

const req = (body: BodyInit, headers: Record<string, string> = {}) => new Request("http://x/", { method: "POST", body, headers });

describe("readCapped", () => {
  it("reads a small body", async () => {
    expect(await readCapped(req("hello"), 16)).toBe("hello");
  });
  it("refuses a body over the cap even without Content-Length", async () => {
    const stream = new ReadableStream({
      start(c) {
        c.enqueue(new Uint8Array(10));
        c.enqueue(new Uint8Array(10));
        c.close();
      },
    });
    expect(await readCapped(new Request("http://x/", { method: "POST", body: stream, duplex: "half" } as RequestInit), 16)).toBeNull();
  });
  it("refuses a declared length over the cap", async () => {
    expect(await readCapped(req("hi", { "Content-Length": "99999" }), 16)).toBeNull();
  });
  it("refuses invalid UTF-8", async () => {
    expect(await readCapped(req(new Uint8Array([0xff, 0xfe])), 16)).toBeNull();
  });
});
