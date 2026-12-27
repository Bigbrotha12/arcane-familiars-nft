import * as THREE from 'three';
import { forestNoiseGLSL, glslHex } from '../forest/uniforms.ts';
import { NOISE_TEXTURE_UNIFORM } from '../noiseTexture.ts';
import { ARCHIVE_ISLET_DEFS } from './layout.ts';

export { glslHex };

export const ARCHIVE_COLORS = { fogSick: 0x5d7a86, fogHealed: 0x3f9fae, fogDawn: 0xd9b27a } as const;

/** Sunlight through the sea: over the camera's left shoulder, so nothing tall throws its shadow on the halls. */
export const SUN_DIR = new THREE.Vector3(-0.42, 0.8, 0.43).normalize();

export const ARCHIVE_UNIFORMS = {
  uNoiseTex: NOISE_TEXTURE_UNIFORM,
  uTime: { value: 0 },
  /** Seconds of living time per hall; stands still while the ink hangs in it. */
  uClock: { value: ARCHIVE_ISLET_DEFS.map(() => 0) },
  uCenter: { value: ARCHIVE_ISLET_DEFS.map((d) => new THREE.Vector2(d.x, d.z)) },
  uIsletRadius: { value: ARCHIVE_ISLET_DEFS.map((d) => d.radius) as number[] },
  uBloom: { value: ARCHIVE_ISLET_DEFS.map((_, i): number => (i === 0 ? 1 : 0)) },
  uTide: { value: ARCHIVE_ISLET_DEFS.map(() => 0) as number[] },
  uFocus: { value: new THREE.Vector3() },
  uSkyBloom: { value: 1 },
  uSkyTime: { value: 0 },
  uDawn: { value: 0 },
  /** 1 on the night of the red pen. */
  uNight: { value: 0 },
  uPushers: { value: Array.from({ length: 12 }, () => new THREE.Vector4()) },
  uPusherCount: { value: 0 },
};

/** The shared uniform objects every material of the stage points at. */
export const stateUniforms = (): Record<string, THREE.IUniform> => ({ ...ARCHIVE_UNIFORMS });

/** Needs nothing but `uNoiseTex`: noise, integer hashes, caustics, letters. */
export const archiveNoiseGLSL = /* glsl */ `
${forestNoiseGLSL}
/** Bright threads of light that water throws on what lies below it, 0..1. */
float caustics(vec2 p, float t) {
  vec2 w = vec2(forestNoise(p * 0.55 + vec2(t * 0.11, 3.0)), forestNoise(p * 0.55 + vec2(9.0, -t * 0.09))) * 2.2;
  float a = abs(forestNoise(p * 0.62 + w + vec2(t * 0.16, 0.0)) * 2.0 - 1.0);
  float b = abs(forestNoise(forestRot(p) * 0.78 - w + vec2(0.0, t * 0.13)) * 2.0 - 1.0);
  float web = 1.0 - min(a, b) * 1.15;
  return smoothstep(0.66, 1.0, web);
}
float stroke(vec2 p, vec2 a, vec2 b) {
  vec2 pa = p - a;
  vec2 ba = b - a;
  return length(pa - ba * clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0));
}
float bow(vec2 p, vec2 c, float r, vec2 away) {
  vec2 q = p - c;
  // a circle that is open towards one side
  return dot(q, away) > 0.35 * r ? 1.0 : abs(length(q) - r);
}
/** One letter of an alphabet nobody reads any more, in a cell from -0.5 to 0.5. */
float glyph(vec2 v, float seed, float wide, float aa) {
  float h = floor(seed * 7.999);
  float d;
  if (h < 1.0) {
    d = min(stroke(v, vec2(-0.16, -0.34), vec2(-0.16, 0.34)), abs(length(v - vec2(0.0, 0.17)) - 0.16));
  } else if (h < 2.0) {
    d = min(abs(length(v) - 0.24), length(v) - 0.03);
  } else if (h < 3.0) {
    d = min(stroke(v, vec2(-0.24, -0.34), vec2(0.0, 0.34)), stroke(v, vec2(0.24, -0.34), vec2(0.0, 0.34)));
    d = min(d, stroke(v, vec2(-0.14, -0.1), vec2(0.14, -0.1)));
  } else if (h < 4.0) {
    d = min(bow(v, vec2(0.0, 0.16), 0.17, vec2(0.9, -0.44)), bow(v, vec2(0.0, -0.17), 0.17, vec2(-0.9, 0.44)));
  } else if (h < 5.0) {
    d = min(stroke(v, vec2(0.0, -0.34), vec2(0.0, 0.05)), bow(v, vec2(0.0, 0.24), 0.2, vec2(0.0, 1.0)));
  } else if (h < 6.0) {
    d = min(stroke(v, vec2(-0.2, 0.32), vec2(0.2, 0.32)), stroke(v, vec2(0.2, 0.32), vec2(-0.2, -0.32)));
    d = min(d, stroke(v, vec2(-0.2, -0.32), vec2(0.2, -0.32)));
  } else if (h < 7.0) {
    d = min(stroke(v, vec2(-0.2, -0.34), vec2(-0.2, 0.34)), stroke(v, vec2(0.2, -0.34), vec2(0.2, 0.34)));
    d = min(d, stroke(v, vec2(-0.2, -0.06), vec2(0.2, 0.1)));
  } else {
    d = min(bow(v, vec2(0.02, -0.02), 0.26, vec2(1.0, 0.0)), length(v - vec2(0.2, 0.3)) - 0.02);
  }
  return 1.0 - smoothstep(wide - aa, wide + aa, d);
}
/** Lines of joined-up handwriting, one every metre of p.y. */
float handwriting(vec2 p, float run, float aa) {
  float row = floor(p.y);
  float x = p.x + forestHash(vec2(row, 3.0)) * 30.0 + run * (mod(row, 2.0) * 2.0 - 1.0);
  float y = p.y - row - 0.42;
  x += y * 0.35;
  float word = smoothstep(0.36, 0.44, forestNoise(vec2(x * 0.8, row * 3.7)));
  // small arches run along the line, here and there a tall loop
  float cell = x / 0.26;
  float id = floor(cell);
  float u = cell - id - 0.5;
  float small = 0.13 * (0.7 + 0.6 * forestHash(vec2(id, row)));
  float arch = small * (1.0 - 4.0 * u * u);
  float d = abs(y - arch) / sqrt(1.0 + pow(abs(small * 8.0 * u) / 0.26, 2.0));
  float pick = forestHash(vec2(id + 7.0, row));
  if (pick > 0.6) {
    float side = pick > 0.85 ? -1.0 : 1.0;
    vec2 q = vec2(u * 0.26, y - side * 0.17) / vec2(0.062, 0.2);
    d = min(d, abs(length(q) - 1.0) * 0.07);
  }
  return (1.0 - smoothstep(0.016, 0.024 + aa, d)) * word;
}
`;

