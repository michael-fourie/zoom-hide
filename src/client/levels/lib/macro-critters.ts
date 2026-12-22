import * as THREE from 'three';
import { extend, noise3, smoothstep } from '../../engine/kit';
import { Geo, mix3, type V3 } from './macro-geo';
import { SLOPE, detailMaterial } from './macro-mat';

const BLK: V3 = [0.012, 0.01, 0.01], WHT: V3 = [0.72, 0.68, 0.56];
/** Seven-spot ladybird, 2 units long, facing +x, feet on y=0. k scales tessellation. */
export function ladybird(grain: THREE.Texture, k = 1): THREE.Group {
  const n = (x: number) => Math.max(5, Math.round(x * k)); const g = new Geo();
  g.ball([0.84, 0.2, 0.72], [-0.12, 0.3, 0], [0.03, 0.016, 0.01], n(24), n(10));
  // pronotum: broad collar with pale shoulder patches
  g.param(n(40), n(20), (u, v) => { const a = u * Math.PI * 2, b = v * Math.PI * 0.62; const sx = Math.cos(a), sz = Math.sin(a); return [0.66 + 0.33 * sx * Math.sin(b), 0.31 + 0.37 * Math.cos(b), 0.55 * Math.sign(sz) * Math.pow(Math.abs(sz), 0.8) * Math.sin(b)]; },
    (_u, _v, p) => mix3(BLK, WHT, smoothstep(0.3, 0.36, Math.abs(p[2])) * smoothstep(0.62, 0.68, p[0]) * smoothstep(0.2, 0.27, p[1])), { wrap: true, flip: true });
  g.ball([0.2, 0.19, 0.27], [1.0, 0.33, 0], (_u, _v, p) => mix3(BLK, WHT, smoothstep(0.05, 0.02, Math.hypot(p[1] - 0.45, (Math.abs(p[2]) - 0.13) * 1.1)) * 0.9), n(28), n(20));
  for (const s of [-1, 1]) {
    g.ball([0.075, 0.085, 0.06], [1.06, 0.36, s * 0.235], [0.02, 0.02, 0.022], n(14), n(10));
    g.tube([[1.13, 0.36, s * 0.13], [1.26, 0.43, s * 0.26], [1.34, 0.36, s * 0.42]], (t) => 0.016 + 0.03 * smoothstep(0.7, 0.95, t), (u, v) => mix3([0.2, 0.08, 0.02], BLK, smoothstep(0.7, 0.9, v) + u * 0), n(7), n(12));
    g.tube([[1.16, 0.26, s * 0.07], [1.25, 0.2, s * 0.1], [1.26, 0.1, s * 0.09]], (t) => 0.02 + 0.018 * t, BLK, n(6), n(6));
    [[0.62, 0.62, 0.95, 0.55], [0.1, 0.72, 0.1, 0.78], [-0.42, 0.62, -0.85, 0.62]].forEach(([x, z, fx, r], i) => {
      const kx = x + (fx - x) * 0.45, kz = s * (z + r * 0.42), ez = s * (z + r * 0.72), ex = x + (fx - x) * 1.15;
      g.tube([[x, 0.26, s * (z - 0.25)], [(x + kx) / 2, 0.33, s * (z + r * 0.18)], [kx, 0.36, kz]], (t) => 0.05 + 0.03 * Math.sin(t * Math.PI), BLK, n(8), n(8));
      g.tube([[kx, 0.36, kz], [(kx + ex) / 2, 0.21, (kz + ez) / 2], [ex, 0.05, ez]], (t) => 0.042 - 0.012 * t, [0.025, 0.014, 0.01], n(8), n(8));
      g.tube([[ex, 0.05, ez], [ex + (i === 0 ? 0.1 : i === 1 ? 0.03 : -0.1), 0.028, ez + s * 0.07], [ex + (i === 0 ? 0.17 : i === 1 ? 0.05 : -0.18), 0.03, ez + s * 0.12]], (t) => 0.028 + 0.008 * Math.cos(t * 20), [0.05, 0.025, 0.015], n(6), n(8));
    });
  }
  const grp = new THREE.Group();
  const body = new THREE.Mesh(g.build(), detailMaterial(new THREE.MeshStandardMaterial({ roughness: 0.32 }), grain, { key: 'lb', scale: 1.6, bump: 0.25, vary: 0.25 }));
  const e = new Geo();
  for (const s of [-1, 1]) e.param(n(44), n(36), (u, v) => {
    const a = u * Math.PI, b = v * Math.PI * 0.56; const f = 1 + 0.05 * smoothstep(0.85, 1, v); const x = Math.cos(a) * Math.sin(b), z = Math.sin(a) * Math.sin(b);
    const seam = 0.035 * smoothstep(0.12, 0, Math.abs(z)); return [-0.16 + 0.93 * x * f * (x > 0 ? 0.9 : 1), 0.27 + 0.66 * Math.cos(b) - seam, s * (0.006 + 0.03 * smoothstep(-0.4, -1, x) * smoothstep(0.2, 0, z) + 0.8 * Math.pow(z, 0.94) * f)];
  }, [1, 1, 1], { flip: s > 0 });
  const em = new THREE.MeshPhysicalMaterial({ roughness: 0.34, clearcoat: 1, clearcoatRoughness: 0.035, envMapIntensity: 1.25, side: THREE.DoubleSide });
  extend(em, 'elytra', (s) => {
    s.uniforms.tGrain = { value: grain }; s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 zP,zX,zZ;').replace('#include <project_vertex>', '#include <project_vertex>\n zP=position; zX=normalize(normalMatrix*vec3(1.,0.,0.)); zZ=normalize(normalMatrix*vec3(0.,0.,1.));');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 zP,zX,zZ; uniform sampler2D tGrain;${SLOPE}`)
      .replace('#include <color_fragment>', `vec4 zg=texture2D(tGrain,zP.xz*1.4); vec3 q=vec3(zP.xy,abs(zP.z)); float w=.018*(zg.b-.5);
        float d=length(q-vec3(.52,.78,0.))-.17; d=min(d,length((q-vec3(.18,.72,.52))*vec3(.9,1.,1.))-.17); d=min(d,length(q-vec3(-.38,.82,.31))-.19); d=min(d,length(q-vec3(-.66,.52,.52))-.14); d+=w;
        vec3 c=mix(vec3(.60,.028,.010),vec3(.78,.10,.018),smoothstep(.95,.3,zP.y)); c*=.8+.4*zg.b; c=mix(c,vec3(.74,.62,.45),smoothstep(.02,-.02,length((q-vec3(.60,.70,.21)))-.075));
        c=mix(vec3(.012,.008,.008),c,smoothstep(-.012,.012,d)); c*=mix(.25,1.,smoothstep(.0,.03,q.z)); diffuseColor.rgb=c;`)
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n normal=zhBend(normal,zhSl(texture2D(tGrain,zP.xz*2.2),3.)*.16,zX,zZ);');
  });
  const shell = new THREE.Mesh(e.build(), em); grp.add(body, shell); grp.traverse((o) => { o.castShadow = o.receiveShadow = true; }); return grp;
}

