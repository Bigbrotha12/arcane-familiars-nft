import * as THREE from 'three';
import { Sculpt } from '../forest/sculpt.ts';
import type { Vec3 } from '../forest/sculpt.ts';
import { mulberry32 } from '../noise.ts';
import { at, frame, lamp } from './furnish.ts';
import type { Furniture } from './furnish.ts';
import {
  ARCHIVE_ECHO,
  ARCHIVE_ISLET_DEFS,
  ARCHIVE_LANDMARKS,
  ARCHIVE_ROCKS,
  TABLE_RADIUS,
  TABLE_SPAN,
} from './layout.ts';
import { HUES, PAINT, createPropMaterial } from './paint.ts';
import { onRim } from './places.ts';
import { ARCHIVE_UNIFORMS, archiveNoiseGLSL, archiveStateGLSL, glslHex, stateUniforms } from './uniforms.ts';

const BRASS = { surface: PAINT.brass } as const;
const WOOD = { surface: PAINT.wood } as const;
const MARBLE = { surface: PAINT.marble } as const;

/** Two curved pages on a cover, seen from above. */
export function openBook(
  sc: Sculpt,
  x: number,
  y: number,
  z: number,
  facing: number,
  w: number,
  d: number,
  cover: number,
  glow = 0
): void {
  const p = frame(x, z, facing);
  sc.box(p(0, y + 0.02, 0), [w * 1.06, 0.05, d * 1.08], facing - Math.PI / 2, cover, {});
  for (const side of [-1, 1]) {
    const rows = 5;
    const base = sc.count;
    const color = new THREE.Color(HUES.paper);
    for (let k = 0; k <= rows; k++) {
      const t = k / rows;
      const h = y + 0.05 + w * 0.11 * Math.sin(Math.PI * Math.min(1, t * 0.86 + 0.1));
      const slope = Math.cos(Math.PI * Math.min(1, t * 0.86 + 0.1)) * 0.35 * side;
      for (const f of [-0.5, 0.5]) {
        const q = p(side * t * w * 0.5, h, f * d);
        const n = p(-slope, 1, 0);
        sc.vertex(q, [n[0] - x, 1, n[2] - z], color, side * t * w * 0.5 + 9, 9 - f * d, {
          surface: PAINT.letters,
          glow,
        });
      }
    }
    for (let k = 0; k < rows; k++) sc.quad(base + k * 2, base + k * 2 + 1, base + k * 2 + 3, base + k * 2 + 2);
  }
}

