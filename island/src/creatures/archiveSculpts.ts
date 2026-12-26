import { BOOK, bookPoint, COIL_COUNT, coilPoint, coilThick } from './archiveShape.ts';
import { buildFoldwing, FOLD_BONES } from './foldShape.ts';
import { makeBuilder, qE } from './sculpts.ts';
import type { BoneDef, Quat, SculptDef, Vec3 } from './sdf.ts';

type Builder = ReturnType<typeof makeBuilder>;

const SIDES = [
  { s: 1, side: 'L' },
  { s: -1, side: 'R' },
] as const;

const mix = (a: Vec3, b: Vec3, t: number): Vec3 => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];

// ---------------------------------------------------------------------------
// Quillcoil
// ---------------------------------------------------------------------------

export function quillcoilDef(): SculptDef {
  const bones: BoneDef[] = [];
  const b = makeBuilder(bones);
  const TEAL = 0x1f8c8c;
  const DEEP = 0x14626e;
  const LIGHT = 0x4fc0b4;
  const BELLY = 0xc6f0dc;
  const BELLY_LINE = 0x74c0b4;
  const INK = 0x14304a;

  b.bone('root', null, [0, 0, 0]);
  b.bone('hips', 'root', [0, 0.16, 0.28]);
  b.bone('spine', 'hips', [0, 0.36, 0.25]);
  b.bone('chest', 'spine', [0, 0.56, 0.16]);
  b.bone('neck', 'chest', [0, 0.75, 0.12]);
  b.bone('head', 'neck', [0, 0.93, 0.17]);
  b.bone('jaw', 'head', [0, 0.92, 0.28]);
  for (const { s, side } of SIDES) {
    b.bone(`ear${side}1`, 'head', [0.25 * s, 1.08, 0.12]);
    b.bone(`ear${side}2`, `ear${side}1`, [0.38 * s, 1.15, 0.05]);
  }
  b.bone('quill1', 'head', [0, 1.24, 0.02]);
  b.bone('quill2', 'quill1', [0, 1.55, -0.2]);
  for (let i = 0; i < COIL_COUNT; i++) b.bone(`coil${i + 1}`, i === 0 ? 'hips' : `coil${i}`, coilPoint(i));

  // The long body, rounder below, with a pale stripe where it touches the ground.
  for (let i = 0; i < COIL_COUNT; i++) {
    const a = coilPoint(i);
    const c = coilPoint(i + 1);
    const r0 = coilThick(i / COIL_COUNT);
    const r1 = coilThick((i + 1) / COIL_COUNT);
    b.cone(a, c, r0, r1, { bone: `coil${i + 1}`, color: TEAL, k: 0.02 });
    b.pCone([a[0], a[1] - r0 * 1.05, a[2]], [c[0], c[1] - r1 * 1.05, c[2]], r0 * 0.62, r1 * 0.62, BELLY, {
      edge: 0.02,
    });
    // Broad scales along the back.
    for (const t of [0.12, 0.62]) {
      const p = mix(a, c, t);
      const r = r0 + (r1 - r0) * t;
      if (r > 0.04) b.pEll([p[0], p[1] + r * 0.95, p[2]], [r * 0.55, r * 0.5, r * 0.55], DEEP, { edge: 0.02 });
    }
  }
  const tip = coilPoint(COIL_COUNT);
  const pre = coilPoint(COIL_COUNT - 1);
  const dx = tip[0] - pre[0];
  const dz = tip[2] - pre[2];
  const l = Math.hypot(dx, dz);
  for (const s of [1, -1]) {
    b.cone(
      [tip[0], tip[1] + 0.005, tip[2]],
      [tip[0] + ((dx + s * dz * 0.75) / l) * 0.15, 0.05, tip[2] + ((dz - s * dx * 0.75) / l) * 0.15],
      0.04,
      0.018,
      { bone: `coil${COIL_COUNT}`, color: DEEP, k: 0.02 }
    );
  }

  // Raised front third.
  b.ell([0, 0.15, 0.28], [0.15, 0.15, 0.15], { bone: 'hips', color: TEAL, k: 0.05 });
  b.cone([0, 0.18, 0.28], [0, 0.4, 0.24], 0.148, 0.145, { bone: 'spine', color: TEAL, k: 0.05 });
  b.cone([0, 0.4, 0.24], [0, 0.6, 0.15], 0.145, 0.132, { bone: 'chest', color: TEAL, k: 0.05 });
  b.cone([0, 0.6, 0.15], [0, 0.88, 0.14], 0.132, 0.125, { bone: 'neck', color: TEAL, k: 0.05 });
  const belly: Vec3[] = [
    [0, 0.12, 0.42],
    [0, 0.38, 0.37],
    [0, 0.6, 0.27],
    [0, 0.84, 0.26],
  ];
  for (let i = 0; i < 3; i++) b.pCone(belly[i], belly[i + 1], 0.092, 0.088, BELLY, { edge: 0.014 });
  for (const [y, z] of [
    [0.24, 0.42],
    [0.35, 0.395],
    [0.46, 0.35],
    [0.57, 0.305],
    [0.68, 0.28],
    [0.78, 0.275],
  ])
    b.pBox([0, y, z], [0.105, 0.006, 0.08], 0.004, BELLY_LINE, { edge: 0.008, rot: qE(0.35, 0, 0) });

  // Big friendly head: round skull, full cheeks, soft blunt snout.
  b.ell([0, 1.09, 0.15], [0.285, 0.235, 0.255], { bone: 'head', color: TEAL, k: 0.05 });
  b.ell([0, 0.965, 0.31], [0.205, 0.115, 0.21], { bone: 'head', color: TEAL, k: 0.06 });
  b.ell([0.17, 0.985, 0.2], [0.11, 0.095, 0.13], { bone: 'head', color: TEAL, k: 0.05, mirror: true });
  b.ell([0, 0.895, 0.29], [0.165, 0.055, 0.185], { bone: 'jaw', color: BELLY, k: 0.02 });
  b.pEll([0, 0.86, 0.34], [0.24, 0.055, 0.26], BELLY, { edge: 0.02 });
  b.pEll([0, 1.33, 0.14], [0.11, 0.09, 0.22], DEEP, { edge: 0.05 });
  for (const { s } of SIDES) {
    b.pEll([0.215 * s, 0.975, 0.33], [0.055, 0.034, 0.08], 0xf0988c, { edge: 0.04 });
    b.pEll([0.055 * s, 1.0, 0.52], [0.016, 0.013, 0.04], INK, { edge: 0.008 });
    b.pEll([0.18 * s, 1.24, 0.22], [0.035, 0.03, 0.06], LIGHT, { edge: 0.02 });
    b.pEll([0.225 * s, 1.18, 0.14], [0.05, 0.035, 0.05], LIGHT, { edge: 0.02 });
    // Short soft horns beside the quill.
    b.bent([0.12 * s, 1.27, 0.08], [0.16 * s, 1.38, 0.03], [0.15 * s, 1.44, -0.06], 0.045, 0.018, {
      bone: 'head',
      color: INK,
      k: 0.02,
    });
    // Stiff rays that carry the ear fins.
    for (const [x, y, z] of [
      [0.45, 1.3, 0.0],
      [0.5, 1.15, -0.03],
      [0.44, 1.0, -0.02],
    ])
      b.cone([0.24 * s, 1.09, 0.12], [x * s, y, z], 0.035, 0.014, {
        bone: `ear${s > 0 ? 'L' : 'R'}2`,
        color: DEEP,
        k: 0.02,
      });
  }
  b.ell([0, 1.27, 0.02], [0.06, 0.06, 0.07], { bone: 'head', color: DEEP, k: 0.03 });

  return {
    parts: b.parts,
    paints: b.paints,
    bones,
    weightSigma: 0.04,
    height: 1.55,
    radius: 0.6,
    bakeCell: 0.0155,
    colorEdge: 0.01,
    decimateTo: 7000,
    evenMesh: true,
  };
}

