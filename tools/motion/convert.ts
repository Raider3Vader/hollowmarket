// Turns motion recordings (.bvh, from the CMU library) into poses for our skeleton.
import { Euler, Matrix4, Quaternion, Vector3 } from 'three';
import { ANKLE, B, newPose, Rig, type Pose } from '../../src/character/rig';

interface Joint { name: string; parent: number; offset: Vector3; channels: [string, number][] }
export interface Take { joints: Joint[]; frames: number[][] }
export function readBvh(text: string): Take {
  const lines = text.split(/\r?\n/), joints: Joint[] = [], open: number[] = [];
  let i = 0, ch = 0;
  for (; !/^MOTION/.test(lines[i]); i++) {
    const w = lines[i].trim().split(/\s+/);
    if (/^(ROOT|JOINT|End)$/.test(w[0])) joints.push({ name: w[0] === 'End' ? 'end' : w[1], parent: open.at(-1) ?? -1, offset: new Vector3(), channels: [] });
    else if (w[0] === '{') open.push(joints.length - 1);
    else if (w[0] === '}') open.pop();
    else if (w[0] === 'OFFSET') joints[open.at(-1)!].offset.set(+w[1], +w[2], +w[3]);
    else if (w[0] === 'CHANNELS') for (const c of w.slice(2)) joints[open.at(-1)!].channels.push([c, ch++]);
  }
  return { joints, frames: lines.slice(i + 3).filter((l) => l.trim()).map((l) => l.trim().split(/\s+/).map(Number)) };
}
const AXIS: Record<string, Vector3> = { X: new Vector3(1, 0, 0), Y: new Vector3(0, 1, 0), Z: new Vector3(0, 0, 1) };
function solve(t: Take, k: number) {
  const f = t.frames[k], P: Vector3[] = [], Q: Quaternion[] = [], at: Record<string, number> = {};
  t.joints.forEach((j, i) => {
    const p = j.offset.clone(), q = new Quaternion(); at[j.name] ??= i;
    for (const [n, c] of j.channels) if (n.endsWith('position')) p['xyz'.indexOf(n[0].toLowerCase()) === 0 ? 'x' : n[0] === 'Y' ? 'y' : 'z'] = f[c]; else q.multiply(new Quaternion().setFromAxisAngle(AXIS[n[0]], (f[c] * Math.PI) / 180));
    if (j.parent < 0) { P[i] = p; Q[i] = q; } else { P[i] = p.applyQuaternion(Q[j.parent]).add(P[j.parent]); Q[i] = Q[j.parent].clone().multiply(q); }
  });
  return { p: (n: string) => P[at[n]].clone(), q: (n: string) => Q[at[n]].clone() };
}
const SIDES = ['Left', 'Right'], HALF = new Quaternion().setFromAxisAngle(AXIS.Y, Math.PI);

/** Our leg length over theirs. */
function scaleOf(t: Take) {
  const len = (n: string) => t.joints.find((j) => j.name === n)!.offset.length();
  return { leg: 0.81 / (len('LeftLeg') + len('LeftFoot')), arm: 0.556 / (len('LeftForeArm') + len('LeftHand')) };
}
/** One frame as a pose. `yaw` turns the way they face to ours; `root` is taken away first. */
function poseAt(t: Take, k: number, yaw: Quaternion, root: Vector3, flat = [0, 0]): Pose {
  const s = scaleOf(t), f = solve(t, Math.round(k)), out = newPose(), P = (n: string) => f.p(n).sub(root).applyQuaternion(yaw).multiplyScalar(s.leg);
  const turnOf = (n: string) => { const e = new Euler().setFromQuaternion(yaw.clone().multiply(f.q(n)).multiply(HALF.clone().invert()), 'YXZ'); return new Vector3(-e.x, e.y, -e.z); };
  const world = (n: string) => yaw.clone().multiply(f.q(n)).multiply(HALF.clone().invert());
  out.hipTurn.copy(turnOf('Hips')); out.chestTurn.copy(turnOf('Spine1')); out.headTurn.copy(turnOf('Head'));
  out.hip.copy(P('LeftUpLeg').add(P('RightUpLeg')).multiplyScalar(0.5)).add(new Vector3(0, 0.04, 0).applyQuaternion(world('Hips')));
  const rig = new Rig(); rig.apply(out);
  for (const i of [0, 1]) {
    const S = SIDES[i], arm = (n: string) => f.p(n).sub(f.p(S + 'Arm')).applyQuaternion(yaw).multiplyScalar(s.arm), up = rig.bones[B.arm[i]].position;
    const wrist = arm(S + 'Hand'), elbow = arm(S + 'ForeArm'); out.hand[i].copy(up).add(wrist);
    out.elbow[i].copy(elbow.addScaledVector(wrist, -0.5)).add(new Vector3(0, -0.01, 0.03)).normalize();
    const hip = P(S + 'UpLeg'), knee = P(S + 'Leg'), ankle = P(S + 'Foot');
    out.knee[i].copy(knee.sub(hip.add(ankle).multiplyScalar(0.5))).add(new Vector3(0, 0, -0.04)).normalize();
    const pitch = new Euler().setFromQuaternion(world(S + 'Foot'), 'YXZ').x - flat[i], pivot = new Vector3(0, 0, pitch < 0 ? -0.12 : 0.04), q = new Quaternion().setFromAxisAngle(AXIS.X, pitch);
    if (i) out.footPitch.y = pitch; else out.footPitch.x = pitch;
    out.foot[i].copy(ankle).sub(new Vector3(0, ANKLE, 0).sub(pivot).applyQuaternion(q).add(pivot));
  }
  return out;
}
const facing = (from: Vector3) => new Quaternion().setFromRotationMatrix(new Matrix4().makeRotationY(Math.PI - Math.atan2(from.x, from.z)));
const where = (t: Take, k: number, joint: string) => solve(t, k).p(joint);

