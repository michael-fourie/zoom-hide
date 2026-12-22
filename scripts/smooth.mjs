#!/usr/bin/env node
/**
 * Finds pops in the zoom. A perfect zoom from z to z+dz is the same picture magnified, so each frame is compared with the
 * previous one scaled about the focus. Prints, per step, how much colour changed beyond that (0..255) and flags spikes.
 *   node scripts/smooth.mjs 3 5 [step=0.04] [q=0]
 */
import { createServer } from 'vite';
import { chromium } from 'playwright-core';
const [a, b, step = 0.04, q = 0] = process.argv.slice(2).map(Number);
const server = await createServer({ logLevel: 'error', cacheDir: `/tmp/vite-${process.pid}`, server: { port: 0, host: '127.0.0.1', hmr: false, watch: null } }); await server.listen();
const br = await chromium.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const p = await br.newPage({ viewport: { width: 320, height: 320 } }); p.setDefaultTimeout(300000); await p.goto(`http://127.0.0.1:${server.httpServer.address().port}/dev.html?bench=1&q=${q}`); await p.waitForFunction('window.__ready');
const rows = await p.evaluate(async ([a, b, step]) => {
  for (let l = Math.max(0, Math.floor(a) - 1); l <= Math.min(10, Math.ceil(b) + 1); l++) await window.world.build(l); await window.world.photograph();
  const N = 40, mk = () => { const c = document.createElement('canvas'); c.width = c.height = N; return c.getContext('2d', { willReadFrequently: true }); }, A = mk(), B = mk(), out = []; let prev = null;
  const src = window.world.canvas, keep = document.createElement('canvas'); keep.width = src.width; keep.height = src.height; const K = keep.getContext('2d');
  for (let z = a; z <= b + 1e-6; z += step) {
    window.world.rig.jump(z); window.world.time = 5; window.world.render(0); const s = 20 ** step, w = src.width;
    B.drawImage(src, 0, 0, N, N); if (prev !== null) { const c = w / s, o = (w - c) / 2; A.drawImage(keep, o, o, c, c, 0, 0, N, N); const x = A.getImageData(0, 0, N, N).data, y = B.getImageData(0, 0, N, N).data; let d = 0, m = [0, 0, 0]; for (let i = 0; i < x.length; i++) if (i % 4 < 3) { d += Math.abs(x[i] - y[i]); m[i % 4] += y[i] - x[i]; } out.push([z.toFixed(2), d / (N * N * 3), Math.max(...m.map((v) => Math.abs(v) / (N * N)))]); }
    K.drawImage(src, 0, 0); prev = z;
  } return out;
}, [a, b, step]);
const med = [...rows].map((r) => r[1]).sort((x, y) => x - y)[rows.length >> 1];
for (const [z, d, m] of rows) console.log(z, d.toFixed(1).padStart(5), `shift ${m.toFixed(1)}`, d > med * 1.8 + 1.5 || m > 2.5 ? '  <-- pop' : ''); console.log('median', med.toFixed(2)); await br.close(); await server.close(); process.exit(0);
