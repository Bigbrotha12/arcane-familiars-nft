import * as THREE from 'three';
import type { EmberIsletDef } from './layout.ts';
import {
  EMBER_BRIDGES,
  EMBER_CHANNELS,
  EMBER_CURIO,
  EMBER_ECHO,
  EMBER_FORGE_SPOTS,
  EMBER_HEARTH,
  EMBER_POOLS,
  EMBER_SPRINGS,
  EMBER_STAIR,
  POOL_RIM,
  boundaryRadius,
  channelDistance,
  insideIslet,
  pathDistanceAt,
} from './layout.ts';
import { EMBER_PUSHERS, EMBER_UNIFORMS, emberBloomUniformDecl, emberFunctions } from './uniforms.ts';
import { getGradientMap } from '../toon.ts';
import { mulberry32, smoothstep } from '../noise.ts';

export interface EmberPlantsView {
  root: THREE.Group;
  setPushers(list: readonly { x: number; z: number; r: number }[]): void;
  clumpCount: number;
  shootCount: number;
}

interface PlantBuf {
  pos: number[];
  col: number[];
  root: number[];
  glow: number[];
  idx: number[];
}

function newPlantBuf(): PlantBuf {
  return { pos: [], col: [], root: [], glow: [], idx: [] };
}

function pushVert(
  buf: PlantBuf,
  x: number,
  y: number,
  z: number,
  c: THREE.Color,
  rootX: number,
  rootZ: number,
  phase: number,
  glow: number
): number {
  const i = buf.pos.length / 3;
  buf.pos.push(x, y, z);
  buf.col.push(c.r, c.g, c.b);
  buf.root.push(rootX, rootZ, phase);
  buf.glow.push(glow);
  return i;
}

function addTri(buf: PlantBuf, a: number, b: number, c: number): void {
  buf.idx.push(a, b, c);
}

function addBlade(
  buf: PlantBuf,
  bx: number,
  bz: number,
  angle: number,
  height: number,
  width: number,
  bend: number,
  baseC: THREE.Color,
  midC: THREE.Color,
  tipC: THREE.Color,
  phase: number,
  glow: number
): void {
  const dx = Math.cos(angle);
  const dz = Math.sin(angle);
  const px = -dz;
  const pz = dx;
  const w = width * 0.5;
  const hw1 = width * 0.34;
  const bendOut = bend;
  const b0 = pushVert(buf, bx - px * w, 0.01, bz - pz * w, baseC, bx, bz, phase, glow);
  const b1 = pushVert(buf, bx + px * w, 0.01, bz + pz * w, baseC, bx, bz, phase, glow);
  const mx = bx + dx * bendOut * 0.45;
  const mz = bz + dz * bendOut * 0.45;
  const my = height * 0.56;
  const m0 = pushVert(buf, mx - px * hw1, my, mz - pz * hw1, midC, bx, bz, phase, glow);
  const m1 = pushVert(buf, mx + px * hw1, my, mz + pz * hw1, midC, bx, bz, phase, glow);
  const tip = pushVert(buf, bx + dx * bendOut, height, bz + dz * bendOut, tipC, bx, bz, phase, glow);
  addTri(buf, b0, b1, m1);
  addTri(buf, b0, m1, m0);
  addTri(buf, m0, m1, tip);
}

function addPetal(
  buf: PlantBuf,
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
  phase: number,
  glow: number
): void {
  const dx = Math.cos(angle);
  const dz = Math.sin(angle);
  const px = -dz;
  const pz = dx;
  const w = width * 0.5;
  const midX = cx + dx * len * 0.52;
  const midZ = cz + dz * len * 0.52;
  const midY = cy + lift * 0.62 + len * 0.18;
  const b0 = pushVert(buf, cx - px * w * 0.4, cy, cz - pz * w * 0.4, cA, cx, cz, phase, glow);
  const b1 = pushVert(buf, cx + px * w * 0.4, cy, cz + pz * w * 0.4, cA, cx, cz, phase, glow);
  const m0 = pushVert(buf, midX - px * w, midY, midZ - pz * w, cB, cx, cz, phase, glow);
  const m1 = pushVert(buf, midX + px * w, midY, midZ + pz * w, cB, cx, cz, phase, glow);
  const tip = pushVert(buf, cx + dx * len, cy + lift + len * 0.28, cz + dz * len, cTip, cx, cz, phase, glow);
  addTri(buf, b0, b1, m1);
  addTri(buf, b0, m1, m0);
  addTri(buf, m0, m1, tip);
}

