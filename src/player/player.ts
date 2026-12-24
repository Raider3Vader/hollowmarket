import { Vector3 } from 'three';
import type { Physics } from '../core/physics';
import { MOVE as M } from '../data/movement';
import type { Climb } from '../maps/compile';
import { findDrop, findLedges, type Ledge } from './ledges';

/** What the player wants this tick, with no mention of keys. */
export interface Command {
  /** -1..1, sideways and forward relative to the camera. */
  x: number;
  y: number;
  yaw: number;
  run: boolean;
  aim: boolean;
  /** Looking through the character's eyes: face the view, at normal speeds. */
  first: boolean;
  sneak: boolean;
  jump: boolean;
  act: boolean;
}

export const idle = (yaw = 0): Command => ({ x: 0, y: 0, yaw, run: false, aim: false, first: false, sneak: false, jump: false, act: false });

export type State = 'ground' | 'air' | 'script' | 'hang' | 'climb';
export type Clip = 'mantle' | 'vault' | 'leap' | 'lower';

interface Script {
  clip: Clip;
  path: Vector3[];
  time: number;
  dur: number;
  faceTo: number;
  fromGround: boolean;
  fromLedge: Vector3 | null;
  end: 'ground' | 'hang' | 'climb';
  ledge: Ledge | null;
  climb: Climb | null;
  exit: Vector3;
  sneak: boolean;
}

export const forwardOf = (yaw: number) => new Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
export const yawOf = (d: Vector3) => Math.atan2(-d.x, -d.z);
export const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

export class Player {
  readonly pos = new Vector3();
  readonly prev = new Vector3();
  readonly vel = new Vector3();
  heading = 0;
  prevHeading = 0;
  state: State = 'air';
  sneaking = false;
  aiming = false;
  height = M.standHeight;
  /** Set while hanging, or while a scripted move uses a lip. */
  ledge: Ledge | null = null;
  climb: Climb | null = null;
  script: Script | null = null;
  /** Time left recovering from a hard landing, and whether it is a roll. */
  recover = 0;
  rolling = false;
  prompt = '';

  private body;
  private air = 0;
  private buffer = 0;
  private noCatch = 0;
  private hold = 0;
  /** Crouched only because there was no headroom, not by choice. */
  private ducked = false;
  private wasForward = false;
  private promptWait = 0;
  private spawnAt = new Vector3();
  private spawnYaw = 0;

  constructor(private phys: Physics, private climbs: Climb[]) {
    this.body = phys.createBody(M.standHeight, M.radius);
  }

  spawn(at: Vector3, yaw: number) {
    this.spawnAt.copy(at);
    this.spawnYaw = yaw;
    this.pos.copy(at).setY(at.y + 0.05);
    this.prev.copy(this.pos);
    this.vel.set(0, 0, 0);
    this.heading = this.prevHeading = yaw;
    this.state = 'air';
    this.script = this.ledge = this.climb = null;
    this.recover = 0;
    this.sneaking = false;
    this.setHeight(M.standHeight);
  }

  respawn() { this.spawn(this.spawnAt.clone(), this.spawnYaw); }

  tick(dt: number, cmd: Command) {
    this.prev.copy(this.pos);
    this.prevHeading = this.heading;
    this.noCatch = Math.max(0, this.noCatch - dt);
    this.buffer = cmd.jump ? M.jumpBuffer : Math.max(0, this.buffer - dt);
    this.aiming = cmd.aim;

    const wish = forwardOf(cmd.yaw).multiplyScalar(cmd.y)
      .add(new Vector3(Math.cos(cmd.yaw), 0, -Math.sin(cmd.yaw)).multiplyScalar(cmd.x));
    if (wish.lengthSq() > 1) wish.normalize();

    switch (this.state) {
      case 'ground': this.onGround(dt, cmd, wish); break;
      case 'air': this.inAir(dt, cmd, wish); break;
      case 'script': this.inScript(dt); break;
      case 'hang': this.onHang(dt, cmd, wish); break;
      case 'climb': this.onClimb(dt, cmd, wish); break;
    }
    this.wasForward = cmd.y > 0.3;
    if (this.pos.y < -5) this.respawn();

    this.promptWait -= dt;
    if (this.promptWait <= 0) {
      this.promptWait = 0.08;
      this.prompt = this.describe(cmd, wish);
    }
  }

