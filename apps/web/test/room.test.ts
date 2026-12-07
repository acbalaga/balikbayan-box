import { describe, expect, it } from "vitest";
import { InstancedMesh, Mesh, Scene } from "three";
import { LOCATION_IDS } from "@balikbayan/core";
import { OCCLUDER_LAYER, ROOMS, buildRoom } from "../src/scene/room.ts";

const occluder = (scene: Scene) => scene.children.find((c): c is InstancedMesh => c instanceof InstancedMesh)!;

describe("rooms", () => {
  it("every city has a room preset", () => {
    for (const id of LOCATION_IDS) expect(ROOMS[id], id).toBeDefined();
  });

  it("each window fits the occluder's instance budget and has bars of its own", () => {
    for (const id of LOCATION_IDS) {
      const bars = ROOMS[id].bars();
      expect(bars.length, id).toBeGreaterThan(0);
      expect(bars.length + 4, id).toBeLessThanOrEqual(64);
      for (const [, , w, h] of bars) {
        expect(w, id).toBeGreaterThan(0);
        expect(h, id).toBeGreaterThan(0);
      }
    }
    const patterns = new Set(LOCATION_IDS.map((id) => JSON.stringify(ROOMS[id].bars())));
    expect(patterns.size).toBe(LOCATION_IDS.length);
  });

  it("switches city in place: same meshes, new floor, light and window", () => {
    const scene = new Scene();
    const room = buildRoom(scene, "dubai");
    const meshes = scene.children.filter((c) => c instanceof Mesh).length;
    const floor = scene.children.find((c): c is Mesh => c instanceof Mesh && !(c instanceof InstancedMesh))!;
    const seen = new Set<unknown>();
    for (const id of LOCATION_IDS) {
      room.setLocation(id);
      expect(room.location).toBe(id);
      expect(room.sun.intensity).toBe(ROOMS[id].sunIntensity);
      expect(occluder(scene).count).toBe(ROOMS[id].bars().length + 4);
      seen.add(floor.material);
    }
    expect(seen.size).toBe(LOCATION_IDS.length);
    expect(scene.children.filter((c) => c instanceof Mesh).length).toBe(meshes);
  });

  it("keeps the window shadow-only", () => {
    const scene = new Scene();
    buildRoom(scene, "tokyo");
    const w = occluder(scene);
    expect(w.layers.mask).toBe(1 << OCCLUDER_LAYER);
    expect(w.castShadow).toBe(true);
  });
});
