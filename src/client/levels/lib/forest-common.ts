/** Shared by levels 0 and 1: light, haze, the glade layout (so the hand-off lines up), and material patches. */
import * as THREE from 'three';
import { bakePBR, extend, fbm3, lerp, makeEnv, mulberry32, pbrMaterial, type PbrMaps } from '../../engine/kit';
import type { FrameInfo } from '../../engine/types';
import { NOISE } from '../../engine/glsl';

/** Golden hour, shared by both levels so shadows agree across the hand-off. */
export const SUN: [number, number, number] = [-0.9, 0.84, -0.12];
export const SUN_COLOR = new THREE.Color(1.0, 0.8, 0.54);
export const HAZE_COOL = new THREE.Color(0.44, 0.52, 0.58);
export const HAZE_WARM = new THREE.Color(1.02, 0.74, 0.44);

export function forestEnv(renderer: THREE.WebGLRenderer, bottom: THREE.ColorRepresentation, intensity: number) {
  return makeEnv(renderer, {
    top: new THREE.Color(0.24, 0.42, 0.78), horizon: new THREE.Color(0.95, 0.82, 0.62), bottom, intensity,
    lights: [{ dir: SUN, color: new THREE.Color(1, 0.75, 0.45), size: 0.35, intensity: 5 }],
  });
}

/* ---------- atmosphere: haze and mist fixed in space, so nothing changes colour while the camera travels ---------- */
/** Metres are the shared working unit. Level 1 is in metres; level 0 shows the same metres 20x smaller around its anchor. */
export interface Frame { x: number; y: number; z: number; perUnit: number }
export const METRES: Frame = { x: 0, y: 0, z: 0, perUnit: 1 };
export interface Atmos { u: Record<string, THREE.IUniform>; update(f: FrameInfo): void; sky: THREE.Mesh }
/** The one horizontal direction the game looks from (rig.ts YAW). */
export const VIEW: [number, number] = [Math.sin(0.5), Math.cos(0.5)];
/** Where the camera stands when the whole canopy is framed, in metres: haze is computed as seen from there, always. */
const FROM = new THREE.Vector3(VIEW[0] * 0.588, 0.809, VIEW[1] * 0.588).multiplyScalar(520);
const HAZE_GLSL = `
uniform vec3 uHazeC,uHazeW,uSunD,uFrom; uniform float uT; uniform vec4 uMist,uG;
vec3 zhHaze(vec3 dir){ float s=max(dot(normalize(dir.xz+1e-5),normalize(uSunD.xz)),0.); float b=max(dot(dir,uSunD),0.);
  return mix(uHazeC,uHazeW,s*s*.62+pow(b,6.)*.38)*(1.+.35*pow(b,10.)); }`;
/** mist: top y, bottom y, strength, noise scale, all in the level's own units. */
export function makeAtmos(scene: THREE.Scene, frame: Frame, mist?: [number, number, number, number]): Atmos {
  const sun = new THREE.Vector3(...SUN).normalize();
  const u: Record<string, THREE.IUniform> = {
    uHazeC: { value: HAZE_COOL }, uHazeW: { value: HAZE_WARM }, uSunD: { value: sun }, uT: { value: 0 }, uFrom: { value: FROM },
    uG: { value: new THREE.Vector4(frame.x, frame.y, frame.z, frame.perUnit) }, uMist: { value: new THREE.Vector4(...(mist ?? [0, -1, 0, 1])) },
  };
  const sky = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 16), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, depthTest: false, uniforms: u, fog: false,
    vertexShader: 'varying vec3 d; void main(){ d=position; gl_Position=projectionMatrix*vec4(mat3(viewMatrix)*position,1.); }',
    fragmentShader: `varying vec3 d;${HAZE_GLSL} void main(){ vec3 v=normalize(d); gl_FragColor=vec4(mix(zhHaze(v),vec3(.3,.45,.7),smoothstep(.02,.5,v.y)*.7),1.); }`,
  }));
  sky.frustumCulled = false; sky.renderOrder = -100; scene.add(sky);
  return { u, sky, update(f) { u.uT.value = f.time; } };
}
const FD_FIX = THREE.ShaderChunk.normal_fragment_begin.replace('gl_FrontFacing ? 1.0 : - 1.0', '1.0');

