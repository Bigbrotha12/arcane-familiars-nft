import type { CreatureId } from '../core/contracts.ts';
import type { BoneDef, PaintDef, PartDef, Quat, SculptDef, Shape, Vec3 } from './sdf.ts';
import { foldwingDef, glyphstoneDef, quillcoilDef, readerDef } from './archiveSculpts.ts';
import { MAMMOSS_CUSHION } from './mammossShape.ts';
import { qFromAxis, qMul } from './sdf.ts';
import { WARDEN_ARCH_THETA, WARDEN_BAND_HALF_Z, WARDEN_BAND_THICK, WARDEN_BANDS, wardenArch } from './wardenShape.ts';
import { TITAN_PIPES } from './titanShape.ts';
import { briarfangDef, duskpawDef, lunadustDef, moonthiefDef } from './forestSculpts.ts';

export interface PartOpts {
  bone: string;
  color: number;
  k?: number;
  rot?: Quat;
  scale?: Vec3;
  mirror?: boolean;
}

interface Builder {
  parts: PartDef[];
  paints: PaintDef[];
  bones: BoneDef[];
  ell(pos: Vec3, r: Vec3, o: PartOpts): void;
  cone(a: Vec3, b: Vec3, r1: number, r2: number, o: PartOpts): void;
  cap(a: Vec3, b: Vec3, r: number, o: PartOpts): void;
  bent(p0: Vec3, p1: Vec3, p2: Vec3, r1: number, r2: number, o: PartOpts): void;
  torus(R: number, r: number, pos: Vec3, o: PartOpts): void;
  box(pos: Vec3, r: Vec3, bevel: number, o: PartOpts): void;
  cyl(pos: Vec3, r: number, h: number, bevel: number, o: PartOpts): void;
  shell(
    pos: Vec3,
    halfX: number,
    halfZ: number,
    archR: number,
    halfT: number,
    bevel: number,
    chips: Vec3[] | undefined,
    o: PartOpts
  ): void;
  pEll(pos: Vec3, r: Vec3, color: number, o?: { rot?: Quat; scale?: Vec3; edge?: number; mirror?: boolean }): void;
  pCone(a: Vec3, b: Vec3, r1: number, r2: number, color: number, o?: { edge?: number; mirror?: boolean }): void;
  pBox(
    pos: Vec3,
    r: Vec3,
    bevel: number,
    color: number,
    o?: { rot?: Quat; scale?: Vec3; edge?: number; mirror?: boolean }
  ): void;
  bone(name: string, parent: string | null, rest: Vec3): void;
}

