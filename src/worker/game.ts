/**
 * Pure game rules for one room. No Cloudflare imports, no timers, no clocks: the caller passes `now`,
 * calls `tick` whenever `nextDeadline` passes, and delivers whatever is handed to `Io`.
 *
 * Secrecy rule: every message carrying a body or paint goes through `snapshotsFor`, `toWatchers` or
 * `syncSeeker`. RoomState never contains levels or positions.
 */
import { LEVEL_COUNT, PLATE_RADIUS } from '../shared/levels';
import {
  CLOSE, DEFAULT_SETTINGS, MAX_PAINT_CHARS, MAX_STROKES, MAX_STROKE_CHARS, REVEAL_SECONDS, SCAN_COOLDOWN_MS, TAG_COOLDOWN_MS,
} from '../shared/protocol';
import type { Body, C2S, HiderSnapshot, LobbySummary, Phase, Role, RoomState, S2C, Settings, View } from '../shared/protocol';

export const GRACE_MS = 45_000;
export const LOBBY_GRACE_MS = 10_000;
export const SEEKER_GONE_MS = 20_000;
export const EMPTY_ROOM_MS = 60_000;
/** A hider who drops for less than this still holds up the "everyone is ready" shortcut. */
export const READY_BLIP_MS = 5_000;
export const MIN_CLOCK_MS = 3_000;
/** Split snapshots so one frame never carries much more paint than this. */
const FRAME_CHARS = 700_000;

export interface PlayerRec {
  id: string;
  token: string;
  /** Increments per socket, so events from a replaced socket are ignored. */
  conn: number;
  name: string;
  hue: number;
  connected: boolean;
  discAt: number | null;
  role: Role;
  score: number;
  ready: boolean;
  foundAt: number | null;
  /** Was a hider in the current round (stays true after being found). */
  hid: boolean;
  body: Body | null;
  view: View | null;
  /** Hider ids this searcher currently holds snapshots of. */
  known: string[];
  soughtCount: number;
  lastSought: number;
  lastTagAt: number;
  nextScanAt: number;
}

export interface GameData {
  code: string;
  title: string;
  hostId: string;
  phase: Phase;
  round: number;
  phaseEndsAt: number | null;
  seekerId: string | null;
  nextSeekerId: string | null;
  settings: Settings;
  players: PlayerRec[];
  /** Total rounds ever started here; orders `lastSought`. */
  serial: number;
  /** Hiders found this round, including any who left afterwards. */
  finds: number;
  gains: Record<string, number>;
  emptySince: number | null;
}

/** Strokes live outside GameData so that they can be stored one row each. */
export interface PaintStore {
  get(id: string): readonly string[];
  push(id: string, s: string): void;
  pop(id: string): void;
  clear(id: string): void;
  clearAll(): void;
}

export interface Io {
  send(id: string, msg: S2C): void;
  close(id: string, code: number, reason: string): void;
  paint: PaintStore;
  rng(): number;
  uid(): string;
}

// ---------------------------------------------------------------- validation

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
const round = (v: number, k: number): number => Math.round(v * k) / k + 0; // + 0 turns -0 into 0
const isId = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length <= 40;
const isLevel = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0 && (v as number) < LEVEL_COUNT;

/** Drop control, zero-width and bidi characters, collapse spaces, cap the length. '' when nothing is left. */
export function cleanText(v: unknown, max: number): string {
  if (typeof v !== 'string') return '';
  const s = v.slice(0, max * 8)
    .replace(/[\p{Cc}\u2028\u2029]/gu, ' ')
    .replace(/[\u200b\u200e\u200f\u202a-\u202e\u2060-\u2069\ufeff]|\p{Cs}/gu, '')
    .replace(/\s+/g, ' ').trim();
  let out = '';
  for (const ch of s) {
    if (out.length + ch.length > max) break;
    out += ch;
  }
  return out.trim();
}

const INT_RANGES = {
  hideSeconds: [30, 300], seekSeconds: [60, 600], rounds: [1, 10], maxPlayers: [2, 12], missPenalty: [0, 20],
} as const;

