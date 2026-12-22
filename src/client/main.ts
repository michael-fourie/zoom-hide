import './ui/style.css';
import { World } from './engine/world';
import { defaultQuality, Game } from './game/game';

const canvas = document.getElementById('world') as HTMLCanvasElement, root = document.getElementById('app')!;

function fail(text: string) {
  const p = document.createElement('p'); p.textContent = text;
  p.style.cssText = 'position:fixed;inset:0;display:grid;place-items:center;margin:0;padding:32px;text-align:center;font:600 18px/1.4 system-ui;color:#e9f2df;background:#0b100c'; document.body.appendChild(p);
}

try {
  const world = new World(canvas, defaultQuality()), game = new Game(world, root);
  Object.assign(window, { __game: game }); // handy in the console and used by the browser tests
  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); fail('Your device ran out of graphics memory. Reload, then pick a lower quality in the menu.'); });
  let last = performance.now(), running = false;
  const loop = (t: number) => { const dt = Math.min(0.5, (t - last) / 1000); last = t; if (running) world.frame(Math.min(0.1, dt)); requestAnimationFrame(loop); };
  requestAnimationFrame(loop);
  game.load().then(() => { running = true; }, (e) => { console.error(e); fail('The world failed to load. Reload to try again.'); });
} catch (e) { console.error(e); fail('Zoom Hide needs WebGL 2. Try a recent version of Chrome, Safari, Edge or Firefox.'); }
