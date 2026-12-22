import * as THREE from 'three';
import { NOISE } from '../../engine/glsl';
import { extend } from '../../engine/kit';

/** Helpers shared by the leaf-skin and plant-cell levels. */
export const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
/** sRGB hex to a linear GLSL vec3 literal. */
export const g3 = (hex: THREE.ColorRepresentation) => { const c = new THREE.Color(hex); return `vec3(${c.r.toFixed(4)},${c.g.toFixed(4)},${c.b.toFixed(4)})`; };
export const gf = (n: number) => { const s = String(n); return /[.e]/.test(s) ? s : `${s}.`; };

/** Accumulates transformed, vertex-coloured geometry into one draw call. */
export class Bag {
  private p: number[] = []; private n: number[] = []; private c: number[] = []; private i: number[] = [];
  get tris() { return this.i.length / 3; }
  add(g: THREE.BufferGeometry, m: THREE.Matrix4 | null, color: THREE.ColorRepresentation, vary?: (v: THREE.Vector3, c: THREE.Color) => void): this {
    const base = this.p.length / 3, P = g.attributes.position, N = g.attributes.normal;
    const nm = m ? new THREE.Matrix3().getNormalMatrix(m) : null, v = new THREE.Vector3(), c = new THREE.Color(), k = new THREE.Color(color);
    for (let i = 0; i < P.count; i++) {
      v.fromBufferAttribute(P, i); c.copy(k); vary?.(v, c);
      if (m) v.applyMatrix4(m); this.p.push(v.x, v.y, v.z);
      v.fromBufferAttribute(N, i); if (nm) v.applyMatrix3(nm).normalize(); this.n.push(v.x, v.y, v.z);
      this.c.push(c.r, c.g, c.b);
    }
    if (g.index) for (let i = 0; i < g.index.count; i++) this.i.push(base + g.index.getX(i));
    else for (let i = 0; i < P.count; i++) this.i.push(base + i);
    return this;
  }
  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.setIndex(this.i); return g;
  }
}
export function trs(pos: THREE.Vector3, rot: THREE.Euler | THREE.Quaternion | null, s: number | THREE.Vector3): THREE.Matrix4 {
  const q = rot instanceof THREE.Quaternion ? rot : new THREE.Quaternion(); if (rot instanceof THREE.Euler) q.setFromEuler(rot);
  return new THREE.Matrix4().compose(pos, q, typeof s === 'number' ? V(s, s, s) : s);
}
export const aim = (dir: THREE.Vector3) => new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), dir.clone().normalize());

/** Swept tube along a smooth curve through `pts`; radius(t) may be zero at either end. Elliptical via `flat`. */
export function limb(pts: THREE.Vector3[], radius: (t: number) => number, seg = 24, rad = 10, flat = 1): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal');
  const pos: number[] = [], nor: number[] = [], idx: number[] = [];
  let up: THREE.Vector3 | null = null; const T = V(0, 0, 0), B = V(0, 0, 0), P = V(0, 0, 0);
  const len = curve.getLength();
  for (let i = 0; i <= seg; i++) {
    const t = i / seg; curve.getPoint(t, P); curve.getTangent(t, T);
    if (!up) { up = Math.abs(T.y) < 0.9 ? V(0, 1, 0) : V(1, 0, 0); }
    up = up.clone().addScaledVector(T, -up.dot(T)).normalize(); B.crossVectors(T, up);
    const r = radius(t), e = 0.004, dr = (radius(Math.min(1, t + e)) - radius(Math.max(0, t - e))) / ((Math.min(1, t + e) - Math.max(0, t - e)) * len);
    for (let j = 0; j <= rad; j++) {
      const a = (j / rad) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
      pos.push(P.x + (up.x * c * flat + B.x * s) * r, P.y + (up.y * c * flat + B.y * s) * r, P.z + (up.z * c * flat + B.z * s) * r);
      const n = V(up.x * c + B.x * s * flat, up.y * c + B.y * s * flat, up.z * c + B.z * s * flat).normalize().addScaledVector(T, -THREE.MathUtils.clamp(dr, -6, 6)).normalize();
      nor.push(n.x, n.y, n.z);
      if (i < seg && j < rad) { const k = i * (rad + 1) + j; idx.push(k, k + 1, k + rad + 1, k + 1, k + rad + 2, k + rad + 1); }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setIndex(idx); return g;
}
/** Sphere whose points are remapped by `fn(unitDir) -> position`; smooth normals, no visible seam. */
export function blob(w: number, h: number, fn: (d: THREE.Vector3) => THREE.Vector3): THREE.BufferGeometry {
  const g = new THREE.SphereGeometry(1, w, h); g.deleteAttribute('uv');
  const p = g.attributes.position as THREE.BufferAttribute, v = V(0, 0, 0);
  for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).normalize(); const q = fn(v); p.setXYZ(i, q.x, q.y, q.z); }
  g.computeVertexNormals();
  const n = g.attributes.normal as THREE.BufferAttribute;
  for (let r = 0; r <= h; r++) { // weld seam and poles
    const a = r * (w + 1), b = a + w; const s = V(n.getX(a) + n.getX(b), n.getY(a) + n.getY(b), n.getZ(a) + n.getZ(b)).normalize();
    n.setXYZ(a, s.x, s.y, s.z); n.setXYZ(b, s.x, s.y, s.z);
  }
  for (const r of [0, h]) { const s = V(0, 0, 0); for (let i = 0; i <= w; i++) s.add(v.fromBufferAttribute(n, r * (w + 1) + i)); s.normalize(); for (let i = 0; i <= w; i++) n.setXYZ(r * (w + 1) + i, s.x, s.y, s.z); }
  return g;
}
export function fib(n: number): THREE.Vector3[] {
  return Array.from({ length: n }, (_, i) => { const y = 1 - (2 * (i + 0.5)) / n, r = Math.sqrt(1 - y * y), a = i * 2.399963; return V(Math.cos(a) * r, y, Math.sin(a) * r); });
}
export function instances(g: THREE.BufferGeometry, m: THREE.Material, mats: THREE.Matrix4[], colors?: THREE.Color[], shadow = true): THREE.InstancedMesh {
  const im = new THREE.InstancedMesh(g, m, Math.max(1, mats.length)); im.count = mats.length;
  mats.forEach((x, i) => { im.setMatrixAt(i, x); if (colors) im.setColorAt(i, colors[i]); });
  im.castShadow = im.receiveShadow = shadow; im.computeBoundingSphere(); im.matrixAutoUpdate = false; return im;
}

