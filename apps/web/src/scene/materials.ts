/**
 * Procedural materials: three's standard material with GLSL patched in through
 * onBeforeCompile, so lights, shadows and tone mapping keep working.
 * No textures are downloaded; every pattern is computed per pixel.
 */
import { MeshStandardMaterial, type MeshStandardMaterialParameters, type WebGLProgramParametersWithUniforms } from "three";

const NOISE = /* glsl */ `
float bbHash(vec3 p) {
  p = fract(p * 0.3183099 + 0.1);
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}
float bbNoise(vec3 x) {
  vec3 i = floor(x);
  vec3 f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(bbHash(i), bbHash(i + vec3(1, 0, 0)), f.x), mix(bbHash(i + vec3(0, 1, 0)), bbHash(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(bbHash(i + vec3(0, 0, 1)), bbHash(i + vec3(1, 0, 1)), f.x), mix(bbHash(i + vec3(0, 1, 1)), bbHash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
float bbFbm(vec3 p) {
  float a = 0.5, s = 0.0;
  for (int i = 0; i < 4; i++) { s += a * bbNoise(p); p *= 2.03; a *= 0.5; }
  return s;
}
// Bump from a scalar height, using screen-space derivatives (as three's perturbNormalArb).
vec3 bbBump(vec3 n, float h) {
  vec3 dpdx = dFdx(-vViewPosition);
  vec3 dpdy = dFdy(-vViewPosition);
  float hx = dFdx(h), hy = dFdy(h);
  vec3 r1 = cross(dpdy, n), r2 = cross(n, dpdx);
  float det = dot(dpdx, r1);
  vec3 grad = sign(det) * (hx * r1 + hy * r2);
  return normalize(abs(det) * n - grad);
}
vec3 bbLinear(vec3 srgb) { return pow(srgb, vec3(2.2)); }
`;

export interface Patch {
  key: string;
  /** Uniforms to add; values are read once at compile. */
  uniforms?: Record<string, { value: unknown }>;
  /** Declarations for the fragment shader (after three's common chunk). */
  fragDecl?: string;
  /** Code after color_fragment: set or modulate diffuseColor. */
  color?: string;
  /** Code after roughnessmap_fragment: set roughnessFactor. */
  roughness?: string;
  /** Code after metalnessmap_fragment: set metalnessFactor. */
  metal?: string;
  /** Code after normal_fragment_maps: change `normal` (view space). */
  normal?: string;
  /** Declarations for the vertex shader (attributes, varyings). */
  vertDecl?: string;
  /** Code at the end of begin_vertex. */
  vert?: string;
}

