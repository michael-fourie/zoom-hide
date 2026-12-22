import * as THREE from 'three';
import { NOISE } from '../../engine/glsl';
import { bakeTexture, extend, makeEnv, makeSun } from '../../engine/kit';

export type V3 = [number, number, number];
const g3 = (v: V3) => `vec3(${v.map((x) => x.toFixed(4)).join(',')})`;

/**
 * Atmosphere shared by the three molecular/quantum levels. Distance haze is measured from the plate's
 * centre, not from the camera, so the plate itself stays crisp while everything dissolves by `far`.
 */
export interface Haze { low: V3; mid: V3; high: V3; near: number; far: number; key: V3; glow: V3; time: { value: number } }
export const hazeGlsl = (h: Haze) => /* glsl */ `
vec3 qHaze(vec3 d){ vec3 c=mix(${g3(h.low)},${g3(h.mid)},smoothstep(-.75,-.12,d.y)); c=mix(c,${g3(h.high)},smoothstep(-.12,.5,d.y));
  float s=max(dot(normalize(d*vec3(1.,.35,1.)),normalize(${g3([h.key[0], 0.1, h.key[2]])})),0.); return c+${g3(h.glow)}*(pow(s,3.)*.6+pow(s,14.)*.4)*smoothstep(-.8,.05,d.y); }
`;

/** Levels 8, 9 and 10 sit in one another, so they share one lamp, one sky and no atmosphere of their own. */
export const KEY: V3 = [0.85, 0.95, 0.5];
export const still = (time: { value: number }): Haze => ({ low: [0, 0, 0], mid: [0, 0, 0], high: [0, 0, 0], glow: [0, 0, 0], near: 900, far: 1000, key: KEY, time });
export const molSun = (map: number, extent: number) => { const s = makeSun(KEY, 0xffeccc, 4.1, map, extent); s.shadow.normalBias = (extent / map) * 7; s.shadow.bias = -0.0008; return s; };
export const molEnv = (r: THREE.WebGLRenderer) => makeEnv(r, { top: 0xaed6e2, horizon: 0x5c978c, bottom: 0x21473c, intensity: 0.34, lights: [
  { dir: [0.7, 1, 0.45], color: 0xfff0d8, size: 0.3, intensity: 3 }, { dir: [-0.9, 0.5, -0.5], color: 0x86c8ff, size: 0.42, intensity: 1.2 }, { dir: [-0.2, 0.35, 1], color: 0xffb494, size: 0.32, intensity: 0.8 }] });

/**
 * The magnesium's glowing skin: slow granules of light with ember lanes between them. `p` is in level 10 units from the top of
 * the atom; level 9 draws the whole atom with it and level 10 continues the same pattern under the nucleus.
 */
export const MGSKIN = /* glsl */ `
float qBand(float w,float f){ return 1.-smoothstep(.1,.42,w*f); }
vec2 qMg(vec3 p){ float w=max(length(dFdx(p)),length(dFdy(p))); vec3 u=p+(vec3(zhNoise(p*.13),zhNoise(p*.13+9.),zhNoise(p*.13+17.))-.5)*7.;
  float a=1.-abs(zhNoise(u*.17)*2.-1.), b=1.-abs(zhNoise(u*.46+5.)*2.-1.), c=zhNoise(p*1.5+3.)-.5, d=zhNoise(p*4.3)-.5, e=zhNoise(p*11.)-.5;
  a*=a; b*=b; float lane=mix(0.50,a,qBand(w,.17))*.6+mix(0.50,b,qBand(w,.46))*.4; float fine=c*qBand(w,1.5)*.5+d*qBand(w,4.3)*.3+e*qBand(w,11.)*.2;
  return vec2(clamp(1.-lane*1.05+fine*.5,0.,1.3),lane); }
vec3 qMgCol(vec2 m){ return mix(vec3(.4,.1,.016),vec3(.8,.33,.062),smoothstep(.1,1.,m.x)); }
vec3 qMgGlow(vec2 m,float f){ return vec3(.2,.055,.007)*(.35+m.x)+vec3(.3,.1,.015)*pow(f,2.4); }
float qMgH(vec3 u,vec2 k){ float a=1.-abs(zhNoise(u*.17)*2.-1.),b=1.-abs(zhNoise(u*.46+5.)*2.-1.); return a*a*k.x+b*b*k.y; }
vec3 qMgBump(vec3 n,vec3 p){ float w=max(length(dFdx(p)),length(dFdy(p))),e=max(.12,w); vec2 k=vec2(.6*qBand(w,.17),.4*qBand(w,.46)); vec3 u=p+(vec3(zhNoise(p*.13),zhNoise(p*.13+9.),zhNoise(p*.13+17.))-.5)*7.;
  float h=qMgH(u,k); vec3 g=(vec3(qMgH(u+vec3(e,0.,0.),k),qMgH(u+vec3(0.,e,0.),k),qMgH(u+vec3(0.,0.,e),k))-h)/e; return normalize(n+(g-n*dot(g,n))*.38); }
`;

