import type { Islet } from '../../core/contracts.ts';
import { clamp, distToSegment, smoothstep } from '../noise.ts';

export interface FrostIsletDef {
  readonly index: number;
  readonly x: number;
  readonly z: number;
  readonly radius: number;
  readonly depth: number;
  readonly phase: number;
  readonly arenaRadius: number;
  readonly clearRadius: number;
  /** Major axis of an elongated terrace in radians; -1 for round terraces. */
  readonly stretchAxis: number;
  /** Half-width of the stretch as a fraction of the radius. */
  readonly stretch: number;
}

export const FROST_ISLET_DEFS: readonly FrostIsletDef[] = [
  {
    index: 0,
    x: 0,
    z: 14,
    radius: 12,
    depth: 10.5,
    phase: 0.6,
    arenaRadius: 3.4,
    clearRadius: 4.6,
    stretchAxis: -1,
    stretch: 0,
  },
  {
    index: 1,
    x: -31,
    z: -10,
    radius: 16,
    depth: 12.5,
    phase: 2.3,
    arenaRadius: 5.4,
    clearRadius: 6.8,
    stretchAxis: -1,
    stretch: 0,
  },
  {
    index: 2,
    x: -4,
    z: -45,
    radius: 17,
    depth: 13.5,
    phase: 3.8,
    arenaRadius: 5.4,
    clearRadius: 6.8,
    stretchAxis: -1,
    stretch: 0,
  },
  {
    index: 3,
    x: 38,
    z: -13,
    radius: 19,
    depth: 14.5,
    phase: 5.1,
    arenaRadius: 5.4,
    clearRadius: 6.8,
    stretchAxis: 0.9,
    stretch: 0.15,
  },
  {
    index: 4,
    x: 67,
    z: 36,
    radius: 23,
    depth: 16.5,
    phase: 1.2,
    arenaRadius: 11.0,
    clearRadius: 12.4,
    stretchAxis: -1,
    stretch: 0,
  },
];

export const FROST_ISLETS: readonly Islet[] = FROST_ISLET_DEFS.map((d) => ({
  x: d.x,
  z: d.z,
  radius: d.radius,
}));

export const BRIDGE_WIDTH = 4.2;
export const PATH_WIDTH = 1.7;
export const BRIDGE_DECK_Y = 0.12;

export function boundaryRadius(isletIndex: number, angle: number): number {
  const d = FROST_ISLET_DEFS[isletIndex]!;
  const p = d.phase;
  const n =
    1 +
    0.045 * Math.sin(3 * angle + p * 1.3) +
    0.028 * Math.sin(5 * angle - p * 0.9 + 1.1) +
    0.014 * Math.sin(8 * angle + p * 2.1 + 0.7) +
    0.008 * Math.sin(11 * angle - p * 1.7);
  if (d.stretch > 0 && d.stretchAxis >= 0) {
    return d.radius * n * (1 + d.stretch * Math.cos(2 * (angle - d.stretchAxis)));
  }
  return d.radius * n;
}

export function insideIslet(i: number, x: number, z: number, margin = 0): boolean {
  const d = FROST_ISLET_DEFS[i]!;
  const dx = x - d.x;
  const dz = z - d.z;
  const dist = Math.hypot(dx, dz);
  if (dist > d.radius * 1.3) return false;
  const r = boundaryRadius(i, Math.atan2(dz, dx));
  return dist <= r - margin;
}

export function isletAt(x: number, z: number): number {
  for (let i = 0; i < FROST_ISLET_DEFS.length; i++) {
    if (insideIslet(i, x, z)) return i;
  }
  return -1;
}

export function heightAtIslet(_i: number, _x: number, _z: number): number {
  return 0;
}

export interface BridgeDef {
  readonly index: number;
  readonly from: number;
  readonly to: number;
  readonly startX: number;
  readonly startZ: number;
  readonly endX: number;
  readonly endZ: number;
  readonly dirX: number;
  readonly dirZ: number;
  readonly nx: number;
  readonly nz: number;
  readonly length: number;
  readonly colStartX: number;
  readonly colStartZ: number;
  readonly colEndX: number;
  readonly colEndZ: number;
  readonly colLength: number;
}

