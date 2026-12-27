import * as THREE from 'three';

export const NOISE_GLSL = /* glsl */ `
float hash31(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.yzx + 33.33);
  return fract((p.x + p.y) * p.z);
}
float vnoise(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = mix(hash31(i), hash31(i + vec3(1,0,0)), f.x);
  float b = mix(hash31(i + vec3(0,1,0)), hash31(i + vec3(1,1,0)), f.x);
  float c = mix(hash31(i + vec3(0,0,1)), hash31(i + vec3(1,0,1)), f.x);
  float d = mix(hash31(i + vec3(0,1,1)), hash31(i + vec3(1,1,1)), f.x);
  return mix(mix(a, b, f.y), mix(c, d, f.y), f.z);
}
float fbm3(vec3 p) {
  return 0.62 * vnoise(p) + 0.38 * vnoise(p * 2.07 + 7.1);
}
`;

/** Thin bright lines where the ripples overhead gather the light; `p` is a place in the world. */
export const CAUSTIC_GLSL = /* glsl */ `
float caustic(vec3 p, float t) {
  vec2 q = (p.xz + p.y * vec2(0.42, -0.36)) * 1.9;
  float a = sin(q.x * 1.3 + 1.7 * sin(q.y * 0.9 + t * 0.7) + t * 0.5);
  float b = sin(q.y * 1.5 + 1.6 * sin(q.x * 1.1 - t * 0.6) - t * 0.4);
  float line = 1.0 - min(1.0, abs(a + b) * 0.9);
  return line * line * line;
}
`;

/**
 * Lets only the share `seen` of the pixels through. Every part of a body drops the same ones, so nothing inside it
 * shows and nothing has to be sorted.
 */
export const SCREEN_DOOR_GLSL = /* glsl */ `
bool screenDoor(float seen) {
  if (seen > 0.99) return false;
  ivec2 p = ivec2(gl_FragCoord.xy) & 3;
  int x = p.x ^ p.y;
  int v = ((x & 1) << 3) | ((p.y & 1) << 2) | (x & 2) | (p.y >> 1);
  return (float(v) + 0.5) / 16.0 > seen;
}
`;

export const SUN_DIR = new THREE.Vector3(-0.55, 0.78, 0.5).normalize();

/** Per-creature state shared with shared materials through object.userData.creatureState. */
export interface CreatureRenderState {
  time: number;
  blight: number;
  dissolve: number;
  /** 1 = whole, less = a screen door that shows what stands behind. */
  seen: number;
  /** 1 = stands in the dark: only eyes and a faint edge are left. */
  gloom: number;
  flash: number;
  flashColor: THREE.Color;
  outlineColor: THREE.Color;
  viewW: number;
  viewH: number;
  eyeOpen: number;
  smear: number;
  /** Crystal armour brightness for the Cave Warden, 1 = lit. */
  plates: number;
  /** Ember Titan furnace heat 0 (ember) .. 1 (white-hot) and door openness 0..1. */
  heat: number;
  door: number;
  /** Roll cross-fade 0..1 (Warden ball) and crystal shimmer 0..1. */
  roll: number;
  shimmer: number;
  /** Queen of Frostpeak: eyes open 0..1, freed 0..1, crown 0..3, star shine 0..1. */
  queenEyes: number;
  queenFreed: number;
  queenCrown: number;
  queenShine: number;
  /** Hushowl dazed crossed eyes 0..1. */
  crossEye: number;
  /** The Moonthief: moon between the horns, gaze, open mane flowers and flat shadow double, each 0..1. */
  moon: number;
  gaze: number;
  flowers: number;
  double: number;
  /** The Reader: eyes open, book closed, dripping ink, each 0..1, and the lines glowing on the page, 0..4. */
  readerEyes: number;
  readerBook: number;
  readerInk: number;
  readerWords: number;
  /** How far the covers have really closed, whatever closed them. Written by the animation. */
  readerShut: number;
}

export function makeRenderState(): CreatureRenderState {
  return {
    time: 0,
    blight: 0,
    dissolve: 0,
    seen: 1,
    gloom: 0,
    flash: 0,
    flashColor: new THREE.Color(0xffffff),
    outlineColor: new THREE.Color(0x1e1b4b),
    viewW: 1280,
    viewH: 720,
    eyeOpen: 1,
    smear: 0,
    plates: 1,
    heat: 0.5,
    door: 0,
    roll: 0,
    shimmer: 0,
    queenEyes: 0,
    queenFreed: 0,
    queenCrown: 3,
    queenShine: 0,
    crossEye: 0,
    moon: 1,
    gaze: 0,
    flowers: 0,
    double: 0,
    readerEyes: 0,
    readerBook: 0,
    readerInk: 0,
    readerWords: 0,
    readerShut: 0,
  };
}

// Shared lighting uniforms: every creature material references these same objects,
// so setCreatureLighting switches the whole cast at once.
export type CreatureLighting = 'day' | 'cave' | 'ember' | 'frost' | 'forest' | 'archive';

export const LIGHT_UNIFORMS = {
  uSunDir: { value: SUN_DIR.clone() },
  uSunColor: { value: new THREE.Color() },
  uSkyFill: { value: new THREE.Color() },
  uGroundBounce: { value: new THREE.Color() },
  uRimColor: { value: new THREE.Color() },
  uShadeMul: { value: 1 },
  uFillMul: { value: 0.1 },
  uRimMul: { value: 0.45 },
  uFaceMul: { value: 1 },
  uFaceTint: { value: new THREE.Color() },
  uPropMul: { value: 1 },
  uPropTint: { value: new THREE.Color() },
  /** Faint moving light from the water above. */
  uCaustic: { value: 0 },
};

let currentLighting: CreatureLighting = 'day';

export function setCreatureLighting(mode: CreatureLighting): void {
  currentLighting = mode;
  LIGHT_UNIFORMS.uCaustic.value = mode === 'archive' ? 1 : 0;
  if (currentLighting === 'archive') {
    LIGHT_UNIFORMS.uSunDir.value.set(-0.42, 0.84, 0.36).normalize();
    LIGHT_UNIFORMS.uSunColor.value.setHex(0xfff0cf);
    LIGHT_UNIFORMS.uSkyFill.value.setHex(0x6fd8d4);
    LIGHT_UNIFORMS.uGroundBounce.value.setHex(0xffe6bc);
    LIGHT_UNIFORMS.uRimColor.value.setHex(0xf4ffff);
    LIGHT_UNIFORMS.uShadeMul.value = 0.93;
    LIGHT_UNIFORMS.uFillMul.value = 0.24;
    LIGHT_UNIFORMS.uRimMul.value = 0.8;
    LIGHT_UNIFORMS.uFaceMul.value = 1;
    LIGHT_UNIFORMS.uFaceTint.value.setHex(0xfffcf4);
    LIGHT_UNIFORMS.uPropMul.value = 1.02;
    LIGHT_UNIFORMS.uPropTint.value.setHex(0xfffaf0);
  } else if (currentLighting === 'forest') {
    LIGHT_UNIFORMS.uSunDir.value.set(-0.56, 0.76, 0.33).normalize();
    LIGHT_UNIFORMS.uSunColor.value.setHex(0xeef3fa);
    LIGHT_UNIFORMS.uSkyFill.value.setHex(0x9cc4bf);
    LIGHT_UNIFORMS.uGroundBounce.value.setHex(0xf0a860);
    LIGHT_UNIFORMS.uRimColor.value.setHex(0xc4e8ff);
    LIGHT_UNIFORMS.uShadeMul.value = 1;
    LIGHT_UNIFORMS.uFillMul.value = 0.3;
    LIGHT_UNIFORMS.uRimMul.value = 1.3;
    LIGHT_UNIFORMS.uFaceMul.value = 1;
    LIGHT_UNIFORMS.uFaceTint.value.setHex(0xf6f9ff);
    LIGHT_UNIFORMS.uPropMul.value = 1.04;
    LIGHT_UNIFORMS.uPropTint.value.setHex(0xf2f7ff);
  } else if (currentLighting === 'frost') {
    LIGHT_UNIFORMS.uSunDir.value.set(-0.74, 0.52, 0.42).normalize();
    LIGHT_UNIFORMS.uSunColor.value.setHex(0xffd0a4);
    LIGHT_UNIFORMS.uSkyFill.value.setHex(0xaebcff);
    LIGHT_UNIFORMS.uGroundBounce.value.setHex(0x9fa4ec);
    LIGHT_UNIFORMS.uRimColor.value.setHex(0xd4efff);
    LIGHT_UNIFORMS.uShadeMul.value = 0.95;
    LIGHT_UNIFORMS.uFillMul.value = 0.26;
    LIGHT_UNIFORMS.uRimMul.value = 1.1;
    LIGHT_UNIFORMS.uFaceMul.value = 1;
    LIGHT_UNIFORMS.uFaceTint.value.setHex(0xfff6ee);
    LIGHT_UNIFORMS.uPropMul.value = 1.04;
    LIGHT_UNIFORMS.uPropTint.value.setHex(0xf0f6ff);
  } else if (currentLighting === 'cave') {
    LIGHT_UNIFORMS.uSunDir.value.set(-0.42, 0.8, 0.43).normalize();
    LIGHT_UNIFORMS.uSunColor.value.setHex(0xa9c2f2);
    LIGHT_UNIFORMS.uSkyFill.value.setHex(0x46d6cf);
    LIGHT_UNIFORMS.uGroundBounce.value.setHex(0x7b62ff);
    LIGHT_UNIFORMS.uRimColor.value.setHex(0xa6eaff);
    LIGHT_UNIFORMS.uShadeMul.value = 0.92;
    LIGHT_UNIFORMS.uFillMul.value = 0.3;
    LIGHT_UNIFORMS.uRimMul.value = 1.25;
    LIGHT_UNIFORMS.uFaceMul.value = 0.94;
    LIGHT_UNIFORMS.uFaceTint.value.setHex(0xd9f4ff);
    LIGHT_UNIFORMS.uPropMul.value = 1.1;
    LIGHT_UNIFORMS.uPropTint.value.setHex(0xd6f6ff);
  } else if (currentLighting === 'ember') {
    LIGHT_UNIFORMS.uSunDir.value.set(-0.48, 0.8, 0.46).normalize();
    LIGHT_UNIFORMS.uSunColor.value.setHex(0xffc39a);
    LIGHT_UNIFORMS.uSkyFill.value.setHex(0x9a6ee0);
    LIGHT_UNIFORMS.uGroundBounce.value.setHex(0xc47a9e);
    LIGHT_UNIFORMS.uRimColor.value.setHex(0xd2e8ff);
    LIGHT_UNIFORMS.uShadeMul.value = 0.96;
    LIGHT_UNIFORMS.uFillMul.value = 0.3;
    LIGHT_UNIFORMS.uRimMul.value = 1.18;
    LIGHT_UNIFORMS.uFaceMul.value = 1;
    LIGHT_UNIFORMS.uFaceTint.value.setHex(0xfff2e6);
    LIGHT_UNIFORMS.uPropMul.value = 1.06;
    LIGHT_UNIFORMS.uPropTint.value.setHex(0xfff0e4);
  } else {
    LIGHT_UNIFORMS.uSunDir.value.copy(SUN_DIR);
    LIGHT_UNIFORMS.uSunColor.value.setHex(0xffe2b0);
    LIGHT_UNIFORMS.uSkyFill.value.setHex(0xa9b8ff);
    LIGHT_UNIFORMS.uGroundBounce.value.setHex(0xffc9a0);
    LIGHT_UNIFORMS.uRimColor.value.setHex(0xfff0d0);
    LIGHT_UNIFORMS.uShadeMul.value = 1;
    LIGHT_UNIFORMS.uFillMul.value = 0.1;
    LIGHT_UNIFORMS.uRimMul.value = 0.45;
    LIGHT_UNIFORMS.uFaceMul.value = 1;
    LIGHT_UNIFORMS.uFaceTint.value.setHex(0xffffff);
    LIGHT_UNIFORMS.uPropMul.value = 1;
    LIGHT_UNIFORMS.uPropTint.value.setHex(0xffffff);
  }
}

