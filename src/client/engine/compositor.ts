import * as THREE from 'three';
import { runQuad } from './kit';
import { NOISE } from './glsl';
import type { Look, Quality } from './types';

const VERT = 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }';
const mat = (frag: string, uniforms: Record<string, THREE.IUniform>) => new THREE.ShaderMaterial({
  vertexShader: VERT, fragmentShader: `precision highp float; varying vec2 vUv;\n${frag}`, uniforms,
  depthTest: false, depthWrite: false, toneMapped: false,
});
const u = <T>(value: T): THREE.IUniform<T> => ({ value });
const colorTarget = (mips = false, linear = true) => new THREE.WebGLRenderTarget(4, 4, {
  type: THREE.HalfFloatType, depthBuffer: false, generateMipmaps: mips, magFilter: linear ? THREE.LinearFilter : THREE.NearestFilter, minFilter: mips ? THREE.LinearMipmapLinearFilter : linear ? THREE.LinearFilter : THREE.NearestFilter,
});

/** Distance (local units) an impostor is photographed from, and the radius it covers. */
export const SHOT_DIST = 240, SHOT_RADIUS = 46;
export const DEFAULT_RIM = { inner: 15, outer: 27 };

/** A level (with everything nested in it) photographed from the one direction the game ever looks. */
export interface Impostor { tex: THREE.Texture; vp: THREE.Matrix4; y: number }
export interface MergeLayer {
  look: Look; cam: THREE.PerspectiveCamera; dist: number; rim: { inner: number; outer: number }; cutout: boolean;
  /** Colour correction reached at the rim, so the border matches the parent. */
  gain: THREE.Vector3; live: number; impostor: Impostor | null;
  /** Height of the plane the focus lies on. */
  y: number;
}

/**
 * Nested scales become one picture here. Layers go from largest to smallest; each is merged onto the picture so far with a
 * border that is fixed in the smaller level's own space. Alpha carries depth as z/focusDistance-1, which has the same value
 * in every level's units, so no conversion (and no precision loss near the focus) is needed.
 */
export class Compositor {
  /** The one multisampled target; each live level is drawn here and merged straight away. */
  readonly scene: THREE.WebGLRenderTarget;
  private acc = [colorTarget(false, false), colorTarget(false, false)]; private cur = 0;
  private aoRT = colorTarget();
  private down: THREE.WebGLRenderTarget[] = []; private up: THREE.WebGLRenderTarget[] = [];
  private w = 4; private h = 4;

