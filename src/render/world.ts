import {
  AdditiveBlending, BackSide, BoxGeometry, BufferAttribute, BufferGeometry, Color, DirectionalLight, DoubleSide, FogExp2, HemisphereLight,
  Matrix4, Mesh, MeshStandardMaterial, Object3D, Scene, ShaderMaterial, SphereGeometry, Vector3,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { SIDE_NORMAL, type Climb, type Solid } from '../maps/compile';
import type { MapDef, Mat, Side } from '../maps/types';
import { block, facade, gate } from './brutal';
import { makeTexture, TILE } from './textures';

type Skin = Mat | 'dark' | 'glow' | 'light' | 'glare';

/** Draws a map from the same data the collision uses. Pieces sharing a
 *  material are merged, so the whole block costs only a few draw calls. */
export class WorldView {
  readonly scene = new Scene();
  readonly sun: DirectionalLight;
  private bins = new Map<Skin, BufferGeometry[]>();
  private sunDir: Vector3;
  private sky: Mesh;

  constructor(map: MapDef, solids: Solid[], climbs: Climb[]) {
    for (const s of solids) {
      if (!s.visible) continue;
      if (s.kind === 'box') this.box(s.center, s.half, s.yaw, s.mat);
      else if (s.kind === 'roof') this.roof(s.points, s.ridge, s.mat === 'slate');
    }
    this.stairs(map);
    this.climbs(climbs);
    this.dress(map, solids);
    this.brutal(map, solids);
    this.build();

    const k = map.sky;
    this.scene.fog = new FogExp2(k.fog, k.fogDensity);
    this.scene.background = new Color(k.fog);
    this.sky = new Mesh(new SphereGeometry(300, 24, 16), new ShaderMaterial({
      side: BackSide, depthWrite: false, fog: false,
      uniforms: { top: { value: new Color(k.top) }, low: { value: new Color(k.fog) }, mid: { value: new Color(k.horizon) } },
      vertexShader: 'varying vec3 d; void main(){ d = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }',
      fragmentShader: `uniform vec3 top, low, mid; varying vec3 d;
        float h(vec2 p){ return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5); }
        float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f);
          return mix(mix(h(i), h(i+vec2(1,0)), f.x), mix(h(i+vec2(0,1)), h(i+vec2(1,1)), f.x), f.y); }
        void main(){
          vec3 v = normalize(d); vec2 p = v.xz / (abs(v.y) + .18) * 1.6;
          float c = n(p)*.55 + n(p*2.1+7.)*.3 + n(p*4.3)*.15;
          vec3 s = mix(top, mid, smoothstep(.3, .75, c));
          gl_FragColor = vec4(mix(low, s, smoothstep(.02, .38, v.y)), 1.);
          #include <colorspace_fragment>
        }`,
    }));
    this.scene.add(this.sky);
    this.scene.add(new HemisphereLight('#c3ccd4', '#5b564e', 2.1));
    this.sun = new DirectionalLight(k.sun, 1.9);
    this.sunDir = new Vector3(...k.sunDir).normalize();
    this.sun.castShadow = true;
    const cam = this.sun.shadow.camera;
    cam.left = cam.bottom = -34; cam.right = cam.top = 34; cam.near = 1; cam.far = 130;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.02;
    this.scene.add(this.sun, this.sun.target);
  }

  /** Keep shadows around the player, moving in whole steps so they do not shimmer. */
  follow(at: Vector3, eye: Vector3) {
    const s = 2;
    this.sun.target.position.set(Math.round(at.x / s) * s, 0, Math.round(at.z / s) * s);
    this.sun.position.copy(this.sun.target.position).addScaledVector(this.sunDir, 65);
    this.sky.position.copy(eye);
  }

  private add(skin: Skin, g: BufferGeometry) {
    if (!this.bins.has(skin)) this.bins.set(skin, []);
    this.bins.get(skin)!.push(g);
  }

  private box(center: Vector3, half: Vector3, yaw: number, skin: Skin) {
    if (skin === 'slab' || skin === 'steel') {
      for (const g of block(half, 0.07)) { metreUV(g, yaw ? new Vector3() : center, null); g.applyMatrix4(new Matrix4().makeRotationY(yaw).setPosition(center)); this.add(skin, g); }
      return;
    }
    const g = new BoxGeometry(half.x * 2, half.y * 2, half.z * 2).toNonIndexed();
    // Size the texture in metres before turning the box, so it follows the shape.
    const long = skin === 'wood' || skin === 'timber' ? half : null;
    metreUV(g, yaw ? new Vector3() : center, long);
    g.applyMatrix4(new Matrix4().makeRotationY(yaw).setPosition(center));
    this.add(skin, g);
  }

  private roof(p: Vector3[], ridge: 'x' | 'z', brutal: boolean) {
    const slopes: number[] = [], us: number[] = [], ends: number[] = [];
    const [r0, r1] = [p[8], p[9]];
    const quad = (a: Vector3, b: Vector3, c: Vector3, d: Vector3) => {
      const len = a.distanceTo(b), rise = b.distanceTo(c);
      for (const [v, s, t] of [[a, 0, 0], [b, len, 0], [c, len, rise], [a, 0, 0], [c, len, rise], [d, 0, rise]] as const) {
        slopes.push(v.x, v.y, v.z);
        us.push(s / TILE, t / TILE);
      }
    };
    const tri = (a: Vector3, b: Vector3, c: Vector3) => { for (const v of [a, b, c]) ends.push(v.x, v.y, v.z); };
    if (ridge === 'x') { quad(p[7], p[6], r1, r0); quad(p[5], p[4], r0, r1); tri(p[4], p[7], r0); tri(p[6], p[5], r1); }
    else { quad(p[6], p[5], r0, r1); quad(p[4], p[7], r1, r0); tri(p[5], p[4], r0); tri(p[7], p[6], r1); }
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(slopes), 3));
    g.setAttribute('uv', new BufferAttribute(new Float32Array(us), 2));
    g.computeVertexNormals();
    this.add(brutal ? 'slate' : 'roof', g);
    const e = new BufferGeometry();
    e.setAttribute('position', new BufferAttribute(new Float32Array(ends), 3));
    e.computeVertexNormals();
    e.setAttribute('uv', new BufferAttribute(new Float32Array((ends.length / 3) * 2), 2));
    metreUV(e, new Vector3(), null);
    this.add(brutal ? 'concrete' : 'plaster', e);
    // The board along the roof edge.
    const lo = p[0], hi = p[6];
    this.box(lo.clone().add(hi).multiplyScalar(0.5), hi.clone().sub(lo).multiplyScalar(0.5), 0, brutal ? 'edge' : 'timber');
  }

  private stairs(map: MapDef) {
    for (const s of map.stairs) {
      const [nx, nz] = SIDE_NORMAL[s.up], run = nx ? s.x[1] - s.x[0] : s.z[1] - s.z[0];
      const n = Math.round(s.h / 0.2), w = nx ? s.z[1] - s.z[0] : s.x[1] - s.x[0];
      const cx = (s.x[0] + s.x[1]) / 2, cz = (s.z[0] + s.z[1]) / 2;
      for (let i = 0; i < n; i++) {
        const h = ((i + 0.5) / n) * s.h, d = ((i + 0.5) / n - 0.5) * run;
        this.box(new Vector3(cx + nx * d, h / 2, cz + nz * d),
          new Vector3(nx ? run / n / 2 : w / 2, h / 2, nx ? w / 2 : run / n / 2), 0, 'stone');
      }
    }
  }

  private climbs(climbs: Climb[]) {
    for (const c of climbs) {
      if (c.kind !== 'ladder') continue;
      const piece = (along: number, y: number, w: number, h: number) => {
        const at = c.origin.clone().addScaledVector(c.along, along).addScaledVector(c.normal, -0.03).setY(y);
        const x = Math.abs(c.along.x) > 0.5;
        this.box(at, new Vector3(x ? w / 2 : 0.03, h / 2, x ? 0.03 : w / 2), 0, 'wood');
      };
      for (const s of [-1, 1]) piece(s * 0.27, (c.top + 0.25) / 2, 0.07, c.top + 0.25);
      for (let y = 0.3; y < c.top + 0.1; y += 0.32) piece(0, y, 0.5, 0.05);
    }
  }

  /** Doors, windows and timber frames. For looks and scale only. */
  private dress(map: MapDef, solids: Solid[]) {
    let i = 0;
    for (const h of map.houses) for (const side of ['n', 's', 'e', 'w'] as Side[]) {
      i++;
      if (h.brutal) continue;
      const [nx, nz] = SIDE_NORMAL[side], [lo, hi] = nx ? h.z : h.x, len = hi - lo;
      const face = nx ? (nx > 0 ? h.x[1] : h.x[0]) : nz > 0 ? h.z[1] : h.z[0];
      const put = (a: number, y: number, w: number, t: number, skin: Skin, out: number) => {
        const f = face + (nx + nz) * out * 0.5;
        this.box(new Vector3(nx ? f : a, y, nx ? a : f), new Vector3(nx ? out / 2 : w / 2, t / 2, nx ? w / 2 : out / 2), 0, skin);
      };
      const framed = (h.wall ?? 'plaster') === 'plaster', top = h.h - 0.25;
      if (framed) {
        for (const a of [lo + 0.12, hi - 0.12]) put(a, top / 2, 0.24, top, 'timber', 0.05);
        put((lo + hi) / 2, 0.3, len, 0.6, 'stone', 0.06);
        if (top > 3.4) put((lo + hi) / 2, 2.68, len, 0.2, 'timber', 0.05);
      }
      const n = Math.max(1, Math.round(len / 2.6)), gap = len / n, door = i % n;
      for (let k = 0; k < n; k++) {
        const a = lo + gap * (k + 0.5);
        // Nothing sits behind a ladder or vines.
        if (map.climbs.some((c) => c.house === h.id && c.side === side && Math.abs(c.at - a) < (c.width ?? 0.7) / 2 + 0.5)) continue;
        // Nor behind a wall, bridge, beam or stair that touches this one.
        const f = face + (nx + nz) * 0.07, covered = (y: number, tall: number) => solids.some((s) => {
          const inside = (p: Vector3, half: Vector3) => Math.abs((nx ? f : a) - p.x) < half.x + (nx ? 0.04 : 0.48) && Math.abs((nx ? a : f) - p.z) < half.z + (nx ? 0.48 : 0.04) && Math.abs(y - p.y) < half.y + tall / 2;
          if (s.kind === 'box') return s.mat !== 'wood' && s.mat !== 'ground' && inside(s.center, s.half);
          if (s.kind !== 'ramp') return false;
          const lo = s.points.reduce((m, p) => m.clone().min(p), s.points[0]), hi = s.points.reduce((m, p) => m.clone().max(p), s.points[0]);
          return inside(lo.clone().add(hi).multiplyScalar(0.5), hi.clone().sub(lo).multiplyScalar(0.5));
        });
        if (k === door && !covered(1.05, 2) && h.id !== 'tower' && i % 3 !== 0) {
          put(a, 1.05, 1.15, 2.1, 'timber', 0.08);
          put(a, 1, 0.95, 2, 'dark', 0.1);
        } else if (framed && !covered(1.55, 1)) this.window(put, a, 1.55, (i * 7 + k * 3) % 11 === 0);
        if (framed && top > 4 && !covered(3.65, 1)) this.window(put, a, 3.65, (i * 5 + k * 3) % 7 === 0);
        if (!framed && top > 5 && !covered(3.6, 2.2)) { put(a, 3.6, 0.7, 2.2, 'stone', 0.07); put(a, 3.6, 0.45, 1.9, 'dark', 0.09); }
      }
    }
  }

  /** Folded concrete fronts, the gate, the paving and its lines of light. */
  private brutal(map: MapDef, solids: Solid[]) {
    const add = (skin: Skin, g: BufferGeometry) => { if (skin !== 'glare') metreUV(g, new Vector3(), null); this.add(skin, g); };
    let seed = 1;
    for (const h of map.houses) if (h.brutal) for (const side of ['n', 's', 'e', 'w'] as Side[]) {
      const [nx, nz] = SIDE_NORMAL[side], [lo, hi] = nx ? h.z : h.x, at = nx ? h.x[nx > 0 ? 1 : 0] : h.z[nz > 0 ? 1 : 0];
      const trim = map.trims.find((t) => t.house === h.id);
      const covered = (a: number, y: number, w: number, t: number) =>
        map.climbs.some((c) => c.house === h.id && c.side === side && Math.abs(c.at - a) < ((c.width ?? 0.7) + w) / 2) ||
        solids.some((s) => s.kind === 'box' && s.mat !== 'ground' && s.mat !== 'edge' && s.mat !== 'slab' && Math.abs(at + (nx + nz) * 0.05 - (nx ? s.center.x : s.center.z)) < (nx ? s.half.x : s.half.z)
          && Math.abs(a - (nx ? s.center.z : s.center.x)) < (nx ? s.half.z : s.half.x) + w / 2 && Math.abs(y - s.center.y) < s.half.y + t / 2);
      facade(add, { side, at, lo, hi, h: h.h - 0.25, seed: seed++, bay: 2.3, door: true, split: trim?.y ?? 2.6, covered });
      // A line of light up the gable.
      const along = h.roof === 'x' ? nx : nz;
      if (along) {
        const m = (lo + hi) / 2, f = at + (nx + nz) * 0.31, rise = ((hi - lo) / 2 + 0.3) * Math.tan(((h.pitch ?? 34) * Math.PI) / 180);
        this.box(new Vector3(nx ? f : m, h.h + rise * 0.42, nx ? m : f), new Vector3(nx ? 0.01 : 0.025, rise * 0.24, nx ? 0.025 : 0.01), 0, 'light');
      }
    }
    for (const b of map.boxes) if (b.face) {
      const [nx, nz] = SIDE_NORMAL[b.face.side], c = nx ? b.at[2] : b.at[0], w = nx ? b.size[2] : b.size[0], at = nx ? b.at[0] + (nx * b.size[0]) / 2 : b.at[2] + (nz * b.size[2]) / 2;
      if (b.face.kind === 'gate') gate(add, b.face.side, at, c, w, b.size[1]);
      else {
        const doors = map.boxes.filter((g) => g.face?.kind === 'gate');
        facade(add, { side: b.face.side, at, lo: c - w / 2, hi: c + w / 2, h: b.size[1], seed: 5, bay: 5, door: false, split: 5.2, covered: (a, y) => y < 5 && doors.some((g) => Math.abs(g.at[0] - a) < 4.8) });
        this.box(new Vector3(b.at[0], b.size[1] + 0.12, b.at[2]), new Vector3(b.size[0] / 2, 0.12, b.size[2] / 2 + 0.12), 0, 'slate');
      }
    }
    for (const [x0, z0, x1, z1] of map.paving ?? []) {
      const g = new BoxGeometry(x1 - x0, 0.02, z1 - z0).toNonIndexed();
      metreUV(g, new Vector3((x0 + x1) / 2, 0, (z0 + z1) / 2), null);
      g.translate((x0 + x1) / 2, 0.004, (z0 + z1) / 2);
      this.add('slab', g);
    }
    // Broken lines, long and short, like the one on the mask.
    for (const [x0, z0, x1, z1] of map.lines ?? []) {
      const len = Math.hypot(x1 - x0, z1 - z0), ux = (x1 - x0) / len, uz = (z1 - z0) / len;
      for (let d = 0, k = 0; d < len; k++) {
        const run = Math.min([1.7, 0.5, 0.16][k % 3], len - d), m = d + run / 2;
        this.box(new Vector3(x0 + ux * m, 0.014, z0 + uz * m), new Vector3(Math.abs(ux) * run / 2 + 0.018, 0.006, Math.abs(uz) * run / 2 + 0.018), 0, 'light');
        d += run + (k % 3 === 2 ? 0.9 : 0.14);
      }
    }
  }

  private window(put: (a: number, y: number, w: number, t: number, s: Skin, o: number) => void, a: number, y: number, lit: boolean) {
    put(a, y, 0.85, 1, 'timber', 0.07);
    for (const s of [-1, 1]) put(a + s * 0.18, y, 0.31, 0.82, lit ? 'glow' : 'dark', 0.09);
  }

  private build() {
    for (const [skin, parts] of this.bins) {
      for (const p of parts) p.deleteAttribute('uv1');
      const g = mergeGeometries(parts)!;
      const m = new MeshStandardMaterial({ roughness: 0.94, metalness: 0 });
      if (skin === 'glare') {
        // Light that has spilled over a face, brightest at the lamp.
        const spill = new ShaderMaterial({ transparent: true, depthWrite: false, blending: AdditiveBlending,
          vertexShader: 'varying float k; void main(){ k = uv.x; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }',
          fragmentShader: 'varying float k; void main(){ gl_FragColor = vec4(vec3(.78,.88,1.) * k * k * .42, 1.); }' });
        this.scene.add(new Mesh(g, spill));
        continue;
      }
      if (skin === 'light') { m.color.set('#000000'); m.emissive.set('#eaf2ff'); m.emissiveIntensity = 1.6; m.fog = false; }
      else if (skin === 'dark') m.color.set('#1d2024');
      else if (skin === 'glow') { m.color.set('#3a2a18'); m.emissive.set('#e09a4a'); m.emissiveIntensity = 0.75; }
      else m.map = makeTexture(skin);
      if (skin === 'steel' || skin === 'slate') { m.roughness = skin === 'slate' ? 0.82 : 0.6; m.metalness = 0.1; }
      if (skin === 'roof' || skin === 'slate') m.side = DoubleSide;
      const mesh = new Mesh(g, m);
      mesh.castShadow = skin !== 'ground' && skin !== 'dark' && skin !== 'glow' && skin !== 'light';
      mesh.receiveShadow = true;
      this.scene.add(mesh);
    }
    this.scene.traverse((o: Object3D) => { o.matrixAutoUpdate = false; o.updateMatrix(); });
  }
}

/** Lay the texture over each face in metres. `long` makes planks run lengthways. */
function metreUV(g: BufferGeometry, offset: Vector3, long: Vector3 | null) {
  const p = g.getAttribute('position'), n = g.getAttribute('normal'), uv = g.getAttribute('uv');
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i) + offset.x, y = p.getY(i) + offset.y, z = p.getZ(i) + offset.z;
    const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i));
    let u = x, v = y, hu = long?.x ?? 1, hv = long?.y ?? 0;
    if (ay > ax && ay > az) { v = z; hv = long?.z ?? 0; }
    else if (ax > az) { u = z; hu = long?.z ?? 1; }
    if (long && hv > hu) [u, v] = [v, u];
    uv.setXY(i, u / TILE, v / TILE);
  }
}
