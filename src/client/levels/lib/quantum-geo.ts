import * as THREE from 'three';

/** Growable indexed mesh with normal, colour, uv and one free vec4. */
export class Builder {
  pos: number[] = []; nor: number[] = []; col: number[] = []; uv: number[] = []; aux: number[] = []; idx: number[] = [];
  get count() { return this.pos.length / 3; }
  geometry(withAux = false): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry(); const f = (a: number[], n: number) => new THREE.BufferAttribute(new Float32Array(a), n);
    g.setAttribute('position', f(this.pos, 3)); g.setAttribute('normal', f(this.nor, 3)); g.setAttribute('color', f(this.col, 3)); g.setAttribute('uv', f(this.uv, 2));
    if (withAux) g.setAttribute('aAux', f(this.aux, 4));
    g.setIndex(new THREE.BufferAttribute(new Uint32Array(this.idx), 1)); g.computeBoundingSphere(); return g;
  }
  /** Sweeps a superellipse (half sizes w across, t thick, exponent e: 2 round .. 5 slab) along a path. */
  sweep(path: Knot[], segs: number) {
    const n = path.length, T = new THREE.Vector3(), N = new THREE.Vector3(), B = new THREE.Vector3(), P = new THREE.Vector3(), M = new THREE.Vector3();
    const base = this.count; let len = 0;
    const ring = (k: Knot, s: number, dome: number) => {
      const e = k.e ?? 2;
      for (let j = 0; j <= segs; j++) {
        const a = (j / segs) * Math.PI * 2, c = Math.cos(a), si = Math.sin(a);
        const x = Math.sign(c) * Math.abs(c) ** (2 / e), y = Math.sign(si) * Math.abs(si) ** (2 / e);
        P.copy(k.p).addScaledVector(B, x * k.w * s).addScaledVector(N, y * k.t * s).addScaledVector(T, dome * Math.min(k.w, k.t));
        M.set(0, 0, 0).addScaledVector(B, (Math.sign(x) * Math.abs(x) ** (e - 1)) / k.w).addScaledVector(N, (Math.sign(y) * Math.abs(y) ** (e - 1)) / k.t).normalize().multiplyScalar(Math.max(0.02, s)).addScaledVector(T, dome).normalize();
        this.pos.push(P.x, P.y, P.z); this.nor.push(M.x, M.y, M.z); this.col.push(k.c.r, k.c.g, k.c.b); this.uv.push(len, j / segs); this.aux.push(k.a ?? 0, 0, 0, 0);
      }
    };
    const frame = (i: number) => {
      T.copy(path[Math.min(n - 1, i + 1)].p).sub(path[Math.max(0, i - 1)].p).normalize(); N.copy(path[i].n).addScaledVector(T, -path[i].n.dot(T)).normalize(); B.crossVectors(T, N);
    };
    frame(0); for (const q of [0.05, 0.6, 0.9]) ring(path[0], q, -Math.sqrt(1 - q * q));
    for (let i = 0; i < n; i++) { if (i) len += path[i].p.distanceTo(path[i - 1].p); frame(i); ring(path[i], 1, 0); }
    frame(n - 1); for (const q of [0.9, 0.6, 0.05]) ring(path[n - 1], q, Math.sqrt(1 - q * q));
    const rows = n + 6, w = segs + 1;
    for (let i = 0; i < rows - 1; i++) for (let j = 0; j < segs; j++) { const a = base + i * w + j; this.idx.push(a, a + w, a + 1, a + 1, a + w, a + w + 1); }
  }
}
export interface Knot { p: THREE.Vector3; n: THREE.Vector3; w: number; t: number; c: THREE.Color; e?: number; a?: number }

/** Smooth curve through points as sweep knots with a rotation-minimising frame. */
export function curveKnots(pts: THREE.Vector3[], count: number, fn: (u: number) => { r: number; c: THREE.Color; a?: number }): Knot[] {
  const cv = new THREE.CatmullRomCurve3(pts, false, 'centripetal'); const out: Knot[] = []; const N = new THREE.Vector3(0, 1, 0.01).normalize();
  for (let i = 0; i < count; i++) {
    const u = i / (count - 1), T = cv.getTangent(u); N.addScaledVector(T, -N.dot(T)); if (N.lengthSq() < 1e-4) N.set(1, 0, 0).addScaledVector(T, -T.x); N.normalize();
    const f = fn(u); out.push({ p: cv.getPoint(u), n: N.clone(), w: f.r, t: f.r, c: f.c, a: f.a });
  }
  return out;
}

