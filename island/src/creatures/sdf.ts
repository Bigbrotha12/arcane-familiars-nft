// Signed-distance sculpt primitives shared by the bake script and (type-only) runtime.

import type { FoldMesh } from './foldShape.ts';

export type Vec3 = [number, number, number];
export type Quat = [number, number, number, number];

export interface BoneDef {
  name: string;
  parent: string | null;
  rest: Vec3;
}

export interface ShapeEllipsoid {
  kind: 'ellipsoid';
  r: Vec3;
}
export interface ShapeRoundCone {
  kind: 'roundCone';
  a: Vec3;
  b: Vec3;
  r1: number;
  r2: number;
}
export interface ShapeCapsule {
  kind: 'capsule';
  a: Vec3;
  b: Vec3;
  r: number;
}
export interface ShapeTorus {
  kind: 'torus';
  R: number;
  r: number;
}
export interface ShapeBentCone {
  kind: 'bentCone';
  p0: Vec3;
  p1: Vec3;
  p2: Vec3;
  r1: number;
  r2: number;
  steps?: number;
}
export interface ShapeBox {
  kind: 'box';
  r: Vec3;
  bevel?: number;
}
export interface ShapeCylinder {
  kind: 'cylinder';
  r: number;
  h: number;
  bevel?: number;
}
export interface ShapeShell {
  kind: 'shell';
  halfX: number;
  halfZ: number;
  archR: number;
  halfT: number;
  bevel: number;
  chips?: Vec3[];
}
export type Shape =
  ShapeEllipsoid | ShapeRoundCone | ShapeCapsule | ShapeTorus | ShapeBentCone | ShapeBox | ShapeCylinder | ShapeShell;

export interface PartDef {
  shape: Shape;
  pos: Vec3;
  rot?: Quat;
  scale?: Vec3;
  bone: string;
  color: number;
  k?: number;
  mirror?: boolean;
}

export interface PaintDef {
  shape: Shape;
  pos: Vec3;
  rot?: Quat;
  scale?: Vec3;
  color: number;
  edge?: number;
  mirror?: boolean;
}

export interface SculptDef {
  parts: PartDef[];
  paints: PaintDef[];
  bones: BoneDef[];
  weightSigma: number;
  height: number;
  radius: number;
  bakeCell: number;
  colorEdge?: number;
  /** Optional vertex target for the baker's hidden-face decimation pass. */
  decimateTo?: number;
  /** Simplifies to even triangles and settles them back onto the surface; for slim bodies with fine tips. */
  evenMesh?: boolean;
  /** Ready-made flat facets in place of a sculpt; `anchors` stand in for points found on the surface. */
  folded?: { mesh: FoldMesh; eye: Vec3; eyeNormal: Vec3; mouth: Vec3 };
}

export interface AnchorQuery {
  key: string;
  x: number;
  y: number;
  /** 0 = left (+X), 1 = right (-X), 2 = centre. */
  mirror?: boolean;
}

// ---- math helpers -------------------------------------------------------

export function qFromAxis(axis: 'x' | 'y' | 'z', angle: number): Quat {
  const s = Math.sin(angle * 0.5);
  const c = Math.cos(angle * 0.5);
  if (axis === 'x') return [s, 0, 0, c];
  if (axis === 'y') return [0, s, 0, c];
  return [0, 0, s, c];
}

export function qMul(a: Quat, b: Quat): Quat {
  const [ax, ay, az, aw] = a;
  const [bx, by, bz, bw] = b;
  return [
    aw * bx + ax * bw + ay * bz - az * by,
    aw * by - ax * bz + ay * bw + az * bx,
    aw * bz + ax * by - ay * bx + az * bw,
    aw * bw - ax * bx - ay * by - az * bz,
  ];
}

export function qEuler(x: number, y: number, z: number): Quat {
  return qMul(qMul(qFromAxis('z', z), qFromAxis('y', y)), qFromAxis('x', x));
}

export function mirrorQuat(q: Quat): Quat {
  return [q[0], -q[1], -q[2], q[3]];
}

export function mirrorBone(name: string): string {
  if (name.includes('L')) return name.replace('L', 'R');
  return name;
}

