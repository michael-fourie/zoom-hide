import * as THREE from 'three';
import type { LevelFactory } from '../engine/types';
import { clamp, fbm3, makeEnv, makeSun, mulberry32, noise3, smoothstep } from '../engine/kit';
import { bakeDetail, haloMesh, hazeDome, motes, qmat, type Haze } from './lib/quantum-mat';
import { Builder, curveKnots, densitySurface, softHeight, warpGrid, type Knot } from './lib/quantum-geo';
import { chlorophyll } from './lib/quantum-porphyrin';

const rgb = (r: number, g: number, b: number) => new THREE.Color().setRGB(r, g, b);
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const CORAL = rgb(0.56, 0.085, 0.045), BLUE = rgb(0.045, 0.17, 0.46), GOLD = rgb(0.58, 0.3, 0.035), JADE = rgb(0.025, 0.26, 0.19), MAUVE = rgb(0.27, 0.085, 0.34), CREAM = rgb(0.56, 0.45, 0.3), ORANGE = rgb(0.85, 0.2, 0.012);

/** x, z, height of axis above the floor, yaw, tilt (degrees), length, radius, colour, hand-over phase */
type Helix = [number, number, number, number, number, number, number, THREE.Color, number];
const HELICES: Helix[] = [
  [-3.4, -3.7, 0.75, 22, 3, 11, 0.92, CORAL, 0], [-5.6, 2.6, 0.7, -52, -4, 8, 0.86, BLUE, 1], [6.0, -3.4, 0.75, 68, 4, 8.4, 0.88, GOLD, 2], [1.0, 6.3, 0.65, 8, -3, 8.6, 0.84, JADE, 3],
  [8.5, 3.9, 0.6, -76, 3, 5.6, 0.8, MAUVE, 4], [1.2, -8.4, 0.6, -10, 4, 6.4, 0.8, CREAM, 5], [-9.4, -2.6, 0.6, 82, 3, 5.6, 0.8, CREAM, 1.4], [-1.0, 0.9, 0.95, 118, 38, 3.8, 0.74, GOLD, 2.2],
];
const ANCHOR = { x: 3.1, z: 1.5 };

