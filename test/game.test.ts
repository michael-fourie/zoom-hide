import { beforeEach, describe, expect, it } from 'vitest';
import {
  cleanBody, cleanSettings, cleanText, cleanView, CODE_ALPHABET, EMPTY_ROOM_MS, Game, GRACE_MS, inArea, LOBBY_GRACE_MS,
  makeCode, newGame, normaliseCode, parseC2S, pickHue, READY_BLIP_MS, SEEKER_GONE_MS, sortLobbies, TokenBucket,
} from '../src/worker/game';
import type { PaintStore, PlayerRec } from '../src/worker/game';
import { mkBody, mkView } from './helpers';
import { CLOSE, MAX_STROKES, REVEAL_SECONDS } from '../src/shared/protocol';
import type { C2S, LobbySummary, S2C, Settings } from '../src/shared/protocol';

class MemPaint implements PaintStore {
  m = new Map<string, string[]>();
  get(id: string) { return this.m.get(id) ?? []; }
  push(id: string, s: string) { this.m.set(id, [...this.get(id), s]); }
  pop(id: string) { this.m.set(id, this.get(id).slice(0, -1)); }
  clear(id: string) { this.m.delete(id); }
  clearAll() { this.m.clear(); }
}

class Table {
  now = 1_000_000;
  sent: { to: string; m: S2C }[] = [];
  closed: { id: string; code: number }[] = [];
  paint = new MemPaint();
  game: Game;
  private n = 0;
  constructor(settings: Partial<Settings> = {}) {
    this.game = new Game(newGame({ code: 'BCDF', title: 't', settings, now: this.now }), {
      send: (to, m) => { this.sent.push({ to, m: structuredClone(m) }); },
      close: (id, code) => { this.closed.push({ id, code }); },
      paint: this.paint, rng: () => 0.42, uid: () => `uid${String(++this.n).padStart(6, '0')}`,
    });
  }
  join(name: string, token: string | null = null): PlayerRec {
    const p = this.game.admit(name, token, this.now);
    if (p === 'full') throw new Error('full');
    this.game.welcome(p.id, this.now);
    return p;
  }
  do(p: PlayerRec, m: C2S) { this.game.handle(p.id, m, this.now); }
  /** Step from deadline to deadline like the alarm does. */
  wait(ms: number) {
    const end = this.now + ms;
    for (;;) {
      const d = this.game.nextDeadline();
      if (d === null || d > end || this.game.expired(d)) break;
      this.now = Math.max(this.now, d);
      this.game.tick(this.now);
    }
    this.now = end;
  }
  to<T extends S2C['t']>(p: PlayerRec, t: T) { return this.sent.filter(s => s.to === p.id && s.m.t === t).map(s => s.m as Extract<S2C, { t: T }>); }
  clear() { this.sent = []; }
  get phase() { return this.game.d.phase; }
}

/** a searches; b on level 2, c on level 7, both painted. */
function started(settings: Partial<Settings> = {}) {
  const t = new Table(settings);
  const a = t.join('a'), b = t.join('b'), c = t.join('c');
  t.do(a, { t: 'nextSeeker', id: a.id });
  t.do(a, { t: 'start' });
  t.do(b, { t: 'body', body: mkBody(2) });
  t.do(c, { t: 'body', body: mkBody(7) });
  t.do(b, { t: 'stroke', s: 'QUJD' });
  return { t, a, b, c };
}
function seeking(settings: Partial<Settings> = {}) {
  const s = started(settings);
  s.t.do(s.b, { t: 'ready', ready: true });
  s.t.do(s.c, { t: 'ready', ready: true });
  expect(s.t.phase).toBe('seeking');
  return s;
}

