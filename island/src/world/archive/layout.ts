import type { Islet } from '../../core/contracts.ts';
import { distToSegment } from '../noise.ts';

export interface ArchiveIsletDef {
  readonly index: number;
  readonly x: number;
  readonly z: number;
  readonly radius: number;
  /** How far the drum of shelves below the hall reaches down. */
  readonly depth: number;
  readonly phase: number;
  readonly arenaRadius: number;
  readonly clearRadius: number;
}

/** What each hall was built as. */
export type HallShape = 'octagon' | 'round' | 'long';

export const ARCHIVE_ISLET_DEFS: readonly ArchiveIsletDef[] = [
  { index: 0, x: 0, z: 12, radius: 12, depth: 13, phase: 0.9, arenaRadius: 3.4, clearRadius: 4.6 },
  { index: 1, x: -31.5, z: -10, radius: 16, depth: 14, phase: 2.7, arenaRadius: 5.4, clearRadius: 6.8 },
  { index: 2, x: 3.4, z: -39.2, radius: 17, depth: 14, phase: 4.4, arenaRadius: 5.4, clearRadius: 6.8 },
  { index: 3, x: -39.4, z: -63.8, radius: 19, depth: 15, phase: 5.6, arenaRadius: 5.8, clearRadius: 7.4 },
  { index: 4, x: 4.8, z: -94.6, radius: 23, depth: 17, phase: 1.5, arenaRadius: 11, clearRadius: 12.4 },
];

export const HALL_SHAPES: readonly HallShape[] = ['octagon', 'octagon', 'long', 'round', 'octagon'];

export const ARCHIVE_ISLETS: readonly Islet[] = ARCHIVE_ISLET_DEFS.map((d) => ({ x: d.x, z: d.z, radius: d.radius }));

export const BRIDGE_WIDTH = 4.2;
export const PATH_WIDTH = 1.9;
export const BRIDGE_DECK_Y = 0.12;

/** Half the straight middle of the long hall, and the radius of its two apses. */
const LONG_HALF = 5.2;
const LONG_APSE = 14.4;

export function boundaryRadius(isletIndex: number, angle: number): number {
  const d = ARCHIVE_ISLET_DEFS[isletIndex]!;
  const shape = HALL_SHAPES[isletIndex]!;
  if (shape === 'round') return d.radius;
  if (shape === 'long') {
    const c = Math.abs(Math.cos(angle));
    const s = Math.abs(Math.sin(angle));
    if (s * LONG_HALF > LONG_APSE * c) return LONG_APSE / s;
    const wall = s > 1e-6 ? LONG_APSE / s : Infinity;
    if (wall * c <= LONG_HALF) return wall;
    return LONG_HALF * c + Math.sqrt(LONG_APSE * LONG_APSE - LONG_HALF * LONG_HALF * s * s);
  }
  // an octagon with a flat side at the back; the corners are rounded by blending towards a circle
  const eighth = Math.PI / 4;
  const m = angle - Math.round(angle / eighth) * eighth;
  const k = Math.abs(m) / (eighth / 2);
  const flat = 0.962 / Math.cos(m);
  const corner = 1 - Math.pow(k, 6) * 0.018;
  return d.radius * flat * corner;
}

export function insideIslet(i: number, x: number, z: number, margin = 0): boolean {
  const d = ARCHIVE_ISLET_DEFS[i]!;
  const dx = x - d.x;
  const dz = z - d.z;
  const dist = Math.hypot(dx, dz);
  if (dist > d.radius * 1.2) return false;
  return dist <= boundaryRadius(i, Math.atan2(dz, dx)) - margin;
}

