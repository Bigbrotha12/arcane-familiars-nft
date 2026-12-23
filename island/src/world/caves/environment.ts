import * as THREE from 'three';
import { CAVE_ISLET_DEFS, CAVES_BRIDGES, boundaryRadius } from './layout.ts';
import { CAVES_UNIFORMS, cavesNoiseGLSL } from './uniforms.ts';
import { distToSegment, mulberry32 } from '../noise.ts';
import { createCaveToonMaterial } from './toon.ts';
import { getGradientMap } from '../toon.ts';

export interface CaveEnvironmentView {
  root: THREE.Group;
}

const ROUTE_CX = -10;
const ROUTE_CZ = -5;

const MID_COLUMNS: readonly [number, number, number, number][] = [
  [14, -14, 4.6, 38],
  [4, -68, 5.6, 46],
  [-42, -60, 5.0, 44],
  [35, -44, 4.6, 40],
  [-78, -8, 5.2, 44],
  [-86, 36, 5.0, 42],
  [62, -20, 5.4, 44],
  [-12, -70, 4.2, 42],
];

function cameraPositions(): { x: number; y: number; z: number }[] {
  return CAVE_ISLET_DEFS.map((def) => {
    const shift = Math.min(6.4, Math.max(0, def.radius - 12) + 2.3);
    const zoom = def.index === 4 ? 1.35 : 1;
    return { x: def.x, y: 18.5 * zoom, z: def.z - shift + 15.5 * zoom };
  });
}

function glslHex(hex: number): string {
  const c = new THREE.Color(hex);
  return `vec3(${c.r.toFixed(4)}, ${c.g.toFixed(4)}, ${c.b.toFixed(4)})`;
}

function appendColumn(
  pos: number[],
  col: number[],
  idx: number[],
  x: number,
  z: number,
  baseY: number,
  topY: number,
  baseR: number,
  topR: number,
  seed: number,
  sides: number,
  levels: number,
  cLow: THREE.Color,
  cHigh: THREE.Color
): void {
  const base = pos.length / 3;
  const bandSeed = seed * 2.7;
  for (let l = 0; l <= levels; l++) {
    const t = l / levels;
    const y = baseY + (topY - baseY) * t;
    const prof =
      baseR * (1 - t) +
      topR * t +
      Math.sin(t * 6.0 + seed * 3.1) * baseR * 0.17 +
      Math.sin(t * 13.0 + seed * 1.4) * baseR * 0.06;
    const driftX = Math.sin(t * 2.2 + seed * 1.7) * baseR * 0.5;
    const driftZ = Math.cos(t * 1.9 + seed * 2.3) * baseR * 0.5;
    const shadeT = Math.min(1, Math.max(0, (y + 16) / 46));
    const band = 0.5 + 0.5 * Math.sin(t * 11.0 + bandSeed);
    const band2 = 0.5 + 0.5 * Math.sin(t * 23.0 + bandSeed * 1.7);
    for (let s = 0; s < sides; s++) {
      const a = (s / sides) * Math.PI * 2;
      const lump = 1 + 0.17 * Math.sin(a * 3 + seed + l * 1.4) + 0.09 * Math.sin(a * 5 - seed * 2.0 + t * 5);
      pos.push(x + driftX + Math.cos(a) * prof * lump, y, z + driftZ + Math.sin(a) * prof * lump);
      const c = cLow.clone().lerp(cHigh, shadeT * 0.75);
      c.multiplyScalar(0.8 + 0.28 * Math.sin(a * 2.5 + l * 1.9 + seed) + 0.18 * (band - 0.5));
      if (band > 0.82) c.lerp(new THREE.Color(0x5d58b8), 0.32);
      if (band2 > 0.9) c.lerp(new THREE.Color(0x6fc9c8), 0.16);
      col.push(c.r, c.g, c.b);
    }
  }
  for (let l = 0; l < levels; l++) {
    for (let s = 0; s < sides; s++) {
      const s1 = (s + 1) % sides;
      const a = base + l * sides + s;
      const b = base + l * sides + s1;
      const c = base + (l + 1) * sides + s;
      const d = base + (l + 1) * sides + s1;
      idx.push(a, b, c, b, d, c);
    }
  }
  const topCenter = pos.length / 3;
  const tEnd = 1;
  pos.push(
    x + Math.sin(tEnd * 2.2 + seed * 1.7) * baseR * 0.5,
    topY + baseR * 0.18,
    z + Math.cos(tEnd * 1.9 + seed * 2.3) * baseR * 0.5
  );
  col.push(cHigh.r * 0.8, cHigh.g * 0.8, cHigh.b * 0.8);
  const topRing = base + levels * sides;
  for (let s = 0; s < sides; s++) {
    idx.push(topRing + s, topRing + ((s + 1) % sides), topCenter);
  }
}