export function getCreatureLighting(): CreatureLighting {
  return currentLighting;
}

setCreatureLighting('day');

export const FOG_UNIFORMS = (): Record<string, THREE.IUniform> => ({
  fogColor: { value: new THREE.Color(0xffd9b8) },
  fogDensity: { value: 0.00025 },
  fogNear: { value: 1 },
  fogFar: { value: 1000 },
});

const gloomGLSL = (keep: number): string =>
  `gl_FragColor.rgb *= mix(vec3(1.0), vec3(${keep.toFixed(3)}, ${(keep * 1.05).toFixed(3)}, ${(keep * 1.5).toFixed(3)}), uGloom);`;

export function bindState(
  material: THREE.ShaderMaterial,
  apply: (u: Record<string, THREE.IUniform>, st: CreatureRenderState) => void,
  /** Share of its light that is left in the dark. */
  keep = 0.07
): void {
  material.uniforms.uGloom = { value: 0 };
  material.fragmentShader = material.fragmentShader
    .replace('void main() {', 'uniform float uGloom;\nvoid main() {')
    .replaceAll('#include <tonemapping_fragment>', `${gloomGLSL(keep)}\n#include <tonemapping_fragment>`);
  material.onBeforeRender = (_renderer, _scene, _camera, _geometry, object) => {
    const st = (object.userData as { creatureState?: CreatureRenderState }).creatureState;
    if (st) {
      apply(material.uniforms as Record<string, THREE.IUniform>, st);
      if (material.uniforms.uSeen) material.uniforms.uSeen.value = st.seen;
      material.uniforms.uGloom.value = st.gloom;
    }
    material.uniformsNeedUpdate = true;
  };
}

// ---------------------------------------------------------------------------
// Combined body + inverted-hull outline (one skinned draw)
// ---------------------------------------------------------------------------

const BODY_VERTEX = /* glsl */ `
#include <common>
#include <skinning_pars_vertex>
#include <fog_pars_vertex>

attribute vec3 aColor;
attribute float aOutline;

uniform float uWidthPx;
uniform vec2 uResolution;

varying vec3 vColor;
varying vec3 vNormalW;
varying vec3 vWorldPos;
varying vec3 vLocalPos;
varying vec3 vBindPos;
varying float vBindY;
varying float vOutline;
#ifdef PAINTED
varying vec2 vSkinUv;
#endif

void main() {
#ifdef PAINTED
  vSkinUv = uv;
#endif
  vec3 transformed = vec3(position);
  vec3 objectNormal = vec3(normal);
  #include <skinbase_vertex>
  #include <skinnormal_vertex>
  #include <skinning_vertex>

  vec4 wp = modelMatrix * vec4(transformed, 1.0);
  vec4 mvPosition = viewMatrix * wp;
#ifdef PAINTED
  // Held back a little, or the shell shows through where fine folds turn edge-on.
  if (aOutline > 0.5) mvPosition.z -= 0.03;
#endif
  vec4 clip = projectionMatrix * mvPosition;
  if (aOutline > 0.5) {
    vec3 nView = normalize(normalMatrix * objectNormal);
    vec2 nClip = (projectionMatrix * vec4(nView, 0.0)).xy;
    float nl = length(nClip);
    vec2 dir = nl > 1e-4 ? nClip / nl : vec2(0.0, 1.0);
#ifdef PAPER
    // Shapes folded away to nothing leave no ink dot.
    dir *= smoothstep(0.02, 0.2, length(skinMatrix[0].xyz));
    // Further back in depth alone, or the widened shell slides over sheets seen at a flat angle.
    vec4 far = projectionMatrix * vec4(mvPosition.xy, mvPosition.z * 1.022, 1.0);
    clip.z = far.z / far.w * clip.w;
#endif
    clip.xy += dir * uWidthPx * 2.0 / uResolution * clip.w;
  }
  gl_Position = clip;
  vWorldPos = wp.xyz;
  vNormalW = normalize(mat3(modelMatrix) * objectNormal);
  vLocalPos = transformed;
  vBindPos = position;
  vBindY = position.y;
  vColor = aColor;
  vOutline = aOutline;
  #include <fog_vertex>
}
`;

