import * as THREE from 'three';
import { bakeTexture, clamp, extend, fbm3, smoothstep } from '../../engine/kit';
import { NOISE } from '../../engine/glsl';
import { cells } from './macro-geo';
import { SLOPE, VORB, bakeSlope } from './macro-mat';

/** Direction of the trunk in the ground plane. */
export const AXIS = -0.42;
const CA = Math.cos(AXIS), SA = Math.sin(AXIS), R = 17;
export const along = (x: number, z: number) => x * CA + z * SA;
export const across = (x: number, z: number) => -x * SA + z * CA;
export const LOG_ANCHOR = { x: 2.6, z: 1.8 };
/** Moss cushions: x, z, radius, height. */
export const CUSHIONS: [number, number, number, number][] = [
  [2.7, 1.9, 3.5, 0.75], [7.9, -0.4, 2.6, 0.8], [-5.2, 1.3, 2.3, 0.95], [-7.9, 6.6, 3.0, 0.9], [-2.4, 5.4, 2.4, 0.7], [2.9, -8.6, 2.7, 0.8], [-9.6, -3.2, 2.4, 0.8], [5.6, 10.4, 2.8, 0.9], [-3.9, -8.9, 2.2, 0.7], [10.8, 5.0, 2.4, 0.8], [9.4, -7.6, 2.4, 0.7],
];
/** Spots where the bark is planed down so a landmark sits properly: x, z, radius. */
export const FLATS: [number, number, number][] = [[-0.9, -2.0, 2.1], [0.4, -6.4, 2.0], [-5, -4, 1.9], [4.4, -5.3, 1.1], [-9, 3.9, 1.1]];
export interface Ground { y: number; moss: number; cav: number; id: number; floor: number }
export function ground(x: number, z: number): Ground {
  const a = along(x, z), c = across(x, z), ac = Math.abs(c); const d0 = Math.hypot(x, z);
  const cyl = Math.sqrt(R * R - Math.min(ac, R * 0.97) ** 2) - R; const floor = smoothstep(R * 0.9, R * 1.0, ac);
  let y = cyl; if (floor > 0) y = y * (1 - floor) + (-16 + 4.5 * fbm3(x * 0.09, 7, z * 0.09, 3)) * floor;
  const wx = fbm3(x * 0.33, 1, z * 0.33, 3) - 0.45, wz = fbm3(x * 0.3, 9, z * 0.3, 3) - 0.45;
  const a1 = a + wx * 2.4, c1 = c + wz * 2.2; const [b1, id] = cells(a1 * 0.2, c1 * 0.62, 3); const [b2] = cells(a1 * 0.75 + 4, c1 * 2.0, 8);
  const plate = smoothstep(0.015, 0.24, b1), sub = smoothstep(0, 0.22, b2);
  const da = Math.hypot(x - LOG_ANCHOR.x, z - LOG_ANCHOR.z);
  // moss
  const wob = (fbm3(x * 0.8, 4, z * 0.8, 3) - 0.45) * 0.75; let dome = 0, moss = 0;
  for (const [cx, cz, r, h] of CUSHIONS) { const d = Math.hypot(x - cx, z - cz) / r + wob; if (d < 1.1) { dome = Math.max(dome, h * Math.sqrt(Math.max(0, 1 - d * d))); moss = Math.max(moss, smoothstep(1.02, 0.86, d)); } }
  if (d0 > 11) { const n = fbm3(x * 0.16, 12, z * 0.16, 3), k = smoothstep(11, 15, d0); const m = smoothstep(0.42, 0.5, n) * k; moss = Math.max(moss, m); dome = Math.max(dome, m * (0.4 + 2.2 * (n - 0.42))); }
  const thin = smoothstep(0.57, 0.63, fbm3(x * 0.42 + 9, 2, z * 0.42, 3) + 0.08 * (1 - plate)); moss = Math.max(moss, thin * 0.95); dome = Math.max(dome, thin * 0.16);
  if (floor > 0.3) moss = Math.max(moss, floor * 0.7);
  const bark = 0.72 * plate + (id - 0.5) * 0.34 * plate + 0.17 * sub * plate + 0.28 * (fbm3(x * 1.1, 6, z * 1.1, 3) - 0.45) - 0.75;
  const k = moss * (1 - 0.35 * smoothstep(0, 0.3, dome)); y += bark * (1 - 0.55 * smoothstep(13, 22, d0)) * (1 - 0.9 * smoothstep(12.5, 16, ac)) * (1 - 0.55 * k - 0.3 * smoothstep(3.2, 1, da)) + dome + moss * 0.12 * fbm3(x * 1.7, 3, z * 1.7, 2);
  if (da < 3) y += (cyl + 0.52 - y) * smoothstep(3, 0.8, da) * 0.9;
  for (const [fx, fz, fr] of FLATS) { const w = smoothstep(fr, fr * 0.45, Math.hypot(x - fx, z - fz)); if (w > 0) { y += (cyl + 0.06 + 0.12 * (y - cyl) - y) * w * 0.85; moss *= 1 - w; } }
  return { y, moss, cav: Math.min(plate, 0.45 + 0.55 * sub), id, floor };
}

