/**
 * The item catalog. Every name is generic: no real brands, logos or packaging.
 * Sizes are in cells of the 8 x 6 x 8 box grid (w = x, d = z, h = y).
 * Grams are the base weight before the seeded ±10% variation.
 * `draw` is the relative draw weight within the tier.
 * `tip` marks items that may be laid on their side.
 * `location` is null for the shared pasalubong core; local items belong to
 * one overseas location and only show up in that location's piles.
 */

import type { LocationId } from "./location.ts";

export type Tier = "staple" | "comfort" | "awkward" | "wildcard";

export interface CatalogItem {
  readonly id: string;
  readonly name: string;
  readonly tier: Tier;
  readonly w: number;
  readonly d: number;
  readonly h: number;
  readonly grams: number;
  readonly tip: boolean;
  readonly draw: number;
  readonly location: LocationId | null;
}

/** Share of a pile by item count, as integer weights. */
export const TIER_SHARE: Readonly<Record<Tier, number>> = {
  staple: 55,
  comfort: 25,
  awkward: 15,
  wildcard: 5,
};

export const TIERS: readonly Tier[] = ["staple", "comfort", "awkward", "wildcard"];

type Row = [id: string, name: string, w: number, d: number, h: number, grams: number, tip: boolean, draw?: number];

function rows(tier: Tier, list: Row[], location: LocationId | null = null): CatalogItem[] {
  return list.map(([id, name, w, d, h, grams, tip, draw = 10]) => ({ id, name, tier, w, d, h, grams, tip, draw, location }));
}

/** About 10 local items per location, across all four tiers. */
function local(location: LocationId, byTier: Record<Tier, Row[]>): CatalogItem[] {
  return TIERS.flatMap((tier) => rows(tier, byTier[tier], location));
}

