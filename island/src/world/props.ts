import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { BridgeDef, IsletDef } from './layout.ts';
import {
  BRIDGES,
  BRIDGE_WIDTH,
  ISLET_PATHS,
  SHRINE_OFFSET_X,
  SHRINE_OFFSET_Z,
  boundaryRadius,
  heightAtIslet,
  insideIslet,
  pathDistanceAt,
  PATH_WIDTH,
} from './layout.ts';
import {
  PALETTE,
  BLIGHT_GROUND,
  BLIGHT_TIP,
  BLIGHT_UNIFORMS,
  WORLD_UNIFORMS,
  bloomFunctions,
  bloomUniformDecl,
  createRevealMaterial,
  createToonMaterial,
  focusFadeGLSL,
} from './toon.ts';
import { clamp, mulberry32, smoothstep } from './noise.ts';

export interface PropCollider {
  x: number;
  z: number;
  r: number;
}

export interface PropsView {
  root: THREE.Group;
  colliders: PropCollider[];
  collidersByIslet: PropCollider[][];
  update(time: number): void;
}

type Color = THREE.Color;

const _color = new THREE.Color();
const _m4 = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _v = new THREE.Vector3();
const _s = new THREE.Vector3();

function c(hex: number): Color {
  return new THREE.Color(hex);
}

function bake(
  geo: THREE.BufferGeometry,
  color: Color,
  opts?: {
    flat?: boolean;
    colorFn?: (x: number, y: number, z: number, nx: number, ny: number, nz: number, out: Color) => void;
  }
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
  if (opts?.flat || !g.attributes.normal) g.computeVertexNormals();
  const pos = g.attributes.position;
  const nrm = g.attributes.normal;
  const count = pos.count;
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    if (opts?.colorFn) {
      opts.colorFn(pos.getX(i), pos.getY(i), pos.getZ(i), nrm.getX(i), nrm.getY(i), nrm.getZ(i), _color);
    } else {
      _color.copy(color);
    }
    colors[i * 3] = _color.r;
    colors[i * 3 + 1] = _color.g;
    colors[i * 3 + 2] = _color.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return g;
}

function placeGeo(
  geo: THREE.BufferGeometry,
  x: number,
  y: number,
  z: number,
  rx = 0,
  ry = 0,
  rz = 0,
  sx = 1,
  sy = sx,
  sz = sx
): THREE.BufferGeometry {
  _e.set(rx, ry, rz, 'YXZ');
  _q.setFromEuler(_e);
  _m4.compose(_v.set(x, y, z), _q, _s.set(sx, sy, sz));
  geo.applyMatrix4(_m4);
  return geo;
}

function mergeOrThrow(parts: THREE.BufferGeometry[], label: string): THREE.BufferGeometry {
  if (parts.length === 0) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(0), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(0), 3));
    g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(0), 3));
    return g;
  }
  const merged = mergeGeometries(parts, false);
  if (!merged) throw new Error(`merge failed: ${label}`);
  for (const p of parts) p.dispose();
  return merged;
}

function bakeAttr(
  geo: THREE.BufferGeometry,
  color: Color,
  center: { x: number; y: number; z: number },
  thresh: number,
  opts?: {
    flat?: boolean;
    colorFn?: (x: number, y: number, z: number, nx: number, ny: number, nz: number, out: Color) => void;
  }
): THREE.BufferGeometry {
  const g = bake(geo, color, opts);
  const count = g.attributes.position.count;
  const centers = new Float32Array(count * 3);
  const th = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    centers[i * 3] = center.x;
    centers[i * 3 + 1] = center.y;
    centers[i * 3 + 2] = center.z;
    th[i] = thresh;
  }
  g.setAttribute('aCenter', new THREE.BufferAttribute(centers, 3));
  g.setAttribute('aThresh', new THREE.BufferAttribute(th, 1));
  return g;
}

type TreeSpecies = 'oak' | 'blossom' | 'poplar';

interface Placement {
  x: number;
  z: number;
  s: number;
  rot: number;
  seed: number;
  species?: TreeSpecies;
}

interface ArchPlacement {
  bridge: BridgeDef;
  isSource: boolean;
  cx: number;
  cz: number;
  p1x: number;
  p1z: number;
  p1y: number;
  p2x: number;
  p2z: number;
  p2y: number;
  nx: number;
  nz: number;
  baseY: number;
}

interface IsletPlan {
  trees: Placement[];
  mushrooms: Placement[];
  rocks: Placement[];
  beds: Placement[];
  reeds: Placement[];
  ruins: Placement[];
  brambles: Placement[];
  arches: ArchPlacement[];
  ancientTree: Placement | null;
  shrine: { x: number; z: number } | null;
  colliders: PropCollider[];
}

function makePlan(def: IsletDef): IsletPlan {
  const i = def.index;
  const rnd = mulberry32(9001 + i * 131);
  const plan: IsletPlan = {
    trees: [],
    mushrooms: [],
    rocks: [],
    beds: [],
    reeds: [],
    ruins: [],
    brambles: [],
    arches: [],
    ancientTree: null,
    shrine: null,
    colliders: [],
  };
  const clearR = def.clearRadius;
  const worldY = (x: number, z: number): number => heightAtIslet(i, x, z);
  const bridgeHeads: { x: number; z: number }[] = [];
  for (const b of BRIDGES) {
    if (b.from === i) bridgeHeads.push({ x: b.startX, z: b.startZ });
    if (b.to === i) bridgeHeads.push({ x: b.endX, z: b.endZ });
    if (b.from === i || b.to === i) {
      const isSource = b.from === i;
      const hx = isSource ? b.startX : b.endX;
      const hz = isSource ? b.startZ : b.endZ;
      const inward = isSource ? -1 : 1;
      const cx = hx + b.dirX * inward * 1.1;
      const cz = hz + b.dirZ * inward * 1.1;
      const nx = b.nx;
      const nz = b.nz;
      const p1x = cx + nx * 2.55;
      const p1z = cz + nz * 2.55;
      const p2x = cx - nx * 2.55;
      const p2z = cz - nz * 2.55;
      const arch: ArchPlacement = {
        bridge: b,
        isSource,
        cx,
        cz,
        p1x,
        p1z,
        p1y: worldY(p1x, p1z),
        p2x,
        p2z,
        p2y: worldY(p2x, p2z),
        nx,
        nz,
        baseY: (worldY(p1x, p1z) + worldY(p2x, p2z)) * 0.5,
      };
      plan.arches.push(arch);
      plan.colliders.push({ x: p1x, z: p1z, r: 0.55 });
      plan.colliders.push({ x: p2x, z: p2z, r: 0.55 });
    }
  }
  if (i === 0) {
    plan.shrine = { x: def.x + SHRINE_OFFSET_X, z: def.z + SHRINE_OFFSET_Z };
    plan.colliders.push({ x: plan.shrine.x, z: plan.shrine.z, r: 1.45 });
  }
  const waterfallPoint = (): { x: number; z: number } | null => {
    if (!def.waterfall) return null;
    const R = boundaryRadius(i, def.waterfallAngle);
    return { x: def.x + Math.cos(def.waterfallAngle) * R, z: def.z + Math.sin(def.waterfallAngle) * R };
  };
  const wf = waterfallPoint();
  const valid = (x: number, z: number, rad: number, tall: boolean): boolean => {
    if (!insideIslet(i, x, z, rad + 1.0)) return false;
    const dx = x - def.x;
    const dz = z - def.z;
    const dC = Math.hypot(dx, dz);
    if (dC - rad < clearR) return false;
    // keep paths and bridge mouths clear
    if (pathDistanceAt(i, x, z) < PATH_WIDTH * 0.5 + rad + 0.7) return false;
    for (const bh of bridgeHeads) {
      if (Math.hypot(x - bh.x, z - bh.z) < BRIDGE_WIDTH * 0.5 + rad + 2.0) return false;
    }
    if (wf && Math.hypot(x - wf.x, z - wf.z) < rad + 3.2) return false;
    if (tall && dz > def.radius * 0.08) return false;
    for (const a of plan.arches) {
      if (Math.hypot(x - a.cx, z - a.cz) < 3.3 + rad) return false;
    }
    for (const col of plan.colliders) {
      if (Math.hypot(x - col.x, z - col.z) < col.r + rad + 1.3) return false;
    }
    return true;
  };
  const tryPlace = (
    target: Placement[],
    count: number,
    rad: number,
    tall: boolean,
    sMin: number,
    sMax: number,
    minGap: number,
    fixed?: (x: number, z: number, rnd: () => number) => boolean
  ): void => {
    let placed = 0;
    for (let attempt = 0; attempt < 400 && placed < count; attempt++) {
      const a = rnd() * Math.PI * 2;
      const rr = Math.sqrt(rnd()) * def.radius * 1.13;
      const x = def.x + Math.cos(a) * rr;
      const z = def.z + Math.sin(a) * rr;
      if (!valid(x, z, rad, tall)) continue;
      if (fixed && !fixed(x, z, rnd)) continue;
      let tooClose = false;
      for (const p of target) {
        if (Math.hypot(x - p.x, z - p.z) < minGap + (p.s + 1) * 0.5) {
          tooClose = true;
          break;
        }
      }
      for (const p of plan.trees) {
        if (Math.hypot(x - p.x, z - p.z) < minGap + p.s * 0.7) {
          tooClose = true;
          break;
        }
      }
      if (tooClose) continue;
      const s = sMin + rnd() * (sMax - sMin);
      const p: Placement = { x, z, s, rot: rnd() * Math.PI * 2, seed: Math.floor(rnd() * 1e9) };
      target.push(p);
      placed++;
    }
  };

  if (i === 4) {
    // ancient tree and ruins on the boss rim, away from the camera side (+Z)
    const ang = -2.15;
    const dist = def.radius * 0.8;
    const ax = def.x + Math.cos(ang) * dist;
    const az = def.z + Math.sin(ang) * dist;
    plan.ancientTree = { x: ax, z: az, s: 0.98, rot: 0.4, seed: 771, species: 'oak' };
    plan.colliders.push({ x: ax, z: az, r: 2.35 });
    // ruins around rim sides/back
    const ruinAngles = [-2.85, -1.45, -0.7, 2.55, 1.95, -0.15];
    for (let k = 0; k < ruinAngles.length; k++) {
      const a = ruinAngles[k]! + (rnd() - 0.5) * 0.16;
      const rr = def.radius * (0.76 + rnd() * 0.12);
      const x = def.x + Math.cos(a) * rr;
      const z = def.z + Math.sin(a) * rr;
      if (z - def.z > def.radius * 0.1) continue;
      if (!insideIslet(i, x, z, 1.4)) continue;
      if (pathDistanceAt(i, x, z) < 2.4) continue;
      if (Math.hypot(x - ax, z - az) < 4.0) continue;
      if (bridgeHeads.some((bh) => Math.hypot(x - bh.x, z - bh.z) < 3.4)) continue;
      plan.ruins.push({ x, z, s: 1.1 + rnd() * 0.4, rot: rnd() * 6.28, seed: Math.floor(rnd() * 1e9) });
      plan.colliders.push({ x, z, r: 1.05 });
    }
  }

  // Trees live only behind the far (-Z) rim and the outer sides, so canopies never cover the playable circle.
  const treeCount = i === 0 ? 4 : i === 4 ? 3 : 5;
  const speciesCycle: TreeSpecies[] =
    i === 0 ? ['oak', 'blossom', 'poplar', 'oak'] : ['oak', 'blossom', 'poplar', 'oak', 'oak'];
  for (let attempt = 0; attempt < 600 && plan.trees.length < treeCount; attempt++) {
    const a = rnd() * Math.PI * 2;
    const rr = def.radius * (0.68 + rnd() * 0.26);
    const x = def.x + Math.cos(a) * rr;
    const z = def.z + Math.sin(a) * rr;
    const lx = x - def.x;
    const lz = z - def.z;
    const dC = Math.hypot(lx, lz);
    if (!insideIslet(i, x, z, 2.45)) continue;
    if (lz > def.radius * 0.02) continue;
    if (lz > -def.radius * 0.26 && Math.abs(lx) < def.radius * 0.66) continue;
    if (dC < Math.max(clearR + 2.4, def.radius * 0.66)) continue;
    if (pathDistanceAt(i, x, z) < PATH_WIDTH * 0.5 + 3.0) continue;
    if (bridgeHeads.some((bh) => Math.hypot(x - bh.x, z - bh.z) < 6.0)) continue;
    if (wf && Math.hypot(x - wf.x, z - wf.z) < 5.2) continue;
    if (plan.arches.some((ar) => Math.hypot(x - ar.cx, z - ar.cz) < 4.8)) continue;
    if (plan.colliders.some((col) => Math.hypot(x - col.x, z - col.z) < col.r + 3.0)) continue;
    if (plan.trees.some((t) => Math.hypot(x - t.x, z - t.z) < 5.0)) continue;
    if (plan.ancientTree && Math.hypot(x - plan.ancientTree.x, z - plan.ancientTree.z) < 6.5) continue;
    const species = speciesCycle[plan.trees.length % speciesCycle.length]!;
    const s = species === 'poplar' ? 0.86 + rnd() * 0.12 : 0.82 + rnd() * 0.16;
    plan.trees.push({ x, z, s, rot: rnd() * Math.PI * 2, seed: Math.floor(rnd() * 1e9), species });
  }
  const mushroomCount = i === 0 ? 2 : i === 4 ? 4 : 4;
  tryPlace(
    plan.mushrooms,
    mushroomCount,
    0.55,
    true,
    0.62,
    0.92,
    1.8,
    (x, z) => Math.hypot(x - def.x, z - def.z) > def.radius * 0.66 && z - def.z < def.radius * 0.3
  );
  const rockCount = i === 0 ? 5 : i === 4 ? 10 : 8;
  tryPlace(plan.rocks, rockCount, 0.85, false, 0.55, 1.35, 1.5);
  const bedCount = i === 0 ? 4 : i === 4 ? 7 : 6;
  tryPlace(plan.beds, bedCount, 0.85, false, 0.8, 1.1, 1.6);
  const reedCount = i === 0 ? 2 : 4;
  tryPlace(plan.reeds, reedCount, 0.6, false, 0.8, 1.15, 1.2);
  const brambleCount = i === 4 ? 9 : 8;
  for (let attempt = 0; attempt < 300 && plan.brambles.length < brambleCount; attempt++) {
    const a = rnd() * Math.PI * 2;
    const rr = def.radius * (0.76 + rnd() * 0.18);
    const x = def.x + Math.cos(a) * rr;
    const z = def.z + Math.sin(a) * rr;
    if (!insideIslet(i, x, z, 0.9)) continue;
    if (pathDistanceAt(i, x, z) < PATH_WIDTH * 0.5 + 1.0) continue;
    if (bridgeHeads.some((bh) => Math.hypot(x - bh.x, z - bh.z) < 3.8)) continue;
    if (plan.brambles.some((b) => Math.hypot(x - b.x, z - b.z) < 4.5)) continue;
    plan.brambles.push({ x, z, s: 0.85 + rnd() * 0.35, rot: rnd() * 6.28, seed: Math.floor(rnd() * 1e9) });
  }

  const pushCol = (x: number, z: number, r: number): void => {
    plan.colliders.push({ x, z, r });
  };
  for (const p of plan.trees) pushCol(p.x, p.z, 0.72 * p.s);
  for (const p of plan.mushrooms) pushCol(p.x, p.z, 0.46 * p.s);
  for (const p of plan.rocks) pushCol(p.x, p.z, 0.72 * p.s);
  return plan;
}

