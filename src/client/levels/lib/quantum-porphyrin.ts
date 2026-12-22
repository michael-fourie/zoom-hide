import * as THREE from 'three';
import { mulberry32 } from '../../engine/kit';
import type { Atom, Bond } from './quantum-geo';

/** Atom palette (linear). */
export interface Palette { C: number[]; N: number[]; H: number[]; O: number[]; Mg: number[] }
/** One chlorophyll, one set of colours, at every scale it is seen. */
export const CHL: Palette = { C: [0.026, 0.13, 0.05], N: [0.026, 0.095, 0.42], H: [0.4, 0.5, 0.34], O: [0.46, 0.05, 0.028], Mg: [0.7, 0.25, 0.042] };
/** Level-9 units per angstrom: the whole macrocycle spans the plate. */
export const ANG = 2.5;
const R: Record<keyof Palette, number> = { C: 1.32, N: 1.38, H: 0.86, O: 1.3, Mg: 2.05 };

/** The macrocycle of chlorophyll a, lying in XZ with magnesium at the origin. Level 9 units. */
export function chlorophyll(pal: Palette, withH = true): { atoms: Atom[]; bonds: Bond[] } {
  const atoms: Atom[] = [], bonds: Bond[] = [];
  const add = (el: keyof Palette, x: number, z: number, y = 0): number => {
    const X = x * ANG, Z = z * ANG, r = Math.hypot(X, Z), th = Math.atan2(Z, X);
    atoms.push({ p: new THREE.Vector3(X, y * ANG + 0.42 * Math.sin(2 * th + 0.5) * Math.min(1.4, (r / 9) ** 2), Z), r: R[el], c: new THREE.Color().setRGB(pal[el][0], pal[el][1], pal[el][2]), glow: el === 'Mg' ? 1 : el === 'N' ? 0.35 : 0 });
    return atoms.length - 1;
  };
  const link = (a: number, b: number, r = 0.74) => bonds.push({ a, b, r });
  const mg = add('Mg', 0, 0);
  const rot = (k: number, x: number, y: number): [number, number] => (k === 0 ? [x, y] : k === 1 ? [-y, x] : k === 2 ? [-x, -y] : [y, -x]);
  const ring = [0, 1, 2, 3].map((k) => { const n = add('N', ...rot(k, 2.05, 0)), a1 = add('C', ...rot(k, 2.86, -1.1)), a2 = add('C', ...rot(k, 2.86, 1.1)), b1 = add('C', ...rot(k, 4.25, -0.68)), b2 = add('C', ...rot(k, 4.25, 0.68));
    link(mg, n, 0.42); link(n, a1); link(n, a2); link(a1, b1); link(a2, b2); link(b1, b2); return { a1, a2, b1, b2 }; });
  const hyd = (from: number, x: number, z: number, y = 0) => { if (withH) link(from, add('H', x, z, y), 0.5); };
  const methyl = (k: number, from: number, s: number) => { const c = add('C', ...rot(k, 5.42, 1.62 * s)); link(from, c);
    hyd(c, ...rot(k, 6.4, 1.3 * s), 0.25); hyd(c, ...rot(k, 5.35, 2.55 * s), 0.35); hyd(c, ...rot(k, 5.75, 1.95 * s), -0.75); return c; };
  for (let k = 0; k < 4; k++) {
    const nx = ring[(k + 1) % 4]; const m = add('C', ...rot(k, 2.43, 2.43)); link(ring[k].a2, m); link(m, nx.a1);
    if (k !== 2) hyd(m, ...rot(k, 3.24, 3.24));
    else { // isocyclic ring with its ketone and ester
      const e1 = add('C', ...rot(k, 4.8, 2.1)), e2 = add('C', ...rot(k, 3.7, 3.2)); link(ring[k].b2, e1); link(e1, e2); link(e2, m); link(e1, add('O', ...rot(k, 5.85, 2.65)), 0.7);
      const e3 = add('C', ...rot(k, 4.3, 4.5), 0.3); link(e2, e3); link(e3, add('O', ...rot(k, 5.4, 4.8), 0.6), 0.7); link(e3, add('O', ...rot(k, 3.5, 5.45), 0.1), 0.7);
    }
    methyl(k, ring[k].b1, -1);
    if (k === 0) { const v = add('C', ...rot(k, 5.42, 1.62)), w = add('C', ...rot(k, 5.5, 2.95), 0.2); link(ring[k].b2, v); link(v, w); hyd(v, ...rot(k, 6.35, 1.15)); hyd(w, ...rot(k, 6.35, 3.5), 0.2); hyd(w, ...rot(k, 4.65, 3.6), 0.3); }
    if (k === 1) { const v = methyl(k, ring[k].b2, 1), w = add('C', ...rot(k, 6.7, 2.4), 0.1); link(v, w); }
    if (k === 3) { let p = add('C', ...rot(k, 5.42, 1.62), 0.1); link(ring[k].b2, p); for (const q of [[5.6, 3.1, 0.35], [6.8, 3.9, 0.2], [7.0, 5.3, 0.4], [8.3, 6.0, 0.2]]) { const c = add('C', ...rot(k, q[0], q[1]), q[2]); link(p, c); hyd(c, ...rot(k, q[0] + 0.55, q[1] - 0.75), q[2] + 0.5); p = c; } }
  }
  return { atoms, bonds };
}

export interface Nucleon { p: THREE.Vector3; r: number; proton: boolean; seed: number }
/** Magnesium-24: twelve protons and twelve neutrons settled into a low mound. Level 10 units. */
export function nucleons(): Nucleon[] {
  const rnd = mulberry32(24012), out: Nucleon[] = [];
  const spots: [number, number, number][] = [[0.2, 2.1, -0.3]];
  for (let i = 0; i < 6; i++) { const a = (i / 6) * 6.283 + 0.4; spots.push([Math.cos(a) * 4.55, 0.95 + (i % 2) * 0.75, Math.sin(a) * 4.55]); }
  for (let i = 0; i < 12; i++) { const a = (i / 12) * 6.283 + 0.12; const r = i % 2 ? 8.6 : 9.3; spots.push([Math.cos(a) * r, -0.75 + (i % 3) * 0.42, Math.sin(a) * r]); }
  for (let i = 0; i < 5; i++) { const a = (i / 5) * 6.283 + 0.9; spots.push([Math.cos(a) * 12.9, -1.2, Math.sin(a) * 12.9]); }
  const kinds = [1, 0, 1, 0, 0, 1, 0, 0, 1, 1, 0, 1, 0, 1, 1, 0, 1, 0, 0, 1, 0, 1, 0, 1];
  spots.forEach((s, i) => out.push({ p: new THREE.Vector3(s[0] + (rnd() - 0.5) * 0.9, s[1] + (rnd() - 0.5) * 0.5, s[2] + (rnd() - 0.5) * 0.9), r: 2.42 + rnd() * 0.22, proton: kinds[i] === 1, seed: rnd() }));
  // settle: push overlapping neighbours apart in the plane until they only just kiss
  const d = new THREE.Vector3();
  for (let it = 0; it < 60; it++) for (let i = 0; i < out.length; i++) for (let j = 0; j < i; j++) { const a = out[i], b = out[j]; d.copy(a.p).sub(b.p); const l = d.length(), want = (a.r + b.r) * 0.95; if (l < want) { d.y *= 0.25; d.setLength((want - l) * 0.25); a.p.add(d); b.p.sub(d); } }
  return out;
}