export const CATALOG: readonly CatalogItem[] = Object.freeze([
  ...rows("staple", [
    ["luncheon-meat-3", "Luncheon meat, 3-pack", 3, 1, 1, 1020, true],
    ["corned-beef-3", "Corned beef, 3-pack", 3, 1, 1, 780, true],
    ["luncheon-meat-1", "Luncheon meat, single can", 1, 1, 1, 340, false, 4],
    ["coffee-jar-2", "Instant coffee, 2 jars", 2, 1, 2, 840, true],
    ["milk-can", "Powdered milk, big can", 2, 2, 2, 1200, false],
    ["toothpaste-3", "Toothpaste, 3-pack", 3, 1, 1, 420, true],
    ["bath-soap-6", "Bath soap, 6-pack", 2, 2, 1, 720, true],
    ["lotion-2", "Lotion, 2 pump bottles", 2, 1, 2, 900, true],
    ["vitamins", "Vitamins, 3 bottles", 3, 1, 1, 450, true],
    ["shampoo", "Shampoo, family size", 1, 1, 2, 560, true],
    ["sardines-4", "Sardines, 4-pack", 2, 2, 1, 480, true],
    ["tuna-6", "Canned tuna, 6-pack", 3, 2, 1, 900, true],
    ["vienna-sausage-6", "Vienna sausage, 6-pack", 3, 2, 1, 780, true],
    ["peanut-butter-2", "Peanut butter, 2 jars", 2, 1, 1, 700, true],
    ["coffee-sachets", "3-in-1 coffee sachets, big bag", 3, 2, 1, 600, true],
    ["choco-drink-tin", "Chocolate drink powder tin", 1, 1, 2, 480, false],
    ["deodorant-3", "Deodorant, 3-pack", 3, 1, 1, 300, true],
    ["baby-powder-2", "Baby powder, 2-pack", 2, 1, 2, 700, true],
    ["pancake-mix", "Pancake mix, box", 2, 1, 2, 700, true],
    ["cooking-oil", "Cooking oil, bottle", 1, 1, 3, 850, false],
    ["hand-sanitizer", "Hand sanitizer", 1, 1, 1, 260, false, 6],
    ["sponges", "Dish sponges, 10-pack", 2, 2, 1, 120, true],
    ["oatmeal", "Oatmeal canister", 2, 2, 2, 600, false],
    ["choco-spread", "Chocolate spread jar", 1, 1, 1, 400, false, 6],
    ["fruit-cocktail-2", "Fruit cocktail, 2 cans", 2, 1, 1, 850, true],
  ]),
  ...rows("comfort", [
    ["triangle-chocolate", "Triangle chocolate bar", 4, 1, 1, 400, true],
    ["cookie-tin", "Butter cookies tin", 3, 3, 1, 700, false],
    ["instant-noodles", "Instant noodles, 12-pack", 3, 2, 2, 900, true],
    ["towel-set", "Bath towel set", 3, 2, 2, 900, true],
    ["rubber-shoes", "Rubber shoes, boxed", 3, 2, 1, 850, true],
    ["jacket", "Puffer jacket, folded", 4, 3, 1, 900, true],
    ["chocolate-bag", "Assorted chocolates, family bag", 3, 2, 1, 700, true],
    ["gummy-bag", "Gummy candy, big bag", 2, 2, 1, 450, true],
    ["bedsheets", "Bedsheet set", 3, 2, 2, 1100, true],
    ["tshirt-pack", "Plain t-shirts, 5-pack", 3, 2, 1, 750, true],
    ["jeans", "Jeans, 2 pairs", 3, 2, 1, 950, true],
    ["nuts-tin", "Mixed nuts tin", 2, 2, 1, 700, false],
    ["toy-robot", "Toy robot, boxed", 2, 2, 2, 650, true],
    ["slippers", "Slippers, 4 pairs", 3, 1, 1, 450, true],
    ["perfume-set", "Perfume gift set", 2, 2, 1, 600, true],
    ["canned-ham", "Canned ham", 2, 2, 1, 1100, false],
    ["shoulder-bag", "Shoulder bag, boxed", 3, 2, 2, 800, true],
  ]),
  ...rows("awkward", [
    ["rice-cooker", "Rice cooker", 3, 3, 3, 2400, false],
    ["basketball", "Basketball", 3, 3, 3, 620, false],
    ["electric-fan", "Stand fan, boxed", 4, 2, 4, 2600, true],
    ["comforter", "Comforter, folded", 4, 3, 2, 1800, true],
    ["kettle", "Electric kettle", 2, 2, 2, 1100, false],
    ["stand-mixer", "Stand mixer", 3, 3, 3, 3000, false],
    ["toaster-oven", "Toaster oven", 4, 3, 2, 2600, false],
    ["air-pot", "Air pot", 2, 2, 3, 1700, false],
    ["shoe-rack", "Shoe rack, flat-pack", 5, 1, 2, 1800, true],
    ["blender", "Blender", 2, 2, 3, 1900, false],
    ["electric-grill", "Electric grill", 4, 3, 1, 2000, true],
    ["throw-pillows", "Throw pillows, vacuum-packed", 3, 3, 2, 900, true],
  ]),
  ...rows("wildcard", [
    ["karaoke-set", "Karaoke mic set", 3, 2, 2, 1600, true],
    ["family-photo", "Framed family photo", 4, 1, 3, 1500, true],
    ["barangay-bag", "Pasalubong for the whole barangay", 4, 4, 2, 3500, false],
    ["jumbo-triangle-chocolate", "Jumbo triangle chocolate", 6, 1, 1, 1200, true],
    ["lechon-plushie", "Lechon plushie", 3, 2, 2, 450, false],
    ["toilet-paper-24", "Toilet paper, 24 rolls", 4, 3, 2, 1100, true],
  ]),
  ...local("dubai", {
    staple: [
      ["dates-box", "Dates, gift box", 3, 2, 1, 1000, true],
      ["pistachios", "Pistachios, big bag", 2, 2, 1, 800, true],
      ["cardamom-coffee-2", "Cardamom coffee, 2 tins", 2, 1, 2, 500, true],
    ],
    comfort: [
      ["tea-glasses", "Tea glass set", 3, 2, 1, 900, false],
      ["oud-perfume", "Oud perfume set", 2, 2, 1, 700, true],
      ["camel-milk-chocolate", "Camel milk chocolate", 3, 1, 1, 300, true],
      ["jewelry-box", "Gold-look jewelry box", 1, 1, 1, 300, false, 6],
    ],
    awkward: [
      ["brass-lantern", "Brass lantern", 2, 2, 3, 1400, false],
      ["rolled-rug", "Rolled rug", 6, 2, 2, 3000, true],
    ],
    wildcard: [["camel-plushie", "Camel plushie", 3, 2, 2, 500, false]],
  }),
  ...local("milan", {
    staple: [
      ["chocolate-bars-10", "Chocolate bars, 10-pack", 3, 2, 1, 1000, true],
      ["olive-oil-tin", "Olive oil tin", 1, 1, 3, 1000, false],
      ["dried-pasta-5", "Dried pasta, 5 bags", 3, 2, 1, 2500, true],
      ["butter-biscuits", "Butter biscuits, box", 3, 2, 1, 500, true],
    ],
    comfort: [
      ["hard-cheese", "Hard cheese, vacuum-packed", 2, 1, 1, 1000, true],
      ["wool-scarves-3", "Wool scarves, 3", 3, 2, 1, 450, true],
      ["moka-pot", "Stovetop coffee pot", 1, 1, 2, 600, false],
    ],
    awkward: [
      ["winter-boots", "Winter boots, boxed", 3, 2, 2, 1600, true],
      ["souvenir-mugs-6", "Souvenir mugs, 6", 3, 2, 2, 2000, true],
    ],
    wildcard: [["tower-model", "Landmark tower model", 2, 2, 5, 800, true]],
  }),
  ...local("tokyo", {
    staple: [
      ["cup-noodles-12", "Cup noodles, 12", 3, 2, 2, 1000, true],
      ["rice-crackers", "Rice crackers tin", 2, 2, 1, 500, false],
      ["green-tea-3", "Green tea, 3 tins", 3, 1, 1, 400, true],
      ["curry-roux-6", "Curry roux, 6 boxes", 3, 2, 1, 1300, true],
    ],
    comfort: [
      ["matcha-cookies", "Matcha cookies, box", 3, 2, 1, 500, true],
      ["bento-set", "Bento box set", 2, 2, 1, 600, true],
      ["mascot-plushie", "Mascot plushie", 2, 2, 2, 300, false],
    ],
    awkward: [
      ["fancy-rice-cooker", "Fancy rice cooker", 3, 3, 3, 4000, false],
      ["heated-table-blanket", "Heated table blanket", 4, 3, 2, 2500, true],
    ],
    wildcard: [["waving-cat", "Waving cat figure", 2, 2, 3, 1200, false]],
  }),
  ...local("la", {
    staple: [
      ["protein-tub", "Protein powder tub", 2, 2, 2, 2300, false],
      ["beef-jerky-4", "Beef jerky, 4 bags", 2, 2, 1, 450, true],
      ["mac-cheese-12", "Mac and cheese, 12 boxes", 3, 2, 2, 2500, true],
      ["nuts-jug", "Mixed nuts, warehouse jug", 2, 2, 2, 1100, false],
    ],
    comfort: [
      ["college-hoodie", "Hoodie, college-style", 3, 2, 1, 700, true],
      ["pb-cups-bag", "Peanut butter cups, bulk bag", 3, 2, 1, 1300, true],
      ["pain-relief-bottle", "Pain relief tablets, giant bottle", 1, 1, 1, 400, false, 6],
    ],
    awkward: [
      ["air-fryer", "Air fryer", 3, 3, 3, 4500, false],
      ["coffee-maker", "Coffee maker", 2, 2, 3, 2000, false],
    ],
    wildcard: [["giant-teddy", "Giant teddy bear, vacuum-packed", 4, 3, 2, 1200, true]],
  }),
]);

/** Items a run at this location can draw: the shared core plus its own local items. */
export function catalogFor(location: LocationId): readonly CatalogItem[] {
  return CATALOG.filter((i) => i.location === null || i.location === location);
}

const BY_ID = new Map(CATALOG.map((item) => [item.id, item]));

export function catalogById(id: string): CatalogItem {
  const item = BY_ID.get(id);
  if (!item) throw new RangeError(`unknown catalog item ${id}`);
  return item;
}

export function hasCatalogItem(id: string): boolean {
  return BY_ID.has(id);
}

export function volumeOf(item: CatalogItem): number {
  return item.w * item.d * item.h;
}
