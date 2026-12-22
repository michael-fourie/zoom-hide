/**
 * The blank mannequin: a smooth-blended signed distance field polygonised once in rest pose
 * (arms in an A), unwrapped into planar charts, with smooth bone weights. Pure maths, no DOM or GL.
 * Only + - * / and Math.sqrt touch paint, so every client agrees on it.
 */
import { BONE, BONES, JOINT, ELBOW, SHOULDER, WRIST, ARM, KNEE, HIP, ANKLE } from './skeleton';

const sqrt = Math.sqrt;
const sat = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
const sstep = (a: number, b: number, x: number) => { const t = sat((x - a) / (b - a)); return t * t * (3 - 2 * t); };

/* ---------- distance field ---------- */
function smin(a: number, b: number, k: number) { const h = k - Math.abs(a - b); return (a < b ? a : b) - (h > 0 ? (h * h) / (4 * k) : 0); }
/** Capsule whose radius varies linearly (close to exact for gentle tapers). */
function cone(x: number, y: number, z: number, a: readonly number[], b: readonly number[], ra: number, rb: number) {
  const bx = b[0] - a[0], by = b[1] - a[1], bz = b[2] - a[2], px = x - a[0], py = y - a[1], pz = z - a[2];
  const h = sat((px * bx + py * by + pz * bz) / (bx * bx + by * by + bz * bz)), s = h * h * (3 - 2 * h);
  const dx = px - bx * h, dy = py - by * h, dz = pz - bz * h;
  return sqrt(dx * dx + dy * dy + dz * dz) - (ra + (rb - ra) * s);
}
function ellipsoid(x: number, y: number, z: number, rx: number, ry: number, rz: number) {
  const a = x / rx, b = y / ry, c = z / rz, k0 = sqrt(a * a + b * b + c * c);
  const d = x / (rx * rx), e = y / (ry * ry), f = z / (rz * rz), k1 = sqrt(d * d + e * e + f * f);
  return k1 < 1e-6 ? -Math.min(rx, ry, rz) : (k0 * (k0 - 1)) / k1;
}
const HEAD_C = [0, 0.848, 0.004] as const;
const HAND_C = [WRIST[0] + ARM[0] * 0.036, WRIST[1] + ARM[1] * 0.036, 0.002] as const;
const THUMB_A = [WRIST[0] + ARM[0] * 0.014, WRIST[1] + ARM[1] * 0.014, 0.02] as const;
const THUMB_B = [WRIST[0] + ARM[0] * 0.034, WRIST[1] + ARM[1] * 0.034, 0.047] as const;
const HEEL = [ANKLE[0], 0.037, -0.016] as const, TOE = [ANKLE[0] + 0.012, 0.036, 0.066] as const;
const PELVIS_A = [0, 0.415, 0] as const, CHEST_A = [0, 0.585, 0] as const, NECK_A = [0, 0.64, -0.004] as const, NECK_B = [0, 0.76, 0] as const;

