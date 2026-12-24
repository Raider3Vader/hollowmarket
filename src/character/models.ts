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
  color: string;
}
/** Bodies and clothes are made by tools/people; the moving cape is added here. */
export interface Model { id: string; name: string; note: string; panels: Panel[] }

/** Top edge of a cape: an arc round the back of the shoulders. */
const yoke = (from: number, to: number, r = 0.235, y = 1.405, deep = 0.135) => (u: number): V3 => {
  const a = from + (to - from) * u;
  return [Math.sin(a) * r, y - 0.035 * Math.abs(Math.sin(a)) ** 3, 0.02 + Math.cos(a) * deep];
};

export const MODELS: Model[] = [
  { id: 'vesper', name: 'Vesper', note: 'Long cape, deep hood and a face wrap. The closest match to your handoff.',
    panels: [{ bone: 'chest', cols: 15, rows: 15, top: yoke(-1.25, 1.25, 0.21), gap: 0.01, length: () => 1.08, flare: 1.5, color: '#2c2e35' }] },
  { id: 'rook', name: 'Rook', note: 'Bare face, leather vest with crossed straps, one armoured shoulder and a short cape. Quick and light.',
    panels: [{ bone: 'chest', cols: 12, rows: 9, top: yoke(-1.15, 1.15, 0.232, 1.425, 0.158), gap: 0.022, length: () => 0.62, flare: 1.4, color: '#33353b' }] },
  { id: 'shade', name: 'Shade', note: 'Only the eyes show. Long split leather coat with no cape, so you see every step and climb.',
    panels: [-1, 1].map((s): Panel => ({
      bone: 'hips', cols: 9, rows: 11, flare: 1.35, gap: 0.022, color: '#352d2a', length: () => 0.7,
      top: (u) => { const a = s * (0.04 + (s > 0 ? u : 1 - u) * 2.45); return [Math.sin(a) * 0.205, 1.008, 0.005 + Math.cos(a) * 0.178]; },
    })) },
];
