import { BufferAttribute, BufferGeometry, Mesh, Quaternion, Vector3 } from 'three';
import type { Panel } from './models';
import { personMaterial } from './person';
import { B, type Rig } from './rig';

/** The world around a figure, asked in world space. */
export interface Surroundings {
  /** Height of the ground at or below a point, or null. */
  ground(x: number, y: number, z: number): number | null;
  /** Height of the lowest thing overhead within `max`, or null. */
  roof(from: Vector3, max: number): number | null;
  /** Distance to a wall, or null. */
  wall(from: Vector3, dir: Vector3, max: number): number | null;
}

interface Bumper { a: Vector3; b: Vector3; ra: number; rb: number; back: boolean; out?: Vector3 }
interface Link { a: number; b: number; len: number; give: number }

const STEP = 1 / 120, PASSES = 7, UP = 2;

/** Real cloth: a net of points that falls, drags in the air, and is pushed out
 *  of the body, the arms, the ground and any wall behind. */
export class Cape {
  readonly mesh: Mesh;
  private p: Vector3[] = [];
  private old: Vector3[] = [];
  private pin: Vector3[] = [];
  private pinWas: Vector3[] = [];
  private links: Link[] = [];
  private spare = 0;
  /** Seconds of wind so far. Game time, so the same moves always give the same cloth. */
  clock = 0;
  private fresh = true;
  private faced = new Quaternion();
  private going = new Vector3();
  private floor: number[] = [];
  private bumpers: Bumper[] = [];
  private readonly w: number;
  private readonly h: number;
  private readonly rows: number;
  private readonly cols: number;
  private readonly rest: Vector3[] = [];
  /** How far round each column is: 0 down the spine, 1 at the side. */
  private readonly round: number[] = [];