  private mergeMat = mat(`${NOISE}
    uniform sampler2D tAcc,tS,tSD,tI; uniform float base,live,hasI,cutout,distB,near,far,shotD,planeY,exposure,sat,con; uniform vec3 tint,gain,camB; uniform mat4 iP,rot,iVP; uniform vec2 rim;
    vec3 grade(vec3 c){ c*=exposure*tint; float l=dot(c,vec3(.2126,.7152,.0722)); c=max(mix(vec3(l),c,sat),0.); return .18*pow(c/.18,vec3(con)); }
    void main(){
      vec4 a=vec4(0.,0.,0.,50.); if(base<.5) a=texture2D(tAcc,vUv);
      vec4 dv=iP*vec4(vUv*2.-1.,1.,1.); vec3 dir=mat3(rot)*(dv.xyz/-dv.z); // one unit of view depth per t
      vec3 c=vec3(0.); float q=50.,has=1.,t=(planeY-camB.y)/min(dir.y,-1e-3),qP=t/distB-1.;
      if(live>0.){ vec4 S=texture2D(tS,vUv); c=S.rgb; float d=texture2D(tSD,vUv).r; has=step(d,.999999); float z=near*far/(far-d*(far-near)); q=has>.5?z/distB-1.:50.; if(cutout>.5){ has=S.a; c/=max(has,.02); if(q>40.&&has>0.) q=qP; } c=min(max(c,0.),vec3(60.)); if(any(isnan(c))) c=vec3(0.); c=grade(c); }
      if(hasI>.5 && live<1.){ vec4 s=iVP*vec4(camB+dir*t,1.); vec2 uv=s.xy/s.w*.5+.5;
        vec2 dx=dFdx(uv),dy=dFdy(uv); vec4 I=textureGrad(tI,uv,dx,dy); float e=step(0.,uv.x)*step(uv.x,1.)*step(0.,uv.y)*step(uv.y,1.);
        float hi=e,qi=(min(I.a,2.)*shotD)/distB; if(cutout>.5){ hi*=clamp(1.-I.a/50.,0.,1.); I.rgb/=max(hi,.02); qi=qP; }
        float hl=mix(hi,has,live); c=mix(I.rgb*hi,c*has,live)/max(hl,.02); q=has>0.?mix(qi,q,live):qi; has=hl; }
      if(base>.5){ gl_FragColor=vec4(c,q); return; }
      vec3 pB=camB+dir*distB*(1.+min(q,40.)), pA=camB+dir*distB*(1.+min(a.a,40.));
      float n=1.+(zhFbm(pB.xz*.22)-.5)*.5, nA=1.+(zhFbm(pA.xz*.22)-.5)*.5; float rB=(cutout>.5?length(pB):length(pB.xz))*n, rA=(cutout>.5?length(pA):length(pA.xz))*nA; // objects have undersides: measure in 3D
      float m=(1.-smoothstep(rim.x,rim.y,rB))*has; if(cutout<.5 && q>40.) m=0.;
      // The parent stays in front only where it really is in front and stands outside the plate.
      float front=smoothstep(rim.y,rim.y*1.15,rA)*step(a.a,q-.02); m*=1.-front;
      c*=mix(vec3(1.),gain,smoothstep(rim.x*.35,rim.y,rB));
      gl_FragColor=vec4(mix(a.rgb,c,m),mix(a.a,q,step(.5,m)));
    }`, { tAcc: u(null), tS: u(null), tSD: u(null), tI: u(null), base: u(1), live: u(1), hasI: u(0), cutout: u(0), distB: u(1), near: u(1), far: u(1), shotD: u(SHOT_DIST), planeY: u(0), exposure: u(1), sat: u(1), con: u(1),
    tint: u(new THREE.Vector3(1, 1, 1)), gain: u(new THREE.Vector3(1, 1, 1)), camB: u(new THREE.Vector3()), iP: u(new THREE.Matrix4()), rot: u(new THREE.Matrix4()), iVP: u(new THREE.Matrix4()), rim: u(new THREE.Vector2()) });

  private aoMat = mat(`uniform sampler2D t; uniform mat4 iP; uniform vec2 px; uniform float P11;
    vec3 vp(vec2 uv){ float q=textureLod(t,uv,0.).a; vec4 v=iP*vec4(uv*2.-1.,1.,1.); return v.xyz/-v.z*(1.+q); }
    void main(){ float q0=texture2D(t,vUv).a; if(q0>30.){ gl_FragColor=vec4(1.); return; } const float rad=.05;
      vec3 p=vp(vUv); vec3 l=p-vp(vUv-vec2(px.x,0.)),r=vp(vUv+vec2(px.x,0.))-p,dn=p-vp(vUv-vec2(0.,px.y)),up=vp(vUv+vec2(0.,px.y))-p;
      vec3 dx=abs(l.z)<abs(r.z)?l:r, dy=abs(dn.z)<abs(up.z)?dn:up; vec3 n=normalize(cross(dx,dy));
      float R=rad*-p.z, sR=rad*P11*.5; float ign=fract(52.9829189*fract(dot(floor(gl_FragCoord.xy),vec2(.06711056,.00583715))))*6.2831;
      float occ=0.; const int N=12;
      for(int i=0;i<N;i++){ float k=(float(i)+.5)/float(N); float a=ign+float(i)*2.39996; vec2 o=vec2(cos(a),sin(a))*k*sR; o.x*=px.x/px.y;
        vec3 v=vp(vUv+o)-p; float vv=dot(v,v),f=max(R*R-vv,0.)/(R*R); occ+=f*f*max((dot(v,n)-.004*-p.z)/sqrt(vv+1e-6),0.); }
      gl_FragColor=vec4(vec3(clamp(1.-occ*2.6/float(N),0.,1.)),1.); }`,
    { t: u(null), iP: u(new THREE.Matrix4()), px: u(new THREE.Vector2()), P11: u(1) });