/** Trunk surface: vertex colour carries moss, cavity and plate tint into the shader. */
export function logGeometry(grid: { n: number; ext: number; h: Float32Array }, outer: number): THREE.BufferGeometry {
  const n = grid.n + outer * 2, m = n + 1; const pos = new Float32Array(m * m * 3), col = new Float32Array(m * m * 3); const cx = (i: number) => { const k = i - outer; if (k >= 0 && k <= grid.n) return (k / grid.n * 2 - 1) * grid.ext; const e = k < 0 ? -k : k - grid.n; const g = grid.ext + (grid.ext * 2 / grid.n) * e + 118 * Math.pow(e / outer, 3.2); return k < 0 ? -g : g; };
  for (let j = 0; j < m; j++) for (let i = 0; i < m; i++) { const x = cx(i), z = cx(j), q = (j * m + i) * 3; const g = ground(x, z); pos[q] = x; pos[q + 1] = g.y; pos[q + 2] = z; col[q] = g.moss + 2 * g.floor; col[q + 1] = g.cav; col[q + 2] = g.id; }
  const ix: number[] = []; for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const a = j * m + i; ix.push(a, a + m, a + 1, a + 1, a + m, a + m + 1); }
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('color', new THREE.BufferAttribute(col, 3)); geo.setIndex(ix); geo.computeVertexNormals(); return geo;
}

