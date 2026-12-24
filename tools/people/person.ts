import { Matrix4, Quaternion, Vector3, type Bone, type SkinnedMesh } from 'three';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import { armDir, B, frame, J } from '../../src/character/rig';

/** Triangles with everything the game needs to draw and bend them. */
export interface Part {
  pos: number[]; nor: number[]; uv: number[]; idx: number[]; bones: number[]; weights: number[];
  /** Colour to dye it (rgb) and how strongly (a). */
  tint: number[];
  /** Roughness, metal, detail pattern (0 none, .5 wool, 1 leather), how much of the photo's shading to keep. */
  surf: number[];
  /** Closed-hand shapes, left then right. */
  grip?: number[][];
}
export const newPart = (): Part => ({ pos: [], nor: [], uv: [], idx: [], bones: [], weights: [], tint: [], surf: [] });
export const count = (p: Part) => p.pos.length / 3;

const SIZE = 0.975, LIFT = 0.037;
const flip = (v: Vector3) => new Vector3(-v.x / 100, v.y / 100, -v.z / 100).multiplyScalar(SIZE);
const V = (a: number[]) => new Vector3(...(a as [number, number, number]));

/** Read a scanned person and re-pose it onto the game's skeleton. */
export async function readPerson(url: string) {
  const o = await new FBXLoader().loadAsync(url);
  o.updateMatrixWorld(true);
  let mesh!: SkinnedMesh;
  o.traverse((x) => { if ((x as SkinnedMesh).isSkinnedMesh) mesh = x as SkinnedMesh; });
  const joint = new Map<string, Vector3>();
  o.traverse((b) => { if ((b as Bone).isBone) joint.set(b.name.replace(/^Bip01_?/, ''), flip(b.getWorldPosition(new Vector3()))); });
  const at = (n: string) => joint.get(n)!;

  // One rigid move per source bone, taking it to its place in our pose.
  const moves = new Map<string, Matrix4>(), rigid = (from: Vector3, q: Quaternion, to: Vector3, along?: Vector3, stretch = 1) => {
    const m = new Matrix4().makeTranslation(to.x, to.y, to.z).multiply(new Matrix4().makeRotationFromQuaternion(q));
    if (along) { const f = new Matrix4().makeRotationFromQuaternion(frame(along, new Vector3(0, 0, 1))); m.multiply(f).multiply(new Matrix4().makeScale(1, stretch, 1)).multiply(f.clone().invert()); }
    return m.multiply(new Matrix4().makeTranslation(-from.x, -from.y, -from.z));
  };
  const shift = new Matrix4().makeTranslation(0, LIFT, 0), curl: Record<string, Matrix4>[] = [{}, {}];
  for (const i of [0, 1]) {
    const s = i ? 'R' : 'L', S = `${s}_`, up = at(S + 'UpperArm'), el = at(S + 'Forearm'), wr = at(S + 'Hand'), d = V(armDir(i));
    const back = el.clone().sub(up.clone().add(wr).multiplyScalar(0.5)), pole = new Vector3(0, 0, 1);
    const turn = (dir: Vector3) => frame(d, pole).multiply(frame(dir, back).invert());
    const a = el.clone().sub(up), f = wr.clone().sub(el), j0 = V(J.shoulder[i]), j1 = V(J.elbow[i]), j2 = V(J.wrist[i]);
    moves.set(S + 'UpperArm', rigid(up, turn(a), j0, a, j0.distanceTo(j1) / a.length()));
    moves.set(S + 'Forearm', rigid(el, turn(f), j1, f, j1.distanceTo(j2) / f.length()));
    const reach = at(S + 'Finger2').clone().sub(wr), wide = at(S + 'Finger1').clone().sub(at(S + 'Finger4'));
    const hand = rigid(wr, frame(d, new Vector3(0, 0, -1)).multiply(frame(reach, wide).invert()), j2);
    moves.set(S + 'Hand', hand);
    // Fingers: open for the resting shape, wrapped round something for the grip.
    for (let n = 0; n < 5; n++) {
      let held = new Matrix4();
      for (const [k, part] of ['', '1', '2'].entries()) {
        const name = `${S}Finger${n}${part}`, p = at(name).clone().applyMatrix4(hand), bend = n ? [0.75, 1.05, 0.7][k] : [0.25, 0.5, 0.5][k];
        const axis = n ? new Vector3(0, 0, i ? -1 : 1) : new Vector3(0, i ? -0.8 : 0.8, i ? -0.5 : 0.5).normalize();
        const r = new Matrix4().makeTranslation(p.x, p.y, p.z).multiply(new Matrix4().makeRotationAxis(axis, bend)).multiply(new Matrix4().makeTranslation(-p.x, -p.y, -p.z));
        held = held.clone().multiply(r);
        moves.set(name, hand);
        curl[i][name] = held.clone().multiply(hand);
      }
    }
    const hip = at(S + 'Thigh'), kn = at(S + 'Calf'), an = at(S + 'Foot'), fwd = new Vector3(0, 0, -1), down = new Vector3(0, -1, 0);
    const leg = (dir: Vector3) => frame(down, fwd).multiply(frame(dir, fwd).invert());
    const th = kn.clone().sub(hip), sh = an.clone().sub(kn), h0 = V(J.hip[i]), h1 = V(J.knee[i]), h2 = V(J.ankle[i]);
    moves.set(S + 'Thigh', rigid(hip, leg(th), h0, th, h0.distanceTo(h1) / th.length()));
    moves.set(S + 'Calf', rigid(kn, leg(sh), h1, sh, h1.distanceTo(h2) / sh.length()));
    const toe = at(S + 'Toe0').clone().sub(an).setY(0).normalize(), out = new Vector3((i ? 1 : -1) * 0.13, 0, -1).normalize();
    const foot = rigid(an, new Quaternion().setFromUnitVectors(toe, out), h2);
    moves.set(S + 'Foot', foot); moves.set(S + 'Toe0', foot);
  }
  const ours = (n: string): [number, number][] => {
    const i = n.startsWith('R_') ? 1 : 0, r = n.slice(2);
    if (n === '' || n === 'Pelvis') return [[B.hips, 1]];
    if (n === 'Spine') return [[B.spine, 1]];
    if (/^Spine|Clavicle/.test(n)) return [[B.chest, 1]];
    if (n === 'Neck') return [[B.chest, 0.5], [B.head, 0.5]];
    if (/^[LR]_/.test(n)) return [[r === 'UpperArm' ? B.arm[i] : r === 'Forearm' ? B.fore[i] : /^(Hand|Finger)/.test(r) ? B.hand[i] : r === 'Thigh' ? B.thigh[i] : r === 'Calf' ? B.shin[i] : B.foot[i], 1]];
    return [[B.head, 1]];
  };

  const g = mesh.geometry, P = g.getAttribute('position'), N = g.getAttribute('normal'), U = g.getAttribute('uv'), SI = g.getAttribute('skinIndex'), SW = g.getAttribute('skinWeight');
  const names = mesh.skeleton.bones.map((b) => b.name.replace(/^Bip01_?/, '')), rot = new Matrix4().extractRotation(mesh.matrixWorld);
  const mats = [mesh.material].flat().map((m) => m.name), parts: Record<string, Part> = {}, seen = new Map<string, number>();
  const groups = g.groups.length ? g.groups : [{ start: 0, count: P.count, materialIndex: 0 }];
  const v = new Vector3(), n = new Vector3(), q = new Vector3();
  for (const gr of groups) {
    const kind = mats[gr.materialIndex!].replace(/^.*_/, ''), part = (parts[kind] ??= { ...newPart(), grip: [[], []] });
    for (let k = gr.start; k < gr.start + gr.count; k++) {
      const i = g.index ? g.index.getX(k) : k;
      mesh.getVertexPosition(i, v).applyMatrix4(mesh.matrixWorld); n.fromBufferAttribute(N, i).applyMatrix4(rot);
      const key = kind + [v.x, v.y, v.z].map((x) => x.toFixed(2)) + [n.x, n.y, n.z].map((x) => x.toFixed(2)) + U.getX(i).toFixed(4) + U.getY(i).toFixed(4);
      let id = seen.get(key);
      if (id === undefined) {
        id = count(part); seen.set(key, id);
        const p = flip(v), dir = new Vector3(-n.x, n.y, -n.z), pos = new Vector3(), nor = new Vector3(), held = [new Vector3(), new Vector3()], w = new Map<number, number>();
        let sum = 0;
        for (let c = 0; c < 4; c++) sum += SW.getComponent(i, c);
        for (let c = 0; c < 4; c++) {
          const a = SW.getComponent(i, c) / sum, name = names[SI.getComponent(i, c)];
          if (!a) continue;
          const m = moves.get(name) ?? shift;
          pos.addScaledVector(q.copy(p).applyMatrix4(m), a);
          nor.addScaledVector(q.copy(dir).transformDirection(m), a);
          for (const h of [0, 1]) held[h].addScaledVector(q.copy(p).applyMatrix4(curl[h][name] ?? m), a);
          for (const [b, share] of ours(name)) w.set(b, (w.get(b) ?? 0) + a * share);
        }
        nor.normalize();
        part.pos.push(pos.x, pos.y, pos.z); part.nor.push(nor.x, nor.y, nor.z); part.uv.push(U.getX(i), U.getY(i));
        for (const h of [0, 1]) { held[h].sub(pos); part.grip![h].push(held[h].x, held[h].y, held[h].z); }
        const top = [...w].sort((a, b) => b[1] - a[1]).slice(0, 4), all = top.reduce((s, t) => s + t[1], 0);
        for (let c = 0; c < 4; c++) { part.bones.push(top[c]?.[0] ?? 0); part.weights.push((top[c]?.[1] ?? 0) / all); }
        part.tint.push(1, 1, 1, 0); part.surf.push(0.8, 0, 0, 1);
      }
      part.idx.push(id);
    }
  }
  return { parts, joint };
}

