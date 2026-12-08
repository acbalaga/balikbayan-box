/**
 * The share card made on the device: a 1080 × 1350 portrait image of the
 * sealed box and the run's numbers, shared straight from the phone (Web Share
 * with the file) or downloaded on desktop. Nothing here goes to the server.
 */
import { LIMIT_GRAMS, locationById, prettyDate, type RunResult } from "@balikbayan/core";
import { shareText, titleText, UI } from "../copy.ts";
import { h, kg } from "./dom.ts";

export const CARD_W = 1080;
export const CARD_H = 1350;
/** The render's slot on the card. */
export const SHOT_W = 1080;
export const SHOT_H = 780;
const SHOT_Y = 120;

export type CardMode = "daily" | "free" | "practice";

/** Every string on the card, from the result and fixed copy only. */
export interface CardInfo {
  readonly mode: string;
  readonly place: string;
  readonly title: string;
  readonly score: string;
  readonly stats: readonly (readonly [label: string, value: string])[];
  readonly date: string;
  readonly host: string;
}

export function cardInfo(r: RunResult, mode: CardMode, now: number, host: string): CardInfo {
  return {
    mode: mode === "daily" ? "DAILY BOX" : mode === "free" ? "FREE PACK" : "PRACTICE",
    place: `Packed in ${locationById(r.location).city}`,
    title: titleText(r.title).toUpperCase(),
    score: String(r.score),
    stats: [
      ["WEIGHT", `${kg(r.grams)} / ${kg(LIMIT_GRAMS)} kg`],
      ["FILL", `${r.fillPercent}%`],
      ["REQUESTS", `${r.requestsMet} of ${r.requestsTotal}`],
    ],
    date: prettyDate(now),
    host,
  };
}

/**
 * Which buttons to show. Share when the browser can share image files;
 * Download on desktops (a fine pointer) or when sharing isn't there;
 * Copy link once the server has given the run a link.
 */
export function shareButtons(o: { canShareFiles: boolean; finePointer: boolean; hasLink: boolean }): ("share" | "download" | "copy")[] {
  const out: ("share" | "download" | "copy")[] = [];
  if (o.canShareFiles) out.push("share");
  if (!o.canShareFiles || o.finePointer) out.push("download");
  if (o.hasLink) out.push("copy");
  return out;
}

const C = { paper: "#f3e6d3", ink: "#2b1d12", accent: "#c2502b", line: "#8a6f52" };
const FONT = {
  stencil: '"Big Shoulders Stencil Display", "Arial Narrow", sans-serif',
  label: '"Big Shoulders Display", "Arial Narrow", sans-serif',
  ui: '"Atkinson Hyperlegible Next", system-ui, sans-serif',
};

/** Largest font size, from max down, at which the text fits the width. */
function fit(ctx: CanvasRenderingContext2D, text: string, font: (px: number) => string, max: number, width: number): number {
  let px = max;
  for (; px > 24; px -= 2) {
    ctx.font = font(px);
    if (ctx.measureText(text).width <= width) break;
  }
  return px;
}

export function drawCard(ctx: CanvasRenderingContext2D, shot: CanvasImageSource, info: CardInfo): void {
  const pad = 60;
  ctx.fillStyle = C.paper;
  ctx.fillRect(0, 0, CARD_W, CARD_H);
  ctx.textBaseline = "alphabetic";

  // Header: wordmark and mode.
  ctx.fillStyle = C.ink;
  ctx.font = `800 64px ${FONT.stencil}`;
  ctx.fillText("BALIKBAYAN BOX", pad, 88);
  ctx.font = `700 34px ${FONT.label}`;
  ctx.fillStyle = C.accent;
  ctx.textAlign = "right";
  ctx.fillText(info.mode, CARD_W - pad, 84);
  ctx.textAlign = "left";

  // The sealed box, with the city on a tag.
  ctx.drawImage(shot, 0, SHOT_Y, SHOT_W, SHOT_H);
  ctx.fillStyle = C.accent;
  ctx.fillRect(0, SHOT_Y + SHOT_H, CARD_W, 8);
  ctx.font = `700 34px ${FONT.ui}`;
  const tagW = Math.ceil(ctx.measureText(info.place).width) + 40;
  ctx.beginPath();
  ctx.roundRect(pad - 20, SHOT_Y + SHOT_H - 84, tagW, 60, 12);
  ctx.fillStyle = C.paper;
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = C.ink;
  ctx.stroke();
  ctx.fillStyle = C.ink;
  ctx.fillText(info.place, pad, SHOT_Y + SHOT_H - 42);

  // Title, shrunk to fit one line.
  const titlePx = fit(ctx, info.title, (px) => `800 ${px}px ${FONT.stencil}`, 84, CARD_W - pad * 2);
  ctx.font = `800 ${titlePx}px ${FONT.stencil}`;
  ctx.fillText(info.title, pad, 990);

  // Score on the left, the stats in a column on the right.
  ctx.font = `700 170px ${FONT.label}`;
  ctx.fillStyle = C.accent;
  ctx.fillText(info.score, pad, 1188);
  const scoreW = ctx.measureText(info.score).width;
  ctx.font = `700 40px ${FONT.label}`;
  ctx.fillStyle = C.line;
  ctx.fillText("/1000", pad + scoreW + 10, 1188);
  const colX = 600;
  info.stats.forEach(([label, value], i) => {
    const y = 1056 + i * 66;
    ctx.font = `700 26px ${FONT.ui}`;
    ctx.fillStyle = C.line;
    ctx.fillText(label, colX, y);
    ctx.font = `700 44px ${FONT.label}`;
    ctx.fillStyle = C.ink;
    ctx.textAlign = "right";
    ctx.fillText(value, CARD_W - pad, y + 4);
    ctx.textAlign = "left";
  });

  // Footer: date and address.
  ctx.fillStyle = C.ink;
  ctx.fillRect(0, CARD_H - 92, CARD_W, 92);
  ctx.font = `700 32px ${FONT.ui}`;
  ctx.fillStyle = C.paper;
  ctx.fillText(info.date, pad, CARD_H - 34);
  ctx.textAlign = "right";
  ctx.fillText(info.host, CARD_W - pad, CARD_H - 34);
  ctx.textAlign = "left";
}

