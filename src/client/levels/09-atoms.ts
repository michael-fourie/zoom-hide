import * as THREE from 'three';
import type { LevelFactory } from '../engine/types';
import { fbm3, makeEnv, makeSun, mulberry32, noise3, smoothstep } from '../engine/kit';
import { bakeDetail, haloMesh, hazeDome, motes, qmat, type Haze, type V3 } from './lib/quantum-mat';
import { densitySurface, softHeight, warpGrid, type Atom, type Bond } from './lib/quantum-geo';
import { chlorophyll, nucleons, type Palette } from './lib/quantum-porphyrin';

const PAL: Palette = { C: [0.045, 0.056, 0.056], N: [0.022, 0.085, 0.5], H: [0.56, 0.6, 0.66], O: [0.5, 0.032, 0.022], Mg: [0.7, 0.24, 0.04] };
const S = [0.62, 0.38, 0.035], CL = [0.07, 0.36, 0.13];

/** Interference of electron waves scattered by the magnesium, the nitrogens and a few outside defects. */
const SCATTER: [number, number, number, number, number][] = [ // x, z, wavelength, amplitude, phase
  [0, 0, 1.5, 0.21, 0.4], [9.5, 2.5, 1.6, 0.05, 1.1], [-4.5, 10, 1.55, 0.05, 2.0], [-10.5, -5, 1.6, 0.05, 0.2], [3, -11, 1.5, 0.05, 3.0], [21, 14, 2.6, 0.24, 0], [-24, 9, 2.9, 0.26, 1], [6, -25, 2.7, 0.24, 2],
];
const waves = (x: number, z: number) => { let s = 0; const out = smoothstep(10, 22, Math.hypot(x, z)); for (const [a, b, l, A, ph] of SCATTER) { const w = l > 2 ? out : 1; if (!w) continue; const r = Math.hypot(x - a, z - b); s += (w * A * Math.cos((r / l) * 6.2832 + ph)) / Math.sqrt(1 + r * 0.1); } return s; };

