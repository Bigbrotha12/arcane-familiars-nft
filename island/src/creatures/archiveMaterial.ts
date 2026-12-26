import * as THREE from 'three';
import { bindState, FOG_UNIFORMS, LIGHT_UNIFORMS, NOISE_GLSL, SCREEN_DOOR_GLSL } from './material.ts';

const SKIN_VERTEX = /* glsl */ `
#include <common>
#include <skinning_pars_vertex>
#include <fog_pars_vertex>
varying vec2 vUv;
varying vec3 vLocal;
varying vec3 vNormalW;
void main() {
  vUv = uv;
  vLocal = position;
  vec3 transformed = position;
  vec3 objectNormal = normal;
  #include <skinbase_vertex>
  #include <skinnormal_vertex>
  #include <skinning_vertex>
  vNormalW = normalize(mat3(modelMatrix) * objectNormal);
  vec4 mvPosition = modelViewMatrix * vec4(transformed, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}
`;

/** Pages: u runs over both open pages (0..1 left, 1..2 right), v from his side to the far edge. */
const PAGE_FRAGMENT = /* glsl */ `
#include <common>
#include <fog_pars_fragment>
uniform float uWords;
uniform float uShut;
uniform float uInk;
uniform float uFlash;
uniform float uDissolve;
uniform float uTime;
uniform vec3 uSunColor;
uniform float uFaceMul;
varying vec2 vUv;
varying vec3 vLocal;
varying vec3 vNormalW;
${NOISE_GLSL}
uniform float uSeen;
${SCREEN_DOOR_GLSL}
float hashI(int x, int y) {
  uint n = uint(x) * 1597334677u ^ uint(y) * 3812015801u;
  n = (n ^ (n >> 15)) * 2246822519u;
  n ^= n >> 13;
  return float(n & 65535u) / 65535.0;
}
/** One stroke of a letter inside a cell, both coordinates 0..1. */
float glyph(vec2 p, int seed) {
  float h = hashI(seed, 3);
  float stem = 1.0 - smoothstep(0.1, 0.16, abs(p.x - 0.3));
  float slant = 1.0 - smoothstep(0.1, 0.17, abs(p.y - mix(0.25, 0.8, h) - (p.x - 0.5) * mix(-0.9, 0.9, hashI(seed, 5))));
  float second = 1.0 - smoothstep(0.1, 0.16, abs(p.x - mix(0.62, 0.8, hashI(seed, 7))));
  float in1 = step(0.06, p.y) * step(p.y, 0.94);
  return max(stem * in1, max(slant * step(0.22, p.x) * step(p.x, 0.86), second * step(0.5, hashI(seed, 9)) * step(p.y, 0.94) * step(mix(0.06, 0.45, h), p.y)));
}
void main() {
  if (screenDoor(uSeen)) discard;
  // Shut away, the pages are only the block between the covers.
  if (uShut > 0.85) discard;
  if (uDissolve > 0.001 && fbm3(vLocal * 5.2 + 1.7) < uDissolve * 1.02) discard;
  float page = floor(vUv.x);
  vec2 p = vec2(fract(vUv.x), vUv.y);
  vec3 col = mix(vec3(0.98, 0.88, 0.66), vec3(1.0, 0.96, 0.82), smoothstep(0.0, 0.5, abs(vUv.x - 1.0)));
  // Small print, and a pale frame.
  float row = p.y * 22.0;
  float word = step(0.2, hashI(int(floor(p.x * 13.0)) + int(page) * 40, int(floor(row))));
  float inFrame = step(0.13, p.x) * step(p.x, 0.88) * step(0.09, p.y) * step(p.y, 0.91);
  float print = (1.0 - smoothstep(0.18, 0.28, abs(fract(row) - 0.5))) * word * inFrame;
  float glow = 0.0;
  float band = 0.0;
  for (int i = 0; i < 4; i++) {
    float on = clamp(uWords - float(i), 0.0, 1.0);
    if (on <= 0.0 || float(i / 2) != page) continue;
    // The first of two lines stands further from him.
    float y0 = i % 2 == 0 ? 0.54 : 0.16;
    vec2 q = vec2((p.x - 0.12) / 0.76, (p.y - y0) / 0.28);
    if (q.x < 0.0 || q.x > 1.0 || q.y < -0.15 || q.y > 1.15) continue;
    print = 0.0;
    float written = 1.0 - smoothstep(on - 0.02, on + 0.02, q.x);
    band = max(band, written * smoothstep(0.0, 0.05, q.x) * smoothstep(1.0, 0.95, q.x) * smoothstep(-0.15, 0.0, q.y) * smoothstep(1.15, 1.0, q.y));
    vec2 c = vec2(fract(q.x * 4.0), q.y);
    if (q.y > 0.0 && q.y < 1.0) glow = max(glow, glyph(c, i * 7 + int(floor(q.x * 4.0))) * written);
  }
  col = mix(col, vec3(0.55, 0.42, 0.42), print * 0.42);
  // Ink creeps in from the edges and pools in blots.
  float edge = min(min(p.x, 1.0 - p.x) * 0.72, min(p.y, 1.0 - p.y));
  float n = fbm3(vec3(vUv * vec2(4.0, 5.5), uTime * 0.05));
  float blot = smoothstep(0.03, 0.0, edge - uInk * (0.05 + 0.2 * smoothstep(0.42, 0.75, n)));
  blot = max(blot, smoothstep(0.72, 0.75, n + uInk * 0.08) * uInk);
  col = mix(col, vec3(0.03, 0.03, 0.1), blot * step(0.01, uInk) * (1.0 - glow));
  col *= mix(vec3(1.0), uSunColor, 0.35) * uFaceMul;
  float pulse = 1.0 + 0.12 * sin(uTime * 3.1 + vUv.x * 4.0);
  // Bright letters need a dark line behind them on cream paper.
  col = mix(col, vec3(0.01, 0.07, 0.15), band * 0.97);
  col = mix(col, vec3(0.35, 1.35, 1.2) * pulse, smoothstep(0.35, 0.9, glow));
  col *= 1.0 + 0.1 * min(uWords, 1.0);
  col = mix(col, vec3(1.5), clamp(uFlash, 0.0, 1.0) * 0.6);
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}
`;