function smoothstep(e0: number, e1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

function clamp01(x: number): number {
  return x < 0 ? 0 : x > 1 ? 1 : x;
}

function smin(a: number, b: number, k: number): number {
  if (k <= 0) return a < b ? a : b;
  const h = Math.max(0, Math.min(1, 0.5 + (0.5 * (b - a)) / k));
  return b * (1 - h) + a * h - k * h * (1 - h);
}

// ---- compiled representation --------------------------------------------

interface Seg {
  ax: number;
  ay: number;
  az: number;
  bx: number;
  by: number;
  bz: number;
  r1: number;
  r2: number;
}

interface CShape {
  kind: number; // 0 ell, 1 roundCone, 2 capsule, 3 torus, 4 bentCone, 5 box, 6 cylinder, 7 shell
  p: number[];
  segs?: Seg[];
  bmin: [number, number, number];
  bmax: [number, number, number];
}

export interface CPart {
  shape: CShape;
  px: number;
  py: number;
  pz: number;
  // columns of rotation matrix (local -> world)
  c00: number;
  c10: number;
  c20: number;
  c01: number;
  c11: number;
  c21: number;
  c02: number;
  c12: number;
  c22: number;
  sx: number;
  sy: number;
  sz: number;
  dscale: number;
  bone: number;
  r: number;
  g: number;
  b: number;
  k: number;
  // world aabb
  wmin: Vec3;
  wmax: Vec3;
}

export interface CPaint {
  shape: CShape;
  px: number;
  py: number;
  pz: number;
  c00: number;
  c10: number;
  c20: number;
  c01: number;
  c11: number;
  c21: number;
  c02: number;
  c12: number;
  c22: number;
  sx: number;
  sy: number;
  sz: number;
  dscale: number;
  r: number;
  g: number;
  b: number;
  edge: number;
}

function compileShape(shape: Shape): CShape {
  const p: number[] = [];
  let bmin: [number, number, number] = [0, 0, 0];
  let bmax: [number, number, number] = [0, 0, 0];
  let kind: number;
  let segs: Seg[] | undefined;
  if (shape.kind === 'ellipsoid') {
    kind = 0;
    p.push(shape.r[0], shape.r[1], shape.r[2]);
    bmin = [-shape.r[0], -shape.r[1], -shape.r[2]];
    bmax = [shape.r[0], shape.r[1], shape.r[2]];
  } else if (shape.kind === 'roundCone' || shape.kind === 'capsule') {
    kind = 1;
    const r1 = shape.kind === 'capsule' ? shape.r : shape.r1;
    const r2 = shape.kind === 'capsule' ? shape.r : shape.r2;
    p.push(shape.a[0], shape.a[1], shape.a[2], shape.b[0], shape.b[1], shape.b[2], r1, r2);
    const rm = Math.max(r1, r2);
    for (let i = 0; i < 3; i++) {
      bmin[i] = Math.min(shape.a[i], shape.b[i]) - rm;
      bmax[i] = Math.max(shape.a[i], shape.b[i]) + rm;
    }
  } else if (shape.kind === 'torus') {
    kind = 3;
    p.push(shape.R, shape.r);
    const R = shape.R + shape.r;
    bmin = [-R, -shape.r, -R];
    bmax = [R, shape.r, R];
  } else if (shape.kind === 'box') {
    kind = 5;
    const bevel = Math.min(shape.bevel ?? 0.06, Math.min(shape.r[0], Math.min(shape.r[1], shape.r[2])) * 0.9);
    p.push(shape.r[0], shape.r[1], shape.r[2], bevel);
    bmin = [-shape.r[0], -shape.r[1], -shape.r[2]];
    bmax = [shape.r[0], shape.r[1], shape.r[2]];
  } else if (shape.kind === 'cylinder') {
    kind = 6;
    const bevel = Math.min(shape.bevel ?? 0.05, Math.min(shape.r, shape.h) * 0.9);
    p.push(shape.r, shape.h, bevel);
    bmin = [-shape.r, -shape.h, -shape.r];
    bmax = [shape.r, shape.h, shape.r];
  } else if (shape.kind === 'shell') {
    kind = 7;
    const chips = shape.chips ?? [];
    p.push(shape.halfX, shape.halfZ, shape.archR, shape.halfT, shape.bevel, chips.length);
    for (const c of chips) p.push(c[0], c[1], c[2]);
    const sag = shape.archR - Math.sqrt(Math.max(0, shape.archR * shape.archR - shape.halfZ * shape.halfZ));
    bmin = [-shape.halfX, -sag - shape.halfT, -shape.halfZ];
    bmax = [shape.halfX, shape.halfT, shape.halfZ];
  } else {
    kind = 4;
    const steps = shape.steps ?? 8;
    p.push(Math.min(shape.r1, shape.r2) * 0.35);
    segs = [];
    let px = shape.p0[0],
      py = shape.p0[1],
      pz = shape.p0[2];
    let pr = shape.r1;
    const lo: [number, number, number] = [Infinity, Infinity, Infinity];
    const hi: [number, number, number] = [-Infinity, -Infinity, -Infinity];
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const u = 1 - t;
      const x = u * u * shape.p0[0] + 2 * u * t * shape.p1[0] + t * t * shape.p2[0];
      const y = u * u * shape.p0[1] + 2 * u * t * shape.p1[1] + t * t * shape.p2[1];
      const z = u * u * shape.p0[2] + 2 * u * t * shape.p1[2] + t * t * shape.p2[2];
      const r = shape.r1 + (shape.r2 - shape.r1) * t;
      segs.push({ ax: px, ay: py, az: pz, bx: x, by: y, bz: z, r1: pr, r2: r });
      for (const pt of [[px, py, pz, pr] as const, [x, y, z, r] as const]) {
        for (let j = 0; j < 3; j++) {
          lo[j] = Math.min(lo[j], pt[j] - pt[3]);
          hi[j] = Math.max(hi[j], pt[j] + pt[3]);
        }
      }
      px = x;
      py = y;
      pz = z;
      pr = r;
    }
    bmin = lo;
    bmax = hi;
  }
  return { kind, p, segs, bmin, bmax };
}

