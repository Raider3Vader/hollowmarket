import { Vector3 } from 'three';
import type { Surroundings } from './cape';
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
    if (m.state === 'ground' || m.state === 'script') for (const a of [-0.1, 0.25, 0.6]) {
      const h = env.roof(m.at.clone().addScaledVector(fwd, a).setY(eye), 1.2);
      if (h !== null) need = Math.max(need, (m.sneaking ? 1.53 : 1.89) - (h - m.at.y));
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
    const v = Math.hypot(m.vel.x, m.vel.z), go = sm(v / 0.9), run = sm((v - 3.1) / 2.5), low = m.sneaking ? 1 : 0;
    const ux = v > 0.05 ? m.vel.dot(right) / v : 0, uz = v > 0.05 ? m.vel.dot(fwd) / v : 1;
    const cycle = 0.55 + 0.475 * v, duty = Math.min(0.62, 0.74 / cycle);
    this.phase = frac(this.phase + (v * dt) / cycle);
    const breath = Math.sin(this.time * 1.7), reach: number[] = [];

    for (const i of [0, 1]) {
      const f = frac(this.phase + i * 0.5);
      let z: number, y = 0, pitch: number;
      if (f < duty) {
        z = (duty / 2 - f) * cycle;
        const s = f / duty;
        pitch = s < 0.18 ? mix(0.3 - run * 0.2, 0, s / 0.18) : -sm((s - 0.55) / 0.45) * 0.62;
      } else {
        const s = (f - duty) / (1 - duty);
        z = mix(-duty / 2, duty / 2, sm(s)) * cycle;
        y = Math.sin(Math.PI * s ** 0.75) * (0.085 + run * 0.27 + low * 0.03);
        pitch = mix(-0.62 - run * 0.5, 0.3 - run * 0.2, sm(s * 1.15));
      }
      reach[i] = Math.cos(TAU * (f - duty * 0.05));
      const stand = new Vector3(sd(i) * (0.1 + low * 0.05), 0, i ? -0.05 - low * 0.14 : 0.06 + low * 0.14);
      const step = new Vector3(sd(i) * (0.085 - run * 0.025 + low * 0.03) + ux * z, y, -uz * z);
      p.foot[i].lerpVectors(stand, step, go);
      const pt = pitch * go * Math.sign(uz || 1);
      if (i) p.footPitch.y = pt; else p.footPitch.x = pt;
      p.knee[i].set(sd(i) * mix(0.22, 0.08, go), 0, -1);
    }
    const bob = -Math.cos(2 * TAU * (this.phase - duty / 2)) * (0.018 + run * 0.028) * go;
    p.hip.set(-Math.sin(TAU * this.phase) * 0.016 * go * (1 - run), mix(0.915, 0.872 - run * 0.03, go) - low * 0.25 + bob + breath * 0.003 * (1 - go) - this.squat, low * 0.06);
    const accel = cl(this.push.dot(fwd) * 0.016, -0.22, 0.24), tip = cl(-this.turning * v * 0.011, -0.24, 0.24);
    const lean = 0.03 + go * 0.05 + run * 0.17 + low * 0.5 + accel + this.squat * 1.3;
    const twist = (reach[0] - reach[1]) * 0.5 * go;
    p.hipTurn.set(lean * 0.45, -twist * (0.13 + run * 0.1) * uz, tip * 0.7);
    p.chestTurn.set(lean + breath * 0.008, twist * (0.15 + run * 0.16) * uz, tip);
    p.headTurn.set(lean * 0.22, 0, tip * 0.3);

    for (const i of [0, 1]) {
      const s = sd(i), swing = reach[1 - i] * uz * go, f = (swing + 1) / 2;
      // Arms swing against the legs: loose when walking, bent hard when running.
      const loose = new Vector3(s * 0.24, 0.855, -swing * 0.2 - 0.03), hard = new Vector3(s * mix(0.27, 0.13, f), mix(0.98, 1.24, f), mix(0.2, -0.36, f));
      const jog = sm((v - 1.5) / 2.2);
      p.hand[i].copy(loose).lerp(hard, jog * (0.62 + run * 0.38));
      if (low) p.hand[i].lerp(new Vector3(s * 0.2, 0.9 - swing * 0.03, -0.3 - swing * 0.1), 0.85);
      p.hand[i].y += p.hip.y - 0.9 + breath * 0.004;
      p.hand[i].z -= lean * 0.38;
      p.elbow[i].set(s * 0.35, -0.25, 1);
    }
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
      const d = g === null ? 0 : cl(g - m.at.y, -0.42, 0.42);
      p.foot[i].y += d;
      drop = Math.min(drop, d);
    }
    p.hip.y += drop * 0.85;
    for (const i of [0, 1]) p.hand[i].y += drop * 0.85;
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
    p.aimDir[i].set(0, 0.25, -1);
    p.aimPalm[i].set(0, -1, -0.25);
    p.elbow[i].set(sd(i) * 0.55, -1, 0.35);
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
    for (const i of [0, 1]) {
      // Hands take turns moving along the lip.
      const h = hold(along, 0.46, i * 0.5, sd(i) * 0.19, (v) => v);
      this.grip(p, i, new Vector3(h.at - along, e.y + 0.012 + h.swing * 0.06, e.z + 0.02 + h.swing * 0.05));
      const f = hold(along, 0.46, i * 0.5 + 0.25, sd(i) * 0.13, (v) => v);
      this.brace(p, i, m, env, fwd, f.at - along, HANG_FOOT[i] + f.swing * 0.06, f.swing);
    }
    // The body hangs long and close to the wall and swings a little with each reach.
    const sway = this.shimmy += (cl(m.at.dot(right) - this.lastAlong, -0.03, 0.03) * 4 - this.shimmy) * 0.12;
    this.lastAlong = along;
    p.hip.set(Math.sin(this.time * 1.3) * 0.008 - sway * 0.5, 0.94 + breath * 0.006, -0.015);
    p.hipTurn.set(-0.12, 0, sway); p.chestTurn.set(0.04 + breath * 0.012, 0, sway * 0.4); p.headTurn.x = -0.3;
  }

  private climb(p: Pose, m: Motion) {
    const y = m.at.y, stride = 0.64, snap = m.rung ? (v: number) => Math.round((v - 0.3) / m.rung) * m.rung + 0.3 : (v: number) => v;
    for (const i of [0, 1]) {
      const h = hold(y, stride, i * 0.5, 1.6, snap), f = hold(y, stride, i * 0.5 + 0.5, 0.4, snap);
      this.grip(p, i, new Vector3(sd(i) * (m.rung ? 0.15 : 0.2), h.at - y, -0.29 + h.swing * 0.12));
      p.aimPalm[i].set(0, -0.3, -1); p.aimDir[i].set(0, 1, -0.45);
      p.foot[i].set(sd(i) * (m.rung ? 0.12 : 0.15), Math.max(0, f.at - y) + 0.01, -0.19 + f.swing * 0.12);
      if (i) p.footPitch.y = 0.12; else p.footPitch.x = 0.12;
      p.knee[i].set(sd(i) * 0.55, 0.1, -1);
    }
    // Weight shifts from side to side with each pull.
    const c = Math.cos(TAU * (y / stride - 0.33));
    p.hip.set(c * 0.035, 0.945, 0.05);
    p.hipTurn.set(0.02, 0, c * 0.09); p.chestTurn.set(0.1, c * 0.1, -c * 0.07); p.headTurn.x = -0.25;
  }

  /** Over an edge, up or down: pull, press, one knee up, then stand. */
  private mantle(p: Pose, m: Motion, env: Surroundings, local: (v: Vector3) => Vector3, fwd: Vector3) {
    const e = local(m.ledge ?? m.at.clone().addScaledVector(fwd, 0.35)), h = e.y;
    const crouch = m.fromGround && m.clip === 'mantle' ? Math.sin(Math.PI * cl(m.t / 0.24)) * 0.16 : 0;
    // `over` runs from arms straight (0) to standing on top (1).
    const over = cl(1 - h / 1.9), done = sm((m.t - 0.78) / 0.3);
    // The chest goes over the edge first and low, the hips follow close to the wall.
    const bent = sm((1.5 - h) / 0.45) * (1 - sm((0.55 - h) / 0.6) * 0.75) * (1 - done), close = sm((1.75 - h) / 0.4) * sm((h - 0.25) / 0.4);
    const pull = sm((1.95 - h) / 0.3) * sm((h - 1.1) / 0.4);
    p.hip.set(pull * 0.02, 0.94 - bent * 0.06 - sm((0.5 - h) / 0.5) * 0.2 * (1 - done) - crouch, -0.015 - close * 0.07 + bent * 0.05);
    p.hipTurn.set(-0.12 * (1 - over) + bent * 0.5 + crouch, bent * 0.12, -bent * 0.1);
    p.chestTurn.set(0.06 + bent * 1.12 + crouch * 1.5, bent * 0.1, pull * 0.05);
    p.headTurn.x = -0.3 + over * 0.4 + bent * 0.25;
    const letGo = sm((0.34 - h) / 0.3);
    for (const i of [0, 1]) {
      this.grip(p, i, new Vector3(sd(i) * 0.2, h + 0.012, e.z + 0.015), 1 - letGo);
      // Pressing down: elbows go back and up.
      if (h < 1.2) p.elbow[i].set(sd(i) * 0.6, mix(-1, 0.5, sm((1.2 - h) / 0.4)), 0.9);
      p.hand[i].lerp(new Vector3(sd(i) * 0.27, 0.72, -0.2), letGo);
      const step = hold(h * -1, 0.55, i * 0.5, 0, (v) => v);
      this.brace(p, i, m, env, fwd, sd(i) * 0.12, HANG_FOOT[i] + 0.06 * over + (step.at + h) * 0.45, step.swing);
    }
    const lead = sm((0.98 - h) / 0.34), top = new Vector3(0.12, h + Math.sin(Math.PI * lead) * 0.08, e.z - 0.2);
    p.foot[1].lerp(top, lead);
    p.footPitch.y = mix(p.footPitch.y, 0, lead);
    p.knee[1].set(0.35, 0.3, -1);
    const trail = sm((0.16 - h) / 0.16);
    p.foot[0].lerp(new Vector3(-0.11, Math.max(0, h) + Math.sin(Math.PI * trail) * 0.12, Math.min(0.12, e.z + 0.02)), trail);
    p.footPitch.x = mix(p.footPitch.x, -0.35 * (1 - done), trail);
    if (crouch > 0.01) for (const i of [0, 1]) if (h > 1) { p.foot[i].set(sd(i) * 0.12, 0, i ? -0.03 : 0.06); if (i) p.footPitch.y = 0; else p.footPitch.x = 0; }
  }

  /** Crouch, spring and catch; or push off one lip to reach the next. */
  private leap(p: Pose, m: Motion, env: Surroundings, local: (v: Vector3) => Vector3, fwd: Vector3) {
    const to = m.ledge ? local(m.ledge) : new Vector3(0, 1.75, -0.32), t = m.t;
    if (m.fromGround) {
      const dip = Math.sin(Math.PI * cl(t / 0.36));
      p.hip.set(0, 0.92 - dip * 0.24, 0.02); p.hipTurn.x = dip * 0.35; p.chestTurn.x = 0.08 + dip * 0.55; p.headTurn.x = -0.3;
      for (const i of [0, 1]) {
        const s = sm((t - 0.22 - i * 0.04) / 0.42), ready = new Vector3(sd(i) * 0.28, 0.72, 0.24);
        this.grip(p, i, ready.lerp(new Vector3(sd(i) * 0.19, to.y + 0.012, to.z + 0.02), s), s);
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
      const s = sm((t - 0.36 - i * 0.12) / 0.4), hand = new Vector3(sd(i) * 0.19, to.y + 0.012, to.z + 0.02);
      if (from) hand.lerpVectors(new Vector3(sd(i) * 0.19, from.y + 0.012, from.z + 0.02), hand, s).add(new Vector3(0, 0, Math.sin(Math.PI * s) * 0.1));
      this.grip(p, i, hand);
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
    p.hand[1].set(0.42, 1.14, -0.05);
    const kick = sm(t / 0.45), land = sm((t - 0.55) / 0.45);
    p.foot[0].set(-0.08, 0.08, 0.34).lerp(new Vector3(0.12, 0.46, -0.16), kick).lerp(new Vector3(-0.1, 0.06, 0.12), land);
    p.foot[1].set(0.12, 0.12, 0.1).lerp(new Vector3(0.34, 0.5, -0.38), kick).lerp(new Vector3(0.1, 0.02, -0.34), land);
    p.footPitch.set(-0.5 + land * 0.2, -0.1, 0);
  }
}
