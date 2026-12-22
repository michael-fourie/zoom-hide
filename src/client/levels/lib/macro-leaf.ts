import * as THREE from 'three';
import { bakeTexture, clamp, extend, fbm3, noise3, smoothstep } from '../../engine/kit';
import { Geo, type V3 } from './macro-geo';
import { SLOPE, VORB, bakeSlope, sssChunk } from './macro-mat';

/**
 * The one green leaf. Level 3 shows it at 1:1, level 2 shows the same leaf at 1/20 on the moss.
 * Midrib runs along +x, blade spans x -10..10. All of this maths is mirrored in LEAF_GLSL.
 */
export const LEAF_L = 10, SP = 2.3;
export const zc = (x: number) => 0.7 * Math.sin(x * 0.17);
const tooth = (x: number) => { const p = x * 1.18 - Math.floor(x * 1.18); return p < 0.8 ? Math.pow(p / 0.8, 1.3) : (1 - p) / 0.2; };
/** Half width of the blade at x (0 beyond the ends), side adds asymmetry. */
export function halfW(x: number, s: number, teeth = 1): number {
  const u = clamp((x + LEAF_L) / (2 * LEAF_L), 0, 1); const b = 17.3 * Math.pow(u, 0.55) * Math.pow(1 - u, 0.85);
  return b * (1 + 0.035 * Math.sin(x * 0.55 + s * 1.3)) + teeth * 0.3 * tooth(x + (s > 0 ? 0 : 0.4)) * smoothstep(0, 1.6, b);
}
/** Phase between lateral veins: integer = on a vein. */
export const veinPhase = (x: number, d: number, s: number) => (x - 0.75 * d - 0.035 * d * d + (s > 0 ? 0 : 0.9) + 0.12 * Math.sin(d * 1.3 + x * 0.7)) / SP;
interface Hole { x: number; z: number; r: number; seed: number }
export const HOLES: Hole[] = [{ x: 4.3, z: -2.7, r: 1.15, seed: 1 }, { x: -3.4, z: -6.0, r: 1.25, seed: 4 }, { x: 6.3, z: 0.95, r: 0.3, seed: 7 }];
export const holeR = (h: Hole, a: number) => h.r * (1 + 0.2 * Math.sin(2 * a + h.seed) + 0.1 * Math.sin(5 * a + h.seed * 2) - 0.1 * Math.abs(Math.sin(4.5 * a + h.seed)));
export const holeSdf = (x: number, z: number) => { let m = 9; for (const h of HOLES) m = Math.min(m, Math.hypot(x - h.x, z - h.z) - holeR(h, Math.atan2(z - h.z, x - h.x))); return m; };
export function onBlade(x: number, z: number, margin = 0): boolean {
  const d = z - zc(x); return Math.abs(d) < halfW(x, d < 0 ? -1 : 1, 0) - margin && Math.abs(x) < LEAF_L && holeSdf(x, z) > margin;
}
function shape(x: number, z: number): number {
  const c = z - zc(x), s = c < 0 ? -1 : 1, d = Math.abs(c), w = Math.max(0.3, halfW(x, s, 0)), e = Math.min(1.15, d / w);
  const ph = veinPhase(x, d, s), f = ph - Math.floor(ph);
  const quilt = Math.pow(Math.sin(Math.PI * f), 0.7) * 0.36 * smoothstep(0.15, 1.4, d) * (1 - 0.6 * smoothstep(0.75, 1, e));
  const wav = 0.5 * Math.sin(x * 0.42 + 0.6 * s) * e * e + 0.4 * Math.sin(x * 0.21 - 0.8) + 0.22 * Math.sin(x * 1.25 + s * 2 + Math.sin(x * 0.5) * 2) * e * e * e;
  const fold = 0.1 * d * (1 - 0.55 * e) - (s > 0 ? 0.75 : 0.3) * smoothstep(0.72, 1.1, e) * smoothstep(-7, 1, x * s);
  const mr = 0.3 * (1 - 0.6 * (x + 10) / 20), rib = 0.42 * (1 - 0.6 * (x + 10) / 20) * Math.sqrt(Math.max(0, 1 - (d / (mr * 1.25)) ** 2));
  const f2 = Math.min(f, 1 - f) * SP * 0.8; const vw = 0.13 * (1 - 0.6 * e); const lat = 0.1 * (1 - 0.7 * e) * Math.exp(-((f2 / vw) ** 2)) * smoothstep(0, 0.3, d);
  const tip = -0.5 * smoothstep(6.5, 10, x);
  return quilt + wav + fold + rib + lat + tip + 0.12 * (fbm3(x * 0.9, 3, z * 0.9, 3) - 0.45);
}
const H0 = 0.4 * Math.sin(-0.8);
/** Blade height, 0 near the centre. */
export const leafH = (x: number, z: number) => shape(x, z) - H0;

