import {
  BoxGeometry, BufferAttribute, BufferGeometry, CylinderGeometry, DoubleSide, Group, LatheGeometry, Mesh, MeshStandardMaterial,
  Quaternion, SphereGeometry, TorusGeometry, Vector2, Vector3,
} from 'three';
import { forwardOf, wrap, type Player } from '../player/player';

const UP = new Vector3(0, 1, 0), DOWN = new Vector3(0, -1, 0);
const ARM = 0.29, FORE = 0.29, THIGH = 0.44, SHIN = 0.44;
const COLS = 13, ROWS = 7;

interface Limb { a: Mesh; b: Mesh; tip: Mesh; la: number; lb: number }

/** The hooded figure. Every pose is just "where are the hands and feet", and
 *  the elbows and knees are worked out from that. */
export class Avatar {
  readonly group = new Group();
  private mats: MeshStandardMaterial[] = [];
  private torso = new Group();
  private head = new Group();
  private arms: Limb[] = [];
  private legs: Limb[] = [];
  private cloak: BufferGeometry;
  private sway: Vector3[] = [];
  private swayVel: Vector3[] = [];
  private stride = 0;
  private lift = 0;
  private hands = [new Vector3(), new Vector3()];
  private feet = [new Vector3(), new Vector3()];
  private hip = new Vector3(0, 0.9, 0);
  private lean = 0;
  private spin = 0;

  constructor() {
    const cloth = this.mat('#1d1f24', 0.95), leather = this.mat('#26242a', 0.62), dark = this.mat('#131418', 0.9);
    const metal = this.mat('#77756e', 0.5, 0.7), skin = this.mat('#8d6f5a', 0.8);
    cloth.side = DoubleSide;
    const add = (parent: Group, g: BufferGeometry, m: MeshStandardMaterial, x = 0, y = 0, z = 0) => {
      const mesh = new Mesh(g, m);
      mesh.position.set(x, y, z);
      mesh.castShadow = true;
      parent.add(mesh);
      return mesh;
    };

    // Torso, measured up from the hips.
    const body = add(this.torso, new LatheGeometry([[0.001, -0.1], [0.15, -0.09], [0.155, 0.06], [0.14, 0.16], [0.175, 0.36], [0.18, 0.46], [0.1, 0.55], [0.001, 0.57]].map(([x, y]) => new Vector2(x, y)), 14), leather);
    body.scale.z = 0.72;
    add(this.torso, new TorusGeometry(0.152, 0.02, 6, 18).rotateX(Math.PI / 2).scale(1, 1, 0.76), dark, 0, 0.06);
    add(this.torso, new BoxGeometry(0.05, 0.04, 0.015), metal, 0, 0.06, -0.128);
    // Shoulder cape with a clasp.
    add(this.torso, new LatheGeometry([[0.09, 0.6], [0.15, 0.55], [0.225, 0.47], [0.25, 0.36]].map(([x, y]) => new Vector2(x, y)), 16).scale(1, 1, 0.8), cloth);
    add(this.torso, new SphereGeometry(0.018, 8, 6), metal, 0, 0.5, -0.165);

    // Head: a deep hood, a face wrap and a strip of face between them.
    add(this.head, new SphereGeometry(0.098, 14, 10), dark, 0, 0.1, 0);
    add(this.head, new SphereGeometry(0.1, 14, 6, Math.PI * 1.22, Math.PI * 0.56, 1.32, 0.34), skin, 0, 0.1, -0.004).scale.set(1, 1, 1.02);
    const hood = add(this.head, new SphereGeometry(0.148, 18, 14, Math.PI * 1.8, Math.PI * 1.4, 0, 2.35), cloth, 0, 0.105, 0.012);
    hood.scale.set(0.9, 1.06, 1.16);
    // The hood gathers down onto the shoulders, longer at the back.
    const drape = add(this.head, new CylinderGeometry(0.118, 0.215, 0.2, 18, 1, true, 0.75 + Math.PI, Math.PI * 2 - 1.5), cloth, 0, -0.01, 0.02);
    drape.scale.z = 0.86;
    this.torso.add(this.head);
    this.head.position.y = 0.57;
    this.group.add(this.torso);

    for (let i = 0; i < 2; i++) {
      this.arms.push(this.limb(leather, dark, ARM, FORE, 0.052, 0.042, 0.034, new SphereGeometry(0.043, 8, 6)));
      const boot = new BoxGeometry(0.095, 0.085, 0.25).translate(0, -0.005, -0.055);
      this.legs.push(this.limb(cloth, dark, THIGH, SHIN, 0.082, 0.062, 0.05, boot));
    }

    this.cloak = new BufferGeometry();
    this.cloak.setAttribute('position', new BufferAttribute(new Float32Array(COLS * ROWS * 3), 3));
    const idx: number[] = [];
    for (let r = 0; r < ROWS - 1; r++) for (let c = 0; c < COLS - 1; c++) {
      const a = r * COLS + c;
      idx.push(a, a + COLS, a + 1, a + 1, a + COLS, a + COLS + 1);
    }
    this.cloak.setIndex(idx);
    const m = new Mesh(this.cloak, cloth);
    m.castShadow = true;
    m.frustumCulled = false;
    this.group.add(m);
    for (let r = 0; r < ROWS; r++) { this.sway.push(new Vector3()); this.swayVel.push(new Vector3()); }
  }

