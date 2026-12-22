/**
 * The glade and its surroundings, shared by levels 0 and 1. Everything here is in metres around level 1's origin.
 * Both levels build the same ground, brook, trees, shrubs, tufts and ferns from this file, so the border between them has
 * the same thing on both sides and cannot be seen.
 */
import * as THREE from 'three';
import { bakeTexture, extend, fbm3, lerp, makeSun, mulberry32, noise3, smoothstep } from '../../engine/kit';
import type { BuildCtx, Look } from '../../engine/types';
import { atmos, barkMaps, forestEnv, GLADE, groundMaps, groundMaps0, hardMaterial, instanced, leafy, mixc, pebbleMaps, SUN, SUN_COLOR, turfMaps, VIEW, type Atmos, type Frame, type Inst } from './forest-common';
import { broadleaf, conifer, coniferProxy, coniferShade, CONIFERS, crownProxy, CROWNS, Geo, leafAtlas, leafMat } from './forest-trees';
import { fern, fernTexture, grassTuft, trunk } from './forest-plants';

/* ---------- the canopy's landscape, in level-0 units ---------- */
export const AX = 2.2, AY = 0.1, AZ = 1.0, WATER0 = -0.62;
export const CANOPY: Frame = { x: AX, y: AY, z: AZ, perUnit: 20 };
/** Border of level 1 inside level 0, in metres, and how far each level has to build the shared surroundings. */
export const RIM = { inner: 14, outer: 22 }, REACH0 = 52, REACH1 = 33;
export const FOREST_LOOK: Partial<Look> = { exposure: 1, saturation: 0.97, contrast: 1.12 };
export const riverX = (z: number) => -3.1 + 2.5 * Math.sin(z * 0.3 + 0.4) + 1.0 * Math.sin(z * 0.71 + 0.9);
export const riverD = (x: number, z: number) => { const s = 0.75 * Math.cos(z * 0.3 + 0.4) + 0.71 * Math.cos(z * 0.71 + 0.9); return Math.abs(x - riverX(z)) / Math.sqrt(1 + s * s); };
export const riverW = (z: number) => 0.72 + 0.3 * (noise3(z * 0.35, 7.7) - 0.4) * 2;
/** Rock outcrops: x, z, radius, height. */
export const TORS: [number, number, number, number][] = [[6.4, -4.6, 2.1, 1.7], [-7.6, 4.2, 1.5, 1.1]];
const hills = (x: number, z: number) => {
  const r = Math.hypot(x, z); let h = (fbm3(x * 0.085 + 3, z * 0.085 + 9, 1, 3) - 0.42) * 5.2 + (noise3(x * 0.45, z * 0.45, 4) - 0.5) * 0.35;
  h += smoothstep(16, 70, r) * (fbm3(x * 0.03 + 8, z * 0.03, 2, 3) * 22 - 5);
  for (const [tx, tz, tr, th] of TORS) h += th * 0.55 * Math.exp(-((x - tx) ** 2 + (z - tz) ** 2) / (tr * tr)); return h;
};
const wild = (x: number, z: number) => {
  let h = Math.max(hills(x, z), -0.25); const d = riverD(x, z), w = riverW(z);
  h = lerp(WATER0 + 0.16 + 0.1 * smoothstep(w, w + 0.8, d), h, smoothstep(w + 0.1, w + 3.6, d)); return d < w ? lerp(WATER0 - 0.32, h, smoothstep(w * 0.35, w, d)) : h;
};