interface LeafBucket {
  centers: number[];
  puffs: number[];
  sizes: number[];
  rots: number[];
  seeds: number[];
  tints: number[];
  shadowParts: THREE.BufferGeometry[];
}

function createLeafBucket(): LeafBucket {
  return { centers: [], puffs: [], sizes: [], rots: [], seeds: [], tints: [], shadowParts: [] };
}

function createLeafTexture(): THREE.DataTexture {
  const size = 128;
  const data = new Uint8Array(size * size * 4);
  const leafCount = 8;
  const leaves: { cx: number; cy: number; ca: number; sa: number; a: number; b: number; tone: number }[] = [];
  for (let k = 0; k < leafCount; k++) {
    const ang = (k / leafCount) * Math.PI * 2 + 0.35;
    const r = k === 0 ? 0.05 : 0.32 + (k % 3) * 0.05;
    const len = 0.38 + (k % 2) * 0.05;
    const wid = 0.16 + (k % 3) * 0.018;
    leaves.push({
      cx: Math.cos(ang) * r,
      cy: Math.sin(ang) * r,
      ca: Math.cos(ang),
      sa: Math.sin(ang),
      a: len,
      b: wid,
      tone: 0.76 + ((k * 37) % 10) / 40,
    });
  }
  const sample = (x: number, y: number): { inside: boolean; tone: number; vein: boolean } => {
    let inside = false;
    let tone = 0;
    let vein = false;
    // thin central sprig
    if (Math.abs(x) < 0.028 && y > -0.08 && y < 0.46) {
      inside = true;
      tone = Math.max(tone, 0.72);
    }
    for (const lf of leaves) {
      const dx = x - lf.cx;
      const dy = y - lf.cy;
      // leaves point outward: rotate so +u is along the radial angle
      const u = dx * lf.sa - dy * lf.ca;
      const v = dx * lf.ca + dy * lf.sa;
      const q = (u * u) / (lf.a * lf.a) + (v * v) / (lf.b * lf.b);
      if (q < 1) {
        inside = true;
        if (q > 0.86 && (u * u) / (lf.a * lf.a) + (v * v) / (lf.b * lf.b) > 0.92) {
          // rounded edge
        }
        tone = Math.max(tone, lf.tone);
        if (Math.abs(v) < 0.024 && Math.abs(u) < lf.a * 0.78) vein = true;
      }
    }
    return { inside, tone, vein };
  };
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      let cov = 0;
      let toneSum = 0;
      let veinAny = false;
      for (let sy = 0; sy < 2; sy++) {
        for (let sx = 0; sx < 2; sx++) {
          const x = ((px + 0.25 + sx * 0.5) / size) * 2 - 1;
          const y = ((py + 0.25 + sy * 0.5) / size) * 2 - 1;
          const smp = sample(x, y);
          if (smp.inside) {
            cov += 0.25;
            toneSum += smp.tone;
            if (smp.vein) veinAny = true;
          }
        }
      }
      const o = (py * size + px) * 4;
      const gray = cov > 0 ? Math.round(215 + (toneSum / Math.max(cov, 0.001) - 0.7) * 120 - (veinAny ? 42 : 0)) : 0;
      const g = Math.max(90, Math.min(255, gray));
      data[o] = g;
      data[o + 1] = g;
      data[o + 2] = g;
      data[o + 3] = Math.round(cov * 255);
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.colorSpace = THREE.NoColorSpace;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  tex.flipY = false;
  tex.needsUpdate = true;
  return tex;
}

