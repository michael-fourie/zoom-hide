import * as THREE from 'three';
import { extend, makeEnv, makeSun, mulberry32, runQuad } from '../../engine/kit';
import { NOISE } from '../../engine/glsl';

/** Molecular surfacing toolkit shared by the chloroplast (6) and membrane (7) levels. */

export interface Lobe { x: number; y: number; z: number; r: number; c: THREE.Color }

/* ---------- blobby molecular surfaces (gaussian field + surface nets) ---------- */
export interface SurfaceOpts { cell: number; /** Higher = lumps stay more separate. */ k?: number; /** Discard surface below this height (hidden in the membrane). */ cut?: number }
/** Merges lobes into one smooth lumpy skin with sub-unit colours and baked cavity occlusion. */
export function molecularSurface(lobes: Lobe[], o: SurfaceOpts): THREE.BufferGeometry {
  const { cell } = o, k = o.k ?? 2.3, cut = o.cut ?? -1e9;
  const reach = Math.sqrt(1 + 4.2 / k), lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
  for (const l of lobes) [l.x, l.y, l.z].forEach((v, i) => { lo[i] = Math.min(lo[i], v - l.r * 1.5); hi[i] = Math.max(hi[i], v + l.r * 1.5); });
  lo[1] = Math.max(lo[1], cut - cell * 5);
  const n = lo.map((v, i) => Math.ceil((hi[i] - v) / cell) + 3); const [nx, ny, nz] = n;
  const sx = 1, sy = nx, sz = nx * ny, N = nx * ny * nz;
  for (let i = 0; i < 3; i++) lo[i] -= cell;
  const F = new Float32Array(N), C = new Float32Array(N * 3), W = new Float32Array(N);
  for (const l of lobes) {
    const R = l.r * reach, a = [l.x, l.y, l.z].map((v, i) => Math.max(0, Math.ceil((v - R - lo[i]) / cell))), b = [l.x, l.y, l.z].map((v, i) => Math.min(n[i] - 1, Math.floor((v + R - lo[i]) / cell)));
    for (let z = a[2]; z <= b[2]; z++) for (let y = a[1]; y <= b[1]; y++) for (let x = a[0]; x <= b[0]; x++) {
      const dx = lo[0] + x * cell - l.x, dy = lo[1] + y * cell - l.y, dz = lo[2] + z * cell - l.z, q = (dx * dx + dy * dy + dz * dz) / (l.r * l.r);
      if (q > reach * reach) continue;
      const f = Math.exp(k * (1 - q)), i = x + y * sy + z * sz, w = f ** 7;
      F[i] += f; W[i] += w; C[i * 3] += l.c.r * w; C[i * 3 + 1] += l.c.g * w; C[i * 3 + 2] += l.c.b * w;
    }
  }
  // Wide blur of occupancy: tells crevices from ridges.
  let occ = new Float32Array(N); for (let i = 0; i < N; i++) occ[i] = Math.min(1, F[i]);
  const br = Math.max(2, Math.round(0.17 / cell));
  for (const [st, len] of [[sx, nx], [sy, ny], [sz, nz]] as const) {
    const out = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      const p = Math.floor(i / st) % len; if (p !== 0) continue;
      let s = 0; for (let j = 0; j < Math.min(len, br); j++) s += occ[i + j * st];
      for (let j = 0; j < len; j++) { if (j + br < len) s += occ[i + (j + br) * st]; if (j - br - 1 >= 0) s -= occ[i + (j - br - 1) * st]; out[i + j * st] = s / (2 * br + 1); }
    }
    occ = out;
  }
  const at = (g: Float32Array, x: number, y: number, z: number) => {
    x = Math.max(0, Math.min(nx - 1.001, x)); y = Math.max(0, Math.min(ny - 1.001, y)); z = Math.max(0, Math.min(nz - 1.001, z));
    const xi = x | 0, yi = y | 0, zi = z | 0, u = x - xi, v = y - yi, w = z - zi, i = xi + yi * sy + zi * sz;
    const m = (j: number) => g[j] * (1 - u) + g[j + 1] * u;
    return (m(i) * (1 - v) + m(i + sy) * v) * (1 - w) + (m(i + sz) * (1 - v) + m(i + sz + sy) * v) * w;
  };
  const id = new Int32Array(N).fill(-1), pos: number[] = [], nor: number[] = [], col: number[] = [], idx: number[] = [];
  const corner = [0, 1, sy, sy + 1, sz, sz + 1, sz + sy, sz + sy + 1];
  const E = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
  for (let z = 0; z < nz - 1; z++) for (let y = 0; y < ny - 1; y++) for (let x = 0; x < nx - 1; x++) {
    const i = x + y * sy + z * sz; let m = 0; for (let c = 0; c < 8; c++) if (F[i + corner[c]] > 1) m |= 1 << c;
    if (m === 0 || m === 255) continue;
    let px = 0, py = 0, pz = 0, cnt = 0;
    for (const [a, b] of E) {
      if (((m >> a) & 1) === ((m >> b) & 1)) continue;
      const fa = F[i + corner[a]], fb = F[i + corner[b]], t = (1 - fa) / (fb - fa);
      px += (a & 1) + ((b & 1) - (a & 1)) * t; py += ((a >> 1) & 1) + (((b >> 1) & 1) - ((a >> 1) & 1)) * t; pz += (a >> 2) + ((b >> 2) - (a >> 2)) * t; cnt++;
    }
    const gx = x + px / cnt, gy = y + py / cnt, gz = z + pz / cnt;
    let ax = at(F, gx - 0.6, gy, gz) - at(F, gx + 0.6, gy, gz), ay = at(F, gx, gy - 0.6, gz) - at(F, gx, gy + 0.6, gz), az = at(F, gx, gy, gz - 0.6) - at(F, gx, gy, gz + 0.6);
    const L = Math.hypot(ax, ay, az) || 1; ax /= L; ay /= L; az /= L;
    let r = 0, g = 0, bb = 0, w = 0; for (const c of corner) { const j = i + c; r += C[j * 3]; g += C[j * 3 + 1]; bb += C[j * 3 + 2]; w += W[j]; }
    const o2 = at(occ, gx + ax * br * 0.55, gy + ay * br * 0.55, gz + az * br * 0.55), ao = 1 - 0.8 * Math.min(1, Math.max(0, (o2 - 0.12) * 1.75)); w = (w || 1);
    id[i] = pos.length / 3; pos.push(lo[0] + gx * cell, lo[1] + gy * cell, lo[2] + gz * cell); nor.push(ax, ay, az);
    // Crevices go darker and more saturated, as in light bleeding between lumps.
    col.push((r / w) ** (1 + (1 - ao) * 0.35) * ao, (g / w) ** (1 + (1 - ao) * 0.35) * ao, (bb / w) ** (1 + (1 - ao) * 0.35) * ao);
  }
  const quad = (a: number, b: number, c: number, d: number, flip: boolean) => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return;
    if (pos[a * 3 + 1] < cut && pos[c * 3 + 1] < cut) return;
    if (flip) idx.push(a, c, b, a, d, c); else idx.push(a, b, c, a, c, d);
  };
  for (let z = 1; z < nz - 1; z++) for (let y = 1; y < ny - 1; y++) for (let x = 1; x < nx - 1; x++) {
    const i = x + y * sy + z * sz, s = F[i] > 1;
    if (s !== F[i + 1] > 1) quad(id[i - sy - sz], id[i - sz], id[i], id[i - sy], !s);
    if (s !== F[i + sy] > 1) quad(id[i - sx - sz], id[i - sx], id[i], id[i - sz], !s);
    if (s !== F[i + sz] > 1) quad(id[i - sx - sy], id[i - sy], id[i], id[i - sx], !s);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(idx);
  return g;
}

