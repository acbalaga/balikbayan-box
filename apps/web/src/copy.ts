/**
 * All game copy. English with Filipino terms, no em dashes, no real brands.
 * Templates are fixed; the only inserted values are catalog names and relatives.
 */
import { catalogById, TITLES, type Chat, type Request, type TitleKey } from "@balikbayan/core";

/** Short label for an item: the part of its catalog name before any comma. */
export function shortName(itemId: string): string {
  return catalogById(itemId).name.split(",")[0]!.trim();
}

export function requestLine(r: Request): string {
  return `${shortName(r.itemId)} for ${r.relative}`;
}

export const NOTE_GREETING = "Anak, wag kalimutan ha:";
export const NOTE_SIGNOFF = "Ingat. Love, Nanay";
export const NOTE_START = "Sige po, Nay";

const ADD_TEMPLATES: readonly ((item: string, who: string) => string)[] = [
  (item, who) => `Pasabay daw ng ${item} si ${who}.`,
  (item, who) => `${who}: Uy, baka may space pa? ${item} lang, promise. Salamat!`,
  (item, who) => `${who} here! Isingit mo na lang yung ${item}, maliit lang naman yan.`,
  (item, who) => `Si ${who} nagpapabili ng ${item}. Nakakahiya daw tumanggi.`,
];

const SWAP_TEMPLATES: readonly ((item: string, old: string, who: string) => string)[] = [
  (item, old, who) => `${who}: Wag na pala yung ${old}. ${item} na lang daw.`,
  (item, old, who) => `Change of plans si ${who}. Hindi na ${old}, ${item} na.`,
];

/** Chat bubble text. Template choice is cosmetic, keyed on the seed and chat index. */
export function chatLine(chat: Chat, index: number, seed: number, nanayRequests: readonly Request[]): string {
  const item = shortName(chat.request.itemId);
  const who = chat.request.relative;
  if (chat.kind === "swap" && chat.replaces !== null) {
    const old = shortName(nanayRequests[chat.replaces]!.itemId);
    return SWAP_TEMPLATES[(seed + index) % SWAP_TEMPLATES.length]!(item, old, who);
  }
  return ADD_TEMPLATES[(seed + index) % ADD_TEMPLATES.length]!(item, who);
}

export const UI = {
  daily: "Daily Box",
  dailySub: "Same pile for everyone today",
  free: "Free Pack",
  freeSub: "A fresh random pile",
  tagline: "Pack the box before the weight limit (and the relatives) get you.",
  iwan: "Iwan",
  rotate: "Ikot",
  tip: "Tagilid",
  drop: "Hulog",
  seal: "Seal na",
  sealConfirm: "Seal na talaga?",
  over: "Sobra po, Ma'am!",
  overHelp: "Tap an item on top to take it out.",
  under: "Pasok! Stamped.",
  playAgain: "Isa pa",
  noWebgl: "This game needs WebGL2, which this browser doesn't have. Try a recent Chrome, Safari or Firefox.",
  traySizeHint: "cells",
  kg: "kg",
} as const;

export function titleText(key: TitleKey): string {
  return TITLES[key];
}

/** Every user-facing string, for copy rule tests. */
export function allStaticCopy(): string[] {
  const sample = ["Lotion", "Tita Baby"] as const;
  return [
    NOTE_GREETING,
    NOTE_SIGNOFF,
    NOTE_START,
    ...Object.values(UI),
    ...Object.values(TITLES),
    ...ADD_TEMPLATES.map((f) => f(...sample)),
    ...SWAP_TEMPLATES.map((f) => f("Kettle", ...sample)),
  ];
}
