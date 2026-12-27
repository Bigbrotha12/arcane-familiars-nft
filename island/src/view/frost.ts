import * as THREE from 'three';
import type { Game } from '../game/sim.ts';
import type { BossState, EnemyState, HeroState } from '../game/entities.ts';
import type { BlockKind, BlockState, BlockView, SighView } from '../game/frost/shared.ts';
import { RULE_TUNING } from '../game/frost/tuning-rule.ts';
import { BLIZZARD } from '../game/second/tuning.ts';
import { QUEEN_TUNING } from '../game/frost/tuning-enemies.ts';
import { manualAimFrame, nextHitHeavy } from '../game/frost/blocks.ts';
import { FROST_BRIDGES, FROST_ECHO, FROST_ISLET_DEFS, FROST_SNOWMAN, FROST_WALL } from '../world/frost/layout.ts';
import { mulberry32 } from '../game/util.ts';
import { PLAYABLES } from '../game/tuning.ts';
import { EmberPuffField, EmberRingPool } from '../vfx/ember.ts';
import {
  ColorWriter,
  TAU,
  clamp,
  createPropMaterial,
  disposeRoot,
  hash01,
  makeInstanced,
  smoothstep,
  type StageViews,
  type ViewDeps,
} from './common.ts';
import { createFrostBlizzard } from './frost-blizzard.ts';
import type { BlizzardRuleLike } from './frost-blizzard.ts';
import { MoteField } from './particles.ts';

export type { StageViews } from './common.ts';

const MAX_BLOCKS = 22;
const MAX_SENT = 8;
const MAX_CHUNKS = 120;
const MAX_MARKS = 96;
const MAX_GLOWS = 24;
const MAX_SHADOWS = 8;
const TRAIL_COUNT = 8;
const TRAIL_MAX_PTS = 28;
const TRAIL_FADE = 2.0;
const MAX_STREAKS = 96;
const MAX_ARROWS = 5;
const SENTINEL_SCALE = 0.7;
const MAX_GUIDES = MAX_SENT + 6;
const SPOT_RADIUS = 0.86;
const SPOT_STAND_DIST = 0.95;

interface CurioLike {
  kind: 'fishingHole' | 'woolTent' | null;
  x: number;
  z: number;
  islet: number;
  progress?: number;
  used?: boolean;
}

interface WinterSpotLike {
  x: number;
  z: number;
  r: number;
}

interface WinterLike {
  t: number;
  dur: number;
  phase: number;
  spots: WinterSpotLike[];
}

interface QueenLike extends BossState {
  crown?: number;
  eyes01?: number;
  staff01?: number;
  winter?: WinterLike;
}

interface LaunchSpot {
  x: number;
  z: number;
  id: number;
}

interface FrostRuleLike {
  blocks?: readonly BlockView[];
  launchSpots?: readonly LaunchSpot[];
  sigh?: SighView;
  wall?: { state: 'whole' | 'broken'; t: number };
  snowman?: { present: boolean; x: number; z: number; radius: number; respawnT: number };
  curio?: CurioLike;
}

interface GameLike {
  rule?: FrostRuleLike | null;
  boss?: QueenLike | null;
  enemies?: readonly EnemyState[];
  heroes?: readonly HeroState[];
  boons?: { has?: (id: string) => boolean };
  islet?: number;
  mode?: string;
  arenaCenterX?: number;
  arenaCenterZ?: number;
  arenaRadius?: number;
  activeIndex?: number;
  time?: number;
  vfx?: { burst(name: string, pos: THREE.Vector3, opts?: Record<string, unknown>): void } | null;
}

const _v3a = new THREE.Vector3();
const _c = new THREE.Color();

function hasBoon(game: GameLike, id: string): boolean {
  return !!game.boons && typeof game.boons.has === 'function' && game.boons.has(id);
}

// --- ice geometry builder (flat-shaded, faceted, with per-vertex bevel weight) ---

type V3 = [number, number, number];

class IceGeo {
  readonly pos: number[] = [];
  readonly nrm: number[] = [];
  readonly facet: number[] = [];
  readonly bevel: number[] = [];

  tri(a: V3, b: V3, c: V3, ref: V3, facet: number, ba = 0, bb = 0, bc = 0): void {
    const ux = b[0] - a[0];
    const uy = b[1] - a[1];
    const uz = b[2] - a[2];
    const vx = c[0] - a[0];
    const vy = c[1] - a[1];
    const vz = c[2] - a[2];
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const mx = (a[0] + b[0] + c[0]) / 3 - ref[0];
    const my = (a[1] + b[1] + c[1]) / 3 - ref[1];
    const mz = (a[2] + b[2] + c[2]) / 3 - ref[2];
    let p1 = b;
    let p2 = c;
    let b1 = bb;
    let b2 = bc;
    if (nx * mx + ny * my + nz * mz < 0) {
      nx = -nx;
      ny = -ny;
      nz = -nz;
      p1 = c;
      p2 = b;
      b1 = bc;
      b2 = bb;
    }
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l;
    ny /= l;
    nz /= l;
    this.pos.push(a[0], a[1], a[2], p1[0], p1[1], p1[2], p2[0], p2[1], p2[2]);
    for (let k = 0; k < 3; k++) this.nrm.push(nx, ny, nz);
    this.facet.push(facet, facet, facet);
    this.bevel.push(ba, b1, b2);
  }

  quad(a: V3, b: V3, c: V3, d: V3, ref: V3, f1: number, f2: number, ba = 0, bb = 0, bc = 0, bd = 0): void {
    this.tri(a, b, c, ref, f1, ba, bb, bc);
    this.tri(a, c, d, ref, f2, ba, bc, bd);
  }

  geometry(): THREE.BufferGeometry {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(this.nrm, 3));
    geo.setAttribute('aFacet', new THREE.Float32BufferAttribute(this.facet, 1));
    geo.setAttribute('aBevel', new THREE.Float32BufferAttribute(this.bevel, 1));
    return geo;
  }
}

function addFrustumY(
  g: IceGeo,
  cx: number,
  cz: number,
  y0: number,
  y1: number,
  r0: number,
  r1: number,
  sides: number,
  seed: number,
  bev0 = 0,
  bev1 = 0,
  jitter = 0
): void {
  const ring0: V3[] = [];
  const ring1: V3[] = [];
  for (let i = 0; i < sides; i++) {
    const a = (i / sides) * TAU;
    const j0 = 1 + (hash01(seed, i) - 0.5) * 2 * jitter;
    const j1 = 1 + (hash01(seed + 7, i) - 0.5) * 2 * jitter;
    ring0.push([cx + Math.cos(a) * r0 * j0, y0, cz + Math.sin(a) * r0 * j0]);
    ring1.push([cx + Math.cos(a + 0.05) * r1 * j1, y1, cz + Math.sin(a + 0.05) * r1 * j1]);
  }
  const ref: V3 = [cx, (y0 + y1) / 2, cz];
  for (let i = 0; i < sides; i++) {
    const i1 = (i + 1) % sides;
    const f = 0.84 + 0.3 * hash01(seed * 5 + i, 3);
    g.quad(ring0[i]!, ring0[i1]!, ring1[i1]!, ring1[i]!, ref, f, f * 0.95, bev0, bev0, bev1, bev1);
  }
  const topC: V3 = [cx, y1, cz];
  const botC: V3 = [cx, y0, cz];
  for (let i = 0; i < sides; i++) {
    const i1 = (i + 1) % sides;
    g.tri(ring1[i]!, ring1[i1]!, topC, ref, 0.9 + 0.16 * hash01(seed + 3, i), bev1, bev1, bev1 * 0.55);
    g.tri(ring0[i1]!, ring0[i]!, botC, ref, 0.76 + 0.12 * hash01(seed + 9, i), bev0, bev0, bev0);
  }
}

function addLimb(
  g: IceGeo,
  a: V3,
  b: V3,
  r0: number,
  r1: number,
  sides: number,
  seed: number,
  bevA = 0,
  bevB = 0
): void {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const dz = b[2] - a[2];
  const len = Math.hypot(dx, dy, dz) || 1;
  const ax: V3 = [dx / len, dy / len, dz / len];
  const refUp: V3 = Math.abs(ax[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  // u = normalize(cross(ax, refUp))
  let ux = ax[1] * refUp[2] - ax[2] * refUp[1];
  let uy = ax[2] * refUp[0] - ax[0] * refUp[2];
  let uz = ax[0] * refUp[1] - ax[1] * refUp[0];
  const ul = Math.hypot(ux, uy, uz) || 1;
  ux /= ul;
  uy /= ul;
  uz /= ul;
  const vx = ax[1] * uz - ax[2] * uy;
  const vy = ax[2] * ux - ax[0] * uz;
  const vz = ax[0] * uy - ax[1] * ux;
  const ring0: V3[] = [];
  const ring1: V3[] = [];
  for (let i = 0; i < sides; i++) {
    const ang = (i / sides) * TAU;
    const ca = Math.cos(ang);
    const sa = Math.sin(ang);
    const ox = ux * ca + vx * sa;
    const oy = uy * ca + vy * sa;
    const oz = uz * ca + vz * sa;
    ring0.push([a[0] + ox * r0, a[1] + oy * r0, a[2] + oz * r0]);
    ring1.push([b[0] + ox * r1, b[1] + oy * r1, b[2] + oz * r1]);
  }
  const mid: V3 = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
  for (let i = 0; i < sides; i++) {
    const i1 = (i + 1) % sides;
    const f = 0.84 + 0.28 * hash01(seed * 3 + i, 7);
    g.quad(ring0[i]!, ring0[i1]!, ring1[i1]!, ring1[i]!, mid, f, f * 0.96, bevA, bevA, bevB, bevB);
  }
  for (let i = 0; i < sides; i++) {
    const i1 = (i + 1) % sides;
    if (r1 > 0.02) g.tri(ring1[i]!, ring1[i1]!, b, mid, 0.92, bevB, bevB, bevB);
    if (r0 > 0.02) g.tri(ring0[i1]!, ring0[i]!, a, mid, 0.78, bevA, bevA, bevA);
  }
}

function addStarPrism(
  g: IceGeo,
  cx: number,
  cy: number,
  cz: number,
  rOut: number,
  rIn: number,
  points: number,
  thick: number,
  yaw: number,
  seed: number
): void {
  const n = points * 2;
  const top: V3[] = [];
  const bot: V3[] = [];
  for (let i = 0; i < n; i++) {
    const a = yaw + (i / n) * TAU;
    const r = i % 2 === 0 ? rOut : rIn;
    top.push([cx + Math.cos(a) * r, cy + thick / 2, cz + Math.sin(a) * r]);
    bot.push([cx + Math.cos(a) * r, cy - thick / 2, cz + Math.sin(a) * r]);
  }
  const ref: V3 = [cx, cy, cz];
  const ct: V3 = [cx, cy + thick / 2, cz];
  const cb: V3 = [cx, cy - thick / 2, cz];
  for (let i = 0; i < n; i++) {
    const i1 = (i + 1) % n;
    const f = 0.88 + 0.2 * hash01(seed + i, 11);
    g.tri(top[i]!, top[i1]!, ct, ref, f, 1, 1, 0.5);
    g.tri(bot[i1]!, bot[i]!, cb, ref, f * 0.8, 0, 0, 0.1);
    g.quad(bot[i]!, bot[i1]!, top[i1]!, top[i]!, ref, 0.82 + 0.22 * hash01(seed + i, 17), 0.88, 0, 0, 1, 1);
  }
}

function addExtrudedPoly(
  g: IceGeo,
  pts: readonly [number, number][],
  ox: number,
  oy: number,
  oz: number,
  u: V3,
  v: V3,
  w: V3,
  thick: number,
  seed: number
): void {
  const n = pts.length;
  const front: V3[] = [];
  const back: V3[] = [];
  for (let i = 0; i < n; i++) {
    const p = pts[i]!;
    const bx = ox + u[0] * p[0] + v[0] * p[1];
    const by = oy + u[1] * p[0] + v[1] * p[1];
    const bz = oz + u[2] * p[0] + v[2] * p[1];
    front.push([bx + w[0] * thick * 0.5, by + w[1] * thick * 0.5, bz + w[2] * thick * 0.5]);
    back.push([bx - w[0] * thick * 0.5, by - w[1] * thick * 0.5, bz - w[2] * thick * 0.5]);
  }
  const cf: V3 = [ox + w[0] * thick * 0.5, oy + w[1] * thick * 0.5, oz + w[2] * thick * 0.5];
  const cbm: V3 = [ox - w[0] * thick * 0.5, oy - w[1] * thick * 0.5, oz - w[2] * thick * 0.5];
  const ref: V3 = [ox, oy, oz];
  for (let i = 0; i < n; i++) {
    const i1 = (i + 1) % n;
    const f = 0.9 + 0.16 * hash01(seed + i, 23);
    g.tri(front[i]!, front[i1]!, cf, ref, f, 1, 1, 0.6);
    g.tri(back[i1]!, back[i]!, cbm, ref, f * 0.78, 0.05, 0.05, 0.1);
    g.quad(back[i]!, back[i1]!, front[i1]!, front[i]!, ref, 0.82 + 0.2 * hash01(seed + i, 29), 0.88, 0.05, 0.05, 1, 1);
  }
}

function buildBlockGeometry(): THREE.BufferGeometry {
  const g = new IceGeo();
  const sides = 10;
  const levels: { y: number; r: number; bev: number; jit: number }[] = [
    { y: 0.05, r: 0.7, bev: 0.02, jit: 0.05 },
    { y: 0.2, r: 0.99, bev: 0.14, jit: 0.05 },
    { y: 0.74, r: 0.95, bev: 0.2, jit: 0.045 },
    { y: 0.87, r: 0.79, bev: 1.0, jit: 0.02 },
  ];
  const rings: V3[][] = [];
  for (let k = 0; k < levels.length; k++) {
    const lv = levels[k]!;
    const ring: V3[] = [];
    for (let i = 0; i < sides; i++) {
      const a = (i / sides) * TAU + k * 0.08;
      const jr = 1 + (hash01(k * 31 + 7, i) - 0.5) * 2 * lv.jit;
      const jy = (hash01(k * 17 + 3, i + 5) - 0.5) * 0.03;
      ring.push([Math.cos(a) * lv.r * jr, lv.y + jy, Math.sin(a) * lv.r * jr]);
    }
    rings.push(ring);
  }
  const ref: V3 = [0, 0.45, 0];
  for (let k = 0; k < levels.length - 1; k++) {
    const lv0 = levels[k]!;
    const lv1 = levels[k + 1]!;
    const r0 = rings[k]!;
    const r1 = rings[k + 1]!;
    for (let i = 0; i < sides; i++) {
      const i1 = (i + 1) % sides;
      const f1 = 0.8 + 0.34 * hash01(k * 40 + i, 11);
      const f2 = 0.86 + 0.26 * hash01(k * 40 + i, 29);
      // split each side facet alternately so the block reads as cut ice
      if ((i + k) % 2 === 0) {
        g.tri(r0[i]!, r0[i1]!, r1[i1]!, ref, f1, lv0.bev, lv0.bev, lv1.bev);
        g.tri(r0[i]!, r1[i1]!, r1[i]!, ref, f2, lv0.bev, lv1.bev, lv1.bev);
      } else {
        g.tri(r0[i]!, r0[i1]!, r1[i]!, ref, f1, lv0.bev, lv0.bev, lv1.bev);
        g.tri(r0[i1]!, r1[i1]!, r1[i]!, ref, f2, lv0.bev, lv1.bev, lv1.bev);
      }
    }
  }
  const topRing = rings[levels.length - 1]!;
  const topC: V3 = [0, 0.935, 0];
  const botRing = rings[0]!;
  const botC: V3 = [0, 0.045, 0];
  for (let i = 0; i < sides; i++) {
    const i1 = (i + 1) % sides;
    g.tri(topRing[i]!, topRing[i1]!, topC, ref, 0.94 + 0.12 * hash01(i, 41), 1, 1, 0.38);
    g.tri(botRing[i1]!, botRing[i]!, botC, ref, 0.78, 0.02, 0.02, 0.02);
  }
  return g.geometry();
}

function buildChunkGeometry(): THREE.BufferGeometry {
  const g = new IceGeo();
  const top: V3 = [0.06, 0.8, -0.03];
  const bot: V3 = [-0.05, -0.78, 0.04];
  const upper: V3[] = [];
  const lower: V3[] = [];
  const n = 6;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU + 0.25;
    const a2 = a + 0.38;
    const ru = 0.72 + 0.18 * hash01(i, 5);
    const rl = 0.62 + 0.16 * hash01(i, 9);
    upper.push([Math.cos(a) * ru, 0.3 + 0.14 * (hash01(i, 17) - 0.5), Math.sin(a) * ru]);
    lower.push([Math.cos(a2) * rl, -0.17 - 0.12 * (hash01(i, 21) - 0.5), Math.sin(a2) * rl]);
  }
  const ref: V3 = [0, 0.05, 0];
  for (let i = 0; i < n; i++) {
    const i1 = (i + 1) % n;
    const f = 0.8 + 0.32 * hash01(i, 13);
    g.tri(upper[i]!, upper[i1]!, top, ref, f);
    g.tri(lower[i]!, lower[i1]!, upper[i1]!, ref, f * 0.92);
    g.tri(lower[i]!, upper[i1]!, upper[i]!, ref, f * 1.06);
    g.tri(lower[i1]!, lower[i]!, bot, ref, f * 0.86);
  }
  return g.geometry();
}

function buildSentinelGeometry(): THREE.BufferGeometry {
  const g = new IceGeo();
  // plinth and legs
  addFrustumY(g, 0, 0, 0.0, 0.16, 0.64, 0.54, 8, 11, 0.06, 0.25, 0.04);
  addLimb(g, [-0.17, 0.14, 0.02], [-0.15, 0.98, 0], 0.15, 0.125, 6, 21);
  addLimb(g, [0.17, 0.14, 0.02], [0.15, 0.98, 0], 0.15, 0.125, 6, 22);
  // slim waist and chest
  addFrustumY(g, 0, 0, 0.92, 1.16, 0.27, 0.22, 7, 31);
  addFrustumY(g, 0, 0, 1.12, 1.58, 0.23, 0.38, 7, 32, 0, 0.12);
  // shoulder crystals
  addFrustumY(g, -0.4, 0, 1.42, 1.6, 0.18, 0.09, 6, 33, 0, 1);
  addFrustumY(g, 0.4, 0, 1.42, 1.6, 0.18, 0.09, 6, 34, 0, 1);
  // neck and helm
  addFrustumY(g, 0, 0, 1.55, 1.76, 0.12, 0.1, 6, 35);
  addFrustumY(g, 0, 0.02, 1.7, 1.98, 0.2, 0.15, 6, 36, 0, 0.7);
  // star-shaped head
  addStarPrism(g, 0, 2.12, 0.02, 0.46, 0.2, 6, 0.11, 0.26, 37);
  // arms
  addLimb(g, [-0.4, 1.46, 0.02], [-0.52, 1.2, 0.12], 0.11, 0.09, 6, 41);
  addLimb(g, [-0.52, 1.2, 0.12], [-0.44, 1.1, 0.28], 0.09, 0.08, 6, 42);
  addLimb(g, [0.4, 1.46, 0.02], [0.5, 1.3, 0.12], 0.11, 0.09, 6, 43);
  addLimb(g, [0.5, 1.3, 0.12], [0.46, 1.2, 0.22], 0.09, 0.08, 6, 44);
  // shield
  {
    const w: V3 = [-0.34, 0.16, 0.93];
    const wl = Math.hypot(w[0], w[1], w[2]);
    w[0] /= wl;
    w[1] /= wl;
    w[2] /= wl;
    // u = normalize(cross(up, w))
    let ux = w[2];
    const uy = 0;
    let uz = -w[0];
    const ul = Math.hypot(ux, uy, uz) || 1;
    ux /= ul;
    uz /= ul;
    const vx = w[1] * uz - w[2] * uy;
    const vy = w[2] * ux - w[0] * uz;
    const vz = w[0] * uy - w[1] * ux;
    const u: V3 = [ux, uy, uz];
    const v: V3 = [vx, vy, vz];
    const shield: [number, number][] = [
      [0, 0.48],
      [0.28, 0.34],
      [0.35, 0.06],
      [0.23, -0.26],
      [0, -0.52],
      [-0.23, -0.26],
      [-0.35, 0.06],
      [-0.28, 0.34],
    ];
    addExtrudedPoly(g, shield, -0.5, 1.16, 0.3, u, v, w, 0.13, 61);
    const boss: [number, number][] = [
      [0, 0.17],
      [0.13, 0],
      [0, -0.17],
      [-0.13, 0],
    ];
    const bx = -0.5 + w[0] * 0.09;
    const by = 1.16 + w[1] * 0.09;
    const bz = 0.3 + w[2] * 0.09;
    addExtrudedPoly(g, boss, bx, by, bz, u, v, w, 0.06, 67);
  }
  // upright lance at the other hand
  addLimb(g, [0.52, 0.08, 0.22], [0.46, 2.14, 0.22], 0.05, 0.045, 6, 51);
  addLimb(g, [0.46, 2.14, 0.22], [0.45, 2.52, 0.22], 0.095, 0.01, 6, 52, 0, 1);
  addLimb(g, [0.4, 1.98, 0.22], [0.57, 1.98, 0.22], 0.05, 0.05, 6, 53, 0.4, 0.4);
  return g.geometry();
}

// --- ice shaders ---

const ICE_VERT = /* glsl */ `
attribute float aFacet;
attribute float aBevel;
attribute vec3 iPos;
attribute vec4 iState;
attribute vec4 iMisc;
attribute vec4 iSlide;
attribute vec4 iGlow;
uniform float uTime;
uniform float uHull;
uniform float uSent;
varying vec3 vNormalW;
varying vec3 vWorld;
varying vec3 vLocal;
varying float vFacet;
varying float vBevel;
varying vec4 vState;
varying vec4 vGlow;
vec3 rotAxis(vec3 v, vec3 axis, float a) {
  float c = cos(a);
  float s = sin(a);
  return v * c + cross(axis, v) * s + axis * dot(axis, v) * (1.0 - c);
}
void main() {
  float sxz = iMisc.x;
  float sy = iMisc.y;
  float yaw = iMisc.z + iSlide.w;
  float slideK = clamp(iMisc.w, 0.0, 1.0);
  vec3 p = position * vec3(sxz, sy, sxz);
  vec3 n = normal;
  float shake = iState.z;
  float tt = uTime * 57.0 + iState.w * 23.0;
  p.x += sin(tt) * 0.016 * shake * p.y;
  p.z += cos(tt * 1.13) * 0.016 * shake * p.y;
  float cs = cos(yaw);
  float sn = sin(yaw);
  p.xz = vec2(p.x * cs - p.z * sn, p.x * sn + p.z * cs);
  n.xz = vec2(n.x * cs - n.z * sn, n.x * sn + n.z * cs);
  if (slideK > 0.001) {
    vec3 dir = normalize(vec3(iSlide.x, 0.0, iSlide.y + 1e-5));
    vec3 axis = vec3(dir.z, 0.0, -dir.x);
    float ang = -iSlide.z * slideK;
    p = rotAxis(p, axis, ang);
    n = rotAxis(n, axis, ang);
  }
  float grow = max(0.01, iGlow.z);
  p *= grow;
  p.y -= (1.0 - min(grow, 1.0)) * 0.25;
  vec3 wp = p + iPos;
  if (uHull > 0.5) {
    wp += normalize(n) * (0.05 + 0.06 * sxz) * (1.0 + 0.12 * uSent);
  }
  vWorld = wp;
  vNormalW = n;
  vLocal = position;
  vFacet = aFacet;
  vBevel = aBevel;
  vState = iState;
  vGlow = iGlow;
  gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
}
`;

const ICE_HULL_FRAG = /* glsl */ `
precision highp float;
uniform float uSent;
varying vec3 vNormalW;
varying vec4 vState;
void main() {
  if (vState.x < 0.02) discard;
  vec3 N = normalize(vNormalW);
  vec3 col = mix(vec3(0.018, 0.10, 0.32), vec3(0.045, 0.25, 0.56), smoothstep(0.05, 0.85, N.y));
  col = mix(col, vec3(0.006, 0.018, 0.12), uSent);
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

const ICE_FRAG = /* glsl */ `
precision highp float;
uniform float uTime;
uniform float uSent;
varying vec3 vNormalW;
varying vec3 vWorld;
varying vec3 vLocal;
varying float vFacet;
varying float vBevel;
varying vec4 vState;
varying vec4 vGlow;

float h21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float segDist(vec2 p, vec2 a, vec2 b, float k) {
  if (k <= 0.001) return 9.0;
  vec2 pa = p - a;
  vec2 ba = (b - a) * k;
  float h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-4), 0.0, 1.0);
  return length(pa - ba * h);
}
void main() {
  float alpha = vState.x;
  if (alpha < 0.01) discard;
  vec3 N = normalize(vNormalW);
  vec3 V = normalize(cameraPosition - vWorld);
  vec3 L = normalize(vec3(-0.42, 0.78, 0.52));
  float ndl = dot(N, L);
  float facing = abs(dot(N, V));
  float fres = pow(max(0.0, 1.0 - facing), 2.2);

  vec3 pale = vec3(0.64, 0.88, 0.99);
  vec3 mid = vec3(0.26, 0.62, 0.92);
  vec3 deep = vec3(0.055, 0.26, 0.62);
  pale = mix(pale, vec3(0.2, 0.48, 0.86), uSent);
  mid = mix(mid, vec3(0.045, 0.2, 0.62), uSent);
  deep = mix(deep, vec3(0.012, 0.05, 0.3), uSent);
  vec3 col = mix(deep, mid, smoothstep(-0.55, 0.12, ndl));
  col = mix(col, pale, smoothstep(0.02, 0.78, ndl));
  col *= 0.84 + 0.28 * vFacet;

  // white bevel along the chamfered top edges
  float bev = smoothstep(0.32, 0.86, vBevel);
  col = mix(col, vec3(0.97, 1.0, 1.0), bev * (0.86 - 0.32 * uSent));

  // slow polish sheen sliding across the facets
  float sheen = pow(clamp(0.5 + 0.5 * sin(vLocal.y * 6.0 + vLocal.x * 2.4 + vLocal.z * 2.0 - uTime * 0.6), 0.0, 1.0), 6.0);
  col += vec3(0.16, 0.3, 0.36) * sheen * (0.35 + 0.65 * fres);

  // cracks spreading with every light hit
  float ck = clamp(vState.y, 0.0, 1.0);
  float crackLine = 0.0;
  if (ck > 0.004) {
    vec2 q = vec2(vLocal.x, vLocal.z * 0.92 + (vLocal.y - 0.42) * 0.58);
    float seed = vState.w * 13.7;
    float dmin = 9.0;
    for (int i = 0; i < 4; i++) {
      float fi = float(i);
      float grow = clamp((ck + 0.06 - fi * 0.17) / 0.56, 0.0, 1.0);
      if (grow > 0.001) {
        float ang = seed + fi * 1.57 + 0.35;
        vec2 dir = vec2(cos(ang), sin(ang));
        vec2 perp = vec2(-dir.y, dir.x);
        vec2 a = vec2(0.0, 0.0);
        vec2 b = dir * 0.36 + perp * 0.09 * sin(seed * 3.0 + fi * 2.1);
        vec2 c = b + dir * 0.47 - perp * 0.11 * cos(seed + fi * 1.7);
        float d1 = segDist(q, a, b, clamp(grow * 2.0, 0.0, 1.0));
        float d2 = segDist(q, b, c, clamp(grow * 2.0 - 1.0, 0.0, 1.0));
        float sideSign = mod(fi, 2.0) < 0.5 ? 1.0 : -1.0;
        vec2 f = b + dir * 0.15 + perp * 0.24 * sideSign;
        float d3 = segDist(q, b, f, clamp((grow - 0.32) * 2.2, 0.0, 1.0));
        dmin = min(dmin, min(min(d1, d2), d3));
      }
    }
    float halo = 1.0 - smoothstep(0.03, 0.095, dmin);
    float line = 1.0 - smoothstep(0.01, 0.034, dmin);
    float core = 1.0 - smoothstep(0.0, 0.017, dmin);
    crackLine = max(core, line * 0.8);
    col = mix(col, vec3(0.012, 0.11, 0.38), halo * 0.66);
    col = mix(col, vec3(0.84, 0.97, 1.0), line * 0.96);
    col = mix(col, vec3(1.0, 1.0, 1.0), core);
    col += vec3(0.2, 0.55, 0.85) * halo * 0.2;
  }

  // violet glow rising from the feet while sentinels are about to wake
  float outA = alpha * clamp(0.5 + 0.42 * uSent + fres * 0.3 + bev * 0.34 + crackLine * 0.3, 0.0, 0.94);
  float wake = clamp(vGlow.x, 0.0, 1.0);
  if (wake > 0.001) {
    float reach = 0.35 + 2.0 * wake;
    float band = 1.0 - smoothstep(reach * 0.45, reach, vLocal.y);
    float flick = 0.82 + 0.18 * sin(uTime * 9.0 + vGlow.y * 11.0);
    col = mix(col, vec3(0.62, 0.34, 1.0), clamp(band * wake * 1.45 * flick, 0.0, 0.95));
    col += vec3(0.58, 0.3, 1.0) * wake * band * flick * 0.85;
    outA = max(outA, clamp(band * wake * 0.92, 0.0, 1.0));
  }

  gl_FragColor = vec4(col, clamp(outA, 0.0, 0.96));
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

// --- chunk shader ---

const CHUNK_VERT = /* glsl */ `
attribute vec3 iPos;
attribute vec4 iAxis;
attribute vec4 iColor;
attribute vec4 iState;
attribute float aFacet;
varying vec3 vNormalW;
varying vec3 vWorld;
varying float vFacet;
varying vec4 vColor;
varying float vAlpha;
vec3 rotAxis(vec3 v, vec3 axis, float a) {
  float c = cos(a);
  float s = sin(a);
  return v * c + cross(axis, v) * s + axis * dot(axis, v) * (1.0 - c);
}
void main() {
  vec3 p = rotAxis(position * iState.y, iAxis.xyz, iState.x) + iPos;
  vec3 n = rotAxis(normal, iAxis.xyz, iState.x);
  vNormalW = n;
  vWorld = p;
  vFacet = aFacet;
  vColor = iColor;
  vAlpha = iState.z;
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}
`;

const CHUNK_FRAG = /* glsl */ `
precision highp float;
varying vec3 vNormalW;
varying vec3 vWorld;
varying float vFacet;
varying vec4 vColor;
varying float vAlpha;
void main() {
  if (vAlpha < 0.01) discard;
  vec3 N = normalize(vNormalW);
  vec3 V = normalize(cameraPosition - vWorld);
  float ndl = dot(N, normalize(vec3(-0.42, 0.78, 0.52)));
  float fres = pow(max(0.0, 1.0 - abs(dot(N, V))), 2.0);
  vec3 col = mix(vColor.rgb * 0.52, vColor.rgb, smoothstep(-0.5, 0.5, ndl));
  col = mix(col, vec3(0.92, 0.99, 1.0), smoothstep(0.18, 0.9, ndl) * 0.8 + fres * 0.42);
  col *= 0.82 + 0.3 * vFacet;
  gl_FragColor = vec4(col, vAlpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

// --- polished slide trail ---

const TRAIL_VERT = /* glsl */ `
attribute float aAcross;
attribute float aAlpha;
attribute float aAlong;
varying float vAcross;
varying float vAlpha;
varying float vAlong;
void main() {
  vAcross = aAcross;
  vAlpha = aAlpha;
  vAlong = aAlong;
  gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
}
`;

const TRAIL_FRAG = /* glsl */ `
precision highp float;
uniform float uTime;
varying float vAcross;
varying float vAlpha;
varying float vAlong;
void main() {
  float ac = abs(vAcross);
  float edge = 1.0 - smoothstep(0.72, 1.0, ac);
  float core = exp(-ac * ac * 2.6);
  float rim = exp(-pow(abs((ac - 0.78) * 7.0), 2.0));
  float sheen = pow(0.5 + 0.5 * sin(vAlong * 5.5 - uTime * 3.4 + ac * 2.2), 5.0);
  float grain = 0.86 + 0.14 * sin(vAlong * 21.0 + ac * 6.0);
  vec3 col = mix(vec3(0.42, 0.74, 0.96), vec3(0.82, 0.96, 1.0), core);
  col = mix(col, vec3(1.0, 1.0, 1.0), rim * 0.72 + sheen * 0.5);
  float a = vAlpha * edge * grain * (0.26 + 0.3 * core + 0.34 * rim + 0.42 * sheen);
  if (a < 0.006) discard;
  gl_FragColor = vec4(col, clamp(a, 0.0, 0.92));
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

class StreakTrails {
  readonly mesh: THREE.Mesh;
  private readonly geo: THREE.BufferGeometry;
  private readonly mat: THREE.ShaderMaterial;
  private readonly pos: Float32Array;
  private readonly across: Float32Array;
  private readonly alpha: Float32Array;
  private readonly along: Float32Array;
  private readonly posAttr: THREE.BufferAttribute;
  private readonly acrossAttr: THREE.BufferAttribute;
  private readonly alphaAttr: THREE.BufferAttribute;
  private readonly alongAttr: THREE.BufferAttribute;
  private readonly xs: Float32Array;
  private readonly zs: Float32Array;
  private readonly ts: Float32Array;
  private readonly head: Int32Array = new Int32Array(TRAIL_COUNT);
  private readonly count: Int32Array = new Int32Array(TRAIL_COUNT);
  private readonly width: Float32Array = new Float32Array(TRAIL_COUNT);
  private readonly active: Uint8Array = new Uint8Array(TRAIL_COUNT);
  private cursor = 0;

  constructor() {
    const maxVerts = TRAIL_COUNT * (TRAIL_MAX_PTS - 1) * 6;
    const pts = TRAIL_COUNT * TRAIL_MAX_PTS;
    this.pos = new Float32Array(maxVerts * 3);
    this.across = new Float32Array(maxVerts);
    this.alpha = new Float32Array(maxVerts);
    this.along = new Float32Array(maxVerts);
    this.xs = new Float32Array(pts);
    this.zs = new Float32Array(pts);
    this.ts = new Float32Array(pts);
    this.geo = new THREE.BufferGeometry();
    this.posAttr = new THREE.BufferAttribute(this.pos, 3);
    this.acrossAttr = new THREE.BufferAttribute(this.across, 1);
    this.alphaAttr = new THREE.BufferAttribute(this.alpha, 1);
    this.alongAttr = new THREE.BufferAttribute(this.along, 1);
    this.posAttr.setUsage(THREE.DynamicDrawUsage);
    this.acrossAttr.setUsage(THREE.DynamicDrawUsage);
    this.alphaAttr.setUsage(THREE.DynamicDrawUsage);
    this.alongAttr.setUsage(THREE.DynamicDrawUsage);
    this.geo.setAttribute('position', this.posAttr);
    this.geo.setAttribute('aAcross', this.acrossAttr);
    this.geo.setAttribute('aAlpha', this.alphaAttr);
    this.geo.setAttribute('aAlong', this.alongAttr);
    this.geo.setDrawRange(0, 0);
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 } },
      vertexShader: TRAIL_VERT,
      fragmentShader: TRAIL_FRAG,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      side: THREE.DoubleSide,
    });
    this.mesh = new THREE.Mesh(this.geo, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 0.86;
    this.mesh.visible = false;
  }

  begin(x: number, z: number, width: number, time: number): number {
    const id = this.cursor;
    this.cursor = (this.cursor + 1) % TRAIL_COUNT;
    this.active[id] = 1;
    this.head[id] = 0;
    this.count[id] = 0;
    this.width[id] = width;
    this.push(id, x, z, time);
    return id;
  }

  push(id: number, x: number, z: number, time: number): void {
    if (!this.active[id]) return;
    const c = this.count[id]!;
    if (c >= TRAIL_MAX_PTS) return;
    const idx = id * TRAIL_MAX_PTS + c;
    this.xs[idx] = x;
    this.zs[idx] = z;
    this.ts[idx] = time;
    this.count[id] = c + 1;
  }

  update(dt: number, time: number, world: ViewDeps['world']): void {
    this.mat.uniforms.uTime!.value = time;
    let v = 0;
    const pos = this.pos;
    const across = this.across;
    const alpha = this.alpha;
    const along = this.along;
    for (let id = 0; id < TRAIL_COUNT; id++) {
      if (!this.active[id]) continue;
      const base = id * TRAIL_MAX_PTS;
      let head = this.head[id]!;
      const count = this.count[id]!;
      while (head < count && time - this.ts[base + head]! > TRAIL_FADE) head++;
      this.head[id] = head;
      if (head >= count) {
        this.active[id] = 0;
        this.head[id] = 0;
        this.count[id] = 0;
        continue;
      }
      if (count - head < 2) continue;
      const w0 = this.width[id]!;
      const yJit = 0.0015 * id;
      let dist = 0;
      for (let k = head; k < count - 1; k++) {
        const i0 = base + k;
        const i1 = i0 + 1;
        const x0 = this.xs[i0]!;
        const z0 = this.zs[i0]!;
        const x1 = this.xs[i1]!;
        const z1 = this.zs[i1]!;
        const age0 = time - this.ts[i0]!;
        const age1 = time - this.ts[i1]!;
        if ((x0 === x1 && z0 === z1) || age0 > TRAIL_FADE) continue;
        const dx = x1 - x0;
        const dz = z1 - z0;
        const len = Math.hypot(dx, dz) || 1;
        const nx = -dz / len;
        const nz = dx / len;
        const segLen = len;
        const a0 = clamp(1 - age0 / TRAIL_FADE, 0, 1);
        const a1 = clamp(1 - age1 / TRAIL_FADE, 0, 1);
        const s0 = Math.sqrt(a0);
        const s1 = Math.sqrt(a1);
        const wa = w0 * (0.55 + 0.45 * s0);
        const wb = w0 * (0.55 + 0.45 * s1);
        const y0 = world.heightAt(x0, z0) + 0.062 + yJit;
        const y1 = world.heightAt(x1, z1) + 0.062 + yJit;
        const lx0 = x0 + nx * wa;
        const lz0 = z0 + nz * wa;
        const rx0 = x0 - nx * wa;
        const rz0 = z0 - nz * wa;
        const lx1 = x1 + nx * wb;
        const lz1 = z1 + nz * wb;
        const rx1 = x1 - nx * wb;
        const rz1 = z1 - nz * wb;
        const u0 = dist * 0.55;
        const u1 = (dist + segLen) * 0.55;
        dist += segLen;
        // two triangles: left0, right0, right1; left0, right1, left1
        pos[v * 3] = lx0;
        pos[v * 3 + 1] = y0;
        pos[v * 3 + 2] = lz0;
        across[v] = 1;
        alpha[v] = a0;
        along[v] = u0;
        v++;
        pos[v * 3] = rx0;
        pos[v * 3 + 1] = y0;
        pos[v * 3 + 2] = rz0;
        across[v] = -1;
        alpha[v] = a0;
        along[v] = u0;
        v++;
        pos[v * 3] = rx1;
        pos[v * 3 + 1] = y1;
        pos[v * 3 + 2] = rz1;
        across[v] = -1;
        alpha[v] = a1;
        along[v] = u1;
        v++;
        pos[v * 3] = lx0;
        pos[v * 3 + 1] = y0;
        pos[v * 3 + 2] = lz0;
        across[v] = 1;
        alpha[v] = a0;
        along[v] = u0;
        v++;
        pos[v * 3] = rx1;
        pos[v * 3 + 1] = y1;
        pos[v * 3 + 2] = rz1;
        across[v] = -1;
        alpha[v] = a1;
        along[v] = u1;
        v++;
        pos[v * 3] = lx1;
        pos[v * 3 + 1] = y1;
        pos[v * 3 + 2] = lz1;
        across[v] = 1;
        alpha[v] = a1;
        along[v] = u1;
        v++;
      }
    }
    this.geo.setDrawRange(0, v);
    this.mesh.visible = v > 0;
    if (v > 0) {
      this.posAttr.needsUpdate = true;
      this.acrossAttr.needsUpdate = true;
      this.alphaAttr.needsUpdate = true;
      this.alongAttr.needsUpdate = true;
    }
  }

  clear(): void {
    this.active.fill(0);
    this.head.fill(0);
    this.count.fill(0);
    this.geo.setDrawRange(0, 0);
    this.mesh.visible = false;
  }
}

