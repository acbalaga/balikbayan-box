/**
 * How each catalog item looks: a few parts, each a shape family filling a
 * sub-box of the item's grid block. Multi-packs are several parts (a 3-pack of
 * corned beef is three cans), so the families stay few and instanced.
 *
 * Canonical item frame, in grid cells: x across the width (0..w), y up the
 * height (0..h), z through the depth (0..d), label side facing +z.
 *
 * Colours lean on what Filipino shoppers know from the grocery shelf. Every
 * label name is invented, and label layouts are plain bands and blocks: no
 * real brand names, logos or package designs (spec brand rule).
 */
import { CATALOG, catalogById } from "@balikbayan/core";

export const FAMILIES = ["can", "jar", "bottle", "flask", "carton", "prism", "pouch", "cloth", "drum", "ball", "tin", "roll"] as const;
export type Family = (typeof FAMILIES)[number];

/** Pattern ids, read by each family's shader (see itemMaterial.ts). */
export const P = {
  can: { label: 0, twoTone: 1, roll: 2, printedLid: 3 },
  jar: { filled: 0, empty: 1 },
  bottle: { opaque: 0, clear: 1 },
  flask: { gloss: 0 },
  carton: { band: 0, sash: 1, split: 2, kraft: 3, window: 4, frame: 5, lid: 6, shell: 8, grill: 9 },
  prism: { foil: 0, soft: 1 },
  pouch: { print: 0, clear: 1, plaid: 2 },
  cloth: { plain: 0, stripes: 1, denim: 2, floral: 3, quilted: 4 },
  drum: { gloss: 0, floral: 1, steel: 2, bowl: 3 },
  ball: { basketball: 0, plush: 1, apple: 2 },
  tin: { print: 0 },
  roll: { rug: 0 },
} as const;

export interface Style {
  /** Main colour. */
  base: string;
  /** Second colour: bands, lids, caps. */
  accent: string;
  /** Lettering colour. */
  ink: string;
  /** Invented label name, or none. */
  mark?: string | undefined;
  pattern?: number | undefined;
}

export interface Part {
  family: Family;
  /** Min and max corners in the canonical item frame (cells). */
  min: readonly [number, number, number];
  max: readonly [number, number, number];
  base: string;
  accent: string;
  ink: string;
  /** Index into MARKS, or -1. */
  mark: number;
  pattern: number;
}

export interface Look {
  parts: readonly Part[];
  /** Representative colour, for the held item preview. */
  base: string;
}

type Box3 = readonly [x0: number, y0: number, z0: number, x1: number, y1: number, z1: number];

interface Spec {
  family: Family;
  box: Box3;
  /** Split the box into nx × ny × nz parts. */
  n?: readonly [number, number, number];
  /** Shrink each part toward its centre by this many cells per side. */
  inset?: number;
  /** One style, or several cycled across the parts. */
  style: Style | readonly Style[];
}

/** Every invented label name, in atlas order. */
export const MARKS: string[] = [];

function markIndex(name: string | undefined): number {
  if (!name) return -1;
  let i = MARKS.indexOf(name);
  if (i < 0) i = MARKS.push(name) - 1;
  return i;
}

function build(specs: readonly Spec[]): Look {
  const parts: Part[] = [];
  for (const s of specs) {
    const [nx, ny, nz] = s.n ?? [1, 1, 1];
    const [x0, y0, z0, x1, y1, z1] = s.box;
    const sx = (x1 - x0) / nx;
    const sy = (y1 - y0) / ny;
    const sz = (z1 - z0) / nz;
    const styles = Array.isArray(s.style) ? (s.style as readonly Style[]) : [s.style as Style];
    const pad = s.inset ?? 0;
    let k = 0;
    for (let iy = 0; iy < ny; iy++)
      for (let iz = 0; iz < nz; iz++)
        for (let ix = 0; ix < nx; ix++) {
          const st = styles[k++ % styles.length]!;
          parts.push({
            family: s.family,
            min: [x0 + ix * sx + pad, y0 + iy * sy, z0 + iz * sz + pad],
            max: [x0 + (ix + 1) * sx - pad, y0 + (iy + 1) * sy, z0 + (iz + 1) * sz - pad],
            base: st.base,
            accent: st.accent,
            ink: st.ink,
            mark: markIndex(st.mark),
            pattern: st.pattern ?? 0,
          });
        }
  }
  const first = Array.isArray(specs[0]!.style) ? (specs[0]!.style as readonly Style[])[0]! : (specs[0]!.style as Style);
  return { parts, base: first.base };
}