/* ---------- the glade, in metres ---------- */
/** Signed distances in the log's frame: along, across. */
export const logFrame = (x: number, z: number): [number, number] => { const c = Math.cos(GLADE.logA), s = Math.sin(GLADE.logA), dx = x - GLADE.logX, dz = z - GLADE.logZ; return [dx * c - dz * s, dx * s + dz * c]; };
export const inLog = (x: number, z: number, m: number) => { const [a, c] = logFrame(x, z); return Math.abs(a) < GLADE.logL / 2 + m && Math.abs(c) < GLADE.logR * 0.9 + m; };
export const inBoulder = (x: number, z: number, m: number) => GLADE.boulders.some((b) => Math.hypot(x - b.x, z - b.z) < b.s * 0.9 + m);
export const streamZ = (x: number) => 6.6 + 1.25 * Math.sin(x * 0.24 + 0.4) + 0.45 * Math.sin(x * 0.61);
export const streamDist = (x: number, z: number) => { const d = 0.3 * Math.cos(x * 0.24 + 0.4) + 0.27 * Math.cos(x * 0.61); return (z - streamZ(x)) / Math.sqrt(1 + d * d); };
/** Brook surface: level through the glade, then tumbling down to the river. */
export const streamY = (x: number) => lerp((WATER0 - AY) * 20, -0.2, smoothstep(-41, -15, x));
const streamOn = (x: number) => (1 - smoothstep(38, 50, x)) * smoothstep(-48, -38, x);
const soft = (x: number, z: number) => (fbm3(x * 0.15 + 4, z * 0.15 + 1, 2, 3) - 0.42) * 1.7 + (noise3(x * 0.8, z * 0.8, 3) - 0.5) * 0.14;
export const ground = (x: number, z: number) => {
  const r = Math.hypot(x, z), k = smoothstep(15, 52, r); let h = k < 1 ? Math.max(soft(x, z), -0.02) : 0; if (k > 0) h = lerp(h, (wild(AX + x / 20, AZ + z / 20) - AY) * 20, k);
  const on = streamOn(x), d = Math.abs(streamDist(x, z)); if (on <= 0 || d > 14) return h;
  const y = streamY(x), w = 0.95 + 0.3 * (noise3(x * 0.5, z * 0.5, 9) - 0.5); let s = lerp(y + 0.22, h, smoothstep(0.9, 3.4 + Math.min(9, Math.max(0, h - y - 0.4) * 1.5), d)); if (d < w + 0.35) s -= 0.52 * (1 - smoothstep(w * 0.45, w + 0.35, d));
  return lerp(h, s, on);
};
/** The same land in level-0 units. */
export const canopyGround = (x: number, z: number) => AY + ground((x - AX) * 20, (z - AZ) * 20) / 20;

/** Clear radius around the log, metres. */
const CLEAR = 9;
/**
 * Tallest thing that may stand here without hiding the glade from the game's one viewing direction, or shading it.
 * Grows from 0 at the edge of the clearing, so the wood steps up from saplings to full trees.
 */
export const headroom = (x: number, z: number) => {
  const dx = x - GLADE.logX, dz = z - GLADE.logZ, f = dx * VIEW[0] + dz * VIEW[1], s = Math.abs(dx * VIEW[1] - dz * VIEW[0]), d = Math.hypot(dx, dz); if (d < CLEAR) return 0;
  const chord = Math.sqrt(Math.max(0, CLEAR * CLEAR - s * s)); const v = f < 0 ? (d - CLEAR) * 7 : Math.max((s - CLEAR) * 2.4, (f - chord) / 0.8);
  const l = Math.hypot(SUN[0], SUN[2]), al = (dx * SUN[0] + dz * SUN[2]) / l, ac = Math.abs(dx * SUN[2] - dz * SUN[0]) / l, R = 6.5; const u = al < 0 ? 99 : Math.max((ac - R) * 3, (al - Math.sqrt(Math.max(0, R * R - ac * ac))) * 0.95);
  return Math.min(v, u, 99);
};
/** 0 = shaded litter floor, 1 = open turf. */
export const turf = (x: number, z: number) => { const h = headroom(x + (noise3(x * 0.3, z * 0.3, 31) - 0.5) * 5, z + (noise3(x * 0.3, z * 0.3, 32) - 0.5) * 5); return (1 - smoothstep(3, 13, h)) * smoothstep(1.0, 1.7, Math.abs(streamDist(x, z))) * (0.35 + 0.65 * smoothstep(0.30, 0.46, noise3(x * 0.36 + 2, z * 0.36, 8))); };

