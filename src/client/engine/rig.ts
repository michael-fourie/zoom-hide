import * as THREE from 'three';
import { BASE_DIST, LEVEL_COUNT, PLATE_RADIUS, RATIO } from '../../shared/levels';
import { clamp, lerp, smoothstep } from './kit';

/** Off-anchor, zooming stops here so every surface can be inspected up close. */
const INSPECT_LIMIT = 0.8;
const MAX_Z = LEVEL_COUNT - 1 + INSPECT_LIMIT;
const DEG = Math.PI / 180;

export interface RigTerrain { anchor(level: number): THREE.Vector3 | null; heightAt(level: number, x: number, z: number): number }

interface Flight { z0: number; z1: number; t: number; dur: number; x: number; y: number; pitch?: number; yaw?: number }

/**
 * One continuous camera across every level. The focus point lives in the frame of level `n`
 * and is re-expressed in the neighbouring frame when z crosses an integer, so there is no seam.
 * All `t*` fields are targets; the visible values ease towards them.
 */
export class Rig {
  z = 0; n = 0;
  readonly target = new THREE.Vector3();
  yaw = 0.5; pitch = 52 * DEG;
  tz = 0; tyaw = 0.5; tpitch = 52 * DEG;
  private vx = 0; private vy = 0; // pan velocity target offset, in units of n
  private flight: Flight | null = null;
  /** When set the rig orbits this body-sized subject and cannot change level. */
  lock: { level: number; pos: THREE.Vector3; min: number; max: number } | null = null;
  /** Shifts the picture up by this fraction of the view height, so a bottom dock does not cover the subject. */
  shift = 0; tshift = 0;
  constructor(private terrain: RigTerrain) {}

  get dist() { return BASE_DIST * RATIO ** -(this.z - this.n); }
  get flying() { return this.flight !== null; }
  /** Level a player is "on": the next plate counts once its hand-off is mostly complete. */
  get level() { return this.z - this.n > 0.75 && this.anchorDist() < 0.6 ? Math.min(LEVEL_COUNT - 1, this.n + 1) : this.n; }

  anchorDist() { const a = this.terrain.anchor(this.n); return a ? Math.hypot(this.target.x - a.x, this.target.z - a.z) : Infinity; }

  jump(z: number, x = 0, y = 0) {
    this.flight = null; this.n = clamp(Math.floor(z), 0, LEVEL_COUNT - 1); this.z = this.tz = clamp(z, 0, MAX_Z);
    this.target.set(x, this.terrain.heightAt(this.n, x, y), y); this.vx = this.vy = 0;
  }
  /** Smooth flight through the scales, finishing at (x,y) on the destination level. */
  flyTo(z: number, x = 0, y = 0, opts: { pitch?: number; yaw?: number; dur?: number } = {}) {
    const z1 = clamp(z, 0, MAX_Z);
    this.vx = this.vy = 0;
    this.flight = { z0: this.z, z1, t: 0, dur: opts.dur ?? clamp(0.9 + Math.abs(z1 - this.z) * 1.0, 1, 7), x, y, pitch: opts.pitch, yaw: opts.yaw };
  }
  cancelFlight() { if (this.flight) { this.flight = null; this.tz = this.z; } }

  zoomBy(dz: number, ax?: number, ay?: number) {
    if (this.flight) this.cancelFlight();
    if (this.lock) { this.tz = clamp(this.tz + dz, this.lock.level + this.lock.min, this.lock.level + this.lock.max); return; }
    this.tz = clamp(this.tz + dz, -0.05, MAX_Z);
    // Zoom toward the pointer: shift focus part of the way to the point under it.
    if (dz > 0 && ax !== undefined && ay !== undefined) {
      const k = 1 - RATIO ** -dz; this.vx += (ax - this.target.x) * k; this.vy += (ay - this.target.z) * k;
    }
  }
  /** Pan in ground units of the current frame. */
  panBy(dx: number, dy: number) { if (this.lock) return; if (this.flight) this.cancelFlight(); this.vx += dx; this.vy += dy; }
  /** Pan by a screen-pixel drag so the ground sticks to the finger. */
  panPixels(px: number, py: number, viewH: number, fovDeg: number) {
    const upp = (2 * this.dist * Math.tan((fovDeg * DEG) / 2)) / viewH;
    const fx = -px * upp, fy = (-py * upp) / Math.max(0.35, Math.sin(this.pitch));
    const c = Math.cos(this.yaw), s = Math.sin(this.yaw);
    this.panBy(fx * c + fy * s, -fx * s + fy * c);
  }
  orbitBy(dyaw: number, dpitch: number) {
    this.tyaw += dyaw; this.tpitch = clamp(this.tpitch + dpitch, (this.lock ? 4 : 24) * DEG, 88 * DEG);
  }

