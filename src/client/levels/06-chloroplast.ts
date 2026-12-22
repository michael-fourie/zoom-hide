import * as THREE from 'three';
import type { LevelFactory } from '../engine/types';
import { extend, fbm3, lerp, makeEnv, makeSun, mulberry32, noise3, smoothstep } from '../engine/kit';
import { NOISE } from '../engine/glsl';
import { atomTile, bakeLobes, beads, lobeMaterial, mergeGeo, molecularSkin, molecularSurface, relaxedPoints, tube, type Lobe } from './lib/organelle-mol';
import { membranePlan, template, type ProteinKind } from './lib/organelle-proteins';
import { ANCHOR6, buildDiscs, buildRibbons, DISC_T, discsOf, floorHeight, granaPlan, MAP_HALF, ribbonPlan, type Disc } from './lib/organelle-grana';

const FOG = 0x0d3324;

const build: LevelFactory = (ctx) => {
  const { renderer, q } = ctx, scene = new THREE.Scene(), msaa = ctx.quality > 0, F = floorHeight;
  scene.background = new THREE.Color(FOG); scene.fog = new THREE.FogExp2(FOG, 0.0155);
  scene.environment = makeEnv(renderer, { top: 0xf2ffd8, horizon: 0x86b878, bottom: 0x2c4a30, intensity: 0.24, lights: [
    { dir: [0.6, 1, -0.5], color: 0xfff2cc, size: 0.32, intensity: 1.8 }, { dir: [-0.8, 0.4, 0.7], color: 0x9fe0d0, size: 0.45, intensity: 0.7 }] });
  const sun = makeSun([0.72, 1.0, -0.62], 0xffefc4, 5.6, q(1024, 2048, 2048), 13); scene.add(sun);
  const fill = new THREE.DirectionalLight(0x7fd6c4, 0.45); fill.position.set(-6, 4, 8); scene.add(fill);
  const pickables: THREE.Object3D[] = [], atoms = atomTile(renderer, q(256, 512, 512)), fine = mulberry32(606);
  const add = (g: THREE.BufferGeometry, m: THREE.Material, cast = true, pick = false) => { const o = new THREE.Mesh(g, m); o.castShadow = cast; o.receiveShadow = true; scene.add(o); if (pick) pickables.push(o); return o; };
  const hidden = (g: THREE.BufferGeometry) => { const o = new THREE.Mesh(g, proxyMat); o.visible = false; scene.add(o); pickables.push(o); };
  const proxyMat = new THREE.MeshBasicMaterial();

  /* ---- membrane skins: the next level's real protein plan, seen from above ---- */
  const studs: Lobe[] = [], K = 1 / 20;
  for (const p of membranePlan()) for (const k of (p.kind === 'atp' ? ['atpRotor', 'atp'] : [p.kind]) as ProteinKind[]) {
    const c = Math.cos(p.rot), s = Math.sin(p.rot);
    for (const l of template(k)) if (l.y > -0.02) studs.push({ x: (p.x + (l.x * c + l.z * s) * p.s) * K, z: (p.z + (-l.x * s + l.z * c) * p.s) * K, y: Math.min(l.y, 1.1) * K, r: l.r * 1.22 * K, c: l.c });
  }
  const discMaps = bakeLobes(renderer, { size: q(768, 1536, 1536), half: MAP_HALF, lobes: studs, hMax: 0.09, rough: 0.5, strength: 0.7, relief: 0.9,
    ground: `vec4 ground(vec2 p,out float h){ vec3 v=zhVoronoi(p*92.,0.); float d=1.-smoothstep(0.,.75,v.x); h=d*.0035+.003*zhFbm(p*4.); float a=zhNoise(p*4.6+3.); vec3 c=mix(vec3(.035,.17,.14),vec3(.09,.25,.1),smoothstep(.32,.72,a))*(.5+.75*d)*(.8+.4*v.z); return vec4(c,.5); }` });
  const discMat = lobeMaterial(discMaps, { roughness: 1 }, 1, 0.5, { dir: sun.position, amount: 0.55 });
  // Sparse, differently coloured machinery on the single sheets.
  const lamLobes: Lobe[] = []; { const r = mulberry32(12); const kinds: ProteinKind[] = ['psi', 'atp', 'psi', 'b6f', 'lhc', 'psi', 'fnr', 'b6f']; relaxedPoints(105, 1, 3, 10).forEach(([x, z], i) => { const a = r() * 6.28, c = Math.cos(a), s = Math.sin(a); for (const l of template(kinds[i % 8])) if (l.y > 0) lamLobes.push({ x: x + (l.x * c + l.z * s) * K * 1.25, z: z + (-l.x * s + l.z * c) * K * 1.25, y: Math.min(1.2, l.y) * K * 1.2, r: l.r * K * 1.6, c: l.c }); }); }
  const lamMaps = bakeLobes(renderer, { size: q(512, 768, 768), half: 1, lobes: lamLobes, wrap: true, hMax: 0.1, rough: 0.46, strength: 0.7, relief: 0.8,
    ground: 'vec4 ground(vec2 p,out float h){ vec2 u=p*.5+.5; float d=1.-smoothstep(0.,.8,zhVoronoi(u*96.,96.).x); h=d*.004+zhFbmT(u,6.)*.02; return vec4(mix(vec3(.24,.34,.07),vec3(.4,.4,.1),zhFbmT(u+.3,4.))*(.55+.6*d),.42); }' });
  const lamMat = lobeMaterial(lamMaps, { roughness: 1, side: THREE.DoubleSide }, 0.9, 0.6, { dir: sun.position, amount: 0.7 });

  /* ---- grana ---- */
  const plan = granaPlan(), discs = plan.map(discsOf); discs[0][discs[0].length - 1].shade = -1;
  const isNear = (i: number) => Math.hypot(plan[i].x, plan[i].z) < 10.6, near = discs.filter((_, i) => isNear(i));
  add(buildDiscs(near.flat().filter((d) => !d.top), { seg: q(18, 28, 32), rim: q(2, 4, 4), top: 0 }), discMat);
  add(buildDiscs(near.flat().filter((d) => d.top), { seg: q(28, 56, 72), rim: q(4, 6, 7), top: q(3, 6, 7) }), discMat);
  // Loose coins that slid off their piles.
  const loose: Disc[] = [[2.7, 1.9, 0.85, 0.5, 1], [-1.6, -3.9, 0.95, 0.42, 3], [6.3, -1.4, 0.75, 0.6, 4.6], [-5.6, 4.4, 0.8, 0.35, 2.2], [2.2, 5.8, 0.7, 0.7, 5.6], [-3.4, -5.0, 0.7, 0.3, 0.4], [6.3, 6.1, 0.9, 0.45, 2.9]].map(([x, z, r, t, d], i) => ({ c: new THREE.Vector3(x, F(x, z) + 0.12 + r * Math.sin(t) * 0.72, z), q: new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(Math.cos(d), 0, Math.sin(d)), t), r, seed: 5000 + i * 31, top: true, bottom: true, shade: 1.1 }));
  add(buildDiscs(loose, { seg: q(32, 48, 64), rim: q(4, 6, 6), top: 5 }), discMat);
  // Both faces matter on a tilted coin: a closed underside.
  add(buildDiscs(loose.map((d) => ({ ...d, q: d.q.clone().multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI)), shade: 0.8 })), { seg: 32, rim: 3, top: 2 }), discMat);
  for (const s of discs.filter((_, i) => Math.hypot(plan[i].x, plan[i].z) < 12)) hidden(buildDiscs(s, { seg: 20, rim: 2, top: 3 }));
  hidden(buildDiscs(loose, { seg: 24, rim: 2, top: 3 }));
  const mid = discs.filter((_, i) => !isNear(i) && Math.hypot(plan[i].x, plan[i].z) < 21).flat(), far = discs.filter((_, i) => Math.hypot(plan[i].x, plan[i].z) >= 21).flat();
  add(buildDiscs(mid, { seg: q(10, 12, 14), rim: 2, top: 1 }), discMat, false); add(buildDiscs(far, { seg: q(5, 7, 7), rim: 2, top: 1 }), discMat, false);

  /* ---- stroma lamellae ---- */
  const ribs = ribbonPlan(plan, discs), inR = (r: { a: THREE.Vector3 }) => Math.hypot(r.a.x, r.a.z) < 11;
  add(buildRibbons(ribs.filter(inR), q(9, 18, 20), q(4, 6, 6)), lamMat); hidden(buildRibbons(ribs.filter(inR), 10, 4));
  add(buildRibbons(ribs.filter((r) => !inR(r)), 10, 4), lamMat, false);

  /* ---- stroma floor: a crowd of proteins ---- */
  // Packed globular proteins in three sizes, each species its own muted colour.
  const crowd: Lobe[] = [], cr = mulberry32(2024), species = [0x5f7f96, 0x7894a4, 0x8a6a86, 0xa98a5e, 0x4f8272, 0x8b9aa6, 0x6d5f92, 0xb59f86, 0x55707c].map((h) => new THREE.Color(h));
  for (const [n, seed, r0, r1, y] of [[210, 1, 0.12, 0.2, -0.02], [900, 2, 0.062, 0.095, -0.03], [2300, 3, 0.036, 0.05, -0.035]] as const) for (const [x, z] of relaxedPoints(n, 2.6, seed, 9)) {
    if (n === 210 && cr() < 0.35) continue; const R = r0 + (r1 - r0) * cr() ** 1.5, c = species[Math.floor(cr() ** 1.4 * species.length)], k = n === 210 ? 4 + Math.floor(cr() * 3) : 1 + Math.floor(cr() * 2.4), a0 = cr() * 6.28;
    // Every protein is itself a little cluster of domains.
    for (let i = 0; i < k; i++) { const a = a0 + (i / k) * 6.28, d = k > 1 ? R * 0.5 : 0; crowd.push({ x: x + Math.cos(a) * d, z: z + Math.sin(a) * d, y: y + R * (cr() * 0.35 - 0.25), r: k > 1 ? R * 0.68 : R, c: c.clone().multiplyScalar(0.75 + 0.5 * cr()) }); }
  }
  const grit = bakeLobes(renderer, { size: q(512, 1024, 1024), half: 2.6, lobes: crowd, wrap: true, hMax: 0.3, rough: 0.52, strength: 0.85, relief: 1, ground: 'vec4 ground(vec2 p,out float h){ h=-.06; return vec4(.02,.04,.045,.9); }' });
  const floorMat = lobeMaterial(grit, { roughness: 1 }, 1, 0.25);
  const floorGeo = (r0: number, r1: number, rings: number, seg: number) => {
    const pos: number[] = [], uv: number[] = [], col: number[] = [], idx: number[] = [], c = new THREE.Color(), dusk = new THREE.Color(0.85, 0.95, 1.2), plum = new THREE.Color(1.25, 0.72, 1.05), moss = new THREE.Color(0.8, 1.2, 0.7), gold = new THREE.Color(1.5, 1.45, 0.5);
    for (let i = 0; i <= rings; i++) for (let j = 0; j <= seg; j++) { const t = i / rings, R = r0 + (r1 - r0) * (r0 ? t ** 1.3 : t), a = (j / seg) * 6.283185, x = Math.cos(a) * R, z = Math.sin(a) * R; pos.push(x, F(x, z), z); uv.push(x / 5.2 + 0.5, z / 5.2 + 0.5);
      const n1 = noise3(x * 0.21 + 9, 0, z * 0.21), n2 = noise3(x * 0.3, 5, z * 0.3 + 20); c.copy(dusk).lerp(plum, smoothstep(0.45, 0.68, n1)).lerp(moss, smoothstep(0.55, 0.75, n2)).lerp(gold, smoothstep(24, 40, R) * 0.8).multiplyScalar(0.9 + 0.5 * n2);
      let occ = 1; if (R < 20) for (const g of plan) { const d = Math.hypot(g.x - x, g.z - z) - g.r; if (d < 0.9) occ *= 1 - 0.55 * smoothstep(0.9, -0.1, d); } col.push(c.r * occ, c.g * occ, c.b * occ);
      if (i < rings && j < seg) { const k = i * (seg + 1) + j; idx.push(k, k + 1, k + seg + 1, k + 1, k + seg + 2, k + seg + 1); } }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(idx); g.computeVertexNormals(); return g;
  };
  add(floorGeo(0, 13, q(36, 72, 88), q(64, 120, 144)), floorMat, false, true); 
  // Beyond the plate the floor sweeps up into the double envelope, glowing with light from outside.
  const envMat = lobeMaterial(grit, { roughness: 1.3 }, 1, 0.2); extend(envMat, 'env', (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWP;').replace('#include <project_vertex>', '#include <project_vertex>\nvWP=transformed;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vWP;\n${NOISE}`).replace('#include <color_fragment>', `#include <color_fragment>
      float zr=length(vWP.xz),ze=smoothstep(19.,31.,zr+4.*(zhNoise(vWP.xz*.22)-.5)); vec3 zv=zhVoronoi(vWP.xz*1.4+vWP.y,0.); float zd=1.-smoothstep(.0,.7,zv.x);
      vec3 zm=mix(vec3(.05,.15,.08),vec3(.2,.22,.06),smoothstep(.3,.75,zhNoise(vWP*.21)))*(.8+.25*zd)*(.6+.8*zhFbm(vWP.xz*.5+vWP.y)); diffuseColor.rgb=mix(diffuseColor.rgb,zm,ze);`)
      .replace('*2.-1.)*normalScale;', '*2.-1.)*normalScale*(1.-.8*ze);')
      .replace('#include <opaque_fragment>', 'outgoingLight+=vec3(.2,.36,.13)*ze*smoothstep(2.,20.,vWP.y)*(.35+.9*zhFbm(vWP.xz*.35+vWP.y*.5))*1.1;\n#include <opaque_fragment>'); });
  add(floorGeo(12.9, 62, q(20, 30, 36), q(48, 72, 96)), envMat, false);

  /* ---- free proteins on the floor: rubisco crowds and ribosomes ---- */
  const lumpMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5 }); molecularSkin(lumpMat, atoms, { scale: 1.1, bump: 0.8, cavity: 0.8, sss: 0.2 });
  const rib: Lobe[] = [], rr = mulberry32(3), tone = (h: number) => new THREE.Color(h);
  for (let i = 0; i < 34; i++) { const y = 1 - (2 * (i + 0.5)) / 34, s = Math.sqrt(1 - y * y), a = i * 2.4; rib.push({ x: Math.cos(a) * s * 0.55, y: y * 0.42 - 0.12, z: Math.sin(a) * s * 0.5, r: 0.26, c: tone(rr() < 0.3 ? 0x7d5b86 : 0x5e4a78) }); }
  for (let i = 0; i < 18; i++) { const y = 1 - (2 * (i + 0.5)) / 18, s = Math.sqrt(1 - y * y), a = i * 2.4 + 1; rib.push({ x: Math.cos(a) * s * 0.5 + 0.08, y: y * 0.2 + 0.55, z: Math.sin(a) * s * 0.34, r: 0.2, c: tone(rr() < 0.3 ? 0xd9a27a : 0xb87452) }); }
  const lumps: [Lobe[], number, number, number, number, number][] = [[template('rubisco'), 0.17, 0.32, q(50, 140, 170), 0.2, 45], [rib, 0.16, 0.24, q(35, 95, 115), 0.2, 30], [template('fnr'), 0.3, 0.6, q(40, 120, 140), 0.12, 25]];
  const m4 = new THREE.Matrix4(), qa = new THREE.Quaternion(), e3 = new THREE.Euler(), p3 = new THREE.Vector3(), s3 = new THREE.Vector3(), tint = new THREE.Color();
  // The first ones are landmarks (same on every device, solid to the touch); quality adds smaller filler around them.
  lumps.forEach(([T, s0, s1, n, cell, solid], li) => {
    const r = mulberry32(700 + li), geo = molecularSurface(T, { cell: cell * q(1.9, 1.25, 1.15) });
    for (const [count, size, pick] of [[solid, 1, true], [n - solid, 0.6, false]] as const) {
      const im = new THREE.InstancedMesh(geo, lumpMat, count); let i = 0;
      for (let tries = 0; i < count && tries < count * 9; tries++) { const a = r() * 6.283, R = Math.sqrt(r()) * (tries % 4 ? 12 : 21), x = Math.cos(a) * R, z = Math.sin(a) * R, u = r(), e = e3.set(r() * 6, r() * 6, r() * 6), b = r(); if (plan.some((g) => Math.hypot(g.x - x, g.z - z) < g.r * 0.9) || noise3(x * 0.5 + s0 * 90, 2, z * 0.5) < 0.42) continue; const s = lerp(s0, s1, u) * size; m4.compose(p3.set(x, F(x, z) + s * 0.12, z), qa.setFromEuler(e), s3.setScalar(s)); im.setMatrixAt(i, m4); im.setColorAt(i, tint.setScalar(0.75 + b * 0.5)); i++; }
      im.count = i; im.castShadow = im.receiveShadow = true; scene.add(im); if (pick) pickables.push(im);
    }
  });

  /* ---- starch grains: pearly, ringed, the size of boulders ---- */
  const starchMat = new THREE.MeshPhysicalMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.34, clearcoat: 0.5, clearcoatRoughness: 0.35, sheen: 0.4, sheenColor: new THREE.Color(0xcfe4ff), sheenRoughness: 0.5 });
  molecularSkin(starchMat, atoms, { scale: 1.9, bump: 0.1, cavity: 0.16, sss: 0.5, key: 'starch', color: 'float zd=length(vOP-vec3(.35,.25,.1)*1.2)*8.; float zq=sin(zd*4.6+sin(zd*1.3)*2.+sin(vOP.x*5.+vOP.z*4.)*.35)*.5+.5; diffuseColor.rgb*=mix(vec3(.86,.8,.72),vec3(1.03,1.02,1.),smoothstep(.0,.9,zq*.6+.4*zhC));' });
  const grains: [number, number, number, number, number, number, number][] = [[-0.9, -5.0, 1.15, 0.8, 0.75, 0.5, 0.2], [4.6, 1.75, 0.9, 0.68, 0.7, 2.7, -0.15], [-6.5, -0.7, 1.05, 0.72, 0.75, 1.1, 0.25], [2.1, -7.9, 1.5, 0.95, 1.1, 2.7, 0.1], [-1.5, 5.2, 0.8, 0.6, 0.7, 0.2, 0.3], [8.4, 5.9, 1.4, 1.0, 1.05, 1.4, -0.2], [-9.4, 4.6, 1.3, 0.8, 1.0, 0.8, 0.1], [14, -7, 2.4, 1.5, 1.8, 0.4, 0.2], [-13, -9, 2.2, 1.3, 1.7, 2, 0.1], [-5, 14.5, 2.3, 1.4, 1.7, 1, 0.1]];
  const starchGeo = (seg: number) => mergeGeo(grains.map(([x, z, a, b, c, yaw, roll], gi) => { const g = new THREE.SphereGeometry(1, seg, Math.round(seg * 0.6)); g.deleteAttribute('uv'); const p = g.attributes.position as THREE.BufferAttribute, col = new Float32Array(p.count * 3); m4.makeRotationFromEuler(e3.set(roll, yaw, roll * 0.6)).setPosition(x, F(x, z) + b * 0.62, z);
    for (let i = 0; i < p.count; i++) { p3.fromBufferAttribute(p, i); const n = 1 + (fbm3(p3.x * 1.3 + gi * 9, p3.y * 1.3, p3.z * 1.3, 3) - 0.44) * 0.42; p3.set(p3.x * a * n, p3.y * b * n, p3.z * c * n).applyMatrix4(m4); p.setXYZ(i, p3.x, p3.y, p3.z); const ao = 0.4 + 0.6 * smoothstep(-0.05, 0.55, p3.y - F(p3.x, p3.z)); col.set([0.8 * ao, 0.76 * ao, 0.69 * ao], i * 3); }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.computeVertexNormals(); return g; }));
  add(starchGeo(q(20, 32, 38)), starchMat); hidden(starchGeo(26));

  /* ---- plastoglobuli: amber droplets with light pooling opposite the key ---- */
  const amber = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.12, clearcoat: 1, clearcoatRoughness: 0.06 });
  extend(amber, 'amber', (s) => { s.uniforms.uSun = { value: sun.position.clone().normalize() }; s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 zhW;').replace('#include <begin_vertex>', '#include <begin_vertex>\nzhW=position*.5+instanceMatrix[3].xyz;'); s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nuniform vec3 uSun; varying vec3 zhW;\n${NOISE}`).replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb*=.16;').replace('#include <opaque_fragment>', `{ vec3 V=normalize(vViewPosition),L=normalize((viewMatrix*vec4(uSun,0.)).xyz); float nv=saturate(dot(normal,V)); vec3 R=refract(-V,normal,.72); float g=pow(saturate(dot(R,-L)*.5+.5),3.),c=pow(saturate(dot(-normal,L)*.5+.62),2.);
    float zi=zhNoise(zhW*9.)*.5+zhNoise(zhW*21.)*.5; vec3 tint=mix(vec3(.55,.12,.004),vec3(1.1,.5,.05),vColor.g*1.6);
    float back=pow(saturate(dot(R,-L)),7.),low=smoothstep(.8,-.45,dot(normal,L)); outgoingLight=outgoingLight+tint*(.03+2.1*back*nv+1.5*low*low+.12*pow(1.-nv,2.))*(.65+.7*zi)+vec3(1.,.8,.45)*pow(1.-nv,4.)*.18; }\n#include <opaque_fragment>`); });
  const drops: [number, number, number][] = [], dr = mulberry32(88);
  for (const [cx, cz, n, sz] of [[0.6, 1.7, 9, 0.42], [-3.6, -4.1, 8, 0.5], [3.4, -2.4, 10, 0.55], [-5.3, 0.7, 7, 0.38], [6.2, 5.0, 9, 0.5], [-1.0, 4.0, 7, 0.34], [-6.0, 5.5, 8, 0.55], [2.6, -9.0, 6, 0.5], [9.6, -5.6, 7, 0.6], [-9.6, 1.5, 6, 0.5], [13, 6, 9, 0.8], [-12, 11, 9, 0.8]] as const) {
    let placed = 0; for (let t = 0; placed < n && t < 80; t++) { const a = dr() * 6.28, d = dr() ** 0.7 * 1.25, x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d, r = sz * (0.3 + 0.7 * dr() ** 1.6); if (plan.some((g) => Math.hypot(g.x - x, g.z - z) < g.r + r * 0.75) || drops.some((o) => Math.hypot(o[0] - x, o[1] - z) < (o[2] + r) * 0.86)) continue; drops.push([x, z, r]); placed++; } }
  const dropGeo = new THREE.SphereGeometry(1, q(12, 18, 20), q(8, 11, 12)); dropGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(dropGeo.attributes.position.count * 3).fill(1), 3));
  const dm = new THREE.InstancedMesh(dropGeo, amber, drops.length); drops.forEach(([x, z, r], i) => { m4.compose(p3.set(x, F(x, z) + r * 0.72, z), qa.identity(), s3.set(r, r * 0.95, r)); dm.setMatrixAt(i, m4); const v = noise3(i * 3.1, 1, 0); dm.setColorAt(i, tint.setRGB(0.62 + 0.2 * v, 0.2 + 0.2 * v, 0.022)); }); dm.castShadow = dm.receiveShadow = true; scene.add(dm); pickables.push(dm);

  /* ---- nucleoid: looping double-stranded DNA dotted with binding proteins ---- */
  const dna: THREE.BufferGeometry[] = [], dnaLow: THREE.BufferGeometry[] = [], dots: Lobe[] = [], nr = mulberry32(515);
  for (const [cx, cz, rad, turns] of [[-4.0, 3.3, 0.95, 26], [2.9, -1.3, 1.0, 26], [-3.2, -9.0, 1.3, 26], [5.9, -8.2, 1.2, 24], [0.2, -1.4, 0.75, 18]] as const) {
    const pts: THREE.Vector3[] = [], phx = nr() * 9;
    for (let i = 0; i < turns; i++) { const a = i * 2.39996 + (nr() - 0.5) * 1.3, d = rad * (0.3 + 0.9 * nr()), x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d; pts.push(new THREE.Vector3(x, F(x, z) + 0.07 + nr() ** 1.7 * 1.0 * (1.25 - d / rad / 1.3), z)); }
    const cv = new THREE.CatmullRomCurve3(pts, true, 'centripetal'), len = cv.getLength(), w = len * 13;
    const c1 = tone(0xf0b8a0), c2 = tone(0x9a4a5a); cv.arcLengthDivisions = 600;
    dna.push(tube(cv, Math.round(len * q(6, 12, 13)), q(4, 6, 6), (t, a) => 0.028 + 0.024 * Math.abs(Math.cos(a - t * w)) ** 1.5, (t, a, c) => c.copy(c2).lerp(c1, Math.abs(Math.cos(a - t * w)) ** 1.5)));
    dnaLow.push(tube(cv, Math.round(len * 3), 3, () => 0.055));
    for (let i = 0; i < 26; i++) { cv.getPointAt(nr(), p3); dots.push({ x: p3.x, y: p3.y, z: p3.z, r: 0.06 + nr() * 0.05, c: tone(nr() < 0.5 ? 0x6f8fd0 : 0xd8b25a) }); } void phx;
  }
  add(mergeGeo(dna), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.4 })); hidden(mergeGeo(dnaLow));

  /* ---- drifting specks ---- */
  const clock = { value: 0 }, motes: Lobe[] = [];
  for (let i = 0; i < q(120, 320, 480); i++) { const a = fine() * 6.28, R = Math.sqrt(fine()) * 22, x = Math.cos(a) * R, z = Math.sin(a) * R; motes.push({ x, z, y: F(x, z) + 0.8 + fine() * 7, r: 0.014 + fine() ** 3 * 0.03, c: tone([0xe9ffd0, 0xffe0a0, 0xbfe8d8][Math.floor(fine() * 3)]) }); }
  scene.add(beads(motes, { msaa, rough: 0.3, sss: 1.6, drift: clock, bias: 0, shade: 0.2 })); scene.add(beads(dots, { msaa, rough: 0.4, bias: 0.4, lumps: atoms }));

  const crown = discs[0][discs[0].length - 1], topY = crown.c.y + DISC_T / 2;
  const nearG = plan.filter((g) => Math.hypot(g.x, g.z) < 13).map((g) => ({ g, top: g.base + g.n * 0.205 }));
  return {
    scene, sun, pickables, anchor: new THREE.Vector3(ANCHOR6[0], topY, ANCHOR6[1]), pitch: 44,
    heightAt: (x, z) => { let h = F(x, z); for (const { g, top } of nearG) { const d = Math.hypot(x - g.x, z - g.z); if (d < g.r + 0.9) h = Math.max(h, lerp(h, g === plan[0] ? topY : top, 1 - smoothstep(g.r * 0.72, g.r + 0.9, d))); } return h; },
    look: { exposure: 1, bloom: 0.24, bloomThreshold: 1.1, vignette: 0.26, saturation: 1, contrast: 1.08, ao: 1, dof: 0.5 },
    update(f) { clock.value = f.time; },
  };
};
export default build;