  // ---- On foot -----------------------------------------------------------

  private onGround(dt: number, cmd: Command, wish: Vector3) {
    if (cmd.sneak) { this.setSneak(!this.sneaking); this.ducked = false; }
    if (this.ducked && this.setSneak(false)) this.ducked = false;
    if (this.sneaking && cmd.run && !cmd.aim && wish.lengthSq() > 0.1) this.setSneak(false);
    this.recover = Math.max(0, this.recover - dt);
    if (this.recover === 0) this.rolling = false;

    if (this.recover < 0.15) {
      const dir = this.intent(cmd, wish);
      if (cmd.act && this.tryAct(dir)) return;
      if (this.buffer > 0) {
        this.buffer = 0;
        if (wish.lengthSq() > 0.1 && this.tryUp(dir, true)) return;
        if (!this.sneaking || this.setSneak(false)) {
          this.vel.y = M.jumpSpeed;
          this.state = 'air';
          this.air = M.coyote;
          this.inAir(dt, cmd, wish);
          return;
        }
      }
    }

    const top = cmd.aim ? Math.min(M.aimSpeed, this.sneaking ? M.sneakSpeed : 9)
      : this.sneaking ? M.sneakSpeed : cmd.run ? M.runSpeed : M.walkSpeed;
    const slow = this.recover > 0 ? (this.rolling ? 0.8 : 0.15) : 1;
    this.steer(wish.clone().multiplyScalar(top * slow), wish.lengthSq() > 0.01 ? M.accel : M.brake, dt);
    this.face(cmd, wish, dt);
    if (this.sneaking && !this.ducked) this.guardEdge(dt);

    this.vel.y = 0;
    // Sliding along an uphill slope costs speed, so ask for a little more to make up for it.
    // No downward push here: it cancels uphill movement. The body snaps to the ground anyway.
    const g = this.phys.ray(this.pos.clone().setY(this.pos.y + 0.6), new Vector3(0, -1, 0), 1.2);
    const uphill = !!g && g.normal.y > 0.65 && g.normal.x * this.vel.x + g.normal.z * this.vel.z < -0.01;
    const k = uphill ? dt * Math.max(1, 0.92 / g.normal.y ** 2) : dt;
    const r = this.slide(new Vector3(this.vel.x * k, 0, this.vel.z * k), dt);
    if (!r.grounded) {
      this.state = 'air';
      this.air = 0;
    }
  }

  private inAir(dt: number, cmd: Command, wish: Vector3) {
    this.air += dt;
    if (this.buffer > 0 && this.air < M.coyote && this.vel.y <= 0) {
      this.buffer = 0;
      this.vel.y = M.jumpSpeed;
      this.air = M.coyote;
    }
    this.vel.y = Math.max(-M.maxFall, this.vel.y - M.gravity * dt);
    if (wish.lengthSq() > 0.01) this.steer(wish.clone().multiplyScalar(Math.max(M.walkSpeed, Math.hypot(this.vel.x, this.vel.z))), M.airAccel, dt);
    this.face(cmd, wish, dt * 0.5);

    const fall = -this.vel.y;
    const r = this.slide(this.vel.clone().multiplyScalar(dt), dt);
    if (this.vel.y > 0 && r.delta.y < this.vel.y * dt * 0.4) this.vel.y = 0;
    if (r.grounded && this.vel.y <= 0) {
      this.state = 'ground';
      this.vel.y = 0;
      const moving = Math.hypot(this.vel.x, this.vel.z) > 2.5;
      if (fall > M.heavyImpact) { this.recover = 0.75; this.rolling = false; }
      else if (fall > M.rollImpact) { this.recover = moving ? 0.45 : 0.3; this.rolling = moving; }
      return;
    }
    // Reaching for a ledge happens by itself when heading at one, or on E.
    if (this.noCatch === 0 && this.vel.y < 3 && (wish.lengthSq() > 0.1 || cmd.act)) this.tryCatch(this.intent(cmd, wish));
  }

  /** The way the player means to go: input first, otherwise where they face. */
  private intent(cmd: Command, wish: Vector3) {
    return wish.lengthSq() > 0.1 ? wish.clone().normalize() : forwardOf(cmd.aim || cmd.first ? cmd.yaw : this.heading);
  }

