import * as THREE from 'three';

export type RGB = [number, number, number];

const tmpColor = new THREE.Color();

/** sRGB hex -> linear RGB scaled by intensity (for HDR bloom values > 1). */
export function rgb(hex: number, intensity = 1): RGB {
  tmpColor.setHex(hex);
  return [tmpColor.r * intensity, tmpColor.g * intensity, tmpColor.b * intensity];
}

export function scaleRGB(c: RGB, k: number): RGB {
  return [c[0] * k, c[1] * k, c[2] * k];
}

export function mixRGB(a: RGB, b: RGB, t: number): RGB {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

export const INK_HEX = 0x1e1b4b;

export const PAL = {
  ink: rgb(INK_HEX),
  cream: rgb(0xfff8f0),
  white: rgb(0xffffff),
  violet: rgb(0x7c5cfc),
  violetLight: rgb(0xb59cff),
  teal: rgb(0x2dd4bf),
  pink: rgb(0xf472b6),
  pinkLight: rgb(0xffa8d3),
  gold: rgb(0xfbbf24),
  goldLight: rgb(0xffd15c),
  goldPale: rgb(0xffe9a0),
  goldWarm: rgb(0xffc93c),
  fireGold: rgb(0xffd15c),
  fire: rgb(0xf97316),
  fireDeep: rgb(0xe13a1a),
  fireMid: rgb(0xffb13b),
  fireCore: rgb(0xfff3b0),
  water: rgb(0x3b9cf6),
  waterDeep: rgb(0x1f6fe0),
  waterLight: rgb(0x7bdcff),
  waterFoam: rgb(0xe8fbff),
  wind: rgb(0x22d3ee),
  windLight: rgb(0xa5f3e8),
  green: rgb(0x10b981),
  leaf: rgb(0x7bc950),
  leafLight: rgb(0xd7f06b),
  dirt: rgb(0xc98b5a),
  rock: rgb(0x8e86b5),
  rockDark: rgb(0x5a4e8c),
  blight: rgb(0x7a4fb0),
  steamShade: rgb(0xc9b6f2),
  steamTeal: rgb(0xbde9f2),
  peach: rgb(0xffc9a0),
  rainbow: [
    rgb(0xff6b6b),
    rgb(0xffb13b),
    rgb(0xffe066),
    rgb(0x6ee7a8),
    rgb(0x5cd6ff),
    rgb(0x8c8cff),
    rgb(0xf08cff),
  ] as const,
} as const;

export function rainbowAt(u: number): RGB {
  const pal = PAL.rainbow;
  const f = ((u % 1) + 1) % 1;
  const idx = f * pal.length;
  const i0 = Math.floor(idx) % pal.length;
  const i1 = (i0 + 1) % pal.length;
  const t = idx - Math.floor(idx);
  const a = pal[i0];
  const b = pal[i1];
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}
