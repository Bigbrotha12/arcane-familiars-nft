import * as THREE from 'three';
import {
  BRIDGE_WIDTH,
  FROST_BRIDGES,
  FROST_ECHO,
  FROST_ISLET_DEFS,
  FROST_LANDMARK_COLLIDERS,
  FROST_LANDMARKS,
  FROST_ROCKS,
  FROST_SNOWMAN,
  PATH_WIDTH,
  boundaryRadius,
  insideIslet,
  pathDistanceAt,
} from './layout.ts';
import type { FrostIsletDef } from './layout.ts';
import { createFrostToonMaterial } from './toon.ts';
import { FROST_UNIFORMS, frostBloomUniformDecl, frostFunctions, frostNoiseGLSL, glslHex } from './uniforms.ts';
import { mulberry32 } from '../noise.ts';

export interface FrostPropsView {
  root: THREE.Group;
  update(time: number, windStrength: number, windX: number, windZ: number): void;
}

interface PropBuf {
  pos: number[];
  col: number[];
  glow: number[];
  idx: number[];
}

function newBuf(): PropBuf {
  return { pos: [], col: [], glow: [], idx: [] };
}

type V3 = [number, number, number];
interface Frame {
  x: number;
  y: number;
  z: number;
  a: number;
}

const colorMap = new Map<number, THREE.Color>();
function col(hex: number): THREE.Color {
  let c = colorMap.get(hex);
  if (!c) {
    c = new THREE.Color(hex);
    colorMap.set(hex, c);
  }
  return c;
}
function shade(hex: number, mul: number): THREE.Color {
  return col(hex).clone().multiplyScalar(mul);
}
function mixHex(a: number, b: number, t: number): THREE.Color {
  return col(a).clone().lerp(col(b), t);
}

function framePoint(f: Frame, lx: number, ly: number, lz: number): V3 {
  const c = Math.cos(f.a);
  const s = Math.sin(f.a);
  return [f.x - s * lx + c * lz, f.y + ly, f.z + c * lx + s * lz];
}

function pushVert(buf: PropBuf, x: number, y: number, z: number, c: THREE.Color, glow = 0): number {
  const i = buf.pos.length / 3;
  buf.pos.push(x, y, z);
  buf.col.push(c.r, c.g, c.b);
  buf.glow.push(glow);
  return i;
}

function pushTri(buf: PropBuf, a: V3, b: V3, c: V3, color: THREE.Color, glow = 0): void {
  const i0 = pushVert(buf, a[0], a[1], a[2], color, glow);
  const i1 = pushVert(buf, b[0], b[1], b[2], color, glow);
  const i2 = pushVert(buf, c[0], c[1], c[2], color, glow);
  buf.idx.push(i0, i1, i2);
}

function pushQuad(buf: PropBuf, a: V3, b: V3, c: V3, d: V3, color: THREE.Color, glow = 0): void {
  pushTri(buf, a, b, c, color, glow);
  pushTri(buf, a, c, d, color, glow);
}

function toColor(v: THREE.Color | number): THREE.Color {
  return typeof v === 'number' ? col(v) : v;
}

function pushBox(
  buf: PropBuf,
  cx: number,
  cy: number,
  cz: number,
  yaw: number,
  hx: number,
  hy: number,
  hz: number,
  top: THREE.Color | number,
  side: THREE.Color | number,
  glow = 0
): void {
  const topC = toColor(top);
  const sideC = toColor(side);
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  const ux: V3 = [-s, 0, c];
  const wz: V3 = [c, 0, s];
  const corner = (sx: number, sy: number, sz: number): V3 => [
    cx + ux[0] * sx * hx + wz[0] * sz * hz,
    cy + sy * hy,
    cz + ux[2] * sx * hx + wz[2] * sz * hz,
  ];
  const p000 = corner(-1, -1, -1);
  const p100 = corner(1, -1, -1);
  const p110 = corner(1, 1, -1);
  const p010 = corner(-1, 1, -1);
  const p001 = corner(-1, -1, 1);
  const p101 = corner(1, -1, 1);
  const p111 = corner(1, 1, 1);
  const p011 = corner(-1, 1, 1);
  pushQuad(buf, p010, p011, p111, p110, topC, glow);
  pushQuad(buf, p000, p001, p011, p010, sideC, glow);
  pushQuad(buf, p100, p101, p111, p110, sideC.clone().multiplyScalar(1.06), glow);
  pushQuad(buf, p000, p100, p110, p010, sideC.clone().multiplyScalar(0.82), glow);
  pushQuad(buf, p001, p101, p111, p011, sideC.clone().multiplyScalar(0.74), glow);
  pushQuad(buf, p000, p100, p101, p001, sideC.clone().multiplyScalar(0.88), glow);
}

function pushBoxF(
  buf: PropBuf,
  f: Frame,
  lx: number,
  ly: number,
  lz: number,
  hx: number,
  hy: number,
  hz: number,
  top: THREE.Color | number,
  side: THREE.Color | number,
  glow = 0
): void {
  const c = Math.cos(f.a);
  const s = Math.sin(f.a);
  const wx = f.x - s * lx + c * lz;
  const wz = f.z + c * lx + s * lz;
  pushBox(buf, wx, f.y + ly, wz, f.a, hx, hy, hz, top, side, glow);
}

function pushPrism(
  buf: PropBuf,
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  r0: number,
  r1: number,
  sides: number,
  bodyHex: number,
  topHex: number,
  seed: number,
  glow = 0
): void {
  const dx = bx - ax;
  const dy = by - ay;
  const dz = bz - az;
  const len = Math.hypot(dx, dy, dz) || 1;
  const tx = dx / len,
    ty = dy / len,
    tz = dz / len;
  const vertical = Math.abs(ty) > 0.92;
  let sx = vertical ? 1 : -tz;
  let sy = 0;
  let sz = vertical ? 0 : tx;
  const sl = Math.hypot(sx, sy, sz) || 1;
  sx /= sl;
  sz /= sl;
  const ux = ty * sz - tz * sy;
  const uy = tz * sx - tx * sz;
  const uz = tx * sy - ty * sx;
  const bodyA = col(bodyHex);
  const bodyB = bodyA.clone().multiplyScalar(0.78);
  const topC = col(topHex);
  const rings = 3;
  const ringPts: V3[][] = [];
  for (let k = 0; k <= rings; k++) {
    const t = k / rings;
    const cx = ax + dx * t;
    const cy = ay + dy * t;
    const cz = az + dz * t;
    const r = r0 + (r1 - r0) * t;
    const pts: V3[] = [];
    for (let s = 0; s < sides; s++) {
      const a = (s / sides) * Math.PI * 2 + seed;
      const lump = 1 + 0.09 * Math.sin(a * 3 + seed * 2.1 + k * 1.3) + 0.04 * Math.sin(a * 5 - seed + k);
      const rr = r * lump;
      pts.push([
        cx + sx * Math.cos(a) * rr + ux * Math.sin(a) * rr,
        cy + sy * Math.cos(a) * rr + uy * Math.sin(a) * rr,
        cz + sz * Math.cos(a) * rr + uz * Math.sin(a) * rr,
      ]);
    }
    ringPts.push(pts);
  }
  for (let k = 0; k < rings; k++) {
    for (let s = 0; s < sides; s++) {
      const s1 = (s + 1) % sides;
      const c = bodyA
        .clone()
        .lerp(bodyB, k / rings)
        .multiplyScalar(0.82 + 0.22 * Math.sin(s * 1.9 + seed * 3.1 + k));
      pushQuad(buf, ringPts[k]![s]!, ringPts[k]![s1]!, ringPts[k + 1]![s1]!, ringPts[k + 1]![s]!, c, glow);
    }
  }
  const topPts = ringPts[rings]!;
  for (let s = 0; s < sides; s++) {
    const s1 = (s + 1) % sides;
    const cc = topC.clone().multiplyScalar(0.9 + 0.16 * Math.sin(s * 2.3 + seed));
    pushTri(buf, topPts[s]!, topPts[s1]!, [bx, by + 0.05 * r1, bz], cc, glow);
  }
  if (r1 > 0.15) {
    const botPts = ringPts[0]!;
    for (let s = 0; s < sides; s++) {
      const s1 = (s + 1) % sides;
      pushTri(buf, botPts[s1]!, botPts[s]!, [ax, ay, az], bodyB, glow);
    }
  }
}

function pushRock(
  buf: PropBuf,
  cx: number,
  cy: number,
  cz: number,
  rx: number,
  ry: number,
  rz: number,
  seed: number,
  baseHex: number,
  topHex: number,
  glow = 0
): void {
  const sides = 7;
  const rings = 3;
  const base = col(baseHex);
  const top = col(topHex);
  const pts: V3[][] = [];
  for (let r = 0; r <= rings; r++) {
    const t = r / rings;
    const phi = t * Math.PI;
    const rr = Math.sin(phi);
    const yy = cy + Math.cos(phi) * ry;
    const row: V3[] = [];
    for (let s = 0; s < sides; s++) {
      const a = (s / sides) * Math.PI * 2 + r * 0.22 + seed;
      const lump = 1 + 0.16 * Math.sin(a * 3 + seed * 2.3 + r) + 0.08 * Math.sin(a * 5 - seed + r * 2.1);
      row.push([
        cx + Math.cos(a) * rx * rr * lump,
        yy + (r === 0 || r === rings ? 0.03 * ry * Math.sin(seed + s) : 0),
        cz + Math.sin(a) * rz * rr * lump,
      ]);
    }
    pts.push(row);
  }
  for (let r = 0; r < rings; r++) {
    for (let s = 0; s < sides; s++) {
      const s1 = (s + 1) % sides;
      const t = (r + 0.5) / rings;
      const c = base
        .clone()
        .lerp(top, Math.sin(t * Math.PI) * 0.72)
        .multiplyScalar(0.8 + 0.25 * Math.sin(s * 2.1 + seed + r));
      pushQuad(buf, pts[r]![s]!, pts[r]![s1]!, pts[r + 1]![s1]!, pts[r + 1]![s]!, c, glow);
    }
  }
}

