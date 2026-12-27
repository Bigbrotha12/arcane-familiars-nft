import type { Islet } from '../../core/contracts.ts';
import { clamp, distToSegment, smoothstep } from '../noise.ts';

export interface EmberIsletDef {
  readonly index: number;
  readonly x: number;
  readonly z: number;
  readonly radius: number;
  readonly depth: number;
  readonly phase: number;
  readonly arenaRadius: number;
  readonly clearRadius: number;
}

export const EMBER_ISLET_DEFS: readonly EmberIsletDef[] = [
  { index: 0, x: 0, z: 10, radius: 12, depth: 8.5, phase: 0.9, arenaRadius: 3.4, clearRadius: 4.6 },
  { index: 1, x: 38, z: -4, radius: 16, depth: 8.2, phase: 2.6, arenaRadius: 5.4, clearRadius: 6.8 },
  { index: 2, x: 42, z: -48, radius: 17, depth: 8.4, phase: 4.1, arenaRadius: 5.4, clearRadius: 6.8 },
  { index: 3, x: 0, z: -66, radius: 18, depth: 8.8, phase: 5.4, arenaRadius: 5.4, clearRadius: 6.8 },
  { index: 4, x: -45.5, z: -40.5, radius: 23, depth: 11.5, phase: 1.9, arenaRadius: 11.0, clearRadius: 12.4 },
];

export const EMBER_ISLETS: readonly Islet[] = EMBER_ISLET_DEFS.map((d) => ({
  x: d.x,
  z: d.z,
  radius: d.radius,
}));

export const BRIDGE_WIDTH = 4.2;
export const PATH_WIDTH = 1.7;
export const BRIDGE_DECK_Y = 0.12;
export const POOL_RADIUS = 2.4;
export const POOL_RIM = 0.68;
export const CHANNEL_WIDTH = 2;

export const EMBER_CENTER_X = 8;
export const EMBER_CENTER_Z = -32;

export function boundaryRadius(isletIndex: number, angle: number): number {
  const d = EMBER_ISLET_DEFS[isletIndex]!;
  const p = d.phase;
  const n =
    1 +
    0.05 * Math.sin(3 * angle + p * 1.3) +
    0.03 * Math.sin(5 * angle - p * 0.9 + 1.1) +
    0.017 * Math.sin(8 * angle + p * 2.1 + 0.7) +
    0.01 * Math.sin(11 * angle - p * 1.7);
  return d.radius * n;
}

export function insideIslet(i: number, x: number, z: number, margin = 0): boolean {
  const d = EMBER_ISLET_DEFS[i]!;
  const dx = x - d.x;
  const dz = z - d.z;
  const dist = Math.hypot(dx, dz);
  if (dist > d.radius * 1.3) return false;
  const r = boundaryRadius(i, Math.atan2(dz, dx));
  return dist <= r - margin;
}

export function isletAt(x: number, z: number): number {
  for (let i = 0; i < EMBER_ISLET_DEFS.length; i++) {
    if (insideIslet(i, x, z)) return i;
  }
  return -1;
}

/** Flat basalt terraces: pools, channels and walkable ground all share y = 0. */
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

