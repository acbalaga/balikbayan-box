/**
 * Post-processing, written small on purpose (no EffectComposer chain):
 *
 *   scene  → HDR target, 4× MSAA, with a depth texture
 *   AO     → half-res target, from depth only (scalable ambient obscurance)
 *   bloom  → half-res bright pass, then a horizontal and a vertical blur
 *   final  → scene × AO + bloom, ACES tone map, sRGB, to the screen
 *
 * About 5 extra draw calls. With bloom and AO both off (low-power), the scene
 * renders straight to the screen and none of this runs. The vignette is a CSS
 * overlay (style.css), so it costs no shader time at all.
 */
import {
  DepthTexture,
  FloatType,
  HalfFloatType,
  LinearFilter,
  Mesh,
  OrthographicCamera,
  PlaneGeometry,
  RedFormat,
  Scene,
  ShaderMaterial,
  UnsignedByteType,
  Vector2,
  WebGLRenderTarget,
  type Camera,
  type PerspectiveCamera,
  type WebGLRenderer,
} from "three";

const FULLSCREEN_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

/**
 * Ambient obscurance from depth (after McGuire's SAO, trimmed down): rebuild
 * the view-space point and normal, then compare it with 8 points on a spiral.
 * Darkens creases where items meet each other, the floor and the walls.
 */
const AO_FRAG = /* glsl */ `
uniform sampler2D tDepth;
uniform mat4 uProjInv;
uniform mat4 uProj;
uniform vec2 uTexel;
uniform float uRadius;
varying vec2 vUv;

vec3 viewPos(vec2 uv) {
  float d = texture2D(tDepth, uv).x;
  vec4 p = uProjInv * vec4(vec3(uv, d) * 2.0 - 1.0, 1.0);
  return p.xyz / p.w;
}

void main() {
  float d = texture2D(tDepth, vUv).x;
  if (d >= 1.0) { gl_FragColor = vec4(1.0); return; }
  vec3 p = viewPos(vUv);
  vec3 n = normalize(cross(dFdx(p), dFdy(p)));
  // Screen-space radius of uRadius world units at this depth.
  vec4 e = uProj * vec4(p + vec3(uRadius, 0.0, 0.0), 1.0);
  vec4 c = uProj * vec4(p, 1.0);
  float rs = abs(e.x / e.w - c.x / c.w) * 0.5;
  float jitter = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
  float occ = 0.0;
  for (int i = 0; i < 8; i++) {
    float t = (float(i) + 0.5) / 8.0;
    float a = (t * 2.39996 * 8.0) + jitter * 6.2832;
    vec2 uv = vUv + vec2(cos(a), sin(a)) * rs * t;
    vec3 v = viewPos(uv) - p;
    float vv = dot(v, v);
    float r2 = uRadius * uRadius;
    occ += max(0.0, dot(v, n) - 0.002 * -p.z) / (vv + 0.01) * max(0.0, 1.0 - vv / r2);
  }
  float ao = clamp(1.0 - occ * (4.5 * uRadius / 8.0), 0.0, 1.0);
  gl_FragColor = vec4(ao, ao, ao, 1.0);
}
`;

const BRIGHT_FRAG = /* glsl */ `
uniform sampler2D tScene;
uniform vec2 uTexel;
uniform float uThreshold;
varying vec2 vUv;
void main() {
  // 4 taps: a soft downsample that also hides MSAA edge sparkle.
  vec3 c = texture2D(tScene, vUv + uTexel * vec2(-0.5, -0.5)).rgb
         + texture2D(tScene, vUv + uTexel * vec2( 0.5, -0.5)).rgb
         + texture2D(tScene, vUv + uTexel * vec2(-0.5,  0.5)).rgb
         + texture2D(tScene, vUv + uTexel * vec2( 0.5,  0.5)).rgb;
  c *= 0.25;
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  gl_FragColor = vec4(c * smoothstep(uThreshold, uThreshold + 0.6, l), 1.0);
}
`;

