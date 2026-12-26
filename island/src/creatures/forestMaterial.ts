import * as THREE from 'three';
import { bindState, CAUSTIC_GLSL, FOG_UNIFORMS, LIGHT_UNIFORMS, NOISE_GLSL, SCREEN_DOOR_GLSL } from './material.ts';

/** Vertices of a skinned card: `glow` ignores the light, `grow` opens with the flowers. */
const CARD_VERTEX = /* glsl */ `
#include <common>
#include <skinning_pars_vertex>
#include <fog_pars_vertex>
attribute vec3 aColor;
attribute vec3 aBase;
attribute float aGlow;
attribute float aGrow;
uniform float uFlowers;
varying vec3 vColor;
varying vec3 vNormalW;
varying vec3 vWorldPos;
varying vec3 vLocal;
varying vec2 vUv;
varying float vGlow;
void main() {
  vec3 transformed = mix(position, mix(aBase, position, uFlowers), aGrow);
  vec3 objectNormal = vec3(normal);
  #include <skinbase_vertex>
  #include <skinnormal_vertex>
  #include <skinning_vertex>
  vec4 wp = modelMatrix * vec4(transformed, 1.0);
  vWorldPos = wp.xyz;
  vNormalW = normalize(mat3(modelMatrix) * objectNormal);
  vColor = aColor;
  vGlow = aGlow;
  vLocal = position;
  vUv = uv;
  vec4 mvPosition = viewMatrix * wp;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}
`;

const CARD_FRAGMENT = /* glsl */ `
#include <common>
#include <fog_pars_fragment>
uniform sampler2D uMap;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uSkyFill;
uniform vec3 uGroundBounce;
uniform vec3 uRimColor;
uniform float uShadeMul;
uniform float uFillMul;
uniform float uRimMul;
uniform vec3 uFlashColor;
uniform float uFlash;
uniform float uBlight;
uniform float uWither;
uniform float uMask;
uniform float uDissolve;
uniform float uDouble;
uniform float uTime;
uniform float uCaustic;
varying vec3 vColor;
varying vec3 vNormalW;
varying vec3 vWorldPos;
varying vec3 vLocal;
varying vec2 vUv;
varying float vGlow;
${NOISE_GLSL}
${CAUSTIC_GLSL}
uniform float uSeen;
${SCREEN_DOOR_GLSL}
void main() {
  if (screenDoor(uSeen)) discard;
  vec4 tex = vUv.x < -0.5 ? vec4(1.0) : texture2D(uMap, vUv);
  if (tex.a < 0.5) discard;
  if (uDissolve > 0.001 && fbm3(vLocal * 5.2 + 1.7) < uDissolve * 1.02) discard;
  vec3 base = tex.rgb * vColor;
  // Atlas alpha between the cut-out and full marks painted light.
  float glow = max(vGlow, 1.0 - smoothstep(0.8, 0.94, tex.a));
  float sick = clamp(uBlight, 0.0, 1.0);
  float grey = dot(base, vec3(0.3, 0.5, 0.2));
  if (uMask > 0.5) {
    float ridge = abs(fbm3(vLocal * vec3(4.2, 2.6, 1.0) + 5.3) - 0.5) * 2.0;
    float crack = smoothstep(0.08, 0.6, sick) * step(0.1, grey);
    glow = max(glow, (1.0 - smoothstep(0.018, 0.045, ridge)) * crack);
    base = mix(mix(base, mix(vec3(grey), base, 0.35) * vec3(0.66, 0.68, 0.86), sick), vec3(0.5, 0.16, 1.0), glow);
    base = mix(base, base * vec3(0.3, 0.2, 0.4), (1.0 - smoothstep(0.045, 0.1, ridge)) * crack * (1.0 - glow));
    sick *= 0.4;
  } else if (uWither > 0.5) {
    base = mix(base, vec3(0.011, 0.009, 0.02) + base * vec3(0.07, 0.035, 0.09), sick * 0.97);
  } else {
    base = mix(base, mix(vec3(grey), base, 0.4) * vec3(1.05, 0.62, 0.98) + vec3(0.07, 0.0, 0.06), sick);
  }
  vec3 N = normalize(vNormalW);
  vec3 V = normalize(cameraPosition - vWorldPos);
  float d = dot(N, normalize(uSunDir));
  vec3 col = base * vec3(0.55, 0.45, 0.78) * uShadeMul;
  col = mix(col, base * vec3(0.86, 0.79, 0.94) * uShadeMul, smoothstep(-0.2, -0.02, d));
  col = mix(col, base * uSunColor, smoothstep(0.2, 0.32, d));
  col = mix(col, base * uSunColor * 1.09, smoothstep(0.6, 0.72, d));
  col += base * mix(uGroundBounce, uSkyFill, clamp(0.5 + 0.5 * N.y, 0.0, 1.0)) * uFillMul;
  if (uCaustic > 0.001) col += base * uSunColor * caustic(vWorldPos, uTime) * smoothstep(0.0, 0.7, N.y) * 0.3 * uCaustic;
  float ink = smoothstep(0.01, 0.05, dot(tex.rgb, vec3(0.3, 0.59, 0.11)));
  float fres = 1.0 - abs(dot(N, V));
  col += uRimColor * fres * fres * fres * mix(0.3, 0.08, uWither) * uRimMul * ink * mix(1.0, 0.5, sick);
  col = mix(col, base * (1.28 + 0.12 * sin(uTime * 2.3 + vLocal.y * 3.0)), glow * (1.0 - 0.6 * sick));
  if (uDouble > 0.001) col = mix(col, mix(vec3(0.42, 0.52, 0.78), vec3(0.022, 0.022, 0.07), ink), uDouble);
  col = mix(col, uFlashColor * 1.5 + base * 0.35, clamp(uFlash, 0.0, 1.0));
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}
`;

