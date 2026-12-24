// Turns the scanned people in the Microsoft Rocketbox library into the game's
// characters. Run it with tools/people/run.mjs; the results go to public/people.
import { Color, DirectionalLight, HemisphereLight, Mesh, PerspectiveCamera, Scene, Vector3, WebGLRenderer } from 'three';
import { armDir, B, J } from '../../src/character/rig';
import { loadPeople, givePerson, havePerson, personMaterial, readPerson as openPerson } from '../../src/character/person';
import { buckle, dye, hood, shell, skirt, Surface, yoke, type Look } from './garments';
import { count, join, keep, readPerson, type Part } from './person';

const V = (a: number[]) => new Vector3(...(a as [number, number, number]));
type Source = Awaited<ReturnType<typeof readPerson>>;
const HANDS = new Set<number>([B.hand[0], B.hand[1]]), ARMS = new Set<number>([...B.arm, ...B.fore, ...B.hand]), LEGS = new Set<number>([...B.thigh, ...B.shin, ...B.foot]);
const main = (p: Part, i: number) => { let b = 0; for (let c = 1; c < 4; c++) if (p.weights[i * 4 + c] > p.weights[i * 4 + b]) b = c; return p.bones[i * 4 + b]; };
const share = (p: Part, i: number, set: Set<number>) => { let s = 0; for (let c = 0; c < 4; c++) if (set.has(p.bones[i * 4 + c])) s += p.weights[i * 4 + c]; return s; };

/** Average brightness of a photo under some of a part's points. */
async function brightness(file: string) {
  const img = await createImageBitmap(await (await fetch(file)).blob()), c = new OffscreenCanvas(256, 256), x = c.getContext('2d')!;
  x.drawImage(img, 0, 0, 256, 256);
  const d = x.getImageData(0, 0, 256, 256).data, lin = (v: number) => (v / 255) ** 2.2;
  return (p: Part, only: (i: number) => boolean) => {
    let s = 0, n = 0;
    for (let i = 0; i < count(p); i++) if (only(i)) { const u = Math.min(255, Math.max(0, Math.floor(p.uv[i * 2] * 256))), v = Math.min(255, Math.max(0, Math.floor((1 - p.uv[i * 2 + 1]) * 256))), k = (v * 256 + u) * 4; s += 0.2126 * lin(d[k]) + 0.7152 * lin(d[k + 1]) + 0.0722 * lin(d[k + 2]); n++; }
    return Math.max(0.01, s / Math.max(1, n));
  };
}

interface Design {
  id: string;
  face: string; top: string; legs: string;
  cloth: Look; trousers: Look; gloves: Look; boots: Look; leather: Look; hood: Look; skirt: Look; mask?: Look;
  hoodShape: { deep: number; tall: number; reach: number; flare: number };
  skirtShape: { top: number; long: number; flare: number; split: boolean };
  caped?: boolean; vest?: Look; bracers?: number; shoulder?: boolean; straps?: number[][];
}
const wool = (tint: string, keep = 1): Look => ({ tint, rough: 0.96, kind: 0.5, keep }), hide = (tint: string, rough = 0.55, keep = 1): Look => ({ tint, rough, kind: 1, keep });
const DESIGNS: Design[] = [
  { id: 'vesper', caped: true, face: 'Male_Adult_08', top: 'Male_Adult_08', legs: 'Military_Male_02', cloth: wool('#2c2e34'), trousers: wool('#26282e', 0.25), gloves: hide('#1d1a19'), boots: hide('#241f1d', 0.5), leather: hide('#3a2d26'), hood: wool('#2e3138'), skirt: wool('#2c2e34'), mask: wool('#212227'),
    hoodShape: { deep: 0.03, tall: 0.01, reach: 0.25, flare: 1.75 }, skirtShape: { top: 1.014, long: 0.25, flare: 1.32, split: true }, bracers: 0.25, straps: [[0.75, 1, 0, 1.24]] },
  { id: 'rook', caped: true, face: 'Female_Adult_01', top: 'Female_Adult_01', legs: 'Military_Male_02', cloth: wool('#333438'), trousers: wool('#28292e', 0.25), gloves: hide('#241e1c'), boots: hide('#241f1d', 0.5), leather: hide('#4a382d'), hood: wool('#34373c'), skirt: wool('#323338'), vest: hide('#2f2724', 0.5),
    hoodShape: { deep: 0.0, tall: -0.03, reach: 0.17, flare: 1.4 }, skirtShape: { top: 1.014, long: 0.25, flare: 1.32, split: true }, bracers: 0.05, shoulder: true, straps: [[0.62, 1, 0, 1.26], [-0.62, 1, 0, 1.26]] },
  { id: 'shade', face: 'Military_Male_02', top: 'Male_Adult_08', legs: 'Military_Male_02', cloth: wool('#26272b'), trousers: wool('#222327', 0.25), gloves: hide('#1a1817'), boots: hide('#241f1d', 0.5), leather: hide('#30271f'), hood: wool('#25272c'), skirt: hide('#262220', 0.62), vest: hide('#26211f', 0.58), mask: wool('#1c1d21'),
    hoodShape: { deep: 0.05, tall: 0.02, reach: 0.21, flare: 1.55 }, skirtShape: { top: 1.014, long: 0.13, flare: 1.1, split: true }, bracers: 0.45 },
];
const HAIR_LINE: Record<string, (x: number, y: number, z: number) => boolean> = { Military_Male_02: (_, y, z) => y < 1.7 && !(y > 1.69 && z < -0.1), Female_Adult_01: (_, y, z) => !(z > 0.075 && y < 1.66) };
export const CODE: Record<string, string> = { Male_Adult_08: 'm014', Female_Adult_01: 'f001', Military_Male_02: 'sm024' };

