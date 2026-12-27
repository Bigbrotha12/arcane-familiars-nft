import {
  SHAPE_STAR,
  SHAPE_DROP,
  SHAPE_SHARD,
  SHAPE_CRESCENT,
  SHAPE_RING,
  SHAPE_LEAF,
  SHAPE_PETAL,
  SHAPE_RAY,
  SHAPE_HEART,
  SHAPE_ROCK,
  SHAPE_PLUS,
  SHAPE_ROUND_FLAME,
  SHAPE_SOFT_PUFF,
  SHAPE_FLAKE,
  SHAPE_CHUNK,
  SHAPE_MOTH,
  SHAPE_BRIAR,
  SHAPE_CLAW,
  SHAPE_PAGE,
} from './shapes.ts';
import { comboBurst, isComboBurst } from './combos.ts';
import * as THREE from 'three';
import type { Element, VfxName, VfxOptions } from '../core/contracts.ts';
import { ELEMENT_COLOR } from '../core/contracts.ts';
import { PAL, rgb, scaleRGB, mixRGB, type RGB } from './colors.ts';
import type { Particles } from './particles.ts';
import type { SlashPool } from './slash.ts';
import type { GroundDecals } from './decals.ts';
import type { Ribbons } from './ribbons.ts';

const SC_UP_Y = 0.643;
const SC_UP_Z = -0.766;

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Keeps body colours below the bloom threshold so hue survives; only white-hot cores bloom. */
function hdr(c: RGB, k: number): RGB {
  return scaleRGB(c, k * 0.56);
}

export interface Ctx {
  particles: Particles;
  slashes: SlashPool;
  decals: GroundDecals;
  ribbons: Ribbons;
}

const INK_GLEAM = rgb(0x7fb2e0);
const INK_BLUE = rgb(0x1b3560);
const INK_DEEP = rgb(0x0b1430);
const PAGE_LIGHT = rgb(0xf7ecd2);
const PAGE_SHADE = rgb(0xeadcb8);

const COL = {
  white: PAL.white,
  cream: PAL.cream,
  ink: PAL.ink,
  gold: PAL.goldLight,
  goldHot: hdr(rgb(0xffc93c), 1.5),
  pink: PAL.pink,
  pinkHot: hdr(rgb(0xff6fb5), 1.38),
  pinkDeep: rgb(0xc7387c),
  teal: PAL.teal,
  mint: rgb(0x3be0c4),
  mintHot: hdr(rgb(0x3be0c4), 1.35),
  tealDeep: rgb(0x0b7f86),
  fireOut: hdr(rgb(0xf23a1c), 1.14),
  fireMid: hdr(rgb(0xff9226), 1.26),
  fireHot: hdr(rgb(0xffe066), 1.5),
  water: PAL.water,
  waterLight: hdr(rgb(0x45b6ff), 1.3),
  waterDeep: PAL.waterDeep,
  waterFoam: hdr(rgb(0xd8f6ff), 1.12),
  wind: PAL.wind,
  windLight: hdr(rgb(0x55e6d8), 1.3),
  windDeep: rgb(0x0b8f96),
  leaf: PAL.leaf,
  leafLight: hdr(PAL.leafLight, 1.1),
  green: PAL.green,
  rock: PAL.rock,
  rockDark: PAL.rockDark,
  dirt: PAL.dirt,
  violet: PAL.violetLight,
  violetDeep: rgb(0x3a2370),
  violetShard: rgb(0x8a5cf0),
  blight: PAL.blight,
  sunOut: hdr(rgb(0xff7a1c), 1.28),
  sunCore: hdr(rgb(0xffd15c), 1.48),
  frostWhite: hdr(rgb(0xf4fbff), 1.18),
  frostCyan: hdr(rgb(0x9fe6ff), 1.24),
  frostBlue: rgb(0x3f93dc),
  frostDeep: rgb(0x1b5598),
  frostMist: rgb(0xc2dcf6),
  frostMistDeep: rgb(0x8aa6d2),
  silver: rgb(0xeef2ff),
  moon: rgb(0xc9d4ff),
  moonDim: rgb(0x93a2e6),
  nightPale: rgb(0x949cf5),
  night: rgb(0x5457b8),
  nightDeep: rgb(0x34347e),
  briar: rgb(0x6fae78),
  briarDeep: rgb(0x4a8264),
  briarTip: rgb(0xffb0cf),
};

const HOT_SILVER = rgb(0xf4f7ff, 1.9);

export class Effects {
  private readonly c: Ctx;
  private readonly rng = mulberry32(0x51f15e);
  private readonly tmpA = new THREE.Vector3();
  private readonly tmpB = new THREE.Vector3();
  private readonly tmpC = new THREE.Vector3();

  constructor(ctx: Ctx) {
    this.c = ctx;
  }

  private r(a: number, b: number): number {
    return a + (b - a) * this.rng();
  }

  private ringBillboard(
    x: number,
    y: number,
    z: number,
    r0: number,
    r1: number,
    ca: RGB,
    cb: RGB,
    cc: RGB,
    life: number,
    erodeStart = 0.4,
    opts: { thin?: number; refracted?: boolean } = {}
  ): void {
    const thin = opts.thin ?? 0.5;
    this.c.particles.spawn({
      shape: SHAPE_RING,
      x,
      y,
      z,
      life,
      w0: r0 / 0.9,
      h0: r0 / 0.9,
      w1: r1 / 0.9,
      h1: r1 / 0.9,
      erodeStart,
      erodeMax: 1.15,
      attack: 0.35,
      a: ca,
      b: cb,
      c: cc,
      extra: [thin, opts.refracted ? 1 : 0, 0, 0],
    });
  }

  private shock(
    x: number,
    z: number,
    startR: number,
    maxR: number,
    width: number,
    colorHex: number,
    duration: number
  ): void {
    this.c.decals.spawnShock(x, z, startR, maxR, Math.min(0.15, width * 0.6), colorHex, duration);
  }

  /** Rounded soft three-tone puff, no thick ink outline; shrinks by default. */
  private softPuff(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    w0: number,
    life: number,
    ca: RGB,
    cb: RGB,
    cc: RGB,
    opts: {
      end?: number;
      h0?: number;
      drag?: number;
      delay?: number;
      attack?: number;
      sway?: number;
      spin?: number;
      erodeStart?: number;
    } = {}
  ): void {
    const end = opts.end ?? 0.52;
    const h0 = opts.h0 ?? w0;
    this.c.particles.spawn({
      shape: SHAPE_SOFT_PUFF,
      x,
      y,
      z,
      vx,
      vy,
      vz,
      drag: opts.drag ?? 1.5,
      life,
      w0,
      h0,
      w1: w0 * end,
      h1: h0 * end,
      rot: this.r(0, Math.PI * 2),
      spin: opts.spin ?? this.r(-0.7, 0.7),
      a: ca,
      b: cb,
      c: cc,
      erodeStart: opts.erodeStart ?? 0.72,
      erodeMax: 1.1,
      attack: opts.attack ?? 0.28,
      sway: opts.sway ?? 0,
      swayFreq: this.r(2, 4),
      delay: opts.delay ?? 0,
    });
  }

  private spark(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    w0: number,
    life: number,
    ca: RGB,
    cb: RGB,
    cc: RGB,
    opts: {
      drag?: number;
      ay?: number;
      erodeStart?: number;
      spin?: number;
      w1?: number;
      h0?: number;
      h1?: number;
      delay?: number;
      attack?: number;
    } = {}
  ): void {
    this.c.particles.spawn({
      shape: SHAPE_STAR,
      x,
      y,
      z,
      vx,
      vy,
      vz,
      ay: opts.ay ?? 0,
      drag: opts.drag ?? 3,
      life,
      w0,
      h0: opts.h0 ?? w0,
      w1: opts.w1 ?? w0 * 1.25,
      h1: opts.h1 ?? (opts.h0 ?? w0) * 1.25,
      rot: this.r(0, Math.PI * 2),
      spin: opts.spin ?? this.r(-2.5, 2.5),
      a: ca,
      b: cb,
      c: cc,
      erodeStart: opts.erodeStart ?? 0.32,
      erodeMax: 1.2,
      attack: opts.attack ?? 0.2,
      delay: opts.delay ?? 0,
    });
  }

  private streak(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    len: number,
    thick: number,
    rot: number,
    life: number,
    ca: RGB,
    cb: RGB,
    cc: RGB,
    opts: { drag?: number; ay?: number; spin?: number; erodeStart?: number; delay?: number; attack?: number } = {}
  ): void {
    this.c.particles.spawn({
      shape: SHAPE_RAY,
      x,
      y,
      z,
      vx,
      vy,
      vz,
      ay: opts.ay ?? 0,
      drag: opts.drag ?? 4,
      life,
      w0: len * 0.55,
      h0: thick * 1.77,
      w1: len * 0.62,
      h1: thick * 1.4,
      rot,
      spin: opts.spin ?? 0,
      a: ca,
      b: cb,
      c: cc,
      erodeStart: opts.erodeStart ?? 0.3,
      erodeMax: 1.2,
      attack: opts.attack ?? 0.22,
      delay: opts.delay ?? 0,
    });
  }

  private screenOffset(a: number, r: number): [number, number, number] {
    return [Math.cos(a) * r, Math.sin(a) * r * SC_UP_Y, Math.sin(a) * r * SC_UP_Z];
  }

  private screenVec(a: number, r: number): [number, number, number] {
    return this.screenOffset(a, r);
  }

  private motifForColor(colorHex: number | undefined): number {
    if (colorHex === undefined) return 0;
    const c = rgb(colorHex);
    if (c[0] > c[1] * 1.45 && c[0] > c[2] * 1.2) return 1;
    if (c[2] > c[0] * 2.0 && c[2] > c[1] * 0.95) return 2;
    return 0;
  }

  burst(name: VfxName, position: THREE.Vector3, options?: VfxOptions): void {
    const opt = options ?? {};
    const x = position.x;
    const y = position.y;
    const z = position.z;
    const scale = opt.scale ?? 1;
    const dir = opt.dir ?? 0;

    if (isComboBurst(name)) {
      comboBurst(this.c, name, x, y, z, (opt.radius ?? 4) * scale);
      return;
    }
    switch (name) {
      case 'slash':
        this.slash(x, y, z, dir, (opt.radius ?? 2.3) * scale, opt.color, opt.duration);
        break;
      case 'hit':
        this.hit(x, y, z, scale, false, opt.color);
        break;
      case 'critHit':
        this.hit(x, y, z, scale * 1.3, true, opt.color);
        break;
      case 'dust':
        this.dust(x, y, z, dir, scale, opt.color);
        break;
      case 'dashTrail':
        this.dashTrail(x, y, z, dir, scale, opt.color);
        break;
      case 'landing':
        this.landing(x, y, z, scale, opt.radius, opt.color);
        break;
      case 'fireBurst':
        this.fireBurst(x, y, z, (opt.radius ?? 3.2) * scale);
        break;
      case 'waterBurst':
        this.waterBurst(x, y, z, (opt.radius ?? 3.2) * scale);
        break;
      case 'lightBurst':
        this.lightBurst(x, y, z, (opt.radius ?? 3.2) * scale, opt.color);
        break;
      case 'windBurst':
        this.windBurst(x, y, z, (opt.radius ?? 3.4) * scale, opt.color);
        break;
      case 'earthBurst':
        this.earthBurst(x, y, z, (opt.radius ?? 3.2) * scale, opt.color);
        break;
      case 'steam':
        this.steam(x, y, z, (opt.radius ?? 3.8) * scale);
        break;
      case 'prism':
        this.prism(x, y, z, (opt.radius ?? 6.0) * scale);
        break;
      case 'solarFlare':
        this.solarFlare(x, y, z, (opt.radius ?? 5.2) * scale);
        break;
      case 'heal':
        this.heal(x, y, z, (opt.radius ?? 2.6) * scale, opt.color);
        break;
      case 'tameHearts':
        this.tameHearts(x, y, z, scale);
        break;
      case 'tameBurst':
        this.tameBurst(x, y, z, scale);
        break;
      case 'purify':
        this.purify(x, y, z, (opt.radius ?? 3.3) * scale);
        break;
      case 'swapIn':
        this.swapIn(x, y, z, (opt.radius ?? 1.9) * scale, opt.color);
        break;
      case 'petals':
        this.petals(x, y, z, (opt.radius ?? 3.4) * scale, opt.duration ?? 2.2);
        break;
      case 'bloomPetals':
        this.bloomPetals(x, y, z, (opt.radius ?? 3) * scale);
        break;
      case 'levelUp':
        this.levelUp(x, y, z, scale * Math.min(2.0, (opt.radius ?? 4.6) / 4.6));
        break;
      case 'summon':
        this.summon(x, y, z, scale, opt.color, opt.radius);
        break;
      case 'crystalLight':
        this.crystalLight(x, y, z, opt.radius ?? 9, opt.color);
        break;
      case 'chargeMotes':
        this.chargeMotes(x, y, z, opt.color ?? 0xffffff);
        break;
      case 'chargeReady':
        this.chargeReady(x, y, z, opt.color ?? 0xffffff);
        break;
      case 'crystalEcho':
        this.crystalEcho(x, y, z, opt.color ?? 0x5ff0e2);
        break;
      case 'resonance':
        this.resonance(x, y, z, opt.radius ?? 6);
        break;
      case 'rockfall':
        this.rockfall(x, y, z, opt.radius ?? 2.2);
        break;
      case 'freeze':
        this.freeze(x, y, z, opt.radius ?? 1.4);
        break;
      case 'iceShatter':
        this.iceShatter(x, y, z, opt.radius ?? 1.6);
        break;
      case 'glassBurst':
        this.glassBurst(x, y, z, opt.radius ?? 5);
        break;
      case 'glassShard':
        this.glassShard(x, y, z, opt.dir ?? 0, opt.radius ?? 3);
        break;
      case 'snowPuff':
        this.snowPuff(x, y, z, opt.radius ?? 1.2);
        break;
      case 'shadeBurst':
        if (opt.dir === undefined) this.shadeTear(x, y, z, opt.radius ?? 2.1);
        else this.ambushStrike(x, y, z, opt.dir, opt.radius ?? 3, scale);
        break;
      case 'briarBurst':
        this.briarBurst(x, y, z, opt.radius ?? 1.2);
        break;
      case 'moonDust':
        this.moonDust(x, y, z, opt.radius ?? 1.8);
        break;
      case 'inkSplash':
        this.inkSplash(x, y, z, opt.radius ?? 1.2);
        break;
      case 'pageBurst':
        this.pageBurst(x, y, z, opt.radius ?? 2);
        break;
      default:
        break;
    }
  }

  private moth(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    size: number,
    life: number,
    pale: boolean,
    delay = 0
  ): void {
    this.c.particles.spawn({
      shape: SHAPE_MOTH,
      x,
      y,
      z,
      vx,
      vy,
      vz,
      drag: 1.6,
      life,
      w0: size * 0.7,
      h0: size * 0.7,
      w1: size,
      h1: size,
      // The wings point the way it flies, as the tilted camera sees it.
      rot: Math.atan2(vy * SC_UP_Y + vz * SC_UP_Z, vx) - Math.PI / 2 + this.r(-0.3, 0.3),
      spin: this.r(-1.2, 1.2),
      a: COL.silver,
      b: pale ? COL.moon : COL.nightPale,
      c: pale ? COL.nightPale : COL.night,
      erodeStart: 0.66,
      erodeMax: 1.2,
      attack: 0.25,
      sway: 16,
      swayFreq: this.r(6, 11),
      delay,
    });
  }

  private nightLeaf(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    size: number,
    life: number,
    ay = -5,
    green = false
  ): void {
    this.c.particles.spawn({
      shape: SHAPE_LEAF,
      x,
      y,
      z,
      vx,
      vy,
      vz,
      ay,
      drag: 1.8,
      life,
      w0: size,
      h0: size,
      w1: size * 0.8,
      h1: size * 0.8,
      rot: this.r(0, Math.PI * 2),
      spin: this.r(-7, 7),
      a: green ? COL.leafLight : COL.moon,
      b: green ? COL.briar : COL.nightPale,
      c: green ? COL.briarDeep : COL.night,
      erodeStart: 0.7,
      erodeMax: 1.15,
      attack: 0.2,
    });
  }

