import * as THREE from 'three';
import { BASE_DIST, LEVEL_COUNT, RATIO } from '../../shared/levels';
import { clamp } from './kit';

export const MIN_Z = -0.12, MAX_Z = LEVEL_COUNT - 1 + 0.55;
/** Every player looks along the same line, always. */
export const YAW = 0.5, PITCH = 54 * (Math.PI / 180);

export interface RigTerrain { anchor(level: number): THREE.Vector3 | null; heightAt(level: number, x: number, z: number): number }
interface Flight { z0: number; z1: number; t: number; dur: number }

/** Critically damped follow: no overshoot, no kink when the goal moves. */
function damp(s: { v: number }, x: number, goal: number, time: number, dt: number) {
  const w = 2 / time, k = w * dt, e = 1 / (1 + k + 0.48 * k * k + 0.235 * k * k * k), c = x - goal, t = (s.v + w * c) * dt;
  s.v = (s.v - w * t) * e; return goal + (c + t) * e;
}

/**
 * One camera on one line. All levels nest around a single point (each anchor holds the next plate), and the camera only
 * moves towards or away from it, so zooming is a pure change of distance: nothing slides, turns or swaps.
 * `offset` leaves the line only while a hider works on their own body.
 */
export class Rig {
  z = 0; tz = 0; n = 0;
  yaw = YAW; pitch = PITCH;
  readonly target = new THREE.Vector3();
  /** Focus minus axis point, in units of level n. Eased towards the lock (or zero). */
  readonly offset = new THREE.Vector3();
  lock: { level: number; pos: THREE.Vector3; min: number; max: number } | null = null;
  /** Shifts the picture up by this fraction of the view height, so a bottom dock does not cover the subject. */
  shift = 0; tshift = 0;
  private vz = { v: 0 }; private flight: Flight | null = null;
  /** Benches may look off-axis; the game never sets this. */
  free = false;
  constructor(private terrain: RigTerrain) {}

  get dist() { return BASE_DIST * RATIO ** -(this.z - this.n); }
  get flying() { return this.flight !== null; }
  /** The scale a player is "on". */
  get level() { return this.z - this.n > 0.7 ? Math.min(LEVEL_COUNT - 1, this.n + 1) : this.n; }

  /** The common centre of all scales, in level l's units. */
  axis(l: number, out = new THREE.Vector3()): THREE.Vector3 {
    out.set(0, 0, 0); let s = 1;
    for (let i = l; i < LEVEL_COUNT; i++, s /= RATIO) { const a = this.terrain.anchor(i); if (a) out.addScaledVector(a, s); else { out.y += this.terrain.heightAt(i, 0, 0) * s; break; } }
    return out;
  }
  jump(z: number, x?: number, y?: number) {
    this.flight = null; this.vz.v = 0; this.z = this.tz = clamp(z, MIN_Z, MAX_Z); this.n = clamp(Math.floor(this.z), 0, LEVEL_COUNT - 1); this.offset.set(0, 0, 0); this.free = x !== undefined;
    if (x !== undefined) { const a = this.axis(this.n); this.offset.set(x - a.x, this.terrain.heightAt(this.n, x, y ?? 0) - a.y, (y ?? 0) - a.z); }
    this.axis(this.n, this.target).add(this.offset);
  }
  flyTo(z: number, dur?: number) { const z1 = clamp(z, MIN_Z, MAX_Z); this.flight = { z0: this.z, z1, t: 0, dur: dur ?? clamp(0.5 + Math.abs(z1 - this.z) * 1.15, 0.7, 8) }; this.vz.v = 0; }
  cancelFlight() { if (this.flight) { this.flight = null; this.tz = this.z; } }
  zoomBy(dz: number) {
    this.cancelFlight(); const l = this.lock; this.tz = l ? clamp(this.tz + dz, l.level + l.min, l.level + l.max) : clamp(this.tz + dz, MIN_Z, MAX_Z);
  }

  update(dt: number) {
    const f = this.flight;
    if (f) { f.t = Math.min(1, f.t + dt / f.dur); const s = f.t * f.t * f.t * (f.t * (f.t * 6 - 15) + 10); this.z = this.tz = f.z0 + (f.z1 - f.z0) * s; if (f.t >= 1) this.flight = null; }
    else this.z = damp(this.vz, this.z, this.tz, 0.2, dt);
    this.settle(dt);
  }
  /** Follow somebody else's zoom, given as they reported it a few times a second. */
  track(z: number) { this.flight = null; this.tz = clamp(z, MIN_Z, MAX_Z); if (Math.abs(this.tz - this.z) > 3) this.jump(this.tz); }

  private settle(dt: number) {
    // Re-express the offset when crossing into the next frame; the axis itself needs no bookkeeping.
    while (this.z >= this.n + 1 && this.n < LEVEL_COUNT - 1 && this.lock?.level !== this.n) { this.n++; this.offset.multiplyScalar(RATIO); }
    while (this.z < this.n && this.n > 0 && this.lock?.level !== this.n) { this.n--; this.offset.divideScalar(RATIO); }
    const e = 1 - Math.exp(-dt * 7), a = this.axis(this.n);
    if (this.lock && this.n === this.lock.level) this.offset.lerp(this.lock.pos.clone().sub(a), e); else if (!this.free) { this.offset.multiplyScalar(1 - e); if (this.offset.length() < 1e-4 * this.dist) this.offset.set(0, 0, 0); }
    this.shift += (this.tshift - this.shift) * e; this.target.copy(a).add(this.offset);
  }
  /** Writes the camera pose in the frame of level n. */
  apply(cam: THREE.PerspectiveCamera) { aim(cam, this.target, this.dist, this.yaw, this.pitch); }
}

export function aim(cam: THREE.PerspectiveCamera, t: THREE.Vector3, d: number, yaw = YAW, pitch = PITCH) {
  const cp = Math.cos(pitch), sp = Math.sin(pitch);
  cam.position.set(t.x + Math.sin(yaw) * cp * d, t.y + sp * d, t.z + Math.cos(yaw) * cp * d);
  cam.up.set(0, 1, 0); cam.lookAt(t); cam.near = d * 0.03; cam.far = d * 6 + 120; cam.updateProjectionMatrix(); cam.updateMatrixWorld(true);
}
