import { Vector3 } from 'three';
import { CameraRig } from '../src/camera/rig';
import { initPhysics, Physics } from '../src/core/physics';
import { compileMap } from '../src/maps/compile';
import { hollowmarket } from '../src/maps/hollowmarket';
import { idle, Player, type Command } from '../src/player/player';
import { MOVE } from '../src/data/movement';

export const DT = 1 / 60;
export const N = 0, W = Math.PI / 2, S = Math.PI, E = -Math.PI / 2;

/** The real game rules without drawing, driven by pretend input. */
export async function makeSim() {
  await initPhysics();
  const { solids, climbs } = compileMap(hollowmarket);
  const phys = new Physics(solids);
  const player = new Player(phys, climbs);
  const rig = new CameraRig(phys);
  const sim = {
    phys, player, rig, climbs, badCamera: 0, badBody: 0, notes: [] as string[],
    at(x: number, y: number, z: number, yaw: number) {
      player.spawn(new Vector3(x, y, z), yaw);
      rig.reset(yaw);
      sim.run(0.3);
      return sim;
    },
    step(c: Partial<Command>) {
      player.tick(DT, { ...idle(rig.yaw), ...c });
      rig.update(DT, {
        feet: player.pos, height: player.height, sneaking: player.sneaking, first: !!c.aim || !!c.first,
        running: !!c.run, climbing: player.state === 'hang' || player.state === 'climb',
      });
      const where = () => `${player.state}/${player.script?.clip ?? '-'} ${player.pos.toArray().map((v) => v.toFixed(2))} yaw ${rig.yaw.toFixed(2)} pitch ${rig.pitch.toFixed(2)}`;
      if (!rig.isClear()) { sim.badCamera++; sim.notes.push('camera ' + where()); }
      if (player.state !== 'script' && !phys.capsuleFree(player.pos.clone().setY(player.pos.y + 0.03), player.height - 0.06, MOVE.radius - 0.05)) {
        sim.badBody++; sim.notes.push('body ' + where());
      }
    },
    /** Hold input for a while; press the one-shot buttons on the first tick. */
    run(sec: number, c: Partial<Command> = {}) {
      const { jump, act, sneak, ...held } = c;
      for (let i = 0; i < Math.round(sec / DT); i++) sim.step(i ? held : c);
      return sim;
    },
    until(test: () => boolean, max: number, c: Partial<Command> = {}) {
      const { jump, act, sneak, ...held } = c;
      for (let i = 0; i < max / DT; i++) { sim.step(i ? held : c); if (test()) return true; }
      return false;
    },
    look(yaw: number, pitch = -0.12) { rig.yaw = yaw; rig.pitch = pitch; return sim; },
  };
  return sim;
}
