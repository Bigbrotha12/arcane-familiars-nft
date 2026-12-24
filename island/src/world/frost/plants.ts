import * as THREE from 'three';
import type { FrostIsletDef } from './layout.ts';
import {
  FROST_BRIDGES,
  FROST_CURIO,
  FROST_ECHO,
  FROST_LANDMARKS,
  FROST_PATHS,
  FROST_ROCKS,
  FROST_SNOWMAN,
  PATH_WIDTH,
  boundaryRadius,
  insideIslet,
  pathDistanceAt,
} from './layout.ts';
import { FROST_PUSHERS, FROST_UNIFORMS, frostBloomUniformDecl, frostFunctions, glslHex } from './uniforms.ts';
import { focusConeGLSL, focusFadeGLSL, getGradientMap } from '../toon.ts';
import { mulberry32 } from '../noise.ts';

export interface FrostPlantsView {
  root: THREE.Group;
  setPushers(list: readonly { x: number; z: number; r: number }[]): void;
  clumpCount: number;
  flowerCount: number;
  pineCount: number;
}

interface FlowerBuf {
  pos: number[];
  col: number[];
  root: number[];
  idx: number[];
}

function newFlowerBuf(): FlowerBuf {
  return { pos: [], col: [], root: [], idx: [] };
}

function pushFlowerVert(
  buf: FlowerBuf,
  x: number,
  y: number,
  z: number,
  c: THREE.Color,
  rx: number,
  rz: number,
  phase: number
): number {
  const i = buf.pos.length / 3;
  buf.pos.push(x, y, z);
  buf.col.push(c.r, c.g, c.b);
  buf.root.push(rx, rz, phase);
  return i;
}

function addFlowerTri(buf: FlowerBuf, a: number, b: number, c: number): void {
  buf.idx.push(a, b, c);
}

function addBlade(
  buf: FlowerBuf,
  bx: number,
  bz: number,
  angle: number,
  height: number,
  width: number,
  bend: number,
  cBase: THREE.Color,
  cTip: THREE.Color,
  phase: number
): void {
  const dx = Math.cos(angle);
  const dz = Math.sin(angle);
  const px = -dz;
  const pz = dx;
  const w = width * 0.5;
  const b0 = pushFlowerVert(buf, bx - px * w, 0.01, bz - pz * w, cBase, bx, bz, phase);
  const b1 = pushFlowerVert(buf, bx + px * w, 0.01, bz + pz * w, cBase, bx, bz, phase);
  const m0 = pushFlowerVert(
    buf,
    bx + dx * bend * 0.4 - px * w * 0.7,
    height * 0.55,
    bz + dz * bend * 0.4 - pz * w * 0.7,
    cBase.clone().lerp(cTip, 0.5),
    bx,
    bz,
    phase
  );
  const m1 = pushFlowerVert(
    buf,
    bx + dx * bend * 0.4 + px * w * 0.7,
    height * 0.55,
    bz + dz * bend * 0.4 + pz * w * 0.7,
    cBase.clone().lerp(cTip, 0.5),
    bx,
    bz,
    phase
  );
  const tip = pushFlowerVert(buf, bx + dx * bend, height, bz + dz * bend, cTip, bx, bz, phase);
  addFlowerTri(buf, b0, b1, m1);
  addFlowerTri(buf, b0, m1, m0);
  addFlowerTri(buf, m0, m1, tip);
}

function addPetal(
  buf: FlowerBuf,
  cx: number,
  cy: number,
  cz: number,
  angle: number,
  len: number,
  width: number,
  lift: number,
  cA: THREE.Color,
  cB: THREE.Color,
  cTip: THREE.Color,
  rx: number,
  rz: number,
  phase: number
): void {
  const dx = Math.cos(angle);
  const dz = Math.sin(angle);
  const px = -dz;
  const pz = dx;
  const w = width * 0.5;
  const midX = cx + dx * len * 0.55;
  const midZ = cz + dz * len * 0.55;
  const midY = cy + lift * 0.6 + len * 0.16;
  const b0 = pushFlowerVert(buf, cx - px * w * 0.35, cy, cz - pz * w * 0.35, cA, rx, rz, phase);
  const b1 = pushFlowerVert(buf, cx + px * w * 0.35, cy, cz + pz * w * 0.35, cA, rx, rz, phase);
  const m0 = pushFlowerVert(buf, midX - px * w, midY, midZ - pz * w, cB, rx, rz, phase);
  const m1 = pushFlowerVert(buf, midX + px * w, midY, midZ + pz * w, cB, rx, rz, phase);
  const tip = pushFlowerVert(buf, cx + dx * len, cy + lift + len * 0.25, cz + dz * len, cTip, rx, rz, phase);
  addFlowerTri(buf, b0, b1, m1);
  addFlowerTri(buf, b0, m1, m0);
  addFlowerTri(buf, m0, m1, tip);
}

const STEM_BASE = new THREE.Color(0x3f7a58);
const STEM_TIP = new THREE.Color(0x79b878);
const GRASS_BASE = new THREE.Color(0x4a7f6a);
const GRASS_TIP = new THREE.Color(0xa9d6a0);
const CROCUS_A = new THREE.Color(0x5c46b8);
const CROCUS_B = new THREE.Color(0x8266dc);
const CROCUS_TIP = new THREE.Color(0xc0a8f6);
const CROCUS_EDGE = new THREE.Color(0xefd8f6);
const CROCUS_GOLD = new THREE.Color(0xffd166);
const DROP_A = new THREE.Color(0xb6cbe4);
const DROP_B = new THREE.Color(0xe8f0fc);
const DROP_TIP = new THREE.Color(0xf8fbff);

