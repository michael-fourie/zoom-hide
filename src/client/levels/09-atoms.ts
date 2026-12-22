import * as THREE from 'three';
import type { LevelFactory } from '../engine/types';
import { clamp, fbm3, noise3, smoothstep } from '../engine/kit';
import { bakeDetail, MGSKIN, molEnv, molSun, qmat, still } from './lib/quantum-mat';
import { densitySurface, rimmedDisc, softHeight, type Atom, type Bond } from './lib/quantum-geo';
import { chlorophyll, CHL as PAL } from './lib/quantum-porphyrin';

const S = [0.62, 0.38, 0.035], CL = [0.07, 0.36, 0.13];

/** Interference of electron waves scattered by the magnesium, the nitrogens and a few outside defects. */
const SCATTER: [number, number, number, number, number][] = [ // x, z, wavelength, amplitude, phase
  [0, 0, 1.5, 0.21, 0.4], [9.5, 2.5, 1.6, 0.05, 1.1], [-4.5, 10, 1.55, 0.05, 2.0], [-10.5, -5, 1.6, 0.05, 0.2], [3, -11, 1.5, 0.05, 3.0],
];
const waves = (x: number, z: number) => { let s = 0; for (const [a, b, l, A, ph] of SCATTER) { const r = Math.hypot(x - a, z - b); s += (A * Math.cos((r / l) * 6.2832 + ph)) / Math.sqrt(1 + r * 0.1); } return s; };