function createLeafMaterial(islet: number, leafTexture: THREE.Texture): THREE.ShaderMaterial {
  const uniforms = THREE.UniformsUtils.merge([THREE.UniformsLib.fog]);
  const mat = new THREE.ShaderMaterial({
    fog: true,
    side: THREE.DoubleSide,
    uniforms,
    vertexShader: /* glsl */ `
      ${bloomUniformDecl}
      uniform int uIsletIndex;
      uniform vec3 uFocus;
      uniform vec3 uSunDir;
      attribute vec3 aCenter;
      attribute vec3 aPuff;
      attribute vec2 aSize;
      attribute float aRot;
      attribute float aSeed;
      attribute float aTint;
      varying vec2 vUv;
      varying vec3 vWorld;
      varying vec3 vPuff;
      varying vec3 vCenter;
      varying float vTint;
      varying float vSeed;
      varying vec4 vClipPos;
      varying vec4 vFocusClipPos;
      varying float vFogDepth;
      void main() {
        vec3 C = aCenter;
        float sway = sin(uTime * 1.35 + aSeed * 6.2831) * 0.05 + sin(uTime * 2.4 + aSeed * 13.0) * 0.02;
        C.x += sway;
        C.z += cos(uTime * 1.1 + aSeed * 9.4) * 0.035;
        C.y += sin(uTime * 1.7 + aSeed * 4.0) * 0.015;
        vec3 camRight = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
        vec3 camUp = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
        float cr = cos(aRot);
        float sr = sin(aRot);
        vec2 q = vec2(position.x * aSize.x, position.y * aSize.y);
        vec2 rq = vec2(q.x * cr - q.y * sr, q.x * sr + q.y * cr);
        vec3 wp = C + camRight * rq.x + camUp * rq.y;
        vUv = uv;
        vWorld = wp;
        vPuff = aPuff;
        vCenter = C;
        vTint = aTint;
        vSeed = aSeed;
        vec4 mv = viewMatrix * vec4(wp, 1.0);
        vFogDepth = -mv.z;
        vClipPos = projectionMatrix * mv;
        vFocusClipPos = projectionMatrix * viewMatrix * vec4(uFocus + vec3(0.0, 0.4, 0.0), 1.0);
        gl_Position = vClipPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform int uIsletIndex;
      uniform sampler2D uLeafTex;
      uniform vec3 uSunDir;
      uniform vec3 uLitGreen;
      uniform vec3 uMidGreen;
      uniform vec3 uShadeGreen;
      uniform vec3 uLitPink;
      uniform vec3 uMidPink;
      uniform vec3 uShadePink;
      uniform vec3 uLitBlight;
      uniform vec3 uMidBlight;
      uniform vec3 uShadeBlight;
      uniform float uCutRadius;
      uniform vec3 fogColor;
      uniform float fogNear;
      uniform float fogFar;
      varying vec2 vUv;
      varying vec3 vWorld;
      varying vec3 vPuff;
      varying vec3 vCenter;
      varying float vTint;
      varying float vSeed;
      varying vec4 vClipPos;
      varying vec4 vFocusClipPos;
      varying float vFogDepth;
      ${bloomUniformDecl}
      ${bloomFunctions}
      ${focusFadeGLSL}
      void main() {
        vec4 tex = texture2D(uLeafTex, vUv);
        if (tex.a < 0.42) discard;
        {
          vec2 ndc = vClipPos.xy / max(vClipPos.w, 0.0001);
          vec2 fndc = vFocusClipPos.xy / max(vFocusClipPos.w, 0.0001);
          vec2 dv = ndc - fndc;
          dv.x *= 1.45;
          float cd = length(dv);
          float cut = 1.0 - smoothstep(uCutRadius * 0.62, uCutRadius, cd);
          if (vClipPos.w < vFocusClipPos.w - 0.2 && cut > bayer4v(gl_FragCoord.xy)) discard;
        }
        vec3 n = normalize(vWorld - vPuff);
        float ndl = dot(n, normalize(uSunDir));
        vec3 lit = uLitGreen;
        vec3 mid = uMidGreen;
        vec3 shade = uShadeGreen;
        if (vTint > 0.5) {
          lit = uLitPink;
          mid = uMidPink;
          shade = uShadePink;
        }
        vec3 col = mix(shade, mid, smoothstep(-0.42, 0.12, ndl));
        col = mix(col, lit, smoothstep(0.08, 0.58, ndl));
        vec3 blit = uLitBlight;
        vec3 bmid = uMidBlight;
        vec3 bshade = uShadeBlight;
        if (vTint > 0.5) {
          blit = mix(uLitBlight, uLitPink * 0.7, 0.14);
          bmid = mix(uMidBlight, uMidPink * 0.5, 0.12);
        }
        vec3 bcol = mix(bshade, bmid, smoothstep(-0.42, 0.12, ndl));
        bcol = mix(bcol, blit, smoothstep(0.08, 0.58, ndl));
        float bloom = localBloomAt(vCenter.xz, uIsletIndex);
        col = mix(bcol, col, bloom);
        col *= 0.82 + 0.24 * tex.r;
        col *= 0.93 + 0.12 * sin(vSeed * 21.0);
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        float fogFactor = smoothstep(fogNear, fogFar, vFogDepth);
        gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, fogFactor);
      }
    `,
  });
  mat.uniforms.uTime = WORLD_UNIFORMS.uTime;
  mat.uniforms.uCenter = WORLD_UNIFORMS.uCenter;
  mat.uniforms.uIsletRadius = WORLD_UNIFORMS.uIsletRadius;
  mat.uniforms.uBloom = WORLD_UNIFORMS.uBloom;
  Object.assign(mat.uniforms, BLIGHT_UNIFORMS);
  mat.uniforms.uFocus = WORLD_UNIFORMS.uFocus;
  mat.uniforms.uSunDir = WORLD_UNIFORMS.uSunDir;
  mat.uniforms.uIsletIndex = { value: islet };
  mat.uniforms.uLeafTex = { value: leafTexture };
  mat.uniforms.uCutRadius = { value: 0.55 };
  mat.uniforms.uLitGreen = { value: new THREE.Color(PALETTE.treeLit) };
  mat.uniforms.uMidGreen = { value: new THREE.Color(PALETTE.treeMid) };
  mat.uniforms.uShadeGreen = { value: new THREE.Color(PALETTE.treeShade) };
  mat.uniforms.uLitPink = { value: new THREE.Color(0xffd1e8) };
  mat.uniforms.uMidPink = { value: new THREE.Color(0xf472b6) };
  mat.uniforms.uShadePink = { value: new THREE.Color(0x9c4a83) };
  mat.uniforms.uLitBlight = { value: new THREE.Color(BLIGHT_TIP[islet]).multiplyScalar(0.95) };
  mat.uniforms.uMidBlight = { value: new THREE.Color(BLIGHT_GROUND[islet]).multiplyScalar(0.95) };
  mat.uniforms.uShadeBlight = { value: new THREE.Color(BLIGHT_GROUND[islet]).multiplyScalar(0.42) };
  return mat;
}

function createLeafMesh(bucket: LeafBucket, islet: number, leafTexture: THREE.Texture): THREE.Mesh | null {
  const count = bucket.centers.length / 3;
  if (count === 0) return null;
  const base = new THREE.PlaneGeometry(1, 1, 1, 1);
  const geo = new THREE.InstancedBufferGeometry();
  geo.index = base.index;
  geo.setAttribute('position', base.attributes.position!);
  geo.setAttribute('uv', base.attributes.uv!);
  base.dispose();
  geo.setAttribute('aCenter', new THREE.InstancedBufferAttribute(new Float32Array(bucket.centers), 3));
  geo.setAttribute('aPuff', new THREE.InstancedBufferAttribute(new Float32Array(bucket.puffs), 3));
  geo.setAttribute('aSize', new THREE.InstancedBufferAttribute(new Float32Array(bucket.sizes), 2));
  geo.setAttribute('aRot', new THREE.InstancedBufferAttribute(new Float32Array(bucket.rots), 1));
  geo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(new Float32Array(bucket.seeds), 1));
  geo.setAttribute('aTint', new THREE.InstancedBufferAttribute(new Float32Array(bucket.tints), 1));
  geo.instanceCount = count;
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 0), 1000);
  const mesh = new THREE.Mesh(geo, createLeafMaterial(islet, leafTexture));
  mesh.frustumCulled = false;
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  mesh.name = `leaves_${islet}`;
  return mesh;
}

function addLeafPuffs(
  bucket: LeafBucket,
  p: Placement,
  baseY: number,
  species: TreeSpecies,
  rnd: () => number,
  scaleMul = 1,
  cardBoost = 0
): { puffCenters: [number, number, number, number][] } {
  const s = p.s;
  const tint = species === 'blossom' ? 1 : 0;
  const puffs: [number, number, number, number, number, number, number][] = [];
  if (species === 'oak') {
    puffs.push(
      [0, 2.75, 0, 1.55, 0.95, 1.48, 112],
      [-1.12, 2.35, 0.25, 1.1, 0.78, 1.02, 92],
      [1.12, 2.4, -0.15, 1.08, 0.78, 1.0, 92],
      [0.1, 2.45, -1.02, 1.05, 0.76, 0.96, 86]
    );
  } else if (species === 'poplar') {
    puffs.push(
      [0, 2.3, 0, 0.86, 0.88, 0.86, 96],
      [0.05, 2.92, 0.04, 0.68, 0.72, 0.68, 80],
      [0.02, 3.42, 0.03, 0.46, 0.5, 0.46, 64]
    );
  } else {
    puffs.push(
      [0, 2.58, 0, 1.36, 0.88, 1.28, 100],
      [-1.0, 2.3, 0.18, 0.96, 0.7, 0.9, 80],
      [0.96, 2.34, -0.12, 0.94, 0.68, 0.88, 80]
    );
  }
  const centers: [number, number, number, number][] = [];
  for (const [dx, dy, dz, rx, ry, rz, baseCount] of puffs) {
    const px = p.x + dx * s * scaleMul;
    const py = baseY + dy * s * scaleMul;
    const pz = p.z + dz * s * scaleMul;
    const Rx = rx * s * scaleMul;
    const Ry = ry * s * scaleMul;
    const Rz = rz * s * scaleMul;
    centers.push([px, py, pz, Math.max(Rx, Ry, Rz)]);
    const count = baseCount + cardBoost + Math.floor(rnd() * 8);
    const avgR = (Rx + Ry + Rz) / 3;
    for (let k = 0; k < count; k++) {
      const golden = 2.39996323;
      const yy = 1 - (2 * (k + 0.5)) / count;
      const rad = Math.sqrt(Math.max(0, 1 - yy * yy));
      const theta = golden * k + rnd() * 0.35;
      const dxn = Math.cos(theta) * rad;
      const dyn = yy;
      const dzn = Math.sin(theta) * rad;
      const shell = 0.82 + rnd() * 0.3;
      const cx = px + dxn * Rx * shell;
      const cy = py + dyn * Ry * shell;
      const cz = pz + dzn * Rz * shell;
      const cardSize = Math.max(0.58, avgR * (0.72 + rnd() * 0.28)) * (species === 'poplar' ? 0.82 : 1) * scaleMul;
      bucket.centers.push(cx, cy, cz);
      bucket.puffs.push(px, py, pz);
      bucket.sizes.push(cardSize, cardSize * (0.85 + rnd() * 0.2));
      bucket.rots.push(rnd() * Math.PI * 2);
      bucket.seeds.push(rnd());
      bucket.tints.push(tint);
    }
    // low-poly shadow proxy sphere
    const proxy = new THREE.IcosahedronGeometry(1, 1);
    placeGeo(proxy, px, py, pz, 0, 0, 0, Rx * 0.86, Ry * 0.86, Rz * 0.86);
    bucket.shadowParts.push(proxy);
  }
  return { puffCenters: centers };
}

function tubePart(
  pts: THREE.Vector3[],
  r0: number,
  r1: number,
  sides: number,
  colA: Color,
  colB: Color,
  tubeOutlet?: { verts: number[]; cols: number[]; indices: number[] }
): THREE.BufferGeometry {
  const verts: number[] = [];
  const cols: number[] = [];
  const indices: number[] = [];
  addTubeGeometry(verts, cols, indices, pts, r0, r1, sides, colA, colB);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
  g.setIndex(indices);
  g.computeVertexNormals();
  const non = g.toNonIndexed();
  g.dispose();
  void tubeOutlet;
  return non;
}

function buildTree(p: Placement, y: number, occluders: THREE.BufferGeometry[], bucket: LeafBucket): void {
  const s = p.s;
  const rnd = mulberry32(p.seed);
  const species: TreeSpecies = p.species ?? 'oak';
  const barkA = species === 'blossom' ? c(0x5c3f5a) : species === 'poplar' ? c(0x66546e) : c(0x4f3760);
  const barkB = species === 'blossom' ? c(0x855a76) : species === 'poplar' ? c(0x8b748c) : c(0x7b5674);
  const trunkH = species === 'poplar' ? 2.55 : species === 'blossom' ? 2.05 : 2.2;
  const rBase = (species === 'poplar' ? 0.32 : species === 'blossom' ? 0.36 : 0.42) * s;
  const leanAng = p.rot + rnd() * 0.7;
  const lean = (0.22 + rnd() * 0.22) * s;
  const pts: THREE.Vector3[] = [];
  const steps = 5;
  for (let k = 0; k <= steps; k++) {
    const t = k / steps;
    const curve = Math.pow(t, 1.7) * lean;
    const flare = t < 0.15 ? 1.55 - t * 3.0 : 1.0;
    pts.push(
      new THREE.Vector3(p.x + Math.cos(leanAng) * curve, y - 0.12 + t * trunkH * s, p.z + Math.sin(leanAng) * curve)
    );
    void flare;
  }
  // curved tapered trunk with root flare via extra base ring points
  const spine: THREE.Vector3[] = [];
  spine.push(new THREE.Vector3(p.x + Math.cos(leanAng) * 0.02, y - 0.18, p.z + Math.sin(leanAng) * 0.02));
  spine.push(new THREE.Vector3(p.x + Math.cos(leanAng) * 0.04, y + 0.12 * s, p.z + Math.sin(leanAng) * 0.04));
  for (let k = 1; k <= steps; k++) spine.push(pts[k]!);
  const trunk = tubePart(spine, rBase * 1.5, rBase * 0.62, 7, barkA, barkB);
  occluders.push(trunk);
  // root flare buttresses
  for (let k = 0; k < 4; k++) {
    const a = p.rot + k * 1.57 + rnd() * 0.4;
    const rp: THREE.Vector3[] = [
      new THREE.Vector3(p.x + Math.cos(a) * rBase * 0.6, y + 0.16, p.z + Math.sin(a) * rBase * 0.6),
      new THREE.Vector3(p.x + Math.cos(a) * rBase * 1.7, y + 0.06, p.z + Math.sin(a) * rBase * 1.7),
      new THREE.Vector3(p.x + Math.cos(a) * rBase * 2.5, y - 0.08, p.z + Math.sin(a) * rBase * 2.5),
    ];
    occluders.push(tubePart(rp, rBase * 0.42, rBase * 0.12, 5, barkA, barkA));
  }
  addLeafPuffs(bucket, p, y, species, rnd);
}

