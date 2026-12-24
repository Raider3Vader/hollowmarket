import type { BoxDef, MapDef } from './types';

const crate = (x: number, z: number, s = 1.1, y = 0, yaw = 0, mat: BoxDef['mat'] = 'wood'): BoxDef => ({ at: [x, y, z], size: [s, s, s], mat, yaw });
const chimney = (x: number, z: number, y: number, h: number, mat: BoxDef['mat'] = 'stone'): BoxDef => ({ at: [x, y, z], size: [0.8, h, 0.8], mat });

const stall = (x: number, z: number): BoxDef[] => [
  { at: [x, 0, z], size: [2.4, 0.95, 0.8], mat: 'wood' },
  { at: [x, 2.3, z], size: [3, 0.14, 2.2], mat: 'wood' },
  ...[[-1.35, -0.95], [1.35, -0.95], [-1.35, 0.95], [1.35, 0.95]].map(
    ([dx, dz]): BoxDef => ({ at: [x + dx, 0, z + dz], size: [0.12, 2.3, 0.12], mat: 'timber', noGrab: true })),
];

const grave = (x: number, z: number, yaw: number): BoxDef => ({ at: [x, 0, z], size: [0.6, 0.9, 0.18], mat: 'stone', yaw });

/** The town wall, with an unseen barrier above so nobody can leave the map. */
const townWall = (): BoxDef[] => {
  const out: BoxDef[] = [];
  for (const [x, z, w, d] of [[0, -34, 70, 2], [0, 34, 70, 2], [-34, 0, 2, 70], [34, 0, 2, 70]]) {
    out.push({ at: [x, 0, z], size: [w, 11, d], mat: z > 0 ? 'concrete' : 'stone', noGrab: true, face: z > 0 ? { side: 'n', kind: 'wall' } : undefined });
    out.push({ at: [x, 11, z], size: [w, 30, d], mat: 'stone', noGrab: true, hidden: true });
  }
  return out;
};