/** XZ grid with even spacing inside `inner` and stretching cells out to `outer`; y = fn(x,z). */
export function warpGrid(inner: number, outer: number, spacing: number, outerCells: number, fn: (x: number, z: number, c: THREE.Color) => number): THREE.BufferGeometry {
  const xs: number[] = []; const nIn = Math.round(inner / spacing);
  // geometric growth from `spacing` that lands on `outer`
  let lo = 1, hi = 3; for (let k = 0; k < 50; k++) { const g = (lo + hi) / 2; let s = 0, w = spacing; for (let i = 0; i < outerCells; i++) { w *= g; s += w; } if (s > outer - inner) hi = g; else lo = g; }
  for (let i = 0; i <= nIn; i++) xs.push((i / nIn) * inner); { let w = spacing, x = inner; for (let i = 0; i < outerCells; i++) { w *= lo; x += w; xs.push(x); } }
  const ax = [...xs.slice(1).reverse().map((v) => -v), ...xs]; const n = ax.length;
  const pos = new Float32Array(n * n * 3), col = new Float32Array(n * n * 3), idx = new Uint32Array((n - 1) * (n - 1) * 6); const c = new THREE.Color();
  for (let j = 0, k = 0; j < n; j++) for (let i = 0; i < n; i++, k += 3) { pos[k] = ax[i]; pos[k + 2] = ax[j]; pos[k + 1] = fn(ax[i], ax[j], c); col[k] = c.r; col[k + 1] = c.g; col[k + 2] = c.b; }
  let q = 0; for (let j = 0; j < n - 1; j++) for (let i = 0; i < n - 1; i++) {
    const a = j * n + i, b = a + 1, d = a + n, e = d + 1;
    // split along the flatter diagonal so creases stay clean
    if (Math.abs(pos[a * 3 + 1] - pos[e * 3 + 1]) < Math.abs(pos[b * 3 + 1] - pos[d * 3 + 1])) idx.set([a, d, e, a, e, b], q); else idx.set([a, d, b, b, d, e], q); q += 6;
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.setIndex(new THREE.BufferAttribute(idx, 1)); g.computeVertexNormals(); return g;
}

/** Slightly blurred height lookup, for the camera's focus point. */
export function softHeight(fn: (x: number, z: number) => number, half = 14, step = 0.5): (x: number, z: number) => number {
  const n = Math.round((2 * half) / step) + 1; let a = new Float32Array(n * n);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) a[j * n + i] = fn(i * step - half, j * step - half);
  for (let p = 0; p < 2; p++) { const b = new Float32Array(a); for (let j = 1; j < n - 1; j++) for (let i = 1; i < n - 1; i++) { let s = 0; for (let v = -1; v <= 1; v++) for (let u = -1; u <= 1; u++) s += a[(j + v) * n + i + u] * (u ? 1 : 2) * (v ? 1 : 2); b[j * n + i] = s / 16; } a = b; }
  return (x, z) => { const u = Math.min(n - 1.001, Math.max(0, (x + half) / step)), v = Math.min(n - 1.001, Math.max(0, (z + half) / step)), i = u | 0, j = v | 0; const sm = (t: number) => t * t * (3 - 2 * t); const f = sm(u - i), g = sm(v - j);
    return (a[j * n + i] * (1 - f) + a[j * n + i + 1] * f) * (1 - g) + (a[(j + 1) * n + i] * (1 - f) + a[(j + 1) * n + i + 1] * f) * g; };
}

/* ---------- fused electron-density surfaces ---------- */
export interface Atom { p: THREE.Vector3; r: number; c: THREE.Color; glow?: number }
export interface Bond { a: number; b: number; r: number }
/**
 * Isosurface of smoothly fused atoms and bonds (naive surface nets, then one exact projection step).
 * aAux = (field phase for density contours, glow, distance along nearest atom shell, 0).
 */
