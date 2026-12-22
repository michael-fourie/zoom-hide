import * as THREE from 'three';
import { bakeTexture, clamp, extend, fbm3, noise3, smoothstep, type PbrMaps } from '../../engine/kit';
import { NOISE } from '../../engine/glsl';
import { cells, type V3 } from './macro-geo';
import { SLOPE, VORB, bakeSlope } from './macro-mat';

/**
 * The trunk is the middle of level 1's fallen log at 20:1. Everything on it is addressed by unrolled bark coordinates:
 * a = along the trunk, s = arc length around it from the crown (positive towards the camera), so nothing smears on the flanks.
 */
/** Level 1's log (its GLADE.logA, logX, logZ, logR). */
const GLADE = { logA: 0.42, logX: 1.6, logZ: 0.4, logR: 0.62 };
export const AXIS = -GLADE.logA;
const CA = Math.cos(AXIS), SA = Math.sin(AXIS), R = 12.9;
export const along = (x: number, z: number) => x * CA + z * SA;
export const across = (x: number, z: number) => -x * SA + z * CA;
/** Surface point for bark coordinates lifted h off the base cylinder. */
export const wrap = (a: number, s: number, h: number): V3 => { const f = s / R, c = (R + h) * Math.sin(f); return [a * CA - c * SA, (R + h) * Math.cos(f) - R, a * SA + c * CA]; };
export const outward = (s: number): THREE.Vector3 => { const f = s / R, c = Math.sin(f); return new THREE.Vector3(-c * SA, Math.cos(f), c * CA); };
const unroll = (x: number, z: number): [number, number] => [along(x, z), R * Math.asin(clamp(across(x, z) / R, -0.99, 0.99))];
export const LOG_ANCHOR = { x: 2.6, z: 1.8 };
const [AA, AS] = unroll(LOG_ANCHOR.x, LOG_ANCHOR.z);
/** Moss cushions: x, z, radius, height. */
export const CUSHIONS: [number, number, number, number][] = [
  [2.7, 1.9, 3.5, 0.75], [7.9, -0.4, 2.6, 0.8], [-5.2, 1.3, 2.3, 0.95], [-7.9, 6.6, 3.0, 0.9], [-2.4, 5.4, 2.4, 0.7], [2.9, -8.6, 2.7, 0.8], [-9.6, -3.2, 2.4, 0.8], [5.6, 10.4, 2.8, 0.9], [-3.9, -8.9, 2.2, 0.7], [10.8, 5.0, 2.4, 0.8], [9.4, -7.6, 2.4, 0.7],
];
const CU = CUSHIONS.map(([x, z, r, h]) => [...unroll(x, z), r, h]);
/** Spots where the bark is planed down so a landmark sits properly: x, z, radius. */
const FL = ([[-0.9, -2.0, 2.1], [0.4, -6.4, 2.0], [-5, -4, 1.9], [4.4, -5.3, 1.1], [-9, 3.9, 1.1]] as V3[]).map(([x, z, r]) => [...unroll(x, z), r]);

