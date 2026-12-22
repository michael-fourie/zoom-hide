import * as THREE from 'three';
import { bakeTexture, extend } from '../../engine/kit';

/**
 * Compact surface maps for macro scenery: RG = height slope (signed sqrt, range G), B and A free.
 * Slopes are unitless, so the same map works at any scale without tangents.
 */
export const VORB = /* glsl */ `
#ifndef ZH_VORB
#define ZH_VORB
// x = distance to nearest cell border, y = cell hash, z = distance to centre. per>0 tiles.
vec3 vorB(vec2 p,float per){ vec2 n=floor(p),f=fract(p),mg=vec2(0.),mr=vec2(0.); float md=8.,id=0.;
  for(int j=-1;j<=1;j++)for(int i=-1;i<=1;i++){ vec2 g=vec2(i,j),c=n+g; if(per>0.)c=mod(c,per); vec2 r=g+.12+.76*zhHash2(c)-f; float d=dot(r,r); if(d<md){md=d;mr=r;mg=g;id=zhHash(c+3.7);} }
  float b=8.; for(int j=-2;j<=2;j++)for(int i=-2;i<=2;i++){ vec2 g=mg+vec2(i,j),c=n+g; if(per>0.)c=mod(c,per); vec2 r=g+.12+.76*zhHash2(c)-f; if(dot(mr-r,mr-r)>1e-5) b=min(b,dot(.5*(mr+r),normalize(r-mr))); }
  return vec3(b,id,sqrt(md)); }
#endif
`;
/** frag defines float hgt(vec2 uv) in world units and vec2 aux(vec2 uv). world = units covered by the texture. */
export function bakeSlope(r: THREE.WebGLRenderer, o: { size: [number, number]; world: [number, number]; G: number; frag: string; repeat?: false; uniforms?: Record<string, THREE.IUniform> }): THREE.Texture {
  return bakeTexture(r, {
    size: o.size, repeat: o.repeat, uniforms: o.uniforms,
    frag: `${VORB}\n${o.frag}\nvec4 bake(vec2 uv){ vec2 e=vec2(${(1 / o.size[0]).toFixed(8)},${(1 / o.size[1]).toFixed(8)}); float h=hgt(uv);
      vec2 g=vec2(hgt(uv+vec2(e.x,0.))-h,hgt(uv+vec2(0.,e.y))-h)/(e*vec2(${o.world[0].toFixed(4)},${o.world[1].toFixed(4)}));
      g=sign(g)*sqrt(min(abs(g)/${o.G.toFixed(3)},1.)); return vec4(g*.5+.5,aux(uv)); }`,
  });
}
export const SLOPE = /* glsl */ `
vec2 zhSl(vec4 t,float G){ vec2 a=t.rg*2.-1.; return a*abs(a)*G; }
vec3 zhBend(vec3 n,vec2 g,vec3 T,vec3 B){ return normalize(n-g.x*(T-n*dot(n,T))-g.y*(B-n*dot(n,B))); }`;

/** Shared tileable grain: RG slope, B fbm, A small cells. */
export function bakeGrain(r: THREE.WebGLRenderer, size: number): THREE.Texture {
  return bakeSlope(r, { size: [size, size], world: [1, 1], G: 3, frag: `
    float hgt(vec2 uv){ vec3 v=vorB(uv*22.,22.); return .034*zhFbmT(uv,9.)+.005*smoothstep(0.,.45,v.x); }
    vec2 aux(vec2 uv){ return vec2(clamp(zhFbmT(uv+.37,7.)*1.3-.12,0.,1.),smoothstep(0.,.35,vorB(uv*22.,22.).x)); }` });
}
export interface DetailOpts {
  /** Grain tiles per local unit, bump strength, albedo variation 0..1. */
  scale: number; bump: number; vary: number;
  /** Light bleeding through thin parts: tint and strength. */
  sss?: [number, number, number]; key: string; stretch?: [number, number, number]; cells?: number;
}
/** Vertex-coloured PBR with triplanar grain, so merged props keep micro detail at close range. */
export function detailMaterial<T extends THREE.MeshStandardMaterial>(m: T, grain: THREE.Texture, o: DetailOpts): T {
  m.vertexColors = true;
  extend(m, `detail${o.key}`, (s) => {
    s.uniforms.tGrain = { value: grain };
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 zP,zN,zX,zY,zZ;')
      .replace('#include <project_vertex>', `#include <project_vertex>\n zP=position*vec3(${(o.stretch ?? [1, 1, 1]).map((x) => x.toFixed(3))}); zN=normal; zX=normalize(normalMatrix*vec3(1.,0.,0.)); zY=normalize(normalMatrix*vec3(0.,1.,0.)); zZ=normalize(normalMatrix*vec3(0.,0.,1.));`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 zP,zN,zX,zY,zZ; uniform sampler2D tGrain;${SLOPE}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec3 zw=abs(normalize(zN)); zw=pow(zw,vec3(4.)); zw/=zw.x+zw.y+zw.z; float zs=${o.scale.toFixed(3)};
        vec4 gx=texture2D(tGrain,zP.zy*zs),gy=texture2D(tGrain,zP.xz*zs),gz=texture2D(tGrain,zP.xy*zs); vec4 gA=gx*zw.x+gy*zw.y+gz*zw.z;
        float zv=mix(gA.b,gA.a,${(o.cells ?? 0.3).toFixed(2)}); diffuseColor.rgb*=1.+(${o.vary.toFixed(3)})*(zv*2.-1.15);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        { vec2 a=zhSl(gx,3.)*zw.x,b=zhSl(gy,3.)*zw.y,c=zhSl(gz,3.)*zw.z; vec3 g=(zX*(b.x+c.x)+zY*(a.y+c.y)+zZ*(a.x+b.y))*${o.bump.toFixed(3)}; normal=normalize(normal-(g-normal*dot(g,normal))); }`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n roughnessFactor=clamp(roughnessFactor*(.8+.4*gA.b),.03,1.);')
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>\n${o.sss ? sssChunk(o.sss) : ''}`);
  });
  return m;
}
/** Thin-tissue transmission from the first directional light, added to direct diffuse. */
export const sssChunk = (c: [number, number, number], mask = '1.') => `
  #if NUM_DIR_LIGHTS > 0
  { vec3 zL=directionalLights[0].direction; vec3 zVv=normalize(vViewPosition); float zb=clamp(.35-dot(normal,zL),0.,1.)*.75+pow(clamp(dot(-zVv,zL)*.5+.5,0.,1.),3.)*1.1;
    reflectedLight.directDiffuse+=mix(directionalLights[0].color,directLight.color,.75)*diffuseColor.rgb*vec3(${c.map((x) => x.toFixed(3))})*zb*.318*(${mask}); }
  #endif`;