/** Keep only well-typed settings, clamped to their ranges. */
export function cleanSettings(v: unknown): Partial<Settings> {
  const out: Partial<Settings> = {};
  if (!isObj(v)) return out;
  for (const k of Object.keys(INT_RANGES) as (keyof typeof INT_RANGES)[]) {
    const n = v[k];
    if (isNum(n)) out[k] = clamp(Math.round(n), INT_RANGES[k][0], INT_RANGES[k][1]);
  }
  if (typeof v.isPublic === 'boolean') out.isPublic = v.isPublic;
  if (typeof v.foundJoinSearch === 'boolean') out.foundJoinSearch = v.foundJoinSearch;
  return out;
}

export function cleanBody(v: unknown): Body | null {
  if (!isObj(v) || !isLevel(v.level)) return null;
  const { pos, quat, scale, pose, gloss, glow } = v;
  if (!Array.isArray(pos) || pos.length !== 3 || !pos.every(isNum)) return null;
  if (!Array.isArray(quat) || quat.length !== 4 || !quat.every(isNum)) return null;
  if (!isNum(scale) || !isNum(pose) || !isNum(gloss) || !isNum(glow)) return null;
  let [x, y, z] = pos.map((n: number) => clamp(n, -1e3, 1e3));
  const r = Math.hypot(x, z);
  if (r > PLATE_RADIUS) { x *= PLATE_RADIUS / r; z *= PLATE_RADIUS / r; }
  y = clamp(y, -20, 20);
  const q = quat.map((n: number) => clamp(n, -1e3, 1e3));
  const len = Math.hypot(...q);
  const [qx, qy, qz, qw] = len < 1e-6 ? [0, 0, 0, 1] : q.map(n => round(n / len, 1e5));
  return {
    level: v.level, pos: [round(x, 1e4), round(y, 1e4), round(z, 1e4)], quat: [qx, qy, qz, qw],
    scale: round(clamp(scale, 0.5, 1.5), 1e3), pose: clamp(Math.round(pose), 0, 63),
    gloss: round(clamp(gloss, 0, 1), 1e3), glow: round(clamp(glow, 0, 1), 1e3),
  };
}

export function cleanView(v: unknown): View | null {
  if (!isObj(v)) return null;
  const { z, x, y, zed, yaw, pitch } = v;
  if (!isNum(z) || !isNum(x) || !isNum(y) || !isNum(zed) || !isNum(yaw) || !isNum(pitch)) return null;
  const f = (n: number, m: number) => round(clamp(n, -m, m), 1e4);
  return { z: round(clamp(z, 0, LEVEL_COUNT), 1e4), x: f(x, 100), y: f(y, 100), zed: f(zed, 100), yaw: f(yaw, 1e5), pitch: f(pitch, 360) };
}

/** Parse and sanitise one client frame. null = not a valid message. Never throws. */
export function parseC2S(raw: string): C2S | null {
  let m: unknown;
  try { m = JSON.parse(raw); } catch { return null; }
  if (!isObj(m)) return null;
  switch (m.t) {
    case 'start': case 'endGame': case 'undo': case 'clearPaint': return { t: m.t };
    case 'settings': return isObj(m.patch) ? { t: 'settings', patch: cleanSettings(m.patch) } : null;
    case 'nextSeeker': return m.id === null || isId(m.id) ? { t: 'nextSeeker', id: m.id } : null;
    case 'kick': return isId(m.id) ? { t: 'kick', id: m.id } : null;
    case 'rename': { const name = cleanText(m.name, 16); return name ? { t: 'rename', name } : null; }
    case 'chat': { const text = cleanText(m.text, 140); return text ? { t: 'chat', text } : null; }
    case 'body': { const body = cleanBody(m.body); return body ? { t: 'body', body } : null; }
    case 'view': { const view = cleanView(m.view); return view ? { t: 'view', view } : null; }
    case 'stroke':
      return typeof m.s === 'string' && m.s.length <= MAX_STROKE_CHARS && /^[A-Za-z0-9+/_-]+={0,2}$/.test(m.s) ? { t: 'stroke', s: m.s } : null;
    case 'ready': return typeof m.ready === 'boolean' ? { t: 'ready', ready: m.ready } : null;
    case 'tag': return (m.id === null || typeof m.id === 'string') && isLevel(m.level) ? { t: 'tag', id: m.id, level: m.level } : null;
    case 'scan': return isLevel(m.level) ? { t: 'scan', level: m.level } : null;
    case 'ping': return isNum(m.c) ? { t: 'ping', c: m.c } : null;
    default: return null;
  }
}