const build: LevelFactory = (ctx) => {
  const { q } = ctx; const time = { value: 0 }; const scene = new THREE.Scene();
  const haze = still(time); scene.environment = molEnv(ctx.renderer); const sun = molSun(q(1024, 2048, 2048), 18); scene.add(sun);

  /* molecules */
  const mol = chlorophyll(PAL);
  const nearAtoms = mol.atoms;
  const lift = (x: number, z: number) => { let s = 0; for (const a of nearAtoms) { const dx = x - a.p.x, dz = z - a.p.z, d = dx * dx + dz * dz; if (d < 26) s += Math.exp(-d / 5.5) * (a.r * 0.55); } return Math.min(1, s); };
  /** The ring's own electron cloud: a rippled cushion that ends where the molecule does. */
  const EN = 720, rim = Float32Array.from({ length: EN }, (_, i) => { const a = (i / EN) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a); let R = 0; for (const m of nearAtoms) { const t = m.p.x * c + m.p.z * s, d = 3.5 ** 2 - (m.p.z * c - m.p.x * s) ** 2; if (d > 0) R = Math.max(R, t + Math.sqrt(d)); } return clamp(R, 13, 16.6); });
  for (let k = 0; k < 90; k++) { const o = rim.slice(); for (let i = 0; i < EN; i++) rim[i] = (o[(i + EN - 1) % EN] + 2 * o[i] + o[(i + 1) % EN]) / 4; }
  const edge = (a: number) => { const u = (((a / (Math.PI * 2)) % 1) + 1) % 1 * EN, i = Math.floor(u) % EN, f = u - Math.floor(u); return rim[i] * (1 - f) + rim[(i + 1) % EN] * f; };
  const floor = (x: number, z: number) => { const r = Math.hypot(x, z), R = edge(Math.atan2(z, x)), t = clamp((r - R + 4.2) / 4.2, 0, 1);
    return -1.35 + waves(x, z) * (1 - 0.75 * t) + 0.42 * lift(x, z) + (fbm3(x * 0.13 + 3, 7, z * 0.13, 3) - 0.44) * 0.5 - 4.4 * (1 - Math.sqrt(1 - t * t)); };

  const grain = bakeDetail(ctx.renderer, q(512, 1024, 1024), `
    vec2 H(vec2 uv){ float g=0.; // probability stipple: many small dots whose density follows a soft cloud
      float cloud=zhFbmT(uv,5.);
      for(int i=0;i<3;i++){ float per=i==0?46.:i==1?88.:150.; vec3 v=zhVoronoi(uv*per+float(i)*13.,per); float on=step(1.05-cloud*1.15,v.z); g+=on*smoothstep(.36,.08,v.x)*(i==0?.5:i==1?.34:.22); }
      float ridg=1.-abs(zhFbmT(uv+.13,9.)*2.-1.); return vec2(clamp(.22+g*.62+cloud*.22+ridg*.1,0.,1.),g); }`, 0.42);

  const mg = mol.atoms[0], anchor = new THREE.Vector3(0, mg.p.y + mg.r + 0.006, 0);
  const atomMat = (key: string) => qmat(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.37, metalness: 0 }), {
    key, haze, detail: { tex: grain, scale: 0.3, normal: 0.2, albedo: 0.55, rough: 0.5 }, sss: [0.42, 0.36, 0.42],
    vPars: 'attribute vec4 aAux; varying vec4 vAux;', vMain: 'vAux=aAux;', uniforms: { uTop: { value: anchor } }, fPars: `varying vec4 vAux; uniform vec3 uTop; ${MGSKIN}`,
    color: `float qMgW=smoothstep(.6,.95,vAux.y); vec3 qP10=(vQW-uTop)*20.; vec2 qM=vec2(0.); if(qMgW>0.) qM=qMg(qP10);
      float qR0=length(vQW); float qFw=fwidth(qR0)*11.; float qAmp=(1.-smoothstep(.7,2.2,qFw))*(.35+.85*zhNoise(vQW*.7+11.))*(1.-smoothstep(9.,18.,qR0));
      vec3 qSrc=vQW-vec3(5.1,0.,0.); float qR1=length(qSrc);
      float qW=(sin(qR0*11.)*.7+sin(qR1*11.)*.35)*qAmp*.55; float qSat=max(max(diffuseColor.r,diffuseColor.g),diffuseColor.b)-min(min(diffuseColor.r,diffuseColor.g),diffuseColor.b);
      vec3 qBase=diffuseColor.rgb; diffuseColor.rgb*=clamp(1.+.3*qW,.45,1.7)*(.72+.5*zhNoise(vQW*.6+4.));
      diffuseColor.rgb=mix(diffuseColor.rgb,qMgCol(qM),qMgW);`,
    normal: `{ vec3 g=(vQW/qR0*cos(qR0*11.)*.7+qSrc/qR1*cos(qR1*11.)*.35)*qAmp*.55; g-=qWN*dot(g,qWN); qWN=normalize(qWN-g*.2); } roughnessFactor=clamp(roughnessFactor-.12*qW,.14,1.);
      if(qMgW>0.){ vec3 n=qMgBump(inverseTransformDirection(normal,viewMatrix),qP10); qWN=normalize(mix(qWN,n,qMgW)); roughnessFactor=mix(roughnessFactor,.56,qMgW); }`,
    emit: 'totalEmissiveRadiance+=qBase*.45*pow(qF,2.6)*(1.-qMgW)+qMgGlow(qM,qF)*qMgW;',
  });
  const main = new THREE.Mesh(densitySurface(mol.atoms, mol.bonds, q(0.3, 0.2, 0.166), 0.34), atomMat('atom'));
  main.castShadow = main.receiveShadow = true; scene.add(main);
  const proxy = new THREE.Mesh(densitySurface(mol.atoms, mol.bonds, 0.42, 0.34)); proxy.visible = false; scene.add(proxy);

  /* small neighbours resting in the density: water, a thioether side chain, ions */
  const at = (c: number[], r: number, x: number, y: number, z: number): Atom => ({ p: new THREE.Vector3(x, y, z), r, c: new THREE.Color().setRGB(c[0], c[1], c[2]) });
  const water = { atoms: [at(PAL.O, 1.32, 0, 0, 0), at(PAL.H, 0.88, 1.45, 0.25, 1.15), at(PAL.H, 0.88, -1.5, 0.3, 1.1)], bonds: [{ a: 0, b: 1, r: 0.6 }, { a: 0, b: 2, r: 0.6 }] as Bond[] };
  const thio = (() => { const a: Atom[] = [], b: Bond[] = []; const spine: [number[], number, number, number, number][] = [[PAL.C, 1.3, 0, 0, 0], [PAL.C, 1.3, 2.9, 0.5, 1.7], [S, 1.62, 6.3, 0.2, 0.5], [PAL.C, 1.3, 8.9, 0.6, 3.0]];
    spine.forEach(([c, r, x, y, z], i) => { a.push(at(c, r, x, y, z)); if (i) b.push({ a: a.length === 0 ? 0 : i - 1, b: i, r: 0.74 }); });
    for (const [f, x, y, z] of [[0, -1.5, 1.1, 1.3], [0, -1.2, 0.8, -1.7], [0, 0.5, 1.9, -0.6], [1, 2.6, 2.0, 3.1], [1, 2.4, -0.8, 3.3], [3, 8.2, 1.0, 5.0], [3, 10.6, 1.7, 3.3], [3, 10.1, -0.8, 2.7]]) { a.push(at(PAL.H, 0.86, x, y, z)); b.push({ a: f, b: a.length - 1, r: 0.5 }); } return { atoms: a, bonds: b }; })();
  const ion = (c: number[], r: number) => ({ atoms: [at(c, r, 0, 0, 0)], bonds: [] as Bond[] });
  type Put = [number, number, number, number, number, number]; // x, z, sink, yaw, tilt, scale
  const place = (m: { atoms: Atom[]; bonds: Bond[] }, spots: Put[]) => {
    const o = new THREE.Object3D();
    const mk = (list: Put[], geo: THREE.BufferGeometry, mat: THREE.Material) => { const im = new THREE.InstancedMesh(geo, mat, list.length); list.forEach((s, i) => { o.position.set(s[0], floor(s[0], s[1]) + s[2], s[1]); o.rotation.set(s[4], s[3], s[4] * 0.6, 'YXZ'); o.scale.setScalar(s[5]); o.updateMatrix(); im.setMatrixAt(i, o.matrix); }); im.computeBoundingSphere(); return im; };
    const v = mk(spots, densitySurface(m.atoms, m.bonds, q(0.3, 0.22, 0.18), 0.3), nbMat); v.castShadow = v.receiveShadow = true; scene.add(v);
    { const p = mk(spots, densitySurface(m.atoms, m.bonds, 0.4, 0.3), nbMat); p.visible = false; scene.add(p); picks.push(p); }
  };
  const nbMat = atomMat('nb'); const picks: THREE.Object3D[] = [proxy];
  place(water, [[9.4, -4.4, 0.85, 0.6, 0.25, 1], [-4.2, -9.6, 0.8, 2.6, -0.3, 1], [-9.9, 4.2, 0.85, 4.4, 0.35, 1], [3.6, 3.4, 0.35, 0.9, -0.2, 0.62]]);
  place(thio, [[-9.0, 9.6, 1.0, 0.5, 0.05, 1]]);
  place(ion(CL, 1.75), [[9.9, 4.6, 1.0, 0, 0, 1], [-9.3, -8.2, 1.5, 0, 0, 1]]);

  /* the cushion */
  const deep = [0.01, 0.045, 0.03], mid = [0.03, 0.135, 0.06], crest = [0.13, 0.27, 0.1];
  const paint = (x: number, z: number, c: THREE.Color) => {
    const h = floor(x, z), w = waves(x, z), r = Math.hypot(x, z), R = edge(Math.atan2(z, x)), k = smoothstep(-0.3, 0.02, w), m = smoothstep(0.02, 0.34, w), oc = 1 - 0.45 * lift(x, z), heart = 1 - smoothstep(4, 9.5, r + 4 * (noise3(x * 0.3, 5, z * 0.3) - 0.5)), v = smoothstep(0.5, 0.68, noise3(x * 0.2 + 9, 2, z * 0.2)) * (1 - smoothstep(R - 5, R - 2, r)), warm = 1 - smoothstep(2.2, 4.6, r);
    const f = (i: number, blue: number, plum: number, glow: number) => { let q = deep[i] + (mid[i] - deep[i]) * k + (crest[i] - mid[i]) * m; q *= 1 + (blue - 1) * heart * 0.85; q *= 1 + (plum - 1) * v; return (q + glow * warm * (0.3 + 0.7 * k)) * oc; };
    c.setRGB(f(0, 0.55, 3.4, 0.16), f(1, 0.9, 0.62, 0.05), f(2, 3.1, 1.9, 0)); return h;
  };
  const floorMesh = new THREE.Mesh(rimmedDisc(edge, q(300, 480, 600), q(56, 90, 110), paint), qmat(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.52 }), { key: 'stm', haze, detail: { tex: grain, scale: 0.17, normal: 0.15, albedo: 0.45, rough: 0.5 }, sss: [0.4, 0.45, 0.5], emit: 'totalEmissiveRadiance+=diffuseColor.rgb*.5*pow(qF,2.6);' }));
  floorMesh.castShadow = floorMesh.receiveShadow = true; scene.add(floorMesh);
  const floorPick = new THREE.Mesh(rimmedDisc(edge, 200, 60, (x, z) => floor(x, z))); floorPick.visible = false; scene.add(floorPick); picks.push(floorPick);

  const topOf = (x: number, z: number) => { let h = floor(x, z); for (const a of mol.atoms) { const d = a.r * a.r - (x - a.p.x) ** 2 - (z - a.p.z) ** 2; if (d > 0) h = Math.max(h, a.p.y + Math.sqrt(d) * 0.9); } return h; };
  const soft = softHeight(topOf);
  return {
    scene, anchor, sun, pickables: picks, pitch: 50,
    heightAt: (x, z) => { const t = 1 - smoothstep(0.7, 2.2, Math.hypot(x, z)); return soft(x, z) * (1 - t) + anchor.y * t; },
    cutout: true, rim: { inner: 34, outer: 35 }, look: { contrast: 1.04 },
    update: (f) => { time.value = f.time; },
  };
};
export default build;