/** Adds world position (vWP), position in metres (vG) and the haze to a lit material. */
export function atmos<T extends THREE.Material>(m: T, a: Atmos): T {
  extend(m, 'zhAtmosC', (s) => {
    Object.assign(s.uniforms, a.u);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWP,vG; uniform vec4 uG;')
      .replace('#include <project_vertex>', '#include <project_vertex>\n{ vec4 wq=vec4(transformed,1.);\n#ifdef USE_INSTANCING\nwq=instanceMatrix*wq;\n#endif\nvWP=(modelMatrix*wq).xyz; vG=(vWP-uG.xyz)*uG.w; }');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\n${NOISE}\nvarying vec3 vWP,vG;\n${HAZE_GLSL}`)
      .replace('#include <color_fragment>', '#include <color_fragment>\n diffuseColor.rgb=min(diffuseColor.rgb*1.42,vec3(.92));') // albedos were tuned under a brighter sun
      .replace('#include <fog_fragment>', `{ float back=max(0.,dot(vG.xz,vec2(${(-VIEW[0]).toFixed(5)},${(-VIEW[1]).toFixed(5)}))/20.-2.2); float f=1.-exp(-pow(back*.036,1.3));
        if(uMist.z>0.){ float n=zhNoise(vWP.xz*uMist.w+vec2(uT*.02,0.))*.6+zhNoise(vWP.xz*uMist.w*2.7+4.)*.4; float my=1.-smoothstep(uMist.y,uMist.x,vWP.y+(n-.5)*.9);
          f=1.-(1.-f)*(1.-my*uMist.z*smoothstep(.25,.75,n)); }
        gl_FragColor.rgb=mix(gl_FragColor.rgb,zhHaze(normalize(vG-uFrom))*.92,f); }`);
  });
  return m;
}

export type Sway = 'none' | 'crown' | 'grass' | 'frond';
/** Backlit leaf shading: smooth crown normals on two-sided cards plus transmitted sunlight. */
export function leafy<T extends THREE.MeshStandardMaterial>(m: T, a: Atmos, o: { trans: number; sway: Sway; atlas?: number; tint?: [number, number, number] }): T {
  const sway = { none: '', crown: 'float sw=sin(uT*1.3+transformed.x*9.+wo.x*3.)+.6*sin(uT*2.1+transformed.z*13.+wo.z*2.); transformed+=vec3(sw,.3*sw,-sw)*.0022;',
    grass: 'float h2=transformed.y*transformed.y; float g=sin(uT*1.1+wo.x*.55+wo.z*.35)+.5*sin(uT*2.3+wo.x*1.7+transformed.x*8.); transformed.xz+=vec2(.10,.05)*g*h2;',
    frond: 'float h2=dot(transformed.xz,transformed.xz); transformed.y+=.02*sin(uT*1.2+wo.x*2.+atan(transformed.x,transformed.z)*3.)*h2;' }[o.sway];
  extend(m, `zhLeaf6|${o.sway}|${o.trans}|${o.atlas ?? 0}|${o.tint ?? ''}`, (s) => {
    if (sway) s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float uT;').replace('#include <begin_vertex>', `#include <begin_vertex>\n{ vec3 wo=vec3(0.);\n#ifdef USE_INSTANCING\nwo=instanceMatrix[3].xyz;\n#endif\n${sway} }`);
    s.fragmentShader = s.fragmentShader.replace('#include <map_fragment>', `
      #ifdef USE_MAP
        vec4 zhT=texture2D(map,vMapUv); vec2 dx=dFdx(vMapUv),dy=dFdy(vMapUv); float lod=max(0.,.5*log2(max(dot(dx,dx),dot(dy,dy)))+log2(${(o.atlas ?? 1024).toFixed(1)}));
        diffuseColor.rgb*=zhT.rgb*zhT.rgb; diffuseColor.a*=min(1.,zhT.a*(1.+lod*.11));
      #endif`)
      .replace('#include <normal_fragment_begin>', FD_FIX)
      .replace('#include <lights_physical_pars_fragment>', `#include <lights_physical_pars_fragment>
        void RE_Direct_Leaf(const in IncidentLight dl,const in vec3 gp,const in vec3 gn,const in vec3 gv,const in vec3 gc,const in PhysicalMaterial material,inout ReflectedLight rl){
          RE_Direct_Physical(dl,gp,gn,gv,gc,material,rl);
          float wrap=saturate(.45-dot(gn,dl.direction)*.55); float back=pow(saturate(dot(gv,-dl.direction)*.75+.25),3.);
          vec3 c=material.diffuseColor*vec3(${(o.tint ?? [1.25, 1.15, 0.45]).map((v) => v.toFixed(2)).join(',')});
          rl.directSpecular*=.45; rl.directDiffuse+=dl.color*c*(wrap*.35+back*.9)*${(o.trans * 0.3183).toFixed(4)}; }
        #undef RE_Direct
        #define RE_Direct RE_Direct_Leaf`)
      .replace('#include <aomap_fragment>', 'reflectedLight.indirectSpecular*=.22;');
  });
  return atmos(m, a);
}

