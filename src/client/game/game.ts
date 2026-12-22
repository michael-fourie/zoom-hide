import * as THREE from 'three';
import { LEVEL_COUNT, LEVELS, PLATE_RADIUS } from '../../shared/levels';
import type { Body, HiderSnapshot, Phase, Player, RoomState, StrokeData, View } from '../../shared/protocol';
import { createAudio } from '../audio';
import { bodyOffset, calibrate, createCharacter, cssToScene, orientOnSurface, poseGeometry, prewarmCharacters, sceneToCss, type AlbedoMapper, type Character } from '../character';
import { World, type Pick } from '../engine/world';
import { DEFAULT_LOOK, type Quality } from '../engine/types';
import { clamp, lerp } from '../engine/kit';
import { createUI, getPrefs } from '../ui';
import { DEFAULT_TOOLS } from '../ui/dock';
import type { HiderTools, UI } from '../ui/types';
import { attachInput } from './input';
import { Net } from './net';

const ME = 'me'; // character id in practice
const DEG = Math.PI / 180;
const css = (hue: number) => `hsl(${Math.round(hue)}, 85%, 62%)`;
const joinCode = () => new URLSearchParams(location.search).get('join')?.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4) || undefined;

/** Phones start low, everything else high; the frame-rate governor trims resolution from there. */
export function defaultQuality(): Quality {
  return getPrefs().quality ?? (matchMedia('(pointer: coarse)').matches ? 0 : (navigator.hardwareConcurrency ?? 8) < 8 ? 1 : 2);
}

interface Actor { c: Character; body: Body }

export class Game {
  private ui: UI; private audio = createAudio(); private net = new Net();
  private state: RoomState | null = null; private practice = false; private inRoom = false;
  private actors = new Map<string, Actor>();
  private tools: HiderTools = structuredClone(DEFAULT_TOOLS);
  /** The brush colour as it should look in the scene; turned into paint by the mapper for the body's spot. */
  private ink = new THREE.Color(); private mapper: AlbedoMapper | null = null;
  private contact: { level: number; point: THREE.Vector3; normal: THREE.Vector3 } | null = null;
  private painting = false; private dragging = false; private lastPaint = 0;
  private bodyTimer = 0; private bodySent = 0; private viewSent = 0; private lastView = '';
  private scanAt = 0; private phase: Phase | 'home' | 'practice' = 'home'; private round = -1;
  private follow: string | null = null; private views = new Map<string, View>();
  private tour: { at: number; stops: { z: number; x: number; y: number; dur: number; hold: number; cut?: boolean }[]; loop: boolean } | null = null;
  private lastTick = -1; private lastLevel = -1; private frames = 0; private spent = 0;
  private ray = new THREE.Raycaster();

  constructor(readonly world: World, root: HTMLElement) {
    this.ui = createUI(root, {
      onHost: (o) => void this.host(o), onJoin: (c, n) => this.join(c, n), onRefreshLobbies: () => void this.refresh(), onLeave: () => this.leave(),
      onSettings: (patch) => this.net.send({ t: 'settings', patch }), onNextSeeker: (id) => this.net.send({ t: 'nextSeeker', id }), onKick: (id) => this.net.send({ t: 'kick', id }),
      onStart: () => this.net.send({ t: 'start' }), onEndGame: () => this.net.send({ t: 'endGame' }), onChat: (text) => this.net.send({ t: 'chat', text }),
      onTools: (p) => this.setTools(p), onUndo: () => this.undo(), onClearPaint: () => this.clearPaint(), onReady: (r) => this.setReady(r),
      onDive: (l) => { this.tour = null; this.follow = null; this.release(); this.audio.play('dive'); this.world.rig.flyTo(l); },
      onScan: () => { this.net.send({ t: 'scan', level: this.world.rig.level }); }, onSpectate: (id) => { this.follow = id; this.tour = null; },
      onMute: (m) => this.audio.setMuted(m), onQuality: () => location.reload(), onPractice: () => this.startPractice(),
    }, { quality: world.quality });
    this.bindNet();
    attachInput(world, {
      grab: (x, y, touch) => this.grab(x, y, touch), drag: (x, y) => this.drag(x, y), dragEnd: (c) => this.dragEnd(c), tap: (x, y, t) => this.tap(x, y, t),
      moved: () => { this.tour = null; if (this.follow && this.phase === 'seeking') { this.follow = null; } }, orbits: () => !!world.rig.lock,
    });
    for (const e of ['pointerdown', 'keydown'] as const) addEventListener(e, () => this.audio.unlock(), { capture: true });
    addEventListener('resize', () => world.resize()); visualViewport?.addEventListener('resize', () => world.resize());
    world.onFrame.push((dt) => this.frame(dt));
  }