/* ---------- top-down lobe baking ---------- */
export interface LobeMaps { /** sqrt albedo, a = roughness */ map: THREE.Texture; /** xy normal, b height, a cavity */ nrm: THREE.Texture; size?: number }
/**
 * Renders packed domes from straight above into albedo and normal maps: x,z in [-half,half] map to uv 0..1.
 * `ground` is GLSL `vec4 ground(vec2 p, out float h)` giving rgb albedo + roughness and height between lobes.
 */
export function bakeLobes(renderer: THREE.WebGLRenderer, o: { size: number; half: number; lobes: Lobe[]; wrap?: boolean; ground: string; hMax?: number; strength?: number; rough?: number; relief?: number }): LobeMaps {
  const T = o.half * 2, L: Lobe[] = [];
  for (const l of o.lobes) {
    if (!o.wrap) { if (Math.abs(l.x) < o.half + l.r && Math.abs(l.z) < o.half + l.r) L.push(l); continue; }
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) { const x = l.x + i * T, z = l.z + j * T; if (Math.abs(x) < o.half + l.r && Math.abs(z) < o.half + l.r) L.push({ ...l, x, z }); }
  }
  const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
  const P = new Float32Array(L.length * 4), C = new Float32Array(L.length * 3);
  L.forEach((l, i) => { P.set([l.x, l.y, l.z, l.r], i * 4); C.set([l.c.r, l.c.g, l.c.b], i * 3); });
  g.setAttribute('iP', new THREE.InstancedBufferAttribute(P, 4)); g.setAttribute('iC', new THREE.InstancedBufferAttribute(C, 3)); g.instanceCount = L.length;
  const H = (o.hMax ?? 1.5).toFixed(3), half = o.half.toFixed(5), rough = (o.rough ?? 0.42).toFixed(3);
  const shared = `precision highp float; uniform float mode;\n${NOISE}\n`;
  const dome = new THREE.ShaderMaterial({
    uniforms: { mode: { value: 0 } }, side: THREE.DoubleSide,
    vertexShader: `attribute vec4 iP; attribute vec3 iC; varying vec2 q; varying vec3 c; varying vec2 hr; void main(){ q=position.xy; c=iC; hr=iP.yw; gl_Position=vec4((iP.xz+q*iP.w)/${half},0.,1.); }`,
    fragmentShader: `${shared} varying vec2 q; varying vec3 c; varying vec2 hr; void main(){ float d=dot(q,q); if(d>1.) discard; float s=sqrt(1.-d); float h=hr.x+hr.y*s; gl_FragDepth=clamp(.5-.5*h/${H},0.,.999); gl_FragColor=mode<.5?vec4(sqrt(c*(.55+.45*s)),${rough}):vec4(h,0.,0.,1.); }`,
  });
  const bg = new THREE.ShaderMaterial({
    uniforms: { mode: { value: 0 } }, depthTest: false, depthWrite: false,
    vertexShader: `varying vec2 p; void main(){ p=position.xy*${half}; gl_Position=vec4(position.xy,0.,1.); }`,
    fragmentShader: `${shared} varying vec2 p; ${o.ground}\n void main(){ float h; vec4 g=ground(p,h); gl_FragColor=mode<.5?vec4(sqrt(g.rgb),g.a):vec4(h,0.,0.,1.); }`,
  });
  const wrapS = o.wrap ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  const rt = (type: THREE.TextureDataType, depth: boolean, mip: boolean) => new THREE.WebGLRenderTarget(o.size, o.size, { type, depthBuffer: depth, generateMipmaps: mip, minFilter: mip ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter, magFilter: THREE.LinearFilter, wrapS, wrapT: wrapS, anisotropy: mip ? Math.min(8, renderer.capabilities.getMaxAnisotropy()) : 1 });
  const A = rt(THREE.UnsignedByteType, true, false), Ht = rt(THREE.HalfFloatType, true, true);
  const scene = new THREE.Scene(), cam = new THREE.OrthographicCamera(), dm = new THREE.Mesh(g, dome); dm.frustumCulled = false; dm.renderOrder = 1; scene.add(dm);
  const back = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), bg); back.frustumCulled = false; scene.add(back);
  const prev = renderer.getRenderTarget();
  for (const [t, mode] of [[A, 0], [Ht, 1]] as const) { dome.uniforms.mode.value = bg.uniforms.mode.value = mode; renderer.setRenderTarget(t); renderer.clear(); renderer.render(scene, cam); }
  renderer.setRenderTarget(prev);
  const px = (1 / o.size).toFixed(8), world = (T / o.size).toFixed(8), str = (o.strength ?? 1).toFixed(3);
  const post = (body: string) => { const t = rt(THREE.UnsignedByteType, false, true); const m = new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, uniforms: { tA: { value: A.texture }, tH: { value: Ht.texture } }, vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }',
    fragmentShader: `precision highp float; varying vec2 vUv; uniform sampler2D tA,tH; float H(vec2 u){ return textureLod(tH,u,0.).r; }
      float cav(){ float h=H(vUv),a=0.; for(int i=0;i<16;i++){ float t=(float(i)+.5)/16.,g=float(i)*2.4; a+=max(0.,textureLod(tH,vUv+vec2(cos(g),sin(g))*t*${px}*14.,1.5).r-h)/(t*14.*${world}+1e-5); } return 1./(1.+a/16.*${(o.relief ?? 1.1).toFixed(3)}); }
      void main(){ ${body} }` }); runQuad(renderer, m, t); m.dispose(); return t.texture; };
  const map = post('vec4 c=textureLod(tA,vUv,0.); gl_FragColor=vec4(c.rgb*sqrt(cav()),c.a);');
  const nrm = post(`float e=${px}; float x=H(vUv+vec2(e,0))-H(vUv-vec2(e,0)),y=H(vUv+vec2(0,e))-H(vUv-vec2(0,e)); vec3 n=normalize(vec3(-vec2(x,y)*${str}/(2.*${world}),1.)); gl_FragColor=vec4(n.xy*.5+.5,clamp(H(vUv)/${H},0.,1.),cav());`);
  A.dispose(); Ht.dispose(); g.dispose(); dome.dispose(); bg.dispose(); back.geometry.dispose();
  return { map, nrm, size: o.size };
}
/** Standard material reading bakeLobes output through mesh uvs. */
export function lobeMaterial(m: LobeMaps, p: THREE.MeshStandardMaterialParameters = {}, normal = 1, sss = 0.25, trans?: { dir: THREE.Vector3; amount: number }): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({ roughness: 1, map: m.map, normalMap: m.nrm, vertexColors: true, ...p });
  mat.normalScale.set(normal, normal);
  extend(mat, `lobeMap${sss}${trans?.amount ?? ''}`, (s) => {
    if (trans) { s.uniforms.uSun = { value: trans.dir.clone().normalize() }; s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec3 uSun;'); }
    s.fragmentShader = s.fragmentShader
      .replace('#include <map_fragment>', 'vec4 zhT=texture2D(map,vMapUv); diffuseColor.rgb*=zhT.rgb*zhT.rgb;')
      .replace('#include <roughnessmap_fragment>', `vec2 zhF=fwidth(vMapUv)*${(m.size ?? 1024).toFixed(1)}; float roughnessFactor=roughness*zhT.a; roughnessFactor=min(1.,roughnessFactor+.4*smoothstep(.8,7.,max(zhF.x,zhF.y))); // bumps too small to see still scatter light`)
      .replace('#include <normal_fragment_maps>', 'vec2 zhN=(texture2D(normalMap,vNormalMapUv).xy*2.-1.)*normalScale; normal=normalize(tbn*vec3(zhN,sqrt(max(.05,1.-dot(zhN,zhN)))));')
      .replace('#include <opaque_fragment>', `outgoingLight+=diffuseColor.rgb*pow(1.-saturate(dot(normal,normalize(vViewPosition))),3.)*${sss.toFixed(3)};${trans ? ` { vec3 zL=normalize((viewMatrix*vec4(uSun,0.)).xyz); outgoingLight+=diffuseColor.rgb*vec3(1.25,1.3,.45)*${trans.amount.toFixed(2)}*(saturate(-dot(normal,zL))*.7+pow(saturate(dot(-normalize(vViewPosition),-zL)*-1.),2.)*.0+pow(saturate(dot(normalize(vViewPosition),-zL)),3.)*.5); }` : ''}\n#include <opaque_fragment>`);
  });
  return mat;
}

