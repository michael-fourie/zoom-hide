/** CPU paint: brushes rasterised in rest-pose object space into an sRGB texture. No DOM or GL, fully deterministic. */
import type { StrokeData } from '../../shared/protocol';
import type { Brush } from './types';
import { sdf, sdfNormal, texelMap, type TexelMap } from './body';
import { decodeStroke, POS_SCALE, quantise, StrokeWriter, toSrgbByte, type Stroke, type StrokeHead } from './stroke';

const sat = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
const sstep = (a: number, b: number, x: number) => { const t = sat((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const hash = (x: number, y: number, z: number, s: number) => {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 1440662683) ^ Math.imul(s + 1, 1274126177);
  h = Math.imul(h ^ (h >>> 15), 2246822519); h = Math.imul(h ^ (h >>> 13), 3266489917); return (h ^ (h >>> 16)) >>> 0;
};

/* ---------- texels binned by rest position, shared by all characters ---------- */
const CELL = 0.05, GX = 24, GY = 24, GZ = 12, X0 = -0.6, Y0 = -0.1, Z0 = -0.3;
interface Bins { map: TexelMap; start: Uint32Array; list: Uint32Array }
const binCache = new Map<number, Bins>();
const cellOf = (v: number, o: number, n: number) => Math.max(0, Math.min(n - 1, Math.floor((v - o) / CELL)));
function bins(size: number): Bins {
  const have = binCache.get(size); if (have) return have;
  const map = texelMap(size), n = size * size, cell = new Uint16Array(n), start = new Uint32Array(GX * GY * GZ + 1), list = new Uint32Array(n);
  for (let i = 0; i < n; i++) { cell[i] = cellOf(map.pos[i * 3], X0, GX) + GX * (cellOf(map.pos[i * 3 + 1], Y0, GY) + GY * cellOf(map.pos[i * 3 + 2], Z0, GZ)); start[cell[i] + 1]++; }
  for (let c = 0; c < GX * GY * GZ; c++) start[c + 1] += start[c];
  const at = start.slice(); for (let i = 0; i < n; i++) list[at[cell[i]]++] = i;
  const b = { map, start, list }; binCache.set(size, b); return b;
}

const EYES = [[0.05, 0.862], [-0.05, 0.862]] as const;
const blanks = new Map<number, Uint8Array>();
/** The unpainted skin: matte white with two small dark eyes. */
function blank(size: number): Uint8Array {
  const have = blanks.get(size); if (have) return have;
  const { pos } = bins(size).map, d = new Uint8Array(size * size * 4), w = 236, aa = 0.9 / (size * 0.8);
  for (let i = 0; i < size * size; i++) {
    let c = w; const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
    if (z > 0.05 && y > 0.8 && y < 0.93) for (const [ex, ey] of EYES) {
      const dx = (x - ex) / 0.0155, dy = (y - ey) / 0.022, r = Math.sqrt(dx * dx + dy * dy), gx = x - ex - 0.005, gy = y - ey - 0.008;
      c += (26 - c) * sstep(1 + aa / 0.018, 1 - aa / 0.018, r);
      c += (245 - c) * sstep(0.0048 + aa, 0.0048 - aa, Math.sqrt(gx * gx + gy * gy)) * (r < 1 ? 1 : 0);
    }
    d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = Math.round(c); d[i * 4 + 3] = 255;
  }
  blanks.set(size, d); return d;
}

const EVERY = 24, KEEP = 3, PATCH_BYTES = 3 << 20;

export class Painter {
  readonly data: Uint8Array;
  readonly strokes: StrokeData[] = [];
  /** Rows changed since the consumer last cleared it. */
  dirty = { lo: 0, hi: 0 };
  private bins: Bins; private mask: Float32Array; private base: Uint8Array; private touched: Uint32Array; private nTouched = 0;
  private checks: { n: number; data: Uint8Array }[] = [];
  /** What recent strokes covered up, newest last: makes undo instant. */
  private patches: { n: number; at: Uint32Array | null; old: Uint8Array }[] = []; private patchBytes = 0;
  private live: { w: StrokeWriter; h: StrokeHead; last: number[] | null; arc: number; full: boolean } | null = null;
  /** Called with a finished piece when one gesture outgrows a single message. Without it the gesture simply stops there. */
  onChunk: ((s: StrokeData) => void) | null = null;

  constructor(readonly size: number) {
    this.bins = bins(size); this.data = blank(size).slice(); const n = size * size;
    this.mask = new Float32Array(n); this.base = new Uint8Array(n * 4); this.touched = new Uint32Array(n); this.dirty.hi = size;
  }
  get count() { return this.strokes.length; }

  /* --- drawing by hand --- */
  begin(brush: Brush, x: number, y: number, z: number) {
    this.end();
    const p = [quantise(x), quantise(y), quantise(z)];
    const w = new StrokeWriter({ kind: brush.kind, color: brush.color.map(toSrgbByte) as [number, number, number], radius: brush.radius, opacity: brush.opacity, seed: hash(p[0], p[1], p[2], this.count) & 65535 });
    this.live = { w, h: w.head, last: null, arc: 0, full: false };
    if (brush.kind === 'fill') this.fill(w.head, true); else this.point(p);
  }
  extend(x: number, y: number, z: number) {
    const l = this.live; if (!l || l.full || l.h.kind === 'fill' || !l.last) return;
    const p = [quantise(x), quantise(y), quantise(z)], dx = p[0] - l.last[0], dy = p[1] - l.last[1], dz = p[2] - l.last[2];
    if (Math.sqrt(dx * dx + dy * dy + dz * dz) < Math.max(3, l.h.radius * POS_SCALE * 0.12)) return;
    this.point(p);
  }
  private point(p: number[]) {
    const l = this.live!; const brk = !l.last || jumps(l.last, p);
    if (!l.w.add(p[0], p[1], p[2], brk)) {
      if (!this.onChunk) { l.full = true; return; }
      const { h, last } = l, s = this.end()!; this.onChunk(s);
      const w = new StrokeWriter({ ...h, radius: h.radius }); w.add(last![0], last![1], last![2], true); w.add(p[0], p[1], p[2], brk);
      this.live = { w, h: w.head, last, arc: 0, full: false }; this.stamp(w.head, last!, last!, 0);
      if (brk) this.stamp(w.head, p, p, 0); else this.live.arc = this.stamp(w.head, last!, p, 0);
      this.live.last = p; return;
    }
    l.arc = brk ? this.stamp(l.h, p, p, 0) : this.stamp(l.h, l.last!, p, l.arc); l.last = p;
  }
  end(): StrokeData | null {
    const l = this.live; if (!l) return null; this.live = null; this.lift(true); const s = l.w.finish(); this.push(s); return s;
  }

  /* --- replay --- */
  add(s: StrokeData) { this.end(); this.raster(s, true); this.push(s); }
  private raster(s: StrokeData, keep = false) {
    const k = decodeStroke(s); if (!k) return;
    if (k.kind === 'fill') this.fill(k, keep); else this.path(k);
    this.lift(keep);
  }
  private path(k: Stroke) {
    let last: number[] | null = null, arc = 0;
    for (let i = 0; i < k.brk.length; i++) { const p = [k.pts[i * 3], k.pts[i * 3 + 1], k.pts[i * 3 + 2]]; arc = k.brk[i] || !last ? this.stamp(k, p, p, 0) : this.stamp(k, last, p, arc); last = p; }
  }
  private push(s: StrokeData) {
    this.strokes.push(s); if (this.count % EVERY) return;
    this.checks.push({ n: this.count, data: this.data.slice() }); if (this.checks.length > KEEP) this.checks.shift();
  }
  undo() {
    this.end(); if (!this.count) return; const n = this.count - 1; let p = this.patches[this.patches.length - 1];
    if (!p || p.n !== n) { if (decodeStroke(this.strokes[n])) return this.rewind(n); p = { n, at: new Uint32Array(0), old: new Uint8Array(0) }; } else { this.patches.pop(); this.patchBytes -= p.old.length * 2; }
    if (!p.at) { this.data.set(p.old); this.dirty = { lo: 0, hi: this.size }; }
    else for (let i = 0; i < p.at.length; i++) { const j = p.at[i] * 4; this.data[j] = p.old[i * 3]; this.data[j + 1] = p.old[i * 3 + 1]; this.data[j + 2] = p.old[i * 3 + 2]; }
    if (p.at?.length) this.dirty = { lo: 0, hi: this.size };
    this.strokes.length = n; while (this.checks.length && this.checks[this.checks.length - 1].n > n) this.checks.pop();
  }
  clear() { this.end(); this.rewind(0); }
  set(all: StrokeData[]) {
    this.end(); let same = 0; while (same < all.length && same < this.count && all[same] === this.strokes[same]) same++;
    if (same < this.count) this.rewind(same); for (let i = same; i < all.length; i++) this.add(all[i]);
  }
  /** Back to the first n strokes. */
  private rewind(n: number) {
    while (this.checks.length && this.checks[this.checks.length - 1].n > n) this.checks.pop();
    while (this.patches.length && this.patches[this.patches.length - 1].n >= n) this.patchBytes -= this.patches.pop()!.old.length * 2;
    const c = this.checks[this.checks.length - 1]; let from = c ? c.n : 0;
    this.data.set(c ? c.data : blank(this.size)); this.dirty = { lo: 0, hi: this.size };
    // An opaque fill hides everything before it.
    for (let i = n - 1; i >= from; i--) { const k = decodeStroke(this.strokes[i].slice(0, 12)); if (k?.kind === 'fill' && k.opacity === 1) { from = i; break; } }
    for (let i = from; i < n; i++) this.raster(this.strokes[i]);
    this.strokes.length = n;
  }

  /* --- rasteriser --- */
  private patch(at: Uint32Array | null, old: Uint8Array) {
    this.patches.push({ n: this.count, at, old }); this.patchBytes += old.length * 2; while (this.patchBytes > PATCH_BYTES && this.patches.length > 1) this.patchBytes -= this.patches.shift()!.old.length * 2;
  }
  private lift(keep = false) {
    if (keep && this.nTouched) {
      const at = this.touched.slice(0, this.nTouched), old = new Uint8Array(at.length * 3);
      for (let i = 0; i < at.length; i++) { const j = at[i] * 4; old[i * 3] = this.base[j]; old[i * 3 + 1] = this.base[j + 1]; old[i * 3 + 2] = this.base[j + 2]; } this.patch(at, old);
    }
    for (let i = 0; i < this.nTouched; i++) this.mask[this.touched[i]] = 0; this.nTouched = 0; }
  private fill(h: StrokeHead, keep = false) {
    if (keep) this.patch(null, this.data.slice()); const d = this.data, o = h.opacity; for (let i = 0; i < d.length; i += 4) for (let c = 0; c < 3; c++) d[i + c] = Math.round(d[i + c] + (h.color[c] - d[i + c]) * o);
    this.dirty = { lo: 0, hi: this.size };
  }
  /**
   * One segment of a stroke, a..b on the lattice. Coverage takes the strongest value within a stroke, so results do not
   * depend on point spacing. Returns the arc length at b (streaks vary along it).
   */
  private stamp(h: StrokeHead, a: number[], b: number[], arc: number): number {
    const S = 1 / POS_SCALE, r = h.radius, ax = a[0] * S, ay = a[1] * S, az = a[2] * S, bx = b[0] * S - ax, by = b[1] * S - ay, bz = b[2] * S - az;
    const L2 = bx * bx + by * by + bz * bz, L = Math.sqrt(L2), inv = L2 > 0 ? 1 / L2 : 0, N = [0, 0, 0, 0, 0, 0];
    sdfNormal(ax, ay, az, N, 0); sdfNormal(ax + bx, ay + by, az + bz, N, 3);
    // Sideways across the stroke, for bristles.
    let sx = 0, sy = 0, sz = 0; if (L > 0) { sx = N[1] * bz - N[2] * by; sy = N[2] * bx - N[0] * bz; sz = N[0] * by - N[1] * bx; } else { sx = N[1]; sy = -N[0]; if (sx * sx + sy * sy < 0.01) sx = 1; }
    const sl = 1 / (Math.sqrt(sx * sx + sy * sy + sz * sz) || 1); sx *= sl; sy *= sl; sz *= sl;
    const { map: { pos, nrm }, start, list } = this.bins, { mask, base, data, touched, size } = this, [cr, cg, cb] = h.color, kind = h.kind, op = h.opacity, seed = h.seed;
    const inner = kind === 'soft' ? 0 : 0.86 * r, dot = Math.max(0.01, r * 0.17), wrap = r > 0.08 ? -0.15 : 0.05; const full = op - 1e-6; let lo = this.dirty.lo, hi = this.dirty.hi; if (lo >= hi) { lo = size; hi = 0; }
    const c0 = cellOf(Math.min(ax, ax + bx) - r, X0, GX), c1 = cellOf(Math.max(ax, ax + bx) + r, X0, GX), d0 = cellOf(Math.min(ay, ay + by) - r, Y0, GY), d1 = cellOf(Math.max(ay, ay + by) + r, Y0, GY), e0 = cellOf(Math.min(az, az + bz) - r, Z0, GZ), e1 = cellOf(Math.max(az, az + bz) + r, Z0, GZ);
    const reach = r + CELL * 0.87;
    for (let e = e0; e <= e1; e++) for (let d = d0; d <= d1; d++) for (let c = c0; c <= c1; c++) {
      const cell = c + GX * (d + GY * e), q0 = start[cell], q1 = start[cell + 1]; if (q0 === q1) continue;
      { const x = X0 + (c + 0.5) * CELL - ax, y = Y0 + (d + 0.5) * CELL - ay, z = Z0 + (e + 0.5) * CELL - az, t = sat((x * bx + y * by + z * bz) * inv), u = x - bx * t, v = y - by * t, w = z - bz * t; if (u * u + v * v + w * w > reach * reach) continue; }
      for (let q = q0; q < q1; q++) {
        const i = list[q]; if (mask[i] >= full) continue; const o = i * 3, px = pos[o] - ax, py = pos[o + 1] - ay, pz = pos[o + 2] - az, t = sat((px * bx + py * by + pz * bz) * inv);
        const u = px - bx * t, v = py - by * t, w = pz - bz * t, dd = u * u + v * v + w * w; if (dd >= r * r) continue;
        const dist = Math.sqrt(dd);
        // Same side of the limb only.
        const f = nrm[o] * (N[0] + (N[3] - N[0]) * t) + nrm[o + 1] * (N[1] + (N[4] - N[1]) * t) + nrm[o + 2] * (N[2] + (N[5] - N[2]) * t); if (f <= wrap) continue;
        let m = f < 0.35 ? sstep(wrap, 0.35, f) : 1;
        if (kind === 'soft') { const g = 1 - dd / (r * r); m *= g * g * (3 - 2 * g); }
        else if (kind === 'hard') m *= 1 - sstep(inner, r, dist);
        else if (kind === 'speckle') {
          const x = pos[o] / dot, y = pos[o + 1] / dot, z = pos[o + 2] / dot, X = 0.36 * x + 0.48 * y - 0.8 * z, Y = 0.6 * y - 0.8 * x, Z = 0.48 * x + 0.64 * y + 0.6 * z, // a tilted lattice hides its rows
            fx = Math.floor(X), fy = Math.floor(Y), fz = Math.floor(Z), k = hash(fx, fy, fz, seed);
          const rad = 0.2 + 0.24 * ((k & 255) / 255), room = 0.5 - rad, X1 = X - fx - 0.5 - (((k >> 8) & 63) / 31.5 - 1) * room, Y1 = Y - fy - 0.5 - (((k >> 14) & 63) / 31.5 - 1) * room, Z1 = Z - fz - 0.5 - (((k >> 20) & 63) / 31.5 - 1) * room;
          const edge = 1 - dist / r; if ((k >>> 26) / 63 > 0.25 + edge * 1.1) continue;
          m *= 1 - sstep(rad * 0.7, rad, Math.sqrt(X1 * X1 + Y1 * Y1 + Z1 * Z1));
        } else {
          m *= 1 - sstep(0.7 * r, r, dist); if (m * op <= mask[i]) continue; const side = (u * sx + v * sy + w * sz) / r, s = arc + L * t;
          const bristle = lane((side + 1) * 11, seed) * 0.62 + lane((side + 1) * 27, seed + 9) * 0.38, along = lane((side + 1) * 6 + s * 9, seed + 31) * 0.35;
          m *= sstep(0.4, 0.62, bristle + along - 0.1 - Math.abs(side) * 0.12);
        }
        m *= op; if (m <= mask[i] || m < 0.002) continue;
        const j = i * 4;
        if (mask[i] === 0) { base[j] = data[j]; base[j + 1] = data[j + 1]; base[j + 2] = data[j + 2]; touched[this.nTouched++] = i; }
        mask[i] = m;
        data[j] = Math.round(base[j] + (cr - base[j]) * m); data[j + 1] = Math.round(base[j + 1] + (cg - base[j + 1]) * m); data[j + 2] = Math.round(base[j + 2] + (cb - base[j + 2]) * m);
        const row = (i / size) | 0; if (row < lo) lo = row; if (row >= hi) hi = row + 1;
      }
    }
    if (lo < hi) this.dirty = { lo, hi };
    return arc + L;
  }
}
/** Smooth 1D value noise. */
function lane(x: number, seed: number) { const i = Math.floor(x), f = x - i, u = f * f * (3 - 2 * f), a = (hash(i, 7, 3, seed) & 1023) / 1023; return a + ((hash(i + 1, 7, 3, seed) & 1023) / 1023 - a) * u; }
/** Did the brush hop to another limb? Then the straight line between the points leaves the body. */
function jumps(a: number[], b: number[]) {
  const S = 1 / POS_SCALE, dx = (b[0] - a[0]) * S, dy = (b[1] - a[1]) * S, dz = (b[2] - a[2]) * S, l = Math.sqrt(dx * dx + dy * dy + dz * dz); if (l < 0.03) return false;
  if (l > 0.45) return true; for (const t of [0.25, 0.5, 0.75]) if (sdf(a[0] * S + dx * t, a[1] * S + dy * t, a[2] * S + dz * t) > 0.008 + l * 0.12) return true;
  return false;
}