  update(dt: number) {
    const e = 1 - Math.exp(-dt * 11);
    if (this.flight) this.fly(dt);
    else {
      if (this.lock) { this.tz = clamp(this.tz, this.lock.level + this.lock.min, this.lock.level + this.lock.max); }
      else this.funnel(dt);
      this.z = lerp(this.z, this.tz, e);
      const mx = this.vx * e, my = this.vy * e; this.target.x += mx; this.target.z += my; this.vx -= mx; this.vy -= my;
    }
    this.reframe();
    this.yaw = lerp(this.yaw, this.tyaw, e); this.pitch = lerp(this.pitch, this.tpitch, e);
    this.shift = lerp(this.shift, this.tshift, e);
    if (this.lock && this.n === this.lock.level) { this.target.lerp(this.lock.pos, e); return; }
    const r = Math.hypot(this.target.x, this.target.z); const max = PLATE_RADIUS + 1.5;
    if (r > max) { this.target.x *= max / r; this.target.z *= max / r; }
    this.target.y = lerp(this.target.y, this.terrain.heightAt(this.n, this.target.x, this.target.z), 1 - Math.exp(-dt * 8));
  }
  /** Near the portal, zooming in slides the focus onto it; elsewhere it stops at close inspection. */
  private funnel(dt: number) {
    const a = this.terrain.anchor(this.n); if (!a) return;
    const f = this.tz - this.n; const d = this.anchorDist();
    if (f > 0.3 && this.tz > this.z + 1e-4 && d < 3.5) {
      const k = 1 - Math.exp(-dt * 9 * smoothstep(0.3, 0.7, f) * (1 - d / 4));
      this.target.x = lerp(this.target.x, a.x, k); this.target.z = lerp(this.target.z, a.z, k); this.vx *= 1 - k; this.vy *= 1 - k;
    }
    if (f > INSPECT_LIMIT && this.anchorDist() > 0.45 && this.z < this.n + 1) this.tz = Math.min(this.tz, this.n + INSPECT_LIMIT);
  }
  private fly(dt: number) {
    const f = this.flight!; f.t = Math.min(1, f.t + dt / f.dur);
    const s = f.t * f.t * f.t * (f.t * (f.t * 6 - 15) + 10);
    this.z = this.tz = lerp(f.z0, f.z1, s);
    const last = Math.floor(f.z1 + 1e-6);
    // Where should the focus be in the current frame? The destination expressed up/down the anchor chain.
    let [gx, gy] = this.n <= last ? this.express(last, f.x, f.y) : [0, 0];
    if (this.n > last) { gx = this.target.x; gy = this.target.z; }
    // Converge well before the next hand-off.
    const left = Math.max(0.001, this.n < last ? Math.min(1, (this.n + 0.75 - this.z)) : 1 - f.t);
    const k = this.n < last ? 1 - Math.exp((-dt * 5) / left) : clamp(dt / Math.max(dt, (1 - f.t) * f.dur * 0.45), 0, 1);
    this.target.x = lerp(this.target.x, gx, clamp(k, 0, 1)); this.target.z = lerp(this.target.z, gy, clamp(k, 0, 1));
    if (f.pitch !== undefined) this.tpitch = f.pitch; if (f.yaw !== undefined) this.tyaw = f.yaw;
    if (f.t >= 1) this.flight = null;
  }
  /** Follow somebody else's camera, given as they reported it. */
  track(v: { z: number; x: number; y: number; yaw: number; pitch: number }, dt: number) {
    this.flight = null; this.vx = this.vy = 0;
    if (Math.abs(v.z - this.z) > 1.6) this.jump(v.z, v.x, v.y);
    const e = 1 - Math.exp(-dt * 6); this.tz = v.z; this.z = lerp(this.z, v.z, e); this.reframe();
    const g = this.express(clamp(Math.floor(v.z), 0, LEVEL_COUNT - 1), v.x, v.y);
    this.target.x = lerp(this.target.x, g[0], e); this.target.z = lerp(this.target.z, g[1], e);
    this.tyaw = this.yaw + Math.atan2(Math.sin(v.yaw - this.yaw), Math.cos(v.yaw - this.yaw)); this.tpitch = v.pitch;
  }
  /** A point on level `l`, in the units of the current frame. */
  private express(l: number, x: number, y: number): [number, number] {
    for (let i = l - 1; i >= this.n; i--) { const a = this.terrain.anchor(i); if (!a) break; x = a.x + x / RATIO; y = a.z + y / RATIO; }
    for (let i = l; i < this.n; i++) { const a = this.terrain.anchor(i); if (!a) break; x = (x - a.x) * RATIO; y = (y - a.z) * RATIO; }
    return [x, y];
  }
  private reframe() {
    if (this.lock && this.n === this.lock.level) return;
    while (this.z >= this.n + 1 && this.n < LEVEL_COUNT - 1) {
      const a = this.terrain.anchor(this.n)!;
      this.target.sub(a).multiplyScalar(RATIO); this.vx *= RATIO; this.vy *= RATIO; this.n++;
      if (Math.hypot(this.target.x, this.target.z) > PLATE_RADIUS) this.target.setLength(PLATE_RADIUS);
    }
    while (this.z < this.n && this.n > 0) {
      this.n--; this.target.divideScalar(RATIO).add(this.terrain.anchor(this.n)!); this.vx /= RATIO; this.vy /= RATIO;
    }
  }
  /** Writes the camera pose in the frame of level n. */
  apply(cam: THREE.PerspectiveCamera) {
    const d = this.dist, cp = Math.cos(this.pitch), sp = Math.sin(this.pitch);
    cam.position.set(this.target.x + Math.sin(this.yaw) * cp * d, this.target.y + sp * d, this.target.z + Math.cos(this.yaw) * cp * d);
    cam.up.set(0, 1, 0); cam.lookAt(this.target);
    cam.near = d * 0.03; cam.far = d * 14 + 60; cam.updateProjectionMatrix(); cam.updateMatrixWorld(true);
  }
}