  constructor(private panel: Panel) {
    const { cols, rows } = panel;
    this.cols = cols; this.rows = rows;
    const top = Array.from({ length: cols }, (_, c) => new Vector3(...panel.top(c / (cols - 1))));
    const mid = new Vector3(0, 0, 0.02);
    for (const t of top) this.round.push(Math.atan2(Math.abs(t.x) / 0.215, (t.z - 0.01) / 0.135) / (Math.PI / 2));
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const t = r / (rows - 1), out = top[c].clone().sub(mid).setY(0).normalize();
      const q = top[c].clone().addScaledVector(out, 0.015 + (panel.flare - 1) * 0.22 * t);
      q.y -= panel.length(c / (cols - 1)) * t;
      this.rest.push(q);
      this.p.push(q.clone()); this.old.push(q.clone());
    }
    for (let i = 0; i < cols; i++) { this.pin.push(new Vector3()); this.pinWas.push(new Vector3()); this.floor.push(-1e3); }
    const link = (a: number, b: number, give: number) => this.links.push({ a, b, len: this.rest[a].distanceTo(this.rest[b]), give });
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const i = r * cols + c;
      if (c + 1 < cols) link(i, i + 1, 1);
      if (r + 1 < rows) link(i, i + cols, 1);
      if (c + 1 < cols && r + 1 < rows) { link(i, i + cols + 1, 0.35); link(i + 1, i + cols, 0.35); }
      if (c + 2 < cols) link(i, i + 2, 0.12 * (panel.stiff ?? 1));
      if (r + 2 < rows) link(i, i + 2 * cols, 0.1 * (panel.stiff ?? 1));
    }

    let around = 0;
    for (let c = 1; c < cols; c++) around += this.rest[(rows - 1) * cols + c].distanceTo(this.rest[(rows - 1) * cols + c - 1]);
    this.w = (cols - 1) * UP + 1; this.h = (rows - 1) * UP + 1;
    const g = new BufferGeometry(), n = this.w * this.h, weave = new Float32Array(n * 2), hem = new Float32Array(n * 2), idx: number[] = [];
    g.setAttribute('position', new BufferAttribute(new Float32Array(n * 3), 3));
    g.setAttribute('normal', new BufferAttribute(new Float32Array(n * 3), 3));
    for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w; x++) {
      weave[(y * this.w + x) * 2] = (x / (this.w - 1)) * 1.1;
      weave[(y * this.w + x) * 2 + 1] = (y / (this.h - 1)) * panel.length(0.5);
      // Where this point is from the middle of the nearest pair of bars, in metres.
      const u = x / (this.w - 1), near = (panel.bars ?? [9]).reduce((a, b) => (Math.abs(b - u) < Math.abs(a - u) ? b : a));
      hem[(y * this.w + x) * 2] = (u - near) * around; hem[(y * this.w + x) * 2 + 1] = (1 - y / (this.h - 1)) * panel.length(u);
      if (x + 1 < this.w && y + 1 < this.h) { const a = y * this.w + x; idx.push(a, a + this.w, a + 1, a + 1, a + this.w, a + this.w + 1); }
    }
    g.setAttribute('weave', new BufferAttribute(weave, 2));
    g.setAttribute('hem', new BufferAttribute(hem, 2));
    g.setIndex(idx);
    this.mesh = new Mesh(g, personMaterial(null, { color: panel.color }));
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
  }

  /** `at` and `q` place the figure in the world; `rig` is already posed. */
  update(dt: number, rig: Rig, at: Vector3, q: Quaternion, env: Surroundings, wind: number) {
    const bone = this.panel.bone === 'chest' ? B.chest : B.hips, inv = q.clone().invert();
    const world = (v: Vector3) => v.applyQuaternion(q).add(at);
    for (let c = 0; c < this.cols; c++) {
      this.pinWas[c].copy(this.pin[c]);
      world(rig.carry(bone, this.rest[c], this.pin[c]));
    }
    this.collect(rig, world);
    const jump = this.pin[0].distanceTo(this.pinWas[0]);
    if (this.fresh || jump > 1.2) {
      this.fresh = false;
      this.faced.copy(q);
      this.going.set(0, 0, 0);
      for (let i = 0; i < this.p.length; i++) { world(rig.carry(bone, this.rest[i], this.p[i])); this.old[i].copy(this.p[i]); }
      this.pinWas.forEach((v, c) => v.copy(this.pin[c]));
      dt = 0.4;
    }
    // On a quick turn the body carries most of the cape round with it, so the
    // hips do not swing out past its edge.
    const turn = inv.clone().premultiply(this.faced).invert().slerp(new Quaternion(), 0.25);
    this.faced.copy(q);
    for (let i = this.cols; i < this.p.length; i++) for (const v of [this.p[i], this.old[i]]) v.sub(at).applyQuaternion(turn).add(at);
    const last = (this.rows - 1) * this.cols;
    for (let c = 0; c < this.cols; c++) {
      const e = this.p[last + c];
      this.floor[c] = env.ground(e.x, Math.max(e.y, at.y) + 0.45, e.z) ?? -1e3;
    }
    const back = new Vector3(0, 0, 1).applyQuaternion(q).setY(0).normalize();
    const chest = world(rig.carry(B.chest, new Vector3(0, 1.25, 0)));
    const room = env.wall(chest, back, 0.8), ahead = env.wall(chest, back.clone().negate(), 0.8);
    // Keep the cloth on its own side of the body, whatever the legs do.
    const hips = rig.bones[B.hips].position, lean = rig.carry(B.chest, new Vector3(0, 1.3, 0));

    this.spare = Math.min(this.spare + dt, dt > 0.3 ? 0.4 : 0.05);
    const steps = Math.floor(this.spare / STEP), time = (this.clock += dt), tmp = new Vector3(), pinAt = new Vector3(), drift = new Vector3();
    this.spare -= steps * STEP;
    if (steps) drift.subVectors(this.pin[this.cols >> 1], this.pinWas[this.cols >> 1]).divideScalar(steps);
    // A sudden start or stop takes most of the cloth with it, so a grab or a
    // pull-up does not throw the cape over the shoulders.
    if (steps) {
      tmp.subVectors(drift, this.going).multiplyScalar(0.6);
      for (let i = this.cols; i < this.p.length; i++) this.old[i].sub(tmp);
      this.going.copy(drift);
    }
    for (let s = 1; s <= steps; s++) {
      for (let i = this.cols; i < this.p.length; i++) {
        const p = this.p[i], o = this.old[i];
        // Air also stops the cloth from whipping about faster than the body moves.
        tmp.subVectors(p, o).sub(drift);
        const quick = tmp.length(), most = 3.2 * STEP;
        if (quick > most) tmp.multiplyScalar((most + (quick - most) * 0.8) / quick);
        const vx = tmp.x + drift.x, vy = tmp.y + drift.y, vz = tmp.z + drift.z;
        o.copy(p);
        const gust = wind * Math.sin(time * 1.9 + p.x * 2.3 + p.z * 1.7) * STEP * STEP;
        // Air drag is what lifts the cape when running.
        p.x += vx * 0.985 + gust; p.y += vy * 0.988 - 9.8 * STEP * STEP; p.z += vz * 0.985 + gust * 0.6;
      }
      for (let c = 0; c < this.cols; c++) this.p[c].copy(pinAt.lerpVectors(this.pinWas[c], this.pin[c], s / steps));
      for (let k = 0; k < PASSES; k++) {
        for (const l of this.links) {
          const a = this.p[l.a], b = this.p[l.b];
          tmp.subVectors(b, a);
          const d = tmp.length() || 1e-6, wa = l.a < this.cols ? 0 : 1, wb = l.b < this.cols ? 0 : 1;
          if (!(wa + wb)) continue;
          tmp.multiplyScalar(((d - l.len) / d / (wa + wb)) * l.give);
          if (wa) a.add(tmp);
          if (wb) b.sub(tmp);
        }
        if (k % 2 === 0) this.collide(back, chest, room, ahead, at, inv, hips, lean);
      }
      this.collide(back, chest, room, ahead, at, inv, hips, lean);
      // A coat may lie flat over a lifted knee but never folds back up on itself.
      if (this.panel.bone === 'hips') for (let i = this.cols; i < this.p.length; i++) {
        const high = this.p[i].y - this.p[i - this.cols].y - 0.008;
        if (high > 0) { this.p[i].y -= high; this.old[i].y = Math.max(this.old[i].y - high, this.p[i].y); }
      }
    }
    this.draw(at, inv);
  }

  private collect(rig: Rig, world: (v: Vector3) => Vector3) {
    const at = (b: number, y: number, z = 0) => world(rig.carry(b, new Vector3(0, y, z)));
    const j = (b: number) => world(rig.bones[b].position.clone());
    this.bumpers = [
      { a: at(B.hips, 0.93, 0.025), b: at(B.spine, 1.14), ra: 0.188, rb: 0.155, back: true },
      { a: at(B.spine, 1.14), b: at(B.chest, 1.34, -0.005), ra: 0.155, rb: 0.17, back: true },
    ];
    for (const i of [0, 1]) {
      const s = i ? 1 : -1, x = (b: number, y: number, z: number, w: number) => world(rig.carry(b, new Vector3(s * w, y, z)));
      this.bumpers.push(
        { a: x(B.hips, 0.95, 0.045, 0.075), b: x(B.hips, 0.88, 0.03, 0.095), ra: 0.142, rb: 0.135, back: true },
        { a: j(B.thigh[i]), b: j(B.shin[i]), ra: 0.142, rb: 0.095, back: true },
        { a: j(B.shin[i]), b: j(B.foot[i]), ra: 0.085, rb: 0.075, back: true },
        { a: j(B.arm[i]), b: j(B.fore[i]), ra: 0.08, rb: 0.068, back: false, out: this.outside(rig, world, i, B.arm[i], B.fore[i]) });
      // Coat tails hang inside the hands, so the forearms leave them alone.
      if (this.panel.bone === 'chest') this.bumpers.push(
        { a: j(B.fore[i]), b: j(B.hand[i]), ra: 0.07, rb: 0.055, back: false, out: this.outside(rig, world, i, B.fore[i], B.hand[i]) },
        { a: j(B.hand[i]), b: x(B.hand[i], 0.98, 0, 0.42), ra: 0.06, rb: 0.05, back: false, out: this.outside(rig, world, i, B.hand[i], B.hand[i]) });
    }
  }

  /** For a lowered arm inside the cape: which way is out through the cloth. */
  private outside(rig: Rig, world: (v: Vector3) => Vector3, i: number, a: number, b: number) {
    if (!this.panel.sleeve || i) return undefined;
    const p = rig.bones[a].position.clone().add(rig.bones[b].position).multiplyScalar(0.5);
    if (p.y > rig.bones[B.arm[0]].position.y - 0.06) return undefined;
    const o = rig.bones[B.chest].position.clone(), d = p.sub(o).setY(0).normalize();
    return world(d.add(o)).sub(world(o)).normalize();
  }

  private collide(back: Vector3, chest: Vector3, room: number | null, ahead: number | null, at: Vector3, inv: Quaternion, hips: Vector3, lean: Vector3) {
    const v = new Vector3(), n = new Vector3(), was = new Vector3();
    for (let i = this.cols; i < this.p.length; i++) {
      was.copy(this.p[i]);
      const p = this.p[i], col = i % this.cols, u = this.round[col], over = this.panel.over ?? 0;
      // A cape lies close at the shoulders, where the hood covers it, and stands off lower down.
      const tuck = this.panel.bone === 'chest' ? Math.min(1, Math.max(0, Math.floor(i / this.cols) - 1) / 2) : 1;
      for (const b of this.bumpers) {
        // A raised arm slips under the top layer of a cloak instead of lifting it over the hood.
        if (over && !b.back) continue;
        v.subVectors(b.b, b.a);
        const t = Math.max(0, Math.min(1, n.subVectors(p, b.a).dot(v) / Math.max(1e-6, v.lengthSq())));
        const r = b.ra + (b.rb - b.ra) * t + (b.back ? over + (this.panel.gap ?? 0) * tuck : b.out && !tuck ? -0.008 : 0);
        n.subVectors(p, v.multiplyScalar(t).add(b.a));
        const d = n.length();
        if (d >= r) continue;
        if (b.out && u > 0.4) { const w = n.dot(b.out); if (w < 0.5 * d) { p.addScaledVector(b.out, -w + Math.sqrt(Math.max(0, w * w + r * r - d * d))); continue; } }
        const along = n.dot(back);
        // Something caught in front of the body leaves by the back, not the front.
        if (b.back && along < 0.35 * d && u < 0.8) p.addScaledVector(back, -along + Math.sqrt(Math.max(0, along * along + r * r - d * d)));
        else p.addScaledVector(n, (r - d) / Math.max(d, 1e-5));
      }
      if (u < 1.05) {
        // The line from chest to hips, seen from the side, marks the middle of the body.
        v.subVectors(p, at).applyQuaternion(inv);
        const t = Math.max(0, Math.min(1.2, (lean.y - v.y) / Math.max(0.05, lean.y - hips.y)));
        const least = lean.z + (hips.z - lean.z) * t + 0.11 + over - 0.25 * u ** 2;
        if (v.z < least && v.y < lean.y) p.addScaledVector(back, (least - v.z) * 0.5);
      }
      if (room !== null) { const d = v.subVectors(p, chest).dot(back) - (room - 0.03); if (d > 0) p.addScaledVector(back, -d); }
      if (ahead !== null) { const d = v.subVectors(p, chest).dot(back) + (ahead - 0.03); if (d < 0) p.addScaledVector(back, -d); }
      const f = this.floor[col] + 0.025;
      if (p.y < f && f - p.y < 0.35) { p.y = Math.min(f, p.y + 0.01); this.old[i].x += (p.x - this.old[i].x) * 0.3; this.old[i].z += (p.z - this.old[i].z) * 0.3; }
      // Being pushed aside must not fling the cloth: move its past along with it.
      this.old[i].addScaledVector(was.sub(p), -0.92);
    }
  }

  /** Smooth the net, add soft pleats and hand it to the graphics card. */
  private draw(at: Vector3, inv: Quaternion) {
    const pos = this.mesh.geometry.getAttribute('position') as BufferAttribute, nor = this.mesh.geometry.getAttribute('normal') as BufferAttribute;
    const { cols, rows, w, h } = this, get = (r: number, c: number) => this.p[Math.max(0, Math.min(rows - 1, r)) * cols + Math.max(0, Math.min(cols - 1, c))];
    const cr = (a: number, b: number, c: number, d: number) => (9 * (b + c) - a - d) / 16;
    const grid: Vector3[] = new Array(w * h);
    for (let r = 0; r < rows; r++) for (let x = 0; x < w; x++) {
      const c = x >> 1;
      if (!(x & 1)) grid[r * UP * w + x] = get(r, c).clone();
      else { const [a, b, e, d] = [get(r, c - 1), get(r, c), get(r, c + 1), get(r, c + 2)]; grid[r * UP * w + x] = new Vector3(cr(a.x, b.x, e.x, d.x), cr(a.y, b.y, e.y, d.y), cr(a.z, b.z, e.z, d.z)); }
    }
    for (let y = 1; y < h; y += 2) for (let x = 0; x < w; x++) {
      const g = (k: number) => grid[Math.max(0, Math.min(h - 1, k)) * w + x], [a, b, e, d] = [g(y - 3), g(y - 1), g(y + 1), g(y + 3)];
      grid[y * w + x] = new Vector3(cr(a.x, b.x, e.x, d.x), cr(a.y, b.y, e.y, d.y), cr(a.z, b.z, e.z, d.z));
    }
    const du = new Vector3(), dv = new Vector3();
    const normal = (x: number, y: number) => {
      du.subVectors(grid[y * w + Math.min(w - 1, x + 1)], grid[y * w + Math.max(0, x - 1)]);
      dv.subVectors(grid[Math.min(h - 1, y + 1) * w + x], grid[Math.max(0, y - 1) * w + x]);
      return dv.clone().cross(du).normalize();
    };
    const lift = grid.map((_, i) => { const x = i % w, y = Math.floor(i / w); return normal(x, y).multiplyScalar((1 + Math.sin(x * 1.45 + 0.6)) * 0.011 * (this.panel.pleat ?? 1) * Math.min(1, (y / h) * 2.2)); });
    grid.forEach((g, i) => g.add(lift[i]).sub(at).applyQuaternion(inv));
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x, g = grid[i], n = normal(x, y);
      pos.setXYZ(i, g.x, g.y, g.z);
      nor.setXYZ(i, n.x, n.y, n.z);
    }
    pos.needsUpdate = nor.needsUpdate = true;
  }

  /** For tests: how far the hem hangs below the collar, at its highest point. */
  hang() {
    const last = (this.rows - 1) * this.cols;
    return Math.min(...Array.from({ length: this.cols }, (_, c) => (this.p[c].y - this.p[last + c].y) / this.panel.length(c / (this.cols - 1))));
  }

  get follows() { return this.panel.bone; }
  get width() { return this.w; }
  /** Which way the drawn normals face: 1 when they point away from the body. */
  readonly outward = 1;

  /** For tests: the deepest any cloth point sits inside the torso or legs. */
  depth() {
    let worst = 0;
    const v = new Vector3(), n = new Vector3();
    for (let i = this.cols; i < this.p.length; i++) for (const b of this.bumpers) {
      if (this.panel.over && !b.back) continue;
      v.subVectors(b.b, b.a);
      const t = Math.max(0, Math.min(1, n.subVectors(this.p[i], b.a).dot(v) / Math.max(1e-6, v.lengthSq())));
      worst = Math.max(worst, b.ra + (b.rb - b.ra) * t + (b.back ? Math.min(0, this.panel.gap ?? 0) : 0) - n.subVectors(this.p[i], v.multiplyScalar(t).add(b.a)).length());
    }
    return worst;
  }
}
