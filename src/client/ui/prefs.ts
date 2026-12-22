/** Saved on this device: name, mute, quality. Safe when storage is blocked. */
export interface Prefs { name: string; muted: boolean; quality: 0 | 1 | 2 | null }
const K = 'zoomhide.prefs';
export function getPrefs(): Prefs {
  let p: Partial<Prefs> = {};
  try { p = JSON.parse(localStorage.getItem(K) ?? '{}') ?? {}; } catch { /* storage blocked */ }
  return {
    name: typeof p.name === 'string' ? p.name.slice(0, 16) : '',
    muted: p.muted === true,
    quality: p.quality === 0 || p.quality === 1 || p.quality === 2 ? p.quality : null,
  };
}
export function savePrefs(patch: Partial<Prefs>): void {
  try { localStorage.setItem(K, JSON.stringify({ ...getPrefs(), ...patch })); } catch { /* storage blocked */ }
}
