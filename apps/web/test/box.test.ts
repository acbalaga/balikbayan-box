import { beforeAll, describe, expect, it } from "vitest";
import { Box3, Mesh, Vector3 } from "three";
import { BOX_D, BOX_H, BOX_W } from "@balikbayan/core";

// buildBox draws the address decal to a canvas; give it a stand-in in node.
beforeAll(() => {
  (globalThis as { document?: unknown }).document = {
    createElement: () => ({ width: 0, height: 0, getContext: () => null }),
  };
});

describe("cardboard box", () => {
  it("no wall, flap or decal reaches into the packing space", async () => {
    const { buildBox } = await import("../src/scene/box.ts");
    const box = buildBox();
    box.updateMatrixWorld(true);
    const eps = 1e-3;
    const inside = new Box3(
      new Vector3(-BOX_W / 2 + eps, eps, -BOX_D / 2 + eps),
      new Vector3(BOX_W / 2 - eps, BOX_H - eps, BOX_D / 2 - eps),
    );
    const meshes: Mesh[] = [];
    box.traverse((o) => {
      if (o instanceof Mesh) meshes.push(o);
    });
    expect(meshes.length).toBeGreaterThan(8);
    for (const m of meshes) {
      const b = new Box3().setFromObject(m, true);
      expect(b.intersectsBox(inside), `${m.geometry.type} at ${m.position.toArray().map((v) => v.toFixed(2))}`).toBe(false);
    }
  });
});