  /** A shade tears apart: its rim jumps out, and moths and leaves whirl up from the whole circle. */
  private shadeTear(x: number, y: number, z: number, radius: number): void {
    const n = Math.round(9 + radius * 4);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + this.r(-0.25, 0.25);
      const r = radius * this.r(0.3, 0.95);
      const sp = this.r(1.5, 4);
      const cx = Math.cos(a);
      const cz = Math.sin(a);
      this.moth(
        x + cx * r,
        y + this.r(0, 0.5),
        z + cz * r,
        cx * sp - cz * 2.4,
        this.r(2.4, 5),
        cz * sp + cx * 2.4,
        this.r(0.2, 0.36),
        this.r(0.6, 1.1),
        i % 3 !== 0,
        this.r(0, 0.08)
      );
      if (i % 2 === 0) {
        this.nightLeaf(x + cx * r, y, z + cz * r, cx * sp * 1.5, this.r(2, 4.5), cz * sp * 1.5, 0.3, this.r(0.5, 0.85));
      }
      if (i % 3 === 0) {
        this.spark(
          x + cx * r,
          y,
          z + cz * r,
          cx * sp * 1.4,
          this.r(1, 3.4),
          cz * sp * 1.4,
          this.r(0.1, 0.2),
          this.r(0.35, 0.6),
          HOT_SILVER,
          COL.silver,
          COL.moonDim
        );
      }
    }
  }

  /** The ambush lands: moths rush in from the hero's side, claws rake, a dark ring spreads as wide as the fright. */
  private ambushStrike(x: number, y: number, z: number, dir: number, radius: number, scale: number): void {
    const dx = Math.sin(dir);
    const dz = Math.cos(dir);
    const full = Math.min(1, Math.max(0, (scale - 0.6) / 0.4));
    const across = Math.atan2(dz * SC_UP_Z, dx) + 0.5;
    const size = 0.9 + 1.25 * scale;
    this.c.particles.spawn({
      shape: SHAPE_CLAW,
      x,
      y: y + 0.35,
      z: z + 0.25,
      life: 0.36 + 0.14 * full,
      w0: size * 1.25,
      h0: size * 0.85,
      w1: size * 1.4,
      h1: size * 0.95,
      rot: across,
      aligned: true,
      a: HOT_SILVER,
      b: COL.silver,
      c: COL.night,
      erodeStart: 0.8,
      erodeMax: 1.1,
      attack: 0.3,
    });
    if (radius > 1.5) {
      this.shock(x, z, 0.4, radius, 0.26, 0x4a46b8, 0.48);
    }
    const moths = Math.round((radius > 1.5 ? 10 : 4) + 12 * full);
    for (let i = 0; i < moths; i++) {
      const back = this.r(1.2, 3.6);
      const side = this.r(-0.9, 0.9);
      const sp = this.r(9, 15);
      this.moth(
        x - dx * back - dz * side,
        y + this.r(-0.3, 0.8),
        z - dz * back + dx * side,
        dx * sp + dz * side * 2,
        this.r(-0.4, 2.2),
        dz * sp - dx * side * 2,
        this.r(0.2, 0.34) * (0.85 + 0.3 * full),
        this.r(0.4, 0.75),
        i % 3 !== 0,
        this.r(0, 0.07)
      );
      if (i % 2 === 0) {
        const a = this.r(0, Math.PI * 2);
        const s2 = this.r(3, 7);
        this.nightLeaf(x, y, z, Math.cos(a) * s2, this.r(2, 5), Math.sin(a) * s2, 0.3, this.r(0.45, 0.75));
      }
    }
    const sparks = Math.round(4 + 8 * full);
    for (let i = 0; i < sparks; i++) {
      const a = dir + this.r(-0.9, 0.9);
      const sp = this.r(4, 9);
      this.spark(
        x,
        y + 0.3,
        z,
        Math.sin(a) * sp,
        this.r(0.5, 4),
        Math.cos(a) * sp,
        this.r(0.12, 0.24),
        this.r(0.25, 0.5),
        HOT_SILVER,
        COL.silver,
        COL.moonDim
      );
    }
  }

  /** Thorny vines shoot up all over the circle, stand for a moment and wither. */
  private briarBurst(x: number, y: number, z: number, radius: number): void {
    const n = Math.min(11, Math.round(3 + radius * 3.4));
    for (let i = 0; i < n; i++) {
      const rim = i % 3 !== 0;
      const a = (i / n) * Math.PI * 2 * 1.7 + this.r(-0.3, 0.3);
      const r = radius * (rim ? this.r(0.6, 0.92) : this.r(0, 0.45));
      const h = this.r(0.42, 0.68) * (rim ? 1 : 1.25);
      this.c.particles.spawn({
        shape: SHAPE_BRIAR,
        x: x + Math.cos(a) * r,
        y: y + h * 0.76,
        z: z + Math.sin(a) * r,
        life: this.r(0.8, 1.05),
        w0: h * 0.62,
        h0: h,
        rot: 0,
        a: COL.briarTip,
        b: COL.briar,
        c: COL.briarDeep,
        erodeStart: 0.68,
        erodeMax: 1.15,
        delay: this.r(0, 0.06),
      });
      const sp = this.r(1.5, 4);
      if (i % 2 === 0) {
        this.c.particles.spawn({
          shape: SHAPE_ROCK,
          x: x + Math.cos(a) * r,
          y,
          z: z + Math.sin(a) * r,
          vx: Math.cos(a) * sp,
          vy: this.r(3, 5.5),
          vz: Math.sin(a) * sp,
          ay: -15,
          life: this.r(0.4, 0.6),
          w0: 0.13,
          h0: 0.13,
          w1: 0.08,
          h1: 0.08,
          spin: this.r(-6, 6),
          a: COL.dirt,
          b: COL.rockDark,
          c: COL.ink,
          erodeStart: 0.8,
        });
      } else {
        this.nightLeaf(
          x,
          y,
          z,
          Math.cos(a) * sp,
          this.r(2.5, 4.5),
          Math.sin(a) * sp,
          0.24,
          this.r(0.45, 0.7),
          -8,
          true
        );
      }
    }
  }

  /** Silver dust sinks over the circle and glitters on the way down. */
  private moonDust(x: number, y: number, z: number, radius: number): void {
    const n = Math.min(48, Math.round(12 + radius * 9));
    this.shock(x, z, radius * 0.25, radius, 0.1, 0xcfd9ff, 0.5);
    for (let i = 0; i < n; i++) {
      const a = i * 2.39996 + this.r(-0.2, 0.2);
      const r = radius * Math.sqrt((i + 0.5) / n);
      const px = x + Math.cos(a) * r;
      const pz = z + Math.sin(a) * r;
      const up = this.r(0.9, 2.4);
      if (i % 5 === 0) {
        this.softPuff(
          px,
          y + this.r(0.1, 0.5),
          pz,
          Math.cos(a) * 0.5,
          this.r(0.1, 0.4),
          Math.sin(a) * 0.5,
          this.r(0.28, 0.46),
          this.r(0.5, 0.8),
          COL.silver,
          COL.silver,
          COL.moon
        );
      } else {
        this.spark(
          px,
          y + up,
          pz,
          this.r(-0.3, 0.3),
          -up * this.r(0.8, 1.1),
          this.r(-0.3, 0.3),
          this.r(0.07, 0.17),
          this.r(0.8, 1.3),
          HOT_SILVER,
          COL.silver,
          COL.moonDim,
          { drag: 0.25, w1: 0.05, h1: 0.05, erodeStart: 0.75, delay: this.r(0, 0.25) }
        );
      }
    }
  }

  /** A blot that leaps up in a crown of dark drops. */
  private inkSplash(x: number, y: number, z: number, radius: number): void {
    const n = Math.min(20, Math.round(8 + radius * 5));
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + this.r(-0.25, 0.25);
      const out = radius * this.r(0.9, 2.1);
      const size = this.r(0.14, 0.34);
      this.c.particles.spawn({
        shape: SHAPE_DROP,
        x: x + Math.cos(a) * radius * 0.25,
        y: y + 0.1,
        z: z + Math.sin(a) * radius * 0.25,
        vx: Math.cos(a) * out,
        vy: this.r(2.4, 5),
        vz: Math.sin(a) * out,
        ay: -13,
        drag: 0.5,
        life: this.r(0.4, 0.68),
        w0: size,
        h0: size * 1.25,
        w1: size * 0.6,
        h1: size * 0.8,
        rot: this.r(-0.4, 0.4),
        spin: 0,
        a: INK_GLEAM,
        b: INK_BLUE,
        c: INK_DEEP,
        erodeStart: 0.85,
        erodeMax: 1.1,
        attack: 0.1,
        delay: 0,
      });
    }
    for (let i = 0; i < 4; i++) {
      const a = this.r(0, Math.PI * 2);
      this.softPuff(
        x + Math.cos(a) * radius * 0.3,
        y + 0.2,
        z + Math.sin(a) * radius * 0.3,
        Math.cos(a) * 1.4,
        this.r(0.6, 1.4),
        Math.sin(a) * 1.4,
        radius * this.r(0.4, 0.62),
        this.r(0.24, 0.36),
        INK_GLEAM,
        INK_BLUE,
        INK_DEEP
      );
    }
  }

  private pageBurst(x: number, y: number, z: number, radius: number): void {
    const n = Math.min(20, Math.round(6 + radius * 2.4));
    this.shock(x, z, radius * 0.2, radius, 0.07, 0xf0e4c4, 0.32);
    for (let i = 0; i < n; i++) {
      const a = i * 2.39996 + this.r(-0.3, 0.3);
      const out = radius * this.r(0.9, 2.6);
      const size = this.r(0.3, 0.52);
      this.c.particles.spawn({
        shape: SHAPE_PAGE,
        x: x + Math.cos(a) * radius * 0.12,
        y: y + this.r(0, 0.5),
        z: z + Math.sin(a) * radius * 0.12,
        vx: Math.cos(a) * out,
        vy: this.r(1.4, 4.6),
        vz: Math.sin(a) * out,
        ay: -3.4,
        drag: 2.3,
        life: this.r(0.55, 1.15),
        w0: size,
        h0: size,
        w1: size,
        h1: size,
        rot: this.r(0, Math.PI * 2),
        spin: this.r(-4, 4),
        a: PAGE_LIGHT,
        b: PAGE_SHADE,
        c: INK_BLUE,
        erodeStart: 0.8,
        erodeMax: 1.2,
        attack: 0.12,
        sway: 5,
        swayFreq: this.r(3, 7),
        delay: 0,
      });
    }
  }

  slash(
    x: number,
    y: number,
    z: number,
    dir: number,
    radius: number,
    color: number | undefined,
    duration: number | undefined
  ): void {
    const life = duration ?? 0.44;
    this.c.slashes.spawn(x, y + 0.85, z, dir, radius, color, life);
    const col = color !== undefined ? rgb(color) : PAL.goldLight;
    const warm = color === undefined || rgb(color)[0] >= rgb(color)[2] * 1.15;
    const bright = mixRGB(col, [1, 1, 1], 0.38);
    // Three fine speed lines trailing the arc.
    for (let i = 0; i < 3; i++) {
      const a = dir + (i - 1) * 0.55 + this.r(-0.06, 0.06);
      const arcR = radius * (0.92 + i * 0.06);
      const px = x + Math.sin(a) * arcR;
      const pz = z + Math.cos(a) * arcR;
      const py = y + 0.85 + this.r(-0.08, 0.1);
      const tx = Math.cos(a);
      const tz = -Math.sin(a);
      const rot = Math.atan2(tz * 0.72, tx);
      this.streak(
        px,
        py,
        pz,
        tx * this.r(2.2, 3.2),
        this.r(-0.05, 0.2),
        tz * this.r(2.2, 3.2),
        this.r(2.1, 3.0) * (radius / 2.4),
        0.065,
        rot,
        this.r(0.32, 0.42),
        COL.white,
        hdr(mixRGB(col, [1, 1, 1], 0.2), 1.15),
        hdr(col, 1.15),
        { drag: 2.8, erodeStart: 0.4, attack: 0.16 }
      );
    }
    // Tiny element bits: embers/stars for warm, droplets for water, sparkles otherwise.
    const bitCount = 6;
    for (let i = 0; i < bitCount; i++) {
      const a = dir + this.r(-0.95, 0.95);
      const arcR = radius * this.r(0.9, 1.14);
      const px = x + Math.sin(a) * arcR;
      const pz = z + Math.cos(a) * arcR;
      const py = y + 0.85 + this.r(-0.15, 0.3);
      const vx = Math.sin(a) * this.r(1.4, 2.9) + Math.cos(a) * this.r(-0.8, 0.8);
      const vz = Math.cos(a) * this.r(1.4, 2.9) - Math.sin(a) * this.r(-0.8, 0.8);
      if (!warm) {
        this.c.particles.spawn({
          shape: SHAPE_DROP,
          x: px,
          y: py,
          z: pz,
          vx,
          vy: this.r(0.4, 1.3),
          vz,
          ay: -4.5,
          drag: 2.2,
          life: this.r(0.32, 0.46),
          w0: this.r(0.09, 0.14),
          h0: this.r(0.13, 0.19),
          rot: this.r(-0.4, 0.4),
          spin: this.r(-2, 2),
          a: bright,
          b: hdr(col, 1.2),
          c: hdr(mixRGB(col, PAL.ink, 0.3), 1.0),
          erodeStart: 0.7,
          attack: 0.18,
        });
      } else if (i % 2 === 0) {
        this.spark(
          px,
          py,
          pz,
          vx,
          this.r(0.3, 1.1),
          vz,
          this.r(0.08, 0.14),
          this.r(0.28, 0.4),
          COL.fireHot,
          hdr(col, 1.25),
          COL.fireMid,
          { drag: 2.4, ay: -1.5, erodeStart: 0.45, attack: 0.16 }
        );
      } else {
        this.streak(
          px,
          py,
          pz,
          vx,
          this.r(0.4, 1.4),
          vz,
          this.r(0.28, 0.46),
          0.055,
          this.r(0, Math.PI * 2),
          this.r(0.26, 0.38),
          COL.white,
          COL.fireHot,
          COL.fireMid,
          { drag: 2.5, ay: -1.0, erodeStart: 0.4, attack: 0.16 }
        );
      }
    }
    // A few tiny embers on the sweep leading edge.
    for (let i = 0; i < 4; i++) {
      const a = dir + this.r(-0.45, 0.45);
      const arcR = radius * this.r(0.82, 1.02);
      this.spark(
        x + Math.sin(a) * arcR,
        y + 0.85 + this.r(-0.1, 0.25),
        z + Math.cos(a) * arcR,
        Math.sin(a) * this.r(1.6, 3.0),
        this.r(0.4, 1.4),
        Math.cos(a) * this.r(1.6, 3.0),
        this.r(0.09, 0.16),
        life * 0.85,
        COL.white,
        COL.fireHot,
        hdr(col, 1.2),
        { drag: 2.6, erodeStart: 0.42, attack: 0.16 }
      );
    }
  }

  hit(x: number, y: number, z: number, scale: number, crit: boolean, color: number | undefined): void {
    const cy = y + 0.9 * scale;
    const base = color !== undefined ? rgb(color) : PAL.goldLight;
    const hot: RGB = crit ? COL.fireHot : hdr(mixRGB(base, PAL.goldPale, 0.35), 1.2);
    const mid: RGB = crit ? COL.fireMid : hdr(mixRGB(base, PAL.fireMid, 0.55), 1.18);
    const out: RGB = crit ? COL.fireOut : hdr(rgb(0xf05a1c), 1.05);
    const rayCount = crit ? 9 : 6;
    const rot0 = this.r(0, Math.PI * 2);
    for (let i = 0; i < rayCount; i++) {
      const a = rot0 + (i / rayCount) * Math.PI * 2 + this.r(-0.14, 0.14);
      const off = this.screenOffset(a, (crit ? 1.15 : 0.8) * scale);
      const len = (crit ? this.r(3.0, 4.0) : this.r(2.2, 3.0)) * scale;
      const thick = (crit ? this.r(0.27, 0.38) : this.r(0.17, 0.25)) * scale;
      const spd = (crit ? this.r(4.2, 6.8) : this.r(3.0, 5.2)) * scale;
      this.streak(
        x + off[0],
        cy + off[1],
        z + off[2],
        Math.cos(a) * spd,
        Math.sin(a) * spd * SC_UP_Y,
        Math.sin(a) * spd * SC_UP_Z,
        len,
        thick,
        a,
        crit ? this.r(0.36, 0.48) : this.r(0.3, 0.42),
        hot,
        mid,
        out,
        { drag: 8, spin: 0, erodeStart: 0.44, attack: 0.14 }
      );
    }
    this.spark(x, cy, z, 0, 0, 0, (crit ? 0.5 : 0.34) * scale, 0.26, hot, mid, out, {
      drag: 0,
      w1: (crit ? 0.95 : 0.66) * scale,
      h0: (crit ? 0.5 : 0.34) * scale,
      h1: (crit ? 0.95 : 0.66) * scale,
      erodeStart: 0.45,
      spin: 1.2,
      attack: 0.14,
    });
    const sparkCount = crit ? 14 : 8;
    for (let i = 0; i < sparkCount; i++) {
      const a = this.r(0, Math.PI * 2);
      const off = this.screenOffset(a, 0.3 * scale);
      const spd = this.r(8, 15) * scale;
      const len = this.r(0.8, 1.35) * scale;
      this.streak(
        x + off[0],
        cy + off[1],
        z + off[2],
        Math.cos(a) * spd,
        Math.sin(a) * spd * SC_UP_Y,
        Math.sin(a) * spd * SC_UP_Z,
        len,
        0.09 * scale,
        a,
        this.r(0.28, 0.44),
        hot,
        mid,
        out,
        { drag: 7, spin: 0, attack: 0.14 }
      );
    }
    this.ringBillboard(x, cy, z, 0.5 * scale, (crit ? 2.6 : 1.9) * scale, hot, mid, out, crit ? 0.3 : 0.24, 0.4, {
      thin: 0.42,
    });
    if (crit) {
      this.ringBillboard(x, cy, z, 0.35 * scale, 1.65 * scale, COL.goldHot, COL.pinkHot, COL.pinkDeep, 0.36, 0.46, {
        thin: 0.32,
      });
    }
  }

  dust(x: number, y: number, z: number, dir: number, scale: number, color: number | undefined): void {
    const tint = color !== undefined ? rgb(color) : null;
    const ca = hdr(PAL.cream, 1.0);
    const cb = tint ? mixRGB(rgb(0xd9b98a), tint, 0.25) : rgb(0xc9a878);
    const cc = tint ? mixRGB(rgb(0xa88868), tint, 0.35) : rgb(0x9f8165);
    const n = 6;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + this.r(-0.3, 0.3) + dir;
      const d = this.r(0.35, 0.75) * scale;
      const px = x + Math.sin(a) * d;
      const pz = z + Math.cos(a) * d;
      const w0 = this.r(0.26, 0.4) * scale;
      this.softPuff(
        px,
        y + this.r(0.12, 0.25),
        pz,
        Math.sin(a) * this.r(0.8, 1.6),
        this.r(0.3, 0.7),
        Math.cos(a) * this.r(0.8, 1.6),
        w0,
        this.r(0.32, 0.46),
        ca,
        cb,
        cc,
        {
          end: 0.42,
          drag: 2.6,
          delay: this.r(0, 0.03),
        }
      );
    }
    this.shock(x, z, 0.2, 1.4 * scale, 0.085, 0xd9b98a, 0.3);
    for (let i = 0; i < 3; i++) {
      const a = this.r(0, Math.PI * 2);
      this.spark(
        x + Math.sin(a) * 0.35,
        y + 0.2,
        z + Math.cos(a) * 0.35,
        Math.sin(a) * 1.2,
        1.0,
        Math.cos(a) * 1.2,
        0.06,
        0.3,
        COL.cream,
        rgb(0xc9a878),
        rgb(0x9f8165),
        { drag: 2, ay: -3 }
      );
    }
  }

  dashTrail(x: number, y: number, z: number, dir: number, scale: number, color: number | undefined): void {
    const col = color !== undefined ? rgb(color) : PAL.goldLight;
    const fx = Math.sin(dir);
    const fz = Math.cos(dir);
    const screenAngle = Math.atan2(-fz * 0.72, fx);
    for (let i = 0; i < 4; i++) {
      const back = this.r(0.1, 1.8) * scale;
      const side = (i - 1.5) * this.r(0.14, 0.28) * scale;
      const px = x - fx * back + fz * side;
      const pz = z - fz * back - fx * side;
      this.streak(
        px,
        y + this.r(0.35, 1.05),
        pz,
        -fx * this.r(0.8, 1.8),
        this.r(0.0, 0.4),
        -fz * this.r(0.8, 1.8),
        this.r(2.4, 3.4) * scale,
        0.075,
        screenAngle + this.r(-0.05, 0.05),
        this.r(0.3, 0.42),
        COL.white,
        hdr(col, 1.25),
        hdr(mixRGB(col, PAL.ink, 0.25), 1.0),
        { drag: 2.4, erodeStart: 0.36, attack: 0.16 }
      );
    }
    for (let i = 0; i < 2; i++) {
      const back = this.r(0.3, 1.0) * scale;
      const w0 = this.r(0.24, 0.36) * scale;
      this.softPuff(
        x - fx * back,
        y + this.r(0.3, 0.6),
        z - fz * back,
        -fx * 0.7,
        0.3,
        -fz * 0.7,
        w0,
        this.r(0.3, 0.42),
        hdr(PAL.cream, 1.0),
        rgb(0xe6d4b4),
        rgb(0xc2a984),
        {
          end: 0.45,
          drag: 2.4,
        }
      );
    }
  }

  landing(x: number, y: number, z: number, scale: number, radius: number | undefined, color: number | undefined): void {
    const R = (radius ?? 2.6) * scale;
    const colHex = color ?? 0xffd9a0;
    this.shock(x, z, 0.3, R * 1.08, 0.2, colHex, 0.42);
    this.ringBillboard(
      x,
      y + 0.2,
      z,
      0.4,
      R * 0.88,
      COL.goldHot,
      hdr(rgb(0xffc06a), 1.15),
      hdr(rgb(0xc98f5a), 1.05),
      0.34,
      0.42,
      { thin: 0.34 }
    );
    const n = 7;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + this.r(-0.25, 0.25);
      const d = R * this.r(0.45, 0.82);
      const w0 = this.r(0.32, 0.48) * scale;
      this.softPuff(
        x + Math.sin(a) * d,
        y + this.r(0.12, 0.3),
        z + Math.cos(a) * d,
        Math.sin(a) * this.r(1.2, 2.0),
        this.r(0.3, 0.8),
        Math.cos(a) * this.r(1.2, 2.0),
        w0,
        this.r(0.34, 0.5),
        hdr(PAL.cream, 1.0),
        rgb(0xcfb993),
        rgb(0xa8917c),
        {
          end: 0.4,
          drag: 2.6,
          delay: this.r(0, 0.04),
        }
      );
    }
    for (let i = 0; i < 4; i++) {
      const a = this.r(0, Math.PI * 2);
      this.streak(
        x + Math.sin(a) * 0.3,
        y + 0.25,
        z + Math.cos(a) * 0.3,
        Math.sin(a) * 2.2,
        this.r(2.2, 3.6),
        Math.cos(a) * 2.2,
        0.5 * scale,
        0.08 * scale,
        a,
        0.34,
        COL.fireHot,
        COL.goldHot,
        rgb(0xd9b382),
        { drag: 3, ay: -6 }
      );
    }
  }

  fireBurst(x: number, y: number, z: number, radius: number): void {
    const k = Math.min(1.0, Math.max(0.5, radius / 3.2));
    // Brief flash (<= 0.08 s) and thin boundary ring keep the AoE readable without hiding creatures.
    this.spark(x, y + 0.35, z, 0, 0, 0, 0.45 * k, 0.07, COL.fireHot, COL.fireMid, COL.fireOut, {
      drag: 0,
      w1: 0.9 * k,
      h0: 0.45 * k,
      h1: 0.9 * k,
      erodeStart: 0.6,
      attack: 0.1,
      spin: 0.8,
    });
    this.shock(x, z, radius * 0.55, radius * 1.02, 0.13, 0xffa040, 0.38);
    this.ringBillboard(x, y + 0.16, z, radius * 0.78, radius * 0.96, COL.fireHot, COL.fireMid, COL.fireOut, 0.26, 0.4, {
      thin: 0.22,
    });
    const n = Math.round(Math.min(20, Math.max(9, radius * 3.8)));
    const a0 = this.r(0, Math.PI * 2);
    for (let i = 0; i < n; i++) {
      const a = a0 + (i / n) * Math.PI * 2 + this.r(-0.07, 0.07);
      const d = radius * this.r(0.86, 0.94);
      const px = x + Math.sin(a) * d;
      const pz = z + Math.cos(a) * d;
      const w0 = this.r(0.54, 0.74) * k;
      const h0 = this.r(0.72, 0.9) * k;
      const radial = this.r(0.55, 1.15) * (radius / 3.2);
      const life = this.r(0.42, 0.56);
      this.c.particles.spawn({
        shape: SHAPE_ROUND_FLAME,
        x: px,
        y: y + 0.66 * h0,
        z: pz,
        vx: Math.sin(a) * radial,
        vy: this.r(0.2, 0.5),
        vz: Math.cos(a) * radial,
        drag: 1.4,
        life,
        w0,
        h0,
        w1: w0 * 0.7,
        h1: h0 * 0.92,
        rot: this.r(-0.1, 0.1),
        spin: this.r(-0.35, 0.35),
        a: COL.fireHot,
        b: COL.fireMid,
        c: COL.fireOut,
        erodeStart: 0.48,
        erodeMax: 1.3,
        attack: 0.18,
        sway: 0.4,
        swayFreq: this.r(3, 5),
        delay: this.r(0, 0.045),
      });
    }
    // A few embers, kept small.
    for (let i = 0; i < 5; i++) {
      const a = this.r(0, Math.PI * 2);
      const d = radius * this.r(0.8, 0.95);
      this.spark(
        x + Math.sin(a) * d,
        y + this.r(0.25, 0.6),
        z + Math.cos(a) * d,
        Math.sin(a) * this.r(0.4, 1.1),
        this.r(1.4, 2.6),
        Math.cos(a) * this.r(0.4, 1.1),
        this.r(0.08, 0.13),
        this.r(0.42, 0.62),
        COL.fireHot,
        COL.fireMid,
        COL.fireOut,
        { drag: 1.4, ay: 0.6, erodeStart: 0.45 }
      );
    }
  }

  waterBurst(x: number, y: number, z: number, radius: number): void {
    const k = Math.min(1.1, Math.max(0.55, radius / 3.2));
    this.shock(x, z, radius * 0.45, radius * 0.98, 0.15, 0x45b6ff, 0.46);
    this.ringBillboard(
      x,
      y + 0.14,
      z,
      radius * 0.55,
      radius * 0.9,
      COL.waterFoam,
      COL.waterLight,
      COL.waterDeep,
      0.26,
      0.4,
      { thin: 0.24 }
    );
    const n = Math.round(Math.min(20, Math.max(10, radius * 4)));
    const a0 = this.r(0, Math.PI * 2);
    for (let i = 0; i < n; i++) {
      const a = a0 + (i / n) * Math.PI * 2 + this.r(-0.12, 0.12);
      const d = radius * this.r(0.62, 0.93);
      const px = x + Math.sin(a) * d;
      const pz = z + Math.cos(a) * d;
      const w0 = this.r(0.16, 0.28) * k;
      const h0 = w0 * this.r(1.45, 1.75);
      const crown = i % 3 !== 0;
      const spd = this.r(1.5, 3.0) * (radius / 3.2);
      this.c.particles.spawn({
        shape: SHAPE_DROP,
        x: px,
        y: y + this.r(0.12, 0.35),
        z: pz,
        vx: Math.sin(a) * spd * 0.6,
        vy: crown ? this.r(3.4, 5.4) : this.r(1.8, 3.2) * k,
        vz: Math.cos(a) * spd * 0.6,
        ay: -11.5,
        drag: 0.12,
        life: this.r(0.6, 0.85),
        w0,
        h0,
        w1: w0 * 0.78,
        h1: h0 * 0.78,
        rot: this.r(-0.25, 0.25),
        spin: this.r(-1.5, 1.5),
        a: COL.waterFoam,
        b: COL.waterLight,
        c: COL.waterDeep,
        erodeStart: 0.8,
        erodeMax: 1.2,
        attack: 0.2,
        delay: this.r(0, 0.05),
      });
    }
    const ring = Math.min(7, Math.max(5, Math.round(radius * 1.7)));
    for (let i = 0; i < ring; i++) {
      const a = (i / ring) * Math.PI * 2 + this.r(-0.25, 0.25);
      const d = radius * this.r(0.72, 0.94);
      const w0 = this.r(0.28, 0.44) * k;
      this.softPuff(
        x + Math.sin(a) * d,
        y + this.r(0.12, 0.28),
        z + Math.cos(a) * d,
        Math.sin(a) * 0.8,
        0.5,
        Math.cos(a) * 0.8,
        w0,
        this.r(0.3, 0.44),
        hdr(rgb(0xd0f2ff), 1.05),
        rgb(0x68c4e8),
        rgb(0x3b8fc0),
        {
          end: 0.46,
          drag: 2.4,
        }
      );
    }
  }

  lightBurst(x: number, y: number, z: number, radius: number, color: number | undefined): void {
    const base = color !== undefined ? rgb(color) : PAL.goldLight;
    const cy = y + 0.95;
    const k = radius / 3.2;
    this.shock(x, z, radius * 0.35, radius * 0.9, 0.15, 0xffc23d, 0.42);
    // Small star flash at the impact, not a screen-covering flare.
    this.spark(x, cy, z, 0, 0, 0, 0.45 * k, 0.26, COL.fireHot, COL.goldHot, hdr(base, 1.2), {
      drag: 0,
      w1: 1.15 * k,
      h0: 0.45 * k,
      h1: 1.15 * k,
      erodeStart: 0.42,
      attack: 0.14,
    });
    const n = 11;
    const a0 = this.r(0, Math.PI * 2);
    for (let i = 0; i < n; i++) {
      const a = a0 + (i / n) * Math.PI * 2 + this.r(-0.2, 0.2);
      const dir3 = this.screenVec(a, 1);
      const dist = radius * this.r(0.3, 0.52);
      const spd = this.r(3.6, 6.8) * k;
      const w0 = this.r(0.22, 0.35) * k;
      const h0 = this.r(0.4, 0.62) * k;
      this.c.particles.spawn({
        shape: SHAPE_SHARD,
        x: x + dir3[0] * dist,
        y: cy + dir3[1] * dist,
        z: z + dir3[2] * dist,
        vx: dir3[0] * spd,
        vy: dir3[1] * spd + this.r(0.2, 0.9),
        vz: dir3[2] * spd,
        drag: 1.6,
        life: this.r(0.45, 0.68),
        w0,
        h0,
        w1: w0 * 0.88,
        h1: h0 * 0.88,
        rot: this.r(0, Math.PI * 2),
        spin: this.r(-5, 5),
        a: hdr(rgb(0xfff0c0), 1.35),
        b: hdr(rgb(0xffc23d), 1.32),
        c: hdr(rgb(0xd07412), 1.15),
        erodeStart: 0.5,
        erodeMax: 1.2,
        attack: 0.18,
        delay: this.r(0, 0.04),
      });
    }
    for (let i = 0; i < 8; i++) {
      const a = this.r(0, Math.PI * 2);
      const off = this.screenOffset(a, this.r(0.5, 0.9) * radius);
      this.spark(
        x + off[0],
        cy + off[1],
        z + off[2],
        0,
        this.r(0.3, 1.0),
        0,
        this.r(0.1, 0.17) * k,
        this.r(0.4, 0.7),
        COL.fireHot,
        COL.goldHot,
        hdr(base, 1.15),
        { drag: 1.4, erodeStart: 0.36, delay: this.r(0.02, 0.1) }
      );
    }
    this.ringBillboard(x, cy, z, 0.5, radius * 0.82, COL.goldHot, hdr(base, 1.2), hdr(rgb(0xd07a12), 1.05), 0.3, 0.42, {
      thin: 0.26,
    });
  }

  windBurst(x: number, y: number, z: number, radius: number, color: number | undefined): void {
    const base = color !== undefined ? rgb(color) : PAL.wind;
    const cy = y + 0.95;
    const k = Math.min(1.1, Math.max(0.55, radius / 3.4));
    this.shock(x, z, radius * 0.4, radius * 0.96, 0.13, 0x22c7c0, 0.4);
    const n = 6;
    const a0 = this.r(0, Math.PI * 2);
    for (let i = 0; i < n; i++) {
      const a = a0 + (i / n) * Math.PI * 2 + this.r(-0.22, 0.22);
      const d = radius * this.r(0.58, 0.74);
      const px = x + Math.sin(a) * d;
      const pz = z + Math.cos(a) * d;
      const spd = this.r(2.6, 4.2) * k;
      const w0 = this.r(0.44, 0.62) * k;
      this.c.particles.spawn({
        shape: SHAPE_CRESCENT,
        x: px,
        y: cy + this.r(-0.35, 0.45),
        z: pz,
        vx: Math.sin(a) * spd * 0.7 - Math.cos(a) * 1.3,
        vy: this.r(-0.1, 0.7),
        vz: Math.cos(a) * spd * 0.7 + Math.sin(a) * 1.3,
        drag: 1.5,
        life: this.r(0.48, 0.66),
        w0,
        h0: w0 * 1.1,
        w1: w0 * 1.45,
        h1: w0 * 1.55,
        rot: a + this.r(-0.3, 0.3),
        spin: this.r(5, 8) * (i % 2 === 0 ? 1 : -1),
        a: hdr(rgb(0x8ef2e6), 1.15),
        b: hdr(base, 1.22),
        c: COL.windDeep,
        erodeStart: 0.46,
        erodeMax: 1.25,
        attack: 0.24,
        delay: this.r(0, 0.04),
      });
    }
    for (let i = 0; i < 5; i++) {
      const a = a0 + (i / 5) * Math.PI * 2 + this.r(-0.3, 0.3);
      const d = radius * this.r(0.62, 0.88);
      const spd = this.r(1.6, 2.6);
      this.c.particles.spawn({
        shape: SHAPE_LEAF,
        x: x + Math.sin(a) * d,
        y: y + this.r(0.35, 1.0),
        z: z + Math.cos(a) * d,
        vx: Math.sin(a) * spd,
        vy: this.r(0.4, 1.6),
        vz: Math.cos(a) * spd,
        ay: -1.2,
        drag: 1.6,
        life: this.r(0.6, 0.88),
        w0: 0.2,
        h0: 0.3,
        w1: 0.22,
        h1: 0.33,
        rot: this.r(0, Math.PI * 2),
        spin: this.r(-6, 6),
        a: COL.leafLight,
        b: COL.leaf,
        c: rgb(0x2f8f6b),
        erodeStart: 0.76,
        attack: 0.22,
        sway: 2,
      });
    }
    for (let i = 0; i < 7; i++) {
      const a = a0 + (i / 7) * Math.PI * 2;
      const off = this.screenOffset(a, radius * this.r(0.68, 0.86));
      this.streak(
        x + off[0],
        cy + off[1],
        z + off[2],
        Math.cos(a) * 2.2,
        Math.sin(a) * 2.2 * SC_UP_Y,
        Math.sin(a) * 2.2 * SC_UP_Z,
        this.r(0.8, 1.3) * (radius / 3.4),
        0.06,
        a,
        this.r(0.32, 0.46),
        COL.windLight,
        hdr(base, 1.25),
        COL.windDeep,
        { drag: 2.8, erodeStart: 0.34 }
      );
    }
    this.ringBillboard(x, cy, z, 0.4, radius * 0.86, COL.windLight, hdr(base, 1.24), COL.windDeep, 0.3, 0.42, {
      thin: 0.26,
    });
  }

  earthBurst(x: number, y: number, z: number, radius: number, color?: number): void {
    const k = Math.min(1.1, Math.max(0.55, radius / 3.2));
    const tint = color !== undefined ? rgb(color) : null;
    this.shock(x, z, radius * 0.4, radius * 1.02, 0.22, 0xc99c62, 0.5);
    this.ringBillboard(
      x,
      y + 0.14,
      z,
      0.4,
      radius * 0.84,
      COL.leafLight,
      COL.goldHot,
      hdr(rgb(0xa07a54), 1.0),
      0.32,
      0.42,
      { thin: 0.28 }
    );
    const n = Math.round(Math.min(16, Math.max(9, radius * 3.6)));
    const a0 = this.r(0, Math.PI * 2);
    for (let i = 0; i < n; i++) {
      const a = a0 + (i / n) * Math.PI * 2 + this.r(-0.18, 0.18);
      const d = radius * this.r(0.74, 0.95);
      const px = x + Math.sin(a) * d;
      const pz = z + Math.cos(a) * d;
      const w0 = this.r(0.34, 0.54) * k;
      const dirtRock = i % 3 === 0;
      const ca = tint ? mixRGB(COL.leafLight, tint, 0.5) : dirtRock ? rgb(0xf0c999) : COL.leafLight;
      const cb = tint ? mixRGB(dirtRock ? COL.dirt : COL.rock, tint, 0.3) : dirtRock ? COL.dirt : COL.rock;
      const cc = dirtRock ? rgb(0x7d4d2c) : COL.rockDark;
      this.c.particles.spawn({
        shape: SHAPE_ROCK,
        x: px,
        y: y + this.r(0.22, 0.4),
        z: pz,
        vx: Math.sin(a) * this.r(1.2, 2.6) * k,
        vy: this.r(4.2, 6.4) * k,
        vz: Math.cos(a) * this.r(1.2, 2.6) * k,
        ay: -13.5,
        drag: 0.1,
        life: this.r(0.75, 1.05),
        w0,
        h0: w0 * 0.95,
        w1: w0 * 1.02,
        h1: w0,
        rot: this.r(0, Math.PI * 2),
        spin: this.r(-5, 5),
        a: ca,
        b: cb,
        c: cc,
        erodeStart: 0.84,
        erodeMax: 1.15,
        attack: 0.24,
        delay: this.r(0, 0.04),
      });
    }
    const puffs = Math.min(6, Math.max(4, Math.round(radius * 1.4)));
    for (let i = 0; i < puffs; i++) {
      const a = a0 + 0.4 + (i / puffs) * Math.PI * 2 + this.r(-0.25, 0.25);
      const d = radius * this.r(0.76, 0.95);
      const w0 = this.r(0.28, 0.42) * k;
      this.softPuff(
        x + Math.sin(a) * d,
        y + this.r(0.12, 0.28),
        z + Math.cos(a) * d,
        Math.sin(a) * 1.0,
        this.r(0.3, 0.8),
        Math.cos(a) * 1.0,
        w0,
        this.r(0.32, 0.45),
        hdr(PAL.cream, 1.0),
        rgb(0xc7ad8a),
        rgb(0x977e66),
        {
          end: 0.4,
          drag: 2.6,
        }
      );
    }
    for (let i = 0; i < 6; i++) {
      const a = a0 + (i / 6) * Math.PI * 2 + this.r(-0.3, 0.3);
      const d = radius * this.r(0.65, 0.9);
      this.c.particles.spawn({
        shape: SHAPE_LEAF,
        x: x + Math.sin(a) * d,
        y: y + this.r(0.4, 0.8),
        z: z + Math.cos(a) * d,
        vx: Math.sin(a) * this.r(1.4, 2.4),
        vy: this.r(1.8, 3.2),
        vz: Math.cos(a) * this.r(1.4, 2.4),
        ay: -3.2,
        drag: 1.1,
        life: this.r(0.75, 1.05),
        w0: 0.2,
        h0: 0.3,
        w1: 0.24,
        h1: 0.35,
        rot: this.r(0, Math.PI * 2),
        spin: this.r(-6, 6),
        a: COL.leafLight,
        b: COL.leaf,
        c: rgb(0x2f8f6b),
        erodeStart: 0.78,
        attack: 0.24,
        sway: 2.4,
      });
    }
    for (let i = 0; i < 5; i++) {
      const a = a0 + (i / 5) * Math.PI * 2;
      const d = radius * this.r(0.7, 0.9);
      this.spark(
        x + Math.sin(a) * d,
        y + 0.35,
        z + Math.cos(a) * d,
        Math.sin(a) * 1.2,
        this.r(2.4, 4.2),
        Math.cos(a) * 1.2,
        this.r(0.08, 0.13),
        0.6,
        COL.white,
        COL.leafLight,
        COL.green,
        { drag: 0.8, ay: -10, erodeStart: 0.5 }
      );
    }
  }

  steam(x: number, y: number, z: number, radius: number): void {
    const k = Math.min(1.25, Math.max(0.6, radius / 3.8));
    this.shock(x, z, radius * 0.5, radius * 1.03, 0.24, 0x8fdfe8, 0.62);
    this.ringBillboard(
      x,
      y + 0.25,
      z,
      radius * 0.55,
      radius * 0.98,
      COL.waterFoam,
      hdr(rgb(0xa8eef5), 1.08),
      hdr(rgb(0x78c8e4), 1.0),
      0.46,
      0.42,
      { thin: 0.3 }
    );
    const n = 8;
    const a0 = this.r(0, Math.PI * 2);
    for (let i = 0; i < n; i++) {
      const a = a0 + (i / n) * Math.PI * 2 + this.r(-0.22, 0.22);
      const d = radius * this.r(0.56, 0.78);
      const px = x + Math.sin(a) * d;
      const pz = z + Math.cos(a) * d;
      const w0 = this.r(0.62, 0.9) * k;
      const cool = i % 3 === 0;
      const cb = cool ? rgb(0x7fbfdc) : rgb(0xe6bd8c);
      const cc = cool ? rgb(0x4a76b4) : rgb(0x9b78bc);
      this.softPuff(
        px,
        y + this.r(0.4, 0.95),
        pz,
        Math.sin(a) * this.r(0.5, 1.05),
        this.r(0.35, 0.8),
        Math.cos(a) * this.r(0.5, 1.05),
        w0,
        this.r(0.95, 1.28),
        hdr(rgb(0xfff8e8), 1.04),
        cb,
        cc,
        {
          end: 1.28,
          drag: 0.95,
          erodeStart: 0.5,
          attack: 0.3,
          delay: this.r(0, 0.11),
          spin: this.r(-0.6, 0.6),
          sway: 0.4,
        }
      );
    }
    for (let i = 0; i < 6; i++) {
      const a = a0 + (i / 6) * Math.PI * 2 + this.r(-0.3, 0.3);
      const d = radius * this.r(0.62, 0.9);
      this.c.particles.spawn({
        shape: SHAPE_DROP,
        x: x + Math.sin(a) * d,
        y: y + this.r(0.45, 0.95),
        z: z + Math.cos(a) * d,
        vx: Math.sin(a) * this.r(0.8, 1.6),
        vy: this.r(1.4, 2.4),
        vz: Math.cos(a) * this.r(0.8, 1.6),
        ay: -9,
        drag: 0.3,
        life: this.r(0.5, 0.75),
        w0: this.r(0.12, 0.2),
        h0: this.r(0.18, 0.28),
        rot: this.r(-0.4, 0.4),
        spin: this.r(-2, 2),
        a: COL.waterFoam,
        b: rgb(0xbfeaf2),
        c: rgb(0x7fb8e0),
        erodeStart: 0.75,
        attack: 0.22,
      });
    }
    for (let i = 0; i < 4; i++) {
      const a = this.r(0, Math.PI * 2);
      const d = radius * this.r(0.5, 0.85);
      this.spark(
        x + Math.sin(a) * d,
        y + this.r(0.6, 1.4),
        z + Math.cos(a) * d,
        0,
        this.r(0.4, 1.0),
        0,
        this.r(0.08, 0.13),
        this.r(0.5, 0.78),
        COL.white,
        COL.waterFoam,
        rgb(0xb596d8),
        { drag: 1.4, erodeStart: 0.42 }
      );
    }
  }

  prism(x: number, y: number, z: number, radius: number): void {
    const cy = y + 1.05;
    const k = radius / 6.0;
    // Thin, tapering, forked bolts that jump across a chain of targets around the area.
    const a0 = this.r(0, Math.PI * 2);
    const inner: RGB = [1.0, 0.94, 0.82];
    const target = (a: number, d: number, lift: number) => {
      const off = this.screenOffset(a, d);
      return new THREE.Vector3(x + off[0], cy + off[1] + lift, z + off[2]);
    };
    const p1 = target(a0, radius * this.r(0.66, 0.82), this.r(0.1, 0.5));
    const p2 = target(a0 + this.r(1.6, 2.5), radius * this.r(0.52, 0.7), this.r(-0.2, 0.8));
    const p3 = target(a0 - this.r(1.5, 2.4), radius * this.r(0.68, 0.86), this.r(-0.1, 0.5));
    const p4 = target(a0 - 0.45 + this.r(-0.5, 0.5), radius * this.r(0.56, 0.74), this.r(0.0, 0.8));
    const p5 = target(a0 + Math.PI + this.r(-0.4, 0.4), radius * this.r(0.64, 0.82), this.r(-0.1, 0.6));
    const center = this.tmpC.set(x, cy, z);
    const jit = radius * 0.06;
    const spawnBolt = (a: THREE.Vector3, b: THREE.Vector3, w: number, branches: number, life: number) => {
      this.c.ribbons.spawnLightning(a, b, PAL.goldLight, inner, w, life, Math.floor(this.r(1, 99999)), branches, jit);
    };
    spawnBolt(center, p1, 0.27, 2, this.r(0.64, 0.78));
    spawnBolt(p1, p2, 0.23, 2, this.r(0.56, 0.7));
    spawnBolt(center, p3, 0.26, 2, this.r(0.6, 0.74));
    spawnBolt(p3, p4, 0.21, 1, this.r(0.54, 0.68));
    spawnBolt(center, p5, 0.25, 2, this.r(0.58, 0.72));
    // Small crystal shards flying outward.
    const shardN = 16;
    for (let i = 0; i < shardN; i++) {
      const a = a0 + (i / shardN) * Math.PI * 2 + this.r(-0.2, 0.2);
      const dir3 = this.screenVec(a, 1);
      const dist = radius * this.r(0.16, 0.4);
      const spd = this.r(4.4, 7.6) * k;
      const w0 = this.r(0.26, 0.4) * k;
      const h0 = this.r(0.5, 0.72) * k;
      const rc = i % 4 === 0 ? PAL.goldLight : PAL.rainbow[i % PAL.rainbow.length];
      this.c.particles.spawn({
        shape: SHAPE_SHARD,
        x: x + dir3[0] * dist,
        y: cy + dir3[1] * dist + this.r(-0.15, 0.25),
        z: z + dir3[2] * dist,
        vx: dir3[0] * spd,
        vy: dir3[1] * spd + this.r(0.2, 0.8),
        vz: dir3[2] * spd,
        ay: -2.2,
        drag: 1.3,
        life: this.r(0.6, 0.88),
        w0,
        h0,
        w1: w0 * 0.85,
        h1: h0 * 0.85,
        rot: this.r(0, Math.PI * 2),
        spin: this.r(-6, 6),
        a: [1.05, 1.0, 0.9],
        b: hdr(rc, 1.42),
        c: hdr(mixRGB(rc, PAL.ink, 0.32), 1.0),
        erodeStart: 0.55,
        erodeMax: 1.2,
        attack: 0.18,
        delay: this.r(0, 0.05),
      });
    }
    // One very thin refracted ring; no thick rings.
    this.ringBillboard(x, cy, z, radius * 0.35, radius * 0.55, COL.goldHot, COL.pinkHot, COL.teal, 0.34, 0.45, {
      thin: 0.16,
      refracted: true,
    });
    this.shock(x, z, radius * 0.35, radius * 0.92, 0.09, 0xffd15c, 0.42);
    this.spark(x, cy, z, 0, 0, 0, 0.3 * k, 0.22, COL.fireHot, COL.goldHot, hdr(PAL.pink, 1.1), {
      drag: 0,
      w1: 0.8 * k,
      h0: 0.3 * k,
      h1: 0.8 * k,
      erodeStart: 0.45,
      attack: 0.12,
    });
    for (let i = 0; i < 10; i++) {
      const a = a0 + (i / 10) * Math.PI * 2 + this.r(-0.3, 0.3);
      const off = this.screenOffset(a, radius * this.r(0.38, 0.84));
      const rc = PAL.rainbow[i % PAL.rainbow.length];
      this.spark(
        x + off[0],
        cy + off[1],
        z + off[2],
        0,
        this.r(0.1, 0.6),
        0,
        this.r(0.08, 0.14) * k,
        this.r(0.45, 0.7),
        hdr(rc, 1.35),
        hdr(rc, 1.28),
        hdr(mixRGB(rc, PAL.ink, 0.28), 1.0),
        { drag: 1.4, erodeStart: 0.38, delay: this.r(0.02, 0.1) }
      );
    }
  }

  solarFlare(x: number, y: number, z: number, radius: number): void {
    const cy = y + 1.1;
    // Sun disc and slowly rotating rays live on the ground under the target.
    this.c.decals.spawnSun(x, z, radius * 0.94, 0xffb13b, 1.02);
    this.shock(x, z, radius * 0.45, radius * 1.04, 0.25, 0xffb13b, 0.62);
    // A small brief flare above the ground plus a few embers; center stays open.
    this.spark(x, cy, z, 0, 0, 0, 0.5 * (radius / 5.2), 0.24, COL.fireHot, COL.sunCore, COL.sunOut, {
      drag: 0,
      w1: 1.0 * (radius / 5.2),
      h0: 0.5 * (radius / 5.2),
      h1: 1.0 * (radius / 5.2),
      erodeStart: 0.45,
      attack: 0.12,
    });
    const n = 12;
    const a0 = this.r(0, Math.PI * 2);
    for (let i = 0; i < n; i++) {
      const a = a0 + (i / n) * Math.PI * 2 + this.r(-0.2, 0.2);
      const d = radius * this.r(0.5, 0.86);
      this.spark(
        x + Math.sin(a) * d,
        y + this.r(0.2, 0.7),
        z + Math.cos(a) * d,
        0,
        this.r(0.8, 1.8),
        0,
        this.r(0.09, 0.16),
        this.r(0.55, 0.9),
        COL.fireHot,
        COL.goldHot,
        COL.fireMid,
        { drag: 0.9, erodeStart: 0.4, delay: this.r(0.03, 0.18) }
      );
    }
  }

  heal(x: number, y: number, z: number, radius: number, color: number | undefined): void {
    const base = color !== undefined ? rgb(color) : PAL.teal;
    const hex = color ?? 0x2dd4bf;
    const k = Math.min(1.15, Math.max(0.65, radius / 2.6));
    this.c.decals.spawnRune(x, z, radius * 0.88, hex, 0, 1.3);
    this.shock(x, z, radius * 0.35, radius * 0.95, 0.14, hex, 0.46);
    this.ringBillboard(
      x,
      y + 0.35,
      z,
      radius * 0.5,
      radius * 0.88,
      COL.mintHot,
      hdr(base, 1.22),
      COL.tealDeep,
      0.42,
      0.42,
      { thin: 0.26 }
    );
    const n = 9;
    const a0 = this.r(0, Math.PI * 2);
    for (let i = 0; i < n; i++) {
      const a = a0 + (i / n) * Math.PI * 2 + this.r(-0.25, 0.25);
      const d = radius * this.r(0.48, 0.84);
      const w0 = this.r(0.18, 0.3) * k;
      this.c.particles.spawn({
        shape: SHAPE_PLUS,
        x: x + Math.sin(a) * d,
        y: y + this.r(0.15, 0.65),
        z: z + Math.cos(a) * d,
        vx: this.r(-0.12, 0.12),
        vy: this.r(1.1, 1.9),
        vz: this.r(-0.12, 0.12),
        drag: 0.7,
        life: this.r(0.85, 1.2),
        w0,
        h0: w0,
        w1: w0 * 1.05,
        h1: w0 * 1.05,
        rot: this.r(-0.25, 0.25),
        spin: this.r(-0.8, 0.8),
        a: hdr(rgb(0xd8fff6), 1.2),
        b: COL.mintHot,
        c: COL.tealDeep,
        erodeStart: 0.74,
        attack: 0.24,
        delay: this.r(0, 0.28),
        sway: 1.1,
      });
    }
    for (let i = 0; i < 9; i++) {
      const a = this.r(0, Math.PI * 2);
      const d = radius * this.r(0.35, 0.86);
      this.spark(
        x + Math.sin(a) * d,
        y + this.r(0.3, 1.1),
        z + Math.cos(a) * d,
        0,
        this.r(0.4, 1.2),
        0,
        this.r(0.09, 0.16),
        this.r(0.55, 0.9),
        COL.goldHot,
        COL.mintHot,
        base,
        { drag: 0.8, erodeStart: 0.45, delay: this.r(0, 0.25) }
      );
    }
  }

  tameHearts(x: number, y: number, z: number, scale: number): void {
    const cy = y + 0.95 * scale;
    this.ringBillboard(x, cy, z, 0.35 * scale, 1.45 * scale, COL.pinkHot, COL.pink, COL.pinkDeep, 0.32, 0.42, {
      thin: 0.3,
    });
    const n = 7;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + this.r(-0.3, 0.3);
      const d = this.r(0.45, 1.55) * scale;
      const w0 = this.r(0.27, 0.4) * scale;
      this.c.particles.spawn({
        shape: SHAPE_HEART,
        x: x + Math.sin(a) * d,
        y: cy + this.r(-0.2, 0.55) * scale,
        z: z + Math.cos(a) * d,
        vx: Math.sin(a) * this.r(0.2, 0.5),
        vy: this.r(1.15, 2.0) * scale,
        vz: Math.cos(a) * this.r(0.2, 0.5),
        drag: 0.5,
        life: this.r(1.0, 1.4),
        w0,
        h0: w0 * 1.05,
        w1: w0 * 1.15,
        h1: w0 * 1.2,
        rot: this.r(-0.3, 0.3),
        spin: this.r(-0.7, 0.7),
        a: hdr(rgb(0xffd1e8), 1.28),
        b: COL.pinkHot,
        c: COL.pinkDeep,
        erodeStart: 0.78,
        erodeMax: 1.15,
        attack: 0.26,
        sway: 1.6,
        swayFreq: this.r(2, 3.4),
        delay: this.r(0, 0.2),
      });
    }
    for (let i = 0; i < 5; i++) {
      const a = this.r(0, Math.PI * 2);
      const d = this.r(0.35, 1.4) * scale;
      this.spark(
        x + Math.sin(a) * d,
        cy + this.r(-0.1, 0.7),
        z + Math.cos(a) * d,
        0,
        this.r(0.4, 1.0),
        0,
        this.r(0.08, 0.14) * scale,
        this.r(0.55, 0.9),
        COL.goldHot,
        COL.pinkHot,
        COL.pink,
        { drag: 1, erodeStart: 0.4, delay: this.r(0.05, 0.28) }
      );
    }
  }

  tameBurst(x: number, y: number, z: number, scale: number): void {
    const cy = y + 1.0 * scale;
    this.c.decals.spawnRune(x, z, 2.05 * scale, 0xf472b6, 1, 1.35);
    this.shock(x, z, 0.35, 2.9 * scale, 0.2, 0xffcf7a, 0.55);
    this.ringBillboard(
      x,
      cy,
      z,
      0.5 * scale,
      2.45 * scale,
      COL.pinkHot,
      COL.pink,
      hdr(PAL.violetLight, 1.1),
      0.42,
      0.4,
      { thin: 0.28 }
    );
    this.ringBillboard(x, cy, z, 0.3 * scale, 1.7 * scale, COL.goldHot, COL.gold, hdr(rgb(0xd07a12), 1.0), 0.52, 0.45, {
      thin: 0.22,
    });
    // Violet shards crack off the blight.
    const a0 = this.r(0, Math.PI * 2);
    for (let i = 0; i < 9; i++) {
      const a = a0 + (i / 9) * Math.PI * 2 + this.r(-0.25, 0.25);
      const dir3 = this.screenVec(a, 1);
      const dist = this.scaleDist(1.2, scale);
      const spd = this.r(2.4, 4.2) * scale;
      const w0 = this.r(0.14, 0.22) * scale;
      const h0 = this.r(0.3, 0.44) * scale;
      this.c.particles.spawn({
        shape: SHAPE_SHARD,
        x: x + dir3[0] * dist,
        y: cy + dir3[1] * dist + this.r(-0.2, 0.35),
        z: z + dir3[2] * dist,
        vx: dir3[0] * spd,
        vy: dir3[1] * spd + this.r(1.2, 2.4),
        vz: dir3[2] * spd,
        ay: -4.2,
        drag: 0.8,
        life: this.r(0.75, 1.0),
        w0,
        h0,
        w1: w0 * 0.85,
        h1: h0 * 0.85,
        rot: this.r(0, Math.PI * 2),
        spin: this.r(-7, 7),
        a: hdr(rgb(0xdcc4ff), 1.3),
        b: COL.violetShard,
        c: COL.violetDeep,
        erodeStart: 0.72,
        erodeMax: 1.15,
        attack: 0.18,
        delay: this.r(0, 0.08),
      });
    }
    const petalCols: RGB[] = [
      COL.pinkHot,
      hdr(PAL.pinkLight, 1.25),
      PAL.cream,
      PAL.goldLight,
      COL.mintHot,
      PAL.violetLight,
    ];
    for (let i = 0; i < 18; i++) {
      const a = (i / 18) * Math.PI * 2 + this.r(-0.25, 0.25);
      const dir3 = this.screenVec(a, this.r(1.8, 3.2) * scale);
      const w0 = this.r(0.2, 0.34) * scale;
      const pc = petalCols[i % petalCols.length];
      this.c.particles.spawn({
        shape: SHAPE_PETAL,
        x: x + dir3[0] * 0.38,
        y: cy + dir3[1] * 0.38 + this.r(-0.15, 0.35),
        z: z + dir3[2] * 0.38,
        vx: dir3[0],
        vy: dir3[1] * 0.6 + this.r(1.0, 2.2),
        vz: dir3[2],
        ay: -1.5,
        drag: 1.5,
        life: this.r(0.95, 1.45),
        w0,
        h0: w0 * 1.12,
        w1: w0,
        h1: w0 * 1.12,
        rot: this.r(0, Math.PI * 2),
        spin: this.r(-4, 4),
        a: hdr(mixRGB(pc, [1, 1, 1], 0.2), 1.25),
        b: hdr(pc, 1.15),
        c: hdr(mixRGB(pc, PAL.ink, 0.35), 1.0),
        erodeStart: 0.78,
        attack: 0.26,
        sway: 1.7,
        delay: this.r(0, 0.1),
      });
    }
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + this.r(-0.3, 0.3);
      const off = this.screenOffset(a, this.r(1.0, 2.0) * scale);
      const w0 = this.r(0.17, 0.27) * scale;
      this.c.particles.spawn({
        shape: SHAPE_HEART,
        x: x + off[0],
        y: cy + off[1] + this.r(-0.2, 0.3),
        z: z + off[2],
        vx: Math.cos(a) * this.r(0.8, 1.6),
        vy: this.r(1.3, 2.3),
        vz: Math.sin(a) * this.r(0.8, 1.6),
        drag: 0.7,
        life: this.r(0.95, 1.35),
        w0,
        h0: w0 * 1.08,
        w1: w0 * 1.12,
        h1: w0 * 1.2,
        rot: this.r(-0.3, 0.3),
        spin: this.r(-1, 1),
        a: hdr(rgb(0xffd6ec), 1.28),
        b: COL.pinkHot,
        c: COL.pinkDeep,
        erodeStart: 0.76,
        erodeMax: 1.15,
        attack: 0.24,
        sway: 1.4,
        delay: this.r(0, 0.12),
      });
    }
    this.spark(x, cy, z, 0, 0, 0, 0.34 * scale, 0.22, COL.fireHot, COL.goldHot, COL.pinkHot, {
      drag: 0,
      w1: 0.9 * scale,
      h0: 0.34 * scale,
      h1: 0.9 * scale,
      erodeStart: 0.45,
      attack: 0.12,
    });
    for (let i = 0; i < 10; i++) {
      const a = this.r(0, Math.PI * 2);
      const d = this.r(0.4, 1.75) * scale;
      this.spark(
        x + Math.sin(a) * d,
        cy + this.r(-0.4, 0.9),
        z + Math.cos(a) * d,
        0,
        this.r(0.3, 1.1),
        0,
        this.r(0.08, 0.15) * scale,
        this.r(0.5, 0.9),
        COL.goldHot,
        COL.pinkHot,
        PAL.violetLight,
        { drag: 1.1, erodeStart: 0.4, delay: this.r(0.02, 0.16) }
      );
    }
  }

  private scaleDist(d: number, scale: number): number {
    return d * scale;
  }

  purify(x: number, y: number, z: number, radius: number): void {
    const cy = y + 1.1;
    const k = Math.min(2.0, Math.max(0.75, radius / 3.3));
    this.c.decals.spawnRune(x, z, radius * 0.9, 0x7df2c8, 1, 1.7);
    // Warm golden wave.
    this.shock(x, z, 0.5, radius * 1.06, 0.28, 0xffd98a, 0.8);
    this.ringBillboard(
      x,
      cy,
      z,
      0.6,
      radius * 0.95,
      COL.goldHot,
      hdr(rgb(0xffc45c), 1.22),
      hdr(rgb(0xe08a2a), 1.05),
      0.58,
      0.36,
      { thin: 0.2 }
    );
    this.ringBillboard(x, cy, z, 0.4, radius * 0.72, COL.pinkHot, COL.pink, PAL.violetLight, 0.72, 0.42, {
      thin: 0.24,
    });
    this.ringBillboard(x, cy, z, 0.3, radius * 0.5, COL.mintHot, COL.mint, COL.tealDeep, 0.86, 0.45, { thin: 0.2 });
    // Violet shards crack off and fall away.
    const a0 = this.r(0, Math.PI * 2);
    const shardN = 12;
    for (let i = 0; i < shardN; i++) {
      const a = a0 + (i / shardN) * Math.PI * 2 + this.r(-0.2, 0.2);
      const dir3 = this.screenVec(a, 1);
      const dist = radius * this.r(0.28, 0.46);
      const spd = this.r(2.0, 3.6) * k;
      const w0 = this.r(0.15, 0.25) * k;
      const h0 = this.r(0.32, 0.48) * k;
      this.c.particles.spawn({
        shape: SHAPE_SHARD,
        x: x + dir3[0] * dist,
        y: cy + dir3[1] * dist + this.r(-0.3, 0.35),
        z: z + dir3[2] * dist,
        vx: dir3[0] * spd,
        vy: dir3[1] * spd + this.r(1.2, 2.8),
        vz: dir3[2] * spd,
        ay: -5.0,
        drag: 0.7,
        life: this.r(0.75, 1.05),
        w0,
        h0,
        w1: w0 * 0.82,
        h1: h0 * 0.82,
        rot: this.r(0, Math.PI * 2),
        spin: this.r(-7, 7),
        a: hdr(rgb(0xd8c0ff), 1.28),
        b: COL.violetShard,
        c: COL.violetDeep,
        erodeStart: 0.68,
        erodeMax: 1.15,
        attack: 0.18,
        delay: this.r(0, 0.1),
      });
    }
    // Petals + small hearts drift upward in a ring.
    const petalCols: RGB[] = [
      COL.pinkHot,
      hdr(PAL.pinkLight, 1.25),
      PAL.cream,
      PAL.goldLight,
      COL.mintHot,
      PAL.violetLight,
    ];
    const petalN = 28;
    for (let i = 0; i < petalN; i++) {
      const a = a0 + (i / petalN) * Math.PI * 2 + this.r(-0.25, 0.25);
      const dir3 = this.screenVec(a, this.r(2.2, 4.2) * k);
      const w0 = this.r(0.26, 0.44) * k;
      const pc = petalCols[i % petalCols.length];
      this.c.particles.spawn({
        shape: SHAPE_PETAL,
        x: x + dir3[0] * 0.4,
        y: cy + dir3[1] * 0.4 + this.r(-0.3, 0.3),
        z: z + dir3[2] * 0.4,
        vx: dir3[0],
        vy: dir3[1] * 0.65 + this.r(1.0, 2.3),
        vz: dir3[2],
        ay: -1.15,
        drag: 1.15,
        life: this.r(1.1, 1.65),
        w0,
        h0: w0 * 1.12,
        w1: w0 * 1.05,
        h1: w0 * 1.2,
        rot: this.r(0, Math.PI * 2),
        spin: this.r(-4.5, 4.5),
        a: hdr(mixRGB(pc, [1, 1, 1], 0.22), 1.28),
        b: hdr(pc, 1.16),
        c: hdr(mixRGB(pc, PAL.ink, 0.32), 1.0),
        erodeStart: 0.78,
        attack: 0.28,
        sway: 1.5,
        delay: this.r(0, 0.2),
      });
    }
    for (let i = 0; i < 8; i++) {
      const a = a0 + (i / 8) * Math.PI * 2 + this.r(-0.25, 0.25);
      const off = this.screenOffset(a, this.r(1.8, 3.4) * k);
      const w0 = this.r(0.2, 0.32) * k;
      this.c.particles.spawn({
        shape: SHAPE_HEART,
        x: x + off[0],
        y: cy + off[1] + this.r(-0.2, 0.35),
        z: z + off[2],
        vx: Math.cos(a) * this.r(0.6, 1.4),
        vy: this.r(1.2, 2.1),
        vz: Math.sin(a) * this.r(0.6, 1.4),
        drag: 0.6,
        life: this.r(1.0, 1.4),
        w0,
        h0: w0 * 1.08,
        w1: w0 * 1.12,
        h1: w0 * 1.2,
        rot: this.r(-0.3, 0.3),
        spin: this.r(-0.9, 0.9),
        a: hdr(rgb(0xffe0d0), 1.24),
        b: COL.pinkHot,
        c: COL.pinkDeep,
        erodeStart: 0.78,
        erodeMax: 1.15,
        attack: 0.25,
        sway: 1.3,
        delay: this.r(0, 0.2),
      });
    }
    // A few soft warm-cream puffs on the outer ring, shrinking.
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + 0.7;
      const d = radius * this.r(0.72, 0.9);
      const w0 = this.r(0.42, 0.62) * k;
      this.softPuff(
        x + Math.sin(a) * d,
        y + this.r(0.35, 0.8),
        z + Math.cos(a) * d,
        Math.sin(a) * 0.6,
        0.6,
        Math.cos(a) * 0.6,
        w0,
        this.r(0.8, 1.05),
        hdr(rgb(0xfff7e6), 1.04),
        rgb(0xffe9c4),
        rgb(0xd9b48c),
        {
          end: 0.55,
          drag: 1.2,
          delay: this.r(0, 0.15),
        }
      );
    }
    // Golden sparkles rising.
    for (let i = 0; i < 12; i++) {
      const a = this.r(0, Math.PI * 2);
      const d = this.r(0.5, radius * 0.85);
      this.spark(
        x + Math.sin(a) * d,
        y + this.r(0.3, 2.1) * Math.min(1.5, k),
        z + Math.cos(a) * d,
        0,
        this.r(0.4, 1.3),
        0,
        this.r(0.09, 0.17) * Math.min(1.5, k),
        this.r(0.6, 1.0),
        COL.goldHot,
        COL.goldHot,
        hdr(PAL.rainbow[i % PAL.rainbow.length], 1.25),
        { drag: 0.8, erodeStart: 0.4, delay: this.r(0.02, 0.28) }
      );
    }
    this.spark(x, cy, z, 0, 0, 0, 0.4 * k, 0.26, COL.fireHot, COL.goldHot, COL.mintHot, {
      drag: 0,
      w1: 1.05 * k,
      h0: 0.4 * k,
      h1: 1.05 * k,
      erodeStart: 0.45,
      attack: 0.14,
    });
  }

  swapIn(x: number, y: number, z: number, radius: number, color: number | undefined): void {
    const hex = color ?? ELEMENT_COLOR.light;
    const base = rgb(hex);
    const bright = mixRGB(base, [1, 1, 1], 0.35);
    const groundY = y - 0.55;
    // Column of vertical element-coloured light ribbons for 0.35 s.
    const offsets: [number, number][] = [
      [-0.3, 0.05],
      [0.05, -0.28],
      [0.29, 0.12],
      [-0.08, 0.3],
      [0.0, 0.0],
    ];
    for (let i = 0; i < offsets.length; i++) {
      const [ox, oz] = offsets[i];
      const a = new THREE.Vector3(x + ox, groundY, z + oz);
      const b = new THREE.Vector3(x + ox * 0.62, y + (i === 4 ? 2.95 : 2.35), z + oz * 0.62);
      this.c.ribbons.spawnBeam(
        () => a,
        () => b,
        i === 4 ? bright : base,
        0.35,
        i === 4 ? 0.14 : 0.1
      );
    }
    for (let i = 0; i < 7; i++) {
      const ox = this.r(-0.34, 0.34);
      const oz = this.r(-0.34, 0.32);
      this.streak(
        x + ox,
        y + this.r(0.5, 1.4),
        z + oz,
        0,
        this.r(1.8, 3.0),
        0,
        this.r(2.1, 3.2),
        0.095,
        Math.PI * 0.5,
        0.35,
        COL.white,
        mixRGB(base, [1, 1, 1], 0.3),
        hdr(base, 1.15),
        { drag: 1.1, erodeStart: 0.42, attack: 0.14 }
      );
    }
    // Element motif stamped on the ground.
    this.c.decals.spawnMotif(x, z, radius * 1.42, hex, this.motifForColor(color), 0.64, 0.35);
    // Instant thin ground ring.
    this.shock(x, z, radius * 0.35, radius * 1.15, 0.14, hex, 0.38);
    // Ring of leaves kicked outward.
    const n = 11;
    const a0 = this.r(0, Math.PI * 2);
    for (let i = 0; i < n; i++) {
      const a = a0 + (i / n) * Math.PI * 2 + this.r(-0.18, 0.18);
      const d = radius * this.r(0.62, 0.95);
      const leafCa = i % 2 === 0 ? mixRGB(COL.leafLight, [1, 1, 1], 0.4) : mixRGB(COL.leafLight, bright, 0.55);
      const leafCb = i % 2 === 0 ? mixRGB(COL.leaf, bright, 0.45) : mixRGB(COL.teal, COL.leaf, 0.4);
      this.c.particles.spawn({
        shape: SHAPE_LEAF,
        x: x + Math.sin(a) * d,
        y: groundY + this.r(0.45, 0.95),
        z: z + Math.cos(a) * d,
        vx: Math.sin(a) * this.r(1.4, 2.4),
        vy: this.r(1.5, 2.9),
        vz: Math.cos(a) * this.r(1.4, 2.4),
        ay: -2.8,
        drag: 1.1,
        life: this.r(0.72, 1.0),
        w0: this.r(0.2, 0.29),
        h0: this.r(0.32, 0.44),
        w1: 0.25,
        h1: 0.37,
        rot: a + this.r(-0.4, 0.4),
        spin: this.r(-6, 6),
        a: hdr(leafCa, 1.14),
        b: leafCb,
        c: rgb(0x2f8f6b),
        erodeStart: 0.78,
        attack: 0.2,
        sway: 2.0,
      });
    }
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + this.r(-0.3, 0.3);
      const off = this.screenOffset(a, radius * this.r(0.55, 0.95));
      this.spark(
        x + off[0],
        y + off[1] + 0.4,
        z + off[2],
        0,
        this.r(0.4, 1.2),
        0,
        this.r(0.09, 0.15),
        this.r(0.35, 0.55),
        COL.white,
        COL.goldHot,
        hdr(base, 1.15),
        { drag: 1.4, erodeStart: 0.36, delay: this.r(0, 0.05) }
      );
    }
    this.spark(x, y + 0.45, z, 0, 0, 0, 0.3, 0.2, COL.white, COL.goldHot, hdr(base, 1.2), {
      drag: 0,
      w1: 0.8,
      h0: 0.3,
      h1: 0.8,
      erodeStart: 0.45,
      attack: 0.12,
    });
  }

  bloomPetals(x: number, y: number, z: number, radius: number): void {
    const cols: RGB[] = [COL.pinkHot, hdr(PAL.pinkLight, 1.25), PAL.cream];
    const n = 11;
    const a0 = this.r(0, Math.PI * 2);
    for (let i = 0; i < n; i++) {
      const a = a0 + (i / n) * Math.PI * 2 + this.r(-0.2, 0.2);
      const d = radius * this.r(0.6, 0.9);
      const pc = cols[i % cols.length]!;
      const w0 = this.r(0.2, 0.32);
      const out = this.r(0.8, 1.6);
      this.c.particles.spawn({
        shape: SHAPE_PETAL,
        x: x + Math.sin(a) * d,
        y: y + this.r(-0.2, 0.4),
        z: z + Math.cos(a) * d,
        vx: Math.sin(a) * out + Math.cos(a) * 0.9,
        vy: this.r(0.6, 1.3),
        vz: Math.cos(a) * out - Math.sin(a) * 0.9,
        ay: -1.8,
        drag: 0.9,
        life: this.r(0.7, 1.05),
        w0,
        h0: w0 * 1.12,
        w1: w0 * 0.8,
        h1: w0 * 0.9,
        rot: this.r(0, Math.PI * 2),
        spin: this.r(-3.5, 3.5),
        a: hdr(mixRGB(pc, [1, 1, 1], 0.22), 1.26),
        b: hdr(pc, 1.14),
        c: hdr(mixRGB(pc, PAL.ink, 0.28), 1.0),
        erodeStart: 0.6,
        erodeMax: 1.15,
        attack: 0.15,
        sway: 1.4,
        swayFreq: this.r(1.6, 3.0),
        delay: this.r(0, 0.12),
      });
    }
  }

  petals(x: number, y: number, z: number, radius: number, duration: number): void {
    const cols: RGB[] = [COL.pinkHot, hdr(PAL.pinkLight, 1.25), PAL.cream, PAL.violetLight, PAL.goldLight];
    const n = 36;
    for (let i = 0; i < n; i++) {
      const a = this.r(0, Math.PI * 2);
      const d = Math.sqrt(this.r(0.05, 1)) * radius;
      const pc = cols[i % cols.length];
      const w0 = this.r(0.3, 0.54);
      const tang = a + Math.PI * 0.5;
      const spd = this.r(0.9, 2.0);
      this.c.particles.spawn({
        shape: SHAPE_PETAL,
        x: x + Math.sin(a) * d,
        y: y + this.r(0.35, 3.8),
        z: z + Math.cos(a) * d,
        vx: Math.sin(tang) * spd - Math.sin(a) * 0.2,
        vy: this.r(-0.15, 0.45),
        vz: Math.cos(tang) * spd - Math.cos(a) * 0.2,
        ay: -0.45,
        drag: 0.45,
        life: duration * this.r(0.7, 1.05),
        w0,
        h0: w0 * 1.12,
        w1: w0,
        h1: w0 * 1.12,
        rot: this.r(0, Math.PI * 2),
        spin: this.r(-3.5, 3.5),
        a: hdr(mixRGB(pc, [1, 1, 1], 0.22), 1.26),
        b: hdr(pc, 1.14),
        c: hdr(mixRGB(pc, PAL.ink, 0.28), 1.0),
        erodeStart: 0.82,
        erodeMax: 1.15,
        attack: 0.25,
        sway: 2.2,
        swayFreq: this.r(1.6, 3.0),
        delay: this.r(0, 0.35),
      });
    }
    for (let i = 0; i < 10; i++) {
      const a = this.r(0, Math.PI * 2);
      const d = Math.sqrt(this.r(0, 1)) * radius * 0.9;
      this.spark(
        x + Math.sin(a) * d,
        y + this.r(0.4, 3.2),
        z + Math.cos(a) * d,
        0,
        this.r(0.1, 0.5),
        0,
        this.r(0.08, 0.15),
        this.r(0.7, 1.25),
        COL.goldHot,
        COL.pinkHot,
        PAL.violetLight,
        { drag: 0.4, erodeStart: 0.4, delay: this.r(0, 0.4) }
      );
    }
  }

  levelUp(x: number, y: number, z: number, scale: number): void {
    const cy = y + 0.95 * scale;
    this.c.decals.spawnRune(x, z, 2.15 * scale, 0xffd15c, 3, 1.45);
    this.shock(x, z, 0.4, 2.9 * scale, 0.2, 0xffc23d, 0.56);
    this.ringBillboard(
      x,
      cy,
      z,
      0.45 * scale,
      2.35 * scale,
      COL.goldHot,
      hdr(rgb(0xffb13b), 1.2),
      hdr(rgb(0xd87a12), 1.0),
      0.42,
      0.4,
      { thin: 0.28 }
    );
    this.ringBillboard(
      x,
      cy + 0.4 * scale,
      z,
      0.32 * scale,
      1.65 * scale,
      COL.mintHot,
      COL.goldHot,
      COL.gold,
      0.56,
      0.42,
      { thin: 0.22 }
    );
    this.ringBillboard(
      x,
      cy + 0.85 * scale,
      z,
      0.25 * scale,
      1.2 * scale,
      COL.pinkHot,
      COL.goldHot,
      hdr(rgb(0xd87a12), 1.0),
      0.68,
      0.45,
      { thin: 0.2 }
    );
    for (let i = 0; i < 15; i++) {
      const a = (i / 15) * Math.PI * 2 + this.r(-0.2, 0.2);
      const d = this.r(0.5, 1.9) * scale;
      this.spark(
        x + Math.sin(a) * d,
        y + this.r(0.2, 0.9),
        z + Math.cos(a) * d,
        0,
        this.r(1.5, 3.2),
        0,
        this.r(0.11, 0.2) * scale,
        this.r(0.7, 1.15),
        COL.fireHot,
        COL.goldHot,
        COL.gold,
        { drag: 0.5, erodeStart: 0.48, delay: this.r(0, 0.2), w1: 0.28 * scale }
      );
    }
    for (let i = 0; i < 11; i++) {
      const off = this.screenOffset(this.r(-0.5, 0.5) + Math.PI * 0.5, this.r(0.2, 1.0) * scale);
      this.streak(
        x + off[0],
        y + this.r(0.3, 0.7),
        z + off[2],
        0,
        this.r(1.8, 3.0),
        0,
        this.r(1.8, 2.9) * scale,
        0.1 * scale,
        Math.PI * 0.5 + this.r(-0.18, 0.18),
        this.r(0.58, 0.92),
        COL.fireHot,
        COL.goldHot,
        hdr(rgb(0xff9a2e), 1.15),
        { drag: 0.6, erodeStart: 0.45, delay: this.r(0, 0.18) }
      );
    }
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2 + 0.5;
      const d = 1.4 * scale;
      this.softPuff(
        x + Math.sin(a) * d,
        y + this.r(0.3, 0.7),
        z + Math.cos(a) * d,
        0,
        this.r(0.6, 1.0),
        0,
        this.r(0.3, 0.44) * scale,
        this.r(0.55, 0.8),
        hdr(rgb(0xfff2cc), 1.04),
        rgb(0xffd48a),
        rgb(0xd9a06a),
        { end: 0.45, erodeStart: 0.6, delay: this.r(0, 0.12) }
      );
    }
    this.spark(x, cy, z, 0, 0, 0, 0.5 * scale, 0.3, COL.fireHot, COL.goldHot, COL.gold, {
      drag: 0,
      w1: 1.3 * scale,
      h0: 0.5 * scale,
      h1: 1.3 * scale,
      erodeStart: 0.44,
      spin: 1.2,
      attack: 0.12,
    });
  }

  summon(x: number, y: number, z: number, scale: number, color?: number, radius?: number): void {
    if (radius !== undefined) scale *= Math.min(2.2, Math.max(0.55, radius / 3.2));
    const base = color !== undefined ? rgb(color) : rgb(0x9a6cff);
    const hex = color ?? 0x9a6cff;
    this.c.decals.spawnRune(x, z, 2.05 * scale, hex, 2, 1.0);
    this.shock(x, z, 0.35, 2.5 * scale, 0.2, hex, 0.48);
    this.ringBillboard(
      x,
      y + 0.9 * scale,
      z,
      0.4 * scale,
      2.1 * scale,
      hdr(mixRGB(base, [1, 1, 1], 0.35), 1.2),
      hdr(base, 1.2),
      COL.violetDeep,
      0.38,
      0.4,
      { thin: 0.26 }
    );
    const n = 6;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + this.r(-0.25, 0.25);
      const d = scale * this.r(0.8, 1.15);
      const w0 = this.r(0.32, 0.46) * scale;
      this.softPuff(
        x + Math.sin(a) * d,
        y + this.r(0.25, 0.65),
        z + Math.cos(a) * d,
        Math.sin(a) * 0.6,
        this.r(0.7, 1.3),
        Math.cos(a) * 0.6,
        w0,
        this.r(0.55, 0.78),
        hdr(mixRGB(base, [1, 1, 1], 0.3), 1.12),
        mixRGB(base, PAL.ink, 0.3),
        COL.violetDeep,
        {
          end: 0.5,
          drag: 1.6,
          delay: this.r(0, 0.08),
        }
      );
    }
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2 + this.r(-0.25, 0.25);
      const d = scale * this.r(0.6, 1.0);
      const px = x + Math.sin(a) * d;
      const pz = z + Math.cos(a) * d;
      this.streak(
        px,
        y + this.r(0.15, 0.5),
        pz,
        Math.sin(a) * 0.5,
        this.r(1.8, 3.2),
        Math.cos(a) * 0.5,
        this.r(0.6, 1.0) * scale,
        0.075 * scale,
        Math.PI * 0.5 + this.r(-0.2, 0.2),
        this.r(0.45, 0.72),
        hdr(mixRGB(base, [1, 1, 1], 0.4), 1.22),
        hdr(base, 1.2),
        COL.violetDeep,
        { drag: 1.2, erodeStart: 0.42, delay: this.r(0, 0.1) }
      );
    }
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + this.r(-0.3, 0.3);
      const d = scale * this.r(0.6, 1.2);
      this.spark(
        x + Math.sin(a) * d,
        y + this.r(0.2, 1.2) * scale,
        z + Math.cos(a) * d,
        0,
        this.r(0.5, 1.5),
        0,
        this.r(0.09, 0.15),
        this.r(0.42, 0.68),
        hdr(mixRGB(base, [1, 1, 1], 0.45), 1.2),
        hdr(base, 1.18),
        COL.blight,
        { drag: 1.4, erodeStart: 0.42, delay: this.r(0.02, 0.12) }
      );
    }
    this.spark(
      x,
      y + 0.6 * scale,
      z,
      0,
      0,
      0,
      0.3 * scale,
      0.18,
      hdr(mixRGB(base, [1, 1, 1], 0.5), 1.2),
      hdr(base, 1.2),
      COL.violetDeep,
      { drag: 0, w1: 0.75 * scale, h0: 0.3 * scale, h1: 0.75 * scale, erodeStart: 0.45, attack: 0.12 }
    );
  }

  crystalLight(x: number, y: number, z: number, radius: number, color: number | undefined): void {
    const reach = Math.min(10, Math.max(1.5, radius));
    const k = Math.min(1.3, Math.max(0.55, reach / 6));
    const base = color !== undefined ? rgb(color) : rgb(0x3fe9d4);
    const ice = mixRGB(base, [0.86, 0.98, 1], 0.55);
    const soft = hdr(base, 1.16);
    const hot = hdr(ice, 1.3);
    const groundCol = color ?? 0x5ff5e4;
    // A wide, thin wake pulse across the floor plus a close halo around the cluster.
    const waveR = Math.min(6.2, 1.4 + reach * 0.5);
    this.shock(x, z, 0.3, waveR, 0.14, groundCol, 0.66);
    this.ringBillboard(x, y + 0.2, z, 0.35 * k, 2.45 * k, COL.white, hot, soft, 0.48, 0.42, { thin: 0.22 });
    // Faceted shards and motes lift off the crystal as it wakes.
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2 + this.r(-0.28, 0.28);
      const d = this.r(0.28, 0.95) * k;
      const spd = this.r(0.9, 2.0) * k;
      this.c.particles.spawn({
        shape: SHAPE_SHARD,
        x: x + Math.sin(a) * d,
        y: y + this.r(0.1, 1.25),
        z: z + Math.cos(a) * d,
        vx: Math.sin(a) * spd,
        vy: this.r(1.5, 3.3),
        vz: Math.cos(a) * spd,
        drag: 1.5,
        ay: -1.4,
        life: this.r(0.55, 0.92),
        w0: this.r(0.11, 0.2) * k,
        h0: this.r(0.2, 0.34) * k,
        w1: 0.09 * k,
        h1: 0.17 * k,
        rot: this.r(0, Math.PI * 2),
        spin: this.r(-5, 5),
        a: hdr(rgb(0xe8fffb), 1.3),
        b: hot,
        c: hdr(mixRGB(base, PAL.ink, 0.3), 1.0),
        erodeStart: 0.62,
        erodeMax: 1.2,
        attack: 0.18,
        delay: this.r(0, 0.08),
      });
    }
    for (let i = 0; i < 12; i++) {
      const a = this.r(0, Math.PI * 2);
      const d = this.r(0.25, 1.9) * k;
      this.spark(
        x + Math.sin(a) * d,
        y + this.r(0.25, 1.9),
        z + Math.cos(a) * d,
        0,
        this.r(0.5, 1.5),
        0,
        this.r(0.07, 0.13) * k,
        this.r(0.55, 0.95),
        COL.white,
        hot,
        soft,
        { drag: 0.9, erodeStart: 0.42, delay: this.r(0, 0.18) }
      );
    }
    this.spark(x, y + 0.85, z, 0, 0, 0, 0.4 * k, 0.26, COL.white, hot, soft, {
      drag: 0,
      w1: 1.1 * k,
      h0: 0.4 * k,
      h1: 1.1 * k,
      erodeStart: 0.45,
      attack: 0.12,
    });
  }

  /** One bold floor ring and one around the cluster, both short: it plays on top of a reaction. */
  chargeMotes(x: number, y: number, z: number, color: number): void {
    const base = rgb(color);
    const life = 0.34;
    for (let i = 0; i < 2; i++) {
      const a = this.r(0, Math.PI * 2);
      const dist = this.r(1.1, 1.6);
      const dx = Math.sin(a) * dist;
      const dy = this.r(-0.3, 0.9);
      const dz = Math.cos(a) * dist;
      const v = -0.9 / life;
      this.spark(
        x + dx,
        y + dy,
        z + dz,
        dx * v,
        dy * v,
        dz * v,
        0.26,
        life,
        COL.white,
        hdr(mixRGB(base, [1, 1, 1], 0.2), 1.3),
        hdr(base, 1.2),
        { drag: 0, w1: 0.1, h1: 0.1, erodeStart: 0.75, attack: 0.3 }
      );
    }
  }

  chargeReady(x: number, y: number, z: number, color: number): void {
    const base = rgb(color);
    const hot = hdr(mixRGB(base, [1, 1, 1], 0.25), 1.4);
    this.ringBillboard(x, y, z, 0.5, 1.5, COL.white, hot, hdr(base, 1.2), 0.3, 0.35, { thin: 0.22 });
    this.spark(x, y + 0.9, z, 0, 0, 0, 0.5, 0.34, COL.white, hot, hdr(base, 1.1), {
      drag: 0,
      w1: 1.3,
      h1: 1.3,
      erodeStart: 0.35,
      attack: 0.1,
    });
  }

  crystalEcho(x: number, y: number, z: number, color: number): void {
    const base = rgb(color);
    this.shock(x, z, 0.5, 3.4, 0.24, color, 0.42);
    this.ringBillboard(
      x,
      y + 0.5,
      z,
      0.5,
      2.3,
      COL.white,
      hdr(mixRGB(base, [1, 1, 1], 0.12), 1.3),
      hdr(base, 1.2),
      0.45,
      0.4,
      {
        thin: 0.26,
      }
    );
    this.spark(x, y + 0.7, z, 0, 0, 0, 0.42, 0.5, COL.white, hdr(mixRGB(base, [1, 1, 1], 0.12), 1.3), hdr(base, 1.1), {
      drag: 0,
      w1: 1.15,
      h0: 0.5,
      h1: 1.15,
      erodeStart: 0.4,
      attack: 0.12,
    });
  }

  resonance(x: number, y: number, z: number, radius: number): void {
    const R = Math.max(1.5, radius);
    const width = Math.max(0.26, R * 0.052);
    // Two floor rings sweep the whole terrace: a broad mint band and a bright thin crest.
    this.shock(x, z, 0.6, R, width, 0x5ff0e2, 0.98);
    this.shock(x, z, 0.4, R * 0.97, Math.max(0.1, width * 0.42), 0xc8fff4, 0.82);
    this.ringBillboard(
      x,
      y + 0.35,
      z,
      0.5,
      Math.min(4.5, R * 0.72),
      COL.white,
      COL.mintHot,
      hdr(PAL.violetLight, 1.06),
      0.66,
      0.42,
      { thin: 0.14 }
    );
    this.spark(x, y + 0.8, z, 0, 0, 0, 0.65, 0.34, COL.white, COL.mintHot, hdr(PAL.violetLight, 1.12), {
      drag: 0,
      w1: 2.4,
      h0: 0.65,
      h1: 2.4,
      erodeStart: 0.42,
      attack: 0.1,
    });
    const shardN = 22;
    for (let i = 0; i < shardN; i++) {
      const a = (i / shardN) * Math.PI * 2 + this.r(-0.16, 0.16);
      const d = R * this.r(0.16, 0.62);
      const spd = this.r(3.0, 5.4);
      const w0 = this.r(0.14, 0.24);
      this.c.particles.spawn({
        shape: SHAPE_SHARD,
        x: x + Math.sin(a) * d,
        y: y + this.r(0.15, 0.85),
        z: z + Math.cos(a) * d,
        vx: Math.sin(a) * spd,
        vy: this.r(1.5, 3.4),
        vz: Math.cos(a) * spd,
        drag: 1.4,
        ay: -1.1,
        life: this.r(0.62, 0.98),
        w0,
        h0: w0 * 1.65,
        w1: w0 * 0.8,
        h1: w0 * 1.3,
        rot: a,
        spin: this.r(-4, 4),
        a: hdr(rgb(0xeafffb), 1.32),
        b: i % 3 === 0 ? hdr(PAL.violetLight, 1.24) : COL.mintHot,
        c: COL.tealDeep,
        erodeStart: 0.66,
        erodeMax: 1.2,
        attack: 0.18,
        delay: this.r(0, 0.1),
      });
    }
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2 + this.r(-0.25, 0.25);
      const d = R * this.r(0.25, 0.9);
      this.spark(
        x + Math.sin(a) * d,
        y + this.r(0.3, 1.9),
        z + Math.cos(a) * d,
        0,
        this.r(0.6, 1.6),
        0,
        this.r(0.09, 0.16),
        this.r(0.6, 1.05),
        COL.white,
        COL.mintHot,
        hdr(PAL.violetLight, 1.1),
        { drag: 0.8, erodeStart: 0.42, delay: this.r(0.02, 0.26) }
      );
    }
  }

  rockfall(x: number, y: number, z: number, radius: number): void {
    const R = Math.max(1.1, radius);
    const k = Math.min(1.18, Math.max(0.55, R / 2.2));
    this.shock(x, z, R * 0.24, R * 1.06, 0.2, 0xb8b2dd, 0.46);
    this.ringBillboard(x, y + 0.24, z, R * 0.3, R * 0.86, COL.cream, rgb(0xb9b2dc), rgb(0x625c92), 0.38, 0.44, {
      thin: 0.2,
    });
    const a0 = this.r(0, Math.PI * 2);
    const dustN = 7;
    for (let i = 0; i < dustN; i++) {
      const a = a0 + (i / dustN) * Math.PI * 2 + this.r(-0.24, 0.24);
      const d = R * this.r(0.5, 0.88);
      this.softPuff(
        x + Math.sin(a) * d,
        y + this.r(0.12, 0.32),
        z + Math.cos(a) * d,
        Math.sin(a) * this.r(0.9, 1.8),
        this.r(0.5, 1.15),
        Math.cos(a) * this.r(0.9, 1.8),
        this.r(0.34, 0.52) * k,
        this.r(0.4, 0.58),
        hdr(rgb(0xf2edff), 1.04),
        rgb(0xa9a3cf),
        rgb(0x6a6498),
        { end: 0.55, drag: 2.2, delay: this.r(0, 0.04) }
      );
    }
    const rockN = 13;
    for (let i = 0; i < rockN; i++) {
      const a = a0 + (i / rockN) * Math.PI * 2 + this.r(-0.22, 0.22);
      const d = R * this.r(0.14, 0.46);
      const w0 = this.r(0.16, 0.31) * k;
      const shade = i % 3;
      this.c.particles.spawn({
        shape: SHAPE_ROCK,
        x: x + Math.sin(a) * d,
        y: y + this.r(0.12, 0.32),
        z: z + Math.cos(a) * d,
        vx: Math.sin(a) * this.r(2.2, 5.2) * k,
        vy: this.r(4.2, 7.4) * k,
        vz: Math.cos(a) * this.r(2.2, 5.2) * k,
        ay: -15.5,
        drag: 0.16,
        life: this.r(0.55, 0.86),
        w0,
        h0: w0 * 0.84,
        w1: w0 * 0.96,
        h1: w0 * 0.8,
        rot: this.r(0, Math.PI * 2),
        spin: this.r(-7, 7),
        a: shade === 0 ? rgb(0xcac5ea) : rgb(0x9e98c8),
        b: shade === 0 ? rgb(0x8a84b6) : rgb(0x7772a4),
        c: rgb(0x4a4478),
        erodeStart: 0.82,
        erodeMax: 1.1,
        attack: 0.16,
        delay: this.r(0, 0.04),
      });
    }
    for (let i = 0; i < 10; i++) {
      const a = this.r(0, Math.PI * 2);
      const d = R * this.r(0.2, 0.75);
      this.spark(
        x + Math.sin(a) * d,
        y + this.r(0.2, 0.55),
        z + Math.cos(a) * d,
        Math.sin(a) * this.r(1.4, 3.0),
        this.r(2.0, 4.2),
        Math.cos(a) * this.r(1.4, 3.0),
        this.r(0.06, 0.11),
        this.r(0.3, 0.5),
        hdr(rgb(0xf5f0ff), 1.15),
        rgb(0xb4aed6),
        rgb(0x6a6498),
        { drag: 1.8, ay: -11, erodeStart: 0.5 }
      );
    }
  }

  private flake(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    w0: number,
    life: number,
    ca: RGB,
    cb: RGB,
    cc: RGB,
    opts: { drag?: number; ay?: number; spin?: number; w1?: number; delay?: number; erodeStart?: number } = {}
  ): void {
    const w1 = opts.w1 ?? w0 * 1.25;
    this.c.particles.spawn({
      shape: SHAPE_FLAKE,
      x,
      y,
      z,
      vx,
      vy,
      vz,
      ay: opts.ay ?? 0,
      drag: opts.drag ?? 2.0,
      life,
      w0,
      h0: w0,
      w1,
      h1: w1,
      rot: this.r(0, Math.PI * 2),
      spin: opts.spin ?? this.r(-2.6, 2.6),
      a: ca,
      b: cb,
      c: cc,
      erodeStart: opts.erodeStart ?? 0.48,
      erodeMax: 1.15,
      attack: 0.18,
      delay: opts.delay ?? 0,
    });
  }

  snowPuff(x: number, y: number, z: number, radius: number): void {
    const R = Math.max(0.7, radius);
    const k = Math.min(1.35, Math.max(0.55, R / 1.8));
    const pn = Math.min(9, 4 + Math.round(R));
    for (let i = 0; i < pn; i++) {
      const a = (i / pn) * Math.PI * 2 + this.r(-0.35, 0.35);
      const d = R * this.r(0.16, 0.62);
      this.softPuff(
        x + Math.sin(a) * d,
        y + this.r(0.08, 0.3) * k,
        z + Math.cos(a) * d,
        Math.sin(a) * this.r(0.5, 1.5) * k,
        this.r(0.45, 1.15) * k,
        Math.cos(a) * this.r(0.5, 1.5) * k,
        this.r(0.3, 0.5) * k,
        this.r(0.42, 0.68),
        COL.frostWhite,
        COL.frostMist,
        COL.frostMistDeep,
        { end: 0.56, drag: 2.3, delay: this.r(0, 0.04), sway: this.r(0.2, 0.6) }
      );
    }
    const fn = Math.min(6, 2 + Math.round(R * 1.5));
    for (let i = 0; i < fn; i++) {
      const a = this.r(0, Math.PI * 2);
      const d = R * this.r(0.1, 0.6);
      this.flake(
        x + Math.sin(a) * d,
        y + this.r(0.18, 0.55) * k,
        z + Math.cos(a) * d,
        Math.sin(a) * this.r(0.5, 1.6),
        this.r(0.7, 1.9) * k,
        Math.cos(a) * this.r(0.5, 1.6),
        this.r(0.07, 0.13) * k,
        this.r(0.4, 0.72),
        COL.frostWhite,
        COL.frostCyan,
        COL.frostBlue,
        { drag: 1.7, ay: -1.6, delay: this.r(0, 0.06) }
      );
    }
  }

  freeze(x: number, y: number, z: number, radius: number): void {
    const R = Math.max(1.0, radius);
    const k = Math.min(1.4, Math.max(0.75, R / 1.4));
    this.ringBillboard(x, y, z, R * 0.22, R * 0.92, COL.frostWhite, COL.frostCyan, COL.frostBlue, 0.32, 0.42, {
      thin: 0.22,
    });
    this.flake(x, y + 0.08, z, 0, 0.25, 0, 0.72 * k, 0.32, COL.frostWhite, COL.frostCyan, COL.frostBlue, {
      drag: 0.5,
      w1: 1.38 * k,
      spin: 0.7,
      erodeStart: 0.36,
      ay: 0.2,
    });
    const shards = 12;
    for (let i = 0; i < shards; i++) {
      const a = (i / shards) * Math.PI * 2 + this.r(-0.22, 0.22);
      const sp = this.r(2.4, 5.0) * k;
      const w0 = this.r(0.12, 0.23) * k;
      this.c.particles.spawn({
        shape: SHAPE_SHARD,
        x: x + Math.sin(a) * R * 0.28,
        y: y + this.r(-0.2, 0.4) * k,
        z: z + Math.cos(a) * R * 0.28,
        vx: Math.sin(a) * sp,
        vy: this.r(0.5, 3.0),
        vz: Math.cos(a) * sp,
        ay: -6.5,
        drag: 1.7,
        life: this.r(0.38, 0.62),
        w0,
        h0: w0 * 1.45,
        w1: w0 * 0.82,
        h1: w0 * 1.2,
        rot: this.r(0, Math.PI * 2),
        spin: this.r(-5, 5),
        a: COL.frostWhite,
        b: COL.frostCyan,
        c: COL.frostBlue,
        erodeStart: 0.62,
        erodeMax: 1.15,
        attack: 0.16,
      });
    }
    for (let i = 0; i < 9; i++) {
      const a = this.r(0, Math.PI * 2);
      const r0 = R * this.r(0.25, 0.8);
      this.flake(
        x + Math.sin(a) * r0,
        y + this.r(-0.25, 0.55) * k,
        z + Math.cos(a) * r0,
        Math.sin(a) * this.r(0.5, 1.8),
        this.r(0.5, 1.9),
        Math.cos(a) * this.r(0.5, 1.8),
        this.r(0.08, 0.15) * k,
        this.r(0.38, 0.66),
        COL.frostWhite,
        COL.frostCyan,
        COL.frostBlue,
        { drag: 2.0, ay: -1.0, delay: this.r(0, 0.05) }
      );
    }
    for (let i = 0; i < 3; i++) {
      const a = this.r(0, Math.PI * 2);
      const d = R * this.r(0.2, 0.55);
      this.softPuff(
        x + Math.sin(a) * d,
        y + this.r(-0.1, 0.3),
        z + Math.cos(a) * d,
        Math.sin(a) * 0.5,
        0.5 + this.r(0, 0.4),
        Math.cos(a) * 0.5,
        0.34 * k,
        this.r(0.42, 0.6),
        COL.frostWhite,
        COL.frostMist,
        COL.frostMistDeep,
        { end: 0.55, drag: 2.4 }
      );
    }
  }

  iceShatter(x: number, y: number, z: number, radius: number): void {
    const R = Math.max(1.1, radius);
    const k = Math.min(1.35, Math.max(0.65, R / 1.75));
    const chunks = 12;
    for (let i = 0; i < chunks; i++) {
      const a = (i / chunks) * Math.PI * 2 + this.r(-0.24, 0.24);
      const sp = this.r(2.2, 5.4) * k;
      const w0 = this.r(0.2, 0.38) * k;
      const pale = i % 2 === 0;
      this.c.particles.spawn({
        shape: SHAPE_CHUNK,
        x: x + Math.sin(a) * R * 0.22,
        y: y + this.r(0.1, 0.45),
        z: z + Math.cos(a) * R * 0.22,
        vx: Math.sin(a) * sp,
        vy: this.r(4.0, 7.8) * Math.sqrt(k),
        vz: Math.cos(a) * sp,
        ay: -15.5,
        drag: 0.12,
        life: this.r(0.62, 0.98),
        w0,
        h0: w0 * (0.85 + (i % 3) * 0.1),
        w1: w0 * 0.94,
        h1: w0 * 0.84,
        rot: this.r(0, Math.PI * 2),
        spin: this.r(-6.5, 6.5),
        a: COL.frostWhite,
        b: pale ? COL.frostCyan : rgb(0x7cc9f4),
        c: pale ? COL.frostBlue : COL.frostDeep,
        erodeStart: 0.78,
        erodeMax: 1.1,
        attack: 0.14,
        delay: this.r(0, 0.03),
      });
    }
    for (let i = 0; i < 14; i++) {
      const a = this.r(0, Math.PI * 2);
      const d = R * this.r(0.15, 0.85);
      this.flake(
        x + Math.sin(a) * d,
        y + this.r(0.25, 0.95),
        z + Math.cos(a) * d,
        Math.sin(a) * this.r(1.0, 3.0),
        this.r(1.8, 4.6),
        Math.cos(a) * this.r(1.0, 3.0),
        this.r(0.09, 0.18) * k,
        this.r(0.45, 0.9),
        COL.frostWhite,
        COL.frostCyan,
        COL.frostBlue,
        { drag: 1.4, ay: -6.5, delay: this.r(0, 0.06), erodeStart: 0.55 }
      );
    }
    for (let i = 0; i < 5; i++) {
      const a = this.r(0, Math.PI * 2);
      const d = R * this.r(0.2, 0.7);
      this.softPuff(
        x + Math.sin(a) * d,
        y + this.r(0.05, 0.35),
        z + Math.cos(a) * d,
        Math.sin(a) * this.r(0.6, 1.6),
        this.r(0.7, 1.6),
        Math.cos(a) * this.r(0.6, 1.6),
        this.r(0.32, 0.52) * k,
        this.r(0.45, 0.72),
        COL.frostWhite,
        COL.frostMist,
        COL.frostMistDeep,
        { end: 0.55, drag: 2.2, delay: this.r(0, 0.05) }
      );
    }
    for (let i = 0; i < 6; i++) {
      const a = this.r(0, Math.PI * 2);
      const d = R * this.r(0.1, 0.6);
      this.spark(
        x + Math.sin(a) * d,
        y + this.r(0.2, 0.6),
        z + Math.cos(a) * d,
        Math.sin(a) * this.r(1.2, 2.8),
        this.r(2.4, 5.0),
        Math.cos(a) * this.r(1.2, 2.8),
        this.r(0.06, 0.12),
        this.r(0.35, 0.62),
        COL.frostWhite,
        COL.frostCyan,
        COL.frostBlue,
        { drag: 1.4, ay: -11, erodeStart: 0.45 }
      );
    }
  }

  glassBurst(x: number, y: number, z: number, radius: number): void {
    // Splinters skim out to the edge of the blast, so its reach can be read from them.
    const count = 20;
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + this.r(-0.12, 0.12);
      const life = this.r(0.34, 0.46);
      const speed = (radius * this.r(0.72, 0.98)) / life;
      const size = this.r(0.16, 0.26);
      const dx = Math.sin(a);
      const dz = Math.cos(a);
      this.c.particles.spawn({
        shape: SHAPE_SHARD,
        x: x + dx * 0.3,
        y: y + this.r(0.15, 0.4),
        z: z + dz * 0.3,
        vx: dx * speed,
        vy: this.r(1.4, 2.8),
        vz: dz * speed,
        ay: -9,
        life,
        w0: size * 0.75,
        h0: size * 2.6,
        w1: size * 0.5,
        h1: size * 1.7,
        rot: Math.atan2(-dz * 0.72, dx) - Math.PI / 2,
        aligned: true,
        a: COL.frostWhite,
        b: COL.frostCyan,
        c: COL.frostBlue,
        erodeStart: 0.74,
        erodeMax: 1.15,
        attack: 0.1,
      });
    }
    for (let i = 0; i < 12; i++) {
      const a = this.r(0, Math.PI * 2);
      const d = this.r(0.2, 1.2);
      const w = this.r(0.16, 0.3);
      this.c.particles.spawn({
        shape: SHAPE_CHUNK,
        x: x + Math.sin(a) * d,
        y: y + this.r(0.1, 0.4),
        z: z + Math.cos(a) * d,
        vx: Math.sin(a) * this.r(1.5, 4),
        vy: this.r(4.5, 7.5),
        vz: Math.cos(a) * this.r(1.5, 4),
        ay: -16,
        life: this.r(0.55, 0.85),
        w0: w,
        h0: w,
        w1: w * 0.85,
        h1: w * 0.85,
        rot: this.r(0, Math.PI * 2),
        spin: this.r(-7, 7),
        a: COL.frostWhite,
        b: COL.frostCyan,
        c: COL.frostBlue,
        erodeStart: 0.76,
        erodeMax: 1.1,
        attack: 0.12,
      });
    }
  }

  /** Ends at (x, y, z): a volley from the broken glass, then a crack of light and splinters on the body. */
  glassShard(x: number, y: number, z: number, dir: number, distance: number): void {
    const dx = Math.sin(dir);
    const dz = Math.cos(dir);
    const flight = 0.1 + Math.min(8, distance) * 0.026;
    const rot = Math.atan2(-dz * 0.72, dx);
    const speed = distance / flight;
    for (let i = 0; i < 3; i++) {
      const side = (i - 1) * 0.34;
      const delay = i * 0.028;
      const size = i === 1 ? 0.34 : 0.26;
      const sx = x - dx * distance + dz * side;
      const sz = z - dz * distance - dx * side;
      const vx = dx * speed - (dz * side) / flight;
      const vz = dz * speed + (dx * side) / flight;
      const drop = 14;
      const vy = 0.5 / flight + (drop * flight) / 2;
      this.c.particles.spawn({
        shape: SHAPE_SHARD,
        x: sx,
        y: y - 0.5,
        z: sz,
        vx,
        vy,
        vz,
        ay: -drop,
        life: flight,
        w0: size,
        h0: size * 3.4,
        w1: size,
        h1: size * 3.1,
        rot: rot - Math.PI / 2,
        aligned: true,
        a: COL.white,
        b: COL.frostWhite,
        c: COL.frostCyan,
        erodeStart: 0.96,
        erodeMax: 1.0,
        attack: 0.04,
        delay,
      });
      const tail = Math.min(2.6, 0.8 + distance * 0.32);
      this.c.particles.spawn({
        shape: SHAPE_RAY,
        x: sx - dx * tail * 0.4,
        y: y - 0.5,
        z: sz - dz * tail * 0.4,
        vx,
        vy,
        vz,
        ay: -drop,
        life: flight,
        w0: tail,
        h0: 0.2,
        w1: tail,
        h1: 0.12,
        rot,
        aligned: true,
        a: COL.white,
        b: COL.frostWhite,
        c: COL.frostCyan,
        erodeStart: 0.8,
        erodeMax: 1.0,
        attack: 0.05,
        delay,
      });
    }
    this.c.particles.spawn({
      shape: SHAPE_STAR,
      x,
      y,
      z,
      life: 0.16,
      w0: 0.5,
      h0: 0.5,
      w1: 1.0,
      h1: 1.0,
      rot: this.r(0, 1),
      a: COL.white,
      b: COL.frostWhite,
      c: COL.frostCyan,
      erodeStart: 0.4,
      erodeMax: 1.2,
      attack: 0.05,
      delay: flight,
    });
    for (let i = 0; i < 9; i++) {
      const a = dir + this.r(-1.3, 1.3);
      const w = this.r(0.1, 0.2);
      this.c.particles.spawn({
        shape: SHAPE_SHARD,
        x,
        y,
        z,
        vx: Math.sin(a) * this.r(2, 5),
        vy: this.r(1.5, 5),
        vz: Math.cos(a) * this.r(2, 5),
        ay: -13,
        drag: 0.6,
        life: this.r(0.36, 0.6),
        w0: w,
        h0: w * 1.9,
        w1: w * 0.7,
        h1: w * 1.3,
        rot: this.r(0, Math.PI * 2),
        spin: this.r(-9, 9),
        a: COL.frostWhite,
        b: COL.frostCyan,
        c: COL.frostBlue,
        erodeStart: 0.6,
        erodeMax: 1.15,
        attack: 0.08,
        delay: flight,
      });
    }
  }

  projectileBurst(element: Element, x: number, y: number, z: number, radius: number): void {
    const k = Math.max(0.55, radius * 2.2);
    if (element === 'fire') {
      this.ringBillboard(x, y, z, 0.15, 1.0 * k, COL.fireHot, COL.fireMid, COL.fireOut, 0.22, 0.4, { thin: 0.3 });
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2 + this.r(-0.3, 0.3);
        this.c.particles.spawn({
          shape: SHAPE_ROUND_FLAME,
          x: x + Math.sin(a) * 0.3 * k,
          y: y - 0.25 * k + 0.5 * 0.3 * k,
          z: z + Math.cos(a) * 0.3 * k,
          vx: Math.sin(a) * 0.7,
          vy: this.r(0.8, 1.8),
          vz: Math.cos(a) * 0.7,
          drag: 1.5,
          life: this.r(0.26, 0.4),
          w0: 0.2 * k,
          h0: 0.3 * k,
          w1: 0.14 * k,
          h1: 0.24 * k,
          a: COL.fireHot,
          b: COL.fireMid,
          c: COL.fireOut,
          erodeStart: 0.48,
          attack: 0.18,
        });
      }
      for (let i = 0; i < 5; i++) {
        const a = this.r(0, Math.PI * 2);
        this.spark(
          x,
          y,
          z,
          Math.sin(a) * 2.4,
          this.r(0.8, 2.2),
          Math.cos(a) * 2.4,
          this.r(0.07, 0.12),
          0.3,
          COL.fireHot,
          COL.fireMid,
          COL.fireOut,
          { drag: 3 }
        );
      }
    } else if (element === 'water') {
      this.ringBillboard(x, y, z, 0.15, 0.95 * k, COL.waterFoam, COL.waterLight, COL.waterDeep, 0.24, 0.4, {
        thin: 0.28,
      });
      for (let i = 0; i < 7; i++) {
        const a = (i / 7) * Math.PI * 2 + this.r(-0.2, 0.2);
        this.c.particles.spawn({
          shape: SHAPE_DROP,
          x,
          y,
          z,
          vx: Math.sin(a) * this.r(1.2, 2.4),
          vy: this.r(1.6, 3.0),
          vz: Math.cos(a) * this.r(1.2, 2.4),
          ay: -9,
          life: this.r(0.38, 0.55),
          w0: 0.13 * k,
          h0: 0.2 * k,
          a: COL.waterFoam,
          b: COL.waterLight,
          c: COL.waterDeep,
          erodeStart: 0.8,
        });
      }
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2;
        this.softPuff(
          x + Math.sin(a) * 0.32 * k,
          y,
          z + Math.cos(a) * 0.32 * k,
          Math.sin(a) * 0.5,
          0.3,
          Math.cos(a) * 0.5,
          0.16 * k,
          0.3,
          hdr(rgb(0xd0f2ff), 1.05),
          rgb(0x68c4e8),
          rgb(0x3b8fc0),
          { end: 0.45, erodeStart: 0.6 }
        );
      }
    } else if (element === 'light') {
      this.ringBillboard(x, y, z, 0.15, 0.9 * k, COL.goldHot, COL.gold, hdr(rgb(0xd07a12), 1.0), 0.24, 0.4, {
        thin: 0.26,
      });
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2 + this.r(-0.2, 0.2);
        this.c.particles.spawn({
          shape: SHAPE_SHARD,
          x: x + Math.sin(a) * 0.15 * k,
          y,
          z: z + Math.cos(a) * 0.15 * k,
          vx: Math.sin(a) * this.r(2.0, 3.2),
          vy: this.r(0.9, 2.2),
          vz: Math.cos(a) * this.r(2.0, 3.2),
          drag: 2.2,
          life: this.r(0.34, 0.5),
          w0: 0.13 * k,
          h0: 0.24 * k,
          rot: a,
          spin: this.r(-4, 4),
          a: hdr(rgb(0xfff0c0), 1.35),
          b: COL.goldHot,
          c: COL.gold,
          erodeStart: 0.55,
        });
      }
      this.spark(x, y, z, 0, 0, 0, 0.2 * k, 0.2, COL.fireHot, COL.goldHot, COL.gold, {
        drag: 0,
        w1: 0.55 * k,
        erodeStart: 0.45,
      });
    } else if (element === 'wind') {
      this.ringBillboard(x, y, z, 0.15, 0.9 * k, COL.windLight, hdr(PAL.wind, 1.25), COL.windDeep, 0.22, 0.4, {
        thin: 0.26,
      });
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI * 2 + this.r(-0.2, 0.2);
        this.c.particles.spawn({
          shape: SHAPE_CRESCENT,
          x: x + Math.sin(a) * 0.2 * k,
          y: y + this.r(-0.15, 0.2) * k,
          z: z + Math.cos(a) * 0.2 * k,
          vx: Math.sin(a) * 1.5,
          vy: this.r(0.1, 0.8),
          vz: Math.cos(a) * 1.5,
          drag: 2,
          life: 0.32,
          w0: 0.2 * k,
          h0: 0.23 * k,
          w1: 0.3 * k,
          h1: 0.34 * k,
          rot: a,
          spin: 6,
          a: COL.windLight,
          b: hdr(PAL.wind, 1.25),
          c: COL.windDeep,
          erodeStart: 0.45,
        });
      }
      for (let i = 0; i < 4; i++) {
        const a = this.r(0, Math.PI * 2);
        this.streak(
          x,
          y,
          z,
          Math.sin(a) * 2.2,
          this.r(-0.4, 1.1),
          Math.cos(a) * 2.2,
          0.42 * k,
          0.06,
          a,
          0.26,
          COL.windLight,
          hdr(PAL.wind, 1.25),
          COL.windDeep,
          { drag: 3.5 }
        );
      }
    } else {
      this.ringBillboard(x, y, z, 0.15, 0.85 * k, COL.leafLight, COL.goldHot, hdr(rgb(0xa07a54), 1.0), 0.24, 0.4, {
        thin: 0.26,
      });
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2 + this.r(-0.25, 0.25);
        this.c.particles.spawn({
          shape: SHAPE_ROCK,
          x: x + Math.sin(a) * 0.16 * k,
          y,
          z: z + Math.cos(a) * 0.16 * k,
          vx: Math.sin(a) * this.r(1.2, 2.2),
          vy: this.r(1.8, 3.2),
          vz: Math.cos(a) * this.r(1.2, 2.2),
          ay: -11,
          life: this.r(0.4, 0.58),
          w0: this.r(0.12, 0.18) * k,
          h0: 0.14 * k,
          rot: this.r(0, 6),
          spin: this.r(-4, 4),
          a: COL.leafLight,
          b: i % 2 === 0 ? COL.rock : COL.dirt,
          c: COL.rockDark,
          erodeStart: 0.8,
        });
      }
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI * 2;
        this.softPuff(
          x + Math.sin(a) * 0.3 * k,
          y,
          z + Math.cos(a) * 0.3 * k,
          Math.sin(a) * 0.5,
          0.4,
          Math.cos(a) * 0.5,
          0.16 * k,
          0.32,
          hdr(PAL.cream, 1.0),
          rgb(0xc7ad8a),
          rgb(0x977e66),
          { end: 0.42, erodeStart: 0.6 }
        );
      }
    }
  }
}
