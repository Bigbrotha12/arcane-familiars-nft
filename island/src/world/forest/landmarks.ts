import * as THREE from 'three';
import { mulberry32 } from '../noise.ts';
import { FOREST_ECHO, FOREST_LANDMARKS, FOREST_ROCKS, fallenTrunkZ } from './layout.ts';
import type { LandmarkSpot } from './layout.ts';
import { bridgeDistance, clearHeight, onRim } from './places.ts';
import { SURFACE } from './sculpt.ts';
import type { Sculpt, Vec3 } from './sculpt.ts';
import { WOOD, paperLantern, root } from './trees.ts';
import type { Painted } from './trees.ts';
import { forestNoiseGLSL, forestStateGLSL, glslHex, stateUniforms } from './uniforms.ts';

const STONE = 0x7d8794;
const STONE_DARK = 0x59616f;

/** Place in a landmark's own frame: `side` along the rim, `front` towards the middle. */
function at(s: LandmarkSpot, side: number, y: number, front: number): Vec3 {
  const c = Math.cos(s.angle);
  const n = Math.sin(s.angle);
  return [s.x + c * front - n * side, y, s.z + n * front + c * side];
}

export function mushroom(
  sc: Sculpt,
  x: number,
  y: number,
  z: number,
  h: number,
  r: number,
  hex: number,
  glow = 0.35
): void {
  const o = { segs: 9 };
  sc.lathe(
    [x, y, z],
    [
      [r * 0.26, 0],
      [r * 0.18, h * 0.5],
      [r * 0.2, h],
    ],
    [0xb9ad9c, 0xd9cfbe],
    { ...o, segs: 6 }
  );
  sc.lathe(
    [x, y + h, z],
    [
      [r * 0.2, 0.02],
      [r * 0.95, -r * 0.12],
      [r, r * 0.04],
      [r * 0.78, r * 0.38],
      [r * 0.4, r * 0.58],
      [0.001, r * 0.64],
    ],
    [0x9a8f8a, 0xc4b6a4, hex, hex],
    { ...o, glow }
  );
}

function fungusStair(p: Painted): void {
  const s = FOREST_LANDMARKS.stair;
  const sc = p.sculpts[0]!;
  // the fallen root it grows on climbs out of the clearing, up towards the snow
  const climb = (k: number): number => 0.26 + k * 0.3 + k * k * 0.045;
  const under = [-0.5, 1, 2.5, 4, 6, 8, 11];
  sc.tube(
    under.map((k) => at(s, 0.12 * Math.sin(k), climb(k) - 1.32, 1.5 - k * 0.92)),
    [0.7, 1.05, 1.2, 1.25, 1.25, 1.2, 1.1],
    WOOD.oak,
    { surface: SURFACE.oak, sides: 14, lobes: 0.06, moss: 0.25, seed: 3 }
  );
  const tones = [0xc98a62, 0xb87a5e, 0xd6a274];
  for (let k = 0; k < 9; k++) {
    const front = 1.5 - k * 0.92;
    const y = climb(k);
    const side = (k % 2 ? -1 : 1) * 0.34;
    const c = at(s, side, y, front);
    const r = 1.18 - k * 0.03;
    sc.lathe(
      c,
      [
        [0.1, -0.3],
        [r * 0.7, -0.12],
        [r * 0.98, 0],
        [r, 0.07],
        [r * 0.9, 0.12],
        [r * 0.5, 0.15],
        [0.001, 0.15],
      ],
      [0x9b7a62, 0xe8d6bc, 0xf2e2c8, tones[k % 3]!],
      { surface: SURFACE.fungus, segs: 18, lobes: 0.05, lobeCount: 5, seed: k * 1.3 }
    );
    if (k > 2) {
      const cap = r * (0.4 + k * 0.055);
      sc.blob([c[0] - 0.1, y + 0.13, c[2] - 0.08], [cap, 0.1 + k * 0.014, cap * 0.85], 0xe6eef8, {
        surface: SURFACE.snow,
        segs: 12,
        rings: 5,
        flat: 0.5,
        lump: 0.2,
        seed: k,
        under: 0xaebfda,
      });
    }
  }
  for (const [side, front, r] of [
    [-1.9, -0.3, 0.8],
    [1.8, -0.7, 0.95],
    [-1.2, -2.2, 0.9],
    [2.4, 0.5, 0.45],
    [-2.7, 0.6, 0.4],
  ] as const) {
    const c = at(s, side, 0, front);
    sc.blob(c, [r * 1.25, r * 0.5, r], 0xe4ecf7, {
      surface: SURFACE.snow,
      segs: 12,
      rings: 5,
      flat: 0.48,
      lump: 0.16,
      seed: r * 9,
      under: 0xa9bbd8,
    });
  }
  const l = at(s, 1.75, 1.9, 0.2);
  sc.tube([at(s, 0.5, 1.7, -1.6), at(s, 1.3, 2.7, -0.6), [l[0], l[1] + 0.42, l[2]]], [0.13, 0.07, 0.03], WOOD.oak, {
    surface: SURFACE.oak,
    sides: 6,
  });
  paperLantern(p, 0, l[0], l[1], l[2], 0.24, 0xf2ac58);
}

