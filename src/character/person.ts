import { BufferAttribute, BufferGeometry, DoubleSide, MeshStandardMaterial, RepeatWrapping, SRGBColorSpace, Texture, TextureLoader, Vector2 } from 'three';

/** Everything about one person that is made ahead of time (see tools/people). */
export interface Person { parts: { name: string; map: string | null; geometry: BufferGeometry }[] }
interface Head { parts: { name: string; map: string | null; points: number; corners: number; grip: boolean }[] }

/** Lay out a person file: how each list of numbers is stored. */
const LISTS = [['position', 3, Float32Array, false], ['normal', 4, Int16Array, true], ['uv', 2, Float32Array, false], ['skinIndex', 4, Uint8Array, false], ['skinWeight', 4, Uint16Array, true], ['tint', 4, Float32Array, false], ['surf', 4, Uint8Array, true]] as const;

export function readPerson(file: ArrayBuffer): Person {
  const size = new DataView(file).getUint32(0, true), head = JSON.parse(new TextDecoder().decode(new Uint8Array(file, 4, size))) as Head;
  let at = 4 + size;
  const take = <T>(Kind: { new (b: ArrayBuffer): T; BYTES_PER_ELEMENT: number }, n: number) => { const bytes = n * Kind.BYTES_PER_ELEMENT, a = new Kind(file.slice(at, at + bytes)); at += bytes; return a; };
  return { parts: head.parts.map((p) => {
    const g = new BufferGeometry();
    for (const [name, n, Kind, unit] of LISTS) g.setAttribute(name, new BufferAttribute(take(Kind as typeof Float32Array, p.points * n), n, unit));
    if (p.grip) { g.morphAttributes.position = [0, 1].map(() => new BufferAttribute(take(Float32Array, p.points * 3), 3)); g.morphTargetsRelative = true; }
    g.setIndex(new BufferAttribute(take(Uint32Array, p.corners), 1));
    return { name: p.name, map: p.map, geometry: g };
  }) };
}

const people = new Map<string, Person>(), pictures = new Map<string, Texture>();
export const havePerson = (id: string) => people.get(id);
export const givePerson = (id: string, p: Person) => people.set(id, p);

/** Fetch what is needed to show these people. */
export async function loadPeople(ids: string[], base = import.meta.env.DEV ? '/people/' : './people/', maps: string[] = []) {
  const loader = new TextureLoader(), jobs: Promise<unknown>[] = [];
  const picture = (name: string, color: boolean) => {
    if (pictures.has(name)) return;
    const t = new Texture(); pictures.set(name, t);
    jobs.push(loader.loadAsync(base + name).then((x) => { t.image = x.image; t.colorSpace = color ? SRGBColorSpace : ''; t.wrapS = t.wrapT = RepeatWrapping; t.anisotropy = 8; t.needsUpdate = true; }));
  };
  picture('wool.png', false); picture('leather.png', false);
  for (const m of maps) { picture(`${m}_color.jpg`, true); picture(`${m}_normal.jpg`, false); }
  await Promise.all(ids.map(async (id) => {
    if (people.has(id)) return;
    const r = await fetch(`${base}${id}.bin`);
    if (!r.ok) throw new Error(`Could not load ${id}`);
    const p = readPerson(await r.arrayBuffer());
    people.set(id, p);
    for (const q of p.parts) if (q.map) { picture(`${q.map}_color.jpg`, true); picture(`${q.map}_normal.jpg`, false); }
  }));
  await Promise.all(jobs);
}

/** Skin, wool and leather in one material. Photographed grain is laid over the
 *  shape from three sides, so nothing needs its own unwrapped picture. */
