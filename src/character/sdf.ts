/** Soft shapes joined into one skin. Clothes are the same body shapes made a
 *  little larger, so they always fit and never cross each other. */
export type V3 = [number, number, number];

export interface Prim {
  a: V3;
  b: V3;
  ra: number;
  rb: number;
  /** Stretch around the middle of the shape. */
  s?: V3;
  bone: number;
}

export interface Layer {
  prims: Prim[];
  cuts?: Prim[];
  /** How soft the edges of the cuts are. */
  cutK?: number;
  /** Grow every shape by this much. */
  grow?: number;
  /** Keep only a skin this thick (hoods, straps). */
  shell?: number;
  /** Keep only a slab: normal, distance, half width. */
  slabs?: { n: V3; d: number; half: number }[];
  k?: number;
  res?: number;
  color: string;
  rough: number;
  metal?: number;
  /** 0 leather, 1 cloth: picks the surface grain. */
  cloth?: number;
}

export interface Skin { position: number[]; normal: number[]; index: number[]; bones: number[]; weights: number[] }

export const ball = (a: V3, r: number, bone: number, s?: V3): Prim => ({ a, b: a, ra: r, rb: r, s, bone });
export const cone = (a: V3, b: V3, ra: number, rb: number, bone: number, s?: V3): Prim => ({ a, b, ra, rb, s, bone });

function primDist(p: Prim, x: number, y: number, z: number): number {
  let ax = p.a[0], ay = p.a[1], az = p.a[2], bx = p.b[0], by = p.b[1], bz = p.b[2], k = 1;
  if (p.s) {
    const cx = (ax + bx) / 2, cy = (ay + by) / 2, cz = (az + bz) / 2, [sx, sy, sz] = p.s;
    x = cx + (x - cx) / sx; y = cy + (y - cy) / sy; z = cz + (z - cz) / sz;
    ax = cx + (ax - cx) / sx; ay = cy + (ay - cy) / sy; az = cz + (az - cz) / sz;
    bx = cx + (bx - cx) / sx; by = cy + (by - cy) / sy; bz = cz + (bz - cz) / sz;
    k = Math.min(sx, sy, sz);
  }
  const dx = bx - ax, dy = by - ay, dz = bz - az, l = dx * dx + dy * dy + dz * dz;
  const t = l < 1e-9 ? 0 : Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy + (z - az) * dz) / l));
  const d = Math.hypot(x - ax - dx * t, y - ay - dy * t, z - az - dz * t) - (p.ra + (p.rb - p.ra) * t);
  return d * (d > 0 ? k : 1);
}

const smin = (a: number, b: number, k: number) => {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - (h * h * k) / 4;
};

function layerDist(l: Layer, x: number, y: number, z: number): number {
  const k = l.k ?? 0.04;
  let d = 1e3;
  for (const p of l.prims) d = smin(d, primDist(p, x, y, z), k);
  d -= l.grow ?? 0;
  if (l.shell) d = Math.max(d, -(d + l.shell));
  for (const c of l.cuts ?? []) d = -smin(-d, primDist(c, x, y, z), l.cutK ?? 0.012);
  for (const s of l.slabs ?? []) d = -smin(-d, s.half - Math.abs(x * s.n[0] + y * s.n[1] + z * s.n[2] - s.d), 0.014);
  return d;
}

/** Bones that mirror each other never share a point, or legs would drag each other. */
const MIRROR: Record<number, number> = { 4: 7, 5: 8, 6: 9, 7: 4, 8: 5, 9: 6, 10: 13, 11: 14, 12: 15, 13: 10, 14: 11, 15: 12 };

