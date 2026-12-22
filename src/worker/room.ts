import { DurableObject } from 'cloudflare:workers';
import { CLOSE } from '../shared/protocol';
import type { LobbySummary, S2C, Settings } from '../shared/protocol';
import { Game, newGame, parseC2S, TokenBucket } from './game';
import type { GameData, PaintStore } from './game';
import type { Env } from './index';

const REFRESH_MS = 60_000;
const SOFT_SAVE_MS = 1_000;
const MAX_FRAME_CHARS = 16_000;
/** Dropped frames after which a flooding socket is cut off. */
const FLOOD_LIMIT = 3_000;
/** Sent by our client (net.ts) when the player presses Leave: no reconnect grace needed. */
const CLIENT_LEFT = 4000;

interface Attachment { id: string; conn: number }
interface Limiter { bucket: TokenBucket; dropped: number; toldAt: number }

/** Strokes: one SQLite row each, mirrored in memory. */
class SqlPaint implements PaintStore {
  private mem = new Map<string, { seq: number; s: string }[]>();
  private seq = 0;

  constructor(private sql: SqlStorage) {
    for (const r of sql.exec<{ seq: number; pid: string; s: string }>('SELECT seq, pid, s FROM strokes ORDER BY seq')) {
      this.list(r.pid).push({ seq: r.seq, s: r.s });
      this.seq = r.seq;
    }
  }
  private list(id: string) {
    let l = this.mem.get(id);
    if (!l) this.mem.set(id, l = []);
    return l;
  }
  get(id: string): string[] { return (this.mem.get(id) ?? []).map(r => r.s); }
  push(id: string, s: string): void {
    const seq = ++this.seq;
    this.list(id).push({ seq, s });
    this.sql.exec('INSERT INTO strokes (seq, pid, s) VALUES (?, ?, ?)', seq, id, s);
  }
  pop(id: string): void {
    const r = this.mem.get(id)?.pop();
    if (r) this.sql.exec('DELETE FROM strokes WHERE seq = ?', r.seq);
  }
  clear(id: string): void {
    if (this.mem.get(id)?.length) this.sql.exec('DELETE FROM strokes WHERE pid = ?', id);
    this.mem.delete(id);
  }
  clearAll(): void {
    if ([...this.mem.values()].some(l => l.length)) this.sql.exec('DELETE FROM strokes');
    this.mem.clear();
  }
}