const HOLE_GLSL = HOLES.map((h) => `{ vec2 q=p-vec2(${h.x.toFixed(3)},${h.z.toFixed(3)}); float a=atan(q.y,q.x); float S=${h.seed.toFixed(1)}; m=min(m,length(q)-${h.r.toFixed(3)}*(1.+.2*sin(2.*a+S)+.1*sin(5.*a+S*2.)-.1*abs(sin(4.5*a+S)))); }`).join('\n');
export const LEAF_GLSL = /* glsl */ `${VORB}
float holeS(vec2 p){ float m=9.; ${HOLE_GLSL} return m; }
float zcF(float x){ return .7*sin(x*.17); }
float halfWF(float x,float s){ float u=clamp((x+10.)/20.,.0001,.9999); return 17.3*pow(u,.55)*pow(1.-u,.85)*(1.+.035*sin(x*.55+s*1.3)); }
// x: distance to midrib, y: distance to nearest lateral vein, z: 0..1 across the blade, w: side
vec4 leafF(vec2 p){ float c=p.y-zcF(p.x); float s=c<0.?-1.:1.,d=abs(c); float ph=(p.x-.75*d-.035*d*d+(s>0.?0.:.9)+.12*sin(d*1.3+p.x*.7))/2.3; float f=fract(ph); float g=.75+.07*d;
  return vec4(d,min(f,1.-f)*2.3/sqrt(1.+g*g),d/max(.3,halfWF(p.x,s)),s); }
float ridge(float d,float w){ return exp(-d*d/(w*w)); }
// vein network: x ridge height, y vein mask, z areole pillow
vec3 leafV(vec2 p){ vec4 L=leafF(p); vec2 q=p+.1*(vec2(zhNoise(p*2.1),zhNoise(p*2.1+9.))-.5);
  mat2 R=mat2(.8,L.w*.6,-L.w*.6,.8); vec3 v3=vorB(R*q*vec2(1.05,1.5),0.),v4=vorB(q*3.1+3.,0.),v5=vorB(q*8.+.15*zhNoise(p*9.),0.);
  float a=ridge(L.y,.085*(1.15-.7*L.z)),b=ridge(v3.x,.05),c=ridge(v4.x,.075),e=ridge(v5.x,.1);
  float m=max(max(a,.62*b),max(.36*c,.2*e)); float pil=smoothstep(0.,.45,v3.x)*.03+smoothstep(0.,.42,v4.x)*.028+smoothstep(0.,.45,v5.x)*.008;
  float mid=smoothstep(.42,.28,L.x/(1.-.6*(p.x+10.)/20.)); float fib=zhNoise(vec2(p.x*1.5,L.x*L.w*26.));
  return vec3(pil*(1.-mid)+.045*b+.02*c+.03*mid*fib,max(m,mid),pil); }
vec2 leafP(vec2 uv){ return (uv-.5)*vec2(21.,15.75); }`;
export const LEAF_UV = new THREE.Vector4(1 / 21, 1 / 15.75, 0.5, 0.5);

