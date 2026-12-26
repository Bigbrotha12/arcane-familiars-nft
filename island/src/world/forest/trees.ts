import * as THREE from 'three';
import { mulberry32 } from '../noise.ts';
import { Foliage } from './foliage.ts';
import { FOREST_ISLET_DEFS, insideIslet } from './layout.ts';
import type { Crown, Sapling, Trunk } from './places.ts';
import { FAR_CROWNS, RIM_CROWNS, SAPLINGS, TRUNKS, bridgeDistance, freeGround, onRim } from './places.ts';
import { SURFACE, Sculpt } from './sculpt.ts';
import type { Vec3 } from './sculpt.ts';

const BIRCH = 0xcfc9cc;
const OAK = 0x6b4f5a;

export interface Glow {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly r: number;
  readonly hex: number;
  readonly strength: number;
}

export interface BarkEye {
  readonly islet: number;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  /** Direction the bark faces. */
  readonly facing: number;
  readonly size: number;
  /** Always there, sleepy; the others only open now and then in a sick wood. */
  readonly watcher: boolean;
  readonly seed: number;
}

export interface Painted {
  readonly sculpts: readonly Sculpt[];
  readonly foliage: readonly Foliage[];
  readonly glows: Glow[];
  readonly eyes: BarkEye[];
}

/** Root that leaves a trunk, humps over the edge and sinks into the clearing's moss. */
export function root(sc: Sculpt, from: Vec3, to: Vec3, r: number, hump: number, hex: number, seed: number): void {
  const surface = hex === BIRCH ? SURFACE.birch : SURFACE.oak;
  const path: Vec3[] = [];
  const radii: number[] = [];
  const steps = 9;
  const nx = -(to[2] - from[2]);
  const nz = to[0] - from[0];
  for (let k = 0; k <= steps; k++) {
    const t = k / steps;
    const wig = Math.sin(t * 5 + seed) * 0.09 * t;
    const y = from[1] * (1 - t) * (1 - t) + to[1] * t + hump * Math.sin(Math.PI * Math.min(1, t * 1.15));
    path.push([from[0] + (to[0] - from[0]) * t + nx * wig, y, from[2] + (to[2] - from[2]) * t + nz * wig]);
    radii.push(r * (1.15 - 0.95 * Math.pow(t, 0.8)));
  }
  sc.tube(path, radii, hex, { surface, sides: 9, moss: 0.2, seed, lobes: 0.05, lobeCount: 3 });
}

function addTrunk(p: Painted, t: Trunk, quality: 'high' | 'low'): void {
  const sc = p.sculpts[t.islet]!;
  const rnd = mulberry32(300 + Math.round(t.seed * 7));
  const hex = t.bark === 'birch' ? BIRCH : OAK;
  const surface = t.bark === 'birch' ? SURFACE.birch : SURFACE.oak;
  const lobes = t.bark === 'birch' ? 0.035 : 0.085;
  const lean = 0.05;
  const path: Vec3[] = [];
  const radii: number[] = [];
  const top = t.height;
  const ys = [-26, -17, -10, -5, -2, -0.4, 1, 2.6, 5, 8, 13, 20, 27, 34].filter((y) => y < top - 0.8);
  ys.push(top);
  for (const y of ys) {
    const out = Math.max(0, y) * lean;
    path.push([
      t.x + Math.cos(t.angle) * out + Math.sin(y * 0.16 + t.seed) * 0.25,
      y,
      t.z + Math.sin(t.angle) * out + Math.cos(y * 0.13 + t.seed) * 0.2,
    ]);
    const flare = 1 + 0.16 * Math.exp(-Math.pow((y + 0.6) / 2.2, 2)) + Math.max(0, -y - 4) * 0.012;
    radii.push(t.r * flare * (1 - Math.max(0, y) * 0.009));
  }
  const broken = top < 20;
  sc.tube(path, radii, hex, {
    surface,
    sides: quality === 'high' ? 22 : 14,
    lobes,
    lobeCount: 5 + Math.round(rnd() * 3),
    seed: t.seed,
    moss: 0.22,
  });
  if (broken) {
    const e = path.at(-1)!;
    sc.plate([e[0], e[1], e[2]], radii.at(-1)! * 1.02, 0xa98d72, {
      surface: SURFACE.cut,
      moss: 0.12,
      segs: 20,
      wobble: 0.04,
    });
  }

  // roots over the rim
  const inward = t.angle + Math.PI;
  for (const spread of [-0.85, -0.32, 0.2, 0.75]) {
    const a = inward + spread + (rnd() - 0.5) * 0.2;
    const start: Vec3 = [t.x + Math.cos(a) * t.r * 0.72, 0.4 + rnd() * 0.35, t.z + Math.sin(a) * t.r * 0.72];
    const reach = t.r + 1.5 + rnd() * 1.2;
    const end: Vec3 = [t.x + Math.cos(a + 0.12) * reach, -0.12, t.z + Math.sin(a + 0.12) * reach];
    if (!insideIslet(t.islet, end[0], end[2], 0) || !freeGround(t.islet, end[0], end[2], 0.3)) continue;
    root(sc, start, end, 0.5 + rnd() * 0.24, 0.05, hex, rnd() * 9);
  }

  // a crown of leaves high above, for those who walk close to the rim
  if (top > 20) {
    const leaves = p.foliage[t.islet]!;
    for (let k = 0; k < 2; k++) {
      const a = t.angle + (k - 0.5) * 1.9;
      const y = 9 + k * 2.4 + rnd() * 2;
      const r = 2.6 + rnd();
      const x = t.x + Math.cos(a) * (t.r + r * 0.8);
      const z = t.z + Math.sin(a) * (t.r + r * 0.8);
      leaves.clump(x, y, z, r, 0.55, rnd(), quality === 'high' ? 46 : 22, 0.75);
      sc.tube(
        [
          [t.x, y - 2, t.z],
          [(t.x + x) / 2, y - 0.6, (t.z + z) / 2],
          [x, y, z],
        ],
        [0.5, 0.34, 0.12],
        hex,
        { surface, sides: 6 }
      );
    }
  }

  const camera = Math.PI / 2;
  const face = camera + Math.atan2(Math.sin(inward - camera), Math.cos(inward - camera)) * 0.45;
  const watching = t.islet === 2;
  const eyeY = watching ? [1.75, 3.4] : [2.2 + rnd() * 1.2];
  for (const [k, y] of eyeY.entries()) {
    if (y > top - 0.8) continue;
    const a = face + (rnd() - 0.5) * 0.35 + (k === 1 ? 0.35 : 0);
    const r = t.r * (1.05 - y * 0.004);
    const size = watching ? (k === 0 ? 0.66 : 0.4) : 0.26;
    const out = y * lean;
    p.eyes.push({
      islet: t.islet,
      x: t.x + Math.cos(t.angle) * out + Math.cos(a) * r,
      y,
      z: t.z + Math.sin(t.angle) * out + Math.sin(a) * r,
      facing: a,
      size,
      watcher: watching,
      seed: rnd(),
    });
  }
}

