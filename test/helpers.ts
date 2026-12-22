import type { Body, View } from '../src/shared/protocol';
export const mkBody = (level: number): Body => ({ level, pos: [1, 0, 2], quat: [0, 0, 0, 1], scale: 1, pose: 0, gloss: 0.5, glow: 0 });
export const mkView = (z: number): View => ({ z, x: 0, y: 0, zed: 0, yaw: 0, pitch: 45 });