/** Hall 0: the wet stair from the Shadow Forest, between the last roots of the wood. */
function stair(f: Furniture): void {
  const s = ARCHIVE_LANDMARKS.stair;
  const sc = f.sculpts[0]!;
  const yaw = s.angle - Math.PI / 2;
  for (let k = 0; k < 13; k++) {
    const y = 0.17 + k * 0.33;
    const front = 1.2 - k * 0.62;
    sc.box(at(s, 0, y - 0.6, front - 0.1), [4.3, 1.2, 0.86], yaw, HUES.marbleShade, {
      ...MARBLE,
      moss: k > 7 ? 0.4 : 0.12,
    });
    sc.box(at(s, 0, y + 0.02, front - 0.02), [4.46, 0.08, 0.74], yaw, HUES.marble, MARBLE);
    // letters worn into every step
    const q = at(s, 0, y + 0.07, front);
    const c = Math.cos(s.angle);
    const n = Math.sin(s.angle);
    const base = sc.count;
    const color = new THREE.Color(HUES.marble);
    for (const [a, b] of [
      [-1.9, -0.25],
      [1.9, -0.25],
      [1.9, 0.19],
      [-1.9, 0.19],
    ] as const) {
      sc.vertex([q[0] + c * b + n * a, q[1], q[2] + n * b - c * a], [0, 1, 0], color, a + k * 7, 0.19 - b + 0.44 * 3, {
        surface: PAINT.letters,
      });
    }
    sc.quad(base, base + 1, base + 2, base + 3);
  }
  for (const side of [-1, 1]) {
    sc.tube(
      Array.from({ length: 6 }, (_, k): Vec3 => at(s, side * 2.42, 0.5 + k * 0.86, 1.5 - k * 1.62)),
      [0.3, 0.3, 0.3, 0.3, 0.3, 0.3],
      HUES.marble,
      { ...MARBLE, sides: 8, moss: 0.3 }
    );
    sc.lathe(
      at(s, side * 2.42, 0, 1.35),
      [
        [0.4, 0],
        [0.4, 0.75],
        [0.48, 0.8],
        [0.48, 0.92],
        [0.001, 0.95],
      ],
      [HUES.marble],
      { ...MARBLE, segs: 10 }
    );
    const l = at(s, side * 2.42, 0, 1.35);
    lamp(f, 0, l[0], 0.92, l[2], 0.3, false, true);
  }
  // roots of the wood push through the ceiling, reach the wall and spread along it
  const rnd = mulberry32(51);
  const bark = { surface: PAINT.wood, lobes: 0.07, lobeCount: 4, moss: 0.08 } as const;
  for (const [side, thick, foot] of [
    [-3.5, 0.6, -0.55],
    [3.6, 0.66, -0.5],
    [-5.1, 0.44, -1.1],
    [5.4, 0.5, -1.2],
  ] as const) {
    const sg = Math.sign(side);
    const w = rnd() * 6;
    const end = at(s, side * 1.04, 0.42, foot - 0.4);
    const path: Vec3[] = [
      at(s, side * 0.62, 11, -7.5),
      at(s, side * 0.86 + Math.sin(w) * 0.5, 7.4, -6),
      at(s, side * 1.1, 4.4, -4.1 + Math.cos(w) * 0.4),
      at(s, side * 1.0 + Math.sin(w * 2) * 0.3, 2.1, foot - 1.9),
      at(s, side * 1.02, 0.95, foot - 0.95),
      end,
    ];
    sc.tube(
      path,
      [1.3, 1.1, 0.9, 0.78, 0.72, 0.5].map((r) => r * thick),
      0x94694f,
      { ...bark, sides: 10, seed: w }
    );
    for (const [out, front, long] of [
      [1, 0.35, 1],
      [-0.75, 0.3, 0.8],
      [0.45, 0.75, 0.6],
    ] as const) {
      const g = long * (0.85 + rnd() * 0.3);
      const from: Vec3 = at(s, side * 1.03, 0.62, foot - 0.7);
      const step = (t: number, y: number, bend: number): Vec3 =>
        at(
          s,
          side * 1.04 + sg * out * t * 1.9 * g + bend,
          y,
          foot - 0.45 + front * t * 1.1 * g - Math.abs(out) * t * t * 0.45
        );
      sc.tube(
        [from, step(0.25, 0.42, 0), step(0.55, 0.3, 0.1 * sg), step(0.85, 0.27, -0.06), step(1.15, 0.22, 0.12)],
        [0.42, 0.36, 0.25, 0.15, 0.03].map((r) => r * thick),
        0x9c7054,
        { ...bark, sides: 7, seed: w + out }
      );
    }
  }
  // the last copper leaf
  const tip = at(s, -3.5, 0.6, -0.7);
  const leaf = new THREE.Color(0xe07a3c);
  const dark = new THREE.Color(0xb85530);
  const face = frame(tip[0], tip[2], s.angle);
  const mid = sc.vertex(face(0, 1.5, 0.35), [0, 0.7, 0.7], leaf, 0, 0, { glow: 0.12 });
  const pts = 20;
  for (let k = 0; k <= pts; k++) {
    const a = (k / pts) * Math.PI * 2;
    const r = 0.5 * (0.62 + 0.38 * Math.abs(Math.cos(a * 2.5))) * (1 + 0.25 * Math.cos(a));
    sc.vertex(
      face(Math.sin(a) * r, 1.5 + Math.cos(a) * r * 0.75, 0.35 - Math.cos(a) * r * 0.5),
      [0, 0.7, 0.7],
      k % 4 < 2 ? leaf : dark,
      0,
      0,
      { glow: 0.12 }
    );
    if (k > 0) sc.idx.push(mid, mid + k, mid + k + 1);
  }
}