  async load() {
    const at = (p: number, s: string) => this.ui.setLoading(p, s);
    at(0.01, 'Planting the forest');
    await this.world.buildAll((d, n) => at((d / n) * 0.96, d < n ? `Growing: ${LEVELS[d].name.toLowerCase()}` : 'Waking the hiders'));
    await new Promise((r) => setTimeout(r)); prewarmCharacters(this.world.quality);
    at(1, ''); const code = joinCode();
    this.goHome(code); if (code && this.hasSeat(code)) this.join(code, getPrefs().name || 'Player');
  }
  private hasSeat(code: string) { try { return !!sessionStorage.getItem(`zoom-hide:token:${code}`); } catch { return false; } }

  /* ---------------- home, practice, connection ---------------- */
  private goHome(code?: string) {
    this.reset(); this.phase = 'home'; this.state = null; this.inRoom = false; this.practice = false; this.setUrl(code ?? null);
    this.ui.showHome(code); void this.refresh(); this.showreel();
  }
  /** The home backdrop: one slow fall through every scale. */
  private showreel() {
    this.world.rig.jump(0);
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const stops = LEVELS.map((_, i) => ({ z: i, x: 0, y: 0, dur: 7, hold: 1.2, cut: i === 0 })); this.tour = { at: 0, stops, loop: true };
  }
  private setUrl(code: string | null) { history.replaceState(null, '', code ? `/?join=${code}` : '/'); }
  private async refresh() { try { this.ui.setLobbies(await this.net.listLobbies()); } catch { this.ui.setLobbies(null); } }
  private async host(o: Parameters<Net['createLobby']>[0]) {
    try { this.join(await this.net.createLobby(o), o.name); } catch (e) { this.ui.toast(e instanceof Error ? e.message : 'Could not open a lobby.', 'bad'); }
  }
  private join(code: string, name: string) { this.inRoom = true; this.setUrl(code); this.net.connect(code, name); }
  private leave() { if (this.inRoom) this.net.leave(); this.goHome(); }
  private startPractice() {
    this.reset(); this.practice = true; this.phase = 'practice'; this.ui.setRoom(null, null, true); this.world.rig.jump(1); this.enterHide();
  }
  private reset() {
    for (const id of [...this.actors.keys()]) this.drop(id);
    this.world.rig.lock = null; this.world.rig.tshift = 0; this.tour = null; this.follow = null; this.views.clear(); this.contact = null; this.mapper = null; this.painting = this.dragging = false; this.round = -1;
    clearTimeout(this.bodyTimer); this.bodyTimer = 0;
  }

