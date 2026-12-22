import * as THREE from 'three';

export type V3 = [number, number, number];
export type ColFn = (u: number, v: number, p: V3) => V3;

/** Integer hash and 2D cellular noise on the CPU, identical on every device. */
export function hash2(x: number, y: number, s = 0): number {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(s + 11, 1103515245);
  h = Math.imul(h ^ (h >>> 13), 1274126177); h = Math.imul(h ^ (h >>> 15), 2246822519);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
/** Returns [distance to nearest cell border (approx), cell hash]. */
export function cells(x: number, y: number, s = 0): [number, number] {
  const xi = Math.floor(x), yi = Math.floor(y); let d1 = 9, d2 = 9, id = 0;
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
    const cx = xi + i, cy = yi + j; const dx = cx + hash2(cx, cy, s) - x, dy = cy + hash2(cx, cy, s + 1) - y; const d = dx * dx + dy * dy;
    if (d < d1) { d2 = d1; d1 = d; id = hash2(cx, cy, s + 2); } else if (d < d2) d2 = d;
  }
  return [Math.sqrt(d2) - Math.sqrt(d1), id];
}

/** Accumulates parametric surfaces into one indexed, vertex-coloured geometry. */
export class Geo {
  private p: number[] = []; private c: number[] = []; private uv: number[] = []; private ix: number[] = [];
  readonly m = new THREE.Matrix4();
  private t = new THREE.Vector3();
  get count() { return this.p.length / 3; }
  set(pos: V3, rot: V3 = [0, 0, 0], scale: number | V3 = 1, order: THREE.EulerOrder = 'YXZ') {
    this.m.compose(new THREE.Vector3(...pos), new THREE.Quaternion().setFromEuler(new THREE.Euler(...rot, order)), typeof scale === 'number' ? new THREE.Vector3(scale, scale, scale) : new THREE.Vector3(...scale));
    return this;
  }
  vert(q: V3, col: V3, u = 0, v = 0): number {
    this.t.set(...q).applyMatrix4(this.m); this.p.push(this.t.x, this.t.y, this.t.z); this.c.push(...col); this.uv.push(u, v); return this.count - 1;
  }
  tri(a: number, b: number, c: number) { this.ix.push(a, b, c); }
  /** Surface fn(u,v), u,v in 0..1. wrap closes u. Collapsed rows (poles) share one vertex. Faces point along dP/dv x dP/du; flip reverses. */
  param(nu: number, nv: number, fn: (u: number, v: number) => V3, col: V3 | ColFn, o: { wrap?: boolean; flip?: boolean } = {}) {
    const cols = o.wrap ? nu : nu + 1; const rows: number[][] = [];
    for (let j = 0; j <= nv; j++) {
      const pts: V3[] = []; for (let i = 0; i < cols; i++) pts.push(fn(i / nu, j / nv));
      const pole = pts.every((q) => Math.abs(q[0] - pts[0][0]) + Math.abs(q[1] - pts[0][1]) + Math.abs(q[2] - pts[0][2]) < 1e-6);
      const at = (i: number) => this.vert(pts[i], typeof col === 'function' ? col(i / nu, j / nv, pts[i]) : col, i / nu, j / nv);
      if (pole) { const k = at(0); rows.push(pts.map(() => k)); } else rows.push(pts.map((_, i) => at(i)));
    }
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
      const i2 = o.wrap ? (i + 1) % nu : i + 1; const a = rows[j][i], b = rows[j][i2], c = rows[j + 1][i], d = rows[j + 1][i2];
      if (o.flip) { if (a !== b) this.tri(a, b, d); if (c !== d) this.tri(a, d, c); } else { if (a !== b) this.tri(a, d, b); if (c !== d) this.tri(a, c, d); }
    }
    return this;
  }
  /** Ellipsoid with outward normals. */
  ball(r: V3, at: V3, col: V3 | ColFn, nu = 20, nv = 12) {
    return this.param(nu, nv, (u, v) => { const a = u * Math.PI * 2, b = v * Math.PI; return [at[0] + r[0] * Math.cos(a) * Math.sin(b), at[1] + r[1] * Math.cos(b), at[2] + r[2] * Math.sin(a) * Math.sin(b)]; }, col, { wrap: true, flip: true });
  }
  /** Tube through points (Catmull-Rom), closed at both ends when capped. */
  tube(pts: V3[], rad: number | ((t: number, a: number) => number), col: V3 | ColFn, nu = 8, nv = 12, cap = true) {
    const cv = new THREE.CatmullRomCurve3(pts.map((q) => new THREE.Vector3(...q))); const fr = cv.computeFrenetFrames(nv, false);
    const P: THREE.Vector3[] = []; for (let j = 0; j <= nv; j++) P.push(cv.getPointAt(j / nv));
    const rf = typeof rad === 'number' ? () => rad : rad; const n2 = cap ? nv + 2 : nv;
    return this.param(nu, n2, (u, v) => {
      const j0 = Math.round(v * n2); const j = cap ? Math.min(nv, Math.max(0, j0 - 1)) : j0; const end = cap && (j0 === 0 || j0 === n2);
      const a = u * Math.PI * 2, r = end ? 0 : rf(j / nv, a), n = fr.normals[j], b = fr.binormals[j], c = Math.cos(a) * r, s = Math.sin(a) * r, p = P[j];
      return [p.x + n.x * c + b.x * s, p.y + n.y * c + b.y * s, p.z + n.z * c + b.z * s];
    }, col, { wrap: true, flip: true });
  }
  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setIndex(this.ix); g.computeVertexNormals(); return g;
  }
}

