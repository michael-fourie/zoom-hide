#!/usr/bin/env node
/**
 * Screenshots of any view, rendered in headless Chrome with software WebGL.
 *   node scripts/shot.mjs [--size 960x540] [--q 2] <outdir> "z=3.2&x=1&y=-2&yaw=30&pitch=50&t=5&name=foo" ["z=..."]
 * z = level + local zoom (3.0 frames all of level 3; 3.6 is close; 4.0 frames level 4).
 * x,y = focus on the plate; anchor=1 focuses the portal to the next level. pitch/yaw in degrees.
 * Prints draw stats per view plus any console errors. Views share one page, so pass several at once.
 */
import { createServer } from 'vite';
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2); let size = [960, 540], q = 2; const rest = [];
while (args.length) { const a = args.shift(); if (a === '--size') size = args.shift().split('x').map(Number); else if (a === '--q') q = +args.shift(); else rest.push(a); }
const [out, ...views] = rest; if (!out || !views.length) { console.error('usage: shot.mjs <outdir> "z=..."'); process.exit(1); }
mkdirSync(out, { recursive: true });
const server = await createServer({ logLevel: 'error', cacheDir: `/tmp/vite-${process.pid}`, server: { port: 0, host: '127.0.0.1', hmr: false, watch: null } });
await server.listen(); const { port } = server.httpServer.address();
const browser = await chromium.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
let code = 0;
try {
  const page = await browser.newPage({ viewport: { width: size[0], height: size[1] } }); page.setDefaultTimeout(300000);
  const seen = new Set();
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type()) && !/GPU stall|swiftshader/i.test(m.text()) && !seen.has(m.text())) { seen.add(m.text()); console.log(`[${m.type()}]`, m.text().slice(0, 1500)); } });
  page.on('pageerror', (e) => { code = 1; console.log('[pageerror]', e.stack ?? e.message); });
  await page.goto(`http://127.0.0.1:${port}/dev.html?bench=1&q=${q}`); await page.waitForFunction('window.__ready');
  for (const v of views) {
    const p = Object.fromEntries(new URLSearchParams(v)); const name = p.name ?? `z${p.z}${p.anchor ? '-anchor' : ''}`; delete p.name;
    const params = Object.fromEntries(Object.entries(p).map(([k, x]) => [k, Number(x)]));
    const r = await page.evaluate(async (x) => { const s = await window.__shot(x); return { ...s, img: document.getElementById('c').toDataURL('image/jpeg', 0.92) }; }, params);
    const { img, ...stats } = r; const { writeFileSync } = await import('node:fs'); const file = path.join(out, `${name}.jpg`);
    writeFileSync(file, Buffer.from(img.split(',')[1], 'base64')); console.log(file, JSON.stringify(stats));
  }
} catch (e) { code = 1; console.log(String(e.stack ?? e).slice(0, 2000)); }
await browser.close(); await server.close(); process.exit(code);
