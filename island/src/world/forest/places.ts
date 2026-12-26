import { distToSegment, mulberry32 } from '../noise.ts';
import {
  BRIDGE_WIDTH,
  FOREST_BRIDGES,
  FOREST_CURIO,
  FOREST_DOOR,
  FOREST_ISLET_DEFS,
  FOREST_LANDMARK_COLLIDERS,
  FOREST_ROCKS,
  FOREST_SHADES,
  PATH_WIDTH,
  boundaryRadius,
  insideIslet,
  pathDistanceAt,
} from './layout.ts';

/** Metres a sight line climbs for each metre it runs back to the camera. */
const SIGHT_SLOPE = 18.5 / 15.5;
const SIGHT_REACH = 23;

let walkable: { x: number; z: number }[] | null = null;

/** One point for every square metre somebody can stand on, open bridges included. */
function walkablePoints(): { x: number; z: number }[] {
  if (walkable) return walkable;
  walkable = [];
  for (const d of FOREST_ISLET_DEFS) {
    const r = Math.ceil(d.radius * 1.15);
    for (let x = -r; x <= r; x++) {
      for (let z = -r; z <= r; z++) {
        if (insideIslet(d.index, d.x + x, d.z + z)) walkable.push({ x: d.x + x, z: d.z + z });
      }
    }
  }
  for (const b of FOREST_BRIDGES) {
    for (let t = 0; t <= b.length; t += 1) {
      for (const lat of [-0.5, 0, 0.5]) {
        const w = lat * BRIDGE_WIDTH;
        walkable.push({ x: b.startX + b.dirX * t + b.nx * w, z: b.startZ + b.dirZ * t + b.nz * w });
      }
    }
  }
  return walkable;
}

/** How tall something round may grow here before it stands between the camera and walkable ground. */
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
  for (const b of FOREST_BRIDGES) {
    best = Math.min(best, distToSegment(x, z, b.colStartX, b.colStartZ, b.colEndX, b.colEndZ).dist);
  }
  return best;
}

/** Free of everything that plays: paths, shades, curios, solid props, the door and the bridge heads. */
export function freeGround(islet: number, x: number, z: number, r: number): boolean {
  if (pathDistanceAt(islet, x, z) < PATH_WIDTH * 0.5 + r + 0.2) return false;
  if (bridgeDistance(x, z) < BRIDGE_WIDTH * 0.5 + r + 0.2) return false;
  if (Math.hypot(x - FOREST_DOOR.x, z - FOREST_DOOR.z) < FOREST_DOOR.w * 0.5 + r) return false;
  for (const c of [...FOREST_ROCKS, ...FOREST_LANDMARK_COLLIDERS]) {
    if (c.islet === islet && Math.hypot(x - c.x, z - c.z) < c.r + r) return false;
  }
  for (const s of FOREST_SHADES) if (s.islet === islet && Math.hypot(x - s.x, z - s.z) < 2.3 + r) return false;
  for (const c of FOREST_CURIO) if (c.islet === islet && Math.hypot(x - c.x, z - c.z) < 1.3 + r) return false;
  return true;
}

export function onRim(islet: number, angle: number, beyond: number): { x: number; z: number } {
  const d = FOREST_ISLET_DEFS[islet]!;
  const r = boundaryRadius(islet, angle) + beyond;
  return { x: d.x + Math.cos(angle) * r, z: d.z + Math.sin(angle) * r };
}

export type Bark = 'birch' | 'oak';

export interface Trunk {
  readonly islet: number;
  readonly x: number;
  readonly z: number;
  /** Direction from the clearing's middle. */
  readonly angle: number;
  readonly r: number;
  readonly bark: Bark;
  readonly height: number;
  readonly seed: number;
}

const FULL_HEIGHT = 26;

function trunk(islet: number, degrees: number, r: number, bark: Bark, beyond = 0.5): Trunk {
  const angle = (degrees * Math.PI) / 180;
  const p = onRim(islet, angle, r + beyond);
  const clear = clearHeight(p.x, p.z, r * 1.15);
  return {
    islet,
    ...p,
    angle,
    r,
    bark,
    height: clear > FULL_HEIGHT ? FULL_HEIGHT : Math.min(clear, 6.5),
    seed: islet * 17 + degrees,
  };
}

