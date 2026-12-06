/**
 * Items in the box: one InstancedMesh per shape family, so the whole pile
 * costs one draw call per family (two with the shadow pass) however full the
 * box gets. Mirrors the run's placements; never the source of truth.
 */
import {
  Color,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  type Raycaster,
  type Texture,
} from "three";
import { BOX_H, catalogById, type Placement, type Run } from "@balikbayan/core";
import { familyGeometry } from "./geometry.ts";
import { itemMaterial } from "./itemMaterial.ts";
import { FAMILIES, lookOf, type Family, type Part } from "./looks.ts";
import { inferPose, itemToWorld, partMatrix, type Pose } from "./pose.ts";

/** Instances per family; a box full of the smallest multi-packs stays under this. */
const CAPACITY = 640;
/** Items shrink a little about their centre so neighbours read as separate. */
const GAP = 0.95;
const FALL_MS = 220;
const SQUASH_MS = 170;

interface Slot {
  family: Family;
  index: number;
  rest: Matrix4;
}

interface FamilyMesh {
  mesh: InstancedMesh;
  base: InstancedBufferAttribute;
  accent: InstancedBufferAttribute;
  ink: InstancedBufferAttribute;
  meta: InstancedBufferAttribute;
  /** Item instance id for each instance index. */
  owner: number[];
}

interface Anim {
  iid: number;
  start: number;
  /** Height (cells) the item falls from, above its resting place. */
  from: number;
  /** Bottom of the item, for the squash pivot. */
  floor: number;
  cx: number;
  cz: number;
}

const linear = new Map<string, Color>();
function lin(hex: string): Color {
  let c = linear.get(hex);
  if (!c) linear.set(hex, (c = new Color(hex)));
  return c;
}

export type PoseOf = (iid: number) => Pose | undefined;

export interface Shown {
  iid: number;
  itemId: string;
  placement: Placement;
  pose: Pose;
}

export class ItemLayer {
  readonly group = new Group();
  private readonly families = new Map<Family, FamilyMesh>();
  private slots = new Map<number, Slot[]>();
  private known = new Set<number>();
  private anims: Anim[] = [];

  constructor(
    marks: Texture,
    private readonly reducedMotion: boolean,
  ) {
    for (const f of FAMILIES) {
      // Each family's geometry is cloned so its instance attributes are its own.
      const geo = familyGeometry(f).clone();
      const attr = (size: number) => {
        const a = new InstancedBufferAttribute(new Float32Array(CAPACITY * size), size);
        a.setUsage(35048); // DynamicDrawUsage
        return a;
      };
      const fm: FamilyMesh = {
        mesh: new InstancedMesh(geo, itemMaterial(f, marks), CAPACITY),
        base: attr(3),
        accent: attr(3),
        ink: attr(3),
        meta: attr(4),
        owner: [],
      };
      geo.setAttribute("aBase", fm.base);
      geo.setAttribute("aAccent", fm.accent);
      geo.setAttribute("aInk", fm.ink);
      geo.setAttribute("aMeta", fm.meta);
      fm.mesh.count = 0;
      fm.mesh.visible = false;
      fm.mesh.castShadow = true;
      fm.mesh.receiveShadow = true;
      fm.mesh.name = `items-${f}`;
      this.families.set(f, fm);
      this.group.add(fm.mesh);
    }
  }

  /** The meshes, for warming up shader compiles. */
  meshes(): InstancedMesh[] {
    return [...this.families.values()].map((f) => f.mesh);
  }

  /**
   * Mirror the run's box. New items fall in from above the rim and squash on
   * landing. `highlight` brightens those items and dims the rest (the unpack).
   */
  sync(run: Run, now: number, poseOf: PoseOf, highlight: ReadonlySet<number>): void {
    const shown: Shown[] = run.box.placedIds().map((iid) => {
      const p = run.box.placementOf(iid)!;
      const itemId = run.itemOf(iid)!.itemId;
      return { iid, itemId, placement: p, pose: poseOf(iid) ?? inferPose(catalogById(itemId), p.dims) };
    });
    this.show(shown, now, highlight);
  }

