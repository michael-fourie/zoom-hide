/** Level 0: the forest from the air. 1 unit = 20 m, so a tree crown is about body-sized. */
import * as THREE from 'three';
import type { LevelFactory } from '../engine/types';
import { bakeTexture, extend, fbm3, lerp, makeSun, mulberry32, noise3, smoothstep } from '../engine/kit';
import {
  atmos, forestEnv, GLADE, groundMaps0, hardMaterial, instanced, leafy, logFrame, makeAtmos, mixc, rockGeometry, rockMaps, barkMaps, streamDist, streamZ, sunGap, SUN, SUN_COLOR, warpedGround, type Inst,
} from './lib/forest-common';
import { broadleaf, conifer, coniferProxy, CONIFERS, crownProxy, CROWNS, Geo, leafAtlas, leafMat, snag, tube } from './lib/forest-trees';

const AX = 2.2, AZ = 1.0, WATER = -0.62;
const riverX = (z: number) => -3.1 + 2.5 * Math.sin(z * 0.3 + 0.4) + 1.0 * Math.sin(z * 0.71 + 0.9);
const riverD = (x: number, z: number) => { const s = 0.75 * Math.cos(z * 0.3 + 0.4) + 0.71 * Math.cos(z * 0.71 + 0.9); return Math.abs(x - riverX(z)) / Math.sqrt(1 + s * s); };
const riverW = (z: number) => 0.72 + 0.3 * (noise3(z * 0.35, 7.7) - 0.4) * 2;
/** Rock outcrops: x, z, radius, height. */
const TORS: [number, number, number, number][] = [[6.4, -4.6, 2.1, 1.7], [-7.6, 4.2, 1.5, 1.1]];
const hills = (x: number, z: number) => {
  const r = Math.hypot(x, z); let h = (fbm3(x * 0.085 + 3, z * 0.085 + 9, 1, 3) - 0.42) * 5.2 + (noise3(x * 0.45, z * 0.45, 4) - 0.5) * 0.35;
  h += smoothstep(16, 70, r) * (fbm3(x * 0.03 + 8, z * 0.03, 2, 3) * 22 - 5);
  for (const [tx, tz, tr, th] of TORS) h += th * 0.55 * Math.exp(-((x - tx) ** 2 + (z - tz) ** 2) / (tr * tr)); return h;
};
const ground = (x: number, z: number) => {
  let h = Math.max(hills(x, z), -0.25); const d = riverD(x, z), w = riverW(z);
  h = lerp(WATER + 0.16 + 0.1 * smoothstep(w, w + 0.8, d), h, smoothstep(w + 0.1, w + 3.6, d)); if (d < w) h = lerp(WATER - 0.32, h, smoothstep(w * 0.35, w, d));
  const a = Math.hypot(x - AX, z - AZ); return lerp(0.1, h, smoothstep(0.75, 2.4, a));
};
const glade = (x: number, z: number): [number, number] => [(x - AX) * 20, (z - AZ) * 20];
const forestMask = (x: number, z: number) => { const [gx, gz] = glade(x, z); return smoothstep(0.62, 1.25, Math.hypot(x - AX, z - AZ)) * (1 - sunGap(gx, gz) * 0.6) * smoothstep(riverW(z) + 0.15, riverW(z) + 0.9, riverD(x, z)); };

