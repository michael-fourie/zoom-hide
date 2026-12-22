/** Bench for the body: ?bench=1 for scripts/shot-char.mjs, otherwise orbit a line-up with the mouse. */
import * as THREE from 'three';
import { World } from '../engine/world';
import type { Quality } from '../engine/types';
import { makeEnv, makeSun } from '../engine/kit';
import { DEFAULT_SETTINGS } from '../../shared/protocol';
import { albedoToCss, bodyOffset, calibrate, createCharacter, cssToScene, displayToAlbedo, orientOnSurface, POSES, sceneToCss, type Character, type RGB } from './index';
import { bodyMesh, texelMap } from './body';
void DEFAULT_SETTINGS;

const q = new URLSearchParams(location.search), quality = Number(q.get('q') ?? 2) as Quality;
const canvas = document.getElementById('c') as HTMLCanvasElement;
const t0 = performance.now(); bodyMesh(); const t1 = performance.now(); texelMap(512); console.info('build ms', t1 - t0, 'texels ms', performance.now() - t1);
const world = new World(canvas, quality);
const studio = () => {
  const s = new THREE.Scene(); s.background = new THREE.Color(0x9aa6ad); s.environment = makeEnv(world.renderer, { top: 0xaac4ff, horizon: 0xffffff, bottom: 0x776655, intensity: 0.55 });
  const g = new THREE.Mesh(new THREE.PlaneGeometry(60, 60).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x7d8a90, roughness: 0.9 })); g.receiveShadow = true; s.add(g);
  const sun = makeSun([0.7, 1.3, 0.9], 0xfff0dd, 2.6, 2048, 6); s.add(sun); return { scene: s, anchor: null, heightAt: () => 0, pickables: [g], sun };
};
const hitAt = (c: Character, o: THREE.Vector3, d: THREE.Vector3) => { c.group.updateMatrixWorld(true); return new THREE.Raycaster(o, d.normalize()).intersectObjects(c.targets)[0]; };
type P = Record<string, number>;
const body = (o: object) => ({ level: 0, pos: [0, 0, 0] as [number, number, number], quat: [0, 0, 0, 1] as [number, number, number, number], scale: 1, pose: 0, gloss: 0, glow: 0, ...o });
let made: Character[] = [];
const add = (scene: THREE.Scene) => { const c = createCharacter(`b${made.length}`, quality); made.push(c); scene.add(c.group); return c; };
const wipe = () => { made.forEach((c) => c.dispose()); made = []; };