  private bindNet() {
    const n = this.net, ui = this.ui;
    n.on('status', (s) => ui.setConnection(this.inRoom ? s : 'online'));
    n.on('closed', ({ reason, message }) => { if (reason === 'left') return; this.goHome(); ui.toast(message, 'bad'); });
    n.on('welcome', (m) => { const phase = this.phase; this.reset(); this.round = m.state.round; this.phase = phase === 'home' ? 'lobby' : phase; this.onState(m.state); this.snapshots(m.hiders, true); });
    n.on('state', (m) => this.onState(m.state));
    n.on('hiders', (m) => this.snapshots(m.hiders, m.replaceAll));
    n.on('forget', (m) => m.ids.forEach((id) => this.drop(id)));
    n.on('body', (m) => this.place(m.id, m.body));
    n.on('stroke', (m) => this.actors.get(m.id)?.c.addStroke(m.s));
    n.on('undo', (m) => this.actors.get(m.id)?.c.undo());
    n.on('clearPaint', (m) => this.actors.get(m.id)?.c.clear());
    n.on('view', (m) => { this.views.set(m.id, m.view); });
    n.on('tagged', (m) => {
      const a = this.actors.get(m.id), who = this.player(m.id), by = this.player(m.by); a?.c.setHighlight('found', css(who?.hue ?? 0));
      this.audio.play('found');
      if (m.by === n.you) ui.tagFeedback(true, `${who?.name ?? 'Hider'}, +${m.points}`);
      else if (m.id === n.you) ui.toast(`${by?.name ?? 'The searcher'} found you`, 'bad'); else ui.toast(`${by?.name ?? 'The searcher'} found ${who?.name ?? 'a hider'}`);
    });
    n.on('miss', (m) => { if (this.state) this.state.phaseEndsAt = m.phaseEndsAt; if (m.by === n.you) { this.audio.play('miss'); ui.tagFeedback(false, m.penalty ? `Lost ${m.penalty} seconds` : 'Nobody there'); } });
    n.on('scan', (m) => { this.scanAt = m.nextAt; this.audio.play('scan'); ui.scanResult(m.level, m.count); });
    n.on('roundEnd', (m) => { if (!this.state) return; const mine = this.me?.role === 'seeker' ? 'seeker' : 'hiders'; this.audio.play(m.winner === mine ? 'win' : 'lose'); ui.roundSummary({ winner: m.winner, reason: m.reason, gains: m.gains, state: this.state }); });
    n.on('chat', (m) => ui.addChat(m.name, this.player(m.id)?.hue ?? 0, m.text));
    n.on('error', (m) => { if (m.code !== 'cooldown') ui.toast(m.message, 'bad'); });
  }
  private player(id: string | null): Player | undefined { return this.state?.players.find((p) => p.id === id); }
  private get me() { return this.player(this.net.you); }
  private get myId() { return this.practice ? ME : this.net.you ?? ''; }
  private get mine() { return this.actors.get(this.myId); }
  private get hiding() { return this.practice || (this.phase === 'hiding' && this.me?.role === 'hider'); }
  private get hunting() { return this.phase === 'seeking' && this.me?.role === 'seeker'; }

  private onState(s: RoomState) {
    const was = this.phase, round = this.round, role = this.me?.role; this.state = s; this.phase = s.phase; this.round = s.round;
    if (s.phase === 'hiding' && (was !== 'hiding' || round !== s.round)) {
      for (const id of [...this.actors.keys()]) this.drop(id);
      this.follow = null; this.views.clear(); this.tour = null; this.scanAt = 0; this.release(); this.audio.play('start');
      this.world.rig.jump(1); if (this.me?.role === 'hider') this.enterHide();
    } else if (s.phase === 'seeking' && (was !== 'seeking' || role !== this.me?.role)) {
      this.release(); if (was !== 'seeking') this.audio.play('start');
      if (this.me?.role === 'seeker' && was !== 'seeking') { for (const id of [...this.actors.keys()]) this.drop(id); this.world.rig.jump(0); }
    } else if (s.phase === 'reveal' && was !== 'reveal') { this.release(); this.follow = null; this.startReveal(); }
    else if ((s.phase === 'lobby' || s.phase === 'gameover') && was !== s.phase) { this.reset(); this.round = s.round; this.showreel(); }
    this.ui.setRoom(s, this.net.you); this.restyle();
  }
  private startReveal() {
    // Snapshots for everyone arrive around the same time; build the tour a beat later.
    setTimeout(() => {
      if (this.phase !== 'reveal') return;
      const list = [...this.actors].sort(([a, x], [b, y]) => +!!this.player(a)?.foundAt - +!!this.player(b)?.foundAt || x.body.level - y.body.level).slice(0, 5); if (!list.length) return;
      const each = 13 / list.length;
      this.tour = { at: 0, loop: false, stops: list.map(([, a]) => ({ z: a.body.level + 0.52, x: a.body.pos[0], y: a.body.pos[2], dur: 1.1, hold: Math.max(1.2, each - 1.1), cut: true })) };
    }, 250);
  }