/** Aphid, ~1 unit long, facing +x. */
export function aphidGeometry(k = 1): THREE.BufferGeometry {
  const n = (x: number) => Math.max(5, Math.round(x * k)); const g = new Geo(); const G: V3 = [0.36, 0.5, 0.12], P: V3 = [0.5, 0.58, 0.26];
  g.param(n(26), n(26), (u, v) => { const a = u * Math.PI * 2, x = 0.42 - v * 0.92; const r = Math.pow(Math.sin(Math.PI * Math.pow(v, 0.72)), 0.7) * (0.12 + 0.2 * smoothstep(0, 0.75, v)) * (1 + 0.035 * Math.cos(v * 58)); return [x, 0.3 + r * Math.cos(a) * 0.95, r * Math.sin(a)]; },
    (_u, v, p) => mix3(mix3(P, G, Math.min(1, v * 1.5)), [0.6, 0.66, 0.36], 0.35 * smoothstep(0.35, 0.55, p[1]) * (0.5 + 0.5 * Math.cos(v * 58))), { wrap: true });
  for (const s of [-1, 1]) {
    g.ball([0.03, 0.032, 0.025], [0.36, 0.34, s * 0.09], [0.25, 0.015, 0.01], n(8), n(6));
    g.tube([[-0.3, 0.42, s * 0.16], [-0.44, 0.52, s * 0.21], [-0.55, 0.55, s * 0.22]], (t) => 0.024 - 0.006 * t, (_u, v) => mix3(G, [0.05, 0.06, 0.02], v), n(6), n(6));
    g.tube([[0.4, 0.34, s * 0.05], [0.55, 0.5, s * 0.2], [0.2, 0.62, s * 0.36], [-0.25, 0.6, s * 0.44]], 0.01, (_u, v) => mix3(P, [0.08, 0.07, 0.03], v), 5, n(14));
    [[0.25, 0.42], [0.12, 0.08], [-0.05, -0.42]].forEach(([x, f]) => g.tube([[x, 0.24, s * 0.1], [(x + f) / 2, 0.36, s * 0.32], [f, 0.12, s * 0.46], [f * 1.12, 0.0, s * 0.52]], (t) => 0.02 - 0.009 * t, (_u, v) => mix3(P, [0.1, 0.09, 0.03], v), 5, n(10)));
  }
  g.tube([[-0.46, 0.32, 0], [-0.55, 0.33, 0], [-0.6, 0.35, 0]], 0.03, P, 6, 4);
  return g.build();
}

