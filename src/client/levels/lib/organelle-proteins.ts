import * as THREE from 'three';
import { fbm3, mulberry32, smoothstep } from '../../engine/kit';
import { type Lobe } from './organelle-mol';

/** Protein templates and the shared floor plan of the thylakoid membrane, in level 7 units. y=0 is the lipid head plane. */
export type ProteinKind = 'lhc' | 'psii' | 'psi' | 'b6f' | 'atp' | 'atpRotor' | 'rubisco' | 'pc' | 'fd' | 'fnr';
export interface Placed { kind: ProteinKind; x: number; z: number; rot: number; s: number; tint: number }
export const FOOT: Record<ProteinKind, number> = { lhc: 0.62, psii: 1.5, psi: 1.35, b6f: 0.85, atp: 1.0, atpRotor: 0.5, rubisco: 0.8, pc: 0.26, fd: 0.24, fnr: 0.36 };
export const ANCHOR7: [number, number] = [2.6, 1.5];
export const THICK = 0.95;

/** Specimen colours: pulled toward earth tones so nothing reads as plastic. */
const hex = (h: number) => { const c = new THREE.Color(h), l = c.r * 0.3 + c.g * 0.59 + c.b * 0.11; return c.lerp(new THREE.Color(l * 1.08, l, l * 0.86), 0.24).multiplyScalar(0.86); };
class Build {
  L: Lobe[] = [];
  constructor(private r: () => number) {}
  /** Scatters n residues through an ellipsoid shell. */
  blob(n: number, c: [number, number, number], e: [number, number, number], r: number, col: number, jit = 0.12) {
    const base = hex(col), rot = this.r() * 6.28;
    for (let i = 0; i < n; i++) {
      const y = 1 - (2 * (i + 0.5)) / n, q = Math.sqrt(1 - y * y), a = i * 2.39996 + rot, m = 0.55 + 0.45 * this.r();
      const cc = base.clone().multiplyScalar(1 - jit + 2 * jit * this.r());
      this.L.push({ x: c[0] + Math.cos(a) * q * e[0] * m, y: c[1] + y * e[1] * m, z: c[2] + Math.sin(a) * q * e[2] * m, r: r * (0.78 + 0.44 * this.r()), c: cc });
    }
    return this;
  }
  /** Bundle of upright helices: columns of residues. */
  rods(n: number, c: [number, number], rad: number, y0: number, y1: number, r: number, col: number) {
    const base = hex(col); for (let i = 0; i < n; i++) { const a = i * 2.39996 + 0.4, q = rad * Math.sqrt((i + 0.4) / n), top = y1 - this.r() * 0.14; for (let y = y0; y <= top; y += r * 0.95) this.L.push({ x: c[0] + Math.cos(a) * q + Math.cos(y * 9) * 0.02, y, z: c[1] + Math.sin(a) * q + Math.sin(y * 9) * 0.02, r: r * (0.9 + 0.2 * this.r()), c: base.clone().multiplyScalar(0.9 + 0.2 * this.r()) }); }
    return this;
  }
  /** Repeats everything added since `from`, turned about the vertical axis (Cn symmetry). */
  sym(n: number, from = 0) { const src = this.L.slice(from); for (let k = 1; k < n; k++) { const a = (k / n) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a); for (const l of src) this.L.push({ ...l, x: l.x * c + l.z * s, z: -l.x * s + l.z * c, c: l.c.clone().offsetHSL(0.012 * k, 0, 0.012 * k) }); } return this; }
}
const cache = new Map<ProteinKind, Lobe[]>();
export function template(kind: ProteinKind): Lobe[] {
  const have = cache.get(kind); if (have) return have;
  const b = new Build(mulberry32(900 + Object.keys(FOOT).indexOf(kind) * 31));
  switch (kind) {
    case 'lhc': // light-harvesting trimer: three pear-shaped monomers round a small dimple
      b.blob(20, [0.29, 0.06, 0.03], [0.22, 0.2, 0.25], 0.125, 0x3f9a2c).blob(6, [0.42, 0.13, -0.19], [0.1, 0.09, 0.1], 0.1, 0x7cb832).blob(4, [0.17, 0.2, 0.17], [0.08, 0.05, 0.08], 0.09, 0x2c8a44).rods(3, [0.32, 0.02], 0.16, -0.8, 0, 0.12, 0x3f9a2c).sym(3);
      b.L.push({ x: 0, y: 0.05, z: 0, r: 0.15, c: hex(0x9a8a2c) }); break;
    case 'psii': // C2 supercomplex: paired reaction centres, antenna lobes, extrinsic caps
      b.blob(26, [0.3, 0.12, 0.14], [0.32, 0.3, 0.34], 0.135, 0x14705c).blob(24, [0.72, 0.1, -0.24], [0.32, 0.28, 0.3], 0.13, 0x6f9a28).blob(20, [0.78, 0.1, 0.36], [0.28, 0.27, 0.26], 0.13, 0xa5b534)
        .blob(12, [1.16, 0.06, 0.02], [0.2, 0.2, 0.28], 0.12, 0x2f8f3c).blob(9, [0.4, 0.5, 0.08], [0.17, 0.15, 0.17], 0.1, 0xd8c26a).blob(8, [0.24, 0.1, 0.62], [0.18, 0.18, 0.12], 0.11, 0x3aa06a).blob(4, [0.72, 0.42, 0.18], [0.1, 0.08, 0.1], 0.08, 0xe8dfae).sym(2); break;
    case 'psi': // indigo core with a rose stromal ridge, hugged by a green antenna crescent
      b.blob(38, [-0.28, 0.12, -0.3], [0.46, 0.32, 0.38], 0.145, 0x3350a8).blob(38, [-0.24, 0.12, 0.36], [0.46, 0.32, 0.38], 0.145, 0x5a78cc).blob(16, [-0.2, 0.62, 0.02], [0.28, 0.24, 0.24], 0.12, 0xc9708f).blob(9, [0.12, 0.52, 0.28], [0.16, 0.16, 0.16], 0.1, 0xe5b7c0).blob(9, [-0.55, 0.5, -0.2], [0.17, 0.15, 0.17], 0.1, 0x8f6fd0);
      for (let i = 0; i < 4; i++) { const a = -0.95 + i * 0.63; b.blob(12, [Math.cos(a) * 0.78, 0.04, Math.sin(a) * 0.92], [0.19, 0.2, 0.2], 0.115, i % 2 ? 0x3f9a35 : 0x6fae30); } break;
    case 'b6f': // amber-orange dimer with a raised haem shoulder
      b.blob(24, [0.3, 0.16, 0.05], [0.3, 0.32, 0.36], 0.13, 0xd9641a).blob(12, [0.36, 0.58, -0.08], [0.2, 0.2, 0.18], 0.105, 0xf0a63c).blob(8, [0.5, 0.18, 0.36], [0.16, 0.18, 0.14], 0.11, 0xa8371c).blob(5, [0.16, 0.5, 0.25], [0.1, 0.1, 0.1], 0.085, 0xf4d9a0).sym(2); break;
    case 'atp': { // stator: a/b subunits, peripheral stalk and the six-lobed catalytic head
      for (let k = 0; k < 6; k++) { const a = (k / 6) * Math.PI * 2; b.blob(34, [Math.cos(a) * 0.48, 2.55 + (k % 2) * 0.05, Math.sin(a) * 0.48], [0.31, 0.62, 0.31], 0.145, k % 2 ? 0xe07a86 : 0xb0265e); b.blob(5, [Math.cos(a) * 0.4, 3.2, Math.sin(a) * 0.4], [0.14, 0.1, 0.14], 0.1, k % 2 ? 0xf0b0a8 : 0xd04878); }
      b.blob(12, [0.3, 3.38, 0.1], [0.32, 0.16, 0.25], 0.125, 0xd6a03a);
      for (let i = 0; i <= 40; i++) { const t = i / 40, y = -0.1 + t * 3.35, bow = 0.98 + Math.sin(t * 3.1) * 0.12 - smoothstep(0.88, 1, t) * 0.45, tw = t * 11; for (const s of [0, Math.PI]) b.L.push({ x: bow + Math.cos(tw + s) * 0.075, y, z: Math.sin(tw + s) * 0.075, r: 0.092, c: hex(s ? 0x6b4fc0 : 0x9a86e2).multiplyScalar(0.9 + 0.2 * mulberry32(i)()) }); }
      b.blob(20, [0.86, 0.06, 0], [0.28, 0.24, 0.32], 0.125, 0x5b3fa0); break; }
    case 'atpRotor': // c-ring of fourteen helices with the bent central shaft
      for (let k = 0; k < 14; k++) { const a = (k / 14) * Math.PI * 2; for (let y = -0.7; y < 0.42; y += 0.09) b.L.push({ x: Math.cos(a) * 0.44, y, z: Math.sin(a) * 0.44, r: 0.098, c: hex(k % 2 ? 0xe9b13a : 0xd2872a) }); }
      b.blob(14, [0.05, 0.52, 0], [0.26, 0.14, 0.24], 0.12, 0xe6d3a4).blob(9, [0.24, 0.72, 0.05], [0.13, 0.2, 0.13], 0.1, 0x3f8fae);
      for (let y = 0.5; y < 2.3; y += 0.07) for (const s of [0, Math.PI]) b.L.push({ x: Math.cos(y * 4 + s) * 0.075, y, z: Math.sin(y * 4 + s) * 0.075, r: 0.1, c: hex(s ? 0xe6d3a4 : 0xc9a860) }); break;
    case 'rubisco': // pale carbon-fixing cube-barrel resting on the sheet
      b.blob(30, [0.36, 0.62, 0], [0.27, 0.46, 0.3], 0.135, 0xb7a4cf).blob(9, [0.3, 1.1, 0.3], [0.17, 0.13, 0.17], 0.115, 0xe9d3b2).blob(9, [0.3, 0.18, 0.3], [0.17, 0.13, 0.17], 0.115, 0xd9b48c).sym(4); break;
    case 'pc': b.blob(13, [0, 0.16, 0], [0.2, 0.17, 0.13], 0.085, 0x2f6fc0).blob(7, [0.15, 0.27, 0.05], [0.09, 0.1, 0.09], 0.07, 0x7fb0dc); break;
    case 'fd': b.blob(12, [0, 0.13, 0], [0.19, 0.13, 0.12], 0.08, 0x9c3a24).blob(7, [-0.13, 0.24, 0.05], [0.08, 0.09, 0.08], 0.068, 0xd98a4a); break;
    case 'fnr': b.blob(16, [-0.13, 0.2, 0], [0.15, 0.18, 0.15], 0.1, 0xe0c040).blob(14, [0.15, 0.22, 0.03], [0.15, 0.17, 0.15], 0.095, 0xf2e2a0); break;
  }
  cache.set(kind, b.L); return b.L;
}