function appendStalactite(
  pos: number[],
  col: number[],
  idx: number[],
  x: number,
  z: number,
  topY: number,
  length: number,
  topR: number,
  seed: number,
  sides: number,
  cLow: THREE.Color,
  cHigh: THREE.Color
): void {
  const base = pos.length / 3;
  const levels = 6;
  for (let l = 0; l <= levels; l++) {
    const t = l / levels;
    const y = topY - length * t;
    const r =
      topR *
      Math.pow(1 - t, 0.78) *
      (1 + 0.16 * Math.sin(t * 6.5 + seed * 2.3)) *
      (0.94 + 0.1 * Math.sin(t * 13 + seed));
    for (let s = 0; s < sides; s++) {
      const a = (s / sides) * Math.PI * 2;
      const lump = 1 + 0.12 * Math.sin(a * 3 + seed + t * 5);
      pos.push(x + Math.cos(a) * r * lump, y, z + Math.sin(a) * r * lump);
      const c = cLow.clone().lerp(cHigh, t * 0.75);
      c.multiplyScalar(0.8 + 0.22 * Math.sin(a * 2.5 + seed + t * 3.0));
      col.push(c.r, c.g, c.b);
    }
  }
  const tip = pos.length / 3;
  pos.push(x + (hashf(seed, 3) - 0.5) * topR * 0.4, topY - length * 1.05, z + (hashf(seed, 7) - 0.5) * topR * 0.4);
  col.push(cLow.r, cLow.g, cLow.b);
  for (let l = 0; l < levels; l++) {
    for (let s = 0; s < sides; s++) {
      const s1 = (s + 1) % sides;
      const a = base + l * sides + s;
      const b = base + l * sides + s1;
      const c = base + (l + 1) * sides + s;
      const d = base + (l + 1) * sides + s1;
      idx.push(a, b, c, b, d, c);
    }
  }
  const last = base + levels * sides;
  for (let s = 0; s < sides; s++) {
    idx.push(last + s, last + ((s + 1) % sides), tip);
  }
}

