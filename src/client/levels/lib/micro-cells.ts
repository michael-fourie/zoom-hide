import * as THREE from 'three';
import { clamp, mulberry32, noise3, smoothstep } from '../../engine/kit';

/**
 * Plan of the cut-open tissue on level 5. Level 4 paints the same plan through its epidermal window,
 * so the hand-off between the two lines up.
 */
export const CREST = 0.8, FLOOR = -0.95, HALF_WALL = 0.33;
export type CellKind = 'hero' | 'vacuole' | 'nucleus' | 'air' | 'druse' | 'open';
export interface Cell { i: number; x: number; z: number; r: number; kind: CellKind; hue: number; sides: { a: number; d: number }[]; seed: number }
export interface Plastid { x: number; y: number; z: number; yaw: number; tilt: number; roll: number; s: number; cell: number; shade: number }
export interface Plan { cells: Cell[]; plastids: Plastid[]; anchor: THREE.Vector3; heroYaw: number; nuclei: { x: number; z: number; s: number; cell: number }[] }

/** Gentle, continuous bend applied to everything that follows a wall. */
export function bend(x: number, z: number): [number, number] {
  return [x + (noise3(x * 0.42 + 7, z * 0.42, 3.1) - 0.5) * 1.15 + (noise3(x * 1.5, z * 1.5, 8.2) - 0.5) * 0.16, z + (noise3(x * 0.42, z * 0.42 + 9, 5.7) - 0.5) * 1.15 + (noise3(x * 1.5, z * 1.5, 1.3) - 0.5) * 0.16];
}
/** Radius of the cell outline at angle `a`, moved inwards by `inset`; `p` sets how round the corners are. */
export function outline(c: Cell, a: number, inset: number, p: number): number {
  let s = Math.pow(1 / 4.4, p);
  for (const e of c.sides) { const k = Math.cos(a - e.a); if (k > 0.02) s += Math.pow(k / Math.max(0.05, e.d - inset), p); }
  return Math.pow(s, -1 / p);
}
export function rim(c: Cell, a: number, inset: number, p: number): [number, number] {
  const r = outline(c, a, inset, p); return bend(c.x + Math.cos(a) * r, c.z + Math.sin(a) * r);
}
let cached: Plan | null = null;
export function plan(): Plan {
  if (cached) return cached;
  const S = 5.5, R = 46, rng = mulberry32(0xce115), pts: { x: number; z: number; seed: number }[] = [];
  const n = Math.ceil(R / S) + 1;
  for (let j = -n - 2; j <= n + 2; j++) for (let i = -n - 1; i <= n + 1; i++) {
    const x = (i + (j & 1 ? 0.5 : 0)) * S, z = j * S * 0.866; const jx = (rng() - 0.5) * 2.5, jz = (rng() - 0.5) * 2.5, seed = rng();
    if (Math.hypot(x, z) < R) pts.push({ x: x + (i || j ? jx : 0.3), z: z + (i || j ? jz : -0.2), seed });
  }
  pts.sort((a, b) => Math.hypot(a.x, a.z) - Math.hypot(b.x, b.z));
  const kinds: CellKind[] = ['hero', 'vacuole', 'nucleus', 'open', 'vacuole', 'air', 'druse', 'vacuole', 'nucleus', 'vacuole', 'open', 'nucleus', 'vacuole', 'air', 'vacuole', 'vacuole', 'druse', 'vacuole', 'nucleus', 'vacuole'];
  const hues = [0, 0, 1, 0, 1, 0, 0, 2, 0, 0, 2, 0, 1, 0, 3, 0, 0, 1, 0, 0];
  const cells: Cell[] = pts.map((p, i) => {
    const sides = pts.filter((q) => q !== p && Math.hypot(q.x - p.x, q.z - p.z) < S * 2.6).map((q) => ({ a: Math.atan2(q.z - p.z, q.x - p.x), d: Math.hypot(q.x - p.x, q.z - p.z) / 2 }));
    const far = i >= kinds.length;
    const c: Cell = { i, x: p.x, z: p.z, r: 0, sides, seed: p.seed, kind: far ? (p.seed < 0.1 ? 'air' : p.seed < 0.25 ? 'nucleus' : 'vacuole') : kinds[i], hue: far ? (p.seed > 0.86 ? 2 : p.seed > 0.68 ? 1 : p.seed > 0.63 ? 3 : 0) : hues[i] };
    let m = 1e9; for (let k = 0; k < 32; k++) m = Math.min(m, outline(c, (k / 32) * 6.2832, 0, 12)); c.r = m; return c;
  });
  const h = cells[0], ab = bend(h.x - 0.15, h.z + 0.1);
  const anchor = new THREE.Vector3(ab[0], FLOOR + 0.78, ab[1]);
  const nuclei = cells.filter((c) => c.kind === 'nucleus').map((c) => { const s = c.seed * 40, [x, z] = bend(c.x - Math.cos(s) * 0.62, c.z - Math.sin(s) * 0.62); return { x, z, s, cell: c.i }; });
  const clear = (x: number, z: number, r: number) => nuclei.every((n) => Math.hypot(n.x - x, n.z - z) > 1.16 + r);
  const plastids: Plastid[] = [];
  const r2 = mulberry32(0x91a57d);
  for (const c of cells) {
    if (c.kind === 'air') continue;
    const far = Math.hypot(c.x, c.z);
    if (far > 30) continue;
    const count = c.kind === 'druse' ? 9 : c.kind === 'open' ? 15 : 13;
    const off = r2() * 6.28;
    for (let k = 0; k < count; k++) {
      const a = off + ((k + (r2() - 0.5) * 0.6) / count) * 6.2832, s = 0.44 + r2() * 0.2, up = r2(), lie = r2();
      const flat = lie < 0.42; const [x, z] = rim(c, a, HALF_WALL + (flat ? s * 0.72 : s * 0.36) + 0.05, 9);
      if (clear(x, z, flat ? s * 0.8 : s * 0.3)) plastids.push({ x, z, y: flat ? FLOOR + 0.24 : FLOOR + 0.42 + up * 0.62, yaw: -a + Math.PI / 2 + (r2() - 0.5) * 0.4, tilt: flat ? 0.1 + r2() * 0.3 : 1.25 + r2() * 0.3, roll: (r2() - 0.5) * 0.5, s, cell: c.i, shade: r2() });
      if (c.kind !== 'vacuole' && c.kind !== 'hero' && r2() < 0.3) { // a few adrift on the floor
        const b = r2() * 6.28, q = rim(c, b, HALF_WALL + 1.25, 9);
        if (clear(q[0], q[1], 0.5)) plastids.push({ x: q[0], z: q[1], y: FLOOR + 0.25, yaw: r2() * 6.28, tilt: 0.12 + r2() * 0.25, roll: 0, s: 0.45 + r2() * 0.15, cell: c.i, shade: r2() });
      }
    }
  }
  return (cached = { cells, plastids, anchor, heroYaw: 0.5, nuclei });
}
/** Distance-like measure to the nearest wall centre line (approximate, smooth). */
export function wallDist(x: number, z: number): number {
  const { cells } = plan();
  const b = bend(x, z), ux = 2 * x - b[0], uz = 2 * z - b[1]; // first-order inverse of bend
  let c = cells[0], m = 1e9;
  for (const q of cells) { const d = (q.x - ux) ** 2 + (q.z - uz) ** 2; if (d < m) { m = d; c = q; } }
  let e = 1e9; const dx = ux - c.x, dz = uz - c.z;
  for (const s of c.sides) e = Math.min(e, s.d - (dx * Math.cos(s.a) + dz * Math.sin(s.a)));
  return Math.max(0, e);
}
export const focusHeight = (x: number, z: number) => FLOOR + 0.35 + (CREST - FLOOR - 0.35) * smoothstep(1.3, 0.3, wallDist(x, z));

