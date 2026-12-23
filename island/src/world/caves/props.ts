import * as THREE from 'three';
import type { CaveIsletDef } from './layout.ts';
import {
  CAVE_ISLET_DEFS,
  CAVES_BRIDGES,
  CAVES_CRYSTALS,
  CAVES_ECHO,
  PATH_WIDTH,
  boundaryRadius,
  heightAtIslet,
  pathDistanceAt,
} from './layout.ts';
import { createCaveToonMaterial } from './toon.ts';
import { CAVES_UNIFORMS } from './uniforms.ts';
import { mulberry32 } from '../noise.ts';

export interface PropCollider {
  x: number;
  z: number;
  r: number;
}

export interface CavePropsView {
  root: THREE.Group;
  colliders: PropCollider[];
  collidersByIslet: PropCollider[][];
}

interface MeshBuf {
  pos: number[];
  col: number[];
  glow: number[];
  idx: number[];
}

function newBuf(): MeshBuf {
  return { pos: [], col: [], glow: [], idx: [] };
}

function addDiamond(buf: MeshBuf, x: number, y: number, z: number, r: number, color: THREE.Color): void {
  const base = buf.pos.length / 3;
  const h = r * 1.3;
  buf.pos.push(x, y + h, z, x, y - h, z, x + r, y, z, x - r, y, z, x, y, z + r, x, y, z - r);
  for (let k = 0; k < 6; k++) buf.col.push(color.r, color.g, color.b);
  const ring = [2, 4, 3, 5];
  for (let k = 0; k < 4; k++) {
    const a = base + ring[k]!;
    const b = base + ring[(k + 1) % 4]!;
    buf.idx.push(base, a, b, base + 1, b, a);
  }
}

function bufToGeometry(buf: MeshBuf, withGlow: boolean): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(buf.pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(buf.col, 3));
  if (withGlow) geo.setAttribute('aGlow', new THREE.Float32BufferAttribute(buf.glow, 1));
  geo.setIndex(buf.idx);
  geo.computeVertexNormals();
  return geo;
}

// --- icosahedron template (subdivided once for chunky rounded boulders) ---
const ICO_T = (1 + Math.sqrt(5)) / 2;
const ICO_BASE_VERTS: readonly [number, number, number][] = [
  [-1, ICO_T, 0],
  [1, ICO_T, 0],
  [-1, -ICO_T, 0],
  [1, -ICO_T, 0],
  [0, -1, ICO_T],
  [0, 1, ICO_T],
  [0, -1, -ICO_T],
  [0, 1, -ICO_T],
  [ICO_T, 0, -1],
  [ICO_T, 0, 1],
  [-ICO_T, 0, -1],
  [-ICO_T, 0, 1],
].map((v) => {
  const l = Math.hypot(v[0], v[1], v[2]);
  return [v[0] / l, v[1] / l, v[2] / l] as [number, number, number];
});
const ICO_BASE_FACES: readonly [number, number, number][] = [
  [0, 11, 5],
  [0, 5, 1],
  [0, 1, 7],
  [0, 7, 10],
  [0, 10, 11],
  [1, 5, 9],
  [5, 11, 4],
  [11, 10, 2],
  [10, 7, 6],
  [7, 1, 8],
  [3, 9, 4],
  [3, 4, 2],
  [3, 2, 6],
  [3, 6, 8],
  [3, 8, 9],
  [4, 9, 5],
  [2, 4, 11],
  [6, 2, 10],
  [8, 6, 7],
  [9, 8, 1],
];
const ICO = (() => {
  const verts: [number, number, number][] = ICO_BASE_VERTS.map((v) => [v[0], v[1], v[2]]);
  const cache = new Map<string, number>();
  const mid = (a: number, b: number): number => {
    const key = a < b ? `${a}_${b}` : `${b}_${a}`;
    const hit = cache.get(key);
    if (hit !== undefined) return hit;
    const va = verts[a]!;
    const vb = verts[b]!;
    const x = (va[0] + vb[0]) / 2;
    const y = (va[1] + vb[1]) / 2;
    const z = (va[2] + vb[2]) / 2;
    const l = Math.hypot(x, y, z) || 1;
    verts.push([x / l, y / l, z / l]);
    const idx = verts.length - 1;
    cache.set(key, idx);
    return idx;
  };
  const faces: [number, number, number][] = [];
  for (const [a, b, c] of ICO_BASE_FACES) {
    const ab = mid(a, b);
    const bc = mid(b, c);
    const ca = mid(c, a);
    faces.push([a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca]);
  }
  return { verts, faces };
})();

const ROCK_COLORS = [0x6c72c4, 0x7f7fd4, 0x8d7ee2, 0x5f66b8, 0x7b67cc, 0x6f86d4];
const MOSS_ROCK = 0x3ac4ad;
const MOSS_ROCK_LIGHT = 0x9af0d4;

