import { LEVELS, formatLength, realWidth } from '../../shared/levels';
import { add, h, setText, svg, toggle } from './dom';
import { icon } from './icons';

const N = LEVELS.length - 1;
const END = 10.35; // a little past the nucleus

/** Minor marks sit at true powers of ten, so the ruler visibly crowds where the scale plunges. */
function decades(): string {
  const out: string[] = [];
  for (let e = 2; e >= -13; e--) {
    const w = 10 ** e;
    for (let i = 0; i < N; i++) {
      const a = Math.log(LEVELS[i].width), b = Math.log(LEVELS[i + 1].width), f = (a - Math.log(w)) / (a - b);
      if (f > 0.04 && f < 0.96) out.push(`<path d="M0 ${((i + f) * 100).toFixed(1)}H1"/>`);
    }
  }
  return out.join('');
}

export interface Ladder {
  el: HTMLElement; update(z: number, level: number): void; badge(level: number, text: string | null): void; clearBadges(): void;
  setMine(level: number | null): void; close(): void;
}

export function createLadder(onDive: (level: number) => void): Ladder {
  const fov = h('strong', { class: 'fov' });
  const flagName = h('span', { class: 'flag-name' });
  const flagFov = h('strong', { class: 'flag-fov' });
  const flagBadge = h('span', { class: 'flag-badge' });
  const marker = h('div', { class: 'marker' }, h('i', { class: 'needle' }), h('div', { class: 'flag' }, flagBadge, flagFov, flagName));
  const badges: HTMLElement[] = [], rungs: HTMLButtonElement[] = [];
  const list = h('ol', { class: 'rungs' });
  LEVELS.forEach((l, i) => {
    const badge = h('span', { class: 'rung-badge' });
    const b = h('button', { class: 'rung', label: `${l.name}, ${formatLength(l.width)} across`, on: { click: () => { onDive(i); close(); } } },
      badge, h('span', { class: 'rung-name', text: l.name }), h('span', { class: 'rung-w', text: formatLength(l.width) }), h('i', { class: 'rung-tick' }));
    badges.push(badge); rungs.push(b);
    const li = h('li', {}, b); li.style.top = `${(i / N) * 100}%`;
    add(list, li);
  });
  const ticks = svg(`<svg viewBox="0 0 1 ${N * 100}" preserveAspectRatio="none" stroke="currentColor" vector-effect="non-scaling-stroke">${decades()}</svg>`, 'decades');
  const rail = h('div', { class: 'rail' }, h('i', { class: 'spine' }), ticks, list, marker);
  const opener = h('button', { class: 'ladder-open', label: 'Open the scale ladder', attrs: { 'aria-expanded': 'false' }, on: { click: () => (el.classList.contains('open') ? close() : open()) } });
  const shut = h('button', { class: 'icon-btn ladder-shut', label: 'Close the scale ladder', on: { click: () => close() } }, icon('close'));
  const el = h('nav', { class: 'ladder', label: 'Scale ladder' },
    h('div', { class: 'ladder-head' }, h('div', {}, fov, h('span', { text: 'across this view' })), shut), rail, opener);

  const outside = (e: Event) => { if (!el.contains(e.target as Node)) close(); };
  const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { close(); opener.focus(); } };
  function open() {
    el.classList.add('open'); opener.setAttribute('aria-expanded', 'true'); measure();
    document.addEventListener('pointerdown', outside, true); document.addEventListener('keydown', esc);
  }
  function close() {
    if (!el.classList.contains('open')) return;
    el.classList.remove('open'); opener.setAttribute('aria-expanded', 'false'); measure();
    document.removeEventListener('pointerdown', outside, true); document.removeEventListener('keydown', esc);
  }

  let height = 0, lastY = -1, lastLevel = -1, lastLen = '', z = 0;
  const measure = () => { height = rail.clientHeight; lastY = -1; paint(); };
  new ResizeObserver(measure).observe(rail);
  function paint() {
    const y = (Math.min(z, END) / N) * height;
    if (Math.abs(y - lastY) > 0.15) { marker.style.transform = `translate3d(0,${y.toFixed(2)}px,0)`; lastY = y; }
  }
  return {
    el, close,
    update(nz, level) {
      if (nz !== z) {
        z = nz; paint();
        const s = formatLength(realWidth(z));
        if (s !== lastLen) { lastLen = s; setText(fov, s); setText(flagFov, s); }
      }
      if (level !== lastLevel) {
        if (rungs[lastLevel]) { rungs[lastLevel].classList.remove('here'); rungs[lastLevel].removeAttribute('aria-current'); }
        const r = rungs[level]; if (r) { r.classList.add('here'); r.setAttribute('aria-current', 'true'); setText(flagName, LEVELS[level].name); setText(flagBadge, badges[level].textContent ?? ''); }
        lastLevel = level;
      }
    },
    badge(level, text) { const b = badges[level]; if (b) { toggle(el, 'scanned', true); setText(b, text ?? ''); toggle(b, 'on', !!text); toggle(b, 'zero', text === '0'); if (level === lastLevel) setText(flagBadge, text ?? ''); } },
    clearBadges() { badges.forEach((b) => { b.textContent = ''; b.className = 'rung-badge'; }); setText(flagBadge, ''); toggle(el, 'scanned', false); },
    setMine(level) { rungs.forEach((r, i) => toggle(r, 'mine', i === level)); },
  };
}
