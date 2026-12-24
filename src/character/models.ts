import { armDir, B, J } from './rig';
import { ball, cone, type Layer, type Prim, type V3 } from './sdf';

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
  color: string;
}
export interface Model { id: string; name: string; note: string; layers: Layer[]; panels: Panel[]; eyes: string }

const S = [0, 1], sg = (i: number) => (i ? 1 : -1);
const lerp = (a: V3, b: V3, t: number): V3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];

interface Build { shoulder: number; chest: number; waist: number; limb: number }

function torso(b: Build): Prim[] {
  return [
    ball([0, 0.97, 0.008], 0.15, B.hips, [1, 0.82, 0.76]),
    cone([0, 1.02, 0], [0, 1.16, 0], 0.13 * b.waist, 0.132 * b.waist, B.spine, [1, 1, 0.76]),
    ball([0, 1.29, 0.004], 0.17 * b.chest, B.chest, [1, 0.98, 0.72]),
    ...S.map((i) => cone([sg(i) * 0.05, 1.42, 0.012], [sg(i) * 0.165 * b.shoulder, 1.4, 0.006], 0.058, 0.062, B.chest)),
    ...S.map((i) => ball([sg(i) * 0.07, 0.95, 0.045], 0.088, B.hips)),
  ];
}
const thighs = (b: Build): Prim[] => S.map((i) => cone(J.hip[i], J.knee[i], 0.095 * b.limb, 0.066 * b.limb, B.thigh[i]));
const shins = (b: Build): Prim[] => S.flatMap((i) => [
  cone(J.knee[i], add(J.ankle[i], [0, 0.03, 0]), 0.062 * b.limb, 0.042 * b.limb, B.shin[i]),
  cone(add(J.knee[i], [0, -0.09, 0.018]), add(J.knee[i], [0, -0.2, 0.012]), 0.05 * b.limb, 0.042 * b.limb, B.shin[i]),
]);
const upperArms = (b: Build, to = 1): Prim[] => S.map((i) => cone(J.shoulder[i], lerp(J.shoulder[i], J.elbow[i], to), 0.058 * b.limb, (0.058 - 0.014 * to) * b.limb, B.arm[i]));
const foreArms = (b: Build, from = 0): Prim[] => S.map((i) => cone(lerp(J.elbow[i], J.wrist[i], from), J.wrist[i], (0.045 - from * 0.013) * b.limb, 0.03 * b.limb, B.fore[i]));

function gloves(color: string): Layer[] {
  return S.map((i): Layer => {
    const d = armDir(i), w = J.wrist[i], palm: V3 = [-sg(i) * -d[1], Math.abs(d[0]) * -1, 0];
    const at = (along: number, wide: number, curl: number): V3 => [w[0] + d[0] * along + palm[0] * curl, w[1] + d[1] * along + palm[1] * curl, w[2] + wide];
    const prims: Prim[] = [cone(at(-0.03, 0, 0), at(0.02, 0, 0), 0.03, 0.027, B.hand[i]), cone(at(0.03, 0.012, 0), at(0.075, 0.014, 0.004), 0.021, 0.018, B.hand[i]), cone(at(0.03, -0.018, 0), at(0.078, -0.018, 0.004), 0.021, 0.018, B.hand[i])];
    for (let f = 0; f < 4; f++) {
      const z = -0.03 + f * 0.0205, long = [0.036, 0.042, 0.039, 0.03][f];
      prims.push(cone(at(0.078, z, 0.004), at(0.078 + long, z, 0.012), 0.0115, 0.0105, B.hand[i]), cone(at(0.078 + long, z, 0.012), at(0.078 + long * 1.7, z, 0.032), 0.0105, 0.009, B.hand[i]));
    }
    prims.push(cone(at(0.02, -0.024, 0.008), at(0.055, -0.052, 0.022), 0.0145, 0.012, B.hand[i]), cone(at(0.055, -0.052, 0.022), at(0.085, -0.056, 0.032), 0.012, 0.01, B.hand[i]));
    return { prims, k: 0.008, res: 0.0074, color, rough: 0.6 };
  });
}

