import { distToSegment } from '../noise.ts';
import {
  ARCHIVE_BRIDGES,
  ARCHIVE_CURIO,
  ARCHIVE_ISLET_DEFS,
  ARCHIVE_PLATES,
  ARCHIVE_SOLIDS,
  BRIDGE_WIDTH,
  PATH_WIDTH,
  boundaryRadius,
  insideIslet,
  pathDistanceAt,
} from './layout.ts';

/** Metres a sight line climbs for each metre it runs back to the camera. */
const SIGHT_SLOPE = 18.5 / 15.5;
const SIGHT_REACH = 23;

let walkable: { x: number; z: number }[] | null = null;

function walkablePoints(): { x: number; z: number }[] {
  if (walkable) return walkable;
  walkable = [];
  for (const d of ARCHIVE_ISLET_DEFS) {
    const r = Math.ceil(d.radius * 1.16);
    for (let x = -r; x <= r; x++) {
      for (let z = -r; z <= r; z++) {
        if (insideIslet(d.index, d.x + x, d.z + z)) walkable.push({ x: d.x + x, z: d.z + z });
      }
    }
  }
  for (const b of ARCHIVE_BRIDGES) {
    for (let t = 0; t <= b.length; t++) {
      for (const lat of [-0.5, 0, 0.5]) {
        const w = lat * BRIDGE_WIDTH;
        walkable.push({ x: b.startX + b.dirX * t + b.nx * w, z: b.startZ + b.dirZ * t + b.nz * w });
      }
    }
  }
  return walkable;
}

/** How tall something `r` wide may stand here before it comes between the camera and walkable ground. */
export function clearHeight(x: number, z: number, r: number): number {
  let best = Infinity;
  const wide = r + 0.35;
  for (const p of walkablePoints()) {
    const dx = p.x - x;
    if (Math.abs(dx) >= wide || p.z >= z) continue;
    const back = z - p.z - Math.sqrt(wide * wide - dx * dx);
    if (back < SIGHT_REACH) best = Math.min(best, Math.max(0, back) * SIGHT_SLOPE);
  }
  return best;
}

export function bridgeDistance(x: number, z: number): number {
  let best = Infinity;
  for (const b of ARCHIVE_BRIDGES) {
    best = Math.min(best, distToSegment(x, z, b.colStartX, b.colStartZ, b.colEndX, b.colEndZ).dist);
  }
  return best;
}

/** Free of everything that plays: carpets, lecterns, curios, plates, solid props and the bridge heads. */
export function freeGround(islet: number, x: number, z: number, r: number): boolean {
  if (!insideIslet(islet, x, z, r)) return false;
  if (pathDistanceAt(islet, x, z) < PATH_WIDTH * 0.5 + r + 0.15) return false;
  if (bridgeDistance(x, z) < BRIDGE_WIDTH * 0.5 + r + 0.2) return false;
  for (const c of ARCHIVE_SOLIDS) if (c.islet === islet && Math.hypot(x - c.x, z - c.z) < c.r + r) return false;
  for (const c of ARCHIVE_CURIO) if (c.islet === islet && Math.hypot(x - c.x, z - c.z) < 1.4 + r) return false;
  if (islet === 0) for (const p of ARCHIVE_PLATES) if (Math.hypot(x - p.x, z - p.z) < 1.3 + r) return false;
  return true;
}

export interface RimPoint {
  readonly x: number;
  readonly z: number;
  /** Direction that points out of the hall, square to its wall. */
  readonly out: number;
  /** Metres along the wall. */
  readonly along: number;
}

/** A point on the wall line of a hall, `beyond` metres outside its edge. */
export function onRim(islet: number, angle: number, beyond: number): { x: number; z: number; out: number } {
  const d = ARCHIVE_ISLET_DEFS[islet]!;
  const e = 0.01;
  const r0 = boundaryRadius(islet, angle - e);
  const r1 = boundaryRadius(islet, angle + e);
  const tx = Math.cos(angle + e) * r1 - Math.cos(angle - e) * r0;
  const tz = Math.sin(angle + e) * r1 - Math.sin(angle - e) * r0;
  const out = Math.atan2(-tx, tz);
  const r = boundaryRadius(islet, angle);
  return {
    x: d.x + Math.cos(angle) * r + Math.cos(out) * beyond,
    z: d.z + Math.sin(angle) * r + Math.sin(out) * beyond,
    out,
  };
}

/** Points at equal distances along the wall, starting at the front of the hall. */
export function rimPoints(islet: number, spacing: number, beyond: number): RimPoint[] {
  const fine = 720;
  const pts = Array.from({ length: fine + 1 }, (_, k) => onRim(islet, Math.PI / 2 + (k / fine) * Math.PI * 2, beyond));
  const len = [0];
  for (let k = 1; k <= fine; k++)
    len.push(len[k - 1]! + Math.hypot(pts[k]!.x - pts[k - 1]!.x, pts[k]!.z - pts[k - 1]!.z));
  const total = len[fine]!;
  const n = Math.max(3, Math.round(total / spacing));
  const out: RimPoint[] = [];
  let at = 0;
  for (let k = 0; k < n; k++) {
    const want = (k / n) * total;
    while (len[at + 1]! < want) at++;
    const p = pts[at]!;
    out.push({ x: p.x, z: p.z, out: p.out, along: want });
  }
  return out;
}