/** Hall 1: a curved reading table along the back, a green lamp for every reader. */
function readingTable(f: Furniture): void {
  const d = ARCHIVE_ISLET_DEFS[1]!;
  const sc = f.sculpts[1]!;
  const [from, to] = TABLE_SPAN;
  const c: Vec3 = [d.x, 0, d.z];
  const R = TABLE_RADIUS;
  sc.lathe(
    c,
    [
      [R + 1.0, 0.98],
      [R - 0.28, 0.98],
      [R - 0.34, 0.92],
      [R - 0.28, 0.84],
      [R - 0.1, 0.8],
      [R - 0.1, 0],
    ],
    [HUES.wood, HUES.wood, HUES.brass, HUES.wood, HUES.woodDark],
    { ...WOOD, segs: 34, from, to }
  );
  sc.lathe(
    c,
    [
      [R - 0.14, 0.52],
      [R - 0.14, 0.58],
    ],
    [HUES.brass],
    { ...BRASS, segs: 34, from, to }
  );
  for (const a of [from, to]) {
    sc.box(
      [d.x + Math.cos(a) * (R + 0.35), 0.49, d.z + Math.sin(a) * (R + 0.35)],
      [0.12, 0.96, 1.3],
      a - Math.PI / 2,
      HUES.woodDark,
      WOOD
    );
  }
  const n = 8;
  for (let k = 0; k <= n; k++) {
    const a = from + ((to - from) * (k + 0.05)) / (n + 0.1);
    const x = d.x + Math.cos(a) * (R + 0.6);
    const z = d.z + Math.sin(a) * (R + 0.6);
    lamp(f, 1, x, 0.98, z, 0.86, true, k % 2 === 0);
    if (k === n) continue;
    const b = a + (to - from) / n / 2;
    if (k % 3 === 2)
      f.books[1]!.pile(d.x + Math.cos(b) * (R + 0.4), 0.98, d.z + Math.sin(b) * (R + 0.4), b + Math.PI, 3, 0.8);
    else
      openBook(
        sc,
        d.x + Math.cos(b) * (R + 0.25),
        1.0,
        d.z + Math.sin(b) * (R + 0.25),
        b + Math.PI,
        1.05,
        0.66,
        k % 2 ? 0x2f7a80 : 0xa8544e
      );
  }
}

function bell(f: Furniture): void {
  const s = ARCHIVE_LANDMARKS.bell;
  const sc = f.sculpts[2]!;
  const yaw = s.angle - Math.PI / 2;
  sc.lathe(
    [s.x, 0, s.z],
    [
      [1.25, 0],
      [1.25, 0.2],
      [1.12, 0.28],
      [0.001, 0.28],
    ],
    [HUES.marble],
    { ...MARBLE, segs: 8 }
  );
  for (const side of [-0.95, 0.95]) {
    sc.tube(
      [at(s, side, 0.2, 0), at(s, side * 0.96, 1.6, 0), at(s, side * 0.7, 2.75, 0)],
      [0.13, 0.1, 0.09],
      HUES.brass,
      { ...BRASS, sides: 8 }
    );
  }
  const arc = Array.from({ length: 9 }, (_, k): Vec3 => {
    const a = (k / 8) * Math.PI;
    return at(s, -Math.cos(a) * 0.68, 2.7 + Math.sin(a) * 0.4, 0);
  });
  sc.tube(
    arc,
    arc.map(() => 0.09),
    HUES.brass,
    { ...BRASS, sides: 7 }
  );
  const c = at(s, 0, 1.42, 0);
  sc.lathe(
    c,
    [
      [0.62, 0],
      [0.6, 0.08],
      [0.46, 0.32],
      [0.38, 0.72],
      [0.26, 0.96],
      [0.08, 1.04],
      [0.06, 1.5],
    ],
    [HUES.brass, 0xe0b45e, HUES.brass],
    { ...BRASS, segs: 16 }
  );
  sc.lathe(
    c,
    [
      [0.001, 0.1],
      [0.56, 0.02],
    ],
    [0x5a4030],
    { segs: 16 }
  );
  sc.blob([c[0], c[1] - 0.02, c[2]], [0.13, 0.15, 0.13], 0x8a6a3a, { ...BRASS, segs: 8, rings: 5, lump: 0 });
  sc.tube([at(s, 0, 1.3, 0.02), at(s, 0.05, 0.9, 0.12)], [0.035, 0.05], 0xc4685a, {
    surface: PAINT.cloth,
    sides: 5,
    cap: true,
  });
  sc.box(at(s, 0, 0.5, 0.86), [0.9, 0.36, 0.06], yaw, HUES.brass, BRASS);
  // mooring posts and ropes along the quay
  const back = s.angle + Math.PI;
  for (const [a, b] of [
    [-0.42, -0.2],
    [0.2, 0.42],
  ] as const) {
    for (const turn of [a, b]) {
      const p = onRim(2, back + turn, 0.55);
      sc.lathe(
        [p.x, 0.2, p.z],
        [
          [0.22, 0],
          [0.19, 0.55],
          [0.27, 0.6],
          [0.27, 0.74],
          [0.001, 0.8],
        ],
        [HUES.woodDark, HUES.woodDark, HUES.brass],
        { ...WOOD, segs: 9 }
      );
    }
    const rope = Array.from({ length: 7 }, (_, k): Vec3 => {
      const t = k / 6;
      const p = onRim(2, back + a + (b - a) * t, 0.55);
      return [p.x, 0.82 - Math.sin(t * Math.PI) * 0.34, p.z];
    });
    sc.tube(
      rope,
      rope.map(() => 0.05),
      0xd2bd98,
      { surface: PAINT.cloth, sides: 5 }
    );
  }
}