function boots(b: Build, color: string, top = 0.3): Layer {
  return {
    prims: S.flatMap((i) => {
      const x = J.ankle[i][0], cuff = lerp(J.knee[i], J.ankle[i], top);
      return [
        cone(cuff, add(J.ankle[i], [0, 0.03, 0]), 0.064 * b.limb, 0.05, B.shin[i]),
        cone([x, 0.075, 0.012], [x, 0.045, 0.03], 0.047, 0.044, B.foot[i]),
        cone([x, 0.052, 0.02], [x + sg(i) * 0.008, 0.038, -0.125], 0.046, 0.04, B.foot[i], [1, 0.95, 1]),
        cone([x + sg(i) * 0.008, 0.038, -0.125], [x + sg(i) * 0.004, 0.034, -0.165], 0.04, 0.032, B.foot[i], [1.05, 0.9, 1]),
      ];
    }),
    k: 0.03, res: 0.0125, color, rough: 0.72,
  };
}

function face(skin: string, wrap: string, eye: string): Layer[] {
  const skull = [ball([0, 1.645, 0], 0.09, B.head, [0.82, 1.1, 1]), cone([0, 1.585, -0.028], [0, 1.565, -0.045], 0.052, 0.036, B.head)];
  return [
    { prims: [...skull, cone([0, 1.66, -0.086], [0, 1.625, -0.102], 0.011, 0.015, B.head), cone([-0.034, 1.683, -0.078], [0.034, 1.683, -0.078], 0.013, 0.013, B.head)],
      cuts: S.map((i) => ball([sg(i) * 0.031, 1.658, -0.097], 0.016, B.head, [1.25, 0.75, 1])), k: 0.02, res: 0.008, color: skin, rough: 0.72 },
    ...S.map((i): Layer => ({ prims: [ball([sg(i) * 0.031, 1.658, -0.077], 0.0135, B.head)], res: 0.0055, k: 0.004, color: eye, rough: 0.35 })),
    ...S.map((i): Layer => ({ prims: [ball([sg(i) * 0.031, 1.658, -0.0835], 0.0085, B.head)], res: 0.0045, k: 0.004, color: '#15130f', rough: 0.2 })),
    { prims: skull, grow: 0.007, k: 0.02, res: 0.01, color: wrap, rough: 0.95, cloth: 1, slabs: [{ n: [0, 1, 0], d: 1.75, half: 0.071 }] },
    { prims: [...skull, cone([0, 1.63, -0.09], [0, 1.61, -0.1], 0.014, 0.018, B.head), cone([0, 1.44, 0.008], [0, 1.54, 0], 0.062, 0.058, B.chest)], grow: 0.009,
      cuts: [ball([0, 1.752, -0.05], 0.112, B.head, [1.4, 1, 1.4])], k: 0.03, res: 0.0095, color: wrap, rough: 0.95, cloth: 1 },
  ];
}

function hood(color: string, o: { peak: number; deep: number; drape: number }): Layer {
  return {
    prims: [
      ball([0, 1.655, 0.022], 0.138, B.head, [0.9, 1.06, 1.06]),
      cone([0, 1.748, -0.02], [0, 1.722, -0.088 - o.peak], 0.052, 0.026, B.head),
      cone([0, 1.7, 0.09], [0, 1.6, 0.115], 0.06, 0.06, B.head),
      cone([0, 1.525, 0.022], [0, 1.43, 0.018], 0.118, 0.158 + o.drape, B.chest, [1.12, 0.9, 0.8]),
    ],
    cuts: [
      ball([0, 1.645, 0.012], 0.118, B.head, [0.9, 1.08, 1.06]),
      cone([0, 1.648, -0.09], [0, 1.59, -0.2], 0.078 - o.deep, 0.098, B.head, [0.96, 1.16, 1]),
      cone([0, 1.56, -0.13], [0, 1.44, -0.19], 0.04, 0.06, B.chest),
    ],
    cutK: 0.035, k: 0.07, res: 0.0105, color, rough: 0.96, cloth: 1,
  };
}