const BODY_FRAGMENT = /* glsl */ `
#include <common>
#include <fog_pars_fragment>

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
uniform float uDissolve;
uniform vec3 uDissolveColor;
uniform float uTime;
uniform float uHeight;
uniform float uRoll;
uniform float uCracks;
uniform float uHeat;
uniform float uHeatGlow;
uniform float uQueenDress;
uniform float uQueenFreed;
uniform float uLord;
uniform float uDouble;
uniform float uReader;
uniform float uInk;
uniform float uCaustic;
uniform vec3 uOutlineColor;
uniform vec3 uOutlineGlow;

varying vec3 vColor;
varying vec3 vNormalW;
varying vec3 vWorldPos;
varying vec3 vLocalPos;
varying vec3 vBindPos;
varying float vBindY;
varying float vOutline;
#ifdef PAINTED
uniform sampler2D uSkin;
varying vec2 vSkinUv;
#endif

uniform float uSeen;
${NOISE_GLSL}
${CAUSTIC_GLSL}
${SCREEN_DOOR_GLSL}

void main() {
  if (screenDoor(uSeen)) discard;
  if (uRoll > 0.001) {
    if (uRoll >= 0.999) discard;
    float rn = fbm3(vLocalPos * 3.1 + 4.3);
    if (rn < uRoll * 1.04) discard;
  }
  bool lord = uLord > 0.5;
  if (lord) {
    // The cloak of roots frays into the mist instead of ending in a hem.
    float ragged = fbm3(vBindPos * vec3(4.4, 1.5, 4.4) + vec3(0.0, uTime * 0.16, 0.0));
    if (abs(vBindPos.x) < 1.14 && vBindPos.z < 0.95 && ragged > vBindPos.y * 1.15 + 0.16) discard;
  }
  if (uReader > 0.5) {
    // The hem runs out into ink.
    float ragged = fbm3(vBindPos * vec3(3.6, 1.1, 3.6) + vec3(0.0, uTime * 0.12, 0.0));
    if (ragged > vBindPos.y * mix(1.7, 1.0, uInk) + 0.2) discard;
  }
  float edge = 1.0;
  if (uDissolve > 0.001) {
    float noise = fbm3(vLocalPos * 5.2 + 1.7);
    float threshold = uDissolve * 1.02;
    if (noise < threshold) discard;
    edge = smoothstep(threshold, threshold + 0.07, noise);
  }

  if (vOutline > 0.5) {
    vec3 ocol = mix(uOutlineColor, uOutlineGlow * 2.4, clamp(uDissolve * 3.0, 0.0, 1.0));
    if (uDouble > 0.001) ocol = mix(ocol, vec3(0.78, 0.88, 1.0), uDouble);
    gl_FragColor = vec4(ocol, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    #include <fog_fragment>
    return;
  }

  vec3 N = normalize(vNormalW);
  vec3 V = normalize(cameraPosition - vWorldPos);
  vec3 L = normalize(uSunDir);
#ifdef PAINTED
  vec4 skin = texture2D(uSkin, vSkinUv);
  vec3 base = skin.rgb;
#else
  vec3 base = vColor;
#endif

  // subtle darkening toward the feet
  float foot = smoothstep(0.0, 0.26, vBindY / max(uHeight, 0.001));
  base *= mix(0.78, 1.0, foot);

  if (uQueenDress > 0.5 && uQueenFreed > 0.001) {
    float hem = 1.0 - smoothstep(0.06, 0.2, vBindY / max(uHeight, 0.001));
    vec3 blossom = vec3(1.0, 0.9, 0.93);
    base = mix(base, mix(base, blossom, 0.88), hem * clamp(uQueenFreed, 0.0, 1.0));
  }

  // Dark furnace armour takes a lighter tint so its plates stay readable.
  bool furnace = uHeatGlow > 0.5;
  bool queen = uQueenDress > 0.5;
  float tint = uBlight * (furnace ? 0.3 : queen || lord || uReader > 0.5 ? 0.0 : 1.0);
  float queenBody = 1.0;
  float queenPale = 0.0;

  if (queen) {
    // Head, hair and collar stay pale ice while the gown freezes blue-violet: the fight needs her shape readable.
    float headDist = length(vec3(vBindPos.x / 0.52, (vBindPos.y - 3.64) / 0.56, (vBindPos.z - 0.02) / 0.46));
    float headClear = 1.0 - smoothstep(0.82, 1.02, headDist);
    float hair = smoothstep(-0.1, -0.24, vBindPos.z) * smoothstep(1.95, 2.1, vBindPos.y) * smoothstep(0.5, 0.58, vColor.r) * (1.0 - smoothstep(0.76, 0.86, abs(vBindPos.x)));
    float collar =
      smoothstep(2.8, 2.92, vBindPos.y) * max(smoothstep(-0.08, -0.18, vBindPos.z), smoothstep(0.34, 0.42, abs(vBindPos.x)));
    queenPale = max(max(headClear, hair), collar);
    queenBody = 1.0 - queenPale;

    float lum = dot(base, vec3(0.3, 0.5, 0.2));
    vec3 gown = mix(vec3(0.045, 0.035, 0.26), vec3(0.17, 0.22, 0.7), smoothstep(0.05, 0.62, lum));
    float y = vBindPos.y;
    if (y < 2.2) {
      float lo = y < 0.98 ? 0.42 : y < 1.5 ? 0.98 : 1.5;
      float k = clamp((y - lo) / (y < 1.5 ? 0.54 : 0.7), 0.0, 1.0);
      gown = mix(gown, vec3(0.5, 0.72, 1.0), (1.0 - smoothstep(0.14, 0.3, k)) * 0.85);
      if (y < 1.5) gown *= 1.0 - 0.52 * smoothstep(0.62, 0.95, k);
    }
    base = mix(base, gown, clamp(uBlight, 0.0, 1.0) * queenBody);
    base = mix(base, vec3(0.62, 0.78, 1.0), 0.7 * headClear * smoothstep(0.05, 0.2, vBindPos.z) * (1.0 - smoothstep(3.85, 3.95, y)));

    vec3 hairCol = mix(vec3(0.008, 0.035, 0.24), vec3(0.38, 0.62, 1.0), smoothstep(2.3, 3.9, y));
    hairCol *= 0.84 + 0.16 * smoothstep(-0.5, 0.5, sin(vBindPos.x * 36.0 + sin(y * 3.4) * 1.5));
    base = mix(base, hairCol, hair * (1.0 - 0.7 * clamp(uQueenFreed, 0.0, 1.0)));
  } else {
    // blight: sickly violet desaturation
    float lum = dot(base, vec3(0.3, 0.5, 0.2));
    vec3 sick = mix(vec3(lum), base, 0.4) * vec3(1.12, 0.62, 0.98) + vec3(0.09, 0.0, 0.07);
    base = mix(base, sick, clamp(tint, 0.0, 1.0));
    if (uCracks > 0.5) base = mix(base, mix(vec3(0.06, 0.03, 0.17), base * vec3(0.5, 0.3, 0.62), 0.45), clamp(tint, 0.0, 1.0));
  }

  if (uReader > 0.5) {
    float reach = mix(0.34, 1.45, uInk);
    float drip = vnoise(vec3(vBindPos.x * 5.5, vBindPos.y * 0.55 + uTime * 0.28, vBindPos.z * 5.5));
    float wet = smoothstep(0.0, 0.05, reach * (0.45 + drip) - vBindPos.y);
    // Runs of ink from the edges of the book, from cuffs and hood.
    float run = smoothstep(0.64, 0.7, vnoise(vec3(vBindPos.x * 7.0, vBindPos.y * 0.8 + uTime * 0.3, vBindPos.z * 7.0) + 9.0));
    bool hand = vColor.g > 0.6 && vColor.r < 0.3;
    wet = max(wet, run * uInk * 0.92 * (hand ? 0.0 : 1.0) * (1.0 - smoothstep(3.3, 4.5, vBindPos.y)) * (1.0 - smoothstep(0.1, 0.35, base.r) * step(2.2, vBindPos.y) * step(0.45, base.g)));
    base = mix(base, base * vec3(0.56, 0.56, 0.74), uInk * (hand ? 0.0 : 0.75));
    base = mix(base, vec3(0.012, 0.014, 0.05), wet);
  }

  // guardian blight: glowing violet cracks crawling over the body
  float crackMask = 0.0;
  if (lord) {
    float grey = dot(base, vec3(0.3, 0.5, 0.2));
    vec3 cold = mix(vec3(grey), base, 0.45) * vec3(0.46, 0.44, 0.62);
    base = mix(base, cold, clamp(uBlight, 0.0, 1.0));
    base = mix(base, vec3(0.03, 0.01, 0.06), crackMask * 0.9);
    base = mix(vec3(0.018, 0.016, 0.05), base, smoothstep(0.1, 1.15, vBindPos.y + step(1.14, abs(vBindPos.x)) * 2.0));
  } else if (uCracks > 0.5) {
    float n1 = fbm3(vBindPos * 1.35 + 3.1);
    float ridge = abs(n1 - 0.5) * 2.0;
    float n2 = vnoise(vBindPos * 4.6 + 9.0);
    float fine = abs(n2 - 0.5) * 2.0;
    if (queen) {
      float qridge = abs(fbm3(vBindPos * 1.9 + 3.1) - 0.5) * 2.0;
      float qzone = smoothstep(0.45, 0.6, fbm3(vBindPos * 0.85 + 11.0)) * (1.0 - smoothstep(0.95, 1.45, vBindPos.y));
      crackMask = (1.0 - smoothstep(0.0, 0.035, qridge)) * qzone * smoothstep(0.08, 0.65, uBlight) * queenBody;
      base = mix(base, vec3(0.2, 0.05, 0.45), crackMask * 0.85);
    } else {
      float line = (1.0 - smoothstep(0.0, 0.075, ridge)) + 0.5 * (1.0 - smoothstep(0.0, 0.05, fine));
      if (furnace) line = 0.85 * (1.0 - smoothstep(0.0, 0.034, ridge));
      crackMask = clamp(line, 0.0, 1.0) * smoothstep(0.06, 0.7, uBlight);
      base = mix(base, vec3(0.035, 0.01, 0.075), crackMask * 0.9);
    }
  }

  float d = dot(N, L);
  float t1 = smoothstep(-0.2, -0.02, d);
  float t2 = smoothstep(0.2, 0.32, d);
  float t3 = smoothstep(0.6, 0.72, d);

  vec3 cShadow = base * vec3(0.55, 0.45, 0.78) * uShadeMul;
  vec3 cMid = base * vec3(0.86, 0.79, 0.94) * uShadeMul;
  vec3 sun = uSunColor;
#ifdef PAINTED
  // The skin carries its own colours; full sunlight would yellow the whites.
  sun = mix(sun, vec3(dot(sun, vec3(0.3, 0.59, 0.11))), 0.7);
#endif
  vec3 cLit = base * sun * 1.0;
  vec3 cHi = base * sun * 1.09 + vec3(0.01, 0.005, 0.0);

  vec3 col = mix(cShadow, cMid, t1);
  col = mix(col, cLit, t2);
  col = mix(col, cHi, t3);

  vec3 fill = mix(uGroundBounce, uSkyFill, clamp(0.5 + 0.5 * N.y, 0.0, 1.0));
  col += base * fill * uFillMul;

  if (uCaustic > 0.001) col += base * uSunColor * caustic(vWorldPos, uTime) * smoothstep(0.0, 0.7, N.y) * 0.3 * uCaustic;

  float fres = pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 2.6);
  float sunSide = smoothstep(-0.25, 0.55, dot(N, normalize(L + vec3(0.0, 0.25, 0.0))));
  float rim = fres * (0.2 + 0.55 * sunSide) * uRimMul;
#ifdef PAINTED
  // Ink stays dark at the edges.
  rim *= mix(0.15, 1.0, smoothstep(0.008, 0.04, dot(skin.rgb, vec3(0.3, 0.59, 0.11))));
#endif
  col += uRimColor * rim;

  if (queen) {
    float qpulse = 0.82 + 0.18 * sin(uTime * 3.0 + vBindPos.y * 4.5 + vBindPos.z * 3.0);
    col += vec3(0.55, 0.22, 1.0) * crackMask * 0.7 * qpulse;
    float cool = 1.0 - clamp(uQueenFreed, 0.0, 1.0);
    col *= mix(vec3(1.0), vec3(0.82, 0.94, 1.12), cool * mix(0.55, 1.0, queenPale));
    col += vec3(0.16, 0.48, 0.95) * pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 2.4) * queenPale * cool * 0.45 * smoothstep(2.5, 3.5, vBindPos.y);
  } else {
    col += vec3(1.0, 0.2, 0.62) * tint * fres * 0.55;
    col += vec3(0.5, 0.1, 0.42) * tint * (0.12 + 0.08 * sin(uTime * 3.2 + vWorldPos.y * 3.0)) * (0.45 + fres);
    col += (furnace ? vec3(0.62, 0.14, 0.95) : vec3(1.0, 0.16, 0.72)) * crackMask * (1.5 + 0.4 * sin(uTime * 3.4 + vBindPos.y * 4.0 + vBindPos.z * 3.0));
  }

#ifdef PAINTED
  // Lava and lit gold ignore the shade.
  col = mix(col, skin.rgb * (1.3 + 0.14 * sin(uTime * 2.6 + vBindPos.y * 5.0)), skin.a);
#endif

  if (uHeatGlow > 0.5) {
    float er = vColor.r / max(vColor.g, 0.001);
    float emberMask =
      smoothstep(3.8, 5.0, er) * smoothstep(0.08, 0.22, vColor.r) * (1.0 - smoothstep(0.55, 0.85, vColor.b));
    vec3 lowHot = mix(vec3(0.68, 0.2, 0.03), vec3(0.68, 0.12, 0.018), clamp(uBlight, 0.0, 1.0));
    vec3 hcol = mix(lowHot, vec3(1.0, 0.94, 0.8), smoothstep(0.58, 0.98, uHeat));
    float hbright = mix(0.62, 1.9, uHeat);
    float hpulse = 0.92 + 0.08 * sin(uTime * 3.2 + vBindPos.y * 2.4);
    col = mix(col, hcol * hbright * hpulse, emberMask);
  }

  if (uReader > 0.5 && vColor.g > 0.6 && vColor.r < 0.3) {
    // Hands of light: brightest at their edges, as if one could see into them.
    float inward = pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 1.5);
    vec3 sea = mix(vec3(0.07, 0.42, 0.42), vec3(0.5, 1.0, 0.86), 0.3 + 0.7 * inward);
    col = mix(col, sea * (1.0 + 0.08 * sin(uTime * 1.7 + vBindPos.y * 5.0)), 0.78);
  }

  if (uDissolve > 0.001) {
    float e = 1.0 - edge;
    col += uDissolveColor * e * 3.2;
  }

  if (uDouble > 0.001) {
    float brim = smoothstep(0.55, 0.92, 1.0 - clamp(dot(N, V), 0.0, 1.0));
    col = mix(col, mix(vec3(0.022, 0.022, 0.07), vec3(0.5, 0.62, 0.85), brim * 0.8), uDouble);
  }

  col = mix(col, uFlashColor * 1.5 + base * 0.35, clamp(uFlash, 0.0, 1.0));
  float luma = dot(col, vec3(0.299, 0.587, 0.114));
  col = max(mix(vec3(luma), col, 1.14), 0.0);

  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}
`;

export interface BodyMaterialOpts {
  height: number;
  cracks?: boolean;
  cracksColor?: number;
  heatGlow?: boolean;
  queen?: boolean;
  lord?: boolean;
  reader?: boolean;
  /** Built of thin flat sheets. */
  paper?: boolean;
  /** Painted skin: colour, with glow in alpha. */
  skin?: THREE.Texture;
  outlinePx?: number;
}