/** Hall 4: an armchair of giant books. */
function throne(f: Furniture): void {
  const s = ARCHIVE_LANDMARKS.throne;
  const sc = f.sculpts[4]!;
  const books = f.books[4]!;
  const lie = (
    side: number,
    y: number,
    front: number,
    thick: number,
    tall: number,
    deep: number,
    hex: number,
    turn = 0
  ): void => {
    const facing = s.angle + turn;
    const p = frame(...(([x, , z]) => [x, z] as const)(at(s, side, 0, front)), facing)(-tall / 2, y + thick / 2, 0);
    books.add({ x: p[0], y: p[1], z: p[2], facing, thick, tall, deep, lean: Math.PI / 2, hex });
  };
  // the seat
  lie(0, 0, 2.6, 0.8, 9.4, 5.4, 0x2f6a72, 0.02);
  lie(0.1, 0.8, 2.2, 0.7, 8.6, 5, 0xb85a50, -0.03);
  lie(0, 1.5, 1.8, 0.55, 7.6, 4.6, 0xd0bc90, 0.02);
  // a cushion with a dent
  sc.blob(at(s, 0, 2.1, 1.1), [2.7, 0.5, 1.75], 0xcf9480, { surface: PAINT.cloth, segs: 24, rings: 8, lump: 0.02 });
  sc.blob(at(s, 0, 2.58, 1.1), [0.16, 0.07, 0.16], HUES.brass, { ...BRASS, segs: 8, rings: 5, lump: 0 });
  // the back: a row of spines as tall as towers
  const hues = [0x3f5a86, 0xc8964a, 0x2f7a80, 0x8f4a48, 0x6aa38a, 0xc4685a, 0x3f5a86];
  let side = -4.3;
  hues.forEach((hex, k) => {
    const thick = [1.15, 1.0, 1.4, 1.5, 1.3, 1.05, 1.1][k]!;
    const p = at(s, side + thick / 2, 1.2, -1.9);
    books.add({
      x: p[0],
      y: p[1],
      z: p[2],
      facing: s.angle,
      thick,
      tall: 6.4 + 1.5 * Math.sin((k + 0.5) * 0.45),
      deep: 1.6,
      hex,
    });
    side += thick + 0.03;
  });
  // the arms
  for (const a of [-1, 1]) {
    lie(a * 4.7, 0, 1.3, 1.05, 2, 5.2, 0xc8964a, a * 0.03);
    lie(a * 4.65, 1.05, 1.2, 0.95, 1.9, 5, 0x7a4a68, a * -0.03);
    lie(a * 4.7, 2.0, 1.1, 0.8, 1.85, 4.9, 0x2f7a80, a * 0.02);
    lie(a * 4.7, 2.8, 1.2, 0.36, 2.05, 5, 0xc4685a, 0);
  }
  // the nightlight, a small moon on a stack
  const n = at(s, -7.5, 0.22, 0.5);
  const h = books.pile(n[0], 0.22, n[2], s.angle, 5, 1.9);
  sc.lathe(
    [n[0], 0.22 + h, n[2]],
    [
      [0.5, 0],
      [0.45, 0.12],
      [0.12, 0.2],
      [0.1, 0.5],
    ],
    [HUES.brass],
    { ...BRASS, segs: 12 }
  );
  sc.blob([n[0], 0.22 + h + 1.05, n[2]], [0.66, 0.66, 0.66], 0xffe6b0, { segs: 16, rings: 10, lump: 0.03, glow: 0.8 });
  f.glows.push({ x: n[0], y: 0.22 + h + 1.05, z: n[2], r: 3, hex: 0xffd896, strength: 0.62, floor: true });
  const m = at(s, 7.4, 0.22, 0.7);
  books.pile(m[0], 0.22, m[2], s.angle + 0.3, 8, 1.7);
}