  /* ---------------- bodies ---------------- */
  private snapshots(list: HiderSnapshot[], all: boolean) {
    if (all) { const keep = new Set(list.filter((h) => h.body).map((h) => h.id)); for (const id of [...this.actors.keys()]) if (!keep.has(id)) this.drop(id); }
    for (const h of list) { if (!h.body) continue; const a = this.place(h.id, h.body, true); a?.c.setStrokes(h.strokes); }
    if (this.hiding && this.mine && !this.contact) this.adopt(this.mine.body);
    if (this.hiding) this.ui.setMyBody(this.mine?.body.level ?? null);
    this.restyle();
  }
  /** After a reconnect: recover the contact point under a body we placed before. */
  private adopt(b: Body) {
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(new THREE.Quaternion().fromArray(b.quat));
    this.contact = { level: b.level, point: new THREE.Vector3().fromArray(b.pos), normal: up };
    this.tools = { ...this.tools, pose: b.pose, scale: b.scale, gloss: b.gloss, glow: b.glow }; this.ui.setTools(this.tools); this.recalibrate();
  }
  private place(id: string, body: Body, instant = false): Actor | undefined {
    const lv = this.world.levels[body.level]; if (!lv) return;
    if (body.pos[1] === 0 && body.pose === 0) body = this.settle(body);
    let a = this.actors.get(id); const fresh = !a;
    if (!a) { a = { c: createCharacter(id, this.world.quality), body }; this.actors.set(id, a); }
    if (a.c.group.parent !== lv.scene) { if (!fresh) this.world.touchShadows(a.body.level); lv.scene.add(a.c.group); instant = true; }
    a.body = body; a.c.setBody(body, instant || fresh); this.world.touchShadows(body.level); if (fresh) this.restyle();
    return a;
  }
  /** The server parks idle hiders at height 0; stand them on whatever is really there. */
  private settle(b: Body): Body {
    this.ray.set(new THREE.Vector3(b.pos[0], 40, b.pos[2]), new THREE.Vector3(0, -1, 0));
    const hit = this.ray.intersectObjects(this.world.levels[b.level]!.pickables, true)[0]; return hit ? { ...b, pos: [b.pos[0], hit.point.y, b.pos[2]] } : b;
  }
  private drop(id: string) { const a = this.actors.get(id); if (!a) return; this.world.touchShadows(a.body.level); a.c.dispose(); this.actors.delete(id); }
  private restyle() {
    for (const [id, a] of this.actors) {
      const p = this.player(id), c = css(p?.hue ?? 90);
      if (this.phase === 'reveal') a.c.setHighlight('reveal', c); else if (p?.foundAt) a.c.setHighlight('found', c);
      else a.c.setHighlight(id === this.myId && !this.hunting && this.tools.mode === 'place' ? 'self' : 'none', c);
    }
  }