function shapeLocal(shape: CShape, x: number, y: number, z: number): number {
  switch (shape.kind) {
    case 0: {
      const rx = shape.p[0],
        ry = shape.p[1],
        rz = shape.p[2];
      const ax = x / rx,
        ay = y / ry,
        az = z / rz;
      const k0 = Math.sqrt(ax * ax + ay * ay + az * az);
      const bx = x / (rx * rx),
        by = y / (ry * ry),
        bz = z / (rz * rz);
      const k1 = Math.sqrt(bx * bx + by * by + bz * bz);
      return k1 > 1e-9 ? (k0 * (k0 - 1)) / k1 : -Math.min(rx, Math.min(ry, rz));
    }
    case 1: {
      const ax = shape.p[0],
        ay = shape.p[1],
        az = shape.p[2];
      const bx = shape.p[3],
        by = shape.p[4],
        bz = shape.p[5];
      const r1 = shape.p[6],
        r2 = shape.p[7];
      const bax = bx - ax,
        bay = by - ay,
        baz = bz - az;
      const l2 = bax * bax + bay * bay + baz * baz;
      const rr = r1 - r2;
      const a2 = l2 - rr * rr;
      const il2 = 1 / l2;
      const pax = x - ax,
        pay = y - ay,
        paz = z - az;
      const yy = pax * bax + pay * bay + paz * baz;
      const zz = yy - l2;
      const xx = pax * l2 - bax * yy;
      const xy = pay * l2 - bay * yy;
      const xz = paz * l2 - baz * yy;
      const x2 = xx * xx + xy * xy + xz * xz;
      const y2 = yy * yy * l2;
      const z2 = zz * zz * l2;
      const kk = Math.sign(rr) * rr * rr * x2;
      if (Math.sign(zz) * a2 * z2 > kk) return Math.sqrt(x2 + z2) * il2 - r2;
      if (Math.sign(yy) * a2 * y2 < kk) return Math.sqrt(x2 + y2) * il2 - r1;
      return (Math.sqrt(x2 * a2 * il2) + yy * rr) * il2 - r1;
    }
    case 3: {
      const R = shape.p[0],
        r = shape.p[1];
      const qx = Math.sqrt(x * x + z * z) - R;
      return Math.sqrt(qx * qx + y * y) - r;
    }
    case 7: {
      const halfX = shape.p[0],
        halfZ = shape.p[1],
        R = shape.p[2],
        halfT = shape.p[3],
        bevel = shape.p[4],
        nChips = shape.p[5];
      const yy = y + R;
      const rho = Math.sqrt(yy * yy + z * z);
      const theta = Math.atan2(z, yy);
      const dx = Math.abs(x) - (halfX - bevel);
      const dr = Math.abs(rho - R) - (halfT - bevel);
      const ds = Math.abs(theta) * R - (halfZ - bevel);
      const ox = Math.max(dx, 0),
        oy = Math.max(dr, 0),
        oz = Math.max(ds, 0);
      let d = Math.sqrt(ox * ox + oy * oy + oz * oz) + Math.min(Math.max(dx, Math.max(dr, ds)), 0) - bevel;
      for (let i = 0; i < nChips; i++) {
        const cx = shape.p[6 + i * 3],
          cz = shape.p[7 + i * 3],
          cr = shape.p[8 + i * 3];
        const sx = x - cx,
          sz = z - cz;
        const sd = Math.sqrt(sx * sx + y * y + sz * sz) - cr;
        if (-sd > d) d = -sd;
      }
      return d;
    }
    case 5: {
      const bevel = shape.p[3];
      const qx = Math.abs(x) - shape.p[0] + bevel;
      const qy = Math.abs(y) - shape.p[1] + bevel;
      const qz = Math.abs(z) - shape.p[2] + bevel;
      const ox = Math.max(qx, 0),
        oy = Math.max(qy, 0),
        oz = Math.max(qz, 0);
      return Math.sqrt(ox * ox + oy * oy + oz * oz) + Math.min(Math.max(qx, Math.max(qy, qz)), 0) - bevel;
    }
    case 6: {
      const bevel = shape.p[2];
      const qx = Math.sqrt(x * x + z * z) - shape.p[0] + bevel;
      const qy = Math.abs(y) - shape.p[1] + bevel;
      const ox = Math.max(qx, 0),
        oy = Math.max(qy, 0);
      return Math.sqrt(ox * ox + oy * oy) + Math.min(Math.max(qx, qy), 0) - bevel;
    }
    default: {
      const segs = shape.segs!;
      let d = 1e9;
      const ks = Math.min(0.04, shape.p[0] ?? 0);
      for (let i = 0; i < segs.length; i++) {
        const s = segs[i];
        const bax = s.bx - s.ax,
          bay = s.by - s.ay,
          baz = s.bz - s.az;
        const l2 = bax * bax + bay * bay + baz * baz;
        const rr = s.r1 - s.r2;
        const a2 = l2 - rr * rr;
        const il2 = 1 / l2;
        const pax = x - s.ax,
          pay = y - s.ay,
          paz = z - s.az;
        const yy = pax * bax + pay * bay + paz * baz;
        const zz = yy - l2;
        const xx = pax * l2 - bax * yy;
        const xy = pay * l2 - bay * yy;
        const xz = paz * l2 - baz * yy;
        const x2 = xx * xx + xy * xy + xz * xz;
        const y2 = yy * yy * l2;
        const z2 = zz * zz * l2;
        const kk = Math.sign(rr) * rr * rr * x2;
        let di: number;
        if (Math.sign(zz) * a2 * z2 > kk) di = Math.sqrt(x2 + z2) * il2 - s.r2;
        else if (Math.sign(yy) * a2 * y2 < kk) di = Math.sqrt(x2 + y2) * il2 - s.r1;
        else di = (Math.sqrt(x2 * a2 * il2) + yy * rr) * il2 - s.r1;
        d = i === 0 ? di : smin(d, di, ks);
      }
      return d;
    }
  }
}

