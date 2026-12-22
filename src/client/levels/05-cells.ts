import * as THREE from 'three';
import type { LevelFactory } from '../engine/types';
import { bakePBR, clamp, lerp, makeEnv, makeSun, mulberry32, noise3, smoothstep } from '../engine/kit';
import { Bag, V, aim, blob, fib, g3, instances, limb, tissue, trs } from './lib/micro-kit';
import { BED, windowGeometry, windowMaterial, winR } from './lib/micro-window';
import { CREST, FLOOR, HALF_WALL, HERO, VACUOLE, bend, focusHeight, outline, plan, rim, type Cell } from './lib/micro-cells';

const SUN: [number, number, number] = [-0.8, 0.92, -0.42];

const build: LevelFactory = (ctx) => {
  const { renderer, q } = ctx; const scene = new THREE.Scene(); const pick: THREE.Object3D[] = [];
  const { kept: cells, plastids, anchor, heroYaw, nuclei } = plan();
  const sun = makeSun(SUN, 0xffe6bc, 4.6, q(1024, 2048, 2048), 26); sun.shadow.normalBias = 0.05; scene.add(sun);
  scene.environment = makeEnv(renderer, {
    top: '#bfdcd8', horizon: '#a9c882', bottom: '#2c4a14', intensity: 0.45,
    lights: [{ dir: SUN, color: '#fff3dc', size: 0.22, intensity: 20 }, { dir: [0.7, 0.45, -0.6], color: '#d4ecf4', size: 0.55, intensity: 1.8 }, { dir: [0.5, 0.2, 0.9], color: '#f2f6e8', size: 0.4, intensity: 1.8 }],
  });
  scene.environmentIntensity = 0.62;
  const bg = new THREE.Color('#5c8a34'); /* no background: a cut-out that ends at the lip */ scene.fog = new THREE.FogExp2(bg, 0.005);
  const proxyMat = new THREE.MeshBasicMaterial();
  const proxy = (o: THREE.Mesh) => { o.visible = false; scene.add(o); pick.push(o); return o; };

  /* ---- walls and floors ---- */
  const maps = bakePBR(renderer, {
    size: q(256, 512, 1024), normalStrength: 3, frag: `void surface(vec2 uv,out vec3 a,out float h,out float r,out float o){
      vec2 w=vec2(zhFbmT(uv,5.),zhFbmT(uv+.41,5.))-.5; vec3 v=zhVoronoi((uv+w*.1)*30.,30.), v2=zhVoronoi((uv+w*.04)*90.,90.); float fib=0.; vec2 u=uv+w*.09; fib+=abs(sin((u.x+u.y)*6.2831853*22.+zhFbmT(uv,9.)*9.)); fib+=abs(sin((u.x*2.-u.y)*6.2831853*17.+zhFbmT(uv+.2,9.)*9.)); fib*=.5;
      float b=1.-smoothstep(.05,.42,v.x), g=1.-smoothstep(.1,.5,v2.x); a=vec3(b*step(.6,v.z),fib,g*step(.5,v2.z)); h=.3*zhFbmT(uv,7.)+.3*a.x+.22*a.z+.18*fib; r=.4; o=1.; }`,
  });
  // profile across half a wall: inset from the shared boundary, height, material tag (0 wall face, 1 cut top, 2 floor)
  const PROF: [number, number, number][] = [[0.06, -2.6, 0], [0.03, -1.2, 0], [0.015, 0.2, 0], [0.012, CREST - 0.14, 0.2], [0.03, CREST - 0.04, 0.8], [0.075, CREST, 1], [0.15, CREST + 0.012, 1], [0.235, CREST, 1], [0.29, CREST - 0.03, 1], [HALF_WALL, CREST - 0.12, 0.5], [HALF_WALL + 0.02, CREST - 0.4, 0], [HALF_WALL + 0.025, 0, 0], [HALF_WALL + 0.03, FLOOR + 0.55, 0], [HALF_WALL + 0.1, FLOOR + 0.24, 0.0], [HALF_WALL + 0.26, FLOOR + 0.06, 0], [HALF_WALL + 0.52, FLOOR, 0]];
  const floorY = (x: number, z: number) => FLOOR + (noise3(x * 0.9, z * 0.9, 4) - 0.5) * 0.22 + (noise3(x * 2.6, z * 2.6, 6) - 0.5) * 0.07;
  const mkWalls = (list: { c: Cell; n: number; skip: number }[], full: boolean) => {
    const P: number[] = [], T: number[] = [], C: number[] = [], I: number[] = [];
    for (const { c, n, skip } of list) {
      const prof = PROF.filter((_, i) => i % skip === 0 || i === 5 || i === 8 || i === 9 || i === 15); const air = c.kind === 'air';
      const rings = air ? 0 : full ? 7 : 2, base = P.length / 3; const rows: [number, number, number, number][] = air ? [] : prof.map((p) => [...p, 0] as [number, number, number, number]);
      for (let k = 1; k <= rings; k++) rows.push([HALF_WALL + 0.52, 0, 3, k / rings]);
      if (air) rows.push([0.05, -2.7, 4, 0], [0.05, -2.7, 4, 1]);
      rows.forEach(([ins, y, tag, k], ri) => {
        for (let j = 0; j <= n; j++) {
          const a = (j / n) * Math.PI * 2; let r = outline(c, a, ins, lerp(26, 9, clamp(ins * 2.2, 0, 1))); if (tag >= 3) r *= (1 - k) * (tag === 4 ? 1.35 : 1);
          let [x, z] = [c.x + Math.cos(a) * r, c.z + Math.sin(a) * r]; [x, z] = bend(x, z);
          const wob = (noise3(x * 0.55, z * 0.55, 12) - 0.5) * 0.3 + (noise3(x * 2.4, z * 2.4, 2) - 0.5) * 0.05; const yy = tag === 3 || (ri >= 13 && !air && prof[Math.min(ri, prof.length - 1)][0] > 0.5) ? floorY(x, z) + (tag === 3 ? 0 : y - FLOOR) : y + (y > 0.2 ? wob : 0);
          P.push(x, yy, z); T.push(ins, tag, (j / n) * (5 / 0.28), c.seed); const cl = new THREE.Color(c.kind === 'air' ? '#123' : '#fff'); C.push(cl.r, cl.g, cl.b);
          if (ri < rows.length - 1 && j < n) { const b = base + ri * (n + 1) + j; I.push(b, b + n + 1, b + 1, b + 1, b + n + 1, b + n + 2); }
        }
      });
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('aW', new THREE.Float32BufferAttribute(T, 4)); g.setIndex(I); g.computeVertexNormals();
    return g;
  };
  const wallMat = tissue(new THREE.MeshPhysicalMaterial({ roughness: 0.42, side: THREE.FrontSide }), 'wall', {
    attrs: { aW: 'vec4' }, uniforms: { tA: { value: maps.map }, tN: { value: maps.normalMap } }, pars: 'uniform sampler2D tA,tN;',
    body: `float ins=v_aW.x, tag=v_aW.y; vec3 wn=inverseTransformDirection(normalize(vNormal),viewMatrix); vec2 uv=abs(wn.y)>.6?zhW.xz*.28:vec2(v_aW.z,zhW.y)*.28; vec3 a=texture2D(tA,uv).rgb; a*=a;
      float top=smoothstep(.45,.95,tag)*(1.-smoothstep(1.,1.4,tag)); float fl=smoothstep(.36,.75,ins); float air=step(3.5,tag);
      float wig=zhNoise(zhW.xz*2.2)*.05+zhNoise(zhW.xz*9.)*.012; float s=ins+wig-.03; float lam=.5+.5*sin(s*72.); float fine=.5+.5*sin(s*210.+zhNoise(zhW.xz*5.)*3.); float ff=1.-smoothstep(.006,.02,zhPx);
      vec3 cut=mix(${g3('#c4d888')},${g3('#8fbb4e')},lam*.7*mix(.4,1.,ff)); cut=mix(cut,cut*.82,fine*ff*.6); cut=mix(cut,${g3('#5f7a2c')},(1.-smoothstep(.02,.055,ins))*.7); cut=mix(cut,${g3('#e4efb4')},smoothstep(.24,.3,s)*(1.-smoothstep(.32,.37,s))*.8);
      vec3 face=mix(${g3('#74ad42')},${g3('#b2d06a')},a.g*.6+zhNoise(zhW*1.3)*.4); face=mix(face,${g3('#4b9238')},smoothstep(.3,-.9,zhW.y)*.7); float pit=(1.-smoothstep(.12,.3,zhVoronoi(uv*7.+vec2(0.,14.),35.).x)); face*=1.-pit*.45; if(ins<.2) face*=smoothstep(-1.6,.6,zhW.y);
      vec3 cy=mix(${g3('#3c8a34')},${g3('#86bf56')},zhFbm(zhW.xz*.8+v_aW.w*30.)); cy=mix(cy,${g3('#c9e08e')},a.x*.5); cy=mix(cy,${g3('#e7a24a')},a.z*step(.62,zhNoise(zhW.xz*1.1+4.))*.75); float strand=smoothstep(.62,.8,zhNoise(zhW.xz*vec2(1.,1.)*1.6+zhNoise(zhW.xz*3.))); cy=mix(cy,${g3('#b4e08c')},strand*.35);
      vec3 c=mix(face,cut,top); c=mix(c,cy,fl); if(air>.5){ vec3 dv=normalize(zhW-cameraPosition); vec2 dp=zhW.xz+dv.xz/max(-dv.y,.3)*1.6; vec3 lv=zhVoronoi(dp*.42+zhNoise(dp*.7)*.3,0.); float bl=smoothstep(.04,.5,lv.y-lv.x); vec3 l2=zhVoronoi(dp*1.9,0.); c=mix(vec3(.006,.022,.006),mix(vec3(.02,.09,.02),vec3(.05,.15,.03),lv.z),bl)*(1.+.8*(1.-smoothstep(.2,.4,l2.x))*bl); c*=.55; zhE=c*.6; } diffuseColor.rgb=c;
      zhR=mix(mix(.34,.5,top),.24,fl); zhE+=c*mix(${g3('#d8e87a')}*.22*smoothstep(-.7,.8,zhW.y)*(1.-top)+${g3('#f6ee9a')}*.16*top,${g3('#b8f070')}*.12,fl)*(1.-air); nT=(texture2D(tN,uv).xy*2.-1.)*mix(1.,.45,top); wN=wn;`,
    normal: '(normalize(normal+(viewMatrix*vec4(abs(wN.y)>.6?vec3(nT.x,0.,nT.y):normalize(vec3(wN.z,.001,-wN.x))*nT.x+vec3(0.,nT.y,0.),0.)).xyz*.6))',
    rim: '#d8ffb0', rimK: 0.12, sss: '#d6f08a', sssK: 0.3,
  });
  (wallMat as THREE.Material).onBeforeCompile = ((prev) => function (this: THREE.Material, s: THREE.WebGLProgramParametersWithUniforms, r: THREE.WebGLRenderer) { prev.call(this, s, r); s.fragmentShader = s.fragmentShader.replace('uniform sampler2D tA,tN;', 'uniform sampler2D tA,tN; vec2 nT; vec3 wN;'); })(wallMat.onBeforeCompile);
  const w1 = new THREE.Mesh(mkWalls(cells.map((c) => ({ c, n: q(34, 60, 80), skip: 1 })), true), wallMat); w1.castShadow = w1.receiveShadow = true;
  scene.add(w1); proxy(new THREE.Mesh(mkWalls(cells.map((c) => ({ c, n: 26, skip: 1 })), false), proxyMat));
  const deep = new THREE.Mesh(new THREE.CircleGeometry(12.5, 40).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: '#0a2408', roughness: 0.6 })); deep.position.y = -2.75; scene.add(deep);
  // the clear cell this tissue lies in, peeled open: level 4 draws the very same lip around it
  const lip = new THREE.Mesh(windowGeometry(q(120, 200, 300), q(14, 22, 32)), windowMaterial()); lip.castShadow = lip.receiveShadow = true; scene.add(lip); proxy(new THREE.Mesh(windowGeometry(72, 10), proxyMat));

  /* ---- vacuoles ---- */
  const tops = new Map<number, number>();
  const vacGeo = (c: Cell, w: number, h: number) => {
    const grow = c.kind === 'vacuole' ? 0.98 : 1.55; const top = c.kind === 'vacuole' ? 0.42 + (c.seed - 0.5) * 0.36 : 0.05; tops.set(c.i, top); const ox = c.kind === 'nucleus' ? Math.cos(c.seed * 40) * 1.1 : 0, oz = c.kind === 'nucleus' ? Math.sin(c.seed * 40) * 1.1 : 0;
    return blob(w, h, (d) => { const a = Math.atan2(d.z, d.x), k = Math.hypot(d.x, d.z); const s = c.kind === 'nucleus' ? 0.5 : 1; const r = outline(c, a, grow, 4) * s * (1 + 0.06 * Math.sin(a * 3 + c.seed * 20)); const f = Math.pow(k, 0.72); const [x, z] = bend(c.x + ox + Math.cos(a) * r * f, c.z + oz + Math.sin(a) * r * f); return V(x, lerp(FLOOR - 0.1, top, Math.pow(d.y * 0.5 + 0.5, 0.8)) + (noise3(x * 0.8, z * 0.8, 3) - 0.5) * 0.22 * (d.y > 0 ? 1 : 0), z); });
  };
  const vb = new Bag(), vp = new Bag(), hue = VACUOLE.map((h) => new THREE.Color(h));
  for (const c of cells) { if (c.kind !== 'vacuole' && c.kind !== 'nucleus') continue; vb.add(vacGeo(c, q(24, 36, 48), q(14, 20, 26)), null, hue[c.hue]); vp.add(vacGeo(c, 18, 9), null, 0); }
  const vacMat = tissue(new THREE.MeshPhysicalMaterial({ roughness: 0.05, vertexColors: true, transparent: true, envMapIntensity: 1.6, clearcoat: 0.6, clearcoatRoughness: 0.02 }), 'vac', {
    body: `vec3 vv=normalize(cameraPosition-zhW); vec3 tint=vColor.rgb; float f=pow(1.-zhNV,2.); vec3 p1=zhW-vv/max(vv.y,.3)*.35, p2=zhW-vv/max(vv.y,.3)*.9; // two parallax layers under the membrane
      float cloud=zhFbm(p2.xz*.9+p2.y); vec3 v=zhVoronoi(p1.xz*1.7,0.); float ves=1.-smoothstep(.12,.3,v.x*(1.+v.z)); float ring=smoothstep(.2,.28,v.x*(1.+v.z))*(1.-smoothstep(.28,.34,v.x*(1.+v.z))); vec3 v3=zhVoronoi(p2.xz*3.1+7.,0.); float sp=(1.-smoothstep(.05,.2,v3.x))*step(.6,v3.z);
      vec3 deep=tint*tint*.42; float gl=pow(zhNV,3.); vec3 c=mix(deep,tint*.75,smoothstep(.25,.75,cloud)); c=mix(c,tint*1.1+.06,ves*.35*step(.45,v.z)+ring*.4*step(.45,v.z)); c+=sp*.18*tint; c=mix(c,mix(tint,vec3(1.),.45),f*.75); diffuseColor.rgb=c; zhE=tint*mix(tint,vec3(1.),.25)*(.14+.36*gl*smoothstep(.25,.8,cloud)); zhR=.05+.08*zhNoise(zhW.xz*3.); diffuseColor.a=clamp(.46+.40*smoothstep(.22,.27,tint.r)+.5*f+.22*smoothstep(.4,.8,cloud)+ves*.12,0.,.97);`,
    bump: 'zhNoise(p*1.7)*.10+zhNoise(p*5.)*.018', bumpF: 5, rim: '#eafff6', rimK: 0.32, rimP: 3, sss: '#ffffff', sssK: 0.25,
  });
  const vac = new THREE.Mesh(vb.build(), vacMat); vac.castShadow = vac.receiveShadow = true; scene.add(vac); proxy(new THREE.Mesh(vp.build(), proxyMat));

  /* ---- chloroplasts ---- */
  const lens = (w: number, h: number) => blob(w, h, (d) => { const k = Math.hypot(d.x, d.z); return V(d.x * 1.18, Math.sign(d.y) * Math.pow(Math.abs(d.y), 0.85) * 0.4 * (1 + 0.1 * noise3(d.x * 2 + 4, d.z * 2, 1)), d.z * (0.78 + 0.05 * Math.sin(d.x * 2.4)) * (1 + 0.04 * k)); });
  const PLAST = `vec3 v=zhVoronoi(p*GR,0.); float gr=1.-smoothstep(.2,.4,v.x); float ln=.5+.5*sin(p.x*GR*4.+zhNoise(p*GR)*4.);`;
  const plastBody = (gr: string) => `vec2 p=zhO.xz+zhS*7.; ${PLAST.replace(/GR/g, gr)} float up=smoothstep(-.2,.3,abs(zhO.y)); gr*=smoothstep(.04,.15,abs(zhO.y)); float edge=pow(1.-zhNV,1.6); vec3 lo=mix(${g3('#1d6b1c')},${g3('#2f8a1e')},zhS), hi=mix(${g3('#7ccc3a')},${g3('#a4d84a')},zhS); vec3 c=mix(lo,hi,.35+.35*zhNoise(p*3.)+.12*ln); c=mix(c,${g3('#0c4a16')},gr*.72*(1.-edge)); vec3 s=zhVoronoi(p*2.1+3.,0.); c=mix(c,${g3('#eef0c0')},(1.-smoothstep(.1,.17,s.x))*step(.62,s.z)*.75); c=mix(c,hi*1.05,edge*.7); diffuseColor.rgb=c; zhE=c*${g3('#a8ff50')}*.14; zhR=.2+.18*zhNoise(p*8.); HERO`;
  const plastMat = tissue(new THREE.MeshPhysicalMaterial({ roughness: 0.28 }), 'plastid', { body: plastBody('6.5').replace('HERO', ''), bump: 'vec3 v=zhVoronoi((p.xz+zhS*7.)*6.5,0.); return (1.-smoothstep(.15,.45,v.x))*.022*smoothstep(.04,.15,abs(p.y))+zhNoise(p*9.)*.012;', bumpF: 14, rim: '#d4ff80', rimK: 0.22, sss: '#c6ff60', sssK: 0.5 });
  const pm = plastids.map((p) => ({ far: Math.hypot(p.x, p.z), m: trs(V(p.x, p.y, p.z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, p.yaw, 0)).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(p.tilt, 0, p.roll))), p.s) }));
  { // spilt from cut cells on to the bed of the opened cell
    const r5 = mulberry32(0x5b17); for (let i = 0; i < 420 && pm.length < plastids.length + 80; i++) {
      const a = r5() * 6.283, r = winR(a) - 3.6 - r5() * r5() * 7, x = Math.cos(a) * r, z = Math.sin(a) * r, s = 0.36 + r5() * 0.3, yaw = r5() * 6.28, up = r5();
      if (cells.some((c) => { const d = Math.hypot(x - c.x, z - c.z); return d < outline(c, Math.atan2(z - c.z, x - c.x), -1.25, 9); })) continue;
      pm.push({ far: r, m: trs(V(x, BED + s * (up > 0.8 ? 0.5 : 0.2), z), new THREE.Euler(up > 0.8 ? 0.9 : 0.12, yaw, (up - 0.4) * 0.4), s) });
    }
  }
  scene.add(instances(lens(q(12, 16, 20), q(7, 9, 10)), plastMat, pm.map((p) => p.m))); proxy(instances(lens(8, 4), proxyMat as never, pm.map((p) => p.m)));
  // hero: a lens cut open into a bowl, exactly as HERO describes; level 6 lies in it
  const hq: [number, number, number][] = []; { // q, height, kind (0 floor, 1 lip, 2 envelope)
    for (let i = 0; i <= 8; i++) hq.push([0.001 + (HERO.floorQ * i) / 8, HERO.floorY, 0]); const n = q(12, 20, 28), hw = (1 - HERO.floorQ) / 2, m = (1 + HERO.floorQ) / 2;
    for (let i = 1; i < n; i++) { const t = -Math.cos((i / n) * Math.PI), k = HERO.lipQ - m; const base = t < 0 ? HERO.floorY : -HERO.ay * 0.55; hq.push([m + hw * t + k * (1 - t * t), base + (HERO.lipY - base) * Math.pow(1 - t * t, 0.5), 1]); }
    for (let i = 0; i <= 10; i++) { const a = (i / 10) * Math.PI * 0.5; hq.push([Math.pow(Math.cos(a), 0.6) * (1 - 0.02 * Math.sin(a * 2)) + 0.0005, -HERO.ay * (0.55 + 1.35 * Math.pow(Math.sin(a), 1.5)), 2]); }
  }
  const heroGeo = (seg: number, skip: number) => { const pr = hq.filter((_, i) => i % skip === 0 || i === hq.length - 1), P: number[] = [], K: number[] = [], I: number[] = []; pr.forEach(([r, y, k], i) => { for (let j = 0; j < seg; j++) { const a = (j / seg) * 6.283185; P.push(Math.cos(a) * r * HERO.ax, y + (k === 1 ? (noise3(Math.cos(a) * 4 + 9, Math.sin(a) * 4, 2) - 0.5) * 0.02 : 0), -Math.sin(a) * r * HERO.az); K.push(r, k); if (i) { const b = (i - 1) * seg + j, c = (i - 1) * seg + ((j + 1) % seg); I.push(b, b + seg, c, c, b + seg, c + seg); } } }); const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('aK', new THREE.Float32BufferAttribute(K, 2)); g.setIndex(I); g.computeVertexNormals(); return g; };
  const heroMat = tissue(new THREE.MeshPhysicalMaterial({ roughness: 0.26, clearcoat: 0.4, clearcoatRoughness: 0.15 }), 'hero', { attrs: { aK: 'vec2' },
    body: `vec2 p=zhO.xz; float Q=v_aK.x, env=smoothstep(1.3,1.9,v_aK.y), lip=smoothstep(${HERO.floorQ.toFixed(2)},${(HERO.floorQ + 0.06).toFixed(2)},Q)*(1.-env);
      float n=zhFbm(p*6.), n2=zhFbm(p*22.); vec3 fl=mix(vec3(.05,.20,.02),vec3(.13,.36,.03),smoothstep(.3,.68,n)); vec3 v=zhVoronoi(p*26.,0.); fl=mix(fl,vec3(.03,.15,.015),(1.-smoothstep(.18,.42,v.x))*.6); fl*=.8+.4*n2;
      float ln=.5+.5*sin((Q-.8)*150.+n*3.); vec3 lp=mix(vec3(.34,.56,.12),vec3(.62,.74,.34),smoothstep(-.03,.06,zhO.y)); lp*=.92+.1*ln; lp=mix(lp,vec3(.16,.40,.04),(1.-smoothstep(.004,.012,abs(Q-.885)))*.55);
      vec3 ev=mix(vec3(.05,.22,.015),vec3(.22,.50,.04),.35+.4*zhNoise(zhO*4.)); vec3 g=zhVoronoi(vec2(atan(zhO.z,zhO.x)*9.,zhO.y*12.),0.); ev=mix(ev,vec3(.02,.13,.01),(1.-smoothstep(.15,.45,g.x))*.6);
      vec3 c=mix(fl,lp,lip); c=mix(c,ev,env); diffuseColor.rgb=c; zhE=c*vec3(.5,.9,.25)*.14; zhR=mix(.4,.24,lip)+.1*(n2-.5);`,
    bump: 'zhNoise(p*9.)*.014+zhNoise(p*31.)*.004+zhNoise(p*80.)*.0012', bumpF: 80, rim: '#dcff8a', rimK: 0.18, sss: '#c6ff60', sssK: 0.45 });
  const hero = new THREE.Mesh(heroGeo(q(64, 96, 128), 1), heroMat); hero.position.copy(anchor); hero.rotation.y = heroYaw; hero.castShadow = hero.receiveShadow = true; scene.add(hero);
  const heroP = new THREE.Mesh(heroGeo(28, 3), proxyMat); heroP.position.copy(hero.position); heroP.rotation.copy(hero.rotation); proxy(heroP);

  /* ---- nuclei: opened, with nucleolus ---- */
  const nuc = new Bag(), nucleoli: THREE.Matrix4[] = [], np = new Bag(), er = new Bag(); const NR = 1.22;
  for (const c of cells) {
    if (c.kind !== 'nucleus') continue; const hi = true; const { s, x, z } = nuclei.find((n) => n.cell === c.i)!; const m = trs(V(x, FLOOR + 0.72, z), new THREE.Euler(0.25 * Math.cos(s), s, 0.25 * Math.sin(s)), 1);
    // lathe: outer envelope, rounded cut rim, inner chromatin bowl
    const pr: THREE.Vector2[] = []; const cut = 0.62; for (let i = 0; i <= 20; i++) { const a = -Math.PI / 2 + (i / 20) * (Math.PI / 2 + Math.asin(cut)); pr.push(new THREE.Vector2(Math.cos(a) * NR, Math.sin(a) * NR)); } const e = pr[pr.length - 1]; pr.push(new THREE.Vector2(e.x - 0.04, e.y + 0.035), new THREE.Vector2(e.x - 0.1, e.y + 0.02)); for (let i = 1; i <= 14; i++) { const a = Math.asin(cut) - (i / 14) * (Math.PI / 2 + Math.asin(cut)); pr.push(new THREE.Vector2(Math.max(0, Math.cos(a) * NR * 0.88), Math.sin(a) * NR * 0.72 + 0.08)); }
    const g = new THREE.LatheGeometry(hi ? pr : pr.filter((_, i) => i % 4 === 0 || i === 21 || i === pr.length - 1), hi ? q(24, 40, 56) : 12); nuc.add(g, m, '#fff', (v, k) => { const inner = V(v.x, v.y, v.z).length() < NR * 0.955 ? 1 : 0; k.setRGB(inner, clamp(v.y / NR * 0.5 + 0.5, 0, 1), Math.atan2(v.z, v.x) / 6.28318 + 0.5); }); if (hi) np.add(new THREE.LatheGeometry(pr, 18), m, 0);
    nucleoli.push(trs(V(0.28, -0.32, 0.12).applyMatrix4(m), new THREE.Euler(s, s, 0), 0.44));
    if (hi) for (let k = 0; k < 4; k++) { // ER cisternae hugging the nucleus
      const rr = NR + 0.24 + k * 0.17, a0 = s * 3 + k * 0.35, span = 2.5 - k * 0.3; const n = q(16, 28, 36), P: number[] = [], I: number[] = [], yb = FLOOR + 0.08; const H = 0.95 - k * 0.14;
      const rowsN = 7; for (let i = 0; i <= n; i++) for (let j = 0; j < rowsN * 2; j++) { const t = i / n, a = a0 + t * span; const jj = j < rowsN ? j : rowsN * 2 - 1 - j, v = jj / (rowsN - 1); const thick = 0.045 * Math.sin(Math.PI * clamp(v * 0.8 + 0.1, 0, 1)) * (j < rowsN ? -1 : 1); const w = rr + 0.09 * Math.sin(a * 7 + k) + 0.05 * Math.sin(v * 7 + a * 4) + thick; const hh = H * Math.pow(Math.sin(Math.PI * clamp(t, 0.02, 0.98)), 0.4) * (0.9 + 0.14 * Math.sin(a * 5 + k * 2)); P.push(x + Math.cos(a) * w, yb + v * hh, z + Math.sin(a) * w); if (i < n) { const b = i * rowsN * 2 + j, b2 = i * rowsN * 2 + ((j + 1) % (rowsN * 2)); I.push(b, b2, b + rowsN * 2, b2, b2 + rowsN * 2, b + rowsN * 2); } }
      const eg = new THREE.BufferGeometry(); eg.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); eg.setIndex(I); eg.computeVertexNormals(); er.add(eg, null, k % 2 ? '#5fb4d8' : '#7f9be6');
    }
  }
  const nucMat = tissue(new THREE.MeshPhysicalMaterial({ roughness: 0.35, vertexColors: true, side: THREE.DoubleSide }), 'nuc', {
    body: `float inr=vColor.r; vec3 d=normalize(zhO-0.); vec3 v=zhVoronoi(vec2(atan(zhO.z,zhO.x),zhO.y)*5.+zhO.x*4.,0.); float chr=zhFbm(zhW*4.2); vec3 o=mix(${g3('#5a3aa8')},${g3('#8f6fe0')},zhNoise(zhW*2.)); vec3 pw=zhVoronoi(vec2(vColor.b*34.,(vColor.g-.5)*11.),34.); float pore=(1.-smoothstep(.12,.24,pw.x)), pr=smoothstep(.18,.26,pw.x)*(1.-smoothstep(.26,.36,pw.x)); o=mix(o,${g3('#2a1460')},pore*.8); o=mix(o,${g3('#c0a8ff')},pr*.5);
      vec3 i=mix(${g3('#3a1a78')},${g3('#b05ad0')},smoothstep(.35,.7,chr)); i=mix(i,${g3('#ff8ad0')},smoothstep(.62,.8,zhFbm(zhW*7.+3.))*.6); vec3 c=mix(o,i,inr); diffuseColor.rgb=c; zhE=c*mix(vec3(.08),vec3(.22,.12,.3),inr); zhR=mix(.28,.5,inr);`,
    bump: 'zhNoise(p*8.)*.035+zhNoise(p*17.)*.018', bumpF: 17, rim: '#d8c0ff', rimK: 0.4, sss: '#c8a0ff', sssK: 0.45,
  });
  const nm = new THREE.Mesh(nuc.build(), nucMat); nm.castShadow = nm.receiveShadow = true; scene.add(nm); proxy(new THREE.Mesh(np.build(), proxyMat));
  scene.add(instances(blob(q(20, 32, 44), q(14, 22, 30), (d) => d.clone().multiplyScalar(0.9 + 0.2 * noise3(d.x * 3 + 5, d.y * 3, d.z * 3))), tissue(new THREE.MeshPhysicalMaterial({ roughness: 0.4 }), 'nucleolus', { body: `float n=zhFbm(zhO*3.); diffuseColor.rgb=mix(${g3('#a02a78')},${g3('#ff9ac0')},smoothstep(.3,.65,n)); zhE=diffuseColor.rgb*${g3('#ff70b0')}*.2;`, bump: 'zhNoise(p*6.)*.1+zhNoise(p*15.)*.04', bumpF: 15, rim: '#ffd0e8', rimK: 0.4, sss: '#ff90c0', sssK: 0.5 }), nucleoli));
  const erMat = tissue(new THREE.MeshPhysicalMaterial({ roughness: 0.3, vertexColors: true, side: THREE.DoubleSide }), 'er', { body: `vec3 v=zhVoronoi(vec2(atan(zhW.x,zhW.z)*3.+zhW.x*7.,zhW.y*11.+zhW.z*6.),0.); float rb=1.-smoothstep(.14,.3,v.x); diffuseColor.rgb=mix(vColor.rgb,${g3('#f2d8ff')},rb*.8); zhE=diffuseColor.rgb*.07;`, bump: 'zhNoise(p*14.)*.03', bumpF: 14, rim: '#dff4ff', rimK: 0.4, sss: '#a0d8ff', sssK: 0.45 });

  /* ---- organelles scattered on open floor ---- */
  const rng = mulberry32(0x0e6a); const taken: { x: number; z: number; r: number }[] = [{ x: anchor.x, z: anchor.z, r: 1.35 }];
  for (const p of plastids) taken.push({ x: p.x, z: p.z, r: p.s * (p.tilt > 1 ? 0.5 : 0.95) });
  for (const n of nucleoli) { const v = V(0, 0, 0).setFromMatrixPosition(n); taken.push({ x: v.x, z: v.z, r: 1.45 }); }
  const spot = (c: Cell, r: number, ins = 0.2): [number, number] | null => {
    for (let t = 0; t < 26; t++) { const a = rng() * 6.283, k = Math.sqrt(rng()), rr = outline(c, a, HALF_WALL + r + ins, 7) * k; const [x, z] = bend(c.x + Math.cos(a) * rr, c.z + Math.sin(a) * rr);
      if (c.kind === 'vacuole' && k < 0.8) continue; if (taken.every((o) => Math.hypot(o.x - x, o.z - z) > o.r + r)) { taken.push({ x, z, r }); return [x, z]; } }
    return null;
  };
  const live = cells.filter((c) => c.kind !== 'air');
  // crystal star (druse) as big landmark
  const cry = new Bag(), cryP = new Bag();
  for (const c of live) if (c.kind === 'druse') { const [x, z] = bend(c.x, c.z); taken.push({ x, z, r: 1.5 }); const o = V(x, FLOOR + 0.62, z); for (const d of fib(30)) { if (d.y < -0.6) continue; const l = 0.95 + rng() * 0.45, w = 0.2 + rng() * 0.12; const pg = new THREE.CylinderGeometry(w * 0.72, w * 0.5, l * 0.72, 4, 1).translate(0, l * 0.36, 0).toNonIndexed(), tip = new THREE.ConeGeometry(w * 0.72, l * 0.34, 4, 1).translate(0, l * 0.72 + l * 0.17, 0).toNonIndexed(); for (const g of [pg, tip]) { g.computeVertexNormals(); const m = trs(o, aim(d.clone().add(V(rng() - 0.5, rng() - 0.5, rng() - 0.5).multiplyScalar(0.35))), 1); cry.add(g, m, '#d8f2ff'); cryP.add(g, m, 0); } } }
  const crystal = new THREE.Mesh(cry.build(), tissue(new THREE.MeshPhysicalMaterial({ roughness: 0.08, vertexColors: true, envMapIntensity: 1.8 }), 'cry', { body: `float n=zhFbm(zhW*2.3); diffuseColor.rgb=mix(${g3('#6fb8c8')},${g3('#f0fbff')},pow(1.-zhNV,1.2)*.7+n*.35); zhE=${g3('#a8f0ff')}*.10*n; zhR=.06+.18*step(.6,zhNoise(zhW*vec3(9.,2.,9.)));`, rim: '#ffffff', rimK: 0.45, rimP: 2 })); crystal.castShadow = crystal.receiveShadow = true; scene.add(crystal); proxy(new THREE.Mesh(cryP.build(), proxyMat));
  // Golgi stacks
  const gol = new Bag(), golP = new Bag(), ves: THREE.Matrix4[] = [], vesC: THREE.Color[] = [];
  const vesicle = (x: number, y: number, z: number, r: number, col: string) => { ves.push(trs(V(x, y, z), new THREE.Euler(rng() * 6, 0, 0), r)); vesC.push(new THREE.Color(col)); };
  for (const c of live) { const n = c.kind === 'open' ? 2 : c.kind === 'vacuole' ? 0 : 1; for (let k = 0; k < n; k++) { const s = spot(c, 0.62); if (!s) continue; const m = trs(V(s[0], floorY(...s) + 0.1, s[1]), new THREE.Euler((rng() - 0.5) * 0.3, rng() * 6.28, (rng() - 0.5) * 0.3), 1);
    for (let l = 0; l < 6; l++) { const w = 0.62 - Math.abs(l - 2.2) * 0.06; const g = blob(q(16, 22, 28), q(6, 7, 8), (d) => { const a = Math.atan2(d.z, d.x), r = Math.hypot(d.x, d.z), e = 1 + 0.09 * Math.sin(a * 4 + l * 1.7) + 0.05 * Math.sin(a * 9 + l); const x = d.x * w * e * 1.25, z = d.z * w * e * 0.8; const roll2 = 1 + 1.3 * smoothstep(0.72, 0.96, r); return V(x, d.y * 0.036 * roll2 + (x * x + z * z) * 0.36, z); }); gol.add(g, m.clone().multiply(trs(V(0, l * 0.105, 0), null, 1)), ['#d8447c', '#e8568a', '#f0709a', '#f48aa8', '#f6a0b4', '#f8b8c4'][l]); if (l === 0 || l === 5) golP.add(blob(10, 5, (d) => { const x = d.x * w * 1.25, z = d.z * w * 0.8; return V(x, d.y * 0.05 + (x * x + z * z) * 0.36, z); }), m.clone().multiply(trs(V(0, l * 0.105, 0), null, 1)), 0); }
    for (let v = 0; v < 12; v++) { const a = rng() * 6.283; const p = V(Math.cos(a) * (0.85 + rng() * 0.3), 0.25 + rng() * 0.5, Math.sin(a) * (0.6 + rng() * 0.3)).applyMatrix4(m); vesicle(p.x, p.y, p.z, 0.05 + rng() * 0.06, '#f090ac'); } } }
  const golgi = new THREE.Mesh(gol.build(), tissue(new THREE.MeshPhysicalMaterial({ roughness: 0.25, vertexColors: true }), 'golgi', { body: 'diffuseColor.rgb*=.8+.3*zhNoise(zhW*6.); zhE=diffuseColor.rgb*.08;', bump: 'zhNoise(p*13.)*.02', bumpF: 13, rim: '#ffd8e4', rimK: 0.4, sss: '#ff90a8', sssK: 0.5 })); golgi.castShadow = golgi.receiveShadow = true; scene.add(golgi); proxy(new THREE.Mesh(golP.build(), proxyMat));
  // mitochondria
  const mito: THREE.Matrix4[] = [], mitoC: THREE.Color[] = [];
  for (const c of live) { const n = c.kind === 'open' ? 11 : c.kind === 'vacuole' ? 5 : 7; for (let k = 0; k < n; k++) { const l = 0.3 + rng() * 0.16; const s = spot(c, l * 0.85, 0); if (!s) continue; mito.push(trs(V(s[0], floorY(...s) + l * 0.36 + rng() * 0.12, s[1]), new THREE.Euler((rng() - 0.5) * 0.5, rng() * 6.28, (rng() - 0.5) * 0.7), l)); mitoC.push(new THREE.Color(['#e8842a', '#f09a34', '#d86a20'][Math.floor(rng() * 3)])); } }
  const mg = (w: number, h: number) => blob(w, h, (d) => { const x = Math.sign(d.x) * Math.pow(Math.abs(d.x), 0.8) * 1.25; return V(x, d.y * 0.46, d.z * 0.46 + 0.16 * x * x - 0.1); });
  scene.add(instances(mg(q(12, 16, 22), q(8, 10, 14)), tissue(new THREE.MeshPhysicalMaterial({ roughness: 0.3 }), 'mito', { body: `float cr=sin(zhO.x*21.+sin(zhO.z*9.+zhS*20.)*1.1+zhNoise(zhO*3.)*2.); float m=smoothstep(.1,.8,cr)*smoothstep(1.,.75,abs(zhO.x)*.9); diffuseColor.rgb=mix(diffuseColor.rgb*.62,mix(diffuseColor.rgb,${g3('#ffe0a0')},.45),m); zhE=diffuseColor.rgb*${g3('#ff9a40')}*.14;`, bump: 'sin(p.x*21.+sin(p.z*9.+zhS*20.)*1.1+zhNoise(p*3.)*2.)*.02+zhNoise(p*14.)*.02', bumpF: 14, rim: '#ffd090', rimK: 0.35, sss: '#ffa050', sssK: 0.55 }), mito, mitoC)); proxy(instances(mg(10, 6), proxyMat as never, mito));
  // free ER lace on open floors, cytoskeleton strands across the cells
  const str = new Bag();
  for (const c of live) {
    const n = c.kind === 'vacuole' ? 2 : c.kind === 'nucleus' ? 4 : 5; for (let k = 0; k < n; k++) { const a = rng() * 6.283, b = a + (c.kind === 'vacuole' ? 0.7 + rng() * 0.6 : 1.6 + rng() * 2.4); const p = rim(c, a, HALF_WALL, 9), e = rim(c, b, HALF_WALL, 9); if ((c.kind === 'hero' || c.kind === 'druse') && k > 2) break; const y0 = FLOOR + 0.35 + rng() * 0.9, y1 = FLOOR + 0.35 + rng() * 0.9; const mid = V((p[0] + e[0]) / 2 + (rng() - 0.5), FLOOR + 0.2 + rng() * 0.25, (p[1] + e[1]) / 2 + (rng() - 0.5)); if (Math.hypot(mid.x - anchor.x, mid.z - anchor.z) < 1.5 || nucleoli.some((n) => Math.hypot(mid.x - n.elements[12], mid.z - n.elements[14]) < 1.5)) continue; const w = 0.012 + rng() * 0.016; const wx = () => (rng() - 0.5) * 0.7; str.add(limb([V(p[0], y0, p[1]), V(lerp(p[0], mid.x, 0.45) + wx(), lerp(y0, mid.y, 0.8), lerp(p[1], mid.z, 0.45) + wx()), mid, V(lerp(e[0], mid.x, 0.5) + wx(), lerp(y1, mid.y, 0.8), lerp(e[1], mid.z, 0.5) + wx()), V(e[0], y1, e[1])], (t) => w * (1 + 2.4 * Math.pow(Math.abs(t - 0.5) * 2, 14)), q(12, 18, 26), q(4, 6, 7)), null, '#a8dcae'); }
  }
  const strands = new THREE.Mesh(str.build(), tissue(new THREE.MeshPhysicalMaterial({ roughness: 0.2, vertexColors: true }), 'strand', { rim: '#ffffff', rimK: 0.4, sss: '#c8ffe8', sssK: 0.4 })); strands.castShadow = true; scene.add(strands);
  const ers = new THREE.Mesh(er.build(), erMat); ers.castShadow = ers.receiveShadow = true; scene.add(ers); pick.push(ers);
  // vesicles, oil bodies, ribosome dust
  for (const c of live) { const n = c.kind === 'vacuole' ? 12 : 26; for (let k = 0; k < n; k++) { const oil = rng() < 0.22, r = oil ? 0.13 + rng() * 0.16 : 0.05 + rng() * 0.09; const a = rng() * 6.283, kk = c.kind === 'vacuole' ? 0.86 + rng() * 0.14 : Math.sqrt(rng()); const rr = outline(c, a, HALF_WALL + r + 0.1, 8) * kk; const [x, z] = bend(c.x + Math.cos(a) * rr, c.z + Math.sin(a) * rr); if (Math.hypot(x - anchor.x, z - anchor.z) < 1.35 || nuclei.some((n) => Math.hypot(x - n.x, z - n.z) < 1.3)) continue; vesicle(x, floorY(x, z) + r * 0.8, z, r, oil ? '#f6cf4a' : ['#bdf0e0', '#8fd0f0', '#d0b8f4', '#e8f4c0'][Math.floor(rng() * 4)]); } }
  scene.add(instances(blob(q(6, 8, 10), q(4, 5, 7), (d) => d), tissue(new THREE.MeshPhysicalMaterial({ roughness: 0.1, envMapIntensity: 1.2 }), 'ves', { body: 'diffuseColor.rgb=mix(diffuseColor.rgb*.45,diffuseColor.rgb,.35+.65*pow(1.-zhNV,1.4)); zhE=diffuseColor.rgb*.1;', rim: '#ffffff', rimK: 0.4, rimP: 2.4, sss: '#ffffff', sssK: 0.35 }), ves, vesC));
  const rb: THREE.Matrix4[] = []; const r3 = mulberry32(0x41b0); for (const c of live) for (let k = 0; k < q(30, 60, 85); k++) { const a = r3() * 6.283, rr = outline(c, a, HALF_WALL + 0.05, 9) * Math.sqrt(r3()); const [x, z] = bend(c.x + Math.cos(a) * rr, c.z + Math.sin(a) * rr); if (Math.hypot(x - anchor.x, z - anchor.z) < 0.6) continue; const s = 0.018 + r3() * 0.022; rb.push(trs(V(x, floorY(x, z) + s * 0.6, z), null, s)); }
  scene.add(instances(new THREE.IcosahedronGeometry(1, 0), tissue(new THREE.MeshStandardMaterial({ color: '#d8c8a0', roughness: 0.5 }), 'ribo', { rim: '#fff', rimK: 0.2 }), rb, undefined, false));

  /* ---- drifting granules ---- */
  const motes = new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(Array.from({ length: 110 }, () => [r3() * 26 - 13, r3() * 4.5, r3() * 26 - 13]).flat(), 3)), new THREE.PointsMaterial({ size: 0.05, color: new THREE.Color(0.9, 1.4, 1.1), transparent: true, opacity: 0.5, depthWrite: false })); scene.add(motes);
  return {
    scene, anchor, pickables: pick, sun, pitch: 54, heightAt: focusHeight, cutout: true, rim: { inner: 30, outer: 32 },
    look: { exposure: 1, saturation: 1.04, contrast: 1.1 },
    update: (f) => { motes.position.set(Math.sin(f.time * 0.09) * 0.8, Math.sin(f.time * 0.13) * 0.35, Math.cos(f.time * 0.08) * 0.8); },
  };
};
export default build;