const SHOOT_BASE = new THREE.Color(0x226245);
const SHOOT_MID = new THREE.Color(0x4bb15f);
const SHOOT_TIP = new THREE.Color(0xcdf27a);
const SHOOT_TIP_DARK = new THREE.Color(0x80cf64);
const FERN_BASE = new THREE.Color(0x1d5641);
const FERN_MID = new THREE.Color(0x3f9a5c);
const FERN_TIP = new THREE.Color(0xa6dd76);
const LILY_BASE = new THREE.Color(0xd94a2c);
const LILY_MID = new THREE.Color(0xff7d40);
const LILY_TIP = new THREE.Color(0xffcf6a);
const LILY_CENTER = new THREE.Color(0xffe08a);

function addShootClump(buf: PlantBuf, rnd: () => number, x: number, z: number, scale: number): void {
  const phase = rnd();
  const blades = 9 + Math.floor(rnd() * 6);
  for (let b = 0; b < blades; b++) {
    const a = rnd() * Math.PI * 2;
    const rr = 0.03 + rnd() * 0.28;
    const bx = x + Math.cos(a) * rr;
    const bz = z + Math.sin(a) * rr;
    const ang = a + (rnd() - 0.5) * 0.95;
    const height = (0.32 + rnd() * 0.46) * scale;
    const width = 0.14 + rnd() * 0.12;
    const bend = (0.08 + rnd() * 0.22) * scale;
    const tip = rnd() > 0.42 ? SHOOT_TIP : SHOOT_TIP_DARK;
    addBlade(buf, bx, bz, ang, height, width, bend, SHOOT_BASE, SHOOT_MID, tip, phase, 0.05);
  }
}

function addLeaf(
  buf: PlantBuf,
  bx: number,
  by: number,
  bz: number,
  angle: number,
  len: number,
  width: number,
  lift: number,
  baseC: THREE.Color,
  midC: THREE.Color,
  tipC: THREE.Color,
  rootX: number,
  rootZ: number,
  phase: number,
  glow: number
): void {
  const dx = Math.cos(angle);
  const dz = Math.sin(angle);
  const px = -dz;
  const pz = dx;
  const w = width * 0.5;
  const mx = bx + dx * len * 0.55;
  const mz = bz + dz * len * 0.55;
  const my = by + lift * 0.7;
  const b = pushVert(buf, bx, by, bz, baseC, rootX, rootZ, phase, glow);
  const l = pushVert(buf, mx - px * w, my, mz - pz * w, midC, rootX, rootZ, phase, glow);
  const r = pushVert(buf, mx + px * w, my, mz + pz * w, midC, rootX, rootZ, phase, glow);
  const tip = pushVert(buf, bx + dx * len, by + lift + len * 0.08, bz + dz * len, tipC, rootX, rootZ, phase, glow);
  addTri(buf, b, l, tip);
  addTri(buf, b, tip, r);
}

