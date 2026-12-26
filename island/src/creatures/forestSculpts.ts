import { CAT_TAIL, hornPoint, MASK_CORE, smoothLine, WOLF_TAIL } from './forestShape.ts';
import { makeBuilder, qE } from './sculpts.ts';
import type { BoneDef, SculptDef, Vec3 } from './sdf.ts';

type Builder = ReturnType<typeof makeBuilder>;

const SIDES = [
  { s: 1, side: 'L' },
  { s: -1, side: 'R' },
] as const;

/** Tail bones for a tail given by its centre line. */
function tailBones(b: Builder, line: Vec3[]): void {
  for (let i = 0; i < 5; i++) b.bone(`tail${i + 1}`, i === 0 ? 'hips' : `tail${i}`, line[i]);
}

// ---------------------------------------------------------------------------
// Duskpaw
// ---------------------------------------------------------------------------

export function duskpawDef(): SculptDef {
  const bones: BoneDef[] = [];
  const b = makeBuilder(bones);
  const FUR = 0x66485f;
  const FUR_DARK = 0x4a3349;
  const FUR_LIGHT = 0x86637c;
  const SUN = 0xff9b45;
  const ROSE = 0xf0667a;
  const GOLD = 0xffcf7a;
  const CREAM = 0xffe3bd;

  b.bone('root', null, [0, 0, 0]);
  b.bone('hips', 'root', [0, 0.5, -0.22]);
  b.bone('spine', 'hips', [0, 0.53, -0.04]);
  b.bone('chest', 'spine', [0, 0.55, 0.14]);
  b.bone('neck', 'chest', [0, 0.68, 0.19]);
  b.bone('head', 'neck', [0, 0.86, 0.2]);
  b.bone('jaw', 'head', [0, 0.84, 0.32]);
  for (const { s, side } of SIDES) {
    b.bone(`ear${side}1`, 'head', [0.19 * s, 1.14, 0.16]);
    b.bone(`ear${side}2`, `ear${side}1`, [0.28 * s, 1.36, 0.13]);
    b.bone(`fore${side}Upper`, 'chest', [0.095 * s, 0.48, 0.2]);
    b.bone(`fore${side}Lower`, `fore${side}Upper`, [0.1 * s, 0.28, 0.21]);
    b.bone(`fore${side}Paw`, `fore${side}Lower`, [0.1 * s, 0.08, 0.23]);
    b.bone(`hind${side}Upper`, 'hips', [0.11 * s, 0.5, -0.26]);
    b.bone(`hind${side}Lower`, `hind${side}Upper`, [0.12 * s, 0.28, -0.28]);
    b.bone(`hind${side}Paw`, `hind${side}Lower`, [0.12 * s, 0.08, -0.24]);
  }
  tailBones(b, CAT_TAIL);

  // Slim body with a light back that catches the moon.
  b.ell([0, 0.49, -0.25], [0.15, 0.155, 0.17], { bone: 'hips', color: FUR, k: 0.05 });
  b.ell([0, 0.52, -0.05], [0.128, 0.13, 0.2], { bone: 'spine', color: FUR, k: 0.07 });
  b.ell([0, 0.53, 0.14], [0.15, 0.16, 0.155], { bone: 'chest', color: FUR, k: 0.07 });
  b.cone([0, 0.6, 0.16], [0, 0.8, 0.18], 0.115, 0.105, { bone: 'neck', color: FUR, k: 0.06 });
  b.pEll([0, 0.7, -0.08], [0.075, 0.1, 0.42], FUR_LIGHT, { edge: 0.05 });

  // Chest tuft: a small sunset, cream at the heart and rose at the tips.
  for (const [x, y, z, tx, ty, tz, r, c] of [
    [0.085, 0.66, 0.24, 0.15, 0.55, 0.28, 0.062, ROSE],
    [-0.085, 0.66, 0.24, -0.15, 0.55, 0.28, 0.062, ROSE],
    [0.05, 0.66, 0.28, 0.08, 0.5, 0.33, 0.066, SUN],
    [-0.05, 0.66, 0.28, -0.08, 0.5, 0.33, 0.066, SUN],
    [0, 0.68, 0.29, 0, 0.45, 0.345, 0.074, GOLD],
  ] as const)
    b.cone([x, y, z], [tx, ty, tz], r, 0.018, { bone: 'chest', color: c, k: 0.018 });
  b.ell([0, 0.655, 0.29], [0.07, 0.06, 0.05], { bone: 'chest', color: CREAM, k: 0.03 });

  // Big head, wide cheeks with three locks each.
  b.ell([0, 0.98, 0.2], [0.315, 0.262, 0.262], { bone: 'head', color: FUR, k: 0.06 });
  b.ell([0, 0.885, 0.28], [0.235, 0.14, 0.17], { bone: 'head', color: FUR, k: 0.06 });
  for (const { s } of SIDES) {
    b.cone([0.25 * s, 0.95, 0.18], [0.415 * s, 0.93, 0.13], 0.09, 0.018, { bone: 'head', color: FUR, k: 0.03 });
    b.cone([0.235 * s, 0.89, 0.2], [0.385 * s, 0.825, 0.16], 0.085, 0.018, { bone: 'head', color: FUR, k: 0.03 });
    b.cone([0.19 * s, 0.84, 0.22], [0.3 * s, 0.745, 0.2], 0.075, 0.018, {
      bone: 'head',
      color: FUR_DARK,
      k: 0.03,
    });
    b.pEll([0.385 * s, 0.93, 0.13], [0.05, 0.03, 0.05], ROSE, { edge: 0.03 });
    b.pEll([0.355 * s, 0.835, 0.17], [0.045, 0.03, 0.05], ROSE, { edge: 0.03 });
    b.pEll([0.215 * s, 0.875, 0.42], [0.052, 0.026, 0.07], 0x8f5a7a, { edge: 0.04 });
  }
  b.ell([0, 0.862, 0.425], [0.078, 0.05, 0.055], { bone: 'head', color: CREAM, k: 0.025 });
  b.ell([0.034, 0.85, 0.445], [0.042, 0.034, 0.036], { bone: 'head', color: CREAM, k: 0.016, mirror: true });
  b.ell([0, 0.818, 0.39], [0.055, 0.028, 0.05], { bone: 'jaw', color: CREAM, k: 0.014 });
  // Crown tuft and the flame on the brow.
  b.cone([0, 1.2, 0.22], [0.02, 1.36, 0.2], 0.055, 0.018, { bone: 'head', color: FUR, k: 0.025 });
  b.cone([0.05, 1.2, 0.2], [0.11, 1.32, 0.17], 0.05, 0.018, { bone: 'head', color: FUR_DARK, k: 0.025 });
  b.cone([-0.05, 1.2, 0.2], [-0.1, 1.33, 0.18], 0.05, 0.018, { bone: 'head', color: FUR_DARK, k: 0.025 });
  b.pCone([0, 1.07, 0.44], [0, 1.18, 0.4], 0.026, 0.008, SUN, { edge: 0.012 });
  for (const { s } of SIDES)
    b.pCone([0.03 * s, 1.085, 0.43], [0.072 * s, 1.15, 0.4], 0.018, 0.006, ROSE, { edge: 0.012 });

  // Very big ears: broad cups, hollow painted from orange to rose.
  for (const { s, side } of SIDES) {
    const tilt = qE(0.12, 0.3 * s, -0.34 * s);
    b.ell([0.205 * s, 1.18, 0.16], [0.15, 0.17, 0.066], { bone: `ear${side}1`, color: FUR, k: 0.04, rot: tilt });
    b.cone([0.225 * s, 1.24, 0.155], [0.385 * s, 1.52, 0.11], 0.15, 0.03, {
      bone: `ear${side}2`,
      color: FUR,
      k: 0.03,
      scale: [1, 1, 0.62],
    });
    b.pCone([0.215 * s, 1.2, 0.232], [0.345 * s, 1.44, 0.185], 0.108, 0.018, ROSE, { edge: 0.012 });
    b.pCone([0.212 * s, 1.18, 0.245], [0.295 * s, 1.34, 0.212], 0.07, 0.012, SUN, { edge: 0.016 });
    b.pEll([0.385 * s, 1.54, 0.11], [0.06, 0.07, 0.06], FUR_DARK, { edge: 0.03 });
    b.cone([0.13 * s, 1.14, 0.25], [0.21 * s, 1.25, 0.235], 0.03, 0.018, {
      bone: `ear${side}1`,
      color: CREAM,
      k: 0.012,
    });
  }

  // Slender legs that end in sunset socks.
  for (const { s, side } of SIDES) {
    const x = 0.1 * s;
    b.cone([x, 0.5, 0.18], [x, 0.28, 0.21], 0.076, 0.052, { bone: `fore${side}Upper`, color: FUR, k: 0.04 });
    b.cone([x, 0.28, 0.21], [x, 0.1, 0.225], 0.052, 0.048, { bone: `fore${side}Lower`, color: FUR, k: 0.03 });
    b.ell([x, 0.055, 0.25], [0.066, 0.055, 0.09], { bone: `fore${side}Paw`, color: SUN, k: 0.028 });
    const h = 0.12 * s;
    b.ell([h, 0.44, -0.27], [0.092, 0.15, 0.13], { bone: `hind${side}Upper`, color: FUR, k: 0.04 });
    b.cone([h, 0.36, -0.3], [h, 0.2, -0.31], 0.07, 0.048, { bone: `hind${side}Lower`, color: FUR, k: 0.03 });
    b.cone([h, 0.2, -0.31], [h, 0.08, -0.26], 0.047, 0.047, { bone: `hind${side}Lower`, color: FUR, k: 0.03 });
    b.ell([h, 0.055, -0.225], [0.066, 0.055, 0.09], { bone: `hind${side}Paw`, color: SUN, k: 0.028 });
    for (const [px, z] of [
      [x, 0.23],
      [h, -0.26],
    ]) {
      b.pEll([px, 0.125, z], [0.1, 0.055, 0.12], ROSE, { edge: 0.05 });
      b.pEll([px, 0.05, z + 0.02], [0.12, 0.055, 0.15], SUN, { edge: 0.03 });
      for (const d of [-0.02, 0.02]) b.pEll([px + d, 0.045, z + 0.105], [0.005, 0.03, 0.03], 0xb84a50, { edge: 0.008 });
    }
  }

  // Long curling tail that glows towards the tip.
  const line = smoothLine(CAT_TAIL, 4);
  const n = line.length - 1;
  for (let i = 0; i < n; i++) {
    const r = (t: number): number => 0.05 + 0.018 * Math.sin(Math.PI * t) + 0.012 * t;
    b.cone(line[i], line[i + 1], r(i / n), r((i + 1) / n), {
      bone: `tail${Math.min(Math.floor(i / 4) + 1, 5)}`,
      color: i < 16 ? FUR : i < 20 ? ROSE : SUN,
      k: 0.02,
    });
  }
  b.pEll(CAT_TAIL[4], [0.1, 0.1, 0.1], ROSE, { edge: 0.1 });
  b.pEll(CAT_TAIL[6], [0.1, 0.09, 0.1], GOLD, { edge: 0.07 });
  b.pEll(CAT_TAIL[0], [0.12, 0.12, 0.2], FUR_DARK, { edge: 0.1 });

  return {
    parts: b.parts,
    paints: b.paints,
    bones,
    weightSigma: 0.045,
    height: 1.5,
    radius: 0.5,
    bakeCell: 0.0145,
    colorEdge: 0.01,
    decimateTo: 7000,
    evenMesh: true,
  };
}

