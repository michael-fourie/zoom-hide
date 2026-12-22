import { cleanSettings, cleanText, makeCode, normaliseCode } from './game';
import type { Directory } from './directory';
import type { Room } from './room';

export { Directory } from './directory';
export { Room } from './room';

export interface Env {
  ROOM: DurableObjectNamespace<Room>;
  DIRECTORY: DurableObjectNamespace<Directory>;
  ASSETS: Fetcher;
}

const MAX_BODY = 4096;

const json = (data: unknown, status = 200, headers: Record<string, string> = {}): Response =>
  Response.json(data, { status, headers: { 'Cache-Control': 'no-store', ...headers } });
const fail = (status: number, error: string, headers?: Record<string, string>): Response => json({ error }, status, headers);

const isLocal = (h: string): boolean => h === 'localhost' || h === '127.0.0.1' || h === '[::1]';

/** Browsers always send Origin on WebSockets and POSTs; it must be us, or localhost talking to localhost (Vite proxy). */
function originOk(req: Request, url: URL): boolean {
  const origin = req.headers.get('Origin');
  if (origin === null) return true;
  try {
    const o = new URL(origin);
    return o.host === url.host || (isLocal(o.hostname) && isLocal(url.hostname));
  } catch { return false; }
}

async function createLobby(req: Request, env: Env): Promise<Response> {
  if (Number(req.headers.get('Content-Length') ?? 0) > MAX_BODY) return fail(413, 'Request too large');
  const text = await req.text();
  if (text.length > MAX_BODY) return fail(413, 'Request too large');
  let body: unknown;
  try { body = JSON.parse(text); } catch { return fail(400, 'Invalid JSON'); }
  if (typeof body !== 'object' || body === null) return fail(400, 'Expected an object');
  const { name: rawName, title: rawTitle, settings } = body as Record<string, unknown>;
  const name = cleanText(rawName, 16);
  if (!name) return fail(400, 'A name is required');
  const title = cleanText(rawTitle, 40) || `${name}'s forest`;
  for (let i = 0; i < 10; i++) {
    const code = makeCode(() => crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32);
    if (await env.ROOM.getByName(code).create(code, title, cleanSettings(settings))) return json({ code }, 201);
  }
  return fail(503, 'No free lobby code, try again');
}

async function api(req: Request, env: Env, url: URL): Promise<Response> {
  if (url.pathname === '/api/lobbies') {
    if (req.method === 'GET') return json({ lobbies: await env.DIRECTORY.getByName('main').list() });
    if (req.method !== 'POST') return fail(405, 'Method not allowed', { Allow: 'GET, POST' });
    return originOk(req, url) ? createLobby(req, env) : fail(403, 'Wrong origin');
  }
  const m = /^\/api\/lobbies\/([A-Za-z]{1,8})(\/ws)?$/.exec(url.pathname);
  if (!m) return fail(404, 'Not found');
  if (req.method !== 'GET') return fail(405, 'Method not allowed', { Allow: 'GET' });
  const code = normaliseCode(m[1]);
  if (m[2]) {
    if (req.headers.get('Upgrade')?.toLowerCase() !== 'websocket') return fail(426, 'Expected a WebSocket', { Upgrade: 'websocket' });
    if (!originOk(req, url)) return fail(403, 'Wrong origin');
    // A malformed code still goes to a (never created) room, which closes with NOT_FOUND as the client expects.
    return env.ROOM.getByName(code ?? 'invalid').fetch(req);
  }
  const summary = code && await env.ROOM.getByName(code).getSummary();
  return summary ? json(summary) : fail(404, 'No such lobby');
}

export default {
  async fetch(req, env): Promise<Response> {
    const url = new URL(req.url);
    if (url.pathname !== '/api' && !url.pathname.startsWith('/api/')) return env.ASSETS.fetch(req);
    try {
      return await api(req, env, url);
    } catch (e) {
      console.error('api failed', url.pathname, e);
      return fail(500, 'Internal error');
    }
  },
} satisfies ExportedHandler<Env>;