export function createBodyMaterial(opts: BodyMaterialOpts): THREE.ShaderMaterial {
  const uniforms: Record<string, THREE.IUniform> = {
    uSunDir: LIGHT_UNIFORMS.uSunDir,
    uSunColor: LIGHT_UNIFORMS.uSunColor,
    uSkyFill: LIGHT_UNIFORMS.uSkyFill,
    uGroundBounce: LIGHT_UNIFORMS.uGroundBounce,
    uRimColor: LIGHT_UNIFORMS.uRimColor,
    uShadeMul: LIGHT_UNIFORMS.uShadeMul,
    uFillMul: LIGHT_UNIFORMS.uFillMul,
    uRimMul: LIGHT_UNIFORMS.uRimMul,
    uFlashColor: { value: new THREE.Color(0xffffff) },
    uFlash: { value: 0 },
    uBlight: { value: 0 },
    uSeen: { value: 1 },
    uDissolve: { value: 0 },
    uDissolveColor: { value: new THREE.Color(0xc9a6ff) },
    uTime: { value: 0 },
    uHeight: { value: opts.height },
    uCracks: { value: opts.cracks ? 1 : 0 },
    uHeat: { value: 0.5 },
    uHeatGlow: { value: opts.heatGlow ? 1 : 0 },
    uOutlineColor: { value: new THREE.Color(0x1e1b4b) },
    uOutlineGlow: { value: new THREE.Color(0xc9a6ff) },
    uQueenDress: { value: opts.queen ? 1 : 0 },
    uQueenFreed: { value: 0 },
    uLord: { value: opts.lord ? 1 : 0 },
    uDouble: { value: 0 },
    uReader: { value: opts.reader ? 1 : 0 },
    uInk: { value: 0 },
    uCaustic: LIGHT_UNIFORMS.uCaustic,
    uRoll: { value: 0 },
    uWidthPx: { value: opts.outlinePx ?? 2.5 },
    uResolution: { value: new THREE.Vector2(1280, 720) },
    uSkin: { value: opts.skin ?? null },
    ...FOG_UNIFORMS(),
  };
  const mat = new THREE.ShaderMaterial({
    uniforms,
    defines: opts.skin ? (opts.paper ? { PAINTED: 1, PAPER: 1 } : { PAINTED: 1 }) : {},
    vertexShader: BODY_VERTEX,
    fragmentShader: BODY_FRAGMENT,
    fog: true,
    lights: false,
  });
  bindState(mat, (u, st) => {
    u.uFlash.value = st.flash;
    (u.uFlashColor.value as THREE.Color).copy(st.flashColor);
    u.uBlight.value = st.blight;
    u.uDissolve.value = st.dissolve;
    u.uRoll.value = st.roll;
    u.uTime.value = st.time;
    u.uHeat.value = st.heat;
    u.uQueenFreed.value = st.queenFreed;
    u.uDouble.value = st.double;
    u.uInk.value = st.readerInk;
    (u.uOutlineColor.value as THREE.Color).copy(st.outlineColor);
    (u.uResolution.value as THREE.Vector2).set(Math.max(1, st.viewW), Math.max(1, st.viewH));
  });
  return mat;
}

// ---------------------------------------------------------------------------
// Face: eyes (domed, canvas texture) + nose / mouth / brows merged in one draw
// ---------------------------------------------------------------------------

export interface EyePalette {
  sclera: number;
  irisDark: number;
  irisMid: number;
  irisLight: number;
  pupil: number;
  rim: number;
  highlight: number;
  lid?: number;
}

function hexCss(n: number): string {
  return '#' + n.toString(16).padStart(6, '0');
}

export function createEyeTexture(palette: EyePalette, heavyLid = false): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = hexCss(palette.rim);
  ctx.fillRect(0, 0, size, size);

  // sclera
  ctx.beginPath();
  ctx.ellipse(128, 128, 114, 122, 0, 0, Math.PI * 2);
  ctx.fillStyle = hexCss(palette.sclera);
  ctx.fill();

  // iris gradient: dark at top, bright at bottom
  const grad = ctx.createLinearGradient(0, 32, 0, 224);
  grad.addColorStop(0, hexCss(palette.irisDark));
  grad.addColorStop(0.42, hexCss(palette.irisMid));
  grad.addColorStop(0.8, hexCss(palette.irisLight));
  grad.addColorStop(1, hexCss(palette.irisLight));
  ctx.beginPath();
  ctx.ellipse(128, 132, 92, 100, 0, 0, Math.PI * 2);
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.lineWidth = 14;
  ctx.strokeStyle = hexCss(palette.irisDark);
  ctx.stroke();
  // lower iris glow crescent
  ctx.beginPath();
  ctx.ellipse(128, 156, 64, 64, 0, 0.15 * Math.PI, 0.85 * Math.PI);
  ctx.lineWidth = 12;
  ctx.strokeStyle = hexCss(palette.irisLight);
  ctx.globalAlpha = 0.9;
  ctx.stroke();
  ctx.globalAlpha = 1;

  // large pupil (slightly slit for a calm stag)
  ctx.beginPath();
  if (heavyLid) ctx.ellipse(128, 132, 34, 56, 0, 0, Math.PI * 2);
  else ctx.ellipse(128, 130, 42, 54, 0, 0, Math.PI * 2);
  ctx.fillStyle = hexCss(palette.pupil);
  ctx.fill();

  // highlights: one big upper-left, one small lower-right
  ctx.beginPath();
  ctx.ellipse(92, 84, heavyLid ? 20 : 28, heavyLid ? 24 : 32, -0.35, 0, Math.PI * 2);
  ctx.fillStyle = hexCss(palette.highlight);
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(166, 172, 11, 11, 0, 0, Math.PI * 2);
  ctx.globalAlpha = 0.9;
  ctx.fill();
  ctx.globalAlpha = 1;

  // thick upper eyelid rim
  ctx.beginPath();
  ctx.ellipse(128, 128, 114, 122, 0, Math.PI * 1.02, Math.PI * 1.98);
  ctx.lineWidth = 26;
  ctx.strokeStyle = hexCss(palette.rim);
  ctx.stroke();

  if (heavyLid) {
    const lidCol = palette.lid ?? palette.rim;
    ctx.save();
    ctx.beginPath();
    ctx.ellipse(128, 128, 114, 122, 0, 0, Math.PI * 2);
    ctx.clip();
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(256, 0);
    ctx.lineTo(256, 92);
    ctx.quadraticCurveTo(128, 60, 0, 92);
    ctx.closePath();
    ctx.fillStyle = hexCss(lidCol);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(0, 92);
    ctx.quadraticCurveTo(128, 60, 256, 92);
    ctx.lineWidth = 10;
    ctx.strokeStyle = hexCss(palette.rim);
    ctx.stroke();
    ctx.restore();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

const FACE_VERTEX = /* glsl */ `
#include <common>
#include <skinning_pars_vertex>
#include <fog_pars_vertex>
attribute vec3 aColor;
attribute float aEye;
attribute vec3 aEyeC;
uniform float uEyeOpen;
uniform float uQueenFace;
varying float vShut;
varying vec2 vUv;
varying vec3 vColor;
varying float vEye;
varying float vEyeSide;
varying vec3 vLocal;
void main() {
  vec3 p = position;
  float shutAll = 1.0 - smoothstep(0.04, 0.2, uEyeOpen);
  vShut = aEye > 1.5 ? shutAll : 0.0;
  if (aEye > 0.5 && aEye < 1.5) {
    float shut = shutAll;
    float across = uv.x * 2.0 - 1.0;
#ifndef DRAWN_EYES
    p.y = aEyeC.y + (p.y - aEyeC.y) * max(uEyeOpen, 0.12 * shut);
    p.y -= shut * (0.045 * (1.0 - across * across) - 0.012);
#endif
    if (uQueenFace > 0.5) {
      p = mix(p, aEyeC, shut);
    }
    vShut = shut;
  }
  vec3 transformed = p;
  #include <skinbase_vertex>
  #include <skinning_vertex>
  vUv = uv;
  vColor = aColor;
  vEye = aEye;
  vEyeSide = aEye > 0.5 ? (aEyeC.x >= 0.0 ? 1.0 : -1.0) : 0.0;
  vLocal = transformed;
  vec4 mvPosition = modelViewMatrix * vec4(transformed, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}
`;

const FACE_FRAGMENT = /* glsl */ `
#include <common>
#include <fog_pars_fragment>
uniform sampler2D uMap;
#ifdef DRAWN_EYES
uniform float uEyeOpen;
#endif
uniform float uBlight;
uniform float uFlash;
uniform float uDissolve;
uniform float uTime;
uniform float uGlow;
uniform float uRoll;
uniform float uHeat;
uniform float uHeatGlow;
uniform float uCrossEye;
uniform float uQueenFace;
uniform vec3 uLidColor;
uniform float uFaceMul;
uniform vec3 uFaceTint;
uniform vec3 uFlashColor;
uniform vec3 uBlightA;
uniform vec3 uBlightB;
uniform float uDouble;
varying float vShut;
varying vec2 vUv;
varying vec3 vColor;
varying float vEye;
varying float vEyeSide;
varying vec3 vLocal;
uniform float uSeen;
${NOISE_GLSL}
${SCREEN_DOOR_GLSL}
void main() {
  if (screenDoor(uSeen)) discard;
  if (uRoll > 0.001) {
    if (uRoll >= 0.999) discard;
    float rn = fbm3(vLocal * 3.1 + 4.3);
    if (rn < uRoll * 1.04) discard;
  }
  if (uDissolve > 0.001) {
    float n = fbm3(vLocal * 5.2 + 1.7);
    if (n < uDissolve * 1.02) discard;
  }
  vec3 col;
  if (vEye > 0.5 && vEye < 1.5) {
    vec2 euv = vUv;
    if (uCrossEye > 0.001) euv.x += vEyeSide * uCrossEye * 0.26;
#ifdef DRAWN_EYES
    // The sheet stays on the skin and the drawing on it closes, down to a curved line.
    float across = fract(vUv.x * 2.0) * 2.0 - 1.0;
    euv.y = 0.5 + (vUv.y - 0.5 + vShut * 0.2 * (1.0 - across * across)) / max(uEyeOpen, 0.16);
    if (abs(euv.y - 0.5) > 0.5) discard;
#endif
    vec4 tex = texture2D(uMap, euv);
#ifdef DRAWN_EYES
    if (tex.a < 0.5) discard;
#endif
    col = tex.rgb;
    col += col * uGlow * (0.65 + 0.35 * sin(uTime * 2.2));
    if (uQueenFace < 0.5) {
      float lum = dot(col, vec3(0.3, 0.5, 0.2));
      vec3 bl = mix(uBlightA, uBlightB, smoothstep(0.25, 0.8, lum));
      col = mix(col, bl * (0.95 + 0.18 * sin(uTime * 4.0)), clamp(uBlight, 0.0, 1.0));
    }
    col = mix(col, vec3(0.03, 0.02, 0.06), vShut);
    if (uHeatGlow > 0.5) {
      float h = clamp(uHeat, 0.0, 1.0);
      vec3 eyeHot = mix(vec3(1.0, 0.36, 0.05), vec3(1.0, 0.93, 0.78), smoothstep(0.55, 0.98, h));
      col = mix(col, eyeHot * mix(0.85, 1.55, h), 0.14 + 0.3 * h);
    }
  } else if (vEye > 1.5) {
    col = mix(uLidColor, vColor, vShut);
  } else {
    col = vColor;
    if (uQueenFace < 0.5) {
      col = mix(col, col * vec3(0.72, 0.52, 1.0) + vec3(0.09, 0.03, 0.22), clamp(uBlight * 0.75, 0.0, 1.0));
    }
  }
  col *= uFaceMul * uFaceTint;
  if (uDouble > 0.001) col = mix(col, vEye > 0.5 ? vec3(0.62, 0.76, 1.0) : vec3(0.022, 0.022, 0.07), uDouble);
  col = mix(col, uFlashColor * 1.4 + col * 0.3, clamp(uFlash, 0.0, 1.0));
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}
`;

export interface FaceMaterialOpts {
  palette: EyePalette;
  heavyLid?: boolean;
  glow?: number;
  blightA?: [number, number, number];
  blightB?: [number, number, number];
  heatGlow?: boolean;
  queen?: boolean;
  lidColor?: number;
  /** Both eyes drawn on one cut-out sheet, in place of the round eye. */
  drawn?: THREE.CanvasTexture;
  /** A round eye painted by the caller. */
  iris?: THREE.CanvasTexture;
  /** The eyes burn brighter with the gaze. */
  gaze?: boolean;
}

export function createFaceMaterial(opts: FaceMaterialOpts): {
  material: THREE.ShaderMaterial;
  texture: THREE.CanvasTexture;
} {
  const texture = opts.drawn ?? opts.iris ?? createEyeTexture(opts.palette, opts.heavyLid ?? false);
  const blightA = opts.blightA ?? [0.36, 0.12, 0.78];
  const blightB = opts.blightB ?? [0.92, 0.62, 1.0];
  const uniforms: Record<string, THREE.IUniform> = {
    uMap: { value: texture },
    uBlight: { value: 0 },
    uFlash: { value: 0 },
    uSeen: { value: 1 },
    uDissolve: { value: 0 },
    uTime: { value: 0 },
    uRoll: { value: 0 },
    uGlow: { value: opts.glow ?? 0 },
    uHeat: { value: 0.5 },
    uHeatGlow: { value: opts.heatGlow ? 1 : 0 },
    uCrossEye: { value: 0 },
    uEyeOpen: { value: 1 },
    uDouble: { value: 0 },
    uQueenFace: { value: opts.queen ? 1 : 0 },
    uLidColor: { value: new THREE.Color(opts.lidColor ?? 0xa9d8fb) },
    uFaceMul: LIGHT_UNIFORMS.uFaceMul,
    uFaceTint: LIGHT_UNIFORMS.uFaceTint,
    uFlashColor: { value: new THREE.Color(0xffffff) },
    uBlightA: { value: new THREE.Color().setRGB(blightA[0], blightA[1], blightA[2]) },
    uBlightB: { value: new THREE.Color().setRGB(blightB[0], blightB[1], blightB[2]) },
    ...FOG_UNIFORMS(),
  };
  const mat = new THREE.ShaderMaterial({
    uniforms,
    defines: opts.drawn ? { DRAWN_EYES: 1 } : {},
    vertexShader: FACE_VERTEX,
    fragmentShader: FACE_FRAGMENT,
    fog: true,
  });
  bindState(
    mat,
    (u, st) => {
      u.uBlight.value = st.blight;
      u.uFlash.value = st.flash;
      (u.uFlashColor.value as THREE.Color).copy(st.flashColor);
      u.uDissolve.value = st.dissolve;
      u.uRoll.value = st.roll;
      u.uTime.value = st.time;
      u.uEyeOpen.value = st.eyeOpen;
      u.uHeat.value = st.heat;
      u.uCrossEye.value = opts.drawn ? 0 : st.crossEye;
      u.uDouble.value = st.double;
      if (opts.gaze) u.uGlow.value = (opts.glow ?? 0) + st.gaze * 1.1;
    },
    0.6
  );
  return { material: mat, texture };
}

// ---------------------------------------------------------------------------
// Prop / extra materials
// ---------------------------------------------------------------------------

const PROP_VERTEX = /* glsl */ `
#include <common>
#include <fog_pars_vertex>
attribute vec3 aColor;
varying vec3 vColor;
varying vec3 vLocal;
void main() {
  vColor = aColor;
  vLocal = position;
  vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}
`;

const PROP_FRAGMENT = /* glsl */ `
#include <common>
#include <fog_pars_fragment>
uniform float uEmissive;
uniform float uPulse;
uniform float uFlash;
uniform float uBlight;
uniform float uDissolve;
uniform float uTime;
uniform float uPropMul;
uniform vec3 uPropTint;
uniform vec3 uFlashColor;
varying vec3 vColor;
varying vec3 vLocal;
${NOISE_GLSL}
void main() {
  if (uDissolve > 0.001) {
    float n = fbm3(vLocal * 5.2 + 1.7);
    if (n < uDissolve * 1.02) discard;
  }
  float pulse = 1.0 + uPulse * sin(uTime * 3.1 + vLocal.y * 4.0);
  vec3 col = vColor * uEmissive * pulse * uPropMul * uPropTint;
  col = mix(col, col * vec3(0.72, 0.52, 1.0) + vec3(0.06, 0.02, 0.18), clamp(uBlight * 0.55, 0.0, 1.0));
  col = mix(col, uFlashColor * 1.4 + col * 0.3, clamp(uFlash, 0.0, 1.0));
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}
`;

export interface PropMaterialOpts {
  emissive?: number;
  pulse?: number;
}

export function createPropMaterial(opts: PropMaterialOpts = {}): THREE.ShaderMaterial {
  const uniforms: Record<string, THREE.IUniform> = {
    uEmissive: { value: opts.emissive ?? 1 },
    uPulse: { value: opts.pulse ?? 0 },
    uFlash: { value: 0 },
    uBlight: { value: 0 },
    uDissolve: { value: 0 },
    uTime: { value: 0 },
    uFlashColor: { value: new THREE.Color(0xffffff) },
    uPropMul: LIGHT_UNIFORMS.uPropMul,
    uPropTint: LIGHT_UNIFORMS.uPropTint,
    ...FOG_UNIFORMS(),
  };
  const mat = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: PROP_VERTEX,
    fragmentShader: PROP_FRAGMENT,
    fog: true,
  });
  bindState(mat, (u, st) => {
    u.uFlash.value = st.flash;
    (u.uFlashColor.value as THREE.Color).copy(st.flashColor);
    u.uBlight.value = st.blight;
    u.uDissolve.value = st.dissolve;
    u.uTime.value = st.time;
  });
  return mat;
}

