import type * as THREE from 'three';
import type { Body, StrokeData } from '../../shared/protocol';

export interface PoseInfo { id: string; name: string }

export type BrushKind = 'soft' | 'hard' | 'speckle' | 'streak' | 'fill';
export interface Brush {
  kind: BrushKind;
  /** Scene-linear albedo to lay down (already calibrated, see Calibration). */
  color: [number, number, number];
  radius: number; // in body-local units (body is ~1 unit tall at scale 1)
  opacity: number; // 0..1
}

/** One blank, posable, paintable body. Lives inside a level's scene, in that level's units. */
export interface CharacterView {
  readonly id: string;
  /** Add to level scene. Position/quaternion/scale are driven by setBody. */
  readonly group: THREE.Group;
  /** Meshes to raycast against (skinned/posed geometry must raycast correctly). */
  readonly targets: THREE.Object3D[];
  setBody(b: Body, instant?: boolean): void;
  /** Local paint: call begin with a hit, extend with more hits, end returns the serialised stroke. */
  beginStroke(brush: Brush, hit: THREE.Intersection): void;
  extendStroke(hit: THREE.Intersection): void;
  endStroke(): StrokeData | null;
  /** Remote or replayed paint. Must rasterise identically to the local result. */
  addStroke(s: StrokeData): void;
  setStrokes(all: StrokeData[]): void;
  undo(): void;
  clear(): void;
  readonly strokeCount: number;
  /** 'none' while hunting. 'self' = faint rim for owner, 'found' = popped/celebrating, 'reveal' = strong outline. */
  setHighlight(h: 'none' | 'self' | 'found' | 'reveal', color?: THREE.ColorRepresentation): void;
  update(dt: number, time: number): void;
  dispose(): void;
}