function solidProps(f: Furniture): void {
  const kinds = ['globe', 'desk', 'pile', 'pile', 'globe', 'telescope', 'desk'] as const;
  ARCHIVE_ROCKS.forEach((r, k) => {
    const d = ARCHIVE_ISLET_DEFS[r.islet]!;
    const sc = f.sculpts[r.islet]!;
    const books = f.books[r.islet]!;
    const face = Math.atan2(d.z - r.z, d.x - r.x);
    const p = frame(r.x, r.z, face);
    const kind = kinds[k]!;
    if (kind === 'globe') {
      sc.lathe(
        [r.x, 0, r.z],
        [
          [0.75, 0],
          [0.72, 0.12],
          [0.3, 0.2],
          [0.12, 0.34],
          [0.12, 0.46],
        ],
        [HUES.wood, HUES.wood, HUES.brass],
        { ...WOOD, segs: 14 }
      );
      sc.blob([r.x, 1.2, r.z], [0.74, 0.74, 0.74], 0x4f9a98, { surface: PAINT.coral, segs: 18, rings: 11, lump: 0 });
      const rnd = mulberry32(900 + k);
      for (let i = 0; i < 9; i++) {
        // continents
        const a = rnd() * 6.28;
        const h = rnd() * 1.5 - 0.5;
        const c = Math.sqrt(1 - Math.min(0.98, h * h));
        const s = 0.16 + rnd() * 0.18;
        sc.blob([r.x + Math.cos(a) * c * 0.66, 1.2 + h * 0.66, r.z + Math.sin(a) * c * 0.66], [s, s, s], 0xd8c08c, {
          segs: 7,
          rings: 5,
          lump: 0.35,
          seed: i,
        });
      }
      const ring = Array.from({ length: 21 }, (_, i): Vec3 => {
        const a = (i / 20) * Math.PI * 2;
        return p(Math.cos(a) * 0.9, 1.2 + Math.sin(a) * 0.86, Math.sin(a) * 0.24);
      });
      sc.tube(
        ring,
        ring.map(() => 0.05),
        HUES.brass,
        { ...BRASS, sides: 6 }
      );
      const eq = Array.from({ length: 21 }, (_, i): Vec3 => {
        const a = (i / 20) * Math.PI * 2;
        return p(Math.cos(a) * 0.88, 1.2, Math.sin(a) * 0.88);
      });
      sc.tube(
        eq,
        eq.map(() => 0.04),
        HUES.brass,
        { ...BRASS, sides: 6 }
      );
    } else if (kind === 'desk') {
      sc.lathe(
        [r.x, 0, r.z],
        [
          [0.62, 0],
          [0.6, 0.1],
          [0.24, 0.2],
          [0.2, 0.7],
          [0.6, 0.82],
          [1.12, 0.84],
          [1.16, 0.9],
          [1.12, 0.96],
          [0.001, 0.97],
        ],
        [HUES.woodDark, HUES.woodDark, HUES.wood, HUES.wood, HUES.wood, HUES.wood, HUES.brass, HUES.wood],
        { ...WOOD, segs: 20 }
      );
      const l = p(0.5, 0, -0.5);
      lamp(f, r.islet, l[0], 0.97, l[2], 0.8, true, true);
      const b = p(-0.18, 0, 0.2);
      openBook(sc, b[0], 0.98, b[2], face, 1.1, 0.7, 0xa8544e);
      const q = p(-0.65, 0, -0.55);
      books.pile(q[0], 0.97, q[2], face, 3, 0.6);
    } else if (kind === 'pile') {
      books.pile(r.x, 0, r.z, face, 7, 1.5);
      const a = p(0.95, 0, 0.35);
      books.pile(a[0], 0, a[2], face + 0.6, 4, 1.05);
      const b = p(-0.9, 0, 0.45);
      books.pile(b[0], 0, b[2], face - 0.5, 3, 1.1);
      const c = p(-0.5, 0, -0.75);
      books.pile(c[0], 0, c[2], face + 2, 5, 1.1);
    } else {
      for (let i = 0; i < 3; i++) {
        const a = i * 2.094 + 0.4;
        sc.tube(
          [
            [r.x + Math.cos(a) * 0.95, 0, r.z + Math.sin(a) * 0.95],
            [r.x, 1.15, r.z],
          ],
          [0.07, 0.06],
          HUES.wood,
          { ...WOOD, sides: 6 }
        );
      }
      sc.tube(
        [p(-0.75, 0.95, 0.5), p(-0.15, 1.26, 0.1), p(0.45, 1.58, -0.3), p(1.05, 1.9, -0.7)],
        [0.13, 0.17, 0.23, 0.29],
        HUES.brass,
        { ...BRASS, sides: 12, cap: true }
      );
      sc.tube([p(0.35, 1.52, -0.23), p(0.5, 1.6, -0.33)], [0.29, 0.29], 0x2f6a72, { sides: 12 });
    }
  });
}