export class TokenBucket {
  private tokens: number;
  private last: number;
  constructor(now: number, private rate = 60, private burst = 200) { this.tokens = burst; this.last = now; }
  take(now: number): boolean {
    this.tokens = Math.min(this.burst, this.tokens + Math.max(0, now - this.last) / 1000 * this.rate);
    this.last = now;
    if (this.tokens < 1) return false;
    this.tokens--;
    return true;
  }
}

// ---------------------------------------------------------------- lobby codes and listing

/** No vowels (so no words) and nothing that looks like something else (I/L/O, U/V). */
export const CODE_ALPHABET = 'BCDFGHJKMNPQRSTVWXYZ';
export function makeCode(rng: () => number): string {
  let s = '';
  for (let i = 0; i < 4; i++) s += CODE_ALPHABET[Math.floor(rng() * CODE_ALPHABET.length)];
  return s;
}
export function normaliseCode(v: string): string | null {
  const s = v.toUpperCase();
  return s.length === 4 && [...s].every(c => CODE_ALPHABET.includes(c)) ? s : null;
}

/** Joinable first (has room; still in the lobby before mid-game), then fullest, then newest. */
export function sortLobbies(list: LobbySummary[]): LobbySummary[] {
  const rank = (l: LobbySummary) => (l.players >= l.maxPlayers ? 2 : l.phase === 'lobby' ? 0 : 1);
  return [...list].sort((a, b) => rank(a) - rank(b) || b.players - a.players || b.updatedAt - a.updatedAt || (a.code < b.code ? -1 : 1));
}

// ---------------------------------------------------------------- small rules

/** Levels a searcher at zoom z may know about: within one of floor(z) or round(z). */
export function inArea(z: number, level: number): boolean {
  return Math.abs(level - Math.floor(z)) <= 1 || Math.abs(level - Math.round(z)) <= 1;
}

/** Of twelve evenly spaced hues, the one farthest from those in use. */
export function pickHue(used: number[]): number {
  let best = 0, bestD = -1;
  for (let i = 0; i < 12; i++) {
    const h = i * 30;
    const d = Math.min(360, ...used.map(u => { const a = Math.abs(u - h) % 360; return Math.min(a, 360 - a); }));
    if (d > bestD) { bestD = d; best = h; }
  }
  return best;
}

export function newGame(o: { code: string; title: string; settings: Partial<Settings>; now: number }): GameData {
  return {
    code: o.code, title: o.title, hostId: '', phase: 'lobby', round: 0, phaseEndsAt: null, seekerId: null, nextSeekerId: null,
    settings: { ...DEFAULT_SETTINGS, ...o.settings }, players: [], serial: 0, finds: 0, gains: {}, emptySince: o.now,
  };
}

// ---------------------------------------------------------------- the game

export class Game {
  /** 0 clean, 1 only high-frequency fields changed (save soon), 2 save now. The owner resets it. */
  dirty: 0 | 1 | 2 = 0;

  constructor(public d: GameData, private io: Io) {}

  // ---- queries

  find(id: string): PlayerRec | undefined { return this.d.players.find(p => p.id === id); }
  get connectedCount(): number { return this.d.players.filter(p => p.connected).length; }
  private get running(): boolean { return this.d.phase === 'hiding' || this.d.phase === 'seeking'; }
  private get hidersLeft(): PlayerRec[] { return this.d.players.filter(p => p.role === 'hider'); }

