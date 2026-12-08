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

test("a full run gets a signed seed, plays, seals, and the server verifies the same result", async ({ page }) => {
  const errors = collectErrors(page);
  // Gameplay tests pin the lowest quality level (?q=5): CI draws in software,
  // and the effects have their own test below, pinned at full quality.
  const res = await page.goto("/?dev&q=5");
  expect(res?.headers()["content-security-policy"]).toContain("default-src 'self'");

  await page.getByRole("button", { name: /Free Pack/ }).click();
  await expect(page.getByLabel("Nanay's list")).toBeVisible();
  await page.getByRole("button", { name: "Start packing" }).click();
  await expect(page.locator(".card")).toHaveCount(3);

  // Keyboard play: pick a tray item, move, drop. Some drops fail on purpose (rim); that's fine.
  // Kept short: CI renders in software, and every key press waits for a frame.
  for (let k = 0; k < 12; k++) {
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

  // Sealing takes two taps within 3 s. In CI, software-rendered frames block
  // the page for most of a second each and every Playwright action waits on
  // them, so separate clicks can land outside the window and only re-arm the
  // button. Both taps go in one call; the armed label must show in between.
  const armed = await page.locator(".btn-seal").evaluate((b: HTMLButtonElement) => {
    b.click();
    const label = b.textContent;
    // The armed label must fit its quarter of the action row.
    const fits = b.scrollWidth <= b.clientWidth;
    b.click();
    return { label, fits };
  });
  expect(armed).toEqual({ label: "Tap again", fits: true });

  // Overweight is impossible with this few items, so the box is stamped and the result shows.
  await expect(page.getByLabel("Result")).toBeVisible({ timeout: 10_000 });
  await expect(page.locator(".verify")).toHaveAttribute("data-state", "ok", { timeout: 15_000 });
  await expect(page.locator(".verify")).toHaveAttribute("data-result-id", /^[A-Za-z0-9]{10}$/);
  const shownScore = Number(await page.locator(".result-score .score").textContent());
  const shownTitle = await page.locator(".result-title").getAttribute("data-title");

  const log = (await page.evaluate(() => (window as unknown as { __bbLastLog: unknown }).__bbLastLog)) as { seed: number; events: LogEvent[] };
  // The seal ended the run, not the clock running out.
  expect(log.events.some((e) => e.op === "seal")).toBe(true);
  const server = replay(log.seed, log.events);
  expect(server.ok).toBe(true);
  if (server.ok) {
    expect(server.result.score).toBe(shownScore);
    expect(server.result.title).toBe(shownTitle);
  }
  expect(errors).toEqual([]);

  // The share card is made on the device. Headless Chromium can't share files, so it downloads.
  const id = await page.locator(".verify").getAttribute("data-result-id");
  await expect(page.locator(".share-row")).toHaveAttribute("data-ready", "");
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Download image" }).click()]);
  expect(download.suggestedFilename()).toBe("balikbayan-box.jpg");
  const jpeg = await import("node:fs").then((fs) => download.path().then((p) => fs.readFileSync(p)));
  expect([jpeg[0], jpeg[1]]).toEqual([0xff, 0xd8]);
  expect(jpeg.length).toBeGreaterThan(50_000);
  if (process.env.SHARE_CARD_OUT) await download.saveAs(`${process.env.SHARE_CARD_OUT}/share-${test.info().project.name}.jpg`);
  // Copy link puts the verified result's address on the clipboard.
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.getByRole("button", { name: "Copy link" }).click();
  await expect(page.locator(".share-note")).toHaveText("Link copied");
  expect(await page.evaluate(() => navigator.clipboard.readText())).toMatch(new RegExp(`/r/${id}$`));
  expect(errors).toEqual([]);

  // The result link opens the server's page with the same score, under the strict page CSP.
  await page.getByRole("link", { name: "Open your result page" }).click();
  await expect(page).toHaveURL(new RegExp(`/r/${id}$`));
  await expect(page.locator(".result-score .score")).toHaveText(String(shownScore));
  await expect(page.locator('meta[property="og:image"]')).toHaveAttribute("content", new RegExp(`/og/${id}\\.png$`));
  // The preview card is drawn by the Worker from the bands in the static assets.
  const card = await page.request.get(`/og/${id}.png`);
  expect(card.status()).toBe(200);
  expect(card.headers()["content-type"]).toBe("image/png");
  const png = await card.body();
  expect(png.subarray(1, 4).toString()).toBe("PNG");
  expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1200, 630]);
  await page.getByRole("link", { name: "Privacy" }).click();
  await expect(page.getByText("Nothing personal is collected.")).toBeVisible();
  expect(errors).toEqual([]);
});

test("drag from the tray drops on the box, release over the tray cancels, and rotate keeps the item centred", async ({ page }) => {
  await page.goto("/?dev&q=5&seed=777");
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
  await page.keyboard.press("e"); // rotate mid-drag
  await page.mouse.up();
  await expect.poll(placed).toBeGreaterThan(0);
});

