import * as THREE from 'three';
import type { PoseInfo } from './types';
import { bodyMesh } from './body';
import { ANKLE, ARM, BONES, HIP, JOINT, KNEE, PARENT, type V3 } from './skeleton';

/**
 * Limb directions are absolute in pose space (left side; the right mirrors unless given).
 * Trunk bends are degrees: +x folds forwards, +z leans to the character's right.
 * `lay` finally rotates the whole figure (turned about its own axis, then tipped over) so that +Y is away from the surface.
 */
interface Limb { a: V3; b?: V3; c?: V3 }
interface PoseDef extends PoseInfo {
  root?: V3; spine?: V3; chest?: V3; head?: V3;
  arm: Limb; armR?: Limb; leg: Limb; legR?: Limb; lay?: V3;
  /** 'up': stays vertical on slopes and backs on to walls. 'flat': hugs the surface, head uphill. */
  base: 'up' | 'flat';
}
const DEFS: PoseDef[] = [
  { id: 'stand', name: 'Stand', base: 'up', arm: { a: [0.42, -1, 0], b: [0.16, -1, 0.14] }, leg: { a: [0.07, -1, 0], b: [0.03, -1, 0], c: [0.18, 0, 1] } },
  { id: 'crouch', name: 'Crouch', base: 'up', root: [22, 0, 0], spine: [20, 0, 0], chest: [14, 0, 0], head: [-34, 0, 0],
    arm: { a: [0.5, -0.8, 0.62], b: [-0.3, -0.75, 0.55] }, leg: { a: [0.5, 0.12, 1], b: [-0.08, -1, -0.5], c: [0.35, 0, 1] } },
  { id: 'ball', name: 'Ball', base: 'up', root: [14, 0, 0], spine: [38, 0, 0], chest: [36, 0, 0], head: [34, 0, 0],
    arm: { a: [0.5, -0.8, 0.66], b: [-0.42, -0.62, 0.42], c: [-0.9, -0.3, 0.3] }, leg: { a: [0.34, 0.5, 1], b: [-0.12, -1, -0.42], c: [0.1, -0.12, 1] } },
  { id: 'starfish', name: 'Starfish', base: 'flat', lay: [-90, 0, 0], arm: { a: [1, 0.36, -0.06] }, leg: { a: [0.62, -1, -0.02], b: [0.62, -1, -0.02], c: [0.55, -0.35, 0.75] } },
  { id: 'back', name: 'Flat on back', base: 'flat', lay: [-90, 0, 0], arm: { a: [0.46, -1, -0.12], b: [0.2, -1, -0.02] }, leg: { a: [0.08, -1, 0], b: [0.05, -1, 0], c: [0.35, -0.4, 0.85] } },
  { id: 'belly', name: 'Flat on belly', base: 'flat', lay: [-90, 180, 0], head: [-6, 52, 0],
    arm: { a: [1, 0.2, 0.12], b: [0.12, 1, 0.2] }, leg: { a: [0.2, -1, 0.02], b: [0.16, -1, 0.02], c: [1, -0.5, 0.1] } },
  { id: 'sit', name: 'Sit', base: 'up', root: [-6, 0, 0], spine: [6, 0, 0], chest: [6, 0, 0], head: [2, 0, 0],
    arm: { a: [0.5, -1, 0.1], b: [0, -0.62, 0.8] }, leg: { a: [0.36, -0.04, 1], b: [0.22, -0.1, 1], c: [0.3, 0.9, 0.42] } },
  { id: 'cling', name: 'Gecko cling', base: 'flat', lay: [-90, 180, 0], root: [0, 0, 5], chest: [0, 0, -8], head: [-20, 0, 0],
    arm: { a: [1, 0.5, 0.2], b: [0.12, 1, 0.22] }, armR: { a: [-1, -0.05, 0.2], b: [-0.42, 1, 0.22] },
    leg: { a: [1, -0.32, 0.16], b: [0.1, -1, 0.12], c: [1, 0.1, 0.12] }, legR: { a: [-0.9, -0.85, 0.12], b: [-0.12, -1, 0.1], c: [-1, -0.1, 0.12] } },
  { id: 'arch', name: 'Arch', base: 'up', root: [72, 0, 0], spine: [22, 0, 0], chest: [18, 0, 0], head: [22, 0, 0],
    arm: { a: [0.34, -1, 0.42], b: [0.12, -1, 0.3], c: [0.1, -0.35, 1] }, leg: { a: [0.22, -1, -0.3], b: [0.1, -1, -0.34], c: [0.2, 0, 1] } },
  { id: 'tree', name: 'Tree', base: 'up', chest: [0, 0, 4], head: [0, 0, -8],
    arm: { a: [1, 0.42, 0], b: [0.5, 1, 0.1] }, armR: { a: [-0.8, 0.75, 0], b: [-1, 0.42, -0.1] }, leg: { a: [0.02, -1, 0], b: [-0.05, -1, 0], c: [0.25, 0, 1] } },
  { id: 'lean', name: 'Lean', base: 'up', root: [0, 0, 15], spine: [0, 0, 7], chest: [0, 0, 6], head: [0, 0, -14],
    arm: { a: [0.3, -1, 0.25], b: [-0.1, -1, 0.5] }, armR: { a: [-1, 0.32, 0.05], b: [-0.32, 1, 0.05] },
    leg: { a: [0.34, -1, 0.04], b: [0.3, -1, 0], c: [0.3, 0, 1] }, legR: { a: [0.22, -1, 0.02], b: [0.26, -1, -0.04], c: [-0.1, 0, 1] } },
  { id: 'side', name: 'Side sleeper', base: 'flat', lay: [-90, 90, 0], spine: [10, 0, 0], chest: [12, 0, 0], head: [10, 0, 10],
    arm: { a: [0.1, -0.5, 1], b: [-0.36, 0.2, 1] }, armR: { a: [-0.2, 0.05, 1], b: [0.06, 1, 0.75] },
    leg: { a: [0.02, -0.5, 1], b: [-0.12, -1, -0.5], c: [0, -0.8, 0.6] }, legR: { a: [0.03, -1, 0.42], b: [0.06, -1, -0.4], c: [0, -0.8, 0.6] } },
  { id: 'log', name: 'Log', base: 'flat', lay: [-90, 0, 0], arm: { a: [0.42, 1, 0.02], b: [-0.05, 1, 0.02], c: [-0.3, 1, 0] }, leg: { a: [-0.02, -1, 0], b: [-0.04, -1, 0], c: [0.02, -0.92, 0.4] } },
  { id: 'pebble', name: 'Pebble', base: 'up', root: [68, 0, 0], spine: [20, 0, 0], chest: [16, 0, 0], head: [14, 0, 0],
    arm: { a: [0.62, -0.42, 0.75], b: [-0.1, -0.35, 1] }, leg: { a: [0.36, -0.62, 1], b: [-0.05, -0.12, -1], c: [0.1, -0.2, -1] } },
  { id: 'headstand', name: 'Headstand', base: 'up', root: [180, 0, 0], arm: { a: [0.3, -1, 0.02], b: [0.06, -1, 0], c: [0.1, -0.3, 1] },
    leg: { a: [0.42, 1, 0.1], b: [0.1, 1, -0.3], c: [0.15, 1, 0.3] }, legR: { a: [-0.3, 1, -0.35], b: [-0.05, 1, -0.75], c: [-0.1, 1, 0] } },
];
export const POSES: PoseInfo[] = DEFS.map(({ id, name }) => ({ id, name }));
const clampPose = (p: number) => (Number.isInteger(p) && p >= 0 && p < DEFS.length ? p : 0);

