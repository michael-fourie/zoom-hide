import type { BrushKind } from '../character/types';
import { POSES } from '../character/poses';
import type { Ctx } from './ctx';
import type { HiderTools } from './types';
import { createPicker, createRuler, type RulerSpec } from './controls';
import { h, press, rebuild, setText, toggle } from './dom';
import { icon, silhouette, type IconName } from './icons';

const MODES: [HiderTools['mode'], string, IconName][] = [['place', 'Place', 'place'], ['paint', 'Paint', 'paint'], ['look', 'Look', 'look']];
const BRUSHES: [BrushKind, string][] = [['soft', 'Soft brush'], ['hard', 'Hard brush'], ['speckle', 'Speckle brush'], ['streak', 'Streak brush'], ['fill', 'Fill the whole body']];
const HINT: Record<HiderTools['mode'], string> = {
  place: 'Tap any surface to stick your body there.',
  paint: 'Drag on your body to paint.\nUse the dropper to copy a colour.',
  look: 'Drag to move, pinch to zoom, twist to turn.',
};
const deg = (v: number) => `${Math.round(v)}°`, pct = (v: number) => `${Math.round(v * 100)}%`;
type Key = 'spin' | 'tilt' | 'roll' | 'scale' | 'size' | 'opacity' | 'gloss' | 'glow';
const SPEC: Record<Key, RulerSpec> = {
  spin: { label: 'Spin', min: -180, max: 180, step: 1, ticks: 36, zero: 0, snap: 4, wrap: true, format: deg },
  tilt: { label: 'Tilt', min: -90, max: 90, step: 1, ticks: 36, zero: 0, snap: 3, format: deg },
  roll: { label: 'Roll', min: -180, max: 180, step: 1, ticks: 36, zero: 0, snap: 4, wrap: true, format: deg },
  scale: { label: 'Size', min: 0.5, max: 1.5, step: 0.01, ticks: 20, zero: 1, snap: 0.02, format: pct },
  size: { label: 'Brush', min: 0, max: 1, step: 0.01, ticks: 20, format: pct },
  opacity: { label: 'Opacity', min: 0.05, max: 1, step: 0.01, ticks: 19, format: pct },
  gloss: { label: 'Gloss', min: 0, max: 1, step: 0.01, ticks: 20, format: pct },
  glow: { label: 'Glow', min: 0, max: 1, step: 0.01, ticks: 20, format: pct },
};
const wrap180 = (d: number) => (((d + 180) % 360) + 360) % 360 - 180;

export const DEFAULT_TOOLS: HiderTools = {
  mode: 'place', brush: { kind: 'soft', color: '#5d8a3c', size: 0.35, opacity: 1 }, eyedropper: false,
  pose: 0, spin: 0, tilt: 0, roll: 0, scale: 1, gloss: 0.2, glow: 0,
};