// ---------------------------------------------------------------------------
// Lunadust
// ---------------------------------------------------------------------------

export function lunadustDef(): SculptDef {
  const bones: BoneDef[] = [];
  const b = makeBuilder(bones);
  const FUR = 0xf7dfbd;
  const RUFF = 0xfff0d6;
  const SHADE = 0xdfc4b2;
  const BLUSH = 0xf79a8e;

  b.bone('root', null, [0, 0, 0]);
  b.bone('hips', 'root', [0, 0.3, 0]);
  b.bone('spine', 'hips', [0, 0.42, 0]);
  b.bone('chest', 'spine', [0, 0.54, 0]);
  b.bone('neck', 'chest', [0, 0.64, 0.01]);
  b.bone('head', 'neck', [0, 0.72, 0.02]);
  b.bone('jaw', 'head', [0, 0.72, 0.2]);
  for (const { s, side } of SIDES) {
    b.bone(`ear${side}1`, 'head', [0.12 * s, 1.08, 0.1]);
    b.bone(`ear${side}2`, `ear${side}1`, [0.28 * s, 1.36, 0.07]);
    b.bone(`fore${side}Upper`, 'chest', [0.19 * s, 0.5, 0.11]);
    b.bone(`fore${side}Lower`, `fore${side}Upper`, [0.22 * s, 0.42, 0.16]);
    b.bone(`fore${side}Paw`, `fore${side}Lower`, [0.2 * s, 0.37, 0.21]);
    b.bone(`hind${side}Upper`, 'hips', [0.11 * s, 0.2, 0.02]);
    b.bone(`hind${side}Lower`, `hind${side}Upper`, [0.115 * s, 0.13, 0.04]);
    b.bone(`hind${side}Paw`, `hind${side}Lower`, [0.12 * s, 0.05, 0.06]);
    b.bone(`wing${side}1`, 'chest', [0.1 * s, 0.68, -0.18]);
    b.bone(`wing${side}2`, `wing${side}1`, [0.49 * s, 0.98, -0.3]);
    b.bone(`wing${side}3`, `wing${side}2`, [0.86 * s, 1.18, -0.42]);
    b.bone(`low${side}1`, 'chest', [0.09 * s, 0.6, -0.21]);
    b.bone(`low${side}2`, `low${side}1`, [0.47 * s, 0.42, -0.27]);
  }
  b.bone('tail1', 'hips', [0, 0.28, -0.2]);

  // Plump body, small round rump.
  b.ell([0, 0.33, 0], [0.265, 0.25, 0.235], { bone: 'hips', color: FUR, k: 0.06 });
  b.ell([0, 0.49, 0], [0.2, 0.18, 0.18], { bone: 'chest', color: FUR, k: 0.07 });
  b.ell([0, 0.27, -0.2], [0.12, 0.11, 0.1], { bone: 'tail1', color: SHADE, k: 0.05 });
  for (const [x, y] of [
    [-0.07, 0.3],
    [0.075, 0.27],
    [0, 0.215],
  ])
    b.cone([x, y + 0.03, 0.19], [x * 1.1, y - 0.045, 0.215], 0.04, 0.018, { bone: 'hips', color: RUFF, k: 0.02 });

  // Head: one soft ball with full cheeks.
  b.ell([0, 0.88, 0.03], [0.315, 0.275, 0.27], { bone: 'head', color: FUR, k: 0.05 });
  b.ell([0, 0.795, 0.09], [0.28, 0.155, 0.215], { bone: 'head', color: FUR, k: 0.07 });
  for (const { s } of SIDES) {
    b.pEll([0.215 * s, 0.775, 0.24], [0.066, 0.04, 0.09], BLUSH, { edge: 0.05 });
    b.cone([0.26 * s, 0.83, 0.05], [0.375 * s, 0.77, 0.03], 0.075, 0.018, { bone: 'head', color: FUR, k: 0.03 });
    b.cone([0.25 * s, 0.76, 0.06], [0.345 * s, 0.685, 0.05], 0.07, 0.018, { bone: 'head', color: FUR, k: 0.03 });
    b.ell([0.12 * s, 1.08, 0.1], [0.045, 0.045, 0.045], { bone: `ear${s > 0 ? 'L' : 'R'}1`, color: FUR, k: 0.03 });
  }
  b.cone([0, 1.12, 0.1], [0.02, 1.225, 0.11], 0.045, 0.018, { bone: 'head', color: RUFF, k: 0.025 });
  b.cone([0.04, 1.11, 0.08], [0.085, 1.19, 0.07], 0.04, 0.018, { bone: 'head', color: RUFF, k: 0.025 });
  b.cone([-0.04, 1.11, 0.08], [-0.075, 1.2, 0.08], 0.04, 0.018, { bone: 'head', color: RUFF, k: 0.025 });
  b.ell([0, 0.735, 0.24], [0.05, 0.02, 0.03], { bone: 'jaw', color: FUR, k: 0.03 });

  // Thick double ruff of rounded locks.
  for (const [n, y, r, len, dy, w, color, phase] of [
    [15, 0.565, 0.17, 0.17, -0.12, 0.078, SHADE, 0.5],
    [14, 0.62, 0.17, 0.165, -0.055, 0.088, RUFF, 0],
  ] as const) {
    for (let i = 0; i < n; i++) {
      const a = ((i + phase) / n) * Math.PI * 2;
      const x = Math.sin(a);
      const z = Math.cos(a);
      b.cone([x * r, y, z * r * 0.92 + 0.02], [x * (r + len), y + dy, z * (r + len) * 0.92 + 0.02], w, 0.036, {
        bone: 'chest',
        color,
        k: 0.03,
      });
    }
  }

  for (const { s, side } of SIDES) {
    b.cone([0.2 * s, 0.49, 0.1], [0.23 * s, 0.4, 0.17], 0.058, 0.05, { bone: `fore${side}Upper`, color: FUR, k: 0.03 });
    b.ell([0.205 * s, 0.375, 0.205], [0.052, 0.046, 0.05], { bone: `fore${side}Paw`, color: FUR, k: 0.025 });
    b.cone([0.11 * s, 0.17, 0.02], [0.12 * s, 0.09, 0.05], 0.075, 0.058, {
      bone: `hind${side}Upper`,
      color: FUR,
      k: 0.03,
    });
    b.ell([0.12 * s, 0.045, 0.085], [0.066, 0.045, 0.085], { bone: `hind${side}Paw`, color: 0xffd9c0, k: 0.022 });
  }

  return {
    parts: b.parts,
    paints: b.paints,
    bones,
    weightSigma: 0.05,
    height: 1.45,
    radius: 0.55,
    bakeCell: 0.0145,
    colorEdge: 0.02,
    decimateTo: 6400,
    evenMesh: true,
  };
}