function hashf(a: number, b: number): number {
  let h = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function appendRock(
  buf: MeshBuf,
  cx: number,
  cy: number,
  cz: number,
  rx: number,
  ry: number,
  rz: number,
  rotY: number,
  tiltX: number,
  tiltZ: number,
  mossy: boolean,
  seed: number,
  baseHex: number
): void {
  const base = new THREE.Color(baseHex);
  const moss = new THREE.Color(MOSS_ROCK);
  const mossL = new THREE.Color(MOSS_ROCK_LIGHT);
  const cosY = Math.cos(rotY);
  const sinY = Math.sin(rotY);
  const cosX = Math.cos(tiltX);
  const sinX = Math.sin(tiltX);
  const cosZ = Math.cos(tiltZ);
  const sinZ = Math.sin(tiltZ);
  const world: [number, number, number][] = [];
  for (let i = 0; i < ICO.verts.length; i++) {
    const v = ICO.verts[i]!;
    const j = 1 + (hashf(seed * 17 + 3, i * 31 + 7) - 0.5) * 0.24;
    const x0 = v[0] * rx * j;
    const y0 = v[1] * ry * j;
    const z0 = v[2] * rz * j;
    const x1 = x0 * cosZ - y0 * sinZ;
    const y1 = x0 * sinZ + y0 * cosZ;
    const y2 = y1 * cosX - z0 * sinX;
    const z2 = y1 * sinX + z0 * cosX;
    const x3 = x1 * cosY + z2 * sinY;
    const z3 = -x1 * sinY + z2 * cosY;
    world.push([x3 + cx, y2 + cy, z3 + cz]);
  }
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  const ab = new THREE.Vector3();
  const ac = new THREE.Vector3();
  const n = new THREE.Vector3();
  const centroid = new THREE.Vector3();
  const col = new THREE.Color();
  const start = buf.pos.length / 3;
  for (let f = 0; f < ICO.faces.length; f++) {
    const face = ICO.faces[f]!;
    a.set(...world[face[0]]!);
    b.set(...world[face[1]]!);
    c.set(...world[face[2]]!);
    ab.subVectors(b, a);
    ac.subVectors(c, a);
    n.crossVectors(ab, ac).normalize();
    centroid
      .copy(a)
      .add(b)
      .add(c)
      .multiplyScalar(1 / 3);
    const outward = n.x * (centroid.x - cx) + n.y * (centroid.y - cy) + n.z * (centroid.z - cz);
    if (outward < 0) {
      const tmp = b.clone();
      b.copy(c);
      c.copy(tmp);
      n.negate();
    }
    const shade = 0.88 + 0.2 * hashf(seed + f * 13, 5) + 0.3 * Math.max(0, n.y);
    col.copy(base);
    if (n.y > 0.05) {
      col.lerp(mossy ? moss : new THREE.Color(0xa7a4ec), mossy ? 0.7 + 0.24 * hashf(seed + 9, f) : 0.3);
      if (mossy && n.y > 0.5) col.lerp(mossL, 0.42);
    } else if (n.y < -0.2) {
      col.multiplyScalar(0.72);
    }
    col.multiplyScalar(shade * 1.12);
    buf.pos.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
    for (let k = 0; k < 3; k++) buf.col.push(col.r, col.g, col.b);
    buf.idx.push(start + f * 3, start + f * 3 + 1, start + f * 3 + 2);
  }
}

const CRYSTAL_HUES = [0x2fe6d0, 0x9578ff, 0xff6fc0] as const;

function pickHue(rnd: () => number, weights: readonly [number, number, number]): number {
  const r = rnd() * (weights[0] + weights[1] + weights[2]);
  if (r < weights[0]) return CRYSTAL_HUES[0];
  if (r < weights[0] + weights[1]) return CRYSTAL_HUES[1];
  return CRYSTAL_HUES[2];
}

function crystalMatrix(tiltX: number, tiltZ: number, rotY: number): THREE.Matrix4 {
  const quat = new THREE.Quaternion().setFromEuler(new THREE.Euler(tiltX, rotY, tiltZ, 'YXZ'));
  return new THREE.Matrix4().makeRotationFromQuaternion(quat);
}

function appendCrystalShard(
  buf: MeshBuf,
  x: number,
  y: number,
  z: number,
  radius: number,
  height: number,
  tiltX: number,
  tiltZ: number,
  rotY: number,
  colorHex: number,
  sides: number,
  seed: number
): void {
  const baseCol = new THREE.Color(colorHex).multiplyScalar(0.78);
  const mat = crystalMatrix(tiltX, tiltZ, rotY);
  const origin = new THREE.Vector3(x, y, z);
  const v3 = new THREE.Vector3();
  const ringA: THREE.Vector3[] = [];
  const ringB: THREE.Vector3[] = [];
  const ringC: THREE.Vector3[] = [];
  const yB = height * 0.34;
  const yC = height * 0.72;
  const tip = new THREE.Vector3(0, height, 0).applyMatrix4(mat).add(origin);
  for (let s = 0; s < sides; s++) {
    const a = (s / sides) * Math.PI * 2 + seed * 0.7;
    const rA = radius * (0.66 + 0.08 * hashf(seed, s));
    const rB = radius * (0.95 + 0.1 * hashf(seed + 4, s));
    const rC = radius * (0.5 + 0.08 * hashf(seed + 8, s));
    v3.set(Math.cos(a) * rA, 0, Math.sin(a) * rA)
      .applyMatrix4(mat)
      .add(origin);
    ringA.push(v3.clone());
    v3.set(Math.cos(a) * rB, yB, Math.sin(a) * rB)
      .applyMatrix4(mat)
      .add(origin);
    ringB.push(v3.clone());
    v3.set(Math.cos(a) * rC, yC, Math.sin(a) * rC)
      .applyMatrix4(mat)
      .add(origin);
    ringC.push(v3.clone());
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
    const start = buf.pos.length / 3;
    buf.pos.push(p0.x, p0.y, p0.z, p1.x, p1.y, p1.z, p2.x, p2.y, p2.z);
    tmp.copy(baseCol).multiplyScalar(s0);
    buf.col.push(tmp.r, tmp.g, tmp.b);
    tmp.copy(baseCol).multiplyScalar(s1);
    buf.col.push(tmp.r, tmp.g, tmp.b);
    tmp.copy(baseCol).multiplyScalar(s2);
    buf.col.push(tmp.r, tmp.g, tmp.b);
    buf.idx.push(start, start + 1, start + 2);
  };
  for (let s = 0; s < sides; s++) {
    const s1 = (s + 1) % sides;
    const sh = 0.86 + 0.22 * hashf(seed + 11, s);
    addTri(ringA[s]!, ringB[s]!, ringA[s1]!, 0.55 * sh, 0.84 * sh, 0.55 * sh);
    addTri(ringA[s1]!, ringB[s]!, ringB[s1]!, 0.55 * sh, 0.84 * sh, 0.84 * sh);
    addTri(ringB[s]!, ringC[s]!, ringB[s1]!, 0.9 * sh, 1.1 * sh, 0.9 * sh);
    addTri(ringB[s1]!, ringC[s]!, ringC[s1]!, 0.9 * sh, 1.1 * sh, 1.1 * sh);
    addTri(ringC[s]!, tip, ringC[s1]!, 1.14 * sh, 1.42 * sh, 1.14 * sh);
  }
}

function appendBrokenPillar(
  buf: MeshBuf,
  x: number,
  y: number,
  z: number,
  radius: number,
  height: number,
  tiltX: number,
  tiltZ: number,
  rotY: number,
  colorHex: number,
  seed: number
): void {
  const baseCol = new THREE.Color(colorHex).multiplyScalar(0.78);
  const mat = crystalMatrix(tiltX, tiltZ, rotY);
  const origin = new THREE.Vector3(x, y, z);
  const sides = 6;
  const v3 = new THREE.Vector3();
  const ringA: THREE.Vector3[] = [];
  const ringB: THREE.Vector3[] = [];
  const ringC: THREE.Vector3[] = [];
  const top: THREE.Vector3[] = [];
  const yB = height * 0.36;
  const yC = height * 0.74;
  for (let s = 0; s < sides; s++) {
    const a = (s / sides) * Math.PI * 2 + seed * 0.5;
    const rA = radius * (0.86 + 0.08 * hashf(seed, s));
    const rB = radius * (1.0 + 0.12 * hashf(seed + 4, s));
    const rC = radius * (0.74 + 0.1 * hashf(seed + 8, s));
    const rT = radius * (0.62 + 0.14 * hashf(seed + 12, s));
    const fracTop = 0.82 + 0.2 * hashf(seed + 16, s);
    v3.set(Math.cos(a) * rA, 0, Math.sin(a) * rA)
      .applyMatrix4(mat)
      .add(origin);
    ringA.push(v3.clone());
    v3.set(Math.cos(a) * rB, yB, Math.sin(a) * rB)
      .applyMatrix4(mat)
      .add(origin);
    ringB.push(v3.clone());
    v3.set(Math.cos(a) * rC, yC, Math.sin(a) * rC)
      .applyMatrix4(mat)
      .add(origin);
    ringC.push(v3.clone());
    v3.set(Math.cos(a) * rT, height * fracTop, Math.sin(a) * rT)
      .applyMatrix4(mat)
      .add(origin);
    top.push(v3.clone());
  }
  const topCenter = new THREE.Vector3(0, height * 0.9, 0).applyMatrix4(mat).add(origin);
  const tmp = new THREE.Color();
  const addTri = (
    p0: THREE.Vector3,
    p1: THREE.Vector3,
    p2: THREE.Vector3,
    s0: number,
    s1: number,
    s2: number
  ): void => {
    const start = buf.pos.length / 3;
    buf.pos.push(p0.x, p0.y, p0.z, p1.x, p1.y, p1.z, p2.x, p2.y, p2.z);
    tmp.copy(baseCol).multiplyScalar(s0);
    buf.col.push(tmp.r, tmp.g, tmp.b);
    tmp.copy(baseCol).multiplyScalar(s1);
    buf.col.push(tmp.r, tmp.g, tmp.b);
    tmp.copy(baseCol).multiplyScalar(s2);
    buf.col.push(tmp.r, tmp.g, tmp.b);
    buf.idx.push(start, start + 1, start + 2);
  };
  for (let s = 0; s < sides; s++) {
    const s1 = (s + 1) % sides;
    const sh = 0.86 + 0.22 * hashf(seed + 21, s);
    addTri(ringA[s]!, ringB[s]!, ringA[s1]!, 0.5 * sh, 0.78 * sh, 0.5 * sh);
    addTri(ringA[s1]!, ringB[s]!, ringB[s1]!, 0.5 * sh, 0.78 * sh, 0.78 * sh);
    addTri(ringB[s]!, ringC[s]!, ringB[s1]!, 0.8 * sh, 1.02 * sh, 0.8 * sh);
    addTri(ringB[s1]!, ringC[s]!, ringC[s1]!, 0.8 * sh, 1.02 * sh, 1.02 * sh);
    addTri(ringC[s]!, top[s]!, ringC[s1]!, 0.98 * sh, 1.16 * sh, 0.98 * sh);
    addTri(ringC[s1]!, top[s]!, top[s1]!, 0.98 * sh, 1.16 * sh, 1.16 * sh);
    addTri(top[s]!, topCenter, top[s1]!, 1.25 * sh, 0.52, 1.25 * sh);
  }
}

function appendCluster(
  buf: MeshBuf,
  cx: number,
  cy: number,
  cz: number,
  mainR: number,
  mainH: number,
  colorHex: number,
  rnd: () => number
): void {
  const shards = 3 + Math.floor(rnd() * 3);
  const baseY = cy - 0.08;
  appendCrystalShard(
    buf,
    cx,
    baseY,
    cz,
    mainR,
    mainH,
    (rnd() - 0.5) * 0.22,
    (rnd() - 0.5) * 0.22,
    rnd() * 6.28,
    colorHex,
    6,
    Math.floor(rnd() * 999)
  );
  for (let s = 1; s < shards; s++) {
    const a = rnd() * Math.PI * 2 + s * 1.7;
    const off = mainR * (0.55 + rnd() * 0.55);
    const h = mainH * (0.34 + rnd() * 0.42);
    const r = mainR * (0.46 + rnd() * 0.34);
    const tx = Math.cos(a) * (0.28 + rnd() * 0.38);
    const tz = Math.sin(a) * (0.28 + rnd() * 0.38);
    const hue = rnd() < 0.62 ? colorHex : CRYSTAL_HUES[Math.floor(rnd() * 3)]!;
    appendCrystalShard(
      buf,
      cx + Math.cos(a) * off,
      baseY,
      cz + Math.sin(a) * off,
      r,
      h,
      tx,
      tz,
      rnd() * 6.28,
      hue,
      5 + Math.floor(rnd() * 2),
      Math.floor(rnd() * 999)
    );
  }
}

function appendMushroom(
  buf: MeshBuf,
  x: number,
  y: number,
  z: number,
  height: number,
  capR: number,
  colorHex: number,
  tiltX: number,
  tiltZ: number,
  rotY: number,
  seed: number
): void {
  const hue = new THREE.Color(colorHex);
  const stemCol = new THREE.Color(0xd8d2f0);
  const cream = new THREE.Color(0xfff8f0);
  const rot = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(tiltX, rotY, tiltZ, 'YXZ'));
  const origin = new THREE.Vector3(x, y, z);
  const pt = (lx: number, ly: number, lz: number): THREE.Vector3 =>
    new THREE.Vector3(lx, ly, lz).applyMatrix4(rot).add(origin);
  const sides = 6;
  const tmp = new THREE.Color();
  const pushTri = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, color: THREE.Color, glow: number): void => {
    const start = buf.pos.length / 3;
    buf.pos.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
    for (let k = 0; k < 3; k++) {
      buf.col.push(color.r, color.g, color.b);
      buf.glow.push(glow);
    }
    buf.idx.push(start, start + 1, start + 2);
  };
  const stemH = height * 0.62;
  const sr0 = capR * 0.34;
  const sr1 = capR * 0.26;
  for (let s = 0; s < sides; s++) {
    const a0 = (s / sides) * Math.PI * 2;
    const a1 = ((s + 1) / sides) * Math.PI * 2;
    const s0 = pt(Math.cos(a0) * sr0, 0, Math.sin(a0) * sr0);
    const s1 = pt(Math.cos(a1) * sr0, 0, Math.sin(a1) * sr0);
    const t0 = pt(Math.cos(a0) * sr1, stemH, Math.sin(a0) * sr1);
    const t1 = pt(Math.cos(a1) * sr1, stemH, Math.sin(a1) * sr1);
    tmp.copy(stemCol).multiplyScalar(0.82 + 0.12 * hashf(seed, s));
    pushTri(s0, t0, s1, tmp, 0.12);
    pushTri(s1, t0, t1, tmp, 0.12);
  }
  // cap dome
  const rings = 3;
  const lon = 7;
  const capH = height * 0.42;
  const rimR = capR;
  const ringPts: THREE.Vector3[][] = [];
  for (let r = 0; r <= rings; r++) {
    const t = r / rings;
    const rr = rimR * Math.cos(t * Math.PI * 0.5) * (1 - 0.22 * t * t);
    const yy = stemH + Math.sin(t * Math.PI * 0.5) * capH;
    const row: THREE.Vector3[] = [];
    for (let l = 0; l < lon; l++) {
      const a = (l / lon) * Math.PI * 2 + r * 0.2;
      const wob = 1 + 0.08 * Math.sin(a * 3 + seed);
      row.push(pt(Math.cos(a) * rr * wob, yy, Math.sin(a) * rr * wob));
    }
    ringPts.push(row);
  }
  const top = pt(0, stemH + capH * 1.02, 0);
  for (let r = 0; r < rings; r++) {
    const row0 = ringPts[r]!;
    const row1 = ringPts[r + 1]!;
    for (let l = 0; l < lon; l++) {
      const l1 = (l + 1) % lon;
      const hSpot = hashf(seed + r * 7, l * 5);
      tmp.copy(hue);
      if (hSpot > 0.78) tmp.lerp(cream, 0.75);
      else if (r === 0) tmp.lerp(cream, 0.12);
      tmp.multiplyScalar(0.86 + 0.22 * hashf(l, seed + r));
      pushTri(row0[l]!, row1[l]!, row0[l1]!, tmp, 1.0);
      pushTri(row0[l1]!, row1[l]!, row1[l1]!, tmp, 1.0);
    }
  }
  const lastRow = ringPts[rings]!;
  for (let l = 0; l < lon; l++) {
    const l1 = (l + 1) % lon;
    tmp.copy(hue).lerp(cream, 0.35).multiplyScalar(1.05);
    pushTri(lastRow[l]!, top, lastRow[l1]!, tmp, 1.1);
  }
  // underside glow
  const rim = ringPts[0]!;
  const under = pt(0, stemH - 0.02, 0);
  for (let l = 0; l < lon; l++) {
    const l1 = (l + 1) % lon;
    tmp.copy(hue).lerp(cream, 0.55);
    pushTri(rim[l1]!, under, rim[l]!, tmp, 0.95);
  }
}

