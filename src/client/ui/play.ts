import { SCAN_COOLDOWN_MS, type Player, type RoomState } from '../../shared/protocol';
import { LEVELS } from '../../shared/levels';
import type { Ctx } from './ctx';
import { h, hueColor, plural, press, rebuild, setText, svg, toggle } from './dom';
import { head, icon, silhouette } from './icons';
import { token } from './lobby';

const TIPS = [
  'Look for edges. Paint matches colour, but shadows give bodies away.',
  'Every wrong tap costs time, so be sure before you tap.',
  'Scan a scale to learn how many are hiding on it.',
  'Small scales look strange. A body in the wrong place looks stranger.',
  'Everyone looks from the same direction. Check the edges of things.',
];
export const hidersOf = (s: RoomState): Player[] => s.players.filter((p) => p.foundAt !== null || p.role === 'hider');

/* ---- searcher, eyes closed ---- */
export function createBlind() {
  const lashes = Array.from({ length: 11 }, (_, i) => { const x = 30 + i * 34, u = (x - 200) / 170, y = 30 + 78 * Math.sqrt(Math.max(0, 1 - u * u * 0.98)), a = u * 0.9, l = 24 - Math.abs(u) * 6; return `M${x.toFixed(1)} ${y.toFixed(1)}l${(Math.sin(a) * l).toFixed(1)} ${(Math.cos(a) * l).toFixed(1)}`; }).join('');
  const lid = svg(`<svg viewBox="0 0 400 150" fill="none" stroke="currentColor" stroke-linecap="round"><path d="M26 34C60 84 124 108 200 108S340 84 374 34" stroke-width="7"/><path d="${lashes}" stroke-width="5"/></svg>`, 'lid');
  const clock = h('div', { class: 'blind-clock', attrs: { role: 'timer' } }), tip = h('p', { class: 'blind-tip' });
  const heads = h('div', { class: 'heads' }), n = h('p', { class: 'blind-n', attrs: { 'aria-live': 'polite' } });
  const el = h('section', { class: 'screen blind', label: 'Eyes closed' }, lid, h('h1', { text: 'Eyes closed' }), clock, heads, n, tip);
  let timer = 0, i = 0;
  return {
    el, clock,
    enter() { i = 0; setText(tip, TIPS[0]); clearInterval(timer); timer = window.setInterval(() => { i = (i + 1) % TIPS.length; setText(tip, TIPS[i]); }, 7000); },
    exit() { clearInterval(timer); },
    update(s: RoomState) {
      const hs = hidersOf(s), r = hs.filter((p) => p.ready).length;
      rebuild(heads, hs.map((p) => `${p.id}${p.ready}`).join(), () => hs.map((p) => { const t = token(p); toggle(t, 'off', !p.ready); return t; }));
      setText(n, r === hs.length && r ? 'Everyone is hidden' : `${r} of ${hs.length} hidden`);
    },
  };
}

/* ---- searching ---- */
export function createHunt(ctx: Ctx) {
  const sweep = h('i', { class: 'scan-fill' }), label = h('span', { class: 'scan-label' }), sub = h('small', { class: 'scan-sub' });
  const scan = h('button', { class: 'btn scan', on: { click: () => ctx.handlers.onScan() } }, sweep, icon('scan'), h('span', { class: 'scan-text' }, label, sub));
  const reticle = svg('<svg viewBox="0 0 80 80" fill="none" stroke="currentColor" stroke-width="1.500"><path d="M4 20V4h16M60 4h16v16M76 60v16H60M20 76H4V60M40 34v12M34 40h12"/></svg>', 'reticle');
  const el = h('div', { class: 'hunt' }, scan);
  let lastS = -1, lastF = -1, level = -1;
  return {
    el, reticle,
    hud(ms: number, lv: number) {
      const s = Math.ceil(ms / 1000);
      if (s !== lastS) { lastS = s; scan.disabled = s > 0; setText(sub, s > 0 ? `Ready in ${s} s` : 'How many hide here?'); toggle(scan, 'cool', s > 0); }
      const f = Math.round(Math.min(1, ms / SCAN_COOLDOWN_MS) * 500) / 500;
      if (f !== lastF) { lastF = f; sweep.style.transform = `scaleX(${f})`; }
      if (lv !== level) { level = lv; setText(label, 'Scan this scale'); scan.setAttribute('aria-label', `Scan ${LEVELS[lv]?.name ?? 'this scale'} for hiders`); }
    },
  };
}

