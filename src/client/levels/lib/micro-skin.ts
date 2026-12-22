import * as THREE from 'three';
import { NOISE } from '../../engine/glsl';
import { bakeTexture, clamp, fbm3, mulberry32, runQuad } from '../../engine/kit';
import { V } from './micro-kit';

/** Epidermis relief for level 4. One 26-unit tile, periodic, computed on the GPU and read back for the CPU. */
export const TILE = 26;
export const ANCHOR = { x: -1.6, z: 1.2 };
export const STOMATA: { x: number; z: number; a: number; s: number; open: number }[] = [
  { x: -5.7, z: -3.7, a: 0.4, s: 1, open: 1 }, { x: 1.7, z: -4.7, a: 1.2, s: 1.12, open: 1.15 }, { x: -4.4, z: 6.4, a: -0.5, s: 1.05, open: 0.9 },
  { x: 2.1, z: 4.9, a: 0.25, s: 0.95, open: 0.45 }, { x: -9.4, z: -0.4, a: 1.9, s: 1, open: 0.8 }, { x: -1.9, z: -8.6, a: -0.3, s: 1, open: 1 },
  { x: 9.6, z: -5.4, a: 0.8, s: 1.1, open: 1 }, { x: 9.3, z: 5.6, a: 2.2, s: 1, open: 0.7 },
];
export const DEWS: { x: number; z: number; r: number }[] = [
  { x: -5.5, z: 2.1, r: 2.05 }, { x: 1.9, z: -0.7, r: 1.45 }, { x: 5.4, z: -7.6, r: 1.1 }, { x: -0.9, z: -5.9, r: 0.72 }, { x: 0.3, z: 7.9, r: 0.85 }, { x: 8.9, z: 0.9, r: 1.3 }, { x: -7.6, z: -7.4, r: 0.9 },
];
export const veinX = (z: number) => 5.6 + 0.8 * Math.sin((2 * Math.PI * z) / TILE + 0.6);