// --- sigh snow streaks ---

const STREAK_VERT = /* glsl */ `
attribute vec4 iBase;
uniform float uTime;
uniform vec2 uDir;
uniform vec2 uPerp;
uniform vec2 uCenter;
uniform vec2 uSpan;
uniform float uStrength;
uniform float uVisFrac;
uniform float uSpeed;
uniform float uLen;
uniform float uWidth;
varying vec2 vUv;
varying float vAlpha;
void main() {
  float rnd = fract(iBase.w * 17.31 + iBase.x * 3.7);
  float visible = step(rnd, uVisFrac);
  float travel = fract(iBase.x + uTime * uSpeed / max(1.0, uSpan.x * 2.0) + iBase.y);
  vec2 base = uCenter + uDir * ((travel * 2.0 - 1.0) * uSpan.x) + uPerp * (iBase.z * uSpan.y);
  float len = uLen * (0.55 + 0.75 * fract(iBase.w * 5.13)) * (0.75 + 0.35 * uStrength);
  float wid = uWidth * (0.6 + 0.6 * fract(iBase.w * 2.71));
  vec2 wp = base + uDir * (position.x * len * 0.5) + uPerp * (position.z * wid * 0.5);
  float h = 0.12 + iBase.w * 1.55 + 0.06 * sin(uTime * 3.0 + iBase.z * 9.0);
  vUv = vec2(position.x * 0.5 + 0.5, position.z);
  vAlpha = visible * uStrength;
  if (visible < 0.5) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  } else {
    gl_Position = projectionMatrix * viewMatrix * vec4(wp.x, h, wp.y, 1.0);
  }
}
`;

