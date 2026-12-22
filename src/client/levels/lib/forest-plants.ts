/** Small plants and fungi for the glade: grass, ferns, flowers, litter, mushrooms, bark trunks. Units are metres. */
import * as THREE from 'three';
import { fbm3, mulberry32, noise3, smoothstep } from '../../engine/kit';
import { memo } from './forest-common';
import { Geo, LeafDraw } from './forest-trees';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
export interface GrassOpts { blades: number; seg: number; h: number; w: number; spread: number; lean: number; seed: number }
/** A tuft of curved, tapering blades. Colour channel: dark at the root, bright at the tip. */
export function grassTuft(o: GrassOpts): THREE.BufferGeometry {
  const g = new Geo(), r = mulberry32(o.seed);
  for (let b = 0; b < o.blades; b++) {
    const a = r() * 6.283, d = Math.sqrt(r()) * o.spread, h = o.h * (0.45 + r() * 0.75), w = o.w * (0.7 + r() * 0.6), la = a + (r() - 0.5) * 2.4, lean = o.lean * h * (0.3 + r() * 1.1), f = r() * 6.283; const x0 = Math.cos(a) * d, z0 = Math.sin(a) * d; const sx = Math.cos(f), sz = Math.sin(f), t0 = 0.85 + r() * 0.3; let pr: number[] = [];
    for (let k = 0; k <= o.seg; k++) {
      const t = k / o.seg, bend = t * t; const x = x0 + Math.cos(la) * lean * bend, z = z0 + Math.sin(la) * lean * bend, y = h * (t - 0.28 * bend * Math.min(1, lean / h)) - 0.01; const ww = w * (1 - t * t * 0.95) * 0.5; const n = V(Math.cos(la) * -0.35 + sz * 0.35, 1, Math.sin(la) * -0.35 - sx * 0.35).normalize(); const c = (0.24 + 0.95 * Math.pow(t, 0.8)) * t0;
      if (k === o.seg) { const q = g.vert(V(x, y, z), n, 0.5, 1, c); g.i.push(pr[0], pr[1], q); } else { const e = [-1, 1].map((s) => g.vert(V(x + sx * ww * s, y, z + sz * ww * s), n, s * 0.5 + 0.5, t, c)); if (k) g.quadIdx(pr[0], pr[1], e[1], e[0]); pr = e; }
    }
  }
  return g.build();
}
export function fernTexture(renderer: THREE.WebGLRenderer, w: number) {
  return memo(renderer, 'fern', () => {
    const d = new LeafDraw(), r = mulberry32(3131); d.stick(0, 0.5, 1.96, 0.5, 0.012, 0.003, 1.1);
    const N = 30; for (let i = 0; i < N; i++) { const t = i / N; for (const sd of [-1, 1]) { const x = 0.12 + t * 1.8; const L = 0.45 * Math.pow(Math.sin(Math.PI * Math.pow(0.12 + 0.88 * t, 0.62)), 0.85) + 0.012; const a = sd * (1.28 - 0.45 * t + (r() - 0.5) * 0.08); const y = 0.5; d.stick(x, y, x + Math.cos(a) * L, y + Math.sin(a) * L, 0.0035, 0.001, 0.9); const M = Math.max(3, Math.round(L * 44)); const tone = 0.78 + r() * 0.24;
      for (let k = 0; k < M; k++) { const u = (k + 0.4) / M; for (const s2 of [-1, 1]) d.leaf(x + Math.cos(a) * L * u, y + Math.sin(a) * L * u, a + s2 * (1.05 - 0.4 * u), 0.034 * (1.12 - u * 0.75) * Math.min(1, L * 5), 0.0125 * (1.1 - u * 0.5), tone * (0.85 + 0.25 * u), (r() - 0.5) * 0.14 + 0.1 * u, 0.5, 0.3); } } }
    return { map: d.render(renderer, [w, w / 2], [2, 1], 0, [0.62, 0.66, 0.5]), normal: d.render(renderer, [w, w / 2], [2, 1], 1, [0.5, 0.5, 1]), size: w };
  });
}
export function fern(seed: number, fronds: number, seg: number): THREE.BufferGeometry {
  const g = new Geo(), r = mulberry32(seed);
  for (let i = 0; i < fronds; i++) {
    const inner = i >= fronds * 0.65; const a = i * 2.399 + (r() - 0.5) * 0.4, L = (inner ? 0.62 : 1) * (0.78 + r() * 0.35), up = inner ? 1.25 : 0.8 + r() * 0.3, W = L * 0.25; const out = V(Math.cos(a), 0, Math.sin(a)), side = V(-Math.sin(a), 0, Math.cos(a)); const roll = (r() - 0.5) * 0.4; let x = 0.03, y = 0; let pr: number[] = [];
    for (let k = 0; k <= seg; k++) {
      const t = k / seg, an = up - t * (inner ? 1.3 : 1.55); if (k) { x += (Math.cos(an) * L) / seg; y += (Math.sin(an) * L) / seg; } const n0 = V(-Math.sin(an) * out.x, Math.cos(an), -Math.sin(an) * out.z); const c = (0.45 + 0.6 * t) * (inner ? 1.12 : 0.95); const p = out.clone().multiplyScalar(x).add(V(0, y, 0));
      const e = [-1, 0, 1].map((s) => { const q = p.clone().addScaledVector(side, s * W).addScaledVector(n0, -Math.abs(s) * W * 0.22 + s * roll * W * 0.4); return g.vert(q, n0.clone().addScaledVector(side, s * 0.35).add(V(0, 0.5, 0)).normalize(), t, 0.5 + s * 0.5, c * (1 - Math.abs(s) * 0.05)); });
      if (k) { g.quadIdx(pr[0], e[0], e[1], pr[1]); g.quadIdx(pr[1], e[1], e[2], pr[2]); } pr = e;
    }
  }
  return g.build();
}
/** Flower head facing +Y, radius 1. */
export function petals(n: number, wide: number, cup: number): THREE.BufferGeometry {
  const g = new Geo(); for (let i = 0; i < n; i++) { const a = (i / n) * 6.283, o = V(Math.cos(a), 0, Math.sin(a)), s = V(-Math.sin(a), 0, Math.cos(a)), lift = (i & 1) * 0.05; const P = (t: number, w: number, y: number) => o.clone().multiplyScalar(t).addScaledVector(s, w).add(V(0, y + lift, 0)); const nn = V(-o.x * cup * 0.6, 1, -o.z * cup * 0.6).normalize(); const q = [g.vert(P(0.12, 0, 0), nn, 0, 0, 0.6), g.vert(P(0.65, -wide, cup * 0.35), nn.clone().addScaledVector(s, -0.3).normalize(), 0, 0, 0.92), g.vert(P(0.65, wide, cup * 0.35), nn.clone().addScaledVector(s, 0.3).normalize(), 0, 0, 0.92), g.vert(P(1, -wide * 0.4, cup * 0.75), nn, 0, 0, 1), g.vert(P(1, wide * 0.4, cup * 0.75), nn, 0, 0, 1)]; g.i.push(q[0], q[1], q[2], q[1], q[3], q[4], q[1], q[4], q[2]); } return g.build();
}
export function stem(h: number, w: number): THREE.BufferGeometry {
  const g = new Geo(); for (let k = 0; k < 2; k++) { const a = k * 1.57; const s = V(Math.cos(a), 0, Math.sin(a)), n = V(0, 1, 0); const q = [g.vert(s.clone().multiplyScalar(-w), n, 0, 0, 0.4), g.vert(s.clone().multiplyScalar(w), n, 0, 0, 0.4), g.vert(s.clone().multiplyScalar(w * 0.6).add(V(0, h, 0)), n, 0, 0, 1), g.vert(s.clone().multiplyScalar(-w * 0.6).add(V(0, h, 0)), n, 0, 0, 1)]; g.quadIdx(q[0], q[1], q[2], q[3]); }
  for (let i = 0; i < 4; i++) { const a = i * 1.7, y = h * (0.05 + i * 0.14), L = 0.09 - i * 0.012; const o = V(Math.cos(a), 0.35, Math.sin(a)), s = V(-Math.sin(a), 0, Math.cos(a)); const b = V(0, y, 0); const n = V(0, 1, 0); g.quadIdx(g.vert(b, n, 0, 0, 0.5), g.vert(b.clone().addScaledVector(o, L * 0.5).addScaledVector(s, 0.016), n, 0, 0, 0.8), g.vert(b.clone().addScaledVector(o, L), n, 0, 0, 1), g.vert(b.clone().addScaledVector(o, L * 0.5).addScaledVector(s, -0.016), n, 0, 0, 0.8)); }
  return g.build();
}
/** Dry fallen leaf, length 1, slightly curled. */
export function fallenLeaf(): THREE.BufferGeometry {
  const g = new Geo(); const N = 3; let pr: number[] = []; for (let k = 0; k <= N; k++) { const t = k / N; const w = 0.3 * Math.pow(Math.sin(Math.PI * Math.min(1, 0.04 + t * 0.96)), 0.75) + 0.012; const y = 0.22 * (t - 0.5) * (t - 0.5); const e = [-1, 0, 1].map((s) => g.vert(V(t - 0.5, y + Math.abs(s) * w * 0.35 + 0.02, s * w), V(-(t - 0.5) * 0.4, 1, -s * 0.45).normalize(), t, s, s === 0 ? 0.75 : 1)); if (k) { g.quadIdx(pr[0], pr[1], e[1], e[0]); g.quadIdx(pr[1], pr[2], e[2], e[1]); } pr = e; } return g.build();
}
/** Mushroom with a gilled underside; height ~1. uv.y > 0.5 marks the cap. */
export function mushroom(capR: number, capH: number, seg: number): THREE.BufferGeometry {
  const pts = [[0.001, 0], [0.17, 0], [0.13, 0.12], [0.1, 0.35], [0.095, 0.62], [0.12, 0.66], [capR * 0.62, 0.655], [capR * 0.94, 0.615], [capR, 0.64], [capR * 0.96, 0.66 + capH * 0.25], [capR * 0.8, 0.66 + capH * 0.6], [capR * 0.5, 0.66 + capH * 0.88], [capR * 0.2, 0.66 + capH], [0.001, 0.66 + capH]].map(([x, y]) => new THREE.Vector2(x, y));
  const g = new THREE.LatheGeometry(pts, seg); const p = g.attributes.position as THREE.BufferAttribute, uv = g.attributes.uv as THREE.BufferAttribute, c = new Float32Array(p.count * 3); for (let i = 0; i < p.count; i++) { const row = i % pts.length; uv.setXY(i, uv.getX(i), row >= 8 ? 1 : row >= 5 ? 0.5 : 0); const v = row >= 8 ? 1 : row >= 5 ? 0.62 : row < 2 ? 0.6 : 0.95; c[i * 3] = c[i * 3 + 1] = c[i * 3 + 2] = v; const a = Math.atan2(p.getZ(i), p.getX(i)); if (row >= 7) { const w = 1 + 0.05 * Math.sin(a * 3 + 1) + 0.03 * Math.sin(a * 5); p.setX(i, p.getX(i) * w); p.setZ(i, p.getZ(i) * w); p.setY(i, p.getY(i) + 0.03 * Math.sin(a * 2)); } }
  g.setAttribute('color', new THREE.BufferAttribute(c, 3)); g.computeVertexNormals(); return g;
}
/** Bark trunk with buttress roots; r = radius at breast height. */
export function trunk(seed: number, r: number, h: number, n: number, rows: number, top = 1): THREE.BufferGeometry {
  const g = new Geo(), rnd = mulberry32(seed); const roots = Array.from({ length: 5 }, (_, i) => [(i / 5) * 6.283 + rnd() * 0.8, 0.7 + rnd() * 0.8]); const bx = (rnd() - 0.5) * 0.9, bz = (rnd() - 0.5) * 0.9; let pr: number[] = [];
  const ys = Array.from({ length: rows + 1 }, (_, k) => -0.35 + (h + 0.35) * Math.pow(k / rows, 2.1)).filter((y) => y <= h * top + 1e-6);
  ys.forEach((y, k) => {
    const t = Math.max(0, y) / h; const cx = bx * t * t + 0.12 * Math.sin(y * 0.5 + seed) * t, cz = bz * t * t; const ro: number[] = [];
    for (let i = 0; i <= n; i++) { const a = ((i % n) / n) * 6.28318; let R = r * (1 - 0.62 * t); const fl = Math.exp(-Math.max(-0.2, y) * 2.1); let rt = 0.25; for (const [ra, rs] of roots) { const da = Math.atan2(Math.sin(a - ra), Math.cos(a - ra)); rt += rs * Math.exp(-da * da * 9); } R *= 1 + fl * rt * 1.15; R += (fbm3(Math.cos(a) * 2.2 + seed, y * 0.7, Math.sin(a) * 2.2, 3) - 0.45) * r * 0.32; R += (noise3(Math.cos(a) * 9, y * 1.4 + seed, Math.sin(a) * 9) - 0.5) * r * 0.10; ro.push(g.vert(V(cx + Math.cos(a) * R, y, cz + Math.sin(a) * R), V(Math.cos(a), 0, Math.sin(a)), (i / n) * 2, y / 1.7, 0.55 + 0.45 * smoothstep(-0.05, 0.5, y))); }
    if (k) for (let i = 0; i < n; i++) g.quadIdx(pr[i], ro[i], ro[i + 1], pr[i + 1]); pr = ro;
  });
  const G = g.build(); G.computeVertexNormals(); // weld the seam
  const nr = G.attributes.normal as THREE.BufferAttribute; for (let k = 0; k < ys.length; k++) { const a = k * (n + 1), b = a + n; const v = V().fromBufferAttribute(nr, a).add(V().fromBufferAttribute(nr, b)).normalize(); nr.setXYZ(a, v.x, v.y, v.z); nr.setXYZ(b, v.x, v.y, v.z); }
  return G;
}

