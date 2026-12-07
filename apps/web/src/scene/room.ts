/**
 * The OFW's room: floor, back wall, and a low sun through a window behind and
 * to the left of the box. Four presets, one per city (Stage 4b), chosen by the
 * run's location. A rented place, not a postcard: what tells the cities apart
 * is the floor, the light, and the shadow the window throws across the box.
 *
 * The window is never drawn. Its frame and bars live on a layer only the sun's
 * shadow camera renders, so they cut the light into a patterned patch on the
 * floor, the box and the items, exactly where real shadows would fall.
 */
import {
  BoxGeometry,
  Color,
  HemisphereLight,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  Object3D,
  PlaneGeometry,
  Quaternion,
  Scene,
  SpotLight,
  Vector3,
  type Material,
} from "three";
import { BOX_H, type LocationId } from "@balikbayan/core";
import { carpetFloorMaterial, herringboneFloorMaterial, paintedWallMaterial, tatamiFloorMaterial, tileFloorMaterial } from "./materials.ts";

/** Shadow-only layer for the window frame and bars. */
export const OCCLUDER_LAYER = 1;

/**
 * Where the sun comes from (unit vector toward it): the camera side, a little
 * left, about 58° up. From this side only the see-through front wall (which
 * casts no shadow) stands between the sun and the packing, so the patterned
 * light falls into the box instead of the back wall shading it. The same in
 * every room, so the dust beam and the framing never move.
 */
export const SUN_DIR = new Vector3(-0.27, 0.85, 0.45).normalize();
/** Distance from the box to the (invisible) window along the sun's rays. */
const WINDOW_DIST = 22;
const SUN_DIST = 46;
const WALL_Z = -12;

/** Window opening, perpendicular to the rays: wide enough to light the whole box. */
const OPEN_W = 12;
const OPEN_H = 10;
/** Frame band width, wider than the light cone around the opening. */
const FRAME = 16;
const MAX_BARS = 64;

/** One bar of a window: centre and size in the window plane, and its tilt in radians. */
export type Bar = readonly [x: number, y: number, w: number, h: number, angle?: number];

export interface RoomPreset {
  readonly floor: () => Material;
  readonly wall: () => Material;
  readonly background: string;
  readonly sunColor: string;
  readonly sunIntensity: number;
  readonly skyColor: string;
  readonly groundColor: string;
  readonly skyIntensity: number;
  /** The window's bars inside the opening (the frame is added for every room). */
  readonly bars: () => Bar[];
}

/** Diagonal lattice screen over a plain aluminium window. */
function lattice(): Bar[] {
  const bars: Bar[] = [];
  const pitch = 1.7;
  for (let k = -8; k <= 8; k++) {
    for (const a of [Math.PI / 4, -Math.PI / 4]) {
      // Offset each bar along the normal to its direction.
      const nx = -Math.sin(a);
      const ny = Math.cos(a);
      bars.push([nx * k * pitch, ny * k * pitch, 20, 0.32, a]);
    }
  }
  bars.push([0, 0, 0.5, OPEN_H]); // the window's own centre mullion
  return bars;
}

/** Casement window: two leaves, three panes each. */
function casement(): Bar[] {
  return [
    [0, 0, 0.7, OPEN_H],
    [0, OPEN_H / 6, OPEN_W, 0.45],
    [0, -OPEN_H / 6, OPEN_W, 0.45],
  ];
}

/** Shoji: a fine grid of thin bars. */
function shoji(): Bar[] {
  const bars: Bar[] = [];
  for (let x = -OPEN_W / 2 + 2; x < OPEN_W / 2 - 0.01; x += 2) bars.push([x, 0, 0.2, OPEN_H]);
  for (let y = -OPEN_H / 2 + 1.25; y < OPEN_H / 2 - 0.01; y += 1.25) bars.push([0, y, OPEN_W, 0.2]);
  return bars;
}

/** Horizontal mini blinds, half open. */
function blinds(): Bar[] {
  const n = 18;
  const pitch = OPEN_H / n;
  return Array.from({ length: n }, (_, i): Bar => [0, -OPEN_H / 2 + pitch * (i + 0.5), OPEN_W, pitch * 0.5]);
}

export const ROOMS: Readonly<Record<LocationId, RoomPreset>> = {
  dubai: {
    floor: tileFloorMaterial,
    wall: () => paintedWallMaterial("dubai", "#ece4d6", "#f4f0e8"),
    background: "#4a3a2a",
    sunColor: "#fff0d2",
    sunIntensity: 5.0,
    skyColor: "#fff3e0",
    groundColor: "#8a7056",
    skyIntensity: 1.5,
    bars: lattice,
  },
  milan: {
    floor: herringboneFloorMaterial,
    wall: () => paintedWallMaterial("milan", "#e6ddc8", "#f2eee6"),
    background: "#3a3028",
    sunColor: "#ffd9b0",
    sunIntensity: 3.8,
    skyColor: "#e4ebf5",
    groundColor: "#6a5038",
    skyIntensity: 1.6,
    bars: casement,
  },
  tokyo: {
    floor: tatamiFloorMaterial,
    wall: () => paintedWallMaterial("tokyo", "#ece6d8", "#6a4a2e"),
    background: "#34302a",
    // Through paper: softer and whiter, with more room light.
    sunColor: "#fff6e8",
    sunIntensity: 3.2,
    skyColor: "#f2efe6",
    groundColor: "#7a704a",
    skyIntensity: 1.9,
    bars: shoji,
  },
  la: {
    floor: carpetFloorMaterial,
    wall: () => paintedWallMaterial("la", "#f0ece4", "#f6f4ef"),
    background: "#3c3026",
    sunColor: "#ffc684",
    sunIntensity: 4.6,
    skyColor: "#ffe6c8",
    groundColor: "#7a5a3e",
    skyIntensity: 1.5,
    bars: blinds,
  },
};

