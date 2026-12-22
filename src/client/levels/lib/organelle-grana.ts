import * as THREE from 'three';
import { clamp, fbm3, mulberry32, noise3, smoothstep } from '../../engine/kit';

/** Layout and geometry of thylakoid stacks and the sheets between them, in level 6 units. */
export const ANCHOR6: [number, number] = [-1.9, 1.3];
export const PITCH = 0.205, DISC_T = 0.168;
/** Arc length mapped by the baked membrane plan: uv 0..1 spans +-MAP_HALF. */
export const MAP_HALF = 2.4;
/** Radius of the granum whose top disc carries level 7, and of its flat crown. */
export const HERO_R = 2.5;

/** The opened chloroplast is a lens: semi-axes and heading match level 5's hero lens (1.12 x 0.86, yaw 0.5). */
export const LENS = { a: 23, b: 17.8, yaw: 0.5, lip: 2.5 };
const LC = Math.cos(LENS.yaw), LS = Math.sin(LENS.yaw);
/** 0 in the middle, 1 on the outer envelope. */
export const lensE = (x: number, z: number) => Math.hypot((x * LC - z * LS) / LENS.a, (x * LS + z * LC) / LENS.b);
export const lensPoint = (a: number, e: number): [number, number] => { const u = Math.cos(a) * LENS.a * e, v = Math.sin(a) * LENS.b * e; return [u * LC + v * LS, -u * LS + v * LC]; };
/** Where the floor stops and the envelope wall takes over. */
export const WALL_E = 0.9;

export interface Granum { x: number; z: number; r: number; n: number; tilt: number; dir: number; seed: number; lean: number; base: number }
export interface Disc { c: THREE.Vector3; q: THREE.Quaternion; r: number; seed: number; top: boolean; bottom: boolean; shade: number }

export function floorHeight(x: number, z: number): number {
  const hills = (fbm3(x * 0.22 + 5, 2.2, z * 0.22, 3) - 0.44) * 1.7 + (noise3(x * 0.9, 7, z * 0.9) - 0.5) * 0.22;
  return hills * (1 - smoothstep(0.7, WALL_E, lensE(x, z)));
}

export function granaPlan(): Granum[] {
  const r = mulberry32(0x6a11), out: Granum[] = [];
  const put = (x: number, z: number, rad: number, n: number, tilt: number, dir: number, lean = 0) => out.push({ x, z, r: rad, n, tilt, dir, seed: Math.floor(r() * 1e6), lean, base: Math.min(...[0, 1, 2, 3, 4, 5].map((k) => floorHeight(x + Math.cos(k * 1.047) * rad * 0.9, z + Math.sin(k * 1.047) * rad * 0.9)), floorHeight(x, z)) - 0.05 });
  put(ANCHOR6[0], ANCHOR6[1], HERO_R, 9, 0, 0);
  // Landmarks: [x, z, radius, discs, tilt, heading, lean]
  for (const g of [
    [2.6, 3.7, 1.45, 14, 0.1, 0.6, 0.15], [4.6, -0.6, 1.65, 7, 0.07, 2.2, 0], [0.9, -3.4, 1.3, 18, 0.13, 3.6, 0.1], [-4.7, -2.2, 1.55, 12, 0.12, 4.4, 0.2],
    [-6.6, 2.2, 1.35, 11, 0.09, 1.2, 0.1], [-3.9, 5.9, 1.6, 8, 0.2, 2.6, 0.3], [0.6, 7.6, 1.35, 22, 0.08, 5.2, 0.05], [6.6, 3.4, 1.3, 23, 0.1, 5.9, 0.1],
    [7.7, -3.2, 1.55, 11, 0.16, 0.8, 0.2], [4.0, -5.9, 1.45, 21, 0.07, 1.9, 0.12], [-1.8, -7.3, 1.6, 10, 0.24, 4.9, 0.35], [-7.6, -5.2, 1.4, 24, 0.06, 0.2, 0.05],
    [-8.6, -1.1, 1.1, 6, 0.1, 3, 0], [4.6, 7.8, 1.4, 9, 0.3, 0.4, 0.5], [-7.4, 7.2, 1.45, 16, 0.12, 2.2, 0.1], [8.9, 0.2, 1.0, 5, 0.05, 1, 0], [-4.9, -8.6, 1.2, 15, 0.1, 5, 0.1], [2.2, 0.7, 0.95, 4, 0.05, 2, 0],
  ] as const) put(g[0], g[1], g[2], g[3], g[4], g[5], g[6]);
  for (let i = 0; i < 1500 && out.length < 125; i++) {
    const [x, z] = lensPoint(r() * 6.2832, Math.sqrt(0.2 + 0.56 * r())), q = Math.hypot(x, z), rad = 0.95 + r() * 0.75; if (q < 10.2 || lensE(x, z) + rad / LENS.b > 0.925) continue;
    if (out.some((g) => Math.hypot(g.x - x, g.z - z) < (g.r + rad) * 0.98)) continue;
    put(x, z, rad, 4 + Math.floor(r() ** 1.3 * 12), r() * 0.2, r() * 6.28, r() * 0.25);
  }
  return out;
}

