/** Mounts the UI with mock state: ui.html?screen=<name>&z=2.4&bg=dark. Names are the keys of SCREENS. */
import { DEFAULT_SETTINGS, type LobbySummary, type Phase, type Player, type RoomState } from '../../shared/protocol';
import { createUI } from './index';
import { DEFAULT_TOOLS } from './dock';
import type { HiderTools, HudFrame, UIHandlers } from './types';

const q = new URLSearchParams(location.search);
const calls: string[] = []; (window as any).__calls = calls;
const handlers = new Proxy({}, { get: (_, k) => (...a: unknown[]) => { calls.push(`${String(k)} ${JSON.stringify(a)}`); } }) as unknown as UIHandlers;
const real = { onTools: (p: Partial<HiderTools>) => { calls.push(`onTools ${JSON.stringify(p)}`); tools = { ...tools, ...p }; ui.setTools(tools); } };
if (q.get('name') !== 'none') localStorage.setItem('zoomhide.prefs', JSON.stringify({ name: q.get('name') ?? 'Michael', quality: 2 })); else localStorage.clear();
const ui = createUI(document.getElementById('app')!, new Proxy(real as any, { get: (t, k) => t[k] ?? (handlers as any)[k] }));
if (q.get('bg')) document.getElementById('world')!.className = q.get('bg')!;

let tools: HiderTools = structuredClone(DEFAULT_TOOLS);
const hud: HudFrame = { z: 2.35, level: 2, canDive: false, remainingMs: null, scanReadyInMs: 0 };
const names = ['Michael', 'Priya', 'Tom', 'Wilhelmina Oduya', 'Sam', 'Jo'];
const people = (n: number, f: (i: number) => Partial<Player> = () => ({})): Player[] => names.slice(0, n).map((name, i) => ({ id: `p${i}`, name: name.slice(0, 16), hue: (i * 360) / n + 20, connected: true, role: i === 1 ? 'seeker' : 'hider', score: [340, 520, 280, 410, 90, 60][i], ready: false, foundAt: null, ...f(i) }));
const room = (phase: Phase, players: Player[], x: Partial<RoomState> = {}): RoomState => ({ code: 'KFWM', title: "Michael's forest", hostId: 'p0', phase, round: phase === 'lobby' ? 0 : 2, phaseEndsAt: null, seekerId: 'p1', nextSeekerId: null, settings: { ...DEFAULT_SETTINGS }, players, ...x });
const L = (code: string, title: string, host: string, players: number, phase: Phase, maxPlayers = 8): LobbySummary => ({ code, title, host, players, maxPlayers, phase, round: phase === 'lobby' ? 0 : 2, rounds: 3, updatedAt: 0 });
const some = [L('QWRT', 'Moss club, beginners welcome', 'Priya', 3, 'lobby'), L('HJKP', "Tom's forest", 'Tom', 5, 'seeking'), L('ZXCV', 'Full house', 'Wilhelmina', 4, 'lobby', 4)];
const click = (t: string) => [...document.querySelectorAll('button')].find((b) => b.offsetParent && (b.textContent === t || b.getAttribute('aria-label') === t))?.click();
const chats = () => { ui.addChat('Priya', 80, 'Not the river again please'); ui.addChat('Tom', 140, 'I am going so small this time'); };
const ready = (i: number) => ({ ready: i === 2 || i === 3, foundAt: null }), hunted = (i: number) => ({ foundAt: i === 3 ? 5 : null });

