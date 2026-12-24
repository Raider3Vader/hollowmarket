import { Vector3 } from 'three';
import { B } from '../../src/character/rig';
import { count, keep, newPart, type Part } from './person';

type W = Map<number, number>;
const CELL = 0.035;

/** The outside of a body, for cloth to rest on and copy its bending from. */
export class Surface {
  private pts: number[] = [];
  private nrm: number[] = [];
  private w: W[] = [];
  private grid = new Map<number, number[]>();
  constructor(parts: Part[]) {
    for (const p of parts) for (let t = 0; t < p.idx.length; t += 3) {
      const [a, b, c] = [0, 1, 2].map((k) => p.idx[t + k]), v = (k: number[], i: number) => new Vector3(k[i * 3], k[i * 3 + 1], k[i * 3 + 2]);
      const A = v(p.pos, a), B_ = v(p.pos, b), C = v(p.pos, c), n = Math.min(14, Math.max(1, Math.ceil(Math.max(A.distanceTo(B_), B_.distanceTo(C), C.distanceTo(A)) / 0.011)));
      for (let i = 0; i <= n; i++) for (let j = 0; j <= n - i; j++) {
        const x = i / n, y = j / n, z = 1 - x - y, at = [a, b, c], f = [z, x, y], w: W = new Map(), q = new Vector3(), m = new Vector3();
        at.forEach((k, e) => { q.addScaledVector(v(p.pos, k), f[e]); m.addScaledVector(v(p.nor, k), f[e]); for (let s = 0; s < 4; s++) { const g = p.weights[k * 4 + s] * f[e]; if (g) w.set(p.bones[k * 4 + s], (w.get(p.bones[k * 4 + s]) ?? 0) + g); } });
        m.normalize();
        const id = this.w.length, key = this.key(q.x, q.y, q.z);
        this.pts.push(q.x, q.y, q.z); this.nrm.push(m.x, m.y, m.z); this.w.push(w);
        (this.grid.get(key) ?? this.grid.set(key, []).get(key)!).push(id);
      }
    }
  }
  private key(x: number, y: number, z: number, a = 0, b = 0, c = 0) { return (Math.floor(x / CELL) + a + 200) + 512 * (Math.floor(y / CELL) + b + 200) + 262144 * (Math.floor(z / CELL) + c + 200); }
  nearest(p: Vector3, rings = 1): number {
    let best = 1e9, id = -1;
    for (let a = -rings; a <= rings; a++) for (let b = -rings; b <= rings; b++) for (let c = -rings; c <= rings; c++) for (const i of this.grid.get(this.key(p.x, p.y, p.z, a, b, c)) ?? []) {
      const d = (this.pts[i * 3] - p.x) ** 2 + (this.pts[i * 3 + 1] - p.y) ** 2 + (this.pts[i * 3 + 2] - p.z) ** 2;
      if (d < best) { best = d; id = i; }
    }
    return id;
  }
  /** Push a point out until it clears the body. Returns whether it touched. */
  push(p: Vector3, gap: number): boolean {
    const i = this.nearest(p);
    if (i < 0) return false;
    const nx = this.nrm[i * 3], ny = this.nrm[i * 3 + 1], nz = this.nrm[i * 3 + 2];
    const d = (p.x - this.pts[i * 3]) * nx + (p.y - this.pts[i * 3 + 1]) * ny + (p.z - this.pts[i * 3 + 2]) * nz;
    if (d >= gap) return false;
    p.x += nx * (gap - d); p.y += ny * (gap - d); p.z += nz * (gap - d);
    return true;
  }
  /** The place on the body closest to a point, lifted off by a gap. */
  rest(p: Vector3, gap: number) { const i = this.nearest(p, 3); return i < 0 ? p.clone() : new Vector3(this.pts[i * 3] + this.nrm[i * 3] * gap, this.pts[i * 3 + 1] + this.nrm[i * 3 + 1] * gap, this.pts[i * 3 + 2] + this.nrm[i * 3 + 2] * gap); }
  near(p: Vector3, reach: number) { const i = this.nearest(p); return i >= 0 && Math.hypot(this.pts[i * 3] - p.x, this.pts[i * 3 + 1] - p.y, this.pts[i * 3 + 2] - p.z) < reach; }
  weights(p: Vector3): W { const i = this.nearest(p, 4); return i < 0 ? new Map([[B.chest, 1]]) : this.w[i]; }
}