/** Negative inside the tear, roughly a distance. A long gash plus a small round pore. */
export function tearSdf(x: number, z: number): number {
  const dx = x + 4.7, dz = z + 2.9, c = 0.83, s = 0.557, u = dx * c + dz * s, v0 = -dx * s + dz * c;
  const v = v0 - 0.22 * Math.sin(u * 0.9), w = 1.12 * (1 - (u / 3.1) ** 2) + 0.16 * Math.sin(u * 3.3 + (v > 0 ? 1.7 : 0)) * smoothstep(3.1, 2, Math.abs(u)) + 0.05 * Math.sin(u * 9 + v * 4);
  const pore = Math.hypot(x - 6.3, z + 5.4) - 0.62 - 0.06 * Math.sin(Math.atan2(z + 5.4, x - 6.3) * 5);
  return Math.min((Math.abs(v) - w) * 0.86, pore);
}
/** Height of the lipid head plane: gentle rolling, level round the portal and flat where it becomes level 6's granum disc. */
export function sheetHeight(x: number, z: number): number {
  const r = Math.hypot(x, z), a = Math.hypot(x - ANCHOR7[0], z - ANCHOR7[1]);
  const w = (fbm3(x * 0.16 + 3, 1.7, z * 0.16 + 9, 3) - 0.44) * 2.6, flat = 1 - smoothstep(15, 24, r);
  return w * (0.22 + 0.78 * smoothstep(0.9, 4.5, a)) * (0.35 + 0.65 * smoothstep(0.5, 5, r)) * flat;
}

