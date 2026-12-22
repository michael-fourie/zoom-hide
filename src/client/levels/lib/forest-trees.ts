/** Leaf atlas (drawn from real leaf geometry) and tree crown geometry shared by levels 0 and 1. */
import * as THREE from 'three';
import { clamp, fbm3, mulberry32, smoothstep } from '../../engine/kit';
import { memo } from './forest-common';

/* ---------- growable geometry ---------- */
export class Geo {
  p: number[] = []; n: number[] = []; uv: number[] = []; c: number[] = []; i: number[] = [];
  vert(p: THREE.Vector3, n: THREE.Vector3, u: number, v: number, c: number): number { this.p.push(p.x, p.y, p.z); this.n.push(n.x, n.y, n.z); this.uv.push(u, v); this.c.push(c, c, c); return this.p.length / 3 - 1; }
  quadIdx(a: number, b: number, c: number, d: number) { this.i.push(a, b, c, a, c, d); }
  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3)); g.setIndex(this.i); return g;
  }
}
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

/* ---------- atlas: tiles 0 broadleaf spray | 1 conifer branch (stem along +u) | 2 dense foliage | 3 small-leaved spray ---------- */
export type Tile = 0 | 1 | 2 | 3;
export const tileUV = (t: Tile, u: number, v: number): [number, number] => { const e = 0.012; return [((t & 1) + e + u * (1 - 2 * e)) / 2, ((t >> 1) + e + v * (1 - 2 * e)) / 2]; };
export interface Atlas { map: THREE.Texture; normal: THREE.Texture; size: number }

