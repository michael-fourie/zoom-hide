/** Compact stroke format. Points are quantised before painting, so the painter sees exactly what others will decode. */
import { MAX_STROKE_CHARS, type StrokeData } from '../../shared/protocol';
import type { BrushKind } from './types';

export const KINDS: BrushKind[] = ['soft', 'hard', 'speckle', 'streak', 'fill'];
export const POS_SCALE = 2048; // lattice steps per body height
export const MAX_RADIUS = 0.4;
const HEAD = 9;
export const MAX_BYTES = Math.floor((MAX_STROKE_CHARS - 16) / 4) * 3;

export interface StrokeHead {
  kind: BrushKind;
  color: [number, number, number]; // sRGB bytes
  radius: number; opacity: number; seed: number;
}
export interface Stroke extends StrokeHead {
  /** Lattice coordinates x,y,z per point. */
  pts: number[];
  /** 1 where the point starts a new sub-path (the brush jumped between body parts). */
  brk: number[];
}
const clamp = (x: number, a: number, b: number) => (x > a ? (x < b ? x : b) : a); // NaN -> a
export const toSrgbByte = (l: number) => { const c = clamp(l, 0, 1); return Math.round(255 * (c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055)); };
export const quantise = (v: number) => Math.round(clamp(v, -2, 2) * POS_SCALE);

export class StrokeWriter {
  private b = new Uint8Array(MAX_BYTES); private n = HEAD; private last = [0, 0, 0];
  constructor(head: StrokeHead) {
    const b = this.b, r = Math.round(clamp(head.radius / MAX_RADIUS, 0, 1) * 65535);
    b[0] = 0x10 | KINDS.indexOf(head.kind); b.set(head.color, 1); b[4] = r >> 8; b[5] = r & 255; b[6] = Math.round(clamp(head.opacity, 0, 1) * 255); b[7] = (head.seed >> 8) & 255; b[8] = head.seed & 255;
  }
  /** What the header decodes to after quantisation. */
  get head(): StrokeHead { return readHead(this.b)!; }
  /** False when the stroke is full; start another one. */
  add(x: number, y: number, z: number, brk: boolean): boolean {
    if (this.n + 10 > MAX_BYTES) return false;
    const p = [x, y, z];
    for (let i = 0; i < 3; i++) {
      const d = p[i] - this.last[i]; let v = d < 0 ? -d * 2 - 1 : d * 2; if (i === 0) v = v * 2 + (brk ? 1 : 0);
      while (v > 127) { this.b[this.n++] = (v & 127) | 128; v = Math.floor(v / 128); }
      this.b[this.n++] = v; this.last[i] = p[i];
    }
    return true;
  }
  finish(): StrokeData { let s = ''; for (let i = 0; i < this.n; i++) s += String.fromCharCode(this.b[i]); return btoa(s); }
}
function readHead(b: Uint8Array): StrokeHead | null {
  if (b.length < HEAD || b[0] >> 4 !== 1 || (b[0] & 15) >= KINDS.length) return null;
  return { kind: KINDS[b[0] & 15], color: [b[1], b[2], b[3]], radius: Math.max(0.002, (((b[4] << 8) | b[5]) / 65535) * MAX_RADIUS), opacity: b[6] / 255, seed: (b[7] << 8) | b[8] };
}
/** Null for anything malformed: strokes come from other players. */
export function decodeStroke(s: StrokeData): Stroke | null {
  if (typeof s !== 'string' || s.length > MAX_STROKE_CHARS) return null;
  let raw: string; try { raw = atob(s); } catch { return null; }
  const b = new Uint8Array(raw.length); for (let i = 0; i < raw.length; i++) b[i] = raw.charCodeAt(i);
  const h = readHead(b); if (!h) return null;
  const pts: number[] = [], brk: number[] = [], last = [0, 0, 0]; let n = HEAD;
  while (n < b.length) {
    let br = 0;
    for (let i = 0; i < 3; i++) {
      let v = 0, m = 1, c = 128; while (c & 128) { if (n >= b.length || m > 1e6) return null; c = b[n++]; v += (c & 127) * m; m *= 128; }
      if (i === 0) { br = v & 1; v = Math.floor(v / 2); }
      last[i] += v & 1 ? -(v + 1) / 2 : v / 2; if (Math.abs(last[i]) > 2 * POS_SCALE) return null;
    }
    pts.push(last[0], last[1], last[2]); brk.push(br);
  }
  return { ...h, pts, brk };
}
