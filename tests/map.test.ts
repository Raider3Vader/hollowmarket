import { expect, it } from 'vitest';
import { compileMap } from '../src/maps/compile';
import { hollowmarket } from '../src/maps/hollowmarket';

/** Two flat faces in exactly the same place flicker against each other. */
it('no two pieces share a visible face', () => {
  const boxes = compileMap(hollowmarket).solids.flatMap((s) => (s.kind === 'box' && s.visible && !s.yaw ? [s] : []));
  const bad: string[] = [];
  for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
    const a = boxes[i], b = boxes[j];
    // Same material means the same picture in the same place, which cannot be seen.
    if (a.mat === b.mat && a.mat !== 'wood' && a.mat !== 'timber') continue;
    for (const [n, u, v] of [['x', 'y', 'z'], ['y', 'x', 'z'], ['z', 'x', 'y']] as const) for (const s of [-1, 1]) {
      if (n === 'y' && s < 0) continue;
      if (Math.abs(a.center[n] + s * a.half[n] - b.center[n] - s * b.half[n]) > 0.004) continue;
      const lap = (k: 'x' | 'y' | 'z') => Math.min(a.center[k] + a.half[k], b.center[k] + b.half[k]) - Math.max(a.center[k] - a.half[k], b.center[k] - b.half[k]);
      if (lap(u) > 0.02 && lap(v) > 0.02) bad.push(`${a.mat}/${b.mat} ${n}${s} at ${a.center.toArray().map((q) => q.toFixed(1))} and ${b.center.toArray().map((q) => q.toFixed(1))}`);
    }
  }
  expect(bad).toEqual([]);
});