const STREAK_FRAG = /* glsl */ `
precision highp float;
varying vec2 vUv;
varying float vAlpha;
void main() {
  float along = vUv.x * 2.0 - 1.0;
  float acr = abs(vUv.y);
  float taper = 1.0 - smoothstep(0.35, 1.0, abs(along));
  float body = 1.0 - smoothstep(0.25, 1.0, acr);
  float core = 1.0 - smoothstep(0.0, 0.45, acr);
  vec3 col = mix(vec3(0.62, 0.86, 1.0), vec3(0.97, 1.0, 1.0), core);
  float a = taper * body * vAlpha * (0.34 + 0.5 * core);
  if (a < 0.006) discard;
  gl_FragColor = vec4(col, clamp(a, 0.0, 0.9));
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

// --- ground direction arrows ---

const ARROW_VERT = /* glsl */ `
attribute vec3 iPos;
attribute vec4 iDirA;
attribute vec4 iScale;
uniform float uTime;
varying vec2 vUv;
varying float vAlpha;
void main() {
  vec2 dir = iDirA.xy;
  vec2 perp = vec2(-dir.y, dir.x);
  float drift = fract(uTime * 0.55 + iScale.z * 0.37);
  vec2 xz = iPos.xz + perp * (position.x * iScale.x) + dir * (position.z * iScale.y + (drift - 0.5) * iScale.y * 2.4);
  vUv = vec2(position.x, position.z);
  vAlpha = iDirA.z * smoothstep(0.0, 0.18, drift) * (1.0 - smoothstep(0.82, 1.0, drift));
  gl_Position = projectionMatrix * viewMatrix * vec4(xz.x, iPos.y, xz.y, 1.0);
}
`;

const ARROW_FRAG = /* glsl */ `
precision highp float;
varying vec2 vUv;
varying float vAlpha;
float chev(vec2 p, float tipZ) {
  return abs(p.y - (tipZ - abs(p.x) * 0.9)) / 1.35;
}
void main() {
  float d = min(chev(vUv, 0.82), chev(vUv, 0.05));
  float side = 1.0 - smoothstep(0.8, 0.9, abs(vUv.x));
  float core = (1.0 - smoothstep(0.13, 0.17, d)) * (1.0 - smoothstep(0.72, 0.8, abs(vUv.x)));
  float edge = (1.0 - smoothstep(0.23, 0.28, d)) * side;
  float a = max(core * 0.9, edge * 0.8) * vAlpha;
  if (a < 0.008) discard;
  vec3 col = mix(vec3(0.015, 0.09, 0.42), vec3(0.93, 0.99, 1.0), core);
  gl_FragColor = vec4(col, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

// --- heavy-hit slide arrow (dotted) ---

const DOTS_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const DOTS_FRAG = /* glsl */ `
precision highp float;
uniform float uTime;
uniform float uAlpha;
varying vec2 vUv;
void main() {
  float across = (vUv.x - 0.5) * 2.0;
  float along = vUv.y;
  float march = fract(along * 7.0 - uTime * 1.2);
  float d = length(vec2(across * 1.35, (march - 0.5) * 2.2));
  float shaft = smoothstep(0.02, 0.1, along) * (1.0 - smoothstep(0.76, 0.84, along));
  float core = (1.0 - smoothstep(0.34, 0.44, d)) * shaft;
  float rim = (1.0 - smoothstep(0.6, 0.72, d)) * shaft;
  // arrowhead at the tip
  float hz = (along - 0.86) / 0.14;
  float arm = abs(hz - (1.0 - abs(across) * 0.95) * 0.9);
  float inHead = step(-0.15, hz) * step(hz, 1.15) * (1.0 - smoothstep(0.85, 1.0, abs(across)));
  core = max(core, (1.0 - smoothstep(0.14, 0.22, arm)) * inHead);
  rim = max(rim, (1.0 - smoothstep(0.34, 0.42, arm)) * inHead);
  float bright = smoothstep(0.6, 1.0, uAlpha);
  float a = max(core, rim * 0.8) * uAlpha;
  if (a < 0.008) discard;
  vec3 col = mix(vec3(0.02, 0.12, 0.5), mix(vec3(0.3, 0.66, 1.0), vec3(1.0), bright), core);
  gl_FragColor = vec4(col, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

// --- ground glow halo pool ---

const FGLOW_VERT = /* glsl */ `
attribute vec3 iPos;
attribute vec3 iColor;
attribute vec4 iDims;
varying vec2 vLocal;
varying vec3 vColor;
varying vec4 vDims;
void main() {
  vLocal = position.xz;
  vColor = iColor;
  vDims = iDims;
  float r = iDims.x;
  vec3 wp = iPos + vec3(position.x, 0.0, position.z) * r;
  gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
}
`;

const FGLOW_FRAG = /* glsl */ `
precision highp float;
uniform float uTime;
varying vec2 vLocal;
varying vec3 vColor;
varying vec4 vDims;
void main() {
  float rr = length(vLocal);
  if (rr > 1.0) discard;
  float glow = exp(-rr * rr * 3.6) * (1.0 - smoothstep(0.8, 1.0, rr));
  float pulse = 0.86 + 0.14 * sin(uTime * 2.3 + vDims.z * 6.28);
  float a = glow * vDims.y * pulse;
  if (a < 0.006) discard;
  gl_FragColor = vec4(vColor * (0.96 + 0.22 * glow), clamp(a, 0.0, 0.92));
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

// --- sentinel rings, launch spots and aim lines ---

const GUIDE_VERT = /* glsl */ `
attribute vec3 iPos;
attribute vec4 iDir;
attribute vec4 iParams;
varying vec2 vLocal;
varying vec4 vParams;
varying vec2 vSize;
void main() {
  vec2 dir = iDir.xy;
  vec2 perp = vec2(-dir.y, dir.x);
  vec2 half_ = iDir.zw;
  vec2 local = position.xz * half_;
  vec2 xz = iPos.xz + perp * local.x + dir * local.y;
  vLocal = local;
  vSize = half_;
  vParams = iParams;
  gl_Position = projectionMatrix * viewMatrix * vec4(xz.x, iPos.y, xz.y, 1.0);
}
`;

const GUIDE_FRAG = /* glsl */ `
precision highp float;
uniform float uTime;
varying vec2 vLocal;
varying vec4 vParams;
varying vec2 vSize;
float ell(vec2 p, vec2 c, vec2 r) {
  return (length((p - c) / r) - 1.0) * min(r.x, r.y);
}
float paw(vec2 p) {
  float d = ell(p, vec2(0.0, -0.05), vec2(0.1, 0.085));
  d = min(d, ell(p, vec2(-0.11, 0.08), vec2(0.042, 0.052)));
  d = min(d, ell(p, vec2(0.0, 0.125), vec2(0.044, 0.056)));
  d = min(d, ell(p, vec2(0.11, 0.08), vec2(0.042, 0.052)));
  return d;
}
void main() {
  float kind = vParams.x;
  float fill = vParams.y;
  float bright = vParams.z;
  vec3 col;
  float a;
  if (kind < 0.5) {
    float r = length(vLocal) / vSize.x;
    if (r > 1.0) discard;
    float wake = step(0.001, fill);
    float band = smoothstep(0.68, 0.73, r) * (1.0 - smoothstep(0.93, 0.99, r));
    float disc = (1.0 - smoothstep(0.6, 0.72, r)) * 0.3;
    // the ring winds full clockwise while they wake
    float turn = fract(atan(vLocal.x, vLocal.y) / 6.28318 + 0.5);
    float done = wake * step(turn, fill);
    float pulse = 1.0 - 0.15 * wake * (0.5 + 0.5 * sin(uTime * 9.0));
    col = mix(vec3(0.015, 0.07, 0.4), vec3(0.62, 0.4, 0.95), wake);
    col = mix(col, vec3(0.3, 0.02, 0.72), done * band);
    a = max(band * (0.92 - 0.3 * wake + 0.33 * done), disc + wake * fill * disc) * pulse;
  } else if (kind < 1.5) {
    float s = vSize.x;
    vec2 p = vLocal / s;
    float r = length(p);
    float ring = 1.0 - smoothstep(0.06, 0.09, abs(r - 0.86));
    float edge = 1.0 - smoothstep(0.11, 0.14, abs(r - 0.86));
    float d = min(paw((p - vec2(-0.24, -0.18)) / 1.55), paw((p - vec2(0.24, 0.2)) / 1.55)) * 1.55;
    float pad = 1.0 - smoothstep(-0.012, 0.012, d);
    float padEdge = 1.0 - smoothstep(0.03, 0.055, d);
    float gold = max(ring, pad);
    float dark = max(edge, padEdge);
    float glow = (1.0 - smoothstep(0.2, 1.0, r)) * (0.12 + 0.3 * bright);
    col = mix(vec3(0.36, 0.14, 0.0), mix(vec3(1.0, 0.55, 0.03), vec3(1.0, 0.82, 0.25), bright), gold);
    col = mix(vec3(1.0, 0.7, 0.15), col, max(gold, dark));
    a = max(max(gold, dark * 0.75) * (0.8 + 0.2 * bright), glow);
  } else {
    float across = abs(vLocal.x) / vSize.x;
    float along = vLocal.y + vSize.y;
    float m = fract(along * 2.4 - uTime * (0.5 + bright));
    float dot_ = length(vec2(across * 0.9, (m - 0.5) * 2.6));
    float core = 1.0 - smoothstep(0.55, 0.72, dot_);
    float rim = 1.0 - smoothstep(0.85, 1.0, dot_);
    float ends = smoothstep(0.0, 0.3, along) * smoothstep(0.0, 0.3, vSize.y * 2.0 - along);
    col = mix(vec3(0.3, 0.12, 0.0), mix(vec3(1.0, 0.62, 0.05), vec3(1.0, 0.86, 0.3), bright), core);
    a = rim * ends * (0.38 + 0.57 * bright);
  }
  if (a < 0.008) discard;
  gl_FragColor = vec4(col, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

// --- heavy-shot glint ---

const GLINT_FRAG = /* glsl */ `
precision highp float;
uniform float uTime;
varying vec2 vUv;
void main() {
  vec2 p = (vUv - 0.5) * 2.0;
  float a_ = uTime * 1.8;
  p = mat2(cos(a_), sin(a_), -sin(a_), cos(a_)) * p;
  vec2 q = abs(p);
  float star = sqrt(q.x) + sqrt(q.y);
  float core = 1.0 - smoothstep(0.72, 0.84, star);
  float rim = 1.0 - smoothstep(0.92, 1.06, star);
  if (rim < 0.01) discard;
  vec3 col = mix(vec3(0.02, 0.14, 0.55), vec3(1.0, 0.98, 0.82), core);
  gl_FragColor = vec4(col, rim);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

// --- soft blob shadows ---

const SHADOW_VERT = /* glsl */ `
attribute vec3 iPos;
attribute vec4 iDims;
varying vec2 vLocal;
varying float vAlpha;
void main() {
  vLocal = position.xz;
  vAlpha = iDims.z;
  float yaw = iDims.w;
  float cs = cos(yaw);
  float sn = sin(yaw);
  vec2 sc = position.xz * iDims.xy;
  vec2 rot = vec2(sc.x * cs - sc.y * sn, sc.x * sn + sc.y * cs);
  vec3 wp = iPos + vec3(rot.x, 0.0, rot.y);
  gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
}
`;

const SHADOW_FRAG = /* glsl */ `
precision highp float;
varying vec2 vLocal;
varying float vAlpha;
void main() {
  float rr = length(vLocal * 1.12);
  float a = (1.0 - smoothstep(0.25, 1.0, rr)) * vAlpha;
  if (a < 0.006) discard;
  gl_FragColor = vec4(0.07, 0.11, 0.3, clamp(a, 0.0, 0.6));
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

// --- winter frost / warm circles overlay ---

const WINTER_VERT = /* glsl */ `
varying vec2 vLocal;
varying vec2 vWorld;
void main() {
  vLocal = position.xz;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorld = wp.xz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const WINTER_FRAG = /* glsl */ `
precision highp float;
uniform float uTime;
uniform vec4 uSpots[3];
uniform float uCreep;
uniform float uWarm;
uniform float uBite;
varying vec2 vLocal;
varying vec2 vWorld;
float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
vec2 hash22(vec2 p) {
  float n = hash21(p);
  return vec2(n, hash21(p + n * 17.13));
}
float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x), mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x), f.y);
}
vec3 voronoi(vec2 p) {
  vec2 n = floor(p);
  vec2 f = fract(p);
  float d1 = 8.0;
  float d2 = 8.0;
  float ch = 0.0;
  for (int j = -1; j <= 1; j++) {
    for (int i = -1; i <= 1; i++) {
      vec2 g = vec2(float(i), float(j));
      vec2 o = hash22(n + g);
      vec2 r = g + o - f;
      float d = dot(r, r);
      if (d < d1) {
        d2 = d1;
        d1 = d;
        ch = hash21(n + g + 3.7);
      } else if (d < d2) {
        d2 = d;
      }
    }
  }
  d1 = sqrt(d1);
  d2 = sqrt(d2);
  return vec3(d1, d2 - d1, ch);
}
void main() {
  float rr = length(vLocal);
  if (rr > 1.02) discard;
  vec2 wp = vWorld;
  float ang = atan(vLocal.y, vLocal.x);
  float warm = 0.0;
  float rim = 0.0;
  float warmCore = 0.0;
  for (int i = 0; i < 3; i++) {
    float r = uSpots[i].z;
    if (r > 0.05) {
      float d = length(wp - uSpots[i].xy);
      float inside = 1.0 - smoothstep(r - 0.13, r + 0.015, d);
      float ring = exp(-pow(abs((d - r) * 4.4), 2.0));
      warm = max(warm, inside);
      rim = max(rim, ring);
      warmCore = max(warmCore, 1.0 - smoothstep(0.0, r, d));
    }
  }
  warm *= uWarm;
  rim *= uWarm;

  float frontR = mix(1.06, -0.07, clamp(uCreep, 0.0, 1.0));
  float wob = 0.032 * sin(ang * 5.0 + uTime * 0.9) + 0.022 * sin(ang * 11.0 - uTime * 1.4) + 0.018 * sin(ang * 19.0 + 0.6);
  float front = frontR + wob;
  float frost = smoothstep(front - 0.012, front + 0.042, rr) * step(0.001, uCreep) * smoothstep(1.03, 0.965, rr);
  float edgeGlow = exp(-pow(abs((rr - front) * 24.0), 2.0)) * step(0.001, uCreep) * smoothstep(1.04, 0.975, rr);

  vec2 fp = wp * 1.55;
  vec3 fv = voronoi(fp);
  vec3 fv2 = voronoi(fp * 2.15 + 3.7);
  float facet = 0.7 + 0.38 * fv.z;
  float crack = 1.0 - smoothstep(0.02, 0.075, fv.y);
  float crack2 = 1.0 - smoothstep(0.012, 0.05, fv2.y);
  float spark = pow(max(0.0, sin(uTime * 2.2 + fv.z * 40.0 + fv.x * 12.0)), 18.0);
  vec3 ice = mix(vec3(0.34, 0.6, 0.9), vec3(0.76, 0.92, 1.0), facet);
  ice += vec3(0.2, 0.36, 0.52) * (crack * 0.75 + crack2 * 0.42);
  ice += vec3(1.0) * spark * 0.45;

  float frostA = clamp(frost * 0.72 + edgeGlow * 0.62, 0.0, 0.9);
  vec3 frostC = mix(ice, vec3(1.0), clamp(edgeGlow * 0.9, 0.0, 1.0));

  float wpulse = 0.9 + 0.1 * sin(uTime * 3.2 + ang * 2.0);
  float rays = 0.5 + 0.5 * sin(ang * 10.0 + uTime * 1.1 + warmCore * 4.0);
  vec3 warmC = mix(vec3(1.0, 0.5, 0.08), vec3(1.0, 0.85, 0.48), clamp(warmCore * 1.12 + 0.12 * rays, 0.0, 1.0));
  warmC = mix(warmC, vec3(1.0, 0.74, 0.28), rays * 0.24);
  vec3 rimC = vec3(1.0, 0.93, 0.68);
  float warmA = warm * (0.8 + 0.12 * warmCore) * wpulse;

  float keep = 1.0 - warm;
  vec3 col = mix(frostC, warmC, warm);
  float outA = frostA * keep;
  outA = max(outA, warmA);
  col = mix(col, rimC, clamp(rim * 1.3, 0.0, 1.0));
  outA = max(outA, clamp(rim * 0.98 * wpulse, 0.0, 0.96));

  float flash = uBite * (1.0 - warm);
  float fn = 0.6 + 0.4 * vnoise(wp * 2.7 + uTime * 5.0);
  col = mix(col, vec3(0.86, 0.96, 1.0), clamp(flash * 1.15, 0.0, 1.0));
  col += vec3(0.2, 0.46, 0.86) * flash * (0.5 + 0.5 * fn);
  outA = max(outA, clamp(flash * (0.88 + 0.12 * fn), 0.0, 0.98));

  if (outA < 0.008) discard;
  gl_FragColor = vec4(col, clamp(outA, 0.0, 0.94));
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

/** Slick ice from the sigh: dark and glossy, so it reads apart from the snow and the pale court floor. */
const SIGH_ICE_FRAG = /* glsl */ `
precision highp float;
uniform float uTime;
uniform float uCreep;
varying vec2 vLocal;
varying vec2 vWorld;
vec2 hash22(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(vec2(p.x * p.y, p.x + p.y * 7.31));
}
void main() {
  float rr = length(vLocal);
  if (rr > 1.0) discard;
  float ang = atan(vLocal.y, vLocal.x);
  float front = mix(1.08, -0.1, uCreep) + 0.035 * sin(ang * 5.0) + 0.025 * sin(ang * 13.0 + 1.0);
  float cover = smoothstep(front - 0.01, front + 0.05, rr) * smoothstep(1.0, 0.95, rr);
  if (cover < 0.01) discard;
  float edge = exp(-pow(abs(rr - front) * 22.0, 2.0));
  vec2 p = vWorld * 0.42;
  vec2 n = floor(p);
  vec2 f = fract(p);
  float d1 = 8.0;
  float d2 = 8.0;
  float cell = 0.0;
  for (int j = -1; j <= 1; j++) {
    for (int i = -1; i <= 1; i++) {
      vec2 g = vec2(float(i), float(j));
      vec2 o = hash22(n + g);
      vec2 r = g + o - f;
      float d = dot(r, r);
      if (d < d1) { d2 = d1; d1 = d; cell = o.x; } else if (d < d2) { d2 = d; }
    }
  }
  float crack = 1.0 - smoothstep(0.012, 0.05, sqrt(d2) - sqrt(d1));
  float band = vWorld.x * 0.55 + vWorld.y * 0.9 + cell * 1.6;
  float gloss = smoothstep(0.86, 1.0, sin(band)) * 0.75 + smoothstep(0.93, 1.0, sin(band * 2.3 + 1.7)) * 0.45;
  float glint = pow(max(0.0, sin(uTime * 1.8 + cell * 50.0)), 24.0) * gloss;
  vec3 col = mix(vec3(0.03, 0.2, 0.42), vec3(0.06, 0.36, 0.58), cell);
  col = mix(col, vec3(0.4, 0.72, 0.86), clamp(gloss * 0.7 + crack * 0.5 + glint * 0.3, 0.0, 1.0));
  col = mix(col, vec3(0.7, 0.88, 0.95), edge * 0.8);
  gl_FragColor = vec4(col, cover * 0.74);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

const SUNRISE_FRAG = /* glsl */ `
precision highp float;
uniform float uTime;
uniform float uAlpha;
varying vec2 vLocal;
void main() {
  float rr = length(vLocal);
  if (rr > 1.0) discard;
  vec2 c = vLocal - vec2(0.05, -0.28);
  float g = exp(-dot(c, c) * 1.75) * (1.0 - smoothstep(0.86, 1.0, rr));
  float ang = atan(vLocal.y + 0.28, vLocal.x - 0.05);
  float rays = (0.5 + 0.5 * sin(ang * 11.0 + uTime * 0.35)) * 0.5 + (0.5 + 0.5 * sin(ang * 17.0 - uTime * 0.2)) * 0.3;
  float pulse = 0.9 + 0.1 * sin(uTime * 1.1);
  vec3 col = mix(vec3(1.0, 0.62, 0.3), vec3(1.0, 0.93, 0.68), g);
  float a = (g * 0.82 + g * rays * 0.42) * uAlpha * pulse;
  if (a < 0.006) discard;
  gl_FragColor = vec4(col * 1.18, clamp(a, 0.0, 0.88));
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

// --- echo slab glass and letters ---

const ECHO_ICE_VERT = /* glsl */ `
varying vec3 vNormalW;
varying vec3 vWorld;
varying vec3 vLocal;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorld = wp.xyz;
  vNormalW = normalize(mat3(modelMatrix) * normal);
  vLocal = position;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const ECHO_ICE_FRAG = /* glsl */ `
precision highp float;
uniform float uTime;
uniform float uGlow;
varying vec3 vNormalW;
varying vec3 vWorld;
varying vec3 vLocal;
void main() {
  vec3 N = normalize(vNormalW);
  vec3 V = normalize(cameraPosition - vWorld);
  float facing = abs(dot(N, V));
  float fres = pow(max(0.0, 1.0 - facing), 2.0);
  float ndl = max(dot(N, normalize(vec3(-0.42, 0.78, 0.52))), 0.0);
  vec3 col = mix(vec3(0.12, 0.42, 0.78), vec3(0.56, 0.86, 0.99), 0.35 + 0.65 * ndl);
  float topBevel = smoothstep(1.58, 1.68, vLocal.y) + smoothstep(0.34, 0.08, vLocal.y) * 0.4;
  col = mix(col, vec3(0.96, 1.0, 1.0), clamp(topBevel * 0.9 + fres * 0.65, 0.0, 1.0));
  float sheen = pow(0.5 + 0.5 * sin(vLocal.y * 7.0 + vLocal.x * 2.4 - uTime * 0.7), 6.0);
  col += vec3(0.24, 0.44, 0.5) * sheen * 0.6;
  col += vec3(0.2, 0.55, 0.8) * uGlow * 0.22;
  float a = clamp(0.22 + fres * 0.42 + topBevel * 0.35 + uGlow * 0.08, 0.0, 0.86);
  gl_FragColor = vec4(col, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

const ECHO_TEXT_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const ECHO_TEXT_FRAG = /* glsl */ `
precision highp float;
uniform sampler2D uMap;
uniform float uTime;
uniform float uGlow;
varying vec2 vUv;
void main() {
  vec4 t = texture2D(uMap, vUv);
  float pulse = 0.9 + 0.1 * sin(uTime * 1.8 + vUv.y * 5.0);
  float g = clamp(uGlow, 0.0, 1.0);
  vec3 col = t.rgb * vec3(0.7, 0.96, 1.0) * (0.72 + g * 0.8) * pulse;
  float a = t.a * (0.82 + g * 0.18);
  if (a < 0.01) discard;
  gl_FragColor = vec4(col, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

// --- warm orb billboard (Titan ember, lantern) ---

const ORB_VERT = /* glsl */ `
uniform vec3 uPos;
uniform vec2 uSize;
varying vec2 vUv;
void main() {
  vUv = uv;
  vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
  vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
  vec3 wp = uPos + right * position.x * uSize.x * 0.5 + up * position.y * uSize.y * 0.5;
  gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
}
`;

const ORB_FRAG = /* glsl */ `
precision highp float;
uniform float uTime;
uniform float uAlpha;
uniform float uSeed;
varying vec2 vUv;
void main() {
  vec2 p = (vUv - 0.5) * 2.0;
  float r = length(p);
  if (r > 1.0) discard;
  float n = 0.82 + 0.18 * sin(uTime * 5.2 + uSeed + p.x * 5.0 + sin(uTime * 3.0 + p.y * 4.0));
  float core = exp(-r * r * 9.0);
  float mid = exp(-r * r * 2.8) * 0.6;
  float a = (core * 0.95 + mid) * uAlpha * n;
  vec3 col = mix(vec3(1.0, 0.44, 0.08), vec3(1.0, 0.86, 0.42), core);
  col += vec3(1.0, 0.95, 0.8) * core * 0.5;
  if (a < 0.008) discard;
  gl_FragColor = vec4(col * 1.1, clamp(a, 0.0, 0.96));
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

// --- fishing hole water ---

const HOLE_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const HOLE_FRAG = /* glsl */ `
precision highp float;
uniform float uTime;
uniform float uAgitate;
uniform float uSplash;
varying vec2 vUv;
void main() {
  vec2 p = (vUv - 0.5) * 2.0;
  float r = length(p);
  if (r > 1.0) discard;
  float ang = atan(p.y, p.x);
  float ring = 0.5 + 0.5 * sin(r * 18.0 - uTime * (2.4 + uAgitate * 3.0));
  float ring2 = 0.5 + 0.5 * sin(r * 9.0 + uTime * 1.3 + ang * 2.0);
  vec3 deep = vec3(0.012, 0.085, 0.19);
  vec3 mid = vec3(0.035, 0.3, 0.46);
  vec3 bright = vec3(0.32, 0.76, 0.9);
  vec3 col = mix(deep, mid, smoothstep(0.25, 0.95, ring * 0.55 + ring2 * 0.45) * (0.55 + 0.45 * (1.0 - r)));
  col = mix(col, bright, pow(abs(ring * ring2), 2.0) * 0.55);
  col += vec3(0.75, 0.95, 1.0) * exp(-pow(abs((r - 0.82) * 9.0), 2.0)) * 0.34;
  col += vec3(0.6, 0.9, 1.0) * uSplash * (1.0 - smoothstep(0.0, 0.9, r)) * (0.4 + 0.6 * ring);
  float a = (1.0 - smoothstep(0.9, 1.0, r)) * 0.96;
  if (a < 0.01) discard;
  gl_FragColor = vec4(col, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

// --- prop builders (vertex-coloured toon meshes) ---

type Col = THREE.Color;

function cSphere(
  cw: ColorWriter,
  cx: number,
  cy: number,
  cz: number,
  rx: number,
  ry: number,
  rz: number,
  col: Col,
  shadeHi = 1.06,
  shadeLo = 0.74,
  glow = 0,
  segs = 10,
  rings = 6
): void {
  const ref: V3 = [cx, cy, cz];
  const pt = (lat: number, lon: number): V3 => [
    cx + Math.cos(lat) * Math.cos(lon) * rx,
    cy + Math.sin(lat) * ry,
    cz + Math.cos(lat) * Math.sin(lon) * rz,
  ];
  for (let r = 0; r < rings; r++) {
    const lat0 = -Math.PI / 2 + (r / rings) * Math.PI;
    const lat1 = -Math.PI / 2 + ((r + 1) / rings) * Math.PI;
    for (let s = 0; s < segs; s++) {
      const lon0 = (s / segs) * TAU;
      const lon1 = ((s + 1) / segs) * TAU;
      const a = pt(lat0, lon0);
      const b = pt(lat0, lon1);
      const c = pt(lat1, lon1);
      const d = pt(lat1, lon0);
      const tmid = (r + 0.5) / rings;
      const sh = (shadeLo + (shadeHi - shadeLo) * tmid) * (0.94 + 0.1 * Math.cos(lon0 + 0.7));
      if (r === 0) {
        cw.tri(a, d, c, col, sh, glow, ref);
      } else if (r === rings - 1) {
        cw.tri(a, b, d, col, sh, glow, ref);
      } else {
        cw.tri(a, b, c, col, sh, glow, ref);
        cw.tri(a, c, d, col, sh * 0.96, glow, ref);
      }
    }
  }
}

function cFrustum(
  cw: ColorWriter,
  cx: number,
  cz: number,
  y0: number,
  y1: number,
  r0: number,
  r1: number,
  sides: number,
  col: Col,
  shade0 = 1,
  shade1 = 1,
  glow = 0,
  capTop = true,
  capBot = false,
  yaw = 0
): void {
  const ring0: V3[] = [];
  const ring1: V3[] = [];
  for (let i = 0; i < sides; i++) {
    const a = yaw + (i / sides) * TAU;
    ring0.push([cx + Math.cos(a) * r0, y0, cz + Math.sin(a) * r0]);
    ring1.push([cx + Math.cos(a) * r1, y1, cz + Math.sin(a) * r1]);
  }
  const ref: V3 = [cx, (y0 + y1) / 2, cz];
  for (let i = 0; i < sides; i++) {
    const i1 = (i + 1) % sides;
    const side = 0.9 + 0.14 * Math.cos((i / sides) * TAU + 0.8);
    const s0 = shade0 * side;
    const s1 = shade1 * side;
    cw.tri(ring0[i]!, ring0[i1]!, ring1[i1]!, col, (s0 + s1) * 0.5, glow, ref);
    cw.tri(ring0[i]!, ring1[i1]!, ring1[i]!, col, (s0 + s1) * 0.5 * 0.97, glow, ref);
  }
  if (capTop && r1 > 0.01) {
    const c: V3 = [cx, y1, cz];
    for (let i = 0; i < sides; i++) cw.tri(ring1[i]!, ring1[(i + 1) % sides]!, c, col, shade1 * 1.04, glow, ref);
  }
  if (capBot && r0 > 0.01) {
    const c: V3 = [cx, y0, cz];
    for (let i = 0; i < sides; i++) cw.tri(ring0[(i + 1) % sides]!, ring0[i]!, c, col, shade0 * 0.78, glow, ref);
  }
}

function cPrism(
  cw: ColorWriter,
  a: V3,
  b: V3,
  r0: number,
  r1: number,
  sides: number,
  col: Col,
  shadeA = 1,
  shadeB = 1,
  glow = 0,
  capA = false,
  capB = false
): void {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const dz = b[2] - a[2];
  const len = Math.hypot(dx, dy, dz) || 1;
  const ax: V3 = [dx / len, dy / len, dz / len];
  const refUp: V3 = Math.abs(ax[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  let ux = ax[1] * refUp[2] - ax[2] * refUp[1];
  let uy = ax[2] * refUp[0] - ax[0] * refUp[2];
  let uz = ax[0] * refUp[1] - ax[1] * refUp[0];
  const ul = Math.hypot(ux, uy, uz) || 1;
  ux /= ul;
  uy /= ul;
  uz /= ul;
  const vx = ax[1] * uz - ax[2] * uy;
  const vy = ax[2] * ux - ax[0] * uz;
  const vz = ax[0] * uy - ax[1] * ux;
  const ring0: V3[] = [];
  const ring1: V3[] = [];
  for (let i = 0; i < sides; i++) {
    const ang = (i / sides) * TAU;
    const ca = Math.cos(ang);
    const sa = Math.sin(ang);
    const ox = ux * ca + vx * sa;
    const oy = uy * ca + vy * sa;
    const oz = uz * ca + vz * sa;
    ring0.push([a[0] + ox * r0, a[1] + oy * r0, a[2] + oz * r0]);
    ring1.push([b[0] + ox * r1, b[1] + oy * r1, b[2] + oz * r1]);
  }
  const mid: V3 = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
  for (let i = 0; i < sides; i++) {
    const i1 = (i + 1) % sides;
    const sh = 0.92 + 0.12 * Math.cos((i / sides) * TAU + 0.6);
    cw.tri(ring0[i]!, ring0[i1]!, ring1[i1]!, col, (shadeA + shadeB) * 0.5 * sh, glow, mid);
    cw.tri(ring0[i]!, ring1[i1]!, ring1[i]!, col, (shadeA + shadeB) * 0.5 * sh * 0.96, glow, mid);
  }
  if (capA && r0 > 0.01) {
    for (let i = 0; i < sides; i++) cw.tri(ring0[(i + 1) % sides]!, ring0[i]!, a, col, shadeA * 0.82, glow, mid);
  }
  if (capB && r1 > 0.01) {
    for (let i = 0; i < sides; i++) cw.tri(ring1[i]!, ring1[(i + 1) % sides]!, b, col, shadeB * 1.04, glow, mid);
  }
}

function cSlab(
  cw: ColorWriter,
  c: V3,
  u: V3,
  v: V3,
  w: V3,
  hx: number,
  hy: number,
  hz: number,
  col: Col,
  shade = 1,
  glow = 0
): void {
  const ref: V3 = [c[0], c[1], c[2]];
  const p = (sx: number, sy: number, sz: number): V3 => [
    c[0] + u[0] * hx * sx + v[0] * hy * sy + w[0] * hz * sz,
    c[1] + u[1] * hx * sx + v[1] * hy * sy + w[1] * hz * sz,
    c[2] + u[2] * hx * sx + v[2] * hy * sy + w[2] * hz * sz,
  ];
  const p000 = p(-1, -1, -1);
  const p100 = p(1, -1, -1);
  const p110 = p(1, 1, -1);
  const p010 = p(-1, 1, -1);
  const p001 = p(-1, -1, 1);
  const p101 = p(1, -1, 1);
  const p111 = p(1, 1, 1);
  const p011 = p(-1, 1, 1);
  cw.tri(p000, p100, p110, col, shade * 0.86, glow, ref);
  cw.tri(p000, p110, p010, col, shade * 0.86, glow, ref);
  cw.tri(p001, p111, p101, col, shade * 1.04, glow, ref);
  cw.tri(p001, p011, p111, col, shade * 1.04, glow, ref);
  cw.tri(p000, p010, p011, col, shade * 0.96, glow, ref);
  cw.tri(p000, p011, p001, col, shade * 0.96, glow, ref);
  cw.tri(p100, p101, p111, col, shade * 0.9, glow, ref);
  cw.tri(p100, p111, p110, col, shade * 0.9, glow, ref);
  cw.tri(p010, p110, p111, col, shade * 1.1, glow, ref);
  cw.tri(p010, p111, p011, col, shade * 1.1, glow, ref);
  cw.tri(p000, p001, p101, col, shade * 0.8, glow, ref);
  cw.tri(p000, p101, p100, col, shade * 0.8, glow, ref);
}

function sphereSurfZ(cx: number, cy: number, cz: number, r: number, x: number, y: number): number {
  const dx = x - cx;
  const dy = y - cy;
  return cz + Math.sqrt(Math.max(0.0004, r * r - dx * dx - dy * dy));
}

function buildSnowmanGeometry(): THREE.BufferGeometry {
  const cw = new ColorWriter();
  const snow = new THREE.Color(0xf2f7ff);
  const coal = new THREE.Color(0x24283f);
  const carrot = new THREE.Color(0xff8c2a);
  const twig = new THREE.Color(0x6f4729);
  const bucket = new THREE.Color(0x7d8fb3);
  const bucketRim = new THREE.Color(0xa9b9d8);
  const wire = new THREE.Color(0xbcc9e0);
  cSphere(cw, 0, 0.5, 0, 0.6, 0.5, 0.6, snow, 1.09, 0.72, 0, 10, 6);
  cSphere(cw, 0.02, 1.1, 0, 0.44, 0.41, 0.44, snow, 1.07, 0.74, 0, 10, 6);
  cSphere(cw, 0, 1.65, 0.02, 0.32, 0.3, 0.32, snow, 1.07, 0.74, 0, 10, 6);
  // coal eyes and smile
  for (const sx of [-1, 1]) {
    const ex = sx * 0.105;
    const ey = 1.73;
    const ez = sphereSurfZ(0, 1.65, 0.02, 0.31, ex, ey) + 0.004;
    cSphere(cw, ex, ey, ez, 0.044, 0.052, 0.036, coal, 1.0, 0.8, 0, 6, 4);
  }
  for (let k = -2; k <= 2; k++) {
    const x = k * 0.06;
    const y = 1.575 + 0.036 * Math.abs(k) * Math.abs(k) * 0.5;
    const z = sphereSurfZ(0, 1.65, 0.02, 0.31, x, y) + 0.004;
    cSphere(cw, x, y, z, 0.028, 0.028, 0.022, coal, 1.0, 0.8, 0, 6, 4);
  }
  const buttons: [number, number][] = [
    [0.94, 0.045],
    [1.1, 0.052],
    [1.26, 0.045],
  ];
  for (const [by, br] of buttons) {
    const bz = sphereSurfZ(0.02, 1.1, 0, 0.44, 0, by) + 0.004;
    cSphere(cw, 0, by, bz, br, br, br * 0.5, coal, 1.0, 0.8, 0, 6, 4);
  }
  // carrot nose
  cPrism(cw, [0, 1.665, 0.285], [0.03, 1.62, 0.68], 0.08, 0.012, 6, carrot, 1.1, 0.92, 0.12, true, false);
  // twig arms
  const arms: V3[][] = [
    [
      [-0.36, 1.18, 0.02],
      [-0.76, 1.36, 0.05],
      [-1.02, 1.66, 0.08],
    ],
    [
      [0.36, 1.18, 0.02],
      [0.78, 1.32, 0.06],
      [1.04, 1.58, 0.1],
    ],
  ];
  for (const arm of arms) {
    cPrism(cw, arm[0]!, arm[1]!, 0.042, 0.034, 5, twig, 1.05, 0.92, 0, false, false);
    cPrism(cw, arm[1]!, arm[2]!, 0.034, 0.02, 5, twig, 1.0, 0.9, 0, false, true);
    const el = arm[1]!;
    const tip = arm[2]!;
    const dx = tip[0] - el[0];
    const dz = tip[2] - el[2];
    cPrism(cw, el, [el[0] + dx * 0.52, el[1] + 0.24, el[2] + dz * 0.5 + 0.02], 0.028, 0.017, 5, twig, 1, 0.9);
    cPrism(cw, el, [el[0] + dx * 0.4, el[1] - 0.17, el[2] + dz * 0.4 - 0.02], 0.026, 0.016, 5, twig, 0.96, 0.86);
  }
  // tilted bucket hat
  {
    let ax: V3 = [0.16, 1, 0.1];
    const al = Math.hypot(ax[0], ax[1], ax[2]);
    ax = [ax[0] / al, ax[1] / al, ax[2] / al];
    const base: V3 = [0.04, 1.98, -0.02];
    const pt = (t: number): V3 => [base[0] + ax[0] * t, base[1] + ax[1] * t, base[2] + ax[2] * t];
    const b0 = pt(0);
    const b1 = pt(0.075);
    const b2 = pt(0.36);
    cPrism(cw, b0, b2, 0.35, 0.25, 10, bucket, 0.84, 1.08, 0.07, false, true);
    cPrism(cw, pt(-0.025), b1, 0.375, 0.36, 10, bucketRim, 0.92, 1.06, 0.1, false, true);
    const handle: V3[] = [
      [-0.28, 2.02, 0.18],
      [-0.43, 1.82, 0.15],
      [-0.46, 1.66, 0.04],
      [-0.42, 1.82, -0.08],
      [-0.28, 2.02, -0.12],
    ];
    for (let i = 0; i < handle.length - 1; i++)
      cPrism(cw, handle[i]!, handle[i + 1]!, 0.016, 0.016, 5, wire, 1.05, 1.05, 0.16);
  }
  return cw.geometry();
}

function buildWallGeometry(): THREE.BufferGeometry {
  const cw = new ColorWriter();
  const blues = [0x2b68c8, 0x2359b2, 0x357be0, 0x2a63bd, 0x2f70d2].map((h) => new THREE.Color(h));
  const frost = new THREE.Color(0xd8efff);
  const frost2 = new THREE.Color(0xbfe2fb);
  const u: V3 = [1, 0, 0];
  const v: V3 = [0, 1, 0];
  const w: V3 = [0, 0, 1];
  const cols = [-1.78, 0, 1.78];
  const rows = [
    { y: 0.46, h: 0.66 },
    { y: 1.18, h: 0.64 },
    { y: 1.88, h: 0.6 },
  ];
  for (let r = 0; r < rows.length; r++) {
    for (let c = 0; c < cols.length; c++) {
      const jx = (hash01(r * 7 + c, 3) - 0.5) * 0.07;
      const jz = (hash01(r * 5 + c, 11) - 0.5) * 0.14;
      const bx = cols[c]! + jx;
      const by = rows[r]!.y + (hash01(r + c * 3, 17) - 0.5) * 0.04;
      const hx = 0.8 + (hash01(c + r * 2, 23) - 0.5) * 0.06;
      const hy = rows[r]!.h;
      const hz = 0.44 + (hash01(r * 3 + c, 29) - 0.5) * 0.07;
      const col = blues[(r * 2 + c + (c === 1 ? 1 : 0)) % blues.length]!;
      cSlab(cw, [bx, by, jz], u, v, w, hx, hy, hz, col, 0.92 + 0.12 * hash01(r + c, 5), 0.07);
      cSlab(cw, [bx, by + hy + 0.04, jz], u, v, w, hx * 0.94, 0.05, hz * 0.92, frost, 1.04, 0.14);
      cSlab(cw, [bx, by - hy + 0.02, jz - hz - 0.015], u, v, w, hx * 0.84, 0.035, 0.02, frost2, 0.95, 0.12);
    }
  }
  // icy buttresses at both ends and snow drifted at the foot
  cSphere(cw, -2.72, 0.34, 0, 0.46, 0.42, 0.58, blues[1]!, 1.06, 0.72, 0.06, 8, 5);
  cSphere(cw, 2.72, 0.34, 0, 0.46, 0.42, 0.58, blues[0]!, 1.06, 0.72, 0.06, 8, 5);
  for (let k = 0; k < 7; k++) {
    const sx = -2.35 + k * 0.78;
    cSphere(cw, sx, 0.07, 0.44 + (k % 2) * 0.07, 0.44, 0.17, 0.32, frost, 1.05, 0.82, 0.04, 7, 4);
  }
  return cw.geometry();
}

function buildFishingRigGeometry(): THREE.BufferGeometry {
  const cw = new ColorWriter();
  const iceTop = new THREE.Color(0xd9f1ff);
  const iceSide = new THREE.Color(0x9ac8ea);
  const snow = new THREE.Color(0xeaf4ff);
  const wood = new THREE.Color(0xb07a48);
  const woodDark = new THREE.Color(0x7a4f2c);
  const rod = new THREE.Color(0x9a6a3a);
  const line = new THREE.Color(0xdce9f2);
  for (let k = 0; k < 10; k++) {
    const a = (k / 10) * TAU + 0.2;
    const r = 0.83 + hash01(k, 3) * 0.08;
    cSphere(
      cw,
      Math.cos(a) * r,
      0.06 + hash01(k, 5) * 0.05,
      Math.sin(a) * r,
      0.2 + hash01(k, 7) * 0.1,
      0.12 + hash01(k, 11) * 0.06,
      0.18 + hash01(k, 13) * 0.09,
      k % 2 === 0 ? iceTop : iceSide,
      1.05,
      0.8,
      0.07,
      6,
      4
    );
  }
  for (let k = 0; k < 12; k++) {
    const a = (k / 12) * TAU + 0.35;
    const r = 1.04 + hash01(k, 19) * 0.16;
    cSphere(cw, Math.cos(a) * r, 0.05, Math.sin(a) * r, 0.22, 0.1, 0.2, snow, 1.04, 0.84, 0.02, 6, 4);
  }
  // little wooden stool beside the hole
  const sx = 0.95;
  const sz = 0.34;
  cFrustum(cw, sx, sz, 0.5, 0.575, 0.28, 0.26, 10, wood, 1.02, 1.08, 0, true, true);
  for (let k = 0; k < 3; k++) {
    const a = (k / 3) * TAU + 0.4;
    cPrism(
      cw,
      [sx + Math.cos(a) * 0.17, 0.52, sz + Math.sin(a) * 0.17],
      [sx + Math.cos(a) * 0.25, 0.02, sz + Math.sin(a) * 0.25],
      0.035,
      0.03,
      6,
      woodDark,
      1.04,
      0.86
    );
  }
  // fishing rod leaning over the hole
  cPrism(cw, [0.76, 0.06, 0.66], [0.22, 0.94, -0.4], 0.036, 0.022, 6, rod, 1.06, 0.92, 0, true, false);
  cPrism(cw, [0.22, 0.94, -0.4], [-0.12, 1.26, -0.66], 0.022, 0.013, 6, rod, 1.04, 0.94, 0, false, true);
  cPrism(cw, [0.78, 0.03, 0.68], [0.69, 0.18, 0.58], 0.042, 0.038, 6, woodDark, 0.98, 1.04, 0, true, true);
  cPrism(cw, [-0.12, 1.26, -0.66], [-0.16, 0.09, -0.2], 0.009, 0.009, 4, line, 1.0, 1.0, 0.22);
  cSphere(cw, -0.16, 0.075, -0.2, 0.056, 0.07, 0.056, new THREE.Color(0xff6b4a), 1.1, 0.8, 0.16, 6, 4);
  return cw.geometry();
}

function buildFishGeometry(): THREE.BufferGeometry {
  const cw = new ColorWriter();
  const body = new THREE.Color(0xff9a3c);
  const belly = new THREE.Color(0xffe3a6);
  const fin = new THREE.Color(0xff7a3a);
  const dark = new THREE.Color(0x2a2230);
  cSphere(cw, 0, 0, 0, 0.3, 0.19, 0.14, body, 1.14, 0.72, 0.12, 8, 5);
  cSphere(cw, 0.02, -0.055, 0.02, 0.22, 0.105, 0.125, belly, 1.06, 0.86, 0.06, 7, 4);
  cPrism(cw, [-0.26, 0.0, 0], [-0.52, 0.17, 0], 0.1, 0.015, 5, fin, 1.08, 0.94, 0.08);
  cPrism(cw, [-0.26, 0.0, 0], [-0.52, -0.16, 0], 0.1, 0.015, 5, fin, 1.02, 0.9, 0.06);
  cPrism(cw, [0.02, 0.15, 0], [-0.1, 0.31, 0], 0.065, 0.012, 5, fin, 1.06, 0.94, 0.08);
  cPrism(cw, [0.08, -0.02, 0.11], [-0.04, -0.14, 0.19], 0.05, 0.012, 5, fin, 1.04, 0.92, 0.06);
  cSphere(cw, 0.21, 0.055, 0.115, 0.038, 0.04, 0.03, dark, 1.0, 0.8, 0, 5, 4);
  return cw.geometry();
}

function buildTentGeometry(): THREE.BufferGeometry {
  const cw = new ColorWriter();
  const felt = new THREE.Color(0xf0e4cf);
  const roof = new THREE.Color(0xe7d6ba);
  const roofTrim = new THREE.Color(0x9a6a44);
  const wood = new THREE.Color(0x80593a);
  const woodDark = new THREE.Color(0x5c3e28);
  const dark = new THREE.Color(0x3b2e3c);
  const gold = new THREE.Color(0xf2c35c);
  const bands = [0xc8673a, 0xe0a13c, 0x3f8f96, 0xb5523e].map((h) => new THREE.Color(h));
  // snow skirt
  cFrustum(cw, 0, 0, 0.0, 0.14, 1.28, 1.16, 14, new THREE.Color(0xe8f2ff), 0.98, 1.06, 0.02, true, false);
  // felt wall and roof
  cFrustum(cw, 0, 0, 0.12, 1.08, 1.04, 1.0, 12, felt, 0.94, 1.03, 0, false, false, 0.1);
  cFrustum(cw, 0, 0, 1.04, 1.1, 1.12, 1.1, 12, roofTrim, 0.96, 1.05, 0.03, true, true, 0.1);
  cFrustum(cw, 0, 0, 1.08, 1.62, 1.24, 0.34, 12, roof, 0.88, 1.12, 0, false, false, 0.1);
  cFrustum(cw, 0, 0, 1.6, 1.8, 0.34, 0.24, 10, wood, 0.96, 1.06, 0.02, true, false, 0.1);
  cSphere(cw, 0, 1.9, 0, 0.11, 0.12, 0.11, gold, 1.12, 0.9, 0.4, 7, 4);
  // decorative felt bands with alternating warm colours and diamond motifs
  const sides = 12;
  for (let i = 0; i < sides; i++) {
    const a0 = 0.1 + (i / sides) * TAU;
    const a1 = 0.1 + ((i + 1) / sides) * TAU;
    const r = 1.035;
    const p = (a: number, y: number, rr: number): V3 => [Math.cos(a) * rr, y, Math.sin(a) * rr];
    const bc = bands[i % bands.length]!;
    const q0 = p(a0, 0.56, r);
    const q1 = p(a1, 0.56, r);
    const q2 = p(a1, 0.82, r);
    const q3 = p(a0, 0.82, r);
    const ref: V3 = [0, 0.69, 0];
    cw.tri(q0, q1, q2, bc, 1.0, 0.04, ref);
    cw.tri(q0, q2, q3, bc, 0.95, 0.04, ref);
    // diamond motif
    const mid = (a0 + a1) * 0.5;
    const dm: V3[] = [
      p(mid, 0.86, r + 0.012),
      p(mid + 0.11, 0.69, r + 0.012),
      p(mid, 0.52, r + 0.012),
      p(mid - 0.11, 0.69, r + 0.012),
    ];
    cw.tri(dm[0]!, dm[1]!, dm[2]!, gold, 1.05, 0.14, ref);
    cw.tri(dm[0]!, dm[2]!, dm[3]!, gold, 0.98, 0.14, ref);
  }
  // thin trim bands above and below the pattern
  cFrustum(cw, 0, 0, 0.5, 0.56, 1.045, 1.045, 12, woodDark, 0.96, 1.02, 0, false, false, 0.1);
  cFrustum(cw, 0, 0, 0.82, 0.88, 1.04, 1.03, 12, woodDark, 0.96, 1.02, 0, false, false, 0.1);
  // door facing +Z
  cSlab(cw, [0, 0.5, 1.03], [1, 0, 0], [0, 1, 0], [0, 0, 1], 0.36, 0.44, 0.05, wood, 1.0, 0.02);
  cSlab(cw, [0, 0.42, 1.075], [1, 0, 0], [0, 1, 0], [0, 0, 1], 0.26, 0.34, 0.035, dark, 0.7, 0);
  cSlab(cw, [0, 0.97, 1.12], [1, 0, 0], [0.94, 0.34, 0], [0, 0, 1], 0.44, 0.05, 0.16, bands[1]!, 0.95, 0.05);
  cPrism(cw, [0.36, 0.12, 1.08], [0.36, 0.92, 1.08], 0.06, 0.055, 6, bands[0]!, 1.02, 1.06, 0.04, true, true);
  // straps around the felt wall
  for (let k = 0; k < 4; k++) {
    const a = 0.1 + (k / 4) * TAU + 0.35;
    cPrism(
      cw,
      [Math.cos(a) * 1.05, 0.13, Math.sin(a) * 1.05],
      [Math.cos(a) * 1.02, 1.06, Math.sin(a) * 1.02],
      0.045,
      0.04,
      5,
      woodDark,
      0.98,
      1.04,
      0.02
    );
  }
  // lantern post + hanging lantern by the door
  cPrism(cw, [0.72, 0.04, 1.06], [0.72, 1.26, 1.06], 0.045, 0.038, 6, woodDark, 0.98, 1.06, 0.02, true, true);
  cPrism(cw, [0.7, 1.24, 1.06], [0.42, 1.34, 1.18], 0.034, 0.03, 5, woodDark, 1.02, 1.0, 0.02, true, true);
  cPrism(cw, [0.42, 1.34, 1.18], [0.42, 1.2, 1.18], 0.012, 0.012, 4, woodDark, 1.0, 1.0, 0);
  cSphere(cw, 0.42, 1.1, 1.18, 0.105, 0.14, 0.105, gold, 1.24, 1.0, 0.85, 6, 4);
  cSlab(cw, [0.42, 1.225, 1.18], [1, 0, 0], [0, 1, 0], [0, 0, 1], 0.09, 0.02, 0.09, woodDark, 0.9, 0);
  cSlab(cw, [0.42, 0.97, 1.18], [1, 0, 0], [0, 1, 0], [0, 0, 1], 0.08, 0.02, 0.08, woodDark, 0.9, 0);
  return cw.geometry();
}

function buildBrazierGeometry(): THREE.BufferGeometry {
  const cw = new ColorWriter();
  const bronze = new THREE.Color(0xb56a3c);
  const bronzeDark = new THREE.Color(0x7a4428);
  const rim = new THREE.Color(0xd99a5a);
  const coal = new THREE.Color(0x3a2a2e);
  const ember = new THREE.Color(0xff9a3c);
  const emberHot = new THREE.Color(0xffd27a);
  for (let k = 0; k < 3; k++) {
    const a = (k / 3) * TAU + 0.5;
    cPrism(
      cw,
      [Math.cos(a) * 0.34, 0.03, Math.sin(a) * 0.34],
      [Math.cos(a) * 0.2, 0.46, Math.sin(a) * 0.2],
      0.04,
      0.036,
      6,
      bronzeDark,
      0.96,
      1.02,
      0.02,
      true,
      true
    );
  }
  cFrustum(cw, 0, 0, 0.42, 0.74, 0.2, 0.45, 12, bronze, 0.86, 1.05, 0.07, false, true);
  cFrustum(cw, 0, 0, 0.72, 0.79, 0.47, 0.44, 12, rim, 1.02, 1.08, 0.16, true, false);
  cFrustum(cw, 0, 0, 0.76, 0.8, 0.38, 0.35, 10, coal, 0.8, 0.9, 0, true, false);
  const chunks: [number, number, number, number][] = [
    [0.0, 0.83, 0.0, 0.15],
    [0.15, 0.82, 0.08, 0.11],
    [-0.13, 0.81, 0.1, 0.1],
    [0.03, 0.81, -0.14, 0.1],
    [-0.12, 0.82, -0.1, 0.085],
  ];
  for (let i = 0; i < chunks.length; i++) {
    const c = chunks[i]!;
    cSphere(cw, c[0], c[1], c[2], c[3], c[3] * 0.8, c[3], i % 2 === 0 ? ember : emberHot, 1.16, 0.94, 0.95, 6, 4);
  }
  return cw.geometry();
}

function buildEchoSlabGeometry(): THREE.BufferGeometry {
  const g = new IceGeo();
  const hx = 0.9;
  const hz = 0.27;
  const y0 = 0.03;
  const y1 = 1.68;
  const c: [number, number][] = [
    [-hx, -hz],
    [hx, -hz],
    [hx, hz],
    [-hx, hz],
  ];
  const ref: V3 = [0, 0.86, 0];
  const low = c.map(([x, z]) => [x, y0, z] as V3);
  const mid = c.map(([x, z]) => [x, y1 - 0.12, z] as V3);
  const top = c.map(([x, z]) => [x * 0.94, y1, z * 0.9] as V3);
  for (let i = 0; i < 4; i++) {
    const i1 = (i + 1) % 4;
    g.quad(low[i]!, low[i1]!, mid[i1]!, mid[i]!, ref, 0.86 + 0.18 * hash01(i, 3), 0.92, 0.02, 0.02, 0.16, 0.16);
    g.quad(mid[i]!, mid[i1]!, top[i1]!, top[i]!, ref, 0.9 + 0.14 * hash01(i, 7), 0.96, 0.16, 0.16, 1, 1);
  }
  const topC: V3 = [0, y1 + 0.01, 0];
  const botC: V3 = [0, y0, 0];
  for (let i = 0; i < 4; i++) {
    const i1 = (i + 1) % 4;
    g.tri(top[i]!, top[i1]!, topC, ref, 0.96, 1, 1, 0.4);
    g.tri(low[i1]!, low[i]!, botC, ref, 0.8, 0.02, 0.02, 0.02);
  }
  return g.geometry();
}

function makeEchoTexture(): THREE.CanvasTexture {
  if (typeof document === 'undefined') {
    const data = new Uint8Array([255, 255, 255, 255]);
    const fallback = new THREE.DataTexture(data, 1, 1);
    fallback.needsUpdate = true;
    return fallback as unknown as THREE.CanvasTexture;
  }
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 448;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, 512, 448);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#f2feff';
  const lines = ['If you can read this,', 'it is spring.', 'If it is not spring,', 'please hold still.'];
  const ys = [112, 176, 274, 338];
  for (let i = 0; i < lines.length; i++) {
    let size = i === 0 || i === 2 ? 52 : 58;
    ctx.font = `700 ${size}px Fredoka, "DM Sans", system-ui, sans-serif`;
    while (ctx.measureText(lines[i]!).width > 448 && size > 20) {
      size -= 2;
      ctx.font = `700 ${size}px Fredoka, "DM Sans", system-ui, sans-serif`;
    }
    ctx.fillText(lines[i]!, 256, ys[i]!);
  }
  // little snowflakes around the corners
  ctx.strokeStyle = '#dcf8ff';
  ctx.lineWidth = 4;
  ctx.lineCap = 'round';
  const flake = (x: number, y: number, s: number): void => {
    for (let k = 0; k < 3; k++) {
      const a = (k / 3) * Math.PI;
      ctx.beginPath();
      ctx.moveTo(x - Math.cos(a) * s, y - Math.sin(a) * s);
      ctx.lineTo(x + Math.cos(a) * s, y + Math.sin(a) * s);
      ctx.stroke();
    }
  };
  flake(64, 58, 15);
  flake(448, 58, 15);
  flake(64, 392, 13);
  flake(448, 392, 13);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function buildFlatQuad(): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, -1, 1, 0, -1, 1, 0, 1, -1, 0, 1], 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
  geo.setIndex([0, 1, 2, 0, 2, 3]);
  return geo;
}

// --- rime crystal shader (frost marks on enemies) ---

const MARK_VERT = /* glsl */ `
attribute vec3 iPos;
attribute vec4 iParams;
attribute vec4 iState;
varying vec3 vNormalW;
varying vec3 vWorld;
varying vec3 vLocal;
varying float vSeed;
vec3 rotAxis(vec3 v, vec3 axis, float a) {
  float c = cos(a);
  float s = sin(a);
  return v * c + cross(axis, v) * s + axis * dot(axis, v) * (1.0 - c);
}
void main() {
  float sc = iParams.x;
  vec3 p = position * vec3(sc, sc * (0.9 + 0.3 * fract(iState.y * 7.13)), sc);
  vec3 n = normal;
  float tilt = iParams.z;
  float rad = iParams.y;
  vec3 axisX = vec3(1.0, 0.0, 0.0);
  p = rotAxis(p, axisX, tilt * 0.72);
  n = rotAxis(n, axisX, tilt * 0.72);
  float cs = cos(rad);
  float sn = sin(rad);
  p.xz = vec2(p.x * cs + p.z * sn, -p.x * sn + p.z * cs);
  n.xz = vec2(n.x * cs + n.z * sn, -n.x * sn + n.z * cs);
  vec3 wp = p + iPos;
  vWorld = wp;
  vNormalW = n;
  vLocal = position;
  vSeed = iState.y;
  gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
}
`;

const MARK_FRAG = /* glsl */ `
precision highp float;
uniform float uTime;
varying vec3 vNormalW;
varying vec3 vWorld;
varying vec3 vLocal;
varying float vSeed;
void main() {
  vec3 N = normalize(vNormalW);
  vec3 V = normalize(cameraPosition - vWorld);
  float ndl = max(dot(N, normalize(vec3(-0.42, 0.52, 0.74))), 0.0);
  float fres = pow(max(0.0, 1.0 - abs(dot(N, V))), 1.8);
  vec3 col = mix(vec3(0.2, 0.5, 0.9), vec3(0.72, 0.94, 1.0), smoothstep(0.1, 0.9, ndl));
  col = mix(col, vec3(0.98, 1.0, 1.0), smoothstep(0.55, 0.95, vLocal.y) * 0.75 + fres * 0.5);
  float pulse = 0.86 + 0.14 * sin(uTime * 3.4 + vSeed * 12.0);
  col *= pulse;
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

function buildRimeGeometry(): THREE.BufferGeometry {
  const g = new IceGeo();
  addFrustumY(g, 0, 0, 0.0, 0.52, 0.11, 0.17, 5, 3, 0, 0.25, 0.08);
  // pointed tip
  const sides = 5;
  const topY = 0.52;
  const r = 0.17;
  const tip: V3 = [0.02, 1.0, -0.01];
  const ref: V3 = [0, 0.72, 0];
  for (let i = 0; i < sides; i++) {
    const a0 = (i / sides) * TAU;
    const a1 = ((i + 1) / sides) * TAU;
    const p0: V3 = [Math.cos(a0) * r, topY, Math.sin(a0) * r];
    const p1: V3 = [Math.cos(a1) * r, topY, Math.sin(a1) * r];
    g.tri(p0, p1, tip, ref, 0.9 + 0.18 * hash01(i, 7), 0.25, 0.25, 1);
  }
  return g.geometry();
}

function buildFlatUnit(): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, -1, 1, 0, -1, 1, 0, 1, -1, 0, 1], 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
  geo.setIndex([0, 1, 2, 0, 2, 3]);
  return geo;
}

function buildDotsGeo(): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute(
    'position',
    new THREE.Float32BufferAttribute([-0.5, 0, -0.5, 0.5, 0, -0.5, 0.5, 0, 0.5, -0.5, 0, 0.5], 3)
  );
  geo.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
  geo.setIndex([0, 1, 2, 0, 2, 3]);
  return geo;
}

function buildVerticalQuad(): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
  geo.setIndex([0, 1, 2, 0, 2, 3]);
  return geo;
}

function wrapPi(a: number): number {
  while (a > Math.PI) a -= TAU;
  while (a < -Math.PI) a += TAU;
  return a;
}

interface IceInst {
  geo: THREE.InstancedBufferGeometry;
  mesh: THREE.Mesh;
  pos: THREE.InstancedBufferAttribute;
  state: THREE.InstancedBufferAttribute;
  misc: THREE.InstancedBufferAttribute;
  slide: THREE.InstancedBufferAttribute;
  glow: THREE.InstancedBufferAttribute;
}

function makeIceInst(base: THREE.BufferGeometry, mat: THREE.Material, cap: number): IceInst {
  const inst = makeInstanced(
    base,
    mat,
    [
      ['iPos', 3],
      ['iState', 4],
      ['iMisc', 4],
      ['iSlide', 4],
      ['iGlow', 4],
    ],
    cap
  );
  return {
    geo: inst.geo,
    mesh: inst.mesh,
    pos: inst.attrs.iPos as THREE.InstancedBufferAttribute,
    state: inst.attrs.iState as THREE.InstancedBufferAttribute,
    misc: inst.attrs.iMisc as THREE.InstancedBufferAttribute,
    slide: inst.attrs.iSlide as THREE.InstancedBufferAttribute,
    glow: inst.attrs.iGlow as THREE.InstancedBufferAttribute,
  };
}

function writeIce(
  inst: IceInst,
  i: number,
  x: number,
  y: number,
  z: number,
  sxz: number,
  sy: number,
  yaw: number,
  alpha: number,
  cracks: number,
  shake: number,
  seed: number,
  slideK: number,
  dirX: number,
  dirZ: number,
  lean: number,
  spin: number,
  glow: number,
  glowSeed: number,
  grow: number
): void {
  const pos = inst.pos.array as Float32Array;
  const st = inst.state.array as Float32Array;
  const mi = inst.misc.array as Float32Array;
  const sl = inst.slide.array as Float32Array;
  const gl = inst.glow.array as Float32Array;
  const o3 = i * 3;
  const o4 = i * 4;
  pos[o3] = x;
  pos[o3 + 1] = y;
  pos[o3 + 2] = z;
  st[o4] = alpha;
  st[o4 + 1] = cracks;
  st[o4 + 2] = shake;
  st[o4 + 3] = seed;
  mi[o4] = sxz;
  mi[o4 + 1] = sy;
  mi[o4 + 2] = yaw;
  mi[o4 + 3] = slideK;
  sl[o4] = dirX;
  sl[o4 + 1] = dirZ;
  sl[o4 + 2] = lean;
  sl[o4 + 3] = spin;
  gl[o4] = glow;
  gl[o4 + 1] = glowSeed;
  gl[o4 + 2] = grow;
  gl[o4 + 3] = 0;
}

function flushIce(inst: IceInst, count: number): void {
  inst.geo.instanceCount = count;
  inst.mesh.visible = count > 0;
  if (count > 0) {
    inst.pos.needsUpdate = true;
    inst.state.needsUpdate = true;
    inst.misc.needsUpdate = true;
    inst.slide.needsUpdate = true;
    inst.glow.needsUpdate = true;
  }
}

interface BlockTrack {
  kind: BlockKind;
  state: BlockState;
  age: number;
  total: number;
  lastLeft: number;
  cracks: number;
  hits: number;
  x: number;
  z: number;
  dirX: number;
  dirZ: number;
  yaw: number;
  spinDir: number;
  spinAngle: number;
  lean: number;
  slideK: number;
  trail: number;
  lastTrailX: number;
  lastTrailZ: number;
  sprayT: number;
  seen: number;
  launched: boolean;
  seed: number;
  sxz: number;
  sy: number;
  dripT: number;
  glowT: number;
}

export function createFrostViews(deps: ViewDeps): StageViews {
  const { scene, world, quality } = deps;
  const high = quality === 'high';
  const root = new THREE.Group();
  root.name = 'frost_views';
  scene.add(root);

  const uTime = { value: 0 };
  const rng = mulberry32(0x0f057a1);
  const tmpV = new THREE.Vector3();

  // --- ice blocks and sentinels ---
  const iceMat = new THREE.ShaderMaterial({
    uniforms: { uTime, uHull: { value: 0 }, uSent: { value: 0 } },
    vertexShader: ICE_VERT,
    fragmentShader: ICE_FRAG,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    side: THREE.FrontSide,
  });
  const hullMat = new THREE.ShaderMaterial({
    uniforms: { uTime, uHull: { value: 1 }, uSent: { value: 0 } },
    vertexShader: ICE_VERT,
    fragmentShader: ICE_HULL_FRAG,
    transparent: false,
    depthWrite: true,
    depthTest: true,
    side: THREE.BackSide,
  });
  const sentMat = iceMat.clone();
  sentMat.uniforms = { uTime, uHull: { value: 0 }, uSent: { value: 1 } };
  const sentHullMat = hullMat.clone();
  sentHullMat.uniforms = { uTime, uHull: { value: 1 }, uSent: { value: 1 } };
  const blocksIce = makeIceInst(buildBlockGeometry(), iceMat, MAX_BLOCKS);
  blocksIce.mesh.name = 'frost_blocks';
  blocksIce.mesh.renderOrder = 3.2;
  root.add(blocksIce.mesh);
  const blocksHull = makeIceInst(buildBlockGeometry(), hullMat, MAX_BLOCKS);
  blocksHull.mesh.renderOrder = 3.1;
  root.add(blocksHull.mesh);
  const sentIce = makeIceInst(buildSentinelGeometry(), sentMat, MAX_SENT);
  sentIce.mesh.name = 'frost_sentinels';
  sentIce.mesh.renderOrder = 3.2;
  root.add(sentIce.mesh);
  const sentHull = makeIceInst(buildSentinelGeometry(), sentHullMat, MAX_SENT);
  sentHull.mesh.renderOrder = 3.1;
  root.add(sentHull.mesh);

  // --- ice chunks (shatter, wall, crown) ---
  const chunkMat = new THREE.ShaderMaterial({
    uniforms: {},
    vertexShader: CHUNK_VERT,
    fragmentShader: CHUNK_FRAG,
    transparent: true,
    depthWrite: false,
    depthTest: true,
  });
  const chunkInst = makeInstanced(
    buildChunkGeometry(),
    chunkMat,
    [
      ['iPos', 3],
      ['iAxis', 4],
      ['iColor', 4],
      ['iState', 4],
    ],
    MAX_CHUNKS
  );
  chunkInst.mesh.name = 'frost_chunks';
  chunkInst.mesh.renderOrder = 5;
  root.add(chunkInst.mesh);
  const chPos = chunkInst.attrs.iPos!.array as Float32Array;
  const chAxis = chunkInst.attrs.iAxis!.array as Float32Array;
  const chCol = chunkInst.attrs.iColor!.array as Float32Array;
  const chState = chunkInst.attrs.iState!.array as Float32Array;
  const chActive = new Uint8Array(MAX_CHUNKS);
  const chPx = new Float32Array(MAX_CHUNKS);
  const chPy = new Float32Array(MAX_CHUNKS);
  const chPz = new Float32Array(MAX_CHUNKS);
  const chVx = new Float32Array(MAX_CHUNKS);
  const chVy = new Float32Array(MAX_CHUNKS);
  const chVz = new Float32Array(MAX_CHUNKS);
  const chAx = new Float32Array(MAX_CHUNKS);
  const chAy = new Float32Array(MAX_CHUNKS);
  const chAz = new Float32Array(MAX_CHUNKS);
  const chAng = new Float32Array(MAX_CHUNKS);
  const chSpin = new Float32Array(MAX_CHUNKS);
  const chScale = new Float32Array(MAX_CHUNKS);
  const chLife = new Float32Array(MAX_CHUNKS);
  const chMaxLife = new Float32Array(MAX_CHUNKS);
  const chCr = new Float32Array(MAX_CHUNKS);
  const chCg = new Float32Array(MAX_CHUNKS);
  const chCb = new Float32Array(MAX_CHUNKS);
  const chBounce = new Uint8Array(MAX_CHUNKS);
  let chCursor = 0;

  const spawnChunk = (
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    scale: number,
    life: number,
    cr: number,
    cg: number,
    cb: number
  ): void => {
    let idx = -1;
    for (let n = 0; n < MAX_CHUNKS; n++) {
      const i = (chCursor + n) % MAX_CHUNKS;
      if (!chActive[i]) {
        idx = i;
        chCursor = (i + 1) % MAX_CHUNKS;
        break;
      }
    }
    if (idx < 0) {
      idx = chCursor;
      chCursor = (chCursor + 1) % MAX_CHUNKS;
    }
    chActive[idx] = 1;
    chPx[idx] = x;
    chPy[idx] = y;
    chPz[idx] = z;
    chVx[idx] = vx;
    chVy[idx] = vy;
    chVz[idx] = vz;
    chAng[idx] = rng() * TAU;
    chSpin[idx] = (rng() - 0.5) * 13 * Math.max(0.5, scale);
    chScale[idx] = scale;
    chLife[idx] = life;
    chMaxLife[idx] = life;
    chBounce[idx] = 0;
    const axx = rng() - 0.5;
    const axy = rng() - 0.5;
    const axz = rng() - 0.5;
    const al = Math.hypot(axx, axy, axz) || 1;
    chAx[idx] = axx / al;
    chAy[idx] = axy / al;
    chAz[idx] = axz / al;
    chCr[idx] = cr;
    chCg[idx] = cg;
    chCb[idx] = cb;
  };

  const updateChunks = (dt: number): void => {
    let count = 0;
    for (let i = 0; i < MAX_CHUNKS; i++) {
      if (!chActive[i]) continue;
      const left = chLife[i]! - dt;
      if (left <= 0) {
        chActive[i] = 0;
        continue;
      }
      chLife[i] = left;
      chVy[i] = chVy[i]! - 16.5 * dt;
      const px = chPx[i]! + chVx[i]! * dt;
      let py = chPy[i]! + chVy[i]! * dt;
      const pz = chPz[i]! + chVz[i]! * dt;
      const gy = world.heightAt(px, pz) + 0.11 + chScale[i]! * 0.22;
      if (py <= gy && chVy[i]! < 0) {
        py = gy;
        if (chBounce[i] === 0 && chVy[i]! < -2.6) {
          chBounce[i] = 1;
          chVy[i] = -chVy[i]! * 0.28;
          chVx[i] = chVx[i]! * 0.6;
          chVz[i] = chVz[i]! * 0.6;
          chSpin[i] = chSpin[i]! * 0.55;
        } else {
          chVy[i] = 0;
          chBounce[i] = 2;
          const f = Math.exp(-4.2 * dt);
          chVx[i] = chVx[i]! * f;
          chVz[i] = chVz[i]! * f;
          chSpin[i] = chSpin[i]! * Math.exp(-3.2 * dt);
          if (Math.hypot(chVx[i]!, chVz[i]!) < 0.05) {
            chVx[i] = 0;
            chVz[i] = 0;
            chSpin[i] = 0;
          }
        }
      }
      chPx[i] = px;
      chPy[i] = py;
      chPz[i] = pz;
      chAng[i] = chAng[i]! + chSpin[i]! * dt;
      const t = 1 - left / chMaxLife[i]!;
      const alpha = t > 0.68 ? Math.max(0, 1 - (t - 0.68) / 0.32) : 1;
      const o3 = count * 3;
      const o4 = count * 4;
      chPos[o3] = px;
      chPos[o3 + 1] = py;
      chPos[o3 + 2] = pz;
      chAxis[o3] = chAx[i]!;
      chAxis[o3 + 1] = chAy[i]!;
      chAxis[o3 + 2] = chAz[i]!;
      chCol[o4] = chCr[i]!;
      chCol[o4 + 1] = chCg[i]!;
      chCol[o4 + 2] = chCb[i]!;
      chCol[o4 + 3] = 1;
      chState[o4] = chAng[i]!;
      chState[o4 + 1] = chScale[i]! * (0.86 + 0.14 * Math.min(1, (1 - t) * 6));
      chState[o4 + 2] = alpha;
      chState[o4 + 3] = i * 1.37;
      count++;
    }
    chunkInst.geo.instanceCount = count;
    chunkInst.mesh.visible = count > 0;
    if (count > 0) {
      chunkInst.attrs.iPos!.needsUpdate = true;
      chunkInst.attrs.iAxis!.needsUpdate = true;
      chunkInst.attrs.iColor!.needsUpdate = true;
      chunkInst.attrs.iState!.needsUpdate = true;
    }
  };

  // --- trails, rings, puffs, motes ---
  const trails = new StreakTrails();
  trails.mesh.name = 'frost_trails';
  root.add(trails.mesh);
  const rings = new EmberRingPool(16);
  rings.mesh.renderOrder = 2.2;
  rings.mesh.name = 'frost_rings';
  root.add(rings.mesh);
  const puffs = new EmberPuffField(high ? 280 : 120, 0x0f057a2);
  root.add(puffs.mesh);
  const motes = new MoteField(high ? 320 : 110, 0x0f057a3);
  root.add(motes.mesh);

  // --- ground glow pool ---
  const glowMat = new THREE.ShaderMaterial({
    uniforms: { uTime },
    vertexShader: FGLOW_VERT,
    fragmentShader: FGLOW_FRAG,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
  });
  const glowInst = makeInstanced(
    buildFlatUnit(),
    glowMat,
    [
      ['iPos', 3],
      ['iColor', 3],
      ['iDims', 4],
    ],
    MAX_GLOWS
  );
  glowInst.mesh.name = 'frost_glows';
  glowInst.mesh.renderOrder = 0.9;
  root.add(glowInst.mesh);
  const gPos = glowInst.attrs.iPos!.array as Float32Array;
  const gCol = glowInst.attrs.iColor!.array as Float32Array;
  const gDims = glowInst.attrs.iDims!.array as Float32Array;
  let glowCursor = 0;
  const addGlow = (
    x: number,
    z: number,
    radius: number,
    r: number,
    g: number,
    b: number,
    alpha: number,
    seed: number
  ): void => {
    if (glowCursor >= MAX_GLOWS || alpha <= 0.004) return;
    const o3 = glowCursor * 3;
    const o4 = glowCursor * 4;
    gPos[o3] = x;
    gPos[o3 + 1] = world.heightAt(x, z) + 0.072;
    gPos[o3 + 2] = z;
    gCol[o3] = r;
    gCol[o3 + 1] = g;
    gCol[o3 + 2] = b;
    gDims[o4] = radius;
    gDims[o4 + 1] = alpha;
    gDims[o4 + 2] = seed;
    gDims[o4 + 3] = 0;
    glowCursor++;
  };

  // --- ground shadows ---
  const shadowMat = new THREE.ShaderMaterial({
    uniforms: {},
    vertexShader: SHADOW_VERT,
    fragmentShader: SHADOW_FRAG,
    transparent: true,
    depthWrite: false,
    depthTest: true,
  });
  const shadowInst = makeInstanced(
    buildFlatUnit(),
    shadowMat,
    [
      ['iPos', 3],
      ['iDims', 4],
    ],
    MAX_SHADOWS
  );
  shadowInst.mesh.name = 'frost_shadows';
  shadowInst.mesh.renderOrder = 0.7;
  root.add(shadowInst.mesh);
  const sPos = shadowInst.attrs.iPos!.array as Float32Array;
  const sDims = shadowInst.attrs.iDims!.array as Float32Array;
  let shadowCursor = 0;
  const addShadow = (x: number, z: number, rx: number, rz: number, alpha: number, yaw = 0, lift = 0.058): void => {
    if (shadowCursor >= MAX_SHADOWS || alpha <= 0.004) return;
    const o3 = shadowCursor * 3;
    const o4 = shadowCursor * 4;
    sPos[o3] = x;
    sPos[o3 + 1] = world.heightAt(x, z) + lift;
    sPos[o3 + 2] = z;
    sDims[o4] = rx;
    sDims[o4 + 1] = rz;
    sDims[o4 + 2] = alpha;
    sDims[o4 + 3] = yaw;
    shadowCursor++;
  };

  // --- rime crystals (frost marks) ---
  const markMat = new THREE.ShaderMaterial({
    uniforms: { uTime },
    vertexShader: MARK_VERT,
    fragmentShader: MARK_FRAG,
  });
  const markInst = makeInstanced(
    buildRimeGeometry(),
    markMat,
    [
      ['iPos', 3],
      ['iParams', 4],
      ['iState', 4],
    ],
    MAX_MARKS
  );
  markInst.mesh.name = 'frost_rime';
  markInst.mesh.renderOrder = 3;
  root.add(markInst.mesh);
  const mkPos = markInst.attrs.iPos!.array as Float32Array;
  const mkPar = markInst.attrs.iParams!.array as Float32Array;
  const mkState = markInst.attrs.iState!.array as Float32Array;
  let mkCount = 0;

  // --- sigh snow streaks and direction arrows ---
  const streakGeoBase = buildFlatQuad();
  const streakBases = new Float32Array(MAX_STREAKS * 4);
  for (let i = 0; i < MAX_STREAKS; i++) {
    streakBases[i * 4] = hash01(i * 7 + 1, 3);
    streakBases[i * 4 + 1] = hash01(i * 5 + 2, 7);
    streakBases[i * 4 + 2] = hash01(i * 3 + 5, 11) * 2 - 1;
    streakBases[i * 4 + 3] = hash01(i * 11 + 3, 13);
  }
  const streakMat = new THREE.ShaderMaterial({
    uniforms: {
      uTime,
      uDir: { value: new THREE.Vector2(1, 0) },
      uPerp: { value: new THREE.Vector2(0, 1) },
      uCenter: { value: new THREE.Vector2(0, 0) },
      uSpan: { value: new THREE.Vector2(18, 17) },
      uStrength: { value: 0 },
      uVisFrac: { value: 1 },
      uSpeed: { value: 20 },
      uLen: { value: 3 },
      uWidth: { value: 0.1 },
    },
    vertexShader: STREAK_VERT,
    fragmentShader: STREAK_FRAG,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    side: THREE.DoubleSide,
  });
  const streakInst = makeInstanced(streakGeoBase, streakMat, [['iBase', 4]], MAX_STREAKS);
  const streakAttr = streakInst.attrs.iBase!;
  (streakAttr.array as Float32Array).set(streakBases);
  streakInst.geo.instanceCount = MAX_STREAKS;
  streakAttr.needsUpdate = true;
  streakInst.mesh.name = 'frost_sigh_streaks';
  streakInst.mesh.renderOrder = 0.76;
  streakInst.mesh.visible = false;
  root.add(streakInst.mesh);

  const arrowMat = new THREE.ShaderMaterial({
    uniforms: { uTime },
    vertexShader: ARROW_VERT,
    fragmentShader: ARROW_FRAG,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    side: THREE.DoubleSide,
  });
  const arrowInst = makeInstanced(
    buildFlatQuad(),
    arrowMat,
    [
      ['iPos', 3],
      ['iDirA', 4],
      ['iScale', 4],
    ],
    MAX_ARROWS
  );
  const arPos = arrowInst.attrs.iPos!.array as Float32Array;
  const arDir = arrowInst.attrs.iDirA!.array as Float32Array;
  const arScale = arrowInst.attrs.iScale!.array as Float32Array;
  arrowInst.mesh.name = 'frost_sigh_arrows';
  arrowInst.mesh.renderOrder = 0.74;
  arrowInst.mesh.visible = false;
  root.add(arrowInst.mesh);

  // --- sentinel rings, launch spots and aim lines ---
  const guideMat = new THREE.ShaderMaterial({
    uniforms: { uTime },
    vertexShader: GUIDE_VERT,
    fragmentShader: GUIDE_FRAG,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const guideInst = makeInstanced(
    buildFlatUnit(),
    guideMat,
    [
      ['iPos', 3],
      ['iDir', 4],
      ['iParams', 4],
    ],
    MAX_GUIDES
  );
  guideInst.mesh.name = 'frost_guides';
  guideInst.mesh.renderOrder = 0.9;
  root.add(guideInst.mesh);
  const guPos = guideInst.attrs.iPos!.array as Float32Array;
  const guDir = guideInst.attrs.iDir!.array as Float32Array;
  const guPar = guideInst.attrs.iParams!.array as Float32Array;
  let guideCursor = 0;
  const addGuide = (
    kind: number,
    x: number,
    z: number,
    dirX: number,
    dirZ: number,
    halfW: number,
    halfL: number,
    fill: number,
    bright: number
  ): void => {
    if (guideCursor >= MAX_GUIDES) return;
    const i = guideCursor++;
    guPos[i * 3] = x;
    guPos[i * 3 + 1] = world.heightAt(x, z) + 0.05 + i * 0.001;
    guPos[i * 3 + 2] = z;
    guDir[i * 4] = dirX;
    guDir[i * 4 + 1] = dirZ;
    guDir[i * 4 + 2] = halfW;
    guDir[i * 4 + 3] = halfL;
    guPar[i * 4] = kind;
    guPar[i * 4 + 1] = fill;
    guPar[i * 4 + 2] = bright;
  };

  const glintMat = new THREE.ShaderMaterial({
    uniforms: { uTime, uPos: { value: new THREE.Vector3() }, uSize: { value: new THREE.Vector2(0.6, 0.6) } },
    vertexShader: ORB_VERT,
    fragmentShader: GLINT_FRAG,
    transparent: true,
    depthWrite: false,
  });
  const glintMesh = new THREE.Mesh(buildVerticalQuad(), glintMat);
  glintMesh.name = 'frost_heavy_glint';
  glintMesh.frustumCulled = false;
  glintMesh.renderOrder = 3.4;
  glintMesh.visible = false;
  root.add(glintMesh);

  // --- heavy hit slide arrow ---
  const dotsMat = new THREE.ShaderMaterial({
    uniforms: { uTime, uAlpha: { value: 0 } },
    vertexShader: DOTS_VERT,
    fragmentShader: DOTS_FRAG,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    side: THREE.DoubleSide,
  });
  const dotsMesh = new THREE.Mesh(buildDotsGeo(), dotsMat);
  dotsMesh.name = 'frost_slide_arrow';
  dotsMesh.frustumCulled = false;
  dotsMesh.renderOrder = 0.8;
  dotsMesh.visible = false;
  root.add(dotsMesh);

  // --- Long Winter overlay and sunrise ---
  const winterMat = new THREE.ShaderMaterial({
    uniforms: {
      uTime,
      uSpots: { value: [new THREE.Vector4(), new THREE.Vector4(), new THREE.Vector4()] },
      uCreep: { value: 0 },
      uWarm: { value: 0 },
      uBite: { value: 0 },
    },
    vertexShader: WINTER_VERT,
    fragmentShader: WINTER_FRAG,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    side: THREE.DoubleSide,
  });
  const winterMesh = new THREE.Mesh(buildFlatUnit(), winterMat);
  winterMesh.name = 'frost_winter';
  winterMesh.frustumCulled = false;
  winterMesh.renderOrder = 0.92;
  winterMesh.visible = false;
  root.add(winterMesh);

  // --- ice left by the sigh ---
  const sighIceMat = new THREE.ShaderMaterial({
    uniforms: { uTime, uCreep: { value: 0 } },
    vertexShader: WINTER_VERT,
    fragmentShader: SIGH_ICE_FRAG,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    side: THREE.DoubleSide,
  });
  const iceMesh = new THREE.Mesh(winterMesh.geometry, sighIceMat);
  iceMesh.name = 'frost_sigh_ice';
  iceMesh.frustumCulled = false;
  iceMesh.renderOrder = 0.91;
  iceMesh.visible = false;
  root.add(iceMesh);
  let iceEase = 0;

  const sunriseMat = new THREE.ShaderMaterial({
    uniforms: { uTime, uAlpha: { value: 0 } },
    vertexShader: WINTER_VERT,
    fragmentShader: SUNRISE_FRAG,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
  const sunriseMesh = new THREE.Mesh(buildFlatUnit(), sunriseMat);
  sunriseMesh.name = 'frost_sunrise';
  sunriseMesh.frustumCulled = false;
  sunriseMesh.renderOrder = 0.88;
  sunriseMesh.visible = false;
  root.add(sunriseMesh);

  const blizzard = createFrostBlizzard(quality);
  root.add(blizzard.root);

  // --- props ---
  const propMat = createPropMaterial();
  const propMat2 = createPropMaterial();

  const snowGeo = buildSnowmanGeometry();
  const snowmanRoot = new THREE.Group();
  snowmanRoot.name = 'frost_snowman';
  const snowmanMesh = new THREE.Mesh(snowGeo, propMat);
  snowmanMesh.frustumCulled = false;
  snowmanRoot.add(snowmanMesh);
  snowmanRoot.visible = false;
  root.add(snowmanRoot);

  const wallGeo = buildWallGeometry();
  const wallRoot = new THREE.Group();
  wallRoot.name = 'frost_wall';
  const wallMesh = new THREE.Mesh(wallGeo, propMat2);
  wallMesh.frustumCulled = false;
  wallRoot.add(wallMesh);
  wallRoot.visible = false;
  root.add(wallRoot);

  // --- curios ---
  const fishRoot = new THREE.Group();
  fishRoot.name = 'frost_fishing_hole';
  fishRoot.visible = false;
  root.add(fishRoot);
  const fishingRig = new THREE.Mesh(buildFishingRigGeometry(), propMat);
  fishingRig.frustumCulled = false;
  fishRoot.add(fishingRig);
  const holeMat = new THREE.ShaderMaterial({
    uniforms: { uTime, uAgitate: { value: 0 }, uSplash: { value: 0 } },
    vertexShader: HOLE_VERT,
    fragmentShader: HOLE_FRAG,
    transparent: true,
    depthWrite: false,
    depthTest: true,
  });
  const holeWater = new THREE.Mesh(new THREE.CircleGeometry(0.7, 28), holeMat);
  holeWater.rotation.x = -Math.PI / 2;
  holeWater.position.y = 0.045;
  holeWater.renderOrder = 1.1;
  fishRoot.add(holeWater);
  const fishMesh = new THREE.Mesh(buildFishGeometry(), propMat2);
  fishMesh.frustumCulled = false;
  fishMesh.visible = false;
  fishRoot.add(fishMesh);

  const tentRoot = new THREE.Group();
  tentRoot.name = 'frost_wool_tent';
  tentRoot.visible = false;
  root.add(tentRoot);
  const tentMesh = new THREE.Mesh(buildTentGeometry(), propMat);
  tentMesh.frustumCulled = false;
  tentRoot.add(tentMesh);
  const brazierMesh = new THREE.Mesh(buildBrazierGeometry(), propMat);
  brazierMesh.frustumCulled = false;
  brazierMesh.position.set(0.05, 0, 1.86);
  tentRoot.add(brazierMesh);
  const orbMat = new THREE.ShaderMaterial({
    uniforms: {
      uTime,
      uPos: { value: new THREE.Vector3() },
      uSize: { value: new THREE.Vector2(1.3, 1.4) },
      uAlpha: { value: 0 },
      uSeed: { value: 2.3 },
    },
    vertexShader: ORB_VERT,
    fragmentShader: ORB_FRAG,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
  });
  const orbMesh = new THREE.Mesh(buildVerticalQuad(), orbMat);
  orbMesh.name = 'frost_ember_orb';
  orbMesh.frustumCulled = false;
  orbMesh.renderOrder = 5;
  orbMesh.visible = false;
  root.add(orbMesh);

  // --- echo slab ---
  const echoRoot = new THREE.Group();
  echoRoot.name = 'frost_echo';
  root.add(echoRoot);
  const echoIceMat = new THREE.ShaderMaterial({
    uniforms: { uTime, uGlow: { value: 0.3 } },
    vertexShader: ECHO_ICE_VERT,
    fragmentShader: ECHO_ICE_FRAG,
    transparent: true,
    depthWrite: false,
    depthTest: true,
  });
  const echoIce = new THREE.Mesh(buildEchoSlabGeometry(), echoIceMat);
  echoIce.frustumCulled = false;
  echoIce.renderOrder = 3.4;
  echoRoot.add(echoIce);
  const echoTex = makeEchoTexture();
  const echoTextMat = new THREE.ShaderMaterial({
    uniforms: { uMap: { value: echoTex }, uTime, uGlow: { value: 0.4 } },
    vertexShader: ECHO_TEXT_VERT,
    fragmentShader: ECHO_TEXT_FRAG,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
  });
  const echoPlane = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 1.32), echoTextMat);
  echoPlane.position.set(0, 0.95, 0.3);
  echoPlane.renderOrder = 3.6;
  echoRoot.add(echoPlane);

  // --- transient state ---
  const tracks = new Map<number, BlockTrack>();
  const removedIds: number[] = [];
  const marksPrev = new Map<number, number>();
  let time = 0;
  let frame = 0;
  let disposed = false;
  let prevWallBroken = false;
  let snowPopT = 10;
  let prevSnowX = FROST_SNOWMAN.x;
  let prevSnowZ = FROST_SNOWMAN.z;
  let snowLean = 0;
  let prevFishUsed = false;
  let prevTentUsed = false;
  let fishJumpT = -1;
  let fishIdleT = 0;
  let tentMoteAccum = 0;
  let echoMoteAccum = 0;
  let echoGlow = 0;
  let queenRoot: THREE.Object3D | null = null;
  let queenState: {
    queenCrown?: number;
    queenEyes?: number;
    queenFreed?: number;
  } | null = null;
  let prevQueen = false;
  let prevCrown = 3;
  let prevFreed = false;
  let freedT = 0;
  let freedBursts = 0;
  let winterEase = 0;
  let prevWinterT = -1;
  let prevWinterActive = false;
  let biteFlash = 0;
  let winterAccum = 0;
  let freedAccum = 0;

  const findEnemy = (game: GameLike, id: number): EnemyState | null => {
    const list = game.enemies;
    if (!list) return null;
    for (let i = 0; i < list.length; i++) if (list[i]!.id === id) return list[i]!;
    return null;
  };

  const findQueenState = (): void => {
    if (queenRoot && queenRoot.parent) {
      if (queenState) return;
    }
    queenRoot = scene.getObjectByName('creature:frostQueen') ?? null;
    queenState = null;
    if (!queenRoot) return;
    queenRoot.traverse((obj) => {
      if (queenState) return;
      const st = (obj.userData as { creatureState?: typeof queenState }).creatureState;
      if (st) queenState = st;
    });
  };

  const arenaInfo = { cx: 0, cz: 0, R: 1 };
  const fillArena = (game: GameLike): { cx: number; cz: number; R: number } => {
    const isletIdx = Number.isFinite(game.islet) ? game.islet! : 0;
    const def = FROST_ISLET_DEFS[isletIdx] ?? FROST_ISLET_DEFS[1]!;
    arenaInfo.cx = Number.isFinite(game.arenaCenterX) ? game.arenaCenterX! : def.x;
    arenaInfo.cz = Number.isFinite(game.arenaCenterZ) ? game.arenaCenterZ! : def.z;
    arenaInfo.R = Number.isFinite(game.arenaRadius) ? game.arenaRadius! : def.arenaRadius;
    return arenaInfo;
  };

  const spawnMist = (x: number, z: number, count: number, spread: number, size: number, up: number): void => {
    const gy = world.heightAt(x, z);
    for (let i = 0; i < count; i++) {
      const a = rng() * TAU;
      const r = spread * (0.25 + rng() * 0.75);
      puffs.spawn(
        x + Math.cos(a) * r,
        gy + 0.14 + rng() * 0.22 * up,
        z + Math.sin(a) * r,
        Math.cos(a) * (0.4 + rng() * 1.1) + (rng() - 0.5) * 0.5,
        0.5 + rng() * 0.9 * up,
        Math.sin(a) * (0.4 + rng() * 1.1) + (rng() - 0.5) * 0.5,
        0.38 + rng() * 0.42,
        size * (0.3 + rng() * 0.22),
        size * (0.9 + rng() * 0.5),
        0.86,
        0.94,
        1.0,
        0.3 + rng() * 0.16,
        1.2,
        0.09,
        0.1
      );
    }
  };

  const spawnFlakes = (
    x: number,
    y: number,
    z: number,
    count: number,
    spread: number,
    speed: number,
    size: number
  ): void => {
    for (let i = 0; i < count; i++) {
      const a = rng() * TAU;
      const r = spread * rng();
      const sp = speed * (0.4 + rng() * 0.8);
      motes.spawn(
        x + Math.cos(a) * r,
        y + (rng() - 0.3) * 0.5,
        z + Math.sin(a) * r,
        Math.cos(a) * sp,
        0.5 + rng() * sp * 0.9,
        Math.sin(a) * sp,
        0.45 + rng() * 0.6,
        size * (0.6 + rng() * 0.7),
        0.72 + rng() * 0.2,
        0.95,
        1.0,
        -3.2,
        0.8,
        0.25
      );
    }
  };

  const spawnShatter = (game: GameLike, x: number, z: number): void => {
    const gy = world.heightAt(x, z);
    const R = hasBoon(game, 'avalanche') ? RULE_TUNING.boon.avalancheRadius : RULE_TUNING.block.shatterRadius;
    rings.spawn(x, gy + 0.12, z, 0.34, R, 0.16, 0.48, 0xffffff, 0.98, true);
    rings.spawn(x, gy + 0.115, z, 0.2, R * 0.72, 0.09, 0.36, 0xb8edff, 0.72, false);
    const n = high ? 13 : 7;
    const a0 = rng() * TAU;
    for (let i = 0; i < n; i++) {
      const a = a0 + (i / n) * TAU + (rng() - 0.5) * 0.5;
      const sp = 2.2 + rng() * 4.2;
      const pale = i % 3 !== 0;
      spawnChunk(
        x + Math.cos(a) * 0.25,
        gy + 0.55 + rng() * 0.55,
        z + Math.sin(a) * 0.25,
        Math.cos(a) * sp,
        3.4 + rng() * 4.2,
        Math.sin(a) * sp,
        0.32 + rng() * 0.28,
        0.95 + rng() * 0.55,
        pale ? 0.66 : 0.44,
        pale ? 0.9 : 0.76,
        pale ? 1.0 : 1.0
      );
    }
    spawnMist(x, z, high ? 6 : 3, 1.2, 1.05, 1.0);
    spawnFlakes(x, gy + 0.7, z, high ? 18 : 8, 1.0, 2.6, 0.11);
  };

  /** A block breaking on the Queen: big slabs fly back and up, smaller ones all around. */
  const spawnSmash = (boss: QueenLike, x: number, z: number): void => {
    const gy = world.heightAt(x, z);
    const l = Math.hypot(x - boss.x, z - boss.z) || 1;
    const back = Math.atan2((z - boss.z) / l, (x - boss.x) / l);
    rings.spawn(x, gy + 0.14, z, 0.5, 5.2, 0.34, 0.6, 0xffffff, 1, true);
    rings.spawn(x, gy + 0.13, z, 0.3, 3.6, 0.2, 0.5, 0x9fe4ff, 0.9, false);
    const n = high ? 34 : 16;
    for (let i = 0; i < n; i++) {
      const slab = i % 3 === 0;
      const a = slab ? back + (rng() - 0.5) * 2.2 : rng() * TAU;
      const sp = slab ? 4 + rng() * 5 : 3 + rng() * 7;
      const pale = i % 2 === 0;
      spawnChunk(
        x + Math.cos(a) * 0.4,
        gy + 0.5 + rng() * 1.7,
        z + Math.sin(a) * 0.4,
        Math.cos(a) * sp,
        (slab ? 5 : 3.5) + rng() * 5,
        Math.sin(a) * sp,
        slab ? 0.62 + rng() * 0.36 : 0.26 + rng() * 0.26,
        1.1 + rng() * 0.6,
        pale ? 0.72 : 0.42,
        pale ? 0.93 : 0.74,
        1.0
      );
    }
    spawnMist(x, z, high ? 12 : 5, 2.0, 1.5, 1.4);
    spawnFlakes(x, gy + 1.3, z, high ? 34 : 14, 1.4, 5, 0.14);
    addGlow(x, z, 4.5, 0.7, 0.92, 1.0, 1, 0);
  };

  const spawnThaw = (x: number, z: number): void => {
    const gy = world.heightAt(x, z);
    spawnMist(x, z, high ? 4 : 2, 0.8, 0.8, 0.8);
    spawnFlakes(x, gy + 0.6, z, high ? 7 : 4, 0.7, 1.2, 0.1);
  };

  const spawnCrumble = (x: number, z: number): void => {
    const gy = world.heightAt(x, z);
    spawnMist(x, z, high ? 5 : 2, 0.8, 0.9, 0.9);
    spawnFlakes(x, gy + 0.9, z, high ? 10 : 5, 0.75, 1.6, 0.11);
    const n = high ? 7 : 3;
    for (let i = 0; i < n; i++) {
      const a = rng() * TAU;
      spawnChunk(
        x + Math.cos(a) * 0.25,
        gy + 0.7 + rng() * 0.7,
        z + Math.sin(a) * 0.25,
        Math.cos(a) * 1.6,
        1.2 + rng() * 1.8,
        Math.sin(a) * 1.6,
        0.18 + rng() * 0.14,
        0.55 + rng() * 0.3,
        0.52,
        0.8,
        1.0
      );
    }
  };

  const spawnWallBurst = (x: number, z: number): void => {
    const wx = Math.cos(FROST_WALL.dir);
    const wz = Math.sin(FROST_WALL.dir);
    const px = -wz;
    const pz = wx;
    const gy = world.heightAt(x, z);
    rings.spawn(x, gy + 0.14, z, 0.6, 2.9, 0.2, 0.52, 0xffffff, 0.96, true);
    rings.spawn(x, gy + 0.13, z, 0.4, 2.1, 0.11, 0.42, 0xb8edff, 0.75, false);
    const n = high ? 20 : 10;
    for (let i = 0; i < n; i++) {
      const lx = (rng() - 0.5) * 5.0;
      const side = lx >= 0 ? 1 : -1;
      const dark = rng() < 0.4;
      spawnChunk(
        x + px * lx,
        gy + 0.35 + rng() * 2.0,
        z + pz * lx,
        px * side * (1.2 + rng() * 2.6) + wx * (rng() - 0.5) * 2.4,
        1.4 + rng() * 4.0,
        pz * side * (1.2 + rng() * 2.6) + wz * (rng() - 0.5) * 2.4,
        0.4 + rng() * 0.36,
        1.0 + rng() * 0.55,
        dark ? 0.2 : 0.32,
        dark ? 0.46 : 0.64,
        dark ? 0.9 : 1.0
      );
    }
    spawnMist(x, z, high ? 8 : 4, 2.0, 1.25, 1.0);
    spawnFlakes(x, gy + 1.2, z, high ? 22 : 9, 2.2, 3.0, 0.13);
  };

  const spawnCrownChunks = (boss: QueenLike, count: number): void => {
    const gy = world.heightAt(boss.x, boss.z);
    const h = Number.isFinite(boss.height) && boss.height > 0 ? boss.height : 4.6;
    const yaw = Number.isFinite(boss.yaw) ? boss.yaw : 0;
    const cy = gy + h * 0.9;
    for (let i = 0; i < count; i++) {
      const ang = yaw + Math.PI + (rng() - 0.5) * 2.8;
      const sp = 1.5 + rng() * 2.4;
      spawnChunk(
        boss.x + Math.sin(yaw) * (rng() - 0.5) * 0.5,
        cy + rng() * 0.35,
        boss.z + Math.cos(yaw) * (rng() - 0.5) * 0.5,
        Math.sin(ang) * sp,
        1.6 + rng() * 2.8,
        Math.cos(ang) * sp,
        0.26 + rng() * 0.2,
        1.15 + rng() * 0.5,
        0.68,
        0.9,
        1.0
      );
    }
    for (let i = 0; i < (high ? 10 : 5); i++) {
      const a = rng() * TAU;
      const r = 0.3 + rng() * 0.7;
      motes.spawn(
        boss.x + Math.cos(a) * r,
        cy + (rng() - 0.5) * 0.7,
        boss.z + Math.sin(a) * r,
        Math.cos(a) * (0.6 + rng() * 1.4),
        0.5 + rng() * 1.6,
        Math.sin(a) * (0.6 + rng() * 1.4),
        0.5 + rng() * 0.5,
        0.1 + rng() * 0.08,
        0.9,
        0.97,
        1.0,
        -3.5,
        0.6,
        0.3
      );
    }
  };

  const splashAt = (x: number, z: number, big: boolean): void => {
    const gy = world.heightAt(x, z);
    rings.spawn(x, gy + 0.09, z, 0.12, big ? 0.95 : 0.55, big ? 0.09 : 0.06, 0.5, 0xd6f3ff, 0.9, false);
    for (let i = 0; i < (high ? (big ? 10 : 5) : 3); i++) {
      const a = rng() * TAU;
      const sp = (big ? 1.4 : 0.8) + rng() * 1.3;
      motes.spawn(
        x + Math.cos(a) * 0.1,
        gy + 0.12,
        z + Math.sin(a) * 0.1,
        Math.cos(a) * sp,
        (big ? 2.2 : 1.3) + rng() * 2.2,
        Math.sin(a) * sp,
        0.45 + rng() * 0.35,
        0.08 + rng() * 0.06,
        0.62,
        0.9,
        1.0,
        -9.5,
        0.4,
        0
      );
    }
    if (big) spawnMist(x, z, high ? 3 : 1, 0.4, 0.7, 1.2);
  };

  const syncBlocks = (game: GameLike, blocks: readonly BlockView[], dt: number): void => {
    frame++;
    let countB = 0;
    let countS = 0;
    const ac = fillArena(game);
    for (let bi = 0; bi < blocks.length; bi++) {
      const block = blocks[bi]!;
      if (block.kind === 'snowman') continue;
      let tr = tracks.get(block.id);
      if (!tr) {
        const isSent = block.kind === 'sentinel';
        let sxz: number;
        let sy: number;
        let yaw: number;
        let total: number = RULE_TUNING.sentinel.wakeTime;
        if (isSent) {
          const s = block.radius / SENTINEL_SCALE;
          sxz = s;
          sy = s;
          yaw = Math.atan2(ac.cx - block.x, ac.cz - block.z) + (hash01(block.id * 13 + 1, 3) - 0.5) * 1.4;
        } else {
          const e = findEnemy(game, block.enemyId);
          const W = Math.max((e?.radius ?? block.radius) * 1.18, 0.56);
          const H = (e?.height ?? 1.55) + 0.42;
          sxz = W / 0.95;
          sy = H / 0.93;
          total = hasBoon(game, 'deepFreeze')
            ? RULE_TUNING.boon.deepFreezeTime
            : e?.elite
              ? RULE_TUNING.freeze.eliteTime
              : RULE_TUNING.freeze.enemyTime;
          yaw = hash01(block.id * 7 + 3, 5) * TAU;
        }
        tr = {
          kind: block.kind,
          state: block.state,
          age: 0,
          total,
          lastLeft: clamp(block.left, 0, 1),
          cracks: block.cracks,
          hits: block.hits,
          x: block.x,
          z: block.z,
          dirX: 0,
          dirZ: 1,
          yaw,
          spinDir: hash01(block.id * 5 + 9, 7) > 0.5 ? 1 : -1,
          spinAngle: 0,
          lean: 0,
          slideK: 0,
          trail: -1,
          lastTrailX: block.x,
          lastTrailZ: block.z,
          sprayT: 0,
          seen: frame,
          launched: false,
          seed: hash01(block.id * 3 + 1, 11) * 10,
          sxz,
          sy,
          dripT: 0,
          glowT: 0,
        };
        tracks.set(block.id, tr);
        if (block.kind === 'sentinel') {
          const gy = world.heightAt(block.x, block.z);
          rings.spawn(block.x, gy + 0.12, block.z, 0.25, block.radius * 1.5, 0.14, 0.36, 0xd9ccff, 0.85, false);
          spawnMist(block.x, block.z, high ? 5 : 2, 0.6, 0.75, 1.2);
          spawnFlakes(block.x, gy + 0.8, block.z, high ? 8 : 4, 0.6, 1.4, 0.1);
        }
      }
      tr.seen = frame;
      tr.age += dt;
      tr.state = block.state;
      tr.x = block.x;
      tr.z = block.z;
      const left = clamp(block.left, 0, 1);
      if (left < tr.lastLeft - 1e-4 && dt > 0) {
        // left falls linearly with time: recover the duration to know the last second
        const est = clamp(dt / (tr.lastLeft - left), 0.6, 9);
        tr.total = clamp(tr.total * 0.75 + est * 0.25, 0.6, 9);
      }
      tr.lastLeft = left;
      const remaining = left * tr.total;
      let shake = 0;
      if (block.kind === 'enemy' && block.state === 'rest' && remaining < 1.0) {
        shake = smoothstep(1.0, 0.08, remaining);
        tr.dripT += dt * (high ? 22 : 10) * (0.35 + 0.65 * shake);
        while (tr.dripT > 1) {
          tr.dripT -= 1;
          const a = rng() * TAU;
          const rr = block.radius * (0.85 + rng() * 0.35);
          const px = block.x + Math.cos(a) * rr;
          const pz = block.z + Math.sin(a) * rr;
          motes.spawn(
            px,
            world.heightAt(px, pz) + 0.5 + rng() * 0.8,
            pz,
            0,
            0,
            0,
            0.42 + rng() * 0.18,
            0.07 + rng() * 0.045,
            0.62,
            0.9,
            1.0,
            -8.5,
            0.1,
            0
          );
        }
      }
      let sentGlow = 0;
      if (block.kind === 'sentinel' && block.state === 'rest') {
        sentGlow = Math.pow(clamp(1 - left / 0.6, 0, 1), 1.25);
        if (sentGlow > 0.02) {
          tr.glowT += dt * (high ? 36 : 16) * sentGlow;
          while (tr.glowT > 1) {
            tr.glowT -= 1;
            const a = rng() * TAU;
            const rr = block.radius * (0.45 + rng() * 0.55);
            const px = block.x + Math.cos(a) * rr;
            const pz = block.z + Math.sin(a) * rr;
            const gy = world.heightAt(px, pz);
            motes.spawn(
              px,
              gy + 0.08 + rng() * 0.25,
              pz,
              Math.cos(a) * 0.25,
              0.9 + rng() * 1.5,
              Math.sin(a) * 0.25,
              0.6 + rng() * 0.5,
              0.13 + rng() * 0.1,
              0.66 - rng() * 0.14,
              0.36,
              1.0,
              0.2,
              0.5,
              0.4
            );
            puffs.spawn(
              px,
              gy + 0.12,
              pz,
              0,
              1.0 + rng() * 0.5,
              0,
              0.5,
              0.16,
              0.62,
              0.55,
              0.32,
              1.0,
              0.34 * sentGlow,
              0.8,
              0.2,
              0.4
            );
          }
          addGlow(block.x, block.z, block.radius * 2.7, 0.56, 0.34, 1.0, sentGlow * 0.62, block.id * 0.7);
        }
      }
      if (block.kind === 'sentinel' && block.state === 'rest') {
        const waking = clamp(1 - left / 0.6, 0, 1);
        const r = block.radius * 2.0;
        addGuide(0, block.x, block.z, 0, 1, r, r, waking, 0);
      }
      if (block.state === 'slide') {
        if (!tr.launched) {
          tr.launched = true;
          tr.trail = trails.begin(block.x, block.z, Math.max(0.55, block.radius * 1.55), time);
          tr.lastTrailX = block.x;
          tr.lastTrailZ = block.z;
        }
        const spd = Math.hypot(block.vx, block.vz);
        if (spd > 0.2) {
          tr.dirX = block.vx / spd;
          tr.dirZ = block.vz / spd;
        }
        tr.slideK = Math.min(1, tr.slideK + dt / 0.14);
        tr.lean = Math.min(0.2, tr.lean + dt * 1.9);
        tr.spinAngle += tr.spinDir * dt * 1.5;
        if (tr.trail >= 0 && Math.hypot(block.x - tr.lastTrailX, block.z - tr.lastTrailZ) > 0.42) {
          trails.push(tr.trail, block.x, block.z, time);
          tr.lastTrailX = block.x;
          tr.lastTrailZ = block.z;
        }
        tr.sprayT += dt;
        const gap = high ? 0.022 : 0.05;
        while (tr.sprayT > gap) {
          tr.sprayT -= gap;
          const gy = world.heightAt(block.x, block.z);
          const side = (rng() - 0.5) * 2;
          const px = block.x - tr.dirX * (block.radius * (0.6 + rng() * 0.5)) - tr.dirZ * side * block.radius * 0.7;
          const pz = block.z - tr.dirZ * (block.radius * (0.6 + rng() * 0.5)) + tr.dirX * side * block.radius * 0.7;
          puffs.spawn(
            px,
            gy + 0.14 + rng() * 0.16,
            pz,
            -tr.dirX * (1.0 + rng() * 1.8) - tr.dirZ * side * 1.2 + (rng() - 0.5) * 0.5,
            0.55 + rng() * 0.95,
            -tr.dirZ * (1.0 + rng() * 1.8) + tr.dirX * side * 1.2 + (rng() - 0.5) * 0.5,
            0.34 + rng() * 0.38,
            0.26,
            0.66 + rng() * 0.34,
            0.93,
            0.97,
            1.0,
            0.3 + rng() * 0.16,
            1.2,
            0.06,
            0.1
          );
          if (high && rng() < 0.55) {
            motes.spawn(
              px,
              gy + 0.2,
              pz,
              Math.sin(side * 1.7) * 1.4,
              0.5 + rng() * 1.1,
              Math.cos(side * 1.3) * 1.4,
              0.35 + rng() * 0.3,
              0.08 + rng() * 0.06,
              0.82,
              0.96,
              1.0,
              -3.0,
              0.8,
              0.15
            );
          }
        }
      } else {
        tr.slideK = Math.max(0, tr.slideK - dt / 0.16);
        tr.lean = Math.max(0, tr.lean - dt / 0.16);
        tr.sprayT = 0;
      }
      if (block.hits > tr.hits) {
        tr.hits = block.hits;
        const gy = world.heightAt(block.x, block.z);
        const pn = high ? 5 : 2;
        for (let k = 0; k < pn; k++) {
          const a = rng() * TAU;
          puffs.spawn(
            block.x + Math.cos(a) * 0.3,
            gy + 0.25 + rng() * 0.3,
            block.z + Math.sin(a) * 0.3,
            Math.cos(a) * (1.2 + rng() * 1.6),
            0.7 + rng() * 1.1,
            Math.sin(a) * (1.2 + rng() * 1.6),
            0.42 + rng() * 0.3,
            0.3,
            0.7 + rng() * 0.3,
            0.94,
            0.98,
            1.0,
            0.42,
            1.3,
            0.05,
            0.1
          );
        }
        spawnFlakes(block.x, gy + 0.8, block.z, high ? 6 : 3, 0.5, 1.8, 0.1);
        rings.spawn(block.x, gy + 0.16, block.z, 0.2, block.radius * 2.6, 0.12, 0.32, 0xffffff, 0.8, false);
      }
      tr.cracks = block.cracks;
      const growBase = block.kind === 'sentinel' ? 0.26 : 0.15;
      const k = clamp(tr.age / growBase, 0, 1);
      const grow = tr.launched ? 1 : 0.42 + 0.58 * (1 - Math.pow(1 - k, 3)) + 0.07 * Math.sin(k * Math.PI);
      const gy = world.heightAt(block.x, block.z);
      const alpha = block.kind === 'sentinel' ? 1 : clamp(grow * 1.15, 0, 1);
      const cracks = clamp(block.cracks, 0, 1);
      const spin = tr.slideK > 0.001 ? tr.spinAngle : 0;
      if (block.kind === 'sentinel' && countS < MAX_SENT) {
        writeIce(
          sentIce,
          countS,
          block.x,
          gy,
          block.z,
          tr.sxz,
          tr.sy,
          tr.yaw,
          alpha,
          cracks,
          shake,
          tr.seed,
          tr.slideK,
          tr.dirX,
          tr.dirZ,
          tr.lean,
          spin,
          sentGlow,
          tr.yaw,
          grow
        );
        writeIce(
          sentHull,
          countS,
          block.x,
          gy,
          block.z,
          tr.sxz,
          tr.sy,
          tr.yaw,
          alpha,
          cracks,
          shake,
          tr.seed,
          tr.slideK,
          tr.dirX,
          tr.dirZ,
          tr.lean,
          spin,
          sentGlow,
          tr.yaw,
          grow
        );
        countS++;
      } else if (block.kind === 'enemy' && countB < MAX_BLOCKS) {
        writeIce(
          blocksIce,
          countB,
          block.x,
          gy,
          block.z,
          tr.sxz,
          tr.sy,
          tr.yaw,
          alpha,
          cracks,
          shake,
          tr.seed,
          tr.slideK,
          tr.dirX,
          tr.dirZ,
          tr.lean,
          spin,
          0,
          tr.seed,
          grow
        );
        writeIce(
          blocksHull,
          countB,
          block.x,
          gy,
          block.z,
          tr.sxz,
          tr.sy,
          tr.yaw,
          alpha,
          cracks,
          shake,
          tr.seed,
          tr.slideK,
          tr.dirX,
          tr.dirZ,
          tr.lean,
          spin,
          0,
          tr.seed,
          grow
        );
        countB++;
      }
    }
    removedIds.length = 0;
    for (const [id, tr] of tracks) {
      if (tr.seen !== frame) removedIds.push(id);
    }
    for (let i = 0; i < removedIds.length; i++) {
      const id = removedIds[i]!;
      const tr = tracks.get(id);
      if (!tr) continue;
      tracks.delete(id);
      if (tr.kind === 'sentinel' && !tr.launched) spawnCrumble(tr.x, tr.z);
      else if (tr.launched) {
        const boss = game.boss as QueenLike | null | undefined;
        if (boss && Math.hypot(boss.x - tr.x, boss.z - tr.z) < boss.radius + 2.2) spawnSmash(boss, tr.x, tr.z);
        else spawnShatter(game, tr.x, tr.z);
      } else if (tr.kind === 'enemy') spawnThaw(tr.x, tr.z);
      else spawnCrumble(tr.x, tr.z);
    }
    flushIce(blocksIce, countB);
    flushIce(blocksHull, countB);
    flushIce(sentIce, countS);
    flushIce(sentHull, countS);
  };

  const syncMarks = (game: GameLike): void => {
    mkCount = 0;
    const enemies = game.enemies ?? [];
    for (let i = 0; i < enemies.length; i++) {
      const e = enemies[i]!;
      if (e.isBoss || e.state === 'dead' || e.state === 'purified' || e.state === 'frozen') continue;
      const mark = clamp(Math.round(e.frost ?? 0), 0, 3);
      if (mark <= 0) {
        marksPrev.delete(e.id);
        continue;
      }
      const prev = marksPrev.get(e.id) ?? 0;
      const gy = world.heightAt(e.x, e.z);
      if (mark > prev) {
        spawnFlakes(e.x, gy + e.height * 0.5, e.z, high ? 8 : 4, Math.max(0.35, e.radius * 0.7), 1.6, 0.11);
      }
      marksPrev.set(e.id, mark);
      addGlow(e.x, e.z, e.radius * 2.5, 0.5, 0.82, 1.0, 0.12 + mark * 0.11, e.id * 0.27);
      const lowerN = mark === 1 ? 4 : 6;
      const upperN = mark === 1 ? 2 : mark === 2 ? 6 : 9;
      const total = lowerN + upperN;
      for (let k = 0; k < total && mkCount < MAX_MARKS; k++) {
        const h1 = hash01(e.id * 31 + k * 7, 3);
        const h2 = hash01(e.id * 17 + k * 5, 11);
        const upper = k >= lowerN;
        const rad = upper ? (hash01(e.id * 13 + k * 9, 5) - 0.5) * 2.7 : h1 * TAU + k * 1.1;
        const rr = upper ? e.radius * (0.62 + h2 * 0.22) : e.radius * (0.86 + h2 * 0.28);
        const px = e.x + Math.sin(rad) * rr;
        const pz = e.z + Math.cos(rad) * rr;
        const py = upper ? gy + e.height * (0.3 + h2 * 0.36) : gy + 0.02;
        const o3 = mkCount * 3;
        const o4 = mkCount * 4;
        mkPos[o3] = px;
        mkPos[o3 + 1] = py;
        mkPos[o3 + 2] = pz;
        mkPar[o4] = (upper ? 0.4 : 0.32) + h2 * 0.18 + (mark - 1) * 0.06;
        mkPar[o4 + 1] = rad;
        mkPar[o4 + 2] = upper ? 1.0 + h1 * 0.55 : 0.32 + h1 * 0.35;
        mkPar[o4 + 3] = 0;
        mkState[o4] = 1;
        mkState[o4 + 1] = h1 * 7 + k;
        mkState[o4 + 2] = 0;
        mkState[o4 + 3] = 0;
        mkCount++;
      }
    }
    if (marksPrev.size > 96) {
      for (const id of Array.from(marksPrev.keys())) {
        if (!enemies.some((e) => e.id === id && (e.frost ?? 0) > 0)) marksPrev.delete(id);
      }
    }
    markInst.geo.instanceCount = mkCount;
    markInst.mesh.visible = mkCount > 0;
    if (mkCount > 0) {
      markInst.attrs.iPos!.needsUpdate = true;
      markInst.attrs.iParams!.needsUpdate = true;
      markInst.attrs.iState!.needsUpdate = true;
    }
  };

  const syncSigh = (game: GameLike, sigh: SighView | undefined): void => {
    const isletIdx = Number.isFinite(game.islet) ? game.islet! : 0;
    const def = FROST_ISLET_DEFS[isletIdx] ?? FROST_ISLET_DEFS[1]!;
    if (!sigh || sigh.state === 'idle') {
      streakInst.mesh.visible = false;
      arrowInst.mesh.visible = false;
      return;
    }
    let dx = Number.isFinite(sigh.dirX) ? sigh.dirX : 1;
    let dz = Number.isFinite(sigh.dirZ) ? sigh.dirZ : 0;
    const dl = Math.hypot(dx, dz) || 1;
    dx /= dl;
    dz /= dl;
    const warnT = RULE_TUNING.sigh.warnTime;
    const blowT = RULE_TUNING.sigh.blowTime;
    const isWarn = sigh.state === 'warn';
    let streakStrength: number;
    let arrowAlpha: number;
    if (isWarn) {
      const k = clamp(sigh.t / warnT, 0, 1);
      streakStrength = smoothstep(0, 0.16, k) * (0.62 + 0.22 * k);
      arrowAlpha = smoothstep(0, 0.16, k) * (1 - smoothstep(0.84, 1.0, k) * 0.7);
    } else {
      const k = clamp(sigh.t / blowT, 0, 1);
      streakStrength = smoothstep(0, 0.1, k) * (1 - smoothstep(0.86, 1.0, k));
      arrowAlpha = (1 - smoothstep(0, 0.14, k)) * 0.9;
    }
    const su = streakMat.uniforms;
    (su.uDir!.value as THREE.Vector2).set(dx, dz);
    (su.uPerp!.value as THREE.Vector2).set(-dz, dx);
    (su.uCenter!.value as THREE.Vector2).set(def.x, def.z);
    (su.uSpan!.value as THREE.Vector2).set(def.radius * 1.12, def.radius * 0.95);
    su.uStrength!.value = streakStrength;
    su.uVisFrac!.value = isWarn ? 0.56 : 1.0;
    su.uSpeed!.value = isWarn ? 14 : 32;
    su.uLen!.value = isWarn ? 2.6 : 4.8;
    su.uWidth!.value = isWarn ? 0.12 : 0.17;
    streakInst.mesh.visible = streakStrength > 0.01;
    if (arrowAlpha > 0.01) {
      const px = -dz;
      const pz = dx;
      const latStep = def.radius * 0.21;
      for (let i = 0; i < MAX_ARROWS; i++) {
        const li = i - (MAX_ARROWS - 1) * 0.5;
        const lat = li * latStep;
        const alongOff = ((i % 2) * 2 - 1) * def.radius * 0.075;
        const ax = def.x + px * lat + dx * alongOff;
        const az = def.z + pz * lat + dz * alongOff;
        const o3 = i * 3;
        const o4 = i * 4;
        arPos[o3] = ax;
        arPos[o3 + 1] = world.heightAt(ax, az) + 0.062 + i * 0.0012;
        arPos[o3 + 2] = az;
        arDir[o4] = dx;
        arDir[o4 + 1] = dz;
        arDir[o4 + 2] = arrowAlpha * (0.86 + 0.14 * Math.sin(i * 1.7));
        arDir[o4 + 3] = i * 0.37;
        arScale[o4] = def.radius * 0.1;
        arScale[o4 + 1] = def.radius * 0.11;
        arScale[o4 + 2] = i * 1.31;
        arScale[o4 + 3] = 0;
      }
      arrowInst.geo.instanceCount = MAX_ARROWS;
      arrowInst.mesh.visible = true;
      arrowInst.attrs.iPos!.needsUpdate = true;
      arrowInst.attrs.iDirA!.needsUpdate = true;
      arrowInst.attrs.iScale!.needsUpdate = true;
    } else {
      arrowInst.mesh.visible = false;
    }
  };

  const syncIce = (sigh: SighView | undefined, dt: number, ac: { cx: number; cz: number; R: number }): void => {
    const want = clamp(sigh?.ice ?? 0, 0, 1);
    // Ice that is taken away at once, by the Long Winter or a cleared arena, still melts quickly instead of popping.
    iceEase = want >= iceEase ? want : Math.max(want, iceEase - dt / 0.35);
    iceMesh.visible = iceEase > 0.004 && !winterMesh.visible;
    if (!iceMesh.visible) return;
    sighIceMat.uniforms.uCreep!.value = iceEase;
    iceMesh.position.set(ac.cx, world.heightAt(ac.cx, ac.cz) + 0.066, ac.cz);
    const s = (ac.R + 0.4) * 1.02;
    iceMesh.scale.set(s, 1, s);
  };

  let sunriseEase = 0;
  let lastCreep = 0;

  const activeHero = (game: GameLike): HeroState | null => {
    const list = game.heroes;
    if (!list || list.length === 0) return null;
    const idx = Number.isFinite(game.activeIndex) ? game.activeIndex! : 0;
    const h = list[idx] ?? null;
    if (h && !h.down) return h;
    for (let i = 0; i < list.length; i++) {
      const o = list[i]!;
      if (!o.down) return o;
    }
    return h ?? null;
  };

  const triggerFreed = (game: GameLike, boss: QueenLike, cx: number, cz: number, R: number): void => {
    const gy = world.heightAt(boss.x, boss.z);
    rings.spawn(boss.x, gy + 0.14, boss.z, 0.6, R, 0.26, 0.85, 0xfff0c2, 0.95, false);
    rings.spawn(boss.x, gy + 0.135, boss.z, 0.35, R * 0.7, 0.13, 0.62, 0xffffff, 0.85, false);
    rings.spawn(cx, gy + 0.125, cz, 1.0, R, 0.28, 1.15, 0xffe2a0, 0.9, false);
    game.vfx?.burst('petals', tmpV.set(cx, gy + 1.0, cz), { radius: R * 0.72, duration: 3.8 });
    const n = high ? 36 : 14;
    for (let i = 0; i < n; i++) {
      const a = rng() * TAU;
      const r = Math.sqrt(rng()) * R * 0.8;
      const gold = i % 2 === 0;
      motes.spawn(
        cx + Math.cos(a) * r,
        gy + 0.5 + rng() * 3.0,
        cz + Math.sin(a) * r,
        Math.cos(a) * 0.3,
        0.5 + rng() * 1.2,
        Math.sin(a) * 0.3,
        1.6 + rng() * 1.4,
        0.13 + rng() * 0.1,
        gold ? 1.0 : 1.0,
        gold ? 0.84 : 0.72,
        gold ? 0.42 : 0.82,
        0.15,
        0.25,
        0.35
      );
    }
  };

  const syncQueen = (game: GameLike, dt: number, ac: { cx: number; cz: number; R: number }): void => {
    const boss = game.boss && (game.boss.wild as string) === 'frostQueen' ? game.boss : null;
    if (!boss) {
      prevQueen = false;
      prevFreed = false;
      prevCrown = 3;
      freedT = 0;
      freedBursts = 0;
      prevWinterActive = false;
      prevWinterT = -1;
      winterEase = Math.max(0, winterEase - dt / 0.25);
      sunriseEase = Math.max(0, sunriseEase - dt / 0.5);
      if (winterEase > 0.004) {
        winterMat.uniforms.uWarm!.value = 0;
        winterMat.uniforms.uBite!.value = 0;
        winterMesh.visible = true;
      } else winterMesh.visible = false;
      sunriseMesh.visible = false;
      return;
    }
    findQueenState();
    const crown = clamp(Number.isFinite(boss.crown) ? boss.crown! : 3, 0, 3);
    const eyes = clamp(Number.isFinite(boss.eyes01) ? boss.eyes01! : 0, 0, 1);
    const freed = boss.state === 'purified' || eyes > 0.6;
    if (queenState) {
      queenState.queenCrown = crown;
      queenState.queenEyes = eyes;
      queenState.queenFreed = eyes;
    }
    if (!prevQueen) {
      prevQueen = true;
      prevCrown = crown;
      prevFreed = freed;
      if (freed) {
        freedT = 0;
        freedBursts = 0;
        triggerFreed(game, boss, ac.cx, ac.cz, ac.R);
      }
    }
    if (crown < prevCrown - 0.01) spawnCrownChunks(boss, Math.max(1, Math.round((prevCrown - crown) * 3)));
    prevCrown = crown;
    if (freed && !prevFreed) {
      freedT = 0;
      freedBursts = 0;
      triggerFreed(game, boss, ac.cx, ac.cz, ac.R);
    }
    prevFreed = freed;

    if (freed) {
      freedT += dt;
      sunriseEase = Math.min(1, sunriseEase + dt / 2.4);
      if (freedT > 0.95 && freedBursts === 0) {
        freedBursts = 1;
        const cgy = world.heightAt(ac.cx, ac.cz);
        game.vfx?.burst('petals', tmpV.set(ac.cx, cgy + 1.2, ac.cz), { radius: ac.R * 0.85, duration: 4.0 });
        rings.spawn(ac.cx, cgy + 0.13, ac.cz, 0.8, ac.R, 0.26, 1.15, 0xffe2a0, 0.8, false);
      }
      freedAccum += dt;
      const gap = high ? 0.085 : 0.2;
      while (freedAccum > gap) {
        freedAccum -= gap;
        const a = rng() * TAU;
        const r = Math.sqrt(rng()) * ac.R * 0.85;
        const px = ac.cx + Math.cos(a) * r;
        const pz = ac.cz + Math.sin(a) * r;
        const gold = rng() < 0.45;
        motes.spawn(
          px,
          world.heightAt(px, pz) + 0.4 + rng() * 1.6,
          pz,
          (rng() - 0.5) * 0.5,
          0.5 + rng() * 0.9,
          (rng() - 0.5) * 0.5,
          1.8 + rng() * 1.2,
          0.12 + rng() * 0.09,
          1.0,
          gold ? 0.84 : 0.98,
          gold ? 0.42 : 0.78,
          0.18,
          0.3,
          0.4
        );
      }
    } else {
      freedT = 0;
      freedBursts = 0;
      sunriseEase = Math.max(0, sunriseEase - dt / 0.6);
    }
    const cgy = world.heightAt(ac.cx, ac.cz);
    if (sunriseEase > 0.004) {
      sunriseMesh.visible = true;
      sunriseMesh.position.set(ac.cx, cgy + 0.07, ac.cz);
      sunriseMesh.scale.set(ac.R * 1.16, 1, ac.R * 1.16);
      sunriseMat.uniforms.uAlpha!.value = sunriseEase;
      addGlow(ac.cx, ac.cz, ac.R * 1.18, 1.0, 0.78, 0.42, sunriseEase * 0.42, 3.3);
    } else {
      sunriseMesh.visible = false;
    }

    // Long Winter
    const w = boss.winter;
    const W = QUEEN_TUNING.winter;
    const winterActive = !!(w && w.phase > 0 && w.dur > 0 && Array.isArray(w.spots));
    winterEase = clamp(winterEase + (winterActive ? dt : -dt) / 0.26, 0, 1);
    if (winterActive && w) {
      const wt = clamp(Number.isFinite(w.t) ? w.t : 0, 0, w.dur);
      const creep = clamp(wt / W.warnTime, 0, 1);
      lastCreep = creep;
      const fadeIn = smoothstep(0, 0.26, wt);
      const fadeOut = 1 - smoothstep(Math.max(0.1, w.dur - 0.3), w.dur, wt);
      const warmAmt = (w.phase === 1 ? fadeIn : 1) * fadeOut;
      if (prevWinterActive && prevWinterT >= 0) {
        const b0 = W.warnTime;
        const b1 = W.warnTime + W.biteGap;
        if (prevWinterT < b0 && wt >= b0) onBite(ac);
        if (prevWinterT < b1 && wt >= b1) onBite(ac);
      }
      prevWinterActive = true;
      prevWinterT = wt;
      const spots = winterMat.uniforms.uSpots!.value as THREE.Vector4[];
      for (let i = 0; i < 3; i++) {
        const s = w.spots[i];
        if (s && s.r > 0.05) {
          spots[i]!.set(s.x, s.z, s.r, 1);
          if (warmAmt > 0.05) addGlow(s.x, s.z, s.r * 1.3, 1.0, 0.68, 0.26, 0.5 * warmAmt * winterEase, i * 1.7 + 0.4);
        } else {
          spots[i]!.set(0, 0, 0, 0);
        }
      }
      winterMat.uniforms.uCreep!.value = creep;
      winterMat.uniforms.uWarm!.value = warmAmt * winterEase;
      if (warmAmt > 0.04) {
        winterAccum += dt * (high ? 15 : 7) * warmAmt;
        while (winterAccum > 1) {
          winterAccum -= 1;
          const k = Math.floor(rng() * 3);
          const s = w.spots[k];
          if (!s || s.r <= 0.05) continue;
          const a = rng() * TAU;
          const rr = Math.sqrt(rng()) * s.r * 0.8;
          const px = s.x + Math.cos(a) * rr;
          const pz = s.z + Math.sin(a) * rr;
          motes.spawn(
            px,
            world.heightAt(px, pz) + 0.12 + rng() * 0.2,
            pz,
            (rng() - 0.5) * 0.35,
            0.55 + rng() * 0.95,
            (rng() - 0.5) * 0.35,
            0.7 + rng() * 0.6,
            0.1 + rng() * 0.08,
            1.0,
            0.62 + rng() * 0.2,
            0.16,
            0.3,
            0.4,
            0.3
          );
        }
      }
    } else {
      prevWinterActive = false;
      prevWinterT = -1;
      const spots = winterMat.uniforms.uSpots!.value as THREE.Vector4[];
      for (let i = 0; i < 3; i++) spots[i]!.set(0, 0, 0, 0);
      winterMat.uniforms.uCreep!.value = lastCreep;
      winterMat.uniforms.uWarm!.value = 0;
    }
    biteFlash = Math.max(0, biteFlash - dt / 0.3);
    winterMat.uniforms.uBite!.value = biteFlash * Math.min(1, winterEase + 0.2);
    if (winterEase > 0.004) {
      winterMesh.visible = true;
      winterMesh.position.set(ac.cx, cgy + 0.068, ac.cz);
      winterMesh.scale.set((ac.R + 0.4) * 1.02, 1, (ac.R + 0.4) * 1.02);
    } else {
      winterMesh.visible = false;
    }
  };

  const onBite = (ac: { cx: number; cz: number; R: number }): void => {
    biteFlash = 1;
    const gy = world.heightAt(ac.cx, ac.cz);
    rings.spawn(ac.cx, gy + 0.16, ac.cz, 1.0, ac.R, 0.3, 0.46, 0xbfe8ff, 0.92, false);
    rings.spawn(ac.cx, gy + 0.155, ac.cz, 0.4, ac.R * 0.7, 0.14, 0.34, 0xffffff, 0.94, false);
    const n = high ? 26 : 10;
    for (let i = 0; i < n; i++) {
      const a = rng() * TAU;
      const r = Math.sqrt(rng()) * ac.R * 0.9;
      const px = ac.cx + Math.cos(a) * r;
      const pz = ac.cz + Math.sin(a) * r;
      motes.spawn(
        px,
        world.heightAt(px, pz) + 0.3 + rng() * 1.2,
        pz,
        -Math.sin(a) * (1.5 + rng() * 2.5),
        0.2 + rng() * 0.8,
        Math.cos(a) * (1.5 + rng() * 2.5),
        0.35 + rng() * 0.3,
        0.1 + rng() * 0.08,
        0.76,
        0.92,
        1.0,
        -1.0,
        0.4,
        0.1
      );
    }
  };

  const syncStageProps = (game: GameLike, rule: FrostRuleLike | null, dt: number): void => {
    const isletIdx = Number.isFinite(game.islet) ? game.islet! : 0;
    const onStart = isletIdx === 0;
    const snow = rule?.snowman;
    const wall = rule?.wall;
    const dirB = FROST_BRIDGES[0]!;
    const yawB = Math.atan2(dirB.dirX, dirB.dirZ);
    if (onStart && snow) {
      if (snow.present) {
        snowPopT = Math.min(snowPopT + dt, 5);
        snowmanRoot.visible = true;
        const gy = world.heightAt(snow.x, snow.z);
        const sp = dt > 0 ? Math.hypot(snow.x - prevSnowX, snow.z - prevSnowZ) / dt : 0;
        const targetLean = clamp(sp / 10, 0, 1) * 0.24;
        snowLean += (targetLean - snowLean) * Math.min(1, dt * 10);
        const k = clamp(snowPopT / 0.18, 0, 1);
        const rising = 1 - k;
        const wob = snowPopT < 1.1 ? Math.sin(snowPopT * 20) * 0.2 * Math.exp(-snowPopT * 4.2) : 0;
        const sy = (0.25 + 0.75 * (1 - Math.pow(1 - k, 3))) * (1 + wob * 0.45);
        snowmanRoot.position.set(snow.x, gy - rising * 1.1, snow.z);
        snowmanRoot.rotation.set(-snowLean, yawB, wob * 0.6 + Math.sin(time * 31) * snowLean * 0.14);
        snowmanRoot.scale.set(1 + wob * 0.22, Math.max(0.05, sy), 1 + wob * 0.22);
        prevSnowX = snow.x;
        prevSnowZ = snow.z;
        addShadow(snow.x, snow.z, 0.82, 0.6, 0.26 * (1 - rising * 0.7), yawB, 0.06);
      } else {
        snowmanRoot.visible = false;
        snowPopT = 0;
      }
    } else {
      snowmanRoot.visible = false;
    }
    if (onStart && wall) {
      if (wall.state === 'whole') {
        wallRoot.visible = true;
        prevWallBroken = false;
        const gy = world.heightAt(FROST_WALL.x, FROST_WALL.z);
        wallRoot.position.set(FROST_WALL.x, gy, FROST_WALL.z);
        const bx = Math.cos(FROST_WALL.dir);
        const bz = Math.sin(FROST_WALL.dir);
        const wyaw = Math.atan2(bx, bz);
        wallRoot.rotation.set(0, wyaw, 0);
        addShadow(FROST_WALL.x, FROST_WALL.z, 2.95, 0.62, 0.24, wyaw, 0.06);
      } else {
        wallRoot.visible = false;
        if (!prevWallBroken) {
          prevWallBroken = true;
          if (!(wall.t > 0.6)) spawnWallBurst(FROST_WALL.x, FROST_WALL.z);
        }
      }
    } else {
      wallRoot.visible = false;
      if (!onStart && wall) prevWallBroken = wall.state === 'broken';
    }
  };

  const syncCurios = (
    game: GameLike,
    rule: FrostRuleLike | null,
    dt: number,
    ac: { cx: number; cz: number; R: number }
  ): void => {
    const curio = rule?.curio ?? null;
    const fishOn = !!curio && curio.kind === 'fishingHole';
    const tentOn = !!curio && curio.kind === 'woolTent';
    fishRoot.visible = fishOn;
    tentRoot.visible = tentOn;
    if (!fishOn) {
      prevFishUsed = false;
      fishJumpT = -1;
    }
    if (!tentOn) {
      prevTentUsed = false;
    }
    if (fishOn && curio) {
      const gy = world.heightAt(curio.x, curio.z);
      const yaw = Math.atan2(ac.cx - curio.x, ac.cz - curio.z);
      fishRoot.position.set(curio.x, gy, curio.z);
      fishRoot.rotation.set(0, yaw, 0);
      const prog = clamp(Number.isFinite(curio.progress) ? curio.progress! : 0, 0, 1);
      const used = !!curio.used;
      holeMat.uniforms.uAgitate!.value = used ? 0.75 : prog;
      if (used && !prevFishUsed) {
        fishJumpT = 0;
        fishIdleT = 0;
        splashAt(curio.x, curio.z, true);
      }
      prevFishUsed = used;
      if (used) {
        fishIdleT += dt;
        if (fishJumpT < 0 && fishIdleT > 2.8) {
          fishJumpT = 0;
          fishIdleT = 0;
          splashAt(curio.x, curio.z, false);
        }
      } else {
        fishJumpT = -1;
      }
      if (fishJumpT >= 0) {
        fishJumpT += dt;
        const jk = fishJumpT / 0.95;
        if (jk >= 1) {
          fishJumpT = -1;
          fishMesh.visible = false;
          holeMat.uniforms.uSplash!.value = 0;
          splashAt(curio.x + Math.sin(yaw) * 0.0, curio.z, false);
        } else {
          const ang = 0.8;
          const ax = Math.cos(ang);
          const az = Math.sin(ang);
          const reach = Math.sin(Math.PI * jk) * 0.55;
          const lx = ax * reach;
          const lz = az * reach;
          const ly = 0.07 + Math.sin(Math.PI * jk) * 1.5;
          fishMesh.visible = true;
          fishMesh.position.set(lx, ly, lz);
          const tx = Math.cos(Math.PI * jk) * ax * 1.4;
          const tz = Math.cos(Math.PI * jk) * az * 1.4;
          fishMesh.rotation.set(0, Math.atan2(-tz, tx), Math.cos(Math.PI * jk) * 0.95);
          holeMat.uniforms.uSplash!.value = 1 - smoothstep(0, 0.35, jk);
        }
      } else {
        fishMesh.visible = false;
        holeMat.uniforms.uSplash!.value = 0;
      }
      addGlow(
        curio.x,
        curio.z,
        2.1,
        0.5,
        0.86,
        1.0,
        (used ? 0.26 : 0.08 + prog * 0.16) * (0.9 + 0.1 * Math.sin(time * 2.3)),
        6.1
      );
      if (rng() < dt * (used ? 9 : 2.5 + prog * 6)) {
        const a = rng() * TAU;
        const rr = Math.sqrt(rng()) * 0.5;
        const px = curio.x + Math.cos(a) * rr;
        const pz = curio.z + Math.sin(a) * rr;
        motes.spawn(
          px,
          gy + 0.1,
          pz,
          (rng() - 0.5) * 0.25,
          0.45 + rng() * 0.6,
          (rng() - 0.5) * 0.25,
          0.9 + rng() * 0.6,
          0.09 + rng() * 0.07,
          0.6,
          0.9,
          1.0,
          0.1,
          0.3,
          0.3
        );
      }
    }
    if (tentOn && curio) {
      const gy = world.heightAt(curio.x, curio.z);
      const yaw = Math.atan2(ac.cx - curio.x, ac.cz - curio.z);
      tentRoot.position.set(curio.x, gy, curio.z);
      tentRoot.rotation.set(0, yaw, 0);
      const prog = clamp(Number.isFinite(curio.progress) ? curio.progress! : 0, 0, 1);
      const used = !!curio.used;
      const sy = Math.sin(yaw);
      const cy = Math.cos(yaw);
      const bx = curio.x + sy * 1.86 + cy * 0.05;
      const bz = curio.z + cy * 1.86 - sy * 0.05;
      const flick = 0.86 + 0.14 * Math.sin(time * 3.1 + 0.7) + 0.05 * Math.sin(time * 7.3);
      const intensity = (0.8 + prog * 0.2 + (used ? 0.3 : 0)) * flick;
      orbMesh.visible = true;
      (orbMat.uniforms.uPos!.value as THREE.Vector3).set(bx, gy + 1.02, bz);
      (orbMat.uniforms.uSize!.value as THREE.Vector2).set(1.35 * intensity, 1.5 * intensity);
      orbMat.uniforms.uAlpha!.value = Math.min(1, 0.78 * intensity);
      addGlow(
        bx,
        bz,
        1.5 + 0.5 * intensity,
        1.0,
        0.6,
        0.22,
        Math.min(0.7, 0.26 + 0.16 * prog + (used ? 0.18 : 0)),
        4.7
      );
      const lx = curio.x + sy * 1.18 + cy * 0.42;
      const lz = curio.z + cy * 1.18 - sy * 0.42;
      addGlow(lx, lz, 0.95, 1.0, 0.78, 0.38, 0.3, 4.9);
      if (used && !prevTentUsed) {
        rings.spawn(bx, gy + 0.1, bz, 0.4, 2.2, 0.18, 0.55, 0xffd27a, 0.9, false);
        for (let i = 0; i < (high ? 18 : 8); i++) {
          const a = rng() * TAU;
          motes.spawn(
            bx + Math.cos(a) * 0.3,
            gy + 0.9 + rng() * 0.8,
            bz + Math.sin(a) * 0.3,
            Math.cos(a) * (0.7 + rng() * 1.4),
            1.0 + rng() * 1.8,
            Math.sin(a) * (0.7 + rng() * 1.4),
            0.8 + rng() * 0.8,
            0.11 + rng() * 0.08,
            1.0,
            0.72 + rng() * 0.14,
            0.28,
            -1.5,
            0.7,
            0.2
          );
        }
      }
      prevTentUsed = used;
      tentMoteAccum += dt * (used ? 15 : 7) * (0.65 + prog * 0.35);
      while (tentMoteAccum > 1) {
        tentMoteAccum -= 1;
        const a = rng() * TAU;
        const rr = rng() * 0.2;
        motes.spawn(
          bx + Math.cos(a) * rr,
          gy + 0.92 + rng() * 0.25,
          bz + Math.sin(a) * rr,
          (rng() - 0.5) * 0.25,
          0.5 + rng() * 0.8,
          (rng() - 0.5) * 0.25,
          0.7 + rng() * 0.6,
          0.08 + rng() * 0.06,
          1.0,
          0.68 + rng() * 0.18,
          0.2,
          0.1,
          0.4,
          0.3
        );
      }
    } else {
      orbMesh.visible = false;
    }
  };

  const syncEcho = (game: GameLike, dt: number): void => {
    const gy = world.heightAt(FROST_ECHO.x, FROST_ECHO.z);
    echoRoot.position.set(FROST_ECHO.x, gy, FROST_ECHO.z);
    echoRoot.rotation.set(0, Math.PI / 2 - FROST_ECHO.angle, 0);
    const hero = activeHero(game);
    let near = 0;
    if (hero) {
      const d = Math.hypot(hero.x - FROST_ECHO.x, hero.z - FROST_ECHO.z);
      near = 1 - smoothstep(2.0, 3.8, d);
    }
    echoGlow += (near - echoGlow) * Math.min(1, dt * 5);
    echoTextMat.uniforms.uGlow!.value = 0.42 + echoGlow * 0.58 + 0.05 * Math.sin(time * 1.9);
    echoIceMat.uniforms.uGlow!.value = echoGlow;
    if (echoGlow > 0.02) {
      addGlow(FROST_ECHO.x, FROST_ECHO.z, 2.2, 0.62, 0.88, 1.0, echoGlow * 0.3, 7.3);
      echoMoteAccum += dt * echoGlow * 6.0;
      while (echoMoteAccum > 0.2) {
        echoMoteAccum -= 0.2;
        const nx = Math.cos(FROST_ECHO.angle);
        const nz = Math.sin(FROST_ECHO.angle);
        const tx = -nz;
        const tz = nx;
        const along = (rng() - 0.5) * 1.5;
        const off = 0.28 + rng() * 0.36;
        const px = FROST_ECHO.x + tx * along + nx * off;
        const pz = FROST_ECHO.z + tz * along + nz * off;
        motes.spawn(
          px,
          gy + 0.5 + rng() * 0.85,
          pz,
          0,
          0.2 + rng() * 0.35,
          0,
          0.9 + rng() * 0.7,
          0.09 + rng() * 0.07,
          0.68,
          0.92,
          1.0,
          0.1,
          0.25,
          0.3
        );
      }
    }
  };

  // view stubs may lack the full game object
  const heavyNext = (game: GameLike): boolean => {
    try {
      return nextHitHeavy(game as unknown as Game);
    } catch {
      return false;
    }
  };

  const syncDots = (game: GameLike, rule: FrostRuleLike | null): void => {
    dotsMesh.visible = false;
    if (!rule || !rule.blocks) return;
    const hero = activeHero(game);
    if (!hero || game.mode === 'paused' || game.mode === 'defeat' || game.mode === 'victory') return;
    const heavy = heavyNext(game);
    const targetId = Number.isFinite(hero.targetId) ? hero.targetId : -1;
    let block: BlockView | null = null;
    for (let i = 0; i < rule.blocks.length; i++) {
      const b = rule.blocks[i]!;
      if (b.id === targetId && b.state === 'rest' && b.kind !== 'snowman') {
        block = b;
        break;
      }
    }
    if (!block) return;
    let dx = block.x - hero.x;
    let dz = block.z - hero.z;
    const l = Math.hypot(dx, dz);
    if (l < 0.3) {
      dx = Math.sin(hero.yaw ?? 0);
      dz = Math.cos(hero.yaw ?? 0);
    } else {
      dx /= l;
      dz /= l;
    }
    const yaw0 = Math.atan2(dx, dz);
    let maxDeg: number;
    let tx = 0;
    let tz = 0;
    let found = false;
    if (block.kind === 'sentinel') {
      maxDeg = RULE_TUNING.sentinel.bendDegrees;
      if (game.boss) {
        tx = game.boss.x;
        tz = game.boss.z;
        found = true;
      }
    } else {
      maxDeg = manualAimFrame(game as unknown as Game)
        ? RULE_TUNING.block.bendDegreesManual
        : RULE_TUNING.block.bendDegrees;
      const scan = RULE_TUNING.block.bendScanDegrees * (Math.PI / 180);
      const range = RULE_TUNING.block.maxDistance + 2;
      const enemies = game.enemies ?? [];
      let bestScore = Infinity;
      for (let i = 0; i < enemies.length; i++) {
        const e = enemies[i]!;
        if (e.id === block.enemyId || e.isBoss) continue;
        if (e.state === 'dead' || e.state === 'purified' || e.state === 'frozen' || e.state === 'spawn') continue;
        if (e.wavering || e.graceT > 0) continue;
        if (e.y > 0.2 && e.state !== 'stunned' && e.state !== 'waver' && e.state !== 'recovery') continue;
        const ex = e.x - block.x;
        const ez = e.z - block.z;
        const d = Math.hypot(ex, ez);
        if (d < 1e-4 || d > range + e.radius) continue;
        const diff = wrapPi(Math.atan2(ex, ez) - yaw0);
        if (Math.abs(diff) > scan) continue;
        const score = Math.abs(diff) * 4 + d * 0.05;
        if (score < bestScore) {
          bestScore = score;
          tx = e.x;
          tz = e.z;
          found = true;
        }
      }
    }
    if (found && maxDeg > 0) {
      const want = Math.atan2(tx - block.x, tz - block.z);
      const diff = wrapPi(want - yaw0);
      const lim = maxDeg * (Math.PI / 180);
      const ny = yaw0 + clamp(diff, -lim, lim);
      dx = Math.sin(ny);
      dz = Math.cos(ny);
    }
    const gy = world.heightAt(block.x, block.z);
    const startOff = block.radius * 1.42 + 0.26;
    dotsMesh.position.set(block.x + dx * startOff, gy + 0.085, block.z + dz * startOff);
    dotsMesh.rotation.set(0, Math.atan2(dx, dz), 0);
    dotsMesh.scale.set(Math.max(1.05, block.radius * 1.45), 1, 4.1);
    dotsMat.uniforms.uAlpha!.value = heavy ? 1.0 : 0.6;
    dotsMesh.visible = true;
  };

  const spotPick: (LaunchSpot | null)[] = [null, null, null];
  const spotDist = [0, 0, 0];

  const syncSpots = (game: GameLike, rule: FrostRuleLike | null): void => {
    const spots = rule?.launchSpots;
    const boss = game.boss;
    const hero = activeHero(game);
    if (!spots || spots.length === 0 || !boss || !hero) return;
    let n = 0;
    for (let i = 0; i < spots.length; i++) {
      const s = spots[i]!;
      const d = Math.hypot(s.x - hero.x, s.z - hero.z);
      let k = n;
      while (k > 0 && d < spotDist[k - 1]!) {
        if (k < spotPick.length) {
          spotPick[k] = spotPick[k - 1]!;
          spotDist[k] = spotDist[k - 1]!;
        }
        k--;
      }
      if (k < spotPick.length) {
        spotPick[k] = s;
        spotDist[k] = d;
        if (n < spotPick.length) n++;
      }
    }
    for (let i = 0; i < n; i++) {
      const s = spotPick[i]!;
      const bright = spotDist[i]! < SPOT_STAND_DIST ? 1 : 0;
      const dx = boss.x - s.x;
      const dz = boss.z - s.z;
      const l = Math.hypot(dx, dz);
      if (l < 0.1) continue;
      const ux = dx / l;
      const uz = dz / l;
      const from = SPOT_RADIUS;
      const to = Math.max(from, l - boss.radius * 0.7);
      const mid = (from + to) * 0.5;
      addGuide(2, s.x + ux * mid, s.z + uz * mid, ux, uz, 0.13, (to - from) * 0.5, 0, bright);
      addGuide(1, s.x, s.z, ux, uz, SPOT_RADIUS, SPOT_RADIUS, 0, bright);
    }
  };

  const syncGlint = (game: GameLike): void => {
    glintMesh.visible = false;
    const hero = activeHero(game);
    if (!hero || game.mode === 'paused' || game.mode === 'defeat' || game.mode === 'victory') return;
    if (hero.down || PLAYABLES[hero.id].melee) return;
    if (!heavyNext(game)) return;
    const yaw = hero.yaw ?? 0;
    const a = time * 7;
    const side = Math.cos(a) * 0.42;
    (glintMat.uniforms.uPos!.value as THREE.Vector3).set(
      hero.x + Math.sin(yaw) * 0.55 + Math.cos(yaw) * side,
      world.heightAt(hero.x, hero.z) + (hero.y ?? 0) + 0.7 + Math.sin(a) * 0.3,
      hero.z + Math.cos(yaw) * 0.55 - Math.sin(yaw) * side
    );
    glintMesh.visible = true;
  };

  const flushGlows = (): void => {
    glowInst.geo.instanceCount = glowCursor;
    glowInst.mesh.visible = glowCursor > 0;
    if (glowCursor > 0) {
      glowInst.attrs.iPos!.needsUpdate = true;
      glowInst.attrs.iColor!.needsUpdate = true;
      glowInst.attrs.iDims!.needsUpdate = true;
    }
  };

  const flushShadows = (): void => {
    shadowInst.geo.instanceCount = shadowCursor;
    shadowInst.mesh.visible = shadowCursor > 0;
    if (shadowCursor > 0) {
      shadowInst.attrs.iPos!.needsUpdate = true;
      shadowInst.attrs.iDims!.needsUpdate = true;
    }
  };

  const resetTransient = (): void => {
    frame = 0;
    tracks.clear();
    marksPrev.clear();
    chActive.fill(0);
    chunkInst.geo.instanceCount = 0;
    chunkInst.mesh.visible = false;
    trails.clear();
    rings.clear();
    puffs.clear();
    motes.clear();
    blocksIce.geo.instanceCount = 0;
    blocksIce.mesh.visible = false;
    blocksHull.geo.instanceCount = 0;
    blocksHull.mesh.visible = false;
    sentIce.geo.instanceCount = 0;
    sentIce.mesh.visible = false;
    sentHull.geo.instanceCount = 0;
    sentHull.mesh.visible = false;
    markInst.geo.instanceCount = 0;
    markInst.mesh.visible = false;
    mkCount = 0;
    streakInst.mesh.visible = false;
    arrowInst.mesh.visible = false;
    dotsMesh.visible = false;
    guideInst.geo.instanceCount = 0;
    guideInst.mesh.visible = false;
    glintMesh.visible = false;
    winterMesh.visible = false;
    iceMesh.visible = false;
    blizzard.hide();
    iceEase = 0;
    sunriseMesh.visible = false;
    snowmanRoot.visible = false;
    wallRoot.visible = false;
    fishRoot.visible = false;
    fishMesh.visible = false;
    tentRoot.visible = false;
    orbMesh.visible = false;
    orbMat.uniforms.uAlpha!.value = 0;
    glowCursor = 0;
    shadowCursor = 0;
    glowInst.geo.instanceCount = 0;
    glowInst.mesh.visible = false;
    shadowInst.geo.instanceCount = 0;
    shadowInst.mesh.visible = false;
    prevWallBroken = false;
    snowPopT = 10;
    prevSnowX = FROST_SNOWMAN.x;
    prevSnowZ = FROST_SNOWMAN.z;
    snowLean = 0;
    prevFishUsed = false;
    prevTentUsed = false;
    fishJumpT = -1;
    fishIdleT = 0;
    tentMoteAccum = 0;
    echoMoteAccum = 0;
    echoGlow = 0;
    queenRoot = null;
    queenState = null;
    prevQueen = false;
    prevCrown = 3;
    prevFreed = false;
    freedT = 0;
    freedBursts = 0;
    winterEase = 0;
    prevWinterT = -1;
    prevWinterActive = false;
    biteFlash = 0;
    winterAccum = 0;
    freedAccum = 0;
    sunriseEase = 0;
    lastCreep = 0;
  };

  const views: StageViews = {
    sync(game: Game, realDt: number, timeNow: number): void {
      if (disposed) return;
      const g = game as unknown as GameLike;
      const dt = clamp(Number.isFinite(realDt) ? realDt : 0, 0, 0.1);
      time = Number.isFinite(timeNow) ? timeNow : time + dt;
      uTime.value = time;
      propMat.uniforms.uTime!.value = time;
      propMat.uniforms.uGlow!.value = 1;
      propMat2.uniforms.uTime!.value = time;
      propMat2.uniforms.uGlow!.value = 1;
      root.visible = true;
      glowCursor = 0;
      shadowCursor = 0;
      guideCursor = 0;
      const ruleRaw = g.rule as unknown;
      const rule =
        ruleRaw && typeof ruleRaw === 'object' && Array.isArray((ruleRaw as FrostRuleLike).blocks)
          ? (ruleRaw as FrostRuleLike)
          : null;
      const ac = fillArena(g);
      const cold = rule as (FrostRuleLike & BlizzardRuleLike) | null;
      const hero = game.heroes.length > 0 ? game.activeHero() : null;
      const heroIce = blizzard.heroBlock(cold, hero, BLIZZARD.frozenTime);
      syncBlocks(g, heroIce ? [...(rule?.blocks ?? []), heroIce] : (rule?.blocks ?? []), dt);
      syncMarks(g);
      syncSigh(g, rule?.sigh);
      syncQueen(g, dt, ac);
      syncIce(rule?.sigh, dt, ac);
      blizzard.sync(cold, hero, dt, time, addGlow);
      syncStageProps(g, rule, dt);
      syncCurios(g, rule, dt, ac);
      syncEcho(g, dt);
      syncDots(g, rule);
      syncSpots(g, rule);
      syncGlint(g);
      guideInst.geo.instanceCount = guideCursor;
      guideInst.mesh.visible = guideCursor > 0;
      if (guideCursor > 0) {
        guideInst.attrs.iPos!.needsUpdate = true;
        guideInst.attrs.iDir!.needsUpdate = true;
        guideInst.attrs.iParams!.needsUpdate = true;
      }
      updateChunks(dt);
      trails.update(dt, time, world);
      flushGlows();
      flushShadows();
      rings.update(dt, time);
      puffs.update(dt, time);
      motes.update(dt, time);
    },

    clear(): void {
      if (disposed) return;
      root.visible = false;
      resetTransient();
    },

    dispose(): void {
      if (disposed) return;
      disposed = true;
      resetTransient();
      disposeRoot(root);
    },
  };
  return views;
}