function dTorso(x: number, y: number, z: number) {
  const zz = z / 0.84;
  let d = cone(x, y, zz, PELVIS_A, CHEST_A, 0.092, 0.099) * 0.9;
  d = smin(d, ellipsoid(x, y - 0.475, z - 0.012, 0.099, 0.103, 0.089), 0.03); // a little tummy
  return smin(d, cone(x, y, z, NECK_A, NECK_B, 0.052, 0.046), 0.035);
}
const dHead = (x: number, y: number, z: number) => ellipsoid(x - HEAD_C[0], y - HEAD_C[1], z - HEAD_C[2], 0.137, 0.148, 0.133);
function dArm(ax: number, y: number, z: number) {
  let d = smin(cone(ax, y, z, SHOULDER, ELBOW, 0.047, 0.037), cone(ax, y, z, ELBOW, WRIST, 0.037, 0.031), 0.012);
  const px = ax - HAND_C[0], py = y - HAND_C[1], u = px * ARM[0] + py * ARM[1], v = -px * ARM[1] + py * ARM[0];
  d = smin(d, ellipsoid(u, v, z - HAND_C[2], 0.052, 0.031, 0.041), 0.022);
  return smin(d, cone(ax, y, z, THUMB_A, THUMB_B, 0.0165, 0.0145), 0.016);
}
function dLeg(ax: number, y: number, z: number) {
  const d = smin(cone(ax, y, z, HIP, KNEE, 0.068, 0.05), cone(ax, y, z, KNEE, ANKLE, 0.05, 0.04), 0.014);
  let f = cone(ax, y, z, HEEL, TOE, 0.04, 0.047);
  f = smin(d, f, 0.03);
  return -smin(-f, y, 0.014); // flat soles at y = 0
}
/** Signed distance to the rest-pose surface. */
export function sdf(x: number, y: number, z: number): number {
  const ax = Math.abs(x);
  let d = smin(dTorso(x, y, z), dHead(x, y, z), 0.026);
  d = smin(d, dArm(ax, y, z), 0.04);
  return smin(d, dLeg(ax, y, z), 0.034);
}
export function sdfNormal(x: number, y: number, z: number, out: number[] | Float32Array, o = 0) {
  const e = 0.0015;
  const a = sdf(x + e, y, z) - sdf(x - e, y, z), b = sdf(x, y + e, z) - sdf(x, y - e, z), c = sdf(x, y, z + e) - sdf(x, y, z - e);
  const l = 1 / (sqrt(a * a + b * b + c * c) || 1);
  out[o] = a * l; out[o + 1] = b * l; out[o + 2] = c * l;
}

/* ---------- mesh ---------- */
export interface BodyMesh {
  /** Welded surface. */
  wPos: Float32Array; wNrm: Float32Array; wIndex: Uint32Array; weights: Float32Array; // weights: wCount * BONES
  /** Render vertices: split at chart borders. `weld` maps them to welded ones. */
  weld: Uint32Array; uv: Float32Array; index: Uint32Array;
  charts: number;
}
let cached: BodyMesh | null = null;
export const bodyMesh = () => (cached ??= build());

function build(): BodyMesh {
  const { pos, tri } = polygonise();
  const n = pos.length / 3, nrm = new Float32Array(n * 3);
  const nb = neighbours(n, tri);
  // Even out the triangles: slide along the surface, then snap back on to it.
  const g = [0, 0, 0];
  for (let it = 0; it < 6; it++) {
    const next = new Float32Array(pos);
    for (let i = 0; i < n; i++) {
      let x = 0, y = 0, z = 0; const l = nb[i];
      for (const j of l) { x += pos[j * 3]; y += pos[j * 3 + 1]; z += pos[j * 3 + 2]; }
      let px = pos[i * 3] * 0.45 + (x / l.length) * 0.55, py = pos[i * 3 + 1] * 0.45 + (y / l.length) * 0.55, pz = pos[i * 3 + 2] * 0.45 + (z / l.length) * 0.55;
      for (let k = 0; k < 2; k++) { sdfNormal(px, py, pz, g); const d = sdf(px, py, pz); px -= g[0] * d; py -= g[1] * d; pz -= g[2] * d; }
      next[i * 3] = px; next[i * 3 + 1] = py; next[i * 3 + 2] = pz;
    }
    pos.set(next);
  }
  for (let i = 0; i < n; i++) sdfNormal(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2], nrm, i * 3);
  const weights = skin(pos, nb);
  return { wPos: pos, wNrm: nrm, wIndex: tri, weights, ...unwrap(pos, nrm, tri) };
}

