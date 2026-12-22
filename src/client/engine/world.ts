import * as THREE from 'three';
import { acceleratedRaycast, computeBoundsTree } from 'three-mesh-bvh';
import { BASE_DIST, LEVEL_COUNT, RATIO } from '../../shared/levels';
import { LEVEL_FACTORIES } from '../levels';
import { Compositor, DEFAULT_RIM, SHOT_DIST, SHOT_RADIUS, type Impostor } from './compositor';
import { aim, Rig } from './rig';
import { clamp, mulberry32, smoothstep } from './kit';
import { DEFAULT_LOOK, type Level, type Look, type Quality } from './types';

export interface Pick { level: number; point: THREE.Vector3; normal: THREE.Vector3; object: THREE.Object3D; distance: number }

// Taps and the carried body raycast dense scenery many times a second.
THREE.Mesh.prototype.raycast = acceleratedRaycast;
/** Objects with a raycast of their own (height grids, sphere heaps) may carry no triangles, and do not need a tree. */
function indexForPicking(o: THREE.Object3D) {
  const m = o as THREE.Mesh, g = m.geometry as (THREE.BufferGeometry & { boundsTree?: unknown }) | undefined;
  if (!m.isMesh || !g?.attributes?.position?.count || g.boundsTree) return;
  if (m.raycast !== THREE.Mesh.prototype.raycast && !(m as THREE.InstancedMesh).isInstancedMesh) return;
  computeBoundsTree.call(g as never, { indirect: true } as never);
}
const FOV = 42;