const D = Math.PI / 180;
const vec = (v: V3) => new THREE.Vector3(v[0], v[1], v[2]);
const euler = (v: V3 | undefined, order: THREE.EulerOrder = 'XYZ') => (v ? new THREE.Quaternion().setFromEuler(new THREE.Euler(v[0] * D, v[1] * D, v[2] * D, order)) : new THREE.Quaternion());
const align = (from: THREE.Vector3, to: V3 | THREE.Vector3) => new THREE.Quaternion().setFromUnitVectors(from.clone().normalize(), (to instanceof THREE.Vector3 ? to.clone() : vec(to)).normalize());

export interface PosedGeometry { geometry: THREE.BufferGeometry; /** Sparse surface points for contact tests. */ support: Float32Array; height: number }
const posed = new Map<number, PosedGeometry>();
let shared: { index: THREE.BufferAttribute; uv: THREE.BufferAttribute } | null = null;

/** Posed geometry, shared by every character in that pose. Never dispose it. */
export function poseGeometry(pose: number): PosedGeometry {
  pose = clampPose(pose); const have = posed.get(pose); if (have) return have;
  const m = bodyMesh(), d = DEFS[pose], R: THREE.Quaternion[] = new Array(BONES);
  R[0] = euler(d.root); R[1] = R[0].clone().multiply(euler(d.spine)); R[2] = R[1].clone().multiply(euler(d.chest)); R[3] = R[2].clone().multiply(euler(d.head));
  const mir = (l: Limb): Limb => { const f = (v?: V3): V3 | undefined => v && [-v[0], v[1], v[2]]; return { a: f(l.a)!, b: f(l.b), c: f(l.c) }; };
  const chain = (first: number, base: THREE.Quaternion, rest: [THREE.Vector3, THREE.Vector3, THREE.Vector3], l: Limb) => {
    const dirs = [l.a, l.b ?? l.a, l.c]; let q = base;
    for (let i = 0; i < 3; i++) { const to = dirs[i]; if (to) q = align(rest[i].clone().applyQuaternion(q), to).multiply(q); R[first + i] = q; }
  };
  const sub = (a: V3, b: V3, s: number) => new THREE.Vector3((a[0] - b[0]) * s, a[1] - b[1], a[2] - b[2]);
  for (const s of [1, -1]) {
    const av = new THREE.Vector3(ARM[0] * s, ARM[1], 0); const arm = s > 0 ? d.arm : d.armR ?? mir(d.arm), leg = s > 0 ? d.leg : d.legR ?? mir(d.leg);
    chain(s > 0 ? 4 : 7, R[2], [av, av, av], arm);
    chain(s > 0 ? 10 : 13, R[0], [sub(KNEE, HIP, s), sub(ANKLE, KNEE, s), new THREE.Vector3(0.15 * s, 0, 1)], leg);
  }
  const lay = euler(d.lay); for (let b = 0; b < BONES; b++) R[b] = lay.clone().multiply(R[b]);
  // Joint positions by forward kinematics, then one dual quaternion per bone.
  const P: THREE.Vector3[] = []; const dq = new Float64Array(BONES * 8);
  for (let b = 0; b < BONES; b++) {
    const p = PARENT[b]; P[b] = p < 0 ? vec(JOINT[0]) : vec(JOINT[b]).sub(vec(JOINT[p])).applyQuaternion(R[p]).add(P[p]);
    const q = R[b]; if (p >= 0 && q.dot(R[p]) < 0) R[b] = new THREE.Quaternion(-q.x, -q.y, -q.z, -q.w);
    const r = R[b], t = P[b].clone().sub(vec(JOINT[b]).applyQuaternion(r));
    dq.set([r.x, r.y, r.z, r.w, 0.5 * (t.x * r.w + t.y * r.z - t.z * r.y), 0.5 * (-t.x * r.z + t.y * r.w + t.z * r.x), 0.5 * (t.x * r.y - t.y * r.x + t.z * r.w), -0.5 * (t.x * r.x + t.y * r.y + t.z * r.z)], b * 8);
  }
  const n = m.wPos.length / 3, out = new Float32Array(n * 3), s = new Float64Array(8);
  for (let i = 0; i < n; i++) {
    s.fill(0); for (let b = 0; b < BONES; b++) { const w = m.weights[i * BONES + b]; if (w > 1e-4) for (let k = 0; k < 8; k++) s[k] += dq[b * 8 + k] * w; }
    const l = 1 / Math.sqrt(s[0] * s[0] + s[1] * s[1] + s[2] * s[2] + s[3] * s[3]); for (let k = 0; k < 8; k++) s[k] *= l;
    const [x, y, z, w, dx, dy, dz, dw] = s, vx = m.wPos[i * 3], vy = m.wPos[i * 3 + 1], vz = m.wPos[i * 3 + 2];
    const cx = y * vz - z * vy + w * vx, cy = z * vx - x * vz + w * vy, cz = x * vy - y * vx + w * vz;
    out[i * 3] = vx + 2 * (y * cz - z * cy) + 2 * (w * dx - dw * x + y * dz - z * dy);
    out[i * 3 + 1] = vy + 2 * (z * cx - x * cz) + 2 * (w * dy - dw * y + z * dx - x * dz);
    out[i * 3 + 2] = vz + 2 * (x * cy - y * cx) + 2 * (w * dz - dw * z + x * dy - y * dx);
  }
  relax(out, m.wIndex, m.weights);
  // Origin = contact point under the middle of the body.
  let minY = 9, maxY = -9, x0 = 9, x1 = -9, z0 = 9, z1 = -9;
  for (let i = 0; i < n; i++) { minY = Math.min(minY, out[i * 3 + 1]); maxY = Math.max(maxY, out[i * 3 + 1]); x0 = Math.min(x0, out[i * 3]); x1 = Math.max(x1, out[i * 3]); z0 = Math.min(z0, out[i * 3 + 2]); z1 = Math.max(z1, out[i * 3 + 2]); }
  for (let i = 0; i < n; i++) { out[i * 3] -= (x0 + x1) / 2; out[i * 3 + 1] -= minY; out[i * 3 + 2] -= (z0 + z1) / 2; }
  const nrm = normals(out, m.wIndex), c = m.weld.length, p = new Float32Array(c * 3), q = new Float32Array(c * 3);
  for (let i = 0; i < c; i++) for (let k = 0; k < 3; k++) { p[i * 3 + k] = out[m.weld[i] * 3 + k]; q[i * 3 + k] = nrm[m.weld[i] * 3 + k]; }
  shared ??= { index: new THREE.BufferAttribute(m.index, 1), uv: new THREE.BufferAttribute(m.uv, 2) };
  const g = new THREE.BufferGeometry(); g.setIndex(shared.index); g.setAttribute('uv', shared.uv);
  g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.BufferAttribute(q, 3)); g.computeBoundingSphere(); g.computeBoundingBox();
  const sup: number[] = []; for (let i = 0; i < n; i += 3) sup.push(out[i * 3], out[i * 3 + 1], out[i * 3 + 2]);
  const r: PosedGeometry = { geometry: g, support: new Float32Array(sup), height: maxY - minY }; posed.set(pose, r); return r;
}