  state(): RoomState {
    const d = this.d;
    return {
      code: d.code, title: d.title, hostId: d.hostId, phase: d.phase, round: d.round, phaseEndsAt: d.phaseEndsAt,
      seekerId: d.seekerId, nextSeekerId: d.nextSeekerId, settings: { ...d.settings },
      players: d.players.map(p => ({
        id: p.id, name: p.name, hue: p.hue, connected: p.connected, role: p.role, score: p.score, ready: p.ready, foundAt: p.foundAt,
      })),
    };
  }

  summary(now: number): LobbySummary {
    const d = this.d;
    return {
      code: d.code, title: d.title, host: this.find(d.hostId)?.name ?? '', players: d.players.length, maxPlayers: d.settings.maxPlayers,
      phase: d.phase, round: d.round, rounds: d.settings.rounds, updatedAt: now,
    };
  }

  /** True once nobody has been connected for EMPTY_ROOM_MS. */
  expired(now: number): boolean { return this.d.emptySince !== null && now >= this.d.emptySince + EMPTY_ROOM_MS; }

  /** Earliest time at which `tick` or `expired` has something to do. */
  nextDeadline(): number | null {
    const d = this.d;
    const t: number[] = [];
    if (d.phaseEndsAt !== null) t.push(d.phaseEndsAt);
    if (d.emptySince !== null) t.push(d.emptySince + EMPTY_ROOM_MS);
    for (const p of d.players) if (p.discAt !== null) t.push(this.removalAt(p.discAt));
    const gone = this.seekerGoneAt();
    if (gone !== null) t.push(gone);
    const early = this.allReadyAt();
    if (early !== null) t.push(early);
    return t.length ? Math.min(...t) : null;
  }

  private removalAt(discAt: number): number { return discAt + (this.d.phase === 'lobby' ? LOBBY_GRACE_MS : GRACE_MS); }

  /** When a round without any connected searcher gets called off, or null. */
  private seekerGoneAt(): number | null {
    if (!this.running) return null;
    const seekers = this.d.players.filter(p => p.role === 'seeker');
    if (seekers.some(p => p.connected)) return null;
    return seekers.length ? Math.max(...seekers.map(p => p.discAt ?? 0)) + SEEKER_GONE_MS : 0;
  }

  /** When hiding may end early because every (still) connected hider is ready, or null. */
  private allReadyAt(): number | null {
    if (this.d.phase !== 'hiding') return null;
    const hiders = this.hidersLeft;
    if (!hiders.some(p => p.connected)) return null;
    let at = 0;
    for (const p of hiders) {
      if (p.ready) continue;
      if (p.discAt === null) return null;
      at = Math.max(at, p.discAt + READY_BLIP_MS);
    }
    return at;
  }

  // ---- who may know what

  private hides(p: PlayerRec, viewer: PlayerRec): boolean {
    const { phase } = this.d;
    if (viewer.role !== 'seeker' || !this.running) return false;
    if (p.id === viewer.id) return false;
    return phase === 'hiding' || !p.body || !inArea(viewer.view?.z ?? 0, p.body.level);
  }

  private visibleTo(viewer: PlayerRec): PlayerRec[] { return this.d.players.filter(p => p.hid && !this.hides(p, viewer)); }

  private snapshot(p: PlayerRec): HiderSnapshot { return { id: p.id, body: p.body, strokes: [...this.io.paint.get(p.id)] }; }

  /** Snapshots split into frames of bounded size; always at least one (possibly empty) frame. */
  private frames(list: PlayerRec[]): HiderSnapshot[][] {
    const out: HiderSnapshot[][] = [[]];
    let size = 0;
    for (const p of list) {
      const s = this.snapshot(p);
      const chars = s.strokes.reduce((n, x) => n + x.length, 0);
      if (size > 0 && size + chars > FRAME_CHARS) { out.push([]); size = 0; }
      out[out.length - 1].push(s);
      size += chars + 200;
    }
    return out;
  }

  private sendHiders(to: string, list: PlayerRec[], replaceAll: boolean): void {
    if (!replaceAll && !list.length) return;
    this.frames(list).forEach((hiders, i) => this.io.send(to, { t: 'hiders', hiders, replaceAll: replaceAll && i === 0 }));
  }