  private steer(target: Vector3, rate: number, dt: number) {
    const dx = target.x - this.vel.x, dz = target.z - this.vel.z, d = Math.hypot(dx, dz), step = rate * dt;
    const k = d <= step ? 1 : step / d;
    this.vel.x += dx * k;
    this.vel.z += dz * k;
  }

  private face(cmd: Command, wish: Vector3, dt: number) {
    if (cmd.aim || cmd.first) this.turnTo(cmd.yaw, dt, 22);
    else if (wish.lengthSq() > 0.01) this.turnTo(yawOf(wish), dt, M.turnRate);
  }

  private turnTo(yaw: number, dt: number, rate: number) {
    this.heading = wrap(this.heading + wrap(yaw - this.heading) * (1 - Math.exp(-rate * dt)));
  }

  private slide(delta: Vector3, dt: number) {
    const r = this.body.move(this.pos, this.height, delta);
    const old = this.pos.clone();
    this.pos.add(r.delta);
    // The physics engine can also press a body slightly into a wall. If so, give up
    // one direction of the move rather than let it build up.
    if (!this.fits(this.pos) && this.fits(old)) {
      const n = this.pos.clone();
      this.pos.copy([new Vector3(old.x, n.y, n.z), new Vector3(n.x, n.y, old.z), new Vector3(old.x, n.y, old.z)].find((p) => this.fits(p)) ?? old);
      r.delta.subVectors(this.pos, old);
    }
    // The physics engine can let feet sink a few centimetres; lift them back out.
    if (delta.y <= 0) {
      const from = this.pos.clone().setY(this.pos.y + M.radius + 0.3);
      const drop = this.phys.ballTravel(from, new Vector3(0, -1, 0), 0.3, M.radius - 0.01);
      if (drop > 0 && drop < 0.3) this.pos.y += 0.31 - drop;
    }
    const want = Math.hypot(delta.x, delta.z), got = Math.hypot(r.delta.x, r.delta.z);
    if (want > 1e-4 && got < want * 0.6) {
      this.vel.x = r.delta.x / dt;
      this.vel.z = r.delta.z / dt;
    }
    return r;
  }

  private fits(p: Vector3) {
    return this.phys.capsuleFree(p.clone().setY(p.y + 0.04), this.height - 0.08, M.radius - 0.03);
  }

  /** Sneaking never walks off a real drop, but small steps down are fine. */
  private guardEdge(dt: number) {
    const safe = (vx: number, vz: number) => {
      const len = Math.hypot(vx, vz);
      if (len < 0.01) return true;
      const k = dt + 0.12 / len;
      const p = new Vector3(this.pos.x + vx * k, this.pos.y + 0.4, this.pos.z + vz * k);
      return !!this.phys.ray(p, new Vector3(0, -1, 0), 1.75);
    };
    if (safe(this.vel.x, this.vel.z)) return;
    if (safe(this.vel.x, 0)) this.vel.z = 0;
    else if (safe(0, this.vel.z)) this.vel.x = 0;
    else this.vel.x = this.vel.z = 0;
  }

  private setSneak(on: boolean): boolean {
    if (on === this.sneaking) return true;
    if (!on && !this.phys.capsuleFree(this.pos.clone().setY(this.pos.y + 0.04), M.standHeight, M.radius - 0.02)) return false;
    this.sneaking = on;
    this.setHeight(on ? M.sneakHeight : M.standHeight);
    return true;
  }

  private setHeight(h: number) {
    this.height = h;
    this.body.setHeight(h);
  }

  // ---- Choosing a parkour move ------------------------------------------

  private tryAct(dir: Vector3): boolean {
    const c = this.nearClimb(this.pos, dir, 1.05);
    if (c && this.startClimb(c)) return true;
    if (this.tryUp(dir, false)) return true;
    return this.tryLower(dir);
  }

