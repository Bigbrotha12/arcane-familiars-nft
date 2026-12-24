import * as THREE from 'three';
import { FROST_ISLET_DEFS } from './layout.ts';

export const FROST_COLORS = {
  fog: 0xa6aed0,
  fogDusk: 0x8c90b0,
  fogDawn: 0xd8c4d4,
  bg: 0xb4bddc,
  iceDeep: 0x6d84b6,
  iceMid: 0x8fa3c8,
  iceLight: 0xa9b8d8,
  icePale: 0xc0cde6,
  snow: 0xdbe6f4,
  snowBright: 0xf2f6fd,
  snowShade: 0x93a5c8,
  rockDark: 0x3b4562,
  rockMid: 0x525f82,
  rockLight: 0x7483a6,
  rockSnow: 0xd9e4f4,
  stoneDark: 0x4c5670,
  stoneMid: 0x6e7a93,
  stoneLight: 0x97a2b8,
  basaltDark: 0x332d3c,
  basaltMid: 0x463c4c,
  basaltLight: 0x5d4f5e,
  basaltWarm: 0x7b5a58,
  ember: 0xff8a3c,
  emberGold: 0xffc866,
  copper: 0xb96f3c,
  copperLight: 0xe6a15a,
  copperDark: 0x7c4728,
  brass: 0xe8b36a,
  bronze: 0x96603a,
  wood: 0x6b4d3c,
  woodDark: 0x4a352b,
  woodLight: 0x8d6a4d,
  rope: 0xb99b75,
  ropeDark: 0x8a7054,
  flagRed: 0xc24a2c,
  flagSaffron: 0xf0a030,
  flagGold: 0xffc65a,
  flagCream: 0xf4e1c0,
  flagTeal: 0x3d9694,
  pineDark: 0x214a4c,
  pineMid: 0x2e6662,
  pineLight: 0x4d907a,
  pineDeck: 0x2b5a54,
  crocusPurple: 0x7c62d8,
  crocusLight: 0xb69cf5,
  crocusGold: 0xffcf5c,
  snowdrop: 0xf4f7ff,
  snowdropShade: 0xbccfe8,
  stem: 0x5f9a6e,
  stemDark: 0x3c7056,
  auroraTeal: 0x6fe8d0,
  auroraViolet: 0xa28cff,
  auroraRose: 0xffa0c0,
  dawnPeach: 0xffc09a,
  dawnRose: 0xf59bb8,
  duskViolet: 0x6c6a98,
  duskGrey: 0x565c80,
  cloudLit: 0xfff0e6,
  cloudMid: 0xe2d4ec,
  cloudShade: 0x9ea5cf,
  cloudDusk: 0x7d82a8,
  lichen: 0xe29042,
  lichenPale: 0xf2b866,
  frozenBlue: 0x7f9fd0,
  frozenLight: 0xc8dcf4,
  frozenDeep: 0x5576aa,
  water: 0x4fb8c8,
  waterLight: 0xb8f2ee,
} as const;

export const MAX_FROST_LIGHTS = 1;

export const FROST_UNIFORMS = {
  uTime: { value: 0 },
  uClock: { value: [0, 0, 0, 0, 0] as number[] },
  uCenter: { value: FROST_ISLET_DEFS.map((d) => new THREE.Vector2(d.x, d.z)) },
  uIsletRadius: { value: FROST_ISLET_DEFS.map((d) => d.radius) as number[] },
  uBloom: { value: FROST_ISLET_DEFS.map((_, i) => (i === 0 ? 1 : 0)) as number[] },
  uFocus: { value: new THREE.Vector3(0, 0, 0) },
  uSkyBloom: { value: 1 },
  uSkyTime: { value: 0 },
  uWindDir: { value: new THREE.Vector2(1, 0) },
  uWindStrength: { value: 0 },
  uPushers: { value: Array.from({ length: 12 }, () => new THREE.Vector4(0, 0, 0, 0)) },
  uPusherCount: { value: 0 },
};

export const FROST_PUSHERS = {
  array: FROST_UNIFORMS.uPushers.value,
  countUniform: FROST_UNIFORMS.uPusherCount,
};

const colorCache = new Map<number, string>();
export function glslHex(hex: number): string {
  let out = colorCache.get(hex);
  if (!out) {
    const c = new THREE.Color(hex);
    out = `vec3(${c.r.toFixed(4)}, ${c.g.toFixed(4)}, ${c.b.toFixed(4)})`;
    colorCache.set(hex, out);
  }
  return out;
}

export const frostBloomUniformDecl = /* glsl */ `
uniform float uTime;
uniform float uClock[5];
uniform vec2 uCenter[5];
uniform float uIsletRadius[5];
uniform float uBloom[5];
uniform float uSkyBloom;
uniform float uSkyTime;
uniform vec2 uWindDir;
uniform float uWindStrength;
`;

export const frostFunctions = /* glsl */ `
float frostLocalBloom(vec2 p, int idx) {
  if (idx < 0) return 1.0;
  float d = distance(p, uCenter[idx]);
  float b = uBloom[idx];
  float waveR = b * (uIsletRadius[idx] * 1.2 + 4.0);
  float lb = 1.0 - smoothstep(waveR - 1.8, waveR + 1.8, d);
  return lb * smoothstep(0.0, 0.08, b);
}

float frostLocalBloomAny(vec2 p) {
  int ni = 0;
  float best = 1e9;
  for (int k = 0; k < 5; k++) {
    float dd = distance(p, uCenter[k]) - uIsletRadius[k];
    if (dd < best) {
      best = dd;
      ni = k;
    }
  }
  return frostLocalBloom(p, ni);
}

int frostNearestIslet(vec2 p) {
  int ni = 0;
  float best = 1e9;
  for (int k = 0; k < 5; k++) {
    float dd = distance(p, uCenter[k]) - uIsletRadius[k];
    if (dd < best) {
      best = dd;
      ni = k;
    }
  }
  return ni;
}

float frostLocalTime(vec2 p, int idx) {
  return uClock[idx] * frostLocalBloom(p, idx);
}

vec3 frostTint(vec3 c, float lb) {
  float lum = dot(c, vec3(0.299, 0.587, 0.114));
  vec3 dusk = mix(c * vec3(0.62, 0.65, 0.84), vec3(lum) * vec3(0.52, 0.56, 0.76), 0.38);
  dusk = mix(dusk, vec3(lum) * vec3(0.70, 0.68, 0.88) + c * 0.12, 0.28);
  vec3 day = c * vec3(1.06, 1.01, 0.97);
  return mix(dusk, day, lb);
}

vec3 frostRimColor(float lb) {
  return mix(${glslHex(0x9aa8d8)}, ${glslHex(0xffc9a2)}, lb);
}
`;

export const frostNoiseGLSL = /* glsl */ `
float frostHash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float frostNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  float a = frostHash21(i);
  float b = frostHash21(i + vec2(1.0, 0.0));
  float c = frostHash21(i + vec2(0.0, 1.0));
  float d = frostHash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
float frostFbm(vec2 p) {
  float s = 0.0;
  float a = 0.5;
  for (int i = 0; i < 3; i++) {
    s += a * frostNoise(p);
    p = p * 2.03 + vec2(17.3, 9.1);
    a *= 0.5;
  }
  return s / 0.875;
}
vec2 frostRot2(vec2 p) {
  return vec2(0.8 * p.x - 0.6 * p.y, 0.6 * p.x + 0.8 * p.y);
}
`;
