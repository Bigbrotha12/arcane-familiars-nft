import * as THREE from 'three';
import type { EmberIsletDef, ForgeSpot } from './layout.ts';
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
  PATH_WIDTH,
  POOL_RIM,
  boundaryRadius,
  channelDistance,
  insideIslet,
  pathDistanceAt,
} from './layout.ts';
import { createEmberToonMaterial } from './toon.ts';
import { EMBER_UNIFORMS, glslHex } from './uniforms.ts';
import { mulberry32 } from '../noise.ts';

export interface PropCollider {
  x: number;
  z: number;
  r: number;
}

export interface EmberPropsView {
  root: THREE.Group;
  colliders: PropCollider[];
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

const C = {
  basaltDark: 0x342832,
  basaltMid: 0x493740,
  basaltLight: 0x614a52,
  basaltTop: 0x7a5b5a,
  basaltCool: 0x4d4358,
  obsidian: 0x2b2334,
  obsidianMid: 0x3f344e,
  obsidianEdge: 0x6b5b84,
  ironDark: 0x3f3442,
  ironMid: 0x544655,
  ironLight: 0x6b5863,
  copper: 0xb36c3f,
  copperLight: 0xe09a5c,
  copperDark: 0x7a4831,
  copperBright: 0xf0b374,
  bronze: 0x94603c,
  bronzeLight: 0xc88752,
  brass: 0xdfa55f,
  steel: 0x9c93a8,
  steelLight: 0xc8bfd0,
  slag: 0x2c2433,
  slagMid: 0x3c3146,
  slagAmber: 0xe48434,
  slagGold: 0xffbe62,
  slagDeep: 0x8a4d2e,
  ashMound: 0x6f687e,
  ashMoundLight: 0x8c8499,
  coal: 0x341c20,
  crystalA: 0xd8d0f4,
  crystalB: 0xaba2df,
  crystalC: 0x7a70b4,
  crystalDeep: 0x534a8c,
  crystalGlow: 0x8ff0e0,
} as const;

interface EmberLandmark {
  readonly islet: number;
  readonly kind: 'rack' | 'kettles' | 'chimney';
  readonly x: number;
  readonly z: number;
  readonly radius: number;
}

const EMBER_LANDMARKS: readonly EmberLandmark[] = [
  { islet: 1, kind: 'rack', x: 27.7, z: -12.34, radius: 3.4 },
  { islet: 2, kind: 'kettles', x: 42.91, z: -62.92, radius: 3.7 },
  { islet: 3, kind: 'chimney', x: -7.5, z: -78.5, radius: 3.5 },
];

const HEARTH_ANVIL = { x: -56.2, z: -48.2, radius: 2.5 };
const HEARTH_HAMMER = { x: -35.4, z: -52.2, radius: 2.1 };

const colCache = new Map<number, THREE.Color>();
function col(hex: number): THREE.Color {
  let c = colCache.get(hex);
  if (!c) {
    c = new THREE.Color(hex);
    colCache.set(hex, c);
  }
  return c;
}
function lerpCol(a: number, b: number, t: number): THREE.Color {
  return col(a).clone().lerp(col(b), t);
}

function pushVert(buf: PropBuf, x: number, y: number, z: number, c: THREE.Color, glow = 0): number {
  const i = buf.pos.length / 3;
  buf.pos.push(x, y, z);
  buf.col.push(c.r, c.g, c.b);
  buf.glow.push(glow);
  return i;
}

function pushTri(
  buf: PropBuf,
  a: [number, number, number],
  b: [number, number, number],
  c: [number, number, number],
  color: THREE.Color,
  glow = 0
): void {
  const i0 = pushVert(buf, a[0], a[1], a[2], color, glow);
  const i1 = pushVert(buf, b[0], b[1], b[2], color, glow);
  const i2 = pushVert(buf, c[0], c[1], c[2], color, glow);
  buf.idx.push(i0, i1, i2);
}

function pushQuad(
  buf: PropBuf,
  a: [number, number, number],
  b: [number, number, number],
  c: [number, number, number],
  d: [number, number, number],
  color: THREE.Color,
  glow = 0
): void {
  pushTri(buf, a, b, c, color, glow);
  pushTri(buf, a, c, d, color, glow);
}

type V3 = [number, number, number];

function dot3(a: V3, b: V3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

/** Box with arbitrary orthonormal axes (u, v, w as unit vectors) and half extents. */
function pushOBB(
  buf: PropBuf,
  cx: number,
  cy: number,
  cz: number,
  u: V3,
  v: V3,
  w: V3,
  hx: number,
  hy: number,
  hz: number,
  color: THREE.Color,
  glow = 0
): void {
  const cs = [
    [-1, -1, -1],
    [1, -1, -1],
    [1, 1, -1],
    [-1, 1, -1],
    [-1, -1, 1],
    [1, -1, 1],
    [1, 1, 1],
    [-1, 1, 1],
  ] as const;
  const p: V3[] = cs.map(([sx, sy, sz]) => [
    cx + u[0] * sx * hx + v[0] * sy * hy + w[0] * sz * hz,
    cy + u[1] * sx * hx + v[1] * sy * hy + w[1] * sz * hz,
    cz + u[2] * sx * hx + v[2] * sy * hy + w[2] * sz * hz,
  ]);
  const faces: [number, number, number, number, V3][] = [
    [0, 1, 2, 3, [-w[0], -w[1], -w[2]]],
    [5, 4, 7, 6, [w[0], w[1], w[2]]],
    [4, 0, 3, 7, [-u[0], -u[1], -u[2]]],
    [1, 5, 6, 2, [u[0], u[1], u[2]]],
    [3, 2, 6, 7, [v[0], v[1], v[2]]],
    [4, 5, 1, 0, [-v[0], -v[1], -v[2]]],
  ];
  const light: V3 = [-0.42, 0.74, 0.52];
  for (const [a, b, c, d, n] of faces) {
    const shade = 0.82 + 0.24 * Math.max(0, dot3(n, light));
    const fc = color.clone().multiplyScalar(shade);
    pushQuad(buf, p[a]!, p[b]!, p[c]!, p[d]!, fc, glow);
  }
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
  color: THREE.Color,
  glow = 0
): void {
  const cyw = Math.cos(yaw);
  const syw = Math.sin(yaw);
  const u: V3 = [cyw, 0, -syw];
  const v: V3 = [0, 1, 0];
  const w: V3 = [syw, 0, cyw];
  pushOBB(buf, cx, cy, cz, u, v, w, hx, hy, hz, color, glow);
}

/** Chunky hexagonal prism between two points (basalt columns, stubs, pipe segments). */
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
  glow = 0,
  capTop = true,
  capBottom = false,
  ringSegments = 3
): void {
  const dx = bx - ax;
  const dy = by - ay;
  const dz = bz - az;
  const len = Math.hypot(dx, dy, dz) || 1;
  const ty = dy / len;
  const tx = dx / len;
  const tz = dz / len;
  // pick a perpendicular basis
  const vertical = Math.abs(ty) > 0.92;
  let sx = vertical ? 1 : -tz;
  const sy = 0;
  let sz = vertical ? 0 : tx;
  const sl = Math.hypot(sx, sy, sz) || 1;
  sx /= sl;
  sz /= sl;
  // second basis = T x S
  const ux = ty * sz - tz * sy;
  const uy = tz * sx - tx * sz;
  const uz = tx * sy - ty * sx;
  const bodyA = new THREE.Color(bodyHex);
  const bodyB = bodyA.clone().multiplyScalar(0.8);
  const topC = new THREE.Color(topHex);
  const rings = ringSegments;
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
      const lump = 1 + 0.1 * Math.sin(a * 3 + seed * 2.1 + k * 1.3) + 0.05 * Math.sin(a * 5 - seed + k);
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
  const cxT = bx;
  const cyT = by;
  const czT = bz;
  const topJit = 0.05 * r1;
  for (let s = 0; s < sides; s++) {
    const s1 = (s + 1) % sides;
    const shade = topC.clone().multiplyScalar(0.9 + 0.16 * Math.sin(s * 2.3 + seed));
    if (capTop) {
      pushTri(buf, topPts[s]!, topPts[s1]!, [cxT, cyT + topJit, czT], shade, glow);
    }
  }
  if (capBottom) {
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
        .lerp(top, Math.sin(t * Math.PI) * 0.7)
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
  glow = 0,
  endCaps = true
): void {
  const dx = bx - ax;
  const dy = by - ay;
  const dz = bz - az;
  const len = Math.hypot(dx, dy, dz) || 1;
  const tx = dx / len;
  const ty = dy / len;
  const tz = dz / len;
  let sx = 1;
  const sy = 0;
  let sz = 0;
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
  if (endCaps) {
    const ca = base.clone().multiplyScalar(1.06);
    for (let s = 0; s < sides; s++) {
      const s1 = (s + 1) % sides;
      pushTri(buf, ringA[s1]!, ringA[s]!, [ax, ay, az], ca, glow);
      pushTri(buf, ringB[s]!, ringB[s1]!, [bx, by, bz], ca, glow);
    }
  }
}

function pushRing(
  buf: PropBuf,
  cx: number,
  cy: number,
  cz: number,
  normal: V3,
  radius: number,
  tubeR: number,
  colorHex: number,
  glow = 0,
  segs = 12,
  sides = 5
): void {
  // orthonormal basis around normal
  const [nx, ny, nz] = normal;
  const nl = Math.hypot(nx, ny, nz) || 1;
  const N: V3 = [nx / nl, ny / nl, nz / nl];
  const ref: V3 = Math.abs(N[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
  const T: V3 = [N[1] * ref[2] - N[2] * ref[1], N[2] * ref[0] - N[0] * ref[2], N[0] * ref[1] - N[1] * ref[0]];
  const tl = Math.hypot(T[0], T[1], T[2]) || 1;
  T[0] /= tl;
  T[1] /= tl;
  T[2] /= tl;
  const B: V3 = [N[1] * T[2] - N[2] * T[1], N[2] * T[0] - N[0] * T[2], N[0] * T[1] - N[1] * T[0]];
  const base = col(colorHex);
  const loops: V3[][] = [];
  for (let i = 0; i <= segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    const ca = Math.cos(a) * radius;
    const sa = Math.sin(a) * radius;
    const px = cx + T[0] * ca + B[0] * sa;
    const py = cy + T[1] * ca + B[1] * sa;
    const pz = cz + T[2] * ca + B[2] * sa;
    // radial dir
    const rx = T[0] * Math.cos(a) + B[0] * Math.sin(a);
    const ry = T[1] * Math.cos(a) + B[1] * Math.sin(a);
    const rz = T[2] * Math.cos(a) + B[2] * Math.sin(a);
    const ring: V3[] = [];
    for (let s = 0; s < sides; s++) {
      const b = (s / sides) * Math.PI * 2;
      const cb = Math.cos(b) * tubeR;
      const sb = Math.sin(b) * tubeR;
      ring.push([px + rx * cb + N[0] * sb, py + ry * cb + N[1] * sb, pz + rz * cb + N[2] * sb]);
    }
    loops.push(ring);
  }
  for (let i = 0; i < segs; i++) {
    for (let s = 0; s < sides; s++) {
      const s1 = (s + 1) % sides;
      const c = base.clone().multiplyScalar(0.8 + 0.24 * Math.sin(i * 1.3 + s * 1.9));
      pushQuad(buf, loops[i]![s]!, loops[i]![s1]!, loops[i + 1]![s1]!, loops[i + 1]![s]!, c, glow);
    }
  }
}

function normalize3(x: number, y: number, z: number): V3 {
  const l = Math.hypot(x, y, z) || 1;
  return [x / l, y / l, z / l];
}

function cross3(a: V3, b: V3): V3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

function nrm(v: V3): V3 {
  return normalize3(v[0], v[1], v[2]);
}

function addChainLink(
  buf: PropBuf,
  cx: number,
  cy: number,
  cz: number,
  dir: V3,
  side: V3,
  major: number,
  minor: number,
  tube: number,
  colorHex: number,
  glow = 0
): void {
  // oval link: sample an ellipse and sweep a square-ish tube
  const segs = 8;
  const sides = 4;
  const base = col(colorHex);
  const N = nrm(cross3(dir, side));
  const loops: V3[][] = [];
  for (let i = 0; i <= segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    const ca = Math.cos(a) * major;
    const sa = Math.sin(a) * minor;
    const px = cx + dir[0] * ca + side[0] * sa;
    const py = cy + dir[1] * ca + side[1] * sa;
    const pz = cz + dir[2] * ca + side[2] * sa;
    const rx = normalize3(side[0] * Math.cos(a), side[1] * Math.cos(a), side[2] * Math.cos(a));
    const ring: V3[] = [];
    for (let s = 0; s < sides; s++) {
      const b = (s / sides) * Math.PI * 2;
      ring.push([
        px + rx[0] * Math.cos(b) * tube + N[0] * Math.sin(b) * tube,
        py + rx[1] * Math.cos(b) * tube + N[1] * Math.sin(b) * tube,
        pz + rx[2] * Math.cos(b) * tube + N[2] * Math.sin(b) * tube,
      ]);
    }
    loops.push(ring);
  }
  for (let i = 0; i < segs; i++) {
    for (let s = 0; s < sides; s++) {
      const s1 = (s + 1) % sides;
      const c = base.clone().multiplyScalar(0.8 + 0.24 * Math.sin(i * 1.7 + s * 2.1));
      pushQuad(buf, loops[i]![s]!, loops[i]![s1]!, loops[i + 1]![s1]!, loops[i + 1]![s]!, c, glow);
    }
  }
}

function addChain(
  buf: PropBuf,
  pts: readonly V3[],
  linkLen: number,
  linkW: number,
  tube: number,
  colorHex: number,
  glow = 0
): void {
  // iterate along polyline segments, placing alternating oriented links
  let carry = 0;
  let flip = false;
  const step = linkLen * 0.72;
  for (let s = 0; s < pts.length - 1; s++) {
    const a = pts[s]!;
    const b = pts[s + 1]!;
    const segLen = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    const dir = normalize3(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    let t = carry;
    const upRef: V3 = [0.12, 1, 0.08];
    const sideA = nrm(cross3(dir, upRef));
    const sideB = nrm(cross3(dir, sideA));
    while (t <= segLen) {
      const cx = a[0] + dir[0] * t;
      const cy = a[1] + dir[1] * t;
      const cz = a[2] + dir[2] * t;
      const side = flip ? sideB : sideA;
      addChainLink(buf, cx, cy, cz, dir, side, linkLen * 0.5, linkW * 0.5, tube, colorHex, glow);
      flip = !flip;
      t += step;
    }
    carry = t - segLen;
  }
}

// ---------------------------------------------------------------------------
// Landmark builders
// ---------------------------------------------------------------------------

function buildPoolRims(buf: PropBuf, defs: readonly EmberIsletDef[]): void {
  const rnd = mulberry32(5110);
  for (let i = 0; i < defs.length; i++) {
    const pools = EMBER_POOLS[i]!;
    const channels = EMBER_CHANNELS[i]!;
    for (const p of pools) {
      const gaps: number[] = [];
      for (const ch of channels) {
        const ex =
          Math.hypot(ch.ax - p.x, ch.az - p.z) <= Math.hypot(ch.bx - p.x, ch.bz - p.z)
            ? [ch.ax, ch.az]
            : [ch.bx, ch.bz];
        gaps.push(Math.atan2(ex[1]! - p.z, ex[0]! - p.x));
      }
      const n = 22;
      for (let k = 0; k < n; k++) {
        const ang = (k / n) * Math.PI * 2 + (rnd() - 0.5) * 0.06;
        let skip = false;
        for (const g of gaps) {
          let d = ang - g;
          while (d > Math.PI) d -= Math.PI * 2;
          while (d < -Math.PI) d += Math.PI * 2;
          if (Math.abs(d) < 0.46) skip = true;
        }
        if (skip) continue;
        if (rnd() < 0.05) continue;
        const rr = p.r + 0.34 + rnd() * 0.17;
        const bx = p.x + Math.cos(ang) * rr;
        const bz = p.z + Math.sin(ang) * rr;
        const h = 0.15 + rnd() * 0.18;
        const r = 0.2 + rnd() * 0.09;
        const lean = (rnd() - 0.5) * 0.12;
        const shade = rnd();
        const bodyHex = shade > 0.45 ? C.basaltMid : C.basaltDark;
        const topHex = shade > 0.5 ? C.basaltTop : C.basaltLight;
        pushPrism(
          buf,
          bx,
          -0.04,
          bz,
          bx + Math.cos(ang) * lean,
          h,
          bz + Math.sin(ang) * lean,
          r,
          r * 0.86,
          6,
          bodyHex,
          topHex,
          k * 1.7 + i * 3.1 + rnd() * 2,
          0,
          true
        );
      }
    }
  }
}

function buildEchoWall(buf: PropBuf, colliders: PropCollider[]): void {
  const angle = EMBER_ECHO.angle;
  const nx = Math.cos(angle);
  const nz = Math.sin(angle);
  const tx = -nz;
  const tz = nx;
  const x = EMBER_ECHO.x;
  const z = EMBER_ECHO.z;
  // curved cooled-slag wall made of overlapping obsidian slabs
  const shards = 8;
  for (let k = 0; k < shards; k++) {
    const t = (k / (shards - 1) - 0.5) * 3.0;
    const curve = -(t * t) * 0.045;
    const cx = x + tx * t + nx * curve;
    const cz = z + tz * t + nz * curve;
    const h = 0.86 + 0.3 * Math.cos((t / 3.0) * Math.PI * 0.9) + (k % 2) * 0.06;
    const w = 0.33;
    const th = 0.17 + (k % 2) * 0.035;
    const yaw = angle + (k - 3.5) * 0.06;
    const cy = Math.cos(yaw);
    const sy = Math.sin(yaw);
    const u: V3 = [cy, 0, -sy];
    const v: V3 = [0, 1, 0];
    const wv: V3 = [sy, 0, cy];
    const c = lerpCol(C.obsidian, C.obsidianMid, 0.25 + (k / shards) * 0.6 + 0.08 * (k % 2));
    pushOBB(buf, cx, h * 0.5 + 0.04, cz, u, v, wv, w, h * 0.5, th, c);
    // lighter slag cap on top
    pushOBB(
      buf,
      cx + nx * 0.02,
      h + 0.07,
      cz + nz * 0.02,
      u,
      v,
      wv,
      w * 0.86,
      0.07,
      th * 0.9,
      lerpCol(C.obsidianEdge, C.basaltTop, 0.4)
    );
    // warm fracture veins on the face
    if (k % 2 === 0) {
      const vx = cx + nx * (th + 0.015);
      const vz = cz + nz * (th + 0.015);
      pushQuad(
        buf,
        [vx - tx * 0.035, 0.14, vz - tz * 0.035],
        [vx + tx * 0.035, 0.14, vz + tz * 0.035],
        [vx + tx * 0.02 + nx * 0.015, h * 0.74, vz + tz * 0.02 + nz * 0.015],
        [vx - tx * 0.02 + nx * 0.015, h * 0.8, vz - tz * 0.02 + nz * 0.015],
        col(C.obsidianEdge),
        0.3
      );
    }
  }
  // base plinth
  pushBox(buf, x - nx * 0.02, 0.08, z - nz * 0.02, angle, 1.68, 0.1, 0.42, col(C.obsidianMid));
  for (let k = -2; k <= 2; k++) {
    colliders.push({ x: x + tx * k * 0.64, z: z + tz * k * 0.64, r: 0.48 });
  }
}

function makeEchoGlyphMesh(): THREE.Mesh {
  const angle = EMBER_ECHO.angle;
  const nx = Math.cos(angle);
  const nz = Math.sin(angle);
  const tx = -nz;
  const tz = nx;
  const halfW = 1.16;
  const halfH = 0.27;
  const cy = 0.58;
  const off = 0.285;
  const wx = EMBER_ECHO.x + nx * off;
  const wz = EMBER_ECHO.z + nz * off;
  const corners: [number, number, number][] = [
    [wx - tx * halfW, cy - halfH, wz - tz * halfW],
    [wx + tx * halfW, cy - halfH, wz + tz * halfW],
    [wx - tx * halfW, cy + halfH, wz - tz * halfH],
    [wx + tx * halfW, cy + halfH, wz + tz * halfH],
  ];
  const pos: number[] = [];
  const uvs: number[] = [];
  const idx: number[] = [];
  for (let k = 0; k < 4; k++) {
    pos.push(corners[k]![0], corners[k]![1], corners[k]![2]);
    uvs.push(k === 1 || k === 3 ? 1 : 0, k >= 2 ? 1 : 0);
  }
  idx.push(0, 1, 2, 1, 3, 2);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: { uTime: EMBER_UNIFORMS.uTime },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      varying vec2 vUv;
      float h21(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }
      void main() {
        vec2 g = vec2(vUv.x * 10.0, vUv.y * 2.0);
        vec2 id = floor(g);
        vec2 f = fract(g) - 0.5;
        float seed = h21(id + 3.0);
        float kind = floor(h21(id + 9.0) * 4.0);
        float ang = (h21(id + 5.0) - 0.5) * 0.9;
        vec2 q = vec2(f.x * cos(ang) - f.y * sin(ang), f.x * sin(ang) + f.y * cos(ang));
        float d;
        if (kind < 1.0) d = abs(q.y) * 0.8;
        else if (kind < 2.0) d = abs(q.x) * 1.7;
        else if (kind < 3.0) d = length(f) * 1.05;
        else d = min(abs(q.x + 0.15), abs(q.y + 0.2));
        float mark = 1.0 - smoothstep(0.085, 0.15, d);
        mark *= step(0.14, seed) * smoothstep(0.13, 0.22, abs(f.x)) * smoothstep(0.12, 0.22, abs(f.y));
        float frame = 1.0 - smoothstep(0.04, 0.07, min(min(vUv.x, 1.0 - vUv.x) * 3.0, min(vUv.y, 1.0 - vUv.y)));
        float pulse = 0.76 + 0.24 * sin(uTime * 1.7 - vUv.x * 5.0);
        float a = clamp(max(mark, frame * 0.65), 0.0, 1.0) * pulse;
        vec3 c = mix(${glslHex(0xffc46a)}, ${glslHex(0xffe8b8)}, 0.4 + 0.3 * sin(vUv.x * 9.0 + uTime * 0.4));
        if (a < 0.01) discard;
        gl_FragColor = vec4(c * (1.05 + 0.4 * a), a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  mat.customProgramCacheKey = () => 'ember_echo_glyphs';
  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = 4;
  mesh.name = 'ember_echo_glyphs';
  return mesh;
}

function buildCrystalStair(colliders: PropCollider[]): THREE.Mesh {
  const buf = newBuf();
  const angle = EMBER_STAIR.angle;
  const dirX = Math.cos(angle);
  const dirZ = Math.sin(angle);
  const tx = -dirZ;
  const tz = dirX;
  const baseX = EMBER_STAIR.x;
  const baseZ = EMBER_STAIR.z;
  const steps = 9;
  const stepDepth = 0.94;
  const stepRise = 0.5;
  const halfW = 1.5;
  const pale = col(C.crystalA);
  const mid = col(C.crystalB);
  const shade = col(C.crystalC);
  const deep = col(C.crystalDeep);

  for (let k = 0; k < steps; k++) {
    const cx = baseX + dirX * (k * stepDepth);
    const cz = baseZ + dirZ * (k * stepDepth);
    const topY = 0.22 + k * stepRise;
    const w = halfW * (1 - k * 0.012);
    const hd = stepDepth * 0.44;
    const th = 0.16;
    const yaw = angle;
    const cy = Math.cos(yaw);
    const sy = Math.sin(yaw);
    const u: V3 = [cy, 0, -sy];
    const wv: V3 = [sy, 0, cy];
    const v: V3 = [0, 1, 0];
    const topC = pale.clone().lerp(mid, 0.25 + 0.35 * (k / steps));
    pushOBB(buf, cx, topY - th, cz, u, v, wv, w, th, hd, topC);
    // bright top bevel highlight
    pushBox(buf, cx, topY - 0.03, cz, yaw, w * 0.9, 0.025, hd * 0.78, pale.clone().lerp(col(C.crystalGlow), 0.18));
    // glowing under-edge strip
    pushBox(buf, cx, topY - th * 2 - 0.03, cz, yaw, w * 0.72, 0.035, hd * 0.6, col(C.crystalGlow), 0.5);
  }
  // side crystal shards rising beside the stair
  const rnd = mulberry32(880);
  for (let k = 0; k < 8; k++) {
    const side = k % 2 === 0 ? 1 : -1;
    const along = 0.6 + Math.floor(k / 2) * 1.75;
    const cx = baseX + dirX * along + tx * side * (halfW + 0.32 + rnd() * 0.3);
    const cz = baseZ + dirZ * along + tz * side * (halfW + 0.32 + rnd() * 0.3);
    const h = 0.7 + rnd() * 1.1 + along * 0.12;
    const lean = (rnd() - 0.5) * 0.4;
    pushPrism(
      buf,
      cx,
      0.25 + along * 0.25,
      cz,
      cx + tx * side * lean * 0.6 + dirX * lean * 0.2,
      0.25 + along * 0.25 + h,
      cz + tz * side * lean * 0.6 + dirZ * lean * 0.2,
      0.22 + rnd() * 0.1,
      0.13,
      5,
      C.crystalC,
      C.crystalA,
      k * 1.9 + 0.3,
      0.35,
      true
    );
  }
  // crystal lantern at the top of the flight
  const topK = steps - 1;
  const lx = baseX + dirX * (topK * stepDepth) + dirX * 0.5;
  const lz = baseZ + dirZ * (topK * stepDepth) + dirZ * 0.5;
  const ly = 0.35 + topK * stepRise + 1.5;
  pushRock(buf, lx, ly, lz, 0.42, 0.55, 0.42, 1.7, C.crystalB, C.crystalA, 0.8);
  void shade;
  void deep;

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(buf.pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(buf.col, 3));
  geo.setAttribute('aGlow', new THREE.Float32BufferAttribute(buf.glow, 1));
  geo.setIndex(buf.idx);
  geo.computeVertexNormals();
  const mat = createEmberToonMaterial({
    vertexColors: true,
    flatShading: true,
    islet: -1,
    rim: 0.3,
    glowAttr: true,
    glowStrength: 1.1,
    ashDust: 0,
    fog: true,
  });
  mat.emissive = new THREE.Color(0x2a2458);
  mat.emissiveIntensity = 0.45;
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'ember_crystal_stair';
  mesh.castShadow = true;
  mesh.receiveShadow = false;
  colliders.push(
    { x: baseX + tx * 1.5 + dirX * 0.8, z: baseZ + tz * 1.5 + dirZ * 0.8, r: 0.5 },
    { x: baseX - tx * 1.5 + dirX * 0.8, z: baseZ - tz * 1.5 + dirZ * 0.8, r: 0.5 }
  );
  return mesh;
}

function buildAnvil(buf: PropBuf, x: number, z: number, yaw: number, scale: number, colliders: PropCollider[]): void {
  const cyw = Math.cos(yaw);
  const syw = Math.sin(yaw);
  const u: V3 = [cyw, 0, -syw];
  const v: V3 = [0, 1, 0];
  const w: V3 = [syw, 0, cyw];
  const iron = col(C.ironDark);
  const ironMid = col(C.ironMid);
  const ironLight = col(C.ironLight);
  const copper = col(C.copper);
  // ash mound swallowing the base
  pushRock(buf, x, 0.05, z, 2.5 * scale, 0.38 * scale, 1.8 * scale, 0.7, C.ashMound, C.ashMoundLight);
  // base plinth (tilted a little, half sunk)
  pushOBB(buf, x, 0.28 * scale, z, u, v, w, 1.34 * scale, 0.28 * scale, 0.72 * scale, ironMid);
  pushOBB(buf, x, 0.62 * scale, z, u, v, w, 0.68 * scale, 0.36 * scale, 0.46 * scale, iron);
  // copper band around waist
  pushOBB(buf, x, 0.58 * scale, z, u, v, w, 0.74 * scale, 0.07 * scale, 0.5 * scale, copper);
  // top block
  pushOBB(buf, x, 1.08 * scale, z, u, v, w, 1.6 * scale, 0.28 * scale, 0.62 * scale, ironMid);
  // worn bright top face
  const topU: V3 = normalize3(u[0] + 0.09, 0.22, u[2] - 0.04);
  pushOBB(
    buf,
    x - 0.1 * scale * cyw,
    1.36 * scale,
    z + 0.1 * scale * syw,
    topU,
    v,
    w,
    1.5 * scale,
    0.045 * scale,
    0.58 * scale,
    ironLight
  );
  // horn (tapered, pointing along +u)
  const hornBaseX = x + u[0] * 1.5 * scale;
  const hornBaseZ = z + u[2] * 1.5 * scale;
  pushPrism(
    buf,
    hornBaseX,
    1.2 * scale,
    hornBaseZ,
    hornBaseX + u[0] * 1.15 * scale,
    1.34 * scale,
    hornBaseZ + u[2] * 1.15 * scale,
    0.5 * scale,
    0.1 * scale,
    6,
    C.ironDark,
    C.ironLight,
    2.3,
    0
  );
  // broken rear heel chunk lying beside
  const heelX = x - u[0] * (2.0 * scale) + w[0] * 0.9 * scale;
  const heelZ = z - u[2] * (2.0 * scale) + w[2] * 0.9 * scale;
  pushOBB(
    buf,
    heelX,
    0.34 * scale,
    heelZ,
    u,
    normalize3(u[0] * 0.2, 1, 0),
    w,
    0.85 * scale,
    0.34 * scale,
    0.55 * scale,
    ironMid
  );
  pushOBB(
    buf,
    heelX,
    0.22 * scale,
    heelZ + 0.1,
    normalize3(u[0], 0.5, u[2]),
    v,
    w,
    0.6 * scale,
    0.12 * scale,
    0.42 * scale,
    iron
  );
  // glowing cooling seam across the anvil
  pushBox(
    buf,
    x + u[0] * 0.2 * scale,
    1.16 * scale,
    z + u[2] * 0.2 * scale,
    yaw + 0.12,
    0.06 * scale,
    0.02 * scale,
    0.55 * scale,
    col(C.copperLight),
    0.4
  );
  // cooling cracks across the ground
  pushBox(
    buf,
    x - w[0] * 0.9 * scale,
    0.03,
    z - w[2] * 0.9 * scale,
    yaw + 0.6,
    1.15 * scale,
    0.025,
    0.08 * scale,
    col(C.obsidian),
    0.35
  );
  colliders.push({ x: x + u[0] * 0.5 * scale, z: z + u[2] * 0.5 * scale, r: 1.55 * scale });
  colliders.push({ x: x - u[0] * 1.25 * scale, z: z - u[2] * 1.25 * scale, r: 1.0 * scale });
}

function buildRack(buf: PropBuf, x: number, z: number, yaw: number, scale: number, colliders: PropCollider[]): void {
  const cyw = Math.cos(yaw);
  const syw = Math.sin(yaw);
  const u: V3 = [cyw, 0, -syw];
  const w: V3 = [syw, 0, cyw];
  const tiltV: V3 = normalize3(-syw * 0.1, 1, cyw * 0.1);
  const tiltW = normalize3(w[0] * 0.98, 0.1, w[2] * 0.98);
  pushRock(buf, x, 0.02, z, 2.05 * scale, 0.18 * scale, 1.55 * scale, 3.1, C.ashMound, C.ashMoundLight);
  // frame rails
  for (const side of [-1, 1]) {
    const cx = x + tiltW[0] * side * 0.72 * scale;
    const cz = z + tiltW[2] * side * 0.72 * scale;
    pushOBB(buf, cx, 0.42 * scale, cz, u, tiltV, tiltW, 1.8 * scale, 0.09 * scale, 0.1 * scale, col(C.bronze));
  }
  for (let k = -3; k <= 3; k++) {
    const cx = x + u[0] * k * 0.5 * scale;
    const cz = z + u[2] * k * 0.5 * scale;
    pushOBB(buf, cx, 0.38 * scale, cz, u, tiltV, tiltW, 0.055 * scale, 0.055 * scale, 0.78 * scale, col(C.copper));
  }
  // legs
  for (const sx of [-1.35, 1.35]) {
    for (const sz of [-0.6, 0.6]) {
      pushBox(
        buf,
        x + u[0] * sx * scale + w[0] * sz * scale,
        0.16 * scale,
        z + u[2] * sx * scale + w[2] * sz * scale,
        yaw,
        0.09 * scale,
        0.2 * scale,
        0.09 * scale,
        col(C.ironDark)
      );
    }
  }
  // glowing slag ingots cooling on the rack
  const ingots: [number, number, number, number][] = [
    [-0.95, -0.25, 0.52, 0.3],
    [-0.3, 0.22, 0.46, 0.14],
    [0.42, -0.3, 0.58, 0.42],
    [1.02, 0.18, 0.4, 0.1],
    [0.1, -0.55, 0.34, 0.2],
  ];
  for (const [ix, iz, len, glow] of ingots) {
    const cx = x + u[0] * ix * scale + w[0] * iz * scale;
    const cz = z + u[2] * ix * scale + w[2] * iz * scale;
    const ingotCol = lerpCol(C.slag, C.ironMid, 0.45);
    pushOBB(buf, cx, 0.58 * scale, cz, u, tiltV, tiltW, len * 0.5 * scale, 0.1 * scale, 0.16 * scale, ingotCol, glow);
  }
  // cooling crack line on the ground in front
  pushBox(
    buf,
    x - w[0] * 1.2 * scale,
    0.03,
    z - w[2] * 1.2 * scale,
    yaw + 0.3,
    1.2 * scale,
    0.025,
    0.07 * scale,
    col(C.obsidian),
    0.3
  );
  colliders.push({ x, z, r: 1.55 * scale });
}

function buildPipe(buf: PropBuf, x: number, z: number, yaw: number, scale: number, colliders: PropCollider[]): void {
  const cyw = Math.cos(yaw);
  const syw = Math.sin(yaw);
  const ux = cyw;
  const uz = -syw;
  const wx = syw;
  const wz = cyw;
  const r = 0.72 * scale;
  const lift = 0.62 * scale;
  pushRock(buf, x, 0.02, z, 2.7 * scale, 0.24 * scale, 2.1 * scale, 1.9, C.ashMound, C.ashMoundLight);
  const ax = x - ux * 2.4 * scale;
  const az = z - uz * 2.4 * scale;
  const bx = x + ux * 1.6 * scale;
  const bz = z + uz * 1.6 * scale;
  const ay = lift;
  const by = lift - 0.12 * scale;
  pushTube(buf, ax, ay, az, bx, by, bz, r, 10, C.copper, 0, true);
  // flanges
  for (const t of [0.08, 0.48, 0.93]) {
    const fx = ax + (bx - ax) * t;
    const fy = ay + (by - ay) * t;
    const fz = az + (bz - az) * t;
    pushTube(
      buf,
      fx - ux * 0.1 * scale,
      fy,
      fz - uz * 0.1 * scale,
      fx + ux * 0.1 * scale,
      fy,
      fz + uz * 0.1 * scale,
      r * 1.16,
      10,
      C.copperLight,
      0,
      true
    );
  }
  // elbow turning back toward camera side (+w)
  const ex = bx;
  const ez = bz;
  const ey = by;
  const cornerR = 1.05 * scale;
  const nextX = ex + wx * cornerR;
  const nextZ = ez + wz * cornerR;
  pushTube(
    buf,
    ex,
    ey,
    ez,
    ex + wx * 0.3 * scale,
    ey + 0.1 * scale,
    ez + wz * 0.3 * scale,
    r * 0.98,
    10,
    C.copper,
    0,
    false
  );
  pushTube(
    buf,
    ex + wx * 0.28 * scale,
    ey + 0.08 * scale,
    ez + wz * 0.28 * scale,
    nextX,
    ey + 0.28 * scale,
    nextZ,
    r * 0.98,
    10,
    C.copper,
    0,
    true
  );
  // flange on the elbow mouth
  pushTube(
    buf,
    nextX - wx * 0.12 * scale,
    ey + 0.27 * scale,
    nextZ - wz * 0.12 * scale,
    nextX + wx * 0.12 * scale,
    ey + 0.29 * scale,
    nextZ + wz * 0.12 * scale,
    r * 1.14,
    10,
    C.copperLight,
    0,
    true
  );
  // dark open mouth at the far end
  pushTube(
    buf,
    ax + ux * 0.03,
    ay,
    az + uz * 0.03,
    ax - ux * 0.05,
    ay,
    az - uz * 0.05,
    r * 0.8,
    10,
    C.ironDark,
    0,
    true
  );
  // valve wheel on top
  const vx = x - ux * 0.6 * scale;
  const vz = z - uz * 0.6 * scale;
  pushTube(buf, vx, lift + r * 0.8, vz, vx, lift + r * 1.35, vz, 0.1 * scale, 6, C.brass);
  pushRing(buf, vx, lift + r * 1.45, vz, [0.15, 1, 0.1], 0.42 * scale, 0.075 * scale, C.brass, 0, 12, 5);
  // puddle of cooled slag glow beneath the elbow
  pushBox(
    buf,
    ex + wx * 0.6 * scale,
    0.03,
    ez + wz * 0.6 * scale,
    yaw,
    0.9 * scale,
    0.025,
    0.09 * scale,
    col(C.obsidian),
    0.35
  );
  colliders.push({ x: ax + ux * 0.8 * scale, z: az + uz * 0.8 * scale, r: 1.05 * scale });
  colliders.push({ x: x, z, r: 1.15 * scale });
  colliders.push({ x: ex + wx * 0.6 * scale, z: ez + wz * 0.6 * scale, r: 1.0 * scale });
}

function buildGear(buf: PropBuf, x: number, z: number, yaw: number, scale: number, colliders: PropCollider[]): void {
  const cyw = Math.cos(yaw);
  const syw = Math.sin(yaw);
  const u: V3 = [cyw, 0, -syw];
  const w: V3 = [syw, 0, cyw];
  pushRock(buf, x, 0.02, z, 2.2 * scale, 0.22 * scale, 1.8 * scale, 2.4, C.ashMound, C.ashMoundLight);
  // cog lying tilted half buried
  const sym: [number, number][] = [];
  const teeth = 10;
  for (let i = 0; i < teeth * 2; i++) {
    const rr = (i % 2 === 0 ? 1.5 : 1.15) * scale;
    const a = (i / (teeth * 2)) * Math.PI * 2;
    sym.push([Math.cos(a) * rr, Math.sin(a) * rr]);
  }
  const centerY = 0.42 * scale;
  const inPlaneA: V3 = u;
  const inPlaneB: V3 = nrm([w[0] * 0.85, 0.72, w[2] * 0.85]);
  const planeN = nrm(cross3(inPlaneA, inPlaneB));
  const topPts: V3[] = sym.map(([lx, ly]) => [
    x + inPlaneA[0] * lx + inPlaneB[0] * ly,
    centerY + inPlaneA[1] * lx + inPlaneB[1] * ly + 0.18,
    z + inPlaneA[2] * lx + inPlaneB[2] * ly,
  ]);
  const thick = 0.16 * scale;
  const botPts: V3[] = topPts.map((p) => [
    p[0] - planeN[0] * thick,
    p[1] - planeN[1] * thick,
    p[2] - planeN[2] * thick,
  ]);
  const cTop = col(C.bronze);
  const cSide = col(C.copperDark);
  const cSideLight = col(C.copper);
  const ctrTop: V3 = [x, centerY + 0.18, z];
  const ctrBot: V3 = [x - planeN[0] * thick, centerY + 0.18 - planeN[1] * thick, z - planeN[2] * thick];
  for (let i = 0; i < topPts.length; i++) {
    const j = (i + 1) % topPts.length;
    pushTri(buf, ctrTop, topPts[i]!, topPts[j]!, cTop.clone().multiplyScalar(0.88 + 0.14 * (i % 2)));
    pushQuad(buf, topPts[i]!, botPts[i]!, botPts[j]!, topPts[j]!, i % 2 === 0 ? cSide : cSideLight);
    pushTri(buf, ctrBot, botPts[j]!, botPts[i]!, cSide.clone().multiplyScalar(0.7));
  }
  // hub ring + spokes
  const hubC: V3 = [x + planeN[0] * 0.21, centerY + 0.21, z + planeN[2] * 0.21];
  pushRing(buf, hubC[0], hubC[1], hubC[2], planeN, 0.52 * scale, 0.11 * scale, C.brass, 0, 12, 5);
  for (let k = 0; k < 5; k++) {
    const a = (k / 5) * Math.PI * 2;
    const lx = Math.cos(a) * 0.42 * scale;
    const ly = Math.sin(a) * 0.42 * scale;
    const dirPl: V3 = normalize3(
      inPlaneA[0] * lx + inPlaneB[0] * ly,
      inPlaneA[1] * lx + inPlaneB[1] * ly,
      inPlaneA[2] * lx + inPlaneB[2] * ly
    );
    const sp: V3 = nrm(cross3(planeN, dirPl));
    pushOBB(
      buf,
      x + dirPl[0] * 0.62 * scale + planeN[0] * 0.16,
      centerY + 0.18 + dirPl[1] * 0.62 * scale,
      z + dirPl[2] * 0.62 * scale + planeN[2] * 0.16,
      dirPl,
      sp,
      planeN,
      0.42 * scale,
      0.05 * scale,
      0.05 * scale,
      col(C.ironMid),
      0.2
    );
  }
  colliders.push({ x, z, r: 1.5 * scale });
}

function buildChainSwag(
  buf: PropBuf,
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  sag: number,
  scale: number
): void {
  const pts: V3[] = [];
  const n = 8;
  for (let k = 0; k <= n; k++) {
    const t = k / n;
    const x = ax + (bx - ax) * t;
    const y = ay + (by - ay) * t - sag * Math.sin(t * Math.PI);
    const z = az + (bz - az) * t;
    pts.push([x, Math.max(0.22 * scale, y), z]);
  }
  addChain(buf, pts, 0.92 * scale, 0.56 * scale, 0.11 * scale, C.copper);
}

function buildCoil(buf: PropBuf, x: number, z: number, yaw: number, scale: number, colliders: PropCollider[]): void {
  // rings of heavy chain stacked and half buried
  pushRock(buf, x, 0.02, z, 1.9 * scale, 0.24 * scale, 1.6 * scale, 1.2, C.ashMound, C.ashMoundLight);
  for (let k = 0; k < 4; k++) {
    const ox = (k - 1.5) * 0.34 * scale * Math.cos(yaw);
    const oz = (k - 1.5) * 0.34 * scale * Math.sin(yaw);
    const pts: V3[] = [
      [x + ox - 1.15 * scale, 0.3 * scale + k * 0.12, z + oz - 0.4 * scale],
      [x + ox - 0.4 * scale, 0.42 * scale + k * 0.14, z + oz + 0.1 * scale],
      [x + ox + 0.45 * scale, 0.44 * scale + k * 0.13, z + oz - 0.1 * scale],
      [x + ox + 1.1 * scale, 0.3 * scale + k * 0.1, z + oz + 0.45 * scale],
    ];
    addChain(buf, pts, 0.86 * scale, 0.54 * scale, 0.1 * scale, k % 2 === 0 ? C.copper : C.bronze);
  }
  colliders.push({ x, z, r: 1.25 * scale });
}

function buildHearthRaw(buf: PropBuf, colliders: PropCollider[]): void {
  const x = EMBER_HEARTH.x;
  const z = EMBER_HEARTH.z;
  // front faces south (toward +z)
  const cyw = 0;
  const syw = 1;
  const u: V3 = [cyw, 0, -syw];
  const v: V3 = [0, 1, 0];
  const w: V3 = [syw, 0, cyw];
  const basaltA = lerpCol(C.basaltMid, C.basaltLight, 0.45);
  const basaltB = lerpCol(C.basaltDark, C.basaltMid, 0.55);
  const basaltC = lerpCol(C.basaltLight, C.basaltTop, 0.5);
  const copper = col(C.copper);
  const ironMid = col(C.ironMid);

  // stepped plinth
  pushOBB(buf, x, 0.26, z, u, v, w, 4.3, 0.3, 2.0, basaltB);
  pushOBB(buf, x, 0.62, z, u, v, w, 3.9, 0.26, 1.8, basaltA);
  // side bastions
  for (const side of [-1, 1]) {
    const bx = x + side * 3.05;
    pushPrism(buf, bx, 0, z, bx + side * 0.25, 4.6, z - 0.1, 1.15, 0.78, 6, C.basaltMid, C.basaltTop, 2.1 + side);
    pushOBB(buf, bx, 1.15, z + 0.1, u, v, w, 0.95, 0.22, 1.45, basaltB);
    pushOBB(buf, bx, 3.55, z + 0.1, u, v, w, 0.82, 0.2, 1.25, copper);
    // glowing copper band
    pushOBB(buf, bx, 2.5, z + 0.3, u, v, w, 0.8, 0.1, 1.2, copper, 0.25);
  }
  // central furnace block with mouth cavity
  pushOBB(buf, x - 1.75, 2.2, z, u, v, w, 0.95, 1.65, 1.5, basaltA);
  pushOBB(buf, x + 1.75, 2.2, z, u, v, w, 0.95, 1.65, 1.5, basaltA);
  pushOBB(buf, x, 0.72, z + 0.1, u, v, w, 1.25, 0.22, 1.35, basaltB);
  pushOBB(buf, x, 4.35, z + 0.05, u, v, w, 2.75, 0.55, 1.55, basaltC);
  pushOBB(buf, x, 4.95, z, u, v, w, 2.2, 0.28, 1.3, basaltA);
  // copper crown trim across the lintel
  pushOBB(buf, x, 4.58, z + 1.58, u, v, w, 2.55, 0.13, 0.12, copper);
  pushOBB(buf, x, 3.78, z + 1.52, u, v, w, 1.88, 0.1, 0.1, copper);
  // glowing forge mouth interior (recessed dark cavity + coals)
  const mouthY = 1.95;
  pushOBB(buf, x, mouthY, z - 0.55, u, v, w, 1.16, 1.28, 0.12, col(0x1c1420));
  // arch shape: stacked blocks narrowing toward the top
  for (let k = 0; k < 4; k++) {
    const ww = 1.16 - k * 0.14;
    pushOBB(buf, x, 3.12 + k * 0.2, z + 0.9, u, v, w, ww, 0.11, 0.35, k === 1 ? copper : basaltC);
  }
  // banked coals and embers at the bottom of the mouth
  const rnd = mulberry32(4411);
  for (let k = 0; k < 10; k++) {
    const cx = x + (rnd() - 0.5) * 1.9;
    const cz = z - 0.1 + (rnd() - 0.5) * 0.6;
    const cr = 0.16 + rnd() * 0.2;
    pushRock(buf, cx, 0.92 + rnd() * 0.14, cz, cr, cr * 0.8, cr, rnd() * 9, C.coal, 0x6a2a20, 1.6 + rnd() * 0.7);
  }
  // glowing back wall of the mouth
  pushOBB(buf, x, mouthY, z - 0.36, u, v, w, 1.05, 1.05, 0.04, col(0x4a1f1c), 0.9);
  // great barred grate across the mouth
  for (let k = -2; k <= 2; k++) {
    const bx = x + k * 0.44;
    pushPrism(buf, bx, 0.82, z + 0.98, bx, 3.12, z + 0.98, 0.085, 0.075, 6, C.ironDark, C.ironMid, k * 1.3);
  }
  pushOBB(buf, x, 1.55, z + 1.0, u, v, w, 1.14, 0.075, 0.08, ironMid);
  pushOBB(buf, x, 2.72, z + 1.0, u, v, w, 1.14, 0.075, 0.08, ironMid);
  // little furnace door emblem above the mouth
  pushRing(buf, x, 3.72, z + 1.58, [0, 0.12, 1], 0.4, 0.085, C.brass, 0.15, 12, 5);
  // twin chimney horns
  for (const side of [-1, 1]) {
    pushPrism(
      buf,
      x + side * 2.5,
      4.4,
      z - 0.5,
      x + side * 3.05,
      6.15,
      z - 0.85,
      0.78,
      0.62,
      6,
      C.basaltMid,
      C.basaltTop,
      4.2 + side
    );
    pushTube(buf, x + side * 2.55, 4.2, z - 0.45, x + side * 3.02, 5.98, z - 0.82, 0.84, 8, C.copper, 0, false);
    pushTube(buf, x + side * 3.0, 5.95, z - 0.82, x + side * 3.15, 6.32, z - 1.0, 1.0, 8, C.copperLight, 0, true);
  }
  // giant chains hanging from the crown down to the ground
  buildChainSwag(buf, x - 2.4, 4.5, z + 1.4, x - 4.3, 0.6, z + 1.9, 1.2, 1.35);
  buildChainSwag(buf, x + 2.4, 4.5, z + 1.4, x + 4.35, 0.6, z + 1.75, 1.15, 1.35);
  // flanking cooling cracks on the ground
  pushBox(buf, x - 2.6, 0.03, z + 2.2, 0.5, 1.15, 0.025, 0.09, col(C.obsidian), 0.32);
  pushBox(buf, x + 2.4, 0.03, z + 2.3, -0.4, 0.95, 0.025, 0.08, col(C.obsidian), 0.32);

  // colliders
  colliders.push({ x: x - 2.6, z: z, r: 1.9 });
  colliders.push({ x: x + 2.6, z: z, r: 1.9 });
  colliders.push({ x, z: z - 0.3, r: 2.3 });
}

function buildHearth(buf: PropBuf, colliders: PropCollider[]): void {
  const local = newBuf();
  const localCols: PropCollider[] = [];
  buildHearthRaw(local, localCols);
  const hx = EMBER_HEARTH.x;
  const hz = EMBER_HEARTH.z;
  const sx = 1.32;
  const sy = 1.36;
  const base = buf.pos.length / 3;
  for (let i = 0; i < local.pos.length; i += 3) {
    const px = local.pos[i]!;
    const py = local.pos[i + 1]!;
    const pz = local.pos[i + 2]!;
    buf.pos.push(hx + (px - hx) * sx, py * sy, hz + (pz - hz) * sx);
    buf.col.push(local.col[i]!, local.col[i + 1]!, local.col[i + 2]!);
    buf.glow.push(local.glow[i / 3]!);
  }
  for (const idx of local.idx) buf.idx.push(base + idx);
  for (const c of localCols) {
    colliders.push({ x: hx + (c.x - hx) * sx, z: hz + (c.z - hz) * sx, r: c.r * sx });
  }
}

function sm01(a: number, b: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

function rimBlockedPoints(def: EmberIsletDef): { x: number; z: number; r: number }[] {
  const blocked: { x: number; z: number; r: number }[] = [];
  for (const b of EMBER_BRIDGES) {
    if (b.from === def.index) blocked.push({ x: b.startX, z: b.startZ, r: 2.9 });
    if (b.to === def.index) blocked.push({ x: b.endX, z: b.endZ, r: 2.9 });
  }
  if (def.index === 0) {
    const dx = Math.cos(EMBER_STAIR.angle);
    const dz = Math.sin(EMBER_STAIR.angle);
    for (let k = 0; k <= 11; k++) {
      const s = k * 0.85;
      blocked.push({ x: EMBER_STAIR.x + dx * s, z: EMBER_STAIR.z + dz * s, r: 2.2 });
    }
  }
  for (const lm of EMBER_LANDMARKS) {
    if (lm.islet === def.index) blocked.push({ x: lm.x, z: lm.z, r: lm.radius + 1.3 });
  }
  if (def.index === 4) {
    blocked.push({ x: EMBER_HEARTH.x, z: EMBER_HEARTH.z, r: 7.0 });
    blocked.push({ x: HEARTH_ANVIL.x, z: HEARTH_ANVIL.z, r: 3.4 });
    blocked.push({ x: HEARTH_HAMMER.x, z: HEARTH_HAMMER.z, r: 2.8 });
  }
  return blocked;
}

function buildCauseway(
  buf: PropBuf,
  def: EmberIsletDef,
  quality: 'high' | 'low',
  rnd: () => number,
  boss: boolean
): void {
  const blocked = rimBlockedPoints(def);
  const bodyPalette = [C.basaltDark, C.basaltMid, C.basaltCool, 0x3d3245, 0x463a4c];
  const topPalette = [0xb08d88, 0xa18188, 0xbc9c92, 0x917688, 0xa88a86];
  const rows =
    quality === 'high'
      ? [
          { off: 0.66, base: -1.0, spacing: 0.88 },
          { off: 1.4, base: -2.2, spacing: 0.92 },
          { off: 2.1, base: -3.4, spacing: 0.98 },
        ]
      : [
          { off: 0.68, base: -1.1, spacing: 1.2 },
          { off: 1.46, base: -2.4, spacing: 1.3 },
        ];
  for (let row = 0; row < rows.length; row++) {
    const cfg = rows[row]!;
    const rowR0 = boundaryRadius(def.index, 0) + cfg.off;
    const slots = Math.max(12, Math.round((Math.PI * 2 * rowR0) / cfg.spacing));
    let runLeft = 0;
    let inCluster = false;
    let clusterSeed = 0;
    const gapChance = row === 0 ? 0.17 : row === 1 ? 0.25 : 0.36;
    for (let s = 0; s < slots; s++) {
      const ang = ((s + 0.5) / slots) * Math.PI * 2;
      if (runLeft <= 0) {
        if (rnd() < gapChance) {
          runLeft = 1 + Math.floor(rnd() * 2);
          inCluster = false;
        } else {
          runLeft = 3 + Math.floor(rnd() * 4);
          inCluster = true;
          clusterSeed = rnd();
        }
      }
      runLeft--;
      if (!inCluster) continue;
      const R = boundaryRadius(def.index, ang);
      const rr = R + cfg.off + (rnd() - 0.5) * 0.12;
      const cx = def.x + Math.cos(ang) * rr;
      const cz = def.z + Math.sin(ang) * rr;
      const rad = (0.4 + rnd() * 0.11) * (row === 2 ? 0.88 : 1);
      if (row === 0) {
        let near = false;
        for (const bp of blocked) {
          if (Math.hypot(cx - bp.x, cz - bp.z) < bp.r + rad) {
            near = true;
            break;
          }
        }
        if (near) continue;
      }
      const sinA = Math.sin(ang);
      const cam = sm01(0.55, -0.65, sinA);
      const levelRaw = 0.5 + 0.5 * Math.sin(s * 2.1 + row * 1.7 + def.index * 2.3 + clusterSeed * 9.0);
      const q = Math.round((0.25 + 0.75 * levelRaw) * 5) / 5;
      let topY: number;
      if (row === 0) {
        const nearTop = 0.06 + q * 0.17;
        const farTop = 0.24 + q * 0.64;
        topY = nearTop + (farTop - nearTop) * cam;
        if (boss) topY *= 1.16;
        if (cam > 0.7 && rnd() < 0.07) topY += 0.22 + rnd() * 0.2;
      } else if (row === 1) {
        const nearTop = -0.4 + q * 0.1;
        const farTop = -0.06 + q * 0.5;
        topY = nearTop + (farTop - nearTop) * cam;
      } else {
        const nearTop = -1.05 + q * 0.18;
        const farTop = -0.48 + q * 0.38;
        topY = nearTop + (farTop - nearTop) * cam;
      }
      const broken = rnd() < 0.16;
      if (broken) topY -= 0.13 + rnd() * 0.18;
      let leanX = 0;
      let leanZ = 0;
      if (rnd() < 0.2) {
        const amt = 0.14 + rnd() * 0.32;
        const tx = -Math.sin(ang);
        const tz = Math.cos(ang);
        const radOut = rnd() < 0.6 ? 1 : -0.45;
        const side = (rnd() - 0.5) * 0.9;
        leanX = (Math.cos(ang) * radOut + tx * side) * amt;
        leanZ = (Math.sin(ang) * radOut + tz * side) * amt;
      }
      const bodyHex = bodyPalette[Math.floor(rnd() * bodyPalette.length)]!;
      const topHex = topPalette[Math.floor(rnd() * topPalette.length)]!;
      pushPrism(
        buf,
        cx,
        cfg.base,
        cz,
        cx + leanX,
        topY,
        cz + leanZ,
        rad * 1.02,
        rad * 0.86,
        6,
        bodyHex,
        topHex,
        s * 1.9 + row * 8.3 + def.index * 3.1 + clusterSeed * 5.0,
        0,
        true,
        false,
        1
      );
      if (broken) {
        pushRock(
          buf,
          cx + leanX + (rnd() - 0.5) * 0.2,
          topY + 0.08,
          cz + leanZ + (rnd() - 0.5) * 0.2,
          rad * 0.55,
          rad * 0.28,
          rad * 0.52,
          s * 2.3 + row,
          C.basaltDark,
          0x9a7e80
        );
      }
    }
  }
}

function buildSideColumns(
  buf: PropBuf,
  def: EmberIsletDef,
  quality: 'high' | 'low',
  rnd: () => number,
  boss: boolean
): void {
  const blocked = rimBlockedPoints(def);
  const R0 = boundaryRadius(def.index, 0);
  const slots = Math.max(10, Math.round((Math.PI * 2 * R0) / (quality === 'high' ? 1.9 : 3.2)));
  for (let s = 0; s < slots; s++) {
    if (rnd() < (quality === 'high' ? 0.26 : 0.45)) continue;
    const ang = ((s + 0.5) / slots) * Math.PI * 2 + (rnd() - 0.5) * 0.03;
    const R = boundaryRadius(def.index, ang);
    const rad = 0.4 + rnd() * 0.32;
    const rr = R * 1.02 + rad * 0.45 + rnd() * 0.35;
    const cx = def.x + Math.cos(ang) * rr;
    const cz = def.z + Math.sin(ang) * rr;
    let near = false;
    for (const bp of blocked) {
      if (Math.hypot(cx - bp.x, cz - bp.z) < bp.r + rad * 0.5) {
        near = true;
        break;
      }
    }
    if (near) continue;
    const topY = -0.3 - rnd() * 0.9;
    const len = 1.5 + rnd() * 3.6 + (boss ? 1.2 : 0);
    const tx = -Math.sin(ang);
    const tz = Math.cos(ang);
    const drift = (rnd() - 0.5) * 0.4;
    const bottomX = cx + (Math.cos(ang) * 0.18 + tx * drift) * len * 0.3;
    const bottomZ = cz + (Math.sin(ang) * 0.18 + tz * drift) * len * 0.3;
    const bodyHex = rnd() < 0.5 ? C.basaltMid : C.basaltDark;
    pushPrism(
      buf,
      cx,
      topY,
      cz,
      bottomX,
      topY - len,
      bottomZ,
      rad,
      rad * 0.55,
      6,
      bodyHex,
      C.slagMid,
      s * 2.7 + def.index * 1.3,
      0,
      true,
      false,
      1
    );
  }
}

function buildHangingChains(buf: PropBuf, def: EmberIsletDef, quality: 'high' | 'low', rnd: () => number): void {
  const blocked = rimBlockedPoints(def);
  const want = quality === 'high' ? 3 : 1;
  let placed = 0;
  for (let t = 0; t < 36 && placed < want; t++) {
    const ang = rnd() * Math.PI * 2;
    const R = boundaryRadius(def.index, ang);
    const ax = def.x + Math.cos(ang) * (R + 0.85);
    const az = def.z + Math.sin(ang) * (R + 0.85);
    let near = false;
    for (const bp of blocked) {
      if (Math.hypot(ax - bp.x, az - bp.z) < bp.r + 0.8) {
        near = true;
        break;
      }
    }
    if (near) continue;
    const len = 3.6 + rnd() * 2.8;
    const pts: V3[] = [];
    const segs = 5;
    for (let k = 0; k <= segs; k++) {
      const u = k / segs;
      const outward = 0.04 + u * u * 0.62;
      pts.push([
        ax + Math.cos(ang) * outward + Math.sin(ang) * Math.sin(u * 4.0 + t) * 0.07,
        0.04 - u * len,
        az + Math.sin(ang) * outward - Math.cos(ang) * Math.sin(u * 4.0 + t) * 0.07,
      ]);
    }
    addChain(buf, pts, 0.82, 0.5, 0.095, placed % 2 === 0 ? C.copper : C.bronze);
    pushRing(buf, ax, 0.09, az, [0.1, 1, 0.05], 0.24, 0.065, C.brass, 0, 10, 5);
    placed++;
  }
}

function buildRimColumns(
  buf: PropBuf,
  def: EmberIsletDef,
  colliders: PropCollider[],
  rnd: () => number,
  boss: boolean,
  quality: 'high' | 'low'
): void {
  if (boss) {
    const count = 20;
    const bridge = EMBER_BRIDGES.find((b) => b.to === def.index)!;
    const bridgeAng = Math.atan2(bridge.endZ - def.z, bridge.endX - def.x);
    const hearthAng = Math.atan2(EMBER_HEARTH.z - def.z, EMBER_HEARTH.x - def.x);
    const poolAngles = EMBER_POOLS[def.index]!.map((p) => Math.atan2(p.z - def.z, p.x - def.x));
    for (let k = 0; k < count; k++) {
      const ang = (k / count) * Math.PI * 2 + 0.09;
      const dBridge = Math.abs(Math.atan2(Math.sin(ang - bridgeAng), Math.cos(ang - bridgeAng)));
      const dHearth = Math.abs(Math.atan2(Math.sin(ang - hearthAng), Math.cos(ang - hearthAng)));
      if (dBridge < 0.34 || dHearth < 0.46) continue;
      let nearPool = false;
      for (let p = 0; p < poolAngles.length; p++) {
        const pa = poolAngles[p]!;
        if (Math.abs(Math.atan2(Math.sin(ang - pa), Math.cos(ang - pa))) < 0.16) {
          const R = boundaryRadius(def.index, ang);
          const dist = R - 1.35;
          if (
            Math.hypot(
              Math.cos(ang) * dist + def.x - EMBER_POOLS[def.index]![p]!.x,
              Math.sin(ang) * dist + def.z - EMBER_POOLS[def.index]![p]!.z
            ) < 3.4
          ) {
            nearPool = true;
          }
        }
      }
      if (nearPool) continue;
      const R = boundaryRadius(def.index, ang);
      const rr = R - 1.25 - rnd() * 0.35;
      const bx = def.x + Math.cos(ang) * rr;
      const bz = def.z + Math.sin(ang) * rr;
      const h = 3.0 + rnd() * 2.3;
      const rad = 0.58 + rnd() * 0.25;
      const leanOut = 0.24 + rnd() * 0.3;
      const leanSide = (rnd() - 0.5) * 0.42;
      const tx = -Math.sin(ang);
      const tz = Math.cos(ang);
      const txp = Math.cos(ang) * leanOut + tx * leanSide;
      const tzp = Math.sin(ang) * leanOut + tz * leanSide;
      pushPrism(
        buf,
        bx,
        -0.35,
        bz,
        bx + txp,
        h,
        bz + tzp,
        rad * 1.05,
        rad * 0.78,
        6,
        C.basaltMid,
        0x98797c,
        k * 2.3 + 1.1,
        0,
        true,
        true
      );
      // broken leaning cap block at the foot
      pushRock(
        buf,
        bx + txp * 0.2,
        0.16,
        bz + tzp * 0.2,
        rad * 1.35,
        rad * 0.55,
        rad * 1.35,
        k * 1.7,
        C.basaltDark,
        C.basaltLight
      );
      colliders.push({ x: bx, z: bz, r: rad + 0.35 });
    }
  } else {
    const n = def.index === 0 ? 3 : 4;
    let placed = 0;
    for (let t = 0; t < 50 && placed < n; t++) {
      const ang = rnd() * Math.PI * 2;
      const R = boundaryRadius(def.index, ang);
      const rr = R - 1.45 - rnd() * 0.5;
      const bx = def.x + Math.cos(ang) * rr;
      const bz = def.z + Math.sin(ang) * rr;
      if (!isClear.of(def.index)!(bx, bz, 1.1)) continue;
      const h = 1.0 + rnd() * 1.9;
      const rad = 0.42 + rnd() * 0.22;
      const tilt = 0.14 + rnd() * 0.2;
      const out = rnd() > 0.45 ? 1 : -1;
      const side = (rnd() - 0.5) * 0.3;
      const tx = -Math.sin(ang);
      const tz = Math.cos(ang);
      pushPrism(
        buf,
        bx,
        -0.25,
        bz,
        bx + (Math.cos(ang) * out + tx * side) * tilt,
        h,
        bz + (Math.sin(ang) * out + tz * side) * tilt,
        rad,
        rad * 0.8,
        6,
        C.basaltMid,
        0x98797c,
        t * 1.9 + def.index,
        0,
        true,
        true
      );
      colliders.push({ x: bx, z: bz, r: rad + 0.25 });
      placed++;
    }
  }
  buildCauseway(buf, def, quality, rnd, boss);
  buildSideColumns(buf, def, quality, rnd, boss);
  buildHangingChains(buf, def, quality, rnd);
}

// shared clearance test hooked up by createEmberProps
let isClear = {
  of:
    (_i: number): ((x: number, z: number, r: number) => boolean) =>
    () =>
      true,
};

function buildScatterRocks(
  buf: PropBuf,
  defs: readonly EmberIsletDef[],
  quality: 'high' | 'low',
  colliders: PropCollider[]
): void {
  const rnd = mulberry32(9200);
  for (let i = 0; i < defs.length; i++) {
    const def = defs[i]!;
    const want = quality === 'high' ? 16 : 9;
    let placed = 0;
    for (let t = 0; t < 220 && placed < want; t++) {
      const ang = rnd() * Math.PI * 2;
      const R = boundaryRadius(i, ang);
      const rr = R * (0.55 + rnd() * 0.38);
      const bx = def.x + Math.cos(ang) * rr;
      const bz = def.z + Math.sin(ang) * rr;
      const size = 0.3 + rnd() * 0.5;
      if (!isClear.of(i)!(bx, bz, size + 0.25)) continue;
      const flat = 0.6 + rnd() * 0.5;
      const baseHex = rnd() > 0.5 ? C.basaltMid : C.basaltDark;
      const topHex = rnd() > 0.5 ? C.basaltTop : C.basaltLight;
      pushRock(
        buf,
        bx,
        size * flat * 0.42,
        bz,
        size,
        size * flat,
        size * (0.8 + rnd() * 0.3),
        rnd() * 9,
        baseHex,
        topHex
      );
      if (size > 0.52) colliders.push({ x: bx, z: bz, r: size * 0.85 });
      // occasional small hex stub beside a rock
      if (rnd() > 0.55) {
        const sx = bx + (rnd() - 0.5) * 0.9;
        const sz = bz + (rnd() - 0.5) * 0.9;
        if (!isClear.of(i)!(sx, sz, 0.4)) continue;
        pushPrism(
          buf,
          sx,
          -0.12,
          sz,
          sx + (rnd() - 0.5) * 0.12,
          0.28 + rnd() * 0.4,
          sz + (rnd() - 0.5) * 0.12,
          0.22 + rnd() * 0.1,
          0.18,
          6,
          C.basaltDark,
          C.basaltMid,
          t + 0.7,
          0,
          true
        );
      }
      placed++;
    }
  }
}

function buildBrazier(buf: PropBuf, x: number, z: number, colliders: PropCollider[]): void {
  pushRock(buf, x, 0.02, z, 1.15, 0.14, 1.15, 0.9, C.ashMound, C.ashMoundLight);
  for (let k = 0; k < 3; k++) {
    const a = (k / 3) * Math.PI * 2 + 0.5;
    const fx = x + Math.cos(a) * 0.46;
    const fz = z + Math.sin(a) * 0.46;
    pushPrism(
      buf,
      x + Math.cos(a) * 0.12,
      0.98,
      z + Math.sin(a) * 0.12,
      fx,
      0.04,
      fz,
      0.07,
      0.055,
      5,
      C.bronze,
      C.copper,
      k + 2.2
    );
  }
  // bowl
  pushTube(buf, x, 0.78, z, x, 1.06, z, 0.42, 10, C.copper, 0.15, false);
  pushTube(buf, x, 0.68, z, x, 0.8, z, 0.22, 10, C.bronze, 0, true);
  pushRing(buf, x, 1.08, z, [0, 1, 0], 0.42, 0.06, C.brass, 0.15, 12, 5);
  // coals
  const rnd = mulberry32(331);
  for (let k = 0; k < 5; k++) {
    const a = rnd() * Math.PI * 2;
    const rr = rnd() * 0.24;
    pushRock(
      buf,
      x + Math.cos(a) * rr,
      1.04 + rnd() * 0.06,
      z + Math.sin(a) * rr,
      0.13,
      0.1,
      0.13,
      rnd() * 9 + k,
      C.coal,
      0x7a2e1e,
      1.5 + rnd() * 0.5
    );
  }
  colliders.push({ x, z, r: 0.55 });
}

function buildCurioSpringRing(buf: PropBuf, x: number, z: number, colliders: PropCollider[]): void {
  const rnd = mulberry32(771);
  for (let k = 0; k < 10; k++) {
    const a = (k / 10) * Math.PI * 2 + rnd() * 0.2;
    if (rnd() < 0.12) continue;
    const rr = 1.25 + rnd() * 0.16;
    const bx = x + Math.cos(a) * rr;
    const bz = z + Math.sin(a) * rr;
    const h = 0.16 + rnd() * 0.14;
    pushRock(buf, bx, h * 0.4, bz, 0.24 + rnd() * 0.08, h, 0.22 + rnd() * 0.07, rnd() * 9, C.basaltMid, C.basaltTop);
    pushPrism(buf, bx, -0.05, bz, bx, h + 0.08, bz, 0.12, 0.08, 6, C.basaltLight, C.ashMoundLight, k * 1.3 + 1.0);
  }
  void colliders;
}

function makeCurioSpringMesh(x: number, z: number): THREE.Mesh {
  const geo = new THREE.CircleGeometry(1.22, 28);
  geo.rotateX(-Math.PI / 2);
  geo.translate(x, 0.045, z);
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { uTime: EMBER_UNIFORMS.uTime },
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
      float h21(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }
      float nz(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(h21(i), h21(i + vec2(1.0, 0.0)), f.x), mix(h21(i + vec2(0.0, 1.0)), h21(i + vec2(1.0, 1.0)), f.x), f.y);
      }
      void main() {
        float d = distance(vWPos.xz, vec2(${x.toFixed(3)}, ${z.toFixed(3)}));
        float r = 1.22;
        float n = nz(vWPos.xz * 1.6 + vec2(uTime * 0.12, 0.0)) * 0.6 + nz(vWPos.xz * 3.1 - vec2(0.0, uTime * 0.16)) * 0.4;
        vec3 deep = ${glslHex(0x1b8d95)};
        vec3 mid = ${glslHex(0x39d6c8)};
        vec3 bright = ${glslHex(0xc8fff4)};
        vec3 col = mix(deep, mid, smoothstep(0.25, 0.8, n));
        float ripple = 0.5 + 0.5 * sin(d * 8.5 - uTime * 1.8 + n * 4.0);
        col = mix(col, bright, smoothstep(0.84, 0.99, ripple) * 0.55);
        col = mix(col, ${glslHex(0xdcfff5)}, smoothstep(r - 0.38, r - 0.05, d) * 0.75);
        float alpha = (1.0 - smoothstep(r - 0.1, r, d));
        if (alpha < 0.01) discard;
        gl_FragColor = vec4(col, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  mat.customProgramCacheKey = () => 'ember_curio_spring_water';
  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = 3;
  mesh.name = 'ember_curio_spring_water';
  return mesh;
}

function buildForgeSpot(buf: PropBuf, spot: ForgeSpot, colliders: PropCollider[]): void {
  const yaw = spot.angle;
  switch (spot.kind) {
    case 'anvil':
      buildAnvil(buf, spot.x, spot.z, yaw, spot.scale, colliders);
      break;
    case 'rack':
      buildRack(buf, spot.x, spot.z, yaw, spot.scale, colliders);
      break;
    case 'pipe':
      buildPipe(buf, spot.x, spot.z, yaw, spot.scale, colliders);
      break;
    case 'gear':
      buildGear(buf, spot.x, spot.z, yaw, spot.scale, colliders);
      break;
    case 'chain':
      buildCoil(buf, spot.x, spot.z, yaw, spot.scale, colliders);
      break;
  }
}

function addDecorativeChains(buf: PropBuf, defs: readonly EmberIsletDef[]): void {
  // a few swags of half-buried chain draped over the terrace rims
  const rnd = mulberry32(1907);
  for (let i = 0; i < defs.length; i++) {
    const def = defs[i]!;
    if (i === 4) continue;
    let placed = 0;
    for (let t = 0; t < 30 && placed < 1; t++) {
      const ang = rnd() * Math.PI * 2;
      const R = boundaryRadius(i, ang);
      const r0 = R * (0.8 + rnd() * 0.06);
      const r1 = R * (0.86 + rnd() * 0.05);
      const span = 0.42 + rnd() * 0.18;
      const ax = def.x + Math.cos(ang - span) * r0;
      const az = def.z + Math.sin(ang - span) * r0;
      const bx = def.x + Math.cos(ang + span) * r1;
      const bz = def.z + Math.sin(ang + span) * r1;
      const mx = (ax + bx) * 0.5;
      const mz = (az + bz) * 0.5;
      if (!isClear.of(i)!(ax, az, 0.6) || !isClear.of(i)!(bx, bz, 0.6) || !isClear.of(i)!(mx, mz, 0.8)) continue;
      if (!insideIslet(i, ax, az, 0.35) || !insideIslet(i, bx, bz, 0.35)) continue;
      buildChainSwag(buf, ax, 0.22, az, bx, 0.18, bz, -0.02, 1.05);
      placed++;
    }
  }
}

function buildGiantRack(
  buf: PropBuf,
  x: number,
  z: number,
  yaw: number,
  scale: number,
  colliders: PropCollider[]
): void {
  const cyw = Math.cos(yaw);
  const syw = Math.sin(yaw);
  const u: V3 = [cyw, 0, syw];
  const v: V3 = [0, 1, 0];
  const w: V3 = [-syw, 0, cyw];
  const S = scale;
  const put = (lu: number, lv: number, lw: number): V3 => [x + u[0] * lu + w[0] * lw, lv, z + u[2] * lu + w[2] * lw];
  const obb = (
    lu: number,
    lv: number,
    lw: number,
    hu: number,
    hv: number,
    hw: number,
    color: number,
    glow = 0
  ): void => {
    const p = put(lu, lv, lw);
    pushOBB(buf, p[0], p[1], p[2], u, v, w, hu, hv, hw, col(color), glow);
  };
  pushRock(buf, x, 0.04, z, 3.2 * S, 0.22 * S, 2.3 * S, 4.1, C.ashMound, C.ashMoundLight);
  // iron trestle
  for (const lu of [-2.35, 2.35]) {
    for (const lw of [-0.86, 0.86]) {
      obb(lu * S, 0.58 * S, lw * S, 0.14 * S, 0.58 * S, 0.14 * S, C.ironDark);
      obb(lu * S, 0.14 * S, lw * S, 0.22 * S, 0.14 * S, 0.22 * S, C.copperDark);
    }
  }
  for (const lw of [-0.86, 0.86]) {
    obb(0, 1.16 * S, lw * S, 2.8 * S, 0.14 * S, 0.16 * S, C.ironMid);
    obb(0, 1.33 * S, lw * S, 2.78 * S, 0.045 * S, 0.19 * S, C.copper, 0.03);
  }
  for (const lu of [-2.15, -0.72, 0.72, 2.15]) {
    obb(lu * S, 1.05 * S, 0, 0.085 * S, 0.075 * S, 0.92 * S, C.bronze);
  }
  // giant half-finished swords
  const swordSpecs = [
    { lu: -1.3, lw: 0.22, len: 3.5, wid: 0.62, broken: false },
    { lu: 0.78, lw: -0.18, len: 2.75, wid: 0.56, broken: true },
    { lu: 2.65, lw: 0.35, len: 2.0, wid: 0.5, broken: false },
  ];
  for (let si = 0; si < swordSpecs.length; si++) {
    const sp = swordSpecs[si]!;
    const len = sp.len * S;
    const wid = sp.wid * S;
    const th = 0.1 * S;
    const by = 1.52 * S;
    const start = -len * 0.42;
    const tipEnd = len * 0.5;
    const segs = sp.broken
      ? [
          { a: start, b: start + (tipEnd - start) * 0.5, ww: wid },
          { a: start + (tipEnd - start) * 0.5, b: start + (tipEnd - start) * 0.68, ww: wid * 0.78 },
        ]
      : [
          { a: start, b: start + len * 0.36, ww: wid },
          { a: start + len * 0.36, b: start + len * 0.7, ww: wid * 0.78 },
          { a: start + len * 0.7, b: tipEnd, ww: wid * 0.42 },
        ];
    for (let k = 0; k < segs.length; k++) {
      const sg = segs[k]!;
      const mid = (sg.a + sg.b) * 0.5;
      const hu = (sg.b - sg.a) * 0.5;
      const bladeCol = k === 0 ? C.steel : k === 1 ? C.steelLight : C.steel;
      const p = put(sp.lu * S + mid, by, sp.lw * S);
      pushOBB(buf, p[0], p[1], p[2], u, v, w, hu, th * 0.5, sg.ww * 0.5, col(bladeCol), 0);
      const pe = put(sp.lu * S + mid, by + th * 0.5 + 0.012, sp.lw * S - sg.ww * 0.44);
      pushOBB(buf, pe[0], pe[1], pe[2], u, v, w, hu * 0.96, 0.02 * S, 0.035 * S, col(C.copperLight), 0.28);
    }
    if (sp.broken) {
      const pe = put(sp.lu * S + start + (tipEnd - start) * 0.7, by, sp.lw * S);
      pushRock(buf, pe[0], pe[1], pe[2], wid * 0.36, th * 0.75, wid * 0.3, si * 3.1 + 0.7, C.steel, C.steelLight);
    }
    // crossguard, grip and pommel
    obb(sp.lu * S + start - 0.06 * S, by + 0.01, sp.lw * S, 0.09 * S, 0.18 * S, wid * 0.95, C.copper, 0.04);
    obb(sp.lu * S + start - 0.28 * S, by - 0.02, sp.lw * S, 0.22 * S, 0.09 * S, 0.12 * S, C.bronze);
    obb(sp.lu * S + start - 0.55 * S, by - 0.02, sp.lw * S, 0.07 * S, 0.12 * S, 0.12 * S, C.brass, 0.04);
  }
  // giant horseshoe hanging over the near rail
  const hsC = put(1.25 * S, 2.2 * S, -0.92 * S);
  const arcPts: V3[] = [];
  for (let k = 0; k <= 8; k++) {
    const a = -1.95 + (k / 8) * 3.9;
    const lx = Math.sin(a) * 0.92 * S;
    const ly = -Math.cos(a) * 0.92 * S;
    arcPts.push([hsC[0] + u[0] * lx, hsC[1] + ly, hsC[2] + u[2] * lx]);
  }
  for (let k = 0; k < arcPts.length - 1; k++) {
    pushTube(
      buf,
      arcPts[k]![0],
      arcPts[k]![1],
      arcPts[k]![2],
      arcPts[k + 1]![0],
      arcPts[k + 1]![1],
      arcPts[k + 1]![2],
      0.21 * S,
      8,
      k % 2 === 0 ? C.copper : C.bronze,
      0.05,
      false
    );
  }
  for (const end of [arcPts[0]!, arcPts[arcPts.length - 1]!]) {
    pushRock(buf, end[0], end[1], end[2], 0.24 * S, 0.24 * S, 0.24 * S, 2.1, C.copperLight, C.brass);
  }
  for (const lu of [-1.7, 0, 1.7]) {
    const p = put(lu * S, 0, 0);
    colliders.push({ x: p[0], z: p[2], r: 1.35 * S });
  }
}

function addKettle(
  buf: PropBuf,
  frame: { x: number; z: number; u: V3; w: V3 },
  lu: number,
  lw: number,
  yaw: number,
  S: number
): { x: number; z: number; r: number } {
  const cx = frame.x + frame.u[0] * lu + frame.w[0] * lw;
  const cz = frame.z + frame.u[2] * lu + frame.w[2] * lw;
  const profile: [number, number][] = [
    [0.16, 0.5],
    [0.62, 0.92],
    [1.24, 1.1],
    [1.84, 1.02],
    [2.24, 0.86],
  ];
  for (let i = 0; i < profile.length - 1; i++) {
    const [y0, r0] = profile[i]!;
    const [y1, r1] = profile[i + 1]!;
    pushPrism(
      buf,
      cx,
      y0 * S,
      cz,
      cx,
      y1 * S,
      cz,
      r0 * S,
      r1 * S,
      12,
      i === 0 ? C.copperDark : i === 1 ? C.copper : i === 2 ? C.copperLight : C.copper,
      C.copper,
      i * 2.3 + lu,
      0,
      false,
      false
    );
  }
  pushRing(buf, cx, 2.26 * S, cz, [0, 1, 0], 0.9 * S, 0.11 * S, C.brass, 0.05, 16, 6);
  pushRing(buf, cx, 1.24 * S, cz, [0, 1, 0], 1.1 * S, 0.085 * S, C.bronze, 0, 16, 5);
  pushRing(buf, cx, 0.62 * S, cz, [0, 1, 0], 0.94 * S, 0.075 * S, C.copperDark, 0, 14, 5);
  pushTube(buf, cx, 2.2 * S, cz, cx, 2.27 * S, cz, 0.82 * S, 12, C.ironDark, 0, true);
  pushTube(buf, cx, 2.26 * S, cz, cx, 2.29 * S, cz, 0.72 * S, 12, 0x2eaeb0, 0, true);
  // tripod legs
  for (let k = 0; k < 3; k++) {
    const a = (k / 3) * Math.PI * 2 + yaw;
    const lx = cx + Math.cos(a) * 0.62 * S;
    const lz = cz + Math.sin(a) * 0.62 * S;
    pushBox(buf, lx, 0.22 * S, lz, a, 0.13 * S, 0.24 * S, 0.13 * S, col(C.ironDark));
  }
  // arched handle over the mouth
  const handlePts: V3[] = [];
  for (let k = 0; k <= 8; k++) {
    const t = k / 8;
    const a = t * Math.PI;
    const side = Math.cos(a) * 0.96 * S;
    const yy = 2.24 * S + Math.sin(a) * 1.05 * S;
    handlePts.push([cx + Math.cos(yaw) * side, yy, cz + Math.sin(yaw) * side]);
  }
  for (let k = 0; k < handlePts.length - 1; k++) {
    pushTube(
      buf,
      handlePts[k]![0],
      handlePts[k]![1],
      handlePts[k]![2],
      handlePts[k + 1]![0],
      handlePts[k + 1]![1],
      handlePts[k + 1]![2],
      0.085 * S,
      8,
      C.copperLight,
      0,
      false
    );
  }
  return { x: cx, z: cz, r: 1.25 * S };
}

function buildGiantKettles(
  buf: PropBuf,
  x: number,
  z: number,
  yaw: number,
  scale: number,
  colliders: PropCollider[]
): void {
  const cyw = Math.cos(yaw);
  const syw = Math.sin(yaw);
  const u: V3 = [cyw, 0, syw];
  const w: V3 = [-syw, 0, cyw];
  const frame = { x, z, u, w };
  const S = scale;
  const put = (lu: number, lv: number, lw: number): V3 => [x + u[0] * lu + w[0] * lw, lv, z + u[2] * lu + w[2] * lw];
  pushRock(buf, x, 0.04, z, 3.5 * S, 0.24 * S, 2.8 * S, 1.9, C.ashMound, C.ashMoundLight);
  colliders.push(addKettle(buf, frame, -1.3 * S, 0.1 * S, yaw, 1.0 * S));
  colliders.push(addKettle(buf, frame, 1.42 * S, 0.28 * S, yaw + 0.4, 0.76 * S));
  // copper pipes running outward over the rim toward the springs
  const pipePts: V3[] = [
    put(-0.3 * S, 0.72 * S, -1.02 * S),
    put(-0.3 * S, 1.12 * S, -1.7 * S),
    put(-0.3 * S, 1.12 * S, -2.5 * S),
    put(-0.3 * S, 0.65 * S, -3.0 * S),
    put(-0.3 * S, 0.22 * S, -3.75 * S),
    put(-0.3 * S, -0.35 * S, -4.35 * S),
  ];
  const pipeR = 0.27 * S;
  for (let k = 0; k < pipePts.length - 1; k++) {
    const a = pipePts[k]!;
    const b = pipePts[k + 1]!;
    pushTube(buf, a[0], a[1], a[2], b[0], b[1], b[2], pipeR, 10, k === 1 ? C.copperLight : C.copper, 0, false);
    if (k > 0) {
      const dx = b[0] - a[0];
      const dy = b[1] - a[1];
      const dz = b[2] - a[2];
      const len = Math.hypot(dx, dy, dz) || 1;
      const fx = a[0] + (dx / len) * 0.05;
      const fy = a[1] + (dy / len) * 0.05;
      const fz = a[2] + (dz / len) * 0.05;
      pushTube(
        buf,
        fx - (dx / len) * 0.09,
        fy - (dy / len) * 0.09,
        fz - (dz / len) * 0.09,
        fx + (dx / len) * 0.09,
        fy + (dy / len) * 0.09,
        fz + (dz / len) * 0.09,
        pipeR * 1.18,
        10,
        C.brass,
        0,
        true
      );
    }
  }
  const elbow = put(-0.3 * S, 1.14 * S, -2.5 * S);
  pushRing(
    buf,
    elbow[0] + u[0] * 0.55 * S,
    elbow[1],
    elbow[2] + u[2] * 0.55 * S,
    [u[0], 0, u[2]],
    0.42 * S,
    0.075 * S,
    C.brass,
    0,
    12,
    5
  );
  const valve = put(0.55 * S, 1.38 * S, -1.35 * S);
  pushTube(buf, valve[0], valve[1] - 0.35 * S, valve[2], valve[0], valve[1] + 0.2 * S, valve[2], 0.08 * S, 6, C.brass);
  pushRing(buf, valve[0], valve[1] + 0.28 * S, valve[2], [0.12, 1, 0.08], 0.34 * S, 0.06 * S, C.brass, 0, 12, 5);
  // second smaller pipe between kettles
  const smallPts: V3[] = [
    put(0.15 * S, 1.3 * S, -0.25 * S),
    put(0.35 * S, 1.5 * S, 0.1 * S),
    put(0.55 * S, 1.1 * S, 0.35 * S),
  ];
  for (let k = 0; k < smallPts.length - 1; k++) {
    const a = smallPts[k]!;
    const b = smallPts[k + 1]!;
    pushTube(buf, a[0], a[1], a[2], b[0], b[1], b[2], 0.17 * S, 8, C.bronze, 0, false);
  }
}

function buildToppledChimney(
  buf: PropBuf,
  def: EmberIsletDef,
  x: number,
  z: number,
  scale: number,
  colliders: PropCollider[]
): void {
  const outAng = Math.atan2(z - def.z, x - def.x);
  const yaw = outAng - Math.PI / 2;
  const cyw = Math.cos(yaw);
  const syw = Math.sin(yaw);
  const u: V3 = [cyw, 0, syw];
  const w: V3 = [Math.cos(outAng), 0, Math.sin(outAng)];
  const S = scale;
  const put = (lu: number, lv: number, lw: number): V3 => [x + u[0] * lu + w[0] * lw, lv, z + u[2] * lu + w[2] * lw];
  const Rbound = boundaryRadius(def.index, outAng);
  const distLand = Math.hypot(x - def.x, z - def.z);
  const rimW = Math.max(1.8, Rbound - distLand);
  pushRock(buf, x, 0.05, z, 3.6 * S, 0.24 * S, 2.7 * S, 2.4, C.ashMound, C.ashMoundLight);
  const w0 = -1.45 * S;
  const w1 = rimW + 2.1 * S;
  const nSeg = 8;
  const axisPts: V3[] = [];
  for (let k = 0; k <= nSeg; k++) {
    const t = k / nSeg;
    const ww = w0 + (w1 - w0) * t;
    let yy: number;
    if (ww <= rimW - 0.4) {
      const tt = (ww - w0) / Math.max(0.01, rimW - 0.4 - w0);
      yy = 0.5 + 0.55 * Math.sin(Math.min(1, Math.max(0, tt)) * Math.PI * 0.62);
    } else {
      yy = 1.03 - (ww - (rimW - 0.4)) * 0.92;
    }
    axisPts.push(put(0, yy, ww));
  }
  for (let k = 0; k < nSeg; k++) {
    const a = axisPts[k]!;
    const b = axisPts[k + 1]!;
    const r0 = (0.92 - k * 0.032) * S;
    const r1 = (0.92 - (k + 1) * 0.032) * S;
    const bodyHex = k % 2 === 0 ? C.basaltMid : C.basaltDark;
    pushPrism(
      buf,
      a[0],
      a[1],
      a[2],
      b[0],
      b[1],
      b[2],
      r0,
      r1,
      8,
      bodyHex,
      0x866a78,
      k * 2.1 + 0.7,
      0,
      k === nSeg - 1,
      false
    );
    if (k > 0 && k < nSeg - 1) {
      const dx = b[0] - a[0];
      const dy = b[1] - a[1];
      const dz = b[2] - a[2];
      const len = Math.hypot(dx, dy, dz) || 1;
      pushRing(
        buf,
        a[0],
        a[1],
        a[2],
        [dx / len, dy / len, dz / len],
        r0 * 1.07,
        0.095 * S,
        k % 2 === 0 ? C.copper : C.bronze,
        0.03,
        12,
        5
      );
    }
  }
  const mouth = axisPts[nSeg]!;
  pushRock(buf, mouth[0], mouth[1], mouth[2], 0.55 * S, 0.5 * S, 0.55 * S, 1.3, C.obsidian, C.ironDark);
  pushRock(buf, mouth[0], mouth[1], mouth[2], 0.28 * S, 0.26 * S, 0.28 * S, 2.6, C.slagDeep, C.slagGold, 0.5);
  // broken masonry at the foot of the toppled stack
  const rnd = mulberry32(9412);
  for (let k = 0; k < 4; k++) {
    const p = put((rnd() - 0.5) * 2.4 * S, 0.24 + rnd() * 0.2, w0 + (rnd() - 0.5) * 1.0);
    pushRock(
      buf,
      p[0],
      p[1],
      p[2],
      (0.45 + rnd() * 0.3) * S,
      (0.28 + rnd() * 0.2) * S,
      (0.45 + rnd() * 0.25) * S,
      rnd() * 9,
      C.basaltDark,
      0x8e727e
    );
  }
  // frozen slag river caught mid-leap over the rim
  const uOff = 2.3 * S;
  const flowSpec: { w: number; y: number; r: number }[] = [
    { w: rimW - 1.35, y: 0.07, r: 0.32 },
    { w: rimW - 0.75, y: 0.12, r: 0.4 },
    { w: rimW - 0.18, y: 0.55, r: 0.46 },
    { w: rimW + 0.26, y: 0.86, r: 0.48 },
    { w: rimW + 0.68, y: 0.8, r: 0.4 },
    { w: rimW + 1.04, y: 0.2, r: 0.32 },
    { w: rimW + 1.3, y: -1.0, r: 0.22 },
    { w: rimW + 1.42, y: -2.35, r: 0.12 },
  ];
  const flowPts = flowSpec.map((f, i) => put(uOff + Math.sin(i * 0.8) * 0.14 * S, f.y, f.w));
  const flowCols = [C.slagDeep, C.slagAmber, C.slagGold, C.slagGold, C.slagGold, C.slagAmber, C.slagAmber, C.slagDeep];
  for (let k = 0; k < flowPts.length - 1; k++) {
    const a = flowPts[k]!;
    const b = flowPts[k + 1]!;
    pushTube(buf, a[0], a[1], a[2], b[0], b[1], b[2], flowSpec[k]!.r * S, 8, flowCols[k]!, 0.38, false);
    if (k > 0 && k < flowSpec.length - 1) {
      const p = put(uOff + Math.sin(k * 0.8) * 0.14 * S, flowSpec[k]!.y, flowSpec[k]!.w);
      pushRing(buf, p[0], p[1], p[2], [w[0], 0.1, w[2]], flowSpec[k]!.r * 1.02 * S, 0.06 * S, C.slagGold, 0.3, 10, 4);
    }
    if (k < 2) {
      const p = put(uOff + (k % 2 === 0 ? 0.42 : -0.4) * S, 0.09, (flowSpec[k]!.w + flowSpec[k + 1]!.w) * 0.5);
      pushRock(buf, p[0], p[1], p[2], 0.24 * S, 0.1 * S, 0.36 * S, k * 2.2 + 0.6, C.slagDeep, C.slagAmber, 0.28);
    }
  }
  // frozen droplets and splash beads alongside the fall
  for (let k = 0; k < 7; k++) {
    const f = flowSpec[3 + (k % 4)]!;
    const p = put(
      uOff + (k % 2 === 0 ? 1 : -1) * (0.36 + 0.08 * k) * S,
      f.y + 0.28 - (k % 2) * 0.55,
      f.w + 0.18 * (k % 2 === 0 ? 1 : -1)
    );
    pushRock(
      buf,
      p[0],
      p[1],
      p[2],
      (0.11 + 0.045 * k) * S,
      (0.12 + 0.045 * k) * S,
      (0.11 + 0.04 * k) * S,
      k * 1.7 + 0.4,
      C.slagDeep,
      C.slagGold,
      0.36
    );
  }
  const c0 = put(0, 0, w0 + 0.6 * S);
  const c1 = put(0, 0, Math.min(rimW - 1.1, 0.5 * S));
  colliders.push({ x: c0[0], z: c0[2], r: 1.5 * S });
  colliders.push({ x: c1[0], z: c1[2], r: 1.3 * S });
}

function buildStairBasalt(buf: PropBuf, colliders: PropCollider[]): void {
  const ang = EMBER_STAIR.angle;
  const dx = Math.cos(ang);
  const dz = Math.sin(ang);
  const tx = -dz;
  const tz = dx;
  const tops = [0x9a7c7e, 0x8a6f7a, 0xa08682];
  for (const side of [-1, 1]) {
    for (let k = 0; k < 3; k++) {
      const along = 0.15 + k * 0.85;
      const off = side * (2.0 + (k % 2) * 0.22);
      const cx = EMBER_STAIR.x + dx * along + tx * off;
      const cz = EMBER_STAIR.z + dz * along + tz * off;
      const rad = 0.42 + (k % 2) * 0.1;
      const h = [1.0, 1.65, 2.3][(k + (side > 0 ? 1 : 0)) % 3]! * (0.9 + 0.1 * ((k * 7 + side) % 3));
      const lean = 0.12 + 0.08 * k;
      pushPrism(
        buf,
        cx,
        -0.25,
        cz,
        cx + (tx * side * 0.6 + dx * 0.2) * lean,
        h,
        cz + (tz * side * 0.6 + dz * 0.2) * lean,
        rad,
        rad * 0.82,
        6,
        k % 2 === 0 ? C.basaltDark : C.basaltMid,
        tops[k % tops.length]!,
        k * 1.9 + side * 0.8 + 1.1,
        0,
        true,
        false
      );
      if (k === 1) {
        pushRock(buf, cx, h + 0.08, cz, rad * 0.6, rad * 0.32, rad * 0.58, k + 1.3, C.basaltDark, 0x9a7c7e);
      }
      if (k < 2) colliders.push({ x: cx, z: cz, r: rad + 0.2 });
    }
  }
  // low basalt plinth meeting the lowest crystal step
  const px = EMBER_STAIR.x - dx * 0.3;
  const pz = EMBER_STAIR.z - dz * 0.3;
  pushBox(buf, px, 0.12, pz, ang, 1.7, 0.14, 0.75, col(C.basaltMid));
  pushBox(buf, px - dx * 0.35, 0.05, pz - dz * 0.35, ang, 1.4, 0.08, 0.9, col(C.basaltDark));
}

function buildGiantHammer(
  buf: PropBuf,
  x: number,
  z: number,
  yaw: number,
  scale: number,
  colliders: PropCollider[]
): void {
  const cyw = Math.cos(yaw);
  const syw = Math.sin(yaw);
  const u: V3 = [cyw, 0, syw];
  const v: V3 = [0, 1, 0];
  const w: V3 = [-syw, 0, cyw];
  const S = scale;
  const put = (lu: number, lv: number, lw: number): V3 => [x + u[0] * lu + w[0] * lw, lv, z + u[2] * lu + w[2] * lw];
  pushRock(buf, x, 0.04, z, 2.5 * S, 0.2 * S, 1.9 * S, 2.1, C.ashMound, C.ashMoundLight);
  const headC = put(0, 0.62 * S, 0);
  pushOBB(buf, headC[0], headC[1], headC[2], u, v, w, 0.62 * S, 0.56 * S, 1.05 * S, col(C.ironMid));
  pushOBB(
    buf,
    headC[0],
    headC[1] - 0.56 * S + 0.09 * S,
    headC[2],
    u,
    v,
    w,
    0.66 * S,
    0.12 * S,
    1.09 * S,
    col(C.ironDark)
  );
  pushOBB(buf, headC[0], headC[1] + 0.5 * S, headC[2], u, v, w, 0.66 * S, 0.1 * S, 1.09 * S, col(C.copper));
  const bandA = put(-0.3 * S, 0.62 * S, 0);
  pushOBB(buf, bandA[0], bandA[1], bandA[2], u, v, w, 0.09 * S, 0.59 * S, 1.1 * S, col(C.copperLight), 0.05);
  const bandB = put(0.3 * S, 0.62 * S, 0);
  pushOBB(buf, bandB[0], bandB[1], bandB[2], u, v, w, 0.09 * S, 0.59 * S, 1.1 * S, col(C.brass), 0.05);
  const h0 = put(0.6 * S, 0.56 * S, 0);
  const h1 = put(3.5 * S, 0.17 * S, 0.12 * S);
  pushPrism(buf, h0[0], h0[1], h0[2], h1[0], h1[1], h1[2], 0.2 * S, 0.15 * S, 8, C.bronze, C.copperLight, 1.9, 0);
  for (const t of [0.12, 0.55, 0.92]) {
    const bx = h0[0] + (h1[0] - h0[0]) * t;
    const by = h0[1] + (h1[1] - h0[1]) * t;
    const bz = h0[2] + (h1[2] - h0[2]) * t;
    pushRing(buf, bx, by, bz, [h1[0] - h0[0], h1[1] - h0[1], h1[2] - h0[2]], 0.2 * S, 0.05 * S, C.brass, 0, 10, 5);
  }
  pushRock(buf, h1[0], h1[1], h1[2], 0.26 * S, 0.24 * S, 0.26 * S, 3.2, C.copperDark, C.brass);
  colliders.push({ x: headC[0], z: headC[2], r: 1.45 * S });
  const mid = put(2.1 * S, 0, 0.08 * S);
  colliders.push({ x: mid[0], z: mid[2], r: 0.9 * S });
}

function addSmallGear(buf: PropBuf, x: number, z: number, yaw: number, scale: number, glow = 0): void {
  const cyw = Math.cos(yaw);
  const syw = Math.sin(yaw);
  pushTube(buf, x, 0.03, z, x, 0.16 * scale, z, 0.34 * scale, 10, C.bronze, glow, true);
  pushTube(buf, x, 0.15 * scale, z, x, 0.17 * scale, z, 0.13 * scale, 8, C.obsidian, 0, true);
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2;
    const tx = x + Math.cos(a) * 0.4 * scale;
    const tz = z + Math.sin(a) * 0.4 * scale;
    pushBox(buf, tx, 0.11 * scale, tz, yaw + a, 0.11 * scale, 0.07 * scale, 0.075 * scale, col(C.copper), glow);
  }
  void cyw;
  void syw;
}

function addBucket(buf: PropBuf, x: number, z: number, scale: number): void {
  pushPrism(
    buf,
    x,
    0.02,
    z,
    x,
    0.5 * scale,
    z,
    0.28 * scale,
    0.4 * scale,
    10,
    C.copper,
    C.bronze,
    x + z,
    0,
    false,
    false
  );
  pushTube(buf, x, 0.49 * scale, z, x, 0.52 * scale, z, 0.34 * scale, 10, C.ironDark, 0, true);
  pushRing(buf, x, 0.53 * scale, z, [0, 1, 0], 0.4 * scale, 0.04 * scale, C.brass, 0.04, 12, 5);
  pushRing(buf, x, 0.68 * scale, z, [0.3, 0.2, 1], 0.34 * scale, 0.03 * scale, C.bronze, 0, 10, 4);
}

function addTongs(buf: PropBuf, x: number, z: number, yaw: number, scale: number): void {
  for (const side of [-1, 1]) {
    const a = yaw + side * 0.22;
    const x1 = x + Math.cos(a) * 0.62 * scale;
    const z1 = z + Math.sin(a) * 0.62 * scale;
    const x2 = x - Math.cos(a) * 0.62 * scale;
    const z2 = z - Math.sin(a) * 0.62 * scale;
    pushBox(
      buf,
      (x1 + x2) * 0.5 + side * 0.04,
      0.12,
      (z1 + z2) * 0.5,
      a,
      0.62 * scale,
      0.045 * scale,
      0.055 * scale,
      col(side < 0 ? C.ironMid : C.copper)
    );
  }
  pushRock(buf, x, 0.14, z, 0.09 * scale, 0.07 * scale, 0.09 * scale, 1.3, C.brass, C.copperLight);
}

function addIngots(buf: PropBuf, x: number, z: number, yaw: number, scale: number, rnd: () => number): void {
  const colMap = [C.copper, C.bronze, C.bronzeLight, C.brass];
  const n = 3 + Math.floor(rnd() * 2);
  for (let k = 0; k < n; k++) {
    const layer = k === 3 ? 1 : 0;
    const ox = [0, 0.44, -0.4, 0.04][k % 4]! * scale;
    const oz = (k === 3 ? 0 : (k - 1) * 0.23) * scale;
    const cx = x + Math.cos(yaw) * ox - Math.sin(yaw) * oz;
    const cz = z + Math.sin(yaw) * ox + Math.cos(yaw) * oz;
    pushBox(
      buf,
      cx,
      (0.1 + layer * 0.21) * scale,
      cz,
      yaw + (k % 2 === 0 ? 0.04 : -0.06),
      0.24 * scale,
      0.1 * scale,
      0.16 * scale,
      col(colMap[k % colMap.length]!),
      0.02
    );
  }
}

function addCoalHeap(buf: PropBuf, x: number, z: number, scale: number, rnd: () => number): void {
  pushRock(buf, x, 0.08 * scale, z, 0.5 * scale, 0.3 * scale, 0.46 * scale, 1.1, C.coal, C.ironDark);
  for (let k = 0; k < 4; k++) {
    const a = rnd() * Math.PI * 2;
    const rr = rnd() * 0.34 * scale;
    pushRock(
      buf,
      x + Math.cos(a) * rr,
      (0.2 + rnd() * 0.14) * scale,
      z + Math.sin(a) * rr,
      (0.14 + rnd() * 0.07) * scale,
      (0.11 + rnd() * 0.05) * scale,
      (0.14 + rnd() * 0.06) * scale,
      rnd() * 9,
      C.coal,
      C.slagDeep,
      0.18 + rnd() * 0.16
    );
  }
}

function addChainPile(buf: PropBuf, x: number, z: number, yaw: number, scale: number): void {
  const pts: V3[] = [];
  for (let k = 0; k <= 4; k++) {
    const t = k / 4;
    pts.push([
      x + Math.cos(yaw) * (t - 0.5) * 1.5 * scale + Math.sin(t * Math.PI * 2) * 0.24 * scale,
      0.13 * scale + Math.sin(t * Math.PI) * 0.12 * scale,
      z + Math.sin(yaw) * (t - 0.5) * 1.5 * scale + Math.cos(t * Math.PI * 2) * 0.24 * scale,
    ]);
  }
  addChain(buf, pts, 0.52 * scale, 0.32 * scale, 0.065 * scale, C.copper);
}

function buildSmallClusters(
  buf: PropBuf,
  defs: readonly EmberIsletDef[],
  quality: 'high' | 'low',
  rnd: () => number
): void {
  for (let i = 0; i < defs.length; i++) {
    const def = defs[i]!;
    const pools = EMBER_POOLS[i]!;
    const channels = EMBER_CHANNELS[i]!;
    const springs = EMBER_SPRINGS[i]!;
    const bridges = EMBER_BRIDGES.filter((b) => b.from === i || b.to === i);
    const forges = EMBER_FORGE_SPOTS.filter((f) => f.islet === i);
    const curios = EMBER_CURIO.filter((c) => c.islet === i);
    const want = quality === 'high' ? 7 : 3;
    let placed = 0;
    for (let t = 0; t < 220 && placed < want; t++) {
      const ang = rnd() * Math.PI * 2;
      const R = boundaryRadius(i, ang);
      const rr = R * (0.68 + rnd() * 0.19);
      const x = def.x + Math.cos(ang) * rr;
      const z = def.z + Math.sin(ang) * rr;
      if (!insideIslet(i, x, z, 0.9)) continue;
      if (pathDistanceAt(i, x, z) < 1.35) continue;
      let ok = true;
      for (const p of pools) if (Math.hypot(x - p.x, z - p.z) < p.r + POOL_RIM + 1.0) ok = false;
      for (const c of channels) if (channelDistance(c, x, z) < c.w * 0.5 + 1.1) ok = false;
      for (const s of springs) if (Math.hypot(x - s.x, z - s.z) < s.r + 1.1) ok = false;
      for (const f of forges) if (Math.hypot(x - f.x, z - f.z) < f.radius + 1.0) ok = false;
      for (const c of curios) if (Math.hypot(x - c.x, z - c.z) < 2.0) ok = false;
      for (const b of bridges) {
        const hx = b.from === i ? b.startX : b.endX;
        const hz = b.from === i ? b.startZ : b.endZ;
        if (Math.hypot(x - hx, z - hz) < 3.2) ok = false;
      }
      if (i === 0) {
        if (Math.hypot(x - EMBER_ECHO.x, z - EMBER_ECHO.z) < 2.4) ok = false;
        if (Math.hypot(x - EMBER_STAIR.x, z - EMBER_STAIR.z) < 3.0) ok = false;
      }
      if (i === 4 && Math.hypot(x - EMBER_HEARTH.x, z - EMBER_HEARTH.z) < 7.4) ok = false;
      for (const lm of EMBER_LANDMARKS)
        if (lm.islet === i && Math.hypot(x - lm.x, z - lm.z) < lm.radius + 1.3) ok = false;
      if (
        i === 4 &&
        (Math.hypot(x - HEARTH_ANVIL.x, z - HEARTH_ANVIL.z) < 3.6 ||
          Math.hypot(x - HEARTH_HAMMER.x, z - HEARTH_HAMMER.z) < 3.0)
      )
        ok = false;
      if (!ok) continue;
      const yaw = rnd() * Math.PI * 2;
      const scale = 0.85 + rnd() * 0.28;
      const kinds: string[] = ['ingots', 'gear', 'bucket', 'coal', 'tongs', 'chain'];
      for (let s = kinds.length - 1; s > 0; s--) {
        const j = Math.floor(rnd() * (s + 1));
        const tmp = kinds[s]!;
        kinds[s] = kinds[j]!;
        kinds[j] = tmp;
      }
      const count = 2 + Math.floor(rnd() * 2);
      for (let k = 0; k < count; k++) {
        const oa = rnd() * Math.PI * 2;
        const orr = k === 0 ? 0 : (0.55 + rnd() * 0.35) * scale;
        const ix = x + Math.cos(oa) * orr;
        const iz = z + Math.sin(oa) * orr;
        const kind = kinds[k]!;
        if (kind === 'ingots') addIngots(buf, ix, iz, yaw + rnd() * 0.6, scale * 0.95, rnd);
        else if (kind === 'gear') addSmallGear(buf, ix, iz, yaw, scale * 0.9);
        else if (kind === 'bucket') addBucket(buf, ix, iz, scale * 0.9);
        else if (kind === 'coal') addCoalHeap(buf, ix, iz, scale * 0.85, rnd);
        else if (kind === 'tongs') addTongs(buf, ix, iz, yaw + rnd() * 0.8, scale * 0.9);
        else addChainPile(buf, ix, iz, yaw + rnd() * 0.9, scale * 0.9);
      }
      placed++;
    }
  }
}

export function createEmberProps(defs: readonly EmberIsletDef[], quality: 'high' | 'low'): EmberPropsView {
  const root = new THREE.Group();
  root.name = 'ember_props';
  const colliders: PropCollider[] = [];
  const buf = newBuf();

  // clearance predicate for decorative placements: keep pools, channels, paths, springs, landmarks and bridge heads free
  const clearance = (i: number) => {
    const def = defs[i]!;
    const pools = EMBER_POOLS[i]!;
    const channels = EMBER_CHANNELS[i]!;
    const springs = EMBER_SPRINGS[i]!;
    const bridges = EMBER_BRIDGES.filter((b) => b.from === i || b.to === i);
    const forges = EMBER_FORGE_SPOTS.filter((f) => f.islet === i);
    const curios = EMBER_CURIO.filter((c) => c.islet === i);
    return (x: number, z: number, r: number): boolean => {
      if (!insideIslet(i, x, z, r + 0.3)) return false;
      if (pathDistanceAt(i, x, z) < PATH_WIDTH * 0.5 + r + 0.35) return false;
      for (const p of pools) {
        if (Math.hypot(x - p.x, z - p.z) < p.r + POOL_RIM + r + 0.2) return false;
      }
      for (const c of channels) {
        if (channelDistance(c, x, z) < c.w * 0.5 + r + 0.2) return false;
      }
      for (const s of springs) {
        if (Math.hypot(x - s.x, z - s.z) < s.r + r + 0.35) return false;
      }
      for (const f of forges) {
        if (Math.hypot(x - f.x, z - f.z) < f.radius * 0.85 + r) return false;
      }
      for (const c of curios) {
        if (Math.hypot(x - c.x, z - c.z) < 1.4 + r) return false;
      }
      for (const b of bridges) {
        const hx = b.from === i ? b.startX : b.endX;
        const hz = b.from === i ? b.startZ : b.endZ;
        if (Math.hypot(x - hx, z - hz) < 2.6 + r) return false;
      }
      if (i === 0) {
        if (Math.hypot(x - EMBER_ECHO.x, z - EMBER_ECHO.z) < 2.0 + r) return false;
        if (Math.hypot(x - EMBER_STAIR.x, z - EMBER_STAIR.z) < 2.6 + r) return false;
      }
      if (i === 4 && Math.hypot(x - EMBER_HEARTH.x, z - EMBER_HEARTH.z) < 5.6 + r) return false;
      void def;
      return true;
    };
  };
  const predicates = defs.map((_, i) => clearance(i));
  isClear = { of: (i: number) => predicates[i] ?? (() => true) };

  buildPoolRims(buf, defs);
  buildEchoWall(buf, colliders);
  buildStairBasalt(buf, colliders);
  buildHearth(buf, colliders);
  for (const lm of EMBER_LANDMARKS) {
    const def = defs[lm.islet]!;
    const outAng = Math.atan2(lm.z - def.z, lm.x - def.x);
    const yaw = outAng - Math.PI / 2;
    if (lm.kind === 'rack') buildGiantRack(buf, lm.x, lm.z, yaw, 0.85, colliders);
    else if (lm.kind === 'kettles') buildGiantKettles(buf, lm.x, lm.z, yaw, 0.95, colliders);
    else buildToppledChimney(buf, def, lm.x, lm.z, 0.95, colliders);
  }
  const bossDef = defs[4]!;
  buildAnvil(
    buf,
    HEARTH_ANVIL.x,
    HEARTH_ANVIL.z,
    Math.atan2(bossDef.z - HEARTH_ANVIL.z, bossDef.x - HEARTH_ANVIL.x),
    1.65,
    colliders
  );
  buildGiantHammer(buf, HEARTH_HAMMER.x, HEARTH_HAMMER.z, 0.9, 1.35, colliders);
  for (const spot of EMBER_FORGE_SPOTS) buildForgeSpot(buf, spot, colliders);
  for (const cur of EMBER_CURIO) {
    if (cur.kind === 'brazier') buildBrazier(buf, cur.x, cur.z, colliders);
    else buildCurioSpringRing(buf, cur.x, cur.z, colliders);
  }
  for (let i = 0; i < defs.length; i++) {
    buildRimColumns(buf, defs[i]!, colliders, mulberry32(3300 + i * 71), i === 4, quality);
  }
  addDecorativeChains(buf, defs);
  buildScatterRocks(buf, defs, quality, colliders);
  buildSmallClusters(buf, defs, quality, mulberry32(5501));

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(buf.pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(buf.col, 3));
  geo.setAttribute('aGlow', new THREE.Float32BufferAttribute(buf.glow, 1));
  geo.setIndex(buf.idx);
  geo.computeVertexNormals();
  const mat = createEmberToonMaterial({
    vertexColors: true,
    flatShading: true,
    islet: -2,
    rim: 0.2,
    glowAttr: true,
    glowStrength: 1.6,
    ashDust: 0.62,
    fadeNearFocus: true,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'ember_props_merged';
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  root.add(mesh);

  // separate meshes: echo glyphs, crystal stair, curio spring water
  root.add(makeEchoGlyphMesh());
  const stair = buildCrystalStair(colliders);
  root.add(stair);
  const curioSpring = EMBER_CURIO.find((c) => c.kind === 'spring');
  if (curioSpring) root.add(makeCurioSpringMesh(curioSpring.x, curioSpring.z));

  return { root, colliders };
}
