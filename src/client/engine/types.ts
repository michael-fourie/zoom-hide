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

/**
 * A level's grade. Constant for that level at every zoom, applied to its own pixels before scales are merged,
 * so nothing shifts colour while zooming. Bloom, vignette and tone mapping are the same everywhere.
 */
export interface Look {
  exposure: number; // default 1
  saturation: number; // default 1
  contrast: number; // default 1, pivots on middle grey
  tint: [number, number, number]; // multiplied, default 1,1,1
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
  /**
   * How this level sits inside the one above, fixed in space: fully this level inside `inner` (local units from the
   * origin), fully the parent beyond `outer`. Default 15..27. The view at local zoom 0 reaches about 30 units out, so the
   * parent stays visible at the edges until roughly local zoom 0.1.
   */
  rim?: { inner: number; outer: number };
  /**
   * True when this level is an object rather than ground: pixels it does not draw (no background!) show the parent
   * level, which keeps rendering behind it. rim then only trims stray geometry.
   */
  cutout?: boolean;
  /** Preferred starting camera pitch in degrees (default 52). */
  pitch?: number;
  update?(f: FrameInfo): void;
}

export type LevelFactory = (ctx: BuildCtx) => Level | Promise<Level>;

export const DEFAULT_LOOK: Look = { exposure: 1, saturation: 1, contrast: 1, tint: [1, 1, 1] };
