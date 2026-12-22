import type { LevelFactory } from '../engine/types';

/** One lazily loaded chunk per level, in zoom order. */
export const LEVEL_FACTORIES: (() => Promise<{ default: LevelFactory }>)[] = [
  () => import('./00-canopy'),
  () => import('./01-clearing'),
  () => import('./02-log'),
  () => import('./03-leaf'),
  () => import('./04-skin'),
  () => import('./05-cells'),
  () => import('./06-chloroplast'),
  () => import('./07-membrane'),
  () => import('./08-protein'),
  () => import('./09-atoms'),
  () => import('./10-nucleus'),
];
