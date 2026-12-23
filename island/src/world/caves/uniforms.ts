import * as THREE from 'three';
import { CAVE_ISLET_DEFS } from './layout.ts';

export const CAVE_COLORS = {
  bg: 0x100d2e,
  fog: 0x17123f,
  ink: 0x1e1b4b,
  violet: 0x7c5cfc,
  teal: 0x2dd4bf,
  pink: 0xf472b6,
  gold: 0xfbbf24,
  cream: 0xfff8f0,
  rockTop: 0x7775c4,
  rockMid: 0x4d4996,
  rockDeep: 0x2a235f,
  rockUnder: 0x211b4f,
  slate: 0x6d71a8,
  slateDark: 0x3d4079,
  moss: 0x2a9d8f,
  mossBright: 0x7ff0c0,
  mossDead: 0x4b5a78,
  crystalTeal: 0x3fe9d4,
  crystalViolet: 0x9d7cff,
  crystalPink: 0xff82c8,
  crystalDead: 0x9aa0bd,
  lakeDeep: 0x0a3550,
  lakeMid: 0x136a83,
  lakeTeal: 0x27c8bc,
  lakeBright: 0xa8fbe8,
  path: 0x9992cc,
  pathLight: 0xd3c8f4,
  pathDark: 0x645e9b,
  ash: 0x211b3d,
  ember: 0xff9a3c,
  glowWarm: 0xd9e6ff,
} as const;

export interface CaveAccent {
  readonly glow: number;
  readonly glow2: number;
  readonly rimDot: number;
  readonly crystalHues: readonly number[];
  readonly crystalWeights: readonly number[];
  readonly mushColors: readonly number[];
}

/** Per-terrace accent: 0 daylight gold and teal, 1 teal, 2 blue, 3 violet, 4 ice blue and pink. */
export const CAVE_ACCENTS: readonly CaveAccent[] = [
  {
    glow: 0xffd166,
    glow2: 0x2fe6d0,
    rimDot: 0xffe29a,
    crystalHues: [0x2fe6d0, 0xffd166, 0x9ff5e6, 0xffe9a8],
    crystalWeights: [0.35, 0.3, 0.2, 0.15],
    mushColors: [0xffd166, 0x2fe0c8, 0xfff0c0, 0x7ff0d0],
  },
  {
    glow: 0x2fe6d0,
    glow2: 0x5ff5d6,
    rimDot: 0x9ffbe2,
    crystalHues: [0x2fe6d0, 0x5ff5d6, 0x62e8ff, 0xa8ffde],
    crystalWeights: [0.38, 0.26, 0.2, 0.16],
    mushColors: [0x3fe0c8, 0x62e8ff, 0x8ff5d6, 0xd0fff0],
  },
  {
    glow: 0x4aa8ff,
    glow2: 0x4de0ff,
    rimDot: 0x9fd8ff,
    crystalHues: [0x4aa8ff, 0x4de0ff, 0x7d8cff, 0xa8d8ff],
    crystalWeights: [0.34, 0.28, 0.2, 0.18],
    mushColors: [0x5ab8ff, 0x62e8ff, 0x8fd0ff, 0xc8ecff],
  },
  {
    glow: 0x9d7cff,
    glow2: 0xb07cff,
    rimDot: 0xd0b8ff,
    crystalHues: [0x9d7cff, 0xb07cff, 0xcf7cff, 0xd8c8ff],
    crystalWeights: [0.38, 0.24, 0.2, 0.18],
    mushColors: [0xa98cff, 0xcf7cff, 0xb8a0ff, 0xe0d0ff],
  },
  {
    glow: 0x9fe4ff,
    glow2: 0xff82c8,
    rimDot: 0xffc8e8,
    crystalHues: [0x9fe4ff, 0xff82c8, 0xd6f4ff, 0xffa8dc],
    crystalWeights: [0.34, 0.3, 0.2, 0.16],
    mushColors: [0xff82c8, 0x9fe4ff, 0xffb8dc, 0xd6f4ff],
  },
];

export const MAX_CAVE_LIGHTS = 9;
export const MAX_FIRE_LIGHTS = 6;