// ---------------------------------------------------------------------------
// Briarfang
// ---------------------------------------------------------------------------

export function briarfangDef(): SculptDef {
  const bones: BoneDef[] = [];
  const b = makeBuilder(bones);
  const FUR = 0x83705f;
  const FUR_DARK = 0x574842;
  const TIP = 0x3f3535;
  const CREAM = 0xf8e6c4;
  const INNER = 0xe2b488;
  const MOSS = 0x7fae48;
  const MOSS_LIGHT = 0xa6cc5c;
  const MOSS_DARK = 0x567f3a;

  b.bone('root', null, [0, 0, 0]);
  b.bone('hips', 'root', [0, 0.68, -0.32]);
  b.bone('spine', 'hips', [0, 0.72, -0.06]);
  b.bone('chest', 'spine', [0, 0.74, 0.16]);
  b.bone('neck', 'chest', [0, 0.88, 0.26]);
  b.bone('head', 'neck', [0, 1.04, 0.36]);
  b.bone('jaw', 'head', [0, 1.0, 0.46]);
  for (const { s, side } of SIDES) {
    b.bone(`ear${side}1`, 'head', [0.14 * s, 1.3, 0.3]);
    b.bone(`ear${side}2`, `ear${side}1`, [0.19 * s, 1.47, 0.27]);
    b.bone(`fore${side}Upper`, 'chest', [0.145 * s, 0.6, 0.24]);
    b.bone(`fore${side}Lower`, `fore${side}Upper`, [0.15 * s, 0.34, 0.24]);
    b.bone(`fore${side}Paw`, `fore${side}Lower`, [0.15 * s, 0.1, 0.27]);
    b.bone(`hind${side}Upper`, 'hips', [0.15 * s, 0.66, -0.34]);
    b.bone(`hind${side}Lower`, `hind${side}Upper`, [0.16 * s, 0.38, -0.38]);
    b.bone(`hind${side}Paw`, `hind${side}Lower`, [0.16 * s, 0.1, -0.33]);
  }
  tailBones(
    b,
    WOLF_TAIL.map((t) => t.p)
  );

  b.ell([0, 0.67, -0.32], [0.19, 0.19, 0.2], { bone: 'hips', color: FUR, k: 0.06 });
  b.ell([0, 0.71, -0.08], [0.18, 0.17, 0.26], { bone: 'spine', color: FUR, k: 0.08 });
  b.ell([0, 0.72, 0.17], [0.225, 0.235, 0.215], { bone: 'chest', color: FUR, k: 0.08 });
  b.cone([0, 0.82, 0.22], [0, 1.04, 0.33], 0.19, 0.165, { bone: 'neck', color: FUR, k: 0.07 });

  // Cream bib in long locks.
  for (const [x, y, z, tx, ty, tz, r] of [
    [0.09, 0.78, 0.35, 0.15, 0.56, 0.37, 0.085],
    [-0.09, 0.78, 0.35, -0.15, 0.56, 0.37, 0.085],
    [0.045, 0.74, 0.38, 0.065, 0.48, 0.41, 0.08],
    [-0.045, 0.74, 0.38, -0.065, 0.48, 0.41, 0.08],
    [0, 0.8, 0.38, 0, 0.43, 0.41, 0.09],
  ] as const)
    b.cone([x, y, z], [tx, ty, tz], r, 0.018, { bone: 'chest', color: CREAM, k: 0.022 });
  b.ell([0, 0.93, 0.42], [0.12, 0.11, 0.08], { bone: 'neck', color: CREAM, k: 0.04 });
  b.pEll([0, 0.48, -0.05], [0.13, 0.12, 0.36], CREAM, { edge: 0.05 });

  // Scruff behind the collar.
  for (const [a, c] of [
    [-1.1, FUR],
    [-0.55, FUR_DARK],
    [0, FUR],
    [0.55, FUR_DARK],
    [1.1, FUR],
  ] as const) {
    const x = Math.sin(a);
    const y = Math.cos(a);
    b.cone([x * 0.13, 0.98 + y * 0.09, 0.22], [x * 0.25, 1.0 + y * 0.12, 0.05], 0.085, 0.018, {
      bone: 'neck',
      color: c,
      k: 0.03,
    });
  }

  // Broad young head with a short muzzle.
  b.ell([0, 1.17, 0.37], [0.27, 0.225, 0.235], { bone: 'head', color: FUR, k: 0.06 });
  b.ell([0, 1.065, 0.42], [0.2, 0.125, 0.17], { bone: 'head', color: FUR, k: 0.06 });
  b.cone([0, 1.06, 0.5], [0, 1.045, 0.68], 0.12, 0.082, { bone: 'head', color: FUR, k: 0.035 });
  b.ell([0.048, 1.03, 0.665], [0.062, 0.055, 0.07], { bone: 'head', color: CREAM, k: 0.03, mirror: true });
  b.pEll([0, 0.995, 0.66], [0.15, 0.062, 0.24], CREAM, { edge: 0.025 });
  b.cone([0, 0.985, 0.5], [0, 0.975, 0.64], 0.07, 0.05, { bone: 'jaw', color: CREAM, k: 0.014 });
  for (const { s } of SIDES) {
    b.pEll([0.17 * s, 1.055, 0.52], [0.13, 0.075, 0.13], CREAM, { edge: 0.03 });
    b.cone([0.19 * s, 1.11, 0.36], [0.345 * s, 1.05, 0.27], 0.095, 0.018, { bone: 'head', color: FUR, k: 0.035 });
    b.cone([0.17 * s, 1.03, 0.38], [0.3 * s, 0.93, 0.31], 0.09, 0.018, { bone: 'head', color: CREAM, k: 0.03 });
    // Small fang peeping out.
    b.cone([0.064 * s, 0.995, 0.69], [0.066 * s, 0.945, 0.695], 0.016, 0.009, {
      bone: 'head',
      color: 0xffffff,
      k: 0.004,
    });
  }
  b.pEll([0, 1.36, 0.42], [0.07, 0.2, 0.2], FUR_DARK, { edge: 0.06 });
  b.cone([0, 1.32, 0.38], [0.02, 1.45, 0.33], 0.055, 0.018, { bone: 'head', color: FUR_DARK, k: 0.025 });
  b.cone([0.05, 1.32, 0.35], [0.075, 1.42, 0.29], 0.045, 0.018, { bone: 'head', color: FUR, k: 0.025 });
  b.cone([-0.05, 1.32, 0.35], [-0.065, 1.43, 0.3], 0.045, 0.018, { bone: 'head', color: FUR, k: 0.025 });

  for (const { s, side } of SIDES) {
    b.cone([0.155 * s, 1.27, 0.31], [0.275 * s, 1.6, 0.25], 0.14, 0.03, {
      bone: `ear${side}2`,
      color: FUR,
      k: 0.03,
      scale: [1, 1, 0.62],
    });
    b.ell([0.145 * s, 1.26, 0.31], [0.1, 0.09, 0.065], { bone: `ear${side}1`, color: FUR, k: 0.04 });
    b.pCone([0.158 * s, 1.31, 0.385], [0.246 * s, 1.5, 0.335], 0.09, 0.012, INNER, { edge: 0.014 });
    b.pEll([0.28 * s, 1.63, 0.25], [0.07, 0.11, 0.07], FUR_DARK, { edge: 0.05 });
    b.cone([0.11 * s, 1.29, 0.375], [0.16 * s, 1.41, 0.35], 0.03, 0.018, {
      bone: `ear${side}1`,
      color: CREAM,
      k: 0.012,
    });
  }

  // Strong legs, big paws.
  for (const { s, side } of SIDES) {
    const x = 0.15 * s;
    b.cone([x, 0.62, 0.21], [x, 0.36, 0.23], 0.105, 0.075, { bone: `fore${side}Upper`, color: FUR, k: 0.05 });
    b.cone([x, 0.36, 0.23], [x, 0.13, 0.25], 0.075, 0.07, { bone: `fore${side}Lower`, color: FUR, k: 0.035 });
    b.ell([x, 0.068, 0.295], [0.1, 0.068, 0.13], { bone: `fore${side}Paw`, color: FUR, k: 0.035 });
    const h = 0.16 * s;
    b.ell([h, 0.6, -0.34], [0.125, 0.19, 0.17], { bone: `hind${side}Upper`, color: FUR, k: 0.05 });
    b.cone([h, 0.46, -0.37], [h, 0.27, -0.42], 0.09, 0.068, { bone: `hind${side}Lower`, color: FUR, k: 0.035 });
    b.cone([h, 0.27, -0.42], [h, 0.12, -0.36], 0.066, 0.066, { bone: `hind${side}Lower`, color: FUR, k: 0.035 });
    b.ell([h, 0.066, -0.31], [0.096, 0.066, 0.125], { bone: `hind${side}Paw`, color: FUR, k: 0.035 });
    for (const [px, z] of [
      [x, 0.295],
      [h, -0.31],
    ]) {
      b.pEll([px, 0.04, z + 0.04], [0.13, 0.055, 0.13], CREAM, { edge: 0.05 });
      for (const d of [-0.03, 0.03]) b.pEll([px + d, 0.05, z + 0.12], [0.006, 0.04, 0.04], FUR_DARK, { edge: 0.01 });
    }
  }

  // Tail: a thick brush, dark towards the end, with a cream tip.
  const line = smoothLine(
    WOLF_TAIL.map((t) => t.p),
    3
  );
  const thick = (i: number): number => {
    const a = Math.min(3, Math.floor(i / 3));
    return WOLF_TAIL[a].r + (WOLF_TAIL[a + 1].r - WOLF_TAIL[a].r) * (i / 3 - a);
  };
  for (let i = 0; i + 1 < line.length; i++)
    b.cone(line[i], line[i + 1], thick(i), thick(i + 1), {
      bone: `tail${Math.floor(i / 3) + 1}`,
      color: i < 7 ? FUR : FUR_DARK,
      k: 0.04,
    });
  // Tufts that end in one curled point.
  b.bent([0.2, 1.46, -0.9], [0.22, 1.66, -0.86], [0.2, 1.84, -0.68], 0.115, 0.02, {
    bone: 'tail5',
    color: TIP,
    k: 0.04,
  });
  b.bent([0.12, 1.42, -0.88], [0.08, 1.56, -0.84], [0.05, 1.68, -0.74], 0.09, 0.02, {
    bone: 'tail5',
    color: FUR_DARK,
    k: 0.03,
  });
  b.bent([0.24, 1.32, -1.02], [0.3, 1.46, -1.08], [0.33, 1.62, -1.06], 0.1, 0.02, {
    bone: 'tail4',
    color: FUR_DARK,
    k: 0.03,
  });
  b.bent([0.08, 1.12, -1.0], [0.06, 1.24, -1.1], [0.05, 1.38, -1.12], 0.1, 0.02, {
    bone: 'tail3',
    color: FUR,
    k: 0.03,
  });

  // Moss on the shoulders, soft lumps seen from above.
  for (const [x, y, z, rx, ry, rz, c] of [
    [0, 0.93, 0.04, 0.16, 0.06, 0.17, MOSS],
    [0.13, 0.885, 0.1, 0.11, 0.075, 0.12, MOSS],
    [-0.13, 0.885, 0.1, 0.11, 0.075, 0.12, MOSS_DARK],
    [0.07, 0.93, -0.06, 0.09, 0.05, 0.1, MOSS_LIGHT],
    [-0.08, 0.935, 0.02, 0.09, 0.05, 0.09, MOSS_LIGHT],
    [-0.04, 0.885, -0.17, 0.1, 0.05, 0.11, MOSS],
    [0.17, 0.82, 0.02, 0.07, 0.07, 0.08, MOSS_DARK],
    [-0.17, 0.82, 0.0, 0.07, 0.07, 0.08, MOSS],
  ] as const)
    b.ell([x, y, z], [rx, ry, rz], { bone: z < 0 ? 'spine' : 'chest', color: c, k: 0.018 });

  return {
    parts: b.parts,
    paints: b.paints,
    bones,
    weightSigma: 0.05,
    height: 1.65,
    radius: 0.6,
    bakeCell: 0.0165,
    colorEdge: 0.012,
    decimateTo: 7000,
    evenMesh: true,
  };
}

