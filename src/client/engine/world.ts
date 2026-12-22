import * as THREE from 'three';
import { BASE_DIST, LEVEL_COUNT, RATIO } from '../../shared/levels';
import { LEVEL_FACTORIES } from '../levels';
import { Compositor } from './compositor';
import { Rig } from './rig';
import { lerp, mulberry32, smoothstep } from './kit';
import { DEFAULT_LOOK, type Level, type Look, type Quality } from './types';

export interface Pick { level: number; point: THREE.Vector3; normal: THREE.Vector3; object: THREE.Object3D; distance: number }

const FOV = 42;

export class World {
  readonly renderer: THREE.WebGLRenderer;
  readonly levels: (Level | null)[] = new Array(LEVEL_COUNT).fill(null);
  readonly rig: Rig;
  /** Camera in the frame of rig.n, and the same view in the frame of rig.n+1. */
  readonly camA = new THREE.PerspectiveCamera(FOV, 1, 0.1, 100);
  readonly camB = new THREE.PerspectiveCamera(FOV, 1, 0.1, 100);
  time = 0; fade = 0;
  onFrame: ((dt: number) => void)[] = [];
  private comp: Compositor;
  private looks: Look[] = [];
  private fogBase = new Map<number, number>();
  private shadowDirty = new Set<number>();
  private ray = new THREE.Raycaster();
  private aVisible = true; private bVisible = false;
  private building = new Map<number, Promise<void>>();
  resolution = 1;