/** Surface nets on a symmetric grid, skipping blocks that are clearly empty or solid. */
function polygonise() {
  const h = 0.0158, nx = 60, ny = 67, nz = 24, ox = -(nx - 1) / 2 * h, oy = -0.021, oz = -(nz - 1) / 2 * h + 0.012;
  const f = new Float32Array(nx * ny * nz).fill(1), at = (i: number, j: number, k: number) => i + nx * (j + ny * k), B = 4;
  for (let k = 0; k < nz; k += B) for (let j = 0; j < ny; j += B) for (let i = 0; i < nx; i += B) {
    const c = sdf(ox + (i + 1.5) * h, oy + (j + 1.5) * h, oz + (k + 1.5) * h);
    const near = Math.abs(c) < h * 5;
    for (let kk = k; kk < Math.min(k + B, nz); kk++) for (let jj = j; jj < Math.min(j + B, ny); jj++) for (let ii = i; ii < Math.min(i + B, nx); ii++)
      f[at(ii, jj, kk)] = near ? sdf(ox + ii * h, oy + jj * h, oz + kk * h) : c;
  }
  const id = new Int32Array(f.length).fill(-1), P: number[] = [], T: number[] = [];
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    let x = 0, y = 0, z = 0, c = 0;
    const edge = (a: number, b: number, c0: number, a1: number, b1: number, c1: number) => {
      const u = f[at(i + a, j + b, k + c0)], v = f[at(i + a1, j + b1, k + c1)];
      if (u < 0 === v < 0) return;
      const t = u / (u - v); x += a + (a1 - a) * t; y += b + (b1 - b) * t; z += c0 + (c1 - c0) * t; c++;
    };
    for (let p = 0; p < 2; p++) for (let q = 0; q < 2; q++) { edge(0, p, q, 1, p, q); edge(p, 0, q, p, 1, q); edge(p, q, 0, p, q, 1); }
    if (c) { id[at(i, j, k)] = P.length / 3; P.push(ox + (i + x / c) * h, oy + (j + y / c) * h, oz + (k + z / c) * h); }
  }
  const quad = (a: number, b: number, c: number, d: number, flip: boolean) => {
    if (flip) [b, d] = [d, b];
    // Split along the shorter diagonal.
    const L = (p: number, q: number) => (P[p * 3] - P[q * 3]) ** 2 + (P[p * 3 + 1] - P[q * 3 + 1]) ** 2 + (P[p * 3 + 2] - P[q * 3 + 2]) ** 2;
    if (L(a, c) <= L(b, d)) T.push(a, b, c, a, c, d); else T.push(a, b, d, b, c, d);
  };
  for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const s = f[at(i, j, k)] < 0;
    if (s !== f[at(i + 1, j, k)] < 0) quad(id[at(i, j - 1, k - 1)], id[at(i, j, k - 1)], id[at(i, j, k)], id[at(i, j - 1, k)], !s);
    if (s !== f[at(i, j + 1, k)] < 0) quad(id[at(i - 1, j, k - 1)], id[at(i - 1, j, k)], id[at(i, j, k)], id[at(i, j, k - 1)], !s);
    if (s !== f[at(i, j, k + 1)] < 0) quad(id[at(i - 1, j - 1, k)], id[at(i, j - 1, k)], id[at(i, j, k)], id[at(i - 1, j, k)], !s);
  }
  return { pos: new Float32Array(P), tri: new Uint32Array(T) };
}
function neighbours(n: number, tri: Uint32Array) {
  const s: Set<number>[] = Array.from({ length: n }, () => new Set());
  for (let t = 0; t < tri.length; t += 3) for (let e = 0; e < 3; e++) { const a = tri[t + e], b = tri[t + ((e + 1) % 3)]; s[a].add(b); s[b].add(a); }
  return s.map((x) => [...x]);
}