/** Object-space and world-space position and normal, for every patched material. */
export function patched(params: MeshStandardMaterialParameters, p: Patch): MeshStandardMaterial {
  const m = new MeshStandardMaterial(params);
  m.onBeforeCompile = (shader: WebGLProgramParametersWithUniforms) => {
    Object.assign(shader.uniforms, p.uniforms ?? {});
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>\nvarying vec3 vObjPos;\nvarying vec3 vObjNrm;\nvarying vec3 vWorldPos;\n${p.vertDecl ?? ""}`)
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
vObjPos = position;
vObjNrm = normal;
vec4 bbWorld = modelMatrix * vec4(position, 1.0);
#ifdef USE_INSTANCING
bbWorld = modelMatrix * instanceMatrix * vec4(position, 1.0);
#endif
vWorldPos = bbWorld.xyz;
${p.vert ?? ""}`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\nvarying vec3 vObjPos;\nvarying vec3 vObjNrm;\nvarying vec3 vWorldPos;\n${NOISE}\n${p.fragDecl ?? ""}`)
      .replace("#include <color_fragment>", `#include <color_fragment>\n${p.color ?? ""}`)
      .replace("#include <roughnessmap_fragment>", `#include <roughnessmap_fragment>\n${p.roughness ?? ""}`)
      .replace("#include <metalnessmap_fragment>", `#include <metalnessmap_fragment>\n${p.metal ?? ""}`)
      .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>\n${p.normal ?? ""}`);
  };
  m.customProgramCacheKey = () => p.key;
  return m;
}

/** Corrugation pitch in grid cells (a flute every ~0.2 cell reads at phone size). */
const FLUTE = 0.22;

/**
 * Kraft cardboard: fibre noise and blotches in the colour, faint flute ridges
 * in the normal, a lighter cut edge on top faces. `tear` darkens the free edge
 * of a flap (flap geometry runs from y = 0 at the hinge to y = length).
 */
export function cardboardMaterial(opts: { opacity?: number; tear?: number; length?: number } = {}): MeshStandardMaterial {
  const opacity = opts.opacity ?? 1;
  const see = opacity < 1;
  return patched(
    {
      color: "#c08a58",
      roughness: 0.92,
      metalness: 0,
      transparent: see,
      opacity,
      depthWrite: !see,
    },
    {
      key: `cardboard-${opts.tear ? "flap" : "wall"}`,
      uniforms: { uTear: { value: opts.tear ?? 0 }, uLen: { value: opts.length ?? 1 } },
      fragDecl: "uniform float uTear;\nuniform float uLen;",
      color: /* glsl */ `
vec3 an = abs(vObjNrm);
float u = an.x > 0.5 ? vObjPos.z : vObjPos.x;
float fib = bbFbm(vObjPos * vec3(22.0, 70.0, 22.0));
float blot = bbNoise(vObjPos * 1.1 + 3.0);
diffuseColor.rgb *= 0.84 + 0.16 * blot + 0.12 * (fib - 0.5);
diffuseColor.rgb *= 1.0 + 0.035 * sin(u * 6.2831853 / ${FLUTE.toFixed(3)});
if (an.y > 0.5 && uTear < 0.5) {
  // Cut edge on the rim: pale liner with the wavy flute showing.
  diffuseColor.rgb *= 1.18 * (0.86 + 0.14 * step(0.5, fract(u / ${(FLUTE / 2).toFixed(3)})));
}
if (uTear > 0.5) {
  float edge = uLen - vObjPos.y + 0.10 * (bbNoise(vec3(vObjPos.x * 7.0, 0.0, vObjPos.z * 7.0)) - 0.5);
  diffuseColor.rgb *= mix(0.62, 1.0, smoothstep(0.02, 0.22, edge));
  diffuseColor.rgb *= 0.96;
}`,
      normal: /* glsl */ `
normal = bbBump(normal, 0.004 * sin(u * 6.2831853 / ${FLUTE.toFixed(3)}) + 0.002 * fib);`,
    },
  );
}

// ---- Overseas rooms (Stage 4b). Rented places, not postcards.

/**
 * Dubai flat: large porcelain tiles in a cool mid grey, satin rather than mirror
 * polish, so the kraft box stands out against them (Fred, 2026-12-07: the first,
 * pale glossy version made the box hard to see).
 */
export function tileFloorMaterial(): MeshStandardMaterial {
  return patched(
    { color: "#ffffff", roughness: 0.4, metalness: 0 },
    {
      key: "tile-floor",
      fragDecl: "float bbTileV;",
      color: /* glsl */ `
vec2 p = vWorldPos.xz;
const float T = 5.0;
vec2 id = floor(p / T);
vec2 f = fract(p / T);
float tone = bbHash(vec3(id, 2.3));
float vein = bbFbm(vec3(p * 0.35 + id * 7.0, tone * 5.0));
vein = smoothstep(0.48, 0.5, vein) * (1.0 - smoothstep(0.5, 0.54, vein));
bbTileV = vein;
vec3 c = mix(vec3(0.5, 0.51, 0.5), vec3(0.56, 0.57, 0.55), tone);
c *= 0.96 + 0.06 * bbNoise(vec3(p * 1.7, 0.0));
c = mix(c, vec3(0.38, 0.38, 0.38), vein * 0.5);
float g = min(min(f.x, 1.0 - f.x), min(f.y, 1.0 - f.y)) * T;
c = mix(vec3(0.66, 0.65, 0.62), c, smoothstep(0.03, 0.06, g));
diffuseColor.rgb = bbLinear(c);`,
      roughness: "roughnessFactor = mix(0.38, 0.55, bbTileV);",
    },
  );
}

/** Milan flat: worn oak in a herringbone, satin finish. */
export function herringboneFloorMaterial(): MeshStandardMaterial {
  return patched(
    { color: "#ffffff", roughness: 0.55, metalness: 0 },
    {
      key: "herringbone-floor",
      fragDecl: "float bbHbG;",
      color: /* glsl */ `
vec2 p = vWorldPos.xz / 0.9;
// Herringbone: blocks 1 wide, 4 long, alternating direction along diagonals.
vec2 q = vec2(p.x + p.y, p.y - p.x) * 0.70710678;
float row = floor(q.x / 2.0);
bool alt = mod(row, 2.0) > 0.5;
vec2 r = alt ? vec2(q.y, q.x) : q;
float lane = floor(r.x);
float along = r.y + lane * 1.0 + (alt ? 0.5 : 0.0);
float plank = floor(along / 4.0);
vec2 f = vec2(fract(r.x), fract(along / 4.0));
float tone = bbHash(vec3(lane, plank, alt ? 3.0 : 1.0));
float g = bbFbm(vec3(f.x * 2.0 + tone * 9.0, along * 1.4, tone * 7.0));
bbHbG = g;
vec3 c = mix(vec3(0.5, 0.36, 0.22), vec3(0.66, 0.5, 0.33), tone);
c *= 0.84 + 0.3 * g;
float seam = min(min(f.x, 1.0 - f.x), min(f.y, 1.0 - f.y) * 4.0);
c *= mix(0.5, 1.0, smoothstep(0.0, 0.05, seam));
// Worn, paler path where people walk.
c *= 1.0 + 0.08 * smoothstep(0.4, 0.8, bbNoise(vec3(vWorldPos.xz * 0.06, 1.0)));
diffuseColor.rgb = bbLinear(c);`,
      roughness: "roughnessFactor = mix(0.45, 0.72, bbHbG);",
    },
  );
}

/** Tokyo apartment: tatami mats, woven rush in two directions, dark cloth borders. */
export function tatamiFloorMaterial(): MeshStandardMaterial {
  return patched(
    { color: "#ffffff", roughness: 0.85, metalness: 0 },
    {
      key: "tatami-floor",
      color: /* glsl */ `
vec2 p = vWorldPos.xz;
// Mats 9 x 18, laid in alternating directions per pair of rows.
const float S = 9.0;
float rowI = floor(p.y / S);
bool across = mod(rowI, 2.0) > 0.5;
vec2 m = across ? vec2(p.y, p.x + S * 0.5) : p;
vec2 id = vec2(floor(m.x / (2.0 * S)), floor(m.y / S));
vec2 f = vec2(fract(m.x / (2.0 * S)) * 2.0 * S, fract(m.y / S) * S);
float tone = bbHash(vec3(id, 5.0));
// Rush weave runs along the mat's long side.
float weave = 0.5 + 0.5 * sin(f.y * 26.0) * (0.7 + 0.3 * sin(f.x * 3.0));
vec3 c = mix(vec3(0.66, 0.62, 0.38), vec3(0.74, 0.69, 0.44), tone);
c *= 0.86 + 0.14 * weave;
c *= 0.94 + 0.1 * bbNoise(vec3(p * 3.0, 2.0));
// Cloth border along the long edges.
float edge = min(f.y, S - f.y);
c = mix(vec3(0.12, 0.13, 0.12), c, smoothstep(0.34, 0.4, edge));
float end = min(f.x, 2.0 * S - f.x);
c *= mix(0.55, 1.0, smoothstep(0.0, 0.06, min(edge, end)));
diffuseColor.rgb = bbLinear(c);`,
    },
  );
}

/** Los Angeles apartment: wall-to-wall beige carpet, low pile. */
export function carpetFloorMaterial(): MeshStandardMaterial {
  return patched(
    { color: "#ffffff", roughness: 1, metalness: 0 },
    {
      key: "carpet-floor",
      fragDecl: "float bbPile;",
      color: /* glsl */ `
vec2 p = vWorldPos.xz;
float pile = bbNoise(vec3(p * 24.0, 0.0));
float tufts = bbFbm(vec3(p * 5.0, 3.0));
bbPile = pile;
vec3 c = vec3(0.62, 0.56, 0.48) * (0.86 + 0.12 * tufts + 0.1 * pile);
// Vacuum lines from the last tenant.
c *= 1.0 + 0.04 * sin(p.x * 0.9 + 0.6 * bbNoise(vec3(p * 0.2, 9.0)));
diffuseColor.rgb = bbLinear(c);`,
      normal: "normal = bbBump(normal, 0.006 * bbPile);",
    },
  );
}

/** Painted wall with a baseboard; colours per room. */
export function paintedWallMaterial(key: string, wall: string, board: string): MeshStandardMaterial {
  const hex = (h: string) => {
    const n = parseInt(h.slice(1), 16);
    return `vec3(${(((n >> 16) & 255) / 255).toFixed(3)}, ${(((n >> 8) & 255) / 255).toFixed(3)}, ${((n & 255) / 255).toFixed(3)})`;
  };
  return patched(
    { color: "#ffffff", roughness: 0.9, metalness: 0 },
    {
      key: `wall-${key}`,
      color: /* glsl */ `
float n = bbFbm(vWorldPos * 2.3);
vec3 c = ${hex(wall)} * (0.96 + 0.06 * n);
if (vWorldPos.y < 0.9) c = ${hex(board)} * (0.92 + 0.12 * n);
diffuseColor.rgb = bbLinear(c);`,
    },
  );
}