/* ---------- level 1's log, continued: same relief, same moss border as its shader draws ---------- */
/** Level 1's anchor: where our origin lies in its world. */
const L1: V3 = [GLADE.logX, 1.58114, GLADE.logZ];
const fr = (x: number) => x - Math.floor(x);
const gh = (x: number, y: number) => { let a = fr(x * 0.1031), b = fr(y * 0.1031), c = a; const d = a * (b + 33.33) + b * (c + 33.33) + c * (a + 33.33); a += d; b += d; c += d; return fr((a + b) * c); };
const gn = (x: number, y: number) => { const i = Math.floor(x), j = Math.floor(y), f = x - i, g = y - j, u = f * f * f * (f * (f * 6 - 15) + 10), v = g * g * g * (g * (g * 6 - 15) + 10); const p = gh(i, j), q = gh(i + 1, j), r = gh(i, j + 1), t = gh(i + 1, j + 1); return (p + (q - p) * u) * (1 - v) + (r + (t - r) * u) * v; };
/** zhFbm(vec2) on the CPU. */
const gf = (x: number, y: number) => { let s = 0, a = 0.5; for (let i = 0; i < 5; i++) { s += a * gn(x, y); const X = 1.6 * x - 1.2 * y + 7.3; y = 1.2 * x + 1.6 * y + 7.3; x = X; a *= 0.5; } return s; };
/** Height of level 1's trunk above our base cylinder. */
function parentH(a: number, f: number): number {
  const x = a / 20, u = Math.cos(f), c = Math.sin(f); const kn = fbm3(x * 0.9, c * 1.4 + 5, u * 1.4, 3) - 0.44, cush = Math.max(0, u) * 0.13 * Math.pow(Math.max(0, noise3(x * 3.1, c * 2.4, u * 2.4) - 0.3), 1.2);
  return 20 * (GLADE.logR * (1 + 0.16 * kn - 0.02 * x) + 0.035 * (noise3(x * 1.6, c * 7, u * 7) - 0.5) + cush - 0.02) + (0.5 - Math.cos(0.6 * x)) * u - R;
}
/** How mossy level 1 paints the same spot. */
function parentMoss(a: number, s: number, h: number): number { const p = wrap(a, s, h), Y = (L1[1] + p[1] / 20) * 2.2; return smoothstep(0.3, 0.6, Math.cos(s / R) * 0.75 + (gf((L1[0] + p[0] / 20) * 3.3 + Y, (L1[2] + p[2] / 20) * 3.3 + Y) - 0.5) * 1.5); }

export interface Surf { h: number; moss: number; cav: number; id: number }
export function surf(a: number, s: number): Surf {
  const x = a * CA - s * SA, z = a * SA + s * CA, d0 = Math.hypot(a, s), da = Math.hypot(a - AA, s - AS); const out = smoothstep(7.5, 16, d0);
  const wx = fbm3(x * 0.33, 1, z * 0.33, 3) - 0.45, wz = fbm3(x * 0.3, 9, z * 0.3, 3) - 0.45;
  const a1 = a + wx * 2.4, c1 = s + wz * 2.2; const [b1, id] = cells(a1 * 0.2, c1 * 0.62, 3); const [b2] = cells(a1 * 0.75 + 4, c1 * 2.0, 8);
  const plate = smoothstep(0.015, 0.24, b1), sub = smoothstep(0, 0.22, b2);
  const wob = (fbm3(x * 0.8, 4, z * 0.8, 3) - 0.45) * 0.75; let dome = 0, moss = 0;
  for (const [cx, cz, r, h] of CU) { const d = Math.hypot(a - cx, s - cz) / r + wob; if (d < 1.1) { dome = Math.max(dome, h * Math.sqrt(Math.max(0, 1 - d * d))); moss = Math.max(moss, smoothstep(1.02, 0.86, d)); } }
  const thin = smoothstep(0.57, 0.63, fbm3(x * 0.42 + 9, 2, z * 0.42, 3) + 0.08 * (1 - plate)); moss = Math.max(moss, thin * 0.95); dome = Math.max(dome, thin * 0.16);
  const h1 = d0 > 5 ? parentH(a, s / R) : 0;
  if (d0 > 5) { const n = fbm3(x * 0.5 + 3, 12, z * 0.5, 3), k = smoothstep(5, 11, d0 + 6 * (n - 0.45)), m = parentMoss(a, s, h1); moss = moss * (1 - k) + k * m; dome = Math.max(dome * (1 - 0.6 * k), k * m * (0.2 + 1.1 * Math.max(0, n - 0.35))); }
  const bark = 0.72 * plate + (id - 0.5) * 0.34 * plate + 0.17 * sub * plate + 0.28 * (fbm3(x * 1.1, 6, z * 1.1, 3) - 0.45) - 0.75;
  const k = moss * (1 - 0.35 * smoothstep(0, 0.3, dome)); let h = bark * (1 - 0.4 * out) * (1 - 0.55 * k - 0.3 * smoothstep(3.2, 1, da)) + dome + moss * 0.12 * fbm3(x * 1.7, 3, z * 1.7, 2);
  // level ground (not merely smooth) where the leaf lies
  if (da < 3) h += (0.52 + Math.tan(AS / R) * (s - AS) * smoothstep(2.4, 0.9, da) - h) * smoothstep(3, 0.8, da) * 0.92;
  for (const [fx, fz, r] of FL) { const w = smoothstep(r, r * 0.45, Math.hypot(a - fx, s - fz)); if (w > 0) { h += (0.06 + 0.12 * h - h) * w * 0.85; moss *= 1 - w; } }
  if (out > 0) h += (h1 + 0.35) * out;
  return { h, moss, cav: Math.min(plate, 0.45 + 0.55 * sub), id };
}