/* ---------- stone / bark ---------- */
const ROCK = `void surface(vec2 uv,out vec3 a,out float h,out float r,out float o){
  vec2 w=uv+.03*vec2(zhFbmT(uv+.3,8.),zhFbmT(uv+.7,8.)); float big=zhFbmT(w,3.); float fine=zhFbmT(uv,24.);
  float rd=abs(zhFbmT(uv+.13+.04*zhFbmT(uv+.5,12.),4.)-.49); float crack=smoothstep(-.004,.02,rd); float cm=smoothstep(.55,.75,zhNoiseT(uv*5.+2.,5.)); crack=mix(1.,crack,cm);
  float pv=zhVoronoi(uv*38.+1.5*zhFbmT(uv,19.),38.).x; float pit=mix(1.,smoothstep(.05,.4,pv),smoothstep(.45,.7,zhNoiseT(uv*9.,9.))*.7); float strata=zhNoiseT(vec2(uv.x*3.,uv.y*30.),30.);
  h=.42*big+.2*fine+.12*strata+.16*crack+.08*pit;
  vec3 base=mix(vec3(.23,.215,.2),vec3(.42,.385,.33),smoothstep(.25,.7,big)); base=mix(base,vec3(.40,.29,.19),smoothstep(.52,.75,zhFbmT(uv+.21,5.))*.55);
  base*=.72+.56*fine; base*=mix(.6,1.,crack)*mix(.8,1.,pit);
  vec3 lv=zhVoronoi(uv*13.+1.1*zhFbmT(uv,20.)+.35*zhFbmT(uv+.4,70.),13.); float lic=smoothstep(.40,.27,lv.x+(fine-.5)*.35)*step(.80,lv.z)*(.35+.65*smoothstep(.3,.6,zhFbmT(uv+.2,60.)));
  base=mix(base,mix(vec3(.62,.63,.5),vec3(.62,.36,.08),step(.93,lv.z)),lic*.8); h+=lic*.03;
  a=base; r=.72+.25*fine; o=mix(.45,1.,crack)*(.65+.5*big); }`;
const BARK = `void surface(vec2 uv,out vec3 a,out float h,out float r,out float o){
  vec2 w=uv; w.x+=.022*sin(uv.y*6.2831*3.+zhFbmT(uv,5.)*7.)+.02*zhFbmT(uv,8.); 
  vec2 p=mod(w,1.)*vec2(14.,4.); vec2 n=floor(p),f=fract(p); float d1=8.,d2=8.,id=0.;
  for(int j=-1;j<=1;j++)for(int i=-1;i<=1;i++){ vec2 g=vec2(i,j); vec2 c=mod(n+g,vec2(14.,4.)); vec2 q=g+zhHash2(c)-f; q.y*=.8; float d=length(q); if(d<d1){d2=d1;d1=d;id=zhHash(c+17.);} else if(d<d2)d2=d; }
  float plate=smoothstep(.02,.34,d2-d1); float fib=zhNoiseT(vec2(uv.x*64.,uv.y*8.),64.)*.6+.4*zhNoiseT(vec2(uv.x*128.,uv.y*16.),128.); float fine=zhFbmT(uv,16.);
  h=plate*.62+fib*.18+fine*.2; a=mix(vec3(.055,.034,.022),mix(vec3(.27,.17,.105),vec3(.33,.27,.21),id),plate*(.55+.45*fib)); a*=.65+.7*fine;
  a=mix(a,vec3(.33,.36,.27),smoothstep(.55,.72,zhFbmT(uv+.4,6.))*plate*.45); r=.82+.15*fine; o=mix(.35,1.,plate); }`;
