import { describe, expect, it } from "vitest";
import worker, { pageTtl, type Env } from "../src/index.ts";
import { dailyLine, esc, prettyDate } from "../src/pages.ts";
import type { ResultRow } from "../src/store.ts";

const T = Date.UTC(2026, 11, 8, 4, 0, 0); // Dec 8, 12:00 noon in Manila

function row(over: Partial<ResultRow> = {}): ResultRow {
  return {
    id: "AbCdEf1234",
    mode: "free",
    score: 889,
    title: "pwede",
    createdAt: T,
    stats: { location: "tokyo", fillPercent: 92, grams: 38_600, itemsPacked: 43, requestsMet: 3, requestsTotal: 4, overweight: false, sealMs: 96_000 },
    ...over,
  };
}

/** D1 stand-in for the result lookup; counts queries. */
function env(rows: Record<string, ReturnType<typeof row>>) {
  let queries = 0;
  const db = {
    prepare(sql: string) {
      return {
        bind(id: string, now: number) {
          return {
            async first() {
              queries++;
              expect(sql).toMatch(/WHERE id = \?1 AND expires_at > \?2/);
              const r = rows[id];
              if (!r || now > r.createdAt + 180 * 86_400_000) return null;
              return { id: r.id, mode: r.mode, stats: JSON.stringify(r.stats), score: r.score, title: r.title, created_at: r.createdAt };
            },
          };
        },
      };
    },
  };
  const e = { DB: db as unknown as D1Database } as Env;
  return { e, queries: () => queries };
}

const get = (e: Env, path: string, method = "GET") =>
  worker.fetch(new Request(`https://box.acbalaga.dev${path}`, { method }) as Request<unknown, IncomingRequestCfProperties>, e, undefined as unknown as ExecutionContext);

describe("result page", () => {
  it("shows the stored numbers and points link previews at the card", async () => {
    const { e } = env({ AbCdEf1234: row() });
    const r = await get(e, "/r/AbCdEf1234");
    expect(r.status).toBe(200);
    expect(r.headers.get("Content-Type")).toMatch(/text\/html/);
    expect(r.headers.get("Cache-Control")).toBe("public, max-age=86400");
    expect(r.headers.get("Content-Security-Policy")).toContain("script-src 'none'");
    expect(r.headers.get("Strict-Transport-Security")).toContain("max-age=63072000");
    const page = await r.text();
    expect(page).toContain('<meta property="og:image" content="https://box.acbalaga.dev/og/AbCdEf1234.png">');
    expect(page).toContain('<meta name="twitter:card" content="summary_large_image">');
    expect(page).toContain("Pwede na, Tita-approved");
    expect(page).toContain("889");
    expect(page).toContain("Tokyo");
    expect(page).toContain("38.6 kg / 40.0 kg");
    expect(page).toContain('href="/"');
    expect(page).not.toMatch(/<script|\sstyle=|\son[a-z]+=/i);
  });

  it("never queries the database for an id that isn't 10 letters and digits", async () => {
    const { e, queries } = env({});
    for (const bad of ["short", "AbCdEf12345", "AbCdEf123%", "' OR 1=1 --", "AbCdEf123/", "a".repeat(5000)]) {
      const r = await get(e, `/r/${encodeURIComponent(bad)}`);
      expect(r.status, bad).toBe(404);
      expect(await r.text()).toContain("Pack your own");
    }
    expect(queries()).toBe(0);
  });

  it("answers 404 for an unknown or expired id, uncached", async () => {
    const { e, queries } = env({});
    const r = await get(e, "/r/Zzzzzzzzz9");
    expect(r.status).toBe(404);
    expect(r.headers.get("Cache-Control")).toBe("no-store");
    expect(queries()).toBe(1);
  });

  it("refuses methods other than GET and HEAD", async () => {
    const { e } = env({ AbCdEf1234: row() });
    expect((await get(e, "/r/AbCdEf1234", "POST")).status).toBe(405);
    expect((await get(e, "/r/AbCdEf1234", "HEAD")).status).toBe(200);
  });
});

describe("daily line and cache lifetime", () => {
  it("dares friends only on the day of that Daily Box", () => {
    const d = row({ mode: "daily" });
    expect(dailyLine(d, T + 3_600_000)).toBe("Same pile as today's challenge. Can you beat 38.6 kg?");
    expect(dailyLine(d, T + 13 * 3_600_000)).toBeNull(); // past Manila midnight
    expect(dailyLine(row(), T)).toBeNull();
  });

  it("caches a fresh Daily Box page only until Manila midnight", () => {
    expect(pageTtl("daily", T, T)).toBe(12 * 3600);
    expect(pageTtl("daily", T, T + 13 * 3_600_000)).toBe(86_400);
    expect(pageTtl("free", T, T)).toBe(86_400);
  });

  it("prints the run's Manila date", () => {
    expect(prettyDate(Date.UTC(2026, 11, 7, 17, 0))).toBe("Dec 8, 2026");
  });

  it("escapes HTML", () => {
    expect(esc(`<a href="x">'&'</a>`)).toBe("&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;");
  });
});