class LeafDraw {
  p: number[] = []; l: number[] = []; t: number[] = []; idx: number[] = []; z = 0;
  /** Leaf from (x,y) towards angle a; len, half-width w; tone multiplies albedo, hue shifts warm(+)/cool(-). */
  leaf(x: number, y: number, a: number, len: number, w: number, tone: number, hue: number, fold = 0.35, shape = 0.42, curl = 0) {
    const c = Math.cos(a), s = Math.sin(a), N = 7, b = this.p.length / 3; this.z += 0.0004;
    for (let i = 0; i <= N; i++) {
      const t = i / N; const k = t < shape ? t / shape : 1 - (t - shape) / (1 - shape); const hw = w * Math.pow(Math.max(0, Math.sin((k * Math.PI) / 2)), 0.8); const cy = curl * t * t * len;
      for (const sd of [-1, 0, 1]) { const lx = t * len, ly = sd * hw + cy; this.p.push(x + lx * c - ly * s, y + lx * s + ly * c, this.z + Math.abs(sd) * hw * fold * 0.02); this.l.push(t, sd, fold * sd, a); this.t.push(tone, hue, 0); }
    }
    for (let i = 0; i < N; i++) for (let k = 0; k < 2; k++) { const q = b + i * 3 + k; this.idx.push(q, q + 3, q + 4, q, q + 4, q + 1); }
  }
  stick(x0: number, y0: number, x1: number, y1: number, w0: number, w1: number, tone = 0.5) {
    const a = Math.atan2(y1 - y0, x1 - x0), sx = -Math.sin(a), sy = Math.cos(a), b = this.p.length / 3; this.z += 0.0004;
    for (const [x, y, w] of [[x0, y0, w0], [x1, y1, w1]]) for (const sd of [-1, 0, 1]) { this.p.push(x + sx * sd * w, y + sy * sd * w, this.z); this.l.push(0.5, sd, sd * 0.9, a); this.t.push(tone, 0, 1); }
    for (let k = 0; k < 2; k++) this.idx.push(b + k, b + 3 + k, b + 4 + k, b + k, b + 4 + k, b + 1 + k);
  }
  render(renderer: THREE.WebGLRenderer, size: number | [number, number], view: [number, number], mode: 0 | 1, clear: [number, number, number]): THREE.Texture {
    const [w, h] = Array.isArray(size) ? size : [size, size];
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute('l', new THREE.Float32BufferAttribute(this.l, 4)); g.setAttribute('t', new THREE.Float32BufferAttribute(this.t, 3)); g.setIndex(this.idx);
    const m = new THREE.ShaderMaterial({ side: THREE.DoubleSide,
      vertexShader: 'attribute vec4 l; attribute vec3 t; varying vec4 vl; varying vec3 vt; varying vec2 pp; void main(){ vl=l; vt=t; pp=position.xy; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
      fragmentShader: `varying vec4 vl; varying vec3 vt; varying vec2 pp; void main(){ float s=abs(vl.y); float ribs=abs(fract(vl.x*7.+s*1.6)-.5)*2.;
        ${mode === 0 ? `vec3 c=vec3(.62,.66,.5); c*=1.-.16*smoothstep(.75,1.,ribs)*(1.-vt.z); c=mix(c,vec3(.8,.82,.6),smoothstep(.12,.03,s)*.55*(1.-vt.z)); c*=.72+.34*vl.x; c*=.86+.2*step(0.,vl.y);
          c*=vec3(1.+vt.y,1.+vt.y*.25,1.-vt.y*.6); if(vt.z>.5) c=vec3(.42,.33,.24); c*=vt.x; gl_FragColor=vec4(sqrt(clamp(c,0.,1.)),1.);`
      : `vec3 n=normalize(vec3(-vl.x*.35+.12,vl.z*1.1+(ribs-.5)*.16*(1.-vt.z),1.)); float a=vl.w; n.xy=vec2(n.x*cos(a)-n.y*sin(a),n.x*sin(a)+n.y*cos(a)); gl_FragColor=vec4(n*.5+.5,1.);`} }` });
    const rt = new THREE.WebGLRenderTarget(w, h, { samples: 4, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, anisotropy: 4 });
    const sc = new THREE.Scene(); const me = new THREE.Mesh(g, m); me.frustumCulled = false; sc.add(me);
    // clearing premultiplies, so paint the zero-alpha background explicitly: black there would outline every leaf
    const bg = new THREE.Mesh(new THREE.PlaneGeometry(view[0], view[1]), new THREE.ShaderMaterial({ depthWrite: false, blending: THREE.NoBlending, vertexShader: 'void main(){ gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }', fragmentShader: `void main(){ gl_FragColor=vec4(${clear.map((v) => v.toFixed(3)).join(',')},0.); }` })); bg.position.set(view[0] / 2, view[1] / 2, -5); bg.renderOrder = -1; sc.add(bg); const cam = new THREE.OrthographicCamera(0, view[0], view[1], 0, -10, 10);
    const prev = renderer.getRenderTarget(), pc = renderer.getClearColor(new THREE.Color()), pa = renderer.getClearAlpha();
    renderer.setRenderTarget(rt); renderer.setClearColor(new THREE.Color(...clear), 0); renderer.clear(); renderer.render(sc, cam); renderer.setRenderTarget(prev); renderer.setClearColor(pc, pa); g.dispose(); m.dispose();
    return rt.texture;
  }
}
export { LeafDraw };