function pushTube(
  buf: PropBuf,
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  radius: number,
  sides: number,
  colorHex: number,
  glow = 0
): void {
  const dx = bx - ax,
    dy = by - ay,
    dz = bz - az;
  const len = Math.hypot(dx, dy, dz) || 1;
  const tx = dx / len,
    ty = dy / len,
    tz = dz / len;
  let sx = 1,
    sy = 0,
    sz = 0;
  if (Math.abs(tx) > 0.9) {
    sx = 0;
    sz = 1;
  }
  let ux = ty * sz - tz * sy;
  let uy = tz * sx - tx * sz;
  let uz = tx * sy - ty * sx;
  const ul = Math.hypot(ux, uy, uz) || 1;
  ux /= ul;
  uy /= ul;
  uz /= ul;
  const vx = ty * uz - tz * uy;
  const vy = tz * ux - tx * uz;
  const vz = tx * uy - ty * ux;
  const base = col(colorHex);
  const ringA: V3[] = [];
  const ringB: V3[] = [];
  for (let s = 0; s < sides; s++) {
    const a = (s / sides) * Math.PI * 2;
    const ca = Math.cos(a) * radius;
    const sa = Math.sin(a) * radius;
    ringA.push([ax + ux * ca + vx * sa, ay + uy * ca + vy * sa, az + uz * ca + vz * sa]);
    ringB.push([bx + ux * ca + vx * sa, by + uy * ca + vy * sa, bz + uz * ca + vz * sa]);
  }
  for (let s = 0; s < sides; s++) {
    const s1 = (s + 1) % sides;
    const c = base.clone().multiplyScalar(0.78 + 0.24 * Math.sin(s * 1.7 + 1.3));
    pushQuad(buf, ringA[s]!, ringA[s1]!, ringB[s1]!, ringB[s]!, c, glow);
  }
}

function pushRing(
  buf: PropBuf,
  cx: number,
  cy: number,
  cz: number,
  radius: number,
  tubeR: number,
  colorHex: number,
  glow = 0,
  segs = 14,
  sides = 5
): void {
  const base = col(colorHex);
  const loops: V3[][] = [];
  for (let i = 0; i <= segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    const px = cx + Math.cos(a) * radius;
    const pz = cz + Math.sin(a) * radius;
    const ring: V3[] = [];
    for (let s = 0; s < sides; s++) {
      const b = (s / sides) * Math.PI * 2;
      ring.push([
        px + Math.cos(a) * Math.cos(b) * tubeR,
        cy + Math.sin(b) * tubeR,
        pz + Math.sin(a) * Math.cos(b) * tubeR,
      ]);
    }
    loops.push(ring);
  }
  for (let i = 0; i < segs; i++) {
    for (let s = 0; s < sides; s++) {
      const s1 = (s + 1) % sides;
      const c = base.clone().multiplyScalar(0.82 + 0.24 * Math.sin(i * 1.3 + s * 1.9));
      pushQuad(buf, loops[i]![s]!, loops[i]![s1]!, loops[i + 1]![s1]!, loops[i + 1]![s]!, c, glow);
    }
  }
}

function bufToGeometry(buf: PropBuf): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(buf.pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(buf.col, 3));
  geo.setAttribute('aGlow', new THREE.Float32BufferAttribute(buf.glow, 1));
  geo.setIndex(buf.idx);
  geo.computeVertexNormals();
  return geo;
}

// --- landmarks ---

function buildGate(buf: PropBuf): void {
  const g = FROST_LANDMARKS.gate;
  const f: Frame = { x: g.x, y: 0, z: g.z, a: g.angle };
  const stone = 0x76829c;
  const stoneDark = 0x56627c;
  const snow = 0xdbe6f4;
  const snowHi = 0xf0f5fd;
  for (const side of [-1, 1]) {
    let y = 0.1;
    for (let k = 0; k < 4; k++) {
      const hh = 0.32;
      const w = 0.48 - k * 0.028;
      pushBoxF(buf, f, side * 2.08, y + hh, 0, w, hh, w * 0.9, shade(stone, 1.08), shade(stoneDark, 0.95 + 0.08 * k));
      y += hh * 2;
    }
    pushBoxF(buf, f, side * 2.08, y + 0.11, 0, 0.54, 0.11, 0.5, col(snowHi), col(snow));
    pushBoxF(buf, f, side * 2.08, 0.1, 0, 0.68, 0.1, 0.62, shade(stone, 1.16), shade(stoneDark, 0.9));
  }
  // lintel
  pushBoxF(buf, f, 0, 2.92, 0, 2.72, 0.24, 0.48, shade(stone, 1.12), stoneDark);
  pushBoxF(buf, f, 0, 3.26, 0, 2.85, 0.1, 0.6, col(snowHi), col(snow));
  for (let k = -5; k <= 5; k++) {
    if (k === 0) continue;
    const h = 0.13 + 0.06 * Math.abs(Math.sin(k * 2.3));
    pushBoxF(buf, f, k * 0.36, 2.92, 0.5, 0.05, h, 0.03, col(0xffc466), col(0xe09a52), 1.15);
  }
  pushBoxF(buf, f, 0, 2.92, 0.5, 0.12, 0.2, 0.03, col(0xffd27a), col(0xffb45a), 1.3);
  const rnd = mulberry32(4411);
  for (let k = 0; k < 9; k++) {
    const lx = -2.3 + (k / 8) * 4.6;
    const len = 0.2 + rnd() * 0.35;
    const p0 = framePoint(f, lx, 2.68, 0.34);
    pushPrism(buf, p0[0], p0[1], p0[2], p0[0], p0[1] - len, p0[2], 0.055, 0.01, 5, 0xc6d8f0, 0xe6f0fc, k);
  }
  for (const side of [-1, 1]) {
    pushBoxF(buf, f, side * 3.05, 0.42, 0.1, 0.2, 0.42, 0.2, shade(stone, 1.1), stoneDark);
    pushBoxF(buf, f, side * 3.05, 0.95, 0.1, 0.24, 0.1, 0.24, col(0xffd27a), col(0xffb45a), 1.25);
    pushBoxF(buf, f, side * 3.05, 1.13, 0.1, 0.3, 0.07, 0.3, col(0xffe6b0), col(0xf2c47a), 0.8);
    pushBoxF(buf, f, side * 3.05, 0.04, 0.1, 0.34, 0.06, 0.34, shade(stone, 1.15), stoneDark);
  }
}

function buildEchoStone(buf: PropBuf): void {
  const e = FROST_ECHO;
  const f: Frame = { x: e.x, y: 0, z: e.z, a: e.angle };
  pushRock(buf, e.x, 0.18, e.z, 0.6, 0.3, 0.5, 2.2, 0x6c7892, 0x8b96b0);
  pushBoxF(buf, f, 0, 0.82, 0, 0.5, 0.68, 0.18, col(0x8e9ab2), col(0x5f6c88));
  pushBoxF(buf, f, 0, 1.52, -0.02, 0.56, 0.1, 0.2, col(0xe4eef8), col(0xc2d2e8));
  for (let k = 0; k < 5; k++) {
    const lx = -0.34 + k * 0.17;
    const h = 0.1 + 0.06 * Math.abs(Math.sin(k * 1.9 + 0.5));
    pushBoxF(buf, f, lx, 0.86 + 0.12 * Math.sin(k * 1.4), 0.19, 0.035, h, 0.02, col(0xa8d8ff), col(0x9cc8ff), 1.0);
  }
  pushBoxF(buf, f, 0, 1.16, 0.19, 0.12, 0.04, 0.02, col(0xb8e0ff), col(0x9cc8ff), 1.15);
}

function buildBasaltChunks(buf: PropBuf): void {
  const b = FROST_LANDMARKS.basalt;
  const rnd = mulberry32(2231);
  for (let k = 0; k < 7; k++) {
    const a = (k / 7) * Math.PI * 2 + 0.4;
    const rr = b.r * (1.06 + rnd() * 0.28);
    const x = b.x + Math.cos(a) * rr;
    const z = b.z + Math.sin(a) * rr;
    const h = 0.18 + rnd() * 0.34;
    const r = 0.24 + rnd() * 0.26;
    pushPrism(
      buf,
      x,
      0,
      z,
      x + (rnd() - 0.5) * 0.12,
      h,
      z + (rnd() - 0.5) * 0.12,
      r,
      r * 0.78,
      6,
      0x3d3442,
      0x6a565c,
      k * 1.7
    );
    pushPrism(
      buf,
      x + (rnd() - 0.5) * 0.05,
      h,
      z + (rnd() - 0.5) * 0.05,
      x,
      h + 0.06,
      z,
      r * 0.76,
      r * 0.6,
      6,
      0xdbe6f4,
      0xf0f5fd,
      k * 2.1
    );
    // warm seam glow
    pushBox(buf, x, h * 0.55, z, a, r * 0.72, 0.025, 0.025, col(0xffa050), col(0xff8a3c), 1.2);
  }
}

