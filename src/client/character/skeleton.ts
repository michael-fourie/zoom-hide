/** Rest skeleton. +Y up, faces +Z, the character's left is +X. Arms rest in an A, 38 degrees below horizontal. */
export type V3 = readonly [number, number, number];
export const ARM: V3 = [0.788, -0.6157, 0];
export const SHOULDER: V3 = [0.108, 0.628, 0];
const along = (o: V3, l: number): V3 => [o[0] + ARM[0] * l, o[1] + ARM[1] * l, 0];
export const ELBOW = along(SHOULDER, 0.142), WRIST = along(SHOULDER, 0.272);
export const HIP: V3 = [0.064, 0.385, 0], KNEE: V3 = [0.078, 0.215, 0.004], ANKLE: V3 = [0.086, 0.06, -0.006];

export const BONE = {
  pelvis: 0, spine: 1, chest: 2, head: 3,
  armL: 4, foreL: 5, handL: 6, armR: 7, foreR: 8, handR: 9,
  thighL: 10, shinL: 11, footL: 12, thighR: 13, shinR: 14, footR: 15,
} as const;
export const BONES = 16;
const m = (v: V3): V3 => [-v[0], v[1], v[2]];
export const JOINT: V3[] = [
  [0, 0.4, 0], [0, 0.455, 0], [0, 0.555, 0], [0, 0.705, 0],
  SHOULDER, ELBOW, WRIST, m(SHOULDER), m(ELBOW), m(WRIST), HIP, KNEE, ANKLE, m(HIP), m(KNEE), m(ANKLE),
];
export const PARENT = [-1, 0, 1, 2, 2, 4, 5, 2, 7, 8, 0, 10, 11, 0, 13, 14];