const GLOW_VERTEX = PROP_VERTEX;
const GLOW_FRAGMENT = /* glsl */ `
#include <common>
uniform vec3 uColor;
uniform float uOpacity;
uniform float uPulse;
uniform float uDissolve;
uniform float uTime;
uniform float uPropMul;
uniform vec3 uPropTint;
varying vec3 vColor;
void main() {
  float pulse = 1.0 + uPulse * sin(uTime * 2.4);
  float fade = 1.0 - clamp(uDissolve * 1.4, 0.0, 1.0);
  gl_FragColor = vec4(vColor * uColor * 1.5 * pulse * uPropMul * uPropTint, uOpacity * fade * pulse);
}
`;

export interface GlowMaterialOpts {
  color: number;
  baseOpacity: number;
  pulse?: number;
  blending?: THREE.Blending;
}

export function createGlowMaterial(opts: GlowMaterialOpts): THREE.ShaderMaterial {
  const uniforms: Record<string, THREE.IUniform> = {
    uColor: { value: new THREE.Color(opts.color) },
    uOpacity: { value: opts.baseOpacity },
    uPulse: { value: opts.pulse ?? 0.18 },
    uDissolve: { value: 0 },
    uTime: { value: 0 },
    uPropMul: LIGHT_UNIFORMS.uPropMul,
    uPropTint: LIGHT_UNIFORMS.uPropTint,
  };
  const mat = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: GLOW_VERTEX,
    fragmentShader: GLOW_FRAGMENT,
    transparent: true,
    depthWrite: false,
    blending: opts.blending ?? THREE.AdditiveBlending,
    fog: false,
  });
  bindState(mat, (u, st) => {
    u.uDissolve.value = st.dissolve;
    u.uTime.value = st.time;
  });
  return mat;
}

const SKIN_PROP_VERTEX = /* glsl */ `
#include <common>
#include <skinning_pars_vertex>
#include <fog_pars_vertex>
attribute vec3 aColor;
attribute vec3 aBase;
uniform float uGrow;
varying vec3 vColor;
varying vec3 vLocal;
void main() {
  vec3 transformed = mix(aBase, position, uGrow);
  #include <skinbase_vertex>
  #include <skinning_vertex>
  vColor = aColor;
  vLocal = position;
  vec4 mvPosition = modelViewMatrix * vec4(transformed, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}
`;

const SKIN_PROP_FRAGMENT = /* glsl */ `
#include <common>
#include <fog_pars_fragment>
uniform float uEmissive;
uniform float uPulse;
uniform float uFlash;
uniform float uBlight;
uniform float uDissolve;
uniform float uTime;
uniform float uPropMul;
uniform vec3 uPropTint;
uniform float uPlates;
uniform float uRoll;
uniform vec3 uFlashColor;
varying vec3 vColor;
varying vec3 vLocal;
${NOISE_GLSL}
void main() {
  if (uRoll > 0.001) {
    if (uRoll >= 0.999) discard;
    float rn = fbm3(vLocal * 3.1 + 4.3);
    if (rn < uRoll * 1.04) discard;
  }
  if (uDissolve > 0.001) {
    float n = fbm3(vLocal * 5.2 + 1.7);
    if (n < uDissolve * 1.02) discard;
  }
  float pulse = 1.0 + uPulse * sin(uTime * 3.2 + vLocal.y * 2.2 + vLocal.x * 1.4);
  vec3 col = vColor * uEmissive * pulse * uPropMul * uPropTint;
  col = mix(col * vec3(0.3, 0.36, 0.52), col, clamp(uPlates, 0.0, 1.0));
  col = mix(col, col * vec3(0.72, 0.52, 1.0) + vec3(0.06, 0.02, 0.18), clamp(uBlight * 0.55, 0.0, 1.0));
  col = mix(col, uFlashColor * 1.5 + col * 0.3, clamp(uFlash, 0.0, 1.0));
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}
`;

export interface SkinPropMaterialOpts {
  emissive?: number;
  pulse?: number;
  growByBlight?: boolean;
  plates?: boolean;
}

