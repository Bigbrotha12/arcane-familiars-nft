import * as THREE from 'three';
import { GROUND_ORDER } from '../drawOrder.ts';
import { NOISE_TEXTURE_UNIFORM } from '../noiseTexture.ts';
import type { CaveIsletDef } from './layout.ts';
import { PATH_WIDTH, boundaryRadius, heightAtIslet, isMossAt, pathSegmentsFor } from './layout.ts';
import type { SurfaceField } from '../surfaces.ts';
import {
  CAVES_UNIFORMS,
  CAVE_ACCENTS,
  caveBloomUniformDecl,
  caveFunctions,
  caveLightUniformDecl,
  cavesNoiseGLSL,
} from './uniforms.ts';
import { createCaveToonMaterial } from './toon.ts';
import { mulberry32 } from '../noise.ts';
import { getGradientMap } from '../toon.ts';
import type { GroundGlowSpot } from './props.ts';

export interface CaveTerrainView {
  ground: THREE.Mesh;
  lip: THREE.Mesh;
  rock: THREE.Mesh;
  vines: THREE.Mesh;
  waterfall: THREE.Mesh | null;
  surfaceTexture: THREE.DataTexture;
  surfaceData: Uint8Array;
  /** 1 while anything on the islet burns, is burnt or is wet; the shader skips all of it at 0. */
  surfaceLive: THREE.IUniform<number>;
  mossTexture: THREE.DataTexture;
  groundMaterial: THREE.MeshToonMaterial;
}

function glslHex(hex: number): string {
  const c = new THREE.Color(hex);
  return `vec3(${c.r.toFixed(4)}, ${c.g.toFixed(4)}, ${c.b.toFixed(4)})`;
}

