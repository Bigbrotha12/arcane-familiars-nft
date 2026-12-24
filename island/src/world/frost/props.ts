import * as THREE from 'three';
import { NOISE_TEXTURE_UNIFORM } from '../noiseTexture.ts';
import {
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
import { FROST_UNIFORMS, frostNoiseGLSL, glslHex } from './uniforms.ts';
import { mulberry32 } from '../noise.ts';
import { rimPieces } from './rim.ts';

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
  const sy = 0;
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
    sz = 0;
  const sy = 0;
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

function pushArchFan(
  buf: PropBuf,
  cx: number,
  cy: number,
  cz: number,
  radius: number,
  flatDir: number,
  color: THREE.Color,
  glow = 0,
  segs = 12
): void {
  const center: V3 = [cx, cy, cz];
  void flatDir;
  for (let k = 0; k < segs; k++) {
    const a0 = (k / segs) * Math.PI;
    const a1 = ((k + 1) / segs) * Math.PI;
    const p0: V3 = [cx + Math.cos(a0) * radius, cy + Math.sin(a0) * radius, cz];
    const p1: V3 = [cx + Math.cos(a1) * radius, cy + Math.sin(a1) * radius, cz];
    pushTri(buf, center, p0, p1, color, glow);
    pushTri(buf, center, p1, p0, color, glow);
  }
}

function pushRimShelf(
  ice: PropBuf,
  cx: number,
  cz: number,
  ox: number,
  oz: number,
  halfW: number,
  reach: number,
  seed: number,
  rnd: () => number,
  front: boolean
): void {
  const tx = -oz;
  const tz = ox;
  const rows = 2;
  const cols = 3;
  const topY = front ? 0.045 : 0.085;
  const deep = new THREE.Color(0x2f78a4);
  const mid = new THREE.Color(0x4fa6cc);
  const pale = new THREE.Color(0x8fd2ea);
  const snow = new THREE.Color(0xdcecf8);
  const grid: V3[][] = [];
  for (let r = 0; r <= rows; r++) {
    const row: V3[] = [];
    const tz0 = -0.22 + (reach + 0.22) * (r / rows);
    for (let c = 0; c <= cols; c++) {
      const s = c / cols - 0.5;
      const jx = s * halfW * 1.75 + (rnd() - 0.5) * 0.12;
      const jz = tz0 + (rnd() - 0.5) * 0.16;
      const edge = 1 - Math.pow(Math.abs(s) * 2, 2.2);
      const y = topY * (0.55 + 0.45 * edge) + (rnd() - 0.5) * 0.05 - (r > 0 ? 0.03 * s * s : 0);
      row.push([cx + tx * jx + ox * jz, y, cz + tz * jx + oz * jz]);
    }
    grid.push(row);
  }
  const bottom: V3[][] = [];
  for (let r = 0; r <= rows; r++) {
    const row: V3[] = [];
    const tz0 = -0.22 + (reach + 0.22) * (r / rows);
    for (let c = 0; c <= cols; c++) {
      const s = c / cols - 0.5;
      const jx = s * halfW * 1.55;
      const by = r === 0 ? -0.3 : -0.42 - 0.1 * (1 - Math.abs(s) * 2);
      row.push([cx + tx * jx + ox * tz0, by, cz + tz * jx + oz * tz0]);
    }
    bottom.push(row);
  }
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const a = grid[r]![c]!;
      const b = grid[r]![c + 1]!;
      const d = grid[r + 1]![c]!;
      const e = grid[r + 1]![c + 1]!;
      const topC = pale.clone().lerp(snow, Math.max(0, Math.sin(c * 2.3 + r * 1.7 + seed * 9)) * 0.55);
      pushQuad(ice, a, d, e, b, topC);
      const ba = bottom[r]![c]!;
      const bb = bottom[r]![c + 1]!;
      const bd = bottom[r + 1]![c]!;
      const be = bottom[r + 1]![c + 1]!;
      pushQuad(ice, a, d, bd, ba, mid.clone().lerp(deep, 0.3));
      if (c === cols - 1) pushQuad(ice, b, e, be, bb, mid.clone().lerp(pale, 0.3));
      if (c === 0) pushQuad(ice, a, ba, bd, d, mid.clone().lerp(deep, 0.5));
    }
  }
  // icicles hanging from the outer lip
  const nIc = front ? 4 : 5 + (rnd() < 0.5 ? 1 : 0);
  for (let k = 0; k < nIc; k++) {
    const s = (k + 0.5) / nIc - 0.5;
    const lx = s * halfW * 1.5 + (rnd() - 0.5) * 0.1;
    const lz = front ? reach * 0.92 : reach * (0.86 + rnd() * 0.14);
    const px = cx + tx * lx + ox * lz;
    const pz = cz + tz * lx + oz * lz;
    const len = 0.45 + rnd() * (front ? 0.75 : 1.15);
    const yTop = -0.16 + (rnd() - 0.5) * 0.08;
    pushPrism(
      ice,
      px,
      yTop,
      pz,
      px + (rnd() - 0.5) * 0.06,
      yTop - len,
      pz + (rnd() - 0.5) * 0.06,
      0.065 + rnd() * 0.05,
      0.012,
      5,
      0x7fb6dc,
      0xdcf2fe,
      seed * 3 + k * 1.3
    );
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
  // verdigris patina band on the copper bell
  pushPrism(
    buf,
    bp[0],
    bp[1] - 0.27,
    bp[2],
    bp[0],
    bp[1] - 0.42,
    bp[2],
    0.235,
    0.288,
    8,
    0x4f9e8c,
    0x8ad2be,
    3.6,
    0.14
  );
  // warm highlight along the flared lip
  pushPrism(buf, bp[0], bp[1] - 0.54, bp[2], bp[0], bp[1] - 0.65, bp[2], 0.32, 0.35, 8, 0xd89a58, 0xffd28c, 3.2, 0.26);
  pushPrism(buf, bp[0], bp[1] - 0.65, bp[2], bp[0], bp[1] - 0.79, bp[2], 0.055, 0.03, 5, 0x6c6c7c, 0x9a9aa8, 4.1);
  // stone lanterns flanking the steps
  for (const sx of [-1.35, 1.35]) {
    const lp = framePoint(f, sx, 0, 1.25);
    pushBox(buf, lp[0], 0.3, lp[2], f.a, 0.17, 0.3, 0.17, shade(stone, 1.15), stoneDark);
    pushBox(buf, lp[0], 0.68, lp[2], f.a, 0.21, 0.13, 0.21, col(0xffd27a), col(0xffb65e), 1.3);
    pushBox(buf, lp[0], 0.87, lp[2], f.a, 0.27, 0.075, 0.27, shade(stoneLight, 1.05), stoneDark);
    pushBox(buf, lp[0], 0.97, lp[2], f.a, 0.23, 0.05, 0.23, col(snowHi), col(snow));
  }
  // thick rounded snow cap over the roof and soft shoulders
  const capP = framePoint(f, 0, 3.6, 0);
  pushRock(buf, capP[0], capP[1] + 0.04, capP[2], 1.2, 0.3, 0.98, 5.4, snow, snowHi);
  pushRock(buf, capP[0], capP[1] + 0.24, capP[2], 0.84, 0.26, 0.7, 2.2, snowHi, 0xf8fbff);
  for (const [ox, oz, rr] of [
    [-0.58, 0.6, 0.44],
    [0.58, 0.6, 0.42],
    [-0.5, -0.56, 0.4],
    [0.5, -0.56, 0.42],
  ] as const) {
    const sp = framePoint(f, ox, 0, oz);
    pushRock(buf, sp[0], 2.94, sp[2], rr, 0.22, rr * 0.9, ox * 3 + oz, snow, snowHi);
  }
  // pale lichen rosettes at the stone base instead of orange stains
  for (let k = 0; k < 4; k++) {
    const a = 0.5 + k * 1.6;
    const p = framePoint(f, Math.cos(a) * 1.9, 0.08, Math.sin(a) * 1.5);
    pushRock(buf, p[0], p[1], p[2], 0.11, 0.035, 0.1, k * 1.9, 0xd8c488, 0xf0e2b2);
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

function buildWaterfallCliff(buf: PropBuf, iceBuf: PropBuf, quality: 'high' | 'low'): void {
  const w = FROST_LANDMARKS.waterfall;
  const f: Frame = { x: w.x, y: 0, z: w.z, a: w.angle };
  const rnd = mulberry32(8851);
  const rock = 0x56508a;
  const rockDark = 0x383466;
  const rockLight = 0x736aa8;
  const snow = 0xd6e2f2;
  const snowHi = 0xf0f6fe;
  // slate cliff wall behind the fall, jagged shoulders
  for (let k = 0; k < 11; k++) {
    const lx = -9.2 + k * (18.4 / 10);
    const h = w.height * (0.7 + 0.24 * Math.sin(k * 1.27 + 0.5) + 0.09 * rnd());
    const z = -2.6 - rnd() * 1.1;
    const p = framePoint(f, lx, 0, z);
    pushPrism(
      buf,
      p[0],
      -5.5,
      p[2],
      p[0] + (rnd() - 0.5) * 1.2,
      h,
      p[2],
      2.2 + rnd() * 0.6,
      1.15 + rnd() * 0.42,
      7,
      rockDark,
      rock,
      k * 1.3
    );
    const capP = framePoint(f, lx, h, z);
    pushRock(buf, capP[0], capP[1] + 0.1, capP[2], 1.8, 0.55, 1.5, k * 2.1, snow, snowHi);
  }
  for (const sx of [-1, 1]) {
    const p = framePoint(f, sx * (w.width * 0.5 + 2.9), 0, -0.9);
    pushPrism(buf, p[0], -5.5, p[2], p[0] + sx * 0.4, w.height * 0.5, p[2], 3.0, 1.25, 7, rock, rockLight, sx * 2.2);
    pushRock(buf, p[0] + sx * 0.4, w.height * 0.5 + 0.2, p[2], 2.4, 0.7, 2.0, sx * 3.4, snow, snowHi);
    // ice shoulder buttresses
    const q = framePoint(f, sx * (w.width * 0.5 + 0.9), 0, -0.5);
    pushPrism(
      iceBuf,
      q[0],
      -1.0,
      q[2],
      q[0] + sx * 0.3,
      w.height * 0.72,
      q[2],
      1.1,
      0.45,
      6,
      0x4a94bc,
      0xc4e8f6,
      sx * 1.7,
      0.1
    );
    for (let k = 0; k < 5; k++) {
      const ip = framePoint(f, sx * (w.width * 0.5 + 0.5 + k * 0.55), w.height * (0.4 - k * 0.04), 0.35);
      pushPrism(
        iceBuf,
        ip[0],
        ip[1],
        ip[2],
        ip[0],
        ip[1] - (1.1 + rnd() * 1.4),
        ip[2],
        0.24,
        0.02,
        5,
        0x86bce0,
        0xe2f4ff,
        k + sx,
        k < 2 ? 0.12 : 0
      );
    }
  }
  // icicle fringe hanging from the lip of the curtain
  const fringe = quality === 'high' ? 15 : 9;
  const topY = w.height * 0.92;
  for (let k = 0; k < fringe; k++) {
    const t = (k + 0.5) / fringe;
    const xn = t * 2 - 1;
    const lx = xn * (w.width * 0.5 - 0.4);
    const p = framePoint(f, lx, 0, 0.95 - 0.8 * xn * xn);
    const len = 0.65 + 0.9 * Math.abs(Math.sin(k * 2.13 + 0.7)) + rnd() * 0.3;
    const yTop = topY - 0.32 * xn * xn - 0.12;
    pushPrism(
      iceBuf,
      p[0],
      yTop,
      p[2],
      p[0] + (rnd() - 0.5) * 0.08,
      yTop - len,
      p[2] + 0.06,
      0.13 + rnd() * 0.06,
      0.016,
      5,
      0x7cb4da,
      0xe2f6ff,
      k * 1.7 + 0.3,
      k % 3 === 0 ? 0.14 : 0
    );
    // snow crown over each fringe root
    pushRock(buf, p[0], yTop + 0.08, p[2] - 0.1, 0.34, 0.14, 0.26, k * 1.9, snowHi, snowHi);
  }
  // icicles and snowy rocks at the foot of the fall
  for (let k = 0; k < (quality === 'high' ? 10 : 6); k++) {
    const t = (k + 0.5) / (quality === 'high' ? 10 : 6);
    const xn = t * 2 - 1;
    const lx = xn * (w.width * 0.5 - 1.2) + (rnd() - 0.5) * 0.5;
    const p = framePoint(f, lx, 0, 0.9 - 0.45 * xn * xn);
    const len = 0.3 + rnd() * 0.55;
    pushPrism(
      iceBuf,
      p[0],
      0.24,
      p[2],
      p[0],
      0.24 - len,
      p[2],
      0.11 + rnd() * 0.07,
      0.02,
      5,
      0x74acd2,
      0xd8f0fc,
      k * 2.1 + 5
    );
  }
  for (let k = 0; k < 7; k++) {
    const p = framePoint(f, -7 + k * 2.2, 0, -0.2 + (rnd() - 0.5) * 0.8);
    pushRock(buf, p[0], 0.16, p[2], 1.1 + rnd() * 0.5, 0.46 + rnd() * 0.25, 0.9, k * 2.3, snow, snowHi);
  }
  // old posts flanking the fall with snow caps
  for (const sx of [-1, 1]) {
    const p0 = framePoint(f, sx * (w.width * 0.5 + 2.0), 0, 1.6);
    pushPrism(buf, p0[0], 0, p0[2], p0[0], 3.9, p0[2], 0.15, 0.1, 6, 0x5c4a3c, 0x8d6a4d, sx * 4.4);
    pushPrism(buf, p0[0], 3.9, p0[2], p0[0], 4.12, p0[2], 0.17, 0.03, 6, snowHi, snowHi, sx * 2.4);
  }
}

function buildPalace(ice: PropBuf, buf: PropBuf, quality: 'high' | 'low'): void {
  const p = FROST_LANDMARKS.palace;
  const f: Frame = { x: p.x, y: 0, z: p.z, a: p.angle };
  const rnd = mulberry32(7711);
  const deep = 0x3d7aaa;
  const mid = 0x69acd0;
  const light = 0xa2d8ec;
  const pale = 0xd4eefa;
  const snow = 0xd2dfef;
  const snowHi = 0xf2f8ff;
  const warm = 0xffc66c;
  const warmDeep = 0xff9c56;
  const cool = 0x9fe4ff;

  const local = (lx: number, ly: number, lz: number): V3 => framePoint(f, lx, ly, lz);

  // stepped ice plinth, kept inside the palace collider footprint
  pushBoxF(ice, f, 0, 0.21, 0.0, 8.3, 0.21, 1.6, col(pale), col(light));
  pushBoxF(ice, f, 0, 0.55, -0.18, 7.0, 0.13, 1.36, col(light), col(mid));
  pushBoxF(buf, f, 0, 0.7, -0.18, 6.86, 0.03, 1.26, col(snowHi), col(snow));

  // wide low stair: four broad steps rising to the court front
  for (let k = 0; k < 4; k++) {
    const topY = 0.16 + k * 0.16;
    const lz = 2.68 - k * 0.3;
    const hw = 5.15 - k * 0.16;
    pushBoxF(ice, f, 0, topY * 0.5, lz, hw, topY * 0.5, 0.165, col(pale), col(light));
    pushBoxF(buf, f, 0, topY + 0.018, lz, hw - 0.14, 0.026, 0.1, col(snowHi), col(snow));
  }
  for (const sx of [-1, 1]) {
    pushBoxF(ice, f, sx * 5.75, 0.34, 2.1, 0.46, 0.34, 0.86, col(light), col(deep));
    pushBoxF(buf, f, sx * 5.75, 0.72, 2.1, 0.52, 0.1, 0.9, col(snowHi), col(snow));
    const np = local(sx * 5.75, 0, 2.85);
    pushRock(buf, np[0], 0.34, np[2], 0.52, 0.26, 0.46, sx * 2.2, snow, snowHi);
    pushPrism(ice, np[0], 0.4, np[2], np[0], 1.55, np[2], 0.22, 0.12, 6, light, pale, sx * 1.5 + 2, 0.18);
  }

  // front facade wall
  pushBoxF(ice, f, 0, 2.38, -0.7, 6.5, 1.68, 1.42, col(light), col(mid));
  pushBoxF(ice, f, 0, 4.1, -0.72, 6.72, 0.18, 1.5, col(pale), col(light));
  pushBoxF(buf, f, 0, 4.32, -0.75, 6.56, 0.07, 1.44, col(snowHi), col(snow));
  // central gable panel carrying the rose window
  pushBoxF(ice, f, 0, 4.62, -0.3, 1.72, 0.68, 1.0, col(light), col(mid));
  pushBoxF(ice, f, 0, 5.38, -0.35, 1.05, 0.2, 0.85, col(pale), col(light));
  pushBoxF(buf, f, 0, 5.58, -0.35, 1.12, 0.06, 0.88, col(snowHi), col(snow));
  const fin = local(0, 0, -0.35);
  pushPrism(ice, fin[0], 5.58, fin[2], fin[0], 8.0, fin[2], 0.28, 0.025, 6, pale, 0xecfaff, 4.4, 0.3);

  // glowing doorway with arched head on the facade front
  const doorZ = 0.76;
  pushBoxF(ice, f, 0, 1.4, doorZ, 0.64, 0.72, 0.05, col(warm), col(warmDeep), 1.4);
  const archC = local(0, 2.12, doorZ);
  pushArchFan(ice, archC[0], archC[1], archC[2], 0.64, 1, col(warm), 1.4, 12);
  for (const sx of [-1, 1]) {
    pushBoxF(ice, f, sx * 1.06, 1.72, doorZ + 0.05, 0.22, 1.04, 0.18, col(light), col(deep));
    const cp = local(sx * 1.06, 2.82, doorZ + 0.05);
    pushRock(buf, cp[0], cp[1], cp[2], 0.3, 0.13, 0.28, sx * 1.3, snowHi, snowHi);
    pushBoxF(ice, f, sx * 1.56, 2.1, doorZ + 0.02, 0.14, 0.72, 0.12, col(pale), col(mid), 0.14);
  }

  // fluted ice pilasters, narrow glowing lights and rime icicles across the facade
  for (let k = -5; k <= 5; k++) {
    const lx = k * 1.18;
    if (Math.abs(lx) < 1.75) continue;
    pushBoxF(ice, f, lx, 2.36, 0.75, 0.16, 1.62, 0.1, col(pale), col(light), 0.08);
    if (Math.abs(lx) > 2.1) {
      const wx = lx + 0.59;
      pushBoxF(ice, f, wx, 2.7, 0.74, 0.14, 0.42, 0.04, col(warm), col(warmDeep), 1.3);
    }
  }
  for (let k = 0; k < (quality === 'high' ? 24 : 14); k++) {
    const lx = -6.4 + (k + 0.5) * (12.8 / (quality === 'high' ? 24 : 14));
    const zz = 0.79 + (rnd() - 0.5) * 0.06;
    const pp = local(lx, 0, zz);
    const len = 0.2 + rnd() * 0.34;
    pushPrism(
      ice,
      pp[0],
      4.06,
      pp[2],
      pp[0],
      4.06 - len,
      pp[2],
      0.06 + rnd() * 0.03,
      0.01,
      5,
      0x86bce0,
      0xe2f4ff,
      k * 1.3 + 2.1
    );
  }
  // crenels and snow caps along the facade top
  for (const k of [-2.9, -2.1, 2.1, 2.9]) {
    pushBoxF(ice, f, k, 4.66, -0.7, 0.42, 0.34, 1.42, col(light), col(deep));
    pushBoxF(buf, f, k, 5.04, -0.7, 0.48, 0.07, 1.46, col(snowHi), col(snow));
  }

  const spire = (
    lx: number,
    lz: number,
    baseY: number,
    height: number,
    r0: number,
    r1: number,
    seed: number,
    needle: number,
    winRows: number
  ): void => {
    const tiers = Math.max(3, Math.round(height / 4.6));
    let y = baseY;
    for (let t = 0; t < tiers; t++) {
      const f0 = t / tiers;
      const f1 = (t + 1) / tiers;
      const rr0 = r0 + (r1 - r0) * f0;
      const rr1 = r0 + (r1 - r0) * f1;
      const segH = (height / tiers) * (1 + 0.05 * t);
      const a0 = local(lx, y, lz);
      const a1 = local(lx, y + segH, lz);
      pushPrism(
        ice,
        a0[0],
        a0[1],
        a0[2],
        a1[0],
        a1[1],
        a1[2],
        rr0,
        rr1,
        8,
        t % 2 === 0 ? mid : light,
        pale,
        seed + t,
        0.1
      );
      // organ-pipe collar ring at every tier
      const cp0 = local(lx, y + segH - 0.34, lz);
      const cp1 = local(lx, y + segH - 0.05, lz);
      pushPrism(
        ice,
        cp0[0],
        cp0[1],
        cp0[2],
        cp1[0],
        cp1[1],
        cp1[2],
        rr1 * 1.22,
        rr1 * 1.12,
        8,
        light,
        pale,
        seed + t + 0.4,
        0.2
      );
      if (t > 0) {
        const sp = local(lx, y + segH + 0.02, lz);
        pushBox(buf, sp[0], y + segH + 0.02, sp[2], -f.a, rr1 * 1.06, 0.045, rr1 * 1.06, col(snowHi), col(snow));
      }
      y += segH;
    }
    const topP = local(lx, y, lz);
    pushRock(buf, topP[0], y + 0.06, topP[2], r1 * 1.28, 0.2, r1 * 1.28, seed, snow, snowHi);
    if (needle > 0) {
      const baseP = local(lx, y + 0.1, lz);
      const tipP = local(lx, y + 0.1 + needle, lz);
      pushPrism(
        ice,
        baseP[0],
        baseP[1],
        baseP[2],
        tipP[0],
        tipP[1],
        tipP[2],
        r1 * 1.08,
        0.025,
        6,
        pale,
        0xeafaff,
        seed + 9,
        0.22
      );
      for (let k = 0; k < 3; k++) {
        const a = k * 2.094 + seed;
        const q0 = local(lx + Math.cos(a) * r1 * 1.05, y + 0.15, lz + Math.sin(a) * r1 * 1.05);
        const q1 = local(lx + Math.cos(a) * r1 * 0.75, y + 1.0 + r1 * 0.5, lz + Math.sin(a) * r1 * 0.75);
        pushPrism(ice, q0[0], q0[1], q0[2], q1[0], q1[1], q1[2], r1 * 0.22, 0.018, 5, pale, 0xf2fcff, seed + k, 0.16);
      }
    }
    // glowing window slits on the lower tiers facing the court
    for (let row = 0; row < winRows; row++) {
      const fy = baseY + height * (0.16 + 0.38 * (row / Math.max(1, winRows - 1)));
      const rr = r0 + (r1 - r0) * ((fy - baseY) / height);
      const count = row % 2 === 0 ? 3 : 2;
      for (let k = 0; k < count; k++) {
        const ang = (k / count - 0.5) * 1.7 + (row % 2 === 0 ? 0.25 : -0.2);
        const wx = lx + Math.sin(ang) * rr * 0.92;
        const wz = lz + Math.cos(ang) * rr * 0.92;
        const coolWin = (k + row) % 3 === 0;
        const cc = col(coolWin ? cool : warm);
        pushBoxF(ice, f, wx, fy, wz, 0.09 + rr * 0.05, 0.34, 0.07, cc, cc, coolWin ? 1.15 : 1.5);
      }
    }
  };

  // crescent of slender glowing spires behind the court, stepped like organ pipes
  const crescent: [number, number, number, number, number, number, number][] = [
    [-8.7, -0.9, 8.6, 0.8, 0.44, 3.4, 2],
    [-6.1, -1.8, 12.4, 0.94, 0.48, 4.2, 3],
    [-3.3, -2.3, 16.4, 1.04, 0.52, 4.8, 3],
    [0.0, -2.5, 21.5, 1.2, 0.58, 5.6, 4],
    [3.3, -2.3, 16.4, 1.04, 0.52, 4.8, 3],
    [6.1, -1.8, 12.4, 0.94, 0.48, 4.2, 3],
    [8.7, -0.9, 8.6, 0.8, 0.44, 3.4, 2],
  ];
  for (let k = 0; k < crescent.length; k++) {
    if (quality === 'low' && (k === 0 || k === crescent.length - 1)) continue;
    const [lx, lz, h, r0, r1, needle, rows] = crescent[k]!;
    spire(lx, lz, 0.68, h, r0, r1, 1.3 + k * 1.9, needle, rows);
  }
  // gate towers flanking the doorway
  spire(-2.72, -0.15, 0.68, 4.4, 0.7, 0.44, 12.4, 1.7, 2);
  spire(2.72, -0.15, 0.68, 4.4, 0.7, 0.44, 15.6, 1.7, 2);
  if (quality === 'high') {
    spire(-6.6, 0.15, 0.68, 3.8, 0.58, 0.38, 18.2, 1.3, 2);
    spire(6.6, 0.15, 0.68, 3.8, 0.58, 0.38, 20.4, 1.3, 2);
  }
  // slender flying ice bridges between the inner spires
  for (const [ax, ay, az, bx, by, bz] of [
    [-6.1, 6.9, -1.8, -3.3, 8.4, -2.3],
    [6.1, 6.9, -1.8, 3.3, 8.4, -2.3],
    [-3.3, 9.3, -2.3, 0.0, 10.6, -2.5],
    [3.3, 9.3, -2.3, 0.0, 10.6, -2.5],
  ] as const) {
    const a = local(ax, ay, az);
    const b = local(bx, by, bz);
    pushPrism(ice, a[0], a[1], a[2], b[0], b[1], b[2], 0.13, 0.13, 4, pale, 0xeafaff, ax + az, 0.22);
  }
  // crystal garden on the plinth corners
  const crystals = quality === 'high' ? 10 : 5;
  for (let k = 0; k < crystals; k++) {
    const sx = k % 2 === 0 ? -1 : 1;
    const lx = sx * (6.0 + (k % 5) * 0.52 + rnd() * 0.3);
    const lz = 0.1 + rnd() * 1.1;
    const h = 0.8 + rnd() * 1.1;
    const p0 = local(lx, 0.62, lz);
    const p1 = local(lx + (rnd() - 0.5) * 0.3, 0.62 + h, lz + (rnd() - 0.5) * 0.28);
    pushPrism(ice, p0[0], p0[1], p0[2], p1[0], p1[1], p1[2], 0.17 + rnd() * 0.09, 0.02, 6, light, pale, k * 2.3, 0.18);
    const bp = local(lx, 0.62, lz);
    pushRock(buf, bp[0], 0.66, bp[2], 0.34, 0.1, 0.3, k * 1.7, snow, snowHi);
  }
  // snow banks hugging the base sides
  for (const sx of [-1, 1]) {
    const bp = local(sx * 7.1, 0, -0.2);
    pushRock(buf, bp[0], 0.1, bp[2], 2.0, 0.24, 1.5, sx * 2.5, snow, snowHi);
  }
  // snow drifts on the stair cheeks and plinth edges
  for (const sx of [-1, 1]) {
    const bp = local(sx * 4.6, 0, 1.5);
    pushRock(buf, bp[0], 0.14, bp[2], 0.8, 0.16, 0.5, sx * 4.1, snowHi, snowHi);
  }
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

function buildRocks(buf: PropBuf, iceBuf: PropBuf, quality: 'high' | 'low'): void {
  const rnd = mulberry32(3389);
  for (const r of FROST_ROCKS) {
    const h = r.r * (0.95 + rnd() * 0.2);
    // dark blue-violet slate body
    pushRock(buf, r.x, h * 0.48, r.z, r.r * 1.0, h, r.r * 0.9, r.x * 0.13 + r.z, 0x37325f, 0x5c5394);
    // snow drift at the foot
    pushRock(
      buf,
      r.x + (rnd() - 0.5) * 0.35,
      0.03,
      r.z + r.r * 0.55 + rnd() * 0.2,
      r.r * 1.04,
      0.13,
      r.r * 0.78,
      r.z * 0.2,
      0xc6d4ec,
      0xe6f0fb
    );
    // thick rounded snow cap overhanging the slate
    pushRock(
      buf,
      r.x + (rnd() - 0.5) * 0.16,
      h * 0.99,
      r.z + (rnd() - 0.5) * 0.14,
      r.r * 0.99,
      h * 0.46,
      r.r * 0.9,
      r.z * 0.11,
      0xd0dcee,
      0xf2f7ff
    );
    pushRock(
      buf,
      r.x + (rnd() - 0.5) * 0.26,
      h * 1.16,
      r.z + (rnd() - 0.5) * 0.2,
      r.r * 0.62,
      h * 0.3,
      r.r * 0.58,
      r.x * 0.2,
      0xdde7f6,
      0xf8fbff
    );
    // icicles hanging from the cap lip
    const nIc = quality === 'high' ? 6 : 4;
    for (let k = 0; k < nIc; k++) {
      const a = (k / nIc) * Math.PI * 2 + rnd() * 0.6;
      const rr = r.r * (0.72 + rnd() * 0.2);
      const px = r.x + Math.cos(a) * rr;
      const pz = r.z + Math.sin(a) * rr * 0.9;
      const len = 0.3 + rnd() * 0.55;
      pushPrism(
        iceBuf,
        px,
        h * 0.86,
        pz,
        px + (rnd() - 0.5) * 0.05,
        h * 0.86 - len,
        pz + (rnd() - 0.5) * 0.05,
        0.07 + rnd() * 0.04,
        0.012,
        5,
        0x7db4da,
        0xdcf4ff,
        k * 1.7 + r.x
      );
    }
  }
}

function buildRimChunks(buf: PropBuf, iceBuf: PropBuf, def: FrostIsletDef, quality: 'high' | 'low'): void {
  const rnd = mulberry32(6200 + def.index * 131);
  for (const piece of rimPieces(def)) {
    if (piece.kind === 3) continue;
    const R = boundaryRadius(def.index, piece.mid);
    const cx = def.x + Math.cos(piece.mid) * R;
    const cz = def.z + Math.sin(piece.mid) * R;
    const ox = Math.cos(piece.mid);
    const oz = Math.sin(piece.mid);
    const tx = -oz;
    const tz = ox;
    const span = (piece.a1 - piece.a0) * R;
    const front = Math.sin(piece.mid) > 0.1;
    if (piece.kind === 0) {
      // soft snow lobes riding on the cornice crest for a hand-sculpted lip
      const n = Math.max(1, Math.round(span / 0.75));
      for (let k = 0; k < n; k++) {
        const t = (k + 0.5) / n - 0.5;
        const out = piece.reach * 0.5;
        const px = cx + tx * t * span + ox * out;
        const pz = cz + tz * t * span + oz * out;
        pushRock(
          buf,
          px,
          0.055,
          pz,
          0.36 + rnd() * 0.14,
          0.07 + rnd() * 0.03,
          0.26 + rnd() * 0.08,
          piece.seed * 9 + k,
          0xe8f0fb,
          0xf8fbff
        );
      }
      if (!front && quality === 'high' && rnd() < 0.3) {
        // small ice drape trickling over the cornice lip
        const px = cx + ox * (piece.reach * 0.95);
        const pz = cz + oz * (piece.reach * 0.95);
        pushPrism(
          iceBuf,
          px,
          0.02,
          pz,
          px + ox * 0.04,
          -0.45 - rnd() * 0.3,
          pz + oz * 0.04,
          0.16,
          0.05,
          5,
          0x7cb8de,
          0xd4f0fc,
          piece.seed * 5
        );
      }
    } else if (piece.kind === 1) {
      // blue ice shelf protruding out and down, hung with icicles
      pushRimShelf(iceBuf, cx, cz, ox, oz, Math.min(0.62, span * 0.42), piece.reach, piece.seed, rnd, front);
    } else if (piece.kind === 2) {
      // few jagged slate teeth on the sides and back rim
      const n = 2 + Math.floor(rnd() * 2);
      for (let k = 0; k < n; k++) {
        const t = n === 1 ? 0 : (k / (n - 1) - 0.5) * span * 0.68;
        const bx = cx + tx * t - ox * 0.08;
        const bz = cz + tz * t - oz * 0.08;
        const h = 0.55 + rnd() * 0.8;
        const lean = 0.2 + rnd() * 0.32;
        pushPrism(
          buf,
          bx,
          -0.38,
          bz,
          bx + ox * lean + tx * (rnd() - 0.5) * 0.2,
          h,
          bz + oz * lean + tz * (rnd() - 0.5) * 0.2,
          0.22 + rnd() * 0.13,
          0.025,
          6,
          0x37325f,
          0x6f65aa,
          piece.seed * 7 + k
        );
        pushRock(buf, bx + ox * 0.04, 0.04, bz + oz * 0.04, 0.44, 0.14, 0.38, k + piece.seed, 0xe2ecf9, 0xf8fbff);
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
  const copperLight = 0xffd08a;
  const copperDark = 0x7c4a30;
  const verdigris = 0x4fa390;
  const verdigrisLight = 0x8fd6c0;
  const sides = 10;
  // crown loop
  pushPrism(buf, 0, 0.06, 0, 0, -0.12, 0, 0.075, 0.06, 6, copperDark, copper, 0.4);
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
      const a = rings[r]![s]!;
      const b = rings[r]![s1]!;
      const c2 = rings[r + 1]![s1]!;
      const d = rings[r + 1]![s]!;
      // verdigris patina in the upper grooves and warm polished highlight on the shoulder
      const ang = ((s + 0.5) / sides) * Math.PI * 2;
      const patina = Math.max(0, 1 - Math.abs(t - 0.24) * 5.5) * 0.85 + Math.max(0, 1 - Math.abs(t - 0.72) * 8) * 0.5;
      const drip = 0.5 + 0.5 * Math.sin(ang * 3 + 1.2);
      const baseC = mixHex(copperDark, copper, 0.3 + 0.55 * t);
      const c = baseC
        .clone()
        .lerp(patina > 0.25 ? mixHex(verdigris, verdigrisLight, drip) : baseC, Math.min(0.9, patina));
      c.multiplyScalar(0.84 + 0.22 * Math.sin(s * 2.0 + r * 1.3));
      if (Math.abs(t - 0.52) < 0.14) c.lerp(col(copperLight), 0.35 * (0.5 + 0.5 * Math.sin(ang * 2 + 0.7)));
      pushQuad(buf, a, b, c2, d, c);
    }
  }
  // warm polished rim ring
  for (let s = 0; s < sides; s++) {
    const s1 = (s + 1) % sides;
    const rimC = mixHex(copper, copperLight, 0.65 + 0.25 * Math.sin(s * 1.9));
    pushTri(buf, rings[rings.length - 1]![s]!, rings[rings.length - 1]![s1]!, [0, -0.92, 0], rimC);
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

function createWaterfallMesh(quality: 'high' | 'low'): THREE.Mesh {
  const w = FROST_LANDMARKS.waterfall;
  const f: Frame = { x: w.x, y: 0, z: w.z, a: w.angle };
  const cols = quality === 'high' ? 46 : 26;
  const rows = 16;
  const topY = w.height * 0.92;
  const botY = -0.18;
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const rnd = mulberry32(9152);
  const colsJitter: number[] = [];
  for (let c = 0; c <= cols; c++) colsJitter.push(rnd());
  for (let r = 0; r <= rows; r++) {
    const v = r / rows;
    for (let c = 0; c <= cols; c++) {
      const u = c / cols;
      const xNorm = (u - 0.5) * 2;
      const halfW = w.width * 0.5 * (0.99 - 0.1 * v);
      const lx = xNorm * halfW;
      const fold =
        Math.sin(xNorm * 10.5 + 0.6) * 0.26 + Math.sin(xNorm * 23.0 + 1.7) * 0.08 + Math.sin(xNorm * 4.2 + 0.2) * 0.1;
      const lz = 0.0 - 0.8 * xNorm * xNorm + (0.22 + 0.78 * v) * fold;
      const topDrop = 0.3 * xNorm * xNorm;
      const bottomDrop = 0.16 + 0.3 * (0.5 + 0.5 * Math.sin(xNorm * 7.3 + 0.9)) + 0.12 * colsJitter[c]!;
      const y0 = topY - topDrop;
      const y1 = botY - bottomDrop;
      const y = r === 0 ? y0 : r === rows ? y1 : y0 + (y1 - y0) * v;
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
      uNoiseTex: NOISE_TEXTURE_UNIFORM,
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
        float xn = (u - 0.5) * 2.0;

        // rounded vertical folds of frozen water
        float fold = cos(xn * 10.5 + 0.6) * 0.62 + cos(xn * 23.0 + 1.7) * 0.3 + cos(xn * 4.2 + 0.2) * 0.35;
        float crest = smoothstep(-0.25, 0.9, fold);
        float valley = smoothstep(0.05, 0.9, -fold);
        float colN = frostFbm(vec2(u * 22.0 + sin(v * 2.0) * 0.2, v * 1.2));
        float rib = frostFbm(vec2(u * 38.0, v * 0.8 + 1.0));
        vec3 deep = ${glslHex(0x2d7898)};
        vec3 mid = ${glslHex(0x5fb0ce)};
        vec3 light = ${glslHex(0xbfe9f8)};
        vec3 white = ${glslHex(0xf2fbff)};
        vec3 col = mix(mid, light, crest * 0.72);
        col = mix(col, deep, valley * 0.68);
        // soft vertical streaks and inner cracks
        col = mix(col, light, smoothstep(0.55, 0.9, rib) * 0.3);
        col = mix(col, deep * 0.9, smoothstep(0.55, 0.9, 1.0 - colN) * 0.3);
        vec2 cp = vec2(u * 18.0 + v * 1.7, v * 7.0 - u * 3.0);
        cp += vec2(frostFbm(cp * 1.4 + 2.0), frostFbm(cp * 1.4 + 7.0)) * 0.7;
        float crack = 1.0 - smoothstep(0.0, 0.05, abs(frostFbm(cp * 2.1) * 2.0 - 1.0));
        col = mix(col, white, crack * 0.42 * smoothstep(0.08, 0.3, v));
        // frozen glints
        float spark = pow(max(0.0, sin(v * 150.0 + u * 60.0 + colN * 16.0)), 14.0);
        col += white * spark * (0.24 + 0.16 * lb);
        // snow crest along the lip and icy spray at the foot
        float crestSnow = 1.0 - smoothstep(0.0, 0.085, v + 0.02 * sin(xn * 9.0));
        col = mix(col, ${glslHex(0xe8f4fd)}, crestSnow * 0.86);
        float baseSpray = smoothstep(0.8, 1.0, v) * smoothstep(0.38, 0.82, colN);
        col = mix(col, ${glslHex(0xd2e9f8)}, baseSpray * (0.36 + 0.24 * lb));
        // bright rounded edges
        float edge = smoothstep(0.82, 1.0, abs(xn));
        col = mix(col, ${glslHex(0xa8dcee)}, edge * 0.4);
        // meltwater streams when time moves again, with mist glow at the foot
        float streamN = frostNoise(vec2(u * 24.0, v * 2.4 + 2.0));
        float flow = sin(v * 22.0 + streamN * 5.0 - lt * 5.6 + u * 8.0) * 0.5 + 0.5;
        float streamMask = smoothstep(0.46, 0.74, rib + streamN * 0.16) * smoothstep(0.08, 0.26, v);
        float cascade = smoothstep(0.42, 0.9, flow) * streamMask;
        vec3 water = mix(${glslHex(0x3f94bc)}, ${glslHex(0xa8e8f2)}, smoothstep(0.35, 0.9, flow));
        water = mix(water, ${glslHex(0xf4fdff)}, smoothstep(0.85, 0.99, flow) * 0.5);
        col = mix(col, water, cascade * lb * 0.66);
        col = mix(col, water, smoothstep(0.0, 0.4, lb) * smoothstep(0.78, 0.98, v) * smoothstep(0.4, 0.8, colN) * 0.4);
        col = mix(col * vec3(0.74, 0.78, 0.95), col * vec3(1.02, 1.0, 0.98), smoothstep(0.1, 0.9, lb));
        col += ${glslHex(0x8fe4ee)} * cascade * lb * 0.12;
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

function createRoseWindowMesh(): THREE.Mesh {
  const p = FROST_LANDMARKS.palace;
  const f: Frame = { x: p.x, y: 0, z: p.z, a: p.angle };
  const geo = new THREE.CircleGeometry(1.18, 48);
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
        vUv = uv * 2.0 - 1.0;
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
      void main() {
        vec2 q = vUv;
        float r = length(q);
        if (r > 1.0) discard;
        float a = atan(q.y, q.x);
        float aa = fwidth(r) * 1.1 + 0.006;
        float b = uBloom[4];
        float waveR = b * (uIsletRadius[4] * 1.2 + 4.0);
        float d = distance(vWPos.xz, uCenter[4]);
        float lb = (1.0 - smoothstep(waveR - 1.8, waveR + 1.8, d)) * smoothstep(0.0, 0.08, b);
        float pulse = 0.86 + 0.14 * sin(uClock[4] * lb * 0.9);
        // warm light behind the tracery
        vec3 amber = mix(${glslHex(0xe06a4e)}, ${glslHex(0xffd27a)}, smoothstep(1.0, 0.08, r));
        amber = mix(amber, ${glslHex(0xfff2c8)}, exp(-r * r * 4.5) * 0.75);
        amber *= (0.62 + 0.42 * lb) * pulse;
        // six-fold snowflake tracery
        float sec = 6.2831853 / 6.0;
        float ang = mod(a + sec * 0.5, sec) - sec * 0.5;
        vec2 pp = vec2(cos(ang), sin(ang)) * r;
        float lw = 0.042;
        float arm = (1.0 - smoothstep(lw, lw + aa * 1.5, abs(pp.y))) * step(0.08, pp.x) * step(pp.x, 0.94);
        float snow = arm;
        for (int k = 0; k < 3; k++) {
          float x0 = 0.3 + float(k) * 0.22;
          float len = 0.26 - float(k) * 0.04;
          vec2 rel = pp - vec2(x0, 0.0);
          float ca = 0.5;
          float sa = 0.866;
          vec2 b1 = vec2(ca * rel.x + sa * rel.y, -sa * rel.x + ca * rel.y);
          vec2 b2 = vec2(ca * rel.x - sa * rel.y, sa * rel.x + ca * rel.y);
          float br = max(
            (1.0 - smoothstep(lw * 0.72, lw * 0.72 + aa * 1.5, abs(b1.y))) * step(0.0, b1.x) * step(b1.x, len),
            (1.0 - smoothstep(lw * 0.72, lw * 0.72 + aa * 1.5, abs(b2.y))) * step(0.0, b2.x) * step(b2.x, len)
          );
          snow = max(snow, br);
        }
        float ring1 = 1.0 - smoothstep(lw * 0.9, lw * 0.9 + aa * 1.5, abs(r - 0.92));
        float ring2 = 1.0 - smoothstep(lw * 0.62, lw * 0.62 + aa * 1.5, abs(r - 0.62));
        float hub = 1.0 - smoothstep(0.15, 0.17 + aa, r);
        float tip = 1.0 - smoothstep(0.07, 0.09 + aa, length(vec2(pp.x - 0.86, pp.y)));
        snow = clamp(max(max(snow, ring1), max(ring2, max(hub, tip))), 0.0, 1.0);
        vec3 tracery = mix(${glslHex(0xcfe6f8)}, ${glslHex(0xf6fcff)}, clamp(lb * 0.6 + 0.2, 0.0, 1.0));
        vec3 col = mix(amber, tracery, snow);
        float rimDark = smoothstep(0.93, 1.0, r);
        col = mix(col, ${glslHex(0x4a8cb4)}, rimDark * 0.8);
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  mat.customProgramCacheKey = () => 'frost_rose_window';
  const mesh = new THREE.Mesh(geo, mat);
  const wp = framePoint(f, 0, 3.98, 0.95);
  mesh.position.set(wp[0], wp[1], wp[2]);
  mesh.rotation.y = Math.PI / 2 - f.a;
  mesh.name = 'frost_rose_window';
  mesh.frustumCulled = false;
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  mesh.userData.fadeNearFocus = true;
  return mesh;
}

export function createFrostProps(quality: 'high' | 'low'): FrostPropsView {
  const root = new THREE.Group();
  root.name = 'frost_props';
  const buf = newBuf();
  const iceBuf = newBuf();

  buildGate(buf);
  buildEchoStone(buf);
  buildBasaltChunks(buf);
  buildShrine(buf);
  buildBellsFrames(buf);
  buildWaterfallCliff(buf, iceBuf, quality);
  buildPalace(iceBuf, buf, quality);
  buildArenaLanterns(buf);
  buildRocks(buf, iceBuf, quality);
  for (const def of FROST_ISLET_DEFS) buildRimChunks(buf, iceBuf, def, quality);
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

  const iceGeo = bufToGeometry(iceBuf);
  const iceMat = createFrostToonMaterial({
    vertexColors: true,
    flatShading: true,
    islet: -2,
    rim: 0.42,
    glowAttr: true,
    glowStrength: 1.75,
    snowDust: 0.1,
    ice: true,
    side: THREE.DoubleSide,
    fadeNearFocus: true,
  });
  const iceMesh = new THREE.Mesh(iceGeo, iceMat);
  iceMesh.name = 'frost_ice_props';
  iceMesh.castShadow = true;
  iceMesh.receiveShadow = true;
  iceMesh.userData.fadeNearFocus = true;
  root.add(iceMesh);

  const flags = createFlagsMesh();
  root.add(flags);

  const waterfall = createWaterfallMesh(quality);
  root.add(waterfall);

  const rose = createRoseWindowMesh();
  root.add(rose);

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
