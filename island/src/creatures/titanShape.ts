// Shared layout for the Ember Titan's curved shoulder slabs, segmented back
// plates and glowing seams. Used by the sculpt and by the profile extras.

import type { Quat, Vec3 } from './sdf.ts';
import { qEuler } from './sdf.ts';

export interface TitanShellSpec {
  pos: Vec3;
  quat: Quat;
  ex: Vec3;
  ey: Vec3;
  ez: Vec3;
  halfX: number;
  halfZ: number;
  archR: number;
  baseHalfT: number;
  baseBevel: number;
  rim: number;
  faceHalfT: number;
  faceBevel: number;
  faceLift: number;
  chips: Vec3[];
  /** Raised central ridge height above the face (back plates only). */
  ridgeRaise: number;
  ridgeHalfW: number;
}

export interface TitanSeamRing {
  kind: 'ring';
  bone: string;
  center: Vec3;
  axis: Vec3;
  radius: number;
  width: number;
  color: number;
}
export interface TitanSeamDisc {
  kind: 'disc';
  bone: string;
  center: Vec3;
  normal: Vec3;
  radius: number;
  color: number;
}
export interface TitanSeamRibbon {
  kind: 'ribbon';
  bone: string;
  points: Vec3[];
  normals: Vec3[];
  width: number;
  color: number;
}
export type TitanSeam = TitanSeamRing | TitanSeamDisc | TitanSeamRibbon;

export const TITAN_SEAM_COLOR = 0xff6a18;
export const TITAN_BASE_BEVEL = 0.036;
export const TITAN_FACE_BEVEL = 0.022;
export const TITAN_DISC_COLOR = 0xff7a1c;

const SLOPE = 0.58;
const SHOULDER_TIERS = [
  {
    cx: 0.97,
    cy: 3.81,
    cz: 0.08,
    halfX: 0.42,
    halfZ: 0.58,
    R: 1.05,
    chips: [
      [-0.25, 0.18, 0.135],
      [0.26, 0.15, 0.11],
    ],
  },
  {
    cx: 1.31,
    cy: 3.51,
    cz: 0.04,
    halfX: 0.42,
    halfZ: 0.58,
    R: 1.05,
    chips: [
      [-0.27, 0.16, 0.12],
      [0.22, 0.18, 0.14],
    ],
  },
  {
    cx: 1.65,
    cy: 3.21,
    cz: 0.0,
    halfX: 0.42,
    halfZ: 0.56,
    R: 1.0,
    chips: [
      [-0.21, 0.17, 0.125],
      [0.26, 0.15, 0.105],
    ],
  },
];
const BACK_SEGMENTS = [
  {
    cy: 3.44,
    cz: -0.72,
    tilt: 0.22,
    halfX: 0.32,
    halfZ: 0.68,
    R: 0.98,
    chips: [
      [-0.31, 0.15, 0.11],
      [0.28, 0.13, 0.095],
    ],
  },
  {
    cy: 2.88,
    cz: -0.67,
    tilt: 0.05,
    halfX: 0.33,
    halfZ: 0.63,
    R: 0.92,
    chips: [
      [-0.28, 0.14, 0.1],
      [0.26, 0.16, 0.115],
    ],
  },
  {
    cy: 2.27,
    cz: -0.57,
    tilt: -0.12,
    halfX: 0.32,
    halfZ: 0.54,
    R: 0.86,
    chips: [
      [-0.23, 0.14, 0.1],
      [0.24, 0.13, 0.085],
    ],
  },
];
export const TITAN_PIPES = [
  { x: 1.0, y: 4.06, z: -0.56, quat: qEuler(-0.14, 0, 0.07) },
  { x: -1.0, y: 4.06, z: -0.56, quat: qEuler(-0.14, 0, -0.07) },
];

function add(a: Vec3, b: Vec3): Vec3 {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}
function scale(a: Vec3, k: number): Vec3 {
  return [a[0] * k, a[1] * k, a[2] * k];
}
function cross(a: Vec3, b: Vec3): Vec3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}
function norm(a: Vec3): Vec3 {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
}

export function rotVec(q: Quat, v: Vec3): Vec3 {
  const [x, y, z, w] = q;
  const ix = w * v[0] + y * v[2] - z * v[1];
  const iy = w * v[1] + z * v[0] - x * v[2];
  const iz = w * v[2] + x * v[1] - y * v[0];
  const iw = -x * v[0] - y * v[1] - z * v[2];
  return [
    ix * w + iw * -x + iy * -z - iz * -y,
    iy * w + iw * -y + iz * -x - ix * -z,
    iz * w + iw * -z + ix * -y - iy * -x,
  ];
}