export const hollowmarket: MapDef = {
  id: 'hollowmarket',
  name: 'The market quarter',
  spawn: { at: [0, 0, 29], yaw: 0 },
  extent: 33,
  sky: { top: '#59636c', horizon: '#a3a7a5', fog: '#8d9393', fogDensity: 0.0135, sun: '#f3eee6', sunDir: [-0.55, 0.75, 0.42] },

  houses: [
    // South-west: tight alleys (1.6 m and 1.2 m) behind the main street.
    { id: 'S1', x: [-10, -3], z: [10, 17], h: 5.2, roof: 'z', brutal: true },
    { id: 'S2', x: [-10, -3], z: [19, 29], h: 4.6, roof: 'z', brutal: true },
    { id: 'S3', x: [-20, -11.6], z: [12, 20], h: 5.4, roof: 'x', overhang: 0.15 },
    { id: 'S4', x: [-20, -11.6], z: [21.2, 29], h: 4.2, roof: 'x', overhang: 0.15 },
    { id: 'S5', x: [-30, -22], z: [4, 14], h: 6, roof: 'z' },
    { id: 'S6', x: [-30, -22], z: [16, 29], h: 4.8, roof: 'z' },
    { id: 'S7', x: [-20, -12], z: [2, 10], h: 3.2, roof: 'flat', wall: 'stone' },
    // South-east: the tavern and its yard.
    { id: 'E1', x: [3, 13], z: [10, 19], h: 5.2, roof: 'z', brutal: true },
    { id: 'E2', x: [3, 11], z: [21, 29], h: 4.8, roof: 'x', brutal: true },
    { id: 'E4', x: [15, 24], z: [10, 18], h: 5.6, roof: 'z' },
    { id: 'E5', x: [13, 22], z: [21, 29], h: 4.4, roof: 'z' },
    { id: 'E6', x: [26, 30], z: [10, 29], h: 3.4, roof: 'flat', wall: 'stone' },
    // East: merchant houses.
    { id: 'M1', x: [12, 20], z: [-2, 7], h: 5.6, roof: 'z' },
    { id: 'M2', x: [22, 30], z: [-2, 8], h: 6.2, roof: 'z' },
    // North-east: chapel, side aisle and bell tower.
    { id: 'nave', x: [12, 28], z: [-26, -14], h: 7, roof: 'x', wall: 'stone' },
    { id: 'aisle', x: [13, 27], z: [-14, -11.5], h: 3.4, roof: 'flat', wall: 'stone' },
    { id: 'tower', x: [6, 12], z: [-23, -17], h: 15, roof: 'flat', wall: 'stone' },
    // North-west: houses around the lane.
    { id: 'N1', x: [-19, -10], z: [-12, -3], h: 5.4, roof: 'x' },
    { id: 'N2', x: [-30, -21], z: [-12, -3], h: 4.8, roof: 'z' },
    { id: 'N3', x: [-19, -10], z: [-21, -14], h: 6.4, roof: 'z' },
    { id: 'N4', x: [-30, -21], z: [-21, -14], h: 5.2, roof: 'z' },
    { id: 'N5', x: [-30, -12], z: [-30, -24], h: 4, roof: 'flat', wall: 'stone' },
    { id: 'N6', x: [-8, 4], z: [-30, -25], h: 5.2, roof: 'x' },
    { id: 'N7', x: [-7, 1], z: [-20, -11], h: 5, roof: 'z' },
  ],

  climbs: [
    { house: 'M1', side: 'w', at: 3, kind: 'vine', width: 1.8 },
    { house: 'S3', side: 'n', at: -16, kind: 'vine', width: 1.8 },
    { house: 'N1', side: 'n', at: -13, kind: 'vine', width: 1.6 },
    { house: 'N7', side: 'e', at: -14, kind: 'vine', width: 1.8 },
    { house: 'nave', side: 'n', at: 20, kind: 'vine', width: 2 },
    { house: 'E2', side: 'n', at: 8, kind: 'ladder' },
    { house: 'S6', side: 'e', at: 25, kind: 'ladder' },
    { house: 'N3', side: 'w', at: -17.5, kind: 'ladder' },
    { house: 'E4', side: 'e', at: 13, kind: 'ladder' },
    { house: 'tower', side: 'w', at: -20, kind: 'ladder', top: 15.9 },
  ],

  trims: [
    { house: 'S1', side: 'e', y: 2.75 },
    { house: 'E1', side: 'w', y: 2.75 },
    { house: 'S2', side: 'e', y: 2.4 },
    { house: 'N1', side: 's', y: 2.9, from: -14.5, to: -10 },
    { house: 'M2', side: 'w', y: 2.4 },
    { house: 'M2', side: 'w', y: 4.3 },
    { house: 'nave', side: 's', y: 5.3, from: 14, to: 26 },
    { house: 'tower', side: 'e', y: 13.5 },
  ],

  stairs: [{ x: [-28, -21.6], z: [-24, -22.5], h: 4, up: 'w' }],

  // The main street, from the gate to the market, and the alleys off it.
  paving: [[-3, 10, 3, 33], [-10, 17, -3, 19], [3, 19, 13, 21], [-12, 29, -3, 33], [3, 29, 13, 33]],
  lines: [[-1.9, 11, -1.9, 32], [0, 30.9, 0, 32.6]],

  boxes: [
    ...townWall(),
    // Main gate, shut.
    { at: [0, 0, 32.95], size: [4.4, 4.2, 0.2], mat: 'steel', noGrab: true, face: { side: 'n', kind: 'gate' } },

    { at: [-29, 0, -23.25], size: [2, 4, 1.5], mat: 'stone' }, // landing at the top of the stairs

    // Ways across at roof height.
    { at: [0, 4.95, 14], size: [5.4, 0.25, 0.4], mat: 'edge' },
    { at: [-16.2, 2.7, -0.5], size: [1.6, 0.5, 5], mat: 'stone' },
    { at: [14, 2.7, 14.5], size: [2, 2.5, 3], mat: 'plaster' },
    { at: [23.85, 3.25, 25], size: [3.7, 0.15, 0.6], mat: 'wood' },
    { at: [-9.85, 3.85, -25.7], size: [3.7, 0.15, 0.6], mat: 'wood' },

    // Market square: stalls, well, cross on steps.
    ...stall(-6, -4), ...stall(-6, 1), ...stall(6, -4), ...stall(6, 4),
    { at: [0, 0, 1], size: [3.6, 0.3, 3.6], mat: 'stone' },
    { at: [0, 0.3, 1], size: [2.2, 0.3, 2.2], mat: 'stone' },
    { at: [0, 0.6, 1], size: [0.45, 3.2, 0.45], mat: 'stone', noGrab: true },
    { at: [0, 0, -6], size: [1.7, 0.85, 1.7], mat: 'stone' },

    // Churchyard.
    { at: [13, 0, -7.6], size: [0.35, 1, 7.2], mat: 'stone' },
    { at: [17, 0, -4], size: [8.35, 1, 0.35], mat: 'stone' },
    { at: [26, 0, -4], size: [5, 1, 0.35], mat: 'stone' },
    grave(16, -8.5, 4), grave(18, -8.3, -6), grave(20.2, -8.6, 2), grave(16.6, -6.2, 8), grave(19, -6, -3), grave(25, -7.5, 5),

    // Crates and carts: steps up, and things to vault.
    crate(-11.4, 4), crate(-11.4, 5.15, 0.8),
    crate(24.8, 20), crate(24.9, 21.2, 0.8, 0, 12),
    crate(-4, -10.3), crate(14, -10.8),
    crate(-2.2, 24, 0.9, 0, 10, 'steel'), crate(2.3, 27, 1, 0, 0, 'steel'), crate(2.35, 25.9, 0.7, 0, 0, 'steel'),
    crate(-20.5, -22, 0.9), crate(8, -13, 1.1, 0, 20), crate(9.2, -13.2, 0.8, 0, -8),
    { at: [1.4, 0, 19.5], size: [1.3, 0.8, 2.6], mat: 'steel', yaw: 14 },
    { at: [-24, 0, 0], size: [2.6, 0.8, 1.3], mat: 'wood', yaw: -9 },

    // Chimneys.
    chimney(-8, 12.5, 5, 3.4, 'slab'), chimney(-5, 26, 4.5, 3.2, 'slab'), chimney(-17.5, 14, 5.3, 3.4),
    chimney(-27.5, 9, 6, 3.6), chimney(10.5, 12, 5.2, 3.6, 'slab'), chimney(17, 16, 5.6, 3.4),
    chimney(27, 26, 3, 1.9), chimney(18, 0, 5.6, 3.4), chimney(-12, -10, 5.4, 3), chimney(-16.5, -16, 6.4, 3.2),
    chimney(-15, -28.5, 3.8, 1.9),

    // Bell tower: parapet and pavilion roof.
    { at: [9, 15, -22.95], size: [6.6, 0.9, 0.3], mat: 'stone' },
    { at: [9, 15, -17.05], size: [6.6, 0.9, 0.3], mat: 'stone' },
    { at: [5.85, 15, -20], size: [0.3, 0.9, 5.6], mat: 'stone' },
    { at: [12.15, 15, -20], size: [0.3, 0.9, 5.6], mat: 'stone' },
    ...[[7, -21.8], [11, -21.8], [7, -18.2], [11, -18.2]].map(
      ([x, z]): BoxDef => ({ at: [x, 15, z], size: [0.35, 3.4, 0.35], mat: 'timber', noGrab: true })),
    { at: [9, 18.4, -20], size: [5.4, 0.3, 5.2], mat: 'roof', noGrab: true },
    { at: [9, 17.1, -20], size: [0.9, 0.9, 0.9], mat: 'timber', noGrab: true },
  ],
};
