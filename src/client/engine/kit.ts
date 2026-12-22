import * as THREE from 'three';
import { NOISE } from './glsl';

/* ---------- deterministic randomness & CPU noise ---------- */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function ihash(x: number, y: number, z: number): number {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 2147483647 - 1640531527);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
const fade = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
/** Smooth value noise in 0..1, identical on every device. */
export function noise3(x: number, y: number, z = 0): number {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const u = fade(x - xi), v = fade(y - yi), w = fade(z - zi);
  const l = (a: number, b: number, t: number) => a + (b - a) * t;
  const c = (i: number, j: number, k: number) => ihash(xi + i, yi + j, zi + k);
  return l(
    l(l(c(0, 0, 0), c(1, 0, 0), u), l(c(0, 1, 0), c(1, 1, 0), u), v),
    l(l(c(0, 0, 1), c(1, 0, 1), u), l(c(0, 1, 1), c(1, 1, 1), u), v), w);
}
export function fbm3(x: number, y: number, z = 0, oct = 5): number {
  let s = 0, a = 0.5;
  for (let i = 0; i < oct; i++) { s += a * noise3(x, y, z); x = x * 2.03 + 11.7; y = y * 2.03 + 5.1; z = z * 2.03 + 3.3; a *= 0.5; }
  return s;
}
export const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const smoothstep = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

/* ---------- GPU texture baking ---------- */
const quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
const quadGeo = new THREE.PlaneGeometry(2, 2);
export function runQuad(renderer: THREE.WebGLRenderer, mat: THREE.Material, target: THREE.WebGLRenderTarget | null) {
  const scene = new THREE.Scene();
  const mesh = new THREE.Mesh(quadGeo, mat);
  mesh.frustumCulled = false;
  scene.add(mesh);
  const prev = renderer.getRenderTarget();
  renderer.setRenderTarget(target);
  renderer.render(scene, quadCam);
  renderer.setRenderTarget(prev);
}
export interface BakeOpts {
  size: number | [number, number];
  /** Must define `vec4 bake(vec2 uv)`. NOISE is already included. Output is stored linearly. */
  frag: string;
  uniforms?: Record<string, THREE.IUniform>;
  float?: boolean; // half float storage
  repeat?: [number, number] | false; // false = clamp
}
export function bakeTexture(renderer: THREE.WebGLRenderer, o: BakeOpts): THREE.Texture {
  const [w, h] = Array.isArray(o.size) ? o.size : [o.size, o.size];
  const rt = new THREE.WebGLRenderTarget(w, h, {
    type: o.float ? THREE.HalfFloatType : THREE.UnsignedByteType,
    depthBuffer: false, generateMipmaps: true,
    minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter,
    wrapS: o.repeat === false ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping,
    wrapT: o.repeat === false ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping,
    anisotropy: Math.min(8, renderer.capabilities.getMaxAnisotropy()),
  });
  const mat = new THREE.ShaderMaterial({
    uniforms: o.uniforms ?? {}, depthTest: false, depthWrite: false,
    vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }',
    fragmentShader: `precision highp float; varying vec2 vUv;\n${NOISE}\n${o.frag}\nvoid main(){ gl_FragColor=bake(vUv); }`,
  });
  runQuad(renderer, mat, rt);
  mat.dispose();
  if (o.repeat) rt.texture.repeat.set(o.repeat[0], o.repeat[1]);
  return rt.texture;
}
export interface PbrMaps { map: THREE.Texture; normalMap: THREE.Texture; roughnessMap: THREE.Texture; aoMap: THREE.Texture; heightMap: THREE.Texture }
/**
 * Bakes a matching PBR set. `frag` must define
 *   void surface(vec2 uv, out vec3 albedo, out float height, out float rough, out float ao)
 * with LINEAR albedo, everything 0..1 and tileable (use the zh*T helpers). roughnessMap === aoMap (R=ao, G=rough).
 */