const build: LevelFactory = (ctx) => {
  const { q, rng } = ctx; const time = { value: 0 }; const scene = new THREE.Scene();
  const haze: Haze = { low: [0.008, 0.032, 0.036], mid: [0.01, 0.05, 0.056], high: [0.035, 0.12, 0.125], glow: [0.09, 0.15, 0.08], near: 10.5, far: 33, key: [-0.72, 0.92, -0.42], time };
  scene.add(hazeDome(haze));
  scene.environment = makeEnv(ctx.renderer, { top: 0x7fb0b8, horizon: 0x4e6c5c, bottom: 0x1c3a30, intensity: 0.3, lights: [
    { dir: [-0.5, 0.9, -0.3], color: 0xfff0d6, size: 0.3, intensity: 6 }, { dir: [0.9, 0.35, 0.5], color: 0x6fd0ff, size: 0.34, intensity: 3.5 }, { dir: [0.1, 0.3, 1], color: 0xffb070, size: 0.25, intensity: 2.5 }] });
  const sun = makeSun(haze.key, 0xffecd2, 3.3, q(1024, 2048, 2048), 14.5); scene.add(sun);

  /* ---- floor: a solvent-excluded protein surface, giving way to lipid head groups ---- */
  const flat = (x: number, z: number) => 1 - smoothstep(1.3, 3.0, Math.hypot(x - ANCHOR.x, z - ANCHOR.z));
  const base = (x: number, z: number) => { const r = Math.hypot(x, z), out = smoothstep(11, 24, r); const h = (fbm3(x * 0.17 + 2, 5, z * 0.17, 3) - 0.44) * (2.6 + out * 5) + out * 0.8; const f = flat(x, z); return h * (1 - f) - 0.25 * f; };
  const cell = 0.52; const memo = new Map<number, [number, number, number, number, number, number, number]>();
  const groups = [rgb(0.25, 0.24, 0.18), rgb(0.05, 0.14, 0.1), rgb(0.21, 0.08, 0.06), rgb(0.045, 0.1, 0.18), rgb(0.27, 0.18, 0.07), rgb(0.09, 0.2, 0.13)];
  const atomAt = (i: number, j: number) => { // one surface atom per jittered cell: x, z, y, r, rgb
    const key = (i + 512) * 1024 + j + 512; let a = memo.get(key); if (a) return a;
    const h = (k: number) => noise3(i * 7.31 + 0.5, j * 5.17 + 0.5, k * 3.7 + 0.5); const x = (i + 0.5 + (h(1) - 0.5) * 1.1) * cell, z = (j + 0.5 + (h(2) - 0.5) * 1.1) * cell, rr = Math.hypot(x, z), lip = smoothstep(11.5, 14.5, rr + 3 * noise3(x * 0.4, 1, z * 0.4) - 1.5), f = flat(x, z);
    const r = 0.36 + h(3) * 0.2, y = base(x, z) - 0.36 + (h(4) - 0.4) * 0.42 * (1 - f * 0.85);
    // residues are irregular patches a couple of units wide
    const gx = x + (noise3(x * 0.8, 3, z * 0.8) - 0.5) * 2.2, gz = z + (noise3(x * 0.8, 8, z * 0.8) - 0.5) * 2.2; const g = Math.floor(noise3(Math.floor(gx / 1.7) * 3.3, 11, Math.floor(gz / 1.7) * 4.7) * 11.99) % 6; const c = groups[g], v = 0.8 + 0.4 * h(5);
    const L = [0.02 + 0.07 * h(6), 0.13 + 0.1 * h(7), 0.15 + 0.06 * h(8)]; const D = [0.035, 0.055, 0.12];
    const m = (a0: number, k: number) => { const t = a0 * v * (1 - lip) + L[k] * lip; return t * (1 - f) + D[k] * v * f; };
    a = [x, z, y, r, m(c.r, 0), m(c.g, 1), m(c.b, 2)]; memo.set(key, a); return a;
  };
  const K = 0.055;
  const floor = (x: number, z: number, c?: THREE.Color) => {
    const ci = Math.floor(x / cell), cj = Math.floor(z / cell); let W = 0, cr = 0, cg = 0, cb = 0, best = -99, bd = 1; const y0 = base(x, z);
    for (let j = cj - 2; j <= cj + 2; j++) for (let i = ci - 2; i <= ci + 2; i++) { const a = atomAt(i, j); const dx = x - a[0], dz = z - a[1], d2 = dx * dx + dz * dz, u = Math.sqrt(d2) / a[3]; if (u > 1.7) continue;
      const h = a[2] + a[3] * (u < 0.9 ? Math.sqrt(1 - u * u) : 0.4359 - (u - 0.9) * 2.065); const w = Math.exp((h - y0) / K); W += w; cr += w * a[4]; cg += w * a[5]; cb += w * a[6]; if (h > best) { best = h; bd = u; } }
    if (!W) return y0 - 0.5; const far = smoothstep(13, 23, Math.hypot(x, z)); const h = (y0 + K * Math.log(W)) * (1 - far) + (y0 - 0.1) * far; if (c) { const ao = (1 - 0.62 * smoothstep(0.35, 1.05, bd)) * (0.72 + 0.28 * smoothstep(-0.7, 0.2, h - y0)); let sh = 1; for (const [hx, hz, , yaw, , len] of HELICES) { const a = (yaw * Math.PI) / 180, dx = x - hx, dz = z - hz, t = clamp(dx * Math.cos(a) + dz * Math.sin(a), -len / 2, len / 2), e = Math.hypot(dx - Math.cos(a) * t, dz - Math.sin(a) * t); sh = Math.min(sh, 0.42 + 0.58 * smoothstep(0.3, 1.9, e)); }
      const k = ao * sh * (1 - 0.45 * smoothstep(11, 18, Math.hypot(x, z))) * 1.0; const g = ((cr + cg + cb) / W / 3) * k; const t = 0.08; c.setRGB((cr / W) * k * (1 - t) + g * t * 0.95, (cg / W) * k * (1 - t) + g * t, (cb / W) * k * (1 - t) + g * t * 0.8); } return h;
  };
  const skin = bakeDetail(ctx.renderer, q(512, 1024, 1024), `vec2 H(vec2 uv){ float a=zhFbmT(uv,8.),b=zhFbmT(uv+.3,34.); vec3 v=zhVoronoi(uv*44.,44.); float p=1.-smoothstep(.05,.75,v.x); return vec2(clamp(.12+.4*a+.42*b+.16*p,0.,1.),p); }`, 0.36);
  const ribbonTex = bakeDetail(ctx.renderer, q(512, 1024, 1024), `vec2 H(vec2 uv){ float f=0.; for(int i=0;i<4;i++){ float k=float(i); float per=16.*pow(2.,k); vec2 p=vec2(uv.x*(2.+k*2.),uv.y*per); vec2 a=floor(p),g=fract(p); g=g*g*(3.-2.*g); vec2 m=vec2(2.+k*2.,per);
      f+=mix(mix(zhHash(mod(a,m)),zhHash(mod(a+vec2(1,0),m)),g.x),mix(zhHash(mod(a+vec2(0,1),m)),zhHash(mod(a+vec2(1,1),m)),g.x),g.y)*pow(.62,k); } f/=2.24; float gr=.5+.5*cos(uv.y*6.2831*8.); return vec2(clamp(f*.75+gr*.2+.1*zhFbmT(uv,30.),0.,1.),gr); }`, 0.3);
  const floorMesh = new THREE.Mesh(warpGrid(11.5, 60, q(0.21, 0.14, 0.11), q(22, 32, 40), (x, z, c) => floor(x, z, c)), qmat(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.52 }), {
    key: 'prot-floor', haze, detail: { tex: skin, scale: 0.33, normal: 0.34, albedo: 0.7, rough: 0.5 }, sss: [0.25, 0.24, 0.22], rim: { color: [0.02, 0.055, 0.05], power: 3 } }));
  floorMesh.receiveShadow = true; scene.add(floorMesh);
  const floorPick = new THREE.Mesh(warpGrid(11.5, 15, 0.235, 5, (x, z) => floor(x, z))); floorPick.visible = false; scene.add(floorPick);
  const picks: THREE.Object3D[] = [floorPick];

  /* ---- backbone: helices joined by loops, one continuous satin ribbon per chain ---- */
  const bb = new Builder(), bp = new Builder(); const PITCH = 1.32;
  const helixKnots = (h: Helix, per: number): Knot[] => {
    const [x, z, up, yaw, tilt, len, R, c, ph] = h; const ya = (yaw * Math.PI) / 180, ti = (tilt * Math.PI) / 180; const T = V(Math.cos(ya) * Math.cos(ti), Math.sin(ti), Math.sin(ya) * Math.cos(ti)), S = V(-Math.sin(ya), 0, Math.cos(ya)), U = S.clone().cross(T).negate(); if (U.y < 0) U.negate();
    const C = V(x, base(x, z) + up + (Math.abs(tilt) > 20 ? Math.sin(Math.abs(ti)) * len * 0.33 : 0), z); const turns = len / PITCH, n = Math.round(turns * per); const out: Knot[] = [];
    for (let i = 0; i <= n; i++) { const t = i / n, a = ph + t * turns * 6.2832, e = Math.min(t, 1 - t) * turns; const bend = Math.sin(t * Math.PI) * 0.35 * Math.sin(ph * 3 + 1);
      const N = S.clone().multiplyScalar(Math.cos(a)).addScaledVector(U, Math.sin(a)); const p = C.clone().addScaledVector(T, (t - 0.5) * len).addScaledVector(S, bend).addScaledVector(N, R);
      const w = smoothstep(0.02, 0.4, e); const shade = 0.9 + 0.2 * noise3(i * 0.09, ph, 2); out.push({ p, n: N, w: 0.13 + w * 0.36, t: 0.13 - w * 0.012, e: 2 + w * 1.6, c: c.clone().multiplyScalar(shade) }); }
    return out;
  };
  const loopKnots = (a: Knot[], b: Knot[], n: number, lift: number): Knot[] => {
    const A = a[a.length - 1], B = b[0], ta = A.p.clone().sub(a[a.length - 2].p).normalize(), tb = b[1].p.clone().sub(B.p).normalize(), d = A.p.distanceTo(B.p); const out: Knot[] = [];
    for (let i = 1; i < n; i++) { const t = i / n, t2 = t * t, t3 = t2 * t; const p = A.p.clone().multiplyScalar(2 * t3 - 3 * t2 + 1).addScaledVector(ta, (t3 - 2 * t2 + t) * d * 1.3).addScaledVector(B.p, -2 * t3 + 3 * t2).addScaledVector(tb, (t3 - t2) * d * 1.3); p.y += Math.sin(t * Math.PI) * lift; p.y = Math.max(p.y, base(p.x, p.z) + 0.28);
      out.push({ p, n: A.n.clone().lerp(B.n, t).addScaledVector(V(0, 1, 0), 0.3).normalize(), w: 0.13, t: 0.13, e: 2, c: A.c.clone().lerp(B.c, smoothstep(0.3, 0.7, t)).lerp(CREAM, 0.35 * Math.sin(t * Math.PI)) }); }
    return out;
  };
  const chains: [number[], number[]][] = [[[1, 0, 2], [1.1, 0.8]], [[6], []], [[7, 3, 4], [0.9, 0.5]], [[5], []]];
  for (const [ids, lifts] of chains) for (const [B, per, seg, n] of [[bb, q(16, 24, 32), q(8, 12, 16), 40], [bp, 12, 6, 12]] as [Builder, number, number, number][]) {
    const hs = ids.map((i) => helixKnots(HELICES[i], per)); let path: Knot[] = [];
    hs.forEach((k, i) => { if (i) path = path.concat(loopKnots(hs[i - 1], k, n, lifts[i - 1])); path = path.concat(k); }); B.sweep(path, seg);
  }
  const r3 = mulberry32(88); // surrounding complexes, fading into the haze
  for (let i = 0; i < 26; i++) { const a = (i / 26) * 6.283 * 2.02 + r3() * 0.3, r = i < 13 ? 14.5 + r3() * 4 : 20 + r3() * 13; const col = [CORAL, BLUE, GOLD, JADE, MAUVE, CREAM][Math.floor(r3() * 6)]; const h: Helix = [Math.cos(a) * r, Math.sin(a) * r, 0.7 + r3() * 0.9, r3() * 360, (r3() - 0.5) * (r3() < 0.3 ? 90 : 20), 5 + r3() * 5, 0.85, col, r3() * 6]; bb.sweep(helixKnots(h, q(9, 13, 16)), q(6, 7, 8)); }
  const ribbon = new THREE.Mesh(bb.geometry(), qmat(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.33 }), {
    key: 'ribbon', haze, uniforms: { tRib: { value: ribbonTex } }, fPars: 'uniform sampler2D tRib; varying vec2 vRUv;', vPars: 'varying vec2 vRUv;', vMain: 'vRUv=uv;',
    color: 'vec4 qR=texture2D(tRib,vec2(vRUv.x*.22,vRUv.y)); diffuseColor.rgb*=.62+.72*qR.b;',
    normal: `{ vec3 dx=dFdx(vQW),dy=dFdy(vQW); vec2 ux=dFdx(vRUv),uy=dFdy(vRUv); vec3 r1=cross(dy,qWN),r2=cross(qWN,dx); vec3 tu=r1*ux.x+r2*uy.x,tv=r1*ux.y+r2*uy.y; tu=normalize(tu+1e-9); tv=normalize(tv+1e-9); vec2 b=(qR.rg-.5)*1.1; qWN=normalize(qWN+tu*b.x*.5+tv*b.y); }
      roughnessFactor=clamp(roughnessFactor+(.5-qR.b)*.35,.15,1.);`,
    sss: [0.45, 0.36, 0.34], emit: 'totalEmissiveRadiance+=diffuseColor.rgb*.55*pow(qF,3.);' }));
  ribbon.castShadow = ribbon.receiveShadow = true; scene.add(ribbon);
  const ribbonPick = new THREE.Mesh(bp.geometry()); ribbonPick.visible = false; scene.add(ribbonPick); picks.push(ribbonPick);

  /* ---- chlorophylls ---- */
  const mol = chlorophyll({ C: [0.012, 0.19, 0.045], N: [0.015, 0.2, 0.2], H: [0.1, 0.42, 0.06], O: [0.36, 0.26, 0.03], Mg: [0.9, 0.55, 0.16] });
  const fat = { atoms: mol.atoms.map((a) => ({ ...a, r: a.r * 1.2 })), bonds: mol.bonds.map((b) => ({ ...b, r: b.r * 1.5 })) }; const ringGeo = densitySurface(fat.atoms, fat.bonds, q(1.5, 1.1, 0.88), 0.45);
  const heart = chlorophyll({ C: [0.02, 0.13, 0.045], N: [0.02, 0.1, 0.42], H: [0.42, 0.55, 0.44], O: [0.42, 0.05, 0.03], Mg: [0.75, 0.3, 0.06] }); const anchorY = floor(ANCHOR.x, ANCHOR.z) + 0.085; const anchor = V(ANCHOR.x, anchorY, ANCHOR.z);
  // x, z, lift, yaw, tilt x, tilt z, scale (1 = true size next to the anchor ring)
  type Plate = [number, number, number, number, number, number, number]; const PL: Plate[] = [[ANCHOR.x, ANCHOR.z, 0, 0, 0, 0, 1],
    [-2.6, 3.7, 0.75, 0.5, 0.95, 0.15, 2.10], [6.0, 0.7, 0.85, 2.1, 1.15, -0.2, 1.92], [0.9, -2.1, 0.7, 1.2, 0.8, 0.35, 2.04], [-7.4, -0.4, 0.45, 2.8, 0.3, 0.12, 2.16], [3.4, 9.0, 0.6, 0.2, 0.7, 0.2, 2.04], [-0.9, -6.2, 0.7, 1.9, 1.0, -0.3, 1.92], [8.6, -0.4, 0.5, 0.9, 0.4, 0.25, 1.92], [-6.4, 6.9, 0.55, 2.5, 0.6, -0.3, 2.16], [4.2, -6.4, 0.5, 0.3, 0.35, -0.3, 1.92], [-6.6, -7.4, 0.6, 1.4, 0.85, 0.1, 2.04], [5.2, 4.3, 0.4, 2.6, 0.25, 0.2, 1.74]];
  const nearPL = PL.length; for (let i = 0; i < 13; i++) { const a = r3() * 6.283, r = 13.5 + r3() * 13; PL.push([Math.cos(a) * r, Math.sin(a) * r, 0.9, r3() * 6, 0.4 + r3() * 0.8, r3() * 0.5, 2.16]); }
  const ringMat = qmat(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.3 }), { key: 'chl', haze, detail: { tex: skin, scale: 0.9, normal: 0.22, albedo: 0.4, rough: 0.4 }, sss: [0.9, 0.9, 0.7], vPars: 'attribute vec4 aAux; varying vec3 vLP;', vMain: 'vLP=position;', fPars: 'varying vec3 vLP;',
    emit: 'float qMg=1.-smoothstep(2.25,2.7,length(vLP)); totalEmissiveRadiance+=vec3(.01,.12,.03)*(1.-qMg)*(.45+2.2*pow(qF,2.2))+vec3(1.5,.62,.13)*qMg*(.92+.08*sin(uT*1.6));' });
  const o3 = new THREE.Object3D(); const poseOf = (p: Plate, i: number) => { o3.rotation.set(p[4], p[3], p[5], 'YXZ'); o3.scale.setScalar(p[6] / 20); o3.position.set(p[0], i ? floor(p[0], p[1]) + p[2] : anchorY, p[1]); o3.updateMatrix(); return o3.matrix; };
  const mkRings = (g: THREE.BufferGeometry, from: number, to: number) => { const im = new THREE.InstancedMesh(g, ringMat, to - from); for (let i = from; i < to; i++) im.setMatrixAt(i - from, poseOf(PL[i], i)); im.computeBoundingSphere(); return im; };
  for (const im of [mkRings(densitySurface(heart.atoms, heart.bonds, q(0.75, 0.6, 0.5), 0.34), 0, 1), mkRings(ringGeo, 1, nearPL), mkRings(densitySurface(fat.atoms, fat.bonds, 1.6, 0.5), nearPL, PL.length)]) { im.castShadow = im.receiveShadow = true; scene.add(im); }
  const ringPick = mkRings(densitySurface(fat.atoms, fat.bonds, 1.8, 0.45), 0, nearPL); ringPick.visible = false; scene.add(ringPick); picks.push(ringPick);

  /* ---- hydrocarbon rods: phytyl tails, carotenoids and stray lipid tails ---- */
  const rods = new Builder(), rp = new Builder();
  const rod = (pts: THREE.Vector3[], R: number, c0: THREE.Color, c1: THREE.Color, near: boolean, glow = 0) => { const L = new THREE.CatmullRomCurve3(pts).getLength(); const knots = curveKnots(pts, Math.ceil(L * (near ? q(5, 9, 12) : 5)), (u) => ({ r: R * (1 + 0.2 * Math.cos(u * L * 13)), c: c0.clone().lerp(c1, u), a: glow }));
    knots.forEach((k, i) => { const u = i / knots.length; k.p.addScaledVector(k.n, Math.sin(u * L * 6.5) * R * 0.32); }); rods.sweep(knots, near ? q(5, 7, 10) : 5); if (near) rp.sweep(curveKnots(pts, Math.ceil(L * 2.5), () => ({ r: R, c: c0 })), 6); };
  const wander = (x: number, z: number, dir: number, len: number, up: number, r: () => number, drift = 0.5) => { const pts: THREE.Vector3[] = []; const n = Math.max(4, Math.round(len / 0.8)); for (let i = 0; i <= n; i++) { pts.push(V(x, floor(x, z) + up + 0.18 * r(), z)); dir += (r() - 0.5) * drift; let nx = x + Math.cos(dir) * 0.8, nz = z + Math.sin(dir) * 0.8; if (Math.hypot(nx - ANCHOR.x, nz - ANCHOR.z) < 1.7) { dir += 1.2; nx = x + Math.cos(dir) * 0.8; nz = z + Math.sin(dir) * 0.8; } x = nx; z = nz; } return pts; };
  const LEAF = rgb(0.1, 0.36, 0.05), OLIVE = rgb(0.4, 0.42, 0.08);
  for (let i = 0; i < nearPL; i++) { const p = PL[i]; if (!i) continue; poseOf(p, i); const s = V(-9.2, 0.8, -15.6).applyMatrix4(o3.matrix); const w = wander(s.x, s.z, rng() * 6.28, 3.2 + rng() * 1.6, 0.12, rng, 0.9); w[0].y = Math.max(s.y, w[0].y); w[1].y = Math.max(w[1].y, (w[0].y + w[1].y) / 2); rod(w, 0.115, LEAF, OLIVE, true); }
  const car: [number, number, number, number, number][] = [[-7.6, 5.6, -0.55, 8.6, 0.5], [-3.4, 0.2, 0.62, 5.2, 0.35], [4.0, -9.6, 1.9, 7.6, 0.35], [6.6, 8.4, -1.25, 6.4, 0.4], [-9.6, -5.6, 0.25, 6.2, 0.35]];
  for (const [x, z, d, l, u] of car) { const pts: THREE.Vector3[] = []; const n = 8; for (let i = 0; i <= n; i++) { const t = i / n, px = x + Math.cos(d) * l * t, pz = z + Math.sin(d) * l * t; pts.push(V(px, 0, pz)); } const ys = pts.map((p) => base(p.x, p.z) + u); pts.forEach((p, i) => { p.y = (ys[Math.max(0, i - 1)] + ys[i] * 2 + ys[Math.min(n, i + 1)]) / 4 + Math.sin(i * 1.1) * 0.06; }); rod(pts, 0.17, ORANGE, ORANGE.clone().multiplyScalar(0.8), true, 1); }
  for (let i = 0; i < 18; i++) { const a = (i / 18) * 6.283 + r3() * 0.3, r = 10.6 + r3() * 2.5; const x = Math.cos(a) * r, z = Math.sin(a) * r, c = r3() < 0.5 ? rgb(0.34, 0.22, 0.09) : rgb(0.06, 0.24, 0.27); for (let k = 0; k < 2; k++) rod(wander(x + k * 0.35, z, a + (r3() - 0.5) * 2.4, 2.5 + r3() * 3, 0.16, r3, 0.5), 0.1, c, c, r < 11.6); }
  const rodMat = qmat(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.3 }), { key: 'rod', haze, detail: { tex: skin, scale: 0.6, normal: 0.2, albedo: 0.4, rough: 0.3 }, sss: [0.7, 0.6, 0.5], vPars: 'attribute vec4 aAux; varying float vG;', vMain: 'vG=aAux.x;', fPars: 'varying float vG;', emit: 'totalEmissiveRadiance+=diffuseColor.rgb*(.16*vG+.6*pow(qF,2.6));' });
  const rodMesh = new THREE.Mesh(rods.geometry(true), rodMat); rodMesh.castShadow = rodMesh.receiveShadow = true; scene.add(rodMesh);
  const rodPick = new THREE.Mesh(rp.geometry()); rodPick.visible = false; scene.add(rodPick); picks.push(rodPick);

  /* ---- side chains: packed glossy atoms ---- */
  interface Ball { p: THREE.Vector3; r: number; c: THREE.Color } const near: Ball[] = [], far: Ball[] = [];
  const el = { C: rgb(0.075, 0.09, 0.085), C2: rgb(0.36, 0.29, 0.19), N: rgb(0.03, 0.1, 0.42), O: rgb(0.46, 0.03, 0.018), S: rgb(0.58, 0.34, 0.025), H: rgb(0.5, 0.52, 0.48) };
  const residue = (x: number, z: number, list: Ball[], r: () => number, s: number) => {
    const y = floor(x, z); const kind = Math.floor(r() * 5), tint = r() < 0.5 ? el.C : el.C2; let dir = r() * 6.28; const p = V(x, y + 0.12 * s, z); const n = 3 + Math.floor(r() * 3); const put = (q0: THREE.Vector3, c: THREE.Color, rr: number) => { if (Math.hypot(q0.x - ANCHOR.x, q0.z - ANCHOR.z) > 1.9) list.push({ p: q0.clone(), r: rr * s, c: c.clone().multiplyScalar(0.85 + r() * 0.3) }); };
    for (let i = 0; i < n; i++) { put(p, tint, 0.34); if (r() < 0.6) put(p.clone().add(V(-Math.sin(dir) * 0.27 * s, 0.14 * s, Math.cos(dir) * 0.27 * s)), el.H, 0.22); p.add(V(Math.cos(dir) * 0.37 * s, (0.24 - i * 0.05) * s, Math.sin(dir) * 0.37 * s)); dir += (r() - 0.5) * 1.6; }
    if (kind === 0) { put(p, el.N, 0.35); } else if (kind === 1) { put(p, el.C2, 0.32); put(p.clone().add(V(0.3 * s, 0.12 * s, 0.1)), el.O, 0.32); put(p.clone().add(V(-0.18 * s, 0.2 * s, 0.24 * s)), el.O, 0.32); } else if (kind === 2) put(p, el.S, 0.42);
    else if (kind === 3) { const u = V(Math.cos(dir), 0.35, Math.sin(dir)).normalize(), w = V(-Math.sin(dir), 0.5, Math.cos(dir)).normalize(); for (let k = 0; k < 6; k++) { const a = (k / 6) * 6.283; put(p.clone().addScaledVector(u, (1 + Math.cos(a)) * 0.4 * s).addScaledVector(w, Math.sin(a) * 0.4 * s), tint, 0.3); } } else put(p, el.O, 0.33);
  };
  const SP: [number, number, number][] = [[-1.6, -1.6, 1.2], [1.4, -0.7, 1], [6.6, 1.6, 1.25], [4.4, 4.0, 1], [0.6, 3.6, 1.3], [-3.6, 5.6, 1.1], [-7.6, 4.6, 1.3], [-4.6, -0.6, 1.1], [-8.0, -5.2, 1.2], [-3.4, -7.6, 1.3], [3.2, -4.4, 1.2], [7.8, -7.0, 1.2], [8.3, 7.2, 1.3], [-1.4, 8.8, 1.2], [5.7, 6.9, 1], [0.2, 1.9, 0.9], [9.8, 0.8, 1.1], [-9.6, 1.6, 1.2], [1.6, -6.2, 1], [-5.4, 9.0, 1.1]];
  for (const [x, z, s] of SP) { residue(x, z, near, rng, s); residue(x + 0.6 - rng() * 1.2, z + 0.6 - rng() * 1.2, near, rng, s * 0.85); }
  for (let i = 0; i < 36; i++) { const a = r3() * 6.283, r = 11.5 + r3() * 13; residue(Math.cos(a) * r, Math.sin(a) * r, far, r3, 1.3); }
  const ballMat = qmat(new THREE.MeshStandardMaterial({ roughness: 0.24 }), { key: 'ball', haze, detail: { tex: skin, scale: 0.5, normal: 0.09, albedo: 0.22, rough: 0.35 }, sss: [0.3, 0.28, 0.28], emit: 'totalEmissiveRadiance+=diffuseColor.rgb*.5*pow(qF,3.);' });
  const balls = (l: Ball[], d: number) => { const im = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, d), ballMat, l.length); l.forEach((b, i) => { o3.position.copy(b.p); o3.rotation.set(0, i, 0); o3.scale.setScalar(b.r); o3.updateMatrix(); im.setMatrixAt(i, o3.matrix); im.setColorAt(i, b.c); }); im.computeBoundingSphere(); im.castShadow = im.receiveShadow = true; return im; };
  scene.add(balls(near, q(2, 3, 3))); scene.add(balls(far, q(1, 1, 2))); const ballPick = balls(near, 1); ballPick.visible = false; scene.add(ballPick); picks.push(ballPick);

  const r2 = mulberry32(808); const halos = PL.slice(0, nearPL).map((p, i) => ({ p: V(p[0], i ? floor(p[0], p[1]) + p[2] : anchorY, p[1]), r: 0.9 * p[6], c: [0.12, 0.7, 0.16] as [number, number, number], a: 0.09, seed: r2() }));
  for (let i = 0; i < q(5, 10, 14); i++) { const a = r2() * 6.283, r = 16 + r2() * 20; halos.push({ p: V(Math.cos(a) * r, 3 + r2() * 4, Math.sin(a) * r), r: 6 + r2() * 7, c: [0.05, 0.2, 0.2], a: 0.09, seed: r2() }); }
  scene.add(haloMesh(halos, time, haze, -0.4)); scene.add(motes(q(120, 300, 500), r2, time, [32, 9, 32], 0, [1, 0.95, 0.6], 0.04));

  const soft = softHeight((x, z) => { let h = floor(x, z); for (const b of near) { const d = b.r * b.r - (x - b.p.x) ** 2 - (z - b.p.z) ** 2; if (d > 0) h = Math.max(h, b.p.y + Math.sqrt(d) * 0.6); }
    for (const [hx, hz, up, yaw, tilt, len, R] of HELICES) { if (Math.abs(tilt) > 20) continue; const a = (yaw * Math.PI) / 180, dx = x - hx, dz = z - hz, t = dx * Math.cos(a) + dz * Math.sin(a), s = -dx * Math.sin(a) + dz * Math.cos(a); if (Math.abs(t) < len / 2 && Math.abs(s) < R) h = Math.max(h, base(hx, hz) + up + Math.sin((tilt * Math.PI) / 180) * t + Math.sqrt(R * R - s * s)); } return h; });
  return { scene, anchor, sun, pickables: picks, pitch: 50, heightAt: (x, z) => { const t = 1 - smoothstep(0.6, 1.6, Math.hypot(x - anchor.x, z - anchor.z)); return clamp(soft(x, z), -4, 6) * (1 - t) + anchor.y * t; },
    look: { bloom: 0.3, bloomThreshold: 1.05, vignette: 0.3, saturation: 1.06, contrast: 1.12, ao: 0.95, dof: 0.4 }, update: (f) => { time.value = f.time; } };
};
export default build;