// ---------------------------------------------------------------------------
// Glyphstone
// ---------------------------------------------------------------------------

/** A fired tablet: a soot-dark slab whose faces are painted in clay up to a dark rim. */
function tablet(b: Builder, pos: Vec3, half: Vec3, bevel: number, bone: string, color: number, rot?: Quat): void {
  b.box(pos, half, bevel, { bone, color: 0x6a3526, k: 0.012, rot });
  const e = 0.034;
  const [x, y, z] = half;
  for (const r of [
    [x + 0.02, y - e, z - e],
    [x - e, y + 0.02, z - e],
    [x - e, y - e, z + 0.02],
  ] as Vec3[])
    b.pBox(pos, r, Math.min(bevel, 0.05), color, { rot, edge: 0.022 });
}

export function glyphstoneDef(): SculptDef {
  const bones: BoneDef[] = [];
  const b = makeBuilder(bones);
  const TERRA = 0xd4733f;
  const ORANGE = 0xe88b48;
  const BRICK = 0xbd5a34;
  const SAND = 0xf0a865;
  const SOOT = 0x3c2020;

  b.bone('root', null, [0, 0, 0]);
  b.bone('hips', 'root', [0, 0.4, 0]);
  b.bone('spine', 'hips', [0, 0.52, 0]);
  b.bone('chest', 'spine', [0, 0.68, 0]);
  b.bone('neck', 'chest', [0, 0.88, 0.02]);
  b.bone('head', 'neck', [0, 0.94, 0.04]);
  b.bone('jaw', 'head', [0, 0.96, 0.2]);
  for (const { s, side } of SIDES) {
    b.bone(`slab${side}`, 'chest', [0.32 * s, 0.94, 0]);
    b.bone(`fore${side}Upper`, 'chest', [0.42 * s, 0.86, 0.01]);
    b.bone(`fore${side}Lower`, `fore${side}Upper`, [0.52 * s, 0.62, 0.03]);
    b.bone(`fore${side}Paw`, `fore${side}Lower`, [0.545 * s, 0.44, 0.07]);
    b.bone(`hind${side}Upper`, 'hips', [0.165 * s, 0.36, 0]);
    b.bone(`hind${side}Lower`, `hind${side}Upper`, [0.17 * s, 0.22, 0]);
    b.bone(`hind${side}Paw`, `hind${side}Lower`, [0.17 * s, 0.09, 0.01]);
  }

  // Trunk: three thick tablets with a dark core between them.
  b.ell([0, 0.62, 0], [0.24, 0.4, 0.17], { bone: 'spine', color: SOOT, k: 0.02 });
  tablet(b, [0, 0.38, 0], [0.265, 0.085, 0.2], 0.05, 'hips', BRICK);
  tablet(b, [0, 0.555, 0.01], [0.32, 0.075, 0.235], 0.05, 'spine', ORANGE, qE(0, 0.03, 0.02));
  tablet(b, [0, 0.77, 0.01], [0.38, 0.125, 0.265], 0.06, 'chest', TERRA, qE(0, -0.02, -0.012));

  // Head: one great block with its brow and jaw slabs.
  tablet(b, [0, 1.115, 0.06], [0.33, 0.2, 0.285], 0.09, 'head', ORANGE);
  tablet(b, [0.0, 1.335, 0.03], [0.27, 0.06, 0.23], 0.05, 'head', TERRA, qE(0.02, 0.05, 0.03));
  // Chimney at the back of the head.
  b.cyl([0.12, 1.42, -0.09], 0.075, 0.085, 0.02, { bone: 'head', color: BRICK, k: 0.012 });
  b.torus(0.07, 0.026, [0.12, 1.495, -0.09], { bone: 'head', color: SOOT, k: 0.008 });
  b.pCone([0.12, 1.49, -0.09], [0.12, 1.6, -0.09], 0.055, 0.055, 0x1c0f12, { edge: 0.01 });

  for (const { s, side } of SIDES) {
    tablet(b, [0.4 * s, 0.93, 0.0], [0.145, 0.07, 0.19], 0.05, `slab${side}`, SAND, qE(0, 0, -0.34 * s));
    b.cone([0.42 * s, 0.84, 0.01], [0.52 * s, 0.6, 0.03], 0.09, 0.085, {
      bone: `fore${side}Upper`,
      color: SOOT,
      k: 0.02,
    });
    tablet(b, [0.485 * s, 0.74, 0.02], [0.1, 0.085, 0.115], 0.045, `fore${side}Upper`, BRICK, qE(0, 0, 0.3 * s));
    // Mitten fists: a big block, the row of knuckles and a thumb.
    tablet(
      b,
      [0.55 * s, 0.445, 0.08],
      [0.155, 0.15, 0.175],
      0.075,
      `fore${side}Paw`,
      TERRA,
      qE(0.05, 0.08 * s, 0.06 * s)
    );
    tablet(b, [0.4 * s, 0.45, 0.17], [0.055, 0.075, 0.065], 0.04, `fore${side}Paw`, ORANGE, qE(0, 0.3 * s, 0));
    b.cone([0.165 * s, 0.38, 0], [0.17 * s, 0.14, 0], 0.095, 0.09, { bone: `hind${side}Upper`, color: SOOT, k: 0.02 });
    tablet(b, [0.17 * s, 0.24, 0.0], [0.115, 0.055, 0.125], 0.04, `hind${side}Lower`, ORANGE);
    tablet(b, [0.175 * s, 0.09, 0.035], [0.135, 0.085, 0.175], 0.055, `hind${side}Paw`, TERRA);
  }

  // Fine firing cracks and scorch marks.
  for (const line of [
    [
      [0.3, 1.28, 0.36],
      [0.24, 1.22, 0.36],
      [0.26, 1.17, 0.36],
    ],
    [
      [-0.34, 0.88, 0.28],
      [-0.29, 0.83, 0.29],
      [-0.31, 0.78, 0.29],
    ],
    [
      [0.2, 0.62, 0.25],
      [0.16, 0.57, 0.25],
      [0.18, 0.52, 0.25],
    ],
    [
      [0.1, 1.2, -0.23],
      [0.03, 1.12, -0.23],
      [0.07, 1.03, -0.23],
    ],
  ] as Vec3[][])
    for (let i = 0; i < 2; i++) b.pCone(line[i], line[i + 1], 0.008, 0.006, 0x7a3a28, { edge: 0.008 });
  for (const { s } of SIDES) b.pEll([0.235 * s, 1.03, 0.34], [0.05, 0.03, 0.04], 0xf27a4e, { edge: 0.03 });

  return {
    parts: b.parts,
    paints: b.paints,
    bones,
    weightSigma: 0.012,
    height: 1.5,
    radius: 0.62,
    bakeCell: 0.0155,
    colorEdge: 0.006,
    decimateTo: 7100,
    evenMesh: true,
  };
}

