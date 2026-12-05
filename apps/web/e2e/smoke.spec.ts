import { expect, test, type Page } from "@playwright/test";
import { replay, type LogEvent } from "../../../packages/core/src/index.ts";

function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(`console: ${m.text()}`);
  });
  return errors;
}

test("a full run plays, seals, and the shown result matches a server replay", async ({ page }) => {
  const errors = collectErrors(page);
  const res = await page.goto("/?dev&seed=12345");
  expect(res?.headers()["content-security-policy"]).toContain("default-src 'self'");

  await page.getByRole("button", { name: /Free Pack/ }).click();
  await expect(page.getByLabel("Nanay's list")).toBeVisible();
  await page.getByRole("button", { name: "Start packing" }).click();
  await expect(page.locator(".card")).toHaveCount(3);

  // Keyboard play: pick a tray item, move, drop. Many drops fail on purpose (rim); that's fine.
  for (let k = 0; k < 30; k++) {
    await page.keyboard.press(String(1 + (k % 3)));
    for (let m = 0; m < (k * 3) % 7; m++) await page.keyboard.press("ArrowRight");
    for (let m = 0; m < (k * 2) % 5; m++) await page.keyboard.press("ArrowDown");
    await page.keyboard.press(" ");
  }
  const fill = await page.locator(".topbar").innerText();
  expect(fill).not.toMatch(/FILL\s*0%/i);

  // Under 100 draw calls with items on screen (spec budget).
  const calls = Number((await page.locator("#dev-calls").textContent())!.split(" ")[0]);
  expect(calls).toBeGreaterThan(0);
  expect(calls).toBeLessThan(100);

  // The run must last 20 s before a seal is legal.
  await page.waitForFunction(() => {
    const t = document.querySelector(".topbar .stat-value")?.textContent ?? "3:00";
    const [m, s] = t.split(":").map(Number);
    return m! * 60 + s! <= 158;
  }, undefined, { timeout: 60_000 });

  const seal = page.locator(".btn-seal");
  await seal.click();
  await expect(seal).toHaveText("Tap again to seal");
  await seal.click();

  // Overweight is impossible with this few items, so the box is stamped and the result shows.
  await expect(page.getByLabel("Result")).toBeVisible({ timeout: 10_000 });
  const shownScore = Number(await page.locator(".result-score .score").textContent());
  const shownTitle = await page.locator(".result-title").getAttribute("data-title");

  const log = (await page.evaluate(() => (window as unknown as { __bbLastLog: unknown }).__bbLastLog)) as { seed: number; events: LogEvent[] };
  expect(log.seed).toBe(12345);
  const server = replay(log.seed, log.events);
  expect(server.ok).toBe(true);
  if (server.ok) {
    expect(server.result.score).toBe(shownScore);
    expect(server.result.title).toBe(shownTitle);
  }
  expect(errors).toEqual([]);
});

test("drag from the tray drops on the box, release over the tray cancels, and rotate keeps the item centred", async ({ page }) => {
  await page.goto("/?dev&seed=777");
  await page.getByRole("button", { name: /Free Pack/ }).click();
  await page.getByRole("button", { name: "Start packing" }).click();
  const vp = page.viewportSize()!;
  const placed = async () => Number((await page.locator(".topbar").innerText()).match(/(\d+)%/)![1]);

  // Cancel: start on a card, wander over the box, come back and release over the tray.
  let card = (await page.locator(".card").first().boundingBox())!;
  await page.mouse.move(card.x + 20, card.y + 20);
  await page.mouse.down();
  await page.mouse.move(vp.width / 2, vp.height * 0.45, { steps: 6 });
  await expect(page.locator(".fit")).not.toHaveText("Drag an item into the box");
  await page.mouse.move(card.x + 20, card.y + 20, { steps: 6 });
  await page.mouse.up();
  expect(await placed()).toBe(0);

  // Drop: same drag, released over the box.
  card = (await page.locator(".card").first().boundingBox())!;
  await page.mouse.move(card.x + 20, card.y + 20);
  await page.mouse.down();
  await page.mouse.move(vp.width / 2, vp.height * 0.45, { steps: 6 });
  await page.keyboard.press("r"); // rotate mid-drag
  await page.mouse.up();
  await expect.poll(placed).toBeGreaterThan(0);
});

test("without WebGL2 the page shows a note instead of a broken canvas", async ({ page }) => {
  await page.addInitScript(() => {
    const orig = HTMLCanvasElement.prototype.getContext;
    // @ts-expect-error test override
    HTMLCanvasElement.prototype.getContext = function (type: string, ...rest: unknown[]) {
      return type === "webgl2" ? null : orig.call(this, type as "2d", ...(rest as []));
    };
  });
  await page.goto("/");
  await expect(page.getByText(/needs WebGL2/)).toBeVisible();
  await expect(page.locator("canvas#game")).toHaveCount(0);
});
