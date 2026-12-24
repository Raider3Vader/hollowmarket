import { Vector3 } from 'three';
import { B } from '../../src/character/rig';
import { count, newPart, type Part } from './person';

// A mask folded from flat plates, closed all the way round the head. Each point is across and up from the eye line
// in units of 0.62 mm, then how far it stands forward in metres.
const U = 0.00062, EYE = 1.657, BACK = -0.012;
const P: Record<string, [number, number, number]> = {
  T0: [0, 155, 0.08], T1: [45, 153, 0.075], T2: [98, 110, 0.052], T3: [122, 42, 0.036], F0: [0, 84, 0.113], F1: [52, 84, 0.102],
  B0: [0, 22, 0.123], B1: [20, 12, 0.122], B2: [58, 40, 0.115], B3: [113, 34, 0.062], L1: [24, 0, 0.1125], L2: [64, 14, 0.098], L3: [112, 10, 0.053],
  E1: [27, -18, 0.1155], E2: [62, -23, 0.1055], E3: [110, -2, 0.053],
  // The nose: a ridge down the middle, two faces turned away from it, steep sides and a flat underside.
  n0: [0, 16, 0.1285], n1: [12, 8, 0.1235], n2: [21, -88, 0.134], n3: [0, -92, 0.147], n4: [29, -92, 0.1115], n5: [0, -98, 0.1175],
  K1: [66, -68, 0.103], K2: [42, -190, 0.0985], C0: [0, -192, 0.109], C1: [38, -206, 0.07], C2: [0, -208, 0.075],
  O1: [115, -8, 0.06], O2: [68, -62, 0.113], O3: [46, -186, 0.1085], J1: [93, -150, 0.048], J2: [121, -70, 0.036], J3: [126, -8, 0.036],
  o1: [115, -8, 0.05], o2: [68, -62, 0.1005], o3: [46, -186, 0.096], I1: [116, -34, 0.0553], I2: [82, -76, 0.0918], I3: [62, -172, 0.092], I4: [91, -144, 0.0565], I5: [118, -72, 0.0426],
  i1: [116, -34, 0.0498], i2: [82, -76, 0.0863], i3: [62, -172, 0.0865],
  Q1: [130, 44, 0], Q2: [133, -10, 0], Q3: [128, -70, 0], Q4: [102, -154, 0.008], Q5: [42, -212, 0.02], Q8: [0, -214, 0.025],
  // Over the crown, round the sides and under the jaw: there is no bare head.
  U0: [0, 212, 0.056], U1: [47, 206, 0.05], U2: [100, 152, 0.026], V0: [0, 246, 0.004], V1: [48, 238, 0.001], V2: [104, 176, -0.014],
  W3: [139, 52, -0.036], W4: [142, -10, -0.036], W5: [136, -72, -0.034], W6: [116, -156, -0.024], X0: [0, 232, -0.054], X1: [48, 224, -0.054], X2: [98, 166, -0.058],
  X3: [122, 50, -0.076], X4: [124, -10, -0.076], X5: [118, -72, -0.07], X6: [102, -156, -0.058], Z0: [0, 150, -0.094], Z1: [0, 0, -0.102], Z2: [0, -156, -0.084],
};
// A folded guard round the throat. Its top moves with the head and its foot stays on the chest,
// so lifting the chin never opens a gap: [height, half width, half depth, share that follows the head].
const THROAT = [[1.6, 0.052, 0.056, 1], [1.548, 0.069, 0.07, 0.6], [1.505, 0.085, 0.081, 0.12], [1.462, 0.12, 0.103, 0]];
const follow = new Map<string, number>();
THROAT.forEach(([y, wide, deep, share], k) => { for (let c = 0; c < 6; c++) { const a = (c / 5) * Math.PI; P[`R${k}${c}`] = [(Math.sin(a) * wide) / U, (y - EYE) / U, Math.cos(a) * deep - 0.012 + BACK]; follow.set(`R${k}${c}`, share); } });
const PLATES = ['T0 T1 F1 F0', 'F0 F1 B2', 'F0 B2 B1 B0', 'T1 T2 F1', 'F1 T2 B2', 'T2 T3 B3 B2', 'B1 B2 L2 L1', 'B2 B3 L3 L2', 'B0 B1 n1 n0', 'B1 L1 n1', 'n0 n1 n2 n3', 'n1 L1 E1', 'n1 E1 n4 n2', 'n3 n2 n4 n5',
  'E1 E2 K1 n4', 'E2 E3 K1', 'n5 n4 K2 C0', 'n4 K1 K2', 'C0 K2 C1 C2', 'O1 O2 O3 J1 J2 J3', 'O1 o1 o2 O2', 'O2 o2 o3 O3', 'I1 I2 I3 I4 I5', 'I1 i1 i2 I2', 'I2 i2 i3 I3',
  'T3 L3 B3', 'T3 Q1 L3', 'Q1 Q2 E3 L3', 'E3 Q2 J3 O1', 'T0 U0 U1 T1', 'T1 U1 U2 T2', 'T2 U2 Q1 T3', 'U0 V0 V1 U1', 'U1 V1 V2 U2', 'U2 V2 W3 Q1', 'V0 X0 X1 V1', 'V1 X1 X2 V2', 'V2 X2 X3 W3',
  'Q1 W3 W4 Q2', 'Q2 W4 W5 Q3', 'Q3 W5 W6 Q4', 'W3 X3 X4 W4', 'W4 X4 X5 W5', 'W5 X5 X6 W6', 'X0 Z0 X1', 'X1 Z0 X2', 'X2 Z0 X3', 'X3 Z0 Z1 X4', 'X4 Z1 X5', 'X5 Z1 Z2 X6', 'Q4 W6 Q5', 'J3 Q2 Q3 J2', 'J2 Q3 Q4 J1', 'J1 Q4 Q5 C1 K2 O3', 'C1 Q5 Q8 C2'].map((s) => s.split(' '));