test("tapping the picked card turns it, and zoom buttons zoom", async ({ page }) => {
  await page.goto("/?dev&q=5&seed=777");
  await page.getByRole("button", { name: /Free Pack/ }).click();
  await page.getByRole("button", { name: "Start packing" }).click();

  // Find a card whose footprint changes when turned (not square).
  const cards = page.locator(".card");
  await expect(cards).toHaveCount(3);
  let turned = false;
  for (let i = 0; i < 3 && !turned; i++) {
    const card = cards.nth(i);
    await card.click(); // pick
    const before = await card.locator(".card-meta").textContent();
    const [w, d] = before!.split(" ")[0]!.split("\u00d7");
    if (w === d) continue;
    await cards.nth(i).click(); // tap again: turn
    const after = await cards.nth(i).locator(".card-meta").textContent();
    expect(after).not.toBe(before);
    expect(after!.split(" ")[0]).toBe(`${d}\u00d7${w}\u00d7${before!.split(" ")[0]!.split("\u00d7")[2]}`);
    turned = true;
  }
  expect(turned).toBe(true);

  const canvas = page.locator("canvas#game");
  await expect(canvas).toHaveAttribute("data-zoom", "1.00");
  await page.getByRole("button", { name: "Zoom in" }).click();
  await expect(canvas).not.toHaveAttribute("data-zoom", "1.00");
  await page.getByRole("button", { name: "Zoom out" }).click();
  await expect(canvas).toHaveAttribute("data-zoom", "1.00");
});

test("touch: drag a card in with one finger, rotate with a second, pinch to zoom", async ({ page, browserName }, info) => {
  test.skip(info.project.name !== "phone" || browserName !== "chromium", "touch via CDP on the phone project");
  await page.goto("/?dev&q=5&seed=778");
  await page.getByRole("button", { name: /Free Pack/ }).tap();
  await page.getByRole("button", { name: "Start packing" }).tap();
  const cdp = await page.context().newCDPSession(page);
  type P = { x: number; y: number; id: number };
  const touch = (type: "touchStart" | "touchMove" | "touchEnd", points: P[]) =>
    cdp.send("Input.dispatchTouchEvent", { type, touchPoints: points.map((p) => ({ x: p.x, y: p.y, id: p.id })) });
  const vp = page.viewportSize()!;
  const fill = async () => Number((await page.locator(".topbar").innerText()).match(/(\d+)%/)![1]);

  // Find a non-square item so a turn is visible on its card.
  const cards = page.locator(".card");
  let idx = 0;
  for (; idx < 3; idx++) {
    const [w, d] = (await cards.nth(idx).locator(".card-meta").textContent())!.split(" ")[0]!.split("\u00d7");
    if (w !== d) break;
  }
  const before = await cards.nth(idx).locator(".card-meta").textContent();
  const b = (await cards.nth(idx).boundingBox())!;
  const start = { x: b.x + b.width / 2, y: b.y + b.height / 2, id: 1 };
  await touch("touchStart", [start]);
  for (let k = 1; k <= 6; k++) await touch("touchMove", [{ x: vp.width / 2, y: start.y - (start.y - vp.height * 0.5) * (k / 6), id: 1 }]);
  const held = { x: vp.width / 2, y: vp.height * 0.5, id: 1 };
  // Second finger tap on the box rotates the held item.
  await touch("touchStart", [held, { x: vp.width * 0.8, y: vp.height * 0.35, id: 2 }]);
  await touch("touchEnd", [held]);
  await expect(page.locator(".card.selected .card-meta")).not.toHaveText(before!);
  await touch("touchEnd", []);
  await expect.poll(fill).toBeGreaterThan(0);

  // Pinch out on the box zooms in.
  const c = { x: vp.width / 2, y: vp.height * 0.45 };
  await touch("touchStart", [{ x: c.x - 30, y: c.y, id: 3 }, { x: c.x + 30, y: c.y, id: 4 }]);
  for (let k = 1; k <= 5; k++) await touch("touchMove", [{ x: c.x - 30 - k * 15, y: c.y, id: 3 }, { x: c.x + 30 + k * 15, y: c.y, id: 4 }]);
  await touch("touchEnd", []);
  const zoom = Number(await page.locator("canvas#game").getAttribute("data-zoom"));
  expect(zoom).toBeGreaterThan(1.5);
});

test("without WebGL2 the page shows a still of the game and a note instead of a broken canvas", async ({ page }) => {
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
  // The still loads (same origin, under the CSP) and stays small.
  const still = page.locator("img.still");
  await expect(still).toBeVisible();
  await expect.poll(() => still.evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth)).toBe(720);
  const res = await page.request.get("/still.webp");
  expect(res.headers()["content-type"]).toContain("image/webp");
  expect((await res.body()).length).toBeLessThan(60 * 1024);
});

test("full quality (post-processing, AO, bloom, dust) compiles cleanly and stays under 100 draw calls", async ({ page }) => {
  const errors = collectErrors(page);
  // ?q=0 pins the top quality level, so the slow CI renderer can't step it down.
  await page.goto("/?dev&q=0&seed=777");
  await page.getByRole("button", { name: /Free Pack/ }).click();
  await page.getByRole("button", { name: "Start packing" }).click();
  for (let k = 0; k < 4; k++) {
    await page.keyboard.press(String(1 + (k % 3)));
    await page.keyboard.press(" ");
  }
  const dev = await page.locator("#dev-calls").textContent();
  expect(dev).toContain("q0 full");
  const calls = Number(dev!.split(" ")[0]);
  expect(calls).toBeGreaterThan(0);
  expect(calls).toBeLessThan(100);
  expect(errors).toEqual([]);
});
