import type { World } from '../engine/world';

export interface InputHooks {
  /** Return true to take over this drag (painting, moving the body); then drag/dragEnd fire instead of panning. */
  grab(x: number, y: number, touch: boolean): boolean;
  drag(x: number, y: number): void;
  dragEnd(cancelled: boolean): void;
  tap(x: number, y: number, touch: boolean): void;
  /** Any deliberate camera move: stops tours and following. */
  moved(): void;
  /** True when a one-finger drag should orbit instead of pan. */
  orbits(): boolean;
}

/** Pointer, wheel and keyboard to camera. One finger pans, two pinch, twist and tilt. */
export function attachInput(world: World, h: InputHooks) {
  const el = world.canvas, rig = world.rig, pts = new Map<number, { x: number; y: number }>();
  let start: { x: number; y: number; t: number } | null = null, far = false, grabbed = false, button = 0, multi = false;

  const focusOf = (x: number, y: number): [number, number] | [] => {
    const p = rig.lock ? null : world.pick(x, y); return p && p.level === rig.n ? [p.point.x, p.point.z] : [];
  };
  el.addEventListener('pointerdown', (e) => {
    el.setPointerCapture(e.pointerId); el.focus({ preventScroll: true }); pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pts.size === 1) {
      start = { x: e.clientX, y: e.clientY, t: performance.now() }; far = false; multi = false; button = e.button;
      grabbed = e.button === 0 && !e.shiftKey && h.grab(e.clientX, e.clientY, e.pointerType !== 'mouse');
    } else { multi = true; if (grabbed) { h.dragEnd(true); grabbed = false; } }
  });
  el.addEventListener('pointermove', (e) => {
    const p = pts.get(e.pointerId); if (!p) return;
    const dx = e.clientX - p.x, dy = e.clientY - p.y;
    if (start && !far && Math.hypot(e.clientX - start.x, e.clientY - start.y) > (e.pointerType === 'mouse' ? 4 : 9)) far = true;
    if (pts.size === 2) {
      const o = [...pts].find(([id]) => id !== e.pointerId)![1];
      const a0 = Math.atan2(p.y - o.y, p.x - o.x), a1 = Math.atan2(e.clientY - o.y, e.clientX - o.x), d0 = Math.hypot(p.x - o.x, p.y - o.y), d1 = Math.hypot(e.clientX - o.x, e.clientY - o.y);
      p.x = e.clientX; p.y = e.clientY; h.moved();
      if (d0 > 8 && d1 > 8) rig.zoomBy((Math.log(d1 / d0) / Math.log(20)) * 1.25, ...focusOf((p.x + o.x) / 2, (p.y + o.y) / 2));
      rig.orbitBy(Math.atan2(Math.sin(a1 - a0), Math.cos(a1 - a0)), 0);
      // Both fingers travelling the same way: tilt with vertical movement.
      if (Math.abs(dy) > Math.abs(d1 - d0) * 1.5) rig.orbitBy(0, dy * 0.0022);
      return;
    }
    p.x = e.clientX; p.y = e.clientY; if (multi || !far) return;
    if (grabbed) { for (const c of e.getCoalescedEvents?.() ?? []) h.drag(c.clientX, c.clientY); h.drag(e.clientX, e.clientY); return; }
    h.moved();
    if (button === 2 || button === 1 || e.shiftKey || h.orbits()) rig.orbitBy(-dx * 0.006, dy * 0.005);
    else rig.panPixels(dx, dy, el.clientHeight, world.camA.fov);
  });
  const up = (e: PointerEvent) => {
    if (!pts.delete(e.pointerId)) return; if (pts.size) return;
    const cancelled = e.type === 'pointercancel', tap = !cancelled && !far && !multi && start && performance.now() - start.t < 600 && button === 0;
    if (grabbed) h.dragEnd(cancelled || !!tap); grabbed = false;
    if (tap) h.tap(e.clientX, e.clientY, e.pointerType !== 'mouse'); start = null;
  };
  el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
  el.addEventListener('contextmenu', (e) => e.preventDefault());
  el.addEventListener('wheel', (e) => {
    e.preventDefault(); h.moved(); const k = e.deltaMode === 1 ? 24 : 1, d = Math.max(-120, Math.min(120, e.deltaY * k));
    rig.zoomBy(-d * (e.ctrlKey ? 0.004 : 0.0011), ...(d < 0 ? focusOf(e.clientX, e.clientY) : []));
  }, { passive: false });
  for (const t of ['gesturestart', 'gesturechange']) document.addEventListener(t, (e) => e.preventDefault(), { passive: false } as AddEventListenerOptions);

  const keys = new Set<string>();
  addEventListener('keydown', (e) => { if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.metaKey || e.ctrlKey) return; keys.add(e.code); });
  addEventListener('keyup', (e) => keys.delete(e.code)); addEventListener('blur', () => keys.clear());
  world.onFrame.push((dt) => {
    // Arrow keys only when the world has focus, so sliders and lists keep theirs.
    const f = document.activeElement === el || document.activeElement === document.body;
    const on = (a: string, b: string) => +(keys.has(a) || (f && keys.has(b)));
    const x = on('KeyD', 'ArrowRight') - on('KeyA', 'ArrowLeft'), y = on('KeyS', 'ArrowDown') - on('KeyW', 'ArrowUp'), r = +keys.has('KeyE') - +keys.has('KeyQ');
    const z = +(keys.has('Equal') || keys.has('KeyR')) - +(keys.has('Minus') || keys.has('KeyF')); if (!x && !y && !r && !z) return;
    h.moved(); const s = rig.dist * dt * 0.8, c = Math.cos(rig.yaw), n = Math.sin(rig.yaw);
    if (x || y) rig.panBy((x * c + y * n) * s, (-x * n + y * c) * s); if (r) rig.orbitBy(r * dt * 1.4, 0); if (z) rig.zoomBy(z * dt * 0.7);
  });
}
