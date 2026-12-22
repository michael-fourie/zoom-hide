import * as THREE from 'three';
import type { World } from '../engine/world';
import { DEFAULT_LOOK, type Look } from '../engine/types';
import { bodyMaterial, GLOW_GAIN, type BodyMaterial } from './material';

export type RGB = [number, number, number];
/** Turns a colour from world.sampleLinear into the paint that looks the same on a body there. */
export interface AlbedoMapper {
  (sampledSceneLinear: THREE.Color): RGB;
  /** Scene colour a body painted with this albedo shows. */
  toScene(albedo: RGB): THREE.Color;
  /** Glow slider value (0..1) needed when the sample is brighter than any lit paint; usually 0. */
  glowFor(sampled: THREE.Color): number;
  /** Scene-linear (post exposure) colour of a white and of a black body here. */
  readonly white: THREE.Color; readonly black: THREE.Color; readonly look: Look;
}
const PX = 24, LAYER = 30;
let probe: { mesh: THREE.Mesh; white: BodyMaterial; black: BodyMaterial; cam: THREE.PerspectiveCamera; rt: THREE.WebGLRenderTarget } | null = null;

/**
 * Lights a white and a black ball standing where the body will be, with the level's real lights, shadows, fog and the
 * player's view, and inverts that. Costs two tiny draws and a read-back: call it on placement, not per frame.
 * `at` is the contact point; `normal` the surface normal there (default up).
 */
export function calibrate(world: World, level: number, at: THREE.Vector3, normal = new THREE.Vector3(0, 1, 0)): AlbedoMapper {
  const lv = world.levels[level], look: Look = { ...DEFAULT_LOOK, ...lv?.look };
  const white = new THREE.Color(1, 1, 1), black = new THREE.Color(0, 0, 0);
  if (lv) {
    probe ??= {
      mesh: new THREE.Mesh(new THREE.SphereGeometry(0.2, 24, 16)), white: bodyMaterial(null, 0xffffff), black: bodyMaterial(null, 0x000000), cam: new THREE.PerspectiveCamera(),
      rt: new THREE.WebGLRenderTarget(PX, PX, { type: THREE.HalfFloatType, generateMipmaps: false }),
    };
    const { mesh, cam, rt } = probe, r = world.renderer, s = lv.scene, n = normal.clone().normalize();
    mesh.position.copy(at).addScaledVector(n, 0.34); mesh.layers.set(LAYER); mesh.receiveShadow = true; s.add(mesh); mesh.updateMatrixWorld(true);
    // Seen from where the player is looking, so fog and facing match.
    const act = world.camera(level); if (Math.abs(level - world.rig.n) <= 1) cam.position.setFromMatrixPosition(act.matrixWorld); else cam.position.copy(mesh.position).add(new THREE.Vector3(3, 6, 5));
    const d = Math.max(0.5, cam.position.distanceTo(mesh.position)); cam.fov = (2 * Math.atan(0.21 / d) * 180) / Math.PI; cam.near = d * 0.5; cam.far = d * 1.5; cam.layers.set(LAYER);
    cam.lookAt(mesh.position); cam.updateProjectionMatrix(); cam.updateMatrixWorld(true);
    s.traverse((o) => { if ((o as THREE.Light).isLight) o.layers.enable(LAYER); });
    const old = { bg: s.background, sh: r.shadowMap.autoUpdate, need: r.shadowMap.needsUpdate, rt: r.getRenderTarget(), a: r.getClearAlpha(), c: r.getClearColor(new THREE.Color()) };
    s.background = null; r.shadowMap.autoUpdate = false; r.shadowMap.needsUpdate = false; r.setClearColor(0, 0); r.setRenderTarget(rt);
    const read = (m: BodyMaterial, out: THREE.Color) => {
      m.body.up.value.copy(n); mesh.material = m; r.render(s, cam); const b = new Uint16Array(PX * PX * 4); r.readRenderTargetPixels(rt, 0, 0, PX, PX, b);
      const f = THREE.DataUtils.fromHalfFloat, c = [0, 0, 0]; let k = 0;
      for (let i = 0; i < b.length; i += 4) if (f(b[i + 3]) > 0.99) { for (let j = 0; j < 3; j++) c[j] += f(b[i + j]); k++; }
      if (k) out.setRGB(c[0] / k, c[1] / k, c[2] / k, THREE.LinearSRGBColorSpace);
    };
    try { read(probe.white, white); read(probe.black, black); } finally {
      s.remove(mesh); s.background = old.bg; r.shadowMap.autoUpdate = old.sh; r.shadowMap.needsUpdate = old.need; r.setRenderTarget(old.rt); r.setClearColor(old.c, old.a);
    }
  }
  const W = white.toArray() as RGB, K = black.toArray() as RGB, span = W.map((w, i) => Math.max(w - K[i], 0.02 * Math.max(...W), 1e-4));
  const raw = (c: THREE.Color) => (ungrade(c, look).toArray() as RGB).map((v, i) => (v - K[i]) / span[i]) as RGB;
  return Object.assign((c: THREE.Color): RGB => { const a = raw(c), m = Math.max(1, ...a); return a.map((v) => Math.min(1, Math.max(0.002, v / m))) as RGB; }, {
    toScene: (a: RGB) => grade(new THREE.Color(...a.map((v, i) => K[i] + span[i] * v) as RGB), look),
    glowFor: (c: THREE.Color) => { const a = raw(c), m = Math.max(...a); if (m <= 1.15) return 0; const extra = Math.max(...ungrade(c, look).toArray()) * (1 - 1 / m); return Math.min(1, Math.sqrt(extra / GLOW_GAIN)); },
    white, black, look,
  });
}

