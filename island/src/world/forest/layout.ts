import type { Islet } from '../../core/contracts.ts';
import { distToSegment } from '../noise.ts';

export interface ForestIsletDef {
  readonly index: number;
  readonly x: number;
  readonly z: number;
  readonly radius: number;
  /** How far the root plateau reaches down before it thins into single roots. */
  readonly depth: number;
  readonly phase: number;
  readonly arenaRadius: number;
  readonly clearRadius: number;
}

export const FOREST_ISLET_DEFS: readonly ForestIsletDef[] = [
  { index: 0, x: 0, z: 12, radius: 12, depth: 11, phase: 0.9, arenaRadius: 3.4, clearRadius: 4.6 },
  { index: 1, x: 22, z: -19.5, radius: 16, depth: 13, phase: 2.7, arenaRadius: 5.4, clearRadius: 6.8 },
  { index: 2, x: -19.5, z: -32, radius: 17, depth: 13, phase: 4.4, arenaRadius: 5.4, clearRadius: 6.8 },
  { index: 3, x: -7.5, z: -77, radius: 19, depth: 14, phase: 5.6, arenaRadius: 5.8, clearRadius: 7.4 },
  { index: 4, x: 44, z: -88, radius: 23, depth: 16, phase: 1.5, arenaRadius: 11, clearRadius: 12.4 },
];

export const FOREST_ISLETS: readonly Islet[] = FOREST_ISLET_DEFS.map((d) => ({ x: d.x, z: d.z, radius: d.radius }));

export const BRIDGE_WIDTH = 4.2;
export const PATH_WIDTH = 1.9;
export const BRIDGE_DECK_Y = 0.12;

export function boundaryRadius(isletIndex: number, angle: number): number {
  const d = FOREST_ISLET_DEFS[isletIndex]!;
  const p = d.phase;
  return (
    d.radius *
    (1 +
      0.042 * Math.sin(2 * angle + p * 1.9) +
      0.036 * Math.sin(3 * angle - p * 1.1 + 0.6) +
      0.024 * Math.sin(5 * angle + p * 0.7) +
      0.012 * Math.sin(9 * angle - p * 2.3))
  );
}

export function insideIslet(i: number, x: number, z: number, margin = 0): boolean {
  const d = FOREST_ISLET_DEFS[i]!;
  const dx = x - d.x;
  const dz = z - d.z;
  const dist = Math.hypot(dx, dz);
  if (dist > d.radius * 1.2) return false;
  return dist <= boundaryRadius(i, Math.atan2(dz, dx)) - margin;
}