/** Evenly packed random points on a torus [-half,half]^2, `n` of them. */
export function relaxedPoints(n: number, half: number, seed: number, iters = 14): [number, number][] {
  const r = mulberry32(seed), T = half * 2, p: [number, number][] = []; for (let i = 0; i < n; i++) p.push([(r() - 0.5) * T, (r() - 0.5) * T]);
  const s = Math.sqrt((T * T) / n / 0.866) * 1.02, gn = Math.max(3, Math.floor(T / s)), gc = T / gn, wrap = (v: number) => v - T * Math.round(v / T);
  for (let it = 0; it < iters; it++) {
    const cells: number[][] = Array.from({ length: gn * gn }, () => []); const ci = (v: number) => Math.min(gn - 1, Math.max(0, Math.floor((v + half) / gc)));
    p.forEach(([x, z], i) => cells[ci(x) + ci(z) * gn].push(i));
    const d = p.map(() => [0, 0]);
    p.forEach(([x, z], i) => { const cx = ci(x), cz = ci(z);
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const j of cells[((cx + a + gn) % gn) + ((cz + b + gn) % gn) * gn]) {
        if (j === i) continue; const dx = wrap(x - p[j][0]), dz = wrap(z - p[j][1]), q = Math.hypot(dx, dz) + 1e-6; if (q < s) { const f = ((s - q) / q) * 0.42; d[i][0] += dx * f; d[i][1] += dz * f; } } });
    p.forEach((v, i) => { v[0] = wrap(v[0] + d[i][0]); v[1] = wrap(v[1] + d[i][1]); });
  }
  return p;
}
/** Tileable close-packed atoms, for triplanar skin detail. */
export function atomTile(renderer: THREE.WebGLRenderer, size: number, n = 190): LobeMaps {
  const r = mulberry32(77), s = Math.sqrt(1 / n / 0.866);
  const lobes = relaxedPoints(n, 0.5, 5, 6).map(([x, z]) => ({ x, z, y: -r() * s * 0.55, r: s * (0.56 + 0.22 * r()), c: new THREE.Color(1, 1, 1) }));
  return bakeLobes(renderer, { size, half: 0.5, lobes, wrap: true, hMax: s, ground: `vec4 ground(vec2 p,out float h){ h=-${(s * 0.6).toFixed(4)}; return vec4(1.); }`, strength: 0.85 });
}