function hollowStump(p: Painted): void {
  const s = FOREST_LANDMARKS.stump;
  const sc = p.sculpts[1]!;
  const c: Vec3 = [s.x, 0, s.z];
  sc.lathe(
    c,
    [
      [2.75, -0.2],
      [2.42, 0.35],
      [2.2, 1.0],
      [2.16, 1.75],
    ],
    [0x5d4550, 0x745662],
    {
      surface: SURFACE.oak,
      segs: 44,
      lobes: 0.065,
      lobeCount: 9,
      moss: 0.2,
    }
  );
  sc.lathe(
    c,
    [
      [2.16, 1.75],
      [2.0, 1.86],
      [1.72, 1.84],
      [1.62, 1.72],
    ],
    [0xb89a78, 0xc7a985],
    {
      surface: SURFACE.cut,
      segs: 44,
      lobes: 0.065,
      lobeCount: 9,
      moss: 0.2,
    }
  );
  sc.lathe(
    c,
    [
      [1.62, 1.72],
      [1.5, 1.0],
      [1.4, 0.3],
    ],
    [0x7a4a38, 0xb56a34, 0xe09338],
    { segs: 32, lobes: 0.05, lobeCount: 9, glow: 0.42 }
  );
  sc.plate([s.x, 0.32, s.z], 1.42, 0xe89c3c, { segs: 24, glow: 0.45 });
  p.glows.push({ x: s.x, y: 1.5, z: s.z, r: 3.6, hex: 0xff9c3c, strength: 0.6 });
  // a crack in the bark with light behind it
  const crack: Vec3[] = [
    at(s, 0.1, 0.1, 2.52),
    at(s, -0.12, 0.55, 2.36),
    at(s, 0.08, 1.0, 2.24),
    at(s, -0.04, 1.4, 2.2),
  ];
  sc.tube(crack, [0.15, 0.2, 0.13, 0.03], 0xf0a040, { sides: 10, glow: 0.6 });
  p.glows.push({ x: crack[1]![0], y: 0.7, z: crack[1]![2], r: 1.5, hex: 0xffa848, strength: 0.6 });
  for (const [side, len] of [
    [-1.05, 2.0],
    [-0.35, 1.4],
    [0.5, 1.5],
    [1.15, 2.1],
    [2.2, 1.6],
    [-2.2, 1.6],
  ] as const) {
    const a = s.angle + side;
    root(
      sc,
      [s.x + Math.cos(a) * 2.1, 0.55, s.z + Math.sin(a) * 2.1],
      [s.x + Math.cos(a + 0.2) * (2.4 + len), -0.14, s.z + Math.sin(a + 0.2) * (2.4 + len)],
      0.42,
      0.1,
      WOOD.oak,
      side * 4
    );
  }
  for (const [a, y, r] of [
    [0.7, 0.9, 0.42],
    [0.95, 0.6, 0.36],
    [-0.85, 1.15, 0.38],
    [-1.1, 0.75, 0.46],
    [-0.7, 0.5, 0.3],
  ] as const) {
    const t = s.angle + a;
    sc.lathe(
      [s.x + Math.cos(t) * 2.3, y, s.z + Math.sin(t) * 2.3],
      [
        [0.05, -0.1],
        [r, -0.02],
        [r, 0.05],
        [r * 0.5, 0.1],
        [0.001, 0.1],
      ],
      [0xb8906a, 0xf0dcc0, 0xdb9a60],
      {
        surface: SURFACE.fungus,
        segs: 12,
      }
    );
  }
  // a branch still alive on the old wood, and the lantern on it
  const l = at(s, -2.7, 1.75, 1.3);
  sc.tube(
    [at(s, -1.7, 1.5, 0.3), at(s, -2.1, 2.5, 0.6), at(s, -2.6, 2.7, 1.1), [l[0], l[1] + 0.48, l[2]]],
    [0.22, 0.13, 0.08, 0.03],
    WOOD.oak,
    { surface: SURFACE.oak, sides: 7, moss: 0.3 }
  );
  paperLantern(p, 1, l[0], l[1], l[2], 0.27, 0xf6c07a);
  p.foliage[1]!.clump(l[0], l[1] + 1.05, l[2] - 0.3, 0.75, 0.6, 0.7, 26, 0.36);
}

