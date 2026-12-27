import * as THREE from 'three';
import { valueNoiseGLSL } from './noiseTexture.ts';
import { ISLET_DEFS } from './layout.ts';

export const PALETTE = {
  ink: 0x1e1b4b,
  violet: 0x7c5cfc,
  cream: 0xfff8f0,
  teal: 0x2dd4bf,
  pink: 0xf472b6,
  gold: 0xfbbf24,
  grassLit: 0x7bc950,
  grassShade: 0x2f8f6b,
  grassTip: 0xd7f06b,
  dirt: 0xc98b5a,
  rockTop: 0x8e86b5,
  rockUnder: 0x5a4e8c,
  water: 0x3bc9db,
  skyTop: 0x4f7be8,
  horizon: 0xffd9b8,
  cloudLit: 0xfff3ea,
  cloudMid: 0xffd9c2,
  cloudShade: 0xc9b6f2,
  blight: 0x7a4fb0,
  treeLit: 0xc6ee6a,
  treeMid: 0x63bf55,
  treeShade: 0x2c7c78,
  sun: 0xffe2b0,
  skyFill: 0xa9b8ff,
  bounce: 0xffc9a0,
} as const;

/** Every blighted islet has its own dusk hue, dark enough that magenta creatures stand out. */
export const BLIGHT_GROUND = [0x5a6296, 0x4a6396, 0x574f97, 0x3f6d7c, 0x443d78] as const;
export const BLIGHT_TIP = [0x93a0d6, 0x86a9d8, 0x988fdc, 0x79b3b0, 0x8272c4] as const;

const glslVec3 = (hex: number): string => {
  const c = new THREE.Color(hex);
  return `vec3(${c.r.toFixed(4)}, ${c.g.toFixed(4)}, ${c.b.toFixed(4)})`;
};

export const WORLD_UNIFORMS = {
  uTime: { value: 0 },
  uCenter: { value: ISLET_DEFS.map((d) => new THREE.Vector2(d.x, d.z)) },
  uIsletRadius: { value: ISLET_DEFS.map((d) => d.radius) },
  uBloom: { value: ISLET_DEFS.map((_, i): number => (i === 0 ? 1 : 0)) },
  uSunDir: { value: new THREE.Vector3(-0.52, 0.55, -0.65).normalize() },
  uFocus: { value: new THREE.Vector3(0, 0, 0) },
  /** 0 = day, 1 = moonlit night. */
  uNight: { value: 0 },
};

/** Blight on the move over one islet; `uBlightRect` is its middle, 1 / its side length and how strongly it shows. */
export const BLIGHT_UNIFORMS = {
  uBlightMap: { value: emptyBlight() },
  uBlightRect: { value: new THREE.Vector4(0, 0, 1, 0) },
  uBlightIslet: { value: -1 },
};

function emptyBlight(): THREE.DataTexture {
  const tex = new THREE.DataTexture(new Uint8Array(1), 1, 1, THREE.RedFormat);
  tex.needsUpdate = true;
  return tex;
}

export const WORLD_PUSHERS = {
  array: Array.from({ length: 12 }, () => new THREE.Vector4(0, 0, 0, 0)),
  countUniform: { value: 0 } as THREE.IUniform<number>,
};

export const quadVertex = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

export const bloomUniformDecl = /* glsl */ `
uniform float uTime;
uniform vec2 uCenter[5];
uniform float uIsletRadius[5];
uniform float uBloom[5];
uniform sampler2D uBlightMap;
uniform vec4 uBlightRect;
uniform int uBlightIslet;
`;

