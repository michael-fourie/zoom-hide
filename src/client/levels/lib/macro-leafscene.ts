import * as THREE from 'three';
import type { BuildCtx } from '../../engine/types';
import { fbm3, mulberry32, noise3, smoothstep } from '../../engine/kit';
import { Geo, mix3, type V3 } from './macro-geo';
import { LEAF_UV, bakeLeaf, bladeGeometry, halfW, holeSdf, leafH, leafMaterial, onBlade, petiole, zc, type LeafMaps } from './macro-leaf';
import { detailMaterial, dropGeometry, dropMaterial, instances, standing } from './macro-mat';
import { aphidGeometry, ladybird } from './macro-critters';

export const SUN: V3 = [-0.8, 0.92, -0.42];
/** Portal to the next level: plain blade between two lateral veins. */
export const LEAF_ANCHOR = new THREE.Vector3(1.45, leafH(1.45, 3.15), 3.15);
export const LADYBIRD: V3 = [-1.7, -2.75, 2.5];
const nrm = (x: number, z: number, e = 0.25) => new THREE.Vector3(leafH(x - e, z) - leafH(x + e, z), 2 * e, leafH(x, z - e) - leafH(x, z + e)).normalize();
const at = (x: number, z: number, lift = 0) => new THREE.Vector3(x, leafH(x, z) + lift, z);