export const FROST_BRIDGES: readonly BridgeDef[] = (() => {
  const out: BridgeDef[] = [];
  for (let i = 0; i < FROST_ISLET_DEFS.length - 1; i++) {
    const a = FROST_ISLET_DEFS[i]!;
    const b = FROST_ISLET_DEFS[i + 1]!;
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const centerDist = Math.hypot(dx, dz);
    const dirX = dx / centerDist;
    const dirZ = dz / centerDist;
    const angA = Math.atan2(dirZ, dirX);
    const angB = Math.atan2(-dirZ, -dirX);
    const ra = boundaryRadius(i, angA);
    const rb = boundaryRadius(i + 1, angB);
    const startX = a.x + dirX * ra;
    const startZ = a.z + dirZ * ra;
    const endX = b.x - dirX * rb;
    const endZ = b.z - dirZ * rb;
    const length = Math.hypot(endX - startX, endZ - startZ);
    const extend = 1.6;
    out.push({
      index: i,
      from: i,
      to: i + 1,
      startX,
      startZ,
      endX,
      endZ,
      dirX,
      dirZ,
      nx: -dirZ,
      nz: dirX,
      length,
      colStartX: startX - dirX * extend,
      colStartZ: startZ - dirZ * extend,
      colEndX: endX + dirX * extend,
      colEndZ: endZ + dirZ * extend,
      colLength: length + extend * 2,
    });
  }
  return out;
})();

export function bridgeHeadOnIslet(bridgeIndex: number, isletIndex: number): { x: number; z: number } | null {
  const b = FROST_BRIDGES[bridgeIndex];
  if (!b) return null;
  if (b.from === isletIndex) return { x: b.startX, z: b.startZ };
  if (b.to === isletIndex) return { x: b.endX, z: b.endZ };
  return null;
}

export interface PathSeg {
  readonly ax: number;
  readonly az: number;
  readonly bx: number;
  readonly bz: number;
}

function addPolyline(segs: PathSeg[], pts: readonly { x: number; z: number }[]): void {
  for (let k = 0; k < pts.length - 1; k++) {
    segs.push({ ax: pts[k]!.x, az: pts[k]!.z, bx: pts[k + 1]!.x, bz: pts[k + 1]!.z });
  }
}

function quadPoints(
  ax: number,
  az: number,
  cx: number,
  cz: number,
  bx: number,
  bz: number,
  steps: number
): { x: number; z: number }[] {
  const pts: { x: number; z: number }[] = [];
  for (let k = 0; k <= steps; k++) {
    const t = k / steps;
    const u = 1 - t;
    pts.push({ x: u * u * ax + 2 * u * t * cx + t * t * bx, z: u * u * az + 2 * u * t * cz + t * t * bz });
  }
  return pts;
}

export const FROST_SNOWMAN: { readonly x: number; readonly z: number } = (() => {
  const b = FROST_BRIDGES[0]!;
  const back = 5.8;
  return { x: b.startX - b.dirX * back, z: b.startZ - b.dirZ * back };
})();

/** Ice wall closing the first bridge. `dir` is the bridge heading in radians; the wall spans perpendicular to it. */
export const FROST_WALL: { readonly x: number; readonly z: number; readonly dir: number; readonly w: number } = (() => {
  const b = FROST_BRIDGES[0]!;
  return {
    x: b.startX + b.dirX * 0.25,
    z: b.startZ + b.dirZ * 0.25,
    dir: Math.atan2(b.dirZ, b.dirX),
    w: BRIDGE_WIDTH + 1.2,
  };
})();

export type CurioKind = 'fishingHole' | 'woolTent';

export interface CurioSpot {
  /** Islet that gains the curio once its arena is cleared. */
  readonly islet: number;
  readonly kind: CurioKind;
  readonly x: number;
  readonly z: number;
}