/** A crown is a heap of puffs: a thatched body each, with loose sprays that break its outline. */
function addCrown(sc: Sculpt, leaves: Foliage, c: Crown, sprays: number, size: number): void {
  const wine = new THREE.Color(0x86344c);
  const copper = new THREE.Color(0xb8643f);
  const puffs = 6;
  for (let k = 0; k <= puffs; k++) {
    const ring = k < puffs;
    const a = (k / puffs) * Math.PI * 2 + c.seed;
    const wob = Math.sin(c.seed * 3 + k * 2.3);
    const r = c.r * (ring ? 0.5 + 0.07 * wob : 0.62);
    const out = ring ? c.r * (0.56 + 0.05 * wob) : 0;
    const x = c.x + Math.cos(a) * out;
    const z = c.z + Math.sin(a) * out;
    const y = c.y + (ring ? c.r * (-0.12 + 0.1 * wob) : c.r * (c.squash - 0.5));
    const warmth = Math.min(1, Math.max(0, c.warmth + wob * 0.3));
    const hex = wine.clone().lerp(copper, warmth).getHex();
    sc.blob([x, y, z], [r, r * 0.78, r], hex, {
      surface: SURFACE.leaves,
      segs: size > 0.55 ? 7 : 10,
      rings: size > 0.55 ? 4 : 5,
      lump: 0.12,
      seed: c.seed + k,
      under: 0x4a2238,
    });
    leaves.clump(x, y, z, r * 1.02, 0.78, warmth, Math.round(sprays / (puffs + 1)), size);
  }
}

export function paperLantern(p: Painted, islet: number, x: number, y: number, z: number, r: number, hex: number): void {
  const sc = p.sculpts[islet]!;
  sc.tube(
    [
      [x, y + r * 2.1, z],
      [x, y + r * 0.9, z],
    ],
    [0.014, 0.014],
    0x4a3a40,
    { sides: 4 }
  );
  const rows = 8;
  const path: Vec3[] = [];
  const radii: number[] = [];
  for (let k = 0; k <= rows; k++) {
    const t = k / rows;
    path.push([x, y + r * (1 - 2 * t), z]);
    // ribs of the paper
    radii.push(r * (0.42 + 0.62 * Math.sin(Math.PI * (0.08 + 0.84 * t))) * (k % 2 ? 1.03 : 0.95));
  }
  sc.tube(path, radii, hex, { sides: 10, glow: 0.8 });
  for (const s of [-1, 1]) {
    sc.tube(
      [
        [x, y + s * r * 1.0, z],
        [x, y + s * r * 1.2, z],
      ],
      [r * 0.5, r * 0.46],
      0x5a3a3c,
      { sides: 8, cap: true }
    );
  }
  p.glows.push({ x, y, z, r: r * 6.5, hex: 0xffb45e, strength: 0.62 });
}

