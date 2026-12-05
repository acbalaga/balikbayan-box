/**
 * Grey-box scene: room floor, open box, items as ONE instanced mesh, and a ghost
 * showing where the held item will land. Stage 4 swaps materials and geometry,
 * keeping the instanced structure and the draw-call budget.
 */
import {
  AmbientLight,
  BoxGeometry,
  BufferGeometry,
  Color,
  DirectionalLight,
  DoubleSide,
  EdgesGeometry,
  Float32BufferAttribute,
  HemisphereLight,
  InstancedMesh,
  LineBasicMaterial,
  LineSegments,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  PCFShadowMap,
  PerspectiveCamera,
  Plane,
  PlaneGeometry,
  Quaternion,
  Raycaster,
  Scene,
  SRGBColorSpace,
  Vector2,
  Vector3,
  WebGLRenderer,
} from "three";
import { BOX_D, BOX_H, BOX_W, CATALOG, catalogById, type Dims, type Run, type Tier } from "@balikbayan/core";
import { cellToWorld, worldToGrid } from "../input/mapping.ts";

const MAX_ITEMS = 160;
const GAP = 0.94;

export const TIER_COLORS: Readonly<Record<Tier, string>> = {
  staple: "#e9c46a",
  comfort: "#4fb3a4",
  awkward: "#e76f51",
  wildcard: "#9b6ddf",
};

/** Per-item colour: tier hue, lightness nudged by catalog position so neighbours differ. */
function itemColor(itemId: string): Color {
  const item = catalogById(itemId);
  const k = CATALOG.indexOf(item);
  const c = new Color(TIER_COLORS[item.tier]);
  c.offsetHSL(0, 0, ((k * 37) % 9) / 60 - 0.07);
  return c;
}

export function webgl2Available(): boolean {
  try {
    return document.createElement("canvas").getContext("webgl2") !== null;
  } catch {
    return false;
  }
}

interface DropAnim {
  iid: number;
  start: number;
  from: number;
}