/** Sampled height grid with bilinear lookup; also a zero-triangle raycast target that hugs it. */
export class HeightGrid {
  readonly h: Float32Array;
  constructor(readonly n: number, readonly ext: number, fn: (x: number, z: number) => number) {
    this.h = new Float32Array((n + 1) * (n + 1));
    for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) this.h[j * (n + 1) + i] = fn((i / n * 2 - 1) * ext, (j / n * 2 - 1) * ext);
  }
  at(x: number, z: number): number {
    const n = this.n, a = Math.min(n - 1e-3, Math.max(0, (x / this.ext * 0.5 + 0.5) * n)), b = Math.min(n - 1e-3, Math.max(0, (z / this.ext * 0.5 + 0.5) * n));
    const i = Math.floor(a), j = Math.floor(b), u = a - i, v = b - j, k = j * (n + 1) + i, h = this.h;
    return (h[k] * (1 - u) + h[k + 1] * u) * (1 - v) + (h[k + n + 1] * (1 - u) + h[k + n + 2] * u) * v;
  }
  normal(x: number, z: number, e = this.ext / this.n * 2): THREE.Vector3 {
    return new THREE.Vector3(this.at(x - e, z) - this.at(x + e, z), 2 * e, this.at(x, z - e) - this.at(x, z + e)).normalize();
  }
  /** Invisible pick target: marches rays through the grid within radius `r`. */
  pickable(top: number, bottom: number, r = 14): THREE.Object3D {
    const self = this; const o = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial()); o.visible = false;
    o.raycast = (rc: THREE.Raycaster, hits: THREE.Intersection[]) => {
      const { origin: O, direction: D } = rc.ray; if (D.y > -1e-4) return;
      let t = Math.max(rc.near, (top - O.y) / D.y); const tEnd = Math.min(rc.far, (bottom - O.y) / D.y); const step = 0.06; let prev = t;
      for (; t <= tEnd; t += step) {
        const x = O.x + D.x * t, z = O.z + D.z * t;
        if (Math.hypot(x, z) < r && O.y + D.y * t < self.at(x, z)) {
          let a = prev, b = t; for (let k = 0; k < 12; k++) { const m = (a + b) / 2; if (O.y + D.y * m < self.at(O.x + D.x * m, O.z + D.z * m)) b = m; else a = m; }
          const p = new THREE.Vector3().copy(D).multiplyScalar(b).add(O);
          hits.push({ distance: b, point: p, object: o, face: { a: 0, b: 0, c: 0, normal: self.normal(p.x, p.z), materialIndex: 0 } }); return;
        }
        prev = t;
      }
    };
    return o;
  }
}
export const mix3 = (a: V3, b: V3, t: number): V3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
export const mul3 = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