function addFern(buf: PlantBuf, rnd: () => number, x: number, z: number, scale: number): void {
  const phase = rnd();
  const fronds = 5 + Math.floor(rnd() * 2);
  for (let f = 0; f < fronds; f++) {
    const yaw = (f / fronds) * Math.PI * 2 + (rnd() - 0.5) * 0.5;
    const dx = Math.cos(yaw);
    const dz = Math.sin(yaw);
    const px = -dz;
    const pz = dx;
    const len = (0.52 + rnd() * 0.28) * scale;
    const arch = (0.28 + rnd() * 0.16) * scale;
    const bx = x + dx * 0.04;
    const bz = z + dz * 0.04;
    // thin arched rachis
    const midX = bx + dx * len * 0.55;
    const midZ = bz + dz * len * 0.55;
    const midY = 0.06 + arch * 0.82;
    const tipX = bx + dx * len;
    const tipZ = bz + dz * len;
    const tipY = 0.07 + arch * 0.5;
    const rw = 0.055 * scale;
    const r0 = pushVert(buf, bx - px * rw, 0.02, bz - pz * rw, FERN_BASE, x, z, phase, 0.05);
    const r1 = pushVert(buf, bx + px * rw, 0.02, bz + pz * rw, FERN_BASE, x, z, phase, 0.05);
    const rm0 = pushVert(buf, midX - px * rw * 0.75, midY, midZ - pz * rw * 0.75, FERN_MID, x, z, phase, 0.05);
    const rm1 = pushVert(buf, midX + px * rw * 0.75, midY, midZ + pz * rw * 0.75, FERN_MID, x, z, phase, 0.05);
    const rt = pushVert(buf, tipX, tipY, tipZ, FERN_TIP, x, z, phase, 0.06);
    addTri(buf, r0, r1, rm1);
    addTri(buf, r0, rm1, rm0);
    addTri(buf, rm0, rm1, rt);
    // paired broad leaflets
    const pairs = 5;
    for (let k = 0; k < pairs; k++) {
      const t = 0.14 + (k / (pairs - 1)) * 0.76;
      const fx = bx + dx * len * t;
      const fz = bz + dz * len * t;
      const fy = 0.05 + arch * (Math.sin(Math.min(1, t) * Math.PI * 0.72) + t * 0.35);
      const leafLen = (0.38 - 0.22 * t) * scale * (0.9 + rnd() * 0.2);
      const leafW = (0.2 - 0.06 * t) * scale;
      for (const side of [-1, 1]) {
        const la = yaw + side * (0.95 - 0.28 * t) + (rnd() - 0.5) * 0.1;
        addLeaf(
          buf,
          fx,
          fy,
          fz,
          la,
          leafLen,
          leafW,
          0.07 * scale,
          FERN_BASE,
          FERN_MID,
          side * t > 0 ? FERN_TIP : FERN_MID,
          x,
          z,
          phase,
          0.05
        );
      }
    }
  }
}

function addLilyGroup(buf: PlantBuf, rnd: () => number, x: number, z: number, scale: number): void {
  const count = 3 + Math.floor(rnd() * 3);
  const baseAng = rnd() * Math.PI * 2;
  for (let k = 0; k < count; k++) {
    const a = baseAng + (k / count) * Math.PI * 2 + (rnd() - 0.5) * 0.5;
    const rr = k === 0 ? 0.05 : (0.34 + rnd() * 0.22) * scale;
    const lx = x + Math.cos(a) * rr;
    const lz = z + Math.sin(a) * rr;
    addLily(buf, rnd, lx, lz, scale * (0.8 + rnd() * 0.22));
  }
}

function addLily(buf: PlantBuf, rnd: () => number, x: number, z: number, scale: number): void {
  const phase = rnd();
  const h = (0.56 + rnd() * 0.32) * scale;
  const lean = rnd() * Math.PI * 2;
  const leanAmt = 0.08 + rnd() * 0.1;
  const tipX = x + Math.cos(lean) * leanAmt * scale;
  const tipZ = z + Math.sin(lean) * leanAmt * scale;
  for (let s = 0; s < 2; s++) {
    const a = lean + s * 2.1 + 0.6;
    addBlade(buf, x, z, a, h * 0.92, 0.1, 0.06, SHOOT_BASE, SHOOT_MID, SHOOT_TIP_DARK, phase, 0.04);
  }
  addBlade(buf, x, z, lean, h, 0.085, leanAmt * scale, SHOOT_BASE, SHOOT_MID, SHOOT_TIP, phase, 0.06);
  const petals = 6;
  for (let p = 0; p < petals; p++) {
    const a = (p / petals) * Math.PI * 2 + phase * 3.0;
    addPetal(
      buf,
      tipX,
      h,
      tipZ,
      a,
      (0.32 + rnd() * 0.08) * scale,
      0.18 * scale,
      0.11 * scale,
      LILY_BASE,
      LILY_MID,
      LILY_TIP,
      phase,
      0.95
    );
  }
  // golden eye
  const eyeY = h + 0.12 * scale;
  const w = 0.095 * scale;
  const e0 = pushVert(buf, tipX, eyeY + w, tipZ, LILY_CENTER, tipX, tipZ, phase, 1.5);
  const e1 = pushVert(buf, tipX, eyeY - w * 0.5, tipZ, LILY_CENTER, tipX, tipZ, phase, 1.5);
  const e2 = pushVert(buf, tipX + w, eyeY, tipZ, LILY_CENTER, tipX, tipZ, phase, 1.5);
  const e3 = pushVert(buf, tipX - w, eyeY, tipZ, LILY_CENTER, tipX, tipZ, phase, 1.5);
  const e4 = pushVert(buf, tipX, eyeY, tipZ + w, LILY_CENTER, tipX, tipZ, phase, 1.5);
  const e5 = pushVert(buf, tipX, eyeY, tipZ - w, LILY_CENTER, tipX, tipZ, phase, 1.5);
  const ring = [e2, e4, e3, e5];
  for (let k = 0; k < 4; k++) {
    const a = ring[k]!;
    const b = ring[(k + 1) % 4]!;
    addTri(buf, e0, a, b);
    addTri(buf, e1, b, a);
  }
}

