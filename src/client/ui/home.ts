import { DEFAULT_SETTINGS, type LobbySummary } from '../../shared/protocol';
import type { Ctx } from './ctx';
import { createSwitch } from './controls';
import { add, h, plural, rebuild, setText } from './dom';
import { icon } from './icons';
import { getPrefs, savePrefs } from './prefs';

/** ZOOM, with "hide" tucked inside the last O. */
export function wordmark(tag: 'h1' | 'div' = 'div'): HTMLElement {
  const m = h(tag, { class: 'wordmark', attrs: tag === 'h1' ? {} : { role: 'img' }, label: 'Zoom Hide' });
  for (const c of ['Z', 'O']) add(m, h('span', { text: c, attrs: { 'aria-hidden': 'true' } }));
  add(m, h('span', { class: 'lens', attrs: { 'aria-hidden': 'true' } }, 'O', h('b', { text: 'hide' })), h('span', { text: 'M', attrs: { 'aria-hidden': 'true' } }));
  return m;
}

export const cleanCode = (s: string): string => (/[?&]join=(\w+)/i.exec(s)?.[1] ?? s).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);

export function createHome(ctx: Ctx) {
  const H = ctx.handlers;
  let lobbies: LobbySummary[] | null | undefined, invite = '', timer = 0;

  const nameErr = h('p', { class: 'field-err', id: 'zh-name-err', attrs: { role: 'alert' } });
  const name = h('input', { class: 'field', id: 'zh-name', attrs: { maxlength: 16, placeholder: 'What should we call you?', autocomplete: 'nickname', spellcheck: 'false', enterkeyhint: 'done', 'aria-describedby': 'zh-name-err' }, on: {
    input: () => { savePrefs({ name: name.value.trim() }); setText(nameErr, ''); },
    keydown: (e: KeyboardEvent) => { if (e.key === 'Enter') { if (invite) join(invite); else name.blur(); } },
  } });
  const needName = (): string | null => {
    const n = name.value.trim().slice(0, 16);
    if (n) return n;
    setText(nameErr, 'Add your name first.'); name.focus(); return null;
  };
  const join = (code: string) => { const n = needName(); if (n) H.onJoin(code, n); };

  /* invite */
  const inviteBtn = h('button', { class: 'btn primary big', on: { click: () => join(invite) } });
  const inviteBox = h('div', { class: 'invite' }, inviteBtn, h('button', { class: 'btn quiet', text: 'Do something else', on: { click: () => { setInvite(''); refresh(); } } }));

  /* host */
  const title = h('input', { class: 'field', id: 'zh-title', attrs: { maxlength: 28, autocomplete: 'off', enterkeyhint: 'done' } });
  let isPublic = DEFAULT_SETTINGS.isPublic;
  const pub = createSwitch('List it publicly', 'Anyone can find and join it', (v) => { isPublic = v; });
  pub.set(isPublic);
  const create = () => { const n = needName(); if (n) H.onHost({ name: n, title: title.value.trim() || autoTitle(n), settings: { isPublic } }); };
  title.addEventListener('keydown', (e) => { if (e.key === 'Enter') create(); });
  const autoTitle = (n: string) => `${n}${/s$/i.test(n) ? "'" : "'s"} forest`;
  const hostForm = h('div', { class: 'host-form' },
    h('div', { class: 'sheet-head' }, h('button', { class: 'icon-btn', label: 'Back', on: { click: () => show('main') } }, icon('back')), h('h2', { text: 'Host a game' })),
    h('label', { class: 'lbl', text: 'Lobby name', attrs: { for: 'zh-title' } }), title, pub.el,
    h('p', { class: 'note', text: 'You can change times, rounds and rules in the lobby.' }),
    h('button', { class: 'btn primary big', text: 'Open the lobby', on: { click: create } }));

  /* join by code */
  const code = h('input', { class: 'field code-in', id: 'zh-code', label: 'Lobby code', attrs: { placeholder: 'Lobby code', autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', enterkeyhint: 'go' }, on: {
    input: () => { const c = cleanCode(code.value); if (c !== code.value) code.value = c; codeBtn.disabled = c.length !== 4; },
    keydown: (e: KeyboardEvent) => { if (e.key === 'Enter' && code.value.length === 4) join(code.value); },
  } });
  const codeBtn = h('button', { class: 'btn', text: 'Join', disabled: true, on: { click: () => join(cleanCode(code.value)) } });

  /* lobby list */
  const list = h('div', { class: 'lobbies', attrs: { 'aria-live': 'polite' } });
  const count = h('span', { class: 'count' });
  const spin = h('button', { class: 'icon-btn', label: 'Refresh lobbies', on: { click: () => refresh() } }, icon('refresh'));
  const refresh = () => H.onRefreshLobbies();
  const rows = () => {
    setText(count, lobbies?.length ? String(lobbies.length) : '');
    rebuild(list, JSON.stringify(lobbies ?? (lobbies === null ? 'fail' : 'wait')), () => {
      if (lobbies === undefined) return [h('p', { class: 'note', text: 'Looking for open lobbies…' })];
      if (lobbies === null) return [h('p', { class: 'note', text: 'Could not load the lobby list.' }), h('button', { class: 'btn small', text: 'Try again', on: { click: refresh } })];
      if (!lobbies.length) return [h('p', { class: 'note', text: 'No open lobbies right now. Host one and share the code.' })];
      return lobbies.map((l) => {
        const full = l.players >= l.maxPlayers;
        const status = l.phase === 'lobby' ? 'Waiting to start' : l.phase === 'gameover' ? 'Between games' : `Playing round ${l.round} of ${l.rounds}`;
        return h('button', { class: 'lobby-row', key: l.code, disabled: full, on: { click: () => join(l.code) } },
          h('span', { class: 'lobby-title', text: l.title }), h('span', { class: 'lobby-sub', text: `${l.host} hosts. ${status}` }),
          h('span', { class: 'lobby-n', text: `${l.players}/${l.maxPlayers}`, label: `${plural(l.players, 'player')} of ${l.maxPlayers}` }), h('span', { class: 'lobby-go', text: full ? 'Full' : 'Join' }));
      });
    });
  };

  const actions = h('div', { class: 'home-actions' },
    h('button', { class: 'btn primary big', text: 'Host a game', on: { click: () => { const n = needName(); if (n) { title.value = autoTitle(n); show('host'); } } } }),
    h('div', { class: 'code-row' }, code, codeBtn),
    h('div', { class: 'list-head' }, h('h2', {}, 'Open lobbies ', count), spin), list,
    h('button', { class: 'btn quiet practice', on: { click: () => H.onPractice() } }, 'Practice alone', icon('dive')));
  const main = h('div', { class: 'home-main' }, h('label', { class: 'lbl', text: 'Your name', attrs: { for: 'zh-name' } }), name, nameErr, inviteBox, actions);
  const sheet = h('div', { class: 'sheet' }, main, hostForm);
  const el = h('section', { class: 'screen home', label: 'Home' },
    h('header', { class: 'home-head' }, wordmark('h1'), h('p', { text: 'Hide anywhere from a forest to a nucleus. Paint yourself to match.' })), sheet);

  function show(v: 'main' | 'host') { el.dataset.view = v; sheet.scrollTop = 0; if (v === 'host') title.focus(); }
  function setInvite(c: string) { invite = c; el.classList.toggle('invited', !!c); setText(inviteBtn, `Join game ${c}`); }
  return {
    el,
    enter(prefill?: string) {
      name.value = getPrefs().name; setInvite(prefill ? cleanCode(prefill) : ''); show('main'); setText(nameErr, ''); lobbies = undefined; rows(); refresh();
      clearInterval(timer); timer = window.setInterval(() => { if (!document.hidden && !invite) refresh(); }, 5000);
    },
    exit() { clearInterval(timer); },
    setLobbies(l: LobbySummary[] | null) { lobbies = l; rows(); },
  };
}