export function personMaterial(map: string | null, cape?: { color: string }) {
  const m = new MeshStandardMaterial({ roughness: 0.9, side: cape ? DoubleSide : 0, color: cape?.color ?? '#ffffff' });
  if (map && pictures.has(`${map}_color.jpg`)) { m.map = pictures.get(`${map}_color.jpg`)!; m.normalMap = pictures.get(`${map}_normal.jpg`)!; m.normalScale = new Vector2(1, 1); }
  m.onBeforeCompile = (s) => {
    s.uniforms.wool = { value: pictures.get('wool.png') ?? null };
    s.uniforms.leather = { value: pictures.get('leather.png') ?? null };
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vRest, vSide; varying vec4 vTint, vSurf;\n${cape ? 'attribute vec2 weave, hem; varying vec2 vHem;' : 'attribute vec4 tint, surf;'}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${cape ? 'vRest = vec3(weave, 0.); vSide = vec3(0., 0., 1.); vTint = vec4(1.); vSurf = vec4(.95, 0., .5, 1.); vHem = hem;' : 'vRest = position; vSide = normal; vTint = tint; vSurf = surf;'}`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vRest, vSide; varying vec4 vTint, vSurf;
        ${cape ? 'varying vec2 vHem;' : ''}
        uniform sampler2D wool, leather;
        vec3 slope; float weaveShade;
        void look(sampler2D t, float size, float amount) {
          vec3 b = pow(abs(normalize(vSide)), vec3(4.)); b /= b.x + b.y + b.z;
          vec3 p = vRest * size;
          vec4 x = texture2D(t, p.zy), y = texture2D(t, p.xz), z = texture2D(t, p.xy);
          vec2 nx = x.xy * 2. - 1., ny = y.xy * 2. - 1., nz = z.xy * 2. - 1.;
          slope += amount * (vec3(0., nx.y, nx.x) * b.x + vec3(ny.x, 0., ny.y) * b.y + vec3(nz, 0.) * b.z);
          weaveShade = mix(weaveShade, dot(vec3(x.z, y.z, z.z), b) * 2., amount);
        }`)
      .replace('#include <map_fragment>', `
        slope = vec3(0.); weaveShade = 1.;
        float isLeather = smoothstep(.7, .9, vSurf.z), isWool = smoothstep(.3, .45, vSurf.z) * (1. - isLeather);
        look(wool, 4.5, isWool); look(leather, 3.2, isLeather);
        #ifdef USE_MAP
          vec3 photo = texture2D(map, vMapUv).rgb;
          float bright = dot(photo, vec3(.2126, .7152, .0722));
          diffuseColor.rgb *= vTint.a > .001 ? vTint.rgb * mix(1., clamp(bright / vTint.a, 0., 2.2), vSurf.w) : photo;
        #else
          diffuseColor.rgb *= vTint.rgb;
        #endif
        diffuseColor.rgb *= mix(1., weaveShade, .85);
        ${cape ? `{ // Two white bars above the hem, with soft edges at any distance.
          vec2 e = fwidth(vHem) + 1e-5; float lean = vHem.y;
          float across = smoothstep(.055 + e.x, .055 - e.x, abs(vHem.x));
          float bar = smoothstep(.009 + e.y, .009 - e.y, abs(lean - .075)) + smoothstep(.009 + e.y, .009 - e.y, abs(lean - .115));
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.82, .82, .80), clamp(across * bar, 0., 1.)); }` : ''}`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(vSurf.x + (1. - weaveShade) * .35 * isLeather, .12, 1.);')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vSurf.y;')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        {
          vec3 q = -vViewPosition, sx = dFdx(q), sy = dFdy(q), r1 = cross(sy, normal), r2 = cross(normal, sx);
          float det = dot(sx, r1);
          vec3 g = r1 * dot(slope, dFdx(vRest)) + r2 * dot(slope, dFdy(vRest));
          if (abs(det) > 1e-14) normal = normalize(normal + g / det * ${cape ? 'faceDirection * ' : ''}.8);
        }`)
      .replace('#include <opaque_fragment>', `
        // A little night sky caught on the edge, so black stays readable.
        float edge = pow(1. - abs(dot(normalize(vViewPosition), normal)), 4.);
        outgoingLight += vec3(.36, .37, .39) * edge * .10 * step(.001, vTint.a);
        if (vTint.a < -.5) outgoingLight = vec3(0.);
        #include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => (cape ? 'person-cape' : 'person');
  return m;
}