  /* ---------------- hiding: place, pose, paint ---------------- */
  private enterHide() {
    this.tools = { ...structuredClone(DEFAULT_TOOLS), brush: { ...this.tools.brush } }; this.contact = null; this.mapper = null;
    this.ink.copy(cssToScene(this.tools.brush.color, this.look())); this.ui.setTools(this.tools); this.ui.setMyBody(null);
  }
  private look(l = this.contact?.level ?? this.world.rig.level) { return { ...DEFAULT_LOOK, ...this.world.levels[l]?.look }; }
  private setTools(p: Partial<HiderTools>) {
    const t = this.tools, was = t.mode, col = t.brush.color; this.tools = { ...t, ...p, brush: { ...t.brush, ...p.brush } };
    if (this.tools.mode === 'paint' && !this.contact) { this.tools.mode = 'place'; this.ui.toast('Tap a surface to place your body first.'); }
    if (this.tools.brush.color !== col) this.ink.copy(cssToScene(this.tools.brush.color, this.look()));
    this.ui.setTools(this.tools);
    if (['pose', 'spin', 'tilt', 'roll', 'scale', 'gloss', 'glow'].some((k) => k in p)) this.updateBody();
    if (this.tools.mode === was && was === 'paint' && this.world.rig.lock && ('pose' in p || 'scale' in p)) this.focusBody();
    if (this.tools.mode !== was) { if (this.tools.mode === 'paint') this.focusBody(); else this.release(); this.restyle(); }
  }
  private focusBody() {
    const c = this.contact; if (!c || !this.mine) return; const b = this.mine.body, s = b.scale, geo = poseGeometry(b.pose).geometry;
    if (!geo.boundingBox) geo.computeBoundingBox();
    const pos = geo.boundingBox!.getCenter(new THREE.Vector3()).multiplyScalar(s).applyQuaternion(new THREE.Quaternion().fromArray(b.quat)).add(new THREE.Vector3().fromArray(b.pos));
    this.world.rig.cancelFlight(); if (this.world.rig.level !== c.level) this.world.rig.jump(c.level + 0.5, c.point.x, c.point.z);
    this.world.rig.lock = { level: c.level, pos, min: 0.3, max: 1.08 - Math.log(s) / 3 }; this.world.rig.tz = c.level + 0.72; this.world.rig.tshift = innerWidth < 700 ? 0.13 : 0;
  }
  private release() { const r = this.world.rig; if (!r.lock) return; r.tz = Math.min(r.tz, r.lock.level + 0.5); r.lock = null; r.tshift = 0; }

  private updateBody() {
    const c = this.contact; if (!c || !this.hiding) return; const t = this.tools;
    const q = orientOnSurface(c.normal, t.spin, t.tilt, t.roll, t.pose), pos = c.point.clone().addScaledVector(c.normal, bodyOffset(t.pose, t.scale, q, c.normal));
    this.place(this.myId, { level: c.level, pos: pos.toArray(), quat: q.toArray() as Body['quat'], scale: t.scale, pose: t.pose, gloss: t.gloss, glow: t.glow });
    this.ui.setMyBody(c.level); this.sendBody();
  }
  private sendBody() {
    if (this.practice || this.bodyTimer) return;
    this.bodyTimer = window.setTimeout(() => { this.bodyTimer = 0; this.bodySent = performance.now(); const b = this.mine?.body; if (b && this.hiding) this.net.send({ t: 'body', body: b }); }, clamp(110 - (performance.now() - this.bodySent), 0, 110));
  }
  private recalibrate() { const c = this.contact; if (c) this.mapper = calibrate(this.world, c.level, c.point, c.normal); }
  private moveTo(p: Pick | null, quiet = false) {
    if (!p) { if (!quiet) this.ui.toast('Nothing to hold on to there.'); return false; }
    if (Math.hypot(p.point.x, p.point.z) > PLATE_RADIUS) { if (!quiet) this.ui.toast('Too far out. Stay closer to the middle.'); return false; }
    const first = !this.contact; this.contact = { level: p.level, point: p.point.clone(), normal: p.normal.clone() }; this.updateBody(); if (first) this.restyle(); return true;
  }
  private brush() {
    const b = this.tools.brush; if (!this.mapper) this.recalibrate();
    return { kind: b.kind, color: this.mapper!(this.ink), radius: 0.018 + b.size * b.size * 0.26, opacity: b.opacity };
  }
  private hitBody(x: number, y: number, touch = false, among: Character[] = this.mine ? [this.mine.c] : []): { hit: THREE.Intersection; id: string } | null {
    const { level, camera } = this.world.active, r = this.world.canvas.getBoundingClientRect(), scene = this.world.levels[level]?.scene;
    const objs = among.filter((c) => c.group.parent === scene).flatMap((c) => c.targets); if (!objs.length) return null;
    for (const [dx, dy] of touch ? [[0, 0], [9, 0], [-9, 0], [0, 9], [0, -9]] : [[0, 0]]) {
      this.ray.setFromCamera(new THREE.Vector2(((x + dx - r.left) / r.width) * 2 - 1, -((y + dy - r.top) / r.height) * 2 + 1), camera);
      const hit = this.ray.intersectObjects(objs, true)[0]; if (hit) return { hit, id: hit.object.userData.characterId as string };
    }
    return null;
  }