  /** Draw exactly these items (the run's box, or the dev gallery). */
  show(shown: readonly Shown[], now: number, highlight: ReadonlySet<number> = new Set()): void {
    for (const fm of this.families.values()) {
      fm.mesh.count = 0;
      fm.owner.length = 0;
    }
    const slots = new Map<number, Slot[]>();
    const seen = new Set<number>();
    const item = new Matrix4();
    const part = new Matrix4();

    for (const { iid, itemId, placement: p, pose } of shown) {
      seen.add(iid);
      const size = catalogById(itemId);
      itemToWorld(size, p, pose, GAP, item);

      if (!this.known.has(iid) && !this.reducedMotion) {
        this.anims.push({
          iid,
          start: now,
          from: BOX_H + 1.5 - p.y,
          floor: p.y,
          cx: item.elements[12]!,
          cz: item.elements[14]!,
        });
      }

      // Higher layers a touch lighter, so stack height reads at a glance.
      let tint = 0.95 + (p.y / BOX_H) * 0.14;
      if (highlight.size > 0) tint *= highlight.has(iid) ? 1.25 : 0.55;

      const mine: Slot[] = [];
      for (const pt of lookOf(itemId).parts) {
        const fm = this.families.get(pt.family)!;
        const i = fm.mesh.count;
        if (i >= CAPACITY) continue;
        const rest = new Matrix4().multiplyMatrices(item, partMatrix(pt.min, pt.max, part));
        fm.mesh.setMatrixAt(i, rest);
        this.writeAttrs(fm, i, pt, iid, tint);
        fm.owner[i] = iid;
        fm.mesh.count = i + 1;
        mine.push({ family: pt.family, index: i, rest });
      }
      slots.set(iid, mine);
    }

    this.slots = slots;
    this.known = seen;
    this.anims = this.anims.filter((a) => seen.has(a.iid));
    for (const fm of this.families.values()) {
      fm.mesh.visible = fm.mesh.count > 0;
      fm.mesh.instanceMatrix.needsUpdate = true;
      for (const a of [fm.base, fm.accent, fm.ink, fm.meta]) a.needsUpdate = true;
      fm.mesh.computeBoundingSphere();
      fm.mesh.computeBoundingBox();
    }
    this.animate(now);
  }

  private writeAttrs(fm: FamilyMesh, i: number, pt: Part, iid: number, tint: number): void {
    const b = lin(pt.base);
    const a = lin(pt.accent);
    const k = lin(pt.ink);
    fm.base.setXYZ(i, b.r, b.g, b.b);
    fm.accent.setXYZ(i, a.r, a.g, a.b);
    fm.ink.setXYZ(i, k.r, k.g, k.b);
    fm.meta.setXYZW(i, pt.pattern, pt.mark, (iid * 7.31) % 13, tint);
  }

  /** Advance falls and squashes. Returns true while anything is moving. */
  animate(now: number): boolean {
    if (this.anims.length === 0) return false;
    const m = new Matrix4();
    const t = new Matrix4();
    const touched = new Set<FamilyMesh>();
    this.anims = this.anims.filter((a) => {
      const slots = this.slots.get(a.iid);
      if (!slots) return false;
      const dt = now - a.start;
      const fall = Math.min(1, dt / FALL_MS);
      const off = a.from * (1 - fall * fall);
      // After landing, a short squash about the item's bottom.
      const u = Math.max(0, Math.min(1, (dt - FALL_MS) / SQUASH_MS));
      const sq = fall < 1 ? 0 : 0.09 * Math.sin(Math.PI * u);
      for (const s of slots) {
        const fm = this.families.get(s.family)!;
        m.makeTranslation(0, off, 0);
        if (sq > 0) {
          m.multiply(t.makeTranslation(a.cx, a.floor, a.cz));
          m.multiply(t.makeScale(1 + sq * 0.5, 1 - sq, 1 + sq * 0.5));
          m.multiply(t.makeTranslation(-a.cx, -a.floor, -a.cz));
        }
        m.multiply(s.rest);
        fm.mesh.setMatrixAt(s.index, m);
        touched.add(fm);
      }
      return dt < FALL_MS + SQUASH_MS;
    });
    for (const fm of touched) fm.mesh.instanceMatrix.needsUpdate = true;
    return this.anims.length > 0;
  }

  /** Item instance id under the ray, if any. */
  pick(raycaster: Raycaster): number | null {
    const hits = raycaster.intersectObjects(
      [...this.families.values()].filter((f) => f.mesh.visible).map((f) => f.mesh),
      false,
    );
    for (const h of hits) {
      const fm = this.families.get(h.object.name.replace("items-", "") as Family);
      const iid = h.instanceId === undefined ? undefined : fm?.owner[h.instanceId];
      if (iid !== undefined) return iid;
    }
    return null;
  }
}
