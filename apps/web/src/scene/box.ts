/**
 * The balikbayan box: corrugated walls around the 8 × 6 × 8 grid, open flaps
 * and a marker address on the front.
 *
 * Readability first: the back and side walls are solid (the camera looks into
 * the box past them), the front wall is see-through so low layers stay visible,
 * and a solid strip along its top keeps the rim readable.
 */
import {
  BoxGeometry,
  BufferGeometry,
  CanvasTexture,
  Float32BufferAttribute,
  Group,
  LineBasicMaterial,
  LineSegments,
  Mesh,
  MeshStandardMaterial,
  PlaneGeometry,
  SRGBColorSpace,
} from "three";
import { BOX_D, BOX_H, BOX_W } from "@balikbayan/core";
import { cardboardMaterial } from "./materials.ts";

/** Wall thickness in cells. */
const T = 0.14;
/** Flap length: flaps meet in the middle when closed. */
const FLAP = BOX_D / 2;
/** How far below horizontal the open flaps droop (radians). */
const DROOP = 0.33;
/**
 * The front wall and front flap are see-through enough to read the low
 * layers, solid enough to look like cardboard (Fred: 0.3 too thin, 0.8 too
 * hard to see). The landing ghost's outline draws on top of everything.
 */
const FRONT_OPACITY = 0.5;

export function buildBox(): Group {
  const g = new Group();
  const solid = cardboardMaterial();
  const front = cardboardMaterial({ opacity: FRONT_OPACITY });
  const flapMat = cardboardMaterial({ tear: 1, length: FLAP });
  const frontFlapMat = cardboardMaterial({ tear: 1, length: FLAP, opacity: FRONT_OPACITY });

  const add = (geo: BufferGeometry, mat: MeshStandardMaterial, x: number, y: number, z: number) => {
    const m = new Mesh(geo, mat);
    m.position.set(x, y, z);
    m.castShadow = mat.opacity === 1;
    m.receiveShadow = true;
    g.add(m);
    return m;
  };

  // Bottom, flush under the grid floor.
  add(new BoxGeometry(BOX_W + 2 * T, 0.08, BOX_D + 2 * T), solid, 0, -0.04, 0);
  // Back and side walls.
  add(new BoxGeometry(BOX_W + 2 * T, BOX_H, T), solid, 0, BOX_H / 2, -BOX_D / 2 - T / 2);
  add(new BoxGeometry(T, BOX_H, BOX_D), solid, -BOX_W / 2 - T / 2, BOX_H / 2, 0);
  add(new BoxGeometry(T, BOX_H, BOX_D), solid, BOX_W / 2 + T / 2, BOX_H / 2, 0);
  // Front wall: see-through below a solid rim strip.
  const RIM = 0.3;
  add(new BoxGeometry(BOX_W + 2 * T, BOX_H - RIM, T), front, 0, (BOX_H - RIM) / 2, BOX_D / 2 + T / 2);
  add(new BoxGeometry(BOX_W + 2 * T, RIM, T), solid, 0, BOX_H - RIM / 2, BOX_D / 2 + T / 2);

  // Flaps, hinged on the outer top edge of each wall and opened outward.
  // Geometry runs from y = 0 (hinge) to y = FLAP (free, torn edge). The width
  // runs along the hinge: x for the front and back flaps (which rotate about
  // x), z for the side flaps (which rotate about z). Getting this wrong stands
  // a side flap up across the middle of the box.
  const flapGeo = (w: number, along: "x" | "z" = "x") => {
    const geo = along === "x" ? new BoxGeometry(w, FLAP, T * 0.8) : new BoxGeometry(T * 0.8, FLAP, w);
    geo.translate(0, FLAP / 2, 0);
    return geo;
  };
  const open = Math.PI / 2 + DROOP;
  const back = add(flapGeo(BOX_W + 2 * T), flapMat, 0, BOX_H, -BOX_D / 2 - T);
  back.rotation.x = -open;
  // The front flap hangs down outside the see-through wall, so it doesn't hide the top layer.
  const frontFlap = add(flapGeo(BOX_W + 2 * T), frontFlapMat, 0, BOX_H, BOX_D / 2 + T * 1.6);
  frontFlap.rotation.x = Math.PI - 0.12;
  const left = add(flapGeo(BOX_D, "z"), flapMat, -BOX_W / 2 - T, BOX_H, 0);
  left.rotation.z = open;
  const right = add(flapGeo(BOX_D, "z"), flapMat, BOX_W / 2 + T, BOX_H, 0);
  right.rotation.z = -open;

  // Faint cell grid on the bottom: helps aiming without looking like graph paper.
  const pts: number[] = [];
  const x0 = -BOX_W / 2;
  const z0 = -BOX_D / 2;
  for (let x = 0; x <= BOX_W; x++) pts.push(x0 + x, 0.012, z0, x0 + x, 0.012, z0 + BOX_D);
  for (let z = 0; z <= BOX_D; z++) pts.push(x0, 0.012, z0 + z, x0 + BOX_W, 0.012, z0 + z);
  const grid = new BufferGeometry();
  grid.setAttribute("position", new Float32BufferAttribute(pts, 3));
  g.add(new LineSegments(grid, new LineBasicMaterial({ color: "#5a3a20", transparent: true, opacity: 0.35 })));

  g.add(addressDecal());
  return g;
}

/**
 * Marker handwriting on the front wall, drawn once to a small canvas in the
 * note's handwriting font. Redrawn when the font finishes loading.
 */
function addressDecal(): Mesh {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 192;
  const tex = new CanvasTexture(canvas);
  tex.colorSpace = SRGBColorSpace;
  tex.anisotropy = 4;
  const draw = () => {
    const c = canvas.getContext("2d");
    if (!c) return;
    c.clearRect(0, 0, canvas.width, canvas.height);
    c.fillStyle = "#1d1712";
    c.save();
    c.translate(18, 20);
    c.rotate(-0.035);
    c.font = '400 66px "Kalam", "Comic Sans MS", cursive';
    c.fillText("FOR: NANAY", 0, 62);
    c.font = '400 42px "Kalam", "Comic Sans MS", cursive';
    c.fillText("Brgy. San Roque", 6, 128);
    c.restore();
    tex.needsUpdate = true;
  };
  draw();
  void document.fonts?.load('400 66px "Kalam"').then(draw, () => undefined);

  const w = 3.6;
  const mat = new MeshStandardMaterial({ map: tex, transparent: true, opacity: 0.85, roughness: 0.6, depthWrite: false });
  const decal = new Mesh(new PlaneGeometry(w, (w * canvas.height) / canvas.width), mat);
  decal.position.set(-BOX_W / 2 + w / 2 + 0.35, 1.25, BOX_D / 2 + T + 0.01);
  decal.receiveShadow = true;
  // Draw after the see-through front wall, or the wall's blend washes the marker out.
  decal.renderOrder = 1;
  return decal;
}