export const GROUND = `void surface(vec2 uv,out vec3 a,out float h,out float r,out float o){
  float f=zhFbmT(uv,10.),g=zhFbmT(uv+.37,40.); h=f*.35; vec3 c=vec3(.34)*(.55+.9*g); o=.7+.4*f;
  for(int k=0;k<5;k++){ float N=9.+float(k)*4.; vec2 p=uv*N+float(k)*3.7; vec2 n=floor(p),q=fract(p);
    for(int j=-1;j<=1;j++)for(int i=-1;i<=1;i++){ vec2 gg=vec2(i,j); vec2 id=mod(n+gg+float(k)*3.,N)+float(k)*31.; vec2 rr=zhHash2(id+5.); vec2 d=gg+rr-q; float an=zhHash(id)*6.283; d=mat2(cos(an),sin(an),-sin(an),cos(an))*d;
      float el=mix(.3,.62,zhHash(id+9.)); d.y+=.3*d.x*d.x*(zhHash(id+4.)-.5); float e=abs(d.x)<.52?length(vec2(d.x/.52,d.y/(el*.5*(1.-.55*smoothstep(-.1,.52,d.x))*(1.-.3*smoothstep(-.2,-.5,d.x))))):9.; float m=smoothstep(1.,.86,e); if(m>0.){ float t=zhHash(id+2.); vec3 lc=mix(vec3(.20,.15,.10),vec3(.60,.47,.33),t*t); lc*=1.+.35*smoothstep(.022,.0,abs(d.y))-.2*smoothstep(.75,1.,abs(fract(d.x*9.+abs(d.y)*7.)-.5)*2.)-.3*zhNoise(d*30.+id); c=mix(c,lc*(.8+.4*g),m); h=mix(h,.35+.12*float(k)+.1*(1.-e*e)+.1*d.x,m); o=mix(o,1.,m); }
      else { float sh=smoothstep(1.35,1.,e); o*=1.-.22*sh; c*=1.-.16*sh; } } }
  a=c; r=.86+.12*g; }`;

/** Turf seen from above: thousands of overlapping blade strokes. */
const TURF = `void surface(vec2 uv,out vec3 a,out float h,out float r,out float o){ float f=zhFbmT(uv,8.),g=zhFbmT(uv+.37,64.); h=.1*f; vec3 c=vec3(.22,.2,.15)*(.5+.7*g); o=.5;
  for(int k=0;k<8;k++){ float N=14.+float(k)*3.; vec2 p=uv*N+float(k)*3.7; vec2 n=floor(p),q=fract(p);
    for(int j=-1;j<=1;j++)for(int i=-1;i<=1;i++){ vec2 gg=vec2(i,j); vec2 id=mod(n+gg+float(k)*3.,N)+float(k)*31.; vec2 rr=zhHash2(id+5.); vec2 d=gg+rr-q; float an=zhHash(id)*6.283; d=mat2(cos(an),sin(an),-sin(an),cos(an))*d; d.y+=.35*d.x*d.x*(zhHash(id+4.)-.5)*3.;
      float w=.055*(1.-smoothstep(-.8,.95,d.x))+.008; float m=smoothstep(w,w*.6,abs(d.y))*step(abs(d.x),.9); if(m>0.){ float t=zhHash(id+2.); float up=float(k)/8.; vec3 lc=mix(vec3(.3,.33,.2),vec3(.6,.58,.4),t)*(.45+.6*up)*(.8+.35*step(0.,d.y)); c=mix(c,lc,m); h=mix(h,.2+.09*float(k),m); o=mix(o,.55+.45*up,m); } } }
  a=c; r=.85; }`;
export const turfMaps = (r: THREE.WebGLRenderer, size: number) => memo(r, 'turf', () => drop(bakePBR(r, { size, frag: TURF, normalStrength: 1.6 })));

const PEBBLE = `void surface(vec2 uv,out vec3 a,out float h,out float r,out float o){ float g=zhFbmT(uv,40.); vec3 c=vec3(.13,.115,.09)*(.6+.8*g); h=.12*g; o=.4;
  for(int k=0;k<3;k++){ float N=k==0?34.:k==1?20.:11.; vec2 p=uv*N+float(k)*2.3; vec2 n=floor(p),q=fract(p);
    for(int j=-1;j<=1;j++)for(int i=-1;i<=1;i++){ vec2 gg=vec2(i,j); vec2 id=mod(n+gg+float(k)*2.,N)+float(k)*31.; if(k>0&&zhHash(id+7.)<.35) continue; vec2 d=gg+.2+.6*zhHash2(id+5.)-q; float an=zhHash(id)*6.283; d=mat2(cos(an),sin(an),-sin(an),cos(an))*d; d.y*=1.2+.7*zhHash(id+8.); float R=.34+.16*zhHash(id+3.)+.04*sin(atan(d.y,d.x)*3.+an); float e=length(d)/R;
      if(e<1.){ float t=zhHash(id+2.); vec3 lc=t<.3?vec3(.34,.33,.33):t<.55?vec3(.47,.43,.36):t<.75?vec3(.42,.30,.22):t<.9?vec3(.24,.25,.26):vec3(.62,.6,.55); c=lc*(.65+.6*zhFbmT(uv+t,30.)); h=.2+.12*float(k)+.42*sqrt(1.-e*e)*(k==2?1.:.6); o=mix(.35,1.,smoothstep(1.,.6,e)); } else { o*=mix(.55,1.,smoothstep(1.,1.35,e)); } } }
  a=c; r=.6+.3*g; }`;
