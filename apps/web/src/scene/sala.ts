/**
 * The sala: varnished plank floor, back wall, and a low late-afternoon sun
 * coming through a jalousie window behind and to the left of the box.
 *
 * The window is never drawn. Its frame and slats live on a layer only the
 * sun's shadow camera renders, so they cut the light into a slatted patch on
 * the floor, the box and the items, exactly where real shadows would fall.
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
} from "three";
import { BOX_H } from "@balikbayan/core";
import { plasterMaterial, woodFloorMaterial } from "./materials.ts";

/** Shadow-only layer for the window frame and slats. */
export const OCCLUDER_LAYER = 1;

/**
 * Where the sun comes from (unit vector toward it): the camera side, a little
 * left, about 58° up. From this side only the see-through front wall (which
 * casts no shadow) stands between the sun and the packing, so the slatted
 * light falls into the box instead of the back wall shading it.
 */
export const SUN_DIR = new Vector3(-0.27, 0.85, 0.45).normalize();
/** Distance from the box to the (invisible) window along the sun's rays. */
const WINDOW_DIST = 22;
const SUN_DIST = 46;
const WALL_Z = -12;

export interface Sala {
  sun: SpotLight;
  sky: HemisphereLight;
  /** Shadow map size; the low-power controller (milestone 3) can lower it. */
  setShadowSize(px: number): void;
}

export function buildSala(scene: Scene): Sala {
  scene.background = new Color("#3b2a1e");

  const floor = new Mesh(new PlaneGeometry(90, 90), woodFloorMaterial());
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -0.06;
  floor.receiveShadow = true;
  scene.add(floor);

  const wall = new Mesh(new PlaneGeometry(90, 30), plasterMaterial());
  wall.position.set(0, 15 - 0.06, WALL_Z);
  wall.receiveShadow = true;
  scene.add(wall);

  // Room light: warm bounce from the floor, cooler from the ceiling side.
  // The sala is in shade apart from the sun patch, so this sets the mood.
  const sky = new HemisphereLight("#ffe9cc", "#7a4a2c", 1.6);
  scene.add(sky);

  // The sun: a far spotlight with no falloff, so its rays are close to parallel
  // and its cone keeps light from spilling across the whole room.
  const target = new Object3D();
  target.position.set(0, BOX_H * 0.45, 0);
  scene.add(target);
  const sun = new SpotLight("#ffd6a0", 4.2, 0, 0.36, 0.22, 0);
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

  scene.add(jalousie(target.position));

  return {
    sun,
    sky,
    setShadowSize(px: number) {
      if (sun.shadow.mapSize.x === px) return;
      sun.shadow.mapSize.set(px, px);
      sun.shadow.map?.dispose();
      sun.shadow.map = null;
    },
  };
}

/**
 * A window frame with horizontal slats, square to the sun's rays, partway
 * between the sun and the box. Shadow-only (see OCCLUDER_LAYER).
 */
function jalousie(aim: Vector3): InstancedMesh {
  const centre = aim.clone().addScaledVector(SUN_DIR, WINDOW_DIST);
  // Local frame: z along the rays, x level with the floor, y "up" in the window.
  const ax = new Vector3(0, 1, 0).cross(SUN_DIR).normalize();
  const ay = SUN_DIR.clone().cross(ax).normalize();
  const q = new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(ax, ay, SUN_DIR));
  // Opening (perpendicular to the rays): wide enough to light the whole box.
  const OPEN_W = 12;
  const OPEN_H = 10;
  const FRAME = 16; // frame band width, wider than the light cone around the opening
  const SLATS = 7;
  const pitch = OPEN_H / SLATS;
  const slatH = pitch * 0.34;

  const parts: [x: number, y: number, w: number, h: number][] = [
    [0, OPEN_H / 2 + FRAME / 2, OPEN_W + 2 * FRAME, FRAME],
    [0, -OPEN_H / 2 - FRAME / 2, OPEN_W + 2 * FRAME, FRAME],
    [-OPEN_W / 2 - FRAME / 2, 0, FRAME, OPEN_H],
    [OPEN_W / 2 + FRAME / 2, 0, FRAME, OPEN_H],
    // A centre mullion, as most jalousie windows have two banks of louvers.
    [0, 0, 0.35, OPEN_H],
  ];
  for (let i = 0; i < SLATS; i++) parts.push([0, -OPEN_H / 2 + pitch * (i + 0.5), OPEN_W, slatH]);

  const mesh = new InstancedMesh(new BoxGeometry(1, 1, 0.2), new MeshBasicMaterial({ color: "#000000" }), parts.length);
  const m = new Matrix4();
  parts.forEach(([x, y, w, h], i) => {
    const at = centre.clone().addScaledVector(ax, x).addScaledVector(ay, y);
    m.compose(at, q, new Vector3(w, h, 1));
    mesh.setMatrixAt(i, m);
  });
  mesh.castShadow = true;
  mesh.frustumCulled = false;
  mesh.layers.set(OCCLUDER_LAYER);
  return mesh;
}