function addSapling(p: Painted, s: Sapling, sprays: number): void {
  const sc = p.sculpts[s.islet]!;
  const h = s.height;
  const bend = Math.sin(s.seed) * 0.25;
  const foot: Vec3 = [s.x, -1.6, s.z];
  const head: Vec3 = [s.x + bend, h, s.z];
  sc.tube([foot, [s.x - bend * 0.4, h * 0.35, s.z], head], [0.24, 0.15, 0.07], s.seed > 45 ? BIRCH : OAK, {
    surface: s.seed > 45 ? SURFACE.birch : SURFACE.oak,
    sides: 7,
    moss: 0.3,
  });
  const leaves = p.foliage[s.islet]!;
  const warmth = (s.seed * 7.7) % 1;
  leaves.clump(head[0], h, head[2], 0.95, 0.75, warmth, sprays, 0.42);
  leaves.clump(head[0] + 0.7, h - 0.45, head[2] + 0.1, 0.6, 0.75, warmth, Math.round(sprays * 0.5), 0.36);
  leaves.clump(head[0] - 0.65, h - 0.35, head[2] - 0.15, 0.65, 0.75, warmth, Math.round(sprays * 0.5), 0.36);
  if (!s.lantern) return;
  const a = s.angle + Math.PI;
  const x = s.x + Math.cos(a) * 1.15;
  const z = s.z + Math.sin(a) * 1.15;
  const y = Math.max(1.5, h - 1.1);
  sc.tube(
    [
      [s.x, y - 0.1, s.z],
      [(s.x + x) / 2, y + 0.5, (s.z + z) / 2],
      [x, y + 0.42, z],
    ],
    [0.07, 0.05, 0.025],
    OAK,
    {
      surface: SURFACE.oak,
      sides: 5,
    }
  );
  paperLantern(p, s.islet, x, y, z, 0.2, s.seed % 2 > 1 ? 0xf0a050 : 0xf6c888);
}

/** Roots that run along the edge and swell out of the moss, the rim's own relief. */
function addRimRoots(p: Painted, islet: number): void {
  const d = FOREST_ISLET_DEFS[islet]!;
  const sc = p.sculpts[islet]!;
  const rnd = mulberry32(6100 + islet * 31);
  const n = Math.round(d.radius * 0.95);
  for (let k = 0; k < n; k++) {
    const a0 = ((k + rnd() * 0.5) / n) * Math.PI * 2;
    const len = (2.6 + rnd() * 2.8) / d.radius;
    const dirIn = rnd() < 0.5;
    const thick = 0.17 + rnd() * 0.17;
    const path: Vec3[] = [];
    const radii: number[] = [];
    let ok = true;
    const steps = 8;
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      const a = a0 + len * t;
      const inward = dirIn ? t : 1 - t;
      const q = onRim(islet, a, 0.12 - 1.5 * inward * inward + 0.22 * Math.sin(t * 7 + k));
      if (bridgeDistance(q.x, q.z) < 3) ok = false;
      if (inward > 0.4 && !freeGround(islet, q.x, q.z, 0.2)) ok = false;
      path.push([q.x, -0.14 + thick * 1.15 * Math.sin(Math.PI * t), q.z]);
      radii.push(thick * (0.55 + 0.55 * Math.sin(Math.PI * (0.12 + 0.76 * t))));
    }
    if (!ok) continue;
    const birch = rnd() < 0.3;
    sc.tube(path, radii, birch ? BIRCH : OAK, {
      surface: birch ? SURFACE.birch : SURFACE.oak,
      sides: 7,
      moss: 0.24,
      seed: rnd() * 9,
    });
  }
}

export function addTrees(p: Painted, quality: 'high' | 'low'): void {
  const high = quality === 'high';
  for (const t of TRUNKS) addTrunk(p, t, quality);
  for (const c of RIM_CROWNS) addCrown(p.sculpts[c.islet]!, p.foliage[c.islet]!, c, high ? 210 : 84, high ? 0.4 : 0.52);
  for (const s of SAPLINGS) addSapling(p, s, high ? 34 : 20);
  for (let i = 0; i < FOREST_ISLET_DEFS.length; i++) addRimRoots(p, i);
}

/** The crowns and lone trunks far out in the mist, one mesh of wood and one of leaves. */
export function addFarWood(sc: Sculpt, leaves: Foliage, quality: 'high' | 'low'): void {
  const rnd = mulberry32(414);
  for (const c of FAR_CROWNS) {
    addCrown(sc, leaves, c, quality === 'high' ? 130 : 56, quality === 'high' ? 0.62 : 0.8);
    if (rnd() < 0.4) {
      const x = c.x + c.r * 0.9;
      const r = 0.5 + rnd() * 0.7;
      const birch = rnd() < 0.6;
      sc.tube(
        [
          [x, -30, c.z],
          [x + 0.3, c.y - 2, c.z],
          [x, c.y + 3.5, c.z],
        ],
        [r * 1.3, r, r * 0.8],
        birch ? BIRCH : OAK,
        {
          surface: birch ? SURFACE.birch : SURFACE.oak,
          sides: 8,
          cap: true,
        }
      );
    }
  }
}

export const WOOD = { birch: BIRCH, oak: OAK } as const;
