import * as THREE from 'three';
import { runQuad } from './kit';
import { NOISE } from './glsl';
import type { Look, Quality } from './types';
import { RATIO } from '../../shared/levels';

const VERT = 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }';
const mat = (frag: string, uniforms: Record<string, THREE.IUniform>) => new THREE.ShaderMaterial({
  vertexShader: VERT, fragmentShader: `precision highp float; varying vec2 vUv;\n${frag}`, uniforms,
  depthTest: false, depthWrite: false, toneMapped: false,
});
const u = <T>(value: T): THREE.IUniform<T> => ({ value });

function sceneTarget(samples: number) {
  const rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
  rt.depthTexture = new THREE.DepthTexture(4, 4, THREE.UnsignedIntType);
  return rt;
}
const colorTarget = () => new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false });

/** Merges the two visible levels, then AO, depth blur, bloom, tone map and grade. */
export class Compositor {
  readonly a: THREE.WebGLRenderTarget;
  readonly b: THREE.WebGLRenderTarget;
  readonly merged = colorTarget();
  private aoRT = colorTarget();
  private down: THREE.WebGLRenderTarget[] = [];
  private up: THREE.WebGLRenderTarget[] = [];
  private w = 4; private h = 4;

  private aoMat = mat(`uniform sampler2D tD; uniform mat4 iP; uniform mat4 P; uniform vec2 px; uniform float rad;
    vec3 vp(vec2 uv){ float d=textureLod(tD,uv,0.).r; vec4 q=iP*vec4(uv*2.-1.,d*2.-1.,1.); return q.xyz/q.w; }
    void main(){ float d0=texture2D(tD,vUv).r; if(d0>=.99999){ gl_FragColor=vec4(1.); return; }
      vec3 p=vp(vUv); vec3 l=p-vp(vUv-vec2(px.x,0.)),r=vp(vUv+vec2(px.x,0.))-p,dn=p-vp(vUv-vec2(0.,px.y)),up=vp(vUv+vec2(0.,px.y))-p;
      vec3 dx=abs(l.z)<abs(r.z)?l:r, dy=abs(dn.z)<abs(up.z)?dn:up; vec3 n=normalize(cross(dx,dy));
      float R=rad*-p.z; float sR=R*P[1][1]/-p.z*.5;
      float ign=fract(52.9829189*fract(dot(floor(gl_FragCoord.xy),vec2(.06711056,.00583715))))*6.2831;
      float occ=0.; const int N=12;
      for(int i=0;i<N;i++){ float t=(float(i)+.5)/float(N); float a=ign+float(i)*2.39996; vec2 o=vec2(cos(a),sin(a))*t*sR; o.x*=px.x/px.y;
        vec3 v=vp(vUv+o)-p; float vv=dot(v,v); float vn=dot(v,n); float f=max(R*R-vv,0.)/(R*R); occ+=f*f*max((vn-.012*-p.z*rad*8.)/sqrt(vv+1e-6),0.); }
      gl_FragColor=vec4(vec3(clamp(1.-occ*2.6/float(N),0.,1.)),1.); }`,
    { tD: u(null), iP: u(new THREE.Matrix4()), P: u(new THREE.Matrix4()), px: u(new THREE.Vector2()), rad: u(0.05) });

  private mergeMat = mat(`${NOISE}
    uniform sampler2D tA,tB,tDA,tDB,tAO; uniform float hasA,hasB,aoS,aoOnB; uniform mat4 iVPB; uniform vec3 camB; uniform float R,opacity; uniform vec2 aoPx;
    uniform float expA,expB;
    float ao(){ float s=0.; for(int j=0;j<4;j++)for(int i=0;i<4;i++) s+=texture2D(tAO,vUv+(vec2(i,j)-1.5)*aoPx).r; return mix(1.,s/16.,aoS); }
    void main(){ vec3 A=texture2D(tA,vUv).rgb*expA; vec3 B=vec3(0.); float m=0.; float dA=texture2D(tDA,vUv).r,dB=1.;
      if(hasB>.5){ B=texture2D(tB,vUv).rgb*expB; dB=texture2D(tDB,vUv).r; vec2 ndc=vUv*2.-1.;
        vec4 q=iVPB*vec4(ndc,(dB<.99999?dB:.5)*2.-1.,1.); vec3 w=q.xyz/q.w; float rho;
        vec3 dir=normalize(w-camB); float tp=-camB.y/min(dir.y,-1e-4);
        float rp=length((camB+dir*tp).xz); rho=rp;
        if(dB<.99999 && dir.y<-1e-4) rho=min(rp,length(w.xz)); if(dir.y>=-1e-4) rho=dB<.99999?length(w.xz):1e4;
        float nz=zhFbm(w.xz*.35)-.5;
        m=(1.-smoothstep(R*.62,R*1.05,rho*(1.+nz*.35)))*opacity; if(R>400.) m=1.; }
      float o=ao(); if(hasA>.5) A*=mix(o,1.,aoOnB); B*=mix(1.,o,aoOnB);
      vec3 c=hasA>.5?mix(A,B,m):B; c=min(max(c,0.),vec3(60.)); if(any(isnan(c))) c=vec3(0.);
      gl_FragColor=vec4(c,1.); }`,
    { tA: u(null), tB: u(null), tDA: u(null), tDB: u(null), tAO: u(null), hasA: u(0), hasB: u(0), aoS: u(0.8), aoOnB: u(0), iVPB: u(new THREE.Matrix4()), camB: u(new THREE.Vector3()), R: u(0), opacity: u(0), aoPx: u(new THREE.Vector2()), expA: u(1), expB: u(1) });

