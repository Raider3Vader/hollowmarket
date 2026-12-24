// Quick block-outs of whole cities, for choosing a layout. Not part of the game.
import { ACESFilmicToneMapping, AdditiveBlending, BackSide, BoxGeometry, BufferGeometry, Color, ConeGeometry, DirectionalLight, DoubleSide, FogExp2, HemisphereLight, Matrix4, Mesh, MeshStandardMaterial, OrthographicCamera, PCFSoftShadowMap, PerspectiveCamera, Scene, ShaderMaterial, SphereGeometry, Vector3, WebGLRenderer } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Mat, Side } from '../../src/maps/types';
import { facade, gate, polygon } from '../../src/render/brutal';
import { makeTexture, TILE } from '../../src/render/textures';

type Skin = Mat | 'light' | 'dark' | 'glare' | 'cloak' | 'water';
type Roof = 'flat' | 'gable' | 'shed' | 'spire';
interface MassDef { x: number; z: number; w: number; d: number; h: number; y?: number; yaw?: number; roof?: Roof; bay?: number; door?: boolean; slit?: boolean; pitch?: number }

class City {
  bins = new Map<Skin, BufferGeometry[]>();
  seed: number;
  private n = 1;
  constructor(seed: number) { this.seed = seed; }
  rnd = () => ((this.seed = (this.seed * 16807) % 2147483647) / 2147483647);
  range = (a: number, b: number) => a + (b - a) * this.rnd();
  pick = <T,>(...a: T[]) => a[Math.floor(this.rnd() * a.length)];

  /** Narrow or widen everything built inside `make` as it rises from y0 to y1. */
  taper(x: number, z: number, y0: number, y1: number, kx: number, kz: number, make: () => void) {
    this.bend = (v) => { const t = Math.max(0, (v.y - y0) / (y1 - y0)); v.x = x + (v.x - x) * (1 + (kx - 1) * t); v.z = z + (v.z - z) * (1 + (kz - 1) * t); };
    make(); this.bend = null;
  }
  /** Lean everything built inside `make`: sideways metres per metre of height. */
  lean(y0: number, lx: number, lz: number, make: () => void) { this.bend = (v) => { const t = Math.max(0, v.y - y0); v.x += lx * t; v.z += lz * t; }; make(); this.bend = null; }
  /** A house in one of many designs, turned its own way. */
  house(x: number, z: number, w: number, d: number, h: number, yaw: number) {
    const turn = this.rnd() < 0.3 ? this.range(-0.42, 0.42) : this.range(-0.1, 0.1), k = 1 - Math.abs(turn) * 0.42;
    w *= k; d *= k; yaw += turn + (this.rnd() < 0.5 ? Math.PI : 0);
    const at = (a: number, b: number) => ({ x: x + Math.cos(yaw) * a + Math.sin(yaw) * b, z: z - Math.sin(yaw) * a + Math.cos(yaw) * b, yaw }), any = () => this.pick<Roof>('flat', 'gable', 'shed', 'shed');
    switch (Math.floor(this.rnd() * 9)) {
      case 0: this.mass({ ...at(0, 0), w, d, h: h * 0.55 }); this.mass({ ...at(w * 0.16, -d * 0.12), y: h * 0.55 + 0.35, w: w * 0.62, d: d * 0.7, h: h * 0.62, door: false, roof: any() }); break; // set back
      case 1: this.mass({ ...at(-w * 0.25, 0), w: w * 0.5, d, h, roof: any() }); this.mass({ ...at(w * 0.25, d * 0.2), w: w * 0.5, d: d * 0.6, h: h * 0.6, roof: 'shed' }); break; // an L
      case 2: this.mass({ ...at(0, d * 0.08), w, d: d * 0.84, h: h * 0.75, roof: any() }); { const q = at(w * 0.3, -d * 0.28); this.taper(q.x, q.z, 0, h * 2, 0.8, 0.8, () => this.mass({ ...q, w: 4, d: 4, h: h * 1.75, bay: 4, slit: true, roof: this.pick<Roof>('spire', 'shed') })); } break; // a turret
      case 3: this.mass({ ...at(0, 0), w: w * 0.72, d: d * 0.72, h: 3.4 }); this.mass({ ...at(0, 0), y: 3.6, w, d, h: h * 0.62, door: false, roof: any() }); break; // top-heavy
      case 4: this.taper(x, z, 0, h, 0.72, 0.72, () => this.mass({ ...at(0, 0), w, d, h, roof: 'flat' })); break; // battered
      case 5: for (const t of [-1, 1]) this.mass({ ...at(t * w * 0.3, 0), w: w * 0.34, d, h: h * (t > 0 ? 1.25 : 0.85), roof: 'shed' }); { const a = at(-w * 0.15, 0), b = at(w * 0.15, 0); this.bridge(a.x, a.z, b.x, b.z, h * 0.6, 1.6); } break; // twin slabs
      case 6: { const q = Math.min(w, d) * 0.78; for (const t of [0, Math.PI / 4]) this.mass({ ...at(0, 0), yaw: yaw + t, w: q, d: q, h: h * 1.1, door: !t }); } break; // eight-sided
      case 7: this.taper(x, z, 0, h, 1.14, 1.14, () => this.mass({ ...at(0, 0), w: w * 0.86, d: d * 0.86, h, roof: this.pick<Roof>('flat', 'shed') })); break; // widening
      default: this.mass({ ...at(0, 0), w, d, h, roof: 'gable', pitch: this.range(0.6, 1.5) });
    }
  }
  private bend: ((v: Vector3) => void) | null = null;