/** Adds object-space atomic bumps, cavity shading and a soft waxy rim to any lit material. */
export function molecularSkin(m: THREE.Material, tile: LobeMaps, o: { scale: number; bump?: number; cavity?: number; sss?: number; key?: string; color?: string }) {
  const f = (v: number) => v.toFixed(4);
  extend(m, `mol${o.scale},${o.bump},${o.cavity},${o.sss},${o.key ?? ''}`, (s) => {
    s.uniforms.tAtom = { value: tile.nrm };
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vOP,vON,vT0,vT1,vT2;').replace('#include <begin_vertex>', `#include <begin_vertex>
      mat3 zhM=normalMatrix; vOP=position; vON=normal;
      #ifdef USE_INSTANCING
        zhM=zhM*mat3(instanceMatrix); vOP+=vec3(instanceMatrix[3][0],instanceMatrix[3][2],instanceMatrix[3][1])*3.17;
      #endif
      vT0=normalize(zhM[0]); vT1=normalize(zhM[1]); vT2=normalize(zhM[2]);`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vOP,vON,vT0,vT1,vT2; uniform sampler2D tAtom;')
      .replace('#include <map_fragment>', `#include <map_fragment>
        vec3 zhB=pow(abs(normalize(vON)),vec3(4.)); zhB/=zhB.x+zhB.y+zhB.z; vec3 zhP=vOP*${f(o.scale)};
        vec4 zx=texture2D(tAtom,zhP.zy),zy=texture2D(tAtom,zhP.xz),zz=texture2D(tAtom,zhP.xy);
        vec3 zhG=vec3(0.,zx.y*2.-1.,zx.x*2.-1.)*zhB.x+vec3(zy.x*2.-1.,0.,zy.y*2.-1.)*zhB.y+vec3(zz.xy*2.-1.,0.)*zhB.z;
        float zhC=zx.a*zhB.x+zy.a*zhB.y+zz.a*zhB.z; ${o.color ?? ''}
        diffuseColor.rgb*=mix(1.,zhC*1.18,${f(o.cavity ?? 0.7)});`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n normal=normalize(normal+${f(o.bump ?? 0.7)}*(vT0*zhG.x+vT1*zhG.y+vT2*zhG.z));`)
      .replace('#include <opaque_fragment>', `{ float nv=saturate(dot(normal,normalize(vViewPosition))); outgoingLight+=diffuseColor.rgb*pow(1.-nv,2.5)*${f(o.sss ?? 0.35)}; }\n#include <opaque_fragment>`);
  });
}