export const FROST_CURIO: readonly CurioSpot[] = [
  (() => {
    const b = FROST_BRIDGES[1]!;
    return {
      islet: 1,
      kind: 'fishingHole' as const,
      x: b.startX - b.dirX * 3.4 + b.nx * 3.0,
      z: b.startZ - b.dirZ * 3.4 + b.nz * 3.0,
    };
  })(),
  (() => {
    const b = FROST_BRIDGES[2]!;
    return {
      islet: 2,
      kind: 'woolTent' as const,
      x: b.startX - b.dirX * 3.4 + b.nx * 3.0,
      z: b.startZ - b.dirZ * 3.4 + b.nz * 3.0,
    };
  })(),
];

export interface FrostLandmarks {
  /** Last warm basalt patch of Ember Hollow under snow (islet 0). */
  readonly basalt: { readonly x: number; readonly z: number; readonly r: number };
  /** Steaming Titan footprint on the basalt (islet 0). */
  readonly footprint: { readonly x: number; readonly z: number; readonly angle: number };
  /** Stone gate on the back rim of islet 0. */
  readonly gate: { readonly x: number; readonly z: number; readonly angle: number };
  /** Small stone shrine with bell and flags (islet 1). */
  readonly shrine: { readonly x: number; readonly z: number; readonly angle: number };
  /** Row of great copper bells on frames (islet 2). */
  readonly bells: { readonly x: number; readonly z: number; readonly angle: number };
  /** Huge frozen waterfall behind the mirror shelf (islet 3). */
  readonly waterfall: {
    readonly x: number;
    readonly z: number;
    readonly angle: number;
    readonly width: number;
    readonly height: number;
  };
  /** Queen's palace of ice behind the Winter Court (islet 4). */
  readonly palace: { readonly x: number; readonly z: number; readonly angle: number };
}

function innerSpot(i: number, angle: number, radius: number): { x: number; z: number; angle: number } {
  const def = FROST_ISLET_DEFS[i]!;
  const x = def.x + Math.cos(angle) * radius;
  const z = def.z + Math.sin(angle) * radius;
  return { x, z, angle: Math.atan2(def.z - z, def.x - x) };
}

export const FROST_LANDMARKS: FrostLandmarks = (() => {
  const gate = innerSpot(0, -Math.PI / 2, 9.1);
  const shrine = innerSpot(1, -1.78, 11.4);
  const bells = innerSpot(2, -Math.PI / 2, 12.1);
  const waterfall = innerSpot(3, -1.75, 11.8);
  const palace = innerSpot(4, -Math.PI / 2, 15.5);
  return {
    basalt: { x: 3.0, z: 10.2, r: 2.3 },
    footprint: { x: 3.1, z: 10.0, angle: -0.9 },
    gate: { x: gate.x, z: gate.z, angle: gate.angle },
    shrine: { x: shrine.x, z: shrine.z, angle: shrine.angle },
    bells: { x: bells.x, z: bells.z, angle: bells.angle },
    waterfall: { x: waterfall.x, z: waterfall.z, angle: waterfall.angle, width: 11.5, height: 5.4 },
    palace: { x: palace.x, z: palace.z, angle: palace.angle },
  };
})();

export interface FrostCollider {
  readonly islet: number;
  readonly x: number;
  readonly z: number;
  readonly r: number;
}

export interface RockSpot {
  readonly islet: number;
  readonly x: number;
  readonly z: number;
  readonly r: number;
}