export function leafAtlas(renderer: THREE.WebGLRenderer, size: number): Atlas {
  return memo(renderer, 'atlas', () => {
    const d = new LeafDraw(); const r = mulberry32(991); const g = () => (r() + r() + r()) / 1.5 - 1;
    const spray = (ox: number, oy: number, n: number, len: number, wr: number, R: number) => {
      for (let i = 0; i < 9; i++) { const a = (i / 9) * 6.28 + r(); d.stick(ox + 0.5, oy + 0.5, ox + 0.5 + Math.cos(a) * R * 0.8, oy + 0.5 + Math.sin(a) * R * 0.8, 0.006, 0.002); }
      for (let i = 0; i < n; i++) { const k = 1 - i / n; const a = r() * 6.283, q = Math.sqrt(k) * R * (0.75 + r() * 0.3); const L = len * (0.75 + r() * 0.5); const fx = Math.min(q, 0.47 - L * 0.5); const lay = 1 - k;
        d.leaf(ox + 0.5 + Math.cos(a) * fx, oy + 0.5 + Math.sin(a) * fx, a + g() * 1.3, L, L * wr, 0.26 + 0.78 * lay * lay + g() * 0.14, g() * 0.2, 0.3 + r() * 0.3); }
    };
    spray(0, 0, 170, 0.105, 0.31, 0.44); spray(1, 1, 330, 0.066, 0.34, 0.45);
    // conifer branch
    { const ox = 1, oy = 0; d.stick(ox + 0.0, oy + 0.5, ox + 0.96, oy + 0.5, 0.01, 0.002, 0.7);
      const needles = (x0: number, y0: number, a: number, L: number, nl: number, tone: number) => { const n = Math.round(L * 105); d.stick(x0, y0, x0 + Math.cos(a) * L, y0 + Math.sin(a) * L, 0.004, 0.001, 0.8);
        for (let i = 0; i < n; i++) { const t = (i + r()) / n; for (const sd of [-1, 1]) d.leaf(x0 + Math.cos(a) * L * t, y0 + Math.sin(a) * L * t, a + sd * (0.85 - 0.35 * t + g() * 0.25), nl * (1.05 - 0.35 * t), nl * 0.042, tone * (0.5 + 0.62 * t) + g() * 0.1, g() * 0.15 + t * 0.12, 0.2); } };
      for (let i = 0; i < 11; i++) { const t = i / 11; for (const sd of [-1, 1]) { const L = (0.40 * Math.pow(1 - t, 0.75) + 0.06) * (0.85 + r() * 0.25) * smoothstep(-0.12, 0.12, t); const a = sd * (0.95 - 0.25 * t + g() * 0.12); needles(ox + 0.03 + t * 0.88, oy + 0.5, a, Math.min(L, 0.46 / Math.abs(Math.sin(a))), 0.046, 0.85); } }
      needles(ox + 0.03, oy + 0.5, 0, 0.9, 0.05, 1.0); }
    // dense tile: overlapping leaves out to and past the edges, wrapped
    { const ox = 0, oy = 1; for (let i = 0; i < 2600; i++) { const k = i / 2600; const L = 0.055 * (0.7 + r() * 0.6); const x = r() * 1.04 - 0.02, y = r() * 1.04 - 0.02; const a = r() * 6.28; const ex = clamp(x, 0.0, 0.98), ey = clamp(y, 0.0, 0.98); const tx = clamp(ex + Math.cos(a) * L, 0, 1), ty = clamp(ey + Math.sin(a) * L, 0, 1); const LL = Math.hypot(tx - ex, ty - ey); if (LL < 0.012) continue; d.leaf(ox + ex, oy + ey, Math.atan2(ty - ey, tx - ex), LL, L * 0.27, 0.32 + 0.62 * k + g() * 0.1, g() * 0.2, 0.4); } }
    const map = d.render(renderer, size, [2, 2], 0, [0.62, 0.64, 0.55]); const normal = d.render(renderer, size / 2, [2, 2], 1, [0.5, 0.5, 1]);
    return { map, normal, size };
  });
}