  add(skin: Skin, g: BufferGeometry, m?: Matrix4) {
    if (skin !== 'glare') metres(g);
    if (m) g.applyMatrix4(m);
    if (this.bend) { const q = g.getAttribute('position'), v = new Vector3(); for (let i = 0; i < q.count; i++) { this.bend(v.fromBufferAttribute(q, i)); q.setXYZ(i, v.x, v.y, v.z); } g.computeVertexNormals(); }
    if (!this.bins.has(skin)) this.bins.set(skin, []);
    this.bins.get(skin)!.push(g);
  }
  box(skin: Skin, x: number, y: number, z: number, w: number, h: number, d: number, yaw = 0) {
    const g = new BoxGeometry(w, h, d).toNonIndexed(); g.translate(0, h / 2, 0);
    this.add(skin, g, place(x, y, z, yaw));
  }
  /** One building: folded walls and a roof. */
  mass(o: MassDef) {
    const { x, z, w, d, h } = o, m = place(x, o.y ?? 0, z, o.yaw ?? 0), W = w / 2, D = d / 2;
    const bay = o.bay ?? Math.max(2.6, Math.min(7, h * 0.36)), split = h < 5 ? 0 : h < 9 ? 2.9 : h * 0.42;
    for (const [side, at, half] of [['n', -D, W], ['s', D, W], ['e', W, D], ['w', -W, D]] as [Side, number, number][])
      facade((s, g) => this.add(s, g, m), { side, at, lo: -half, hi: half, h, seed: this.n++, bay, door: o.door ?? true, split, covered: () => false });
    const e = 0.35, v = (a: number, y: number, b: number) => new Vector3(a, y, b), up = v(0, 1, 0), roof = o.roof ?? 'flat';
    const slab = new BoxGeometry(w + e * 2, 0.35, d + e * 2).toNonIndexed(); slab.translate(0, h + 0.17, 0); this.add('concrete', slab, m);
    const X = W + e, Z = D + e, y = h + 0.35;
    if (roof === 'gable' || roof === 'shed') {
      const long = w > d, a = long ? Z : X, b = long ? X : Z, rise = a * (o.pitch ?? (roof === 'gable' ? 0.75 : 0.7)), top = roof === 'gable' ? 0 : -a;
      const p = (s: number, yy: number, t: number) => (long ? v(t, yy, s) : v(s, yy, t));
      this.add('slate', polygon([p(a, y, -b), p(a, y, b), p(top, y + rise, b), p(top, y + rise, -b)], up), m);
      if (roof === 'gable') this.add('slate', polygon([p(-a, y, -b), p(-a, y, b), p(0, y + rise, b), p(0, y + rise, -b)], up), m);
      else this.add('concrete', polygon([p(-a, y, -b), p(-a, y, b), p(-a, y + rise, b), p(-a, y + rise, -b)], p(-1, 0, 0)), m);
      for (const t of [-b, b]) this.add('concrete', polygon([p(a, y, t), p(-a, y, t), p(top, y + rise, t)], p(0, 0, t)), m);
    } else if (roof === 'spire') {
      const c = v(W * 0.2, y + Math.max(w, d) * 1.1, -D * 0.1), q = [v(-X, y, -Z), v(X, y, -Z), v(X, y, Z), v(-X, y, Z)];
      q.forEach((a, i) => { const b = q[(i + 1) % 4]; this.add('slate', polygon([a, b, c], a.clone().add(b).setY(4)), m); });
    } else {
      for (const [bx, bz, bw, bd] of [[0, -Z + 0.2, 2 * X, 0.4], [0, Z - 0.2, 2 * X, 0.4], [-X + 0.2, 0, 0.4, 2 * Z], [X - 0.2, 0, 0.4, 2 * Z]]) { const g = new BoxGeometry(bw, 0.7, bd).toNonIndexed(); g.translate(bx, y + 0.35, bz); this.add('edge', g, m); }
      if (this.rnd() < 0.5 && w > 7 && d > 7) { const g = new BoxGeometry(w * 0.3, 2.2, d * 0.35).toNonIndexed(); g.translate(this.range(-1, 1) * w * 0.2, y + 1.1, this.range(-1, 1) * d * 0.2); this.add('slab', g, m); }
    }
    if (o.slit) for (const [sx, sz] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) { const g = new BoxGeometry(sx ? 0.06 : 0.16, h * 0.62, sx ? 0.16 : 0.06).toNonIndexed(); g.translate(sx * (W + 0.02), h * 0.55, sz * (D + 0.02)); this.add('light', g, m); }
  }
  /** A tower in shrinking stages. */
  tower(x: number, z: number, w: number, h: number, y = 0, yaw = 0, roof: Roof = 'spire') {
    this.mass({ x, z, y, yaw, w, d: w, h: h * 0.42, bay: w / 2, door: true });
    this.mass({ x, z, y: y + h * 0.42, yaw, w: w * 0.82, d: w * 0.82, h: h * 0.34, bay: w / 2, door: false, slit: true });
    this.mass({ x, z, y: y + h * 0.76, yaw, w: w * 0.62, d: w * 0.62, h: h * 0.24, bay: w / 2, door: false, slit: true, roof });
  }
  /** Fill a rectangle with houses, alleys between some of them. */
  block(x0: number, z0: number, x1: number, z1: number, lo: number, hi: number, y = 0, big = 13) {
    const w = x1 - x0, d = z1 - z0;
    if (w < 4 || d < 4) return;
    if (w > big || d > big) {
      const alley = this.rnd() < 0.55 ? this.range(1.4, 2.4) : 0, t = this.range(0.38, 0.62);
      if (w > d) { const c = x0 + w * t; this.block(x0, z0, c - alley / 2, z1, lo, hi, y, big); this.block(c + alley / 2, z0, x1, z1, lo, hi, y, big); }
      else { const c = z0 + d * t; this.block(x0, z0, x1, c - alley / 2, lo, hi, y, big); this.block(x0, c + alley / 2, x1, z1, lo, hi, y, big); }
      return;
    }
    if (this.rnd() < 0.05) return;
    this.mass({ x: (x0 + x1) / 2, z: (z0 + z1) / 2, y, w, d, h: this.range(lo, hi), roof: this.pick<Roof>('flat', 'flat', 'gable', 'shed', 'gable') });
  }
  /** A stretch of city wall between two points, with a walkway. */
  wall(x0: number, z0: number, x1: number, z1: number, h = 13, t = 4) {
    const l = Math.hypot(x1 - x0, z1 - z0);
    this.mass({ x: (x0 + x1) / 2, z: (z0 + z1) / 2, w: l, d: t, h, yaw: -Math.atan2(z1 - z0, x1 - x0), bay: 7, door: false });
  }
  gatehouse(x: number, z: number, yaw = 0) {
    const m = place(x, 0, z, yaw), at = (a: number, b: number) => new Vector3(a, 0, b).applyMatrix4(m);
    for (const s of [-1, 1]) { const p = at(s * 8, 0); this.tower(p.x, p.z, 9, 26, 0, yaw, 'shed'); }
    const p = at(0, 0); this.mass({ x: p.x, z: p.z, y: 8, w: 9, d: 6, h: 6, yaw, bay: 4, door: false });
    for (const [s, zz] of [['n', -1.5], ['s', 1.5]] as [Side, number][]) gate((k, g) => this.add(k, g, m), s, zz, 0, 7, 8);
  }
  bridge(x0: number, z0: number, x1: number, z1: number, y: number, w = 2.2) {
    const l = Math.hypot(x1 - x0, z1 - z0), yaw = -Math.atan2(z1 - z0, x1 - x0), x = (x0 + x1) / 2, z = (z0 + z1) / 2, sx = Math.sin(yaw), cx = Math.cos(yaw);
    this.box('concrete', x, y - 0.6, z, l, 0.6, w, yaw);
    for (const s of [-1, 1]) this.box('edge', x + s * sx * w / 2, y, z + s * cx * w / 2, l, 0.8, 0.25, yaw);
    this.box('light', x, y - 0.66, z, l * 0.8, 0.06, 0.08, yaw);
  }
  /** Broken line of light in the paving. */
  line(x0: number, z0: number, x1: number, z1: number, y = 0, w = 0.12) {
    const l = Math.hypot(x1 - x0, z1 - z0), ux = (x1 - x0) / l, uz = (z1 - z0) / l;
    for (let d = 0, k = 0; d < l; k++) { const r = Math.min([5, 1.5, 0.5][k % 3], l - d), m = d + r / 2; this.box('light', x0 + ux * m, y + 0.03, z0 + uz * m, r, 0.03, w, -Math.atan2(uz, ux)); d += r + (k % 3 === 2 ? 2.2 : 0.5); }
  }
  stairs(x: number, z0: number, z1: number, y0: number, y1: number, w: number) {
    const n = Math.round((y1 - y0) / 0.25);
    for (let i = 0; i < n; i++) { const a = z0 + ((z1 - z0) * i) / n, b = z0 + ((z1 - z0) * (i + 1)) / n; this.box('edge', x, y0, (a + b) / 2, w, (y1 - y0) * ((i + 1) / n), Math.abs(b - a) + 0.02); }
    for (const s of [-1, 1]) this.box('light', x + s * (w / 2 + 0.1), y0, (z0 + z1) / 2, 0.08, 0.12, Math.abs(z1 - z0));
  }
  /** A cloaked figure, for scale. */
  person(x: number, z: number, y = 0) {
    const g = new ConeGeometry(0.42, 1.75, 7).toNonIndexed(); g.translate(0, 0.87, 0); this.add('cloak', g, place(x, y, z, this.rnd() * 6));
    const h = new SphereGeometry(0.17, 7, 5).toNonIndexed(); h.translate(0, 1.62, 0); this.add('cloak', h, place(x, y, z, 0));
  }
  crowd(x0: number, z0: number, x1: number, z1: number, n: number, y = 0) { for (let i = 0; i < n; i++) this.person(this.range(x0, x1), this.range(z0, z1), y); }
  stalls(x0: number, z0: number, x1: number, z1: number, step = 7, y = 0) {
    for (let x = x0; x <= x1; x += step) for (let z = z0; z <= z1; z += step) { this.box('steel', x, y, z, 2.6, 0.95, 1); this.box('slate', x, y + 2.4, z, 3.4, 0.12, 2.6); for (const a of [-1.5, 1.5]) this.box('steel', x + a, y, z, 0.12, 2.4, 0.12); }
  }
}
const place = (x: number, y: number, z: number, yaw: number) => new Matrix4().makeRotationY(yaw).setPosition(x, y, z);
function metres(g: BufferGeometry) {
  const p = g.getAttribute('position'), n = g.getAttribute('normal'), uv = g.getAttribute('uv');
  for (let i = 0; i < p.count; i++) { const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i)), flat = ay > ax && ay > az; uv.setXY(i, (flat ? p.getX(i) : ax > az ? p.getZ(i) : p.getX(i)) / TILE, (flat ? p.getZ(i) : p.getY(i)) / TILE); }
}