  private grab(x: number, y: number, touch: boolean): boolean {
    if (!this.hiding || this.me?.ready || this.tools.eyedropper || !this.mine) return false;
    if (this.tools.mode === 'paint') {
      const h = this.hitBody(x, y); if (!h) return false;
      const c = this.mine.c; c.onStrokeChunk = (s) => this.sendStroke(s); c.beginStroke(this.brush(), h.hit); this.painting = true; return true;
    }
    if (this.tools.mode === 'place' && this.hitBody(x, y, touch)) { this.dragging = true; return true; }
    return false;
  }
  private drag(x: number, y: number) {
    if (this.painting) { const h = this.hitBody(x, y); if (h) this.mine?.c.extendStroke(h.hit); const t = performance.now(); if (t - this.lastPaint > 90) { this.lastPaint = t; this.audio.play('paint'); } }
    else if (this.dragging) this.moveTo(this.world.pick(x, y), true);
  }
  private dragEnd(_cancelled: boolean) {
    if (this.painting) { const s = this.mine?.c.endStroke(); if (s) this.sendStroke(s); this.painting = false; }
    if (this.dragging) { this.dragging = false; this.recalibrate(); this.audio.play('place'); }
  }
  private sendStroke(s: StrokeData) { if (!this.practice) this.net.send({ t: 'stroke', s }); }
  private undo() { const c = this.mine?.c; if (!c?.strokeCount) return; c.undo(); if (!this.practice) this.net.send({ t: 'undo' }); this.audio.play('tap'); }
  private clearPaint() { const c = this.mine?.c; if (!c?.strokeCount) return; c.clear(); if (!this.practice) this.net.send({ t: 'clearPaint' }); this.audio.play('tap'); }
  private setReady(ready: boolean) {
    if (!this.contact) return; clearTimeout(this.bodyTimer); this.bodyTimer = 0; const b = this.mine?.body; if (b) this.net.send({ t: 'body', body: b });
    this.net.send({ t: 'ready', ready }); if (ready) { this.release(); this.setTools({ mode: 'look' }); this.audio.play('ready'); }
  }

  private tap(x: number, y: number, touch: boolean) {
    if (this.hiding && !this.me?.ready) {
      if (this.tools.eyedropper) {
        this.ink.copy(this.world.sampleLinear(x, y, 2)); const color = sceneToCss(this.ink, this.look(this.world.rig.level));
        this.tools = { ...this.tools, eyedropper: false, brush: { ...this.tools.brush, color } }; this.ui.setTools(this.tools); this.audio.play('tap');
      } else if (this.tools.mode === 'place' && !this.hitBody(x, y)) { if (this.moveTo(this.world.pick(x, y))) { this.recalibrate(); this.audio.play('place'); } }
      return;
    }
    if (this.hunting && !this.world.rig.flying) {
      const left = [...this.actors].filter(([id]) => !this.player(id)?.foundAt).map(([, a]) => a.c), h = this.hitBody(x, y, touch, left), wall = this.world.pick(x, y);
      const level = this.world.rig.level, ok = h && (!wall || h.hit.distance <= wall.distance + 0.25);
      if (!ok && !wall) return; // sky
      this.sendView(true); this.net.send({ t: 'tag', id: ok ? h.id : null, level });
    }
  }