/** A sheet of cloth made of points and threads. */
export class Sheet {
  p: Vector3[] = []; old: Vector3[] = []; free: boolean[] = [];
  links: [number, number, number, number][] = [];
  tris: number[] = [];
  uv: number[] = [];
  add(p: Vector3, u: number, v: number, free = true) { this.p.push(p); this.old.push(p.clone()); this.free.push(free); this.uv.push(u, v); return this.p.length - 1; }
  link(a: number, b: number, len: number, give = 1) { this.links.push([a, b, len, give]); }
  /** Let it fall and settle. */
  settle(on: Surface, steps: number, gap: number, each?: (step: number) => void) {
    const t = new Vector3(), was = new Vector3();
    for (let s = 0; s < steps; s++) {
      for (let i = 0; i < this.p.length; i++) if (this.free[i]) {
        const p = this.p[i], o = this.old[i];
        t.subVectors(p, o).multiplyScalar(0.965).clampLength(0, 0.012); o.copy(p); p.add(t); p.y -= 9.8 / 120 / 120;
      }
      for (let k = 0; k < 16; k++) for (const [a, b, len, give] of this.links) {
        const A = this.p[a], C = this.p[b]; t.subVectors(C, A);
        const d = t.length() || 1e-6, wa = this.free[a] ? 1 : 0, wb = this.free[b] ? 1 : 0;
        if (!(wa + wb)) continue;
        t.multiplyScalar(((d - len) / d / (wa + wb)) * give * (give < 1 && d > len ? 0.2 : 1));
        if (wa) A.add(t); if (wb) C.sub(t);
      }
      for (let i = 0; i < this.p.length; i++) if (this.free[i]) {
        was.copy(this.p[i]);
        if (on.push(this.p[i], gap)) { this.old[i].add(t.subVectors(this.p[i], was)); this.old[i].lerp(this.p[i], 0.35); }
      }
      each?.(s);
    }
  }
}