async function sheet(p: P) {
  wipe(); const lv = studio(); world.levels.fill(null); world.levels[0] = lv; world.rig.jump(0, 0, 0); world.rig.lock = null;
  const only = p.pose ?? -1, first = only >= 0 ? only : p.from ?? 0, list = POSES.slice(first, only >= 0 ? only + 1 : first + 8);
  list.forEach((_, k) => {
    const c = add(lv.scene), pose = first + k, x = only >= 0 ? 0 : (k % 4 - 1.5) * 1.35, z = only >= 0 ? 0 : (k < 4 ? -0.75 : 0.8); const Q = orientOnSurface(new THREE.Vector3(0, 1, 0), p.spin ?? 0, 0, 0, pose);
    c.setBody(body({ pose, quat: Q.toArray(), pos: [x, bodyOffset(pose, 1, Q), z] }), true);
    if (p.paint === 1) decorate(c, k);
    if (p.hl) c.setHighlight((['none', 'self', 'found', 'reveal'] as const)[p.hl < 0 ? k % 4 : p.hl], 0xffb030); c.update(0.09, 1.2);
  });
  lv.sun.shadow.needsUpdate = true; lv.scene.updateMatrixWorld(true);
  view(p.dist ?? (only >= 0 ? 2.4 : 6), p.yaw ?? 25, p.pitch ?? 30, p.up ?? 0.35);
  // paint=2: after the first upload, so partial texture updates are exercised.
  if (p.paint === 2) { made.forEach((c, k) => { decorate(c, k); }); world.render(1 / 60); const c = made[0]; for (let i = 0; i < 2; i++) { const f = new THREE.Vector3(0.1, 0.2, 1), h = hitAt(c, new THREE.Vector3(i ? -0.04 : 0.04, 0.55, 0).addScaledVector(f, 3), f.negate()); if (h) { c.beginStroke({ kind: 'hard', color: [1, 0.2, 0.6], radius: 0.02, opacity: 1 }, h); c.endStroke(); world.render(1 / 60); } } }
}
function view(dist: number, yaw: number, pitch: number, y: number, at = new THREE.Vector3(0, 0, 0)) {
  const r = world.rig; r.lock = { level: r.n, pos: at.clone().add(new THREE.Vector3(0, y, 0)), min: -1, max: 1 }; r.target.copy(r.lock.pos);
  r.z = r.tz = r.n - Math.log(dist / r_BASE) / Math.log(20); r.yaw = r.tyaw = (yaw * Math.PI) / 180; r.pitch = r.tpitch = (pitch * Math.PI) / 180; world.time = 5; world.render(1 / 60); world.render(1 / 60);
}
let r_BASE = 26;
function decorate(c: Character, k: number) {
  const o = c.group.position.clone(), front = new THREE.Vector3(0, 0.1, 1);
  const paint = (kind: 'soft' | 'hard' | 'speckle' | 'streak', color: RGB, radius: number, pts: [number, number][]) => {
    let first = true; for (const [x, y] of pts) { const h = hitAt(c, o.clone().add(new THREE.Vector3(x, y, 0)).addScaledVector(front, 3), front.clone().negate()); if (!h) continue; if (first) c.beginStroke({ kind, color, radius, opacity: 1 }, h); else c.extendStroke(h); first = false; } c.endStroke();
  };
  const line = (x0: number, y0: number, x1: number, y1: number, n = 24) => Array.from({ length: n }, (_, i): [number, number] => [x0 + ((x1 - x0) * i) / (n - 1), y0 + ((y1 - y0) * i) / (n - 1)]);
  c.beginStroke({ kind: 'fill', color: [[0.12, 0.35, 0.05], [0.5, 0.25, 0.1], [0.3, 0.32, 0.36], [0.6, 0.05, 0.03]][k % 4] as RGB, radius: 0.1, opacity: 1 }, hitAt(c, o.clone().add(new THREE.Vector3(0, 5, 0)), new THREE.Vector3(0, -1, 0))); c.endStroke();
  paint('soft', [0.9, 0.75, 0.2], 0.12, line(-0.2, 0.4, 0.2, 0.7)); paint('speckle', [0.95, 0.95, 0.9], 0.14, line(-0.05, 0.85, 0.05, 0.85)); paint('streak', [0.02, 0.05, 0.02], 0.07, line(0, 0.35, 0.03, 0.62)); paint('hard', [0.1, 0.2, 0.8], 0.03, line(-0.09, 0.05, -0.05, 0.35));
}
/** Places bodies on a real level, fills them with the colour picked beside them and measures the difference. */
async function hide(p: P) {
  wipe(); world.rig.lock = null; const n = Math.floor(p.z ?? 0); if (!built.has(n)) { world.levels[n] = null; (world as unknown as { building: Map<number, unknown> }).building.delete(n); built.add(n); } await world.build(n); const lv = world.levels[n]!; world.rig.n = n;
  world.rig.jump(n, p.x ?? 0, p.y ?? 0); view(p.dist ?? 5, p.yaw ?? 30, p.pitch ?? 50, 0, new THREE.Vector3(p.x ?? 0, lv.heightAt(p.x ?? 0, p.y ?? 0), p.y ?? 0));
  const W = canvas.clientWidth, H = canvas.clientHeight; const poses = [p.pose ?? 2, 5, 0]; const out: unknown[] = []; const todo: (() => void)[] = [];
  const spots = poses.map((pose, i) => ({ pose, px: W * (0.28 + 0.22 * i), py: H * 0.55, hit: world.pick(W * (0.28 + 0.22 * i), H * 0.55) })), colours = spots.map((s) => world.sampleLinear(s.px, s.py, 14));
  spots.forEach((s, i) => {
    if (!s.hit) { out.push('miss'); return; } const c = add(lv.scene), Q = orientOnSurface(s.hit.normal, 0, 0, 0, s.pose), t = performance.now(), map = calibrate(world, n, s.hit.point, s.hit.normal), ms = performance.now() - t;
    c.setBody(body({ level: n, pose: s.pose, quat: Q.toArray(), glow: p.glow ? map.glowFor(colours[i]) : 0, pos: s.hit.point.clone().addScaledVector(s.hit.normal, bodyOffset(s.pose, 1, Q, s.hit.normal)).toArray() }), true);
    if (p.hl) { c.setHighlight('reveal', 0xffb030); c.update(0.09, 1.2); } if (p.blank && i === 1) return; const a = map(colours[i]); c.addStroke((() => { const k = createCharacter('tmp', 0); k.group.position.set(0, 0, 0); k.group.updateMatrixWorld(true); const h = hitAt(k, new THREE.Vector3(0, 0.5, 5), new THREE.Vector3(0, 0, -1)); k.beginStroke({ kind: 'fill', color: a, radius: 0.1, opacity: 1 }, h); const r = k.endStroke()!; k.dispose(); return r; })());
    todo.push(() => {
      // Mean colour over the pixels where the body is in front.
      const sum = new THREE.Color(0, 0, 0); let m = 0; const box = new THREE.Box3().setFromObject(c.group), v = new THREE.Vector3(), cam = world.active.camera; let x0 = 1e9, x1 = 0, y0 = 1e9, y1 = 0;
      for (let k = 0; k < 8; k++) { v.set(k & 1 ? box.max.x : box.min.x, k & 2 ? box.max.y : box.min.y, k & 4 ? box.max.z : box.min.z).project(cam); const X = (v.x * 0.5 + 0.5) * W, Y = (0.5 - v.y * 0.5) * H; x0 = Math.min(x0, X); x1 = Math.max(x1, X); y0 = Math.min(y0, Y); y1 = Math.max(y1, Y); }
      for (let y = y0; y < y1; y += 6) for (let x = x0; x < x1; x += 6) { const h = world.pick(x, y, c.targets); if (h && h.object === c.targets[0]) { sum.add(world.sampleLinear(x, y, 0)); m++; } }
      sum.multiplyScalar(1 / Math.max(1, m)); const f = (k: THREE.Color) => k.toArray().map((q) => +q.toFixed(3));
      out.push({ pose: POSES[s.pose].id, wanted: f(colours[i]), body: f(sum), css: [sceneToCss(colours[i], map.look), sceneToCss(sum, map.look)], albedo: a.map((q) => +q.toFixed(3)), white: f(map.white), glow: +map.glowFor(colours[i]).toFixed(2), ms: +ms.toFixed(1), roundTrip: albedoToCss(displayToAlbedo('#6a8a40', map), map), inv: sceneToCss(cssToScene('#c08050', map.look), map.look) });
    });
  });
  world.touchShadows(n); lv.scene.updateMatrixWorld(true); world.render(1 / 60); todo.forEach((f) => f()); world.render(1 / 60); return out;
}
const built = new Set<number>();
const w = window as unknown as { __ready: boolean; __shot: (p: P) => Promise<unknown>; world: World };
import('../../shared/levels').then(({ BASE_DIST }) => { r_BASE = BASE_DIST; w.world = world; w.__shot = async (p) => (p.z !== undefined ? hide(p) : (await sheet(p), null)); w.__ready = true; if (!q.has('bench')) void play(); });
async function play() {
  await sheet({ paint: 1 }); let last = performance.now(), painting = false; const r = world.rig;
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  const hit = (e: PointerEvent) => { const b = canvas.getBoundingClientRect(), c = new THREE.Raycaster(); c.setFromCamera(new THREE.Vector2(((e.clientX - b.left) / b.width) * 2 - 1, 1 - ((e.clientY - b.top) / b.height) * 2), world.active.camera); for (const k of made) { const h = c.intersectObjects(k.targets)[0]; if (h) return { k, h }; } return null; };
  let cur: Character | null = null;
  canvas.addEventListener('pointerdown', (e) => { const h = hit(e); if (h && e.button === 0) { painting = true; cur = h.k; cur.beginStroke({ kind: 'streak', color: [0.8, 0.1, 0.2], radius: 0.05, opacity: 1 }, h.h); } });
  canvas.addEventListener('pointermove', (e) => { if (painting && cur) { const h = hit(e); if (h?.k === cur) cur.extendStroke(h.h); } else if (e.buttons) r.orbitBy(-e.movementX * 0.005, e.movementY * 0.005); });
  addEventListener('pointerup', () => { cur?.endStroke(); painting = false; cur = null; });
  const loop = (t: number) => { const dt = Math.min(0.05, (t - last) / 1000); last = t; made.forEach((c) => c.update(dt, t / 1000)); world.frame(dt); requestAnimationFrame(loop); }; requestAnimationFrame(loop);
}