function buildShrine(buf: PropBuf): void {
  const s = FROST_LANDMARKS.shrine;
  const f: Frame = { x: s.x, y: 0, z: s.z, a: s.angle };
  const stone = 0x7a86a0;
  const stoneDark = 0x56627c;
  const stoneLight = 0x97a2b8;
  const snow = 0xdbe6f4;
  const snowHi = 0xf0f5fd;
  const roof = 0x4d5c84;
  const roofLight = 0x66769e;
  const copper = 0xc47a44;
  const copperLight = 0xeaa65e;
  // stepped platform
  pushBoxF(buf, f, 0, 0.13, 0, 2.02, 0.13, 1.65, shade(stoneLight, 1.05), stoneDark);
  pushBoxF(buf, f, 0, 0.38, 0, 1.68, 0.14, 1.34, shade(stone, 1.12), stoneDark);
  pushBoxF(buf, f, 0, 0.8, 0.6, 0.85, 0.18, 0.34, col(snowHi), col(snow));
  pushBoxF(buf, f, 0, 0.55, 1.0, 0.38, 0.09, 0.15, shade(stoneLight, 1.05), stoneDark);
  // four pillars
  for (const sx of [-1, 1]) {
    for (const sz of [-0.9, 0.9]) {
      pushBoxF(buf, f, sx * 1.24, 1.42, sz, 0.16, 0.9, 0.16, shade(stone, 1.15), stoneDark);
      pushBoxF(buf, f, sx * 1.24, 2.38, sz, 0.23, 0.08, 0.23, shade(stoneLight, 1.05), stoneDark);
    }
  }
  // roof: stacked flared slabs with a snow cap and finial
  const tiers: [number, number, number][] = [
    [0.42, 2.62, 2.12],
    [0.27, 2.92, 1.86],
    [0.22, 3.22, 1.46],
    [0.17, 3.52, 0.98],
  ];
  for (let k = 0; k < tiers.length; k++) {
    const [hy, cy, half] = tiers[k]!;
    pushBoxF(buf, f, 0, cy, 0, half, hy, half * 0.82, shade(roofLight, 1.0 + k * 0.05), shade(roof, 0.9 + k * 0.06));
    if (k < 2) pushBoxF(buf, f, 0, cy + hy + 0.04, 0, half * 0.94, 0.045, half * 0.78, col(snowHi), col(snow));
  }
  pushBoxF(buf, f, 0, 3.82, 0, 0.5, 0.09, 0.42, col(snowHi), col(snow));
  pushPrism(
    buf,
    ...framePoint(f, 0, 3.88, 0),
    ...framePoint(f, 0, 4.52, 0),
    0.13,
    0.02,
    6,
    0xe8b36a,
    0xffd27a,
    1.2,
    0.6
  );
  // hanging bronze bell under the front eave
  const bp = framePoint(f, 0, 2.46, 0.94);
  pushTube(buf, bp[0], bp[1] + 0.18, bp[2], bp[0], bp[1] - 0.1, bp[2], 0.035, 5, 0x8a7054);
  pushPrism(buf, bp[0], bp[1] - 0.1, bp[2], bp[0], bp[1] - 0.54, bp[2], 0.15, 0.32, 8, copper, copperLight, 2.1, 0.12);
  pushPrism(
    buf,
    bp[0],
    bp[1] - 0.54,
    bp[2],
    bp[0],
    bp[1] - 0.65,
    bp[2],
    0.32,
    0.35,
    8,
    0x9a6036,
    copperLight,
    3.2,
    0.12
  );
  pushPrism(buf, bp[0], bp[1] - 0.65, bp[2], bp[0], bp[1] - 0.79, bp[2], 0.055, 0.03, 5, 0x6c6c7c, 0x9a9aa8, 4.1);
  // stone lanterns flanking the steps
  for (const sx of [-1.35, 1.35]) {
    const lp = framePoint(f, sx, 0, 1.25);
    pushBox(buf, lp[0], 0.3, lp[2], f.a, 0.17, 0.3, 0.17, shade(stone, 1.15), stoneDark);
    pushBox(buf, lp[0], 0.68, lp[2], f.a, 0.21, 0.13, 0.21, col(0xffd27a), col(0xffb65e), 1.3);
    pushBox(buf, lp[0], 0.87, lp[2], f.a, 0.27, 0.075, 0.27, shade(stoneLight, 1.05), stoneDark);
    pushBox(buf, lp[0], 0.97, lp[2], f.a, 0.23, 0.05, 0.23, col(snowHi), col(snow));
  }
  // snow on the roof shoulders and lichen crust
  const rnd = mulberry32(6632);
  for (let k = 0; k < 5; k++) {
    const a = rnd() * Math.PI * 2;
    const rr = 0.6 + rnd() * 1.3;
    const p = framePoint(f, Math.cos(a) * rr, 0.28, Math.sin(a) * rr * 0.8);
    pushRock(buf, p[0], p[1], p[2], 0.3 + rnd() * 0.2, 0.16, 0.28, k * 1.9, 0xd88642, 0xf0b064);
  }
  // wooden flag poles at the sides of the shrine
  for (const sx of [-1, 1]) {
    const p0 = framePoint(f, sx * 4.1, 0, -0.35);
    pushPrism(buf, p0[0], 0, p0[2], p0[0], 2.75, p0[2], 0.11, 0.075, 6, 0x6b4d3c, 0x8d6a4d, sx * 2.2);
    pushPrism(buf, p0[0], 2.75, p0[2], p0[0], 2.92, p0[2], 0.13, 0.03, 6, 0xe4eef8, 0xf4f8ff, sx * 3.1);
  }
}

function bellsFrame(): Frame {
  const b = FROST_LANDMARKS.bells;
  return { x: b.x, y: 0, z: b.z, a: b.angle };
}

const BELL_LAYOUT: readonly { lx: number; height: number; size: number }[] = [
  { lx: -4.9, height: 2.65, size: 0.72 },
  { lx: -2.45, height: 2.95, size: 0.86 },
  { lx: 0.0, height: 3.25, size: 1.0 },
  { lx: 2.45, height: 2.95, size: 0.86 },
  { lx: 4.9, height: 2.65, size: 0.72 },
];

function buildBellsFrames(buf: PropBuf): void {
  const f = bellsFrame();
  const wood = 0x6b4d3c;
  const woodLight = 0x8d6a4d;
  const snow = 0xdbe6f4;
  const snowHi = 0xf0f5fd;
  const copper = 0xc47a44;
  const copperLight = 0xeaa65e;
  for (let k = 0; k < BELL_LAYOUT.length; k++) {
    const b = BELL_LAYOUT[k]!;
    const span = 1.05;
    for (const sx of [-1, 1]) {
      // leaning A-frame legs
      const baseL = framePoint(f, b.lx + sx * (span + 0.28), 0, 0);
      const topL = framePoint(f, b.lx + sx * 0.22, b.height - 0.1, 0);
      pushPrism(buf, baseL[0], 0, baseL[2], topL[0], topL[1], topL[2], 0.13, 0.1, 6, wood, woodLight, k * 2.1 + sx);
      const baseB = framePoint(f, b.lx + sx * (span + 0.28), 0, -0.7);
      const topB = framePoint(f, b.lx + sx * 0.22, b.height - 0.35, 0);
      pushPrism(
        buf,
        baseB[0],
        0,
        baseB[2],
        topB[0],
        topB[1],
        topB[2],
        0.09,
        0.075,
        5,
        0x5a4034,
        woodLight,
        k * 3.1 + sx
      );
      // snow foot
      pushRock(buf, baseL[0], 0.06, baseL[2], 0.32, 0.12, 0.32, k + sx, snow, snowHi);
    }
    // crossbeam
    const c0 = framePoint(f, b.lx - span - 0.35, b.height, 0);
    const c1 = framePoint(f, b.lx + span + 0.35, b.height, 0);
    pushPrism(buf, c0[0], c0[1], c0[2], c1[0], c1[1], c1[2], 0.13, 0.13, 6, wood, woodLight, k * 1.7);
    pushBox(
      buf,
      (c0[0] + c1[0]) * 0.5,
      c0[1] + 0.13,
      (c0[2] + c1[2]) * 0.5,
      f.a,
      span + 0.42,
      0.05,
      0.15,
      col(snowHi),
      col(snow)
    );
    // bell hanger rope (the bell itself is instanced and animated)
    const pivot = framePoint(f, b.lx, b.height - 0.1, 0);
    pushTube(buf, pivot[0], b.height - 0.1, pivot[2], pivot[0], b.height - 0.34, pivot[2], 0.035, 5, 0x8a7054);
    void copper;
    void copperLight;
  }
  // connecting end poles with flags
  for (const sx of [-1, 1]) {
    const p0 = framePoint(f, sx * 6.2, 0, -0.5);
    pushPrism(buf, p0[0], 0, p0[2], p0[0], 3.15, p0[2], 0.13, 0.085, 6, wood, woodLight, sx * 4.2);
    pushPrism(buf, p0[0], 3.15, p0[2], p0[0], 3.34, p0[2], 0.15, 0.03, 6, snowHi, snowHi, sx * 5.1);
  }
}

