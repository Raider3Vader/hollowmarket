import { describe, expect, it } from 'vitest';
import { E, makeSim, N, W } from './sim';

const fwd = { y: 1 }, run = { y: 1, run: true };

describe('on foot', () => {
  it('runs up the main street, reaches full speed and stops quickly', async () => {
    const s = await makeSim();
    s.at(0, 0, 29, N).look(N);
    s.run(1, run);
    expect(Math.hypot(s.player.vel.x, s.player.vel.z)).toBeCloseTo(5.8, 1);
    const z = s.player.pos.z;
    s.run(0.6);
    expect(s.player.vel.length()).toBeLessThan(0.01);
    expect(z - s.player.pos.z).toBeLessThan(1.2);
  });
  it('walks through the 1.2 m alley with the camera clear', async () => {
    const s = await makeSim();
    s.at(-10.8, 0, 20.6, W);
    expect(s.until(() => s.player.pos.x < -20.5, 6, fwd)).toBe(true);
    s.look(E);
    expect(s.until(() => s.player.pos.x > -11, 6, fwd)).toBe(true);
    expect(s.notes).toEqual([]);
  });
  it('walks up the outside stairs', async () => {
    const s = await makeSim();
    s.at(-20.8, 0, -23.25, W);
    s.run(3.4, fwd);
    expect(s.player.pos.y).toBeGreaterThan(3.5);
  });
  it('sneaking will not step off a roof', async () => {
    const s = await makeSim();
    s.at(-14, 3.3, 6, E).run(0.05, { sneak: true });
    s.run(4, fwd);
    expect(s.player.pos.y).toBeGreaterThan(3.1);
    expect(s.player.sneaking).toBe(true);
  });
});

describe('things Jake hit', () => {
  it('can get on and off every market stall, in any direction', async () => {
    const s = await makeSim();
    for (const [x, z] of [[-6, -4], [-6, 1], [6, -4], [6, 4]]) for (const [yaw, off] of [[N, 0.85], [Math.PI, -0.85]]) for (const press of [{}, { jump: true }, { act: true }]) {
      s.at(x, 0, z + off, yaw).run(1.4, { act: true });
      expect(s.player.pos.y, 'on the counter').toBeGreaterThan(0.9);
      expect(s.until(() => s.player.pos.y < 0.1 && s.player.state === 'ground', 4, { y: 1, ...press }), `off stall ${x},${z}`).toBe(true);
      s.run(0.3);
      expect(s.player.sneaking, 'stands up by itself').toBe(false);
    }
  });
  it('sprints in first person', async () => {
    const s = await makeSim();
    s.at(0, 0, 29, N).run(1, { y: 1, run: true, first: true });
    expect(Math.hypot(s.player.vel.x, s.player.vel.z)).toBeCloseTo(5.8, 1);
  });
  it('sneaking still steps off a crate but not a roof', async () => {
    const s = await makeSim();
    s.at(2.3, 1.1, 27, W).run(0.05, { sneak: true });
    s.run(2, { y: 1 });
    expect(s.player.pos.y).toBeLessThan(0.1);
  });
});

describe('parkour', () => {
  it('vaults the churchyard wall at a run', async () => {
    const s = await makeSim();
    s.at(9.5, 0, -6, E);
    expect(s.until(() => s.player.pos.x > 12.1, 2, run)).toBe(true);
    s.run(0.9, { ...run, act: true });
    expect(s.player.pos.x).toBeGreaterThan(13.6);
    expect(s.player.pos.y).toBeLessThan(0.2);
  });
  it('climbs crate then low roof, and gets back down by hanging', async () => {
    const s = await makeSim();
    s.at(-10.4, 0, 4, W);
    s.run(1, { act: true });
    expect(s.player.pos.y).toBeCloseTo(1.1, 1);
    s.run(1.9, { act: true });
    expect(s.player.pos.y).toBeCloseTo(3.2, 1);
    s.at(-12.1, 3.3, 8, E).run(1, { act: true });
    expect(s.player.state).toBe('hang');
    s.run(1, { sneak: true });
    expect(s.player.pos.y).toBeLessThan(0.1);
  });
  it('goes up the main street house by its beam to the roof', async () => {
    const s = await makeSim();
    s.at(-2, 0, 12, W);
    s.run(0.9, { act: true });
    expect(s.player.state).toBe('hang');
    s.run(0.9, { act: true });
    expect(s.player.state).toBe('hang');
    s.run(1.6, { act: true });
    expect(s.player.pos.y).toBeGreaterThan(5.1);
    expect(s.player.state).toBe('ground');
  });
  it('shimmies along a ledge and stops at the end', async () => {
    const s = await makeSim();
    s.at(-2, 0, 12, W).run(0.9, { act: true });
    const z = s.player.pos.z;
    s.run(1, { x: 1 });
    expect(z - s.player.pos.z).toBeGreaterThan(0.8);
    s.run(6, { x: 1 });
    expect(s.player.state).toBe('hang');
    expect(s.player.pos.z).toBeGreaterThan(10);
  });
  it('crosses the main street on the roof beam', async () => {
    const s = await makeSim();
    s.at(-4, 6.2, 14, E);
    s.run(3.2, fwd);
    expect(s.player.pos.x).toBeGreaterThan(3);
    expect(s.player.pos.y).toBeGreaterThan(5);
  });
  it('jumps an alley from roof to roof', async () => {
    const s = await makeSim();
    s.at(18, 7.5, 3, E);
    expect(s.until(() => s.player.pos.x > 20.1, 2, run)).toBe(true);
    s.run(0.1, { ...run, jump: true });
    s.run(1.6, run);
    expect(s.player.pos.x).toBeGreaterThan(21.6);
    expect(s.player.pos.y).toBeGreaterThan(5.5);
  });
  it('leaps from a hanging ledge to the wall behind', async () => {
    const s = await makeSim();
    s.at(21, 0, 5, E).run(0.9, { act: true });
    expect(s.player.state).toBe('hang');
    s.look(W).run(0.1, { jump: true });
    expect(s.player.vel.x).toBeLessThan(-3);
  });
  it('climbs every ladder and vine onto the roof, and back down', async () => {
    const s = await makeSim();
    for (const [i, c] of s.climbs.entries()) {
      const yaw = Math.atan2(c.normal.x, c.normal.z);
      const p = c.origin.clone().addScaledVector(c.normal, 0.6);
      s.at(p.x, 0, p.z, yaw).run(0.4, { act: true });
      expect(s.player.state, `start ${i}`).toBe('climb');
      expect(s.until(() => s.player.pos.y > c.top - 0.2 && s.player.state === 'ground', 14, fwd), `top ${i}`).toBe(true);
      if (c.top > 15) continue;
      s.run(0.4).look(yaw + Math.PI);
      s.player.heading = yaw + Math.PI;
      s.run(1.1, { act: true });
      expect(s.player.state, `down ${i}`).toBe('climb');
      s.look(yaw);
      expect(s.until(() => s.player.state === 'ground' && s.player.pos.y < 0.2, 9, { y: -1 }), `ground ${i}`).toBe(true);
    }
    expect(s.notes).toEqual([]);
  });
  it('reaches the bell tower from the chapel ridge', async () => {
    const s = await makeSim();
    s.at(13.2, 11.6, -20, W);
    s.run(1.2, { act: true });
    expect(s.player.state).toBe('hang');
    s.run(1, { act: true });
    s.run(1.6, { act: true });
    s.run(1);
    expect(s.player.pos.y).toBeGreaterThan(14.9);
  });
});
