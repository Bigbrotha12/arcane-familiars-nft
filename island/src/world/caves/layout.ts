import type { Islet } from '../../core/contracts.ts';
import { clamp, distToSegment, fbm2, smoothstep } from '../noise.ts';

export interface CaveIsletDef {
  readonly index: number;
  readonly x: number;
  readonly z: number;
  readonly radius: number;
  readonly depth: number;
  readonly phase: number;
  readonly arenaRadius: number;
  readonly clearRadius: number;
  readonly waterfall: boolean;
  readonly waterfallAngle: number;
  readonly waterfallAngle2: number;
}

export const CAVE_ISLET_DEFS: readonly CaveIsletDef[] = [
  {
    index: 0,
    x: 0,
    z: 12,
    radius: 12,
    depth: 9.5,
    phase: 0.6,
    arenaRadius: 3.4,
    clearRadius: 4.6,
    waterfall: false,
    waterfallAngle: 0,
    waterfallAngle2: 0,
  },
  {
    index: 1,
    x: 35,
    z: -5,
    radius: 16,
    depth: 11.5,
    phase: 2.1,
    arenaRadius: 5.4,
    clearRadius: 6.8,
    waterfall: true,
    waterfallAngle: 4.1,
    waterfallAngle2: 5.15,
  },
  {
    index: 2,
    x: 4,
    z: -36,
    radius: 17,
    depth: 13,
    phase: 3.7,
    arenaRadius: 5.4,
    clearRadius: 6.8,
    waterfall: true,
    waterfallAngle: 4.25,
    waterfallAngle2: 5.1,
  },
  {
    index: 3,
    x: -41,
    z: -27,
    radius: 18,
    depth: 14.5,
    phase: 5.0,
    arenaRadius: 5.4,
    clearRadius: 6.8,
    waterfall: true,
    waterfallAngle: 4.15,
    waterfallAngle2: 5.3,
  },
  {
    index: 4,
    x: -58,
    z: 22,
    radius: 23,
    depth: 16,
    phase: 1.3,
    arenaRadius: 11.0,
    clearRadius: 12.4,
    waterfall: false,
    waterfallAngle: 0,
    waterfallAngle2: 0,
  },
];

export const CAVES_ISLETS: readonly Islet[] = CAVE_ISLET_DEFS.map((d) => ({
  x: d.x,
  z: d.z,
  radius: d.radius,
}));

export const BRIDGE_WIDTH = 4.2;
export const PATH_WIDTH = 1.7;
export const BRIDGE_DECK_Y = 0.12;

export function boundaryRadius(isletIndex: number, angle: number): number {
  const d = CAVE_ISLET_DEFS[isletIndex]!;
  const p = d.phase;
  const n =
    1 +
    0.045 * Math.sin(3 * angle + p * 1.3) +
    0.028 * Math.sin(5 * angle - p * 0.9 + 1.1) +
    0.016 * Math.sin(8 * angle + p * 2.1 + 0.7) +
    0.01 * Math.sin(11 * angle - p * 1.7);
  return d.radius * n;
}

export function insideIslet(i: number, x: number, z: number, margin = 0): boolean {
  const d = CAVE_ISLET_DEFS[i]!;
  const dx = x - d.x;
  const dz = z - d.z;
  const dist = Math.hypot(dx, dz);
  if (dist > d.radius * 1.25) return false;
  const r = boundaryRadius(i, Math.atan2(dz, dx));
  return dist <= r - margin;
}

export function isletAt(x: number, z: number): number {
  for (let i = 0; i < CAVE_ISLET_DEFS.length; i++) {
    if (insideIslet(i, x, z)) return i;
  }
  return -1;
}

function rollingHeight(i: number, x: number, z: number): number {
  const d = CAVE_ISLET_DEFS[i]!;
  const p = d.phase;
  const n =
    0.55 * Math.sin(x * 0.21 + p) * Math.cos(z * 0.18 - p * 0.7) +
    0.3 * Math.sin((x + z) * 0.27 + p * 1.9) +
    0.15 * Math.sin(x * 0.49 - z * 0.43 + p * 0.6);
  const dx = x - d.x;
  const dz = z - d.z;
  const dist = Math.hypot(dx, dz);
  const angle = Math.atan2(dz, dx);
  const edgeDist = boundaryRadius(i, angle) - dist;
  const flatR = d.arenaRadius * 0.92;
  const edgeFade = smoothstep(0, 2.6, edgeDist);
  const centerFade = smoothstep(flatR, flatR + 3.4, dist);
  return 0.4 * n * edgeFade * centerFade;
}