function buildWaterfallCliff(buf: PropBuf, quality: 'high' | 'low'): void {
  const w = FROST_LANDMARKS.waterfall;
  const f: Frame = { x: w.x, y: 0, z: w.z, a: w.angle };
  const rnd = mulberry32(8851);
  const rock = 0x5f6e96;
  const rockDark = 0x43517a;
  const rockLight = 0x8090b4;
  const snow = 0xdbe6f4;
  const snowHi = 0xf2f6fd;
  // huge cliff wall behind the fall, jagged shoulders
  for (let k = 0; k < 11; k++) {
    const lx = -9.2 + k * (18.4 / 10);
    const h = w.height * (0.66 + 0.24 * Math.sin(k * 1.27 + 0.5) + 0.09 * rnd());
    const z = -2.4 - rnd() * 1.1;
    const p = framePoint(f, lx, 0, z);
    pushPrism(
      buf,
      p[0],
      -5.5,
      p[2],
      p[0] + (rnd() - 0.5) * 1.2,
      h,
      p[2],
      2.1 + rnd() * 0.6,
      1.1 + rnd() * 0.42,
      7,
      rockDark,
      rock,
      k * 1.3
    );
    const capP = framePoint(f, lx, h, z);
    pushRock(buf, capP[0], capP[1] + 0.1, capP[2], 1.7, 0.5, 1.4, k * 2.1, snow, snowHi);
  }
  for (const sx of [-1, 1]) {
    const p = framePoint(f, sx * (w.width * 0.5 + 2.7), 0, -0.6);
    pushPrism(buf, p[0], -5.5, p[2], p[0] + sx * 0.4, w.height * 0.44, p[2], 2.9, 1.2, 7, rock, rockLight, sx * 2.2);
    pushRock(buf, p[0] + sx * 0.4, w.height * 0.44 + 0.2, p[2], 2.3, 0.65, 1.9, sx * 3.4, snow, snowHi);
    // icicle teeth along the cliff shoulders
    for (let k = 0; k < 4; k++) {
      const q = framePoint(f, sx * (w.width * 0.5 + 0.5 + k * 0.6), w.height * (0.34 - k * 0.03), 0.4);
      pushPrism(
        buf,
        q[0],
        q[1],
        q[2],
        q[0],
        q[1] - (1.4 + rnd() * 1.4),
        q[2],
        0.28,
        0.02,
        5,
        0x9fb6da,
        0xd2e2f6,
        k + sx
      );
    }
  }
  // frozen icicle columns cascading over the cliff face
  const columnCount = quality === 'high' ? 11 : 6;
  for (let k = 0; k < columnCount; k++) {
    const t = k / (columnCount - 1);
    const xNorm = t * 2 - 1;
    const lx = xNorm * (w.width * 0.5 - 0.35);
    const colH = w.height * (0.62 + 0.2 * Math.sin(xNorm * 2.4 + k * 0.5) + rnd() * 0.08);
    const rad = 0.42 + 0.24 * (1 - Math.abs(xNorm) * 0.55) + rnd() * 0.1;
    const zBase = 1.05 + 0.35 * Math.cos(xNorm * 1.4) + (rnd() - 0.5) * 0.2;
    // stacked segments from icy blue base to frosted lip
    const segs = 3;
    for (let s = 0; s < segs; s++) {
      const y0 = (colH * s) / segs;
      const y1 = (colH * (s + 1)) / segs;
      const rr0 = rad * (1.06 - 0.12 * s);
      const rr1 = rad * (0.98 - 0.12 * s);
      const pA = framePoint(f, lx + (rnd() - 0.5) * 0.08, 0, zBase - 0.06 * s);
      const pB = framePoint(f, lx + (rnd() - 0.5) * 0.08, 0, zBase - 0.06 * s);
      const c0 = s === 0 ? 0x6a8ec4 : s === 1 ? 0x93b4de : 0xc2d8f2;
      const c1 = s === 0 ? 0x86a8d6 : s === 1 ? 0xb4cdea : 0xe2eefc;
      pushPrism(buf, pA[0], y0 - 0.15, pA[2], pB[0], y1, pB[2], rr0, rr1, 7, c0, c1, k * 1.7 + s * 0.6);
    }
    // icicle tip hanging at the foot
    const tipP = framePoint(f, lx, 0, zBase);
    const tipLen = 0.35 + rnd() * 0.55;
    pushPrism(
      buf,
      tipP[0],
      0.28,
      tipP[2],
      tipP[0],
      -0.15 - tipLen * 0.25,
      tipP[2],
      rad * 0.76,
      0.08,
      6,
      0x6f92c8,
      0x9cbae0,
      k * 2.3
    );
    // snow crown on top of the column
    pushRock(buf, tipP[0], colH + 0.04, tipP[2], rad * 0.7, 0.16, rad * 0.58, k * 1.9, 0xc8d8ee, 0xe8f2fc);
  }
  // ice cornice along the cliff lip
  for (let k = 0; k < 6; k++) {
    const p = framePoint(
      f,
      -w.width * 0.5 + 0.6 + k * ((w.width - 1.2) / 5),
      w.height * 0.76,
      0.85 + (rnd() - 0.5) * 0.35
    );
    pushRock(buf, p[0], p[1] + 0.12, p[2], 0.95, 0.26, 0.62, k * 2.7, 0xc6d6ee, 0xe4eefc);
  }
  // snow boulders at the base of the cliff
  for (let k = 0; k < 6; k++) {
    const p = framePoint(f, -6 + k * 2.4, 0, -0.6 + (rnd() - 0.5) * 0.8);
    pushRock(buf, p[0], 0.15, p[2], 1.1 + rnd() * 0.5, 0.45 + rnd() * 0.25, 0.9, k * 2.3, snow, snowHi);
  }
  // posts flanking the fall
  for (const sx of [-1, 1]) {
    const p0 = framePoint(f, sx * (w.width * 0.5 + 2.0), 0, 1.3);
    pushPrism(buf, p0[0], 0, p0[2], p0[0], 3.9, p0[2], 0.15, 0.1, 6, 0x6b4d3c, 0x8d6a4d, sx * 4.4);
    pushPrism(buf, p0[0], 3.9, p0[2], p0[0], 4.12, p0[2], 0.17, 0.03, 6, snowHi, snowHi, sx * 2.4);
  }
}

function buildPalace(buf: PropBuf, quality: 'high' | 'low'): void {
  const p = FROST_LANDMARKS.palace;
  const f: Frame = { x: p.x, y: 0, z: p.z, a: p.angle };
  const ice = 0x9abae6;
  const iceLight = 0xcfe0f8;
  const icePale = 0xecf3fe;
  const iceDeep = 0x5377b2;
  const snow = 0xc6d8ef;
  const snowHi = 0xeaf3fe;
  const windowGlow = 0xffd27a;
  const windowCool = 0xa8e2ff;
  const rnd = mulberry32(7711);

  // foundation and approach
  pushBoxF(buf, f, 0, 0.25, 0, 8.2, 0.25, 4.8, shade(ice, 0.95), shade(iceDeep, 0.86));
  pushBoxF(buf, f, 0, 0.85, 0, 7.4, 0.38, 4.2, shade(iceLight, 0.98), shade(ice, 0.86));
  pushBoxF(buf, f, 0, 1.36, 0, 6.6, 0.16, 3.6, shade(ice, 1.12), shade(iceDeep, 0.95));
  // glowing doorway at the foot of the central tower
  pushBoxF(buf, f, 0, 2.1, 4.0, 0.72, 0.85, 0.12, col(0xffd27a), col(0xffb050), 1.2);
  pushBoxF(buf, f, 0, 2.98, 4.05, 0.95, 0.12, 0.16, col(icePale), col(iceLight));
  // stairs descending toward the court
  for (let k = 0; k < 3; k++) {
    pushBoxF(buf, f, 0, 0.36 - k * 0.12, 4.5 + k * 0.55, 2.2, 0.14, 0.35, shade(iceLight, 1.0), shade(iceDeep, 0.95));
    pushBoxF(buf, f, 0, 0.5 - k * 0.12, 4.5 + k * 0.55, 2.26, 0.04, 0.1, col(snowHi), col(snow));
  }

  const tower = (
    lx: number,
    lz: number,
    baseY: number,
    height: number,
    r0: number,
    r1: number,
    seed: number,
    spired: boolean
  ): void => {
    const steps = height > 13 ? 4 : 3;
    let y = baseY;
    for (let s = 0; s < steps; s++) {
      const segH = (height / steps) * (1.0 + 0.06 * s);
      const rr0 = r0 + (r1 - r0) * (s / steps);
      const rr1 = r0 + (r1 - r0) * ((s + 1) / steps);
      const p0 = framePoint(f, lx, y, lz);
      const p1 = framePoint(f, lx + (rnd() - 0.5) * 0.1, y + segH, lz + (rnd() - 0.5) * 0.1);
      pushPrism(
        buf,
        p0[0],
        p0[1],
        p0[2],
        p1[0],
        p1[1],
        p1[2],
        rr0,
        rr1,
        8,
        s % 2 === 0 ? ice : iceDeep,
        iceLight,
        seed + s
      );
      // ice collar
      if (s > 0) {
        const cp = framePoint(f, lx, y, lz);
        pushBox(buf, cp[0], cp[1], cp[2], f.a, rr0 * 1.16, 0.2, rr0 * 1.16, col(snowHi), col(snow));
      }
      y += segH;
    }
    // glowing window slits around the shaft
    const winCount = 6;
    const winRows = height > 13 ? 4 : 3;
    for (let row = 0; row < winRows; row++) {
      const wy = baseY + height * (0.28 + 0.52 * (row / Math.max(1, winRows - 1)));
      const rr = r0 + (r1 - r0) * ((wy - baseY) / height) + 0.03;
      for (let k = 0; k < winCount; k++) {
        if ((k + row + seed) % 2 === 0 && r0 < 1.3) continue;
        const a = (k / winCount) * Math.PI * 2 + row * 0.35 + seed;
        const wx = lx + Math.cos(a) * rr;
        const wz = lz + Math.sin(a) * rr;
        const wp = framePoint(f, wx, wy, wz);
        const cool = (k + row + seed) % 3 === 0;
        const cc = col(cool ? windowCool : windowGlow);
        pushBoxF(buf, f, wx, wy, wz, 0.13, 0.58, 0.07, cc, cc, cool ? 1.15 : 1.5);
      }
    }
    // crown of icicles and snow
    const topP = framePoint(f, lx, y, lz);
    pushRock(buf, topP[0], topP[1] + 0.1, topP[2], r1 * 1.35, 0.35, r1 * 1.35, seed * 1.7, snow, snowHi);
    if (spired) {
      const spTop = framePoint(f, lx, y + (height > 13 ? 5.4 : 4.0), lz);
      pushPrism(
        buf,
        topP[0],
        topP[1] + 0.2,
        topP[2],
        spTop[0],
        spTop[1],
        spTop[2],
        r1 * 1.1,
        0.06,
        6,
        iceLight,
        icePale,
        seed + 4.2,
        0.12
      );
      for (let k = 0; k < 4; k++) {
        if (quality === 'low' && k > 1) break;
        const a = k * 1.57 + seed;
        const q0 = framePoint(f, lx + Math.cos(a) * r1 * 1.2, y + 0.2, lz + Math.sin(a) * r1 * 1.2);
        const q1 = framePoint(f, lx + Math.cos(a) * r1 * 0.9, y + 1.5 + r1 * 0.4, lz + Math.sin(a) * r1 * 0.9);
        pushPrism(buf, q0[0], q0[1], q0[2], q1[0], q1[1], q1[2], r1 * 0.28, 0.02, 5, iceLight, icePale, seed + k, 0.1);
      }
    }
  };

  // central spire tower
  tower(0, -1.4, 1.4, 16.5, 2.35, 1.15, 1.3, true);
  // flanking towers
  tower(-6.4, -1.0, 1.1, 10.5, 1.35, 0.85, 2.7, true);
  tower(6.4, -1.0, 1.1, 11.5, 1.35, 0.85, 4.1, true);
  tower(-3.6, -2.4, 1.25, 13.0, 1.55, 0.88, 5.3, true);
  tower(3.6, -2.4, 1.25, 14.2, 1.55, 0.88, 6.4, true);
  if (quality === 'high') {
    tower(-8.6, -2.8, 0.8, 7.5, 1.05, 0.7, 7.9, true);
    tower(8.6, -2.8, 0.8, 8.2, 1.05, 0.7, 8.6, true);
  }
  // flying ice bridges between towers
  for (const spec of [
    [-5.0, 8.7, -1.7, 3.6, 0.22],
    [5.0, 9.2, -1.7, 3.6, 0.22],
    [-2.2, 11.8, -2.0, 2.6, 0.18],
    [2.2, 12.4, -2.0, 2.6, 0.18],
  ] as const) {
    const [lx, ly, lz, hx, hy] = spec;
    pushBoxF(buf, f, lx, ly, lz, hx, hy, 0.35, col(icePale), col(ice), 0.08);
    pushBoxF(buf, f, lx, ly + 0.26, lz, hx * 0.94, 0.06, 0.3, col(snowHi), col(snow));
  }
  // ice crystal garden at the base
  const crystalCount = quality === 'high' ? 12 : 6;
  for (let k = 0; k < crystalCount; k++) {
    const sx = k % 2 === 0 ? -1 : 1;
    const lx = sx * (3.0 + (k % 5) * 1.3 + rnd() * 0.5);
    const lz = 1.6 + rnd() * 2.2;
    const h = 1.2 + rnd() * 2.2;
    const p0 = framePoint(f, lx, 0, lz);
    const p1 = framePoint(f, lx + (rnd() - 0.5) * 0.5, h, lz + (rnd() - 0.5) * 0.5);
    pushPrism(
      buf,
      p0[0],
      p0[1],
      p0[2],
      p1[0],
      p1[1],
      p1[2],
      0.26 + rnd() * 0.14,
      0.02,
      6,
      iceLight,
      icePale,
      k * 2.3,
      0.14
    );
  }
}