export function createPageMaterial(): THREE.ShaderMaterial {
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uWords: { value: 0 },
      uShut: { value: 0 },
      uInk: { value: 0 },
      uFlash: { value: 0 },
      uDissolve: { value: 0 },
      uSeen: { value: 1 },
      uTime: { value: 0 },
      uSunColor: LIGHT_UNIFORMS.uSunColor,
      uFaceMul: LIGHT_UNIFORMS.uFaceMul,
      ...FOG_UNIFORMS(),
    },
    vertexShader: SKIN_VERTEX,
    fragmentShader: PAGE_FRAGMENT,
    side: THREE.DoubleSide,
    fog: true,
  });
  bindState(mat, (u, st) => {
    u.uWords.value = st.readerWords;
    u.uShut.value = st.readerShut;
    u.uInk.value = st.readerInk;
    u.uFlash.value = st.flash;
    u.uDissolve.value = st.dissolve;
    u.uTime.value = st.time;
  });
  return mat;
}

/** Large lids with teal light behind them; open they show warm, tired gold. */
const LID_FRAGMENT = /* glsl */ `
#include <common>
#include <fog_pars_fragment>
uniform float uOpen;
uniform float uFlash;
uniform float uDissolve;
uniform float uTime;
varying vec2 vUv;
varying vec3 vLocal;
varying vec3 vNormalW;
uniform float uSeen;
${NOISE_GLSL}
${SCREEN_DOOR_GLSL}
void main() {
  if (screenDoor(uSeen)) discard;
  if (uDissolve > 0.001 && fbm3(vLocal * 5.2 + 1.7) < uDissolve * 1.02) discard;
  vec2 p = vUv * 2.0 - 1.0;
  float r = length(p);
  if (r > 1.0) discard;
  float w = 1.0 - p.x * p.x;
  float shut = -0.5 * w + 0.1;
  float lid = mix(shut, 0.1 + 0.62 * w, clamp(uOpen, 0.0, 1.0));
  vec3 col;
  if (p.y > lid) {
    // Light through the lid is strongest just above the lashes.
    float through = 1.0 - smoothstep(0.0, 0.95, p.y - lid);
    float beat = 0.88 + 0.12 * sin(uTime * 1.3);
    col = mix(vec3(0.03, 0.2, 0.3), vec3(0.2, 0.95, 0.86), through * beat);
    col = mix(col, vec3(0.75, 1.0, 0.94), smoothstep(0.6, 1.0, through) * 0.5 * beat);
    col = mix(col, vec3(0.62, 0.62, 0.42), uOpen * 0.3);
    col *= 1.0 - 0.4 * smoothstep(0.82, 1.0, r);
  } else {
    if (uOpen < 0.04) discard;
    vec2 q = p - vec2(0.0, -0.12);
    float d = length(q);
    col = mix(vec3(1.0, 0.95, 0.78), vec3(0.98, 0.78, 0.42), smoothstep(0.3, 1.0, r));
    vec3 iris = mix(vec3(1.0, 0.82, 0.3), vec3(0.8, 0.36, 0.05), smoothstep(-0.5, 0.4, q.y));
    col = mix(col, iris * 1.15, 1.0 - smoothstep(0.6, 0.64, d));
    col = mix(col, vec3(0.42, 0.18, 0.05), smoothstep(0.52, 0.56, d) * (1.0 - smoothstep(0.62, 0.66, d)));
    col = mix(col, vec3(0.09, 0.05, 0.09), 1.0 - smoothstep(0.27, 0.31, d));
    col = mix(col, vec3(1.3), 1.0 - smoothstep(0.13, 0.17, length(p - vec2(-0.24, 0.14))));
    col = mix(col, vec3(1.1), 1.0 - smoothstep(0.05, 0.09, length(p - vec2(0.24, -0.36))));
    col = mix(col, vec3(0.04, 0.05, 0.14), smoothstep(0.86, 0.94, r));
  }
  // Lashes: one calm dark line, thicker outwards.
  float line = abs(p.y - lid);
  col = mix(col, vec3(0.02, 0.035, 0.12), 1.0 - smoothstep(0.075, 0.12, line));
  col = mix(col, vec3(1.5), clamp(uFlash, 0.0, 1.0) * 0.5);
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}
`;

