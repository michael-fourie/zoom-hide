import * as THREE from 'three';
import type { LevelFactory } from '../engine/types';
import { fbm3, makeEnv, makeSun, mulberry32, noise3, smoothstep } from '../engine/kit';
import { bakeDetail, haloMesh, hazeDome, motes, qmat, type Haze, type V3 } from './lib/quantum-mat';
import { Builder, curveKnots, softHeight, sphereMesh, warpGrid } from './lib/quantum-geo';
import { nucleons } from './lib/quantum-porphyrin';

const smax = (a: number, b: number, k: number) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.max(a, b) + h * h * k * 0.25; };

const build: LevelFactory = (ctx) => {
  const { q, rng } = ctx; const time = { value: 0 }; const scene = new THREE.Scene();
  const haze: Haze = { low: [0.008, 0.006, 0.035], mid: [0.026, 0.02, 0.1], high: [0.06, 0.045, 0.21], glow: [0.4, 0.12, 0.09], near: 14, far: 42, key: [0.5, 1, 0.5], time };
  scene.add(hazeDome(haze));
  scene.environment = makeEnv(ctx.renderer, { top: 0x625cc0, horizon: 0x43305f, bottom: 0x1c1040, intensity: 0.5, lights: [
    { dir: [0.5, 0.9, 0.4], color: 0xffeedd, size: 0.3, intensity: 5 }, { dir: [-0.9, 0.3, -0.4], color: 0x4fa8ff, size: 0.34, intensity: 3.5 }, { dir: [-0.3, 0.2, 1], color: 0xff6a3a, size: 0.3, intensity: 3 }] });
  const sun = makeSun(haze.key, 0xfff0e2, 2.7, q(1024, 2048, 2048), 15); scene.add(sun);
  const ns = nucleons();

  /* gluon field terrain, drawn up into a meniscus around each nucleon */
  const base = (x: number, z: number) => { const r = Math.hypot(x, z), out = smoothstep(12, 30, r); const w = fbm3(x * 0.2 + 5, 1, z * 0.2, 2) * 3; const cell = 1 - Math.abs(noise3(x * 0.42 + w, 4, z * 0.42 - w) * 2 - 1);
    return -1.5 + (fbm3(x * 0.12, 9, z * 0.12, 2) - 0.375) * (1.6 + out * 6) + cell * cell * 0.42 * (1 - smoothstep(18, 30, r)) + out * 1.6; };
  const field = (x: number, z: number) => { let h = base(x, z); for (const n of ns) { const d = Math.hypot(x - n.p.x, z - n.p.z), R = n.r - 0.12; if (d < R * 1.35) { const s = d < R * 0.96 ? n.p.y + Math.sqrt(R * R - d * d) : n.p.y + R * 0.28 - (d - R * 0.96) * 3.4; h = smax(h, s - 0.12, 0.9); } } return h; };

  const plasma = bakeDetail(ctx.renderer, q(512, 1024, 1024), `
    vec2 H(vec2 uv){ vec2 w=vec2(zhFbmT(uv+.17,4.),zhFbmT(uv+.61,4.))-.5; vec2 p=uv+w*.34; vec2 w2=vec2(zhFbmT(p+.31,7.),zhFbmT(p+.83,7.))-.5; p+=w2*.12;
      float a=1.-abs(zhFbmT(p,6.)*2.-1.), b=1.-abs(zhFbmT(p*1.+.4,14.)*2.-1.); float fine=zhFbmT(uv,40.);
      float fil=pow(clamp(a,0.,1.),7.); float h=.62-.42*fil+.26*(b*b-.5)+.2*(fine-.5); return vec2(clamp(h,0.,1.),clamp(fil*(.55+.7*b),0.,1.)); }`, 0.5);

  /* nucleons */
  const nucGeo = (detail: number, disp: boolean) => {
    const s = sphereMesh(detail), n = s.p.length / 3, N = ns.length; const pos = new Float32Array(n * N * 3), nor = new Float32Array(n * N * 3), off = new Float32Array(n * N * 4), idx: number[] = [];
    ns.forEach((u, k) => { const S = u.seed * 50; const radius = (x: number, y: number, z: number) => { if (!disp) return u.r; const w = noise3(x * 1.6 + S, y * 1.6, z * 1.6) * 1.8; const g = 1 - Math.abs(fbm3(x * 2.1 + S + w, y * 2.1 + w, z * 2.1, 3) * 2.2 - 1); return u.r + 0.05 - 0.13 * g ** 5; };
      const e = 0.02;
      for (let i = 0; i < n; i++) { const x = s.p[i * 3], y = s.p[i * 3 + 1], z = s.p[i * 3 + 2], o = (k * n + i) * 3; const r = radius(x, y, z); pos.set([u.p.x + x * r, u.p.y + y * r, u.p.z + z * r], o);
        if (disp) { const gx = (radius(x + e, y, z) - r) / e, gy = (radius(x, y + e, z) - r) / e, gz = (radius(x, y, z + e) - r) / e, gd = gx * x + gy * y + gz * z; let a = x - (gx - gd * x) / u.r, b = y - (gy - gd * y) / u.r, c = z - (gz - gd * z) / u.r; const l = Math.hypot(a, b, c); nor.set([a / l, b / l, c / l], o); } else nor.set([x, y, z], o);
        off.set([x * r, y * r, z * r, (u.proton ? 1 : 0) + u.seed * 0.9], (k * n + i) * 4); }
      for (const i of s.idx) idx.push(i + k * n); });
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); g.setAttribute('aO', new THREE.BufferAttribute(off, 4)); g.setIndex(idx); g.computeBoundingSphere(); return g;
  };
  const nucMat = qmat(new THREE.MeshStandardMaterial({ roughness: 0.46 }), {
    key: 'nucleon', haze, detail: { tex: plasma, scale: 0.21, normal: 0.62, albedo: 0.5, rough: 0.3 }, sss: [0.4, 0.34, 0.4],
    vPars: 'attribute vec4 aO; varying vec4 vO;', vMain: 'vO=aO;', fPars: 'varying vec4 vO;',
    color: `float qP=step(1.,vO.w); float qS=fract(vO.w/ .9*.9)-0.; float qBig=zhNoise(vO.xyz*.62+vO.w*31.); float qMid=zhNoise(vO.xyz*1.7-vO.w*17.);
      vec3 ember=mix(mix(vec3(.17,.022,.012),vec3(.58,.125,.03),smoothstep(.2,.55,qBig)),vec3(.78,.42,.2),smoothstep(.55,.95,qBig*.7+qMid*.45));
      vec3 ice=mix(mix(vec3(.012,.045,.17),vec3(.07,.25,.52),smoothstep(.2,.55,qBig)),vec3(.5,.7,.82),smoothstep(.55,.95,qBig*.7+qMid*.45));
      diffuseColor.rgb*=mix(ice,ember,qP)*(1.-.55*qD.a);`,
    emit: `{ vec3 warm=vec3(1.5,.42,.09),cool=vec3(.22,.75,1.5); float fl=.72+.28*sin(uT*1.1+qBig*18.+vO.w*20.);
      float fil=smoothstep(.34,.95,qD.a); totalEmissiveRadiance+=mix(cool,warm,qP)*fil*fl*.85;
      vec3 rd=-qV; float an=uT*.13+vO.w*21.; vec3 g=vec3(0.);
      for(int i=0;i<3;i++){ float a=an+float(i)*2.0944; vec3 c=vec3(cos(a),.42*sin(a*1.3+vO.w*7.)+.12,sin(a))*1.12; vec3 w=c-vO.xyz; float t=max(dot(w,rd),0.); float d2=dot(w,w)-t*t; g+=exp(-d2*7.)*(i==0?vec3(1.,.3,.22):i==1?vec3(.3,1.,.45):vec3(.35,.42,1.)); }
      totalEmissiveRadiance+=g*mix(vec3(.42,.5,.62),vec3(.7,.42,.34),qP)*(1.-.5*qF);
      totalEmissiveRadiance+=mix(vec3(.12,.32,.62),vec3(.68,.2,.07),qP)*pow(qF,2.8)*.9; }`,
  });
  const nuc = new THREE.Mesh(nucGeo(q(9, 16, 21), true), nucMat); nuc.castShadow = nuc.receiveShadow = true; scene.add(nuc);
  const nucPick = new THREE.Mesh(nucGeo(7, false)); nucPick.visible = false; scene.add(nucPick);

  /* terrain */
  const dark = new THREE.Color().setRGB(0.016, 0.012, 0.075), violet = new THREE.Color().setRGB(0.085, 0.045, 0.27), teal = new THREE.Color().setRGB(0.02, 0.17, 0.24), rose = new THREE.Color().setRGB(0.32, 0.06, 0.17);
  const paint = (x: number, z: number, c: THREE.Color) => { const h = field(x, z), b = base(x, z), r = Math.hypot(x, z); const k = smoothstep(-1.9, -0.7, h); c.copy(dark).lerp(violet, k).lerp(teal, 0.8 * smoothstep(0.45, 0.8, noise3(x * 0.13 + 3, 3, z * 0.13))).lerp(rose, 0.85 * (1 - smoothstep(9, 15, r + 5 * noise3(x * 0.3, 8, z * 0.3))));
    c.multiplyScalar(0.55 + 0.45 * (1 - smoothstep(11, 17, r))).multiplyScalar(1 - 0.35 * smoothstep(0.1, 0.9, h - b)); return h; };
  const ground = new THREE.Mesh(warpGrid(12, 64, q(0.27, 0.17, 0.135), q(24, 32, 40), paint), qmat(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.1 }), {
    key: 'gluon', haze, detail: { tex: plasma, scale: 0.075, normal: 0.5, albedo: 0.7, rough: 0.4 }, sss: [0.3, 0.25, 0.4], rim: { color: [0.1, 0.06, 0.24], power: 2.6 },
    emit: `{ float fl=.7+.3*sin(uT*.8+vQW.x*.7+vQW.z*.9); float r=length(vQW.xz); float hot=1.-smoothstep(6.,17.,r); vec3 b2; float fine=qTri(tQD,vQW*.23+.4,qN,b2).a; qWN=normalize(qWN+b2*.3);
      float v=pow(qD.a,1.4)*(1.6+.4*hot)+.5*fine*fine; totalEmissiveRadiance+=mix(vec3(.08,.3,1.),vec3(1.2,.22,.42),hot)*v*fl*(.45+.55*hot)*(.4+1.2*zhNoise(vQW.xz*.22)); }`,
  }));
  ground.receiveShadow = true; scene.add(ground);
  const groundPick = new THREE.Mesh(warpGrid(12, 16, 0.32, 5, (x, z) => field(x, z))); groundPick.visible = false; scene.add(groundPick);

  /* flux tubes: twisted gluon cords bridging neighbouring nucleons */
  const b = new Builder(), bp = new Builder(); const emberC = new THREE.Color().setRGB(0.85, 0.34, 0.1), iceC = new THREE.Color().setRGB(0.22, 0.55, 0.85), gold = new THREE.Color().setRGB(0.6, 0.33, 0.1), rosy = new THREE.Color().setRGB(0.42, 0.07, 0.24);
  for (let i = 0; i < ns.length; i++) for (let j = 0; j < i; j++) {
    const A = ns[i], B = ns[j], d = A.p.distanceTo(B.p); if (d > (A.r + B.r) * 1.04) continue;
    const ax = B.p.clone().sub(A.p).normalize(), up = new THREE.Vector3(0, 1, 0).addScaledVector(ax, -ax.y).normalize(); const cA = A.proton ? emberC : iceC, cB = B.proton ? emberC : iceC;
    for (let s = 0; s < 7; s++) {
      const thick = s === 0, side = up.clone().applyAxisAngle(ax, (rng() - 0.5) * 2.5), w = 0.24 + rng() * 0.36, R = thick ? 0.085 + rng() * 0.05 : 0.018 + rng() * 0.028, sa = (rng() - 0.5) * 0.5, sb = (rng() - 0.5) * 0.5;
      const on = (n: typeof A, dir: number, t: number, l: number, sk: number) => side.clone().applyAxisAngle(ax, sk).multiplyScalar(Math.cos(t)).addScaledVector(ax, dir * Math.sin(t)).multiplyScalar(n.r + l).add(n.p);
      const t1 = Math.PI / 2 - w, mid = on(A, 1, t1, 0.02, 0).lerp(on(B, -1, t1, 0.02, 0), 0.5); const lane = [on(A, 1, t1 - 0.34, -0.08, sa), on(A, 1, t1 - 0.12, 0.03, sa * 0.5), mid, on(B, -1, t1 - 0.12, 0.03, sb * 0.5), on(B, -1, t1 - 0.34, -0.08, sb)];
      const len = mid.distanceTo(lane[0]) * 2, flare = (u: number) => R * (0.75 + (thick ? 0.9 : 2) * Math.abs(2 * u - 1) ** 3);
      if (!thick && s > q(3, 5, 6)) continue;
      b.sweep(curveKnots(lane, Math.max(6, Math.ceil(len * q(3, 5, 7))), (u) => ({ r: flare(u), c: cA.clone().lerp(cB, smoothstep(0.25, 0.75, u)), a: 1 - Math.abs(2 * u - 1) })), thick ? q(6, 8, 10) : q(4, 5, 6));
      if (thick) bp.sweep(curveKnots(lane, 8, (u) => ({ r: flare(u), c: cA })), 6);
    }
  }
  /* flux roots: the field streaming outward from the nucleus and branching into the dark */
  const root = (x: number, z: number, dir: number, len: number, R: number, depth: number, c: THREE.Color) => {
    const pts: THREE.Vector3[] = []; let a = dir; const n = Math.max(4, Math.round(len / 1.1)); const kids: [number, number, number, number][] = [];
    for (let i = 0; i <= n; i++) { const t = i / n; pts.push(new THREE.Vector3(x, field(x, z) + R * (0.55 - 1.1 * t * t), z)); a += (rng() - 0.5) * 0.75 + Math.sin(dir - a) * 0.3; x += (Math.cos(a) * len) / n; z += (Math.sin(a) * len) / n; if (depth && i > 1 && i < n - 1 && kids.length < 2 && rng() < 0.4) kids.push([x, z, a + (rng() < 0.5 ? -0.75 : 0.75), t]); }
    b.sweep(curveKnots(pts, Math.ceil(len * q(2.2, 3.4, 5)), (u) => ({ r: R * (1 - 0.8 * u) * (0.9 + 0.2 * noise3(u * len * 1.3, x, 1)), c, a: 0.12 + 0.5 * u })), q(6, 9, 12)); if (Math.hypot(pts[0].x, pts[0].z) < 13) bp.sweep(curveKnots(pts, Math.ceil(len * 1.5), (u) => ({ r: R * (1 - 0.8 * u), c })), 6);
    for (const k of kids) root(k[0], k[1], k[2], len * 0.55, R * (1 - 0.8 * k[3]) * 0.75, depth - 1, c);
  };
  for (let i = 0; i < 17; i++) { const a = (i / 17) * 6.283 + (rng() - 0.5) * 0.25, r = 10.2 + rng() * 2; root(Math.cos(a) * r, Math.sin(a) * r, a + (rng() - 0.5) * 0.7, 9 + rng() * 9, 0.22 + rng() * 0.22, 2, i % 3 === 0 ? gold : i % 3 === 1 ? iceC : rosy); }
  const cordMat = qmat(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.32 }), { key: 'cord', haze, sss: [1, 1, 1], detail: { tex: plasma, scale: 0.7, normal: 0.25, albedo: 0.4, rough: 0.2 },
    vPars: 'attribute vec4 aAux; varying float vA;', vMain: 'vA=aAux.x;', fPars: 'varying float vA;',
    emit: 'totalEmissiveRadiance+=diffuseColor.rgb*(.1+vA*vA*1.5+.6*pow(qF,2.)*(.8+.2*sin(uT*2.+vQW.x*3.+vQW.y*4.)));' });
  const cords = new THREE.Mesh(b.geometry(true), cordMat); cords.castShadow = cords.receiveShadow = true; scene.add(cords);
  const cordPick = new THREE.Mesh(bp.geometry()); cordPick.visible = false; scene.add(cordPick);

  /* pion beads: short-lived quark pairs, body-sized clutter in the crevices */
  const beads: { p: THREE.Vector3; r: number; c: THREE.Color }[] = []; const pal = [[0.8, 0.77, 0.7], [0.75, 0.48, 0.14], [0.1, 0.42, 0.4], [0.5, 0.12, 0.3], [0.1, 0.13, 0.4]];
  const inside = (x: number, z: number, pad: number) => ns.some((n) => Math.hypot(x - n.p.x, z - n.p.z) < n.r * 0.86 + pad);
  for (let t = 0; t < 4000 && beads.length < 64; t++) { const a = rng() * 6.283, r = beads.length < 40 ? Math.sqrt(rng()) * 11.5 : 12 + rng() * 14; const x = Math.cos(a) * r, z = Math.sin(a) * r, R = 0.24 + rng() ** 2 * 0.62; const ci = Math.floor(rng() * 5);
    if (inside(x, z, R * 0.3) || beads.some((o) => Math.hypot(o.p.x - x, o.p.z - z) < (o.r + R) * 0.9)) continue; const p = new THREE.Vector3(x, field(x, z) + R * 0.45, z); beads.push({ p, r: R, c: new THREE.Color().setRGB(pal[ci][0], pal[ci][1], pal[ci][2]) });
    const a2 = rng() * 6.283, R2 = R * 0.78, x2 = x + Math.cos(a2) * R * 1.35, z2 = z + Math.sin(a2) * R * 1.35; const cj = (ci + 1 + Math.floor(rng() * 4)) % 5; if (!inside(x2, z2, 0)) beads.push({ p: new THREE.Vector3(x2, field(x2, z2) + R2 * 0.55, z2), r: R2, c: new THREE.Color().setRGB(pal[cj][0], pal[cj][1], pal[cj][2]) }); }
  const mkBeads = (d: number, mat: THREE.Material) => { const im = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, d), mat, beads.length); const o = new THREE.Object3D(); beads.forEach((e, i) => { o.position.copy(e.p); o.scale.setScalar(e.r); o.updateMatrix(); im.setMatrixAt(i, o.matrix); im.setColorAt(i, e.c); }); im.computeBoundingSphere(); return im; };
  const beadMesh = mkBeads(q(3, 5, 6), qmat(new THREE.MeshStandardMaterial({ roughness: 0.3 }), { key: 'bead', haze, sss: [0.45, 0.4, 0.45], detail: { tex: plasma, scale: 0.45, normal: 0.35, albedo: 0.5, rough: 0.4 }, emit: 'totalEmissiveRadiance+=diffuseColor.rgb*.8*pow(qF,2.4)+(diffuseColor.rgb*.8+vec3(.1,.08,.16))*smoothstep(.4,.95,qD.a);' }));
  beadMesh.castShadow = beadMesh.receiveShadow = true; scene.add(beadMesh); const beadPick = mkBeads(2, cordMat); beadPick.visible = false; scene.add(beadPick);

  const r2 = mulberry32(1010); const halos: { p: THREE.Vector3; r: number; c: V3; a: number; seed: number }[] = [];
  for (const n of ns) if (r2() < q(0.4, 0.75, 0.75)) halos.push({ p: n.p.clone(), r: n.r * 1.75, c: n.proton ? [0.8, 0.26, 0.1] : [0.15, 0.4, 0.85], a: 0.34, seed: n.seed });
  for (let i = 0; i < q(6, 12, 18); i++) { const a = r2() * 6.283, r = 15 + r2() * 22; halos.push({ p: new THREE.Vector3(Math.cos(a) * r, 2 + r2() * 6, Math.sin(a) * r), r: 6 + r2() * 8, c: r2() > 0.35 ? [0.26, 0.16, 0.7] : [0.6, 0.18, 0.2], a: 0.15, seed: r2() }); }
  scene.add(haloMesh(halos, time, haze, -0.5)); scene.add(motes(q(200, 500, 900), r2, time, [36, 12, 36], -1, [1.1, 0.8, 0.95], 0.05));

  const heightAt = softHeight((x, z) => { let h = field(x, z); for (const n of ns) { const d = n.r * n.r - (x - n.p.x) ** 2 - (z - n.p.z) ** 2; if (d > 0) h = Math.max(h, n.p.y + Math.sqrt(d)); } return h; });
  return { scene, anchor: null, heightAt, sun, pickables: [nucPick, groundPick, cordPick, beadPick], pitch: 46,
    look: { bloom: 0.36, bloomThreshold: 1.05, vignette: 0.34, saturation: 1.05, contrast: 1.05, ao: 0.9, dof: 0.35 }, update: (f) => { time.value = f.time; } };
};
export default build;
