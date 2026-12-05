/**
 * Pile statistics across many seeds, for tuning the catalog and bands.
 * Usage: npm run sim [-- <count> <metaSeed>]
 */
import { catalogById } from "../src/catalog.ts";
import { generatePile } from "../src/generator.ts";
import { Rng } from "../src/prng.ts";

const count = Number(process.argv[2] ?? 10_000);
const meta = new Rng(Number(process.argv[3] ?? 1));

function pct(sorted: number[], p: number): number {
  return sorted[Math.min(sorted.length - 1, Math.floor((sorted.length * p) / 100))]!;
}

const itemCounts: number[] = [];
const cells: number[] = [];
const grams: number[] = [];
const tiers = { staple: 0, comfort: 0, awkward: 0, wildcard: 0 };
const chatCounts = [0, 0, 0, 0, 0];
let failures = 0;
const t0 = performance.now();

for (let k = 0; k < count; k++) {
  const seed = meta.nextU32();
  try {
    const p = generatePile(seed);
    const all = [...p.queue, ...p.chats.map((c) => c.item)];
    itemCounts.push(all.length);
    cells.push(p.totalCells);
    grams.push(p.totalGrams);
    chatCounts[p.chats.length]!++;
    for (const i of all) tiers[catalogById(i.itemId).tier]++;
  } catch {
    failures++;
  }
}

const ms = performance.now() - t0;
const line = (name: string, xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const mean = s.reduce((a, b) => a + b, 0) / s.length;
  console.log(
    `${name.padEnd(10)} min ${s[0]}  p5 ${pct(s, 5)}  p50 ${pct(s, 50)}  p95 ${pct(s, 95)}  max ${s.at(-1)}  mean ${mean.toFixed(1)}`,
  );
};

console.log(`${count} seeds in ${ms.toFixed(0)} ms (${(ms / count).toFixed(3)} ms each), failures: ${failures}`);
line("items", itemCounts);
line("cells", cells);
line("grams", grams);
const inRange = itemCounts.filter((n) => n >= 45 && n <= 60).length;
console.log(`items in 45..60: ${((100 * inRange) / itemCounts.length).toFixed(1)}%`);
const totalItems = Object.values(tiers).reduce((a, b) => a + b, 0);
console.log(
  "tier share:",
  Object.entries(tiers)
    .map(([t, n]) => `${t} ${((100 * n) / totalItems).toFixed(1)}%`)
    .join("  "),
);
console.log("chats:", chatCounts.slice(2).map((n, i) => `${i + 2}: ${n}`).join("  "));
