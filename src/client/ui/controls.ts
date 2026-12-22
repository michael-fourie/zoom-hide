import { clamp, h, setText } from './dom';
import { icon } from './icons';

export interface RulerSpec { label: string; min: number; max: number; step: number; ticks: number; zero?: number; snap?: number; wrap?: boolean; format(v: number): string }

/** A ruler with a needle: drag or tap anywhere on it, arrow keys nudge, double tap returns to zero. */
export function createRuler(onInput: (v: number) => void) {
  const fill = h('i', { class: 'ruler-fill' }), needle = h('i', { class: 'ruler-needle' }), track = h('div', { class: 'ruler-track' }, fill, needle);
  const el = h('div', { class: 'ruler', attrs: { role: 'slider', tabindex: 0 } }, track);
  let s: RulerSpec | null = null, v = 0, rect: DOMRect | null = null, lastTap = 0;
  const draw = () => {
    if (!s) return;
    const f = (x: number) => (clamp(x, s!.min, s!.max) - s!.min) / (s!.max - s!.min);
    const a = f(v), z = f(s.zero ?? s.min);
    needle.style.left = `${a * 100}%`; fill.style.left = `${Math.min(a, z) * 100}%`; fill.style.width = `${Math.abs(a - z) * 100}%`;
    el.setAttribute('aria-valuenow', String(v)); el.setAttribute('aria-valuetext', s.format(v));
  };
  const commit = (x: number) => {
    if (!s) return;
    if (s.wrap) { const r = s.max - s.min; x = ((((x - s.min) % r) + r) % r) + s.min; } else x = clamp(x, s.min, s.max);
    x = Number((Math.round(x / s.step) * s.step).toFixed(4));
    if (x !== v) { v = x; draw(); onInput(v); }
  };
  const at = (e: PointerEvent) => {
    if (!s || !rect) return;
    let x = s.min + clamp((e.clientX - rect.left) / rect.width, 0, 1) * (s.max - s.min);
    if (s.snap && Math.abs(x - (s.zero ?? 0)) < s.snap) x = s.zero ?? 0;
    commit(s.wrap ? clamp(x, s.min, s.max - s.step) : x);
  };
  el.addEventListener('pointerdown', (e) => {
    if (e.button) return;
    rect = track.getBoundingClientRect(); el.setPointerCapture(e.pointerId); el.classList.add('drag');
    if (s?.zero !== undefined && e.timeStamp - lastTap < 280) { commit(s.zero); rect = null; } else at(e);
    lastTap = e.timeStamp;
  });
  el.addEventListener('pointermove', (e) => { if (rect) at(e); });
  const end = () => { rect = null; el.classList.remove('drag'); };
  el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);
  el.addEventListener('keydown', (e) => {
    if (!s) return;
    const d = (s.max - s.min) / s.ticks, big = e.shiftKey ? 5 : 1;
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') commit(v + d * big); else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') commit(v - d * big);
    else if (e.key === 'Home') commit(s.min); else if (e.key === 'End') commit(s.max); else return;
    e.preventDefault();
  });
  return {
    el,
    use(spec: RulerSpec, value: number) {
      if (s !== spec) { s = spec; el.setAttribute('aria-label', spec.label); el.setAttribute('aria-valuemin', String(spec.min)); el.setAttribute('aria-valuemax', String(spec.max)); track.style.setProperty('--n', String(spec.ticks)); }
      v = value; draw();
    },
  };
}

export function createStepper(label: string, min: number, max: number, step: number, format: (v: number) => string, on: (v: number) => void) {
  const val = h('output', { class: 'step-val' });
  let v = min;
  const btn = (d: number) => h('button', { class: 'icon-btn sm', label: `${d < 0 ? 'Less' : 'More'}: ${label.toLowerCase()}`, on: { click: () => { const n = clamp(v + d * step, min, max); if (n !== v) { set(n); on(n); } } } }, icon(d < 0 ? 'minus' : 'plus'));
  const less = btn(-1), more = btn(1);
  const el = h('div', { class: 'setting' }, h('span', { class: 'setting-label', text: label }), h('div', { class: 'stepper' }, less, val, more));
  let editable = true;
  function set(n: number, edit = editable) { v = n; editable = edit; setText(val, format(n)); less.disabled = !edit || n <= min; more.disabled = !edit || n >= max; el.classList.toggle('fixed', !edit); }
  return { el, set };
}

export function createSwitch(label: string, note: string, on: (v: boolean) => void) {
  const state = h('span', { class: 'switch-state' });
  const b = h('button', { class: 'setting switch', attrs: { role: 'switch', 'aria-checked': 'false' }, on: { click: () => { const v = b.getAttribute('aria-checked') !== 'true'; set(v); on(v); } } },
    h('span', { class: 'setting-label' }, label, note ? h('small', { text: note }) : null), state, h('i', { class: 'knob' }));
  function set(v: boolean, edit = !b.disabled) { b.setAttribute('aria-checked', String(v)); setText(state, v ? 'On' : 'Off'); b.disabled = !edit; b.classList.toggle('fixed', !edit); }
  return { el: b, set };
}