function buildBridgePosts(buf: PropBuf): void {
  const wood = 0x6b4d3c;
  const woodLight = 0x8d6a4d;
  const rope = 0x9a7e5e;
  const snowHi = 0xeef4fc;
  const snow = 0xd0dcee;
  for (const b of FROST_BRIDGES) {
    const ends = [
      { x: b.startX - b.dirX * 0.35, z: b.startZ - b.dirZ * 0.35 },
      { x: b.endX + b.dirX * 0.35, z: b.endZ + b.dirZ * 0.35 },
    ];
    for (const side of [-1, 1]) {
      const pA = {
        x: ends[0]!.x + b.nx * side * (BRIDGE_WIDTH * 0.5 + 0.34),
        z: ends[0]!.z + b.nz * side * (BRIDGE_WIDTH * 0.5 + 0.34),
      };
      const pB = {
        x: ends[1]!.x + b.nx * side * (BRIDGE_WIDTH * 0.5 + 0.34),
        z: ends[1]!.z + b.nz * side * (BRIDGE_WIDTH * 0.5 + 0.34),
      };
      const h = 1.42;
      const yaw = Math.atan2(b.dirZ, b.dirX);
      pushPrism(
        buf,
        pA.x,
        0,
        pA.z,
        pA.x + side * b.nx * 0.1,
        h,
        pA.z + side * b.nz * 0.1,
        0.15,
        0.115,
        6,
        wood,
        woodLight,
        b.index + side
      );
      pushPrism(
        buf,
        pB.x,
        0,
        pB.z,
        pB.x + side * b.nx * 0.1,
        h,
        pB.z + side * b.nz * 0.1,
        0.15,
        0.115,
        6,
        wood,
        woodLight,
        b.index + side + 2.3
      );
      pushRock(buf, pA.x, h + 0.04, pA.z, 0.18, 0.08, 0.18, b.index + side, snow, snowHi);
      pushRock(buf, pB.x, h + 0.04, pB.z, 0.18, 0.08, 0.18, b.index + side + 1, snow, snowHi);
      // sagging side rope
      const segs = 9;
      let prevX = pA.x + side * b.nx * 0.1;
      let prevZ = pA.z + side * b.nz * 0.1;
      let prevY = h - 0.12;
      for (let k = 1; k <= segs; k++) {
        const t = k / segs;
        const sag = Math.sin(t * Math.PI) * 0.45;
        const x = pA.x + (pB.x - pA.x) * t + side * b.nx * 0.1;
        const z = pA.z + (pB.z - pA.z) * t + side * b.nz * 0.1;
        const y = h - 0.12 - sag;
        pushTube(buf, prevX, prevY, prevZ, x, y, z, 0.026, 4, rope);
        prevX = x;
        prevY = y;
        prevZ = z;
      }
      void yaw;
    }
  }
}

function appendScaled(dst: PropBuf, src: PropBuf, cx: number, cz: number, sx: number, sy: number): void {
  const base = dst.pos.length / 3;
  for (let i = 0; i < src.pos.length; i += 3) {
    dst.pos.push(cx + (src.pos[i]! - cx) * sx, src.pos[i + 1]! * sy, cz + (src.pos[i + 2]! - cz) * sx);
  }
  for (let i = 0; i < src.col.length; i++) dst.col.push(src.col[i]!);
  for (let i = 0; i < src.glow.length; i++) dst.glow.push(src.glow[i]!);
  for (let i = 0; i < src.idx.length; i++) dst.idx.push(src.idx[i]! + base);
}

function buildArenaLanterns(buf: PropBuf): void {
  const wood = 0x6b4d3c;
  const woodLight = 0x8d6a4d;
  const snowHi = 0xe8f1fc;
  for (const def of FROST_ISLET_DEFS) {
    const placed: { x: number; z: number }[] = [];
    for (let k = 0; k < 24 && placed.length < 2; k++) {
      const a = def.phase * 1.7 + k * 2.63;
      const rad = def.clearRadius + (def.index === 0 ? 2.9 : def.index === 4 ? 3.2 : 3.0);
      const x = def.x + Math.cos(a) * rad;
      const z = def.z + Math.sin(a) * rad;
      if (!insideIslet(def.index, x, z, 1.4)) continue;
      if (pathDistanceAt(def.index, x, z) < PATH_WIDTH * 0.5 + 1.1) continue;
      let ok = true;
      for (const r of FROST_ROCKS) if (r.islet === def.index && Math.hypot(x - r.x, z - r.z) < r.r + 1.0) ok = false;
      for (const c of FROST_LANDMARK_COLLIDERS)
        if (c.islet === def.index && Math.hypot(x - c.x, z - c.z) < c.r + 1.0) ok = false;
      for (const p of placed) if (Math.hypot(x - p.x, z - p.z) < 3.5) ok = false;
      if (def.index === 0 && Math.hypot(x - FROST_SNOWMAN.x, z - FROST_SNOWMAN.z) < 2.2) ok = false;
      if (!ok) continue;
      placed.push({ x, z });
      // low ice-and-wood lamp post with a glowing amber lamp
      pushPrism(buf, x, 0, z, x, 1.25, z, 0.13, 0.085, 6, wood, woodLight, k * 1.3 + def.index);
      pushBox(buf, x, 1.36, z, a, 0.27, 0.05, 0.27, col(0x6e8ab8), col(0x4e689a));
      pushBox(buf, x, 1.56, z, a, 0.18, 0.15, 0.18, col(0xffd27a), col(0xffb050), 1.45);
      pushBox(buf, x, 1.74, z, a, 0.24, 0.04, 0.24, col(snowHi), col(0xc2d4ea));
      pushPrism(buf, x, 1.78, z, x, 1.94, z, 0.12, 0.02, 5, 0x8ea6d0, 0xc4d8ee, k * 2.1);
    }
  }
}

function buildRocks(buf: PropBuf, quality: 'high' | 'low'): void {
  const rnd = mulberry32(3389);
  for (const r of FROST_ROCKS) {
    const h = r.r * (0.88 + rnd() * 0.18);
    pushRock(buf, r.x, h * 0.52, r.z, r.r * 1.02, h, r.r * 0.92, r.x * 0.13 + r.z, 0x5e6c92, 0x8b99b8);
    // snow cap
    pushRock(
      buf,
      r.x + (rnd() - 0.5) * 0.25,
      h * 1.03,
      r.z + (rnd() - 0.5) * 0.25,
      r.r * 0.82,
      h * 0.3,
      r.r * 0.76,
      r.z * 0.11,
      0xd6e2f2,
      0xf0f5fd
    );
    // orange lichen patch on the base
    const la = rnd() * Math.PI * 2;
    pushRock(
      buf,
      r.x + Math.cos(la) * r.r * 0.75,
      0.12,
      r.z + Math.sin(la) * r.r * 0.75,
      r.r * 0.36,
      0.08,
      r.r * 0.3,
      la,
      0xd88642,
      0xf2b05e
    );
    if (quality === 'high') {
      for (let k = 0; k < 3; k++) {
        const a = rnd() * Math.PI * 2;
        pushPrism(
          buf,
          r.x + Math.cos(a) * r.r * 0.8,
          0.1,
          r.z + Math.sin(a) * r.r * 0.8,
          r.x + Math.cos(a) * r.r * 0.82,
          0.55 + rnd() * 0.25,
          r.z + Math.sin(a) * r.r * 0.82,
          0.09,
          0.02,
          5,
          0xb8d0ee,
          0xe4eefc,
          k + r.x
        );
      }
    }
  }
}