/** A pose as a plain list, and back (see src/character/clips.ts). */
const flatten = (p: Pose) => [p.hip, p.hipTurn, p.chestTurn, p.headTurn, ...p.hand, ...p.elbow, ...p.foot, ...p.knee, p.footPitch].flatMap((v) => v.toArray());
const PAIRS = [[12, 15], [18, 21], [24, 27], [30, 33]];
/** The same pose seen in a mirror. */
function mirror(a: number[]) {
  const o = [...a]; o[0] *= -1;
  for (const k of [3, 6, 9]) { o[k + 1] *= -1; o[k + 2] *= -1; }
  for (const [l, r] of PAIRS) for (let c = 0; c < 3; c++) { const g = c ? 1 : -1; o[l + c] = g * a[r + c]; o[r + c] = g * a[l + c]; }
  o[36] = a[37]; o[37] = a[36];
  return o;
}

interface Gait { stride: number; speed: number; frames: number[][] }
/** Cut one clean, even, looping stride out of a recording. */
export function gait(t: Take, from: number, to: number, frames = 32): Gait {
  const a0 = Math.round(from * 120), b0 = Math.min(t.frames.length - 1, Math.round(to * 120)), pos: Vector3[] = [], gap: number[] = [];
  const way = where(t, b0, 'Hips').sub(where(t, a0, 'Hips')).setY(0).normalize(), yaw = facing(way), s = scaleOf(t);
  for (let k = a0; k <= b0; k++) { const f = solve(t, k); pos.push(f.p('Hips')); gap.push(f.p('LeftFoot').sub(f.p('RightFoot')).dot(way)); }
  // The stride length that repeats best.
  let best = 1e9, T = 0, at = 0;
  for (let p = 60; p < Math.min(300, gap.length - 6); p++) for (let q = 0; q + p < gap.length; q += 4) {
    let e = 0, n = 0;
    for (let k = q; k + p < gap.length && k < q + p; k += 6) { e += (gap[k] - gap[k + p]) ** 2 + (pos[k].y - pos[k + p].y) ** 2 * 4; n++; }
    if (n > 3 || p + q > gap.length - 8) { const swing = Math.max(...gap.slice(q, q + p)) - Math.min(...gap.slice(q, q + p)); e = e / Math.max(1, n) / swing ** 2 + (n < 5 ? 1 : 0); if (e < best) { best = e; T = p; at = q; } }
  }
  const go = pos[at + T].clone().sub(pos[at]).setY(0).divideScalar(T), start = pos[at].clone().setY(0), low = Math.min(...[0, 1].flatMap((i) => Array.from({ length: T }, (_, k) => where(t, a0 + at + k, SIDES[i] + 'Foot').y)));
  // How the shoe sits when it is flat on the floor.
  const flat = [0, 1].map((i) => { const v: number[] = []; for (let k = 0; k < T; k++) { const f = solve(t, a0 + at + k); if (f.p(SIDES[i] + 'Foot').y < low + 0.35) v.push(new Euler().setFromQuaternion(yaw.clone().multiply(f.q(SIDES[i] + 'Foot')).multiply(HALF.clone().invert()), 'YXZ').x); } v.sort((x, y) => x - y); return v[v.length >> 1] ?? 0; });
  const raw = Array.from({ length: T + 1 }, (_, k) => flatten(poseAt(t, a0 + at + k, yaw, start.clone().addScaledVector(go, k).setY(0), flat)));
  const loop = raw.slice(0, T).map((p, k) => p.map((v, c) => v - (k / T - 0.5) * (raw[T][c] - raw[0][c])));
  const strike = loop.reduce((m, p, k) => (p[26] < loop[m][26] ? k : m), 0), pick = (u: number) => { const x = (((u % 1) + 1) % 1) * T + strike, i = Math.floor(x), f = x - i; return loop[i % T].map((v, c) => v + (loop[(i + 1) % T][c] - v) * f); };
  const out = Array.from({ length: frames }, (_, k) => { const x = pick(k / frames), y = mirror(pick(k / frames + 0.5)); return x.map((v, c) => (v + y[c]) / 2); });
  const floor = Math.min(...out.flatMap((p) => [p[25], p[28]])), mid = out.reduce((m, p) => m + p[2], 0) / frames;
  for (const p of out) for (const c of [1, 13, 16, 25, 28]) p[c] -= floor;
  // Keep the hips over the middle and the gaze level.
  const gaze = out.reduce((m, p) => m + p[9], 0) / frames; for (const p of out) { p[9] += 0.06 - gaze; for (const c of [2, 14, 17, 26, 29]) p[c] -= mid; }
  return { stride: go.length() * T * s.leg, speed: go.length() * 120 * s.leg, frames: out };
}