export function isletAt(x: number, z: number): number {
  for (let i = 0; i < FOREST_ISLET_DEFS.length; i++) if (insideIslet(i, x, z)) return i;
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

const BRIDGE_OVERLAP = 1.6;

export const FOREST_BRIDGES: readonly BridgeDef[] = FOREST_ISLET_DEFS.slice(0, -1).map((a, i) => {
  const b = FOREST_ISLET_DEFS[i + 1]!;
  const centers = Math.hypot(b.x - a.x, b.z - a.z);
  const dirX = (b.x - a.x) / centers;
  const dirZ = (b.z - a.z) / centers;
  const ra = boundaryRadius(i, Math.atan2(dirZ, dirX));
  const rb = boundaryRadius(i + 1, Math.atan2(-dirZ, -dirX));
  const startX = a.x + dirX * ra;
  const startZ = a.z + dirZ * ra;
  const endX = b.x - dirX * rb;
  const endZ = b.z - dirZ * rb;
  const length = centers - ra - rb;
  return {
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
    colStartX: startX - dirX * BRIDGE_OVERLAP,
    colStartZ: startZ - dirZ * BRIDGE_OVERLAP,
    colEndX: endX + dirX * BRIDGE_OVERLAP,
    colEndZ: endZ + dirZ * BRIDGE_OVERLAP,
    colLength: length + BRIDGE_OVERLAP * 2,
  };
});

export function bridgeHeadOnIslet(bridgeIndex: number, isletIndex: number): { x: number; z: number } | null {
  const b = FOREST_BRIDGES[bridgeIndex];
  if (!b) return null;
  if (b.from === isletIndex) return { x: b.startX, z: b.startZ };
  if (b.to === isletIndex) return { x: b.endX, z: b.endZ };
  return null;
}

/** A point `back` metres before the start of a bridge and `side` metres to the side of its axis. */
function beforeBridge(index: number, back: number, side: number): { x: number; z: number } {
  const b = FOREST_BRIDGES[index]!;
  return {
    x: b.startX - b.dirX * back + b.nx * side,
    z: b.startZ - b.dirZ * back + b.nz * side,
  };
}

/** Root door closing the first bridge. `dir` is the bridge heading in radians; the door spans perpendicular to it. */
export const FOREST_DOOR: { readonly x: number; readonly z: number; readonly dir: number; readonly w: number } =
  (() => {
    const b = FOREST_BRIDGES[0]!;
    return {
      x: b.startX + b.dirX * 0.25,
      z: b.startZ + b.dirZ * 0.25,
      dir: Math.atan2(b.dirZ, b.dirX),
      w: BRIDGE_WIDTH + 1.2,
    };
  })();

export type CurioKind = 'fireflyJar' | 'moonWell';

export interface CurioSpot {
  /** Islet that gains the curio once its arena is cleared. */
  readonly islet: number;
  readonly kind: CurioKind;
  readonly x: number;
  readonly z: number;
}

export const FOREST_CURIO: readonly CurioSpot[] = [
  { islet: 1, kind: 'fireflyJar', ...beforeBridge(1, 3.4, -3) },
  { islet: 2, kind: 'moonWell', ...beforeBridge(2, 3.4, 3) },
];

export interface PathSeg {
  readonly ax: number;
  readonly az: number;
  readonly bx: number;
  readonly bz: number;
}

type Point = { readonly x: number; readonly z: number };

function polyline(pts: readonly Point[]): PathSeg[] {
  return pts.slice(1).map((p, k) => ({ ax: pts[k]!.x, az: pts[k]!.z, bx: p.x, bz: p.z }));
}

function curve(a: Point, c: Point, b: Point, steps: number): Point[] {
  return Array.from({ length: steps + 1 }, (_, k) => {
    const t = k / steps;
    const u = 1 - t;
    return { x: u * u * a.x + 2 * u * t * c.x + t * t * b.x, z: u * u * a.z + 2 * u * t * c.z + t * t * b.z };
  });
}

/** At most seven segments an islet: the ground shader has room for no more. */
export const FOREST_PATHS: readonly (readonly PathSeg[])[] = FOREST_ISLET_DEFS.map((def, i) => {
  if (i === 0) {
    const out = bridgeHeadOnIslet(0, 0)!;
    return polyline([{ x: def.x - 3.4, z: def.z + 4.2 }, { x: def.x - 1, z: def.z + 1.4 }, beforeBridge(0, 7, 0), out]);
  }
  const from = bridgeHeadOnIslet(i - 1, i)!;
  if (i === FOREST_ISLET_DEFS.length - 1) {
    return polyline(curve(from, { x: def.x - 9, z: def.z + 4.5 }, { x: def.x - 1.5, z: def.z + 0.5 }, 5));
  }
  const to = bridgeHeadOnIslet(i, i)!;
  return polyline(curve(from, { x: def.x, z: def.z }, to, 6));
});

export function pathSegmentsFor(isletIndex: number): readonly PathSeg[] {
  return FOREST_PATHS[isletIndex]!;
}

export function pathDistanceAt(isletIndex: number, x: number, z: number): number {
  let best = Infinity;
  for (const s of FOREST_PATHS[isletIndex]!) best = Math.min(best, distToSegment(x, z, s.ax, s.az, s.bx, s.bz).dist);
  return best;
}

/** Echo carved into a slab of bark that leans beside the start path; `angle` faces the path. */
export const FOREST_ECHO: { readonly x: number; readonly z: number; readonly angle: number } = (() => {
  const p = beforeBridge(0, 8.1, -2.7);
  const b = FOREST_BRIDGES[0]!;
  return { ...p, angle: Math.atan2(b.nz, b.nx) };
})();

export interface LandmarkSpot {
  readonly x: number;
  readonly z: number;
  /** Direction towards the middle of the clearing. */
  readonly angle: number;
}

function spotAt(i: number, angle: number, radius: number): LandmarkSpot {
  const def = FOREST_ISLET_DEFS[i]!;
  return {
    x: def.x + Math.cos(angle) * radius,
    z: def.z + Math.sin(angle) * radius,
    angle: Math.atan2(-Math.sin(angle), -Math.cos(angle)),
  };
}

export const FOREST_LANDMARKS: {
  /** Shelf fungus stair that comes down from Frostpeak, with the last snow on the roots around it. */
  readonly stair: LandmarkSpot;
  /** Hollow stump full of firefly light. */
  readonly stump: LandmarkSpot;
  /** The oldest of the watching trees; the others stand around the clearing. */
  readonly watcher: LandmarkSpot;
  /** Still black pond under the fallen trunk. */
  readonly pond: LandmarkSpot & { readonly r: number };
  /** Carved door and stair down under the roots at the back of the boss clearing. */
  readonly archiveDoor: LandmarkSpot;
} = {
  stair: spotAt(0, -2.2, 9.3),
  stump: spotAt(1, -1.42, 11.9),
  watcher: spotAt(2, -2.12, 18.6),
  pond: { ...spotAt(3, -1.72, 12.6), r: 3.4 },
  archiveDoor: spotAt(4, -1.5, 17.8),
};

export interface ForestCollider {
  readonly islet: number;
  readonly x: number;
  readonly z: number;
  readonly r: number;
}

function beside(islet: number, spot: LandmarkSpot, side: number, front: number, r: number): ForestCollider {
  const c = Math.cos(spot.angle);
  const s = Math.sin(spot.angle);
  return { islet, x: spot.x + c * front - s * side, z: spot.z + s * front + c * side, r };
}

/** Line of the giant trunk that fell across the back of clearing 3: `z` for a distance `dx` along it from the pond. */
export function fallenTrunkZ(dx: number): number {
  return FOREST_LANDMARKS.pond.z - 4.1 + dx * dx * 0.012;
}

function fallenTrunkAt(dx: number): ForestCollider[] {
  const x = FOREST_LANDMARKS.pond.x + dx;
  const z = fallenTrunkZ(dx);
  return [
    { islet: 3, x, z, r: 2.6 },
    { islet: 3, x, z: z - 2.2, r: 2.3 },
  ].filter((c) => insideIslet(3, c.x, c.z, -2.2));
}

export const FOREST_LANDMARK_COLLIDERS: readonly ForestCollider[] = [
  { islet: 0, x: FOREST_ECHO.x, z: FOREST_ECHO.z, r: 0.7 },
  beside(0, FOREST_LANDMARKS.stair, 0, 0, 1.7),
  beside(0, FOREST_LANDMARKS.stair, -1.7, -0.6, 1.2),
  beside(0, FOREST_LANDMARKS.stair, 1.7, -0.6, 1.2),
  // a second row behind each landmark: ground the camera cannot see is not for walking
  beside(0, FOREST_LANDMARKS.stair, -1.2, -2, 1.6),
  beside(0, FOREST_LANDMARKS.stair, 1.2, -2, 1.6),
  beside(1, FOREST_LANDMARKS.stump, 0, 0, 2.5),
  beside(1, FOREST_LANDMARKS.stump, -1.3, -2.2, 1.9),
  beside(1, FOREST_LANDMARKS.stump, 1.3, -2.2, 1.9),
  beside(1, FOREST_LANDMARKS.stump, -2.9, -0.6, 1.8),
  { islet: 3, x: FOREST_LANDMARKS.pond.x, z: FOREST_LANDMARKS.pond.z, r: FOREST_LANDMARKS.pond.r },
  // the fallen trunk, and the strip behind it that nobody could see
  ...[-12.6, -10.4, -7.8, -5.2, -2.6, 0, 2.6, 5.2, 7.8, 10.4, 13, 15.2].flatMap((dx) => fallenTrunkAt(dx)),
  beside(4, FOREST_LANDMARKS.archiveDoor, 0, 0, 2.4),
  beside(4, FOREST_LANDMARKS.archiveDoor, -2.6, -0.4, 1.8),
  beside(4, FOREST_LANDMARKS.archiveDoor, 2.6, -0.4, 1.8),
  ...[-3.6, -1.2, 1.2, 3.6].map((side) => beside(4, FOREST_LANDMARKS.archiveDoor, side, -3, 2.4)),
  // the feet of the standing roots along the back rim
  ...[10, 11, 13, 14, 15, 16].map((k) => {
    const a = (k / 17) * Math.PI * 2 + 0.1;
    return { islet: 4, ...spotAt(4, a, boundaryRadius(4, a) - 0.5), r: 1.5 };
  }),
];

export interface RockSpot {
  readonly islet: number;
  readonly x: number;
  readonly z: number;
  readonly r: number;
}

function rock(islet: number, angle: number, frac: number, r: number): RockSpot {
  const p = spotAt(islet, angle, FOREST_ISLET_DEFS[islet]!.radius * frac);
  return { islet, x: p.x, z: p.z, r };
}

/** Solid props: mossy boulders and old stumps. */
export const FOREST_ROCKS: readonly RockSpot[] = [
  rock(0, 0.35, 0.7, 1.1),
  rock(1, -0.35, 0.74, 1.35),
  rock(1, 0.72, 0.76, 1.1),
  rock(2, -2.65, 0.75, 1.4),
  rock(2, 1.25, 0.78, 1.15),
  rock(3, -2.75, 0.74, 1.45),
  rock(3, 0.75, 0.76, 1.3),
];

export interface ShadeSpot {
  readonly islet: number;
  readonly x: number;
  readonly z: number;
}

function shade(islet: number, angle: number, frac: number): ShadeSpot {
  const p = spotAt(islet, angle, FOREST_ISLET_DEFS[islet]!.radius * frac);
  return { islet, x: p.x, z: p.z };
}

/** The old shades that come back after use. */
export const FOREST_SHADES: readonly ShadeSpot[] = [
  { islet: 0, ...beforeBridge(0, 5.6, 2.4) },
  shade(1, -2.35, 0.5),
  shade(1, 0.2, 0.5),
  shade(2, 2.6, 0.52),
  shade(2, -0.75, 0.5),
  shade(3, 2.95, 0.5),
  shade(3, -0.85, 0.52),
  shade(4, 2.3, 0.52),
  shade(4, -0.55, 0.52),
];