export function heightAtIslet(i: number, x: number, z: number): number {
  return rollingHeight(i, x, z);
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

export const CAVES_BRIDGES: readonly BridgeDef[] = (() => {
  const out: BridgeDef[] = [];
  for (let i = 0; i < CAVE_ISLET_DEFS.length - 1; i++) {
    const a = CAVE_ISLET_DEFS[i]!;
    const b = CAVE_ISLET_DEFS[i + 1]!;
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
  const b = CAVES_BRIDGES[bridgeIndex];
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

function wrapAngle(a: number): number {
  let x = a;
  while (x > Math.PI) x -= Math.PI * 2;
  while (x < -Math.PI) x += Math.PI * 2;
  return x;
}

function circlePoint(def: CaveIsletDef, angle: number, radius: number): { x: number; z: number } {
  return { x: def.x + Math.cos(angle) * radius, z: def.z + Math.sin(angle) * radius };
}

function addPolyline(segs: PathSeg[], pts: readonly { x: number; z: number }[]): void {
  for (let k = 0; k < pts.length - 1; k++) {
    segs.push({ ax: pts[k]!.x, az: pts[k]!.z, bx: pts[k + 1]!.x, bz: pts[k + 1]!.z });
  }
}

function buildCavePaths(): readonly (readonly PathSeg[])[] {
  const result: (readonly PathSeg[])[] = [];
  for (let i = 0; i < CAVE_ISLET_DEFS.length; i++) {
    const def = CAVE_ISLET_DEFS[i]!;
    const segs: PathSeg[] = [];
    if (i === 0) {
      const b = CAVES_BRIDGES[0]!;
      const head = { x: b.startX, z: b.startZ };
      const aHead = Math.atan2(head.z - def.z, head.x - def.x);
      const r = 5.3;
      const sweep = 3.5;
      const arcPts: { x: number; z: number }[] = [head];
      for (let k = 0; k <= 4; k++) {
        const t = k / 4;
        const a = aHead + sweep * t;
        arcPts.push(circlePoint(def, a, r));
      }
      addPolyline(segs, arcPts);
    } else if (i === CAVE_ISLET_DEFS.length - 1) {
      const b = CAVES_BRIDGES[i - 1]!;
      const head = { x: b.endX, z: b.endZ };
      const aHead = Math.atan2(head.z - def.z, head.x - def.x);
      const rOuter = def.clearRadius + 2.2;
      const rEnd = def.clearRadius + 0.25;
      const pts = [
        head,
        circlePoint(def, aHead - 0.16, rOuter),
        circlePoint(def, aHead + 0.2, (rOuter + rEnd) * 0.5 + 0.4),
        circlePoint(def, aHead + 0.42, rEnd),
      ];
      addPolyline(segs, pts);
    } else {
      const inB = CAVES_BRIDGES[i - 1]!;
      const outB = CAVES_BRIDGES[i]!;
      const inH = { x: inB.endX, z: inB.endZ };
      const outH = { x: outB.startX, z: outB.startZ };
      const aIn = Math.atan2(inH.z - def.z, inH.x - def.x);
      const aOut = Math.atan2(outH.z - def.z, outH.x - def.x);
      const delta = wrapAngle(aOut - aIn);
      const r = def.clearRadius + 0.5;
      const pts: { x: number; z: number }[] = [inH];
      const arcPts = 3;
      for (let k = 0; k <= arcPts; k++) {
        const t = k / arcPts;
        const a = aIn + delta * t;
        const bulge = Math.sin(t * Math.PI) * 0.35;
        pts.push(circlePoint(def, a, r + bulge));
      }
      pts.push(outH);
      addPolyline(segs, pts);
    }
    result.push(segs);
  }
  return result;
}

export const CAVES_PATHS: readonly (readonly PathSeg[])[] = buildCavePaths();

export function pathDistanceAt(isletIndex: number, x: number, z: number): number {
  const segs = CAVES_PATHS[isletIndex]!;
  let best = Infinity;
  for (let k = 0; k < segs.length; k++) {
    const s = segs[k]!;
    const d = distToSegment(x, z, s.ax, s.az, s.bx, s.bz).dist;
    if (d < best) best = d;
  }
  return best;
}

export function pathSegmentsFor(isletIndex: number): PathSeg[] {
  return CAVES_PATHS[isletIndex]!.slice(0, 7);
}

const MOSS_SEEDS = [11, 23, 37, 53, 71];
const MOSS_BIAS = [0.0074, 0.0862, 0.009, -0.0438, -0.0381];

function mossValue(i: number, x: number, z: number): number {
  const s = MOSS_SEEDS[i]!;
  const a = fbm2(x * 0.115 + s, z * 0.115 - s * 0.7, s, 3);
  const b = fbm2(x * 0.29 - 3.1, z * 0.29 + 5.2, s + 101, 2);
  return a * 0.7 + b * 0.3 + MOSS_BIAS[i]!;
}

function mossThreshold(def: CaveIsletDef, x: number, z: number): number {
  const d = Math.hypot(x - def.x, z - def.z);
  const clear = 1 - smoothstep(def.clearRadius * 0.25, def.clearRadius * 1.02, d);
  return 0.5 + 0.17 * clear;
}

export function isMossAt(i: number, x: number, z: number): boolean {
  if (!insideIslet(i, x, z, 0.22)) return false;
  if (pathDistanceAt(i, x, z) < PATH_WIDTH * 0.62) return false;
  for (const sp of CAVES_CRYSTALS[i] ?? []) {
    if (Math.hypot(x - sp.x, z - sp.z) < 1.6) return false;
  }
  return mossValue(i, x, z) > mossThreshold(CAVE_ISLET_DEFS[i]!, x, z);
}

/** Radius of the light round the active hero while the caves are dark. */
export const DARK_HERO_LIGHT = 4.8;

export interface CrystalSpot {
  readonly x: number;
  readonly z: number;
}

export interface EchoSpot {
  readonly x: number;
  readonly z: number;
  /** Direction the carved face looks towards (radians, +x is 0, +z is PI/2). */
  readonly angle: number;
}

export const CAVES_ECHO: EchoSpot = (() => {
  const def = CAVE_ISLET_DEFS[0]!;
  const angle = 2.2;
  const p = circlePoint(def, angle, 5.3 - 1.35);
  return { x: p.x, z: p.z, angle };
})();

const CRYSTAL_CLEARANCE = 1.5;

function crystalRingClear(index: number, radius: number, rot: number, count: number): number | null {
  let minPath = Infinity;
  for (let k = 0; k < count; k++) {
    const p = circlePoint(CAVE_ISLET_DEFS[index]!, rot + (k * Math.PI * 2) / count, radius);
    if (!insideIslet(index, p.x, p.z, CRYSTAL_CLEARANCE)) return null;
    const pd = pathDistanceAt(index, p.x, p.z);
    if (pd < minPath) minPath = pd;
    for (const b of CAVES_BRIDGES) {
      if (b.from !== index && b.to !== index) continue;
      const hx = b.from === index ? b.startX : b.endX;
      const hz = b.from === index ? b.startZ : b.endZ;
      if (Math.hypot(p.x - hx, p.z - hz) < 3) return null;
    }
  }
  return minPath;
}

function chooseCrystalRing(index: number, radius: number, count: number, preferred: number): CrystalSpot[] {
  let bestRot = preferred;
  let bestClear = -Infinity;
  const steps = 720;
  for (let s = 0; s < steps; s++) {
    const rot = (s / steps) * Math.PI * 2;
    const clear = crystalRingClear(index, radius, rot, count);
    if (clear === null || clear <= bestClear + 1e-6) continue;
    bestClear = clear;
    bestRot = rot;
  }
  const out: CrystalSpot[] = [];
  for (let k = 0; k < count; k++)
    out.push(circlePoint(CAVE_ISLET_DEFS[index]!, bestRot + (k * Math.PI * 2) / count, radius));
  return out;
}

function chooseStartCrystal(radius: number): CrystalSpot {
  const def = CAVE_ISLET_DEFS[0]!;
  let bestAngle = 0;
  let bestClear = -Infinity;
  const steps = 720;
  for (let s = 0; s < steps; s++) {
    const angle = (s / steps) * Math.PI * 2;
    const p = circlePoint(def, angle, radius);
    if (!insideIslet(0, p.x, p.z, CRYSTAL_CLEARANCE)) continue;
    const pd = pathDistanceAt(0, p.x, p.z);
    if (pd < PATH_WIDTH * 0.5 + 1) continue;
    if (Math.hypot(p.x - CAVES_ECHO.x, p.z - CAVES_ECHO.z) < 4) continue;
    let bridgeNear = false;
    for (const b of CAVES_BRIDGES) {
      if (b.from !== 0) continue;
      if (Math.hypot(p.x - b.startX, p.z - b.startZ) < 3) bridgeNear = true;
    }
    if (bridgeNear) continue;
    if (pd > bestClear + 1e-6) {
      bestClear = pd;
      bestAngle = angle;
    }
  }
  return circlePoint(def, bestAngle, radius);
}

export const CAVES_CRYSTALS: readonly (readonly CrystalSpot[])[] = CAVE_ISLET_DEFS.map((def, i) => {
  const r = (def.radius - 1.6) * 0.55;
  if (i === 0) return [chooseStartCrystal(r)];
  const preferred = def.phase * 0.41 + 0.3;
  return chooseCrystalRing(i, r, 4, preferred);
});

export function clampToRange(x: number, lo: number, hi: number): number {
  return clamp(x, lo, hi);
}
