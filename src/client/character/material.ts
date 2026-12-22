import * as THREE from 'three';
import { extend } from '../engine/kit';

/** How far shading normals lean towards the body's up: flattens light and shade by about a third. */
const FLATTEN = 0.4;
export const GLOW_GAIN = 2.5;
/** Shadows on the body keep a quarter of the light, so a limb's shadow does not cut a hard stripe through the paint. */
const softShadows = THREE.ShaderChunk.lights_fragment_begin.replace(/\? (get(?:Point)?Shadow\(.*\)) : 1\.0/g, '? mix(.25, 1., $1) : 1.0');
export interface BodyMaterial extends THREE.MeshStandardMaterial { body: { up: THREE.IUniform<THREE.Vector3>; rim: THREE.IUniform<THREE.Vector4>; glow: THREE.IUniform<number> } }

/** Standard PBR (lights, shadows, fog, environment) with softened form shading, painted glow and an optional rim. */
export function bodyMaterial(map: THREE.Texture | null, color: THREE.ColorRepresentation = 0xffffff): BodyMaterial {
  const m = new THREE.MeshStandardMaterial({ map, color, roughness: 0.95, metalness: 0 }) as BodyMaterial;
  m.body = { up: { value: new THREE.Vector3(0, 1, 0) }, rim: { value: new THREE.Vector4(0, 0, 0, 0) }, glow: { value: 0 } };
  extend(m, 'zh-body', (s) => {
    s.uniforms.zhUp = m.body.up; s.uniforms.zhRim = m.body.rim; s.uniforms.zhGlow = m.body.glow;
    s.vertexShader = s.vertexShader.replace('void main() {', 'uniform vec3 zhUp; varying vec3 zhUpV;\nvoid main() {\n zhUpV = normalize((viewMatrix * vec4(zhUp, 0.)).xyz);');
    s.fragmentShader = s.fragmentShader.replace('void main() {', 'uniform vec4 zhRim; uniform float zhGlow; varying vec3 zhUpV;\nvoid main() {')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n vec3 zhN = normal; normal = normalize(mix(normal, normalize(zhUpV), ${FLATTEN.toFixed(2)}));`)
      .replace('#include <lights_fragment_begin>', softShadows)
      .replace('#include <emissivemap_fragment>', `totalEmissiveRadiance += diffuseColor.rgb * zhGlow;
        { float r = 1. - abs(dot(zhN, normalize(vViewPosition))); totalEmissiveRadiance += zhRim.rgb * (zhRim.a * r * r * r); }`);
  });
  return m;
}
export const roughnessFor = (gloss: number) => 0.95 + (0.08 - 0.95) * Math.min(1, Math.max(0, gloss));
export const glowFor = (glow: number) => { const g = Math.min(1, Math.max(0, glow)); return g * g * GLOW_GAIN; };

/** Outlines: a crisp hull behind the body plus an x-ray glow that shows through scenery. */
export function outlineMaterials() {
  const u = { uCol: { value: new THREE.Color(1, 1, 1) }, uA: { value: 1 }, uW: { value: 0.02 } };
  const vertexShader = `uniform float uW; varying vec3 n; varying vec3 v; void main(){ n=normalize(normalMatrix*normal); vec4 p=modelViewMatrix*vec4(position+normal*uW,1.); v=-p.xyz; gl_Position=projectionMatrix*p; }`;
  const o = { uniforms: u, vertexShader, transparent: true, depthWrite: false, toneMapped: false } as const;
  const hull = new THREE.ShaderMaterial({ ...o, side: THREE.BackSide, fragmentShader: 'uniform vec3 uCol; uniform float uA; varying vec3 n; varying vec3 v; void main(){ gl_FragColor=vec4(uCol*1.6,uA); }' });
  const xray = new THREE.ShaderMaterial({ ...o, depthTest: false, fragmentShader: 'uniform vec3 uCol; uniform float uA; varying vec3 n; varying vec3 v; void main(){ float r=1.-abs(dot(normalize(n),normalize(v))); gl_FragColor=vec4(uCol*1.6,uA*(.1+.9*smoothstep(.35,.95,r))*.85); }' });
  return { u, hull, xray };
}