export interface DropOpts { sun: THREE.Vector3; map?: THREE.Texture; /** world xz -> uv */ uv?: THREE.Vector4; body?: [number, number, number]; key: string }
/** Opaque water: refracts whatever lies beneath by bending the view ray to the base plane and sampling its texture there. */
export function dropMaterial(o: DropOpts): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ color: 0x000000, roughness: 0.02, metalness: 0, envMapIntensity: 1.5 });
  extend(m, `drop${o.key}`, (s) => {
    s.uniforms.zSun = { value: o.sun.clone().normalize() }; if (o.map) { s.uniforms.tUnder = { value: o.map }; s.uniforms.zUv = { value: o.uv }; }
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 zW; varying vec4 zU;')
      .replace('#include <project_vertex>', `#include <project_vertex>
        mat4 zm=modelMatrix;
        #ifdef USE_INSTANCING
        zm=modelMatrix*instanceMatrix;
        #endif
        zW=(zm*vec4(transformed,1.)).xyz; vec3 up=(zm*vec4(0.,1.,0.,0.)).xyz; zU=vec4(normalize(up),length(up)*transformed.y);`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 zW; varying vec4 zU; uniform vec3 zSun; ${o.map ? 'uniform sampler2D tUnder; uniform vec4 zUv;' : ''}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        { vec3 N=normalize((vec4(normal,0.)*viewMatrix).xyz),V=normalize(cameraPosition-zW),U=normalize(zU.xyz); vec3 R=refract(-V,N,.75);
          float down=max(-dot(R,U),.12); vec3 hit=zW+R*zU.w/down; vec3 under=${o.map ? 'texture2D(tUnder,hit.xz*zUv.xy+zUv.zw).rgb; under*=under' : `mix(vec3(.42,.52,.30),vec3(${(o.body ?? [0.08, 0.14, 0.03]).map((x) => x.toFixed(3))}),smoothstep(-.75,.25,normal.y-.25*normal.z))`};
          vec3 sh=normalize(zSun-U*dot(zSun,U)); float side=dot(N,-sh); float rim=1.-clamp(dot(N,U),0.,1.);
          float ca=smoothstep(.0,.85,side)*smoothstep(.05,.6,rim); float dk=smoothstep(-.2,.9,-side)*rim;
          totalEmissiveRadiance+=under*(1.05+3.6*ca*ca-.6*dk)+vec3(1.,.97,.85)*pow(ca,4.)*.22; }`);
  });
  return m;
}
/** Sessile drop, radius 1 at the equator, sitting on y=0. */
export function dropGeometry(w: number, h: number, sink = 0.35, flat = 0.78): THREE.BufferGeometry {
  const g = new THREE.SphereGeometry(1, w, h, 0, Math.PI * 2, 0, Math.PI - Math.acos(sink)); g.translate(0, sink, 0); g.scale(1, flat, 1); return g;
}
export function instances(g: THREE.BufferGeometry, m: THREE.Material, ms: THREE.Matrix4[], cols?: THREE.Color[]): THREE.InstancedMesh {
  const im = new THREE.InstancedMesh(g, m, ms.length); ms.forEach((x, i) => im.setMatrixAt(i, x)); cols?.forEach((c, i) => im.setColorAt(i, c));
  im.computeBoundingSphere(); im.computeBoundingBox(); return im;
}
const UP = new THREE.Vector3(0, 1, 0);
/** Matrix sitting at p, aligned to normal n, spun by yaw. */
export function standing(p: THREE.Vector3, n: THREE.Vector3, yaw: number, s: number | THREE.Vector3): THREE.Matrix4 {
  const q = new THREE.Quaternion().setFromUnitVectors(UP, n).multiply(new THREE.Quaternion().setFromAxisAngle(UP, yaw));
  return new THREE.Matrix4().compose(p, q, typeof s === 'number' ? new THREE.Vector3(s, s, s) : s);
}