export function discsOf(g: Granum): Disc[] {
  const r = mulberry32(g.seed + 11), out: Disc[] = [], anchor = g.tilt === 0 && g.r === HERO_R;
  const axis = new THREE.Vector3(Math.cos(g.dir), 0, Math.sin(g.dir)), p = new THREE.Vector3(g.x, g.base, g.z), q = new THREE.Quaternion(), up = new THREE.Vector3();
  let ox = 0, oz = 0;
  for (let i = 0; i < g.n; i++) {
    const t = i / Math.max(1, g.n - 1), ang = g.tilt * (1 - 0.3 * t) + g.lean * t * t * 0.7;
    q.setFromAxisAngle(axis, ang); const wob = anchor ? 0 : 0.028;
    q.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler((r() - 0.5) * wob * 2, 0, (r() - 0.5) * wob * 2)));
    up.set(0, 1, 0).applyQuaternion(q);
    ox = ox * 0.72 + (r() - 0.5) * 0.17; oz = oz * 0.72 + (r() - 0.5) * 0.17;
    const last = i === g.n - 1, c = p.clone().add(new THREE.Vector3(last && anchor ? 0 : ox, 0, last && anchor ? 0 : oz)), big = r();
    out.push({ c, q: q.clone(), r: g.r * (0.94 + 0.1 * big) * (1 - 0.05 * t) * (last && anchor ? 1.03 : 1), seed: g.seed + i * 17, top: last, bottom: i === 0, shade: 0.8 + 0.4 * r() });
    p.addScaledVector(up, PITCH * (last ? 1 : 1 + (r() < 0.07 ? 0.5 * r() : 0)));
  }
  return out;
}
/** Outline wobble: discs are round, never circles. */
export const outline = (d: Disc, a: number) => d.r * (1 + 0.075 * (noise3(Math.cos(a) * 1.15 + d.seed * 0.37, Math.sin(a) * 1.15, d.seed * 0.11) - 0.5) * 2 + 0.022 * (noise3(Math.cos(a) * 3.6, Math.sin(a) * 3.6 + d.seed, 3) - 0.5) * 2);