function fallenTrunk(p: Painted): void {
  const s = FOREST_LANDMARKS.pond;
  const sc = p.sculpts[3]!;
  const z = fallenTrunkZ(0);
  const path = (
    [
      [-19, 0.6],
      [-14.5, 1.3],
      [-9, 1.9],
      [-2, 2.3],
      [5, 2.4],
      [11, 2.3],
      [16, 1.9],
      [20, 1.3],
    ] as const
  ).map(([dx, y]): Vec3 => [s.x + dx, y, fallenTrunkZ(dx)]);
  sc.tube(path, [2.6, 2.35, 2.2, 2.1, 2.0, 1.85, 1.7, 1.6], WOOD.oak, {
    surface: SURFACE.oak,
    sides: 26,
    lobes: 0.045,
    lobeCount: 7,
    moss: 0.34,
    seed: 2,
  });
  // torn root plate on the left end
  const foot = path[0]!;
  for (let k = 0; k < 11; k++) {
    const a = (k / 11) * Math.PI * 2;
    const y = Math.sin(a);
    const w = Math.cos(a);
    sc.tube(
      [
        [foot[0] + 0.6, foot[1] + y * 1.4, foot[2] + w * 1.4],
        [foot[0] - 0.9, foot[1] + y * 3.1, foot[2] + w * 2.6],
        [foot[0] - 1.3 - Math.sin(k * 3) * 0.7, foot[1] + y * 4.4 + 0.3, foot[2] + w * 3.7],
      ],
      [0.75, 0.4, 0.08],
      WOOD.oak,
      { surface: SURFACE.oak, sides: 7, moss: 0.25, seed: k }
    );
  }
  // broken limbs that prop it up, with a lantern below
  for (const [dx, up, len] of [
    [-6.5, 1, 1.7],
    [3.4, 1, 2.1],
    [9.5, 1, 1.5],
    [0.5, -1, 1.6],
  ] as const) {
    const x = s.x + dx;
    const y = 2.1 + up * 1.4;
    sc.tube(
      [
        [x, y, z + 0.5],
        [x + 0.3, y + up * len * 0.6, z + 1.0],
        [x + 0.9, y + up * len, z + 1.3],
      ],
      [0.42, 0.28, 0.14],
      WOOD.oak,
      {
        surface: SURFACE.oak,
        sides: 8,
        cap: true,
        moss: 0.3,
      }
    );
  }
  for (const [dx, dy, dz, r, hex] of [
    [5.6, 0.75, 2.6, 0.27, 0xf2ac58],
    [-6.9, 0.7, 2.6, 0.22, 0xf6c888],
  ] as const) {
    const x = s.x + dx;
    sc.tube(
      [
        [x - 0.3, 2.6, z + 1.4],
        [x - 0.1, 2.5, z + 2.2],
        [x, dy + 0.55 + r, z + dz],
      ],
      [0.14, 0.08, 0.03],
      WOOD.oak,
      { surface: SURFACE.oak, sides: 5 }
    );
    paperLantern(p, 3, x, dy + 0.35, z + dz, r, hex);
  }
  // round stones and moss along the water
  const rnd = mulberry32(88);
  for (let k = 0; k < 17; k++) {
    const a = 0.1 + (k / 17) * Math.PI * 2;
    const rr = s.r * (0.98 + 0.05 * Math.sin(a * 3 + 1)) + 0.1;
    const r = 0.24 + rnd() * 0.26;
    sc.blob(
      [s.x + Math.cos(a) * rr, 0.02, s.z + Math.sin(a) * rr],
      [r * 1.25, r * 0.7, r],
      k % 3 ? STONE : STONE_DARK,
      {
        surface: SURFACE.stone,
        moss: 0.6,
        segs: 9,
        rings: 5,
        flat: 0.35,
        seed: k,
      }
    );
  }
}

