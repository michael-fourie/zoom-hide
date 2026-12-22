import * as THREE from 'three';
import type { LevelFactory } from '../engine/types';
import { clamp, makeEnv, makeSun } from '../engine/kit';
import { LEAF_ANCHOR, SUN, buildLeaf } from './lib/macro-leafscene';
import { bladeGeometry, halfW, leafH, zc } from './lib/macro-leaf';
import { bakeGrain } from './lib/macro-mat';

const level: LevelFactory = (ctx) => {
  const scene = new THREE.Scene(); const { renderer: r, q } = ctx;
  scene.environment = makeEnv(r, { top: 0xcfdcdc, horizon: 0x9fb37c, bottom: 0x1c2a0c, intensity: 0.4, lights: [
    { dir: SUN, color: 0xfff1d0, size: 0.16, intensity: 22 }, { dir: [0.75, 0.75, 0.4], color: 0xe6efec, size: 0.55, intensity: 1.7 }, { dir: [0.1, 0.9, 0.9], color: 0xf2f6f2, size: 0.3, intensity: 2.2 }] });
  scene.environmentIntensity = 0.7; // no ground, sky or fog: the leaf lies in level 2's moss
  const sun = makeSun(SUN, 0xffe4b6, 4.6, q(1024, 2048, 2048), 14); sun.shadow.radius = 4; scene.add(sun);
  const grain = bakeGrain(r, q(256, 512, 512));
  const leaf = buildLeaf(ctx, grain, q(1024, 2048, 2048)); scene.add(leaf.root);

  const proxy = new THREE.Mesh(bladeGeometry(120, 30), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })); proxy.visible = false; scene.add(proxy);
  const smooth = (x: number, z: number) => { const s = z < zc(x) ? -1 : 1, w = halfW(clamp(x, -9.6, 9.6), s, 0); const cz = zc(x) + clamp(z - zc(x), -w, w); return leafH(clamp(x, -9.8, 9.8), cz); };
  return {
    scene, sun, anchor: LEAF_ANCHOR.clone(), heightAt: smooth, pickables: [proxy, leaf.soft, leaf.lady, ...leaf.proxies],
    look: { contrast: 1.1 }, cutout: true, rim: { inner: 40, outer: 60 },
  };
};
export default level;