function buildRock(p: Placement, y: number, solid: THREE.BufferGeometry[]): void {
  const rnd = mulberry32(p.seed);
  const s = p.s;
  const geo = new THREE.IcosahedronGeometry(1, 1);
  const pos = geo.attributes.position;
  const jitter = (v: number, axis: number): number => {
    const k = Math.round(v * 91.7) * 13 + axis * 7 + p.seed;
    return Math.sin(k * 0.37) * 0.22;
  };
  for (let k = 0; k < pos.count; k++) {
    const x = pos.getX(k);
    const yy = pos.getY(k);
    const z = pos.getZ(k);
    pos.setXYZ(k, x + jitter(x, 1) * 0.7, yy + jitter(yy, 2) * 0.55, z + jitter(z, 3) * 0.7);
  }
  const sx = s * (1.0 + rnd() * 0.25);
  const sy = s * (0.78 + rnd() * 0.24);
  const sz = s * (0.85 + rnd() * 0.2);
  placeGeo(geo, p.x, y + sy * 0.54, p.z, (rnd() - 0.5) * 0.22, p.rot, (rnd() - 0.5) * 0.22, sx, sy, sz);
  const rockTop = c(0xa39ad6);
  const rockMid = c(0x6f60ab);
  const rockUnder = c(0x473a80);
  const rockGlint = c(0xc5b9ef);
  const mossA = c(0x5f9e66);
  const mossB = c(0x8cc85f);
  solid.push(
    bake(geo, rockTop, {
      flat: true,
      colorFn: (x, yy, z, nx, ny, nz, out) => {
        const facetH = Math.sin(x * 2.3 + z * 1.9 + yy * 1.7 + p.seed);
        if (ny > 0.34) {
          out.copy(rockTop).lerp(rockGlint, clamp(facetH * 0.3 + 0.2, 0, 0.55));
          if (Math.sin(x * 1.8 + z * 1.4 + p.seed) > -0.05) {
            const m = 0.5 + 0.5 * Math.sin(x * 2.9 - z * 2.1 + p.seed);
            out.lerp(mossA.clone().lerp(mossB, m), 0.68);
          }
        } else if (ny > -0.22) {
          out.copy(rockMid).multiplyScalar(0.9 + 0.16 * facetH);
          if (ny > 0.08 && Math.sin(x * 2.0 + z * 1.3) > 0.25) out.lerp(mossA, 0.45);
        } else {
          out.copy(rockUnder).multiplyScalar(0.9 + 0.12 * facetH);
        }
      },
    })
  );
  // raised moss cap patches
  if (rnd() > 0.3) {
    const mossPatch = new THREE.IcosahedronGeometry(0.42 * s, 1);
    placeGeo(
      mossPatch,
      p.x + (rnd() - 0.5) * 0.75 * s,
      y + sy * 1.13,
      p.z + (rnd() - 0.5) * 0.75 * s,
      0,
      rnd() * 6,
      0,
      1.25,
      0.3,
      1.05
    );
    solid.push(
      bake(mossPatch, mossB, {
        colorFn: (x, yy, z, nx, ny, nz, out) => {
          out.copy(mossA).lerp(mossB, clamp(ny * 0.5 + 0.5 + 0.18 * Math.sin(x * 4 + z * 3), 0, 1));
        },
      })
    );
  }
  if (rnd() > 0.4) {
    const small = new THREE.IcosahedronGeometry(0.42 * s, 1);
    placeGeo(
      small,
      p.x + (rnd() - 0.5) * 1.8 * s,
      y + 0.22 * s,
      p.z + (rnd() - 0.5) * 1.8 * s,
      0,
      rnd() * 6,
      0,
      1,
      0.75,
      1
    );
    solid.push(
      bake(small, rockTop, {
        flat: true,
        colorFn: (x, yy, z, nx, ny, nz, out) => {
          if (ny > 0.25) out.copy(rockTop).lerp(rockGlint, 0.2);
          else if (ny > -0.2) out.copy(rockMid);
          else out.copy(rockUnder);
        },
      })
    );
  }
}

/** Marks a part of something that turns see-through as one piece: its middle and its radius. */
function setWhole(geo: THREE.BufferGeometry, x: number, y: number, z: number, r: number): void {
  const n = geo.attributes.position.count;
  const whole = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) whole.set([x, y, z, r], i * 4);
  geo.setAttribute('aWhole', new THREE.BufferAttribute(whole, 4));
}

function buildMushroom(p: Placement, y: number, solid: THREE.BufferGeometry[]): void {
  const first = solid.length;
  const rnd = mulberry32(p.seed);
  const s = p.s;
  const stemH = (2.05 + rnd() * 0.5) * s;
  const lean = (rnd() - 0.5) * 0.18;
  const stem = new THREE.CylinderGeometry(0.25 * s, 0.37 * s, stemH, 8, 3);
  placeGeo(stem, p.x, y + stemH * 0.5 - 0.12, p.z, 0, p.rot, lean, 1, 1, 1);
  const stemTop = c(0xfff1dc);
  const stemBot = c(0xe4cdb8);
  solid.push(
    bake(stem, stemBot, {
      colorFn: (x, yy, z, nx, ny, nz, out) => {
        const t = clamp((yy - y) / stemH, 0, 1);
        out.copy(stemBot).lerp(stemTop, t);
        out.multiplyScalar(0.92 + 0.1 * Math.sin(yy * 7.0 + p.seed));
      },
    })
  );
  const topX = p.x + Math.sin(lean) * stemH * 0.5;
  const topZ = p.z;
  const topY = y + stemH - 0.14;
  const capR = (0.88 + rnd() * 0.38) * s;
  const cap = new THREE.SphereGeometry(capR, 18, 9, 0, Math.PI * 2, 0, Math.PI * 0.58);
  placeGeo(cap, topX, topY, topZ, 0, 0, 0, 1, 0.72, 1);
  const capTop = c(0xf25b52);
  const capRim = c(0x9c2a40);
  const capGlow = c(0xffc29a);
  solid.push(
    bake(cap, capTop, {
      colorFn: (x, yy, z, nx, ny, nz, out) => {
        const t = clamp(ny * 0.85 + 0.12, 0, 1);
        out.copy(capRim).lerp(capTop, t);
        // soft warm rim light on the sunlit side of the cap
        const rimBand = 1.0 - smoothstep(0.12, 0.34, ny);
        const sunSide = clamp(0.5 + 0.5 * (nx * -0.52 + nz * -0.65), 0, 1);
        out.lerp(capGlow, rimBand * sunSide * 0.55);
        out.multiplyScalar(0.95 + 0.09 * Math.sin(x * 3.1 + z * 2.7));
      },
    })
  );
  // dark gill shadow skirt under the cap
  const gill = new THREE.CylinderGeometry(capR * 0.98, capR * 0.6, 0.24 * s, 14, 1);
  placeGeo(gill, topX, topY - 0.1 * s, topZ);
  solid.push(
    bake(gill, c(0x6b3348), {
      colorFn: (x, yy, z, nx, ny, nz, out) => {
        out.copy(c(0x5b2d45)).lerp(c(0x9a4a58), clamp((yy - (topY - 0.2 * s)) / (0.22 * s), 0, 1));
      },
    })
  );
  const gillBand = new THREE.CylinderGeometry(capR * 0.82, capR * 0.68, 0.08 * s, 14, 1);
  placeGeo(gillBand, topX, topY - 0.02 * s, topZ);
  solid.push(bake(gillBand, c(0xe9c6b0)));
  // spots lie flat on the cap, evenly spread, with a dark outline so they still read in blight
  const spots = 9;
  const turn = rnd() * Math.PI * 2;
  for (let k = 0; k < spots; k++) {
    const theta = 0.12 + 1.12 * Math.sqrt(k / (spots - 1));
    const phi = turn + k * 2.39996;
    const r = capR * (0.2 - 0.07 * (k / (spots - 1)) + rnd() * 0.03);
    const at = new THREE.Vector3(
      Math.sin(theta) * Math.cos(phi),
      Math.cos(theta) * 0.72,
      Math.sin(theta) * Math.sin(phi)
    );
    const out = new THREE.Vector3(at.x, at.y / (0.72 * 0.72), at.z).normalize();
    const lay = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), out);
    for (const [size, lift, tone] of [
      [1.2, -0.012, 0x8f344c],
      [1, 0.014, 0xfff4e8],
    ] as const) {
      const spot = new THREE.IcosahedronGeometry(r * size, 1);
      spot.scale(1, 0.22, 1);
      spot.applyQuaternion(lay);
      spot.translate(
        topX + at.x * capR + out.x * lift,
        topY + at.y * capR + out.y * lift,
        topZ + at.z * capR + out.z * lift
      );
      solid.push(bake(spot, c(tone)));
    }
  }
  for (const part of solid.slice(first)) setWhole(part, topX, topY, topZ, capR);
}