/** A strap or belt that follows whatever body it is wrapped round. */
const strap = (on: Prim[] | Layer, n: V3, d: number, half: number, color: string, grow = 0.02): Layer => {
  const over = Array.isArray(on) ? null : on;
  const l = Math.hypot(...n), m: V3 = [n[0] / l, n[1] / l, n[2] / l];
  return { prims: over ? over.prims : (on as Prim[]), grow: (over?.grow ?? 0) + grow, shell: 0.02, slabs: [{ n: m, d: d / l, half }], k: over?.k ?? 0.05, res: 0.0095, color, rough: 0.5 };
};
const metal = (prims: Prim[]): Layer => ({ prims, k: 0.004, res: 0.005, color: '#77746b', rough: 0.42, metal: 0.8 });
const pouch = (x: number, y: number, z: number, w = 0.03): Prim => ball([x, y, z], w, B.hips, [1.05, 1.2, 0.75]);

/** A short skirt that swings with the legs. */
const skirt = (b: Build, color: string, low: number, rough = 0.95): Layer => ({
  shell: 0.022,
  prims: [...torso(b).slice(0, 2), ...S.map((i) => cone(add(J.hip[i], [sg(i) * -0.018, 0.02, 0.004]), [sg(i) * 0.082, low, 0.004], 0.1, 0.106, B.thigh[i]))],
  grow: 0.017, k: 0.07, color, rough, cloth: 1,
  slabs: [{ n: [0, 1, 0], d: (1.14 + low) / 2, half: (1.14 - low) / 2 }],
});

const mid: Build = { shoulder: 1, chest: 1, waist: 1, limb: 1 };
const slim: Build = { shoulder: 0.95, chest: 0.94, waist: 0.92, limb: 0.94 };
const broad: Build = { shoulder: 1.07, chest: 1.07, waist: 1.04, limb: 1.05 };

const base = (b: Build, cloth: string, leather: string, grow = 0.012): Layer[] => [
  { prims: [torso(b)[0], ...torso(b).slice(5), ...thighs(b), ...shins(b)], k: 0.035, color: cloth, rough: 0.95, cloth: 1 },
  { prims: [...torso(b).slice(2, 5), ...upperArms(b), ...foreArms(b)], k: 0.035, color: cloth, rough: 0.95, cloth: 1 },
  { prims: torso(b), grow, k: 0.05, color: leather, rough: 0.62, slabs: [{ n: [0, 1, 0], d: 1.16, half: 0.262 }] },
];
const bracers = (b: Build, color: string, from = 0.3): Layer => ({ prims: foreArms(b, from), grow: 0.011, k: 0.02, res: 0.0095, color, rough: 0.52, cuts: S.map((i) => ball(add(J.wrist[i], [armDir(i)[0] * 0.035, armDir(i)[1] * 0.035, 0]), 0.045, B.fore[i])) });
const mantle = (b: Build, color: string, grow: number, reach: number): Layer => ({
  prims: [...torso(b).slice(3, 5), ...upperArms(b, reach), ball([0, 1.33, 0.004], 0.15 * b.chest, B.chest, [1.05, 0.72, 0.8])],
  grow, k: 0.06, res: 0.012, color, rough: 0.96, cloth: 1, cuts: [cone([0, 1.5, -0.12], [0, 1.2, -0.17], 0.02, 0.075, B.chest)],
});

/** Top edge of a cape: an arc round the back of the shoulders. */
const yoke = (from: number, to: number, r = 0.235, y = 1.405) => (u: number): V3 => {
  const a = from + (to - from) * u;
  return [Math.sin(a) * r, y - 0.035 * Math.abs(Math.sin(a)) ** 3, 0.02 + Math.cos(a) * 0.135];
};
const ragged = (u: number) => 0.05 * Math.abs(((u * 6.5) % 1) * 2 - 1);