export const CAVES_UNIFORMS = {
  uTime: { value: 0 },
  uCenter: { value: CAVE_ISLET_DEFS.map((d) => new THREE.Vector2(d.x, d.z)) },
  uIsletRadius: { value: CAVE_ISLET_DEFS.map((d) => d.radius) as number[] },
  uBloom: { value: CAVE_ISLET_DEFS.map((_, i) => (i === 0 ? 1 : 0)) as number[] },
  uFocus: { value: new THREE.Vector3(0, 0, 0) },
  uLightPos: { value: Array.from({ length: MAX_CAVE_LIGHTS }, () => new THREE.Vector4(0, 0, 0, 0)) },
  uLightCount: { value: 1 },
  uFirePos: { value: Array.from({ length: MAX_FIRE_LIGHTS }, () => new THREE.Vector3(0, 0, 0)) },
  uFireCount: { value: 0 },
  uPushers: { value: Array.from({ length: 12 }, () => new THREE.Vector4(0, 0, 0, 0)) },
  uPusherCount: { value: 0 },
  uSunDir: { value: new THREE.Vector3(-0.48, 0.62, 0.62).normalize() },
};

export const CAVE_PUSHERS = {
  array: CAVES_UNIFORMS.uPushers.value,
  countUniform: CAVES_UNIFORMS.uPusherCount,
};

export const caveBloomUniformDecl = /* glsl */ `
uniform float uTime;
uniform vec2 uCenter[5];
uniform float uIsletRadius[5];
uniform float uBloom[5];
`;

export const caveLightUniformDecl = /* glsl */ `
uniform vec4 uLightPos[9];
uniform int uLightCount;
uniform vec3 uFirePos[6];
uniform int uFireCount;
uniform vec3 uFocus;
`;

export const caveFunctions = /* glsl */ `
float caveLocalBloom(vec2 p, int idx) {
  if (idx < 0) return 1.0;
  float d = distance(p, uCenter[idx]);
  float b = uBloom[idx];
  float waveR = b * (uIsletRadius[idx] * 1.2 + 4.0);
  float lb = 1.0 - smoothstep(waveR - 1.8, waveR + 1.8, d);
  return lb * smoothstep(0.0, 0.08, b);
}

float cavePoolWeight(vec2 p) {
  float w = 0.0;
  for (int i = 0; i < 9; i++) {
    if (i >= uLightCount) break;
    vec4 L = uLightPos[i];
    if (L.z <= 0.001) continue;
    float d = distance(p, L.xy);
    float s = 1.0 - smoothstep(L.z * 0.5, L.z, d);
    w = max(w, s * clamp(L.w, 0.0, 1.0));
  }
  return clamp(w, 0.0, 1.0);
}

float caveDimAt(vec2 p, int islet, float localBloom) {
  float floorDim = 0.45;
  if (islet == 3) floorDim = mix(0.22, 0.45, localBloom);
  return mix(floorDim, 1.0, cavePoolWeight(p));
}

float caveFireAt(vec2 p) {
  float f = 0.0;
  for (int i = 0; i < 6; i++) {
    if (i >= uFireCount) break;
    vec3 F = uFirePos[i];
    float d = distance(p, F.xy);
    f = max(f, F.z * (1.0 - smoothstep(0.5, 3.4, d)));
  }
  return clamp(f, 0.0, 1.0);
}

vec3 caveTint(vec3 c, float bloom) {
  float lum = dot(c, vec3(0.299, 0.587, 0.114));
  vec3 dead = mix(vec3(lum) * vec3(0.78, 0.82, 1.02), c * 0.5, 0.22);
  return mix(dead, c, bloom);
}

vec3 caveCrystalTint(vec3 c, float bloom) {
  float lum = dot(c, vec3(0.299, 0.587, 0.114));
  vec3 dead = vec3(0.4, 0.43, 0.55) * (0.52 + lum * 0.88);
  return mix(dead, c, bloom);
}
`;

export const cavesNoiseGLSL = /* glsl */ `
float caveHash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float caveHash31(vec3 p) {
  p = fract(p * vec3(123.34, 456.21, 321.12));
  p += dot(p, p.yzx + 45.32);
  return fract((p.x + p.y) * p.z);
}
float caveNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  float a = caveHash21(i);
  float b = caveHash21(i + vec2(1.0, 0.0));
  float c = caveHash21(i + vec2(0.0, 1.0));
  float d = caveHash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
float caveFbm(vec2 p) {
  float s = 0.0;
  float a = 0.5;
  for (int i = 0; i < 3; i++) {
    s += a * caveNoise(p);
    p = p * 2.03 + vec2(17.3, 9.1);
    a *= 0.5;
  }
  return s / 0.875;
}
vec2 caveRot2(vec2 p) {
  return vec2(0.8 * p.x - 0.6 * p.y, 0.6 * p.x + 0.8 * p.y);
}
`;