  private mat(color: string, roughness: number, metalness = 0) {
    const m = new MeshStandardMaterial({ color, roughness, metalness });
    // A faint cool edge keeps the black outfit readable against dark walls.
    m.onBeforeCompile = (s) => {
      s.fragmentShader = s.fragmentShader.replace('#include <opaque_fragment>',
        `float rim = pow(1. - abs(dot(normalize(vViewPosition), normal)), 3.);
         outgoingLight += vec3(.34, .39, .45) * rim * .2;
         #include <opaque_fragment>`);
    };
    this.mats.push(m);
    return m;
  }

  private limb(m: MeshStandardMaterial, end: MeshStandardMaterial, la: number, lb: number, r0: number, r1: number, r2: number, tip: BufferGeometry): Limb {
    const seg = (len: number, top: number, bottom: number, mm: MeshStandardMaterial) => {
      const g = new CylinderGeometry(top, bottom, len, 9).translate(0, -len / 2, 0);
      const mesh = new Mesh(g, mm);
      const joint = new Mesh(new SphereGeometry(top, 9, 7), mm);
      mesh.add(joint);
      mesh.castShadow = true;
      this.group.add(mesh);
      return mesh;
    };
    const t = new Mesh(tip, end);
    t.castShadow = true;
    this.group.add(t);
    return { a: seg(la, r0, r1, m), b: seg(lb, r1, r2, end), tip: t, la, lb };
  }

