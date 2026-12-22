import * as THREE from 'three';
import { extend, mulberry32 } from '../../engine/kit';
import { mix3, type V3 } from './macro-geo';
import { sssChunk } from './macro-mat';

const BASE: V3 = [0.02, 0.028, 0.006], MID: V3 = [0.1, 0.2, 0.018], TIP: V3 = [0.36, 0.5, 0.055];
function blades(list: { o: V3; d: V3; side: V3; len: number; w: number; bend: number; c0: V3; c1: V3; up: V3 }[], seg: number): THREE.BufferGeometry {
  const p: number[] = [], n: number[] = [], c: number[] = [], ix: number[] = [];
  for (const b of list) {
    const k0 = p.length / 3; const f = b.up;
    for (let i = 0; i <= seg + 1; i++) {
      const t = i / (seg + 1), tip = i === seg + 1, w = i === 0 ? 0.35 * b.w : b.w * Math.pow(Math.sin(Math.PI * (0.22 + 0.78 * t)), 0.8); const lift = -b.bend * t * t * b.len;
      const q: V3 = [0, 1, 2].map((a) => b.o[a] + b.d[a] * b.len * t + f[a] * lift) as V3; const col = mix3(b.c0, b.c1, t);
      for (const s of tip ? [0] : [-1, 1]) { p.push(q[0] + b.side[0] * w * s, q[1] + b.side[1] * w * s, q[2] + b.side[2] * w * s); const m = [0, 1, 2].map((a) => f[a] * 0.8 + b.side[a] * s * 0.55 + b.d[a] * 0.25 * t + (a === 1 ? 0.35 : 0)); const l = Math.hypot(...m) || 1; n.push(m[0] / l, m[1] / l, m[2] / l); c.push(...col); }
      if (i > 0) { const a = k0 + (i - 1) * 2; if (tip) ix.push(a, a + 1, a + 2); else ix.push(a, a + 1, a + 3, a, a + 3, a + 2); }
    }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3)); g.setIndex(ix); return g;
}
/** One star-topped haircap shoot, height 1, radius ~0.5. */
export function shootGeometry(leaves: number, seg: number, seed = 1): THREE.BufferGeometry {
  const r = mulberry32(seed); const list = [];
  for (let i = 0; i < leaves; i++) {
    const t = i / (leaves - 1), a = i * 2.39996 + r() * 0.5, el = -0.05 + 1.3 * Math.pow(t, 2.4) + r() * 0.2; const ca = Math.cos(a), sa = Math.sin(a); const ce = Math.cos(el), se = Math.sin(el); const y = 0.12 + 0.78 * Math.pow(t, 0.75);
    list.push({ o: [ca * 0.02, y, sa * 0.02] as V3, d: [ca * ce, se, sa * ce] as V3, side: [-sa, 0, ca] as V3, up: [-ca * se, ce, -sa * se] as V3, len: (0.6 - 0.32 * t * t) * (0.85 + 0.3 * r()), w: 0.062 - 0.02 * t, bend: 0.45 * (1 - t), c0: mix3(BASE, MID, 0.25 + t * 0.75), c1: mix3(MID, TIP, Math.min(1, 0.12 + 0.9 * t * t + 0.15 * r())) });
  }
  return blades(list, seg);
}
/** Feather moss frond lying along +x, length 1. */
export function frondGeometry(pairs: number, seg: number): THREE.BufferGeometry {
  const list = []; const C0: V3 = [0.07, 0.1, 0.012], C1: V3 = [0.42, 0.42, 0.05]; const y = (t: number) => 0.06 + 0.26 * Math.sin(t * 2.6);
  list.push({ o: [0, 0.06, 0] as V3, d: [1, 0.02, 0] as V3, side: [0, 0, 1] as V3, up: [0, 1, 0] as V3, len: 1.05, w: 0.022, bend: -0.1, c0: [0.12, 0.06, 0.02] as V3, c1: C1 });
  for (let i = 0; i < pairs; i++) for (const s of [-1, 1]) { const t = (i + 0.4) / pairs, L = 0.42 * Math.pow(Math.sin(Math.PI * (0.18 + 0.78 * t)), 0.8), k = 0.55; const l = Math.hypot(k, 1, 0.12);
    list.push({ o: [t, y(t), 0] as V3, d: [k / l, 0.12 / l, s / l] as V3, side: [1 / Math.hypot(1, k), 0, -s * k / Math.hypot(1, k)] as V3, up: [0, 1, 0] as V3, len: L, w: 0.034, bend: 0.4, c0: mix3(C0, C1, 0.2 + 0.4 * t), c1: mix3(C1, [0.6, 0.6, 0.12], t * 0.6) }); }
  return blades(list, seg);
}
export function mossMaterial(sss = 1): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, side: THREE.DoubleSide, envMapIntensity: 0.85 });
  extend(m, `moss${sss}`, (s) => {
    s.fragmentShader = s.fragmentShader.replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\n #ifdef DOUBLE_SIDED\n normal*=faceDirection; normal=normalize(normal); \n #endif')
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>\n${sssChunk([1.1, 1.15, 0.3], `${sss.toFixed(2)}`)}`);
  });
  return m;
}
