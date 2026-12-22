import { DurableObject } from 'cloudflare:workers';
import type { LobbySummary } from '../shared/protocol';
import { sortLobbies } from './game';
import type { Env } from './index';

/** Rooms refresh about every 60 s; anything older than this is gone. */
const TTL_MS = 150_000;
const MAX_LISTED = 100;

/** Single instance: the public list of open lobbies. Rooms call `upsert` and `remove`. */
export class Directory extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.storage.sql.exec('CREATE TABLE IF NOT EXISTS lobbies (code TEXT PRIMARY KEY, summary TEXT NOT NULL, updated INTEGER NOT NULL) WITHOUT ROWID');
  }

  async upsert(s: LobbySummary): Promise<void> {
    const now = Date.now();
    const { sql } = this.ctx.storage;
    sql.exec('DELETE FROM lobbies WHERE updated < ?', now - TTL_MS);
    sql.exec('INSERT OR REPLACE INTO lobbies (code, summary, updated) VALUES (?, ?, ?)', s.code, JSON.stringify({ ...s, updatedAt: now }), now);
  }

  async remove(code: string): Promise<void> {
    this.ctx.storage.sql.exec('DELETE FROM lobbies WHERE code = ?', code);
  }

  async list(): Promise<LobbySummary[]> {
    const rows = this.ctx.storage.sql.exec<{ summary: string }>('SELECT summary FROM lobbies WHERE updated >= ?', Date.now() - TTL_MS).toArray();
    return sortLobbies(rows.map(r => JSON.parse(r.summary) as LobbySummary)).slice(0, MAX_LISTED);
  }
}
