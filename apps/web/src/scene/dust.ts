/**
 * Dust motes in the sun beam: one Points draw. Each mote drifts slowly in the
 * vertex shader (no per-frame CPU work), wraps along the beam, and fades out
 * at the beam's edge so the light looks like it has air in it.
 */
import { AdditiveBlending, BufferGeometry, Float32BufferAttribute, Points, ShaderMaterial, Vector3 } from "three";
import { BOX_H, Rng } from "@balikbayan/core";
import { SUN_DIR } from "./sala.ts";

const COUNT = 520;
/** Beam length (world units, from the box toward the window) and radius. */
const LENGTH = 14;
const RADIUS = 5.5;

const VERT = /* glsl */ `
attribute vec4 aSeed;
uniform float uTime;
uniform float uPixelRatio;
uniform vec3 uOrigin;
uniform vec3 uAxis;
uniform vec3 uSide;
uniform vec3 uUp;
varying float vAlpha;
void main() {
  // aSeed: x along the beam (0..1), y angle, z radius (0..1), w phase.
  float t = fract(aSeed.x - uTime * 0.006 * (0.6 + aSeed.w));
  float ang = aSeed.y + sin(uTime * 0.13 + aSeed.w * 6.28) * 0.35;
  float r = aSeed.z * ${RADIUS.toFixed(1)};
  vec3 p = uOrigin + uAxis * (t * ${LENGTH.toFixed(1)}) + (uSide * cos(ang) + uUp * sin(ang)) * r;
  p.y += sin(uTime * 0.21 + aSeed.w * 11.0) * 0.25;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  // Brightest in the middle of the beam, gone at its edge and at both ends.
  vAlpha = (1.0 - aSeed.z * aSeed.z) * smoothstep(0.0, 0.12, t) * smoothstep(1.0, 0.7, t)
         * (0.55 + 0.45 * sin(uTime * 0.9 + aSeed.w * 40.0));
  gl_PointSize = clamp(uPixelRatio * (2.2 + aSeed.w * 2.8) * 30.0 / -mv.z, 1.5, 9.0 * uPixelRatio);
}
`;

const FRAG = /* glsl */ `
varying float vAlpha;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float a = smoothstep(0.5, 0.1, length(c)) * vAlpha;
  // Bright enough (HDR) for the bloom pass to give each mote a little halo.
  gl_FragColor = vec4(vec3(1.0, 0.78, 0.5) * a * 1.8, a);
}
`;

export interface Dust {
  points: Points;
  update(timeMs: number, pixelRatio: number): void;
}

export function buildDust(): Dust {
  // Fixed layout from the shared PRNG (cosmetic only, never part of a run).
  const rng = new Rng(0xd057);
  const rand = () => rng.nextU32() / 0x100000000;
  const seeds = new Float32Array(COUNT * 4);
  for (let i = 0; i < COUNT; i++) {
    seeds[i * 4] = rand();
    seeds[i * 4 + 1] = rand() * Math.PI * 2;
    seeds[i * 4 + 2] = Math.sqrt(rand());
    seeds[i * 4 + 3] = rand();
  }
  const geo = new BufferGeometry();
  // Positions are computed in the shader; three still wants a position attribute.
  geo.setAttribute("position", new Float32BufferAttribute(new Float32Array(COUNT * 3), 3));
  geo.setAttribute("aSeed", new Float32BufferAttribute(seeds, 4));

  const axis = SUN_DIR.clone();
  const side = new Vector3(0, 1, 0).cross(axis).normalize();
  const up = axis.clone().cross(side).normalize();
  const mat = new ShaderMaterial({
    vertexShader: VERT,
    fragmentShader: FRAG,
    uniforms: {
      uTime: { value: 0 },
      uPixelRatio: { value: 1 },
      uOrigin: { value: new Vector3(0, BOX_H * 0.6, 0) },
      uAxis: { value: axis },
      uSide: { value: side },
      uUp: { value: up },
    },
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
  });
  const points = new Points(geo, mat);
  points.frustumCulled = false;
  points.renderOrder = 5;
  return {
    points,
    update(timeMs, pixelRatio) {
      mat.uniforms.uTime!.value = timeMs / 1000;
      mat.uniforms.uPixelRatio!.value = pixelRatio;
    },
  };
}