export function logMaterial(r: THREE.WebGLRenderer, size: number): THREE.MeshStandardMaterial {
  const B = `${VORB}
        // layered bark: long fibres, lifted scales, cross cracks
    vec4 bk(vec2 uv){ vec2 w=.05*vec2(zhNoiseT(uv*6.,6.),zhNoiseT(uv*6.+2.,6.)); vec2 q=uv+w; float fib=zhNoiseT(q*vec2(8.,64.),64.)*.6+zhNoiseT(q*vec2(16.,128.),128.)*.4;
      vec2 s1=vec2(q.x*4.,q.y*12.); vec3 a=vorB(s1*vec2(1.,.3333)*1.,4.); vec3 b=vorB(q*vec2(24.,24.),24.); vec3 c=vorB(q*9.+w*8.,9.);
      float sc=smoothstep(0.,.14,a.x),sd=smoothstep(0.,.12,b.x),se=smoothstep(0.,.1,c.x); float lum=zhFbmT(uv+.2,5.);
      float h=.42*sc+.30*se*(.5+c.y)+.16*sd*(.6+.5*b.y)+.16*fib+.16*lum; return vec4(h,min(sc,min(.35+.65*sd,.2+.8*se)),fib,c.y); }`;
  const map = bakeTexture(r, { size, frag: `${B} vec4 bake(vec2 uv){ vec4 k=bk(uv); float n=zhFbmT(uv,6.),n2=zhFbmT(uv+.5,22.); vec3 c=mix(vec3(.125,.052,.026),vec3(.235,.115,.062),k.z*.6+n*.5-.1); c=mix(c,vec3(.29,.235,.185),smoothstep(.45,.85,k.w*.6+n*.55)*.75); c=mix(c,vec3(.30,.115,.045),smoothstep(.62,.9,n2+.25*k.w)*.6);
    c*=.32+.68*k.y; c*=.6+.75*n2; vec3 v=vorB(uv*44.,44.); c=mix(c,vec3(.40,.44,.33),smoothstep(.2,.1,v.z)*step(.86,v.y)*k.y*.8); return vec4(sqrt(max(c,0.)),k.x); }` });
  const slope = bakeSlope(r, { size: [size, size], world: [4, 4], G: 4, frag: `${B} float hgt(vec2 uv){ return bk(uv).x*.24; } vec2 aux(vec2 uv){ vec4 k=bk(uv); return vec2(.62+.3*k.z,k.y); }` });
  const m = new THREE.MeshStandardMaterial({ roughness: 0.9, vertexColors: true });
  extend(m, 'log', (s) => {
    s.uniforms.tB = { value: map }; s.uniforms.tL = { value: slope };
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 zP,zN,zX,zY,zZ;').replace('#include <project_vertex>', `#include <project_vertex>
      zP=vec3(dot(position.xz,vec2(${CA.toFixed(5)},${SA.toFixed(5)})),position.y,dot(position.xz,vec2(${(-SA).toFixed(5)},${CA.toFixed(5)}))); zN=normal; zX=normalize(normalMatrix*vec3(${CA.toFixed(5)},0.,${SA.toFixed(5)})); zZ=normalize(normalMatrix*vec3(${(-SA).toFixed(5)},0.,${CA.toFixed(5)})); zY=normalize(normalMatrix*vec3(0.,1.,0.));`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 zP,zN,zX,zY,zZ; uniform sampler2D tB,tL;${NOISE}${SLOPE}`)
      .replace('#include <color_fragment>', `vec3 nn=normalize(zN); float wall=smoothstep(.45,.8,abs(nn.z)); vec2 U1=zP.xz*.25,U2=vec2(zP.x,zP.y*1.0)*.25+.37;
        vec4 b0=mix(texture2D(tB,U1),texture2D(tB,U2),wall),b1=texture2D(tB,mat2(.92,.39,-.39,.92)*zP.xz*.71+.2); vec3 bc=b0.rgb*b0.rgb; vec3 bf=b1.rgb*b1.rgb; bc*=.45+3.2*dot(bf,vec3(.3333));
        vec4 l0=mix(texture2D(tL,U1),texture2D(tL,U2),wall),l1=texture2D(tL,mat2(.92,.39,-.39,.92)*zP.xz*.71+.2);
        float ms=clamp(vColor.r+(b0.a-.5)*.5*step(.02,vColor.r)*step(vColor.r,.98),0.,1.); ms=smoothstep(.25,.6,ms); float cv=vColor.g;
        bc*=1.3*mix(.14,1.,smoothstep(0.,.75,cv)); bc*=mix(vec3(.85,.8,.8),vec3(1.2,1.15,1.1),vColor.b); bc=mix(bc,bc*vec3(.75,1.25,.55)+vec3(.008,.02,.002),smoothstep(.75,.35,cv)*.6);
        vec3 mc=mix(vec3(.016,.03,.005),vec3(.05,.085,.012),b1.a*b1.a)*(.5+b0.a); mc*=.55+1.1*texture2D(tB,zP.xz*.045,2.).a; mc*=mix(1.,.5,smoothstep(12.,14.5,length(zP.xz))); float fl=smoothstep(1.1,2.4,vColor.r); vec3 fa=texture2D(tB,zP.xz*.021,4.5).rgb,fb=texture2D(tB,zP.zx*.06+.3,3.5).rgb; diffuseColor.rgb=mix(mix(bc,mc,ms),mix(vec3(.013,.021,.005),vec3(.070,.076,.018),smoothstep(.35,.75,fa.r+fb.g*.6)),fl); if(fl>.01){ for(int i=0;i<2;i++){ vec3 v=zhVoronoi(zP.xz*(.16+.13*float(i))+float(i)*7.,0.); vec3 k=v.z>.86?vec3(.12,.055,.014):v.z>.35?vec3(.055,.070,.016):vec3(.009,.013,.004); diffuseColor.rgb=mix(diffuseColor.rgb,k,fl*.7*smoothstep(.52,.05,v.x+.35*(fa.g-.4))); } }`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=mix(l0.b*1.1,1.,ms);')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        { vec2 g=zhSl(l0,4.)*.9,h=zhSl(l1,4.)*.6; vec3 gg=zX*(g.x+h.x)+mix(zZ,zY,wall)*g.y+zZ*h.y; gg*=mix(1.,.22,ms)*(1.-smoothstep(1.1,2.,vColor.r)); normal=normalize(normal-(gg-normal*dot(gg,normal))); }`);
  });
  return m;
}

