import type { VfxName } from '../core/contracts.ts';
import { rgb, type RGB } from './colors.ts';
import type { Ctx } from './effects.ts';
import {
  SHAPE_CRESCENT,
  SHAPE_DROP,
  SHAPE_PETAL,
  SHAPE_ROCK,
  SHAPE_ROUND_FLAME,
  SHAPE_SHARD,
  SHAPE_SOFT_PUFF,
  SHAPE_STAR,
} from './shapes.ts';

type ComboBurst = Extract<VfxName, 'firestorm' | 'maelstrom' | 'aurora' | 'magmaBurst' | 'crystalBloom' | 'blightBurn'>;

const TAU = Math.PI * 2;
const FLAME: [RGB, RGB, RGB] = [rgb(0xffe88a, 1.5), rgb(0xff8a22, 1.3), rgb(0xd92c14, 1.1)];
const FOAM: [RGB, RGB, RGB] = [rgb(0xf0fcff, 1.2), rgb(0x6cc8ff, 1.2), rgb(0x1c5fc0)];
const EMBER: [RGB, RGB, RGB] = [rgb(0xfff0a8, 1.6), rgb(0xffa22e, 1.4), rgb(0xe0400f, 1.1)];
const STONE: [RGB, RGB, RGB] = [rgb(0xffa24a, 1.2), rgb(0x7a4a4a), rgb(0x3c2540)];
const CRYSTAL: [RGB, RGB, RGB] = [rgb(0xffe48a, 1.05), rgb(0xf5b83a), rgb(0x2fae78)];
const PETAL: [RGB, RGB, RGB] = [rgb(0xffe3f1, 1.1), rgb(0xff9ccb, 1.05), rgb(0xd9629c)];
const DUSK: [RGB, RGB, RGB] = [rgb(0xe3b8ff, 1.1), rgb(0x9a62d8), rgb(0x4b2c86)];
const SPARK: [RGB, RGB, RGB] = [rgb(0xffffff, 1.5), rgb(0xffe9a0, 1.4), rgb(0xffb84a, 1.2)];
const CURTAINS: [RGB, RGB, RGB][] = [
  [rgb(0x7af5bb), rgb(0x2fd890), rgb(0x149a86)],
  [rgb(0x74dcfa), rgb(0x2cabe6), rgb(0x2470c8)],
  [rgb(0xcf9cff), rgb(0xa262f2), rgb(0x6a3fc0)],
];

let state = 0x7a31c5;
/** Its own small stream, so looks never touch the game's numbers. */
function rnd(a: number, b: number): number {
  state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
  return a + (b - a) * (state / 4294967296);
}

export function isComboBurst(name: VfxName): name is ComboBurst {
  return name in BURSTS;
}

export function comboBurst(c: Ctx, name: ComboBurst, x: number, y: number, z: number, radius: number): void {
  BURSTS[name](c, x, y, z, radius);
}

/** Flames climb a helix, so the column seems to turn. */
function firestorm(c: Ctx, x: number, y: number, z: number, R: number): void {
  c.decals.spawnCombo(x, z, R, 0xff8a22, 0, 0.95);
  const n = 18;
  for (let i = 0; i < n; i++) {
    const f = i / n;
    const a = f * TAU * 2.4;
    const r = R * (0.06 + 0.5 * f * f + 0.12 * f);
    const size = rnd(0.9, 1.1) * (0.55 + 0.5 * f);
    c.particles.spawn({
      shape: SHAPE_ROUND_FLAME,
      x: x + Math.sin(a) * r,
      y: y - 0.5 + f * 2.9,
      z: z + Math.cos(a) * r,
      vx: Math.cos(a) * (2 + 4 * f),
      vy: rnd(0.2, 0.6),
      vz: -Math.sin(a) * (2 + 4 * f),
      drag: 1.3,
      life: rnd(0.55, 0.75),
      w0: size,
      h0: size * 1.35,
      w1: size * 0.5,
      h1: size * 0.85,
      a: FLAME[0],
      b: FLAME[1],
      c: FLAME[2],
      erodeStart: 0.45,
      delay: f * 0.22,
    });
  }
  sparks(c, x, y + 0.6, z, 14, R * 0.4, 4.5, EMBER, 0.3);
}