/* ---------- crowns. Unit tree: base at y=0, height ~1. ---------- */
export interface CrownSpec { seed: number; lumps: number; rx: number; ry: number; cy: number; tile: Tile }
/** Surface radius of a lumpy crown along dir from its centre. */
function crownFn(s: CrownSpec): (d: THREE.Vector3) => number {
  const r = mulberry32(s.seed); const L: { c: THREE.Vector3; r: number }[] = [{ c: V(), r: 0.60 }];
  for (let i = 0; i < s.lumps; i++) { const y = 1 - ((i + 0.5) / s.lumps) * 1.35, a = i * 2.399 + r() * 0.9, q = Math.sqrt(Math.max(0, 1 - y * y)); const R = 0.50 + r() * 0.26; L.push({ c: V(Math.cos(a) * q * R, y * R, Math.sin(a) * q * R), r: 0.27 + r() * 0.2 }); }
  return (d) => { let m = 0; for (const l of L) { const b = d.dot(l.c), q = b * b - l.c.lengthSq() + l.r * l.r; if (q > 0) m = Math.max(m, b + Math.sqrt(q)); } return m * (0.94 + 0.14 * fbm3(d.x * 3 + s.seed, d.y * 3, d.z * 3, 3)); };
}
/** leafy: real leaf size instead of the oversized leaves that read well from the air. */
export interface Detail { core: number; cards: number; size: number; leafy?: boolean }
export function broadleaf(s: CrownSpec, d: Detail): THREE.BufferGeometry {
  const g = new Geo(), f = crownFn(s), r = mulberry32(s.seed + 7); const S = V(s.rx, s.ry, s.rx);
  const at = (q: THREE.Vector3, k: number) => V(q.x * S.x * k, s.cy + q.y * S.y * k, q.z * S.z * k);
  const t1 = V(), t2 = V();
  const info = (q: THREE.Vector3) => {
    const R = f(q); t1.set(-q.z, 0.001, q.x).normalize(); t2.crossVectors(q, t1).normalize(); const e = 0.16; const h = [0, 0, 0, 0].map((_, i) => { const o = i < 2 ? t1 : t2, sg = i % 2 ? 1 : -1; return f(q.clone().addScaledVector(o, sg * e).normalize()); });
    const n = q.clone().addScaledVector(t1, ((h[0] - h[1]) / (2 * e)) * 0.75).addScaledVector(t2, ((h[2] - h[3]) / (2 * e)) * 0.75); n.y += 0.18; n.normalize();
    const w = [0, 1, 2, 3, 4].map((i) => { const a = i * 1.2566; return f(q.clone().addScaledVector(t1, Math.cos(a) * 0.42).addScaledVector(t2, Math.sin(a) * 0.42).normalize()); }).reduce((a, b) => a + b, 0) / 5;
    const ao = clamp(0.72 + (R / w - 1) * 3.0, 0.2, 1.15) * (0.42 + 0.58 * smoothstep(-0.7, 0.55, q.y)); return { R, n, ao };
  };
  if (d.core > 0) { // opaque inner hull
    const ico = new THREE.IcosahedronGeometry(1, d.core); const p = ico.attributes.position;
    for (let i = 0; i < p.count; i += 3) { const sz = d.leafy ? 0.8 : 0.38, u0 = r() * (0.98 - sz), v0 = r() * (0.98 - sz); const id = [0, 1, 2].map((k) => { const q = V().fromBufferAttribute(p, i + k).normalize(); const o = info(q); const [u, v] = tileUV(2, u0 + (k === 1 ? sz : 0), v0 + (k === 2 ? sz : 0)); return g.vert(at(q, o.R * (d.cards ? 0.92 : 1)), o.n, u, v, o.ao * (d.cards ? 0.55 : 0.95)); }); g.i.push(...id); }
    ico.dispose();
  }
  const N = d.cards;
  for (let i = 0; i < N; i++) {
    const y = 1 - ((i + 0.5) / N) * 1.55, a = i * 2.39996 + r() * 0.5, q0 = Math.sqrt(Math.max(0, 1 - y * y)); const q = V(Math.cos(a) * q0, y, Math.sin(a) * q0); const o = info(q);
    const tilt = i % 4 === 3 ? 0.85 : d.leafy ? 0.6 : 0.42; const cn = o.n.clone().add(V((r() - 0.5) * 2 * tilt, (r() - 0.5) * 2 * tilt, (r() - 0.5) * 2 * tilt)).normalize();
    const ax = V(r() - 0.5, r() - 0.5, r() - 0.5).cross(cn).normalize(), ay = V().crossVectors(cn, ax); const h = d.size * (0.7 + r() * 0.65) * 0.5; const c = at(q, o.R * (d.leafy ? 0.9 + r() * 0.19 : 0.95 + r() * 0.09)); const nn = o.n.clone().multiplyScalar(0.72).addScaledVector(cn, 0.28).normalize(); const br = o.ao * (0.88 + r() * 0.26);
    const ids = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]) => { const pp = c.clone().addScaledVector(ax, u * h).addScaledVector(ay, v * h); const vn = nn.clone().addScaledVector(ax, u * 0.22).addScaledVector(ay, v * 0.22).normalize(); return g.vert(pp, vn, ...tileUV(d.leafy ? 3 : s.tile, u * 0.5 + 0.5, v * 0.5 + 0.5), br * (0.92 + 0.1 * v)); });
    g.quadIdx(ids[0], ids[1], ids[2], ids[3]);
  }
  return g.build();
}
/** Low-poly hull of the same crown for raycasts. */
export function crownProxy(s: CrownSpec, detail = 1): THREE.BufferGeometry {
  const f = crownFn(s); const ico = new THREE.IcosahedronGeometry(1, detail); const p = ico.attributes.position as THREE.BufferAttribute; const q = V();
  for (let i = 0; i < p.count; i++) { q.fromBufferAttribute(p, i).normalize(); const R = f(q) * 1.02; p.setXYZ(i, q.x * s.rx * R, s.cy + q.y * s.ry * R, q.z * s.rx * R); }
  ico.computeVertexNormals(); return ico;
}
export interface ConiferSpec { seed: number; r: number; base: number; droop: number }
export function conifer(s: ConiferSpec, layers: number, per: number, seg: number): THREE.BufferGeometry {
  const g = new Geo(), r = mulberry32(s.seed);
  // trunk and shaded heart
  const cone = (r0: number, y0: number, y1: number, n: number, c: number) => { const top = V(0, y1, 0); for (let i = 0; i < n; i++) { const a = (i / n) * 6.283, b = ((i + 1) / n) * 6.283; const A = V(Math.cos(a) * r0, y0, Math.sin(a) * r0), B = V(Math.cos(b) * r0, y0, Math.sin(b) * r0); const nA = V(Math.cos(a), 0.4, Math.sin(a)).normalize(), nB = V(Math.cos(b), 0.4, Math.sin(b)).normalize(); g.i.push(g.vert(A, nA, ...tileUV(2, 0.2, 0.2), c * 0.6), g.vert(top, V(0, 1, 0), ...tileUV(2, 0.5, 0.9), c), g.vert(B, nB, ...tileUV(2, 0.8, 0.2), c * 0.6)); } };
  if (layers > 4) cone(0.02, 0, 0.92, 5, 0.22); cone(s.r * 0.4, s.base * 0.95, 0.74, layers > 4 ? 7 : 4, 0.2);
  for (let l = 0; l < layers; l++) {
    const t = l / (layers - 1); const y = s.base + (0.94 - s.base) * Math.pow(t, 0.92); const R = s.r * Math.pow(1 - t, 0.82) * (0.9 + r() * 0.2) + 0.035; const n = Math.max(4, Math.round(per * (1 - t * 0.45))); const off = r() * 6.28;
    for (let i = 0; i < n; i++) {
      const a = off + ((i + (r() - 0.5) * 0.45) / n) * 6.283, L = R * (0.82 + r() * 0.32); const out = V(Math.cos(a), 0, Math.sin(a)), side = V(-Math.sin(a), 0, Math.cos(a)); const w = L * 0.46 + 0.012; const d0 = -s.droop * (1 - t * 2.1) + (r() - 0.5) * 0.18; const roll = (r() - 0.5) * 0.5;
      const sd = side.clone().addScaledVector(V(0, 1, 0), roll).normalize(); let pr: number[] = []; const p = V(0, Math.min(0.96, y + (r() - 0.5) * (0.85 / layers)), 0);
      for (let k = 0; k <= seg; k++) { const u = k / seg; const q = p.clone().addScaledVector(out, L * u).addScaledVector(V(0, 1, 0), L * (d0 * u + 0.32 * s.droop * u * u)); const nn = V().copy(out).multiplyScalar(0.62 * (0.4 + u)).add(V(0, 0.75, 0)).normalize(); const c = (0.22 + 0.85 * u) * (0.55 + 0.5 * t);
        const cu = [-1, 1].map((e) => g.vert(q.clone().addScaledVector(sd, e * w), nn.clone().addScaledVector(side, e * 0.35).normalize(), ...tileUV(1, u, 0.5 + e * 0.5), c)); if (k) g.quadIdx(pr[0], cu[0], cu[1], pr[1]); pr = cu; }
    }
  }
  for (let i = 0; i < 2; i++) { const a = i * 1.57 + 0.4; const sd = V(Math.cos(a), 0, Math.sin(a)); const ids = [[0, -1], [1, -1], [1, 1], [0, 1]].map(([u, v]) => g.vert(V(0, 0.88 + u * 0.15, 0).addScaledVector(sd, v * 0.035), V(-SUNISH.x, 0.7, -SUNISH.z).normalize(), ...tileUV(1, u, 0.5 + v * 0.5), 1)); g.quadIdx(ids[0], ids[1], ids[2], ids[3]); }
  return g.build();
}
const SUNISH = V(0.5, 0, 0.1);
export function coniferProxy(s: ConiferSpec, n = 8): THREE.BufferGeometry {
  const g = new Geo(); const rows: [number, number][] = [[s.base * 0.9, s.r * 0.82], [s.base + 0.35 * (0.94 - s.base), s.r * 0.62], [0.96, 0.02]]; let pr: number[] = [];
  rows.forEach(([y, R], k) => { const ro: number[] = []; for (let i = 0; i <= n; i++) { const a = (i / n) * 6.283; ro.push(g.vert(V(Math.cos(a) * R, y, Math.sin(a) * R), V(Math.cos(a), 0.4, Math.sin(a)).normalize(), 0, 0, 1)); } if (k) for (let i = 0; i < n; i++) g.quadIdx(pr[i], ro[i], ro[i + 1], pr[i + 1]); pr = ro; });
  return g.build();
}
/** Opaque ragged cone: throws a spruce-shaped shadow without speckling the tree itself. */
export function coniferShade(s: ConiferSpec, layers = 9, n = 18): THREE.BufferGeometry {
  const g = new Geo(); let pr: number[] = []; const N = layers * 2; for (let k = 0; k <= N; k++) { const t = k / N, y = s.base + (0.97 - s.base) * t, R0 = s.r * Math.pow(1 - t, 0.85) * (k & 1 ? 0.62 : 0.95) + 0.004; const ro: number[] = []; for (let i = 0; i <= n; i++) { const a = (i / n) * 6.2832, R = R0 * (0.78 + 0.22 * Math.sin((i % n) * 2.4 + (k >> 1) * 1.9)); ro.push(g.vert(V(Math.cos(a) * R, y, Math.sin(a) * R), V(0, 1, 0), 0, 0, 1)); } if (k) for (let i = 0; i < n; i++) g.quadIdx(pr[i], ro[i], ro[i + 1], pr[i + 1]); pr = ro; }
  return g.build();
}
/** Generic bent tube: points with radii; uv.x wraps `ur` times, uv.y runs with length * vr. */
export function tube(g: Geo, pts: THREE.Vector3[], rad: (i: number, a: number) => number, n: number, ur: number, vr: number, col = 1, cap = false) {
  let pr: number[] = [], len = 0; const T = V(), A = V(1, 0, 0), B = V();
  for (let k = 0; k < pts.length; k++) {
    T.subVectors(pts[Math.min(pts.length - 1, k + 1)], pts[Math.max(0, k - 1)]).normalize(); if (k === 0) { A.set(Math.abs(T.x) < 0.8 ? 1 : 0, 0, Math.abs(T.x) < 0.8 ? 0 : 1); } A.addScaledVector(T, -A.dot(T)).normalize(); B.crossVectors(T, A); if (k) len += pts[k].distanceTo(pts[k - 1]);
    const ro: number[] = []; for (let i = 0; i <= n; i++) { const a = ((i % n) / n) * 6.28318; const nn = A.clone().multiplyScalar(Math.cos(a)).addScaledVector(B, Math.sin(a)); ro.push(g.vert(pts[k].clone().addScaledVector(nn, rad(k, a)), nn, (i / n) * ur, len * vr, col)); }
    if (k) for (let i = 0; i < n; i++) g.quadIdx(pr[i], pr[i + 1], ro[i + 1], ro[i]); pr = ro;
  }
  if (cap) { const e = pts[pts.length - 1]; const c = g.vert(e.clone(), T.clone(), 0.31, 0.31, col * 1.7); const ring = pr.map((q, i) => g.vert(V(g.p[q * 3], g.p[q * 3 + 1], g.p[q * 3 + 2]), T.clone(), 0.31 + 0.02 * Math.cos(i), 0.31 + 0.02 * Math.sin(i), col * 1.2)); for (let i = 0; i < n; i++) g.i.push(c, ring[i], ring[i + 1]); }
}
export function snag(seed: number): THREE.BufferGeometry {
  const g = new Geo(), r = mulberry32(seed); const lean = V((r() - 0.5) * 0.12, 1, (r() - 0.5) * 0.12); const H = 0.95; const pts = Array.from({ length: 8 }, (_, i) => lean.clone().multiplyScalar((i / 7) * H).add(V((r() - 0.5) * 0.02, 0, (r() - 0.5) * 0.02)));
  tube(g, pts, (i) => 0.045 * (1 - (i / 7) * 0.8) * (i === 0 ? 1.5 : 1), 7, 1, 3, 1, true);
  for (let i = 0; i < 11; i++) { const t = 0.35 + (i / 11) * 0.6; const b = lean.clone().multiplyScalar(t * H); const a = i * 2.4 + r(); const L = (0.12 + r() * 0.2) * (1.25 - t); const o = V(Math.cos(a), 0.35 + r() * 0.5, Math.sin(a)); const m = b.clone().addScaledVector(o, L * 0.55).add(V((r() - 0.5) * 0.04, 0, (r() - 0.5) * 0.04)); const e = b.clone().addScaledVector(o, L).add(V((r() - 0.5) * 0.06, 0.05 * r(), (r() - 0.5) * 0.06)); tube(g, [b, m, e], (k) => 0.014 * (1 - k * 0.42), 4, 1, 3);
    const o2 = o.clone().add(V((r() - 0.5) * 1.6, 0.2, (r() - 0.5) * 1.6)); tube(g, [m, m.clone().addScaledVector(o2, L * 0.4)], (k) => 0.007 * (1 - k * 0.7), 3, 1, 3); }
  const G = g.build(); G.computeVertexNormals(); return G;
}
export const CROWNS: CrownSpec[] = [
  { seed: 11, lumps: 9, rx: 0.42, ry: 0.36, cy: 0.62, tile: 0 },
  { seed: 23, lumps: 13, rx: 0.50, ry: 0.33, cy: 0.62, tile: 3 },
  { seed: 37, lumps: 7, rx: 0.30, ry: 0.42, cy: 0.58, tile: 3 },
];
export const CONIFERS: ConiferSpec[] = [{ seed: 5, r: 0.27, base: 0.12, droop: 0.42 }, { seed: 9, r: 0.20, base: 0.16, droop: 0.62 }];

export function leafMat(at: Atlas, q: number): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ map: at.map, normalMap: at.normal, normalScale: new THREE.Vector2(0.9, 0.9), roughness: 0.7, metalness: 0, vertexColors: true, side: THREE.DoubleSide, alphaTest: 0.48, alphaToCoverage: q > 0, envMapIntensity: 0.8 });
}
