/** Browser side of the wire protocol: lobby REST calls and one self-healing WebSocket. */
import { CLOSE } from '../../shared/protocol';
import type { C2S, LobbySummary, S2C, Settings } from '../../shared/protocol';

export type NetStatus = 'online' | 'reconnecting' | 'offline';
/** Why a connection ended for good. After any of these the client does not retry. */
export type ClosedReason = 'left' | 'kicked' | 'full' | 'notFound' | 'replaced' | 'unreachable';

export type NetEvents = { [T in S2C['t']]: Extract<S2C, { t: T }> } & {
  status: NetStatus;
  closed: { reason: ClosedReason; message: string };
};

/** `status` is the HTTP status, or 0 when the server could not be reached. */
export class NetError extends Error {
  constructor(message: string, readonly status: number) { super(message); this.name = 'NetError'; }
}

const PING_MS = 20_000;
const PONG_TIMEOUT_MS = 10_000;
const CONNECT_TIMEOUT_MS = 10_000;
/** Attempts before giving up when this connect() has never succeeded. */
const FIRST_TRIES = 5;
/** Tells the server this was deliberate, so it frees the seat at once (see room.ts). */
const CLIENT_LEFT = 4000;

const CLOSED: Record<number, [ClosedReason, string]> = {
  [CLOSE.KICKED]: ['kicked', 'The host removed you from the lobby.'],
  [CLOSE.FULL]: ['full', 'That lobby is full.'],
  [CLOSE.NOT_FOUND]: ['notFound', 'That lobby no longer exists.'],
  [CLOSE.REPLACED]: ['replaced', 'You opened this game in another tab.'],
};

const tokenKey = (code: string): string => `zoom-hide:token:${code}`;
// sessionStorage throws in some privacy modes; the game then works without reconnect after a reload.
const memory = new Map<string, string>();
function getToken(code: string): string | null {
  try { return sessionStorage.getItem(tokenKey(code)) ?? memory.get(code) ?? null; } catch { return memory.get(code) ?? null; }
}
function setToken(code: string, token: string | null): void {
  if (token === null) memory.delete(code); else memory.set(code, token);
  try {
    if (token === null) sessionStorage.removeItem(tokenKey(code)); else sessionStorage.setItem(tokenKey(code), token);
  } catch { /* memory copy is enough */ }
}

export class Net {
  private listeners = new Map<string, Set<(ev: never) => void>>();
  private ws: WebSocket | null = null;
  private code: string | null = null;
  private name = '';
  private attempts = 0;
  private everOnline = false;
  private status: NetStatus = 'offline';
  private retryTimer: ReturnType<typeof setTimeout> | undefined;
  private openTimer: ReturnType<typeof setTimeout> | undefined;
  private pingTimer: ReturnType<typeof setInterval> | undefined;
  private pongTimer: ReturnType<typeof setTimeout> | undefined;
  private offset = 0;
  private samples: { rtt: number; offset: number }[] = [];

  /** Your player id, from the last welcome. */
  you: string | null = null;

  constructor(private base: string = location.origin) {
    addEventListener('online', this.nudge);
    document.addEventListener('visibilitychange', this.nudge);
  }

  // ---- REST

