/** Shared GLSL. Prepend NOISE to any shader that needs it (all names are zh-prefixed to avoid clashes). */
export const NOISE = /* glsl */ `
#ifndef ZH_NOISE
#define ZH_NOISE
float zhHash(float n){ return fract(sin(n)*43758.5453123); }
float zhHash(vec2 p){ vec3 p3=fract(vec3(p.xyx)*.1031); p3+=dot(p3,p3.yzx+33.33); return fract((p3.x+p3.y)*p3.z); }
float zhHash(vec3 p){ p=fract(p*.1031); p+=dot(p,p.zyx+31.32); return fract((p.x+p.y)*p.z); }
vec2 zhHash2(vec2 p){ vec3 p3=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973)); p3+=dot(p3,p3.yzx+33.33); return fract((p3.xx+p3.yz)*p3.zy); }
vec3 zhHash3(vec3 p){ p=fract(p*vec3(.1031,.1030,.0973)); p+=dot(p,p.yxz+33.33); return fract((p.xxy+p.yxx)*p.zyx); }
// value noise 0..1
float zhNoise(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*f*(f*(f*6.-15.)+10.);
  return mix(mix(zhHash(i),zhHash(i+vec2(1,0)),f.x),mix(zhHash(i+vec2(0,1)),zhHash(i+vec2(1,1)),f.x),f.y); }
float zhNoise(vec3 p){ vec3 i=floor(p),f=fract(p); f=f*f*f*(f*(f*6.-15.)+10.);
  return mix(mix(mix(zhHash(i),zhHash(i+vec3(1,0,0)),f.x),mix(zhHash(i+vec3(0,1,0)),zhHash(i+vec3(1,1,0)),f.x),f.y),
             mix(mix(zhHash(i+vec3(0,0,1)),zhHash(i+vec3(1,0,1)),f.x),mix(zhHash(i+vec3(0,1,1)),zhHash(i+vec3(1,1,1)),f.x),f.y),f.z); }
float zhFbm(vec2 p){ float a=.5,s=0.; mat2 m=mat2(1.6,1.2,-1.2,1.6); for(int i=0;i<5;i++){ s+=a*zhNoise(p); p=m*p+7.3; a*=.5; } return s; }
float zhFbm(vec3 p){ float a=.5,s=0.; for(int i=0;i<5;i++){ s+=a*zhNoise(p); p=p*2.02+7.3; a*=.5; } return s; }
// tileable variants: per = integer period in cells
float zhNoiseT(vec2 p, float per){ vec2 i=floor(p),f=fract(p); f=f*f*f*(f*(f*6.-15.)+10.); vec2 a=mod(i,per),b=mod(i+1.,per);
  return mix(mix(zhHash(a),zhHash(vec2(b.x,a.y)),f.x),mix(zhHash(vec2(a.x,b.y)),zhHash(b),f.x),f.y); }
float zhFbmT(vec2 uv, float per){ float a=.5,s=0.; for(int i=0;i<6;i++){ s+=a*zhNoiseT(uv*per+float(i)*per*0.0,per); per*=2.; a*=.5; } return s; }
// voronoi: x = F1, y = F2, z = cell id hash. tileable when per > 0
vec3 zhVoronoi(vec2 p, float per){ vec2 n=floor(p),f=fract(p); float d1=8.,d2=8.,id=0.;
  for(int j=-1;j<=1;j++)for(int i=-1;i<=1;i++){ vec2 g=vec2(i,j); vec2 c=n+g; if(per>0.) c=mod(c,per); vec2 r=g+zhHash2(c)-f; float d=dot(r,r);
    if(d<d1){d2=d1;d1=d;id=zhHash(c+17.);} else if(d<d2) d2=d; }
  return vec3(sqrt(d1),sqrt(d2),id); }
#endif
`;