export interface DiscGeoOpts { seg: number; rim: number; /** Rings across the flat top; 0 = hidden discs keep only the rim. */ top: number; /** Half extent covered by uv 0..1. */ half?: number }
/** Appends rounded coin shapes. Rings run from the crown over the swollen rim to the underside. */
export function buildDiscs(discs: Disc[], o: DiscGeoOpts): THREE.BufferGeometry {
  const pos: number[] = [], nor: number[] = [], uv: number[] = [], col: number[] = [], idx: number[] = [], v = new THREE.Vector3(), n = new THREE.Vector3(), h = DISC_T / 2, half = o.half ?? MAP_HALF;
  for (const d of discs) {
    // profile: [radial offset from rim, y, nr, ny, occlusion, arc length from rim shoulder]
    const prof: number[][] = [], edge = 0.13;
    if (d.top) for (let i = 0; i < o.top; i++) prof.push([-10 + (i / o.top) ** 0.8, h, 0, 1, 1, 0]);
    prof.push([-0.42, h, 0, 1, d.top ? 1 : 0.13, 0]); prof.push([-0.2, h * 1.04, 0.05, 1, d.top ? 1 : 0.42, 0]);
    for (let i = 0; i <= o.rim; i++) { const a = Math.PI / 2 - (i / o.rim) * (d.top && d.bottom ? 1.9 : Math.PI), bulge = 1.13; prof.push([-edge + Math.cos(a) * edge, Math.sin(a) * h * bulge, Math.cos(a) / edge, Math.sin(a) / (h * bulge), d.top && (a > 0 || d.bottom) ? 1 : 1 - 0.62 * Math.abs(Math.sin(a)) ** 1.6, (i / o.rim) * 0.34]); }
    if (!(d.top && d.bottom)) prof.push([-0.3, -h, 0, -1, 0.12, 0.5]);
    const b = pos.length / 3, S = o.seg, yaw = (d.seed % 628) / 100, isTop = d.top, hue = d.shade === -1 ? 0 : (noise3(d.c.x * 0.19 + 7, 2, d.c.z * 0.19) - 0.5) * 1.5;
    for (let j = 0; j <= S; j++) {
      const a = (j / S) * Math.PI * 2, R = outline(d, a), ca = Math.cos(a), sa = Math.sin(a);
      for (const p of prof) {
        const rr = p[0] < -5 ? Math.max(0, R - 0.42) * (10 + p[0]) : Math.max(0, R + p[0]);
        const sag = isTop && d.shade !== -1 && p[0] < -0.1 ? (noise3(ca * rr * 1.3 + d.seed, 1, sa * rr * 1.3) - 0.5) * 0.05 * smoothstep(0.7, 1.5, rr) : 0;
        v.set(ca * rr, p[1] + sag, sa * rr).applyQuaternion(d.q).add(d.c); pos.push(v.x, v.y, v.z);
        const l = Math.hypot(p[2], p[3]); n.set((ca * p[2]) / l, p[3] / l, (sa * p[2]) / l).applyQuaternion(d.q); nor.push(n.x, n.y, n.z);
        const arc = Math.min(rr, R - edge) + (p[0] > -edge - 1e-6 || p[1] < h * 0.9 ? p[5] : 0), ua = a + (d.shade === -1 ? 0 : yaw);
        uv.push(0.5 + (Math.cos(ua) * arc) / (2 * half), 0.5 + (Math.sin(ua) * arc) / (2 * half));
        // Rims are thin and catch transmitted light: warmer, brighter.
        const edgeLit = clamp(1 - Math.abs(p[1]) / h, 0, 1) * 0.75, s = Math.abs(d.shade), o2 = p[4]; if (d.shade === -1 && edgeLit === 0) col.push(o2, o2, o2); else col.push(s * o2 * (0.9 + edgeLit * 1.9) * (1 + hue * 0.8), s * o2 * (1 + edgeLit * 1.15), s * o2 * (0.95 - edgeLit * 0.2) * (1 - hue * 0.45));
      }
    }
    const P = prof.length; for (let j = 0; j < S; j++) for (let i = 0; i < P - 1; i++) { const q = b + j * P + i, w = q + P; if (!(isTop && i === 0 && o.top > 0)) idx.push(q, w, q + 1); idx.push(w, w + 1, q + 1); }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(idx);
  return g;
}

export interface Ribbon { a: THREE.Vector3; b: THREE.Vector3; m1: THREE.Vector3; m2: THREE.Vector3; w0: number; wm: number; w1: number; roll: number; seed: number; shade: number }
/** Sweeping membrane sheet: a flattened tube along a cubic, ragged at the sides. */
export function buildRibbons(rs: Ribbon[], seg: number, side: number, thick = 0.075): THREE.BufferGeometry {
  const pos: number[] = [], uv: number[] = [], col: number[] = [], idx: number[] = [], T = new THREE.Vector3(), U = new THREE.Vector3(), W = new THREE.Vector3(), p = new THREE.Vector3();
  for (const r of rs) {
    const cv = new THREE.CubicBezierCurve3(r.a, r.m1, r.m2, r.b), len = cv.getLength(), b = pos.length / 3, ring = side * 2;
    for (let i = 0; i <= seg; i++) {
      const t = i / seg; cv.getPoint(t, p); cv.getTangent(t, T); W.set(-T.z, 0, T.x).normalize(); U.crossVectors(W, T).normalize().multiplyScalar(-1); if (U.y < 0) U.negate();
      const ro = r.roll * Math.sin(t * Math.PI), cr = Math.cos(ro), sr = Math.sin(ro), wx = W.clone().multiplyScalar(cr).addScaledVector(U, sr), ux = U.clone().multiplyScalar(cr).addScaledVector(W, -sr);
      const half = THREE.MathUtils.lerp(THREE.MathUtils.lerp(r.w0, r.wm, smoothstep(0, 0.4, t)), r.w1, smoothstep(0.6, 1, t));
      const eL = half * (1 + 0.5 * (noise3(t * len * 1.1, r.seed, 1) - 0.5)), eR = half * (1 + 0.5 * (noise3(t * len * 1.1, r.seed, 9) - 0.5));
      for (let j = 0; j < ring; j++) {
        const a = (j / ring) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a), cx = Math.sign(c) * Math.abs(c) ** 0.7, sy = Math.sign(s) * Math.abs(s) ** 0.6, off = cx * (cx < 0 ? eL : eR);
        const wav = 0.16 * (noise3(t * len * 0.9 + r.seed, off * 0.9, 4) - 0.5) + 0.05 * Math.sin(t * len * 2.1 + off * 2 + r.seed) + 0.09 * (off / half) ** 2 * Math.sin(r.seed + t * 3);
        pos.push(p.x + wx.x * off + ux.x * (sy * thick + wav), p.y + wx.y * off + ux.y * (sy * thick + wav), p.z + wx.z * off + ux.z * (sy * thick + wav));
        uv.push((t * len + r.seed) * 0.5, (off + sy * 0.05) * 0.5);
        const e = Math.abs(cx) ** 6, sh = r.shade * (0.88 + 0.3 * e) * (0.55 + 0.45 * smoothstep(0, 0.12, t) * smoothstep(1, 0.88, t)) * (sy < -0.1 ? 0.7 : 1); const hue = noise3(r.seed, 3, t * len * 0.35); col.push(sh * (0.62 + 0.75 * hue + 0.45 * e), sh * (0.92 + 0.2 * hue + 0.35 * e), sh * (1.7 - 1.3 * hue));
      }
      if (i < seg) for (let j = 0; j < ring; j++) { const q = b + i * ring + j, w = b + i * ring + ((j + 1) % ring); idx.push(q, w, q + ring, w, w + ring, q + ring); }
    }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(idx); g.computeVertexNormals(); return g;
}
/** Which neighbouring stacks are bridged, and by how many parallel sheets. */
export function ribbonPlan(gs: Granum[], discs: Disc[][]): Ribbon[] {
  const r = mulberry32(0x71b), out: Ribbon[] = [];
  gs.forEach((g, i) => {
    if (Math.hypot(g.x, g.z) > 26) return;
    const near = gs.map((h, j) => ({ h, j, d: Math.hypot(h.x - g.x, h.z - g.z) - h.r - g.r })).filter((o) => o.j > i && o.d < 2.9).sort((a, b) => a.d - b.d).slice(0, 3);
    for (const { h, j, d } of near) {
      const layers = 1 + Math.floor(r() * 2.6), dx = h.x - g.x, dz = h.z - g.z, L = Math.hypot(dx, dz), ux = dx / L, uz = dz / L, top = Math.min(g.n, h.n) - 2; if (top < 1) { r(); continue; }
      const k0 = 1 + Math.floor(r() * Math.max(1, top - 1)), bow = (r() - 0.5) * 1.6, lift = (r() - 0.45) * 0.7, w = 0.6 + r() * 0.55, skew = Math.floor((r() - 0.5) * 5);
      for (let q = 0; q < layers; q++) {
        const da = discs[i][clamp(k0 + q * 2, 1, g.n - 2) | 0], db = discs[j][clamp(k0 + skew + q * 2, 1, h.n - 2) | 0]; if (!da || !db) continue;
        const a = da.c.clone().add(new THREE.Vector3(ux * da.r * 0.78, 0, uz * da.r * 0.78)), b = db.c.clone().add(new THREE.Vector3(-ux * db.r * 0.78, 0, -uz * db.r * 0.78)); if (a.y < floorHeight(a.x, a.z) + 0.1) continue;
        const s = Math.max(0.5, d + 0.8) * 0.45, m1 = a.clone().add(new THREE.Vector3(ux * s - uz * bow * 0.5, lift, uz * s + ux * bow * 0.5)), m2 = b.clone().add(new THREE.Vector3(-ux * s - uz * bow * 0.5, lift * 0.6, -uz * s + ux * bow * 0.5));
        out.push({ a, b, m1, m2, w0: w * 1.15, wm: w * (0.62 + r() * 0.3), w1: w * 1.15, roll: (r() - 0.5) * 0.7, seed: Math.floor(r() * 1000) / 7, shade: 0.82 + r() * 0.36 });
      }
    }
  });
  return out;
}