function antlerRoots(p: Painted): void {
  const sc = p.sculpts[4]!;
  const rnd = mulberry32(4040);
  for (let k = 0; k < 17; k++) {
    const a = (k / 17) * Math.PI * 2 + 0.1;
    const base = onRim(4, a, 0.1);
    if (bridgeDistance(base.x, base.z) < 4) continue;
    const h = Math.min(4.6 + rnd() * 2.6, clearHeight(base.x, base.z, 0.7));
    if (h < 0.7) continue;
    const c = Math.cos(a);
    const s = Math.sin(a);
    // place along the outward lean `o` and along the rim `w`
    const q = (o: number, y: number, w: number): Vec3 => [base.x + c * o - s * w, y, base.z + s * o + c * w];
    const f = h / 6;
    const turn = rnd() < 0.5 ? 1 : -1;
    const o = { surface: SURFACE.oak, moss: 0.28, sides: 9, lobes: 0.05 };
    const hex = 0x9a8580;
    sc.tube(
      [
        q(-1.3, -0.25, -0.5 * turn),
        q(-0.5, 0.25, -0.2 * turn),
        q(0.25, 1.3 * f, 0),
        q(0.9, 3 * f, 0.5 * turn),
        q(0.8, 4.8 * f, 1.3 * turn),
        q(0.1, 6 * f, 1.9 * turn),
      ],
      [0.4, 0.8, 0.78, 0.56, 0.32, 0.06],
      hex,
      { ...o, seed: k }
    );
    sc.tube(
      [q(0.5, 1.9 * f, 0.1), q(0.4, 3 * f, -0.9 * turn), q(-0.1, 4.2 * f, -1.3 * turn)],
      [0.48, 0.28, 0.05],
      hex,
      {
        ...o,
        seed: k + 3,
      }
    );
    sc.tube(
      [q(0.9, 3.4 * f, 0.6 * turn), q(1.5, 4.3 * f, 0.3 * turn), q(1.6, 5.4 * f, 0.5 * turn)],
      [0.34, 0.2, 0.04],
      hex,
      { ...o, seed: k + 5 }
    );
  }
}

