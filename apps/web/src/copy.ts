/**
 * All game copy. English with Filipino terms, no em dashes, no real brands.
 * Templates are fixed; the only inserted values are catalog names and relatives.
 */
import { catalogById, TITLES, type Chat, type LocationId, type Request, type TitleKey } from "@balikbayan/core";

/** Short label for an item: the part of its catalog name before any comma. */
export function shortName(itemId: string): string {
  return catalogById(itemId).name.split(",")[0]!.trim();
}

export function requestLine(r: Request): string {
  return `${shortName(r.itemId)} for ${r.relative}`;
}

// ---- Scripts: characters talking. Taglish, written the way family group chats sound.

export const NOTE_GREETING = "Anak, pakidala naman ng mga ito ha:";
export const NOTE_SIGNOFF = "Ingat sa biyahe. Love, Mama";

/** Item names read better lower-cased inside a sentence. */
const inline = (name: string) => name.charAt(0).toLowerCase() + name.slice(1);
/** And back to a capital when the item starts the sentence. */
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

const ADD_TEMPLATES: readonly ((item: string) => string)[] = [
  (item) => `Pasabay naman ng ${item}. Bayaran ko na lang pag-uwi mo.`,
  (item) => `May space pa ba? ${item} lang, last na talaga promise.`,
  (item) => `Nakalimutan ko sabihin kanina, ${item} pala. Salamat!`,
  (item) => `Si Mama daw nagpapabili ng ${item}. Wag mo raw kalimutan.`,
];

const SWAP_TEMPLATES: readonly ((item: string, old: string) => string)[] = [
  (item, old) => `Wag na pala yung ${old}. ${item} na lang daw.`,
  (item, old) => `Change of plans, ${item} na lang instead of ${old}. Sorry na!`,
];

/**
 * When a relative asks for something local to where the OFW works, they say so.
 * The family is at home in the Philippines; the city is where the box is packed.
 */
const LOCAL_TEMPLATES: Readonly<Record<LocationId, readonly ((item: string) => string)[]>> = {
  dubai: [
    (item) => `Nasa Dubai ka naman, ${item} na. Yung pang-regalo ha, hindi pang-sarili.`,
    (item) => `Sabi ni Tita, uso daw ang ${item} diyan sa Dubai. Isa lang, promise.`,
    (item) => `${cap(item)} daw ang dapat iuwi galing Dubai. Para may maipakita sa kapitbahay.`,
  ],
  milan: [
    (item) => `Nasa Milan ka pala! ${item} naman, para sosyal kami dito.`,
    (item) => `Mahal daw diyan sa Europe, kaya ${item} na lang. Mura lang yan diba?`,
    (item) => `Pag galing Milan, dapat may ${item}. Yan ang sabi ng mga marites dito.`,
  ],
  tokyo: [
    (item) => `${cap(item)} daw ang sikat diyan sa Japan. Para sa vlog ko.`,
    (item) => `Pag-uwi mo galing Tokyo, dapat may ${item}. Yun lang hiling ko ngayong Pasko.`,
    (item) => `Nakita ko online, ${item} daw diyan sa Japan. Pasabay naman!`,
  ],
  la: [
    (item) => `Nasa States ka na, ${item} na. Yung jumbo ha, para sulit.`,
    (item) => `Nakita ko online, ${item} daw diyan sa LA. Pasabay naman!`,
    (item) => `Pag galing America, dapat may ${item}. Tradisyon na yan sa pamilya natin.`,
  ],
};

export interface ChatMessage {
  readonly from: string;
  readonly text: string;
}

/** Group chat message. Template choice is cosmetic, keyed on the seed and chat index. */
export function chatMessage(chat: Chat, index: number, seed: number, nanayRequests: readonly Request[]): ChatMessage {
  const item = inline(shortName(chat.request.itemId));
  const from = chat.request.relative;
  if (chat.kind === "swap" && chat.replaces !== null) {
    const old = inline(shortName(nanayRequests[chat.replaces]!.itemId));
    return { from, text: SWAP_TEMPLATES[(seed + index) % SWAP_TEMPLATES.length]!(item, old) };
  }
  const local = catalogById(chat.request.itemId).location;
  const pool = local ? LOCAL_TEMPLATES[local] : ADD_TEMPLATES;
  return { from, text: pool[(seed + index) % pool.length]!(item) };
}

/** Lines from the cargo counter at the weigh-in. */
export const COUNTER = {
  over: "Sobra po, Ma'am.",
  under: "Okay na po. Pasok!",
  still: "Sobra pa rin po. Next!",
} as const;

// ---- UI: plain English.

export const UI = {
  title: "Balikbayan Box",
  tagline: "Pack the box before the weight limit, and the relatives, get you.",
  daily: "Daily Box",
  dailySub: "Same pile for everyone today",
  free: "Free Pack",
  freeSub: "A new random pile",
  noteStart: "Start packing",
  leave: "Leave",
  rotate: "Rotate",
  tip: "Tip over",
  drop: "Drop",
  seal: "Seal box",
  sealConfirm: "Tap again",
  overHelp: "Tap an item on top to take it out.",
  playAgain: "Play again",
  stillAlt: "A balikbayan box, taped shut and stamped PASOK by the cargo counter.",
  noWebgl: "This game needs WebGL2, which this browser doesn't support. Try a recent Chrome, Safari or Firefox.",
  fits: "Fits",
  tooTall: "Sticks out above the rim",
  overLimit: "Fits, but goes over 40 kg",
  dragHint: "Tap a card to pick it, tap again to turn it, drag it into the box",
  time: "Time",
  scale: "Scale",
  fill: "Fill",
  over: "over",
  requests: "Requests",
  loading: "Getting your box ready...",
  serverDown: "Can't reach the server. Check your connection and try again.",
  retry: "Try again",
  back: "Back",
  verifying: "Checking your box with the server...",
  verified: "Verified by the server",
  practice: "Practice run, not submitted",
  notVerified: "Not verified. This run won't count.",
  expired: "Not verified. This box was open for more than 15 minutes.",
  busy: "Couldn't reach the server to verify this run.",
  privacy: "Privacy",
  resultLink: "Open your result page",
  share: "Share",
  download: "Download image",
  copyLink: "Copy link",
  copied: "Link copied",
  copyFailed: "Couldn't copy. The link is on your result page.",
  cardAlt: "Your share card",
} as const;

/** The text that goes with a shared card. The link is added when the server has verified the run. */
export function shareText(title: string, score: number, city: string, daily: boolean, link: string | null): string {
  const line = `${title}: ${score}/1000 packing a balikbayan box in ${city}.`;
  const dare = daily ? " Same pile as today's Daily Box. Kaya mo ba?" : "";
  return link ? `${line}${dare} ${link}` : `${line}${dare}`;
}

export function titleText(key: TitleKey): string {
  return TITLES[key];
}

/** Every user-facing string, for copy rule tests. */
export function allStaticCopy(): string[] {
  return [
    NOTE_GREETING,
    NOTE_SIGNOFF,
    ...Object.values(COUNTER),
    ...Object.values(UI),
    ...Object.values(TITLES),
    ...ADD_TEMPLATES.map((f) => f("lotion")),
    ...Object.values(LOCAL_TEMPLATES).flatMap((list) => list.map((f) => f("dates gift box"))),
    ...SWAP_TEMPLATES.map((f) => f("kettle", "lotion")),
    shareText("Kulang pa daw", 512, "Milan", true, "https://box.acbalaga.dev/r/AbCdEf1234"),
  ];
}

/** UI strings only (no scripts), for the plain-English rule test. */
export function uiCopy(): string[] {
  return Object.values(UI);
}