interface Placement {
  px: number;
  py: number;
  pz: number;
  cols: number[];
  sx: number;
  sy: number;
  sz: number;
  dscale: number;
}

function placement(pos: Vec3, rot: Quat | undefined, scale: Vec3 | undefined): Placement {
  const [x, y, z, w] = rot ?? [0, 0, 0, 1];
  const c00 = 1 - 2 * (y * y + z * z);
  const c10 = 2 * (x * y + z * w);
  const c20 = 2 * (x * z - y * w);
  const c01 = 2 * (x * y - z * w);
  const c11 = 1 - 2 * (x * x + z * z);
  const c21 = 2 * (y * z + x * w);
  const c02 = 2 * (x * z + y * w);
  const c12 = 2 * (y * z - x * w);
  const c22 = 1 - 2 * (x * x + y * y);
  const sx = scale ? scale[0] : 1;
  const sy = scale ? scale[1] : 1;
  const sz = scale ? scale[2] : 1;
  return {
    px: pos[0],
    py: pos[1],
    pz: pos[2],
    cols: [c00, c10, c20, c01, c11, c21, c02, c12, c22],
    sx,
    sy,
    sz,
    dscale: Math.min(sx, Math.min(sy, sz)),
  };
}

function compileParts(defs: PartDef[], bones: BoneDef[]): CPart[] {
  const boneIdx = new Map<string, number>();
  bones.forEach((b, i) => boneIdx.set(b.name, i));
  const out: CPart[] = [];
  const push = (d: PartDef) => {
    const shape = compileShape(d.shape);
    const pl = placement(d.pos, d.rot, d.scale);
    const b = boneIdx.get(d.bone);
    if (b === undefined) throw new Error(`Part references unknown bone ${d.bone}`);
    const c = hexLinear(d.color);
    // world AABB from local shape AABB corners
    const wmin: Vec3 = [Infinity, Infinity, Infinity];
    const wmax: Vec3 = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < 8; i++) {
      const lx = (i & 1 ? shape.bmax[0] : shape.bmin[0]) * pl.sx;
      const ly = (i & 2 ? shape.bmax[1] : shape.bmin[1]) * pl.sy;
      const lz = (i & 4 ? shape.bmax[2] : shape.bmin[2]) * pl.sz;
      const wx = pl.cols[0] * lx + pl.cols[3] * ly + pl.cols[6] * lz + pl.px;
      const wy = pl.cols[1] * lx + pl.cols[4] * ly + pl.cols[7] * lz + pl.py;
      const wz = pl.cols[2] * lx + pl.cols[5] * ly + pl.cols[8] * lz + pl.pz;
      wmin[0] = Math.min(wmin[0], wx);
      wmax[0] = Math.max(wmax[0], wx);
      wmin[1] = Math.min(wmin[1], wy);
      wmax[1] = Math.max(wmax[1], wy);
      wmin[2] = Math.min(wmin[2], wz);
      wmax[2] = Math.max(wmax[2], wz);
    }
    out.push({
      shape,
      px: pl.px,
      py: pl.py,
      pz: pl.pz,
      c00: pl.cols[0],
      c10: pl.cols[1],
      c20: pl.cols[2],
      c01: pl.cols[3],
      c11: pl.cols[4],
      c21: pl.cols[5],
      c02: pl.cols[6],
      c12: pl.cols[7],
      c22: pl.cols[8],
      sx: pl.sx,
      sy: pl.sy,
      sz: pl.sz,
      dscale: pl.dscale,
      bone: b,
      r: c[0],
      g: c[1],
      b: c[2],
      k: d.k ?? 0,
      wmin,
      wmax,
    });
  };
  for (const d of defs) {
    push(d);
    if (d.mirror) {
      push({
        ...d,
        pos: [-d.pos[0], d.pos[1], d.pos[2]],
        rot: d.rot ? mirrorQuat(d.rot) : undefined,
        bone: mirrorBone(d.bone),
      });
    }
  }
  return out;
}

