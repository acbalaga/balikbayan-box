/**
 * The scene: the room and its sun (room.ts), the cardboard box (box.ts), items
 * as one instanced mesh per shape family (items/), and a ghost showing where the held item will land.
 */
import {
  ACESFilmicToneMapping,
  AmbientLight,
  DirectionalLight,
  BoxGeometry,
  BufferGeometry,
  Color,
  EdgesGeometry,
  Float32BufferAttribute,
  LineBasicMaterial,
  LineSegments,
  Mesh,
  MeshStandardMaterial,
  PCFShadowMap,
  PerspectiveCamera,
  Plane,
  Raycaster,
  Scene,
  SRGBColorSpace,
  Vector2,
  Vector3,
  WebGLRenderer,
} from "three";
import { BOX_D, BOX_H, BOX_W, type Dims, type LocationId, type Run, type Tier } from "@balikbayan/core";
import { cellToWorld, worldToGrid } from "../input/mapping.ts";
import { buildBox, type BoxRig } from "./box.ts";
import { buildDust, type Dust } from "./dust.ts";
import { Post } from "./post.ts";
import { pinnedLevel, QualityController, type QualityLevel } from "./quality.ts";
import { buildRoom, type Room } from "./room.ts";
import type { SealPose } from "./sequences.ts";
import { ItemLayer, type PoseOf } from "./items/instanced.ts";
import { markAtlas } from "./items/labels.ts";
import { lookOf } from "./items/looks.ts";

const GAP = 0.94;

export const TIER_COLORS: Readonly<Record<Tier, string>> = {
  staple: "#e9c46a",
  comfort: "#4fb3a4",
  awkward: "#e76f51",
  wildcard: "#9b6ddf",
};

export function webgl2Available(): boolean {
  try {
    return document.createElement("canvas").getContext("webgl2") !== null;
  } catch {
    return false;
  }
}