/** The plate sampled once in bark coordinates; the mesh, the props and the pick surface all read it. */
export class Bark {
  readonly h: Float32Array; readonly col: Float32Array;
  constructor(readonly n: number, readonly ext = 14) {
    const m = n + 1; this.h = new Float32Array(m * m); this.col = new Float32Array(m * m * 3);
    for (let j = 0; j < m; j++) for (let i = 0; i < m; i++) { const q = j * m + i, g = surf((i / n * 2 - 1) * ext, (j / n * 2 - 1) * ext); this.h[q] = g.h; this.col[q * 3] = g.moss; this.col[q * 3 + 1] = g.cav; this.col[q * 3 + 2] = g.id; }
  }
  private bi(f: (k: number) => number, a: number, s: number) { const n = this.n, u = clamp((a / this.ext * 0.5 + 0.5) * n, 0, n - 1e-3), v = clamp((s / this.ext * 0.5 + 0.5) * n, 0, n - 1e-3), i = Math.floor(u), j = Math.floor(v), k = j * (n + 1) + i; return (f(k) * (1 - u + i) + f(k + 1) * (u - i)) * (1 - v + j) + (f(k + n + 1) * (1 - u + i) + f(k + n + 2) * (u - i)) * (v - j); }
  height(a: number, s: number) { return this.bi((k) => this.h[k], a, s); }
  mossy(a: number, s: number) { return this.bi((k) => this.col[k * 3], a, s); }
  /** Bark coordinates of the surface above the point x, z. */
  under(x: number, z: number): [number, number] { const a = along(x, z), c = across(x, z); let s = R * Math.asin(clamp(c / R, -0.995, 0.995)); for (let k = 0; k < 3; k++) s = R * Math.asin(clamp(c / (R + this.height(a, s)), -0.995, 0.995)); return [a, s]; }
  y(x: number, z: number): number { const [a, s] = this.under(x, z); return (R + this.height(a, s)) * Math.cos(s / R) - R; }
  moss(x: number, z: number): number { const [a, s] = this.under(x, z); return this.mossy(a, s); }
}

/** Trunk surface: vertex colour carries moss, cavity and plate tint into the shader, uv the bark coordinates. */
export function logGeometry(b: Bark): THREE.BufferGeometry {
  const axis = (lo: number, hi: number) => { const v: number[] = []; const st = (b.ext * 2) / b.n; for (let i = 0; i <= b.n; i++) v.push(-b.ext + i * st); for (let x = b.ext, d = st; x < hi;) { d *= 1.07; x += d; v.push(x); } for (let x = -b.ext, d = st; x > lo;) { d *= 1.07; x -= d; v.unshift(x); } return v; };
  const A = axis(-31, 31), S = axis(-19, 26), m = A.length, l = S.length, i0 = A.findIndex((x) => Math.abs(x + b.ext) < 1e-6), j0 = S.findIndex((x) => Math.abs(x + b.ext) < 1e-6);
  const pos = new Float32Array(m * l * 3), col = new Float32Array(m * l * 3), uv = new Float32Array(m * l * 2);
  for (let j = 0; j < l; j++) for (let i = 0; i < m; i++) {
    const q = j * m + i, I = i - i0, J = j - j0; let h: number;
    if (I >= 0 && J >= 0 && I <= b.n && J <= b.n) { const k = J * (b.n + 1) + I; h = b.h[k]; col.set(b.col.subarray(k * 3, k * 3 + 3), q * 3); } else { const g = surf(A[i], S[j]); h = g.h; col.set([g.moss, g.cav, g.id], q * 3); }
    pos.set(wrap(A[i], S[j], h), q * 3); uv[q * 2] = A[i]; uv[q * 2 + 1] = S[j];
  }
  const ix: number[] = []; for (let j = 0; j < l - 1; j++) for (let i = 0; i < m - 1; i++) { const a = j * m + i; ix.push(a, a + m, a + 1, a + 1, a + m, a + m + 1); }
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('color', new THREE.BufferAttribute(col, 3)); geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); geo.setIndex(ix); geo.computeVertexNormals(); return geo;
}