/* ---------- skin weights ---------- */
function skin(pos: Float32Array, nb: number[][]) {
  const n = pos.length / 3; let w = new Float32Array(n * BONES);
  const along = (x: number, y: number, z: number, j: readonly number[], a: readonly number[], b: readonly number[]) => {
    const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], l = sqrt(dx * dx + dy * dy + dz * dz);
    return ((x - j[0]) * dx + (y - j[1]) * dy + (z - j[2]) * dz) / l;
  };
  for (let i = 0; i < n; i++) {
    const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2], ax = Math.abs(x), L = x > 0, o = i * BONES;
    const trunk = Math.min(dTorso(x, y, z), dHead(x, y, z));
    const arm = sstep(-0.026, 0.03, trunk - dArm(ax, y, z)) * sstep(0.095, 0.14, ax), leg = sstep(-0.03, 0.03, trunk - dLeg(ax, y, z)) * sstep(0.47, 0.4, y);
    const rest = 1 - Math.max(arm, leg);
    const fore = sstep(-0.04, 0.04, along(ax, y, z, ELBOW, SHOULDER, WRIST)), hand = sstep(-0.018, 0.022, along(ax, y, z, WRIST, ELBOW, WRIST));
    const A = arm > leg ? arm : 0, G = arm > leg ? 0 : leg;
    w[o + (L ? BONE.armL : BONE.armR)] = A * (1 - fore); w[o + (L ? BONE.foreL : BONE.foreR)] = A * fore * (1 - hand); w[o + (L ? BONE.handL : BONE.handR)] = A * fore * hand;
    const shin = sstep(-0.045, 0.045, along(ax, y, z, KNEE, HIP, ANKLE)), foot = sstep(0.098, 0.03, y - Math.max(0, z - 0.02) * 0.6);
    w[o + (L ? BONE.thighL : BONE.thighR)] = G * (1 - shin); w[o + (L ? BONE.shinL : BONE.shinR)] = G * shin * (1 - foot); w[o + (L ? BONE.footL : BONE.footR)] = G * shin * foot;
    const sp = sstep(0.4, 0.5, y), ch = sstep(0.5, 0.6, y), hd = sstep(0.675, 0.735, y);
    w[o + BONE.pelvis] += rest * (1 - sp); w[o + BONE.spine] += rest * sp * (1 - ch); w[o + BONE.chest] += rest * ch * (1 - hd); w[o + BONE.head] += rest * hd;
  }
  for (let it = 0; it < 7; it++) {
    const m = new Float32Array(w);
    for (let i = 0; i < n; i++) for (let b = 0; b < BONES; b++) {
      let s = 0; for (const j of nb[i]) s += w[j * BONES + b];
      m[i * BONES + b] = w[i * BONES + b] * 0.4 + (s / nb[i].length) * 0.6;
    }
    w = m;
  }
  return w;
}

