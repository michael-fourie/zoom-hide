import { svg } from './dom';
const P = {
  leave: '<path d="M9 3H4.5v14H9M8 10h9M13.5 6.5 17 10l-3.500 3.500"/>',
  close: '<path d="m5 5 10 10M15 5 5 15"/>',
  chat: '<path d="M3 4h14v9.500H9.500L6 16.500v-3H3z"/>',
  sound: '<path d="M3 8v4h3l4 3.500v-11L6 8zM13 7.500a3.500 3.500 0 0 1 0 5M15.300 5a7 7 0 0 1 0 10"/>',
  mute: '<path d="M3 8v4h3l4 3.500v-11L6 8zM13 8l4 4M17 8l-4 4"/>',
  gear: '<path d="M3 6h7M14 6h3M3 14h3M10 14h7"/><circle cx="12" cy="6" r="2"/><circle cx="8" cy="14" r="2"/>',
  copy: '<path d="M7 7h9.500v9.500H7zM13 7V3.500H3.500V13H7"/>',
  share: '<path d="M10 12.500V3M6.500 6 10 2.800 13.500 6M5 9.500H3.500v7.500h13V9.500H15"/>',
  refresh: '<path d="M16 10a6 6 0 1 1-1.800-4.300M16.500 3v3.500H13"/>',
  back: '<path d="m11.500 4.500-5.500 5.500 5.500 5.500"/>',
  chevron: '<path d="m5 8 5 5 5-5"/>',
  check: '<path d="m4 10.500 4 4 8-9"/>',
  eye: '<path d="M2 10c2.200-3.600 4.900-5.300 8-5.300s5.800 1.700 8 5.300c-2.200 3.600-4.900 5.300-8 5.300S4.200 13.600 2 10z"/><circle cx="10" cy="10" r="2.600"/>',
  eyeShut: '<path d="M2 8.500c2.200 3 4.900 4.500 8 4.500s5.800-1.500 8-4.500M4.500 11.200 3 13.200M8 12.900l-.600 2.600M12 12.900l.600 2.600M15.500 11.200l1.500 2"/>',
  place: '<path d="M10 17.500s5.500-5 5.500-9.200a5.500 5.500 0 0 0-11 0c0 4.200 5.500 9.200 5.500 9.200z"/><circle cx="10" cy="8.300" r="1.800"/>',
  paint: '<path d="m8 12 7.800-9 1.300 1.200L9.500 13.300M8 12c-2.200-.500-3.500.700-3.700 2.400-.100 1-.700 1.700-1.800 2 2.800 1.300 6.800.700 7-3.100z"/>',
  look: '<path d="M10 2.500v15M2.500 10h15M8 4.500l2-2 2 2M8 15.500l2 2 2-2M4.500 8l-2 2 2 2M15.500 8l2 2-2 2"/>',
  dropper: '<path d="M11 5.500 14.500 9M12.300 6.800 5 14v1.800H3.200M12.700 7.200l.600-.600 1.200-2.400a2 2 0 0 1 2.700 2.700l-2.400 1.200-.600.600M9.300 10.300l1.900 1.500M5 14l1 1h1.200l6.300-6.300"/>',
  undo: '<path d="M7 3.500 3.500 7 7 10.500M3.500 7h8a5 5 0 0 1 0 10H7"/>',
  clear: '<path d="M3.500 5.500h13M8 5.500V3h4v2.500M5.500 5.500l.700 11.500h7.600l.700-11.500M8.500 9v5M11.500 9v5"/>',
  dive: '<path d="M4 3.500h12M6 7.500h8M10 9v8M6.800 14l3.200 3.200 3.200-3.200"/>',
  scan: '<circle cx="10" cy="10" r="2"/><path d="M5.800 14.200a6 6 0 0 1 0-8.400M14.200 5.800a6 6 0 0 1 0 8.400M3 17a9.900 9.900 0 0 1 0-14M17 3a9.900 9.900 0 0 1 0 14"/>',
  plus: '<path d="M10 4v12M4 10h12"/>', minus: '<path d="M4 10h12"/>',
  shuffle: '<path d="M3 6h3l7 8h4M3 14h3l2-2.300M11 8.300 13 6h4M15 3.800 17.200 6 15 8.200M15 11.800l2.200 2.200-2.200 2.200"/>',
  send: '<path d="m3 9.500 14-6-5 14-2.500-6z"/>',
  soft: '<circle cx="10" cy="10" r="3" fill="currentColor" stroke="none"/><circle cx="10" cy="10" r="5.200" fill="currentColor" stroke="none" opacity=".4"/><circle cx="10" cy="10" r="7.500" fill="currentColor" stroke="none" opacity=".25"/>',
  hard: '<circle cx="10" cy="10" r="6.500" fill="currentColor" stroke="none"/>',
  speckle: '<g fill="currentColor" stroke="none"><circle cx="6" cy="6" r="1.800"/><circle cx="12" cy="4.500" r="1"/><circle cx="14.500" cy="9" r="1.800"/><circle cx="9" cy="10.500" r="1.200"/><circle cx="4.500" cy="12.500" r="1"/><circle cx="8.500" cy="15.500" r="1.700"/><circle cx="14" cy="14.500" r="1.100"/></g>',
  streak: '<path d="M3 6.500c5-2 9-2 14-.500M3 10.500c4-1.500 7-1 11-.500M5 14.500c4-1.200 8-1 12 0" stroke-width="2.200"/>',
  fill: '<path d="m9 3 7 7-6.500 6.500-6-6L10 4M3.800 10.500h11.700M17.500 13.500c1 1.700.800 3-.200 3s-1.200-1.300.200-3z"/>',
} as const;
export type IconName = keyof typeof P;
export const icon = (n: IconName, cls = 'ic'): SVGSVGElement =>
  svg(`<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.700" stroke-linecap="round" stroke-linejoin="round">${P[n]}</svg>`, cls);

