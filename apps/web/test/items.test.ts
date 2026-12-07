import { describe, expect, it } from "vitest";
import { Box3, Vector3 } from "three";
import { BOX_D, BOX_W, CATALOG, orientedDims, type Rot } from "@balikbayan/core";
import { FAMILIES, MARKS, lookOf, missingLooks } from "../src/scene/items/looks.ts";
import { familyGeometry } from "../src/scene/items/geometry.ts";
import { inferPose, itemToWorld, partMatrix } from "../src/scene/items/pose.ts";
import { BRANDS } from "./brands.ts";

const EPS = 1e-6;

describe("item looks", () => {
  it("every catalog item has a look", () => {
    expect(missingLooks()).toEqual([]);
  });

  it("every part sits inside its item's grid block", () => {
    for (const c of CATALOG) {
      const parts = lookOf(c.id).parts;
      expect(parts.length, c.id).toBeGreaterThan(0);
      for (const p of parts) {
        const size = [c.w, c.h, c.d];
        for (let a = 0; a < 3; a++) {
          expect(p.min[a]!, `${c.id} axis ${a}`).toBeGreaterThanOrEqual(-EPS);
          expect(p.max[a]!, `${c.id} axis ${a}`).toBeLessThanOrEqual(size[a]! + EPS);
          expect(p.max[a]! - p.min[a]!, `${c.id} axis ${a}`).toBeGreaterThan(0.05);
        }
      }
    }
  });

  it("round shapes get square footprints, so cans and balls aren't squashed into ovals", () => {
    for (const c of CATALOG)
      for (const p of lookOf(c.id).parts) {
        if (!["can", "jar", "bottle", "drum"].includes(p.family)) continue;
        const w = p.max[0] - p.min[0];
        const d = p.max[2] - p.min[2];
        expect(Math.abs(w - d), `${c.id} ${p.family} ${w} x ${d}`).toBeLessThan(0.01);
      }
  });

  it("rolls get round ends", () => {
    for (const c of CATALOG)
      for (const p of lookOf(c.id).parts) {
        if (p.family !== "roll") continue;
        const h = p.max[1] - p.min[1];
        const d = p.max[2] - p.min[2];
        expect(Math.abs(h - d), `${c.id} roll ${h} x ${d}`).toBeLessThan(0.01);
      }
  });

  it("label names are invented: no real brand in any of them", () => {
    expect(MARKS.length).toBeGreaterThan(20);
    for (const m of MARKS) for (const b of BRANDS) expect(m.toLowerCase(), m).not.toMatch(new RegExp(`\\b${b}\\b`));
  });

  it("label names fit the label atlas", () => {
    expect(MARKS.length).toBeLessThanOrEqual(64);
    for (const m of MARKS) expect(m.length, m).toBeLessThanOrEqual(12);
  });
});

describe("family meshes", () => {
  it("each family fits the unit cube", () => {
    for (const f of FAMILIES) {
      const g = familyGeometry(f);
      g.computeBoundingBox();
      const b = g.boundingBox!;
      for (const v of [b.min.x, b.min.y, b.min.z]) expect(v, f).toBeGreaterThanOrEqual(-0.5 - 1e-4);
      for (const v of [b.max.x, b.max.y, b.max.z]) expect(v, f).toBeLessThanOrEqual(0.5 + 1e-4);
      // ...and nearly fills it, so items don't look shrunken in their blocks.
      expect(b.max.y - b.min.y, f).toBeGreaterThan(0.95);
    }
  });
});

describe("item pose", () => {
  it("every orientation puts every part inside the placed block", () => {
    for (const c of CATALOG)
      for (const tip of c.tip ? [false, true] : [false])
        for (const rot of [0, 1, 2, 3] as Rot[]) {
          const dims = orientedDims(c, rot, tip);
          const p = { x: 0, y: 0, z: 0, dims };
          const m = itemToWorld(c, p, { rot, tip }, 1);
          const block = new Box3(new Vector3(-BOX_W / 2, 0, -BOX_D / 2), new Vector3(-BOX_W / 2 + dims.w, dims.h, -BOX_D / 2 + dims.d)).expandByScalar(1e-6);
          const all = new Box3();
          for (const part of lookOf(c.id).parts) {
            const pm = partMatrix(part.min, part.max);
            for (const cx of [-0.5, 0.5])
              for (const cy of [-0.5, 0.5])
                for (const cz of [-0.5, 0.5]) {
                  const v = new Vector3(cx, cy, cz).applyMatrix4(pm).applyMatrix4(m);
                  expect(block.containsPoint(v), `${c.id} rot ${rot} tip ${tip}`).toBe(true);
                  all.expandByPoint(v);
                }
          }
        }
  });

  it("a tipped item shows its label side up", () => {
    const c = CATALOG.find((i) => i.id === "pancake-mix")!;
    const dims = orientedDims(c, 0, true);
    const m = itemToWorld(c, { x: 0, y: 0, z: 0, dims }, { rot: 0, tip: true }, 1);
    const front = new Vector3(0, 0, 1).transformDirection(m);
    expect(front.y).toBeCloseTo(1);
  });

  it("infers a pose that matches the placed size", () => {
    for (const c of CATALOG)
      for (const tip of c.tip ? [false, true] : [false])
        for (const rot of [0, 1] as Rot[]) {
          const dims = orientedDims(c, rot, tip);
          const pose = inferPose(c, dims);
          expect(orientedDims(c, pose.rot, pose.tip), c.id).toEqual(dims);
        }
  });
});

describe("item layer", () => {
  it("draws the whole pile with one mesh per family, so draw calls don't grow with items", async () => {
    const { ItemLayer } = await import("../src/scene/items/instanced.ts");
    const { Texture } = await import("three");
    const layer = new ItemLayer(new Texture(), true);
    // Each family costs one draw plus one shadow draw: 2 × 10 on top of the room and box (~29).
    expect(layer.meshes().length).toBe(FAMILIES.length);
    expect(29 + 2 * layer.meshes().length).toBeLessThan(100);
  });
});
