import { Bone, Matrix4, Quaternion, Skeleton, Vector3 } from 'three';
import type { V3 } from './models';

/** Bone numbers. Left is -x; the figure faces -z. */
export const B = { hips: 0, spine: 1, chest: 2, head: 3, arm: [4, 7], fore: [5, 8], hand: [6, 9], thigh: [10, 13], shin: [11, 14], foot: [12, 15] } as const;

export const ARM = 0.278, LEG = 0.405, ANKLE = 0.1;
const SPREAD = (38 * Math.PI) / 180;
const side = (i: number) => (i ? 1 : -1);
export const armDir = (i: number): V3 => [side(i) * Math.sin(SPREAD), -Math.cos(SPREAD), 0];
const move = (p: V3, d: V3, k: number): V3 => [p[0] + d[0] * k, p[1] + d[1] * k, p[2] + d[2] * k];

/** Joints in the pose the body is modelled in. */
export const J = {
  hips: [0, 0.95, 0] as V3, spine: [0, 1.08, 0] as V3, chest: [0, 1.2, 0] as V3, head: [0, 1.52, 0.005] as V3,
  shoulder: [0, 1].map((i): V3 => [side(i) * 0.2, 1.425, 0.02]),
  elbow: [0, 1].map((i): V3 => move([side(i) * 0.2, 1.425, 0.02], armDir(i), ARM)),
  wrist: [0, 1].map((i): V3 => move([side(i) * 0.2, 1.425, 0.02], armDir(i), ARM * 2)),
  hip: [0, 1].map((i): V3 => [side(i) * 0.095, 0.91, 0]),
  knee: [0, 1].map((i): V3 => [side(i) * 0.095, 0.91 - LEG, 0]),
  ankle: [0, 1].map((i): V3 => [side(i) * 0.095, ANKLE, 0]),
};

const v = (p: V3) => new Vector3(...p);
const BIND: Vector3[] = [v(J.hips), v(J.spine), v(J.chest), v(J.head), v(J.shoulder[0]), v(J.elbow[0]), v(J.wrist[0]), v(J.shoulder[1]), v(J.elbow[1]), v(J.wrist[1]),
  v(J.hip[0]), v(J.knee[0]), v(J.ankle[0]), v(J.hip[1]), v(J.knee[1]), v(J.ankle[1])];

export interface HandAim { dir: Vector3; palm: Vector3 }
export interface Pose {
  hip: Vector3;
  /** Turns in radians: x leans forward, y twists left, z tips. */
  hipTurn: Vector3;
  chestTurn: Vector3;
  headTurn: Vector3;
  hand: Vector3[];
  elbow: Vector3[];
  /** How far each hand follows its own aim instead of the forearm. */
  aim: number[];
  aimDir: Vector3[];
  aimPalm: Vector3[];
  /** How closed each hand is: 0 flat, 1 a fist. */
  curl: number[];
  foot: Vector3[];
  footPitch: Vector3;
  knee: Vector3[];
}
export const newPose = (): Pose => ({
  hip: new Vector3(0, 0.9, 0), hipTurn: new Vector3(), chestTurn: new Vector3(), headTurn: new Vector3(),
  hand: [new Vector3(-0.25, 0.85, 0), new Vector3(0.25, 0.85, 0)], elbow: [new Vector3(-0.3, 0, 1), new Vector3(0.3, 0, 1)],
  aim: [0, 0], aimDir: [new Vector3(0, 0, -1), new Vector3(0, 0, -1)], aimPalm: [new Vector3(0, -1, 0), new Vector3(0, -1, 0)],
  curl: [0.28, 0.28],
  foot: [new Vector3(-0.1, 0, 0), new Vector3(0.1, 0, 0)], footPitch: new Vector3(), knee: [new Vector3(-0.12, 0, -1), new Vector3(0.12, 0, -1)],
});

const m4 = new Matrix4();
/** Turn that points y along `dir` with z as close to `pole` as possible. */
export function frame(dir: Vector3, pole: Vector3): Quaternion {
  const y = dir.clone().normalize();
  let z = pole.clone().addScaledVector(y, -pole.dot(y));
  if (z.lengthSq() < 1e-6) z = new Vector3(0, 0, 1).addScaledVector(y, -y.z).add(new Vector3(1e-3, 0, 0));
  z.normalize();
  return new Quaternion().setFromRotationMatrix(m4.makeBasis(new Vector3().crossVectors(y, z), y, z));
}
const turn = (t: Vector3) => {
  const q = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), t.y);
  return q.multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), -t.x)).multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), -t.z));
};

const ARM_POLE = new Vector3(0, 0, 1), LEG_POLE = new Vector3(0, 0, -1);
const palmBind = [0, 1].map((i) => new Vector3(-side(i) * Math.cos(SPREAD), -Math.sin(SPREAD), 0));
const invArm = [0, 1].map((i) => frame(v(armDir(i)), ARM_POLE).invert());
const invHand = [0, 1].map((i) => frame(v(armDir(i)), palmBind[i]).invert());
const invLeg = frame(new Vector3(0, -1, 0), LEG_POLE).invert();