/* ---- watching: hidden, found, spectating ---- */
export function createWatch(ctx: Ctx) {
  let follow: string | null | undefined;
  const title = h('b'), sub = h('span'), seg = h('div', { class: 'seg', attrs: { role: 'group', 'aria-label': 'Camera' } });
  const alive = h('ul', { class: 'alive', label: 'Hiders' });
  const el = h('div', { class: 'watch' }, h('div', { class: 'watch-say', attrs: { 'aria-live': 'polite' } }, title, sub), alive, seg);
  const go = (id: string | null) => { follow = id; ctx.handlers.onSpectate(id); mark(); };
  const mark = () => seg.querySelectorAll('button').forEach((b) => press(b, b.dataset.fk === `w${follow ?? ''}`));
  return {
    el, enter() { follow = undefined; },
    update(s: RoomState, me: Player | undefined) {
      const seekers = s.players.filter((p) => p.role === 'seeker' && p.connected);
      if (follow === undefined) follow = null;
      if (follow && !seekers.some((p) => p.id === follow)) go(null);
      const waiting = s.phase === 'hiding';
      setText(title, waiting ? 'Hiders are hiding' : me?.role === 'hider' && me.foundAt === null ? "You're hidden" : me?.foundAt ? 'You were found' : "You're watching");
      setText(sub, waiting ? 'You join in the next round.' : me?.role === 'hider' && me.foundAt === null ? 'Sit tight. Watch the search, or look around.' : me?.foundAt ? 'See who lasts the longest.' : 'You join in the next round.');
      rebuild(seg, seekers.map((p) => p.id + p.name).join() || '-', () => [
        ...seekers.map((p) => h('button', { class: 'seg-btn', key: `w${p.id}`, on: { click: () => go(p.id) } }, icon('eye'), h('span', { class: 'clip', text: `Watch ${p.name}` }))),
        h('button', { class: 'seg-btn', key: 'w', on: { click: () => go(null) } }, icon('look'), 'Look around')]);
      mark();
      const hs = hidersOf(s).sort((a, b) => (a.foundAt ?? 0) - (b.foundAt ?? 0));
      rebuild(alive, JSON.stringify(hs.map((p) => [p.id, p.name, p.foundAt])), () => hs.map((p) => h('li', { class: p.foundAt ? 'gone' : '' }, token(p), h('span', { text: p.name }), p.foundAt ? h('small', { text: 'Found' }) : null)));
    },
  };
}

/* ---- round summary ---- */
export interface Summary { winner: 'seeker' | 'hiders'; reason: string; gains: Record<string, number> }
const REASON: Record<string, string> = { allFound: 'Every hider was found.', time: 'Time ran out before everyone was found.', left: 'Not enough players were left.' };
export function createReveal() {
  const title = h('h1'), why = h('p', { class: 'note' }), list = h('ul', { class: 'gains' }), next = h('p', { class: 'next' });
  const el = h('section', { class: 'reveal sheet', label: 'Round result' }, h('div', { class: 'reveal-head' }, title, why), list, next);
  return {
    el,
    hud(ms: number | null, last: boolean) { const s = ms === null ? '' : `${last ? 'Final scores' : 'Next round'} in ${Math.max(0, Math.ceil(ms / 1000))} s`; setText(next, s); },
    update(s: RoomState, sum: Summary | null, you: string | null) {
      setText(title, sum ? (sum.winner === 'seeker' ? 'Searcher wins' : 'Hiders win') : 'Round over');
      setText(why, sum ? REASON[sum.reason] ?? sum.reason : 'Here is where everyone was hiding.');
      const g = (id: string) => sum?.gains[id] ?? 0;
      const ps = [...s.players].sort((a, b) => g(b.id) - g(a.id) || b.score - a.score);
      rebuild(list, JSON.stringify([ps.map((p) => [p.id, p.name, p.score, p.role, p.foundAt, g(p.id)]), you]), () => ps.map((p) =>
        h('li', { class: p.id === you ? 'you' : '' }, token(p), h('span', { class: 'p-name' }, h('b', { text: p.name }), h('small', { text: p.id === s.seekerId ? 'Searched' : p.foundAt ? 'Found' : p.role === 'spectator' ? 'Watched' : 'Never found' })), h('b', { class: g(p.id) > 0 ? 'gain up' : 'gain', text: String(g(p.id)) }), h('span', { class: 'total', text: String(p.score), label: `${p.score} in total` }))));
    },
  };
}

