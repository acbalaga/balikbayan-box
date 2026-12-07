/**
 * Renders the no-WebGL2 still (apps/web/public/still.webp) with the game
 * itself: packs a practice box, seals it under the limit, waits for the stamp,
 * and captures a clean frame (no HUD) at full quality. Must stay under 60 KB.
 *
 * Usage: start the client (cd apps/web && npx vite --port 5199), then
 *   tsx scripts/still.ts [http://localhost:5199]
 */
import { writeFileSync } from "node:fs";
import { chromium } from "@playwright/test";

const base = process.argv[2] ?? "http://localhost:5199";
const OUT = "apps/web/public/still.webp";
const LIMIT = 60 * 1024;

// Software GL is allowed as a fallback, so this also runs on a machine with no GPU.
const browser = await chromium.launch({ args: ["--enable-unsafe-swiftshader"] });
const page = await browser.newPage({ viewport: { width: 720, height: 900 } });
await page.goto(`${base}/?dev&q=0&seed=777`);
await page.getByRole("button", { name: /Free Pack/ }).click();
await page.getByRole("button", { name: "Start packing" }).click();
for (let k = 0; k < 14; k++) {
  await page.keyboard.press(String(1 + (k % 3)));
  for (let m = 0; m < (k * 3) % 7; m++) await page.keyboard.press("ArrowRight");
  await page.keyboard.press(" ");
}
// A seal is legal after 20 s.
await page.waitForFunction(() => {
  const [m, s] = (document.querySelector(".topbar .stat-value")?.textContent ?? "3:00").split(":").map(Number);
  return m! * 60 + s! <= 158;
}, undefined, { timeout: 120_000 });
await page.locator(".btn-seal").evaluate((b: HTMLButtonElement) => {
  b.click();
  b.click();
});
await page.getByLabel("Result").waitFor({ timeout: 30_000 });

let bytes: Buffer | null = null;
for (const quality of [0.8, 0.7, 0.6, 0.5]) {
  const url = await page.evaluate((q) => {
    const w = window as unknown as { __bbCapture: (w: number, h: number, t?: string, q?: number) => string };
    return w.__bbCapture(720, 480, "image/webp", q);
  }, quality);
  if (!url.startsWith("data:image/webp")) throw new Error("this browser can't encode WebP");
  bytes = Buffer.from(url.split(",")[1]!, "base64");
  console.log(`quality ${quality}: ${(bytes.length / 1024).toFixed(1)} KB`);
  if (bytes.length < LIMIT) break;
}
await browser.close();
if (!bytes || bytes.length >= LIMIT) throw new Error("still over 60 KB");
writeFileSync(OUT, bytes);
console.log(`wrote ${OUT}`);
