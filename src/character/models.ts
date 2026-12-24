export type V3 = [number, number, number];
export interface Panel {
  /** Follows the chest (capes) or the hips (coat tails). */
  bone: 'chest' | 'hips';
  cols: number;
  rows: number;
  /** Top edge, from u = 0 to 1, in the modelled pose. */
  top: (u: number) => V3;
  length: (u: number) => number;
  /** How far the hem spreads, as a share of the top width. */
  flare: number;
  /** Sits this far outside another layer. */
  over?: number;
  /** Extra room for bulky clothes underneath. */
  gap?: number;
  /** How deep the soft pleats are, 1 by default. */
  pleat?: number;
  /** How strongly it resists bending, 1 by default. */
  stiff?: number;
  /** The left arm hangs inside it. */
  sleeve?: boolean;
  /** Pairs of white bars just above the hem, at these places along it. */
  bars?: number[];
  color: string;
}
/** Bodies and clothes are made by tools/people; the moving cape is added here. */
export interface Model { id: string; name: string; note: string; panels: Panel[] }

/** A point on an oval round the body: 0 is the back, minus is the left, PI the front. */
const oval = (a: number, wide: number, deep: number, y: number, z = 0.01): V3 => [Math.sin(a) * wide, y, z + Math.cos(a) * deep];
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

export const MODELS: Model[] = [
  { id: 'vesper', name: 'Vesper', note: 'Folded black mask, plain long coat, and a one-sided cape cut on the slant.',
    panels: [
      // The cape runs from the breastbone round the left shoulder to the right shoulder blade.
      // It is cut to a point at each end and rides high on the left. Its front edge tucks under the hood.
      { bone: 'chest', cols: 23, rows: 14, flare: 1.42, gap: 0.03, pleat: 0.25, stiff: 3, sleeve: true, bars: [0.31, 0.62], color: '#333232',
        top: (u) => { const a = mix(-3.05, 1.2, u), s = Math.abs(Math.sin(a)), under = Math.min(1, Math.max(0, a / 0.9)); return oval(a, mix(0.232, 0.238, under), mix(0.144, 0.158, under), 1.42 - 0.04 * s ** 3, 0.012); },
        length: (u) => (u < 0.45 ? mix(1.1, 0.78, u / 0.45) : mix(0.78, 1.08, (u - 0.45) / 0.55)) },
      ...[-1, 1].map((s): Panel => ({
        bone: 'hips', cols: 11, rows: 10, flare: 1.22, gap: -0.02, pleat: 0.2, stiff: 1.2, color: '#333232', length: () => 0.56,
        top: (u) => oval(s * mix(0.03, 3.22, s > 0 ? u : 1 - u), 0.19, 0.152, 1.015),
      })),
    ] },
];
