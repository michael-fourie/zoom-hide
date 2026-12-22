/**
 * Wire protocol between browser and the Room Durable Object. JSON text frames.
 * All times are server epoch milliseconds. Clients derive clock offset from `now`.
 */
export type Phase = 'lobby' | 'hiding' | 'seeking' | 'reveal' | 'gameover';
export type Role = 'seeker' | 'hider' | 'spectator';

export interface Settings {
  hideSeconds: number; // 30..300, default 120
  seekSeconds: number; // 60..600, default 240
  rounds: number; // 1..10, default 3
  maxPlayers: number; // 2..12, default 8
  isPublic: boolean; // default true
  missPenalty: number; // seconds removed from the clock per wrong tag, 0..20, default 5
  foundJoinSearch: boolean; // found hiders become extra searchers, default false
}
export const DEFAULT_SETTINGS: Settings = {
  hideSeconds: 120, seekSeconds: 240, rounds: 3, maxPlayers: 8,
  isPublic: true, missPenalty: 5, foundJoinSearch: false,
};
export const REVEAL_SECONDS = 14;
export const SCAN_COOLDOWN_MS = 20_000;
export const TAG_COOLDOWN_MS = 700;

export interface Player {
  id: string;
  name: string; // 1..16 chars
  hue: number; // 0..359, assigned by server, evenly spread
  connected: boolean;
  role: Role;
  score: number;
  /** Hider pressed "I'm hidden" during the hiding phase. */
  ready: boolean;
  /** Epoch ms this hider was found this round, or null. */
  foundAt: number | null;
}

export interface RoomState {
  code: string; // 4 letters, no ambiguous characters
  title: string; // "Michael's forest"
  hostId: string;
  phase: Phase;
  round: number; // 1-based, 0 in the first lobby
  phaseEndsAt: number | null;
  seekerId: string | null;
  /** Host's explicit choice for next round; null = automatic rotation. */
  nextSeekerId: string | null;
  settings: Settings;
  players: Player[];
}

/** Where and how a hider's body sits. Positions are in the level's local units. */
export interface Body {
  level: number;
  pos: [number, number, number];
  /** Orientation quaternion x,y,z,w. */
  quat: [number, number, number, number];
  scale: number; // 0.5..1.5
  pose: number; // index into POSES (client/character)
  gloss: number; // 0..1
  glow: number; // 0..1
}

/** One brush stroke, opaque to the server: base64 string produced by client/character. */
export type StrokeData = string;
export const MAX_STROKE_CHARS = 6000;
export const MAX_STROKES = 1500;
export const MAX_PAINT_CHARS = 600_000; // per hider per round

export interface View { z: number; x: number; y: number; zed: number; yaw: number; pitch: number }

export interface HiderSnapshot { id: string; body: Body | null; strokes: StrokeData[] }

export type C2S =
  | { t: 'settings'; patch: Partial<Settings> } // host, lobby phase
  | { t: 'nextSeeker'; id: string | null } // host
  | { t: 'start' } // host, needs >= 2 connected players
  | { t: 'kick'; id: string } // host
  | { t: 'endGame' } // host: back to lobby
  | { t: 'rename'; name: string }
  | { t: 'body'; body: Body } // hider, hiding phase; client throttles to ~10/s
  | { t: 'stroke'; s: StrokeData } // hider, hiding phase
  | { t: 'undo' }
  | { t: 'clearPaint' }
  | { t: 'ready'; ready: boolean }
  | { t: 'view'; view: View } // active searcher(s), seeking phase, ~5/s
  | { t: 'tag'; id: string | null; level: number } // id null = clicked scenery
  | { t: 'scan'; level: number } // how many are left on this level?
  | { t: 'chat'; text: string } // <= 140 chars
  | { t: 'ping'; c: number };

export type S2C =
  | { t: 'welcome'; you: string; token: string; now: number; state: RoomState; hiders: HiderSnapshot[] }
  | { t: 'state'; now: number; state: RoomState }
  /** Full snapshot replacing everything the client knows about these hiders. */
  | { t: 'hiders'; hiders: HiderSnapshot[]; replaceAll: boolean }
  /** Forget these (they left the searcher's area of interest). */
  | { t: 'forget'; ids: string[] }
  | { t: 'body'; id: string; body: Body }
  | { t: 'stroke'; id: string; s: StrokeData }
  | { t: 'undo'; id: string }
  | { t: 'clearPaint'; id: string }
  | { t: 'view'; id: string; view: View } // searcher's camera, to everyone else
  | { t: 'tagged'; by: string; id: string; foundAt: number; points: number }
  | { t: 'miss'; by: string; penalty: number; phaseEndsAt: number }
  | { t: 'scan'; level: number; count: number; nextAt: number }
  | { t: 'roundEnd'; winner: 'seeker' | 'hiders'; reason: 'allFound' | 'time' | 'left'; gains: Record<string, number> }
  | { t: 'chat'; id: string; name: string; text: string }
  | { t: 'error'; code: string; message: string }
  | { t: 'pong'; c: number; now: number };

/** GET /api/lobbies -> { lobbies: LobbySummary[] } */
export interface LobbySummary {
  code: string; title: string; host: string;
  players: number; maxPlayers: number; phase: Phase; round: number; rounds: number;
  updatedAt: number;
}
/** POST /api/lobbies {name, title?, settings?} -> { code } */
/** GET /api/lobbies/:code -> LobbySummary | 404 */
/** WS  /api/lobbies/:code/ws?name=...&token=... (token optional; reconnects a player) */
/** WS close codes used by the server. */
export const CLOSE = { KICKED: 4001, FULL: 4002, NOT_FOUND: 4004, REPLACED: 4005 } as const;
