import * as THREE from 'three';
import type { LevelFactory } from '../engine/types';
import { extend, makeEnv, makeSun, mulberry32, noise3, smoothstep } from '../engine/kit';
import { NOISE } from '../engine/glsl';
import { atomTile, beads, lobeMaterial, mergeGeo, molecularSkin, molecularSurface, tube, type Lobe } from './lib/organelle-mol';
import { ANCHOR7, FOOT, membranePlan, sheetHeight, tearSdf, template, THICK, type Placed, type ProteinKind } from './lib/organelle-proteins';
import { clippedSheet, headColor, headMaps, headTile, MACRO, TILE } from './lib/organelle-sheet';

const FOG = 0x0b3331;
const LUMEN = -3.1;

const build: LevelFactory = (ctx) => {
  const { renderer, q } = ctx, scene = new THREE.Scene(), msaa = ctx.quality > 0;
  scene.background = new THREE.Color(FOG); scene.fog = new THREE.FogExp2(FOG, 0.026);
  scene.environment = makeEnv(renderer, { top: 0xbfe6ff, horizon: 0x5fa3a8, bottom: 0x1d4a45, intensity: 0.32, lights: [
    { dir: [0.7, 1, 0.45], color: 0xfff0d8, size: 0.3, intensity: 1.6 }, { dir: [-0.9, 0.5, -0.5], color: 0x86c8ff, size: 0.45, intensity: 0.6 }, { dir: [-0.2, 0.35, 1], color: 0xffa3b8, size: 0.4, intensity: 0.4 }] });
  const sun = makeSun([0.85, 0.95, 0.5], 0xffeccc, 5.6, q(1024, 2048, 2048), 13); scene.add(sun);
  const rim = new THREE.DirectionalLight(0x7fc4ff, 0.7); rim.position.set(-8, 5, -7); scene.add(rim);

  const pickables: THREE.Object3D[] = [], plan = membranePlan(), H = sheetHeight, atoms = atomTile(renderer, q(256, 512, 512));
  const m4 = new THREE.Matrix4(), qa = new THREE.Quaternion(), qb = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), nv = new THREE.Vector3(), v3 = new THREE.Vector3(), sc = new THREE.Vector3();
  const placeMat = (p: Placed) => { const e = 0.5; nv.set(H(p.x - e, p.z) - H(p.x + e, p.z), 2 * e, H(p.x, p.z - e) - H(p.x, p.z + e)).normalize(); qa.setFromUnitVectors(up, nv); qb.setFromAxisAngle(up, p.rot); return m4.compose(v3.set(p.x, H(p.x, p.z), p.z), qa.multiply(qb), sc.setScalar(p.s)); };

  /* ---- lipid sheet ---- */
  const maps = headMaps(renderer, q(512, 1024, 1024));
  const sheetMat = lobeMaterial(maps, { vertexColors: false, roughness: 0.95 }, 0.9, 0.3);
  const macro = (m: THREE.Material) => extend(m, 'macro', (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vMP;').replace('#include <project_vertex>', '#include <project_vertex>\nvMP=(modelMatrix*vec4(transformed,1.)).xz;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec2 vMP;\n${NOISE}\n${MACRO}`).replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\ndiffuseColor.rgb*=zhMacro(vMP);').replace('float roughnessFactor=roughness*zhT.a;', 'float roughnessFactor=roughness*zhT.a; diffuseColor.rgb*=zhMacro(vMP);');
  });
  macro(sheetMat);
  const beadR = q(8.5, 12.5, 14), rng2 = mulberry32(99);
  const top = clippedSheet(29, q(64, 116, 116), (x, z) => H(x, z) + 0.075 * smoothstep(beadR - 1.5, beadR - 0.2, Math.hypot(x, z)) - 0.03, tearSdf, 1 / TILE);
  const topMesh = new THREE.Mesh(top.geo, sheetMat); topMesh.receiveShadow = true; scene.add(topMesh);
  const outer = new THREE.Mesh(clippedSheet(100, 50, (x, z) => H(x, z) + 0.045, () => 1, 1 / TILE, { skip: (x, z) => Math.max(Math.abs(x), Math.abs(z)) < 13.9 }).geo, sheetMat); outer.receiveShadow = true; scene.add(outer);
  const proxy = new THREE.Mesh(clippedSheet(25, 64, (x, z) => H(x, z) + 0.09, tearSdf, 1).geo, sheetMat); proxy.visible = false; scene.add(proxy); pickables.push(proxy);

  /* ---- lipid heads as beads, registered with the baked tile ---- */
  const cover = new Map<number, Placed[]>(), ck = (x: number, z: number) => Math.floor(x) * 512 + Math.floor(z);
  for (const p of plan) if (Math.hypot(p.x, p.z) < 17) for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) { const k = ck(p.x + i, p.z + j); cover.set(k, [...(cover.get(k) ?? []), p]); }
  const foot = new Map<ProteinKind, Lobe[]>();
  for (const k of Object.keys(FOOT) as ProteinKind[]) foot.set(k, [...template(k), ...(k === 'atp' ? template('atpRotor') : [])].filter((l) => Math.abs(l.y) < l.r + 0.1));
  const covered = (x: number, z: number) => { for (const p of cover.get(ck(x, z)) ?? []) { const c = Math.cos(p.rot), s = Math.sin(p.rot), dx = (x - p.x) / p.s, dz = (z - p.z) / p.s, lx = dx * c - dz * s, lz = dx * s + dz * c; if (Math.hypot(dx, dz) > 1.7) continue; for (const l of foot.get(p.kind)!) if ((lx - l.x) ** 2 + (lz - l.z) ** 2 < (l.r * 0.95) ** 2) return true; } return false; };
  const macroJS = new THREE.Color(), hs: Lobe[] = [], low: Lobe[] = [], rimHeads: { x: number; z: number; r: number }[] = [];
  const tile = headTile(), NT = Math.ceil(beadR / TILE + 0.5);
  for (let i = -NT; i <= NT; i++) for (let j = -NT; j <= NT; j++) for (const h of tile) {
    const x = h.x + i * TILE, z = h.z + j * TILE, r = Math.hypot(x, z); if (r > beadR) continue;
    const t = tearSdf(x, z); if (t < 0.02) continue;
    if (t < 0.42) { rimHeads.push({ x, z, r: h.r }); low.push({ x, z, y: H(x, z) - THICK - h.dy, r: h.r, c: headColor((h.k * 7.3) % 1).multiplyScalar(0.9) }); }
    if (covered(x, z)) continue;
    const s = 1 - smoothstep(beadR - 1.6, beadR, r + (h.k - 0.5) * 0.8); if (s < 0.05) continue;
    hs.push({ x, z, y: H(x, z) + h.dy, r: h.r * s, c: headColor(h.k, macroJS).clone() });
  }
  const headMesh = beads(hs, { msaa, rough: 0.34, sss: 0.35, lumps: atoms }); macro(headMesh.material as THREE.Material); scene.add(headMesh);

  /* ---- the tear: tails, inner leaflet, lumen beneath ---- */
  const lowMesh = beads(low, { msaa, rough: 0.4, sss: 0.3, shade: 0, lumps: atoms }); scene.add(lowMesh);
  const under = new THREE.Mesh(clippedSheet(16, 64, (x, z) => H(x, z) - THICK, tearSdf, 1 / TILE, { down: true, ox: -2, oz: -3 }).geo, sheetMat); scene.add(under);
  const wall = (iso: number, y0: number, y1: number) => { const e = clippedSheet(20, 110, H, (x, z) => tearSdf(x, z) - iso, 1).edge, pos: number[] = [], idx: number[] = []; for (const [a, b, c, d] of e) { const n = pos.length / 3; pos.push(a, H(a, b) + y0, b, c, H(c, d) + y0, d, c, H(c, d) + y1, d, a, H(a, b) + y1, b); idx.push(n, n + 1, n + 2, n, n + 2, n + 3); } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals(); return g; };
  const core = new THREE.Mesh(wall(0.34, -0.02, -THICK + 0.02), new THREE.MeshStandardMaterial({ color: 0x5b3512, roughness: 0.8, side: THREE.DoubleSide })); scene.add(core);
  const wallProxy = new THREE.Mesh(wall(0.06, 0.02, -THICK - 0.05), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })); wallProxy.visible = false; scene.add(wallProxy); pickables.push(wallProxy);
  const tails: THREE.BufferGeometry[] = [], tc = new THREE.Color();
  for (const h of rimHeads) for (const leaf of [0, 1]) for (const side of [-1, 1]) {
    const a = rng2() * 6.28, y0 = H(h.x, h.z) - (leaf ? THICK : 0), dir = leaf ? 1 : -1, L = THICK * (0.42 + rng2() * 0.12), kink = (rng2() - 0.5) * 0.16, ph = rng2() * 6;
    const pts = [0, 1, 2, 3].map((i) => new THREE.Vector3(h.x + Math.cos(a) * side * 0.042 + Math.sin(i * 2.1 + ph) * 0.02 + kink * (i / 3) ** 2, y0 + dir * (0.05 + (L * i) / 3), h.z + Math.sin(a) * side * 0.042 + Math.cos(i * 1.7 + ph) * 0.02 + kink * 0.6 * (i / 3) ** 2));
    const g = tube(new THREE.CatmullRomCurve3(pts), q(3, 5, 6), q(3, 4, 5), (t) => 0.034 * (0.86 + 0.2 * Math.abs(Math.sin(t * 14))), (t, _a, c) => c.copy(tc.set(leaf ? 0xe0a13c : 0xf3c860)).multiplyScalar(0.45 + 0.6 * Math.sin(Math.min(1, t * 1.2) * 1.6)));
    tails.push(g);
  }
  if (tails.length) { const t = new THREE.Mesh(mergeGeo(tails), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.38 })); t.receiveShadow = true; scene.add(t); }
  const floorH = (x: number, z: number) => LUMEN + (noise3(x * 0.4, 4, z * 0.4) - 0.5) * 0.7;
  const lumenMat = lobeMaterial(maps, { vertexColors: false, color: 0x9a86d8, emissive: 0x0d2a5a, emissiveIntensity: 0.55 }, 0.9, 0.2);
  const lumen = new THREE.Mesh(clippedSheet(24, 60, floorH, () => 1, 1 / TILE, { ox: -1, oz: -3 }).geo, lumenMat); lumen.receiveShadow = true; scene.add(lumen); pickables.push(lumen);

  /* ---- proteins ---- */
  const cell = q(0.165, 0.1, 0.088), kinds = Object.keys(FOOT) as ProteinKind[], nearR = 12.5, midR = q(12.5, 18, 21), solid = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.46 }), plain = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5 });
  molecularSkin(solid, atoms, { scale: 1.5, bump: 0.95, cavity: 0.85, sss: 0.4 }); molecularSkin(plain, atoms, { scale: 1.5, bump: 0.8, cavity: 0.85, sss: 0.4 });
  const nearTear = (p: Placed) => tearSdf(p.x, p.z) < FOOT[p.kind] + 0.9;
  const farLobes: Lobe[] = [], tint = new THREE.Color();
  const portal = plan[0];
  for (const k of kinds) {
    const src = k === 'atpRotor' ? 'atp' : k, all = plan.filter((p) => p.kind === src && p !== portal), rad = (p: Placed) => Math.hypot(p.x, p.z);
    for (const [ps, c, mat, pick] of [[all.filter((p) => rad(p) < nearR), cell * (k === 'pc' || k === 'fd' ? 0.7 : k === 'atp' ? 1.2 : k === 'atpRotor' ? 1.05 : 1), ctx.quality ? solid : plain, true], [all.filter((p) => rad(p) >= nearR && rad(p) < midR), q(0.24, 0.18, 0.17), plain, false]] as const) {
      if (!ps.length) continue;
      const cut = k === 'pc' || k === 'fd' || k === 'fnr' || k === 'rubisco' ? undefined : ps.some(nearTear) && pick ? -0.95 : -0.3;
      const mesh = new THREE.InstancedMesh(molecularSurface(template(k), { cell: c, cut }), mat, ps.length); mesh.castShadow = pick; mesh.receiveShadow = true;
      ps.forEach((p, i) => { mesh.setMatrixAt(i, placeMat(p)); mesh.setColorAt(i, tint.setScalar(p.tint)); });
      scene.add(mesh); if (pick) pickables.push(mesh);
    }
    // Beyond that, a handful of big lobes each is enough through the haze.
    const T = template(k), step = Math.max(1, Math.round(T.length / (k === 'atp' ? 34 : k === 'psii' || k === 'psi' ? 16 : 7))), grow = k === 'atp' ? 1.75 : 1.9;
    for (const p of all) if (rad(p) >= midR) { const m = placeMat(p); for (let i = step >> 1; i < T.length; i += step) { const l = T[i]; if (l.y < -0.1) continue; v3.set(l.x, l.y, l.z).applyMatrix4(m); farLobes.push({ x: v3.x, y: v3.y, z: v3.z, r: l.r * grow, c: l.c.clone().multiplyScalar(p.tint * 0.9) }); } }
  }
  scene.add(beads(farLobes, { msaa, rough: 0.5, bias: 0.1, shade: 0.8 }));

  /* ---- portal trimer: the next level seen from outside ---- */
  const hero = new THREE.Mesh(molecularSurface(template('lhc'), { cell: q(0.06, 0.036, 0.03), k: 2.1, cut: -0.3 }), solid);
  placeMat(portal).decompose(hero.position, hero.quaternion, hero.scale); hero.castShadow = hero.receiveShadow = true; scene.add(hero); pickables.push(hero);
  const topY = H(...ANCHOR7) + 0.27;

  /* ---- ions, waters and small drifters ---- */
  const clock = { value: 0 }, mr = mulberry32(7), motes: Lobe[] = [], pal = [0xbfe9ff, 0xffd79a, 0xb7a3ff, 0xe9fbff].map((c) => new THREE.Color(c));
  for (let i = 0; i < q(110, 300, 460); i++) { const a = mr() * 6.28, r = Math.sqrt(mr()) * 20, x = Math.cos(a) * r, z = Math.sin(a) * r; motes.push({ x, z, y: H(x, z) + 0.5 + mr() ** 1.5 * 7, r: 0.018 + mr() ** 3 * 0.035, c: pal[Math.floor(mr() * 4)] }); }
  scene.add(beads(motes, { msaa, rough: 0.2, sss: 1.4, drift: clock, bias: 0, shade: 0.2 }));

  return {
    scene, sun, pickables, anchor: new THREE.Vector3(ANCHOR7[0], topY, ANCHOR7[1]), pitch: 46,
    heightAt: (x, z) => { const a = Math.hypot(x - ANCHOR7[0], z - ANCHOR7[1]); return H(x, z) + 0.09 + 0.18 * (1 - smoothstep(0.45, 0.95, a)); },
    look: { exposure: 1, bloom: 0.22, bloomThreshold: 1.1, vignette: 0.28, saturation: 1, contrast: 1.03, ao: 0.9, dof: 0.55 },
    update(f) { clock.value = f.time; },
  };
};
export default build;
