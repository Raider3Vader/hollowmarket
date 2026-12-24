import data from './clips.json';
import type { Pose } from './rig';

/** Strides recorded from real people, looped and evened out (see tools/motion). */
export type ClipName = 'walk' | 'jog' | 'run' | 'sneak';
interface Clip { stride: number; speed: number; frames: number[][] }
export const CLIPS = data as Record<ClipName, Clip>;

/** Mix recordings by weight at one moment of the stride (0 is the left foot landing). */
export function sample(mix: Partial<Record<ClipName, number>>, phase: number): number[] {
  const out = new Array<number>(39).fill(0);
  for (const [name, w] of Object.entries(mix) as [ClipName, number][]) {
    if (w <= 0) continue;
    const f = CLIPS[name].frames, x = (phase - Math.floor(phase)) * f.length, i = Math.floor(x) % f.length, u = x - Math.floor(x), a = f[i], b = f[(i + 1) % f.length];
    for (let c = 0; c < 39; c++) out[c] += w * (a[c] + (b[c] - a[c]) * u);
  }
  return out;
}
export function unpack(a: number[], p: Pose) {
  [p.hip, p.hipTurn, p.chestTurn, p.headTurn, p.hand[0], p.hand[1], p.elbow[0], p.elbow[1], p.foot[0], p.foot[1], p.knee[0], p.knee[1], p.footPitch].forEach((v, i) => v.fromArray(a, i * 3));
  return p;
}