function maelstrom(c: Ctx, x: number, y: number, z: number, R: number): void {
  c.decals.spawnCombo(x, z, R, 0x2f86e6, 1, 1.15);
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * TAU + rnd(-0.1, 0.1);
    const r = R * rnd(0.72, 0.95);
    const size = rnd(0.5, 0.75);
    c.particles.spawn({
      shape: SHAPE_CRESCENT,
      x: x + Math.sin(a) * r,
      y: y - 0.25 + rnd(0, 0.25),
      z: z + Math.cos(a) * r,
      // round the eye and a little towards it
      vx: Math.cos(a) * 5.4 - Math.sin(a) * 3,
      vy: rnd(0.1, 0.5),
      vz: -Math.sin(a) * 5.4 - Math.cos(a) * 3,
      drag: 1.6,
      life: rnd(0.55, 0.8),
      w0: size,
      h0: size,
      w1: size * 0.6,
      h1: size * 0.6,
      rot: a,
      spin: 7,
      a: FOAM[0],
      b: FOAM[1],
      c: FOAM[2],
      erodeStart: 0.5,
      delay: rnd(0, 0.18),
    });
  }
  for (let i = 0; i < 18; i++) {
    const a = rnd(0, TAU);
    const size = rnd(0.13, 0.24);
    c.particles.spawn({
      shape: SHAPE_DROP,
      x: x + Math.sin(a) * R * 0.8,
      y,
      z: z + Math.cos(a) * R * 0.8,
      vx: Math.cos(a) * 2.4,
      vy: rnd(3, 5.2),
      vz: -Math.sin(a) * 2.4,
      ay: -11,
      drag: 0.4,
      life: rnd(0.55, 0.85),
      w0: size,
      h0: size * 1.4,
      a: FOAM[0],
      b: FOAM[1],
      c: FOAM[2],
      erodeStart: 0.7,
      delay: rnd(0, 0.3),
    });
  }
}

function aurora(c: Ctx, x: number, y: number, z: number, R: number): void {
  c.decals.spawnCombo(x, z, R, 0x5ff0c0, 2, 1.5);
  const n = 30;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU;
    const col = CURTAINS[i % 3]!;
    const r = R * (0.62 + 0.16 * Math.sin(a * 3));
    const h = rnd(0.75, 1.2);
    c.particles.spawn({
      shape: SHAPE_SOFT_PUFF,
      x: x + Math.sin(a) * r,
      y: y + h * 0.45,
      z: z + Math.cos(a) * r,
      vy: rnd(0.35, 0.8),
      life: rnd(0.95, 1.35),
      w0: 0.42,
      h0: h,
      w1: 0.36,
      h1: h * 1.35,
      a: col[0],
      b: col[1],
      c: col[2],
      erodeStart: 0.35,
      sway: 0.7,
      swayFreq: 1.6,
      delay: (i / n) * 0.35,
    });
  }
  sparks(c, x, y + 0.8, z, 10, R * 0.6, 0.9, CURTAINS[1]!, 0.3);
}

function magmaBurst(c: Ctx, x: number, y: number, z: number, R: number): void {
  c.decals.spawnCombo(x, z, R, 0xff6a1e, 3, 1.3);
  for (let i = 0; i < 11; i++) {
    const a = (i / 11) * TAU + rnd(-0.2, 0.2);
    const speed = rnd(2.2, 4.4);
    const size = rnd(0.22, 0.4);
    c.particles.spawn({
      shape: SHAPE_ROCK,
      x: x + Math.sin(a) * 0.4,
      y: y - 0.2,
      z: z + Math.cos(a) * 0.4,
      vx: Math.sin(a) * speed,
      vy: rnd(4.6, 7),
      vz: Math.cos(a) * speed,
      ay: -15,
      drag: 0.3,
      life: rnd(0.65, 0.9),
      w0: size,
      h0: size,
      rot: rnd(0, TAU),
      spin: rnd(-6, 6),
      a: STONE[0],
      b: STONE[1],
      c: STONE[2],
      erodeStart: 0.8,
    });
  }
  // a short fountain out of the middle
  for (let i = 0; i < 12; i++) {
    const size = rnd(0.4, 0.62);
    c.particles.spawn({
      shape: SHAPE_ROUND_FLAME,
      x: x + rnd(-0.35, 0.35),
      y: y - 0.2,
      z: z + rnd(-0.35, 0.35),
      vx: rnd(-1.4, 1.4),
      vy: rnd(3.5, 6.2),
      vz: rnd(-1.4, 1.4),
      ay: -9,
      life: rnd(0.4, 0.62),
      w0: size,
      h0: size * 1.3,
      w1: size * 0.4,
      h1: size * 0.5,
      a: EMBER[0],
      b: EMBER[1],
      c: EMBER[2],
      erodeStart: 0.5,
      delay: rnd(0, 0.16),
    });
  }
  sparks(c, x, y, z, 16, R * 0.5, 3.6, EMBER, 0.25);
}