  private downMat = mat(`uniform sampler2D t; uniform vec2 px; void main(){
      vec3 c=texture2D(t,vUv).rgb*.25; for(int i=0;i<4;i++){ vec2 o=vec2(i<2?-1.:1.,(i%2==0)?-1.:1.); c+=texture2D(t,vUv+o*px).rgb*.125+texture2D(t,vUv+(i==0?vec2(-2,0):i==1?vec2(2,0):i==2?vec2(0,2):vec2(0,-2))*px).rgb*.0625; }
      gl_FragColor=vec4(c,1.); }`, { t: u(null), px: u(new THREE.Vector2()) });
  private upMat = mat(`uniform sampler2D t,tPrev; uniform vec2 px; uniform float mixP; void main(){ vec3 c=vec3(0.);
      for(int j=-1;j<=1;j++)for(int i=-1;i<=1;i++){ float w=(i==0?2.:1.)*(j==0?2.:1.)/16.; c+=w*texture2D(tPrev,vUv+vec2(i,j)*px).rgb; }
      gl_FragColor=vec4(mix(texture2D(t,vUv).rgb,c,mixP),1.); }`, { t: u(null), tPrev: u(null), px: u(new THREE.Vector2()), mixP: u(0.6) });

  private finalMat = mat(`${NOISE}
    uniform sampler2D t,tBloom,tBlur,tD; uniform mat4 iP; uniform float focus,dof,exposure,bloom,thr,vig,sat,con,time,fade; uniform vec3 tint; uniform vec2 res;
    vec3 agxC(vec3 x){ vec3 x2=x*x,x4=x2*x2; return 15.5*x4*x2-40.14*x4*x+31.96*x4-6.868*x2*x+.4298*x2+.1191*x-.00232; }
    vec3 agx(vec3 v){ const mat3 i=mat3(.842479062253094,.0423282422610123,.0423756549057051,.0784335999999992,.878468636469772,.0784336,.0792237451477643,.0791661274605434,.879142973793104);
      v=i*v; v=clamp(log2(max(v,1e-10)),-12.47393,4.026069); v=(v+12.47393)/16.5; return agxC(v); }
    vec3 agxE(vec3 v){ const mat3 o=mat3(1.19687900512017,-.0528968517574562,-.0529716355144438,-.0980208811401368,1.15190312990417,-.0980434501171241,-.0990297440797205,-.0989611768448433,1.15107367264116); return o*v; }
    void main(){ vec3 c=texture2D(t,vUv).rgb; float d=texture2D(tD,vUv).r; vec4 q=iP*vec4(vUv*2.-1.,d*2.-1.,1.); float z=-q.z/q.w; if(d>=.99999) z=focus*50.;
      float coc=dof*smoothstep(1.5,4.5,z/focus); vec3 bl=texture2D(tBlur,vUv).rgb; c=mix(c,bl,clamp(coc*1.6,0.,1.));
      vec3 b=texture2D(tBloom,vUv).rgb; float lb=max(max(b.r,b.g),b.b); c+=b*bloom*smoothstep(thr*.35,thr*1.6,lb)+b*bloom*.06;
      vec2 e=vUv-.5; e.x*=mix(1.,res.x/res.y,.5); c*=1.-vig*smoothstep(.25,1.05,length(e)*1.25);
      c*=exposure*tint; vec3 g=agx(c);
      vec3 luma=vec3(.2126,.7152,.0722); g=pow(max(g,0.),vec3(1.12*con)); float L=dot(g,luma); g=mix(vec3(L),g,1.28*sat); g=agxE(g);
      g+=(zhHash(gl_FragCoord.xy+fract(time)*61.)-.5)*.012; gl_FragColor=vec4(clamp(g,0.,1.)*(1.-fade),1.); }`,
    { t: u(null), tBloom: u(null), tBlur: u(null), tD: u(null), iP: u(new THREE.Matrix4()), focus: u(10), dof: u(0.3), exposure: u(1), bloom: u(0.2), thr: u(1), vig: u(0.2), sat: u(1), con: u(1), time: u(0), fade: u(0), tint: u(new THREE.Vector3(1, 1, 1)), res: u(new THREE.Vector2()) });