export const VACUOLE = ['#7fd6c6', '#c26a9e', '#e3b45a', '#8f9be8'];
/** Flat painting of the plan, `half` units from the anchor to the canvas edge. */
export function paintPlan(size: number, half: number): HTMLCanvasElement {
  const { cells, plastids, anchor, nuclei } = plan(); const cv = document.createElement('canvas'); cv.width = cv.height = size;
  const g = cv.getContext('2d')!; const k = size / 2 / half; g.translate(size / 2, size / 2); g.scale(k, k); g.translate(-anchor.x, -anchor.z);
  g.fillStyle = '#0e2a22'; g.fillRect(-90, -90, 180, 180);
  const path = (c: Cell, inset: number, p: number) => { g.beginPath(); for (let i = 0; i <= 64; i++) { const q = rim(c, (i / 64) * 6.2832, inset, p); if (i) g.lineTo(q[0], q[1]); else g.moveTo(q[0], q[1]); } };
  for (const c of cells) {
    if (Math.hypot(c.x - anchor.x, c.z - anchor.z) > half * 1.5 + 5) continue;
    if (c.kind === 'air') { path(c, 0.1, 12); g.fillStyle = '#0a2126'; g.fill(); continue; }
    path(c, 0, 16); g.fillStyle = '#c3cf9a'; g.fill();
    path(c, HALF_WALL, 10); g.fillStyle = '#2f7a4c'; g.fill();
    if (c.kind === 'vacuole') { path(c, 1.2, 5); const q = g.createRadialGradient(c.x - 0.6, c.z - 0.6, 0.1, c.x, c.z, 2.4); q.addColorStop(0, '#e4fff6'); q.addColorStop(0.35, VACUOLE[c.hue]); q.addColorStop(1, '#2d8f7d'); g.fillStyle = q; g.fill(); }
  }
  for (const n of nuclei) { g.beginPath(); g.arc(n.x, n.z, 1.2, 0, 7); g.fillStyle = '#7a5cd0'; g.fill(); g.beginPath(); g.arc(n.x, n.z, 0.9, 0, 7); g.fillStyle = '#4a2a90'; g.fill(); g.beginPath(); g.arc(n.x + 0.2, n.z, 0.42, 0, 7); g.fillStyle = '#e070a8'; g.fill(); }
  for (const p of plastids) { g.save(); g.translate(p.x, p.z); g.rotate(-p.yaw); g.beginPath(); g.ellipse(0, 0, p.s * 1.15, p.s * clamp(Math.cos(p.tilt), 0.35, 0.8), 0, 0, 7); g.fillStyle = p.shade > 0.5 ? '#3f9a2c' : '#2c8230'; g.fill(); g.restore(); }
  g.translate(anchor.x, anchor.z); g.rotate(-0.5); g.beginPath(); g.ellipse(0, 0, 1.25, 0.9, 0, 0, 7); g.fillStyle = '#4fb032'; g.fill();
  return cv;
}
