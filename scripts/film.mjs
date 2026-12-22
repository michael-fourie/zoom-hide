#!/usr/bin/env node
/** Renders the full zoom frame by frame: node scripts/film.mjs <outdir> <part> <parts> [WxH] [fps] [secondsPerLevel] */
import { createServer } from 'vite';
import { chromium } from 'playwright-core';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
const [out, part, parts, size = '540x960', fps = '24', sec = '2'] = process.argv.slice(2); const [w, h] = size.split('x').map(Number); mkdirSync(out, { recursive: true });
const total = Math.round((10 * +sec + 2.5) * +fps), from = Math.floor((total * +part) / +parts), to = Math.floor((total * (+part + 1)) / +parts);
const server = await createServer({ logLevel: 'error', cacheDir: `/tmp/vite-film-${part}`, server: { port: 0, host: '127.0.0.1', hmr: false, watch: null } }); await server.listen();
const b = await chromium.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: w, height: h } }); p.setDefaultTimeout(300000); await p.goto(`http://127.0.0.1:${server.httpServer.address().port}/dev.html?bench=1&q=1`); await p.waitForFunction('window.__ready');
// The camera path is integrated from the start so every part agrees; only this part's frames are drawn.
for (let i = 0; i < 11; i++) if (i >= Math.floor(((from / +fps) - 1) / +sec) - 1 && i <= Math.ceil((to / +fps) / +sec) + 1) await p.evaluate((l) => window.world.build(l), i);
await p.evaluate(() => { window.__ease = (t, s) => { const x = Math.max(0, Math.min(10, (t - 1) / s)); const i = Math.floor(x), f = x - i; return Math.min(10, i + f - Math.sin(f * Math.PI * 2) * 0.1); }; });
for (let i = from; i < to; i++) {
  const f = `${out}/${String(i).padStart(5, '0')}.jpg`; if (existsSync(f)) continue;
  const d = await p.evaluate(async ([t, s]) => {
    const w = window.world, z = window.__ease(t, s), n = Math.min(10, Math.floor(z)), a = w.levels[n].anchor, k = Math.min(1, Math.max(0, (z - n) / 0.6)), e = k * k * (3 - 2 * k);
    w.rig.jump(z, a ? a.x * e : 0, a ? a.z * e : 0); w.rig.yaw = w.rig.tyaw = 0.5 + t * 0.05; w.rig.pitch = w.rig.tpitch = (54 * Math.PI) / 180; w.time = t; w.render(1 / 24); return w.canvas.toDataURL('image/jpeg', 0.92);
  }, [i / +fps, +sec]);
  writeFileSync(f, Buffer.from(d.split(',')[1], 'base64'));
}
await b.close(); await server.close(); process.exit(0);