interface View { name: string; air: number[]; street: number[]; span: number; mid: [number, number] }
const LAYOUTS: Record<string, { seed: number; view: View; build(c: City): void }> = {
  // One straight avenue from the gate to the citadel; everything lines up on it.
  spine: { seed: 11, view: { name: 'A  THE SPINE', air: [124, 104, 176, 0, -4, 4], street: [2, 1.7, 88, 0, 13, -60], span: 122, mid: [0, 0] }, build(c) {
    const W = 80, N = -112, S = 108;
    c.wall(-W, N, W, N); c.wall(-W, N, -W, S); c.wall(W, N, W, S); c.wall(-W, S, -13, S); c.wall(13, S, W, S);
    for (const x of [-W, W]) for (const z of [N, S]) c.tower(x, z, 11, 24);
    c.gatehouse(0, S); c.line(0, S - 6, 0, -52, 0, 0.22);
    for (const [z0, z1] of [[70, 100], [40, 65], [-20, 4], [-50, -25]]) for (const s of [-1, 1]) for (const [a, b] of [[7, 28], [33, 51], [55, 74]]) c.block(Math.min(s * a, s * b), z0, Math.max(s * a, s * b), z1, 6, a === 7 ? 13 : 9);
    // The market is a wide break in the avenue.
    for (const s of [-1, 1]) { c.block(Math.min(s * 36, s * 74), 9, Math.max(s * 36, s * 74), 35, 6, 10); c.stalls(s > 0 ? 9 : -30, 12, s > 0 ? 30 : -9, 33); }
    c.tower(0, 22, 7, 30);
    c.crowd(-30, 10, 30, 34, 50); c.crowd(-5, 36, 5, 96, 26); c.crowd(-5, -48, 5, 8, 16);
    for (const z of [58, -12, -38]) c.bridge(-7.5, z, 7.5, z, 6.2);
    // Citadel.
    c.box('slab', 0, 0, -82, 96, 3, 46); c.stairs(0, -50, -59.2, 0, 3, 16);
    for (const s of [-1, 1]) { c.mass({ x: s * 30, z: -84, y: 3, w: 24, d: 32, h: 15, roof: 'shed' }); c.tower(s * 14, -76, 9, 34, 3); }
    c.mass({ x: 0, z: -88, y: 3, w: 32, d: 28, h: 24, bay: 8, slit: true }); c.tower(0, -90, 15, 34, 27);
  } },
  // Streets run round a market in the middle; every alley leads in or out.
  rings: { seed: 23, view: { name: 'B  THE RINGS', air: [88, 112, 150, 0, -6, 6], street: [1.6, 1.7, 66, -0.5, 13, 0], span: 112, mid: [0, 0] }, build(c) {
    const at = (r: number, a: number) => [Math.sin(a) * r, Math.cos(a) * r] as const, N = 8, step = (Math.PI * 2) / N;
    for (const [r, deep, lo, hi] of [[31, 11, 7, 11], [49, 12, 6, 10], [68, 12, 6, 9], [86, 10, 5, 8]]) for (let k = 0; k < N; k++) {
      const a = k * step + step / 2, len = 2 * r * Math.tan(step / 2) - 13, n = Math.max(1, Math.round(len / 11)), each = len / n;
      for (let i = 0; i < n; i++) {
        if (c.rnd() < 0.05) continue;
        const off = (i + 0.5) * each - len / 2, [x, z] = at(r, a), g = c.rnd() < 0.5 ? 1.7 : 0;
        c.mass({ x: x + Math.cos(a) * off, z: z - Math.sin(a) * off, w: each - g, d: deep - c.range(0, 2), h: c.range(lo, hi), yaw: a, roof: c.pick<Roof>('flat', 'gable', 'shed', 'flat') });
      }
    }
    for (let k = 0; k < N; k++) {
      const a = k * step, [x0, z0] = at(103, a), [x1, z1] = at(103, a + step), [lx, lz] = at(17, a), [mx, mz] = at(96, a);
      c.wall(x0, z0, x1, z1);
      c.line(lx, lz, mx, mz, 0, 0.18);
      if (k) c.tower(x0, z0, 10, 24, 0, a); else c.gatehouse(0, 104);
      if (k % 2) { const [cx, cz] = at(52, a + step / 2), [dx, dz] = at(65, a + step / 2); c.bridge(cx, cz, dx, dz, 5.6); }
    }
    c.box('slab', 0, 0, 0, 13, 0.6, 13, Math.PI / 8); c.box('slab', 0, 0.6, 0, 11, 0.6, 11, Math.PI / 8);
    c.tower(0, 0, 9, 46, 1.2, Math.PI / 8);
    for (let k = 0; k < 16; k++) { const [x, z] = at(15.5, (k + 0.5) * (Math.PI / 8)); c.box('steel', x, 0, z, 2.6, 0.95, 1, (k + 0.5) * (Math.PI / 8)); c.box('slate', x, 2.4, z, 3.4, 0.12, 2.6, (k + 0.5) * (Math.PI / 8)); }
    for (let i = 0; i < 70; i++) { const [x, z] = at(c.range(9, 23), c.rnd() * 6.28); c.person(x, z); }
    c.crowd(-2.5, 26, 2.5, 95, 22);
  } },
  // Shelves of city climbing to a keep; roofs of one level meet the street of the next.
  steps: { seed: 37, view: { name: 'C  THE STEPS', air: [122, 90, 160, 2, 13, 0], street: [3, 1.7, 70, 0, 20, -10], span: 112, mid: [0, -4] }, build(c) {
    const W = 84, rise = 6, levels = [[92, 50], [50, 16], [16, -16], [-16, -46], [-46, -84]];
    levels.forEach(([z1, z0], i) => {
      const y = i * rise, w = W - i * 7;
      if (i) { c.box('slab', 0, 0, (z1 - 100) / 2, w * 2, y - 0.02, z1 + 100); for (const s of [-1, 1]) c.mass({ x: s * (w / 2 + 5), z: z1 - 1, y: y - rise, w: w - 12, d: 2.4, h: rise - 0.4, bay: 6, door: false }); }
      const back = z0 + (i < 4 ? 5 : 0), split = (z1 - 6 + back) / 2;
      if (i < 4) {
        for (const s of [-1, 1]) for (const [a, b] of [[7, w * 0.36], [w * 0.36 + 4, w * 0.68], [w * 0.68 + 3.5, w - 5]]) { c.block(Math.min(s * a, s * b), split + 1.8, Math.max(s * a, s * b), z1 - 5, 5, 8.5, y); c.block(Math.min(s * a, s * b), back, Math.max(s * a, s * b), split - 1.8, 5.2, 7, y); }
        c.stairs(0, z0 + 11, z0 - 0.5, y, y + rise, 7); for (const s of [-1, 1]) c.stairs(s * w * 0.7, z0 + 8, z0 - 0.5, y, y + rise, 2.6);
        c.line(0, z1 - 1, 0, z0 + 12, y, 0.18); c.crowd(-5, z0 + 12, 5, z1 - 2, 14, y); c.crowd(-w * 0.6, z1 - 4.5, w * 0.6, z1 - 1.5, 10, y);
        for (const s of [-1, 1]) c.bridge(s * w * 0.3, back + 0.5, s * w * 0.3, z0 - 0.5, y + rise, 2);
      }
    });
    c.wall(-W, 94, -13, 94, 11); c.wall(13, 94, W, 94, 11); c.gatehouse(0, 94); for (const s of [-1, 1]) { c.wall(s * W, 94, s * W, 16, 11); c.tower(s * W, 94, 10, 20); }
    c.mass({ x: 0, z: -68, y: 24, w: 40, d: 26, h: 16, bay: 7, slit: true }); c.tower(0, -72, 16, 34, 40);
    for (const s of [-1, 1]) { c.tower(s * 26, -60, 9, 30, 24); c.mass({ x: s * 40, z: -68, y: 24, w: 16, d: 24, h: 9, roof: 'shed' }); }
  } },
  // Tall slabs either side of a sunken canal, joined by bridges at every height.
  canyon: { seed: 53, view: { name: 'D  THE CANYON', air: [34, 104, 172, 2, -4, 8], street: [6.9, 1.7, 86, -1.5, 5.5, 40], span: 110, mid: [0, 0] }, build(c) {
    const W = 78, L = 96, bend = (z: number) => Math.sin(z / 34) * 9;
    c.wall(-W, -L, W, -L, 17); c.wall(-W, -L, -W, L, 17); c.wall(W, -L, W, L, 17); c.wall(-W, L, -26, L, 17); c.wall(26, L, W, L, 17);
    for (const x of [-W, W]) for (const z of [-L, L]) c.tower(x, z, 12, 30);
    for (const s of [-1, 1]) c.tower(s * 20, L, 12, 40); c.mass({ x: 0, z: L, y: 14, w: 30, d: 5, h: 6, bay: 5, door: false });
    for (let z = -88; z < 92; z += 15) {
      const x = bend(z), w = c.range(12, 14.4);
      for (const s of [-1, 1]) {
        const face = x + s * 9.2;
        c.box('slab', x + s * 7.3, -3, z, 4.4, 3, 15.2);
        c.mass({ x: face + s * 6, z, w: 12, d: w, h: c.range(12, 22), roof: c.pick<Roof>('flat', 'shed', 'flat') });
        const o = face + s * 12 + s * 4.5; c.block(Math.min(o, s * 72), z - 6.6, Math.max(o, s * 72), z + 6.4, 8, 15, 0, 15);
      }
      if (Math.round((z + 88) / 15) % 2) { c.bridge(x - 5.4, z, x + 5.4, z, 0.4, 3); }
      c.bridge(x - 9.4, z + 3.5, x + 9.4, z + 1, c.pick(6, 9, 12), 1.8); if (c.rnd() < 0.5) c.bridge(x - 9.4, z - 4, x + 9.4, z - 2.5, c.pick(4.6, 13.5), 1.4);
      c.crowd(x - 8.4, z - 7, x - 6, z + 7, 3); if (z < 76) c.crowd(x + 6, z - 7, x + 8.4, z + 7, 3);
      c.line(x - 5.3, z - 7, x - 5.3, z + 7, 0, 0.12); c.line(x + 5.3, z - 7, x + 5.3, z + 7, 0, 0.12);
    }
    c.box('water', 0, -2.4, 0, 60, 0.4, 3000); c.box('steel', 9, -2.2, 60, 2, 0.7, 6, 0.1); c.box('steel', 4, -2.2, 24, 2, 0.7, 6, -0.2);
    c.person(9, 59, -1.5);
  } },
};