const loaded = new Map<string, Promise<Source>>();
const source = (n: string) => loaded.get(n) ?? loaded.set(n, readPerson(`/raw/${n}.fbx`)).get(n)!;

async function make(d: Design) {
  const [face, top, legs] = await Promise.all([source(d.face), source(d.top), source(d.legs)]);
  const lumT = await brightness(`/raw/${CODE[d.top]}_body_color.jpg`), lumL = await brightness(`/raw/${CODE[d.legs]}_body_color.jpg`);
  // Upper body from one scan, legs and boots from another; the belt hides the join.
  const upper = keep(top.parts.body, (x, y, _z, i) => share(top.parts.body, i, LEGS) < 0.6 && y > 0.9 && !(d.top === 'Male_Adult_08' && y > 1.452 && Math.abs(x) < 0.11));
  const lower = keep(legs.parts.body, (_x, y, _z, i) => share(legs.parts.body, i, ARMS) < 0.3 && y < 1.03 && (share(legs.parts.body, i, LEGS) > 0.05 || y < 0.99));
  // The boots and trousers are a man's; take them in for a slighter person.
  if (d.face === 'Female_Adult_01') for (let i = 0; i < count(lower); i++) { const y = lower.pos[i * 3 + 1], x = lower.pos[i * 3], c = y > 0.88 ? 0 : Math.sign(x) * 0.095, k = y < 0.12 ? 0.95 : 0.89; lower.pos[i * 3] = c + (x - c) * k; lower.pos[i * 3 + 2] *= k; }
  const isHand = (i: number) => share(upper, i, HANDS) > 0.35, fore = (i: number) => /^(5|8)$/.test(String(main(upper, i)));
  const skinArm = d.top !== 'Military_Male_02';
  dye(upper, d.cloth, lumT(upper, (i) => !isHand(i) && !(skinArm && fore(i))));
  if (skinArm) dye(upper, d.cloth, lumT(upper, fore), fore);
  dye(upper, d.gloves, lumT(upper, isHand), isHand);
  const shoe = (i: number) => lower.pos[i * 3 + 1] < 0.245 && share(lower, i, new Set([...B.foot, ...B.shin])) > 0.9;
  dye(lower, d.trousers, lumL(lower, (i) => !shoe(i))); dye(lower, d.boots, lumL(lower, shoe), shoe);
  const head = keep(face.parts.head, HAIR_LINE[d.face] ?? (() => true));
  for (let i = 0; i < count(head); i++) head.surf.splice(i * 4, 4, 0.58, 0, 0, 1);
  // The soldier's cap is swapped for a dark head wrap, shaped on another head.
  const wrap = d.face === 'Military_Male_02' ? shell((await source('Male_Adult_08')).parts.head, wool('#1c1d21'), (v) => v.y - 1.69 - Math.max(0, v.z) * 0.1, { off: 0.011, thick: 0.006, smooth: 8, split: 1 }) : null;

  const body = new Surface([upper]), gear: Part[] = wrap ? [wrap] : [], worn = () => new Surface([upper, ...gear]);
  if (d.mask) gear.push(shell(head, d.mask, (v) => Math.min(1.65 + Math.max(0, v.z + 0.06) * 0.25 - v.y, v.y - 1.45), { off: 0.0065, thick: 0.004, smooth: 9, split: 1 }));
  const trunk = keep(upper, (_x, _y, _z, i) => share(upper, i, ARMS) < 0.35);
  if (d.vest) gear.push(shell(trunk, d.vest, (v) => Math.min(v.y - 1.0, 1.44 - v.y - Math.max(0, 0.09 - Math.abs(v.x)) * 0.6, 0.175 - Math.abs(v.x)), { off: 0.014, thick: 0.007, on: body, smooth: 16, split: 1 }));
  const lift = d.vest ? 0.012 : 0;
  for (const [x, y, z, k] of d.straps ?? []) { const n = new Vector3(x, y, z), l = n.length(); gear.push(shell(trunk, d.leather, (v) => 0.017 - Math.abs(v.dot(n) - k) / l, { off: 0.014 + lift, thick: 0.005, on: worn(), smooth: 10, split: 2 })); }
  for (const i of [0, 1]) {
    const e = V(J.elbow[i]), a = V(armDir(i)), along = (v: Vector3) => v.clone().sub(e).dot(a) / 0.278, arm = keep(upper, (_x, _y, _z, k) => share(upper, k, new Set([B.fore[i], B.hand[i], B.arm[i]])) > 0.9);
    if (d.bracers !== undefined) {
      gear.push(shell(arm, d.leather, (v) => Math.min(along(v) - d.bracers!, 0.93 - along(v)), { off: 0.0085, thick: 0.005, on: body, smooth: 7, split: 2 }));
      for (const t of [d.bracers + 0.12, 0.8]) gear.push(shell(arm, { ...d.leather, tint: '#1d1816' }, (v) => 0.03 - Math.abs(along(v) - t), { off: 0.0125, thick: 0.004, on: body, smooth: 9, split: 2 }));
    }
    if (d.shoulder && i) { const s = V(J.shoulder[i]), t = (v: Vector3) => v.clone().sub(s).dot(a) / 0.278; for (const [lo, hi, o] of [[0.38, 0.72, 0.015], [0.12, 0.46, 0.021]]) gear.push(shell(keep(upper, (_x, _y, _z, k) => share(upper, k, new Set([B.arm[i], B.fore[i], B.chest])) > 0.9), d.leather, (v) => Math.min(t(v) - lo, hi - t(v)), { off: o, thick: 0.006, on: worn(), smooth: 10, split: 2 })); }
  }
  gear.push(skirt(new Surface([upper, lower, ...gear]), d.skirt, d.skirtShape));
  gear.push(shell(trunk, d.leather, (v) => 0.024 - Math.abs(v.y - 1.03), { off: 0.02 + lift, thick: 0.007, on: worn(), smooth: 5, split: 2 }));
  const cowl = hood(new Surface([upper, head, ...gear, ...(d.caped ? [yoke()] : [])]), d.hood, d.hoodShape);
  // The belt buckle sits on whatever is at the front.
  let front = 0; for (const g of gear) for (let i = 0; i < g.pos.length; i += 3) if (Math.abs(g.pos[i]) < 0.02 && Math.abs(g.pos[i + 1] - 1.03) < 0.02) front = Math.min(front, g.pos[i + 2]);
  gear.push(buckle(new Vector3(0, 1.03, front - 0.003), 0.024, 0.026, B.spine));

  // Pull the body in a little wherever clothes cover it, so it never shows through.
  const over = new Surface([...gear, cowl]), tuck = (p: Part, by: number, only: (i: number) => boolean) => { for (let i = 0; i < count(p); i++) if (only(i)) { const v = new Vector3(p.pos[i * 3], p.pos[i * 3 + 1], p.pos[i * 3 + 2]), n = new Vector3(p.nor[i * 3], p.nor[i * 3 + 1], p.nor[i * 3 + 2]), q = v.clone().addScaledVector(n, 0.015), hit = over.near(q, 0.02); if (hit) { v.addScaledVector(n, -by); [p.pos[i * 3], p.pos[i * 3 + 1], p.pos[i * 3 + 2]] = [v.x, v.y, v.z]; } } };
  tuck(upper, 0.008, (i) => !isHand(i)); tuck(upper, 0.016, (i) => upper.pos[i * 3 + 1] > 1.4 && Math.abs(upper.pos[i * 3]) < 0.13); tuck(lower, 0.008, (i) => lower.pos[i * 3 + 1] > 0.6); tuck(head, 0.004, (i) => head.pos[i * 3 + 1] < 1.64);
  return [{ name: 'top', map: `${CODE[d.top]}_body`, part: upper }, { name: 'legs', map: `${CODE[d.legs]}_body`, part: { ...lower, grip: undefined } }, { name: 'head', map: `${CODE[d.face]}_head`, part: { ...head, grip: undefined } }, { name: 'gear', map: null, part: { ...join(...gear), grip: undefined } }, { name: 'hood', map: null, part: cowl }];
}