function archiveDoor(p: Painted): void {
  const s = FOREST_LANDMARKS.archiveDoor;
  const sc = p.sculpts[4]!;
  const yaw = s.angle - Math.PI / 2;
  const stone = { surface: SURFACE.stone, moss: 0.25 };
  // a low walled stair that leads down between the roots
  for (const side of [-1.35, 1.35]) {
    sc.box(at(s, side, 0.34, 0.7), [0.5, 0.95, 3.4], yaw, STONE, stone);
    sc.blob(at(s, side, 0.82, 2.35), [0.4, 0.34, 0.4], STONE, { ...stone, segs: 10, rings: 6, seed: side });
  }
  for (let k = 0; k < 6; k++) {
    const shade = new THREE.Color(0x98a0aa).lerp(new THREE.Color(0x2c2c44), k / 5).getHex();
    sc.box(at(s, 0, 0.44 - k * 0.075 - 0.1, 2.1 - k * 0.5), [2.3, 0.26, 0.52], yaw, shade, { surface: SURFACE.stone });
  }
  // carved door: arch, two leaves, an open book over them
  sc.box(at(s, 0, 1.0, -0.98), [2.1, 2.1, 0.22], yaw, 0x4b4058, { surface: SURFACE.oak });
  const arch: Vec3[] = [];
  for (let k = 0; k <= 12; k++) {
    const a = Math.PI * (k / 12);
    arch.push(at(s, Math.cos(a) * 1.35, 1.15 + Math.sin(a) * 1.3, -0.8));
  }
  sc.tube(
    [at(s, 1.35, -0.1, -0.8), ...arch, at(s, -1.35, -0.1, -0.8)],
    arch.map(() => 0.27).concat([0.3, 0.3]),
    0xa4a4ae,
    { ...stone, sides: 8 }
  );
  sc.box(at(s, 0, 1.0, -0.84), [0.05, 1.9, 0.04], yaw, 0x2a2438);
  for (const side of [-1, 1]) {
    sc.tube(
      [at(s, 0, 1.62, -0.8), at(s, side * 0.3, 1.74, -0.8), at(s, side * 0.58, 1.62, -0.8)],
      [0.035, 0.045, 0.035],
      0xe8c27a,
      { sides: 5, glow: 0.5 }
    );
    sc.tube(
      [
        at(s, 0, 1.36, -0.8),
        at(s, side * 0.3, 1.48, -0.8),
        at(s, side * 0.58, 1.36, -0.8),
        at(s, side * 0.58, 1.62, -0.8),
      ],
      [0.035, 0.045, 0.04, 0.035],
      0xe8c27a,
      { sides: 5, glow: 0.5 }
    );
  }
  // the roots that grew over it
  for (const [side, h, r] of [
    [-3.1, 2.7, 0.62],
    [3.1, 2.8, 0.66],
    [-2.3, 3.2, 0.44],
    [2.2, 3.3, 0.46],
  ] as const) {
    sc.tube(
      [
        at(s, side * 1.25, -0.3, 1.5),
        at(s, side * 1.05, 0.9, 0.5),
        at(s, side * 0.72, h * 0.86, -0.7),
        at(s, side * 0.1, h + 0.25, -1.3),
        at(s, -side * 0.6, h - 0.2, -1.9),
        at(s, -side, 0.4, -2.6),
      ],
      [r * 0.5, r * 0.95, r, r * 0.9, r * 0.7, r * 0.5],
      WOOD.oak,
      { surface: SURFACE.oak, sides: 11, lobes: 0.05, moss: 0.4, seed: side }
    );
  }
  // one torn page, forgotten on the second step
  const o = { glow: 0.12 };
  const c = [
    at(s, 0.1, 0.53, 1.92),
    at(s, 0.62, 0.55, 1.8),
    at(s, 0.7, 0.6, 2.18),
    at(s, 0.38, 0.54, 2.3),
    at(s, 0.2, 0.57, 2.26),
  ];
  const cream = new THREE.Color(0xfbf1dc);
  const ids = c.map((v) => sc.vertex(v, [0, 1, 0], cream, 0, 0, o));
  sc.idx.push(ids[0]!, ids[1]!, ids[2]!, ids[0]!, ids[2]!, ids[3]!, ids[0]!, ids[3]!, ids[4]!);
  for (const side of [-1.9, 1.9]) {
    const l = at(s, side, 1.45, 1.6);
    sc.tube(
      [at(s, side * 1.35, 0.6, 0.7), at(s, side * 1.3, 2.0, 1.0), [l[0], l[1] + 0.5, l[2]]],
      [0.16, 0.09, 0.03],
      WOOD.oak,
      { surface: SURFACE.oak, sides: 6 }
    );
    paperLantern(p, 4, l[0], l[1], l[2], 0.24, side < 0 ? 0xf6c07a : 0xf2ac58);
  }
}

function rocks(p: Painted): void {
  FOREST_ROCKS.forEach((r, k) => {
    const sc = p.sculpts[r.islet]!;
    if (k % 3 === 2) {
      sc.lathe(
        [r.x, 0, r.z],
        [
          [r.r * 1.18, -0.1],
          [r.r * 0.98, 0.25],
          [r.r * 0.9, 0.78],
        ],
        [0x66505a, 0x7d626a],
        { surface: SURFACE.oak, segs: 26, lobes: 0.06, lobeCount: 7, moss: 0.45, seed: k }
      );
      sc.plate([r.x, 0.78, r.z], r.r * 0.93, 0xb4977a, {
        surface: SURFACE.cut,
        moss: 0.14,
        segs: 26,
        wobble: 0.05,
        seed: k,
      });
      return;
    }
    const o = { surface: SURFACE.stone, moss: 0.4, segs: 18, rings: 10, flat: 0.32, lump: 0.22 };
    sc.blob([r.x, 0.12, r.z], [r.r * 1.02, r.r * 0.86, r.r * 0.94], STONE, {
      ...o,
      seed: k * 3 + 1,
      under: STONE_DARK,
    });
    sc.blob([r.x + r.r * 0.75, 0.03, r.z + r.r * 0.6], [r.r * 0.42, r.r * 0.32, r.r * 0.38], STONE, {
      ...o,
      segs: 11,
      rings: 6,
      seed: k + 7,
      under: STONE_DARK,
    });
  });
}