export function densitySurface(atoms: Atom[], bonds: Bond[], cell: number, k: number, wave = 0): THREE.BufferGeometry {
  const prims = [...atoms.map((a) => ({ a: a.p, b: a.p, r: a.r, ca: a.c, cb: a.c, ga: a.glow ?? 0, gb: a.glow ?? 0, atom: true })),
    ...bonds.map((b) => ({ a: atoms[b.a].p, b: atoms[b.b].p, r: b.r, ca: atoms[b.a].c, cb: atoms[b.b].c, ga: atoms[b.a].glow ?? 0, gb: atoms[b.b].glow ?? 0, atom: false }))];
  const box = new THREE.Box3(); for (const a of atoms) { box.expandByPoint(a.p.clone().addScalar(a.r + 2 * cell + k)); box.expandByPoint(a.p.clone().addScalar(-a.r - 2 * cell - k)); }
  const nx = Math.ceil((box.max.x - box.min.x) / cell) + 1, ny = Math.ceil((box.max.y - box.min.y) / cell) + 1, nz = Math.ceil((box.max.z - box.min.z) / cell) + 1;
  const F = new Float32Array(nx * ny * nz); const o = box.min; const reach = k * 5;
  for (const p of prims) {
    const lo = p.a.clone().min(p.b).subScalar(p.r + reach).sub(o).divideScalar(cell).floor(), hi = p.a.clone().max(p.b).addScalar(p.r + reach).sub(o).divideScalar(cell).ceil();
    const dx = p.b.x - p.a.x, dy = p.b.y - p.a.y, dz = p.b.z - p.a.z, L = dx * dx + dy * dy + dz * dz;
    for (let z = Math.max(0, lo.z); z <= Math.min(nz - 1, hi.z); z++) for (let y = Math.max(0, lo.y); y <= Math.min(ny - 1, hi.y); y++) for (let x = Math.max(0, lo.x); x <= Math.min(nx - 1, hi.x); x++) {
      const px = o.x + x * cell - p.a.x, py = o.y + y * cell - p.a.y, pz = o.z + z * cell - p.a.z; const t = L > 0 ? Math.min(1, Math.max(0, (px * dx + py * dy + pz * dz) / L)) : 0;
      const d = Math.hypot(px - dx * t, py - dy * t, pz - dz * t) - p.r; if (d < reach) F[(z * ny + y) * nx + x] += Math.exp(-Math.max(d, -k * 20) / k);
    }
  }
  const pos: number[] = [], idx: number[] = []; const id = new Int32Array(F.length).fill(-1); const at = (x: number, y: number, z: number) => (z * ny + y) * nx + x;
  const val = (i: number) => -k * Math.log(F[i] + 1e-9);
  for (let z = 0; z < nz - 1; z++) for (let y = 0; y < ny - 1; y++) for (let x = 0; x < nx - 1; x++) {
    let m = 0; const i0 = at(x, y, z); for (let c = 0; c < 8; c++) if (F[i0 + (c & 1) + ((c >> 1) & 1) * nx + (c >> 2) * nx * ny] > 1) m |= 1 << c;
    if (m === 0 || m === 255) continue;
    let sx = 0, sy = 0, sz = 0, n = 0;
    for (let c = 0; c < 8; c++) for (let ax = 0; ax < 3; ax++) { const b = 1 << ax; if (c & b) continue; const e = c | b; if (((m >> c) & 1) === ((m >> e) & 1)) continue;
      const v0 = val(i0 + (c & 1) + ((c >> 1) & 1) * nx + (c >> 2) * nx * ny), v1 = val(i0 + (e & 1) + ((e >> 1) & 1) * nx + (e >> 2) * nx * ny), t = v0 / (v0 - v1);
      sx += (c & 1) + (ax === 0 ? t : 0); sy += ((c >> 1) & 1) + (ax === 1 ? t : 0); sz += (c >> 2) + (ax === 2 ? t : 0); n++; }
    id[i0] = pos.length / 3; pos.push(o.x + (x + sx / n) * cell, o.y + (y + sy / n) * cell, o.z + (z + sz / n) * cell);
  }
  const S = [1, nx, nx * ny];
  for (let z = 1; z < nz - 1; z++) for (let y = 1; y < ny - 1; y++) for (let x = 1; x < nx - 1; x++) {
    const i = at(x, y, z), s0 = F[i] > 1;
    for (let ax = 0; ax < 3; ax++) { if (s0 === F[i + S[ax]] > 1) continue; const u = S[(ax + 1) % 3], v = S[(ax + 2) % 3]; const a = id[i], b = id[i - u], c = id[i - u - v], d = id[i - v]; if (a < 0 || b < 0 || c < 0 || d < 0) continue; if (s0) idx.push(a, b, c, a, c, d); else idx.push(a, c, b, a, d, c); }
  }
  const far2 = prims.map((p) => (p.a.distanceTo(p.b) + p.r + Math.max(1.5, reach)) ** 2);
  const n = pos.length / 3; const nor = new Float32Array(n * 3), col = new Float32Array(n * 3), aux = new Float32Array(n * 4); const P = new Float32Array(pos);
  for (let i = 0; i < n; i++) for (let pass = 0; pass < 2; pass++) {
    const x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2]; let W = 0, gx = 0, gy = 0, gz = 0, cr = 0, cg = 0, cb = 0, cw = 1e-9, gl = 0, ph = 0, near = 9;
    for (let pi = 0; pi < prims.length; pi++) { const p = prims[pi];
      const dx = p.b.x - p.a.x, dy = p.b.y - p.a.y, dz = p.b.z - p.a.z, L = dx * dx + dy * dy + dz * dz; let qx = x - p.a.x, qy = y - p.a.y, qz = z - p.a.z;
      if (qx * qx + qy * qy + qz * qz > far2[pi]) continue;
      const t = L > 0 ? Math.min(1, Math.max(0, (qx * dx + qy * dy + qz * dz) / L)) : 0; qx -= dx * t; qy -= dy * t; qz -= dz * t; const l = Math.hypot(qx, qy, qz) + 1e-6, d = l - p.r;
      if (p.atom) { ph += Math.exp(-(l * l) / (p.r * p.r * 1.6)); near = Math.min(near, l / p.r); }
      if (d < reach) { const w = Math.exp(-d / k); W += w; gx += (w * qx) / l; gy += (w * qy) / l; gz += (w * qz) / l; }
      if (pass && d < 1.5) { const w = Math.exp(-d / (k * 0.45)) * (p.atom ? 1 : 0.6), s = t < 0.42 ? 0 : t > 0.58 ? 1 : (t - 0.42) / 0.16; cw += w; cr += w * (p.ca.r + (p.cb.r - p.ca.r) * s); cg += w * (p.ca.g + (p.cb.g - p.ca.g) * s); cb += w * (p.ca.b + (p.cb.b - p.ca.b) * s); gl += w * (p.ga + (p.gb - p.ga) * s); }
    }
    const g = Math.hypot(gx, gy, gz) + 1e-9; gx /= g; gy /= g; gz /= g;
    if (!pass) { const d = -k * Math.log(W + 1e-9); const s = Math.max(-cell * 0.5, Math.min(cell * 0.5, d)); P[i * 3] -= gx * s; P[i * 3 + 1] -= gy * s; P[i * 3 + 2] -= gz * s; continue; }
    let wv = 0; if (wave) { let dgx = 0, dgy = 0, dgz = 0; for (const a of atoms) { const X = x - a.p.x, Y = y - a.p.y, Z = z - a.p.z, l = Math.hypot(X, Y, Z); if (l > 7 || l < 1e-3) continue; const A = Math.exp(-l * 0.42) * 2.1, ph = l * 7.6, s = (-A * 7.6 * Math.sin(ph)) / l; wv += A * Math.cos(ph); dgx += s * X; dgy += s * Y; dgz += s * Z; }
      const D = dgx * gx + dgy * gy + dgz * gz; dgx -= D * gx; dgy -= D * gy; dgz -= D * gz; P[i * 3] += gx * wv * wave; P[i * 3 + 1] += gy * wv * wave; P[i * 3 + 2] += gz * wv * wave; gx -= dgx * wave; gy -= dgy * wave; gz -= dgz * wave; const q = Math.hypot(gx, gy, gz); gx /= q; gy /= q; gz /= q; }
    nor.set([gx, gy, gz], i * 3); col.set([cr / cw, cg / cw, cb / cw], i * 3); aux.set([ph, gl / cw, near, wv], i * 4);
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.setAttribute('aAux', new THREE.BufferAttribute(aux, 4)); g.setIndex(idx); g.computeBoundingSphere(); return g;
}
/** Same geometry in another palette: recolours by an atom list with identical positions. */
export function ico(detail: number) { return new THREE.IcosahedronGeometry(1, detail); }
/** Welded icosphere data: unit positions and indices. */
export function sphereMesh(detail: number): { p: Float32Array; idx: number[] } {
  const g = new THREE.IcosahedronGeometry(1, detail), a = g.attributes.position.array as Float32Array; const map = new Map<string, number>(); const p: number[] = [], idx: number[] = [];
  for (let i = 0; i < a.length; i += 3) { const key = `${Math.round(a[i] * 1e4)},${Math.round(a[i + 1] * 1e4)},${Math.round(a[i + 2] * 1e4)}`; let k = map.get(key); if (k === undefined) { k = p.length / 3; map.set(key, k); p.push(a[i], a[i + 1], a[i + 2]); } idx.push(k); }
  g.dispose(); return { p: new Float32Array(p), idx };
}