export function createSkinnedPropMaterial(opts: SkinPropMaterialOpts = {}): THREE.ShaderMaterial {
  const uniforms: Record<string, THREE.IUniform> = {
    uEmissive: { value: opts.emissive ?? 1 },
    uPulse: { value: opts.pulse ?? 0 },
    uGrow: { value: 1 },
    uFlash: { value: 0 },
    uBlight: { value: 0 },
    uDissolve: { value: 0 },
    uTime: { value: 0 },
    uPropMul: LIGHT_UNIFORMS.uPropMul,
    uPropTint: LIGHT_UNIFORMS.uPropTint,
    uPlates: { value: 1 },
    uRoll: { value: 0 },
    uFlashColor: { value: new THREE.Color(0xffffff) },
    ...FOG_UNIFORMS(),
  };
  const mat = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: SKIN_PROP_VERTEX,
    fragmentShader: SKIN_PROP_FRAGMENT,
    fog: true,
  });
  bindState(mat, (u, st) => {
    u.uFlash.value = st.flash;
    (u.uFlashColor.value as THREE.Color).copy(st.flashColor);
    u.uBlight.value = st.blight;
    u.uDissolve.value = st.dissolve;
    u.uTime.value = st.time;
    u.uRoll.value = st.roll;
    if (opts.plates) u.uPlates.value = st.plates;
    if (opts.growByBlight) u.uGrow.value = clamp01Local(st.blight * 1.15);
  });
  return mat;
}

function clamp01Local(x: number): number {
  return x < 0 ? 0 : x > 1 ? 1 : x;
}

// ---------------------------------------------------------------------------
// Flame
// ---------------------------------------------------------------------------

const FLAME_VERTEX = /* glsl */ `
#include <common>
#include <fog_pars_vertex>
attribute vec3 aColor;
uniform float uTime;
varying vec3 vColor;
varying vec3 vLocal;
void main() {
  vec3 p = position;
  float h = clamp(p.y, 0.0, 1.6);
  float sway = sin(uTime * 7.2 + p.y * 4.0 + p.x * 5.0);
  float sway2 = cos(uTime * 5.6 + p.y * 3.0 + p.z * 4.5);
  p.x += sway * 0.27 * h * h;
  p.z += sway2 * 0.17 * h * h;
  p.y *= 1.0 + 0.08 * sin(uTime * 9.5 + p.x * 5.4);
  p.x *= 1.0 + 0.08 * sin(uTime * 11.0 + p.y * 6.0);
  vColor = aColor;
  vLocal = position;
  vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}
`;

const FLAME_FRAGMENT = /* glsl */ `
#include <common>
#include <fog_pars_fragment>
uniform float uTime;
uniform float uFlash;
uniform float uDissolve;
uniform float uPropMul;
uniform vec3 uPropTint;
uniform vec3 uFlashColor;
varying vec3 vColor;
varying vec3 vLocal;
${NOISE_GLSL}
void main() {
  if (uDissolve > 0.001) {
    float n = fbm3(vLocal * 5.2 + 1.7);
    if (n < uDissolve * 1.02) discard;
  }
  float flick = 1.08 + 0.16 * sin(uTime * 12.0 + vLocal.y * 7.0) + 0.06 * sin(uTime * 23.0 + vLocal.x * 9.0);
  vec3 col = vColor * 1.2 * flick * uPropMul * uPropTint;
  col = mix(col, uFlashColor * 1.4 + col * 0.3, clamp(uFlash, 0.0, 1.0));
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}
`;

export function createFlameMaterial(): THREE.ShaderMaterial {
  const uniforms: Record<string, THREE.IUniform> = {
    uTime: { value: 0 },
    uFlash: { value: 0 },
    uFlashColor: { value: new THREE.Color(0xffffff) },
    uDissolve: { value: 0 },
    uPropMul: LIGHT_UNIFORMS.uPropMul,
    uPropTint: LIGHT_UNIFORMS.uPropTint,
    ...FOG_UNIFORMS(),
  };
  const mat = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: FLAME_VERTEX,
    fragmentShader: FLAME_FRAGMENT,
    fog: true,
  });
  bindState(mat, (u, st) => {
    u.uTime.value = st.time;
    u.uFlash.value = st.flash;
    (u.uFlashColor.value as THREE.Color).copy(st.flashColor);
    u.uDissolve.value = st.dissolve;
  });
  return mat;
}

const DRAWN_FLAME_VERTEX = /* glsl */ `
#include <common>
#include <fog_pars_vertex>
uniform float uTime;
varying vec3 vLocal;
varying vec3 vN;
varying vec3 vToEye;
void main() {
  vec3 p = position;
  float h = max(p.y, 0.0);
  p.x += (sin(uTime * 6.4 - p.y * 11.0 + p.z * 3.0) * 0.075 + sin(uTime * 3.1 - p.y * 5.0) * 0.05) * h;
  p.z += cos(uTime * 5.6 - p.y * 10.0 + p.x * 3.0) * 0.07 * h;
  p.y += sin(uTime * 8.3 + p.x * 9.0 + p.z * 7.0) * 0.045 * h;
  vLocal = position;
  vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
  vN = normalMatrix * normal;
  vToEye = isOrthographic ? vec3(0.0, 0.0, 1.0) : -mvPosition.xyz;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}
`;

const DRAWN_FLAME_FRAGMENT = /* glsl */ `
#include <common>
#include <fog_pars_fragment>
uniform float uTime;
uniform float uFlash;
uniform float uDissolve;
uniform float uPropMul;
uniform vec3 uPropTint;
uniform vec3 uFlashColor;
varying vec3 vLocal;
varying vec3 vN;
varying vec3 vToEye;
${NOISE_GLSL}
float band(float at, float x) {
  float w = max(fwidth(x), 0.004);
  return smoothstep(at - w, at + w, x);
}
void main() {
  if (uDissolve > 0.001 && fbm3(vLocal * 5.2 + 1.7) < uDissolve * 1.02) discard;
  // Nested tongues, as a cartoon draws them: from the silhouette inwards, narrowing with height.
  float facing = clamp(dot(normalize(vN), normalize(vToEye)), 0.0, 1.0);
  float lick = fbm3(vec3(vLocal.xz * 7.0, vLocal.y * 4.5 - uTime * 1.5)) - 0.5;
  float heat = facing + lick * 0.3 - max(vLocal.y - 0.06, 0.0) * 0.95;
  vec3 col = vec3(0.72, 0.03, 0.004);
  col = mix(col, vec3(1.0, 0.13, 0.004), band(0.24, heat));
  col = mix(col, vec3(1.0, 0.3, 0.004), band(0.56, heat));
  col = mix(col, vec3(1.0, 0.52, 0.01), band(0.82, heat));
  col = mix(col, vec3(1.0, 0.8, 0.12), band(1.04, heat));
  col *= 1.12 * uPropMul * uPropTint;
  col = mix(col, uFlashColor * 1.4 + col * 0.3, clamp(uFlash, 0.0, 1.0));
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}
`;

export function createDrawnFlameMaterial(): THREE.ShaderMaterial {
  const mat = createFlameMaterial();
  mat.vertexShader = DRAWN_FLAME_VERTEX;
  mat.fragmentShader = DRAWN_FLAME_FRAGMENT;
  return mat;
}

// ---------------------------------------------------------------------------
// Smears (claw / bite)
// ---------------------------------------------------------------------------

const SMEAR_VERTEX = /* glsl */ `
#include <common>
attribute vec3 aColor;
varying vec3 vColor;
void main() {
  vColor = aColor;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const SMEAR_FRAGMENT = /* glsl */ `
#include <common>
uniform vec3 uColor;
uniform float uOpacity;
varying vec3 vColor;
void main() {
  vec3 col = mix(vColor, vec3(1.0), 0.35) * uColor * 1.45;
  gl_FragColor = vec4(col, uOpacity);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

export function createSmearMaterial(color: number): THREE.ShaderMaterial {
  const uniforms: Record<string, THREE.IUniform> = {
    uColor: { value: new THREE.Color(color) },
    uOpacity: { value: 0 },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: SMEAR_VERTEX,
    fragmentShader: SMEAR_FRAGMENT,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    fog: false,
    toneMapped: true,
  });
  bindState(mat, (u, st) => {
    u.uOpacity.value = clamp01Local(st.smear);
  });
  return mat;
}

// ---------------------------------------------------------------------------
// Cave Warden crystal armour, glow halo and rolling ball
// ---------------------------------------------------------------------------

const CRYSTAL_SKIN_VERTEX = /* glsl */ `
#include <common>
#include <skinning_pars_vertex>
#include <fog_pars_vertex>
attribute vec3 aColor;
attribute vec3 aBase;
varying vec3 vColor;
varying vec3 vLocal;
void main() {
  vec3 transformed = position;
  #include <skinbase_vertex>
  #include <skinning_vertex>
  vColor = aColor;
  vLocal = position;
  vec4 mvPosition = modelViewMatrix * vec4(transformed, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}
`;

const CRYSTAL_MESH_VERTEX = /* glsl */ `
#include <common>
#include <fog_pars_vertex>
attribute vec3 aColor;
varying vec3 vColor;
varying vec3 vLocal;
void main() {
  vColor = aColor;
  vLocal = position;
  vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}
`;

const CRYSTAL_ARMOR_FRAGMENT = /* glsl */ `
#include <common>
#include <fog_pars_fragment>
uniform float uFlash;
uniform float uBlight;
uniform float uDissolve;
uniform float uTime;
uniform float uPropMul;
uniform vec3 uPropTint;
uniform float uPlates;
uniform float uShimmer;
uniform float uRoll;
uniform float uReveal;
uniform vec3 uFlashColor;
varying vec3 vColor;
varying vec3 vLocal;
${NOISE_GLSL}
void main() {
  if (uReveal > 0.5) {
    if (uRoll <= 0.001) discard;
    if (uRoll < 0.999) {
      float rn = fbm3(vLocal * 3.1 + 4.3);
      if (rn > uRoll * 1.02 - 0.01) discard;
    }
  } else if (uRoll > 0.001) {
    if (uRoll >= 0.999) discard;
    float rn = fbm3(vLocal * 3.1 + 4.3);
    if (rn < uRoll * 1.04) discard;
  }
  if (uDissolve > 0.001) {
    float n = fbm3(vLocal * 5.2 + 1.7);
    if (n < uDissolve * 1.02) discard;
  }
  float lit = clamp(uPlates, 0.0, 1.0);
  float pulse = 1.0 + 0.075 * sin(uTime * 2.8 + vLocal.y * 4.0 + vLocal.x * 2.5);
  vec3 bright = vColor * (1.16 * pulse);
  bright += vec3(0.025, 0.07, 0.11) * pulse;
  float spark = 0.5 + 0.5 * sin(vLocal.y * 31.0 + vLocal.x * 23.0 + vLocal.z * 19.0 + uTime * 13.0);
  bright += vec3(0.3, 0.62, 0.95) * uShimmer * (0.22 + 0.6 * spark);
  bright *= 1.0 + 0.16 * uShimmer;

  vec3 lumaV = vec3(dot(vColor, vec3(0.3, 0.5, 0.2)));
  vec3 dull = mix(lumaV, vColor, 0.14) * vec3(0.62, 0.65, 0.7) * (0.78 + 0.2 * pulse);
  float c1 = 1.0 - smoothstep(0.0, 0.09, abs(fbm3(vLocal * 3.4 + 2.0) - 0.5) * 2.0);
  float c2 = 1.0 - smoothstep(0.0, 0.055, abs(vnoise(vLocal * 9.0 + 5.0) - 0.5) * 2.0);
  float crack = clamp(c1 + 0.55 * c2, 0.0, 1.0);
  dull = mix(dull, vec3(0.03, 0.035, 0.05), crack * 0.88);

  vec3 col = mix(dull, bright, smoothstep(0.0, 1.0, lit));
  col *= uPropMul * uPropTint;
  col = mix(col, col * vec3(0.75, 0.55, 1.05) + vec3(0.04, 0.01, 0.1), clamp(uBlight * 0.45, 0.0, 1.0));
  col = mix(col, uFlashColor * 1.5 + col * 0.3, clamp(uFlash, 0.0, 1.0));
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}
`;