function buildRocks(): readonly RockSpot[] {
  const out: RockSpot[] = [];
  const forbidden: { x: number; z: number; r: number }[][] = FROST_ISLET_DEFS.map(() => []);
  for (const c of FROST_CURIO) forbidden[c.islet]!.push({ x: c.x, z: c.z, r: 1.9 });
  for (const c of FROST_LANDMARK_COLLIDERS) forbidden[c.islet]!.push({ x: c.x, z: c.z, r: c.r + 0.6 });
  forbidden[0]!.push({ x: FROST_ECHO.x, z: FROST_ECHO.z, r: 1.8 });
  forbidden[0]!.push({ x: FROST_SNOWMAN.x, z: FROST_SNOWMAN.z, r: 2.0 });
  forbidden[0]!.push({ x: FROST_LANDMARKS.footprint.x, z: FROST_LANDMARKS.footprint.z, r: 2.6 });
  for (let i = 0; i < 4; i++) {
    const def = FROST_ISLET_DEFS[i]!;
    const heads = FROST_BRIDGES.filter((b) => b.from === i || b.to === i).map((b) =>
      b.from === i ? { x: b.startX, z: b.startZ } : { x: b.endX, z: b.endZ }
    );
    const want = i === 0 ? 1 : 2;
    const picked: RockSpot[] = [];
    const cands: { x: number; z: number; r: number; score: number }[] = [];
    for (let k = 0; k < 180; k++) {
      const a = (k / 180) * Math.PI * 2;
      const r = 1.18 + 0.22 * (0.5 + 0.5 * Math.sin(k * 2.7 + i));
      const rad = def.radius * 0.7 + 0.35 * Math.sin(k * 1.3 + i);
      const x = def.x + Math.cos(a) * rad;
      const z = def.z + Math.sin(a) * rad;
      if (!insideIslet(i, x, z, r + 0.7)) continue;
      if (Math.hypot(x - def.x, z - def.z) < def.radius * 0.62 + r) continue;
      if (pathDistanceAt(i, x, z) < PATH_WIDTH * 0.5 + r + 0.55) continue;
      let ok = true;
      for (const h of heads) {
        if (Math.hypot(x - h.x, z - h.z) < 5.6 + r) ok = false;
      }
      for (const f of forbidden[i]!) {
        if (Math.hypot(x - f.x, z - f.z) < f.r + r) ok = false;
      }
      if (!ok) continue;
      let minHead = 99;
      for (const h of heads) minHead = Math.min(minHead, Math.hypot(x - h.x, z - h.z));
      const backBias = (def.z - z) / def.radius;
      cands.push({ x, z, r, score: minHead * 0.4 + backBias * 2.2 + Math.sin(a * 2 + i) * 0.5 });
    }
    cands.sort((a, b) => b.score - a.score);
    for (const c of cands) {
      if (picked.length >= want) break;
      let far = true;
      for (const p of picked) {
        if (Math.hypot(c.x - p.x, c.z - p.z) < c.r + p.r + 4.5) far = false;
      }
      if (!far) continue;
      picked.push({ islet: i, x: c.x, z: c.z, r: c.r });
    }
    out.push(...picked);
  }
  return out;
}

const FROST_PATHS_SEED: readonly (readonly PathSeg[])[] = (() => {
  const result: (readonly PathSeg[])[] = [];
  const centers = FROST_ISLET_DEFS;
  for (let i = 0; i < centers.length; i++) {
    const def = centers[i]!;
    const segs: PathSeg[] = [];
    if (i === 0) {
      const b = FROST_BRIDGES[0]!;
      const start = { x: def.x + 3.1, z: def.z + 3.7 };
      const center = { x: def.x, z: def.z };
      const snow = { x: FROST_SNOWMAN.x, z: FROST_SNOWMAN.z };
      addPolyline(segs, [start, center, snow, { x: b.startX, z: b.startZ }]);
    } else if (i === centers.length - 1) {
      const inB = FROST_BRIDGES[i - 1]!;
      const head = { x: inB.endX, z: inB.endZ };
      const tip = { x: def.x + 0.2, z: def.z + 2.2 };
      const cx = def.x - 1.3;
      const cz = def.z - 1.4;
      addPolyline(segs, quadPoints(head.x, head.z, cx, cz, tip.x, tip.z, 4));
    } else {
      const inB = FROST_BRIDGES[i - 1]!;
      const outB = FROST_BRIDGES[i]!;
      const ax = inB.endX;
      const az = inB.endZ;
      const bx = outB.startX;
      const bz = outB.startZ;
      const dx = bx - ax;
      const dz = bz - az;
      const len = Math.hypot(dx, dz) || 1;
      const side = i % 2 === 0 ? 1 : -1;
      const control = {
        x: def.x - (dz / len) * 1.7 * side,
        z: def.z + (dx / len) * 1.7 * side,
      };
      addPolyline(segs, quadPoints(ax, az, control.x, control.z, bx, bz, 4));
    }
    result.push(segs);
  }
  return result;
})();

export const FROST_PATHS: readonly (readonly PathSeg[])[] = FROST_PATHS_SEED;