let adjacency: { start: Uint32Array; list: Uint32Array } | null = null;
function adj(n: number, tri: Uint32Array) {
  if (adjacency) return adjacency; const s: Set<number>[] = Array.from({ length: n }, () => new Set());
  for (let t = 0; t < tri.length; t += 3) for (let e = 0; e < 3; e++) { const a = tri[t + e], b = tri[t + ((e + 1) % 3)]; s[a].add(b); s[b].add(a); }
  const start = new Uint32Array(n + 1); s.forEach((x, i) => { start[i + 1] = start[i] + x.size; }); const list = new Uint32Array(start[n]); s.forEach((x, i) => list.set([...x], start[i]));
  return (adjacency = { start, list });
}
/** Irons out creases where several bones share a vertex (Taubin steps, so volume is kept). */
function relax(p: Float32Array, tri: Uint32Array, w: Float32Array) {
  const n = p.length / 3, { start, list } = adj(n, tri), k = new Float32Array(n);
  for (let i = 0; i < n; i++) { let m = 0; for (let b = 0; b < BONES; b++) m = Math.max(m, w[i * BONES + b]); k[i] = Math.min(1, (1 - m) * 2.2); }
  const t = new Float32Array(p.length);
  for (let it = 0; it < 12; it++) {
    const f = it % 2 ? -0.5 : 0.56;
    for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) { let s = 0; for (let j = start[i]; j < start[i + 1]; j++) s += p[list[j] * 3 + c]; t[i * 3 + c] = p[i * 3 + c] + (s / (start[i + 1] - start[i]) - p[i * 3 + c]) * f * k[i]; }
    p.set(t);
  }
}
function normals(p: Float32Array, tri: Uint32Array) {
  const o = new Float32Array(p.length);
  for (let t = 0; t < tri.length; t += 3) {
    const a = tri[t] * 3, b = tri[t + 1] * 3, c = tri[t + 2] * 3, ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2], vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
    const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx; for (const i of [a, b, c]) { o[i] += x; o[i + 1] += y; o[i + 2] += z; }
  }
  const unit = (a: Float32Array) => { for (let i = 0; i < a.length; i += 3) { const l = 1 / (Math.sqrt(a[i] * a[i] + a[i + 1] * a[i + 1] + a[i + 2] * a[i + 2]) || 1); a[i] *= l; a[i + 1] *= l; a[i + 2] *= l; } return a; };
  unit(o);
  const { start, list } = adj(p.length / 3, tri), s = new Float32Array(o.length);
  for (let i = 0; i < p.length / 3; i++) for (let c = 0; c < 3; c++) { let v = o[i * 3 + c] * 3; for (let j = start[i]; j < start[i + 1]; j++) v += o[list[j] * 3 + c]; s[i * 3 + c] = v; }
  return unit(s);
}