/* ---------- light ---------- */
export function forestLight(ctx: BuildCtx, scene: THREE.Scene, extent: number): THREE.DirectionalLight {
  scene.environment = forestEnv(ctx.renderer, new THREE.Color(0.095, 0.115, 0.055), 0.48); scene.fog = new THREE.FogExp2(new THREE.Color(0.55, 0.54, 0.46), 0.003);
  const sun = makeSun(SUN, SUN_COLOR, 3.7, ctx.q(1024, 2048, 2048), extent); sun.shadow.bias = -0.0005; sun.shadow.normalBias = 0.02; scene.add(sun); return sun;
}

/* ---------- ground ---------- */
export const PAL = {
  leaf: [[0.155, 0.235, 0.036], [0.21, 0.26, 0.042], [0.115, 0.205, 0.046], [0.27, 0.27, 0.046]], autumn: [[0.62, 0.27, 0.030], [0.70, 0.40, 0.045], [0.50, 0.105, 0.028], [0.62, 0.20, 0.03]], birch: [[0.60, 0.46, 0.06], [0.34, 0.33, 0.05]], fir: [[0.088, 0.150, 0.050], [0.066, 0.125, 0.066], [0.115, 0.165, 0.045]],
};
const c1 = [0.11, 0.078, 0.042], cMoss = [0.075, 0.11, 0.032], cGravel = [0.35, 0.31, 0.25];
/** Aerial ground colour, level-0 coordinates. */
export function wildColor(x: number, z: number, y: number, slope: number): [number, number, number] {
  const d = riverD(x, z), w = riverW(z); let c = mixc(c1, cMoss, smoothstep(0.35, 0.65, noise3(x * 0.9, z * 0.9, 2)));
  c = mixc(c, cGravel, (1 - smoothstep(w + 0.05, w + 0.6, d + (noise3(x * 2, z * 2, 1) - 0.5) * 0.5)) * 0.95); c = mixc(c, cGravel, 1 - smoothstep(0.7, 0.88, slope));
  if (y < WATER0) c = mixc(c, [0.2, 0.2, 0.15], 0.6);
  const far = smoothstep(26, 44, Math.hypot(x, z)); return mixc(c, mixc([0.06, 0.09, 0.03], [0.2, 0.15, 0.04], smoothstep(0.45, 0.7, noise3(x * 0.25, z * 0.25, 8))), far).map((v) => v * 1.5) as [number, number, number];
}
export const WILD_FN = 'vec3 zhWild(vec2 u){ vec4 a=texture2D(tW,u),b=texture2D(tW,u*.31+.4); return a.rgb*a.rgb*2.2*(.5+1.3*b.g*b.g); }';
const cL = [0.30, 0.185, 0.088], cS = [0.12, 0.085, 0.052], cG = [0.15, 0.20, 0.045], cGold = [0.30, 0.255, 0.09], cGr = [0.44, 0.40, 0.34], cM = [0.12, 0.19, 0.035];
function gladeColor(x: number, z: number, y: number): [number, number, number] {
  const t = turf(x, z), d = Math.abs(streamDist(x, z)); let c = mixc(cL, cS, smoothstep(0.35, 0.7, noise3(x * 0.7, z * 0.7, 4))); c = mixc(c, cM, smoothstep(0.55, 0.72, noise3(x * 0.55 + 7, z * 0.55, 6)) * 0.85); c = mixc(c, mixc(cG, cGold, smoothstep(0.35, 0.7, noise3(x * 0.4, z * 0.4, 11))), t);
  c = mixc(c, cGr, (1 - smoothstep(0.9, 1.7, d + (noise3(x * 1.3, z * 1.3, 2) - 0.5) * 0.7)) * 0.95); const sy = streamY(x), wet = d < 4 ? 1 - smoothstep(sy, sy + 0.12, y) : 0; c = mixc(c, [c[0] * 0.5, c[1] * 0.5, c[2] * 0.45], wet); if (inLog(x, z, 0.15)) c = mixc(c, cS, 0.8);
  let ao = 2; for (const b of GLADE.boulders) ao *= lerp(0.42, 1, smoothstep(b.s * 0.72, b.s * 1.45, Math.hypot(x - b.x, z - b.z)));
  const [la, lc] = logFrame(x, z); ao *= lerp(0.45, 1, Math.max(smoothstep(0.35, 1.05, Math.abs(lc)), smoothstep(3.6, 4.2, Math.abs(la)))); return [c[0] * ao, c[1] * ao, c[2] * ao];
}
/** Glade floor out to REACH0, blending into the aerial ground's colours and texture on the way. */
export function gladeGround(ctx: BuildCtx, A: Atmos, half: number, seg: number, inner: number): THREE.Mesh {
  const { renderer, q } = ctx; const g = new THREE.PlaneGeometry(2, 2, seg, seg); g.rotateX(-Math.PI / 2); const p = g.attributes.position as THREE.BufferAttribute, uv = g.attributes.uv as THREE.BufferAttribute; const w = (u: number) => inner * u + (half - inner) * u * u * u * u * u;
  for (let i = 0; i < p.count; i++) { const x = w(p.getX(i)), z = w(p.getZ(i)); p.setXYZ(i, x, ground(x, z), z); uv.setXY(i, x * 0.42, z * 0.42); }
  g.computeVertexNormals(); const n = g.attributes.normal, col = new Float32Array(p.count * 4);
  for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), k = smoothstep(26, 46, Math.hypot(x, z)); let c = k < 1 ? gladeColor(x, z, y) : [0, 0, 0]; if (k > 0) c = mixc(c, wildColor(AX + x / 20, AZ + z / 20, AY + y / 20, n.getY(i)), k); col.set(c, i * 4); col[i * 4 + 3] = turf(x, z) - 1.6 * (1 - smoothstep(0.95, 1.6, Math.abs(streamDist(x, z)) + (noise3(x * 1.3, z * 1.3, 2) - 0.5) * 0.7)); }
  g.setAttribute('color', new THREE.BufferAttribute(col, 4));
  const gm = groundMaps(renderer, q(512, 1024, 1024)), pm = pebbleMaps(renderer, 512), tm = turfMaps(renderer, q(512, 1024, 1024)), wm = groundMaps0(renderer, 512); const m = new THREE.MeshStandardMaterial({ map: gm.map, normalMap: gm.normalMap, roughness: 0.92, vertexColors: true });
  extend(m, 'zhGlade', (s) => { Object.assign(s.uniforms, { tT: { value: tm.map }, tTN: { value: tm.normalMap }, tP: { value: pm.map }, tPN: { value: pm.normalMap }, tW: { value: wm.map }, tWN: { value: wm.normalMap } });
    s.fragmentShader = s.fragmentShader.replace('#include <map_fragment>', `vec2 wu=(vG.xz/20.+vec2(${AX.toFixed(2)},${AZ.toFixed(2)}))*.8; float wk=smoothstep(26.,46.,length(vG.xz)); vec4 zhU=texture2D(map,vMapUv*.23+.4); float tm=smoothstep(.12,.42,vColor.a+(zhU.g-.6)*.7); vec4 zhT=mix(texture2D(map,vMapUv),texture2D(tT,vMapUv*1.9)*1.12,tm); float pb=smoothstep(-.25,-.6,vColor.a+(zhU.g-.6)*.5); zhT=mix(zhT,texture2D(tP,vMapUv*1.3),pb); vec2 fu=mat2(.8,.6,-.6,.8)*vMapUv; float zhD=mix(texture2D(map,fu*6.).g/max(.05,textureLod(map,fu,12.).g),texture2D(tT,fu*9.).g/max(.05,textureLod(tT,fu,12.).g),tm); zhD=mix(mix(1.,zhD*zhD,.6),1.,pb); diffuseColor.rgb*=mix(zhT.rgb*zhT.rgb*2.4*(.55+1.1*zhU.g*zhU.g)*zhD,zhWild(wu),wk);`)
      .replace('#include <common>', `#include <common>\nuniform sampler2D tT,tTN,tP,tPN,tW,tWN; ${WILD_FN}`).replace('#include <normal_fragment_maps>', 'vec3 mapN=mix(mix(mix(texture2D(normalMap,vNormalMapUv),texture2D(tTN,vNormalMapUv*1.9),tm),texture2D(tPN,vNormalMapUv*1.3),pb),texture2D(tWN,wu),wk).xyz*2.-1.; normal=normalize(tbn*mapN);'); });
  const mesh = new THREE.Mesh(g, atmos(m, A)); mesh.receiveShadow = true; return mesh;
}