describe('validation', () => {
  it('never throws on garbage', () => {
    for (const raw of ['', 'null', '[]', '1', '{', '{"t":"body"}', '{"t":"body","body":{"level":1,"pos":[1,2]}}', '{"t":"view","view":{"z":null}}',
      '{"t":"stroke","s":""}', '{"t":"stroke","s":"<x>"}', '{"t":"tag","id":null,"level":99}', '{"t":"tag","id":{},"level":1}', '{"t":"__proto__"}',
      '{"t":"settings","patch":[]}', '{"t":"ping","c":"1"}', '{"t":"kick","id":5}', '{"t":"scan","level":1.5}'])
      expect(parseC2S(raw), raw).toBeNull();
    expect(parseC2S(JSON.stringify({ t: 'stroke', s: 'A'.repeat(6001) }))).toBeNull();
    expect(parseC2S('{"t":"stroke","s":"QUI="}')).toEqual({ t: 'stroke', s: 'QUI=' });
    expect(parseC2S('{"t":"start","junk":1}')).toEqual({ t: 'start' });
  });
  it('clamps bodies onto the plate and normalises rotation', () => {
    const b = cleanBody({ level: 3, pos: [30, 99, 40], quat: [0, 0, 0, 5], scale: 9, pose: 2.4, gloss: -1, glow: 2, evil: 1 })!;
    expect(b).toEqual({ level: 3, pos: [6, 20, 8], quat: [0, 0, 0, 1], scale: 1.5, pose: 2, gloss: 0, glow: 1 });
    expect(cleanBody({ ...mkBody(1), quat: [0, 0, 0, 0] })!.quat).toEqual([0, 0, 0, 1]);
    expect(cleanBody({ ...mkBody(1), pos: [Infinity, 0, 0] })).toBeNull();
    expect(cleanBody(mkBody(11))).toBeNull();
  });
  it('cleans views, settings and text', () => {
    expect(cleanView({ ...mkView(99), x: -1e9 })).toMatchObject({ z: 11, x: -100 });
    expect(cleanSettings({ hideSeconds: 1, seekSeconds: 1e9, rounds: 'x', maxPlayers: 3.4, isPublic: 1, foundJoinSearch: true, x: 1 }))
      .toEqual({ hideSeconds: 30, seekSeconds: 600, maxPlayers: 3, foundJoinSearch: true });
    expect(cleanText('  a\u0000\n b\u202e  ', 16)).toBe('a b');
    expect(cleanText('x'.repeat(50), 16)).toHaveLength(16);
    expect(cleanText('🌲'.repeat(20), 5)).toBe('🌲🌲');
    expect(cleanText('\ud800', 5)).toBe('');
    expect(cleanText(5, 5)).toBe('');
  });
  it('makes and normalises codes', () => {
    expect(makeCode(() => 0.999)).toBe('ZZZZ');
    expect(normaliseCode('bcdf')).toBe('BCDF');
    for (const bad of ['BCD', 'BCDFG', 'BCDO', 'BC1F']) expect(normaliseCode(bad)).toBeNull();
    expect(CODE_ALPHABET).not.toMatch(/[AEIOUL]/);
  });
  it('spreads hues', () => {
    const hues: number[] = [];
    for (let i = 0; i < 12; i++) hues.push(pickHue(hues));
    expect(new Set(hues).size).toBe(12);
    expect(hues.slice(0, 2)).toEqual([0, 180]);
  });
  it('limits rate with a burst', () => {
    const b = new TokenBucket(0);
    let ok = 0;
    for (let i = 0; i < 500; i++) if (b.take(0)) ok++;
    expect(ok).toBe(200);
    for (let i = 0; i < 500; i++) if (b.take(1000)) ok++;
    expect(ok).toBe(260);
  });
  it('sorts joinable lobbies first', () => {
    const l = (code: string, players: number, phase: LobbySummary['phase']): LobbySummary =>
      ({ code, players, phase, maxPlayers: 4, title: '', host: '', round: 0, rounds: 3, updatedAt: 0 });
    expect(sortLobbies([l('A', 4, 'lobby'), l('B', 2, 'seeking'), l('C', 1, 'lobby'), l('D', 3, 'lobby')]).map(x => x.code)).toEqual(['D', 'C', 'B', 'A']);
  });
  it('area is one level around floor and round', () => {
    expect([0, 1, 2, 3, 4, 5, 6, 7].filter(l => inArea(3.6, l))).toEqual([2, 3, 4, 5]);
    expect([0, 1, 2, 3, 4, 5].filter(l => inArea(3.2, l))).toEqual([2, 3, 4]);
  });
});

