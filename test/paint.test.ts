import { describe, expect, it } from 'vitest';
import { bodyMesh, sdf, texelMap } from '../src/client/character/body';
import { Painter } from '../src/client/character/paint';
import { decodeStroke } from '../src/client/character/stroke';
import type { Brush, BrushKind } from '../src/client/character/types';
import { MAX_STROKE_CHARS } from '../src/shared/protocol';

const brush = (kind: BrushKind, o: Partial<Brush> = {}): Brush => ({ kind, color: [0.1, 0.4, 0.05], radius: 0.06, opacity: 0.8, ...o });
/** A wiggly walk over the surface. */
function draw(p: Painter, b: Brush, n = 30, seed = 1) {
  const m = bodyMesh(); let v = (seed * 977) % (m.wPos.length / 3); const at = () => [m.wPos[v * 3], m.wPos[v * 3 + 1], m.wPos[v * 3 + 2]] as const;
  p.begin(b, ...at()); for (let i = 1; i < n; i++) { v = (v + 7) % (m.wPos.length / 3); p.extend(...at()); } return p.end()!;
}
const same = (a: Painter, b: Painter) => Buffer.compare(a.data, b.data) === 0;
const kinds: BrushKind[] = ['soft', 'hard', 'speckle', 'streak', 'fill'];

describe('body', () => {
  it('is closed, light and cleanly unwrapped', () => {
    const m = bodyMesh(), edges = new Map<string, number>();
    for (let t = 0; t < m.wIndex.length; t += 3) for (let e = 0; e < 3; e++) { const k = `${m.wIndex[t + e]},${m.wIndex[t + ((e + 1) % 3)]}`; edges.set(k, (edges.get(k) ?? 0) + 1); }
    for (const [k, c] of edges) { expect(c).toBe(1); expect(edges.has(k.split(',').reverse().join())).toBe(true); }
    const tris = m.wIndex.length / 3; expect(tris).toBeGreaterThan(6000); expect(tris).toBeLessThan(11000);
    const map = texelMap(512); expect(map.overlaps).toBeLessThan(40); console.log({ tris, charts: m.charts, verts: m.weld.length, fill: map.covered / 512 ** 2, overlaps: map.overlaps });
    let max = 0; for (let i = 0; i < m.wPos.length; i += 3) max = Math.max(max, Math.abs(sdf(m.wPos[i], m.wPos[i + 1], m.wPos[i + 2]))); expect(max).toBeLessThan(0.003);
  });
});
describe('strokes', () => {
  it.each(kinds)('%s replays identically', (k) => {
    for (const size of [256, 512]) { const a = new Painter(size), b = new Painter(size), before = a.data.slice(); const s = draw(a, brush(k)); b.add(s); expect(Buffer.compare(a.data, before)).not.toBe(0); expect(same(a, b)).toBe(true); }
  });
  it('is the same on a second device', () => { const a = new Painter(512), b = new Painter(512); expect(draw(a, brush('speckle'))).toBe(draw(b, brush('speckle'))); expect(same(a, b)).toBe(true); });
  it('undo, clear and snapshots match a fresh replay', () => {
    const a = new Painter(256); for (let i = 0; i < 47; i++) draw(a, brush(kinds[i % 4]), 6, i); const all = [...a.strokes];
    for (let n = 46; n >= 36; n--) { a.undo(); if (n % 5 === 0) { const b = new Painter(256); b.set(all.slice(0, n)); expect(same(a, b)).toBe(true); } }
    a.set(all); const c = new Painter(256); c.set(all); expect(same(a, c)).toBe(true); a.clear(); expect(same(a, new Painter(256))).toBe(true); expect(a.count).toBe(0);
  });
  it('splits endless gestures into legal messages', () => {
    const a = new Painter(256), out: string[] = []; a.onChunk = (s) => out.push(s); a.begin(brush('hard', { radius: 0.02 }), 0, 0.5, 0.08);
    for (let i = 0; i < 6000; i++) a.extend(Math.sin(i * 0.7) * 0.08, 0.5 + Math.sin(i * 0.013) * 0.08, 0.08); out.push(a.end()!);
    expect(out.length).toBeGreaterThan(1); for (const s of out) expect(s.length).toBeLessThanOrEqual(MAX_STROKE_CHARS); expect(a.strokes).toEqual(out);
    const b = new Painter(256); b.set(out); expect(same(a, b)).toBe(true);
    const c = new Painter(256); c.begin(brush('hard', { radius: 0.02 }), 0, 0.5, 0.08); for (let i = 0; i < 6000; i++) c.extend(Math.sin(i * 0.7) * 0.08, 0.5, 0.08); expect(c.end()!.length).toBeLessThanOrEqual(MAX_STROKE_CHARS);
  });
  it('survives rubbish from the network', () => {
    const a = new Painter(256); for (const s of ['', '!!!', 'AAAA', btoa('\x11abcdefgh\xff\xff\xff'), 'A'.repeat(9000)]) { expect(decodeStroke(s)).toBeNull(); a.add(s); } expect(a.count).toBe(5); a.undo(); expect(a.count).toBe(4);
  });
  it('does not bleed through a thin arm or on to the other leg', () => {
    const a = new Painter(512), clean = a.data.slice(), { pos, nrm } = texelMap(512); a.begin(brush('hard', { radius: 0.07, opacity: 1 }), 0.24, 0.525, 0.034); a.end();
    let front = 0, back = 0; for (let i = 0; i < 512 * 512; i++) if (a.data[i * 4] !== clean[i * 4]) { if (nrm[i * 3 + 2] < -0.3) back++; else front++; expect(pos[i * 3]).toBeGreaterThan(0); } expect(front).toBeGreaterThan(300); expect(back).toBe(0);
  });
  it('is quick', () => {
    const a = new Painter(512); draw(a, brush('soft')); const r: Record<string, string> = {};
    for (const k of kinds.slice(0, 4)) for (const radius of [0.03, 0.08, 0.2]) { a.begin(brush(k, { radius }), 0, 0.55, 0.085); const t = performance.now(); for (let i = 0; i < 60; i++) a.extend(Math.sin(i) * 0.05, 0.5 + (i % 2) * 0.03, 0.084); r[`${k} ${radius}`] = ((performance.now() - t) / 60).toFixed(2); a.end(); }
    console.log('ms per segment', r); const s = [...a.strokes]; const t = performance.now(); a.undo(); console.log('undo ms', (performance.now() - t).toFixed(1), s.length);
  });
});