/** The blank character's head and shoulders: used for players and the hiders-left row. */
export const head = (cls = 'head'): SVGSVGElement =>
  svg('<svg viewBox="0 0 20 20" fill="currentColor"><ellipse cx="10" cy="6.600" rx="4.300" ry="4.900"/><path d="M2.500 19c.300-4.600 3.200-6.500 7.500-6.500s7.200 1.900 7.500 6.500z"/></svg>', cls);

/** Limb skeletons on a 40x44 grid: head x,y then polylines. Drawn as fat round strokes. */
type Fig = { head: [number, number]; body: string; limbs: string };
const F: Record<string, Fig> = {
  stand: { head: [20, 7], body: 'M20 15V25', limbs: 'M16 15 13 27M24 15 27 27M18 26 17 40M22 26 23 40' },
  crouch: { head: [24, 14], body: 'M22 22 14 30', limbs: 'M22 23 29 32M15 31 26 29 22 40M14 32 12 40' },
  ball: { head: [25, 20], body: 'M19 21C10 22 9 31 14 34', limbs: 'M20 24 28 31 21 34M15 35 28 38' },
  starfish: { head: [20, 8], body: 'M20 16V25', limbs: 'M16 16 5 11M24 16 35 11M18 26 9 39M22 26 31 39' },
  back: { head: [6, 31], body: 'M14 32H24', limbs: 'M14 35 24 37M26 32 36 32 38 27M26 34 37 35' },
  belly: { head: [20, 9], body: 'M20 17V27', limbs: 'M16 17 7 15 7 5M24 17 33 15 33 5M18 28 15 41M22 28 25 41' },
  sit: { head: [15, 10], body: 'M15 18V31', limbs: 'M16 19 25 27M15 34H36L37 29M13 20 9 33' },
  cling: { head: [20, 8], body: 'M20 16 21 26', limbs: 'M16 17 7 13 6 4M24 17 33 18 34 9M18 27 8 28 7 38M23 28 32 32 32 41' },
  arch: { head: [32, 33], body: 'M14 17C20 12 27 15 29 23', limbs: 'M28 24 25 40M31 24 35 40M14 19 9 40M16 20 14 40' },
  tree: { head: [20, 9], body: 'M20 17V27', limbs: 'M16 17 8 12 6 3M24 17 32 13 36 5M19 28V41M21 28V41' },
  lean: { head: [28, 9], body: 'M25 16 20 27', limbs: 'M27 17 34 12 34 4M22 17 18 28M19 28 11 41M21 28 17 41' },
  side: { head: [7, 28], body: 'M15 31H25', limbs: 'M15 33 21 38 27 37M26 32 35 27 33 37M26 34 36 39' },
  log: { head: [15, 24], body: 'M20 24H27', limbs: 'M19 22 3 21M19 26 3 27M28 22 38 22M28 26 38 26' },
  pebble: { head: [30, 34], body: 'M12 32C13 24 21 22 26 28', limbs: 'M26 32 37 39M12 35 22 39 9 39' },
  handstand: { head: [20, 32], body: 'M20 24V15', limbs: 'M17 24 14 40M23 24 26 40M18 14 13 4M22 14 27 6 24 2' },
};
export function silhouette(id: string, i: number): SVGSVGElement {
  const key = F[id] ? id : Object.keys(F)[i % Object.keys(F).length];
  const f = F[key];
  return svg(`<svg viewBox="0 0 40 44" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><ellipse cx="${f.head[0]}" cy="${f.head[1]}" rx="4.200" ry="4.800" fill="currentColor" stroke="none"/><path d="${f.body}" stroke-width="8"/><path d="${f.limbs}" stroke-width="4"/></svg>`, 'fig');
}
