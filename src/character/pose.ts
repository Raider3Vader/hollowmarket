import { Vector3 } from 'three';
import type { Surroundings } from './cape';
import { CLIPS, sample, unpack } from './clips';
import { newPose, type Pose } from './rig';

/** What a figure is doing. The game and the model page both fill this in. */
export interface Motion {
  state: 'ground' | 'air' | 'script' | 'hang' | 'climb';
  /** Feet, in the world, and the way the body faces. */
  at: Vector3;
  heading: number;
  vel: Vector3;
  sneaking: boolean;
  aiming: boolean;
  /** Seconds of landing recovery left, and whether it is a roll. */
  recover: number;
  rolling: boolean;
  ledge: Vector3 | null;
  /** The lip being left, when springing from one to another. */
  fromLedge: Vector3 | null;
  clip: 'mantle' | 'vault' | 'leap' | 'lower' | null;
  /** 0 to 1 through a scripted move. */
  t: number;
  fromGround: boolean;
  /** Rung spacing on a ladder; 0 for vines. */
  rung: number;
}

const UP = new Vector3(0, 1, 0), TAU = Math.PI * 2;
const cl = (x: number, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const sm = (x: number) => { x = cl(x); return x * x * (3 - 2 * x); };
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const frac = (x: number) => x - Math.floor(x);
const sd = (i: number) => (i ? 1 : -1);
/** Heights of the toes on the wall while hanging, above the bottom of the body. */
const HANG_FOOT = [0.02, 0.17];
/** How high the lip is above the feet when hanging. */
const HIGH = 1.95;
/** Key poses for going over an edge, measured from the lip: how far through,
 *  hips (right, up, out), hip turns (lean, twist, tip), chest and head lean,
 *  left foot (up, out, pitch), right foot (up, out, pitch), right foot sideways. */
const OVER = [
  [0, 0, -1.02, 0.33, -0.1, 0, 0, 0.05, -0.28, -1.92, 0.16, 0.7, -1.78, 0.16, 0.7, 0],
  [0.1, 0, -0.77, 0.32, -0.06, 0.04, 0.02, 0.08, -0.35, -1.7, 0.16, 0.6, -1.5, 0.16, 0.6, 0],
  [0.2, 0.01, -0.5, 0.31, 0.08, 0.06, 0.03, 0.34, -0.15, -1.36, 0.2, 0.3, -1.15, 0.18, 0.4, 0],
  [0.31, 0, -0.2, 0.31, 0.5, 0.06, 0.05, 0.98, 0.35, -1.04, 0.32, -0.5, -0.98, 0.29, -0.2, 0.02],
  [0.44, -0.03, 0.1, 0.23, 0.85, 0.1, 0.14, 1.2, 0.5, -0.7, 0.36, -0.7, -0.42, 0.26, -0.5, 0.03],
  [0.56, -0.02, 0.33, 0.06, 0.88, 0.14, 0.12, 1.18, 0.5, -0.46, 0.34, -0.8, 0.02, -0.14, 0, -0.02],
  [0.69, 0.02, 0.52, -0.08, 0.66, 0.08, 0.04, 0.92, 0.35, -0.08, 0.2, -0.9, 0, -0.17, 0, -0.01],
  [0.83, 0.02, 0.74, -0.2, 0.32, 0, 0, 0.45, 0.15, 0.1, -0.12, -0.4, 0, -0.18, 0, 0],
  [1, 0, 0.915, -0.28, 0.03, 0, 0, 0.05, 0.05, 0, -0.2, 0, 0, -0.3, 0, 0],
];

/** A hand or foot that stays put while the body moves, then swings to its next
 *  hold. Returns the world position along the line of travel. */
function hold(along: number, stride: number, offset: number, centre: number, snap: (v: number) => number) {
  const u = along / stride + offset, n = Math.floor(u), f = u - n, still = 0.66;
  const spot = (k: number) => snap((k + still / 2 - offset) * stride + centre);
  const s = f < still ? 0 : sm((f - still) / (1 - still));
  return { at: mix(spot(n), spot(n + 1), s), swing: Math.sin(Math.PI * s) };
}

/** Works out hands, feet and posture for the current move. */
export class Poser {
  phase = 0;
  private squat = 0;
  private squatVel = 0;
  private was: Motion['state'] = 'ground';
  private lastVel = new Vector3();
  private push = new Vector3();
  private lastHeading = 0;
  private turning = 0;
  private time = 0;
  private stoop = 0;
  private low = 0;
  private sink = 0;
  private settled = false;
  private shimmy = 0;
  private lastAlong = 0;
  /** Whole-body tumble for a roll. */
  spin = 0;

  make(dt: number, m: Motion, env: Surroundings): Pose {
    const p = newPose();
    this.time += dt;
    const right = new Vector3(Math.cos(m.heading), 0, -Math.sin(m.heading)), fwd = new Vector3(-Math.sin(m.heading), 0, -Math.cos(m.heading));
    const local = (v: Vector3) => v.clone().sub(m.at).applyAxisAngle(UP, -m.heading);
    if (this.was === 'air' && m.state === 'ground') this.squatVel = cl(-this.lastVel.y, 0, 14) * 0.28;
    this.squatVel += (-this.squat * 190 - this.squatVel * 21) * dt;
    this.squat = cl(this.squat + this.squatVel * dt, -0.02, 0.4);
    const k = 1 - Math.exp(-9 * dt);
    if (dt > 0) {
      this.push.lerp(m.vel.clone().sub(this.lastVel).divideScalar(dt).setY(0).clampLength(0, 18), k);
      const d = Math.atan2(Math.sin(m.heading - this.lastHeading), Math.cos(m.heading - this.lastHeading)) / dt;
      this.turning += (cl(d, -7, 7) - this.turning) * k;
    }
    this.lastHeading = m.heading;
    if (this.was !== 'ground') { this.low = m.sneaking ? 1 : 0; this.settled = false; }
    this.was = m.state;
    this.lastVel.copy(m.vel);
    this.spin = 0;

    if (m.state === 'ground') this.walk(dt, p, m, env, right, fwd);
    else if (m.state === 'air') this.fly(p, m, fwd);
    else if (m.state === 'climb') this.climb(p, m);
    else if (m.state === 'hang') this.hang(p, m, env, local, right, fwd);
    else if (m.clip === 'vault') this.vault(p, m, local);
    else if (m.clip === 'leap') this.leap(p, m, env, local, fwd);
    else this.mantle(p, m, env, local, fwd);

    // Bend down under anything too low, such as a stall's canopy.
    let need = 0;
    // While climbing, the lip itself does not count, only what is above it.
    const eye = Math.max(m.at.y + 0.75, m.state === 'script' && m.ledge ? m.ledge.y + 0.3 : -1e3);
    if (m.state !== 'hang' && m.state !== 'climb') for (const a of [-0.1, 0.25, 0.6]) {
      const h = env.roof(m.at.clone().addScaledVector(fwd, a).setY(eye), 1.2);
      if (h !== null) need = Math.max(need, (m.state !== 'ground' ? 1.96 : m.sneaking ? 1.6 : 1.89) - (h - m.at.y));
    }
    need = cl(need, 0, 0.6);
    this.stoop += (need - this.stoop) * (1 - Math.exp(-(need > this.stoop ? 16 : 4) * dt));
    if (this.stoop > 0.002) {
      const drop = this.stoop * 0.55;
      p.hip.y -= drop; p.hip.z += this.stoop * 0.3;
      p.hipTurn.x += this.stoop * 0.5; p.chestTurn.x += this.stoop * 1.3; p.headTurn.x -= this.stoop * 0.2;
      if (m.state === 'ground') for (const h of p.hand) { h.y -= drop; h.z -= this.stoop * 0.3; }
    }
    return p;
  }

  private walk(dt: number, p: Pose, m: Motion, env: Surroundings, right: Vector3, fwd: Vector3) {
    const v = Math.hypot(m.vel.x, m.vel.z), go = sm(v / 0.7), breath = Math.sin(this.time * 1.7);
    this.low += ((m.sneaking ? 1 : 0) - this.low) * (1 - Math.exp(-11 * dt));
    const low = this.low, ux = v > 0.05 ? m.vel.dot(right) / v : 0, uz = v > 0.05 ? m.vel.dot(fwd) / v : 1;
    // Pick the recordings either side of this speed.
    const toJog = sm((v - 1.7) / 1.1), toRun = sm((v - 3.2) / 1.2), up = 1 - low;
    const mixed = { walk: (1 - toJog) * up, jog: toJog * (1 - toRun) * up, run: toRun * up, sneak: low };
    // Slower than recorded: shorter steps. Faster: longer ones, up to a point.
    const natural = CLIPS.walk.speed * mixed.walk + CLIPS.jog.speed * mixed.jog + CLIPS.run.speed * mixed.run + CLIPS.sneak.speed * low;
    const stretch = cl(Math.sqrt(v / natural), 0.45, 1.16 + low * 0.34);
    const stride = (CLIPS.walk.stride * mixed.walk + CLIPS.jog.stride * mixed.jog + CLIPS.run.stride * mixed.run + CLIPS.sneak.stride * low) * stretch;
    // Walking backwards runs the stride in reverse.
    const way = uz < -0.35 ? -1 : 1, dx = ux * way, dz = Math.abs(uz) < 0.35 && way > 0 ? Math.max(0, uz) : Math.abs(uz);
    this.phase = frac(this.phase + (way * v * dt) / stride);
    unpack(sample(mixed, this.phase), p);

    // Standing: weight on one leg, breathing.
    const still = newPose();
    still.hip.set(0.018, 0.915 - low * 0.17 + breath * 0.003, low * 0.05);
    still.hipTurn.set(0.02 + low * 0.24, 0.06, -0.015); still.chestTurn.set(0.04 + low * 0.6 + breath * 0.008, 0, 0.01); still.headTurn.x = 0.05 + low * 0.08;
    for (const i of [0, 1]) {
      const s = sd(i);
      still.foot[i].set(s * (0.1 + low * 0.03), 0, i ? -0.04 - low * 0.16 : 0.07 + low * 0.14);
      still.knee[i].set(s * 0.22, 0, -1);
      still.hand[i].set(s * 0.25, 0.86 - low * 0.02, -0.02 - low * 0.22); still.elbow[i].set(s * 0.35, -0.2, 1);
    }
    still.footPitch.set(-low * 0.35, 0, 0);
    // How bent forward the arms and chest are when sneaking: keep them in close.
    if (low > 0.01) for (const i of [0, 1]) p.hand[i].lerp(new Vector3(sd(i) * 0.27, p.hand[i].y - 0.02, p.hand[i].z * 0.8 - 0.1), low * 0.7);
    for (const i of [0, 1]) {
      const f = p.foot[i], side = f.x, z = f.z * stretch;
      f.set(side + -z * dx, f.y * (0.6 + 0.4 * Math.min(1, stretch)), z * dz);
    }
    const fast = cl((v - CLIPS.run.speed) / 2) * up;
    each(p, still, 1 - go);

    // Lean into speeding up, slowing down and turning.
    const accel = cl(this.push.dot(fwd) * 0.013, -0.18, 0.2), tip = cl(-this.turning * v * 0.011, -0.22, 0.22), lean = accel + this.squat * 1.3 + fast * 0.1;
    p.hip.y -= this.squat;
    p.hipTurn.x += lean * 0.45; p.chestTurn.x += lean; p.headTurn.x += lean * 0.25;
    p.hipTurn.z += tip * 0.7; p.chestTurn.z += tip; p.headTurn.z += tip * 0.3;
    for (const i of [0, 1]) { p.hand[i].y -= this.squat; p.hand[i].z -= lean * 0.38; p.curl[i] = 0.25 + toJog * up * 0.3; }
    if (m.aiming) {
      p.hand[0].set(-0.06, p.hip.y + 0.42, -0.44); p.hand[1].set(0.12, p.hip.y + 0.38, -0.34);
      p.chestTurn.y -= 0.3;
    }
    if (m.recover > 0 && m.rolling) {
      const t = 1 - cl(m.recover / 0.45), tuck = Math.sin(Math.PI * cl(t));
      this.spin = -sm(t) * TAU;
      this.tuck(p, tuck);
    } else if (m.recover > 0.05) {
      const s = sm(m.recover / 0.4);
      p.hip.y -= 0.22 * s;
      p.chestTurn.x += 0.5 * s;
      p.hand[1].lerp(new Vector3(0.2, 0.1, -0.42), s * 0.85);
    }

    // Feet follow slopes and steps; hips sink so the lower foot can reach.
    let drop = 0;
    for (const i of [0, 1]) {
      const w = p.foot[i].clone().applyAxisAngle(UP, m.heading).add(m.at), g = env.ground(w.x, m.at.y + 0.5, w.z);
      // Past an edge the foot stays level instead of reaching for a floor far below.
      const d = g === null || g < m.at.y - 0.45 ? 0 : Math.min(0.42, g - m.at.y);
      p.foot[i].y += d;
      drop = Math.min(drop, d);
    }
    this.sink += (drop - this.sink) * (this.settled ? 1 - Math.exp(-16 * dt) : 1);
    this.settled = true;
    p.hip.y += this.sink * 0.85;
    for (const i of [0, 1]) p.hand[i].y += this.sink * 0.85;
  }

  private tuck(p: Pose, t: number) {
    p.hip.lerp(new Vector3(0, 0.42, 0.12), t);
    p.hipTurn.x = mix(p.hipTurn.x, 0.7, t); p.chestTurn.x = mix(p.chestTurn.x, 1.5, t); p.headTurn.x = mix(p.headTurn.x, 1.9, t);
    for (const i of [0, 1]) {
      p.foot[i].lerp(new Vector3(sd(i) * 0.11, 0.12, 0.02), t);
      p.hand[i].lerp(new Vector3(sd(i) * 0.2, 0.36, -0.32), t);
    }
  }

  private fly(p: Pose, m: Motion, fwd: Vector3) {
    const up = cl(m.vel.y / 5, -1, 1), fall = sm(-m.vel.y / 6), f = cl(m.vel.dot(fwd) / 5);
    const sway = Math.sin(this.time * 7) * 0.02 * fall;
    p.hip.set(0, 0.92, 0);
    p.hipTurn.x = 0.1 + f * 0.12; p.chestTurn.x = 0.12 + f * 0.2 - fall * 0.05; p.headTurn.x = 0.05 + fall * 0.35;
    p.foot[0].set(-0.1, mix(0.4, 0.12, fall), mix(-0.34 * f - 0.05, -0.2, fall));
    p.foot[1].set(0.11, mix(0.16, 0.2, fall), mix(0.42 * f + 0.02, 0.12, fall));
    p.footPitch.set(mix(-0.2, 0.1, fall), mix(-0.95, -0.35, fall), 0);
    p.hand[0].set(-0.4 - sway, 1.12 + 0.12 * up + fall * 0.2, 0.08 * f - 0.1);
    p.hand[1].set(0.4 - sway, 1.22 + 0.1 * up + fall * 0.14, -0.26 * f - 0.08);
    for (const i of [0, 1]) p.elbow[i].set(sd(i) * 0.6, -0.5, 0.7);
  }

  private grip(p: Pose, i: number, at: Vector3, amount = 1) {
    p.hand[i].copy(at);
    p.aim[i] = amount;
    p.elbow[i].set(sd(i) * 0.4, -1, 0.35);
  }

  /** A hand on an edge. `over` 0 hangs from hooked fingers with the wrist in line
   *  with the arm; 1 presses down with a flat palm on top. `edge` is the lip. */
  private edgeHand(p: Pose, i: number, x: number, edge: Vector3, over: number, lift = 0) {
    const s = sd(i), arc = Math.sin(Math.PI * over) * 0.03;
    this.grip(p, i, new Vector3(x, edge.y + mix(-0.085, 0.045, over) + arc + lift * 0.09, edge.z + mix(0.045, -0.035, over) + arc + lift * 0.05));
    p.aimDir[i].set(-s * mix(0.06, 0.4, over), mix(1, 0.12, over), mix(-0.22, -1, over)).normalize();
    p.aimPalm[i].set(0, mix(-0.22, -1, over), mix(-1, -0.12, over)).normalize();
    p.curl[i] = mix(0.62, 0.06, over) - lift * 0.3;
  }

  /** Sole of a foot pressed on the wall in front, if there is one there. */
  private brace(p: Pose, i: number, m: Motion, env: Surroundings, fwd: Vector3, x: number, y: number, lift = 0) {
    const from = new Vector3(x, y + 0.1, 0.05).applyAxisAngle(UP, m.heading).add(m.at), d = env.wall(from, fwd, 1);
    const pitch = d === null ? -0.7 : 0.7;
    p.foot[i].set(x, y, d === null ? 0.05 + Math.sin(this.time * 2 + i * 2) * 0.03 : 0.05 - d + 0.15 + lift * 0.09);
    if (i) p.footPitch.y = pitch; else p.footPitch.x = pitch;
    p.knee[i].set(sd(i) * 0.5, 0.2, -1);
  }

  private hang(p: Pose, m: Motion, env: Surroundings, local: (v: Vector3) => Vector3, right: Vector3, fwd: Vector3) {
    const e = local(m.ledge!), along = m.at.dot(right), breath = Math.sin(this.time * 2.1);
    let reach = 0;
    for (const i of [0, 1]) {
      // Hands take turns moving along the lip.
      const h = hold(along, 0.46, i * 0.5, sd(i) * 0.2, (v) => v);
      this.edgeHand(p, i, h.at - along, e, 0, h.swing);
      reach += (h.at - along) * 0.5;
      const f = hold(along, 0.46, i * 0.5 + 0.25, sd(i) * 0.12, (v) => v);
      this.brace(p, i, m, env, fwd, f.at - along, HANG_FOOT[i] + f.swing * 0.06, f.swing);
    }
    // The body hangs long from the arms and swings a little with each reach.
    const sway = this.shimmy += (cl(along - this.lastAlong, -0.03, 0.03) * 4 - this.shimmy) * 0.12;
    this.lastAlong = along;
    p.hip.set(reach * 0.4 + Math.sin(this.time * 1.3) * 0.01 - sway * 0.6, 0.925 + breath * 0.006, 0.0);
    p.hipTurn.set(-0.1, reach * 0.5, sway + reach * 0.5); p.chestTurn.set(0.05 + breath * 0.012, reach * 0.3, sway * 0.4 - reach * 0.5); p.headTurn.set(-0.28, reach * 0.8, 0);
  }

  private climb(p: Pose, m: Motion) {
    const y = m.at.y, stride = 0.64, snap = m.rung ? (v: number) => Math.round((v - 0.3) / m.rung) * m.rung + 0.3 : (v: number) => v;
    for (const i of [0, 1]) {
      // As recorded: a foot steps up, then the hand on the same side reaches.
      const h = hold(y, stride, i * 0.5, 1.42, snap), f = hold(y, stride, i * 0.5 + 0.28, 0.36, snap);
      this.grip(p, i, new Vector3(sd(i) * (m.rung ? 0.17 : 0.21), h.at - y - 0.03, -0.27 + h.swing * 0.09));
      p.aimPalm[i].set(-sd(i) * 0.15, -0.35, -1).normalize(); p.aimDir[i].set(-sd(i) * 0.12, 1, -0.55).normalize();
      p.curl[i] = 0.95 - h.swing * 0.6;
      p.elbow[i].set(sd(i) * 0.45, -1, 0.3);
      p.foot[i].set(sd(i) * (m.rung ? 0.1 : 0.14), Math.max(0, f.at - y) + 0.01 + f.swing * 0.03, -0.16 + f.swing * 0.12);
      const pt = -0.12 - f.swing * 0.25;
      if (i) p.footPitch.y = pt; else p.footPitch.x = pt;
      p.knee[i].set(sd(i) * 0.3, 0.1, -1);
    }
    // Hips swing over the standing leg and turn towards the one that lifts.
    const c = Math.cos(TAU * (y / stride + 0.28 - 0.83)), push = Math.sin(2 * TAU * (y / stride) + 0.6);
    p.hip.set(c * 0.045, 0.92 + push * 0.022, 0.1);
    p.hipTurn.set(0.1, c * 0.24, c * 0.07); p.chestTurn.set(0.33 + push * 0.03, c * 0.1, -c * 0.04); p.headTurn.set(-0.12, 0, 0);
  }

  /** Over an edge, up or down. The poses follow a recording of someone climbing
   *  off a ledge, played backwards, with a pull-up in front of it. */
  private mantle(p: Pose, m: Motion, env: Surroundings, local: (v: Vector3) => Vector3, fwd: Vector3) {
    const e = local(m.ledge ?? m.at.clone().addScaledVector(fwd, 0.35)), h = e.y;
    const u = cl((HIGH - h) / HIGH) * 0.75 + cl((e.z + 0.34) / 0.62) * 0.25;
    let k = 0;
    while (k < OVER.length - 2 && u > OVER[k + 1][0]) k++;
    const f = cl((u - OVER[k][0]) / (OVER[k + 1][0] - OVER[k][0]));
    // A smooth curve through the key poses, so nothing stops at each one.
    const q = (c: number) => {
      const K = (n: number) => OVER[cl(n, 0, OVER.length - 1)], a = K(k), b = K(k + 1), w = b[0] - a[0];
      const slope = (n: number) => { const l = K(n - 1), r = K(n + 1), d0 = n > 0 ? (K(n)[c] - l[c]) / (K(n)[0] - l[0]) : 0, d1 = n < OVER.length - 1 ? (r[c] - K(n)[c]) / (r[0] - K(n)[0]) : 0; return d0 * d1 <= 0 ? 0 : (2 * d0 * d1) / (d0 + d1); };
      const f2 = f * f, f3 = f2 * f;
      return a[c] * (2 * f3 - 3 * f2 + 1) + slope(k) * w * (f3 - 2 * f2 + f) + b[c] * (3 * f2 - 2 * f3) + slope(k + 1) * w * (f3 - f2);
    };
    const end = sm((u - 0.8) / 0.2), rel = (x: number, y: number, z: number) => new Vector3(x, h + y, e.z + z);
    p.hip.copy(rel(q(1), q(2), q(3))).lerp(new Vector3(0, 0.915, 0), end);
    p.hipTurn.set(q(4), q(5), q(6)); p.chestTurn.set(q(7), q(5) * 0.5, -q(6) * 0.4); p.headTurn.set(q(8), 0, 0);
    // Feet: first walking up the wall, then the right one steps on top, then the left.
    const wall = 1 - sm((u - 0.2) / 0.14);
    for (const i of [0, 1]) {
      const c = 9 + i * 3, foot = rel(sd(i) * 0.11 + (i ? q(15) : 0), q(c), q(c + 1)), pitch = q(c + 2);
      const step = hold(-h, 0.62, i * 0.5, 0, (v) => v);
      this.brace(p, i, m, env, fwd, sd(i) * 0.11, HANG_FOOT[i] + (step.at + h) * 0.4, step.swing);
      p.foot[i].lerp(foot, 1 - wall).lerp(new Vector3(sd(i) * 0.1, 0, i ? -0.04 : 0.07), end);
      const was = i ? p.footPitch.y : p.footPitch.x, pt = mix(was, pitch, 1 - wall) * (1 - end);
      if (i) p.footPitch.y = pt; else p.footPitch.x = pt;
      p.knee[i].set(sd(i) * mix(0.35, i ? 0.55 : 0.2, 1 - wall), 0.15, -1);
    }
    // Hands: hooked, then palms flat on top as the shoulders come over, then free.
    const over = sm((u - 0.2) / 0.1);
    for (const i of [0, 1]) {
      const off = sm((u - (i ? 0.7 : 0.62)) / 0.16);
      this.edgeHand(p, i, sd(i) * mix(0.2, 0.3, over), e, over);
      // Elbows stay close to the ribs and swing back, then up, as the weight comes over.
      const press = sm((u - 0.27) / 0.12);
      p.elbow[i].set(sd(i) * mix(0.3, 0.22, over), mix(-1, 0.35, press), mix(0.35, 1, over));
      p.hand[i].lerp(new Vector3(sd(i) * 0.26, mix(p.hip.y - 0.02, 0.86, end), p.hip.z - 0.16 * (1 - end)), off);
      p.aim[i] = 1 - off; p.curl[i] = mix(p.curl[i], 0.28, off);
      p.elbow[i].lerp(new Vector3(sd(i) * 0.35, -0.2, 1), off);
    }
    if (m.fromGround && m.clip === 'mantle') {
      // A dip of the knees before springing up.
      const dip = Math.sin(Math.PI * cl(m.t / 0.2)), stay = 1 - sm((m.t - 0.1) / 0.14);
      if (stay > 0) {
        const s = newPose(); s.hip.y = 0.91 - dip * 0.16; s.hipTurn.x = dip * 0.3; s.chestTurn.x = 0.05 + dip * 0.4;
        for (const i of [0, 1]) { s.hand[i].copy(p.hand[i]).lerp(new Vector3(sd(i) * 0.24, 1.05, -0.2), 0.7); s.foot[i].z = i ? -0.05 : 0.08; s.elbow[i].copy(p.elbow[i]); s.aim[i] = p.aim[i]; s.aimDir[i].copy(p.aimDir[i]); s.aimPalm[i].copy(p.aimPalm[i]); }
        each(p, s, stay);
      }
    }
  }

  /** Crouch, spring and catch; or push off one lip to reach the next. */
  private leap(p: Pose, m: Motion, env: Surroundings, local: (v: Vector3) => Vector3, fwd: Vector3) {
    const to = m.ledge ? local(m.ledge) : new Vector3(0, 1.75, -0.32), t = m.t;
    if (m.fromGround) {
      const dip = Math.sin(Math.PI * cl(t / 0.36));
      p.hip.set(0, 0.92 - dip * 0.24, 0.02); p.hipTurn.x = dip * 0.35; p.chestTurn.x = 0.08 + dip * 0.55; p.headTurn.x = -0.3;
      for (const i of [0, 1]) {
        const s = sm((t - 0.22 - i * 0.04) / 0.42), ready = new Vector3(sd(i) * 0.28, 0.72, 0.24);
        this.edgeHand(p, i, sd(i) * 0.2, to, 0); p.hand[i].copy(ready.lerp(p.hand[i], s)); p.aim[i] = s;
        const kick = sm((t - 0.36 - i * 0.12) / 0.3);
        this.brace(p, i, m, env, fwd, sd(i) * 0.12, HANG_FOOT[i]);
        p.foot[i].lerp(new Vector3(sd(i) * 0.11, 0, 0.02 + (1 - i) * 0.05), 1 - kick);
        const pt = mix(-sm((t - 0.2) / 0.15) * 0.8, 0.85, kick);
        if (i) p.footPitch.y = pt; else p.footPitch.x = pt;
      }
      return;
    }
    const from = m.fromLedge ? local(m.fromLedge) : null, pull = Math.sin(Math.PI * cl(t / 0.7));
    p.hip.set(0, 0.95 - pull * 0.05, 0.06); p.hipTurn.x = pull * 0.2; p.chestTurn.x = 0.1 + pull * 0.2; p.headTurn.x = -0.4;
    for (const i of [0, 1]) {
      const s = sm((t - 0.36 - i * 0.12) / 0.4);
      this.edgeHand(p, i, sd(i) * 0.2, from ? new Vector3().lerpVectors(from, to, s) : to, 0, Math.sin(Math.PI * s));
      const st = hold(m.at.y, 0.7, i * 0.5, 0, (v) => v);
      this.brace(p, i, m, env, fwd, sd(i) * 0.13, Math.max(0, HANG_FOOT[i] + (st.at - m.at.y) * 0.5), st.swing);
    }
  }

  private vault(p: Pose, m: Motion, local: (v: Vector3) => Vector3) {
    const e = local(m.ledge!), t = m.t, over = Math.sin(Math.PI * cl(t));
    p.hip.set(0.1 * over, 0.9 - over * 0.08, 0.02);
    p.hipTurn.set(0.25, 0.25 * over, 0.34 * over); p.chestTurn.set(0.32 + 0.3 * over, 0.1 * over, 0.2 * over); p.headTurn.x = 0.15;
    // One hand plants on top and stays there while the legs pass beside it.
    const plant = sm(t / 0.22) * (1 - sm((t - 0.72) / 0.2));
    p.hand[0].set(-0.32, 1.02, -0.12).lerp(new Vector3(-0.26, e.y + 0.03, cl(e.z - 0.12, -0.6, 0.5)), plant);
    p.aim[0] = plant; p.aimDir[0].set(-0.3, 0, -1); p.aimPalm[0].set(0, -1, 0);
    p.elbow[0].set(-1, 0.1, 0.5);
    p.hand[1].set(0.36, 1.0, -0.12);
    p.curl[0] = 0.28 - plant * 0.2;
    const kick = sm(t / 0.45), land = sm((t - 0.55) / 0.45);
    p.foot[0].set(-0.08, 0.08, 0.34).lerp(new Vector3(0.12, 0.46, -0.16), kick).lerp(new Vector3(-0.1, 0.06, 0.12), land);
    p.foot[1].set(0.12, 0.12, 0.1).lerp(new Vector3(0.34, 0.5, -0.38), kick).lerp(new Vector3(0.1, 0.02, -0.34), land);
    p.footPitch.set(-0.5 + land * 0.2, -0.1, 0);
  }
}

/** Move one pose towards another. */
function each(p: Pose, to: Pose, k: number) {
  if (k <= 0) return;
  for (const key of Object.keys(p) as (keyof Pose)[]) {
    const a = p[key], b = to[key];
    if (a instanceof Vector3) a.lerp(b as Vector3, k);
    else a.forEach((v, i) => { if (v instanceof Vector3) v.lerp((b as Vector3[])[i], k); else (a as number[])[i] = mix(v as number, (b as number[])[i], k); });
  }
}