const build: LevelFactory = (ctx) => {
  const { renderer, q, quality } = ctx; const scene = new THREE.Scene();
  scene.environment = forestEnv(renderer, new THREE.Color(0.09, 0.11, 0.06), 0.48);
  scene.fog = new THREE.FogExp2(new THREE.Color(0.55, 0.56, 0.5), 0.006);
  const A = makeAtmos(scene, { haze: 0.03, near: 0.36, mist: [0.35, -0.65, 0.6, 0.16] });
  const sun = makeSun(SUN, SUN_COLOR, 3.7, q(1024, 2048, 2048), 14); sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.02; scene.add(sun);
  const rng = mulberry32(77001), fill = mulberry32(77002);
  const pickables: THREE.Object3D[] = [];

  const ripple = bakeTexture(renderer, { size: 256, frag: `float H(vec2 u){ return zhFbmT(u,6.)+.5*zhNoiseT(u*22.,22.); } vec4 bake(vec2 uv){ float e=1./256.; vec2 g=vec2(H(uv+vec2(e,0.))-H(uv-vec2(e,0.)),H(uv+vec2(0.,e))-H(uv-vec2(0.,e)))*9.; vec3 n=normalize(vec3(-g,1.)); return vec4(n*.5+.5,1.); }` });

  /* ground */
  const gm = groundMaps0(renderer, 512);
  const c1 = [0.11, 0.078, 0.042], cGrass = [0.34, 0.37, 0.075], cMoss = [0.075, 0.11, 0.032], cGravel = [0.35, 0.31, 0.25], cGold = [0.62, 0.47, 0.13];
  const tg = warpedGround(110, q(80, 140, 150), 17, ground, (x, z, y, slope, out) => {
    const d = riverD(x, z), w = riverW(z); let c = mixc(c1, cMoss, smoothstep(0.35, 0.65, noise3(x * 0.9, z * 0.9, 2)));
    const [gx, gz] = glade(x, z); const gr = Math.hypot(gx, gz) / 20; const g = Math.max(1 - smoothstep(0.75, 1.35, gr), sunGap(gx, gz) * 0.9);
    c = mixc(c, mixc(cGrass, cGold, smoothstep(0.35, 0.7, noise3(x * 3, z * 3, 5))), g);
    c = mixc(c, cGravel, (1 - smoothstep(w + 0.05, w + 0.6, d + (noise3(x * 2, z * 2, 1) - 0.5) * 0.5)) * 0.95); c = mixc(c, cGravel, 1 - smoothstep(0.7, 0.88, slope));
    if (y < WATER) c = mixc(c, [0.2, 0.2, 0.15], 0.6);
    const far = smoothstep(26, 44, Math.hypot(x, z)); c = mixc(c, mixc([0.06, 0.09, 0.03], [0.2, 0.15, 0.04], smoothstep(0.45, 0.7, noise3(x * 0.25, z * 0.25, 8))), far); out.setRGB(c[0] * 1.5, c[1] * 1.5, c[2] * 1.5);
  }, 0.8);
  const gmat = atmos(groundMaterial(gm), A); const gmesh = new THREE.Mesh(tg, gmat); gmesh.receiveShadow = true; scene.add(gmesh);
  const gp = new THREE.PlaneGeometry(25, 25, 62, 62); gp.rotateX(-Math.PI / 2); { const p = gp.attributes.position as THREE.BufferAttribute; for (let i = 0; i < p.count; i++) p.setY(i, Math.max(WATER, ground(p.getX(i), p.getZ(i)))); gp.computeVertexNormals(); }
  const gproxy = new THREE.Mesh(gp); gproxy.visible = false; scene.add(gproxy); pickables.push(gproxy);

  /* trees: every position and species comes from noise and `rng`, detail comes from quality */
  const at = leafAtlas(renderer, q(1024, 1536, 1536));
  const leaves = leafy(leafMat(at, quality), A, { trans: 1.5, sway: 'crown', atlas: at.size });
  const near: Inst[][] = [[], [], [], [], []], mid: Inst[][] = [[], [], [], [], []], far: Inst[][] = [[], [], [], [], []], snags: Inst[] = [];
  const pal = {
    leaf: [[0.155, 0.235, 0.036], [0.21, 0.26, 0.042], [0.115, 0.205, 0.046], [0.27, 0.27, 0.046]], autumn: [[0.62, 0.27, 0.030], [0.70, 0.40, 0.045], [0.50, 0.105, 0.028], [0.62, 0.20, 0.03]], birch: [[0.60, 0.46, 0.06], [0.34, 0.33, 0.05]], fir: [[0.088, 0.150, 0.050], [0.066, 0.125, 0.066], [0.115, 0.165, 0.045]],
  };
  const place = (x: number, z: number, big: number, ring: 0 | 1 | 2) => {
    const r1 = rng(), r2 = rng(), r3 = rng(), r4 = rng(), r5 = rng(); const d = riverD(x, z) - riverW(z); const [gx, gz] = glade(x, z), ga = Math.hypot(gx, gz);
    const rim = 12.5 + 3 * (noise3(x * 2.2, z * 2.2, 6) - 0.5); if (d < 0.34 + r1 * 0.2 || ga < rim + 9) return; const gap = sunGap(gx, gz); if (r2 < gap * 0.93) return;
    if (Math.abs(streamDist(gx, gz)) < 2.6 && ga < 60 && gx < 30) return; for (const [tx, tz, tr] of TORS) if (Math.hypot(x - tx, z - tz) < tr * 0.86) return;
    const meadow = noise3(x * 0.33 + 9, z * 0.33, 3); if (meadow > 0.78 && ring < 2) { if (r2 < 0.7) return; }
    const y = ground(x, z); const con = noise3(x * 0.27 + 2, z * 0.27 + 5, 5) + (y > 0.6 ? 0.12 : 0) + (r3 - 0.5) * 0.34, aut = noise3(x * 0.34 + 40, z * 0.34, 7) + (r4 - 0.5) * 0.3; const v = 0.8 + 0.42 * r5; let k: number, c: number[];
    let s = (0.98 + 0.5 * r1) * big; if (ga < 26) s *= 0.86;
    if (con > 0.58) { if (ga < 27) return; k = r4 < 0.55 ? 3 : 4; c = pal.fir[Math.floor(r5 * 2.99)]; s *= ring === 2 ? 1.5 : 1.28; } else if (aut > 0.60) { k = r3 < 0.35 ? 2 : r3 < 0.7 ? 0 : 1; c = k === 2 ? pal.birch[0] : pal.autumn[Math.floor(r5 * 3.99)]; } else { k = r3 < 0.42 ? 0 : r3 < 0.82 ? 1 : 2; c = k === 2 ? pal.birch[1] : pal.leaf[Math.floor(r5 * 3.99)]; }
    if (ring === 0 && r2 > 0.972) { snags.push({ x, y: y - 0.02, z, s: s * 1.12, ry: r4 * 6.28 }); return; }
    const col = new THREE.Color(c[0] * v, c[1] * v, c[2] * v); const t: Inst = { x, y: y - 0.03, z, s, sy: s * (0.88 + 0.26 * r3), ry: r4 * 6.283, rx: (r3 - 0.5) * 0.1, rz: (r5 - 0.5) * 0.1, c: col }; (ring === 0 ? near : ring === 1 ? mid : far)[k].push(t);
  };
  const S1 = 0.78; for (let j = -27; j <= 27; j++) for (let i = -27; i <= 27; i++) { const x = (i + (j & 1) * 0.5) * S1 + (rng() - 0.5) * 0.56, z = j * S1 * 0.87 + (rng() - 0.5) * 0.56; const r = Math.hypot(x, z); if (r < 15) place(x, z, 1, r < 11 ? 0 : 1); else { rng(); rng(); rng(); rng(); rng(); } }
  const S2 = 1.35; for (let j = -45; j <= 45; j++) for (let i = -40; i <= 40; i++) { const x = (i + (j & 1) * 0.5) * S2 + (rng() - 0.5) * 1.0, z = j * S2 * 0.87 + (rng() - 0.5) * 1.0; const r = Math.hypot(x, z); if (r >= 14.9 && r < 52) place(x, z, 1.42, 2); }
  // saplings and shrubs fringing the glade, the sun gap and the banks
  for (let i = 0; i < 900; i++) { const x = rng() * 22 - 11, z = rng() * 22 - 11, a = rng(), b = rng(), c = rng(); const [gx, gz] = glade(x, z), ga = Math.hypot(gx, gz); const d = riverD(x, z) - riverW(z); const edge = (d > 0.12 && d < 0.55) || (ga > 11.5 && ga < 30 && sunGap(gx, gz) > 0.1) || (ga > 14 && ga < 23) || noise3(x * 0.33 + 9, z * 0.33, 3) > 0.74; if (!edge || Math.abs(streamDist(gx, gz)) < 1.4 || ga < 11) continue; const s = 0.22 + a * 0.24; const col = (b > 0.8 ? pal.autumn[1] : pal.leaf[Math.floor(b * 4.9)]).map((q) => q * (0.9 + c * 0.4)); mid[c < 0.5 ? 0 : 1].push({ x, y: ground(x, z) - s * 0.42, z, s: s * 1.2, ry: c * 6.28, c: new THREE.Color(...(col as [number, number, number])) }); }
  // smooth hulls cast the shadows, so sunlit leaf cards are not peppered by each other
  const hull = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }); const caster = (g: THREE.BufferGeometry, l: Inst[]) => { g.scale(0.88, 0.96, 0.88); return instanced(g, hull, l, true, false); };
  CROWNS.forEach((sp, k) => {
    const proxy = instanced(crownProxy(sp, 1), new THREE.MeshBasicMaterial(), near[k], false, false); proxy.visible = false; scene.add(proxy); pickables.push(proxy);
    scene.add(instanced(broadleaf(sp, { core: q(1, 2, 2), cards: q(38, 90, 98), size: q(0.32, 0.25, 0.235) }), leaves, near[k], false)); scene.add(caster(crownProxy(sp, 1), near[k]));
    scene.add(instanced(broadleaf(sp, { core: 0, cards: q(14, 26, 30), size: 0.36 }), leaves, mid[k], true)); scene.add(instanced(broadleaf(sp, { core: 0, cards: q(5, 12, 13), size: 0.62 }), leaves, far[k], false, false));
  });
  CONIFERS.forEach((sp, i) => {
    const k = i + 3; const proxy = instanced(coniferProxy(sp), new THREE.MeshBasicMaterial(), near[k], false, false); proxy.visible = false; scene.add(proxy); pickables.push(proxy);
    scene.add(instanced(conifer(sp, q(9, 15, 16), q(6, 7, 7), q(1, 2, 2)), leaves, near[k], false)); scene.add(caster(coniferProxy(sp), near[k])); scene.add(instanced(conifer(sp, q(6, 9, 9), q(4, 5, 5), 1), leaves, mid[k], true)); scene.add(instanced(conifer(sp, 4, 4, 1), leaves, far[k], false, false));
  });
  const rm = rockMaps(renderer, q(512, 1024, 1024)), bm = barkMaps(renderer, q(512, 768, 768));
  const dead = hardMaterial(bm, A, { key: 'dead', scale: 2.5, tri: true, moss: 0, tint: [2.3, 2.4, 2.5] });
  { const im = instanced(snag(3), dead, snags); scene.add(im); pickables.push(im); }

  /* rock: tors, cliffs, river boulders */
  const rockM = hardMaterial(rm, A, { key: 'rock0', scale: 0.95, mossF: 70, tri: true, moss: 0.75, mossColor: [0.13, 0.17, 0.035], mossLo: 0.62, wetY: WATER + 0.03, tint: [0.86, 0.80, 0.72] });
  const big = [1, 2, 3].map((i) => rockGeometry(i, q(5, 7, 7), 0.9, 15, 0.03)); const bl: Inst[][] = [[], [], []];
  for (const [tx, tz, tr, th] of TORS) for (let i = 0; i < 17; i++) { const a = i * 2.4 + rng() * 0.5, d = Math.sqrt(i / 17) * tr * 0.82; const x = tx + Math.cos(a) * d, z = tz + Math.sin(a) * d; const s = (0.36 + rng() * 0.32) * (1.1 - 0.35 * d / tr) * Math.sqrt(th / 1.2); const y = ground(x, z); bl[i % 3].push({ x, y: y + s * 0.35 * rng() + th * 0.18 * (1 - d / tr), z, s, sy: s * (0.9 + rng() * 0.75), ry: rng() * 6.28, rx: (rng() - 0.5) * 0.4, rz: (rng() - 0.5) * 0.4 }); }
  bl.forEach((l, i) => { const im = instanced(big[i], rockM, l); scene.add(im); const pr = instanced(rockGeometry(i + 1, 3, 0.9, 15, 0.03), hull, l, false, false); pr.visible = false; scene.add(pr); pickables.push(pr); });
  const small = [4, 5].map((i) => rockGeometry(i, i === 4 ? 1 : q(1, 2, 2), 0.72)); const sl: Inst[][] = [[], []];
  for (let i = 0; i < 260; i++) { const z = rng() * 26 - 13; const w = riverW(z); const o = (rng() * 2 - 1); const x = riverX(z) + Math.sign(o) * (Math.pow(Math.abs(o), 0.4) * w * 1.25); const g = Math.pow(rng(), 3); const s = 0.045 + g * 0.27; const cl = noise3(x * 0.8, z * 0.8, 12); if (cl < 0.42 && g < 0.3) { rng(); rng(); continue; } sl[s > 0.12 ? 1 : 0].push({ x, y: ground(x, z) + s * 0.25, z, s, ry: rng() * 6.28, rx: (rng() - 0.5) * 0.5, sy: s * (0.7 + rng() * 0.4) }); }
  for (const [tx, tz, tr] of TORS) for (let i = 0; i < 34; i++) { const a = rng() * 6.28, d = tr * (0.75 + rng() * 0.5); const x = tx + Math.cos(a) * d, z = tz + Math.sin(a) * d, s = 0.06 + rng() * rng() * 0.22; sl[s > 0.12 ? 1 : 0].push({ x, y: ground(x, z) + s * 0.2, z, s, ry: rng() * 6.28 }); }
  sl.forEach((l, i) => { const im = instanced(small[i], rockM, l); scene.add(im); if (i) { const pr = instanced(rockGeometry(5, 1, 0.72), hull, l, false, false); pr.visible = false; scene.add(pr); pickables.push(pr); } });
  // drift logs on the bars
  { const g = new Geo(); tube(g, [0, 1, 2, 3, 4].map((i) => new THREE.Vector3((i / 4 - 0.5) * 1, 0.02 * Math.sin(i), 0.03 * Math.sin(i * 1.7))), (i) => 0.045 - i * 0.007, 7, 1, 2, 1, true); const l: Inst[] = []; for (let i = 0; i < 16; i++) { const z = rng() * 20 - 10; const sd = rng() < 0.5 ? -1 : 1; const x = riverX(z) + sd * (riverW(z) + 0.05 + rng() * 0.2); l.push({ x, y: Math.max(ground(x, z), WATER) + 0.03, z, s: 0.6 + rng() * 0.8, ry: rng() * 6.28, rz: (rng() - 0.5) * 0.15 }); } const im = instanced(g.build(), dead, l); scene.add(im); pickables.push(im); }

  /* the glade in miniature: same layout as level 1, 20x smaller */
  buildMiniGlade();
  function buildMiniGlade() {
    const Y = (x: number, z: number) => ground(x, z); const W = (gx: number, gz: number): [number, number] => [AX + gx / 20, AZ + gz / 20];
    const bark = hardMaterial(bm, A, { key: 'log0', scale: 8, mossF: 500, tri: true, moss: 0.95, mossColor: [0.13, 0.22, 0.03], mossLo: 0.22, tint: [1.5, 1.25, 1.05] });
    const [lx, lz] = W(GLADE.logX, GLADE.logZ); const g = new Geo(); tube(g, Array.from({ length: 13 }, (_, i) => new THREE.Vector3((i / 12 - 0.5) * GLADE.logL / 20, 0.0015 * Math.sin(i * 1.3), 0.002 * Math.sin(i * 0.9))), (i, a) => (GLADE.logR / 20) * (1.04 - 0.02 * i) * (1 + 0.06 * Math.sin(a * 3 + i)), 14, 1, 1, 1, true);
    const log = new THREE.Mesh(g.build(), bark); log.position.set(lx, Y(lx, lz) + GLADE.logY / 20, lz); log.rotation.y = GLADE.logA; log.castShadow = log.receiveShadow = true; scene.add(log);
    const st = hardMaterial(rm, A, { key: 'rockm', scale: 5, mossF: 500, tri: true, moss: 0.85, mossColor: [0.12, 0.19, 0.03], mossLo: 0.5 }); scene.add(instanced(small[1], st, GLADE.boulders.map((b) => { const [x, z] = W(b.x, b.z); return { x, y: Y(x, z) + b.s * 0.012, z, s: b.s / 20, sy: (b.s / 20) * b.sy, ry: b.ry }; })));
    // rim trunks carry small crowns
    // golden grass
    const gg = new Geo(); const gr = mulberry32(5); for (let b = 0; b < 16; b++) { const a = gr() * 6.28, d = Math.sqrt(gr()) * 0.028, h = 0.010 + gr() * 0.012, w = 0.0011, l = gr() * 0.009, o = new THREE.Vector3(Math.cos(a) * d, 0, Math.sin(a) * d), sx = Math.cos(a * 3), sz = Math.sin(a * 3), n = new THREE.Vector3(sz * 0.4, 1, -sx * 0.4).normalize(); const i0 = gg.vert(o.clone().add(new THREE.Vector3(sx * w, 0, sz * w)), n, 0, 0, 0.45), i1 = gg.vert(o.clone().add(new THREE.Vector3(-sx * w, 0, -sz * w)), n, 0, 0, 0.45), i2 = gg.vert(o.clone().add(new THREE.Vector3(-sz * l, h, sx * l)), n, 0, 0, 1.15); gg.i.push(i0, i1, i2); }
    const gmt = leafy(new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.7 }), A, { trans: 1.1, sway: 'none' }); const gl: Inst[] = [];
    for (let i = 0; i < q(500, 1500, 1700); i++) { const a = fill() * 6.283, d = Math.sqrt(fill()) * 19; const gx = Math.cos(a) * d, gz = Math.sin(a) * d; if (Math.abs(streamDist(gx, gz)) < 1.1) continue; const [la, lc] = logFrame(gx, gz); if (Math.abs(la) < 3.8 && Math.abs(lc) < 0.6) continue; const [x, z] = W(gx, gz); const t = fill() * 0.5 + 0.5 * noise3(gx * 0.35, gz * 0.35, 9); const k = 0.8 + fill() * 0.4; const c = mixc([0.16, 0.25, 0.035], [0.52, 0.42, 0.10], smoothstep(0.35, 0.75, t)); gl.push({ x, y: Y(x, z) - 0.001, z, s: 0.8 + fill() * 0.7, ry: a * 7, c: new THREE.Color(c[0] * k, c[1] * k, c[2] * k) }); }
    scene.add(instanced(gg.build(), gmt, gl, false));
    const fl: Inst[] = [], fc = [[0.9, 0.88, 0.8], [0.95, 0.7, 0.1], [0.5, 0.25, 0.75]]; for (let i = 0; i < 260; i++) { const a = rng() * 6.28, d = 2 + rng() * 8; const gx = Math.cos(a) * d, gz = Math.sin(a) * d; const [x, z] = W(gx, gz); fl.push({ x, y: Y(x, z) + 0.016, z, s: 0.0025 + rng() * 0.002, c: new THREE.Color(...(fc[Math.floor(rng() * 3)] as [number, number, number])) }); }
    scene.add(instanced(new THREE.OctahedronGeometry(1, 0), atmos(new THREE.MeshStandardMaterial({ roughness: 0.6 }), A), fl, false));
    // brook running to the river
    const rb = new Geo(); let pr: number[] | null = null; for (let i = 0; i <= 90; i++) { const gx = 30 - i * 1.45; const gz = streamZ(gx); const [x, z] = W(gx, gz); if (riverD(x, z) < riverW(z) - 0.1) break; const wd = 0.062 * (0.8 + 0.5 * noise3(gx * 0.4, 3)); const [, z2] = W(gx - 0.2, streamZ(gx - 0.2)); const dz = (z2 - z) / 0.01; const nl = Math.hypot(1, dz); const ox = (dz / nl) * wd, oz = (1 / nl) * wd; const y = Math.max(Y(x, z), Y(x + ox, z + oz), Y(x - ox, z - oz)) + 0.004; const n = new THREE.Vector3(0, 1, 0); const e = [-1, 1].map((k) => rb.vert(new THREE.Vector3(x + ox * k, y, z + oz * k), n, i * 0.12, k, 1)); if (pr) rb.quadIdx(pr[0], e[0], e[1], pr[1]); pr = e; }
    const bk = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.035, 0.042, 0.034), roughness: 0.3, envMapIntensity: 0.45, transparent: true, side: THREE.DoubleSide, normalMap: ripple, normalScale: new THREE.Vector2(0.3, 0.3) }); const br = new THREE.Mesh(rb.build(), atmos(bk, A)); extend(bk, 'zhBk', (s) => { s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vB;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvB=uv;'); s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vB;').replace('#include <map_fragment>', 'float bn=zhNoise(vWP.xz*26.),bf=zhNoise(vWP.xz*160.); float bv=abs(vB.y)+(bn-.5)*.45; diffuseColor.a=(1.-smoothstep(.6,.98,bv))*.95; diffuseColor.rgb=mix(diffuseColor.rgb*(.6+bn),vec3(.20,.18,.145)*(.6+.8*bf),smoothstep(.30,.52,bv));'); }); br.receiveShadow = true; scene.add(br);
  }

  /* water: reflections marched through a captured height + colour map of the finished scene */
  const cap = new THREE.WebGLRenderTarget(q(512, 1024, 1024), q(512, 1024, 1024), { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter }); cap.depthTexture = new THREE.DepthTexture(cap.width, cap.height, THREE.UnsignedIntType); const E = 16;
  { const cam = new THREE.OrthographicCamera(-E, E, E, -E, 0, 24); cam.position.set(0, 16, 0); cam.up.set(0, 0, -1); cam.lookAt(0, 0, 0); cam.updateMatrixWorld(true); const hk = A.u.uHazeK.value, nr = A.u.uNear.value, mz = A.u.uMist.value.z; A.u.uHazeK.value = 0; A.u.uNear.value = 0; A.u.uMist.value.z = 0; scene.updateMatrixWorld(true); const prev = renderer.getRenderTarget(); renderer.setRenderTarget(cap); renderer.clear(); renderer.render(scene, cam); renderer.setRenderTarget(prev); A.u.uHazeK.value = hk; A.u.uNear.value = nr; A.u.uMist.value.z = mz; }
  const wg = new THREE.PlaneGeometry(2, 90, 14, 200); { const p = wg.attributes.position as THREE.BufferAttribute; wg.rotateX(-Math.PI / 2); for (let i = 0; i < p.count; i++) { const z = p.getZ(i); p.setXYZ(i, riverX(z) + p.getX(i) * (riverW(z) + 0.75) * 1.25, WATER, z); } }
  const wm = new THREE.MeshStandardMaterial({ color: 0x000000, roughness: 0.12, envMapIntensity: 0 }); atmos(wm, A);
  extend(wm, 'zhRiver3', (s) => {
    Object.assign(s.uniforms, { tC: { value: cap.texture }, tH: { value: cap.depthTexture }, tN: { value: ripple } });
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nuniform sampler2D tC,tH,tN;
      vec2 cu(vec2 p){ return vec2(p.x,-p.y)/${(2 * E).toFixed(1)}+.5; } float hf(vec2 p){ return 16.-24.*texture2D(tH,cu(p)).r; }`)
      .replace('#include <normal_fragment_maps>', `vec2 fl=vWP.xz*vec2(1.,.62); vec3 rn=texture2D(tN,fl*.55+vec2(0.,-uT*.018)).xyz+texture2D(tN,fl*1.7+vec2(.02*uT,-uT*.035)).xyz-1.; normal=normalize((viewMatrix*vec4(normalize(vec3(rn.x*.16,1.,rn.y*.16)),0.)).xyz);`)
      .replace('#include <opaque_fragment>', `{ vec3 V=normalize(cameraPosition-vWP); vec3 N=normalize(vec3(rn.x*.10,1.,rn.y*.10)); vec3 R=reflect(-V,N); R.y=abs(R.y)+.02;
        vec3 sky=mix(zhHaze(R)*1.05,vec3(.26,.40,.62),smoothstep(.1,.8,R.y)); vec3 rc=sky; float st=.06; vec3 p=vWP; bool in1=max(abs(vWP.x),abs(vWP.z))<15.;
        if(in1) for(int i=0;i<18;i++){ p+=R*st; st*=1.17; if(p.y>2.6) break; if(p.y<hf(p.xz)){ rc=texture2D(tC,cu(p.xz)).rgb*.72; break; } }
        float dep=in1?max(0.,${(-WATER).toFixed(3)}*-1.-hf(vWP.xz+rn.xy*.02)):.3; vec3 bed=in1?texture2D(tC,cu(vWP.xz+rn.xy*.03)).rgb:vec3(.05); vec3 body=mix(vec3(.022,.045,.045),bed*vec3(.62,.72,.6),exp(-dep*11.));
        float F=.03+.97*pow(1.-max(dot(V,N),0.),5.); F=min(1.,F*1.6+.10); float edge=smoothstep(.035,.0,dep)*step(.0001,dep); float fn=zhNoise(vWP.xz*28.+vec2(0.,-uT*.6)); 
        outgoingLight=mix(body,rc,F)+reflectedLight.directSpecular*.4+vec3(.75,.72,.62)*edge*smoothstep(.45,.8,fn)*.35; }
        #include <opaque_fragment>`);
  });
  const water = new THREE.Mesh(wg, wm); water.receiveShadow = true; scene.add(water);

  /* mist ribbons drifting along the river */
  const mm = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { ...A.u }, vertexShader: 'varying vec2 vUv; varying vec3 w; void main(){ vUv=uv; vec4 q=modelMatrix*instanceMatrix*vec4(position,1.); w=q.xyz; gl_Position=projectionMatrix*viewMatrix*q; }',
    fragmentShader: `varying vec2 vUv; varying vec3 w; uniform float uT,uD; uniform vec3 uHazeC,uHazeW;\n float h(vec2 p){ return fract(sin(dot(p,vec2(12.98,78.23)))*43758.5); } float n(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y); }
      void main(){ vec2 p=w.xz*.7+vec2(uT*.03,uT*.012); float d=n(p)*.55+n(p*2.3)*.3+n(p*5.1)*.15; float e=1.-length(vUv*2.-1.); float a=smoothstep(0.,.55,e)*smoothstep(.35,.8,d)*.36*smoothstep(4.,18.,uD); gl_FragColor=vec4(mix(uHazeC,uHazeW,.45)*1.05,a); }` });
  const ml: Inst[] = []; for (let i = 0; i < 13; i++) { const z = -19 + i * 3.1; ml.push({ x: riverX(z) + (rng() - 0.5) * 1.6, y: -0.05 + rng() * 0.5, z, s: 2.6 + rng() * 1.6, sz: 1.8 + rng() * 1.1, sy: 1, ry: rng() }); }
  const mg = new THREE.PlaneGeometry(2, 2); mg.rotateX(-Math.PI / 2); const mist = instanced(mg, mm, ml, false, false); mist.renderOrder = 5; scene.add(mist);

  return {
    scene, anchor: new THREE.Vector3(AX, 0.1, AZ), heightAt: (x, z) => Math.max(WATER, ground(x, z)) + 0.9 * forestMask(x, z), pickables, sun, pitch: 50,
    look: { exposure: 1, bloom: 0.3, bloomThreshold: 1.1, ao: 0.7, dof: 0.12, saturation: 0.97, contrast: 1.12, vignette: 0.28 }, update: (f) => A.update(f),
  };
  function groundMaterial(maps: typeof gm) { const m = new THREE.MeshStandardMaterial({ map: maps.map, normalMap: maps.normalMap, roughness: 0.95, vertexColors: true }); extend(m, 'zhGr0', (s) => { s.fragmentShader = s.fragmentShader.replace('#include <map_fragment>', 'vec4 zhT=texture2D(map,vMapUv); vec4 zhU=texture2D(map,vMapUv*.31+.4); diffuseColor.rgb*=zhT.rgb*zhT.rgb*2.2*(.5+1.3*zhU.g*zhU.g);'); }); return m; }
};
export default build;