interface CrystalMaterialOpts {
  skinned?: boolean;
  reveal?: boolean;
}

export function createCrystalArmorMaterial(opts: CrystalMaterialOpts = {}): THREE.ShaderMaterial {
  const skinned = opts.skinned !== false;
  const uniforms: Record<string, THREE.IUniform> = {
    uFlash: { value: 0 },
    uBlight: { value: 0 },
    uDissolve: { value: 0 },
    uTime: { value: 0 },
    uPropMul: LIGHT_UNIFORMS.uPropMul,
    uPropTint: LIGHT_UNIFORMS.uPropTint,
    uPlates: { value: 1 },
    uShimmer: { value: 0 },
    uRoll: { value: 0 },
    uReveal: { value: opts.reveal ? 1 : 0 },
    uFlashColor: { value: new THREE.Color(0xffffff) },
    ...FOG_UNIFORMS(),
  };
  const mat = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: skinned ? CRYSTAL_SKIN_VERTEX : CRYSTAL_MESH_VERTEX,
    fragmentShader: CRYSTAL_ARMOR_FRAGMENT,
    fog: true,
  });
  bindState(mat, (u, st) => {
    u.uFlash.value = st.flash;
    (u.uFlashColor.value as THREE.Color).copy(st.flashColor);
    u.uBlight.value = st.blight;
    u.uDissolve.value = st.dissolve;
    u.uTime.value = st.time;
    u.uPlates.value = st.plates;
    u.uShimmer.value = st.shimmer;
    u.uRoll.value = st.roll;
  });
  return mat;
}

const CRYSTAL_HALO_FRAGMENT = /* glsl */ `
#include <common>
uniform float uPlates;
uniform float uShimmer;
uniform float uRoll;
uniform float uTime;
uniform float uDissolve;
uniform vec3 uHaloColor;
varying vec3 vColor;
varying vec3 vLocal;
${NOISE_GLSL}
void main() {
  if (uRoll > 0.001) {
    if (uRoll >= 0.999) discard;
    float rn = fbm3(vLocal * 3.1 + 4.3);
    if (rn < uRoll * 1.04) discard;
  }
  if (uDissolve > 0.001) {
    float n = fbm3(vLocal * 5.2 + 1.7);
    if (n < uDissolve * 1.02) discard;
  }
  float lit = clamp(uPlates, 0.0, 1.0);
  float pulse = 0.72 + 0.28 * sin(uTime * 2.2 + vLocal.y * 2.6 + vLocal.x * 1.8);
  float spark = 0.5 + 0.5 * sin(vLocal.y * 27.0 + vLocal.x * 21.0 + vLocal.z * 17.0 + uTime * 12.0);
  float a = lit * (0.16 * pulse + uShimmer * (0.16 + 0.2 * spark));
  gl_FragColor = vec4(uHaloColor * (0.45 + 0.55 * pulse + 0.4 * uShimmer * spark), a);
}
`;

export function createCrystalHaloMaterial(): THREE.ShaderMaterial {
  const uniforms: Record<string, THREE.IUniform> = {
    uPlates: { value: 1 },
    uShimmer: { value: 0 },
    uRoll: { value: 0 },
    uTime: { value: 0 },
    uDissolve: { value: 0 },
    uHaloColor: { value: new THREE.Color(0x58c8ff) },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: CRYSTAL_SKIN_VERTEX,
    fragmentShader: CRYSTAL_HALO_FRAGMENT,
    transparent: true,
    depthWrite: false,
    side: THREE.BackSide,
    blending: THREE.AdditiveBlending,
    fog: false,
  });
  bindState(mat, (u, st) => {
    u.uPlates.value = st.plates;
    u.uShimmer.value = st.shimmer;
    u.uRoll.value = st.roll;
    u.uTime.value = st.time;
    u.uDissolve.value = st.dissolve;
  });
  return mat;
}

const BALL_SHELL_VERTEX = /* glsl */ `
#include <common>
#include <fog_pars_vertex>
attribute vec3 aColor;
varying vec3 vColor;
varying vec3 vNormalW;
varying vec3 vWorldPos;
varying vec3 vLocal;
void main() {
  vColor = aColor;
  vLocal = position;
  vNormalW = normalize(mat3(modelMatrix) * normal);
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  vec4 mvPosition = viewMatrix * wp;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}
`;

const BALL_SHELL_FRAGMENT = /* glsl */ `
#include <common>
#include <fog_pars_fragment>
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uSkyFill;
uniform vec3 uGroundBounce;
uniform vec3 uRimColor;
uniform float uShadeMul;
uniform float uFillMul;
uniform float uRimMul;
uniform float uPropMul;
uniform vec3 uPropTint;
uniform float uRoll;
uniform float uTime;
uniform float uDissolve;
uniform float uFlash;
uniform float uBlight;
uniform vec3 uFlashColor;
varying vec3 vColor;
varying vec3 vNormalW;
varying vec3 vWorldPos;
varying vec3 vLocal;
${NOISE_GLSL}
void main() {
  if (uRoll <= 0.001) discard;
  if (uRoll < 0.999) {
    float rn = fbm3(vLocal * 3.1 + 4.3);
    if (rn > uRoll * 1.02 - 0.01) discard;
  }
  if (uDissolve > 0.001) {
    float n = fbm3(vLocal * 5.2 + 1.7);
    if (n < uDissolve * 1.02) discard;
  }
  vec3 N = normalize(vNormalW);
  vec3 L = normalize(uSunDir);
  vec3 base = vColor * uPropMul * uPropTint;
  float d = dot(N, L);
  float t1 = smoothstep(-0.2, -0.02, d);
  float t2 = smoothstep(0.2, 0.32, d);
  float t3 = smoothstep(0.6, 0.72, d);
  vec3 col = mix(base * vec3(0.55, 0.45, 0.78) * uShadeMul, base * vec3(0.86, 0.79, 0.94) * uShadeMul, t1);
  col = mix(col, base * uSunColor, t2);
  col = mix(col, base * uSunColor * 1.09 + vec3(0.01, 0.005, 0.0), t3);
  vec3 fill = mix(uGroundBounce, uSkyFill, clamp(0.5 + 0.5 * N.y, 0.0, 1.0));
  col += base * fill * uFillMul;
  vec3 V = normalize(cameraPosition - vWorldPos);
  float fres = pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 2.6);
  float sunSide = smoothstep(-0.25, 0.55, dot(N, normalize(L + vec3(0.0, 0.25, 0.0))));
  col += uRimColor * fres * (0.2 + 0.55 * sunSide) * uRimMul * 0.7;
  col = mix(col, col * vec3(0.75, 0.55, 1.05) + vec3(0.04, 0.01, 0.1), clamp(uBlight * 0.45, 0.0, 1.0));
  col = mix(col, uFlashColor * 1.5 + col * 0.3, clamp(uFlash, 0.0, 1.0));
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}
`;

export function createBallShellMaterial(): THREE.ShaderMaterial {
  const uniforms: Record<string, THREE.IUniform> = {
    uSunDir: LIGHT_UNIFORMS.uSunDir,
    uSunColor: LIGHT_UNIFORMS.uSunColor,
    uSkyFill: LIGHT_UNIFORMS.uSkyFill,
    uGroundBounce: LIGHT_UNIFORMS.uGroundBounce,
    uRimColor: LIGHT_UNIFORMS.uRimColor,
    uShadeMul: LIGHT_UNIFORMS.uShadeMul,
    uFillMul: LIGHT_UNIFORMS.uFillMul,
    uRimMul: LIGHT_UNIFORMS.uRimMul,
    uPropMul: LIGHT_UNIFORMS.uPropMul,
    uPropTint: LIGHT_UNIFORMS.uPropTint,
    uRoll: { value: 0 },
    uTime: { value: 0 },
    uDissolve: { value: 0 },
    uFlash: { value: 0 },
    uBlight: { value: 0 },
    uFlashColor: { value: new THREE.Color(0xffffff) },
    ...FOG_UNIFORMS(),
  };
  const mat = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: BALL_SHELL_VERTEX,
    fragmentShader: BALL_SHELL_FRAGMENT,
    fog: true,
  });
  bindState(mat, (u, st) => {
    u.uRoll.value = st.roll;
    u.uTime.value = st.time;
    u.uDissolve.value = st.dissolve;
    u.uFlash.value = st.flash;
    (u.uFlashColor.value as THREE.Color).copy(st.flashColor);
    u.uBlight.value = st.blight;
  });
  return mat;
}

// ---------------------------------------------------------------------------
// Ember Titan: heat-driven seams, crown flame and furnace fire
// ---------------------------------------------------------------------------

const HEAT_SEAM_FRAGMENT = /* glsl */ `
#include <common>
#include <fog_pars_fragment>
uniform float uEmissive;
uniform float uPulse;
uniform float uFlash;
uniform float uBlight;
uniform float uDissolve;
uniform float uTime;
uniform float uPropMul;
uniform float uHeat;
uniform vec3 uPropTint;
uniform vec3 uFlashColor;
varying vec3 vColor;
varying vec3 vLocal;
${NOISE_GLSL}
void main() {
  if (uDissolve > 0.001) {
    float n = fbm3(vLocal * 5.2 + 1.7);
    if (n < uDissolve * 1.02) discard;
  }
  float h = clamp(uHeat, 0.0, 1.0);
  float pulse = 1.0 + uPulse * sin(uTime * 3.1 + vLocal.y * 2.2 + vLocal.x * 1.4);
  vec3 lowEmber = mix(vec3(1.0, 0.62, 0.22), vec3(1.0, 0.36, 0.12), clamp(uBlight, 0.0, 1.0));
  vec3 hot = vec3(1.0, 0.94, 0.78);
  vec3 base = mix(lowEmber, vColor * 1.15, smoothstep(0.15, 0.55, h));
  base = mix(base, hot, smoothstep(0.6, 0.98, h));
  float bright = mix(0.72, 1.9, h);
  vec3 col = base * uEmissive * pulse * bright * uPropMul * uPropTint;
  col = mix(col, col * vec3(0.72, 0.52, 1.0) + vec3(0.06, 0.02, 0.18), clamp(uBlight * 0.35, 0.0, 1.0));
  col = mix(col, uFlashColor * 1.5 + col * 0.3, clamp(uFlash, 0.0, 1.0));
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}
`;