describe('lobby', () => {
  let t: Table;
  beforeEach(() => { t = new Table({ maxPlayers: 2 }); });

  it('first in is host; full; tokens reclaim a seat; tokens stay private', () => {
    const a = t.join('Ann'), b = t.join('Bob');
    expect(t.game.d.hostId).toBe(a.id);
    expect(t.game.admit('C', null, t.now)).toBe('full');
    t.game.disconnect(b.id, t.now);
    t.wait(5000);
    expect(t.join('Bob', b.token)).toBe(b);
    expect(b.conn).toBe(2);
    t.clear();
    t.do(a, { t: 'rename', name: 'Anna' });
    expect(JSON.stringify(t.sent)).not.toContain(a.token);
    expect(t.to(b, 'state')[0].state.players[0].name).toBe('Anna');
  });
  it('drops absentees after the lobby grace and migrates the host', () => {
    const a = t.join('a'), b = t.join('b');
    t.game.disconnect(a.id, t.now);
    t.wait(LOBBY_GRACE_MS - 1);
    expect(t.game.d.hostId).toBe(a.id);
    t.wait(1);
    expect(t.game.d.hostId).toBe(b.id);
    expect(t.game.d.players).toHaveLength(1);
  });
  it('expires when empty for a minute, also if nobody ever came', () => {
    expect(t.game.expired(t.now + EMPTY_ROOM_MS)).toBe(true);
    const a = t.join('a');
    expect(t.game.expired(t.now + 1e9)).toBe(false);
    t.game.disconnect(a.id, t.now, true);
    expect(t.game.d.players).toHaveLength(0);
    expect(t.game.nextDeadline()).toBe(t.now + EMPTY_ROOM_MS);
    t.wait(EMPTY_ROOM_MS - 1);
    const b = t.join('b');
    expect(t.game.d.hostId).toBe(b.id);
    expect(t.game.expired(t.now + 10)).toBe(false);
  });
  it('guards host actions', () => {
    const a = t.join('a'), b = t.join('b');
    for (const m of [{ t: 'start' }, { t: 'endGame' }, { t: 'kick', id: a.id }, { t: 'settings', patch: { rounds: 1 } }, { t: 'nextSeeker', id: null }] as C2S[]) {
      t.clear(); t.do(b, m);
      expect(t.to(b, 'error')[0].code).toBe('not-host');
    }
    t.do(a, { t: 'kick', id: b.id });
    expect(t.closed).toEqual([{ id: b.id, code: CLOSE.KICKED }]);
    t.clear(); t.do(a, { t: 'start' });
    expect(t.to(a, 'error')[0].code).toBe('need-players');
    t.do(a, { t: 'settings', patch: { rounds: 1 } });
    expect(t.game.d.settings.rounds).toBe(1);
  });
});

