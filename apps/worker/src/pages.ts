/**
 * Server-rendered pages: the result page behind a shared link, and its 404.
 * No script, no inline style. Every inserted value is a number or comes from a
 * fixed list, and still goes through esc() so a future change can't open a hole.
 */
import { LIMIT_GRAMS, locationById, manilaDate, TITLES } from "@balikbayan/core";
import type { ResultRow } from "./store.ts";

export function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

const kg = (g: number) => (g / 1000).toFixed(1);

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "Dec 8, 2026", the run's Manila date. */
export function prettyDate(ms: number): string {
  const [y, m, d] = manilaDate(ms).split("-").map(Number) as [number, number, number];
  return `${MONTHS[m - 1]} ${d}, ${y}`;
}

function shell(title: string, head: string, body: string): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="stylesheet" href="/page.css">
${head}
</head>
<body>
<main class="page">
${body}
</main>
<footer class="page-foot"><a href="/privacy.html">Privacy</a></footer>
</body>
</html>
`;
}

/** The Daily Box line shows only while that Daily Box is still today's. */
export function dailyLine(r: ResultRow, now: number): string | null {
  if (r.mode !== "daily" || manilaDate(r.createdAt) !== manilaDate(now)) return null;
  return `Same pile as today's challenge. Can you beat ${kg(r.stats.grams)} kg?`;
}

export function resultPage(r: ResultRow, origin: string, now: number): string {
  const title = TITLES[r.title];
  const city = locationById(r.stats.location).city;
  const s = r.stats;
  const mode = r.mode === "daily" ? "Daily Box" : "Free Pack";
  const date = prettyDate(r.createdAt);
  const summary = `${title}. Scored ${r.score} out of 1000 packing a balikbayan box in ${city}: ${kg(s.grams)} of ${kg(LIMIT_GRAMS)} kg, ${s.fillPercent}% full, ${s.requestsMet} of ${s.requestsTotal} requests met.`;
  const url = `${origin}/r/${r.id}`;
  const img = `${origin}/og/${r.id}.png`;
  const daily = dailyLine(r, now);
  const head = [
    `<meta name="description" content="${esc(summary)}">`,
    `<meta property="og:type" content="website">`,
    `<meta property="og:site_name" content="Balikbayan Box">`,
    `<meta property="og:title" content="${esc(`${title}: ${r.score}/1000`)}">`,
    `<meta property="og:description" content="${esc(summary)}">`,
    `<meta property="og:url" content="${esc(url)}">`,
    `<meta property="og:image" content="${esc(img)}">`,
    `<meta property="og:image:width" content="1200">`,
    `<meta property="og:image:height" content="630">`,
    `<meta property="og:image:alt" content="${esc(summary)}">`,
    `<meta name="twitter:card" content="summary_large_image">`,
    `<link rel="canonical" href="${esc(url)}">`,
  ].join("\n");
  const rows: [string, string][] = [
    ["Packed in", city],
    ["Weight", `${kg(s.grams)} kg / ${kg(LIMIT_GRAMS)} kg`],
    ["Fill", `${s.fillPercent}%`],
    ["Requests met", `${s.requestsMet} of ${s.requestsTotal}`],
    ["Items packed", String(s.itemsPacked)],
    ["Mode", mode],
    ["Date", date],
  ];
  const body = `<h1 class="page-brand">Balikbayan Box</h1>
<section class="card" aria-label="Result">
<p class="result-title">${esc(title)}</p>
<p class="result-score"><span class="score">${r.score}</span> / 1000</p>
<p class="sr-only">${esc(summary)}</p>
<dl class="result-stats">
${rows.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join("\n")}
</dl>
${daily ? `<p class="daily">${esc(daily)}</p>` : ""}
<a class="btn" href="/">Pack your own</a>
</section>`;
  return shell(`${title}: ${r.score}/1000 · Balikbayan Box`, head, body);
}

export function notFoundPage(): string {
  return shell(
    "Not found · Balikbayan Box",
    `<meta name="robots" content="noindex">`,
    `<h1 class="page-brand">Balikbayan Box</h1>
<section class="card">
<p class="result-title">Wala na po.</p>
<p>This box isn't here. Results are kept for 180 days, and links can be mistyped.</p>
<a class="btn" href="/">Pack your own</a>
</section>`,
  );
}