function appendFrond(
  buf: MeshBuf,
  x: number,
  y: number,
  z: number,
  angle: number,
  length: number,
  width: number,
  lift: number,
  seed: number
): void {
  const cBase = new THREE.Color(0x1f7f78);
  const cMid = new THREE.Color(0x2fb79a);
  const cTip = new THREE.Color(0x7ff0bc);
  const dx = Math.cos(angle);
  const dz = Math.sin(angle);
  const sx = -dz;
  const sz = dx;
  const segs = 5;
  const ring: [number, number, number][][] = [];
  const tmp = new THREE.Color();
  for (let k = 0; k <= segs; k++) {
    const t = k / segs;
    const reach = length * (t - 0.12 * t * t);
    const yy = y + lift * Math.sin(t * Math.PI * 0.62) - 0.16 * length * t * t + 0.02;
    const w = width * (1 - t * 0.86) * (0.55 + 0.6 * Math.sin(Math.min(1, t * 1.2) * Math.PI * 0.85));
    const cx = x + dx * reach + sx * Math.sin(t * 4 + seed) * 0.06 * length;
    const cz = z + dz * reach + sz * Math.sin(t * 4 + seed) * 0.06 * length;
    ring.push([
      [cx - sx * w, yy, cz - sz * w],
      [cx + sx * w, yy, cz + sz * w],
    ]);
  }
  for (let k = 0; k < segs; k++) {
    const t0 = k / segs;
    const t1 = (k + 1) / segs;
    const c0 = tmp.copy(cBase).lerp(cMid, t0).clone();
    const c1 = tmp
      .copy(cBase)
      .lerp(cMid, t1)
      .lerp(cTip, t1 > 0.6 ? (t1 - 0.6) * 1.6 : 0)
      .clone();
    const g0 = 0.06 + 0.24 * t0;
    const g1 = 0.06 + 0.34 * t1;
    const a = ring[k]![0]!;
    const b = ring[k]![1]!;
    const c = ring[k + 1]![0]!;
    const d = ring[k + 1]![1]!;
    const push = (p: [number, number, number], col: THREE.Color, gl: number): void => {
      buf.pos.push(p[0], p[1], p[2]);
      buf.col.push(col.r, col.g, col.b);
      buf.glow.push(gl);
    };
    const baseIdx = buf.pos.length / 3;
    push(a, c0, g0);
    push(b, c0, g0);
    push(c, c1, g1);
    push(d, c1, g1);
    buf.idx.push(baseIdx, baseIdx + 1, baseIdx + 2, baseIdx + 1, baseIdx + 3, baseIdx + 2);
  }
}