  /** Vault, climb on top, or jump up to hang: whatever the wall ahead allows. */
  private tryUp(dir: Vector3, jumping: boolean): boolean {
    const speed = Math.hypot(this.vel.x, this.vel.z);
    const max = speed > M.walkSpeed + 0.4 ? M.runReach : M.standReach;
    for (const l of findLedges(this.phys, this.pos, dir, 0.42, max, 0.95 + speed * 0.06)) {
      const h = l.edge.y - this.pos.y;
      if (h <= M.vaultMax && speed > 1 && this.tryVault(l)) return true;
      if (l.stand && h <= M.mantleMax && this.startMantle(l)) return true;
      if (l.level && h > M.hangDrop && this.startHang(l, 'leap')) return true;
      // Jumping at a low thing that cannot be climbed is just a jump.
      if (jumping && h <= M.vaultMax) return false;
    }
    return false;
  }

  private tryVault(l: Ledge): boolean {
    const dir = l.normal.clone().negate();
    const h = l.edge.y - this.pos.y + 0.12;
    const from = this.pos.clone().setY(this.pos.y + 0.05);
    const near = l.edge.clone().addScaledVector(l.normal, M.radius + 0.08).setY(from.y);
    const up = near.clone().setY(this.pos.y + h);
    // The shortest crossing that comes down clear on the far side.
    for (let d = 0.35; d <= M.vaultDepth; d += 0.15) {
      const over = l.edge.clone().addScaledVector(dir, d + M.radius + 0.08).setY(this.pos.y + h);
      const down = over.clone().setY(this.pos.y + 0.06);
      if (!this.phys.sweepFree(over, down, M.sneakHeight, M.radius - 0.03)) continue;
      if (!this.phys.capsuleFree(over, M.standHeight, M.radius)) continue;
      if (!this.clear([from, near, up, over])) return false;
      const speed = Math.max(3.2, Math.min(M.runSpeed, Math.hypot(this.vel.x, this.vel.z)));
      this.begin({
        clip: 'vault', path: [from, up, over], dur: 0.26 + (d + 0.9) / (speed * 1.5), faceTo: yawOf(dir),
        end: 'ground', ledge: l, climb: null, exit: dir.multiplyScalar(speed), sneak: false,
      });
      return true;
    }
    return false;
  }

  private startMantle(l: Ledge, clip: Clip = 'mantle'): boolean {
    if (!l.stand) return false;
    const h = Math.max(0, l.edge.y - this.pos.y);
    const from = this.pos.clone();
    const near = l.edge.clone().addScaledVector(l.normal, M.hangGap).setY(Math.min(from.y + 0.05, l.edge.y));
    const topY = Math.max(l.edge.y + 0.1, l.stand.at.y);
    const up = near.clone().setY(topY);
    const over = l.stand.at.clone().setY(topY);
    if (!this.clear([from.clone().setY(from.y + 0.05), near, up, over])) return false;
    this.begin({
      clip, path: [from, near, up, l.stand.at.clone()], dur: 0.46 + h * 0.42, faceTo: yawOf(l.normal.clone().negate()),
      end: 'ground', ledge: l, climb: null, exit: l.normal.clone().multiplyScalar(-1.4), sneak: l.stand.sneak,
    });
    return true;
  }

  private startHang(l: Ledge, clip: Clip): boolean {
    const at = this.hangPos(l);
    if (!this.phys.capsuleFree(at, M.standHeight, M.radius)) return false;
    const from = this.pos.clone();
    const path = [from];
    if (clip === 'lower') {
      const out = at.clone().setY(Math.max(from.y, l.edge.y) + 0.1);
      if (!this.clear([from.clone().setY(out.y), out, at])) return false;
      path.push(out, at);
    } else {
      const near = at.clone().setY(from.y + 0.05);
      if (!this.clear([from.clone().setY(from.y + 0.05), near, at])) return false;
      path.push(at);
    }
    this.begin({
      clip, path, dur: (clip === 'lower' ? 0.55 : this.state === 'ground' ? 0.42 : 0.3) + from.distanceTo(at) * 0.14, faceTo: yawOf(l.normal.clone().negate()),
      end: 'hang', ledge: l, climb: null, exit: new Vector3(), sneak: false,
    });
    return true;
  }

