import * as THREE from 'three';

const SIZE = 256;

/** The shaders' `hash21` in single precision: the stages were painted around the patterns it makes. */
function hash21(x: number, y: number): number {
  const f = Math.fround;
  const fract = (v: number): number => f(v - Math.floor(v));
  let a = fract(f(f(x) * f(123.34)));
  let b = fract(f(f(y) * f(456.21)));
  const d = f(f(a * f(a + f(45.32))) + f(b * f(b + f(45.32))));
  a = f(a + d);
  b = f(b + d);
  return fract(f(a * b));
}

function createNoiseTexture(): THREE.DataTexture {
  const data = new Uint8Array(SIZE * SIZE);
  const half = SIZE / 2;
  for (let y = -half; y < half; y++) {
    for (let x = -half; x < half; x++) {
      data[((y + SIZE) % SIZE) * SIZE + ((x + SIZE) % SIZE)] = Math.round(hash21(x, y) * 255);
    }
  }
  const texture = new THREE.DataTexture(data, SIZE, SIZE, THREE.RedFormat);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = false;
  texture.unpackAlignment = 1;
  texture.needsUpdate = true;
  return texture;
}

/** Every material whose shader includes `valueNoiseGLSL` must carry this as `uNoiseTex`. */
export const NOISE_TEXTURE_UNIFORM: THREE.IUniform<THREE.DataTexture> = { value: createNoiseTexture() };

/**
 * Smooth value noise in 0..1, one texture read an octave: the ground reads it dozens of times per pixel.
 * The texture filter blends the four lattice values, and the curve on the fraction makes it smooth.
 */
export function valueNoiseGLSL(noise: string, fbm: string): string {
  return /* glsl */ `
uniform highp sampler2D uNoiseTex;
float ${noise}(vec2 p) {
  vec2 i = floor(p);
  vec2 f = p - i;
  f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  return textureLod(uNoiseTex, (i + f + 0.5) / ${SIZE}.0, 0.0).r;
}
float ${fbm}(vec2 p) {
  float s = 0.5 * ${noise}(p);
  p = p * 2.03 + vec2(17.3, 9.1);
  s += 0.25 * ${noise}(p);
  p = p * 2.03 + vec2(17.3, 9.1);
  s += 0.125 * ${noise}(p);
  return s / 0.875;
}
`;
}
