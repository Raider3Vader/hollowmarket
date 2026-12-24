import { Vector3 } from 'three';
import type { HouseDef, MapDef, Mat, Side } from './types';

export type Solid =
  | { kind: 'box'; center: Vector3; half: Vector3; yaw: number; mat: Mat; grab: boolean; visible: boolean }
  | { kind: 'roof'; points: Vector3[]; ridge: 'x' | 'z'; mat: Mat; grab: boolean; visible: boolean }
  | { kind: 'ramp'; points: Vector3[]; mat: Mat; grab: boolean; visible: boolean };

export interface Climb {
  kind: 'ladder' | 'vine';
  /** Middle of the climbable face, at y = 0. */
  origin: Vector3;
  normal: Vector3;
  along: Vector3;
  halfWidth: number;
  top: number;
}

export const SIDE_NORMAL: Record<Side, [number, number]> = { n: [0, -1], s: [0, 1], e: [1, 0], w: [-1, 0] };
export const overhangOf = (h: HouseDef) => h.overhang ?? 0.3;

/** Turn a map's data into solid shapes, used by both physics and drawing. */
export function compileMap(map: MapDef): { solids: Solid[]; climbs: Climb[] } {
  const solids: Solid[] = [];
  const climbs: Climb[] = [];
  const box = (x: number, y: number, z: number, w: number, h: number, d: number, mat: Mat, o: { yaw?: number; grab?: boolean; visible?: boolean } = {}) =>
    solids.push({
      kind: 'box', center: new Vector3(x, y + h / 2, z), half: new Vector3(w / 2, h / 2, d / 2),
      yaw: ((o.yaw ?? 0) * Math.PI) / 180, mat, grab: o.grab ?? true, visible: o.visible ?? true,
    });

  const g = map.extent * 2 + 8;
  box(0, -2, 0, g, 2, g, 'ground', { grab: false });

  const houses = new Map(map.houses.map((h) => [h.id, h]));
  const house = (id: string) => {
    const h = houses.get(id);
    if (!h) throw new Error(`Map ${map.id}: no house called ${id}`);
    return h;
  };

  for (const h of map.houses) {
    const [x0, x1] = h.x, [z0, z1] = h.z, o = overhangOf(h);
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
    const wall = h.brutal ? 'concrete' : h.wall ?? 'plaster';
    box(cx, 0, cz, x1 - x0, h.h - 0.25, z1 - z0, wall, { visible: !h.brutal });
    if (h.roof === 'flat') {
      box(cx, h.h - 0.25, cz, x1 - x0 + 2 * o, 0.25, z1 - z0 + 2 * o, 'stone');
      continue;
    }
    const X0 = x0 - o, X1 = x1 + o, Z0 = z0 - o, Z1 = z1 + o;
    const span = h.roof === 'x' ? (Z1 - Z0) / 2 : (X1 - X0) / 2;
    const top = h.h + span * Math.tan(((h.pitch ?? 34) * Math.PI) / 180);
    const p: Vector3[] = [];
    for (const y of [h.h - 0.25, h.h]) p.push(new Vector3(X0, y, Z0), new Vector3(X1, y, Z0), new Vector3(X1, y, Z1), new Vector3(X0, y, Z1));
    if (h.roof === 'x') p.push(new Vector3(X0, top, cz), new Vector3(X1, top, cz));
    else p.push(new Vector3(cx, top, Z0), new Vector3(cx, top, Z1));
    solids.push({ kind: 'roof', points: p, ridge: h.roof, mat: h.brutal ? 'slate' : 'roof', grab: true, visible: true });
  }

  /** A point on a house wall, pushed out by `out` metres. */
  const onSide = (h: HouseDef, side: Side, at: number, out: number) => {
    const [nx, nz] = SIDE_NORMAL[side];
    return new Vector3(
      nx ? (nx > 0 ? h.x[1] : h.x[0]) + nx * out : at, 0,
      nz ? (nz > 0 ? h.z[1] : h.z[0]) + nz * out : at);
  };

  for (const t of map.trims) {
    const h = house(t.house), o = overhangOf(h), ew = t.side === 'e' || t.side === 'w';
    const [lo, hi] = ew ? h.z : h.x;
    const from = t.from ?? lo, to = t.to ?? hi;
    const c = onSide(h, t.side, (from + to) / 2, o / 2);
    box(c.x, t.y - 0.22, c.z, ew ? o : to - from, 0.22, ew ? to - from : o, h.brutal ? 'edge' : 'timber');
  }

  for (const c of map.climbs) {
    const h = house(c.house), o = overhangOf(h), [nx, nz] = SIDE_NORMAL[c.side];
    const top = c.top ?? h.h, w = c.width ?? 0.7;
    // Vines fill the space under the eaves; a ladder stands just clear of them.
    const face = c.kind === 'vine' ? o : o + 0.06;
    if (c.kind === 'vine') {
      const m = onSide(h, c.side, c.at, o / 2);
      box(m.x, 0, m.z, nx ? o : w, h.h - 0.25, nx ? w : o, 'vine', { grab: false });
    }
    climbs.push({
      kind: c.kind, origin: onSide(h, c.side, c.at, face), normal: new Vector3(nx, 0, nz),
      along: new Vector3(-nz, 0, nx), halfWidth: w / 2, top,
    });
  }

  for (const s of map.stairs) {
    const [x0, x1] = s.x, [z0, z1] = s.z, [nx, nz] = SIDE_NORMAL[s.up];
    const hi = (x: number, z: number) => (nx ? (nx > 0 ? x === x1 : x === x0) : nz > 0 ? z === z1 : z === z0);
    const pts: Vector3[] = [];
    for (const x of s.x) for (const z of s.z) {
      pts.push(new Vector3(x, 0, z));
      if (hi(x, z)) pts.push(new Vector3(x, s.h, z));
    }
    // One smooth ramp to walk on; the drawn steps are only for looks.
    solids.push({ kind: 'ramp', points: pts, mat: 'stone', grab: false, visible: false });
  }

  for (const b of map.boxes)
    box(...b.at, ...b.size, b.mat, { yaw: b.yaw, grab: !b.noGrab, visible: !b.hidden && !b.face });

  return { solids, climbs };
}