/** Lichen rosettes draped over the bark. Atlas: left = grey-green shield lichen, right = orange sunburst. */
export function lichenMesh(r: THREE.WebGLRenderer, size: number, list: { x: number; z: number; r: number; kind: 0 | 1; rot: number }[], at: (x: number, z: number) => number, seg: number): THREE.Mesh {
  const F = `${VORB}
    // x height, y mask, z lobe id, w radius
    vec4 li(vec2 uv){ float k=step(.5,uv.x); vec2 p=vec2(fract(uv.x*2.),uv.y)*2.-1.; float l=length(p),a=atan(p.y,p.x)/6.28318; vec2 w=vec2(zhFbm(p*4.+k*9.),zhFbm(p*4.+20.+k*9.))-.48;
      float N=k>.5?16.:22.; vec3 v=vorB(vec2(a*N+N+w.x*1.6,log(l+.12)*(k>.5?5.2:6.4)+w.y*1.6),0.); vec3 u=vorB(p*(k>.5?15.:11.)+w*2.5,0.); float R=.80+.13*zhNoise(vec2(cos(a*6.28318),sin(a*6.28318))*2.2+k*5.);
      float edge=R-l+.16*smoothstep(0.,.35,v.x)-.10; float lobes=smoothstep(.0,.26,v.x); float mid=smoothstep(.62,.2,l); float wr=smoothstep(0.,.2,u.x);
      float h=mix(lobes*(.7+.3*v.y),wr*(.55+.5*u.y),mid); return vec4(h,smoothstep(-.012,.012,edge)*step(.05,max(lobes,mid)+.2),mix(v.y,u.y,mid),l); }`;
  const map = bakeTexture(r, { size: [size, size / 2], repeat: false, frag: `${F} vec4 bake(vec2 uv){ vec4 k=li(uv); float o=step(.5,uv.x); vec2 p=vec2(fract(uv.x*2.),uv.y)*2.-1.; float n=zhFbm(p*14.);
      vec3 g=mix(vec3(.13,.17,.10),vec3(.33,.39,.27),k.x*.8+.3*n); g=mix(g,vec3(.44,.50,.36),smoothstep(.55,.85,k.w)*.5); vec3 q=vorB(p*9.+3.,0.); g=mix(g,vec3(.17,.075,.035)*(.7+n),smoothstep(.26,.2,q.z)*step(.66,q.y)*step(k.w,.62));
      vec3 y=mix(vec3(.42,.13,.008),vec3(.80,.36,.02),k.x*.7+.35*n); vec3 q2=vorB(p*13.,0.); float cu=step(.5,q2.y)*step(k.w,.6); y=mix(y,vec3(.88,.46,.04),smoothstep(.36,.3,q2.z)*cu); y=mix(y,vec3(.60,.17,.008),smoothstep(.27,.2,q2.z)*cu);
      vec3 c=mix(g,y,o)*(.52+.55*smoothstep(0.,.5,k.x)); return vec4(sqrt(c),k.y); }` });
  const slope = bakeSlope(r, { size: [size, size / 2], world: [4, 2], G: 4, repeat: false, frag: `${F} float hgt(vec2 uv){ return li(uv).x*.05; } vec2 aux(vec2 uv){ return vec2(.7,1.); }` });
  const pos: number[] = [], uv: number[] = [], ix: number[] = [];
  for (const d of list) { const b = pos.length / 3; const c = Math.cos(d.rot), s = Math.sin(d.rot);
    for (let j = 0; j <= seg; j++) for (let i = 0; i <= seg; i++) { const u = i / seg * 2 - 1, v = j / seg * 2 - 1, x = d.x + u * d.r, z = d.z + v * d.r; const l = Math.hypot(u, v); pos.push(x, at(x, z) + 0.045 * (1 - 0.6 * clamp(l, 0, 1)) + 0.012, z); const p = (u * c - v * s) * 0.985, q = (u * s + v * c) * 0.985; uv.push((clamp(p * 0.5 + 0.5, 0.004, 0.996) + d.kind) / 2, q * 0.5 + 0.5); }
    for (let j = 0; j < seg; j++) for (let i = 0; i < seg; i++) { const mu = (i + 0.5) / seg * 2 - 1, mv = (j + 0.5) / seg * 2 - 1; if (Math.hypot(mu, mv) > 1.08) continue; const a = b + j * (seg + 1) + i; ix.push(a, a + seg + 1, a + 1, a + 1, a + seg + 1, a + seg + 2); } }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(ix); g.computeVertexNormals();
  const m = new THREE.MeshStandardMaterial({ roughness: 0.85, map, alphaTest: 0.5, alphaToCoverage: true });
  extend(m, 'lichen', (s) => {
    s.uniforms.tL = { value: slope }; s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 zX,zZ;').replace('#include <project_vertex>', '#include <project_vertex>\n zX=normalize(normalMatrix*vec3(1.,0.,0.)); zZ=normalize(normalMatrix*vec3(0.,0.,1.));');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 zX,zZ; uniform sampler2D tL;${SLOPE}`).replace('#include <map_fragment>', 'vec4 zt=texture2D(map,vMapUv); diffuseColor=vec4(zt.rgb*zt.rgb,zt.a);')
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n normal=zhBend(normal,zhSl(texture2D(tL,vMapUv),4.)*.9,zX,zZ);');
  });
  return new THREE.Mesh(g, m);
}