function addCrocus(buf: FlowerBuf, x: number, z: number, scale: number, phase: number): void {
  const h = (0.28 + 0.1 * (phase % 1)) * scale;
  const lean = phase * 6.2831;
  const tx = x + Math.cos(lean) * 0.04 * scale;
  const tz = z + Math.sin(lean) * 0.04 * scale;
  for (let k = 0; k < 3; k++) {
    const a = lean + k * 2.094 + 0.5;
    addBlade(buf, x, z, a, h * (0.78 + 0.1 * k), 0.075 * scale, 0.1 * scale, STEM_BASE, STEM_TIP, phase);
  }
  const petals = 6;
  for (let p = 0; p < petals; p++) {
    const a = (p / petals) * Math.PI * 2 + phase * 3.0;
    addPetal(
      buf,
      tx,
      h,
      tz,
      a,
      0.22 * scale,
      0.14 * scale,
      0.15 * scale,
      CROCUS_B,
      CROCUS_A,
      p % 2 === 0 ? CROCUS_TIP : CROCUS_EDGE,
      x,
      z,
      phase
    );
  }
  const cy = h + 0.11 * scale;
  const w = 0.06 * scale;
  const t0 = pushFlowerVert(buf, tx, cy + w, tz, CROCUS_GOLD, x, z, phase);
  const t1 = pushFlowerVert(buf, tx, cy - w * 0.5, tz, CROCUS_GOLD, x, z, phase);
  const t2 = pushFlowerVert(buf, tx + w, cy, tz, CROCUS_GOLD, x, z, phase);
  const t3 = pushFlowerVert(buf, tx - w, cy, tz, CROCUS_GOLD, x, z, phase);
  const t4 = pushFlowerVert(buf, tx, cy, tz + w, CROCUS_GOLD, x, z, phase);
  const t5 = pushFlowerVert(buf, tx, cy, tz - w, CROCUS_GOLD, x, z, phase);
  const ring = [t2, t4, t3, t5];
  for (let k = 0; k < 4; k++) {
    addFlowerTri(buf, t0, ring[k]!, ring[(k + 1) % 4]!);
    addFlowerTri(buf, t1, ring[(k + 1) % 4]!, ring[k]!);
  }
}

function addSnowdrop(buf: FlowerBuf, x: number, z: number, scale: number, phase: number): void {
  const h = (0.32 + 0.12 * (phase % 1)) * scale;
  const lean = phase * 6.2831 + 1.0;
  const tx = x + Math.cos(lean) * 0.06 * scale;
  const tz = z + Math.sin(lean) * 0.06 * scale;
  // arching stem and two slim leaves
  for (let k = 0; k < 2; k++) {
    const a = lean + Math.PI + (k === 0 ? -0.5 : 0.5);
    addBlade(buf, x, z, a, h * 0.75, 0.065 * scale, 0.14 * scale, STEM_BASE, STEM_TIP, phase);
  }
  const stem = pushFlowerVert(buf, x, 0.01, z, STEM_BASE, x, z, phase);
  const mid = pushFlowerVert(buf, x + Math.cos(lean) * 0.03, h * 0.6, z + Math.sin(lean) * 0.03, STEM_TIP, x, z, phase);
  const top = pushFlowerVert(buf, tx, h, tz, STEM_TIP, x, z, phase);
  const sW = 0.045 * scale;
  const l = pushFlowerVert(buf, x - sW, 0.01, z, STEM_BASE, x, z, phase);
  const r = pushFlowerVert(buf, x + sW, 0.01, z, STEM_BASE, x, z, phase);
  addFlowerTri(buf, stem, mid, l);
  addFlowerTri(buf, stem, r, mid);
  addFlowerTri(buf, l, mid, top);
  addFlowerTri(buf, mid, r, top);
  // three hanging white petals
  for (let p = 0; p < 3; p++) {
    const a = (p / 3) * Math.PI * 2 + phase * 2.0;
    addPetal(buf, tx, h, tz, a, 0.16 * scale, 0.12 * scale, -0.1 * scale, DROP_A, DROP_B, DROP_TIP, x, z, phase);
  }
  const capY = h + 0.03 * scale;
  const c0 = pushFlowerVert(buf, tx, capY, tz, DROP_TIP, x, z, phase);
  const c1 = pushFlowerVert(buf, tx + 0.05 * scale, capY - 0.02, tz, DROP_B, x, z, phase);
  const c2 = pushFlowerVert(buf, tx - 0.05 * scale, capY - 0.02, tz, DROP_B, x, z, phase);
  const c3 = pushFlowerVert(buf, tx, capY - 0.02, tz + 0.05 * scale, DROP_B, x, z, phase);
  addFlowerTri(buf, c0, c1, c2);
  addFlowerTri(buf, c0, c2, c3);
}

function addGrassTuft(buf: FlowerBuf, rnd: () => number, x: number, z: number, scale: number): void {
  const phase = rnd();
  const n = 5 + Math.floor(rnd() * 4);
  for (let b = 0; b < n; b++) {
    const a = rnd() * Math.PI * 2;
    const rr = 0.02 + rnd() * 0.2;
    const h = (0.18 + rnd() * 0.28) * scale;
    addBlade(
      buf,
      x + Math.cos(a) * rr,
      z + Math.sin(a) * rr,
      a + (rnd() - 0.5) * 0.8,
      h,
      0.075,
      0.06 + rnd() * 0.1,
      GRASS_BASE,
      GRASS_TIP,
      phase
    );
  }
}

const GOLD_BASE = new THREE.Color(0x9a7a46);
const GOLD_TIP = new THREE.Color(0xe2c276);
const GOLD_PALE = new THREE.Color(0xf2de9c);

function addGoldenTuft(buf: FlowerBuf, rnd: () => number, x: number, z: number, scale: number): void {
  const phase = rnd();
  const n = 7 + Math.floor(rnd() * 5);
  for (let b = 0; b < n; b++) {
    const a = rnd() * Math.PI * 2;
    const rr = 0.02 + rnd() * 0.22;
    const h = (0.26 + rnd() * 0.34) * scale;
    const tip = rnd() < 0.4 ? GOLD_PALE : GOLD_TIP;
    addBlade(
      buf,
      x + Math.cos(a) * rr,
      z + Math.sin(a) * rr,
      a + (rnd() - 0.5) * 1.1,
      h,
      0.06,
      0.1 + rnd() * 0.14,
      GOLD_BASE,
      tip,
      phase
    );
  }
  // a few green blades at the foot
  for (let b = 0; b < 3; b++) {
    const a = rnd() * Math.PI * 2;
    addBlade(
      buf,
      x + (rnd() - 0.5) * 0.16,
      z + (rnd() - 0.5) * 0.16,
      a,
      0.14 * scale,
      0.06,
      0.05,
      GRASS_BASE,
      GRASS_TIP,
      phase
    );
  }
}