export const MODELS: Model[] = [
  {
    id: 'vesper', name: 'Vesper', eyes: '#8d857a',
    note: 'Long cape to the calf, deep hood, layered shoulders. The closest match to your handoff.',
    layers: [
      ...base(mid, '#1b1c20', '#25242a'), skirt(mid, '#1e1f24', 0.78), boots(mid, '#1b191b', 0.24), ...gloves('#19181a'), bracers(mid, '#2c2728'),
      mantle(mid, '#1c1e23', 0.02, 0.34), hood('#1c1e23', { peak: 0.02, deep: 0.004, drape: 0.03 }), ...face('#94735d', '#17181b', '#8d857a'),
      strap(skirt(mid, '', 0.78), [0, 1, 0], 1.02, 0.021, '#3b332e', 0.011), metal([ball([0, 1.02, -0.143], 0.018, B.spine, [1, 1, 0.4]), ball([0, 1.425, -0.125], 0.015, B.chest, [1, 1, 0.6])]),
    ],
    panels: [{ bone: 'chest', cols: 15, rows: 15, top: yoke(-1.45, 1.45, 0.215), length: () => 1.08, flare: 1.5, color: '#1b1d22' }],
  },
  {
    id: 'rook', name: 'Rook', eyes: '#8d857a',
    note: 'Short cape over the left shoulder, crossed straps, armoured right arm. Quick and light; you see the climbing best.',
    layers: [
      ...base(slim, '#1c1d21', '#29272b', 0.014), skirt(slim, '#212228', 0.83), boots(slim, '#211e1f', 0.06), ...gloves('#1b191a'), bracers(slim, '#38302c', 0.08),
      { prims: [cone(J.shoulder[1], lerp(J.shoulder[1], J.elbow[1], 0.42), 0.064, 0.056, B.arm[1])], grow: 0.018, res: 0.0095, color: '#38302c', rough: 0.48 },
      { prims: [cone(lerp(J.shoulder[1], J.elbow[1], 0.4), lerp(J.shoulder[1], J.elbow[1], 0.68), 0.054, 0.05, B.arm[1])], grow: 0.014, res: 0.0095, color: '#2f2927', rough: 0.5 },
      hood('#1d1f24', { peak: 0.045, deep: -0.004, drape: 0.012 }), ...face('#a98468', '#1a1b1f', '#8d857a'),
      strap(torso(slim), [0.62, 1, 0], 1.24, 0.017, '#43372f', 0.024), strap(torso(slim), [-0.62, 1, 0], 1.24, 0.017, '#43372f', 0.03),
      strap(skirt(slim, '', 0.83), [0, 1, 0], 1.0, 0.024, '#43372f', 0.012),
      { prims: [pouch(0.13, 0.955, -0.075), pouch(0.165, 0.95, -0.01), pouch(-0.14, 0.955, -0.065)], res: 0.008, k: 0.005, color: '#352c28', rough: 0.55 },
      metal([ball([0, 1.24, -0.147], 0.02, B.chest, [1, 1, 0.4]), ball([0, 1.0, -0.15], 0.018, B.hips, [1.2, 1, 0.4])]),
    ],
    panels: [{ bone: 'chest', cols: 12, rows: 9, top: yoke(-1.75, 0.55, 0.225), length: (u) => 0.66 - 0.18 * u, flare: 1.35, color: '#23262d' }],
  },
  {
    id: 'shade', name: 'Shade', eyes: '#7f888c',
    note: 'Long split coat with tails and a high collar, no cape. Broad, heavy and the easiest to read in silhouette.',
    layers: [
      ...base(broad, '#17181b', '#212227', 0.02), boots(broad, '#181719', 0.1), ...gloves('#161517'), bracers(broad, '#28262a', 0.45),
      { prims: [...torso(broad).slice(2, 5), ...upperArms(broad), ...foreArms(broad)], grow: 0.023, k: 0.04, color: '#212227', rough: 0.7 },
      { prims: [cone([0, 1.42, 0.012], [0, 1.555, 0.02], 0.1, 0.112, B.chest, [1.05, 1, 0.92])], shell: 0.015, k: 0.02, res: 0.0095, color: '#26272d', rough: 0.68, slabs: [{ n: [0, 1, 0], d: 1.485, half: 0.075 }], cuts: [cone([0, 1.42, -0.15], [0, 1.6, -0.17], 0.04, 0.085, B.chest)] },
      hood('#191a1e', { peak: 0, deep: 0.012, drape: 0 }), ...face('#7d6152', '#131417', '#7f888c'),
      strap(torso(broad), [0, 1, 0], 1.04, 0.027, '#3a3433', 0.044),
      metal([...[1.12, 1.2, 1.28, 1.36].flatMap((y) => S.map((i) => ball([sg(i) * 0.045, y, -0.148 + Math.abs(y - 1.27) * 0.09], 0.0095, y < 1.18 ? B.spine : B.chest))), ball([0, 1.04, -0.168], 0.022, B.spine, [1.2, 1, 0.4])]),
    ],
    panels: S.map((i): Panel => ({
      bone: 'hips', cols: 9, rows: 11, flare: 1.35, color: '#1f2025', length: () => 0.72,
      top: (u) => { const a = sg(i) * (0.04 + (i ? u : 1 - u) * 2.45); return [Math.sin(a) * 0.178, 1.035, 0.005 + Math.cos(a) * 0.145]; },
    })),
  },
  {
    id: 'magpie', name: 'Magpie', eyes: '#8d857a',
    note: 'Ragged waist-length cloak in two layers, low cowl, wrapped arms and legs. Scrappy, like someone who lives on the roofs.',
    layers: [
      ...base(slim, '#222226', '#2b2829', 0.013), skirt(slim, '#25252b', 0.8), boots(slim, '#262122', 0.45), ...gloves('#201d1d'),
      ...[0.18, 0.4, 0.62, 0.84].map((t): Layer => ({ prims: S.map((i) => cone(lerp(J.elbow[i], J.wrist[i], t - 0.07), lerp(J.elbow[i], J.wrist[i], t + 0.06), 0.046 - t * 0.014, 0.044 - t * 0.014, B.fore[i])), grow: 0.006, res: 0.0095, color: '#34302f', rough: 0.95, cloth: 1 })),
      ...[0.1, 0.25, 0.4].map((t): Layer => ({ prims: S.map((i) => cone(lerp(J.knee[i], J.ankle[i], t), lerp(J.knee[i], J.ankle[i], t + 0.09), 0.062 - t * 0.02, 0.06 - t * 0.02, B.shin[i])), grow: 0.006, res: 0.0095, color: '#34302f', rough: 0.95, cloth: 1 })),
      mantle(slim, '#24262c', 0.02, 0.28), hood('#24262c', { peak: -0.01, deep: -0.008, drape: 0.045 }), ...face('#b18d70', '#26262a', '#8d857a'),
      strap(skirt(slim, '', 0.8), [0, 1, 0], 1.03, 0.017, '#453a31', 0.012), strap(skirt(slim, '', 0.8), [0.16, 1, 0], 0.975, 0.013, '#453a31', 0.012),
      { prims: [pouch(0.155, 0.93, -0.03, 0.036), pouch(-0.15, 0.94, -0.05)], res: 0.008, k: 0.005, color: '#3a302b', rough: 0.6 },
      metal([ball([0.05, 1.42, -0.12], 0.016, B.chest, [1, 1, 0.6])]),
    ],
    panels: [
      { bone: 'chest', cols: 15, rows: 9, top: yoke(-1.4, 1.4, 0.205), length: (u) => 0.6 + ragged(u), flare: 1.4, color: '#1f2126' },
      { bone: 'chest', cols: 15, rows: 6, top: yoke(-1.2, 1.2, 0.225, 1.425), length: (u) => 0.33 + ragged(u + 0.08), flare: 1.3, over: 0.035, color: '#282b32' },
    ],
  },
];