export const pebbleMaps = (r: THREE.WebGLRenderer, size: number) => memo(r, 'pebble', () => drop(bakePBR(r, { size, frag: PEBBLE, normalStrength: 2.2 })));

/** Aerial-scale ground: scrub tufts, low plants and grit; leaves would be metres long up here. */
const GROUND0 = `void surface(vec2 uv,out vec3 a,out float h,out float r,out float o){ float f=zhFbmT(uv,8.),g=zhFbmT(uv+.3,48.); vec3 v=zhVoronoi(uv*52.+1.4*zhFbmT(uv,40.),52.); vec3 v2=zhVoronoi(uv*22.+1.1*zhFbmT(uv+.2,30.),22.);
  float tuft=smoothstep(.62,.05,v.x); float bush=smoothstep(.42,.08,v2.x)*step(.6,v2.z); h=.25*f+.3*g+.25*tuft+.4*bush; vec3 c=mix(vec3(.36,.33,.27),vec3(.5,.5,.42),tuft*(.4+.6*v.z)); c*=.55+.9*g; c=mix(c,vec3(.42,.46,.3)*(.5+.8*bush*g),bush*.75); a=c*(.8+.4*f); r=.9; o=.6+.4*max(tuft,bush); }`;
export const groundMaps0 = (r: THREE.WebGLRenderer, size: number) => memo(r, 'ground0', () => drop(bakePBR(r, { size, frag: GROUND0, normalStrength: 2.2 })));
export interface ForestMaps { rock: PbrMaps; bark: PbrMaps; ground: PbrMaps }
const cache = new WeakMap<THREE.WebGLRenderer, Map<string, unknown>>();
export function memo<T>(r: THREE.WebGLRenderer, k: string, fn: () => T): T {
  let m = cache.get(r); if (!m) cache.set(r, (m = new Map())); if (!m.has(k)) m.set(k, fn()); return m.get(k) as T;
}
const drop = (p: PbrMaps) => { (p.heightMap as unknown as { renderTarget?: THREE.WebGLRenderTarget }).renderTarget?.dispose(); return p; };
export const rockMaps = (r: THREE.WebGLRenderer, size: number) => memo(r, 'rock', () => drop(bakePBR(r, { size, frag: ROCK, normalStrength: 2.4 })));
export const barkMaps = (r: THREE.WebGLRenderer, size: number) => memo(r, 'bark', () => drop(bakePBR(r, { size, frag: BARK, normalStrength: 2.2 })));
/** Skin of the bark at arm's length, 20 cm per tile: fibres, lifted scales and cracks. Same recipe as level 2's bark. */
const BARK_FINE = `vec3 vb(vec2 p,float per){ vec2 n=floor(p),f=fract(p),mg=vec2(0.),mr=vec2(0.); float md=8.,id=0.;
    for(int j=-1;j<=1;j++)for(int i=-1;i<=1;i++){ vec2 g=vec2(i,j),c=mod(n+g,per); vec2 r=g+.12+.76*zhHash2(c)-f; float d=dot(r,r); if(d<md){md=d;mr=r;mg=g;id=zhHash(c+3.7);} }
    float b=8.; for(int j=-2;j<=2;j++)for(int i=-2;i<=2;i++){ vec2 g=mg+vec2(i,j),c=mod(n+g,per); vec2 r=g+.12+.76*zhHash2(c)-f; if(dot(mr-r,mr-r)>1e-5) b=min(b,dot(.5*(mr+r),normalize(r-mr))); } return vec3(b,id,sqrt(md)); }
  void surface(vec2 uv,out vec3 a,out float h,out float r,out float o){ vec2 w=.05*vec2(zhNoiseT(uv*6.,6.),zhNoiseT(uv*6.+2.,6.)),q=uv+w; float fib=zhNoiseT(q*vec2(8.,64.),64.)*.6+zhNoiseT(q*vec2(16.,128.),128.)*.4;
    vec3 A=vb(q*4.,4.),b=vb(q*24.,24.),c=vb(q*9.+w*8.,9.); float sc=smoothstep(0.,.14,A.x),sd=smoothstep(0.,.12,b.x),se=smoothstep(0.,.1,c.x); h=.42*sc+.30*se*(.5+c.y)+.16*sd*(.6+.5*b.y)+.16*fib+.16*zhFbmT(uv+.2,5.);
    float cv=min(sc,min(.35+.65*sd,.2+.8*se)),n=zhFbmT(uv,6.),n2=zhFbmT(uv+.5,22.); a=mix(vec3(.125,.052,.026),vec3(.235,.115,.062),fib*.6+n*.5-.1); a=mix(a,vec3(.29,.235,.185),smoothstep(.45,.85,c.y*.6+n*.55)*.75); a*=(.32+.68*cv)*(.6+.75*n2); r=.8; o=1.; }`;