// ---------------------------------------------------------------------------
// Foldwing
// ---------------------------------------------------------------------------

export function foldwingDef(): SculptDef {
  return {
    parts: [],
    paints: [],
    bones: FOLD_BONES,
    weightSigma: 0.05,
    height: 1.5,
    radius: 0.6,
    bakeCell: 0.02,
    folded: { mesh: buildFoldwing(), eye: [0.128, 1.315, 0.515], eyeNormal: [0.88, 0.22, 0.42], mouth: [0, 1.2, 0.7] },
  };
}

// ---------------------------------------------------------------------------
// The Reader
// ---------------------------------------------------------------------------

export function readerDef(): SculptDef {
  const bones: BoneDef[] = [];
  const b = makeBuilder(bones);
  const ROBE = 0x354a96;
  const FOLD = 0x24326f;
  const ROBE_LIGHT = 0x4a62b4;
  const BRASS = 0xe0a940;
  const BRASS_DARK = 0xa8742c;
  const NIGHT = 0x1a2350;
  const FOAM = 0xd4f2e4;
  const FOAM_DARK = 0x9ad4c8;
  const HAND = 0x62e6cc;
  const CORAL = 0xf0685a;
  const LEATHER = 0x7c3040;
  const PAPER = 0xfbeccb;

  b.bone('root', null, [0, 0, 0]);
  b.bone('hips', 'root', [0, 1.35, -0.05]);
  b.bone('spine', 'hips', [0, 1.9, -0.05]);
  b.bone('chest', 'spine', [0, 2.45, -0.05]);
  b.bone('neck', 'chest', [0, 3.0, 0.05]);
  b.bone('head', 'neck', [0, 3.3, 0.12]);
  b.bone('jaw', 'head', [0, 3.25, 0.5]);
  b.bone('hood1', 'head', [0, 4.1, -0.12]);
  b.bone('hood2', 'hood1', [0.24, 4.62, -0.3]);
  b.bone('beard1', 'head', [0, 3.25, 0.55]);
  b.bone('beard2', 'beard1', [0, 2.85, 0.7]);
  b.bone('beard3', 'beard2', [0, 2.45, 0.76]);
  for (const { s, side } of SIDES) {
    b.bone(`fore${side}Upper`, 'chest', [0.82 * s, 2.75, 0]);
    b.bone(`fore${side}Lower`, `fore${side}Upper`, [1.3 * s, 2.2, 0.35]);
    b.bone(`fore${side}Paw`, `fore${side}Lower`, [1.42 * s, 2.02, 1.02]);
    b.bone(`claw${side}`, `fore${side}Paw`, [1.36 * s, 2.0, 1.3]);
  }
  for (const [name, x, z] of [
    ['gownF', 0, 0.5],
    ['gownB', 0, -0.6],
    ['gownL', 0.55, -0.05],
    ['gownR', -0.55, -0.05],
    ['gownFL', 0.4, 0.35],
    ['gownFR', -0.4, 0.35],
    ['gownBL', 0.4, -0.45],
    ['gownBR', -0.4, -0.45],
  ] as const)
    b.bone(name, 'hips', [x, 1.4, z]);
  b.bone('book', 'hips', BOOK.center);
  b.bone('bookL', 'book', BOOK.center);
  b.bone('bookR', 'book', BOOK.center);
  b.bone('leaf', 'book', [BOOK.center[0], BOOK.center[1] + 0.06, BOOK.center[2]]);

  // Robe: a heavy bell in broad folds.
  b.ell([0, 2.55, -0.06], [0.86, 0.5, 0.56], { bone: 'chest', color: ROBE, k: 0.12 });
  b.cone([0, 2.4, -0.05], [0, 1.75, -0.05], 0.66, 0.66, { bone: 'spine', color: ROBE, k: 0.14, scale: [1, 1, 0.9] });
  b.cone([0, 1.75, -0.05], [0, 0.55, -0.05], 0.68, 0.98, { bone: 'hips', color: ROBE, k: 0.14, scale: [1, 1, 0.92] });
  const gown = (a: number): string => {
    const x = Math.sin(a);
    const z = Math.cos(a);
    return `gown${z > 0.38 ? 'F' : z < -0.38 ? 'B' : ''}${x > 0.38 ? 'L' : x < -0.38 ? 'R' : ''}`;
  };
  const N = 16;
  for (let i = 0; i < N; i++) {
    const a = (i / N) * Math.PI * 2;
    const x = Math.sin(a);
    const z = Math.cos(a);
    const big = i % 2 === 0;
    b.bent(
      [x * 0.6, 2.0, z * 0.52 - 0.05],
      [x * 0.86, 1.1, z * 0.78 - 0.05],
      [x * (big ? 1.34 : 1.2), 0.2, z * (big ? 1.24 : 1.1) - 0.05],
      0.14,
      big ? 0.2 : 0.15,
      { bone: gown(a), color: big ? ROBE : FOLD, k: 0.05 }
    );
    b.pEll([x * (big ? 1.36 : 1.24), 0.42, z * (big ? 1.26 : 1.14) - 0.05], [0.26, 0.05, 0.26], BRASS, { edge: 0.02 });
  }
  // Brass front band, belt and the star clasp.
  b.pBox([0, 0.6, 0.95], [0.17, 1.25, 0.6], 0.02, ROBE_LIGHT, { edge: 0.02 });
  for (const { s } of SIDES) b.pBox([0.19 * s, 0.6, 0.95], [0.03, 1.25, 0.6], 0.01, BRASS, { edge: 0.014 });
  b.torus(0.66, 0.075, [0, 1.83, -0.05], { bone: 'spine', color: BRASS_DARK, k: 0.03, scale: [1.02, 1.3, 0.95] });
  b.ell([0, 1.83, 0.57], [0.15, 0.15, 0.07], { bone: 'spine', color: BRASS, k: 0.02 });

  // Shelves in the folds: a dark niche, a brass board and leaning books, at both sides and behind.
  const SPINES = [CORAL, 0x4fc4b8, 0xf2d49a, 0xd98a3a, 0x7a5cc0, 0xe85c6c, 0x8fd0c0];
  const shelf = (a: number, y: number, count: number, reach: number, bone: string): void => {
    const rot = qE(0, a, 0);
    const at = (u: number, h: number, d: number): Vec3 => [
      Math.cos(a) * u + Math.sin(a) * d,
      h,
      -Math.sin(a) * u + Math.cos(a) * d - 0.05,
    ];
    const half = count * 0.066 + 0.05;
    b.box(at(0, y - 0.215, reach), [half + 0.05, 0.04, 0.13], 0.02, { bone, color: BRASS, k: 0.015, rot });
    b.box(at(0, y + 0.24, reach - 0.04), [half + 0.05, 0.035, 0.11], 0.02, { bone, color: BRASS_DARK, k: 0.015, rot });
    b.box(at(0, y, reach - 0.12), [half, 0.22, 0.12], 0.02, { bone, color: NIGHT, k: 0.015, rot });
    for (let i = 0; i < count; i++) {
      const h = 0.15 + 0.04 * Math.sin(i * 2.7 + a * 3);
      b.box(at((i - (count - 1) / 2) * 0.132, y - 0.175 + h, reach + 0.01), [0.056, h, 0.09], 0.016, {
        bone,
        color: SPINES[(i * 3 + Math.round(a * 2) + 7) % SPINES.length],
        k: 0.006,
        rot: qE(0, a, i === count - 1 ? 0.12 : 0),
      });
    }
  };
  shelf(0.92, 1.12, 4, 0.98, 'gownFL');
  shelf(-0.92, 1.12, 4, 0.98, 'gownFR');
  shelf(Math.PI, 1.3, 6, 0.86, 'gownB');
  shelf(Math.PI, 0.72, 6, 1.06, 'gownB');

  // Shoulders with a sea-worn crust: barnacles and two little trees of coral.
  for (const { s, side } of SIDES) {
    b.ell([0.8 * s, 2.72, -0.04], [0.38, 0.32, 0.4], { bone: `fore${side}Upper`, color: ROBE, k: 0.12 });
    for (const [x, y, z, r] of [
      [0.72, 3.0, 0.14, 0.085],
      [0.88, 2.97, 0.02, 0.1],
      [1.02, 2.87, 0.18, 0.08],
      [0.7, 3.02, -0.14, 0.075],
    ] as const) {
      const f = s > 0 ? 1 : 0.92;
      b.cone([x * s, y, z * f], [x * 1.05 * s, y + 0.1, z * f], r, r * 0.62, {
        bone: `fore${side}Upper`,
        color: 0xe8dcc4,
        k: 0.012,
      });
      b.pEll([x * 1.06 * s, y + 0.155, z * f], [r * 0.45, 0.05, r * 0.45], 0x6a5a6a, { edge: 0.02 });
    }
    const c: Vec3 = [0.98 * s, 2.9, -0.22];
    for (const [dx, dy, dz] of [
      [0.04, 0.42, -0.04],
      [0.24, 0.3, 0.02],
      [-0.14, 0.32, -0.12],
    ]) {
      const e: Vec3 = [c[0] + dx * s, c[1] + dy, c[2] + dz];
      b.cone(c, e, 0.065, 0.05, { bone: `fore${side}Upper`, color: CORAL, k: 0.03 });
      const m = mix(c, e, 0.55);
      b.cone(m, [m[0] + (dx * 0.4 + 0.1) * s, m[1] + 0.15, m[2] + 0.07], 0.048, 0.042, {
        bone: `fore${side}Upper`,
        color: 0xff8a72,
        k: 0.02,
      });
    }

    // Wide bell sleeves with brass cuffs.
    const sh: Vec3 = [0.84 * s, 2.68, 0];
    const el: Vec3 = [1.24 * s, 2.2, 0.35];
    const wr: Vec3 = [1.53 * s, 2.06, 0.82];
    b.cone(sh, el, 0.3, 0.29, { bone: `fore${side}Upper`, color: ROBE, k: 0.08 });
    b.cone(el, wr, 0.27, 0.25, { bone: `fore${side}Lower`, color: ROBE, k: 0.08 });
    b.bent([1.32 * s, 2.0, 0.5], [1.44 * s, 1.62, 0.72], [1.46 * s, 1.36, 0.86], 0.26, 0.09, {
      bone: `fore${side}Lower`,
      color: ROBE,
      k: 0.08,
    });
    b.pBox([1.56 * s, 1.85, 1.02], [0.31, 0.75, 0.085], 0.02, BRASS, { rot: qE(-0.12, 0, 0), edge: 0.02 });
    b.pEll([1.43 * s, 2.0, 1.21], [0.27, 0.3, 0.13], NIGHT, { edge: 0.02 });

    // Big soft hands at the edges of the book.
    b.ell([1.43 * s, 2.0, 1.22], [0.19, 0.125, 0.22], { bone: `fore${side}Paw`, color: HAND, k: 0.05 });
    for (const [k, x0, z0, x1, z1, y1] of [
      [0, 1.36, 1.36, 1.06, 1.46, 2.0],
      [1, 1.4, 1.4, 1.06, 1.63, 2.0],
      [2, 1.44, 1.38, 1.1, 1.8, 2.0],
      [3, 1.36, 1.2, 1.19, 1.26, 2.32],
    ]) {
      const r = k === 3 ? 0.085 : 0.08;
      b.bent(
        [x0 * s, 2.0, z0],
        [((x0 + x1) / 2 + 0.05) * s, k === 3 ? 2.16 : 2.0, (z0 + z1) / 2],
        [x1 * s, y1, z1],
        r,
        r * 0.72,
        {
          bone: `claw${side}`,
          color: HAND,
          k: 0.03,
        }
      );
    }
  }

  // Hood: a deep cowl around a face of night sky, its tip hanging over like a nightcap.
  b.ell([0, 3.6, -0.06], [0.74, 0.8, 0.6], { bone: 'head', color: ROBE, k: 0.08 });
  b.ell([0, 3.02, 0.0], [0.72, 0.3, 0.55], { bone: 'neck', color: ROBE, k: 0.12 });
  const rim = 18;
  for (let i = 0; i < rim; i++) {
    const p = (j: number): Vec3 => {
      const a = (j / rim) * Math.PI * 2;
      const c = Math.cos(a);
      return [Math.sin(a) * 0.57, 3.54 + c * 0.64, 0.46 + 0.1 * Math.max(0, c) - 0.05 * Math.max(0, -c)];
    };
    b.cap(p(i), p(i + 1), 0.125, { bone: 'head', color: ROBE, k: 0.04 });
    const q = p(i);
    const r = p(i + 1);
    b.pCone([q[0] * 0.97, q[1], q[2] + 0.125], [r[0] * 0.97, r[1], r[2] + 0.125], 0.055, 0.055, BRASS, { edge: 0.014 });
  }
  b.ell([0, 3.5, 0.3], [0.5, 0.54, 0.34], { bone: 'head', color: NIGHT, k: 0.03 });
  b.ell([0, 3.42, 0.62], [0.085, 0.1, 0.1], { bone: 'head', color: 0x27336c, k: 0.05 });
  b.bent([0, 4.1, -0.1], [0.02, 4.75, -0.28], [0.42, 4.86, -0.34], 0.5, 0.17, { bone: 'hood1', color: ROBE, k: 0.1 });
  b.bent([0.4, 4.86, -0.34], [0.68, 4.86, -0.34], [0.72, 4.56, -0.34], 0.17, 0.06, {
    bone: 'hood2',
    color: ROBE,
    k: 0.06,
  });
  b.pEll([0.13, 4.62, -0.24], [0.5, 0.055, 0.5], BRASS, { rot: qE(0, 0, -0.42), edge: 0.018 });

  // Brows, moustache and the long beard of sea-foam.
  for (const { s } of SIDES) {
    b.bent([0.07 * s, 3.86, 0.63], [0.2 * s, 3.86, 0.67], [0.41 * s, 3.66, 0.58], 0.06, 0.03, {
      bone: 'head',
      color: FOAM,
      k: 0.02,
    });
    b.bent([0.04 * s, 3.3, 0.72], [0.22 * s, 3.32, 0.76], [0.44 * s, 3.08, 0.72], 0.095, 0.035, {
      bone: 'beard1',
      color: FOAM,
      k: 0.03,
    });
  }
  b.ell([0, 3.17, 0.6], [0.3, 0.18, 0.16], { bone: 'beard1', color: FOAM, k: 0.06 });
  b.ell([0, 2.85, 0.68], [0.3, 0.32, 0.13], { bone: 'beard2', color: FOAM, k: 0.08 });
  for (const [x, ex, ey, r, c] of [
    [0.24, 0.42, 2.62, 0.12, FOAM_DARK],
    [-0.24, -0.42, 2.6, 0.12, FOAM_DARK],
    [0.14, 0.24, 2.4, 0.13, FOAM],
    [-0.14, -0.22, 2.42, 0.13, FOAM],
    [0, 0.04, 2.36, 0.14, FOAM],
  ] as const) {
    b.bent([x, 3.05, 0.66], [x * 1.5, 2.85, 0.76], [(x + ex) / 2, 2.68, 0.8], r, r, {
      bone: 'beard2',
      color: c,
      k: 0.03,
    });
    b.bent([(x + ex) / 2, 2.68, 0.8], [ex * 1.1, 2.5, 0.84], [ex + 0.07, ey, 0.88], r, 0.03, {
      bone: 'beard3',
      color: c,
      k: 0.03,
    });
  }

  // The book: covers with brass corners and two thick blocks of pages.
  for (const { s, side } of SIDES) {
    const rot = qE(-BOOK.tilt, 0, BOOK.gull * s);
    const mid = bookPoint(s, 0.5, 0, 0);
    const lift = bookPoint(s, 0.48, 0, 0.055);
    b.box(mid, [BOOK.halfW + 0.03, 0.036, BOOK.halfH + 0.05], 0.02, {
      bone: `book${side}`,
      color: LEATHER,
      k: 0.004,
      rot,
    });
    b.box(lift, [BOOK.halfW - 0.02, 0.05, BOOK.halfH - 0.02], 0.02, {
      bone: `book${side}`,
      color: PAPER,
      k: 0.004,
      rot,
    });
    // Brass on the far corners only: the near ones lie against the cuffs and would grow into them.
    b.box(bookPoint(s, 0.99, 0.99, -0.005), [0.1, 0.05, 0.1], 0.025, {
      bone: `book${side}`,
      color: BRASS,
      k: 0.004,
      rot,
    });
  }
  b.cap(bookPoint(1, 0, -1.04, -0.03), bookPoint(1, 0, 1.04, -0.03), 0.05, {
    bone: 'book',
    color: BRASS_DARK,
    k: 0.01,
  });

  return {
    parts: b.parts,
    paints: b.paints,
    bones,
    weightSigma: 0.05,
    height: 5,
    radius: 1.7,
    bakeCell: 0.031,
    colorEdge: 0.014,
    decimateTo: 14600,
    evenMesh: true,
  };
}