// ---------------------------------------------------------------------------
// The Moonthief
// ---------------------------------------------------------------------------

export function moonthiefDef(): SculptDef {
  const bones: BoneDef[] = [];
  const b = makeBuilder(bones);
  const BARK = 0x4c3a34;
  const HORN = 0x37211f;
  const HORN_RING = 0x5c3a2c;
  const ROOT = 0x664c40;
  const ROOT_LIGHT = 0x80664f;
  const ROOT_DARK = 0x40303a;
  const SHADOW = 0x201c36;
  const MOSS = 0x7a9c4a;
  const MOSS_DARK = 0x4f7040;
  const CLAW = 0xe6d8bc;

  b.bone('root', null, [0, 0, 0]);
  b.bone('hips', 'root', [0, 1.4, -0.1]);
  b.bone('spine', 'hips', [0, 1.8, -0.12]);
  b.bone('chest', 'spine', [0, 2.2, -0.1]);
  b.bone('neck', 'chest', [0, 2.55, 0.1]);
  b.bone('head', 'neck', [0, 2.75, 0.34]);
  b.bone('jaw', 'head', [0, 2.4, 0.5]);
  for (const { s, side } of SIDES) {
    b.bone(`fore${side}Upper`, 'chest', [0.98 * s, 2.32, 0.02]);
    b.bone(`fore${side}Lower`, `fore${side}Upper`, [1.55 * s, 1.55, 0.24]);
    b.bone(`fore${side}Paw`, `fore${side}Lower`, [1.5 * s, 0.86, 0.72]);
    b.bone(`claw${side}`, `fore${side}Paw`, [1.48 * s, 0.6, 0.92]);
    b.bone(`mantle${side}`, 'chest', [0.7 * s, 2.5, -0.1]);
  }
  b.bone('mantleF', 'chest', [0, 2.45, 0.35]);
  b.bone('mantleB', 'chest', [0, 2.5, -0.55]);
  for (const [name, x, z] of [
    ['gownF', 0, 0.45],
    ['gownB', 0, -0.65],
    ['gownL', 0.55, -0.1],
    ['gownR', -0.55, -0.1],
    ['gownFL', 0.4, 0.3],
    ['gownFR', -0.4, 0.3],
    ['gownBL', 0.4, -0.5],
    ['gownBR', -0.4, -0.5],
  ] as const)
    b.bone(name, 'hips', [x, 1.55, z]);

  // Trunk: dark, mostly hidden under the leaves.
  b.ell([0, 2.22, -0.14], [0.98, 0.42, 0.6], { bone: 'chest', color: ROOT_DARK, k: 0.12 });
  b.ell([0, 2.45, -0.28], [0.7, 0.36, 0.5], { bone: 'chest', color: ROOT_DARK, k: 0.12 });
  b.ell([0, 2.12, 0.2], [0.62, 0.42, 0.42], { bone: 'chest', color: ROOT_DARK, k: 0.12 });
  b.ell([0, 1.75, -0.1], [0.58, 0.55, 0.44], { bone: 'spine', color: ROOT_DARK, k: 0.14 });
  b.cone([0, 2.45, 0.0], [0, 2.75, 0.3], 0.34, 0.32, { bone: 'neck', color: ROOT_DARK, k: 0.1 });
  b.cone([0, 1.6, -0.1], [0, 0.35, -0.1], 0.5, 0.82, { bone: 'hips', color: SHADOW, k: 0.1 });

  // Cloak of hanging roots.
  const cloak = (a: number): string => {
    const x = Math.sin(a);
    const z = Math.cos(a);
    const fb = z > 0.38 ? 'F' : z < -0.38 ? 'B' : '';
    const lr = x > 0.38 ? 'L' : x < -0.38 ? 'R' : '';
    return `gown${fb}${lr}`;
  };
  const N = 17;
  for (let i = 0; i < N; i++) {
    const a = (i / N) * Math.PI * 2 + 0.1;
    const wob = Math.sin(i * 2.4);
    const x = Math.sin(a);
    const z = Math.cos(a);
    const end = 0.92 + 0.14 * wob;
    const foot = 0.16 + 0.22 * (0.5 + 0.5 * Math.sin(i * 4.1));
    b.bent(
      [x * 0.42, 1.98, z * 0.36 - 0.1],
      [x * 0.72 + 0.1 * wob * z, 1.15, z * 0.62 - 0.1 - 0.1 * wob * x],
      [x * end, foot, z * end * 0.92 - 0.1],
      0.13,
      0.045 + 0.02 * wob,
      { bone: cloak(a), color: [ROOT, ROOT_DARK, ROOT_LIGHT, ROOT][i % 4], k: 0.03 }
    );
    if (i % 3 === 0) b.pEll([x * 0.66, 1.3, z * 0.58 - 0.1], [0.16, 0.24, 0.16], MOSS_DARK, { edge: 0.08 });
  }

  // Long arms of twisted roots, moss along the top.
  for (const { s, side } of SIDES) {
    const sh: Vec3 = [0.98 * s, 2.32, 0.02];
    const el: Vec3 = [1.55 * s, 1.55, 0.24];
    const wr: Vec3 = [1.5 * s, 0.86, 0.72];
    b.cone(sh, el, 0.2, 0.13, { bone: `fore${side}Upper`, color: ROOT_DARK, k: 0.06 });
    b.cone(el, wr, 0.14, 0.15, { bone: `fore${side}Lower`, color: ROOT_DARK, k: 0.06 });
    b.ell(el, [0.17, 0.17, 0.17], { bone: `fore${side}Lower`, color: ROOT, k: 0.05 });
    const strand = (from: Vec3, to: Vec3, bone: string, r: number, phase: number, color: number): void => {
      const steps = 5;
      let last: Vec3 | null = null;
      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        const w = phase + t * 3.4 * s;
        const rr = r * (1 - 0.15 * t);
        const p: Vec3 = [
          from[0] + (to[0] - from[0]) * t + Math.cos(w) * rr,
          from[1] + (to[1] - from[1]) * t + Math.sin(w) * rr * 0.7,
          from[2] + (to[2] - from[2]) * t + Math.sin(w) * rr,
        ];
        if (last) b.cap(last, p, 0.072, { bone, color, k: 0.022 });
        last = p;
      }
    };
    for (let k = 0; k < 3; k++) {
      const ph = (k / 3) * Math.PI * 2;
      strand(sh, el, `fore${side}Upper`, 0.135, ph, [ROOT, ROOT_LIGHT, ROOT][k]);
      strand(el, wr, `fore${side}Lower`, 0.125, ph + 0.7, [ROOT_LIGHT, ROOT, ROOT][k]);
    }
    b.ell([1.3 * s, 2.02, 0.16], [0.17, 0.1, 0.15], { bone: `fore${side}Upper`, color: MOSS, k: 0.05 });
    b.ell([1.6 * s, 1.36, 0.46], [0.12, 0.1, 0.17], { bone: `fore${side}Lower`, color: MOSS, k: 0.05 });
    b.ell([1.57 * s, 1.08, 0.66], [0.12, 0.09, 0.12], { bone: `fore${side}Lower`, color: MOSS_DARK, k: 0.05 });

    // Big gentle hands: palm, thumb and three long fingers with pale claws.
    b.ell([1.49 * s, 0.72, 0.82], [0.23, 0.21, 0.2], { bone: `fore${side}Paw`, color: ROOT_LIGHT, k: 0.05 });
    const fingers: [Vec3, Vec3, Vec3][] = [
      [
        [1.64, 0.7, 0.86],
        [1.82, 0.52, 1.1],
        [1.76, 0.3, 1.24],
      ],
      [
        [1.52, 0.68, 0.94],
        [1.58, 0.48, 1.24],
        [1.52, 0.24, 1.36],
      ],
      [
        [1.4, 0.68, 0.92],
        [1.32, 0.48, 1.18],
        [1.28, 0.26, 1.28],
      ],
      [
        [1.32, 0.76, 0.8],
        [1.12, 0.62, 0.92],
        [1.08, 0.42, 1.04],
      ],
    ];
    for (const [p, q, r] of fingers) {
      const P: Vec3 = [p[0] * s, p[1], p[2]];
      const Q: Vec3 = [q[0] * s, q[1], q[2]];
      const T: Vec3 = [r[0] * s, r[1], r[2]];
      b.cone(P, Q, 0.095, 0.078, { bone: `claw${side}`, color: ROOT, k: 0.03 });
      b.cone(Q, T, 0.078, 0.06, { bone: `claw${side}`, color: ROOT_LIGHT, k: 0.025 });
      b.cone(T, [T[0] - 0.02 * s, T[1] - 0.17, T[2] + 0.03], 0.055, 0.018, {
        bone: `claw${side}`,
        color: CLAW,
        k: 0.012,
      });
    }
  }

  // The hollow behind the mask, which itself is a carved shell of its own.
  const { center, radii } = MASK_CORE;
  b.ell(center, radii, { bone: 'head', color: 0x2b1f28, k: 0.05 });
  b.ell([0, 2.72, 0.3], [0.4, 0.46, 0.26], { bone: 'head', color: BARK, k: 0.06 });

  // Great crescent horns with carved rings.
  const from = 0.3;
  const to = 2.86;
  const segs = 15;
  const thick = (t: number): number => 0.175 * Math.pow(1 - t, 0.62) + 0.026;
  for (const { s } of SIDES) {
    for (let i = 0; i < segs; i++) {
      const t0 = i / segs;
      const t1 = (i + 1) / segs;
      b.cone(hornPoint(s, from + (to - from) * t0), hornPoint(s, from + (to - from) * t1), thick(t0), thick(t1), {
        bone: 'head',
        color: HORN,
        k: 0.012,
      });
      if (i > 0 && i < 10) {
        const p = hornPoint(s, from + (to - from) * t0);
        const r = thick(t0);
        b.ell(p, [r * 1.13, r * 1.13, r * 1.13], { bone: 'head', color: HORN_RING, k: 0.012 });
      }
    }
    b.cone([0.2 * s, 2.98, 0.42], hornPoint(s, from), 0.17, 0.18, { bone: 'head', color: HORN, k: 0.05 });
  }
  b.pEll([0, 4.8, 0], [0.5, 0.22, 0.4], 0xd9a878, { edge: 0.2 });

  return {
    parts: b.parts,
    paints: b.paints,
    bones,
    weightSigma: 0.1,
    height: 4.8,
    radius: 1.8,
    bakeCell: 0.032,
    colorEdge: 0.016,
    decimateTo: 13400,
    evenMesh: true,
  };
}
