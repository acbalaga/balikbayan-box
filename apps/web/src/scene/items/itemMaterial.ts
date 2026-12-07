/**
 * Item materials: three's standard material with a procedural print patched
 * in. One material per shape family (the family is a compile-time constant),
 * and per-instance attributes carry the colours, pattern, label slot and tint:
 *
 *   aBase, aAccent, aInk  colours (linear)
 *   aMeta                 x pattern, y label slot (-1 none), z seed, w tint
 *
 * Patterns are computed per pixel in the part's unit-cube object space, so
 * nothing is downloaded and every instance of a family shares one program.
 */
import type { MeshStandardMaterial, Texture } from "three";
import { patched } from "../materials.ts";
import { ATLAS_COLS, ATLAS_ROWS } from "./labels.ts";
import { FAMILIES, type Family } from "./looks.ts";

const VERT_DECL = /* glsl */ `
attribute vec3 aBase;
attribute vec3 aAccent;
attribute vec3 aInk;
attribute vec4 aMeta;
varying vec3 vBase;
varying vec3 vAccent;
varying vec3 vInk;
varying vec4 vMeta;
varying vec3 vScale;
`;

const VERT = /* glsl */ `
vBase = aBase;
vAccent = aAccent;
vInk = aInk;
vMeta = aMeta;
#ifdef USE_INSTANCING
vScale = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
#else
vScale = vec3(1.0);
#endif
`;

const FRAG_DECL = /* glsl */ `
uniform sampler2D uMarks;
varying vec3 vBase;
varying vec3 vAccent;
varying vec3 vInk;
varying vec4 vMeta;
varying vec3 vScale;
float bbRough;
float bbMetal;
float bbH;

// Label lettering: alpha of slot vMeta.y at uv (0..1 across the label area).
float bbMark(vec2 uv) {
  vec2 c = clamp(uv, 0.0, 1.0);
  // Round first: the slot arrives as an interpolated float, and floor/mod on
  // 35.99999 would pick the wrong row and column.
  float slot = floor(max(vMeta.y, 0.0) + 0.5);
  float row = floor((slot + 0.5) / ${ATLAS_COLS.toFixed(1)});
  float col = slot - row * ${ATLAS_COLS.toFixed(1)};
  // Sample the slot's middle (the lettering lives there), never its edges.
  vec2 s = vec2(0.04 + 0.92 * c.x, 0.2 + 0.6 * c.y);
  vec2 a = vec2((col + s.x) / ${ATLAS_COLS.toFixed(1)}, 1.0 - (row + 1.0 - s.y) / ${ATLAS_ROWS.toFixed(1)});
  float alpha = texture2D(uMarks, a).a;
  float inside = step(0.0, uv.x) * step(uv.x, 1.0) * step(0.0, uv.y) * step(uv.y, 1.0);
  return alpha * inside * step(0.0, vMeta.y);
}
// Lettering is 4:1. Fit it into maxW × maxH (world units) centred at c on the surface.
vec2 bbFit(vec2 pos, vec2 c, float maxW, float maxH) {
  float w = min(maxW, maxH * 4.0);
  return (pos - c) / vec2(w, w * 0.25) + 0.5;
}
// The same for a flat face: f in 0..1 across a face of world size fs; c and m as fractions of it.
vec2 bbFace(vec2 f, vec2 fs, vec2 c, vec2 m) {
  return bbFit(f * fs, c * fs, m.x * fs.x, m.y * fs.y);
}
float bbBand(float v, float a, float b) { return step(a, v) * step(v, b); }
// Rounded rectangle mask, q in 0..1, centre c, half-size h.
float bbRect(vec2 q, vec2 c, vec2 h) {
  vec2 d = abs(q - c) - h;
  return 1.0 - step(0.0, max(d.x, d.y));
}
// A macro, not a function: vNormal is declared after this point in three's shader.
#define bbFresnel(c, k) ((c) + vec3((k) * pow(1.0 - abs(dot(normalize(vNormal), normalize(vViewPosition))), 3.0)))
`;

