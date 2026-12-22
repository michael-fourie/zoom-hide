import * as THREE from 'three';
import type { Quality } from '../engine/types';
import type { Body, StrokeData } from '../../shared/protocol';
import type { Brush, CharacterView } from './types';
import { bodyMesh } from './body';
import { bodyMaterial, glowFor, outlineMaterials, roughnessFor } from './material';
import { Painter } from './paint';
import { POSES, poseGeometry } from './poses';

export { POSES, bodyOffset, orientOnSurface, poseGeometry } from './poses';
export { calibrate, displayToAlbedo, albedoToCss, sceneToCss, cssToScene, type AlbedoMapper, type RGB } from './calibrate';

export interface Character extends CharacterView {
  /**
   * One gesture normally becomes the single stroke endStroke returns. A gesture too long for one message is cut:
   * earlier pieces arrive here and count as separate strokes. If unset, painting stops at the limit instead.
   */
  onStrokeChunk: ((s: StrokeData) => void) | null;
  /** True while easing towards the last setBody (shadows need refreshing). */
  readonly moving: boolean;
}

/** Builds the shared mesh, texel map and every pose now (a few hundred ms once), so the first body appears without a hitch. */
export function prewarmCharacters(quality: Quality) { new Painter(quality === 0 ? 256 : 512); POSES.forEach((_, i) => poseGeometry(i)); }
export function createCharacter(id: string, quality: Quality): Character { return new Mannequin(id, quality); }

class Mannequin implements Character {
  readonly group = new THREE.Group();
  readonly targets: THREE.Object3D[];
  onStrokeChunk: ((s: StrokeData) => void) | null = null;
  moving = false;
  private inner = new THREE.Group(); private mesh: THREE.Mesh; private mat; private painter: Painter; private tex: THREE.DataTexture; private uploaded = false;
  private lines: (ReturnType<typeof outlineMaterials> & { meshes: THREE.Mesh[] }) | null = null;
  private mode: 'none' | 'self' | 'found' | 'reveal' = 'none'; private since = 0;
  private pos = new THREE.Vector3(); private quat = new THREE.Quaternion(); private scale = 1; private placed = false;

  constructor(readonly id: string, quality: Quality) {
    const size = quality === 0 ? 256 : 512; this.painter = new Painter(size); this.painter.onChunk = (s) => this.onStrokeChunk?.(s);
    const t = (this.tex = new THREE.DataTexture(this.painter.data, size, size, THREE.RGBAFormat, THREE.UnsignedByteType));
    t.colorSpace = THREE.SRGBColorSpace; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = quality === 0 ? 2 : 4; t.flipY = false;
    t.onUpdate = () => { this.uploaded = true; }; t.needsUpdate = true; this.painter.dirty = { lo: 0, hi: 0 };
    this.mat = bodyMaterial(t); this.mesh = new THREE.Mesh(poseGeometry(0).geometry, this.mat); this.mesh.castShadow = this.mesh.receiveShadow = true;
    this.mesh.name = `body:${id}`; this.mesh.userData.characterId = id; this.targets = [this.mesh]; this.inner.add(this.mesh); this.group.add(this.inner); this.group.visible = false;
  }

  /* --- placement --- */
  setBody(b: Body, instant = false) {
    this.pos.fromArray(b.pos); this.quat.fromArray(b.quat).normalize(); this.scale = Math.min(1.5, Math.max(0.5, b.scale || 1)); this.group.visible = true;
    const g = poseGeometry(b.pose).geometry; if (g !== this.mesh.geometry) { this.mesh.geometry = g; this.lines?.meshes.forEach((m) => (m.geometry = g)); }
    this.mat.roughness = roughnessFor(b.gloss); this.mat.body.glow.value = glowFor(b.glow);
    this.mat.body.up.value.set(0, 1, 0).applyQuaternion(this.quat);
    if (instant || !this.placed) this.land(); else this.moving = true; this.placed = true;
  }
  private land() { this.group.position.copy(this.pos); this.group.quaternion.copy(this.quat); this.group.scale.setScalar(this.scale); this.moving = false; this.group.updateMatrixWorld(true); }

