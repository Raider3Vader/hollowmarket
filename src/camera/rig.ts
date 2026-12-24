import { Vector3 } from 'three';
import type { Physics } from '../core/physics';
import { forwardOf } from '../player/player';

export const CAM = {
  ball: 0.2,
  distance: 3.3, sneakDistance: 2.7, runDistance: 3.7, climbDistance: 4,
  shoulder: 0.48,
  headUp: 1.58, sneakUp: 1.0,
  fov: 62, runFov: 66, aimFov: 54,
  minPitch: -1.35, maxPitch: 1.3,
};

export interface CamInput { feet: Vector3; height: number; sneaking: boolean; running: boolean; climbing: boolean; first: boolean }

/**
 * One camera for both views. It always sits at the end of a path that starts
 * inside the player's body and is swept with a ball, so it cannot pass a wall.
 * First person is the same camera with that path shrunk to nothing.
 */
export class CameraRig {
  yaw = 0;
  pitch = -0.12;
  readonly pos = new Vector3();
  readonly pivot = new Vector3();
  fov = CAM.fov;
  /** 0 third person, 1 first person. */
  first = 0;
  /** Distance from the head, used to fade the body when close. */
  gap = CAM.distance;
  private y = NaN;
  private arm = CAM.distance;
  private side = CAM.shoulder;
  private want = CAM.distance;

  constructor(private phys: Physics) {}

  look(dx: number, dy: number) {
    this.yaw -= dx;
    this.pitch = Math.max(CAM.minPitch, Math.min(CAM.maxPitch, this.pitch - dy));
  }

  reset(yaw: number) {
    this.yaw = yaw;
    this.pitch = -0.12;
    this.y = NaN;
    this.arm = this.want = CAM.distance;
  }

  update(dt: number, s: CamInput) {
    const ease = (rate: number) => 1 - Math.exp(-rate * dt);
    this.first += ((s.first ? 1 : 0) - this.first) * ease(16);
    if (Math.abs(this.first - (s.first ? 1 : 0)) < 0.004) this.first = s.first ? 1 : 0;

    // Head height follows smoothly so kerbs and steps do not jolt the view.
    const headY = s.feet.y + (s.sneaking ? CAM.sneakUp : CAM.headUp);
    if (Number.isNaN(this.y) || Math.abs(headY - this.y) > 2.5) this.y = headY;
    this.y += (headY - this.y) * ease(17);
    const mid = s.feet.clone().setY(s.feet.y + s.height * 0.55);
    const up = this.y - mid.y, sign = Math.sign(up) || 1;
    this.pivot.copy(mid);
    this.pivot.y += sign * this.phys.ballTravel(mid, new Vector3(0, sign, 0), Math.abs(up), CAM.ball);

    const flat = forwardOf(this.yaw), cp = Math.cos(this.pitch);
    const back = new Vector3(-flat.x * cp, -Math.sin(this.pitch), -flat.z * cp);
    const right = new Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));

    const base = s.climbing ? CAM.climbDistance : s.sneaking ? CAM.sneakDistance : s.running ? CAM.runDistance : CAM.distance;
    this.want += (base - this.want) * ease(4);
    const open = 1 - this.first;

    // Pull in at once when something is in the way; drift back out slowly.
    const sideRoom = this.phys.ballTravel(this.pivot, right, CAM.shoulder * open, CAM.ball);
    this.side = Math.min(sideRoom, this.side + (sideRoom - this.side) * ease(6));
    const elbow = this.pivot.clone().addScaledVector(right, Math.max(0, this.side - 0.01));
    const room = this.phys.ballTravel(elbow, back, this.want * open, CAM.ball);
    this.arm = Math.min(room, this.arm + (room - this.arm) * ease(5));
    this.pos.copy(elbow).addScaledVector(back, Math.max(0, this.arm - 0.01));
    this.gap = this.pos.distanceTo(this.pivot);

    const fov = CAM.fov + (s.running ? CAM.runFov - CAM.fov : 0) * open + (CAM.aimFov - CAM.fov) * this.first;
    this.fov += (fov - this.fov) * ease(8);
  }

  /** Is the view clear of every wall? Used by tests and the debug view. */
  isClear() { return this.phys.ballFree(this.pos, CAM.ball - 0.06); }
}