function appendFrondCluster(buf: MeshBuf, x: number, y: number, z: number, scale: number, rnd: () => number): void {
  const fronds = 5 + Math.floor(rnd() * 3);
  const baseAng = rnd() * Math.PI * 2;
  for (let f = 0; f < fronds; f++) {
    const a = baseAng + (f / fronds) * Math.PI * 2 + (rnd() - 0.5) * 0.4;
    const len = scale * (0.42 + rnd() * 0.28);
    const lift = scale * (0.22 + rnd() * 0.16);
    appendFrond(
      buf,
      x + Math.cos(a) * 0.05,
      y,
      z + Math.sin(a) * 0.05,
      a,
      len,
      0.075 * scale * (0.8 + rnd() * 0.4),
      lift,
      rnd() * 6
    );
  }
}

function appendEchoWall(rock: MeshBuf, x: number, z: number, angle: number, groundY: number): void {
  const nx = Math.cos(angle);
  const nz = Math.sin(angle);
  const tx = -nz;
  const tz = nx;
  const halfW = 1.32;
  const halfT = 0.19;
  const h = 0.92;
  const base = new THREE.Color(0xc6c8f8);
  const top = new THREE.Color(0xe8e7ff);
  const short = new THREE.Color(0xa0a2e4);
  const pushBox = (
    w0: number,
    w1: number,
    hh: number,
    y0: number,
    tMul: number,
    cTop: THREE.Color,
    cSide: THREE.Color
  ): void => {
    const c = (lx: number, ly: number, lz: number): [number, number, number] => [
      x + tx * lx + nx * lz,
      groundY + ly,
      z + tz * lx + nz * lz,
    ];
    const p000 = c(w0, y0, -halfT * tMul);
    const p100 = c(w1, y0, -halfT * tMul);
    const p010 = c(w0, hh, -halfT * tMul * 0.9);
    const p110 = c(w1, hh, -halfT * tMul * 0.9);
    const p001 = c(w0, y0, halfT * tMul);
    const p101 = c(w1, y0, halfT * tMul);
    const p011 = c(w0, hh, halfT * tMul * 0.9);
    const p111 = c(w1, hh, halfT * tMul * 0.9);
    const tri = (
      a: [number, number, number],
      b: [number, number, number],
      cc: [number, number, number],
      col: THREE.Color,
      shade: number
    ): void => {
      const start = rock.pos.length / 3;
      rock.pos.push(a[0], a[1], a[2], b[0], b[1], b[2], cc[0], cc[1], cc[2]);
      for (let k = 0; k < 3; k++) rock.col.push(col.r * shade, col.g * shade, col.b * shade);
      rock.idx.push(start, start + 1, start + 2);
    };
    tri(p010, p011, p110, cTop, 1.06);
    tri(p110, p011, p111, cTop, 1.0);
    tri(p001, p101, p011, cSide, 0.92);
    tri(p101, p111, p011, cSide, 0.86);
    tri(p000, p010, p100, cSide, 0.78);
    tri(p100, p010, p110, cSide, 0.74);
    tri(p000, p001, p010, cSide, 0.68);
    tri(p100, p110, p101, cSide, 0.62);
  };
  pushBox(-halfW, halfW, h, 0.0, 1.0, top, base);
  pushBox(-halfW * 1.04, halfW * 1.04, 0.3, 0.0, 1.12, base, short);
  pushBox(-halfW * 0.94, -halfW * 0.35, h + 0.14, 0.02, 0.92, top, base);
  pushBox(-halfW * 0.28, halfW * 0.24, h + 0.24, 0.0, 0.96, top, base);
  pushBox(halfW * 0.38, halfW * 0.92, h - 0.06, 0.02, 0.92, top, base);
}