/** parent = level 1's bark maps: they carry the large pattern outwards so the border runs through the same ridges. */
export function logMaterial(r: THREE.WebGLRenderer, size: number, parent: PbrMaps): THREE.MeshStandardMaterial {
  const B = `${VORB}
        // layered bark: long fibres, lifted scales, cross cracks
    vec4 bk(vec2 uv){ vec2 w=.05*vec2(zhNoiseT(uv*6.,6.),zhNoiseT(uv*6.+2.,6.)); vec2 q=uv+w; float fib=zhNoiseT(q*vec2(8.,64.),64.)*.6+zhNoiseT(q*vec2(16.,128.),128.)*.4;
      vec2 s1=vec2(q.x*4.,q.y*12.); vec3 a=vorB(s1*vec2(1.,.3333)*1.,4.); vec3 b=vorB(q*vec2(24.,24.),24.); vec3 c=vorB(q*9.+w*8.,9.);
      float sc=smoothstep(0.,.14,a.x),sd=smoothstep(0.,.12,b.x),se=smoothstep(0.,.1,c.x); float lum=zhFbmT(uv+.2,5.);
      float h=.42*sc+.30*se*(.5+c.y)+.16*sd*(.6+.5*b.y)+.16*fib+.16*lum; return vec4(h,min(sc,min(.35+.65*sd,.2+.8*se)),fib,c.y); }`;
  const map = bakeTexture(r, { size, frag: `${B} vec4 bake(vec2 uv){ vec4 k=bk(uv); float n=zhFbmT(uv,6.),n2=zhFbmT(uv+.5,22.); vec3 c=mix(vec3(.125,.052,.026),vec3(.235,.115,.062),k.z*.6+n*.5-.1); c=mix(c,vec3(.29,.235,.185),smoothstep(.45,.85,k.w*.6+n*.55)*.75); c=mix(c,vec3(.30,.115,.045),smoothstep(.62,.9,n2+.25*k.w)*.6);
    c*=.32+.68*k.y; c*=.6+.75*n2; vec3 v=vorB(uv*44.,44.); c=mix(c,vec3(.40,.44,.33),smoothstep(.2,.1,v.z)*step(.86,v.y)*k.y*.8); return vec4(sqrt(max(c,0.)),k.x); }` });
  const slope = bakeSlope(r, { size: [size, size], world: [4, 4], G: 4, frag: `${B} float hgt(vec2 uv){ return bk(uv).x*.24; } vec2 aux(vec2 uv){ vec4 k=bk(uv); return vec2(.62+.3*k.z,k.y); }` });
  const m = new THREE.MeshStandardMaterial({ roughness: 0.9, vertexColors: true });
  extend(m, 'log2', (s) => {
    s.uniforms.tB = { value: map }; s.uniforms.tL = { value: slope }; s.uniforms.tP = { value: parent.map }; s.uniforms.tPN = { value: parent.normalMap };
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 zW,zX,zZ; varying vec2 zU;').replace('#include <project_vertex>', `#include <project_vertex>
      zU=uv; zW=position; float zf=uv.y/${R.toFixed(3)}; zX=normalize(normalMatrix*vec3(${CA.toFixed(5)},0.,${SA.toFixed(5)})); zZ=normalize(normalMatrix*vec3(${(-SA).toFixed(5)}*cos(zf),-sin(zf),${CA.toFixed(5)}*cos(zf)));`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 zW,zX,zZ; varying vec2 zU; uniform sampler2D tB,tL,tP,tPN;${NOISE}${SLOPE}`)
      .replace('#include <color_fragment>', `const mat2 zR=mat2(.92,.39,-.39,.92); vec4 b0=texture2D(tB,zU*.25),b1=texture2D(tB,zR*zU*.71+.2); vec3 bc=b0.rgb*b0.rgb; vec3 bf=b1.rgb*b1.rgb; bc*=.45+3.2*dot(bf,vec3(.3333));
        vec4 l0=texture2D(tL,zU*.25),l1=texture2D(tL,zR*zU*.71+.2); float d0=length(zU),oo=smoothstep(6.,14.,d0+5.*(b1.a-.5));
        float ms=clamp(vColor.r+(b0.a-.5)*.5*step(.02,vColor.r)*step(vColor.r,.98),0.,1.); ms=smoothstep(.25,.6,ms); float cv=vColor.g;
        bc*=vec3(1.15,1.3,1.42)*mix(.14,1.,smoothstep(0.,.75,cv)); bc*=mix(vec3(.85,.8,.8),vec3(1.2,1.15,1.1),vColor.b); bc=mix(bc,bc*vec3(.75,1.25,.55)+vec3(.008,.02,.002),smoothstep(.75,.35,cv)*.6);
        vec2 pu=vec2((1.5708-zU.y/${R.toFixed(3)})*.477465,zU.x/32.); vec3 pb=texture2D(tP,pu).rgb; pb*=pb*vec3(1.35,1.05,.85)*PK; bc=mix(bc,pb*(.62+2.4*dot(bf,vec3(.3333))+.5*(b0.a-.4)),oo*.85);
        vec3 wp=vec3(${L1.map((v) => v.toFixed(5)).join(',')})+zW/20.; float mb=zhFbm(wp.xz*3.3+wp.y*2.2),mf=zhNoise(wp*49.5)*.55+.45*zhNoise(wp*110.);
        vec3 pm=vec3(.105,.185,.026)*PK*(.22+1.55*mf*mf+.35*mb)*mix(vec3(1.),vec3(1.55,1.2,.7),smoothstep(.45,.7,mb));
        vec3 mc=mix(vec3(.026,.050,.007),vec3(.082,.138,.018),b1.a*b1.a)*(.6+.8*b0.a); mc=mix(mc,pm*(.55+.9*b1.a),smoothstep(12.,20.,length(zW))*.9); mc*=mix(.3,1.,smoothstep(.5,1.7,length(zW.xz-vec2(${LOG_ANCHOR.x.toFixed(2)},${LOG_ANCHOR.z.toFixed(2)})))); diffuseColor.rgb=mix(bc,mc,ms);`.replace(/PK/g, '1.0'))
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=mix(l0.b*1.1,1.,ms);')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        { vec2 g=zhSl(l0,4.)*.9,h=zhSl(l1,4.)*.6; vec3 pn=texture2D(tPN,pu).xyz*2.-1.; vec3 gg=zX*(g.x+h.x-pn.y*oo)+zZ*(g.y+h.y+pn.x*oo); gg*=mix(1.,.22,ms); normal=normalize(normal-(gg-normal*dot(gg,normal))); }`);
  });
  return m;
}