  /** Bring a searcher's knowledge in line with where they are looking. */
  private syncSeeker(p: PlayerRec, replaceAll = false): void {
    const vis = this.visibleTo(p);
    const ids = vis.map(h => h.id);
    if (replaceAll) this.sendHiders(p.id, vis, true);
    else {
      const gone = p.known.filter(id => !ids.includes(id));
      if (gone.length) this.io.send(p.id, { t: 'forget', ids: gone });
      this.sendHiders(p.id, vis.filter(h => !p.known.includes(h.id)), false);
    }
    p.known = ids;
  }

  private all(msg: S2C, except?: string): void {
    for (const p of this.d.players) if (p.connected && p.id !== except) this.io.send(p.id, msg);
  }

  /** Hiding phase edits: everyone but searchers and the author. */
  private toWatchers(from: PlayerRec, msg: S2C): void {
    for (const p of this.d.players) if (p.connected && p.id !== from.id && p.role !== 'seeker') this.io.send(p.id, msg);
  }

  private broadcastState(now: number, except?: string): void {
    this.all({ t: 'state', now, state: this.state() }, except);
    this.dirty = 2;
  }

  private error(p: PlayerRec, code: string, message: string): void { this.io.send(p.id, { t: 'error', code, message }); }

  // ---- joining and leaving

  /**
   * Reserve a seat (or reclaim one by token). The caller then maps the socket to `id`/`conn`
   * and calls `welcome`.
   */
  admit(name: string, token: string | null, now: number): PlayerRec | 'full' {
    this.tick(now);
    const d = this.d;
    let p = token ? d.players.find(x => x.token === token) : undefined;
    if (!p) {
      if (d.players.length >= d.settings.maxPlayers) return 'full';
      p = {
        id: this.io.uid().replace(/-/g, '').slice(0, 10), token: this.io.uid(), conn: 0, name: cleanText(name, 16) || 'Player',
        hue: pickHue(d.players.map(x => x.hue)), connected: false, discAt: null, role: d.phase === 'lobby' ? 'hider' : 'spectator', score: 0,
        ready: false, foundAt: null, hid: false, body: null, view: null, known: [], soughtCount: 0, lastSought: 0, lastTagAt: 0, nextScanAt: 0,
      };
      d.players.push(p);
      if (!this.find(d.hostId)) d.hostId = p.id;
    } else if (cleanText(name, 16)) p.name = cleanText(name, 16);
    p.conn++;
    p.connected = true;
    p.discAt = null;
    d.emptySince = null;
    this.dirty = 2;
    return p;
  }

  welcome(id: string, now: number): void {
    const p = this.find(id);
    if (!p) return;
    const vis = this.visibleTo(p);
    p.known = vis.map(h => h.id);
    const [first, ...rest] = this.frames(vis);
    this.io.send(id, { t: 'welcome', you: p.id, token: p.token, now, state: this.state(), hiders: first });
    for (const hiders of rest) this.io.send(id, { t: 'hiders', hiders, replaceAll: false });
    this.broadcastState(now, id);
  }

  /** The player's socket closed. `left` = they pressed leave, so skip the reconnect grace. */
  disconnect(id: string, now: number, left = false): void {
    const p = this.find(id);
    if (!p) return;
    if (p.connected) {
      p.connected = false;
      p.discAt = now;
      if (this.connectedCount === 0) this.d.emptySince = now;
      this.dirty = 2;
    }
    if (left) this.remove(p, now);
    else this.broadcastState(now);
    this.tick(now);
  }

  private remove(p: PlayerRec, now: number): void {
    const d = this.d;
    d.players = d.players.filter(x => x !== p);
    this.io.paint.clear(p.id);
    if (d.nextSeekerId === p.id) d.nextSeekerId = null;
    if (d.seekerId === p.id) d.seekerId = null;
    if (d.hostId === p.id) d.hostId = (d.players.find(x => x.connected) ?? d.players[0])?.id ?? '';
    for (const x of d.players) x.known = x.known.filter(id => id !== p.id);
    if (d.players.length === 0) this.toLobby();
    if (p.hid) this.all({ t: 'forget', ids: [p.id] });
    if (this.connectedCount === 0) d.emptySince ??= now;
    this.broadcastState(now);
    if (this.running && this.hidersLeft.length === 0) this.endRound(now, 'seeker', d.finds > 0 ? 'allFound' : 'left');
  }

