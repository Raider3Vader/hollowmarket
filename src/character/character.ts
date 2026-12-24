import { Group, Quaternion, SkinnedMesh, Vector3, type MeshStandardMaterial } from 'three';
import { Cape, type Surroundings } from './cape';
import type { Model } from './models';
import { havePerson, personMaterial } from './person';
import { Poser, type Motion } from './pose';
import { newPose, Rig, type Pose } from './rig';

const UP = new Vector3(0, 1, 0);

/** A whole person: body, cape and movement. */
export class Character {
  readonly group = new Group();
  readonly rig = new Rig();
  readonly capes: Cape[];
  readonly poser = new Poser();
  private mats: MeshStandardMaterial[] = [];
  /** How closed each hand is, 0 to 1. */
  private hands: number[] = [0, 0];
  private shown = newPose();
  private slip = newPose();
  private slipLeft = 0;
  private slipTime = 0.2;
  private key = '';
  private first = true;

  constructor(readonly model: Model) {
    const person = havePerson(model.id);
    if (!person) throw new Error(`${model.name} is not loaded yet`);
    for (const b of this.rig.bones) this.group.add(b);
    for (const p of person.parts) {
      const mat = personMaterial(p.map), mesh = new SkinnedMesh(p.geometry, mat);
      mesh.name = p.name;
      this.group.add(mesh);
      mesh.bind(this.rig.skeleton, mesh.matrixWorld);
      mesh.frustumCulled = false;
      mesh.castShadow = mesh.receiveShadow = true;
      this.mats.push(mat);
      if (mesh.morphTargetInfluences) this.hands = mesh.morphTargetInfluences;
    }
    this.capes = model.panels.map((p) => new Cape(p));
    for (const c of this.capes) this.group.add(c.mesh);
    this.mats.push(...this.capes.map((c) => c.mesh.material as MeshStandardMaterial));
  }

  update(dt: number, m: Motion, env: Surroundings, wind = 0.5) {
    const target = this.poser.make(dt, m, env);
    // When the move changes, remember how far off the new pose is and let that
    // difference fade. Planted hands and feet then stay exactly planted.
    const key = m.state + (m.clip ?? '') + m.sneaking + m.aiming + (m.recover > 0 && m.rolling);
    if (key !== this.key) {
      if (!this.first) { each(this.slip, this.shown, target, (_, a, b) => a - b); this.slipLeft = this.slipTime = m.clip === 'vault' ? 0.12 : this.key.startsWith('scriptmantle') ? 0.45 : 0.2; }
      this.key = key;
      this.first = false;
    }
    this.slipLeft = Math.max(0, this.slipLeft - dt);
    const s = this.slipLeft / this.slipTime, k = s * s * (3 - 2 * s);
    each(this.shown, target, this.slip, (_, a, b) => a + b * k);
    this.rig.apply(this.shown);
    const grip = m.state === 'climb' ? 1 : m.state === 'hang' ? 0.6 : m.state === 'script' ? 0.35 : 0.28;
    for (const i of [0, 1]) this.hands[i] += (grip - this.hands[i]) * (1 - Math.exp(-14 * dt));

    this.group.position.copy(m.at);
    this.group.quaternion.setFromAxisAngle(UP, m.heading);
    if (this.poser.spin) {
      const mid = new Vector3(0, 0.45, 0), q = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), this.poser.spin);
      this.group.position.add(mid.clone().sub(mid.clone().applyQuaternion(q)).applyQuaternion(this.group.quaternion));
      this.group.quaternion.multiply(q);
    }
    for (const c of this.capes) c.update(dt, this.rig, this.group.position, this.group.quaternion, env, wind);
  }

  /** 1 is solid, 0 is gone (its shadow stays). */
  fade(a: number) {
    for (const m of this.mats) {
      const see = a < 0.99;
      if (m.transparent !== see) { m.transparent = see; m.needsUpdate = true; }
      m.opacity = a;
      m.colorWrite = m.depthWrite = a > 0.02;
    }
  }
}

function each(out: Pose, a: Pose, b: Pose, f: (old: number, a: number, b: number) => number) {
  for (const k of Object.keys(out) as (keyof Pose)[]) {
    const o = out[k], x = a[k], y = b[k];
    if (o instanceof Vector3) vec(o, x as Vector3, y as Vector3);
    else (o as (Vector3 | number)[]).forEach((q, i) => {
      if (q instanceof Vector3) vec(q, (x as Vector3[])[i], (y as Vector3[])[i]);
      else (o as number[])[i] = f(q, (x as number[])[i], (y as number[])[i]);
    });
  }
  function vec(o: Vector3, x: Vector3, y: Vector3) { o.set(f(o.x, x.x, y.x), f(o.y, x.y, y.y), f(o.z, x.z, y.z)); }
}