export const bloomFunctions = /* glsl */ `
float movingBlight(vec2 p, int idx) {
  if (idx != uBlightIslet) return 0.0;
  p += 0.22 * vec2(sin(p.y * 3.1 + uTime * 0.6), sin(p.x * 2.7 - uTime * 0.5));
  return texture2D(uBlightMap, (p - uBlightRect.xy) * uBlightRect.z + 0.5).r * uBlightRect.w;
}

float localBloomAt(vec2 p, int idx) {
  if (idx < 0) return 1.0;
  float d = distance(p, uCenter[idx]);
  float b = uBloom[idx];
  float waveR = b * (uIsletRadius[idx] * 1.2 + 4.0);
  float lb = 1.0 - smoothstep(waveR - 1.8, waveR + 1.8, d);
  lb *= smoothstep(0.0, 0.08, b);
  return lb * (1.0 - smoothstep(0.3, 0.7, movingBlight(p, idx)));
}

vec3 blightHue(vec2 p) {
  float best = 1e6;
  vec3 hue = ${glslVec3(BLIGHT_GROUND[0])};
  ${BLIGHT_GROUND.map((hex, i) => `{ float d = distance(p, uCenter[${i}]) - uIsletRadius[${i}]; if (d < best) { best = d; hue = ${glslVec3(hex)}; } }`).join('\n  ')}
  return hue;
}

vec3 blightTint(vec3 c, float bloom, vec2 p) {
  float lum = dot(c, vec3(0.299, 0.587, 0.114));
  vec3 hue = blightHue(p);
  vec3 dusty = hue * mix(0.75, 1.9, lum);
  vec3 bl = mix(dusty, c * vec3(0.5, 0.48, 0.66), 0.3);
  float patchV = 0.5 + 0.5 * sin(p.x * 0.9 + sin(p.y * 0.7) * 2.0) * cos(p.y * 0.6 - p.x * 0.3);
  bl = mix(bl, hue * 1.5, smoothstep(0.72, 0.95, patchV) * 0.3);
  return mix(bl, c, bloom);
}
`;

let gradientTex: THREE.DataTexture | null = null;

export function getGradientMap(): THREE.DataTexture {
  if (gradientTex) return gradientTex;
  const data = new Uint8Array([150, 0, 0, 255, 190, 0, 0, 255, 238, 0, 0, 255, 255, 0, 0, 255]);
  const tex = new THREE.DataTexture(data, 4, 1, THREE.RGBAFormat);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  gradientTex = tex;
  return tex;
}

export interface ToonOptions {
  color?: number;
  vertexColors?: boolean;
  flatShading?: boolean;
  side?: THREE.Side;
  transparent?: boolean;
  opacity?: number;
  emissive?: number;
  emissiveIntensity?: number;
  islet?: number;
  bloomAffect?: boolean;
  windAmp?: number;
  rim?: number;
  depthWrite?: boolean;
  fog?: boolean;
  fadeNearFocus?: boolean;
  shadowFloor?: boolean;
}

export const focusFadeGLSL = /* glsl */ `
float bayer2v(vec2 a) {
  a = floor(a);
  return fract(dot(a, vec2(0.5, a.y * 0.75)));
}
float bayer4v(vec2 a) {
  return bayer2v(a * 0.5) * 0.25 + bayer2v(a);
}
`;

/**
 * Props dissolve at the end of their shader: after a discard the derivatives behind a flat normal are undefined, and
 * the garbage they give grows into a black box in the bloom. Needs `bool cutAway`.
 */
export const LATE_CUT_GLSL = /* glsl */ `#include <dithering_fragment>
if (cutAway) discard;`;

/** Dithers away fragments standing close to the line between the camera and the player. Needs `uFocus` and `focusFadeGLSL`. */
export const focusConeGLSL = /* glsl */ `
bool focusConeCut(vec3 wpos, vec2 pixel) {
  vec3 axis = uFocus + vec3(0.0, 0.6, 0.0) - cameraPosition;
  float reach = length(axis);
  axis /= reach;
  vec3 rel = wpos - cameraPosition;
  float along = dot(rel, axis);
  if (along > reach - 0.3) return false;
  float spread = length(rel - axis * along) / max(along, 0.001);
  return 1.0 - smoothstep(0.055, 0.095, spread) > bayer4v(pixel);
}
`;