function buildArch(a: ArchPlacement, solid: THREE.BufferGeometry[]): void {
  const stoneA = c(0x7c74a8);
  const stoneB = c(0x9991c0);
  const stoneC = c(0x655d8f);
  const mossA = c(0x5f9e66);
  const mossB = c(0x82bd5f);
  const pillar = (px: number, pz: number, baseY: number): void => {
    const blockHeights = [0.7, 0.62, 0.62];
    let yy = baseY - 0.08;
    for (let k = 0; k < blockHeights.length; k++) {
      const h = blockHeights[k]!;
      const rad = 0.52 - k * 0.045 + (k === 0 ? 0.1 : 0);
      const blk = new THREE.CylinderGeometry(rad * 0.92, rad, h, 6, 1);
      placeGeo(blk, px, yy + h * 0.5, pz, 0.03 * Math.sin(k * 3.1 + a.cx), k * 0.35, 0.03 * Math.cos(k * 2.3 + a.cz));
      const tone = k % 2 === 0 ? stoneA : stoneB;
      solid.push(
        bake(blk, tone, {
          flat: true,
          colorFn: (x, y2, z, nx, ny, nz, out) => {
            out.copy(tone);
            if (ny > 0.5 && Math.sin(x * 2.1 + z * 1.7) > 0.2) out.lerp(mossA, 0.55);
            else out.multiplyScalar(0.9 + 0.14 * Math.sin(y2 * 4.0 + x));
          },
        })
      );
      yy += h;
    }
  };
  pillar(a.p1x, a.p1z, a.p1y);
  pillar(a.p2x, a.p2z, a.p2y);
  // arch ring spanning the two pillars
  const torus = new THREE.TorusGeometry(2.55, 0.36, 6, 16, Math.PI);
  torus.scale(1, 0.5, 1);
  const yAxis = new THREE.Vector3(0, 1, 0);
  const xAxis = new THREE.Vector3(a.nx, 0, a.nz);
  const zAxis = new THREE.Vector3(-a.nz, 0, a.nx);
  const basis = new THREE.Matrix4().makeBasis(xAxis, yAxis, zAxis);
  basis.setPosition(a.cx, a.baseY + 1.86, a.cz);
  torus.applyMatrix4(basis);
  solid.push(
    bake(torus, stoneB, {
      flat: true,
      colorFn: (x, y2, z, nx, ny, nz, out) => {
        out.copy(stoneB).lerp(stoneA, 0.35 + 0.35 * Math.sin(x * 1.9 + z * 1.4));
        if (ny > 0.35 && Math.sin(x * 3.0 + z * 2.2) > -0.1) out.lerp(mossB, 0.55);
      },
    })
  );
  // mossy tufts
  const rnd = mulberry32(Math.floor((a.cx * 31 + a.cz * 17) * 100));
  for (let k = 0; k < 5; k++) {
    const theta = 0.35 + (k / 4) * 2.45;
    const lx = Math.cos(theta) * 2.55;
    const ly = Math.sin(theta) * 2.55 * 0.5;
    const wx = a.cx + xAxis.x * lx;
    const wz = a.cz + xAxis.z * lx;
    const moc = new THREE.IcosahedronGeometry(0.32 + rnd() * 0.16, 1);
    placeGeo(moc, wx, a.baseY + 1.86 + ly + 0.2, wz, 0, rnd() * 6, 0, 1.15, 0.55, 1.0);
    solid.push(
      bake(moc, mossB, {
        colorFn: (x, y2, z, nx, ny, nz, out) => {
          out.copy(mossA).lerp(mossB, clamp(ny * 0.6 + 0.5 + 0.2 * Math.sin(x * 3 + z * 2), 0, 1));
        },
      })
    );
  }
  // side stones at pillar bases
  const sideStone = new THREE.IcosahedronGeometry(0.42, 1);
  placeGeo(sideStone, a.p1x + a.bridge.dirX * 0.5, a.p1y + 0.16, a.p1z + a.bridge.dirZ * 0.5, 0, 1.2, 0, 1.2, 0.6, 1);
  solid.push(bake(sideStone, stoneC, { flat: true }));
}

function buildShrine(
  def: IsletDef,
  sx: number,
  sz: number,
  solid: THREE.BufferGeometry[],
  foliage: THREE.BufferGeometry[]
): THREE.Group {
  const x = sx;
  const z = sz;
  const y = heightAtIslet(def.index, x, z);
  const stoneA = c(0x8e86b5);
  const stoneB = c(0x6b6297);
  const stoneC = c(0xb0a9d0);
  const teal = c(0x2dd4bf);
  const steps: [number, number, number, number][] = [
    [1.95, 2.05, 0.24, 0.12],
    [1.48, 1.58, 0.22, 0.35],
    [1.06, 1.14, 0.2, 0.56],
  ];
  for (let k = 0; k < steps.length; k++) {
    const [rt, rb, h, yo] = steps[k]!;
    const g = new THREE.CylinderGeometry(rt, rb, h, 10, 1);
    placeGeo(g, x, y + yo, z, 0, k * 0.31, 0);
    solid.push(
      bake(g, k % 2 === 0 ? stoneA : stoneB, {
        flat: true,
        colorFn: (px, py, pz, nx, ny, nz, out) => {
          out.copy(k % 2 === 0 ? stoneA : stoneB).multiplyScalar(0.9 + 0.16 * Math.sin(px * 2.3 + pz * 1.9));
          if (ny > 0.6) out.lerp(stoneC, 0.2);
        },
      })
    );
  }
  for (let k = 0; k < 4; k++) {
    const a = Math.PI * 0.25 + k * Math.PI * 0.5;
    const px = x + Math.cos(a) * 1.12;
    const pz = z + Math.sin(a) * 1.12;
    const col = new THREE.CylinderGeometry(0.14, 0.18, 1.45, 6, 1);
    placeGeo(col, px, y + 1.38, pz, 0, a, 0.04 * Math.sin(k));
    solid.push(
      bake(col, stoneA, {
        flat: true,
        colorFn: (vx, vy, vz, nx, ny, nz, out) => {
          out.copy(stoneB).lerp(stoneA, clamp((vy - y) / 1.5, 0, 1));
          if (Math.abs(vy - (y + 1.55)) < 0.12) out.lerp(teal, 0.55);
        },
      })
    );
    const cap = new THREE.IcosahedronGeometry(0.22, 0);
    placeGeo(cap, px, y + 2.16, pz, 0, a, 0, 1.0, 0.75, 1.0);
    solid.push(bake(cap, stoneC, { flat: true }));
  }
  // central pedestal
  const ped = new THREE.CylinderGeometry(0.36, 0.48, 0.85, 8, 1);
  placeGeo(ped, x, y + 0.56 + 0.42, z);
  solid.push(bake(ped, stoneB, { flat: true }));
  const ring = new THREE.TorusGeometry(0.78, 0.07, 5, 18);
  placeGeo(ring, x, y + 1.55, z, Math.PI / 2, 0, 0);
  solid.push(bake(ring, teal));
  // small glowing shards lying on the dais
  for (let k = 0; k < 3; k++) {
    const a = k * 2.1 + 0.4;
    const shard = new THREE.OctahedronGeometry(0.16, 0);
    placeGeo(shard, x + Math.cos(a) * 0.7, y + 0.72, z + Math.sin(a) * 0.7, 0, a, 0.2, 0.7, 1.8, 0.7);
    solid.push(bake(shard, c(0x8af5e6)));
  }
  // little moss and vines on the shrine
  for (let k = 0; k < 4; k++) {
    const a = k * 1.7 + 0.6;
    const moss = new THREE.IcosahedronGeometry(0.26, 1);
    placeGeo(moss, x + Math.cos(a) * 1.7, y + 0.3, z + Math.sin(a) * 1.7, 0, a, 0, 1.2, 0.4, 1);
    foliage.push(bake(moss, c(0x5fae5a)));
  }
  // floating crystal group
  const group = new THREE.Group();
  group.position.set(x, y + 2.45, z);
  const crystalMat = new THREE.MeshToonMaterial({
    color: 0x8ff3ea,
    emissive: 0x2dd4bf,
    emissiveIntensity: 0.9,
    gradientMap: new THREE.DataTexture(new Uint8Array([200, 0, 0, 255, 255, 0, 0, 255]), 2, 1, THREE.RGBAFormat),
  });
  crystalMat.gradientMap!.minFilter = THREE.NearestFilter;
  crystalMat.gradientMap!.magFilter = THREE.NearestFilter;
  crystalMat.gradientMap!.needsUpdate = true;
  const main = new THREE.Mesh(new THREE.OctahedronGeometry(0.42, 0), crystalMat);
  main.scale.set(1, 1.75, 1);
  group.add(main);
  for (let k = 0; k < 3; k++) {
    const sh = new THREE.Mesh(new THREE.OctahedronGeometry(0.13, 0), crystalMat);
    const a = (k / 3) * Math.PI * 2;
    sh.position.set(Math.cos(a) * 0.72, Math.sin(a * 1.7) * 0.25, Math.sin(a) * 0.72);
    sh.scale.set(1, 1.5, 1);
    group.add(sh);
  }
  return group;
}

function buildRuin(p: Placement, y: number, solid: THREE.BufferGeometry[]): void {
  const rnd = mulberry32(p.seed);
  const s = p.s;
  const stoneA = c(0x8078ab);
  const stoneB = c(0x635b8d);
  const stoneC = c(0xa39bc9);
  const moss = c(0x5f9e66);
  const rune = c(0x4fe3d2);
  const base = new THREE.CylinderGeometry(0.66 * s, 0.78 * s, 0.34 * s, 8);
  placeGeo(base, p.x, y + 0.15 * s, p.z, 0, p.rot, 0);
  solid.push(
    bake(base, stoneB, {
      flat: true,
      colorFn: (x, yy, z, nx, ny, nz, out) => {
        out.copy(stoneB).multiplyScalar(0.9 + 0.15 * Math.sin(x * 2.5 + z * 2.1));
        if (ny > 0.5 && Math.sin(x * 3 + z * 2) > 0.1) out.lerp(moss, 0.5);
      },
    })
  );
  const segCount = 2 + Math.floor(rnd() * 2);
  let cy = y + 0.3 * s;
  const leanX = (rnd() - 0.5) * 0.16;
  const leanZ = (rnd() - 0.5) * 0.16;
  for (let k = 0; k < segCount; k++) {
    const h = (0.75 + rnd() * 0.28) * s;
    const rad = (0.4 - k * 0.035) * s;
    const col = new THREE.CylinderGeometry(rad * 0.9, rad, h, 7, 1);
    placeGeo(
      col,
      p.x + leanX * (k + 1) * 0.8,
      cy + h * 0.5,
      p.z + leanZ * (k + 1) * 0.8,
      leanZ * k,
      p.rot + k * 0.4,
      leanX * k
    );
    solid.push(
      bake(col, stoneA, {
        flat: true,
        colorFn: (x, yy, z, nx, ny, nz, out) => {
          out.copy(stoneB).lerp(stoneA, clamp((yy - y) / (2.8 * s), 0, 1));
          if (k === 0 && Math.abs(yy - (cy + h * 0.35)) < 0.09) out.lerp(rune, 0.75);
          if (ny > 0.4 && Math.sin(x * 2.7 + z * 2.2 + rnd() * 2) > 0.3) out.lerp(moss, 0.45);
        },
      })
    );
    cy += h * 0.94;
  }
  if (rnd() > 0.35) {
    const chunk = new THREE.CylinderGeometry(0.26 * s, 0.34 * s, 0.55 * s, 6);
    placeGeo(
      chunk,
      p.x + leanX * 3 + (rnd() - 0.5) * 0.3,
      cy + 0.12 * s,
      p.z + leanZ * 3 + (rnd() - 0.5) * 0.3,
      0.7 + rnd() * 0.5,
      rnd() * 6,
      0.5
    );
    solid.push(bake(chunk, stoneC, { flat: true }));
  }
  const fallen = 1 + Math.floor(rnd() * 2);
  for (let k = 0; k < fallen; k++) {
    const a = rnd() * Math.PI * 2;
    const drum = new THREE.CylinderGeometry(0.33 * s, 0.36 * s, 0.65 * s, 7);
    placeGeo(
      drum,
      p.x + Math.cos(a) * (0.95 + rnd() * 0.55) * s,
      y + 0.3 * s,
      p.z + Math.sin(a) * (0.95 + rnd() * 0.55) * s,
      Math.PI * 0.5,
      rnd() * 6,
      rnd() * 0.3
    );
    solid.push(
      bake(drum, stoneA, {
        flat: true,
        colorFn: (x, yy, z, nx, ny, nz, out) => {
          out.copy(stoneB).lerp(stoneA, 0.45 + 0.35 * Math.sin(x * 2 + z * 2));
          if (ny > 0.35 && Math.sin(x * 3.1 + z * 2.2) > 0.2) out.lerp(moss, 0.55);
        },
      })
    );
  }
  const mossBlob = new THREE.IcosahedronGeometry(0.34 * s, 1);
  placeGeo(mossBlob, p.x + 0.25, y + 0.42 * s, p.z + 0.2, 0, rnd() * 6, 0, 1.25, 0.45, 1);
  solid.push(
    bake(mossBlob, moss, {
      colorFn: (x, yy, z, nx, ny, nz, out) => {
        out.copy(moss).lerp(c(0x86c263), clamp(ny * 0.5 + 0.5, 0, 1));
      },
    })
  );
}

