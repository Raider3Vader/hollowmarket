import { Vector3 } from 'three';
import type { Surroundings } from '../character/cape';
import type { Motion } from '../character/pose';
import type { Physics } from '../core/physics';
import type { Player } from './player';

const DOWN = new Vector3(0, -1, 0), UP = new Vector3(0, 1, 0);

export const surroundings = (phys: Physics): Surroundings => ({
  ground: (x, y, z) => { const h = phys.ray(new Vector3(x, y, z), DOWN, 2.5); return h && h.t > 0 ? h.point.y : null; },
  roof: (from, max) => { const h = phys.ray(from, UP, max); return h && h.t > 0 ? h.point.y : null; },
  wall: (from, dir, max) => { const h = phys.ray(from, dir, max); return h && h.t > 0 && Math.abs(h.normal.y) < 0.4 ? h.t : null; },
});

/** What the drawn figure needs to know about the player right now. */
export const motionOf = (p: Player, at: Vector3, heading: number, ahead = 0): Motion => ({
  state: p.state, at, heading, vel: p.vel, sneaking: p.sneaking, aiming: p.aiming, recover: p.recover, rolling: p.rolling,
  ledge: p.ledge?.edge ?? null, fromLedge: p.script?.fromLedge ?? null, clip: p.script?.clip ?? null,
  t: p.script ? Math.min(1, (p.script.time + ahead) / p.script.dur) : 0, fromGround: p.script?.fromGround ?? false,
  rung: p.climb?.kind === 'ladder' ? 0.32 : 0,
});