/** Camera-centred backdrop, always behind everything. */
export function hazeDome(h: Haze): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 24), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, uniforms: { uT: h.time },
    vertexShader: 'varying vec3 vD; void main(){ vD=position; vec4 p=projectionMatrix*vec4(mat3(viewMatrix)*position,1.); gl_Position=p.xyww; }',
    fragmentShader: `varying vec3 vD; uniform float uT; ${NOISE}${hazeGlsl(h)} void main(){ vec3 d=normalize(vD); vec3 c=qHaze(d); float n=zhFbm(d*2.6+vec3(0.,uT*.008,0.)+zhFbm(d*2.1+4.)*1.6); c*=.45+1.5*smoothstep(.3,.78,n); gl_FragColor=vec4(c,1.); }`,
  }));
  m.frustumCulled = false; m.renderOrder = -10;
  return m;
}

/** Packs a tileable height function into RG = surface tilt, B = height, A = second mask. `H(uv)` returns vec2(height, mask). */
export function bakeDetail(r: THREE.WebGLRenderer, size: number, frag: string, strength: number): THREE.Texture {
  return bakeTexture(r, {
    size, frag: `${frag}
    vec4 bake(vec2 uv){ float e=1./${size.toFixed(1)}; vec2 h=H(uv);
      vec2 g=vec2(H(uv+vec2(e,0.)).x-H(uv-vec2(e,0.)).x,H(uv+vec2(0.,e)).x-H(uv-vec2(0.,e)).x)*${strength.toFixed(3)}/(e*64.);
      return vec4(clamp(-g*.5+.5,0.,1.),h); }`,
  });
}