/** Star-topped haircap moss shoot, height 1: the plant level 2 shows from close by, with single-triangle leaves. */
export function mossShoot(leaves: number, seed: number): THREE.BufferGeometry {
  const r = mulberry32(seed), p: number[] = [], n: number[] = [], c: number[] = []; const B = [0.02, 0.028, 0.006], M = [0.1, 0.2, 0.018], T = [0.36, 0.5, 0.055], mix = (a: number[], b: number[], t: number) => a.map((v, i) => v + (b[i] - v) * t);
  for (let i = 0; i < leaves; i++) {
    const t = i / (leaves - 1), a = i * 2.39996 + r() * 0.5, el = -0.05 + 1.3 * Math.pow(t, 2.4) + r() * 0.2, ca = Math.cos(a), sa = Math.sin(a), ce = Math.cos(el), se = Math.sin(el), y = 0.12 + 0.78 * Math.pow(t, 0.75), L = (0.62 - 0.32 * t * t) * (0.85 + 0.3 * r()), w = 0.095 - 0.03 * t;
    const c0 = mix(B, M, 0.3 + t * 0.7), c1 = mix(M, T, Math.min(1, 0.12 + 0.9 * t * t + 0.15 * r())); const at = (k: number, s: number, lift: number) => [ca * (0.02 + ce * L * k) - sa * s, y + se * L * k + lift, sa * (0.02 + ce * L * k) + ca * s];
    const V4 = [at(0, 0, 0), at(0.5, -w, -0.02), at(0.5, w, -0.02), at(1, 0, -0.3 * (1 - t) * L)]; const nn = (s: number) => V(-ca * se * 0.8 - sa * s, ce * 0.8 + 0.35, -sa * se * 0.8 + ca * s).normalize(); const N = [nn(0), nn(-0.55), nn(0.55), nn(0)], C = [c0, mix(c0, c1, 0.5), mix(c0, c1, 0.5), c1];
    for (const k of [0, 1, 2, 1, 3, 2]) { p.push(...V4[k]); n.push(N[k].x, N[k].y, N[k].z); c.push(...C[k]); }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3)); return g;
}
