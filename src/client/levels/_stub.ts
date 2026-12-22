import * as THREE from 'three';
import type { LevelFactory } from '../engine/types';
import { bakePBR, makeEnv, makeSun, pbrMaterial, terrainGeometry, fbm3 } from '../engine/kit';

/** Temporary placeholder used until a level is built. */
export const stub = (hue: number, last = false): LevelFactory => (ctx) => {
  const scene = new THREE.Scene();
  scene.environment = makeEnv(ctx.renderer, { top: 0x88aaff, horizon: 0xffffff, bottom: 0x443322, intensity: 0.6 });
  scene.background = new THREE.Color().setHSL(hue, 0.3, 0.2);
  scene.fog = new THREE.FogExp2(new THREE.Color().setHSL(hue, 0.3, 0.2), 0.012);
  const h = (x: number, z: number) => fbm3(x * 0.3, 0, z * 0.3) * 2 - 1;
  const c = new THREE.Color().setHSL(hue, 0.6, 0.35);
  const maps = bakePBR(ctx.renderer, { size: 512, repeat: [6, 6], frag: `void surface(vec2 uv,out vec3 a,out float h,out float r,out float o){ h=zhFbmT(uv,6.); vec3 v=zhVoronoi(uv*12.,12.); a=mix(vec3(${c.r},${c.g},${c.b}),vec3(.8),v.x*.5)*(.5+h); r=.4+.5*h; o=.5+.5*h; }` });
  const ground = new THREE.Mesh(terrainGeometry(80, 160, h), pbrMaterial(maps)); ground.receiveShadow = true; scene.add(ground);
  for (let i = 0; i < 40; i++) {
    const m = new THREE.Mesh(new THREE.IcosahedronGeometry(0.3 + ctx.rng(), 3), pbrMaterial(maps)); const x = ctx.rng() * 18 - 9, z = ctx.rng() * 18 - 9;
    m.position.set(x, h(x, z), z); m.castShadow = m.receiveShadow = true; scene.add(m);
  }
  const sun = makeSun([1, 1.4, 0.6], 0xfff0dd, 3, 1024); scene.add(sun);
  return { scene, anchor: last ? null : new THREE.Vector3(2, h(2, 1), 1), heightAt: h, pickables: scene.children.filter((o) => (o as THREE.Mesh).isMesh), sun };
};