function hashf(a: number, b: number): number {
  let h = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export function createCaveEnvironment(quality: 'high' | 'low', lakeY: number): CaveEnvironmentView {
  const root = new THREE.Group();
  root.name = 'cave_environment';
  const rnd = mulberry32(20261);
  const cams = cameraPositions();

  // ---------------- lake ----------------
  const lakeGeo = new THREE.PlaneGeometry(520, 520, 1, 1);
  lakeGeo.rotateX(-Math.PI / 2);
  lakeGeo.translate(ROUTE_CX, lakeY, ROUTE_CZ);
  const lakeMat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: CAVES_UNIFORMS.uTime,
      uCenter: CAVES_UNIFORMS.uCenter,
      uIsletRadius: CAVES_UNIFORMS.uIsletRadius,
      uBloom: CAVES_UNIFORMS.uBloom,
    },
    vertexShader: /* glsl */ `
      varying vec3 vWPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec2 uCenter[5];
      uniform float uIsletRadius[5];
      uniform float uBloom[5];
      varying vec3 vWPos;
      ${cavesNoiseGLSL}
      const vec3 cDeep = ${glslHex(0x0a3550)};
      const vec3 cMid = ${glslHex(0x136a83)};
      const vec3 cTeal = ${glslHex(0x27c8bc)};
      const vec3 cBright = ${glslHex(0xa8fbe8)};
      const vec3 cFog = ${glslHex(0x17123f)};
      void main() {
        vec2 p = vWPos.xz;
        vec2 q = p * 0.055;
        q += 0.18 * vec2(sin(q.y * 1.7 + uTime * 0.11), cos(q.x * 1.3 - uTime * 0.09));
        float w1 = caveNoise(q * 2.2 + vec2(uTime * 0.07, 0.0));
        float w2 = caveNoise(caveRot2(q * 3.1) + vec2(0.0, -uTime * 0.05));
        float caust = pow(1.0 - abs(w1 * 2.0 - 1.0), 4.0);
        float caust2 = pow(1.0 - abs(w2 * 2.0 - 1.0), 5.0);
        float swirl = caveFbm(q * 0.8 + vec2(uTime * 0.02, 0.0));
        vec3 col = mix(cDeep, cMid, smoothstep(0.25, 0.78, swirl));
        col = mix(col, cTeal, caust * 0.5 + caust2 * 0.32);
        col += cBright * pow(caust * caust2, 1.4) * 0.5;
        col += cBright * smoothstep(0.92, 0.985, caveNoise(p * 0.9 + vec2(uTime * 0.12))) * 0.16;
        float motion = 0.85 + 0.15 * sin(uTime * 0.5 + p.x * 0.1 + p.y * 0.08);
        col *= motion;
        for (int i = 0; i < 5; i++) {
          float d = distance(p, uCenter[i]);
          float R = uIsletRadius[i];
          float inside = 1.0 - smoothstep(R * 0.8, R * 1.18, d);
          col *= mix(1.0, 0.42, inside);
          float halo = (1.0 - smoothstep(R * 1.08, R * 1.75, d)) * smoothstep(R * 0.98, R * 1.16, d);
          col += mix(cTeal, cBright, 0.3) * halo * (0.2 + 0.15 * sin(uTime * 0.7 + float(i))) * (0.5 + 0.5 * uBloom[i]);
        }
        float dist = distance(cameraPosition, vWPos);
        float fogF = smoothstep(75.0, 260.0, dist);
        col = mix(col, cFog, fogF);
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const lake = new THREE.Mesh(lakeGeo, lakeMat);
  lake.name = 'cave_lake';
  root.add(lake);

  // ---------------- mist ----------------
  const mistGeo = new THREE.PlaneGeometry(420, 420, 1, 1);
  mistGeo.rotateX(-Math.PI / 2);
  mistGeo.translate(ROUTE_CX, lakeY + 1.7, ROUTE_CZ);
  const mistMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: CAVES_UNIFORMS.uTime,
    },
    vertexShader: /* glsl */ `
      varying vec3 vWPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      varying vec3 vWPos;
      ${cavesNoiseGLSL}
      const vec3 mistA = ${glslHex(0x9fe8e0)};
      const vec3 mistB = ${glslHex(0x8d86e8)};
      void main() {
        vec2 p = vWPos.xz * 0.028;
        vec2 drift = vec2(uTime * 0.018, uTime * 0.011);
        float n = caveFbm(p * 1.3 + drift) * 0.62 + caveFbm(caveRot2(p * 2.4) - drift * 1.7) * 0.38;
        float n2 = caveFbm(p * 0.75 - drift * 0.6 + vec2(4.0, 2.0));
        float cloud = smoothstep(0.44, 0.8, n * 0.7 + n2 * 0.3);
        float distC = distance(vWPos.xz, vec2(${ROUTE_CX.toFixed(1)}, ${ROUTE_CZ.toFixed(1)}));
        float regionFade = 1.0 - smoothstep(60.0, 175.0, distC);
        float a = cloud * 0.23 * regionFade;
        vec3 col = mix(mistA, mistB, smoothstep(0.3, 0.8, n2));
        col *= 0.7 + 0.3 * cloud;
        if (a < 0.004) discard;
        gl_FragColor = vec4(col, a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const mist = new THREE.Mesh(mistGeo, mistMat);
  mist.name = 'cave_mist';
  mist.renderOrder = 1;
  root.add(mist);

  // ---------------- background columns and stalactites ----------------
  const bpos: number[] = [];
  const bcol: number[] = [];
  const bidx: number[] = [];
  const cLow = new THREE.Color(0x1b1748);
  const cHigh = new THREE.Color(0x453d98);
  const sLow = new THREE.Color(0x443a89);
  const sHigh = new THREE.Color(0x1c174a);
  const sides = quality === 'high' ? 10 : 7;
  const levels = quality === 'high' ? 8 : 5;

  interface NearCol {
    x: number;
    z: number;
    r: number;
    topY: number;
    seed: number;
  }
  const nearCols: NearCol[] = [];
  for (const [x, z, r, h] of MID_COLUMNS) {
    nearCols.push({ x, z, r, topY: -lakeY + h, seed: x * 0.13 + z * 0.07 });
  }
  const blockedByBridges = (x: number, z: number, clearance: number): boolean => {
    for (const br of CAVES_BRIDGES) {
      if (distToSegment(x, z, br.colStartX, br.colStartZ, br.colEndX, br.colEndZ).dist < clearance) return true;
    }
    return false;
  };
  const blockedByIslets = (x: number, z: number, pad: number): boolean => {
    for (const def of CAVE_ISLET_DEFS) {
      const a = Math.atan2(z - def.z, x - def.x);
      if (Math.hypot(x - def.x, z - def.z) < boundaryRadius(def.index, a) + pad) return true;
    }
    return false;
  };
  const blockedByCameras = (x: number, z: number, pad: number): boolean => {
    for (const c of cams) {
      if (Math.hypot(x - c.x, z - c.z) < pad) return true;
    }
    return false;
  };

  for (const def of CAVE_ISLET_DEFS) {
    const wanted = quality === 'high' ? 3 : 2;
    let placed = 0;
    for (let t = 0; t < 90 && placed < wanted; t++) {
      const a = -Math.PI / 2 + (rnd() * 2 - 1) * 2.05;
      const dist = boundaryRadius(def.index, a) + 4.0 + rnd() * 6.0;
      const x = def.x + Math.cos(a) * dist;
      const z = def.z + Math.sin(a) * dist;
      const r = 2.6 + rnd() * 2.2;
      if (
        blockedByIslets(x, z, r + 2.6) &&
        Math.hypot(x - def.x, z - def.z) < boundaryRadius(def.index, Math.atan2(z - def.z, x - def.x)) + r + 2.2
      )
        continue;
      if (blockedByIslets(x, z, r * 0.6 + 2.0)) continue;
      if (blockedByBridges(x, z, r + 3.0)) continue;
      if (blockedByCameras(x, z, r + 9)) continue;
      let overlap = false;
      for (const c of nearCols) {
        if (Math.hypot(c.x - x, c.z - z) < (c.r + r) * 1.15) overlap = true;
      }
      if (overlap) continue;
      nearCols.push({ x, z, r, topY: 8 + rnd() * 18, seed: placed * 3.1 + def.index * 7.7 + rnd() * 4 });
      placed++;
    }
  }

  interface NearStal {
    x: number;
    z: number;
    topY: number;
    tipY: number;
    topR: number;
    seed: number;
  }
  const nearStals: NearStal[] = [];
  for (const def of CAVE_ISLET_DEFS) {
    const wanted = quality === 'high' ? 3 : 2;
    let placed = 0;
    for (let t = 0; t < 110 && placed < wanted; t++) {
      const a = -Math.PI / 2 + (rnd() * 2 - 1) * 2.15;
      const dist = boundaryRadius(def.index, a) + 4.4 + rnd() * 6.2;
      const x = def.x + Math.cos(a) * dist;
      const z = def.z + Math.sin(a) * dist;
      const topR = 2.4 + rnd() * 2.2;
      const tipY = -13 + rnd() * 10;
      const topY = 27 + rnd() * 12;
      if (blockedByIslets(x, z, topR * 0.55 + 2.4)) continue;
      if (blockedByBridges(x, z, topR + 3.2)) continue;
      if (blockedByCameras(x, z, topR + 9)) continue;
      let overlap = false;
      for (const c of nearCols) {
        if (Math.hypot(c.x - x, c.z - z) < (c.r * 0.7 + topR) * 0.95) overlap = true;
      }
      for (const o of nearStals) {
        if (Math.hypot(o.x - x, o.z - z) < (o.topR + topR) * 0.8) overlap = true;
      }
      if (overlap) continue;
      nearStals.push({ x, z, topY, tipY, topR, seed: placed * 4.7 + def.index * 5.3 + rnd() * 8 });
      placed++;
    }
  }

  for (const c of nearCols) {
    appendColumn(
      bpos,
      bcol,
      bidx,
      c.x,
      c.z,
      lakeY - 2,
      c.topY,
      c.r,
      c.r * (0.86 + 0.12 * hashf(c.seed * 10, 3)),
      c.seed,
      sides,
      levels,
      cLow,
      cHigh
    );
  }
  for (const snt of nearStals) {
    appendStalactite(
      bpos,
      bcol,
      bidx,
      snt.x,
      snt.z,
      snt.topY,
      snt.topY - snt.tipY,
      snt.topR,
      snt.seed,
      Math.max(6, sides - 1),
      sHigh,
      sLow
    );
    if (quality === 'high' && hashf(snt.seed * 3, 7) > 0.4) {
      const a2 = hashf(snt.seed * 5, 9) * 6.28;
      appendStalactite(
        bpos,
        bcol,
        bidx,
        snt.x + Math.cos(a2) * snt.topR * 0.9,
        snt.z + Math.sin(a2) * snt.topR * 0.9,
        snt.topY + 2,
        (snt.topY - snt.tipY) * 0.62,
        snt.topR * 0.52,
        snt.seed + 5,
        Math.max(5, sides - 3),
        sHigh,
        sLow
      );
    }
  }

  const ringCount = quality === 'high' ? 16 : 9;
  for (let k = 0; k < ringCount; k++) {
    const a = (k / ringCount) * Math.PI * 2 + (rnd() - 0.5) * 0.2;
    const rad = 72 + rnd() * 62;
    const x = ROUTE_CX + Math.cos(a) * rad;
    const z = ROUTE_CZ + Math.sin(a) * rad;
    if (blockedByCameras(x, z, 20)) continue;
    const r = 4.4 + rnd() * 5.2;
    if (blockedByIslets(x, z, r + 2)) continue;
    const topY = 38 + rnd() * 42;
    appendColumn(
      bpos,
      bcol,
      bidx,
      x,
      z,
      lakeY - 2,
      topY,
      r,
      r * (0.86 + rnd() * 0.16),
      k * 1.37 + rnd() * 5,
      sides,
      levels,
      cLow,
      cHigh
    );
  }

  const farStalCount = quality === 'high' ? 16 : 9;
  let farPlaced = 0;
  for (let t = 0; t < farStalCount * 12 && farPlaced < farStalCount; t++) {
    const a = rnd() * Math.PI * 2;
    const rad = 44 + rnd() * 62;
    const x = ROUTE_CX + Math.cos(a) * rad;
    const z = ROUTE_CZ + Math.sin(a) * rad;
    const topR = 2.4 + rnd() * 3.0;
    const topY = 26 + rnd() * 20;
    const tipY = -14 + rnd() * 14;
    if (topY - tipY < 18) continue;
    if (blockedByIslets(x, z, topR * 0.55 + 3.2)) continue;
    if (blockedByBridges(x, z, topR + 3.5)) continue;
    if (blockedByCameras(x, z, topR + 10)) continue;
    let overlap = false;
    for (const o of nearStals) {
      if (Math.hypot(o.x - x, o.z - z) < (o.topR + topR) * 0.85) overlap = true;
    }
    for (const c of nearCols) {
      if (Math.hypot(c.x - x, c.z - z) < (c.r * 0.7 + topR) * 0.9) overlap = true;
    }
    if (overlap) continue;
    appendStalactite(
      bpos,
      bcol,
      bidx,
      x,
      z,
      topY,
      topY - tipY,
      topR,
      farPlaced * 2.7 + rnd() * 9,
      Math.max(6, sides - 2),
      sHigh,
      sLow
    );
    farPlaced++;
  }

  const bgGeo = new THREE.BufferGeometry();
  bgGeo.setAttribute('position', new THREE.Float32BufferAttribute(bpos, 3));
  bgGeo.setAttribute('color', new THREE.Float32BufferAttribute(bcol, 3));
  bgGeo.setIndex(bidx);
  bgGeo.computeVertexNormals();
  const bgMat = new THREE.MeshToonMaterial({
    vertexColors: true,
    gradientMap: getGradientMap(),
    fog: true,
  });
  (bgMat as THREE.MeshToonMaterial & { flatShading: boolean }).flatShading = true;
  bgMat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = CAVES_UNIFORMS.uTime;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vWPos;`
      )
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
{
  vec4 wp = vec4(transformed, 1.0);
  wp = modelMatrix * wp;
  vWPos = wp.xyz;
}`
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vWPos;`
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
{
  float depthShade = 0.84 + 0.34 * smoothstep(-20.0, 30.0, vWPos.y);
  diffuseColor.rgb *= depthShade;
}`
      );
  };
  bgMat.customProgramCacheKey = () => 'caves_background';
  const bgMesh = new THREE.Mesh(bgGeo, bgMat);
  bgMesh.name = 'cave_background_rock';
  bgMesh.frustumCulled = false;
  root.add(bgMesh);

  // ---------------- crystals clinging to the near backdrop columns ----------------
  const cp: number[] = [];
  const cc: number[] = [];
  const ci: number[] = [];
  const crystalHues = [0x2fe6d0, 0x9578ff, 0xff6fc0, 0xc8f0ff] as const;
  const appendEnvShard = (
    x: number,
    y: number,
    z: number,
    rad: number,
    h: number,
    tx: number,
    tz: number,
    rotY: number,
    hex: number,
    seed: number
  ): void => {
    const base = new THREE.Color(hex).multiplyScalar(0.8);
    const mat = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(tx, rotY, tz, 'YXZ'));
    const origin = new THREE.Vector3(x, y, z);
    const ringA: THREE.Vector3[] = [];
    const ringB: THREE.Vector3[] = [];
    const tip = new THREE.Vector3(0, h, 0).applyMatrix4(mat).add(origin);
    const v3 = new THREE.Vector3();
    const sd = 5;
    for (let s = 0; s < sd; s++) {
      const ang = (s / sd) * Math.PI * 2 + seed * 0.6;
      const r0 = rad * (0.7 + 0.1 * hashf(seed, s));
      const r1 = rad * (0.96 + 0.1 * hashf(seed + 3, s));
      v3.set(Math.cos(ang) * r0, 0, Math.sin(ang) * r0)
        .applyMatrix4(mat)
        .add(origin);
      ringA.push(v3.clone());
      v3.set(Math.cos(ang) * r1, h * 0.55, Math.sin(ang) * r1)
        .applyMatrix4(mat)
        .add(origin);
      ringB.push(v3.clone());
    }
    const tmp = new THREE.Color();
    const addTri = (
      p0: THREE.Vector3,
      p1: THREE.Vector3,
      p2: THREE.Vector3,
      s0: number,
      s1: number,
      s2: number
    ): void => {
      const start = cp.length / 3;
      cp.push(p0.x, p0.y, p0.z, p1.x, p1.y, p1.z, p2.x, p2.y, p2.z);
      tmp.copy(base).multiplyScalar(s0);
      cc.push(tmp.r, tmp.g, tmp.b);
      tmp.copy(base).multiplyScalar(s1);
      cc.push(tmp.r, tmp.g, tmp.b);
      tmp.copy(base).multiplyScalar(s2);
      cc.push(tmp.r, tmp.g, tmp.b);
      ci.push(start, start + 1, start + 2);
    };
    for (let s = 0; s < sd; s++) {
      const s1 = (s + 1) % sd;
      const sh = 0.86 + 0.22 * hashf(seed + 7, s);
      addTri(ringA[s]!, ringB[s]!, ringA[s1]!, 0.55 * sh, 0.86 * sh, 0.55 * sh);
      addTri(ringA[s1]!, ringB[s]!, ringB[s1]!, 0.55 * sh, 0.86 * sh, 0.86 * sh);
      addTri(ringB[s]!, tip, ringB[s1]!, 0.95 * sh, 1.32 * sh, 0.95 * sh);
    }
  };
  for (let k = 0; k < nearCols.length; k++) {
    const c = nearCols[k]!;
    let faceAng = 0;
    let bestD = Infinity;
    for (const cam of cams) {
      const dd = Math.hypot(cam.x - c.x, cam.z - c.z);
      if (dd < bestD) {
        bestD = dd;
        faceAng = Math.atan2(cam.z - c.z, cam.x - c.x);
      }
    }
    if (hashf(k * 7 + 3, 11) > 0.86) continue;
    const clusters = hashf(k, 17) > 0.35 ? 2 : 1;
    for (let q = 0; q < clusters; q++) {
      const sa = faceAng + (hashf(k * 5 + q * 11, 7) - 0.5) * 1.5;
      const cy = -12 + hashf(k * 3 + q * 5, 23) * (q === 0 ? 11 : 14);
      const off = c.r * (0.86 + 0.08 * hashf(k, q));
      const bx = c.x + Math.cos(sa) * off;
      const bz = c.z + Math.sin(sa) * off;
      const hue = crystalHues[Math.floor(hashf(k + q * 3, 31) * crystalHues.length)]!;
      const shards = 2 + Math.floor(hashf(k + q * 7, 41) * 3);
      for (let s = 0; s < shards; s++) {
        const a2 = sa + (hashf(k * 11 + q * 3 + s, 13) - 0.5) * 1.1;
        appendEnvShard(
          bx + Math.cos(a2) * 0.35 * s,
          cy + hashf(s + k, 2) * 1.2,
          bz + Math.sin(a2) * 0.35 * s,
          0.28 + hashf(k + s, 5) * 0.34,
          1.2 + hashf(q * 3 + s, 9) * 1.9,
          Math.cos(a2) * (0.35 + hashf(s, 6) * 0.35),
          Math.sin(a2) * (0.35 + hashf(s, 7) * 0.35),
          a2,
          s === 0 ? hue : crystalHues[Math.floor(hashf(k + q + s, 19) * crystalHues.length)]!,
          k * 17 + q * 5 + s
        );
      }
    }
  }
  if (cp.length > 0) {
    const cgeo = new THREE.BufferGeometry();
    cgeo.setAttribute('position', new THREE.Float32BufferAttribute(cp, 3));
    cgeo.setAttribute('color', new THREE.Float32BufferAttribute(cc, 3));
    cgeo.setIndex(ci);
    cgeo.computeVertexNormals();
    const cmat = createCaveToonMaterial({
      vertexColors: true,
      flatShading: true,
      islet: -1,
      crystal: true,
      emissiveStrength: 0.85,
      rim: 0.16,
    });
    const cmesh = new THREE.Mesh(cgeo, cmat);
    cmesh.name = 'cave_far_crystals';
    cmesh.frustumCulled = false;
    root.add(cmesh);
  }

  // ---------------- far crystal stars ----------------
  const starCount = quality === 'high' ? 480 : 250;
  const sPos = new Float32Array(starCount * 3);
  const sSeed = new Float32Array(starCount * 3);
  for (let i = 0; i < starCount; i++) {
    const a = rnd() * Math.PI * 2;
    const rad = 30 + rnd() * 135;
    sPos[i * 3] = ROUTE_CX + Math.cos(a) * rad;
    sPos[i * 3 + 1] = -16 + Math.pow(rnd(), 1.15) * 30;
    sPos[i * 3 + 2] = ROUTE_CZ + Math.sin(a) * rad;
    sSeed[i * 3] = rnd();
    sSeed[i * 3 + 1] = rnd();
    sSeed[i * 3 + 2] = rnd();
  }
  const sGeo = new THREE.BufferGeometry();
  sGeo.setAttribute('position', new THREE.BufferAttribute(sPos, 3));
  sGeo.setAttribute('aSeed', new THREE.BufferAttribute(sSeed, 3));
  const sMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: { uTime: CAVES_UNIFORMS.uTime },
    vertexShader: /* glsl */ `
      uniform float uTime;
      attribute vec3 aSeed;
      varying float vAlpha;
      varying float vHue;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        float dist = max(1.0, -mv.z);
        float tw = 0.45 + 0.55 * pow(max(0.0, sin(uTime * (0.5 + aSeed.x * 1.3) + aSeed.y * 19.0)), 3.0);
        gl_PointSize = clamp((6.0 + aSeed.z * 11.0) * (95.0 / dist), 1.5, 15.0);
        vAlpha = (0.4 + 0.6 * tw) * smoothstep(200.0, 70.0, dist);
        vHue = aSeed.z;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      varying float vAlpha;
      varying float vHue;
      void main() {
        vec2 q = gl_PointCoord - 0.5;
        float d = length(q);
        float core = 1.0 - smoothstep(0.04, 0.2, d);
        float halo = 1.0 - smoothstep(0.1, 0.5, d);
        float a = (core * 0.9 + halo * 0.35) * vAlpha;
        if (a < 0.01) discard;
        vec3 c = mix(vec3(0.45, 1.0, 0.92), vec3(0.72, 0.6, 1.0), smoothstep(0.0, 0.4, vHue));
        c = mix(c, vec3(1.0, 0.62, 0.84), smoothstep(0.4, 0.75, vHue));
        c = mix(c, vec3(1.0, 0.96, 0.86), smoothstep(0.75, 1.0, vHue));
        gl_FragColor = vec4(c * (0.8 + core * 0.6), a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const stars = new THREE.Points(sGeo, sMat);
  stars.frustumCulled = false;
  stars.renderOrder = 3;
  stars.name = 'cave_far_stars';
  root.add(stars);

  // ---------------- drifting light motes ----------------
  const moteCount = quality === 'high' ? 300 : 160;
  const mPos = new Float32Array(moteCount * 3);
  const mSeed = new Float32Array(moteCount * 3);
  const weights = CAVE_ISLET_DEFS.map((d) => d.radius * d.radius);
  const weightSum = weights.reduce((a, b) => a + b, 0);
  for (let i = 0; i < moteCount; i++) {
    let pick = rnd() * weightSum;
    let idx = 0;
    for (let k = 0; k < weights.length; k++) {
      pick -= weights[k]!;
      if (pick <= 0) {
        idx = k;
        break;
      }
    }
    const def = CAVE_ISLET_DEFS[idx]!;
    const a = rnd() * Math.PI * 2;
    const rr = Math.sqrt(rnd()) * def.radius * 0.92;
    mPos[i * 3] = def.x + Math.cos(a) * rr;
    mPos[i * 3 + 1] = 0.4 + rnd() * 4.2;
    mPos[i * 3 + 2] = def.z + Math.sin(a) * rr;
    mSeed[i * 3] = rnd();
    mSeed[i * 3 + 1] = rnd();
    mSeed[i * 3 + 2] = idx;
  }
  const mGeo = new THREE.BufferGeometry();
  mGeo.setAttribute('position', new THREE.BufferAttribute(mPos, 3));
  mGeo.setAttribute('aSeed', new THREE.BufferAttribute(mSeed, 3));
  const mMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: CAVES_UNIFORMS.uTime,
      uCenter: CAVES_UNIFORMS.uCenter,
      uIsletRadius: CAVES_UNIFORMS.uIsletRadius,
      uBloom: CAVES_UNIFORMS.uBloom,
    },
    vertexShader: /* glsl */ `
      attribute vec3 aSeed;
      varying float vAlpha;
      varying float vHue;
      ${bloomDeclOnly()}
      void main() {
        float t = uTime;
        int idx = int(aSeed.z + 0.5);
        float lb = caveLocalBloom(position.xz, idx);
        vec3 p = position;
        p.x += sin(t * (0.35 + aSeed.x * 0.35) + aSeed.y * 6.2831) * 1.1;
        p.z += cos(t * (0.3 + aSeed.y * 0.35) + aSeed.x * 6.2831) * 1.1;
        p.y += sin(t * (0.45 + aSeed.z * 0.2) + aSeed.x * 13.0) * 0.5;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        float dist = max(1.0, -mv.z);
        float blink = 0.35 + 0.65 * pow(max(0.0, sin(t * (0.9 + aSeed.x * 1.5) + aSeed.y * 21.0)), 2.0);
        gl_PointSize = clamp((5.0 + aSeed.y * 7.0) * (30.0 / dist), 1.4, 11.0);
        vAlpha = (0.22 + 0.78 * lb) * (0.35 + 0.65 * blink) * smoothstep(70.0, 18.0, dist);
        vHue = aSeed.y;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      varying float vAlpha;
      varying float vHue;
      void main() {
        vec2 q = gl_PointCoord - 0.5;
        float d = length(q);
        float core = 1.0 - smoothstep(0.04, 0.22, d);
        float halo = 1.0 - smoothstep(0.12, 0.5, d);
        float a = (core * 0.85 + halo * 0.4) * vAlpha;
        if (a < 0.01) discard;
        vec3 c = mix(vec3(0.45, 1.0, 0.9), vec3(0.72, 0.62, 1.0), smoothstep(0.0, 0.4, vHue));
        c = mix(c, vec3(1.0, 0.64, 0.85), smoothstep(0.4, 0.78, vHue));
        c = mix(c, vec3(1.0, 0.96, 0.84), smoothstep(0.78, 1.0, vHue));
        gl_FragColor = vec4(c * (0.85 + core * 0.5), a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const motes = new THREE.Points(mGeo, mMat);
  motes.frustumCulled = false;
  motes.renderOrder = 6;
  motes.name = 'cave_motes';
  root.add(motes);

  return { root };
}

function bloomDeclOnly(): string {
  return /* glsl */ `
uniform float uTime;
uniform vec2 uCenter[5];
uniform float uIsletRadius[5];
uniform float uBloom[5];
float caveLocalBloom(vec2 p, int idx) {
  if (idx < 0) return 1.0;
  float d = distance(p, uCenter[idx]);
  float b = uBloom[idx];
  float waveR = b * (uIsletRadius[idx] * 1.2 + 4.0);
  float lb = 1.0 - smoothstep(waveR - 1.8, waveR + 1.8, d);
  return lb * smoothstep(0.0, 0.08, b);
}
`;
}
