import * as THREE from 'three';
import type { LevelFactory } from '../engine/types';
import { bakePBR, bakeTexture, clamp, lerp, makeEnv, makeSun, mulberry32, noise3, smoothstep } from '../engine/kit';
import { Bag, V, aim, blob, fib, g3, instances, limb, tissue, trs } from './lib/micro-kit';
import { ANCHOR, DEWS, STOMATA, TILE, bakeSkin, roll } from './lib/micro-skin';
import { WIN_R, WIN_Y, windowGeometry, windowMaterial, winR } from './lib/micro-window';

const SUN: [number, number, number] = [-0.8, 0.92, -0.42];

const build: LevelFactory = (ctx) => {
  const { renderer, q, rng } = ctx; const scene = new THREE.Scene(); const pick: THREE.Object3D[] = [];
  const skin = bakeSkin(renderer, q(1024, 2048, 2048));
  const flat = (r: number) => 1 - 0.5 * smoothstep(9, 21, r); // relief dies away into the leaf's own fine texture
  const H = (x: number, z: number) => skin.at(x, z) * flat(Math.hypot(x, z)) + roll(x, z);
  const sun = makeSun(SUN, 0xffe4b6, 4.6, q(1024, 2048, 2048), 13.5); scene.add(sun);
  scene.environment = makeEnv(renderer, {
    top: '#c4d8d8', horizon: '#a6bc84', bottom: '#26360f', intensity: 0.42,
    lights: [{ dir: SUN, color: '#fff0d8', size: 0.2, intensity: 22 }, { dir: [0.8, 0.5, 0.5], color: '#e0ecf0', size: 0.6, intensity: 1.7 }, { dir: [0.2, 0.25, -1], color: '#f0f6e4', size: 0.4, intensity: 1.6 }],
  });
  scene.environmentIntensity = 0.62;
  const bg = new THREE.Color('#6f9a34'); scene.background = bg; scene.fog = new THREE.FogExp2(bg, 0.004);

  /* ---- landmarks shared with the baked light map ---- */
  const discs: { x: number; z: number; r: number }[] = [...DEWS, ...STOMATA.map((s) => ({ x: s.x, z: s.z, r: 1.5 * s.s })), { x: ANCHOR.x, z: ANCHOR.z, r: 1.25 }];
  const free = (x: number, z: number, r: number) => discs.every((d) => Math.hypot(d.x - x, d.z - z) > d.r + r);

  /* ---- hairs ---- */
  const HAIR: { x: number; z: number; h: number; k: 'fork' | 'gland' | 'spike'; lean: number; a: number }[] = [
    { x: 3.4, z: 1.9, h: 4.6, k: 'fork', lean: 0.35, a: 0.6 }, { x: -7.9, z: 5.4, h: 5.2, k: 'fork', lean: 0.3, a: 3.6 }, { x: -4.0, z: -6.4, h: 4.2, k: 'fork', lean: 0.5, a: 4.6 }, { x: 8.2, z: -2.6, h: 5, k: 'fork', lean: 0.3, a: 5.6 },
    { x: 4.4, z: -3.6, h: 2.8, k: 'gland', lean: 0.2, a: 2.4 }, { x: 4.0, z: 7.7, h: 2.6, k: 'gland', lean: 0.25, a: 0.2 }, { x: -3.0, z: -0.9, h: 1.5, k: 'gland', lean: 0.1, a: 4.2 }, { x: 6.6, z: 4.0, h: 2, k: 'gland', lean: 0.2, a: 5 },
    { x: 5.0, z: -0.6, h: 3.8, k: 'spike', lean: 0.9, a: 5.6 }, { x: 5.8, z: -5.2, h: 4.4, k: 'spike', lean: 0.8, a: 3.6 }, { x: -7.2, z: 9.0, h: 4.4, k: 'spike', lean: 0.7, a: 1.4 },
  ];
  for (const h of HAIR) discs.push({ x: h.x, z: h.z, r: 0.75 });
  const MITE = { x: -2.5, z: -3.0, a: 2.2 }; discs.push({ x: MITE.x, z: MITE.z, r: 1.5 });

  /* ---- light map: contact shade, dew caustics ---- */
  const spots = [...HAIR.map((h) => new THREE.Vector4(h.x, h.z, 0.95, 0.5)), new THREE.Vector4(MITE.x, MITE.z, 1.4, 0.45)];
  const light = bakeTexture(renderer, {
    size: 512, repeat: false, uniforms: { dw: { value: DEWS.map((d) => new THREE.Vector3(d.x, d.z, d.r)) }, sp: { value: spots } },
    frag: `uniform vec3 dw[${DEWS.length}]; uniform vec4 sp[${spots.length}];
      vec4 bake(vec2 uv){ vec2 p=(uv-.5)*26.; float o=1.,c=0.; vec2 L=normalize(vec2(${SUN[0]},${SUN[2]}));
        for(int i=0;i<${DEWS.length};i++){ vec2 d=(p-dw[i].xy)/dw[i].z; float a=dot(d,-L), b=dot(d,vec2(-L.y,L.x)); float r=length(d);
          o*=1.-.55*(1.-smoothstep(.86,1.28,r)); float sh=length(vec2((a-.75)/1.35,b)); o*=1.-.35*(1.-smoothstep(.7,1.05,sh))*smoothstep(.9,1.05,r);
          float cr=length(vec2(a-1.02,b*.8)); float n=.6+.8*zhFbm(p*5.); c+=1.5*exp(-cr*cr*9.)*n; float arc=abs(length(vec2(a-.35,b))-1.25); c+=.75*exp(-arc*arc*260.)*smoothstep(.25,1.,a)*n; }
        for(int i=0;i<${spots.length};i++){ float r=length(p-sp[i].xy)/sp[i].z; o*=1.-sp[i].w*exp(-r*r*2.2); }
        return vec4(o,min(c*.4,1.),0.,1.); }`,
  });
  const wax = bakePBR(renderer, {
    size: q(256, 512, 1024), normalStrength: 2.2, frag: `void surface(vec2 uv,out vec3 a,out float h,out float r,out float o){
      vec2 w=vec2(zhFbmT(uv,6.),zhFbmT(uv+.37,6.))-.5; vec3 v=zhVoronoi((uv+w*.12)*26.,26.); vec3 v2=zhVoronoi((uv+w*.05)*64.,64.);
      float plate=smoothstep(.02,.35,v.y-v.x)*step(.62,v.z); float gran=1.-smoothstep(.1,.45,v2.x); float f=zhFbmT(uv,24.);
      h=.35*zhFbmT(uv,8.)+.22*plate*(.5+.5*f)+.3*gran*step(.55,v2.z)+.16*f; a=vec3(plate*.6+gran*.5*step(.55,v2.z)); r=.35+.4*f; o=1.-.35*(1.-plate)*gran; }`,
  });

  /* ---- shared ground colouring (also seen, refracted, through the dew) ---- */
  const U = { tD: { value: skin.data }, tN: { value: skin.normal }, tL: { value: light }, tW: { value: wax.normalMap }, tA: { value: wax.map } };
  const GROUND = /* glsl */ `uniform sampler2D tD,tN,tL,tW,tA; ${WIN_R}
    const vec2 AN=vec2(${ANCHOR.x},${ANCHOR.z});
    vec3 skinCol(vec2 p, vec4 d, vec3 n, out float glow){
      float fd=1.-.75*smoothstep(6.,20.,length(p)); float e=d.y, id=d.z, st=smoothstep(1.2,2.,d.w), vein=smoothstep(.05,.9,min(d.w,1.))*(1.-st);
      float k1=id, k2=fract(id*7.13), k3=fract(id*23.7); float big=zhFbm(p*.13+3.), mid=zhNoise(p*.45+8.);
      // the blade's own greens: lime to mid green, each cell a little different, a few deeper or blushing ones
      vec3 c=mix(vec3(.13,.345,.019),vec3(.285,.52,.034),smoothstep(.1,.95,k1*.55+(big-.45)*1.3+(mid-.5)*.4+.25)); c=mix(c,vec3(.38,.57,.055),step(.8,k2)*.5); c=mix(c,vec3(.05,.21,.02),step(.86,k3)*.6);
      float an=step(.955,fract(id*41.3))*(1.-vein); c=mix(c,vec3(.36,.16,.055),an*.6);
      c=mix(c,mix(vec3(.26,.42,.06),vec3(.36,.50,.10),k1),vein*.6);
      float body=smoothstep(.0,.55,e); float rimL=smoothstep(.02,.1,e)*(1.-smoothstep(.1,.3,e));
      // plastids shining through the wall, denser along the margins
      vec2 pp=p*5.2; vec3 v=zhVoronoi(pp,0.); float dots=(1.-smoothstep(.16,.42,v.x))*step(.35,v.z)*(1.-smoothstep(.15,.75,e)*.75)*smoothstep(.03,.14,e);
      c=mix(c,c*vec3(.45,.72,.4),dots*.7*(1.-vein)*fd);
      c*=mix(1.06,.74+.4*body,fd); c=mix(c,c*1.25+.05,rimL*.6);
      float seam=1.-smoothstep(.0,.05,e); c=mix(c,c*.5,seam*.55*fd);
      c=mix(c,${g3('#3a7a2c')}*.6,st);
      glow=(.35+.65*body)*(1.-st)*(1.-.4*an); return c; }`;
  const groundMat = tissue(new THREE.MeshPhysicalMaterial({ roughness: 0.4, clearcoat: 0.15, clearcoatRoughness: 0.34, envMapIntensity: 0.8 }), 'skin', {
    uniforms: U, pars: GROUND + 'vec3 gN;',
    body: `vec2 p=zhW.xz; vec2 uv=p/26.+.5; vec4 d=texture2D(tD,uv); vec4 n=texture2D(tN,uv); vec2 nn=n.xy*2.-1.; float glow; vec3 c=skinCol(p,d,n.xyz,glow);
      float far=smoothstep(.02,.1,zhPx); vec2 w1=texture2D(tW,p*.42).xy*2.-1., w2=texture2D(tW,p.yx*1.37+.3).xy*2.-1.; float wx=texture2D(tA,p*.42).r; wx*=wx;
      float bloom=smoothstep(.45,.75,zhFbm(p*.55+9.))*smoothstep(.12,.5,d.y);
      // cuticle ridges combing towards the stomata and along the margins
      float stry=sin(d.y*62.+zhNoise(p*3.)*5.)*(1.-smoothstep(.28,.5,d.y))*smoothstep(.04,.12,d.y)*(1.-smoothstep(.006,.016,zhPx));
      c=mix(c,vec3(.52,.68,.34),clamp(wx*.22*bloom,0.,.25));
      float rl=length(p); nn*=1.-.5*smoothstep(9.,21.,rl); vec2 a=(w1*.55+w2*.3)*mix(1.,.35,far); 
      nn+=a+vec2(dFdx(1.),0.); nn+=normalize(nn+1e-4)*stry*.12;
      vec4 L=(max(abs(p.x),abs(p.y))<12.9)?texture2D(tL,p/26.+.5):vec4(1.,0.,0.,1.);
      float ao=mix(1.,n.z,1.-.65*smoothstep(6.,20.,rl))*mix(.35,1.,L.r); c*=mix(.5,1.,ao);
      float pitd=smoothstep(-.35,-1.1,zhW.y)*smoothstep(1.2,2.,d.w); c*=1.-pitd*.93; ao*=1.-pitd*.9; diffuseColor.rgb=c*mix(.55,1.,L.r);
      zhE+=c*${g3('#c8f07a')}*glow*.24*ao*L.r+${g3('#e9ffb0')}*c*L.g*L.g*9.;
      zhR=mix(.42,.66,bloom*.8+wx*.2)-.1*stry; zhR+=far*.1; zhR=mix(zhR,.8,smoothstep(1.2,2.,d.w));
      gN=normalize(vec3(nn.x,max(.12,sqrt(max(0.,1.-dot(nn,nn)))),nn.y));`,
    normal: 'normalize((viewMatrix*vec4(gN,0.)).xyz)',
  });
  const grid = (half: number, seg: number, inner: number, core: number, hole = 0) => { // dense in the middle, stretched outside
    const g = new THREE.PlaneGeometry(2, 2, seg, seg); g.rotateX(-Math.PI / 2); const p = g.attributes.position as THREE.BufferAttribute;
    const f = (t: number) => { const a = Math.abs(t); return Math.sign(t) * (a < core ? (a / core) * inner : inner + (half - inner) * Math.pow((a - core) / (1 - core), 1.35)); };
    for (let i = 0; i < p.count; i++) { const x = f(p.getX(i)), z = f(p.getZ(i)); p.setXYZ(i, x, H(x, z), z); }
    const ix = g.index!.array, keep: number[] = []; if (hole) { for (let i = 0; i < ix.length; i += 3) if ([0, 1, 2].some((k) => Math.hypot(p.getX(ix[i + k]) - ANCHOR.x, p.getZ(ix[i + k]) - ANCHOR.z) > hole)) keep.push(ix[i], ix[i + 1], ix[i + 2]); g.setIndex(keep); }
    g.computeVertexNormals(); return g;
  };
  const proxyMat = new THREE.MeshBasicMaterial();
  const proxy = (o: THREE.Mesh) => { o.visible = false; scene.add(o); pick.push(o); return o; };
  const ground = new THREE.Mesh(grid(62, q(130, 210, 260), 11.5, 0.62, 2.1), groundMat); ground.receiveShadow = true; ground.castShadow = true; scene.add(ground);
  { // round the opened cell the skin is seen from very close, so it gets its own dense ring
    const seg = q(120, 200, 300), rows = q(24, 40, 56), g = new THREE.BufferGeometry(), P: number[] = [], I: number[] = [];
    for (let k = 0; k <= rows; k++) for (let j = 0; j < seg; j++) { const a = (j / seg) * Math.PI * 2, w = winR(a) / 20 - 0.012, r = lerp(w, 2.45, Math.pow(k / rows, 1.3)), x = ANCHOR.x + Math.cos(a) * r, z = ANCHOR.z + Math.sin(a) * r; P.push(x, H(x, z) + 0.002 * smoothstep(1.5, 2, r), z); if (k) { const b = (k - 1) * seg + j, c = (k - 1) * seg + ((j + 1) % seg); I.push(b, c, b + seg, c, c + seg, b + seg); } }
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setIndex(I); g.computeVertexNormals(); const ring = new THREE.Mesh(g, groundMat); ring.receiveShadow = ring.castShadow = true; scene.add(ring);
    const win = new THREE.Mesh(windowGeometry(q(120, 200, 300), q(14, 22, 32)), windowMaterial()); win.position.set(ANCHOR.x, WIN_Y, ANCHOR.z); win.scale.setScalar(1 / 20); win.castShadow = win.receiveShadow = true; scene.add(win);
    const wp = proxy(new THREE.Mesh(windowGeometry(72, 10), proxyMat)); wp.position.copy(win.position); wp.scale.copy(win.scale);
    const bed = new THREE.Mesh(new THREE.CircleGeometry(0.62, 40).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: new THREE.Color(0.1, 0.3, 0.03), roughness: 0.6 })); bed.position.set(ANCHOR.x, WIN_Y - 0.075, ANCHOR.z); scene.add(bed); pick.push(bed); // always under level 5
  }
  proxy(new THREE.Mesh(grid(11.8, 128, 11.7, 0.99, 1.0), proxyMat));

  /* ---- stomata ---- */
  const guard = (w: number, h: number) => {
    const bag = new Bag();
    for (const s of [1, -1]) {
      const pts = Array.from({ length: 9 }, (_, i) => { const a = lerp(-1.5, 1.5, i / 8); return V(Math.sin(a) * 1.18, 0.1 + 0.05 * Math.cos(a), s * (Math.cos(a) * 0.8 + 0.06)); });
      const g = limb(pts, (t) => { const b = Math.sin(Math.PI * clamp(t, 0, 1)); return 0.05 + 0.5 * Math.pow(b, 0.42); }, w, h, 0.92);
      bag.add(g, null, '#ffffff', (v, c) => { const inn = smoothstep(0.42, 0.2, Math.abs(v.z) - 0.55 * Math.cos(v.x)); c.setRGB(1, inn, 0); });
    }
    return bag.build();
  };
  const guardMat = tissue(new THREE.MeshStandardMaterial({ roughness: 0.32, vertexColors: true }), 'guard', {
    body: `float inn=vColor.g, lip=vColor.b; vec3 v=zhVoronoi(zhO.xz*4.6+zhS*9.,0.); float cp=(1.-smoothstep(.2,.5,v.x))*(1.-lip); vec3 c=mix(vec3(.17,.40,.03),vec3(.33,.52,.06),zhNoise(zhO*3.+zhS)); c=mix(c,vec3(.045,.20,.015),cp*.6);
      c=mix(c,vec3(.55,.60,.20),lip*.7); c*=mix(.8,1.,smoothstep(-.25,.2,zhO.y)); float s=sin(atan(zhO.z,zhO.x*.8)*46.+zhNoise(zhO*5.)*3.); diffuseColor.rgb=c; zhR=.3+.2*zhNoise(zhO*14.);`,
    bump: 'sin(atan(p.z,p.x*.8)*46.+zhNoise(p*5.)*3.)*.004+zhNoise(p*24.)*.006', bumpF: 26,
    rim: '#d6f59a', rimK: 0.2, sss: '#b4e060', sssK: 0.35,
  });
  const sm = (s: (typeof STOMATA)[number], ox = 0, oz = 0) => { const x = s.x + ox, z = s.z + oz; return trs(V(x, H(x + Math.cos(s.a) * 1.6 * s.s, z + Math.sin(s.a) * 1.6 * s.s) * 0.35 + 0.02 + roll(x, z) * 0.65, z), new THREE.Euler(0, -s.a, 0), V(s.s * 1.04, s.s, s.s * (0.86 + 0.24 * s.open))); };
  const inner = STOMATA.map((s) => sm(s)), outer: THREE.Matrix4[] = [];
  for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) if (i || j) for (const s of STOMATA) if (Math.hypot(s.x + i * TILE, s.z + j * TILE) < 27) outer.push(sm(s, i * TILE, j * TILE));
  scene.add(instances(guard(q(16, 26, 36), q(8, 12, 16)), guardMat, inner), instances(guard(8, 5), guardMat, outer, undefined, false));
  proxy(instances(guard(14, 8), proxyMat as never, inner));

  /* ---- dew ---- */
  const dewMat = tissue(new THREE.MeshPhysicalMaterial({ roughness: 0.03, color: 0x000000, ior: 1.45, envMapIntensity: 1.7 }), 'dew', {
    uniforms: U, pars: GROUND,
    body: `vec3 N=normalize(inverseTransformDirection(normalize(vNormal),viewMatrix)); vec3 I=normalize(zhW-cameraPosition); vec3 r=refract(I,N,1./1.34); float t=(zhW.y+.25)/max(-r.y,.22); vec2 g=zhW.xz+r.xz*min(t,5.);
      vec4 d=texture2D(tD,g/26.+.5), n=texture2D(tN,g/26.+.5); float gl; vec3 c=skinCol(g,d,n.xyz,gl); vec2 L=normalize(vec2(${SUN[0]},${SUN[2]})); vec3 gn=normalize(vec3(n.x*2.-1.,.75,n.y*2.-1.));
      float lam=saturate(dot(gn,normalize(vec3(${SUN.join(',')})))); float nv=saturate(dot(N,-I)); float foc=saturate(dot(N.xz,-L)); float low=smoothstep(.1,.75,length(N.xz));
      float ca=pow(zhNoise(g*2.3+zhNoise(g*4.)*1.5),3.)*2.; vec3 s=c*(.22+1.7*lam*n.z)*(.72+1.5*foc*foc*low+ca*.35); s*=mix(vec3(1.),vec3(.72,.98,.92),.6*(1.-nv)); s+=${g3('#d9ffc0')}*c*pow(foc*low,4.)*2.5; s*=mix(.62,1.12,smoothstep(-.6,.7,dot(N.xz,-L))); s*=mix(.3,1.,smoothstep(.0,.4,nv));
      float cr=smoothstep(.35,.95,foc)*smoothstep(.45,.8,length(N.xz))*(1.-smoothstep(.86,.99,length(N.xz))); s+=(c*1.6+.12)*cr*.9; s+=${g3('#cdeaf6')}*pow(1.-nv,3.5)*.55;
      vec3 R=reflect(I,N); s+=${g3('#dff2ff')}*exp(-pow(length((R.xz/max(R.y,.05)-vec2(.7,.5))*vec2(1.,1.9)),2.)*2.2)*step(.05,R.y)*.13;
      diffuseColor.rgb=vec3(.004); zhE=s;`,
  });
  const cap = (w: number, h: number) => { // bead resting on the wax: flattened, slightly undercut
    const g = new THREE.SphereGeometry(1, w, h, 0, Math.PI * 2, 0, Math.PI * 0.62); g.deleteAttribute('uv'); return g;
  };
  const dewAt = (x: number, z: number, r: number) => trs(V(x, H(x, z) * 0.4 - 0.08 * r + 0.2 * r, z), null, V(r, r * 0.86, r));
  const big = DEWS.map((d) => dewAt(d.x, d.z, d.r));
  const dome = instances(cap(q(26, 42, 56), q(14, 22, 30)), dewMat, big); dome.castShadow = false; dome.receiveShadow = false; scene.add(dome);
  proxy(instances(cap(26, 12), proxyMat as never, big));

  /* ---- hairs geometry ---- */
  const hairBag = new Bag(), hairProxy = new Bag(), amber: THREE.Matrix4[] = [], socket = new Bag();
  const mkHair = (h: (typeof HAIR)[number], ox: number, oz: number, lod: number) => {
    const x = h.x + ox, z = h.z + oz, y = H(x, z) - 0.1, dx = Math.cos(h.a), dz = Math.sin(h.a), L = h.h;
    const P = (t: number, side = 0) => V(x + dx * L * h.lean * t * t + -dz * side, y + L * t * (1 - 0.18 * h.lean * t), z + dz * L * h.lean * t * t + dx * side);
    const sg = lod ? 10 : q(18, 28, 40), rd = lod ? 5 : q(8, 12, 16);
    const put = (g: THREE.BufferGeometry, pts: THREE.Vector3[], rf: (t: number) => number, kind: number) => { hairBag.add(g, null, '#fff', (v, c) => c.setRGB(kind, clamp((v.y - y) / L, 0, 1), 0)); if (!lod) hairProxy.add(limb(pts, rf, 10, 6), null, 0); };
    if (h.k === 'gland') {
      const pts = [P(0), P(0.3), P(0.65), P(0.95)]; const rf = (t: number) => (0.2 - 0.09 * t) * (1 + 0.18 * Math.pow(Math.abs(Math.cos(t * Math.PI * 3)), 10)) + 0.24 * Math.exp(-t * 9);
      put(limb(pts, rf, sg, rd), pts, rf, 0); amber.push(trs(P(1.02), new THREE.Euler(h.lean * dz, h.a, -h.lean * dx), 0.36 + L * 0.075));
    } else if (h.k === 'spike') {
      const pts = [P(0), P(0.35), P(0.7), P(1)]; const rf = (t: number) => 0.27 * Math.pow(1 - t, 0.75) + 0.3 * Math.exp(-t * 11) + 0.004; put(limb(pts, rf, sg, rd), pts, rf, 0.5);
    } else {
      const pts = [P(0), P(0.25), P(0.5), P(0.62)]; const rf = (t: number) => 0.34 - 0.1 * t + 0.34 * Math.exp(-t * 7); put(limb(pts, rf, sg, rd), pts, rf, 0.5); const o = P(0.58);
      for (let k = 0; k < 3; k++) { const b = h.a + 0.5 + k * 2.1, l = L * (0.72 - k * 0.1); const q2 = [o.clone(), o.clone().add(V(Math.cos(b) * l * 0.35, l * 0.2, Math.sin(b) * l * 0.35)), o.clone().add(V(Math.cos(b) * l * 0.75, l * 0.36, Math.sin(b) * l * 0.75)), o.clone().add(V(Math.cos(b) * l, l * 0.62, Math.sin(b) * l))]; const r2 = (t: number) => 0.235 * Math.pow(1 - t, 0.7) + 0.003; put(limb(q2, r2, sg, rd), q2, r2, 0.5); }
    }
    if (!lod) for (let k = 0; k < 9; k++) { // rosette of swollen socket cells
      const b = (k / 9) * 6.283 + h.a, R = h.k === 'fork' ? 0.62 : 0.46; const px = x + Math.cos(b) * R, pz = z + Math.sin(b) * R;
      socket.add(blob(10, 6, (d) => V(d.x * 0.3, d.y * 0.26, d.z * 0.2)), trs(V(px, H(px, pz) + 0.03, pz), new THREE.Euler(0, -b, -0.5), R * 1.55), '#7fae4a', (v, c) => c.lerp(new THREE.Color('#c9d98a'), clamp(v.y * 3, 0, 1)));
    }
  };
  for (const h of HAIR) mkHair(h, 0, 0, 0);
  const hairMat = tissue(new THREE.MeshPhysicalMaterial({ roughness: 0.22, vertexColors: true, transparent: true, envMapIntensity: 1.3 }), 'hair', {
    body: `float up=vColor.g; vec3 c=mix(${g3('#cfe6ae')},${g3('#eef6ee')},up); c=mix(c,${g3('#a8c878')},smoothstep(.16,.0,up)); vec3 v=zhVoronoi(vec2(atan(zhO.x,zhO.z)*2.,zhO.y*5.),0.); float wart=1.-smoothstep(.05,.3,v.x);
      float core=zhNoise(zhO*vec3(5.,2.2,5.)); c=mix(c,${g3('#8fc05a')},smoothstep(.5,.75,core)*.4*(1.-up)); diffuseColor.rgb=c; float f=pow(1.-zhNV,1.5); diffuseColor.a=mix(.34,.97,max(f,smoothstep(.12,.0,up)))+.12*core; zhR=.2+.25*wart;`,
    bump: 'zhNoise(p*vec3(9.,5.,9.))*.04+zhNoise(p*vec3(26.,8.,26.))*.012', bumpF: 26, rim: '#f2ffe0', rimK: 0.85, rimP: 2.0, sss: '#e6ffb8', sssK: 0.4,
  });
  const hairs = new THREE.Mesh(hairBag.build(), hairMat); hairs.castShadow = true; scene.add(hairs); proxy(new THREE.Mesh(hairProxy.build(), proxyMat));
  const socketMat = tissue(new THREE.MeshStandardMaterial({ roughness: 0.4, vertexColors: true }), 'socket', { bump: 'zhNoise(p*18.)*.012', body: 'zhR=.3+.3*zhNoise(zhO*9.);', rim: '#e4ffb0', rimK: 0.25, sss: '#b0e070', sssK: 0.45 });
  const sockets = new THREE.Mesh(socket.build(), socketMat); sockets.castShadow = sockets.receiveShadow = true; scene.add(sockets);
  const headG = blob(q(16, 26, 36), q(10, 18, 24), (d) => { const a = Math.atan2(d.z, d.x); const l = 0.9 + 0.12 * Math.pow(Math.abs(Math.cos(a * 2)), 0.55); const k = 1 - Math.pow(1 - Math.min(1, Math.hypot(d.x, d.z)), 2); return d.clone().multiplyScalar(lerp(1, l, k)).multiply(V(1, 0.8, 1)); });
  const amberMat = tissue(new THREE.MeshPhysicalMaterial({ roughness: 0.12, envMapIntensity: 1.2 }), 'amber', {
    body: `vec3 v=zhVoronoi(zhO.xy*3.+zhO.z*2.,0.); float a=atan(zhO.z,zhO.x); float lobe=abs(cos(a*2.)); vec3 deep=${g3('#b8480c')}, lite=${g3('#ffc247')}; float th=pow(zhNV,.8); vec3 c=mix(lite,deep,th*.75*lobe+.1); c=mix(c,${g3('#7a2606')},(1.-smoothstep(.1,.35,v.x))*.45); diffuseColor.rgb=c*.75; zhE=mix(${g3('#ff9a1e')}*.55,${g3('#c43a04')}*.25,th)*(.6+.6*smoothstep(.6,-.7,zhO.y));`,
    rim: '#ffd98a', rimK: 0.6, rimP: 2.6,
  });
  const heads = instances(headG, amberMat, amber.slice(0, 4)); scene.add(heads, instances(blob(10, 7, (d) => d.clone().multiply(V(1, 0.8, 1))), amberMat, amber.slice(4), undefined, false)); proxy(instances(blob(12, 8, (d) => d.clone().multiply(V(1, 0.8, 1))), proxyMat as never, amber.slice(0, 4)));

  /* ---- pollen ---- */
  const CL: [number, number, number, number][] = [[4.9, 1.4, 2, 0], [-3.4, 8.9, 3, 1], [3.4, -6.7, 3, 0], [-5.6, -8.6, 3, 2], [7.9, 3.4, 3, 1], [-7.8, -5.2, 2, 0], [0.4, -2.9, 1, 2], [7.6, -4.4, 1, 2], [-7.4, 7.5, 2, 0], [-9.6, 3.2, 1, 1], [7.4, 8.0, 2, 2], [0.6, 3.2, 1, 0]];
  const grains: { x: number; y: number; z: number; r: number; k: number }[] = [];
  for (const [cx, cz, n, k] of CL) for (let i = 0; i < n; i++) {
    const r = [0.5, 0.52, 0.42][k] * (0.72 + rng() * 0.62);
    for (let t = 0; t < 40; t++) {
      const a = rng() * 6.283, d = Math.sqrt(rng()) * (0.7 + n * 0.17 + t * 0.03), x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d;
      if (!free(x, z, r * 0.9)) continue; let y = H(x, z) + r * 0.88; let bad = false;
      for (const g of grains) { const dd = Math.hypot(g.x - x, g.z - z), R = (g.r + r) * 0.97; if (dd < R) { if (dd > R * 0.45 && t > 14 && g.y < H(g.x, g.z) + g.r) y = Math.max(y, g.y + Math.sqrt(R * R - dd * dd)); else bad = true; } }
      if (!bad) { grains.push({ x, y, z, r, k }); break; }
    }
  }
  const spiky = () => {
    const bag = new Bag(); const lump = (d: THREE.Vector3) => d.clone().multiplyScalar(0.8 + 0.02 * noise3(d.x * 6, d.y * 6, d.z * 6)); bag.add(blob(q(14, 20, 24), q(9, 13, 16), lump), null, '#fff', (_v, c) => c.setRGB(0, 0, 0));
    for (const d of fib(q(52, 72, 76))) bag.add(new THREE.LatheGeometry([new THREE.Vector2(0.105, 0), new THREE.Vector2(0.045, 0.09), new THREE.Vector2(0.004, 0.27)], q(4, 5, 6)), trs(d.clone().multiplyScalar(0.785), aim(d), 1), '#fff', (v, c) => c.setRGB(clamp(v.y / 0.27, 0, 1), 0, 0));
    return bag.build();
  };
  const net = () => { const pts = fib(64).map((p, i) => p.clone().add(V(noise3(i, 1) - 0.5, noise3(i, 2) - 0.5, noise3(i, 3) - 0.5).multiplyScalar(0.16)).normalize()); const b = new Bag();
    b.add(blob(q(26, 38, 46), q(16, 24, 28), (d) => { let a = 9, c = 9; for (const p of pts) { const k = p.distanceToSquared(d); if (k < a) { c = a; a = k; } else if (k < c) c = k; } const e = Math.sqrt(c) - Math.sqrt(a); const fur = smoothstep(0.16, 0.05, Math.abs(d.z)) * smoothstep(-0.1, 0.4, d.y); return d.clone().multiplyScalar((0.88 + 0.13 * smoothstep(0.13, 0.03, e)) * (1 - 0.2 * fur)).multiply(V(1.22, 0.92, 0.92)); }), null, '#fff', (v, c) => c.setRGB(smoothstep(0.86, 1.0, V(v.x / 1.22, v.y / 0.92, v.z / 0.92).length()), 0, 0)); return b.build(); };
  const tri = () => new Bag().add(blob(q(20, 30, 40), q(14, 20, 26), (d) => { const a = Math.atan2(d.z, d.x); const f = Math.pow(Math.abs(Math.cos(a * 1.5)), 26) * smoothstep(0.97, 0.55, Math.abs(d.y)); return V(d.x * (1 - 0.3 * f), d.y * 1.28, d.z * (1 - 0.3 * f)); }), null, '#fff', (v, c) => { const a = Math.atan2(v.z, v.x); c.setRGB(1 - Math.pow(Math.abs(Math.cos(a * 1.5)), 12), 0, 0); }).build();
  const pm = (key: string, lo: string, hi: string, alt: string, extra: string) => tissue(new THREE.MeshStandardMaterial({ roughness: 0.5, vertexColors: true }), key, {
    body: `float t=vColor.r; vec3 c=mix(${g3(lo)},${g3(hi)},t); c=mix(c,${g3(alt)},smoothstep(.45,1.,zhS)*.55); ${extra} diffuseColor.rgb=c;`, rim: hi, bump: key === 'pol2' ? 'vec3 v=zhVoronoi(vec2(atan(p.z,p.x)*7.,p.y*8.),0.); return smoothstep(.0,.3,v.y-v.x)*.018;' : 'zhNoise(p*16.)*.03+zhNoise(p*34.)*.014', bumpF: key === 'pol2' ? 12 : 30, rimK: 0.22, sss: '#ffc890', sssK: 0.35,
  });
  const pg = [spiky(), net(), tri()];
  const pmats = [
    pm('pol0', '#b8720c', '#ffd75a', '#f08a1c', 'c*=.72+.4*smoothstep(.74,.86,length(zhO));'),
    pm('pol1', '#8a4210', '#f2b050', '#d88a30', 'zhR=.42;'),
    pm('pol2', '#6a4a9a', '#d8c4ee', '#a6b8f0', 'vec3 v=zhVoronoi(vec2(atan(zhO.z,zhO.x)*7.,zhO.y*8.),0.); c*=.8+.25*smoothstep(.0,.25,v.y-v.x); zhR=.45;'),
  ];
  const gm = (g: (typeof grains)[number], i: number) => { const e = new THREE.Euler(noise3(i, 5.5) * 9, noise3(i, 7.5) * 9, noise3(i, 9.5) * 9); return trs(V(g.x, g.y, g.z), e, g.r); };
  const far = mulberry32(77); const extra: (typeof grains) = []; const nx = 14;
  for (let i = 0; i < nx; i++) { const a = far() * 6.283, d = 10 + Math.sqrt(far()) * 5, x = Math.cos(a) * d, z = Math.sin(a) * d, r = 0.26 + far() * 0.26, k = Math.floor(far() * 2); extra.push({ x, y: H(x, z) + r * 0.85, z, r, k }); }
  for (let k = 0; k < 3; k++) {
    scene.add(instances(pg[k], pmats[k], [...grains, ...extra].map((g, i) => ({ g, i })).filter((o) => o.g.k === k).map((o) => gm(o.g, o.i))));
  }
  proxy(instances(new THREE.IcosahedronGeometry(0.97, 2), proxyMat as never, grains.map((g, i) => gm(g, i))));

  /* ---- mite ---- */
  {
    const b = new Bag(), px = new Bag(); const body = blob(q(24, 36, 48), q(16, 24, 32), (d) => { const f = 1 - 0.16 * smoothstep(0.2, 1, d.z) + 0.06 * Math.sin(d.z * 5); const fold = 1 - 0.05 * Math.exp(-Math.pow((d.z - 0.28) * 14, 2)); return V(d.x * 0.82 * f * fold, d.y * 0.6 * fold + (d.y > 0 ? 0.06 * (1 - d.z * d.z) : 0), d.z * 1.12); });
    b.add(body, trs(V(0, 0.78, 0), null, 1), '#c2411c', (v, c) => { const s = Math.exp(-((Math.abs(v.x) - 0.42) ** 2 + (v.z + 0.05) ** 2 * 0.7) * 14) * (v.y > 0 ? 1 : 0); c.lerp(new THREE.Color('#e88a3c'), smoothstep(0.3, 1.1, v.z) * 0.7 + smoothstep(-0.2, -0.6, v.y) * 0.4); c.lerp(new THREE.Color('#2a0c08'), s * 0.9); });
    px.add(blob(16, 10, (d) => V(d.x * 0.8, d.y * 0.62, d.z * 1.1)), trs(V(0, 0.78, 0), null, 1), 0);
    for (const s of [1, -1]) {
      b.add(blob(14, 10, (d) => d), trs(V(s * 0.36, 1.1, 0.68), null, 0.075), '#ff2a10');
      b.add(limb([V(s * 0.12, 0.72, 0.95), V(s * 0.2, 0.66, 1.25), V(s * 0.1, 0.5, 1.42)], (t) => 0.13 * (1 - t) + 0.015, 14, 9), null, '#e39a55');
      b.add(limb([V(s * 0.28, 0.7, 0.85), V(s * 0.42, 0.78, 1.15), V(s * 0.38, 0.6, 1.42), V(s * 0.3, 0.42, 1.5)], (t) => 0.1 * (1 - t * 0.7) * (1 + 0.25 * Math.abs(Math.sin(t * 9))), 18, 8), null, '#d9793a');
      for (let l = 0; l < 4; l++) {
        const a = [0.62, 0.2, -0.32, -0.75][l] + 0.05, R = [1.9, 1.65, 1.6, 1.95][l], z0 = [0.62, 0.32, -0.28, -0.58][l]; const D = V(s * Math.cos(a), 0, Math.sin(a) * 1.15).normalize(), o = V(s * 0.6, 0.62, z0);
        const at = (r: number, y: number) => o.clone().addScaledVector(D, r).setY(y); const pts = [o, at(R * 0.22, 0.86), at(R * 0.45, 1.06), at(R * 0.7, 0.6), at(R * 0.9, 0.16), at(R, 0.06)];
        const rf = (t: number) => (0.145 - 0.105 * t) * (1 - 0.34 * Math.pow(Math.abs(Math.cos(t * Math.PI * 5.5)), 8)); b.add(limb(pts, rf, q(16, 26, 34), q(6, 8, 9)), null, '#e8a25c', (v, c) => c.lerp(new THREE.Color('#c65a26'), smoothstep(0.5, 1.1, v.y) * 0.6)); px.add(limb(pts, rf, 8, 5), null, 0);
        for (let k = 0; k < 7; k++) { const t = 0.2 + k * 0.11, p = at(R * t, lerp(1.0, 0.25, t)), n = V(D.x * 0.5 + (k % 2 ? 0.7 : -0.7) * D.z, 0.55, D.z * 0.5 - (k % 2 ? 0.7 : -0.7) * D.x).normalize(); b.add(limb([p, p.clone().addScaledVector(n, 0.16), p.clone().addScaledVector(n, 0.34).setY(p.y + 0.12)], (u) => 0.011 * (1 - u) + 0.001, 4, 4), null, '#fff0d0'); }
      }
      for (let k = 0; k < 6; k++) { const z = 0.75 - k * 0.32, p = V(s * (0.22 + 0.18 * (k % 2)), 1.33 - 0.25 * z * z, z); b.add(limb([p, p.clone().add(V(s * 0.12, 0.34, -0.12)), p.clone().add(V(s * 0.3, 0.55, -0.42))], (u) => 0.018 * (1 - u) + 0.002, 8, 5), null, '#fff0d0'); }
    }
    const mm = trs(V(MITE.x, H(MITE.x, MITE.z) - 0.06, MITE.z), new THREE.Euler(0, MITE.a, 0), 1.02);
    const mat = tissue(new THREE.MeshPhysicalMaterial({ roughness: 0.34, vertexColors: true }), 'mite', { body: 'float bd=step(length(zhO.xz*vec2(1.2,.85)),1.); zhR=.3+.25*zhNoise(zhO*12.); diffuseColor.rgb*=.85+.3*zhNoise(zhO*7.);', bump: 'sin((p.z+.35*zhNoise(p*4.)+abs(p.x)*.25)*62.)*.006*step(length(p.xz*vec2(1.2,.85)),1.)+zhNoise(p*24.)*.012', bumpF: 26, rim: '#ffb070', rimK: 0.45, sss: '#ff8a50', sssK: 0.6 });
    const m = new THREE.Mesh(b.build(), mat); m.applyMatrix4(mm); m.castShadow = m.receiveShadow = true; scene.add(m); const p = new THREE.Mesh(px.build(), proxyMat); p.applyMatrix4(mm); proxy(p);
  }

  /* ---- fungal threads ---- */
  {
    const b = new Bag(); const starts: [number, number, number][] = [[-9.5, 7, -0.6], [2.6, 9, -1.4], [6.8, -8.6, 2.4]]; const queue = starts.map((s) => ({ x: s[0], z: s[1], a: s[2], n: 26, r: 0.05, d: 0 }));
    while (queue.length) {
      const s = queue.shift()!; const pts: THREE.Vector3[] = []; let { x, z, a } = s; const f = mulberry32(Math.round(x * 991 + z * 313));
      for (let i = 0; i < s.n; i++) {
        a += (f() - 0.5) * 0.75; const X = x + Math.cos(a) * 0.36, Z = z + Math.sin(a) * 0.36;
        if (Math.hypot(X - ANCHOR.x, Z - ANCHOR.z) < 2.7 || DEWS.some((d) => Math.hypot(X - d.x, Z - d.z) < d.r * 1.05)) { a += 1.1; continue; }
        x = X; z = Z; pts.push(V(x, Math.max(H(x, z), H(x + 0.15, z), H(x, z + 0.15)) + s.r * (0.5 + f() * 2), z)); if (s.d < 2 && f() < 0.13) queue.push({ x, z, a: a + (f() < 0.5 ? 1 : -1) * 0.8, n: 10 + Math.floor(f() * 8), r: s.r * 0.75, d: s.d + 1 });
      }
      if (pts.length < 4) continue; b.add(limb(pts, (t) => s.r * (1 - 0.4 * t) * Math.sqrt(Math.min(1, (1 - t) * 14 + 0.0001)) * (1 + 0.12 * Math.sin(t * s.n * 2.4)), pts.length * q(2, 3, 4), q(4, 5, 6)), null, '#efe6da');
      const e = pts[pts.length - 1]; if (s.d) for (let k = 0; k < 5; k++) b.add(blob(q(6, 7, 9), q(4, 5, 7), (d) => d), trs(e.clone().add(V((f() - 0.5) * 0.1, 0.03 + k * 0.095, (f() - 0.5) * 0.1)), null, 0.058 - k * 0.005), '#e6c8b4');
    }
    const m = new THREE.Mesh(b.build(), tissue(new THREE.MeshStandardMaterial({ roughness: 0.55, vertexColors: true }), 'hypha', { bump: 'zhNoise(p*30.)*.01', bumpF: 30, body: 'diffuseColor.rgb*=.85+.25*zhNoise(zhO*6.);', rim: '#fff4ea', rimK: 0.35, sss: '#ffe8d8', sssK: 0.3 })); m.castShadow = m.receiveShadow = true; scene.add(m);
  }

  /* ---- fine litter: wax crystals, beads of water, dust ---- */
  const fr = mulberry32(0xf111);
  {
    const ms: THREE.Matrix4[] = []; const n = q(800, 2400, 3800); const sc = V(1, 1, 1);
    for (let i = 0; i < n; i++) { // rodlets grow in tufts
      const tuft = Math.floor(i / 20), a = noise3(tuft, 0.5, 4) * 40, d = Math.sqrt(((tuft * 0.61803) % 1)) * 13, x = Math.cos(a) * d + (fr() - 0.5) * 0.55, z = Math.sin(a) * d + (fr() - 0.5) * 0.55; const l = 0.09 + fr() * 0.16;
      if (Math.hypot(x - ANCHOR.x, z - ANCHOR.z) < 0.9) continue;
      const nrm = skin.normalAt(x, z).add(V(fr() - 0.5, fr() * 0.4, fr() - 0.5).multiplyScalar(1.9)).normalize(); ms.push(new THREE.Matrix4().compose(V(x, H(x, z) - 0.01, z), aim(nrm), sc.set(0.011 + fr() * 0.012, l * 0.8, 0.006 + fr() * 0.007).clone()));
    }
    const g = new THREE.CylinderGeometry(0.35, 1, 1, 3, 1, true); g.translate(0, 0.5, 0); g.deleteAttribute('uv');
    scene.add(instances(g, tissue(new THREE.MeshStandardMaterial({ color: '#efe9d4', roughness: 0.6 }), 'rod', { rim: '#ffffff', rimK: 0.25 }), ms));
    const beads: THREE.Matrix4[] = []; for (let i = 0; i < q(45, 90, 110); i++) { const a = fr() * 6.283, d = Math.sqrt(fr()) * 17, x = Math.cos(a) * d, z = Math.sin(a) * d, r = 0.05 + Math.pow(fr(), 3) * 0.26; if (free(x, z, r + 0.05)) beads.push(trs(V(x, H(x, z) + r * 0.3, z), null, V(r, r * 0.9, r))); }
    const bm = instances(cap(q(9, 11, 12), q(5, 6, 7)), dewMat, beads); bm.castShadow = false; scene.add(bm);
    const dust: THREE.Matrix4[] = [], dc: THREE.Color[] = []; const pal = ['#8a6a48', '#c9b08a', '#5a4a3a', '#b0a89a', '#7a8a5a'].map((c) => new THREE.Color(c));
    for (let i = 0; i < q(100, 220, 320); i++) { const a = fr() * 6.283, d = Math.sqrt(fr()) * 16, x = Math.cos(a) * d, z = Math.sin(a) * d, r = 0.03 + Math.pow(fr(), 4) * 0.12, c = Math.floor(fr() * 5); if (Math.hypot(x - ANCHOR.x, z - ANCHOR.z) < 1) continue; dust.push(trs(V(x, H(x, z) + r * 0.4, z), new THREE.Euler(fr() * 6, fr() * 6, 0), V(r, r * (0.5 + fr() * 0.5), r * (0.7 + fr() * 0.6)))); dc.push(pal[c]); }
    scene.add(instances(blob(7, 5, (d) => d.clone().multiplyScalar(0.7 + 0.6 * noise3(d.x * 2.2 + 5, d.y * 2.2, d.z * 2.2))), tissue(new THREE.MeshStandardMaterial({ roughness: 0.85 }), 'dust', { bump: 'zhNoise(p*6.)*.1', bumpF: 6, body: 'diffuseColor.rgb*=.6+.7*zhNoise(zhO*4.+zhS*9.);' }), dust, dc));
  }
  /* drifting motes */
  const motes = new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(Array.from({ length: 90 }, () => [fr() * 28 - 14, 1.5 + fr() * 7, fr() * 28 - 14]).flat(), 3)),
    new THREE.PointsMaterial({ size: 0.055, color: new THREE.Color(1.3, 1.15, 0.75), transparent: true, opacity: 0.55, depthWrite: false }));
  scene.add(motes);

  const anchor = V(ANCHOR.x, WIN_Y, ANCHOR.z);
  return {
    scene, anchor, pickables: pick, sun, pitch: 50, heightAt: (x, z) => (H(x, z) + H(x + 0.5, z) + H(x - 0.5, z) + H(x, z + 0.5) + H(x, z - 0.5)) / 5 * 0.8,
    look: { exposure: 1, saturation: 1.02, contrast: 1.1 }, rim: { inner: 14, outer: 27 },
    update: (f) => { motes.position.set(Math.sin(f.time * 0.07) * 0.9, Math.sin(f.time * 0.11) * 0.4, Math.cos(f.time * 0.06) * 0.9); },
  };
};
export default build;