function addBerryBush(buf: PineBuf, x: number, z: number, scale: number, seed: number): void {
  const rnd = mulberry32(Math.floor(seed * 991) + 31);
  const greenDark = col(0x27524a);
  const greenMid = col(0x3b7262);
  const greenLight = col(0x579478);
  const snow = col(0xe6f0fb);
  const snowHi = col(0xf8fbff);
  const berryA = col(0xc4394c);
  const berryB = col(0xe05262);
  const lobes: [number, number, number, number][] = [
    [0, 0.42, 0, 0.46],
    [-0.36, 0.34, 0.14, 0.36],
    [0.34, 0.36, -0.08, 0.38],
    [0.08, 0.36, -0.32, 0.34],
    [-0.12, 0.66, 0.05, 0.3],
  ];
  for (let li = 0; li < lobes.length; li++) {
    const [ox, oy, oz, rad] = lobes[li]!;
    const cx = x + ox * scale;
    const cy = oy * scale;
    const cz = z + oz * scale;
    const rr = rad * scale;
    const sides = 7;
    const rings = 3;
    const pts: [number, number, number][][] = [];
    for (let r = 0; r <= rings; r++) {
      const phi = (r / rings) * Math.PI;
      const ringR = Math.sin(phi) * rr;
      const yy = cy + Math.cos(phi) * rr * 0.86;
      const row: [number, number, number][] = [];
      for (let s = 0; s < sides; s++) {
        const a = (s / sides) * Math.PI * 2 + li * 0.7 + r * 0.25;
        const lump = 1 + 0.14 * Math.sin(a * 3 + li * 2.1 + r);
        row.push([cx + Math.cos(a) * ringR * lump, yy, cz + Math.sin(a) * ringR * lump]);
      }
      pts.push(row);
    }
    for (let r = 0; r < rings; r++) {
      for (let s = 0; s < sides; s++) {
        const s1 = (s + 1) % sides;
        const lit = Math.sin(((s + 0.5) / sides) * Math.PI * 2 + li) > 0.15;
        const c = (lit ? greenLight : greenDark).clone().lerp(greenMid, 0.35 + 0.25 * (r / rings));
        const w0 = Math.max(0, (pts[r]![s]![1] / (1.2 * scale)) * 0.5);
        pushPineQuad(buf, pts[r]![s]!, pts[r]![s1]!, pts[r + 1]![s1]!, pts[r + 1]![s]!, c, w0, w0, w0 + 0.1, w0 + 0.1);
      }
    }
    // snow cap on the upper crown of each lobe
    if (li !== 1 && li !== 3) {
      const capY = cy + rr * 0.62;
      const cap: [number, number, number][] = [];
      for (let s = 0; s < sides; s++) {
        const a = (s / sides) * Math.PI * 2 + 0.4;
        cap.push([cx + Math.cos(a) * rr * 0.78, capY - 0.04 + 0.06 * Math.sin(a * 3), cz + Math.sin(a) * rr * 0.78]);
      }
      const top: [number, number, number] = [cx, capY + rr * 0.36, cz];
      for (let s = 0; s < sides; s++) {
        pushPineTri(buf, cap[s]!, cap[(s + 1) % sides]!, top, s % 2 === 0 ? snow : snowHi, 0.2, 0.2, 0.25);
      }
    }
  }
  // red berries clustered on the outer foliage, facing the camera side
  const berryCount = Math.round(22 * scale);
  for (let k = 0; k < berryCount; k++) {
    const a = rnd() * Math.PI * 2;
    const el = -0.15 + rnd() * 0.95;
    const rad = 0.56 + rnd() * 0.18;
    const bx = x + Math.cos(a) * rad * scale;
    const by = (0.42 + Math.sin(el) * 0.42) * scale;
    const bz = z + Math.sin(a) * rad * scale;
    const br = 0.055 * scale;
    const bc = rnd() < 0.5 ? berryA : berryB;
    const oct: [number, number, number][] = [
      [bx, by + br, bz],
      [bx, by - br, bz],
      [bx + br, by, bz],
      [bx - br, by, bz],
      [bx, by, bz + br],
      [bx, by, bz - br],
    ];
    const faces = [
      [0, 2, 4],
      [0, 4, 3],
      [0, 3, 5],
      [0, 5, 2],
      [1, 4, 2],
      [1, 3, 4],
      [1, 5, 3],
      [1, 2, 5],
    ];
    for (const fi of faces) {
      pushPineTri(buf, oct[fi[0]!]!, oct[fi[1]!]!, oct[fi[2]!]!, bc, 0.05, 0.05, 0.05);
    }
  }
}

function flowerGeometry(buf: FlowerBuf): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(buf.pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(buf.col, 3));
  geo.setAttribute('aRoot', new THREE.Float32BufferAttribute(buf.root, 3));
  geo.setIndex(buf.idx);
  geo.computeVertexNormals();
  return geo;
}