/** Shared head of every family's colour code. */
const HEAD = /* glsl */ `
vec3 p = vObjPos;
vec3 n = normalize(vObjNrm);
vec3 base = vBase;
vec3 acc = vAccent;
float pat = floor(vMeta.x + 0.5);
float seed = vMeta.z;
vec3 col = base;
vec2 luv = vec2(-1.0);
bbRough = 0.55;
bbMetal = 0.0;
bbH = 0.0;
float grain = bbNoise(p * 40.0 + seed);
`;

/** Shared tail: lettering, tint, write out. */
const TAIL = /* glsl */ `
col = mix(col, vInk, bbMark(luv));
diffuseColor.rgb = col * vMeta.w;
`;

const FAMILY_CODE: Record<Family, string> = {
  can: /* glsl */ `
float th = atan(p.x, p.z);
float r = length(p.xz);
bool cap = abs(n.y) > 0.6 || abs(p.y) > 0.47;
if (pat == 2.0) {
  // Paper roll: soft white sides, cardboard core on the ends.
  col = base * (0.93 + 0.07 * bbFbm(p * 30.0));
  if (cap) {
    col = r < 0.12 ? vec3(0.45, 0.3, 0.18) : base * (0.86 + 0.08 * sin(r * 120.0));
  }
  bbRough = 0.95;
  bbH = 0.004 * grain;
} else if (cap) {
  if (pat == 3.0 && p.y > 0.0) {
    // Printed lid (cookie and nut tins): colour, a ring, the name.
    col = base;
    col = mix(col, acc, bbBand(r, 0.36, 0.42));
    luv = bbFit(vec2(p.x * vScale.x, -p.z * vScale.z), vec2(0.0), 0.72 * vScale.x, 0.3 * vScale.z);
    bbRough = 0.35;
    bbMetal = 0.2;
  } else {
    // Bare tinplate with a pressed ring.
    col = vec3(0.8, 0.81, 0.83) * (0.92 + 0.08 * sin(r * 90.0));
    bbRough = 0.32;
    bbMetal = 0.55;
    bbH = 0.003 * sin(r * 60.0);
  }
} else {
  float y = p.y;
  if (pat == 1.0) {
    // Two-tone wrap: colour above, accent below, a thin divider.
    col = y > -0.1 ? base : acc;
    col = mix(col, vec3(1.0), bbBand(y, -0.13, -0.1) * 0.6);
  } else {
    col = base;
    col = mix(col, acc, max(bbBand(y, 0.27, 0.5), bbBand(y, -0.5, -0.27)));
    col = mix(col, acc, bbBand(y, 0.2, 0.23) + bbBand(y, -0.23, -0.2));
  }
  // Rims are bare metal.
  if (abs(y) > 0.43) { col = vec3(0.8, 0.81, 0.83); bbMetal = 0.55; bbRough = 0.3; }
  else { bbRough = 0.38; bbMetal = 0.1; }
  float rr = 0.47 * vScale.x;
  luv = bbFit(vec2(th * rr, y * vScale.y), vec2(0.0), 2.0 * rr, 0.36 * vScale.y);
}
`,
  jar: /* glsl */ `
float th = atan(p.x, p.z);
float y = p.y;
if (y > 0.285) {
  // Screw lid with ridges.
  col = acc * (0.9 + 0.1 * step(0.5, fract(th * 9.0)));
  bbRough = 0.35;
  bbH = 0.002 * sin(th * 56.0);
} else if (pat == 1.0) {
  // Empty glass (the blender jar): pale tint, strong rim light.
  col = bbFresnel(base * 0.55, 0.45);
  col = mix(col, vec3(0.95), bbBand(abs(p.x + p.z), 0.0, 0.03) * 0.5);
  bbRough = 0.08;
} else {
  // Glass full of the product, with a paper label band.
  col = bbFresnel(base * (0.85 + 0.15 * bbNoise(p * 9.0)), 0.3);
  bbRough = 0.12;
  if (y > -0.3 && y < 0.12 && abs(th) < 1.7) {
    col = acc;
    bbRough = 0.6;
    float rr = 0.48 * vScale.x;
    luv = bbFit(vec2(th * rr, y * vScale.y), vec2(0.0, -0.09 * vScale.y), 2.2 * rr, 0.2 * vScale.y);
  }
}
`,
  bottle: /* glsl */ `
float th = atan(p.x, p.z);
float y = p.y;
if (y > 0.355) {
  col = acc;
  bbRough = 0.4;
  bbH = 0.0015 * sin(th * 40.0);
} else if (pat == 1.0) {
  // Clear bottle: the liquid shows; a white paper label.
  col = bbFresnel(base * (0.8 + 0.2 * smoothstep(-0.5, 0.2, y)), 0.35);
  bbRough = 0.1;
  if (y > -0.34 && y < 0.0) {
    col = vec3(0.95, 0.94, 0.9);
    col = mix(col, acc, bbBand(y, -0.06, 0.0));
    bbRough = 0.6;
    float rr = 0.47 * vScale.x;
    luv = bbFit(vec2(th * rr, y * vScale.y), vec2(0.0, -0.2 * vScale.y), 2.0 * rr, 0.12 * vScale.y);
  }
} else {
  // Opaque plastic: body colour, an accent stripe, the name.
  col = base;
  col = mix(col, acc, bbBand(y, 0.0, 0.04) + bbBand(y, -0.4, -0.36));
  bbRough = 0.3;
  col = bbFresnel(col, 0.08);
  float rr = 0.47 * vScale.x;
  luv = bbFit(vec2(th * rr, y * vScale.y), vec2(0.0, -0.17 * vScale.y), 2.0 * rr, 0.24 * vScale.y);
}
`,
  flask: /* glsl */ `
float y = p.y;
if (y > 0.29) {
  // Flip-top cap: a hinge line around it and a thumb notch at the front.
  col = acc;
  col *= 1.0 - 0.35 * bbBand(y, 0.405, 0.42);
  if (p.z > 0.2 && abs(p.x) < 0.08 && y > 0.33 && y < 0.4) col *= 0.75;
  bbRough = 0.35;
} else {
  // Glossy plastic with a wave band low on the body; the name on the front face.
  float wv = y - 0.05 * sin(p.x * 5.0 + 1.0);
  col = base;
  col = mix(col, acc, bbBand(wv, -0.36, -0.2));
  col = mix(col, vec3(1.0), bbBand(wv, -0.2, -0.175) * 0.7);
  col = bbFresnel(col, 0.12);
  bbRough = 0.22;
  if (p.z > 0.0) luv = bbFit(vec2(p.x * vScale.x, y * vScale.y), vec2(0.0, 0.0), 0.9 * vScale.x, 0.3 * vScale.y);
}
`,
  carton: /* glsl */ `
// Face coordinates: f in 0..1 across the face, with "up" readable from the camera.
vec3 an = abs(n);
vec2 f;
bool top = n.y > 0.5;
bool front = n.z > 0.5;
if (an.y > 0.5) f = vec2(p.x + 0.5, 0.5 - p.z * sign(n.y));
else if (an.z > 0.5) f = vec2(p.x * sign(n.z) + 0.5, p.y + 0.5);
else f = vec2(-p.z * sign(n.x) + 0.5, p.y + 0.5);
vec2 fs = an.y > 0.5 ? vScale.xz : (an.z > 0.5 ? vScale.xy : vScale.zy);
float edge = min(min(f.x, 1.0 - f.x), min(f.y, 1.0 - f.y));
bool printed = pat != 8.0 && pat != 9.0;
bbRough = 0.62;
if (pat == 0.0) {
  // Band: accent stripes top and bottom, the name between.
  col = mix(base, acc, max(bbBand(f.y, 0.0, 0.14), bbBand(f.y, 0.86, 1.0)));
  luv = bbFace(f, fs, vec2(0.5), vec2(0.8, 0.5));
} else if (pat == 1.0) {
  // Sash: a diagonal accent band.
  col = mix(base, acc, step(abs(f.x - f.y + 0.1), 0.16));
  luv = bbFace(f, fs, vec2(0.5, 0.7), vec2(0.84, 0.3));
} else if (pat == 2.0) {
  // Split: accent below, the name above.
  col = f.y < 0.42 && !top ? acc : base;
  col = mix(col, acc, bbBand(f.y, 0.46, 0.48));
  luv = top ? bbFace(f, fs, vec2(0.5), vec2(0.8, 0.4)) : bbFace(f, fs, vec2(0.5, 0.72), vec2(0.8, 0.36));
} else if (pat == 3.0) {
  // Kraft flat-pack: plain cardboard, printed name, tape down the top.
  col = base * (0.86 + 0.14 * bbFbm(p * vec3(30.0, 80.0, 30.0)));
  if (top) col = mix(col, vec3(0.78, 0.66, 0.48), step(abs(p.x), 0.06) * 0.85);
  luv = bbFace(f, fs, vec2(0.5), vec2(0.8, 0.45));
  bbRough = 0.9;
} else if (pat == 4.0) {
  // Window box: a glass window on the front with what's inside.
  col = base;
  if (front) {
    vec2 q = (f - vec2(0.12, 0.22)) / vec2(0.76, 0.6);
    if (q.x > 0.0 && q.x < 1.0 && q.y > 0.0 && q.y < 1.0) {
      col = vec3(0.04, 0.045, 0.06);
      if (vMeta.y >= 0.0) {
        // A boxy toy robot.
        float bot = max(bbRect(q, vec2(0.5, 0.36), vec2(0.17, 0.2)), bbRect(q, vec2(0.5, 0.74), vec2(0.12, 0.1)));
        bot = max(bot, bbRect(q, vec2(0.26, 0.4), vec2(0.05, 0.14)) + bbRect(q, vec2(0.74, 0.4), vec2(0.05, 0.14)));
        col = mix(col, vec3(0.62, 0.66, 0.7), min(bot, 1.0));
        col = mix(col, acc, bbRect(q, vec2(0.45, 0.76), vec2(0.025, 0.025)) + bbRect(q, vec2(0.55, 0.76), vec2(0.025, 0.025)));
      } else {
        // Oven: glowing elements.
        col = mix(col, vec3(1.0, 0.35, 0.08), bbBand(fract(q.y * 3.0), 0.45, 0.55) * 0.9);
      }
      col += vec3(0.25) * bbBand(q.x - q.y, 0.1, 0.18);
      bbRough = 0.1;
    } else {
      col = mix(base, acc, bbBand(f.y, 0.0, 0.18));
    }
    luv = bbFace(f, fs, vec2(0.5, 0.1), vec2(0.6, 0.15));
  } else {
    luv = top ? bbFace(f, fs, vec2(0.5), vec2(0.8, 0.4)) : vec2(-1.0);
  }
} else if (pat == 5.0) {
  // Picture frame: wood border, cream mat, a family snapshot.
  col = base * (0.8 + 0.2 * bbNoise(vec3(p.x * 4.0, p.y * 40.0, p.z * 40.0)));
  bbRough = 0.5;
  if (front) {
    vec2 q = (f - vec2(0.14)) / vec2(0.72);
    if (q.x > 0.0 && q.x < 1.0 && q.y > 0.0 && q.y < 1.0) {
      col = acc;
      vec2 r = (q - vec2(0.08)) / vec2(0.84);
      if (r.x > 0.0 && r.x < 1.0 && r.y > 0.0 && r.y < 1.0) {
        col = mix(vec3(0.95, 0.72, 0.5), vec3(0.55, 0.75, 0.92), smoothstep(0.3, 0.9, r.y));
        col = mix(col, vec3(0.35, 0.55, 0.3), step(r.y, 0.25));
        for (int i = 0; i < 4; i++) {
          float x = 0.2 + 0.2 * float(i);
          float hgt = 0.48 + 0.08 * fract(float(i) * 0.37 + 0.2);
          vec3 shirt = vec3(fract(float(i) * 0.61 + 0.1), fract(float(i) * 0.37 + 0.5), fract(float(i) * 0.83 + 0.3));
          col = mix(col, shirt * 0.8 + 0.1, bbRect(r, vec2(x, 0.25 + hgt * 0.35), vec2(0.06, hgt * 0.35)));
          col = mix(col, vec3(0.58, 0.4, 0.28), step(length((r - vec2(x, 0.25 + hgt * 0.75)) * vec2(1.0, 1.3)), 0.05));
        }
      }
      bbRough = 0.25;
    }
  }
} else if (pat == 6.0) {
  // Shoe box: lid in the accent colour, the name on the body.
  bool lid = top || f.y > 0.7;
  col = lid ? acc : base;
  luv = top ? bbFace(f, fs, vec2(0.5), vec2(0.7, 0.4)) : bbFace(f, fs, vec2(0.5, 0.36), vec2(0.8, 0.5));
} else if (pat == 9.0) {
  // Grill: ribbed plate on top, glossy shell elsewhere.
  col = base;
  if (top) col = mix(base, acc, bbBand(fract(f.y * 9.0), 0.0, 0.25));
  bbRough = 0.35;
} else {
  // Appliance shell: plain glossy plastic.
  col = bbFresnel(base, 0.06);
  bbRough = 0.28;
}
if (printed) col *= mix(0.78, 1.0, smoothstep(0.0, 0.035, edge));
`,
  prism: /* glsl */ `
// Foil-wrapped triangle bar: crinkled gold, red end caps, red name on the faces.
bool endCap = abs(n.x) > 0.5;
float crinkle = bbFbm(p * vec3(6.0, 22.0, 22.0) + seed);
if (pat == 1.0) {
  // Plain soft fabric (plushie ears).
  col = base * (0.85 + 0.2 * crinkle);
  bbRough = 0.95;
} else {
  col = endCap ? acc : base * (0.85 + 0.25 * crinkle);
  col = mix(col, acc, bbBand(abs(p.x), 0.44, 0.5));
  bbMetal = endCap ? 0.1 : 0.45;
  bbRough = endCap ? 0.5 : 0.3;
  bbH = endCap ? 0.0 : 0.006 * crinkle;
  // The name runs along the front slanted face only (the back one would read mirrored).
  if (n.z > 0.2 && !endCap) luv = bbFit(vec2(p.x * vScale.x, p.y * vScale.y), vec2(0.0, -0.1 * vScale.y), 0.7 * vScale.x, 0.36 * vScale.y);
}
`,
  pouch: /* glsl */ `
float crimp = smoothstep(0.36, 0.44, abs(p.x));
if (pat == 2.0) {
  // Woven plastic check: the barangay bag.
  vec2 u = abs(n.y) > 0.5 ? p.xz : (abs(n.x) > 0.5 ? p.zy : p.xy);
  float a = bbBand(fract(u.x * 3.0 + 0.1), 0.0, 0.35);
  float b = bbBand(fract(u.y * 3.0 + 0.1), 0.0, 0.35);
  col = vec3(0.93, 0.92, 0.88);
  col = mix(col, base, a * 0.85);
  col = mix(col, acc, b * 0.8);
  col *= 0.92 + 0.08 * step(0.5, fract((u.x + u.y) * 60.0));
  bbRough = 0.7;
  bbH = 0.002 * sin((u.x + u.y) * 380.0);
} else if (pat == 1.0) {
  // Clear plastic: the contents show, sealed ends go milky.
  col = base * (0.8 + 0.25 * bbNoise(p * 5.0 + seed));
  col = mix(col, vec3(0.92), crimp * 0.7);
  col = bbFresnel(col, 0.25);
  bbRough = 0.12;
} else {
  // Printed foil-plastic: colour, accent ends, the name on top.
  col = mix(base, acc, crimp);
  col = mix(col, acc, bbBand(p.z, 0.3, 0.5) * (1.0 - crimp));
  col = bbFresnel(col, 0.12);
  bbRough = 0.22;
  if (n.y > 0.6) luv = bbFit(vec2(p.x * vScale.x, -p.z * vScale.z), vec2(0.0), 0.66 * vScale.x, 0.5 * vScale.z);
}
bbH += 0.004 * crimp * sin(p.x * 260.0);
`,
  cloth: /* glsl */ `
vec3 an = abs(n);
float weave = 0.5 + 0.5 * sin(p.x * 260.0) * sin(p.z * 260.0 + p.y * 260.0);
col = base * (0.9 + 0.1 * weave);
bbRough = 0.92;
bbH = 0.0015 * weave;
if (pat == 1.0) {
  // Towel: two woven stripes near each end.
  float e = abs(p.x);
  col = mix(col, acc, bbBand(e, 0.3, 0.34) + bbBand(e, 0.38, 0.4));
  bbH = 0.004 * bbFbm(p * 90.0);
} else if (pat == 2.0) {
  // Denim twill and gold topstitching.
  col = base * (0.82 + 0.22 * step(0.5, fract((p.x + p.y + p.z) * 70.0)));
  float st = bbBand(abs(abs(p.x) - 0.42), 0.0, 0.006) * step(0.5, fract(p.z * 30.0));
  col = mix(col, acc, st);
} else if (pat == 3.0) {
  // Floral sheet: scattered blossoms.
  vec2 u = an.y > 0.5 ? p.xz * 6.0 : (an.x > 0.5 ? p.zy * 6.0 : p.xy * 6.0);
  vec2 c = floor(u);
  vec2 o = vec2(bbHash(vec3(c, 1.0)), bbHash(vec3(c, 2.0))) * 0.5 + 0.25;
  float d = length(fract(u) - o);
  col = mix(col, acc, smoothstep(0.2, 0.15, d));
  col = mix(col, vec3(1.0, 0.92, 0.5), smoothstep(0.07, 0.04, d));
} else if (pat == 4.0) {
  // Quilted: diamond stitching, puffy between seams.
  float q = abs(sin((p.x + p.z) * 18.0)) * abs(sin((p.x - p.z) * 18.0));
  col = mix(acc, col, smoothstep(0.0, 0.2, q));
  bbH = 0.01 * q;
}
// Folded edges on the sides: a few soft fold lines.
if (an.y < 0.5) col *= 0.9 + 0.1 * smoothstep(0.0, 0.08, abs(fract(p.y * 3.0) - 0.5));
`,
  drum: /* glsl */ `
float th = atan(p.x, p.z);
float y = p.y;
if (y < -0.41) {
  col = vec3(0.12);
  bbRough = 0.6;
} else if (y > 0.2 && pat != 3.0) {
  // Lid (and knob).
  col = pat == 2.0 ? vec3(0.08) : acc;
  bbRough = 0.25;
} else if (pat >= 2.0) {
  // Brushed steel (kettle body, mixer bowl).
  col = base * (0.85 + 0.15 * bbNoise(vec3(th * 30.0, y * 400.0, 0.0)));
  if (pat == 3.0 && y > 0.2) col *= 0.7;
  bbMetal = 0.6;
  bbRough = 0.28;
} else {
  col = base;
  bbRough = 0.22;
  if (pat == 1.0) {
    // A ring of flowers round the middle, and the name below it.
    vec2 u = vec2(th * 2.6, (y + 0.02) * 6.0);
    vec2 o = vec2(0.5, 0.5);
    vec2 q = vec2(fract(u.x), u.y) - o;
    float ang = atan(q.y, q.x);
    float petal = length(q) - (0.28 + 0.1 * cos(ang * 5.0));
    float in_ = step(abs(u.y - 0.5), 0.5);
    col = mix(col, acc, step(petal, 0.0) * in_);
    col = mix(col, vec3(1.0, 0.84, 0.3), step(length(q), 0.08) * in_);
    float rr = 0.49 * vScale.x;
    luv = bbFit(vec2(th * rr, y * vScale.y), vec2(0.0, -0.3 * vScale.y), 1.2 * rr, 0.11 * vScale.y);
  }
  col = bbFresnel(col, 0.1);
}
`,
  roll: /* glsl */ `
// Rolled rug, axis along x. Woven bands along the length, a spiral of
// layers on the ends, and a cream fringe where it ends.
float r = length(p.yz);
float th = atan(p.y, p.z);
bool end = abs(n.x) > 0.6;
float weave = 0.5 + 0.5 * sin(p.x * 300.0) * sin(th * 120.0);
if (end) {
  float layer = fract(r * 16.0 + th / 6.2831853);
  col = mix(base * 0.7, acc * 0.85, step(0.82, layer));
  col *= 0.75 + 0.25 * smoothstep(0.0, 0.25, r);
} else {
  float e = abs(p.x);
  float band = bbBand(e, 0.08, 0.12) + bbBand(e, 0.3, 0.34) + bbBand(e, 0.4, 0.42);
  float diamond = step(abs(fract(p.x * 9.0) - 0.5) + abs(fract(th * 1.9) - 0.5), 0.32) * step(e, 0.28);
  col = mix(base, acc, min(band + diamond, 1.0));
  col = mix(col, vInk, step(0.46, e));
  col *= 0.88 + 0.12 * weave;
}
bbRough = 0.95;
bbH = 0.003 * weave;
`,
  ball: /* glsl */ `
if (pat == 0.0) {
  // Basketball: pebbled orange, black seams.
  float w = 0.012;
  float seam = step(abs(p.x), w) + step(abs(p.y), w) + step(abs(abs(p.x) - 0.3), w * 1.2);
  col = mix(base * (0.85 + 0.15 * bbNoise(p * 80.0)), acc, min(seam, 1.0));
  bbRough = 0.75;
  bbH = 0.004 * bbNoise(p * 160.0);
} else {
  // Plush: fuzzy, lighter belly; the lechon gets eyes, the apple doesn't.
  float fuzz = bbFbm(p * 60.0 + seed);
  col = base * (0.82 + 0.3 * fuzz);
  col = mix(col, acc, smoothstep(-0.05, -0.3, p.y) * 0.7);
  // Roasted sheen across the back.
  col *= 1.0 + 0.15 * smoothstep(0.1, 0.45, p.y);
  if (pat == 1.0) {
    vec3 e1 = vec3(0.4, 0.14, 0.16);
    vec3 e2 = vec3(0.4, 0.14, -0.16);
    col = mix(col, vInk, step(length(p - e1), 0.045) + step(length(p - e2), 0.045));
  }
  bbRough = pat == 1.0 ? 0.55 : 0.8;
  bbH = 0.006 * fuzz;
}
`,
  tin: /* glsl */ `
vec3 an = abs(n);
float rim = max(abs(p.x), abs(p.z));
bbMetal = 0.3;
bbRough = 0.33;
if (n.y > 0.5) {
  // Printed lid: colour, accent rim ring, the name.
  col = mix(base, acc, bbBand(rim, 0.38, 0.44));
  col = mix(col, vec3(0.75), step(0.47, rim));
  luv = bbFit(vec2(p.x * vScale.x, -p.z * vScale.z), vec2(0.0), 0.72 * vScale.x, 0.4 * vScale.z);
} else if (n.y < -0.5) {
  col = vec3(0.8, 0.81, 0.83);
  bbMetal = 0.55;
} else {
  // Sides: colour with an accent stripe and a seam.
  col = mix(base, acc, bbBand(p.y, -0.2, 0.05));
  col = mix(col, vec3(0.75), step(0.44, abs(p.y)));
  vec2 f = an.z > 0.5 ? vec2(p.x * sign(n.z) * vScale.x, p.y * vScale.y) : vec2(-p.z * sign(n.x) * vScale.z, p.y * vScale.y);
  float fw = an.z > 0.5 ? vScale.x : vScale.z;
  luv = bbFit(f, vec2(0.0, 0.24 * vScale.y), 0.8 * fw, 0.24 * vScale.y);
}
`,
};

export function itemMaterial(family: Family, marks: Texture): MeshStandardMaterial {
  return patched(
    { color: "#ffffff", roughness: 0.5, metalness: 0 },
    {
      key: `item-${family}`,
      uniforms: { uMarks: { value: marks } },
      vertDecl: VERT_DECL,
      vert: VERT,
      fragDecl: FRAG_DECL,
      color: `${HEAD}\n${FAMILY_CODE[family]}\n${TAIL}`,
      roughness: "roughnessFactor = bbRough;",
      metal: "metalnessFactor = bbMetal;",
      normal: "normal = bbBump(normal, bbH);",
    },
  );
}

export { FAMILIES };