/** Middle and width of the square with extra detail around the way down. */
export const PATCH = { x: 1.45, z: 3.15 }, PW = 3.4;
export interface LeafMaps { color: THREE.Texture; slope: THREE.Texture; detail: THREE.Texture | null; patch: THREE.Texture | null }
/** drops: xyzr = centre x, z, radius, unused. Contact shadow and caustic are baked under them. */
export function bakeLeaf(r: THREE.WebGLRenderer, w: number, drops: THREE.Vector4[], sun: THREE.Vector3, detail: number, patch: number): LeafMaps {
  const size: [number, number] = [w, Math.round(w * 0.75)]; const D = drops.slice(0, 48); while (D.length < 48) D.push(new THREE.Vector4(99, 99, 0.01, 0));
  const sh = new THREE.Vector2(-sun.x, -sun.z).normalize();
  const color = bakeTexture(r, {
    size, repeat: false, uniforms: { dr: { value: D }, sh: { value: sh } },
    frag: `uniform vec4 dr[48]; uniform vec2 sh; ${LEAF_GLSL}
    float spot(vec2 p,vec2 c,float r){ vec2 q=p-c; return length(q)/r+.45*(zhFbm(p*1.3+c)-.5)+.16*(zhFbm(p*6.)-.5); }
    vec4 bake(vec2 uv){ vec2 p=leafP(uv); vec4 L=leafF(p); vec3 V=leafV(p); float n=zhFbm(p*.55),n2=zhFbm(p*2.3+5.),n3=zhFbm(p*11.);
      vec3 deep=vec3(.022,.115,.006),mid=vec3(.080,.27,.010),lime=vec3(.24,.46,.020);
      vec3 c=mix(deep,mid,smoothstep(.28,.62,n)); c=mix(c,lime,smoothstep(.5,.78,n2)*.5+.32*smoothstep(1.3,.0,L.y)*(1.-L.z*.5)*.8); 
      c*=.72+.62*n3; c*=.8+7.*V.z; c=mix(c,vec3(.36,.52,.12),V.y*.62);
      float ribm=smoothstep(.95,1.,V.y)*step(L.x,.45); c=mix(c,mix(vec3(.52,.62,.22),vec3(.42,.30,.12),smoothstep(-3.,-10.,p.x)*.55)*(.75+.45*zhNoise(vec2(p.x*2.,L.x*L.w*30.))),ribm*.85);
      // yellowing along the far margin and tip
      float yl=smoothstep(.62,1.02,L.z+.35*(n-.5)+.22*(n2-.5))*smoothstep(1.,6.,p.x+L.w*3.)+.9*smoothstep(7.2,9.6,p.x+n2*1.2); yl=clamp(yl,0.,1.)*(1.-.55*V.y*smoothstep(.2,0.,L.y));
      c=mix(c,vec3(.62,.44,.035)*(.75+.5*n3),yl*.93);
      float ed=smoothstep(.955,1.01,L.z+.03*(n2-.5)); c=mix(c,vec3(.30,.33,.05),ed*.6); c=mix(c,vec3(.22,.09,.02),smoothstep(.99,1.03,L.z+.06*(n2-.5))*.7*smoothstep(2.,8.,p.x));
      // necrotic spots: brown core, dark ring, chlorotic halo
      float s=spot(p,vec2(-4.7,4.1),1.25); s=min(s,spot(p,vec2(-2.7,5.3),.5)); s=min(s,spot(p,vec2(1.7,-5.6),.42)); s=min(s,spot(p,vec2(8.0,.9),.3)); s=min(s,spot(p,vec2(-7.6,1.6),.3));
      c=mix(c,vec3(.50,.46,.05)*(.7+.6*n3),smoothstep(1.75,1.05,s)*.85); c=mix(c,vec3(.085,.03,.012),smoothstep(1.06,.97,s)); c=mix(c,vec3(.32,.17,.07)*(.55+.9*n3)*(.8+.25*sin(s*34.)),smoothstep(.94,.84,s));
      // pinprick flecks
      vec3 fl=vorB(p*1.7+2.,0.); c=mix(c,vec3(.20,.10,.03),smoothstep(.07,.03,fl.z)*step(.72,fl.y)); vec3 f2=vorB(p*2.6+8.,0.); c=mix(c,vec3(.40,.50,.12),smoothstep(.2,.05,f2.z)*step(.78,f2.y)*.6);
      float h=holeS(p)+.05*(n3-.5); c=mix(c,vec3(.42,.36,.06),smoothstep(.42,.05,h)*.75); c=mix(c,vec3(.16,.07,.02),smoothstep(.13,.04,h));
      for(int i=0;i<48;i++){ vec4 d=dr[i]; vec2 q=(p-d.xy)/d.z; float l=length(q); if(l<3.){ float o=length(q-sh*.38),out1=smoothstep(.86,1.02,l); c*=1.-.62*smoothstep(1.55,.8,o)*out1; vec2 k=q-sh*1.3; c*=1.+2.8*exp(-dot(k,k)*9.)*out1+.6*exp(-abs(length(q-sh*.3)-1.02)*16.)*clamp(dot(normalize(q),sh),0.,1.); } }
      return vec4(sqrt(max(c,0.)),1.); }`,
  });
  const slope = bakeSlope(r, {
    size, world: [21, 15.75], G: 1.6, repeat: false,
    frag: `${LEAF_GLSL} float hgt(vec2 uv){ vec2 p=leafP(uv); return leafV(p).x*1.35+.012*zhFbm(p*7.); }
    vec2 aux(vec2 uv){ vec2 p=leafP(uv); vec3 V=leafV(p); vec4 L=leafF(p); return vec2(clamp(.45+.16*zhFbm(p*3.)+.18*V.y+.1*zhFbm(p*.8),0.,1.),V.y); }`,
  });
  const dt = !detail ? null : bakeSlope(r, {
    size: [detail, detail], world: [2.5, 2.5], G: 1.2,
    frag: `float hgt(vec2 uv){ vec2 w=.06*vec2(zhNoiseT(uv*12.,12.),zhNoiseT(uv*12.+5.,12.)); vec3 a=vorB(uv*13.+w*3.,13.),b=vorB(uv*62.+w*9.,62.); float v=smoothstep(.16,.02,a.x);
        return .016*v+(1.-v*.7)*.0085*(1.-pow(clamp(1.-b.x*2.4,0.,1.),2.))+.006*zhFbmT(uv,24.); }
      vec2 aux(vec2 uv){ vec2 w=.06*vec2(zhNoiseT(uv*12.,12.),zhNoiseT(uv*12.+5.,12.)); vec3 a=vorB(uv*13.+w*3.,13.),b=vorB(uv*62.+w*9.,62.); float v=smoothstep(.13,.02,a.x);
        return vec2(clamp(.32+.3*smoothstep(0.,.3,b.x)+.22*(b.y-.5)+.3*v,0.,1.),v); }`,
  });
  // The spot the camera dives into: every vein order plus the jigsaw of skin cells that level 4 then shows full size.
  const pt = !patch ? null : bakeSlope(r, {
    size: [patch, patch], world: [PW, PW], G: 1.6, repeat: false,
    frag: `${LEAF_GLSL}
    vec3 jig(vec2 p){ vec2 q=p*21.; q+=.34*(vec2(zhNoise(q*1.7),zhNoise(q*1.7+31.))-.5)+.42*vec2(sin(q.y*5.6+3.*zhNoise(q*.7)),sin(q.x*5.2+3.*zhNoise(q*.7+9.)))*.42; return vorB(q,0.); }
    // z: finest veins, islands about four cells across
    vec4 fin(vec2 p){ vec3 V=leafV(p),j=jig(p),v=vorB(p*4.6+.25*vec2(zhNoise(p*6.),zhNoise(p*6.+4.)),0.); float f=smoothstep(.085,.012,v.x)*(1.-V.y); return vec4(V.x*1.35,smoothstep(0.,.2,j.x),j.y,f); }
    vec2 P(vec2 uv){ return (uv-.5)*${PW.toFixed(2)}+vec2(${PATCH.x.toFixed(3)},${PATCH.z.toFixed(3)}); }
    float hgt(vec2 uv){ vec2 p=P(uv); vec4 k=fin(p); return k.x+.0052*k.y*(.75+.5*k.z)*(1.-.6*k.w)+.011*k.w+.003*zhFbm(p*30.); }
    vec2 aux(vec2 uv){ vec4 k=fin(P(uv)); return vec2(clamp(.12+.55*k.y+.30*(k.z-.5)+.12*zhFbm(P(uv)*9.),0.,1.),k.w); }`,
  });
  return { color, slope, detail: dt, patch: pt };
}