export interface Room {
  sun: SpotLight;
  sky: HemisphereLight;
  location: LocationId;
  setLocation(id: LocationId): void;
  /** Shadow map size; the low-power controller can lower it. */
  setShadowSize(px: number): void;
}

export function buildRoom(scene: Scene, start: LocationId): Room {
  const floor = new Mesh(new PlaneGeometry(90, 90));
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -0.06;
  floor.receiveShadow = true;
  scene.add(floor);

  const wall = new Mesh(new PlaneGeometry(90, 30));
  wall.position.set(0, 15 - 0.06, WALL_Z);
  wall.receiveShadow = true;
  scene.add(wall);

  const sky = new HemisphereLight("#ffffff", "#000000", 1);
  scene.add(sky);

  // The sun: a far spotlight with no falloff, so its rays are close to parallel
  // and its cone keeps light from spilling across the whole room.
  const target = new Object3D();
  target.position.set(0, BOX_H * 0.45, 0);
  scene.add(target);
  const sun = new SpotLight("#ffffff", 1, 0, 0.36, 0.22, 0);
  sun.position.copy(target.position).addScaledVector(SUN_DIR, SUN_DIST);
  sun.target = target;
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.camera.near = 20;
  sun.shadow.camera.far = 70;
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.03;
  sun.shadow.camera.layers.enable(OCCLUDER_LAYER);
  scene.add(sun);

  const win = new WindowOccluder(target.position);
  scene.add(win.mesh);

  const floors = new Map<LocationId, Material>();
  const walls = new Map<LocationId, Material>();

  const room: Room = {
    sun,
    sky,
    location: start,
    setLocation(id: LocationId) {
      const p = ROOMS[id];
      if (!floors.has(id)) floors.set(id, p.floor());
      if (!walls.has(id)) walls.set(id, p.wall());
      floor.material = floors.get(id)!;
      wall.material = walls.get(id)!;
      scene.background = new Color(p.background);
      sun.color.set(p.sunColor);
      sun.intensity = p.sunIntensity;
      sky.color.set(p.skyColor);
      sky.groundColor.set(p.groundColor);
      sky.intensity = p.skyIntensity;
      win.set(p.bars());
      room.location = id;
    },
    setShadowSize(px: number) {
      if (sun.shadow.mapSize.x === px) return;
      sun.shadow.mapSize.set(px, px);
      sun.shadow.map?.dispose();
      sun.shadow.map = null;
    },
  };
  room.setLocation(start);
  return room;
}

/**
 * The window: a frame around the opening plus the room's bars, square to the
 * sun's rays, partway between the sun and the box. Shadow-only.
 */
class WindowOccluder {
  readonly mesh: InstancedMesh;
  private readonly centre: Vector3;
  private readonly ax: Vector3;
  private readonly ay: Vector3;
  private readonly q: Quaternion;

  constructor(aim: Vector3) {
    this.centre = aim.clone().addScaledVector(SUN_DIR, WINDOW_DIST);
    // Local frame: z along the rays, x level with the floor, y "up" in the window.
    this.ax = new Vector3(0, 1, 0).cross(SUN_DIR).normalize();
    this.ay = SUN_DIR.clone().cross(this.ax).normalize();
    this.q = new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(this.ax, this.ay, SUN_DIR));
    this.mesh = new InstancedMesh(new BoxGeometry(1, 1, 0.2), new MeshBasicMaterial({ color: "#000000" }), MAX_BARS);
    this.mesh.castShadow = true;
    this.mesh.frustumCulled = false;
    this.mesh.layers.set(OCCLUDER_LAYER);
  }

  set(bars: readonly Bar[]): void {
    const frame: Bar[] = [
      [0, OPEN_H / 2 + FRAME / 2, OPEN_W + 2 * FRAME, FRAME],
      [0, -OPEN_H / 2 - FRAME / 2, OPEN_W + 2 * FRAME, FRAME],
      [-OPEN_W / 2 - FRAME / 2, 0, FRAME, OPEN_H],
      [OPEN_W / 2 + FRAME / 2, 0, FRAME, OPEN_H],
    ];
    const all = [...frame, ...bars].slice(0, MAX_BARS);
    const m = new Matrix4();
    const tilt = new Quaternion();
    all.forEach(([x, y, w, h, a = 0], i) => {
      const at = this.centre.clone().addScaledVector(this.ax, x).addScaledVector(this.ay, y);
      tilt.setFromAxisAngle(new Vector3(0, 0, 1), a);
      m.compose(at, this.q.clone().multiply(tilt), new Vector3(w, h, 1));
      this.mesh.setMatrixAt(i, m);
    });
    this.mesh.count = all.length;
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
