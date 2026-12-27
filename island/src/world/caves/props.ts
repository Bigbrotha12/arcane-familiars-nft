import * as THREE from 'three';
import { NOISE_TEXTURE_UNIFORM } from '../noiseTexture.ts';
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
import {
  CAVES_UNIFORMS,
  CAVE_ACCENTS,
  caveBloomUniformDecl,
  caveFunctions,
  caveLightUniformDecl,
  cavesNoiseGLSL,
} from './uniforms.ts';
import { mulberry32 } from '../noise.ts';
import {
  appendGemCluster,
  appendGemDiamond,
  appendGemPillar,
  appendGemShard,
  createGemMeshes,
  gemFacetShade,
  newGemBuf,
  pushGemEdgeQuad,
  pushGemTri,
} from './gems.ts';
import type { GemBuf } from './gems.ts';

export interface PropCollider {
  x: number;
  z: number;
  r: number;
}

export interface GroundGlowSpot {
  x: number;
  z: number;
  r: number;
  color: number;
}

export interface CavePropsView {
  root: THREE.Group;
  colliders: PropCollider[];
  collidersByIslet: PropCollider[][];
  glowSpotsByIslet: GroundGlowSpot[][];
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

function addDiamond(buf: MeshBuf, x: number, y: number, z: number, r: number, color: THREE.Color, glow = 1.5): void {
  const base = buf.pos.length / 3;
  const h = r * 1.35;
  buf.pos.push(x, y + h, z, x, y - h, z, x + r, y, z, x - r, y, z, x, y, z + r, x, y, z - r);
  for (let k = 0; k < 6; k++) {
    buf.col.push(color.r, color.g, color.b);
    buf.glow.push(glow);
  }
  const ring = [2, 4, 3, 5];
  for (let k = 0; k < 4; k++) {
    const a = base + ring[k]!;
    const b = base + ring[(k + 1) % 4]!;
    buf.idx.push(base, a, b, base + 1, b, a);
  }
}

function pushTriColor(
  buf: MeshBuf,
  a: [number, number, number],
  b: [number, number, number],
  c: [number, number, number],
  color: THREE.Color,
  glow: number
): void {
  const start = buf.pos.length / 3;
  buf.pos.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
  for (let k = 0; k < 3; k++) {
    buf.col.push(color.r, color.g, color.b);
    buf.glow.push(glow);
  }
  buf.idx.push(start, start + 1, start + 2);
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

function appendMushroom(
  buf: MeshBuf,
  x: number,
  y: number,
  z: number,
  height: number,
  capR: number,
  colorHex: number,
  accentHex: number,
  tiltX: number,
  tiltZ: number,
  rotY: number,
  seed: number
): void {
  const hue = new THREE.Color(colorHex);
  const accent = new THREE.Color(accentHex);
  const stemCol = new THREE.Color(0xe6def5);
  const stemDark = new THREE.Color(0xa89ed0);
  const cream = new THREE.Color(0xfff8ee);
  const rot = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(tiltX, rotY, tiltZ, 'YXZ'));
  const origin = new THREE.Vector3(x, y, z);
  const pt = (lx: number, ly: number, lz: number): THREE.Vector3 =>
    new THREE.Vector3(lx, ly, lz).applyMatrix4(rot).add(origin);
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
  const stemH = height * 0.64;
  const sides = 7;
  const sr0 = capR * 0.36;
  const sr1 = capR * 0.25;
  const sr2 = capR * 0.3;
  const bow = capR * 0.12 * (hashf(seed, 3) - 0.5);
  const stemRing0: THREE.Vector3[] = [];
  const stemRing1: THREE.Vector3[] = [];
  const stemRing2: THREE.Vector3[] = [];
  for (let s = 0; s < sides; s++) {
    const a = (s / sides) * Math.PI * 2;
    stemRing0.push(pt(Math.cos(a) * sr0, 0, Math.sin(a) * sr0));
    stemRing1.push(pt(Math.cos(a) * sr1 + bow, stemH * 0.55, Math.sin(a) * sr1));
    stemRing2.push(pt(Math.cos(a) * sr2, stemH + capR * 0.05, Math.sin(a) * sr2));
  }
  for (let s = 0; s < sides; s++) {
    const s1 = (s + 1) % sides;
    tmp.copy(stemDark).lerp(stemCol, 0.4 + 0.2 * hashf(seed, s));
    pushTri(stemRing0[s]!, stemRing1[s]!, stemRing0[s1]!, tmp, 0.1);
    pushTri(stemRing0[s1]!, stemRing1[s]!, stemRing1[s1]!, tmp, 0.1);
    tmp.copy(stemCol).lerp(cream, 0.18 + 0.14 * hashf(seed + 2, s));
    pushTri(stemRing1[s]!, stemRing2[s]!, stemRing1[s1]!, tmp, 0.16);
    pushTri(stemRing1[s1]!, stemRing2[s]!, stemRing2[s1]!, tmp, 0.16);
  }
  // cap dome
  const rings = 4;
  const lon = 10;
  const capH = height * 0.36;
  const rimR = capR;
  const ringPts: THREE.Vector3[][] = [];
  for (let r = 0; r < rings; r++) {
    const t = r / rings;
    const rr = rimR * Math.cos(t * Math.PI * 0.5) * (1 - 0.22 * t * t);
    const yy = stemH + Math.sin(t * Math.PI * 0.5) * capH;
    const row: THREE.Vector3[] = [];
    for (let l = 0; l < lon; l++) {
      const a = (l / lon) * Math.PI * 2 + r * 0.18;
      const wob = 1 + 0.08 * Math.sin(a * 3 + seed) + 0.03 * Math.sin(a * 5 - seed * 2);
      row.push(pt(Math.cos(a) * rr * wob, yy, Math.sin(a) * rr * wob));
    }
    ringPts.push(row);
  }
  const top = pt(0, stemH + capH * 1.02, 0);
  for (let r = 0; r < rings - 1; r++) {
    const row0 = ringPts[r]!;
    const row1 = ringPts[r + 1]!;
    for (let l = 0; l < lon; l++) {
      const l1 = (l + 1) % lon;
      tmp.copy(hue);
      const hSpot = hashf(seed + r * 7, l * 5);
      if (r === 0) tmp.lerp(accent, 0.12);
      tmp.multiplyScalar(0.86 + 0.24 * hashf(l, seed + r));
      const g = 0.86 + 0.16 * r;
      if (hSpot > 0.82) tmp.lerp(cream, 0.35);
      pushTri(row0[l]!, row1[l]!, row0[l1]!, tmp, g);
      pushTri(row0[l1]!, row1[l]!, row1[l1]!, tmp, g);
    }
  }
  const lastRow = ringPts[rings - 1]!;
  for (let l = 0; l < lon; l++) {
    const l1 = (l + 1) % lon;
    tmp.copy(hue).lerp(cream, 0.42).multiplyScalar(1.06);
    pushTri(lastRow[l]!, top, lastRow[l1]!, tmp, 1.08);
  }
  // underside gills: glowing striped fan from rim to collar
  const rim = ringPts[0]!;
  const collar: THREE.Vector3[] = [];
  for (let l = 0; l < lon; l++) {
    const a = (l / lon) * Math.PI * 2;
    collar.push(pt(Math.cos(a) * rimR * 0.26, stemH + capH * 0.16, Math.sin(a) * rimR * 0.26));
  }
  for (let l = 0; l < lon; l++) {
    const l1 = (l + 1) % lon;
    tmp.copy(hue).lerp(cream, 0.55);
    pushTri(rim[l1]!, collar[l1]!, rim[l]!, tmp, 1.05);
    tmp.copy(hue).lerp(cream, 0.78);
    pushTri(rim[l]!, collar[l1]!, collar[l]!, tmp, 1.35);
  }
  const under = pt(0, stemH + capH * 0.2, 0);
  for (let l = 0; l < lon; l++) {
    const l1 = (l + 1) % lon;
    tmp.copy(hue).lerp(cream, 0.68);
    pushTri(collar[l]!, under, collar[l1]!, tmp, 1.25);
  }
  // bright cap spots
  const spotCount = 4 + Math.floor(hashf(seed, 77) * 4);
  const u = new THREE.Vector3();
  const v = new THREE.Vector3();
  for (let k = 0; k < spotCount; k++) {
    const st = 0.22 + 0.6 * hashf(seed + k * 5, 11);
    const sa = hashf(seed + k * 7, 13) * Math.PI * 2;
    const rr = rimR * Math.cos(st * Math.PI * 0.5) * (1 - 0.22 * st * st);
    const yy = stemH + Math.sin(st * Math.PI * 0.5) * capH;
    const center = pt(Math.cos(sa) * rr, yy + 0.018, Math.sin(sa) * rr);
    const sr = capR * (0.075 + 0.075 * hashf(seed + k * 3, 17));
    const nx = Math.cos(sa) * Math.sin(st * Math.PI * 0.5);
    const ny = Math.cos(st * Math.PI * 0.5) + 0.25;
    const nz = Math.sin(sa) * Math.sin(st * Math.PI * 0.5);
    const nl = Math.hypot(nx, ny, nz) || 1;
    const normal = new THREE.Vector3(nx / nl, ny / nl, nz / nl).transformDirection(rot);
    u.set(-Math.sin(sa), 0, Math.cos(sa)).normalize().transformDirection(rot);
    v.crossVectors(normal, u).normalize();
    tmp.copy(cream).lerp(accent, 0.14);
    const p0 = center.clone().addScaledVector(u, sr);
    const p1 = center.clone().addScaledVector(v, sr);
    const p2 = center.clone().addScaledVector(u, -sr);
    const p3 = center.clone().addScaledVector(v, -sr);
    const capTop = center.clone().addScaledVector(normal, sr * 0.3);
    pushTri(p0, capTop, p1, tmp, 1.75);
    pushTri(p1, capTop, p2, tmp, 1.75);
    pushTri(p2, capTop, p3, tmp, 1.75);
    pushTri(p3, capTop, p0, tmp, 1.75);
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
  seed: number,
  tipHex: number
): void {
  const cBase = new THREE.Color(0x1b7772);
  const cMid = new THREE.Color(0x2fb79a);
  const cTip = new THREE.Color(tipHex);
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
      .lerp(cTip, t1 > 0.55 ? (t1 - 0.55) * 1.9 : 0)
      .clone();
    const g0 = 0.06 + 0.22 * t0;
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

function appendFrondCluster(
  buf: MeshBuf,
  x: number,
  y: number,
  z: number,
  scale: number,
  rnd: () => number,
  tipHex: number
): void {
  const fronds = 6 + Math.floor(rnd() * 3);
  const baseAng = rnd() * Math.PI * 2;
  for (let f = 0; f < fronds; f++) {
    const a = baseAng + (f / fronds) * Math.PI * 2 + (rnd() - 0.5) * 0.4;
    const len = scale * (0.44 + rnd() * 0.28);
    const lift = scale * (0.22 + rnd() * 0.18);
    appendFrond(
      buf,
      x + Math.cos(a) * 0.05,
      y,
      z + Math.sin(a) * 0.05,
      a,
      len,
      0.085 * scale * (0.8 + rnd() * 0.4),
      lift,
      rnd() * 6,
      tipHex
    );
  }
}

function appendStalagmite(
  buf: MeshBuf,
  x: number,
  y: number,
  z: number,
  radius: number,
  height: number,
  seed: number,
  accentHex: number
): void {
  const sides = 7;
  const levels = 4;
  const base = new THREE.Color(0x4d4c96);
  const top = new THREE.Color(0x8d88d2);
  const accent = new THREE.Color(accentHex);
  const leanX = (hashf(seed, 1) - 0.5) * radius * 0.7;
  const leanZ = (hashf(seed, 2) - 0.5) * radius * 0.7;
  const rings: [number, number, number][][] = [];
  const cols: THREE.Color[][] = [];
  for (let l = 0; l <= levels; l++) {
    const t = l / levels;
    const rr = l === levels ? radius * 0.08 : radius * Math.pow(1 - t, 0.72) * (0.88 + 0.22 * hashf(seed + l, 4));
    const cx = x + leanX * t * t;
    const cz = z + leanZ * t * t;
    const cy = y - 0.05 + height * t;
    const ring: [number, number, number][] = [];
    const rc: THREE.Color[] = [];
    for (let s = 0; s < sides; s++) {
      const a = (s / sides) * Math.PI * 2 + l * 0.16 + hashf(seed, s) * 0.3;
      const rj = 0.86 + 0.26 * hashf(seed + l, s + 9);
      ring.push([cx + Math.cos(a) * rr * rj, cy, cz + Math.sin(a) * rr * rj]);
      const c = base.clone().lerp(top, Math.min(1, t * 0.85));
      if (t > 0.72) c.lerp(accent, (t - 0.72) * 1.2);
      c.multiplyScalar(0.82 + 0.28 * Math.sin(a * 3 + l + seed));
      rc.push(c);
    }
    rings.push(ring);
    cols.push(rc);
  }
  const quad = (
    p0: [number, number, number],
    p1: [number, number, number],
    p2: [number, number, number],
    p3: [number, number, number],
    c0: THREE.Color,
    c1: THREE.Color,
    c2: THREE.Color,
    c3: THREE.Color
  ): void => {
    const start = buf.pos.length / 3;
    buf.pos.push(...p0, ...p1, ...p2, ...p1, ...p3, ...p2);
    for (const c of [c0, c1, c2, c1, c3, c2]) buf.col.push(c.r, c.g, c.b);
    buf.idx.push(start, start + 1, start + 2, start + 3, start + 4, start + 5);
  };
  for (let l = 0; l < levels; l++) {
    for (let s = 0; s < sides; s++) {
      const s1 = (s + 1) % sides;
      quad(
        rings[l]![s]!,
        rings[l]![s1]!,
        rings[l + 1]![s]!,
        rings[l + 1]![s1]!,
        cols[l]![s]!,
        cols[l]![s1]!,
        cols[l + 1]![s]!,
        cols[l + 1]![s1]!
      );
    }
  }
  const tipRing = rings[levels]!;
  const tipCol = cols[levels]![0]!;
  const tipP: [number, number, number] = [x + leanX, y - 0.05 + height * 1.02, z + leanZ];
  for (let s = 0; s < sides; s++) {
    const s1 = (s + 1) % sides;
    pushTriColor(buf, tipRing[s]!, tipRing[s1]!, tipP, tipCol, 0);
  }
}

function appendFallenColumn(
  buf: MeshBuf,
  cx: number,
  groundY: number,
  cz: number,
  angle: number,
  length: number,
  radius: number,
  seed: number,
  accentHex: number
): void {
  const dirX = Math.cos(angle);
  const dirZ = Math.sin(angle);
  const sx = -dirZ;
  const sz = dirX;
  const sides = 10;
  const stations = 5;
  const base = new THREE.Color(0x55559c);
  const light = new THREE.Color(0x8f8bd6);
  const moss = new THREE.Color(0x2fae9a);
  const mossL = new THREE.Color(0x7ae8c4);
  const accent = new THREE.Color(accentHex);
  const cy = groundY + radius * 0.58;
  const rings: THREE.Vector3[][] = [];
  const cols: THREE.Color[][] = [];
  for (let k = 0; k < stations; k++) {
    const t = k / (stations - 1);
    const alongBase = (t - 0.5) * length;
    const ring: THREE.Vector3[] = [];
    const rc: THREE.Color[] = [];
    for (let s = 0; s < sides; s++) {
      const a = (s / sides) * Math.PI * 2 + seed * 0.2;
      const topness = Math.cos(a);
      const fluting = 0.92 + 0.1 * Math.cos(a * 5 + seed);
      const jag = k === 0 || k === stations - 1 ? (hashf(seed + k, s) - 0.5) * radius * 0.35 : 0;
      const along = alongBase + jag;
      const py = cy + topness * radius * 0.86 * fluting;
      const lat = Math.sin(a) * radius * fluting;
      ring.push(new THREE.Vector3(cx + dirX * along + sx * lat, py, cz + dirZ * along + sz * lat));
      const c = base.clone().lerp(light, 0.32 + 0.38 * Math.max(0, topness));
      if (topness > 0.4) c.lerp(moss, 0.3 + 0.22 * hashf(seed + s, k));
      if (topness > 0.78) c.lerp(mossL, 0.22);
      if (topness < -0.25) c.multiplyScalar(0.74);
      if (k === 0 || k === stations - 1) c.lerp(accent, 0.08);
      rc.push(c);
    }
    rings.push(ring);
    cols.push(rc);
  }
  for (let k = 0; k < stations - 1; k++) {
    for (let s = 0; s < sides; s++) {
      const s1 = (s + 1) % sides;
      const start = buf.pos.length / 3;
      const p0 = rings[k]![s]!;
      const p1 = rings[k]![s1]!;
      const p2 = rings[k + 1]![s]!;
      const p3 = rings[k + 1]![s1]!;
      buf.pos.push(p0.x, p0.y, p0.z, p1.x, p1.y, p1.z, p2.x, p2.y, p2.z);
      buf.pos.push(p1.x, p1.y, p1.z, p3.x, p3.y, p3.z, p2.x, p2.y, p2.z);
      for (const c of [
        cols[k]![s]!,
        cols[k]![s1]!,
        cols[k + 1]![s]!,
        cols[k]![s1]!,
        cols[k + 1]![s1]!,
        cols[k + 1]![s]!,
      ]) {
        buf.col.push(c.r, c.g, c.b);
      }
      buf.idx.push(start, start + 1, start + 2, start + 3, start + 4, start + 5);
    }
  }
  for (const endIdx of [0, stations - 1]) {
    const ring = rings[endIdx]!;
    const center = new THREE.Vector3();
    for (const p of ring) center.add(p);
    center.multiplyScalar(1 / sides);
    center.x += dirX * (endIdx === 0 ? -1 : 1) * radius * 0.08;
    center.z += dirZ * (endIdx === 0 ? -1 : 1) * radius * 0.08;
    const cc = base.clone().lerp(light, 0.5);
    for (let s = 0; s < sides; s++) {
      const s1 = (s + 1) % sides;
      const p0 = ring[s]!;
      const p1 = ring[s1]!;
      const start = buf.pos.length / 3;
      if (endIdx === 0) buf.pos.push(center.x, center.y, center.z, p1.x, p1.y, p1.z, p0.x, p0.y, p0.z);
      else buf.pos.push(center.x, center.y, center.z, p0.x, p0.y, p0.z, p1.x, p1.y, p1.z);
      for (let q = 0; q < 3; q++) buf.col.push(cc.r, cc.g, cc.b);
      buf.idx.push(start, start + 1, start + 2);
    }
  }
}

function appendSoundShell(
  buf: MeshBuf,
  cx: number,
  yTop: number,
  cz: number,
  size: number,
  facingAngle: number,
  seed: number
): void {
  const cordCol = new THREE.Color(0x484c92);
  const cHinge = new THREE.Color(0x2b6fd4);
  const cMid = new THREE.Color(0x5fb6ff);
  const cEdge = new THREE.Color(0xc8f2ff);
  const cRib = new THREE.Color(0xe8fbff);
  const cordLen = 4.4 + hashf(seed, 3) * 2.8;
  const shellY = yTop - cordLen;
  const rx = Math.cos(facingAngle);
  const rz = Math.sin(facingAngle);
  const nx = Math.sin(facingAngle);
  const nz = -Math.cos(facingAngle);
  // two crossed thin ribbons for the hanging cord
  for (const twist of [0, Math.PI * 0.5]) {
    const sx = Math.cos(twist);
    const sz = Math.sin(twist);
    const dirX = rx * sx + nx * sz;
    const dirZ = rz * sx + nz * sz;
    const w = 0.018;
    const top = [cx + dirX * w, yTop, cz + dirZ * w];
    const top2 = [cx - dirX * w, yTop, cz - dirZ * w];
    const bot = [cx + dirX * w, shellY + 0.02, cz + dirZ * w];
    const bot2 = [cx - dirX * w, shellY + 0.02, cz - dirZ * w];
    const base = buf.pos.length / 3;
    buf.pos.push(...top, ...top2, ...bot, ...top2, ...bot2, ...bot);
    for (let q = 0; q < 6; q++) buf.col.push(cordCol.r, cordCol.g, cordCol.b);
    for (let q = 0; q < 6; q++) buf.glow.push(0.02);
    buf.idx.push(base, base + 1, base + 2, base + 3, base + 4, base + 5);
  }
  const ribs = 7;
  const rays = ribs + 1;
  const hinge: [number, number, number] = [cx, shellY, cz];
  const arcs: [number, number, number][][] = [];
  for (let ring = 0; ring < 2; ring++) {
    const rho = ring === 0 ? 0.4 : 1.0;
    const row: [number, number, number][] = [];
    for (let r = 0; r < rays; r++) {
      const t = r / ribs;
      const phi = (t - 0.5) * 2.05;
      const scallop = ring === 1 ? 1 + 0.06 * Math.cos(t * Math.PI * ribs) : 1;
      const rad = size * rho * scallop;
      const dx = rx * Math.sin(phi) * rad;
      const dz = rz * Math.sin(phi) * rad;
      const dy = -Math.cos(phi) * rad;
      const bulge = Math.sin(rho * Math.PI * 0.85) * size * (0.16 + 0.05 * Math.cos(phi * 2));
      row.push([cx + dx + nx * bulge, shellY + dy, cz + dz + nz * bulge]);
    }
    arcs.push(row);
  }
  const pushTriCol = (
    p0: [number, number, number],
    p1: [number, number, number],
    p2: [number, number, number],
    c0: THREE.Color,
    c1: THREE.Color,
    c2: THREE.Color,
    g0: number,
    g1: number,
    g2: number
  ): void => {
    const base = buf.pos.length / 3;
    buf.pos.push(...p0, ...p1, ...p2);
    for (const c of [c0, c1, c2]) buf.col.push(c.r, c.g, c.b);
    buf.glow.push(g0, g1, g2);
    buf.idx.push(base, base + 1, base + 2);
  };
  for (let r = 0; r < ribs; r++) {
    const inner0 = arcs[0]![r]!;
    const inner1 = arcs[0]![r + 1]!;
    const outer0 = arcs[1]![r]!;
    const outer1 = arcs[1]![r + 1]!;
    pushTriCol(hinge, inner0, inner1, cHinge, cMid, cRib, 0.55, 0.85, 1.0);
    pushTriCol(inner0, outer0, outer1, cMid, cEdge, cRib, 0.85, 1.15, 1.35);
    pushTriCol(inner0, outer1, inner1, cMid, cRib, cRib, 0.85, 1.35, 1.0);
  }
  // little glowing clapper bead below the fan
  const beadY = shellY - size * 0.74;
  addDiamond(buf, cx, beadY, cz, size * 0.16, cEdge, 1.7);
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
  mat.customProgramCacheKey = () => 'caves_echo_glyphs';
  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = 4;
  mesh.name = 'cave_echo_glyphs';
  return mesh;
}

interface StairBuild {
  body: GemBuf;
  baseX: number;
  baseZ: number;
  dirX: number;
  dirZ: number;
  baseY: number;
  topX: number;
  topY: number;
  topZ: number;
  halfW: number;
}

function addStairEdge(
  buf: GemBuf,
  p0: THREE.Vector3,
  p1: THREE.Vector3,
  outward: THREE.Vector3,
  hue: THREE.Color,
  h0: number,
  h1: number,
  width: number
): void {
  const edge = new THREE.Vector3().subVectors(p1, p0);
  const side = new THREE.Vector3().crossVectors(edge, outward).normalize();
  const o0 = p0.clone().addScaledVector(outward, 0.015);
  const o1 = p1.clone().addScaledVector(outward, 0.015);
  pushGemEdgeQuad(buf, o0, o1, side, width, hue, h0, h1);
}

function buildStairGeometry(def: CaveIsletDef): StairBuild {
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
  const buf = newGemBuf();
  const steps = 11;
  const stepDepth = 1.04;
  const stepRise = 0.52;
  const halfW = 1.6;
  const stepH = 0.56;
  const warmA = new THREE.Color(0xffe3a0);
  const warmB = new THREE.Color(0xffc966);
  const coolA = new THREE.Color(0xa8dcff);
  const coolB = new THREE.Color(0x6cc2ff);
  const hueAt = (t: number): THREE.Color => {
    const c = new THREE.Color().copy(warmB).lerp(warmA, 0.35);
    c.lerp(new THREE.Color().copy(coolB).lerp(coolA, 0.5), Math.pow(t, 0.72));
    return c;
  };
  const pushFacet = (
    p0: THREE.Vector3,
    p1: THREE.Vector3,
    p2: THREE.Vector3,
    center: THREE.Vector3,
    hue: THREE.Color,
    h0: number,
    h1: number,
    h2: number,
    seed: number
  ): void => {
    const ab = new THREE.Vector3().subVectors(p1, p0);
    const ac = new THREE.Vector3().subVectors(p2, p0);
    const n = new THREE.Vector3().crossVectors(ab, ac).normalize();
    const mid = new THREE.Vector3()
      .addVectors(p0, p1)
      .add(p2)
      .multiplyScalar(1 / 3)
      .sub(center);
    if (n.dot(mid) < 0) {
      n.negate();
      const tp = p1.clone();
      p1 = p2;
      p2 = tp;
      const th = h1;
      h1 = h2;
      h2 = th;
    }
    const facet = gemFacetShade(n.x, n.y, n.z, seed) * (0.78 + 0.46 * hashf(seed * 0.73, 3));
    pushGemTri(buf, p0, p1, p2, hue, h0, h1, h2, facet);
  };
  const topYStart = baseY + 0.26;
  for (let k = 0; k < steps; k++) {
    const t = k / (steps - 1);
    const hue = hueAt(t);
    const cx = baseX + dirX * (k * stepDepth);
    const cz = baseZ + dirZ * (k * stepDepth);
    const cyTop = topYStart + k * stepRise;
    const w = halfW * (1 - k * 0.012) - 0.07;
    const hd = stepDepth * 0.45;
    const ch = 0.13;
    const oct: [number, number][] = [
      [w, -hd + ch],
      [w, hd - ch],
      [w - ch, hd],
      [-w + ch, hd],
      [-w, hd - ch],
      [-w, -hd + ch],
      [-w + ch, -hd],
      [w - ch, -hd],
    ];
    const makePt = (ls: number, ly: number, ld: number): THREE.Vector3 =>
      new THREE.Vector3(cx + tx * ls + dirX * ld, cyTop + ly, cz + tz * ls + dirZ * ld);
    const topPts = oct.map(([ls, ld]) => makePt(ls, 0, ld));
    const midPts = oct.map(([ls, ld]) => makePt(ls * 1.0, -0.1, ld * 1.0));
    const botPts = oct.map(([ls, ld]) => makePt(ls * 0.66, -0.34, ld * 0.66));
    const center = makePt(0, -0.15, 0);
    const seed = 500 + k * 17;
    const topCenter = makePt(0, 0.012, 0);
    for (let s = 0; s < 8; s++) {
      const s1 = (s + 1) % 8;
      // faceted top fan
      pushFacet(topCenter, topPts[s]!, topPts[s1]!, center, hue, 0.62, 0.58, 0.58, seed + s * 1.7);
      // bevel side
      pushFacet(topPts[s]!, topPts[s1]!, midPts[s1]!, center, hue, 0.58, 0.58, 0.42, seed + s * 2.3);
      pushFacet(topPts[s]!, midPts[s1]!, midPts[s]!, center, hue, 0.58, 0.42, 0.42, seed + s * 2.3);
      // under bevel
      pushFacet(midPts[s]!, midPts[s1]!, botPts[s1]!, center, hue, 0.4, 0.4, 0.2, seed + s * 3.1);
      pushFacet(midPts[s]!, botPts[s1]!, botPts[s]!, center, hue, 0.4, 0.2, 0.2, seed + s * 3.1);
      // bottom
      pushFacet(botPts[s]!, botPts[s1]!, makePt(0, -0.36, 0), center, hue, 0.12, 0.12, 0.08, seed + s * 4.3);
      // glowing edges along top perimeter and side corners
      const outTop = new THREE.Vector3().copy(topPts[s]!).add(topPts[s1]!).multiplyScalar(0.5).sub(center);
      outTop.y = Math.max(outTop.y, 0.4);
      outTop.normalize();
      addStairEdge(buf, topPts[s]!, topPts[s1]!, outTop, hue, 0.62, 0.62, 0.026);
      const outSide = new THREE.Vector3().copy(topPts[s]!).sub(center);
      outSide.y = 0;
      outSide.normalize();
      addStairEdge(buf, topPts[s]!, midPts[s]!, outSide, hue, 0.58, 0.42, 0.022);
      addStairEdge(buf, midPts[s]!, botPts[s]!, outSide, hue, 0.4, 0.2, 0.018);
    }
    // a couple of tiny floating shards beside each third step
    if (k % 3 === 2) {
      for (const side of [-1, 1]) {
        const fx = cx + tx * side * (w + 0.16) - dirX * hd * 0.1;
        const fz = cz + tz * side * (w + 0.16) - dirZ * hd * 0.1;
        appendGemShard(
          buf,
          fx,
          cyTop - 0.32,
          fz,
          0.12,
          0.52 + (k % 4) * 0.12,
          side > 0 ? tx : -tx,
          side > 0 ? tz : -tz,
          0.35,
          k + side,
          0xfff0c8,
          seed + side * 13 + 31
        );
      }
    }
  }
  // gate crystal clusters at the foot of the stair
  for (const side of [-1, 1]) {
    const gx = baseX + tx * side * 2.1 - dirX * 0.5;
    const gz = baseZ + tz * side * 2.1 - dirZ * 0.5;
    const gy = heightAtIslet(def.index, gx, gz);
    appendGemCluster(
      buf,
      gx,
      gy - 0.05,
      gz,
      0.3,
      1.65 + (side > 0 ? 0.25 : 0),
      mulberry32(700 + side * 31),
      [0xfff0c0, 0x9fe8ff, 0xffd166, 0x7ff5e6],
      { minShards: 5, maxShards: 7, seed: 380 + side, groundY: (x, z) => heightAtIslet(def.index, x, z) }
    );
  }
  const lastK = steps - 1;
  const topX = baseX + dirX * (lastK * stepDepth);
  const topZ = baseZ + dirZ * (lastK * stepDepth);
  const topY = baseY + 0.14 + lastK * stepRise + stepH;
  const archW = halfW * (1 - lastK * 0.012) + 0.18;
  for (const side of [-1, 1]) {
    const ax = topX + tx * side * archW;
    const az = topZ + tz * side * archW;
    appendGemCluster(
      buf,
      ax,
      topY - 0.35,
      az,
      0.3,
      2.7 + (side > 0 ? 0.25 : 0),
      mulberry32(810 + side * 17),
      [0xd6f0ff, 0xffedc4, 0x9fd8ff, 0xffd166],
      { minShards: 5, maxShards: 7, seed: 420 + side }
    );
  }
  const lanternY = topY + 2.42;
  appendGemDiamond(buf, topX, lanternY, topZ, 0.38, 0xfff4d2);
  appendGemDiamond(buf, topX - tx * archW * 0.55, lanternY - 0.18, topZ - tz * archW * 0.55, 0.2, 0x9fd8ff);
  appendGemDiamond(buf, topX + tx * archW * 0.55, lanternY - 0.18, topZ + tz * archW * 0.55, 0.2, 0xa8f0df);
  return { body: buf, baseX, baseZ, dirX, dirZ, baseY, topX, topY, topZ, halfW };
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
        vec3 col = mix(vec3(1.0, 0.9, 0.68), vec3(0.82, 0.92, 1.0), y * 0.45 + 0.15);
        col *= 0.95 + 0.35 * dust;
        float a = body * beam * (0.24 + 0.14 * dust + 0.07 * rays) * bottomFade * topFade;
        if (a < 0.004) discard;
        gl_FragColor = vec4(col * (0.95 + 0.55 * beam), a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  mat.customProgramCacheKey = () => 'caves_daylight_shaft';
  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = 5;
  mesh.name = 'cave_daylight_shaft';
  return mesh;
}

function makeStairBeam(
  baseX: number,
  baseY: number,
  baseZ: number,
  topX: number,
  topY: number,
  topZ: number
): THREE.Mesh {
  const dx = topX - baseX;
  const dy = topY - baseY;
  const dz = topZ - baseZ;
  const len = Math.hypot(dx, dy, dz) + 0.8;
  const geo = new THREE.CylinderGeometry(1.55, 2.05, len, 20, 8, true);
  geo.translate(0, len * 0.5, 0);
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: CAVES_UNIFORMS.uTime,
      uColor: { value: new THREE.Color(0xffe2a8) },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vWPos;
      varying vec3 vNormalW;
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
      uniform vec3 uColor;
      varying vec2 vUv;
      varying vec3 vWPos;
      varying vec3 vNormalW;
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
        float y = vUv.y;
        float rays = nz(vec2(vUv.x * 9.0 + 2.0, y * 3.0 - uTime * 0.3)) * 0.6
          + nz(vec2(vUv.x * 21.0 - 3.0, y * 5.0 - uTime * 0.45)) * 0.4;
        vec3 N = normalize(vNormalW);
        vec3 V = normalize(cameraPosition - vWPos);
        float facing = pow(abs(dot(N, V)), 1.4);
        float fadeY = smoothstep(0.0, 0.12, y) * (1.0 - smoothstep(0.82, 1.0, y));
        float a = facing * fadeY * (0.4 + 0.6 * rays) * 0.15 * (0.75 + 0.25 * sin(y * 14.0 - uTime * 0.9));
        if (a < 0.003) discard;
        gl_FragColor = vec4(uColor * (0.8 + 0.45 * rays), a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  mat.customProgramCacheKey = () => 'caves_stair_beam';
  const mesh = new THREE.Mesh(geo, mat);
  const dir = new THREE.Vector3(dx, dy, dz).normalize();
  mesh.position.set(baseX, baseY - 0.2, baseZ);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
  mesh.renderOrder = 4;
  mesh.name = 'cave_stair_beam';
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
        vec3 warm = vec3(1.0, 0.92, 0.72);
        vec3 col = mix(warm, cool, smoothstep(-0.2, 0.9, p.y) * 0.5 + 0.12 * sin(uTime * 0.7));
        col *= 0.8 + 0.55 * shafts + 0.5 * core;
        float a = border * (0.5 + 0.38 * shafts + 0.25 * core);
        if (a < 0.01) discard;
        gl_FragColor = vec4(col * (0.78 + 0.55 * core), a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  mat.customProgramCacheKey = () => 'caves_stair_portal';
  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = 5;
  mesh.name = 'cave_stair_portal';
  return mesh;
}

const MUSH_COLORS_FALLBACK = [0x3fe0c8, 0xff82c8, 0xa98cff, 0x62e8ff, 0xffe2a8];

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

interface PoolDef {
  x: number;
  z: number;
  rx: number;
  rz: number;
}

function createPoolsMesh(
  pools: readonly PoolDef[],
  def: CaveIsletDef,
  colA: THREE.Color,
  colB: THREE.Color
): THREE.Mesh | null {
  if (pools.length === 0) return null;
  const segs = 18;
  const pos: number[] = [];
  const uvs: number[] = [];
  const idx: number[] = [];
  for (const pool of pools) {
    const base = pos.length / 3;
    const cy = heightAtIslet(def.index, pool.x, pool.z) + 0.045;
    pos.push(pool.x, cy, pool.z);
    uvs.push(0, 0);
    for (let s = 0; s < segs; s++) {
      const a = (s / segs) * Math.PI * 2;
      const px = pool.x + Math.cos(a) * pool.rx;
      const pz = pool.z + Math.sin(a) * pool.rz;
      pos.push(px, heightAtIslet(def.index, px, pz) + 0.045, pz);
      uvs.push(Math.cos(a), Math.sin(a));
    }
    for (let s = 0; s < segs; s++) {
      const a = base + 1 + s;
      const b = base + 1 + ((s + 1) % segs);
      idx.push(base, b, a);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(idx);
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    fog: true,
    uniforms: {
      uNoiseTex: NOISE_TEXTURE_UNIFORM,
      ...THREE.UniformsLib.fog,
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
      uColA: { value: colA },
      uColB: { value: colB },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vWPos;
      varying float vFogDepth;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWPos = wp.xyz;
        vec4 mv = viewMatrix * wp;
        vFogDepth = -mv.z;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      ${caveBloomUniformDecl}
      ${caveLightUniformDecl}
      uniform int uIsletIndex;
      uniform vec3 uColA;
      uniform vec3 uColB;
      uniform vec3 fogColor;
      uniform float fogNear;
      uniform float fogFar;
      varying vec2 vUv;
      varying vec3 vWPos;
      varying float vFogDepth;
      ${caveFunctions}
      ${cavesNoiseGLSL}
      void main() {
        float r = length(vUv);
        float edge = 1.0 - smoothstep(0.76, 1.0, r);
        float lb = caveLocalBloom(vWPos.xz, uIsletIndex);
        float dim = caveDimAt(vWPos.xz, uIsletIndex, lb);
        float n = caveNoise(vWPos.xz * 1.7 + vec2(uTime * 0.12, -uTime * 0.08));
        float ripple = 0.5 + 0.5 * sin(r * 12.0 - uTime * 1.5 + n * 5.0);
        float caustic = pow(max(0.0, 1.0 - abs(sin(n * 3.2 + uTime * 0.45))), 4.0);
        vec3 live = mix(uColA * 0.34, uColB, 0.32 + 0.4 * n);
        live += vec3(1.0, 0.98, 0.96) * ripple * edge * 0.26;
        live += uColB * caustic * 0.24;
        live += uColB * edge * 0.5;
        vec3 dead = mix(vec3(0.09, 0.11, 0.2), vec3(0.24, 0.29, 0.44), n);
        vec3 col = mix(dead * dim, live * caveGlowAt(vWPos.xz), lb);
        float fogF = smoothstep(fogNear, fogFar, vFogDepth);
        float a = edge * 0.9 * (1.0 - fogF * 0.7);
        if (a < 0.01) discard;
        gl_FragColor = vec4(col, a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, fogF * 0.7);
      }
    `,
  });
  mat.customProgramCacheKey = () => `caves_pool_${def.index}`;
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = `cave_pools_${def.index}`;
  mesh.renderOrder = 2;
  return mesh;
}

export function createCaveProps(defs: readonly CaveIsletDef[], quality: 'high' | 'low'): CavePropsView {
  const root = new THREE.Group();
  root.name = 'cave_props';
  const colliders: PropCollider[] = [];
  const collidersByIslet: PropCollider[][] = [];
  const glowSpotsByIslet: GroundGlowSpot[][] = [];

  // Pillar ring on the boss terrace is placed first so other props leave it space.
  const bossPillars: { x: number; z: number; y: number; h: number; hue: number }[] = [];
  const bossDef = defs[4]!;
  const bossIncoming = CAVES_BRIDGES[3]!;
  const bridgeAng = Math.atan2(bossIncoming.endZ - bossDef.z, bossIncoming.endX - bossDef.x);
  const pillarCount = quality === 'high' ? 12 : 9;
  const pillarRing = bossDef.clearRadius + 1.55;
  const bossAccent = CAVE_ACCENTS[4]!;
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
      hue: bossAccent.crystalHues[k % bossAccent.crystalHues.length]!,
    });
  }

  for (const def of defs) {
    const i = def.index;
    const accent = CAVE_ACCENTS[i]!;
    const hues = accent.crystalHues;
    const weights = accent.crystalWeights;
    const mushColors = accent.mushColors.length > 0 ? accent.mushColors : MUSH_COLORS_FALLBACK;
    const rnd = mulberry32(4100 + i * 131);
    const islColliders: PropCollider[] = [];
    const glowSpots: GroundGlowSpot[] = [];
    const pools: PoolDef[] = [];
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
    const addGlow = (x: number, z: number, r: number, color: number): void => {
      if (glowSpots.length < 32) glowSpots.push({ x, z, r, color });
    };

    const rockBuf = newBuf();
    const gemBuf = newGemBuf();
    const mushBuf = newBuf();
    const fernBuf = newBuf();
    const shellBuf = newBuf();

    const minR = def.clearRadius;

    const sampleSpot = (
      radius: number,
      minClear: number,
      maxTry: number,
      minFrac = 0,
      maxFrac = 1
    ): { x: number; z: number; y: number } | null => {
      for (let t = 0; t < maxTry; t++) {
        const a = rnd() * Math.PI * 2;
        const R = boundaryRadius(i, a) * 0.94;
        const lo = Math.max(minClear + radius, minR + 0.85 + radius, R * minFrac);
        const hi = R * maxFrac;
        if (hi <= lo + 0.15) continue;
        const rr = lo + (hi - lo) * Math.pow(rnd(), 0.85);
        const x = def.x + Math.cos(a) * rr;
        const z = def.z + Math.sin(a) * rr;
        if (!insideCave(i, x, z, 0.34 + radius * 0.25)) continue;
        if (pathDistanceAt(i, x, z) < PATH_WIDTH * 0.5 + radius + 0.34) continue;
        if (tooCloseTo(x, z, radius, excl)) continue;
        return { x, z, y: heightAtIslet(i, x, z) };
      }
      return null;
    };

    const validGround = (x: number, z: number, margin: number): boolean => {
      if (!insideCave(i, x, z, margin)) return false;
      if (pathDistanceAt(i, x, z) < PATH_WIDTH * 0.5 + margin) return false;
      for (const c of CAVES_CRYSTALS[i]!) {
        if (Math.hypot(c.x - x, c.z - z) < 1.5 + margin * 0.3) return false;
      }
      return true;
    };

    // --- boss pillars ---
    if (i === 4) {
      for (let k = 0; k < bossPillars.length; k++) {
        const p = bossPillars[k]!;
        const tiltX = (hashf(k * 13, 3) - 0.5) * 0.14;
        const tiltZ = (hashf(k * 7, 11) - 0.5) * 0.14;
        const rot = hashf(k, 19) * Math.PI * 2;
        appendRock(
          rockBuf,
          p.x,
          p.y + 0.45,
          p.z,
          1.16,
          0.8,
          1.1,
          rot,
          tiltX * 0.4,
          tiltZ * 0.4,
          true,
          900 + k,
          ROCK_COLORS[k % ROCK_COLORS.length]!
        );
        const tiltDirX = Math.cos(rot * 1.3);
        const tiltDirZ = Math.sin(rot * 1.3);
        const tiltMag = Math.hypot(tiltX, tiltZ) * 2.0;
        appendGemPillar(
          gemBuf,
          p.x,
          p.y + 0.72,
          p.z,
          0.68 + 0.14 * hashf(k, 29),
          p.h,
          tiltDirX,
          tiltDirZ,
          tiltMag,
          rot,
          p.hue,
          50 + k
        );
        const shardCount = quality === 'high' ? 5 : 3;
        for (let s = 0; s < shardCount; s++) {
          const sa = rot + (s / shardCount) * Math.PI * 2 + k * 0.7;
          appendGemShard(
            gemBuf,
            p.x + Math.cos(sa) * 0.82,
            p.y + 0.1,
            p.z + Math.sin(sa) * 0.82,
            0.22 + 0.08 * hashf(k + s, 3),
            p.h * (0.24 + 0.13 * s),
            Math.cos(sa),
            Math.sin(sa),
            0.5 + 0.18 * hashf(k, s),
            sa,
            s === 0 ? p.hue : hues[(k + s) % hues.length]!,
            80 + k * 3 + s
          );
        }
        islColliders.push({ x: p.x, z: p.z, r: 1.1 });
        excl.push({ x: p.x, z: p.z, r: 2.0 });
        addGlow(p.x, p.z, 2.8, p.hue);
      }
    }

    // --- placed groups in the outer third: place-telling landmarks ---
    const groupOrder: readonly string[] =
      quality === 'high'
        ? [
            'mushrooms',
            'crystals',
            'stalagmites',
            'column',
            'pool',
            'ferns',
            'mushrooms',
            'crystals',
            'stalagmites',
            'ferns',
            'pool',
            'crystals',
          ]
        : ['mushrooms', 'crystals', 'stalagmites', 'column', 'pool', 'ferns', 'mushrooms', 'crystals'];

    for (let gi = 0; gi < groupOrder.length; gi++) {
      const kind = groupOrder[gi]!;
      if (kind === 'mushrooms') {
        const spot = sampleSpot(1.15, 0, 50, 0.62, 0.9);
        if (!spot) continue;
        const mainH = 1.55 + rnd() * 0.9;
        const capR = mainH * (0.45 + rnd() * 0.07);
        const hueColor = mushColors[Math.floor(rnd() * mushColors.length)]!;
        const accentHex = accent.glow2;
        appendMushroom(
          mushBuf,
          spot.x,
          spot.y - 0.03,
          spot.z,
          mainH,
          capR,
          hueColor,
          accentHex,
          (rnd() - 0.5) * 0.36,
          (rnd() - 0.5) * 0.36,
          rnd() * Math.PI * 2,
          1000 + i * 17 + gi * 7
        );
        const sats = 3 + Math.floor(rnd() * 3);
        for (let s = 0; s < sats; s++) {
          const a = rnd() * Math.PI * 2;
          const off = capR * (0.75 + rnd() * 1.15);
          const sx = spot.x + Math.cos(a) * off;
          const sz = spot.z + Math.sin(a) * off;
          if (!validGround(sx, sz, 0.28)) continue;
          const h = s === 0 ? mainH * (0.48 + rnd() * 0.18) : 0.24 + rnd() * 0.46;
          const cr = h * (0.42 + rnd() * 0.1);
          const mc = rnd() < 0.72 ? hueColor : mushColors[Math.floor(rnd() * mushColors.length)]!;
          appendMushroom(
            mushBuf,
            sx,
            heightAtIslet(i, sx, sz) - 0.03,
            sz,
            h,
            cr,
            mc,
            accentHex,
            (rnd() - 0.5) * 0.38,
            (rnd() - 0.5) * 0.38,
            rnd() * Math.PI * 2,
            1200 + i * 23 + s * 11 + gi * 5
          );
        }
        islColliders.push({ x: spot.x, z: spot.z, r: Math.min(0.6, capR * 0.55) });
        excl.push({ x: spot.x, z: spot.z, r: capR + 0.7 });
        addGlow(spot.x, spot.z, capR * 1.9 + 1.0, hueColor);
      } else if (kind === 'crystals') {
        const mainR = 0.42 + rnd() * 0.26;
        const mainH = 1.9 + rnd() * 1.25;
        const spot = sampleSpot(mainR + 0.85, 0, 50, 0.62, 0.9);
        if (!spot) continue;
        const cluster = appendGemCluster(gemBuf, spot.x, spot.y - 0.04, spot.z, mainR, mainH, rnd, hues, {
          minShards: 6,
          maxShards: 9,
          weights,
          groundY: (x, z) => heightAtIslet(i, x, z),
          seed: 1500 + i * 91 + gi * 13,
        });
        addGlow(spot.x, spot.z, mainH * 0.75 + 0.9, cluster.hues[0]!);
        islColliders.push({ x: spot.x, z: spot.z, r: mainR * 0.85 });
        excl.push({ x: spot.x, z: spot.z, r: mainR + 1.5 });
        const satellites = quality === 'high' ? 2 : 1;
        for (let s = 0; s < satellites; s++) {
          const a = rnd() * Math.PI * 2;
          const off = mainR + 1.3 + rnd() * 0.8;
          const sx = spot.x + Math.cos(a) * off;
          const sz = spot.z + Math.sin(a) * off;
          if (!validGround(sx, sz, 0.45)) continue;
          const sr = mainR * (0.42 + rnd() * 0.16);
          const sh = mainH * (0.38 + rnd() * 0.24);
          const sat = appendGemCluster(gemBuf, sx, heightAtIslet(i, sx, sz) - 0.04, sz, sr, sh, rnd, hues, {
            minShards: 5,
            maxShards: 7,
            weights,
            groundY: (x, z) => heightAtIslet(i, x, z),
            seed: 1700 + i * 53 + s * 17,
          });
          addGlow(sx, sz, sh * 0.8 + 0.7, sat.hues[0]!);
          excl.push({ x: sx, z: sz, r: sr + 0.7 });
        }
      } else if (kind === 'stalagmites') {
        const spot = sampleSpot(0.9, 0, 46, 0.62, 0.92);
        if (!spot) continue;
        const count = 2 + Math.floor(rnd() * 3);
        let mainR = 0;
        for (let s = 0; s < count; s++) {
          const a = s === 0 ? 0 : rnd() * Math.PI * 2;
          const off = s === 0 ? 0 : 0.35 + rnd() * 0.55;
          const sx = spot.x + Math.cos(a) * off;
          const sz = spot.z + Math.sin(a) * off;
          if (s > 0 && !validGround(sx, sz, 0.3)) continue;
          const r = s === 0 ? 0.42 + rnd() * 0.2 : 0.22 + rnd() * 0.22;
          const h = s === 0 ? 1.35 + rnd() * 1.35 : 0.55 + rnd() * 0.85;
          appendStalagmite(
            rockBuf,
            sx,
            heightAtIslet(i, sx, sz),
            sz,
            r,
            h,
            2000 + i * 71 + s * 13 + gi * 3,
            accent.glow
          );
          if (s === 0) {
            mainR = r;
            islColliders.push({ x: sx, z: sz, r: r * 0.82 });
          }
        }
        excl.push({ x: spot.x, z: spot.z, r: 0.8 + mainR });
      } else if (kind === 'column') {
        const length = 1.9 + rnd() * 1.1;
        const radius = 0.36 + rnd() * 0.16;
        const spot = sampleSpot(length * 0.48, 0, 46, 0.62, 0.92);
        if (!spot) continue;
        let angle = rnd() * Math.PI * 2;
        let ok = false;
        for (let tries = 0; tries < 5 && !ok; tries++) {
          angle = rnd() * Math.PI * 2;
          const ex = Math.cos(angle) * length * 0.5;
          const ez = Math.sin(angle) * length * 0.5;
          ok = validGround(spot.x + ex, spot.z + ez, 0.35) && validGround(spot.x - ex, spot.z - ez, 0.35);
        }
        if (!ok) continue;
        appendFallenColumn(rockBuf, spot.x, spot.y, spot.z, angle, length, radius, 2200 + i * 31 + gi * 7, accent.glow);
        const dirX = Math.cos(angle);
        const dirZ = Math.sin(angle);
        for (const f of [-0.3, 0.3]) {
          islColliders.push({
            x: spot.x + dirX * length * f,
            z: spot.z + dirZ * length * f,
            r: radius * 0.72,
          });
        }
        // broken mossy pebbles at the ends
        for (let p = 0; p < 2; p++) {
          const side = p === 0 ? -1 : 1;
          const px = spot.x + dirX * length * 0.55 * side + (rnd() - 0.5) * 0.4;
          const pz = spot.z + dirZ * length * 0.55 * side + (rnd() - 0.5) * 0.4;
          if (!validGround(px, pz, 0.25)) continue;
          const pr = 0.16 + rnd() * 0.14;
          appendRock(
            rockBuf,
            px,
            heightAtIslet(i, px, pz) + pr * 0.45,
            pz,
            pr * 1.15,
            pr * 0.72,
            pr,
            rnd() * 6.28,
            (rnd() - 0.5) * 0.3,
            (rnd() - 0.5) * 0.3,
            true,
            2300 + i * 11 + p,
            ROCK_COLORS[(i + p) % ROCK_COLORS.length]!
          );
        }
        excl.push({ x: spot.x, z: spot.z, r: length * 0.5 + 0.6 });
      } else if (kind === 'pool') {
        const radius = 0.62 + rnd() * 0.34;
        const spot = sampleSpot(radius + 0.35, 0, 52, 0.6, 0.9);
        if (!spot) continue;
        const rx = radius * (0.86 + rnd() * 0.35);
        const rz = radius * (0.82 + rnd() * 0.35);
        let yMin = spot.y;
        let yMax = spot.y;
        for (let s = 0; s < 6; s++) {
          const a = (s / 6) * Math.PI * 2;
          const sy = heightAtIslet(i, spot.x + Math.cos(a) * rx * 0.85, spot.z + Math.sin(a) * rz * 0.85);
          yMin = Math.min(yMin, sy);
          yMax = Math.max(yMax, sy);
        }
        if (yMax - yMin > 0.3) continue;
        pools.push({ x: spot.x, z: spot.z, rx, rz });
        addGlow(spot.x, spot.z, radius * 2.3 + 0.5, accent.glow);
        const rimCount = 6;
        for (let s = 0; s < rimCount; s++) {
          const a = (s / rimCount) * Math.PI * 2 + rnd() * 0.2;
          const rr = 1.08 + rnd() * 0.1;
          const px = spot.x + Math.cos(a) * rx * rr;
          const pz = spot.z + Math.sin(a) * rz * rr;
          const pr = 0.11 + rnd() * 0.12;
          appendRock(
            rockBuf,
            px,
            heightAtIslet(i, px, pz) + pr * 0.38,
            pz,
            pr * 1.15,
            pr * 0.7,
            pr,
            rnd() * 6.28,
            (rnd() - 0.5) * 0.3,
            (rnd() - 0.5) * 0.3,
            true,
            2400 + i * 17 + s,
            ROCK_COLORS[(i + s) % ROCK_COLORS.length]!
          );
        }
        excl.push({ x: spot.x, z: spot.z, r: radius + 0.7 });
      } else {
        const spot = sampleSpot(0.9, 0, 44, 0.62, 0.92);
        if (!spot) continue;
        const tufts = 2 + Math.floor(rnd() * 2);
        for (let s = 0; s < tufts; s++) {
          const a = rnd() * Math.PI * 2;
          const off = s === 0 ? 0 : 0.25 + rnd() * 0.45;
          const fx = spot.x + Math.cos(a) * off;
          const fz = spot.z + Math.sin(a) * off;
          if (!validGround(fx, fz, 0.3)) continue;
          appendFrondCluster(fernBuf, fx, heightAtIslet(i, fx, fz), fz, 1.0 + rnd() * 0.55, rnd, accent.glow2);
        }
        excl.push({ x: spot.x, z: spot.z, r: 1.0 });
      }
    }

    // --- rocks scatter ---
    const rockCount = quality === 'high' ? 16 : 9;
    for (let n = 0; n < rockCount; n++) {
      const big = rnd() < 0.24;
      const radius = big ? 0.9 + rnd() * 0.55 : 0.3 + rnd() * 0.45;
      const spot = sampleSpot(radius * 0.8, 0, 18, 0.2, 0.95);
      if (!spot) continue;
      const sy = radius * (0.62 + rnd() * 0.35);
      const rx = radius * (0.9 + rnd() * 0.35);
      const rz = radius * (0.85 + rnd() * 0.35);
      const mossy = rnd() < 0.64;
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
      if (radius > 0.6) {
        islColliders.push({ x: spot.x, z: spot.z, r: radius * 0.72 });
        excl.push({ x: spot.x, z: spot.z, r: radius * 0.95 });
      }
    }

    // --- crystal clusters scatter (gem clusters, 5-8 shards) ---
    const counts: readonly [number, number, number] = quality === 'high' ? [4, 8, 10] : [2, 4, 6];
    const sizes: readonly [number, number, number, number][] = [
      [0.42, 1.9, 6, 9],
      [0.27, 1.05, 5, 7],
      [0.16, 0.58, 5, 6],
    ];
    for (let tier = 0; tier < 3; tier++) {
      const [baseR, baseH, minS, maxS] = sizes[tier]!;
      for (let n = 0; n < counts[tier]!; n++) {
        const radius = baseR * (0.85 + rnd() * 0.4);
        const height = baseH * (0.78 + rnd() * 0.42);
        const spot = sampleSpot(radius * 1.6, 0, 22, 0.18, 0.95);
        if (!spot) continue;
        const cluster = appendGemCluster(gemBuf, spot.x, spot.y - 0.05, spot.z, radius, height, rnd, hues, {
          minShards: minS,
          maxShards: maxS,
          weights,
          groundY: (x, z) => heightAtIslet(i, x, z),
          seed: 3000 + i * 211 + tier * 41 + n * 7,
        });
        excl.push({ x: spot.x, z: spot.z, r: radius * 1.2 + 0.3 });
        if (tier === 0) {
          islColliders.push({ x: spot.x, z: spot.z, r: radius * 0.82 });
          addGlow(spot.x, spot.z, height * 0.8 + 0.7, cluster.hues[0]!);
        } else if (tier === 1) {
          addGlow(spot.x, spot.z, height * 0.8 + 0.5, cluster.hues[0]!);
        }
      }
    }

    // --- mushroom scatter clusters ---
    const mushClusters = quality === 'high' ? 11 : 7;
    for (let n = 0; n < mushClusters; n++) {
      const spot = sampleSpot(0.34, 0, 18, 0.1, 0.94);
      if (!spot) continue;
      const hueColor = mushColors[Math.floor(rnd() * mushColors.length)]!;
      const num = 2 + Math.floor(rnd() * 4);
      for (let m = 0; m < num; m++) {
        const a = rnd() * Math.PI * 2;
        const rr = m === 0 ? 0 : 0.16 + rnd() * 0.36;
        const mx = spot.x + Math.cos(a) * rr;
        const mz = spot.z + Math.sin(a) * rr;
        if (!insideCave(i, mx, mz, 0.25)) continue;
        if (pathDistanceAt(i, mx, mz) < PATH_WIDTH * 0.5 + 0.14) continue;
        const h = 0.2 + rnd() * 0.42;
        appendMushroom(
          mushBuf,
          mx,
          heightAtIslet(i, mx, mz) - 0.02,
          mz,
          h,
          h * (0.42 + rnd() * 0.18),
          rnd() < 0.75 ? hueColor : mushColors[Math.floor(rnd() * mushColors.length)]!,
          accent.glow2,
          (rnd() - 0.5) * 0.3,
          (rnd() - 0.5) * 0.3,
          rnd() * 6.28,
          n * 17 + m * 5 + i * 101
        );
      }
      excl.push({ x: spot.x, z: spot.z, r: 0.5 });
    }

    // --- ferns scatter ---
    const fernClusters = quality === 'high' ? 12 : 7;
    for (let n = 0; n < fernClusters; n++) {
      const spot = sampleSpot(0.32, 0, 16, 0.1, 0.94);
      if (!spot) continue;
      appendFrondCluster(fernBuf, spot.x, spot.y, spot.z, 0.85 + rnd() * 0.5, rnd, accent.glow2);
      excl.push({ x: spot.x, z: spot.z, r: 0.5 });
    }

    // --- hanging sound shells over the outer third of terrace 2 ---
    if (i === 2) {
      const shellCount = quality === 'high' ? 11 : 6;
      for (let n = 0; n < shellCount; n++) {
        const a = (n / shellCount) * Math.PI * 2 + 0.4 + (rnd() - 0.5) * 0.28;
        const rr = boundaryRadius(2, a) * (0.72 + rnd() * 0.2);
        const sx = def.x + Math.cos(a) * rr;
        const sz = def.z + Math.sin(a) * rr;
        const sy = heightAtIslet(2, sx, sz);
        const size = 0.66 + rnd() * 0.46;
        const yTop = sy + 8.6 + rnd() * 2.8;
        appendSoundShell(shellBuf, sx, yTop, sz, size, (rnd() - 0.5) * 1.0 + Math.sin(a) * 0.3, 6200 + n * 17);
      }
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
      const mat = createCaveToonMaterial({
        vertexColors: true,
        flatShading: true,
        islet: i,
        rim: 0.16,
        fadeNearFocus: true,
      });
      const mesh = new THREE.Mesh(bufToGeometry(rockBuf, false), mat);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.name = `cave_rocks_${i}`;
      root.add(mesh);
    }
    const gems = createGemMeshes(gemBuf, i, `cave_crystals_${i}`, `cave_crystal_edges_${i}`, {
      islet: i,
      emissive: 1.05,
    });
    if (gems) {
      root.add(gems.body, gems.edge);
    }
    if (mushBuf.pos.length > 0) {
      const mat = createCaveToonMaterial({
        vertexColors: true,
        fadeNearFocus: true,
        flatShading: true,
        islet: i,
        glowAttr: true,
        glowStrength: 1.2,
        rim: 0.16,
        side: THREE.DoubleSide,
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
        fadeNearFocus: true,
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
    if (shellBuf.pos.length > 0) {
      const mat = createCaveToonMaterial({
        vertexColors: true,
        fadeNearFocus: true,
        islet: i,
        glowAttr: true,
        glowStrength: 1.15,
        windAmp: 0.025,
        rim: 0.14,
        side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(bufToGeometry(shellBuf, true), mat);
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      mesh.name = `cave_sound_shells_${i}`;
      root.add(mesh);
    }
    const poolMesh = createPoolsMesh(pools, def, new THREE.Color(accent.glow), new THREE.Color(accent.glow2));
    if (poolMesh) root.add(poolMesh);

    collidersByIslet.push(islColliders);
    for (const c of islColliders) colliders.push(c);
    glowSpotsByIslet.push(glowSpots);
  }

  // --- start: crystal stair, daylight shaft, echo glyphs ---
  const stair = buildStairGeometry(defs[0]!);
  const stairMeshes = createGemMeshes(stair.body, -1, 'cave_crystal_stair', 'cave_crystal_stair_edges', {
    islet: -1,
    emissive: 0.86,
    edgeEmissive: 1.0,
    edgeOpacity: 0.55,
    dimExempt: true,
    opacity: 0.64,
    depthWrite: false,
  });
  if (stairMeshes) {
    stairMeshes.body.renderOrder = 2;
    stairMeshes.edge.renderOrder = 3;
    root.add(stairMeshes.body, stairMeshes.edge);
  }

  const portal = makeStairPortal(stair.halfW, stair.topX, stair.topY, stair.topZ, stair.dirX, stair.dirZ);
  root.add(portal);

  const shaftCenterX = stair.baseX + stair.dirX * 4.6;
  const shaftCenterZ = stair.baseZ + stair.dirZ * 4.6;
  const shaft = makeShaftMesh(shaftCenterX, shaftCenterZ, heightAtIslet(0, shaftCenterX, shaftCenterZ));
  root.add(shaft);
  const stairBeam = makeStairBeam(stair.baseX, stair.baseY, stair.baseZ, stair.topX, stair.topY, stair.topZ);
  root.add(stairBeam);

  const echoY = heightAtIslet(0, CAVES_ECHO.x, CAVES_ECHO.z);
  const glyphs = makeEchoGlyphMesh(CAVES_ECHO.x, CAVES_ECHO.z, CAVES_ECHO.angle, echoY);
  root.add(glyphs);

  colliders.push({ x: stair.baseX, z: stair.baseZ, r: 1.15 });
  collidersByIslet[0]!.push({ x: stair.baseX, z: stair.baseZ, r: 1.15 });

  // warm daylight spilling down the stair onto the terrace floor
  const stairSpots = glowSpotsByIslet[0]!;
  for (let k = 0; k < 11; k++) {
    if (stairSpots.length >= 32) break;
    const x = stair.baseX + stair.dirX * k * 1.04;
    const z = stair.baseZ + stair.dirZ * k * 1.04;
    stairSpots.push({ x, z, r: 1.25, color: 0xffe4b0 });
  }

  return { root, colliders, collidersByIslet, glowSpotsByIslet };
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