  /** Create a lobby and return its code. Follow with connect(code, name): the first to connect is host. */
  async createLobby(o: { name: string; title?: string; settings?: Partial<Settings> }): Promise<string> {
    const r = await this.rest<{ code: string }>('/api/lobbies', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(o),
    });
    return r.code;
  }
  async listLobbies(): Promise<LobbySummary[]> { return (await this.rest<{ lobbies: LobbySummary[] }>('/api/lobbies')).lobbies; }
  /** null when there is no such lobby. */
  async getLobby(code: string): Promise<LobbySummary | null> {
    try { return await this.rest<LobbySummary>(`/api/lobbies/${encodeURIComponent(code.trim().toUpperCase())}`); } catch (e) {
      if (e instanceof NetError && e.status === 404) return null;
      throw e;
    }
  }

  private async rest<T>(path: string, init: RequestInit = {}): Promise<T> {
    let res: Response, data: unknown;
    try {
      res = await fetch(this.base + path, { ...init, signal: AbortSignal.timeout(CONNECT_TIMEOUT_MS) });
      data = await res.json().catch(() => null);
    } catch { throw new NetError('Could not reach the server.', 0); }
    if (!res.ok || data === null) throw new NetError((data as { error?: string } | null)?.error ?? 'The server had a problem.', res.status);
    return data as T;
  }

  // ---- events

  /** Subscribe; returns the unsubscribe function. */
  on<T extends keyof NetEvents>(type: T, cb: (ev: NetEvents[T]) => void): () => void {
    let set = this.listeners.get(type);
    if (!set) this.listeners.set(type, set = new Set());
    set.add(cb as (ev: never) => void);
    return () => { set.delete(cb as (ev: never) => void); };
  }

  private emit<T extends keyof NetEvents>(type: T, ev: NetEvents[T]): void {
    for (const cb of [...this.listeners.get(type) ?? []]) {
      try { (cb as (ev: NetEvents[T]) => void)(ev); } catch (e) { console.error(`net listener for "${type}" failed`, e); }
    }
  }

  private setStatus(s: NetStatus): void {
    if (this.status !== s) { this.status = s; this.emit('status', s); }
  }

  // ---- socket

  /**
   * Join a lobby. Results arrive as events: 'welcome' on every (re)connection (treat it as a full
   * reset of local state), 'closed' once if it ends for good.
   */
  connect(code: string, name: string): void {
    this.leave();
    this.code = code.trim().toUpperCase();
    this.name = name;
    this.attempts = 0;
    this.everOnline = false;
    this.offset = 0;
    this.samples = [];
    this.open();
  }

  /** Leave on purpose: gives up the seat and does not reconnect. */
  leave(): void {
    if (!this.code) return;
    if (this.ws?.readyState === WebSocket.OPEN) setToken(this.code, null);
    this.finish('left', '', CLIENT_LEFT);
  }

  /** False (and dropped) while not connected; the next 'welcome' carries the server's truth. */
  send(m: C2S): boolean {
    if (this.status !== 'online' || this.ws?.readyState !== WebSocket.OPEN) return false;
    this.ws.send(JSON.stringify(m));
    if (m.t === 'rename') this.name = m.name;
    return true;
  }

  /** Server time now, in epoch ms. Compare with phaseEndsAt and friends. */
  serverNow(): number { return Date.now() + this.offset; }

  dispose(): void {
    this.leave();
    removeEventListener('online', this.nudge);
    document.removeEventListener('visibilitychange', this.nudge);
    this.listeners.clear();
  }

  private open(): void {
    const code = this.code!;
    clearTimeout(this.retryTimer);
    this.retryTimer = undefined;
    const url = new URL(`/api/lobbies/${encodeURIComponent(code)}/ws`, this.base);
    url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
    url.searchParams.set('name', this.name);
    const token = getToken(code);
    if (token) url.searchParams.set('token', token);
    const ws = this.ws = new WebSocket(url);
    this.openTimer = setTimeout(() => this.lost(ws), CONNECT_TIMEOUT_MS);
    ws.onmessage = ev => { if (ws === this.ws) this.receive(ev.data); };
    ws.onclose = ev => {
      if (ws !== this.ws) return;
      const why = CLOSED[ev.code];
      if (!why) return this.lost(ws);
      // On 'replaced' the token now belongs to the other tab (a duplicated tab shares our sessionStorage copy).
      setToken(code, null);
      this.finish(why[0], why[1]);
    };
  }

  private receive(raw: unknown): void {
    clearTimeout(this.pongTimer);
    this.pongTimer = undefined;
    let m: S2C;
    try { m = JSON.parse(String(raw)); } catch { return; }
    if (m.t === 'welcome') {
      clearTimeout(this.openTimer);
      setToken(this.code!, m.token);
      this.you = m.you;
      this.attempts = 0;
      this.everOnline = true;
      this.samples = [];
      this.offset = m.now - Date.now();
      this.setStatus('online');
      clearInterval(this.pingTimer);
      this.pingTimer = setInterval(this.ping, PING_MS);
      this.ping();
    } else if (m.t === 'pong') {
      // The quickest of the last few round trips gives the best estimate of the clock offset.
      const rtt = Math.max(0, performance.now() - m.c);
      this.samples = [...this.samples.slice(-7), { rtt, offset: m.now + rtt / 2 - Date.now() }];
      this.offset = this.samples.reduce((a, b) => (b.rtt <= a.rtt ? b : a)).offset;
    }
    this.emit(m.t, m as never);
  }

  private ping = (): void => {
    const ws = this.ws;
    if (!ws || !this.send({ t: 'ping', c: performance.now() })) return;
    this.pongTimer ??= setTimeout(() => this.lost(ws), PONG_TIMEOUT_MS);
  };

  /** Back online or back in the foreground: do not sit out the backoff, and check a sleeping socket. */
  private nudge = (): void => {
    if (!this.code || document.visibilityState === 'hidden') return;
    if (this.retryTimer) this.open();
    else this.ping();
  };

  private detach(code = 1000): void {
    const ws = this.ws;
    this.ws = null;
    clearTimeout(this.openTimer);
    clearTimeout(this.retryTimer);
    clearInterval(this.pingTimer);
    clearTimeout(this.pongTimer);
    this.retryTimer = this.pongTimer = undefined;
    if (!ws) return;
    ws.onmessage = ws.onclose = null;
    try { ws.close(code); } catch { /* already closed */ }
  }

  private lost(ws: WebSocket): void {
    if (ws !== this.ws) return;
    this.detach();
    this.attempts++;
    if (!this.everOnline && this.attempts >= FIRST_TRIES) return this.finish('unreachable', 'Could not reach the lobby.');
    this.setStatus('reconnecting');
    const wait = Math.min(8000, 400 * 2 ** (this.attempts - 1)) * (0.7 + Math.random() * 0.6);
    this.retryTimer = setTimeout(() => this.open(), wait);
  }

  private finish(reason: ClosedReason, message: string, code?: number): void {
    this.detach(code);
    this.code = null;
    this.you = null;
    this.setStatus('offline');
    this.emit('closed', { reason, message });
  }
}
