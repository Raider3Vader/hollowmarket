import { BufferAttribute, BufferGeometry, Color, DoubleSide, MeshStandardMaterial, type MeshStandardMaterialParameters } from 'three';
import type { Model } from './models';
import { skinLayer } from './sdf';

/** All of a model's layers as one mesh, so a person costs one draw call. */
export function buildBody(m: Model): BufferGeometry {
  const pos: number[] = [], nor: number[] = [], idx: number[] = [], bones: number[] = [], w: number[] = [], col: number[] = [], surf: number[] = [];
  for (const l of m.layers) {
    const s = skinLayer(l), at = pos.length / 3, n = s.position.length / 3, c = new Color(l.color);
    // A loop: spreading a big list into push() can overflow the stack.
    const put = (to: number[], from: number[]) => { for (const x of from) to.push(x); };
    put(pos, s.position); put(nor, s.normal); put(bones, s.bones); put(w, s.weights);
    for (const i of s.index) idx.push(i + at);
    for (let i = 0; i < n; i++) { col.push(c.r, c.g, c.b); surf.push(l.rough, l.metal ?? 0, l.cloth ?? 0); }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('normal', new BufferAttribute(new Float32Array(nor), 3));
  g.setAttribute('color', new BufferAttribute(new Float32Array(col), 3));
  g.setAttribute('surf', new BufferAttribute(new Float32Array(surf), 3));
  g.setAttribute('skinIndex', new BufferAttribute(new Uint16Array(bones), 4));
  g.setAttribute('skinWeight', new BufferAttribute(new Float32Array(w), 4));
  g.setIndex(idx);
  return g;
}

/** Cloth and leather grain, plus a faint cool edge that keeps a black outfit
 *  readable against dark walls. `cape` surfaces use their uv for the grain. */
export function outfitMaterial(cape: boolean, o: MeshStandardMaterialParameters = {}) {
  const m = new MeshStandardMaterial({ roughness: 0.95, metalness: 0, side: cape ? DoubleSide : 0, vertexColors: !cape, ...o });
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vRest; varying vec3 vSurf;\n${cape ? 'attribute vec2 weave;' : 'attribute vec3 surf;'}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${cape ? 'vRest = vec3(weave, 0.); vSurf = vec3(.95, 0., 1.);' : 'vRest = position; vSurf = surf;'}`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vRest; varying vec3 vSurf;
        float gh(vec3 p){ p = fract(p * .3183 + .1); p *= 17.; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
        float gn(vec3 x){ vec3 i = floor(x), f = fract(x); f = f*f*(3.-2.*f);
          return mix(mix(mix(gh(i), gh(i+vec3(1,0,0)), f.x), mix(gh(i+vec3(0,1,0)), gh(i+vec3(1,1,0)), f.x), f.y),
                     mix(mix(gh(i+vec3(0,0,1)), gh(i+vec3(1,0,1)), f.x), mix(gh(i+vec3(0,1,1)), gh(i+vec3(1,1,1)), f.x), f.y), f.z); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        float wear = gn(vRest * 9.) * .6 + gn(vRest * 31.) * .4;
        diffuseColor.rgb *= .72 + wear * .56;`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(vSurf.x + (wear - .5) * .16, .1, 1.);')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vSurf.y;')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        {
          float px = length(fwidth(vRest));
          float fold = gn(vRest * vec3(24., 9., 24.)) * .006 * vSurf.z;
          float grain = vSurf.z > .5 ? (sin(vRest.x * 900.) + sin(vRest.y * 900.) + sin(vRest.z * 900.)) * .00013 : gn(vRest * 190.) * .0011;
          float hgt = fold * smoothstep(.02, .004, px) + grain * smoothstep(.0028, .0008, px) * (1. - vSurf.y);
          vec3 q = -vViewPosition, sx = dFdx(q), sy = dFdy(q), r1 = cross(sy, normal), r2 = cross(normal, sx);
          float det = dot(sx, r1);
          normal = normalize(abs(det) * normal - sign(det) * (dFdx(hgt) * r1 + dFdy(hgt) * r2));
        }`)
      .replace('#include <opaque_fragment>', `
        float rim = pow(1. - abs(dot(normalize(vViewPosition), normal)), 3.);
        outgoingLight += vec3(.34, .39, .45) * rim * mix(.1, .2, vSurf.z);
        #include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => (cape ? 'outfit-cape' : 'outfit');
  return m;
}
