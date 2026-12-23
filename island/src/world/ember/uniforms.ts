import * as THREE from 'three';
import { EMBER_ISLET_DEFS } from './layout.ts';

export const EMBER_COLORS = {
  fog: 0xd9887c,
  bg: 0xf0a488,
  cream: 0xfff1dc,
  peach: 0xffc79c,
  rose: 0xf29bb0,
  plum: 0x3f2c3a,
  plumDark: 0x2a1d2b,
  plumLight: 0x5c3f4e,
  basalt: 0x453740,
  basaltLight: 0x5d4852,
  basaltDark: 0x332831,
  ash: 0x6c6578,
  ashLight: 0x928a9c,
  ashDark: 0x4a4458,
  seamRed: 0x5a2c46,
  seamRedHot: 0x7d3a5c,
  amber: 0xffa63d,
  amberBright: 0xffd27a,
  copper: 0xc07a45,
  bronze: 0x9a5f3b,
  brass: 0xe0a45c,
  iron: 0x4a3d4a,
  lav: 0xff7a24,
  lavGold: 0xffc257,
  turquoise: 0x2fd0c4,
  turquoiseLight: 0xa8f7e4,
  shoot: 0x58be5e,
  shootLight: 0xc8ef72,
  lily: 0xff6d3d,
  lilyGold: 0xffd166,
  crystalCool: 0xcfc6f2,
  crystalDim: 0x9a90c4,
} as const;

export const MAX_EMBER_LIGHTS = 1;

export const EMBER_UNIFORMS = {
  uTime: { value: 0 },
  uCenter: { value: EMBER_ISLET_DEFS.map((d) => new THREE.Vector2(d.x, d.z)) },
  uIsletRadius: { value: EMBER_ISLET_DEFS.map((d) => d.radius) as number[] },
  uBloom: { value: EMBER_ISLET_DEFS.map((_, i) => (i === 0 ? 1 : 0)) as number[] },
  uFocus: { value: new THREE.Vector3(0, 0, 0) },
  uPushers: { value: Array.from({ length: 12 }, () => new THREE.Vector4(0, 0, 0, 0)) },
  uPusherCount: { value: 0 },
};

export const EMBER_PUSHERS = {
  array: EMBER_UNIFORMS.uPushers.value,
  countUniform: EMBER_UNIFORMS.uPusherCount,
};

export function glslHex(hex: number): string {
  const c = new THREE.Color(hex);
  return `vec3(${c.r.toFixed(4)}, ${c.g.toFixed(4)}, ${c.b.toFixed(4)})`;
}

export const emberBloomUniformDecl = /* glsl */ `
uniform float uTime;
uniform vec2 uCenter[5];
uniform float uIsletRadius[5];
uniform float uBloom[5];
`;

export const emberFunctions = /* glsl */ `
float emberLocalBloom(vec2 p, int idx) {
  if (idx < 0) return 1.0;
  float d = distance(p, uCenter[idx]);
  float b = uBloom[idx];
  float waveR = b * (uIsletRadius[idx] * 1.2 + 4.0);
  float lb = 1.0 - smoothstep(waveR - 1.8, waveR + 1.8, d);
  return lb * smoothstep(0.0, 0.08, b);
}

float emberLocalBloomAny(vec2 p) {
  int ni = 0;
  float best = 1e9;
  for (int k = 0; k < 5; k++) {
    float dd = distance(p, uCenter[k]) - uIsletRadius[k];
    if (dd < best) {
      best = dd;
      ni = k;
    }
  }
  return emberLocalBloom(p, ni);
}

vec3 emberTint(vec3 c, float lb) {
  float lum = dot(c, vec3(0.299, 0.587, 0.114));
  vec3 dusty = vec3(lum) * vec3(0.74, 0.74, 0.92);
  dusty = mix(dusty, vec3(lum) * vec3(0.86, 0.84, 1.0) + c * 0.12, 0.35);
  vec3 dead = mix(dusty, c * 0.72, 0.22);
  return mix(dead, c, lb);
}

vec3 emberGlowColor(float lb) {
  vec3 cold = ${glslHex(0x6a2d49)};
  vec3 warm = ${glslHex(0xffa63d)};
  vec3 hot = ${glslHex(0xffd27a)};
  return mix(mix(cold, warm, smoothstep(0.0, 0.85, lb)), hot, smoothstep(0.72, 1.0, lb) * 0.45);
}
`;

export const emberNoiseGLSL = /* glsl */ `
float emberHash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float emberNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  float a = emberHash21(i);
  float b = emberHash21(i + vec2(1.0, 0.0));
  float c = emberHash21(i + vec2(0.0, 1.0));
  float d = emberHash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
float emberFbm(vec2 p) {
  float s = 0.0;
  float a = 0.5;
  for (int i = 0; i < 3; i++) {
    s += a * emberNoise(p);
    p = p * 2.03 + vec2(17.3, 9.1);
    a *= 0.5;
  }
  return s / 0.875;
}
vec2 emberRot2(vec2 p) {
  return vec2(0.8 * p.x - 0.6 * p.y, 0.6 * p.x + 0.8 * p.y);
}
`;