/** The whole w × h × d block as one part, or split n ways. */
const whole = (id: string): Box3 => {
  const c = catalogById(id);
  return [0, 0, 0, c.w, c.h, c.d];
};

const s = (base: string, accent: string, ink: string, mark?: string, pattern?: number): Style => ({ base, accent, ink, mark, pattern });

const DEFS: Record<string, (id: string) => Spec[]> = {
  // ---- Staples
  "luncheon-meat-3": (id) => [{ family: "tin", box: whole(id), n: [3, 1, 1], inset: 0.03, style: s("#1f4fa0", "#f2c230", "#ffffff", "ULAM AGAD") }],
  "corned-beef-3": (id) => [{ family: "can", box: whole(id), n: [3, 1, 1], style: s("#c8202b", "#e8c25a", "#ffffff", "BAKA NAMAN") }],
  "luncheon-meat-1": (id) => [{ family: "tin", box: whole(id), inset: 0.03, style: s("#1f4fa0", "#f2c230", "#ffffff", "ULAM AGAD") }],
  "coffee-jar-2": (id) => [{ family: "jar", box: whole(id), n: [2, 1, 1], style: s("#3a2414", "#c0262d", "#ffffff", "GISING NA", P.jar.filled) }],
  "milk-can": (id) => [{ family: "can", box: whole(id), style: s("#f4f1ea", "#2457a6", "#2457a6", "TANGKAD", P.can.twoTone) }],
  "toothpaste-3": (id) => [{ family: "carton", box: whole(id), n: [1, 3, 1], style: s("#d22630", "#ffffff", "#ffffff", "SMILE PO", P.carton.band) }],
  "bath-soap-6": (id) => [{ family: "carton", box: whole(id), n: [3, 1, 2], inset: 0.02, style: s("#f6f6f2", "#2f7fd0", "#2f7fd0", "BANGO ULI", P.carton.band) }],
  "lotion-2": (id) => [{ family: "bottle", box: whole(id), n: [2, 1, 1], style: s("#f7f4ef", "#3b6fc2", "#2c4f8f", "KINIS") }],
  vitamins: (id) => [{ family: "bottle", box: whole(id), n: [3, 1, 1], style: s("#f08a24", "#ffffff", "#ffffff", "SIGLA PA") }],
  // Squeeze bottle: flat oval body (thinner front to back), flip-top cap.
  shampoo: () => [{ family: "flask", box: [0.12, 0, 0.24, 0.88, 2, 0.76], style: s("#2f8f4e", "#f4f4ee", "#ffffff", "BANLAW") }],
  "sardines-4": (id) => [{ family: "tin", box: whole(id), n: [1, 2, 2], inset: 0.03, style: s("#d3262c", "#f6c83c", "#ffffff", "TIPID ULAM") }],
  "tuna-6": (id) => [{ family: "can", box: whole(id), n: [3, 1, 2], style: s("#1d5fa8", "#f4cf3a", "#ffffff", "TUNA-TUNAY") }],
  "vienna-sausage-6": (id) => [{ family: "can", box: whole(id), n: [3, 1, 2], style: s("#c62a22", "#f3e2b8", "#ffffff", "PULUTAN") }],
  "peanut-butter-2": (id) => [{ family: "jar", box: whole(id), n: [2, 1, 1], style: s("#b07a3c", "#d23a2a", "#ffffff", "MANI-MANI", P.jar.filled) }],
  "coffee-sachets": (id) => [{ family: "pouch", box: whole(id), style: s("#c4161c", "#f5c242", "#ffffff", "KAPE TAYO", P.pouch.print) }],
  "choco-drink-tin": (id) => [{ family: "can", box: whole(id), style: s("#1f7a3a", "#6b3a1e", "#ffffff", "SIGE TAKBO") }],
  "deodorant-3": (id) => [{ family: "bottle", box: whole(id), n: [3, 1, 1], style: s("#e9f0f8", "#1f4e9a", "#1f4e9a", "KILI-KILI OK") }],
  "baby-powder-2": (id) => [{ family: "bottle", box: whole(id), n: [2, 1, 1], style: s("#fbf7f2", "#f3a5b8", "#d45b7c", "BEBE BANGO") }],
  "pancake-mix": (id) => [{ family: "carton", box: whole(id), style: s("#f5c43a", "#d9412b", "#ffffff", "HOTKEYK", P.carton.sash) }],
  "cooking-oil": (id) => [{ family: "bottle", box: whole(id), style: s("#e9b83a", "#2e7d32", "#2e7d32", "GISA GISA", P.bottle.clear) }],
  "hand-sanitizer": (id) => [{ family: "bottle", box: whole(id), style: s("#bfe3f2", "#1d6fb8", "#1d6fb8", "HUGAS KAMAY", P.bottle.clear) }],
  sponges: (id) => [{ family: "pouch", box: whole(id), style: s("#f2d23c", "#3f9a4a", "#3f9a4a", "KUSKOS LANG", P.pouch.clear) }],
  oatmeal: (id) => [{ family: "can", box: whole(id), style: s("#c42a2a", "#f3ead8", "#ffffff", "OATSKI", P.can.twoTone) }],
  "choco-spread": (id) => [{ family: "jar", box: whole(id), style: s("#4a2515", "#f4f0e8", "#c8202b", "PALAMAN KING", P.jar.filled) }],
  "fruit-cocktail-2": (id) => [{ family: "can", box: whole(id), n: [2, 1, 1], style: s("#2f7d3a", "#f2c94c", "#ffffff", "SALU-SALO") }],

  // ---- Comfort
  "triangle-chocolate": (id) => [{ family: "prism", box: whole(id), style: s("#e7c35a", "#c4262e", "#c4262e", "TRIYANGGULO") }],
  "cookie-tin": (id) => [{ family: "can", box: whole(id), style: s("#1e4f9a", "#e8c76a", "#f6efe0", "SEWING KIT?", P.can.printedLid) }],
  "instant-noodles": (id) => [{ family: "pouch", box: whole(id), n: [2, 3, 2], style: s("#e2541f", "#f6c431", "#ffffff", "PANCIT AGAD", P.pouch.print) }],
  "towel-set": (id) => [
    {
      family: "cloth",
      box: whole(id),
      n: [1, 3, 1],
      style: [s("#8fc6d8", "#ffffff", "#ffffff", undefined, P.cloth.stripes), s("#f2c6a8", "#ffffff", "#ffffff", undefined, P.cloth.stripes), s("#b9d99a", "#ffffff", "#ffffff", undefined, P.cloth.stripes)],
    },
  ],
  "rubber-shoes": (id) => [{ family: "carton", box: whole(id), style: s("#e8742a", "#2a2421", "#ffffff", "PORMA", P.carton.lid) }],
  jacket: (id) => [{ family: "cloth", box: whole(id), style: s("#263c63", "#1a2a47", "#ffffff", undefined, P.cloth.quilted) }],
  "chocolate-bag": (id) => [{ family: "pouch", box: whole(id), style: s("#5a2a82", "#e1b94f", "#e1b94f", "AGAWAN", P.pouch.print) }],
  "gummy-bag": (id) => [{ family: "pouch", box: whole(id), style: s("#f5c518", "#d8262f", "#d8262f", "KULIT", P.pouch.print) }],
  bedsheets: (id) => [{ family: "cloth", box: whole(id), n: [1, 2, 1], style: s("#f3d9e4", "#d4628a", "#ffffff", undefined, P.cloth.floral) }],
  "tshirt-pack": (id) => [
    { family: "cloth", box: whole(id), n: [1, 2, 1], style: [s("#f2f2f0", "#d8d8d4", "#ffffff"), s("#a9adb3", "#8d9197", "#ffffff")] },
  ],
  jeans: (id) => [{ family: "cloth", box: whole(id), n: [1, 2, 1], style: s("#2d4f80", "#c9a14a", "#ffffff", undefined, P.cloth.denim) }],
  "nuts-tin": (id) => [{ family: "can", box: whole(id), style: s("#1f5fa0", "#e64a2e", "#ffffff", "KUTKUTIN", P.can.printedLid) }],
  "toy-robot": (id) => [{ family: "carton", box: whole(id), style: s("#d33b2c", "#f7c844", "#ffffff", "BAKAL BOY", P.carton.window) }],
  slippers: (id) => [{ family: "pouch", box: whole(id), style: s("#2e7fd6", "#ffffff", "#ffffff", undefined, P.pouch.clear) }],
  "perfume-set": (id) => [{ family: "carton", box: whole(id), style: s("#1b1b1d", "#d8b45a", "#d8b45a", "AMOY ABROAD", P.carton.split) }],
  "canned-ham": (id) => [{ family: "tin", box: whole(id), inset: 0.04, style: s("#b8202a", "#e5c06a", "#ffffff", "HAMON PASKO") }],
  "shoulder-bag": (id) => [{ family: "carton", box: whole(id), style: s("#c99a63", "#5a3b22", "#5a3b22", "PANG-MALL", P.carton.lid) }],

  // ---- Awkward
  "rice-cooker": (id) => [{ family: "drum", box: whole(id), style: s("#f7f3ea", "#c9372c", "#c9372c", "SAING MASTER", P.drum.floral) }],
  basketball: (id) => [{ family: "ball", box: whole(id), style: s("#d9692a", "#1d1410", "#1d1410", undefined, P.ball.basketball) }],
  "electric-fan": (id) => [{ family: "carton", box: whole(id), style: s("#2b78c4", "#ffffff", "#ffffff", "PURO HANGIN", P.carton.band) }],
  comforter: (id) => [{ family: "cloth", box: whole(id), n: [1, 2, 1], style: s("#e9d3a8", "#b98a4a", "#ffffff", undefined, P.cloth.quilted) }],
  kettle: (id) => [{ family: "drum", box: whole(id), style: s("#d4d7dc", "#222225", "#222225", undefined, P.drum.steel) }],
  "stand-mixer": () => [
    { family: "carton", box: [0, 0, 0, 3, 0.45, 3], style: s("#9fd3c7", "#9fd3c7", "#ffffff", undefined, P.carton.shell) },
    { family: "drum", box: [1.0, 0.45, 0.6, 2.8, 1.9, 2.4], style: s("#d4d7dc", "#d4d7dc", "#222225", undefined, P.drum.bowl) },
    { family: "carton", box: [0.15, 0.45, 1.05, 0.95, 2.35, 1.95], style: s("#9fd3c7", "#9fd3c7", "#ffffff", undefined, P.carton.shell) },
    { family: "carton", box: [0.15, 2.25, 0.95, 2.75, 3, 2.05], style: s("#9fd3c7", "#9fd3c7", "#ffffff", undefined, P.carton.shell) },
  ],
  "toaster-oven": (id) => [{ family: "carton", box: whole(id), style: s("#2a2a2c", "#9a9a9a", "#d8d8d8", undefined, P.carton.window) }],
  "air-pot": (id) => [{ family: "drum", box: whole(id), style: s("#f4efe6", "#d1465a", "#d1465a", "INIT ULO", P.drum.floral) }],
  "shoe-rack": (id) => [{ family: "carton", box: whole(id), style: s("#b98a5a", "#2b2018", "#2b2018", "BUUIN MO", P.carton.kraft) }],
  blender: () => [
    { family: "carton", box: [0, 0, 0, 2, 0.9, 2], style: s("#2b2b2e", "#c9ccd1", "#ffffff", undefined, P.carton.shell) },
    { family: "jar", box: [0.2, 0.9, 0.2, 1.8, 3, 1.8], style: s("#cfe6ea", "#1e1e20", "#ffffff", undefined, P.jar.empty) },
  ],
  "electric-grill": (id) => [{ family: "carton", box: whole(id), style: s("#1f1f21", "#6a6a6e", "#ffffff", undefined, P.carton.grill) }],
  "throw-pillows": (id) => [
    { family: "pouch", box: whole(id), n: [1, 2, 1], style: [s("#d9a62e", "#ffffff", "#ffffff", undefined, P.pouch.clear), s("#2f8f8a", "#ffffff", "#ffffff", undefined, P.pouch.clear)] },
  ],

  // ---- Wildcards
  "karaoke-set": (id) => [{ family: "carton", box: whole(id), style: s("#141418", "#ff3fa4", "#3ff0ff", "BIRIT QUEEN", P.carton.split) }],
  "family-photo": (id) => [{ family: "carton", box: whole(id), style: s("#7a4a24", "#e9d9b8", "#ffffff", undefined, P.carton.frame) }],
  "barangay-bag": (id) => [{ family: "pouch", box: whole(id), style: s("#c8323a", "#2a4f9a", "#f4f1ea", undefined, P.pouch.plaid) }],
  "jumbo-triangle-chocolate": (id) => [{ family: "prism", box: whole(id), style: s("#e7c35a", "#c4262e", "#c4262e", "TRIYANGGULO") }],
  "lechon-plushie": () => [
    { family: "ball", box: [0, 0, 0, 2.7, 1.8, 2], style: s("#a8521f", "#e9a35a", "#2a1a10", undefined, P.ball.plush) },
    // Ears, and the apple in its mouth.
    { family: "prism", box: [1.85, 1.45, 0.45, 2.25, 2, 0.85], style: s("#8f4419", "#8f4419", "#ffffff", undefined, P.prism.soft) },
    { family: "prism", box: [1.85, 1.45, 1.15, 2.25, 2, 1.55], style: s("#8f4419", "#8f4419", "#ffffff", undefined, P.prism.soft) },
    { family: "ball", box: [2.5, 0.65, 0.75, 3, 1.15, 1.25], style: s("#d0302a", "#7a1a16", "#ffffff", undefined, P.ball.apple) },
  ],
  "toilet-paper-24": (id) => [{ family: "can", box: whole(id), n: [4, 2, 3], style: s("#fbfaf6", "#e9e6dc", "#ffffff", undefined, P.can.roll) }],

  // ---- Dubai (local)
  "dates-box": (id) => [{ family: "carton", box: whole(id), style: s("#5a2e1a", "#d8b45a", "#d8b45a", "TAMIS DATES", P.carton.lid) }],
  pistachios: (id) => [{ family: "pouch", box: whole(id), style: s("#7fa04a", "#f4efe0", "#ffffff", "PISTA PISTA", P.pouch.print) }],
  "cardamom-coffee-2": (id) => [{ family: "can", box: whole(id), n: [2, 1, 1], style: s("#2d5a4a", "#d8b45a", "#f4efe0", "GAHWA PO", P.can.twoTone) }],
  "tea-glasses": (id) => [{ family: "carton", box: whole(id), style: s("#8a1f2a", "#e9c46a", "#e9c46a", "TSAA MUNA", P.carton.window) }],
  "oud-perfume": (id) => [{ family: "carton", box: whole(id), style: s("#2a1a3a", "#d8b45a", "#d8b45a", "BANGO ARABIA", P.carton.split) }],
  "camel-milk-chocolate": (id) => [{ family: "carton", box: whole(id), style: s("#c79a5a", "#3a2414", "#3a2414", "KAMELYO", P.carton.band) }],
  "jewelry-box": (id) => [{ family: "carton", box: whole(id), inset: 0.08, style: s("#7a1426", "#e0b84a", "#ffffff", undefined, P.carton.lid) }],
  // Brass base, glass body, domed brass top.
  "brass-lantern": () => [
    { family: "carton", box: [0, 0, 0, 2, 0.3, 2], style: s("#b8893a", "#b8893a", "#ffffff", undefined, P.carton.shell) },
    { family: "jar", box: [0.25, 0.3, 0.25, 1.75, 2.35, 1.75], style: s("#e8d8a8", "#b8893a", "#ffffff", undefined, P.jar.empty) },
    { family: "drum", box: [0.35, 2.35, 0.35, 1.65, 3, 1.65], style: s("#b8893a", "#c89a48", "#ffffff", undefined, P.drum.gloss) },
  ],
  "rolled-rug": (id) => [{ family: "roll", box: whole(id), style: s("#8a2a2a", "#e0b060", "#f2e8d2", undefined, P.roll.rug) }],
  // Body, hump, neck and head, in a row along x.
  "camel-plushie": () => [
    { family: "ball", box: [0, 0.2, 0.25, 1.9, 1.5, 1.75], style: s("#c8955a", "#8a5a2a", "#2a1a10", undefined, P.ball.plush) },
    { family: "ball", box: [0.45, 1.05, 0.55, 1.45, 1.9, 1.45], style: s("#c8955a", "#8a5a2a", "#2a1a10", undefined, P.ball.plush) },
    { family: "ball", box: [1.6, 0.8, 0.7, 2.3, 1.7, 1.3], style: s("#c8955a", "#8a5a2a", "#2a1a10", undefined, P.ball.plush) },
    { family: "ball", box: [2.15, 1.3, 0.65, 3, 2, 1.35], style: s("#c8955a", "#8a5a2a", "#2a1a10", undefined, P.ball.plush) },
    // Four stubby legs.
    { family: "can", box: [0.2, 0, 0.35, 0.6, 0.5, 0.75], style: s("#b8854a", "#b8854a", "#ffffff", undefined, P.can.twoTone) },
    { family: "can", box: [0.2, 0, 1.25, 0.6, 0.5, 1.65], style: s("#b8854a", "#b8854a", "#ffffff", undefined, P.can.twoTone) },
    { family: "can", box: [1.3, 0, 0.35, 1.7, 0.5, 0.75], style: s("#b8854a", "#b8854a", "#ffffff", undefined, P.can.twoTone) },
    { family: "can", box: [1.3, 0, 1.25, 1.7, 0.5, 1.65], style: s("#b8854a", "#b8854a", "#ffffff", undefined, P.can.twoTone) },
  ],


  // ---- Milan (local)
  "chocolate-bars-10": (id) => [{ family: "carton", box: whole(id), n: [1, 2, 1], style: s("#5a2a1a", "#e8d4a0", "#e8d4a0", "TSOKOLATE", P.carton.sash) }],
  "olive-oil-tin": (id) => [{ family: "tin", box: whole(id), inset: 0.04, style: s("#3f6b2a", "#e0c050", "#f4efe0", "OLIBO") }],
  "dried-pasta-5": (id) => [{ family: "pouch", box: whole(id), n: [1, 1, 2], style: s("#f4e2b0", "#2a56a0", "#2a56a0", "PASTA NA", P.pouch.clear) }],
  "butter-biscuits": (id) => [{ family: "carton", box: whole(id), style: s("#f2e4c4", "#b8202a", "#b8202a", "BISKWIT", P.carton.band) }],
  "hard-cheese": (id) => [{ family: "pouch", box: whole(id), style: s("#f0c84a", "#e8d8a0", "#ffffff", undefined, P.pouch.clear) }],
  "wool-scarves-3": (id) => [
    { family: "cloth", box: whole(id), n: [1, 3, 1], style: [s("#a8262e", "#7a1a20", "#ffffff"), s("#8d9197", "#6a6e74", "#ffffff"), s("#263c63", "#1a2a47", "#ffffff")] },
  ],
  "moka-pot": (id) => [{ family: "drum", box: whole(id), style: s("#c9ccd1", "#222225", "#222225", undefined, P.drum.steel) }],
  "winter-boots": (id) => [{ family: "carton", box: whole(id), style: s("#6a4a2a", "#2a2018", "#f4efe0", "LAMIG PROOF", P.carton.lid) }],
  "souvenir-mugs-6": (id) => [{ family: "carton", box: whole(id), style: s("#c8a878", "#2a2018", "#2a2018", "MARUPOK", P.carton.kraft) }],
  "tower-model": () => [
    { family: "carton", box: [0, 0, 0, 2, 0.4, 2], style: s("#e8e0cc", "#e8e0cc", "#ffffff", undefined, P.carton.shell) },
    { family: "carton", box: [0.4, 0.4, 0.4, 1.6, 3, 1.6], style: s("#e8e0cc", "#e8e0cc", "#ffffff", undefined, P.carton.shell) },
    { family: "carton", box: [0.6, 3, 0.6, 1.4, 4.4, 1.4], style: s("#e8e0cc", "#e8e0cc", "#ffffff", undefined, P.carton.shell) },
    { family: "carton", box: [0.75, 4.4, 0.75, 1.25, 5, 1.25], style: s("#e8e0cc", "#e8e0cc", "#ffffff", undefined, P.carton.shell) },
  ],

  // ---- Tokyo (local)
  "cup-noodles-12": (id) => [{ family: "can", box: whole(id), n: [3, 2, 2], style: s("#f4f1ea", "#d2262f", "#d2262f", "HIGOP NA", P.can.twoTone) }],
  "rice-crackers": (id) => [{ family: "can", box: whole(id), style: s("#b8202a", "#e8c76a", "#f6efe0", "MALUTONG", P.can.printedLid) }],
  "green-tea-3": (id) => [{ family: "can", box: whole(id), n: [3, 1, 1], style: s("#3f7a3a", "#e8e0c0", "#f4efe0", "BERDE TSAA") }],
  "curry-roux-6": (id) => [{ family: "carton", box: whole(id), n: [3, 1, 2], inset: 0.02, style: s("#e8b42a", "#b8202a", "#b8202a", "KARI-KARI", P.carton.band) }],
  "matcha-cookies": (id) => [{ family: "carton", box: whole(id), style: s("#7aa04a", "#f4efe0", "#f4efe0", "BERDENG KUKI", P.carton.sash) }],
  "bento-set": (id) => [{ family: "carton", box: whole(id), style: s("#1f1f22", "#b8202a", "#ffffff", undefined, P.carton.lid) }],
  "mascot-plushie": (id) => [{ family: "ball", box: whole(id), style: s("#f4f0e8", "#e05a6a", "#2a1a10", undefined, P.ball.plush) }],
  "fancy-rice-cooker": (id) => [{ family: "drum", box: whole(id), style: s("#f2f2f0", "#2a2a2e", "#2a2a2e", "SAING PRO", P.drum.gloss) }],
  "heated-table-blanket": (id) => [{ family: "cloth", box: whole(id), n: [1, 2, 1], style: s("#c84a3a", "#7a2a20", "#ffffff", undefined, P.cloth.quilted) }],
  "waving-cat": () => [
    { family: "ball", box: [0, 0, 0, 2, 1.9, 2], style: s("#f8f4ec", "#d8262f", "#2a1a10", undefined, P.ball.plush) },
    { family: "ball", box: [0.3, 1.8, 0.3, 1.7, 2.85, 1.7], style: s("#f8f4ec", "#d8262f", "#2a1a10", undefined, P.ball.plush) },
    // Ears, and the raised paw.
    { family: "prism", box: [0.4, 2.6, 0.8, 0.8, 3, 1.2], style: s("#f8f4ec", "#f8f4ec", "#ffffff", undefined, P.prism.soft) },
    { family: "prism", box: [1.2, 2.6, 0.8, 1.6, 3, 1.2], style: s("#f8f4ec", "#f8f4ec", "#ffffff", undefined, P.prism.soft) },
    { family: "ball", box: [1.6, 1.6, 0.7, 2, 2.2, 1.3], style: s("#f8f4ec", "#d8262f", "#2a1a10", undefined, P.ball.plush) },
  ],

  // ---- Los Angeles (local)
  "protein-tub": (id) => [{ family: "drum", box: whole(id), style: s("#1f1f22", "#e8c030", "#e8c030", "BUFF NA", P.drum.gloss) }],
  "beef-jerky-4": (id) => [{ family: "pouch", box: whole(id), n: [2, 1, 2], style: s("#7a3a1a", "#e8a030", "#f4efe0", "TAPA-TAPA", P.pouch.print) }],
  "mac-cheese-12": (id) => [{ family: "carton", box: whole(id), n: [3, 2, 2], inset: 0.02, style: s("#2a5ab8", "#f2c230", "#f2c230", "MAC N KESO", P.carton.band) }],
  "nuts-jug": (id) => [{ family: "jar", box: whole(id), style: s("#c89a5a", "#1f4fa0", "#ffffff", "MANI JUMBO", P.jar.filled) }],
  "college-hoodie": (id) => [{ family: "cloth", box: whole(id), style: s("#8a1f2a", "#e8e0cc", "#ffffff") }],
  "pb-cups-bag": (id) => [{ family: "pouch", box: whole(id), style: s("#f08a24", "#4a2515", "#4a2515", "MANI TSOKO", P.pouch.print) }],
  "pain-relief-bottle": (id) => [{ family: "bottle", box: whole(id), style: s("#f4f1ea", "#c4262e", "#c4262e", "SAKIT ULO") }],
  "air-fryer": (id) => [{ family: "drum", box: whole(id), style: s("#2a2a2c", "#9a9a9a", "#ffffff", undefined, P.drum.gloss) }],
  // Base plate, water tank at the back, hood over a glass carafe at the front.
  "coffee-maker": () => [
    { family: "carton", box: [0, 0, 0, 2, 0.35, 2], style: s("#2b2b2e", "#c9ccd1", "#ffffff", undefined, P.carton.shell) },
    { family: "carton", box: [0, 0.35, 0, 2, 3, 0.75], style: s("#2b2b2e", "#c9ccd1", "#ffffff", undefined, P.carton.shell) },
    { family: "carton", box: [0, 2.45, 0.75, 2, 3, 1.85], style: s("#2b2b2e", "#c9ccd1", "#ffffff", undefined, P.carton.shell) },
    { family: "jar", box: [0.4, 0.35, 0.8, 1.6, 2.0, 2], style: s("#4a2a18", "#1e1e20", "#ffffff", undefined, P.jar.empty) },
  ],

  "giant-teddy": (id) => [{ family: "pouch", box: whole(id), style: s("#a8723a", "#ffffff", "#ffffff", undefined, P.pouch.clear) }],
};

const LOOKS = new Map<string, Look>();
for (const item of CATALOG) {
  const def = DEFS[item.id];
  if (def) LOOKS.set(item.id, build(def(item.id)));
}

/** Items the catalog has but no look covers (the tests keep this empty). */
export function missingLooks(): string[] {
  return CATALOG.filter((c) => !LOOKS.has(c.id)).map((c) => c.id);
}

const FALLBACK: Look = { parts: [], base: "#c9b79c" };

export function lookOf(itemId: string): Look {
  const l = LOOKS.get(itemId);
  if (l) return l;
  const c = catalogById(itemId);
  return build([{ family: "carton", box: [0, 0, 0, c.w, c.h, c.d], style: s(FALLBACK.base, "#8a7556", "#ffffff") }]);
}
