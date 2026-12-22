import type { Player, RoomState, Settings } from '../../shared/protocol';
import type { Ctx } from './ctx';
import { createStepper, createSwitch } from './controls';
import { add, h, hueColor, rebuild, setText, toggle } from './dom';
import { head, icon } from './icons';

export function token(p: { hue: number }, cls = 'token'): HTMLElement { const t = h('span', { class: cls }, head()); t.style.color = hueColor(p.hue); return t; }
export const inviteUrl = (code: string): string => `${location.origin}${location.pathname}?join=${code}`;
const mins = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

export function createLobby(ctx: Ctx, chat: HTMLElement) {
  const H = ctx.handlers;
  let st: RoomState | null = null, me: Player | undefined, host = false;

  const copy = async (text: string, done: string) => {
    try { await navigator.clipboard.writeText(text); ctx.toast(done, 'good'); } catch { ctx.toast(`Copy it by hand: ${text}`); }
  };
  const share = async () => {
    if (!st) return;
    const url = inviteUrl(st.code);
    if (navigator.share) { try { await navigator.share({ title: 'Zoom Hide', text: `Come and hide in ${st.title}`, url }); } catch (e) { if ((e as Error).name !== 'AbortError') void copy(url, 'Invite link copied'); } } else void copy(url, 'Invite link copied');
  };
  const title = h('h1', { class: 'room-title' }), code = h('strong', { class: 'tag-code' }), vis = h('span', { class: 'tag-note' });
  const tag = h('div', { class: 'tag' }, h('i', { class: 'tag-hole' }),
    h('button', { class: 'tag-main', label: 'Copy the lobby code', on: { click: () => st && copy(st.code, 'Code copied') } }, code, h('span', { class: 'tag-note' }, 'Tap to copy')),
    h('button', { class: 'btn ink', on: { click: share } }, icon('share'), 'Invite'));

  const players = h('ul', { class: 'players' }), nPlayers = h('span', { class: 'count' });
  const auto = h('button', { class: 'chip auto', key: 'auto', on: { click: () => H.onNextSeeker(null) } }, icon('shuffle'), 'Automatic');
  const seekNote = h('p', { class: 'note' });

  const set = (patch: Partial<Settings>) => H.onSettings(patch);
  const S = {
    hideSeconds: createStepper('Time to hide', 30, 300, 30, mins, (v) => set({ hideSeconds: v })),
    seekSeconds: createStepper('Time to search', 60, 600, 30, mins, (v) => set({ seekSeconds: v })),
    rounds: createStepper('Rounds', 1, 10, 1, String, (v) => set({ rounds: v })),
    maxPlayers: createStepper('Most players', 2, 12, 1, String, (v) => set({ maxPlayers: v })),
    missPenalty: createStepper('Cost of a wrong tap', 0, 20, 1, (v) => (v ? `${v} s` : 'None'), (v) => set({ missPenalty: v })),
  };
  const pub = createSwitch('Public lobby', 'Listed for anyone to join', (v) => set({ isPublic: v }));
  const fjs = createSwitch('Found players search too', 'The hunt grows each time', (v) => set({ foundJoinSearch: v }));

  const start = h('button', { class: 'btn primary big', on: { click: () => H.onStart() } }), why = h('p', { class: 'start-why', attrs: { 'aria-live': 'polite' } });
  const unread = h('i', { class: 'dot' });
  const TABS = ['Players', 'Rules', 'Chat'] as const;
  const tabs = TABS.map((t) => h('button', { class: 'seg-btn', attrs: { 'aria-pressed': 'false' }, on: { click: () => tab(t) } }, t, t === 'Chat' ? unread : null));
  const el = h('section', { class: 'screen lobby', label: 'Lobby' },
    h('div', { class: 'sheet' },
      h('header', { class: 'room-head' }, h('div', {}, title, vis), tag),
      h('div', { class: 'seg tabs', attrs: { role: 'group', 'aria-label': 'Lobby sections' } }, ...tabs),
      h('div', { class: 'room-body' },
        h('div', { class: 'pane', attrs: { 'data-tab': 'Players' } }, h('div', { class: 'list-head' }, h('h2', {}, 'Players ', nPlayers), auto), seekNote, players),
        h('div', { class: 'pane', attrs: { 'data-tab': 'Rules' } }, h('h2', { text: 'Rules' }), ...Object.values(S).map((s) => s.el), pub.el, fjs.el),
        h('div', { class: 'pane pane-chat', attrs: { 'data-tab': 'Chat' } }, h('h2', { text: 'Chat' }), h('div', { class: 'chat-slot' }))),
      h('footer', { class: 'room-foot' }, why, start)));
  const slot = el.querySelector('.chat-slot')!;

  function tab(t: string) { el.dataset.tab = t; tabs.forEach((b, i) => b.setAttribute('aria-pressed', String(TABS[i] === t))); if (t === 'Chat') toggle(unread, 'on', false); }
  tab('Players');

  return {
    el, tab,
    enter() { add(slot, chat); },
    note() { if (el.dataset.tab !== 'Chat') toggle(unread, 'on', true); },
    update(state: RoomState, you: string | null) {
      st = state; me = state.players.find((p) => p.id === you); host = !!me && state.hostId === me.id;
      const on = state.players.filter((p) => p.connected), hostName = state.players.find((p) => p.id === state.hostId)?.name ?? 'the host';
      setText(title, state.title); setText(code, state.code); setText(vis, state.settings.isPublic ? 'Public lobby' : 'Private. Only people with the code can join');
      setText(nPlayers, `${state.players.length}/${state.settings.maxPlayers}`);
      const next = state.players.find((p) => p.id === state.nextSeekerId);
      auto.hidden = !host; auto.setAttribute('aria-pressed', String(!next));
      setText(seekNote, next ? `${next.id === you ? 'You search' : `${next.name} searches`} first.` : host ? 'Searching takes turns. Tap an eye to choose who goes first.' : 'Searching takes turns.');
      rebuild(players, JSON.stringify([state.players.map((p) => [p.id, p.name, p.hue, p.connected, p.score]), state.hostId, state.nextSeekerId, you, host]), () => state.players.map((p) =>
        h('li', { class: `player${p.connected ? '' : ' away'}` }, token(p),
          h('span', { class: 'p-name' }, h('b', { text: p.name }), h('small', { text: [p.id === you && 'You', p.id === state.hostId && 'Host', !p.connected && 'Reconnecting'].filter(Boolean).join(', ') })),
          host ? h('button', { class: 'icon-btn seek-pick', key: `s${p.id}`, label: `Make ${p.name} search first`, attrs: { 'aria-pressed': String(p.id === state.nextSeekerId) }, on: { click: () => H.onNextSeeker(p.id === state.nextSeekerId ? null : p.id) } }, icon('eye')) : p.id === state.nextSeekerId ? h('span', { class: 'seek-badge' }, icon('eye'), 'Searches') : null,
          host && p.id !== you ? h('button', { class: 'icon-btn faint', key: `k${p.id}`, label: `Remove ${p.name}`, on: { click: () => ctx.confirm({ title: `Remove ${p.name}?`, body: 'They will be sent back to the home screen.', yes: 'Remove' }, () => H.onKick(p.id)) } }, icon('close')) : null)));
      for (const k of Object.keys(S) as (keyof typeof S)[]) S[k].set(state.settings[k], host);
      pub.set(state.settings.isPublic, host); fjs.set(state.settings.foundJoinSearch, host);
      const ok = on.length >= 2;
      start.hidden = !host; start.disabled = !ok; setText(start, 'Start the game');
      setText(why, host ? (ok ? `${on.length} players ready` : 'You need one more player. Send the invite.') : `Waiting for ${hostName} to start.`);
    },
  };
}