function compilePaints(defs: PaintDef[]): CPaint[] {
  const out: CPaint[] = [];
  const push = (d: PaintDef) => {
    const shape = compileShape(d.shape);
    const pl = placement(d.pos, d.rot, d.scale);
    const c = hexLinear(d.color);
    out.push({
      shape,
      px: pl.px,
      py: pl.py,
      pz: pl.pz,
      c00: pl.cols[0],
      c10: pl.cols[1],
      c20: pl.cols[2],
      c01: pl.cols[3],
      c11: pl.cols[4],
      c21: pl.cols[5],
      c02: pl.cols[6],
      c12: pl.cols[7],
      c22: pl.cols[8],
      sx: pl.sx,
      sy: pl.sy,
      sz: pl.sz,
      dscale: pl.dscale,
      r: c[0],
      g: c[1],
      b: c[2],
      edge: d.edge ?? 0.02,
    });
  };
  for (const d of defs) {
    push(d);
    if (d.mirror) {
      push({
        ...d,
        pos: [-d.pos[0], d.pos[1], d.pos[2]],
        rot: d.rot ? mirrorQuat(d.rot) : undefined,
      });
    }
  }
  return out;
}

function hexLinear(hex: number): [number, number, number] {
  const r = ((hex >> 16) & 255) / 255;
  const g = ((hex >> 8) & 255) / 255;
  const b = (hex & 255) / 255;
  return [srgbToLinear(r), srgbToLinear(g), srgbToLinear(b)];
}