  // ---- time

  /** Apply everything whose time has come. Safe to call at any moment, any number of times. */
  tick(now: number): void {
    for (let guard = 0; guard < 50; guard++) {
      const d = this.d;
      const gone = this.seekerGoneAt();
      const early = this.allReadyAt();
      if (gone !== null && now >= gone) { this.endRound(now, 'hiders', 'left'); continue; }
      const expired = d.players.find(p => p.discAt !== null && now >= this.removalAt(p.discAt));
      if (expired) { this.remove(expired, now); continue; }
      if (early !== null && now >= early) { this.beginSeeking(now); continue; }
      if (d.phaseEndsAt === null || now < d.phaseEndsAt) return;
      if (d.phase === 'hiding') this.beginSeeking(now);
      else if (d.phase === 'seeking') this.endRound(now, 'hiders', 'time');
      else if (d.phase === 'reveal') {
        if (d.round >= d.settings.rounds || this.connectedCount < 2) this.toGameover(now);
        else this.beginRound(now);
      } else d.phaseEndsAt = null;
    }
  }

  // ---- phases. Each sends `state` first, then whatever that state makes visible.

  private pickSeeker(): PlayerRec {
    const d = this.d;
    const pool = d.players.filter(p => p.connected);
    const chosen = pool.find(p => p.id === d.nextSeekerId);
    if (chosen) return chosen;
    const key = (p: PlayerRec) => p.soughtCount * 1e6 + p.lastSought;
    const min = Math.min(...pool.map(key));
    const best = pool.filter(p => key(p) === min);
    return best[Math.floor(this.io.rng() * best.length)];
  }

  private resetRound(): void {
    this.io.paint.clearAll();
    this.d.finds = 0;
    this.d.gains = {};
    for (const p of this.d.players) {
      p.ready = false; p.foundAt = null; p.hid = false; p.body = null; p.view = null; p.known = [];
      p.lastTagAt = 0; p.nextScanAt = 0; p.role = 'hider';
    }
  }

  private beginRound(now: number): void {
    const d = this.d;
    const seeker = this.pickSeeker();
    this.resetRound();
    d.round++;
    d.serial++;
    d.seekerId = seeker.id;
    d.nextSeekerId = null;
    seeker.soughtCount++;
    seeker.lastSought = d.serial;
    for (const p of d.players) {
      p.role = p === seeker ? 'seeker' : 'hider';
      p.hid = p !== seeker;
      d.gains[p.id] = 0;
    }
    d.phase = 'hiding';
    d.phaseEndsAt = now + d.settings.hideSeconds * 1000;
    this.broadcastState(now);
    this.all({ t: 'hiders', hiders: [], replaceAll: true });
  }

  private beginSeeking(now: number): void {
    const d = this.d;
    const placed: PlayerRec[] = [];
    for (const p of this.hidersLeft) {
      p.ready = false;
      if (p.body) continue;
      const a = this.io.rng() * Math.PI * 2, r = 1.5 + this.io.rng() * 3, yaw = this.io.rng() * Math.PI;
      p.body = cleanBody({
        level: Math.floor(this.io.rng() * LEVEL_COUNT), pos: [Math.cos(a) * r, 0, Math.sin(a) * r],
        quat: [0, Math.sin(yaw), 0, Math.cos(yaw)], scale: 1, pose: 0, gloss: 0.2, glow: 0,
      });
      placed.push(p);
    }
    d.phase = 'seeking';
    d.phaseEndsAt = now + d.settings.seekSeconds * 1000;
    this.broadcastState(now);
    for (const p of d.players) {
      if (p.role === 'seeker') this.syncSeeker(p, true);
      else for (const h of placed) this.io.send(p.id, { t: 'body', id: h.id, body: h.body! });
    }
  }