export class GameScene {
  readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly camera = new PerspectiveCamera(40, 1, 0.1, 200);
  private readonly items: InstancedMesh;
  private readonly ghost: Mesh;
  private readonly ghostMat: MeshStandardMaterial;
  private readonly hover: Mesh;
  private readonly ghostEdges: LineSegments;
  private readonly hoverMat: MeshStandardMaterial;
  private readonly guides: LineSegments;
  private readonly raycaster = new Raycaster();
  private readonly rimPlane = new Plane(new Vector3(0, 1, 0), -BOX_H);
  private instanceIds: number[] = [];
  private known = new Set<number>();
  private drops: DropAnim[] = [];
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

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly reducedMotion: boolean,
  ) {
    this.renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
    this.renderer.outputColorSpace = SRGBColorSpace;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFShadowMap;
    this.scene.background = new Color("#f3e6d3");

    // Lights: warm late-afternoon key from the window side.
    this.scene.add(new HemisphereLight("#fff4e0", "#8a6a4a", 1.1));
    this.scene.add(new AmbientLight("#ffffff", 0.25));
    const sun = new DirectionalLight("#ffe2b8", 2.2);
    sun.position.set(-9, 16, 7);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    const sc = sun.shadow.camera;
    sc.left = -9;
    sc.right = 9;
    sc.top = 9;
    sc.bottom = -9;
    sc.near = 1;
    sc.far = 40;
    this.scene.add(sun);

    // Room floor.
    const floor = new Mesh(new PlaneGeometry(60, 60), new MeshStandardMaterial({ color: "#c99f74", roughness: 0.9 }));
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -0.06;
    floor.receiveShadow = true;
    this.scene.add(floor);

    this.buildBox();

    // Items: one instanced mesh, unit cube scaled per instance.
    this.items = new InstancedMesh(
      new BoxGeometry(1, 1, 1),
      new MeshStandardMaterial({ color: "#ffffff", roughness: 0.75 }),
      MAX_ITEMS,
    );
    this.items.count = 0;
    this.items.castShadow = true;
    this.items.receiveShadow = true;
    this.items.setColorAt(0, new Color("#ffffff"));
    this.scene.add(this.items);

    this.ghostMat = new MeshStandardMaterial({
      color: "#3cb371",
      emissive: "#1f6b3f",
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
    });
    this.ghost = new Mesh(new BoxGeometry(1, 1, 1), this.ghostMat);
    this.ghostEdges = new LineSegments(new EdgesGeometry(new BoxGeometry(1, 1, 1)), new LineBasicMaterial({ color: "#1f6b3f" }));
    this.ghost.add(this.ghostEdges);
    this.ghost.visible = false;
    this.scene.add(this.ghost);

    // The held item floats just above the rim, right where the player is aiming.
    // See-through with a dark outline: clearly "in hand", and the landing spot shows through it.
    this.hoverMat = new MeshStandardMaterial({ color: "#ffffff", roughness: 0.7, transparent: true, opacity: 0.5, depthWrite: false });
    this.hover = new Mesh(new BoxGeometry(1, 1, 1), this.hoverMat);
    this.hover.add(new LineSegments(new EdgesGeometry(new BoxGeometry(1, 1, 1)), new LineBasicMaterial({ color: "#2b1d12" })));
    this.hover.visible = false;
    this.scene.add(this.hover);

    // Four corner lines from the floating item down to where it will land.
    const gg = new BufferGeometry();
    gg.setAttribute("position", new Float32BufferAttribute(new Float32Array(8 * 3), 3));
    this.guides = new LineSegments(gg, new LineBasicMaterial({ color: "#2b1d12" }));
    this.guides.visible = false;
    this.guides.frustumCulled = false;
    this.scene.add(this.guides);

    this.resize();
  }

  private buildBox(): void {
    const cardboard = new MeshStandardMaterial({ color: "#b8865a", roughness: 0.95 });
    const bottom = new Mesh(new BoxGeometry(BOX_W + 0.2, 0.06, BOX_D + 0.2), cardboard);
    bottom.position.y = -0.03;
    bottom.receiveShadow = true;
    this.scene.add(bottom);

    // Walls: see-through so the packing stays visible.
    const wallMat = new MeshStandardMaterial({
      color: "#b8865a",
      transparent: true,
      opacity: 0.18,
      side: DoubleSide,
      depthWrite: false,
    });
    const walls = new Mesh(new BoxGeometry(BOX_W, BOX_H, BOX_D), wallMat);
    walls.position.y = BOX_H / 2;
    this.scene.add(walls);

    const edges = new LineSegments(
      new EdgesGeometry(new BoxGeometry(BOX_W, BOX_H, BOX_D)),
      new LineBasicMaterial({ color: "#6b4a2c" }),
    );
    edges.position.y = BOX_H / 2;
    this.scene.add(edges);

    // Floor grid, one line per cell.
    const pts: number[] = [];
    const x0 = -BOX_W / 2;
    const z0 = -BOX_D / 2;
    for (let x = 0; x <= BOX_W; x++) pts.push(x0 + x, 0.01, z0, x0 + x, 0.01, z0 + BOX_D);
    for (let z = 0; z <= BOX_D; z++) pts.push(x0, 0.01, z0 + z, x0 + BOX_W, 0.01, z0 + z);
    const g = new BufferGeometry();
    g.setAttribute("position", new Float32BufferAttribute(pts, 3));
    this.scene.add(new LineSegments(g, new LineBasicMaterial({ color: "#8d6440", transparent: true, opacity: 0.5 })));
  }

  resize(): void {
    const w = this.canvas.clientWidth || window.innerWidth;
    const h = this.canvas.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  /** Mirror the run's box into the instanced mesh. New items get a short drop. */
  sync(run: Run, now: number): void {
    this.run = run;
    const ids = run.box.placedIds();
    const m = new Matrix4();
    const q = new Quaternion();
    this.instanceIds = ids;
    const seen = new Set<number>();
    ids.forEach((iid, i) => {
      seen.add(iid);
      const p = run.box.placementOf(iid)!;
      if (!this.known.has(iid) && !this.reducedMotion) {
        this.drops.push({ iid, start: now, from: BOX_H + 1.5 - p.y });
      }
      const c = cellToWorld(p.x, p.z, p.dims);
      m.compose(
        new Vector3(c.x, p.y + p.dims.h / 2, c.z),
        q,
        new Vector3(p.dims.w * GAP, p.dims.h * GAP, p.dims.d * GAP),
      );
      this.items.setMatrixAt(i, m);
      const col = itemColor(run.itemOf(iid)!.itemId);
      // Higher layers a little lighter, so stack height reads at a glance.
      col.offsetHSL(0, 0, (p.y / BOX_H) * 0.14 - 0.05);
      if (this.highlight.size > 0) {
        if (this.highlight.has(iid)) col.offsetHSL(0, 0.1, 0.12);
        else col.multiplyScalar(0.55);
      }
      this.items.setColorAt(i, col);
    });
    this.known = seen;
    this.items.count = ids.length;
    this.items.instanceMatrix.needsUpdate = true;
    if (this.items.instanceColor) this.items.instanceColor.needsUpdate = true;
    this.items.computeBoundingSphere();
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
    this.hoverMat.color.copy(itemColor(itemId));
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
    const hits = this.raycaster.intersectObject(this.items, false);
    const id = hits[0]?.instanceId;
    return id === undefined ? null : (this.instanceIds[id] ?? null);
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

  private frameCamera(): void {
    const w = this.canvas.clientWidth || window.innerWidth;
    const h = this.canvas.clientHeight || window.innerHeight;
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
    this.frameCamera();

    // Drop animation: move the newest items down from above the rim.
    if (this.drops.length > 0) {
      const m = new Matrix4();
      const pos = new Vector3();
      const q = new Quaternion();
      const scl = new Vector3();
      this.drops = this.drops.filter((d) => {
        const i = this.instanceIds.indexOf(d.iid);
        if (i < 0) return false;
        const k = Math.min(1, (now - d.start) / 220);
        const p = this.run!.box.placementOf(d.iid)!;
        const c = cellToWorld(p.x, p.z, p.dims);
        const off = d.from * (1 - k * k);
        pos.set(c.x, p.y + p.dims.h / 2 + off, c.z);
        scl.set(p.dims.w * GAP, p.dims.h * GAP, p.dims.d * GAP);
        m.compose(pos, q, scl);
        this.items.setMatrixAt(i, m);
        this.items.instanceMatrix.needsUpdate = true;
        return k < 1;
      });
    }

    this.renderer.render(this.scene, this.camera);
    this.drawCalls = this.renderer.info.render.calls;
  }

  dispose(): void {
    this.renderer.dispose();
  }
}