/** Turn a layer into triangles (surface nets) with bone weights. */
export function skinLayer(l: Layer): Skin {
  const h = l.res ?? 0.014, lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
  for (const p of l.prims) for (const [q, r] of [[p.a, p.ra], [p.b, p.rb]] as const) for (let i = 0; i < 3; i++) {
    const g = r * (p.s?.[i] ?? 1) + (l.grow ?? 0) + h * 2 + 0.01;
    lo[i] = Math.min(lo[i], q[i] - g);
    hi[i] = Math.max(hi[i], q[i] + g);
  }
  const n = lo.map((v, i) => Math.ceil((hi[i] - v) / h) + 1);
  const at = (i: number, j: number, k: number) => i + n[0] * (j + n[1] * k);
  const f = new Float32Array(n[0] * n[1] * n[2]).fill(1);
  // Look at coarse blocks first and only fill in the ones near the surface.
  const B = 4, reach = h * B * 1.8;
  for (let k = 0; k < n[2]; k += B) for (let j = 0; j < n[1]; j += B) for (let i = 0; i < n[0]; i += B) {
    const m = layerDist(l, lo[0] + (i + B / 2) * h, lo[1] + (j + B / 2) * h, lo[2] + (k + B / 2) * h);
    const far = Math.abs(m) > reach;
    for (let c = k; c < Math.min(k + B, n[2]); c++) for (let b = j; b < Math.min(j + B, n[1]); b++) for (let a = i; a < Math.min(i + B, n[0]); a++)
      f[at(a, b, c)] = far ? m : layerDist(l, lo[0] + a * h, lo[1] + b * h, lo[2] + c * h);
  }
  const out: Skin = { position: [], normal: [], index: [], bones: [], weights: [] };
  const id = new Int32Array(f.length).fill(-1);
  for (let k = 0; k < n[2] - 1; k++) for (let j = 0; j < n[1] - 1; j++) for (let i = 0; i < n[0] - 1; i++) {
    let sx = 0, sy = 0, sz = 0, c = 0;
    const v = [0, 1, 2, 3, 4, 5, 6, 7].map((q) => f[at(i + (q & 1), j + ((q >> 1) & 1), k + (q >> 2))]);
    for (let q = 0; q < 8; q++) for (const bit of [1, 2, 4]) {
      if (q & bit) continue;
      const a = v[q], b = v[q | bit];
      if (a < 0 === b < 0) continue;
      const t = a / (a - b);
      sx += (q & 1) + (bit === 1 ? t : 0); sy += ((q >> 1) & 1) + (bit === 2 ? t : 0); sz += (q >> 2) + (bit === 4 ? t : 0);
      c++;
    }
    if (!c) continue;
    id[at(i, j, k)] = out.position.length / 3;
    let x = lo[0] + (i + sx / c) * h, y = lo[1] + (j + sy / c) * h, z = lo[2] + (k + sz / c) * h;
    const e = h * 0.5;
    const nx = layerDist(l, x + e, y, z) - layerDist(l, x - e, y, z), ny = layerDist(l, x, y + e, z) - layerDist(l, x, y - e, z), nz = layerDist(l, x, y, z + e) - layerDist(l, x, y, z - e);
    const len = Math.hypot(nx, ny, nz) || 1;
    out.position.push(x, y, z);
    out.normal.push(nx / len, ny / len, nz / len);
    weigh(l, x, y, z, out);
  }
  const quad = (a: number, b: number, c: number, d: number, flip: boolean) => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return;
    if (flip) out.index.push(a, c, b, a, d, c); else out.index.push(a, b, c, a, c, d);
  };
  for (let k = 1; k < n[2] - 1; k++) for (let j = 1; j < n[1] - 1; j++) for (let i = 1; i < n[0] - 1; i++) {
    const s = f[at(i, j, k)] < 0;
    if (s !== f[at(i + 1, j, k)] < 0) quad(id[at(i, j - 1, k - 1)], id[at(i, j, k - 1)], id[at(i, j, k)], id[at(i, j - 1, k)], !s);
    if (s !== f[at(i, j + 1, k)] < 0) quad(id[at(i - 1, j, k - 1)], id[at(i - 1, j, k)], id[at(i, j, k)], id[at(i, j, k - 1)], !s);
    if (s !== f[at(i, j, k + 1)] < 0) quad(id[at(i - 1, j - 1, k)], id[at(i, j - 1, k)], id[at(i, j, k)], id[at(i - 1, j, k)], !s);
  }
  return out;
}

function weigh(l: Layer, x: number, y: number, z: number, out: Skin) {
  const near = new Map<number, number>();
  for (const p of l.prims) near.set(p.bone, Math.min(near.get(p.bone) ?? 1e9, primDist(p, x, y, z)));
  const min = Math.min(...near.values());
  let w = [...near].map(([b, d]) => [b, Math.exp(-(d - min) / 0.022)] as [number, number]).sort((a, b) => b[1] - a[1]);
  w = w.filter(([b], i) => !w.slice(0, i).some(([c]) => MIRROR[b] === c || (MIRROR[c] !== undefined && MIRROR[b] !== undefined && (b >= 10 ? b >= 13 : b >= 7) !== (c >= 10 ? c >= 13 : c >= 7) && b >= 10 === c >= 10))).slice(0, 4);
  const sum = w.reduce((s, q) => s + q[1], 0);
  for (let i = 0; i < 4; i++) { out.bones.push(w[i]?.[0] ?? 0); out.weights.push((w[i]?.[1] ?? 0) / sum); }
}