/** The ring streets and the wall, leaving room for a main building. */
const w0 = (each: number, gap: number) => each - gap;
const ringAt = (r: number, a: number) => [Math.sin(a) * r, Math.cos(a) * r] as const, EIGHTH = Math.PI / 4;
function rings(c: City, o: { inner: number; clear: (x: number, z: number) => boolean; noTower?: number[]; lineTo?: (k: number) => number; varied?: boolean }) {
  for (const [r, deep, lo, hi] of [[31, 11, 7, 11], [49, 12, 6, 10], [68, 12, 6, 9], [86, 10, 5, 8]]) if (r >= o.inner) for (let k = 0; k < 8; k++) {
    const a = (k + 0.5) * EIGHTH, len = 2 * r * Math.tan(EIGHTH / 2) - 12.5, n = Math.max(1, Math.round(len / 11)), each = len / n;
    for (let i = 0; i < n; i++) {
      const off = (i + 0.5) * each - len / 2, [x0, z0] = ringAt(r, a), x = x0 + Math.cos(a) * off, z = z0 - Math.sin(a) * off, g = c.rnd() < 0.5 ? 1.7 : 0, d = deep - c.range(0, 2), h = c.range(lo, hi), roof = c.pick<Roof>('flat', 'gable', 'shed', 'flat');
      if (o.clear(x, z)) continue;
      if (o.varied) c.house(x, z, w0(each, g), d, h * 1.12, a); else c.mass({ x, z, w: w0(each, g), d, h, yaw: a, roof });
    }
  }
  for (let k = 0; k < 8; k++) {
    const a = k * EIGHTH, [x0, z0] = ringAt(103, a), [x1, z1] = ringAt(103, a + EIGHTH), [lx, lz] = ringAt(o.inner - 14, a), out = o.lineTo?.(k) ?? 96, [mx, mz] = ringAt(out, a);
    c.wall(x0, z0, x1, z1); if (out > o.inner) c.line(lx, lz, mx, mz, 0, 0.18);
    if (!k) c.gatehouse(0, 104); else if (!o.noTower?.includes(k)) c.tower(x0, z0, 10, 24, 0, a);
    const [cx, cz] = ringAt(52, a + EIGHTH / 2), [dx, dz] = ringAt(65, a + EIGHTH / 2); if (k % 2 && !o.clear(cx, cz) && !o.clear(dx, dz)) c.bridge(cx, cz, dx, dz, 5.6);
  }
  c.crowd(-2.5, 36, 2.5, 95, 22);
}
function market(c: City, r: number, n: number, clear = (_x: number, _z: number) => false) {
  for (let k = 0; k < n; k++) { const a = ((k + 0.5) * Math.PI * 2) / n, [x, z] = ringAt(r, a); if (Math.abs(x) < 3 || clear(x, z)) continue; c.box('steel', x, 0, z, 2.6, 0.95, 1, a); c.box('slate', x, 2.4, z, 3.4, 0.12, 2.6, a); }
  for (let i = 0; i < 60; i++) { const [x, z] = ringAt(c.range(r - 4, r + 5), c.rnd() * 6.28); if (!clear(x, z)) c.person(x, z); }
}
Object.assign(LAYOUTS, {
  // A stepped star of concrete in the middle; the market runs round its foot.
  citadel: { seed: 61, view: { name: 'B1  THE CITADEL', air: [104, 104, 176, 0, 21, 4], street: [1.6, 1.7, 74, -0.5, 19, 0], span: 112, mid: [0, 0] }, build(c: City) {
    rings(c, { inner: 49, clear: () => false });
    const star = (w: number, y: number, h: number, bay: number, o: Partial<MassDef> = {}) => { for (const yaw of [0, EIGHTH]) c.mass({ x: 0, z: 0, y, w, d: w, h, yaw, bay, door: false, ...o }); };
    c.box('slab', 0, 0, 0, 45, 1.2, 45); c.box('slab', 0, 0, 0, 45, 1.2, 45, EIGHTH);
    c.taper(0, 0, 1, 16, 0.86, 0.86, () => star(38, 1.2, 14, 7, { door: true }));
    c.taper(0, 0, 16, 34, 0.84, 0.84, () => star(25, 15.6, 17, 6, { slit: true }));
    c.taper(0, 0, 33, 56, 0.8, 0.8, () => star(15, 33, 22, 5, { slit: true }));
    c.taper(0, 0, 55, 84, 0.45, 0.45, () => c.mass({ x: 0, z: 0, y: 55.4, w: 9, d: 9, h: 28, bay: 4.5, door: false, slit: true, roof: 'spire' }));
    for (let k = 0; k < 4; k++) { const [x, z] = ringAt(24.5, k * EIGHTH * 2 + EIGHTH); c.taper(x, z, 0, 30, 0.6, 0.6, () => c.mass({ x, z, w: 6, d: 6, h: 28, yaw: EIGHTH, bay: 3, door: false, slit: true, roof: 'shed' })); }
    market(c, 35, 34);
  } },
  // A cathedral at the far wall, square on to the gate, with the market tower between.
  cathedral: { seed: 67, view: { name: 'B2  THE CATHEDRAL', air: [90, 104, 164, 0, 13, -10], street: [5, 1.7, -7, 0, 21, -52], span: 112, mid: [0, 0] }, build(c: City) {
    const clear = (x: number, z: number) => Math.abs(x) < 36 && z < -26;
    rings(c, { inner: 31, clear, noTower: [4], lineTo: (k) => (k === 4 ? 0 : 96) });
    c.box('slab', 0, 0, -68, 62, 2, 56); c.stairs(0, -33, -40.2, 0, 2, 22); c.line(0, -8, 0, -32, 0, 0.22);
    c.mass({ x: 0, z: -74, y: 2, w: 24, d: 44, h: 30, bay: 8, roof: 'gable', pitch: 1.5, slit: true });
    for (const s of [-1, 1]) {
      c.mass({ x: s * 18, z: -74, y: 2, w: 12, d: 42, h: 13, bay: 6, door: false, roof: 'flat' });
      for (let i = 0; i < 6; i++) { const z = -56 - i * 7.4; c.taper(s * 14, z, 2, 30, 0.45, 1, () => c.mass({ x: s * 20, z, y: 2, w: 16, d: 1.8, h: 27, bay: 8, door: false })); }
      c.taper(s * 16, -50, 2, 72, 0.5, 0.4, () => { c.mass({ x: s * 16, z: -50, y: 2, w: 9, d: 13, h: 34, bay: 4.5, slit: true }); c.mass({ x: s * 16, z: -50, y: 36.2, w: 8, d: 11, h: 34, bay: 4, door: false, slit: true, roof: 'shed', pitch: 1.6 }); });
    }
    for (const [y, h] of [[7, 17], [25.2, 5.5], [32, 2.4], [36, 6]]) c.box('light', 0, y, y > 33 ? -51.55 : -51.9, 0.4, h, 0.1);
    c.taper(0, 0, 0, 24, 0.5, 0.5, () => c.mass({ x: 0, z: 0, w: 5, d: 5, h: 22, yaw: EIGHTH, bay: 2.5, door: false, slit: true, roof: 'spire' }));
    market(c, 14, 14); c.crowd(-13, -31, -3, -18, 8); c.crowd(3, -31, 13, -18, 8);
  } },
  // One huge block on four legs, wider at the top, with the market in its shade.
  monolith: { seed: 71, view: { name: 'B3  THE MONOLITH', air: [96, 96, 164, 0, 15, 4], street: [1.8, 1.7, 52, -0.4, 14, 0], span: 112, mid: [0, 0] }, build(c: City) {
    rings(c, { inner: 31, clear: () => false });
    for (const x of [-13.5, 13.5]) for (const z of [-13.5, 13.5]) c.taper(x * 1.1, z * 1.1, 0, 17, 1.35, 1.35, () => c.mass({ x, z, w: 7, d: 7, h: 16, bay: 3.5 }));
    c.taper(0, 0, 17, 46, 1.3, 1.3, () => { c.mass({ x: 0, z: 0, y: 16.4, w: 38, d: 38, h: 29, bay: 7.6, door: false }); c.box('dark', 0, 16.2, 0, 38, 0.3, 38); });
    for (const [x, z, w, d] of [[0, 9, 18, 0.3], [0, -9, 18, 0.3], [9, 0, 0.3, 18], [-9, 0, 0.3, 18]]) c.box('light', x, 16.05, z, w, 0.12, d);
    c.mass({ x: -7, z: -5, y: 45.6, w: 22, d: 26, h: 12, bay: 6, door: false, roof: 'shed', slit: true }); c.taper(12, 9, 45, 74, 0.6, 0.6, () => c.mass({ x: 12, z: 9, y: 45.6, w: 8, d: 8, h: 28, bay: 4, door: false, slit: true, roof: 'shed' }));
    c.box('light', 0, 0, 0, 0.3, 16, 0.3); c.box('slab', 0, 0, 0, 6, 0.6, 6, EIGHTH);
    market(c, 13, 14, (x, z) => Math.abs(Math.abs(x) - 13.5) < 5 && Math.abs(Math.abs(z) - 13.5) < 5);
  } },
  // A walled fortress to one side, part of the city wall, with its own yard.
  fortress: { seed: 79, view: { name: 'B4  THE FORTRESS', air: [-98, 106, 156, 14, 11, 2], street: [21, 1.7, 1.5, 60, 15, -1], span: 112, mid: [4, 0] }, build(c: City) {
    const clear = (x: number, z: number) => x > 34 && Math.abs(z) < 40;
    rings(c, { inner: 31, clear, noTower: [2], lineTo: (k) => (k === 2 ? 40 : 96) });
    const [w, e, n, s] = [46, 104, -32, 32];
    c.wall(w, n, e, n, 17, 5); c.wall(w, s, e, s, 17, 5); c.wall(e, n, e, s, 17, 5); c.wall(w, n, w, -12, 17, 5); c.wall(w, 12, w, s, 17, 5);
    for (const x of [w, e]) for (const z of [n, s]) c.taper(x, z, 0, 34, 0.75, 0.75, () => c.mass({ x, z, w: 12, d: 12, h: 30, bay: 4, door: false, slit: true, roof: 'shed' }));
    c.gatehouse(w, 0, Math.PI / 2);
    c.box('slab', 80, 0, 0, 42, 2.4, 44);
    c.taper(80, 0, 2, 40, 0.74, 0.74, () => c.mass({ x: 80, z: 0, y: 2.4, w: 34, d: 36, h: 36, bay: 8.5, slit: true }));
    c.taper(83, 0, 38, 62, 0.7, 0.7, () => c.mass({ x: 83, z: -3, y: 38.6, w: 17, d: 19, h: 22, bay: 5, door: false, slit: true, roof: 'shed', pitch: 1.1 }));
    c.taper(71, 11, 2, 60, 0.55, 0.55, () => c.mass({ x: 71, z: 13, y: 2.4, w: 9, d: 9, h: 58, bay: 4.5, door: false, slit: true, roof: 'spire' }));
    c.crowd(52, -24, 60, 24, 14); c.taper(0, 0, 0, 30, 0.5, 0.5, () => c.mass({ x: 0, z: 0, w: 6, d: 6, h: 28, yaw: EIGHTH, bay: 3, door: false, slit: true, roof: 'spire' }));
    market(c, 15, 16); c.crowd(28, -6, 42, 6, 10);
  } },
});