/** The card as a JPEG file, from a captured frame (a data URL). */
export async function makeCardFile(shotUrl: string, info: CardInfo): Promise<File> {
  await Promise.all([
    document.fonts.load(`800 64px ${FONT.stencil}`),
    document.fonts.load(`700 40px ${FONT.label}`),
    document.fonts.load(`700 32px ${FONT.ui}`),
  ]);
  // The CSP allows blob: images, not data: ones, so the capture becomes a Blob first.
  const [head, b64 = ""] = shotUrl.split(",");
  const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  const src = URL.createObjectURL(new Blob([bytes], { type: /^data:([^;,]+)/.exec(head ?? "")?.[1] ?? "image/png" }));
  const img = new Image();
  img.src = src;
  try {
    await img.decode();
  } finally {
    URL.revokeObjectURL(src);
  }
  const canvas = document.createElement("canvas");
  canvas.width = CARD_W;
  canvas.height = CARD_H;
  drawCard(canvas.getContext("2d")!, img, info);
  const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, "image/jpeg", 0.9));
  if (!blob) throw new Error("card encode failed");
  return new File([blob], "balikbayan-box.jpg", { type: "image/jpeg" });
}

export interface ShareControls {
  readonly el: HTMLElement;
  /** The server verified the run: links and the share text can include it. */
  setLink(url: string): void;
}

/**
 * Share, Download image and Copy link. The card is made in the background
 * as soon as the result shows, so Share can call navigator.share straight
 * from the tap (iPhone needs that).
 */
export function shareControls(card: Promise<File>, text: (link: string | null) => string): ShareControls {
  const canShareFiles = (f: File) => typeof navigator.canShare === "function" && navigator.canShare({ files: [f] });
  const finePointer = matchMedia("(hover: hover) and (pointer: fine)").matches;
  let file: File | null = null;
  let link: string | null = null;

  const note = h("p", { class: "share-note", attrs: { "aria-live": "polite" } });
  const share = h("button", { class: "btn btn-share", text: UI.share, attrs: { disabled: "", hidden: "" } });
  const download = h("button", { class: "btn btn-download", text: UI.download, attrs: { disabled: "", hidden: "" } });
  const copy = h("button", { class: "btn btn-copy", text: UI.copyLink, attrs: { hidden: "" } });
  const el = h("div", { class: "share-row" }, share, download, copy, note);

  const layout = () => {
    const show = shareButtons({ canShareFiles: file ? canShareFiles(file) : false, finePointer, hasLink: link !== null });
    share.hidden = !show.includes("share");
    download.hidden = !show.includes("download");
    copy.hidden = !show.includes("copy");
  };
  const saveFile = () => {
    if (!file) return;
    const url = URL.createObjectURL(file);
    const a = h("a", { attrs: { href: url, download: file.name } });
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  };

  share.addEventListener("click", () => {
    if (!file) return;
    // Called directly from the tap; no await before it.
    navigator.share({ files: [file], text: text(link) }).catch((e: unknown) => {
      // Closing the share sheet is not an error; anything else falls back to a download.
      if (!(e instanceof DOMException && e.name === "AbortError")) saveFile();
    });
  });
  download.addEventListener("click", saveFile);
  copy.addEventListener("click", () => {
    if (!link) return;
    void navigator.clipboard.writeText(link).then(
      () => (note.textContent = UI.copied),
      () => (note.textContent = UI.copyFailed),
    );
  });

  void card.then(
    (f) => {
      file = f;
      share.disabled = download.disabled = false;
      el.dataset.ready = "";
      layout();
    },
    () => {
      // No card (a canvas failure): the link still works.
      share.remove();
      download.remove();
    },
  );
  layout();
  return {
    el,
    setLink(url: string) {
      link = url;
      layout();
    },
  };
}

/** Text for a share, from the result. */
export function shareTextFor(r: RunResult, mode: CardMode): (link: string | null) => string {
  return (link) => shareText(titleText(r.title), r.score, locationById(r.location).city, mode === "daily", link);
}