function createFlowerMaterial(islet: number): THREE.MeshToonMaterial {
  const mat = new THREE.MeshToonMaterial({
    color: 0xffffff,
    vertexColors: true,
    side: THREE.DoubleSide,
    gradientMap: getGradientMap(),
  });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = FROST_UNIFORMS.uTime;
    shader.uniforms.uClock = FROST_UNIFORMS.uClock;
    shader.uniforms.uCenter = FROST_UNIFORMS.uCenter;
    shader.uniforms.uIsletRadius = FROST_UNIFORMS.uIsletRadius;
    shader.uniforms.uBloom = FROST_UNIFORMS.uBloom;
    shader.uniforms.uSkyBloom = FROST_UNIFORMS.uSkyBloom;
    shader.uniforms.uSkyTime = FROST_UNIFORMS.uSkyTime;
    shader.uniforms.uWindDir = FROST_UNIFORMS.uWindDir;
    shader.uniforms.uWindStrength = FROST_UNIFORMS.uWindStrength;
    shader.uniforms.uPushers = { value: FROST_PUSHERS.array };
    shader.uniforms.uPusherCount = FROST_PUSHERS.countUniform;
    shader.uniforms.uIsletIndex = { value: islet };

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
${frostBloomUniformDecl}
uniform vec4 uPushers[12];
uniform int uPusherCount;
uniform int uIsletIndex;
attribute vec3 aRoot;
varying vec3 vWPos;
varying float vGrow;
${frostFunctions}`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
{
  vec4 wp0 = modelMatrix * vec4(position, 1.0);
  float lb = frostLocalBloom(wp0.xz, uIsletIndex);
  float grow = smoothstep(0.02, 0.62, lb);
  float lt = uClock[uIsletIndex] * lb;
  vGrow = grow;
  vec3 tp = transformed;
  tp.xz = aRoot.xy + (tp.xz - aRoot.xy) * mix(0.32, 1.0, grow);
  tp.y = tp.y * grow - (1.0 - grow) * 0.35;
  float ph = aRoot.z * 6.2831;
  float sw = (sin(lt * 1.9 + aRoot.x * 0.9 + aRoot.y * 1.1 + ph) - sin(aRoot.x * 0.9 + aRoot.y * 1.1 + ph)) * 0.05
    + (sin(lt * 3.1 + aRoot.x * 1.7 + ph * 2.0) - sin(aRoot.x * 1.7 + ph * 2.0)) * 0.025;
  vec2 windD = normalize(uWindDir + vec2(0.00001, 0.0));
  float hf = clamp(position.y * 2.4, 0.0, 1.2) * grow;
  vec2 disp = vec2(0.82, 0.45) * sw * grow + windD * uWindStrength * 0.22 * hf;
  for (int k = 0; k < 12; k++) {
    if (k >= uPusherCount) break;
    vec4 pu = uPushers[k];
    vec2 d = aRoot.xy - pu.xy;
    float dist = length(d);
    float infl = 1.0 - smoothstep(0.0, pu.z, dist);
    if (infl > 0.0) {
      vec2 dir = dist > 0.001 ? d / dist : vec2(0.0, 1.0);
      disp += dir * infl * infl * 0.3 * grow;
    }
  }
  tp.xz += disp * hf;
  transformed = tp;
}`
      )
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
{
  vec4 wp = modelMatrix * vec4(transformed, 1.0);
  vWPos = wp.xyz;
}`
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
${frostBloomUniformDecl}
uniform int uIsletIndex;
varying vec3 vWPos;
varying float vGrow;
${frostFunctions}`
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
{
  float lb = frostLocalBloom(vWPos.xz, uIsletIndex);
  diffuseColor.rgb = frostTint(diffuseColor.rgb, lb);
}`
      )
      .replace(
        'vec3 outgoingLight = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse + totalEmissiveRadiance;',
        `vec3 outgoingLight = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse + totalEmissiveRadiance;
{
  float lb = frostLocalBloom(vWPos.xz, uIsletIndex);
  float rimF = 1.0 - clamp(dot(normalize(normal), normalize(vViewPosition)), 0.0, 1.0);
  outgoingLight += frostRimColor(lb) * pow(rimF, 2.4) * 0.2 * (0.35 + diffuseColor.rgb);
  outgoingLight *= smoothstep(0.0, 0.14, vGrow);
}`
      );
  };
  mat.customProgramCacheKey = () => `frost_flowers_${islet}`;
  return mat;
}

// --- pines ---

interface PineBuf {
  pos: number[];
  col: number[];
  wind: number[];
  idx: number[];
}

function newPineBuf(): PineBuf {
  return { pos: [], col: [], wind: [], idx: [] };
}

function pushPineVert(buf: PineBuf, x: number, y: number, z: number, c: THREE.Color, wind: number): number {
  const i = buf.pos.length / 3;
  buf.pos.push(x, y, z);
  buf.col.push(c.r, c.g, c.b);
  buf.wind.push(wind);
  return i;
}

function pushPineTri(
  buf: PineBuf,
  a: [number, number, number],
  b: [number, number, number],
  c: [number, number, number],
  color: THREE.Color,
  wa: number,
  wb: number,
  wc: number
): void {
  const i0 = pushPineVert(buf, a[0], a[1], a[2], color, wa);
  const i1 = pushPineVert(buf, b[0], b[1], b[2], color, wb);
  const i2 = pushPineVert(buf, c[0], c[1], c[2], color, wc);
  buf.idx.push(i0, i1, i2);
}

function pushPineQuad(
  buf: PineBuf,
  a: [number, number, number],
  b: [number, number, number],
  c: [number, number, number],
  d: [number, number, number],
  color: THREE.Color,
  wa: number,
  wb: number,
  wc: number,
  wd: number
): void {
  pushPineTri(buf, a, b, c, color, wa, wb, wc);
  pushPineTri(buf, a, c, d, color, wa, wc, wd);
}

function addPine(buf: PineBuf, x: number, z: number, height: number, seed: number, leanX: number, leanZ: number): void {
  const rnd = mulberry32(Math.floor(seed * 1000) + 17);
  const trunk = 0x5a4a52;
  const trunkDark = 0x403640;
  const snow = 0xd6e2f4;
  const snowHi = 0xf0f5fd;
  const greenDark = 0x2b585c;
  const greenMid = 0x3d7a72;
  const greenLight = 0x62a692;
  const sides = 6;
  const trunkH = height * 0.36;
  const baseR = 0.2 + height * 0.02;
  const topR = baseR * 0.42;
  const baseY = -0.15;
  const windAt = (y: number): number => Math.pow(Math.max(0, (y - baseY) / height), 1.35);

  // snow knoll at the foot
  const knoll = 0.55 + rnd() * 0.3;
  for (let s = 0; s < 7; s++) {
    const s1 = (s + 1) % 7;
    const a0 = (s / 7) * Math.PI * 2;
    const a1 = (s1 / 7) * Math.PI * 2;
    const r0 = knoll * (1 + 0.14 * Math.sin(a0 * 3 + seed));
    const r1 = knoll * (1 + 0.14 * Math.sin(a1 * 3 + seed));
    const p0: [number, number, number] = [x + Math.cos(a0) * r0, 0.02, z + Math.sin(a0) * r0];
    const p1: [number, number, number] = [x + Math.cos(a1) * r1, 0.02, z + Math.sin(a1) * r1];
    const apex: [number, number, number] = [x + 0.15, 0.36, z - 0.1];
    const cc = col(s % 2 === 0 ? 0xd2deee : 0xe2ebf7);
    pushPineTri(buf, p0, p1, apex, cc, 0, 0, 0);
  }

  // leaning trunk
  const topX = x + leanX;
  const topZ = z + leanZ;
  const ringA: [number, number, number][] = [];
  const ringB: [number, number, number][] = [];
  for (let s = 0; s < sides; s++) {
    const a = (s / sides) * Math.PI * 2;
    ringA.push([x + Math.cos(a) * baseR, baseY, z + Math.sin(a) * baseR]);
    ringB.push([topX + Math.cos(a) * topR, baseY + trunkH, topZ + Math.sin(a) * topR]);
  }
  for (let s = 0; s < sides; s++) {
    const s1 = (s + 1) % sides;
    const c = col(s % 2 === 0 ? trunk : trunkDark)
      .clone()
      .multiplyScalar(0.85 + 0.2 * Math.sin(s * 1.7));
    pushPineQuad(
      buf,
      ringA[s]!,
      ringA[s1]!,
      ringB[s1]!,
      ringB[s]!,
      c,
      0,
      0,
      windAt(baseY + trunkH),
      windAt(baseY + trunkH)
    );
  }

  // layered boughs; windswept to one side
  const tiers = height > 4.5 ? 5 : 4;
  for (let tier = 0; tier < tiers; tier++) {
    const t = tier / (tiers - 1);
    const yBase = baseY + trunkH * 0.72 + (height - trunkH * 0.72) * (t * 0.82);
    const tierH = height * (0.34 - 0.12 * t);
    const yTop = Math.min(height + baseY, yBase + tierH);
    const cx = x + leanX * (0.55 + 0.55 * t) + 0.28 * height * 0.1 * t;
    const cz = z + leanZ * (0.55 + 0.55 * t);
    const radius = (1.65 - 1.25 * t) * (height / 5.4) * (0.9 + 0.16 * rnd());
    const pts: [number, number, number][] = [];
    const n = 9;
    for (let s = 0; s < n; s++) {
      const a = (s / n) * Math.PI * 2 + tier * 0.4 + seed;
      const spike = s % 2 === 0;
      const rr = radius * (spike ? 1.0 : 0.62) * (1 + 0.12 * Math.sin(a * 3 + seed));
      const yy = yBase + (spike ? -0.18 : 0.06) + 0.12 * Math.sin(a * 2 + tier);
      // wind-swept droop
      const wx = Math.cos(a) * rr + leanX * 0.35 * (t + 0.3);
      const wz = Math.sin(a) * rr + leanZ * 0.35 * (t + 0.3);
      pts.push([cx + wx, yy, cz + wz]);
    }
    const apex: [number, number, number] = [cx + leanX * 0.28, yTop, cz + leanZ * 0.28];
    for (let s = 0; s < n; s++) {
      const s1 = (s + 1) % n;
      const p0 = pts[s]!;
      const p1 = pts[s1]!;
      const lit = Math.sin(((s + 0.5) / n) * Math.PI * 2 + tier * 0.5) > 0.1;
      const baseC = mixHex(lit ? greenLight : greenDark, greenMid, 0.35 + 0.3 * t);
      const yMid = (p0[1] + p1[1] + apex[1]) / 3;
      const w0 = windAt(p0[1]);
      const w1 = windAt(p1[1]);
      const wa = windAt(apex[1]);
      pushPineTri(buf, p0, p1, apex, baseC, w0, w1, wa);
      // snow shelf on every bough
      if (s % 2 === 0 || tier >= 2) {
        const mid: [number, number, number] = [
          p0[0] + (apex[0] - p0[0]) * 0.3,
          p0[1] + (apex[1] - p0[1]) * 0.3 + 0.09,
          p0[2] + (apex[2] - p0[2]) * 0.3,
        ];
        const mid1: [number, number, number] = [
          p1[0] + (apex[0] - p1[0]) * 0.3,
          p1[1] + (apex[1] - p1[1]) * 0.3 + 0.09,
          p1[2] + (apex[2] - p1[2]) * 0.3,
        ];
        const snowAp: [number, number, number] = [
          mid[0] + (apex[0] - mid[0]) * 0.45 + leanX * 0.05,
          mid[1] + (apex[1] - mid[1]) * 0.45 + 0.16,
          mid[2] + (apex[2] - mid[2]) * 0.45,
        ];
        const sc = col(s % 4 === 0 ? 0xe2ecfa : snow)
          .clone()
          .multiplyScalar(0.94 + 0.08 * rnd());
        pushPineTri(buf, mid, mid1, snowAp, sc, windAt(mid[1]), windAt(mid1[1]), windAt(snowAp[1]));
      }
      void yMid;
    }
    // tip snow
    const tipA: [number, number, number] = [apex[0], apex[1] + 0.12, apex[2]];
    for (let s = 0; s < n; s += 2) {
      const p0 = pts[s]!;
      const mp: [number, number, number] = [
        p0[0] + (apex[0] - p0[0]) * 0.55,
        p0[1] + (apex[1] - p0[1]) * 0.55 + 0.05,
        p0[2] + (apex[2] - p0[2]) * 0.55,
      ];
      pushPineTri(buf, mp, tipA, apex, col(snowHi), windAt(mp[1]), windAt(tipA[1]), windAt(apex[1]));
    }
  }
}

function createPineMaterial(): THREE.MeshToonMaterial {
  const mat = new THREE.MeshToonMaterial({
    color: 0xffffff,
    vertexColors: true,
    gradientMap: getGradientMap(),
  });
  (mat as THREE.MeshToonMaterial & { flatShading: boolean }).flatShading = true;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = FROST_UNIFORMS.uTime;
    shader.uniforms.uClock = FROST_UNIFORMS.uClock;
    shader.uniforms.uCenter = FROST_UNIFORMS.uCenter;
    shader.uniforms.uIsletRadius = FROST_UNIFORMS.uIsletRadius;
    shader.uniforms.uBloom = FROST_UNIFORMS.uBloom;
    shader.uniforms.uSkyBloom = FROST_UNIFORMS.uSkyBloom;
    shader.uniforms.uSkyTime = FROST_UNIFORMS.uSkyTime;
    shader.uniforms.uWindDir = FROST_UNIFORMS.uWindDir;
    shader.uniforms.uWindStrength = FROST_UNIFORMS.uWindStrength;
    shader.uniforms.uFocus = FROST_UNIFORMS.uFocus;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
${frostBloomUniformDecl}
attribute float aWind;
varying vec3 vWPos;
varying vec3 vWNrm;
${frostFunctions}
${focusFadeGLSL}`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
{
  vec4 wp0 = modelMatrix * vec4(transformed, 1.0);
  int idx = frostNearestIslet(wp0.xz);
  float lb = frostLocalBloom(wp0.xz, idx);
  float lt = uClock[idx] * lb;
  vec2 wd = normalize(uWindDir + vec2(0.00001, 0.0));
  float phase = wp0.x * 0.31 + wp0.z * 0.27;
  float w = pow(aWind, 1.4);
  float breeze = (sin(lt * 1.25 + phase) - sin(phase)) * 0.12
    + (sin(lt * 2.6 + phase * 2.1) - sin(phase * 2.1)) * 0.045;
  float gust = uWindStrength * (0.6 + 0.25 * sin(lt * 2.1 + phase * 1.3));
  transformed.x += w * (breeze * 0.6 + wd.x * gust * 0.85);
  transformed.z += w * (breeze * 0.35 + wd.y * gust * 0.85);
  transformed.y -= w * (abs(breeze) * 0.2 + uWindStrength * 0.16);
}`
      )
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
{
  vec4 wp = vec4(transformed, 1.0);
  vec3 wn = normal;
  wp = modelMatrix * wp;
  vWPos = wp.xyz;
  vWNrm = normalize(mat3(modelMatrix) * wn);
}`
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
${frostBloomUniformDecl}
uniform vec3 uFocus;
varying vec3 vWPos;
varying vec3 vWNrm;
${frostNoisePine()}
${frostFunctions}
${focusFadeGLSL}
${focusConeGLSL}`
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
{
  if (focusConeCut(vWPos, gl_FragCoord.xy)) discard;
  float lb = frostLocalBloomAny(vWPos.xz);
  diffuseColor.rgb = frostTint(diffuseColor.rgb, lb);
  float snowAmt = smoothstep(0.42, 0.94, vWNrm.y) * 0.35;
  snowAmt *= 0.35 + 0.65 * frostFbm(vWPos.xz * 1.3 + vec2(2.0, 5.0));
  diffuseColor.rgb = mix(diffuseColor.rgb, mix(${glslHex(0xc6d4ea)}, ${glslHex(0xf2f7fe)}, lb), snowAmt);
}`
      )
      .replace(
        'vec3 outgoingLight = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse + totalEmissiveRadiance;',
        `vec3 outgoingLight = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse + totalEmissiveRadiance;
{
  float lb = frostLocalBloomAny(vWPos.xz);
  vec3 vd = normalize(vViewPosition);
  float rimF = 1.0 - clamp(dot(normalize(normal), vd), 0.0, 1.0);
  outgoingLight += frostRimColor(lb) * pow(rimF, 3.0) * 0.22 * (0.25 + diffuseColor.rgb) * mix(0.55, 1.05, lb);
}`
      );
  };
  mat.customProgramCacheKey = () => 'frost_pines';
  return mat;
}