export interface Look { tint: string; rough: number; metal?: number; kind: number; keep?: number }
const rgb = (hex: string) => [1, 3, 5].map((i) => { const c = parseInt(hex.slice(i, i + 2), 16) / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
/** Dye a part. `ref` is how bright the photo is on average, 0 to keep its own colour. */
export function dye(p: Part, look: Look, ref = 1, only?: (i: number) => boolean) {
  const c = rgb(look.tint);
  for (let i = 0; i < count(p); i++) if (!only || only(i)) {
    for (let k = 0; k < 3; k++) p.tint[i * 4 + k] = c[k];
    p.tint[i * 4 + 3] = ref;
    p.surf.splice(i * 4, 4, look.rough, look.metal ?? 0, look.kind, look.keep ?? 1);
  }
  return p;
}

export function normals(p: Part) {
  p.nor = new Array(p.pos.length).fill(0);
  const a = new Vector3(), b = new Vector3(), v = (i: number) => new Vector3(p.pos[i * 3], p.pos[i * 3 + 1], p.pos[i * 3 + 2]);
  for (let t = 0; t < p.idx.length; t += 3) {
    const [i, j, k] = [p.idx[t], p.idx[t + 1], p.idx[t + 2]], A = v(i);
    a.subVectors(v(j), A).cross(b.subVectors(v(k), A));
    for (const q of [i, j, k]) { p.nor[q * 3] += a.x; p.nor[q * 3 + 1] += a.y; p.nor[q * 3 + 2] += a.z; }
  }
  for (let i = 0; i < p.pos.length; i += 3) { const l = Math.hypot(p.nor[i], p.nor[i + 1], p.nor[i + 2]) || 1; p.nor[i] /= l; p.nor[i + 1] /= l; p.nor[i + 2] /= l; }
}
const setW = (p: Part, w: W) => { const t = [...w].sort((a, b) => b[1] - a[1]).slice(0, 4), s = t.reduce((q, x) => q + x[1], 0); for (let c = 0; c < 4; c++) { p.bones.push(t[c]?.[0] ?? 0); p.weights.push((t[c]?.[1] ?? 0) / s); } };

/** Turn settled cloth into a part with an inside and a hem. */
export function sew(s: Sheet, look: Look, thick: number, bend: (p: Vector3, i: number) => W, smooth = 14, /** Points sewn together. */ sewn: [number, number][] = []): Part {
  const n = s.p.length, near: Set<number>[] = Array.from({ length: n }, () => new Set());
  for (let t = 0; t < s.tris.length; t += 3) for (const [a, b] of [[0, 1], [1, 2], [2, 0]]) { near[s.tris[t + a]].add(s.tris[t + b]); near[s.tris[t + b]].add(s.tris[t + a]); }
  for (const [a, b] of sewn) { const all = new Set([...near[a], ...near[b]]); near[a] = all; near[b] = all; }
  let w = s.p.map((p, i) => bend(p, i));
  for (let k = 0; k < smooth; k++) w = w.map((m, i) => { const o: W = new Map(); for (const [b, x] of m) o.set(b, x * 0.5); for (const j of near[i]) for (const [b, x] of w[j]) o.set(b, (o.get(b) ?? 0) + (x * 0.5) / near[i].size); return o; });
  for (const [a, b] of sewn) { const m: W = new Map(); for (const q of [w[a], w[b]]) for (const [k, x] of q) m.set(k, (m.get(k) ?? 0) + x / 2); w[a] = m; w[b] = m; }
  const out = newPart();
  const face = newPart(); face.pos = s.p.flatMap((p) => [p.x, p.y, p.z]); face.idx = [...s.tris]; normals(face);
  for (const side of [0, 1]) for (let i = 0; i < n; i++) {
    const k = side ? -thick : 0, sg = side ? -1 : 1;
    for (let c = 0; c < 3; c++) out.pos.push(face.pos[i * 3 + c] + face.nor[i * 3 + c] * k);
    for (let c = 0; c < 3; c++) out.nor.push(face.nor[i * 3 + c] * sg);
    out.uv.push(s.uv[i * 2], s.uv[i * 2 + 1]); setW(out, w[i]); out.tint.push(1, 1, 1, 1); out.surf.push(1, 0, 0, 1);
  }
  for (let t = 0; t < s.tris.length; t += 3) { const [a, b, c] = s.tris.slice(t, t + 3); out.idx.push(a, b, c, a + n, c + n, b + n); }
  const shut = new Set(sewn.flat());
  hem(out, rim(s.tris).filter(([a, b]) => !(shut.has(a) && shut.has(b))), n);
  dye(out, look);
  let deep = s.p.map((p, i) => { let d = 0; for (const j of near[i]) { const e = s.p[j].clone().sub(p); d += (e.x * face.nor[i * 3] + e.y * face.nor[i * 3 + 1] + e.z * face.nor[i * 3 + 2]) / (e.length() || 1); } return d / near[i].size; });
  for (let k = 0; k < 3; k++) deep = deep.map((d, i) => { let m = 0; for (const j of near[i]) m += deep[j]; return d * 0.5 + (m / near[i].size) * 0.5; });
  // Folds: darker in the creases, worn paler on the ridges, dark inside.
  for (let i = 0; i < n * 2; i++) { const f = Math.max(0.4, Math.min(1.35, 1 - deep[i % n] * 3)) * (i < n ? 1 : 0.55); for (let c = 0; c < 3; c++) out.tint[i * 4 + c] *= f; }
  return out;
}
/** Close the edge between an outer and an inner face, with its own normals. */
function hem(out: Part, edge: [number, number][], n: number) {
  const v = (i: number) => new Vector3(out.pos[i * 3], out.pos[i * 3 + 1], out.pos[i * 3 + 2]), side = new Map<number, Vector3>();
  for (const [a, b] of edge) { const m = v(b).sub(v(a)).cross(new Vector3(out.nor[a * 3], out.nor[a * 3 + 1], out.nor[a * 3 + 2])).normalize(); for (const i of [a, b]) side.set(i, (side.get(i) ?? new Vector3()).add(m)); }
  const twin = new Map<number, number>();
  for (const [i, m] of side) { m.normalize(); if (!m.lengthSq()) m.y = -1; for (const j of [i, i + n]) { twin.set(j, count(out)); for (const [k, w] of [['pos', 3], ['uv', 2], ['bones', 4], ['weights', 4], ['tint', 4], ['surf', 4]] as const) for (let c = 0; c < w; c++) out[k].push(out[k][j * w + c]); out.nor.push(m.x, m.y, m.z); } }
  for (const [a, b] of edge) { const [p, q, r, s] = [a, a + n, b, b + n].map((i) => twin.get(i)!); out.idx.push(p, q, r, r, q, s); }
}
/** Edges used by one triangle only, in its direction. */
function rim(tris: number[]) {
  const seen = new Map<string, [number, number]>();
  for (let t = 0; t < tris.length; t += 3) for (const [a, b] of [[0, 1], [1, 2], [2, 0]]) { const x = tris[t + a], y = tris[t + b], back = `${y},${x}`; if (seen.has(back)) seen.delete(back); else seen.set(`${x},${y}`, [x, y]); }
  return [...seen.values()];
}

/** A grid of points as triangles, wound to face outward. */
const mesh = (s: Sheet, id: (r: number, c: number) => number, rows: number, cols: number, wrap: boolean, flip = false) => {
  for (let r = 0; r + 1 < rows; r++) for (let c = 0; c + (wrap ? 0 : 1) < cols; c++) {
    const a = id(r, c), b = id(r, (c + 1) % cols), d = id(r + 1, c), e = id(r + 1, (c + 1) % cols);
    if (flip) s.tris.push(a, b, d, b, e, d); else s.tris.push(a, d, b, b, d, e);
  }
};

export interface HoodShape { deep: number; tall: number; /** How far it covers the shoulders: a (0 front, going right) to metres. */ reach: (a: number) => number; flare: number; slack: number; /** Presses the shoulder part onto the clothes below, by angle. */ cling?: { on: Surface; gap: number; where: (a: number) => number } }
/** A medieval hood: a folded rectangle sewn to a round shoulder cape. */
export function hood(on: Surface, look: Look, o: HoodShape): Part {
  const s = new Sheet(), NV = 34, NU = 75, half = (NU - 1) / 2, id: number[][] = [], worn: Vector3[] = [];
  for (let v = 0; v < NV; v++) {
    // From the face opening (0) round to the seam at the back (1).
    const t = v / (NV - 1), a = Math.PI * (0.06 + 0.94 * t), back = Math.sin((t * Math.PI) / 2);
    const nx = Math.sin(a) * 0.098 + 0.003, nz = 0.012 - Math.cos(a) * 0.098;
    const ty = 1.832 + o.tall + 0.012 * Math.sin(t * 2.6) - 0.15 * t ** 3 - 0.05 * (1 - t) ** 4, tz = -0.128 - o.deep + t * (0.3 + o.deep);
    const wide = 0.1 * Math.sqrt(Math.max(0, 1 - t ** 3.2)) + 0.006;
    id.push([]);
    for (let u = 0; u < NU; u++) {
      const side = Math.sign(u - half), q = Math.abs(u - half) / half, c = Math.min(1, q / 0.42), e = Math.max(0, (q - 0.42) / 0.58), m = e * e * (3 - 2 * e);
      const crown = 0.115;
      const x = q < 0.42 ? wide * Math.sin((c * Math.PI) / 2) : wide + (nx - wide) * m;
      const y = q < 0.42 ? ty - crown * (1 - Math.cos((c * Math.PI) / 2)) : ty - crown + (1.505 - ty + crown) * e;
      const z = tz + (nz - tz) * (q < 0.42 ? 0.1 * c * c * (1 - back) : 0.1 * (1 - back) + (0.9 + 0.1 * back) * m) + (q < 0.42 ? 0 : Math.sin(e * Math.PI) * 0.02 * back);
      const p = new Vector3(side * x, y, z); on.push(p, 0.013);
      worn.push(p.clone()); id[v].push(s.add(p, (u / (NU - 1)) * 0.83, t * 0.36));
    }
  }
  const L2 = (i: number, j: number, give = 1) => s.link(i, j, worn[i].distanceTo(worn[j]) * o.slack, give);
  for (let v = 0; v < NV; v++) for (let u = 0; u < NU; u++) {
    const i = id[v][u];
    if (u + 1 < NU) L2(i, id[v][u + 1]); if (v + 1 < NV) L2(i, id[v + 1][u]);
    if (u + 1 < NU && v + 1 < NV) { L2(i, id[v + 1][u + 1], 0.3); L2(id[v][u + 1], id[v + 1][u], 0.3); }
    if (u + 3 < NU) L2(i, id[v][u + 3], v < 3 ? 0.6 : 0.1); if (v + 3 < NV) L2(i, id[v + 3][u], 0.1);
    if (v === NV - 1 && u < half) s.link(i, id[v][NU - 1 - u], 0.004);
  }
  mesh(s, (r, c) => id[r][c], NV, NU, false, true);
  // Shoulder cape: its neck edge is the bottom of the hood, right side then left.
  const ring: number[] = [];
  for (let v = 0; v < NV; v++) ring.push(id[v][NU - 1]);
  for (let v = NV - 1; v >= 0; v--) ring.push(id[v][0]);
  const N = ring.length, far = Array.from({ length: N }, (_, c) => o.reach(((c + 0.5) / N) * Math.PI * 2)), K = Math.round(Math.max(...far) / 0.0125), rows = [ring], c0 = 0.62, c1 = o.flare;
  for (let k = 1; k <= K; k++) {
    rows.push([]);
    for (let c = 0; c < N; c++) {
      const a = ((c + 0.5) / N) * Math.PI * 2, r = 0.12 + (k / K) * far[c] * 0.93;
      rows[k].push(s.add(new Vector3(Math.sin(a) * r * 1.15, 1.535 - k * 0.001, -Math.cos(a) * r), (c / N) * 1.2, 1 + (k / K) * far[c]));
    }
  }
  for (let k = 0; k <= K; k++) for (let c = 0; c < N; c++) {
    const dk = far[c] / K, wide = (c0 + (c1 - c0) * Math.min(1, ((k / K) * far[c]) / 0.2)) / N, n = rows[k][(c + 1) % N], i = rows[k][c];
    s.link(i, n, k ? wide : c === N - 1 ? 0.012 : wide, k ? 1 : 0.5);
    s.link(i, rows[k][(c + 3) % N], wide * 3, k ? 0.12 : 0.02);
    if (k < K) { s.link(i, rows[k + 1][c], dk); s.link(i, rows[k + 1][(c + 1) % N], Math.hypot(dk, wide), 0.25); s.link(n, rows[k + 1][c], Math.hypot(dk, wide), 0.25); }
    if (k + 3 <= K) s.link(i, rows[k + 3][c], dk * 3, 0.15);
  }
  mesh(s, (r, c) => rows[r][c], K + 1, N, true);
  // Hold the opening and the neck where a person would wear them; the rest hangs.
  s.settle(on, 420, 0.012, () => { for (let v = 0; v < NV; v++) for (let u = 0; u < NU; u++) { const i = id[v][u], q = Math.abs(u - half) / half; s.p[i].lerp(worn[i], v < 2 ? 0.25 : q > 0.94 ? 0.2 : 0.012); } });
  // Ease out the crumples where the hood meets the shoulders.
  const near: Set<number>[] = s.p.map(() => new Set());
  for (let t = 0; t < s.tris.length; t += 3) for (const [a, b] of [[0, 1], [1, 2], [2, 0]]) { near[s.tris[t + a]].add(s.tris[t + b]); near[s.tris[t + b]].add(s.tris[t + a]); }
  const edge = new Set(rim(s.tris).flat());
  for (let u = 0; u < half; u++) { const l = id[NV - 1][u], r = id[NV - 1][NU - 1 - u]; edge.delete(l); edge.delete(r); for (const [x, y] of [[l, r], [r, l]]) for (const j of [...near[y]]) if (j !== x) near[x].add(j); }
  for (let k = 0; k < 24; k++) {
    const next = s.p.map((p, i) => { const f = Math.min(1, Math.max(0, (p.y - 1.42) / 0.03)) * Math.min(1, Math.max(0, (1.6 - p.y) / 0.03)) * 0.5; if (!f || edge.has(i)) return p; const m = new Vector3(); for (const j of near[i]) m.add(s.p[j]); return p.clone().lerp(m.divideScalar(near[i].size), f); });
    next.forEach((p, i) => { on.push(p, 0.011); s.p[i] = p; });
  }
  // Sew the two halves together down the back.
  for (let u = 0; u < half; u++) { const l = s.p[id[NV - 1][u]], r = s.p[id[NV - 1][NU - 1 - u]]; l.lerp(r, 0.5); r.copy(l); }
  const held = s.p.map((_, i) => { if (!o.cling || i < NV * NU) return 0; const c = i - NV * NU, k = (Math.floor(c / N) + 1) / K; return o.cling.where(((c % N) + 0.5) / N * Math.PI * 2) * Math.min(1, k * 1.6); });
  for (let n = 0; n < 16; n++) s.p = s.p.map((p, i) => { if (!held[i]) return p; const m = new Vector3(); for (const j of near[i]) m.add(s.p[j]); return p.clone().lerp(m.divideScalar(near[i].size), edge.has(i) ? 0.15 : 0.4).lerp(o.cling!.on.rest(p, o.cling!.gap), held[i] * 0.5); });
  const seam = Array.from({ length: half }, (_, u): [number, number] => [id[NV - 1][u], id[NV - 1][NU - 1 - u]]);
  return sew(s, look, 0.005, (p, i) => {
    if (held[i] > 0.5) return o.cling!.on.weights(p);
    if (i >= NV * NU) { const w = new Map(on.weights(p)); const h = w.get(B.head) ?? 0; if (h) { w.delete(B.head); w.set(B.chest, (w.get(B.chest) ?? 0) + h); } return w; }
    const t = Math.max(0, Math.min(1, (p.y - 1.5) / 0.1));
    return new Map([[B.head, t], [B.chest, 1 - t]]);
  }, 14, seam);
}

/** A smooth cone from the neck over the shoulders. The hood is draped on it, and
 *  its top fills the gap at the throat. `roomy` leaves space for the cape beneath. */
export function collar(look: Look, roomy: (a: number) => number, low: number): Part {
  const p = newPart(), A = 72, rows = [[1.55, 0.074, 0.072], [1.515, 0.082, 0.08], [1.48, 0.112, 0.1], [1.45, 0.16, 0.13], [1.425, 0.2, 0.152], [1.38, 0.228, 0.166], [1.3, 0.24, 0.174], [1.15, 0.24, 0.174]].filter((r) => r[0] >= low);
  rows.forEach(([y, wide, deep], k) => {
    for (let c = 0; c < A; c++) {
      const a = (c / A) * Math.PI * 2, r = 1 + (roomy(a) - 1) * Math.min(1, k / 4);
      p.pos.push(Math.sin(a) * wide * r, y, 0.012 - Math.cos(a) * deep * r); p.uv.push(0, 0); setW(p, new Map([[B.chest, 1]])); p.tint.push(1, 1, 1, 1); p.surf.push(1, 0, 0, 1);
      if (k + 1 < rows.length) { const i = k * A + c, j = k * A + ((c + 1) % A); p.idx.push(i, j, i + A, j, j + A, i + A); }
    }
  });
  normals(p);
  return dye(p, look);
}

/** Replace a messy patch of a front (collars, zips, layers) with one smooth face. */
export function calm(p: Part, inside: (v: Vector3) => number, blur: number) {
  const at = (i: number) => new Vector3(p.pos[i * 3], p.pos[i * 3 + 1], p.pos[i * 3 + 2]), all = Array.from({ length: count(p) }, (_, i) => at(i)).map((v, i) => ({ v, i })).filter((q) => q.v.z < 0 && inside(q.v) > -blur * 2);
  // Height of the smoothed front at a place, taking the outermost layer there.
  const top = new Map<string, Vector3>();
  for (const { v } of all) { const k = `${Math.round(v.x / 0.008)},${Math.round(v.y / 0.008)}`, o = top.get(k); if (!o || v.z < o.z) top.set(k, v); }
  const pts = [...top.values()], z = (x: number, y: number) => { let s = 0, w = 0; for (const q of pts) { const d = ((q.x - x) ** 2 + (q.y - y) ** 2) / (2 * blur * blur); if (d < 6) { const g = Math.exp(-d); s += q.z * g; w += g; } } return s / w; };
  for (const { v, i } of all) {
    const f = Math.min(1, Math.max(0, inside(v) / 0.02)); if (!f) continue;
    const h = z(v.x, v.y), e = 0.004, n = new Vector3(z(v.x + e, v.y) - z(v.x - e, v.y), z(v.x, v.y + e) - z(v.x, v.y - e), -2 * e).normalize(), o = new Vector3(p.nor[i * 3], p.nor[i * 3 + 1], p.nor[i * 3 + 2]).lerp(n, f).normalize();
    p.pos[i * 3 + 2] += (h - v.z) * f; [p.nor[i * 3], p.nor[i * 3 + 1], p.nor[i * 3 + 2]] = o.toArray();
  }
  return p;
}

/** The inside of a garment, dark, for places where you can look in at the neck. */
export function lining(p: Part, inside: (x: number, y: number, z: number) => boolean): Part {
  const l = keep(p, inside);
  l.pos = l.pos.map((x, i) => x - l.nor[i] * 0.004);
  l.nor = l.nor.map((x) => -x);
  for (let t = 0; t < l.idx.length; t += 3) [l.idx[t], l.idx[t + 1]] = [l.idx[t + 1], l.idx[t]];
  l.tint = l.tint.map((x, i) => (i % 4 < 3 ? x * 0.3 : x));
  return l;
}

/** Cut a piece out of the body's own surface and lift it off: leather that
 *  fits exactly. `inside` is positive where the piece should be. */
export function shell(p: Part, look: Look, inside: (v: Vector3) => number, o: { off: number; thick?: number; smooth?: number; split?: number; on?: Surface; /** Smooth without getting thinner. */ full?: boolean }): Part {
  // Join points that sit together, ignoring seams in the photo.
  type P = { v: Vector3; w: W; s: number };
  const pts: P[] = [], at = new Map<string, number>(), put = (q: P) => { const k = [q.v.x, q.v.y, q.v.z].map((x) => Math.round(x * 5000)).join(); let i = at.get(k); if (i === undefined) { i = pts.length; pts.push(q); at.set(k, i); } return i; };
  const mid = (a: P, b: P, t: number): P => { const w: W = new Map(); for (const [k, x] of a.w) w.set(k, x * (1 - t)); for (const [k, x] of b.w) w.set(k, (w.get(k) ?? 0) + x * t); return { v: a.v.clone().lerp(b.v, t), w, s: a.s + (b.s - a.s) * t }; };
  const tris: number[] = [];
  const cut = (poly: P[]) => {
    const out: P[] = [];
    poly.forEach((a, i) => { const b = poly[(i + 1) % poly.length]; if (a.s >= 0) out.push(a); if (a.s >= 0 !== b.s >= 0) out.push(mid(a, b, a.s / (a.s - b.s))); });
    const ids = out.map(put);
    for (let i = 1; i + 1 < ids.length; i++) if (ids[0] !== ids[i] && ids[i] !== ids[i + 1] && ids[0] !== ids[i + 1]) tris.push(ids[0], ids[i], ids[i + 1]);
  };
  const divide = (a: P, b: P, c: P, n: number) => {
    if (Math.max(a.s, b.s, c.s) < -0.12) return;
    if (n <= 0) { if (a.s >= 0 || b.s >= 0 || c.s >= 0) cut([a, b, c]); return; }
    const f = (x: P, y: P) => { const m = mid(x, y, 0.5); m.s = inside(m.v); return m; }, ab = f(a, b), bc = f(b, c), ca = f(c, a);
    divide(a, ab, ca, n - 1); divide(ab, b, bc, n - 1); divide(ca, bc, c, n - 1); divide(ab, bc, ca, n - 1);
  };
  for (let t = 0; t < p.idx.length; t += 3) {
    const c = [0, 1, 2].map((k): P => { const i = p.idx[t + k], v = new Vector3(p.pos[i * 3], p.pos[i * 3 + 1], p.pos[i * 3 + 2]), w: W = new Map(); for (let q = 0; q < 4; q++) if (p.weights[i * 4 + q]) w.set(p.bones[i * 4 + q], p.weights[i * 4 + q]); return { v, w, s: inside(v) }; });
    divide(c[0], c[1], c[2], o.split ?? 1);
  }
  const edge = rim(tris), held = new Set(edge.flat()), near: Set<number>[] = pts.map(() => new Set());
  for (let t = 0; t < tris.length; t += 3) for (const [a, b] of [[0, 1], [1, 2], [2, 0]]) { near[tris[t + a]].add(tris[t + b]); near[tris[t + b]].add(tris[t + a]); }
  for (const [a, b] of edge) { near[a] = new Set(); near[b] = new Set(); }
  for (const [a, b] of edge) { near[a].add(b); near[b].add(a); }
  for (let k = 0; k < (o.smooth ?? 4); k++) { const next = pts.map((q, i) => { const m = new Vector3(); if (!near[i].size) return q.v; for (const j of near[i]) m.add(pts[j].v); return q.v.clone().lerp(m.divideScalar(near[i].size), (o.full && k % 2 ? -1.05 : 1) * (held.has(i) ? 0.4 : 0.55)); }); next.forEach((v, i) => { pts[i].v = v; }); }
  if (o.on) for (let k = 0; k < 3; k++) for (const q of pts) o.on.push(q.v, 0.002);
  const f = newPart(); f.pos = pts.flatMap((q) => [q.v.x, q.v.y, q.v.z]); f.idx = tris; normals(f);
  const out = newPart(), n = pts.length, th = o.thick ?? 0.005;
  // Outer face, then a rounded rim turning in to the body.
  const ring = (k: number, tip: number) => pts.forEach((q, i) => { for (let c = 0; c < 3; c++) out.pos.push(f.pos[i * 3 + c] + f.nor[i * 3 + c] * k); for (let c = 0; c < 3; c++) out.nor.push(f.nor[i * 3 + c] * tip); out.uv.push(0, 0); setW(out, q.w); out.tint.push(1, 1, 1, 1); out.surf.push(1, 0, 0, 1); });
  ring(o.off, 1); ring(o.off - th, 0.2);
  out.idx.push(...tris);
  hem(out, edge, n);
  return dye(out, look);
}