export class World {
  readonly renderer: THREE.WebGLRenderer;
  readonly levels: (Level | null)[] = new Array(LEVEL_COUNT).fill(null);
  readonly rig: Rig;
  /** The same view in the frames of levels rig.n-1, rig.n and rig.n+1. */
  private cams = [-1, 0, 1].map(() => new THREE.PerspectiveCamera(FOV, 1, 0.1, 100));
  private impostors: (Impostor & { rt: THREE.WebGLRenderTarget } | null)[] = new Array(LEVEL_COUNT).fill(null);
  private gains = Array.from({ length: LEVEL_COUNT }, () => new THREE.Vector3(1, 1, 1));
  time = 0; fade = 0;
  onFrame: ((dt: number) => void)[] = [];
  private comp: Compositor;
  private looks: Look[] = Array.from({ length: LEVEL_COUNT }, () => DEFAULT_LOOK);
  private fogBase = new Map<number, number>();
  private shadowDirty = new Set<number>();
  private ray = new THREE.Raycaster();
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
      for (const root of lv.pickables) root.traverse(indexForPicking);
    })();
    this.building.set(i, p); return p;
  }
  /** Builds and shader-compiles everything, yielding between levels so a loading bar can move. */
  async buildAll(onProgress?: (done: number, total: number) => void) {
    for (let i = 0; i < LEVEL_COUNT; i++) {
      await this.build(i);
      const lv = this.levels[i]!;
      const cam = this.cams[1]; aim(cam, new THREE.Vector3(), BASE_DIST);
      this.renderer.setRenderTarget(this.comp.scene);
      try { await this.renderer.compileAsync(lv.scene, cam); } catch { /* falls back to compiling on first draw */ }
      this.renderer.setRenderTarget(null);
      onProgress?.(i + 1, LEVEL_COUNT);
      await new Promise((r) => setTimeout(r));
    }
    await this.photograph();
  }
  /**
   * Photographs every built level from the game's one viewing direction, smallest first, each with its smaller neighbours
   * already in place. Far-off scales are drawn from these pictures, so every scale is always there, however tiny.
   * Also measures the colour step at each border and stores the correction.
   */
  async photograph(from = LEVEL_COUNT - 1, to = 0) {
    const size = this.quality === 0 ? 512 : 1024, { w, h } = this.comp.size, cam = new THREE.PerspectiveCamera((2 * Math.atan(SHOT_RADIUS / SHOT_DIST) * 180) / Math.PI, 1, 1, 100);
    this.comp.resize(size, size);
    for (let k = from; k >= to; k--) {
      const lv = this.levels[k]; if (!lv) continue; const a = this.rig.axis(k); aim(cam, a, SHOT_DIST);
      this.drawLevel(k, cam, SHOT_DIST, 0); this.comp.merge(this.layer(k, cam, SHOT_DIST, 1, null), true);
      const kid = this.levels[k + 1], shot = this.impostors[k + 1];
      if (kid && shot && lv.anchor) {
        this.measure(k + 1, cam, size); const c = cam.clone(); this.intoChild(cam, lv.anchor, c, SHOT_DIST * RATIO);
        this.comp.merge(this.layer(k + 1, c, SHOT_DIST * RATIO, 0, shot), false);
      }
      this.impostors[k]?.rt.dispose(); const rt = this.comp.keep(size); this.impostors[k] = { rt, tex: rt.texture, vp: new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse), y: a.y };
      await new Promise((r) => setTimeout(r));
    }
    this.comp.resize(w, h);
  }
  /** Average colour just outside a plate's border in its parent versus just inside it in its own picture. */
  private measure(k: number, cam: THREE.PerspectiveCamera, size: number) {
    const lv = this.levels[k]!, out = this.gains[k]; out.set(1, 1, 1); if (lv.cutout) return;
    const ring = (rt: THREE.WebGLRenderTarget, c: THREE.PerspectiveCamera | THREE.Matrix4, centre: THREE.Vector3, r0: number, r1: number) => {
      const vp = c instanceof THREE.Matrix4 ? c : new THREE.Matrix4().multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse), sum = [0, 0, 0], b = new Uint16Array(4); let n = 0;
      for (const r of [r0, (r0 + r1) / 2, r1]) for (let i = 0; i < 40; i++) {
        const t = (i / 40) * Math.PI * 2, p = new THREE.Vector3(centre.x + Math.cos(t) * r, centre.y, centre.z + Math.sin(t) * r).applyMatrix4(vp), x = Math.round((p.x * 0.5 + 0.5) * size), y = Math.round((p.y * 0.5 + 0.5) * size);
        if (x < 0 || y < 0 || x >= size || y >= size) continue; this.renderer.readRenderTargetPixels(rt, x, y, 1, 1, b); const f = THREE.DataUtils.fromHalfFloat; if (f(b[3]) > 20) continue;
        for (let j = 0; j < 3; j++) sum[j] += Math.min(4, f(b[j])); n++;
      }
      return sum.map((v) => v / Math.max(1, n) + 0.004);
    };
    const rim = lv.rim ?? DEFAULT_RIM, A = ring(this.comp.merged, cam, this.levels[k - 1]!.anchor!, (rim.outer * 0.95) / RATIO, (rim.outer * 1.5) / RATIO), B = ring(this.impostors[k]!.rt, this.impostors[k]!.vp, new THREE.Vector3(0, 0, 0), rim.inner * 0.8, Math.min(40, rim.outer * 0.95));
    out.set(...(A.map((v, i) => clamp(v / B[i], 0.3, 3)) as [number, number, number]));
  }
  private layer(k: number, cam: THREE.PerspectiveCamera, dist: number, live: number, impostor: Impostor | null) {
    const lv = this.levels[k]!; return { look: this.looks[k], cam, dist, live, impostor, rim: lv.rim ?? DEFAULT_RIM, cutout: !!lv.cutout, gain: this.gains[k], y: this.rig.axis(k).y };
  }
  private intoChild(from: THREE.PerspectiveCamera, anchor: THREE.Vector3, to: THREE.PerspectiveCamera, dist: number) { to.position.copy(from.position).sub(anchor).multiplyScalar(RATIO); to.quaternion.copy(from.quaternion); to.near = dist * 0.03; to.far = dist * 6 + 120; to.updateProjectionMatrix(); to.updateMatrixWorld(true); }
  /** Call after moving anything that casts shadows on a level. */
  touchShadows(level: number) { this.shadowDirty.add(level); }

  resize(w = this.canvas.clientWidth || innerWidth, h = this.canvas.clientHeight || innerHeight) {
    const cap = this.quality === 0 ? 1.5 : this.quality === 1 ? 1.75 : 2;
    const pr = Math.min(devicePixelRatio || 1, cap) * this.resolution;
    this.renderer.setPixelRatio(pr); this.renderer.setSize(w, h, false);
    const s = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    this.comp.resize(s.x, s.y);
    for (const c of this.cams) { c.aspect = w / h; c.fov = w < h ? 54 : FOV; c.updateProjectionMatrix(); }
  }

  frame(dt: number) {
    this.time += dt;
    this.rig.update(dt);
    for (const f of this.onFrame) f(dt);
    this.render(dt);
  }

  /** Camera that sees level l right now (only rig.n-1 .. rig.n+1 exist). */
  camera(l: number): THREE.PerspectiveCamera { return this.cams[clamp(l - this.rig.n + 1, 0, 2)]; }
  /** Focus distance in level l's units. */
  distance(l: number) { return this.rig.dist * RATIO ** (l - this.rig.n); }

  /** Points the cameras where the rig is now. Rendering does this too; call it to pick right after the rig moved. */
  syncCams() {
    const rig = this.rig, { w, h } = this.comp.size, [P, A, B] = this.cams;
    for (const c of this.cams) if (Math.abs(rig.shift) > 1e-4) c.setViewOffset(w, h, 0, rig.shift * h, w, h); else if (c.view?.enabled) c.clearViewOffset();
    rig.apply(A); const a = this.levels[rig.n]?.anchor, p = this.levels[rig.n - 1]?.anchor;
    if (a) this.intoChild(A, a, B, rig.dist * RATIO);
    if (p) { const d = rig.dist / RATIO; P.position.copy(A.position).divideScalar(RATIO).add(p); P.quaternion.copy(A.quaternion); P.near = d * 0.03; P.far = d * 6 + 120; P.updateProjectionMatrix(); P.updateMatrixWorld(true); }
  }

  render(dt = 0) {
    const rig = this.rig, n = rig.n, f = rig.z - n; this.syncCams(); let first = true;
    const add = (l: number, live: number, pic: Impostor | null, cam: THREE.PerspectiveCamera, dist: number) => { if (live > 0) this.drawLevel(l, cam, dist, dt); this.comp.merge(this.layer(l, cam, dist, live, pic), first); first = false; };
    // The parent keeps rendering for as long as any of it is on screen: around the plate, or right through a cut-out.
    if (this.parentShows(n, f)) add(n - 1, 1, null, this.cams[0], rig.dist / RATIO);
    if (this.levels[n]) add(n, 1, null, this.cams[1], rig.dist);
    // The next scale is a picture while tiny, real geometry well before its detail can be told apart.
    let last = n; const live = smoothstep(0.16, 0.26, f);
    if (this.levels[n + 1]) { add(n + 1, live, live < 1 ? this.impostors[n + 1] : null, this.cams[2], rig.dist * RATIO); last = n + 1; }
    if (live > 0 && this.levels[last + 1] && this.levels[last]!.anchor && last === n + 1) { const c = this.deep; c.copy(this.cams[2]); this.intoChild(this.cams[2], this.levels[last]!.anchor!, c, rig.dist * RATIO * RATIO); if (this.impostors[last + 1]) add(last + 1, 0, this.impostors[last + 1], c, rig.dist * RATIO * RATIO); }
    this.comp.finish(this.cams[1], this.time, this.fade);
  }
  private parentShows(n: number, f: number) { const lv = this.levels[n]; return !!lv && !!this.levels[n - 1] && (lv.cutout ? f < 0.8 : (lv.rim ?? DEFAULT_RIM).inner * 0.75 < 33 * this.cams[1].aspect ** 0.3 * RATIO ** -f); }
  private deep = new THREE.PerspectiveCamera();

  private drawLevel(i: number, cam: THREE.PerspectiveCamera, d: number, dt: number) {
    const lv = this.levels[i]!, base = this.fogBase.get(i), rt = this.comp.scene;
    if (base !== undefined) (lv.scene.fog as THREE.FogExp2).density = base * Math.min(1, BASE_DIST / d);
    if (lv.sun && !lv.dynamicShadows && this.shadowDirty.delete(i)) lv.sun.shadow.needsUpdate = true;
    lv.update?.({ time: this.time, dt, camera: cam, localZoom: -Math.log(d / BASE_DIST) / Math.log(RATIO), unitsPerPixel: (2 * d * Math.tan((cam.fov * Math.PI) / 360)) / rt.height });
    const r = this.renderer; r.setClearColor(0x000000, lv.cutout ? 0 : 1); r.setRenderTarget(rt); r.render(lv.scene, cam); r.setRenderTarget(null);
  }

  /** Level currently interacted with, and the camera that sees it. */
  get active(): { level: number; camera: THREE.PerspectiveCamera } { const level = this.rig.lock ? this.rig.lock.level : this.rig.level; return { level, camera: this.camera(level) }; }
  ndc(px: number, py: number) { const r = this.canvas.getBoundingClientRect(); return new THREE.Vector2(((px - r.left) / r.width) * 2 - 1, -((py - r.top) / r.height) * 2 + 1); }
  private cast(level: number, at: THREE.Vector2, extra: THREE.Object3D[], scenery: boolean): Pick | null {
    const lv = this.levels[level]; if (!lv) return null; this.ray.setFromCamera(at, this.camera(level));
    const hit = this.ray.intersectObjects([...(scenery ? lv.pickables : []), ...extra], true)[0]; if (!hit) return null;
    const nrm = hit.face ? hit.face.normal.clone() : new THREE.Vector3(0, 1, 0);
    if (hit.face) {
      const m = new THREE.Matrix4().copy(hit.object.matrixWorld);
      if (hit.instanceId !== undefined && hit.object instanceof THREE.InstancedMesh) { const im = new THREE.Matrix4(); hit.object.getMatrixAt(hit.instanceId, im); m.multiply(im); }
      nrm.applyNormalMatrix(new THREE.Matrix3().getNormalMatrix(m)).normalize(); if (nrm.dot(this.ray.ray.direction) > 0) nrm.negate();
    }
    return { level, point: hit.point, normal: nrm, object: hit.object, distance: hit.distance };
  }
  /** Would a body here be on screen for every player, upright phones and wide monitors alike, when they view this level? */
  inCommonView(level: number, at: THREE.Vector3): boolean {
    const c = new THREE.PerspectiveCamera(), t = this.rig.axis(level), d = BASE_DIST * RATIO ** 0.1;
    return [[54, 0.46, 0.93, 0.8], [FOV, 1.78, 0.93, 0.93]].every(([fov, aspect, x, y]) => { c.fov = fov; c.aspect = aspect; aim(c, t, d); const p = at.clone().project(c); return Math.abs(p.x) < x && Math.abs(p.y) < y; });
  }
  /** The surface of one particular level under a pixel, ignoring the others. */
  pickLevel(level: number, px: number, py: number) { return Math.abs(level - this.rig.n) <= 1 ? this.cast(level, this.ndc(px, py), [], true) : null; }
  /** Which scale owns the pixel, and where on it. Works on whatever is visible, across the nested levels. */
  pick(px: number, py: number, extra: THREE.Object3D[] = [], sceneryToo = true): Pick | null {
    const at = this.ndc(px, py), n = this.rig.n;
    if (this.rig.lock) return this.cast(this.rig.lock.level, at, extra, sceneryToo);
    const inside = (p: Pick | null, l: number) => { const r = this.levels[l]?.rim ?? DEFAULT_RIM; return p && Math.hypot(p.point.x, this.levels[l]?.cutout ? p.point.y : 0, p.point.z) < (r.inner + r.outer) / 2 ? p : null; };
    const inner = n + 1 < LEVEL_COUNT ? inside(this.cast(n + 1, at, extra, sceneryToo), n + 1) : null;
    const raw = this.cast(n, at, extra, sceneryToo), mid = n > 0 && this.levels[n - 1] ? inside(raw, n) : raw; if (!inner) return mid ?? (n > 0 ? this.cast(n - 1, at, extra, sceneryToo) : null);
    // Something of the larger scale standing in front of the plate wins.
    if (mid && mid.distance * RATIO < inner.distance * 0.98) { const a = this.levels[n]!.anchor!; if (Math.hypot(mid.point.x - a.x, mid.point.z - a.z) * RATIO > (this.levels[n + 1]!.rim ?? DEFAULT_RIM).outer) return mid; }
    return inner;
  }
  /**
   * Scene-linear HDR colour under a canvas-relative CSS pixel, averaged over a small square,
   * after the level's own grade but before AO and tone mapping. Reads the last rendered frame.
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
