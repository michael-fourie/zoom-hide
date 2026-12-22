/**
 * End-to-end check of the Worker: starts `wrangler dev --local` on a free port with throwaway storage and
 * plays complete rounds over real WebSockets. Usage: node scripts/smoke-server.mjs   (about 2 minutes)
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const assets = join(root, 'dist/client');
if (!existsSync(join(assets, 'index.html'))) {
  mkdirSync(assets, { recursive: true });
  writeFileSync(join(assets, 'index.html'), '<!doctype html><title>placeholder</title>');
}
const freePort = () => new Promise((ok, no) => {
  const s = createServer().once('error', no).listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => ok(port)); });
});
const sleep = ms => new Promise(r => setTimeout(r, ms));
const store = mkdtempSync(join(tmpdir(), 'zoom-hide-smoke-'));
const port = await freePort();
const base = `http://127.0.0.1:${port}`;
let child = null, log = '';

async function startServer() {
  child = spawn(process.execPath, [join(root, 'node_modules/wrangler/bin/wrangler.js'), 'dev', '--local', '--ip', '127.0.0.1', '--port', String(port),
    '--inspector-port', String(await freePort()), '--persist-to', store, '--show-interactive-dev-session=false'],
  { cwd: root, detached: true, env: { ...process.env, WRANGLER_SEND_METRICS: 'false', CI: '1' }, stdio: ['ignore', 'pipe', 'pipe'] });
  const mine = child;
  for (const s of [child.stdout, child.stderr]) s.on('data', d => { log += d; });
  for (let i = 0; i < 240; i++) {
    if (mine.exitCode !== null) throw new Error('wrangler exited');
    try { if ((await fetch(`${base}/api/lobbies`)).ok) return; } catch { /* not up yet */ }
    await sleep(250);
  }
  throw new Error('wrangler did not start');
}
async function stopServer() {
  if (!child || child.exitCode !== null) return;
  const gone = new Promise(r => child.once('exit', r));
  try { process.kill(-child.pid, 'SIGTERM'); } catch { /* already gone */ }
  await Promise.race([gone, sleep(5000)]);
  try { process.kill(-child.pid, 'SIGKILL'); } catch { /* already gone */ }
}

class Client {
  msgs = [];
  closed = null;
  constructor(code, name, token) {
    this.ws = new WebSocket(`${base.replace('http', 'ws')}/api/lobbies/${code}/ws?${new URLSearchParams({ name, ...(token && { token }) })}`);
    this.ws.onmessage = e => {
      const m = JSON.parse(e.data);
      this.msgs.push(m);
      if (m.state) this.state = m.state;
      if (m.t === 'welcome') { this.id = m.you; this.token = m.token; }
    };
    this.ws.onclose = e => { this.closed = e.code; };
    this.ws.onerror = () => {};
  }
  async until(what, test, ms = 8000) {
    for (const end = Date.now() + ms; Date.now() < end; await sleep(15)) { const v = test(); if (v) return v; }
    throw new Error(`timed out waiting for ${what}; last: ${JSON.stringify(this.msgs.slice(-3)).slice(0, 600)}`);
  }
  next(t, pred = () => true, ms) { return this.until(t, () => this.msgs.find(m => m.t === t && pred(m)), ms); }
  phase(p, ms) { return this.until(`phase ${p}`, () => this.state?.phase === p, ms); }
  closes(ms) { return this.until('close', () => this.closed, ms); }
  send(m) { this.ws.send(typeof m === 'string' ? m : JSON.stringify(m)); }
  /** Round trip: everything sent before has been handled and all replies have arrived. */
  async sync() { const c = Math.random(); this.send({ t: 'ping', c }); await this.next('pong', m => m.c === c); }
  clear() { this.msgs = []; }
  of(t) { return this.msgs.filter(m => m.t === t); }
}
const join4 = async (code, names) => {
  const out = [];
  for (const n of names) { const c = new Client(code, n); await c.next('welcome'); out.push(c); }
  return out;
};
const create = async (body, headers = {}) => {
  const r = await fetch(`${base}/api/lobbies`, { method: 'POST', body: JSON.stringify(body), headers });
  return { status: r.status, ...(await r.json()) };
};
const status = async (path, init) => (await fetch(base + path, init)).status;
const lobbies = async () => (await (await fetch(`${base}/api/lobbies`)).json()).lobbies;
const listed = async (code, want) => {
  for (let i = 0; i < 40; i++, await sleep(50)) { const l = (await lobbies()).find(x => x.code === code); if (!!l === want) return l; }
  throw new Error(`${code} ${want ? 'missing from' : 'still in'} the lobby list`);
};
const upgradeStatus = (path, origin) => new Promise((ok, no) => {
  const r = request(`${base}${path}`, { headers: { Connection: 'Upgrade', Upgrade: 'websocket', 'Sec-WebSocket-Version': '13', 'Sec-WebSocket-Key': 'AAAAAAAAAAAAAAAAAAAAAA==', Origin: origin } });
  r.on('response', res => { res.resume(); ok(res.statusCode); }).on('upgrade', (res, s) => { s.destroy(); ok(res.statusCode); }).on('error', no).end();
});
const body = (level, x = 1) => ({ level, pos: [x, 0, 2], quat: [0, 0, 0, 1], scale: 1, pose: 0, gloss: 0.5, glow: 0 });
const view = z => ({ z, x: 0, y: 0, zed: 0, yaw: 0, pitch: 45 });
const step = s => console.log(`ok  ${s}`);

