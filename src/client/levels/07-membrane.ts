import * as THREE from 'three';
import type { LevelFactory } from '../engine/types';
import { mulberry32, noise3, smoothstep } from '../engine/kit';
import { atomTile, beads, lobeMaterial, mergeGeo, molecularSkin, molecularSurface, organelleLight, tube, type Lobe } from './lib/organelle-mol';
import { ANCHOR7, farBeads, FOOT, membranePlan, sheetHeight, tearSdf, template, THICK, type Placed, type ProteinKind } from './lib/organelle-proteins';
import { clippedSheet, headColor, headMaps, headTile, macroTint, sheetMaterial, TILE } from './lib/organelle-sheet';

const LUMEN = -3.1;

const build: LevelFactory = (ctx) => {
  const { renderer, q } = ctx, scene = new THREE.Scene(), msaa = ctx.quality > 0;
  scene.background = new THREE.Color(0x1f5a30);
  const sun = organelleLight(renderer, scene, q(1024, 2048, 2048), 17);

  const pickables: THREE.Object3D[] = [], plan = membranePlan(), H = sheetHeight, atoms = atomTile(renderer, q(256, 512, 512));
  const m4 = new THREE.Matrix4(), qa = new THREE.Quaternion(), qb = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), nv = new THREE.Vector3(), v3 = new THREE.Vector3(), sc = new THREE.Vector3();
  const placeMat = (p: Placed) => { const e = 0.5; nv.set(H(p.x - e, p.z) - H(p.x + e, p.z), 2 * e, H(p.x, p.z - e) - H(p.x, p.z + e)).normalize(); qa.setFromUnitVectors(up, nv); qb.setFromAxisAngle(up, p.rot); return m4.compose(v3.set(p.x, H(p.x, p.z), p.z), qa.multiply(qb), sc.setScalar(p.s)); };

  /* ---- lipid sheet ---- */
  const maps = headMaps(renderer, q(512, 1024, 1024));
  const sheetMat = sheetMaterial(maps);
  const beadR = q(8.5, 12.5, 14), rng2 = mulberry32(99);
  const top = clippedSheet(29, q(64, 116, 116), (x, z) => H(x, z) - 0.15 * smoothstep(8, 6.5, Math.hypot(x, z)) + 0.075 * smoothstep(beadR - 1.5, beadR - 0.2, Math.hypot(x, z)) - 0.03, tearSdf, 1 / TILE);
  const topMesh = new THREE.Mesh(top.geo, sheetMat); topMesh.receiveShadow = true; scene.add(topMesh);
  const outer = new THREE.Mesh(clippedSheet(84, 42, (x, z) => H(x, z) + 0.045, () => 1, 1 / TILE, { skip: (x, z) => Math.max(Math.abs(x), Math.abs(z)) < 14 }).geo, sheetMat); outer.receiveShadow = true; scene.add(outer);
  const proxy = new THREE.Mesh(clippedSheet(25, 64, (x, z) => H(x, z) + 0.09, tearSdf, 1).geo, sheetMat); proxy.visible = false; scene.add(proxy); pickables.push(proxy);

  /* ---- lipid heads as beads, registered with the baked tile ---- */
  const cover = new Map<number, Placed[]>(), ck = (x: number, z: number) => Math.floor(x) * 512 + Math.floor(z);
  for (const p of plan.slice(1)) if (Math.hypot(p.x, p.z) < 17) for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) { const k = ck(p.x + i, p.z + j); cover.set(k, [...(cover.get(k) ?? []), p]); }
  const foot = new Map<ProteinKind, Lobe[]>();
  for (const k of Object.keys(FOOT) as ProteinKind[]) foot.set(k, [...template(k), ...(k === 'atp' ? template('atpRotor') : [])].filter((l) => Math.abs(l.y) < l.r + 0.1));
  const covered = (x: number, z: number) => { for (const p of cover.get(ck(x, z)) ?? []) { const c = Math.cos(p.rot), s = Math.sin(p.rot), dx = (x - p.x) / p.s, dz = (z - p.z) / p.s, lx = dx * c - dz * s, lz = dx * s + dz * c; if (Math.hypot(dx, dz) > 1.7) continue; for (const l of foot.get(p.kind)!) if ((lx - l.x) ** 2 + (lz - l.z) ** 2 < (l.r * 0.95) ** 2) return true; } return false; };
  const macroJS = new THREE.Color(), hs: Lobe[] = [], low: Lobe[] = [], rimHeads: { x: number; z: number; r: number }[] = [];
  const tile = headTile(), NT = Math.ceil(beadR / TILE + 0.5);
  for (let i = -NT; i <= NT; i++) for (let j = -NT; j <= NT; j++) for (const h of tile) {
    const x = h.x + i * TILE, z = h.z + j * TILE, r = Math.hypot(x, z); if (r > beadR) continue;
    const t = tearSdf(x, z); if (t < 0.02) continue;
    if (t < 0.42) { rimHeads.push({ x, z, r: h.r }); low.push({ x, z, y: H(x, z) - THICK - h.dy, r: h.r, c: headColor((h.k * 7.3) % 1).multiplyScalar(1.1) }); }
    if (covered(x, z)) continue;
    const s = 1 - smoothstep(beadR - 1.6, beadR, r + (h.k - 0.5) * 0.8); if (s < 0.05) continue;
    hs.push({ x, z, y: H(x, z) + h.dy, r: h.r * s, c: headColor(h.k, macroJS).clone() });
  }
  // Between the heads one looks down on the shoulders of the lipids beneath, not on a painted plane.
  for (let i = -1; i <= 2; i++) for (let j = -1; j <= 1; j++) for (const h of tile) {
    const x = h.x * 0.98 + i * TILE + 0.074, z = h.z + j * TILE + 0.05, r = Math.hypot(x, z); if (r > 7 || tearSdf(x, z) < 0.3 || covered(x, z)) continue;
    hs.push({ x, z, y: H(x, z) - 0.115 + h.dy * 0.5, r: h.r * 1.08, c: headColor((h.k * 3.7) % 0.9, macroJS).clone().multiplyScalar(0.55) });
  }
  const headMesh = beads(hs, { msaa, rough: 0.34, sss: 0.35, lumps: atoms }); macroTint(headMesh.material as THREE.Material); scene.add(headMesh);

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
  const lumenMat = lobeMaterial(maps, { vertexColors: false, color: 0xb9b27a, emissive: 0x2a3a12, emissiveIntensity: 0.5 }, 0.9, 0.2);
  const lumen = new THREE.Mesh(clippedSheet(24, 60, floorH, () => 1, 1 / TILE, { ox: -1, oz: -3 }).geo, lumenMat); lumen.receiveShadow = true; scene.add(lumen); pickables.push(lumen);

  /* ---- proteins ---- */
  const cell = q(0.165, 0.1, 0.088), kinds = Object.keys(FOOT) as ProteinKind[], nearR = 12.5, midR = q(12.5, 18, 21), solid = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.46 }), plain = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5 });
  molecularSkin(solid, atoms, { scale: 1.5, bump: 0.95, cavity: 0.85, sss: 0.4 }); molecularSkin(plain, atoms, { scale: 1.5, bump: 0.8, cavity: 0.85, sss: 0.4 });
  const nearTear = (p: Placed) => tearSdf(p.x, p.z) < FOOT[p.kind] + 0.9;
  const tint = new THREE.Color();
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
  }
  // Beyond that, a handful of big lobes each is enough. Level 6 draws the same beads on the disc past our border.
  scene.add(beads(farBeads(plan.filter((p) => Math.hypot(p.x, p.z) >= midR && Math.hypot(p.x, p.z) < 34), (p) => placeMat(p)), { msaa, rough: 0.5, bias: 0.1, shade: 0.8 }));
  // The portal trimer itself is level 8: only its spot in the plan is kept free here.
  const topY = H(...ANCHOR7) + 0.27;

  /* ---- ions, waters and small drifters ---- */
  const clock = { value: 0 }, mr = mulberry32(7), motes: Lobe[] = [], pal = [0xbfe9ff, 0xffd79a, 0xb7a3ff, 0xe9fbff].map((c) => new THREE.Color(c));
  for (let i = 0; i < q(110, 300, 460); i++) { const a = mr() * 6.28, r = Math.sqrt(mr()) * 20, x = Math.cos(a) * r, z = Math.sin(a) * r; motes.push({ x, z, y: H(x, z) + 0.5 + mr() ** 1.5 * 5, r: 0.014 + mr() ** 3 * 0.035, c: pal[Math.floor(mr() * 4)] }); }
  scene.add(beads(motes, { msaa, rough: 0.2, sss: 1.4, drift: clock, bias: 0, shade: 0.2 }));

  return {
    scene, sun, pickables, anchor: new THREE.Vector3(ANCHOR7[0], topY, ANCHOR7[1]), pitch: 46,
    heightAt: (x, z) => { const a = Math.hypot(x - ANCHOR7[0], z - ANCHOR7[1]); return H(x, z) + 0.09 + 0.18 * (1 - smoothstep(0.45, 0.95, a)); },
    look: { exposure: 1, saturation: 1.06, contrast: 1.1 },
    // Level 6's disc reaches out to 51 of our units, flat and wearing the same skin and proteins from here on.
    rim: { inner: 25, outer: 31 },
    update(f) { clock.value = f.time; },
  };
};
export default build;