export interface QMat {
  key: string; haze: Haze;
  detail?: { tex: THREE.Texture; scale: number; normal: number; albedo: number; rough: number };
  /** Soft light bleeding past the terminator, tinted by the surface colour times this. */
  sss?: V3;
  rim?: { color: V3; power: number };
  uniforms?: Record<string, THREE.IUniform>;
  vPars?: string; vMain?: string; fPars?: string;
  /** Runs after vertex colour: may edit `diffuseColor.rgb`; `qD` (triplanar detail), `vQW` world pos, `qN` world normal, `qV` view dir are available. */
  color?: string;
  /** May edit `qWN` (bent world normal) and `roughnessFactor`. */
  normal?: string;
  emit?: string;
}
/** Adds triplanar micro detail, wrapped subsurface light, rim and plate-centred haze to a standard material. */
export function qmat(m: THREE.MeshStandardMaterial, o: QMat): THREE.MeshStandardMaterial {
  const d = o.detail;
  extend(m, `q-${o.key}`, (s) => {
    Object.assign(s.uniforms, o.uniforms ?? {}, { uT: o.haze.time }, d ? { tQD: { value: d.tex } } : {});
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vQW; varying vec3 vQN; ${o.vPars ?? ''}`)
      .replace('#include <project_vertex>', `#include <project_vertex>
        { vec4 q=vec4(transformed,1.); vec3 qn=objectNormal;
        #ifdef USE_INSTANCING
          q=instanceMatrix*q; qn=mat3(instanceMatrix)*qn;
        #endif
        vQW=(modelMatrix*q).xyz; vQN=normalize(mat3(modelMatrix)*qn); }
        ${o.vMain ?? ''}`);
    let f = s.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vQW; varying vec3 vQN; uniform float uT; ${d ? 'uniform sampler2D tQD;' : ''}
        ${NOISE}${hazeGlsl(o.haze)}
        vec4 qTri(sampler2D t,vec3 p,vec3 n,out vec3 bend){ vec3 w=pow(abs(n),vec3(4.)); w/=w.x+w.y+w.z;
          vec4 a=texture2D(t,p.zy),b=texture2D(t,p.xz+.37),c=texture2D(t,p.xy+.71);
          bend=vec3(0.,a.y-.5,a.x-.5)*2.*w.x+vec3(b.x-.5,0.,b.y-.5)*2.*w.y+vec3(c.x-.5,c.y-.5,0.)*2.*w.z; return a*w.x+b*w.y+c*w.z; }
        ${o.fPars ?? ''}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec3 qN=normalize(vQN); vec3 qV=normalize(cameraPosition-vQW); vec3 qBend=vec3(0.); vec4 qD=vec4(.5);
        ${d ? `qD=qTri(tQD,vQW*${d.scale.toFixed(4)},qN,qBend); diffuseColor.rgb*=1.+(qD.b-.5)*${(2 * d.albedo).toFixed(3)};` : ''}
        ${o.color ?? ''}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        vec3 qWN=inverseTransformDirection(normal,viewMatrix);
        ${d ? `qWN=normalize(qWN+qBend*${d.normal.toFixed(3)}); roughnessFactor=clamp(roughnessFactor+(.5-qD.b)*${d.rough.toFixed(3)},.08,1.);` : ''}
        ${o.normal ?? ''}
        normal=normalize((viewMatrix*vec4(qWN,0.)).xyz);`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n float qF=1.-clamp(dot(qWN,qV),0.,1.);
        ${o.rim ? `totalEmissiveRadiance+=${g3(o.rim.color)}*pow(qF,${o.rim.power.toFixed(2)});` : ''}
        ${o.sss ? `{ float l=dot(qWN,normalize(${g3(o.haze.key)})); float w=clamp((l+.55)/1.55,0.,1.)-clamp(l,0.,1.); totalEmissiveRadiance+=diffuseColor.rgb*${g3(o.sss)}*w; }` : ''}
        ${o.emit ?? ''}`)
      .replace('#include <fog_fragment>', `#include <fog_fragment>
        { float r=length(vQW.xz); float h=smoothstep(${o.haze.near.toFixed(2)},${o.haze.far.toFixed(2)},r); h=1.-(1.-h)*(1.-h); gl_FragColor.rgb=mix(gl_FragColor.rgb,qHaze(-qV),h); }`);
    // normal is needed before roughness is consumed, which three already guarantees (lights come later).
    s.fragmentShader = f;
  });
  return m;
}

/** Soft additive discs that always face the camera: halos and probability haze. */
export function haloMesh(items: { p: THREE.Vector3; r: number; c: V3; a: number; seed: number }[], time: { value: number }, haze: Haze, push = 0.35): THREE.Mesh {
  const g = new THREE.InstancedBufferGeometry(); const q = new THREE.PlaneGeometry(2, 2);
  g.index = q.index; g.setAttribute('position', q.attributes.position); g.instanceCount = items.length;
  g.setAttribute('aP', new THREE.InstancedBufferAttribute(new Float32Array(items.flatMap((i) => [i.p.x, i.p.y, i.p.z, i.r])), 4));
  g.setAttribute('aC', new THREE.InstancedBufferAttribute(new Float32Array(items.flatMap((i) => [i.c[0] * i.a, i.c[1] * i.a, i.c[2] * i.a, i.seed])), 4));
  const m = new THREE.Mesh(g, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, premultipliedAlpha: true, uniforms: { uT: time },
    vertexShader: `attribute vec4 aP,aC; varying vec2 vU; varying vec4 vC; varying float vK; void main(){ vU=position.xy; vC=aC; vec4 p=viewMatrix*vec4(aP.xyz,1.);
      vK=1.; p.xy+=position.xy*aP.w; p.z+=aP.w*${push.toFixed(3)}; gl_Position=projectionMatrix*p; }`,
    fragmentShader: `varying vec2 vU; varying vec4 vC; varying float vK; uniform float uT; ${NOISE}
      void main(){ float r=length(vU); if(r>1.) discard; float n=zhNoise(vec3(vU*2.3+vC.w*9.,uT*.12+vC.w))*.65+zhNoise(vec3(vU*5.1-vC.w*5.,uT*.17))*.35;
      float a=pow(1.-r,2.)*(.35+1.3*n); gl_FragColor=vec4(vC.rgb*a*vK*(.92+.08*sin(uT*1.3+vC.w*40.)),0.); }`,
  }));
  m.frustumCulled = false; m.renderOrder = 5;
  return m;
}

/** Tiny drifting sparks. */
export function motes(n: number, rng: () => number, time: { value: number }, box: V3, y0: number, color: V3, size: number): THREE.Points {
  const g = new THREE.BufferGeometry(); const p = new Float32Array(n * 3), s = new Float32Array(n);
  for (let i = 0; i < n; i++) { p[i * 3] = (rng() - 0.5) * box[0]; p[i * 3 + 1] = y0 + rng() * box[1]; p[i * 3 + 2] = (rng() - 0.5) * box[2]; s[i] = rng(); }
  g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('aS', new THREE.BufferAttribute(s, 1));
  const m = new THREE.Points(g, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, premultipliedAlpha: true, uniforms: { uT: time },
    vertexShader: `attribute float aS; uniform float uT; varying float vA; void main(){ vec3 q=position+vec3(sin(uT*.13+aS*40.),sin(uT*.21+aS*70.)*.6,cos(uT*.11+aS*90.))*.5;
      vec4 p=modelViewMatrix*vec4(q,1.); gl_Position=projectionMatrix*p; float px=${size.toFixed(3)}*(.4+aS)*projectionMatrix[1][1]*400./-p.z; gl_PointSize=clamp(px,1.,14.); vA=min(px,1.)*(.5+.5*sin(uT*(.5+aS)+aS*60.))*smoothstep(.5,2.,-p.z); }`,
    fragmentShader: `varying float vA; void main(){ float r=length(gl_PointCoord-.5)*2.; gl_FragColor=vec4(${g3(color)}*vA*pow(max(1.-r,0.),2.),0.); }`,
  }));
  m.frustumCulled = false; m.renderOrder = 6;
  return m;
}