async function run() {
  await startServer();
  step('server up');

  // HTTP
  assert.equal(await status('/api/nope'), 404);
  assert.equal(await status('/api/lobbies/BCDF'), 404);
  assert.equal(await status('/api/lobbies', { method: 'DELETE' }), 405);
  assert.equal(await status('/api/lobbies/BCDF/ws'), 426);
  assert.equal(await status('/api/lobbies', { method: 'POST', body: '{' }), 400);
  assert.equal((await create({ name: ' ' })).status, 400);
  assert.equal((await create({ name: 'x'.repeat(5000) })).status, 413);
  assert.equal((await create({ name: 'Eve' }, { Origin: 'https://evil.example' })).status, 403);
  assert.equal(await upgradeStatus('/api/lobbies/BCDF/ws', 'https://evil.example'), 403);
  assert.equal(await status('/some/page'), 200);
  assert.equal(await new Client('BCDF', 'x').closes(), 4004);
  assert.equal(await new Client('oops', 'x').closes(), 4004);
  step('routes, status codes, origin check, unknown lobby');

  // Lobby
  const settings = { hideSeconds: 30, seekSeconds: 60, rounds: 2, maxPlayers: 4, missPenalty: 20 };
  const { code, status: created } = await create({ name: 'Ann', title: 'Smoke wood', settings }, { Origin: 'http://localhost:5173' });
  assert.equal(created, 201);
  let [ann, bob, cy, dee] = await join4(code, ['Ann', 'Bob', 'Cy', 'Dee']);
  assert.equal(await new Client(code, 'Full').closes(), 4002);
  await sleep(100);
  const l = await listed(code, true);
  assert.deepEqual([l.title, l.host, l.players, l.maxPlayers, l.phase], ['Smoke wood', 'Ann', 4, 4, 'lobby']);
  const priv = await create({ name: 'P', settings: { isPublic: false } });
  await join4(priv.code, ['Pat']);
  await listed(priv.code, false);
  assert.equal(await status(`/api/lobbies/${priv.code}`), 200);
  for (const g of ['', 'x', '{"t":"body","body":1}', '[]', '{"t":"zzz"}', '9'.repeat(20000)]) bob.send(g);
  bob.ws.send(new Uint8Array([1, 2, 3]));
  bob.send({ t: 'start' });
  await bob.next('error', m => m.code === 'not-host');
  assert.equal(bob.of('error').filter(m => m.code === 'bad-message').length, 7);
  step('lobby: create, join, full, listing, private, garbage');

  // Round 1: Ann searches, all are found
  ann.send({ t: 'nextSeeker', id: ann.id });
  ann.send({ t: 'start' });
  await Promise.all([ann, bob, cy, dee].map(c => c.phase('hiding')));
  assert.equal(ann.state.seekerId, ann.id);
  bob.send({ t: 'body', body: body(2) }); cy.send({ t: 'body', body: body(2, 3) }); dee.send({ t: 'body', body: body(8) });
  bob.send({ t: 'stroke', s: 'QUJD' }); bob.send({ t: 'stroke', s: 'REVG' }); bob.send({ t: 'undo' });
  await bob.sync(); await cy.sync(); await dee.sync(); await ann.sync();
  assert.equal(cy.of('stroke').length, 2);
  assert.equal(cy.of('undo').length, 1);
  assert.equal(ann.msgs.filter(m => ['body', 'stroke', 'undo'].includes(m.t) || (m.t === 'hiders' && m.hiders.length)).length, 0);
  step('hiding: hiders share, searcher sees nothing');

  // Server restart mid-round: storage must carry the round, and tokens the seats
  await sleep(1200);
  await stopServer();
  await startServer();
  [ann, bob, cy, dee] = await Promise.all([ann, bob, cy, dee].map((c, i) => new Client(code, ['Ann', 'Bob', 'Cy', 'Dee'][i], c.token)));
  const back = await bob.next('welcome');
  assert.equal(back.state.phase, 'hiding');
  assert.deepEqual(back.hiders.find(h => h.id === bob.id), { id: bob.id, body: body(2), strokes: ['QUJD'] });
  assert.deepEqual((await ann.next('welcome')).hiders, []);
  await cy.next('welcome'); await dee.next('welcome');
  step('restart: state, paint and seats survive');

  for (const c of [bob, cy, dee]) c.send({ t: 'ready', ready: true });
  await ann.phase('seeking');
  await ann.sync();
  assert.deepEqual(ann.of('hiders').flatMap(m => m.hiders), []);
  ann.send({ t: 'view', view: view(2.2) });
  await ann.sync();
  assert.deepEqual(ann.of('hiders').at(-1).hiders.map(h => h.id).sort(), [bob.id, cy.id].sort());
  await dee.next('view');
  ann.send({ t: 'scan', level: 8 });
  assert.equal((await ann.next('scan')).count, 1);
  const twin = new Client(code, 'Bob', bob.token);
  await twin.next('welcome');
  assert.equal(await bob.closes(), 4005);
  assert.equal(twin.id, bob.id);
  bob = twin;
  ann.send({ t: 'tag', id: dee.id, level: 8 });
  assert.equal((await dee.next('miss')).penalty, 20);
  await sleep(750);
  ann.send({ t: 'tag', id: bob.id, level: 2 });
  assert.ok((await bob.next('tagged')).points > 100);
  await sleep(750);
  ann.send({ t: 'tag', id: cy.id, level: 2 });
  await cy.next('tagged', m => m.id === cy.id);
  ann.send({ t: 'view', view: view(7.6) });
  await ann.next('forget');
  await sleep(750);
  ann.send({ t: 'tag', id: dee.id, level: 8 });
  assert.equal((await dee.next('roundEnd')).reason, 'allFound');
  await ann.phase('reveal');
  step('seeking: area of interest, scan, replaced tab, miss, tags, all found');

  // Round 2: rotation, auto-placement, clock runs out
  for (const c of [ann, bob, cy, dee]) c.clear();
  await ann.phase('hiding', 17000);
  const all = [ann, bob, cy, dee];
  const seeker = all.find(c => c.id === ann.state.seekerId);
  assert.notEqual(seeker, ann);
  const hiders = all.filter(c => c !== seeker);
  hiders.slice(1).forEach(c => c.send({ t: 'body', body: body(9) }));
  hiders.forEach(c => c.send({ t: 'ready', ready: true }));
  await seeker.phase('seeking');
  await hiders[1].next('body', m => m.id === hiders[0].id);
  for (let i = 0; i < 3; i++) { seeker.send({ t: 'tag', id: null, level: 0 }); await sleep(750); }
  const end = await ann.next('roundEnd', () => true, 6000);
  assert.deepEqual([end.winner, end.reason, end.gains[hiders[0].id], end.gains[seeker.id]], ['hiders', 'time', 150, 0]);
  await seeker.sync();
  assert.equal(new Set(seeker.of('hiders').flatMap(m => m.hiders.map(h => h.id))).size, 3);
  step('round 2: rotation, auto-placement, clock penalties, time out, full reveal');

  await ann.phase('gameover', 17000);
  dee.send({ t: 'chat', text: ' gg\n ' });
  assert.equal((await ann.next('chat')).text, 'gg');
  ann.send({ t: 'kick', id: dee.id });
  assert.equal(await dee.closes(), 4001);
  ann.ws.close(4000);
  assert.equal(await ann.closes(2000), 4000, 'server answers the close handshake');
  await bob.until('host to migrate', () => bob.state.hostId === bob.id);
  bob.send({ t: 'start' });
  await cy.phase('hiding');
  assert.ok(cy.state.players.every(p => p.score === 0));
  bob.send({ t: 'endGame' });
  await cy.phase('lobby');
  step('gameover, chat, kick, leaving, host migration, restart, back to lobby');

  // Flood: excess is dropped, the socket lives
  cy.clear();
  for (let i = 0; i < 600; i++) cy.send({ t: 'ping', c: i });
  await cy.next('error', m => m.code === 'rate-limit');
  await sleep(1500);
  await cy.sync();
  assert.ok(cy.of('pong').length < 500);
  step('rate limit');

  // Listing survives quiet spells through the alarm; empty rooms vanish
  const before = (await listed(code, true)).updatedAt;
  const brief = await create({ name: 'P' });
  const [pat] = await join4(brief.code, ['Pat']);
  pat.ws.close();
  await sleep(64_000);
  assert.ok((await listed(code, true)).updatedAt > before, 'refreshed by alarm');
  assert.equal(await status(`/api/lobbies/${brief.code}`), 404);
  bob.ws.close(4000); cy.ws.close(4000);
  await listed(code, false);
  step('directory refresh, unlisted when empty, room destroyed after 60 s');
}

let failed = false;
const bye = async () => { await stopServer(); rmSync(store, { recursive: true, force: true }); };
process.on('SIGINT', () => bye().then(() => process.exit(130)));
process.on('SIGTERM', () => bye().then(() => process.exit(143)));
try { await run(); console.log('smoke test passed'); } catch (e) {
  failed = true;
  console.error(e, '\n--- wrangler output ---\n' + log.slice(-4000));
}
if (/handle failed|api failed|push failed|remove failed|Uncaught/.test(log)) { failed = true; console.error('server logged errors:\n' + log.slice(-4000)); }
await bye();
process.exit(failed ? 1 : 0);