let plan: Placed[] | null = null;
/** Every protein out to radius 44. The first entry is the portal trimer. */
export function membranePlan(): Placed[] {
  if (plan) return plan;
  const r = mulberry32(0x7e11), out: Placed[] = [], cell = new Map<number, Placed[]>(), key = (x: number, z: number) => Math.floor(x / 3) * 4096 + Math.floor(z / 3);
  const put = (kind: ProteinKind, x: number, z: number, rot = r() * 6.28, s = 0.94 + r() * 0.12) => { const p = { kind, x, z, rot, s, tint: 0.86 + r() * 0.28 }; out.push(p); const k = key(x, z); cell.set(k, [...(cell.get(k) ?? []), p]); };
  const free = (x: number, z: number, f: number, pad: number) => {
    if (Math.hypot(x - ANCHOR7[0], z - ANCHOR7[1]) < 1.35 + f || tearSdf(x, z) < f * 0.95 + 0.25) return false;
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const p of cell.get(key(x + i * 3, z + j * 3)) ?? []) if (Math.hypot(p.x - x, p.z - z) < (f + FOOT[p.kind]) * pad) return false;
    return true;
  };
  put('lhc', ANCHOR7[0], ANCHOR7[1], 0.3, 1);
  const marks: [ProteinKind, number, number, number][] = [
    ['atp', 5.2, 5.6, 0.4], ['atp', -1.7, -6.4, 2.2], ['atp', -7.4, 4.1, 4.1], ['atp', 8.3, -1.6, 1.2], ['atp', -2.2, 1.2, 5.2], ['atp', 2.4, -8.6, 3.0],
    ['psii', -3.6, 4.2, 0.5], ['psii', 2.2, -3.4, 2.3], ['psii', 1.4, 7.4, 1.2], ['psii', -8.4, 0.4, 0.2], ['psii', 7.0, 2.1, 1.0], ['psii', 4.9, -7.7, 0.3],
    ['psi', 5.0, -1.7, 0.9], ['psi', -5.0, 7.3, 3.6], ['psi', -1.6, -3.4, 5.3], ['psi', 8.4, 5.6, 2.0],
    ['b6f', 0.4, 3.9, 0.9], ['b6f', -5.8, 1.6, 2.4], ['b6f', 5.2, -4.0, 1.9], ['b6f', -4.6, -6.6, 0.4], ['b6f', 5.9, 8.3, 1.1],
    ['rubisco', -2.0, 7.0, 0.3], ['rubisco', 0.3, -1.2, 1.1], ['rubisco', -8.6, -4.2, 0.7],
  ];
  for (const [k, x, z, a] of marks) put(k, x, z, a);
  const mix: [ProteinKind, number][] = [['lhc', 0.46], ['psii', 0.22], ['b6f', 0.1], ['psi', 0.08], ['atp', 0.03], ['fnr', 0.045], ['pc', 0.025], ['fd', 0.02]];
  const fill = (n: number, r0: number, r1: number, pad: number) => { for (let i = 0; i < n; i++) { const a = r() * 6.2832, q = Math.sqrt(r0 * r0 + r() * (r1 * r1 - r0 * r0)); let u = r(), k: ProteinKind = 'lhc'; for (const [m, w] of mix) { if (u < w) { k = m; break; } u -= w; } const x = Math.cos(a) * q, z = Math.sin(a) * q; if (k === 'pc' && q > 11) k = 'atp'; if (k === 'atp' && q > 17.5) k = 'psii'; if (free(x, z, FOOT[k], pad)) put(k, x, z); } };
  fill(1100, 0, 11, 0.93); fill(9000, 11, 44, 0.95);
  return (plan = out);
}

/** Distant proteins as a handful of big beads each: used by level 7 near its border and by level 6 on the same disc, so they coincide. */
export function farBeads(ps: Placed[], place: (p: Placed) => THREE.Matrix4, k = 1): Lobe[] {
  const out: Lobe[] = [], v = new THREE.Vector3();
  for (const p of ps) for (const kind of (p.kind === 'atp' ? ['atpRotor', 'atp'] : [p.kind]) as ProteinKind[]) {
    const T = template(kind), step = Math.max(1, Math.round(T.length / (kind === 'atp' ? 34 : kind === 'psii' || kind === 'psi' ? 18 : 9))), grow = kind === 'atp' ? 1.75 : 1.8, m = place(p);
    for (let i = step >> 1; i < T.length; i += step) { const l = T[i]; if (l.y < -0.1) continue; v.set(l.x, l.y, l.z).applyMatrix4(m); out.push({ x: v.x, y: v.y, z: v.z, r: l.r * grow * k, c: l.c.clone().multiplyScalar(p.tint * 0.9) }); }
  }
  return out;
}