/* ---- game over ---- */
export function createGameOver(ctx: Ctx) {
  const title = h('h1'), podium = h('ol', { class: 'podium' }), rest = h('ul', { class: 'gains' });
  const again = h('button', { class: 'btn primary big', text: 'Play again', on: { click: () => ctx.handlers.onStart() } });
  const back = h('button', { class: 'btn quiet', text: 'Back to the lobby', on: { click: () => ctx.handlers.onEndGame?.() } });
  const wait = h('p', { class: 'note' });
  const el = h('section', { class: 'screen over', label: 'Final scores' }, h('div', { class: 'sheet' }, title, podium, rest, h('footer', { class: 'room-foot' }, wait, again, back)));
  return {
    el,
    update(s: RoomState, you: string | null) {
      const ps = [...s.players].sort((a, b) => b.score - a.score), top = ps[0], tie = ps.filter((p) => p.score === top?.score);
      setText(title, !top ? 'Game over' : tie.length > 1 ? "It's a tie" : top.id === you ? 'You win' : `${top.name} wins`);
      const place = (p: Player) => ps.findIndex((q) => q.score === p.score) + 1;
      rebuild(podium, JSON.stringify([ps.slice(0, 3).map((p) => [p.id, p.name, p.score]), you]), () => ps.slice(0, 3).map((p, i) => {
        const f = silhouette(['starfish', 'stand', 'sit'][i], 0); f.style.color = hueColor(p.hue);
        return h('li', { class: `p${i + 1}` }, f, h('div', { class: 'step' }, h('b', { class: 'step-n', text: String(place(p)), label: `Place ${place(p)}` }), h('span', { class: 'clip', text: p.name }), h('small', { text: `${p.score}` })));
      }));
      rebuild(rest, JSON.stringify(ps.slice(3).map((p) => [p.id, p.name, p.score])), () => ps.slice(3).map((p) => h('li', {}, h('span', { class: 'rank', text: String(place(p)) }), token(p), h('span', { class: 'p-name' }, h('b', { text: p.name })), h('span', { class: 'total', text: String(p.score) }))));
      const host = s.hostId === you, on = s.players.filter((p) => p.connected).length;
      again.hidden = !host; again.disabled = on < 2; back.hidden = !host || !ctx.handlers.onEndGame;
      setText(wait, host ? (on < 2 ? 'You need one more player to go again.' : '') : `Waiting for ${s.players.find((p) => p.id === s.hostId)?.name ?? 'the host'} to go again.`);
    },
  };
}

/** Row of blank heads under the clock: white while hidden, coloured once found. */
export function createLeft() {
  const row = h('div', { class: 'heads left-row' }), n = h('span', { class: 'left-n' });
  const el = h('div', { class: 'left' }, row, n);
  return { el, update(s: RoomState) {
    const hs = hidersOf(s), left = hs.filter((p) => p.foundAt === null).length;
    setText(n, `${left} left`); el.setAttribute('aria-label', `${plural(left, 'hider')} left`);
    rebuild(row, hs.map((p) => `${p.id}${p.foundAt}`).join(), () => hs.map((p) => { const t = h('span', { class: `token${p.foundAt ? '' : ' blank'}` }, head()); if (p.foundAt) t.style.color = hueColor(p.hue); return t; }));
  } };
}