/* ---------- unwrap ---------- */
/** Planar charts, grouped by limb and facing. Seams never show: paint is evaluated in rest space on both sides. */
function unwrap(pos: Float32Array, nrm: Float32Array, tri: Uint32Array) {
  const F = tri.length / 3, label = new Int32Array(F), fn = new Float32Array(F * 3);
  const v = (i: number, o: number) => pos[i * 3 + o];
  const len = (a: number[]) => { const l = 1 / sqrt(a[0] * a[0] + a[1] * a[1] + a[2] * a[2]); return a.map((q) => q * l); };
  const cross = (a: number[], b: number[]) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  // Frames: [long axis, side, front] per region. 0 trunk, 1 head, 2/3 arms, 4/5 legs.
  const frame = (l: number[]) => { const f = [0, 0, 1], s = len(cross(l, f)); return [l, s, len(cross(s, l))]; };
  const R = 1 / sqrt(2), up = frame([0, 1, 0]);
  const frames = [up, up, frame([ARM[0], ARM[1], 0]), frame([-ARM[0], ARM[1], 0]), up, up];
  const dirs = frames.map(([l, s, f], r) => {
    const m = (a: number, b: number, c: number) => [0, 1, 2].map((q) => l[q] * a + s[q] * b + f[q] * c);
    return r < 2 ? [m(1, 0, 0), m(-1, 0, 0), m(0, 1, 0), m(0, -1, 0), m(0, 0, 1), m(0, 0, -1)] : [m(1, 0, 0), m(-1, 0, 0), m(0, R, R), m(0, -R, R), m(0, R, -R), m(0, -R, -R)];
  });
  const adj: number[][] = Array.from({ length: F }, () => []); const em = new Map<number, number>(); const N = pos.length / 3;
  for (let t = 0; t < F; t++) {
    const [a, b, c] = [tri[t * 3], tri[t * 3 + 1], tri[t * 3 + 2]];
    const n = len(cross([v(b, 0) - v(a, 0), v(b, 1) - v(a, 1), v(b, 2) - v(a, 2)], [v(c, 0) - v(a, 0), v(c, 1) - v(a, 1), v(c, 2) - v(a, 2)])); fn.set(n, t * 3);
    const x = (v(a, 0) + v(b, 0) + v(c, 0)) / 3, y = (v(a, 1) + v(b, 1) + v(c, 1)) / 3, z = (v(a, 2) + v(b, 2) + v(c, 2)) / 3, ax = Math.abs(x);
    const d = [dTorso(x, y, z), dHead(x, y, z), dArm(ax, y, z), dLeg(ax, y, z)]; let r = d.indexOf(Math.min(...d)); if (r === 2) r = x > 0 ? 2 : 3; else if (r === 3) r = x > 0 ? 4 : 5;
    let best = -2, k = 0; dirs[r].forEach((q, i) => { const dd = n[0] * q[0] + n[1] * q[1] + n[2] * q[2]; if (dd > best) { best = dd; k = i; } });
    label[t] = r * 6 + k;
    for (const [p, q] of [[a, b], [b, c], [c, a]]) { const key = p < q ? p * N + q : q * N + p, o = em.get(key); if (o === undefined) em.set(key, t); else { adj[t].push(o); adj[o].push(t); } }
  }
  const face = (t: number, l: number) => { const d = dirs[(l / 6) | 0][l % 6]; return fn[t * 3] * d[0] + fn[t * 3 + 1] * d[1] + fn[t * 3 + 2] * d[2]; };
  // Straighten borders, then fold crumbs into their neighbours.
  for (let it = 0; it < 4; it++) for (let t = 0; t < F; t++) { const [a, b, c] = adj[t].map((q) => label[q]); const m = a === b || a === c ? a : b === c ? b : -1; if (m >= 0 && m !== label[t] && face(t, m) > 0.4) label[t] = m; }
  const components = () => {
    const comp = new Int32Array(F).fill(-1), list: number[][] = [];
    for (let s = 0; s < F; s++) if (comp[s] < 0) { const q = [s]; comp[s] = list.length; for (let h = 0; h < q.length; h++) for (const o of adj[q[h]]) if (comp[o] < 0 && label[o] === label[s]) { comp[o] = list.length; q.push(o); } list.push(q); }
    return { comp, list };
  };
  for (let it = 0; it < 5; it++) for (const c of components().list) {
    if (c.length > 60) continue; const votes = new Map<number, number>();
    for (const t of c) for (const o of adj[t]) if (label[o] !== label[t]) votes.set(label[o], (votes.get(label[o]) ?? 0) + 1);
    for (const [l] of [...votes].sort((a, b) => b[1] - a[1])) if (c.every((t) => face(t, l) > 0.22)) { for (const t of c) label[t] = l; break; }
  }
  const { list } = components();
  const weld: number[] = [], raw: number[] = [], index = new Uint32Array(tri.length);
  const boxes = list.map((c) => {
    const l = label[c[0]], [ax, sd, fr] = frames[(l / 6) | 0], d = dirs[(l / 6) | 0][l % 6];
    const t1 = l % 6 < 2 ? sd : ax, t2 = cross(d, t1); void fr;
    const map = new Map<number, number>(); let x0 = 9, y0 = 9, x1 = -9, y1 = -9; const first = weld.length;
    for (const t of c) for (let e = 0; e < 3; e++) {
      const w = tri[t * 3 + e]; let i = map.get(w);
      if (i === undefined) {
        i = weld.length; map.set(w, i); weld.push(w);
        const a = v(w, 0) * t1[0] + v(w, 1) * t1[1] + v(w, 2) * t1[2], b = v(w, 0) * t2[0] + v(w, 1) * t2[1] + v(w, 2) * t2[2];
        raw.push(a, b); x0 = Math.min(x0, a); x1 = Math.max(x1, a); y0 = Math.min(y0, b); y1 = Math.max(y1, b);
      }
      index[t * 3 + e] = i;
    }
    return { first, last: weld.length, x0, y0, w: x1 - x0, h: y1 - y0, rot: y1 - y0 > x1 - x0, px: 0, py: 0 };
  });
  // Skyline packing at the largest scale that fits (chart gutters of 6/512).
  const pad = 6 / 512; const order = [...boxes].sort((a, b) => Math.min(b.w, b.h) - Math.min(a.w, a.h));
  const fit = (s: number) => {
    let sky = [{ x: 0, y: 0, w: 1 }];
    for (const b of order) {
      const w = (b.rot ? b.h : b.w) * s + pad, h = (b.rot ? b.w : b.h) * s + pad; let bx = -1, by = 9;
      for (let i = 0; i < sky.length; i++) { const x = sky[i].x; if (x + w > 1) break; let y = 0; for (let j = i; j < sky.length && sky[j].x < x + w - 1e-9; j++) y = Math.max(y, sky[j].y); if (y < by - 1e-9) { by = y; bx = x; } }
      if (bx < 0 || by + h > 1) return false;
      b.px = bx; b.py = by;
      const next: typeof sky = []; let placed = false;
      for (const k of sky) {
        const e = k.x + k.w; if (k.x < bx) next.push({ x: k.x, y: k.y, w: Math.min(e, bx) - k.x });
        if (!placed && e > bx) { next.push({ x: bx, y: by + h, w }); placed = true; }
        if (e > bx + w) { const x = Math.max(k.x, bx + w); next.push({ x, y: k.y, w: e - x }); }
      }
      sky = next.filter((k) => k.w > 1e-9);
    }
    return true;
  };
  let lo = 0.2, hi = 2.5; for (let i = 0; i < 18; i++) { const m = (lo + hi) / 2; if (fit(m)) lo = m; else hi = m; } let bestS = lo, bestK = 0;
  // Try a few packing orders and keep the roomiest.
  const sorts: ((b: (typeof boxes)[0]) => number)[] = [(b) => Math.min(b.w, b.h), (b) => Math.max(b.w, b.h), (b) => b.w * b.h, (b) => b.w + b.h]; const flat = boxes.map((b) => b.rot);
  for (let k = 1; k < 8; k++) {
    boxes.forEach((b, i) => (b.rot = flat[i] !== k > 3)); order.sort((a, b) => sorts[k & 3](b) - sorts[k & 3](a));
    if (!fit(bestS * 1.002)) continue; lo = bestS; hi = bestS * 1.6; for (let i = 0; i < 12; i++) { const m = (lo + hi) / 2; if (fit(m)) lo = m; else hi = m; } bestS = lo; bestK = k;
  }
  boxes.forEach((b, i) => (b.rot = flat[i] !== bestK > 3)); order.sort((a, b) => sorts[bestK & 3](b) - sorts[bestK & 3](a)); lo = bestS; fit(lo);
  const uv = new Float32Array(raw.length);
  for (const b of boxes) for (let i = b.first; i < b.last; i++) {
    const a = (raw[i * 2] - b.x0) * lo, c = (raw[i * 2 + 1] - b.y0) * lo;
    uv[i * 2] = b.px + pad / 2 + (b.rot ? c : a); uv[i * 2 + 1] = b.py + pad / 2 + (b.rot ? a : c);
  }
  return { weld: new Uint32Array(weld), uv, index, charts: boxes.length };
}

