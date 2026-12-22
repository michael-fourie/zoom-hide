/** Bench for looking at levels without the game. See scripts/shot.mjs for query parameters. */
import { World } from './engine/world';
import type { Quality } from './engine/types';
import { LEVEL_COUNT } from '../shared/levels';

const q = new URLSearchParams(location.search);
const num = (k: string, d: number) => (q.has(k) ? Number(q.get(k)) : d);
const world = new World(document.getElementById('c') as HTMLCanvasElement, num('q', 2) as Quality);
const w = window as unknown as { world: World; __ready: boolean; __shot: (p: Record<string, number>) => Promise<unknown> };
w.world = world;
w.__shot = async (p) => {
  const z = p.z ?? 0, n = Math.floor(z);
  for (const i of [n - 1, n, n + 1]) if (i >= 0 && i < LEVEL_COUNT) await world.build(i);
  const a = world.levels[n]!.anchor; const atAnchor = p.anchor === 1 && a;
  world.rig.jump(z, atAnchor ? a.x : p.x ?? 0, atAnchor ? a.z : p.y ?? 0);
  world.rig.yaw = world.rig.tyaw = ((p.yaw ?? 30) * Math.PI) / 180; world.rig.pitch = world.rig.tpitch = ((p.pitch ?? world.levels[n]!.pitch ?? 52) * Math.PI) / 180;
  world.time = p.t ?? 5; world.renderer.info.autoReset = false;
  world.render(1 / 60); world.renderer.info.reset(); const t0 = performance.now(); world.render(1 / 60);
  world.sampleLinear(5, 5);
  return { ms: Math.round(performance.now() - t0), calls: world.renderer.info.render.calls, tris: world.renderer.info.render.triangles, textures: world.renderer.info.memory.textures, level: world.rig.level };
};
if (!q.has('bench')) {
  await w.__shot(Object.fromEntries([...q].map(([k, v]) => [k, Number(v)])));
  world.canvas.addEventListener('wheel', (e) => { const h = world.pick(e.clientX, e.clientY); const same = world.active.level === world.rig.n; world.rig.zoomBy(-e.deltaY * 0.0006, same ? h?.point.x : undefined, same ? h?.point.z : undefined); e.preventDefault(); }, { passive: false });
  world.canvas.addEventListener('pointermove', (e) => { if (e.buttons === 1) world.rig.panPixels(e.movementX, e.movementY, innerHeight, world.camA.fov); if (e.buttons === 2) world.rig.orbitBy(-e.movementX * 0.005, e.movementY * 0.005); });
  world.canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  addEventListener('keydown', (e) => { if (e.key >= '0' && e.key <= '9') world.rig.flyTo(+e.key); if (e.key === '-') world.rig.flyTo(10); });
  addEventListener('resize', () => world.resize());
  for (let i = 0; i < LEVEL_COUNT; i++) void world.build(i);
  let last = performance.now();
  const loop = (t: number) => { world.frame(Math.min(0.05, (t - last) / 1000)); last = t; requestAnimationFrame(loop); };
  requestAnimationFrame(loop);
}
w.__ready = true;