  private tryLower(dir: Vector3): boolean {
    const c = this.climbs.find((k) => this.nearTop(k, dir));
    if (c) {
      const at = this.climbPos(c, this.alongOf(c, this.pos), c.top - 1.75);
      const out = at.clone().setY(this.pos.y + 0.12);
      if (this.clear([this.pos.clone().setY(out.y), out, at])) {
        this.begin({ clip: 'lower', path: [this.pos.clone(), out, at], dur: 0.8, faceTo: yawOf(c.normal.clone().negate()), end: 'climb', ledge: null, climb: c, exit: new Vector3(), sneak: false });
        return true;
      }
    }
    const l = findDrop(this.phys, this.pos, dir);
    return !!l && this.startHang(l, 'lower');
  }

  private tryCatch(dir: Vector3) {
    const c = this.nearClimb(this.pos, dir, 0.7);
    if (c && this.startClimb(c)) return;
    const speed = Math.hypot(this.vel.x, this.vel.z);
    const ledges = findLedges(this.phys, this.pos, dir, 0.45, M.hangDrop + 0.3, 0.6 + speed * 0.05);
    for (const l of ledges.reverse()) {
      const h = l.edge.y - this.pos.y;
      if (h > 1.45 && l.level && this.startHang(l, 'leap')) return;
      if (h <= 1.6 && this.startMantle(l)) return;
    }
  }

  private clear(points: Vector3[]) {
    for (let i = 1; i < points.length; i++)
      if (!this.phys.sweepFree(points[i - 1], points[i], M.sneakHeight, M.radius - 0.05)) return false;
    return true;
  }

  // ---- Scripted moves ----------------------------------------------------

  private begin(s: Omit<Script, 'time' | 'fromGround' | 'fromLedge'>) {
    this.script = { ...s, time: 0, fromGround: this.state === 'ground', fromLedge: this.state === 'hang' ? this.ledge!.edge.clone() : null };
    this.state = 'script';
    this.ledge = s.ledge;
    this.climb = s.climb;
    this.vel.set(0, 0, 0);
    this.buffer = 0;
    this.recover = 0;
    this.sneaking = false;
    this.setHeight(M.standHeight);
  }

  private inScript(dt: number) {
    const s = this.script!;
    s.time += dt;
    const t = Math.min(1, s.time / s.dur);
    along(s.path, pace(s, t), this.pos);
    this.turnTo(s.faceTo, dt, 14);
    if (t < 1) return;
    this.script = null;
    this.hold = 0;
    if (s.end === 'hang') { this.state = 'hang'; return; }
    this.ledge = null;
    if (s.end === 'climb') { this.state = 'climb'; return; }
    if (s.sneak) { this.sneaking = this.ducked = true; this.setHeight(M.sneakHeight); }
    this.vel.copy(s.exit);
    this.state = 'air';
    this.air = 0;
  }

  // ---- Hanging -----------------------------------------------------------

  private hangPos(l: Ledge) {
    return l.edge.clone().addScaledVector(l.normal, M.hangGap).setY(l.edge.y - M.hangDrop);
  }

  private onHang(dt: number, cmd: Command, wish: Vector3) {
    const l = this.ledge!;
    this.hold += dt;
    this.turnTo(yawOf(l.normal.clone().negate()), dt, 14);
    const away = this.wantsAway(cmd, wish, l.normal);

    if (cmd.sneak || (cmd.y < -0.3 && this.hold > 0.25 && !cmd.jump && away < 0.3)) return this.letGo();
    if (cmd.jump) {
      if (away > 0.3) return this.leapFrom(cmd, wish, l.normal);
      if (this.upFromHang()) return;
    }
    // W must be let go and pressed again, or held a moment, so a catch is not an instant climb.
    const push = cmd.y > 0.3 && (!this.wasForward || this.hold > 0.3) && away < 0.3;
    if ((cmd.act || push) && this.upFromHang()) return;

    const side = new Vector3(l.normal.z, 0, -l.normal.x);
    const want = Math.abs(cmd.x) > 0.3 ? Math.sign(wish.dot(side)) : 0;
    if (want) this.shimmy(want * M.shimmySpeed * dt, side);
  }

  /** How strongly the player is asking to leave the wall. */
  private wantsAway(cmd: Command, wish: Vector3, normal: Vector3) {
    return wish.lengthSq() > 0.1 ? wish.dot(normal) : forwardOf(cmd.yaw).dot(normal);
  }