/* ---------- texel map ---------- */
export interface TexelMap { size: number; pos: Float32Array; nrm: Float32Array; overlaps: number; covered: number }
/**
 * Rest position and normal for every texel of the paint texture. Gutters extrapolate their chart
 * and everything else copies its nearest chart, so filtering and mipmaps never see unpainted gaps.
 */
export function texelMap(size: number): TexelMap {
  const m = bodyMesh(), pos = new Float32Array(size * size * 3), nrm = new Float32Array(size * size * 3), dist = new Float32Array(size * size).fill(1e9);
  const G = 2.6; let overlaps = 0, covered = 0;
  for (let t = 0; t < m.index.length; t += 3) {
    const a = m.index[t], b = m.index[t + 1], c = m.index[t + 2], A = m.weld[a] * 3, B = m.weld[b] * 3, C = m.weld[c] * 3;
    const ax = m.uv[a * 2] * size - 0.5, ay = m.uv[a * 2 + 1] * size - 0.5, bx = m.uv[b * 2] * size - 0.5, by = m.uv[b * 2 + 1] * size - 0.5, cx = m.uv[c * 2] * size - 0.5, cy = m.uv[c * 2 + 1] * size - 0.5;
    const area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax); if (Math.abs(area) < 1e-6) continue;
    const seg = (px: number, py: number, x0: number, y0: number, x1: number, y1: number) => { const dx = x1 - x0, dy = y1 - y0, h = sat(((px - x0) * dx + (py - y0) * dy) / (dx * dx + dy * dy || 1)); const ex = px - x0 - dx * h, ey = py - y0 - dy * h; return sqrt(ex * ex + ey * ey); };
    for (let y = Math.max(0, Math.ceil(Math.min(ay, by, cy) - G)); y <= Math.min(size - 1, Math.max(ay, by, cy) + G); y++) for (let x = Math.max(0, Math.ceil(Math.min(ax, bx, cx) - G)); x <= Math.min(size - 1, Math.max(ax, bx, cx) + G); x++) {
      const v = ((x - ax) * (cy - ay) - (y - ay) * (cx - ax)) / area, w = ((bx - ax) * (y - ay) - (by - ay) * (x - ax)) / area, u = 1 - v - w, i = y * size + x;
      const inside = u >= 0 && v >= 0 && w >= 0;
      const d = inside ? 0 : Math.min(seg(x, y, ax, ay, bx, by), seg(x, y, bx, by, cx, cy), seg(x, y, cx, cy, ax, ay));
      if (inside) { if (dist[i] === 0 && u > 1e-3 && v > 1e-3 && w > 1e-3) overlaps++; else covered++; }
      if (d > G || d >= dist[i]) continue;
      dist[i] = d; let nx = 0, ny = 0, nz = 0; const o = i * 3;
      for (let q = 0; q < 3; q++) pos[o + q] = m.wPos[A + q] * u + m.wPos[B + q] * v + m.wPos[C + q] * w;
      nx = m.wNrm[A] * u + m.wNrm[B] * v + m.wNrm[C] * w; ny = m.wNrm[A + 1] * u + m.wNrm[B + 1] * v + m.wNrm[C + 1] * w; nz = m.wNrm[A + 2] * u + m.wNrm[B + 2] * v + m.wNrm[C + 2] * w;
      const l = 1 / (sqrt(nx * nx + ny * ny + nz * nz) || 1); nrm[o] = nx * l; nrm[o + 1] = ny * l; nrm[o + 2] = nz * l;
    }
  }
  const q = new Int32Array(size * size); let tail = 0;
  for (let i = 0; i < q.length; i++) if (dist[i] < 1e8) q[tail++] = i;
  for (let h = 0; h < tail; h++) {
    const i = q[h], x = i % size;
    for (const j of [x > 0 ? i - 1 : -1, x < size - 1 ? i + 1 : -1, i - size, i + size]) if (j >= 0 && j < q.length && dist[j] > 1e8) {
      dist[j] = 0; q[tail++] = j; for (let k = 0; k < 3; k++) { pos[j * 3 + k] = pos[i * 3 + k]; nrm[j * 3 + k] = nrm[i * 3 + k]; }
    }
  }
  return { size, pos, nrm, overlaps, covered };
}
export { JOINT };