function pack(parts: Awaited<ReturnType<typeof make>>) {
  const head = new TextEncoder().encode(JSON.stringify({ parts: parts.map((p) => ({ name: p.name, map: p.map, points: count(p.part), corners: p.part.idx.length, grip: !!p.part.grip })) }).padEnd(600));
  const bits: Uint8Array[] = [new Uint8Array(new Uint32Array([head.length]).buffer), head], put = (a: { buffer: ArrayBufferLike }) => bits.push(new Uint8Array(a.buffer as ArrayBuffer));
  for (const { part: p } of parts) {
    const n = count(p), nor = new Int16Array(n * 4);
    for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) nor[i * 4 + c] = Math.round(p.nor[i * 3 + c] * 32767);
    put(new Float32Array(p.pos)); put(nor); put(new Float32Array(p.uv)); put(new Uint8Array(p.bones)); put(Uint16Array.from(p.weights, (w) => Math.round(w * 65535))); put(new Float32Array(p.tint)); put(Uint8Array.from(p.surf, (w) => Math.round(w * 255)));
    if (p.grip) for (const g of p.grip) put(new Float32Array(g));
    put(new Uint32Array(p.idx));
  }
  const out = new Uint8Array(bits.reduce((s, b) => s + b.length, 0)); let at = 0;
  for (const b of bits) { out.set(b, at); at += b.length; }
  return out;
}