describe('hiding', () => {
  it('tells everyone but the searcher', () => {
    const { t, a, b, c } = started();
    const late = t.join('late');
    expect(late.role).toBe('spectator');
    expect(t.to(late, 'welcome')[0].hiders.find(h => h.id === b.id)).toEqual({ id: b.id, body: mkBody(2), strokes: ['QUJD'] });
    t.do(b, { t: 'undo' });
    t.do(b, { t: 'stroke', s: 'QQ==' });
    t.do(b, { t: 'clearPaint' });
    expect(t.to(c, 'body')).toHaveLength(1);
    expect(t.to(c, 'stroke')).toHaveLength(2);
    expect(t.to(late, 'undo')).toHaveLength(1);
    expect(t.to(b, 'stroke')).toHaveLength(0);
    expect(t.to(a, 'hiders').flatMap(m => m.hiders)).toEqual([]);
    for (const k of ['body', 'stroke', 'undo', 'clearPaint'] as const) expect(t.to(a, k)).toHaveLength(0);
    t.game.disconnect(a.id, t.now); t.clear(); t.join('a', a.token);
    expect(t.to(a, 'welcome')[0].hiders).toEqual([]);
    expect(JSON.stringify(t.to(a, 'welcome')[0].state)).not.toContain('level');
  });
  it('refuses searchers, spectators and wrong phases', () => {
    const { t, a, b } = started();
    t.do(a, { t: 'body', body: mkBody(1) });
    expect(t.to(a, 'error')[0].code).toBe('not-hider');
    t.do(b, { t: 'tag', id: null, level: 1 });
    expect(t.to(b, 'error')[0].code).toBe('wrong-phase');
  });
  it('caps paint', () => {
    const { t, b, c } = started();
    for (let i = 0; i < MAX_STROKES + 5; i++) t.do(c, { t: 'stroke', s: 'QQ' });
    expect(t.paint.get(c.id)).toHaveLength(MAX_STROKES);
    for (let i = 0; i < 120; i++) t.do(b, { t: 'stroke', s: 'A'.repeat(6000) });
    expect(t.paint.get(b.id).join('').length).toBeLessThanOrEqual(600_000);
    expect(t.to(b, 'error')[0].code).toBe('paint-full');
  });
  it('ends on time and places whoever never chose', () => {
    const t = new Table();
    const a = t.join('a'), b = t.join('b'), c = t.join('c');
    t.do(a, { t: 'nextSeeker', id: a.id });
    t.do(a, { t: 'start' });
    t.do(b, { t: 'body', body: mkBody(2) });
    t.wait(119_999);
    expect(t.phase).toBe('hiding');
    t.wait(1);
    expect(t.phase).toBe('seeking');
    expect(c.body).toMatchObject({ level: 4 });
    expect(t.to(b, 'body')).toEqual([{ t: 'body', id: c.id, body: c.body }]);
    expect(t.to(a, 'body')).toHaveLength(0);
  });
  it('a dropped hider holds up "all ready" only briefly', () => {
    const { t, b, c } = started();
    t.do(b, { t: 'ready', ready: true });
    t.game.disconnect(c.id, t.now);
    t.wait(READY_BLIP_MS - 1);
    expect(t.phase).toBe('hiding');
    t.wait(1);
    expect(t.phase).toBe('seeking');
  });
});

