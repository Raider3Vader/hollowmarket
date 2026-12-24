import { BufferAttribute, BufferGeometry, Vector3 } from 'three';
import type { Side } from '../maps/types';
import { SIDE_NORMAL } from '../maps/compile';

/** The new look: raw concrete, folded like the mask, with thin white light in
 *  the folds. Everything is cut INTO the wall, so what you bump into, climb and
 *  hang from is exactly the flat wall the movement code knows. */
export type BrutalSkin = 'concrete' | 'slab' | 'steel' | 'light' | 'dark' | 'glare';
type Add = (skin: BrutalSkin, g: BufferGeometry) => void;
/** Along the wall, up, and how deep into it. */
type P = [number, number, number];

export interface Face {
  side: Side;
  /** Where the wall stands on its own axis, and its two ends. */
  at: number; lo: number; hi: number; h: number;
  seed: number;
  /** Bay width. */
  bay: number;
  door: boolean;
  /** A shelf or beam at this height splits lower from upper. */
  split: number;
  covered(a: number, y: number, w: number, h: number): boolean;
}

/** Flat polygon as a fan from its first corner, turned to face out of the wall. */
export function polygon(pts: Vector3[], out: Vector3, uv?: number[]): BufferGeometry {
  const n = new Vector3();
  for (let i = 1; i + 1 < pts.length; i++) n.add(pts[i].clone().sub(pts[0]).cross(pts[i + 1].clone().sub(pts[0])));
  const flip = n.dot(out) < 0, pos: number[] = [], tex: number[] = [];
  for (let i = 1; i + 1 < pts.length; i++) for (const k of flip ? [0, i + 1, i] : [0, i, i + 1]) { pos.push(...pts[k].toArray()); tex.push(uv ? uv[k] : 0, 0); }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('uv', new BufferAttribute(new Float32Array(tex), 2));
  g.computeVertexNormals();
  return g;
}

export function facade(add: Add, f: Face) {
  const [nx, nz] = SIDE_NORMAL[f.side], out = new Vector3(nx, 0, nz);
  const w = ([a, y, d]: P) => (nx ? new Vector3(f.at - nx * d, y, a) : new Vector3(a, y, f.at - nz * d));
  const draw = (skin: BrutalSkin, ...p: P[]) => add(skin, polygon(p.map(w), out));
  /** Light spilling over a face: 1 at the lamp, 0 where it has faded. */
  const glare = (...p: [...P, number][]) => add('glare', polygon(p.map(([a, y, d]) => w([a, y, d - 0.004])), out, p.map((q) => q[3])));
  let s = f.seed * 7919 + 17;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);

  const flat = (a0: number, a1: number, y0: number, y1: number, skin: BrutalSkin = 'concrete') => draw(skin, [a0, y0, 0], [a1, y0, 0], [a1, y1, 0], [a0, y1, 0]);
  /** Four slopes meeting at a point inside the wall. */
  const fold = (a0: number, a1: number, y0: number, y1: number, deep: number) => {
    const m = 0.09, c: P = [a0 + (a1 - a0) * (0.25 + rnd() * 0.5), y0 + (y1 - y0) * (0.25 + rnd() * 0.5), deep];
    const [l, r, b, t] = [a0 + m, a1 - m, y0 + m, y1 - m];
    flat(a0, a1, y0, b); flat(a0, a1, t, y1); flat(a0, l, b, t); flat(r, a1, b, t);
    draw('concrete', [l, b, 0], [r, b, 0], c); draw('concrete', [r, b, 0], [r, t, 0], c);
    draw('concrete', [r, t, 0], [l, t, 0], c); draw('concrete', [l, t, 0], [l, b, 0], c);
  };
  /** A whole panel folded back to a leaning crease, with a line of light, or
   *  of dark, at the bottom of it. */
  const crease = (a0: number, a1: number, y0: number, y1: number, lit: boolean) => {
    const wide = a1 - a0, m = 0.1, l = a0 + m, r = a1 - m, b = y0 + m, t = y1 - m, deep = Math.min(0.75, wide * 0.17), k = rnd() < 0.5 ? 1 : -1, c = (a0 + a1) / 2 + k * wide * (0.08 + rnd() * 0.12);
    const lean = k * wide * 0.1, cut = Math.min(0.5, (y1 - y0) * 0.16), lo: P = [c + lean, b + cut, deep], hi: P = [c - lean, t - cut * 1.6, deep];
    flat(a0, a1, y0, b); flat(a0, a1, t, y1); flat(a0, l, b, t); flat(r, a1, b, t);
    const L: P[] = [[l, b, 0], lo, hi, [l, t, 0]], R: P[] = [[r, b, 0], lo, hi, [r, t, 0]];
    for (const q of [L, R]) { draw('concrete', q[0], q[1], q[2]); draw('concrete', q[0], q[2], q[3]); if (lit) { glare([...q[0], 0], [...q[1], 1], [...q[2], 1]); glare([...q[0], 0], [...q[2], 1], [...q[3], 0]); } }
    draw('concrete', [l, b, 0], [r, b, 0], lo); draw('concrete', [l, t, 0], [r, t, 0], hi);
    if (lit) { glare([l, b, 0, 0], [r, b, 0, 0], [...lo, 1]); glare([l, t, 0, 0], [r, t, 0, 0], [...hi, 1]); }
    const x = lit ? 0.024 : 0.04, z = deep - (lit ? 0.03 : 0.045);
    draw(lit ? 'light' : 'dark', [lo[0] - x, lo[1], z], [lo[0] + x, lo[1], z], [hi[0] + x, hi[1], z], [hi[0] - x, hi[1], z]);
  };
  /** A leaning, cut-cornered doorway with a slab of steel at the back. */
  const doorway = (a0: number, a1: number, top: number) => {
    const c = (a0 + a1) / 2, k = rnd() < 0.5 ? 1 : -1, deep = 0.36, cut = 0.5;
    const O: P[] = [[c - 0.85, 0, 0], [c - 0.85, 2.36 - (k < 0 ? cut : 0), 0], [c + 0.85, 2.36 - (k > 0 ? cut : 0), 0], [c + 0.85, 0, 0]];
    const I: P[] = [[c - 0.52, 0, deep], [c - 0.52, 2.08 - (k < 0 ? 0.3 : 0), deep], [c + 0.52, 2.08 - (k > 0 ? 0.3 : 0), deep], [c + 0.52, 0, deep]];
    draw('concrete', [a0, 0, 0], O[0], O[1], [a0, top, 0]); draw('concrete', [a1, 0, 0], O[3], O[2], [a1, top, 0]);
    draw('concrete', [a0, top, 0], O[1], O[2], [a1, top, 0]);
    for (let i = 0; i < 3; i++) draw(i === 1 ? 'concrete' : 'slab', O[i], O[i + 1], I[i + 1], I[i]);
    draw('steel', ...I);
    const floor: P[] = [[O[0][0], 0.014, 0], [O[3][0], 0.014, 0], [I[3][0], 0.014, deep], [I[0][0], 0.014, deep]];
    add('steel', polygon(floor.map(w), new Vector3(0, 1, 0)));
    // The broken white line, as on the mask.
    const x = c - k * 0.3, z = deep - 0.02;
    for (const [b, t] of [[0.25, 1.15], [1.24, 1.5], [1.59, 1.72]]) draw('light', [x - 0.014, b, z], [x + 0.014, b, z], [x + 0.014, t, z], [x - 0.014, t, z]);
    glare([I[0][0], 0, deep, 0.25], [I[1][0], I[1][1], deep, 0.1], [I[2][0], I[2][1], deep, 0.1], [I[3][0], 0, deep, 0.25]);
  };

  const len = f.hi - f.lo, n = Math.max(1, Math.round(len / f.bay)), gap = len / n, door = f.door ? f.seed % n : -1, plinth = 0.55;
  const bands = f.split > 0 && f.split < f.h - 0.8 ? [[plinth, f.split - 0.22], [f.split, f.h]] : [[plinth, f.h]];
  if (bands.length > 1) flat(f.lo, f.hi, f.split - 0.22, f.split);
  let lamp = f.seed % 3;
  for (let k = 0; k < n; k++) {
    const a0 = f.lo + gap * k, a1 = a0 + gap, mid = (a0 + a1) / 2, doored = k === door && gap > 1.9 && !f.covered(mid, 1.2, 1.8, 2.3);
    if (!doored) flat(a0, a1, 0, plinth, 'slab');
    bands.forEach(([y0, y1], b) => {
      if (b === 0 && doored) return doorway(a0, a1, bands[0][1]);
      if (f.covered(mid, (y0 + y1) / 2, gap, y1 - y0) || y1 - y0 < 1) return flat(a0, a1, y0, y1);
      if ((k + b + f.seed) % 2) crease(a0, a1, y0, y1, lamp++ % 3 === 0); else fold(a0, a1, y0, y1, gap * (0.1 + rnd() * 0.06));
    });
  }
}