/** Keep only the triangles whose every corner passes the test. */
export function keep(p: Part, test: (x: number, y: number, z: number, i: number) => boolean): Part {
  const out: Part = { ...newPart(), grip: p.grip ? [[], []] : undefined }, id = new Map<number, number>();
  const ok = (i: number) => test(p.pos[i * 3], p.pos[i * 3 + 1], p.pos[i * 3 + 2], i);
  for (let t = 0; t < p.idx.length; t += 3) {
    const c = [p.idx[t], p.idx[t + 1], p.idx[t + 2]];
    if (!c.every(ok)) continue;
    for (const i of c) { if (!id.has(i)) { id.set(i, count(out)); copy(p, i, out); } out.idx.push(id.get(i)!); }
  }
  return out;
}
function copy(p: Part, i: number, out: Part) {
  for (const [k, n] of [['pos', 3], ['nor', 3], ['uv', 2], ['bones', 4], ['weights', 4], ['tint', 4], ['surf', 4]] as const) for (let c = 0; c < n; c++) out[k].push(p[k][i * n + c]);
  p.grip?.forEach((g, h) => { for (let c = 0; c < 3; c++) out.grip![h].push(g[i * 3 + c]); });
}
export function join(...ps: Part[]): Part {
  const out = newPart(), grip = ps.some((p) => p.grip);
  if (grip) out.grip = [[], []];
  for (const p of ps) {
    const at = count(out);
    for (const k of ['pos', 'nor', 'uv', 'bones', 'weights', 'tint', 'surf'] as const) for (const x of p[k]) out[k].push(x);
    for (const i of p.idx) out.idx.push(i + at);
    if (grip) for (const h of [0, 1]) for (let c = 0; c < p.pos.length; c++) out.grip![h].push(p.grip?.[h][c] ?? 0);
  }
  return out;
}