describe('seeking', () => {
  it('reveals only the neighbourhood and forgets it again', () => {
    const { t, a, b, c } = seeking();
    expect(t.to(a, 'hiders').at(-1)).toEqual({ t: 'hiders', hiders: [], replaceAll: true });
    t.clear();
    t.do(a, { t: 'view', view: mkView(1.2) });
    expect(t.to(a, 'hiders')).toEqual([{ t: 'hiders', replaceAll: false, hiders: [{ id: b.id, body: mkBody(2), strokes: ['QUJD'] }] }]);
    expect(t.to(b, 'view')).toHaveLength(1);
    expect(t.to(a, 'view')).toHaveLength(0);
    t.do(a, { t: 'view', view: mkView(1.3) });
    expect(t.to(a, 'hiders')).toHaveLength(1);
    t.do(a, { t: 'view', view: mkView(5.6) });
    expect(t.to(a, 'forget')).toEqual([{ t: 'forget', ids: [b.id] }]);
    expect(t.to(a, 'hiders').at(-1)!.hiders.map(h => h.id)).toEqual([c.id]);
    t.game.disconnect(a.id, t.now); t.clear(); t.join('a', a.token);
    expect(t.to(a, 'welcome')[0].hiders.map(h => h.id)).toEqual([c.id]);
    const late = t.join('late');
    expect(t.to(late, 'welcome')[0].hiders).toHaveLength(2);
  });
  it('tags, scores and finishes when all are found', () => {
    const { t, a, b, c } = seeking();
    t.now += 60_000; // a quarter of 240 s
    t.do(a, { t: 'view', view: mkView(2) });
    t.do(a, { t: 'tag', id: b.id, level: 2 });
    expect(t.to(c, 'tagged')).toEqual([{ t: 'tagged', by: a.id, id: b.id, foundAt: t.now, points: 138 }]);
    expect([a.score, b.score, b.role]).toEqual([138, 25, 'spectator']);
    t.do(a, { t: 'tag', id: null, level: 2 });
    expect(t.to(a, 'error').at(-1)!.code).toBe('cooldown');
    t.now += 60_000;
    t.do(a, { t: 'view', view: mkView(7) });
    t.do(a, { t: 'tag', id: c.id, level: 7 });
    expect(t.phase).toBe('reveal');
    expect(t.to(b, 'roundEnd')).toEqual([{ t: 'roundEnd', winner: 'seeker', reason: 'allFound', gains: { [a.id]: 263, [b.id]: 25, [c.id]: 50 } }]);
    expect(a.score).toBe(263);
  });
  it('misses cost time, never below 3 s', () => {
    const { t, a, b, c } = seeking({ seekSeconds: 60, missPenalty: 20 });
    const end = t.game.d.phaseEndsAt!;
    // out of area, wrong level, unknown, scenery
    const tries: C2S[] = [{ t: 'tag', id: c.id, level: 7 }, { t: 'tag', id: b.id, level: 1 }, { t: 'tag', id: 'nope', level: 0 }, { t: 'tag', id: null, level: 0 }];
    for (const m of tries) { t.do(a, m); t.now += 700; }
    const misses = t.to(b, 'miss');
    expect(misses.map(m => m.phaseEndsAt)).toEqual([end - 20_000, end - 40_000, t.now - 1400 + 3000, t.now - 1400 + 3000]);
    expect(misses[3].penalty).toBe(0);
    t.wait(3000);
    expect(t.to(c, 'roundEnd')[0]).toMatchObject({ winner: 'hiders', reason: 'time', gains: { [a.id]: 0, [b.id]: 150, [c.id]: 150 } });
    expect(t.to(a, 'hiders').at(-1)!.hiders.map(h => h.id)).toEqual([b.id, c.id].filter(id => !t.to(a, 'hiders').slice(0, -1).some(m => m.hiders.some(h => h.id === id))));
  });
  it('scans with a cooldown', () => {
    const { t, a, b } = seeking();
    t.do(a, { t: 'scan', level: 7 });
    t.do(a, { t: 'scan', level: 2 });
    expect(t.to(a, 'scan')).toEqual([{ t: 'scan', level: 7, count: 1, nextAt: t.now + 20_000 }]);
    expect(t.to(b, 'scan')).toHaveLength(0);
    t.now += 20_000;
    t.do(a, { t: 'scan', level: 3 });
    expect(t.to(a, 'scan')[1].count).toBe(0);
  });
  it('found hiders can join the search, knowing only their area', () => {
    const { t, a, b, c } = seeking({ foundJoinSearch: true });
    t.do(a, { t: 'view', view: mkView(2) });
    t.do(a, { t: 'tag', id: b.id, level: 2 });
    expect(b.role).toBe('seeker');
    expect(t.to(b, 'hiders').at(-1)).toMatchObject({ replaceAll: true });
    expect(t.to(b, 'hiders').at(-1)!.hiders.map(h => h.id)).not.toContain(c.id);
    t.game.disconnect(a.id, t.now, true);
    expect(t.phase).toBe('seeking');
    t.do(b, { t: 'view', view: mkView(7) });
    t.do(b, { t: 'tag', id: c.id, level: 7 });
    expect(t.phase).toBe('reveal');
  });
  it('ends if the only searcher stays away', () => {
    const { t, a, b } = seeking();
    t.game.disconnect(a.id, t.now);
    t.wait(SEEKER_GONE_MS - 1);
    expect(t.phase).toBe('seeking');
    t.wait(1);
    expect(t.to(b, 'roundEnd')[0]).toMatchObject({ winner: 'hiders', reason: 'left' });
  });
  it('ends if all hiders go', () => {
    const { t, a, b, c } = seeking();
    t.game.disconnect(b.id, t.now);
    t.game.disconnect(c.id, t.now);
    t.wait(GRACE_MS);
    expect(t.to(a, 'roundEnd')[0]).toMatchObject({ winner: 'seeker', reason: 'left' });
  });
});