function buildReeds(p: Placement, y: number, foliage: THREE.BufferGeometry[]): void {
  const rnd = mulberry32(p.seed);
  const s = p.s;
  const greenA = c(0x6d9a4a);
  const greenB = c(0x9dbb58);
  const brown = c(0x8a5a3c);
  const count = 6 + Math.floor(rnd() * 4);
  for (let k = 0; k < count; k++) {
    const a = rnd() * Math.PI * 2;
    const rr = rnd() * 0.45 * s;
    const bx = p.x + Math.cos(a) * rr;
    const bz = p.z + Math.sin(a) * rr;
    const h = (0.95 + rnd() * 0.8) * s;
    const stem = new THREE.CylinderGeometry(0.025, 0.045, h, 4, 2);
    placeGeo(
      stem,
      bx + Math.sin(a) * 0.12,
      y + h * 0.5,
      bz + Math.cos(a) * 0.1,
      Math.cos(a) * 0.12,
      rnd() * 6,
      Math.sin(a) * 0.12
    );
    foliage.push(
      bake(stem, greenA, {
        colorFn: (x, yy, z, nx, ny, nz, out) => {
          out.copy(greenA).lerp(greenB, clamp((yy - y) / (1.8 * s), 0, 1));
        },
      })
    );
    if (rnd() > 0.45) {
      const head = new THREE.CylinderGeometry(0.075, 0.085, 0.3, 6, 1);
      placeGeo(
        head,
        bx + Math.sin(a) * 0.24,
        y + h - 0.1,
        bz + Math.cos(a) * 0.2,
        Math.cos(a) * 0.12,
        0,
        Math.sin(a) * 0.12
      );
      foliage.push(bake(head, brown));
    }
  }
}

function buildFlowerBed(
  p: Placement,
  y: number,
  foliage: THREE.BufferGeometry[],
  flowers: THREE.BufferGeometry[]
): void {
  const rnd = mulberry32(p.seed);
  const s = p.s;
  const leafCols = [c(0x4f9e5c), c(0x6ab957), c(0x3d8a5e)];
  for (let k = 0; k < 4; k++) {
    const a = rnd() * Math.PI * 2;
    const rr = rnd() * 0.45 * s;
    const leaf = new THREE.IcosahedronGeometry(0.34 * s, 1);
    placeGeo(leaf, p.x + Math.cos(a) * rr, y + 0.14, p.z + Math.sin(a) * rr, 0, a, 0, 1.2, 0.5, 0.95);
    foliage.push(bake(leaf, leafCols[k % leafCols.length]!));
  }
  const petalCols = [c(PALETTE.pink), c(0xfff3e4), c(PALETTE.gold), c(0xf9a8d4), c(0x9fe8ff)];
  const flowerCount = 7 + Math.floor(rnd() * 5);
  for (let k = 0; k < flowerCount; k++) {
    const a = rnd() * Math.PI * 2;
    const rr = Math.sqrt(rnd()) * 0.85 * s;
    const fx = p.x + Math.cos(a) * rr;
    const fz = p.z + Math.sin(a) * rr;
    const fy = y + 0.16;
    const h = (0.26 + rnd() * 0.3) * s;
    const thresh = rnd() * 0.34;
    const center = { x: fx, y: fy - 0.05, z: fz };
    const stem = new THREE.CylinderGeometry(0.016, 0.026, h, 4, 1);
    placeGeo(stem, fx, fy + h * 0.5, fz, 0, 0, (rnd() - 0.5) * 0.2);
    flowers.push(bakeAttr(stem, c(0x4f9e5c), center, thresh));
    const petalCol = petalCols[Math.floor(rnd() * petalCols.length)]!;
    const petals = 5;
    const rot = rnd() * 6.28;
    for (let q = 0; q < petals; q++) {
      const ang = rot + (q / petals) * Math.PI * 2;
      const petal = new THREE.OctahedronGeometry(0.11 * s, 0);
      placeGeo(
        petal,
        fx + Math.cos(ang) * 0.11 * s,
        fy + h + 0.01,
        fz + Math.sin(ang) * 0.11 * s,
        -0.35,
        -ang,
        0,
        1.0,
        0.38,
        1.45
      );
      flowers.push(bakeAttr(petal, petalCol, center, thresh));
    }
    const heart = new THREE.OctahedronGeometry(0.062 * s, 0);
    placeGeo(heart, fx, fy + h + 0.04, fz, 0, rot, 0, 1, 0.8, 1);
    flowers.push(bakeAttr(heart, c(PALETTE.gold), center, thresh));
  }
}

function buildScatteredFlowers(
  def: IsletDef,
  plan: IsletPlan,
  foliage: THREE.BufferGeometry[],
  flowers: THREE.BufferGeometry[]
): void {
  const rnd = mulberry32(6611 + def.index * 71);
  const petalCols = [c(PALETTE.pink), c(0xfff3e4), c(PALETTE.gold), c(0xf7b2d9)];
  const count = def.index === 4 ? 46 : 34;
  let placed = 0;
  for (let attempt = 0; attempt < 300 && placed < count; attempt++) {
    const a = rnd() * Math.PI * 2;
    const rr = Math.sqrt(rnd()) * def.radius * 0.95;
    const x = def.x + Math.cos(a) * rr;
    const z = def.z + Math.sin(a) * rr;
    if (!insideIslet(def.index, x, z, 1.1)) continue;
    if (Math.hypot(x - def.x, z - def.z) < def.clearRadius * 0.75) continue;
    if (pathDistanceAt(def.index, x, z) < PATH_WIDTH * 0.5 + 0.5) continue;
    let collides = false;
    for (const col of plan.colliders)
      if (Math.hypot(x - col.x, z - col.z) < col.r + 0.2) {
        collides = true;
        break;
      }
    if (collides) continue;
    const y = heightAtIslet(def.index, x, z);
    const s = 0.75 + rnd() * 0.35;
    const h = (0.22 + rnd() * 0.22) * s;
    const thresh = rnd() * 0.42;
    const center = { x, y: y - 0.05, z };
    const stem = new THREE.CylinderGeometry(0.014, 0.022, h, 4, 1);
    placeGeo(stem, x, y + h * 0.5, z, 0, 0, (rnd() - 0.5) * 0.3);
    flowers.push(bakeAttr(stem, c(0x58a85b), center, thresh));
    const petalCol = petalCols[Math.floor(rnd() * petalCols.length)]!;
    const rot = rnd() * 6.28;
    for (let q = 0; q < 4; q++) {
      const ang = rot + (q / 4) * Math.PI * 2;
      const petal = new THREE.OctahedronGeometry(0.08 * s, 0);
      placeGeo(petal, x + Math.cos(ang) * 0.075 * s, y + h, z + Math.sin(ang) * 0.075 * s, -0.3, -ang, 0, 1, 0.36, 1.4);
      flowers.push(bakeAttr(petal, petalCol, center, thresh));
    }
    const heart = new THREE.OctahedronGeometry(0.045 * s, 0);
    placeGeo(heart, x, y + h + 0.03, z);
    flowers.push(bakeAttr(heart, c(PALETTE.gold), center, thresh));
    placed++;
  }
  // extra climbing leaves near beds
  for (const bed of plan.beds) {
    const leaf = new THREE.IcosahedronGeometry(0.2, 0);
    placeGeo(
      leaf,
      bed.x + 0.5,
      heightAtIslet(def.index, bed.x + 0.5, bed.z + 0.2) + 0.08,
      bed.z + 0.2,
      0,
      1,
      0,
      1.2,
      0.5,
      1
    );
    foliage.push(bake(leaf, c(0x5fae5a)));
  }
}

