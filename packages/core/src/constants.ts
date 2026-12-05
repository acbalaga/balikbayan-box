/** Box interior in cells: width (x), depth (z), height (y). */
export const BOX_W = 8;
export const BOX_D = 6;
export const BOX_H = 8;
export const BOX_CELLS = BOX_W * BOX_D * BOX_H; // 384

/** Weight limit in grams. A game rule, not a courier's real limit. */
export const LIMIT_GRAMS = 40_000;

/** Pile bands, as integers. Volume 110 to 130% of the box, weight 115 to 140% of the limit. */
export const VOLUME_MIN = Math.ceil((BOX_CELLS * 110) / 100); // 423
export const VOLUME_MAX = Math.floor((BOX_CELLS * 130) / 100); // 499
export const WEIGHT_MIN = (LIMIT_GRAMS * 115) / 100; // 46_000
export const WEIGHT_MAX = (LIMIT_GRAMS * 140) / 100; // 56_000

/** No catalog item more than this many times in one run, chat items included. */
export const MAX_PER_ITEM = 3;

/** Timing, in milliseconds since the packing timer started. */
export const PACK_MS = 180_000;
export const UNPACK_MS = 20_000;
export const MIN_RUN_MS = 20_000;

/** Chat interruptions. */
export const CHAT_MIN = 2;
export const CHAT_MAX = 4;
export const CHAT_WINDOW_START_MS = 20_000;
export const CHAT_WINDOW_END_MS = 150_000;
export const CHAT_GAP_MS = 25_000;

export const NANAY_REQUESTS = 3;
export const TRAY_SIZE = 3;