/** Healing state shared by every shader of the stage. Needs the matching entries of `ARCHIVE_UNIFORMS`. */
export const archiveStateGLSL = /* glsl */ `
uniform float uTime;
uniform float uClock[5];
uniform vec2 uCenter[5];
uniform float uIsletRadius[5];
uniform float uBloom[5];
uniform float uTide[5];
uniform float uSkyBloom;
uniform float uSkyTime;
uniform float uDawn;
uniform float uNight;

/** What has no lamp of its own, at night. */
vec3 archiveNight(vec3 c) {
  return c * mix(vec3(1.0), vec3(0.25, 0.34, 0.56), uNight);
}

float archiveBloom(vec2 p, int idx) {
  float b = uBloom[idx];
  float waveR = b * (uIsletRadius[idx] * 1.3 + 9.0) - 2.0;
  return (1.0 - smoothstep(waveR - 2.0, waveR + 2.0, distance(p, uCenter[idx]))) * smoothstep(0.0, 0.08, b);
}

int archiveNearest(vec2 p) {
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

/** Ink greys everything towards slate; healed is full colour. */
vec3 archiveTint(vec3 c, float heal) {
  float lum = dot(c, vec3(0.299, 0.587, 0.114));
  vec3 sick = mix(c, lum * vec3(0.86, 1.02, 1.14), 0.56) * vec3(0.76, 0.8, 0.83);
  return mix(sick, c, heal);
}

/** The colour of the open sea far down. */
vec3 deepWater() {
  vec3 c = mix(${glslHex(0x4a6673)}, ${glslHex(0x1f8496)}, uSkyBloom);
  return archiveNight(mix(c, ${glslHex(0x5fa39a)}, uDawn * 0.6));
}
/** What sinks takes on the colour of the water. */
vec3 sinkInto(vec3 c, float y) {
  float sunk = 1.0 - smoothstep(-25.0, 0.5, y);
  c *= mix(vec3(1.0), vec3(0.62, 0.95, 1.0), min(1.0, sunk * 1.5));
  return mix(c, deepWater(), min(0.93, sunk * 1.08));
}
`;