function sub(a: Vec3, b: Vec3): Vec3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}
function mix3(a: Vec3, b: Vec3, t: number): Vec3 {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

export function makeBuilder(bones: BoneDef[]): Builder {
  const parts: PartDef[] = [];
  const paints: PaintDef[] = [];
  const ell = (pos: Vec3, r: Vec3, o: PartOpts) => {
    const shape: Shape = { kind: 'ellipsoid', r };
    parts.push({
      shape,
      pos,
      rot: o.rot,
      scale: o.scale,
      bone: o.bone,
      color: o.color,
      k: o.k ?? 0.05,
      mirror: o.mirror,
    });
  };
  const cone = (a: Vec3, b: Vec3, r1: number, r2: number, o: PartOpts) => {
    const mid = mix3(a, b, 0.5);
    const la = sub(a, mid);
    const lb = sub(b, mid);
    let a2 = la,
      b2 = lb;
    if (o.rot) {
      const inv: Quat = [-o.rot[0], -o.rot[1], -o.rot[2], o.rot[3]];
      a2 = rotVec(inv, la);
      b2 = rotVec(inv, lb);
    }
    const shape: Shape = { kind: 'roundCone', a: a2, b: b2, r1, r2 };
    parts.push({
      shape,
      pos: mid,
      rot: o.rot,
      scale: o.scale,
      bone: o.bone,
      color: o.color,
      k: o.k ?? 0.05,
      mirror: o.mirror,
    });
  };
  const cap = (a: Vec3, b: Vec3, r: number, o: PartOpts) => cone(a, b, r, r, o);
  const bent = (p0: Vec3, p1: Vec3, p2: Vec3, r1: number, r2: number, o: PartOpts) => {
    const shape: Shape = { kind: 'bentCone', p0: [0, 0, 0], p1: sub(p1, p0), p2: sub(p2, p0), r1, r2, steps: 9 };
    parts.push({
      shape,
      pos: p0,
      rot: o.rot,
      scale: o.scale,
      bone: o.bone,
      color: o.color,
      k: o.k ?? 0.05,
      mirror: o.mirror,
    });
  };
  const torus = (R: number, r: number, pos: Vec3, o: PartOpts) => {
    const shape: Shape = { kind: 'torus', R, r };
    parts.push({
      shape,
      pos,
      rot: o.rot,
      scale: o.scale,
      bone: o.bone,
      color: o.color,
      k: o.k ?? 0.05,
      mirror: o.mirror,
    });
  };
  const box = (pos: Vec3, r: Vec3, bevel: number, o: PartOpts) => {
    const shape: Shape = { kind: 'box', r, bevel };
    parts.push({
      shape,
      pos,
      rot: o.rot,
      scale: o.scale,
      bone: o.bone,
      color: o.color,
      k: o.k ?? 0.05,
      mirror: o.mirror,
    });
  };
  const cyl = (pos: Vec3, r: number, h: number, bevel: number, o: PartOpts) => {
    const shape: Shape = { kind: 'cylinder', r, h, bevel };
    parts.push({
      shape,
      pos,
      rot: o.rot,
      scale: o.scale,
      bone: o.bone,
      color: o.color,
      k: o.k ?? 0.05,
      mirror: o.mirror,
    });
  };
  const shell = (
    pos: Vec3,
    halfX: number,
    halfZ: number,
    archR: number,
    halfT: number,
    bevel: number,
    chips: Vec3[] | undefined,
    o: PartOpts
  ) => {
    const shape: Shape = { kind: 'shell', halfX, halfZ, archR, halfT, bevel, chips };
    parts.push({
      shape,
      pos,
      rot: o.rot,
      scale: o.scale,
      bone: o.bone,
      color: o.color,
      k: o.k ?? 0.05,
      mirror: o.mirror,
    });
  };
  const pEll = (
    pos: Vec3,
    r: Vec3,
    color: number,
    o?: { rot?: Quat; scale?: Vec3; edge?: number; mirror?: boolean }
  ) => {
    paints.push({
      shape: { kind: 'ellipsoid', r },
      pos,
      rot: o?.rot,
      scale: o?.scale,
      color,
      edge: o?.edge ?? 0.02,
      mirror: o?.mirror,
    });
  };
  const pCone = (a: Vec3, b: Vec3, r1: number, r2: number, color: number, o?: { edge?: number; mirror?: boolean }) => {
    const mid = mix3(a, b, 0.5);
    paints.push({
      shape: { kind: 'roundCone', a: sub(a, mid), b: sub(b, mid), r1, r2 },
      pos: mid,
      color,
      edge: o?.edge ?? 0.02,
      mirror: o?.mirror,
    });
  };
  const pBox = (
    pos: Vec3,
    r: Vec3,
    bevel: number,
    color: number,
    o?: { rot?: Quat; scale?: Vec3; edge?: number; mirror?: boolean }
  ) => {
    paints.push({
      shape: { kind: 'box', r, bevel },
      pos,
      rot: o?.rot,
      scale: o?.scale,
      color,
      edge: o?.edge ?? 0.02,
      mirror: o?.mirror,
    });
  };
  const bone = (name: string, parent: string | null, rest: Vec3) => {
    bones.push({ name, parent, rest });
  };
  return { parts, paints, bones, ell, cone, cap, bent, torus, box, cyl, shell, pEll, pCone, pBox, bone };
}

function rotVec(q: Quat, v: Vec3): Vec3 {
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

export function qE(x: number, y: number, z: number): Quat {
  return qMul(qMul(qFromAxis('z', z), qFromAxis('y', y)), qFromAxis('x', x));
}

function qFromYTo(nx: number, ny: number, nz: number): Quat {
  const l = Math.hypot(nx, ny, nz) || 1;
  const x = nx / l,
    y = ny / l,
    z = nz / l;
  const s = Math.hypot(z, x);
  if (s < 1e-6) return y > 0 ? [0, 0, 0, 1] : [1, 0, 0, 0];
  const a = Math.atan2(s, y);
  const sh = Math.sin(a * 0.5) / s;
  return [z * sh, 0, -x * sh, Math.cos(a * 0.5)];
}

function qFromBasis(x: Vec3, y: Vec3, z: Vec3): Quat {
  const m00 = x[0],
    m10 = x[1],
    m20 = x[2],
    m01 = y[0],
    m11 = y[1],
    m21 = y[2],
    m02 = z[0],
    m12 = z[1],
    m22 = z[2];
  const tr = m00 + m11 + m22;
  let s: number;
  if (tr > 0) {
    s = Math.sqrt(tr + 1) * 2;
    return [(m21 - m12) / s, (m02 - m20) / s, (m10 - m01) / s, 0.25 * s];
  }
  if (m00 > m11 && m00 > m22) {
    s = Math.sqrt(1 + m00 - m11 - m22) * 2;
    return [0.25 * s, (m01 + m10) / s, (m02 + m20) / s, (m21 - m12) / s];
  }
  if (m11 > m22) {
    s = Math.sqrt(1 + m11 - m00 - m22) * 2;
    return [(m01 + m10) / s, 0.25 * s, (m12 + m21) / s, (m02 - m20) / s];
  }
  s = Math.sqrt(1 + m22 - m00 - m11) * 2;
  return [(m02 + m20) / s, (m12 + m21) / s, 0.25 * s, (m10 - m01) / s];
}

// ---------------------------------------------------------------------------
// Cinder Kit
// ---------------------------------------------------------------------------

const ORANGE = 0xf4761e;
const ORANGE_DEEP = 0xdd5a12;
const CREAM = 0xfff2da;
const BROWN = 0x4a2518;
const INNER_BROWN = 0x5c2d20;
const YELLOW = 0xffc91f;
const YELLOW_LIGHT = 0xffe45c;

function cinderKitDef(): SculptDef {
  const bones: BoneDef[] = [];
  const b = makeBuilder(bones);
  b.bone('root', null, [0, 0, 0]);
  b.bone('hips', 'root', [0, 0.48, -0.08]);
  b.bone('spine', 'hips', [0, 0.58, -0.02]);
  b.bone('chest', 'spine', [0, 0.68, 0.05]);
  b.bone('neck', 'chest', [0, 0.8, 0.1]);
  b.bone('head', 'neck', [0, 0.95, 0.12]);
  b.bone('jaw', 'head', [0, 0.83, 0.27]);
  b.bone('earL1', 'head', [0.21, 1.16, 0.02]);
  b.bone('earL2', 'earL1', [0.265, 1.34, -0.01]);
  b.bone('earR1', 'head', [-0.21, 1.16, 0.02]);
  b.bone('earR2', 'earR1', [-0.265, 1.34, -0.01]);
  for (const s of [1, -1]) {
    const side = s > 0 ? 'L' : 'R';
    b.bone(`fore${side}Upper`, 'chest', [0.15 * s, 0.47, 0.16]);
    b.bone(`fore${side}Lower`, `fore${side}Upper`, [0.15 * s, 0.29, 0.17]);
    b.bone(`fore${side}Paw`, `fore${side}Lower`, [0.15 * s, 0.13, 0.185]);
    b.bone(`hind${side}Upper`, 'hips', [0.17 * s, 0.46, -0.12]);
    b.bone(`hind${side}Lower`, `hind${side}Upper`, [0.18 * s, 0.27, -0.1]);
    b.bone(`hind${side}Paw`, `hind${side}Lower`, [0.18 * s, 0.12, -0.06]);
  }
  b.bone('tail1', 'hips', [0, 0.52, -0.24]);
  b.bone('tail2', 'tail1', [0.1, 0.64, -0.42]);
  b.bone('tail3', 'tail2', [0.25, 0.84, -0.5]);
  b.bone('tail4', 'tail3', [0.35, 1.03, -0.43]);
  b.bone('tail5', 'tail4', [0.36, 1.2, -0.3]);

  // Torso
  b.ell([0, 0.5, -0.1], [0.245, 0.22, 0.25], { bone: 'hips', color: ORANGE, k: 0.07 });
  b.ell([0, 0.64, 0.02], [0.255, 0.24, 0.255], { bone: 'chest', color: ORANGE, k: 0.09 });
  b.ell([0, 0.79, 0.09], [0.19, 0.165, 0.19], { bone: 'neck', color: ORANGE, k: 0.08 });

  // Cream chest ruff
  b.ell([0, 0.63, 0.19], [0.195, 0.165, 0.13], { bone: 'chest', color: CREAM, k: 0.05 });
  b.cone([0, 0.62, 0.27], [0, 0.46, 0.3], 0.085, 0.026, { bone: 'chest', color: CREAM, k: 0.035 });
  b.cone([0.09, 0.64, 0.25], [0.15, 0.5, 0.26], 0.065, 0.02, { bone: 'chest', color: CREAM, k: 0.035 });
  b.cone([-0.09, 0.64, 0.25], [-0.15, 0.5, 0.26], 0.065, 0.02, { bone: 'chest', color: CREAM, k: 0.035 });

  // Head
  b.ell([0, 0.95, 0.1], [0.355, 0.335, 0.315], { bone: 'head', color: ORANGE, k: 0.08 });
  b.ell([0.24, 0.85, 0.16], [0.165, 0.145, 0.16], { bone: 'head', color: ORANGE, k: 0.07 });
  b.ell([-0.24, 0.85, 0.16], [0.165, 0.145, 0.16], { bone: 'head', color: ORANGE, k: 0.07 });
  // cheek tufts
  b.cone([0.29, 0.86, 0.12], [0.47, 0.79, 0.04], 0.1, 0.024, { bone: 'head', color: ORANGE, k: 0.055 });
  b.cone([-0.29, 0.86, 0.12], [-0.47, 0.79, 0.04], 0.1, 0.024, { bone: 'head', color: ORANGE, k: 0.055 });
  // Cheek fluff (cream) + muzzle (cream)
  b.ell([0.185, 0.782, 0.235], [0.125, 0.072, 0.13], { bone: 'head', color: CREAM, k: 0.018 });
  b.ell([-0.185, 0.782, 0.235], [0.125, 0.072, 0.13], { bone: 'head', color: CREAM, k: 0.018 });
  b.ell([0, 0.805, 0.345], [0.155, 0.105, 0.16], { bone: 'head', color: CREAM, k: 0.022 });
  // orange nose bridge
  b.ell([0, 0.882, 0.36], [0.1, 0.07, 0.13], { bone: 'head', color: ORANGE, k: 0.018 });
  // Slightly rosy cheek hint
  b.pEll([0.285, 0.845, 0.25], [0.042, 0.028, 0.042], 0xffc9a8, { edge: 0.012, mirror: true });

  // Ears
  for (const s of [1, -1]) {
    const side = s > 0 ? 'L' : 'R';
    b.ell([0.262 * s, 1.3, -0.005], [0.132, 0.225, 0.064], {
      bone: `ear${side}1`,
      color: ORANGE,
      k: 0.055,
      rot: qFromAxis('z', -0.31 * s),
    });
    b.cone([0.275 * s, 1.35, -0.01], [0.35 * s, 1.52, -0.025], 0.08, 0.034, {
      bone: `ear${side}2`,
      color: ORANGE_DEEP,
      k: 0.045,
    });
    // inner ear paint (front face)
    b.pEll([0.268 * s, 1.325, 0.05], [0.08, 0.155, 0.055], INNER_BROWN, { edge: 0.02, rot: qFromAxis('z', -0.31 * s) });
    // cream fluff at ear base
    b.ell([0.215 * s, 1.225, 0.065], [0.06, 0.065, 0.045], { bone: `ear${side}1`, color: CREAM, k: 0.03 });
    // dark ear tip
    b.pEll([0.33 * s, 1.5, -0.01], [0.055, 0.075, 0.05], 0x7a3b16, { edge: 0.022 });
  }

  // Yellow flame forelock
  b.bent([0, 1.18, 0.21], [-0.02, 1.36, 0.24], [0.05, 1.52, 0.09], 0.095, 0.026, {
    bone: 'head',
    color: YELLOW,
    k: 0.045,
  });
  b.bent([0.05, 1.19, 0.22], [0.11, 1.31, 0.22], [0.16, 1.43, 0.1], 0.07, 0.022, {
    bone: 'head',
    color: YELLOW,
    k: 0.04,
  });
  b.bent([-0.05, 1.19, 0.22], [-0.11, 1.32, 0.22], [-0.15, 1.42, 0.11], 0.065, 0.022, {
    bone: 'head',
    color: YELLOW,
    k: 0.04,
  });
  b.bent([0, 1.19, 0.26], [0.01, 1.29, 0.33], [0.035, 1.38, 0.24], 0.06, 0.022, {
    bone: 'head',
    color: YELLOW_LIGHT,
    k: 0.035,
  });
  b.pEll([0.03, 1.39, 0.22], [0.08, 0.08, 0.085], YELLOW_LIGHT, { edge: 0.026 });

  // Legs
  for (const s of [1, -1]) {
    const side = s > 0 ? 'L' : 'R';
    const x = s * 0.15;
    b.cone([x, 0.47, 0.16], [x, 0.29, 0.17], 0.098, 0.078, { bone: `fore${side}Upper`, color: ORANGE, k: 0.055 });
    b.cone([x, 0.29, 0.17], [x, 0.135, 0.185], 0.08, 0.066, { bone: `fore${side}Lower`, color: BROWN, k: 0.035 });
    b.ell([x, 0.08, 0.215], [0.098, 0.08, 0.124], { bone: `fore${side}Paw`, color: CREAM, k: 0.035 });

    const hx = s * 0.175;
    b.ell([hx, 0.42, -0.12], [0.135, 0.175, 0.17], { bone: `hind${side}Upper`, color: ORANGE, k: 0.07 });
    b.cone([hx, 0.35, -0.1], [hx, 0.14, -0.07], 0.087, 0.068, { bone: `hind${side}Lower`, color: BROWN, k: 0.04 });
    b.ell([hx, 0.08, -0.02], [0.104, 0.08, 0.14], { bone: `hind${side}Paw`, color: CREAM, k: 0.04 });
  }

  // Lower jaw + dark pink mouth interior (opens on the jaw bone)
  b.ell([0, 0.773, 0.35], [0.105, 0.042, 0.115], { bone: 'jaw', color: CREAM, k: 0.025 });
  b.ell([0, 0.795, 0.37], [0.092, 0.052, 0.105], { bone: 'jaw', color: 0x7a2440, k: 0.008 });

  // Huge bushy tail sweeping up to the creature's left
  b.ell([0, 0.53, -0.25], [0.145, 0.15, 0.15], { bone: 'tail1', color: ORANGE, k: 0.07 });
  b.ell([0.1, 0.65, -0.41], [0.195, 0.21, 0.185], { bone: 'tail2', color: ORANGE, k: 0.09 });
  b.ell([0.25, 0.85, -0.5], [0.23, 0.24, 0.2], { bone: 'tail3', color: ORANGE, k: 0.09 });
  b.ell([0.35, 1.04, -0.42], [0.205, 0.205, 0.18], { bone: 'tail4', color: ORANGE, k: 0.09 });
  b.ell([0.36, 1.2, -0.29], [0.15, 0.155, 0.14], { bone: 'tail5', color: ORANGE, k: 0.08 });
  // tail cream tip (big and readable from above)
  b.pEll([0.36, 1.25, -0.27], [0.195, 0.2, 0.18], CREAM, { edge: 0.014 });
  b.pEll([0.34, 1.12, -0.37], [0.17, 0.14, 0.15], CREAM, { edge: 0.022 });
  // tail darker orange streak near base
  b.pEll([0.12, 0.74, -0.44], [0.16, 0.1, 0.15], ORANGE_DEEP, { edge: 0.03 });

  return {
    parts: b.parts,
    paints: b.paints,
    bones,
    weightSigma: 0.06,
    height: 1.5,
    radius: 0.62,
    bakeCell: 0.034,
    colorEdge: 0.012,
  };
}

// ---------------------------------------------------------------------------
// Comet Pup
// ---------------------------------------------------------------------------

function cometPupDef(): SculptDef {
  const bones: BoneDef[] = [];
  const b = makeBuilder(bones);
  const COAT = 0xf4f7fd;
  const SHADE = 0x9cc8ef;
  const INNER = 0xb9a8d6;
  const RUFF = 0xffffff;
  const PALE_BLUE = 0x7fb4e6;

  b.bone('root', null, [0, 0, 0]);
  b.bone('hips', 'root', [0, 0.5, -0.08]);
  b.bone('spine', 'hips', [0, 0.6, -0.02]);
  b.bone('chest', 'spine', [0, 0.7, 0.05]);
  b.bone('neck', 'chest', [0, 0.82, 0.1]);
  b.bone('head', 'neck', [0, 0.97, 0.12]);
  b.bone('jaw', 'head', [0, 0.85, 0.27]);
  b.bone('earL1', 'head', [0.21, 1.18, 0.02]);
  b.bone('earL2', 'earL1', [0.27, 1.37, -0.01]);
  b.bone('earR1', 'head', [-0.21, 1.18, 0.02]);
  b.bone('earR2', 'earR1', [-0.27, 1.37, -0.01]);
  for (const s of [1, -1]) {
    const side = s > 0 ? 'L' : 'R';
    b.bone(`fore${side}Upper`, 'chest', [0.155 * s, 0.49, 0.16]);
    b.bone(`fore${side}Lower`, `fore${side}Upper`, [0.155 * s, 0.3, 0.17]);
    b.bone(`fore${side}Paw`, `fore${side}Lower`, [0.155 * s, 0.135, 0.19]);
    b.bone(`hind${side}Upper`, 'hips', [0.18 * s, 0.48, -0.12]);
    b.bone(`hind${side}Lower`, `hind${side}Upper`, [0.19 * s, 0.28, -0.1]);
    b.bone(`hind${side}Paw`, `hind${side}Lower`, [0.19 * s, 0.125, -0.05]);
  }
  b.bone('tail1', 'hips', [0, 0.55, -0.26]);
  b.bone('tail2', 'tail1', [0.16, 0.7, -0.41]);
  b.bone('tail3', 'tail2', [0.32, 0.94, -0.46]);
  b.bone('tail4', 'tail3', [0.4, 1.16, -0.37]);
  b.bone('tail5', 'tail4', [0.37, 1.3, -0.19]);

  // Torso
  b.ell([0, 0.52, -0.1], [0.24, 0.225, 0.25], { bone: 'hips', color: COAT, k: 0.07 });
  b.ell([0, 0.67, 0.02], [0.245, 0.235, 0.25], { bone: 'chest', color: COAT, k: 0.09 });
  b.ell([0, 0.82, 0.09], [0.185, 0.17, 0.185], { bone: 'neck', color: COAT, k: 0.08 });

  // Fluffy ruff
  b.ell([0, 0.67, 0.19], [0.2, 0.17, 0.13], { bone: 'chest', color: RUFF, k: 0.045 });
  b.cone([0, 0.66, 0.27], [0, 0.5, 0.3], 0.088, 0.026, { bone: 'chest', color: RUFF, k: 0.035 });
  b.cone([0.09, 0.67, 0.25], [0.15, 0.53, 0.26], 0.065, 0.02, { bone: 'chest', color: RUFF, k: 0.035 });
  b.cone([-0.09, 0.67, 0.25], [-0.15, 0.53, 0.26], 0.065, 0.02, { bone: 'chest', color: RUFF, k: 0.035 });

  // Head
  b.ell([0, 0.97, 0.1], [0.34, 0.32, 0.3], { bone: 'head', color: COAT, k: 0.08 });
  b.ell([0.23, 0.87, 0.15], [0.16, 0.14, 0.155], { bone: 'head', color: COAT, k: 0.06 });
  b.ell([-0.23, 0.87, 0.15], [0.16, 0.14, 0.155], { bone: 'head', color: COAT, k: 0.06 });
  b.cone([0.28, 0.87, 0.11], [0.46, 0.81, 0.03], 0.095, 0.022, { bone: 'head', color: COAT, k: 0.045 });
  b.cone([-0.28, 0.87, 0.11], [-0.46, 0.81, 0.03], 0.095, 0.022, { bone: 'head', color: COAT, k: 0.045 });
  b.ell([0, 0.83, 0.345], [0.16, 0.105, 0.16], { bone: 'head', color: COAT, k: 0.035 });
  b.ell([0, 0.897, 0.35], [0.1, 0.07, 0.125], { bone: 'head', color: COAT, k: 0.03 });
  // pale blue cap on head and back
  b.pEll([0, 1.14, 0.04], [0.28, 0.15, 0.3], SHADE, { edge: 0.022 });
  b.pEll([0, 0.8, -0.16], [0.3, 0.24, 0.2], SHADE, { edge: 0.018 });
  b.pEll([0.285, 0.86, 0.23], [0.042, 0.028, 0.04], 0xffc9c9, { edge: 0.02, mirror: true });

  // Ears
  for (const s of [1, -1]) {
    const side = s > 0 ? 'L' : 'R';
    b.ell([0.262 * s, 1.32, -0.005], [0.126, 0.23, 0.06], {
      bone: `ear${side}1`,
      color: COAT,
      k: 0.05,
      rot: qFromAxis('z', -0.27 * s),
    });
    b.cone([0.265 * s, 1.36, -0.01], [0.36 * s, 1.56, -0.02], 0.08, 0.03, {
      bone: `ear${side}2`,
      color: COAT,
      k: 0.04,
    });
    b.pEll([0.262 * s, 1.325, 0.043], [0.076, 0.16, 0.05], INNER, { edge: 0.018, rot: qFromAxis('z', -0.27 * s) });
    b.pEll([0.33 * s, 1.53, -0.02], [0.055, 0.08, 0.05], PALE_BLUE, { edge: 0.02 });
    b.ell([0.215 * s, 1.235, 0.06], [0.058, 0.06, 0.042], { bone: `ear${side}1`, color: RUFF, k: 0.028 });
  }
  // Forehead tuft
  b.bent([0, 1.22, 0.17], [-0.02, 1.37, 0.21], [0.05, 1.47, 0.09], 0.075, 0.024, {
    bone: 'head',
    color: COAT,
    k: 0.04,
  });
  b.bent([-0.05, 1.23, 0.18], [-0.1, 1.34, 0.2], [-0.12, 1.42, 0.1], 0.055, 0.02, {
    bone: 'head',
    color: COAT,
    k: 0.035,
  });

  // Legs
  for (const s of [1, -1]) {
    const side = s > 0 ? 'L' : 'R';
    const x = s * 0.155;
    b.cone([x, 0.49, 0.16], [x, 0.3, 0.17], 0.098, 0.078, { bone: `fore${side}Upper`, color: COAT, k: 0.055 });
    b.cone([x, 0.3, 0.17], [x, 0.145, 0.19], 0.08, 0.066, { bone: `fore${side}Lower`, color: SHADE, k: 0.035 });
    b.ell([x, 0.082, 0.22], [0.1, 0.082, 0.13], { bone: `fore${side}Paw`, color: COAT, k: 0.035 });
    const hx = s * 0.18;
    b.ell([hx, 0.44, -0.12], [0.138, 0.175, 0.172], { bone: `hind${side}Upper`, color: COAT, k: 0.07 });
    b.cone([hx, 0.36, -0.1], [hx, 0.145, -0.06], 0.088, 0.068, { bone: `hind${side}Lower`, color: SHADE, k: 0.04 });
    b.ell([hx, 0.082, -0.01], [0.106, 0.082, 0.145], { bone: `hind${side}Paw`, color: COAT, k: 0.04 });
  }

  // Lower jaw + mouth interior
  b.ell([0, 0.788, 0.365], [0.11, 0.042, 0.125], { bone: 'jaw', color: COAT, k: 0.025 });
  b.ell([0, 0.808, 0.378], [0.096, 0.052, 0.118], { bone: 'jaw', color: 0x7a2440, k: 0.008 });

  // Crescent-shaped tail curling up and over, swept to the side
  b.ell([0, 0.56, -0.26], [0.14, 0.145, 0.15], { bone: 'tail1', color: COAT, k: 0.07 });
  b.ell([0.16, 0.72, -0.41], [0.18, 0.19, 0.17], { bone: 'tail2', color: COAT, k: 0.08 });
  b.ell([0.32, 0.95, -0.46], [0.195, 0.2, 0.175], { bone: 'tail3', color: COAT, k: 0.08 });
  b.ell([0.4, 1.16, -0.37], [0.16, 0.17, 0.145], { bone: 'tail4', color: COAT, k: 0.08 });
  b.ell([0.4, 1.3, -0.23], [0.115, 0.125, 0.115], { bone: 'tail5', color: COAT, k: 0.07 });
  b.cone([0.41, 1.33, -0.19], [0.45, 1.41, -0.12], 0.085, 0.032, { bone: 'tail5', color: COAT, k: 0.045 });
  // pale blue tail shading
  b.pEll([0.36, 1.34, -0.09], [0.13, 0.15, 0.14], PALE_BLUE, { edge: 0.016 });
  b.pEll([0.32, 0.96, -0.46], [0.15, 0.13, 0.14], SHADE, { edge: 0.026 });

  return {
    parts: b.parts,
    paints: b.paints,
    bones,
    weightSigma: 0.065,
    height: 1.55,
    radius: 0.64,
    bakeCell: 0.032,
    colorEdge: 0.016,
  };
}

// ---------------------------------------------------------------------------
// Ripple Drake
// ---------------------------------------------------------------------------

function rippleDrakeDef(): SculptDef {
  const bones: BoneDef[] = [];
  const b = makeBuilder(bones);
  const BLUE = 0x3bb6f0;
  const BLUE_DEEP = 0x1e86d8;
  const BELLY = 0xeaf6ff;
  const FRILL = 0xf4fbff;
  const CREAM_TOE = 0xfff4e2;
  const SPOT = 0x1273c9;

  b.bone('root', null, [0, 0, 0]);
  b.bone('hips', 'root', [0, 0.36, -0.06]);
  b.bone('spine', 'hips', [0, 0.47, -0.04]);
  b.bone('chest', 'spine', [0, 0.6, 0.0]);
  b.bone('neck', 'chest', [0, 0.75, 0.05]);
  b.bone('head', 'neck', [0, 0.93, 0.13]);
  b.bone('jaw', 'head', [0, 0.81, 0.27]);
  b.bone('earL1', 'head', [0.26, 0.98, 0.0]);
  b.bone('earL2', 'earL1', [0.38, 1.1, -0.12]);
  b.bone('earR1', 'head', [-0.26, 0.98, 0.0]);
  b.bone('earR2', 'earR1', [-0.38, 1.1, -0.12]);
  for (const s of [1, -1]) {
    const side = s > 0 ? 'L' : 'R';
    b.bone(`fore${side}Upper`, 'chest', [0.15 * s, 0.63, 0.1]);
    b.bone(`fore${side}Lower`, `fore${side}Upper`, [0.195 * s, 0.555, 0.16]);
    b.bone(`fore${side}Paw`, `fore${side}Lower`, [0.18 * s, 0.535, 0.235]);
    b.bone(`hind${side}Upper`, 'hips', [0.16 * s, 0.35, -0.04]);
    b.bone(`hind${side}Lower`, `hind${side}Upper`, [0.2 * s, 0.22, 0.03]);
    b.bone(`hind${side}Paw`, `hind${side}Lower`, [0.2 * s, 0.105, -0.02]);
  }
  b.bone('tail1', 'hips', [0, 0.31, -0.2]);
  b.bone('tail2', 'tail1', [0.2, 0.3, -0.4]);
  b.bone('tail3', 'tail2', [0.47, 0.46, -0.48]);
  b.bone('tail4', 'tail3', [0.48, 0.86, -0.46]);
  b.bone('tail5', 'tail4', [0.25, 0.86, -0.42]);

  // Torso, upright
  b.ell([0, 0.36, -0.05], [0.235, 0.2, 0.22], { bone: 'hips', color: BLUE, k: 0.07 });
  b.ell([0, 0.55, -0.01], [0.21, 0.21, 0.2], { bone: 'chest', color: BLUE, k: 0.08 });
  b.ell([0, 0.74, 0.06], [0.17, 0.17, 0.17], { bone: 'neck', color: BLUE, k: 0.08 });

  // White belly plates
  b.ell([0, 0.33, 0.1], [0.16, 0.1, 0.11], { bone: 'spine', color: BELLY, k: 0.022 });
  b.ell([0, 0.44, 0.125], [0.17, 0.09, 0.115], { bone: 'spine', color: BELLY, k: 0.022 });
  b.ell([0, 0.55, 0.13], [0.16, 0.085, 0.11], { bone: 'chest', color: BELLY, k: 0.022 });
  b.ell([0, 0.66, 0.14], [0.14, 0.078, 0.1], { bone: 'chest', color: BELLY, k: 0.025 });
  b.ell([0, 0.77, 0.2], [0.12, 0.065, 0.13], { bone: 'neck', color: BELLY, k: 0.035 });

  // Head
  b.ell([0, 0.93, 0.11], [0.36, 0.33, 0.31], { bone: 'head', color: BLUE, k: 0.08 });
  b.ell([0.24, 0.84, 0.16], [0.17, 0.14, 0.16], { bone: 'head', color: BLUE, k: 0.06 });
  b.ell([-0.24, 0.84, 0.16], [0.17, 0.14, 0.16], { bone: 'head', color: BLUE, k: 0.06 });
  b.ell([0, 0.82, 0.36], [0.185, 0.12, 0.17], { bone: 'head', color: BLUE, k: 0.05 });
  // cheek blush hints
  b.pEll([0.295, 0.855, 0.24], [0.04, 0.028, 0.045], 0x7fd4f8, { edge: 0.02, mirror: true });
  // nostrils
  b.pEll([0.055, 0.862, 0.482], [0.018, 0.012, 0.022], BLUE_DEEP, { edge: 0.01, mirror: true });

  // Frill spikes
  b.cone([0, 1.18, 0.02], [0, 1.52, -0.2], 0.115, 0.042, { bone: 'head', color: FRILL, k: 0.04 });
  for (const s of [1, -1]) {
    const side = s > 0 ? 'L' : 'R';
    b.cone([0.16 * s, 1.18, 0.0], [0.3 * s, 1.42, -0.22], 0.095, 0.038, {
      bone: `ear${side}2`,
      color: FRILL,
      k: 0.035,
    });
    b.cone([0.34 * s, 0.93, 0.03], [0.58 * s, 1.0, -0.12], 0.08, 0.034, { bone: 'head', color: FRILL, k: 0.032 });
    b.cone([0.32 * s, 0.82, 0.05], [0.5 * s, 0.74, -0.12], 0.07, 0.03, { bone: 'head', color: FRILL, k: 0.032 });
  }
  b.cone([0, 0.82, -0.06], [0, 1.1, -0.32], 0.105, 0.042, { bone: 'neck', color: FRILL, k: 0.035 });
  b.cone([0, 0.68, -0.13], [0, 0.94, -0.42], 0.1, 0.04, { bone: 'chest', color: FRILL, k: 0.035 });
  b.cone([0, 0.46, -0.2], [0, 0.63, -0.45], 0.09, 0.036, { bone: 'spine', color: FRILL, k: 0.032 });
  b.cone([0.52, 0.56, -0.5], [0.74, 0.66, -0.49], 0.075, 0.032, { bone: 'tail3', color: FRILL, k: 0.03 });
  b.cone([0.5, 0.86, -0.46], [0.66, 1.08, -0.46], 0.072, 0.03, { bone: 'tail4', color: FRILL, k: 0.03 });
  b.cone([0.38, 0.92, -0.46], [0.42, 1.12, -0.46], 0.06, 0.028, { bone: 'tail4', color: FRILL, k: 0.028 });

  // Legs
  for (const s of [1, -1]) {
    const side = s > 0 ? 'L' : 'R';
    b.cone([0.15 * s, 0.63, 0.09], [0.195 * s, 0.555, 0.16], 0.06, 0.05, {
      bone: `fore${side}Upper`,
      color: BLUE,
      k: 0.03,
    });
    b.cone([0.195 * s, 0.555, 0.16], [0.18 * s, 0.53, 0.24], 0.048, 0.046, {
      bone: `fore${side}Lower`,
      color: BLUE,
      k: 0.02,
    });
    b.ell([0.178 * s, 0.525, 0.275], [0.034, 0.03, 0.026], { bone: `fore${side}Paw`, color: CREAM_TOE, k: 0.012 });
    const hx = s * 0.19;
    b.ell([hx, 0.33, -0.01], [0.135, 0.165, 0.165], { bone: `hind${side}Upper`, color: BLUE, k: 0.065 });
    b.cone([hx, 0.25, 0.02], [hx, 0.12, 0.0], 0.095, 0.078, { bone: `hind${side}Lower`, color: BLUE, k: 0.04 });
    b.ell([hx, 0.082, 0.05], [0.112, 0.082, 0.15], { bone: `hind${side}Paw`, color: BLUE, k: 0.04 });
    b.ell([hx, 0.06, 0.17], [0.082, 0.048, 0.045], { bone: `hind${side}Paw`, color: CREAM_TOE, k: 0.025 });
  }

  // Spiral tail
  b.ell([0, 0.31, -0.22], [0.13, 0.13, 0.13], { bone: 'tail1', color: BLUE, k: 0.06 });
  const spiral: [number, number, number, number, string][] = [
    [0.1, 0.28, -0.32, 0.128, 'tail1'],
    [0.2, 0.28, -0.4, 0.124, 'tail2'],
    [0.32, 0.32, -0.45, 0.118, 'tail2'],
    [0.42, 0.4, -0.47, 0.112, 'tail2'],
    [0.5, 0.5, -0.48, 0.106, 'tail3'],
    [0.54, 0.62, -0.48, 0.1, 'tail3'],
    [0.54, 0.74, -0.47, 0.094, 'tail3'],
    [0.49, 0.85, -0.46, 0.086, 'tail4'],
    [0.4, 0.92, -0.45, 0.078, 'tail4'],
    [0.31, 0.92, -0.44, 0.07, 'tail4'],
    [0.24, 0.86, -0.43, 0.062, 'tail5'],
    [0.22, 0.78, -0.42, 0.056, 'tail5'],
    [0.26, 0.72, -0.42, 0.05, 'tail5'],
    [0.33, 0.73, -0.42, 0.044, 'tail5'],
  ];
  for (const [x, y, z, r, bone] of spiral) {
    b.ell([x, y, z], [r, r, r], { bone, color: BLUE, k: 0.055 });
  }
  b.ell([0.33, 0.73, -0.42], [0.042, 0.042, 0.042], { bone: 'tail5', color: BELLY, k: 0.022 });

  // Lower jaw + mouth interior
  b.ell([0, 0.775, 0.37], [0.14, 0.05, 0.13], { bone: 'jaw', color: BLUE, k: 0.03 });
  b.ell([0, 0.798, 0.385], [0.105, 0.055, 0.115], { bone: 'jaw', color: 0x7a2440, k: 0.01 });

  // Darker blue speckles
  const spots: [number, number, number, number][] = [
    [0, 1.17, 0.3, 0.036],
    [0.11, 1.12, 0.3, 0.032],
    [-0.11, 1.12, 0.3, 0.032],
    [0.2, 1.04, 0.27, 0.032],
    [-0.2, 1.04, 0.27, 0.032],
    [0.27, 0.94, 0.29, 0.03],
    [-0.27, 0.94, 0.29, 0.03],
    [0.13, 1.02, 0.33, 0.028],
    [-0.13, 1.02, 0.33, 0.028],
    [0.2, 0.62, -0.06, 0.036],
    [-0.2, 0.62, -0.06, 0.036],
    [0.2, 0.76, 0.07, 0.03],
    [-0.2, 0.76, 0.07, 0.03],
    [0.235, 0.44, -0.12, 0.034],
    [-0.235, 0.44, -0.12, 0.034],
    [0, 0.73, -0.18, 0.034],
    [0.14, 0.6, -0.18, 0.03],
    [-0.14, 0.6, -0.18, 0.03],
    [0.44, 0.42, -0.56, 0.03],
    [0.56, 0.64, -0.56, 0.028],
    [0.44, 0.9, -0.52, 0.028],
    [0.32, 0.93, -0.5, 0.03],
    [0.23, 0.8, -0.47, 0.028],
    [0, 1.14, 0.24, 0.04],
    [0.12, 1.1, 0.22, 0.034],
    [-0.12, 1.1, 0.22, 0.034],
    [0, 0.86, -0.22, 0.04],
    [0.14, 0.76, -0.16, 0.034],
    [-0.14, 0.76, -0.16, 0.034],
    [0.24, 0.9, -0.1, 0.036],
    [-0.24, 0.9, -0.1, 0.036],
  ];
  for (const [x, y, z, r] of spots) {
    b.pEll([x, y, z], [r * 1.15, r * 1.15, r * 1.15], SPOT, { edge: 0.014 });
  }

  return {
    parts: b.parts,
    paints: b.paints,
    bones,
    weightSigma: 0.065,
    height: 1.5,
    radius: 0.66,
    bakeCell: 0.032,
    colorEdge: 0.016,
  };
}

// ---------------------------------------------------------------------------
// Fernhop
// ---------------------------------------------------------------------------

function fernhopDef(): SculptDef {
  const bones: BoneDef[] = [];
  const b = makeBuilder(bones);
  const FUR = 0xf8d0c6;
  const CREAM = 0xfff2e8;
  const PINK = 0xf4a6a6;
  const GREEN = 0x62b23e;
  const GREEN_DARK = 0x3a7d2a;
  const GREEN_LIGHT = 0x8ccb4a;

  b.bone('root', null, [0, 0, 0]);
  b.bone('hips', 'root', [0, 0.36, -0.06]);
  b.bone('spine', 'hips', [0, 0.5, 0]);
  b.bone('chest', 'spine', [0, 0.63, 0.04]);
  b.bone('neck', 'chest', [0, 0.77, 0.08]);
  b.bone('head', 'neck', [0, 0.9, 0.1]);
  b.bone('jaw', 'head', [0, 0.8, 0.24]);
  b.bone('earL1', 'head', [0.16, 1.1, 0]);
  b.bone('earL2', 'earL1', [0.21, 1.4, -0.02]);
  b.bone('earR1', 'head', [-0.16, 1.1, 0]);
  b.bone('earR2', 'earR1', [-0.21, 1.4, -0.02]);
  for (const s of [1, -1]) {
    const side = s > 0 ? 'L' : 'R';
    b.bone(`fore${side}Upper`, 'chest', [0.14 * s, 0.48, 0.17]);
    b.bone(`fore${side}Lower`, `fore${side}Upper`, [0.14 * s, 0.34, 0.2]);
    b.bone(`fore${side}Paw`, `fore${side}Lower`, [0.14 * s, 0.21, 0.23]);
    b.bone(`hind${side}Upper`, 'hips', [0.2 * s, 0.4, -0.1]);
    b.bone(`hind${side}Lower`, `hind${side}Upper`, [0.21 * s, 0.25, -0.05]);
    b.bone(`hind${side}Paw`, `hind${side}Lower`, [0.21 * s, 0.1, 0.06]);
  }
  b.bone('tail1', 'hips', [0, 0.48, -0.22]);
  b.bone('tail2', 'tail1', [0, 0.62, -0.32]);
  b.bone('tail3', 'tail2', [0, 0.82, -0.38]);
  b.bone('tail4', 'tail3', [0, 1.02, -0.36]);

  // Body
  b.ell([0, 0.46, -0.05], [0.28, 0.27, 0.3], { bone: 'hips', color: FUR, k: 0.07 });
  b.ell([0, 0.62, 0.03], [0.25, 0.22, 0.24], { bone: 'chest', color: FUR, k: 0.08 });
  b.ell([0, 0.77, 0.08], [0.19, 0.16, 0.18], { bone: 'neck', color: FUR, k: 0.07 });
  // cream belly & chest
  b.ell([0, 0.46, 0.17], [0.21, 0.22, 0.14], { bone: 'spine', color: CREAM, k: 0.03 });
  b.ell([0, 0.63, 0.19], [0.19, 0.16, 0.12], { bone: 'chest', color: CREAM, k: 0.035 });
  b.cone([0, 0.62, 0.27], [0, 0.47, 0.29], 0.08, 0.024, { bone: 'chest', color: CREAM, k: 0.03 });
  b.cone([0.08, 0.63, 0.25], [0.13, 0.51, 0.26], 0.06, 0.02, { bone: 'chest', color: CREAM, k: 0.03 });
  b.cone([-0.08, 0.63, 0.25], [-0.13, 0.51, 0.26], 0.06, 0.02, { bone: 'chest', color: CREAM, k: 0.03 });

  // Head
  b.ell([0, 0.9, 0.1], [0.29, 0.27, 0.26], { bone: 'head', color: FUR, k: 0.07 });
  b.ell([0.2, 0.82, 0.14], [0.14, 0.12, 0.13], { bone: 'head', color: FUR, k: 0.05 });
  b.ell([-0.2, 0.82, 0.14], [0.14, 0.12, 0.13], { bone: 'head', color: FUR, k: 0.05 });
  b.cone([0.27, 0.81, 0.1], [0.39, 0.79, 0.0], 0.07, 0.018, { bone: 'head', color: FUR, k: 0.03 });
  b.cone([-0.27, 0.81, 0.1], [-0.39, 0.79, 0.0], 0.07, 0.018, { bone: 'head', color: FUR, k: 0.03 });
  b.ell([0, 0.79, 0.3], [0.12, 0.085, 0.12], { bone: 'head', color: CREAM, k: 0.03 });
  b.ell([0, 0.855, 0.31], [0.08, 0.055, 0.095], { bone: 'head', color: FUR, k: 0.025 });
  b.pEll([0.2, 0.84, 0.25], [0.04, 0.025, 0.04], 0xf7b0b0, { edge: 0.02, mirror: true });

  // Long ears
  for (const s of [1, -1]) {
    const side = s > 0 ? 'L' : 'R';
    b.ell([0.2 * s, 1.36, -0.01], [0.1, 0.31, 0.056], {
      bone: `ear${side}1`,
      color: FUR,
      k: 0.05,
      rot: qFromAxis('z', -0.12 * s),
    });
    b.cone([0.2 * s, 1.4, -0.01], [0.235 * s, 1.66, -0.03], 0.085, 0.038, { bone: `ear${side}2`, color: FUR, k: 0.04 });
    b.pEll([0.2 * s, 1.4, 0.034], [0.06, 0.245, 0.045], PINK, { edge: 0.016, rot: qFromAxis('z', -0.12 * s) });
  }

  // Leaf crown
  b.ell([0, 1.17, 0.19], [0.07, 0.03, 0.13], { bone: 'head', color: GREEN, k: 0.025, rot: qE(-0.95, 0, 0) });
  b.ell([0.11, 1.15, 0.15], [0.058, 0.026, 0.105], {
    bone: 'head',
    color: GREEN_DARK,
    k: 0.025,
    rot: qE(-0.85, 0.5, -0.6),
  });
  b.ell([-0.11, 1.15, 0.15], [0.058, 0.026, 0.105], {
    bone: 'head',
    color: GREEN_DARK,
    k: 0.025,
    rot: qE(-0.85, -0.5, 0.6),
  });
  b.cone([0, 1.09, 0.17], [0, 1.14, 0.19], 0.028, 0.02, { bone: 'head', color: GREEN_DARK, k: 0.02 });
  b.pEll([0, 1.18, 0.225], [0.024, 0.02, 0.1], GREEN_LIGHT, { edge: 0.012, rot: qE(-0.95, 0, 0) });

  // Green spots
  const spots: [number, number, number, number][] = [
    [0, 1.08, 0.29, 0.03],
    [0.09, 1.055, 0.29, 0.032],
    [-0.09, 1.055, 0.29, 0.032],
    [0.16, 0.99, 0.29, 0.03],
    [-0.16, 0.99, 0.29, 0.03],
    [0.06, 1.0, 0.31, 0.025],
    [-0.06, 1.0, 0.31, 0.025],
    [0.265, 0.62, -0.02, 0.04],
    [-0.265, 0.62, -0.02, 0.04],
    [0.255, 0.52, 0.06, 0.032],
    [-0.255, 0.52, 0.06, 0.032],
    [0.28, 0.45, -0.08, 0.036],
    [-0.28, 0.45, -0.08, 0.036],
    [0.22, 0.72, 0.02, 0.032],
    [0.27, 0.67, 0.02, 0.034],
    [0.29, 0.55, -0.02, 0.04],
    [0.3, 0.47, 0.04, 0.036],
    [0.29, 0.4, -0.12, 0.036],
    [0.2, 0.75, -0.02, 0.03],
    [0.3, 0.38, 0.02, 0.038],
    [0.28, 0.6, 0.12, 0.032],
    [0.25, 0.68, 0.12, 0.03],
    [0.215, 0.82, 0.03, 0.034],
    [0.17, 0.78, 0.14, 0.028],
    [0, 0.74, -0.2, 0.03],
    [0.17, 0.56, -0.2, 0.028],
    [-0.17, 0.56, -0.2, 0.028],
    [0, 0.78, -0.1, 0.042],
    [0.14, 0.73, -0.18, 0.036],
    [-0.14, 0.73, -0.18, 0.036],
    [0, 0.65, -0.24, 0.036],
    [0.24, 0.62, 0.06, 0.036],
    [-0.24, 0.62, 0.06, 0.036],
    [0.18, 0.7, 0.04, 0.032],
    [-0.18, 0.7, 0.04, 0.032],
  ];
  for (const [x, y, z, r] of spots) b.pEll([x, y, z], [r, r, r], GREEN_DARK, { edge: 0.014 });

  // Legs
  for (const s of [1, -1]) {
    const side = s > 0 ? 'L' : 'R';
    const x = s * 0.14;
    b.cone([x, 0.48, 0.17], [x, 0.34, 0.2], 0.085, 0.07, { bone: `fore${side}Upper`, color: FUR, k: 0.04 });
    b.cone([x, 0.34, 0.2], [x, 0.2, 0.22], 0.07, 0.06, { bone: `fore${side}Lower`, color: FUR, k: 0.03 });
    b.ell([x, 0.13, 0.25], [0.078, 0.062, 0.098], { bone: `fore${side}Paw`, color: CREAM, k: 0.025 });
    const hx = s * 0.2;
    b.ell([hx, 0.36, -0.08], [0.16, 0.18, 0.2], { bone: `hind${side}Upper`, color: FUR, k: 0.06 });
    b.cone([hx, 0.3, -0.06], [hx + 0.01 * s, 0.14, 0.0], 0.1, 0.08, { bone: `hind${side}Lower`, color: FUR, k: 0.04 });
    b.ell([hx + 0.01 * s, 0.075, 0.08], [0.118, 0.075, 0.19], { bone: `hind${side}Paw`, color: FUR, k: 0.035 });
    b.pEll([hx + 0.01 * s, 0.06, 0.22], [0.085, 0.05, 0.05], CREAM, { edge: 0.02 });
  }

  // Lower jaw + mouth interior
  b.ell([0, 0.757, 0.315], [0.085, 0.036, 0.095], { bone: 'jaw', color: CREAM, k: 0.025 });
  b.ell([0, 0.772, 0.325], [0.072, 0.04, 0.082], { bone: 'jaw', color: 0x7a2440, k: 0.008 });

  // Broad leaf tail
  b.cone([0, 0.48, -0.22], [0.09, 0.66, -0.27], 0.04, 0.03, { bone: 'tail1', color: GREEN_DARK, k: 0.025 });
  b.ell([0.21, 0.98, -0.28], [0.22, 0.39, 0.045], { bone: 'tail3', color: GREEN, k: 0.04, rot: qE(-0.5, 0.45, -0.52) });
  b.pEll([0.21, 0.98, -0.25], [0.028, 0.32, 0.028], GREEN_LIGHT, { edge: 0.012, rot: qE(-0.5, 0.45, -0.52) });

  return {
    parts: b.parts,
    paints: b.paints,
    bones,
    weightSigma: 0.06,
    height: 1.3,
    radius: 0.55,
    bakeCell: 0.041,
    colorEdge: 0.016,
  };
}

// ---------------------------------------------------------------------------
// Zephyr Pip
// ---------------------------------------------------------------------------

function zephyrPipDef(): SculptDef {
  const bones: BoneDef[] = [];
  const b = makeBuilder(bones);
  const WHITE = 0xfbfbff;
  const CREAM = 0xfff0dc;
  const BLUE = 0x35b7f0;
  const BLUE_DEEP = 0x1e8fd8;
  const INNER = 0xffb877;
  const COLLAR = 0x1e8fe0;
  const GEM = 0x6ff2ff;
  const TAIL = 0xf3c36a;

  b.bone('root', null, [0, 0, 0]);
  b.bone('hips', 'root', [0, 0.36, 0]);
  b.bone('spine', 'hips', [0, 0.46, 0]);
  b.bone('chest', 'spine', [0, 0.56, 0]);
  b.bone('neck', 'chest', [0, 0.68, 0.01]);
  b.bone('head', 'neck', [0, 0.78, 0.03]);
  b.bone('jaw', 'head', [0, 0.68, 0.19]);
  b.bone('earL1', 'head', [0.2, 0.84, 0]);
  b.bone('earL2', 'earL1', [0.4, 0.95, -0.01]);
  b.bone('earR1', 'head', [-0.2, 0.84, 0]);
  b.bone('earR2', 'earR1', [-0.4, 0.95, -0.01]);
  for (const s of [1, -1]) {
    const side = s > 0 ? 'L' : 'R';
    b.bone(`fore${side}Upper`, 'chest', [0.2 * s, 0.57, 0.04]);
    b.bone(`fore${side}Lower`, `fore${side}Upper`, [0.26 * s, 0.49, 0.11]);
    b.bone(`fore${side}Paw`, `fore${side}Lower`, [0.27 * s, 0.42, 0.16]);
    b.bone(`hind${side}Upper`, 'hips', [0.12 * s, 0.33, 0.02]);
    b.bone(`hind${side}Lower`, `hind${side}Upper`, [0.13 * s, 0.2, 0.04]);
    b.bone(`hind${side}Paw`, `hind${side}Lower`, [0.15 * s, 0.08, 0.08]);
  }
  b.bone('tail1', 'hips', [0, 0.36, -0.13]);
  b.bone('tail2', 'tail1', [0.22, 0.39, -0.2]);
  b.bone('tail3', 'tail2', [0.45, 0.46, -0.16]);
  b.bone('tail4', 'tail3', [0.65, 0.6, -0.07]);

  // Body
  b.ell([0, 0.4, 0], [0.2, 0.21, 0.19], { bone: 'hips', color: WHITE, k: 0.07 });
  b.ell([0, 0.55, 0.01], [0.175, 0.165, 0.165], { bone: 'chest', color: WHITE, k: 0.07 });
  b.ell([0, 0.69, 0.02], [0.14, 0.11, 0.13], { bone: 'neck', color: WHITE, k: 0.06 });
  b.ell([0, 0.555, 0.115], [0.115, 0.1, 0.06], { bone: 'chest', color: CREAM, k: 0.025 });
  b.cone([0, 0.545, 0.165], [0, 0.45, 0.185], 0.055, 0.018, { bone: 'chest', color: CREAM, k: 0.025 });

  // Head
  b.ell([0, 0.79, 0.04], [0.24, 0.22, 0.22], { bone: 'head', color: WHITE, k: 0.07 });
  b.ell([0.15, 0.72, 0.08], [0.11, 0.09, 0.1], { bone: 'head', color: WHITE, k: 0.05 });
  b.ell([-0.15, 0.72, 0.08], [0.11, 0.09, 0.1], { bone: 'head', color: WHITE, k: 0.05 });
  b.cone([0.21, 0.72, 0.06], [0.33, 0.68, -0.02], 0.055, 0.015, { bone: 'head', color: WHITE, k: 0.028 });
  b.cone([-0.21, 0.72, 0.06], [-0.33, 0.68, -0.02], 0.055, 0.015, { bone: 'head', color: WHITE, k: 0.028 });
  b.ell([0, 0.7, 0.19], [0.095, 0.065, 0.085], { bone: 'head', color: WHITE, k: 0.03 });
  // hair tufts
  b.bent([0, 0.97, 0.06], [0.04, 1.07, 0.14], [0.07, 1.15, 0.04], 0.06, 0.022, {
    bone: 'head',
    color: WHITE,
    k: 0.035,
  });
  b.bent([-0.03, 0.98, 0.05], [-0.05, 1.06, 0.12], [-0.04, 1.12, 0.04], 0.05, 0.02, {
    bone: 'head',
    color: WHITE,
    k: 0.03,
  });

  // Giant round wing ears
  for (const s of [1, -1]) {
    const side = s > 0 ? 'L' : 'R';
    const rot = qE(0, 0.3 * s, -0.38 * s);
    b.ell([0.37 * s, 0.9, -0.01], [0.18, 0.2, 0.056], { bone: `ear${side}1`, color: BLUE, k: 0.04, rot });
    b.ell([0.5 * s, 0.99, -0.01], [0.18, 0.2, 0.052], { bone: `ear${side}2`, color: BLUE, k: 0.04, rot });
    b.pEll([0.43 * s, 0.94, 0.038], [0.155, 0.17, 0.045], INNER, { edge: 0.016, rot });
    b.pEll([0.55 * s, 1.14, -0.02], [0.1, 0.1, 0.05], BLUE_DEEP, { edge: 0.02 });
    b.ell([0.24 * s, 0.84, 0.06], [0.085, 0.075, 0.06], { bone: `ear${side}1`, color: CREAM, k: 0.028 });
    // small wing membrane flap
    b.ell([0.27 * s, 0.45, -0.02], [0.13, 0.15, 0.034], {
      bone: `fore${side}Upper`,
      color: BLUE_DEEP,
      k: 0.035,
      rot: qE(0, 0.2 * s, -0.55 * s),
    });
  }

  // Collar + heart gem
  b.torus(0.175, 0.036, [0, 0.615, 0.02], { bone: 'chest', color: COLLAR, k: 0.004 });
  b.ell([0, 0.61, 0.235], [0.054, 0.058, 0.03], { bone: 'chest', color: GEM, k: 0.004 });
  b.cone([0, 0.58, 0.24], [0, 0.525, 0.247], 0.034, 0.012, { bone: 'chest', color: GEM, k: 0.004 });

  // Arms & legs
  for (const s of [1, -1]) {
    const side = s > 0 ? 'L' : 'R';
    b.cone([0.19 * s, 0.57, 0.04], [0.26 * s, 0.49, 0.11], 0.055, 0.045, {
      bone: `fore${side}Upper`,
      color: WHITE,
      k: 0.035,
    });
    b.cone([0.26 * s, 0.49, 0.11], [0.27 * s, 0.42, 0.16], 0.045, 0.04, {
      bone: `fore${side}Lower`,
      color: WHITE,
      k: 0.03,
    });
    b.ell([0.28 * s, 0.4, 0.18], [0.05, 0.05, 0.055], { bone: `fore${side}Paw`, color: CREAM, k: 0.025 });
    b.cone([0.12 * s, 0.34, 0.02], [0.13 * s, 0.2, 0.04], 0.07, 0.055, {
      bone: `hind${side}Upper`,
      color: WHITE,
      k: 0.04,
    });
    b.cone([0.13 * s, 0.2, 0.04], [0.15 * s, 0.09, 0.08], 0.055, 0.045, {
      bone: `hind${side}Lower`,
      color: WHITE,
      k: 0.03,
    });
    b.ell([0.15 * s, 0.06, 0.11], [0.075, 0.06, 0.105], { bone: `hind${side}Paw`, color: CREAM, k: 0.03 });
  }

  // Lower jaw + mouth interior
  b.ell([0, 0.665, 0.195], [0.065, 0.03, 0.066], { bone: 'jaw', color: WHITE, k: 0.02 });
  b.ell([0, 0.68, 0.202], [0.054, 0.032, 0.058], { bone: 'jaw', color: 0x7a2440, k: 0.007 });

  // Thin gold tail curling out to the side and up, ending in a blue tuft
  b.cone([0, 0.36, -0.14], [0.22, 0.39, -0.2], 0.04, 0.036, { bone: 'tail1', color: TAIL, k: 0.025 });
  b.cone([0.22, 0.39, -0.2], [0.45, 0.46, -0.16], 0.036, 0.032, { bone: 'tail2', color: TAIL, k: 0.025 });
  b.cone([0.45, 0.46, -0.16], [0.65, 0.6, -0.07], 0.032, 0.028, { bone: 'tail3', color: TAIL, k: 0.025 });
  b.ell([0.68, 0.68, -0.05], [0.105, 0.125, 0.085], { bone: 'tail4', color: BLUE, k: 0.03 });
  b.ell([0.71, 0.78, -0.04], [0.075, 0.085, 0.06], { bone: 'tail4', color: BLUE_DEEP, k: 0.025 });

  return {
    parts: b.parts,
    paints: b.paints,
    bones,
    weightSigma: 0.055,
    height: 1.0,
    radius: 0.42,
    bakeCell: 0.024,
    colorEdge: 0.015,
  };
}

// ---------------------------------------------------------------------------
// Honeyguard
// ---------------------------------------------------------------------------

function honeyguardDef(): SculptDef {
  const bones: BoneDef[] = [];
  const b = makeBuilder(bones);
  const AMBER = 0xd97b2a;
  const AMBER_LIGHT = 0xe8a050;
  const CREAM = 0xffefd2;
  const GOLD = 0xfbbf24;

  b.bone('root', null, [0, 0, 0]);
  b.bone('hips', 'root', [0, 0.72, 0]);
  b.bone('spine', 'hips', [0, 0.95, 0]);
  b.bone('chest', 'spine', [0, 1.25, 0]);
  b.bone('neck', 'chest', [0, 1.55, 0]);
  b.bone('head', 'neck', [0, 1.8, 0.02]);
  b.bone('jaw', 'head', [0, 1.68, 0.15]);
  b.bone('earL1', 'head', [0.25, 2.05, -0.02]);
  b.bone('earL2', 'earL1', [0.33, 2.19, -0.02]);
  b.bone('earR1', 'head', [-0.25, 2.05, -0.02]);
  b.bone('earR2', 'earR1', [-0.33, 2.19, -0.02]);
  for (const s of [1, -1]) {
    const side = s > 0 ? 'L' : 'R';
    b.bone(`fore${side}Upper`, 'chest', [0.45 * s, 1.42, 0.02]);
    b.bone(`fore${side}Lower`, `fore${side}Upper`, [0.58 * s, 1.12, 0.07]);
    b.bone(`fore${side}Paw`, `fore${side}Lower`, [0.56 * s, 0.83, 0.15]);
    b.bone(`hind${side}Upper`, 'hips', [0.22 * s, 0.7, 0.02]);
    b.bone(`hind${side}Lower`, `hind${side}Upper`, [0.23 * s, 0.42, 0.04]);
    b.bone(`hind${side}Paw`, `hind${side}Lower`, [0.24 * s, 0.14, 0.1]);
  }
  b.bone('tail1', 'hips', [0, 0.85, -0.32]);
  b.bone('tail2', 'tail1', [0, 0.9, -0.42]);
  b.bone('tail3', 'tail2', [0, 0.95, -0.5]);
  b.bone('tail4', 'tail3', [0, 1.0, -0.55]);

  // Torso
  b.ell([0, 0.78, -0.02], [0.42, 0.32, 0.37], { bone: 'hips', color: AMBER, k: 0.08 });
  b.ell([0, 1.0, 0.03], [0.46, 0.47, 0.41], { bone: 'spine', color: AMBER, k: 0.1 });
  b.ell([0, 1.36, 0.0], [0.42, 0.33, 0.34], { bone: 'chest', color: AMBER, k: 0.09 });
  b.ell([0, 1.6, 0.01], [0.28, 0.22, 0.25], { bone: 'neck', color: AMBER, k: 0.07 });
  // cream belly
  b.ell([0, 1.0, 0.27], [0.335, 0.39, 0.2], { bone: 'spine', color: CREAM, k: 0.02 });

  // Head
  b.ell([0, 1.88, 0.04], [0.39, 0.37, 0.35], { bone: 'head', color: AMBER, k: 0.09 });
  b.ell([0.28, 1.75, 0.12], [0.18, 0.155, 0.17], { bone: 'head', color: AMBER, k: 0.07 });
  b.ell([-0.28, 1.75, 0.12], [0.18, 0.155, 0.17], { bone: 'head', color: AMBER, k: 0.07 });
  b.cone([0.35, 1.78, 0.06], [0.49, 1.69, 0.0], 0.1, 0.03, { bone: 'head', color: AMBER, k: 0.045 });
  b.cone([-0.35, 1.78, 0.06], [-0.49, 1.69, 0.0], 0.1, 0.03, { bone: 'head', color: AMBER, k: 0.045 });
  b.ell([0, 1.73, 0.31], [0.19, 0.14, 0.15], { bone: 'head', color: CREAM, k: 0.02 });
  b.cone([0, 2.2, 0.06], [0.08, 2.36, 0.04], 0.065, 0.022, { bone: 'head', color: AMBER, k: 0.04 });
  b.cone([-0.03, 2.2, 0.06], [-0.1, 2.33, 0.03], 0.055, 0.02, { bone: 'head', color: AMBER, k: 0.035 });
  // ears
  for (const s of [1, -1]) {
    const side = s > 0 ? 'L' : 'R';
    b.ell([0.32 * s, 2.18, -0.02], [0.145, 0.145, 0.075], { bone: `ear${side}1`, color: AMBER, k: 0.05 });
    b.pEll([0.32 * s, 2.18, 0.035], [0.095, 0.095, 0.05], 0x8f4514, { edge: 0.015 });
  }

  // Legs
  for (const s of [1, -1]) {
    const side = s > 0 ? 'L' : 'R';
    const hx = s * 0.22;
    b.cone([hx, 0.68, 0.02], [hx + 0.01 * s, 0.4, 0.04], 0.205, 0.18, {
      bone: `hind${side}Upper`,
      color: AMBER,
      k: 0.05,
    });
    b.cone([hx + 0.01 * s, 0.4, 0.04], [hx + 0.02 * s, 0.16, 0.07], 0.18, 0.16, {
      bone: `hind${side}Lower`,
      color: AMBER,
      k: 0.045,
    });
    b.ell([hx + 0.04 * s, 0.115, 0.14], [0.195, 0.115, 0.27], { bone: `hind${side}Paw`, color: AMBER, k: 0.05 });
  }

  // Arms + armour
  for (const s of [1, -1]) {
    const side = s > 0 ? 'L' : 'R';
    const sx = s * 0.45,
      ex = s * 0.58,
      wx = s * 0.56;
    b.cone([sx, 1.42, 0.02], [ex, 1.12, 0.07], 0.165, 0.14, { bone: `fore${side}Upper`, color: AMBER, k: 0.04 });
    b.cone([ex, 1.12, 0.07], [wx, 0.85, 0.14], 0.14, 0.125, { bone: `fore${side}Lower`, color: AMBER, k: 0.04 });
    b.ell([wx, 0.76, 0.16], [0.145, 0.13, 0.155], { bone: `fore${side}Paw`, color: AMBER, k: 0.04 });
    // pauldron + bracer
    b.ell([s * 0.47, 1.46, 0.02], [0.27, 0.23, 0.26], { bone: `fore${side}Upper`, color: GOLD, k: 0.025 });
    b.ell([s * 0.58, 1.06, 0.07], [0.185, 0.22, 0.19], { bone: `fore${side}Lower`, color: GOLD, k: 0.022 });
  }

  // Lower jaw + mouth interior
  b.ell([0, 1.652, 0.312], [0.14, 0.055, 0.12], { bone: 'jaw', color: CREAM, k: 0.025 });
  b.ell([0, 1.686, 0.325], [0.125, 0.065, 0.115], { bone: 'jaw', color: 0x7a2440, k: 0.008 });

  // Small fluffy tail
  b.ell([0, 0.97, -0.4], [0.135, 0.145, 0.135], { bone: 'tail3', color: AMBER, k: 0.05 });
  b.pEll([0, 1.0, -0.47], [0.1, 0.11, 0.1], AMBER_LIGHT, { edge: 0.022 });

  return {
    parts: b.parts,
    paints: b.paints,
    bones,
    weightSigma: 0.09,
    height: 2.4,
    radius: 0.9,
    bakeCell: 0.048,
    colorEdge: 0.016,
  };
}

// ---------------------------------------------------------------------------
// Meadow Guardian
// ---------------------------------------------------------------------------

function meadowGuardianDef(): SculptDef {
  const bones: BoneDef[] = [];
  const b = makeBuilder(bones);
  const COAT = 0xd9a253;
  const COAT_DARK = 0x8a5a2a;
  const CREAM = 0xfff3dc;
  const CREAM_SHADE = 0xf2e0c0;
  const HOOF = 0x3f2a1c;
  const ANTLER_BROWN = 0x9a8850;
  const MOSS = 0x6fa83c;
  const MOSS_DARK = 0x4f7f2a;
  const MOSS_LIGHT = 0x96cc54;
  const VINE = 0x6a9a3a;
  const PINK = 0x7a2440;

  b.bone('root', null, [0, 0, 0]);
  b.bone('hips', 'root', [0, 2.74, -0.66]);
  b.bone('spine', 'hips', [0, 2.8, -0.1]);
  b.bone('chest', 'spine', [0, 2.86, 0.45]);
  b.bone('neck', 'chest', [0, 3.1, 0.86]);
  b.bone('head', 'neck', [0, 3.86, 1.56]);
  b.bone('jaw', 'head', [0, 3.92, 1.85]);
  b.bone('earL1', 'head', [0.28, 4.2, 1.54]);
  b.bone('earL2', 'earL1', [0.5, 4.24, 1.54]);
  b.bone('earR1', 'head', [-0.28, 4.2, 1.54]);
  b.bone('earR2', 'earR1', [-0.5, 4.24, 1.54]);
  b.bone('antlerL', 'head', [0.2, 4.42, 1.56]);
  b.bone('antlerR', 'head', [-0.2, 4.42, 1.56]);
  for (const s of [1, -1]) {
    const side = s > 0 ? 'L' : 'R';
    b.bone(`fore${side}Upper`, 'chest', [0.4 * s, 3.0, 0.62]);
    b.bone(`fore${side}Lower`, `fore${side}Upper`, [0.43 * s, 1.52, 0.69]);
    b.bone(`fore${side}Paw`, `fore${side}Lower`, [0.43 * s, 0.42, 0.73]);
    b.bone(`hind${side}Upper`, 'hips', [0.38 * s, 2.7, -0.68]);
    b.bone(`hind${side}Lower`, `hind${side}Upper`, [0.43 * s, 1.44, -0.95]);
    b.bone(`hind${side}Paw`, `hind${side}Lower`, [0.43 * s, 0.42, -0.78]);
  }
  b.bone('tail1', 'hips', [0, 2.88, -1.24]);
  b.bone('tail2', 'tail1', [0, 2.98, -1.38]);
  b.bone('tail3', 'tail2', [0, 3.1, -1.44]);
  b.bone('tail4', 'tail3', [0, 3.22, -1.46]);

  // Deep barrel torso: about 1.8x as long as deep
  b.ell([0, 2.82, 0.42], [0.6, 0.66, 0.68], { bone: 'chest', color: COAT, k: 0.12 });
  b.ell([0, 2.8, -0.12], [0.58, 0.64, 0.78], { bone: 'spine', color: COAT, k: 0.12 });
  b.ell([0, 2.74, -0.66], [0.56, 0.61, 0.58], { bone: 'hips', color: COAT, k: 0.12 });
  b.ell([0, 2.28, 0.08], [0.36, 0.22, 0.82], { bone: 'spine', color: CREAM, k: 0.07 });
  // strong shoulder and haunch masses
  for (const s of [1, -1]) {
    b.ell([0.44 * s, 3.02, 0.62], [0.26, 0.38, 0.34], { bone: 'chest', color: COAT, k: 0.09 });
    b.ell([0.38 * s, 2.72, -0.68], [0.32, 0.43, 0.43], { bone: 'hips', color: COAT, k: 0.09 });
  }
  // cream spots on flank, rump and back
  const spots: [number, number, number, number][] = [
    [0.52, 2.96, -0.28, 0.09],
    [0.5, 2.84, -0.62, 0.085],
    [0.42, 3.12, -0.42, 0.075],
    [0.36, 3.2, -0.12, 0.07],
    [0.0, 3.32, -0.25, 0.075],
    [0.48, 2.86, 0.08, 0.075],
    [0.44, 3.1, 0.22, 0.065],
    [0.3, 2.62, -0.86, 0.065],
  ];
  for (const [x, y, z, r] of spots) {
    b.pEll([x, y, z], [r, r * 0.77, r], CREAM, { edge: 0.018, mirror: x > 0.01 });
  }

  // Mossy saddle with flowers on the back
  const saddle: [number, number, number, number, number, number, number][] = [
    [0, 3.43, 0.34, 0.38, 0.11, 0.26, MOSS],
    [0.2, 3.4, 0.1, 0.28, 0.11, 0.24, MOSS_DARK],
    [-0.18, 3.41, -0.12, 0.3, 0.11, 0.26, MOSS],
    [0.16, 3.36, -0.4, 0.3, 0.11, 0.25, MOSS_LIGHT],
    [-0.14, 3.33, -0.64, 0.29, 0.11, 0.25, MOSS],
    [0.02, 3.3, -0.9, 0.26, 0.1, 0.23, MOSS_LIGHT],
    [0.34, 3.34, 0.18, 0.2, 0.11, 0.24, MOSS_LIGHT],
    [-0.34, 3.35, -0.02, 0.2, 0.11, 0.24, MOSS_DARK],
    [0, 3.34, -1.02, 0.22, 0.09, 0.2, MOSS_DARK],
  ];
  for (const [x, y, z, rx, ry, rz, col] of saddle) {
    b.ell([x, y, z], [rx, ry, rz], { bone: 'spine', color: col, k: 0.045 });
  }
  for (const s of [1, -1]) {
    b.ell([0.42 * s, 3.26, -0.1], [0.14, 0.1, 0.3], { bone: 'spine', color: MOSS_DARK, k: 0.04 });
    b.cone([0.54 * s, 3.22, 0.02], [0.56 * s, 2.78, 0.06], 0.045, 0.03, { bone: 'spine', color: VINE, k: 0.025 });
    b.cone([0.52 * s, 3.24, -0.34], [0.55 * s, 2.86, -0.36], 0.042, 0.028, { bone: 'spine', color: VINE, k: 0.025 });
  }
  // Thick arched neck
  b.cone([0, 3.02, 0.9], [0, 3.84, 1.52], 0.52, 0.3, { bone: 'neck', color: COAT, k: 0.1 });
  b.ell([0, 3.45, 1.15], [0.4, 0.4, 0.36], { bone: 'neck', color: COAT, k: 0.08 });

  // Flowing layered cream mane
  b.cone([0, 4.06, 1.56], [0, 3.22, 1.68], 0.25, 0.12, { bone: 'neck', color: CREAM, k: 0.055 });
  b.cone([0, 3.56, 1.62], [0, 2.72, 1.36], 0.28, 0.13, { bone: 'neck', color: CREAM, k: 0.055 });
  b.cone([0, 3.06, 1.48], [0, 2.25, 1.05], 0.3, 0.14, { bone: 'chest', color: CREAM, k: 0.055 });
  for (const s of [1, -1]) {
    b.cone([0.16 * s, 3.92, 1.46], [0.24 * s, 3.05, 1.42], 0.2, 0.09, { bone: 'neck', color: CREAM, k: 0.05 });
    b.cone([0.1 * s, 3.36, 1.58], [0.2 * s, 2.62, 1.32], 0.19, 0.08, { bone: 'neck', color: CREAM_SHADE, k: 0.05 });
    b.cone([0.05 * s, 3.82, 1.64], [0.1 * s, 3.34, 1.7], 0.15, 0.07, { bone: 'neck', color: CREAM_SHADE, k: 0.045 });
  }
  b.ell([0, 2.92, 1.18], [0.34, 0.28, 0.22], { bone: 'chest', color: CREAM, k: 0.05 });
  b.cone([0.01, 3.4, 1.72], [0.03, 2.58, 1.58], 0.13, 0.045, { bone: 'neck', color: CREAM, k: 0.03 });
  b.cone([-0.02, 3.0, 1.62], [-0.03, 2.22, 1.12], 0.13, 0.04, { bone: 'chest', color: CREAM_SHADE, k: 0.03 });
  b.cone([0, 3.99, 1.78], [0, 3.63, 1.86], 0.17, 0.08, { bone: 'head', color: CREAM, k: 0.04 });
  for (const s of [1, -1]) {
    b.cone([0.06 * s, 3.9, 1.6], [0.12 * s, 3.28, 1.68], 0.13, 0.045, { bone: 'neck', color: CREAM, k: 0.03 });
    b.cone([0.08 * s, 3.2, 1.56], [0.18 * s, 2.46, 1.24], 0.15, 0.055, { bone: 'neck', color: CREAM_SHADE, k: 0.03 });
    b.cone([0.18 * s, 3.68, 1.48], [0.3 * s, 2.86, 1.38], 0.14, 0.05, { bone: 'neck', color: CREAM_SHADE, k: 0.03 });
    b.cone([0.03 * s, 3.6, 1.68], [0.07 * s, 2.98, 1.64], 0.11, 0.04, { bone: 'neck', color: CREAM, k: 0.028 });
    b.cone([0.16 * s, 3.34, 1.52], [0.25 * s, 2.72, 1.26], 0.12, 0.04, { bone: 'neck', color: CREAM, k: 0.028 });
  }

  // Head: 1.7x larger with a noble tapered muzzle
  b.ell([0, 4.06, 1.62], [0.45, 0.42, 0.46], { bone: 'head', color: COAT, k: 0.08 });
  b.ell([0.24, 3.95, 1.72], [0.22, 0.2, 0.22], { bone: 'head', color: COAT, k: 0.06 });
  b.ell([-0.24, 3.95, 1.72], [0.22, 0.2, 0.22], { bone: 'head', color: COAT, k: 0.06 });
  b.ell([0, 4.28, 1.72], [0.3, 0.22, 0.28], { bone: 'head', color: COAT, k: 0.07 });
  b.ell([0, 4.0, 2.02], [0.25, 0.22, 0.3], { bone: 'head', color: COAT, k: 0.06 });
  b.ell([0, 3.93, 2.2], [0.21, 0.19, 0.26], { bone: 'head', color: COAT, k: 0.05 });
  b.ell([0, 3.9, 2.36], [0.16, 0.15, 0.19], { bone: 'head', color: COAT, k: 0.05 });
  // cream muzzle, chin and cheek patches
  b.pEll([0, 3.9, 2.32], [0.17, 0.15, 0.2], CREAM, { edge: 0.018 });
  b.pEll([0, 3.84, 2.12], [0.16, 0.1, 0.2], CREAM, { edge: 0.018 });
  b.pEll([0.2, 3.92, 1.78], [0.13, 0.11, 0.14], CREAM, { edge: 0.016, mirror: true });
  // darker nose bridge hint
  b.pEll([0, 4.06, 1.96], [0.055, 0.04, 0.24], 0xc08a44, { edge: 0.03 });

  // Lower jaw + dark pink mouth interior
  b.ell([0, 3.84, 2.12], [0.16, 0.085, 0.25], { bone: 'jaw', color: CREAM, k: 0.025 });
  b.ell([0, 3.875, 2.1], [0.14, 0.075, 0.21], { bone: 'jaw', color: PINK, k: 0.01 });

  // Leaf ears (sticking out below the antler beams)
  for (const s of [1, -1]) {
    const side = s > 0 ? 'L' : 'R';
    const rot = qE(-0.08, 0.4 * s, 0.34 * s);
    b.ell([0.5 * s, 4.24, 1.54], [0.34, 0.115, 0.14], { bone: `ear${side}2`, color: COAT, k: 0.05, rot });
    b.pEll([0.5 * s, 4.24, 1.565], [0.24, 0.075, 0.09], CREAM, { edge: 0.013, rot });
    b.pEll([0.76 * s, 4.32, 1.46], [0.09, 0.05, 0.06], COAT_DARK, { edge: 0.015, rot });
  }

  // Branching mossy antlers: wide sweeping beams, six tines each, hanging vines, attached blossoms
  for (const s of [1, -1]) {
    const side = s > 0 ? 'L' : 'R';
    const bone = `antler${side}`;
    // main beam sweeping out, up and back
    b.cone([0.2 * s, 4.42, 1.56], [0.62 * s, 4.8, 1.42], 0.16, 0.135, { bone, color: ANTLER_BROWN, k: 0.045 });
    b.cone([0.62 * s, 4.8, 1.42], [1.05 * s, 5.26, 1.28], 0.135, 0.115, { bone, color: ANTLER_BROWN, k: 0.04 });
    b.cone([1.05 * s, 5.26, 1.28], [1.45 * s, 5.82, 1.13], 0.115, 0.098, { bone, color: ANTLER_BROWN, k: 0.04 });
    b.cone([1.45 * s, 5.82, 1.13], [1.82 * s, 6.4, 0.99], 0.098, 0.078, { bone, color: MOSS, k: 0.035 });
    b.cone([1.82 * s, 6.4, 0.99], [2.0 * s, 6.78, 0.95], 0.078, 0.058, { bone, color: MOSS, k: 0.03 });
    // tines - gently curved and thicker so they survive the mesh budget
    b.bent([0.36 * s, 4.65, 1.5], [0.25 * s, 4.88, 1.72], [0.22 * s, 5.12, 1.9], 0.105, 0.06, {
      bone,
      color: MOSS,
      k: 0.034,
    });
    b.bent([0.72 * s, 4.95, 1.38], [0.65 * s, 5.24, 1.62], [0.64 * s, 5.52, 1.82], 0.1, 0.06, {
      bone,
      color: MOSS,
      k: 0.032,
    });
    b.bent([1.02 * s, 5.28, 1.28], [1.13 * s, 5.56, 1.5], [1.16 * s, 5.84, 1.7], 0.098, 0.058, {
      bone,
      color: MOSS,
      k: 0.032,
    });
    b.bent([1.32 * s, 5.68, 1.18], [1.25 * s, 5.96, 1.4], [1.24 * s, 6.24, 1.6], 0.095, 0.056, {
      bone,
      color: MOSS,
      k: 0.032,
    });
    b.bent([1.54 * s, 6.02, 1.08], [1.6 * s, 6.28, 1.28], [1.58 * s, 6.54, 1.48], 0.09, 0.055, {
      bone,
      color: MOSS,
      k: 0.032,
    });
    b.bent([1.2 * s, 5.55, 1.21], [1.42 * s, 5.53, 1.02], [1.62 * s, 5.54, 0.86], 0.092, 0.056, {
      bone,
      color: MOSS,
      k: 0.032,
    });
    // moss clumps
    b.ell([0.62 * s, 4.84, 1.43], [0.15, 0.13, 0.14], { bone, color: MOSS_LIGHT, k: 0.04 });
    b.ell([1.05 * s, 5.3, 1.29], [0.14, 0.14, 0.14], { bone, color: MOSS, k: 0.035 });
    b.ell([1.45 * s, 5.86, 1.14], [0.13, 0.13, 0.13], { bone, color: MOSS_LIGHT, k: 0.035 });
    b.ell([1.82 * s, 6.42, 1.02], [0.11, 0.12, 0.11], { bone, color: MOSS, k: 0.03 });
  }

  // Legs with visible knees, hocks, dark hooves and moss fetlocks
  for (const s of [1, -1]) {
    const side = s > 0 ? 'L' : 'R';
    const fx = 0.43 * s;
    // fore
    b.cone([0.4 * s, 3.05, 0.63], [fx, 1.55, 0.69], 0.25, 0.18, { bone: `fore${side}Upper`, color: COAT, k: 0.06 });
    b.ell([fx, 1.52, 0.69], [0.18, 0.22, 0.23], { bone: `fore${side}Lower`, color: COAT, k: 0.04 });
    b.cone([fx, 1.45, 0.69], [fx, 0.55, 0.72], 0.13, 0.105, { bone: `fore${side}Lower`, color: COAT, k: 0.045 });
    b.pEll([fx, 0.85, 0.71], [0.13, 0.42, 0.12], COAT_DARK, { edge: 0.02 });
    b.ell([fx, 0.52, 0.72], [0.115, 0.105, 0.12], { bone: `fore${side}Lower`, color: COAT, k: 0.035 });
    b.ell([fx, 0.5, 0.81], [0.09, 0.075, 0.06], { bone: `fore${side}Lower`, color: MOSS, k: 0.03 });
    b.ell([fx + 0.06 * s, 0.47, 0.72], [0.055, 0.065, 0.075], { bone: `fore${side}Lower`, color: MOSS_DARK, k: 0.025 });
    b.ell([fx - 0.06 * s, 0.47, 0.72], [0.055, 0.065, 0.075], { bone: `fore${side}Lower`, color: MOSS_DARK, k: 0.025 });
    b.ell([fx, 0.44, 0.63], [0.06, 0.06, 0.05], { bone: `fore${side}Lower`, color: MOSS_LIGHT, k: 0.025 });
    b.cone([fx, 0.52, 0.72], [fx, 0.28, 0.76], 0.09, 0.098, { bone: `fore${side}Paw`, color: COAT_DARK, k: 0.03 });
    b.ell([fx, 0.14, 0.79], [0.14, 0.16, 0.17], { bone: `fore${side}Paw`, color: HOOF, k: 0.03 });
    // hind
    b.cone([0.38 * s, 2.7, -0.7], [0.43 * s, 1.48, -1.0], 0.3, 0.185, {
      bone: `hind${side}Upper`,
      color: COAT,
      k: 0.07,
    });
    b.ell([0.43 * s, 1.44, -1.0], [0.19, 0.23, 0.25], { bone: `hind${side}Lower`, color: COAT, k: 0.045 });
    b.cone([0.43 * s, 1.38, -0.99], [0.43 * s, 0.55, -0.78], 0.14, 0.11, {
      bone: `hind${side}Lower`,
      color: COAT,
      k: 0.045,
    });
    b.pEll([0.43 * s, 0.85, -0.84], [0.13, 0.4, 0.12], COAT_DARK, { edge: 0.02 });
    b.ell([0.43 * s, 0.52, -0.78], [0.115, 0.105, 0.12], { bone: `hind${side}Lower`, color: COAT, k: 0.035 });
    b.ell([0.43 * s, 0.5, -0.69], [0.09, 0.075, 0.06], { bone: `hind${side}Lower`, color: MOSS, k: 0.03 });
    b.ell([0.49 * s, 0.47, -0.78], [0.055, 0.065, 0.075], { bone: `hind${side}Lower`, color: MOSS_DARK, k: 0.025 });
    b.ell([0.37 * s, 0.47, -0.78], [0.055, 0.065, 0.075], { bone: `hind${side}Lower`, color: MOSS_DARK, k: 0.025 });
    b.ell([0.43 * s, 0.44, -0.87], [0.06, 0.06, 0.05], { bone: `hind${side}Lower`, color: MOSS_LIGHT, k: 0.025 });
    b.cone([0.43 * s, 0.52, -0.78], [0.43 * s, 0.28, -0.74], 0.09, 0.098, {
      bone: `hind${side}Paw`,
      color: COAT_DARK,
      k: 0.03,
    });
    b.ell([0.43 * s, 0.14, -0.69], [0.14, 0.16, 0.17], { bone: `hind${side}Paw`, color: HOOF, k: 0.03 });
  }

  // Short tail
  b.ell([0, 2.92, -1.26], [0.17, 0.22, 0.15], { bone: 'tail1', color: COAT, k: 0.05 });
  b.ell([0, 3.1, -1.4], [0.16, 0.2, 0.14], { bone: 'tail2', color: COAT, k: 0.05 });
  b.cone([0, 3.18, -1.42], [0, 3.4, -1.48], 0.13, 0.06, { bone: 'tail3', color: COAT, k: 0.045 });
  b.pEll([0, 3.24, -1.44], [0.15, 0.2, 0.13], CREAM, { edge: 0.02 });

  return {
    parts: b.parts,
    paints: b.paints,
    bones,
    weightSigma: 0.13,
    height: 4.6,
    radius: 1.4,
    bakeCell: 0.07,
    colorEdge: 0.024,
  };
}

// ---------------------------------------------------------------------------
// Driftshell
// ---------------------------------------------------------------------------

function driftshellDef(): SculptDef {
  const bones: BoneDef[] = [];
  const b = makeBuilder(bones);
  const SKIN = 0x2cb9b8;
  const SKIN_LIGHT = 0x62d4cc;
  const SPOT = 0x1a8798;
  const BELLY = 0xf5e1bc;
  const SHELL = 0x4f3120;
  const RIM = 0xead2a2;
  const NAIL = 0xfff6e4;
  const PINK = 0x7a2440;

  b.bone('root', null, [0, 0, 0]);
  b.bone('hips', 'root', [0, 0.44, -0.1]);
  b.bone('spine', 'hips', [0, 0.48, -0.02]);
  b.bone('chest', 'spine', [0, 0.5, 0.1]);
  b.bone('neck', 'chest', [0, 0.58, 0.22]);
  b.bone('head', 'neck', [0, 0.76, 0.3]);
  b.bone('jaw', 'head', [0, 0.66, 0.44]);
  for (const s of [1, -1]) {
    const side = s > 0 ? 'L' : 'R';
    b.bone(`fore${side}Upper`, 'chest', [0.27 * s, 0.42, 0.14]);
    b.bone(`fore${side}Lower`, `fore${side}Upper`, [0.39 * s, 0.27, 0.19]);
    b.bone(`fore${side}Paw`, `fore${side}Lower`, [0.45 * s, 0.1, 0.24]);
    b.bone(`hind${side}Upper`, 'hips', [0.24 * s, 0.36, -0.18]);
    b.bone(`hind${side}Lower`, `hind${side}Upper`, [0.29 * s, 0.21, -0.22]);
    b.bone(`hind${side}Paw`, `hind${side}Lower`, [0.31 * s, 0.08, -0.22]);
  }
  b.bone('tail1', 'hips', [0, 0.42, -0.48]);
  b.bone('tail2', 'tail1', [0, 0.38, -0.6]);

  // Torso under the shell
  b.ell([0, 0.44, -0.06], [0.34, 0.28, 0.42], { bone: 'hips', color: SKIN, k: 0.08 });
  b.ell([0, 0.48, 0.08], [0.32, 0.27, 0.3], { bone: 'chest', color: SKIN, k: 0.08 });
  b.ell([0, 0.37, 0.13], [0.22, 0.15, 0.24], { bone: 'spine', color: BELLY, k: 0.035 });
  b.ell([0, 0.57, 0.2], [0.24, 0.21, 0.22], { bone: 'neck', color: SKIN, k: 0.07 });
  b.ell([0, 0.46, -0.13], [0.465, 0.3, 0.49], { bone: 'spine', color: SKIN, k: 0.05 });

  // Head
  b.ell([0, 0.77, 0.31], [0.335, 0.3, 0.3], { bone: 'head', color: SKIN, k: 0.08 });
  b.ell([0.21, 0.69, 0.34], [0.15, 0.13, 0.15], { bone: 'head', color: SKIN, k: 0.06 });
  b.ell([-0.21, 0.69, 0.34], [0.15, 0.13, 0.15], { bone: 'head', color: SKIN, k: 0.06 });
  b.ell([0, 0.69, 0.47], [0.18, 0.11, 0.14], { bone: 'head', color: SKIN_LIGHT, k: 0.045 });
  b.ell([0, 0.735, 0.44], [0.1, 0.06, 0.1], { bone: 'head', color: SKIN, k: 0.03 });

  // Domed shell: dark seams under the hex plates
  b.ell([0, 0.7, 0.06], [0.44, 0.39, 0.32], { bone: 'chest', color: SHELL, k: 0.09 });
  b.ell([0, 0.7, -0.16], [0.48, 0.42, 0.38], { bone: 'spine', color: SHELL, k: 0.1 });
  b.ell([0, 0.68, -0.37], [0.43, 0.36, 0.3], { bone: 'hips', color: SHELL, k: 0.09 });

  // Cream scalloped shell rim
  b.torus(0.455, 0.055, [0, 0.58, -0.16], { bone: 'spine', color: RIM, k: 0.025, scale: [1, 1, 1.085] });
  const scallops = 18;
  for (let i = 0; i < scallops; i++) {
    const a = (i / scallops) * Math.PI * 2;
    const x = Math.sin(a) * 0.455;
    const z = -0.16 + Math.cos(a) * 0.494;
    if (Math.abs(x) < 0.09 && z > 0.05) continue;
    const bone = z > 0.04 ? 'chest' : z < -0.36 ? 'hips' : 'spine';
    b.ell([x, 0.58, z], [0.085, 0.062, 0.082], { bone, color: RIM, k: 0.022 });
  }

  // Chunky flipper feet with cream nails
  for (const s of [1, -1]) {
    const side = s > 0 ? 'L' : 'R';
    b.ell([0.28 * s, 0.4, 0.13], [0.118, 0.13, 0.15], { bone: `fore${side}Upper`, color: SKIN, k: 0.06 });
    b.cone([0.29 * s, 0.4, 0.14], [0.42 * s, 0.2, 0.2], 0.125, 0.105, {
      bone: `fore${side}Lower`,
      color: SKIN,
      k: 0.05,
    });
    b.ell([0.47 * s, 0.072, 0.24], [0.158, 0.068, 0.195], { bone: `fore${side}Paw`, color: SKIN, k: 0.045 });
    for (const [dx, dz] of [
      [-0.085, 0.1],
      [0, 0.145],
      [0.085, 0.1],
    ] as [number, number][]) {
      b.ell([(0.47 + dx) * s, 0.055, 0.24 + dz], [0.05, 0.046, 0.058], {
        bone: `fore${side}Paw`,
        color: NAIL,
        k: 0.016,
      });
    }
    b.ell([0.24 * s, 0.35, -0.17], [0.105, 0.12, 0.145], { bone: `hind${side}Upper`, color: SKIN, k: 0.055 });
    b.cone([0.24 * s, 0.35, -0.17], [0.3 * s, 0.19, -0.24], 0.1, 0.085, {
      bone: `hind${side}Lower`,
      color: SKIN,
      k: 0.04,
    });
    b.ell([0.32 * s, 0.068, -0.25], [0.135, 0.065, 0.175], { bone: `hind${side}Paw`, color: SKIN, k: 0.04 });
    for (const dx of [-0.06, 0.06]) {
      b.ell([(0.32 + dx) * s, 0.05, -0.385], [0.045, 0.044, 0.055], {
        bone: `hind${side}Paw`,
        color: NAIL,
        k: 0.015,
      });
    }
  }

  // Lower jaw and mouth interior
  b.ell([0, 0.66, 0.45], [0.14, 0.045, 0.115], { bone: 'jaw', color: SKIN_LIGHT, k: 0.025 });
  b.ell([0, 0.668, 0.46], [0.105, 0.05, 0.09], { bone: 'jaw', color: PINK, k: 0.008 });

  // Tiny tail
  b.ell([0, 0.41, -0.5], [0.075, 0.07, 0.11], { bone: 'tail1', color: SKIN, k: 0.04 });
  b.cone([0, 0.4, -0.55], [0, 0.35, -0.69], 0.065, 0.02, { bone: 'tail2', color: SKIN, k: 0.035 });

  // Darker turquoise spots on head and flippers
  const spots: [number, number, number, number][] = [
    [0, 1.045, 0.36, 0.06],
    [0.105, 1.025, 0.38, 0.055],
    [-0.105, 1.025, 0.38, 0.05],
    [0.19, 0.97, 0.34, 0.045],
    [-0.19, 0.97, 0.34, 0.045],
    [0.06, 1.04, 0.25, 0.045],
    [-0.075, 1.03, 0.24, 0.04],
    [0.31, 0.92, 0.38, 0.032],
    [-0.31, 0.92, 0.38, 0.032],
    [0.33, 0.32, 0.24, 0.04],
    [0.42, 0.2, 0.28, 0.035],
    [0.3, 0.26, -0.26, 0.03],
  ];
  for (const [x, y, z, r] of spots) b.pEll([x, y, z], [r * 1.35, r * 1.05, r * 1.25], SPOT, { edge: 0.014 });

  return {
    parts: b.parts,
    paints: b.paints,
    bones,
    weightSigma: 0.057,
    height: 1.15,
    radius: 0.56,
    bakeCell: 0.033,
    colorEdge: 0.015,
  };
}

// ---------------------------------------------------------------------------
// Geodig
// ---------------------------------------------------------------------------

function geodigDef(): SculptDef {
  const bones: BoneDef[] = [];
  const b = makeBuilder(bones);
  const SLATE = 0x507197;
  const SLATE_LIGHT = 0x6385a8;
  const SLATE_DARK = 0x3c5575;
  const PINK = 0xf28aa8;
  const PINK_DEEP = 0xf078a4;
  const PINK_LIGHT = 0xffc0d4;
  const CLAW = 0xfff0e2;
  const EAR_IN = 0xf4b4c0;
  const MOUTH = 0x7a2440;

  b.bone('root', null, [0, 0, 0]);
  b.bone('hips', 'root', [0, 0.58, 0]);
  b.bone('spine', 'hips', [0, 0.85, 0.02]);
  b.bone('chest', 'spine', [0, 1.12, 0.03]);
  b.bone('neck', 'chest', [0, 1.27, 0.06]);
  b.bone('head', 'neck', [0, 1.38, 0.1]);
  b.bone('jaw', 'head', [0, 1.25, 0.28]);
  b.bone('earL1', 'head', [0.26, 1.6, 0.03]);
  b.bone('earL2', 'earL1', [0.3, 1.72, 0.01]);
  b.bone('earR1', 'head', [-0.26, 1.6, 0.03]);
  b.bone('earR2', 'earR1', [-0.3, 1.72, 0.01]);
  for (const s of [1, -1]) {
    const side = s > 0 ? 'L' : 'R';
    b.bone(`fore${side}Upper`, 'chest', [0.36 * s, 1.15, 0.04]);
    b.bone(`fore${side}Lower`, `fore${side}Upper`, [0.46 * s, 0.9, 0.09]);
    b.bone(`fore${side}Paw`, `fore${side}Lower`, [0.45 * s, 0.64, 0.16]);
    b.bone(`hind${side}Upper`, 'hips', [0.22 * s, 0.55, 0]);
    b.bone(`hind${side}Lower`, `hind${side}Upper`, [0.24 * s, 0.28, 0.02]);
    b.bone(`hind${side}Paw`, `hind${side}Lower`, [0.26 * s, 0.08, 0.1]);
  }
  b.bone('tail1', 'hips', [0, 0.52, -0.3]);
  b.bone('tail2', 'tail1', [0, 0.42, -0.5]);
  b.bone('tail3', 'tail2', [0, 0.33, -0.67]);

  // Plump pear body
  b.ell([0, 0.58, 0], [0.38, 0.34, 0.36], { bone: 'hips', color: SLATE, k: 0.08 });
  b.ell([0, 0.92, 0.02], [0.43, 0.42, 0.39], { bone: 'spine', color: SLATE, k: 0.1 });
  b.ell([0, 1.2, 0.04], [0.35, 0.3, 0.32], { bone: 'chest', color: SLATE, k: 0.08 });
  b.ell([0, 1.28, 0.06], [0.26, 0.22, 0.24], { bone: 'neck', color: SLATE, k: 0.07 });
  b.pEll([0, 0.82, 0.38], [0.23, 0.27, 0.09], SLATE_LIGHT, { edge: 0.035 });

  // Head
  b.ell([0, 1.4, 0.1], [0.33, 0.31, 0.31], { bone: 'head', color: SLATE, k: 0.08 });
  b.ell([0.2, 1.31, 0.16], [0.15, 0.14, 0.15], { bone: 'head', color: SLATE, k: 0.06 });
  b.ell([-0.2, 1.31, 0.16], [0.15, 0.14, 0.15], { bone: 'head', color: SLATE, k: 0.06 });
  b.ell([0, 1.27, 0.32], [0.17, 0.125, 0.13], { bone: 'head', color: SLATE, k: 0.045 });
  b.pEll([0, 1.25, 0.42], [0.14, 0.1, 0.065], SLATE_LIGHT, { edge: 0.03 });

  // Star nose
  b.ell([0, 1.31, 0.45], [0.048, 0.048, 0.042], { bone: 'head', color: PINK, k: 0.015 });
  for (let k = 0; k < 5; k++) {
    const a = Math.PI / 2 + (k * Math.PI * 2) / 5;
    const px = Math.cos(a) * 0.098;
    const py = Math.sin(a) * 0.098;
    b.ell([px, 1.31 + py, 0.438], [0.033, 0.072, 0.038], {
      bone: 'head',
      color: PINK_DEEP,
      k: 0.013,
      rot: qFromAxis('z', a - Math.PI / 2),
    });
  }
  b.pEll([0, 1.31, 0.498], [0.028, 0.028, 0.03], PINK_LIGHT, { edge: 0.012 });

  // Round pink-lined ears
  for (const s of [1, -1]) {
    const side = s > 0 ? 'L' : 'R';
    const rot = qE(0, 0.22 * s, -0.1 * s);
    b.ell([0.275 * s, 1.61, 0.03], [0.138, 0.148, 0.068], { bone: `ear${side}1`, color: SLATE, k: 0.045, rot });
    b.ell([0.3 * s, 1.72, 0.02], [0.092, 0.098, 0.06], { bone: `ear${side}2`, color: SLATE, k: 0.04 });
    b.pEll([0.272 * s, 1.63, 0.09], [0.1, 0.11, 0.043], EAR_IN, { edge: 0.015, rot });
  }

  // Arms, pink paws and big digging claws
  for (const s of [1, -1]) {
    const side = s > 0 ? 'L' : 'R';
    b.ell([0.35 * s, 1.14, 0.04], [0.14, 0.15, 0.15], { bone: `fore${side}Upper`, color: SLATE, k: 0.06 });
    b.cone([0.35 * s, 1.14, 0.04], [0.4 * s, 1.02, 0.06], 0.125, 0.11, {
      bone: `fore${side}Upper`,
      color: SLATE,
      k: 0.05,
    });
    b.cone([0.4 * s, 1.02, 0.06], [0.46 * s, 0.82, 0.12], 0.105, 0.095, {
      bone: `fore${side}Lower`,
      color: SLATE,
      k: 0.045,
    });
    b.ell([0.46 * s, 0.66, 0.16], [0.115, 0.1, 0.12], { bone: `fore${side}Paw`, color: PINK, k: 0.04 });
    for (const dx of [-0.075, 0, 0.075]) {
      b.cone([(0.46 + dx) * s, 0.64, 0.22], [(0.46 + dx * 1.25) * s, 0.455, 0.305], 0.047, 0.016, {
        bone: `fore${side}Paw`,
        color: CLAW,
        k: 0.018,
      });
    }
  }

  // Hind legs and big feet
  for (const s of [1, -1]) {
    const side = s > 0 ? 'L' : 'R';
    b.ell([0.23 * s, 0.5, -0.02], [0.18, 0.26, 0.23], { bone: `hind${side}Upper`, color: SLATE, k: 0.06 });
    b.cone([0.24 * s, 0.32, 0.02], [0.26 * s, 0.11, 0.07], 0.125, 0.105, {
      bone: `hind${side}Lower`,
      color: SLATE,
      k: 0.045,
    });
    b.ell([0.27 * s, 0.07, 0.13], [0.135, 0.07, 0.2], { bone: `hind${side}Paw`, color: PINK, k: 0.04 });
    for (const dx of [-0.075, 0, 0.075]) {
      b.ell([(0.27 + dx) * s, 0.055, 0.31], [0.04, 0.045, 0.06], { bone: `hind${side}Paw`, color: CLAW, k: 0.018 });
    }
  }

  // Lower jaw and mouth interior
  b.ell([0, 1.2, 0.32], [0.12, 0.055, 0.11], { bone: 'jaw', color: SLATE, k: 0.025 });
  b.ell([0, 1.22, 0.335], [0.095, 0.05, 0.09], { bone: 'jaw', color: MOUTH, k: 0.008 });

  // Thick short tail
  b.ell([0, 0.5, -0.34], [0.13, 0.13, 0.15], { bone: 'tail1', color: SLATE, k: 0.055 });
  b.ell([0, 0.42, -0.52], [0.11, 0.105, 0.15], { bone: 'tail2', color: SLATE, k: 0.05 });
  b.cone([0, 0.38, -0.58], [0, 0.31, -0.72], 0.085, 0.03, { bone: 'tail3', color: SLATE, k: 0.04 });

  // Subtle darker spots
  const spots: [number, number, number, number][] = [
    [0.27, 1.06, 0.08, 0.035],
    [-0.27, 1.06, 0.08, 0.035],
    [0.3, 0.8, -0.02, 0.032],
    [-0.3, 0.8, -0.02, 0.032],
    [0.5, 0.32, -0.18, 0.03],
    [-0.5, 0.32, -0.18, 0.03],
  ];
  for (const [x, y, z, r] of spots) b.pEll([x, y, z], [r, r, r], SLATE_DARK, { edge: 0.014 });

  return {
    parts: b.parts,
    paints: b.paints,
    bones,
    weightSigma: 0.075,
    height: 1.86,
    radius: 0.68,
    bakeCell: 0.037,
    colorEdge: 0.016,
  };
}

// ---------------------------------------------------------------------------
// Pingwing
// ---------------------------------------------------------------------------

function pingwingDef(): SculptDef {
  const bones: BoneDef[] = [];
  const b = makeBuilder(bones);
  const NAVY = 0x2e3b66;
  const NAVY_LIGHT = 0x3f4f80;
  const CREAM = 0xffe9b8;
  const INNER_EAR = 0x12384f;
  const WING = 0x9bc4f0;
  const WING_LIGHT = 0xc2e0ff;
  const ARM = 0x4d75b8;
  const FANG = 0xffffff;
  const MOUTH = 0x8f2f52;

  b.bone('root', null, [0, 0, 0]);
  b.bone('hips', 'root', [0, 0.42, 0]);
  b.bone('spine', 'hips', [0, 0.55, 0.01]);
  b.bone('chest', 'spine', [0, 0.67, 0.02]);
  b.bone('neck', 'chest', [0, 0.78, 0.03]);
  b.bone('head', 'neck', [0, 0.84, 0.05]);
  b.bone('jaw', 'head', [0, 0.72, 0.19]);
  b.bone('earL1', 'head', [0.24, 1.0, 0.01]);
  b.bone('earL2', 'earL1', [0.31, 1.14, 0.0]);
  b.bone('earR1', 'head', [-0.24, 1.0, 0.01]);
  b.bone('earR2', 'earR1', [-0.31, 1.14, 0.0]);
  for (const s of [1, -1]) {
    const side = s > 0 ? 'L' : 'R';
    b.bone(`wing${side}1`, 'chest', [0.2 * s, 0.68, 0.0]);
    b.bone(`wing${side}2`, `wing${side}1`, [0.43 * s, 0.8, -0.02]);
    b.bone(`fore${side}Upper`, 'chest', [0.19 * s, 0.6, 0.06]);
    b.bone(`fore${side}Lower`, `fore${side}Upper`, [0.25 * s, 0.51, 0.11]);
    b.bone(`fore${side}Paw`, `fore${side}Lower`, [0.26 * s, 0.44, 0.16]);
    b.bone(`hind${side}Upper`, 'hips', [0.12 * s, 0.37, 0.02]);
    b.bone(`hind${side}Lower`, `hind${side}Upper`, [0.13 * s, 0.22, 0.04]);
    b.bone(`hind${side}Paw`, `hind${side}Lower`, [0.15 * s, 0.09, 0.08]);
  }
  b.bone('tail1', 'hips', [0, 0.4, -0.16]);
  b.bone('tail2', 'tail1', [0.06, 0.35, -0.3]);
  b.bone('tail3', 'tail2', [0.15, 0.37, -0.4]);

  // Round body
  b.ell([0, 0.43, 0], [0.19, 0.185, 0.18], { bone: 'hips', color: NAVY, k: 0.07 });
  b.ell([0, 0.58, 0.02], [0.21, 0.205, 0.19], { bone: 'chest', color: NAVY, k: 0.08 });
  b.ell([0, 0.72, 0.03], [0.14, 0.11, 0.13], { bone: 'neck', color: NAVY, k: 0.06 });

  // Cream chest fluff
  b.ell([0, 0.58, 0.13], [0.155, 0.145, 0.095], { bone: 'chest', color: CREAM, k: 0.025 });
  b.cone([0, 0.59, 0.205], [0, 0.44, 0.195], 0.065, 0.02, { bone: 'chest', color: CREAM, k: 0.03 });
  b.cone([0.085, 0.62, 0.185], [0.135, 0.49, 0.175], 0.055, 0.02, { bone: 'chest', color: CREAM, k: 0.028 });
  b.cone([-0.085, 0.62, 0.185], [-0.135, 0.49, 0.175], 0.055, 0.02, { bone: 'chest', color: CREAM, k: 0.028 });
  b.cone([0.04, 0.53, 0.185], [0.065, 0.41, 0.16], 0.045, 0.015, { bone: 'spine', color: CREAM, k: 0.025 });
  b.cone([-0.04, 0.53, 0.185], [-0.065, 0.41, 0.16], 0.045, 0.015, { bone: 'spine', color: CREAM, k: 0.025 });

  // Head
  b.ell([0, 0.84, 0.05], [0.245, 0.225, 0.225], { bone: 'head', color: NAVY, k: 0.07 });
  b.ell([0.145, 0.76, 0.09], [0.11, 0.095, 0.105], { bone: 'head', color: NAVY, k: 0.05 });
  b.ell([-0.145, 0.76, 0.09], [0.11, 0.095, 0.105], { bone: 'head', color: NAVY, k: 0.05 });
  b.ell([0, 0.75, 0.2], [0.095, 0.07, 0.08], { bone: 'head', color: NAVY, k: 0.032 });
  b.cone([0.2, 0.76, 0.07], [0.315, 0.71, -0.01], 0.055, 0.013, { bone: 'head', color: NAVY, k: 0.03 });
  b.cone([-0.2, 0.76, 0.07], [-0.315, 0.71, -0.01], 0.055, 0.013, { bone: 'head', color: NAVY, k: 0.03 });
  // Forehead tuft
  b.bent([0, 1.0, 0.06], [0.02, 1.1, 0.1], [0.05, 1.14, 0.02], 0.06, 0.022, { bone: 'head', color: NAVY, k: 0.035 });
  b.bent([-0.04, 0.99, 0.05], [-0.06, 1.07, 0.08], [-0.05, 1.11, 0.01], 0.05, 0.018, {
    bone: 'head',
    color: NAVY,
    k: 0.03,
  });
  b.bent([0.06, 0.98, 0.04], [0.1, 1.05, 0.05], [0.12, 1.09, -0.01], 0.045, 0.016, {
    bone: 'head',
    color: NAVY_LIGHT,
    k: 0.03,
  });

  // Enormous ears with dark teal inner face
  for (const s of [1, -1]) {
    const side = s > 0 ? 'L' : 'R';
    const rot = qE(-0.05, 0.28 * s, -0.3 * s);
    b.ell([0.245 * s, 1.01, 0.0], [0.145, 0.225, 0.062], { bone: `ear${side}1`, color: NAVY, k: 0.05, rot });
    b.cone([0.34 * s, 1.14, -0.025], [0.41 * s, 1.33, -0.035], 0.08, 0.025, {
      bone: `ear${side}2`,
      color: NAVY,
      k: 0.04,
    });
    b.pEll([0.245 * s, 1.005, 0.055], [0.098, 0.172, 0.043], INNER_EAR, { edge: 0.015, rot });
  }

  // Pale-blue membrane wings on wing bones with dark blue arm and finger ribs
  for (const s of [1, -1]) {
    const side = s > 0 ? 'L' : 'R';
    b.ell([0.32 * s, 0.59, -0.025], [0.15, 0.185, 0.046], {
      bone: `wing${side}1`,
      color: WING,
      k: 0.03,
      rot: qFromAxis('z', -0.3 * s),
    });
    b.ell([0.56 * s, 0.6, -0.028], [0.19, 0.16, 0.045], {
      bone: `wing${side}2`,
      color: WING,
      k: 0.03,
      rot: qFromAxis('z', 0.2 * s),
    });
    b.ell([0.44 * s, 0.47, -0.025], [0.14, 0.135, 0.043], {
      bone: `wing${side}2`,
      color: WING_LIGHT,
      k: 0.028,
      rot: qFromAxis('z', -0.25 * s),
    });
    b.ell([0.65 * s, 0.5, -0.025], [0.12, 0.12, 0.042], { bone: `wing${side}2`, color: WING, k: 0.025 });
    b.cone([0.2 * s, 0.68, 0.015], [0.43 * s, 0.8, 0.005], 0.058, 0.045, {
      bone: `wing${side}1`,
      color: ARM,
      k: 0.025,
    });
    b.cone([0.43 * s, 0.8, 0.005], [0.74 * s, 0.7, 0.0], 0.045, 0.026, {
      bone: `wing${side}2`,
      color: ARM,
      k: 0.025,
    });
    b.cone([0.43 * s, 0.79, 0.005], [0.68 * s, 0.47, 0.0], 0.035, 0.02, { bone: `wing${side}2`, color: ARM, k: 0.02 });
    b.cone([0.43 * s, 0.79, 0.005], [0.48 * s, 0.42, 0.0], 0.032, 0.018, { bone: `wing${side}2`, color: ARM, k: 0.02 });
  }

  // Tiny arms and dangling legs
  for (const s of [1, -1]) {
    const side = s > 0 ? 'L' : 'R';
    b.cone([0.19 * s, 0.6, 0.06], [0.25 * s, 0.51, 0.11], 0.055, 0.045, {
      bone: `fore${side}Upper`,
      color: NAVY,
      k: 0.035,
    });
    b.cone([0.25 * s, 0.51, 0.11], [0.26 * s, 0.44, 0.16], 0.045, 0.04, {
      bone: `fore${side}Lower`,
      color: NAVY,
      k: 0.03,
    });
    b.ell([0.27 * s, 0.42, 0.175], [0.05, 0.048, 0.055], { bone: `fore${side}Paw`, color: NAVY, k: 0.025 });
    b.ell([0.27 * s, 0.4, 0.215], [0.025, 0.03, 0.025], { bone: `fore${side}Paw`, color: CREAM, k: 0.012 });
    b.cone([0.12 * s, 0.37, 0.02], [0.13 * s, 0.22, 0.04], 0.065, 0.05, {
      bone: `hind${side}Upper`,
      color: NAVY,
      k: 0.04,
    });
    b.cone([0.13 * s, 0.22, 0.04], [0.15 * s, 0.09, 0.08], 0.05, 0.042, {
      bone: `hind${side}Lower`,
      color: NAVY,
      k: 0.03,
    });
    b.ell([0.15 * s, 0.07, 0.1], [0.07, 0.055, 0.1], { bone: `hind${side}Paw`, color: NAVY, k: 0.028 });
    for (const dx of [-0.03, 0.03]) {
      b.ell([(0.15 + dx) * s, 0.05, 0.17], [0.025, 0.025, 0.03], { bone: `hind${side}Paw`, color: CREAM, k: 0.012 });
    }
  }

  // Lower jaw, mouth interior and small fang
  b.ell([0, 0.695, 0.19], [0.072, 0.03, 0.062], { bone: 'jaw', color: NAVY, k: 0.02 });
  b.ell([0, 0.71, 0.18], [0.062, 0.038, 0.04], { bone: 'jaw', color: MOUTH, k: 0.008 });
  b.cone([0.062, 0.7, 0.262], [0.068, 0.66, 0.282], 0.022, 0.008, { bone: 'head', color: FANG, k: 0.008 });

  // Short tail
  b.ell([0, 0.4, -0.18], [0.07, 0.07, 0.09], { bone: 'tail1', color: NAVY, k: 0.045 });
  b.ell([0.06, 0.34, -0.32], [0.055, 0.055, 0.09], { bone: 'tail2', color: NAVY, k: 0.04 });
  b.cone([0.13, 0.36, -0.37], [0.22, 0.42, -0.46], 0.05, 0.016, { bone: 'tail3', color: NAVY_LIGHT, k: 0.03 });

  return {
    parts: b.parts,
    paints: b.paints,
    bones,
    weightSigma: 0.06,
    height: 1.36,
    radius: 0.48,
    bakeCell: 0.032,
    colorEdge: 0.015,
  };
}

// ---------------------------------------------------------------------------
// Cave Warden
// ---------------------------------------------------------------------------

function caveWardenDef(): SculptDef {
  const bones: BoneDef[] = [];
  const b = makeBuilder(bones);
  const HIDE = 0x374b64;
  const HIDE_DARK = 0x27384d;
  const BELLY = 0x8aa0ae;
  const MUZZLE = 0x415773;
  const SHELL_A = 0x55677d;
  const SHELL_B = 0x435468;
  const SHELL_LIGHT = 0x6c8198;
  const SHELL_PLATE = 0x768ca4;
  const SHADOW = 0x17202d;
  const HORN = 0x9fb6cf;
  const HORN_DARK = 0x627a93;
  const IVORY = 0xf0e6d2;
  const CLAW = 0xc7d3df;
  const MOSS = 0x548c46;
  const MOSS_DARK = 0x3b6b38;
  const MOSS_LIGHT = 0x82b95a;
  const CLUB = 0x30435c;

  b.bone('root', null, [0, 0, 0]);
  b.bone('hips', 'root', [0, 2.02, -0.95]);
  b.bone('spine', 'hips', [0, 2.08, -0.05]);
  b.bone('chest', 'spine', [0, 2.12, 0.85]);
  b.bone('neck', 'chest', [0, 2.2, 1.65]);
  b.bone('head', 'neck', [0, 2.26, 2.22]);
  b.bone('jaw', 'head', [0, 1.96, 2.72]);
  for (const s of [1, -1]) {
    const side = s > 0 ? 'L' : 'R';
    b.bone(`fore${side}Upper`, 'chest', [1.12 * s, 1.78, 0.78]);
    b.bone(`fore${side}Lower`, `fore${side}Upper`, [1.22 * s, 0.98, 0.82]);
    b.bone(`fore${side}Paw`, `fore${side}Lower`, [1.24 * s, 0.3, 0.92]);
    b.bone(`hind${side}Upper`, 'hips', [1.16 * s, 1.68, -0.9]);
    b.bone(`hind${side}Lower`, `hind${side}Upper`, [1.24 * s, 0.96, -0.92]);
    b.bone(`hind${side}Paw`, `hind${side}Lower`, [1.24 * s, 0.3, -0.78]);
  }
  b.bone('tail1', 'hips', [0, 1.92, -1.55]);
  b.bone('tail2', 'tail1', [0, 1.72, -2.0]);
  b.bone('tail3', 'tail2', [0, 1.5, -2.42]);
  b.bone('tail4', 'tail3', [0, 1.3, -2.82]);
  b.bone('tail5', 'tail4', [0, 1.18, -3.22]);

  // Low, heavy barrel body and paler sagging belly
  b.ell([0, 2.06, 0.1], [1.42, 1.02, 1.55], { bone: 'spine', color: HIDE, k: 0.16 });
  b.ell([0, 2.06, 0.68], [1.36, 0.97, 1.12], { bone: 'chest', color: HIDE, k: 0.16 });
  b.ell([0, 2.02, -0.95], [1.36, 0.95, 1.08], { bone: 'hips', color: HIDE, k: 0.16 });
  b.ell([0, 1.58, 0.05], [1.14, 0.46, 1.42], { bone: 'spine', color: BELLY, k: 0.12 });
  b.ell([0, 1.75, 1.04], [0.66, 0.34, 0.52], { bone: 'chest', color: BELLY, k: 0.1 });
  for (const s of [1, -1]) {
    b.ell([0.98 * s, 2.14, 0.82], [0.55, 0.68, 0.72], { bone: 'chest', color: HIDE, k: 0.12 });
    b.ell([0.98 * s, 2.0, -0.88], [0.55, 0.66, 0.7], { bone: 'hips', color: HIDE, k: 0.12 });
  }

  // Short thick neck carrying the low wide head
  b.cone([0, 2.18, 1.35], [0, 2.2, 2.05], 0.72, 0.62, { bone: 'neck', color: HIDE, k: 0.12 });
  b.ell([0, 2.18, 1.68], [0.68, 0.6, 0.56], { bone: 'neck', color: HIDE, k: 0.12 });

  // Overlapping shell bands from shoulders to tail root, each with a scalloped rear lip
  for (let i = 0; i < WARDEN_BANDS.length; i++) {
    const band = WARDEN_BANDS[i];
    const bone = band.z > 0.5 ? 'chest' : band.z > -0.5 ? 'spine' : 'hips';
    const color = i % 2 === 0 ? SHELL_A : SHELL_B;
    const slices = 9;
    for (let k = 0; k < slices; k++) {
      const theta = -WARDEN_ARCH_THETA + (2 * WARDEN_ARCH_THETA * k) / (slices - 1);
      const p = wardenArch(band, theta);
      const rot = qFromAxis('z', -Math.atan2(p.nx, p.ny));
      b.ell([p.x, p.y, band.z], [0.34, WARDEN_BAND_THICK, WARDEN_BAND_HALF_Z], {
        bone,
        color,
        k: 0.035,
        rot,
      });
      // scalloped lip lifted over the next band behind
      b.ell([p.x + p.nx * 0.035, p.y + p.ny * 0.035, band.z - WARDEN_BAND_HALF_Z + 0.02], [0.23, 0.16, 0.17], {
        bone,
        color: SHELL_LIGHT,
        k: 0.028,
        rot,
      });
      if (i < WARDEN_BANDS.length - 1) {
        const next = WARDEN_BANDS[i + 1];
        const q = wardenArch(next, theta);
        const qrot = qFromAxis('z', -Math.atan2(q.nx, q.ny));
        b.pEll(
          [q.x + q.nx * (WARDEN_BAND_THICK - 0.02), q.y + q.ny * (WARDEN_BAND_THICK - 0.02), next.z + 0.03],
          [0.3, 0.15, 0.095],
          SHADOW,
          { edge: 0.03, rot: qrot }
        );
      }
    }
  }

  // Moss patches and hanging tufts on the shoulders
  for (const s of [1, -1]) {
    b.pEll([1.15 * s, 2.5, 1.04], [0.34, 0.3, 0.37], MOSS, { edge: 0.055 });
    b.pEll([1.32 * s, 2.35, 0.88], [0.26, 0.22, 0.28], MOSS, { edge: 0.05 });
    b.ell([1.2 * s, 2.55, 1.22], [0.36, 0.14, 0.3], { bone: 'chest', color: MOSS, k: 0.07 });
    b.ell([1.3 * s, 2.42, 0.95], [0.26, 0.16, 0.24], { bone: 'chest', color: MOSS_DARK, k: 0.05 });
    b.ell([1.02 * s, 2.62, 1.32], [0.22, 0.1, 0.18], { bone: 'chest', color: MOSS_LIGHT, k: 0.05 });
    b.bent([1.34 * s, 2.28, 1.05], [1.45 * s, 2.05, 1.08], [1.42 * s, 1.85, 1.1], 0.075, 0.035, {
      bone: 'chest',
      color: MOSS,
      k: 0.04,
    });
    b.bent([1.16 * s, 2.25, 1.22], [1.2 * s, 2.0, 1.28], [1.14 * s, 1.78, 1.32], 0.07, 0.03, {
      bone: 'chest',
      color: MOSS_DARK,
      k: 0.04,
    });
  }

  // Short tree-trunk legs set wide, huge blunt claws
  for (const s of [1, -1]) {
    const side = s > 0 ? 'L' : 'R';
    b.ell([1.05 * s, 1.78, 0.78], [0.5, 0.62, 0.56], { bone: `fore${side}Upper`, color: HIDE, k: 0.1 });
    b.cone([1.14 * s, 1.75, 0.78], [1.22 * s, 0.95, 0.83], 0.42, 0.36, {
      bone: `fore${side}Upper`,
      color: HIDE,
      k: 0.08,
    });
    b.ell([1.22 * s, 0.96, 0.82], [0.375, 0.4, 0.4], { bone: `fore${side}Lower`, color: HIDE, k: 0.06 });
    b.cone([1.22 * s, 0.92, 0.82], [1.24 * s, 0.32, 0.86], 0.36, 0.4, {
      bone: `fore${side}Lower`,
      color: HIDE,
      k: 0.06,
    });
    b.pEll([1.24 * s, 0.52, 0.86], [0.39, 0.16, 0.4], HIDE_DARK, { edge: 0.04 });
    b.ell([1.24 * s, 0.25, 0.92], [0.46, 0.25, 0.54], { bone: `fore${side}Paw`, color: HIDE_DARK, k: 0.07 });
    for (const dx of [-0.26, 0, 0.26]) {
      b.cone([(1.24 + dx) * s, 0.21, 1.2], [(1.24 + dx * 1.25) * s, 0.11, 1.6], 0.14, 0.075, {
        bone: `fore${side}Paw`,
        color: CLAW,
        k: 0.04,
      });
    }

    b.ell([1.12 * s, 1.68, -0.9], [0.5, 0.6, 0.56], { bone: `hind${side}Upper`, color: HIDE, k: 0.1 });
    b.cone([1.18 * s, 1.65, -0.9], [1.24 * s, 0.95, -0.92], 0.43, 0.37, {
      bone: `hind${side}Upper`,
      color: HIDE,
      k: 0.08,
    });
    b.ell([1.24 * s, 0.94, -0.92], [0.385, 0.4, 0.4], { bone: `hind${side}Lower`, color: HIDE, k: 0.06 });
    b.cone([1.24 * s, 0.9, -0.92], [1.24 * s, 0.32, -0.82], 0.37, 0.41, {
      bone: `hind${side}Lower`,
      color: HIDE,
      k: 0.06,
    });
    b.pEll([1.24 * s, 0.52, -0.84], [0.4, 0.16, 0.4], HIDE_DARK, { edge: 0.04 });
    b.ell([1.24 * s, 0.25, -0.72], [0.46, 0.25, 0.54], { bone: `hind${side}Paw`, color: HIDE_DARK, k: 0.07 });
    for (const dx of [-0.26, 0, 0.26]) {
      b.cone([(1.24 + dx) * s, 0.21, -0.44], [(1.24 + dx * 1.25) * s, 0.11, -0.04], 0.14, 0.075, {
        bone: `hind${side}Paw`,
        color: CLAW,
        k: 0.04,
      });
    }
  }

  // Thick segmented tail ending in a heavy crystal club base
  b.ell([0, 1.9, -1.62], [0.5, 0.45, 0.45], { bone: 'tail1', color: HIDE, k: 0.07 });
  b.ell([0, 1.7, -2.02], [0.42, 0.4, 0.44], { bone: 'tail2', color: HIDE_DARK, k: 0.06 });
  b.ell([0, 1.48, -2.43], [0.37, 0.35, 0.4], { bone: 'tail3', color: HIDE, k: 0.06 });
  b.ell([0, 1.3, -2.82], [0.36, 0.34, 0.38], { bone: 'tail4', color: HIDE_DARK, k: 0.06 });
  b.ell([0, 1.18, -3.22], [0.5, 0.46, 0.5], { bone: 'tail5', color: CLUB, k: 0.07 });
  b.ell([0, 2.24, -1.68], [0.34, 0.14, 0.32], { bone: 'tail1', color: SHELL_B, k: 0.05 });
  b.ell([0, 2.0, -2.04], [0.31, 0.13, 0.3], { bone: 'tail2', color: SHELL_A, k: 0.05 });
  b.ell([0, 1.78, -2.44], [0.28, 0.12, 0.28], { bone: 'tail3', color: SHELL_B, k: 0.05 });
  b.ell([0, 1.58, -2.83], [0.27, 0.11, 0.27], { bone: 'tail4', color: SHELL_A, k: 0.05 });
  for (const [z, y, rx] of [
    [-1.82, 1.8, 0.43],
    [-2.22, 1.59, 0.37],
    [-2.62, 1.39, 0.34],
    [-3.0, 1.24, 0.38],
  ] as [number, number, number][]) {
    b.pEll([0, y, z], [rx, 0.4, 0.07], SHADOW, { edge: 0.035 });
  }

  // Low wide head with heavy brow, broad muzzle
  b.ell([0, 2.24, 2.3], [0.68, 0.56, 0.62], { bone: 'head', color: HIDE, k: 0.1 });
  for (const s of [1, -1]) {
    b.ell([0.4 * s, 2.04, 2.5], [0.32, 0.29, 0.36], { bone: 'head', color: HIDE, k: 0.08 });
  }
  b.ell([0, 2.02, 2.78], [0.44, 0.31, 0.4], { bone: 'head', color: MUZZLE, k: 0.09 });
  b.ell([0, 2.22, 2.68], [0.26, 0.2, 0.32], { bone: 'head', color: HIDE, k: 0.08 });
  b.ell([0, 2.08, 3.02], [0.26, 0.17, 0.16], { bone: 'head', color: MUZZLE, k: 0.05 });
  b.ell([0, 1.92, 2.65], [0.34, 0.14, 0.34], { bone: 'jaw', color: HIDE, k: 0.045 });
  b.ell([0, 1.9, 2.86], [0.24, 0.12, 0.18], { bone: 'jaw', color: HIDE, k: 0.035 });

  // Heavy brow ledges over the deep-set eyes
  for (const s of [1, -1]) {
    b.ell([0.32 * s, 2.51, 2.6], [0.38, 0.17, 0.26], {
      bone: 'head',
      color: SHELL_B,
      k: 0.055,
      rot: qFromAxis('z', 0.1 * s),
    });
    b.pEll([0.32 * s, 2.58, 2.74], [0.3, 0.075, 0.085], SHADOW, { edge: 0.025, rot: qFromAxis('z', 0.1 * s) });
    b.pEll([0.32 * s, 2.35, 2.77], [0.15, 0.115, 0.13], 0x14202e, { edge: 0.028 });
  }

  // Silver forehead shield plate and a ridge along its crown
  b.ell([0, 2.68, 2.46], [0.42, 0.2, 0.34], { bone: 'head', color: SHELL_PLATE, k: 0.055 });
  b.ell([0, 2.56, 2.7], [0.44, 0.12, 0.1], { bone: 'head', color: SHELL_LIGHT, k: 0.035 });
  b.ell([0, 2.8, 2.48], [0.16, 0.12, 0.3], { bone: 'head', color: SHELL_LIGHT, k: 0.04 });

  // Two thick silver horns sweeping outwards and forwards
  for (const s of [1, -1]) {
    const nodes: [Vec3, number][] = [
      [[0.38 * s, 2.58, 2.42], 0.2],
      [[0.62 * s, 2.74, 2.62], 0.17],
      [[0.9 * s, 2.94, 2.8], 0.14],
      [[1.16 * s, 3.16, 3.0], 0.1],
      [[1.36 * s, 3.36, 3.22], 0.038],
    ];
    for (let k = 0; k < nodes.length - 1; k++) {
      b.cone(nodes[k][0], nodes[k + 1][0], nodes[k][1], nodes[k + 1][1], {
        bone: 'head',
        color: HORN,
        k: 0.045,
      });
    }
    b.pEll([0.5 * s, 2.65, 2.5], [0.14, 0.16, 0.16], HORN_DARK, { edge: 0.025 });
    b.pEll([0.78 * s, 2.85, 2.71], [0.11, 0.14, 0.14], HORN_DARK, { edge: 0.025 });
    b.pEll([1.03 * s, 3.05, 2.9], [0.085, 0.11, 0.11], HORN_DARK, { edge: 0.02 });
  }

  // Short upward tusks
  for (const s of [1, -1]) {
    b.bent([0.4 * s, 1.94, 2.84], [0.46 * s, 2.08, 2.94], [0.5 * s, 2.24, 2.98], 0.082, 0.024, {
      bone: 'jaw',
      color: IVORY,
      k: 0.025,
    });
  }

  // Tuft of moss beard hanging from the chin
  b.ell([0, 1.84, 2.82], [0.26, 0.12, 0.16], { bone: 'jaw', color: MOSS, k: 0.05 });
  b.bent([0, 1.84, 2.86], [0, 1.7, 2.92], [0.02, 1.5, 2.94], 0.11, 0.035, {
    bone: 'jaw',
    color: MOSS,
    k: 0.035,
  });
  for (const s of [1, -1]) {
    b.bent([0.12 * s, 1.85, 2.82], [0.17 * s, 1.72, 2.86], [0.2 * s, 1.56, 2.88], 0.085, 0.03, {
      bone: 'jaw',
      color: MOSS_DARK,
      k: 0.03,
    });
    b.bent([0.22 * s, 1.86, 2.76], [0.3 * s, 1.74, 2.8], [0.32 * s, 1.62, 2.82], 0.07, 0.028, {
      bone: 'jaw',
      color: MOSS_LIGHT,
      k: 0.03,
    });
  }

  return {
    parts: b.parts,
    paints: b.paints,
    bones,
    weightSigma: 0.16,
    height: 4.2,
    radius: 2.1,
    bakeCell: 0.09,
    colorEdge: 0.026,
  };
}

// ---------------------------------------------------------------------------
// Foxfire
// ---------------------------------------------------------------------------

function foxfireDef(): SculptDef {
  const bones: BoneDef[] = [];
  const b = makeBuilder(bones);
  const CHAR = 0x424863;
  const CHAR_DARK = 0x30354c;
  const CHAR_LIGHT = 0x596082;
  const FLUFF = 0x9aa1c0;
  const CHEEK = 0x868eb0;
  const RED = 0xd63032;
  const RED_DARK = 0x9a1f26;
  const PAW = 0xb3262a;
  const INNER_EAR = 0x8f2230;
  const INNER_DEEP = 0x6b1522;
  const MOUTH = 0x7a2440;

  b.bone('root', null, [0, 0, 0]);
  b.bone('hips', 'root', [0, 0.58, -0.08]);
  b.bone('spine', 'hips', [0, 0.67, 0.02]);
  b.bone('chest', 'spine', [0, 0.77, 0.08]);
  b.bone('neck', 'chest', [0, 0.89, 0.13]);
  b.bone('head', 'neck', [0, 1.02, 0.12]);
  b.bone('jaw', 'head', [0, 0.92, 0.34]);
  b.bone('earL1', 'head', [0.21, 1.27, 0.1]);
  b.bone('earL2', 'earL1', [0.295, 1.5, 0.09]);
  b.bone('earR1', 'head', [-0.21, 1.27, 0.1]);
  b.bone('earR2', 'earR1', [-0.295, 1.5, 0.09]);
  for (const s of [1, -1]) {
    const side = s > 0 ? 'L' : 'R';
    b.bone(`fore${side}Upper`, 'chest', [0.15 * s, 0.58, 0.22]);
    b.bone(`fore${side}Lower`, `fore${side}Upper`, [0.155 * s, 0.36, 0.24]);
    b.bone(`fore${side}Paw`, `fore${side}Lower`, [0.16 * s, 0.1, 0.27]);
    b.bone(`hind${side}Upper`, 'hips', [0.18 * s, 0.57, -0.12]);
    b.bone(`hind${side}Lower`, `hind${side}Upper`, [0.19 * s, 0.34, -0.06]);
    b.bone(`hind${side}Paw`, `hind${side}Lower`, [0.19 * s, 0.09, 0.02]);
  }
  b.bone('tail1', 'hips', [0, 0.62, -0.2]);
  b.bone('tail2', 'tail1', [0.12, 0.7, -0.42]);
  b.bone('tail3', 'tail2', [0.28, 0.84, -0.58]);
  b.bone('tail4', 'tail3', [0.43, 1.02, -0.57]);
  b.bone('tail5', 'tail4', [0.5, 1.24, -0.44]);

  // Slim torso in readable blue-charcoal with lighter chest fluff
  b.ell([0, 0.6, -0.08], [0.2, 0.18, 0.23], { bone: 'hips', color: CHAR, k: 0.06 });
  b.ell([0, 0.7, 0.02], [0.205, 0.19, 0.235], { bone: 'spine', color: CHAR, k: 0.07 });
  b.ell([0, 0.79, 0.08], [0.205, 0.185, 0.215], { bone: 'chest', color: CHAR, k: 0.07 });
  b.ell([0, 0.9, 0.13], [0.155, 0.15, 0.16], { bone: 'neck', color: CHAR, k: 0.06 });
  // fluffy lighter chest ruff
  b.ell([0, 0.765, 0.21], [0.155, 0.13, 0.11], { bone: 'chest', color: FLUFF, k: 0.045 });
  b.cone([0, 0.75, 0.28], [0, 0.59, 0.3], 0.095, 0.03, { bone: 'chest', color: FLUFF, k: 0.035 });
  b.cone([0.1, 0.77, 0.26], [0.16, 0.63, 0.27], 0.075, 0.024, { bone: 'chest', color: FLUFF, k: 0.035 });
  b.cone([-0.1, 0.77, 0.26], [-0.16, 0.63, 0.27], 0.075, 0.024, { bone: 'chest', color: FLUFF, k: 0.035 });

  // Head, 25% larger than before
  b.ell([0, 1.04, 0.1], [0.3375, 0.3125, 0.3125], { bone: 'head', color: CHAR, k: 0.07 });
  b.ell([0.219, 0.95, 0.225], [0.1625, 0.1375, 0.1625], { bone: 'head', color: CHAR, k: 0.05 });
  b.ell([-0.219, 0.95, 0.225], [0.1625, 0.1375, 0.1625], { bone: 'head', color: CHAR, k: 0.05 });
  // lighter cheeks
  b.ell([0.228, 0.94, 0.28], [0.125, 0.09, 0.105], { bone: 'head', color: CHEEK, k: 0.035 });
  b.ell([-0.228, 0.94, 0.28], [0.125, 0.09, 0.105], { bone: 'head', color: CHEEK, k: 0.035 });
  // cheek tufts
  b.cone([0.3375, 0.965, 0.125], [0.51, 0.89, 0.055], 0.1, 0.02, { bone: 'head', color: CHAR, k: 0.04 });
  b.cone([-0.3375, 0.965, 0.125], [-0.51, 0.89, 0.055], 0.1, 0.02, { bone: 'head', color: CHAR, k: 0.04 });
  b.cone([0.31, 0.9, 0.16], [0.44, 0.82, 0.1], 0.08, 0.018, { bone: 'head', color: CHAR_DARK, k: 0.035 });
  b.cone([-0.31, 0.9, 0.16], [-0.44, 0.82, 0.1], 0.08, 0.018, { bone: 'head', color: CHAR_DARK, k: 0.035 });

  // Slender tapered muzzle instead of a round ball nose
  b.cone([0, 1.0, 0.3], [0, 0.988, 0.52], 0.115, 0.048, { bone: 'head', color: CHAR, k: 0.04 });
  b.ell([0, 1.04, 0.27], [0.088, 0.072, 0.16], { bone: 'head', color: CHAR, k: 0.03 });
  b.ell([0, 0.995, 0.46], [0.072, 0.05, 0.075], { bone: 'head', color: CHAR_LIGHT, k: 0.025 });

  // Tall pointed ears with dark red insides
  for (const s of [1, -1]) {
    const side = s > 0 ? 'L' : 'R';
    const rot = qFromAxis('z', -0.22 * s);
    b.ell([0.2125 * s, 1.29, 0.1], [0.131, 0.25, 0.073], { bone: `ear${side}1`, color: CHAR, k: 0.045, rot });
    b.cone([0.26 * s, 1.46, 0.09], [0.375 * s, 1.8, 0.05], 0.095, 0.02, {
      bone: `ear${side}2`,
      color: CHAR_DARK,
      k: 0.035,
    });
    b.pEll([0.215 * s, 1.33, 0.168], [0.088, 0.195, 0.045], INNER_EAR, { edge: 0.02, rot });
    b.pEll([0.222 * s, 1.3, 0.176], [0.056, 0.125, 0.038], INNER_DEEP, { edge: 0.018, rot });
  }

  // Red scarf with trailing tails and hanging front band
  b.torus(0.205, 0.06, [0, 0.87, 0.125], {
    bone: 'neck',
    color: RED,
    k: 0.025,
    scale: [1, 0.9, 0.9],
  });
  b.torus(0.192, 0.048, [0, 0.825, 0.15], {
    bone: 'neck',
    color: RED_DARK,
    k: 0.02,
    scale: [1, 0.9, 0.9],
  });
  b.ell([0.13, 0.855, 0.235], [0.065, 0.058, 0.052], { bone: 'neck', color: RED_DARK, k: 0.025 });
  b.ell([0, 0.78, 0.255], [0.095, 0.08, 0.048], { bone: 'chest', color: RED, k: 0.025 });
  b.ell([-0.02, 0.73, 0.28], [0.058, 0.058, 0.038], { bone: 'chest', color: RED_DARK, k: 0.02 });
  b.bent([0.15, 0.845, 0.21], [0.32, 0.825, 0.06], [0.43, 0.885, -0.1], 0.06, 0.024, {
    bone: 'chest',
    color: RED,
    k: 0.03,
  });
  b.bent([0.14, 0.835, 0.2], [0.235, 0.755, 0.01], [0.31, 0.725, -0.19], 0.053, 0.022, {
    bone: 'chest',
    color: RED_DARK,
    k: 0.03,
  });

  // Lower jaw and mouth interior
  b.ell([0, 0.93, 0.37], [0.088, 0.038, 0.115], { bone: 'jaw', color: CHAR_DARK, k: 0.02 });
  b.ell([0, 0.945, 0.36], [0.075, 0.04, 0.09], { bone: 'jaw', color: MOUTH, k: 0.01 });

  // Short slim legs with red paws
  for (const s of [1, -1]) {
    const side = s > 0 ? 'L' : 'R';
    const x = 0.15 * s;
    b.cone([x, 0.59, 0.22], [x, 0.36, 0.24], 0.08, 0.065, { bone: `fore${side}Upper`, color: CHAR, k: 0.04 });
    b.cone([x, 0.36, 0.24], [x, 0.16, 0.255], 0.065, 0.057, { bone: `fore${side}Lower`, color: CHAR, k: 0.035 });
    b.cone([x, 0.16, 0.255], [x, 0.07, 0.285], 0.056, 0.06, { bone: `fore${side}Paw`, color: PAW, k: 0.025 });
    b.ell([x, 0.062, 0.305], [0.078, 0.058, 0.11], { bone: `fore${side}Paw`, color: PAW, k: 0.03 });

    const hx = 0.18 * s;
    b.ell([hx, 0.55, -0.1], [0.108, 0.15, 0.145], { bone: `hind${side}Upper`, color: CHAR, k: 0.05 });
    b.cone([hx, 0.47, -0.07], [hx, 0.16, 0.0], 0.068, 0.055, { bone: `hind${side}Lower`, color: CHAR, k: 0.035 });
    b.cone([hx, 0.16, 0.0], [hx, 0.07, 0.045], 0.055, 0.06, { bone: `hind${side}Paw`, color: PAW, k: 0.025 });
    b.ell([hx, 0.06, 0.065], [0.076, 0.056, 0.105], { bone: `hind${side}Paw`, color: PAW, k: 0.03 });
  }

  // Big fluffy blue-charcoal tail, soft fur lobes blended into the plume
  b.ell([0, 0.61, -0.2], [0.145, 0.155, 0.18], { bone: 'tail1', color: CHAR, k: 0.07 });
  b.ell([0.12, 0.7, -0.42], [0.23, 0.24, 0.21], { bone: 'tail2', color: CHAR, k: 0.1 });
  b.ell([0.28, 0.84, -0.57], [0.29, 0.29, 0.25], { bone: 'tail3', color: CHAR, k: 0.1 });
  b.ell([0.43, 1.02, -0.56], [0.27, 0.27, 0.23], { bone: 'tail4', color: CHAR, k: 0.1 });
  b.ell([0.5, 1.24, -0.44], [0.21, 0.21, 0.19], { bone: 'tail5', color: CHAR, k: 0.09 });
  // soft rounded fur lobes
  b.cone([0.08, 0.72, -0.53], [0.0, 0.65, -0.64], 0.13, 0.07, { bone: 'tail2', color: CHAR_DARK, k: 0.06 });
  b.cone([0.25, 0.8, -0.63], [0.27, 0.76, -0.8], 0.14, 0.075, { bone: 'tail3', color: CHAR, k: 0.06 });
  b.cone([0.36, 0.98, -0.67], [0.44, 0.99, -0.83], 0.14, 0.07, { bone: 'tail3', color: CHAR_LIGHT, k: 0.055 });
  b.cone([0.52, 1.12, -0.5], [0.64, 1.17, -0.57], 0.13, 0.065, { bone: 'tail4', color: CHAR_DARK, k: 0.055 });
  b.cone([0.53, 1.33, -0.44], [0.56, 1.47, -0.47], 0.11, 0.06, { bone: 'tail5', color: CHAR_LIGHT, k: 0.05 });
  b.cone([0.2, 0.76, -0.56], [0.16, 0.67, -0.66], 0.11, 0.06, { bone: 'tail2', color: CHAR, k: 0.05 });
  b.cone([0.4, 1.12, -0.68], [0.49, 1.17, -0.79], 0.11, 0.06, { bone: 'tail4', color: CHAR, k: 0.05 });
  b.pEll([0.3, 0.93, -0.72], [0.13, 0.2, 0.11], CHAR_LIGHT, { edge: 0.04, rot: qFromAxis('z', -0.28) });
  b.pEll([0.12, 0.72, -0.45], [0.14, 0.11, 0.12], CHAR_DARK, { edge: 0.035 });
  b.pEll([0.47, 1.07, -0.68], [0.11, 0.14, 0.09], CHAR_LIGHT, { edge: 0.035 });

  return {
    parts: b.parts,
    paints: b.paints,
    bones,
    weightSigma: 0.06,
    height: 1.62,
    radius: 0.56,
    bakeCell: 0.037,
    colorEdge: 0.012,
  };
}

// ---------------------------------------------------------------------------
// Basaltusk
// ---------------------------------------------------------------------------

function basaltuskDef(): SculptDef {
  const bones: BoneDef[] = [];
  const b = makeBuilder(bones);
  const BODY = 0x86461f;
  const BODY_DARK = 0x643016;
  const TAN = 0xcc8a4e;
  const TAN_LIGHT = 0xd99a58;
  const BELLY = 0xc2824a;
  const NOSE = 0x1c1614;
  const IVORY = 0xfff0d0;
  const ROCK = 0x566172;
  const ROCK_DARK = 0x3c4655;
  const ROCK_LIGHT = 0x6f7c8e;
  const MOUTH = 0x7a2440;

  b.bone('root', null, [0, 0, 0]);
  b.bone('hips', 'root', [0, 0.64, -0.06]);
  b.bone('spine', 'hips', [0, 0.75, 0.02]);
  b.bone('chest', 'spine', [0, 0.86, 0.1]);
  b.bone('neck', 'chest', [0, 0.96, 0.16]);
  b.bone('head', 'neck', [0, 1.1, 0.2]);
  b.bone('jaw', 'head', [0, 0.96, 0.46]);
  b.bone('earL1', 'head', [0.33, 1.18, 0.13]);
  b.bone('earL2', 'earL1', [0.45, 0.92, 0.16]);
  b.bone('earR1', 'head', [-0.33, 1.18, 0.13]);
  b.bone('earR2', 'earR1', [-0.45, 0.92, 0.16]);
  for (const s of [1, -1]) {
    const side = s > 0 ? 'L' : 'R';
    b.bone(`fore${side}Upper`, 'chest', [0.22 * s, 0.72, 0.26]);
    b.bone(`fore${side}Lower`, `fore${side}Upper`, [0.24 * s, 0.44, 0.29]);
    b.bone(`fore${side}Paw`, `fore${side}Lower`, [0.24 * s, 0.12, 0.34]);
    b.bone(`hind${side}Upper`, 'hips', [0.25 * s, 0.68, -0.1]);
    b.bone(`hind${side}Lower`, `hind${side}Upper`, [0.26 * s, 0.4, -0.06]);
    b.bone(`hind${side}Paw`, `hind${side}Lower`, [0.26 * s, 0.11, 0.02]);
  }
  b.bone('tail1', 'hips', [0, 0.7, -0.28]);
  b.bone('tail2', 'tail1', [0.04, 0.86, -0.42]);
  b.bone('tail3', 'tail2', [0.08, 1.02, -0.44]);

  // Stocky barrel body with tan belly
  b.ell([0, 0.68, -0.02], [0.3, 0.28, 0.3], { bone: 'hips', color: BODY, k: 0.08 });
  b.ell([0, 0.8, 0.04], [0.34, 0.31, 0.33], { bone: 'spine', color: BODY, k: 0.09 });
  b.ell([0, 0.92, 0.1], [0.33, 0.3, 0.31], { bone: 'chest', color: BODY, k: 0.09 });
  b.ell([0, 0.7, 0.14], [0.26, 0.24, 0.22], { bone: 'spine', color: BELLY, k: 0.045 });
  b.ell([0, 0.87, 0.28], [0.22, 0.21, 0.13], { bone: 'chest', color: TAN, k: 0.04 });
  b.ell([0, 1.02, 0.14], [0.25, 0.22, 0.24], { bone: 'neck', color: BODY, k: 0.07 });

  // Wide head, jowls and boxy tan muzzle
  b.ell([0, 1.13, 0.16], [0.35, 0.31, 0.31], { bone: 'head', color: BODY, k: 0.07 });
  b.ell([0.235, 1.03, 0.28], [0.18, 0.16, 0.19], { bone: 'head', color: TAN, k: 0.05 });
  b.ell([-0.235, 1.03, 0.28], [0.18, 0.16, 0.19], { bone: 'head', color: TAN, k: 0.05 });
  b.ell([0, 1.03, 0.44], [0.24, 0.17, 0.2], { bone: 'head', color: TAN_LIGHT, k: 0.05 });
  b.ell([0, 1.15, 0.3], [0.13, 0.1, 0.16], { bone: 'head', color: TAN, k: 0.04 });
  b.ell([0, 1.08, 0.59], [0.07, 0.055, 0.05], { bone: 'head', color: NOSE, k: 0.025 });
  // Brow ridges
  for (const s of [1, -1]) {
    b.ell([0.17 * s, 1.235, 0.36], [0.13, 0.045, 0.09], {
      bone: 'head',
      color: BODY_DARK,
      k: 0.03,
      rot: qFromAxis('z', -0.12 * s),
    });
  }

  // Floppy brown ears hanging beside the helmet
  for (const s of [1, -1]) {
    const side = s > 0 ? 'L' : 'R';
    b.ell([0.34 * s, 1.17, 0.13], [0.125, 0.155, 0.085], {
      bone: `ear${side}1`,
      color: BODY,
      k: 0.045,
      rot: qFromAxis('z', -0.35 * s),
    });
    b.cone([0.39 * s, 1.12, 0.14], [0.52 * s, 0.82, 0.18], 0.12, 0.07, {
      bone: `ear${side}2`,
      color: BODY_DARK,
      k: 0.04,
    });
    b.ell([0.535 * s, 0.8, 0.18], [0.09, 0.095, 0.065], { bone: `ear${side}2`, color: BODY_DARK, k: 0.035 });
    b.pEll([0.41 * s, 1.02, 0.2], [0.062, 0.105, 0.045], 0x5a2c18, { edge: 0.02 });
  }

  // Lower jaw, mouth interior, small upward tusks
  b.ell([0, 0.95, 0.45], [0.21, 0.075, 0.16], { bone: 'jaw', color: TAN_LIGHT, k: 0.03 });
  b.ell([0, 0.965, 0.43], [0.15, 0.055, 0.11], { bone: 'jaw', color: MOUTH, k: 0.01 });
  for (const s of [1, -1]) {
    b.bent([0.185 * s, 0.978, 0.6], [0.195 * s, 1.03, 0.64], [0.205 * s, 1.11, 0.63], 0.036, 0.013, {
      bone: 'jaw',
      color: IVORY,
      k: 0.018,
    });
  }

  // Grey basalt helmet
  b.ell([0, 1.38, 0.12], [0.33, 0.18, 0.29], { bone: 'head', color: ROCK, k: 0.05 });
  b.ell([0, 1.31, 0.34], [0.34, 0.06, 0.1], { bone: 'head', color: ROCK_DARK, k: 0.04 });
  for (const s of [1, -1]) {
    b.ell([0.29 * s, 1.33, 0.16], [0.07, 0.15, 0.16], { bone: 'head', color: ROCK_DARK, k: 0.04 });
  }
  b.ell([0, 1.47, 0.16], [0.09, 0.07, 0.22], { bone: 'head', color: ROCK_LIGHT, k: 0.035 });

  // Basalt saddle plates and shoulder guards
  b.ell([0, 1.12, 0.06], [0.36, 0.12, 0.3], { bone: 'spine', color: ROCK, k: 0.045 });
  b.ell([0, 1.07, -0.18], [0.31, 0.115, 0.26], { bone: 'hips', color: ROCK_DARK, k: 0.045 });
  for (const s of [1, -1]) {
    b.ell([0.38 * s, 1.04, 0.12], [0.15, 0.19, 0.21], { bone: 'spine', color: ROCK_LIGHT, k: 0.045 });
  }
  b.ell([0, 1.0, 0.3], [0.26, 0.09, 0.18], { bone: 'neck', color: ROCK_DARK, k: 0.04 });

  // Stocky legs with basalt cuffs and chunky paws
  for (const s of [1, -1]) {
    const side = s > 0 ? 'L' : 'R';
    b.ell([0.22 * s, 0.68, 0.25], [0.15, 0.18, 0.17], { bone: `fore${side}Upper`, color: BODY, k: 0.06 });
    b.cone([0.24 * s, 0.62, 0.27], [0.24 * s, 0.2, 0.32], 0.105, 0.095, {
      bone: `fore${side}Lower`,
      color: BODY,
      k: 0.04,
    });
    b.ell([0.24 * s, 0.24, 0.315], [0.135, 0.11, 0.15], { bone: `fore${side}Lower`, color: ROCK, k: 0.03 });
    b.torus(0.105, 0.032, [0.24 * s, 0.3, 0.32], {
      bone: `fore${side}Lower`,
      color: ROCK_LIGHT,
      k: 0.02,
    });
    b.ell([0.24 * s, 0.075, 0.37], [0.13, 0.07, 0.16], { bone: `fore${side}Paw`, color: BODY_DARK, k: 0.035 });
    for (const dx of [-0.075, 0, 0.075]) {
      b.ell([(0.24 + dx) * s, 0.06, 0.47], [0.045, 0.045, 0.05], {
        bone: `fore${side}Paw`,
        color: TAN_LIGHT,
        k: 0.018,
      });
    }

    b.ell([0.25 * s, 0.62, -0.08], [0.17, 0.22, 0.2], { bone: `hind${side}Upper`, color: BODY, k: 0.06 });
    b.cone([0.26 * s, 0.5, -0.04], [0.26 * s, 0.18, 0.0], 0.105, 0.095, {
      bone: `hind${side}Lower`,
      color: BODY,
      k: 0.04,
    });
    b.ell([0.26 * s, 0.21, -0.01], [0.13, 0.105, 0.15], { bone: `hind${side}Lower`, color: ROCK, k: 0.03 });
    b.torus(0.1, 0.03, [0.26 * s, 0.27, -0.005], {
      bone: `hind${side}Lower`,
      color: ROCK_LIGHT,
      k: 0.02,
    });
    b.ell([0.26 * s, 0.075, 0.04], [0.13, 0.07, 0.17], { bone: `hind${side}Paw`, color: BODY_DARK, k: 0.035 });
    for (const dx of [-0.075, 0, 0.075]) {
      b.ell([(0.26 + dx) * s, 0.06, 0.15], [0.045, 0.045, 0.05], {
        bone: `hind${side}Paw`,
        color: TAN_LIGHT,
        k: 0.018,
      });
    }
  }

  // Short upright tail with a small flame at the tip
  b.ell([0, 0.7, -0.28], [0.09, 0.09, 0.11], { bone: 'tail1', color: BODY, k: 0.05 });
  b.ell([0.04, 0.86, -0.42], [0.07, 0.08, 0.09], { bone: 'tail2', color: BODY, k: 0.04 });
  b.ell([0.08, 1.02, -0.44], [0.055, 0.075, 0.06], { bone: 'tail3', color: BODY_DARK, k: 0.035 });

  return {
    parts: b.parts,
    paints: b.paints,
    bones,
    weightSigma: 0.08,
    height: 1.42,
    radius: 0.72,
    bakeCell: 0.035,
    colorEdge: 0.015,
  };
}

// ---------------------------------------------------------------------------
// Kettletoad
// ---------------------------------------------------------------------------

function kettletoadDef(): SculptDef {
  const bones: BoneDef[] = [];
  const b = makeBuilder(bones);
  const TEAL = 0x2f9e86;
  const TEAL_DARK = 0x22796e;
  const TEAL_LIGHT = 0x58c6a6;
  const MINT = 0x85dfc0;
  const COPPER = 0xc47a3a;
  const COPPER_LIGHT = 0xe6a35e;
  const COPPER_DARK = 0x93501f;
  const COPPER_SHINE = 0xf7c98a;
  const GOLD = 0xf2b84a;
  const GOLD_LIGHT = 0xffdf8a;
  const PINK = 0xf28a8a;
  const MOUTH = 0x7a2440;

  b.bone('root', null, [0, 0, 0]);
  b.bone('hips', 'root', [0, 0.44, -0.06]);
  b.bone('spine', 'hips', [0, 0.58, 0.0]);
  b.bone('chest', 'spine', [0, 0.72, 0.06]);
  b.bone('neck', 'chest', [0, 0.84, 0.12]);
  b.bone('head', 'neck', [0, 0.9, 0.18]);
  b.bone('jaw', 'head', [0, 0.8, 0.36]);
  for (const s of [1, -1]) {
    const side = s > 0 ? 'L' : 'R';
    b.bone(`fore${side}Upper`, 'chest', [0.36 * s, 0.52, 0.12]);
    b.bone(`fore${side}Lower`, `fore${side}Upper`, [0.42 * s, 0.3, 0.22]);
    b.bone(`fore${side}Paw`, `fore${side}Lower`, [0.44 * s, 0.08, 0.32]);
    b.bone(`hind${side}Upper`, 'hips', [0.34 * s, 0.42, -0.12]);
    b.bone(`hind${side}Lower`, `hind${side}Upper`, [0.43 * s, 0.24, -0.1]);
    b.bone(`hind${side}Paw`, `hind${side}Lower`, [0.47 * s, 0.075, 0.02]);
  }
  b.bone('tail1', 'hips', [0, 0.4, -0.32]);
  b.bone('tail2', 'tail1', [0, 0.33, -0.42]);

  // Plump round teal body
  b.ell([0, 0.45, -0.05], [0.43, 0.38, 0.4], { bone: 'hips', color: TEAL, k: 0.08 });
  b.ell([0, 0.56, 0.0], [0.48, 0.45, 0.45], { bone: 'spine', color: TEAL, k: 0.08 });
  b.ell([0, 0.74, 0.08], [0.38, 0.32, 0.35], { bone: 'chest', color: TEAL, k: 0.08 });
  b.ell([0, 0.9, 0.18], [0.36, 0.29, 0.31], { bone: 'head', color: TEAL, k: 0.08 });
  b.ell([0.22, 0.83, 0.3], [0.14, 0.12, 0.14], { bone: 'head', color: TEAL, k: 0.055 });
  b.ell([-0.22, 0.83, 0.3], [0.14, 0.12, 0.14], { bone: 'head', color: TEAL, k: 0.055 });

  // Shiny copper belly
  b.ell([0, 0.52, 0.25], [0.33, 0.35, 0.24], { bone: 'spine', color: COPPER, k: 0.05 });
  b.pEll([-0.1, 0.63, 0.455], [0.08, 0.13, 0.035], COPPER_SHINE, { edge: 0.04, rot: qFromAxis('z', 0.3) });
  b.pEll([0.12, 0.46, 0.44], [0.05, 0.075, 0.03], COPPER_LIGHT, { edge: 0.04 });
  b.pEll([0, 0.52, 0.465], [0.255, 0.012, 0.03], COPPER_DARK, { edge: 0.012 });
  b.pEll([0, 0.35, 0.42], [0.22, 0.012, 0.03], COPPER_DARK, { edge: 0.012 });
  for (const [x, y] of [
    [-0.22, 0.68],
    [-0.1, 0.76],
    [0.06, 0.77],
    [0.2, 0.7],
  ] as [number, number][]) {
    b.pEll([x, y, 0.42], [0.022, 0.022, 0.022], COPPER_LIGHT, { edge: 0.012 });
  }

  // Wide smile, rosy cheeks, lower lip and mouth interior
  b.ell([0, 0.79, 0.35], [0.22, 0.085, 0.13], { bone: 'head', color: TEAL, k: 0.035 });
  b.ell([0, 0.765, 0.35], [0.19, 0.05, 0.12], { bone: 'jaw', color: TEAL_LIGHT, k: 0.03 });
  b.ell([0, 0.775, 0.34], [0.15, 0.045, 0.1], { bone: 'jaw', color: MOUTH, k: 0.01 });
  b.pEll([0.285, 0.84, 0.415], [0.062, 0.042, 0.05], PINK, { edge: 0.024, mirror: true });
  b.pEll([0.24, 0.95, 0.2], [0.045, 0.04, 0.05], TEAL_DARK, { edge: 0.02, mirror: true });
  b.pEll([0, 0.82, -0.24], [0.1, 0.07, 0.09], TEAL_DARK, { edge: 0.03 });

  // Lid-like crest with knob sitting on top of the head
  b.ell([0, 1.16, 0.07], [0.24, 0.06, 0.23], { bone: 'head', color: COPPER_DARK, k: 0.035 });
  b.ell([0, 1.185, 0.07], [0.245, 0.085, 0.235], { bone: 'head', color: COPPER, k: 0.03 });
  b.ell([0.07, 1.235, 0.16], [0.1, 0.028, 0.09], { bone: 'head', color: COPPER_LIGHT, k: 0.015 });
  b.torus(0.245, 0.028, [0, 1.17, 0.07], {
    bone: 'head',
    color: COPPER_LIGHT,
    k: 0.025,
  });
  b.cone([0, 1.25, 0.07], [0, 1.34, 0.07], 0.042, 0.03, { bone: 'head', color: COPPER_DARK, k: 0.02 });
  b.ell([0, 1.375, 0.07], [0.072, 0.064, 0.072], { bone: 'head', color: GOLD, k: 0.03 });
  b.pEll([-0.022, 1.402, 0.1], [0.028, 0.022, 0.028], GOLD_LIGHT, { edge: 0.01 });

  // Small webbed feet
  for (const s of [1, -1]) {
    const side = s > 0 ? 'L' : 'R';
    b.ell([0.36 * s, 0.5, 0.12], [0.13, 0.13, 0.13], { bone: `fore${side}Upper`, color: TEAL, k: 0.055 });
    b.cone([0.37 * s, 0.48, 0.14], [0.42 * s, 0.22, 0.24], 0.1, 0.085, {
      bone: `fore${side}Lower`,
      color: TEAL,
      k: 0.045,
    });
    b.ell([0.44 * s, 0.065, 0.32], [0.135, 0.055, 0.16], { bone: `fore${side}Paw`, color: TEAL_LIGHT, k: 0.035 });
    b.ell([0.44 * s, 0.06, 0.41], [0.12, 0.03, 0.08], { bone: `fore${side}Paw`, color: MINT, k: 0.015 });
    for (const dx of [-0.075, 0, 0.075]) {
      b.ell([(0.44 + dx) * s, 0.055, 0.44], [0.045, 0.035, 0.065], {
        bone: `fore${side}Paw`,
        color: MINT,
        k: 0.018,
      });
    }

    b.ell([0.34 * s, 0.4, -0.12], [0.16, 0.17, 0.16], { bone: `hind${side}Upper`, color: TEAL, k: 0.055 });
    b.cone([0.36 * s, 0.38, -0.1], [0.44 * s, 0.16, -0.02], 0.12, 0.095, {
      bone: `hind${side}Lower`,
      color: TEAL,
      k: 0.045,
    });
    b.ell([0.48 * s, 0.06, 0.04], [0.145, 0.055, 0.17], { bone: `hind${side}Paw`, color: TEAL_LIGHT, k: 0.035 });
    b.ell([0.48 * s, 0.055, 0.14], [0.13, 0.03, 0.085], { bone: `hind${side}Paw`, color: MINT, k: 0.015 });
    for (const dx of [-0.08, 0, 0.08]) {
      b.ell([(0.48 + dx) * s, 0.05, 0.17], [0.047, 0.035, 0.065], {
        bone: `hind${side}Paw`,
        color: MINT,
        k: 0.018,
      });
    }
  }

  // Tiny tail nub
  b.ell([0, 0.4, -0.36], [0.08, 0.07, 0.09], { bone: 'tail1', color: TEAL_DARK, k: 0.04 });
  b.cone([0, 0.37, -0.4], [0, 0.31, -0.48], 0.06, 0.02, { bone: 'tail2', color: TEAL_DARK, k: 0.03 });

  return {
    parts: b.parts,
    paints: b.paints,
    bones,
    weightSigma: 0.07,
    height: 1.22,
    radius: 0.62,
    bakeCell: 0.032,
    colorEdge: 0.015,
  };
}

// ---------------------------------------------------------------------------
// Ember Titan
// ---------------------------------------------------------------------------

function emberTitanDef(): SculptDef {
  const bones: BoneDef[] = [];
  const b = makeBuilder(bones);
  const BASALT = 0x2f3341;
  const BASALT_DARK = 0x1d2029;
  const BASALT_LIGHT = 0x3c4154;
  const STEEL = 0x8793a8;
  const STEEL_LIGHT = 0xa6b1c4;
  const STEEL_DARK = 0x4d5465;
  const IRON = 0x484c5b;
  const IRON_DARK = 0x2a2c37;
  const IRON_LIGHT = 0x6c7385;
  const COPPER = 0x7c553b;
  const COPPER_LIGHT = 0xa07a58;
  const COPPER_DARK = 0x50362a;
  const VISOR = 0x0a090f;

  const addv = (a: Vec3, c: Vec3): Vec3 => [a[0] + c[0], a[1] + c[1], a[2] + c[2]];
  const mulv = (a: Vec3, k: number): Vec3 => [a[0] * k, a[1] * k, a[2] * k];
  const plate = (
    pos: Vec3,
    half: Vec3,
    q: Quat,
    bone: string,
    faceColor: number,
    rimColor = STEEL,
    rimW = 0.085,
    k = 0.012
  ): {
    pos: Vec3;
    half: Vec3;
    rimW: number;
    q: Quat;
    n: Vec3;
    ex: Vec3;
    ez: Vec3;
    top: number;
  } => {
    const n = rotVec(q, [0, 1, 0]);
    const ex = rotVec(q, [1, 0, 0]);
    const ez = rotVec(q, [0, 0, 1]);
    const hb = half;
    // thin lighter steel backing visible as a wide bevel frame around the dark plate
    b.box(pos, [hb[0], hb[1] * 0.32, hb[2]], Math.min(0.12, Math.min(hb[0], Math.min(hb[1], hb[2])) * 0.75), {
      bone,
      color: rimColor,
      k: 0,
    });
    const fh: Vec3 = [Math.max(0.03, hb[0] - rimW), Math.max(0.035, hb[1] * 0.58), Math.max(0.03, hb[2] - rimW)];
    const fc = addv(pos, mulv(n, hb[1] * 0.9));
    b.box(fc, fh, Math.min(0.1, Math.min(fh[0], Math.min(fh[1], fh[2])) * 0.65), {
      bone,
      color: faceColor,
      k,
    });
    return { pos, half, rimW, q, n, ex, ez, top: hb[1] * 1.48 };
  };
  const stud = (p: Vec3, n: Vec3, r: number, color: number): void => {
    b.pEll(addv(p, mulv(n, r * 0.7)), [r * 1.6, r * 1.6, r * 1.6], color, { edge: r * 0.9 });
  };
  const rimStuds = (P: ReturnType<typeof plate>, xs: number[], zs: number[], r: number, color: number): void => {
    for (const dx of xs) {
      for (const dz of zs) {
        const p = addv(
          addv(P.pos, mulv(P.n, P.top + r * 0.12)),
          addv(mulv(P.ex, dx * (P.half[0] - P.rimW) * 0.78), mulv(P.ez, dz * (P.half[2] - P.rimW) * 0.78))
        );
        stud(p, P.n, r, color);
      }
    }
  };

  b.bone('root', null, [0, 0, 0]);
  b.bone('hips', 'root', [0, 1.62, -0.14]);
  b.bone('spine', 'hips', [0, 2.26, -0.04]);
  b.bone('chest', 'spine', [0, 2.86, 0.08]);
  b.bone('neck', 'chest', [0, 3.38, 0.34]);
  b.bone('head', 'neck', [0, 3.56, 0.68]);
  b.bone('jaw', 'head', [0, 3.32, 0.88]);
  b.bone('pauldronL', 'chest', [1.28, 3.62, 0.04]);
  b.bone('pauldronR', 'chest', [-1.28, 3.62, 0.04]);
  b.bone('backPlate', 'chest', [0, 3.18, -0.42]);
  for (const s of [1, -1]) {
    const side = s > 0 ? 'L' : 'R';
    b.bone(`fore${side}Upper`, 'chest', [1.42 * s, 3.16, 0.12]);
    b.bone(`fore${side}Lower`, `fore${side}Upper`, [1.55 * s, 2.02, 0.42]);
    b.bone(`fore${side}Paw`, `fore${side}Lower`, [1.45 * s, 0.62, 0.94]);
    b.bone(`hind${side}Upper`, 'hips', [0.72 * s, 1.55, -0.16]);
    b.bone(`hind${side}Lower`, `hind${side}Upper`, [0.78 * s, 0.86, -0.04]);
    b.bone(`hind${side}Paw`, `hind${side}Lower`, [0.82 * s, 0.24, 0.1]);
  }
  b.bone('tail1', 'hips', [0, 1.72, -0.72]);

  // Furnace frame axis: tilted up towards the overhead game camera.
  const F_TILT = -0.68;
  const F_N: Vec3 = [0, -Math.sin(F_TILT), Math.cos(F_TILT)];
  const F_C: Vec3 = [0, 2.36, 0.92];
  const F_Q = qFromYTo(F_N[0], F_N[1], F_N[2]);
  const F_U = rotVec(F_Q, [1, 0, 0]);
  const F_V = rotVec(F_Q, [0, 0, 1]);

  // Dark core with glowing seams and joint rings showing between the armour plates.
  b.ell([0, 1.78, -0.1], [0.66, 0.55, 0.56], { bone: 'hips', color: BASALT_DARK, k: 0.08 });
  b.ell([0, 2.2, -0.06], [0.58, 0.45, 0.52], { bone: 'spine', color: BASALT_DARK, k: 0.08 });
  b.ell([0, 2.85, 0.02], [0.9, 0.72, 0.68], { bone: 'chest', color: BASALT_DARK, k: 0.1 });
  b.ell([0, 3.25, -0.25], [0.95, 0.55, 0.55], { bone: 'chest', color: BASALT_DARK, k: 0.1 });
  b.ell([0, 3.32, 0.32], [0.4, 0.36, 0.42], { bone: 'neck', color: BASALT_DARK, k: 0.08 });

  for (const s of [1, -1]) {
    const side = s > 0 ? 'L' : 'R';
    // dark joint fillers cover the cavities under the curved shoulder plates
    b.ell([1.3 * s, 3.04, 0.1], [0.34, 0.36, 0.4], { bone: 'chest', color: BASALT_DARK, k: 0.05 });
    b.ell([1.52 * s, 2.04, 0.42], [0.26, 0.23, 0.26], { bone: `fore${side}Upper`, color: BASALT_DARK, k: 0.05 });
    b.ell([1.5 * s, 1.42, 0.58], [0.28, 0.38, 0.28], { bone: `fore${side}Lower`, color: BASALT_DARK, k: 0.05 });
    b.ell([1.46 * s, 0.92, 0.84], [0.34, 0.22, 0.34], { bone: `fore${side}Lower`, color: BASALT_DARK, k: 0.05 });
    b.ell([0.7 * s, 1.5, -0.06], [0.23, 0.22, 0.23], { bone: `hind${side}Upper`, color: BASALT_DARK, k: 0.04 });
    b.ell([0.78 * s, 0.86, 0.02], [0.19, 0.19, 0.19], { bone: `hind${side}Lower`, color: BASALT_DARK, k: 0.04 });
    b.ell([0.82 * s, 0.34, 0.1], [0.16, 0.15, 0.16], { bone: `hind${side}Paw`, color: BASALT_DARK, k: 0.04 });
  }

  // ---- Torso: cast-iron furnace belly with riveted rim ----
  b.ell(addv(F_C, mulv(F_N, -0.3)), [0.88, 0.25, 0.88], { bone: 'spine', color: IRON_DARK, k: 0.05, rot: F_Q });
  const rimC = addv(F_C, mulv(F_N, -0.025));
  b.torus(0.8, 0.115, rimC, { bone: 'spine', color: IRON, k: 0.04, rot: F_Q });
  b.torus(0.88, 0.055, addv(F_C, mulv(F_N, -0.08)), { bone: 'spine', color: STEEL_DARK, k: 0.03, rot: F_Q });
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2 + Math.PI / 12;
    const p = addv(addv(F_C, mulv(F_N, 0.085)), addv(mulv(F_U, Math.cos(a) * 0.8), mulv(F_V, Math.sin(a) * 0.8)));
    b.ell(p, [0.068, 0.045, 0.068], {
      bone: 'spine',
      color: i % 3 === 0 ? COPPER : STEEL_LIGHT,
      k: 0.02,
      rot: F_Q,
    });
  }

  // Pelvis and small waist band
  const pelvis = plate([0, 1.63, 0.28], [0.6, 0.2, 0.34], qE(0.42, 0, 0), 'hips', BASALT);
  rimStuds(pelvis, [-1, 1], [-1, 1], 0.05, COPPER);
  for (const s of [1, -1]) {
    plate([0.34 * s, 1.37, 0.36], [0.25, 0.16, 0.26], qE(0.78, 0, 0.08 * s), 'hips', BASALT_DARK, STEEL_DARK);
    const hip = plate(
      [0.72 * s, 1.66, -0.06],
      [0.34, 0.16, 0.44],
      qMul(qFromAxis('y', -0.16 * s), qFromAxis('z', (-Math.PI / 2) * s)),
      'hips',
      BASALT,
      STEEL
    );
    rimStuds(hip, [-1, 1], [-1, 1], 0.045, STEEL_LIGHT);
  }
  b.torus(0.63, 0.05, [0, 1.98, -0.06], { bone: 'spine', color: COPPER, k: 0.025 });

  // Chest plates around the furnace
  for (const s of [1, -1]) {
    const upper = plate([0.48 * s, 3.17, 0.42], [0.4, 0.19, 0.33], qE(0.82, 0, -0.16 * s), 'chest', BASALT);
    rimStuds(upper, [-1, 1], [-1, 1], 0.052, COPPER);
    const flank = plate(
      [0.96 * s, 2.56, 0.2],
      [0.54, 0.18, 0.56],
      qMul(qFromAxis('y', -0.42 * s), qFromAxis('z', (-Math.PI / 2) * s)),
      'spine',
      BASALT_DARK
    );
    rimStuds(flank, [-1, 1], [-1, 1], 0.05, STEEL_LIGHT);
    // Copper trim strap over the flank plate
    b.box(addv(addv(flank.pos, mulv(flank.n, 0.14)), mulv(flank.ex, 0.35)), [0.07, 0.045, 0.46], 0.03, {
      bone: 'spine',
      color: COPPER,
      k: 0.025,
      rot: flank.q,
    });
  }

  // ---- Two fat copper chimney pipes rising from the back of the shoulders ----
  for (const pipe of TITAN_PIPES) {
    const pq = pipe.quat;
    const pc: Vec3 = [pipe.x, pipe.y, pipe.z];
    const up = rotVec(pq, [0, 1, 0]);
    b.cyl(pc, 0.3, 0.6, 0.07, { bone: 'chest', color: COPPER, k: 0.04, rot: pq });
    const base = addv(pc, mulv(up, -0.44));
    b.torus(0.34, 0.085, base, { bone: 'chest', color: COPPER_DARK, k: 0.035, rot: pq });
    b.torus(0.315, 0.055, addv(pc, mulv(up, 0.02)), { bone: 'chest', color: COPPER, k: 0.03, rot: pq });
    b.torus(0.315, 0.045, addv(pc, mulv(up, 0.33)), { bone: 'chest', color: COPPER_DARK, k: 0.03, rot: pq });
    const top = addv(pc, mulv(up, 0.6));
    b.torus(0.33, 0.09, top, { bone: 'chest', color: COPPER_LIGHT, k: 0.035, rot: pq });
    b.torus(0.25, 0.032, addv(top, mulv(up, -0.015)), { bone: 'chest', color: IRON_DARK, k: 0.022, rot: pq });
    for (const a of [0.4, 2.3, 4.2]) {
      const side = addv(
        mulv(rotVec(pq, [1, 0, 0]), Math.cos(a) * 0.32),
        mulv(rotVec(pq, [0, 0, 1]), Math.sin(a) * 0.32)
      );
      const p = addv(addv(pc, mulv(up, 0.3)), side);
      b.ell(p, [0.05, 0.065, 0.05], { bone: 'chest', color: STEEL_LIGHT, k: 0.02, rot: pq, mirror: false });
    }
  }

  // ---- Helmet, visor and crown ----
  b.box([0, 3.58, 0.63], [0.4, 0.36, 0.36], 0.12, { bone: 'head', color: IRON, k: 0.05 });
  b.box([0, 3.89, 0.59], [0.35, 0.11, 0.31], 0.07, { bone: 'head', color: STEEL_DARK, k: 0.04 });
  b.box([0, 3.58, 0.99], [0.32, 0.3, 0.06], 0.045, { bone: 'head', color: 0x9aa4b7, k: 0.03 });
  b.box([0, 3.77, 1.0], [0.35, 0.065, 0.09], 0.04, { bone: 'head', color: STEEL_DARK, k: 0.025 });
  b.pBox([0, 3.615, 1.05], [0.29, 0.062, 0.04], 0.02, VISOR, { edge: 0.012 });
  b.pBox([0, 3.4, 1.03], [0.065, 0.18, 0.035], 0.015, VISOR, { edge: 0.01 });
  for (const s of [1, -1]) {
    b.box([0.31 * s, 3.44, 0.92], [0.1, 0.2, 0.14], 0.05, { bone: 'head', color: IRON_DARK, k: 0.035 });
    b.ell([0.4 * s, 3.64, 0.82], [0.07, 0.075, 0.07], { bone: 'head', color: COPPER, k: 0.03 });
  }
  b.box([0, 3.3, 0.8], [0.27, 0.12, 0.24], 0.06, { bone: 'jaw', color: IRON_DARK, k: 0.04 });
  // Jagged iron crown with the big flame inside
  b.torus(0.38, 0.075, [0, 4.02, 0.6], { bone: 'head', color: IRON_LIGHT, k: 0.03 });
  const spikes: [number, number, number, number][] = [
    [0.29, 0.88, 4.5, 0.085],
    [-0.29, 0.88, 4.5, 0.085],
    [0.42, 0.64, 4.6, 0.09],
    [-0.42, 0.64, 4.6, 0.09],
    [0.3, 0.35, 4.52, 0.085],
    [-0.3, 0.35, 4.52, 0.085],
    [0, 0.24, 4.46, 0.078],
    [0, 0.97, 4.38, 0.065],
  ];
  for (const [sx, sz, ty, br] of spikes) {
    b.cone([sx, 4.04, sz], [sx * 1.18, ty, sz + (sz - 0.6) * 0.3], br, 0.016, {
      bone: 'head',
      color: STEEL_LIGHT,
      k: 0.025,
    });
  }

  // ---- Arms: anvil forearms widening into square gauntlet fists ----
  for (const s of [1, -1]) {
    const side = s > 0 ? 'L' : 'R';
    // upper arm plate
    const bicep = plate(
      [1.46 * s, 2.56, 0.24],
      [0.32, 0.18, 0.38],
      qMul(qFromAxis('y', -0.25 * s), qFromAxis('z', (-Math.PI / 2) * s)),
      `fore${side}Upper`,
      BASALT_DARK
    );
    rimStuds(bicep, [-1, 1], [-1, 1], 0.052, STEEL_LIGHT);
    // elbow guard
    b.box([1.78 * s, 2.0, 0.32], [0.17, 0.28, 0.3], 0.09, {
      bone: `fore${side}Upper`,
      color: STEEL_DARK,
      k: 0.035,
      rot: qE(0, 0, 0.18 * s),
    });
    b.pEll([1.87 * s, 2.0, 0.35], [0.06, 0.09, 0.09], COPPER, { edge: 0.03 });

    // anvil forearm: two stacks, each wider towards the wrist
    const f1 = plate(
      [1.5 * s, 1.76, 0.5],
      [0.42, 0.2, 0.38],
      qE(0.95, 0, -0.06 * s),
      `fore${side}Lower`,
      BASALT,
      STEEL,
      0.1
    );
    rimStuds(f1, [-1, 1], [-1, 1], 0.055, COPPER);
    const f2 = plate(
      [1.5 * s, 1.3, 0.68],
      [0.64, 0.22, 0.44],
      qE(0.9, 0, -0.06 * s),
      `fore${side}Lower`,
      BASALT,
      STEEL,
      0.11
    );
    rimStuds(f2, [-1, 1], [-1, 1], 0.06, STEEL_LIGHT);
    // outer anvil side plate
    b.box([1.98 * s, 1.36, 0.54], [0.16, 0.44, 0.42], 0.1, {
      bone: `fore${side}Lower`,
      color: BASALT_DARK,
      k: 0.035,
      rot: qE(0, 0, 0.16 * s),
    });
    // copper wrist band
    b.box([1.46 * s, 0.96, 0.82], [0.52, 0.08, 0.44], 0.06, {
      bone: `fore${side}Lower`,
      color: COPPER,
      k: 0.03,
      rot: qE(0.16, 0, 0),
    });

    // massive square gauntlet fist
    b.box([1.45 * s, 0.5, 0.95], [0.69, 0.5, 0.63], 0.13, {
      bone: `fore${side}Paw`,
      color: STEEL_DARK,
      k: 0.04,
    });
    // raised dark face plates over the steel rim
    b.box([1.45 * s, 0.5, 1.42], [0.59, 0.37, 0.17], 0.1, {
      bone: `fore${side}Paw`,
      color: BASALT,
      k: 0.02,
    });
    b.box([1.45 * s, 0.99, 0.95], [0.58, 0.12, 0.48], 0.075, {
      bone: `fore${side}Paw`,
      color: BASALT_LIGHT,
      k: 0.02,
    });
    b.box([2.13 * s, 0.5, 0.95], [0.09, 0.36, 0.46], 0.06, {
      bone: `fore${side}Paw`,
      color: BASALT_DARK,
      k: 0.02,
    });
    b.pEll([1.45 * s, 0.53, 1.6], [0.37, 0.27, 0.03], BASALT_DARK, { edge: 0.05 });
    b.pEll([1.45 * s, 0.58, 1.62], [0.25, 0.17, 0.025], BASALT_LIGHT, { edge: 0.045 });
    // four square knuckle blocks
    for (const dx of [-0.45, -0.15, 0.15, 0.45]) {
      const kx = 1.45 * s + dx * s;
      b.box([kx, 0.25, 1.46], [0.12, 0.25, 0.18], 0.06, {
        bone: `fore${side}Paw`,
        color: BASALT_LIGHT,
        k: 0.03,
      });
      b.pEll([kx, 0.21, 1.65], [0.07, 0.08, 0.03], STEEL_LIGHT, { edge: 0.022 });
    }
    // thumb block
    b.box([0.78 * s, 0.38, 1.16], [0.18, 0.25, 0.24], 0.065, {
      bone: `fore${side}Paw`,
      color: BASALT_DARK,
      k: 0.035,
    });
    // gauntlet copper rivets
    b.pEll([1.08 * s, 0.86, 1.31], [0.065, 0.065, 0.04], COPPER, { edge: 0.028 });
    b.pEll([1.82 * s, 0.86, 1.31], [0.065, 0.065, 0.04], COPPER, { edge: 0.028 });
  }

  // ---- Short armoured legs ----
  for (const s of [1, -1]) {
    const side = s > 0 ? 'L' : 'R';
    const thigh = plate([0.74 * s, 1.28, 0.0], [0.31, 0.16, 0.33], qE(0.82, 0, -0.05 * s), `hind${side}Upper`, BASALT);
    rimStuds(thigh, [-1, 1], [-1, 1], 0.05, COPPER);
    // knee cop
    b.box([0.78 * s, 0.86, 0.12], [0.24, 0.19, 0.23], 0.09, {
      bone: `hind${side}Lower`,
      color: STEEL_DARK,
      k: 0.04,
    });
    b.ell([0.78 * s, 0.87, 0.33], [0.12, 0.13, 0.06], { bone: `hind${side}Lower`, color: STEEL_LIGHT, k: 0.03 });
    b.ell([0.78 * s, 0.87, 0.38], [0.055, 0.055, 0.04], { bone: `hind${side}Lower`, color: COPPER, k: 0.02 });
    const shin = plate([0.8 * s, 0.53, 0.12], [0.25, 0.15, 0.27], qE(0.82, 0, 0), `hind${side}Lower`, BASALT_DARK);
    rimStuds(shin, [-1, 1], [-1, 1], 0.045, STEEL_LIGHT);
    // big blunt foot with steel toe cap
    b.box([0.84 * s, 0.16, 0.12], [0.4, 0.16, 0.46], 0.07, {
      bone: `hind${side}Paw`,
      color: BASALT,
      k: 0.04,
    });
    b.box([0.84 * s, 0.2, 0.5], [0.34, 0.12, 0.16], 0.06, {
      bone: `hind${side}Paw`,
      color: STEEL_DARK,
      k: 0.025,
    });
    for (const dx of [-0.23, 0, 0.23]) {
      b.box([0.84 * s + dx * s, 0.11, 0.66], [0.105, 0.11, 0.13], 0.05, {
        bone: `hind${side}Paw`,
        color: BASALT_LIGHT,
        k: 0.025,
      });
    }
  }

  return {
    parts: b.parts,
    paints: b.paints,
    bones,
    weightSigma: 0.13,
    height: 4.4,
    radius: 2.2,
    bakeCell: 0.075,
    colorEdge: 0.024,
    decimateTo: 13400,
  };
}

// ---------------------------------------------------------------------------
// Glinthare
// ---------------------------------------------------------------------------

function glinthareDef(): SculptDef {
  const bones: BoneDef[] = [];
  const b = makeBuilder(bones);
  const COAT = 0xfff3df;
  const WHITE = 0xfffdf7;
  const UNDER = 0x8199c6;
  const UNDER_DARK = 0x6680b0;
  const INNER_EAR = 0x9ed2ff;
  const ICE_A = 0xd8f1ff;
  const ICE_B = 0x8fd0ff;
  const GOLD = 0xf2c35a;
  const PAW = 0xfff1d6;

  b.bone('root', null, [0, 0, 0]);
  b.bone('hips', 'root', [0, 0.48, -0.1]);
  b.bone('spine', 'hips', [0, 0.58, -0.02]);
  b.bone('chest', 'spine', [0, 0.68, 0.06]);
  b.bone('neck', 'chest', [0, 0.83, 0.1]);
  b.bone('head', 'neck', [0, 0.98, 0.14]);
  b.bone('jaw', 'head', [0, 0.82, 0.34]);
  b.bone('earL1', 'head', [0.16, 1.14, 0.06]);
  b.bone('earL2', 'earL1', [0.24, 1.38, 0.015]);
  b.bone('earR1', 'head', [-0.16, 1.14, 0.06]);
  b.bone('earR2', 'earR1', [-0.24, 1.38, 0.015]);
  for (const s of [1, -1]) {
    const side = s > 0 ? 'L' : 'R';
    b.bone(`fore${side}Upper`, 'chest', [0.145 * s, 0.62, 0.17]);
    b.bone(`fore${side}Lower`, `fore${side}Upper`, [0.145 * s, 0.36, 0.23]);
    b.bone(`fore${side}Paw`, `fore${side}Lower`, [0.145 * s, 0.12, 0.27]);
    b.bone(`hind${side}Upper`, 'hips', [0.22 * s, 0.42, -0.06]);
    b.bone(`hind${side}Lower`, `hind${side}Upper`, [0.23 * s, 0.22, 0.04]);
    b.bone(`hind${side}Paw`, `hind${side}Lower`, [0.21 * s, 0.08, 0.2]);
  }
  b.bone('tail1', 'hips', [0.02, 0.54, -0.32]);
  b.bone('tail2', 'tail1', [0.16, 0.64, -0.42]);
  b.bone('tail3', 'tail2', [0.2, 0.78, -0.47]);

  // Body: warm cream top, clear blue-grey underside
  b.ell([0, 0.48, 0.02], [0.27, 0.2, 0.29], { bone: 'hips', color: UNDER, k: 0.07 });
  b.ell([0, 0.66, 0.02], [0.27, 0.25, 0.27], { bone: 'chest', color: COAT, k: 0.09 });
  b.ell([0, 0.73, -0.05], [0.24, 0.19, 0.24], { bone: 'chest', color: COAT, k: 0.07 });
  b.ell([0, 0.83, 0.08], [0.18, 0.16, 0.18], { bone: 'neck', color: COAT, k: 0.07 });

  // Chest ruff
  b.ell([0, 0.68, 0.2], [0.19, 0.17, 0.13], { bone: 'chest', color: WHITE, k: 0.045 });
  b.cone([0, 0.66, 0.29], [0, 0.52, 0.31], 0.08, 0.025, { bone: 'chest', color: WHITE, k: 0.035 });
  b.cone([0.09, 0.68, 0.27], [0.14, 0.55, 0.28], 0.065, 0.022, { bone: 'chest', color: WHITE, k: 0.035 });
  b.cone([-0.09, 0.68, 0.27], [-0.14, 0.55, 0.28], 0.065, 0.022, { bone: 'chest', color: WHITE, k: 0.035 });

  // Haunches and hind feet
  for (const s of [1, -1]) {
    const side = s > 0 ? 'L' : 'R';
    b.ell([0.23 * s, 0.4, -0.08], [0.23, 0.26, 0.25], { bone: `hind${side}Upper`, color: COAT, k: 0.07 });
    b.ell([0.23 * s, 0.23, -0.01], [0.2, 0.15, 0.21], { bone: `hind${side}Upper`, color: UNDER, k: 0.045 });
    b.cone([0.22 * s, 0.24, 0.03], [0.21 * s, 0.1, 0.16], 0.085, 0.07, {
      bone: `hind${side}Lower`,
      color: UNDER_DARK,
      k: 0.04,
    });
    b.ell([0.21 * s, 0.08, 0.2], [0.105, 0.075, 0.2], { bone: `hind${side}Paw`, color: PAW, k: 0.035 });
    b.pEll([0.21 * s, 0.055, 0.37], [0.1, 0.06, 0.06], GOLD, { edge: 0.018 });
  }

  // Forelegs with gold-tipped paws
  for (const s of [1, -1]) {
    const side = s > 0 ? 'L' : 'R';
    b.cone([0.145 * s, 0.62, 0.17], [0.145 * s, 0.38, 0.23], 0.092, 0.078, {
      bone: `fore${side}Upper`,
      color: COAT,
      k: 0.05,
    });
    b.cone([0.145 * s, 0.38, 0.23], [0.145 * s, 0.14, 0.27], 0.078, 0.062, {
      bone: `fore${side}Lower`,
      color: 0xcbd8ea,
      k: 0.035,
    });
    b.ell([0.145 * s, 0.075, 0.31], [0.095, 0.075, 0.135], { bone: `fore${side}Paw`, color: PAW, k: 0.03 });
    b.pEll([0.145 * s, 0.055, 0.415], [0.09, 0.055, 0.06], GOLD, { edge: 0.018 });
  }

  // Big round fluffy tail, peeking out beside the back
  b.ell([0.04, 0.54, -0.34], [0.18, 0.18, 0.17], { bone: 'tail1', color: COAT, k: 0.07 });
  b.ell([0.16, 0.64, -0.42], [0.25, 0.25, 0.23], { bone: 'tail2', color: COAT, k: 0.09 });
  b.ell([0.22, 0.8, -0.46], [0.19, 0.19, 0.18], { bone: 'tail3', color: COAT, k: 0.08 });
  b.ell([0.06, 0.83, -0.46], [0.12, 0.12, 0.12], { bone: 'tail3', color: WHITE, k: 0.06 });
  b.pEll([0.16, 0.42, -0.4], [0.21, 0.14, 0.18], UNDER, { edge: 0.028 });
  b.pEll([0.24, 0.9, -0.44], [0.16, 0.11, 0.14], WHITE, { edge: 0.034 });

  // Head
  b.ell([0, 0.98, 0.18], [0.33, 0.31, 0.3], { bone: 'head', color: COAT, k: 0.075 });
  for (const s of [1, -1]) {
    b.ell([0.21 * s, 0.88, 0.24], [0.15, 0.13, 0.14], { bone: 'head', color: COAT, k: 0.05 });
    b.cone([0.3 * s, 0.85, 0.18], [0.46 * s, 0.8, 0.08], 0.1, 0.025, { bone: 'head', color: WHITE, k: 0.04 });
    b.cone([0.27 * s, 0.78, 0.16], [0.4 * s, 0.7, 0.07], 0.075, 0.02, { bone: 'head', color: WHITE, k: 0.04 });
    b.pEll([0.265 * s, 0.88, 0.3], [0.055, 0.035, 0.03], 0xffd4d4, { edge: 0.016 });
  }
  b.ell([0, 0.835, 0.42], [0.12, 0.085, 0.1], { bone: 'head', color: WHITE, k: 0.025 });
  b.ell([0, 0.9, 0.42], [0.08, 0.07, 0.095], { bone: 'head', color: COAT, k: 0.02 });
  b.bent([0, 1.24, 0.18], [0.03, 1.37, 0.22], [0.07, 1.45, 0.11], 0.07, 0.022, {
    bone: 'head',
    color: COAT,
    k: 0.04,
  });
  b.bent([-0.05, 1.23, 0.17], [-0.09, 1.33, 0.19], [-0.1, 1.4, 0.1], 0.055, 0.02, {
    bone: 'head',
    color: COAT,
    k: 0.035,
  });

  // Tall ears with pale blue insides
  for (const s of [1, -1]) {
    const side = s > 0 ? 'L' : 'R';
    const rot = qFromAxis('z', -0.15 * s);
    b.ell([0.17 * s, 1.24, 0.06], [0.115, 0.16, 0.068], { bone: `ear${side}1`, color: COAT, k: 0.05, rot });
    b.ell([0.235 * s, 1.44, 0.025], [0.102, 0.23, 0.058], { bone: `ear${side}2`, color: COAT, k: 0.04, rot });
    b.cone([0.285 * s, 1.6, 0.0], [0.32 * s, 1.72, -0.01], 0.062, 0.015, {
      bone: `ear${side}2`,
      color: COAT,
      k: 0.03,
    });
    b.pEll([0.18 * s, 1.25, 0.115], [0.085, 0.135, 0.052], INNER_EAR, { edge: 0.018, rot });
    b.pEll([0.24 * s, 1.44, 0.075], [0.072, 0.185, 0.042], INNER_EAR, { edge: 0.016, rot });
    b.pEll([0.245 * s, 1.43, 0.09], [0.04, 0.13, 0.036], 0x78b8f5, { edge: 0.016, rot });
    b.ell([0.14 * s, 1.13, 0.08], [0.06, 0.07, 0.05], { bone: `ear${side}1`, color: WHITE, k: 0.03 });
  }

  // Collar of small ice crystals
  b.torus(0.215, 0.042, [0, 0.775, 0.13], { bone: 'chest', color: ICE_A, k: 0.012 });
  for (let i = 0; i < 11; i++) {
    const a = -2.15 + (4.3 * i) / 10;
    const x = Math.sin(a) * 0.225;
    const z = 0.13 + Math.cos(a) * 0.225;
    const len = 0.17 + (i % 2 === 0 ? 0.05 : 0.0);
    const out = 0.225 + len * 0.6;
    b.cone([x, 0.77, z], [Math.sin(a) * out, 0.77 - len, 0.13 + Math.cos(a) * out], 0.055, 0.016, {
      bone: 'chest',
      color: i % 2 === 0 ? ICE_A : ICE_B,
      k: 0.012,
    });
  }
  b.cone([0, 0.76, 0.36], [0, 0.56, 0.42], 0.06, 0.016, { bone: 'chest', color: ICE_B, k: 0.012 });
  b.cone([0.12, 0.76, 0.33], [0.17, 0.6, 0.38], 0.05, 0.014, { bone: 'chest', color: ICE_A, k: 0.012 });
  b.cone([-0.12, 0.76, 0.33], [-0.17, 0.6, 0.38], 0.05, 0.014, { bone: 'chest', color: ICE_A, k: 0.012 });

  // Lower jaw and mouth interior
  b.ell([0, 0.805, 0.39], [0.1, 0.045, 0.1], { bone: 'jaw', color: WHITE, k: 0.025 });
  b.ell([0, 0.81, 0.405], [0.078, 0.04, 0.08], { bone: 'jaw', color: 0x8f2f52, k: 0.008 });

  return {
    parts: b.parts,
    paints: b.paints,
    bones,
    weightSigma: 0.06,
    height: 1.7,
    radius: 0.58,
    bakeCell: 0.028,
    colorEdge: 0.014,
    decimateTo: 6900,
  };
}

// ---------------------------------------------------------------------------
// Hushowl
// ---------------------------------------------------------------------------

function hushowlDef(): SculptDef {
  const bones: BoneDef[] = [];
  const b = makeBuilder(bones);
  const NAVY = 0x24376f;
  const DEEP = 0x1a2854;
  const WING_MID = 0x2d437c;
  const LIGHT_NAVY = 0x38508e;
  const FACE = 0xf8faff;
  const RUFF = 0xd6f3ff;
  const RUFF_B = 0x9fe0ff;
  const SPECK = 0x8ea2d2;
  const TALON = 0xf2f6ff;

  b.bone('root', null, [0, 0, 0]);
  b.bone('hips', 'root', [0, 0.42, 0]);
  b.bone('spine', 'hips', [0, 0.53, 0]);
  b.bone('chest', 'spine', [0, 0.64, 0.01]);
  b.bone('neck', 'chest', [0, 0.76, 0.02]);
  b.bone('head', 'neck', [0, 0.87, 0.04]);
  b.bone('jaw', 'head', [0, 0.75, 0.18]);
  b.bone('earL1', 'head', [0.2, 1.04, 0.02]);
  b.bone('earL2', 'earL1', [0.32, 1.24, -0.01]);
  b.bone('earR1', 'head', [-0.2, 1.04, 0.02]);
  b.bone('earR2', 'earR1', [-0.32, 1.24, -0.01]);
  for (const s of [1, -1]) {
    const side = s > 0 ? 'L' : 'R';
    b.bone(`wing${side}1`, 'chest', [0.3 * s, 0.72, -0.02]);
    b.bone(`wing${side}2`, `wing${side}1`, [0.47 * s, 0.46, -0.05]);
    b.bone(`fore${side}Upper`, 'chest', [0.13 * s, 0.36, 0.1]);
    b.bone(`fore${side}Lower`, `fore${side}Upper`, [0.13 * s, 0.2, 0.12]);
    b.bone(`fore${side}Paw`, `fore${side}Lower`, [0.13 * s, 0.06, 0.16]);
    b.bone(`hind${side}Upper`, 'hips', [0.11 * s, 0.3, 0]);
    b.bone(`hind${side}Lower`, `hind${side}Upper`, [0.11 * s, 0.17, 0.02]);
    b.bone(`hind${side}Paw`, `hind${side}Lower`, [0.11 * s, 0.06, 0.08]);
  }
  b.bone('tail1', 'hips', [0, 0.38, -0.22]);
  b.bone('tail2', 'tail1', [0, 0.3, -0.34]);
  b.bone('tail3', 'tail2', [0, 0.25, -0.44]);

  // Round midnight body
  b.ell([0, 0.42, 0], [0.34, 0.34, 0.31], { bone: 'hips', color: NAVY, k: 0.08 });
  b.ell([0, 0.62, 0.02], [0.37, 0.36, 0.33], { bone: 'chest', color: NAVY, k: 0.1 });
  b.ell([0, 0.76, 0.03], [0.25, 0.18, 0.23], { bone: 'neck', color: NAVY, k: 0.07 });

  // Speckled white belly
  b.ell([0, 0.5, 0.19], [0.27, 0.28, 0.17], { bone: 'chest', color: FACE, k: 0.03 });
  const speckRows: [number, number][][] = [
    [
      [-0.16, 0.62],
      [-0.05, 0.64],
      [0.07, 0.62],
      [0.17, 0.59],
    ],
    [
      [-0.2, 0.51],
      [-0.09, 0.53],
      [0.03, 0.52],
      [0.14, 0.5],
      [0.22, 0.47],
    ],
    [
      [-0.16, 0.4],
      [-0.05, 0.4],
      [0.06, 0.39],
      [0.16, 0.38],
    ],
    [
      [-0.1, 0.3],
      [0.01, 0.3],
      [0.11, 0.3],
    ],
  ];
  for (const row of speckRows) {
    for (const [x, y] of row) {
      const dx = x / 0.27;
      const dy = (y - 0.5) / 0.28;
      const z = 0.19 + 0.17 * Math.sqrt(Math.max(0.05, 1 - dx * dx - dy * dy));
      b.pEll([x, y, z - 0.006], [0.021, 0.032, 0.03], SPECK, { edge: 0.012 });
    }
  }

  // Head
  b.ell([0, 0.89, 0.05], [0.33, 0.3, 0.29], { bone: 'head', color: NAVY, k: 0.08 });
  // Horn tufts sweeping up and out
  for (const s of [1, -1]) {
    const side = s > 0 ? 'L' : 'R';
    const rot = qFromAxis('z', -0.28 * s);
    b.ell([0.24 * s, 1.1, 0.01], [0.1, 0.15, 0.08], { bone: `ear${side}1`, color: NAVY, k: 0.05, rot });
    b.cone([0.29 * s, 1.18, 0.0], [0.37 * s, 1.37, -0.02], 0.075, 0.02, {
      bone: `ear${side}2`,
      color: NAVY,
      k: 0.045,
    });
    b.cone([0.28 * s, 1.01, 0.02], [0.45 * s, 1.13, -0.02], 0.065, 0.018, {
      bone: `ear${side}1`,
      color: DEEP,
      k: 0.04,
    });
    b.cone([0.2 * s, 0.98, 0.12], [0.31 * s, 1.08, 0.14], 0.065, 0.02, { bone: `ear${side}1`, color: NAVY, k: 0.035 });
  }

  // White heart-shaped face painted onto the head
  b.pEll([0.13, 0.9, 0.28], [0.19, 0.19, 0.24], FACE, { edge: 0.022, mirror: true });
  b.pEll([0, 0.77, 0.29], [0.135, 0.12, 0.24], FACE, { edge: 0.022 });
  b.pEll([0, 1.0, 0.26], [0.19, 0.13, 0.22], FACE, { edge: 0.022 });
  // soft icy brow ridge above the face and a dark heart notch between the eyes
  b.pEll([0, 1.09, 0.22], [0.14, 0.05, 0.2], 0xb9d4f2, { edge: 0.02 });
  b.pEll([0, 1.055, 0.29], [0.075, 0.085, 0.17], NAVY, { edge: 0.016 });

  // Hooked slate beak
  b.bent([0, 0.88, 0.33], [0, 0.85, 0.39], [0, 0.775, 0.385], 0.062, 0.018, {
    bone: 'head',
    color: 0x4f6288,
    k: 0.02,
  });
  b.pEll([0, 0.875, 0.36], [0.03, 0.045, 0.035], 0x788eb4, { edge: 0.012 });

  // Pale icy feather ruff on the shoulders
  b.ell([0, 0.74, 0.2], [0.19, 0.09, 0.08], { bone: 'chest', color: RUFF, k: 0.025 });
  for (const s of [1, -1]) {
    b.ell([0.35 * s, 0.72, 0], [0.17, 0.11, 0.17], { bone: 'chest', color: RUFF, k: 0.025 });
    b.cone([0.3 * s, 0.75, 0.05], [0.58 * s, 0.6, 0.03], 0.085, 0.016, { bone: 'chest', color: RUFF_B, k: 0.018 });
    b.cone([0.29 * s, 0.77, 0.13], [0.5 * s, 0.62, 0.24], 0.08, 0.016, {
      bone: 'chest',
      color: 0xf4fcff,
      k: 0.018,
    });
    b.cone([0.26 * s, 0.79, -0.05], [0.43 * s, 0.67, -0.17], 0.075, 0.016, {
      bone: 'chest',
      color: 0xb2e5ff,
      k: 0.018,
    });
    b.cone([0.21 * s, 0.79, 0.2], [0.34 * s, 0.61, 0.3], 0.07, 0.016, { bone: 'chest', color: RUFF, k: 0.018 });
    b.cone([0.43 * s, 0.72, -0.02], [0.65 * s, 0.76, -0.04], 0.055, 0.015, {
      bone: 'chest',
      color: 0xe6f7ff,
      k: 0.016,
    });
    b.cone([0.38 * s, 0.7, 0.08], [0.61 * s, 0.52, 0.12], 0.065, 0.015, { bone: 'chest', color: 0xd4f2ff, k: 0.016 });
  }

  // Wings hanging at the sides (spread and flap on the wing bones)
  for (const s of [1, -1]) {
    const side = s > 0 ? 'L' : 'R';
    b.ell([0.42 * s, 0.52, -0.015], [0.16, 0.25, 0.085], { bone: `wing${side}1`, color: DEEP, k: 0.04 });
    b.ell([0.4 * s, 0.62, -0.01], [0.17, 0.14, 0.1], { bone: `wing${side}1`, color: LIGHT_NAVY, k: 0.04 });
    b.pEll([0.4 * s, 0.44, 0.045], [0.12, 0.16, 0.075], LIGHT_NAVY, { edge: 0.02 });
    b.ell([0.55 * s, 0.34, -0.04], [0.16, 0.26, 0.075], { bone: `wing${side}2`, color: WING_MID, k: 0.04 });
    b.ell([0.55 * s, 0.13, -0.05], [0.11, 0.16, 0.06], { bone: `wing${side}2`, color: DEEP, k: 0.035 });
    b.ell([0.67 * s, 0.21, -0.05], [0.09, 0.15, 0.055], { bone: `wing${side}2`, color: WING_MID, k: 0.03 });
    b.ell([0.45 * s, 0.17, -0.055], [0.1, 0.14, 0.055], { bone: `wing${side}2`, color: LIGHT_NAVY, k: 0.03 });
    b.pEll([0.6 * s, 0.15, 0.005], [0.12, 0.13, 0.045], 0x4b68a8, { edge: 0.02 });
  }

  // Short feathered tail
  b.ell([0, 0.3, -0.26], [0.12, 0.1, 0.13], { bone: 'tail1', color: DEEP, k: 0.04 });
  b.ell([0, 0.25, -0.36], [0.09, 0.07, 0.1], { bone: 'tail2', color: WING_MID, k: 0.035 });
  b.cone([0, 0.22, -0.4], [0, 0.18, -0.5], 0.07, 0.02, { bone: 'tail3', color: LIGHT_NAVY, k: 0.03 });

  // Front legs and talons, tucked hind legs
  for (const s of [1, -1]) {
    const side = s > 0 ? 'L' : 'R';
    b.cone([0.13 * s, 0.36, 0.12], [0.13 * s, 0.2, 0.14], 0.075, 0.06, {
      bone: `fore${side}Upper`,
      color: 0xcdddf5,
      k: 0.035,
    });
    b.cone([0.13 * s, 0.2, 0.14], [0.13 * s, 0.075, 0.16], 0.06, 0.05, {
      bone: `fore${side}Lower`,
      color: 0xb7cbe8,
      k: 0.03,
    });
    b.ell([0.13 * s, 0.055, 0.17], [0.085, 0.055, 0.1], { bone: `fore${side}Paw`, color: TALON, k: 0.028 });
    for (const dx of [-0.045, 0, 0.045]) {
      b.ell([(0.13 + dx) * s, 0.04, 0.24], [0.028, 0.03, 0.06], {
        bone: `fore${side}Paw`,
        color: TALON,
        k: 0.02,
      });
    }
    b.cone([0.11 * s, 0.3, 0], [0.11 * s, 0.16, 0.03], 0.06, 0.045, {
      bone: `hind${side}Upper`,
      color: DEEP,
      k: 0.03,
    });
    b.cone([0.11 * s, 0.16, 0.03], [0.11 * s, 0.08, 0.06], 0.045, 0.038, {
      bone: `hind${side}Lower`,
      color: DEEP,
      k: 0.028,
    });
    b.ell([0.11 * s, 0.05, 0.08], [0.065, 0.05, 0.085], { bone: `hind${side}Paw`, color: DEEP, k: 0.025 });
  }

  // Jaw underside
  b.ell([0, 0.77, 0.2], [0.06, 0.03, 0.05], { bone: 'jaw', color: DEEP, k: 0.02 });

  return {
    parts: b.parts,
    paints: b.paints,
    bones,
    weightSigma: 0.06,
    height: 1.35,
    radius: 0.55,
    bakeCell: 0.028,
    colorEdge: 0.015,
    decimateTo: 6600,
  };
}

// ---------------------------------------------------------------------------
// Mammoss
// ---------------------------------------------------------------------------

function mammossDef(): SculptDef {
  const bones: BoneDef[] = [];
  const b = makeBuilder(bones);
  const COAT = 0x8f6644;
  const COAT_LIGHT = 0xa87c56;
  const COAT_CREAM = 0xb98e66;
  const COAT_DARK = 0x7a573a;
  const TIP_DARK = 0x4f3420;
  const TIP_MID = 0x60402a;
  const UNDER = 0x63452e;
  const FOOT = 0x5b3c26;
  const TOE = 0xe9d5b0;
  const TRUNK = 0xb38960;
  const TRUNK_DARK = 0x9c724e;
  const TUSK = 0xfff1d0;
  const CHEEK = 0xf29d96;
  const MOSS_DARK = 0x5e7a30;
  const MOSS = 0x748c34;
  const MOSS_LIGHT = 0x88a63e;
  const MOSS_SPRING = 0x93b84a;
  const CUSHION = 0x8fbd4a;

  b.bone('root', null, [0, 0, 0]);
  b.bone('hips', 'root', [0, 0.94, -0.3]);
  b.bone('spine', 'hips', [0, 0.98, -0.04]);
  b.bone('chest', 'spine', [0, 1.04, 0.2]);
  b.bone('neck', 'chest', [0, 1.08, 0.32]);
  b.bone('head', 'neck', [0, 1.1, 0.42]);
  b.bone('jaw', 'head', [0, 0.9, 0.82]);
  b.bone('trunk1', 'head', [0, 1.02, 0.86]);
  b.bone('trunk2', 'trunk1', [0, 0.88, 1.0]);
  b.bone('trunk3', 'trunk2', [0, 0.755, 1.09]);
  b.bone('trunk4', 'trunk3', [0, 0.92, 1.2]);
  b.bone('earL1', 'head', [0.58, 1.26, 0.42]);
  b.bone('earL2', 'earL1', [0.68, 1.32, 0.42]);
  b.bone('earR1', 'head', [-0.58, 1.26, 0.42]);
  b.bone('earR2', 'earR1', [-0.68, 1.32, 0.42]);
  for (const s of [1, -1]) {
    const side = s > 0 ? 'L' : 'R';
    b.bone(`fore${side}Upper`, 'chest', [0.34 * s, 0.64, 0.26]);
    b.bone(`fore${side}Lower`, `fore${side}Upper`, [0.34 * s, 0.34, 0.28]);
    b.bone(`fore${side}Paw`, `fore${side}Lower`, [0.34 * s, 0.1, 0.32]);
    b.bone(`hind${side}Upper`, 'hips', [0.36 * s, 0.62, -0.4]);
    b.bone(`hind${side}Lower`, `hind${side}Upper`, [0.36 * s, 0.34, -0.4]);
    b.bone(`hind${side}Paw`, `hind${side}Lower`, [0.36 * s, 0.1, -0.36]);
  }
  b.bone('tail1', 'hips', [0, 0.9, -0.72]);
  b.bone('tail2', 'tail1', [0, 0.82, -0.84]);
  b.bone('tail3', 'tail2', [0, 0.7, -0.88]);

  const curl = (
    base: Vec3,
    mid: Vec3,
    tip: Vec3,
    r0: number,
    r1: number,
    color: number,
    colorTip: number | null,
    bone: string,
    k = 0.04,
    bulge = 0,
    tipPaintH = 0.105
  ) => {
    const ctrl: Vec3 = [
      2 * mid[0] - 0.5 * (base[0] + tip[0]),
      2 * mid[1] - 0.5 * (base[1] + tip[1]),
      2 * mid[2] - 0.5 * (base[2] + tip[2]),
    ];
    b.bent(base, ctrl, tip, r0, r1, { bone, color, k });
    if (bulge > 0) b.ell(mid, [bulge, bulge * 1.08, bulge], { bone, color, k: 0.045 });
    if (colorTip !== null) {
      const pr = Math.max(r0 * 0.62, bulge * 0.86);
      b.pEll(
        [tip[0] * 0.97 + mid[0] * 0.03, tip[1] + tipPaintH * 0.95, tip[2] * 0.97 + mid[2] * 0.03],
        [pr, tipPaintH, pr],
        colorTip,
        { edge: 0.03 }
      );
    }
  };

  const coatLock = (
    deg: number,
    baseY: number,
    baseR: number,
    midR: number,
    tipR: number,
    tipY: number,
    r: number,
    colTop: number,
    colTip: number,
    bone: string
  ) => {
    const a = (deg * Math.PI) / 180;
    const ux = Math.sin(a);
    const uz = Math.cos(a);
    const zc = -0.06;
    const base: Vec3 = [ux * baseR, baseY, zc + uz * baseR];
    const mid: Vec3 = [ux * midR, (baseY + tipY) * 0.5 + 0.02, zc + uz * midR];
    const tip: Vec3 = [ux * tipR, tipY, zc + uz * tipR];
    curl(base, mid, tip, r, 0.028, colTop, colTip, bone, 0.04, r * 0.92, 0.105);
  };

  // Round, short body with the head taking up half of it.
  b.ell([0, 0.94, -0.3], [0.6, 0.55, 0.52], { bone: 'hips', color: COAT_DARK, k: 0.1 });
  b.ell([0, 0.98, -0.02], [0.64, 0.58, 0.56], { bone: 'spine', color: COAT, k: 0.1 });
  b.ell([0, 1.02, 0.2], [0.58, 0.54, 0.46], { bone: 'chest', color: COAT, k: 0.1 });
  b.ell([0, 0.64, -0.02], [0.5, 0.3, 0.48], { bone: 'hips', color: UNDER, k: 0.08 });
  b.ell([0, 1.1, 0.42], [0.57, 0.55, 0.5], { bone: 'head', color: COAT, k: 0.08 });
  b.ell([0, 1.44, 0.32], [0.45, 0.33, 0.42], { bone: 'head', color: COAT_LIGHT, k: 0.1 });
  b.ell([0, 1.0, 0.8], [0.31, 0.26, 0.24], { bone: 'head', color: COAT_LIGHT, k: 0.08 });
  for (const s of [1, -1]) {
    b.ell([0.4 * s, 1.0, 0.58], [0.22, 0.2, 0.22], { bone: 'head', color: COAT_LIGHT, k: 0.07 });
    b.pEll([0.38 * s, 0.99, 0.79], [0.13, 0.085, 0.06], CHEEK, { edge: 0.05 });
  }
  b.ell([0, 0.95, 0.34], [0.5, 0.36, 0.36], { bone: 'chest', color: COAT, k: 0.1 });

  // Small lower jaw under the trunk.
  b.ell([0, 0.86, 0.86], [0.2, 0.12, 0.17], { bone: 'jaw', color: COAT_DARK, k: 0.05 });

  // Short trunk curling up at the tip.
  b.cone([0, 1.02, 0.86], [0, 0.86, 1.0], 0.22, 0.16, { bone: 'trunk1', color: TRUNK, k: 0.06 });
  b.cone([0, 0.86, 1.0], [0, 0.755, 1.08], 0.16, 0.125, { bone: 'trunk2', color: 0xa07a58, k: 0.035 });
  b.bent([0, 0.755, 1.08], [0, 0.735, 1.17], [0, 0.88, 1.21], 0.125, 0.095, {
    bone: 'trunk3',
    color: 0x9a7252,
    k: 0.03,
  });
  b.bent([0, 0.88, 1.21], [0, 1.03, 1.22], [0, 1.085, 1.13], 0.095, 0.068, {
    bone: 'trunk4',
    color: TRUNK_DARK,
    k: 0.025,
  });
  b.ell([0, 1.068, 1.148], [0.072, 0.07, 0.066], { bone: 'trunk4', color: TRUNK_DARK, k: 0.025 });
  b.pEll([0.02, 1.075, 1.207], [0.018, 0.012, 0.018], 0x4d2f1e, { edge: 0.012, mirror: true });

  // Two tiny cream tusk buttons flanking the trunk.
  for (const s of [1, -1]) {
    const rot = qE(0, 0.25 * s, -0.22 * s);
    b.ell([0.21 * s, 0.91, 0.955], [0.082, 0.072, 0.07], { bone: 'jaw', color: TUSK, k: 0.018, rot });
  }

  // Small furry ears with a rosy inner hollow.
  for (const s of [1, -1]) {
    const side = s > 0 ? 'L' : 'R';
    const rot = qE(0.1, 0.36 * s, -0.16 * s);
    b.ell([0.58 * s, 1.26, 0.43], [0.18, 0.195, 0.085], { bone: `ear${side}1`, color: COAT_DARK, k: 0.05, rot });
    b.pEll([0.605 * s, 1.26, 0.505], [0.1, 0.12, 0.04], 0xd8a58a, { edge: 0.03, rot });
    b.ell([0.67 * s, 1.35, 0.41], [0.09, 0.09, 0.065], { bone: `ear${side}2`, color: COAT_DARK, k: 0.04, rot });
    curl(
      [0.67 * s, 1.39, 0.41],
      [0.75 * s, 1.39, 0.38],
      [0.75 * s, 1.3, 0.37],
      0.05,
      0.016,
      COAT_LIGHT,
      TIP_MID,
      `ear${side}2`,
      0.03,
      0.05,
      0.07
    );
    curl(
      [0.65 * s, 1.2, 0.42],
      [0.72 * s, 1.16, 0.39],
      [0.72 * s, 1.09, 0.37],
      0.045,
      0.016,
      COAT_DARK,
      TIP_MID,
      `ear${side}2`,
      0.03,
      0.045,
      0.07
    );
  }

  // Fluffy topknot of hair on the high domed head.
  b.ell([0, 1.68, 0.24], [0.3, 0.16, 0.28], { bone: 'head', color: COAT_LIGHT, k: 0.07 });
  curl([0, 1.72, 0.24], [0.02, 1.85, 0.25], [0.05, 1.97, 0.18], 0.15, 0.02, 0xcfaa7c, null, 'head', 0.05, 0.125, 0.1);
  curl(
    [-0.13, 1.7, 0.3],
    [-0.21, 1.82, 0.34],
    [-0.17, 1.93, 0.31],
    0.115,
    0.02,
    0xc29568,
    null,
    'head',
    0.05,
    0.1,
    0.095
  );
  curl([0.14, 1.7, 0.28], [0.24, 1.81, 0.3], [0.3, 1.9, 0.23], 0.12, 0.02, 0xd2ab7c, null, 'head', 0.05, 0.1, 0.095);
  curl(
    [0, 1.68, 0.14],
    [-0.04, 1.82, 0.06],
    [-0.02, 1.94, 0.02],
    0.13,
    0.02,
    0xbd8f62,
    null,
    'head',
    0.05,
    0.11,
    0.095
  );
  curl([0.18, 1.68, 0.16], [0.3, 1.78, 0.14], [0.36, 1.86, 0.1], 0.11, 0.02, 0xc79c6e, null, 'head', 0.05, 0.09, 0.09);
  curl(
    [-0.18, 1.68, 0.18],
    [-0.28, 1.77, 0.2],
    [-0.34, 1.84, 0.24],
    0.11,
    0.02,
    0xc99f72,
    null,
    'head',
    0.05,
    0.09,
    0.09
  );
  curl([0, 1.66, 0.36], [0.07, 1.76, 0.46], [0.0, 1.86, 0.44], 0.105, 0.02, 0xd6b082, null, 'head', 0.05, 0.085, 0.09);

  // Little moss cushion on the topknot; the two snowdrops grow from it.
  b.ell([MAMMOSS_CUSHION.x, MAMMOSS_CUSHION.y - 0.015, MAMMOSS_CUSHION.z], [0.175, 0.055, 0.15], {
    bone: 'head',
    color: 0x8fb544,
    k: 0.03,
    rot: qE(-0.12, 0, 0.06),
  });
  b.ell([MAMMOSS_CUSHION.x, MAMMOSS_CUSHION.y, MAMMOSS_CUSHION.z], [0.155, 0.062, 0.135], {
    bone: 'head',
    color: CUSHION,
    k: 0.035,
    rot: qE(-0.12, 0, 0.06),
  });
  b.ell([MAMMOSS_CUSHION.x - 0.08, MAMMOSS_CUSHION.y + 0.03, MAMMOSS_CUSHION.z + 0.03], [0.075, 0.045, 0.07], {
    bone: 'head',
    color: MOSS_LIGHT,
    k: 0.03,
  });

  // Shaggy coat: overlapping chunky pointed locks from the shoulders to the ankles, two tones with dark tips.
  b.ell([0, 0.88, -0.06], [0.6, 0.38, 0.52], { bone: 'spine', color: COAT_DARK, k: 0.08 });
  const mainLocks: [number, number, number, number, number, number, number, number, string][] = [
    [-180, 0.97, 0.5, 0.62, 0.58, 0.2, 0.145, COAT_DARK, 'hips'],
    [-155, 0.98, 0.52, 0.65, 0.6, 0.24, 0.15, COAT, 'hips'],
    [-128, 1.0, 0.54, 0.68, 0.63, 0.2, 0.145, COAT_LIGHT, 'hips'],
    [-102, 1.02, 0.55, 0.69, 0.64, 0.26, 0.155, COAT_DARK, 'spine'],
    [-76, 1.04, 0.54, 0.68, 0.63, 0.21, 0.15, COAT, 'spine'],
    [-50, 1.02, 0.54, 0.66, 0.62, 0.25, 0.145, COAT_LIGHT, 'chest'],
    [-24, 1.0, 0.5, 0.62, 0.57, 0.2, 0.15, COAT, 'chest'],
    [0, 0.98, 0.46, 0.6, 0.55, 0.24, 0.15, COAT_DARK, 'chest'],
    [24, 1.0, 0.5, 0.62, 0.57, 0.26, 0.145, COAT_LIGHT, 'chest'],
    [50, 1.02, 0.54, 0.66, 0.62, 0.21, 0.15, COAT, 'chest'],
    [76, 1.04, 0.55, 0.68, 0.63, 0.25, 0.15, COAT_DARK, 'spine'],
    [102, 1.02, 0.55, 0.69, 0.64, 0.2, 0.155, COAT_LIGHT, 'spine'],
    [128, 1.0, 0.54, 0.68, 0.63, 0.26, 0.145, COAT, 'hips'],
    [155, 0.98, 0.52, 0.65, 0.6, 0.22, 0.15, COAT_LIGHT, 'hips'],
  ];
  for (const l of mainLocks) {
    coatLock(l[0], l[1], l[2], l[3], l[4], l[5], l[6], l[7], TIP_DARK, l[8]);
  }
  const upperLocks: [number, number, number, number, number, number, number, number, string][] = [
    [-168, 1.08, 0.46, 0.58, 0.55, 0.62, 0.12, COAT_LIGHT, 'hips'],
    [-141, 1.12, 0.5, 0.63, 0.6, 0.66, 0.125, COAT, 'hips'],
    [-115, 1.14, 0.52, 0.66, 0.62, 0.6, 0.12, COAT_LIGHT, 'spine'],
    [-89, 1.15, 0.52, 0.66, 0.62, 0.68, 0.13, COAT_CREAM, 'spine'],
    [-63, 1.14, 0.5, 0.64, 0.6, 0.62, 0.12, COAT, 'chest'],
    [-37, 1.12, 0.48, 0.6, 0.57, 0.68, 0.125, COAT_LIGHT, 'chest'],
    [37, 1.12, 0.48, 0.6, 0.57, 0.63, 0.12, COAT_CREAM, 'chest'],
    [63, 1.14, 0.5, 0.64, 0.6, 0.69, 0.13, COAT_LIGHT, 'chest'],
    [89, 1.15, 0.52, 0.66, 0.62, 0.62, 0.12, COAT, 'spine'],
    [115, 1.14, 0.52, 0.66, 0.62, 0.67, 0.125, COAT_LIGHT, 'spine'],
    [141, 1.12, 0.5, 0.63, 0.6, 0.61, 0.12, COAT, 'hips'],
    [168, 1.08, 0.46, 0.58, 0.55, 0.65, 0.12, COAT_LIGHT, 'hips'],
  ];
  for (const l of upperLocks) {
    coatLock(l[0], l[1], l[2], l[3], l[4], l[5], l[6], l[7], TIP_MID, l[8]);
  }

  // Shaggy cheek and jaw fringe framing the face.
  for (const s of [1, -1]) {
    curl(
      [0.5 * s, 1.12, 0.56],
      [0.64 * s, 0.98, 0.57],
      [0.65 * s, 0.7, 0.53],
      0.12,
      0.026,
      COAT_DARK,
      TIP_DARK,
      'head',
      0.045,
      0.112,
      0.095
    );
    curl(
      [0.5 * s, 1.0, 0.62],
      [0.62 * s, 0.82, 0.66],
      [0.6 * s, 0.54, 0.62],
      0.115,
      0.024,
      COAT_LIGHT,
      TIP_DARK,
      'head',
      0.04,
      0.105,
      0.09
    );
    curl(
      [0.38 * s, 0.9, 0.79],
      [0.44 * s, 0.73, 0.85],
      [0.4 * s, 0.5, 0.82],
      0.095,
      0.022,
      COAT,
      TIP_DARK,
      'head',
      0.04,
      0.088,
      0.085
    );
  }
  curl([0, 0.84, 0.8], [0, 0.71, 0.86], [0, 0.5, 0.82], 0.085, 0.02, COAT_DARK, TIP_DARK, 'jaw', 0.035, 0.078, 0.08);

  // Stubby legs and round feet, mostly hidden by the coat.
  for (const s of [1, -1]) {
    const side = s > 0 ? 'L' : 'R';
    b.cone([0.34 * s, 0.66, 0.26], [0.34 * s, 0.34, 0.28], 0.2, 0.18, {
      bone: `fore${side}Upper`,
      color: COAT_DARK,
      k: 0.05,
    });
    b.cone([0.34 * s, 0.34, 0.28], [0.34 * s, 0.14, 0.3], 0.18, 0.16, {
      bone: `fore${side}Lower`,
      color: 0x7a583a,
      k: 0.04,
    });
    b.ell([0.34 * s, 0.105, 0.34], [0.2, 0.095, 0.24], { bone: `fore${side}Paw`, color: FOOT, k: 0.04 });
    for (const dx of [-0.09, 0, 0.09]) {
      b.ell([(0.34 + dx) * s, 0.065, 0.555], [0.05, 0.045, 0.055], { bone: `fore${side}Paw`, color: TOE, k: 0.02 });
    }
    b.cone([0.36 * s, 0.62, -0.4], [0.36 * s, 0.34, -0.4], 0.2, 0.18, {
      bone: `hind${side}Upper`,
      color: COAT_DARK,
      k: 0.05,
    });
    b.cone([0.36 * s, 0.34, -0.4], [0.36 * s, 0.14, -0.38], 0.18, 0.16, {
      bone: `hind${side}Lower`,
      color: 0x7a583a,
      k: 0.04,
    });
    b.ell([0.36 * s, 0.105, -0.34], [0.21, 0.095, 0.24], { bone: `hind${side}Paw`, color: FOOT, k: 0.04 });
    for (const dx of [-0.09, 0, 0.09]) {
      b.ell([(0.36 + dx) * s, 0.065, -0.125], [0.05, 0.045, 0.055], { bone: `hind${side}Paw`, color: TOE, k: 0.02 });
    }
  }

  // Soft uneven moss blanket draped over the back, olive to spring green.
  b.ell([0, 1.5, 0.13], [0.44, 0.105, 0.23], { bone: 'chest', color: MOSS, k: 0.05, rot: qE(0.22, 0, 0) });
  b.ell([0, 1.57, -0.1], [0.5, 0.115, 0.26], { bone: 'spine', color: MOSS_LIGHT, k: 0.055 });
  b.ell([0, 1.53, -0.34], [0.47, 0.12, 0.25], { bone: 'spine', color: MOSS, k: 0.055 });
  b.ell([0, 1.42, -0.56], [0.4, 0.115, 0.23], { bone: 'hips', color: MOSS_DARK, k: 0.05, rot: qE(-0.42, 0, 0) });
  for (const s of [1, -1]) {
    b.ell([0.33 * s, 1.43, 0.1], [0.21, 0.095, 0.22], { bone: 'chest', color: MOSS_LIGHT, k: 0.05 });
    b.ell([0.38 * s, 1.4, -0.14], [0.2, 0.095, 0.25], { bone: 'spine', color: MOSS, k: 0.05 });
    b.ell([0.38 * s, 1.38, -0.4], [0.19, 0.095, 0.23], { bone: 'hips', color: MOSS_DARK, k: 0.05 });
    b.ell([0.25 * s, 1.58, 0.04], [0.15, 0.07, 0.15], { bone: 'spine', color: MOSS_SPRING, k: 0.045 });
    b.ell([0.22 * s, 1.59, -0.24], [0.14, 0.07, 0.13], { bone: 'spine', color: MOSS, k: 0.045 });
  }
  b.ell([0.12, 1.66, -0.08], [0.14, 0.06, 0.12], { bone: 'spine', color: MOSS_LIGHT, k: 0.04 });
  b.ell([-0.18, 1.65, -0.3], [0.13, 0.06, 0.11], { bone: 'spine', color: MOSS, k: 0.04 });
  b.ell([0.06, 1.59, -0.52], [0.13, 0.06, 0.1], { bone: 'hips', color: MOSS_LIGHT, k: 0.04 });
  b.ell([-0.3, 1.61, 0.03], [0.11, 0.05, 0.11], { bone: 'chest', color: MOSS_SPRING, k: 0.04 });
  b.ell([0.18, 1.66, 0.08], [0.1, 0.05, 0.1], { bone: 'chest', color: MOSS, k: 0.04 });
  b.ell([0.28, 1.55, -0.36], [0.11, 0.055, 0.1], { bone: 'hips', color: MOSS_SPRING, k: 0.04 });
  b.ell([-0.12, 1.58, -0.5], [0.1, 0.05, 0.09], { bone: 'hips', color: MOSS_DARK, k: 0.04 });

  // Ragged fringe hanging from the blanket edges.
  const fringe: [number, number, number, number, number, number, number, number][] = [
    [0.49, 1.36, 0.14, 0.58, 1.1, 0.16, MOSS, 0.075],
    [0.52, 1.34, -0.04, 0.62, 1.08, -0.04, MOSS_DARK, 0.07],
    [0.53, 1.32, -0.24, 0.63, 1.06, -0.24, MOSS_LIGHT, 0.075],
    [0.5, 1.3, -0.44, 0.58, 1.06, -0.44, MOSS_SPRING, 0.07],
    [0.36, 1.26, -0.62, 0.4, 0.98, -0.66, MOSS_DARK, 0.075],
  ];
  for (const s of [1, -1]) {
    for (let i = 0; i < fringe.length; i++) {
      const f = fringe[i];
      curl(
        [f[0] * s, f[1], f[2]],
        [f[3] * s, (f[1] + f[4]) * 0.5 + 0.02, (f[2] + f[5]) * 0.5],
        [f[3] * s, f[4], f[5]],
        f[7],
        0.02,
        f[6],
        null,
        'spine',
        0.04,
        0.055,
        0.1
      );
    }
  }
  curl([0, 1.36, -0.68], [0, 1.22, -0.74], [0, 1.02, -0.72], 0.08, 0.022, MOSS_DARK, null, 'hips', 0.04, 0.068, 0.1);
  curl([0.2, 1.34, -0.64], [0.22, 1.18, -0.7], [0.2, 0.98, -0.68], 0.07, 0.02, MOSS, null, 'hips', 0.04, 0.06, 0.1);
  curl(
    [-0.2, 1.34, -0.64],
    [-0.22, 1.2, -0.7],
    [-0.2, 1.02, -0.68],
    0.07,
    0.02,
    MOSS_LIGHT,
    null,
    'hips',
    0.04,
    0.06,
    0.1
  );

  // Small tufts on the blanket.
  curl(
    [0.2, 1.66, -0.12],
    [0.24, 1.72, -0.1],
    [0.27, 1.79, -0.08],
    0.035,
    0.01,
    MOSS_LIGHT,
    null,
    'spine',
    0.03,
    0.03,
    0.06
  );
  curl(
    [-0.12, 1.65, -0.36],
    [-0.16, 1.71, -0.38],
    [-0.18, 1.78, -0.38],
    0.032,
    0.01,
    MOSS_SPRING,
    null,
    'spine',
    0.03,
    0.028,
    0.06
  );
  curl([0.2, 1.57, -0.5], [0.25, 1.63, -0.52], [0.28, 1.7, -0.52], 0.032, 0.01, MOSS, null, 'hips', 0.03, 0.028, 0.06);
  curl(
    [-0.26, 1.62, 0.06],
    [-0.31, 1.68, 0.08],
    [-0.34, 1.75, 0.08],
    0.03,
    0.01,
    MOSS_LIGHT,
    null,
    'chest',
    0.03,
    0.027,
    0.06
  );

  // Shaggy tail tuft.
  curl(
    [0, 0.92, -0.72],
    [0.02, 0.82, -0.84],
    [0.05, 0.68, -0.88],
    0.12,
    0.024,
    COAT_DARK,
    TIP_DARK,
    'tail1',
    0.045,
    0.105,
    0.09
  );
  curl(
    [0.14, 0.88, -0.72],
    [0.22, 0.8, -0.8],
    [0.22, 0.7, -0.84],
    0.085,
    0.02,
    COAT,
    TIP_DARK,
    'tail2',
    0.04,
    0.075,
    0.08
  );
  curl(
    [-0.14, 0.88, -0.72],
    [-0.22, 0.8, -0.8],
    [-0.21, 0.72, -0.83],
    0.085,
    0.02,
    COAT_LIGHT,
    TIP_DARK,
    'tail3',
    0.04,
    0.075,
    0.08
  );

  return {
    parts: b.parts,
    paints: b.paints,
    bones,
    weightSigma: 0.1,
    height: 2.0,
    radius: 1.0,
    bakeCell: 0.03,
    colorEdge: 0.018,
    decimateTo: 6900,
  };
}

// ---------------------------------------------------------------------------
// Queen of Frostpeak
// ---------------------------------------------------------------------------

function frostQueenDef(): SculptDef {
  const bones: BoneDef[] = [];
  const b = makeBuilder(bones);
  const FACE = 0x77b4ec;
  const FACE_LIGHT = 0x95c9f5;
  const HAIR = 0xf7fcff;
  const HAIR_SHADE = 0xcfe9fb;
  const BODICE = 0xb6e0fb;
  const TIER1_BODY = 0xb6e0fb;
  const TIER1_TIP = 0x7cc8f6;
  const TIER1_RIDGE = 0xeaf8ff;
  const TIER2_BODY = 0x4ea3ee;
  const TIER2_TIP = 0x2572d0;
  const TIER2_RIDGE = 0x9bd9ff;
  const TIER3_BODY = 0x2f7fdc;
  const TIER3_TIP = 0x113596;
  const TIER3_RIDGE = 0x6fc2f6;
  const CORE = 0x3f7fd0;
  const FEATHER_WHITE = 0xeefaff;
  const FEATHER_PALE = 0x93d2fb;
  const FEATHER_BLUE = 0x5fb2ee;
  const SLEEVE = 0xa9dcfb;
  const SLEEVE_SHADE = 0x86c4f0;
  const CRYSTAL_LIGHT = 0xc2ecff;
  const CRYSTAL_MID = 0x5aa8ee;
  const CRYSTAL_DEEP = 0x1e56c4;

  b.bone('root', null, [0, 0, 0]);
  b.bone('hips', 'root', [0, 2.2, 0]);
  b.bone('spine', 'hips', [0, 2.6, 0]);
  b.bone('chest', 'spine', [0, 3.0, 0.01]);
  b.bone('neck', 'chest', [0, 3.28, 0.03]);
  b.bone('head', 'neck', [0, 3.6, 0.05]);
  b.bone('jaw', 'head', [0, 3.36, 0.2]);
  b.bone('foreLUpper', 'chest', [0.38, 3.1, 0.02]);
  b.bone('foreLLower', 'foreLUpper', [0.52, 2.84, 0.08]);
  b.bone('foreLPaw', 'foreLLower', [0.58, 2.58, 0.2]);
  b.bone('foreRUpper', 'chest', [-0.38, 3.1, 0.02]);
  b.bone('foreRLower', 'foreRUpper', [-0.64, 2.88, 0.2]);
  b.bone('foreRPaw', 'foreRLower', [-0.96, 2.7, 0.46]);
  for (const s of [1, -1]) {
    const side = s > 0 ? 'L' : 'R';
    b.bone(`hind${side}Upper`, 'hips', [0.2 * s, 1.8, 0]);
    b.bone(`hind${side}Lower`, `hind${side}Upper`, [0.2 * s, 1.3, 0]);
    b.bone(`hind${side}Paw`, `hind${side}Lower`, [0.2 * s, 0.85, 0]);
  }
  b.bone('tail1', 'hips', [0, 2.0, -0.5]);
  b.bone('tail2', 'tail1', [0, 1.7, -0.8]);
  b.bone('tail3', 'tail2', [0, 1.35, -0.9]);
  b.bone('hairL1', 'head', [0.3, 3.68, -0.1]);
  b.bone('hairL2', 'hairL1', [0.46, 3.3, -0.38]);
  b.bone('hairL3', 'hairL2', [0.54, 2.82, -0.52]);
  b.bone('hairR1', 'head', [-0.3, 3.68, -0.1]);
  b.bone('hairR2', 'hairR1', [-0.46, 3.3, -0.38]);
  b.bone('hairR3', 'hairR2', [-0.54, 2.82, -0.52]);
  b.bone('hairB1', 'head', [0, 3.74, -0.18]);
  b.bone('hairB2', 'hairB1', [0, 3.28, -0.46]);
  b.bone('hairB3', 'hairB2', [0, 2.74, -0.58]);
  b.bone('gownF', 'hips', [0, 1.9, 0.86]);
  b.bone('gownB', 'hips', [0, 1.9, -0.86]);
  b.bone('gownL', 'hips', [0.86, 1.9, 0]);
  b.bone('gownR', 'hips', [-0.86, 1.9, 0]);
  b.bone('gownFL', 'hips', [0.62, 1.84, 0.62]);
  b.bone('gownFR', 'hips', [-0.62, 1.84, 0.62]);
  b.bone('gownBL', 'hips', [0.62, 1.84, -0.62]);
  b.bone('gownBR', 'hips', [-0.62, 1.84, -0.62]);

  const gownBone = (a: number): string => {
    const x = Math.sin(a);
    const z = Math.cos(a);
    if (x > 0.35 && z > 0.35) return 'gownFL';
    if (x < -0.35 && z > 0.35) return 'gownFR';
    if (x > 0.35 && z < -0.35) return 'gownBL';
    if (x < -0.35 && z < -0.35) return 'gownBR';
    if (z > 0.35) return 'gownF';
    if (z < -0.35) return 'gownB';
    return x > 0 ? 'gownL' : 'gownR';
  };

  // Flat leaf with a raised centre ridge and a pointed, slightly lifted tip.
  const leaf = (
    base: Vec3,
    tip: Vec3,
    normal: Vec3,
    w: number,
    t: number,
    colBody: number,
    colTip: number,
    colRidge: number,
    bone: string,
    k = 0.03
  ) => {
    const dx = tip[0] - base[0];
    const dy = tip[1] - base[1];
    const dz = tip[2] - base[2];
    const L = Math.hypot(dx, dy, dz);
    const d: Vec3 = [dx / L, dy / L, dz / L];
    const dn = d[0] * normal[0] + d[1] * normal[1] + d[2] * normal[2];
    let n: Vec3 = [normal[0] - d[0] * dn, normal[1] - d[1] * dn, normal[2] - d[2] * dn];
    const nl = Math.hypot(n[0], n[1], n[2]) || 1;
    n = [n[0] / nl, n[1] / nl, n[2] / nl];
    const xl: Vec3 = [d[1] * n[2] - d[2] * n[1], d[2] * n[0] - d[0] * n[2], d[0] * n[1] - d[1] * n[0]];
    const rot = qFromBasis(xl, d, n);
    const P = (s: number, off = 0): Vec3 => [
      base[0] + d[0] * s + n[0] * off,
      base[1] + d[1] * s + n[1] * off,
      base[2] + d[2] * s + n[2] * off,
    ];
    b.ell(P(0.43 * L), [w, 0.46 * L, t], { bone, color: colBody, k, rot });
    b.cone(P(0.72 * L, t * 0.15), P(1.02 * L, t * 0.9), w * 0.66, 0.02, {
      bone,
      color: colTip,
      k: 0.02,
    });
    b.ell(P(0.44 * L, t * 0.68), [w * 0.15, 0.4 * L, t * 0.7], { bone, color: colRidge, k: 0.016, rot });
  };

  const gownTier = (
    count: number,
    phase: number,
    r0: number,
    y0: number,
    r1: number,
    y1: number,
    w: number,
    t: number,
    colBody: number,
    colTip: number,
    colRidge: number
  ) => {
    const dr = r1 - r0;
    const dy = y1 - y0;
    const nl = Math.hypot(dr, dy);
    for (let i = 0; i < count; i++) {
      const a = phase + (i / count) * Math.PI * 2;
      const ux = Math.sin(a);
      const uz = Math.cos(a);
      const base: Vec3 = [ux * r0, y0, uz * r0];
      const tip: Vec3 = [ux * r1, y1, uz * r1];
      const normal: Vec3 = [(ux * -dy) / nl, dr / nl, (uz * -dy) / nl];
      leaf(base, tip, normal, w, t, colBody, colTip, colRidge, gownBone(a), 0.022);
    }
  };

  // Bell gown: three shingled tiers of long petals, 8 over 10 over 12.
  gownTier(12, 0, 0.35, 2.16, 1.53, 0.42, 0.222, 0.072, TIER3_BODY, TIER3_TIP, TIER3_RIDGE);
  gownTier(10, Math.PI / 10, 0.34, 2.24, 1.2, 0.98, 0.22, 0.066, TIER2_BODY, TIER2_TIP, TIER2_RIDGE);
  gownTier(8, 0, 0.35, 2.3, 0.92, 1.5, 0.225, 0.06, TIER1_BODY, TIER1_TIP, TIER1_RIDGE);
  b.cone([0, 2.02, 0], [0, 1.02, 0], 0.25, 0.7, { bone: 'hips', color: CORE, k: 0.02 });

  // Slim hanging crystal under the bell.
  b.cone([0, 1.12, 0.06], [0, 0.74, 0.06], 0.04, 0.105, { bone: 'hips', color: CRYSTAL_MID, k: 0.03 });
  b.ell([0, 0.64, 0.06], [0.11, 0.16, 0.11], { bone: 'hips', color: CRYSTAL_MID, k: 0.02 });
  b.cone([0, 0.58, 0.06], [0, 0.04, 0.06], 0.105, 0.012, { bone: 'hips', color: CRYSTAL_DEEP, k: 0.015 });
  b.pEll([0, 0.7, 0.135], [0.045, 0.2, 0.05], CRYSTAL_LIGHT, { edge: 0.02 });

  // One smooth high-collared ice bodice in a single colour.
  b.ell([0, 2.26, 0], [0.33, 0.36, 0.27], { bone: 'hips', color: BODICE, k: 0.1 });
  b.ell([0, 2.62, 0.01], [0.29, 0.42, 0.235], { bone: 'spine', color: BODICE, k: 0.1 });
  b.ell([0, 2.98, 0.02], [0.36, 0.3, 0.25], { bone: 'chest', color: BODICE, k: 0.1 });
  b.ell([0, 3.2, 0.02], [0.24, 0.17, 0.19], { bone: 'neck', color: BODICE, k: 0.09 });
  b.ell([0, 3.42, -0.1], [0.3, 0.24, 0.13], { bone: 'neck', color: BODICE, k: 0.08, rot: qFromAxis('x', -0.16) });
  for (const s of [1, -1]) {
    b.ell([0.21 * s, 3.42, -0.03], [0.12, 0.24, 0.15], {
      bone: 'neck',
      color: BODICE,
      k: 0.07,
      rot: qE(0, 0, 0.28 * s),
    });
  }
  b.ell([0, 3.3, 0.03], [0.13, 0.17, 0.13], { bone: 'neck', color: 0xbfe6ff, k: 0.06 });

  // Collar of ice feathers: a standing snowflake fan behind the head plus wide shoulders.
  const fanBase: Vec3 = [0, 3.1, -0.3];
  const fanAngles = [-1.42, -0.95, -0.47, 0, 0.47, 0.95, 1.42];
  const fanLens = [0.58, 0.64, 0.7, 0.74, 0.7, 0.64, 0.58];
  for (let i = 0; i < fanAngles.length; i++) {
    const th = fanAngles[i];
    const L = fanLens[i];
    const back = 0.3;
    const d: Vec3 = [Math.sin(th) * Math.cos(back * 0.5), Math.cos(th) * Math.cos(back * 0.5), -Math.sin(back)];
    const dl = Math.hypot(d[0], d[1], d[2]);
    const dir: Vec3 = [d[0] / dl, d[1] / dl, d[2] / dl];
    const start: Vec3 = [fanBase[0] + dir[0] * 0.12, fanBase[1] + dir[1] * 0.12, fanBase[2] + dir[2] * 0.12];
    const end: Vec3 = [start[0] + dir[0] * L, start[1] + dir[1] * L, start[2] + dir[2] * L];
    const body = i % 2 === 0 ? FEATHER_WHITE : FEATHER_PALE;
    const tipCol = i === 3 ? 0xe2f6ff : i % 2 === 0 ? FEATHER_PALE : FEATHER_BLUE;
    leaf(start, end, [0, 0, 1], 0.155 + (i === 3 ? 0.01 : 0), 0.055, body, tipCol, 0xffffff, 'chest', 0.026);
  }
  for (const s of [1, -1]) {
    const shoulder: Vec3 = [0.44, 3.15, 0.0];
    const target: [number, number, number][] = [
      [1.42, 3.86, -0.24],
      [1.74, 3.38, -0.14],
      [1.58, 2.9, 0.0],
      [1.12, 3.3, 0.55],
      [1.28, 3.24, -0.66],
    ];
    for (let i = 0; i < target.length; i++) {
      const tgt = target[i];
      const tip: Vec3 = [tgt[0] * s, tgt[1], tgt[2]];
      const body = i % 2 === 0 ? FEATHER_WHITE : FEATHER_PALE;
      const tipCol = i === 0 ? FEATHER_BLUE : i % 2 === 0 ? FEATHER_PALE : FEATHER_BLUE;
      const normal: Vec3 = i >= 3 ? [0, 0.45, 0.9] : [0, 0.82, 0.57];
      leaf(
        [shoulder[0] * s, shoulder[1], shoulder[2]],
        tip,
        normal,
        0.17,
        0.058,
        body,
        tipCol,
        0xffffff,
        'chest',
        0.026
      );
    }
  }

  // Sleeved arms; the right hand holds the staff.
  b.cone([0.38, 3.1, 0.02], [0.52, 2.84, 0.08], 0.135, 0.105, { bone: 'foreLUpper', color: SLEEVE, k: 0.06 });
  b.cone([0.52, 2.84, 0.08], [0.58, 2.58, 0.2], 0.105, 0.085, { bone: 'foreLLower', color: SLEEVE_SHADE, k: 0.05 });
  b.ell([0.585, 2.55, 0.215], [0.08, 0.095, 0.07], { bone: 'foreLPaw', color: FACE, k: 0.03 });
  b.cone([0.5, 2.76, 0.1], [0.62, 2.42, 0.3], 0.1, 0.025, { bone: 'foreLLower', color: FEATHER_PALE, k: 0.035 });
  b.cone([-0.38, 3.1, 0.02], [-0.64, 2.88, 0.2], 0.135, 0.105, { bone: 'foreRUpper', color: SLEEVE, k: 0.06 });
  b.cone([-0.64, 2.88, 0.2], [-0.96, 2.7, 0.46], 0.105, 0.085, { bone: 'foreRLower', color: SLEEVE_SHADE, k: 0.05 });
  b.ell([-0.97, 2.7, 0.47], [0.1, 0.105, 0.08], { bone: 'foreRPaw', color: FACE, k: 0.03 });
  b.cone([-0.64, 2.8, 0.22], [-0.82, 2.44, 0.5], 0.1, 0.025, { bone: 'foreRLower', color: FEATHER_PALE, k: 0.035 });

  // Calm oval face.
  b.ell([0, 3.6, 0.05], [0.4, 0.44, 0.35], { bone: 'head', color: FACE, k: 0.09 });
  b.ell([0, 3.34, 0.13], [0.21, 0.16, 0.22], { bone: 'head', color: FACE, k: 0.1 });
  b.ell([0, 3.8, 0.03], [0.36, 0.28, 0.31], { bone: 'head', color: FACE, k: 0.1 });
  for (const s of [1, -1]) {
    b.ell([0.2 * s, 3.49, 0.2], [0.15, 0.13, 0.14], { bone: 'head', color: FACE_LIGHT, k: 0.08 });
  }

  // Hair swept back from the brow in three wide smooth strands.
  b.ell([0, 3.78, -0.06], [0.43, 0.32, 0.4], { bone: 'head', color: HAIR, k: 0.08 });
  b.ell([0, 3.62, -0.18], [0.4, 0.34, 0.3], { bone: 'head', color: HAIR_SHADE, k: 0.08 });
  for (const s of [1, -1]) {
    const side = s > 0 ? 'L' : 'R';
    b.ell([0.33 * s, 3.72, 0.0], [0.16, 0.24, 0.28], { bone: 'head', color: HAIR, k: 0.07 });
    b.ell([0.34 * s, 3.64, -0.22], [0.18, 0.3, 0.2], { bone: `hair${side}1`, color: HAIR, k: 0.08 });
    b.ell([0.5 * s, 3.32, -0.42], [0.19, 0.36, 0.15], {
      bone: `hair${side}2`,
      color: HAIR,
      k: 0.07,
      rot: qE(0.28, 0, 0.18 * s),
    });
    b.ell([0.6 * s, 2.84, -0.54], [0.18, 0.36, 0.13], {
      bone: `hair${side}3`,
      color: HAIR_SHADE,
      k: 0.07,
      rot: qE(0.18, 0, 0.06 * s),
    });
    b.cone([0.61 * s, 2.6, -0.55], [0.52 * s, 2.08, -0.48], 0.125, 0.028, {
      bone: `hair${side}3`,
      color: HAIR,
      k: 0.05,
    });
    b.ell([0.56 * s, 2.96, -0.44], [0.1, 0.34, 0.12], {
      bone: `hair${side}3`,
      color: HAIR,
      k: 0.05,
      rot: qE(0.26, 0, 0.1 * s),
    });
  }
  b.ell([0, 3.7, -0.22], [0.27, 0.32, 0.17], { bone: 'hairB1', color: HAIR, k: 0.09 });
  b.ell([0, 3.22, -0.5], [0.27, 0.38, 0.15], { bone: 'hairB2', color: HAIR, k: 0.07, rot: qE(0.25, 0, 0) });
  b.ell([0, 2.7, -0.6], [0.24, 0.36, 0.13], { bone: 'hairB3', color: HAIR_SHADE, k: 0.06, rot: qE(0.1, 0, 0) });
  b.cone([0, 2.5, -0.62], [0, 2.02, -0.54], 0.18, 0.032, { bone: 'hairB3', color: HAIR, k: 0.06 });

  return {
    parts: b.parts,
    paints: b.paints,
    bones,
    weightSigma: 0.14,
    height: 4.6,
    radius: 2.1,
    bakeCell: 0.042,
    colorEdge: 0.02,
    decimateTo: 13250,
  };
}

export const SCULPTS: Record<CreatureId, () => SculptDef> = {
  cinderKit: cinderKitDef,
  cometPup: cometPupDef,
  rippleDrake: rippleDrakeDef,
  fernhop: fernhopDef,
  zephyrPip: zephyrPipDef,
  honeyguard: honeyguardDef,
  meadowGuardian: meadowGuardianDef,
  driftshell: driftshellDef,
  geodig: geodigDef,
  pingwing: pingwingDef,
  caveWarden: caveWardenDef,
  foxfire: foxfireDef,
  basaltusk: basaltuskDef,
  kettletoad: kettletoadDef,
  emberTitan: emberTitanDef,
  glinthare: glinthareDef,
  hushowl: hushowlDef,
  mammoss: mammossDef,
  frostQueen: frostQueenDef,
  duskpaw: duskpawDef,
  lunadust: lunadustDef,
  briarfang: briarfangDef,
  moonthief: moonthiefDef,
  quillcoil: quillcoilDef,
  glyphstone: glyphstoneDef,
  foldwing: foldwingDef,
  reader: readerDef,
};
