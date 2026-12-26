import type { Vec3 } from './sdf.ts';

/** The Moonthief's two horns are arcs of one circle; the moon floats in its centre. */
export const MOON_CENTER_Y = 3.92;
export const MOON_RADIUS = 0.55;
export const HORN_RADIUS = 0.86;
const HORN_FOOT_Y = 3.06;
const HORN_FOOT_Z = 0.36;
/** The ring leans back so that it faces the high game camera. */
const HORN_LEAN = 0.3;

/** A point on the horn circle; `phi` runs from 0 at the brow to PI at the top. */
export function hornPoint(side: number, phi: number, radius = HORN_RADIUS): Vec3 {
  const y = MOON_CENTER_Y - radius * Math.cos(phi);
  return [side * radius * Math.sin(phi), y, HORN_FOOT_Z - (y - HORN_FOOT_Y) * HORN_LEAN];
}

export const MOON_CENTER: Vec3 = [0, MOON_CENTER_Y, HORN_FOOT_Z - (MOON_CENTER_Y - HORN_FOOT_Y) * HORN_LEAN];

/** Briarfang's tail, from root to tip, with the thickness of the fur. */
export const WOLF_TAIL: { p: Vec3; r: number }[] = [
  { p: [0, 0.76, -0.5], r: 0.1 },
  { p: [0.04, 0.84, -0.72], r: 0.15 },
  { p: [0.1, 1.04, -0.9], r: 0.185 },
  { p: [0.16, 1.28, -0.96], r: 0.17 },
  { p: [0.2, 1.48, -0.9], r: 0.115 },
];

/** Duskpaw's tail curls like a question mark; the last point carries the ember. */
export const CAT_TAIL: Vec3[] = [
  [0, 0.55, -0.4],
  [0.07, 0.52, -0.64],
  [0.2, 0.66, -0.84],
  [0.33, 0.93, -0.86],
  [0.38, 1.17, -0.74],
  [0.36, 1.25, -0.55],
  [0.31, 1.12, -0.45],
];

/** Points on a smooth curve through `line`, `per` for each stretch. */
export function smoothLine(line: Vec3[], per: number): Vec3[] {
  const out: Vec3[] = [];
  const at = (i: number): Vec3 => line[Math.min(line.length - 1, Math.max(0, i))];
  for (let i = 0; i + 1 < line.length; i++) {
    const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    for (let j = 0; j < per; j++) {
      const t = j / per;
      const p: Vec3 = [0, 0, 0];
      for (let k = 0; k < 3; k++)
        p[k] =
          0.5 *
          (2 * b[k] +
            (c[k] - a[k]) * t +
            (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * t * t +
            (3 * b[k] - a[k] - 3 * c[k] + d[k]) * t * t * t);
      out.push(p);
    }
  }
  out.push(line[line.length - 1]);
  return out;
}

/** The dark core of the Moonthief's head; his eyes sit on it, a finger behind the mask. */
export const MASK_CORE: { center: Vec3; radii: Vec3 } = { center: [0, 2.82, 0.5], radii: [0.36, 0.5, 0.34] };
/** Side of the square that the mask is painted on, and its middle. */
export const MASK_SIZE = 1.2;
export const MASK_Y = 2.8;

/** Depth of the carved mask: a round shield with a brow, a long nose, soft cheeks and lips. */
export function maskDepth(x: number, y: number): number {
  const { center } = MASK_CORE;
  const ex = x / 0.5;
  const ey = (y - center[1]) / 0.72;
  const shield = center[2] + 0.05 + 0.34 * Math.sqrt(Math.max(0.03, 1 - ex * ex - ey * ey));
  const gauss = (d: number, w: number): number => Math.exp(-(d * d) / (w * w));
  const ax = Math.abs(x);
  const h = y - MASK_Y;
  const browLine = 0.14 - 0.5 * ax * ax;
  const brow = 0.055 * gauss(h - browLine, 0.05) * (1 - Math.min(1, ax / 0.42) ** 3);
  const along = Math.min(1, Math.max(0, (0.16 - h) / 0.36));
  const nose =
    h > 0.16 || h < -0.28 ? 0 : 0.1 * along * gauss(x, 0.045 + 0.025 * along) * Math.min(1, (h + 0.28) / 0.05);
  const cheek = 0.035 * gauss(ax - 0.21, 0.1) * gauss(h + 0.16, 0.09);
  const lips = 0.025 * gauss(x, 0.09) * gauss(h + 0.38, 0.045);
  // The openings sink towards the eyes behind them.
  const eye = 0.052 * gauss(ax - 0.18, 0.1) * gauss(h, 0.075);
  return shield + brow + nose + cheek + lips - eye;
}