export interface Skin {
  /** Half float RGBA: height, edge distance, id, vein mask. */
  data: THREE.Texture; normal: THREE.Texture; at(x: number, z: number): number; vein(x: number, z: number): number; normalAt(x: number, z: number): THREE.Vector3;
}
export function bakeSkin(renderer: THREE.WebGLRenderer, size: number): Skin {
  const rng = mulberry32(0x51c1), G = 14, d = new Float32Array(G * G * 4);
  const near = (x: number, z: number, r: number) => { let dx = Math.abs(x), dz = Math.abs(z); dx = Math.min(dx, TILE - dx); dz = Math.min(dz, TILE - dz); return dx * dx + dz * dz < r * r; };
  let own = -1, best = 1e9;
  for (let j = 0; j < G; j++) for (let i = 0; i < G; i++) {
    const c = TILE / G, k = (j * G + i) * 4;
    d[k] = (i + 0.25 + (j & 1) * 0.5 + (rng() - 0.5) * 0.7) * c - 13; d[k + 1] = (j + 0.5 + (rng() - 0.5) * 0.6) * c - 13; d[k + 2] = rng(); d[k + 3] = 1;
    const q = Math.hypot(d[k] - ANCHOR.x, d[k + 1] - ANCHOR.z); if (q < best) { best = q; own = k; }
    if (q < 1.75) d[k + 3] = 0;
    for (const s of STOMATA) if (near(d[k] - s.x, d[k + 1] - s.z, 1.5)) d[k + 3] = 0;
  }
  d[own] = ANCHOR.x; d[own + 1] = ANCHOR.z; d[own + 2] = 0.4; d[own + 3] = 1;
  const seeds = new THREE.DataTexture(d, G, G, THREE.RGBAFormat, THREE.FloatType); seeds.needsUpdate = true;
  const rt = new THREE.WebGLRenderTarget(size, size, { type: THREE.HalfFloatType, depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, anisotropy: 4 });
  const mat = new THREE.ShaderMaterial({
    depthTest: false, depthWrite: false,
    uniforms: { tS: { value: seeds }, st: { value: STOMATA.map((s) => new THREE.Vector4(s.x, s.z, s.a, s.s)) }, sop: { value: STOMATA.map((s) => s.open) } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }',
    fragmentShader: `precision highp float; varying vec2 vUv; ${NOISE}
#define PX ${(TILE / size).toFixed(7)}
      uniform sampler2D tS; uniform vec4 st[${STOMATA.length}]; uniform float sop[${STOMATA.length}];
      const float T=26.; const int G=14;
      vec2 wrp(vec2 d){ return d-T*floor(d/T+.5); }
      vec4 sd(ivec2 c){ return texelFetch(tS,ivec2((c.x%G+G)%G,(c.y%G+G)%G),0); }
      void main(){ vec2 p=(vUv-.5)*T; vec2 u=vUv*T;
        float xv=5.6+.8*sin(6.2831853*p.y/T+.6); float vx=wrp(vec2(p.x-xv,0.)).x;
        // stomata
        float ds=9.; float pit=0.; float sub=9.;
        for(int i=0;i<${STOMATA.length};i++){ vec2 q=wrp(p-st[i].xy); float c=cos(st[i].z),s=sin(st[i].z); q=vec2(c*q.x+s*q.y,-s*q.x+c*q.y)/st[i].w;
          float e=(length(q/vec2(1.55,1.2))-1.)*1.3; ds=min(ds,e*st[i].w); float pr=length(q/vec2(.98,.5*max(sop[i],.6))); pit=max(pit,1.-smoothstep(.75,1.15,pr)); }
        float da=length(p-vec2(${ANCHOR.x},${ANCHOR.z}));
        float calm=smoothstep(.0,1.,ds)*smoothstep(1.,2.1,da);
        // lobed, interlocking outlines
        vec2 w=vec2(zhNoiseT(u*(34./T),34.),zhNoiseT(u*(34./T)+vec2(0.,0.)+17.,34.))-.5;
        vec2 w2=vec2(zhNoiseT(u*(72./T)+5.,72.),zhNoiseT(u*(72./T)+31.,72.))-.5;
        vec2 q=p+(w*1.5+w2*.22)*calm;
        ivec2 c0=ivec2(floor((q+13.)/T*float(G)));
        vec2 mr=vec2(9.); float md=99.; float id=0.; ivec2 mc=c0;
        for(int j=-2;j<=2;j++)for(int i=-2;i<=2;i++){ vec4 s=sd(c0+ivec2(i,j)); if(s.w<.5) continue; vec2 r=wrp(s.xy-q); float dd=dot(r,r); if(dd<md){ md=dd; mr=r; id=s.z; mc=c0+ivec2(i,j); } }
        float e=0.; float hard=9.; for(int j=-3;j<=3;j++)for(int i=-3;i<=3;i++){ vec4 s=sd(mc+ivec2(i,j)); if(s.w<.5) continue; vec2 r=wrp(s.xy-q); vec2 df=r-mr; if(dot(df,df)>1e-4){ float dd=dot(.5*(mr+r),normalize(df)); hard=min(hard,dd); e+=exp(-9.*min(dd,8.)); } } e=max(0.,mix(hard,-log(max(e,1e-20))/9.,.85));
        // vein: long brick cells
        float vw=1.75; float inV=step(abs(vx),vw); vec2 wv=(w*.35+w2*.12); float cx=(vx+wv.x+vw)/(2.*vw)*5.; float col=clamp(floor(cx),0.,4.); float bw=2.*vw/5.;
        float cy=(p.y+wv.y+13.)/T*10.+zhHash(col*3.1+.5); float row=floor(cy); float ev=-log(exp(-11.*(cx-col)*bw)+exp(-11.*(col+1.-cx)*bw)+exp(-11.*fract(cy)*2.6)+exp(-11.*(1.-fract(cy))*2.6))/11.;
        if(inV>.5){ e=max(min(ev,(vw-abs(vx))*1.4),0.); id=zhHash(vec2(col,mod(row,10.))+3.7); } else e=min(e,abs(vx)-vw);
        e=max(min(e,max(ds,0.)),0.);
        float x=min((sqrt(e*e+.0016)-.04)/.5,1.); float pil=1.-pow(1.-x,3.);
        float amp=mix(.34,.48,zhHash(id*91.7+1.)); amp=mix(amp,.3,inV); amp=mix(.26,amp,smoothstep(.7,2.,da));
        float h=(pil-1.)*amp+(amp-.4)*.55*smoothstep(.0,.5,e);
        h+=1.05*pow(max(0.,cos(clamp(vx/3.1,-1.,1.)*1.5708)),2.2);
        h+=(zhFbmT(vUv,4.)-.5)*.45*smoothstep(1.,3.,da);
        float under=smoothstep(.12,-.25,ds); h=mix(h,mix(h,-.12,.6),under); h-=pit*2.1;
        gl_FragColor=vec4(h,min(e,2.),fract(id*17.31),inV+2.*under); }`,
  });
  runQuad(renderer, mat, rt); mat.dispose(); seeds.dispose();
  const raw = new Uint16Array(size * size * 4); renderer.readRenderTargetPixels(rt, 0, 0, size, size, raw);
  const H = new Float32Array(size * size); for (let i = 0; i < H.length; i++) H[i] = THREE.DataUtils.fromHalfFloat(raw[i * 4]);
  const e = (1 / size).toFixed(8), sc = (size / (2 * TILE)).toFixed(4);
  const normal = bakeTexture(renderer, { size, uniforms: { t: { value: rt.texture } }, frag: `uniform sampler2D t; float H(vec2 u){ return textureLod(t,u,0.).r; }
    vec4 bake(vec2 u){ float e=${e}; float x=(H(u+vec2(e,0))-H(u-vec2(e,0)))*${sc}, z=(H(u+vec2(0,e))-H(u-vec2(0,e)))*${sc}; vec3 n=normalize(vec3(-x,1.,-z)); vec4 d=textureLod(t,u,0.);
      float o=0.; for(int i=0;i<16;i++){ float a=float(i)*2.4; float r=.006+.022*float(i)/16.; o+=clamp((H(u+vec2(cos(a),sin(a))*r)-d.r)/(r*26.),0.,1.2); } o=1.-min(o/16.*1.25,.95);
      return vec4(n.x*.5+.5,n.z*.5+.5,o,1.); }` });
  const at = (x: number, z: number) => {
    const u = (((x + 13) / TILE) % 1 + 1) % 1 * size - 0.5, v = (((z + 13) / TILE) % 1 + 1) % 1 * size - 0.5; const i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j;
    const g = (p: number, q: number) => H[((q + size) % size) * size + ((p + size) % size)];
    return (g(i, j) * (1 - a) + g(i + 1, j) * a) * (1 - b) + (g(i, j + 1) * (1 - a) + g(i + 1, j + 1) * a) * b;
  };
  return { data: rt.texture, normal, at, vein: (x, z) => Math.abs(((x - veinX(z) + 13) % TILE + TILE) % TILE - 13), normalAt: (x, z) => { const h = 0.12; return V(at(x - h, z) - at(x + h, z), 2 * h, at(x, z - h) - at(x, z + h)).normalize(); } };
}
/** Very soft large-scale roll of the leaf outside the plate, so the horizon curves away. */
export const roll = (x: number, z: number) => { const r = Math.max(0, Math.hypot(x, z) - 13); return -r * r * 0.006 + (fbm3(x * 0.07, z * 0.07, 2, 3) - 0.44) * 5 * clamp(r / 14, 0, 1); };