export function isletAt(x: number, z: number): number {
  for (let i = 0; i < ARCHIVE_ISLET_DEFS.length; i++) if (insideIslet(i, x, z)) return i;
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

export const ARCHIVE_BRIDGES: readonly BridgeDef[] = ARCHIVE_ISLET_DEFS.slice(0, -1).map((a, i) => {
  const b = ARCHIVE_ISLET_DEFS[i + 1]!;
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
  const b = ARCHIVE_BRIDGES[bridgeIndex];
  if (!b) return null;
  if (b.from === isletIndex) return { x: b.startX, z: b.startZ };
  if (b.to === isletIndex) return { x: b.endX, z: b.endZ };
  return null;
}

/** A point `back` metres before the start of a bridge and `side` metres to the side of its axis. */
function beforeBridge(index: number, back: number, side: number): { x: number; z: number } {
  const b = ARCHIVE_BRIDGES[index]!;
  return {
    x: b.startX - b.dirX * back + b.nx * side,
    z: b.startZ - b.dirZ * back + b.nz * side,
  };
}

/** Brass door closing the first bridge. `dir` is the bridge heading in radians; the door spans perpendicular to it. */
export const ARCHIVE_DOOR: { readonly x: number; readonly z: number; readonly dir: number; readonly w: number } =
  (() => {
    const b = ARCHIVE_BRIDGES[0]!;
    return {
      x: b.startX + b.dirX * 0.25,
      z: b.startZ + b.dirZ * 0.25,
      dir: Math.atan2(b.dirZ, b.dirX),
      w: BRIDGE_WIDTH + 1.2,
    };
  })();

export type CurioKind = 'overdueBook' | 'readingNook';

export interface CurioSpot {
  /** Islet that gains the curio once its arena is cleared. */
  readonly islet: number;
  readonly kind: CurioKind;
  readonly x: number;
  readonly z: number;
}

export const ARCHIVE_CURIO: readonly CurioSpot[] = [
  { islet: 1, kind: 'overdueBook', ...beforeBridge(1, 3.6, 3.2) },
  { islet: 2, kind: 'readingNook', ...beforeBridge(2, 3.6, -3.2) },
];

/** Three rune plates on the way to the brass door, the first one nearest to the start. */
export const ARCHIVE_PLATES: readonly { readonly x: number; readonly z: number }[] = [8.4, 5.8, 3.2].map((back) =>
  beforeBridge(0, back, 0)
);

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

/** The carpet runners. At most seven segments a hall: the ground shader has room for no more. */
export const ARCHIVE_PATHS: readonly (readonly PathSeg[])[] = ARCHIVE_ISLET_DEFS.map((def, i) => {
  if (i === 0) {
    const out = bridgeHeadOnIslet(0, 0)!;
    return polyline([
      { x: def.x + 3.6, z: def.z + 4 },
      { x: def.x + 1.2, z: def.z + 1.1 },
      beforeBridge(0, 9.6, 0),
      out,
    ]);
  }
  const from = bridgeHeadOnIslet(i - 1, i)!;
  if (i === ARCHIVE_ISLET_DEFS.length - 1) {
    return polyline(curve(from, { x: def.x - 7, z: def.z + 9 }, { x: def.x - 1, z: def.z + 1 }, 5));
  }
  const to = bridgeHeadOnIslet(i, i)!;
  return polyline(curve(from, { x: def.x, z: def.z }, to, 6));
});

export function pathSegmentsFor(isletIndex: number): readonly PathSeg[] {
  return ARCHIVE_PATHS[isletIndex]!;
}

export function pathDistanceAt(isletIndex: number, x: number, z: number): number {
  let best = Infinity;
  for (const s of ARCHIVE_PATHS[isletIndex]!) best = Math.min(best, distToSegment(x, z, s.ax, s.az, s.bx, s.bz).dist);
  return best;
}

/** Echo on a library card in a brass stand beside the start path; `angle` faces the path. */
export const ARCHIVE_ECHO: { readonly x: number; readonly z: number; readonly angle: number } = (() => {
  const p = beforeBridge(0, 6.2, 2.75);
  const b = ARCHIVE_BRIDGES[0]!;
  return { ...p, angle: Math.atan2(-b.nz, -b.nx) };
})();

export interface LandmarkSpot {
  readonly x: number;
  readonly z: number;
  /** Direction towards the middle of the hall. */
  readonly angle: number;
}

function spotAt(i: number, angle: number, radius: number): LandmarkSpot {
  const def = ARCHIVE_ISLET_DEFS[i]!;
  return {
    x: def.x + Math.cos(angle) * radius,
    z: def.z + Math.sin(angle) * radius,
    angle: Math.atan2(-Math.sin(angle), -Math.cos(angle)),
  };
}

export const ARCHIVE_LANDMARKS: {
  /** Wet stair with letters on its steps, coming down between the last roots of the wood. */
  readonly stair: LandmarkSpot;
  /** Middle of the curved reading table under its row of green-shaded lamps. */
  readonly readingTable: LandmarkSpot;
  /** Ship's bell in its brass frame on the quay. */
  readonly bell: LandmarkSpot;
  /** Brass orrery that hangs over the back rim. */
  readonly orrery: LandmarkSpot;
  /** Armchair of giant books. */
  readonly throne: LandmarkSpot;
} = {
  stair: spotAt(0, -1.25, 9.4),
  readingTable: spotAt(1, -1.62, 13.2),
  bell: spotAt(2, -1.72, 11.9),
  orrery: spotAt(3, -1.5, 20.2),
  throne: spotAt(4, -1.5708, 23.4),
};

export interface ArchiveCollider {
  readonly islet: number;
  readonly x: number;
  readonly z: number;
  readonly r: number;
}

function beside(islet: number, spot: LandmarkSpot, side: number, front: number, r: number): ArchiveCollider {
  const c = Math.cos(spot.angle);
  const s = Math.sin(spot.angle);
  return { islet, x: spot.x + c * front - s * side, z: spot.z + s * front + c * side, r };
}

export interface LecternSpot {
  readonly islet: number;
  readonly x: number;
  readonly z: number;
}

export const LECTERN_RADIUS = 0.6;

function lectern(islet: number, angle: number, frac: number): LecternSpot {
  const p = spotAt(islet, angle, ARCHIVE_ISLET_DEFS[islet]!.radius * frac);
  return { islet, x: p.x, z: p.z };
}

export const ARCHIVE_LECTERNS: readonly LecternSpot[] = [
  lectern(1, 2.75, 0.52),
  lectern(1, 0.05, 0.52),
  lectern(2, -0.8, 0.52),
  lectern(2, 0.9, 0.52),
  lectern(3, -2.45, 0.5),
  lectern(3, 1.75, 0.5),
  lectern(4, -1.5708, 0.53),
  lectern(4, 2.75, 0.52),
  lectern(4, 0.39, 0.52),
];

/** Angles along the back rim that the reading table of hall 1 spans. */
export const TABLE_SPAN: readonly [number, number] = [-2.22, -1.02];
export const TABLE_RADIUS = 13.2;

export const ARCHIVE_LANDMARK_COLLIDERS: readonly ArchiveCollider[] = [
  { islet: 0, x: ARCHIVE_ECHO.x, z: ARCHIVE_ECHO.z, r: 0.6 },
  ...[-1.6, 0, 1.6].map((side) => beside(0, ARCHIVE_LANDMARKS.stair, side, 0, 1.3)),
  // ground behind the landmarks that the camera cannot see is not for walking
  ...[-2, 0, 2].map((side) => beside(0, ARCHIVE_LANDMARKS.stair, side, -1.8, 1.6)),
  ...Array.from({ length: 9 }, (_, k) => {
    const a = TABLE_SPAN[0] + ((TABLE_SPAN[1] - TABLE_SPAN[0]) * k) / 8;
    return { islet: 1, ...spotAt(1, a, TABLE_RADIUS + 0.35), r: 1.25 };
  }),
  beside(2, ARCHIVE_LANDMARKS.bell, 0, 0, 1.2),
  beside(2, ARCHIVE_LANDMARKS.bell, 0, -1.6, 1.4),
  ...[-4.2, -2.1, 0, 2.1, 4.2].map((side) => beside(3, ARCHIVE_LANDMARKS.orrery, side, 1.9 - side * side * 0.05, 1.8)),
  ...[-5.4, -3.6, -1.8, 0, 1.8, 3.6, 5.4].map((side) => beside(4, ARCHIVE_LANDMARKS.throne, side, 1.4, 2.2)),
];

export interface RockSpot {
  readonly islet: number;
  readonly x: number;
  readonly z: number;
  readonly r: number;
}

function rock(islet: number, angle: number, frac: number, r: number): RockSpot {
  const p = spotAt(islet, angle, ARCHIVE_ISLET_DEFS[islet]!.radius * frac);
  return { islet, x: p.x, z: p.z, r };
}

/** Solid props: a reading desk, a globe, a stack of great books. */
export const ARCHIVE_ROCKS: readonly RockSpot[] = [
  rock(0, 0.55, 0.68, 1.1),
  rock(1, -3.05, 0.78, 1.3),
  rock(1, 1.75, 0.74, 1.2),
  rock(2, 1.72, 0.66, 1.35),
  rock(2, 0.06, 0.92, 1.25),
  rock(3, 3.05, 0.76, 1.4),
  rock(3, 1.2, 0.77, 1.3),
];

/** Everything a body bumps into. */
export const ARCHIVE_SOLIDS: readonly ArchiveCollider[] = [
  ...ARCHIVE_ROCKS,
  ...ARCHIVE_LANDMARK_COLLIDERS,
  ...ARCHIVE_LECTERNS.map((l) => ({ ...l, r: LECTERN_RADIUS })),
];