function srgbToLinear(c: number): number {
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

function evalShape(
  shape: CShape,
  pl: {
    px: number;
    py: number;
    pz: number;
    c00: number;
    c10: number;
    c20: number;
    c01: number;
    c11: number;
    c21: number;
    c02: number;
    c12: number;
    c22: number;
    sx: number;
    sy: number;
    sz: number;
    dscale: number;
  },
  x: number,
  y: number,
  z: number
): number {
  const dx = x - pl.px,
    dy = y - pl.py,
    dz = z - pl.pz;
  // local = R^T * (p - pos); cols are columns of R so local.x = col0 dot d
  const lx = (pl.c00 * dx + pl.c10 * dy + pl.c20 * dz) / pl.sx;
  const ly = (pl.c01 * dx + pl.c11 * dy + pl.c21 * dz) / pl.sy;
  const lz = (pl.c02 * dx + pl.c12 * dy + pl.c22 * dz) / pl.sz;
  return shapeLocal(shape, lx, ly, lz) * pl.dscale;
}

const HEAD_BONE = /^(neck|head|jaw|ear)/;
const TAIL_BONE = /^tail[2-9]/;

export class Sculpt {
  readonly parts: CPart[];
  readonly paints: CPaint[];
  readonly bones: BoneDef[];
  readonly weightSigma: number;
  readonly colorEdge: number;
  readonly bmin: Vec3;
  readonly bmax: Vec3;

  constructor(def: SculptDef) {
    this.bones = def.bones;
    this.parts = compileParts(def.parts, def.bones);
    this.paints = compilePaints(def.paints);
    this.weightSigma = def.weightSigma;
    this.colorEdge = def.colorEdge ?? 0.03;
    const bmin: Vec3 = [Infinity, Infinity, Infinity];
    const bmax: Vec3 = [-Infinity, -Infinity, -Infinity];
    for (const p of this.parts) {
      for (let i = 0; i < 3; i++) {
        bmin[i] = Math.min(bmin[i], p.wmin[i]);
        bmax[i] = Math.max(bmax[i], p.wmax[i]);
      }
    }
    this.bmin = bmin;
    this.bmax = bmax;
  }

  partDist(p: CPart, x: number, y: number, z: number): number {
    return evalShape(p.shape, p, x, y, z);
  }

  paintDist(p: CPaint, x: number, y: number, z: number): number {
    return evalShape(p.shape, p, x, y, z);
  }

  /** Full smooth-union field + blended colour. */
  eval(x: number, y: number, z: number): { d: number; r: number; g: number; b: number } {
    let d = 1e9,
      r = 1,
      g = 1,
      b = 1;
    let first = true;
    const ce = this.colorEdge;
    for (const p of this.parts) {
      const di = this.partDist(p, x, y, z);
      if (first) {
        d = di;
        r = p.r;
        g = p.g;
        b = p.b;
        first = false;
      } else {
        const dBefore = d;
        // crisp colour boundary: nearest part wins with a narrow soft edge
        const w = smoothstep(0, 1, clamp01(0.5 + (dBefore - di) / (2 * ce)));
        const k = p.k;
        if (k > 0) {
          const h = Math.max(0, Math.min(1, 0.5 + (0.5 * (dBefore - di)) / k));
          d = d * (1 - h) + di * h - k * h * (1 - h);
        } else {
          d = di < dBefore ? di : dBefore;
        }
        r = r * (1 - w) + p.r * w;
        g = g * (1 - w) + p.g * w;
        b = b * (1 - w) + p.b * w;
      }
    }
    for (const p of this.paints) {
      const di = this.paintDist(p, x, y, z);
      const edge = p.edge;
      if (di < edge * 0.5 + 0.05) {
        const w = 1 - smoothstep(-edge * 0.5, edge * 0.5, di);
        if (w > 0) {
          r = r * (1 - w) + p.r * w;
          g = g * (1 - w) + p.g * w;
          b = b * (1 - w) + p.b * w;
        }
      }
    }
    return { d, r, g, b };
  }

  distance(x: number, y: number, z: number): number {
    let d = 1e9;
    let first = true;
    for (const p of this.parts) {
      const di = this.partDist(p, x, y, z);
      if (first) {
        d = di;
        first = false;
      } else d = smin(d, di, p.k);
    }
    return d;
  }

  /** Gradient via central differences. */
  gradient(x: number, y: number, z: number, eps = 0.002, out: Vec3 = [0, 0, 0]): Vec3 {
    const gx = this.distance(x + eps, y, z) - this.distance(x - eps, y, z);
    const gy = this.distance(x, y + eps, z) - this.distance(x, y - eps, z);
    const gz = this.distance(x, y, z + eps) - this.distance(x, y, z - eps);
    const l = Math.hypot(gx, gy, gz) || 1;
    out[0] = gx / l;
    out[1] = gy / l;
    out[2] = gz / l;
    return out;
  }

  /** Per-bone skin weights, writes up to 4 bone indices and weights. */
  weights(x: number, y: number, z: number, outJ: number[], outW: number[]): void {
    const nb = this.bones.length;
    const best = new Array<number>(nb).fill(1e9);
    for (const p of this.parts) {
      const di = this.partDist(p, x, y, z);
      if (di < best[p.bone]) best[p.bone] = di;
    }
    let dmin = 1e9;
    let nearest = 0;
    for (let i = 0; i < nb; i++) {
      if (best[i] < dmin) {
        dmin = best[i];
        nearest = i;
      }
    }
    // A tail that curls up beside the head must not share weights with it, or skin stretches between them.
    const apart = HEAD_BONE.test(this.bones[nearest].name)
      ? TAIL_BONE
      : TAIL_BONE.test(this.bones[nearest].name)
        ? HEAD_BONE
        : null;
    const sigma = this.weightSigma;
    const idx: number[] = [];
    const w: number[] = [];
    for (let i = 0; i < nb; i++) {
      if (best[i] > 1e8 || apart?.test(this.bones[i].name)) continue;
      const wi = Math.exp(-(best[i] - dmin) / sigma);
      if (wi > 0.002) {
        idx.push(i);
        w.push(wi);
      }
    }
    // keep top 4
    const order = idx
      .map((_, i) => i)
      .sort((a, b) => w[b] - w[a])
      .slice(0, 4);
    let sum = 0;
    for (let i = 0; i < 4; i++) {
      const o = order[i];
      if (o === undefined) {
        outJ[i] = 0;
        outW[i] = 0;
        continue;
      }
      outJ[i] = idx[o];
      const wi = w[o];
      outW[i] = wi;
      sum += wi;
    }
    if (sum <= 0) {
      outW[0] = 1;
      outJ[0] = 0;
      sum = 1;
    }
    for (let i = 0; i < 4; i++) outW[i] /= sum;
  }

  /** Finds the front-facing surface point at (x, y) marching along -Z. */
  frontAnchor(x: number, y: number): { pos: Vec3; normal: Vec3 } | null {
    let z = this.bmax[2] + 0.2;
    let prev = z;
    let found = false;
    const step = 0.004;
    while (z > this.bmin[2] - 0.2) {
      const d = this.distance(x, y, z);
      if (d <= 0) {
        found = true;
        break;
      }
      prev = z;
      z -= step;
    }
    if (!found) return null;
    let lo = prev,
      hi = z;
    for (let i = 0; i < 24; i++) {
      const mid = (lo + hi) * 0.5;
      if (this.distance(x, y, mid) <= 0) hi = mid;
      else lo = mid;
    }
    const sz = (lo + hi) * 0.5;
    const n = this.gradient(x, y, sz);
    return { pos: [x, y, sz], normal: [n[0], n[1], n[2]] };
  }
}