/** Lichen rosettes draped over the bark. Atlas: left = grey-green shield lichen, right = orange sunburst. */
export function lichenMesh(r: THREE.WebGLRenderer, size: number, list: { x: number; z: number; r: number; kind: 0 | 1; rot: number }[], at: (x: number, z: number) => number, seg: number): THREE.Mesh {
  const F = `${VORB}
    // x height, y mask, z lobe id, w radius
    vec4 li(vec2 uv){ float k=step(.5,uv.x); vec2 p=vec2(fract(uv.x*2.),uv.y)*2.-1.; float l=length(p),a=atan(p.y,p.x)/6.28318; vec2 w=vec2(zhFbm(p*4.+k*9.),zhFbm(p*4.+20.+k*9.))-.48;
      float N=k>.5?16.:22.; vec3 v=vorB(vec2(a*N+N+w.x*1.6,log(l+.12)*(k>.5?5.2:6.4)+w.y*1.6),0.); vec3 u=vorB(p*(k>.5?15.:11.)+w*2.5,0.); float R=.80+.13*zhNoise(vec2(cos(a*6.28318),sin(a*6.28318))*2.2+k*5.);
      float edge=R-l+.16*smoothstep(0.,.35,v.x)-.10; float lobes=smoothstep(.0,.26,v.x); float mid=smoothstep(.62,.2,l); float wr=smoothstep(0.,.2,u.x);
      float h=mix(lobes*(.7+.3*v.y),wr*(.55+.5*u.y),mid); return vec4(h,smoothstep(-.012,.012,edge)*step(.05,max(lobes,mid)+.2),mix(v.y,u.y,mid),l); }`;
  const map = bakeTexture(r, { size: [size, size / 2], repeat: false, frag: `${F} vec4 bake(vec2 uv){ vec4 k=li(uv); float o=step(.5,uv.x); vec2 p=vec2(fract(uv.x*2.),uv.y)*2.-1.; float n=zhFbm(p*14.);
      vec3 g=mix(vec3(.13,.17,.10),vec3(.33,.39,.27),k.x*.8+.3*n); g=mix(g,vec3(.44,.50,.36),smoothstep(.55,.85,k.w)*.5); vec3 q=vorB(p*9.+3.,0.); g=mix(g,vec3(.17,.075,.035)*(.7+n),smoothstep(.26,.2,q.z)*step(.66,q.y)*step(k.w,.62));
      vec3 y=mix(vec3(.42,.13,.008),vec3(.80,.36,.02),k.x*.7+.35*n); vec3 q2=vorB(p*13.,0.); float cu=step(.5,q2.y)*step(k.w,.6); y=mix(y,vec3(.88,.46,.04),smoothstep(.36,.3,q2.z)*cu); y=mix(y,vec3(.60,.17,.008),smoothstep(.27,.2,q2.z)*cu);
      vec3 c=mix(g,y,o)*(.52+.55*smoothstep(0.,.5,k.x)); return vec4(sqrt(c),k.y); }` });
  const slope = bakeSlope(r, { size: [size, size / 2], world: [4, 2], G: 4, repeat: false, frag: `${F} float hgt(vec2 uv){ return li(uv).x*.05; } vec2 aux(vec2 uv){ return vec2(.7,1.); }` });
  const pos: number[] = [], uv: number[] = [], ix: number[] = [];
  for (const d of list) { const b = pos.length / 3; const c = Math.cos(d.rot), s = Math.sin(d.rot);
    for (let j = 0; j <= seg; j++) for (let i = 0; i <= seg; i++) { const u = i / seg * 2 - 1, v = j / seg * 2 - 1, x = d.x + u * d.r, z = d.z + v * d.r; const l = Math.hypot(u, v); pos.push(x, at(x, z) + 0.045 * (1 - 0.6 * clamp(l, 0, 1)) + 0.012, z); const p = (u * c - v * s) * 0.985, q = (u * s + v * c) * 0.985; uv.push((clamp(p * 0.5 + 0.5, 0.004, 0.996) + d.kind) / 2, q * 0.5 + 0.5); }
    for (let j = 0; j < seg; j++) for (let i = 0; i < seg; i++) { const mu = (i + 0.5) / seg * 2 - 1, mv = (j + 0.5) / seg * 2 - 1; if (Math.hypot(mu, mv) > 1.08) continue; const a = b + j * (seg + 1) + i; ix.push(a, a + seg + 1, a + 1, a + 1, a + seg + 1, a + seg + 2); } }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(ix); g.computeVertexNormals();
  const m = new THREE.MeshStandardMaterial({ roughness: 0.85, map, alphaTest: 0.5, alphaToCoverage: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.ZeroFactor, blendEquationAlpha: THREE.MaxEquation });
  extend(m, 'lichen', (s) => {
    s.uniforms.tL = { value: slope }; s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 zX,zZ;').replace('#include <project_vertex>', '#include <project_vertex>\n zX=normalize(normalMatrix*vec3(1.,0.,0.)); zZ=normalize(normalMatrix*vec3(0.,0.,1.));');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 zX,zZ; uniform sampler2D tL;${SLOPE}`).replace('#include <map_fragment>', 'vec4 zt=texture2D(map,vMapUv); diffuseColor=vec4(zt.rgb*zt.rgb,zt.a);')
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n normal=zhBend(normal,zhSl(texture2D(tL,vMapUv),4.)*.9,zX,zZ);');
  });
  return new THREE.Mesh(g, m);
}
