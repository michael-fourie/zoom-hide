#!/usr/bin/env node
/**
 * Plays one real round in three headless browsers against `wrangler dev`: host, join from the open list, hide, paint,
 * search, tag, reveal. Needs `npm run build` first. node scripts/e2e.mjs [outdir]
 */
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright-core';

const out = process.argv[2] ?? 'shots/e2e'; mkdirSync(out, { recursive: true });
const port = 8900 + Math.floor(Math.random() * 90), base = `http://127.0.0.1:${port}`;
const srv = spawn('npx', ['wrangler', 'dev', '--local', '--port', String(port), '--persist-to', `/tmp/zh-e2e-${port}`], { env: { ...process.env, WRANGLER_SEND_METRICS: 'false', CI: '1' }, detached: true });
let log = ''; srv.stdout.on('data', (d) => (log += d)); srv.stderr.on('data', (d) => (log += d));
const t0 = Date.now(), say = (...a) => console.log(`[${((Date.now() - t0) / 1000).toFixed(0)}s]`, ...a);
const until = async (f, ms, what) => { const e = Date.now() + ms; for (;;) { const v = await f().catch(() => null); if (v) return v; if (Date.now() > e) throw new Error(`timed out: ${what}`); await new Promise((r) => setTimeout(r, 250)); } };
const need = (c, m) => { if (!c) throw new Error(`FAILED: ${m}`); say('ok', m); };
let code = 0; const browsers = [];
try {
  await until(async () => (await fetch(`${base}/api/lobbies`)).ok, 60000, 'server');
  const open = async (name, vp) => {
    const b = await chromium.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] }); browsers.push(b);
    const c = await b.newContext({ viewport: vp, hasTouch: vp.width < 600, reducedMotion: 'reduce' }), p = await c.newPage(); p.setDefaultTimeout(60000);
    p.on('pageerror', (e) => { code = 1; say(name, 'PAGEERROR', e.stack ?? e.message); }); p.on('console', (m) => { if (m.type() === 'error') say(name, 'console', m.text().slice(0, 400)); });
    await p.addInitScript((n) => localStorage.setItem('zoomhide.prefs', JSON.stringify({ name: n, quality: 0, muted: true })), name);
    const broken = new Promise((_, no) => { const f = (m) => no(new Error(`${name} could not load: ${m.slice(0, 300)}`)); p.on('pageerror', (e) => f(String(e))); p.on('console', (m) => { if (m.type() === 'error' && /Error:/.test(m.text())) f(m.text()); }); }); broken.catch(() => {});
    await p.goto(base); await Promise.race([p.waitForFunction(() => document.querySelector('.loading')?.hidden, null, { timeout: 240000 }), broken]);
    // Software GL: tiny resolution between screenshots.
    await p.evaluate(() => { const w = window.__game.world; window.__game.govern = () => {}; w.resolution = 0.3; w.resize(); }); say(name, 'loaded'); return p;
  };
  const [ana, ben, cy] = await Promise.all([open('Ana', { width: 390, height: 844 }), open('Ben', { width: 1100, height: 700 }), open('Cy', { width: 1100, height: 700 })]);
  const shot = async (p, n) => { await p.evaluate(async () => { const w = window.__game.world; w.resolution = 1; w.resize(); w.render(0.016); await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); }); await p.screenshot({ path: `${out}/${n}.jpg`, type: 'jpeg', quality: 88 }); await p.evaluate(() => { const w = window.__game.world; w.resolution = 0.3; w.resize(); }); };
  const G = (p, f, a) => p.evaluate(f, a), phase = (p) => G(p, () => window.__game.phase);
  await shot(ana, '01-home');
  await ana.getByRole('button', { name: 'Host a game' }).click(); await ana.getByRole('button', { name: 'Open the lobby' }).click();
  await until(async () => (await phase(ana)) === 'lobby', 20000, 'host in lobby'); const room = await G(ana, () => window.__game.state.code); say('room', room);
  for (const p of [ben, cy]) { await G(p, () => window.__game.refresh()); await p.locator('button', { has: p.locator('.lobby-go') }).first().click(); }
  await until(async () => (await G(ana, () => window.__game.state.players.length)) === 3, 30000, 'three players'); need(true, 'two browsers joined from the open-lobby list');
  await G(ana, () => window.__game.net.send({ t: 'nextSeeker', id: window.__game.state.players.find((p) => p.name === 'Cy').id })); await shot(ana, '02-lobby');
  await ana.getByRole('button', { name: 'Start the game' }).click(); await until(async () => (await phase(cy)) === 'hiding', 20000, 'hiding');
  need(await G(cy, () => window.__game.me.role === 'seeker'), 'chosen player is the searcher'); await shot(cy, '03-searcher-waits');

  // Place, sample and paint through real pointer events.
  const settle = (p, l) => until(() => G(p, (n) => { const r = window.__game.world.rig; return r.level === n && !r.flying; }, l), 60000, `arrive at level ${l}`);
  const hide = async (p, level, name) => {
    await G(p, (l) => { const g = window.__game; g.release(); g.world.rig.jump(l + 0.05); }, level); await settle(p, level);
    await until(() => G(p, (l) => window.__game.mine?.body.level === l, level), 20000, `${name}'s body rides along`); need(true, `${name}'s body is there before any tap, on level ${level}`); await shot(p, `04-${name}-carried`);
    const v = p.viewportSize(), cx = v.width * 0.56, cy2 = v.height * 0.37; await p.mouse.click(cx, cy2);
    await until(() => G(p, () => !window.__game.carried), 20000, `${name} placed a body`);
    await p.locator('button', { hasText: 'Paint' }).last().click(); await until(() => G(p, () => { const r = window.__game.world.rig; return r.lock && Math.abs(r.z - r.tz) < 0.02; }), 30000, 'paint camera'); await p.waitForTimeout(800); await shot(p, `04-${name}-blank`);
    await p.getByRole('button', { name: /pick from scene/i }).click(); await p.waitForTimeout(500);
    const at = await G(p, () => { const g = window.__game, r = g.world.canvas.getBoundingClientRect(); for (const [x, y] of [[0.2, 0.4], [0.8, 0.4], [0.25, 0.25], [0.75, 0.2], [0.15, 0.55]]) if (!g.hitBody(r.width * x, r.height * y)) return [r.width * x, r.height * y]; return [10, 200]; });
    await p.mouse.click(...at); await until(() => G(p, () => !window.__game.tools.eyedropper), 10000, 'dropper used');
    await G(p, () => window.__game.setTools({ brush: { ...window.__game.tools.brush, kind: 'fill' } }));
    const b = await G(p, () => { const g = window.__game, r = g.world.canvas.getBoundingClientRect(); for (let y = 0.2; y < 0.75; y += 0.02) for (let x = 0.3; x < 0.7; x += 0.03) if (g.hitBody(r.width * x, r.height * y)) return [r.width * x, r.height * y]; return null; });
    need(b, `${name}'s body is in view while painting`); await p.mouse.move(...b); await p.mouse.down(); await p.mouse.up(); await p.waitForTimeout(600);
    need((await G(p, () => window.__game.mine.c.strokeCount)) > 0, `${name} painted`); await shot(p, `05-${name}-painted`);
  };
  await Promise.all([hide(ana, 2, 'ana'), hide(ben, 5, 'ben')]);
  need((await G(cy, () => window.__game.actors.size)) === 0, 'searcher knows nothing while hiding');
  need(await until(() => G(ana, () => window.__game.actors.size === 2), 10000, 'hiders see each other'), 'hiders see each other');
  for (const p of [ana, ben]) await p.getByRole('button', { name: "I'm hidden" }).click();
  await until(async () => (await phase(cy)) === 'seeking', 20000, 'early start when all ready'); need(true, 'search starts early once everyone is hidden');
  await cy.waitForTimeout(1000); need((await G(cy, () => window.__game.actors.size)) === 0, 'searcher at the canopy still receives no far-away hiders');
  await G(cy, () => window.__game.world.rig.jump(2.05)); await until(() => G(cy, () => window.__game.actors.size === 1), 15000, 'searcher sees level 2 hider'); await cy.waitForTimeout(1500); await shot(cy, '06-searching');
  await cy.getByRole('button', { name: /scan/i }).click(); await cy.waitForTimeout(1000); await shot(cy, '07-scan');
  const aim = (p) => G(p, () => { const g = window.__game, r = g.world.canvas.getBoundingClientRect(), cs = [...g.actors.values()].map((a) => a.c); let hit = null, miss = null; for (let y = 0.15; y < 0.7; y += 0.008) for (let x = 0.2; x < 0.75; x += 0.008) { const X = r.width * x, Y = r.height * y; if (g.hitBody(X, Y, false, cs)) hit ??= [X, Y + 3]; else miss = [X, Y]; } return { hit, miss }; });
  const a1 = await aim(cy); need(a1.hit, 'hider is on the searcher\'s screen');
  const end0 = await G(cy, () => window.__game.state.phaseEndsAt); await cy.mouse.click(...a1.miss); await until(async () => (await G(cy, () => window.__game.state.phaseEndsAt)) < end0, 10000, 'penalty'); need(true, 'a wrong tap costs time');
  await cy.waitForTimeout(900); await cy.mouse.click(...(await aim(cy)).hit); await until(() => G(cy, () => window.__game.state.players.some((p) => p.foundAt)), 10000, 'tag'); await cy.waitForTimeout(400); need(true, 'tagging works'); await shot(cy, '08-found'); await shot(ana, '09-caught');
  await G(cy, () => window.__game.world.rig.jump(5.05)); await until(() => G(cy, () => [...window.__game.actors.values()].some((a) => a.body.level === 5)), 15000, 'level 5 hider'); await cy.waitForTimeout(1500);
  const a2 = await G(cy, () => { const g = window.__game, r = g.world.canvas.getBoundingClientRect(), cs = [...g.actors.values()].filter((a) => a.body.level === 5).map((a) => a.c); for (let y = 0.15; y < 0.75; y += 0.008) for (let x = 0.2; x < 0.8; x += 0.008) if (g.hitBody(r.width * x, r.height * y, false, cs)) return [r.width * x, r.height * y + 2]; });
  await cy.mouse.click(...a2); await until(async () => (await phase(ana)) === 'reveal', 10000, 'round ends when all are found'); need(true, 'round ends when everyone is found'); await ben.waitForTimeout(3500); await shot(ben, '10-reveal');
  await until(async () => (await phase(ana)) === 'hiding', 40000, 'next round'); need(await G(ana, () => window.__game.state.round === 2 && window.__game.state.seekerId !== window.__game.state.players.find((p) => p.name === 'Cy').id), 'round 2 starts with a new searcher');
  await ben.reload(); await until(async () => (await phase(ben)) === 'hiding' && (await G(ana, () => window.__game.state.players.length)) === 3, 240000, 'rejoin after reload'); need(true, 'a reloaded tab gets its seat back');
} catch (e) { code = 1; say(String(e.stack ?? e).slice(0, 1200)); console.log(log.slice(-1500)); }
await Promise.all(browsers.map((b) => b.close().catch(() => {}))); try { process.kill(-srv.pid); } catch { /* gone */ }
say(code ? 'FAILED' : 'PASSED'); process.exit(code);