/* ---------- brook ---------- */
export const rippleMap = (renderer: THREE.WebGLRenderer) => bakeTexture(renderer, { size: 256, frag: 'float H(vec2 u){ return zhFbmT(u,6.)+.5*zhNoiseT(u*22.,22.); } vec4 bake(vec2 uv){ float e=1./256.; vec2 g=vec2(H(uv+vec2(e,0.))-H(uv-vec2(e,0.)),H(uv+vec2(0.,e))-H(uv-vec2(0.,e)))*9.; vec3 n=normalize(vec3(-g,1.)); return vec4(n*.5+.5,1.); }' });
export function brook(renderer: THREE.WebGLRenderer, A: Atmos): THREE.Mesh {
  const ripple = rippleMap(renderer), g = new Geo(); let pr: number[] = []; const M = 230;
  for (let i = 0; i <= M; i++) { const x = -48 + (i / M) * 94, z = streamZ(x), dz = (streamZ(x + 0.05) - z) / 0.05, nl = Math.hypot(1, dz); const ro: number[] = []; for (let k = 0; k <= 8; k++) { const o = (k / 4 - 1) * 1.45; const px = x - (dz / nl) * o, pz = z + o / nl, y = streamY(px); ro.push(g.vert(new THREE.Vector3(px, y, pz), new THREE.Vector3(0, 1, 0), x, o, Math.max(0, y - ground(px, pz)))); } if (i) for (let k = 0; k < 8; k++) g.quadIdx(pr[k], pr[k + 1], ro[k + 1], ro[k]); pr = ro; }
  const wm = new THREE.MeshStandardMaterial({ color: 0x050807, roughness: 0.17, transparent: true, side: THREE.DoubleSide, envMapIntensity: 0.75, vertexColors: true }); atmos(wm, A);
  extend(wm, 'zhBrook3', (s) => { s.uniforms.tN = { value: ripple }; s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vF;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvF=uv;'); s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D tN; varying vec2 vF;').replace('#include <color_fragment>', 'float dep=vColor.r;').replace('#include <normal_fragment_maps>', 'vec3 rn=texture2D(tN,vF*vec2(.35,.8)+vec2(uT*.05,0.)).xyz+texture2D(tN,vF*vec2(1.1,1.9)+vec2(uT*.09,.3)).xyz-1.; normal=normalize((viewMatrix*vec4(normalize(vec3(rn.x*.3,1.,rn.y*.3)),0.)).xyz);')
    .replace('#include <opaque_fragment>', `{ vec3 V=normalize(cameraPosition-vWP); float F=pow(1.-saturate(dot(V,normalize(vec3(rn.x*.2,1.,rn.y*.2)))),5.); float fall=smoothstep(-14.,-24.,vF.x)*.35; float fo=smoothstep(.06,.0,dep)*smoothstep(.5,.75,zhNoise(vF*vec2(5.,16.)-vec2(-uT*.9,0.)))*.5; fo=max(fo,fall*smoothstep(.5,.8,zhNoise(vF*vec2(1.6,4.)-vec2(-uT*1.4,0.)))); outgoingLight=vec3(.012,.026,.022)+min(totalSpecular,vec3(2.))*.45+fo*vec3(.7,.66,.55); diffuseColor.a=clamp(.18+dep*1.9+F*.9+fo,0.,.96)*smoothstep(0.,.02,dep)*smoothstep(46.,40.,vF.x); }\n#include <opaque_fragment>`); });
  const w = new THREE.Mesh(g.build(), wm); w.receiveShadow = true; w.renderOrder = 2; return w;
}