  /** `fade` 1 is solid, 0 is gone (its shadow stays). */
  update(dt: number, p: Player, at: Vector3, heading: number, fade: number) {
    this.group.position.copy(at);
    this.group.rotation.y = heading;
    for (const m of this.mats) {
      const see = fade < 0.99;
      if (m.transparent !== see) { m.transparent = see; m.needsUpdate = true; }
      m.opacity = fade;
      m.colorWrite = m.depthWrite = fade > 0.02;
    }

    const speed = Math.hypot(p.vel.x, p.vel.z), fwd = forwardOf(heading);
    const ahead = p.vel.x * fwd.x + p.vel.z * fwd.z, across = p.vel.x * -fwd.z + p.vel.z * fwd.x;
    const run = Math.min(1, Math.max(0, (speed - 3) / 2.6));
    const step = 0.62 + speed * 0.2;
    this.stride = (this.stride + (speed * dt) / step * Math.PI) % (Math.PI * 2);
    const moving = Math.min(1, speed / 1.2);
    const low = p.sneaking ? 1 : 0, t = performance.now() / 1000;

    const hand = [new Vector3(), new Vector3()], foot = [new Vector3(), new Vector3()];
    const hip = new Vector3(0, 0.87 - low * 0.3, low * 0.1);
    let lean = 0.04 + run * 0.2 + low * 0.55, spin = 0, turnHead = 0;
    /** A world point in the figure's own space (x right, y up, -z forward). */
    const local = (v: Vector3) => v.clone().sub(at).applyAxisAngle(UP, -heading);

    if (p.state === 'ground') {
      for (const i of [0, 1]) {
        const s = i ? 1 : -1, ph = this.stride + (i ? Math.PI : 0);
        const reach = Math.sin(ph) * step * 0.46 * moving, up = Math.max(0, Math.cos(ph)) * (0.1 + run * 0.2) * moving;
        const ux = speed > 0.1 ? across / speed : 0, uz = speed > 0.1 ? ahead / speed : 1;
        foot[i].set(s * (0.1 + low * 0.04) + ux * reach, 0.05 + up, -uz * reach + (moving < 0.5 ? s * 0.05 : 0));
        const sw = -Math.sin(ph) * (0.16 + run * 0.18) * moving * uz;
        hand[i].set(s * (0.27 - run * 0.03), hip.y - 0.1 + run * 0.26 + low * 0.1 + Math.abs(sw) * 0.3, -0.05 - run * 0.08 - low * 0.26 - sw);
      }
      hip.y += Math.abs(Math.sin(this.stride)) * 0.035 * moving + Math.sin(t * 1.7) * 0.004;
      if (p.recover > 0) {
        const k = Math.min(1, p.recover / 0.3);
        if (p.rolling) spin = -(1 - p.recover / 0.45) * Math.PI * 2;
        hip.y -= 0.36 * k;
        lean += 0.55 * k;
      }
    } else if (p.state === 'air') {
      const rise = Math.max(-1, Math.min(1, p.vel.y / 5));
      foot[0].set(-0.11, 0.24 + rise * 0.08, -0.26);
      foot[1].set(0.11, 0.1 + rise * 0.1, 0.24);
      hand[0].set(-0.36, 1.15 - rise * 0.12, -0.24);
      hand[1].set(0.36, 1.2 - rise * 0.12, -0.12);
      lean = 0.16;
    } else if (p.state === 'climb') {
      const ph = at.y * 5.2;
      for (const i of [0, 1]) {
        const s = i ? 1 : -1, k = Math.sin(ph) * s;
        hand[i].set(s * 0.17, 1.62 + k * 0.2, -0.3);
        foot[i].set(s * 0.13, 0.32 - k * 0.18, -0.24);
      }
      hip.set(0, 0.92, -0.02);
      lean = 0.05;
    } else {
      // Hanging or a scripted move: hands stay planted on the lip while the body passes.
      const e = p.ledge ? local(p.ledge.edge) : new Vector3(0, 1.8, -0.35);
      const shift = p.state === 'hang' ? at.x + at.z : 0;
      for (const i of [0, 1]) {
        const s = i ? 1 : -1;
        hand[i].set(s * 0.2 + Math.sin(shift * 9) * 0.05 * s, e.y + 0.02, e.z - 0.03);
      }
      const over = 1 - Math.max(0, Math.min(1, (e.y - 0.1) / 1.6));
      foot[0].set(-0.11, 0.16 + over * 0.3, -0.12 - over * 0.16);
      foot[1].set(0.11, 0.05, -0.02 + over * 0.14);
      hip.set(0, 0.9 - over * 0.12, -over * 0.03);
      lean = 0.04 + over * 0.5;
      if (p.script?.clip === 'vault') {
        const k = p.script.time / p.script.dur;
        hand[0].set(-0.34, 1.05, -0.05);
        if (k > 0.8) hand[1].set(0.34, 1, -0.05);
        foot[0].set(-0.16, 0.42, -0.4);
        foot[1].set(-0.02, 0.36, -0.22);
        lean = 0.42;
      }
      if (e.y < 0.35 && p.script?.clip !== 'vault') { hand[0].set(-0.28, 0.75, -0.2); hand[1].set(0.28, 0.75, -0.2); }
    }
    if (p.aiming && p.state === 'ground') { hand[0].set(-0.12, hip.y + 0.5, -0.4); hand[1].set(0.16, hip.y + 0.46, -0.34); }

    // Ease between poses. Hands on a ledge move fast so they look planted.
    const k = 1 - Math.exp(-(p.state === 'ground' ? 20 : 17) * dt);
    for (const i of [0, 1]) { this.hands[i].lerp(hand[i], k); this.feet[i].lerp(foot[i], k); }
    this.hip.lerp(hip, 1 - Math.exp(-13 * dt));
    this.lean += (lean - this.lean) * (1 - Math.exp(-11 * dt));
    this.spin = spin;
    turnHead = p.state === 'hang' || p.state === 'climb' ? 0 : Math.max(-0.6, Math.min(0.6, wrap(p.heading - heading)));

    const tilt = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), -this.lean);
    this.torso.position.copy(this.hip);
    this.torso.quaternion.copy(tilt);
    this.head.rotation.set(this.lean * 0.75, turnHead, 0);
    for (const i of [0, 1]) {
      const s = i ? 1 : -1;
      const shoulder = new Vector3(s * 0.185, 0.45, 0).applyQuaternion(tilt).add(this.hip);
      this.solve(this.arms[i], shoulder, this.hands[i], new Vector3(s * 0.22, -0.35, 0.9));
      this.solve(this.legs[i], new Vector3(s * 0.085, -0.03, 0).add(this.hip), this.feet[i], new Vector3(s * 0.12, 0.1, -1));
      this.legs[i].tip.quaternion.setFromAxisAngle(new Vector3(1, 0, 0), p.state === 'ground' ? Math.min(0, -this.feet[i].z * 0.5) : -0.35);
    }
    // A roll tips the whole figure over its middle.
    this.lift = this.spin ? 0.55 : 0;
    this.group.rotation.set(this.spin, heading, 0, 'YXZ');
    if (this.lift) this.group.position.add(new Vector3(0, this.lift, 0)).add(new Vector3(0, -this.lift, 0).applyQuaternion(this.group.quaternion));

    this.flowCloak(dt, p, tilt, fwd);
  }

  /** Bend a two-part limb so its end reaches a point. */
  private solve(l: Limb, root: Vector3, target: Vector3, hint: Vector3) {
    const d = target.clone().sub(root), max = l.la + l.lb - 0.004;
    const len = Math.max(0.08, Math.min(max, d.length()));
    d.normalize();
    const cos = (l.la * l.la + len * len - l.lb * l.lb) / (2 * l.la * len);
    const ang = Math.acos(Math.max(-1, Math.min(1, cos)));
    const bend = hint.clone().addScaledVector(d, -hint.dot(d)).normalize();
    const mid = root.clone().addScaledVector(d, Math.cos(ang) * l.la).addScaledVector(bend, Math.sin(ang) * l.la);
    const end = root.clone().addScaledVector(d, len);
    l.a.position.copy(root);
    l.a.quaternion.setFromUnitVectors(DOWN, mid.clone().sub(root).normalize());
    l.b.position.copy(mid);
    l.b.quaternion.setFromUnitVectors(DOWN, end.clone().sub(mid).normalize());
    l.tip.position.copy(end);
  }

  /** The cloak trails behind movement, each row lagging more than the last. */
  private flowCloak(dt: number, p: Player, tilt: Quaternion, fwd: Vector3) {
    const h = Math.min(dt, 1 / 30), pos = this.cloak.getAttribute('position') as BufferAttribute;
    const right = new Vector3(-fwd.z, 0, fwd.x), t = performance.now() / 1000;
    const v = new Vector3(p.vel.dot(right), p.vel.y, -p.vel.dot(fwd));
    const speed = v.length();
    for (let r = 0; r < ROWS; r++) {
      const f = r / (ROWS - 1);
      const goal = v.clone().multiplyScalar(-0.062 * f * f).clampLength(0, 0.55 * f);
      goal.x += Math.sin(t * 5 + r * 0.8) * 0.012 * f * Math.min(4, speed);
      goal.z += Math.sin(t * 7 + r * 1.1) * 0.01 * f * Math.min(4, speed);
      goal.z = Math.max(-0.03 * f, goal.z);
      this.swayVel[r].addScaledVector(goal.sub(this.sway[r]), (110 - f * 50) * h).multiplyScalar(Math.exp(-9 * h));
      this.sway[r].addScaledVector(this.swayVel[r], h);
      for (let c = 0; c < COLS; c++) {
        const u = (c / (COLS - 1) - 0.5) * 2, ang = u * (1.75 - f * 0.25);
        const w = 0.215 + f * 0.13 + Math.sin(c * 2.1) * 0.014 * f;
        const q = new Vector3(Math.sin(ang) * w, 0.5, Math.cos(ang) * (0.15 + f * 0.13)).applyQuaternion(tilt).add(this.hip);
        const hang = Math.min(0.98, Math.max(0.3, q.y - 0.16));
        q.y -= f * hang;
        q.add(this.sway[r]);
        q.y = Math.max(0.05, q.y);
        pos.setXYZ(r * COLS + c, q.x, q.y, q.z);
      }
    }
    pos.needsUpdate = true;
    this.cloak.computeVertexNormals();
  }
}
