#!/usr/bin/env node
/**
 * Screenshots of the body bench (char.html).
 *   node scripts/shot-char.mjs [--size 960x540] [--q 2] <outdir> "from=0" "pose=2&spin=30&yaw=25&pitch=30" "paint=1" "hl=-1" "z=3&x=1&y=2&dist=5"
 * Without z: the studio line-up (from = first pose, pose = just one, paint = sample strokes, hl = highlight 1..3 or -1 for all).
 * With z: bodies on that level, filled with the colour picked at their spot; prints wanted vs measured colour.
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
  await page.goto(`http://127.0.0.1:${port}/char.html?bench=1&q=${q}`); await page.waitForFunction('window.__ready');
  for (const v of views) {
    const p = Object.fromEntries(new URLSearchParams(v)); const name = p.name ?? v.replace(/[=&]/g, '_'); delete p.name;
    const params = Object.fromEntries(Object.entries(p).map(([k, x]) => [k, Number(x)]));
    const r = await page.evaluate(async (x) => { const s = await window.__shot(x); return { stats: s, img: document.getElementById('c').toDataURL('image/jpeg', 0.92) }; }, params);
    const { img, ...stats } = r; const { writeFileSync } = await import('node:fs'); const file = path.join(out, `${name}.jpg`);
    writeFileSync(file, Buffer.from(img.split(',')[1], 'base64')); console.log(file, JSON.stringify(stats));
  }
} catch (e) { code = 1; console.log(String(e.stack ?? e).slice(0, 2000)); }
await browser.close(); await server.close(); process.exit(code);