  /** 0..1 of the searching clock used up; time lost to misses counts as survived. */
  private progress(now: number): number {
    const full = this.d.settings.seekSeconds * 1000;
    return clamp(1 - ((this.d.phaseEndsAt ?? now) - now) / full, 0, 1);
  }

  private award(p: PlayerRec, points: number): void {
    p.score += points;
    this.d.gains[p.id] = (this.d.gains[p.id] ?? 0) + points;
  }

  private endRound(now: number, winner: 'seeker' | 'hiders', reason: 'allFound' | 'time' | 'left'): void {
    const d = this.d;
    if (d.phase === 'seeking') {
      const survived = reason === 'time' ? 100 : Math.round(100 * this.progress(now));
      for (const p of this.hidersLeft) this.award(p, survived + 50);
    }
    const unseen = d.players.filter(p => p.role === 'seeker').map(p => [p, d.players.filter(h => h.hid && h !== p && !p.known.includes(h.id))] as const);
    d.phase = 'reveal';
    d.phaseEndsAt = now + REVEAL_SECONDS * 1000;
    this.broadcastState(now);
    this.all({ t: 'roundEnd', winner, reason, gains: { ...d.gains } });
    for (const [p, list] of unseen) {
      this.sendHiders(p.id, list, false);
      p.known = d.players.filter(h => h.hid).map(h => h.id);
    }
  }

  private toGameover(now: number): void {
    this.d.phase = 'gameover';
    this.d.phaseEndsAt = null;
    this.broadcastState(now);
  }

  private toLobby(): void {
    const d = this.d;
    this.resetRound();
    d.phase = 'lobby';
    d.phaseEndsAt = null;
    d.round = 0;
    d.seekerId = null;
    this.dirty = 2;
  }

  // ---- messages

  handle(id: string, m: C2S, now: number): void {
    this.tick(now);
    const p = this.find(id);
    if (!p) return;
    const d = this.d;
    switch (m.t) {
      case 'ping': return this.io.send(id, { t: 'pong', c: m.c, now });
      case 'chat': return this.all({ t: 'chat', id, name: p.name, text: m.text });
      case 'rename':
        if (p.name !== m.name) { p.name = m.name; this.broadcastState(now); }
        return;
      case 'settings': case 'nextSeeker': case 'start': case 'kick': case 'endGame':
        if (d.hostId !== id) return this.error(p, 'not-host', 'Only the host can do that.');
        return this.handleHost(p, m, now);
      case 'body': case 'stroke': case 'undo': case 'clearPaint': case 'ready':
        if (d.phase !== 'hiding') return this.error(p, 'wrong-phase', 'Hiding time is over.');
        if (p.role !== 'hider') return this.error(p, 'not-hider', 'You are not hiding this round.');
        return this.handleHider(p, m, now);
      case 'view': case 'tag': case 'scan':
        if (d.phase !== 'seeking') return this.error(p, 'wrong-phase', 'The search is not on.');
        if (p.role !== 'seeker') return this.error(p, 'not-seeker', 'You are not searching.');
        return this.handleSeeker(p, m, now);
    }
  }

  private handleHost(p: PlayerRec, m: Extract<C2S, { t: 'settings' | 'nextSeeker' | 'start' | 'kick' | 'endGame' }>, now: number): void {
    const d = this.d;
    switch (m.t) {
      case 'settings':
        if (d.phase !== 'lobby') return this.error(p, 'wrong-phase', 'Settings can only change in the lobby.');
        Object.assign(d.settings, m.patch);
        d.settings.maxPlayers = Math.max(d.settings.maxPlayers, d.players.length);
        return this.broadcastState(now);
      case 'nextSeeker':
        if (m.id !== null && !this.find(m.id)) return this.error(p, 'no-player', 'That player has left.');
        d.nextSeekerId = m.id;
        return this.broadcastState(now);
      case 'start':
        if (d.phase !== 'lobby' && d.phase !== 'gameover') return this.error(p, 'wrong-phase', 'The game is already running.');
        if (this.connectedCount < 2) return this.error(p, 'need-players', 'You need at least two players.');
        for (const x of d.players) x.score = 0;
        d.round = 0;
        return this.beginRound(now);
      case 'kick': {
        const target = this.find(m.id);
        if (!target || target === p) return this.error(p, 'no-player', 'You cannot remove that player.');
        this.io.close(target.id, CLOSE.KICKED, 'Removed by the host');
        this.remove(target, now);
        return this.tick(now);
      }
      case 'endGame':
        if (d.phase === 'lobby') return;
        this.toLobby();
        this.broadcastState(now);
        return this.all({ t: 'hiders', hiders: [], replaceAll: true });
    }
  }

