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
  const closed = { sides: 1, lids: 1, tape: 1, glint: 0, dial: true, needle: 1, stamp: 1, banner: true };
  const half = { ...closed, sides: 0.5, lids: 0.3, tape: 0, stamp: 0 };

  it.each([
    ["open", null],
    ["closing", half],
    ["sealed and stamped", closed],
  ] as const)("no wall, flap or decal reaches into the packing space (%s)", async (_, pose) => {
    const { buildBox } = await import("../src/scene/box.ts");
    const rig = buildBox();
    rig.setSeal(pose);
    const box = rig.group;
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

  it("sealed, the flaps cover the whole top and the long flaps lie over the side flaps", async () => {
    const { buildBox } = await import("../src/scene/box.ts");
    const rig = buildBox();
    rig.setSeal(closed);
    rig.group.updateMatrixWorld(true);
    const flaps: Box3[] = [];
    rig.group.traverse((o) => {
      if (!(o instanceof Mesh) || !o.visible) return;
      const b = new Box3().setFromObject(o, true);
      if (b.min.y >= BOX_H - 0.01 && b.max.y - b.min.y < 0.5) flaps.push(b);
    });
    // Every point of the opening lies under some flap (allowing the taped seam).
    for (let x = -BOX_W / 2 + 0.25; x < BOX_W / 2; x += 0.5)
      for (let z = -BOX_D / 2 + 0.25; z < BOX_D / 2; z += 0.5)
        expect(flaps.some((b) => b.min.x <= x && x <= b.max.x && b.min.z <= z && z <= b.max.z), `${x},${z}`).toBe(true);
    const lowest = (pred: (b: Box3) => boolean) => Math.min(...flaps.filter(pred).map((b) => b.min.y));
    // Side flaps span z across the box, long flaps span x.
    const sideBottom = lowest((b) => b.max.z - b.min.z > BOX_D - 0.1 && b.max.x - b.min.x < BOX_W / 2 + 0.5);
    const lidBottom = lowest((b) => b.max.x - b.min.x > BOX_W && b.max.z - b.min.z < BOX_D / 2 + 0.5);
    expect(lidBottom).toBeGreaterThanOrEqual(sideBottom + 0.1);
  });
});