  private upFromHang(): boolean {
    const l = this.ledge!;
    l.stand ??= null;
    const [fresh] = findLedges(this.phys, this.pos, l.normal.clone().negate(), M.hangDrop - 0.1, M.hangDrop + 0.1, 0.7);
    if (fresh?.stand && this.startMantle(fresh)) return true;
    for (const n of findLedges(this.phys, this.pos, l.normal.clone().negate(), M.hangDrop + 0.3, M.hangDrop + M.hopReach, 0.95)) {
      if (n.level && this.startHang(n, 'leap')) return true;
    }
    this.ledge = l;
    return false;
  }

  private shimmy(d: number, side: Vector3) {
    const l = this.ledge!;
    // Look a hand's width further along, so both hands stay on.
    const probe = this.pos.clone().addScaledVector(side, d + Math.sign(d) * 0.3);
    const into = l.normal.clone().negate();
    const [ahead] = findLedges(this.phys, probe, into, M.hangDrop - 0.12, M.hangDrop + 0.12, 0.7);
    if (!ahead || Math.abs(ahead.edge.y - l.edge.y) > 0.03 || ahead.normal.dot(l.normal) < 0.98) return;
    const next = this.pos.clone().addScaledVector(side, d);
    if (!this.phys.capsuleFree(next, M.standHeight, M.radius)) return;
    this.pos.copy(next);
    l.edge.addScaledVector(side, d);
  }

  private letGo() {
    this.ledge = this.climb = null;
    this.state = 'air';
    this.air = M.coyote;
    this.noCatch = 0.4;
    this.vel.set(0, 0, 0);
  }

  /** Kick off the wall, towards where the player is looking or steering. */
  private leapFrom(cmd: Command, wish: Vector3, normal: Vector3) {
    const dir = wish.lengthSq() > 0.1 ? wish.clone().normalize() : forwardOf(cmd.yaw);
    if (dir.dot(normal) < 0.35) dir.addScaledVector(normal, 0.6).normalize();
    this.letGo();
    this.noCatch = 0.12;
    this.buffer = 0;
    this.vel.copy(dir).multiplyScalar(M.leapAway).setY(M.leapUp);
    this.heading = yawOf(dir);
  }

  // ---- Ladders and vines -------------------------------------------------

  private alongOf(c: Climb, p: Vector3) {
    const room = Math.max(0, c.halfWidth - 0.3);
    return Math.max(-room, Math.min(room, p.clone().sub(c.origin).dot(c.along)));
  }

  private climbPos(c: Climb, along: number, y: number) {
    return c.origin.clone().addScaledVector(c.along, along).addScaledVector(c.normal, M.hangGap).setY(y);
  }

  private nearClimb(p: Vector3, dir: Vector3, reach: number): Climb | null {
    for (const c of this.climbs) {
      const rel = p.clone().sub(c.origin), out = rel.dot(c.normal);
      if (out < 0.1 || out > reach || Math.abs(rel.dot(c.along)) > c.halfWidth + 0.35) continue;
      if (p.y > c.top - 1.2 || dir.dot(c.normal) > -0.35) continue;
      return c;
    }
    return null;
  }

  private nearTop(c: Climb, dir: Vector3) {
    const rel = this.pos.clone().sub(c.origin), out = rel.dot(c.normal);
    return Math.abs(this.pos.y - c.top) < 0.9 && out < 0.1 && out > -1.1 && Math.abs(rel.dot(c.along)) < c.halfWidth + 0.4 && dir.dot(c.normal) > 0.35;
  }

  private startClimb(c: Climb): boolean {
    const at = this.climbPos(c, this.alongOf(c, this.pos), Math.min(this.pos.y + 0.12, c.top - 1.75));
    if (!this.phys.capsuleFree(at, M.standHeight, M.radius)) return false;
    if (!this.clear([this.pos.clone().setY(this.pos.y + 0.05), at])) return false;
    this.begin({ clip: 'leap', path: [this.pos.clone(), at], dur: 0.2, faceTo: yawOf(c.normal.clone().negate()), end: 'climb', ledge: null, climb: c, exit: new Vector3(), sneak: false });
    return true;
  }