/* ---------- glossy bead impostors ---------- */
/** One quad per sphere, shaded as a true sphere. `drift` adds a slow wander (motes). */
export function beads(lobes: Lobe[], o: { rough?: number; sss?: number; msaa?: boolean; bias?: number; drift?: { value: number }; opacity?: number; shade?: number; lumps?: LobeMaps }): THREE.Mesh {
  const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
  const P = new Float32Array(lobes.length * 4), C = new Float32Array(lobes.length * 3);
  lobes.forEach((l, i) => { P[i * 4] = l.x; P[i * 4 + 1] = l.y; P[i * 4 + 2] = l.z; P[i * 4 + 3] = l.r; C[i * 3] = l.c.r; C[i * 3 + 1] = l.c.g; C[i * 3 + 2] = l.c.b; });
  g.setAttribute('iP', new THREE.InstancedBufferAttribute(P, 4)); g.setAttribute('iC', new THREE.InstancedBufferAttribute(C, 3)); g.instanceCount = lobes.length;
  const m = new THREE.MeshStandardMaterial({ roughness: o.rough ?? 0.35 });
  // Edge alpha only steers coverage; the stored alpha stays that of a solid surface.
  if (o.msaa) { m.alphaToCoverage = true; m.blending = THREE.CustomBlending; m.blendSrc = THREE.OneFactor; m.blendDst = THREE.ZeroFactor; m.blendEquationAlpha = THREE.MaxEquation; }
  const a2c = !!o.msaa, bias = (o.bias ?? 0.55).toFixed(3), sh = (o.shade ?? 0.5).toFixed(3);
  extend(m, `bead${a2c}${bias}${!!o.drift}${o.sss}${sh}${!!o.lumps}`, (s) => {
    if (o.lumps) s.uniforms.tLump = { value: o.lumps.nrm };
    if (o.drift) s.uniforms.uT = o.drift;
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\nattribute vec4 iP; attribute vec3 iC; varying vec2 vQ; varying vec3 vBC,vRt,vUp,vW; ${o.drift ? 'uniform float uT;' : ''}`)
      .replace('#include <begin_vertex>', `vec3 zc=iP.xyz; vQ=position.xy*1.04; vBC=iC;
        ${o.drift ? 'zc+=vec3(sin(uT*.21+iP.x*7.),sin(uT*.27+iP.z*5.)*.6,cos(uT*.19+iP.y*9.))*.35;' : ''}
        vW=normalize(cameraPosition-zc); vRt=vec3(viewMatrix[0][0],viewMatrix[1][0],viewMatrix[2][0]); vUp=normalize(cross(vW,vRt)); vRt=cross(vUp,vW);
        vec3 transformed=zc+(vRt*vQ.x+vUp*vQ.y)*iP.w+vW*iP.w*${bias};`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec2 vQ; varying vec3 vBC,vRt,vUp,vW; ${o.lumps ? 'uniform sampler2D tLump;' : ''}`)
      .replace('#include <map_fragment>', `float zd=dot(vQ,vQ); ${a2c ? 'float zw=fwidth(zd); diffuseColor.a=clamp((1.-zd)/max(zw,1e-4)+.5,0.,1.); if(diffuseColor.a<.02) discard;' : 'if(zd>1.) discard;'}
        float zs=sqrt(max(0.,1.-zd)); vec3 zn=normalize(vRt*vQ.x+vUp*vQ.y+vW*zs); ${o.lumps ? 'vec4 zl=texture2D(tLump,zn.xz/(1.+abs(zn.y))*.2+vBC.xy*3.7+vBC.z*7.3); zn=normalize(zn+vec3(zl.x*2.-1.,0.,zl.y*2.-1.)*.55); diffuseColor.rgb*=.45+.62*zl.a;' : ''} diffuseColor.rgb*=vBC*mix(1.,.35+.65*smoothstep(-.35,.9,zn.y),${sh});`)
      .replace('#include <normal_fragment_begin>', 'float faceDirection=1.; vec3 normal=normalize((viewMatrix*vec4(zn,0.)).xyz); vec3 nonPerturbedNormal=normal;')
      .replace('#include <opaque_fragment>', `outgoingLight+=diffuseColor.rgb*pow(1.-zs,2.)*${(o.sss ?? 0.3).toFixed(3)};\n#include <opaque_fragment>`);
  });
  const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; mesh.receiveShadow = true; mesh.raycast = () => {};
  return mesh;
}

