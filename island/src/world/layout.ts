import type { Islet } from '../core/contracts.ts';
import { clamp, distToSegment, smoothstep } from './noise.ts';

export interface IsletDef {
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
}

export const ISLET_DEFS: readonly IsletDef[] = [
  {
    index: 0,
    x: 0,
    z: 0,
    radius: 12,
    depth: 10.5,
    phase: 0.4,
    arenaRadius: 3.4,
    clearRadius: 4.6,
    waterfall: false,
    waterfallAngle: 0,
  },
  {
    index: 1,
    x: 0,
    z: -38,
    radius: 16,
    depth: 14,
    phase: 1.7,
    arenaRadius: 5.4,
    clearRadius: 6.8,
    waterfall: true,
    waterfallAngle: -1.75,
  },
  {
    index: 2,
    x: 34,
    z: -66,
    radius: 17,
    depth: 15,
    phase: 3.1,
    arenaRadius: 5.4,
    clearRadius: 6.8,
    waterfall: false,
    waterfallAngle: 0,
  },
  {
    index: 3,
    x: 6,
    z: -100,
    radius: 18,
    depth: 16,
    phase: 4.6,
    arenaRadius: 5.4,
    clearRadius: 6.8,
    waterfall: true,
    waterfallAngle: -1.3,
  },
  {
    index: 4,
    x: -34,
    z: -134,
    radius: 23,
    depth: 20,
    phase: 5.9,
    arenaRadius: 11.0,
    clearRadius: 12.4,
    waterfall: false,
    waterfallAngle: 0,
  },
];

export const ISLETS: readonly Islet[] = ISLET_DEFS.map((d) => ({ x: d.x, z: d.z, radius: d.radius }));

export const BRIDGE_WIDTH = 4.2;
export const PATH_WIDTH = 1.7;
export const SHRINE_OFFSET_X = -3.2;
export const SHRINE_OFFSET_Z = -1.6;

export interface BridgeDef {
  readonly index: number;
  readonly from: number;
  readonly to: number;
  /** Rim point on the source islet. */
  readonly startX: number;
  readonly startZ: number;
  /** Rim point on the destination islet. */
  readonly endX: number;
  readonly endZ: number;
  readonly dirX: number;
  readonly dirZ: number;
  readonly nx: number;
  readonly nz: number;
  readonly length: number;
  /** Collision segment, extended into both islets so the eroded corridors overlap. */
  readonly colStartX: number;
  readonly colStartZ: number;
  readonly colEndX: number;
  readonly colEndZ: number;
  readonly colLength: number;
}

export interface PathSeg {
  readonly ax: number;
  readonly az: number;
  readonly bx: number;
  readonly bz: number;
}

export function boundaryRadius(isletIndex: number, angle: number): number {
  const d = ISLET_DEFS[isletIndex];
  const a = angle;
  const p = d.phase;
  const n =
    1 +
    0.058 * Math.sin(3 * a + p * 1.3) +
    0.038 * Math.sin(5 * a - p * 0.9 + 1.1) +
    0.024 * Math.sin(8 * a + p * 2.1 + 0.7) +
    0.014 * Math.sin(11 * a - p * 1.7);
  return d.radius * n;
}

export function isletCenterDist(i: number, x: number, z: number): number {
  const d = ISLET_DEFS[i];
  return Math.hypot(x - d.x, z - d.z);
}

export function insideIslet(i: number, x: number, z: number, margin = 0): boolean {
  const d = ISLET_DEFS[i];
  const dx = x - d.x;
  const dz = z - d.z;
  const dist = Math.hypot(dx, dz);
  if (dist > d.radius * 1.25) return false;
  const r = boundaryRadius(i, Math.atan2(dz, dx));
  return dist <= r - margin;
}

export function isletAt(x: number, z: number): number {
  for (let i = 0; i < ISLET_DEFS.length; i++) {
    if (insideIslet(i, x, z)) return i;
  }
  return -1;
}

function rollingHeight(i: number, x: number, z: number): number {
  const d = ISLET_DEFS[i];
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
  return 0.42 * n * edgeFade * centerFade;
}

export function heightAtIslet(i: number, x: number, z: number): number {
  return rollingHeight(i, x, z);
}

export function heightAtPoint(x: number, z: number): number {
  const i = isletAt(x, z);
  if (i < 0) return 0;
  return rollingHeight(i, x, z);
}

export const BRIDGES: readonly BridgeDef[] = (() => {
  const out: BridgeDef[] = [];
  for (let i = 0; i < ISLET_DEFS.length - 1; i++) {
    const a = ISLET_DEFS[i];
    const b = ISLET_DEFS[i + 1];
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
    const colStartX = startX - dirX * extend;
    const colStartZ = startZ - dirZ * extend;
    const colEndX = endX + dirX * extend;
    const colEndZ = endZ + dirZ * extend;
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
      colStartX,
      colStartZ,
      colEndX,
      colEndZ,
      colLength: length + extend * 2,
    });
  }
  return out;
})();