function buildRimChunks(buf: PropBuf, def: FrostIsletDef, quality: 'high' | 'low'): void {
  const rnd = mulberry32(6200 + def.index * 131);
  const count = quality === 'high' ? 26 : 12;
  const snow = 0xcdd9ec;
  const snowHi = 0xe8f0fc;
  const ice = 0x8ea6d0;
  const iceHi = 0xb8cce8;
  const bridgeHeads = FROST_BRIDGES.filter((b) => b.from === def.index || b.to === def.index).map((b) =>
    b.from === def.index ? { x: b.startX, z: b.startZ } : { x: b.endX, z: b.endZ }
  );
  const landmarks: { x: number; z: number }[] = [];
  if (def.index === 0) landmarks.push(FROST_LANDMARKS.gate);
  if (def.index === 1) landmarks.push(FROST_LANDMARKS.shrine);
  if (def.index === 2) landmarks.push(FROST_LANDMARKS.bells);
  if (def.index === 3) landmarks.push(FROST_LANDMARKS.waterfall);
  if (def.index === 4) landmarks.push(FROST_LANDMARKS.palace);
  const placed: { x: number; z: number; r: number }[] = [];
  for (let k = 0; k < count; k++) {
    const a = (k / count) * Math.PI * 2 + (rnd() - 0.5) * 0.12;
    const R = boundaryRadius(def.index, a) + 0.12 + rnd() * 0.42;
    const x = def.x + Math.cos(a) * R;
    const z = def.z + Math.sin(a) * R;
    let skip = false;
    for (const h of bridgeHeads) if (Math.hypot(x - h.x, z - h.z) < 2.3) skip = true;
    for (const lm of landmarks) if (Math.hypot(x - lm.x, z - lm.z) < 4.2) skip = true;
    for (const p of placed) if (Math.hypot(x - p.x, z - p.z) < p.r + 0.5) skip = true;
    if (skip) continue;
    const front = Math.sin(a) > -0.22;
    const r = front ? 0.28 + rnd() * 0.34 : 0.42 + rnd() * 0.55;
    placed.push({ x, z, r });
    if (front) {
      // low snow drifts and small ice shards on the camera side
      const h = 0.18 + rnd() * 0.28;
      pushRock(buf, x, h * 0.5, z, r * 1.5, h, r * 1.2, k * 1.7, snow, snowHi);
      if (rnd() < 0.45) {
        pushPrism(
          buf,
          x + (rnd() - 0.5) * 0.2,
          h * 0.6,
          z + (rnd() - 0.5) * 0.2,
          x,
          h + 0.28 + rnd() * 0.16,
          z,
          0.13,
          0.02,
          5,
          ice,
          iceHi,
          k * 2.3
        );
      }
    } else {
      const h = 0.55 + rnd() * 0.95;
      pushRock(buf, x, h * 0.45, z, r, h, r * 0.85, k * 1.9, ice, snowHi);
      // ice crystal cluster on the back rim
      const spikes = quality === 'high' ? 3 : 2;
      for (let s = 0; s < spikes; s++) {
        const ox = (rnd() - 0.5) * r * 0.9;
        const oz = (rnd() - 0.5) * r * 0.9;
        const sh = 0.7 + rnd() * 1.25;
        const lean = (rnd() - 0.5) * 0.26;
        pushPrism(
          buf,
          x + ox,
          h * 0.4,
          z + oz,
          x + ox + lean,
          h * 0.4 + sh,
          z + oz + lean * 0.5,
          0.19 + rnd() * 0.1,
          0.02,
          6,
          ice,
          iceHi,
          k + s * 1.8 + 0.2
        );
      }
    }
  }
}

// --- flags ---

interface FlagString {
  ax: number;
  ay: number;
  az: number;
  bx: number;
  by: number;
  bz: number;
  sag: number;
  count: number;
  islet: number;
  seed: number;
}

function buildFlagStringDefs(): FlagString[] {
  const out: FlagString[] = [];
  const add = (a: V3, b: V3, sag: number, count: number, islet: number, seed: number): void => {
    out.push({ ax: a[0], ay: a[1], az: a[2], bx: b[0], by: b[1], bz: b[2], sag, count, islet, seed });
  };
  // islet 0: strings from the gate pillars to outer poles
  {
    const g = FROST_LANDMARKS.gate;
    const f: Frame = { x: g.x, y: 0, z: g.z, a: g.angle };
    for (const sx of [-1, 1]) {
      add(framePoint(f, sx * 2.1, 2.98, 0.1), framePoint(f, sx * 4.9, 2.65, -0.5), 0.4, 7, 0, sx + 3);
    }
  }
  // islet 1: strings from the shrine eaves to side poles
  {
    const s = FROST_LANDMARKS.shrine;
    const f: Frame = { x: s.x, y: 0, z: s.z, a: s.angle };
    add(framePoint(f, -1.9, 2.92, 0.2), framePoint(f, -4.1, 2.62, -0.3), 0.36, 6, 1, 11);
    add(framePoint(f, 1.9, 2.92, 0.2), framePoint(f, 4.1, 2.62, -0.3), 0.36, 6, 1, 12);
    add(framePoint(f, 0, 3.62, 0.1), framePoint(f, 0, 2.78, -2.3), 0.28, 6, 1, 13);
  }
  // islet 2: a line of flags between the bell-frame end poles
  {
    const bf = bellsFrame();
    add(framePoint(bf, -6.2, 2.95, -0.5), framePoint(bf, 6.2, 2.95, -0.5), 0.52, 19, 2, 21);
  }
  // islet 3: flags strung beside the frozen waterfall
  {
    const w = FROST_LANDMARKS.waterfall;
    const f: Frame = { x: w.x, y: 0, z: w.z, a: w.angle };
    add(
      framePoint(f, -(w.width * 0.5 + 2.0), 3.05, 1.3),
      framePoint(f, w.width * 0.5 + 2.0, 3.05, 1.3),
      0.55,
      19,
      3,
      31
    );
  }
  // islet 4: festival strings across the palace forecourt
  {
    const p = FROST_LANDMARKS.palace;
    const f: Frame = { x: p.x, y: 0, z: p.z, a: p.angle };
    for (const sx of [-1, 1]) {
      add(framePoint(f, sx * 1.55, 3.05, 0.7), framePoint(f, sx * 4.8, 2.55, 0.8), 0.36, 7, 4, 41 + sx);
      add(framePoint(f, sx * 2.75, 2.5, -0.4), framePoint(f, sx * 4.8, 2.55, 0.8), 0.3, 5, 4, 47 + sx);
    }
  }
  return out;
}

const FLAG_STRINGS = buildFlagStringDefs();

function buildFlagRopes(buf: PropBuf): void {
  for (const s of FLAG_STRINGS) {
    const segs = 10;
    let prev: V3 = [s.ax, s.ay, s.az];
    for (let k = 1; k <= segs; k++) {
      const t = k / segs;
      const p: V3 = [
        s.ax + (s.bx - s.ax) * t,
        s.ay + (s.by - s.ay) * t - Math.sin(t * Math.PI) * s.sag,
        s.az + (s.bz - s.az) * t,
      ];
      pushTube(buf, prev[0], prev[1], prev[2], p[0], p[1], p[2], 0.024, 4, 0x8a7054);
      prev = p;
    }
  }
  // flag poles for strings without their own posts
  {
    const g = FROST_LANDMARKS.gate;
    const f: Frame = { x: g.x, y: 0, z: g.z, a: g.angle };
    for (const sx of [-1, 1]) {
      const p0 = framePoint(f, sx * 4.9, 0, -0.5);
      pushPrism(buf, p0[0], 0, p0[2], p0[0], 2.65, p0[2], 0.12, 0.08, 6, 0x6b4d3c, 0x8d6a4d, sx * 2.7);
      pushPrism(buf, p0[0], 2.65, p0[2], p0[0], 2.82, p0[2], 0.14, 0.03, 6, 0xeef4fc, 0xf4f8ff, sx * 3.7);
    }
    const s = FROST_LANDMARKS.shrine;
    const sf: Frame = { x: s.x, y: 0, z: s.z, a: s.angle };
    const p0 = framePoint(sf, 0, 0, -2.3);
    pushPrism(buf, p0[0], 0, p0[2], p0[0], 2.78, p0[2], 0.11, 0.075, 6, 0x6b4d3c, 0x8d6a4d, 5.1);
    pushPrism(buf, p0[0], 2.78, p0[2], p0[0], 2.95, p0[2], 0.13, 0.03, 6, 0xeef4fc, 0xf4f8ff, 6.2);
    const p = FROST_LANDMARKS.palace;
    const pf: Frame = { x: p.x, y: 0, z: p.z, a: p.angle };
    for (const sx of [-1, 1]) {
      const q = framePoint(pf, sx * 4.8, 0, 0.8);
      pushPrism(buf, q[0], 0, q[2], q[0], 2.55, q[2], 0.1, 0.07, 6, 0x6b4d3c, 0x8d6a4d, sx * 3.3);
      pushPrism(buf, q[0], 2.55, q[2], q[0], 2.72, q[2], 0.12, 0.03, 6, 0xeef4fc, 0xf4f8ff, sx * 4.3);
    }
  }
}

