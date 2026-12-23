import type { CreatureId } from '../core/contracts.ts';
import type { BoneDef, PaintDef, PartDef, Quat, SculptDef, Shape, Vec3 } from './sdf.ts';
import { qFromAxis, qMul } from './sdf.ts';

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
  pEll(pos: Vec3, r: Vec3, color: number, o?: { rot?: Quat; scale?: Vec3; edge?: number; mirror?: boolean }): void;
  pCone(a: Vec3, b: Vec3, r1: number, r2: number, color: number, o?: { edge?: number; mirror?: boolean }): void;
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
  const bone = (name: string, parent: string | null, rest: Vec3) => {
    bones.push({ name, parent, rest });
  };
  return { parts, paints, bones, ell, cone, cap, bent, torus, pEll, pCone, bone };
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
  b.bone('hips', 'root', [0, 0.43, -0.08]);
  b.bone('spine', 'hips', [0, 0.53, -0.02]);
  b.bone('chest', 'spine', [0, 0.63, 0.04]);
  b.bone('neck', 'chest', [0, 0.76, 0.1]);
  b.bone('head', 'neck', [0, 0.93, 0.13]);
  b.bone('jaw', 'head', [0, 0.81, 0.27]);
  b.bone('earL1', 'head', [0.26, 0.98, 0.0]);
  b.bone('earL2', 'earL1', [0.38, 1.1, -0.12]);
  b.bone('earR1', 'head', [-0.26, 0.98, 0.0]);
  b.bone('earR2', 'earR1', [-0.38, 1.1, -0.12]);
  for (const s of [1, -1]) {
    const side = s > 0 ? 'L' : 'R';
    b.bone(`fore${side}Upper`, 'chest', [0.17 * s, 0.44, 0.17]);
    b.bone(`fore${side}Lower`, `fore${side}Upper`, [0.17 * s, 0.27, 0.18]);
    b.bone(`fore${side}Paw`, `fore${side}Lower`, [0.17 * s, 0.13, 0.19]);
    b.bone(`hind${side}Upper`, 'hips', [0.19 * s, 0.42, -0.12]);
    b.bone(`hind${side}Lower`, `hind${side}Upper`, [0.2 * s, 0.25, -0.1]);
    b.bone(`hind${side}Paw`, `hind${side}Lower`, [0.2 * s, 0.12, -0.04]);
  }
  b.bone('tail1', 'hips', [0, 0.44, -0.25]);
  b.bone('tail2', 'tail1', [0.22, 0.58, -0.42]);
  b.bone('tail3', 'tail2', [0.46, 0.76, -0.48]);
  b.bone('tail4', 'tail3', [0.42, 1.02, -0.45]);
  b.bone('tail5', 'tail4', [0.24, 0.92, -0.42]);

  // Torso
  b.ell([0, 0.44, -0.1], [0.23, 0.21, 0.24], { bone: 'hips', color: BLUE, k: 0.07 });
  b.ell([0, 0.58, 0.02], [0.235, 0.225, 0.245], { bone: 'chest', color: BLUE, k: 0.08 });
  b.ell([0, 0.74, 0.09], [0.19, 0.17, 0.19], { bone: 'neck', color: BLUE, k: 0.08 });

  // White belly plates
  b.ell([0, 0.42, 0.185], [0.172, 0.1, 0.115], { bone: 'spine', color: BELLY, k: 0.022 });
  b.ell([0, 0.52, 0.205], [0.188, 0.09, 0.12], { bone: 'spine', color: BELLY, k: 0.022 });
  b.ell([0, 0.62, 0.205], [0.188, 0.085, 0.115], { bone: 'chest', color: BELLY, k: 0.022 });
  b.ell([0, 0.715, 0.16], [0.165, 0.078, 0.105], { bone: 'chest', color: BELLY, k: 0.025 });
  b.ell([0, 0.79, 0.25], [0.12, 0.065, 0.13], { bone: 'neck', color: BELLY, k: 0.035 });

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
  b.cone([0, 0.55, -0.2], [0, 0.72, -0.47], 0.09, 0.036, { bone: 'spine', color: FRILL, k: 0.032 });
  b.cone([0.48, 0.76, -0.5], [0.72, 0.9, -0.49], 0.075, 0.032, { bone: 'tail3', color: FRILL, k: 0.03 });
  b.cone([0.48, 1.04, -0.46], [0.66, 1.3, -0.46], 0.072, 0.03, { bone: 'tail4', color: FRILL, k: 0.03 });
  b.cone([0.35, 0.82, -0.46], [0.5, 1.02, -0.46], 0.06, 0.028, { bone: 'tail4', color: FRILL, k: 0.028 });

  // Legs
  for (const s of [1, -1]) {
    const side = s > 0 ? 'L' : 'R';
    const x = s * 0.17;
    b.cone([x, 0.44, 0.17], [x, 0.27, 0.18], 0.098, 0.08, { bone: `fore${side}Upper`, color: BLUE, k: 0.055 });
    b.cone([x, 0.27, 0.18], [x, 0.135, 0.19], 0.08, 0.066, { bone: `fore${side}Lower`, color: BLUE, k: 0.04 });
    b.ell([x, 0.082, 0.22], [0.102, 0.082, 0.13], { bone: `fore${side}Paw`, color: BLUE, k: 0.035 });
    b.ell([x, 0.06, 0.33], [0.075, 0.048, 0.045], { bone: `fore${side}Paw`, color: CREAM_TOE, k: 0.025 });
    const hx = s * 0.19;
    b.ell([hx, 0.4, -0.12], [0.142, 0.172, 0.172], { bone: `hind${side}Upper`, color: BLUE, k: 0.065 });
    b.cone([hx, 0.33, -0.1], [hx, 0.135, -0.05], 0.088, 0.068, { bone: `hind${side}Lower`, color: BLUE, k: 0.04 });
    b.ell([hx, 0.082, -0.02], [0.108, 0.082, 0.15], { bone: `hind${side}Paw`, color: BLUE, k: 0.04 });
    b.ell([hx, 0.06, 0.1], [0.078, 0.048, 0.045], { bone: `hind${side}Paw`, color: CREAM_TOE, k: 0.025 });
  }

  // Spiral tail
  b.ell([0, 0.44, -0.25], [0.125, 0.125, 0.125], { bone: 'tail1', color: BLUE, k: 0.06 });
  const spiral: [number, number, number, number, string][] = [
    [0.22, 0.58, -0.42, 0.115, 'tail2'],
    [0.32, 0.62, -0.45, 0.108, 'tail2'],
    [0.4, 0.68, -0.47, 0.104, 'tail2'],
    [0.47, 0.77, -0.47, 0.098, 'tail3'],
    [0.52, 0.86, -0.47, 0.094, 'tail3'],
    [0.5, 0.95, -0.46, 0.088, 'tail3'],
    [0.46, 1.04, -0.45, 0.084, 'tail4'],
    [0.38, 1.07, -0.44, 0.078, 'tail4'],
    [0.3, 1.08, -0.43, 0.074, 'tail4'],
    [0.24, 1.02, -0.425, 0.066, 'tail5'],
    [0.2, 0.96, -0.42, 0.062, 'tail5'],
    [0.22, 0.895, -0.415, 0.056, 'tail5'],
    [0.26, 0.85, -0.41, 0.052, 'tail5'],
    [0.31, 0.87, -0.415, 0.046, 'tail5'],
    [0.35, 0.89, -0.42, 0.042, 'tail5'],
  ];
  for (const [x, y, z, r, bone] of spiral) {
    b.ell([x, y, z], [r, r, r], { bone, color: BLUE, k: 0.055 });
  }
  b.ell([0.35, 0.89, -0.42], [0.042, 0.042, 0.042], { bone: 'tail5', color: BELLY, k: 0.022 });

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
    [0.255, 0.66, 0.05, 0.036],
    [-0.255, 0.66, 0.05, 0.036],
    [0.2, 0.76, 0.07, 0.03],
    [-0.2, 0.76, 0.07, 0.03],
    [0.255, 0.53, -0.04, 0.034],
    [-0.255, 0.53, -0.04, 0.034],
    [0, 0.73, -0.18, 0.034],
    [0.14, 0.6, -0.18, 0.03],
    [-0.14, 0.6, -0.18, 0.03],
    [0.44, 0.72, -0.54, 0.03],
    [0.54, 0.88, -0.53, 0.028],
    [0.42, 1.02, -0.5, 0.028],
    [0.24, 1.05, -0.48, 0.03],
    [0.25, 0.89, -0.47, 0.028],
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

export const SCULPTS: Record<CreatureId, () => SculptDef> = {
  cinderKit: cinderKitDef,
  cometPup: cometPupDef,
  rippleDrake: rippleDrakeDef,
  fernhop: fernhopDef,
  zephyrPip: zephyrPipDef,
  honeyguard: honeyguardDef,
  meadowGuardian: meadowGuardianDef,
  driftshell: honeyguardDef,
  geodig: honeyguardDef,
  pingwing: zephyrPipDef,
  caveWarden: meadowGuardianDef,
};