export const barkFineMaps = (r: THREE.WebGLRenderer, size: number) => memo(r, 'barkFine', () => drop(bakePBR(r, { size, frag: BARK_FINE, normalStrength: 1.6 })));
export const groundMaps = (r: THREE.WebGLRenderer, size: number) => memo(r, 'ground', () => drop(bakePBR(r, { size, frag: GROUND, normalStrength: 2.2 })));

export interface HardOpts { scale: number; tri: boolean; moss: number; mossColor?: [number, number, number]; mossLo?: number; wetY?: number; wetW?: number; mossF?: number; key: string; tint?: [number, number, number];
  /** Close-up layer for uv-mapped bark: PBR maps and how many times they repeat per uv tile. */ fine?: { maps: PbrMaps; rep: [number, number] } }
/** All lengths and frequencies are per metre. Rock or bark: world-space triplanar (or uv) maps, moss on upward faces, damp darkening near water. */
export function hardMaterial(maps: PbrMaps, a: Atmos, o: HardOpts, p: THREE.MeshStandardMaterialParameters = {}): THREE.MeshStandardMaterial {
  const m = pbrMaterial(maps, p); const v = (x: number) => x.toFixed(4); const mc = o.mossColor ?? [0.10, 0.17, 0.028], lo = o.mossLo ?? 0.35, t = o.tint ?? [1, 1, 1];
  const smp = o.tri
    ? (tex: string) => `(texture2D(${tex},P.zy)*W.x+texture2D(${tex},P.xz)*W.y+texture2D(${tex},P.xy)*W.z)`
    : (tex: string) => `texture2D(${tex},vMapUv)`;
  extend(m, `zhHard8|${JSON.stringify({ ...o, fine: o.fine?.rep })}`, (s) => {
    if (o.fine) { s.uniforms.tF = { value: o.fine.maps.map }; s.uniforms.tFN = { value: o.fine.maps.normalMap }; }
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWN;')
      .replace('#include <defaultnormal_vertex>', '#include <defaultnormal_vertex>\n vWN=inverseTransformDirection(transformedNormal,viewMatrix);');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vWN; ${o.fine ? 'uniform sampler2D tF,tFN;' : ''}`)
      .replace('#include <map_fragment>', '') // merged below, order matters: gamma2 patch already replaced it
      .replace('void main() {', `float zhMoss; vec4 zhORM;\nvoid main() {`)
      .replace(/#ifdef USE_MAP\s+vec4 zhT=texture2D\(map,vMapUv\); diffuseColor\*=vec4\(zhT\.rgb\*zhT\.rgb,zhT\.a\);\s+#endif/, `
        vec3 gN=normalize(vWN); vec3 P=vG*${v(o.scale)}; vec3 W=pow(abs(gN),vec3(5.)); W/=W.x+W.y+W.z;
        vec4 zhT=${smp('map')}; zhORM=${smp('roughnessMap')}; diffuseColor.rgb*=zhT.rgb*zhT.rgb*vec3(${t.map(v).join(',')});
        float mb=zhFbm(vG.xz*${v(o.scale * 3)}+vG.y*${v(o.scale * 2)}); float mf=zhNoise(vG*${v((o.mossF ?? 110) * 0.45)})*.55+.45*zhNoise(vG*${v(o.mossF ?? 110)});
        zhMoss=smoothstep(${v(lo)},${v(lo + 0.3)},gN.y*.75+(mb-.5)*1.5+(zhORM.r-.7)*-.25+(mf-.5)*.35)*${v(o.moss)};
        vec3 mcol=vec3(${mc.map(v).join(',')})*(.22+1.55*mf*mf+.35*mb)*mix(vec3(1.),vec3(1.55,1.2,.7),smoothstep(.45,.7,mb));
        ${o.fine ? `vec2 fu=vMapUv.yx*vec2(${v(o.fine.rep[1])},${v(-o.fine.rep[0])}); vec4 zf=texture2D(tF,fu); zf*=zf; float fl=dot(zf.rgb,vec3(.3333)); diffuseColor.rgb*=.5+5.*fl; mcol*=.5+3.6*fl;` : ''}
        diffuseColor.rgb=mix(diffuseColor.rgb,mcol,zhMoss);
        ${o.wetY !== undefined ? `float wet=1.-smoothstep(${v(o.wetY)},${v(o.wetY + (o.wetW ?? 0.12))},vG.y+(mb-.5)*.1); diffuseColor.rgb*=1.-.55*wet;` : 'float wet=0.;'}`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=mix(mix(zhORM.g,.95,zhMoss),.25,wet);')
      .replace('#include <normal_fragment_maps>', `{ ${o.tri
        ? `vec3 nx=texture2D(normalMap,P.zy).xyz*2.-1.,ny=texture2D(normalMap,P.xz).xyz*2.-1.,nz=texture2D(normalMap,P.xy).xyz*2.-1.;
           vec3 wn=vec3(0.,nx.y,nx.x)*W.x+vec3(ny.x,0.,ny.y)*W.y+vec3(nz.x,nz.y,0.)*W.z; vec3 bump=wn*normalScale.x;`
        : `vec3 mapN=texture2D(normalMap,vNormalMapUv).xyz*2.-1.; ${o.fine ? 'vec2 fn=texture2D(tFN,fu).xy*2.-1.; mapN.xy+=vec2(-fn.y,fn.x)*.8;' : ''} vec3 bump=inverseTransformDirection(tbn*vec3(mapN.xy*normalScale,0.),viewMatrix);`}
        vec3 mn=vec3(mf-.5,.0,zhNoise(vG*${v((o.mossF ?? 110) * 0.5)}+9.)-.5)*2.2; bump=mix(bump,mn,zhMoss);
        normal=normalize((viewMatrix*vec4(normalize(gN+bump),0.)).xyz); }`)
      .replace('#include <aomap_fragment>', 'float ambientOcclusion=mix(zhORM.r,.75+.25*mf,zhMoss); reflectedLight.indirectDiffuse*=ambientOcclusion; reflectedLight.indirectSpecular*=ambientOcclusion;');
  });
  return atmos(m, a);
}

/* ---------- geometry helpers ---------- */
/** Square grid of half-size `half` whose cells shrink towards the centre. */
export function warpedGround(half: number, seg: number, inner: number, fn: (x: number, z: number) => number, color: (x: number, z: number, y: number, slope: number, out: THREE.Color) => void, uvScale: number, alpha?: (x: number, z: number) => number): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(2, 2, seg, seg); g.rotateX(-Math.PI / 2); const p = g.attributes.position as THREE.BufferAttribute, uv = g.attributes.uv as THREE.BufferAttribute;
  const w = (u: number) => inner * u + (half - inner) * u * u * u * u * u;
  for (let i = 0; i < p.count; i++) { const x = w(p.getX(i)), z = w(p.getZ(i)); p.setXYZ(i, x, fn(x, z), z); uv.setXY(i, x * uvScale, z * uvScale); }
  g.computeVertexNormals(); const n = g.attributes.normal as THREE.BufferAttribute; const cs = alpha ? 4 : 3, col = new Float32Array(p.count * cs), c = new THREE.Color();
  for (let i = 0; i < p.count; i++) { color(p.getX(i), p.getZ(i), p.getY(i), n.getY(i), c); c.toArray(col, i * cs); if (alpha) col[i * 4 + 3] = alpha(p.getX(i), p.getZ(i)); }
  g.setAttribute('color', new THREE.BufferAttribute(col, cs)); return g;
}
/** Weathered boulder: an icosphere cut by random planes, then roughened. Radius ~1. */
export function rockGeometry(seed: number, detail: number, flat = 0.75, cuts = 9, soft = 0.12): THREE.BufferGeometry {
  const r = mulberry32(seed * 977 + 13); const planes: [THREE.Vector3, number][] = [];
  for (let i = 0; i < cuts; i++) planes.push([new THREE.Vector3(r() * 2 - 1, r() * 2 - 1, r() * 2 - 1).normalize(), (soft < 0.1 ? 0.5 : 0.62) + r() * 0.32]);
  const ico = new THREE.IcosahedronGeometry(1, detail); const src = ico.attributes.position; const map = new Map<string, number>(); const pos: number[] = [], idx: number[] = []; const v = new THREE.Vector3();
  for (let i = 0; i < src.count; i++) {
    v.fromBufferAttribute(src, i); const k = `${Math.round(v.x * 4000)},${Math.round(v.y * 4000)},${Math.round(v.z * 4000)}`; let id = map.get(k);
    if (id === undefined) {
      id = pos.length / 3; map.set(k, id); let d = 1.0 + (fbm3(v.x * 1.4 + seed, v.y * 1.4, v.z * 1.4, 3) - 0.45) * 0.5;
      for (const [n, h] of planes) { const c = n.dot(v); if (c > 0.05) d = Math.min(d, h / c + soft * Math.max(0, d - h / c)); }
      d += (fbm3(v.x * 4 + seed, v.y * 4, v.z * 4, 3) - 0.45) * (0.1 + soft * 0.8); pos.push(v.x * d, v.y * d * flat, v.z * d);
    }
    idx.push(id);
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((pos.length / 3) * 2), 2)); ico.dispose(); return g;
}
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _p = new THREE.Vector3(), _s = new THREE.Vector3();
export interface Inst { x: number; y: number; z: number; ry?: number; rx?: number; rz?: number; s: number; sy?: number; sz?: number; c?: THREE.Color }
export function instanced(g: THREE.BufferGeometry, m: THREE.Material | THREE.Material[], list: Inst[], cast = true, receive = true): THREE.InstancedMesh {
  const im = new THREE.InstancedMesh(g, m, Math.max(1, list.length)); im.count = list.length; im.castShadow = cast; im.receiveShadow = receive; im.frustumCulled = false;
  const white = new THREE.Color(1, 1, 1), any = list.some((i) => i.c);
  list.forEach((t, i) => {
    _m.compose(_p.set(t.x, t.y, t.z), _q.setFromEuler(_e.set(t.rx ?? 0, t.ry ?? 0, t.rz ?? 0, 'YXZ')), _s.set(t.s, t.sy ?? t.s, t.sz ?? t.s)); im.setMatrixAt(i, _m); if (any) im.setColorAt(i, t.c ?? white);
  });
  im.instanceMatrix.needsUpdate = true; im.computeBoundingSphere(); return im;
}
export const mixc = (a: readonly number[], b: readonly number[], t: number): [number, number, number] => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];

/* ---------- the glade's landmarks, in level-1 units (metres). Levels 0, 1 and 2 agree on these. ---------- */
export const GLADE = {
  logA: 0.42, // log direction (radians, around +Y)
  logX: 1.6, logZ: 0.4, logR: 0.62, logL: 7.4, logY: 0.42,
  boulders: [] as { x: number; z: number; s: number; v: number; ry: number; sy: number }[],
};
{ const r = mulberry32(4242);
  const B: [number, number, number][] = [[-4.6, -2.2, 1.5], [-3.1, -3.6, 0.85], [-5.6, -0.4, 0.7], [5.8, -4.4, 1.35], [6.9, -3.0, 0.8], [4.4, -6.2, 0.75], [-2.4, 4.9, 1.05], [-1.0, 5.6, 0.6], [6.3, 4.6, 1.15], [-7.6, 4.3, 1.2], [0.6, -7.6, 1.25], [1.9, -7.0, 0.65], [-8.3, -5.0, 1.0], [8.6, 1.4, 0.9], [3.6, 5.9, 0.55]];
  B.forEach(([x, z, s], i) => GLADE.boulders.push({ x, z, s, v: i % 3, ry: r() * 6.28, sy: 0.8 + r() * 0.35 })); }

/* ---------- the shader's noise on the CPU, to plant things where a material paints them ---------- */
const fr = (x: number) => x - Math.floor(x);
const h2 = (x: number, y: number) => { let a = fr(x * 0.1031), b = fr(y * 0.1031), c = a; const d = a * (b + 33.33) + b * (c + 33.33) + c * (a + 33.33); a += d; b += d; c += d; return fr((a + b) * c); };
const n2 = (x: number, y: number) => { const i = Math.floor(x), j = Math.floor(y), f = x - i, g = y - j, u = f * f * f * (f * (f * 6 - 15) + 10), v = g * g * g * (g * (g * 6 - 15) + 10); return lerp(lerp(h2(i, j), h2(i + 1, j), u), lerp(h2(i, j + 1), h2(i + 1, j + 1), u), v); };
export const glslFbm = (x: number, y: number) => { let s = 0, a = 0.5; for (let i = 0; i < 5; i++) { s += a * n2(x, y); const X = 1.6 * x - 1.2 * y + 7.3; y = 1.2 * x + 1.6 * y + 7.3; x = X; a *= 0.5; } return s; };
