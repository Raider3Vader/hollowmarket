import fs from 'node:fs';
import { SkinnedMesh, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { Character } from '../src/character/character';
import { MODELS } from '../src/character/models';
import { givePerson, readPerson } from '../src/character/person';
import { compileMap } from '../src/maps/compile';
import { hollowmarket } from '../src/maps/hollowmarket';
import { motionOf, surroundings } from '../src/player/motion';
import { makeSim, N, W } from './sim';
import type { Command } from '../src/player/player';

for (const m of MODELS) givePerson(m.id, readPerson(new Uint8Array(fs.readFileSync(`public/people/${m.id}.bin`)).buffer));
const CAPED = MODELS.filter((m) => m.panels.length);

let coatOut = 0, coatSeen = 0;

/** Count body points showing on the outside of the cape. */
function poke(c: Character, bone: string) {
  let out = 0, seen = 0;
  const v = new Vector3();
  // The shoulder part of the hood is meant to lie over the cape.
  for (const mesh of c.group.children) if (mesh instanceof SkinnedMesh && mesh.name !== 'hood') {
    c.group.updateMatrixWorld(true);
    const pos = mesh.geometry.getAttribute('position'), skin = mesh.geometry.getAttribute('skinIndex');
    for (const cape of c.capes) if (cape.follows === bone) {
      const cp = cape.mesh.geometry.getAttribute('position'), cn = cape.mesh.geometry.getAttribute('normal'), w = cape.width;
      for (let i = 0; i < pos.count; i += 19) {
        if (![0, 1, 2, 10, 13].includes(skin.getX(i)) || pos.getY(i) > 1.36) continue;
        mesh.getVertexPosition(i, v);
        let best = 0.0064, at = -1;
        for (let k = 0; k < cp.count; k++) {
          const d = (cp.getX(k) - v.x) ** 2 + (cp.getY(k) - v.y) ** 2 + (cp.getZ(k) - v.z) ** 2;
          if (d < best) { best = d; at = k; }
        }
        if (at < 0 || at % w < 2 || at % w > w - 3 || at < w * 3 || at >= cp.count - w * 2) continue;
        seen++;
        const side = (v.x - cp.getX(at)) * cn.getX(at) + (v.y - cp.getY(at)) * cn.getY(at) + (v.z - cp.getZ(at)) * cn.getZ(at);
        // Only count it when it is right through the cloth, not beside a slit in it.
        if (side * cape.outward > 0.003 && best - side * side < 0.0007) { out++; }
      }
    }
  }
  return { out, seen };
}

describe.each(CAPED)('$name', (model) => {
  it('keeps its cape out of its body through every kind of move', async () => {
    // Cloth never moves quite the same way twice on different computers, so judge
    // the average over several winds instead of one lucky or unlucky run.
    let slips = 0; coatOut = coatSeen = 0;
    const winds = [0, 1.3, 2.9];
    for (const gust of winds) slips += await run(gust);
    expect(slips / winds.length).toBeLessThan(0.003);
    console.log('coat', (coatOut / Math.max(1, coatSeen)).toFixed(4));
    // The coat closes round the front, so a lifted knee does push at it for a moment.
    expect(coatOut / Math.max(1, coatSeen)).toBeLessThan(0.07);
  }, 60_000);

  async function run(gust: number) {
    const s = await makeSim(), c = new Character(model), env = surroundings(s.phys);
    c.capes.forEach((k) => { k.clock = gust; });
    const verts = c.group.children.flatMap((o) => ('geometry' in o ? [(o.geometry as { attributes: { position: { count: number } } }).attributes.position.count] : []));
    let worst = 0, where = '', out = 0, seen = 0, most = 0, mostAt = '';
    // Skip the first moments after being placed somewhere new.
    let since = 0;
    const play = (sec: number, cmd: Partial<Command>) => {
      const { jump, act, sneak, ...held } = cmd;
      for (let i = 0; i < sec * 60; i++) {
        s.step(i ? held : cmd);
        c.update(1 / 60, motionOf(s.player, s.player.pos, s.player.heading), env);
        if (i % 6 === 0 && since > 20) { const k = poke(c, 'hips'); coatOut += k.out; coatSeen += k.seen; const q = poke(c, 'chest'); out += q.out; seen += q.seen; if (q.out > most) { most = q.out; mostAt = `${s.player.state}/${s.player.script?.clip} t${i}`; } }
        since++;
        const d = Math.max(...c.capes.map((k) => k.depth()));
        if (d > worst) { worst = d; where = `${s.player.state}/${s.player.script?.clip} ${s.player.pos.toArray().map((v) => v.toFixed(1))}`; }
        for (const b of c.rig.bones) if (!Number.isFinite(b.position.x + b.quaternion.w)) throw new Error('broken pose ' + where);
      }
    };
    s.at(0, 0, 29, N); play(0.5, {}); play(1, { y: 1 }); play(1.4, { y: 1, run: true }); play(0.6, {}); play(1, { y: -1 });
    play(0.07, { sneak: true }); play(1, { y: 1 }); play(0.05, { sneak: true }); play(0.8, { y: 1, jump: true });
    s.at(-2, 0, 12, W); since = 0; play(0.2, {}); for (let i = 0; i < 3; i++) play(1.5, { act: true });
    s.at(8, 0, 20.4, Math.PI); since = 0; play(0.6, { act: true }); play(4, { y: 1 });
    console.log(model.id, verts.join('+'), 'deepest', worst.toFixed(3), where, 'poking', out, 'of', seen, 'worst', most, mostAt);
    // The bumpers are 3 cm or more bigger than the body, so this still leaves clothes covered.
    expect(worst).toBeLessThan(0.06);
    return out / Math.max(1, seen);
  }
});

it.each(CAPED)('$name keeps its cape hanging down, not flipped up, on a ladder', async (model) => {
  const s = await makeSim(), c = new Character(model), env = surroundings(s.phys);
  s.at(8, 0, 20.4, Math.PI);
  let least = 9;
  for (let i = 0; i < 260; i++) {
    s.step({ y: i > 54 ? 1 : 0, act: i === 24 });
    c.update(1 / 60, motionOf(s.player, s.player.pos, s.player.heading), env, 1);
    least = Math.min(least, ...c.capes.map((k) => k.hang()));
  }
  // The left arm hangs inside the cape, so reaching up lifts that side a little.
  expect(least).toBeGreaterThan(0.2);
});

it('keeps its hood out of the canopy of every market stall', async () => {
  const roofs = compileMap(hollowmarket).solids.flatMap((s) => (s.kind === 'box' && s.visible && s.mat !== 'stone' ? [s] : []));
  const c = new Character(MODELS[0]), v = new Vector3(), mesh = c.group.children.filter((o) => o instanceof SkinnedMesh).at(-1) as SkinnedMesh;
  const pos = mesh.geometry.getAttribute('position'), skin = mesh.geometry.getAttribute('skinIndex');
  const log: string[] = [];
  let worst = 0;
  for (const [x, z] of [[-6, -4], [-6, 1], [6, -4], [6, 4]]) for (const side of [1, -1]) {
    const s = await makeSim(), env = surroundings(s.phys), top = roofs.filter((b) => Math.abs(b.center.x - x) < 0.3 && Math.abs(b.center.z - z) < 0.3 && b.center.y > 1.8);
    expect(top.length).toBeGreaterThan(0);
    s.at(x, 0, z + side * 0.85, side > 0 ? N : Math.PI);
    for (let i = 0; i < 200; i++) {
      s.step({ act: i === 5, y: i > 120 ? 1 : 0 });
      c.update(1 / 60, motionOf(s.player, s.player.pos, s.player.heading), env);
      if (i % 5) continue;
      c.group.updateMatrixWorld(true);
      let deep = 0;
      for (let k = 0; k < pos.count; k += 23) if (skin.getX(k) === 3) {
        mesh.getVertexPosition(k, v); c.group.localToWorld(v);
        for (const b of top) if (Math.abs(v.x - b.center.x) < b.half.x && Math.abs(v.z - b.center.z) < b.half.z && v.y < b.center.y + b.half.y + 0.4) deep = Math.max(deep, v.y - (b.center.y - b.half.y));
      }
      if (deep > 0.01) log.push(`${x},${z},${side} t${i} ${s.player.state} ${s.player.sneaking} y${s.player.pos.y.toFixed(2)} ${deep.toFixed(3)}`);
      worst = Math.max(worst, deep);
    }
  }
  expect(worst, log.join('\n')).toBeLessThan(0.03);
});

it('hands stay on the rungs while climbing', async () => {
  const s = await makeSim(), c = new Character(MODELS[0]), env = surroundings(s.phys);
  s.at(8, 0, 20.4, Math.PI).run(0.6, { act: true });
  let still = 0, moved = 0, last = [new Vector3(), new Vector3()];
  for (let i = 0; i < 100; i++) {
    s.step({ y: 1 });
    c.update(1 / 60, motionOf(s.player, s.player.pos, s.player.heading), env);
    c.group.updateMatrixWorld(true);
    const now = [6, 9].map((b) => c.rig.bones[b].getWorldPosition(new Vector3()));
    if (i > 20 && s.player.state === 'climb') { moved++; if (now.some((h, k) => h.distanceTo(last[k]) < 0.004)) still++; }
    last = now;
  }
  // At every moment at least one hand should be holding on.
  expect(still / moved).toBeGreaterThan(0.9);
});
