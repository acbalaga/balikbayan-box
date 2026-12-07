/**
 * One mesh per shape family, built from code once at startup. Every family
 * fits the unit cube centred on the origin (upright along y, label facing +z),
 * so an instance scaled to a part's box never pokes outside that box.
 */
import {
  BoxGeometry,
  BufferGeometry,
  ExtrudeGeometry,
  LatheGeometry,
  Shape,
  SphereGeometry,
  Vector2,
} from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import type { Family } from "./looks.ts";

const SEG = 24;

function lathe(profile: [r: number, y: number][]): BufferGeometry {
  return new LatheGeometry(
    profile.map(([r, y]) => new Vector2(r, y)),
    SEG,
  );
}

/** Can: straight body with rolled rims top and bottom. */
function can(): BufferGeometry {
  return lathe([
    [0, -0.5],
    [0.44, -0.5],
    [0.49, -0.47],
    [0.47, -0.43],
    [0.47, 0.43],
    [0.49, 0.47],
    [0.44, 0.5],
    [0, 0.5],
  ]);
}

/** Jar: round body, short shoulder, screw lid (the top 22%). */
function jar(): BufferGeometry {
  return lathe([
    [0, -0.5],
    [0.42, -0.5],
    [0.47, -0.45],
    [0.48, 0.15],
    [0.44, 0.25],
    [0.4, 0.28],
    [0.45, 0.29],
    [0.46, 0.33],
    [0.46, 0.47],
    [0.43, 0.5],
    [0, 0.5],
  ]);
}

/** Bottle: body, rounded shoulder, neck, cap (the top 14%). */
function bottle(): BufferGeometry {
  return lathe([
    [0, -0.5],
    [0.42, -0.5],
    [0.47, -0.44],
    [0.47, 0.05],
    [0.42, 0.17],
    [0.28, 0.27],
    [0.17, 0.32],
    [0.17, 0.36],
    [0.21, 0.36],
    [0.21, 0.5],
    [0, 0.5],
  ]);
}

/**
 * Squeeze bottle (shampoo): straight body, soft shoulder, a flip-top cap
 * about half as wide (the top 20%). Round here; its part box makes it an oval.
 */
function flask(): BufferGeometry {
  return lathe([
    [0, -0.5],
    [0.38, -0.5],
    [0.46, -0.47],
    [0.48, -0.4],
    [0.48, 0.1],
    [0.46, 0.2],
    [0.38, 0.25],
    [0.28, 0.28],
    [0.25, 0.29],
    [0.25, 0.295],
    [0.27, 0.3],
    [0.27, 0.45],
    [0.24, 0.485],
    [0.16, 0.5],
    [0, 0.5],
  ]);
}

/** Appliance drum: foot ring, round body, domed lid (above y = 0.2), knob. */
function drum(): BufferGeometry {
  return lathe([
    [0, -0.5],
    [0.4, -0.5],
    [0.42, -0.44],
    [0.47, -0.42],
    [0.49, -0.3],
    [0.49, 0.16],
    [0.47, 0.2],
    [0.48, 0.22],
    [0.44, 0.32],
    [0.32, 0.41],
    [0.14, 0.44],
    [0.1, 0.45],
    [0.1, 0.5],
    [0, 0.5],
  ]);
}

/** Flat tin: rounded-rectangle footprint, straight sides. */
function tin(): BufferGeometry {
  const r = 0.16;
  const h = 0.5;
  const shape = new Shape();
  shape.moveTo(-h + r, -h);
  shape.lineTo(h - r, -h);
  shape.quadraticCurveTo(h, -h, h, -h + r);
  shape.lineTo(h, h - r);
  shape.quadraticCurveTo(h, h, h - r, h);
  shape.lineTo(-h + r, h);
  shape.quadraticCurveTo(-h, h, -h, h - r);
  shape.lineTo(-h, -h + r);
  shape.quadraticCurveTo(-h, -h, -h + r, -h);
  const g = new ExtrudeGeometry(shape, { depth: 1, bevelEnabled: true, bevelThickness: 0.04, bevelSize: 0.03, bevelSegments: 2, curveSegments: 4 });
  // Extruded along z (with the bevel outside 0..1); stand it up along y and refit.
  g.rotateX(-Math.PI / 2);
  return fit(g);
}

/** Triangle bar: a triangular prism along x. */
function prism(): BufferGeometry {
  const shape = new Shape();
  shape.moveTo(-0.5, -0.5);
  shape.lineTo(0.5, -0.5);
  shape.lineTo(0, 0.5);
  shape.lineTo(-0.5, -0.5);
  const g = new ExtrudeGeometry(shape, { depth: 1, bevelEnabled: false });
  // Shape in x-y, extruded along z. Turn it so the triangle sits in z-y and the length runs along x.
  g.rotateY(Math.PI / 2);
  return fit(g);
}

/** Pouch: a flat bottom and a puffy top that thins to crimped seals at the ends. */
function pouch(): BufferGeometry {
  const g = new BoxGeometry(1, 1, 1, 12, 3, 8);
  const p = g.getAttribute("position");
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const y = p.getY(i);
    const z = p.getZ(i);
    const ex = Math.pow(Math.abs(2 * x), 5);
    const ez = Math.pow(Math.abs(2 * z), 4);
    const puff = (1 - 0.6 * ex) * (1 - 0.3 * ez);
    p.setY(i, -0.5 + (y + 0.5) * puff);
  }
  g.computeVertexNormals();
  return g;
}

/** Folded cloth: a soft slab with rounded edges. */
function cloth(): BufferGeometry {
  return new RoundedBoxGeometry(1, 1, 1, 3, 0.16);
}

function ball(): BufferGeometry {
  return new SphereGeometry(0.5, SEG, 16);
}

/** Roll (a rolled rug): a cylinder lying along x, with a slightly soft end edge. */
function roll(): BufferGeometry {
  const g = lathe([
    [0, -0.5],
    [0.46, -0.5],
    [0.49, -0.48],
    [0.5, -0.45],
    [0.5, 0.45],
    [0.49, 0.48],
    [0.46, 0.5],
    [0, 0.5],
  ]);
  g.rotateZ(Math.PI / 2);
  return fit(g);
}

/** Scale and centre a geometry to exactly fill the unit cube's bounds. */
function fit(g: BufferGeometry): BufferGeometry {
  g.computeBoundingBox();
  const b = g.boundingBox!;
  g.translate(-(b.min.x + b.max.x) / 2, -(b.min.y + b.max.y) / 2, -(b.min.z + b.max.z) / 2);
  g.scale(1 / (b.max.x - b.min.x), 1 / (b.max.y - b.min.y), 1 / (b.max.z - b.min.z));
  g.computeVertexNormals();
  return g;
}

const BUILDERS: Record<Family, () => BufferGeometry> = {
  can,
  jar,
  bottle,
  flask,
  carton: () => new BoxGeometry(1, 1, 1),
  prism,
  pouch,
  cloth,
  drum,
  ball,
  tin,
  roll,
};

const cache = new Map<Family, BufferGeometry>();

export function familyGeometry(f: Family): BufferGeometry {
  let g = cache.get(f);
  if (!g) {
    g = BUILDERS[f]();
    g.computeBoundingBox();
    g.computeBoundingSphere();
    cache.set(f, g);
  }
  return g;
}