export class GameScene {
  readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  /**
   * Aiming aids (held item, landing ghost, guide lines) draw after
   * post-processing, straight to the screen and on top, so tone mapping, AO and
   * bloom never wash out the green and red cues.
   */
  private readonly overlay = new Scene();
  private readonly camera = new PerspectiveCamera(40, 1, 0.1, 200);
  private readonly items: ItemLayer;
  private readonly ghost: Mesh;
  private readonly ghostMat: MeshStandardMaterial;
  private readonly hover: Mesh;
  private readonly ghostEdges: LineSegments;
  private readonly hoverMat: MeshStandardMaterial;
  private readonly guides: LineSegments;
  private readonly raycaster = new Raycaster();
  private readonly rimPlane = new Plane(new Vector3(0, 1, 0), -BOX_H);
  private camY = 3;
  private insetTop = 0;
  private zoom = 1;
  /** Grid point the camera leans toward when zoomed in (the held item). */
  private focus = { gx: BOX_W / 2, gz: BOX_D / 2 };
  private look = new Vector3(0, 3, 0);
  private insetBottom = 0;
  private highlight = new Set<number>();
  private run: Run | null = null;
  drawCalls = 0;
  private readonly room: Room;
  private readonly box: BoxRig;
  private readonly post: Post;
  private readonly dust: Dust;
  readonly quality: QualityController;
  private readonly basePixelRatio = Math.min(window.devicePixelRatio, 2);
  private lastFrame = 0;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly reducedMotion: boolean,
    startLocation: LocationId,
  ) {
    this.renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
    this.renderer.outputColorSpace = SRGBColorSpace;
    this.renderer.setPixelRatio(this.basePixelRatio);
    // Draw calls are summed over the scene and the post passes each frame.
    this.renderer.info.autoReset = false;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFShadowMap;
    this.renderer.toneMapping = ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;

    this.room = buildRoom(this.scene, startLocation);
    this.box = buildBox();
    this.scene.add(this.box.group);
    this.post = new Post(this.renderer);
    // The overlay has its own simple light (the held item is a lit, see-through block).
    this.overlay.add(new AmbientLight("#ffffff", 1.6));
    const key = new DirectionalLight("#ffffff", 1.4);
    key.position.set(-2, 6, 4);
    this.overlay.add(key);
    this.quality = new QualityController({}, pinnedLevel(location.search));
    // Dust in the sun beam; off with reduced motion (spec) and on low power.
    this.dust = buildDust();
    this.dust.points.visible = !reducedMotion;
    this.scene.add(this.dust.points);

    // Items: one instanced mesh per shape family (items/instanced.ts).
    this.items = new ItemLayer(markAtlas(), reducedMotion);
    this.scene.add(this.items.group);

    this.ghostMat = new MeshStandardMaterial({
      color: "#3cb371",
      emissive: "#1f6b3f",
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
      toneMapped: false,
    });
    this.ghost = new Mesh(new BoxGeometry(1, 1, 1), this.ghostMat);
    // The outline draws over everything (walls included), so a low landing spot
    // behind the near wall stays visible.
    this.ghostEdges = new LineSegments(
      new EdgesGeometry(new BoxGeometry(1, 1, 1)),
      new LineBasicMaterial({ color: "#1f6b3f", depthTest: false, depthWrite: false, toneMapped: false }),
    );
    this.ghostEdges.renderOrder = 10;
    this.ghost.add(this.ghostEdges);
    this.ghost.visible = false;
    this.overlay.add(this.ghost);

    // The held item floats just above the rim, right where the player is aiming.
    // See-through with a dark outline: clearly "in hand", and the landing spot shows through it.
    this.hoverMat = new MeshStandardMaterial({ color: "#ffffff", roughness: 0.7, transparent: true, opacity: 0.5, depthWrite: false, toneMapped: false });
    this.hover = new Mesh(new BoxGeometry(1, 1, 1), this.hoverMat);
    this.hover.add(new LineSegments(new EdgesGeometry(new BoxGeometry(1, 1, 1)), new LineBasicMaterial({ color: "#2b1d12" })));
    this.hover.visible = false;
    this.overlay.add(this.hover);

    // Four corner lines from the floating item down to where it will land.
    const gg = new BufferGeometry();
    gg.setAttribute("position", new Float32BufferAttribute(new Float32Array(8 * 3), 3));
    this.guides = new LineSegments(gg, new LineBasicMaterial({ color: "#2b1d12" }));
    this.guides.visible = false;
    this.guides.frustumCulled = false;
    this.overlay.add(this.guides);

    this.applyQuality(this.quality.current);
    this.resize();
  }

  resize(): void {
    const w = this.canvas.clientWidth || window.innerWidth;
    const h = this.canvas.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  /**
   * Mirror the run's box into the item meshes. New items get a short drop.
   * `poseOf` gives each item's rotation and tip, so tipped items lie down.
   */
  sync(run: Run, now: number, poseOf: PoseOf = () => undefined): void {
    this.run = run;
    this.items.sync(run, now, poseOf, this.highlight);
  }

  /**
   * Compile every item family's shader in the background (Nanay's note is up
   * meanwhile), so the first drop of each kind doesn't hitch.
   */
  async warmUp(): Promise<void> {
    const meshes = this.items.meshes();
    const was = meshes.map((m) => m.visible);
    meshes.forEach((m) => (m.visible = true));
    try {
      // Compile for the post-processing target (the usual path) and its passes.
      await this.post.compile(this.scene, this.camera);
      await this.renderer.compileAsync(this.overlay, this.camera);
    } finally {
      meshes.forEach((m, i) => (m.visible = was[i]!));
    }
  }

  /** Which city's room to show (the run's location; on the start screen, today's Daily Box city). */
  setLocation(id: LocationId): void {
    if (this.room.location !== id) this.room.setLocation(id);
  }

  get location(): LocationId {
    return this.room.location;
  }

  /** Highlight these instance ids (removable items during the unpack); empty to clear. */
  setHighlight(iids: Iterable<number>): void {
    this.highlight = new Set(iids);
  }

  /**
   * Show the held item floating above the rim at (x, z), a landing ghost at
   * height y (green fits, red doesn't), and corner guides between them.
   */
  showPreview(itemId: string, dims: Dims, x: number, y: number, z: number, valid: boolean): void {
    const c = cellToWorld(x, z, dims);
    const sx = dims.w * GAP;
    const sy = dims.h * GAP;
    const sz = dims.d * GAP;
    this.ghost.position.set(c.x, y + dims.h / 2, c.z);
    this.ghost.scale.set(sx, sy, sz);
    this.ghostMat.color.set(valid ? "#3cb371" : "#d64545");
    this.ghostMat.emissive.set(valid ? "#1f6b3f" : "#7a1f1f");
    (this.ghostEdges.material as LineBasicMaterial).color.set(valid ? "#14532d" : "#7a1f1f");
    this.ghost.visible = true;

    const hoverY = BOX_H + 0.4;
    this.hover.position.set(c.x, hoverY + dims.h / 2, c.z);
    this.hover.scale.set(sx, sy, sz);
    this.hoverMat.color.set(lookOf(itemId).base);
    this.hover.visible = true;

    const pos = this.guides.geometry.getAttribute("position") as Float32BufferAttribute;
    const top = y + dims.h;
    let k = 0;
    for (const dx of [-sx / 2, sx / 2]) {
      for (const dz of [-sz / 2, sz / 2]) {
        pos.setXYZ(k++, c.x + dx, hoverY, c.z + dz);
        pos.setXYZ(k++, c.x + dx, Math.min(top, hoverY), c.z + dz);
      }
    }
    pos.needsUpdate = true;
    this.guides.visible = top < hoverY - 0.05;
  }

  hidePreview(): void {
    this.ghost.visible = false;
    this.hover.visible = false;
    this.guides.visible = false;
  }

  /** Continuous grid coordinates under a screen point, on the rim plane. */
  pickGrid(clientX: number, clientY: number): { gx: number; gz: number } | null {
    this.setRay(clientX, clientY);
    const hit = new Vector3();
    if (!this.raycaster.ray.intersectPlane(this.rimPlane, hit)) return null;
    return worldToGrid(hit.x, hit.z);
  }

  /** Instance id of the item under a screen point, if any. */
  pickItem(clientX: number, clientY: number): number | null {
    this.setRay(clientX, clientY);
    return this.items.pick(this.raycaster);
  }

  private setRay(clientX: number, clientY: number): void {
    const r = this.canvas.getBoundingClientRect();
    const ndc = new Vector2(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
    this.raycaster.setFromCamera(ndc, this.camera);
  }

  private stackHeight(): number {
    if (!this.run) return 0;
    let top = 0;
    for (let x = 0; x < BOX_W; x++) for (let z = 0; z < BOX_D; z++) top = Math.max(top, this.run.box.columnHeight(x, z));
    return top;
  }

  setZoom(z: number): void {
    this.zoom = z;
  }

  setFocus(gx: number, gz: number): void {
    this.focus = { gx, gz };
  }

  /** Screen space covered by HUD bars (px), so the box is framed in what's left. */
  setInsets(top: number, bottom: number): void {
    this.insetTop = top;
    this.insetBottom = bottom;
  }

  /** Flaps, tape and stamp for the seal and weigh-in; null opens the box. */
  setSeal(pose: SealPose | null): void {
    this.box.setSeal(pose);
  }

  private frameCamera(w = this.canvas.clientWidth || window.innerWidth, h = this.canvas.clientHeight || window.innerHeight): void {
    const usableH = Math.max(120, h - this.insetTop - this.insetBottom);
    // Fit the box's bounding sphere into the usable area.
    const radius = Math.hypot(BOX_W, BOX_H, BOX_D) / 2;
    const tanV = Math.tan((this.camera.fov * Math.PI) / 360) * (usableH / h);
    const tanH = tanV * (w / usableH);
    const half = Math.atan(Math.min(tanV, tanH));
    const dist = (radius * 0.86) / Math.sin(half) / this.zoom;
    // Ease the aim upward as the stack rises, so the top layer stays in view.
    const targetY = BOX_H * 0.4 + this.stackHeight() * 0.15;
    // Zoomed in, lean toward the held item so the landing spot stays on screen.
    // Lean at most 60% of the way to the held item so the walls stay in view.
    const lean = Math.min(1, (this.zoom - 1) / 0.7) * 0.6;
    const fx = lean * (this.focus.gx - BOX_W / 2);
    const fz = lean * (this.focus.gz - BOX_D / 2);
    const k = this.reducedMotion ? 1 : 0.12;
    this.camY += (targetY - this.camY) * k;
    this.look.x += (fx - this.look.x) * k;
    this.look.z += (fz - this.look.z) * k;
    this.look.y = this.camY;
    const dir = new Vector3(0, 0.86, 0.5).normalize();
    this.camera.position.copy(this.look).addScaledVector(dir, dist);
    this.camera.lookAt(this.look);
    // Shift the image so the box centres in the usable band, not the full screen.
    this.camera.setViewOffset(w, h, 0, (this.insetBottom - this.insetTop) / 2, w, h);
  }

  render(now: number): void {
    if (this.lastFrame && this.quality.frame(now - this.lastFrame)) this.applyQuality(this.quality.current);
    this.lastFrame = now;
    this.frameCamera();

    this.items.animate(now);
    this.dust.update(now, this.renderer.getPixelRatio());

    this.renderer.info.reset();
    const q = this.quality.current;
    if (q.ao || q.bloom) this.post.render(this.scene, this.camera, { ao: q.ao, bloom: q.bloom });
    else {
      this.renderer.setRenderTarget(null);
      this.renderer.render(this.scene, this.camera);
    }
    if (this.ghost.visible || this.hover.visible) {
      this.renderer.autoClear = false;
      this.renderer.clearDepth();
      this.renderer.render(this.overlay, this.camera);
      this.renderer.autoClear = true;
    }
    this.drawCalls = this.renderer.info.render.calls;
  }

  /**
   * A clean still of the box at w × h CSS px (no HUD, no aiming aids, full
   * quality, camera settled), as a data URL. For the no-WebGL2 still and the
   * result card. Read back in the same task as the render, so the drawing
   * buffer needs no preserveDrawingBuffer.
   */
  captureFrame(w: number, h: number, type = "image/webp", quality = 0.8): string {
    const ratio = this.renderer.getPixelRatio();
    const insets = [this.insetTop, this.insetBottom] as const;
    const aids = [this.ghost.visible, this.hover.visible, this.guides.visible] as const;
    this.hidePreview();
    this.insetTop = this.insetBottom = 0;
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    const k = this.camY;
    const zoom = this.zoom;
    const dust = this.dust.points.visible;
    // A little room around the box, and no dust specks frozen in mid-air.
    this.zoom = 0.85;
    this.dust.points.visible = false;
    // Settle the camera at once rather than easing.
    for (let i = 0; i < 60; i++) this.frameCamera(w, h);
    this.post.render(this.scene, this.camera, { ao: true, bloom: true });
    const url = this.canvas.toDataURL(type, quality);
    this.camY = k;
    this.zoom = zoom;
    this.dust.points.visible = dust;
    [this.insetTop, this.insetBottom] = insets;
    [this.ghost.visible, this.hover.visible, this.guides.visible] = aids;
    this.renderer.setPixelRatio(ratio);
    this.resize();
    return url;
  }

  private applyQuality(q: QualityLevel): void {
    this.dust.points.visible = q.dust && !this.reducedMotion;
    const ratio = this.basePixelRatio * q.scale;
    if (this.renderer.getPixelRatio() !== ratio) {
      this.renderer.setPixelRatio(ratio);
      this.resize();
    }
  }

  dispose(): void {
    this.post.dispose();
    this.renderer.dispose();
  }
}
