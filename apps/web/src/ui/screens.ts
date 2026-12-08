/** Full-screen panels: start, Nanay's note, result, and the no-WebGL2 note. */
import { LIMIT_GRAMS, locationById, type Pile, type RunResult } from "@balikbayan/core";
import { NOTE_GREETING, NOTE_SIGNOFF, requestLine, titleText, UI } from "../copy.ts";
import { clock, h, kg } from "./dom.ts";

export function startScreen(onDaily: () => void, onFree: () => void): HTMLElement {
  return h(
    "section",
    { class: "panel start" },
    h("h1", { text: UI.title }),
    h("p", { class: "tagline", text: UI.tagline }),
    h("button", { class: "btn btn-big btn-primary", on: { click: onDaily } }, h("strong", { text: UI.daily }), h("small", { text: UI.dailySub })),
    h("button", { class: "btn btn-big", on: { click: onFree } }, h("strong", { text: UI.free }), h("small", { text: UI.freeSub })),
    h("a", { class: "privacy-link", text: UI.privacy, attrs: { href: "/privacy.html" } }),
  );
}

export function noteScreen(pile: Pile, onStart: () => void): HTMLElement {
  return h(
    "section",
    { class: "panel note", attrs: { "aria-label": "Nanay's list" } },
    h("p", { class: "note-place", text: `Packing in ${locationById(pile.location).city}` }),
    h("p", { class: "note-hand", text: NOTE_GREETING }),
    h("ol", { class: "note-list" }, ...pile.requests.map((r) => h("li", { class: "note-hand", text: requestLine(r) }))),
    h("p", { class: "note-hand note-sign", text: NOTE_SIGNOFF }),
    h("button", { class: "btn btn-big btn-primary", text: UI.noteStart, on: { click: onStart } }),
  );
}

export function resultScreen(r: RunResult, onAgain: () => void, extra: HTMLElement | null): HTMLElement {
  const rows: [string, string][] = [
    ["Packed in", locationById(r.location).city],
    ["Weight", `${kg(r.grams)} kg / ${kg(LIMIT_GRAMS)} kg`],
    ["Fill", `${r.fillPercent}%`],
    ["Requests met", `${r.requestsMet} of ${r.requestsTotal}`],
    ["Items packed", String(r.itemsPacked)],
    ["Time used", clock(r.sealMs)],
  ];
  return h(
    "section",
    { class: "panel result", attrs: { "aria-label": "Result" } },
    h("p", { class: "result-title", attrs: { "data-title": r.title }, text: titleText(r.title) }),
    h("p", { class: "result-score" }, h("span", { class: "score", text: String(r.score) }), h("span", { text: " / 1000" })),
    h("dl", { class: "result-stats" }, ...rows.flatMap(([k, v]) => [h("dt", { text: k }), h("dd", { text: v })])),
    h("button", { class: "btn btn-big btn-primary", text: UI.playAgain, on: { click: onAgain } }),
    extra,
  );
}

export function loadingScreen(): HTMLElement {
  return h("section", { class: "panel", attrs: { "aria-live": "polite" } }, h("p", { text: UI.loading }));
}

export function serverDownScreen(onRetry: () => void, onBack: () => void): HTMLElement {
  return h(
    "section",
    { class: "panel", attrs: { role: "alert" } },
    h("p", { class: "error-text", text: UI.serverDown }),
    h("button", { class: "btn btn-big btn-primary", text: UI.retry, on: { click: onRetry } }),
    h("button", { class: "btn btn-big", text: UI.back, on: { click: onBack } }),
  );
}

export function noWebglScreen(): HTMLElement {
  return h(
    "section",
    { class: "panel" },
    h("h1", { text: "Balikbayan Box" }),
    // A still of a sealed box, rendered by the game itself (scripts/still.ts).
    h("img", { class: "still", attrs: { src: "/still.webp", width: "720", height: "480", alt: UI.stillAlt } }),
    h("p", { text: UI.noWebgl }),
  );
}