function bufToGeometry(buf: PlantBuf): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(buf.pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(buf.col, 3));
  geo.setAttribute('aRoot', new THREE.Float32BufferAttribute(buf.root, 3));
  geo.setAttribute('aGlow', new THREE.Float32BufferAttribute(buf.glow, 1));
  geo.setIndex(buf.idx);
  geo.computeVertexNormals();
  return geo;
}

function createPlantMaterial(islet: number): THREE.MeshToonMaterial {
  const mat = new THREE.MeshToonMaterial({
    color: 0xffffff,
    vertexColors: true,
    side: THREE.DoubleSide,
    gradientMap: getGradientMap(),
  });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = EMBER_UNIFORMS.uTime;
    shader.uniforms.uCenter = EMBER_UNIFORMS.uCenter;
    shader.uniforms.uIsletRadius = EMBER_UNIFORMS.uIsletRadius;
    shader.uniforms.uBloom = EMBER_UNIFORMS.uBloom;
    shader.uniforms.uPushers = { value: EMBER_PUSHERS.array };
    shader.uniforms.uPusherCount = EMBER_PUSHERS.countUniform;
    shader.uniforms.uIsletIndex = { value: islet };

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
${emberBloomUniformDecl}
uniform vec4 uPushers[12];
uniform int uPusherCount;
uniform int uIsletIndex;
attribute vec3 aRoot;
attribute float aGlow;
varying vec3 vWPos;
varying float vGlow;
varying float vGrow;
varying float vHeight;
${emberFunctions}`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
{
  vGlow = aGlow;
  vec4 wp0 = modelMatrix * vec4(position, 1.0);
  float lb = emberLocalBloom(wp0.xz, uIsletIndex);
  float grow = smoothstep(0.02, 0.6, lb);
  vGrow = grow;
  vHeight = position.y;
  vec3 tp = transformed;
  tp.xz = aRoot.xy + (tp.xz - aRoot.xy) * mix(0.35, 1.0, grow);
  tp.y = tp.y * grow - (1.0 - grow) * 2.6;
  float swayPhase = aRoot.z * 6.2831;
  float sw = sin(uTime * 1.7 + aRoot.x * 0.9 + aRoot.y * 1.1 + swayPhase) * 0.035
           + sin(uTime * 2.9 + aRoot.x * 1.7 - aRoot.y * 1.3 + swayPhase * 2.0) * 0.018;
  vec2 disp = vec2(0.82, 0.45) * (sw + 0.015) * grow;
  for (int k = 0; k < 12; k++) {
    if (k >= uPusherCount) break;
    vec4 pu = uPushers[k];
    vec2 d = aRoot.xy - pu.xy;
    float dist = length(d);
    float infl = 1.0 - smoothstep(0.0, pu.z, dist);
    if (infl > 0.0) {
      vec2 dir = dist > 0.001 ? d / dist : vec2(0.0, 1.0);
      disp += dir * infl * infl * 0.34 * grow;
    }
  }
  float hf = clamp(position.y * 2.0, 0.0, 1.2) * grow;
  tp.xz += disp * hf;
  transformed = tp;
}`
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
uniform float uTime;
uniform int uIsletIndex;
varying vec3 vWPos;
varying float vGlow;
varying float vGrow;
varying float vHeight;`
      )
      .replace(
        'vec3 outgoingLight = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse + totalEmissiveRadiance;',
        `vec3 outgoingLight = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse + totalEmissiveRadiance;
{
  float g = smoothstep(0.0, 0.55, vGrow);
  float pulse = 0.68 + 0.32 * sin(uTime * 2.2 + vWPos.x * 2.4 + vWPos.z * 1.9);
  outgoingLight += diffuseColor.rgb * vec3(1.15, 0.92, 0.62) * vGlow * pulse * g;
  float rimF = 1.0 - clamp(dot(normalize(normal), normalize(vViewPosition)), 0.0, 1.0);
  outgoingLight += vec3(1.0, 0.86, 0.58) * pow(rimF, 2.4) * 0.22 * (0.4 + diffuseColor.rgb) * g;
  outgoingLight *= mix(0.0, 1.0, smoothstep(0.0, 0.18, vGrow));
}`
      );
  };
  mat.customProgramCacheKey = () => `ember_plants_${islet}`;
  return mat;
}

export function createEmberPlants(
  defs: readonly EmberIsletDef[],
  quality: 'high' | 'low',
  colliders: readonly { x: number; z: number; r: number }[] = []
): EmberPlantsView {
  const root = new THREE.Group();
  root.name = 'ember_plants';
  const density = quality === 'high' ? 0.95 : 0.45;
  const densityScale = quality === 'high' ? 1 : 0.72;
  let totalClumps = 0;
  let totalShoots = 0;

  for (let i = 0; i < defs.length; i++) {
    const def = defs[i]!;
    const rnd = mulberry32(6100 + i * 197);
    const buf = newPlantBuf();
    const target = Math.max(18, Math.round(def.radius * def.radius * density * 0.36));
    const springs = EMBER_SPRINGS[i] ?? [];
    const pools = EMBER_POOLS[i] ?? [];
    const channels = EMBER_CHANNELS[i] ?? [];
    const curio = EMBER_CURIO.filter((c) => c.islet === i);
    const forges = EMBER_FORGE_SPOTS.filter((f) => f.islet === i);
    const bridges = EMBER_BRIDGES.filter((b) => b.from === i || b.to === i);

    const rMin = def.clearRadius * 0.78;
    const rMax = def.radius * 1.02;
    // rejection sample inside an annulus around the terrace, biased to the outer band and the camera side
    let clumps = 0;
    let attempts = 0;
    const maxAttempts = target * 40;
    while (clumps < target && attempts < maxAttempts) {
      attempts++;
      const a = rnd() * Math.PI * 2;
      const rr = rMin + Math.sqrt(rnd()) * (rMax - rMin);
      const x = def.x + Math.cos(a) * rr;
      const z = def.z + Math.sin(a) * rr;
      if (!insideIslet(i, x, z, 0.75)) continue;
      if (Math.hypot(x - def.x, z - def.z) > boundaryRadius(i, Math.atan2(z - def.z, x - def.x)) * 0.965) continue;
      const pd = pathDistanceAt(i, x, z);
      if (pd < 1.15) continue;
      let ok = true;
      for (const p of pools) {
        if (Math.hypot(x - p.x, z - p.z) < p.r + POOL_RIM + 0.5) {
          ok = false;
          break;
        }
      }
      if (!ok) continue;
      for (const c of channels) {
        if (channelDistance(c, x, z) < c.w * 0.5 + 0.55) {
          ok = false;
          break;
        }
      }
      if (!ok) continue;
      for (const s of springs) {
        if (Math.hypot(x - s.x, z - s.z) < s.r + 0.55) {
          ok = false;
          break;
        }
      }
      if (!ok) continue;
      for (const f of forges) {
        if (Math.hypot(x - f.x, z - f.z) < f.radius * 0.9 + 0.35) {
          ok = false;
          break;
        }
      }
      if (!ok) continue;
      for (const c of curio) {
        if (Math.hypot(x - c.x, z - c.z) < 1.5) {
          ok = false;
          break;
        }
      }
      if (i === 0) {
        if (Math.hypot(x - EMBER_ECHO.x, z - EMBER_ECHO.z) < 2.1) continue;
        if (Math.hypot(x - EMBER_STAIR.x, z - EMBER_STAIR.z) < 2.3) continue;
      }
      if (i === 4 && Math.hypot(x - EMBER_HEARTH.x, z - EMBER_HEARTH.z) < 5.6) continue;
      for (const cl of colliders) {
        if (Math.hypot(x - cl.x, z - cl.z) < cl.r * 0.92 + 0.3) {
          ok = false;
          break;
        }
      }
      if (!ok) continue;
      for (const b of bridges) {
        const hx = b.from === i ? b.startX : b.endX;
        const hz = b.from === i ? b.startZ : b.endZ;
        if (Math.hypot(x - hx, z - hz) < 3.0) {
          ok = false;
          break;
        }
      }
      if (!ok) continue;
      // keep the arena floor calm; plants thicken toward the rim and in noisy patches
      const dc = Math.hypot(x - def.x, z - def.z);
      const outer = smoothstep(def.clearRadius * 0.88, def.clearRadius * 1.42, dc);
      const rimBoost = 0.76 + 0.36 * smoothstep(def.radius * 0.7, def.radius * 0.95, dc);
      const patch = 0.55 + 0.45 * Math.sin(x * 0.37 + def.phase) * Math.cos(z * 0.31 - def.phase * 0.7);
      const accept = outer * rimBoost * (0.66 + 0.34 * patch);
      if (rnd() > accept) continue;

      const lilyChance = 0.17 + 0.07 * Math.sin(x * 0.23 + z * 0.19 + i);
      if (rnd() < lilyChance) {
        addLilyGroup(buf, rnd, x, z, 0.95 + rnd() * 0.28);
        totalShoots += 5;
      } else {
        const fernPatch = rnd() < 0.36;
        const sub = fernPatch ? 2 + Math.floor(rnd() * 2) : 3 + Math.floor(rnd() * 3);
        for (let s = 0; s < sub; s++) {
          const a = rnd() * Math.PI * 2;
          const rr = s === 0 ? 0 : (0.38 + rnd() * 0.46) * densityScale;
          const px = x + Math.cos(a) * rr;
          const pz = z + Math.sin(a) * rr;
          if (fernPatch && s < Math.max(1, sub - 1)) {
            addFern(buf, rnd, px, pz, 0.82 + rnd() * 0.36);
            totalShoots += 2;
          } else {
            addShootClump(buf, rnd, px, pz, 0.8 + rnd() * 0.42);
            totalShoots += 8;
          }
        }
        if (fernPatch && rnd() < 0.6) {
          addShootClump(buf, rnd, x + (rnd() - 0.5) * 0.55, z + (rnd() - 0.5) * 0.55, 0.75 + rnd() * 0.3);
          totalShoots += 6;
        }
      }
      clumps++;
    }
    const geo = bufToGeometry(buf);
    const mesh = new THREE.Mesh(geo, createPlantMaterial(i));
    mesh.name = `ember_plants_${i}`;
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    mesh.frustumCulled = false;
    root.add(mesh);
    totalClumps += clumps;
  }

  return {
    root,
    clumpCount: totalClumps,
    shootCount: totalShoots,
    setPushers(list: readonly { x: number; z: number; r: number }[]): void {
      const arr = EMBER_PUSHERS.array;
      const n = Math.min(12, list.length);
      for (let i = 0; i < 12; i++) {
        if (i < n) {
          const p = list[i]!;
          arr[i]!.set(p.x, p.z, Math.max(0.15, p.r), 1);
        } else {
          arr[i]!.set(0, 0, 0, 0);
        }
      }
      EMBER_PUSHERS.countUniform.value = n;
    },
  };
}