export interface CardMaterialOpts {
  map: THREE.Texture;
  /** Blight turns the leaves nearly black instead of tinting them. */
  wither?: boolean;
  /** Carved wood that cracks with violet light instead of withering. */
  mask?: boolean;
}

export function createCardMaterial(opts: CardMaterialOpts): THREE.ShaderMaterial {
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uMap: { value: opts.map },
      uSunDir: LIGHT_UNIFORMS.uSunDir,
      uSunColor: LIGHT_UNIFORMS.uSunColor,
      uSkyFill: LIGHT_UNIFORMS.uSkyFill,
      uGroundBounce: LIGHT_UNIFORMS.uGroundBounce,
      uRimColor: LIGHT_UNIFORMS.uRimColor,
      uShadeMul: LIGHT_UNIFORMS.uShadeMul,
      uFillMul: LIGHT_UNIFORMS.uFillMul,
      uRimMul: LIGHT_UNIFORMS.uRimMul,
      uCaustic: LIGHT_UNIFORMS.uCaustic,
      uFlashColor: { value: new THREE.Color(0xffffff) },
      uFlash: { value: 0 },
      uBlight: { value: 0 },
      uWither: { value: opts.wither ? 1 : 0 },
      uMask: { value: opts.mask ? 1 : 0 },
      uDissolve: { value: 0 },
      uSeen: { value: 1 },
      uDouble: { value: 0 },
      uFlowers: { value: 0 },
      uTime: { value: 0 },
      ...FOG_UNIFORMS(),
    },
    vertexShader: CARD_VERTEX,
    fragmentShader: CARD_FRAGMENT,
    side: THREE.DoubleSide,
    fog: true,
  });
  bindState(mat, (u, st) => {
    u.uFlash.value = st.flash;
    (u.uFlashColor.value as THREE.Color).copy(st.flashColor);
    u.uBlight.value = st.blight;
    u.uDissolve.value = st.dissolve;
    u.uDouble.value = st.double;
    u.uFlowers.value = st.flowers;
    u.uTime.value = st.time;
  });
  return mat;
}

const MOON_VERTEX = /* glsl */ `
#include <common>
#include <fog_pars_vertex>
varying vec3 vPos;
varying vec3 vNormalV;
void main() {
  vPos = position;
  vNormalV = normalize(normalMatrix * normal);
  vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}
`;

