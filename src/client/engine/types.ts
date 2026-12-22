import type * as THREE from 'three';

export type Quality = 0 | 1 | 2; // low (phones) | medium | high

/** Handed to every level's build function. */
export interface BuildCtx {
  renderer: THREE.WebGLRenderer;
  quality: Quality;
  /** Deterministic seeded random in [0,1). Same sequence on every client: never use Math.random. */
  rng: () => number;
  /** Pick by quality: q(low, medium, high). Only for density/detail, never for landmark placement. */
  q: <T>(low: T, medium: T, high: T) => T;
}

/** Look/grade parameters. The compositor interpolates between levels while zooming. */
export interface Look {
  exposure: number; // default 1
  bloom: number; // strength, default 0.25
  bloomThreshold: number; // linear luminance, default 1.0
  vignette: number; // 0..1, default 0.25
  saturation: number; // default 1
  contrast: number; // default 1
  tint: [number, number, number]; // multiplied, default 1,1,1
  ao: number; // ambient occlusion strength 0..1, default 0.8
  /** Background blur amount 0..1 for things far behind the focus distance. Default 0.35 */
  dof: number;
}

export interface FrameInfo {
  time: number; // seconds, ambient animation clock
  dt: number;
  camera: THREE.PerspectiveCamera; // in this level's local frame
  /** Local zoom: 0 = whole plate framed, 1 = framed next level's plate. May be <0 while arriving. */
  localZoom: number;
  /** World units per pixel at the focus point. Handy for LOD. */
  unitsPerPixel: number;
}

/**
 * A level is a self-contained diorama in local units. +Y is up, the plate is the disc of radius 10
 * around the origin at y≈0. Every level is viewed from above/oblique (pitch 25..89 degrees).
 */
export interface Level {
  scene: THREE.Scene;
  /** Where the next level sits. Its plate (radius 10 there) covers radius 0.5 here. null on the last level. */
  anchor: THREE.Vector3 | null;
  /** Ground height used for the camera focus point. Cheap, smooth. */
  heightAt(x: number, z: number): number;
  /** Raycast targets for placing bodies and blocking tags: real meshes or cheap invisible proxies (layers fine, visible not required). */
  pickables: THREE.Object3D[];
  /** Main shadow-casting light, if any. Engine refreshes its shadow map on demand unless dynamicShadows. */
  sun?: THREE.DirectionalLight;
  dynamicShadows?: boolean;
  look?: Partial<Look>;
  /** Preferred starting camera pitch in degrees (default 52). */
  pitch?: number;
  update?(f: FrameInfo): void;
}

export type LevelFactory = (ctx: BuildCtx) => Level | Promise<Level>;

export const DEFAULT_LOOK: Look = {
  exposure: 1, bloom: 0.25, bloomThreshold: 1, vignette: 0.25, saturation: 1, contrast: 1,
  tint: [1, 1, 1], ao: 0.8, dof: 0.35,
};
