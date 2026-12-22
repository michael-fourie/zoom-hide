import * as THREE from 'three';
import { mulberry32 } from '../../engine/kit';
import { bakeLobes, relaxedPoints, type Lobe, type LobeMaps } from './organelle-mol';

export interface Clipped { geo: THREE.BufferGeometry; /** Boundary segments [x0,z0,x1,z1], keep side on the left. */ edge: number[][] }
/** Height-field grid clipped where keep(x,z) < 0. `skip` drops whole cells. `down` flips it to face -Y. */
export function clippedSheet(size: number, seg: number, h: (x: number, z: number) => number, keep: (x: number, z: number) => number, uvScale: number, o: { skip?: (x: number, z: number) => boolean; down?: boolean; ox?: number; oz?: number } = {}): Clipped {
  const n = seg + 1, st = size / seg, pos: number[] = [], nor: number[] = [], uv: number[] = [], idx: number[] = [], edge: number[][] = [];
  const add = (x: number, z: number) => { const e = 0.05, nx = h(x - e, z) - h(x + e, z), nz = h(x, z - e) - h(x, z + e), l = Math.hypot(nx, 2 * e, nz) * (o.down ? -1 : 1); pos.push(x, h(x, z), z); nor.push(nx / l, (2 * e) / l, nz / l); uv.push(x * uvScale + 0.5, z * uvScale + 0.5); return pos.length / 3 - 1; };
  const K = new Float32Array(n * n), id = new Int32Array(n * n);
  const X = (i: number) => (o.ox ?? 0) - size / 2 + i * st, Z = (j: number) => (o.oz ?? 0) - size / 2 + j * st;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { K[i + j * n] = keep(X(i), Z(j)); id[i + j * n] = add(X(i), Z(j)); }
  const cut = new Map<number, number>();
  const mid = (a: number, b: number) => { const k = Math.min(a, b) * n * n + Math.max(a, b); let v = cut.get(k); if (v === undefined) { const t = K[a] / (K[a] - K[b]); v = add(pos[a * 3] + (pos[b * 3] - pos[a * 3]) * t, pos[a * 3 + 2] + (pos[b * 3 + 2] - pos[a * 3 + 2]) * t); cut.set(k, v); } return v; };
  const tri = (a: number, b: number, c: number) => {
    const v = [a, b, c], poly: number[] = []; let e0 = -1, e1 = -1;
    for (let i = 0; i < 3; i++) { const p = v[i], q = v[(i + 1) % 3]; if (K[p] >= 0) poly.push(p); if (K[p] >= 0 !== K[q] >= 0) { const m = mid(p, q); poly.push(m); if (K[p] >= 0) e0 = m; else e1 = m; } }
    for (let i = 2; i < poly.length; i++) if (o.down) idx.push(poly[0], poly[i], poly[i - 1]); else idx.push(poly[0], poly[i - 1], poly[i]);
    if (e0 >= 0 && e1 >= 0) edge.push([pos[e0 * 3], pos[e0 * 3 + 2], pos[e1 * 3], pos[e1 * 3 + 2]]);
  };
  for (let j = 0; j < seg; j++) for (let i = 0; i < seg; i++) { if (o.skip?.(X(i) + st / 2, Z(j) + st / 2)) continue; const a = i + j * n, b = a + 1, c = a + n, d = c + 1; tri(a, c, b); tri(b, c, d); }
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); geo.setIndex(idx);
  return { geo, edge };
}

/** Lipid head layout for one repeat of the bilayer. */
export const TILE = 6;
export interface Head { x: number; z: number; r: number; dy: number; k: number }
let heads: Head[] | null = null;
export function headTile(): Head[] {
  if (heads) return heads;
  const r = mulberry32(4242), n = 1650;
  return (heads = relaxedPoints(n, TILE / 2, 31, 16).map(([x, z]) => ({ x, z, r: 0.071 + r() * 0.02, dy: (r() - 0.5) * 0.07, k: r() })));
}
/** Per-head albedo before macro tint: mostly teal, a scatter of other lipid species. */
export function headColor(k: number, c = new THREE.Color()): THREE.Color {
  if (k > 0.975) return c.set(0xd9cfa6); if (k > 0.95) return c.set(0x7aa9bd); if (k > 0.92) return c.set(0x86a96c);
  const t = (k * 13.7) % 1; return c.setRGB(0.05 + t * 0.05, 0.2 + t * 0.12, 0.19 + ((k * 5.3) % 1) * 0.11);
}
export function headMaps(renderer: THREE.WebGLRenderer, size: number): LobeMaps {
  const lobes: Lobe[] = headTile().map((h) => ({ x: h.x, z: h.z, y: h.dy, r: h.r, c: headColor(h.k) }));
  return bakeLobes(renderer, { size, half: TILE / 2, lobes, wrap: true, hMax: 0.2, rough: 0.36, strength: 0.75, relief: 0.8, ground: 'vec4 ground(vec2 p,out float h){ h=-.05; return vec4(.01,.05,.06,.8); }' });
}
/** Slow drifts between lipid domains, identical on beads and on the baked far field. */
export const MACRO = /* glsl */ `
vec3 zhMacro(vec2 p){ float a=zhNoise(p*.23+3.),b=zhNoise(p*.41+17.),c=zhNoise(p*.11+40.); vec3 t=mix(vec3(.62,.98,.86),vec3(1.45,1.25,.55),smoothstep(.32,.72,a)); t=mix(t,vec3(1.2,.62,1.3),smoothstep(.58,.8,b)*.7); return t*(1.1+.6*c); }
`;
