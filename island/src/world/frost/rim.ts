import type { FrostIsletDef } from './layout.ts';
import { FROST_BRIDGES, boundaryRadius } from './layout.ts';
import { mulberry32 } from '../noise.ts';

export interface RimPiece {
  a0: number;
  a1: number;
  mid: number;
  /** 0 = snow cornice, 1 = blue ice shelf, 2 = slate tooth, 3 = open notch */
  kind: number;
  seed: number;
  /** Outward reach in metres beyond the boundary radius. */
  reach: number;
}

const RIM_CACHE = new Map<number, RimPiece[]>();

export function rimPieces(def: FrostIsletDef): RimPiece[] {
  const cached = RIM_CACHE.get(def.index);
  if (cached) return cached;
  const rnd = mulberry32(4400 + def.index * 977);
  const out: RimPiece[] = [];
  let a = 0;
  const twoPi = Math.PI * 2;
  let guard = 0;
  while (a < twoPi - 1e-4 && guard++ < 200) {
    const R = boundaryRadius(def.index, a);
    const mid0 = a;
    const roll = rnd();
    const seed = rnd();
    let kind: number;
    let len: number;
    if (roll < 0.6) {
      kind = 0;
      len = 1.8 + rnd() * 2.2;
    } else if (roll < 0.82) {
      kind = 1;
      len = 0.9 + rnd() * 1.1;
    } else if (roll < 0.93) {
      kind = 2;
      len = 0.55 + rnd() * 0.45;
    } else {
      kind = 3;
      len = 0.45 + rnd() * 0.5;
    }
    let da = len / Math.max(R, 4);
    if (a + da > twoPi) da = twoPi - a;
    if (twoPi - (a + da) < 0.4 / R) da = twoPi - a;
    const mid = a + da * 0.5;
    const Rm = boundaryRadius(def.index, mid);
    const px = def.x + Math.cos(mid) * Rm;
    const pz = def.z + Math.sin(mid) * Rm;
    // keep bridge approaches open
    for (const b of FROST_BRIDGES) {
      if (b.from !== def.index && b.to !== def.index) continue;
      const hx = b.from === def.index ? b.startX : b.endX;
      const hz = b.from === def.index ? b.startZ : b.endZ;
      if (Math.hypot(px - hx, pz - hz) < 2.0) kind = 3;
    }
    if (kind === 2 && Math.sin(mid) > -0.05) kind = 0;
    let reach = 0;
    if (kind === 0) reach = 0.34 + 0.24 * rnd() + 0.1 * Math.sin(mid * 5 + def.phase);
    else if (kind === 1) reach = 0.55 + 0.3 * rnd();
    else if (kind === 2) reach = 0.3 + 0.2 * rnd();
    out.push({ a0: mid0, a1: a, mid, kind, seed, reach });
    a = a + da;
  }
  RIM_CACHE.set(def.index, out);
  return out;
}