/** The echo: a library card in a small brass stand. */
function echo(f: Furniture): void {
  const e = ARCHIVE_ECHO;
  const sc = f.sculpts[0]!;
  const p = frame(e.x, e.z, e.angle);
  sc.lathe(
    [e.x, 0, e.z],
    [
      [0.42, 0],
      [0.4, 0.08],
      [0.1, 0.16],
      [0.07, 0.78],
    ],
    [HUES.brass],
    { ...BRASS, segs: 12 }
  );
  const base = sc.count;
  const card = new THREE.Color(0xf0e4c4);
  for (const [a, y, b] of [
    [-0.55, 0.72, 0.3],
    [0.55, 0.72, 0.3],
    [0.55, 1.22, -0.2],
    [-0.55, 1.22, -0.2],
  ] as const) {
    sc.vertex(
      p(a, y + 0.04, b),
      [Math.cos(e.angle) * 0.7, 0.7, Math.sin(e.angle) * 0.7],
      card,
      a + 4.2,
      y * 1.4 + 0.1,
      { surface: PAINT.letters, glow: 0.06 }
    );
  }
  sc.quad(base, base + 1, base + 2, base + 3);
  sc.tube([p(-0.62, 0.74, 0.34), p(0.62, 0.74, 0.34)], [0.05, 0.05], HUES.brass, { ...BRASS, sides: 6, cap: true });
}

export function addLandmarks(f: Furniture): void {
  stair(f);
  readingTable(f);
  bell(f);
  throne(f);
  solidProps(f);
  echo(f);
}

export interface MovingView {
  root: THREE.Group;
  update(): void;
}