function buildGroundGeometry(def: CaveIsletDef, quality: 'high' | 'low'): THREE.BufferGeometry {
  const segs = quality === 'high' ? 96 : 64;
  const rings = quality === 'high' ? 14 : 9;
  const verts: number[] = [];
  const indices: number[] = [];
  verts.push(0, heightAtIslet(def.index, def.x, def.z), 0);
  for (let r = 1; r <= rings; r++) {
    const rf = r / rings;
    for (let s = 0; s < segs; s++) {
      const ang = (s / segs) * Math.PI * 2;
      const R = boundaryRadius(def.index, ang);
      const rr = rf === 1 ? R : R * Math.pow(rf, 0.94);
      const lx = Math.cos(ang) * rr;
      const lz = Math.sin(ang) * rr;
      const y = rf === 1 ? 0 : heightAtIslet(def.index, def.x + lx, def.z + lz);
      verts.push(lx, y, lz);
    }
  }
  for (let s = 0; s < segs; s++) {
    const a = 1 + s;
    const b = 1 + ((s + 1) % segs);
    indices.push(0, b, a);
  }
  for (let r = 1; r < rings; r++) {
    const base0 = 1 + (r - 1) * segs;
    const base1 = 1 + r * segs;
    for (let s = 0; s < segs; s++) {
      const s1 = (s + 1) % segs;
      const a = base0 + s;
      const b = base0 + s1;
      const c = base1 + s;
      const d = base1 + s1;
      indices.push(a, b, c, b, d, c);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

interface LipRow {
  rMul: number;
  y: number;
  kind: 'inner' | 'top' | 'lip' | 'under' | 'rock' | 'deep';
  bulge: number;
}

function buildLipGeometry(def: CaveIsletDef, quality: 'high' | 'low'): THREE.BufferGeometry {
  const segs = quality === 'high' ? 128 : 84;
  const rows: LipRow[] = [
    { rMul: 0.92, y: 0.01, kind: 'inner', bulge: 0.0 },
    { rMul: 0.952, y: 0.06, kind: 'top', bulge: 0.7 },
    { rMul: 0.992, y: 0.11, kind: 'top', bulge: 1.15 },
    { rMul: 1.04, y: 0.07, kind: 'top', bulge: 1.0 },
    { rMul: 1.08, y: -0.05, kind: 'lip', bulge: 0.65 },
    { rMul: 1.1, y: -0.2, kind: 'under', bulge: 0.45 },
    { rMul: 1.07, y: -0.36, kind: 'under', bulge: 0.3 },
    { rMul: 1.045, y: -0.48, kind: 'rock', bulge: 0.14 },
    { rMul: 1.022, y: -0.7, kind: 'rock', bulge: 0.08 },
    { rMul: 0.965, y: -0.9, kind: 'rock', bulge: 0.04 },
    { rMul: 0.9, y: -1.05, kind: 'deep', bulge: 0.0 },
  ];
  const verts: number[] = [];
  const cols: number[] = [];
  const glows: number[] = [];
  const indices: number[] = [];
  const p = def.phase;
  const cInner = new THREE.Color(0x17586b);
  const cTopDeep = new THREE.Color(0x1b7d77);
  const cTopLight = new THREE.Color(0x49c1a0);
  const cLip = new THREE.Color(0x249888);
  const cLipLight = new THREE.Color(0x5cd0ae);
  const cUnderA = new THREE.Color(0x1e6079);
  const cUnderB = new THREE.Color(0x1b3d64);
  const cRockA = new THREE.Color(0x5456a4);
  const cRockB = new THREE.Color(0x726fc4);
  const cRockDark = new THREE.Color(0x3f3d86);
  const cDeep = new THREE.Color(0x28225f);
  const tmp = new THREE.Color();
  for (let r = 0; r < rows.length; r++) {
    const row = rows[r]!;
    for (let s = 0; s < segs; s++) {
      const ang = (s / segs) * Math.PI * 2;
      const R = boundaryRadius(def.index, ang);
      const lobeA = 0.5 + 0.5 * Math.sin(ang * 6 + p * 2.1);
      const lobeB = 0.5 + 0.5 * Math.sin(ang * 11 - p * 1.3 + 1.0);
      const lobeC = 0.5 + 0.5 * Math.sin(ang * 17 + p * 3.1 + 0.4);
      const fine = 0.5 + 0.5 * Math.sin(ang * 29 - p * 2.3);
      const cushion = 0.5 * lobeA + 0.32 * lobeB + 0.18 * lobeC;
      const patch = 0.5 + 0.5 * Math.sin(ang * 23 + p * 5.1);
      const patch2 = 0.5 + 0.5 * Math.sin(ang * 37 - p * 2.7 + 1.4);
      const rockBreak = Math.max(smoothstep(0.8, 0.94, patch) * 0.6, smoothstep(0.88, 0.97, patch2) * 0.45);
      const crease = smoothstep(0.18, 0.62, cushion);
      const rWobble = (cushion - 0.5) * 0.062 + (fine - 0.5) * 0.012;
      const rr = R * (row.rMul + row.bulge * rWobble);
      let yy = row.y;
      if (row.kind === 'top') yy += (cushion - 0.42) * 0.1 + (lobeC - 0.5) * 0.03;
      else if (row.kind === 'lip') yy += (cushion - 0.45) * 0.08 + (fine - 0.5) * 0.02;
      else if (row.kind === 'inner') yy += (cushion - 0.5) * 0.02;
      verts.push(Math.cos(ang) * rr, yy, Math.sin(ang) * rr);
      const shade = 0.88 + 0.16 * lobeA + 0.08 * fine;
      if (row.kind === 'inner') {
        tmp.copy(cInner).multiplyScalar(0.82 + 0.18 * shade);
      } else if (row.kind === 'top') {
        tmp.copy(cTopDeep).lerp(cTopLight, 0.12 + 0.78 * crease * (0.65 + 0.35 * fine));
        tmp.multiplyScalar(shade);
        if (rockBreak > 0) tmp.lerp(cRockB, rockBreak * 0.72);
      } else if (row.kind === 'lip') {
        tmp.copy(cLip).lerp(cLipLight, 0.18 + 0.62 * crease + 0.2 * fine);
        tmp.multiplyScalar(shade);
        if (rockBreak > 0) tmp.lerp(cRockA, rockBreak * 0.86);
      } else if (row.kind === 'under') {
        tmp
          .copy(cUnderA)
          .lerp(cUnderB, 0.3 + 0.5 * (1 - cushion))
          .multiplyScalar(0.8 + 0.15 * shade);
        if (patch > 0.86) tmp.lerp(cRockA, 0.45);
      } else if (row.kind === 'rock') {
        tmp.copy(cRockA).lerp(cRockB, 0.35 + 0.45 * fine);
        if (patch > 0.72) tmp.lerp(cUnderA, 0.5);
        tmp.multiplyScalar(0.78 + 0.22 * shade);
      } else {
        tmp
          .copy(cRockDark)
          .lerp(cDeep, 0.5)
          .multiplyScalar(0.85 + 0.15 * fine);
      }
      cols.push(tmp.r, tmp.g, tmp.b);
      glows.push(0);
    }
  }
  for (let r = 0; r < rows.length - 1; r++) {
    for (let s = 0; s < segs; s++) {
      const s1 = (s + 1) % segs;
      const a = r * segs + s;
      const b = r * segs + s1;
      const c = (r + 1) * segs + s;
      const d = (r + 1) * segs + s1;
      indices.push(a, b, c, b, d, c);
    }
  }
  // plump moss cushions sitting on the rim, uneven in width and height, with rock lumps
  const tdummy = mulberry32(330 + def.index * 47);
  const blobSpacing = quality === 'high' ? 0.78 : 1.12;
  const blobCount = Math.max(12, Math.round((Math.PI * 2 * def.radius) / blobSpacing));
  const cBlobBase = new THREE.Color(0x147482);
  const cBlobMid = new THREE.Color(0x42e3b5);
  const cBlobTop = new THREE.Color(0xdcffea);
  const cBlobSide = new THREE.Color(0x28a696);
  const cRockBlob = new THREE.Color(0x6662b2);
  const cRockBlob2 = new THREE.Color(0x8b87d4);
  for (let k = 0; k < blobCount; k++) {
    const ang = ((k + 0.55 * tdummy()) / blobCount) * Math.PI * 2;
    const R = boundaryRadius(def.index, ang);
    const pr = R * (0.985 + (tdummy() - 0.5) * 0.04);
    const bx = Math.cos(ang) * pr;
    const bz = Math.sin(ang) * pr;
    const width = 0.55 + tdummy() * 0.48;
    const depth = 0.42 + tdummy() * 0.34;
    const height = 0.2 + tdummy() * 0.3;
    const rot = (tdummy() - 0.5) * 0.5;
    const cr = Math.cos(ang + rot);
    const sr = Math.sin(ang + rot);
    const isRock = hashf2(def.index * 31 + k * 7, 13) < 0.075;
    const seed = def.index * 53 + k * 11 + 3;
    const segsB = 8;
    const ringsB = 3;
    const baseIdx = verts.length / 3;
    for (let l = 0; l <= ringsB; l++) {
      const th = (l / ringsB) * Math.PI * 0.5;
      const rr = Math.cos(th);
      const yy = Math.sin(th) * (height * 1.18) - 0.07;
      for (let s = 0; s < segsB; s++) {
        const a = (s / segsB) * Math.PI * 2 + seed * 0.3;
        const lump = 1 + 0.08 * Math.sin(a * 3 + seed) + 0.05 * Math.sin(a * 5 - seed * 0.7);
        const lx = Math.cos(a) * width * rr * lump;
        const lz = Math.sin(a) * depth * rr * lump;
        verts.push(bx + cr * lz - sr * lx, yy, bz + sr * lz + cr * lx);
        const upness = 0.5 + 0.5 * Math.sin(th);
        if (isRock) {
          tmp.copy(cRockBlob).lerp(cRockBlob2, 0.3 + 0.4 * upness + 0.25 * hashf2(seed, s));
          if (upness > 0.78 && hashf2(seed + 5, s) > 0.45) tmp.lerp(cTopDeep, 0.65);
          tmp.multiplyScalar(0.78 + 0.28 * upness);
        } else {
          tmp.copy(cBlobBase).lerp(cBlobMid, smoothstep(0.12, 0.6, upness));
          tmp.lerp(cBlobTop, smoothstep(0.55, 0.95, upness) * (0.55 + 0.35 * hashf2(seed, s)));
          if (upness < 0.45) tmp.lerp(cBlobSide, 0.4 * (1 - upness));
          tmp.multiplyScalar(0.9 + 0.16 * Math.sin(a * 2.0 + seed));
        }
        cols.push(tmp.r, tmp.g, tmp.b);
        glows.push(0);
      }
    }
    for (let l = 0; l < ringsB; l++) {
      for (let s = 0; s < segsB; s++) {
        const s1 = (s + 1) % segsB;
        const a = baseIdx + l * segsB + s;
        const b = baseIdx + l * segsB + s1;
        const c = baseIdx + (l + 1) * segsB + s;
        const d = baseIdx + (l + 1) * segsB + s1;
        indices.push(a, c, b, b, c, d);
      }
    }
  }
  // short tufts spilling over the moss cushions
  const tuftCount = quality === 'high' ? 96 : 52;
  const cTuftA = new THREE.Color(0x2aa892);
  const cTuftB = new THREE.Color(0x86f0ba);
  const cTuftTip = new THREE.Color(0xd0ffe2);
  for (let k = 0; k < tuftCount; k++) {
    const ang = ((k + tdummy() * 0.8) / tuftCount) * Math.PI * 2;
    const R = boundaryRadius(def.index, ang) * (0.985 + tdummy() * 0.075);
    const bx = Math.cos(ang) * R;
    const bz = Math.sin(ang) * R;
    const by = 0.22 + tdummy() * 0.2;
    const outX = Math.cos(ang);
    const outZ = Math.sin(ang);
    const tanX = -outZ;
    const tanZ = outX;
    const len = 0.16 + tdummy() * 0.22;
    const width = 0.045 + tdummy() * 0.035;
    const blades = 2 + Math.floor(tdummy() * 2);
    for (let b = 0; b < blades; b++) {
      const spread = (b - (blades - 1) * 0.5) * 0.06;
      const ox = bx + outX * (tdummy() * 0.06) + tanX * spread;
      const oz = bz + outZ * (tdummy() * 0.06) + tanZ * spread;
      const oy = by + tdummy() * 0.04;
      const droop = len * (0.8 + tdummy() * 0.45);
      const outward = 0.05 + tdummy() * 0.12;
      const base = verts.length / 3;
      const pts: [number, number, number][] = [
        [ox - tanX * width, oy, oz - tanZ * width],
        [ox + tanX * width, oy, oz + tanZ * width],
        [
          ox + outX * outward * 0.55 - tanX * width * 0.7,
          oy + droop * 0.6,
          oz + outZ * outward * 0.55 - tanZ * width * 0.7,
        ],
        [
          ox + outX * outward * 0.55 + tanX * width * 0.7,
          oy + droop * 0.6,
          oz + outZ * outward * 0.55 + tanZ * width * 0.7,
        ],
        [ox + outX * outward * 1.15, oy + droop * 0.28, oz + outZ * outward * 1.15],
      ];
      for (let q = 0; q < pts.length; q++) {
        const pt = pts[q]!;
        verts.push(pt[0], pt[1], pt[2]);
        if (q < 2) tmp.copy(cTuftA).multiplyScalar(0.86);
        else if (q < 4) tmp.copy(cTuftB);
        else tmp.copy(cTuftTip);
        cols.push(tmp.r, tmp.g, tmp.b);
        glows.push(q === 4 ? 0.24 : 0.06);
      }
      indices.push(base, base + 1, base + 2, base + 1, base + 3, base + 2, base + 2, base + 3, base + 4);
    }
  }
  // tiny glowing dots nested in the moss cushions
  const dotCount = quality === 'high' ? 78 : 40;
  const accent = CAVE_ACCENTS[def.index]!;
  const cDot = new THREE.Color(accent.rimDot);
  const cDot2 = new THREE.Color(0xe0fff6);
  for (let k = 0; k < dotCount; k++) {
    const ang = tdummy() * Math.PI * 2;
    const R = boundaryRadius(def.index, ang) * (0.955 + tdummy() * 0.1);
    const cx = Math.cos(ang) * R;
    const cz = Math.sin(ang) * R;
    const cy = 0.24 + tdummy() * 0.22;
    const rr = 0.04 + tdummy() * 0.038;
    tmp.copy(k % 3 === 0 ? cDot2 : cDot);
    const base = verts.length / 3;
    verts.push(cx, cy + rr, cz, cx, cy - rr, cz, cx + rr, cy, cz, cx, cy, cz + rr, cx - rr, cy, cz, cx, cy, cz - rr);
    for (let q = 0; q < 6; q++) {
      cols.push(tmp.r, tmp.g, tmp.b);
      glows.push(1.9);
    }
    const ring = [2, 3, 4, 5];
    for (let q = 0; q < 4; q++) {
      const a = base + ring[q]!;
      const b = base + ring[(q + 1) % 4]!;
      indices.push(base, a, b, base + 1, b, a);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
  geo.setAttribute('aGlow', new THREE.Float32BufferAttribute(glows, 1));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function smoothstep(e0: number, e1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

function hashf2(a: number, b: number): number {
  let h = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function pushHangingSpike(
  verts: number[],
  cols: number[],
  indices: number[],
  cx: number,
  cz: number,
  yTop: number,
  topR: number,
  length: number,
  tipX: number,
  tipZ: number,
  topColor: THREE.Color,
  deepColor: THREE.Color,
  sides: number
): void {
  const base = verts.length / 3;
  const rings = 3;
  for (let k = 0; k < rings; k++) {
    const t = k / rings;
    const r = topR * Math.pow(1 - t, 0.72) * (1 + 0.16 * Math.sin(k * 2.3 + cx));
    const y = yTop - length * t;
    for (let s = 0; s < sides; s++) {
      const a = (s / sides) * Math.PI * 2;
      const lump = 1 + 0.12 * Math.sin(a * 2 + k * 1.7 + cx);
      verts.push(cx + Math.cos(a) * r * lump, y, cz + Math.sin(a) * r * lump);
      const c = topColor.clone().lerp(deepColor, Math.min(1, t * 1.2));
      c.multiplyScalar(0.86 + 0.16 * Math.sin(a * 3 + k));
      cols.push(c.r, c.g, c.b);
    }
  }
  const tip = verts.length / 3;
  verts.push(tipX, yTop - length * 1.08, tipZ);
  cols.push(deepColor.r, deepColor.g, deepColor.b);
  for (let k = 0; k < rings - 1; k++) {
    for (let s = 0; s < sides; s++) {
      const s1 = (s + 1) % sides;
      const a = base + k * sides + s;
      const b = base + k * sides + s1;
      const c = base + (k + 1) * sides + s;
      const d = base + (k + 1) * sides + s1;
      indices.push(a, b, c, b, d, c);
    }
  }
  const last = base + (rings - 1) * sides;
  for (let s = 0; s < sides; s++) {
    const s1 = (s + 1) % sides;
    indices.push(last + s, last + s1, tip);
  }
}

function buildRockGeometry(def: CaveIsletDef, quality: 'high' | 'low'): THREE.BufferGeometry {
  const segs = quality === 'high' ? 44 : 26;
  const layers = quality === 'high' ? 10 : 7;
  const verts: number[] = [];
  const cols: number[] = [];
  const indices: number[] = [];
  const top = new THREE.Color(0x6e6ec4);
  const under = new THREE.Color(0x4d4798);
  const deep = new THREE.Color(0x2b2366);
  const moss = new THREE.Color(0x2ea697);
  const glint = new THREE.Color(0xaba4ff);
  const rowCount = layers * 2;
  for (let r = 0; r < rowCount; r++) {
    const layer = Math.floor(r / 2);
    const isBottom = r % 2 === 1;
    const tTop = layer / layers;
    const tBot = (layer + 0.82) / layers;
    const t = isBottom ? Math.min(0.992, tBot) : tTop;
    const y = -0.56 - t * def.depth;
    const tierMul = 0.9 + 0.18 * Math.abs(Math.sin(layer * 2.31 + def.phase));
    const taper = Math.pow(1 - t, 0.66);
    const shelf = isBottom ? 0.76 : 1.06;
    for (let sIdx = 0; sIdx < segs; sIdx++) {
      const ang = (sIdx / segs) * Math.PI * 2;
      const R = boundaryRadius(def.index, ang);
      const rockNoise =
        1 +
        0.09 * Math.sin(ang * 4 + layer * 1.7 + def.phase) +
        0.05 * Math.sin(ang * 7 - layer * 2.3) +
        0.03 * Math.sin(ang * 11 + layer * 0.9);
      const driftX = Math.sin(layer * 1.3 + def.phase) * 0.14 * t * t * def.radius;
      const driftZ = Math.cos(layer * 1.1 + def.phase) * 0.1 * t * t * def.radius;
      const rr = Math.max(0.02, R * taper * shelf * tierMul * rockNoise);
      verts.push(Math.cos(ang) * rr + driftX, y + (isBottom ? -0.22 : 0.0), Math.sin(ang) * rr + driftZ);
      const c = top.clone().lerp(under, Math.min(1, t * 1.15));
      c.lerp(deep, Math.max(0, t - 0.52) * 1.25);
      if (layer % 2 === 1) c.multiplyScalar(0.82);
      else c.multiplyScalar(1.06);
      c.multiplyScalar(0.92 + 0.14 * Math.abs(Math.sin(ang * 2.5 + layer + def.phase)));
      const facet = Math.sin(ang * 3.0 + layer * 4.1 + def.phase);
      if (!isBottom && facet > 0.72) c.lerp(glint, 0.42);
      if (layer <= 1) {
        const mossPatch = Math.sin(ang * 5 + def.phase * 2.0 + layer) > 0.35 ? 0.65 : 0.1;
        c.lerp(moss, mossPatch * (isBottom ? 0.2 : 0.5));
      }
      cols.push(c.r, c.g, c.b);
    }
  }
  for (let r = 0; r < rowCount - 1; r++) {
    for (let sIdx = 0; sIdx < segs; sIdx++) {
      const s1 = (sIdx + 1) % segs;
      const a = r * segs + sIdx;
      const b = r * segs + s1;
      const c = (r + 1) * segs + sIdx;
      const d = (r + 1) * segs + s1;
      indices.push(a, b, c, b, d, c);
    }
  }
  const tipIndex = verts.length / 3;
  verts.push(Math.sin(def.phase) * 0.9, -def.depth - 1.3, Math.cos(def.phase * 1.4) * 0.9);
  cols.push(deep.r, deep.g, deep.b);
  const lastBase = (rowCount - 1) * segs;
  for (let sIdx = 0; sIdx < segs; sIdx++) {
    const s1 = (sIdx + 1) % segs;
    indices.push(lastBase + sIdx, lastBase + s1, tipIndex);
  }

  const rnd = mulberry32(700 + def.index * 53);
  const spikeCount = quality === 'high' ? 5 : 3;
  for (let s = 0; s < spikeCount; s++) {
    const ang = rnd() * Math.PI * 2;
    const rr = boundaryRadius(def.index, ang) * (0.42 + rnd() * 0.32);
    const sx = Math.cos(ang) * rr;
    const sz = Math.sin(ang) * rr;
    const yTop = -def.depth * (0.28 + rnd() * 0.24);
    const len = def.depth * (0.42 + rnd() * 0.32);
    pushHangingSpike(
      verts,
      cols,
      indices,
      sx,
      sz,
      yTop,
      1.0 + rnd() * 1.5,
      len,
      sx + (rnd() - 0.5) * 2.4,
      sz + (rnd() - 0.5) * 2.4,
      under.clone(),
      deep.clone(),
      6
    );
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
  geo.setIndex(indices);
  const non = geo.toNonIndexed();
  geo.dispose();
  non.computeVertexNormals();
  const pAttr = non.attributes.position!;
  const nAttr = non.attributes.normal!;
  const cAttr = non.attributes.color!;
  const tmp = new THREE.Color();
  const shadowViolet = new THREE.Color(0x221a54);
  for (let tIdx = 0; tIdx < pAttr.count; tIdx += 3) {
    const ny = (nAttr.getY(tIdx)! + nAttr.getY(tIdx + 1)! + nAttr.getY(tIdx + 2)!) / 3;
    const nx = (nAttr.getX(tIdx)! + nAttr.getX(tIdx + 1)! + nAttr.getX(tIdx + 2)!) / 3;
    if (ny < -0.08) {
      for (let q = 0; q < 3; q++) {
        const k = tIdx + q;
        tmp.setRGB(cAttr.getX(k), cAttr.getY(k), cAttr.getZ(k));
        tmp.lerp(shadowViolet, 0.55).multiplyScalar(0.74 + 0.16 * Math.max(0, nx));
        cAttr.setXYZ(k, tmp.r, tmp.g, tmp.b);
      }
    } else if (ny > 0.4) {
      for (let q = 0; q < 3; q++) {
        const k = tIdx + q;
        tmp.setRGB(cAttr.getX(k), cAttr.getY(k), cAttr.getZ(k));
        tmp.multiplyScalar(1.07);
        cAttr.setXYZ(k, tmp.r, tmp.g, tmp.b);
      }
    }
  }
  cAttr.needsUpdate = true;
  return non;
}

interface VertsColsGlow {
  verts: number[];
  cols: number[];
  glows: number[];
  indices: number[];
}

function addTubeV(
  out: VertsColsGlow,
  pts: THREE.Vector3[],
  r0: number,
  r1: number,
  sides: number,
  c0: THREE.Color,
  c1: THREE.Color,
  glow0: number,
  glow1: number
): void {
  const { verts, cols, glows, indices } = out;
  const base = verts.length / 3;
  const tmpC = new THREE.Color();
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
    tmpC.copy(c0).lerp(c1, t);
    const gl = glow0 + (glow1 - glow0) * t;
    for (let s = 0; s < sides; s++) {
      const a = (s / sides) * Math.PI * 2;
      const off = sideA
        .clone()
        .multiplyScalar(Math.cos(a) * rad)
        .add(sideB.clone().multiplyScalar(Math.sin(a) * rad));
      verts.push(p.x + off.x, p.y + off.y, p.z + off.z);
      cols.push(tmpC.r, tmpC.g, tmpC.b);
      glows.push(gl);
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

function addDiamond(
  out: VertsColsGlow,
  x: number,
  y: number,
  z: number,
  r: number,
  color: THREE.Color,
  glow: number
): void {
  const { verts, cols, glows, indices } = out;
  const base = verts.length / 3;
  const h = r * 1.35;
  verts.push(x, y + h, z, x, y - h, z, x + r, y, z, x - r, y, z, x, y, z + r, x, y, z - r);
  for (let k = 0; k < 6; k++) {
    cols.push(color.r, color.g, color.b);
    glows.push(glow);
  }
  const ring = [2, 4, 3, 5];
  for (let k = 0; k < 4; k++) {
    const a = base + ring[k]!;
    const b = base + ring[(k + 1) % 4]!;
    indices.push(base, a, b);
    indices.push(base + 1, b, a);
  }
}

function buildVinesGeometry(def: CaveIsletDef, quality: 'high' | 'low'): THREE.BufferGeometry {
  const rnd = mulberry32(500 + def.index * 37);
  const out: VertsColsGlow = { verts: [], cols: [], glows: [], indices: [] };
  const accent = CAVE_ACCENTS[def.index]!;
  const accentCol = new THREE.Color(accent.rimDot);
  const accentGlow = new THREE.Color(accent.glow);
  const tendrilCols = [
    new THREE.Color(0x1f6d78),
    new THREE.Color(0x2e9c92),
    new THREE.Color(0x2a7f9a),
    new THREE.Color(0x3bb7a2),
  ];
  const bulbCols = [accentCol.clone(), accentGlow.clone(), new THREE.Color(0xc9fff0), new THREE.Color(0xa8e9ff)];
  const rootCols = [new THREE.Color(0x3b3170), new THREE.Color(0x4e438a), new THREE.Color(0x2c245c)];
  const tendrilCount = quality === 'high' ? 28 : 14;
  for (let i = 0; i < tendrilCount; i++) {
    const ang = rnd() * Math.PI * 2;
    const R = boundaryRadius(def.index, ang) * (1.0 + rnd() * 0.045);
    const len = 1.2 + rnd() * 2.4;
    const pts: THREE.Vector3[] = [];
    const segCount = 4;
    const sway = (rnd() - 0.5) * 0.9;
    for (let k = 0; k <= segCount; k++) {
      const t = k / segCount;
      const y = -0.18 - t * len;
      const rad = R * (1.005 - t * 0.03);
      const wob = Math.sin(t * 2.8 + i) * 0.24;
      pts.push(
        new THREE.Vector3(
          def.x + Math.cos(ang) * rad + Math.cos(ang + 1.57) * (sway * t + wob),
          y,
          def.z + Math.sin(ang) * rad + Math.sin(ang + 1.57) * (sway * t + wob)
        )
      );
    }
    addTubeV(
      out,
      pts,
      0.085 + rnd() * 0.04,
      0.022,
      4,
      tendrilCols[Math.floor(rnd() * tendrilCols.length)]!,
      tendrilCols[Math.floor(rnd() * tendrilCols.length)]!,
      0,
      0.25
    );
    const last = pts[pts.length - 1]!;
    if (rnd() > 0.25) {
      addDiamond(
        out,
        last.x,
        last.y - 0.12,
        last.z,
        0.1 + rnd() * 0.08,
        bulbCols[Math.floor(rnd() * bulbCols.length)]!,
        1
      );
    }
  }
  // vines draping over the rim with little lights
  const rimVines = quality === 'high' ? 14 : 7;
  for (let i = 0; i < rimVines; i++) {
    const ang = (i / rimVines) * Math.PI * 2 + rnd() * 0.4;
    const R = boundaryRadius(def.index, ang) * (1.055 + rnd() * 0.025);
    const len = 0.55 + rnd() * 1.15;
    const outX = Math.cos(ang);
    const outZ = Math.sin(ang);
    const tanX = -outZ;
    const tanZ = outX;
    const pts: THREE.Vector3[] = [];
    const sway = (rnd() - 0.5) * 0.28;
    const segCount = 5;
    for (let k = 0; k <= segCount; k++) {
      const t = k / segCount;
      const out = 0.02 + t * 0.16 + Math.sin(t * 3.4 + i) * 0.05;
      const wobble = Math.sin(t * 4.0 + i * 1.7) * 0.09 + sway * t;
      pts.push(
        new THREE.Vector3(
          def.x + outX * (R + out) + tanX * wobble,
          0.13 - t * len,
          def.z + outZ * (R + out) + tanZ * wobble
        )
      );
    }
    addTubeV(
      out,
      pts,
      0.07 + rnd() * 0.03,
      0.02,
      4,
      tendrilCols[Math.floor(rnd() * tendrilCols.length)]!,
      tendrilCols[Math.floor(rnd() * tendrilCols.length)]!,
      0.05,
      0.35
    );
    for (let b = 0; b < 2; b++) {
      const p = pts[b === 0 ? pts.length - 1 : 2 + Math.floor(rnd() * 2)]!;
      addDiamond(
        out,
        p.x + outX * 0.05,
        p.y - (b === 0 ? 0.1 : 0),
        p.z + outZ * 0.05,
        0.085 + rnd() * 0.07,
        bulbCols[Math.floor(rnd() * bulbCols.length)]!,
        1.2
      );
    }
  }
  const rootCount = quality === 'high' ? 10 : 5;
  for (let i = 0; i < rootCount; i++) {
    const ang = rnd() * Math.PI * 2;
    const R = boundaryRadius(def.index, ang) * (0.45 + rnd() * 0.4);
    const t = 0.14 + rnd() * 0.34;
    const yTop = -0.62 - t * def.depth;
    const rr = R * Math.pow(1 - t, 0.62) * 1.02;
    const sx = def.x + Math.cos(ang) * rr;
    const sz = def.z + Math.sin(ang) * rr;
    const len = 1.8 + rnd() * 3.2;
    const pts: THREE.Vector3[] = [];
    for (let k = 0; k <= 4; k++) {
      const tt = k / 4;
      pts.push(
        new THREE.Vector3(
          sx + Math.cos(ang) * Math.sin(tt * 2.0) * 0.35,
          yTop - tt * len,
          sz + Math.sin(ang) * Math.sin(tt * 1.7) * 0.3
        )
      );
    }
    addTubeV(
      out,
      pts,
      0.13 + rnd() * 0.08,
      0.025,
      4,
      rootCols[Math.floor(rnd() * rootCols.length)]!,
      rootCols[Math.floor(rnd() * rootCols.length)]!,
      0,
      0.05
    );
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(out.verts, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(out.cols, 3));
  geo.setAttribute('aGlow', new THREE.Float32BufferAttribute(out.glows, 1));
  geo.setIndex(out.indices);
  geo.computeVertexNormals();
  return geo;
}

function buildWaterfall(def: CaveIsletDef, lakeY: number): { geo: THREE.BufferGeometry; baseX: number; baseZ: number } {
  const angles = def.waterfallAngle2 > 0 ? [def.waterfallAngle, def.waterfallAngle2] : [def.waterfallAngle];
  const widthTop = 2.0;
  const widthBot = 3.1;
  const seg = 22;
  const verts: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const drop = 0.1 - lakeY;
  let baseX = 0;
  let baseZ = 0;
  for (let ai = 0; ai < angles.length; ai++) {
    const ang = angles[ai]!;
    const R = boundaryRadius(def.index, ang);
    const dirX = Math.cos(ang);
    const dirZ = Math.sin(ang);
    const sideX = -dirZ;
    const sideZ = dirX;
    const sx = def.x + dirX * R * 0.93;
    const sz = def.z + dirZ * R * 0.93;
    const base = verts.length / 3;
    for (let k = 0; k <= seg; k++) {
      const t = k / seg;
      const reach = Math.pow(t, 0.65) * 16.0;
      const y = 0.05 - Math.pow(t, 1.5) * (drop - 0.1);
      const w = (widthTop + (widthBot - widthTop) * t) * 0.5;
      const cx = sx + dirX * reach;
      const cz = sz + dirZ * reach;
      if (ai === 0) {
        baseX = cx;
        baseZ = cz;
      }
      verts.push(cx - sideX * w, y, cz - sideZ * w);
      uvs.push(0, t);
      verts.push(cx + sideX * w, y, cz + sideZ * w);
      uvs.push(1, t);
    }
    for (let k = 0; k < seg; k++) {
      const a = base + k * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      indices.push(a, b, c, b, d, c);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return { geo, baseX, baseZ };
}

export function createCaveWaterfall(
  def: CaveIsletDef,
  lakeY: number
): { mesh: THREE.Mesh; baseX: number; baseZ: number } {
  const built = buildWaterfall(def, lakeY);
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      uNoiseTex: NOISE_TEXTURE_UNIFORM,
      uTime: CAVES_UNIFORMS.uTime,
      uCenter: CAVES_UNIFORMS.uCenter,
      uIsletRadius: CAVES_UNIFORMS.uIsletRadius,
      uBloom: CAVES_UNIFORMS.uBloom,
      uIsletIndex: { value: def.index },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vWPos;
      void main() {
        vUv = uv;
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
      uniform int uIsletIndex;
      varying vec2 vUv;
      varying vec3 vWPos;
      ${caveLightUniformDecl}
      ${cavesNoiseGLSL}
      ${caveFunctions}
      ${glslHexName('waterDeep', 0x0e4c66)}
      ${glslHexName('waterMid', 0x25cdc2)}
      ${glslHexName('waterLight', 0x8cf8e4)}
      ${glslHexName('foamCol', 0xe8fff8)}
      void main() {
        float fall = vUv.y;
        float u = vUv.x;
        float lb = caveLocalBloom(vWPos.xz, uIsletIndex);
        float wob = sin(fall * 6.0 + uTime * 1.3) * 0.025;
        float n = caveNoise(vec2((u + wob) * 6.0, fall * 3.5 - uTime * 1.9));
        float n2 = caveNoise(vec2((u - wob) * 12.0 + 3.0, fall * 6.0 - uTime * 3.2));
        float streak = smoothstep(0.42, 0.6, n * 0.6 + n2 * 0.4);
        float foam = smoothstep(0.72, 0.86, n2 + smoothstep(0.0, 0.07, 1.0 - fall) * 0.18);
        float innerGlow = smoothstep(0.15, 0.5, abs(u - 0.5));
        vec3 col = mix(waterDeep, waterMid, 0.45 + 0.35 * lb);
        col = mix(col, waterLight, streak * mix(0.35, 0.8, lb));
        col = mix(col, foamCol, foam * 0.55 * mix(0.35, 1.0, lb));
        col *= 0.85 + 0.3 * innerGlow;
        float edge = smoothstep(0.0, 0.12, u) * (1.0 - smoothstep(0.88, 1.0, u));
        float fadeEnd = 1.0 - smoothstep(0.9, 1.0, fall);
        float a = (0.78 + streak * 0.2) * edge * fadeEnd;
        if (a < 0.01) discard;
        gl_FragColor = vec4(col, a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const mesh = new THREE.Mesh(built.geo, mat);
  mesh.renderOrder = 4;
  mesh.name = `cave_waterfall_${def.index}`;
  return { mesh, baseX: built.baseX, baseZ: built.baseZ };
}

function glslHexName(name: string, hex: number): string {
  return `const vec3 ${name} = ${glslHex(hex)};`;
}

function createGroundMaterial(
  def: CaveIsletDef,
  field: SurfaceField,
  mossData: Uint8Array,
  colliders: readonly { x: number; z: number; r: number }[],
  glowSpots: readonly GroundGlowSpot[]
): {
  mat: THREE.MeshToonMaterial;
  texture: THREE.DataTexture;
  mossTexture: THREE.DataTexture;
  data: Uint8Array;
  surfaceLive: THREE.IUniform<number>;
} {
  const data = new Uint8Array(field.size * field.size * 4);
  const texture = new THREE.DataTexture(data, field.size, field.size, THREE.RGBAFormat);
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;

  const mossTexture = new THREE.DataTexture(mossData, field.size, field.size, THREE.RGBAFormat);
  mossTexture.minFilter = THREE.LinearFilter;
  mossTexture.magFilter = THREE.LinearFilter;
  mossTexture.wrapS = THREE.ClampToEdgeWrapping;
  mossTexture.wrapT = THREE.ClampToEdgeWrapping;
  mossTexture.generateMipmaps = false;
  mossTexture.needsUpdate = true;

  const extent = field.size * field.cell;
  const segs = pathSegmentsFor(def.index);
  const pathVecs: THREE.Vector4[] = [];
  for (let k = 0; k < 7; k++) {
    const s = segs[k];
    pathVecs.push(s ? new THREE.Vector4(s.ax, s.az, s.bx, s.bz) : new THREE.Vector4(0, 0, 0, 0));
  }
  const maxColliders = 28;
  const colliderVecs: THREE.Vector3[] = [];
  for (let k = 0; k < maxColliders; k++) {
    const col = colliders[k];
    colliderVecs.push(col ? new THREE.Vector3(col.x, col.z, col.r) : new THREE.Vector3(0, 0, 0));
  }
  const maxGlow = 32;
  const glowPosVecs: THREE.Vector3[] = [];
  const glowColVecs: THREE.Color[] = [];
  for (let k = 0; k < maxGlow; k++) {
    const spot = glowSpots[k];
    glowPosVecs.push(spot ? new THREE.Vector3(spot.x, spot.z, spot.r) : new THREE.Vector3(0, 0, 0));
    glowColVecs.push(spot ? new THREE.Color(spot.color) : new THREE.Color(0, 0, 0));
  }
  const accent = CAVE_ACCENTS[def.index]!;

  const surfaceLive = { value: 0 };
  const mat = new THREE.MeshToonMaterial({
    color: 0xffffff,
    gradientMap: getGradientMap(),
  });

  const uniforms: Record<string, THREE.IUniform> = {
    uTime: CAVES_UNIFORMS.uTime,
    uCenter: CAVES_UNIFORMS.uCenter,
    uIsletRadius: CAVES_UNIFORMS.uIsletRadius,
    uBloom: CAVES_UNIFORMS.uBloom,
    uFocus: CAVES_UNIFORMS.uFocus,
    uLightPos: CAVES_UNIFORMS.uLightPos,
    uDark: CAVES_UNIFORMS.uDark,
    uLightCount: CAVES_UNIFORMS.uLightCount,
    uFirePos: CAVES_UNIFORMS.uFirePos,
    uFireCount: CAVES_UNIFORMS.uFireCount,
    uIsletIndex: { value: def.index },
    uSurface: { value: texture },
    uSurfaceLive: surfaceLive,
    uMoss: { value: mossTexture },
    uSurfMin: { value: new THREE.Vector2(field.minX, field.minZ) },
    uSurfInv: { value: 1 / extent },
    uSurfTexel: { value: 1 / field.size },
    uArenaR: { value: def.arenaRadius },
    uClearR: { value: def.clearRadius },
    uPathSegs: { value: pathVecs },
    uPathCount: { value: segs.length },
    uPathWidth: { value: PATH_WIDTH },
    uColliders: { value: colliderVecs },
    uColliderCount: { value: Math.min(maxColliders, colliders.length) },
    uGlowPos: { value: glowPosVecs },
    uGlowCol: { value: glowColVecs },
    uGlowCount: { value: Math.min(maxGlow, glowSpots.length) },
    uAccent: { value: new THREE.Color(accent.glow) },
  };

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uNoiseTex = NOISE_TEXTURE_UNIFORM;
    Object.assign(shader.uniforms, uniforms);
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
${caveBloomUniformDecl}
${caveLightUniformDecl}
uniform int uIsletIndex;
uniform sampler2D uSurface;
uniform float uSurfaceLive;
uniform sampler2D uMoss;
uniform vec2 uSurfMin;
uniform float uSurfInv;
uniform float uSurfTexel;
uniform float uArenaR;
uniform float uClearR;
uniform vec4 uPathSegs[7];
uniform int uPathCount;
uniform float uPathWidth;
uniform vec3 uColliders[28];
uniform int uColliderCount;
uniform vec3 uGlowPos[32];
uniform vec3 uGlowCol[32];
uniform int uGlowCount;
uniform vec3 uAccent;
varying vec3 vWPos;
vec3 caveGroundGlow = vec3(0.0);
${cavesNoiseGLSL}
${caveFunctions}
const vec3 cTeal = ${glslHex(0x2dd4bf)};
const vec3 cViolet = ${glslHex(0x9d7cff)};
const vec3 cPink = ${glslHex(0xff82c8)};
const vec3 cCream = ${glslHex(0xfff8f0)};
const vec3 cGold = ${glslHex(0xfbbf24)};

vec3 caveVoronoi(vec2 p) {
  vec2 n = floor(p);
  vec2 f = fract(p);
  float f1 = 8.0;
  float f2 = 8.0;
  float id = 0.0;
  for (int j = -1; j <= 1; j++) {
    for (int i = -1; i <= 1; i++) {
      vec2 g = vec2(float(i), float(j));
      vec2 o = vec2(caveHash21(n + g + vec2(3.1, 5.7)), caveHash21(n + g + vec2(7.7, 2.3)));
      vec2 r = g + o - f;
      float d = dot(r, r);
      if (d < f1) {
        f2 = f1;
        f1 = d;
        id = caveHash21(n + g + vec2(1.3, 9.1));
      } else if (d < f2) {
        f2 = d;
      }
    }
  }
  return vec3(sqrt(f1), sqrt(f2), id);
}

float sdRoundBox(vec2 p, vec2 b, float r) {
  vec2 q = abs(p) - b + r;
  return min(max(q.x, q.y), 0.0) + length(max(q, 0.0)) - r;
}

float caveSegInfo(vec2 p, out float along, out float lat) {
  float best = 100.0;
  along = 0.0;
  lat = 0.0;
  for (int k = 0; k < 7; k++) {
    if (k >= uPathCount) break;
    vec2 a = uPathSegs[k].xy;
    vec2 b = uPathSegs[k].zw;
    vec2 ba = b - a;
    float h = clamp(dot(p - a, ba) / max(dot(ba, ba), 0.0001), 0.0, 1.0);
    vec2 closest = a + ba * h;
    float d = length(p - closest);
    if (d < best) {
      best = d;
      vec2 T = normalize(ba + vec2(0.00001, 0.0));
      vec2 N = vec2(-T.y, T.x);
      vec2 rel = p - closest;
      along = h * length(ba);
      lat = dot(rel, N);
    }
  }
  return best;
}

vec4 surfaceSmooth(vec2 p) {
  vec2 suv = (p - uSurfMin) * uSurfInv;
  vec2 warp = vec2(caveNoise(caveRot2(p) * 0.75 + vec2(2.3, 5.1)), caveNoise(caveRot2(p) * 0.75 + vec2(8.7, 1.9))) - 0.5;
  suv += warp * uSurfTexel * 2.4;
  float o = uSurfTexel * 0.85;
  vec4 s = texture2D(uSurface, suv) * 4.0;
  s += (texture2D(uSurface, suv + vec2(o, 0.0)) + texture2D(uSurface, suv - vec2(o, 0.0))
      + texture2D(uSurface, suv + vec2(0.0, o)) + texture2D(uSurface, suv - vec2(0.0, o))) * 2.0;
  s += texture2D(uSurface, suv + vec2(o, o)) + texture2D(uSurface, suv + vec2(-o, o))
     + texture2D(uSurface, suv + vec2(o, -o)) + texture2D(uSurface, suv + vec2(-o, -o));
  return s / 16.0;
}

float mossMask(vec2 p) {
  vec2 suv = (p - uSurfMin) * uSurfInv;
  vec2 warp = vec2(caveNoise(caveRot2(p) * 0.9 + vec2(4.3, 2.1)), caveNoise(caveRot2(p) * 0.9 + vec2(7.7, 9.2))) - 0.5;
  suv += warp * uSurfTexel * 1.5;
  float o = uSurfTexel * 0.9;
  float m = texture2D(uMoss, suv).r * 2.0;
  m += (texture2D(uMoss, suv + vec2(o, 0.0)).r + texture2D(uMoss, suv - vec2(o, 0.0)).r
      + texture2D(uMoss, suv + vec2(0.0, o)).r + texture2D(uMoss, suv - vec2(0.0, o)).r);
  m += texture2D(uMoss, suv + vec2(o, o)).r + texture2D(uMoss, suv + vec2(-o, o)).r
     + texture2D(uMoss, suv + vec2(o, -o)).r + texture2D(uMoss, suv + vec2(-o, -o)).r;
  m /= 10.0;
  m += (caveNoise(caveRot2(p * 1.45) + vec2(3.0, 8.0)) - 0.5) * 0.26;
  return smoothstep(0.34, 0.66, m);
}

vec3 groundCave(vec2 p, out vec3 glow) {
  int ii = uIsletIndex;
  float lb = caveLocalBloom(p, ii);
  vec2 lp = p - uCenter[ii];
  float dc = length(lp);
  glow = vec3(0.0);
  // Pixel size in world units. Derivatives are taken here because they are undefined inside branches.
  float foot = (length(dFdx(p)) + length(dFdy(p))) * 0.64;

  vec2 q = caveRot2(p);
  float n1 = caveFbm(q * 0.2 + vec2(3.1, 1.7));
  float n2 = caveFbm(caveRot2(q * 1.25) * 0.4 + vec2(7.7, 2.2));
  float n3 = caveFbm(q * 0.7 + vec2(11.0, 4.0));

  // calm inner floor: smooth painterly slate-violet, mid brightness
  vec3 baseCalm = mix(${glslHex(0x5a62a2)}, ${glslHex(0x6f76b6)}, smoothstep(0.22, 0.78, n1));
  baseCalm = mix(baseCalm, ${glslHex(0x636ba9)}, smoothstep(0.4, 0.82, n2) * 0.48);
  baseCalm *= 0.95 + 0.1 * n3;
  float arenaCalm = 1.0 - smoothstep(uClearR * 0.55, uClearR * 1.25, dc);
  baseCalm = mix(baseCalm, ${glslHex(0x7077b4)}, arenaCalm * 0.5);

  // chunky cracked stone plates with rounded dark joints
  vec2 pp = q * 0.62;
  vec2 pw = (vec2(caveNoise(p * 0.32 + 3.0), caveNoise(p * 0.32 + 8.0)) - 0.5) * 0.55;
  vec3 vor = caveVoronoi(pp + pw);
  float plateEdge = vor.y - vor.x;
  vec3 plateCol = mix(${glslHex(0x4f5796)}, ${glslHex(0x6069aa)}, smoothstep(0.0, 0.4, vor.z));
  plateCol = mix(plateCol, ${glslHex(0x747cbf)}, smoothstep(0.58, 0.94, vor.z));
  float bevelIn = smoothstep(0.03, 0.09, plateEdge);
  float bevelRim = smoothstep(0.09, 0.15, plateEdge) * (1.0 - smoothstep(0.15, 0.26, plateEdge));
  plateCol *= 0.88 + 0.2 * bevelIn;
  plateCol += vec3(0.52, 0.62, 1.0) * bevelRim * 0.06;
  plateCol *= 0.94 + 0.12 * caveNoise(p * 1.1 + vor.z * 4.0);
  float jointAA = min(fwidth(plateEdge), 0.08) * 1.1 + 0.012;
  float joint = 1.0 - smoothstep(0.005, 0.05 + jointAA, plateEdge);
  vec3 plateFinal = mix(plateCol, ${glslHex(0x22264f)}, joint * 0.94);
  float plateAmt = mix(0.2, 0.94, smoothstep(uClearR * 0.78, uClearR * 1.3, dc));
  vec3 c = mix(baseCalm, plateFinal, plateAmt);
  glow += uAccent * joint * (1.0 - joint) * plateAmt * lb * 0.1;

  // tiny glowing flecks
  vec2 fg = caveRot2(p) * 2.35;
  vec2 fid = floor(fg);
  vec2 ff = fract(fg) - 0.5;
  float fh = caveHash21(fid + 4.3);
  vec2 fpos = (vec2(caveHash21(fid + 1.1), caveHash21(fid + 9.2)) - 0.5) * 0.55;
  float fd = length(ff - fpos);
  float fAA = fwidth(fd) * 1.1 + 0.01;
  float fleck = (1.0 - smoothstep(0.025, 0.055, fd)) * step(0.92, fh);
  float fhue = caveHash21(fid + 7.7);
  vec3 fcol = fhue < 0.42 ? cTeal : (fhue < 0.8 ? cViolet : cPink);
  c = mix(c, mix(${glslHex(0x5f648c)}, fcol, lb), fleck * 0.34);
  glow += fcol * fleck * lb * 0.26;

  float ms = mossMask(p);
  vec3 mossDead = ${glslHex(0x4a5c7c)};
  vec3 mossAlive = mix(${glslHex(0x16756f)}, ${glslHex(0x2fc9a8)}, smoothstep(0.28, 0.74, n3));
  mossAlive = mix(mossAlive, ${glslHex(0x9ff5cf)}, smoothstep(0.55, 0.92, caveFbm(q * 2.3 + vec2(5.0, 2.0))) * 0.46);
  vec3 moss = mix(mossDead, mossAlive, lb);
  moss *= 0.82 + 0.32 * caveNoise(p * 3.1 + vec2(2.0, 4.0));
  float edge = smoothstep(0.05, 0.22, ms) * (1.0 - smoothstep(0.3, 0.66, ms));
  moss = mix(moss, mossAlive * 1.12, edge * lb * 0.36);

  vec2 sg = caveRot2(p) * 3.1;
  vec2 sid = floor(sg);
  vec2 sf = fract(sg) - 0.5;
  float sh = caveHash21(sid + 3.3);
  vec2 spos = (vec2(caveHash21(sid + 1.7), caveHash21(sid + 8.2)) - 0.5) * 0.6;
  float sd = length(sf - spos);
  float sAA = fwidth(sd) * 1.1 + 0.01;
  float spore = (1.0 - smoothstep(0.04, 0.085 + sAA, sd)) * step(0.82, sh);
  float tw = 0.62 + 0.38 * sin(uTime * 1.8 + sh * 22.0 + p.x * 1.3);
  vec3 sporeCol = mix(cTeal, cCream, 0.35);
  moss = mix(moss, sporeCol, spore * lb * 0.62);
  glow += sporeCol * spore * lb * 0.5 * tw * (0.5 + 0.5 * ms);
  c = mix(c, moss, ms * 0.94);

  float pAlong;
  float pLat;
  float pd = caveSegInfo(p, pAlong, pLat);
  float pAA = min(fwidth(pd), 0.2) * 1.2 + 0.02;
  if (pd < uPathWidth * 0.5 + 0.8) {
    float wob = (caveFbm(caveRot2(p * 1.3) * 0.9 + vec2(3.0, 1.0)) - 0.5) * 0.46 + (caveNoise(p * 2.7) - 0.5) * 0.1;
    float edgeD = pd + wob;
    float halfW = uPathWidth * 0.5;
    float pm = 1.0 - smoothstep(halfW - 0.1 - pAA, halfW + 0.14 + pAA, edgeD);
    // rounded flagstones laid along the path with moss in the joints
    float rowW = 0.56;
    float stoneL = 0.74;
    float acrossIdx = floor(pLat / rowW);
    float rowOff = mod(acrossIdx, 2.0) * 0.5 * stoneL;
    vec2 sc = vec2(pAlong + rowOff, pLat);
    vec2 cell = vec2(floor(sc.x / stoneL), floor(pLat / rowW));
    vec2 cc = vec2((fract(sc.x / stoneL) - 0.5) * stoneL, (fract(pLat / rowW) - 0.5) * rowW);
    cc += (vec2(caveHash21(cell + 2.1), caveHash21(cell + 9.3)) - 0.5) * 0.08;
    float stoneH = caveHash21(cell + 4.7);
    float stoneD = sdRoundBox(cc, vec2(stoneL * 0.5 - 0.05, rowW * 0.5 - 0.05), 0.16);
    float stoneAA = min(foot, 0.08) * 1.15 + 0.012;
    float stone = 1.0 - smoothstep(-0.025, 0.035 + stoneAA, stoneD);
    float innerBevel = smoothstep(-0.13, -0.025, stoneD);
    vec3 stoneAlive = mix(${glslHex(0x8f97cc)}, ${glslHex(0xc8cdf0)}, smoothstep(0.12, 0.85, stoneH));
    stoneAlive = mix(stoneAlive, ${glslHex(0xe8ebff)}, innerBevel * 0.34);
    stoneAlive *= 0.94 + 0.12 * caveNoise(p * 3.1 + stoneH * 7.0);
    vec3 stoneDead = mix(${glslHex(0x5c628c)}, ${glslHex(0x8086b0)}, stoneH);
    vec3 stoneCol = mix(stoneDead, stoneAlive, lb);
    vec3 jointMossDead = ${glslHex(0x3c526e)};
    vec3 jointMossAlive = mix(${glslHex(0x147069)}, ${glslHex(0x36cba6)}, 0.4 + 0.55 * caveNoise(p * 3.6 + vec2(2.0, 1.0)));
    vec3 jointMoss = mix(jointMossDead, jointMossAlive, lb);
    float borderAmt = smoothstep(halfW - 0.32, halfW - 0.06, edgeD);
    float stoneMask = stone * (1.0 - borderAmt * 0.88);
    vec3 pathCol = mix(jointMoss, stoneCol, stoneMask);
    glow += (jointMossAlive * (1.0 - stone) * lb * 0.1 + uAccent * innerBevel * stone * lb * 0.06) * pm;
    c = mix(c, pathCol, pm * 0.96);
  }

  float ang = atan(lp.y, lp.x);
  float ringAA = fwidth(dc) * 1.1 + 0.018;
  float ringO = 1.0 - smoothstep(0.05, 0.085 + ringAA, abs(dc - uArenaR * 0.97));
  float ringI = 1.0 - smoothstep(0.028, 0.055 + ringAA, abs(dc - uArenaR * 0.64));
  float sector = (ang / 6.2831853 + 0.5) * 12.0;
  float sfac = fract(sector) - 0.5;
  float tick = (1.0 - smoothstep(0.055, 0.105, abs(sfac)))
    * smoothstep(uArenaR * 0.69 - 0.03, uArenaR * 0.71 + 0.03, dc) * (1.0 - smoothstep(uArenaR * 0.94 - 0.02, uArenaR * 0.96, dc));
  float rune = max(ringO, max(ringI * 0.85, tick * 0.72));
  vec3 runeCol = mix(${glslHex(0x7f7cb0)}, mix(uAccent, cTeal, 0.32), lb);
  float runePulse = 0.62 + 0.2 * sin(uTime * 1.3 + ang * 3.0);
  c = mix(c, runeCol, rune * (0.24 + 0.18 * lb));
  glow += runeCol * rune * lb * runePulse * 0.16;

  // soft colour pools cast by crystals, mushrooms and glowing pools
  for (int k = 0; k < 32; k++) {
    if (k >= uGlowCount) break;
    vec3 gs = uGlowPos[k];
    float gd = distance(p, gs.xy);
    float pool = 1.0 - smoothstep(0.0, max(gs.z, 0.05), gd);
    pool *= pool;
    vec3 gc = uGlowCol[k];
    c += gc * pool * 0.16 * lb;
    glow += gc * pool * lb * 0.52;
  }

  float ao = 0.0;
  for (int k = 0; k < 28; k++) {
    if (k >= uColliderCount) break;
    vec3 col = uColliders[k];
    float dd = distance(p, col.xy);
    ao = max(ao, 1.0 - smoothstep(col.z * 0.88, col.z * 2.1, dd));
  }
  c = mix(c, c * vec3(0.68, 0.69, 0.86), ao * 0.42);
  vec3 slateTone = vec3(dot(c, vec3(0.299, 0.587, 0.114))) * vec3(0.82, 0.88, 1.06);
  c = mix(mix(slateTone, c, 0.25), c, lb);
  vec3 unburnt = c;

  // Most ground is neither burnt, burning nor wet.
  vec4 surf = uSurfaceLive > 0.5 ? surfaceSmooth(p) : vec4(0.0);
  if (surf.r > 0.3 || surf.g > 0.2 || surf.a > 0.015) {
    float burning = surf.r;
    float wet = surf.g;
    float charged = surf.b;
    float charA = surf.a;
    float charWob = (caveFbm(caveRot2(p * 1.15) + vec2(5.0, 2.0)) - 0.5) * 0.2;
    float charMask = smoothstep(0.12 + charWob, 0.46 + charWob, charA);
    float unburntLum = dot(unburnt, vec3(0.2126, 0.7152, 0.114));
    vec3 ashVar = ${glslHex(0x2a2440)} * (0.72 + 0.6 * smoothstep(0.1, 0.5, unburntLum));
    ashVar = mix(ashVar, ashVar * vec3(1.08, 0.95, 1.04), caveFbm(caveRot2(p * 0.6) + vec2(2.0, 7.0)));
    vec3 burnt = mix(unburnt, ashVar, 0.72);
    float burntLum = dot(burnt, vec3(0.2126, 0.7152, 0.114));
    float minBurntLum = unburntLum * 0.45;
    if (burntLum < minBurntLum) burnt *= minBurntLum / max(burntLum, 0.001);
    c = mix(c, burnt, charMask);

    float rimFlicker = 0.72 + 0.28 * sin(uTime * 7.5 + p.x * 3.1 + p.y * 2.7 + caveFbm(caveRot2(p)) * 5.0);
    float hotRim = smoothstep(0.36, 0.5, burning) * (1.0 - smoothstep(0.5, 0.66, burning));
    vec3 emberCol = ${glslHex(0xff7a1f)};
    c = mix(c, emberCol, hotRim * rimFlicker * 0.82);
    glow += vec3(0.9, 0.42, 0.12) * hotRim * rimFlicker * 0.78;

    float heat = smoothstep(0.42, 0.85, burning);
    vec2 fq = caveRot2(p) * 0.95;
    fq += 0.55 * vec2(sin(fq.y * 1.7 + uTime * 1.3), sin(fq.x * 1.9 - uTime * 1.1));
    fq += 0.28 * vec2(sin(fq.y * 3.7 - uTime * 1.9), cos(fq.x * 3.3 + uTime * 1.6));
    float fireVein = 1.0 - abs(caveNoise(fq + vec2(0.0, -uTime * 0.35)) * 2.0 - 1.0);
    vec3 molten = mix(${glslHex(0xb22a12)}, ${glslHex(0xf26a18)}, smoothstep(0.35, 0.7, fireVein));
    molten = mix(molten, ${glslHex(0xffc45a)}, smoothstep(0.86, 0.96, fireVein) * 0.9);
    c = mix(c, molten, heat * 0.52);
    glow += molten * heat * 0.6;

    vec2 ag = caveRot2(p) * 3.4;
    vec2 aid = floor(ag);
    vec2 af = fract(ag) - 0.5;
    float ah = caveHash21(aid + 2.3);
    vec2 apos = (vec2(caveHash21(aid + 4.1), caveHash21(aid + 8.7)) - 0.5) * 0.7;
    float aDist = length(af - apos);
    float ashAA = foot * 3.4 * 1.1 + 0.012;
    float ashDot = (1.0 - smoothstep(0.04 + ashAA, 0.08 + ashAA, aDist)) * step(0.72, ah);
    vec3 ashCol = mix(${glslHex(0x5b5470)}, ${glslHex(0x9990aa)}, caveHash21(aid + 6.1));
    c = mix(c, ashCol, ashDot * charMask * (1.0 - heat) * 0.3);

    vec2 srg = caveRot2(p) * 1.15;
    vec2 srid = floor(srg);
    vec2 srF = fract(srg) - 0.5;
    float srh = caveHash21(srid + 7.1);
    vec2 srpos = (vec2(caveHash21(srid + 1.3), caveHash21(srid + 9.1)) - 0.5) * 0.5;
    vec2 sr = srF - srpos;
    float sra = caveHash21(srid + 3.3) * 6.2831;
    vec2 srl = vec2(sr.x * cos(sra) - sr.y * sin(sra), sr.x * sin(sra) + sr.y * cos(sra));
    float leafA = 1.0 - smoothstep(0.045, 0.085, length(vec2(srl.x * 0.8 + 0.055, srl.y)));
    float leafB = 1.0 - smoothstep(0.04, 0.08, length(vec2(srl.x * 0.8 - 0.055, srl.y)));
    float sprout = max(leafA, leafB) * step(0.84, srh) * charMask;
    vec3 sproutCol = mix(mossDead, mix(cTeal, cCream, 0.3), lb);
    c = mix(c, sproutCol, clamp(sprout, 0.0, 1.0) * 0.85);
    glow += sproutCol * sprout * lb * 0.35;

    float wetWob = wet + (caveNoise(caveRot2(p * 1.4) + vec2(3.0, 7.0)) - 0.5) * 0.08;
    float puddle = smoothstep(0.25, 0.33, wetWob);
    if (puddle > 0.001) {
      float ripPhase = length(lp) * 2.3 + caveNoise(caveRot2(p * 0.9) + vec2(4.0, 1.0)) * 2.8;
      float ripple = 0.5 + 0.5 * sin(ripPhase * 2.0 - uTime * 1.9);
      float ripLine = smoothstep(0.87, 0.97, ripple);
      vec3 water = mix(${glslHex(0x11405e)}, ${glslHex(0x27b8b2)}, 0.45 + 0.32 * caveNoise(caveRot2(p) * 1.7 + vec2(uTime * 0.12, 3.0)));
      water = mix(water, ${glslHex(0xa8f7e6)}, ripLine * (0.3 + 0.4 * lb));
      vec2 gg = caveRot2(p) * 4.0 + vec2(uTime * 0.22, 0.0);
      vec2 gid = floor(gg);
      vec2 gf = fract(gg) - 0.5;
      float gh = caveHash21(gid + 2.2);
      float twinkle = pow(max(0.0, sin(uTime * (1.5 + gh * 2.1) + gh * 24.0)), 7.0);
      vec2 gp = (vec2(caveHash21(gid + 1.1), caveHash21(gid + 5.3)) - 0.5) * 0.5;
      float glint = (1.0 - smoothstep(0.025, 0.07, length(gf - gp))) * step(0.72, gh) * twinkle;
      water += cCream * glint * (0.55 + 0.45 * lb);
      float outerRim = smoothstep(0.25, 0.295, wetWob) * (1.0 - smoothstep(0.295, 0.34, wetWob));
      float shore = smoothstep(0.33, 0.38, wetWob) * (1.0 - smoothstep(0.38, 0.52, wetWob));
      water = mix(water, water * vec3(0.52, 0.7, 0.84), shore * 0.55);
      water = mix(water, ${glslHex(0xc9fff4)}, outerRim * 0.48);
      if (charged > 0.03) {
        float tStep = floor(uTime * 10.0);
        float ridge = 1.0 - abs(caveNoise(p * 3.6 + vec2(tStep * 0.73, tStep * 0.41)) * 2.0 - 1.0);
        float ridge2 = 1.0 - abs(caveNoise(p * 8.4 + vec2(tStep * 0.37, 1.7)) * 2.0 - 1.0);
        float bolt = smoothstep(0.955, 0.992, ridge) + smoothstep(0.962, 0.996, ridge * 0.5 + ridge2 * 0.5) * 0.6;
        float flick = 0.55 + 0.45 * sin(uTime * 22.0 + caveHash21(floor(p * 3.1)) * 19.0);
        float arc = clamp(bolt * charged * flick, 0.0, 1.0);
        water = mix(water, mix(cGold, cCream, 0.5) * 1.35, arc * 0.92);
        glow += cGold * arc * 0.9;
      }
      glow += water * puddle * 0.16 * mix(0.45, 1.0, lb);
      c = mix(c, water, puddle * 0.94);
    }
  }

  return c;
}
`
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
diffuseColor.rgb = groundCave(vWPos.xz, caveGroundGlow);`
      )
      .replace(
        'vec3 outgoingLight = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse + totalEmissiveRadiance;',
        `vec3 outgoingLight = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse + totalEmissiveRadiance;
{
  float lb = caveLocalBloom(vWPos.xz, uIsletIndex);
  float dim = caveDimAt(vWPos.xz, uIsletIndex, lb);
  outgoingLight *= dim;
  outgoingLight = max(outgoingLight, diffuseColor.rgb * vec3(0.56, 0.6, 0.92) * 0.6 * dim);
  outgoingLight += caveGroundGlow * caveGlowAt(vWPos.xz);
  outgoingLight += diffuseColor.rgb * vec3(1.0, 0.52, 0.2) * caveFireAt(vWPos.xz) * 0.45;
}`
      );
  };
  mat.customProgramCacheKey = () => `caves_ground_${def.index}`;
  return { mat, texture, mossTexture, data, surfaceLive };
}

export function createCaveTerrain(
  def: CaveIsletDef,
  field: SurfaceField,
  quality: 'high' | 'low',
  colliders: readonly { x: number; z: number; r: number }[],
  waterfall: boolean,
  lakeY: number,
  glowSpots: readonly GroundGlowSpot[] = []
): CaveTerrainView {
  const mossData = new Uint8Array(field.size * field.size * 4);
  for (let j = 0; j < field.size; j++) {
    for (let i = 0; i < field.size; i++) {
      const idx = j * field.size + i;
      const on = isMossAt(def.index, field.cellX(i), field.cellZ(j));
      const v = on ? 255 : 0;
      mossData[idx * 4] = v;
      mossData[idx * 4 + 1] = v;
      mossData[idx * 4 + 2] = v;
      mossData[idx * 4 + 3] = 255;
    }
  }
  const groundGeo = buildGroundGeometry(def, quality);
  const gm = createGroundMaterial(def, field, mossData, colliders, glowSpots);
  const ground = new THREE.Mesh(groundGeo, gm.mat);
  ground.position.set(def.x, 0, def.z);
  ground.receiveShadow = true;
  ground.renderOrder = GROUND_ORDER;
  ground.name = `cave_ground_${def.index}`;

  const lipGeo = buildLipGeometry(def, quality);
  const lipMat = createCaveToonMaterial({
    vertexColors: true,
    islet: def.index,
    rim: 0.16,
    glowAttr: true,
    glowStrength: 1.25,
    side: THREE.DoubleSide,
  });
  const lip = new THREE.Mesh(lipGeo, lipMat);
  lip.position.set(def.x, 0, def.z);
  lip.receiveShadow = false;
  lip.castShadow = true;
  lip.name = `cave_lip_${def.index}`;

  const rockGeo = buildRockGeometry(def, quality);
  const rockMat = createCaveToonMaterial({
    vertexColors: true,
    flatShading: true,
    islet: def.index,
    rim: 0.1,
  });
  const rock = new THREE.Mesh(rockGeo, rockMat);
  rock.position.set(def.x, 0, def.z);
  rock.castShadow = true;
  rock.receiveShadow = true;
  rock.name = `cave_rock_${def.index}`;

  const vineGeo = buildVinesGeometry(def, quality);
  const vinesMat = createCaveToonMaterial({
    vertexColors: true,
    islet: def.index,
    windAmp: 0.028,
    rim: 0.14,
    glowAttr: true,
    glowStrength: 1.5,
  });
  const vines = new THREE.Mesh(vineGeo, vinesMat);
  vines.castShadow = false;
  vines.name = `cave_vines_${def.index}`;

  let wf: THREE.Mesh | null = null;
  if (waterfall) {
    wf = createCaveWaterfall(def, lakeY).mesh;
  }

  return {
    ground,
    lip,
    rock,
    vines,
    waterfall: wf,
    surfaceTexture: gm.texture,
    surfaceData: gm.data,
    surfaceLive: gm.surfaceLive,
    mossTexture: gm.mossTexture,
    groundMaterial: gm.mat,
  };
}
