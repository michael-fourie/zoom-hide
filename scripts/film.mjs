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
// Every frame is a pure function of its index, so parts can render side by side.
await p.evaluate(async () => { await window.world.buildAll(); });
await p.evaluate(() => { window.__ease = (t, s) => { const x = Math.max(0, Math.min(10, (t - 1) / s)); const i = Math.floor(x), f = x - i; return Math.min(10, i + f - Math.sin(f * Math.PI * 2) * 0.1); }; });
for (let i = from; i < to; i++) {
  const f = `${out}/${String(i).padStart(5, '0')}.jpg`; if (existsSync(f)) continue;
  const d = await p.evaluate(async ([t, s]) => {
    const w = window.world; w.rig.jump(window.__ease(t, s)); w.time = t; w.render(1 / 24); return w.canvas.toDataURL('image/jpeg', 0.92);
  }, [i / +fps, +sec]);
  writeFileSync(f, Buffer.from(d.split(',')[1], 'base64'));
}
await b.close(); await server.close(); process.exit(0);
