import { Vector3 } from 'three';
import type { Physics } from '../core/physics';
import { MOVE as M } from '../data/movement';

export interface Ledge {
  /** Point on the lip where hands go. */
  edge: Vector3;
  /** Horizontal, pointing out of the wall towards the player. */
  normal: Vector3;
  /** Level enough to hang from (a gable's sloping edge is not). */
  level: boolean;
  /** Where the player ends up after climbing on top, if there is room. */
  stand: { at: Vector3; sneak: boolean } | null;
}

const DOWN = new Vector3(0, -1, 0);
const STEP = 0.12;

/** Lift needed so a round-bottomed body sits on a slope without sinking in. */
const slopeLift = (ny: number) => M.radius * (1 / Math.max(ny, 0.6) - 1) + 0.03;

/** Height of a lip just inside a wall face, or null. */
function lipAt(phys: Physics, face: Vector3, inward: Vector3, y: number, depth: number) {
  const from = face.clone().addScaledVector(inward, 0.06).setY(y);
  const h = phys.ray(from, DOWN, depth);
  return h && h.t > 0 && h.normal.y > 0.65 ? h : null;
}

export function standSpot(phys: Physics, edge: Vector3, normal: Vector3): Ledge['stand'] {
  const at = edge.clone().addScaledVector(normal, -0.4);
  const h = phys.ray(at.clone().setY(edge.y + 0.7), DOWN, 1.1);
  if (h && h.t === 0) return null;
  at.y = h && h.normal.y > 0.65 ? Math.max(edge.y, h.point.y) + slopeLift(h.normal.y) : edge.y + 0.03;
  if (phys.capsuleFree(at, M.standHeight, M.radius)) return { at, sneak: false };
  if (phys.capsuleFree(at, M.sneakHeight, M.radius)) return { at, sneak: true };
  return null;
}

/** Look at the wall ahead and list the lips on it, lowest first. */
export function findLedges(phys: Physics, feet: Vector3, dir: Vector3, minH: number, maxH: number, reach: number): Ledge[] {
  const out: Ledge[] = [];
  // Rays start behind the player so an overhanging roof edge is still seen from outside.
  const back = 0.45;
  let prev: { face: Vector3; normal: Vector3; dist: number; grab: boolean } | null = null;
  for (let h = minH - STEP; h <= maxH + STEP; h += STEP) {
    const from = feet.clone().addScaledVector(dir, -back);
    from.y += h;
    let hit = phys.ray(from, dir, reach + back);
    if (hit && hit.t === 0) {
      from.addScaledVector(dir, back);
      hit = phys.ray(from, dir, reach);
      if (hit) hit.t += back;
    }
    const wall = hit && hit.t > back && Math.abs(hit.normal.y) < 0.3 && hit.normal.dot(dir) < -0.45 ? hit : null;
    // Skimming a roof slope just above its edge counts as being past the wall.
    const dist = hit && hit.normal.y < 0.65 ? hit.t : Infinity;
    if (prev && dist > prev.dist + 0.1) {
      const inward = prev.normal.clone().negate();
      const lip = lipAt(phys, prev.face, inward, feet.y + h + 0.1, STEP + 0.18);
      const rel = lip ? lip.point.y - feet.y : -1;
      if (lip && lip.grab && prev.grab && rel >= minH - 0.02 && rel <= maxH) {
        const edge = prev.face.clone().setY(lip.point.y);
        const side = new Vector3(prev.normal.z, 0, -prev.normal.x);
        const ends = [-0.22, 0.22].map((s) =>
          lipAt(phys, prev!.face.clone().addScaledVector(side, s), inward, edge.y + 0.2, 0.4));
        const level = ends.every((e) => e && Math.abs(e.point.y - edge.y) < 0.06);
        out.push({ edge, normal: prev.normal, level, stand: standSpot(phys, edge, prev.normal) });
      }
    }
    prev = wall ? { face: wall.point, normal: wall.normal.clone().setY(0).normalize(), dist, grab: wall.grab } : null;
  }
  return out;
}

/** The lip of a drop in front of someone standing on top of it. */
export function findDrop(phys: Physics, feet: Vector3, dir: Vector3): Ledge | null {
  const ahead = feet.clone().addScaledVector(dir, 1.05);
  ahead.y += 0.3;
  const ground = phys.ray(ahead, DOWN, 2.6);
  if (ground) return null;
  const back = dir.clone().negate();
  for (let d = 0.12; d < 0.95; d += 0.1) {
    const from = ahead.clone().setY(feet.y - d);
    const face = phys.ray(from, back, 1.3);
    if (!face || face.t === 0 || Math.abs(face.normal.y) > 0.3 || face.normal.dot(dir) < 0.6 || !face.grab) continue;
    const normal = face.normal.clone().setY(0).normalize();
    const lip = lipAt(phys, face.point, normal.clone().negate(), feet.y + 0.3, 1.4);
    if (!lip) continue;
    return { edge: face.point.clone().setY(lip.point.y), normal, level: true, stand: null };
  }
  return null;
}
