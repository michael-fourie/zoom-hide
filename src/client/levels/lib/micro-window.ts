import * as THREE from 'three';
import { clamp, noise3, smoothstep } from '../../engine/kit';
import { plan, rim } from './micro-cells';
import { tissue } from './micro-kit';

/**
 * The opened epidermal cell that level 5 lies in: a soft floor and the rolled-back lip of the clear outer wall.
 * Levels 4 and 5 draw this same mesh with this same material (level 4 at 1/20 scale). Level 5 is a cut-out that ends exactly
 * at the seam, so there is no blending: past the lip you see level 4 itself. All numbers in level 5 units around level 5's origin.
 */
export const SEAM_Y = -4.8, LIP = 3.3, BED = -1.2;
/** Height of level 4's anchor in its own units; level 5's y = 0. */
export const WIN_Y = -0.02;
/** Outline (outer seam of the lip) at angle `a`. The same expression is WIN_R in GLSL. */
const FIT = (() => { // hugs the tissue: its outline, softened and written as a short Fourier series
  const N = 180, far = new Array<number>(N).fill(0), T = Math.PI * 2;
  for (const c of plan().kept) for (let i = 0; i < 200; i++) { const [x, z] = rim(c, (i / 200) * T, 0, 16), k = Math.floor(((Math.atan2(z, x) / T + 1) % 1) * N); for (let d = -7; d <= 7; d++) { const j = (k + d + N) % N; far[j] = Math.max(far[j], Math.hypot(x, z)); } }
  return Array.from({ length: 8 }, (_, h) => { let c = 0, s = 0; far.forEach((f, i) => { const a = ((i + 0.5) / N) * T; c += f * Math.cos(h * a); s += f * Math.sin(h * a); }); const k = (h ? 2 : 1) / N; return [c * k, s * k]; });
})();
const GAP = LIP + 0.35;
export const winR = (a: number) => FIT.reduce((r, [c, s], h) => r + c * Math.cos(h * a) + s * Math.sin(h * a), GAP);
export const WIN_R = `float winR(float a){ return ${GAP.toFixed(3)}${FIT.map(([c, s], h) => `+(${c.toFixed(4)})*cos(${h}.*a)+(${s.toFixed(4)})*sin(${h}.*a)`).join('')}; }`;
/** How far the lip has peeled back: 1 = a fat roll, near 0 = a thin torn edge. */
const peel = (ca: number, sa: number) => clamp(noise3(ca * 1.9 + 5, sa * 1.9, 1) * 1.7 - 0.35, 0.06, 1);

const height = (rho: number, a: number, r: number) => {
  const ca = Math.cos(a), sa = Math.sin(a);
  if (rho >= 0) return SEAM_Y;
  const f = peel(ca, sa), w = LIP * (0.42 + 0.58 * f); if (rho <= -w) return BED + (noise3(ca * r * 0.3, sa * r * 0.3, 2) - 0.5) * 0.5 * smoothstep(0, 3, -(rho + w));
  const t = (rho * 2) / w + 1, base = t < 0 ? BED : SEAM_Y, crest = -0.35 + 1.9 * f + 0.45 * noise3(ca * 9, sa * 9, 7);
  return base + (crest - base) * Math.pow(Math.max(0, 1 - t * t), 0.46);
};
export function windowGeometry(seg: number, rows: number): THREE.BufferGeometry {
  const P: number[] = [], R: number[] = [], I: number[] = [], rho: number[] = [];
  for (let i = 0; i < 8; i++) rho.push(-100 + i);
  for (let i = 0; i <= rows; i++) rho.push((-LIP * (1 + Math.cos((i / rows) * Math.PI))) / 2);
  rho.forEach((q, k) => { for (let j = 0; j < seg; j++) {
    const a = (j / seg) * Math.PI * 2, W = winR(a), e = q < -50 ? 11 + ((q + 100) / 8) * (W - LIP - 11) : W + q, s = e - W;
    P.push(Math.cos(a) * e, height(s, a, e), Math.sin(a) * e); R.push(s, LIP * (0.42 + 0.58 * peel(Math.cos(a), Math.sin(a))));
    if (k) { const b = (k - 1) * seg + j, c = (k - 1) * seg + ((j + 1) % seg); I.push(b, c, b + seg, c, c + seg, b + seg); }
  } });
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('aR', new THREE.Float32BufferAttribute(R, 2)); g.setIndex(I); g.computeVertexNormals(); return g;
}
export const windowMaterial = () => tissue(new THREE.MeshPhysicalMaterial({ roughness: 0.34, side: THREE.DoubleSide }), 'window', {
  attrs: { aR: 'vec2' },
  body: `vec2 p=zhO.xz; float q=v_aR.x, w=v_aR.y, n=zhNoise(p*.5), n2=zhFbm(p*.9); float lip=smoothstep(-w,-w+.4,q), cr=1.-smoothstep(.1,1.,abs(q*2./w+1.));
    vec3 bed=mix(vec3(.07,.24,.02),vec3(.20,.42,.04),smoothstep(.25,.7,n2)); vec3 v=zhVoronoi(p*1.05,0.); bed=mix(bed,vec3(.045,.20,.012),(1.-smoothstep(.2,.42,v.x))*step(.4,v.z)*.7);
    float lam=.5+.5*sin(q*13.+n*4.); vec3 l=mix(vec3(.17,.40,.035),vec3(.36,.56,.10),cr*.7+.4*(n2-.4)); l*=.9+.16*lam; vec3 dots=zhVoronoi(vec2(atan(p.y,p.x)*26.,q*1.6),0.); l=mix(l,vec3(.16,.40,.03),(1.-smoothstep(.12,.4,dots.x))*step(.55,dots.z)*.5);
    vec3 c=mix(bed,l,lip); c*=mix(.4,1.,smoothstep(0.,1.1,abs(q+.1))); c*=mix(.72,1.,smoothstep(0.,.8,abs(q+w)));
    diffuseColor.rgb=c; zhE=c*vec3(.5,.6,.2)*.22; zhR=mix(.66,.42,lip)+.2*(n2-.5);`,
  bump: 'zhNoise(p*1.3)*.16+zhNoise(p*4.5)*.035+zhNoise(p*11.)*.012', bumpF: 11, rim: '#e6ffb0', rimK: 0.16, sss: '#d8f070', sssK: 0.42,
});
