import '@fontsource-variable/anybody/standard.css';
import './style.css';
import { LEVELS, LEVEL_COUNT, formatLength, realWidth } from '../../shared/levels';
import type { RoomState } from '../../shared/protocol';
import type { HudFrame, UI, UIHandlers, UIOptions } from './types';
import { createChat } from './chat';
import type { Ctx } from './ctx';
import { createDock } from './dock';
import { add, clamp, fmtClock, h, hueColor, press, rebuild, replay, setText, toggle } from './dom';
import { cleanCode, createHome, wordmark } from './home';
import { icon } from './icons';
import { createLadder } from './ladder';
import { createLobby, token } from './lobby';
import { createBlind, createGameOver, createHunt, createLeft, createReveal, createWatch, hidersOf, type Summary } from './play';
import { getPrefs, savePrefs } from './prefs';

export { getPrefs } from './prefs';
export type { Prefs } from './prefs';

type Screen = 'none' | 'home' | 'lobby' | 'hide' | 'practice' | 'blind' | 'hunt' | 'watch' | 'reveal' | 'over';

export function createUI(root: HTMLElement, handlers: UIHandlers, options: UIOptions = {}): UI {
  /* page basics the game needs on phones: full bleed and no accidental page zoom */
  let vp = document.querySelector<HTMLMetaElement>('meta[name=viewport]');
  if (!vp) { vp = document.createElement('meta'); vp.name = 'viewport'; add(document.head, vp); }
  vp.content = 'width=device-width, initial-scale=1, viewport-fit=cover, interactive-widget=resizes-visual';
  for (const g of ['gesturestart', 'gesturechange']) document.addEventListener(g, (e) => e.preventDefault(), { passive: false });

  const ui = h('div', { class: 'zh' });
  ui.dataset.screen = 'none';
  const typing = (e: KeyboardEvent) => { const t = e.target as HTMLElement; if (t.closest('input, [role=slider], dialog')) e.stopPropagation(); };
  ui.addEventListener('keydown', typing); ui.addEventListener('keyup', typing);
  const vv = window.visualViewport;
  const kb = () => { if (vv) ui.style.setProperty('--kb', `${Math.max(0, Math.round(innerHeight - vv.height - vv.offsetTop))}px`); };
  vv?.addEventListener('resize', kb); vv?.addEventListener('scroll', kb);

  /* ---- toasts and dialogs ---- */
  const toasts = h('div', { class: 'toasts', attrs: { role: 'status', 'aria-live': 'polite' } });
  const toast: UI['toast'] = (text, kind = 'info') => {
    const t = h('div', { class: `toast ${kind}` }, kind === 'good' ? icon('check') : null, h('span', { text }));
    add(toasts, t); while (toasts.childElementCount > 3) toasts.firstElementChild!.remove();
    setTimeout(() => { t.classList.add('bye'); setTimeout(() => t.remove(), 250); }, 3200 + text.length * 30);
  };
  const confirm: Ctx['confirm'] = (o, then) => {
    const d = h('dialog', { class: 'dlg' }, h('h2', { text: o.title }), h('p', { text: o.body }),
      h('div', { class: 'dlg-row' }, h('button', { class: 'btn', text: o.no ?? 'Cancel', on: { click: () => d.close() } }), h('button', { class: 'btn primary', text: o.yes, on: { click: () => { d.close(); then(); } } })));
    d.addEventListener('close', () => d.remove());
    d.addEventListener('click', (e) => { if (e.target === d) d.close(); });
    add(ui, d); d.showModal();
  };
  const ctx: Ctx = { handlers, options, toast, confirm };

  /* ---- state ---- */
  let screen: Screen = 'none', state: RoomState | null = null, you: string | null = null, summary: Summary | null = null, round = -1, prevPhase = '';
  const prefs = getPrefs(); let muted = prefs.muted;

  const chat = createChat((t) => handlers.onChat(t));
  const home = createHome(ctx), lobby = createLobby(ctx, chat.el), dock = createDock(ctx), blind = createBlind(), hunt = createHunt(ctx);
  const watch = createWatch(ctx), reveal = createReveal(), over = createGameOver(ctx), left = createLeft();
  const ladder = createLadder((l) => handlers.onDive(l));

  /* ---- top bar ---- */
  const leave = () => confirm(state ? { title: 'Leave this game?', body: state.phase === 'lobby' ? 'You can come back with the code.' : 'Your score stays if you rejoin with the code.', yes: 'Leave', no: 'Stay' } : { title: 'Stop practising?', body: 'Your painted body will not be saved.', yes: 'Stop', no: 'Keep going' }, () => handlers.onLeave());
  const leaveBtn = h('button', { class: 'icon-btn hud-btn', label: 'Leave', title: 'Leave', on: { click: leave } }, icon('leave'));
  const unread = h('i', { class: 'dot' });
  const chatBtn = h('button', { class: 'icon-btn hud-btn chat-btn', label: 'Chat', title: 'Chat', attrs: { 'aria-expanded': 'false' }, on: { click: () => openChat(!chatPop.classList.contains('on')) } }, icon('chat'), unread);
  const muteBtn = h('button', { class: 'icon-btn hud-btn', on: { click: () => setMuted(!muted) } });
  const menuBtn = h('button', { class: 'icon-btn hud-btn', label: 'Settings and scores', title: 'Settings and scores', on: { click: () => openMenu() } }, icon('gear'));
  const clock = h('div', { class: 'clock', attrs: { role: 'timer' } }), sub = h('div', { class: 'clock-sub' });
  const penalty = h('div', { class: 'penalty', attrs: { 'aria-hidden': 'true' } });
  const centre = h('div', { class: 'centre' }, clock, sub, left.el, penalty);
  const conn = h('div', { class: 'conn', attrs: { role: 'status' } });
  const top = h('div', { class: 'top' }, h('div', { class: 'top-side' }, leaveBtn, chatBtn), centre, h('div', { class: 'top-side end' }, muteBtn, menuBtn));
  function setMuted(m: boolean) { muted = m; savePrefs({ muted: m }); drawMute(); handlers.onMute(m); }
  function drawMute() { muteBtn.replaceChildren(icon(muted ? 'mute' : 'sound')); const l = muted ? 'Turn sound on' : 'Turn sound off'; muteBtn.setAttribute('aria-label', l); muteBtn.title = l; }
  drawMute();

  /* ---- chat in game ---- */
  const chatPop = h('div', { class: 'chat-pop', attrs: { role: 'dialog', 'aria-label': 'Chat' } });
  chatPop.addEventListener('keydown', (e) => { if (e.key === 'Escape') { openChat(false); chatBtn.focus(); } });
  const lines = h('div', { class: 'chat-lines', attrs: { 'aria-hidden': 'true' } });
  function openChat(on: boolean) {
    toggle(chatPop, 'on', on); chatBtn.setAttribute('aria-expanded', String(on));
    if (on) { add(chatPop, chat.el); toggle(unread, 'on', false); lines.replaceChildren(); chat.focus(); }
  }

  /* ---- menu ---- */
  let quality = prefs.quality ?? options.quality ?? null;
  function openMenu() {
    const d = h('dialog', { class: 'dlg menu' });
    const q = h('div', { class: 'seg' }, ...(['Low', 'Medium', 'High'] as const).map((t, i) => {
      const b = h('button', { class: 'seg-btn', text: t, on: { click: () => { if (i === quality) return; quality = i as 0 | 1 | 2; savePrefs({ quality }); q.querySelectorAll('button').forEach((x, j) => press(x, j === i)); handlers.onQuality(quality); } } });
      press(b, i === quality); return b;
    }));
    const s = h('button', { class: 'setting switch', attrs: { role: 'switch', 'aria-checked': String(!muted) }, on: { click: () => { setMuted(!muted); s.setAttribute('aria-checked', String(!muted)); on.textContent = muted ? 'Off' : 'On'; } } });
    const on = h('span', { class: 'switch-state', text: muted ? 'Off' : 'On' });
    add(s, h('span', { class: 'setting-label', text: 'Sound' }), on, h('i', { class: 'knob' }));
    add(d, h('div', { class: 'sheet-head' }, h('h2', { text: 'Settings' }), h('button', { class: 'icon-btn', label: 'Close', on: { click: () => d.close() } }, icon('close'))),
      s, h('div', { class: 'setting stack' }, h('span', { class: 'setting-label' }, 'Picture quality', h('small', { text: 'Changing this reloads the game' })), q));
    if (state) {
      const ps = [...state.players].sort((a, b) => b.score - a.score);
      add(d, h('h2', { text: `Scores, round ${Math.max(1, state.round)} of ${state.settings.rounds}` }),
        h('ul', { class: 'gains' }, ...ps.map((p) => h('li', { class: p.id === you ? 'you' : '' }, token(p), h('span', { class: 'p-name' }, h('b', { text: p.name }), h('small', { text: p.connected ? (p.role === 'seeker' && state!.phase !== 'lobby' ? 'Searching' : '') : 'Reconnecting' })), h('span', { class: 'total', text: String(p.score) })))));
      if (state.hostId === you && handlers.onEndGame && !['lobby', 'gameover'].includes(state.phase)) add(d, h('button', { class: 'btn', text: 'End the game for everyone', on: { click: () => { d.close(); confirm({ title: 'End the game?', body: 'Everyone goes back to the lobby.', yes: 'End game' }, () => handlers.onEndGame!()); } } }));
    }
    d.addEventListener('close', () => d.remove()); d.addEventListener('click', (e) => { if (e.target === d) d.close(); });
    add(ui, d); d.showModal();
  }

  /* ---- dive + feedback ---- */
  const diveTo = h('b'), diveBtn = h('button', { class: 'dive', attrs: { tabindex: -1 }, on: { click: () => handlers.onDive(Math.min(LEVEL_COUNT - 1, hudLevel + 1)) } }, icon('dive'), h('span', {}, 'Dive into ', diveTo));
  const stampBig = h('b'), stampSmall = h('span'), stamp = h('div', { class: 'stamp', attrs: { role: 'status', 'aria-live': 'assertive' } }, h('i', { class: 'ring' }), stampBig, stampSmall);
  const bottom = h('div', { class: 'bottom' }, dock.hintEl, diveBtn, dock.el, hunt.el, watch.el, reveal.el);
  const huntHint = h('p', { class: 'hint hunt-hint' });

  /* ---- loading ---- */
  const loadNum = h('strong', { class: 'load-num' }), loadLabel = h('p', { attrs: { role: 'status' } }), loadBar = h('i');
  const loading = h('section', { class: 'loading', label: 'Loading' }, wordmark(), h('div', { class: 'load-read' }, loadNum, loadLabel), h('div', { class: 'load-rail', attrs: { role: 'progressbar', 'aria-valuemin': 0, 'aria-valuemax': 100 } }, loadBar, ...LEVELS.map(() => h('b'))));
  const loadRail = loading.lastElementChild!;
  loading.hidden = true;

  add(ui, hunt.reticle, ladder.el, lines, huntHint, bottom, home.el, lobby.el, blind.el, over.el, top, conn, chatPop, stamp, toasts, loading);
  add(root, ui);
  if (muted) queueMicrotask(() => handlers.onMute(true));

  function go(next: Screen) {
    if (next === screen) return;
    if (screen === 'home') home.exit(); if (screen === 'blind') blind.exit();
    screen = next; ui.dataset.screen = next; ladder.close(); openChat(false);
    if (next === 'lobby') lobby.enter();
    if (next === 'hide' || next === 'practice') dock.enter(next === 'practice'); else dock.hintEl.classList.remove('on');
    if (next === 'blind') blind.enter(); if (next === 'watch') watch.enter();
    if (next === 'hunt') {
      const c = state?.settings.missPenalty ?? 0;
      setText(huntHint, `Tap a body to catch it.${c ? `\nA wrong tap costs ${c} seconds.` : ''}`); replay(huntHint, 'on', 6500);
    }
  }

  function render() {
    if (!state) return;
    const me = state.players.find((p) => p.id === you), ph = state.phase;
    if (state.round !== round || (ph === 'hiding' && prevPhase !== 'hiding')) { round = state.round; ladder.clearBadges(); if (ph !== 'reveal') summary = null; }
    prevPhase = ph;
    go(ph === 'lobby' ? 'lobby' : ph === 'gameover' ? 'over' : ph === 'reveal' ? 'reveal' : ph === 'hiding' ? (me?.role === 'hider' ? 'hide' : me?.role === 'seeker' ? 'blind' : 'watch') : me?.role === 'seeker' ? 'hunt' : 'watch');
    toggle(ui, 'counting', ph === 'hiding' || ph === 'seeking');
    setText(sub, ph === 'hiding' ? `to hide, round ${state.round} of ${state.settings.rounds}` : ph === 'seeking' ? (me?.role === 'seeker' ? 'to find them' : me?.role === 'hider' && me.foundAt === null ? 'to survive' : 'left to search') : `Round ${state.round} of ${state.settings.rounds}`);
    if (ph === 'lobby') lobby.update(state, you);
    if (ph === 'hiding') { blind.update(state); dock.setReady(!!me?.ready, hidersOf(state).filter((p) => !p.ready).length); }
    left.update(state);
    if (screen === 'watch') watch.update(state, me);
    if (ph === 'reveal') reveal.update(state, summary, you);
    if (ph === 'gameover') over.update(state, you);
  }

  /* ---- per frame ---- */
  let hudLevel = 0, lastClock = '', lastDive = false, lastDiveLevel = -1, lastLow = false;
  function setHud(f: HudFrame) {
    ladder.update(f.z, f.level); hudLevel = f.level;
    const c = f.remainingMs === null ? '' : fmtClock(f.remainingMs);
    if (c !== lastClock) {
      lastClock = c; setText(clock, c); setText(blind.clock, c);
      const low = f.remainingMs !== null && f.remainingMs <= 10_500 && (screen === 'hide' || screen === 'hunt' || screen === 'watch' || screen === 'blind');
      if (low !== lastLow) { lastLow = low; toggle(ui, 'low', low); }
      if (screen === 'reveal' && state) reveal.hud(f.remainingMs, state.round >= state.settings.rounds);
    }
    const dive = f.canDive && f.level < LEVEL_COUNT - 1;
    if (f.level !== lastDiveLevel) { lastDiveLevel = f.level; setText(diveTo, LEVELS[Math.min(LEVEL_COUNT - 1, f.level + 1)].name.replace(/^(The|A) /, (m) => m.toLowerCase())); }
    if (dive !== lastDive) { lastDive = dive; toggle(diveBtn, 'on', dive); diveBtn.tabIndex = dive ? 0 : -1; }
    if (screen === 'hunt') hunt.hud(f.scanReadyInMs, f.level);
  }

  return {
    setLoading(p, label) {
      p = clamp(p, 0, 1);
      if (p >= 1) { loading.classList.add('gone'); setTimeout(() => { if (loading.classList.contains('gone')) loading.hidden = true; }, 500); return; }
      loading.hidden = false; loading.classList.remove('gone');
      setText(loadNum, formatLength(realWidth(p * 10))); setText(loadLabel, label); loadBar.style.transform = `scaleX(${p})`; loadRail.setAttribute('aria-valuenow', String(Math.round(p * 100)));
    },
    showHome(code) { state = null; you = null; summary = null; round = -1; prevPhase = ''; chat.clear(); left.el.hidden = true; toggle(ui, 'counting', false); go('home'); home.enter(code && cleanCode(code)); },
    setLobbies: (l) => home.setLobbies(l),
    setConnection(s) { conn.dataset.s = s; setText(conn, s === 'reconnecting' ? 'Reconnecting…' : s === 'offline' ? 'Offline. Check your connection' : ''); },
    setRoom(s, id, practice) {
      state = s; you = id;
      left.el.hidden = !s || (s.phase !== 'seeking');
      if (s) return render();
      if (practice) { toggle(ui, 'counting', false); setText(sub, 'Practice'); dock.setReady(false, 0); go('practice'); }
    },
    setTools: (t) => dock.setTools(t),
    setHud, toast,
    addChat(name, hue, text) {
      chat.add(name, hue, text);
      if (screen === 'lobby') return lobby.note();
      if (chatPop.classList.contains('on')) return;
      toggle(unread, 'on', true);
      const who = h('b', { text: name }); who.style.color = hueColor(hue);
      const l = h('p', {}, who, ' ', text); add(lines, l); while (lines.childElementCount > 3) lines.firstElementChild!.remove();
      setTimeout(() => l.remove(), 6000);
    },
    tagFeedback(hit, text) {
      setText(stampBig, hit ? 'Found' : 'Nobody there'); setText(stampSmall, text); toggle(stamp, 'hit', hit); replay(stamp, 'on', hit ? 1700 : 1100);
      if (!hit) { const c = state?.settings.missPenalty; if (c) { setText(penalty, `−${c} s`); replay(ui, 'miss', 900); } }
    },
    scanResult(level, count) { ladder.badge(level, String(count)); toast(count ? `${count} hiding in ${LEVELS[level].name.toLowerCase()}` : `Nobody in ${LEVELS[level].name.toLowerCase()}`, count ? 'good' : 'info'); },
    roundSummary(o) { summary = { winner: o.winner, reason: o.reason, gains: o.gains }; if (state?.phase === 'reveal') reveal.update(state, summary, you); else reveal.update(o.state, summary, you); },
    setMyBody(level) { ladder.setMine(level); dock.setPlaced(level !== null); },
  };
}
