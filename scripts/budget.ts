/**
 * Performance budget from the spec, run against the built client.
 *   First load, all assets: under 1.5 MB (raw bytes, stricter than transfer size)
 *   JavaScript, gzipped:     under 250 KB
 * Usage: tsx scripts/budget.ts [distDir]
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { gzipSync } from "node:zlib";

const dist = process.argv[2] ?? "apps/web/dist";
const TOTAL_LIMIT = 1.5 * 1024 * 1024;
const JS_GZ_LIMIT = 250 * 1024;

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

const files = walk(dist).filter((f) => !/(^|\/)_headers$/.test(f));
let total = 0;
let jsGz = 0;
for (const f of files) {
  const buf = readFileSync(f);
  total += buf.length;
  if (f.endsWith(".js")) jsGz += gzipSync(buf, { level: 9 }).length;
}

const kb = (n: number) => `${(n / 1024).toFixed(1)} KB`;
console.log(`files: ${files.map((f) => relative(dist, f)).join(", ")}`);
console.log(`total: ${kb(total)} (limit ${kb(TOTAL_LIMIT)})`);
console.log(`js gzipped: ${kb(jsGz)} (limit ${kb(JS_GZ_LIMIT)})`);

const fails: string[] = [];
if (total >= TOTAL_LIMIT) fails.push("first load over 1.5 MB");
if (jsGz >= JS_GZ_LIMIT) fails.push("JavaScript over 250 KB gzipped");
if (files.some((f) => f.endsWith(".map"))) fails.push("source maps in the deploy");
if (fails.length) {
  console.error(`BUDGET FAILED: ${fails.join("; ")}`);
  process.exit(1);
}
console.log("budget ok");