  constructor(readonly canvas: HTMLCanvasElement, readonly quality: Quality) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', depth: false, stencil: false });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.autoClear = true;
    this.comp = new Compositor(this.renderer, quality);
    this.rig = new Rig({
      anchor: (l) => this.levels[l]?.anchor ?? null,
      heightAt: (l, x, z) => this.levels[l]?.heightAt(x, z) ?? 0,
    });
    this.resize();
  }

  build(i: number): Promise<void> {
    const have = this.building.get(i); if (have) return have;
    const p = (async () => {
      const mod = await LEVEL_FACTORIES[i]();
      const q = this.quality;
      const lv = await mod.default({ renderer: this.renderer, quality: q, rng: mulberry32(0x5eed + i * 7919), q: (a, b, c) => (q === 0 ? a : q === 1 ? b : c) });
      this.levels[i] = lv;
      this.looks[i] = { ...DEFAULT_LOOK, ...lv.look };
      if (lv.scene.fog instanceof THREE.FogExp2) this.fogBase.set(i, lv.scene.fog.density);
      if (lv.sun) { if (!lv.sun.parent) lv.scene.add(lv.sun); lv.sun.shadow.autoUpdate = !!lv.dynamicShadows; lv.sun.shadow.needsUpdate = true; }
      lv.scene.updateMatrixWorld(true);
    })();
    this.building.set(i, p); return p;
  }
  /** Builds and shader-compiles everything, yielding between levels so a loading bar can move. */
  async buildAll(onProgress?: (done: number, total: number) => void) {
    for (let i = 0; i < LEVEL_COUNT; i++) {
      await this.build(i);
      const lv = this.levels[i]!;
      this.camA.position.set(0, 18, 18); this.camA.lookAt(0, 0, 0); this.camA.updateMatrixWorld(true);
      this.renderer.setRenderTarget(this.comp.a);
      try { await this.renderer.compileAsync(lv.scene, this.camA); } catch { /* falls back to compiling on first draw */ }
      this.renderer.setRenderTarget(null);
      onProgress?.(i + 1, LEVEL_COUNT);
      await new Promise((r) => setTimeout(r));
    }
  }
  /** Call after moving anything that casts shadows on a level. */
  touchShadows(level: number) { this.shadowDirty.add(level); }

  resize(w = this.canvas.clientWidth || innerWidth, h = this.canvas.clientHeight || innerHeight) {
    const cap = this.quality === 0 ? 1.5 : this.quality === 1 ? 1.75 : 2;
    const pr = Math.min(devicePixelRatio || 1, cap) * this.resolution;
    this.renderer.setPixelRatio(pr); this.renderer.setSize(w, h, false);
    const s = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    this.comp.resize(s.x, s.y);
    for (const c of [this.camA, this.camB]) { c.aspect = w / h; c.fov = w < h ? 54 : FOV; c.updateProjectionMatrix(); }
  }

  frame(dt: number) {
    this.time += dt;
    this.rig.update(dt);
    for (const f of this.onFrame) f(dt);
    this.render(dt);
  }

  private syncCams() {
    const rig = this.rig, W = this.comp.merged.width, H = this.comp.merged.height;
    for (const c of [this.camA, this.camB]) if (Math.abs(rig.shift) > 1e-3) c.setViewOffset(W, H, 0, rig.shift * H, W, H); else if (c.view?.enabled) c.clearViewOffset();
    rig.apply(this.camA);
    const a = this.levels[rig.n]?.anchor;
    if (!a) return;
    const B = this.camB;
    B.fov = this.camA.fov; B.aspect = this.camA.aspect;
    B.position.copy(this.camA.position).sub(a).multiplyScalar(RATIO); B.quaternion.copy(this.camA.quaternion);
    const d = rig.dist * RATIO; B.near = d * 0.03; B.far = d * 14 + 60;
    B.updateProjectionMatrix(); B.updateMatrixWorld(true);
  }

  render(dt = 0) {
    const rig = this.rig, n = rig.n, f = rig.z - n;
    this.syncCams();
    const A = this.levels[n], hasNext = n + 1 < LEVEL_COUNT && !!this.levels[n + 1];
    const near = 1 - smoothstep(1.2, 2.4, rig.anchorDist() / Math.max(0.35, rig.dist * 0.4));
    const reveal = hasNext && !rig.lock ? smoothstep(0.45, 0.97, f) : 0;
    this.bVisible = reveal > 0.001 && near > 0; this.aVisible = reveal < 0.985 || !this.bVisible;
    const lk = this.looks[n] ?? DEFAULT_LOOK, ln = this.looks[n + 1] ?? lk, t = this.bVisible ? smoothstep(0.35, 0.8, reveal) : 0;
    const look = { ...lk } as Look;
    for (const k of Object.keys(lk) as (keyof Look)[]) {
      if (k === 'tint') look.tint = lk.tint.map((v, i) => lerp(v, ln.tint[i], t)) as Look['tint'];
      else (look[k] as number) = lerp(lk[k] as number, ln[k] as number, t);
    }
    if (this.aVisible && A) this.renderLevel(n, this.camA, this.comp.a, f, dt);
    if (this.bVisible) this.renderLevel(n + 1, this.camB, this.comp.b, f - 1, dt);
    this.comp.render(this.aVisible ? this.camA : null, this.bVisible ? this.camB : null, reveal * (near > 0 ? 1 : 0), look, lk.exposure, ln.exposure, this.aVisible ? rig.dist : rig.dist * RATIO, this.time, this.fade);
  }

  private renderLevel(i: number, cam: THREE.PerspectiveCamera, rt: THREE.WebGLRenderTarget, localZoom: number, dt: number) {
    const lv = this.levels[i]!; const d = BASE_DIST * RATIO ** -localZoom;
    const base = this.fogBase.get(i);
    if (base !== undefined) (lv.scene.fog as THREE.FogExp2).density = base * Math.min(1, BASE_DIST / d);
    if (lv.sun && !lv.dynamicShadows && this.shadowDirty.delete(i)) lv.sun.shadow.needsUpdate = true;
    lv.update?.({ time: this.time, dt, camera: cam, localZoom, unitsPerPixel: (2 * d * Math.tan((cam.fov * Math.PI) / 360)) / rt.height });
    const r = this.renderer; r.setRenderTarget(rt); r.render(lv.scene, cam); r.setRenderTarget(null);
  }

  /** Level currently interacted with, and the camera that sees it. */
  get active(): { level: number; camera: THREE.PerspectiveCamera } {
    const l = this.rig.lock ? this.rig.lock.level : this.rig.level;
    return { level: l, camera: l === this.rig.n ? this.camA : this.camB };
  }
  /** Raycast at canvas-relative CSS pixels. `extra` lets bodies participate. */
  pick(px: number, py: number, extra: THREE.Object3D[] = [], sceneryToo = true): Pick | null {
    const { level, camera } = this.active; const lv = this.levels[level]; if (!lv) return null;
    const r = this.canvas.getBoundingClientRect();
    this.ray.setFromCamera(new THREE.Vector2(((px - r.left) / r.width) * 2 - 1, -((py - r.top) / r.height) * 2 + 1), camera);
    const hit = this.ray.intersectObjects([...(sceneryToo ? lv.pickables : []), ...extra], true)[0]; if (!hit) return null;
    const nrm = hit.face ? hit.face.normal.clone() : new THREE.Vector3(0, 1, 0);
    if (hit.face) {
      const m = new THREE.Matrix4().copy(hit.object.matrixWorld);
      if (hit.instanceId !== undefined && hit.object instanceof THREE.InstancedMesh) { const im = new THREE.Matrix4(); hit.object.getMatrixAt(hit.instanceId, im); m.multiply(im); }
      nrm.applyNormalMatrix(new THREE.Matrix3().getNormalMatrix(m)).normalize();
      if (nrm.dot(this.ray.ray.direction) > 0) nrm.negate();
    }
    return { level, point: hit.point, normal: nrm, object: hit.object, distance: hit.distance };
  }
  /**
   * Scene-linear HDR colour under a canvas-relative CSS pixel, averaged over a small square,
   * before tone mapping but after exposure and AO. Reads the last rendered frame.
   */
  sampleLinear(px: number, py: number, radius = 1): THREE.Color {
    const r = this.canvas.getBoundingClientRect(); const m = this.comp.merged; const n = radius * 2 + 1;
    const x = Math.round(((px - r.left) / r.width) * m.width) - radius, y = Math.round((1 - (py - r.top) / r.height) * m.height) - radius;
    const buf = new Uint16Array(n * n * 4);
    this.renderer.readRenderTargetPixels(m, Math.max(0, Math.min(m.width - n, x)), Math.max(0, Math.min(m.height - n, y)), n, n, buf);
    const c = new THREE.Color(0, 0, 0);
    for (let i = 0; i < n * n; i++) { c.r += THREE.DataUtils.fromHalfFloat(buf[i * 4]); c.g += THREE.DataUtils.fromHalfFloat(buf[i * 4 + 1]); c.b += THREE.DataUtils.fromHalfFloat(buf[i * 4 + 2]); }
    return c.multiplyScalar(1 / (n * n));
  }
}