export function createHeatSeamMaterial(opts: PropMaterialOpts = {}): THREE.ShaderMaterial {
  const uniforms: Record<string, THREE.IUniform> = {
    uEmissive: { value: opts.emissive ?? 1.3 },
    uPulse: { value: opts.pulse ?? 0.12 },
    uFlash: { value: 0 },
    uBlight: { value: 0 },
    uDissolve: { value: 0 },
    uTime: { value: 0 },
    uHeat: { value: 0.55 },
    uFlashColor: { value: new THREE.Color(0xffffff) },
    uPropMul: LIGHT_UNIFORMS.uPropMul,
    uPropTint: LIGHT_UNIFORMS.uPropTint,
    ...FOG_UNIFORMS(),
  };
  const mat = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: SKIN_PROP_VERTEX,
    fragmentShader: HEAT_SEAM_FRAGMENT,
    fog: true,
  });
  bindState(mat, (u, st) => {
    u.uFlash.value = st.flash;
    (u.uFlashColor.value as THREE.Color).copy(st.flashColor);
    u.uBlight.value = st.blight;
    u.uDissolve.value = st.dissolve;
    u.uTime.value = st.time;
    u.uHeat.value = st.heat;
  });
  return mat;
}

const HEAT_FLAME_FRAGMENT = /* glsl */ `
#include <common>
#include <fog_pars_fragment>
uniform float uTime;
uniform float uFlash;
uniform float uDissolve;
uniform float uHeat;
uniform float uBlight;
uniform float uPropMul;
uniform vec3 uPropTint;
uniform vec3 uFlashColor;
varying vec3 vColor;
varying vec3 vLocal;
${NOISE_GLSL}
void main() {
  if (uDissolve > 0.001) {
    float n = fbm3(vLocal * 5.2 + 1.7);
    if (n < uDissolve * 1.02) discard;
  }
  float h = clamp(uHeat, 0.0, 1.0);
  float bl = clamp(uBlight, 0.0, 1.0);
  float flick = 1.08 + 0.16 * sin(uTime * 12.0 + vLocal.y * 7.0) + 0.06 * sin(uTime * 23.0 + vLocal.x * 9.0);
  vec3 gold = vColor * vec3(1.12, 0.92, 0.58);
  vec3 ember = vColor * vec3(0.85, 0.52, 0.32);
  vec3 low = mix(gold, ember, bl);
  vec3 hot = mix(vColor, vec3(1.0, 0.94, 0.78), 0.62);
  vec3 base = mix(low, vColor, smoothstep(0.12, 0.42, h));
  base = mix(base, hot, smoothstep(0.62, 0.98, h));
  vec3 col = base * flick * mix(0.6, 1.65, h) * uPropMul * uPropTint;
  col = mix(col, uFlashColor * 1.4 + col * 0.3, clamp(uFlash, 0.0, 1.0));
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}
`;

export function createHeatFlameMaterial(): THREE.ShaderMaterial {
  const uniforms: Record<string, THREE.IUniform> = {
    uTime: { value: 0 },
    uFlash: { value: 0 },
    uHeat: { value: 0.55 },
    uBlight: { value: 0 },
    uFlashColor: { value: new THREE.Color(0xffffff) },
    uDissolve: { value: 0 },
    uPropMul: LIGHT_UNIFORMS.uPropMul,
    uPropTint: LIGHT_UNIFORMS.uPropTint,
    ...FOG_UNIFORMS(),
  };
  const mat = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: FLAME_VERTEX,
    fragmentShader: HEAT_FLAME_FRAGMENT,
    fog: true,
  });
  bindState(mat, (u, st) => {
    u.uTime.value = st.time;
    u.uFlash.value = st.flash;
    u.uHeat.value = st.heat;
    u.uBlight.value = st.blight;
    (u.uFlashColor.value as THREE.Color).copy(st.flashColor);
    u.uDissolve.value = st.dissolve;
  });
  return mat;
}

const FURNACE_VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const FURNACE_FRAGMENT = /* glsl */ `
#include <common>
uniform float uTime;
uniform float uHeat;
uniform float uDoor;
uniform float uBlight;
uniform float uFlash;
uniform float uDissolve;
uniform float uPropMul;
uniform vec3 uPropTint;
uniform vec3 uFlashColor;
varying vec2 vUv;
${NOISE_GLSL}
void main() {
  vec2 p = vUv * 2.0 - 1.0;
  float r = length(p);
  if (r > 1.0) discard;
  float n = fbm3(vec3(p * 3.4, uTime * 0.85));
  float flame = smoothstep(0.15, 0.85, n + (1.0 - r) * 0.35);
  float h = clamp(uHeat, 0.0, 1.0);
  float bl = clamp(uBlight, 0.0, 1.0);
  float door = clamp(uDoor, 0.0, 1.0);
  vec3 gold = mix(vec3(0.78, 0.3, 0.04), vec3(1.0, 0.62, 0.16), flame);
  vec3 ember = mix(vec3(0.58, 0.06, 0.004), vec3(1.0, 0.27, 0.02), flame);
  vec3 low = mix(gold, ember, bl);
  vec3 high = mix(vec3(1.0, 0.42, 0.07), vec3(1.0, 0.88, 0.52), flame);
  vec3 col = mix(low, high, smoothstep(0.35, 0.98, h));
  col *= mix(0.8, 1.35, h);
  // bright vulnerable core revealed when the door swings wide
  float core = 1.0 - smoothstep(0.0, 0.46 + 0.2 * door, r + 0.06 * n);
  col += vec3(1.0, 0.86, 0.5) * core * (0.25 + 0.25 * h + 1.15 * door * door);
  col *= 0.9 + 0.1 * sin(uTime * 9.0 + p.x * 5.0);
  col *= uPropMul * uPropTint;
  if (uDissolve > 0.001) {
    float d = fbm3(vec3(p * 4.0, 1.7));
    if (d < uDissolve * 1.02) discard;
  }
  col = mix(col, uFlashColor * 1.5 + col * 0.3, clamp(uFlash, 0.0, 1.0));
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

export function createFurnaceMaterial(): THREE.ShaderMaterial {
  const uniforms: Record<string, THREE.IUniform> = {
    uTime: { value: 0 },
    uHeat: { value: 0.55 },
    uDoor: { value: 0 },
    uBlight: { value: 0 },
    uFlash: { value: 0 },
    uDissolve: { value: 0 },
    uFlashColor: { value: new THREE.Color(0xffffff) },
    uPropMul: LIGHT_UNIFORMS.uPropMul,
    uPropTint: LIGHT_UNIFORMS.uPropTint,
  };
  const mat = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: FURNACE_VERTEX,
    fragmentShader: FURNACE_FRAGMENT,
  });
  bindState(mat, (u, st) => {
    u.uTime.value = st.time;
    u.uHeat.value = st.heat;
    u.uDoor.value = st.door;
    u.uBlight.value = st.blight;
    u.uFlash.value = st.flash;
    (u.uFlashColor.value as THREE.Color).copy(st.flashColor);
    u.uDissolve.value = st.dissolve;
  });
  return mat;
}

// ---------------------------------------------------------------------------
// Queen of Frostpeak: crown icicles, forehead scar and staff star
// ---------------------------------------------------------------------------

const QUEEN_GLOW_FRAGMENT = /* glsl */ `
#include <common>
#include <fog_pars_fragment>
uniform float uEmissive;
uniform float uPulse;
uniform float uShine;
uniform float uFreed;
uniform float uCrack;
uniform float uFlash;
uniform float uBlight;
uniform float uDissolve;
uniform float uTime;
uniform float uPropMul;
uniform vec3 uPropTint;
uniform vec3 uFlashColor;
varying vec3 vColor;
varying vec3 vLocal;
${NOISE_GLSL}
void main() {
  if (uDissolve > 0.001) {
    float n = fbm3(vLocal * 5.2 + 1.7);
    if (n < uDissolve * 1.02) discard;
  }
  float pulse = 1.0 + uPulse * sin(uTime * 2.8 + vLocal.y * 2.4 + vLocal.x * 1.6);
  vec3 icy = vColor;
  vec3 gold = mix(vColor, vec3(1.0, 0.56, 0.12), 0.92) + vec3(0.04, 0.02, 0.0);
  float fr = clamp(uFreed, 0.0, 1.0);
  vec3 col = mix(icy, gold, fr);
  if (uCrack > 0.001) {
    float n = fbm3(vLocal * 4.6 + 2.2);
    float line = 1.0 - smoothstep(0.0, 0.09, abs(n - 0.5) * 2.0);
    float n2 = vnoise(vLocal * 11.0 + 4.0);
    line = clamp(line + 0.5 * (1.0 - smoothstep(0.0, 0.06, abs(n2 - 0.5) * 2.0)), 0.0, 1.0);
    col = mix(col, vec3(0.28, 0.09, 0.55), line * clamp(uCrack, 0.0, 1.0) * 0.92);
  }
  float bright = mix(0.94, 1.06, fr) + uShine * 1.45;
  col *= uEmissive * bright * pulse * uPropMul * uPropTint;
  col += vec3(0.62, 0.84, 1.0) * uShine * (0.45 + 0.55 * pulse);
  col = mix(col, col * vec3(0.75, 0.55, 1.0) + vec3(0.04, 0.01, 0.1), clamp(uBlight * 0.3, 0.0, 1.0));
  col = mix(col, uFlashColor * 1.5 + col * 0.3, clamp(uFlash, 0.0, 1.0));
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}
`;

export interface QueenGlowOpts {
  emissive?: number;
  pulse?: number;
  star?: boolean;
}

export function createQueenGlowMaterial(opts: QueenGlowOpts = {}): THREE.ShaderMaterial {
  const uniforms: Record<string, THREE.IUniform> = {
    uEmissive: { value: opts.emissive ?? 1.15 },
    uPulse: { value: opts.pulse ?? 0.08 },
    uShine: { value: 0 },
    uFreed: { value: 0 },
    uCrack: { value: 0 },
    uFlash: { value: 0 },
    uBlight: { value: 0 },
    uDissolve: { value: 0 },
    uTime: { value: 0 },
    uFlashColor: { value: new THREE.Color(0xffffff) },
    uPropMul: LIGHT_UNIFORMS.uPropMul,
    uPropTint: LIGHT_UNIFORMS.uPropTint,
    ...FOG_UNIFORMS(),
  };
  const mat = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: SKIN_PROP_VERTEX,
    fragmentShader: QUEEN_GLOW_FRAGMENT,
    fog: true,
  });
  bindState(mat, (u, st) => {
    u.uFlash.value = st.flash;
    (u.uFlashColor.value as THREE.Color).copy(st.flashColor);
    u.uBlight.value = st.blight;
    u.uDissolve.value = st.dissolve;
    u.uTime.value = st.time;
    u.uFreed.value = st.queenFreed;
    if (opts.star) u.uShine.value = st.queenShine;
  });
  return mat;
}