export function createToonMaterial(opts: ToonOptions = {}): THREE.MeshToonMaterial {
  const mat = new THREE.MeshToonMaterial({
    color: opts.color ?? 0xffffff,
    gradientMap: getGradientMap(),
    vertexColors: opts.vertexColors ?? false,
    side: opts.side ?? THREE.FrontSide,
    transparent: opts.transparent ?? false,
    opacity: opts.opacity ?? 1,
    fog: opts.fog ?? true,
    depthWrite: opts.depthWrite ?? true,
  });
  if (opts.emissive !== undefined) {
    mat.emissive = new THREE.Color(opts.emissive);
    mat.emissiveIntensity = opts.emissiveIntensity ?? 1;
  }
  const islet = opts.islet ?? -10;
  const bloomAffect = opts.bloomAffect ?? islet >= 0;
  const windAmp = opts.windAmp ?? 0;
  const rim = opts.rim ?? 0.16;
  const fade = opts.fadeNearFocus ?? false;
  const shadowFloor = opts.shadowFloor ?? true;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = WORLD_UNIFORMS.uTime;
    shader.uniforms.uCenter = WORLD_UNIFORMS.uCenter;
    shader.uniforms.uIsletRadius = WORLD_UNIFORMS.uIsletRadius;
    shader.uniforms.uBloom = WORLD_UNIFORMS.uBloom;
    Object.assign(shader.uniforms, BLIGHT_UNIFORMS);
    shader.uniforms.uFocus = WORLD_UNIFORMS.uFocus;
    shader.uniforms.uIsletIndex = { value: islet };
    shader.uniforms.uWindAmp = { value: windAmp };
    shader.uniforms.uRimStrength = { value: rim };
    shader.uniforms.uCutRadius = { value: 0.55 };

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
uniform float uTime;
uniform float uWindAmp;
uniform vec3 uFocus;
varying vec3 vWPos;
varying vec4 vClipPos;
varying vec4 vFocusClipPos;
${fade ? 'attribute vec4 aWhole;\nvarying float vWholeCut;' : ''}`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
if (uWindAmp > 0.0) {
  float wob = sin(uTime * 1.9 + position.x * 0.85 + position.z * 1.05 + position.y * 0.7)
    + 0.45 * sin(uTime * 3.3 + position.x * 2.1 - position.z * 1.7);
  transformed.x += wob * uWindAmp;
  transformed.z += wob * uWindAmp * 0.55;
  transformed.y += cos(uTime * 2.4 + position.x * 1.3) * uWindAmp * 0.25;
}`
      )
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
{
  vec4 wp = vec4(transformed, 1.0);
  #ifdef USE_INSTANCING
    wp = instanceMatrix * wp;
  #endif
  wp = modelMatrix * wp;
  vWPos = wp.xyz;
  vClipPos = projectionMatrix * viewMatrix * wp;
  vFocusClipPos = projectionMatrix * viewMatrix * vec4(uFocus + vec3(0.0, 0.4, 0.0), 1.0);
  ${
    fade
      ? `// Small things go see-through as one piece, and only while they hide the player.
  vWholeCut = -1.0;
  if (aWhole.w > 0.0) {
    vec3 axis = uFocus + vec3(0.0, 0.6, 0.0) - cameraPosition;
    float reach = length(axis);
    axis /= reach;
    vec3 rel = aWhole.xyz - cameraPosition;
    float along = dot(rel, axis);
    float off = length(rel - axis * along) - aWhole.w;
    vWholeCut = 0.84 * (1.0 - smoothstep(0.25, 0.8, off)) * smoothstep(0.0, 0.6, reach - along);
  }`
      : ''
  }
}`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
${bloomUniformDecl}
uniform int uIsletIndex;
uniform float uRimStrength;
uniform float uCutRadius;
varying vec3 vWPos;
varying vec4 vClipPos;
varying vec4 vFocusClipPos;
${fade ? 'varying float vWholeCut;' : ''}
${bloomFunctions}
${focusFadeGLSL}`
      )
      .replace('#include <dithering_fragment>', fade ? LATE_CUT_GLSL : '#include <dithering_fragment>')
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
${bloomAffect ? 'diffuseColor.rgb = blightTint(diffuseColor.rgb, localBloomAt(vWPos.xz, uIsletIndex), vWPos.xz);' : ''}
${
  fade
    ? `bool cutAway = false;
{
  vec2 ndc = vClipPos.xy / max(vClipPos.w, 0.0001);
  vec2 fndc = vFocusClipPos.xy / max(vFocusClipPos.w, 0.0001);
  vec2 dv = ndc - fndc;
  dv.x *= 1.45;
  float cd = length(dv);
  float cut = 1.0 - smoothstep(uCutRadius * 0.62, uCutRadius, cd);
  if (vWholeCut >= 0.0) cut = vWholeCut;
  else if (vClipPos.w >= vFocusClipPos.w - 0.2) cut = 0.0;
  cutAway = cut > bayer4v(gl_FragCoord.xy);
}`
    : ''
}`
      )
      .replace(
        'vec3 outgoingLight = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse + totalEmissiveRadiance;',
        `vec3 outgoingLight = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse + totalEmissiveRadiance;
{
  vec3 vd = normalize(vViewPosition);
  float rimF = 1.0 - clamp(dot(normalize(normal), vd), 0.0, 1.0);
  outgoingLight += vec3(1.0, 0.86, 0.68) * pow(rimF, 3.2) * uRimStrength * (0.35 + diffuseColor.rgb);
  ${shadowFloor ? 'outgoingLight = max(outgoingLight, diffuseColor.rgb * vec3(0.64, 0.63, 0.88) * 0.86);' : ''}
}`
      );
  };
  mat.customProgramCacheKey = () =>
    `toon_${islet}_${bloomAffect ? 1 : 0}_${windAmp > 0 ? 1 : 0}_${fade ? 1 : 0}_${shadowFloor ? 1 : 0}`;
  return mat;
}

/** Material for flowers (grow with bloom) and brambles (grow with blight) using per-vertex base centre + threshold. */
export function createRevealMaterial(islet: number, mode: 'bloom' | 'blight'): THREE.MeshToonMaterial {
  const mat = new THREE.MeshToonMaterial({
    color: 0xffffff,
    gradientMap: getGradientMap(),
    vertexColors: true,
  });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = WORLD_UNIFORMS.uTime;
    shader.uniforms.uCenter = WORLD_UNIFORMS.uCenter;
    shader.uniforms.uIsletRadius = WORLD_UNIFORMS.uIsletRadius;
    shader.uniforms.uBloom = WORLD_UNIFORMS.uBloom;
    Object.assign(shader.uniforms, BLIGHT_UNIFORMS);
    shader.uniforms.uIsletIndex = { value: islet };
    shader.uniforms.uRimStrength = { value: 0.12 };
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
${bloomUniformDecl}
uniform int uIsletIndex;
attribute vec3 aCenter;
attribute float aThresh;
varying vec3 vWPos;
${bloomFunctions}`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
{
  float lb = localBloomAt(transformed.xz, uIsletIndex);
  float pop = smoothstep(0.2 + aThresh, 0.5 + aThresh, lb);
  ${mode === 'blight' ? 'pop = 1.0 - pop;' : ''}
  transformed = aCenter + (transformed - aCenter) * pop;
}`
      )
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
{
  vec4 wp = vec4(transformed, 1.0);
  wp = modelMatrix * wp;
  vWPos = wp.xyz;
}`
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
${bloomUniformDecl}
uniform int uIsletIndex;
uniform float uRimStrength;
varying vec3 vWPos;
${bloomFunctions}`
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
${mode === 'blight' ? '' : 'diffuseColor.rgb = blightTint(diffuseColor.rgb, localBloomAt(vWPos.xz, uIsletIndex), vWPos.xz);'}`
      )
      .replace(
        'vec3 outgoingLight = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse + totalEmissiveRadiance;',
        `vec3 outgoingLight = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse + totalEmissiveRadiance;
{
  vec3 vd = normalize(vViewPosition);
  float rimF = 1.0 - clamp(dot(normalize(normal), vd), 0.0, 1.0);
  outgoingLight += vec3(1.0, 0.86, 0.68) * pow(rimF, 3.2) * uRimStrength * (0.35 + diffuseColor.rgb);
  outgoingLight = max(outgoingLight, diffuseColor.rgb * vec3(0.64, 0.63, 0.88) * 0.86);
}`
      );
  };
  mat.customProgramCacheKey = () => `reveal_${islet}_${mode}`;
  return mat;
}

