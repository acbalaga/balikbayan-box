/**
 * Where the OFW is packing. Each run's location comes from its seed, so the
 * Worker's replay picks the same one with no change to the token or the log.
 */

import { Rng, deriveSeed } from "./prng.ts";

export type LocationId = "dubai" | "milan" | "tokyo" | "la";

export interface Location {
  readonly id: LocationId;
  /** Shown on the note, HUD and result card. */
  readonly city: string;
  /** For copy that talks about the region rather than the city. */
  readonly region: string;
}

export const LOCATIONS: readonly Location[] = Object.freeze([
  { id: "dubai", city: "Dubai", region: "Middle East" },
  { id: "milan", city: "Milan", region: "Europe" },
  { id: "tokyo", city: "Tokyo", region: "Japan" },
  { id: "la", city: "Los Angeles", region: "US" },
]);

export const LOCATION_IDS: readonly LocationId[] = Object.freeze(LOCATIONS.map((l) => l.id));

const TAG_LOCATION = 0x4c4f4341; // "LOCA"

/** The run's location, from its seed. Even across the four. */
export function locationOf(seed: number): LocationId {
  return LOCATIONS[new Rng(deriveSeed(seed, TAG_LOCATION)).int(LOCATIONS.length)]!.id;
}

export function locationById(id: LocationId): Location {
  const l = LOCATIONS.find((x) => x.id === id);
  if (!l) throw new RangeError(`unknown location ${id}`);
  return l;
}

export function isLocationId(v: unknown): v is LocationId {
  return typeof v === "string" && (LOCATION_IDS as readonly string[]).includes(v);
}