function frostNoisePine(): string {
  return /* glsl */ `
float frostPineHash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float frostPineNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = frostPineHash(i);
  float b = frostPineHash(i + vec2(1.0, 0.0));
  float c = frostPineHash(i + vec2(0.0, 1.0));
  float d = frostPineHash(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
float frostFbm(vec2 p) {
  float s = 0.0;
  float a = 0.5;
  for (int i = 0; i < 3; i++) {
    s += a * frostPineNoise(p);
    p = p * 2.03 + vec2(17.3, 9.1);
    a *= 0.5;
  }
  return s / 0.875;
}
`;
}

function decorativePineSpots(
  def: FrostIsletDef
): { x: number; z: number; height: number; angle: number; lean: number }[] {
  const rnd = mulberry32(7400 + def.index * 173);
  const out: { x: number; z: number; height: number; angle: number; lean: number }[] = [];
  const want = def.index === 4 ? 7 : def.index === 0 ? 4 : 5;
  const landmarks: { x: number; z: number }[] = [];
  if (def.index === 0) landmarks.push(FROST_LANDMARKS.gate);
  if (def.index === 1) landmarks.push(FROST_LANDMARKS.shrine);
  if (def.index === 2) landmarks.push(FROST_LANDMARKS.bells);
  if (def.index === 3) landmarks.push(FROST_LANDMARKS.waterfall);
  if (def.index === 4) landmarks.push(FROST_LANDMARKS.palace);
  const bridgeHeads = FROST_BRIDGES.filter((b) => b.from === def.index || b.to === def.index).map((b) =>
    b.from === def.index ? { x: b.startX, z: b.startZ } : { x: b.endX, z: b.endZ }
  );
  for (let k = 0; k < 60 && out.length < want; k++) {
    // back half only: z below the terrace centre so pines never cross the camera rays
    const a = Math.PI + 0.28 + rnd() * (Math.PI - 0.56);
    const R = boundaryRadius(def.index, a) + 0.25 + rnd() * 0.55;
    const x = def.x + Math.cos(a) * R;
    const z = def.z + Math.sin(a) * R;
    let ok = true;
    for (const h of bridgeHeads) if (Math.hypot(x - h.x, z - h.z) < 3.4) ok = false;
    for (const lm of landmarks) if (Math.hypot(x - lm.x, z - lm.z) < 5.5) ok = false;
    for (const p of out) if (Math.hypot(x - p.x, z - p.z) < 2.4) ok = false;
    if (!ok) continue;
    out.push({
      x,
      z,
      height: 3.4 + rnd() * 2.6 + (def.index === 4 ? 0.6 : 0),
      angle: rnd() * Math.PI * 2,
      lean: 0.5 + rnd() * 0.7,
    });
  }
  return out;
}