function createFlagsMesh(): THREE.Mesh {
  const pos: number[] = [];
  const right: number[] = [];
  const down: number[] = [];
  const normal: number[] = [];
  const corner: number[] = [];
  const color: number[] = [];
  const seed: number[] = [];
  const islet: number[] = [];
  const idx: number[] = [];
  const palette = [0xc24a2c, 0xf0a030, 0xffc65a, 0xf4e1c0, 0xc24a2c, 0x3d9694, 0xf0a030, 0xffc65a];
  let v = 0;
  let fsIdx = 0;
  for (const s of FLAG_STRINGS) {
    const segs = 16;
    const pts: V3[] = [];
    for (let k = 0; k <= segs; k++) {
      const t = k / segs;
      pts.push([
        s.ax + (s.bx - s.ax) * t,
        s.ay + (s.by - s.ay) * t - Math.sin(t * Math.PI) * s.sag,
        s.az + (s.bz - s.az) * t,
      ]);
    }
    for (let f = 0; f < s.count; f++) {
      const t = (f + 0.75) / (s.count + 0.5);
      const p = [
        s.ax + (s.bx - s.ax) * t,
        s.ay + (s.by - s.ay) * t - Math.sin(t * Math.PI) * s.sag,
        s.az + (s.bz - s.az) * t,
      ];
      const tx = s.bx - s.ax;
      const ty = s.by - s.ay - Math.cos(t * Math.PI) * s.sag * Math.PI;
      const tz = s.bz - s.az;
      const tl = Math.hypot(tx, ty, tz) || 1;
      const rx = tx / tl,
        ry = ty / tl,
        rz = tz / tl;
      const nl = Math.hypot(-rz, rx) || 1;
      const nx = -rz / nl,
        nz = rx / nl;
      const halfW = 0.21;
      const fh = 0.46 + 0.06 * Math.sin(f * 2.1 + s.seed);
      const hex = palette[(f + fsIdx) % palette.length]!;
      const c = new THREE.Color(hex);
      const sd = (f * 0.37 + s.seed * 0.19) % 1;
      for (let k = 0; k < 4; k++) {
        const cx = k === 0 || k === 3 ? -1 : 1;
        const cy = k < 2 ? 0 : 1;
        pos.push(p[0], p[1], p[2]);
        right.push(rx * halfW, ry * halfW, rz * halfW);
        down.push(0, -fh, 0);
        normal.push(nx, 0, nz);
        corner.push(cx, cy);
        color.push(c.r, c.g, c.b);
        seed.push(sd);
        islet.push(s.islet);
        v++;
      }
      const b = v - 4;
      idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
    }
    fsIdx++;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('aRight', new THREE.Float32BufferAttribute(right, 3));
  geo.setAttribute('aDown', new THREE.Float32BufferAttribute(down, 3));
  geo.setAttribute('aNormal', new THREE.Float32BufferAttribute(normal, 3));
  geo.setAttribute('aCorner', new THREE.Float32BufferAttribute(corner, 2));
  geo.setAttribute('aColor', new THREE.Float32BufferAttribute(color, 3));
  geo.setAttribute('aSeed', new THREE.Float32BufferAttribute(seed, 1));
  geo.setAttribute('aIslet', new THREE.Float32BufferAttribute(islet, 1));
  geo.setIndex(idx);
  const mat = new THREE.ShaderMaterial({
    transparent: false,
    side: THREE.DoubleSide,
    uniforms: {
      uClock: FROST_UNIFORMS.uClock,
      uCenter: FROST_UNIFORMS.uCenter,
      uIsletRadius: FROST_UNIFORMS.uIsletRadius,
      uBloom: FROST_UNIFORMS.uBloom,
      uWindDir: FROST_UNIFORMS.uWindDir,
      uWindStrength: FROST_UNIFORMS.uWindStrength,
    },
    vertexShader: /* glsl */ `
      uniform float uClock[5];
      uniform vec2 uCenter[5];
      uniform float uIsletRadius[5];
      uniform float uBloom[5];
      uniform vec2 uWindDir;
      uniform float uWindStrength;
      attribute vec3 aRight;
      attribute vec3 aDown;
      attribute vec3 aNormal;
      attribute vec2 aCorner;
      attribute vec3 aColor;
      attribute float aSeed;
      attribute float aIslet;
      varying vec3 vColor;
      varying vec3 vNrm;
      varying float vLb;
      varying vec3 vWPos;
      void main() {
        int idx = int(aIslet + 0.5);
        float d = distance(position.xz, uCenter[idx]);
        float b = uBloom[idx];
        float waveR = b * (uIsletRadius[idx] * 1.2 + 4.0);
        float lb = (1.0 - smoothstep(waveR - 1.8, waveR + 1.8, d)) * smoothstep(0.0, 0.08, b);
        float lt = uClock[idx] * lb;
        float basePhase = aSeed * 31.0;
        float staticWave = sin(basePhase + aCorner.x * 1.6 + aCorner.y * 1.4) * 0.14 * aCorner.y
          + sin(aSeed * 17.0 + aCorner.y * 2.3) * 0.08 * aCorner.y;
        float liveWave = sin(lt * (2.6 + aSeed * 1.6) + basePhase + aCorner.x * 2.1 + aCorner.y * 1.8) * 0.19 * aCorner.y
          + sin(lt * 5.1 + aSeed * 13.0 - aCorner.x * 2.7) * 0.07 * aCorner.y * aCorner.x;
        vec3 p = position + aRight * aCorner.x + aDown * aCorner.y;
        vec3 wdir = normalize(vec3(uWindDir.x, 0.0, uWindDir.y) + vec3(0.00001, 0.0, 0.0));
        float windPush = uWindStrength * (0.38 + 0.22 * sin(lt * 3.0 + basePhase)) * aCorner.y * (0.8 + 0.4 * aCorner.x);
        p += wdir * windPush + aNormal * (staticWave + liveWave);
        // slight lift when blown
        p.y += uWindStrength * 0.08 * aCorner.y;
        vColor = aColor;
        vNrm = normalize(cross(aRight, aDown));
        vLb = lb;
        vWPos = p;
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec2 uWindDir;
      uniform float uWindStrength;
      varying vec3 vColor;
      varying vec3 vNrm;
      varying float vLb;
      varying vec3 vWPos;
      void main() {
        vec3 N = normalize(vNrm);
        if (!gl_FrontFacing) N = -N;
        vec3 L = normalize(vec3(-0.42, 0.74, 0.52));
        float diff = abs(dot(N, L));
        vec3 dusk = vColor * vec3(0.62, 0.64, 0.84);
        vec3 dawn = vColor * vec3(1.12, 1.03, 0.94);
        vec3 base = mix(dusk, dawn, smoothstep(0.1, 0.9, vLb));
        float shade = 0.72 + 0.42 * diff + 0.1 * vLb;
        vec3 col = base * shade;
        col += vec3(1.0, 0.86, 0.66) * 0.08 * (0.3 + vLb);
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  mat.customProgramCacheKey = () => 'frost_flags';
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'frost_flags';
  mesh.frustumCulled = false;
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  return mesh;
}

// --- bells ---

function createBellGeometry(): THREE.BufferGeometry {
  const buf = newBuf();
  const copper = 0xc47a44;
  const copperLight = 0xeaa65e;
  const copperDark = 0x8a4f2f;
  const sides = 10;
  // crown loop
  pushPrism(buf, 0, 0.06, 0, 0, -0.12, 0, 0.075, 0.06, 6, copperDark, copper, 0.4);
  // body: stacked flared rings (lathe style)
  const profile: [number, number][] = [
    [-0.1, 0.22],
    [-0.34, 0.28],
    [-0.62, 0.36],
    [-0.84, 0.46],
    [-0.96, 0.5],
    [-1.02, 0.47],
  ];
  const rings: V3[][] = [];
  for (let r = 0; r < profile.length; r++) {
    const [y, rad] = profile[r]!;
    const row: V3[] = [];
    for (let s = 0; s < sides; s++) {
      const a = (s / sides) * Math.PI * 2;
      const lump = 1 + 0.03 * Math.sin(a * 3 + r);
      row.push([Math.cos(a) * rad * lump, y, Math.sin(a) * rad * lump]);
    }
    rings.push(row);
  }
  for (let r = 0; r < rings.length - 1; r++) {
    for (let s = 0; s < sides; s++) {
      const s1 = (s + 1) % sides;
      const t = r / (rings.length - 1);
      const c = mixHex(copperDark, copperLight, 0.25 + 0.65 * t).multiplyScalar(
        0.82 + 0.24 * Math.sin(s * 2.0 + r * 1.3)
      );
      const a = rings[r]![s]!;
      const b = rings[r]![s1]!;
      const c2 = rings[r + 1]![s1]!;
      const d = rings[r + 1]![s]!;
      pushQuad(buf, a, b, c2, d, c);
    }
  }
  // rim ring
  for (let s = 0; s < sides; s++) {
    const s1 = (s + 1) % sides;
    pushTri(buf, rings[rings.length - 1]![s]!, rings[rings.length - 1]![s1]!, [0, -0.92, 0], col(0x6f3d26));
  }
  // clapper
  pushPrism(buf, 0, -0.94, 0, 0, -1.14, 0, 0.06, 0.09, 6, 0x6c6c7c, 0x9a9aa8, 0.9);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(buf.pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(buf.col, 3));
  geo.setIndex(buf.idx);
  geo.computeVertexNormals();
  return geo;
}

// --- frozen waterfall mesh ---

function createWaterfallMesh(): THREE.Mesh {
  const w = FROST_LANDMARKS.waterfall;
  const f: Frame = { x: w.x, y: 0, z: w.z, a: w.angle };
  const cols = 18;
  const rows = 14;
  const topY = w.height * 0.92;
  const botY = -0.18;
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const rnd = mulberry32(9152);
  const colDrop: number[] = [];
  for (let c = 0; c <= cols; c++) {
    const edge = Math.abs(c / cols - 0.5) * 2;
    colDrop.push(c % 2 === 1 ? 0.45 + rnd() * 0.75 * (0.4 + 0.6 * (1 - edge)) : 0.05 + rnd() * 0.15);
  }
  for (let r = 0; r <= rows; r++) {
    const v = r / rows;
    for (let c = 0; c <= cols; c++) {
      const u = c / cols;
      const edge = Math.abs(u - 0.5) * 2;
      const xNorm = (u - 0.5) * 2;
      const halfW = w.width * 0.5 * (0.98 - 0.12 * v);
      const lx = xNorm * halfW;
      const curve = -0.85 * xNorm * xNorm + 0.32 * Math.sin(xNorm * 4.5 + v * 5.0) * (0.35 + 0.65 * v);
      const lz = 0.34 + curve;
      const topDrop = 0.35 * xNorm * xNorm;
      const bottomDrop = colDrop[c]! * (1 - edge * 0.55);
      const y =
        r === 0
          ? topY - topDrop
          : r === rows
            ? botY - bottomDrop
            : topY - topDrop + (botY - bottomDrop - (topY - topDrop)) * v;
      const p = framePoint(f, lx, 0, lz);
      pos.push(p[0], y, p[2]);
      uv.push(u, v);
    }
  }
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const a = r * (cols + 1) + c;
      const b = a + 1;
      const d = a + cols + 1;
      const e = d + 1;
      idx.push(a, b, d, b, e, d);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const mat = new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: {
      uClock: FROST_UNIFORMS.uClock,
      uCenter: FROST_UNIFORMS.uCenter,
      uIsletRadius: FROST_UNIFORMS.uIsletRadius,
      uBloom: FROST_UNIFORMS.uBloom,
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
      uniform float uClock[5];
      uniform vec2 uCenter[5];
      uniform float uIsletRadius[5];
      uniform float uBloom[5];
      varying vec2 vUv;
      varying vec3 vWPos;
      ${frostNoiseGLSL}
      void main() {
        float u = vUv.x;
        float v = vUv.y;
        float d = distance(vWPos.xz, uCenter[3]);
        float b = uBloom[3];
        float waveR = b * (uIsletRadius[3] * 1.2 + 4.0);
        float lb = (1.0 - smoothstep(waveR - 1.8, waveR + 1.8, d)) * smoothstep(0.0, 0.08, b);
        float lt = uClock[3] * lb;

        // sculpted ice curtain: long vertical ribs like frozen falls
        float colN = frostFbm(vec2(u * 26.0 + sin(v * 2.2) * 0.25, v * 1.3));
        float rib = frostFbm(vec2(u * 44.0, v * 0.9 + 1.0));
        float ridge = 1.0 - abs(colN * 2.0 - 1.0);
        float ribLine = 1.0 - abs(rib * 2.0 - 1.0);
        vec3 deep = ${glslHex(0x4e70aa)};
        vec3 mid = ${glslHex(0x7696cc)};
        vec3 light = ${glslHex(0xaec8e8)};
        vec3 col = mix(deep, mid, smoothstep(0.25, 0.75, colN));
        col = mix(col, light, smoothstep(0.45, 0.9, rib) * 0.42);
        col = mix(col, light, smoothstep(0.82, 0.99, ridge) * 0.36);
        col *= 0.84 + 0.26 * smoothstep(0.3, 0.9, ribLine);
        // deep blue hollows between the ribs
        col = mix(col, deep * 0.82, smoothstep(0.55, 0.9, 1.0 - colN) * 0.55);
        // streaked highlight running down the centre
        float center = 1.0 - smoothstep(0.0, 0.55, abs(u - 0.5) * 2.0 - 0.15);
        col += light * center * 0.08;

        // meltwater streams when time moves again
        float streamN = frostNoise(vec2(u * 22.0, v * 2.2 + 2.0));
        float flow = sin(v * 20.0 + streamN * 5.0 - lt * 5.2 + u * 9.0) * 0.5 + 0.5;
        float streamMask = smoothstep(0.52, 0.78, rib + streamN * 0.18);
        float cascade = smoothstep(0.5, 0.92, flow) * streamMask;
        vec3 water = mix(${glslHex(0x4f9ec6)}, ${glslHex(0xb8e8f0)}, smoothstep(0.4, 0.9, flow));
        water = mix(water, ${glslHex(0xf0fbff)}, smoothstep(0.86, 0.99, flow) * 0.45);
        col = mix(col, water, cascade * lb * 0.55);
        // frozen glints and snow crest
        float spark = pow(max(0.0, sin(v * 140.0 + u * 56.0 + colN * 18.0)), 14.0);
        col += ${glslHex(0xeaf4ff)} * spark * (0.2 + 0.16 * lb);
        float crest = 1.0 - smoothstep(0.0, 0.075, v);
        col = mix(col, ${glslHex(0xd0e0f4)}, crest * 0.72);
        float baseSpray = smoothstep(0.84, 1.0, v) * smoothstep(0.45, 0.85, colN);
        col = mix(col, ${glslHex(0xc2d8f2)}, baseSpray * (0.25 + 0.3 * lb));
        // side edges fold into shadow
        float edge = smoothstep(0.36, 0.5, abs(u - 0.5));
        col = mix(col, deep * 0.86, edge * 0.55);
        // gentle dusk/dawn shift
        col = mix(col * vec3(0.7, 0.75, 0.95), col * vec3(1.02, 1.0, 0.98), smoothstep(0.1, 0.9, lb));
        col += ${glslHex(0x8fe4ee)} * cascade * lb * 0.1;
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  mat.customProgramCacheKey = () => 'frost_waterfall';
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'frost_waterfall';
  mesh.frustumCulled = false;
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  return mesh;
}

export function createFrostProps(quality: 'high' | 'low'): FrostPropsView {
  const root = new THREE.Group();
  root.name = 'frost_props';
  const buf = newBuf();

  buildGate(buf);
  buildEchoStone(buf);
  buildBasaltChunks(buf);
  buildShrine(buf);
  buildBellsFrames(buf);
  buildWaterfallCliff(buf, quality);
  const palaceBuf = newBuf();
  buildPalace(palaceBuf, quality);
  appendScaled(buf, palaceBuf, FROST_LANDMARKS.palace.x, FROST_LANDMARKS.palace.z, 0.72, 0.3);
  buildBridgePosts(buf);
  buildArenaLanterns(buf);
  buildRocks(buf, quality);
  for (const def of FROST_ISLET_DEFS) buildRimChunks(buf, def, quality);
  buildFlagRopes(buf);

  const geo = bufToGeometry(buf);
  const mat = createFrostToonMaterial({
    vertexColors: true,
    flatShading: true,
    islet: -2,
    rim: 0.24,
    glowAttr: true,
    glowStrength: 1.55,
    snowDust: 0.52,
    fadeNearFocus: true,
  });
  const staticMesh = new THREE.Mesh(geo, mat);
  staticMesh.name = 'frost_props_merged';
  staticMesh.castShadow = true;
  staticMesh.receiveShadow = true;
  staticMesh.userData.fadeNearFocus = true;
  root.add(staticMesh);

  const flags = createFlagsMesh();
  root.add(flags);

  const waterfall = createWaterfallMesh();
  root.add(waterfall);

  // swinging copper bells
  const bellGeo = createBellGeometry();
  const bellMat = createFrostToonMaterial({
    vertexColors: true,
    flatShading: true,
    islet: -2,
    rim: 0.26,
    snowDust: 0.12,
    fadeNearFocus: true,
  });
  const bellMesh = new THREE.InstancedMesh(bellGeo, bellMat, BELL_LAYOUT.length);
  bellMesh.name = 'frost_bells';
  bellMesh.frustumCulled = false;
  bellMesh.castShadow = false;
  bellMesh.receiveShadow = true;
  root.add(bellMesh);

  const bf = bellsFrame();
  const bellPivots: { x: number; y: number; z: number; scale: number; phase: number }[] = [];
  for (let k = 0; k < BELL_LAYOUT.length; k++) {
    const b = BELL_LAYOUT[k]!;
    const p = framePoint(bf, b.lx, b.height - 0.34, 0);
    bellPivots.push({ x: p[0], y: p[1], z: p[2], scale: b.size, phase: k * 1.27 });
  }
  const dummy = new THREE.Object3D();
  dummy.rotation.order = 'YXZ';
  const axis = new THREE.Vector3();
  const updateBells = (time: number, windStrength: number, windX: number, windZ: number): void => {
    const wl = Math.hypot(windX, windZ);
    const nx = wl > 1e-4 ? windX / wl : 0;
    const nz = wl > 1e-4 ? windZ / wl : 0;
    axis.set(-nz, 0, nx);
    for (let k = 0; k < bellPivots.length; k++) {
      const p = bellPivots[k]!;
      const swing =
        windStrength *
          (0.2 + 0.3 * Math.abs(Math.sin(p.phase + windStrength * 0.8))) *
          Math.sin(time * (2.3 + 0.35 * k) + p.phase) +
        windStrength * 0.12 * Math.sin(time * 4.7 + p.phase * 2.1);
      dummy.position.set(p.x, p.y, p.z);
      dummy.quaternion.setFromAxisAngle(axis, swing);
      dummy.scale.setScalar(p.scale);
      dummy.updateMatrix();
      bellMesh.setMatrixAt(k, dummy.matrix);
    }
    bellMesh.instanceMatrix.needsUpdate = true;
  };
  updateBells(0, 0, 1, 0);

  return {
    root,
    update(time: number, windStrength: number, windX: number, windZ: number): void {
      updateBells(time, windStrength, windX, windZ);
    },
  };
}

void BELL_LAYOUT;