  /* --- paint --- */
  /** Rest-pose surface point under a raycast hit on targets. */
  private rest(hit: THREE.Intersection): [number, number, number] | null {
    const f = hit.face; if (!f || hit.object !== this.mesh) return null; const m = bodyMesh(), b = hit.barycoord ?? new THREE.Vector3(1 / 3, 1 / 3, 1 / 3);
    const [i, j, k] = [m.weld[f.a] * 3, m.weld[f.b] * 3, m.weld[f.c] * 3], p = m.wPos, at = (c: number) => p[i + c] * b.x + p[j + c] * b.y + p[k + c] * b.z; return [at(0), at(1), at(2)];
  }
  beginStroke(brush: Brush, hit: THREE.Intersection) { const p = this.rest(hit); if (!p && brush.kind !== 'fill') return; this.painter.begin(brush, ...(p ?? ([0, 0.5, 0] as const))); this.flush(); }
  extendStroke(hit: THREE.Intersection) { const p = this.rest(hit); if (p) { this.painter.extend(...p); this.flush(); } }
  endStroke() { return this.painter.end(); }
  addStroke(s: StrokeData) { this.painter.add(s); this.flush(); }
  setStrokes(all: StrokeData[]) { this.painter.set(all); this.flush(); }
  undo() { this.painter.undo(); this.flush(); }
  clear() { this.painter.clear(); this.flush(); }
  get strokeCount() { return this.painter.count; }
  private flush() {
    const p = this.painter, { lo, hi } = p.dirty; if (lo >= hi) return; const row = p.size * 4, t = this.tex; p.dirty = { lo: 0, hi: 0 };
    // Whole uploads once much has changed, or while an earlier whole upload is still pending.
    if (!this.uploaded || hi - lo > p.size / 3 || t.updateRanges.length > p.size) { this.uploaded = false; t.clearUpdateRanges(); } else for (let y = lo; y < hi; y++) t.addUpdateRange(y * row, row);
    t.needsUpdate = true;
  }

  /* --- state --- */
  setHighlight(h: 'none' | 'self' | 'found' | 'reveal', color: THREE.ColorRepresentation = 0xffffff) {
    if (h !== this.mode) this.since = 0; this.mode = h; const c = new THREE.Color(color);
    this.mat.body.rim.value.set(c.r, c.g, c.b, h === 'self' ? 0.35 : h === 'found' ? 0.9 : 0);
    const line = h === 'reveal' || h === 'found';
    if (line && !this.lines) {
      const o = outlineMaterials(); const meshes = [o.hull, o.xray].map((m, i) => { const k = new THREE.Mesh(this.mesh.geometry, m); k.raycast = () => {}; k.renderOrder = 900 + i; this.inner.add(k); return k; });
      this.lines = { ...o, meshes };
    }
    if (this.lines) { this.lines.meshes[0].visible = line; this.lines.meshes[1].visible = h === 'reveal'; this.lines.u.uCol.value.copy(c); this.lines.u.uW.value = h === 'reveal' ? 0.022 : 0.012; this.lines.u.uA.value = 1; }
    if (h === 'none' || h === 'reveal') this.still();
  }
  private still() { this.inner.scale.set(1, 1, 1); this.inner.rotation.set(0, 0, 0); this.inner.position.set(0, 0, 0); this.inner.updateMatrixWorld(true); }
  update(dt: number, time: number) {
    this.since += dt;
    if (this.moving) {
      const k = 1 - Math.exp(-dt * 16), g = this.group; g.position.lerp(this.pos, k); g.quaternion.slerp(this.quat, k); g.scale.setScalar(g.scale.x + (this.scale - g.scale.x) * k);
      if (g.position.distanceToSquared(this.pos) < 1e-6 && g.quaternion.angleTo(this.quat) < 2e-3 && Math.abs(g.scale.x - this.scale) < 1e-3) this.land();
    }
    const i = this.inner, t = this.since;
    if (this.mode === 'self') { const b = Math.sin(time * 1.9) * 0.006; i.scale.set(1 - b * 0.5, 1 + b, 1 - b * 0.5); }
    else if (this.mode === 'found') {
      const pop = Math.exp(-4 * t) * Math.sin(t * 13) * 0.24, hop = Math.exp(-1.6 * t) * Math.abs(Math.sin(t * 7)) * 0.12;
      i.scale.set(1 - pop * 0.6, 1 + pop, 1 - pop * 0.6); i.position.y = hop; i.rotation.z = Math.sin(t * 9) * (0.03 + 0.12 * Math.exp(-1.8 * t)); i.rotation.y = Math.sin(t * 4.5) * 0.06;
    } else if (this.mode === 'reveal' && this.lines) { const p = 0.5 + 0.5 * Math.sin(time * 5); this.lines.u.uA.value = 0.6 + 0.4 * p; this.lines.u.uW.value = 0.016 + 0.014 * p; }
  }
  dispose() { this.group.removeFromParent(); this.tex.dispose(); this.mat.dispose(); this.lines?.hull.dispose(); this.lines?.xray.dispose(); }
}