function crystalBloom(c: Ctx, x: number, y: number, z: number, R: number): void {
  c.decals.spawnCombo(x, z, R, 0xffd45c, 4, 1.15);
  for (let ring = 0; ring < 2; ring++) {
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * TAU + ring * 0.63 + 0.3;
      const r = R * (ring === 0 ? 0.3 : 0.62);
      const h = ring === 0 ? 1.15 : 0.8;
      c.particles.spawn({
        shape: SHAPE_SHARD,
        x: x + Math.sin(a) * r,
        y: y - 0.1,
        z: z + Math.cos(a) * r,
        vx: Math.sin(a) * 0.5,
        vy: 0.9,
        vz: Math.cos(a) * 0.5,
        drag: 5,
        life: 0.95,
        w0: 0.12,
        h0: 0.1,
        w1: h * 0.52,
        h1: h * 1.25,
        rot: -Math.sin(a) * 0.55,
        aligned: true,
        a: CRYSTAL[0],
        b: CRYSTAL[1],
        c: CRYSTAL[2],
        erodeStart: 0.72,
        attack: 0.12,
        delay: ring * 0.1,
      });
    }
  }
  sparks(c, x, y + 0.7, z, 14, R * 0.7, 1.2, SPARK, 0.35);
}

/** Dark puffs turn to petals on their way up. */
function blightBurn(c: Ctx, x: number, y: number, z: number, R: number): void {
  c.decals.spawnShock(x, z, R * 0.15, R, 0.15, 0xffd6f0, 0.45);
  const n = Math.round(Math.min(26, 8 + R * 4));
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU + rnd(-0.2, 0.2);
    const r = R * Math.sqrt(rnd(0.15, 1));
    const px = x + Math.sin(a) * r;
    const pz = z + Math.cos(a) * r;
    const delay = (r / R) * 0.3;
    if (i % 2 === 0) {
      const size = rnd(0.45, 0.75);
      c.particles.spawn({
        shape: SHAPE_SOFT_PUFF,
        x: px,
        y: y + 0.2,
        z: pz,
        vy: rnd(0.8, 1.6),
        drag: 1.2,
        life: rnd(0.4, 0.6),
        w0: size,
        h0: size,
        w1: size * 0.3,
        h1: size * 0.3,
        a: DUSK[0],
        b: DUSK[1],
        c: DUSK[2],
        erodeStart: 0.4,
        delay,
      });
    }
    c.particles.spawn({
      shape: SHAPE_PETAL,
      x: px,
      y: y + 0.3,
      z: pz,
      vx: rnd(-0.6, 0.6),
      vy: rnd(1.6, 3),
      vz: rnd(-0.6, 0.6),
      ay: -1.6,
      drag: 1.4,
      life: rnd(0.8, 1.2),
      w0: 0.17,
      h0: 0.24,
      rot: rnd(0, TAU),
      spin: rnd(-3, 3),
      a: PETAL[0],
      b: PETAL[1],
      c: PETAL[2],
      erodeStart: 0.75,
      sway: 0.8,
      swayFreq: 3,
      delay: delay + 0.1,
    });
  }
  sparks(c, x, y + 0.2, z, 8, R * 0.7, 1.6, SPARK, 0.25);
}

function sparks(
  c: Ctx,
  x: number,
  y: number,
  z: number,
  count: number,
  spread: number,
  rise: number,
  col: [RGB, RGB, RGB],
  delay: number
): void {
  for (let i = 0; i < count; i++) {
    const a = rnd(0, TAU);
    const r = spread * Math.sqrt(rnd(0, 1));
    const size = rnd(0.1, 0.19);
    c.particles.spawn({
      shape: SHAPE_STAR,
      x: x + Math.sin(a) * r,
      y: y + rnd(0, 0.5),
      z: z + Math.cos(a) * r,
      vx: Math.sin(a) * 1.2,
      vy: rnd(rise * 0.5, rise),
      vz: Math.cos(a) * 1.2,
      drag: 1.4,
      life: rnd(0.45, 0.8),
      w0: size,
      h0: size,
      rot: rnd(0, TAU),
      spin: rnd(-3, 3),
      a: col[0],
      b: col[1],
      c: col[2],
      erodeStart: 0.4,
      delay: rnd(0, delay),
    });
  }
}

const BURSTS: Record<ComboBurst, (c: Ctx, x: number, y: number, z: number, radius: number) => void> = {
  firestorm,
  maelstrom,
  aurora,
  magmaBurst,
  crystalBloom,
  blightBurn,
};