const BLUR_FRAG = /* glsl */ `
uniform sampler2D tSrc;
uniform vec2 uDir;
varying vec2 vUv;
void main() {
  // 9-tap Gaussian folded into 5 bilinear fetches.
  vec3 c = texture2D(tSrc, vUv).rgb * 0.227027;
  c += texture2D(tSrc, vUv + uDir * 1.384615).rgb * 0.316216;
  c += texture2D(tSrc, vUv - uDir * 1.384615).rgb * 0.316216;
  c += texture2D(tSrc, vUv + uDir * 3.230769).rgb * 0.070270;
  c += texture2D(tSrc, vUv - uDir * 3.230769).rgb * 0.070270;
  gl_FragColor = vec4(c, 1.0);
}
`;

const FINAL_FRAG = /* glsl */ `
uniform sampler2D tScene;
uniform sampler2D tAO;
uniform sampler2D tBloom;
uniform vec2 uAOTexel;
uniform float uAOStrength;
uniform float uBloom;
varying vec2 vUv;
void main() {
  vec3 c = texture2D(tScene, vUv).rgb;
  if (uAOStrength > 0.0) {
    // A small box blur over the half-res AO hides its noise.
    float ao = texture2D(tAO, vUv + uAOTexel * vec2(-0.75, -0.75)).r
             + texture2D(tAO, vUv + uAOTexel * vec2( 0.75, -0.75)).r
             + texture2D(tAO, vUv + uAOTexel * vec2(-0.75,  0.75)).r
             + texture2D(tAO, vUv + uAOTexel * vec2( 0.75,  0.75)).r;
    c *= mix(1.0, ao * 0.25, uAOStrength);
  }
  if (uBloom > 0.0) c += texture2D(tBloom, vUv).rgb * uBloom;
  gl_FragColor = vec4(c, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

export interface PostOptions {
  ao: boolean;
  bloom: boolean;
}

export class Post {
  private readonly scene: WebGLRenderTarget;
  private readonly ao: WebGLRenderTarget;
  private readonly bright: WebGLRenderTarget;
  private readonly blur: WebGLRenderTarget;
  private readonly quad = new Mesh(new PlaneGeometry(2, 2));
  private readonly quadScene = new Scene();
  private readonly quadCam = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly aoMat: ShaderMaterial;
  private readonly brightMat: ShaderMaterial;
  private readonly blurMat: ShaderMaterial;
  private readonly finalMat: ShaderMaterial;
  private readonly size = new Vector2();

  constructor(private readonly renderer: WebGLRenderer) {
    // HDR so the sun patch can bloom; half float where the GPU can render to it.
    const ext = renderer.extensions;
    const hdr = ext.has("EXT_color_buffer_float") || ext.has("EXT_color_buffer_half_float");
    const type = hdr ? HalfFloatType : UnsignedByteType;
    this.scene = new WebGLRenderTarget(1, 1, { type, samples: 4, depthTexture: new DepthTexture(1, 1, FloatType) });
    this.ao = new WebGLRenderTarget(1, 1, { type: UnsignedByteType, format: RedFormat, depthBuffer: false });
    this.bright = new WebGLRenderTarget(1, 1, { type, depthBuffer: false, minFilter: LinearFilter, magFilter: LinearFilter });
    this.blur = this.bright.clone();
    for (const t of [this.ao, this.bright, this.blur]) t.texture.generateMipmaps = false;

    const fullscreen = (frag: string, uniforms: Record<string, { value: unknown }>, toneMapped = false) =>
      new ShaderMaterial({ vertexShader: FULLSCREEN_VERT, fragmentShader: frag, uniforms, depthTest: false, depthWrite: false, toneMapped });
    this.aoMat = fullscreen(AO_FRAG, {
      tDepth: { value: this.scene.depthTexture },
      uProjInv: { value: null },
      uProj: { value: null },
      uTexel: { value: new Vector2() },
      uRadius: { value: 0.7 },
    });
    this.brightMat = fullscreen(BRIGHT_FRAG, { tScene: { value: this.scene.texture }, uTexel: { value: new Vector2() }, uThreshold: { value: 1.0 } });
    this.blurMat = fullscreen(BLUR_FRAG, { tSrc: { value: null }, uDir: { value: new Vector2() } });
    this.finalMat = fullscreen(
      FINAL_FRAG,
      {
        tScene: { value: this.scene.texture },
        tAO: { value: this.ao.texture },
        tBloom: { value: this.bright.texture },
        uAOTexel: { value: new Vector2() },
        uAOStrength: { value: 0.75 },
        uBloom: { value: 0.35 },
      },
      true,
    );
    this.quad.frustumCulled = false;
    this.quadScene.add(this.quad);
  }

  /** The target the scene renders into while post-processing is on. */
  get target(): WebGLRenderTarget {
    return this.scene;
  }

  private resize(): void {
    const s = this.renderer.getDrawingBufferSize(this.size);
    if (s.x === this.scene.width && s.y === this.scene.height) return;
    const hw = Math.max(1, Math.floor(s.x / 2));
    const hh = Math.max(1, Math.floor(s.y / 2));
    this.scene.setSize(s.x, s.y);
    this.ao.setSize(hw, hh);
    this.bright.setSize(hw, hh);
    this.blur.setSize(hw, hh);
    (this.brightMat.uniforms.uTexel!.value as Vector2).set(1 / s.x, 1 / s.y);
    (this.aoMat.uniforms.uTexel!.value as Vector2).set(1 / hw, 1 / hh);
    (this.finalMat.uniforms.uAOTexel!.value as Vector2).set(1 / hw, 1 / hh);
  }

  private pass(mat: ShaderMaterial, target: WebGLRenderTarget | null): void {
    this.quad.material = mat;
    this.renderer.setRenderTarget(target);
    this.renderer.render(this.quadScene, this.quadCam);
  }

  /** Render the scene with post-processing to the screen. */
  render(scene: Scene, camera: PerspectiveCamera, opt: PostOptions): void {
    this.resize();
    this.renderer.setRenderTarget(this.scene);
    this.renderer.render(scene, camera);

    if (opt.ao) {
      this.aoMat.uniforms.uProj!.value = camera.projectionMatrix;
      this.aoMat.uniforms.uProjInv!.value = camera.projectionMatrixInverse;
      this.pass(this.aoMat, this.ao);
    }
    if (opt.bloom) {
      const w = this.bright.width;
      const h = this.bright.height;
      this.pass(this.brightMat, this.bright);
      this.blurMat.uniforms.tSrc!.value = this.bright.texture;
      (this.blurMat.uniforms.uDir!.value as Vector2).set(1 / w, 0);
      this.pass(this.blurMat, this.blur);
      this.blurMat.uniforms.tSrc!.value = this.blur.texture;
      (this.blurMat.uniforms.uDir!.value as Vector2).set(0, 1 / h);
      this.pass(this.blurMat, this.bright);
    }
    this.finalMat.uniforms.uAOStrength!.value = opt.ao ? 0.75 : 0;
    this.finalMat.uniforms.uBloom!.value = opt.bloom ? 0.35 : 0;
    this.pass(this.finalMat, null);
  }

  /** Compile the scene's materials for the HDR target, and the post passes. */
  async compile(scene: Scene, camera: Camera): Promise<void> {
    this.resize();
    const prev = this.renderer.getRenderTarget();
    this.renderer.setRenderTarget(this.scene);
    await this.renderer.compileAsync(scene, camera);
    this.renderer.setRenderTarget(null);
    for (const m of [this.aoMat, this.brightMat, this.blurMat, this.finalMat]) {
      this.quad.material = m;
      await this.renderer.compileAsync(this.quadScene, this.quadCam);
    }
    this.renderer.setRenderTarget(prev);
  }

  dispose(): void {
    for (const t of [this.scene, this.ao, this.bright, this.blur]) t.dispose();
    for (const m of [this.aoMat, this.brightMat, this.blurMat, this.finalMat]) m.dispose();
    this.quad.geometry.dispose();
  }
}