const MOON_FRAGMENT = /* glsl */ `
#include <common>
uniform float uMoon;
uniform float uGaze;
uniform float uFlash;
uniform float uDissolve;
uniform float uTime;
varying vec3 vPos;
varying vec3 vNormalV;
${NOISE_GLSL}
float crater(vec3 p, vec3 c, float r) {
  float d = distance(p, normalize(c)) / r;
  return (1.0 - smoothstep(0.72, 0.95, d)) - 0.55 * smoothstep(0.8, 1.0, d) * (1.0 - smoothstep(1.0, 1.22, d));
}
void main() {
  if (uDissolve > 0.001 && fbm3(vPos * 5.2 + 1.7) < uDissolve * 1.02) discard;
  vec3 p = normalize(vPos);
  float pits = 0.0;
  pits += crater(p, vec3(-0.35, 0.3, 0.85), 0.34);
  pits += crater(p, vec3(0.38, -0.12, 0.9), 0.24);
  pits += crater(p, vec3(-0.12, -0.5, 0.82), 0.28);
  pits += crater(p, vec3(0.3, 0.62, 0.7), 0.19);
  pits += crater(p, vec3(-0.7, -0.2, 0.6), 0.2);
  pits += crater(p, vec3(0.75, 0.35, -0.5), 0.36);
  pits += crater(p, vec3(-0.4, 0.4, -0.8), 0.4);
  pits += crater(p, vec3(0.1, -0.5, -0.85), 0.3);
  float seas = smoothstep(0.5, 0.66, fbm3(p * 1.7 + 2.0));
  vec3 col = mix(vec3(1.0, 0.97, 0.86), vec3(0.72, 0.78, 0.9), clamp(pits * 0.62 + seas * 0.34, 0.0, 1.0));
  float facing = clamp(vNormalV.z, 0.0, 1.0);
  col *= mix(0.86, 1.06, smoothstep(0.0, 0.7, facing));
  col = mix(col, vec3(0.8, 0.92, 1.0), pow(1.0 - facing, 3.0) * 0.6);
  col *= (0.96 + 0.42 * uGaze + 0.03 * sin(uTime * 1.7)) * mix(0.35, 1.0, uMoon);
  col = mix(col, vec3(1.5), clamp(uFlash, 0.0, 1.0) * 0.5);
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

export function createMoonMaterial(): THREE.ShaderMaterial {
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uMoon: { value: 1 },
      uGaze: { value: 0 },
      uFlash: { value: 0 },
      uDissolve: { value: 0 },
      uTime: { value: 0 },
      ...FOG_UNIFORMS(),
    },
    vertexShader: MOON_VERTEX,
    fragmentShader: MOON_FRAGMENT,
  });
  bindState(mat, (u, st) => {
    u.uMoon.value = st.moon;
    u.uGaze.value = st.gaze;
    u.uFlash.value = st.flash;
    u.uDissolve.value = st.dissolve;
    u.uTime.value = st.time;
  });
  return mat;
}

/** Soft round light that always faces the camera; the mesh is a plane of side 2. */
const HALO_VERTEX = /* glsl */ `
varying vec2 vP;
void main() {
  vP = position.xy;
  vec4 c = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
  float s = length(vec3(modelMatrix[0]));
  gl_Position = projectionMatrix * (c + vec4(position.xy * s, 0.0, 0.0));
}
`;

const HALO_FRAGMENT = /* glsl */ `
uniform vec3 uColor;
uniform float uOpacity;
uniform float uPower;
uniform float uTime;
varying vec2 vP;
void main() {
  float r = length(vP);
  if (r > 1.0) discard;
  float f = pow(1.0 - r, 2.0);
  gl_FragColor = vec4(uColor * f * uOpacity * uPower * (1.0 + 0.08 * sin(uTime * 2.1)), 1.0);
}
`;

export function createHaloMaterial(color: number, opacity: number, moon: boolean): THREE.ShaderMaterial {
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(color) },
      uOpacity: { value: opacity },
      uPower: { value: 1 },
      uTime: { value: 0 },
    },
    vertexShader: HALO_VERTEX,
    fragmentShader: HALO_FRAGMENT,
    transparent: true,
    depthWrite: false,
    // Adds light but leaves the canvas alpha alone, so that portraits keep a clear ground.
    blending: THREE.CustomBlending,
    blendSrc: THREE.SrcAlphaFactor,
    blendDst: THREE.OneFactor,
    blendSrcAlpha: THREE.ZeroFactor,
    blendDstAlpha: THREE.OneFactor,
  });
  bindState(mat, (u, st) => {
    const fade = Math.max(0, 1 - st.dissolve * 1.4) * (1 - st.double) * st.seen;
    u.uPower.value = moon ? fade * st.moon * (0.8 + st.gaze * 0.9) : fade * (1 - st.blight * 0.6);
    u.uTime.value = st.time;
  });
  return mat;
}

const MIST_VERTEX = /* glsl */ `
varying vec3 vP;
varying vec2 vUv;
varying float vFacing;
void main() {
  vP = position;
  vUv = uv;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vFacing = abs(dot(normalize(normalMatrix * normal), normalize(-mv.xyz)));
  gl_Position = projectionMatrix * mv;
}
`;

const MIST_FRAGMENT = /* glsl */ `
uniform vec3 uColor;
uniform float uFade;
uniform float uTime;
varying vec3 vP;
varying vec2 vUv;
varying float vFacing;
${NOISE_GLSL}
void main() {
  float n = fbm3(vec3(vP.x * 1.7, vP.y * 1.2 - uTime * 0.22, vP.z * 1.7 + uTime * 0.1));
  float band = smoothstep(0.0, 0.3, vUv.y) * (1.0 - smoothstep(0.35, 1.0, vUv.y));
  float a = band * smoothstep(0.34, 0.72, n) * smoothstep(0.05, 0.6, vFacing) * uFade;
  gl_FragColor = vec4(uColor, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

export function createMistMaterial(calmHex = 0x8fa6c4, sickHex = 0x3a3466): THREE.ShaderMaterial {
  const calm = new THREE.Color(calmHex);
  const sick = new THREE.Color(sickHex);
  const mat = new THREE.ShaderMaterial({
    uniforms: { uColor: { value: calm.clone() }, uFade: { value: 0.6 }, uTime: { value: 0 } },
    vertexShader: MIST_VERTEX,
    fragmentShader: MIST_FRAGMENT,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  bindState(mat, (u, st) => {
    (u.uColor.value as THREE.Color).copy(calm).lerp(sick, Math.max(st.blight, st.double, st.readerInk));
    u.uFade.value = 0.62 * Math.max(0, 1 - st.dissolve * 1.4) * st.seen;
    u.uTime.value = st.time;
  });
  return mat;
}