export const EMBER_BRIDGES: readonly BridgeDef[] = (() => {
  const out: BridgeDef[] = [];
  for (let i = 0; i < EMBER_ISLET_DEFS.length - 1; i++) {
    const a = EMBER_ISLET_DEFS[i]!;
    const b = EMBER_ISLET_DEFS[i + 1]!;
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
  const b = EMBER_BRIDGES[bridgeIndex];
  if (!b) return null;
  if (b.from === isletIndex) return { x: b.startX, z: b.startZ };
  if (b.to === isletIndex) return { x: b.endX, z: b.endZ };
  return null;
}

export interface PoolSpot {
  readonly x: number;
  readonly z: number;
  readonly r: number;
}

export interface ChannelDef {
  readonly ax: number;
  readonly az: number;
  readonly bx: number;
  readonly bz: number;
  readonly w: number;
}

function fromCenter(i: number, angle: number, radius: number): { x: number; z: number } {
  const d = EMBER_ISLET_DEFS[i]!;
  return { x: d.x + Math.cos(angle) * radius, z: d.z + Math.sin(angle) * radius };
}

export const EMBER_STAIR_ANGLE = -2.4;
export const EMBER_STAIR_DIST = 9.9;
export const EMBER_START_POOL_DIST = 6.2;

const POOL_ANGLES: readonly (readonly number[])[] = [
  [EMBER_STAIR_ANGLE],
  [0.55, -0.55],
  [0.75, -0.45, -1.85],
  [1.35, -0.85, -2.13],
  [1.05, 2.15, -0.2],
];

export const EMBER_POOLS: readonly (readonly PoolSpot[])[] = EMBER_ISLET_DEFS.map((def, i) => {
  if (i === 0) {
    const p = fromCenter(0, EMBER_STAIR_ANGLE, EMBER_START_POOL_DIST);
    return [{ x: p.x, z: p.z, r: POOL_RADIUS }];
  }
  const dist = def.radius * 0.5;
  return POOL_ANGLES[i]!.map((a) => {
    const p = fromCenter(i, a, dist);
    return { x: p.x, z: p.z, r: POOL_RADIUS };
  });
});

const CHANNEL_LINKS: readonly (readonly (readonly [number, number])[])[] = [
  [],
  [],
  [
    [0, 1],
    [1, 2],
  ],
  [
    [0, 1],
    [1, 2],
  ],
  [
    [1, 0],
    [0, 2],
  ],
];

export const EMBER_CHANNELS: readonly (readonly ChannelDef[])[] = EMBER_ISLET_DEFS.map((_, i) => {
  const pools = EMBER_POOLS[i]!;
  return (CHANNEL_LINKS[i] ?? []).map(([ia, ib]) => {
    const a = pools[ia]!;
    const b = pools[ib]!;
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const len = Math.hypot(dx, dz);
    const ux = dx / len;
    const uz = dz / len;
    return {
      ax: a.x + ux * a.r,
      az: a.z + uz * a.r,
      bx: b.x - ux * b.r,
      bz: b.z - uz * b.r,
      w: CHANNEL_WIDTH,
    };
  });
});

/** Raised stones of the second journey: the lava tide never covers them. Per islet, relative spots checked for room. */
const STONE_SPOTS: readonly (readonly (readonly [number, number])[])[] = [
  [],
  [
    [-2, -5],
    [-1, 5.5],
  ],
  [
    [-1, -1.5],
    [-2, 8],
  ],
  [
    [-3.5, -1],
    [8, 1.5],
  ],
  [
    [0, -8],
    [-9.5, -1],
  ],
];

export const STONE_RADIUS = 2.1;
export const STONE_HEIGHT = 0.24;

export const EMBER_STONES: readonly (readonly PoolSpot[])[] = STONE_SPOTS.map((spots, i) =>
  spots.map(([x, z]) => ({ x: EMBER_ISLET_DEFS[i]!.x + x, z: EMBER_ISLET_DEFS[i]!.z + z, r: STONE_RADIUS }))
);

/** How far a full lava tide comes out of a pool, and in from the shore as a share of the islet's radius. */
export const TIDE_REACH: readonly number[] = [0, 17, 17, 18, 21];
export const TIDE_SHORE = 0.4;

export interface EchoSpot {
  readonly x: number;
  readonly z: number;
  /** Direction the carved face looks towards (radians, +x is 0, +z is PI/2). */
  readonly angle: number;
}

export const EMBER_STAIR: { readonly x: number; readonly z: number; readonly angle: number } = (() => {
  const p = fromCenter(0, EMBER_STAIR_ANGLE, EMBER_STAIR_DIST);
  return { x: p.x, z: p.z, angle: EMBER_STAIR_ANGLE };
})();

export type CurioKind = 'brazier' | 'spring';

export interface CurioSpot {
  /** Islet that gains the curio once its arena is cleared. */
  readonly islet: number;
  readonly kind: CurioKind;
  readonly x: number;
  readonly z: number;
}

export const EMBER_CURIO: readonly CurioSpot[] = [
  (() => {
    const b = EMBER_BRIDGES[1]!;
    return {
      islet: 1,
      kind: 'brazier' as const,
      x: b.startX - b.dirX * 3.2 + b.nx * 2.4,
      z: b.startZ - b.dirZ * 3.2 + b.nz * 2.4,
    };
  })(),
  (() => {
    const b = EMBER_BRIDGES[2]!;
    return {
      islet: 2,
      kind: 'spring' as const,
      x: b.startX - b.dirX * 3.2 + b.nx * 2.4,
      z: b.startZ - b.dirZ * 3.2 + b.nz * 2.4,
    };
  })(),
];

export const EMBER_HEARTH: { readonly x: number; readonly z: number; readonly angle: number } = (() => {
  const d = EMBER_ISLET_DEFS[4]!;
  const angle = -Math.PI / 2;
  const r = 14.2;
  return { x: d.x + Math.cos(angle) * r, z: d.z + Math.sin(angle) * r, angle };
})();

export interface PathSeg {
  readonly ax: number;
  readonly az: number;
  readonly bx: number;
  readonly bz: number;
}

function wrapAngle(a: number): number {
  let x = a;
  while (x > Math.PI) x -= Math.PI * 2;
  while (x < -Math.PI) x += Math.PI * 2;
  return x;
}

function addPolyline(segs: PathSeg[], pts: readonly { x: number; z: number }[]): void {
  for (let k = 0; k < pts.length - 1; k++) {
    segs.push({ ax: pts[k]!.x, az: pts[k]!.z, bx: pts[k + 1]!.x, bz: pts[k + 1]!.z });
  }
}

function ringPoint(def: EmberIsletDef, angle: number, radius: number): { x: number; z: number } {
  return { x: def.x + Math.cos(angle) * radius, z: def.z + Math.sin(angle) * radius };
}

function buildEmberPaths(): readonly (readonly PathSeg[])[] {
  const result: (readonly PathSeg[])[] = [];
  for (let i = 0; i < EMBER_ISLET_DEFS.length; i++) {
    const def = EMBER_ISLET_DEFS[i]!;
    const segs: PathSeg[] = [];
    if (i === 0) {
      const b = EMBER_BRIDGES[0]!;
      const head = { x: b.startX, z: b.startZ };
      const pool = EMBER_POOLS[0]![0]!;
      const center = { x: def.x, z: def.z };
      const midX = center.x + (head.x - center.x) * 0.52 + (head.z - center.z) * 0.09;
      const midZ = center.z + (head.z - center.z) * 0.52 - (head.x - center.x) * 0.09;
      addPolyline(segs, [
        { x: EMBER_STAIR.x, z: EMBER_STAIR.z },
        { x: pool.x, z: pool.z },
        center,
        { x: midX, z: midZ },
        head,
      ]);
    } else if (i === EMBER_ISLET_DEFS.length - 1) {
      const inB = EMBER_BRIDGES[i - 1]!;
      const head = { x: inB.endX, z: inB.endZ };
      const aHead = Math.atan2(head.z - def.z, head.x - def.x);
      const rInner = 7.2;
      const sweep = 1.6;
      const pts: { x: number; z: number }[] = [{ x: head.x, z: head.z }, ringPoint(def, aHead + 0.16, rInner + 4.0)];
      const arcPts = 3;
      for (let k = 0; k <= arcPts; k++) {
        const t = k / arcPts;
        pts.push(ringPoint(def, aHead + sweep * t, rInner));
      }
      addPolyline(segs, pts);
    } else {
      const inB = EMBER_BRIDGES[i - 1]!;
      const outB = EMBER_BRIDGES[i]!;
      const inH = { x: inB.endX, z: inB.endZ };
      const outH = { x: outB.startX, z: outB.startZ };
      const aIn = Math.atan2(inH.z - def.z, inH.x - def.x);
      const aOut = Math.atan2(outH.z - def.z, outH.x - def.x);
      const delta = wrapAngle(aOut - aIn);
      const rInner = def.clearRadius * 0.62;
      const pts: { x: number; z: number }[] = [inH];
      const arcPts = 3;
      for (let k = 0; k <= arcPts; k++) {
        const t = k / arcPts;
        const a = aIn + delta * t;
        const bulge = Math.sin(t * Math.PI) * 0.5;
        pts.push(ringPoint(def, a, rInner + bulge));
      }
      pts.push(outH);
      addPolyline(segs, pts);
    }
    result.push(segs);
  }
  return result;
}

export const EMBER_PATHS: readonly (readonly PathSeg[])[] = buildEmberPaths();

export function pathDistanceAt(isletIndex: number, x: number, z: number): number {
  const segs = EMBER_PATHS[isletIndex]!;
  let best = Infinity;
  for (let k = 0; k < segs.length; k++) {
    const s = segs[k]!;
    const d = distToSegment(x, z, s.ax, s.az, s.bx, s.bz).dist;
    if (d < best) best = d;
  }
  return best;
}

export function pathSegmentsFor(isletIndex: number): PathSeg[] {
  return EMBER_PATHS[isletIndex]!.slice(0, 7);
}

export const EMBER_ECHO: EchoSpot = (() => {
  const segs = EMBER_PATHS[0]!;
  const s = segs[segs.length - 2]!;
  const mx = (s.ax + s.bx) * 0.5;
  const mz = (s.az + s.bz) * 0.5;
  const dx = s.bx - s.ax;
  const dz = s.bz - s.az;
  const len = Math.hypot(dx, dz);
  const nx = dz / len;
  const nz = -dx / len;
  const off = 1.75;
  return { x: mx + nx * off, z: mz + nz * off, angle: Math.atan2(-nz, -nx) };
})();

export function channelDistance(channel: ChannelDef, x: number, z: number): number {
  return distToSegment(x, z, channel.ax, channel.az, channel.bx, channel.bz).dist;
}

export type ForgeKind = 'pipe' | 'anvil' | 'rack' | 'chain' | 'gear';

export interface ForgeSpot {
  readonly islet: number;
  readonly kind: ForgeKind;
  readonly x: number;
  readonly z: number;
  readonly angle: number;
  readonly scale: number;
  readonly radius: number;
}

export const EMBER_FORGE_SPOTS: readonly ForgeSpot[] = [
  { islet: 0, kind: 'pipe', x: -1.46, z: 18.07, angle: 1.75, scale: 0.9, radius: 1.8 },
  { islet: 1, kind: 'anvil', x: 30.7, z: 3.4, angle: 0.5, scale: 1.0, radius: 2.1 },
  { islet: 1, kind: 'rack', x: 27.85, z: -6.69, angle: 1.15, scale: 1.0, radius: 2.1 },
  { islet: 2, kind: 'pipe', x: 33.04, z: -41.98, angle: 2.25, scale: 1.1, radius: 2.2 },
  { islet: 2, kind: 'gear', x: 30.0, z: -48.0, angle: 0.4, scale: 1.0, radius: 2.0 },
  { islet: 3, kind: 'rack', x: -6.48, z: -57.1, angle: 0.35, scale: 1.05, radius: 2.1 },
  { islet: 3, kind: 'pipe', x: 0.23, z: -76.99, angle: 1.1, scale: 1.05, radius: 2.2 },
  { islet: 4, kind: 'anvil', x: -31.9, z: -35.53, angle: 2.5, scale: 1.6, radius: 3.0 },
  { islet: 4, kind: 'rack', x: -57.9, z: -48.0, angle: 0.6, scale: 1.45, radius: 2.9 },
];

export interface SpringSpot {
  readonly x: number;
  readonly z: number;
  readonly r: number;
}

export const EMBER_SPRINGS: readonly (readonly SpringSpot[])[] = (() => {
  const out: SpringSpot[][] = [];
  for (let i = 0; i < EMBER_ISLET_DEFS.length; i++) {
    const def = EMBER_ISLET_DEFS[i]!;
    const pools = EMBER_POOLS[i]!;
    const channels = EMBER_CHANNELS[i]!;
    const want = i === 4 ? 3 : 2;
    const landAngles: number[] = [];
    for (const cur of EMBER_CURIO) {
      if (cur.islet === i) landAngles.push(Math.atan2(cur.z - def.z, cur.x - def.x));
    }
    if (i === 0) {
      landAngles.push(EMBER_STAIR_ANGLE, Math.atan2(EMBER_ECHO.z - def.z, EMBER_ECHO.x - def.x));
    }
    if (i === 4) landAngles.push(EMBER_HEARTH.angle);
    const bridges = EMBER_BRIDGES.filter((b) => b.from === i || b.to === i);
    const list: SpringSpot[] = [];
    const candidates: { x: number; z: number; r: number; angle: number; score: number }[] = [];
    for (let k = 0; k < 96; k++) {
      const angle = (k / 96) * Math.PI * 2;
      const sinA = Math.sin(angle);
      const R = boundaryRadius(i, angle);
      const r = i === 4 ? 1.5 : 1.3;
      const dist = R * 0.8;
      const p = fromCenter(i, angle, dist);
      if (!insideIslet(i, p.x, p.z, r + 0.35)) continue;
      if (pathDistanceAt(i, p.x, p.z) < r + PATH_WIDTH * 0.5 + 0.9) continue;
      let ok = true;
      let minClear = 99;
      for (const pool of pools) {
        const clear = Math.hypot(p.x - pool.x, p.z - pool.z) - pool.r - r;
        if (clear < 1.2) ok = false;
        minClear = Math.min(minClear, clear);
      }
      for (const ch of channels) {
        const clear = channelDistance(ch, p.x, p.z) - ch.w * 0.5 - r;
        if (clear < 1.2) ok = false;
        minClear = Math.min(minClear, clear);
      }
      for (const b of bridges) {
        const hx = b.from === i ? b.startX : b.endX;
        const hz = b.from === i ? b.startZ : b.endZ;
        const clear = Math.hypot(p.x - hx, p.z - hz) - 2.4 - r;
        if (clear < 0.9) ok = false;
        minClear = Math.min(minClear, clear);
      }
      for (const la of landAngles) {
        const ax = def.x + Math.cos(la) * (R - r - 3.0);
        const az = def.z + Math.sin(la) * (R - r - 3.0);
        const clear = Math.hypot(p.x - ax, p.z - az) - r - 1.6;
        if (clear < 0.4) ok = false;
        minClear = Math.min(minClear, clear);
      }
      for (const f of EMBER_FORGE_SPOTS) {
        if (f.islet !== i) continue;
        const clear = Math.hypot(p.x - f.x, p.z - f.z) - f.radius - r - 0.6;
        if (clear < 0) ok = false;
        minClear = Math.min(minClear, clear);
      }
      if (!ok) continue;
      candidates.push({ x: p.x, z: p.z, r, angle, score: minClear - Math.max(0, sinA + 0.15) * 22.0 });
    }
    candidates.sort((a, b) => b.score - a.score || a.angle - b.angle);
    for (const c of candidates) {
      if (list.length >= want) break;
      let far = true;
      let minAng = Infinity;
      for (const e of list) {
        const a = Math.atan2(e.z - def.z, e.x - def.x);
        const diff = Math.abs(wrapAngle(a - c.angle));
        minAng = Math.min(minAng, diff);
        if (Math.hypot(e.x - c.x, e.z - c.z) < e.r + c.r + 2.2) far = false;
      }
      if (!far) continue;
      if (list.length === 1 && minAng < 1.35) continue;
      if (list.length === 2 && minAng < 1.05) continue;
      list.push({ x: c.x, z: c.z, r: c.r });
    }
    out.push(list);
  }
  return out;
})();

export function clampToRange(x: number, lo: number, hi: number): number {
  return clamp(x, lo, hi);
}

void smoothstep;