/** A gate folded like the mask: two leaves, a centre ridge, a broken line of light. */
export function gate(add: Add, side: Side, at: number, c: number, w: number, h: number) {
  const [nx, nz] = SIDE_NORMAL[side], out = new Vector3(nx, 0, nz);
  const p = (a: number, y: number, d: number) => (nx ? new Vector3(at + nx * d, y, c + a) : new Vector3(c + a, y, at + nz * d));
  const draw = (skin: BrutalSkin, ...q: Vector3[]) => add(skin, polygon(q, out));
  const W = w / 2, brow = h * 0.62;
  for (const k of [-1, 1]) {
    const A = p(k * W, 0, 0.02), B = p(k * W, h - 0.7, 0.02), C = p(k * W * 0.55, h, 0.02), D = p(k * 0.05, h, 0.06), E = p(k * 0.05, 0, 0.06), F = p(k * W * 0.55, brow, 0.15), G = p(k * W * 0.4, 0.5, 0.13);
    for (const t of [[A, B, F], [B, C, F], [C, D, F], [D, E, F], [E, G, F], [A, G, F], [A, E, G]]) draw('steel', ...t);
  }
  draw('dark', p(-0.05, 0, 0.05), p(0.05, 0, 0.05), p(0.05, h, 0.05), p(-0.05, h, 0.05));
  for (const [b, t] of [[0.5, 2.1], [2.25, 2.7], [2.85, 3.05], [3.2, 3.9]]) if (t < h) draw('light', p(-0.022, b, 0.07), p(0.022, b, 0.07), p(0.022, t, 0.07), p(-0.022, t, 0.07));
}

/** A block with its top edges cut off at a slant. */
export function block(half: Vector3, cut: number): BufferGeometry[] {
  const { x, y, z } = half, c = Math.min(cut, x * 0.4, y * 0.4, z * 0.4), t = y - c, mid = new Vector3();
  const low = [[-x, -z], [x, -z], [x, z], [-x, z]].map(([a, b]) => new Vector3(a, -y, b)), ring = low.map((v) => v.clone().setY(t));
  const top = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => new Vector3(a * (x - c), y, b * (z - c)));
  const face = (...p: Vector3[]) => polygon(p, p.reduce((m, v) => m.add(v), new Vector3()).divideScalar(p.length).sub(mid));
  const out = [face(...top)];
  for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; out.push(face(low[i], low[j], ring[j], ring[i]), face(ring[i], ring[j], top[j], top[i])); }
  return out;
}