/** Hall 3: planets of glass on brass rings, over the well behind the hall. They stand still until the ink is gone. */
export function createOrrery(): MovingView {
  const s = ARCHIVE_LANDMARKS.orrery;
  const root = new THREE.Group();
  root.name = 'archive_orrery';
  root.position.set(s.x, 1.3, s.z - 2.7);
  const mat = createPropMaterial({ islet: 3, fadeNearFocus: true });
  const add = (sc: Sculpt, name: string): THREE.Mesh => {
    const mesh = new THREE.Mesh(sc.geometry(), mat);
    mesh.name = name;
    mesh.userData.fadeNearFocus = true;
    mesh.receiveShadow = true;
    root.add(mesh);
    return mesh;
  };
  const hub = new Sculpt();
  hub.tube(
    [
      [0, -22, 0],
      [0, -6, 0],
      [0, -1, 0],
    ],
    [0.7, 0.42, 0.3],
    HUES.brass,
    { ...BRASS, sides: 10 }
  );
  hub.lathe(
    [0, -1.4, 0],
    [
      [0.3, 0],
      [0.9, 0.18],
      [0.9, 0.34],
      [0.3, 0.5],
    ],
    [HUES.brass],
    { ...BRASS, segs: 16 }
  );
  hub.blob([0, 0, 0], [0.9, 0.9, 0.9], 0xffd070, { segs: 20, rings: 12, lump: 0.02, glow: 0.75 });
  for (let k = 0; k < 12; k++) {
    const a = (k / 12) * Math.PI * 2;
    const r = k % 2 ? 1.2 : 1.45;
    hub.tube(
      [
        [Math.cos(a) * 0.9, 0, Math.sin(a) * 0.9],
        [Math.cos(a) * r, 0, Math.sin(a) * r],
      ],
      [0.12, 0.015],
      0xf0bc50,
      { ...BRASS, sides: 5, glow: 0.3 }
    );
  }
  add(hub, 'archive_orrery_sun');
  const planets = [
    { r: 2.0, size: 0.34, hex: 0xe08a6a, speed: 0.42, tilt: 0.1 },
    { r: 2.9, size: 0.5, hex: 0x4fb0a8, speed: 0.27, tilt: -0.08 },
    { r: 3.9, size: 0.44, hex: 0xe8c070, speed: 0.18, tilt: 0.07 },
    { r: 5.0, size: 0.7, hex: 0x5a86b8, speed: 0.11, tilt: -0.05 },
  ].map((o, k) => {
    const sc = new Sculpt();
    const ring = Array.from({ length: 49 }, (_, i): Vec3 => {
      const a = (i / 48) * Math.PI * 2;
      return [Math.cos(a) * o.r, 0, Math.sin(a) * o.r];
    });
    sc.tube(
      ring,
      ring.map(() => 0.075),
      HUES.brass,
      { ...BRASS, sides: 6 }
    );
    sc.tube(
      [
        [0.8, -0.06, 0],
        [o.r, -0.02, 0],
      ],
      [0.07, 0.05],
      HUES.brass,
      { ...BRASS, sides: 5 }
    );
    sc.blob([o.r, 0.1, 0], [o.size, o.size, o.size], o.hex, {
      surface: PAINT.coral,
      segs: 16,
      rings: 10,
      lump: 0,
      glow: 0.14,
    });
    sc.lathe(
      [o.r, 0.1, 0],
      [
        [o.size * 1.08, -0.05],
        [o.size * 1.08, 0.05],
      ],
      [HUES.brass],
      { ...BRASS, segs: 18 }
    );
    if (k === 3)
      sc.lathe(
        [o.r, 0.1, 0],
        [
          [o.size * 1.3, 0.02],
          [o.size * 1.85, 0.06],
          [o.size * 1.3, 0.05],
        ],
        [0xe8d09a],
        { ...BRASS, segs: 26 }
      );
    if (k === 1) sc.blob([o.r + 0.8, 0.35, 0.1], [0.15, 0.15, 0.15], 0xf0e6cc, { segs: 8, rings: 6, lump: 0 });
    const mesh = add(sc, `archive_orrery_${k}`);
    mesh.rotation.order = 'ZXY';
    mesh.rotation.z = o.tilt;
    return { mesh, o, phase: 0.6 + k * 1.75 };
  });
  return {
    root,
    update(): void {
      const t = ARCHIVE_UNIFORMS.uClock.value[3]!;
      for (let k = 0; k < planets.length; k++) {
        const p = planets[k]!;
        p.mesh.rotation.y = p.phase + t * p.o.speed;
      }
    },
  };
}

/** Folded paper boats that lie on the floor and float when the tide comes. */
export function createBoats(): THREE.Group {
  const root = new THREE.Group();
  root.name = 'archive_boats';
  const sc = new Sculpt();
  const paper = new THREE.Color(0xf0e6cc);
  const shade = new THREE.Color(0xcfc3a4);
  const fold = (pts: readonly Vec3[], n: Vec3, c: THREE.Color): void => {
    const base = sc.count;
    pts.forEach((p) => sc.vertex(p, n, c, p[0] + 3, p[1] * 1.2 + p[2], { surface: PAINT.plain }));
    for (let k = 1; k < pts.length - 1; k++) sc.idx.push(base, base + k, base + k + 1);
  };
  for (const z of [-1, 1]) {
    fold(
      [
        [-0.36, 0, 0],
        [0.36, 0, 0],
        [0.72, 0.36, 0],
        [0.3, 0.3, z * 0.26],
        [-0.3, 0.3, z * 0.26],
        [-0.72, 0.36, 0],
      ],
      [0, 0.4, z],
      z > 0 ? paper : shade
    );
    fold(
      [
        [-0.3, 0.28, z * 0.04],
        [0.3, 0.28, z * 0.04],
        [0, 0.78, 0],
      ],
      [0, 0.3, z],
      z > 0 ? paper : shade
    );
    fold(
      [
        [-0.6, 0.3, 0],
        [0.6, 0.3, 0],
        [0.3, 0.29, z * 0.25],
        [-0.3, 0.29, z * 0.25],
      ],
      [0, 1, 0],
      shade
    );
  }
  const geo = sc.geometry();
  const mat = createPropMaterial({ islet: 2, fadeNearFocus: true });
  const d = ARCHIVE_ISLET_DEFS[2]!;
  for (const [x, z, yaw, size] of [
    [-8.6, -11.2, 0.5, 1.15],
    [-6.2, -12.4, 2.6, 0.9],
    [8.8, -10.4, -0.5, 1.2],
    [6.6, -12.2, 0.9, 0.85],
    [16.6, 4.6, 1.8, 1],
    [-3.8, 12.9, 0.2, 0.8],
  ] as const) {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(d.x + x, 0, d.z + z);
    mesh.rotation.y = yaw;
    mesh.scale.setScalar(size);
    mesh.castShadow = true;
    mesh.name = 'archive_boat';
    root.add(mesh);
  }
  return root;
}