/* ---------- the compositor's display transform and its inverse ---------- */
const IN = new THREE.Matrix3().set(0.842479062253094, 0.0784335999999992, 0.0792237451477643, 0.0423282422610123, 0.878468636469772, 0.0791661274605434, 0.0423756549057051, 0.0784336, 0.879142973793104);
const OUT = new THREE.Matrix3().set(1.19687900512017, -0.0980208811401368, -0.0990297440797205, -0.0528968517574562, 1.15190312990417, -0.0989611768448433, -0.0529716355144438, -0.0980434501171241, 1.15107367264116);
const IN_INV = IN.clone().invert(), OUT_INV = OUT.clone().invert();
const curve = (x: number) => { const y = x * x, z = y * y; return 15.5 * z * y - 40.14 * z * x + 31.96 * z - 6.868 * y * x + 0.4298 * y + 0.1191 * x - 0.00232; };
const uncurve = (v: number) => { let a = 0, b = 1; for (let i = 0; i < 24; i++) { const m = (a + b) / 2; if (curve(m) < v) a = m; else b = m; } return (a + b) / 2; };
const LUMA = [0.2126, 0.7152, 0.0722];
const v3 = (a: number[]) => new THREE.Vector3(a[0], a[1], a[2]);
/** A level's own grade, exactly as the compositor applies it, and its inverse. */
export function grade(c: THREE.Color, look: Look): THREE.Color {
  const a = c.toArray().map((v, i) => v * look.exposure * look.tint[i]), l = a.reduce((s, v, i) => s + v * LUMA[i], 0);
  return new THREE.Color(...a.map((v) => 0.18 * Math.pow(Math.max(0, l + (v - l) * look.saturation) / 0.18, look.contrast)) as RGB);
}
export function ungrade(c: THREE.Color, look: Look): THREE.Color {
  const a = c.toArray().map((v) => 0.18 * Math.pow(Math.max(v, 0) / 0.18, 1 / look.contrast)), l = a.reduce((s, v, i) => s + v * LUMA[i], 0);
  return new THREE.Color(...a.map((v, i) => Math.max(0, l + (v - l) / look.saturation) / (look.exposure * look.tint[i])) as RGB);
}
/** Graded scene colour (as from sampleLinear) to the CSS colour the screen shows, ignoring AO, bloom and vignette. */
export function sceneToCss(c: THREE.Color): string {
  let g = v3(c.toArray()).applyMatrix3(IN).toArray().map((v) => curve((Math.min(4.026069, Math.max(-12.47393, Math.log2(Math.max(v, 1e-10)))) + 12.47393) / 16.5));
  g = g.map((v) => Math.pow(Math.max(v, 0), 1.12)); const L = g.reduce((s, v, i) => s + v * LUMA[i], 0);
  g = v3(g.map((v) => L + (v - L) * 1.28)).applyMatrix3(OUT).toArray();
  return '#' + g.map((v) => Math.round(255 * Math.min(1, Math.max(0, v))).toString(16).padStart(2, '0')).join('');
}
export function cssToScene(css: string): THREE.Color {
  const h = new THREE.Color(css).getHex(THREE.SRGBColorSpace); let g: number[] = v3([(h >> 16) & 255, (h >> 8) & 255, h & 255].map((v) => v / 255)).applyMatrix3(OUT_INV).toArray();
  const L = g.reduce((s, v, i) => s + v * LUMA[i], 0); g = g.map((v) => Math.pow(Math.min(1, Math.max(0, L + (v - L) / 1.28)), 1 / 1.12));
  const s: number[] = v3(g.map((v) => 2 ** (uncurve(v) * 16.5 - 12.47393))).applyMatrix3(IN_INV).toArray(); return new THREE.Color(...s.map((v) => Math.max(0, v)) as RGB);
}
/** Paint for a colour-picker colour, so the body shows about that colour on screen. */
export const displayToAlbedo = (cssHex: string, mapper: AlbedoMapper): RGB => mapper(cssToScene(cssHex));
/** Swatch for a paint: how it will look on the body here, or its plain sRGB value without a mapper. */
export const albedoToCss = (albedo: RGB, mapper?: AlbedoMapper): string => (mapper ? sceneToCss(mapper.toScene(albedo)) : '#' + new THREE.Color(...albedo).getHexString(THREE.SRGBColorSpace));
