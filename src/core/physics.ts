import RAPIER from '@dimforge/rapier3d-compat';
import { Quaternion, Vector3 } from 'three';
import type { Solid } from '../maps/compile';

const STATIC = 1, PLAYER = 2;
/** Queries and the player only ever touch static world shapes. */
const HIT_WORLD = (PLAYER << 16) | STATIC;
const WORLD = (STATIC << 16) | PLAYER;
const UP = new Vector3(0, 1, 0);
const NO_ROT = { x: 0, y: 0, z: 0, w: 1 };

export interface Hit { t: number; point: Vector3; normal: Vector3; grab: boolean }

let ready: Promise<void> | null = null;
export const initPhysics = () => (ready ??= RAPIER.init());

/** Thin wrapper over Rapier so the game code asks simple questions. */
export class Physics {
  readonly world = new RAPIER.World({ x: 0, y: 0, z: 0 });
  private noGrab = new Set<number>();
  private shapes = new Map<string, RAPIER.Shape>();

  constructor(solids: Solid[]) {
    for (const s of solids) {
      let desc: RAPIER.ColliderDesc | null;
      if (s.kind === 'box') {
        const q = new Quaternion().setFromAxisAngle(UP, s.yaw);
        desc = RAPIER.ColliderDesc.cuboid(s.half.x, s.half.y, s.half.z)
          .setTranslation(s.center.x, s.center.y, s.center.z).setRotation(q);
      } else {
        desc = RAPIER.ColliderDesc.convexHull(new Float32Array(s.points.flatMap((p) => [p.x, p.y, p.z])));
      }
      if (!desc) throw new Error('Bad collision shape');
      const c = this.world.createCollider(desc.setCollisionGroups(WORLD));
      if (!s.grab) this.noGrab.add(c.handle);
    }
    this.world.step();
  }

  ray(from: Vector3, dir: Vector3, max: number): Hit | null {
    const h = this.world.castRayAndGetNormal(new RAPIER.Ray(from, dir), max, true, undefined, HIT_WORLD);
    if (!h) return null;
    const t = h.timeOfImpact;
    return {
      t, point: from.clone().addScaledVector(dir, t),
      normal: new Vector3(h.normal.x, h.normal.y, h.normal.z), grab: !this.noGrab.has(h.collider.handle),
    };
  }

  /** How far a ball can travel along `dir` before touching something. */
  ballTravel(from: Vector3, dir: Vector3, max: number, radius: number): number {
    if (max <= 0) return 0;
    const h = this.world.castShape(from, NO_ROT, dir, this.ball(radius), 0, max, true, undefined, HIT_WORLD);
    return h ? h.time_of_impact : max;
  }

  ballFree(at: Vector3, radius: number): boolean {
    return !this.world.intersectionWithShape(at, NO_ROT, this.ball(radius), undefined, HIT_WORLD);
  }

  capsuleFree(feet: Vector3, height: number, radius: number): boolean {
    const c = { x: feet.x, y: feet.y + height / 2, z: feet.z };
    return !this.world.intersectionWithShape(c, NO_ROT, this.capsule(height, radius), undefined, HIT_WORLD);
  }

  /** Can a body slide in a straight line from one spot to the other? */
  sweepFree(from: Vector3, to: Vector3, height: number, radius: number): boolean {
    const d = to.clone().sub(from), len = d.length();
    if (len < 1e-4) return true;
    d.divideScalar(len);
    const c = { x: from.x, y: from.y + height / 2, z: from.z };
    return !this.world.castShape(c, NO_ROT, d, this.capsule(height, radius), 0, len, true, undefined, HIT_WORLD);
  }

  createBody(height: number, radius: number) {
    const col = this.world.createCollider(
      RAPIER.ColliderDesc.capsule(height / 2 - radius, radius).setCollisionGroups((PLAYER << 16) | STATIC));
    const kcc = this.world.createCharacterController(0.02);
    kcc.setUp({ x: 0, y: 1, z: 0 });
    kcc.setMaxSlopeClimbAngle((48 * Math.PI) / 180);
    kcc.setMinSlopeSlideAngle((50 * Math.PI) / 180);
    kcc.enableAutostep(0.36, 0.12, false);
    kcc.enableSnapToGround(0.36);
    return {
      setHeight: (h: number) => col.setHalfHeight(h / 2 - radius),
      /** Move with collision. Returns the real movement and whether feet are on the ground. */
      move: (feet: Vector3, h: number, delta: Vector3) => {
        col.setTranslation({ x: feet.x, y: feet.y + h / 2, z: feet.z });
        kcc.computeColliderMovement(col, delta, undefined, HIT_WORLD);
        const m = kcc.computedMovement();
        return { delta: new Vector3(m.x, m.y, m.z), grounded: kcc.computedGrounded() };
      },
    };
  }

  private ball(r: number) {
    const k = `b${r}`;
    if (!this.shapes.has(k)) this.shapes.set(k, new RAPIER.Ball(r));
    return this.shapes.get(k)!;
  }

  private capsule(h: number, r: number) {
    const k = `c${h}:${r}`;
    if (!this.shapes.has(k)) this.shapes.set(k, new RAPIER.Capsule(h / 2 - r, r));
    return this.shapes.get(k)!;
  }
}