export function createFrostPlants(
  defs: readonly FrostIsletDef[],
  quality: 'high' | 'low',
  colliders: readonly { x: number; z: number; r: number }[] = []
): FrostPlantsView {
  const root = new THREE.Group();
  root.name = 'frost_plants';
  let totalClumps = 0;
  let totalFlowers = 0;
  let totalPines = 0;

  for (let i = 0; i < defs.length; i++) {
    const def = defs[i]!;
    const rnd = mulberry32(8100 + i * 193);
    const buf = newFlowerBuf();
    const bridges = FROST_BRIDGES.filter((b) => b.from === i || b.to === i);
    const curio = FROST_CURIO.filter((c) => c.islet === i);
    let clumps = 0;
    let flowersHere = 0;
    const spotOk = (x: number, z: number, margin: number, minPath: number, extraR: number): boolean => {
      if (!insideIslet(i, x, z, margin)) return false;
      if (Math.hypot(x - def.x, z - def.z) > boundaryRadius(i, Math.atan2(z - def.z, x - def.x)) * 0.955) return false;
      if (pathDistanceAt(i, x, z) < minPath) return false;
      for (const b of bridges) {
        const hx = b.from === i ? b.startX : b.endX;
        const hz = b.from === i ? b.startZ : b.endZ;
        if (Math.hypot(x - hx, z - hz) < 2.7) return false;
      }
      for (const c of curio) if (Math.hypot(x - c.x, z - c.z) < 1.6 + extraR) return false;
      if (i === 0) {
        if (Math.hypot(x - FROST_ECHO.x, z - FROST_ECHO.z) < 1.8 + extraR) return false;
        if (Math.hypot(x - FROST_SNOWMAN.x, z - FROST_SNOWMAN.z) < 2.2 + extraR) return false;
        if (Math.hypot(x - FROST_LANDMARKS.footprint.x, z - FROST_LANDMARKS.footprint.z) < 3.0 + extraR) return false;
      }
      for (const r of FROST_ROCKS) {
        if (r.islet === i && Math.hypot(x - r.x, z - r.z) < r.r + 0.7 + extraR) return false;
      }
      for (const cl of colliders) if (Math.hypot(x - cl.x, z - cl.z) < cl.r + 0.6 + extraR) return false;
      return true;
    };
    const addCluster = (x: number, z: number, isCrocus: boolean, count: number, spread: number): void => {
      const scaleDown = quality === 'high' ? 1 : 0.68;
      const sub = Math.max(10, Math.round(count * scaleDown));
      for (let sN = 0; sN < sub; sN++) {
        const sa = rnd() * Math.PI * 2;
        const sr = Math.sqrt(rnd()) * spread;
        const px = x + Math.cos(sa) * sr;
        const pz = z + Math.sin(sa) * sr;
        if (!insideIslet(i, px, pz, 0.45)) continue;
        if (isCrocus) addCrocus(buf, px, pz, 1.0 + rnd() * 0.36, rnd());
        else addSnowdrop(buf, px, pz, 1.0 + rnd() * 0.4, rnd());
        flowersHere++;
      }
      // green and golden blades woven through the carpet
      addGrassTuft(buf, rnd, x + (rnd() - 0.5) * 0.6, z + (rnd() - 0.5) * 0.6, 0.8 + rnd() * 0.3);
      if (rnd() < 0.45)
        addGoldenTuft(buf, rnd, x + (rnd() - 0.5) * spread, z + (rnd() - 0.5) * spread, 0.8 + rnd() * 0.35);
      clumps++;
    };

    // carpets along the path where snow has melted
    for (const seg of FROST_PATHS[i] ?? []) {
      const dx = seg.bx - seg.ax;
      const dz = seg.bz - seg.az;
      const len = Math.hypot(dx, dz);
      if (len < 0.8) continue;
      const stations = Math.max(1, Math.round(len / 2.9));
      for (let k = 0; k < stations; k++) {
        const t = (k + 0.2 + rnd() * 0.6) / stations;
        const nx = -dz / len;
        const nz = dx / len;
        for (const side of [-1, 1]) {
          if (rnd() < 0.3) continue;
          const lat = PATH_WIDTH * 0.5 + 0.55 + rnd() * 0.55;
          const x = seg.ax + dx * t + nx * side * lat;
          const z = seg.az + dz * t + nz * side * lat;
          if (!spotOk(x, z, 0.7, PATH_WIDTH * 0.5 + 0.2, 0)) continue;
          const count = 15 + Math.floor(rnd() * 26);
          addCluster(x, z, rnd() < 0.58, count, 0.42 + rnd() * 0.3);
        }
      }
    }

    // generous carpets around the rim, outside the calm middle
    const wantRim = Math.round(6 + def.radius * 0.34);
    const placed: { x: number; z: number }[] = [];
    for (let k = 0; k < 140 && placed.length < wantRim; k++) {
      const a = rnd() * Math.PI * 2;
      const R = boundaryRadius(i, a);
      const rr = R * (0.62 + rnd() * 0.3);
      const x = def.x + Math.cos(a) * rr;
      const z = def.z + Math.sin(a) * rr;
      if (!spotOk(x, z, 0.9, PATH_WIDTH * 0.5 + 0.55, 0.2)) continue;
      let ok = true;
      for (const p of placed) if (Math.hypot(x - p.x, z - p.z) < 2.3) ok = false;
      if (!ok) continue;
      placed.push({ x, z });
      const count = 15 + Math.floor(rnd() * 26);
      addCluster(x, z, rnd() < 0.56, count, 0.45 + rnd() * 0.4);
    }
    // extra golden tussocks near the rim
    for (let k = 0; k < 6; k++) {
      for (let att = 0; att < 12; att++) {
        const a = rnd() * Math.PI * 2;
        const R = boundaryRadius(i, a);
        const rr = R * (0.63 + rnd() * 0.3);
        const x = def.x + Math.cos(a) * rr;
        const z = def.z + Math.sin(a) * rr;
        if (!spotOk(x, z, 0.8, PATH_WIDTH * 0.5 + 0.4, 0.1)) continue;
        addGoldenTuft(buf, rnd, x, z, 1.0 + rnd() * 0.5);
        clumps++;
        break;
      }
    }
    totalFlowers += flowersHere;
    const geo = flowerGeometry(buf);
    const mesh = new THREE.Mesh(geo, createFlowerMaterial(i));
    mesh.name = `frost_flowers_${i}`;
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    mesh.frustumCulled = false;
    root.add(mesh);
    totalClumps += clumps;
  }

  // windswept pines on the back rim
  const pineBuf = newPineBuf();
  for (let i = 0; i < defs.length; i++) {
    const def = defs[i]!;
    const spots = decorativePineSpots(def);
    const limit = quality === 'high' ? spots.length : Math.max(2, spots.length - 2);
    for (let k = 0; k < limit; k++) {
      const s = spots[k]!;
      const lx = Math.cos(s.angle) * s.lean * 0.35;
      const lz = Math.sin(s.angle) * s.lean * 0.35;
      addPine(pineBuf, s.x, s.z, s.height, s.angle + def.phase, lx, lz);
      totalPines++;
    }
  }
  // dwarf pines with snow-laden branches and a berry bush in the outer ring
  for (let i = 0; i < defs.length; i++) {
    const def = defs[i]!;
    const rnd = mulberry32(9300 + i * 211);
    const bridges = FROST_BRIDGES.filter((b) => b.from === i || b.to === i);
    const curio = FROST_CURIO.filter((c) => c.islet === i);
    const clear = (x: number, z: number, margin: number, minPath: number): boolean => {
      if (!insideIslet(i, x, z, margin)) return false;
      if (pathDistanceAt(i, x, z) < minPath) return false;
      for (const b of bridges) {
        const hx = b.from === i ? b.startX : b.endX;
        const hz = b.from === i ? b.startZ : b.endZ;
        if (Math.hypot(x - hx, z - hz) < 3.0) return false;
      }
      for (const c of curio) if (Math.hypot(x - c.x, z - c.z) < 2.0) return false;
      if (i === 0) {
        if (Math.hypot(x - FROST_ECHO.x, z - FROST_ECHO.z) < 2.2) return false;
        if (Math.hypot(x - FROST_SNOWMAN.x, z - FROST_SNOWMAN.z) < 2.4) return false;
        if (Math.hypot(x - FROST_LANDMARKS.footprint.x, z - FROST_LANDMARKS.footprint.z) < 3.2) return false;
      }
      for (const r of FROST_ROCKS) if (r.islet === i && Math.hypot(x - r.x, z - r.z) < r.r + 1.2) return false;
      for (const cl of colliders) if (Math.hypot(x - cl.x, z - cl.z) < cl.r + 1.0) return false;
      return true;
    };
    const placedD: { x: number; z: number }[] = [];
    const wantDwarf = quality === 'high' ? 6 + (i === 4 ? 2 : 0) : 4;
    for (let k = 0; k < 90 && placedD.length < wantDwarf; k++) {
      const a = rnd() * Math.PI * 2;
      const R = boundaryRadius(i, a);
      const rr = R * (0.64 + rnd() * 0.26);
      const x = def.x + Math.cos(a) * rr;
      const z = def.z + Math.sin(a) * rr;
      if (!clear(x, z, 0.8, PATH_WIDTH * 0.5 + 0.9)) continue;
      let ok = true;
      for (const p of placedD) if (Math.hypot(x - p.x, z - p.z) < 2.4) ok = false;
      if (!ok) continue;
      placedD.push({ x, z });
      const h = 1.05 + rnd() * 0.75;
      const la = rnd() * Math.PI * 2;
      addPine(pineBuf, x, z, h, rnd() * 9, Math.cos(la) * 0.14, Math.sin(la) * 0.14);
      totalPines++;
    }
    // one red-berry bush near the rim, two on the palace terrace
    const wantBush = i === 4 ? 2 : 1;
    for (let k = 0, made = 0; k < 60 && made < wantBush; k++) {
      const a = rnd() * Math.PI * 2;
      const R = boundaryRadius(i, a);
      const rr = R * (0.68 + rnd() * 0.2);
      const x = def.x + Math.cos(a) * rr;
      const z = def.z + Math.sin(a) * rr;
      if (!clear(x, z, 1.0, PATH_WIDTH * 0.5 + 1.1)) continue;
      let ok = true;
      for (const p of placedD) if (Math.hypot(x - p.x, z - p.z) < 2.2) ok = false;
      if (!ok) continue;
      addBerryBush(pineBuf, x, z, 1.15 + rnd() * 0.35, rnd() + i * 3.1);
      placedD.push({ x, z });
      made++;
    }
  }
  const pineGeo = new THREE.BufferGeometry();
  pineGeo.setAttribute('position', new THREE.Float32BufferAttribute(pineBuf.pos, 3));
  pineGeo.setAttribute('color', new THREE.Float32BufferAttribute(pineBuf.col, 3));
  pineGeo.setAttribute('aWind', new THREE.Float32BufferAttribute(pineBuf.wind, 1));
  pineGeo.setIndex(pineBuf.idx);
  pineGeo.computeVertexNormals();
  const pines = new THREE.Mesh(pineGeo, createPineMaterial());
  pines.name = 'frost_pines';
  pines.castShadow = true;
  pines.receiveShadow = true;
  pines.frustumCulled = false;
  pines.userData.fadeNearFocus = true;
  root.add(pines);

  return {
    root,
    clumpCount: totalClumps,
    flowerCount: totalFlowers,
    pineCount: totalPines,
    setPushers(list: readonly { x: number; z: number; r: number }[]): void {
      const arr = FROST_PUSHERS.array;
      const n = Math.min(12, list.length);
      for (let i = 0; i < 12; i++) {
        if (i < n) {
          const p = list[i]!;
          arr[i]!.set(p.x, p.z, Math.max(0.15, p.r), 1);
        } else {
          arr[i]!.set(0, 0, 0, 0);
        }
      }
      FROST_PUSHERS.countUniform.value = n;
    },
  };
}

void PATH_WIDTH;

const plantColors = new Map<number, THREE.Color>();
function col(hex: number): THREE.Color {
  let c = plantColors.get(hex);
  if (!c) {
    c = new THREE.Color(hex);
    plantColors.set(hex, c);
  }
  return c;
}
function mixHex(a: number, b: number, t: number): THREE.Color {
  return col(a).clone().lerp(col(b), t);
}