export function bridgeHeadOnIslet(bridgeIndex: number, isletIndex: number): { x: number; z: number } | null {
  const b = BRIDGES[bridgeIndex];
  if (!b) return null;
  if (b.from === isletIndex) return { x: b.startX, z: b.startZ };
  if (b.to === isletIndex) return { x: b.endX, z: b.endZ };
  return null;
}

function buildPaths(): readonly (readonly PathSeg[])[] {
  const result: (readonly PathSeg[])[] = [];
  for (let i = 0; i < ISLET_DEFS.length; i++) {
    const d = ISLET_DEFS[i];
    const segs: PathSeg[] = [];
    const addPolyline = (pts: { x: number; z: number }[]): void => {
      for (let k = 0; k < pts.length - 1; k++) {
        segs.push({ ax: pts[k].x, az: pts[k].z, bx: pts[k + 1].x, bz: pts[k + 1].z });
      }
    };
    const inBridge = i > 0 ? BRIDGES[i - 1] : null;
    const outBridge = i < BRIDGES.length ? BRIDGES[i] : null;
    const centerX = d.x;
    const centerZ = d.z;
    const arenaR = d.arenaRadius * 0.72;
    if (i === 0) {
      if (outBridge) {
        const hx = outBridge.startX;
        const hz = outBridge.startZ;
        const aimX = centerX + SHRINE_OFFSET_X + 1.9;
        const aimZ = centerZ + SHRINE_OFFSET_Z + 1.0;
        const dx = aimX - hx;
        const dz = aimZ - hz;
        const len = Math.hypot(dx, dz) || 1;
        const nx = -dz / len;
        const nz = dx / len;
        const bend = 1.1 * Math.sin(d.phase);
        addPolyline([
          { x: hx, z: hz },
          { x: hx + dx * 0.48 + nx * bend, z: hz + dz * 0.48 + nz * bend },
          { x: aimX, z: aimZ },
        ]);
      }
    } else if (i === ISLET_DEFS.length - 1) {
      if (inBridge) {
        const hx = inBridge.endX;
        const hz = inBridge.endZ;
        const dx = centerX - hx;
        const dz = centerZ - hz;
        const len = Math.hypot(dx, dz) || 1;
        const nx = -dz / len;
        const nz = dx / len;
        const bend = -1.4 * Math.sin(d.phase * 0.7);
        const aimX = centerX - (dx / len) * arenaR;
        const aimZ = centerZ - (dz / len) * arenaR;
        addPolyline([
          { x: hx, z: hz },
          { x: hx + (aimX - hx) * 0.5 + nx * bend, z: hz + (aimZ - hz) * 0.5 + nz * bend },
          { x: aimX, z: aimZ },
        ]);
      }
    } else {
      if (inBridge) {
        const hx = inBridge.endX;
        const hz = inBridge.endZ;
        const dx = centerX - hx;
        const dz = centerZ - hz;
        const len = Math.hypot(dx, dz) || 1;
        const nx = -dz / len;
        const nz = dx / len;
        const bend = 1.2 * Math.sin(d.phase * 1.1);
        const aimX = centerX - (dx / len) * arenaR;
        const aimZ = centerZ - (dz / len) * arenaR;
        addPolyline([
          { x: hx, z: hz },
          { x: hx + (aimX - hx) * 0.52 + nx * bend, z: hz + (aimZ - hz) * 0.52 + nz * bend },
          { x: aimX, z: aimZ },
        ]);
      }
      if (outBridge) {
        const hx = outBridge.startX;
        const hz = outBridge.startZ;
        const dx = centerX - hx;
        const dz = centerZ - hz;
        const len = Math.hypot(dx, dz) || 1;
        const nx = -dz / len;
        const nz = dx / len;
        const bend = -1.2 * Math.cos(d.phase * 1.3);
        const aimX = centerX - (dx / len) * arenaR;
        const aimZ = centerZ - (dz / len) * arenaR;
        addPolyline([
          { x: aimX, z: aimZ },
          { x: hx + (aimX - hx) * 0.5 + nx * bend, z: hz + (aimZ - hz) * 0.5 + nz * bend },
          { x: hx, z: hz },
        ]);
      }
    }
    while (segs.length > 4) segs.pop();
    result.push(segs);
  }
  return result;
}

export const ISLET_PATHS: readonly (readonly PathSeg[])[] = buildPaths();

export function pathDistanceAt(isletIndex: number, x: number, z: number): number {
  const segs = ISLET_PATHS[isletIndex];
  let best = Infinity;
  for (let k = 0; k < segs.length; k++) {
    const s = segs[k];
    const d = distToSegment(x, z, s.ax, s.az, s.bx, s.bz).dist;
    if (d < best) best = d;
  }
  return best;
}

export function isGrassAt(isletIndex: number, x: number, z: number): boolean {
  if (!insideIslet(isletIndex, x, z, 0.22)) return false;
  if (pathDistanceAt(isletIndex, x, z) < PATH_WIDTH * 0.68) return false;
  return true;
}

/** World-space path segment uniforms for the ground shader. */
export function pathSegmentsFor(isletIndex: number): PathSeg[] {
  return ISLET_PATHS[isletIndex].slice();
}

export function clampToRange(x: number, lo: number, hi: number): number {
  return clamp(x, lo, hi);
}