/* ---------- placing on surfaces ---------- */
const UP = new THREE.Vector3(0, 1, 0);
/**
 * Orientation for a body on a surface with this (world/level space) normal.
 * Lying poses hug the surface with the head uphill. Standing poses (pose given, or by default)
 * stay upright on slopes, back on to walls facing outwards, and hang from ceilings.
 * spin turns about the normal; tilt and roll then lean the body about its own sideways and forward axes.
 */
export function orientOnSurface(normal: THREE.Vector3, spinDeg = 0, tiltDeg = 0, rollDeg = 0, pose = 0): THREE.Quaternion {
  const n = normal.lengthSq() > 1e-9 ? normal.clone().normalize() : UP.clone(), y = new THREE.Vector3(), z = new THREE.Vector3();
  if (DEFS[clampPose(pose)].base === 'up' && n.y > -0.4) { y.copy(UP); z.set(n.x, 0, n.z + 0.02 * Math.max(0, n.y)); }
  else { y.copy(n); z.copy(UP).multiplyScalar(-1).addScaledVector(n, n.y); if (n.y > -0.4 || z.lengthSq() < 1e-3) z.add(new THREE.Vector3(0, 0, 0.02)); }
  z.addScaledVector(y, -z.dot(y)); if (z.lengthSq() < 1e-8) z.set(1, 0, 0).addScaledVector(y, -y.x); z.normalize();
  const x = new THREE.Vector3().crossVectors(y, z);
  const q = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
  return new THREE.Quaternion().setFromAxisAngle(n, spinDeg * D).multiply(q).multiply(euler([tiltDeg, 0, rollDeg])).normalize();
}
/**
 * How far to move the body's origin along the surface normal from the tapped point so that it touches, sinking
 * a hair for a solid contact. Pass the orientation and normal to account for walls, tilt and roll.
 */
export function bodyOffset(pose: number, scale: number, quat?: THREE.Quaternion, normal: THREE.Vector3 = UP): number {
  const sink = 0.012 * scale; if (!quat) return -sink;
  const d = normal.clone().normalize().applyQuaternion(quat.clone().invert()), s = poseGeometry(pose).support; let m = 9;
  for (let i = 0; i < s.length; i += 3) m = Math.min(m, s[i] * d.x + s[i + 1] * d.y + s[i + 2] * d.z);
  return -m * scale - sink;
}