export function createLidMaterial(): THREE.ShaderMaterial {
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uOpen: { value: 0 },
      uFlash: { value: 0 },
      uDissolve: { value: 0 },
      uSeen: { value: 1 },
      uTime: { value: 0 },
      ...FOG_UNIFORMS(),
    },
    vertexShader: SKIN_VERTEX,
    fragmentShader: LID_FRAGMENT,
    fog: true,
  });
  bindState(mat, (u, st) => {
    u.uOpen.value = st.readerEyes * st.eyeOpen;
    u.uFlash.value = st.flash;
    u.uDissolve.value = st.dissolve;
    u.uTime.value = st.time;
  });
  return mat;
}

/** A wisp that always turns to the camera and rises straight up; the plane has side 1 and stands on its foot. */
const WISP_VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  vec3 foot = (modelMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
  float s = length(vec3(modelMatrix[0]));
  vec3 right = normalize(vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]));
  vec3 at = foot + right * position.x * s + vec3(0.0, 1.0, 0.0) * position.y * s * 1.5;
  gl_Position = projectionMatrix * viewMatrix * vec4(at, 1.0);
}
`;

const WISP_FRAGMENT = /* glsl */ `
uniform float uTime;
uniform float uFade;
uniform vec3 uColor;
varying vec2 vUv;
void main() {
  float y = vUv.y;
  float x = vUv.x - 0.5;
  x -= 0.13 * y * sin(y * 6.5 - uTime * 2.1) + 0.07 * y * sin(y * 13.0 - uTime * 3.3);
  float w = 0.05 + 0.12 * y;
  float body = 1.0 - smoothstep(w * 0.55, w, abs(x));
  float puff = 0.6 + 0.4 * sin(y * 17.0 - uTime * 4.2);
  float a = body * smoothstep(0.0, 0.06, y) * (1.0 - smoothstep(0.45, 1.0, y)) * mix(1.0, puff, smoothstep(0.2, 0.7, y));
  if (a < 0.01) discard;
  gl_FragColor = vec4(mix(vec3(1.0, 0.62, 0.3), uColor, smoothstep(0.0, 0.16, y)), a * uFade);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

export function createWispMaterial(): THREE.ShaderMaterial {
  const mat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uFade: { value: 0.7 }, uColor: { value: new THREE.Color(0xf4eee6) } },
    vertexShader: WISP_VERTEX,
    fragmentShader: WISP_FRAGMENT,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  bindState(mat, (u, st) => {
    u.uTime.value = st.time;
    u.uFade.value = 0.72 * Math.max(0, 1 - st.dissolve * 1.4);
  });
  return mat;
}
