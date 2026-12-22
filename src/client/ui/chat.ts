import { add, h, hueColor } from './dom';
import { icon } from './icons';

export function createChat(send: (t: string) => void) {
  const empty = h('p', { class: 'note chat-empty', text: 'Say hello. No giving away hiding places.' });
  const log = h('div', { class: 'chat-log', attrs: { role: 'log', 'aria-live': 'polite', tabindex: 0 }, label: 'Messages' }, empty);
  const input = h('input', { class: 'field', label: 'Message', attrs: { maxlength: 140, placeholder: 'Message', autocomplete: 'off', enterkeyhint: 'send' } });
  const el = h('form', { class: 'chat' }, log, h('div', { class: 'chat-row' }, input, h('button', { class: 'icon-btn solid', type: 'submit', label: 'Send message' }, icon('send'))));
  el.addEventListener('submit', (e) => { e.preventDefault(); const t = input.value.trim(); if (t) { send(t.slice(0, 140)); input.value = ''; } });
  return {
    el,
    add(name: string, hue: number, text: string) {
      empty.remove();
      const who = h('b', { text: name }); who.style.color = hueColor(hue);
      const stick = log.scrollHeight - log.scrollTop - log.clientHeight < 60;
      add(log, h('p', { class: 'msg' }, who, ' ', h('span', { text })));
      while (log.childElementCount > 80) log.firstElementChild!.remove();
      if (stick) log.scrollTop = log.scrollHeight;
    },
    clear() { log.replaceChildren(empty); },
    focus() { input.focus(); log.scrollTop = log.scrollHeight; },
  };
}