/** One lobby. Rules live in game.ts; this class does sockets, storage, the alarm and the directory. */
export class Room extends DurableObject<Env> {
  private game: Game | null = null;
  private sockets = new Map<string, WebSocket>();
  private limits = new WeakMap<WebSocket, Limiter>();
  private softTimer: ReturnType<typeof setTimeout> | null = null;
  /** What the alarm slot currently holds, when known. */
  private alarmAt: number | null = null;
  private refreshAt = 0;
  /** Last summary pushed, without its timestamp. null = unknown, '' = not listed. */
  private listed: string | null = null;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    // Read only: a request for a code that was never created must not write anything.
    const data = ctx.storage.kv.get<GameData>('game');
    if (!data) return;
    this.game = this.load(data);
    for (const ws of ctx.getWebSockets()) {
      const a = ws.deserializeAttachment() as Attachment | null;
      if (a && ws.readyState === WebSocket.OPEN && this.game.find(a.id)?.conn === a.conn) this.sockets.set(a.id, ws);
    }
    // After a restart (as opposed to hibernation) the sockets are gone although the data says connected.
    const lost = data.players.filter(p => p.connected && !this.sockets.has(p.id)).map(p => p.id);
    for (const id of lost) this.game.disconnect(id, Date.now());
    // Only save: moving the alarm here would cancel the very alarm() that may have woken us. The stored
    // alarm is never more than a minute away and re-evaluates everything, as does the next event.
    if (lost.length) this.save();
  }

  private load(data: GameData): Game {
    return new Game(data, {
      send: (id, msg) => this.send(this.sockets.get(id), msg),
      close: (id, code, reason) => this.drop(id, code, reason),
      paint: new SqlPaint(this.ctx.storage.sql),
      rng: Math.random,
      uid: () => crypto.randomUUID(),
    });
  }

  // ---- RPC, called by index.ts

  /** False when the code is already taken. */
  async create(code: string, title: string, settings: Partial<Settings>): Promise<boolean> {
    if (this.game) return false;
    this.ctx.storage.sql.exec('CREATE TABLE IF NOT EXISTS strokes (seq INTEGER PRIMARY KEY, pid TEXT NOT NULL, s TEXT NOT NULL)');
    this.game = this.load(newGame({ code, title, settings, now: Date.now() }));
    this.game.dirty = 2;
    this.flush();
    return true;
  }

  async getSummary(): Promise<LobbySummary | null> { return this.game?.summary(Date.now()) ?? null; }

  // ---- sockets

  override async fetch(req: Request): Promise<Response> {
    if (req.headers.get('Upgrade')?.toLowerCase() !== 'websocket') return Response.json({ error: 'Expected a WebSocket' }, { status: 426 });
    const q = new URL(req.url).searchParams;
    const [client, server] = Object.values(new WebSocketPair()) as [WebSocket, WebSocket];
    const now = Date.now();
    const p = this.game ? this.game.admit(q.get('name') ?? '', q.get('token'), now) : null;
    if (!this.game || !p || p === 'full') {
      // Browsers cannot read a failed upgrade's status, so accept and close with a code instead.
      server.accept();
      if (p === 'full') server.close(CLOSE.FULL, 'This lobby is full');
      else server.close(CLOSE.NOT_FOUND, 'No such lobby');
      this.flush();
      return new Response(null, { status: 101, webSocket: client });
    }
    this.drop(p.id, CLOSE.REPLACED, 'Opened somewhere else');
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ id: p.id, conn: p.conn } satisfies Attachment);
    this.sockets.set(p.id, server);
    this.game.welcome(p.id, now);
    this.flush();
    return new Response(null, { status: 101, webSocket: client });
  }

  override async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer): Promise<void> {
    const id = this.owner(ws);
    if (!id || !this.game) return;
    const now = Date.now();
    let lim = this.limits.get(ws);
    if (!lim) this.limits.set(ws, lim = { bucket: new TokenBucket(now), dropped: 0, toldAt: 0 });
    if (!lim.bucket.take(now)) {
      if (++lim.dropped > FLOOD_LIMIT) {
        this.game.disconnect(id, now);
        this.drop(id, 1008, 'Too many messages');
        this.flush();
      } else if (now - lim.toldAt > 1000) {
        lim.toldAt = now;
        this.send(ws, { t: 'error', code: 'rate-limit', message: 'Slow down a little.' });
      }
      return;
    }
    const msg = typeof raw === 'string' && raw.length <= MAX_FRAME_CHARS ? parseC2S(raw) : null;
    if (!msg) return this.send(ws, { t: 'error', code: 'bad-message', message: 'That message made no sense.' });
    try {
      this.game.handle(id, msg, now);
    } catch (e) {
      console.error('handle failed', msg.t, e);
      this.send(ws, { t: 'error', code: 'internal', message: 'Something went wrong.' });
    }
    this.flush();
  }

  override async webSocketClose(ws: WebSocket, code: number): Promise<void> {
    this.closed(ws, code === CLIENT_LEFT);
    // Hibernatable sockets do not answer Close frames by themselves; without this the browser's onclose hangs.
    try { ws.close(code === 1005 || code === 1006 ? 1000 : code); } catch { /* already closed */ }
  }
  override async webSocketError(ws: WebSocket): Promise<void> { this.closed(ws, false); }

  private closed(ws: WebSocket, left: boolean): void {
    const id = this.owner(ws);
    if (!id || !this.game) return;
    this.sockets.delete(id);
    this.game.disconnect(id, Date.now(), left);
    this.flush();
  }

  /** The player a socket speaks for, or null once it has been replaced or removed. */
  private owner(ws: WebSocket): string | null {
    const a = ws.deserializeAttachment() as Attachment | null;
    return a && this.sockets.has(a.id) && this.game?.find(a.id)?.conn === a.conn ? a.id : null;
  }

  private send(ws: WebSocket | undefined, msg: S2C): void {
    try { ws?.send(JSON.stringify(msg)); } catch { /* closing; webSocketClose follows */ }
  }

  private drop(id: string, code: number, reason: string): void {
    const ws = this.sockets.get(id);
    this.sockets.delete(id);
    try { ws?.close(code, reason); } catch { /* already closed */ }
  }

  // ---- time and storage

  override async alarm(): Promise<void> {
    this.alarmAt = null;
    if (!this.game) return;
    const now = Date.now();
    this.game.tick(now);
    if (this.game.expired(now)) return this.destroy();
    this.flush();
  }

  private async destroy(): Promise<void> {
    const { code } = this.game!.d;
    this.game = null;
    if (this.softTimer) clearTimeout(this.softTimer);
    this.softTimer = null;
    this.listed = null;
    await this.ctx.storage.deleteAll(); // also deletes the alarm (compatibility date >= 2026-02-24)
    await this.env.DIRECTORY.getByName('main').remove(code).catch(e => console.error('directory remove failed', e));
  }

  /** After every event: save, tell the directory, set the alarm. */
  private flush(): void {
    const g = this.game;
    if (!g) return;
    if (g.dirty === 2) this.save();
    else if (g.dirty === 1) this.softTimer ??= setTimeout(() => { this.softTimer = null; this.save(); }, SOFT_SAVE_MS);

    const now = Date.now();
    this.publish(g, now);
    const next = Math.min(g.nextDeadline() ?? Infinity, g.connectedCount ? this.refreshAt : Infinity);
    if (next !== Infinity && next !== this.alarmAt) {
      this.alarmAt = next;
      this.ctx.waitUntil(this.ctx.storage.setAlarm(next));
    }
  }

  private save(): void {
    if (!this.game) return;
    this.game.dirty = 0;
    this.ctx.storage.kv.put('game', this.game.d);
  }

  private publish(g: Game, now: number): void {
    const show = g.d.settings.isPublic && g.connectedCount > 0;
    const key = show ? JSON.stringify(g.summary(0)) : '';
    const due = now >= this.refreshAt;
    if (due) this.refreshAt = now + REFRESH_MS;
    if (key === this.listed && !(due && show)) return;
    this.listed = key;
    const dir = this.env.DIRECTORY.getByName('main');
    const push = show ? dir.upsert(g.summary(now)) : dir.remove(g.d.code);
    this.ctx.waitUntil(push.catch(e => { console.error('directory push failed', e); this.listed = null; }));
  }
}
