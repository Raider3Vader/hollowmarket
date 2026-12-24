// Turns the scanned people in the Microsoft Rocketbox library into the game's
// characters. Run it with tools/people/run.mjs; the results go to public/people.
import { Color, DirectionalLight, HemisphereLight, Mesh, PerspectiveCamera, Scene, Vector3, WebGLRenderer } from 'three';
import { armDir, B, J } from '../../src/character/rig';
import { loadPeople, givePerson, havePerson, personMaterial, readPerson as openPerson } from '../../src/character/person';
import { calm, dye, hood, lining, shell, Surface, collar, type Look } from './garments';
import { facetMask } from './mask';
import { count, join, keep, readPerson, type Part } from './person';

const V = (a: number[]) => new Vector3(...(a as [number, number, number]));
type Source = Awaited<ReturnType<typeof readPerson>>;
const HANDS = new Set<number>([B.hand[0], B.hand[1]]), ARMS = new Set<number>([...B.arm, ...B.fore, ...B.hand]), LEGS = new Set<number>([...B.thigh, ...B.shin, ...B.foot]);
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

const loaded = new Map<string, Promise<Source>>();
const source = (n: string) => loaded.get(n) ?? loaded.set(n, readPerson(`/raw/${n}.fbx`)).get(n)!;

const wool: Look = { tint: '#333232', rough: 0.95, kind: 0.5 }, hide: Look = { tint: '#29292b', rough: 0.55, kind: 1 };
const TOP = 'Male_Adult_08', LEGS_ = 'Military_Male_02';

