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

/**
 * Varnished narra-style planks running toward the camera: per-plank tone,
 * stretched grain, dark seams, glossier where the varnish is thick.
 */
export function woodFloorMaterial(): MeshStandardMaterial {
  return patched(
    { color: "#ffffff", roughness: 0.5, metalness: 0 },
    {
      key: "wood-floor",
      fragDecl: "float bbPlankG;",
      color: /* glsl */ `
vec2 p = vWorldPos.xz;
const float PW = 1.5;
const float PL = 10.0;
float pid = floor(p.x / PW);
float off = bbHash(vec3(pid, 1.7, 0.0)) * PL;
float sid = floor((p.y + off) / PL);
float tone = bbHash(vec3(pid, sid, 4.2));
vec3 c = mix(vec3(0.42, 0.25, 0.16), vec3(0.58, 0.37, 0.23), tone);
float g = bbFbm(vec3(p.x * 5.0, p.y * 0.45, tone * 13.0));
bbPlankG = g;
c *= 0.82 + 0.32 * g;
c *= 1.0 + 0.05 * sin((p.x + g * 0.35) * 46.0);
float fx = fract(p.x / PW);
float fz = fract((p.y + off) / PL);
float seam = min(min(fx, 1.0 - fx) * PW, min(fz, 1.0 - fz) * PL);
c *= mix(0.42, 1.0, smoothstep(0.0, 0.035, seam));
diffuseColor.rgb = bbLinear(c);`,
      roughness: "roughnessFactor = mix(0.32, 0.62, bbPlankG);",
    },
  );
}

/** Painted plaster wall with a darker wooden baseboard. */
export function plasterMaterial(): MeshStandardMaterial {
  return patched(
    { color: "#ffffff", roughness: 0.95, metalness: 0 },
    {
      key: "plaster",
      color: /* glsl */ `
float n = bbFbm(vWorldPos * 2.3);
vec3 c = vec3(0.92, 0.84, 0.71) * (0.95 + 0.08 * n);
if (vWorldPos.y < 0.9) c = vec3(0.36, 0.2, 0.11) * (0.9 + 0.2 * n);
diffuseColor.rgb = bbLinear(c);`,
    },
  );
}