/** Concatenates geometries that share an attribute layout. */
export function mergeGeo(gs: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const out = new THREE.BufferGeometry(); let nv = 0, ni = 0; for (const g of gs) { nv += g.attributes.position.count; ni += g.index!.count; }
  for (const k of Object.keys(gs[0].attributes)) { const sz = gs[0].attributes[k].itemSize, a = new Float32Array(nv * sz); let o = 0; for (const g of gs) { a.set(g.attributes[k].array as Float32Array, o); o += g.attributes[k].array.length; } out.setAttribute(k, new THREE.BufferAttribute(a, sz)); }
  const ix = new Uint32Array(ni); let v = 0, i = 0; for (const g of gs) { const a = g.index!.array; for (let j = 0; j < a.length; j++) ix[i + j] = a[j] + v; i += a.length; v += g.attributes.position.count; }
  out.setIndex(new THREE.BufferAttribute(ix, 1)); return out;
}
/** Tapered or patterned tube along a curve. `rad(t,a)` gives radius at length t in 0..1 and angle a. */
export function tube(curve: THREE.Curve<THREE.Vector3>, seg: number, sides: number, rad: (t: number, a: number) => number, col?: (t: number, a: number, c: THREE.Color) => void): THREE.BufferGeometry {
  const fr = curve.computeFrenetFrames(seg, false), pos: number[] = [], c3: number[] = [], idx: number[] = [], c = new THREE.Color(1, 1, 1), p = new THREE.Vector3();
  for (let i = 0; i <= seg; i++) { const t = i / seg; curve.getPointAt(t, p); for (let j = 0; j < sides; j++) { const a = (j / sides) * Math.PI * 2, r = rad(t, a), u = Math.cos(a) * r, v = Math.sin(a) * r, N = fr.normals[i], B = fr.binormals[i]; pos.push(p.x + N.x * u + B.x * v, p.y + N.y * u + B.y * v, p.z + N.z * u + B.z * v); col?.(t, a, c); c3.push(c.r, c.g, c.b);
    if (i < seg) { const q = i * sides + j, w = i * sides + ((j + 1) % sides); idx.push(q, w, q + sides, w, w + sides, q + sides); } } }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(c3, 3)); g.setIndex(idx); g.computeVertexNormals(); return g;
}

/** Light shared by the chloroplast and its membrane, from the same side as in the cells around them. */
export function organelleLight(renderer: THREE.WebGLRenderer, scene: THREE.Scene, shadow: number, extent: number): THREE.DirectionalLight {
  scene.environment = makeEnv(renderer, { top: 0xe6ffe0, horizon: 0x8cc088, bottom: 0x2f5a34, intensity: 0.34, lights: [
    { dir: [-0.72, 0.86, 0.44], color: 0xfff2d4, size: 0.3, intensity: 1.8 }, { dir: [0.7, 0.45, -0.6], color: 0x9fdcff, size: 0.45, intensity: 0.7 }] });
  const sun = makeSun([-0.72, 0.86, 0.44], 0xffecc8, 5.2, shadow, extent); scene.add(sun);
  const fill = new THREE.DirectionalLight(0x9fe0d0, 0.5); fill.position.set(7, 5, -5); scene.add(fill);
  return sun;
}
