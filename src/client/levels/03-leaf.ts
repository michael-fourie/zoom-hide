import * as THREE from 'three';
import type { LevelFactory } from '../engine/types';
import { bakeTexture, clamp, fbm3, extend, makeEnv, makeSun, terrainGeometry } from '../engine/kit';
import { LEAF_ANCHOR, SUN, buildLeaf } from './lib/macro-leafscene';
import { bladeGeometry, halfW, leafH, zc } from './lib/macro-leaf';
import { bakeGrain } from './lib/macro-mat';

const level: LevelFactory = (ctx) => {
  const scene = new THREE.Scene(); const { renderer: r, q } = ctx;
  scene.environment = makeEnv(r, { top: 0xcfdcdc, horizon: 0x9fb37c, bottom: 0x1c2a0c, intensity: 0.4, lights: [
    { dir: SUN, color: 0xfff1d0, size: 0.16, intensity: 22 }, { dir: [0.75, 0.75, 0.4], color: 0xe6efec, size: 0.55, intensity: 1.7 }, { dir: [0.1, 0.9, 0.9], color: 0xf2f6f2, size: 0.3, intensity: 2.2 }] });
  scene.environmentIntensity = 0.7; const haze = new THREE.Color(0.02, 0.042, 0.011); scene.background = haze; scene.fog = new THREE.FogExp2(haze, 0.012);
  const sun = makeSun(SUN, 0xffe4b6, 4.6, q(1024, 2048, 2048), 14); sun.shadow.radius = 4; scene.add(sun);
  const grain = bakeGrain(r, q(256, 512, 512));
  const leaf = buildLeaf(ctx, grain, 1, q(1024, 2048, 2048), { off: new THREE.Vector3(), scale: 1 }); scene.add(leaf.root);

  // Moss far below, already out of focus: soft stars of shoots, dark gaps and a few bokeh glints, baked blurred.
  const blur = bakeTexture(r, { size: q(512, 1024, 1024), frag: `
    vec4 star(vec2 uv,float per,float seed,float R){ vec2 p=uv*per+seed,n=floor(p),f=fract(p); vec4 o=vec4(0.); for(int j=-1;j<=1;j++)for(int i=-1;i<=1;i++){ vec2 g=vec2(i,j),c=mod(n+g,per); vec2 h=zhHash2(c+seed*7.); vec2 d=g+h-f; float l=length(d)/R; if(l>1.) continue; float k=floor(6.+4.*h.x),a=atan(d.y,d.x)+h.y*6.28; float e=.5+.5*cos(a*k+sin(a*2.+h.x*9.)*.9); float m=smoothstep(1.,.35,l+(1.-e)*.42*smoothstep(.1,.5,l)); if(m>o.a) o=vec4(h.x,mix(e,1.,smoothstep(.35,0.,l)),1.-l,m); } return o; }
    vec4 bake(vec2 uv){ vec3 c=vec3(.004,.008,.002)*(1.+zhFbmT(uv,8.)); float big=zhFbmT(uv,3.);
      for(int k=0;k<4;k++){ float t=float(k)/3.; vec4 s=star(uv,11.+float(3-k)*2.,float(k)*3.+1.,.95); vec3 g=mix(vec3(.02,.05,.006),vec3(.16,.29,.03),smoothstep(.3,.68,big+.3*(s.r-.5)))*(.2+.9*t); g=mix(g,g*vec3(1.7,1.1,.6),step(.8,s.r)); c=mix(c,g*(.35+.75*s.g)*(.45+.8*s.b),s.a*.94); }
      vec3 b=zhVoronoi(uv*13.+.3,13.); float bk=smoothstep(.2,.17,b.x)*step(.86,b.z)*smoothstep(.42,.6,big); c+=vec3(.22,.26,.10)*bk; return vec4(sqrt(c),1.); }` });
  const gy = (x: number, z: number) => -9.5 + 6.5 * fbm3(x * 0.06 + 4, 1, z * 0.06, 3);
  const floorMat = new THREE.MeshStandardMaterial({ roughness: 1, map: blur, envMapIntensity: 0.9 });
  extend(floorMat, 'blurfloor', (s) => { s.fragmentShader = s.fragmentShader.replace('#include <map_fragment>', `vec2 zu=vMapUv; float zb=log2(float(textureSize(map,0).x)/256.); vec3 za=textureLod(map,zu,2.1+zb).rgb,zc=textureLod(map,zu.yx*.43+.2,2.6+zb).rgb,zd=textureLod(map,zu*.11,2.+zb).rgb; diffuseColor.rgb*=za*za*(.25+zc*1.9)*smoothstep(.05,.42,zd.g)*vec3(.8,1.,.9)*(.95+.35*smoothstep(3.,15.,length(vMapUv*40./4.2)));`); });
  const fg = terrainGeometry(2, 120, () => 0); { const p = fg.attributes.position, w = (t: number) => t * 55 + Math.sign(t) * 260 * Math.abs(t) ** 4; for (let i = 0; i < p.count; i++) { const x = w(p.getX(i)), z = w(p.getZ(i)); p.setXYZ(i, x, gy(x, z), z); (fg.attributes.uv as THREE.BufferAttribute).setXY(i, x / 40, z / 40); } fg.computeVertexNormals(); }
  const floor = new THREE.Mesh(fg, floorMat); scene.add(floor);

  const proxy = new THREE.Mesh(bladeGeometry(120, 30), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })); proxy.visible = false; scene.add(proxy);
  const smooth = (x: number, z: number) => { const s = z < zc(x) ? -1 : 1, w = halfW(clamp(x, -9.6, 9.6), s, 0); const cz = zc(x) + clamp(z - zc(x), -w, w); return leafH(clamp(x, -9.8, 9.8), cz); };
  return {
    scene, sun, anchor: LEAF_ANCHOR.clone(), heightAt: smooth, pickables: [proxy, leaf.soft, leaf.lady, ...leaf.proxies],
    look: { ao: 0.75, dof: 0.75, bloom: 0.3, bloomThreshold: 1.3, vignette: 0.35, contrast: 1.1 },
  };
};
export default level;