const build: LevelFactory = (ctx) => {
  const { q, rng } = ctx; const time = { value: 0 }; const scene = new THREE.Scene();
  const haze: Haze = { low: [0.012, 0.018, 0.05], mid: [0.045, 0.075, 0.15], high: [0.1, 0.13, 0.27], glow: [0.18, 0.09, 0.09], near: 12.5, far: 38, key: [-0.55, 1, 0.42], time };
  scene.add(hazeDome(haze));
  scene.environment = makeEnv(ctx.renderer, { top: 0x5a72b8, horizon: 0x3a4068, bottom: 0x122038, intensity: 0.5, lights: [
    { dir: [-0.5, 0.9, 0.3], color: 0xfff0dc, size: 0.3, intensity: 5 }, { dir: [0.9, 0.25, -0.5], color: 0x3fc7d8, size: 0.34, intensity: 3.5 }, { dir: [0.2, 0.3, 1], color: 0xb27bff, size: 0.3, intensity: 2.5 }] });
  const sun = makeSun(haze.key, 0xfff1de, 2.7, q(1024, 2048, 2048), 14.5); scene.add(sun);

  /* molecules */
  const mol = chlorophyll(PAL);
  const nearAtoms = mol.atoms;
  const lift = (x: number, z: number) => { let s = 0; for (const a of nearAtoms) { const dx = x - a.p.x, dz = z - a.p.z, d = dx * dx + dz * dz; if (d < 26) s += Math.exp(-d / 5.5) * (a.r * 0.55); } return Math.min(1, s); };
  const floor = (x: number, z: number) => {
    const r = Math.hypot(x, z), out = smoothstep(12, 26, r);
    return -1.35 + waves(x, z) * (1 + out) + 0.42 * lift(x, z) + (fbm3(x * 0.13 + 3, 7, z * 0.13, 3) - 0.44) * (0.22 + out * 6) + out * 0.9;
  };

  const grain = bakeDetail(ctx.renderer, q(512, 1024, 1024), `
    vec2 H(vec2 uv){ float g=0.; // probability stipple: many small dots whose density follows a soft cloud
      float cloud=zhFbmT(uv,5.);
      for(int i=0;i<3;i++){ float per=i==0?46.:i==1?88.:150.; vec3 v=zhVoronoi(uv*per+float(i)*13.,per); float on=step(1.05-cloud*1.15,v.z); g+=on*smoothstep(.36,.08,v.x)*(i==0?.5:i==1?.34:.22); }
      float ridg=1.-abs(zhFbmT(uv+.13,9.)*2.-1.); return vec2(clamp(.22+g*.62+cloud*.22+ridg*.1,0.,1.),g); }`, 0.42);

  const atomMat = (key: string, near: boolean) => qmat(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.37, metalness: 0 }), {
    key, haze, detail: { tex: grain, scale: 0.3, normal: 0.2, albedo: 0.55, rough: 0.5 }, sss: [0.42, 0.36, 0.42],
    vPars: 'attribute vec4 aAux; varying vec4 vAux;', vMain: 'vAux=aAux;', fPars: 'varying vec4 vAux;',
    color: `float qR0=length(vQW); float qFw=fwidth(qR0)*11.; float qAmp=(1.-smoothstep(.7,2.2,qFw))*(.35+.85*zhNoise(vQW*.7+11.))*(1.-smoothstep(9.,18.,qR0));
      vec3 qSrc=vQW-vec3(5.1,0.,0.); float qR1=length(qSrc);
      float qW=(sin(qR0*11.)*.7+sin(qR1*11.)*.35)*qAmp; float qSat=max(max(diffuseColor.r,diffuseColor.g),diffuseColor.b)-min(min(diffuseColor.r,diffuseColor.g),diffuseColor.b);
      vec3 qBase=diffuseColor.rgb; diffuseColor.rgb*=clamp(1.+.3*qW,.45,1.7)*(.72+.5*zhNoise(vQW*.6+4.));
      diffuseColor.rgb+=(1.-qSat)*vec3(.01,.05,.045)*smoothstep(-.1,.6,qW);`,
    normal: `{ vec3 g=(vQW/qR0*cos(qR0*11.)*.7+qSrc/qR1*cos(qR1*11.)*.35)*qAmp; g-=qWN*dot(g,qWN); qWN=normalize(qWN-g*.2); } roughnessFactor=clamp(roughnessFactor-.12*qW,.14,1.);`,
    emit: `vec3 qTint=qBase/(max(max(qBase.r,qBase.g),qBase.b)+.04); float qShell=pow(qF,2.4)*(.8+.5*qW);
      totalEmissiveRadiance+=(qTint*.4+vec3(.0,.13,.12)*(1.-qSat))*qShell;
      ${near ? `{ float g=vAux.y; float up=length(vQW.xz); float t=.93+.07*sin(uT*1.7+vQW.x*2.+vQW.z*3.);
        float core=smoothstep(.62,.95,g)*step(up,2.6); float hot=exp(-pow(max(up-.95,0.)/.42,1.2));
        float gran=.55+.9*qD.b;
        totalEmissiveRadiance+=core*t*gran*(vec3(.2,.045,.006)*(1.-.4*qF)+vec3(1.25,.48,.11)*hot*smoothstep(.8,1.05,up));
        float well=core*(1.-smoothstep(.72,.98,up)); diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.05,.03,.12),well);
        totalEmissiveRadiance=mix(totalEmissiveRadiance,vec3(.045,.028,.13)*(.5+qD.b)+vec3(.45,.1,.12)*smoothstep(.55,.9,up),well); }` : ''}`,
  });
  const main = new THREE.Mesh(densitySurface(mol.atoms, mol.bonds, q(0.3, 0.2, 0.166), 0.34), atomMat('atom', true));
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
  const place = (m: { atoms: Atom[]; bonds: Bond[] }, spots: Put[], far: Put[]) => {
    const all = [...spots, ...far]; if (!all.length) return; const o = new THREE.Object3D();
    const mk = (list: Put[], geo: THREE.BufferGeometry, mat: THREE.Material) => { const im = new THREE.InstancedMesh(geo, mat, list.length); list.forEach((s, i) => { o.position.set(s[0], floor(s[0], s[1]) + s[2], s[1]); o.rotation.set(s[4], s[3], s[4] * 0.6, 'YXZ'); o.scale.setScalar(s[5]); o.updateMatrix(); im.setMatrixAt(i, o.matrix); }); im.computeBoundingSphere(); return im; };
    const v = mk(all, densitySurface(m.atoms, m.bonds, q(0.3, 0.22, 0.18), 0.3), nbMat); v.castShadow = v.receiveShadow = true; scene.add(v);
    if (spots.length) { const p = mk(spots, densitySurface(m.atoms, m.bonds, 0.4, 0.3), nbMat); p.visible = false; scene.add(p); picks.push(p); }
  };
  const nbMat = atomMat('nb', false); const picks: THREE.Object3D[] = [proxy];
  const farRing = (n: number, r0: number, r1: number, sink: number, tilt: number): Put[] => Array.from({ length: n }, () => { const a = rng() * 6.283, r = r0 + rng() * (r1 - r0); return [Math.cos(a) * r, Math.sin(a) * r, sink + rng() * 0.6, rng() * 6.28, (rng() - 0.5) * tilt, 1] as Put; });
  place(water, [[9.4, -4.4, 0.85, 0.6, 0.25, 1], [-4.2, -9.6, 0.8, 2.6, -0.3, 1], [-9.9, 4.2, 0.85, 4.4, 0.35, 1], [3.6, 3.4, 0.35, 0.9, -0.2, 0.62]], farRing(9, 17, 30, 0.6, 1.4));
  place(thio, [[-9.0, 9.6, 1.0, 0.5, 0.05, 1]], farRing(3, 20, 30, 0.7, 0.7));
  place(ion(CL, 1.75), [[9.9, 4.6, 0.8, 0, 0, 1], [-9.7, -7.4, 0.5, 0, 0, 1]], farRing(4, 18, 30, 0.5, 0));

  /* whole neighbouring rings, tilting away into the haze */
  { const lo = chlorophyll(PAL, false); const g = densitySurface(lo.atoms, lo.bonds, q(0.85, 0.6, 0.5), 0.36); const spots: [number, number, number, number, number, number][] = [
      [27, 1.5, 3, 0.3, 0.5, 0.35], [15, 1.2, 25, 1.2, -0.45, 0.3], [-19, 2.2, 20, 2.3, 0.35, 0.6], [-28, 1, -5, 0.8, 0.25, -0.5], [-12, 1.5, -26, 2.9, -0.6, 0.2], [16, 2.5, -23, 0.1, -0.5, -0.4], [36, 4, 24, 1, 0.4, 0.4], [-38, 5, 20, 1, 0.8, -0.4]];
    const im = new THREE.InstancedMesh(g, nbMat, spots.length); const o = new THREE.Object3D(); spots.forEach((s, i) => { o.position.set(s[0], s[1], s[2]); o.rotation.set(s[4], s[3], s[5], 'YXZ'); o.updateMatrix(); im.setMatrixAt(i, o.matrix); }); im.computeBoundingSphere(); im.receiveShadow = true; scene.add(im); }

  /* the scanning-tunnelling landscape */
  const ramp = [[-0.42, 0.018, 0.028, 0.105], [-0.12, 0.03, 0.11, 0.25], [0.08, 0.055, 0.29, 0.35], [0.26, 0.4, 0.42, 0.42], [0.5, 0.78, 0.6, 0.38]];
  const pick = (h: number, i: number) => { for (let k = 1; k < ramp.length; k++) if (h < ramp[k][0]) { const t = Math.max(0, (h - ramp[k - 1][0]) / (ramp[k][0] - ramp[k - 1][0])); return ramp[k - 1][i] + (ramp[k][i] - ramp[k - 1][i]) * t; } return ramp[ramp.length - 1][i]; };
  const paint = (x: number, z: number, c: THREE.Color) => {
    const h = floor(x, z), w = waves(x, z) * 1.35 + 0.02, v = smoothstep(0.42, 0.62, noise3(x * 0.16 + 9, 2, z * 0.16)), oc = 1 - 0.5 * lift(x, z);
    c.setRGB((pick(w, 0) + v * 0.13) * oc, pick(w, 1) * (1 - v * 0.55) * oc, (pick(w, 2) + v * 0.12) * oc); return h;
  };
  const floorMesh = new THREE.Mesh(warpGrid(11, 62, q(0.25, 0.16, 0.13), q(22, 30, 40), paint), qmat(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.36, metalness: 0.25 }), {
    key: 'stm', haze, detail: { tex: grain, scale: 0.17, normal: 0.3, albedo: 0.5, rough: 0.5 }, sss: [0.7, 1, 1.3], rim: { color: [0.05, 0.1, 0.17], power: 3 },
  }));
  floorMesh.receiveShadow = true; scene.add(floorMesh);
  const floorPick = new THREE.Mesh(warpGrid(11, 16, 0.25, 5, (x, z) => floor(x, z))); floorPick.visible = false; scene.add(floorPick); picks.push(floorPick);

  /* the nucleus, glimpsed inside the magnesium */
  const mg = mol.atoms[0]; const anchor = new THREE.Vector3(0, mg.p.y + mg.r + 0.012, 0);
  { const ns = nucleons(); const im = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, q(3, 4, 5)), qmat(new THREE.MeshStandardMaterial({ roughness: 0.5 }), { key: 'mini', haze, sss: [1, 1, 1], detail: { tex: grain, scale: 1.7, normal: 0.5, albedo: 0.9, rough: 0.2 }, emit: 'totalEmissiveRadiance+=diffuseColor.rgb*(.3+.9*pow(qF,2.));' }), ns.length);
    const o = new THREE.Object3D(), c = new THREE.Color(); ns.forEach((n, i) => { o.position.copy(n.p).divideScalar(20).add(anchor); o.scale.setScalar(n.r / 20); o.updateMatrix(); im.setMatrixAt(i, o.matrix); im.setColorAt(i, n.proton ? c.setRGB(0.52, 0.12, 0.03) : c.setRGB(0.07, 0.24, 0.5)); }); im.receiveShadow = true; im.computeBoundingSphere(); scene.add(im); }
  const lamp = new THREE.PointLight(0xff9a48, 26, 9, 1.9); lamp.position.set(0, 3.1, 0); scene.add(lamp);

  const r2 = mulberry32(909); const halos: { p: THREE.Vector3; r: number; c: V3; a: number; seed: number }[] = [{ p: new THREE.Vector3(0, 0, 0), r: 5.4, c: [1, 0.42, 0.14], a: 0.3, seed: 0.3 }];
  for (const a of mol.atoms) if (a.glow && a.glow < 0.9) halos.push({ p: a.p.clone(), r: 3, c: [0.08, 0.24, 1], a: 0.09, seed: r2() });
  for (let i = 0; i < q(6, 12, 16); i++) { const a = r2() * 6.283, r = 17 + r2() * 20; halos.push({ p: new THREE.Vector3(Math.cos(a) * r, 2 + r2() * 5, Math.sin(a) * r), r: 6 + r2() * 7, c: r2() > 0.35 ? [0.16, 0.24, 0.6] : [0.5, 0.24, 0.16], a: 0.11, seed: r2() }); }
  scene.add(haloMesh(halos, time, haze, -0.42)); scene.add(motes(q(150, 400, 700), r2, time, [34, 9, 34], -0.5, [0.7, 0.85, 1.1], 0.045));

  const topOf = (x: number, z: number) => { let h = floor(x, z); for (const a of mol.atoms) { const d = a.r * a.r - (x - a.p.x) ** 2 - (z - a.p.z) ** 2; if (d > 0) h = Math.max(h, a.p.y + Math.sqrt(d) * 0.9); } return h; };
  const soft = softHeight(topOf);
  return {
    scene, anchor, sun, pickables: picks, pitch: 50,
    heightAt: (x, z) => { const t = 1 - smoothstep(0.7, 2.2, Math.hypot(x, z)); return soft(x, z) * (1 - t) + anchor.y * t; },
    look: { bloom: 0.34, bloomThreshold: 1.05, vignette: 0.32, saturation: 1.06, contrast: 1.1, ao: 0.9, dof: 0.35 },
    update: (f) => { time.value = f.time; },
  };
};
export default build;
