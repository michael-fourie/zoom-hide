import type { World } from '../engine/world';

export interface InputHooks {
  /** Return true to take over this drag (painting, moving the body); then drag/dragEnd fire instead of panning. */
  grab(x: number, y: number, touch: boolean): boolean;
  drag(x: number, y: number): void;
  dragEnd(cancelled: boolean): void;
  tap(x: number, y: number, touch: boolean): void;
  /** Any deliberate camera move: stops tours and following. */
  moved(): void;
}

/** Zoom is the only camera control: pinch, wheel, W/S, or drag up and down with one finger. */
export function attachInput(world: World, h: InputHooks) {
  const el = world.canvas, rig = world.rig, pts = new Map<number, { x: number; y: number }>();
  let start: { x: number; y: number; t: number } | null = null, far = false, grabbed = false, button = 0, multi = false, speed = 0, stamp = 0;

  const push = (dz: number) => { const t = performance.now(), dt = Math.max(8, t - stamp); stamp = t; speed = dt > 120 ? 0 : speed * 0.6 + (dz / dt) * 0.4; rig.zoomBy(dz); };
  el.addEventListener('pointerdown', (e) => {
    el.setPointerCapture(e.pointerId); el.focus({ preventScroll: true }); pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pts.size === 1) {
      start = { x: e.clientX, y: e.clientY, t: performance.now() }; far = false; multi = false; button = e.button;
      grabbed = e.button === 0 && !e.shiftKey && h.grab(e.clientX, e.clientY, e.pointerType !== 'mouse');
    } else { multi = true; if (grabbed) { h.dragEnd(true); grabbed = false; } }
  });
  el.addEventListener('pointermove', (e) => {
    const p = pts.get(e.pointerId); if (!p) return;
    const dy = e.clientY - p.y;
    if (start && !far && Math.hypot(e.clientX - start.x, e.clientY - start.y) > (e.pointerType === 'mouse' ? 4 : 9)) far = true;
    if (pts.size === 2) {
      const o = [...pts].find(([id]) => id !== e.pointerId)![1];
      const d0 = Math.hypot(p.x - o.x, p.y - o.y), d1 = Math.hypot(e.clientX - o.x, e.clientY - o.y);
      p.x = e.clientX; p.y = e.clientY; h.moved(); if (d0 > 8 && d1 > 8) push(Math.log(d1 / d0) / Math.log(20) * 1.15);
      return;
    }
    p.x = e.clientX; p.y = e.clientY; if (multi || !far) return;
    if (grabbed) { for (const c of e.getCoalescedEvents?.() ?? []) h.drag(c.clientX, c.clientY); h.drag(e.clientX, e.clientY); return; }
    h.moved();
    push((-dy / el.clientHeight) * 1.1);
  });
  const up = (e: PointerEvent) => {
    if (!pts.delete(e.pointerId)) return; if (pts.size) return;
    if (performance.now() - stamp < 60 && Math.abs(speed) > 1e-4) rig.zoomBy(Math.max(-0.5, Math.min(0.5, speed * 260))); speed = 0;
    const cancelled = e.type === 'pointercancel', tap = !cancelled && !far && !multi && start && performance.now() - start.t < 600 && button === 0;
    if (grabbed) h.dragEnd(cancelled || !!tap); grabbed = false;
    if (tap) h.tap(e.clientX, e.clientY, e.pointerType !== 'mouse'); start = null;
  };
  el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
  el.addEventListener('contextmenu', (e) => e.preventDefault());
  el.addEventListener('wheel', (e) => {
    e.preventDefault(); h.moved(); const k = e.deltaMode === 1 ? 24 : 1; rig.zoomBy(-Math.max(-150, Math.min(150, e.deltaY * k)) * (e.ctrlKey ? 0.004 : 0.0009));
  }, { passive: false });
  for (const t of ['gesturestart', 'gesturechange']) document.addEventListener(t, (e) => e.preventDefault(), { passive: false } as AddEventListenerOptions);

  const keys = new Set<string>();
  addEventListener('keydown', (e) => { if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.metaKey || e.ctrlKey) return; keys.add(e.code); });
  addEventListener('keyup', (e) => keys.delete(e.code)); addEventListener('blur', () => keys.clear());
  world.onFrame.push((dt) => {
    // Arrow keys only when the world has focus, so sliders and lists keep theirs.
    const f = document.activeElement === el || document.activeElement === document.body;
    const on = (a: string, b: string) => +(keys.has(a) || (f && keys.has(b)));
    const z = Math.max(on('KeyW', 'ArrowUp'), +keys.has('Equal')) - Math.max(on('KeyS', 'ArrowDown'), +keys.has('Minus')); if (z) { h.moved(); rig.zoomBy(z * dt * 0.75); }
  });
}
