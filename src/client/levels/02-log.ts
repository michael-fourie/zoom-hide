import * as THREE from 'three';
import type { LevelFactory } from '../engine/types';
import { clamp, fbm3, makeEnv, makeSun, mulberry32, noise3, smoothstep } from '../engine/kit';
import { Geo, HeightGrid, mix3, type V3 } from './lib/macro-geo';
import { barkMaps } from './lib/forest-common';
import { SUN } from './lib/macro-leafscene';
import { bladeGeometry, halfW, onBlade, zc } from './lib/macro-leaf';
import { bakeGrain, detailMaterial, dropGeometry, dropMaterial, instances, standing } from './lib/macro-mat';
import { frondGeometry, mossMaterial, shootGeometry } from './lib/macro-moss';
import { Bark, CUSHIONS, LOG_ANCHOR, lichenMesh, logGeometry, logMaterial, outward, surf, wrap } from './lib/macro-log';
import { MYCENA, WAX, acorn, bracket, elfCup, mushroom, pixieCup, stub, twig } from './lib/macro-fungi';
import { snail } from './lib/macro-critters';

const Y = new THREE.Vector3(0, 1, 0);
const onBladeSolid = (x: number, z: number) => Math.abs(z - zc(x)) < halfW(x, z < zc(x) ? -1 : 1, 0) * 0.97;
const level: LevelFactory = (ctx) => {
  const scene = new THREE.Scene(); const { renderer: r, q } = ctx; const k = q(0.42, 0.8, 1);
  scene.environment = makeEnv(r, { top: 0xcfdcdc, horizon: 0x8fa873, bottom: 0x1c2a0c, intensity: 0.3, lights: [
    { dir: SUN, color: 0xfff1d0, size: 0.16, intensity: 22 }, { dir: [0.75, 0.75, 0.4], color: 0xe6efec, size: 0.55, intensity: 1.7 }, { dir: [0.1, 0.9, 0.9], color: 0xf2f6f2, size: 0.3, intensity: 2.2 }] });
  scene.environmentIntensity = 0.58; // no fog, no sky: around the trunk level 1 shows
  const sun = makeSun(SUN, 0xffe0ad, 5.0, q(1024, 2048, 2048), 14); scene.add(sun);
  const grain = bakeGrain(r, q(256, 512, 512));

  // --- trunk
  const bark = new Bark(q(96, 136, 144)); const g0 = new HeightGrid(q(120, 180, 200), 13, (x, z) => bark.y(x, z)); const mossAt = { at: (x: number, z: number) => bark.moss(x, z) };
  const at = (x: number, z: number) => bark.y(x, z);
  const log = new THREE.Mesh(logGeometry(bark), logMaterial(r, q(512, 1024, 1024), barkMaps(r, q(512, 768, 768)))); log.receiveShadow = log.castShadow = true; scene.add(log);
  const pickH = new HeightGrid(200, 13, (x, z) => { const [a, s] = bark.under(x, z), e = 0.2 * smoothstep(0.35, 0.7, bark.mossy(a, s)); return Math.hypot(x - LOG_ANCHOR.x, z - LOG_ANCHOR.z) < 1 ? bark.y(x, z) + 0.08 : bark.y(x, z) + e; }); const pick = pickH.pickable(4, -9, 12.5); scene.add(pick);
  const anchor = new THREE.Vector3(LOG_ANCHOR.x, at(LOG_ANCHOR.x, LOG_ANCHOR.z) + 0.13, LOG_ANCHOR.z);
  const P = (x: number, z: number, lift = 0) => new THREE.Vector3(x, at(x, z) + lift, z); const N = (x: number, z: number, e = 0.5) => g0.normal(x, z, e);
  const pos = (x: number, z: number, lift = 0): V3 => [x, at(x, z) + lift, z];

  // --- the leaf that leads down is level 3 itself; only its shadow falls here
  const shade = new THREE.Mesh(bladeGeometry(64, 12), new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, side: THREE.DoubleSide })); shade.position.copy(anchor); shade.scale.setScalar(1 / 20); shade.castShadow = true; scene.add(shade);
  /** 0 in the open, 1 deep under the blade. */
  const under = (x: number, z: number) => { const lx = (x - anchor.x) * 20, lz = (z - anchor.z) * 20; let o = 0; for (const m of [-2.2, -1.4, -0.7, 0, 0.8]) if (onBlade(clamp(lx - 0.6, -9.9, 9.9), lz - 0.3, m)) o += 0.2; return Math.abs(lx) > 12 ? 0 : o; };

  /** Never visible: the blade covers it along the whole line of sight. */
  const buried = (x: number, z: number) => [0.6, 1.8, 3.2].every((t) => onBlade((x - anchor.x) * 20 + 0.48 * t, (z - anchor.z) * 20 + 0.88 * t, 1));

  // --- moss
  const rm = mulberry32(0x3055); const shoots: THREE.Matrix4[] = [], sc: THREE.Color[] = [], fronds: THREE.Matrix4[] = [], fc: THREE.Color[] = [];
  const CUPS: V3[] = [[0.0, -5.7, 0.82], [1.35, -6.3, 0.62], [-0.9, -6.7, 0.55], [0.55, -7.0, 0.44], [-9.0, 3.9, 0.6]]; const DEAD: number[][] = [[4.6, 8.6, 0.23, 0.7, 1, 1, 1], [-8.4, -6.6, 0.14, 2.6, 1, 0.75, 0.6], [-4.6, 7.3, 0.1, 4.2, 0.75, 0.6, 0.55], [9.6, -4.4, 0.12, 5.2, 1.05, 1.05, 0.9], [-0.4, -10.4, 0.17, 1.4, 0.9, 0.7, 0.6], [10.4, 4.9, 0.2, 3.3, 1, 0.9, 0.8]];
  const covered = (x: number, z: number) => DEAD.some(([a, b, s, yaw]) => { const dx = x - a, dz = z - b, c = Math.cos(yaw), n = Math.sin(yaw), u = (dx * c - dz * n) / s, v = (dx * n + dz * c) / s; return Math.abs(u) < 9.5 && onBladeSolid(u, v); });
  const blocked = (x: number, z: number) => covered(x, z) || Math.hypot(x + 5, z + 4) < 1.5 || CUPS.some(([a, b, c]) => Math.hypot(a - x, b - z) < c * 1.1 + 0.2);
  const farS: THREE.Matrix4[] = [], farC: THREE.Color[] = [];
  const tint = (g: number, sp: number, w: number) => new THREE.Color().setRGB(g * (0.86 + 0.44 * smoothstep(0.35, 0.6, sp) + 0.15 * w), g, g * 0.85);
  // Bark coordinates again, so the carpet wraps the flank evenly. It thins into level 1's painted moss at the border.
  const step = q(0.36, 0.26, 0.245), EA = 23, spots: [number, number][] = [];
  for (let s = -10; s < 16; s += step) for (let a = -EA; a < EA; a += step) spots.push([a + rm() * step, s + rm() * step]);
  for (const [a, s] of spots) {
    const t = rm(), w = rm(), yaw = rm() * 6.28, d = Math.hypot(a, s); if (d > 17 && rm() < 0.4) continue;
    const g = d < 13.5 ? null : surf(a, s), m = g ? g.moss : bark.mossy(a, s); if (m < 0.32 + 0.3 * w) continue;
    const h0 = g ? g.h : bark.height(a, s), [x, y, z] = wrap(a, s, h0 - 0.05); if (blocked(x, z)) continue;
    const da = Math.hypot(x - anchor.x, z - anchor.z); if (da < 1.9 + 0.3 * t) continue;
    const tone = fbm3(x * 0.55, 3, z * 0.55, 3), species = fbm3(x * 0.3 + 20, 1, z * 0.3, 2), big = 0.75 + 0.5 * smoothstep(0.3, 0.6, tone); const h = (0.27 + 0.17 * t) * (step / 0.2) ** 0.7 * big * (1 + 0.45 * smoothstep(9, 13, d)); const nn = outward(s).lerp(Y, 0.25); nn.x += (t - 0.5) * 0.5; nn.z += (w - 0.5) * 0.5; nn.normalize();
    if (da > 2.6 && ((m < 0.8 && w < 0.4) || species < 0.3)) { if (w < 0.55) { fronds.push(standing(new THREE.Vector3(x, y + 0.07, z), nn, yaw, (0.34 + 0.3 * t) * (step / 0.2) ** 0.6)); const g = 0.6 + 0.6 * tone; fc.push(new THREE.Color().setRGB(g * (0.62 + 0.35 * t), g * 0.9, g * 0.8)); } if (species < 0.3 && t < 0.55 && d < 9) continue; }
    (d > 8.5 ? farS : shoots).push(standing(new THREE.Vector3(x, y, z), nn, yaw, new THREE.Vector3(h * 0.92, h, h * 0.92))); (d > 8.5 ? farC : sc).push(tint(0.62 + 0.68 * smoothstep(0.25, 0.65, tone) + 0.25 * (t - 0.5), species, w));
  }
  // Around the leaf the carpet gets finer and finer: this is the ground of level 3, seen from a twentieth of the distance.
  const fine: THREE.Matrix4[] = [], finC: THREE.Color[] = []; const kf = q(1.5, 1.12, 1);
  for (const [r0, r1, st, hh] of [[0, 0.8, 0.036, 0.098], [0.8, 1.3, 0.06, 0.155], [1.3, 2.1, 0.115, 0.26]]) for (let gz = -r1; gz < r1; gz += st * kf) for (let gx = -r1; gx < r1; gx += st * kf) {
    const x = anchor.x + gx + rm() * st * kf, z = anchor.z + gz + rm() * st * kf, t = rm(), w = rm(), yaw = rm() * 6.28, da = Math.hypot(x - anchor.x, z - anchor.z), edge = da + (t - 0.5) * 0.16; if (edge < r0 || edge >= r1 || bark.moss(x, z) < 0.3) continue;
    const o = under(x, z); if (buried(x, z)) continue; const tone = fbm3(x * 2.4, 5, z * 2.4, 3), species = fbm3(x * 1.7 + 20, 1, z * 1.7, 2); const h = hh * (0.72 + 0.5 * t) * (0.75 + 0.55 * tone) * kf ** 0.6 * (1 - 0.35 * o);
    const nn = new THREE.Vector3((t - 0.5) * 0.9, 1, (w - 0.5) * 0.9).normalize(); (hh > 0.2 ? shoots : fine).push(standing(P(x, z, -0.14 * h), nn, yaw, h)); (hh > 0.2 ? sc : finC).push(tint((0.42 + 0.78 * smoothstep(0.25, 0.65, tone) + 0.35 * (t - 0.5)) * (1 - 0.55 * o) * (0.86 + 0.14 * smoothstep(0.7, 1.8, da)), species * 0.55 + 0.17, w));
  }
  const mm = mossMaterial(1.1); const shootMesh = instances(shootGeometry(q(9, 11, 11), 1), mm, shoots, sc); const frondMesh = instances(frondGeometry(q(4, 5, 5), 1), mm, fronds, fc); const fineMesh = instances(shootGeometry(q(10, 11, 12), q(1, 2, 2), 7), mm, fine, finC); const farMesh = instances(shootGeometry(q(6, 7, 7), 1, 3), mm, farS, farC); for (const o of [shootMesh, farMesh, frondMesh, fineMesh]) { o.castShadow = o.receiveShadow = true; scene.add(o); }

  // --- wood: stub, twigs, acorn
  const buildWood = (k: number) => { const wood = new Geo(); wood.set(pos(-5, -4, 0.35), [0.16, 0.4, 0.2]); stub(wood, 1.12, 2.1, k); wood.set([0, 0, 0]);
  const lay = (pts: [number, number, number][], rad: number, seed: number) => twig(wood, pts.map(([x, z, l]) => pos(x, z, l + rad)), rad, seed, k);
  lay([[-9.5, 2.6, 0.3], [-7.5, 3.4, 0.5], [-5.4, 4.0, 0.75], [-3.6, 3.7, 0.8], [-1.6, 2.9, 0.55]], 0.17, 1); lay([[-6.5, 3.7, 0.6], [-6.2, 4.9, 0.8], [-6.6, 6.0, 0.5]], 0.09, 2);
  lay([[4.4, -2.2, 0.15], [5.6, -3.6, 0.3], [6.4, -5.4, 0.4], [7.9, -6.9, 0.35], [8.6, -8.8, 0.3]], 0.14, 3); lay([[0.2, 8.6, 0.3], [2.2, 7.9, 0.4], [4.4, 7.7, 0.55], [6.6, 6.9, 0.6]], 0.11, 4); lay([[-1.8, -9.6, 0.3], [0.2, -8.7, 0.45], [2.0, -8.9, 0.5]], 0.1, 5);
  wood.set(pos(4.4, -5.3, 0.02), [0.1, 2.3, 0.06], 1.05); acorn(wood, k); return wood.build(); };
  const woodM = new THREE.Mesh(buildWood(k), detailMaterial(new THREE.MeshStandardMaterial({ roughness: 0.82, side: THREE.DoubleSide }), grain, { key: 'wood', scale: 0.7, bump: 0.75, vary: 0.5, cells: 0.04, stretch: [1.9, 0.3, 1.9] })); woodM.castShadow = woodM.receiveShadow = true; scene.add(woodM);

  // --- fungi
  const buildFungi = (k: number) => { const fg = new Geo(); const rf = mulberry32(0xf0f);
  ([[0.2, 0.55, 1.55], [0.75, 1.0, 1.25], [-0.5, 0.95, 1.35], [-0.05, 1.45, 1.15], [1.3, 0.5, 1.2], [-1.1, 0.45, 1.3], [0.55, 1.75, 0.85], [-1.55, 1.05, 0.95], [1.75, 1.15, 0.8], [2.6, 0.6, 1.0]] as V3[]).forEach(([a, y, R], i) => { const an = a + 0.35, rad = 1.2; const x = -5 + Math.cos(an) * rad, z = -4 + Math.sin(an) * rad; fg.set([x, at(-5, -4) + 0.35 + y, z], [0, -an, 0.16 + 0.1 * rf()]); bracket(fg, R, i * 1.7 + 1, k * 0.8); });
  ([[7.9, 3.6, 1.0, 0.4], [8.6, 3.0, 0.85, 1.2], [7.3, 4.2, 0.8, 5.9]] as [number, number, number, number][]).forEach(([x, z, R, a], i) => { fg.set(pos(x, z, 0.12), [0, a, 0.25]); bracket(fg, R, i * 2.3 + 20, k); });
  const shroom = (x: number, z: number, H: number, R: number, lx: number, lz: number, w = false) => { fg.set(pos(x, z)); mushroom(fg, H, R, lx, lz, w ? WAX : MYCENA, rf() * 6, k * 0.75); };
  ([[-2.2, 4.6, 2.1, 0.62, 0.35, 0.2], [-2.7, 4.9, 1.6, 0.5, -0.4, 0.25], [-1.8, 5.1, 1.35, 0.46, 0.45, 0.4], [-2.5, 4.2, 1.2, 0.4, -0.3, -0.35], [-1.6, 4.4, 1.65, 0.48, 0.6, -0.25], [-3.1, 4.5, 0.85, 0.3, -0.4, 0], [-2.1, 5.5, 0.8, 0.27, 0.1, 0.35], [-1.3, 4.9, 0.7, 0.24, 0.3, 0.1]] as number[][]).forEach((a) => shroom(...(a as [number, number, number, number, number, number])));
  ([[7.4, -1.9, 1.35, 0.72, 0.12, 0.1], [8.35, -2.0, 1.0, 0.55, 0.2, -0.12], [7.0, -1.1, 0.75, 0.42, -0.15, 0.1], [8.0, -1.0, 0.6, 0.3, 0.1, 0.1]] as number[][]).forEach((a) => shroom(...(a as [number, number, number, number, number, number]), true));
  ([[-9.0, -0.6, 1.5, 0.45, -0.2, 0.2], [-8.6, -0.9, 1.1, 0.36, 0.3, -0.1], [-9.4, -1.0, 0.9, 0.3, -0.3, -0.2]] as number[][]).forEach((a) => shroom(...(a as [number, number, number, number, number, number])));
  CUPS.forEach(([x, z, R]) => { fg.set(pos(x, z, 0.1 * R), [0.25 * (rf() - 0.5), rf() * 6, 0.35 * (rf() - 0.5)]); elfCup(fg, R, rf() * 6, k * 0.75); }); return fg.build(); };
  const fungi = new THREE.Mesh(buildFungi(k), detailMaterial(new THREE.MeshStandardMaterial({ roughness: 0.52, side: THREE.DoubleSide }), grain, { key: 'fungi', scale: 1.1, bump: 0.16, vary: 0.22, cells: 0.05, sss: [0.5, 0.3, 0.16] })); fungi.castShadow = fungi.receiveShadow = true; scene.add(fungi);

  // --- snail
  const sg = snail(k * 0.8); const sn = new THREE.Mesh(sg, detailMaterial(new THREE.MeshPhysicalMaterial({ roughness: 0.42, clearcoat: 0.5, clearcoatRoughness: 0.25 }), grain, { key: 'snail', scale: 1.2, bump: 0.2, vary: 0.3, cells: 0.15 })); const sq = N(-0.9, -2.0, 1.3);
  sn.position.copy(P(-0.9, -2.0, 0.1)); sn.quaternion.setFromUnitVectors(Y, sq).multiply(new THREE.Quaternion().setFromAxisAngle(Y, 0.5)); sn.castShadow = sn.receiveShadow = true; scene.add(sn);

  // --- lichen
  const ll: { x: number; z: number; r: number; kind: 0 | 1; rot: number }[] = ([[-1.9, 0.8, 1.15, 0], [0.9, -3.6, 1.3, 0], [3.3, -3.2, 0.85, 1], [-3.2, -1.4, 0.8, 1], [5.9, -7.6, 1.2, 0], [-2.4, -5.4, 1.1, 0], [4.9, 5.3, 1.1, 0], [1.6, 6.3, 0.9, 1], [-6.7, -7.0, 1.3, 0], [8.9, 1.9, 0.8, 1], [-8.0, 1.9, 0.9, 0], [6.4, -2.6, 0.7, 0], [-5.6, 8.9, 0.9, 1], [-7.6, -5.2, 0.7, 1], [0.4, 9.6, 1.1, 0], [2.4, -5.0, 0.55, 1], [-0.6, -8.6, 0.8, 0]] as [number, number, number, 0 | 1][]).map(([x, z, R, kind], i) => ({ x, z, r: R, kind, rot: i * 1.9 }));
  const lic = lichenMesh(r, q(512, 1024, 1024), ll, at, q(12, 18, 21)); lic.receiveShadow = true; scene.add(lic);
  const pg = new Geo(); pixieCup(pg, k * 0.75); const cups: THREE.Matrix4[] = [], cc: THREE.Color[] = []; const rp = mulberry32(0x91c);
  for (const [cx, cz, cr, cn] of [[-1.3, 1.9, 0.9, 9], [5.4, 3.9, 0.9, 8], [-4.6, -1.0, 0.6, 5], [4.6, -7.2, 0.8, 7], [-6.4, 8.0, 0.8, 6]]) for (let i = 0; i < cn; i++) { const a = rp() * 6.28, d = cr * Math.sqrt(rp()), x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d, h = 0.4 + 0.65 * rp(); cups.push(standing(P(x, z, -0.05), new THREE.Vector3((rp() - 0.5) * 0.4, 1, (rp() - 0.5) * 0.4).normalize(), rp() * 6, new THREE.Vector3(h * 0.95, h, h * 0.95))); const c = 0.85 + 0.3 * rp(); cc.push(new THREE.Color(c, c, c)); }
  const cupM = instances(pg.build(), detailMaterial(new THREE.MeshStandardMaterial({ roughness: 0.9, side: THREE.DoubleSide }), grain, { key: 'cup', scale: 1.6, bump: 0.7, vary: 0.5, cells: 0.25 }), cups, cc); cupM.castShadow = cupM.receiveShadow = true; scene.add(cupM);

  // --- fallen amber leaves
  const curl = (x: number, z: number) => 0.07 * z * z * (0.35 + 0.65 * smoothstep(-9, 8, x)) * 0.8 + 0.012 * x * x + 0.35 * Math.sin(x * 0.7) + 0.5 * noise3(x * 0.35, 2, z * 0.35) + 0.25 * Math.sin(z * 1.3 + x) + 0.3 * Math.exp(-((z / 0.3) ** 2));
  const amberG = bladeGeometry(q(40, 54, 64), q(7, 9, 11), curl, false); const deadMat = detailMaterial(new THREE.MeshPhysicalMaterial({ roughness: 0.5, side: THREE.DoubleSide, clearcoat: 0.25, clearcoatRoughness: 0.4 }), grain, { key: 'dead', scale: 0.18, bump: 0.5, vary: 0.35, cells: 0.1, sss: [1.5, 0.8, 0.2] });
  { const p = amberG.attributes.position, c = amberG.attributes.color as THREE.BufferAttribute; for (let i = 0; i < p.count; i++) { const x = p.getX(i), z = p.getZ(i), d = Math.abs(z); const f = Math.abs((((x - 0.75 * d) / 1.9) % 1 + 1) % 1 - 0.5) * 2; const v = Math.max(smoothstep(0.82, 0.96, f), smoothstep(0.35, 0.15, d)); let col: V3 = mix3([0.34, 0.095, 0.008], [0.58, 0.27, 0.02], fbm3(x * 0.4, 3, z * 0.4, 3) * 1.5 - 0.3); col = mix3(col, [0.2, 0.07, 0.02], smoothstep(0.52, 0.66, fbm3(x * 0.8 + 5, 1, z * 0.8, 3)) * 0.85); col = mix3(col, [0.62, 0.4, 0.12], v * 0.6); c.setXYZ(i, ...col); } }
  const dead: THREE.Matrix4[] = [], dcol: THREE.Color[] = []; DEAD.forEach(([x, z, s, a, cr, cg, cb]) => { dead.push(standing(P(x, z, 0.26), N(x, z, 1.4), a, s)); dcol.push(new THREE.Color(cr, cg, cb)); });
  const amber = instances(amberG, deadMat, dead, dcol); amber.castShadow = amber.receiveShadow = true; scene.add(amber);

  // --- pine needles, sporophytes, water beads
  const ng = new Geo(); for (const s of [-1, 1]) ng.tube([[0, 0, 0], [0.45, 0.02, s * 0.03], [1.0, 0.05, s * 0.12], [1.45, 0.02, s * 0.24]], (t) => 0.0125 * (1 - 0.7 * smoothstep(0.85, 1, t)), (_u, v) => (v < 0.09 ? [0.1, 0.05, 0.025] : mix3([0.36, 0.15, 0.04], [0.5, 0.27, 0.08], v)), 4, 6); 
  const rn = mulberry32(0x91e); const needles: THREE.Matrix4[] = [], nc: THREE.Color[] = []; for (let i = 0; i < q(60, 120, 170); i++) { const a = rn() * 6.28, d = 12 * Math.sqrt(rn()), x = Math.cos(a) * d, z = Math.sin(a) * d, y = rn() * 6.28, t = rn(), nn = N(x, z, 0.8); if (Math.hypot(x - anchor.x, z - anchor.z) < 1.2) continue; nn.x += (t - 0.5) * 0.3; nn.normalize(); needles.push(standing(P(x, z, 0.05 + 0.26 * mossAt.at(x, z)), nn, y, 0.8 + 0.6 * t)); nc.push(new THREE.Color().setRGB(0.7 + 0.6 * t, 0.7 + 0.45 * t, 0.7)); }
  const need = instances(ng.build(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45 }), needles, nc); need.castShadow = need.receiveShadow = true; scene.add(need);
  const pgk = new Geo().tube([[0, 0, 0], [0.02, 0.5, 0.01], [0.0, 0.92, 0.02], [0.05, 1.0, 0.03], [0.13, 1.0, 0.04]], 0.012, (_u, v) => mix3([0.35, 0.05, 0.02], [0.6, 0.2, 0.04], v), 4, 8); pgk.param(7, 6, (u, v) => { const a = u * 6.2832, rr = 0.05 * Math.pow(Math.sin(Math.PI * Math.min(1, v * 0.97 + 0.02)), 0.6) * (1 - 0.45 * v); return [0.11 + 0.21 * v, 1.0 + rr * Math.cos(a) - 0.05 * v * v, 0.04 + rr * Math.sin(a)]; }, (_u, v) => mix3([0.34, 0.4, 0.06], [0.6, 0.2, 0.03], v), { wrap: true, flip: true });
  const rs = mulberry32(0x5b0); const spores: THREE.Matrix4[] = []; for (const [cx, cz, cr] of CUSHIONS) { const m = q(10, 22, 34); for (let i = 0; i < m; i++) { const a = rs() * 6.28, d = cr * 0.72 * Math.sqrt(rs()), x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d, t = rs(), u = rs(); if (fbm3(x * 0.9, 8, z * 0.9, 2) < 0.4 || Math.hypot(x - anchor.x, z - anchor.z) < 1.25 || blocked(x, z)) continue; spores.push(standing(P(x, z, 0.05), new THREE.Vector3((t - 0.5) * 0.5, 1, (u - 0.5) * 0.5).normalize(), u * 40, 0.75 + 0.5 * t)); } }
  const sp = instances(pgk.build(), detailMaterial(new THREE.MeshStandardMaterial({ roughness: 0.4 }), grain, { key: 'spore', scale: 1, bump: 0.05, vary: 0.1, sss: [1.2, 0.7, 0.3] }), spores); sp.castShadow = true; scene.add(sp);
  const rd = mulberry32(0xdd), beads: THREE.Matrix4[] = []; const nb = q(80, 160, 220); for (let i = 0; i < nb * 3 && beads.length < nb; i++) { const a = rd() * 6.28, d = 11 * Math.sqrt(rd()), x = Math.cos(a) * d, z = Math.sin(a) * d, s = 0.035 + 0.09 * rd() ** 3, m = mossAt.at(x, z); if (Math.hypot(x - anchor.x, z - anchor.z) < 0.95 || (m > 0.2 && m < 0.6)) continue; beads.push(standing(P(x, z, m > 0.5 ? 0.2 + 0.12 * rd() : -0.01), m > 0.5 ? Y : N(x, z, 0.15), a, m > 0.5 ? s * 0.8 : s)); }
  { const rk = mulberry32(0xdde); for (let i = 0; i < 26; i++) { const a = rk() * 6.28, d = 0.3 + 0.75 * rk(), x = anchor.x + Math.cos(a) * d, z = anchor.z + Math.sin(a) * d, s = 0.007 + 0.014 * rk() ** 2; if (under(x, z) < 0.1) beads.push(standing(P(x, z, 0.055 + 0.05 * d), Y, a, s)); } }
  scene.add(instances(dropGeometry(q(8, 9, 10), q(5, 6, 6), 0.5, 0.85), dropMaterial({ sun: new THREE.Vector3(...SUN), body: [0.1, 0.11, 0.05], key: 'bead' }), beads));

  // --- focus height: smooth, and exact at the leaf
  const soft = new HeightGrid(36, 13, (x, z) => pickH.at(x, z)); const fix = anchor.y - soft.at(anchor.x, anchor.z);
  // Coarse invisible stand-ins keep taps cheap.
  const pm = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }); const hide = <T extends THREE.Object3D>(o: T) => { o.visible = false; scene.add(o); return o; };
  const sp2 = hide(new THREE.Mesh(snail(0.45), pm)); sp2.position.copy(sn.position); sp2.quaternion.copy(sn.quaternion); const cg = new Geo(); pixieCup(cg, 0.4);
  const proxies = [hide(new THREE.Mesh(buildWood(0.45), pm)), hide(new THREE.Mesh(buildFungi(0.42), pm)), sp2, hide(instances(cg.build(), pm, cups)), hide(instances(bladeGeometry(24, 5, curl, false), pm, dead))];
  return {
    scene, sun, anchor, heightAt: (x, z) => soft.at(x, z) + fix * Math.exp(-((x - anchor.x) ** 2 + (z - anchor.z) ** 2) / 1.5),
    pickables: [pick, ...proxies],
    look: { exposure: 1.1, contrast: 1.15 }, cutout: true, rim: { inner: 14, outer: 22 },
  };
};
export default level;
