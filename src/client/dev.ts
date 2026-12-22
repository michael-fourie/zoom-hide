/** Bench for looking at levels without the game. See scripts/shot.mjs for query parameters. */
import { World } from './engine/world';
import type { Quality } from './engine/types';
import { PITCH, YAW } from './engine/rig';
import { LEVEL_COUNT } from '../shared/levels';

const q = new URLSearchParams(location.search);
const num = (k: string, d: number) => (q.has(k) ? Number(q.get(k)) : d);
const world = new World(document.getElementById('c') as HTMLCanvasElement, num('q', 2) as Quality);
const w = window as unknown as { world: World; __ready: boolean; __shot: (p: Record<string, number>) => Promise<unknown> };
w.world = world;
/** Renders the game's own view at zoom z. x,y look off the axis (bench only); shot=1 returns level z's stored picture. */
let photographed = -1;
w.__shot = async (p) => {
  const z = p.z ?? 0, n = Math.max(0, Math.floor(z)), deepest = Math.min(LEVEL_COUNT - 1, n + 2);
  for (let i = Math.max(0, n - 1); i <= deepest; i++) await world.build(i);
  if (photographed < deepest) { await world.photograph(deepest, Math.max(0, n - 1)); photographed = deepest; }
  if (p.x === undefined) world.rig.jump(z); else world.rig.jump(z, p.x, p.y ?? 0);
  world.rig.yaw = p.yaw === undefined ? YAW : (p.yaw * Math.PI) / 180; world.rig.pitch = p.pitch === undefined ? PITCH : (p.pitch * Math.PI) / 180;
  world.time = p.t ?? 5; world.renderer.info.autoReset = false;
  world.render(1 / 60); world.renderer.info.reset(); const t0 = performance.now(); world.render(1 / 60); world.sampleLinear(5, 5);
  return { ms: Math.round(performance.now() - t0), calls: world.renderer.info.render.calls, tris: world.renderer.info.render.triangles, textures: world.renderer.info.memory.textures, level: world.rig.level };
};
if (!q.has('bench')) {
  await w.__shot(Object.fromEntries([...q].map(([k, v]) => [k, Number(v)])));
  world.canvas.addEventListener('wheel', (e) => { world.rig.zoomBy(-e.deltaY * 0.0008); e.preventDefault(); }, { passive: false });
  world.canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  addEventListener('keydown', (e) => { if (e.key >= '0' && e.key <= '9') world.rig.flyTo(+e.key); if (e.key === '-') world.rig.flyTo(10); });
  addEventListener('resize', () => world.resize());
  await world.buildAll();
  let last = performance.now();
  const loop = (t: number) => { world.frame(Math.min(0.05, (t - last) / 1000)); last = t; requestAnimationFrame(loop); };
  requestAnimationFrame(loop);
}
w.__ready = true;