function quatFromBasis(ex: Vec3, ey: Vec3, ez: Vec3): Quat {
  const m00 = ex[0],
    m01 = ey[0],
    m02 = ez[0];
  const m10 = ex[1],
    m11 = ey[1],
    m12 = ez[1];
  const m20 = ex[2],
    m21 = ey[2],
    m22 = ez[2];
  const tr = m00 + m11 + m22;
  if (tr > 0) {
    const s = Math.sqrt(tr + 1) * 2;
    return [(m21 - m12) / s, (m02 - m20) / s, (m10 - m01) / s, 0.25 * s];
  }
  if (m00 > m11 && m00 > m22) {
    const s = Math.sqrt(1 + m00 - m11 - m22) * 2;
    return [0.25 * s, (m01 + m10) / s, (m02 + m20) / s, (m21 - m12) / s];
  }
  if (m11 > m22) {
    const s = Math.sqrt(1 + m11 - m00 - m22) * 2;
    return [(m01 + m10) / s, 0.25 * s, (m12 + m21) / s, (m02 - m20) / s];
  }
  const s = Math.sqrt(1 + m22 - m00 - m11) * 2;
  return [(m02 + m20) / s, (m12 + m21) / s, 0.25 * s, (m10 - m01) / s];
}

function makeSpec(
  pos: Vec3,
  ex: Vec3,
  ey: Vec3,
  ez: Vec3,
  dims: {
    halfX: number;
    halfZ: number;
    R: number;
    chips: number[][];
    ridgeRaise?: number;
    ridgeHalfW?: number;
  }
): TitanShellSpec {
  const baseHalfT = 0.085;
  const rim = 0.082;
  const baseBevel = 0.06;
  const faceHalfT = 0.055;
  const faceLift = 0.105;
  const faceBevel = 0.032;
  const chips: Vec3[] = dims.chips.map(([z, r, depth]) => [dims.halfX + r - depth, z, r]);
  return {
    pos,
    quat: quatFromBasis(ex, ey, ez),
    ex,
    ey,
    ez,
    halfX: dims.halfX,
    halfZ: dims.halfZ,
    archR: dims.R,
    baseHalfT,
    baseBevel,
    rim,
    faceHalfT,
    faceBevel,
    faceLift,
    chips,
    ridgeRaise: dims.ridgeRaise ?? 0,
    ridgeHalfW: dims.ridgeHalfW ?? 0.07,
  };
}

export function titanShoulderSpec(side: 1 | -1, tier: number): TitanShellSpec {
  const t = SHOULDER_TIERS[tier];
  const c = Math.cos(SLOPE),
    s = Math.sin(SLOPE);
  const ex: Vec3 = side > 0 ? [c, -s, 0] : [-c, -s, 0];
  const ez: Vec3 = side > 0 ? [0, 0, 1] : [0, 0, -1];
  const ey: Vec3 = cross(ez, ex);
  const pos: Vec3 = [t.cx * side, t.cy, t.cz];
  return makeSpec(pos, ex, ey, ez, {
    halfX: t.halfX,
    halfZ: t.halfZ,
    R: t.R,
    chips: t.chips,
  });
}

export function titanBackSpec(segment: number): TitanShellSpec {
  const b = BACK_SEGMENTS[segment];
  const ct = Math.cos(b.tilt),
    st = Math.sin(b.tilt);
  const ex: Vec3 = [0, -ct, -st];
  const ey: Vec3 = [0, st, -ct];
  const ez: Vec3 = [1, 0, 0];
  return makeSpec([0, b.cy, b.cz], ex, ey, ez, {
    halfX: b.halfX,
    halfZ: b.halfZ,
    R: b.R,
    chips: b.chips,
    ridgeRaise: 0.08,
    ridgeHalfW: 0.085,
  });
}

export function slabToWorld(spec: TitanShellSpec, lx: number, ly: number, lz: number): Vec3 {
  return add(add(add(spec.pos, scale(spec.ex, lx)), scale(spec.ey, ly)), scale(spec.ez, lz));
}

function dirToWorld(spec: TitanShellSpec, l: Vec3): Vec3 {
  return add(add(scale(spec.ex, l[0]), scale(spec.ey, l[1])), scale(spec.ez, l[2]));
}

function sag(spec: TitanShellSpec, z: number): number {
  return spec.archR - Math.sqrt(Math.max(0, spec.archR * spec.archR - z * z));
}

/** Point on the top of the dark face panel at local (x, z), plus its outward normal. */
export function slabFacePoint(spec: TitanShellSpec, lx: number, lz: number): { pos: Vec3; normal: Vec3; quat: Quat } {
  const s = sag(spec, lz);
  const yRel = spec.faceHalfT - s;
  const yy = yRel + spec.archR;
  const rho = Math.hypot(yy, lz) || 1;
  const nLocal: Vec3 = [0, yy / rho, lz / rho];
  const local: Vec3 = [lx, spec.faceLift + yRel, lz];
  return {
    pos: slabToWorld(spec, local[0], local[1], local[2]),
    normal: norm(dirToWorld(spec, nLocal)),
    quat: spec.quat,
  };
}

export function slabFaceHalfX(spec: TitanShellSpec): number {
  return spec.halfX - spec.rim;
}
export function slabFaceHalfZ(spec: TitanShellSpec): number {
  return spec.halfZ - spec.rim;
}

