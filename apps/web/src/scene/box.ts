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
  DoubleSide,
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
import { BOX_D, BOX_H, BOX_W, Rng } from "@balikbayan/core";
import { cardboardMaterial } from "./materials.ts";
import type { SealPose } from "./sequences.ts";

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

export interface BoxRig {
  group: Group;
  /** Pose the flaps, tape and stamp; null opens the box for a new run. */
  setSeal(pose: SealPose | null): void;
}

export function buildBox(): BoxRig {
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
  // The front flap hangs down outside the see-through wall, so it doesn't hide the top layer.
  const frontZ = BOX_D / 2 + T * 1.6;
  const frontFlap = add(flapGeo(BOX_W + 2 * T), frontFlapMat, 0, BOX_H, frontZ);
  const left = add(flapGeo(BOX_D, "z"), flapMat, -BOX_W / 2 - T, BOX_H, 0);
  const right = add(flapGeo(BOX_D, "z"), flapMat, BOX_W / 2 + T, BOX_H, 0);

  // Packing tape along the seam where the front and back flaps meet.
  const tapeLen = BOX_W + 2 * T + 0.1;
  const tape = new Mesh(new BoxGeometry(1, 0.02, 0.95).translate(0.5, 0, 0), tapeMaterial());
  tape.position.set(-tapeLen / 2, BOX_H + 0.245, 0);
  tape.receiveShadow = true;
  tape.visible = false;
  g.add(tape);
  const glint = (tape.material as MeshStandardMaterial).userData.glint as { value: number };

  // The counter's PASOK stamp, inked on the front flap.
  const stamp = stampDecal();
  stamp.position.set(-0.3, BOX_H + 0.245, BOX_D / 4);
  stamp.visible = false;
  g.add(stamp);
  const stampMat = stamp.material as MeshStandardMaterial;

  const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
  const setSeal = (p: SealPose | null) => {
    const sides = p?.sides ?? 0;
    const lids = p?.lids ?? 0;
    // Side flaps fold under, then the long flaps fold over them, a little higher.
    left.rotation.z = lerp(open, -Math.PI / 2, sides);
    right.rotation.z = lerp(-open, Math.PI / 2, sides);
    back.rotation.x = lerp(-open, Math.PI / 2, lids);
    frontFlap.rotation.x = lerp(Math.PI - 0.12, -Math.PI / 2, lids);
    // Closed, the front flap hinges on the wall like the others, and turns solid.
    frontFlap.position.z = lerp(frontZ, BOX_D / 2 + T, lids);
    // Raised by a flap's half-thickness so nothing dips into the packing space.
    left.position.y = right.position.y = BOX_H + 0.06 * sides;
    back.position.y = frontFlap.position.y = BOX_H + 0.175 * lids;
    // Sealed, the see-through front turns plain cardboard: it's a shut box now.
    frontFlapMat.opacity = front.opacity = lerp(FRONT_OPACITY, 1, lids);
    // Shut, they write depth again, or AO traces the hidden items onto the wall.
    frontFlapMat.depthWrite = front.depthWrite = lids >= 1;
    frontFlap.castShadow = lids > 0.5;

    const run = p?.tape ?? 0;
    tape.visible = run > 0;
    tape.scale.x = tapeLen * Math.max(run, 1e-3);
    glint.value = p?.glint ?? 0;

    const st = p?.stamp ?? 0;
    stamp.visible = st > 0;
    // Comes down from above and lands with a thump.
    const s = 1 + 0.7 * (1 - st) ** 2;
    stamp.scale.set(s, s, 1);
    stampMat.opacity = Math.min(1, st * 2.5) * 0.9;
  };
  setSeal(null);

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
  return { group: g, setSeal };
}

/**
 * Clear brown packing tape, glossy, with a glint that sweeps along it once
 * (uniform `glint`, 0..1). The geometry runs x = 0..1, scaled to the tape's run.
 */
function tapeMaterial(): MeshStandardMaterial {
  const mat = new MeshStandardMaterial({ color: "#b07a3c", roughness: 0.22, metalness: 0, transparent: true, opacity: 0.88 });
  const glint = { value: 0 };
  mat.userData.glint = glint;
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uGlint = glint;
    sh.vertexShader = "varying float vTapeX;\n" + sh.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\nvTapeX = position.x;");
    sh.fragmentShader =
      "uniform float uGlint;\nvarying float vTapeX;\n" +
      sh.fragmentShader.replace(
        "#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>
        float band = sin(3.14159 * uGlint) * smoothstep(0.09, 0.0, abs(vTapeX - uGlint));
        totalEmissiveRadiance += vec3(1.0, 0.92, 0.75) * band * 1.8;`,
      );
  };
  return mat;
}

/**
 * The PASOK stamp: stencil letters in a double frame, red ink with gaps where
 * the rubber missed the cardboard. Drawn once; the speckle is seeded, so every
 * box gets the same honest stamp.
 */
function stampDecal(): Mesh {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 224;
  const tex = new CanvasTexture(canvas);
  tex.colorSpace = SRGBColorSpace;
  tex.anisotropy = 4;
  const draw = () => {
    const c = canvas.getContext("2d");
    if (!c) return;
    const { width: w, height: h } = canvas;
    c.clearRect(0, 0, w, h);
    c.strokeStyle = c.fillStyle = "#b3261e";
    c.lineWidth = 12;
    c.strokeRect(10, 10, w - 20, h - 20);
    c.lineWidth = 4;
    c.strokeRect(30, 30, w - 60, h - 60);
    c.font = '800 150px "Big Shoulders Stencil Display", "Arial Narrow", sans-serif';
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillText("PASOK!", w / 2, h / 2 + 8, w - 90);
    // Worn ink: knock out specks and a few dry streaks.
    c.globalCompositeOperation = "destination-out";
    const rng = new Rng(0x9a50c);
    const rand = () => rng.nextU32() / 0x100000000;
    for (let i = 0; i < 260; i++) {
      c.globalAlpha = 0.4 + rand() * 0.6;
      c.beginPath();
      c.arc(rand() * w, rand() * h, 1 + rand() * 4, 0, Math.PI * 2);
      c.fill();
    }
    c.globalAlpha = 0.35;
    for (let i = 0; i < 5; i++) c.fillRect(0, rand() * h, w, 2 + rand() * 5);
    c.globalAlpha = 1;
    c.globalCompositeOperation = "source-over";
    tex.needsUpdate = true;
  };
  draw();
  void document.fonts?.load('800 150px "Big Shoulders Stencil Display"').then(draw, () => undefined);

  const w = 3.1;
  const mat = new MeshStandardMaterial({
    map: tex,
    transparent: true,
    roughness: 0.8,
    depthWrite: false,
    side: DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -2,
  });
  const decal = new Mesh(new PlaneGeometry(w, (w * canvas.height) / canvas.width), mat);
  decal.rotation.set(-Math.PI / 2, 0, 0.18);
  decal.receiveShadow = true;
  decal.renderOrder = 2;
  return decal;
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
