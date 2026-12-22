/**
 * All sound is synthesised here; there are no samples. Six ambiences are spread along the zoom and
 * crossfade by z. Continuous beds run quietly; small events (birdsong, drips, bells) are scheduled only
 * while their layer can be heard.
 */
export type SoundName = 'tap' | 'paint' | 'place' | 'ready' | 'tick' | 'start' | 'found' | 'miss' | 'scan' | 'win' | 'lose' | 'dive';
export interface GameAudio { unlock(): void; setZoom(z: number): void; play(name: SoundName): void; setMuted(m: boolean): void }

const MASTER = 0.8, AMBIENT = 0.5;
interface Layer { at: number; reach: number; gain: GainNode; every: [number, number]; next: number; event(t: number): void; weight: number }
const rnd = (a: number, b: number) => a + Math.random() * (b - a);
const pick = <T>(a: readonly T[]): T => a[Math.floor(Math.random() * a.length)];

export function createAudio(): GameAudio {
  let ac: AudioContext | null = null, master: GainNode, fx: GainNode, wet: GainNode, amb: GainNode, white: AudioBuffer, brown: AudioBuffer;
  let muted = false, z = 0, applied = -9, lastPaint = 0;
  const layers: Layer[] = [];

  /* ---- building blocks ---- */
  const gain = (v: number, to: AudioNode) => { const g = ac!.createGain(); g.gain.value = v; g.connect(to); return g; };
  const filter = (type: BiquadFilterType, f: number, q: number, to: AudioNode) => { const b = ac!.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; b.connect(to); return b; };
  const pan = (p: number, to: AudioNode) => { const s = ac!.createStereoPanner(); s.pan.value = p; s.connect(to); return s; };
  const drone = (type: OscillatorType, f: number, v: number, to: AudioNode) => { const o = ac!.createOscillator(); o.type = type; o.frequency.value = f; o.connect(gain(v, to)); o.start(); return o; };
  const wash = (buf: AudioBuffer, to: AudioNode, rate = 1) => { const s = ac!.createBufferSource(); s.buffer = buf; s.loop = true; s.playbackRate.value = rate; s.connect(to); s.start(0, Math.random() * 3); return s; };
  const lfo = (f: number, depth: number, to: AudioParam) => { const o = ac!.createOscillator(), g = ac!.createGain(); o.frequency.value = f; g.gain.value = depth; o.connect(g).connect(to); o.start(); };
  /** One enveloped tone, gliding from f0 to f1. */
  const tone = (t: number, f0: number, f1: number, dur: number, v: number, to: AudioNode, type: OscillatorType = 'sine', attack = 0.005) => {
    const o = ac!.createOscillator(), g = ac!.createGain(); o.type = type;
    o.frequency.setValueAtTime(f0, t); if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t + dur);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(v, t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + Math.max(dur, attack + 0.01));
    o.connect(g).connect(to); o.start(t); o.stop(t + dur + 0.05);
    o.onended = () => { o.disconnect(); g.disconnect(); };
  };
  const puff = (t: number, f0: number, f1: number, dur: number, v: number, to: AudioNode, q = 1, attack = 0.01) => {
    const s = ac!.createBufferSource(), b = ac!.createBiquadFilter(), g = ac!.createGain(); s.buffer = white; b.type = 'bandpass'; b.Q.value = q;
    b.frequency.setValueAtTime(f0, t); b.frequency.exponentialRampToValueAtTime(f1, t + dur);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(v, t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(b).connect(g).connect(to); s.start(t, Math.random() * 2, dur + 0.05); s.onended = () => { s.disconnect(); b.disconnect(); g.disconnect(); };
  };
  const bell = (t: number, f: number, dur: number, v: number, to: AudioNode, ratio = 2.76) => { tone(t, f, f, dur, v, to); tone(t, f * ratio, f * ratio, dur * 0.45, v * 0.35, to); tone(t, f * 5.4, f * 5.4, dur * 0.18, v * 0.14, to); };
  /** A panned spot for one event; it cleans itself up. */
  const spot = (layer: GainNode, p: number) => { const n = pan(p, layer); setTimeout(() => n.disconnect(), 9000); return n; };

  function build() {
    const c = ac!, rate = c.sampleRate, n = rate * 4;
    white = c.createBuffer(1, n, rate); brown = c.createBuffer(1, n, rate);
    const w = white.getChannelData(0), b = brown.getChannelData(0); let l = 0;
    for (let i = 0; i < n; i++) { w[i] = Math.random() * 2 - 1; l = (l + 0.02 * w[i]) / 1.02; b[i] = l * 3.2; }
    for (let i = 0; i < 2000; i++) { const k = i / 2000; b[i] = b[i] * k + b[n - 2000 + i] * (1 - k); } // hide the loop seam
    const limit = c.createDynamicsCompressor(); limit.threshold.value = -10; limit.ratio.value = 8; limit.connect(c.destination);
    master = gain(muted ? 0 : MASTER, limit);
    const ir = c.createBuffer(2, rate * 2.6, rate);
    for (let ch = 0; ch < 2; ch++) { const d = ir.getChannelData(ch); let s = 0; for (let i = 0; i < d.length; i++) { const k = i / d.length; s += (Math.random() * 2 - 1 - s) * (0.7 - 0.6 * k); d[i] = s * (1 - k) ** 3; } }
    const rev = c.createConvolver(); rev.buffer = ir; rev.connect(gain(0.5, master));
    wet = gain(1, rev); fx = gain(1, master); fx.connect(gain(0.22, wet)); amb = gain(AMBIENT, master);

    const layer = (at: number, reach: number, send: number, every: [number, number], bed: (g: GainNode) => void, event: (g: GainNode, t: number) => void) => {
      const g = gain(0, amb); g.connect(gain(send, wet)); bed(g);
      const L: Layer = { at, reach, gain: g, every, next: 0, weight: 0, event: (t) => event(g, t) }; layers.push(L);
    };

    /* forest: slow gusts, distant birds */
    layer(0, 1.3, 0.25, [1.2, 4.5], (g) => {
      const gust = gain(0.32, g), f = filter('lowpass', 520, 0.3, gust); wash(brown, f); lfo(0.07, 0.14, gust.gain); lfo(0.11, 220, f.frequency);
      const leaves = gain(0.022, g); wash(white, filter('bandpass', 3400, 0.5, leaves), 0.8); lfo(0.09, 0.014, leaves.gain);
    }, (g, t) => {
      const p = spot(g, rnd(-0.8, 0.8)), f = rnd(2100, 3800), v = rnd(0.012, 0.035);
      if (Math.random() < 0.55) { const k = Math.floor(rnd(2, 6)); for (let i = 0; i < k; i++) tone(t + i * rnd(0.11, 0.15), f * rnd(0.95, 1.15), f * rnd(0.7, 1.3), rnd(0.06, 0.12), v, p, 'sine', 0.015); } else { tone(t, f * 0.6, f * 0.68, 0.35, v, p, 'sine', 0.05); tone(t + 0.42, f * 0.52, f * 0.5, 0.6, v, p, 'sine', 0.05); }
    });
    /* clearing and log: crickets, a passing bee */
    layer(1.5, 1.3, 0.12, [0.7, 2.2], (g) => {
      const air = gain(0.24, g); wash(brown, filter('lowpass', 380, 0.3, air));
      for (const [f, r, p, v] of [[4300, 17, -0.6, 0.01], [4750, 13, 0.55, 0.008]]) { const a = gain(v, pan(p, g)), trem = gain(0.5, a); drone('sine', f, 1, trem); lfo(r, 0.5, trem.gain); lfo(0.13 + r / 200, v * 0.9, a.gain); }
    }, (g, t) => {
      if (Math.random() < 0.8) { const p = spot(g, rnd(-0.9, 0.9)), f = rnd(3600, 5600); for (let i = 0; i < 3; i++) tone(t + i * 0.045, f, f * 0.98, 0.035, 0.016, p, 'triangle', 0.006); return; }
      const p = pan(-0.8, g); p.pan.setValueAtTime(-0.8, t); p.pan.linearRampToValueAtTime(0.8, t + 3); const f = filter('lowpass', 700, 1, p); tone(t, 165, 150, 3, 0.05, f, 'sawtooth', 1.4); setTimeout(() => p.disconnect(), 5000);
    });
    /* leaf and skin: glassy air, drips */
    layer(3.5, 1.4, 0.7, [0.6, 2.4], (g) => {
      for (const [f, v] of [[220, 0.035], [329.6, 0.022], [440.7, 0.014]]) { const a = gain(1, g); drone('sine', f, v, a); drone('sine', f * 1.003, v, a); lfo(rnd(0.05, 0.12), 0.4, a.gain); }
      wash(white, filter('bandpass', 6200, 1.2, gain(0.006, g)));
    }, (g, t) => { const f = pick([880, 987.8, 1318.5, 1480, 1760]) * rnd(0.99, 1.01), p = spot(g, rnd(-0.7, 0.7)); tone(t, f * 0.62, f, 0.05, 0.05, p); tone(t + 0.04, f, f * 1.02, 0.4, 0.03, p); });
    /* cells and chloroplast: submerged, warm, bubbling, with a slow pulse */
    layer(5.5, 1.4, 0.35, [0.35, 1.6], (g) => {
      const f = filter('lowpass', 260, 2, gain(0.42, g)); wash(brown, f, 0.7); lfo(0.12, 90, f.frequency);
      const hum = gain(0.8, g); drone('sine', 82.4, 0.12, hum); drone('sine', 123.5, 0.055, hum); drone('triangle', 164.4, 0.016, hum); lfo(0.55, 0.18, hum.gain);
    }, (g, t) => { const p = spot(g, rnd(-0.8, 0.8)), k = Math.floor(rnd(1, 4)); for (let i = 0; i < k; i++) { const f = rnd(180, 520); tone(t + i * 0.09, f, f * rnd(1.5, 2.3), rnd(0.07, 0.16), 0.05, p, 'sine', 0.015); } });
    /* membrane and protein: slow crystalline bells over an open fifth */
    layer(7.6, 1.5, 0.9, [0.5, 2.1], (g) => {
      for (const [f, v] of [[146.8, 0.05], [220, 0.035], [587.6, 0.009], [882, 0.007]]) { const a = gain(1, g); drone('sine', f, v, a); drone('sine', f * 1.004, v * 0.8, a); lfo(rnd(0.06, 0.15), 0.45, a.gain); }
    }, (g, t) => { const s = [587.3, 659.3, 880, 987.8, 1174.7, 1318.5, 1760], p = spot(g, rnd(-0.8, 0.8)); bell(t, pick(s), rnd(1.4, 3), 0.028, p); if (Math.random() < 0.4) bell(t + rnd(0.12, 0.3), pick(s) * 1.001, 2, 0.018, p); });
    /* atoms and nucleus: deep beating drone, rare far-off sweeps */
    layer(10.2, 1.9, 0.5, [2.5, 6], (g) => {
      const body = filter('lowpass', 210, 3, gain(0.45, g)); lfo(0.05, 90, body.frequency);
      drone('sawtooth', 41.2, 0.11, body); drone('sawtooth', 41.55, 0.11, body); drone('sine', 55, 0.13, g); drone('sine', 82.7, 0.09, g); drone('sine', 110.6, 0.05, g); // upper partials so phones can hear it
      const hiss = filter('bandpass', 900, 9, gain(0.04, g)); wash(white, hiss); lfo(0.08, 500, hiss.frequency);
    }, (g, t) => { const p = spot(g, rnd(-0.7, 0.7)), f = pick([164.8, 220, 246.9]); tone(t, f, f * rnd(0.94, 0.985), 4, 0.05, p, 'sine', 1.3); tone(t, f * 3.01, f * 2.9, 3, 0.008, p, 'sine', 1); });
  }

  const apply = () => {
    if (!ac) return; applied = z;
    for (const L of layers) {
      const d = z > 10.2 && L.at > 10 ? 0 : Math.abs(z - L.at), w = d >= L.reach ? 0 : Math.cos((d / L.reach) * (Math.PI / 2));
      if (L.weight <= 0.05 && w > 0.05) L.next = ac.currentTime + rnd(0.2, 1);
      L.weight = w; L.gain.gain.setTargetAtTime(w, ac.currentTime, 0.25);
    }
  };
  const pump = () => {
    if (!ac || ac.state !== 'running' || muted) return;
    const now = ac.currentTime;
    for (const L of layers) if (L.weight > 0.05 && now >= L.next) { L.event(now + 0.05); L.next = now + rnd(...L.every); }
  };

  const FX: Record<SoundName, (t: number) => void> = {
    tap: (t) => { tone(t, 620, 520, 0.05, 0.09, fx, 'triangle', 0.002); },
    paint: (t) => { if (t - lastPaint < 0.07) return; lastPaint = t; puff(t, rnd(1500, 2100), rnd(900, 1300), 0.11, 0.07, fx, 1.4, 0.02); },
    place: (t) => { tone(t, 210, 92, 0.16, 0.34, fx); puff(t, 1400, 500, 0.06, 0.14, fx, 0.9, 0.002); },
    ready: (t) => { bell(t, 659.3, 0.5, 0.12, fx); bell(t + 0.1, 987.8, 0.9, 0.12, fx); },
    tick: (t) => { tone(t, 1320, 1300, 0.045, 0.1, fx, 'triangle', 0.001); puff(t, 3000, 2600, 0.02, 0.06, fx, 2, 0.001); },
    start: (t) => { [293.7, 440, 587.3, 880].forEach((f, i) => { tone(t + i * 0.09, f, f, 0.5 + i * 0.12, 0.13, fx, 'triangle'); }); puff(t, 300, 2600, 0.45, 0.09, fx, 0.8, 0.25); },
    found: (t) => { tone(t, 160, 70, 0.22, 0.35, fx); [659.3, 880, 1318.5].forEach((f, i) => bell(t + 0.03 + i * 0.075, f, 1.1, 0.13, fx)); },
    miss: (t) => { const f = filter('lowpass', 900, 1, fx); tone(t, 196, 185, 0.16, 0.15, f, 'square'); tone(t + 0.13, 147, 131, 0.28, 0.17, f, 'square'); setTimeout(() => f.disconnect(), 1000); },
    scan: (t) => { tone(t, 1180, 1120, 1.4, 0.13, fx, 'sine', 0.004); tone(t + 0.36, 1180, 1120, 1.1, 0.05, fx); tone(t + 0.72, 1180, 1120, 0.9, 0.02, fx); puff(t, 500, 4200, 0.5, 0.035, fx, 3, 0.2); },
    win: (t) => { [440, 554.4, 659.3, 880].forEach((f, i) => { bell(t + i * 0.11, f, 1.2, 0.13, fx); tone(t + i * 0.11, f / 2, f / 2, 0.5, 0.07, fx, 'triangle'); }); [880, 1108.7, 1318.5].forEach((f) => bell(t + 0.5, f, 2, 0.07, fx)); },
    lose: (t) => { [440, 392, 329.6, 261.6].forEach((f, i) => tone(t + i * 0.17, f, f * 0.985, 0.6, 0.11, fx, 'triangle', 0.02)); },
    dive: (t) => { puff(t, 2400, 160, 0.9, 0.2, fx, 0.9, 0.12); tone(t, 330, 62, 0.95, 0.17, fx, 'sine', 0.08); },
  };

  document.addEventListener('visibilitychange', () => { if (!ac) return; if (document.hidden) void ac.suspend(); else void ac.resume().catch(() => {}); });

  return {
    unlock() {
      if (!ac) {
        const AC = window.AudioContext ?? (window as any).webkitAudioContext; if (!AC) return;
        try { ac = new AC({ latencyHint: 'interactive' }) as AudioContext; build(); } catch { ac = null; return; }
        apply(); window.setInterval(pump, 120);
      }
      if (ac.state !== 'running' && !document.hidden) void ac.resume().catch(() => {});
    },
    setZoom(n) { z = n; if (Math.abs(z - applied) > 0.015) apply(); },
    play(name) { if (!ac || muted || ac.state !== 'running') return; FX[name](ac.currentTime + 0.005); },
    setMuted(m) { muted = m; if (ac) master.gain.setTargetAtTime(m ? 0 : MASTER, ac.currentTime, 0.03); },
  };
}