  private downMat = mat(`uniform sampler2D t; uniform vec2 px; void main(){
      vec3 c=texture2D(t,vUv).rgb*.25; for(int i=0;i<4;i++){ vec2 o=vec2(i<2?-1.:1.,(i%2==0)?-1.:1.); c+=texture2D(t,vUv+o*px).rgb*.125+texture2D(t,vUv+(i==0?vec2(-2,0):i==1?vec2(2,0):i==2?vec2(0,2):vec2(0,-2))*px).rgb*.0625; }
      gl_FragColor=vec4(c,1.); }`, { t: u(null), px: u(new THREE.Vector2()) });
  private upMat = mat(`uniform sampler2D t,tPrev; uniform vec2 px; void main(){ vec3 c=vec3(0.);
      for(int j=-1;j<=1;j++)for(int i=-1;i<=1;i++){ float w=(i==0?2.:1.)*(j==0?2.:1.)/16.; c+=w*texture2D(tPrev,vUv+vec2(i,j)*px).rgb; }
      gl_FragColor=vec4(mix(texture2D(t,vUv).rgb,c,.62),1.); }`, { t: u(null), tPrev: u(null), px: u(new THREE.Vector2()) });

  private finalMat = mat(`${NOISE}
    uniform sampler2D t,tBloom,tAO; uniform float time,fade,aoS; uniform vec2 res,aoPx;
    vec3 agxC(vec3 x){ vec3 x2=x*x,x4=x2*x2; return 15.5*x4*x2-40.14*x4*x+31.96*x4-6.868*x2*x+.4298*x2+.1191*x-.00232; }
    vec3 agx(vec3 v){ const mat3 i=mat3(.842479062253094,.0423282422610123,.0423756549057051,.0784335999999992,.878468636469772,.0784336,.0792237451477643,.0791661274605434,.879142973793104);
      v=i*v; v=clamp(log2(max(v,1e-10)),-12.47393,4.026069); v=(v+12.47393)/16.5; return agxC(v); }
    vec3 agxE(vec3 v){ const mat3 o=mat3(1.19687900512017,-.0528968517574562,-.0529716355144438,-.0980208811401368,1.15190312990417,-.0980434501171241,-.0990297440797205,-.0989611768448433,1.15107367264116); return o*v; }
    void main(){ vec3 c=texture2D(t,vUv).rgb; if(aoS>0.){ float s=0.; for(int j=0;j<4;j++)for(int i=0;i<4;i++) s+=texture2D(tAO,vUv+(vec2(i,j)-1.5)*aoPx).r; c*=mix(1.,s/16.,aoS); }
      vec3 b=texture2D(tBloom,vUv).rgb; float lb=max(max(b.r,b.g),b.b); c+=b*.28*smoothstep(.42,1.9,lb)+b*.015;
      vec2 e=vUv-.5; e.x*=mix(1.,res.x/res.y,.5); c*=1.-.2*smoothstep(.3,1.1,length(e)*1.25);
      vec3 g=agx(c); g=pow(max(g,0.),vec3(1.12)); float L=dot(g,vec3(.2126,.7152,.0722)); g=mix(vec3(L),g,1.28); g=agxE(g);
      g+=(zhHash(gl_FragCoord.xy+fract(time)*61.)-.5)*.006; gl_FragColor=vec4(clamp(g,0.,1.)*(1.-fade),1.); }`,
    { t: u(null), tBloom: u(null), tAO: u(null), time: u(0), fade: u(0), aoS: u(0.8), res: u(new THREE.Vector2()), aoPx: u(new THREE.Vector2()) });