  private onClimb(dt: number, cmd: Command, wish: Vector3) {
    const c = this.climb!;
    this.hold += dt;
    this.turnTo(yawOf(c.normal.clone().negate()), dt, 14);
    if (cmd.sneak) return this.letGo();
    if (cmd.jump && this.wantsAway(cmd, wish, c.normal) > 0.3) return this.leapFrom(cmd, wish, c.normal);

    // Looking back over a shoulder should not swap up and down.
    const up = Math.abs(cmd.y) > 0.3 ? Math.sign(cmd.y) : 0;
    const topY = c.top - 1.75;
    if ((up > 0 || cmd.act || cmd.jump) && this.pos.y >= topY - 0.05) {
      const l = findLedges(this.phys, this.pos, c.normal.clone().negate(), 1.4, 2.2, 0.8).find((k) => k.stand);
      if (l && this.startMantle(l)) return;
    }
    // Each pull surges and then eases, in time with the hands.
    const pull = 0.45 + 1.1 * Math.sin((Math.PI * this.pos.y) / 0.32) ** 2;
    const step = up > 0 ? M.climbUp * pull * dt : up < 0 ? -M.climbDown * dt : 0;
    const y = Math.min(this.pos.y + step, topY);
    const side = Math.abs(cmd.x) > 0.3 && c.halfWidth > 0.5 ? Math.sign(wish.dot(c.along)) * 1.1 * dt : 0;
    const next = this.climbPos(c, this.alongOf(c, this.pos) + side, y);
    next.copy(this.climbPos(c, this.alongOf(c, next), y));
    if (up < 0) {
      const floor = this.phys.ray(this.pos.clone().setY(this.pos.y + 0.3), new Vector3(0, -1, 0), 0.4 - step);
      if (floor) { this.letGo(); return; }
    }
    if (this.phys.capsuleFree(next, M.standHeight, M.radius - 0.01)) this.pos.copy(next);
  }

  // ---- Hints -------------------------------------------------------------

  private describe(cmd: Command, wish: Vector3): string {
    if (this.state === 'hang') return this.hold > 0.1 ? 'W  Climb up    A D  Move along    C  Let go' : '';
    if (this.state === 'climb') return 'W S  Climb    C  Let go';
    if (this.state !== 'ground') return '';
    const dir = this.intent(cmd, wish);
    if (this.nearClimb(this.pos, dir, 1.05)) return 'E  Climb';
    const speed = Math.hypot(this.vel.x, this.vel.z);
    for (const l of findLedges(this.phys, this.pos, dir, 0.42, speed > M.walkSpeed + 0.4 ? M.runReach : M.standReach, 0.95)) {
      const h = l.edge.y - this.pos.y;
      if (h <= M.vaultMax && speed > 1) return 'E  Vault';
      if (l.stand && h <= M.mantleMax) return 'E  Climb up';
      if (l.level && h > M.hangDrop) return 'E  Grab ledge';
    }
    if (this.climbs.some((c) => this.nearTop(c, dir)) || findDrop(this.phys, this.pos, dir)) return 'E  Climb down';
    return '';
  }
}

/** How far along its path a scripted move is. */
function pace(s: Script, t: number): number {
  const ease = (x: number) => x * x * (3 - 2 * x);
  if (s.clip === 'vault') return t;
  if (s.clip === 'leap' && s.fromGround) return t < 0.2 ? 0 : 1 - (1 - (t - 0.2) / 0.8) ** 2;
  if (s.clip === 'leap') return ease(Math.max(0, (t - 0.12) / 0.88));
  if (s.clip === 'lower') return ease(t);
  // Climbing up: gather, a strong pull, a beat, then press and step over.
  const u = s.fromGround ? Math.max(0, (t - 0.14) / 0.86) : t;
  const two = u < 0.5 ? 0.5 * ease(u * 2) : 0.5 + 0.5 * ease(u * 2 - 1);
  return two * 0.6 + u * 0.4;
}

/** Point part-way along a path of straight pieces. */
function along(path: Vector3[], t: number, out: Vector3) {
  let total = 0;
  for (let i = 1; i < path.length; i++) total += path[i].distanceTo(path[i - 1]);
  let d = total * t;
  for (let i = 1; i < path.length; i++) {
    const len = path[i].distanceTo(path[i - 1]);
    if (d <= len || i === path.length - 1) {
      out.lerpVectors(path[i - 1], path[i], len < 1e-6 ? 1 : Math.min(1, d / len));
      return;
    }
    d -= len;
  }
}