/* ---- colour ---- */
export function hexToHsv(hex: string): [number, number, number] {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex); if (!m) return [0, 0, 1];
  const n = parseInt(m[1], 16), r = (n >> 16) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255, x = Math.max(r, g, b), d = x - Math.min(r, g, b);
  const hh = d === 0 ? 0 : x === r ? ((g - b) / d + 6) % 6 : x === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [hh * 60, x ? d / x : 0, x];
}
export function hsvToHex(hh: number, s: number, v: number): string {
  const f = (n: number) => { const k = (n + hh / 60) % 6; return Math.round((v - v * s * Math.max(0, Math.min(k, 4 - k, 1))) * 255).toString(16).padStart(2, '0'); };
  return `#${f(5)}${f(3)}${f(1)}`;
}

export function createPicker(onInput: (hex: string) => void, onCommit: (hex: string) => void) {
  let c: [number, number, number] = [120, 0.5, 0.5], hex = '';
  const sq = h('i', { class: 'pk-dot' }), hq = h('i', { class: 'pk-dot' });
  const area = h('div', { class: 'pk-area', attrs: { role: 'slider', tabindex: 0, 'aria-valuemin': 0, 'aria-valuemax': 100 }, label: 'Saturation and brightness' }, sq);
  const hue = h('div', { class: 'pk-hue', attrs: { role: 'slider', tabindex: 0, 'aria-valuemin': 0, 'aria-valuemax': 360 }, label: 'Hue' }, hq);
  const input = h('input', { class: 'field pk-hex', label: 'Colour code', attrs: { maxlength: 7, spellcheck: 'false', autocomplete: 'off', autocapitalize: 'off' }, on: { change: () => { const m = /^#?([0-9a-f]{6})$/i.exec(input.value.trim()); if (m) { c = hexToHsv(m[1]); emit(true); } else input.value = hex; } } });
  const draw = () => {
    area.style.setProperty('--h', `hsl(${c[0]} 100% 50%)`); sq.style.left = `${c[1] * 100}%`; sq.style.top = `${(1 - c[2]) * 100}%`; hq.style.left = `${(c[0] / 360) * 100}%`;
    sq.style.background = hex; hq.style.background = `hsl(${c[0]} 100% 50%)`;
    if (document.activeElement !== input) input.value = hex;
    area.setAttribute('aria-valuenow', String(Math.round(c[1] * 100))); area.setAttribute('aria-valuetext', `Saturation ${Math.round(c[1] * 100)}%, brightness ${Math.round(c[2] * 100)}%`);
    hue.setAttribute('aria-valuenow', String(Math.round(c[0])));
  };
  const emit = (done: boolean) => { hex = hsvToHex(...c); draw(); onInput(hex); if (done) onCommit(hex); };
  const drag = (el: HTMLElement, f: (x: number, y: number) => void) => {
    let r: DOMRect | null = null;
    const move = (e: PointerEvent) => { if (r) { f(clamp((e.clientX - r.left) / r.width, 0, 1), clamp((e.clientY - r.top) / r.height, 0, 1)); emit(false); } };
    el.addEventListener('pointerdown', (e) => { r = el.getBoundingClientRect(); el.setPointerCapture(e.pointerId); move(e); });
    el.addEventListener('pointermove', move);
    const end = () => { if (r) { r = null; onCommit(hex); } };
    el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);
  };
  drag(area, (x, y) => { c[1] = x; c[2] = 1 - y; }); drag(hue, (x) => { c[0] = Math.min(359.9, x * 360); });
  area.addEventListener('keydown', (e) => {
    const k = { ArrowLeft: [-0.03, 0], ArrowRight: [0.03, 0], ArrowUp: [0, 0.03], ArrowDown: [0, -0.03] }[e.key]; if (!k) return;
    c[1] = clamp(c[1] + k[0], 0, 1); c[2] = clamp(c[2] + k[1], 0, 1); e.preventDefault(); emit(true);
  });
  hue.addEventListener('keydown', (e) => { const d = { ArrowLeft: -4, ArrowDown: -4, ArrowRight: 4, ArrowUp: 4 }[e.key]; if (!d) return; c[0] = (c[0] + d + 360) % 360; e.preventDefault(); emit(true); });
  return {
    el: h('div', { class: 'picker' }, area, hue, input),
    set(x: string) { if (x.toLowerCase() === hex) return; const n = hexToHsv(x); if (n[1] === 0 || n[2] === 0) n[0] = c[0]; c = n; hex = x.toLowerCase(); draw(); },
  };
}