function edgeRibbon(spec: TitanShellSpec, bone: string, inset: number, margin: number, width: number): TitanSeamRibbon {
  const faceX = slabFaceHalfX(spec) - TITAN_FACE_BEVEL - inset;
  const halfCurve = slabFaceHalfZ(spec) - TITAN_FACE_BEVEL - margin;
  const n = 16;
  const points: Vec3[] = [];
  const normals: Vec3[] = [];
  for (let i = 0; i <= n; i++) {
    const lz = -halfCurve + (2 * halfCurve * i) / n;
    const fp = slabFacePoint(spec, faceX, lz);
    points.push(add(fp.pos, scale(fp.normal, 0.012)));
    normals.push(fp.normal);
  }
  return { kind: 'ribbon', bone, points, normals, width, color: TITAN_SEAM_COLOR };
}

export function titanShoulderSeams(side: 1 | -1): TitanSeamRibbon[] {
  const bone = side > 0 ? 'pauldronL' : 'pauldronR';
  const out: TitanSeamRibbon[] = [];
  for (let i = 0; i < 3; i++) {
    const spec = titanShoulderSpec(side, i);
    out.push(edgeRibbon(spec, bone, 0.03, 0.055, 0.052));
  }
  return out;
}

export function titanBackEdgeSeams(): TitanSeamRibbon[] {
  const out: TitanSeamRibbon[] = [];
  for (let i = 0; i < 2; i++) {
    out.push(edgeRibbon(titanBackSpec(i), 'backPlate', 0.028, 0.065, 0.048));
  }
  return out;
}

export function titanSpineSeam(): TitanSeamRibbon {
  const specs = [0, 1, 2].map(titanBackSpec);
  const yTop = 3.71;
  const yBottom = 2.03;
  const n = 44;
  const points: Vec3[] = [];
  const normals: Vec3[] = [];
  for (let i = 0; i <= n; i++) {
    const y = yTop - ((yTop - yBottom) * i) / n;
    let best: { z: number; pos: Vec3; normal: Vec3 } | null = null;
    for (const spec of specs) {
      const tilt = Math.atan2(spec.ey[1], -spec.ey[2]);
      const ct = Math.cos(tilt),
        st = Math.sin(tilt);
      const ly = spec.faceLift + spec.faceHalfT + spec.ridgeRaise;
      const lx = (spec.pos[1] + st * ly - y) / ct;
      if (lx < -spec.halfX + 0.04 || lx > spec.halfX - 0.04) continue;
      const pos = slabToWorld(spec, lx, ly, 0);
      const nrm = norm(dirToWorld(spec, [0, 1, 0]));
      if (!best || pos[2] < best.z) best = { z: pos[2], pos, normal: nrm };
    }
    if (best) {
      points.push(add(best.pos, scale(best.normal, 0.012)));
      normals.push(best.normal);
    }
  }
  return { kind: 'ribbon', bone: 'backPlate', points, normals, width: 0.054, color: TITAN_SEAM_COLOR };
}

function ring(bone: string, center: Vec3, axis: Vec3, radius: number, width: number): TitanSeamRing {
  return { kind: 'ring', bone, center, axis: norm(axis), radius, width, color: TITAN_SEAM_COLOR };
}

export function titanJointSeams(): TitanSeam[] {
  const out: TitanSeam[] = [];
  out.push(ring('spine', [0, 2.02, -0.05], [0, 1, 0], 0.655, 0.07));
  out.push(ring('neck', [0, 3.31, 0.34], [0, 1, 0], 0.405, 0.06));
  for (const side of [1, -1] as const) {
    const s = side;
    const tag = s > 0 ? 'L' : 'R';
    out.push(ring(`fore${tag}Upper`, [1.42 * s, 2.93, 0.14], [0.12 * s, -1, 0.24], 0.325, 0.06));
    out.push(ring(`fore${tag}Lower`, [1.52 * s, 2.07, 0.44], [-0.067 * s, -0.937, 0.348], 0.265, 0.058));
    out.push(ring(`hind${tag}Upper`, [0.72 * s, 1.51, -0.04], [0.085 * s, -0.973, 0.17], 0.21, 0.055));
    out.push(ring(`hind${tag}Lower`, [0.78 * s, 0.87, 0.04], [0.063 * s, -0.973, 0.22], 0.175, 0.05));
    out.push(ring(`hind${tag}Paw`, [0.82 * s, 0.35, 0.12], [0.01 * s, -1, 0.1], 0.15, 0.048));
  }
  return out;
}

export function titanChimneyDiscs(): TitanSeamDisc[] {
  const out: TitanSeamDisc[] = [];
  for (const p of TITAN_PIPES) {
    const center: Vec3 = [p.x, p.y, p.z];
    const up = rotVec(p.quat, [0, 1, 0]);
    out.push({
      kind: 'disc',
      bone: 'chest',
      center: add(center, scale(up, 0.618)),
      normal: up,
      radius: 0.232,
      color: TITAN_DISC_COLOR,
    });
  }
  return out;
}

export function titanHeatSeams(): TitanSeam[] {
  return [
    ...titanShoulderSeams(1),
    ...titanShoulderSeams(-1),
    ...titanBackEdgeSeams(),
    titanSpineSeam(),
    ...titanJointSeams(),
    ...titanChimneyDiscs(),
  ];
}