for (let k = 0; k < 3; k++) for (let c = 0; c < 5; c++) PLATES.push([`R${k}${c}`, `R${k}${c + 1}`, `R${k + 1}${c + 1}`, `R${k + 1}${c}`]);
const EYES = ['L1', 'L2', 'L3', 'E3', 'E2', 'E1'];

export function facetMask(): Part {
  const out = newPart(), place = (n: string, s: number) => { const [x, y, d] = P[n]; return new Vector3(s * x * U, EYE + y * U, BACK - d); };
  const put = (p: Vector3, n: Vector3, c: number, rough: number, head = 1) => { out.pos.push(p.x, p.y, p.z); out.nor.push(n.x, n.y, n.z); out.uv.push(0, 0); out.bones.push(B.head, B.chest, 0, 0); out.weights.push(head, 1 - head, 0, 0); out.tint.push(c, c, c * 1.03, 1); out.surf.push(rough, 0, 0, 1); return count(out) - 1; };
  const tri = (a: number, b: number, c: number, n: Vector3) => { const v = (i: number) => new Vector3().fromArray(out.pos, i * 3), w = v(b).sub(v(a)).cross(v(c).sub(v(a))); if (w.dot(n) >= 0) out.idx.push(a, b, c); else out.idx.push(a, c, b); };
  const flat = new Map<string, Vector3[]>(), edge = (a: Vector3, b: Vector3) => [a, b].map((v) => v.toArray().map((x) => Math.round(x * 1e5)).join()).sort().join('|');
  const front: Vector3[][] = [], mid = new Vector3(0, EYE - 0.01, BACK + 0.01);
  const shape = (plate: string[], s: number) => {
    const p = plate.map((n) => place(n, s)), c = p.reduce((a, v) => a.add(v), new Vector3()).divideScalar(p.length), n = new Vector3();
    for (let i = 0; i < p.length; i++) n.add(p[i].clone().sub(c).cross(p[(i + 1) % p.length].clone().sub(c)));
    n.normalize(); if (n.dot(c.clone().sub(follow.has(plate[0]) ? new Vector3(0, c.y, 0.012) : mid)) < 0) n.negate();
    return { p, c, n };
  };
  for (const s of [-1, 1]) for (const q of PLATES) { const { p, n } = shape(q, s); p.forEach((v, i) => { const k = edge(v, p[(i + 1) % p.length]); flat.set(k, [...(flat.get(k) ?? []), n]); }); }
  for (const s of [-1, 1]) for (const plate of PLATES) {
    const { p, c, n } = shape(plate, s);
    // Plates that lie almost level with each other show no line between them.
    const sharp = p.map((v, i) => { const w = p[(i + 1) % p.length], f = flat.get(edge(v, w))!; return f.length < 2 || (f[0].dot(f[1]) < 0.955 && !(v.x === 0 && w.x === 0 && Math.max(v.y, w.y) < EYE - 90 * U)); });
    // A flat face with a narrow, paler worn edge that catches the light.
    // The throat guard is matt and darker, so it stays in the shadow of the chin.
    const throat = follow.has(plate[0]), dark = throat ? 0.024 : 0.02, matt = throat ? 1 : 0.6;
    const face: number[] = [], bevel = p.map((v, i) => {
      const a = p[(i + p.length - 1) % p.length].clone().sub(v).normalize(), b = p[(i + 1) % p.length].clone().sub(v).normalize(), inward = a.add(b), l = inward.length();
      if (l > 1e-3) inward.divideScalar(l); if (inward.dot(c.clone().sub(v)) < 0) inward.negate();
      const e = v.clone().addScaledVector(inward, 0.0011 / Math.max(0.35, Math.sqrt(Math.max(0, 1 - (l / 2) ** 2)) + 0.2)), head = follow.get(plate[i]) ?? 1;
      face.push(put(e, n, dark, matt, head));
      return { v, e, inward, head };
    });
    // Each side has its own edge, so flat joins stay invisible even where they meet a sharp one.
    bevel.forEach((A, i) => {
      const B = bevel[(i + 1) % p.length], worn = sharp[i], pale = /^n/.test(plate[i]) && /^n/.test(plate[(i + 1) % p.length]) ? 0.11 : throat ? 0.05 : 0.07;
      const side = (q: typeof A) => put(q.v, worn ? n.clone().addScaledVector(q.inward, -0.7).normalize() : n, worn ? pale : dark, worn && !throat ? 0.55 : matt, q.head), foot = (q: typeof A) => put(q.e, n, dark, matt, q.head);
      const a = side(A), b = side(B), ea = foot(A), eb = foot(B);
      tri(a, b, ea, n); tri(b, eb, ea, n);
    });
    for (let i = 1; i + 1 < p.length; i++) tri(face[0], face[i], face[i + 1], n);
    // Little sheen on it either, and no glow at the edge.
    if (throat) for (let i = face[0]; i < count(out); i++) { out.surf[i * 4 + 1] = 0.5; out.tint[i * 4 + 3] = 0; }
    if (/T0|F0|B0|U0|n0/.test(plate.join())) for (let i = 1; i + 1 < p.length; i++) front.push([p[0], p[i], p[i + 1]]);
  }
  // The eyes are holes into nothing: black that no light touches (marked by a tint strength below zero).
  for (const s of [-1, 1]) {
    const { p, n } = shape(EYES, s), at = p.map((v) => { const i = put(v, n, 0, 1); out.tint[i * 4 + 3] = -1; return i; });
    for (let i = 1; i + 1 < at.length; i++) tri(at[0], at[i], at[i + 1], n);
  }
  // The white line: a long bar, a short dash, then a spike down to the brow.
  const depth = (x: number, y: number) => { let z = 0; for (const [a, b, c] of front) { const d = (b.y - c.y) * (a.x - c.x) + (c.x - b.x) * (a.y - c.y); if (Math.abs(d) < 1e-12) continue; const u = ((b.y - c.y) * (x - c.x) + (c.x - b.x) * (y - c.y)) / d, v = ((c.y - a.y) * (x - c.x) + (a.x - c.x) * (y - c.y)) / d; if (u >= -1e-4 && v >= -1e-4 && u + v <= 1.0001) z = Math.min(z, a.z * u + b.z * v + c.z * (1 - u - v)); } return z; };
  for (const [hi, lo, w0, w1] of [[238, 72, 3.6, 3.6], [58, 42, 3.6, 3.6], [36, 8, 3.4, 0.3]]) for (const s of [-1, 1]) {
    const rows: number[][] = [], n = new Vector3(s * 0.12, 0.2, -1).normalize();
    const ys = [hi, ...[212, 155, 84, 22, 16].filter((y) => y < hi && y > lo), lo];
    for (const y of ys) { const w = w0 + ((w1 - w0) * (hi - y)) / (hi - lo), Y = EYE + y * U; rows.push([0, w * U * s].map((x) => { const i = put(new Vector3(x, Y, depth(x, Y) - (y > 150 ? 0.0022 : 0.0009)), n, 0.86, 0.55); out.tint[i * 4 + 2] = 0.84; return i; })); }
    for (let k = 0; k + 1 < rows.length; k++) { tri(rows[k][0], rows[k][1], rows[k + 1][0], n); tri(rows[k][1], rows[k + 1][1], rows[k + 1][0], n); }
  }
  return out;
}