/** The colossal trunks that stand around the clearings. Where the next clearing lies behind them they are broken off low. */
export const TRUNKS: readonly Trunk[] = [
  trunk(0, -158, 2.0, 'birch'),
  trunk(0, -104, 2.3, 'oak', 1.4),
  trunk(0, -8, 1.8, 'birch', 1),
  trunk(1, -128, 2.2, 'birch'),
  trunk(1, -58, 2.6, 'oak'),
  trunk(1, -26, 1.8, 'birch'),
  trunk(1, 6, 2.0, 'oak', 1.2),
  trunk(2, 176, 1.9, 'oak', 1),
  trunk(2, -151, 2.0, 'birch'),
  trunk(2, -121, 2.4, 'oak', 0.3),
  trunk(2, -97, 1.7, 'birch', 0.3),
  trunk(2, -52, 1.8, 'birch', 0.3),
  trunk(2, -27, 2.1, 'oak', 0.4),
  trunk(3, -163, 2.2, 'birch', 0.8),
  trunk(3, -40, 2.1, 'birch', 0.8),
  trunk(4, -148, 2.4, 'birch', 1),
  trunk(4, -120, 2.9, 'oak', 1.4),
  trunk(4, -58, 2.9, 'oak', 1.4),
  trunk(4, -30, 2.3, 'birch', 1),
  trunk(4, 2, 2.0, 'oak', 1.4),
];

export interface Crown {
  readonly islet: number;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly r: number;
  readonly squash: number;
  /** 0 wine, 1 copper. */
  readonly warmth: number;
  readonly seed: number;
}

/** Leafy crowns that rise out of the mist right behind the rim: the picture's soft wine-red frame. */
export const RIM_CROWNS: readonly Crown[] = (() => {
  const out: Crown[] = [];
  const rnd = mulberry32(9107);
  for (const d of FOREST_ISLET_DEFS) {
    const n = Math.round(d.radius * 1.15);
    for (let k = 0; k < n; k++) {
      const angle = ((k + 0.15 + rnd() * 0.7) / n) * Math.PI * 2;
      const r = 2 + rnd() * 1.7;
      const p = onRim(d.index, angle, r * 0.9 + 0.5 + rnd() * 1.6);
      const back = Math.max(0, -Math.sin(angle));
      let top = -1.6 + back * (1.6 + rnd() * 2) + rnd() * 0.5;
      top = Math.min(top, clearHeight(p.x, p.z, r) - 0.6);
      if (bridgeDistance(p.x, p.z) < r + BRIDGE_WIDTH * 0.5 + 0.7) top = Math.min(top, -4.8);
      const squash = 0.62 + rnd() * 0.16;
      out.push({ islet: d.index, x: p.x, y: top - r * squash, z: p.z, r, squash, warmth: rnd(), seed: rnd() * 90 });
    }
  }
  return out;
})();

/** Crowns far out in the sea of mist, like islands. */
export const FAR_CROWNS: readonly Crown[] = (() => {
  const out: Crown[] = [];
  const rnd = mulberry32(5521);
  for (let k = 0; k < 420 && out.length < 74; k++) {
    const x = -62 + rnd() * 158;
    const z = -142 + rnd() * 182;
    const r = 3.2 + rnd() * 3.4;
    let near = Infinity;
    let islet = 0;
    for (const d of FOREST_ISLET_DEFS) {
      const g = Math.hypot(x - d.x, z - d.z) - d.radius;
      if (g < near) {
        near = g;
        islet = d.index;
      }
    }
    if (near < r + 3.5 || near > 34) continue;
    if (out.some((c) => Math.hypot(c.x - x, c.z - z) < c.r + r + 1)) continue;
    const y = -9.5 - rnd() * 6 - near * 0.12;
    out.push({ islet, x, y, z, r, squash: 0.6 + rnd() * 0.15, warmth: rnd(), seed: rnd() * 90 });
  }
  return out;
})();

export interface Sapling {
  readonly islet: number;
  readonly x: number;
  readonly z: number;
  readonly height: number;
  readonly angle: number;
  readonly lantern: boolean;
  readonly seed: number;
}

/** Young trees on the back rim, low enough to be seen whole; somebody hung lanterns in them. */
export const SAPLINGS: readonly Sapling[] = (() => {
  const out: Sapling[] = [];
  const rnd = mulberry32(733);
  const angles = [
    [-172, -76, -22],
    [-150, -108, -40, -8],
    [-168, -136, -38, -12],
    [-178, -142, -52, -30],
    [-162, -134, -44, -16],
  ];
  angles.forEach((list, islet) => {
    list.forEach((deg, k) => {
      const angle = (deg * Math.PI) / 180;
      const p = onRim(islet, angle, 1.15 + rnd() * 0.4);
      if (bridgeDistance(p.x, p.z) < 4.6) return;
      const height = Math.min(2.7 + rnd() * 0.9, clearHeight(p.x, p.z, 1.05) + 1.4);
      if (height < 1.7) return;
      out.push({ islet, ...p, height, angle, lantern: k % 3 !== 2, seed: rnd() * 90 });
    });
  });
  return out;
})();