  constructor(private renderer: THREE.WebGLRenderer, private quality: Quality) {
    const s = quality === 0 ? 0 : 4;
    this.a = sceneTarget(s); this.b = sceneTarget(s);
    for (let i = 0; i < 6; i++) this.down.push(colorTarget());
    for (let i = 0; i < 5; i++) this.up.push(colorTarget());
  }
  resize(w: number, h: number) {
    this.w = w; this.h = h;
    this.a.setSize(w, h); this.b.setSize(w, h); this.merged.setSize(w, h);
    this.aoRT.setSize(Math.max(1, w >> 1), Math.max(1, h >> 1));
    let ww = w, hh = h;
    this.down.forEach((r, i) => { ww = Math.max(1, ww >> 1); hh = Math.max(1, hh >> 1); r.setSize(ww, hh); if (i < 5) this.up[i].setSize(ww, hh); });
  }
  /**
   * camA/camB null when that layer is not drawn. reveal 0..1 drives the radial hand-off from A to B.
   * focusDist is in A's units, or B's when only B is drawn.
   */
  render(camA: THREE.PerspectiveCamera | null, camB: THREE.PerspectiveCamera | null, reveal: number, look: Look, expA: number, expB: number, focusDist: number, time: number, fade: number) {
    const r = this.renderer;
    const domB = !camA || (camB !== null && reveal > 0.5);
    const cam = (domB ? camB : camA)!; const rt = domB ? this.b : this.a;
    const m = this.mergeMat.uniforms;
    if (this.quality > 0 && look.ao > 0) {
      const o = this.aoMat.uniforms;
      o.tD.value = rt.depthTexture; o.iP.value.copy(cam.projectionMatrixInverse); o.P.value.copy(cam.projectionMatrix);
      o.px.value.set(1 / this.w, 1 / this.h);
      runQuad(r, this.aoMat, this.aoRT);
      m.aoS.value = look.ao; m.tAO.value = this.aoRT.texture;
    } else m.aoS.value = 0;
    m.aoPx.value.set(2 / this.w, 2 / this.h); m.aoOnB.value = domB ? 1 : 0;
    m.hasA.value = camA ? 1 : 0; m.hasB.value = camB ? 1 : 0; m.expA.value = expA; m.expB.value = expB;
    m.tA.value = this.a.texture; m.tB.value = this.b.texture; m.tDA.value = this.a.depthTexture; m.tDB.value = this.b.depthTexture;
    if (camB) {
      m.iVPB.value.copy(camB.matrixWorld).multiply(camB.projectionMatrixInverse); m.camB.value.copy(camB.position);
      m.R.value = camA ? 9 * Math.pow(60, Math.max(0, reveal * 1.35 - 0.35)) * Math.min(1, 0.35 + reveal * 2) : 1e6;
      m.opacity.value = Math.min(1, reveal * 4);
    }
    runQuad(r, this.mergeMat, this.merged);

    let src: THREE.Texture = this.merged.texture; let w = this.w, h = this.h;
    for (const d of this.down) {
      this.downMat.uniforms.t.value = src; this.downMat.uniforms.px.value.set(1 / w, 1 / h);
      runQuad(r, this.downMat, d); src = d.texture; w = d.width; h = d.height;
    }
    for (let i = 4; i >= 0; i--) {
      const p = i === 4 ? this.down[5] : this.up[i + 1]; const s = this.upMat.uniforms;
      s.t.value = this.down[i].texture; s.tPrev.value = p.texture; s.px.value.set(1 / p.width, 1 / p.height); s.mixP.value = 0.62;
      runQuad(r, this.upMat, this.up[i]);
    }
    const f = this.finalMat.uniforms;
    f.t.value = this.merged.texture; f.tBloom.value = this.up[0].texture; f.tBlur.value = this.down[1].texture; f.tD.value = rt.depthTexture;
    f.iP.value.copy(cam.projectionMatrixInverse); f.focus.value = domB && camA ? focusDist * RATIO : focusDist;
    f.dof.value = look.dof; f.exposure.value = 1; f.bloom.value = look.bloom; f.thr.value = look.bloomThreshold; f.vig.value = look.vignette;
    f.sat.value = look.saturation; f.con.value = look.contrast; f.time.value = time; f.fade.value = fade;
    f.tint.value.set(...look.tint); f.res.value.set(this.w, this.h);
    runQuad(r, this.finalMat, null);
  }
}