function buildAncientTree(
  p: Placement,
  y: number,
  occluders: THREE.BufferGeometry[],
  foliage: THREE.BufferGeometry[],
  flowers: THREE.BufferGeometry[],
  bucket: LeafBucket
): void {
  const rnd = mulberry32(p.seed);
  const s = p.s;
  const barkA = c(0x44345e);
  const barkB = c(0x745587);
  const barkC = c(0x9a80b4);
  const teal = c(0x3ad9c6);
  const leanX = 0.35 * s;
  const leanZ = -0.18 * s;
  const spine: THREE.Vector3[] = [];
  const trunkSteps = 6;
  for (let k = 0; k <= trunkSteps; k++) {
    const t = k / trunkSteps;
    spine.push(new THREE.Vector3(p.x + leanX * t * t, y - 0.25 + t * 2.35 * s, p.z + leanZ * t * t));
  }
  occluders.push(tubePart(spine, 1.35 * s, 0.55 * s, 10, barkA, barkB));
  for (let k = 0; k < 7; k++) {
    const a = p.rot + k * ((Math.PI * 2) / 7) + rnd() * 0.25;
    const rp: THREE.Vector3[] = [
      new THREE.Vector3(p.x + Math.cos(a) * 0.7 * s, y + 0.35 * s, p.z + Math.sin(a) * 0.7 * s),
      new THREE.Vector3(p.x + Math.cos(a) * 1.9 * s, y + 0.18 * s, p.z + Math.sin(a) * 1.9 * s),
      new THREE.Vector3(p.x + Math.cos(a) * 3.0 * s, y - 0.05, p.z + Math.sin(a) * 3.0 * s),
    ];
    occluders.push(tubePart(rp, 0.55 * s, 0.14 * s, 6, barkA, barkA));
  }
  // a few curved boughs reaching toward the puffs
  for (let k = 0; k < 4; k++) {
    const a = p.rot + k * 1.57 + 0.4;
    const bp: THREE.Vector3[] = [
      new THREE.Vector3(p.x + leanX + Math.cos(a) * 0.35 * s, y + 2.1 * s, p.z + leanZ + Math.sin(a) * 0.35 * s),
      new THREE.Vector3(p.x + leanX + Math.cos(a) * 1.4 * s, y + 2.7 * s, p.z + leanZ + Math.sin(a) * 1.4 * s),
      new THREE.Vector3(p.x + leanX + Math.cos(a) * 2.3 * s, y + 3.0 * s, p.z + leanZ + Math.sin(a) * 2.3 * s),
    ];
    occluders.push(tubePart(bp, 0.34 * s, 0.14 * s, 6, barkB, barkC));
  }
  // wide crown of leaf-card puffs; total height stays <= 4.5 m
  const puffDefs: [number, number, number, number, number, number, number][] = [
    [0, 2.84, 0, 1.98, 0.98, 1.88, 110],
    [-1.9, 2.54, 0.35, 1.46, 0.88, 1.32, 96],
    [1.84, 2.58, -0.32, 1.46, 0.88, 1.34, 96],
    [0.15, 2.62, -1.72, 1.4, 0.84, 1.26, 92],
    [0.1, 2.58, 1.64, 1.36, 0.82, 1.24, 90],
  ];
  const puffSurfaces: [number, number, number, number][] = [];
  for (const [dx, dy, dz, rx, ry, rz, baseCount] of puffDefs) {
    const px = p.x + dx * s + leanX * 1.2;
    const py = y + dy * s;
    const pz = p.z + dz * s + leanZ * 1.2;
    const Rx = rx * s;
    const Ry = ry * s;
    const Rz = rz * s;
    puffSurfaces.push([px, py, pz, Math.max(Rx, Ry, Rz)]);
    const count = baseCount + Math.floor(rnd() * 10);
    const avgR = (Rx + Ry + Rz) / 3;
    for (let k = 0; k < count; k++) {
      const yy = 1 - (2 * (k + 0.5)) / count;
      const rad = Math.sqrt(Math.max(0, 1 - yy * yy));
      const theta = 2.39996323 * k + rnd() * 0.3;
      const dxn = Math.cos(theta) * rad;
      const dy = yy;
      const dzn = Math.sin(theta) * rad;
      const shell = 0.84 + rnd() * 0.26;
      const cardSize = Math.max(0.62, avgR * (0.58 + rnd() * 0.3)) * s;
      bucket.centers.push(px + dxn * Rx * shell, py + dy * Ry * shell, pz + dzn * Rz * shell);
      bucket.puffs.push(px, py, pz);
      bucket.sizes.push(cardSize, cardSize * (0.85 + rnd() * 0.2));
      bucket.rots.push(rnd() * Math.PI * 2);
      bucket.seeds.push(rnd());
      bucket.tints.push(0);
    }
    const proxy = new THREE.IcosahedronGeometry(1, 1);
    placeGeo(proxy, px, py, pz, 0, 0, 0, Rx * 0.84, Ry * 0.84, Rz * 0.84);
    bucket.shadowParts.push(proxy);
  }
  // glowing blossoms around the crown and root flare
  const petalCols = [c(0xfff3e4), c(0xffc9e8), c(0x9ff3ea), c(PALETTE.gold)];
  for (let k = 0; k < 34; k++) {
    const pf = puffSurfaces[Math.floor(rnd() * puffSurfaces.length)]!;
    const a = rnd() * Math.PI * 2;
    const el = (rnd() - 0.25) * 2.4;
    const bx = pf[0] + Math.cos(a) * Math.cos(el) * pf[3] * 1.02;
    const by = pf[1] + Math.sin(el) * pf[3] * 0.72;
    const bz = pf[2] + Math.sin(a) * Math.cos(el) * pf[3] * 1.02;
    const center = { x: bx, y: by, z: bz };
    const thresh = rnd() * 0.3;
    const petalCol = petalCols[Math.floor(rnd() * petalCols.length)]!;
    for (let q = 0; q < 4; q++) {
      const ang = (q / 4) * Math.PI * 2;
      const petal = new THREE.OctahedronGeometry(0.19, 0);
      placeGeo(petal, bx + Math.cos(ang) * 0.15, by, bz + Math.sin(ang) * 0.15, -0.4, -ang, 0, 1, 0.36, 1.5);
      flowers.push(bakeAttr(petal, petalCol, center, thresh));
    }
  }
  for (let k = 0; k < 10; k++) {
    const a = rnd() * Math.PI * 2;
    const rr = (2.8 + rnd() * 1.3) * s;
    const fx = p.x + Math.cos(a) * rr;
    const fz = p.z + Math.sin(a) * rr;
    const fy = heightAtIslet(4, fx, fz);
    const center = { x: fx, y: fy - 0.05, z: fz };
    const thresh = rnd() * 0.3;
    const petalCol = petalCols[Math.floor(rnd() * petalCols.length)]!;
    for (let q = 0; q < 4; q++) {
      const ang = (q / 4) * Math.PI * 2;
      const petal = new THREE.OctahedronGeometry(0.09, 0);
      placeGeo(petal, fx + Math.cos(ang) * 0.08, fy + 0.16, fz + Math.sin(ang) * 0.08, -0.3, -ang, 0, 1, 0.4, 1.4);
      flowers.push(bakeAttr(petal, petalCol, center, thresh));
    }
  }
  void foliage;
  void teal;
}

function addTubeGeometry(
  verts: number[],
  cols: number[],
  indices: number[],
  pts: THREE.Vector3[],
  r0: number,
  r1: number,
  sides: number,
  colorA: Color,
  colorB: Color
): void {
  const base = verts.length / 3;
  for (let k = 0; k < pts.length; k++) {
    const p = pts[k]!;
    const t = k / (pts.length - 1);
    const rad = r0 + (r1 - r0) * t;
    const next = pts[Math.min(pts.length - 1, k + 1)]!;
    const prev = pts[Math.max(0, k - 1)]!;
    const tangent = next.clone().sub(prev).normalize();
    const sideA = new THREE.Vector3(0, 0, 1).cross(tangent);
    if (sideA.lengthSq() < 0.01) sideA.set(1, 0, 0).cross(tangent);
    sideA.normalize();
    const sideB = tangent.clone().cross(sideA).normalize();
    _color.copy(colorA).lerp(colorB, t);
    for (let s = 0; s < sides; s++) {
      const a = (s / sides) * Math.PI * 2;
      const ox = sideA.x * Math.cos(a) * rad + sideB.x * Math.sin(a) * rad;
      const oy = sideA.y * Math.cos(a) * rad + sideB.y * Math.sin(a) * rad;
      const oz = sideA.z * Math.cos(a) * rad + sideB.z * Math.sin(a) * rad;
      verts.push(p.x + ox, p.y + oy, p.z + oz);
      cols.push(_color.r, _color.g, _color.b);
    }
  }
  for (let k = 0; k < pts.length - 1; k++) {
    for (let s = 0; s < sides; s++) {
      const s1 = (s + 1) % sides;
      const a = base + k * sides + s;
      const b = base + k * sides + s1;
      const c = base + (k + 1) * sides + s;
      const d = base + (k + 1) * sides + s1;
      indices.push(a, b, c, b, d, c);
    }
  }
}

function buildBrambles(def: IsletDef, plan: IsletPlan): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const vA = c(0x150f28);
  const vB = c(0x46297a);
  const rnd = mulberry32(5150 + def.index * 53);
  for (const p of plan.brambles) {
    const y = heightAtIslet(def.index, p.x, p.z);
    const thresh = rnd() * 0.28;
    const center = { x: p.x, y: y - 0.02, z: p.z };
    for (let k = 0; k < 4; k++) {
      const a = rnd() * Math.PI * 2;
      const pts: THREE.Vector3[] = [];
      const len = (0.95 + rnd() * 0.85) * p.s;
      const curl = (rnd() - 0.5) * 1.7;
      const hMax = 0.32 + rnd() * 0.48;
      for (let q = 0; q <= 4; q++) {
        const t = q / 4;
        const ang = a + curl * t * t;
        const rr = len * t;
        pts.push(
          new THREE.Vector3(
            p.x + Math.cos(ang) * rr,
            y + 0.04 + Math.sin(t * Math.PI) * hMax + t * 0.15,
            p.z + Math.sin(ang) * rr
          )
        );
      }
      const verts: number[] = [];
      const cols: number[] = [];
      const idx: number[] = [];
      addTubeGeometry(verts, cols, idx, pts, 0.055 * p.s, 0.014, 4, vA, vB);
      // thorns
      for (let q = 1; q < 4; q++) {
        const pt = pts[q]!;
        const th = new THREE.ConeGeometry(0.04, 0.22, 4);
        const ta = rnd() * Math.PI * 2;
        placeGeo(
          th,
          pt.x + Math.cos(ta) * 0.05,
          pt.y + 0.08,
          pt.z + Math.sin(ta) * 0.05,
          Math.cos(ta) * 0.9,
          rnd() * 6,
          Math.sin(ta) * 0.9
        );
        const baked = bake(th, vB);
        const tp = baked.attributes.position;
        const tc = baked.attributes.color;
        const baseVert = verts.length / 3;
        for (let v = 0; v < tp.count; v++) {
          verts.push(tp.getX(v), tp.getY(v), tp.getZ(v));
          cols.push(tc.getX(v), tc.getY(v), tc.getZ(v));
        }
        for (let v = 0; v + 2 < tp.count; v += 3) {
          idx.push(baseVert + v, baseVert + v + 1, baseVert + v + 2);
        }
        baked.dispose();
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
      g.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
      g.setIndex(idx);
      const non = g.toNonIndexed();
      g.dispose();
      non.computeVertexNormals();
      for (const key of Object.keys(non.attributes)) {
        if (key !== 'position' && key !== 'normal' && key !== 'color') non.deleteAttribute(key);
      }
      const count = non.attributes.position.count;
      const centers = new Float32Array(count * 3);
      const ths = new Float32Array(count);
      for (let v = 0; v < count; v++) {
        centers[v * 3] = center.x;
        centers[v * 3 + 1] = center.y;
        centers[v * 3 + 2] = center.z;
        ths[v] = thresh;
      }
      non.setAttribute('aCenter', new THREE.BufferAttribute(centers, 3));
      non.setAttribute('aThresh', new THREE.BufferAttribute(ths, 1));
      parts.push(non);
    }
  }
  return mergeOrThrow(parts, `brambles_${def.index}`);
}

interface Floater {
  bx: number;
  by: number;
  bz: number;
  s: number;
  phase: number;
  speed: number;
  rotSpeed: number;
}

