// Shared layout for the Cave Warden's overlapping shell bands, used by both the
// sculpt (surface geometry) and the profile (crystal rows grown from those bands).

export interface WardenBand {
  z: number;
  yTop: number;
  halfW: number;
}

export const WARDEN_BAND_Z: readonly number[] = [1.15, 0.7, 0.25, -0.2, -0.65, -1.1, -1.55];

const BAND_YTOP: readonly number[] = [3.13, 3.19, 3.22, 3.22, 3.18, 3.12, 3.05];
const BAND_HALFW: readonly number[] = [1.38, 1.44, 1.47, 1.47, 1.45, 1.4, 1.33];

export const WARDEN_BANDS: readonly WardenBand[] = WARDEN_BAND_Z.map((z, i) => ({
  z,
  yTop: BAND_YTOP[i],
  halfW: BAND_HALFW[i],
}));

export const WARDEN_ARCH_YC = 2.02;
export const WARDEN_ARCH_THETA = 1.28;
export const WARDEN_BAND_THICK = 0.17;
export const WARDEN_BAND_HALF_Z = 0.34;
export const WARDEN_BALL_RADIUS = 1.42;
export const WARDEN_BALL_CENTER_Y = 1.45;

export interface WardenArchPoint {
  x: number;
  y: number;
  nx: number;
  ny: number;
}

/** Point and outward normal on a band's cross-section arch at angle theta. */
export function wardenArch(band: WardenBand, theta: number): WardenArchPoint {
  const sinMax = Math.sin(WARDEN_ARCH_THETA);
  const rx = band.halfW / sinMax;
  const ry = band.yTop - WARDEN_ARCH_YC;
  const s = Math.sin(theta);
  const c = Math.cos(theta);
  const x = rx * s;
  const y = WARDEN_ARCH_YC + ry * c;
  const gx = s / rx;
  const gy = c / ry;
  const l = Math.hypot(gx, gy) || 1;
  return { x, y, nx: gx / l, ny: gy / l };
}
