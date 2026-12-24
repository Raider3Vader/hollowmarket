import { describe, expect, it } from 'vitest';
import { makeSim } from './sim';

describe('wandering', () => {
  it('never puts body or camera in a wall, or gets stuck, in 40 minutes of random play', async () => {
    const s = await makeSim();
    let seed = 7;
    const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
    let stuck = 0, seen = new Set<string>(), high = 0;
    const stuckAt: string[] = [];
    for (let life = 0; life < 80; life++) {
      let p;
      // Half the lives start up on the roofs.
      do {
        p = s.player.pos.clone().set(rnd() * 62 - 31, 0.05, rnd() * 62 - 31);
        const top = life % 2 ? s.phys.ray(p.clone().setY(14), p.clone().set(0, -1, 0), 14) : null;
        if (top) p.y = top.point.y + 0.15;
      } while ((life % 2 && p.y < 3) || !s.phys.capsuleFree(p, 1.8, 0.32));
      s.at(p.x, p.y, p.z, rnd() * 6.28);
      let still = 0;
      for (let k = 0; k < 60; k++) {
        const c = { x: rnd() < 0.25 ? Math.sign(rnd() - 0.5) : 0, y: rnd() < 0.88 ? 1 : -1, run: rnd() < 0.6, aim: rnd() < 0.05, first: rnd() < 0.1 };
        const press = { jump: rnd() < 0.3, act: rnd() < 0.5, sneak: rnd() < 0.08 };
        const turn = rnd() < 0.5 ? (rnd() - 0.5) * 0.12 : 0, tilt = (rnd() - 0.5) * 0.04;
        if (rnd() < 0.25) s.rig.yaw += (rnd() - 0.5) * 6;
        const from = s.player.pos.clone();
        for (let i = 0; i < 30; i++) { s.rig.look(turn, tilt); s.step(i ? c : { ...c, ...press }); }
        if (s.player.pos.y > 3) high++;
        seen.add(`${Math.round(s.player.pos.x / 4)},${Math.round(s.player.pos.z / 4)}`);
        still = (s.player.state === 'air' || c.y !== 0) && from.distanceTo(s.player.pos) < 0.02 ? still + 1 : 0;
        if (still === 14) { stuck++; stuckAt.push(s.player.pos.toArray().map((v) => v.toFixed(2)).join()); }
      }
    }
    console.log({ seen: seen.size, high, badCamera: s.badCamera, badBody: s.badBody, stuckAt });
    console.log(s.notes.slice(0, 12).join('\n'));
    expect(s.badCamera).toBe(0);
    expect(s.badBody).toBe(0);
    expect(stuck).toBe(0);
  }, 300_000);
});
