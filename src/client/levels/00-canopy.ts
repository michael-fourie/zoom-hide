/** Level 0: the forest from the air. 1 unit = 20 m, so a tree crown is about body-sized. */
import * as THREE from 'three';
import type { LevelFactory } from '../engine/types';
import { extend, mulberry32, noise3, smoothstep } from '../engine/kit';
import { atmos, barkMaps, groundMaps0, hardMaterial, instanced, makeAtmos, rockGeometry, rockMaps, warpedGround, type Inst } from './lib/forest-common';
import { AX, AY, AZ, brook, CANOPY, canopyGround as ground, caster, FOREST_LOOK, forestLight, gladeGround, HULL as hull, leavesMaterial, PAL as pal, plantGlade, REACH0, rippleMap, riverD, riverW, riverX, streamDist, TORS, WATER0 as WATER, WILD_FN, wildColor } from './lib/forest-glade';
import { broadleaf, conifer, coniferProxy, CONIFERS, crownProxy, CROWNS, Geo, snag, tube } from './lib/forest-trees';

/** Level-0 units to metres around the glade. */
const glade = (x: number, z: number): [number, number] => [(x - AX) * 20, (z - AZ) * 20];
const forestMask = (x: number, z: number) => smoothstep(0.62, 1.25, Math.hypot(x - AX, z - AZ)) * smoothstep(riverW(z) + 0.15, riverW(z) + 0.9, riverD(x, z));