  private handleHider(p: PlayerRec, m: Extract<C2S, { t: 'body' | 'stroke' | 'undo' | 'clearPaint' | 'ready' }>, now: number): void {
    const { paint } = this.io;
    switch (m.t) {
      case 'body':
        p.body = m.body;
        this.dirty = this.dirty || 1;
        return this.toWatchers(p, { t: 'body', id: p.id, body: m.body });
      case 'stroke': {
        const have = paint.get(p.id);
        let chars = m.s.length;
        for (const s of have) chars += s.length;
        if (have.length >= MAX_STROKES || chars > MAX_PAINT_CHARS) return this.error(p, 'paint-full', 'No paint left. Undo or clear to go on.');
        paint.push(p.id, m.s);
        return this.toWatchers(p, { t: 'stroke', id: p.id, s: m.s });
      }
      case 'undo':
        if (!paint.get(p.id).length) return;
        paint.pop(p.id);
        return this.toWatchers(p, { t: 'undo', id: p.id });
      case 'clearPaint':
        if (!paint.get(p.id).length) return;
        paint.clear(p.id);
        return this.toWatchers(p, { t: 'clearPaint', id: p.id });
      case 'ready':
        if (p.ready === m.ready) return;
        p.ready = m.ready;
        this.broadcastState(now);
        return this.tick(now);
    }
  }

  private handleSeeker(p: PlayerRec, m: Extract<C2S, { t: 'view' | 'tag' | 'scan' }>, now: number): void {
    const d = this.d;
    switch (m.t) {
      case 'view':
        p.view = m.view;
        this.dirty = this.dirty || 1;
        this.syncSeeker(p);
        return this.all({ t: 'view', id: p.id, view: m.view }, p.id);
      case 'scan': {
        if (now < p.nextScanAt) return this.error(p, 'cooldown', 'The scanner is recharging.');
        p.nextScanAt = now + SCAN_COOLDOWN_MS;
        this.dirty = 2;
        const count = this.hidersLeft.filter(h => h.body?.level === m.level).length;
        return this.io.send(p.id, { t: 'scan', level: m.level, count, nextAt: p.nextScanAt });
      }
      case 'tag': {
        if (now - p.lastTagAt < TAG_COOLDOWN_MS) return this.error(p, 'cooldown', 'Too fast.');
        p.lastTagAt = now;
        this.dirty = 2;
        const h = m.id === null ? undefined : this.find(m.id);
        if (h && h.role === 'hider' && h.body?.level === m.level && inArea(p.view?.z ?? 0, m.level)) return this.found(p, h, now);
        const end = d.phaseEndsAt ?? now;
        const next = Math.min(end, Math.max(now + MIN_CLOCK_MS, end - d.settings.missPenalty * 1000));
        d.phaseEndsAt = next;
        return this.all({ t: 'miss', by: p.id, penalty: Math.round((end - next) / 1000), phaseEndsAt: next });
      }
    }
  }

  private found(by: PlayerRec, h: PlayerRec, now: number): void {
    const used = this.progress(now);
    const points = 100 + Math.round(50 * (1 - used));
    this.award(by, points);
    this.award(h, Math.round(100 * used));
    this.d.finds++;
    h.foundAt = now;
    h.role = this.d.settings.foundJoinSearch ? 'seeker' : 'spectator';
    this.all({ t: 'tagged', by: by.id, id: h.id, foundAt: now, points });
    this.broadcastState(now);
    if (this.hidersLeft.length === 0) return this.endRound(now, 'seeker', 'allFound');
    if (h.role === 'seeker') this.syncSeeker(h, true); // forgets hiders they watched while hiding
  }
}