/** The part of a unit sphere the game's fixed camera (and its lamp) can see. */
export function viewCap(detail: number): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(1, detail), a = g.attributes.position.array as Float32Array, out: number[] = []; const v = [0.2818, 0.809, 0.5158];
  for (let i = 0; i < a.length; i += 9) { const d = (a[i] + a[i + 3] + a[i + 6]) * v[0] + (a[i + 1] + a[i + 4] + a[i + 7]) * v[1] + (a[i + 2] + a[i + 5] + a[i + 8]) * v[2]; if (d > -1.35) for (let k = 0; k < 9; k++) out.push(a[i + k]); }
  g.dispose(); const o = new THREE.BufferGeometry(), f = new Float32Array(out); o.setAttribute('position', new THREE.BufferAttribute(f, 3)); o.setAttribute('normal', new THREE.BufferAttribute(f, 3)); o.computeBoundingSphere(); return o;
}
export interface Ball { p: THREE.Vector3; r: number; c: THREE.Color }
/** Exact, cheap raycasting against a heap of spheres. */
export class BallPick extends THREE.Object3D {
  constructor(private balls: Ball[]) { super(); this.visible = false; }
  override raycast(rc: THREE.Raycaster, hits: THREE.Intersection[]) {
    const o = rc.ray.origin, d = rc.ray.direction; let best = Infinity, b: Ball | null = null;
    for (const s of this.balls) { const x = o.x - s.p.x, y = o.y - s.p.y, z = o.z - s.p.z, k = x * d.x + y * d.y + z * d.z, q = k * k - (x * x + y * y + z * z - s.r * s.r); if (q < 0) continue; const t = -k - Math.sqrt(q); if (t > rc.near && t < rc.far && t < best) { best = t; b = s; } }
    if (!b) return; const point = rc.ray.at(best, new THREE.Vector3()); hits.push({ distance: best, point, object: this, face: { a: 0, b: 0, c: 0, materialIndex: 0, normal: point.clone().sub(b.p).divideScalar(b.r) } });
  }
}
/** Disc of rings and spokes out to a wandering edge radius; y = fn(x,z). `pow` > 1 crowds rings towards the middle. */
export function rimmedDisc(edge: (a: number) => number, spokes: number, rings: number, fn: (x: number, z: number, c: THREE.Color) => number, pow = 1, down = 0): THREE.BufferGeometry {
  const pos: number[] = [], col: number[] = [], idx: number[] = [], c = new THREE.Color(), w = spokes + 1, n = rings + (down ? 1 : 0);
  for (let i = 0; i <= n; i++) for (let j = 0; j <= spokes; j++) { const a = ((j % spokes) / spokes) * Math.PI * 2, r = edge(a) * Math.min(1, i / rings) ** pow, x = Math.cos(a) * r, z = Math.sin(a) * r; pos.push(x, fn(x, z, c) - (i > rings ? down : 0), z); col.push(c.r, c.g, c.b); }
  for (let i = 0; i < n; i++) for (let j = 0; j < spokes; j++) { const a = i * w + j; idx.push(a, a + 1, a + w, a + 1, a + w + 1, a + w); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(idx); g.computeVertexNormals();
  const N = g.attributes.normal; for (let i = 0; i <= n; i++) { const a = i * w, b = a + spokes, x = N.getX(a) + N.getX(b), y = N.getY(a) + N.getY(b), z = N.getZ(a) + N.getZ(b), l = Math.hypot(x, y, z) || 1; N.setXYZ(a, x / l, y / l, z / l); N.setXYZ(b, x / l, y / l, z / l); }
  for (let j = 0; j <= spokes; j++) N.setXYZ(j, 0, 1, 0); return g;
}