const SCREENS: Record<string, () => void> = {
  loading: () => ui.setLoading(0.46, 'Growing the leaf skin'),
  home: () => { ui.showHome(); ui.setLobbies(some); },
  'home-empty': () => { ui.showHome(); ui.setLobbies([]); setTimeout(() => click('Host a game'), 30); },
  'home-fail': () => { ui.showHome(); ui.setLobbies(null); ui.setConnection('offline'); },
  'home-host': () => { ui.showHome(); ui.setLobbies(some); click('Host a game'); },
  invite: () => ui.showHome('kfwm'),
  lobby: () => { ui.setRoom(room('lobby', people(4), { nextSeekerId: 'p2' }), 'p0'); chats(); },
  'lobby-rules': () => { ui.setRoom(room('lobby', people(4)), 'p0'); click('Rules'); },
  'lobby-chat': () => { ui.setRoom(room('lobby', people(4)), 'p0'); click('Chat'); chats(); },
  'lobby-alone': () => { ui.setRoom(room('lobby', people(1)), 'p0'); },
  'lobby-guest': () => { ui.setRoom(room('lobby', people(4, (i) => ({ connected: i !== 3 })), { nextSeekerId: 'p2' }), 'p2'); },
  place: () => { hud.remainingMs = 84_000; ui.setRoom(room('hiding', people(5)), 'p0'); ui.setMyBody(null); hud.canDive = true; },
  paint: () => { hud.remainingMs = 61_000; ui.setRoom(room('hiding', people(5)), 'p0'); tools = { ...tools, mode: 'paint' }; ui.setTools(tools); ui.setMyBody(2); chats(); },
  dropper: () => { SCREENS.paint(); click('Pick from scene'); },
  mix: () => { SCREENS.paint(); click('Mix a colour'); },
  look: () => { SCREENS.paint(); click('Look'); },
  hidden: () => { hud.remainingMs = 9_000; ui.setRoom(room('hiding', people(5, (i) => ({ ready: i === 0 || i === 3 }))), 'p0'); ui.setMyBody(3); },
  ladder: () => { SCREENS.paint(); click('Open the scale ladder'); },
  blind: () => { hud.remainingMs = 84_000; ui.setRoom(room('hiding', people(5, ready)), 'p1'); },
  hunt: () => { hud.remainingMs = 203_000; ui.setRoom(room('seeking', people(6, hunted)), 'p1'); hud.canDive = true; ui.scanResult(3, 0); ui.scanResult(1, 2); requestAnimationFrame(() => ui.scanResult(2, 1)); document.querySelectorAll('.toast').forEach((t) => t.remove()); },
  'hunt-hit': () => { SCREENS.hunt(); hud.scanReadyInMs = 13_000; hud.canDive = false; ui.tagFeedback(true, 'Wilhelmina Oduya, +120'); },
  'hunt-miss': () => { SCREENS.hunt(); hud.canDive = false; ui.tagFeedback(false, 'That was scenery'); },
  watch: () => { hud.remainingMs = 154_000; ui.setRoom(room('seeking', people(6, hunted)), 'p0'); ui.setMyBody(2); chats(); },
  found: () => { hud.remainingMs = 54_000; ui.setRoom(room('seeking', people(6, hunted)), 'p3'); ui.setConnection('reconnecting'); },
  reveal: () => { hud.remainingMs = 11_000; const s = room('reveal', people(5, hunted)); ui.setRoom(s, 'p0'); ui.roundSummary({ winner: 'hiders', reason: 'time', gains: { p0: 150, p1: 80, p2: 150, p3: 20, p4: 150 }, state: s }); },
  over: () => { hud.remainingMs = null; ui.setRoom(room('gameover', people(6)), 'p0'); },
  practice: () => { ui.setRoom(null, null, true); },
  menu: () => { SCREENS.paint(); click('Settings and scores'); },
  leave: () => { SCREENS.hunt(); click('Leave'); },
};
const name = q.get('screen') ?? 'home';
if (q.get('z')) { hud.z = Number(q.get('z')); hud.level = Math.floor(hud.z); }
(SCREENS[name] ?? SCREENS.home)();
const live = q.has('live'); let t0 = performance.now();
const loop = (t: number) => { const dt = t - t0; t0 = t; if (live) { hud.z = 5.2 + 5.2 * Math.sin(t / 6000); hud.level = Math.floor(hud.z); if (hud.remainingMs !== null) hud.remainingMs = Math.max(0, hud.remainingMs - dt); hud.scanReadyInMs = Math.max(0, hud.scanReadyInMs - dt); } ui.setHud(hud); requestAnimationFrame(loop); };
requestAnimationFrame(loop);
void document.fonts.ready.then(() => { (window as any).__ready = true; });
(window as any).__screens = Object.keys(SCREENS);