export class Rig {
  readonly bones: Bone[];
  readonly skeleton: Skeleton;

  constructor() {
    this.bones = BIND.map((p) => { const b = new Bone(); b.position.copy(p); return b; });
    this.skeleton = new Skeleton(this.bones, BIND.map((p) => new Matrix4().makeTranslation(-p.x, -p.y, -p.z)));
  }

  /** Where a point of the modelled body is now, in the figure's space. */
  carry(bone: number, p: Vector3, out = new Vector3()) {
    const b = this.bones[bone];
    return out.copy(p).sub(BIND[bone]).applyQuaternion(b.quaternion).add(b.position);
  }

  apply(p: Pose) {
    const b = this.bones, qh = turn(p.hipTurn), qc = turn(p.chestTurn), qs = qh.clone().slerp(qc, 0.5);
    const joint = (from: Vector3, q: Quaternion, a: V3, c: V3) => v(c).sub(v(a)).applyQuaternion(q).add(from);
    b[B.hips].position.copy(p.hip); b[B.hips].quaternion.copy(qh);
    b[B.spine].position.copy(joint(p.hip, qh, J.hips, J.spine)); b[B.spine].quaternion.copy(qs);
    b[B.chest].position.copy(joint(b[B.spine].position, qs, J.spine, J.chest)); b[B.chest].quaternion.copy(qc);
    b[B.head].position.copy(joint(b[B.chest].position, qc, J.chest, J.head)); b[B.head].quaternion.copy(turn(p.headTurn));

    for (const i of [0, 1]) {
      const root = joint(b[B.chest].position, qc, J.chest, J.shoulder[i]);
      // Shoulders lift a little towards anything just out of reach.
      const d = p.hand[i].clone().sub(root), over = d.length() - ARM * 2 + 0.015;
      if (over > 0) root.addScaledVector(d.normalize(), Math.min(0.075, over));
      const [mid, end] = bend(root, p.hand[i], p.elbow[i], ARM);
      const pole = mid.clone().sub(root.clone().add(end).multiplyScalar(0.5));
      if (pole.lengthSq() < 1e-5) pole.copy(p.elbow[i]);
      b[B.arm[i]].position.copy(root); b[B.arm[i]].quaternion.copy(frame(mid.clone().sub(root), pole).multiply(invArm[i]));
      b[B.fore[i]].position.copy(mid); b[B.fore[i]].quaternion.copy(frame(end.clone().sub(mid), pole).multiply(invArm[i]));
      b[B.hand[i]].position.copy(end);
      const own = b[B.fore[i]].quaternion.clone();
      if (p.aim[i] > 0.01) own.slerp(frame(p.aimDir[i], p.aimPalm[i]).multiply(invHand[i]), Math.min(1, p.aim[i]));
      b[B.hand[i]].quaternion.copy(own);

      const hip = joint(p.hip, qh, J.hips, J.hip[i]), pitch = i ? p.footPitch.y : p.footPitch.x;
      // Lift the heel about the ball of the foot, or the toes about the heel.
      const pivot = new Vector3(0, 0, pitch < 0 ? -0.12 : 0.04);
      const qf = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), pitch);
      const ankle = new Vector3(0, ANKLE, 0).sub(pivot).applyQuaternion(qf).add(pivot).add(p.foot[i]);
      const [knee, foot] = bend(hip, ankle, p.knee[i], LEG);
      const kp = knee.clone().sub(hip.clone().add(foot).multiplyScalar(0.5));
      if (kp.lengthSq() < 1e-5) kp.copy(p.knee[i]);
      b[B.thigh[i]].position.copy(hip); b[B.thigh[i]].quaternion.copy(frame(knee.clone().sub(hip), kp).multiply(invLeg));
      b[B.shin[i]].position.copy(knee); b[B.shin[i]].quaternion.copy(frame(foot.clone().sub(knee), kp).multiply(invLeg));
      b[B.foot[i]].position.copy(foot); b[B.foot[i]].quaternion.copy(qf);
    }
  }
}

/** Middle and end of a two-part limb of equal halves. */
function bend(root: Vector3, target: Vector3, pole: Vector3, half: number): [Vector3, Vector3] {
  const d = target.clone().sub(root), len = Math.max(0.12, Math.min(half * 2 - 0.004, d.length()));
  if (d.lengthSq() < 1e-8) d.set(0, -1, 0);
  d.normalize();
  const n = pole.clone().addScaledVector(d, -pole.dot(d));
  if (n.lengthSq() < 1e-6) n.set(1, 0, 0);
  n.normalize();
  return [root.clone().addScaledVector(d, len / 2).addScaledVector(n, Math.sqrt(half * half - (len * len) / 4)), root.clone().addScaledVector(d, len)];
}
