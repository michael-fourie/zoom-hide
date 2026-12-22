import { fbm3, noise3, smoothstep } from '../../engine/kit';
import { Geo, mix3, mul3, type V3 } from './macro-geo';

const PI2 = Math.PI * 2;
const TAIL: [number, V3][] = [[0, [0.05, 0.03, 0.022]], [0.22, [0.16, 0.085, 0.045]], [0.33, [0.09, 0.1, 0.105]], [0.42, [0.3, 0.14, 0.05]], [0.52, [0.08, 0.05, 0.04]], [0.6, [0.42, 0.24, 0.1]], [0.68, [0.16, 0.17, 0.17]], [0.76, [0.34, 0.15, 0.05]], [0.86, [0.6, 0.42, 0.22]], [0.93, [0.78, 0.68, 0.5]], [1, [0.82, 0.76, 0.62]]];
const ramp = (t: number): V3 => { for (let i = 1; i < TAIL.length; i++) if (t <= TAIL[i][0]) { const [a, A] = TAIL[i - 1], [b, B] = TAIL[i]; return mix3(A, B, smoothstep(0, 1, (t - a) / (b - a))); } return TAIL[TAIL.length - 1][1]; };
/** Turkey-tail shelf, attached at the origin of the current matrix, spreading towards +x. */
export function bracket(g: Geo, R: number, seed: number, k = 1) {
  const nu = Math.round(36 * k), nv = Math.round(30 * k); const pt = (u: number, v: number, lo: number): V3 => {
    const a = (u - 0.5) * 3.7, r = v * R * (1 + 0.1 * Math.sin(a * 2.3 + seed) + 0.045 * Math.sin(a * 7 + seed * 3)); const y = R * (0.1 * v + 0.13 * Math.sin(a * 3.2 + seed * 2) * v * v + 0.05 * Math.sin(a * 8 + seed) * v ** 4 + 0.02 * Math.sin(v * 38) * v) - lo * R * (0.02 + 0.13 * (1 - v)); return [Math.cos(a) * r + R * 0.08, y, Math.sin(a) * r];
  };
  g.param(nu, nv, (u, v) => pt(u, v, 0), (u, v, p) => { const n = fbm3(p[0] * 5, seed, p[2] * 5, 3) - 0.45; const t = Math.min(1, Math.max(0, v + n * 0.09 * (1 - v) * 4 * v)); return mul3(ramp(t), 0.75 + 0.6 * noise3(u * 90, v * 4, seed)); }, { flip: true });
  g.param(nu, 6, (u, v) => pt(u, 1 - v, smoothstep(0, 0.12, v)), [0.62, 0.54, 0.4], { flip: true });
}
export interface CapStyle { top: V3; edge: V3; stem: V3; foot: V3; gill: V3; bell: number; stri: number }
export const MYCENA: CapStyle = { top: [0.26, 0.11, 0.035], edge: [0.74, 0.52, 0.28], stem: [0.62, 0.48, 0.32], foot: [0.2, 0.08, 0.03], gill: [0.8, 0.72, 0.58], bell: 1.0, stri: 26 };
export const WAX: CapStyle = { top: [0.62, 0.05, 0.012], edge: [0.8, 0.26, 0.03], stem: [0.75, 0.34, 0.05], foot: [0.7, 0.5, 0.15], gill: [0.82, 0.55, 0.2], bell: 0.62, stri: 18 };
/** Small gilled mushroom growing from the current origin; the cap ends at [lx, H, lz]. */
export function mushroom(g: Geo, H: number, R: number, lx: number, lz: number, st: CapStyle, seed: number, k = 1) {
  const n = (x: number) => Math.max(8, Math.round(x * k)); const base = g.m.clone();
  g.tube([[0, -0.15, 0], [lx * 0.1, H * 0.35, lz * 0.1], [lx * 0.55, H * 0.75, lz * 0.55], [lx, H + R * 0.3, lz]], (t) => R * (0.13 + 0.05 * (1 - t) ** 4 + 0.012 * Math.sin(t * 30 + seed)), (_u, v) => mix3(st.foot, st.stem, smoothstep(0.02, 0.5, v)), n(12), n(20));
  g.m.multiply(new Geo().set([lx, H, lz], [lz * 0.35 / Math.max(0.6, H), seed, -lx * 0.5 / Math.max(0.6, H)]).m);
  const Y = R * (0.55 + 0.45 * st.bell); const prof = (v: number): [number, number] => { const a = v * Math.PI * 0.53; return [R * Math.pow(Math.sin(a), st.bell > 0.8 ? 1.15 : 0.95), Y * Math.cos(a) + 0.1 * R * Math.exp(-((v / 0.14) ** 2)) * st.bell]; };
  g.param(n(st.stri * 3), n(15), (u, v) => { const [r, y] = prof(v); const w = 1 + 0.025 * Math.sin(u * PI2 * 2 + seed) * v + 0.018 * Math.cos(u * PI2 * st.stri) * smoothstep(0.35, 1, v); return [Math.cos(u * PI2) * r * w, y + 0.05 * R * Math.sin(u * PI2 * 3 + seed * 2) * v ** 6, Math.sin(u * PI2) * r * w]; },
    (u, v) => mul3(mix3(st.top, st.edge, smoothstep(0.15, 0.98, v) * 0.85 + 0.15 * v), 1 - 0.3 * (0.5 - 0.5 * Math.cos(u * PI2 * st.stri)) * smoothstep(0.3, 0.7, v) * st.bell + 0.25 * (noise3(u * 30, v * 9, seed) - 0.5)), { wrap: true, flip: true });
  const [r1, y1] = prof(1);
  g.param(n(st.stri * 2), 5, (u, v) => { const r = r1 * (1 - v * 0.9); return [Math.cos(u * PI2) * r, y1 + 0.05 * R * Math.sin(u * PI2 * 3 + seed * 2) * (1 - v) ** 3 + Y * 0.55 * Math.sin(v * 1.5), Math.sin(u * PI2) * r]; }, mul3(st.gill, 0.5), { wrap: true, flip: true });
  const N = n(st.stri * 1.6); for (let i = 0; i < N; i++) { const a = (i / N) * PI2, c = Math.cos(a), s = Math.sin(a), sh = i % 2 ? 0.45 : 0.9; g.param(4, 1, (u, v) => { const r = r1 * (0.985 - u * sh); const y = y1 + Y * 0.55 * Math.sin((1 - r / r1) * 1.62) + 0.01; return [c * r, y - v * R * 0.16 * Math.sin(Math.PI * Math.min(1, 0.1 + u)), s * r]; }, (_u, v) => mul3(st.gill, 0.62 + 0.45 * v)); }
  g.m.copy(base);
}
/** Scarlet elf cup. */
export function elfCup(g: Geo, R: number, seed: number, k = 1) {
  const n = (x: number) => Math.max(8, Math.round(x * k)); const rim = (u: number) => 1 + 0.07 * Math.sin(u * PI2 * 2 + seed) + 0.04 * Math.sin(u * PI2 * 5 + seed * 3);
  const p = (u: number, v: number, inn: number): V3 => { const r = R * Math.sin(Math.min(1.72, v * 1.72)) * rim(u) * (1 - 0.07 * inn), y = R * (0.12 + 0.78 * (1 - Math.cos(v * 1.5)) + 0.07 * inn * (1 - v)) + 0.06 * R * Math.sin(u * PI2 * 3 + seed) * v ** 3; return [Math.cos(u * PI2) * r, y, Math.sin(u * PI2) * r]; };
  g.param(n(48), n(20), (u, v) => p(u, v, 1), (u, v) => mul3(mix3([0.16, 0.002, 0.003], [0.6, 0.02, 0.014], v * v), 0.8 + 0.35 * noise3(u * 14, v * 8, seed)), { wrap: true, flip: true });
  g.param(n(48), n(18), (u, v) => p(u, v, 0), (u, v) => mix3([0.55, 0.3, 0.2], [0.72, 0.36, 0.28], v * noise3(u * 40, v * 20, seed) * 1.4), { wrap: true });
  g.param(n(48), 2, (u, v) => { const a = p(u, 1, 0), b = p(u, 1, 1); const q = mix3(a, b, v); q[1] += v === 0.5 ? R * 0.02 : 0; return q; }, [0.78, 0.25, 0.18], { wrap: true, flip: true });
  g.tube([[0, -0.3 * R, 0], [0, 0, 0], [0, 0.16 * R, 0]], (t) => R * (0.16 + 0.12 * t), [0.6, 0.42, 0.3], n(14), 5);
}
/** Snapped branch stub with a hollow, splintered heart. */
export function stub(g: Geo, R: number, H: number, k = 1) {
  const n = (x: number) => Math.round(x * k); const lim = (u: number) => { const c = Math.cos(u * PI2), s = Math.sin(u * PI2); return H * (0.62 + 0.42 * noise3(c * 1.4 + 5, s * 1.4, 1) + 0.3 * noise3(c * 6, s * 6, 2) ** 2 + 0.16 * noise3(c * 19, s * 19, 3)); };
  const barkR = (u: number, y: number) => { const c = Math.cos(u * PI2), s = Math.sin(u * PI2); const f = Math.abs(noise3(c * 4.2, s * 4.2 + y * 0.35, 4) * 2 - 1), f2 = Math.abs(noise3(c * 11, s * 11 + y * 1.3, 6) * 2 - 1); return R * (1 + 0.85 * Math.exp(-(y + 0.5) * 1.25) + 0.16 * Math.pow(f, 0.6) + 0.05 * f2); };
  g.param(n(110), n(36), (u, v) => { const y = -0.9 + v * (lim(u) + 0.9), r = barkR(u, y) * (1 - 0.05 * smoothstep(0.93, 1, v)); return [Math.cos(u * PI2) * r, y, Math.sin(u * PI2) * r]; }, (u, v) => { const y = v * 3, c = Math.cos(u * PI2), s = Math.sin(u * PI2); const f = Math.pow(Math.abs(noise3(c * 4.2, s * 4.2 + (y - 0.9) * 0.35, 4) * 2 - 1), 0.6); const w = noise3(c * 9, y * 3, s * 9); return mix3([0.04, 0.018, 0.01], mix3([0.17, 0.09, 0.052], [0.26, 0.2, 0.15], w), f); }, { wrap: true });
  g.param(n(110), n(30), (u, v) => { const top = lim(u); const t = 1 - v; const y = top * t + 0.35 * (1 - t) + 0.28 * noise3(u * 60, v * 3, 9) * Math.sin(v * Math.PI); const r = R * (0.98 * Math.pow(t, 0.34) * (0.92 + 0.1 * noise3(Math.cos(u * PI2) * 16, Math.sin(u * PI2) * 16, 5))); return [Math.cos(u * PI2) * r, y, Math.sin(u * PI2) * r]; }, (u, v) => { const s = noise3(Math.cos(u * PI2) * 20, Math.sin(u * PI2) * 20, v * 2); return mix3(mix3([0.55, 0.3, 0.12], [0.3, 0.13, 0.045], s), [0.05, 0.022, 0.012], smoothstep(0.25, 1, v)); }, { wrap: true });
}
export function twig(g: Geo, pts: V3[], r: number, seed: number, k = 1) {
  const n = (x: number) => Math.max(6, Math.round(x * k)); const rad = (t: number, a: number) => r * (1 - 0.55 * t) * (1 + 0.22 * noise3(t * 26, a * 1.5, seed) + 0.35 * Math.exp(-((((t * 6 + seed) % 1 - 0.5) / 0.09) ** 2)));
  g.tube(pts, rad, (u, v) => { const w = noise3(v * 60, u * 7, seed), l = smoothstep(0.62, 0.7, fbm3(v * 14, u * 3, seed, 3)); return mix3(mix3([0.09, 0.05, 0.03], [0.25, 0.18, 0.13], w), [0.36, 0.42, 0.3], l); }, n(14), n(90));
}
export function acorn(g: Geo, k = 1) {
  const n = (x: number) => Math.round(x * k);
  g.param(n(36), n(28), (u, v) => { const a = u * PI2, r = 0.42 * Math.pow(Math.sin(Math.PI * Math.min(1, v * 0.96)), 0.62); return [0.95 * v - 0.1 + 0.07 * smoothstep(0.93, 1, v), 0.42 + r * Math.cos(a), r * Math.sin(a)]; }, (u, v) => mul3(mix3([0.42, 0.24, 0.07], [0.3, 0.12, 0.03], v), 0.75 + 0.5 * noise3(u * 40, v * 1.5, 1)), { wrap: true, flip: true });
  g.param(n(60), n(30), (u, v) => { const a = u * PI2, q = v * 30, row = Math.floor(q); const sc = 0.035 * Math.abs(Math.sin(u * PI2 * 9 + (row % 2) * 1.57)) * (q - row); const t = v * 1.75, r = (0.5 + sc) * Math.sin(Math.min(1.62, t)); return [0.2 - 0.42 * Math.cos(t) * (1 + sc) - 0.02, 0.42 + r * Math.cos(a), r * Math.sin(a)]; }, (u, v) => mul3([0.3, 0.2, 0.11], 0.55 + 0.7 * noise3(u * 40, v * 24, 3)), { wrap: true, flip: true });
  g.tube([[-0.18, 0.42, 0], [-0.42, 0.46, 0.05], [-0.6, 0.44, 0.14]], 0.045, [0.2, 0.13, 0.07], 8, 6);
}
/** Trumpet lichen goblet, height ~1. */
export function pixieCup(g: Geo, k = 1) {
  const n = (x: number) => Math.round(x * k); const r = (v: number) => 0.085 + 0.02 * Math.sin(v * 9) + 0.27 * smoothstep(0.45, 1, v) ** 1.6;
  const lump = (u: number, v: number) => 1 + 0.16 * noise3(Math.cos(u * PI2) * 5 + 9, v * 13, Math.sin(u * PI2) * 5);
  const c = (u: number, v: number): V3 => mul3(mix3([0.27, 0.31, 0.15], [0.58, 0.62, 0.4], noise3(u * 18, v * 16, 5)), 0.55 + 0.45 * v);
  g.param(n(24), n(22), (u, v) => { const q = r(v) * lump(u, v), y = v * (0.97 + 0.04 * Math.sin(u * PI2 * 7)); return [Math.cos(u * PI2) * q, y, Math.sin(u * PI2) * q]; }, c, { wrap: true });
  g.param(n(24), n(9), (u, v) => { const t = 1 - v; const q = r(1) * lump(u, 1) * (0.93 * Math.sqrt(t)), y = 0.97 + 0.04 * Math.sin(u * PI2 * 7) * t - 0.34 * v; return [Math.cos(u * PI2) * q, y, Math.sin(u * PI2) * q]; }, (u, v) => mul3(c(u, 0.8), 1 - 0.5 * v), { wrap: true });
}
