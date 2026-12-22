#!/usr/bin/env node
/**
 * Screenshots of every UI screen over a stand-in background, on phone and desktop.
 *   node scripts/shot-ui.mjs <outdir> [--size 390x844,1440x900] [--extra "bg=light&z=8.2"] [screen ...]
 * Prints page errors, sideways overflow, and off-screen or undersized controls.
 */
import { createServer } from 'vite';
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2); let sizes = ['390x844', '1440x900'], extra = ''; const rest = [];
while (args.length) { const a = args.shift(); if (a === '--size') sizes = args.shift().split(','); else if (a === '--extra') extra = `&${args.shift()}`; else rest.push(a); }
const [out, ...only] = rest; if (!out) { console.error('usage: shot-ui.mjs <outdir> [screen ...]'); process.exit(1); }
mkdirSync(out, { recursive: true });
const server = await createServer({ logLevel: 'error', cacheDir: `/tmp/vite-${process.pid}`, server: { port: 0, host: '127.0.0.1', hmr: false, watch: null } });
await server.listen(); const { port } = server.httpServer.address();
const browser = await chromium.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome' });
let code = 0;
try {
  for (const size of sizes) {
    const [width, height] = size.split('x').map(Number), phone = width < 800;
    const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: phone ? 2 : 1, hasTouch: phone, isMobile: phone });
    const page = await context.newPage();
    page.on('console', (m) => { if (m.type() === 'error') console.log('[error]', m.text().slice(0, 600)); });
    page.on('pageerror', (e) => { code = 1; console.log('[pageerror]', e.stack ?? e.message); });
    let screens = only;
    if (!screens.length) { await page.goto(`http://127.0.0.1:${port}/ui.html`); await page.waitForFunction('window.__ready'); screens = await page.evaluate('window.__screens'); }
    for (const s of screens) {
      await page.goto(`http://127.0.0.1:${port}/ui.html?screen=${s}${extra}`); await page.waitForFunction('window.__ready'); await page.waitForTimeout(s.startsWith('hunt-') ? 240 : 420);
      const file = path.join(out, `${size}-${s}.png`); await page.screenshot({ path: file });
      const bad = await page.evaluate(() => {
        const r = []; const W = innerWidth, H = innerHeight;
        if (document.documentElement.scrollWidth > W) r.push('page scrolls sideways');
        for (const b of document.querySelectorAll('.zh button, .zh [role=slider], .zh input')) {
          if (!b.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue; const q = b.getBoundingClientRect(); const n = b.getAttribute('aria-label') ?? b.textContent;
          if (b.matches('.rung')) continue;
          if (Math.min(q.width, q.height) < 43.5) r.push(`small ${n} ${q.width | 0}x${q.height | 0}`);
          if ((q.right > W + 1 || q.left < -1 || q.bottom > H + 1 || q.top < -1) && !b.closest('.poses, .recents, .players, .lobbies, .pane')) r.push(`off-screen ${n}`);
        }
        return r;
      });
      console.log(file, bad.length ? bad.join('; ') : 'ok');
    }
    await context.close();
  }
} catch (e) { code = 1; console.log(String(e.stack ?? e).slice(0, 2000)); }
await browser.close(); await server.close(); process.exit(code);