/** The citadel, mixed up: no two sides alike. */
Object.assign(LAYOUTS, {
  // Leaning slabs of different heights packed round a core, each at its own angle.
  shards: { seed: 97, view: { name: 'B1-A  THE SHARDS', air: [104, 104, 176, 0, 21, 4], street: [1.6, 1.7, 74, -0.5, 19, 0], span: 112, mid: [0, 0] }, build(c: City) {
    rings(c, { inner: 49, clear: () => false, varied: true });
    c.box('slab', 0, 0, 0, 46, 1.2, 40, 0.2); c.box('slab', -2, 0, 2, 38, 1.2, 46, -0.3);
    c.lean(1, -0.05, -0.02, () => c.mass({ x: 2, z: -2, y: 1.2, w: 15, d: 13, h: 72, yaw: 0.35, bay: 5, slit: true, roof: 'shed', pitch: 1.7 }));
    // East: a sheer blade.
    c.lean(1, -0.13, 0.03, () => c.mass({ x: 17, z: -3, y: 1.2, w: 8, d: 30, h: 50, yaw: -0.16, bay: 7, slit: true, roof: 'shed', pitch: 2.2 }));
    // North: terraces stepping down.
    [[24, 9, 27], [19, 9, 19], [15, 8, 11]].forEach(([w, d, h], i) => c.mass({ x: -2 + i * 2.5, z: -13 - i * 5, y: 1.2, w, d, h, yaw: 0.1 + i * 0.13, bay: 5 }));
    // West: a block pushed out over the market on one thick leg.
    c.mass({ x: -21, z: 3, y: 0, w: 6, d: 9, h: 13, yaw: 0.5, bay: 4.5 }); c.mass({ x: -14, z: 1, y: 13.4, w: 27, d: 15, h: 15, yaw: 0.28, bay: 5, door: false, roof: 'shed', pitch: 0.8 }); c.mass({ x: -8, z: -4, y: 1.2, w: 13, d: 15, h: 40, yaw: -0.4, bay: 5, door: false });
    // South: two unlike towers and the way in between them.
    c.taper(10, 16, 1, 36, 0.5, 0.75, () => c.mass({ x: 10, z: 16, y: 1.2, w: 11, d: 10, h: 34, yaw: 0.6, bay: 5, slit: true, roof: 'spire' }));
    c.mass({ x: -7, z: 17, y: 1.2, w: 8, d: 9, h: 18, yaw: -0.25, bay: 4, roof: 'shed', pitch: 1.4 }); c.mass({ x: 1, z: 12, y: 1.2, w: 12, d: 8, h: 23, yaw: 0.05, bay: 6 }); c.box('light', 1, 3, 16.15, 0.3, 14, 0.1, 0.05);
    c.bridge(-9, 13, 9, 14, 14.5, 2.4); c.stairs(1, 25.5, 21, 0, 1.2, 9); market(c, 35, 32);
  } },
  // Split down the middle by a street; one half narrows as it rises, the other widens.
  split: { seed: 103, view: { name: 'B1-B  THE SPLIT', air: [104, 104, 176, 0, 18, 4], street: [0.6, 1.7, 47, -0.8, 14, 0], span: 112, mid: [0, 0] }, build(c: City) {
    rings(c, { inner: 49, clear: () => false, varied: true });
    c.taper(-15, -2, 0, 58, 0.55, 0.6, () => { c.mass({ x: -15, z: -2, w: 20, d: 40, h: 30, yaw: 0.07, bay: 7, slit: true }); c.mass({ x: -15, z: -7, y: 30.4, w: 19, d: 27, h: 30, yaw: 0.07, bay: 6, door: false, slit: true, roof: 'shed', pitch: 1.5 }); });
    c.taper(15, 3, 0, 34, 1.35, 1.2, () => c.mass({ x: 15, z: 3, w: 15, d: 27, h: 33, yaw: -0.12, bay: 5.4 }));
    c.mass({ x: 17, z: 6, y: 33.4, w: 13, d: 11, h: 11, yaw: 0.5, bay: 4, door: false, roof: 'gable', pitch: 1.4 });
    // Low, different things at the foot of each side.
    c.mass({ x: 17, z: -19, w: 18, d: 10, h: 14, yaw: -0.4, bay: 5, roof: 'shed', pitch: 1.1 }); for (let i = 0; i < 4; i++) c.taper(-27, 0, 0, 22, 0.75, 1, () => c.mass({ x: -27, z: -14 + i * 8, w: 9, d: 1.7, h: 20 - i * 3, bay: 4.5, door: false }));
    c.taper(-9, 23, 0, 30, 0.5, 0.5, () => c.mass({ x: -9, z: 23, w: 8, d: 8, h: 30, yaw: 0.7, bay: 4, slit: true, roof: 'spire' }));
    c.bridge(-9, -8, 9, -5, 11, 2.4); c.bridge(-7.5, 7, 7, 10, 18, 1.8); c.bridge(-8, -2, 7, -3, 25.5, 3); c.line(0, 34, 0, -34, 0, 0.2); c.crowd(-3, -24, 3, 24, 14);
    market(c, 36, 32, (x) => Math.abs(x) < 4);
  } },
  // Blocks stacked like a dropped pile, each one turned and pushed off the last.
  stack: { seed: 109, view: { name: 'B1-C  THE STACK', air: [104, 104, 176, 0, 20, 4], street: [1.6, 1.7, 74, -0.5, 19, 0], span: 112, mid: [0, 0] }, build(c: City) {
    rings(c, { inner: 49, clear: () => false, varied: true });
    const pile: [number, number, number, number, number, number, Roof][] = [[0, 0, 40, 32, 13, 0.12, 'flat'], [-5, 3, 32, 24, 13, 0.62, 'flat'], [4, -3, 27, 22, 14, -0.22, 'flat'], [-2, 2, 21, 17, 13, 0.95, 'flat'], [3, 0, 14, 13, 18, 0.3, 'shed']];
    let y = 0.4; pile.forEach(([x, z, w, d, h, yaw, roof], i) => { c.mass({ x, z, y, w, d, h, yaw, roof, bay: 5.4 - i * 0.2, door: !i, slit: i > 2, pitch: 1.3 }); y += h + 0.35; });
    c.taper(-6, -5, 27, 92, 0.35, 0.35, () => c.mass({ x: -6, z: -5, y: 27, w: 8, d: 8, h: 60, yaw: 0.5, bay: 4, door: false, slit: true, roof: 'spire' }));
    c.stairs(6, 32, 16.3, 0, 13.7, 7); // south: one long stair straight to the first roof
    c.mass({ x: 25, z: -4, w: 8, d: 12, h: 21, yaw: -0.3, bay: 4, roof: 'gable', pitch: 1.5 }); c.bridge(25, -2, 12, -1, 20.5, 2.2); // east: a chapel and a bridge
    for (const [x, z, h] of [[-25, -8, 26], [-26, 1, 19], [-24, 10, 12]]) c.taper(x, z, 0, h, 0.7, 0.7, () => c.mass({ x, z, w: 5.5, d: 5.5, h, yaw: h / 9, bay: 2.75, slit: true, roof: 'shed' })); // west: three posts
    c.mass({ x: -3, z: -21, w: 25, d: 9, h: 9, yaw: -0.14, bay: 5, roof: 'shed', pitch: 1.2 }); // north: a low hall
    market(c, 36, 32);
  } },
});