/** The leaf and everything living on it. detail 1 = level 3, small values = the same leaf seen from level 2. */
export function buildLeaf(ctx: BuildCtx, grain: THREE.Texture, detail: number, tex: number, frame: { off: THREE.Vector3; scale: number }) {
  const rng = mulberry32(0x1eaf); const k = detail; const sun = new THREE.Vector3(...SUN); const root = new THREE.Group(); const D = (x: number) => Math.max(0.3, Math.sqrt(k)) * x;
  // --- dew: landmarks first, then filler
  const taken: [number, number, number][] = [[LEAF_ANCHOR.x, LEAF_ANCHOR.z, 1.35], [LADYBIRD[0], LADYBIRD[1], 1.45], [5.7, 3.0, 0.7], [-6.2, -3.2, 2.2], [-5.3, 1.35, 1.3], [-4.7, 4.1, 0.9]]; for (let i = 0; i <= 14; i++) { const t = i / 14; taken.push([1.3 + 6.9 * t, -5.75 + 3.9 * t - 0.35 * Math.sin(t * 3), 0.2]); }
  const free = (x: number, z: number, r: number) => onBlade(x, z, r * 0.9) && taken.every(([a, b, c]) => Math.hypot(a - x, b - z) > c + r * 1.04);
  const big: THREE.Vector4[] = [];
  const add = (x: number, z: number, r: number) => { if (!free(x, z, r)) return; taken.push([x, z, r]); big.push(new THREE.Vector4(x, z, r, rng())); };
  ([[4.0, 4.05, 0.92], [-0.6, 0.75, 0.62], [1.6, -1.35, 0.78], [-3.2, 1.7, 0.5], [6.9, -1.15, 0.55], [-7.8, -0.75, 0.42], [2.7, 0.55, 0.4], [-0.9, 5.3, 0.66], [0.8, -4.6, 0.7], [3.35, 5.0, 0.3], [5.0, 0.35, 0.34], [-7.4, 2.8, 0.46], [8.1, 0.1, 0.3], [-4.6, -0.75, 0.36], [2.9, 3.4, 0.22], [2.75, 4.6, 0.26]] as V3[]).forEach((d) => add(...d));
  for (let i = 0; i < 160 && big.length < 46; i++) { const x = rng() * 18 - 9, z = rng() * 13 - 6.5; add(x, z, 0.12 + 0.22 * rng() ** 2); }
  const small: THREE.Vector4[] = []; const r2 = mulberry32(0xdeb);
  for (let i = 0; i < 2600 && small.length < ctx.q(240, 420, 520) * Math.max(0.2, k); i++) { const x = r2() * 19 - 9.5, z = r2() * 14 - 7, r = 0.022 + 0.09 * r2() ** 3; if (fbm3(x * 0.6, 8, z * 0.6, 3) < 0.36 + 0.14 * r2()) continue; if (free(x, z, r)) { small.push(new THREE.Vector4(x, z, r, r2())); if (r > 0.05) taken.push([x, z, r]); } }
  const maps: LeafMaps = bakeLeaf(ctx.renderer, tex, big, sun, k >= 0.4 ? ctx.q(512, 1024, 1024) : 0);
  // --- blade
  const blade = new THREE.Mesh(bladeGeometry(Math.round(D(ctx.q(180, 300, 400))), Math.round(D(ctx.q(30, 54, 70)))), leafMaterial(maps, 'green')); blade.castShadow = blade.receiveShadow = true; root.add(blade);
  const uv = new THREE.Vector4(LEAF_UV.x / frame.scale, LEAF_UV.y / frame.scale, LEAF_UV.z - frame.off.x * LEAF_UV.x / frame.scale, LEAF_UV.w - frame.off.z * LEAF_UV.y / frame.scale);
  const wet = dropMaterial({ sun, map: maps.color, uv, key: 'leaf' });
  const place = (d: THREE.Vector4) => standing(at(d.x, d.y, -0.02 * d.z), nrm(d.x, d.y, Math.max(0.12, d.z * 0.6)), d.w * 6.28, new THREE.Vector3(d.z * (1 + 0.1 * Math.sin(d.w * 40)), d.z * (0.95 - 0.12 * Math.min(1, d.z)), d.z));
  const s = D(1); const drops = instances(dropGeometry(Math.round(ctx.q(18, 30, 36) * Math.max(0.42, s)), Math.round(ctx.q(11, 17, 20) * Math.max(0.42, s))), wet, big.map(place)); const mist = instances(dropGeometry(ctx.q(8, 10, 12), ctx.q(4, 5, 6)), wet, small.map(place)); root.add(drops, mist);
  // --- ladybird
  const lb = ladybird(grain, D(ctx.q(0.5, 0.85, 1))); lb.position.copy(at(LADYBIRD[0], LADYBIRD[1], 0.0)); lb.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), nrm(LADYBIRD[0], LADYBIRD[1], 0.6)).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), LADYBIRD[2])); root.add(lb);
  // --- soft props: petal, needle, petiole, silk, eggs, aphids
  const soft = new Geo(); const n = (x: number) => Math.max(5, Math.round(x * s));
  const pc = Math.cos(0.75), ps = Math.sin(0.75);
  soft.param(n(44), n(60), (u, v) => { const a = u * 2 - 1, L = 4.1, w = 1.45 * Math.pow(Math.sin(Math.PI * Math.min(1, 0.03 + Math.pow(v, 1.5) * 0.9)), 0.62); const lx = (v - 0.5) * L - 0.22 * Math.exp(-((a / 0.3) ** 2)) * v ** 8, lz = a * w;
      const x = -6.35 + lx * pc - lz * ps, z = -3.1 + lx * ps + lz * pc; const base = onBlade(x, z) ? leafH(x, z) : leafH(x, zc(x) - halfW(x, -1, 0) * 0.96) - 0.1;
      const sm = (leafH(-6.35, -3.1) * 2 + base) / 3; return [x, Math.max(base + 0.05, sm + 0.12 + 0.55 * a * a * (0.5 + 0.5 * v) + 0.5 * smoothstep(0.72, 1, v) ** 2 + 0.05 * Math.sin(a * 9 + v * 4) * v), z]; },
    (u, v) => { const a = u * 2 - 1; const vein = 0.5 + 0.5 * Math.sin(a * 46 / (0.6 + v) + noise3(v * 8, a * 3, 1) * 2); let c = mix3([0.8, 0.3, 0.42], [0.88, 0.66, 0.7], smoothstep(0.05, 0.6, v)); c = mix3(c, [0.62, 0.16, 0.3], (1 - vein) * 0.28 * (1.1 - v)); c = mix3(c, [0.55, 0.5, 0.12], smoothstep(0.14, 0, v)); return mix3(c, [0.5, 0.26, 0.12], smoothstep(0.97, 1, v + 0.05 * noise3(a * 9, 1, 1) - 0.02) * 0.6); }, {});
  petiole(soft, n(20), n(50));
  const np: V3[] = []; for (let i = 0; i <= 12; i++) { const t = i / 12, x = 1.3 + 6.9 * t, z = -5.75 + 3.9 * t - 0.35 * Math.sin(t * 3); const on = halfW(x, -1, 0) > zc(x) - z; const y = on ? leafH(x, z) : leafH(x, z < 0 ? Math.max(z, zc(x) - halfW(x, -1, 0) * 0.93) : z) - 0.05; np.push([x, y + 0.13, z]); }
  for (let i = 1; i < 12; i++) np[i][1] = Math.max(np[i][1], (np[i - 1][1] + np[i + 1][1]) / 2);
  soft.tube(np, (t, a) => (0.115 - 0.085 * smoothstep(0.82, 1, t) + 0.05 * smoothstep(0.07, 0.03, t)) * (1 - 0.3 * Math.exp(-(((a - Math.PI) / 0.5) ** 2))), (u, v) => { const q = noise3(v * 40, u * 5, 2); let c = mix3([0.46, 0.2, 0.05], [0.62, 0.36, 0.1], q); if (v < 0.06) c = [0.16, 0.08, 0.04]; return v > 0.95 ? mix3(c, [0.12, 0.05, 0.02], 0.7) : c; }, n(14), n(90));
  const silk = (a: V3, b: V3, sag: number) => { const m: V3 = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2 - sag, (a[2] + b[2]) / 2]; soft.tube([a, m, b], 0.011, [0.75, 0.78, 0.8], 4, n(24)); return [a, m, b].map((q) => new THREE.Vector3(...q)); };
  const beads: THREE.Matrix4[] = []; const r3 = mulberry32(0x51c);
  if (k > 0.4) for (const c of [silk([-4.75, leafH(-4.75, -5.7) + 0.05, -5.65], [-2.1, leafH(-2.1, -6.0) + 0.05, -5.95], 0.1), silk([-4.4, leafH(-4.4, -5.1), -5.0], [-1.9, leafH(-1.9, -6.2), -6.3], 0.16), silk([-3.5, leafH(-3.5, -4.7), -4.6], [-3.1, -1.2, -7.6], 0.1)]) {
    const cv = new THREE.CatmullRomCurve3(c); for (let i = 1; i < 17; i++) { const p = cv.getPointAt(Math.min(0.97, (i + r3() * 0.6) / 17)); const q = 0.02 + 0.045 * r3() ** 2; p.y -= q; beads.push(new THREE.Matrix4().compose(p, new THREE.Quaternion(), new THREE.Vector3(q, q * 1.2, q))); }
  }
  const sm = new THREE.Mesh(soft.build(), detailMaterial(new THREE.MeshStandardMaterial({ roughness: 0.55, side: THREE.DoubleSide }), grain, { key: 'soft', scale: 0.55, bump: 0.12, vary: 0.2, cells: 0.05, sss: [1.1, 0.95, 0.75] })); sm.castShadow = sm.receiveShadow = true; root.add(sm);
  if (beads.length) root.add(instances(dropGeometry(10, 8, 0.9, 0.55), dropMaterial({ sun, body: [0.12, 0.2, 0.04], key: 'silk' }), beads));
  const bugs: THREE.Matrix4[] = []; ([[-5.9, 1.0, 0.3, 0.95], [-5.0, 1.25, 2.6, 0.75], [-5.5, 1.95, 4.2, 0.6], [-4.55, 1.85, 1.2, 0.42], [-6.5, 1.75, 5.5, 0.38]] as [number, number, number, number][]).forEach(([x, z, y, q]) => bugs.push(standing(at(x, z), nrm(x, z, 0.35), y, q)));
  const aph = instances(aphidGeometry(D(ctx.q(0.5, 0.85, 1))), detailMaterial(new THREE.MeshStandardMaterial({ roughness: 0.36 }), grain, { key: 'aph', scale: 1.2, bump: 0.3, vary: 0.2, sss: [1, 1.1, 0.4] }), bugs); aph.castShadow = aph.receiveShadow = true; root.add(aph);
  const eg = new Geo().param(n(18), n(16), (u, v) => { const a = u * 6.2832, b = v * Math.PI; const r = 0.155 * Math.sin(b) * (1 + 0.1 * Math.cos(b)); return [Math.cos(a) * r, 0.24 - 0.26 * Math.cos(b), Math.sin(a) * r]; }, (_u, v) => mix3([0.55, 0.2, 0.01], [0.85, 0.48, 0.04], v), { wrap: true });
  const eggs: THREE.Matrix4[] = []; const tint: THREE.Color[] = []; const r4 = mulberry32(0xe66);
  for (let j = -3; j <= 3; j++) for (let i = -3; i <= 3; i++) { const x = 5.7 + (i + (j & 1) * 0.5) * 0.27 + (r4() - 0.5) * 0.05, z = 3.0 + j * 0.235 + (r4() - 0.5) * 0.05, l = Math.hypot(x - 5.7, (z - 3.0) * 1.2), t1 = (r4() - 0.5) * 0.35, t2 = (r4() - 0.5) * 0.35, c = 0.8 + 0.3 * r4(); if (l > 0.72 || holeSdf(x, z) < 0.1) continue; eggs.push(standing(at(x, z, -0.02), nrm(x, z, 0.4).add(new THREE.Vector3(t1 + (x - 5.7) * 0.25, 0, t2 + (z - 3) * 0.25)).normalize(), 0, 0.92 + 0.16 * r4())); tint.push(new THREE.Color(c, c * (0.92 + 0.1 * r4()), c)); }
  const egg = instances(eg.build(), detailMaterial(new THREE.MeshStandardMaterial({ roughness: 0.3 }), grain, { key: 'egg', scale: 1.4, bump: 0.12, vary: 0.15, sss: [1.2, 0.8, 0.2] }), eggs, tint); egg.castShadow = egg.receiveShadow = true; root.add(egg);
  // pollen dust: a promise of the next scale
  const dust: THREE.Matrix4[] = []; const dc: THREE.Color[] = []; const r5 = mulberry32(0xd057);
  if (k > 0.4) for (let i = 0; i < 1200 && dust.length < ctx.q(120, 260, 360); i++) { const x = r5() * 19 - 9.5, z = r5() * 14 - 7, q = 0.014 + 0.018 * r5(), t = r5(); if (fbm3(x * 0.5, 2, z * 0.5, 3) < 0.44 || !free(x, z, q) || (Math.hypot(x - LEAF_ANCHOR.x, z - LEAF_ANCHOR.z) < 0.4)) continue; dust.push(standing(at(x, z), nrm(x, z), t * 6, q)); dc.push(new THREE.Color().setRGB(0.8, 0.5 + 0.15 * t, 0.08)); }
  if (dust.length) root.add(instances(new THREE.IcosahedronGeometry(1, 1), new THREE.MeshStandardMaterial({ roughness: 0.7 }), dust, dc));
  const pm = new THREE.MeshBasicMaterial(); const hide = (o: THREE.Object3D) => { o.visible = false; root.add(o); return o; };
  const proxies = k < 0.4 ? [] : [hide(instances(dropGeometry(12, 8), pm, big.map(place))), hide(instances(new THREE.SphereGeometry(1, 7, 5).scale(0.155, 0.26, 0.155).translate(0, 0.24, 0), pm, eggs)), hide(instances(aphidGeometry(0.5), pm, bugs))];
  root.position.copy(frame.off); root.scale.setScalar(frame.scale);
  return { root, soft: sm, lady: lb, proxies };
}