  constructor(private renderer: THREE.WebGLRenderer, private quality: Quality) {
    this.scene = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4 }); this.scene.depthTexture = new THREE.DepthTexture(4, 4, THREE.UnsignedIntType);
    for (let i = 0; i < 6; i++) this.down.push(colorTarget());
    for (let i = 0; i < 5; i++) this.up.push(colorTarget());
  }
  /** Linear HDR picture of the last frame before AO, bloom and tone mapping. */
  get merged() { return this.acc[this.cur]; }
  get size() { return { w: this.w, h: this.h }; }
  resize(w: number, h: number) {
    this.w = w; this.h = h; this.scene.setSize(w, h); this.acc.forEach((r) => r.setSize(w, h)); this.aoRT.setSize(Math.max(1, w >> 1), Math.max(1, h >> 1));
    let ww = w, hh = h; this.down.forEach((r, i) => { ww = Math.max(1, ww >> 1); hh = Math.max(1, hh >> 1); r.setSize(ww, hh); if (i < 5) this.up[i].setSize(ww, hh); });
  }
  /** Adds one layer. When `l.live` > 0 its scene must just have been drawn into `scene`. */
  merge(l: MergeLayer, base: boolean) {
    const m = this.mergeMat.uniforms, c = l.cam;
    m.tAcc.value = this.acc[this.cur].texture; m.tS.value = this.scene.texture; m.tSD.value = this.scene.depthTexture; m.base.value = base ? 1 : 0; m.live.value = l.live;
    m.hasI.value = l.impostor ? 1 : 0; m.tI.value = l.impostor?.tex ?? null; if (l.impostor) { m.iVP.value.copy(l.impostor.vp); } m.planeY.value = l.y;
    m.cutout.value = l.cutout ? 1 : 0; m.distB.value = l.dist; m.near.value = c.near; m.far.value = c.far; m.camB.value.copy(c.position); m.iP.value.copy(c.projectionMatrixInverse); m.rot.value.copy(c.matrixWorld).setPosition(0, 0, 0);
    m.exposure.value = l.look.exposure; m.sat.value = l.look.saturation; m.con.value = l.look.contrast; m.tint.value.set(...l.look.tint); m.gain.value.copy(l.gain); m.rim.value.set(l.rim.inner, l.rim.outer);
    const next = 1 - this.cur; runQuad(this.renderer, this.mergeMat, this.acc[next]); this.cur = next;
  }
  /** Keeps the current picture as a mipmapped texture. */
  keep(size: number): THREE.WebGLRenderTarget {
    const rt = colorTarget(true); rt.setSize(size, size); rt.texture.anisotropy = 4;
    const copy = mat('uniform sampler2D t; void main(){ vec4 c=texture2D(t,vUv); if(c.a>20.) c.rgb=vec3(0.); gl_FragColor=c; }', { t: u(this.merged.texture) }); runQuad(this.renderer, copy, rt); copy.dispose(); return rt;
  }
  finish(cam: THREE.PerspectiveCamera, time: number, fade: number) {
    const r = this.renderer, f = this.finalMat.uniforms; const src0 = this.merged.texture;
    if (this.quality > 0) {
      const o = this.aoMat.uniforms; o.t.value = src0; o.iP.value.copy(cam.projectionMatrixInverse); o.P11.value = cam.projectionMatrix.elements[5]; o.px.value.set(1 / this.w, 1 / this.h);
      runQuad(r, this.aoMat, this.aoRT); f.tAO.value = this.aoRT.texture; f.aoS.value = 0.8;
    } else f.aoS.value = 0;
    let src = src0, w = this.w, h = this.h;
    for (const d of this.down) { this.downMat.uniforms.t.value = src; this.downMat.uniforms.px.value.set(1 / w, 1 / h); runQuad(r, this.downMat, d); src = d.texture; w = d.width; h = d.height; }
    for (let i = 4; i >= 0; i--) { const p = i === 4 ? this.down[5] : this.up[i + 1], s = this.upMat.uniforms; s.t.value = this.down[i].texture; s.tPrev.value = p.texture; s.px.value.set(1 / p.width, 1 / p.height); runQuad(r, this.upMat, this.up[i]); }
    f.t.value = src0; f.tBloom.value = this.up[0].texture; f.time.value = time; f.fade.value = fade; f.res.value.set(this.w, this.h); f.aoPx.value.set(2 / this.w, 2 / this.h);
    runQuad(r, this.finalMat, null);
  }
}