const renderer = new WebGLRenderer({ antialias: true, preserveDrawingBuffer: true }); document.body.append(renderer.domElement);
renderer.toneMapping = ACESFilmicToneMapping; renderer.shadowMap.enabled = true; renderer.shadowMap.type = PCFSoftShadowMap;
const mats = new Map<Skin, MeshStandardMaterial | ShaderMaterial>();
function material(skin: Skin) {
  if (mats.has(skin)) return mats.get(skin)!;
  let m: MeshStandardMaterial | ShaderMaterial;
  if (skin === 'glare') m = new ShaderMaterial({ transparent: true, depthWrite: false, blending: AdditiveBlending, vertexShader: 'varying float k; void main(){ k = uv.x; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }', fragmentShader: 'varying float k; void main(){ gl_FragColor = vec4(vec3(.78,.88,1.) * k * k * .5, 1.); }' });
  else {
    m = new MeshStandardMaterial({ roughness: 0.92, side: skin === 'slate' ? DoubleSide : undefined });
    if (skin === 'light') { m.color.set('#000'); m.emissive.set('#eaf2ff'); m.emissiveIntensity = 1.7; m.fog = false; }
    else if (skin === 'dark') m.color.set('#17191c'); else if (skin === 'cloak') m.color.set('#0c0d0f');
    else if (skin === 'water') { m.color.set('#1b2730'); m.roughness = 0.7; } else m.map = makeTexture(skin);
  }
  mats.set(skin, m); return m;
}
const built = new Map<string, Scene>();
function scene(id: string) {
  if (built.has(id)) return built.get(id)!;
  const L = LAYOUTS[id], c = new City(L.seed), s = new Scene(); L.build(c);
  if (id === 'canyon') for (const k of [-1, 1]) c.box('slab', k * 1518, -0.5, 0, 3000, 0.5, 3000); else c.box('slab', 0, -0.5, 0, 3000, 0.5, 3000);
  for (const [skin, parts] of c.bins) { for (const p of parts) for (const n of Object.keys(p.attributes)) if (!['position', 'normal', 'uv'].includes(n)) p.deleteAttribute(n); const m = new Mesh(mergeGeometries(parts)!, material(skin)); m.castShadow = !['light', 'glare', 'dark', 'water'].includes(skin); m.receiveShadow = true; s.add(m); }
  s.add(new Mesh(new SphereGeometry(900, 24, 16), new ShaderMaterial({ side: BackSide, depthWrite: false, uniforms: { a: { value: new Color('#7d868c') }, b: { value: new Color('#3e474f') } }, vertexShader: 'varying vec3 d; void main(){ d = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }', fragmentShader: 'uniform vec3 a, b; varying vec3 d; void main(){ gl_FragColor = vec4(mix(a, b, smoothstep(0., .5, d.y)), 1.);\n#include <colorspace_fragment>\n}' })));
  s.add(new HemisphereLight('#bcc7d2', '#4d4a47', 1.75));
  const sun = new DirectionalLight('#f3eee6', 2.3); sun.position.set(-110, 130, 85); sun.castShadow = true; const k = sun.shadow.camera; k.left = k.bottom = -160; k.right = k.top = 160; k.near = 1; k.far = 420; sun.shadow.mapSize.set(8192, 8192); sun.shadow.bias = -0.0005; sun.shadow.normalBias = 0.08; s.add(sun);
  built.set(id, s); return s;
}
Object.assign(window, { city: { ids: Object.keys(LAYOUTS), name: (id: string) => LAYOUTS[id].view.name, shot(id: string, kind: 'air' | 'street' | 'plan', w: number, h: number, eye?: number[]) {
  const s = scene(id), v = LAYOUTS[id].view; renderer.setSize(w, h, false);
  let cam: PerspectiveCamera | OrthographicCamera;
  if (kind === 'plan') { const r = v.span, a = w / h; cam = new OrthographicCamera(-r * a, r * a, r, -r, 1, 600); cam.position.set(v.mid[0], 300, v.mid[1]); cam.up.set(0, 0, -1); cam.lookAt(v.mid[0], 0, v.mid[1]); s.fog = null; }
  else { const e = eye ?? v[kind]; cam = new PerspectiveCamera(kind === 'air' ? 42 : 66, w / h, 0.2, 1500); cam.position.set(e[0], e[1], e[2]); cam.lookAt(e[3], e[4], e[5]); s.fog = new FogExp2('#7d868c', kind === 'air' ? 0.0013 : 0.006); }
  for (const m of mats.values()) m.needsUpdate = true;
  renderer.render(s, cam); return [renderer.domElement.toDataURL('image/jpeg', 0.92), renderer.info.render.triangles];
} } });