/** Hall 4: the enormous round window to the sea behind the armchair. */
export function createWindow(): THREE.Group {
  const s = ARCHIVE_LANDMARKS.throne;
  const root = new THREE.Group();
  root.name = 'archive_window';
  const R = 9.2;
  const y = 4.6;
  const z = -4.2;
  const sc = new Sculpt();
  const hoop = (r: number, thick: number, deep: number): void => {
    const path = Array.from({ length: 65 }, (_, k): Vec3 => {
      const a = (k / 64) * Math.PI * 2;
      return [Math.cos(a) * r, Math.sin(a) * r, deep];
    });
    sc.tube(
      path,
      path.map(() => thick),
      HUES.brass,
      { ...BRASS, sides: 8 }
    );
  };
  hoop(R, 0.34, 0);
  hoop(R * 0.5, 0.16, 0.05);
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2;
    sc.tube(
      [
        [Math.cos(a) * R * 0.5, Math.sin(a) * R * 0.5, 0],
        [Math.cos(a) * R, Math.sin(a) * R, 0],
      ],
      [0.13, 0.13],
      HUES.brass,
      { ...BRASS, sides: 6 }
    );
  }
  const frameMesh = new THREE.Mesh(sc.geometry(), createPropMaterial({ islet: 4, fadeNearFocus: true }));
  frameMesh.name = 'archive_window_frame';
  const glass = new THREE.Mesh(
    new THREE.CircleGeometry(R, 48),
    new THREE.ShaderMaterial({
      uniforms: stateUniforms(),
      vertexShader: /* glsl */ `
        varying vec2 vAt;
        varying vec3 vWPos;
        void main() {
          vAt = position.xy;
          vWPos = (modelMatrix * vec4(position, 1.0)).xyz;
          gl_Position = projectionMatrix * viewMatrix * vec4(vWPos, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec2 vAt;
        varying vec3 vWPos;
        ${archiveNoiseGLSL}
        ${archiveStateGLSL}
        void main() {
          float heal = archiveBloom(vWPos.xz, 4);
          float h = vAt.y / ${R.toFixed(1)};
          vec3 sick = mix(${glslHex(0x4a6673)}, ${glslHex(0x7f9aa2)}, smoothstep(-1.0, 1.0, h));
          vec3 sea = mix(${glslHex(0x2a93a6)}, ${glslHex(0x9fe4dc)}, smoothstep(-1.0, 0.9, h));
          float fan = atan(vAt.x + 2.0, 16.0 - vAt.y);
          float beams = smoothstep(0.45, 0.8, forestNoise(vec2(fan * 16.0 + uTime * 0.05, 2.0)));
          sea = mix(sea, ${glslHex(0xd8faf0)}, beams * 0.5 * smoothstep(-0.9, 0.6, h));
          vec3 gold = mix(${glslHex(0xe8a860)}, ${glslHex(0xfff0c0)}, smoothstep(-0.8, 0.6, h) * 0.8 + beams * 0.25);
          sea = mix(sea, gold, uDawn * 0.86);
          // drowned towers of shelves, and weed that sways before them
          float town = 0.0;
          for (int k = 0; k < 2; k++) {
            float fk = float(k);
            float q = vAt.x * (0.34 + 0.16 * fk) + fk * 5.3;
            float id = floor(q);
            float top = -0.62 + 0.5 * forestHash(vec2(id, fk + 3.0));
            float body = step(abs(fract(q) - 0.5), 0.34) * (1.0 - smoothstep(top - 0.02, top, h));
            sea = mix(sea, mix(sea, ${glslHex(0x2f7f92)}, 0.34 + 0.2 * fk), body);
          }
          vec3 c = archiveNight(mix(sick, sea, heal));
          gl_FragColor = vec4(c, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    })
  );
  (glass.material as THREE.ShaderMaterial).customProgramCacheKey = () => 'archive_window';
  glass.name = 'archive_window_glass';
  root.add(frameMesh, glass);
  root.position.set(s.x, y, s.z + z);
  return root;
}