export const FROST_ECHO: { readonly x: number; readonly z: number; readonly angle: number } = (() => {
  const seg = FROST_PATHS_SEED[0]![1]!;
  const t = 0.42;
  const mx = seg.ax + (seg.bx - seg.ax) * t;
  const mz = seg.az + (seg.bz - seg.az) * t;
  const dx = seg.bx - seg.ax;
  const dz = seg.bz - seg.az;
  const len = Math.hypot(dx, dz) || 1;
  const nx = -dz / len;
  const nz = dx / len;
  const off = 2.05;
  const ex = mx + nx * off;
  const ez = mz + nz * off;
  return { x: ex, z: ez, angle: Math.atan2(mz - ez, mx - ex) };
})();

export const FROST_LANDMARK_COLLIDERS: readonly FrostCollider[] = (() => {
  const out: FrostCollider[] = [];
  const spot = (
    islet: number,
    frame: { x: number; z: number; angle: number },
    lx: number,
    lz: number,
    r: number
  ): void => {
    const c = Math.cos(frame.angle);
    const s = Math.sin(frame.angle);
    out.push({ islet, x: frame.x - s * lx + c * lz, z: frame.z + c * lx + s * lz, r });
  };
  const g = FROST_LANDMARKS.gate;
  spot(0, g, 0, 0, 2.9);
  spot(0, g, -2.08, 0, 0.9);
  spot(0, g, 2.08, 0, 0.9);
  out.push({ islet: 0, x: FROST_ECHO.x, z: FROST_ECHO.z, r: 0.75 });
  const sh = FROST_LANDMARKS.shrine;
  spot(1, sh, 0, 0, 3.3);
  const bf = FROST_LANDMARKS.bells;
  for (const lx of [-4.9, -2.45, 0, 2.45, 4.9]) spot(2, bf, lx, 0, 1.5);
  for (const lx of [-6.2, 6.2]) spot(2, bf, lx, -0.5, 1.15);
  const wf = FROST_LANDMARKS.waterfall;
  for (const lx of [-6.3, -3.2, 0, 3.2, 6.3]) spot(3, wf, lx, -3.2, 3.6);
  for (const lx of [-9.4, 9.4]) spot(3, wf, lx, -3.2, 2.8);
  for (const lx of [-6, -3, 0, 3, 6]) spot(3, wf, lx, -6.4, 3.0);
  const pal = FROST_LANDMARKS.palace;
  for (const lx of [-4.2, -2.1, 0, 2.1, 4.2]) spot(4, pal, lx, -1.8, 2.6);
  for (const lx of [-4.0, -2.0, 0, 2.0, 4.0]) spot(4, pal, lx, 0.7, 2.2);
  return out;
})();

export function pathDistanceAt(isletIndex: number, x: number, z: number): number {
  const segs = FROST_PATHS[isletIndex]!;
  let best = Infinity;
  for (let k = 0; k < segs.length; k++) {
    const s = segs[k]!;
    const d = distToSegment(x, z, s.ax, s.az, s.bx, s.bz).dist;
    if (d < best) best = d;
  }
  return best;
}

export function pathSegmentsFor(isletIndex: number): PathSeg[] {
  return FROST_PATHS[isletIndex]!.slice(0, 7);
}

export const FROST_ROCKS: readonly RockSpot[] = buildRocks();

/** Camp fires of the second journey, per islet. Their light warms a circle of this size. */
export const FIRE_WARMTH = 3;
export const FROST_FIRES: readonly (readonly { readonly x: number; readonly z: number }[])[] = [
  [],
  [
    [-6.4, 3.2],
    [3.2, -6.4],
  ],
  [
    [-6.8, -3.4],
    [6.8, 1.7],
  ],
  [
    [-7.6, 1.9],
    [7.6, -1.9],
  ],
  [
    [-9.2, 2.3],
    [6.9, -6.9],
    [4.6, 9.2],
  ],
].map((list, i) => list.map(([x, z]) => ({ x: FROST_ISLET_DEFS[i]!.x + x!, z: FROST_ISLET_DEFS[i]!.z + z! })));

export function clampToRange(x: number, lo: number, hi: number): number {
  return clamp(x, lo, hi);
}

void smoothstep;