export function createDock(ctx: Ctx) {
  const H = ctx.handlers;
  let t: HiderTools = structuredClone(DEFAULT_TOOLS), ready = false, practice = false, placed: boolean | undefined, folded = false;
  const recents: string[] = ['#5d8a3c', '#6b4a2f', '#8f9a94', '#e0a93b', '#2f7f78'];
  const poses = ctx.options.poses ?? POSES;

  const patch = (p: Partial<HiderTools>) => { t = { ...t, ...p }; H.onTools(p); draw(); };
  const brush = (p: Partial<HiderTools['brush']>) => patch({ brush: { ...t.brush, ...p } });
  const remember = (hex: string) => { hex = hex.toLowerCase(); const i = recents.indexOf(hex); if (i === 0) return; if (i > 0) recents.splice(i, 1); recents.unshift(hex); recents.length = Math.min(recents.length, 10); drawRecents(); };

  /** Four values share one ruler: pick a value, then drag. */
  function params(keys: Key[], get: (k: Key) => number, put: (k: Key, v: number) => void) {
    let cur = keys[0];
    const ruler = createRuler((v) => put(cur, v));
    const chips = keys.map((k) => { const v = h('b'); const b = h('button', { class: 'param', on: { click: () => { cur = k; update(); } } }, h('span', { text: SPEC[k].label }), v); return { k, v, b }; });
    function update() { for (const c of chips) { setText(c.v, SPEC[c.k].format(get(c.k))); press(c.b, c.k === cur); } ruler.use(SPEC[cur], get(cur)); }
    return { els: [h('div', { class: 'params', attrs: { role: 'group', 'aria-label': 'Adjust' } }, ...chips.map((c) => c.b)), ruler.el], update };
  }

  const poseBtns = poses.map((p, i) => h('button', { class: 'pose', label: `${p.name} pose`, on: { click: () => patch({ pose: i }) } }, silhouette(p.id, i), h('span', { text: p.name })));
  const poseRow = h('div', { class: 'poses', attrs: { role: 'group', 'aria-label': 'Pose' } }, ...poseBtns);
  const xf = params(['spin', 'tilt', 'roll', 'scale'], (k) => (k === 'spin' || k === 'roll' ? wrap180(t[k]) : t[k as 'tilt' | 'scale']), (k, v) => patch({ [k]: v }));
  const place = h('div', { class: 'pan', attrs: { 'data-mode': 'place' } }, poseRow, ...xf.els);

  const dropper = h('button', { class: 'dropper', on: { click: () => patch({ eyedropper: !t.eyedropper }) } }, icon('dropper'), h('span', { text: 'Pick from scene' }));
  const nowBtn = h('button', { class: 'swatch now', label: 'Mix a colour', attrs: { 'aria-expanded': 'false' }, on: { click: () => { if (t.eyedropper) patch({ eyedropper: false }); mix(!panel.classList.contains('mixing')); } } });
  const recentRow = h('div', { class: 'recents', attrs: { role: 'group', 'aria-label': 'Recent colours' } });
  const picker = createPicker((hex) => brush({ color: hex }), remember);
  const mixDone = h('button', { class: 'btn small', text: 'Done', on: { click: () => { mix(false); nowBtn.focus(); } } });
  const brushBtns = BRUSHES.map(([k, label]) => h('button', { class: 'tool', label, title: label, on: { click: () => brush({ kind: k }) } }, icon(k)));
  const bp = params(['size', 'opacity', 'gloss', 'glow'], (k) => (k === 'size' || k === 'opacity' ? t.brush[k] : t[k as 'gloss' | 'glow']), (k, v) => (k === 'size' || k === 'opacity' ? brush({ [k]: v }) : patch({ [k]: v })));
  const paint = h('div', { class: 'pan', attrs: { 'data-mode': 'paint' } },
    h('div', { class: 'row colours' }, dropper, nowBtn, recentRow),
    h('div', { class: 'mixer' }, picker.el, mixDone),
    h('div', { class: 'brush-rows' },
      h('div', { class: 'row tools' }, h('div', { class: 'toolset', attrs: { role: 'group', 'aria-label': 'Brush' } }, ...brushBtns), h('i', { class: 'gap' }),
        h('button', { class: 'tool', label: 'Undo last stroke', title: 'Undo', on: { click: () => H.onUndo() } }, icon('undo')),
        h('button', { class: 'tool', label: 'Clear all paint', title: 'Clear all paint', on: { click: () => ctx.confirm({ title: 'Clear all your paint?', body: 'Your body goes back to blank white.', yes: 'Clear paint' }, () => H.onClearPaint()) } }, icon('clear'))),
      ...bp.els));

  const look = h('div', { class: 'pan', attrs: { 'data-mode': 'look' } }, h('p', { class: 'note', text: HINT.look }));
  const panel = h('div', { class: 'dock-panel' }, place, paint, look);
  const modeBtns = MODES.map(([m, label, ic]) => h('button', { class: 'seg-btn', on: { click: () => {
    if (t.mode === m) { folded = !folded; draw(); return; } // tap the lit mode again to tuck the panel away
    folded = false; mix(false); patch({ mode: m, eyedropper: false }); hint(m);
  } } }, icon(ic), label));
  const go = h('button', { class: 'btn primary go', on: { click: () => H.onReady(true) } }, "I'm hidden");
  const bar = h('div', { class: 'dock-bar' }, h('div', { class: 'seg modes', attrs: { role: 'group', 'aria-label': 'Mode' } }, ...modeBtns), go);
  const doneTitle = h('b', { text: "You're hidden" }), doneNote = h('span');
  const done = h('div', { class: 'dock-done', attrs: { 'aria-live': 'polite' } }, h('div', {}, doneTitle, doneNote), h('button', { class: 'btn', text: 'Keep editing', on: { click: () => H.onReady(false) } }));
  const hintEl = h('p', { class: 'hint', attrs: { 'aria-live': 'polite' } });
  const el = h('div', { class: 'dock' }, panel, bar, done);

  const seen = new Set<string>(); let hintTimer = 0;
  function say(text: string, ms: number) { setText(hintEl, text); hintEl.classList.add('on'); clearTimeout(hintTimer); if (ms) hintTimer = window.setTimeout(() => hintEl.classList.remove('on'), ms); }
  function hint(m: HiderTools['mode']) { if (seen.has(m) || m === 'look') { hintEl.classList.remove('on'); return; } seen.add(m); say(HINT[m], 6000); }
  function mix(on: boolean) { toggle(panel, 'mixing', on); nowBtn.setAttribute('aria-expanded', String(on)); if (on) picker.set(t.brush.color); }

  function drawRecents() {
    rebuild(recentRow, recents.join(), () => recents.map((c) => { const b = h('button', { class: 'swatch', key: c, label: `Use colour ${c}`, on: { click: () => patch({ eyedropper: false, brush: { ...t.brush, color: c } }) } }); b.style.setProperty('--c', c); return b; }));
  }
  let wasDropping = false;
  function draw() {
    el.dataset.mode = t.mode;
    toggle(el, 'folded', folded && !ready); toggle(el, 'done', ready); toggle(el, 'solo', practice);
    MODES.forEach(([m], i) => press(modeBtns[i], t.mode === m));
    poseBtns.forEach((b, i) => press(b, i === t.pose));
    brushBtns.forEach((b, i) => press(b, BRUSHES[i][0] === t.brush.kind));
    press(dropper, t.eyedropper); nowBtn.style.setProperty('--c', t.brush.color);
    if (t.eyedropper !== wasDropping) { wasDropping = t.eyedropper; if (t.eyedropper) say('Tap anything in the scene to copy its colour.', 0); else hintEl.classList.remove('on'); }
    xf.update(); bp.update(); picker.set(t.brush.color);
    go.disabled = placed === false; go.title = placed === false ? 'Place your body first' : '';
  }
  drawRecents(); draw();

  return {
    el, hintEl,
    enter(solo: boolean) { practice = solo; folded = false; seen.clear(); mix(false); draw(); hint(t.mode); },
    setTools(n: HiderTools) { const picked = t.eyedropper && n.brush.color !== t.brush.color; const moved = n.mode !== t.mode; t = structuredClone(n); if (picked) remember(n.brush.color); draw(); if (moved && !t.eyedropper) hint(t.mode); },
    setPlaced(p: boolean) { if (p !== placed) { placed = p; draw(); } },
    setReady(r: boolean, waiting: number) { setText(doneNote, waiting ? `Waiting for ${waiting} more` : 'Everyone is ready'); if (r !== ready) { ready = r; if (r) hintEl.classList.remove('on'); draw(); } },
  };
}