function echo(p: Painted): void {
  const sc = p.sculpts[0]!;
  const s: LandmarkSpot = FOREST_ECHO;
  // a slab of birch bark that leans on a stone, its carved face towards the path
  const yaw = s.angle - Math.PI / 2;
  [1.0, 1.12, 1.16, 1.1, 0.96, 0.62].forEach((w, k) => {
    const c = at(s, 0.03 * Math.sin(k * 2), 0.1 + k * 0.22, 0.2 - k * 0.07);
    sc.box(c, [w, 0.23, 0.14], yaw, WOOD.birch, { surface: SURFACE.birch, moss: k < 2 ? 0.3 : 0.1 });
  });
  sc.blob(at(s, 0.25, 0.15, -0.35), [0.55, 0.5, 0.45], STONE, { surface: SURFACE.stone, moss: 0.4, seed: 4, segs: 12 });
  for (let k = 0; k < 4; k++) {
    const y = 0.44 + k * 0.17;
    const w = 0.36 - (k % 2) * 0.09;
    const f = 0.24 - k * 0.055;
    sc.tube([at(s, -w, y, f), at(s, 0, y + 0.02, f + 0.01), at(s, w, y, f)], [0.02, 0.026, 0.02], 0x54404c, {
      sides: 5,
    });
  }
}

export function addLandmarks(p: Painted): void {
  fungusStair(p);
  hollowStump(p);
  fallenTrunk(p);
  antlerRoots(p);
  archiveDoor(p);
  rocks(p);
  echo(p);
}

/** Still black water that mirrors the stars, but only once the wood is healed. */
export function createPond(): THREE.Mesh {
  const s = FOREST_LANDMARKS.pond;
  const geo = new THREE.CircleGeometry(s.r * 1.06, 48);
  geo.rotateX(-Math.PI / 2);
  const mat = new THREE.ShaderMaterial({
    uniforms: stateUniforms(),
    vertexShader: /* glsl */ `
      varying vec3 vWPos;
      varying vec2 vAt;
      void main() {
        vAt = position.xz;
        vWPos = (modelMatrix * vec4(position, 1.0)).xyz;
        gl_Position = projectionMatrix * viewMatrix * vec4(vWPos, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vWPos;
      varying vec2 vAt;
      ${forestNoiseGLSL}
      ${forestStateGLSL}
      void main() {
        float r = length(vAt) / ${s.r.toFixed(2)};
        float heal = forestBloom(vWPos.xz, 3);
        float t = uClock[3];
        // the mirror image slides against the camera, as if the sky were far below
        vec2 sky = vAt * 1.25 + (cameraPosition.xz - vWPos.xz) * 0.22;
        sky += vec2(sin(vAt.y * 5.0 + t * 0.9), cos(vAt.x * 4.0 + t * 0.7)) * 0.012 * heal;
        vec3 sick = mix(${glslHex(0x2c3f46)}, ${glslHex(0x3d5459)}, forestFbm(vAt * 0.6 + 3.0));
        vec3 deep = mix(${glslHex(0x1c2950)}, ${glslHex(0x34508a)}, smoothstep(0.3, 0.75, forestFbm(sky * 0.5 + 9.0)));
        deep += ${glslHex(0x6a78c0)} * smoothstep(0.55, 0.85, forestFbm(sky * 1.1 + 2.0)) * 0.3;
        vec3 c = mix(sick, deep, heal);
        for (int k = 0; k < 2; k++) {
          float cell = k == 0 ? 0.42 : 0.23;
          vec2 q = sky / cell;
          vec2 id = floor(q);
          float h = forestHash(id + float(k) * 9.0);
          vec2 v = q - id - 0.5 - (forestHash2(id + 4.0) - 0.5) * 0.6;
          float star = 1.0 - smoothstep(0.02, 0.07 + 0.09 * fract(h * 7.0), length(v));
          float twinkle = 0.6 + 0.4 * sin(uTime * (0.8 + h) + h * 40.0);
          c += ${glslHex(0xe8f0ff)} * star * step(k == 0 ? 0.72 : 0.8, h) * twinkle * heal;
        }
        // moon-pale shallows along the bank
        c = mix(c, mix(${glslHex(0x5d7a78)}, ${glslHex(0x9ab4d8)}, heal), smoothstep(0.8, 1.02, r + (forestNoise(vAt * 2.0) - 0.5) * 0.12) * 0.6);
        float ring = abs(fract(r * 2.2 - t * 0.09) - 0.5);
        c += ${glslHex(0x9ab8e8)} * (1.0 - smoothstep(0.0, 0.03, ring)) * 0.12 * heal * smoothstep(0.1, 0.5, r);
        gl_FragColor = vec4(forestNight(c), 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  mat.customProgramCacheKey = () => 'forest_pond';
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(s.x, 0.05, s.z);
  mesh.name = 'forest_pond';
  return mesh;
}