  /* ---------------- every frame ---------------- */
  private sendView(force = false) {
    const r = this.world.rig, now = performance.now(); if (!force && now - this.viewSent < 180) return;
    const f = (v: number) => Math.round(v * 1e4) / 1e4, view: View = { z: f(clamp(r.z, r.n, r.n + 0.9999)), x: f(r.target.x), y: f(r.target.z), zed: f(r.target.y), yaw: f(Math.atan2(Math.sin(r.yaw), Math.cos(r.yaw))), pitch: f(r.pitch) };
    const k = JSON.stringify(view); if (!force && k === this.lastView) return; this.lastView = k; this.viewSent = now; this.net.send({ t: 'view', view });
  }
  private runTour(dt: number) {
    const t = this.tour, r = this.world.rig; if (!t) { this.world.fade = Math.max(0, this.world.fade - dt * 3); return; }
    if (this.phase !== 'reveal') r.tyaw += dt * 0.035; else r.tyaw += dt * 0.12;
    const total = t.stops.map((s) => s.dur + s.hold), sum = total.reduce((a, b) => a + b, 0), before = t.at; t.at += dt;
    let start = 0; for (let i = 0; i < t.stops.length; i++) {
      const s = t.stops[i]; if (before <= start && t.at > start) { if (s.cut) { r.jump(Math.max(0, s.z - (this.phase === 'reveal' ? 0.3 : 0)), s.x, s.y); this.world.fade = 1; } r.flyTo(s.z, s.x, s.y, { dur: s.dur }); }
      start += total[i];
    }
    const ending = t.loop && t.at > sum - 0.6; this.world.fade = clamp(this.world.fade + dt * (ending ? 2.2 : -2.2), 0, 1);
    if (t.at > sum) { if (t.loop) t.at = 0; else this.tour = null; }
  }
  private frame(dt: number) {
    const w = this.world, r = w.rig; this.runTour(dt);
    if (this.follow && this.phase === 'seeking') { const v = this.views.get(this.follow); if (v) r.track(v, dt); }
    for (const a of this.actors.values()) { a.c.update(dt, w.time); if (a.c.moving) w.touchShadows(a.body.level); }
    if (this.hunting) this.sendView();
    const level = r.level; if (level !== this.lastLevel) { this.lastLevel = level; if (!this.contact) this.mapper = null; }
    this.audio.setZoom(r.z);
    const end = this.practice ? null : this.state?.phaseEndsAt ?? null, now = this.net.serverNow(), left = end === null ? null : Math.max(0, end - now);
    if (left !== null && left < 10_000 && (this.phase === 'hiding' || this.phase === 'seeking')) { const s = Math.ceil(left / 1000); if (s !== this.lastTick) { this.lastTick = s; this.audio.play('tick'); } }
    this.ui.setHud({ z: r.z, level, canDive: !r.lock && !r.flying && r.anchorDist() < 3 && r.z - r.n < 0.75, remainingMs: left, scanReadyInMs: Math.max(0, this.scanAt - now) });
    this.govern(dt);
  }
  /** Trades resolution for frame rate, slowly, so weak GPUs stay playable. */
  private govern(dt: number) {
    if (document.hidden || dt > 0.4) return; this.frames++; this.spent += dt; if (this.spent < 2.5) return;
    const fps = this.frames / this.spent, w = this.world, was = w.resolution; this.frames = this.spent = 0;
    if (fps < 38) w.resolution = Math.max(0.5, was * 0.85); else if (fps > 56 && was < 1) w.resolution = Math.min(1, was * 1.08);
    if (w.resolution !== was) w.resize();
  }
}