/** Shared GLSL noise helpers for world shaders. */
export const glslNoise = /* glsl */ `
float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float hash31(vec3 p) {
  p = fract(p * vec3(123.34, 456.21, 321.12));
  p += dot(p, p.yzx + 45.32);
  return fract((p.x + p.y) * p.z);
}
${valueNoiseGLSL('vnoise', 'fbm')}`;

/** Palette uniforms + base ground colour shared by the ground mesh and grass roots. */
export const groundPaletteUniformDecl = /* glsl */ `
uniform vec3 uGrassLit;
uniform vec3 uGrassShade;
uniform vec3 uGrassTip;
uniform vec3 uBlight;
uniform vec3 uBlightGround;
uniform vec3 uBlightTip;
uniform vec3 uCrack;
`;

export const groundBaseFunctions = /* glsl */ `
vec2 rot2(vec2 p) {
  return vec2(0.8 * p.x - 0.6 * p.y, 0.6 * p.x + 0.8 * p.y);
}

vec3 groundBaseLush(vec2 p, vec2 pw, float nA) {
  float nB = fbm(rot2(pw * 1.07) * 0.32 + vec2(11.2, 4.4));
  float nC = fbm(rot2(p * 0.58 + vec2(6.0, 2.0)));
  vec3 lushShade = mix(uGrassShade, uGrassLit, 0.24);
  vec3 lushMid = mix(uGrassShade, uGrassLit, 0.68);
  vec3 lushLight = mix(uGrassLit, uGrassTip, 0.32);
  vec3 lush = mix(lushShade, lushMid, smoothstep(0.22, 0.56, nA));
  lush = mix(lush, lushLight, smoothstep(0.42, 0.74, nA * 0.55 + nB * 0.45) * 0.85);
  lush = mix(lush, lushMid * 1.03, smoothstep(0.5, 0.8, nC) * 0.22);
  lush *= 0.96 + 0.06 * nC + 0.025 * vnoise(rot2(p * 2.1));
  return lush;
}

vec3 groundBaseBlight(vec2 p, vec2 pw, float nA) {
  float nB = fbm(rot2(pw * 1.05) * 0.31 + vec2(11.2, 4.4));
  float nC = fbm(rot2(p * 0.56 + vec2(6.0, 2.0)));
  vec3 base = uBlightGround * (0.87 + 0.09 * nC);
  base = mix(base, mix(uBlightGround, vec3(0.66, 0.6, 0.78), 0.32), smoothstep(0.36, 0.7, nA) * 0.85);
  base = mix(base, uBlight * 0.72, smoothstep(0.5, 0.8, nB) * 0.34);
  base = mix(base, mix(uBlightGround, uBlight, 0.32), smoothstep(0.52, 0.82, nC) * 0.22);
  base *= 0.97 + 0.05 * nC + 0.02 * vnoise(rot2(p * 2.0));
  float crackRegion = smoothstep(0.46, 0.74, fbm(rot2(p * 0.27) + vec2(4.0, 9.0)));
  float c1 = abs(vnoise(pw * 1.45 + 5.0) * 2.0 - 1.0);
  float c2 = abs(vnoise(rot2(pw) * 2.3 + 11.0) * 2.0 - 1.0);
  float crack = (1.0 - smoothstep(0.0, 0.028, c1)) * crackRegion;
  crack += (1.0 - smoothstep(0.0, 0.022, c2)) * smoothstep(0.6, 0.84, fbm(rot2(p * 0.35) + vec2(9.0, 2.0))) * 0.42;
  crack = clamp(crack, 0.0, 1.0);
  float pulse = 0.58 + 0.22 * sin(uTime * 2.0 + p.x * 0.7 + p.y * 0.5);
  base += uCrack * crack * pulse * 0.7;
  return base;
}

vec3 groundBase(vec2 p, int idx) {
  float bloom = localBloomAt(p, idx);
  vec2 q = rot2(p);
  vec2 warp = vec2(fbm(q * 0.12 + vec2(1.7, 4.2)), fbm(rot2(q * 1.13) * 0.12 + vec2(8.3, 2.6))) * 3.0;
  vec2 pw = q + warp;
  float nA = fbm(pw * 0.17 + vec2(3.1, 1.7)) * 0.75 + fbm(rot2(pw * 1.4) * 0.23 + vec2(5.0, 9.0)) * 0.25;
  // Healed and blighted ground only meet along the healing wave.
  if (bloom >= 0.999) return groundBaseLush(p, pw, nA);
  vec3 blight = groundBaseBlight(p, pw, nA);
  if (bloom <= 0.001) return blight;
  return mix(blight, groundBaseLush(p, pw, nA), bloom);
}
`;

export function addFog(shader: THREE.ShaderMaterial): THREE.ShaderMaterial {
  shader.fog = true;
  return shader;
}
