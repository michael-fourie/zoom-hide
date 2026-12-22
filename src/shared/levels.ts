/** Metadata for every zoom level. Index in this array === level index everywhere. */
export interface LevelInfo {
  id: string;
  name: string;
  /** Real-world width, in metres, of the 20-unit play plate. */
  width: number;
  blurb: string;
}

export const LEVELS: readonly LevelInfo[] = [
  { id: 'canopy', name: 'Forest canopy', width: 400, blurb: 'Mist, river and ten thousand treetops' },
  { id: 'clearing', name: 'The clearing', width: 20, blurb: 'Ferns, boulders and a fallen log' },
  { id: 'log', name: 'Mossy log', width: 1, blurb: 'Moss, mushrooms and bark' },
  { id: 'leaf', name: 'A single leaf', width: 0.05, blurb: 'Veins, dew and one hungry ladybird' },
  { id: 'skin', name: 'Leaf skin', width: 2.5e-3, blurb: 'Hairs, stomata and dewdrops like glass domes' },
  { id: 'cells', name: 'Plant cells', width: 1.25e-4, blurb: 'Walls, vacuoles and drifting chloroplasts' },
  { id: 'chloroplast', name: 'Chloroplast', width: 6e-6, blurb: 'Stacked green coins that eat sunlight' },
  { id: 'membrane', name: 'Thylakoid membrane', width: 3e-7, blurb: 'A living sheet studded with machines' },
  { id: 'protein', name: 'Light harvester', width: 1.5e-8, blurb: 'Coiled protein cradling chlorophyll' },
  { id: 'atoms', name: 'Atoms', width: 8e-10, blurb: 'One magnesium atom in a ring of nitrogen' },
  { id: 'nucleus', name: 'The nucleus', width: 2e-14, blurb: 'Protons and neutrons, packed and trembling' },
];

export const LEVEL_COUNT = LEVELS.length;
/** Each level is RATIO times smaller than the one above it, in render space. */
export const RATIO = 20;
/** Camera distance, in local units, that frames a whole plate. */
export const BASE_DIST = 26;
/** Bodies may be placed within this radius of a plate's centre. */
export const PLATE_RADIUS = 10;

/** Real-world width of view at a continuous zoom value (0 = canopy, 10 = nucleus). */
export function realWidth(z: number): number {
  const c = Math.max(0, Math.min(LEVEL_COUNT - 1, z));
  const i = Math.min(LEVEL_COUNT - 2, Math.floor(c));
  const f = c - i;
  const a = Math.log(LEVELS[i].width);
  const b = Math.log(LEVELS[i + 1].width);
  // Past the last level keep shrinking at the render ratio.
  return Math.exp(a + (b - a) * f) * RATIO ** -(z - c);
}

const UNITS: [number, string][] = [
  [1, 'm'], [1e-2, 'cm'], [1e-3, 'mm'], [1e-6, 'µm'], [1e-9, 'nm'], [1e-12, 'pm'], [1e-15, 'fm'],
];
export function formatLength(m: number): string {
  for (const [k, u] of UNITS) {
    if (m >= k) {
      const v = m / k;
      return `${v >= 100 ? v.toFixed(0) : v >= 10 ? v.toFixed(0) : v.toFixed(1)} ${u}`;
    }
  }
  return `${(m / 1e-15).toFixed(2)} fm`;
}