/** Vesper: plain black planes, one white line. */
async function make(_id: string) {
  const [top, legs] = await Promise.all([source(TOP), source(LEGS_)]);
  const lumT = await brightness(`/raw/m014_body_color.jpg`), lumL = await brightness(`/raw/sm024_body_color.jpg`);
  const upper = keep(top.parts.body, (x, y, _z, i) => share(top.parts.body, i, LEGS) < 0.6 && (y > 0.9 || share(top.parts.body, i, HANDS) > 0.5) && !(y > 1.47 && Math.abs(x) < 0.085));
  const lower = keep(legs.parts.body, (_x, y, _z, i) => share(legs.parts.body, i, ARMS) < 0.3 && y < 1.03 && (share(legs.parts.body, i, LEGS) > 0.05 || y < 0.99));
  const e = [0, 1].map((i) => V(J.elbow[i])), a = [0, 1].map((i) => V(armDir(i)));
  /** Along the forearm: 0 at the elbow, 1 at the wrist. */
  const along = (v: Vector3) => { const i = v.x < 0 ? 0 : 1; return v.clone().sub(e[i]).dot(a[i]) / 0.278; };

  // Hands and boots keep their photographs, dyed black. Everything else is plain cloth.
  const hands = keep(upper, (x, y, z, i) => share(upper, i, HANDS) > 0.02 && along(new Vector3(x, y, z)) > 0.8);
  dye(hands, hide, lumT(hands, () => true));
  const boots = keep(lower, (_x, y, _z, i) => y < 0.24 && share(lower, i, new Set([...B.foot, ...B.shin])) > 0.9);
  dye(boots, { ...hide, tint: '#262627' }, lumL(boots, () => true));
  // Take the trousers in, so the coat hangs clear of them.
  for (let i = 0; i < count(lower); i++) {
    const x = lower.pos[i * 3], y = lower.pos[i * 3 + 1], up = Math.min(1, Math.max(0, (y - 0.84) / 0.1)), slim = 1 - 0.21 * Math.min(1, Math.max(0, (y - 0.24) / 0.12)), c = Math.sign(x) * 0.095 * (1 - up);
    lower.pos[i * 3] = c + (x - c) * slim; lower.pos[i * 3 + 2] *= slim;
  }
  const gear: Part[] = [];
  gear.push(shell(lower, { ...wool, tint: '#2a2a2a' }, (v) => Math.min(v.y - 0.212, 1.0 - v.y), { off: 0.004, thick: 0.004, smooth: 60, split: 1, full: true }));
  gear.push(calm(shell(upper, wool, (v) => Math.min(v.y - 0.96, Math.abs(v.x) > 0.24 || v.y < 1.2 ? 0.9 - along(v) : 1), { off: 0.011, thick: 0.005, smooth: 40, split: 1, full: true }),
    // The shirt underneath has a zip and an open collar; the coat is plain.
    (v) => Math.min(0.07 - Math.abs(v.x), v.y - 1.1), 0.014));
  for (const i of [0, 1]) {
    const arm = keep(upper, (_x, _y, _z, k) => share(upper, k, new Set([B.fore[i], B.hand[i], B.arm[i]])) > 0.9);
    gear.push(shell(arm, hide, (v) => Math.min(along(v) - 0.42, 0.98 - along(v)), { off: 0.0165, thick: 0.005, smooth: 14, split: 1 }));
    gear.push(shell(arm, hide, (v) => 0.045 - Math.abs(along(v) - 0.5), { off: 0.0205, thick: 0.004, smooth: 14, split: 2 }));
  }
  // The coat's cut edge at the neck is always under the hood: keep it dark, so no light catches it through the opening.
  const coat = gear[1];
  for (let i = 0; i < count(coat); i++) if (coat.pos[i * 3 + 1] > 1.48 && Math.abs(coat.pos[i * 3]) < 0.115) { for (let c = 0; c < 3; c++) coat.tint[i * 4 + c] *= 0.2; coat.tint[i * 4 + 3] = 0; coat.surf[i * 4] = 1; coat.surf[i * 4 + 1] = 0.5; }
  // Under the hood there is only the mask, all the way round, and its throat guard.
  // The collar closes the space between that and the coat, below the hood.
  gear.push(facetMask(), dye(keep(collar(wool, () => 0.84, 1.44), (_x, y) => y < 1.49), { tint: '#0d0d0e', rough: 1, metal: 0.5, kind: 0 }, 0));
  gear.push(lining(gear[1], (x, y, z) => y > 1.22 && Math.abs(x) < 0.25 && !(z < 0 && y < 1.43 && Math.abs(x) < 0.1)));
  const cowl = hood(new Surface([upper, top.parts.head, ...gear.slice(0, 2), facetMask(), collar(wool, (q) => { const left = Math.max(0, Math.sin(q - Math.PI)); return q < 6.2 ? 0.9 + 0.1 * Math.min(1, Math.max(0, (q - 2.3) / 0.9)) + 0.07 * left : 0.9; }, 0)]), wool, { deep: 0.012, tall: 0, flare: 1.4, slack: 1.025,
    // On the right it lies flat on the coat, so nobody can see in under it.
    cling: { on: new Surface([keep(upper, (x, y) => y > 1.2 && Math.abs(x) < 0.3)]), gap: 0.022, where: (q) => Math.min(1, Math.max(0, (q - 1.1) / 0.5)) * Math.min(1, Math.max(0, (2.75 - q) / 0.5)) },
    // Long over the left shoulder, where the cape hangs; only a collar on the right.
    reach: (q) => { const left = Math.min(1, Math.max(0, (q - 2.3) / 0.7)) * Math.min(1, Math.max(0, (6.28 - q) / 0.12)); return 0.105 + 0.105 * left * left * (3 - 2 * left) + 0.028 * Math.max(0, Math.sin(q - Math.PI)) ** 2 + 0.035 * Math.max(0, Math.sin(q - 0.55)) ** 2 * (1 - left); } });
  return [{ name: 'top', map: 'm014_body', part: hands }, { name: 'legs', map: 'sm024_body', part: { ...boots, grip: undefined } }, { name: 'gear', map: null, part: { ...join(...gear), grip: undefined } }, { name: 'hood', map: null, part: cowl }];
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
  ids: ['vesper'],
  make: async (id: string) => {
    const file = pack(await make(id));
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