function createFloaters(
  defs: readonly IsletDef[],
  quality: 'high' | 'low'
): { mesh: THREE.InstancedMesh; update(time: number): void } {
  const rnd = mulberry32(2025);
  const geo = new THREE.IcosahedronGeometry(1, 0);
  const pos = geo.attributes.position;
  for (let k = 0; k < pos.count; k++) {
    const x = pos.getX(k);
    const yy = pos.getY(k);
    const z = pos.getZ(k);
    const j = Math.sin(Math.round(x * 43.1) * 1.7 + Math.round(yy * 37.3) * 2.1 + Math.round(z * 31.9) * 0.9) * 0.22;
    pos.setXYZ(k, x * (1 + j), yy * (0.9 + j * 0.7), z * (1 - j * 0.5));
  }
  const rockTop = c(PALETTE.rockTop);
  const rockUnder = c(PALETTE.rockUnder);
  const moss = c(0x6fae5e);
  const baked = bake(geo, rockTop, {
    flat: true,
    colorFn: (x, yy, z, nx, ny, nz, out) => {
      out.copy(rockUnder).lerp(rockTop, clamp(ny * 0.6 + 0.45, 0, 1));
      if (ny > 0.4) out.lerp(moss, 0.5);
    },
  });
  const mat = createToonMaterial({ vertexColors: true, flatShading: true, islet: -10, bloomAffect: false, rim: 0.12 });
  const perIslet = quality === 'high' ? 10 : 5;
  const total = defs.length * perIslet;
  const mesh = new THREE.InstancedMesh(baked, mat, total);
  mesh.frustumCulled = false;
  const floaters: Floater[] = [];
  for (let i = 0; i < defs.length; i++) {
    const d = defs[i]!;
    for (let k = 0; k < perIslet; k++) {
      const a = rnd() * Math.PI * 2;
      const R = boundaryRadius(i, a);
      const dist = R + 2.2 + rnd() * 7.5;
      floaters.push({
        bx: d.x + Math.cos(a) * dist,
        by: -3.2 + rnd() * 7.0,
        bz: d.z + Math.sin(a) * dist,
        s: 0.28 + rnd() * 0.85,
        phase: rnd() * 6.28,
        speed: 0.4 + rnd() * 0.5,
        rotSpeed: (rnd() - 0.5) * 0.5,
      });
    }
  }
  const update = (time: number): void => {
    for (let i = 0; i < floaters.length; i++) {
      const f = floaters[i]!;
      const bob = Math.sin(time * f.speed + f.phase) * 0.55;
      _e.set(
        time * f.rotSpeed * 0.6 + f.phase,
        time * f.rotSpeed + f.phase,
        0.2 * Math.sin(time * 0.4 + f.phase),
        'YXZ'
      );
      _q.setFromEuler(_e);
      _m4.compose(_v.set(f.bx, f.by + bob, f.bz), _q, _s.set(f.s, f.s * 0.85, f.s));
      mesh.setMatrixAt(i, _m4);
    }
    mesh.instanceMatrix.needsUpdate = true;
  };
  update(0);
  return { mesh, update };
}

function addSteppingStones(def: IsletDef, solid: THREE.BufferGeometry[]): void {
  const rnd = mulberry32(3301 + def.index * 41);
  const segs = ISLET_PATHS[def.index]!;
  const stoneA = c(0xa79dc0);
  const stoneB = c(0x7f759f);
  const stoneTop = c(0xc9c0e0);
  for (const s of segs) {
    const dx = s.bx - s.ax;
    const dz = s.bz - s.az;
    const len = Math.hypot(dx, dz);
    if (len < 1.6) continue;
    const ux = dx / len;
    const uz = dz / len;
    const nx = -uz;
    const nz = ux;
    const step = 1.55;
    for (let t = 1.0; t < len - 0.6; t += step) {
      if (rnd() < 0.22) continue;
      const tt = t + (rnd() - 0.5) * 0.35;
      const off = (rnd() - 0.5) * 0.55;
      const x = s.ax + ux * tt + nx * off;
      const z = s.az + uz * tt + nz * off;
      if (!insideIslet(def.index, x, z, 1.4)) continue;
      const y = heightAtIslet(def.index, x, z);
      const geo = new THREE.CylinderGeometry(1, 1.07, 0.085, 9, 1);
      placeGeo(geo, x, y + 0.02, z, 0, rnd() * Math.PI, 0, 0.36 + rnd() * 0.12, 1, 0.27 + rnd() * 0.09);
      solid.push(
        bake(geo, stoneA, {
          colorFn: (px, py, pz, nxx, ny, nz2, out) => {
            out.copy(stoneB).lerp(stoneA, 0.45 + 0.3 * Math.sin(px * 2.1 + pz * 1.7));
            if (ny > 0.5) out.lerp(stoneTop, 0.55);
          },
        })
      );
    }
  }
}

export function createProps(defs: readonly IsletDef[], quality: 'high' | 'low'): PropsView {
  const root = new THREE.Group();
  root.name = 'props';
  const allColliders: PropCollider[] = [];
  const collidersByIslet: PropCollider[][] = [];
  let crystalGroup: THREE.Group | null = null;
  let crystalBaseY = 0;
  const crystalShards: THREE.Mesh[] = [];
  let leafTexture: THREE.Texture | null = null;

  for (const def of defs) {
    const plan = makePlan(def);
    const solidParts: THREE.BufferGeometry[] = [];
    const occluderParts: THREE.BufferGeometry[] = [];
    const foliageParts: THREE.BufferGeometry[] = [];
    const flowerParts: THREE.BufferGeometry[] = [];
    const bucket = createLeafBucket();

    for (const arch of plan.arches) buildArch(arch, occluderParts);
    if (plan.shrine) {
      crystalGroup = buildShrine(def, plan.shrine.x, plan.shrine.z, solidParts, foliageParts);
      crystalBaseY = crystalGroup.position.y;
      crystalGroup.traverse((o) => {
        if ((o as THREE.Mesh).isMesh && o !== crystalGroup) crystalShards.push(o as THREE.Mesh);
      });
      root.add(crystalGroup);
    }
    for (const p of plan.trees) buildTree(p, heightAtIslet(def.index, p.x, p.z), occluderParts, bucket);
    for (const p of plan.mushrooms) buildMushroom(p, heightAtIslet(def.index, p.x, p.z), occluderParts);
    for (const p of plan.rocks) buildRock(p, heightAtIslet(def.index, p.x, p.z), solidParts);
    for (const p of plan.reeds) buildReeds(p, heightAtIslet(def.index, p.x, p.z), foliageParts);
    for (const p of plan.beds) buildFlowerBed(p, heightAtIslet(def.index, p.x, p.z), foliageParts, flowerParts);
    for (const p of plan.ruins) buildRuin(p, heightAtIslet(def.index, p.x, p.z), solidParts);
    if (plan.ancientTree) {
      const at = plan.ancientTree;
      buildAncientTree(at, heightAtIslet(def.index, at.x, at.z), occluderParts, foliageParts, flowerParts, bucket);
    }
    addSteppingStones(def, solidParts);
    buildScatteredFlowers(def, plan, foliageParts, flowerParts);

    const solidGeo = mergeOrThrow(solidParts, `solid_${def.index}`);
    const solidMat = createToonMaterial({ vertexColors: true, islet: def.index, rim: 0.14 });
    const solidMesh = new THREE.Mesh(solidGeo, solidMat);
    solidMesh.castShadow = true;
    solidMesh.receiveShadow = true;
    solidMesh.name = `props_solid_${def.index}`;
    root.add(solidMesh);

    for (const part of occluderParts) if (!part.attributes.aWhole) setWhole(part, 0, 0, 0, 0);
    const occGeo = mergeOrThrow(occluderParts, `occluders_${def.index}`);
    const occMat = createToonMaterial({ vertexColors: true, islet: def.index, rim: 0.14, fadeNearFocus: true });
    const occMesh = new THREE.Mesh(occGeo, occMat);
    occMesh.castShadow = true;
    occMesh.receiveShadow = true;
    occMesh.name = `props_occluders_${def.index}`;
    root.add(occMesh);

    if (bucket.centers.length > 0) {
      if (!leafTexture) leafTexture = createLeafTexture();
      const leafMesh = createLeafMesh(bucket, def.index, leafTexture);
      if (leafMesh) root.add(leafMesh);
    }

    if (bucket.shadowParts.length > 0) {
      const shadowGeo = mergeOrThrow(bucket.shadowParts, `leafshadow_${def.index}`);
      const shadowMat = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });
      const shadowMesh = new THREE.Mesh(shadowGeo, shadowMat);
      shadowMesh.castShadow = true;
      shadowMesh.receiveShadow = false;
      shadowMesh.name = `leafshadow_${def.index}`;
      const shadowCount = shadowGeo.index ? shadowGeo.index.count : shadowGeo.attributes.position.count;
      shadowGeo.setDrawRange(0, 0);
      shadowMesh.onBeforeShadow = () => shadowGeo.setDrawRange(0, shadowCount);
      shadowMesh.onAfterShadow = () => shadowGeo.setDrawRange(0, 0);
      root.add(shadowMesh);
    }

    const foliageGeo = mergeOrThrow(foliageParts, `foliage_${def.index}`);
    const foliageMat = createToonMaterial({ vertexColors: true, islet: def.index, windAmp: 0.03, rim: 0.18 });
    const foliageMesh = new THREE.Mesh(foliageGeo, foliageMat);
    foliageMesh.castShadow = true;
    foliageMesh.receiveShadow = true;
    foliageMesh.name = `props_foliage_${def.index}`;
    root.add(foliageMesh);

    const flowerGeo = mergeOrThrow(flowerParts, `flowers_${def.index}`);
    const flowerMat = createRevealMaterial(def.index, 'bloom');
    const flowerMesh = new THREE.Mesh(flowerGeo, flowerMat);
    flowerMesh.castShadow = false;
    flowerMesh.receiveShadow = false;
    flowerMesh.name = `props_flowers_${def.index}`;
    root.add(flowerMesh);

    const brambleGeo = buildBrambles(def, plan);
    const brambleMat = createRevealMaterial(def.index, 'blight');
    const brambleMesh = new THREE.Mesh(brambleGeo, brambleMat);
    brambleMesh.castShadow = true;
    brambleMesh.name = `props_brambles_${def.index}`;
    root.add(brambleMesh);

    for (const col of plan.colliders) allColliders.push(col);
    collidersByIslet.push(plan.colliders);
  }

  const floaters = createFloaters(defs, quality);
  root.add(floaters.mesh);

  return {
    root,
    colliders: allColliders,
    collidersByIslet,
    update(time: number): void {
      floaters.update(time);
      if (crystalGroup) {
        crystalGroup.position.y = crystalBaseY + Math.sin(time * 1.3) * 0.16;
        crystalGroup.rotation.y = time * 0.6;
        for (let k = 0; k < crystalShards.length; k++) {
          const sh = crystalShards[k]!;
          if (sh === crystalGroup.children[0]) continue;
          sh.position.y = Math.sin(time * 1.8 + k * 2.0) * 0.28;
        }
      }
    },
  };
}