/** Garden snail, shell about 1.5 across, crawling towards +x on y=0. */
export function snail(k = 1): THREE.BufferGeometry {
  const n = (x: number) => Math.max(6, Math.round(x * k)); const g = new Geo();
  // foot and neck: flattened slug with a frilled sole
  const len = 2.75;
  g.param(n(36), n(64), (u, v) => {
    const a = u * Math.PI * 2, t = v; const x = -1.35 + len * t; const w = 0.36 * Math.pow(Math.sin(Math.PI * Math.min(1, Math.pow(t, 0.62) * 0.985 + 0.004)), 0.55) * (0.55 + 0.45 * smoothstep(0, 0.4, t));
    const lift = 0.42 * smoothstep(0.72, 1, t), h = (0.14 + 0.3 * smoothstep(0.1, 0.5, t)) * Math.pow(Math.sin(Math.PI * Math.min(1, t * 0.985 + 0.005)), 0.45); const c = Math.cos(a), s = Math.sin(a);
    const sole = c < -0.35 ? 0 : 1; const wob = 1 + 0.03 * Math.sin(t * 60 + (s > 0 ? 0 : 2)) * smoothstep(0.1, -0.3, c); const tub = 0.016 * noise3(t * 60, a * 6, 1) * (c > -0.3 ? 1 : 0);
    return [x + lift * 0.12, lift * (0.75 - 0.25 * c * 0) + (sole ? (c + 0.35) * h * 0.74 : 0) + tub, s * w * wob];
  }, (u, v, p) => { const m = noise3(v * 70, u * 40, 2); const top = smoothstep(0.02, 0.3, p[1]); return mix3(mix3([0.4, 0.32, 0.2], [0.17, 0.12, 0.075], top), [0.5, 0.42, 0.28], m * m * 0.7); }, { wrap: true, flip: true });
  g.ball([0.4, 0.22, 0.26], [-0.12, 0.34, 0.02], (_u, _v, p) => mix3([0.42, 0.32, 0.2], [0.2, 0.14, 0.09], noise3(p[0] * 9, p[1] * 9, p[2] * 9)), n(20), n(12));
  for (const s of [-1, 1]) {
    g.tube([[1.12, 0.36, s * 0.07], [1.36, 0.76, s * 0.17], [1.56, 1.06, s * 0.28]], (t) => 0.062 - 0.03 * t + 0.03 * smoothstep(0.88, 1, t), (_u, v) => mix3([0.3, 0.22, 0.14], v > 0.86 ? [0.03, 0.02, 0.02] : [0.42, 0.33, 0.22], v), n(12), n(16));
    g.tube([[1.24, 0.38, s * 0.08], [1.46, 0.36, s * 0.14], [1.56, 0.3, s * 0.17]], (t) => 0.045 - 0.014 * t, [0.36, 0.27, 0.17], n(10), n(8));
  }
  // shell: logarithmic spiral tube, axis tilted sideways
  const turns = 4.6, W = 1.95, R1 = 0.44; g.set([-0.28, 1.0, 0.06], [0.16, 0.22, 0.12], 1, 'YXZ');
  const nv = n(230), nu = n(34);
  g.param(nu, nv, (u, v) => {
    const th = v * turns, sc = Math.pow(W, th - turns); const a = u * Math.PI * 2; const R = 0.55 * sc, r = R1 * sc * (1 + 0.12 * smoothstep(0.985, 1, v)); const ang = (th - turns) * Math.PI * 2 - 1.3; const rib = 1 + 0.012 * Math.sin(th * 95);
    const rad = R + r * Math.cos(a) * rib, z = -(1 - sc) * 0.52 + 0.1 + r * Math.sin(a) * 1.02 * rib; return [Math.cos(ang) * rad, Math.sin(ang) * rad, -z];
  }, (u, v) => {
    const a = u, th = v * turns; const st = noise3(th * 34, 1, 7), bl = noise3(th * 9, u * 8, 3); let c: V3 = mix3([0.62, 0.42, 0.17], [0.42, 0.22, 0.07], st);
    for (const [q, w] of [[0.02, 0.035], [0.86, 0.055], [0.76, 0.03], [0.13, 0.03], [0.24, 0.045]]) { const d = Math.min(Math.abs(a - q), 1 - Math.abs(a - q)); c = mix3(c, [0.085, 0.032, 0.015], smoothstep(w, w * 0.65, d) * (0.55 + 0.45 * smoothstep(0.3, 0.45, bl))); }
    if (v > 0.986) c = [0.66, 0.5, 0.36]; return mix3(c, [0.5, 0.4, 0.28], 0.4 * smoothstep(0.5, 0, v));
  }, { wrap: true });
  return g.build();
}
