/**
 * Where an item's parts go in the world, for a placement and the rotation and
 * tip the player chose. Matches core's orientedDims: tip lays the item on its
 * back (the label then faces up, toward the camera), and each quarter turn
 * spins it about the vertical.
 */
import { Matrix4, Quaternion, Vector3 } from "three";
import { BOX_D, BOX_W, orientedDims, type Dims, type Placement, type Rot } from "@balikbayan/core";

export interface Pose {
  rot: Rot;
  tip: boolean;
}

/**
 * A pose that gives these placed dims, for when the move isn't known (e.g. a
 * placement made outside this session). Prefers no tip and no turn.
 */
export function inferPose(size: Dims, placed: Dims): Pose {
  for (const tip of [false, true])
    for (const rot of [0, 1] as Rot[]) {
      const o = orientedDims(size, rot, tip);
      if (o.w === placed.w && o.d === placed.d && o.h === placed.h) return { rot, tip };
    }
  return { rot: 0, tip: false };
}

/**
 * Canonical item frame (x 0..w, y 0..h, z 0..d, in cells) to world, for an
 * item of catalog size `size` placed at `p`. `gap` shrinks the item about its
 * centre so neighbours read as separate.
 */
export function itemToWorld(size: Dims, p: Placement, pose: Pose, gap: number, out = new Matrix4()): Matrix4 {
  const cx = p.x + p.dims.w / 2 - BOX_W / 2;
  const cz = p.z + p.dims.d / 2 - BOX_D / 2;
  const cy = p.y + p.dims.h / 2;
  out.makeTranslation(cx, cy, cz);
  const t = new Matrix4();
  if (pose.rot !== 0) out.multiply(t.makeRotationY((pose.rot * Math.PI) / 2));
  // Tip backward about x: the top swings away from the camera, the front faces up.
  if (pose.tip) out.multiply(t.makeRotationX(-Math.PI / 2));
  out.multiply(t.makeScale(gap, gap, gap));
  out.multiply(t.makeTranslation(-size.w / 2, -size.h / 2, -size.d / 2));
  return out;
}

const IDENTITY = new Quaternion();

/** Part box (canonical min/max) to a unit-cube instance matrix in the item frame. */
export function partMatrix(min: readonly number[], max: readonly number[], out = new Matrix4()): Matrix4 {
  return out.compose(
    new Vector3((min[0]! + max[0]!) / 2, (min[1]! + max[1]!) / 2, (min[2]! + max[2]!) / 2),
    IDENTITY,
    new Vector3(max[0]! - min[0]!, max[1]! - min[1]!, max[2]! - min[2]!),
  );
}