describe('match flow', () => {
  it('rotates searchers, reaches gameover, restarts with zero scores, and returns to the lobby', () => {
    const t = new Table({ rounds: 3 });
    const ps = [t.join('a'), t.join('b'), t.join('c')];
    const seekers: string[] = [];
    t.do(ps[0], { t: 'start' });
    for (let i = 0; i < 3; i++) {
      expect(t.game.d.round).toBe(i + 1);
      seekers.push(t.game.d.seekerId!);
      t.wait(360_000);
      expect(t.phase).toBe('reveal');
      t.wait(REVEAL_SECONDS * 1000);
    }
    expect(new Set(seekers).size).toBe(3);
    expect(t.phase).toBe('gameover');
    t.wait(3_600_000);
    expect(t.phase).toBe('gameover');
    expect(ps.map(p => p.score)).toEqual([300, 300, 300]);
    t.do(ps[0], { t: 'start' });
    expect([t.phase, t.game.d.round, t.game.d.seekerId]).toEqual(['hiding', 1, seekers[0]]);
    expect(ps.map(p => p.score)).toEqual([0, 0, 0]);
    t.do(ps[0], { t: 'endGame' });
    expect([t.phase, t.game.d.phaseEndsAt, t.game.d.seekerId]).toEqual(['lobby', null, null]);
  });
  it('honours nextSeeker once and stops when only one player remains', () => {
    const { t, a, b, c } = started();
    t.do(a, { t: 'nextSeeker', id: a.id });
    t.wait(360_000 + 14_000);
    expect([t.game.d.seekerId, t.game.d.nextSeekerId]).toEqual([a.id, null]);
    t.game.disconnect(b.id, t.now, true);
    t.game.disconnect(c.id, t.now, true);
    expect(t.phase).toBe('reveal');
    t.wait(14_000);
    expect(t.phase).toBe('gameover');
  });
  it('survives serialisation at any point', () => {
    const { t, a, b } = seeking();
    const copy = new Table();
    copy.game = new Game(structuredClone(t.game.d), { send: (to, m) => { copy.sent.push({ to, m }); }, close() {}, paint: t.paint, rng: () => 0, uid: () => 'x' });
    copy.now = t.now;
    copy.do(a, { t: 'view', view: mkView(2) });
    copy.do(a, { t: 'tag', id: b.id, level: 2 });
    expect(copy.to(a, 'tagged')).toHaveLength(1);
  });
  it('splits huge paint jobs over several frames', () => {
    const { t, b, c } = started();
    for (const p of [b, c]) for (let i = 0; i < 90; i++) t.paint.push(p.id, 'A'.repeat(6000));
    const late = t.join('late');
    expect(t.to(late, 'welcome')[0].hiders).toHaveLength(1);
    expect(t.to(late, 'hiders').map(m => [m.replaceAll, m.hiders.length])).toEqual([[false, 1]]);
  });
});