/** Glossy cuticle over translucent tissue. */
export function leafMaterial(maps: LeafMaps, key: string, o: { tint?: V3; bump?: number; gloss?: number; sss?: number } = {}): THREE.MeshPhysicalMaterial {
  const m = new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.5, clearcoat: o.gloss ?? 0.65, clearcoatRoughness: 0.27, envMapIntensity: 1.2, side: THREE.DoubleSide, vertexColors: true });
  extend(m, `leaf${key}${maps.detail ? 'D' : ''}${maps.patch ? 'Q' : ''}`, (s) => {
    s.uniforms.tC = { value: maps.color }; s.uniforms.tS = { value: maps.slope }; if (maps.detail) s.uniforms.tD = { value: maps.detail }; if (maps.patch) s.uniforms.tQ = { value: maps.patch };
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 zQ; varying vec3 zX,zZ;')
      .replace('#include <project_vertex>', '#include <project_vertex>\n zQ=uv*vec2(21.,15.75)-vec2(10.5,7.875); zX=normalize(normalMatrix*vec3(1.,0.,0.)); zZ=normalize(normalMatrix*vec3(0.,0.,1.));');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec2 zQ; varying vec3 zX,zZ; uniform sampler2D tC,tS${maps.detail ? ',tD' : ''}${maps.patch ? ',tQ' : ''};${SLOPE}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec2 zuv=(zQ+vec2(10.5,7.875))/vec2(21.,15.75); vec3 zc=texture2D(tC,zuv).rgb; vec4 zs=texture2D(tS,zuv); diffuseColor.rgb*=zc*zc*vec3(${(o.tint ?? [1, 1, 1]).map((x) => x.toFixed(3)).join(',')});
        ${maps.detail ? 'vec4 zd=texture2D(tD,zQ*.4),zd2=texture2D(tD,mat2(.8,.6,-.6,.8)*zQ*.17); diffuseColor.rgb*=.62+.72*zd.b+.2*(zd2.b-.45);' : ''}
        ${maps.patch ? `vec2 zpv=(zQ-vec2(${PATCH.x},${PATCH.z}))/${PW.toFixed(2)}+.5; vec4 zq=texture2D(tQ,zpv); float zm=smoothstep(.5,.34,length(zpv-.5)+.1*(zd2.b-.45)); diffuseColor.rgb=mix(diffuseColor.rgb,zc*zc*(.60+.80*zq.b+.2*(zd2.b-.45))*mix(vec3(1.),vec3(1.32,1.16,1.5),zq.a*.6),zm);` : ''}`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\n roughnessFactor=clamp(zs.b*1.15${maps.detail ? '+.16*(zd.b-.4)' : ''},.16,1.);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        vec3 zN0=normal; vec2 zg=zhSl(zs,1.6)${maps.detail ? '+zhSl(zd,1.2)*.7+zhSl(zd2,1.2)*vec2(.4)' : ''}; ${maps.patch ? 'zg=mix(zg,zhSl(zq,1.6)+zhSl(zd2,1.2)*vec2(.3),zm);' : ''} normal=zhBend(normal,zg*${(o.bump ?? 1).toFixed(2)},zX,zZ);`)
      .replace('#include <clearcoat_normal_fragment_maps>', '#include <clearcoat_normal_fragment_maps>\n clearcoatNormal=normalize(mix(zN0,normal,.32));')
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>\n${sssChunk([1.15, 1.25, 0.35], `${(o.sss ?? 1).toFixed(2)}*(1.05-.55*zs.a)`)}`);
  });
  return m;
}

/** Blade with real cut-outs, a thickened margin and callused rims. H may be overridden for curled dead leaves. */
export function bladeGeometry(nu: number, nv: number, H = leafH, holes = true): THREE.BufferGeometry {
  const pos: number[] = [], uv: number[] = [], col: number[] = [], ix: number[] = []; const inside: number[] = []; const nm = nv * 2 + 1;
  const push = (x: number, z: number, y: number, c = 1) => { pos.push(x, y, z); uv.push((x + 10.5) / 21, (z + 7.875) / 15.75); col.push(c, c, c); };
  const cell = (20 / nu) * 1.3;
  for (let i = 0; i <= nu; i++) {
    const t = i / nu; const x0 = -10 + 20 * (0.5 - 0.5 * Math.cos(Math.PI * (t * 0.9 + 0.05)) - 0.00616) / 0.98769;
    for (let j = -nv; j <= nv; j++) {
      let x = clamp(x0, -10, 10); const s = j < 0 ? -1 : 1, v = Math.pow(Math.abs(j) / nv, 1.35); let z = zc(x) + s * v * halfW(x, s);
      let sd = 9; if (holes) { sd = holeSdf(x, z); for (let k = 0; k < 3 && Math.abs(sd) < cell; k++) { const e = 0.01, gx = (holeSdf(x + e, z) - sd) / e, gz = (holeSdf(x, z + e) - sd) / e, g = Math.hypot(gx, gz) || 1; if (sd > 0.35 * cell) break; x -= gx / g * sd * 0.95; z -= gz / g * sd * 0.95; sd = holeSdf(x, z); } }
      inside.push(sd < -0.03 ? 1 : 0); push(x, z, H(x, z));
    }
  }
  for (let i = 0; i < nu; i++) for (let j = 0; j < nm - 1; j++) {
    const a = i * nm + j, b = a + nm, c = a + 1, d = b + 1; if (inside[a] + inside[b] + inside[c] + inside[d]) continue; ix.push(a, d, b, a, c, d);
  }
  // Rolled margin: continue the surface over the lip and under.
  const lip = (at: (k: number) => [number, number, number, number], n: number, close: boolean) => {
    const base = pos.length / 3; const R = 0.055;
    for (let k = 0; k <= n; k++) { const [x, z, ox, oz] = at(k); const y = H(x, z);
      for (let q = 0; q < 5; q++) { const a = (q / 4) * Math.PI; push(x + ox * R * Math.sin(a), z + oz * R * Math.sin(a), y - R * (1 - Math.cos(a)) * 1.2, 0.95 - 0.12 * q); } }
    for (let k = 0; k < n; k++) for (let q = 0; q < 4; q++) { const a = base + k * 5 + q, b = a + 5; if (close) ix.push(a, a + 1, b + 1, a, b + 1, b); else ix.push(a, b + 1, a + 1, a, b, b + 1); }
  };
  for (const s of [-1, 1]) for (let g = 0, run = -1; g <= nu; g++) {
    const id = (i: number) => i * nm + (s < 0 ? 0 : nm - 1); const ok = g < nu && !(holes && holeSdf(pos[id(g) * 3], pos[id(g) * 3 + 2]) < 0.04);
    if (ok && run < 0) run = g; if (!ok && run >= 0) { const r0 = run, n = g - 1 - run; if (n > 1) lip((k) => { const p = id(r0 + k) * 3; return [pos[p], pos[p + 2], 0, s]; }, n, s > 0); run = -1; }
  }
  if (holes) for (const h of HOLES) {
    const n = Math.max(24, Math.round(nu * 0.3)); const good = (k: number) => { const a = (k / n) * Math.PI * 2; const x = h.x + Math.cos(a) * holeR(h, a), z = h.z + Math.sin(a) * holeR(h, a); const d = z - zc(x); return Math.abs(d) < halfW(x, Math.sign(d)); };
    for (let k = 0; k < n; k++) if (good(k) && good(k + 1)) lip((q) => { const a = ((k + q) / n) * Math.PI * 2, R = holeR(h, a); return [h.x + Math.cos(a) * R, h.z + Math.sin(a) * R, -Math.cos(a), -Math.sin(a)]; }, 1, true);
  }
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setIndex(ix); geo.computeVertexNormals(); return geo;
}
/** Petiole continuing the midrib away from the base, sinking as it goes. */
export function petiole(g: Geo, seg: number, nv: number) {
  const y0 = leafH(-9.9, zc(-9.9));
  const pts: V3[] = [[-8.2, leafH(-8.2, zc(-8.2)) - 0.18, zc(-8.2)], [-9.3, y0 - 0.16, zc(-9.3)], [-10.4, y0 - 0.2, zc(-10) - 0.05], [-12.2, y0 - 0.35, -0.75], [-14.3, y0 - 0.75, -1.35], [-16.2, y0 - 1.25, -2.2], [-17.6, y0 - 1.6, -3.1]];
  g.tube(pts, (t, a) => (0.2 + 0.2 * smoothstep(0, 0.12, t) + 0.26 * t * t) * (1 - 0.18 * Math.max(0, Math.cos(a)) + 0.05 * Math.cos(a * 5)), (u, v, p) => { const n = noise3(p[0] * 2, u * 9, 3); if (v > 0.965) return [0.42, 0.3, 0.14]; if (v > 0.93) return [0.16, 0.08, 0.03]; return [0.24 + 0.16 * v + 0.1 * n, 0.33 - 0.2 * v + 0.05 * n, 0.07]; }, seg, nv);
}