export function bakePBR(renderer: THREE.WebGLRenderer, o: { size: number; frag: string; normalStrength?: number; repeat?: [number, number] | false; uniforms?: Record<string, THREE.IUniform> }): PbrMaps {
  const call = 'vec3 a; float h; float r; float o;';
  const mk = (body: string, float = false) => bakeTexture(renderer, { size: o.size, repeat: o.repeat, uniforms: o.uniforms, float, frag: `${o.frag}\nvec4 bake(vec2 uv){ ${call} ${body} }` });
  const map = mk('surface(uv,a,h,r,o); return vec4(sqrt(max(a,0.)),1.);'); // gamma 2 for precision
  const heightMap = mk('surface(uv,a,h,r,o); return vec4(h,h,h,1.);', true);
  const roughnessMap = mk('surface(uv,a,h,r,o); return vec4(o,r,0.,1.);');
  const s = (o.normalStrength ?? 4).toFixed(3);
  const e = (1 / o.size).toFixed(7);
  const normalMap = bakeTexture(renderer, {
    size: o.size, repeat: o.repeat, uniforms: { tH: { value: heightMap } },
    frag: `uniform sampler2D tH; vec4 bake(vec2 uv){ float e=${e};
      float x=textureLod(tH,uv+vec2(e,0),0.).r-textureLod(tH,uv-vec2(e,0),0.).r;
      float y=textureLod(tH,uv+vec2(0,e),0.).r-textureLod(tH,uv-vec2(0,e),0.).r;
      vec3 n=normalize(vec3(-x*${s}/(e*512.),-y*${s}/(e*512.),1.)); return vec4(n*.5+.5,1.); }`,
  });
  // The gamma-2 map is close enough to sRGB for three to decode it.
  map.colorSpace = THREE.NoColorSpace;
  return { map, normalMap, roughnessMap, aoMap: roughnessMap, heightMap };
}
/** Makes a standard material read `map` as gamma-2 (what bakePBR writes). */
export function pbrMaterial(maps: PbrMaps, p: THREE.MeshStandardMaterialParameters = {}): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ map: maps.map, normalMap: maps.normalMap, roughnessMap: maps.roughnessMap, aoMap: maps.aoMap, roughness: 1, metalness: 0, ...p });
  gammaMap(m);
  return m;
}
export function gammaMap(m: THREE.Material) {
  extend(m, 'gamma2', (s) => {
    s.fragmentShader = s.fragmentShader.replace('#include <map_fragment>',
      '#ifdef USE_MAP\n vec4 zhT=texture2D(map,vMapUv); diffuseColor*=vec4(zhT.rgb*zhT.rgb,zhT.a);\n#endif');
  });
}
/** Chainable onBeforeCompile. `key` must be unique per distinct patch so programs cache correctly. */
export function extend(m: THREE.Material, key: string, patch: (s: THREE.WebGLProgramParametersWithUniforms) => void) {
  const prev = m.onBeforeCompile;
  const prevKey = m.customProgramCacheKey();
  m.onBeforeCompile = (s, r) => { prev.call(m, s, r); patch(s); };
  m.customProgramCacheKey = () => `${prevKey}|${key}`;
}

/* ---------- environment lighting ---------- */
export interface EnvOpts {
  top: THREE.ColorRepresentation; horizon: THREE.ColorRepresentation; bottom: THREE.ColorRepresentation;
  intensity?: number;
  /** Bright soft discs: direction, colour, angular size (0..1), intensity. */
  lights?: { dir: [number, number, number]; color: THREE.ColorRepresentation; size: number; intensity: number }[];
}
/** Procedural gradient sky with soft lights, prefiltered for PBR reflections. Assign to scene.environment. */
export function makeEnv(renderer: THREE.WebGLRenderer, o: EnvOpts): THREE.Texture {
  const L = o.lights ?? [];
  const col = (c: THREE.ColorRepresentation) => { const k = new THREE.Color(c); return `vec3(${k.r.toFixed(4)},${k.g.toFixed(4)},${k.b.toFixed(4)})`; };
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false,
    vertexShader: 'varying vec3 d; void main(){ d=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: `varying vec3 d; void main(){ vec3 v=normalize(d);
      vec3 c=v.y>0.?mix(${col(o.horizon)},${col(o.top)},pow(v.y,.6)):mix(${col(o.horizon)},${col(o.bottom)},pow(-v.y,.45));
      c*=${(o.intensity ?? 1).toFixed(4)};
      ${L.map((l) => { const n = new THREE.Vector3(...l.dir).normalize(); return `{ float a=1.-dot(v,vec3(${n.x.toFixed(4)},${n.y.toFixed(4)},${n.z.toFixed(4)})); float s=${(l.size * l.size).toFixed(5)}; c+=${col(l.color)}*${l.intensity.toFixed(4)}*(1.-smoothstep(s*.5,s,a)); }`; }).join('\n')}
      gl_FragColor=vec4(c,1.); }`,
  });
  const s = new THREE.Scene();
  s.add(new THREE.Mesh(new THREE.SphereGeometry(10, 48, 32), mat));
  const p = new THREE.PMREMGenerator(renderer);
  const rt = p.fromScene(s, 0, 0.1, 100);
  p.dispose(); mat.dispose();
  return rt.texture;
}

/** A shadow-casting sun that covers the plate. */
export function makeSun(dir: [number, number, number], color: THREE.ColorRepresentation, intensity: number, mapSize: number, extent = 13): THREE.DirectionalLight {
  const l = new THREE.DirectionalLight(color, intensity);
  l.position.set(...dir).normalize().multiplyScalar(40);
  l.castShadow = true;
  l.shadow.mapSize.set(mapSize, mapSize);
  const c = l.shadow.camera;
  c.left = c.bottom = -extent; c.right = c.top = extent; c.near = 1; c.far = 80;
  l.shadow.bias = -0.0004; l.shadow.normalBias = 0.03; l.shadow.radius = 3;
  return l;
}

/** Displaces a ready XZ-plane grid: returns a mesh geometry whose y = fn(x,z), with normals. */
export function terrainGeometry(size: number, seg: number, fn: (x: number, z: number) => number): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(size, size, seg, seg);
  g.rotateX(-Math.PI / 2);
  const p = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) p.setY(i, fn(p.getX(i), p.getZ(i)));
  g.computeVertexNormals();
  return g;
}
