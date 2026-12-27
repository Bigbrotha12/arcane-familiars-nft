import * as THREE from 'three';
import { BACKDROP_ORDER } from './drawOrder.ts';
import { NOISE_TEXTURE_UNIFORM } from './noiseTexture.ts';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { PALETTE, BLIGHT_UNIFORMS, WORLD_UNIFORMS, bloomFunctions, bloomUniformDecl, glslNoise } from './toon.ts';
import { mulberry32 } from './noise.ts';
import { ISLET_DEFS } from './layout.ts';

const colCache: Record<string, THREE.Color> = {};
function col(hex: number): THREE.Color {
  const k = String(hex);
  if (!colCache[k]) colCache[k] = new THREE.Color(hex);
  return colCache[k];
}

export interface SkyView {
  root: THREE.Group;
  update(dt: number, time: number, focus: THREE.Vector3): void;
}

export function createSky(quality: 'high' | 'low'): SkyView {
  const root = new THREE.Group();
  root.name = 'sky';

  // --- gradient dome with sun glow ---
  const sunDir = WORLD_UNIFORMS.uSunDir.value;
  const domeMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      uNoiseTex: NOISE_TEXTURE_UNIFORM,
      uTop: { value: col(PALETTE.skyTop) },
      uHorizon: { value: col(0xffd9c2) },
      uMid: { value: col(0xf7bfd4) },
      uLow: { value: col(0xb9c4f5) },
      uCloudShade: { value: col(PALETTE.cloudShade) },
      uSunDir: { value: sunDir },
      uSunCore: { value: col(0xfff7dc) },
      uSunGlow: { value: col(0xffd9a0) },
      uTime: WORLD_UNIFORMS.uTime,
      uNight: WORLD_UNIFORMS.uNight,
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        gl_Position.z = gl_Position.w;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uTop;
      uniform vec3 uHorizon;
      uniform vec3 uMid;
      uniform vec3 uLow;
      uniform vec3 uCloudShade;
      uniform vec3 uSunDir;
      uniform vec3 uSunCore;
      uniform vec3 uSunGlow;
      uniform float uTime;
      uniform float uNight;
      varying vec3 vDir;
      ${glslNoise}
      void main() {
        vec3 d = normalize(vDir);
        float h = d.y;
        float t = smoothstep(-0.03, 0.68, h);
        vec3 c = mix(uHorizon, uTop, pow(t, 0.8));
        float band = smoothstep(-0.01, 0.12, h) * (1.0 - smoothstep(0.13, 0.46, h));
        c = mix(c, uMid, band * 0.48);
        float az = atan(d.z, d.x);
        float wisps = fbm(vec2(az * 1.7, h * 4.5 + 1.3));
        c = mix(c, mix(uHorizon, uMid, 0.35) * 1.04, smoothstep(0.55, 0.8, wisps) * smoothstep(0.0, 0.2, h) * 0.28);
        float lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
        if (lum > 0.78) c *= 0.78 / lum;
        float sd = max(dot(d, normalize(uSunDir)), 0.0);
        float glow = pow(sd, 4.5) * 0.2 + pow(sd, 22.0) * 0.3 + pow(sd, 90.0) * 0.46;
        c += uSunGlow * glow;
        float disc = smoothstep(0.9976, 0.9991, sd);
        c = mix(c, uSunCore, disc);
        if (h < 0.0) {
          c = mix(uHorizon, uLow, smoothstep(0.0, -0.46, h));
        }
        if (uNight > 0.0) {
          vec3 dark = mix(vec3(0.075, 0.095, 0.3), vec3(0.012, 0.018, 0.09), smoothstep(-0.1, 0.6, h));
          dark = mix(dark, vec3(0.03, 0.04, 0.17), smoothstep(0.0, -0.4, h));
          vec2 sg = vec2(az * 26.0, h * 34.0);
          vec2 sid = floor(sg);
          float pick = hash21(sid);
          vec2 at = vec2(0.3) + 0.4 * vec2(hash21(sid + 3.1), hash21(sid + 7.7));
          float star = (1.0 - smoothstep(0.02, 0.09, length(fract(sg) - at))) * step(0.8, pick);
          dark += vec3(0.8, 0.86, 1.0) * star * (0.6 + 0.4 * sin(uTime * (1.0 + pick * 2.0) + pick * 60.0));
          dark += vec3(0.24, 0.3, 0.52) * (pow(sd, 30.0) * 0.5 + pow(sd, 260.0) * 0.8);
          dark = mix(dark, vec3(0.93, 0.95, 1.0), disc);
          c = mix(c, dark, uNight);
        }
        gl_FragColor = vec4(c, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(240, quality === 'high' ? 96 : 48, quality === 'high' ? 48 : 24),
    domeMat
  );
  dome.frustumCulled = false;
  dome.renderOrder = BACKDROP_ORDER;
  root.add(dome);

  // --- calm gradient base below with distinct instanced cumulus clusters ---
  const cloudGeo = buildCumulusClouds(quality);
  const cloudMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      uNoiseTex: NOISE_TEXTURE_UNIFORM,
      uTime: WORLD_UNIFORMS.uTime,
      uLit: { value: col(PALETTE.cloudLit) },
      uMid: { value: col(PALETTE.cloudMid) },
      uShade: { value: col(PALETTE.cloudShade) },
      uPeach: { value: col(0xffd9c2) },
      uLow: { value: col(0xb9c4f5) },
      uNight: WORLD_UNIFORMS.uNight,
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      attribute vec3 aCenter;
      attribute vec3 aOffset;
      attribute float aRadius;
      attribute float aSeed;
      attribute float aLayer;
      varying vec2 vLocal;
      varying float vSeed;
      varying float vLayer;
      varying vec3 vWorld;
      void main() {
        float speed = aLayer < 0.5 ? 0.85 : (aLayer < 1.5 ? -0.52 : 0.28);
        float cx = mod(aCenter.x + uTime * speed + 140.0, 280.0) - 140.0;
        vec3 c = vec3(cx, aCenter.y + sin(uTime * 0.07 + aSeed * 6.2831) * 0.35, aCenter.z);
        c += vec3(aOffset.x, aOffset.y, aOffset.z);
        vec3 camRight = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
        vec3 camUp = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
        vec3 wp = c + camRight * (position.x * aRadius * 2.0) + camUp * (position.y * aRadius * 2.0);
        vLocal = uv * 2.0 - 1.0;
        vSeed = aSeed;
        vLayer = aLayer;
        vWorld = wp;
        gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uLit;
      uniform vec3 uMid;
      uniform vec3 uShade;
      uniform vec3 uPeach;
      uniform vec3 uLow;
      uniform float uNight;
      varying vec2 vLocal;
      varying float vSeed;
      varying float vLayer;
      varying vec3 vWorld;
      ${glslNoise}
      void main() {
        vec2 p = vLocal;
        float ang = atan(p.y, p.x);
        float wob = 0.035 * sin(ang * 5.0 + vSeed * 9.0) + 0.022 * sin(ang * 9.0 - vSeed * 17.0);
        float rr = length(p) + wob;
        float alpha = 1.0 - smoothstep(0.82, 1.0, rr);
        if (alpha < 0.01) discard;
        vec3 n = normalize(vec3(p.x, p.y, sqrt(max(0.02, 1.0 - min(1.0, rr * rr)))));
        vec3 L = normalize(vec3(-0.5, 0.62, 0.6));
        float lit = dot(n, L);
        vec3 c = mix(uShade, uMid, smoothstep(-0.32, 0.14, lit));
        c = mix(c, uLit, smoothstep(0.16, 0.68, lit));
        c = mix(c, uShade * 0.94, smoothstep(0.0, -0.85, p.y) * 0.35);
        c *= 0.88;
        // gentle fade into the smooth base gradient far away
        vec3 viewDir = normalize(vWorld - cameraPosition);
        float dist = length(vWorld - cameraPosition);
        float farF = smoothstep(110.0, 240.0, dist);
        vec3 baseCol = mix(uPeach, uLow, smoothstep(0.0, -0.46, viewDir.y));
        c = mix(c, baseCol, farF * 0.7);
        alpha *= 0.86 * mix(1.0, 0.55, farF);
        float lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
        if (lum > 0.66) c *= 0.66 / lum;
        c = mix(c, c * vec3(0.13, 0.17, 0.4), uNight);
        gl_FragColor = vec4(c, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const cloudMesh = new THREE.Mesh(cloudGeo, cloudMat);
  cloudMesh.frustumCulled = false;
  cloudMesh.renderOrder = 1;
  root.add(cloudMesh);

  // --- distant floating island silhouettes ---
  const farGeo = buildFarIslands();
  const farMat = new THREE.MeshBasicMaterial({ vertexColors: true, fog: true });
  const farMesh = new THREE.Mesh(farGeo, farMat);
  farMesh.frustumCulled = false;
  root.add(farMesh);

  // --- three distant floating islets with waterfalls ---
  const hero = buildHeroIslets();
  root.add(hero.islandMesh);
  root.add(hero.waterfallMesh);

  // --- birds ---
  const birdCount = quality === 'high' ? 14 : 8;
  const birdGeo = new THREE.BufferGeometry();
  const bp = new Float32Array([
    0, 0, 0.3, -0.68, 0.12, -0.34, -0.08, 0, -0.08, 0, 0, 0.3, 0.08, 0, -0.08, 0.68, 0.12, -0.34, -0.08, 0, -0.08,
    -0.24, 0, -0.38, 0, 0, -0.05, 0.08, 0, -0.08, 0, 0, -0.05, 0.24, 0, -0.38,
  ]);
  birdGeo.setAttribute('position', new THREE.BufferAttribute(bp, 3));
  const birdPhase = new Float32Array(birdCount);
  const birdSeeds = new Float32Array(birdCount * 5);
  const brnd = mulberry32(4242);
  for (let i = 0; i < birdCount; i++) {
    birdPhase[i] = brnd() * 6.28;
    const d = ISLET_DEFS[Math.floor(brnd() * ISLET_DEFS.length)]!;
    const ang = brnd() * Math.PI * 2;
    const dist = d.radius + 26 + brnd() * 36;
    birdSeeds[i * 5] = d.x + Math.cos(ang) * dist;
    birdSeeds[i * 5 + 1] = d.z + Math.sin(ang) * dist;
    birdSeeds[i * 5 + 2] = 17 + brnd() * 14;
    birdSeeds[i * 5 + 3] = 6 + brnd() * 8;
    birdSeeds[i * 5 + 4] = (brnd() > 0.5 ? 1 : -1) * (0.14 + brnd() * 0.12);
  }
  const birdMat = new THREE.MeshBasicMaterial({ color: 0x4a4488, side: THREE.DoubleSide, fog: true });
  const birds = new THREE.InstancedMesh(birdGeo, birdMat, birdCount);
  birds.frustumCulled = false;
  root.add(birds);
  birdGeo.setAttribute('aPhase', new THREE.InstancedBufferAttribute(birdPhase, 1));

  // --- pollen motes ---
  const pollenCount = quality === 'high' ? 300 : 130;
  const pollenPos = new Float32Array(pollenCount * 3);
  const pollenSeed = new Float32Array(pollenCount * 3);
  const prnd = mulberry32(808);
  for (let i = 0; i < pollenCount; i++) {
    const d = ISLET_DEFS[Math.floor(prnd() * ISLET_DEFS.length)]!;
    const a = prnd() * Math.PI * 2;
    const r = Math.sqrt(prnd()) * (d.radius + 5);
    pollenPos[i * 3] = d.x + Math.cos(a) * r;
    pollenPos[i * 3 + 1] = 0.4 + prnd() * 5.5;
    pollenPos[i * 3 + 2] = d.z + Math.sin(a) * r;
    pollenSeed[i * 3] = prnd();
    pollenSeed[i * 3 + 1] = prnd();
    pollenSeed[i * 3 + 2] = prnd();
  }
  const pollenGeo = new THREE.BufferGeometry();
  pollenGeo.setAttribute('position', new THREE.BufferAttribute(pollenPos, 3));
  pollenGeo.setAttribute('aSeed', new THREE.BufferAttribute(pollenSeed, 3));
  const pollenMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: WORLD_UNIFORMS.uTime,
      uColor: { value: col(0xffe7a8) },
    },
    vertexShader: /* glsl */ `
      attribute vec3 aSeed;
      uniform float uTime;
      varying float vAlpha;
      void main() {
        float t = uTime;
        vec3 p = position;
        p.x += sin(t * (0.35 + aSeed.x * 0.4) + aSeed.y * 6.28) * 1.4;
        p.y += sin(t * (0.5 + aSeed.y * 0.5) + aSeed.z * 6.28) * 0.45;
        p.z += cos(t * (0.3 + aSeed.z * 0.4) + aSeed.x * 6.28) * 1.4;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = (1.3 + aSeed.x * 1.9) * (42.0 / max(1.0, -mv.z));
        vAlpha = 0.25 + 0.38 * (0.5 + 0.5 * sin(t * 1.7 + aSeed.y * 12.0));
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      varying float vAlpha;
      void main() {
        vec2 q = gl_PointCoord - 0.5;
        float d = length(q);
        float a = 1.0 - smoothstep(0.1, 0.5, d);
        if (a < 0.02) discard;
        gl_FragColor = vec4(uColor * 1.05, a * vAlpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const pollen = new THREE.Points(pollenGeo, pollenMat);
  pollen.frustumCulled = false;
  pollen.renderOrder = 6;
  root.add(pollen);

  // --- blight spores drifting up from blighted islets ---
  const sporesPerIslet = quality === 'high' ? 34 : 18;
  const sporeCount = sporesPerIslet * ISLET_DEFS.length;
  const sporePos = new Float32Array(sporeCount * 3);
  const sporeSeed = new Float32Array(sporeCount * 3);
  const sporeIslet = new Float32Array(sporeCount);
  const srnd = mulberry32(4127);
  let spIdx = 0;
  for (let i = 0; i < ISLET_DEFS.length; i++) {
    const d = ISLET_DEFS[i]!;
    for (let k = 0; k < sporesPerIslet; k++) {
      const a = srnd() * Math.PI * 2;
      const r = Math.sqrt(srnd()) * d.radius * 0.95;
      sporePos[spIdx * 3] = d.x + Math.cos(a) * r;
      sporePos[spIdx * 3 + 1] = 0.15;
      sporePos[spIdx * 3 + 2] = d.z + Math.sin(a) * r;
      sporeSeed[spIdx * 3] = srnd();
      sporeSeed[spIdx * 3 + 1] = srnd();
      sporeSeed[spIdx * 3 + 2] = srnd();
      sporeIslet[spIdx] = i;
      spIdx++;
    }
  }
  const sporeGeo = new THREE.BufferGeometry();
  sporeGeo.setAttribute('position', new THREE.BufferAttribute(sporePos, 3));
  sporeGeo.setAttribute('aSeed', new THREE.BufferAttribute(sporeSeed, 3));
  sporeGeo.setAttribute('aIslet', new THREE.BufferAttribute(sporeIslet, 1));
  const sporeMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      uTime: WORLD_UNIFORMS.uTime,
      uCenter: WORLD_UNIFORMS.uCenter,
      uIsletRadius: WORLD_UNIFORMS.uIsletRadius,
      uBloom: WORLD_UNIFORMS.uBloom,
      ...BLIGHT_UNIFORMS,
      uSporeA: { value: col(0xff6fc4) },
      uSporeB: { value: col(0xd8b8ff) },
    },
    vertexShader: /* glsl */ `
      ${bloomUniformDecl}
      attribute vec3 aSeed;
      attribute float aIslet;
      varying float vAlpha;
      varying float vHue;
      ${bloomFunctions}
      void main() {
        float t = uTime;
        float isl = aIslet;
        float lb = localBloomAt(position.xz, int(isl));
        float blight = 1.0 - lb;
        float cycle = fract(aSeed.x + t * (0.045 + aSeed.y * 0.03));
        vec3 p = position;
        p.y += cycle * (1.3 + aSeed.z * 2.0);
        p.x += sin(t * 0.6 + aSeed.y * 6.28) * 0.35 + cycle * 0.25;
        p.z += cos(t * 0.5 + aSeed.z * 6.28) * 0.35;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = (3.2 + aSeed.x * 3.0) * (58.0 / max(1.0, -mv.z));
        vAlpha = blight * smoothstep(0.0, 0.12, cycle) * (1.0 - smoothstep(0.82, 1.0, cycle)) * (0.55 + 0.45 * sin(t * 2.2 + aSeed.y * 18.0));
        vHue = aSeed.z;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uSporeA;
      uniform vec3 uSporeB;
      varying float vAlpha;
      varying float vHue;
      void main() {
        vec2 q = gl_PointCoord - 0.5;
        float d = length(q);
        float a = 1.0 - smoothstep(0.12, 0.5, d);
        if (a < 0.02 || vAlpha < 0.01) discard;
        vec3 c = mix(uSporeA, uSporeB, vHue);
        gl_FragColor = vec4(c, a * vAlpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const spores = new THREE.Points(sporeGeo, sporeMat);
  spores.frustumCulled = false;
  spores.renderOrder = 6;
  root.add(spores);

  return {
    root,
    update(_dt: number, time: number, focus: THREE.Vector3): void {
      dome.position.set(focus.x, 0, focus.z);
      for (let i = 0; i < birdCount; i++) {
        const cx = birdSeeds[i * 5]!;
        const cz = birdSeeds[i * 5 + 1]!;
        const cy = birdSeeds[i * 5 + 2]!;
        const rad = birdSeeds[i * 5 + 3]!;
        const spd = birdSeeds[i * 5 + 4]!;
        const a = birdPhase[i]! + time * spd;
        const bx = cx + Math.cos(a) * rad;
        const bz = cz + Math.sin(a) * rad;
        const by = cy + Math.sin(time * 0.5 + birdPhase[i]!) * 0.8;
        _pos.set(bx, by, bz);
        const heading = a + (spd > 0 ? Math.PI * 0.5 : -Math.PI * 0.5);
        _q.setFromEuler(_euler.set(0, -heading, Math.sin(time * 5 + birdPhase[i]!) * 0.18, 'YXZ'));
        _scl.setScalar(0.95);
        _m4.compose(_pos, _q, _scl);
        birds.setMatrixAt(i, _m4);
      }
      birds.instanceMatrix.needsUpdate = true;
    },
  };
}

const _pos = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _scl = new THREE.Vector3();
const _m4 = new THREE.Matrix4();
const _euler = new THREE.Euler();

function buildCumulusClouds(quality: 'high' | 'low'): THREE.BufferGeometry {
  const rnd = mulberry32(5519);
  const layerDefs =
    quality === 'high'
      ? [
          { y: -16.5, count: 18, minS: 6, maxS: 12, speed: 0 },
          { y: -24.5, count: 18, minS: 10, maxS: 20, speed: 1 },
          { y: -34, count: 18, minS: 16, maxS: 30, speed: 2 },
        ]
      : [
          { y: -16.5, count: 12, minS: 6, maxS: 12, speed: 0 },
          { y: -24.5, count: 12, minS: 10, maxS: 20, speed: 1 },
          { y: -34, count: 12, minS: 16, maxS: 30, speed: 2 },
        ];
  const centers: number[] = [];
  const offsets: number[] = [];
  const radii: number[] = [];
  const seeds: number[] = [];
  const layers: number[] = [];
  const placedByLayer: { x: number; z: number; s: number }[][] = [[], [], []];
  // Deepest layer first so nearer puffs blend over farther ones.
  for (let li = layerDefs.length - 1; li >= 0; li--) {
    const def = layerDefs[li]!;
    const placed = placedByLayer[li]!;
    let clusters = 0;
    for (let attempt = 0; attempt < 500 && clusters < def.count; attempt++) {
      const x = (rnd() - 0.5) * 190;
      const z = 35 - rnd() * 260;
      const size = def.minS + rnd() * (def.maxS - def.minS);
      let ok = true;
      for (const d of ISLET_DEFS) {
        if (Math.hypot(x - d.x, z - d.z) < d.radius + size * 0.28) {
          ok = false;
          break;
        }
      }
      if (!ok) continue;
      for (const q of placed) {
        if (Math.hypot(x - q.x, z - q.z) < (q.s + size) * 0.42) {
          ok = false;
          break;
        }
      }
      if (!ok) continue;
      placed.push({ x, z, s: size });
      const y = def.y + (rnd() - 0.5) * 4.0;
      const seed = rnd();
      const sprites = 5 + Math.floor(rnd() * 4);
      const R = size * 0.5;
      for (let k = 0; k < sprites; k++) {
        let ox = 0;
        let oy: number;
        let rad: number;
        if (k === 0) {
          rad = R * 0.52;
          oy = R * 0.06;
        } else {
          const t = (k - 1) / (sprites - 1);
          ox = (t - 0.5) * R * 1.12 + (rnd() - 0.5) * R * 0.18;
          const hump = 1.0 - Math.abs(ox) / (R * 0.62);
          oy = (rnd() - 0.45) * R * 0.26 + hump * R * 0.14;
          rad = R * (0.27 + rnd() * 0.16) * (0.8 + 0.4 * hump);
        }
        centers.push(x, y, z);
        offsets.push(ox, oy, (rnd() - 0.5) * R * 0.2);
        radii.push(rad);
        seeds.push(seed + rnd() * 0.1);
        layers.push(li);
      }
      clusters++;
    }
  }
  const base = new THREE.PlaneGeometry(1, 1, 1, 1);
  const geo = new THREE.InstancedBufferGeometry();
  geo.index = base.index;
  geo.setAttribute('position', base.attributes.position!);
  geo.setAttribute('uv', base.attributes.uv!);
  base.dispose();
  geo.setAttribute('aCenter', new THREE.InstancedBufferAttribute(new Float32Array(centers), 3));
  geo.setAttribute('aOffset', new THREE.InstancedBufferAttribute(new Float32Array(offsets), 3));
  geo.setAttribute('aRadius', new THREE.InstancedBufferAttribute(new Float32Array(radii), 1));
  geo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(new Float32Array(seeds), 1));
  geo.setAttribute('aLayer', new THREE.InstancedBufferAttribute(new Float32Array(layers), 1));
  geo.instanceCount = radii.length;
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, -20, -80), 400);
  return geo;
}

function buildHeroIslets(): { islandMesh: THREE.Mesh; waterfallMesh: THREE.Mesh } {
  const parts: THREE.BufferGeometry[] = [];
  const wfVerts: number[] = [];
  const wfUvs: number[] = [];
  const wfIndices: number[] = [];
  // [x, z, y, scale, waterfall angle]
  const defs: [number, number, number, number, number][] = [
    [-21, -45, -24, 2.7, 1.0],
    [30, -39, -22.5, 2.9, 2.15],
    [-72, -138, 3, 4.8, 1.0],
  ];
  const rock = new THREE.Color(0x6f5fb0);
  const rockTop = new THREE.Color(0xa696de);
  const tree = new THREE.Color(0x4fa95a);
  const pink = new THREE.Color(0xf472b6);
  for (const [x, z, y, s, wfAng] of defs) {
    const topR = s * 1.38;
    const depth = s * 1.7;
    const upper = new THREE.CylinderGeometry(topR * 0.95, topR * 0.68, depth * 0.36, 11, 1);
    upper.translate(0, -depth * 0.18, 0);
    upper.translate(x, y, z);
    parts.push(paintHeroGeo(upper, rock, rockTop, rock, 0.0));
    const mid = new THREE.CylinderGeometry(topR * 0.67, topR * 0.32, depth * 0.35, 10, 1);
    mid.translate(0, -depth * 0.53, 0);
    mid.translate(x, y, z);
    parts.push(paintHeroGeo(mid, rock, rockTop, rock, 0.0));
    const tip = new THREE.ConeGeometry(topR * 0.32, depth * 0.36, 9, 1);
    tip.rotateX(Math.PI);
    tip.translate(0, -depth * 0.88, 0);
    tip.translate(x, y, z);
    parts.push(paintHeroGeo(tip, rock, rockTop, rock, 0.0));
    // dirt band under the grass cap
    const dirtBand = new THREE.CylinderGeometry(topR * 1.015, topR * 0.98, 0.34, 13, 1);
    dirtBand.translate(0, 0.0, 0);
    dirtBand.translate(x, y, z);
    parts.push(
      paintHeroGeo(dirtBand, new THREE.Color(0xb87a50), new THREE.Color(0xb87a50), new THREE.Color(0xb87a50), 2.0)
    );
    // grass cap: light top edge, deeper green sides
    const cap = new THREE.CylinderGeometry(topR * 1.05, topR * 0.98, 0.62, 13, 1);
    cap.translate(0, 0.36, 0);
    cap.translate(x, y, z);
    parts.push(paintHeroGeo(cap, new THREE.Color(0x3f9956), new THREE.Color(0x7bc950), new THREE.Color(0x7bc950), 0.0));
    const lip = new THREE.TorusGeometry(topR * 1.055, 0.085, 5, 20);
    lip.rotateX(Math.PI * 0.5);
    lip.translate(x, y + 0.64, z);
    parts.push(paintHeroGeo(lip, new THREE.Color(0xc6ee6a), new THREE.Color(0xc6ee6a), new THREE.Color(0xc6ee6a), 2.0));
    // small trees / blossoms
    const trees = 4;
    for (let k = 0; k < trees; k++) {
      const a = (k / trees) * Math.PI * 2 + 0.4 + x * 0.1;
      const rr = topR * (0.28 + (k % 2) * 0.22);
      const tx = x + Math.cos(a) * rr;
      const tz = z + Math.sin(a) * rr;
      const th = s * (0.85 + (k % 2) * 0.25);
      const trunk = new THREE.CylinderGeometry(0.09 * s, 0.17 * s, th * 0.5, 5);
      trunk.translate(tx, y + 0.64 + th * 0.25, tz);
      parts.push(paintHeroGeo(trunk, rock, rock, rock, 0.0));
      const crownCol = k === 1 ? pink : tree;
      const crown = new THREE.IcosahedronGeometry(th * 0.5, 1);
      crown.scale(1.15, 0.85, 1.05);
      crown.translate(tx, y + 0.64 + th * 0.7, tz);
      parts.push(paintHeroGeo(crown, crownCol, crownCol, crownCol, 2.0));
    }
    // waterfall ribbon
    const dirX = Math.cos(wfAng);
    const dirZ = Math.sin(wfAng);
    const sideX = -dirZ;
    const sideZ = dirX;
    const rimX = x + dirX * topR * 0.97;
    const rimZ = z + dirZ * topR * 0.97;
    const halfW = s * 0.28;
    const fall = s * 3.3;
    const segs = 5;
    const base = wfVerts.length / 3;
    for (let k = 0; k <= segs; k++) {
      const t = k / segs;
      const reach = Math.pow(Math.min(1, t * 3.0), 0.7) * s * 0.35;
      const wy = y + 0.05 - Math.pow(t, 1.12) * fall;
      const cx = rimX + dirX * reach;
      const cz = rimZ + dirZ * reach;
      const w = halfW * (1 + t * 0.45);
      wfVerts.push(cx - sideX * w, wy, cz - sideZ * w);
      wfUvs.push(0, t);
      wfVerts.push(cx + sideX * w, wy, cz + sideZ * w);
      wfUvs.push(1, t);
    }
    for (let k = 0; k < segs; k++) {
      const a = base + k * 2;
      wfIndices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }
  const merged = mergeGeometries(parts, false)!;
  parts.forEach((p) => p.dispose());
  const islandMesh = new THREE.Mesh(merged, new THREE.MeshBasicMaterial({ vertexColors: true, fog: true }));
  islandMesh.frustumCulled = false;
  islandMesh.name = 'hero_islets';
  const wfGeo = new THREE.BufferGeometry();
  wfGeo.setAttribute('position', new THREE.Float32BufferAttribute(wfVerts, 3));
  wfGeo.setAttribute('uv', new THREE.Float32BufferAttribute(wfUvs, 2));
  wfGeo.setIndex(wfIndices);
  const wfMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      uNoiseTex: NOISE_TEXTURE_UNIFORM,
      uTime: WORLD_UNIFORMS.uTime,
      uWater: { value: col(0x58d4e3) },
      uLight: { value: col(0xb6f1f5) },
      uFoam: { value: col(0xfff8f0) },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uWater;
      uniform vec3 uLight;
      uniform vec3 uFoam;
      varying vec2 vUv;
      ${glslNoise}
      void main() {
        float fall = vUv.y;
        float u = vUv.x;
        float n = vnoise(vec2(u * 5.0, fall * 4.0 - uTime * 1.8));
        float n2 = vnoise(vec2(u * 10.0 + 3.0, fall * 7.0 - uTime * 2.8));
        float streak = smoothstep(0.42, 0.66, n * 0.65 + n2 * 0.35);
        float foam = smoothstep(0.7, 0.84, n2 + smoothstep(0.0, 0.12, 1.0 - fall) * 0.2);
        vec3 c = mix(uWater * 0.9, uLight, streak * 0.8);
        c = mix(c, uFoam * 0.9, foam * 0.75);
        float edge = smoothstep(0.0, 0.16, u) * (1.0 - smoothstep(0.84, 1.0, u));
        float fadeEnd = 1.0 - smoothstep(0.72, 1.0, fall);
        float lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
        if (lum > 0.66) c *= 0.66 / lum;
        float a = (0.78 + streak * 0.18) * edge * fadeEnd;
        if (a < 0.01) discard;
        gl_FragColor = vec4(c, a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const waterfallMesh = new THREE.Mesh(wfGeo, wfMat);
  waterfallMesh.frustumCulled = false;
  waterfallMesh.renderOrder = 2;
  waterfallMesh.name = 'hero_waterfalls';
  return { islandMesh, waterfallMesh };
}

function paintHeroGeo(
  geo: THREE.BufferGeometry,
  a: THREE.Color,
  b: THREE.Color,
  c: THREE.Color,
  mode: number
): THREE.BufferGeometry {
  let g = geo;
  if (g.index) {
    const non = g.toNonIndexed();
    g.dispose();
    g = non;
  }
  for (const key of Object.keys(g.attributes)) {
    if (key !== 'position' && key !== 'normal') g.deleteAttribute(key);
  }
  if (!g.attributes.normal) g.computeVertexNormals();
  const count = g.attributes.position.count;
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    let cc: THREE.Color;
    if (mode === 1.0) cc = b;
    else if (mode === 2.0) cc = c;
    else {
      const ny = g.attributes.normal.getY(i);
      cc = ny > 0.25 ? b : a;
    }
    colors[i * 3] = cc.r;
    colors[i * 3 + 1] = cc.g;
    colors[i * 3 + 2] = cc.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return g;
}

function buildFarIslands(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const rnd = mulberry32(7711);
  const defs: [number, number, number, number][] = [
    [-76, -136, 5, 5.5],
    [62, -182, 10, 6.5],
    [-120, -205, 2, 8],
    [112, -98, 4, 6],
    [-134, -44, 12, 7],
    [96, -262, 0, 7.5],
    [-66, -258, 15, 9],
    [34, -326, 4, 10],
    [-176, -148, 8, 9.5],
    [172, -212, 2, 8.5],
    [178, -52, 13, 7.5],
    [-182, -264, 16, 10],
  ];
  const rock = new THREE.Color(0x7b7ec6);
  const cap = new THREE.Color(0x969ad6);
  const tree = new THREE.Color(0x6d71b8);
  for (const [x, z, y, s] of defs) {
    const depth = s * (0.95 + rnd() * 0.35);
    const topR = s * (1.45 + rnd() * 0.45);
    const upper = new THREE.CylinderGeometry(topR * 0.9, topR * 0.64, depth * 0.42, 11, 2);
    upper.translate(0, -depth * 0.21, 0);
    upper.translate(x, y, z);
    parts.push(paintGeo(upper, rock, cap, tree, 0.0));
    const mid = new THREE.CylinderGeometry(topR * 0.63, topR * 0.26, depth * 0.36, 10, 1);
    mid.translate(0, -depth * 0.6, 0);
    mid.translate(x, y, z);
    parts.push(paintGeo(mid, rock, cap, tree, 0.0));
    const lower = new THREE.ConeGeometry(topR * 0.26, depth * 0.34, 9, 1);
    lower.rotateX(Math.PI);
    lower.translate(0, -depth * 0.95, 0);
    lower.translate(x, y, z);
    parts.push(paintGeo(lower, rock, cap, tree, 0.0));
    const capG = new THREE.CylinderGeometry(topR * 1.04, topR * 0.94, 0.6, 12, 1);
    capG.translate(0, 0.22, 0);
    capG.translate(x, y, z);
    parts.push(paintGeo(capG, rock, cap, tree, 1.0));
    const nTrees = 3 + Math.floor(rnd() * 3);
    for (let t = 0; t < nTrees; t++) {
      const a = rnd() * Math.PI * 2;
      const rr = topR * (0.1 + rnd() * 0.65);
      const th = s * (0.3 + rnd() * 0.35);
      const tx = x + Math.cos(a) * rr;
      const tz = z + Math.sin(a) * rr;
      const trunk = new THREE.CylinderGeometry(0.12 * s, 0.22 * s, th * 0.6, 5);
      trunk.translate(0, th * 0.3, 0);
      trunk.translate(tx, y + 0.35, tz);
      parts.push(paintGeo(trunk, tree, tree, tree, 2.0));
      const crown = new THREE.IcosahedronGeometry(th * 0.62, 1);
      crown.scale(1.0, 0.85, 1.0);
      crown.translate(tx, y + 0.35 + th * 0.72, tz);
      parts.push(paintGeo(crown, tree, cap, tree, 2.0));
      const crown2 = new THREE.IcosahedronGeometry(th * 0.42, 1);
      crown2.scale(1.0, 0.8, 1.0);
      crown2.translate(tx + th * 0.35, y + 0.35 + th * 0.45, tz - th * 0.2);
      parts.push(paintGeo(crown2, tree, cap, tree, 2.0));
    }
  }
  const merged = mergeGeometries(parts, false)!;
  parts.forEach((p) => p.dispose());
  return merged;
}

function paintGeo(
  geo: THREE.BufferGeometry,
  a: THREE.Color,
  b: THREE.Color,
  c: THREE.Color,
  mode: number
): THREE.BufferGeometry {
  let g = geo;
  if (g.index) {
    const non = g.toNonIndexed();
    g.dispose();
    g = non;
  }
  for (const key of Object.keys(g.attributes)) {
    if (key !== 'position' && key !== 'normal') g.deleteAttribute(key);
  }
  if (!g.attributes.normal) g.computeVertexNormals();
  const count = g.attributes.position.count;
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    let cc: THREE.Color;
    if (mode === 1.0) cc = b;
    else if (mode === 2.0) cc = c;
    else {
      const y = g.attributes.position.getY(i);
      cc = y > -0.5 ? a.clone().lerp(b, 0.45) : a;
    }
    colors[i * 3] = cc.r;
    colors[i * 3 + 1] = cc.g;
    colors[i * 3 + 2] = cc.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return g;
}