export interface Tissue {
  /** GLSL statements. May read zhO (object pos), zhW (world pos), zhS (per-instance seed), zhNV; may write
   *  diffuseColor.rgb, zhR (roughness), zhH zhE (emissive). */
  body?: string; pars?: string;
  /** GLSL float expression of object-space `p` and seed `zhS`: bump height in world-ish units. `bumpF` is its
   *  highest frequency, used to fade it out before it aliases. */
  bump?: string; bumpF?: number; uniforms?: Record<string, THREE.IUniform>;
  /** Fresnel rim glow. */
  rim?: THREE.ColorRepresentation; rimK?: number; rimP?: number;
  /** Fake subsurface: wrapped sun light tinted by this colour (multiplied by albedo when sssAlbedo). */
  sss?: THREE.ColorRepresentation; sssK?: number;
  /** Extra varyings: attribute name -> glsl type. */
  attrs?: Record<string, string>;
  /** Replaces the view-space normal; expression in GLSL evaluated after bump. */
  normal?: string;
}
/** Adds procedural micro detail and cheap subsurface/rim light to a standard material. */
export function tissue<T extends THREE.Material>(m: T, key: string, o: Tissue): T {
  const at = Object.entries(o.attrs ?? {});
  extend(m, `tissue-${key}`, (s) => {
    Object.assign(s.uniforms, o.uniforms ?? {});
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\nvarying vec3 zhO; varying vec3 zhW; varying float zhS;\n${at.map(([n, t]) => `attribute ${t} ${n}; varying ${t} v_${n};`).join('\n')}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n zhO=position; vec4 zhw=vec4(position,1.); zhS=0.;
        #ifdef USE_INSTANCING\n zhw=instanceMatrix*zhw; zhS=fract(dot(instanceMatrix[3].xyz,vec3(3.173,1.717,7.391)));\n#endif\n zhW=(modelMatrix*zhw).xyz;\n${at.map(([n]) => `v_${n}=${n};`).join('\n')}`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\n${NOISE}\nvarying vec3 zhO; varying vec3 zhW; varying float zhS;\n${at.map(([n, t]) => `varying ${t} v_${n};`).join('\n')}
        ${o.pars ?? ''}
        ${o.bump ? `float zhHf(vec3 p){ ${/;/.test(o.bump) ? o.bump : `return ${o.bump};`} }` : ''}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n float zhR=roughness; vec3 zhE=vec3(0.); float zhPx=length(fwidth(zhW)); float zhNV=saturate(dot(normalize(vNormal),normalize(vViewPosition)));\n{ ${o.body ?? ''} }`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=clamp(zhR,.03,1.);')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n ${o.bump ? `{ vec3 dx=dFdx(zhO),dy=dFdy(zhO); float fd=1.-smoothstep(.22,.7,max(length(dx),length(dy))*${gf(o.bumpF ?? 20)}); if(fd>.01){
        float h0=zhHf(zhO); vec3 a=dFdx(-vViewPosition),b=dFdy(-vViewPosition); vec3 r1=cross(b,normal),r2=cross(normal,a); float d=dot(a,r1); fd*=length(a)/max(length(dx),1e-9); vec3 g=sign(d)*((zhHf(zhO+dx)-h0)*r1+(zhHf(zhO+dy)-h0)*r2)*fd; vec3 q=abs(d)*normal-g; if(dot(q,q)>1e-20) normal=normalize(q); } }` : ''}\n${o.normal ? `normal=${o.normal};` : ''}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        { vec3 zv=normalize(vViewPosition); float nv=saturate(dot(normal,zv)); totalEmissiveRadiance+=zhE;
          ${o.rim !== undefined ? `totalEmissiveRadiance+=${g3(o.rim)}*${gf(o.rimK ?? 0.5)}*pow(1.-nv,${gf(o.rimP ?? 2.5)});` : ''}
          ${o.sss !== undefined ? `#if NUM_DIR_LIGHTS>0\n vec3 zl=directionalLights[0].direction; float w=saturate(dot(normal,zl)*.5+.5); float bk=pow(saturate(dot(zv,-zl)*.5+.5),2.);
            totalEmissiveRadiance+=diffuseColor.rgb*${g3(o.sss)}*${gf(o.sssK ?? 0.6)}*(w*w*.7+bk*.6+.15);\n#endif` : ''}
        }`);
  });
  return m;
}