const build: LevelFactory = (ctx) => {
  const { renderer, q, quality } = ctx; const scene = new THREE.Scene();
  const A = makeAtmos(scene, CANOPY, [0.35, -0.65, 0.5, 0.16]); const sun = forestLight(ctx, scene, 14); sun.shadow.bias = -0.0006;
  const rng = mulberry32(77001);
  const pickables: THREE.Object3D[] = [];

  const ripple = rippleMap(renderer);

  /* ground: the land around the glade is a finer patch shared with level 1 */
  const root = new THREE.Group(); root.position.set(AX, AY, AZ); root.scale.setScalar(1 / CANOPY.perUnit); scene.add(root);
  const gm = groundMaps0(renderer, 512); const tg = warpedGround(110, q(64, 112, 124), 17, ground, (x, z, y, slope, out) => { out.setRGB(...wildColor(x, z, y, slope)); }, 0.8);
  const gmesh = new THREE.Mesh(tg, atmos(groundMaterial(gm), A)); gmesh.receiveShadow = true; scene.add(gmesh); root.add(gladeGround(ctx, A, REACH0 + 2, q(56, 104, 116), 26));
  const gp = new THREE.PlaneGeometry(25, 25, 62, 62); gp.rotateX(-Math.PI / 2); { const p = gp.attributes.position as THREE.BufferAttribute; for (let i = 0; i < p.count; i++) p.setY(i, Math.max(WATER, ground(p.getX(i), p.getZ(i)))); gp.computeVertexNormals(); }
  const gproxy = new THREE.Mesh(gp); gproxy.visible = false; scene.add(gproxy); pickables.push(gproxy);

  /* trees: every position and species comes from noise and `rng`, detail comes from quality */
  const leaves = leavesMaterial(ctx, A); const five = (): Inst[][] => [[], [], [], [], []];
  const close = five(), near = five(), mid = five(), far = five(), snags: Inst[] = [];
  const place = (x: number, z: number, big: number, ring: 0 | 1 | 2) => {
    const r1 = rng(), r2 = rng(), r3 = rng(), r4 = rng(), r5 = rng(); const d = riverD(x, z) - riverW(z); const [gx, gz] = glade(x, z), ga = Math.hypot(gx, gz);
    if (d < 0.34 + r1 * 0.2 || ga < REACH0) return; if (gx > 0 && gx < 62 && Math.abs(streamDist(gx, gz)) < 2.6) return; for (const [tx, tz, tr] of TORS) if (Math.hypot(x - tx, z - tz) < tr * 0.86) return;
    const meadow = noise3(x * 0.33 + 9, z * 0.33, 3); if (meadow > 0.78 && ring < 2) { if (r2 < 0.7) return; }
    const y = ground(x, z); const con = noise3(x * 0.27 + 2, z * 0.27 + 5, 5) + (y > 0.6 ? 0.12 : 0) + (r3 - 0.5) * 0.34, aut = noise3(x * 0.34 + 40, z * 0.34, 7) + (r4 - 0.5) * 0.3; const v = 0.8 + 0.42 * r5; let k: number, c: number[];
    let s = (0.98 + 0.5 * r1) * big;
    if (con > 0.58) { k = r4 < 0.55 ? 3 : 4; c = pal.fir[Math.floor(r5 * 2.99)]; s *= ring === 2 ? 1.5 : 1.28; } else if (aut > 0.60) { k = r3 < 0.35 ? 2 : r3 < 0.7 ? 0 : 1; c = k === 2 ? pal.birch[0] : pal.autumn[Math.floor(r5 * 3.99)]; } else { k = r3 < 0.42 ? 0 : r3 < 0.82 ? 1 : 2; c = k === 2 ? pal.birch[1] : pal.leaf[Math.floor(r5 * 3.99)]; }
    if (ring === 0 && r2 > 0.972) { snags.push({ x, y: y - 0.02, z, s: s * 1.12, ry: r4 * 6.28 }); return; }
    const col = new THREE.Color(c[0] * v, c[1] * v, c[2] * v); const t: Inst = { x, y: y - 0.03, z, s, sy: s * (0.88 + 0.26 * r3), ry: r4 * 6.283, rx: (r3 - 0.5) * 0.1, rz: (r5 - 0.5) * 0.1, c: col }; (ga < 120 ? close : ring === 0 ? near : ring === 1 ? mid : far)[k].push(t);
  };
  const S1 = 0.78; for (let j = -27; j <= 27; j++) for (let i = -27; i <= 27; i++) { const x = (i + (j & 1) * 0.5) * S1 + (rng() - 0.5) * 0.56, z = j * S1 * 0.87 + (rng() - 0.5) * 0.56; const r = Math.hypot(x, z); if (r < 15) place(x, z, 1, r < 11 ? 0 : 1); else { rng(); rng(); rng(); rng(); rng(); } }
  const S2 = 1.35; for (let j = -45; j <= 45; j++) for (let i = -40; i <= 40; i++) { const x = (i + (j & 1) * 0.5) * S2 + (rng() - 0.5) * 1.0, z = j * S2 * 0.87 + (rng() - 0.5) * 1.0; const r = Math.hypot(x, z); if (r >= 14.9 && r < 52) place(x, z, 1.42, 2); }
  // saplings and shrubs along the banks and in the openings
  for (let i = 0; i < 900; i++) { const x = rng() * 22 - 11, z = rng() * 22 - 11, a = rng(), b = rng(), c = rng(); const [gx, gz] = glade(x, z); const d = riverD(x, z) - riverW(z); const edge = (d > 0.12 && d < 0.55) || noise3(x * 0.33 + 9, z * 0.33, 3) > 0.74; if (!edge || d < 0.12 || Math.hypot(gx, gz) < REACH0) continue; const s = 0.12 + a * 0.22; const col = (b > 0.8 ? pal.autumn[1] : pal.leaf[Math.floor(b * 4.9)]).map((q) => q * (0.9 + c * 0.4)); near[c < 0.5 ? 0 : 1].push({ x, y: ground(x, z) - s * 0.36, z, s: s * 1.2, ry: c * 6.28, c: new THREE.Color(...(col as [number, number, number])) }); }
  const plant = (list: Inst[][], leafyB: [number, number, number, number], con: [number, number, number, number], hulls: boolean, tight: boolean) => list.forEach((l, k) => {
    const sp = CROWNS[k], cs = CONIFERS[k - 3]; scene.add(instanced(sp ? broadleaf(sp, { core: leafyB[0], cards: q(leafyB[1], leafyB[2], leafyB[2]), size: leafyB[3], leafy: tight }) : conifer(cs, q(con[0], con[1], con[1]), con[2], con[3]), leaves, l, !hulls && list !== far, list !== far));
    if (hulls) { const g = () => (sp ? crownProxy(sp, 1) : coniferProxy(cs)); scene.add(caster(sp && !quality ? crownProxy(sp, 0) : g(), l)); const pr = instanced(g(), hull, l.filter((t) => Math.hypot(t.x - AX, t.z - AZ) < 8.5), false, false); pr.visible = false; scene.add(pr); pickables.push(pr); }
  });
  plant(close, [q(1, 2, 2), 26, 84, quality ? 0.25 : 0.4], [9, 16, 8, 1], true, true); plant(near, [q(0, 1, 1), 18, 40, quality ? 0.35 : 0.5], [6, 11, 6, 1], true, false); plant(mid, [0, 9, 24, quality ? 0.38 : 0.55], [4, 7, 5, 1], false, false); plant(far, [0, 5, 10, 0.68], [3, 3, 4, 1], false, false);
  pickables.push(...plantGlade(ctx, A, root, leaves, 9, REACH0)); root.add(brook(renderer, A));
  const rm = rockMaps(renderer, q(512, 1024, 1024)), bm = barkMaps(renderer, q(512, 768, 768));
  const dead = hardMaterial(bm, A, { key: 'dead', scale: 0.125, tri: true, moss: 0, tint: [2.3, 2.4, 2.5] });
  { const im = instanced(snag(3), dead, snags); scene.add(im); pickables.push(im); }

  /* rock: tors, cliffs, river boulders */
  const rockM = hardMaterial(rm, A, { key: 'rock0', scale: 0.0475, mossF: 3.5, tri: true, moss: 0.75, mossColor: [0.13, 0.17, 0.035], mossLo: 0.62, wetY: (WATER + 0.03 - AY) * 20, wetW: 2.4, tint: [0.86, 0.80, 0.72] });
  const big = [1, 2, 3].map((i) => rockGeometry(i, q(4, 6, 7), 0.9, 15, 0.03)); const bl: Inst[][] = [[], [], []];
  for (const [tx, tz, tr, th] of TORS) for (let i = 0; i < 17; i++) { const a = i * 2.4 + rng() * 0.5, d = Math.sqrt(i / 17) * tr * 0.82; const x = tx + Math.cos(a) * d, z = tz + Math.sin(a) * d; const s = (0.36 + rng() * 0.32) * (1.1 - 0.35 * d / tr) * Math.sqrt(th / 1.2); const y = ground(x, z); bl[i % 3].push({ x, y: y + s * 0.35 * rng() + th * 0.18 * (1 - d / tr), z, s, sy: s * (0.9 + rng() * 0.75), ry: rng() * 6.28, rx: (rng() - 0.5) * 0.4, rz: (rng() - 0.5) * 0.4 }); }
  bl.forEach((l, i) => { const im = instanced(big[i], rockM, l); scene.add(im); const pr = instanced(rockGeometry(i + 1, 3, 0.9, 15, 0.03), hull, l, false, false); pr.visible = false; scene.add(pr); pickables.push(pr); });
  const small = [4, 5].map((i) => rockGeometry(i, i === 4 ? 1 : q(1, 2, 2), 0.72)); const sl: Inst[][] = [[], []];
  for (let i = 0; i < 260; i++) { const z = rng() * 26 - 13; const w = riverW(z); const o = (rng() * 2 - 1); const x = riverX(z) + Math.sign(o) * (Math.pow(Math.abs(o), 0.4) * w * 1.25); const g = Math.pow(rng(), 3); const s = 0.045 + g * 0.27; const cl = noise3(x * 0.8, z * 0.8, 12); if (cl < 0.42 && g < 0.3) { rng(); rng(); continue; } sl[s > 0.12 ? 1 : 0].push({ x, y: ground(x, z) + s * 0.25, z, s, ry: rng() * 6.28, rx: (rng() - 0.5) * 0.5, sy: s * (0.7 + rng() * 0.4) }); }
  for (const [tx, tz, tr] of TORS) for (let i = 0; i < 34; i++) { const a = rng() * 6.28, d = tr * (0.75 + rng() * 0.5); const x = tx + Math.cos(a) * d, z = tz + Math.sin(a) * d, s = 0.06 + rng() * rng() * 0.22; sl[s > 0.12 ? 1 : 0].push({ x, y: ground(x, z) + s * 0.2, z, s, ry: rng() * 6.28 }); }
  sl.forEach((l, i) => { const im = instanced(small[i], rockM, l); scene.add(im); if (i) { const pr = instanced(rockGeometry(5, 1, 0.72), hull, l, false, false); pr.visible = false; scene.add(pr); pickables.push(pr); } });
  // drift logs on the bars
  { const g = new Geo(); tube(g, [0, 1, 2, 3, 4].map((i) => new THREE.Vector3((i / 4 - 0.5) * 1, 0.02 * Math.sin(i), 0.03 * Math.sin(i * 1.7))), (i) => 0.045 - i * 0.007, 7, 1, 2, 1, true); const l: Inst[] = []; for (let i = 0; i < 16; i++) { const z = rng() * 20 - 10; const sd = rng() < 0.5 ? -1 : 1; const x = riverX(z) + sd * (riverW(z) + 0.05 + rng() * 0.2); l.push({ x, y: Math.max(ground(x, z), WATER) + 0.03, z, s: 0.6 + rng() * 0.8, ry: rng() * 6.28, rz: (rng() - 0.5) * 0.15 }); } const im = instanced(g.build(), dead, l); scene.add(im); pickables.push(im); }

  /* water: reflections marched through a captured height + colour map of the finished scene */
  const cap = new THREE.WebGLRenderTarget(q(512, 1024, 1024), q(512, 1024, 1024), { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter }); cap.depthTexture = new THREE.DepthTexture(cap.width, cap.height, THREE.UnsignedIntType); const E = 16;
  { const cam = new THREE.OrthographicCamera(-E, E, E, -E, 0, 24); cam.position.set(0, 16, 0); cam.up.set(0, 0, -1); cam.lookAt(0, 0, 0); cam.updateMatrixWorld(true); const mz = A.u.uMist.value.z; A.u.uMist.value.z = 0; scene.updateMatrixWorld(true); const prev = renderer.getRenderTarget(); renderer.setRenderTarget(cap); renderer.clear(); renderer.render(scene, cam); renderer.setRenderTarget(prev); A.u.uMist.value.z = mz; }
  const wg = new THREE.PlaneGeometry(2, 90, 14, 200); { const p = wg.attributes.position as THREE.BufferAttribute; wg.rotateX(-Math.PI / 2); for (let i = 0; i < p.count; i++) { const z = p.getZ(i); p.setXYZ(i, riverX(z) + p.getX(i) * (riverW(z) + 0.75) * 1.25, WATER, z); } }
  const wm = new THREE.MeshStandardMaterial({ color: 0x000000, roughness: 0.12, envMapIntensity: 0 }); atmos(wm, A);
  extend(wm, 'zhRiver3', (s) => {
    Object.assign(s.uniforms, { tC: { value: cap.texture }, tH: { value: cap.depthTexture }, tN: { value: ripple } });
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nuniform sampler2D tC,tH,tN;
      vec2 cu(vec2 p){ return vec2(p.x,-p.y)/${(2 * E).toFixed(1)}+.5; } float hf(vec2 p){ return 16.-24.*texture2D(tH,cu(p)).r; }`)
      .replace('#include <normal_fragment_maps>', `vec2 fl=vWP.xz*vec2(1.,.62); vec3 rn=texture2D(tN,fl*.55+vec2(0.,-uT*.018)).xyz+texture2D(tN,fl*1.7+vec2(.02*uT,-uT*.035)).xyz-1.; normal=normalize((viewMatrix*vec4(normalize(vec3(rn.x*.16,1.,rn.y*.16)),0.)).xyz);`)
      .replace('#include <opaque_fragment>', `{ vec3 V=normalize(cameraPosition-vWP); vec3 N=normalize(vec3(rn.x*.10,1.,rn.y*.10)); vec3 R=reflect(-V,N); R.y=abs(R.y)+.02;
        vec3 sky=mix(zhHaze(R)*1.05,vec3(.26,.40,.62),smoothstep(.1,.8,R.y)); vec3 rc=sky; float st=.06; vec3 p=vWP; bool in1=max(abs(vWP.x),abs(vWP.z))<15.;
        if(in1) for(int i=0;i<18;i++){ p+=R*st; st*=1.17; if(p.y>2.6) break; if(p.y<hf(p.xz)){ rc=texture2D(tC,cu(p.xz)).rgb*.72; break; } }
        float dep=in1?max(0.,${(-WATER).toFixed(3)}*-1.-hf(vWP.xz+rn.xy*.02)):.3; vec3 bed=in1?texture2D(tC,cu(vWP.xz+rn.xy*.03)).rgb:vec3(.05); vec3 body=mix(vec3(.022,.045,.045),bed*vec3(.62,.72,.6),exp(-dep*11.));
        float F=.03+.97*pow(1.-max(dot(V,N),0.),5.); F=min(1.,F*1.6+.10); float edge=smoothstep(.035,.0,dep)*step(.0001,dep); float fn=zhNoise(vWP.xz*28.+vec2(0.,-uT*.6)); 
        outgoingLight=mix(body,rc,F)+reflectedLight.directSpecular*.4+vec3(.75,.72,.62)*edge*smoothstep(.45,.8,fn)*.35; }
        #include <opaque_fragment>`);
  });
  const water = new THREE.Mesh(wg, wm); water.receiveShadow = true; scene.add(water);

  /* mist ribbons drifting along the river */
  const mm = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { ...A.u }, vertexShader: 'varying vec2 vUv; varying vec3 w; void main(){ vUv=uv; vec4 q=modelMatrix*instanceMatrix*vec4(position,1.); w=q.xyz; gl_Position=projectionMatrix*viewMatrix*q; }',
    fragmentShader: `varying vec2 vUv; varying vec3 w; uniform float uT; uniform vec3 uHazeC,uHazeW;\n float h(vec2 p){ return fract(sin(dot(p,vec2(12.98,78.23)))*43758.5); } float n(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y); }
      void main(){ vec2 p=w.xz*.7+vec2(uT*.03,uT*.012); float d=n(p)*.55+n(p*2.3)*.3+n(p*5.1)*.15; float e=1.-length(vUv*2.-1.); float a=smoothstep(0.,.55,e)*smoothstep(.35,.8,d)*.30; gl_FragColor=vec4(mix(uHazeC,uHazeW,.45)*1.05,a); }` });
  const ml: Inst[] = []; for (let i = 0; i < 13; i++) { const z = -19 + i * 3.1; ml.push({ x: riverX(z) + (rng() - 0.5) * 1.6, y: -0.05 + rng() * 0.5, z, s: 2.6 + rng() * 1.6, sz: 1.8 + rng() * 1.1, sy: 1, ry: rng() }); }
  const mg = new THREE.PlaneGeometry(2, 2); mg.rotateX(-Math.PI / 2); const mist = instanced(mg, mm, ml, false, false); mist.renderOrder = 5; scene.add(mist);

  return {
    scene, anchor: new THREE.Vector3(AX, AY, AZ), heightAt: (x, z) => Math.max(WATER, ground(x, z)) + 0.9 * forestMask(x, z), pickables, sun, pitch: 50,
    look: FOREST_LOOK, update: (f) => A.update(f),
  };
  function groundMaterial(maps: typeof gm) { const m = new THREE.MeshStandardMaterial({ map: maps.map, normalMap: maps.normalMap, roughness: 0.92, vertexColors: true }); extend(m, 'zhGr0', (s) => { s.uniforms.tW = { value: maps.map }; s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nuniform sampler2D tW; ${WILD_FN}`).replace('#include <map_fragment>', `if(length(vG.xz)<${(REACH0 - 1).toFixed(1)}) discard; diffuseColor.rgb*=zhWild(vMapUv);`); }); return m; }
};
export default build;