const renderer = new WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setSize(innerWidth, innerHeight); document.body.style.margin = '0'; document.body.append(renderer.domElement);
Object.assign(window, { forge: {
  ids: DESIGNS.map((d) => d.id),
  make: async (id: string) => {
    const file = pack(await make(DESIGNS.find((d) => d.id === id)!));
    givePerson(id, openPerson(file.buffer as ArrayBuffer));
    let s = ''; for (let i = 0; i < file.length; i += 30000) s += String.fromCharCode(...file.subarray(i, i + 30000));
    return btoa(s);
  },
  /** Surface tilt in red and green, light and dark (averaging half) in blue. */
  grain: async (normal: string, color: string) => {
    const c = new OffscreenCanvas(512, 512), x = c.getContext('2d')!, read = async (f: string) => { x.drawImage(await createImageBitmap(await (await fetch(`/raw/${f}`)).blob()), 0, 0, 512, 512); return x.getImageData(0, 0, 512, 512); };
    const n = await read(normal), d = await read(color), lum = new Float32Array(512 * 512);
    let mean = 0;
    for (let i = 0; i < lum.length; i++) { lum[i] = 0.3 * d.data[i * 4] + 0.6 * d.data[i * 4 + 1] + 0.1 * d.data[i * 4 + 2]; mean += lum[i] / lum.length; }
    for (let i = 0; i < lum.length; i++) n.data[i * 4 + 2] = Math.min(255, (lum[i] / mean) * 127.5);
    x.putImageData(n, 0, 0);
    const b = new Uint8Array(await (await c.convertToBlob({ type: 'image/png' })).arrayBuffer());
    let t = ''; for (const v of b) t += String.fromCharCode(v); return btoa(t);
  },
  show: async (id: string, eye: number[], at: number[]) => {
    await loadPeople([], '/people/');
    const s = new Scene(), sun = new DirectionalLight(0xfff2e0, 3), c = new PerspectiveCamera(26, innerWidth / innerHeight, 0.05, 50);
    s.background = new Color(0x6d7072); s.add(new HemisphereLight(0xcfdcec, 0x4a443c, 1.6), sun); sun.position.set(-2, 3, -3);
    for (const p of havePerson(id)!.parts) { if (p.map) await loadPictures(p.map); s.add(new Mesh(p.geometry, personMaterial(p.map))); }
    c.position.copy(V(eye)); c.lookAt(V(at)); renderer.render(s, c);
  },
} });
async function loadPictures(map: string) { await loadPeople([], '/people/', [map]); }