/* ---------- trees, shrubs, tufts, ferns ---------- */
export interface Plants { crowns: Inst[][]; shrubs: Inst[][]; trunks: Inst[]; tufts: Inst[]; ferns: Inst[][] }
/** One planting plan for both levels; order and randomness never depend on quality. */
let plan: Plants | null = null;
function planting(): Plants {
  if (plan) return plan; const P: Plants = { crowns: [[], [], [], [], []], shrubs: [[], []], trunks: [], tufts: [], ferns: [[], []] }; const rng = mulberry32(90210);
  const rgb = (c: number[], k: number) => new THREE.Color(c[0] * k, c[1] * k, c[2] * k);
  const river = (x: number, z: number) => { const X = AX + x / 20, Z = AZ + z / 20; return riverD(X, Z) - riverW(Z); };
  const S = 7.6; for (let j = -9; j <= 9; j++) for (let i = -8; i <= 8; i++) {
    const x = (i + (j & 1) * 0.5) * S + (rng() - 0.5) * 4.6, z = j * S * 0.87 + (rng() - 0.5) * 4.6, a = rng(), b = rng(), c = rng(), d = rng(), r = Math.hypot(x, z), room = headroom(x, z), sd = Math.abs(streamDist(x, z));
    if (r > REACH0 || river(x, z) < 0.34 + 0.2 * a || sd < 1.9 + a) continue; let h = (12.5 + 7.5 * c) * lerp(0.86, 1.3, smoothstep(24, 50, r)); if (room < 3.2) continue; h = Math.min(h, room * (0.75 + 0.25 * c)); if (sd < 4) h *= 0.75; const y = ground(x, z); const X = AX + x / 20, Z = AZ + z / 20, v = 0.8 + 0.42 * b;
    const con = noise3(X * 0.27 + 2, Z * 0.27 + 5, 5) + (d - 0.5) * 0.34, aut = noise3(X * 0.34 + 40, Z * 0.34, 7) + (a - 0.5) * 0.34; const dx = x - GLADE.logX, dz = z - GLADE.logZ, back = -(dx * VIEW[0] + dz * VIEW[1]);
    if (con > (back > 6 ? 0.47 : 0.58) && h > 6) P.crowns[a < 0.55 ? 3 : 4].push({ x, y: y - 0.2, z, s: h * 1.12, sy: h * 1.22, ry: c * 6.28, rx: (d - 0.5) * 0.06, rz: (b - 0.5) * 0.06, c: rgb(PAL.fir[Math.floor(b * 2.99)], v) });
    else { let k: number, col: number[]; if (aut > 0.6) { k = d < 0.35 ? 2 : d < 0.7 ? 0 : 1; col = k === 2 ? PAL.birch[0] : PAL.autumn[Math.floor(b * 3.99)]; } else { k = d < 0.42 ? 0 : d < 0.82 ? 1 : 2; col = k === 2 ? PAL.birch[1] : PAL.leaf[Math.floor(b * 3.99)]; }
      P.crowns[k].push({ x, y: y - 0.1, z, s: h * (0.92 + 0.2 * a), sy: h * (0.96 + 0.2 * d), ry: a * 6.28, rx: (d - 0.5) * 0.08, rz: (b - 0.5) * 0.08, c: rgb(col, v) }); if (h > 4) P.trunks.push({ x, y, z, s: Math.max(0.35, h / 16) * (0.85 + 0.3 * d), sy: h / 15, ry: d * 6.28 }); }
  }
  // shrubs and saplings: the wood's lower storey and the glade's edge
  for (let i = 0; i < 620; i++) { const a = rng() * 6.283, r = 9 + Math.sqrt(rng()) * 42, b = rng(), c = rng(), e = rng(), x = Math.cos(a) * r, z = Math.sin(a) * r, room = headroom(x, z); let s = 1.2 + e * e * 2.8; if (room < 1.2 || Math.abs(streamDist(x, z)) < 1.6 + s * 0.35 || river(x, z) < 0.12 || inBoulder(x, z, 0.6)) continue; s = Math.min(s, 0.8 + room * 0.5); const col = b > 0.76 ? PAL.autumn[Math.floor(c * 3.99)] : PAL.leaf[Math.floor(c * 3.99)]; P.shrubs[c * 7 % 1 < 0.5 ? 0 : 1].push({ x, y: ground(x, z) - s * 0.3, z, s: s * 1.1, sy: s, ry: b * 40, c: rgb(col, 0.85 + 0.4 * e) }); }
  for (let i = 0; i < 1500; i++) { const a = rng() * 6.283, r = 8 + Math.sqrt(rng()) * 28, u = rng(), k = rng(), x = Math.cos(a) * r, z = Math.sin(a) * r; if (u > turf(x, z) + 0.1 || Math.abs(streamDist(x, z)) < 1.25 || inBoulder(x, z, 0)) continue; P.tufts.push({ x, y: ground(x, z), z, s: 0.8 + k * 0.7, ry: k * 60, c: grassColor(x, z, k) }); }
  for (let i = 0; i < 330; i++) { const a = rng() * 6.283, r = 8 + Math.sqrt(rng()) * 27, u = rng(), w = rng(), s = 0.75 + rng() * 0.6, x = Math.cos(a) * r, z = Math.sin(a) * r; if (w < turf(x, z) * 1.1 - 0.1 || Math.abs(streamDist(x, z)) < 1.3 || inBoulder(x, z, 0.02)) continue; P.ferns[w < 0.5 ? 0 : 1].push(fernAt(x, z, s, u, w)); }
  return (plan = P);
}
export const grassColor = (x: number, z: number, k: number) => { const c = mixc([0.13, 0.215, 0.03], [0.38, 0.325, 0.095], smoothstep(0.36, 0.72, noise3(x * 0.4, z * 0.4, 11) * 0.85 + k * 0.15)); const b = 0.85 + k * 0.35; return new THREE.Color(c[0] * b, c[1] * b, c[2] * b); };
export const fernAt = (x: number, z: number, s: number, a: number, b: number): Inst => { const c = b < 0.12 ? [0.52, 0.31, 0.06] : mixc([0.17, 0.32, 0.045], [0.31, 0.40, 0.06], a); return { x, y: ground(x, z) - 0.03, z, s, ry: a * 6.28, rx: (b - 0.5) * 0.25, c: new THREE.Color(c[0], c[1], c[2]) }; };
export const leavesMaterial = (ctx: BuildCtx, A: Atmos) => { const at = leafAtlas(ctx.renderer, ctx.q(1024, 1536, 1536)); return leafy(leafMat(at, ctx.quality), A, { trans: 1.5, sway: 'crown', atlas: at.size }); };
/** Invisible to the eye: casts the shadows, so sunlit leaf cards are not peppered by each other. */
export const HULL = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });
export const caster = (g: THREE.BufferGeometry, l: Inst[]) => { g.scale(0.88, 0.96, 0.88); return instanced(g, HULL, l, true, false); };
/** Everything growing between r0 and r1 metres from the centre. Leaves here have real leaf size. */
export function plantGlade(ctx: BuildCtx, A: Atmos, root: THREE.Object3D, leaves: THREE.Material, r0: number, r1: number, extraFerns: Inst[] = []): THREE.Object3D[] {
  const P = planting(), { q, renderer, quality } = ctx, pick: THREE.Object3D[] = []; const band = (l: Inst[], a = r0, b = r1) => l.filter((t) => { const r = Math.hypot(t.x, t.z); return r >= a && r < b; }); const FINE = 39;
  const proxy = (g: THREE.BufferGeometry, l: Inst[]) => { const m = instanced(g, new THREE.MeshBasicMaterial(), l, false, false); m.visible = false; root.add(m); pick.push(m); };
  P.crowns.forEach((all, k) => {
    const near = band(all, r0, Math.min(r1, FINE)), far = band(all, FINE, r1), sp = CROWNS[k], cs = CONIFERS[k - 3]; const hull = () => (sp ? crownProxy(sp, 1) : coniferProxy(cs));
    root.add(instanced(sp ? broadleaf(sp, { core: q(1, 2, 3), cards: q(60, 240, 300), size: q(0.25, 0.152, 0.138), leafy: true }) : conifer(cs, q(12, 21, 22), q(6, 10, 10), q(1, 2, 2)), leaves, near, false));
    if (far.length) root.add(instanced(sp ? broadleaf(sp, { core: q(1, 2, 2), cards: q(26, 110, 130), size: q(0.36, 0.215, 0.2), leafy: true }) : conifer(cs, q(9, 17, 18), 8, q(1, 2, 2)), leaves, far, false));
    const every = band(all); root.add(caster(sp ? crownProxy(sp, q(1, 2, 2)) : coniferShade(cs, q(5, 7, 8), q(9, 11, 14)), near));
    // trees too far out to be drawn here still shade the ground
    const out = r1 < 45 ? band(all, r1, 46) : far; if (out.length) root.add(caster(hull(), out)); proxy(hull(), every);
  });
  P.shrubs.forEach((all, k) => { const l = band(all), sp = CROWNS[k]; root.add(instanced(broadleaf(sp, { core: 1, cards: q(18, 38, 52), size: q(0.42, 0.33, 0.32) }), leaves, l, false)); root.add(caster(crownProxy(sp, 0), l)); proxy(crownProxy(sp, 0), l.filter((t) => t.s > 1.8)); });
  const bark = hardMaterial(barkMaps(renderer, q(512, 768, 768)), A, { key: 'trunk1', scale: 0.9, tri: false, moss: 0.85, mossLo: 0.52, tint: [1.2, 1.12, 1.05] }); const tr = band(P.trunks, r0, Math.min(r1, FINE)); const tm = instanced(trunk(9, 0.42, 9, q(8, 14, 16), q(7, 11, 12)), bark, tr); root.add(tm); if (r0 === 0) proxy(trunk(9, 0.42, 9, 8, 8), tr);
  const blade = leafy(new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.6 }), A, { trans: 1.25, sway: 'grass' }); const tufts = band(P.tufts); root.add(instanced(grassTuft({ blades: q(12, 20, 22), seg: q(1, 2, 2), h: 0.36, w: 0.016, spread: 0.3, lean: 0.8, seed: 3 }), blade, tufts.slice(0, q(400, 9999, 9999)), quality > 0));
  const ft = fernTexture(renderer, q(512, 1024, 1024)); const fm = leafy(new THREE.MeshStandardMaterial({ map: ft.map, normalMap: ft.normal, roughness: 0.65, vertexColors: true, side: THREE.DoubleSide, alphaTest: 0.4, alphaToCoverage: quality > 0 }), A, { trans: 1.5, sway: 'frond', atlas: ft.size });
  P.ferns.forEach((l, i) => root.add(instanced(fern(60 + i, q(8, 13, 13), q(3, 5, 5)), fm, [...band(l), ...extraFerns.filter((_, j) => j % 2 === i)])));
  return pick;
}
