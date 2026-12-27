import * as THREE from 'three';
import { NOISE_TEXTURE_UNIFORM, valueNoiseGLSL } from '../noiseTexture.ts';
import { FOREST_ISLET_DEFS } from './layout.ts';

export const FOREST_COLORS = {
  fogSick: 0x71857f,
  fogHealed: 0x8296b0,
} as const;

/** Where the moonlight comes from: over the camera's left shoulder, so nothing tall throws its shadow on the clearing. */
export const MOON_DIR = new THREE.Vector3(-0.46, 0.74, 0.49).normalize();

export const FOREST_UNIFORMS = {
  uNoiseTex: NOISE_TEXTURE_UNIFORM,
  uTime: { value: 0 },
  /** Seconds of living time per clearing; stands still while it is sick. */
  uClock: { value: FOREST_ISLET_DEFS.map(() => 0) },
  uCenter: { value: FOREST_ISLET_DEFS.map((d) => new THREE.Vector2(d.x, d.z)) },
  uIsletRadius: { value: FOREST_ISLET_DEFS.map((d) => d.radius) as number[] },
  uBloom: { value: FOREST_ISLET_DEFS.map((_, i): number => (i === 0 ? 1 : 0)) },
  uFocus: { value: new THREE.Vector3() },
  uSkyBloom: { value: 1 },
  uSkyTime: { value: 0 },
  uMoon: { value: 0 },
  /** 1 on the night without a moon. */
  uNight: { value: 0 },
  uPushers: { value: Array.from({ length: 12 }, () => new THREE.Vector4()) },
  uPusherCount: { value: 0 },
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

export const forestNoiseGLSL = /* glsl */ `
float forestHash(vec2 p) {
  // Integer mixing: a float hash amplifies rounding, and cells then disagree along their borders.
  uvec2 q = uvec2(ivec2(floor(p * 16.0 + 0.5))) * uvec2(1597334677u, 3812015801u);
  uint n = (q.x ^ q.y) * 1597334677u;
  n ^= n >> 15;
  n *= 2246822519u;
  n ^= n >> 13;
  return float(n >> 8) / 16777216.0;
}
vec2 forestHash2(vec2 p) {
  return vec2(forestHash(p), forestHash(p + 71.25));
}
${valueNoiseGLSL('forestNoise', 'forestFbm')}
vec2 forestRot(vec2 p) {
  return vec2(0.8 * p.x - 0.6 * p.y, 0.6 * p.x + 0.8 * p.y);
}
/** Soft cushions: distance to the crease in metres, direction from the cushion's middle, and its id. */
float cushion(vec2 p, float size, out vec2 fromMid, out vec2 id) {
  vec2 q = p / size;
  vec2 ip = floor(q);
  vec2 fp = q - ip;
  float f1 = 9.0;
  float f2 = 9.0;
  fromMid = vec2(0.0);
  id = ip;
  for (int j = -1; j <= 1; j++) {
    for (int i = -1; i <= 1; i++) {
      vec2 g = vec2(float(i), float(j));
      vec2 r = g + 0.15 + 0.7 * forestHash2(ip + g) - fp;
      float d = dot(r, r);
      if (d < f1) {
        f2 = f1;
        f1 = d;
        fromMid = -r;
        id = ip + g;
      } else if (d < f2) {
        f2 = d;
      }
    }
  }
  return (sqrt(f2) - sqrt(f1)) * 0.5 * size;
}
`;

/** Healing state shared by every shader of the stage. Needs the matching entries of `FOREST_UNIFORMS`. */
export const forestStateGLSL = /* glsl */ `
uniform float uTime;
uniform float uClock[5];
uniform vec2 uCenter[5];
uniform float uIsletRadius[5];
uniform float uBloom[5];
uniform float uSkyBloom;
uniform float uSkyTime;
uniform float uMoon;
uniform float uNight;

/** What has no lamp of its own, on the night without a moon. */
vec3 forestNight(vec3 c) {
  return c * mix(vec3(1.0), vec3(0.2, 0.28, 0.44), uNight);
}

float forestBloom(vec2 p, int idx) {
  float b = uBloom[idx];
  float waveR = b * (uIsletRadius[idx] * 1.3 + 8.0) - 2.0;
  return (1.0 - smoothstep(waveR - 2.0, waveR + 2.0, distance(p, uCenter[idx]))) * smoothstep(0.0, 0.08, b);
}

int forestNearest(vec2 p) {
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

/** Sick is a grey-green hush, healed is silver light over full colour. */
vec3 forestTint(vec3 c, float lb) {
  float lum = dot(c, vec3(0.299, 0.587, 0.114));
  vec3 sick = mix(c, vec3(lum) * vec3(0.92, 1.05, 0.98), 0.5) * vec3(0.74, 0.8, 0.78);
  return mix(sick, c, lb);
}
`;

/** The shared uniform objects every material of the stage points at. */
export const stateUniforms = (): Record<string, THREE.IUniform> => ({
  uNoiseTex: FOREST_UNIFORMS.uNoiseTex,
  uTime: FOREST_UNIFORMS.uTime,
  uClock: FOREST_UNIFORMS.uClock,
  uCenter: FOREST_UNIFORMS.uCenter,
  uIsletRadius: FOREST_UNIFORMS.uIsletRadius,
  uBloom: FOREST_UNIFORMS.uBloom,
  uFocus: FOREST_UNIFORMS.uFocus,
  uSkyBloom: FOREST_UNIFORMS.uSkyBloom,
  uSkyTime: FOREST_UNIFORMS.uSkyTime,
  uMoon: FOREST_UNIFORMS.uMoon,
  uNight: FOREST_UNIFORMS.uNight,
  uPushers: FOREST_UNIFORMS.uPushers,
  uPusherCount: FOREST_UNIFORMS.uPusherCount,
});
