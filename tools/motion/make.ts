import { gait, readBvh } from './convert';

/** Which recordings the game uses, and which seconds of each. */
const USED = { walk: ['07_01', 0, 9], jog: ['35_17', 0, 9], run: ['16_45', 0, 9], sneak: ['17_03', 0, 3.6] } as const;
export function make(read: (f: string) => string) {
  const out: Record<string, object> = {};
  for (const [name, [file, from, to]] of Object.entries(USED)) {
    const g = gait(readBvh(read(file)), from, to);
    out[name] = { stride: +g.stride.toFixed(3), speed: +g.speed.toFixed(3), frames: g.frames.map((f) => f.map((v) => +v.toFixed(3))) };
  }
  return JSON.stringify(out);
}
