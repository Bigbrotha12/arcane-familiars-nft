import type { Vec3 } from './sdf.ts';

/** Quillcoil's body from the foot of the neck to the tip of the tail, sculpted as an open arc and coiled by its bones. */
export const COIL_COUNT = 12;
export const COIL_STEP = 0.235;
export const COIL_START: Vec3 = [0, 0.14, 0.3];
/** Heading of each piece on the ground: 0 points back, a quarter turn points to the left side. */
export const coilRest = (i: number): number => 1.2 - i * 0.27;
export const coilThick = (t: number): number => 0.142 * Math.pow(1 - t * 0.93, 0.7) + 0.012;

/** Where piece `i` of the body begins in the sculpt. */
export function coilPoint(i: number): Vec3 {
  let x = COIL_START[0];
  let z = COIL_START[2];
  for (let k = 0; k < i; k++) {
    x += Math.sin(coilRest(k)) * COIL_STEP;
    z -= Math.cos(coilRest(k)) * COIL_STEP;
  }
  return [x, coilThick(i / COIL_COUNT) + 0.004, z];
}

/** The Reader's book lies open before him, its far edge a little raised; leaves lie on both halves. */
export const BOOK = {
  center: [0, 2.04, 1.6] as Vec3,
  /** Half the width of one cover, half its height, half the thickness of cover and pages together. */
  halfW: 0.52,
  halfH: 0.74,
  halfT: 0.085,
  tilt: -0.1,
  /** Each half rises outwards by this angle. */
  gull: 0.2,
};

/** Point on one half of the open book: `across` 0 at the spine .. 1 at the edge, `along` -1 near him .. 1 far. */
export function bookPoint(side: number, across: number, along: number, lift: number): Vec3 {
  const g = BOOK.gull;
  const u = across * BOOK.halfW * 2;
  const x = side * (u * Math.cos(g) - lift * Math.sin(g));
  const up = u * Math.sin(g) + lift * Math.cos(g);
  const z = along * BOOK.halfH;
  const c = Math.cos(BOOK.tilt);
  const s = Math.sin(BOOK.tilt);
  return [BOOK.center[0] + x, BOOK.center[1] + up * c - z * s, BOOK.center[2] + up * s + z * c];
}

/** Covers stand this far off the middle of the closed book. */
export const PAGE_THICKNESS = 0.115;

export const READER_EYE = { x: 0.185, y: 3.56, z: 0.665, rx: 0.15, ry: 0.115 };
export const READER_STAR: Vec3 = [0.74, 4.42, -0.34];