function makeEchoGlyphMesh(wallX: number, wallZ: number, angle: number, groundY: number): THREE.Mesh {
  const nx = Math.cos(angle);
  const nz = Math.sin(angle);
  const tx = -nz;
  const tz = nx;
  const halfW = 1.02;
  const halfH = 0.27;
  const cy = groundY + 0.52;
  const off = 0.205;
  const corners: [number, number, number][] = [
    [wallX - tx * halfW + nx * off, cy - halfH, wallZ - tz * halfW + nz * off],
    [wallX + tx * halfW + nx * off, cy - halfH, wallZ + tz * halfW + nz * off],
    [wallX - tx * halfW + nx * off, cy + halfH, wallZ - tz * halfW + nz * off],
    [wallX + tx * halfW + nx * off, cy + halfH, wallZ + tz * halfW + nz * off],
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
    uniforms: {
      uTime: CAVES_UNIFORMS.uTime,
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
      varying vec2 vUv;
      float h21(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }
      void main() {
        vec2 g = vec2(vUv.x * 11.0, vUv.y * 2.0);
        vec2 id = floor(g);
        vec2 f = fract(g) - 0.5;
        float seed = h21(id + 3.0);
        float kind = floor(h21(id + 9.0) * 4.0);
        float ang = (h21(id + 5.0) - 0.5) * 1.1;
        vec2 q = vec2(f.x * cos(ang) - f.y * sin(ang), f.x * sin(ang) + f.y * cos(ang));
        float d;
        if (kind < 1.0) d = abs(q.y) * 0.85;
        else if (kind < 2.0) d = abs(q.x) * 1.8;
        else if (kind < 3.0) d = length(f) * 1.05;
        else d = min(abs(q.x + 0.16), abs(q.y + 0.2));
        float mark = 1.0 - smoothstep(0.085, 0.15, d);
        mark *= step(0.15, seed) * smoothstep(0.13, 0.22, abs(f.x)) * smoothstep(0.12, 0.22, abs(f.y));
        float frame = 1.0 - smoothstep(0.045, 0.075, min(min(vUv.x, 1.0 - vUv.x) * 3.2, min(vUv.y, 1.0 - vUv.y)));
        float pulse = 0.78 + 0.22 * sin(uTime * 1.6 - vUv.x * 5.0);
        float a = clamp(max(mark * 1.0, frame * 0.7), 0.0, 1.0) * pulse;
        vec3 col = mix(vec3(0.6, 1.0, 0.9), vec3(1.0, 0.92, 0.7), 0.4 + 0.3 * sin(vUv.x * 9.0 + uTime * 0.4));
        if (a < 0.01) discard;
        gl_FragColor = vec4(col * (1.15 + 0.45 * a), a);
      }
    `,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = 4;
  mesh.name = 'cave_echo_glyphs';
  return mesh;
}

function buildStairGeometry(def: CaveIsletDef): {
  geo: THREE.BufferGeometry;
  baseX: number;
  baseZ: number;
  dirX: number;
  dirZ: number;
  baseY: number;
  topX: number;
  topY: number;
  topZ: number;
  halfW: number;
} {
  const angle = -2.32;
  const dirX = Math.cos(angle);
  const dirZ = Math.sin(angle);
  const tx = -dirZ;
  const tz = dirX;
  const R = boundaryRadius(def.index, angle);
  const startR = R * 0.64;
  const baseX = def.x + dirX * startR;
  const baseZ = def.z + dirZ * startR;
  const baseY = heightAtIslet(def.index, baseX, baseZ);
  const buf = newBuf();
  const steps = 11;
  const stepDepth = 1.04;
  const stepRise = 0.52;
  const halfW = 1.6;
  const stepH = 0.56;
  const cols = [0xdbe9ff, 0xc2d4ff, 0xf4e8ff, 0xb4c6ff, 0xfff0d2];
  const supportCol = new THREE.Color(0x7d91d8);
  const tri = (
    a: [number, number, number],
    b: [number, number, number],
    cc: [number, number, number],
    col3: THREE.Color,
    shade: number
  ): void => {
    const start = buf.pos.length / 3;
    buf.pos.push(a[0], a[1], a[2], b[0], b[1], b[2], cc[0], cc[1], cc[2]);
    for (let q = 0; q < 3; q++) buf.col.push(col3.r * shade, col3.g * shade, col3.b * shade);
    buf.idx.push(start, start + 1, start + 2);
  };
  const addBox = (
    cx: number,
    cy: number,
    cz: number,
    w: number,
    hd: number,
    h: number,
    colTop: THREE.Color,
    colSide: THREE.Color,
    colDark: THREE.Color
  ): void => {
    const c = (ls: number, ly: number, lt: number): [number, number, number] => [
      cx + tx * ls * w + dirX * lt * hd,
      cy + ly,
      cz + tz * ls * w + dirZ * lt * hd,
    ];
    const A = c(-1, 0, -1);
    const B = c(1, 0, -1);
    const C = c(-1, h, -1);
    const D = c(1, h, -1);
    const E = c(-1, 0, 1);
    const F = c(1, 0, 1);
    const G = c(-1, h, 1);
    const H = c(1, h, 1);
    tri(C, G, D, colTop, 1.06);
    tri(D, G, H, colTop, 1.0);
    tri(E, F, G, colSide, 1.0);
    tri(F, H, G, colSide, 0.92);
    tri(A, C, B, colDark, 0.78);
    tri(B, C, D, colDark, 0.72);
    tri(A, E, C, colDark, 0.92);
    tri(E, G, C, colDark, 0.86);
    tri(B, D, F, colDark, 0.96);
    tri(F, D, H, colDark, 0.9);
  };
  for (let k = 0; k < steps; k++) {
    const cx = baseX + dirX * (k * stepDepth);
    const cz = baseZ + dirZ * (k * stepDepth);
    const cy = baseY + 0.14 + k * stepRise;
    const col = new THREE.Color(cols[k % cols.length]!);
    const colSide = col.clone().multiplyScalar(0.88);
    const colTop = col.clone().lerp(new THREE.Color(0xfffaf0), 0.3);
    const colDark = col.clone().multiplyScalar(0.7);
    const w = halfW * (1 - k * 0.012);
    const hd = stepDepth * 0.54;
    addBox(cx, cy, cz, w, hd, stepH, colTop, colSide, colDark);
    // support block filling under the step so the flight reads as one solid crystal wedge
    const supTop = supportCol.clone().lerp(col, 0.5);
    const supSide = supTop.clone().multiplyScalar(0.88);
    const supDark = supportCol.clone().multiplyScalar(0.76);
    addBox(cx - dirX * 0.12, cy - 0.52, cz - dirZ * 0.12, w * 0.96, hd * 1.08, 0.68, supTop, supSide, supDark);
    if (k % 3 === 2) {
      for (const side of [-1, 1]) {
        const fx = cx + tx * side * (w + 0.12) - dirX * hd * 0.15;
        const fz = cz + tz * side * (w + 0.12) - dirZ * hd * 0.15;
        appendCrystalShard(
          buf,
          fx,
          cy + stepH * 0.35,
          fz,
          0.17,
          0.62 + (k % 4) * 0.16,
          dirZ * 0.18,
          -dirX * 0.22,
          k + side,
          0x9fe8ff,
          5,
          k * 3 + side + 31
        );
      }
    }
  }
  // gate crystals flanking the foot of the stair
  for (const side of [-1, 1]) {
    const gx = baseX + tx * side * 2.05 - dirX * 0.45;
    const gz = baseZ + tz * side * 2.05 - dirZ * 0.45;
    appendCrystalShard(
      buf,
      gx,
      baseY - 0.05,
      gz,
      0.32,
      1.55 + side * 0.18,
      dirZ * 0.18 * side,
      -dirX * 0.2 * side,
      side,
      0xa8ebff,
      6,
      300 + side
    );
  }
  const lastK = steps - 1;
  const topX = baseX + dirX * (lastK * stepDepth);
  const topZ = baseZ + dirZ * (lastK * stepDepth);
  const topY = baseY + 0.14 + lastK * stepRise + stepH;
  const archW = halfW * (1 - lastK * 0.012) + 0.16;
  // crystal arch framing the landing
  for (const side of [-1, 1]) {
    const ax = topX + tx * side * archW;
    const az = topZ + tz * side * archW;
    appendCrystalShard(
      buf,
      ax,
      topY - 0.25,
      az,
      0.3,
      3.0 + (side > 0 ? 0.25 : 0),
      dirZ * 0.09 * side,
      -dirX * 0.09 * side,
      side,
      0xcfeaff,
      6,
      410 + side
    );
    appendCrystalShard(
      buf,
      ax - tx * side * 0.28,
      topY - 0.2,
      az - tz * side * 0.28,
      0.2,
      2.0,
      dirZ * 0.16 * side,
      -dirX * 0.16 * side,
      side + 2,
      0x9fd8ff,
      5,
      430 + side
    );
  }
  const lanternY = topY + 2.42;
  addDiamond(buf, topX, lanternY, topZ, 0.38, new THREE.Color(0xfff4d2));
  addDiamond(buf, topX - tx * archW * 0.55, lanternY - 0.18, topZ - tz * archW * 0.55, 0.2, new THREE.Color(0x9fd8ff));
  addDiamond(buf, topX + tx * archW * 0.55, lanternY - 0.18, topZ + tz * archW * 0.55, 0.2, new THREE.Color(0xa8f0df));
  const geo = bufToGeometry(buf, false);
  return { geo, baseX, baseZ, dirX, dirZ, baseY, topX, topY, topZ, halfW };
}

function makeShaftMesh(centerX: number, centerZ: number, baseY: number): THREE.Mesh {
  const geo = new THREE.CylinderGeometry(8.2, 4.4, 38, 28, 12, true);
  geo.translate(centerX, baseY + 19.0, centerZ);
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: CAVES_UNIFORMS.uTime,
    },
    vertexShader: /* glsl */ `
      varying vec3 vWPos;
      varying vec3 vNormalW;
      varying vec2 vUv;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWPos = wp.xyz;
        vNormalW = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      varying vec3 vWPos;
      varying vec3 vNormalW;
      varying vec2 vUv;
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
        float y = clamp((vWPos.y - 0.2) / 36.0, 0.0, 1.0);
        vec3 N = normalize(vNormalW);
        vec3 V = normalize(cameraPosition - vWPos);
        float facing = abs(dot(N, V));
        float body = pow(facing, 1.35);
        float ang = atan(vWPos.z - ${centerZ.toFixed(2)}, vWPos.x - ${centerX.toFixed(2)});
        float rays = nz(vec2(ang * 4.0 + uTime * 0.05, 2.0)) * 0.6 + nz(vec2(ang * 9.0 - uTime * 0.08, y * 3.0)) * 0.4;
        float drift = nz(vec2(ang * 6.0, vWPos.y * 0.35 - uTime * 0.5));
        float beam = 0.55 + 0.45 * rays;
        float bottomFade = smoothstep(0.0, 0.05, y);
        float topFade = 1.0 - smoothstep(0.75, 1.0, y) * 0.55;
        float dust = smoothstep(0.72, 0.95, drift) * 0.5;
        vec3 col = mix(vec3(1.0, 0.93, 0.78), vec3(0.82, 0.9, 1.0), y * 0.5 + 0.2);
        col *= 0.9 + 0.35 * dust;
        float a = body * beam * (0.15 + 0.12 * dust + 0.06 * rays) * bottomFade * topFade;
        if (a < 0.004) discard;
        gl_FragColor = vec4(col * (0.85 + 0.5 * beam), a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = 5;
  mesh.name = 'cave_daylight_shaft';
  return mesh;
}

function makeStairPortal(
  halfW: number,
  topX: number,
  topY: number,
  topZ: number,
  dirX: number,
  dirZ: number
): THREE.Mesh {
  const tx = -dirZ;
  const tz = dirX;
  const hw = halfW - 0.12;
  const hh = 2.32;
  const off = 0.52;
  const cx = topX + dirX * off;
  const cz = topZ + dirZ * off;
  const y0 = topY + 0.02;
  const corners: [number, number, number][] = [
    [cx - tx * hw, y0, cz - tz * hw],
    [cx + tx * hw, y0, cz + tz * hw],
    [cx - tx * hw, y0 + hh, cz - tz * hw],
    [cx + tx * hw, y0 + hh, cz + tz * hw],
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
    uniforms: { uTime: CAVES_UNIFORMS.uTime },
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
      float ph(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }
      float pn(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(ph(i), ph(i + vec2(1.0, 0.0)), f.x), mix(ph(i + vec2(0.0, 1.0)), ph(i + vec2(1.0, 1.0)), f.x), f.y);
      }
      void main() {
        vec2 p = vUv * 2.0 - 1.0;
        float nx = abs(p.x);
        float border = (1.0 - smoothstep(0.72, 1.0, nx)) * smoothstep(-1.0, -0.82, p.y) * (1.0 - smoothstep(0.8, 1.0, p.y));
        float rays = pn(vec2(p.x * 3.5 + 2.0, p.y * 1.5 - uTime * 0.22));
        float rays2 = pn(vec2(p.x * 9.0 - 4.0, p.y * 3.0 - uTime * 0.35));
        float shafts = 0.55 + 0.45 * (rays * 0.65 + rays2 * 0.35);
        float core = (1.0 - smoothstep(0.05, 0.85, length(vec2(p.x * 0.85, p.y * 0.8))));
        vec3 cool = vec3(0.72, 0.85, 1.0);
        vec3 warm = vec3(1.0, 0.94, 0.78);
        vec3 col = mix(warm, cool, smoothstep(-0.2, 0.9, p.y) * 0.55 + 0.12 * sin(uTime * 0.7));
        col *= 0.75 + 0.55 * shafts + 0.5 * core;
        float a = border * (0.42 + 0.38 * shafts + 0.25 * core);
        if (a < 0.01) discard;
        gl_FragColor = vec4(col * (0.7 + 0.5 * core), a);
      }
    `,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = 5;
  mesh.name = 'cave_stair_portal';
  return mesh;
}

const CRYSTAL_WEIGHTS: readonly (readonly [number, number, number])[] = [
  [0.55, 0.3, 0.15],
  [0.45, 0.35, 0.2],
  [0.25, 0.45, 0.3],
  [0.3, 0.5, 0.2],
  [0.35, 0.3, 0.35],
];

const MUSH_COLORS = [0x3fe0c8, 0xff82c8, 0xa98cff, 0x62e8ff, 0xffe2a8];

interface Exclusion {
  x: number;
  z: number;
  r: number;
}

function tooCloseTo(x: number, z: number, r: number, list: readonly Exclusion[]): boolean {
  for (let i = 0; i < list.length; i++) {
    const e = list[i]!;
    const dx = x - e.x;
    const dz = z - e.z;
    const lim = e.r + r;
    if (dx * dx + dz * dz < lim * lim) return true;
  }
  return false;
}

export function createCaveProps(defs: readonly CaveIsletDef[], quality: 'high' | 'low'): CavePropsView {
  const root = new THREE.Group();
  root.name = 'cave_props';
  const colliders: PropCollider[] = [];
  const collidersByIslet: PropCollider[][] = [];

  // Pillar ring on the boss terrace is placed first so other props leave it space.
  const bossPillars: { x: number; z: number; y: number; h: number; hue: number }[] = [];
  const bossDef = defs[4]!;
  const bossIncoming = CAVES_BRIDGES[3]!;
  const bridgeAng = Math.atan2(bossIncoming.endZ - bossDef.z, bossIncoming.endX - bossDef.x);
  const pillarCount = quality === 'high' ? 12 : 9;
  const pillarRing = bossDef.clearRadius + 1.55;
  for (let k = 0; k < pillarCount; k++) {
    let a = (k / pillarCount) * Math.PI * 2 + 0.18;
    while (Math.abs(Math.atan2(Math.sin(a - bridgeAng), Math.cos(a - bridgeAng))) < 0.36) a += 0.11;
    const px = bossDef.x + Math.cos(a) * pillarRing;
    const pz = bossDef.z + Math.sin(a) * pillarRing;
    if (CAVES_CRYSTALS[4]!.some((c) => Math.hypot(c.x - px, c.z - pz) < 2.6)) continue;
    bossPillars.push({
      x: px,
      z: pz,
      y: heightAtIslet(bossDef.index, px, pz),
      h: k % 3 === 0 ? 2.85 + (k % 2) * 0.55 : 4.3 + ((k * 7) % 5) * 0.36,
      hue: CRYSTAL_HUES[k % 3]!,
    });
  }

  for (const def of defs) {
    const i = def.index;
    const rnd = mulberry32(4100 + i * 131);
    const islColliders: PropCollider[] = [];
    const excl: Exclusion[] = [];
    for (const c of CAVES_CRYSTALS[i]!) excl.push({ x: c.x, z: c.z, r: 1.5 });
    for (let b = 0; b < CAVES_BRIDGES.length; b++) {
      const br = CAVES_BRIDGES[b]!;
      if (br.from === i) excl.push({ x: br.startX, z: br.startZ, r: 2.9 });
      if (br.to === i) excl.push({ x: br.endX, z: br.endZ, r: 2.9 });
    }
    if (i === 0) {
      excl.push({ x: CAVES_ECHO.x, z: CAVES_ECHO.z, r: 2.1 });
      const sa = -2.32;
      const sr = boundaryRadius(0, sa) * 0.66;
      excl.push({ x: def.x + Math.cos(sa) * sr, z: def.z + Math.sin(sa) * sr, r: 3.3 });
      excl.push({ x: def.x + Math.cos(sa) * (sr + 1.5), z: def.z + Math.sin(sa) * (sr + 1.5), r: 2.8 });
    }
    if (i === 4) {
      for (const p of bossPillars) excl.push({ x: p.x, z: p.z, r: 2.1 });
    }

    const rockBuf = newBuf();
    const crystalBuf = newBuf();
    const mushBuf = newBuf();
    const fernBuf = newBuf();

    const weights = CRYSTAL_WEIGHTS[i]!;
    const minR = def.clearRadius;

    const sampleSpot = (
      radius: number,
      minClear: number,
      maxTry: number
    ): { x: number; z: number; y: number } | null => {
      for (let t = 0; t < maxTry; t++) {
        const a = rnd() * Math.PI * 2;
        const R = boundaryRadius(i, a) * 0.94;
        const lo = Math.max(minClear + radius, minR + 0.85 + radius);
        if (R <= lo + 0.2) continue;
        const rr = lo + (R - lo) * Math.pow(rnd(), 0.72);
        const x = def.x + Math.cos(a) * rr;
        const z = def.z + Math.sin(a) * rr;
        if (!insideCave(i, x, z, 0.34 + radius * 0.25)) continue;
        if (pathDistanceAt(i, x, z) < PATH_WIDTH * 0.5 + radius + 0.34) continue;
        if (tooCloseTo(x, z, radius, excl)) continue;
        return { x, z, y: heightAtIslet(i, x, z) };
      }
      return null;
    };

    // --- boss pillars ---
    if (i === 4) {
      for (let k = 0; k < bossPillars.length; k++) {
        const p = bossPillars[k]!;
        const tiltX = (hashf(k * 13, 3) - 0.5) * 0.16;
        const tiltZ = (hashf(k * 7, 11) - 0.5) * 0.16;
        const rot = hashf(k, 19) * Math.PI * 2;
        appendRock(
          rockBuf,
          p.x,
          p.y + 0.5,
          p.z,
          1.18,
          0.82,
          1.12,
          rot,
          tiltX * 0.4,
          tiltZ * 0.4,
          true,
          900 + k,
          ROCK_COLORS[k % ROCK_COLORS.length]!
        );
        appendBrokenPillar(
          crystalBuf,
          p.x,
          p.y + 0.78,
          p.z,
          0.7 + 0.14 * hashf(k, 29),
          p.h,
          tiltX,
          tiltZ,
          rot,
          p.hue,
          50 + k
        );
        for (let s = 0; s < 2; s++) {
          const sa = rot + s * 2.5 + k * 0.9;
          appendCrystalShard(
            crystalBuf,
            p.x + Math.cos(sa) * 0.78,
            p.y + 0.18,
            p.z + Math.sin(sa) * 0.78,
            0.28,
            p.h * (0.28 + 0.14 * s),
            Math.cos(sa) * 0.5,
            Math.sin(sa) * 0.5,
            sa,
            s === 0 ? p.hue : CRYSTAL_HUES[(k + 1) % 3]!,
            5,
            80 + k * 3 + s
          );
        }
        islColliders.push({ x: p.x, z: p.z, r: 1.1 });
        excl.push({ x: p.x, z: p.z, r: 2.0 });
      }
    }

    // --- rocks ---
    const rockCount = quality === 'high' ? 22 : 12;
    for (let n = 0; n < rockCount; n++) {
      const big = rnd() < 0.22;
      const radius = big ? 0.95 + rnd() * 0.6 : 0.34 + rnd() * 0.5;
      const spot = sampleSpot(radius * 0.8, 0, 16);
      if (!spot) continue;
      const sy = radius * (0.62 + rnd() * 0.35);
      const rx = radius * (0.9 + rnd() * 0.35);
      const rz = radius * (0.85 + rnd() * 0.35);
      const mossy = rnd() < 0.62;
      appendRock(
        rockBuf,
        spot.x,
        spot.y + sy * 0.42,
        spot.z,
        rx,
        sy,
        rz,
        rnd() * Math.PI * 2,
        (rnd() - 0.5) * 0.2,
        (rnd() - 0.5) * 0.2,
        mossy,
        n * 7 + i * 53,
        ROCK_COLORS[Math.floor(rnd() * ROCK_COLORS.length)]!
      );
      if (radius > 0.62) {
        const col = { x: spot.x, z: spot.z, r: radius * 0.72 };
        islColliders.push(col);
        excl.push({ x: spot.x, z: spot.z, r: radius * 0.95 });
      }
    }

    // --- crystal clusters ---
    const counts: readonly [number, number, number] = quality === 'high' ? [6, 10, 18] : [4, 6, 10];
    const sizes: readonly [number, number][] = [
      [0.48, 2.0],
      [0.31, 1.15],
      [0.18, 0.62],
    ];
    for (let tier = 0; tier < 3; tier++) {
      const [baseR, baseH] = sizes[tier]!;
      for (let n = 0; n < counts[tier]!; n++) {
        const radius = baseR * (0.85 + rnd() * 0.45);
        const height = baseH * (0.78 + rnd() * 0.45);
        const spot = sampleSpot(radius * 1.1, 0, 14);
        if (!spot) continue;
        const hue = pickHue(rnd, weights);
        appendCluster(crystalBuf, spot.x, spot.y - 0.04, spot.z, radius, height, hue, rnd);
        excl.push({ x: spot.x, z: spot.z, r: radius * 0.95 + 0.3 });
        if (tier === 0) islColliders.push({ x: spot.x, z: spot.z, r: radius * 0.82 });
      }
    }

    // --- mushrooms ---
    const mushClusters = quality === 'high' ? 16 : 9;
    for (let n = 0; n < mushClusters; n++) {
      const spot = sampleSpot(0.3, 0, 12);
      if (!spot) continue;
      const hue = MUSH_COLORS[Math.floor(rnd() * MUSH_COLORS.length)]!;
      const num = 2 + Math.floor(rnd() * 4);
      for (let m = 0; m < num; m++) {
        const a = rnd() * Math.PI * 2;
        const rr = m === 0 ? 0 : 0.16 + rnd() * 0.34;
        const mx = spot.x + Math.cos(a) * rr;
        const mz = spot.z + Math.sin(a) * rr;
        if (!insideCave(i, mx, mz, 0.25)) continue;
        if (pathDistanceAt(i, mx, mz) < PATH_WIDTH * 0.5 + 0.12) continue;
        const h = 0.26 + rnd() * 0.42;
        appendMushroom(
          mushBuf,
          mx,
          heightAtIslet(i, mx, mz) - 0.02,
          mz,
          h,
          h * (0.42 + rnd() * 0.2),
          rnd() < 0.75 ? hue : MUSH_COLORS[Math.floor(rnd() * MUSH_COLORS.length)]!,
          (rnd() - 0.5) * 0.3,
          (rnd() - 0.5) * 0.3,
          rnd() * 6.28,
          n * 17 + m * 5 + i * 101
        );
      }
      excl.push({ x: spot.x, z: spot.z, r: 0.55 });
    }

    // --- ferns ---
    const fernClusters = quality === 'high' ? 15 : 8;
    for (let n = 0; n < fernClusters; n++) {
      const spot = sampleSpot(0.32, 0, 12);
      if (!spot) continue;
      appendFrondCluster(fernBuf, spot.x, spot.y, spot.z, 0.85 + rnd() * 0.45, rnd);
      excl.push({ x: spot.x, z: spot.z, r: 0.5 });
    }

    // --- echo wall on the start terrace ---
    if (i === 0) {
      const echoY = heightAtIslet(0, CAVES_ECHO.x, CAVES_ECHO.z);
      appendEchoWall(rockBuf, CAVES_ECHO.x, CAVES_ECHO.z, CAVES_ECHO.angle, echoY);
      const nx = Math.cos(CAVES_ECHO.angle);
      const nz = Math.sin(CAVES_ECHO.angle);
      const tx = -nz;
      const tz = nx;
      for (let k = -1; k <= 1; k++) {
        islColliders.push({ x: CAVES_ECHO.x + tx * k * 0.72, z: CAVES_ECHO.z + tz * k * 0.72, r: 0.44 });
      }
      void nx;
      void nz;
    }

    // --- meshes ---
    if (rockBuf.pos.length > 0) {
      const mat = createCaveToonMaterial({ vertexColors: true, flatShading: true, islet: i, rim: 0.16 });
      const mesh = new THREE.Mesh(bufToGeometry(rockBuf, false), mat);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.name = `cave_rocks_${i}`;
      root.add(mesh);
    }
    if (crystalBuf.pos.length > 0) {
      const mat = createCaveToonMaterial({
        vertexColors: true,
        flatShading: true,
        islet: i,
        crystal: true,
        emissiveStrength: 0.95,
        rim: 0.22,
      });
      const mesh = new THREE.Mesh(bufToGeometry(crystalBuf, false), mat);
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      mesh.name = `cave_crystals_${i}`;
      root.add(mesh);
    }
    if (mushBuf.pos.length > 0) {
      const mat = createCaveToonMaterial({
        vertexColors: true,
        flatShading: true,
        islet: i,
        glowAttr: true,
        glowStrength: 1.15,
        rim: 0.16,
      });
      const mesh = new THREE.Mesh(bufToGeometry(mushBuf, true), mat);
      mesh.castShadow = false;
      mesh.receiveShadow = true;
      mesh.name = `cave_mushrooms_${i}`;
      root.add(mesh);
    }
    if (fernBuf.pos.length > 0) {
      const mat = createCaveToonMaterial({
        vertexColors: true,
        islet: i,
        glowAttr: true,
        glowStrength: 0.85,
        windAmp: 0.03,
        rim: 0.12,
        side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(bufToGeometry(fernBuf, true), mat);
      mesh.castShadow = false;
      mesh.receiveShadow = true;
      mesh.name = `cave_ferns_${i}`;
      root.add(mesh);
    }

    collidersByIslet.push(islColliders);
    for (const c of islColliders) colliders.push(c);
  }

  // --- start: crystal stair, daylight shaft, echo glyphs ---
  const stair = buildStairGeometry(defs[0]!);
  const stairMat = createCaveToonMaterial({
    vertexColors: true,
    flatShading: true,
    islet: -1,
    crystal: true,
    dimExempt: true,
    emissiveStrength: 0.52,
    rim: 0.22,
  });
  const stairMesh = new THREE.Mesh(stair.geo, stairMat);
  stairMesh.name = 'cave_crystal_stair';
  root.add(stairMesh);

  const portal = makeStairPortal(stair.halfW, stair.topX, stair.topY, stair.topZ, stair.dirX, stair.dirZ);
  root.add(portal);

  const shaftCenterX = stair.baseX + stair.dirX * 4.6;
  const shaftCenterZ = stair.baseZ + stair.dirZ * 4.6;
  const shaft = makeShaftMesh(shaftCenterX, shaftCenterZ, heightAtIslet(0, shaftCenterX, shaftCenterZ));
  root.add(shaft);

  const echoY = heightAtIslet(0, CAVES_ECHO.x, CAVES_ECHO.z);
  const glyphs = makeEchoGlyphMesh(CAVES_ECHO.x, CAVES_ECHO.z, CAVES_ECHO.angle, echoY);
  root.add(glyphs);

  colliders.push({ x: stair.baseX, z: stair.baseZ, r: 1.15 });
  collidersByIslet[0]!.push({ x: stair.baseX, z: stair.baseZ, r: 1.15 });

  return { root, colliders, collidersByIslet };
}

function insideCave(i: number, x: number, z: number, margin: number): boolean {
  const d = CAVE_ISLET_DEFS[i]!;
  const dx = x - d.x;
  const dz = z - d.z;
  const dist = Math.hypot(dx, dz);
  if (dist > d.radius * 1.25) return false;
  const r = boundaryRadius(i, Math.atan2(dz, dx));
  return dist <= r - margin;
}
