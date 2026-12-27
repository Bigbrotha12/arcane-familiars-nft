import * as THREE from 'three';
import { LATE_CUT_GLSL, focusConeGLSL, focusFadeGLSL, getGradientMap } from '../toon.ts';
import { CAVES_UNIFORMS, caveBloomUniformDecl, caveFunctions, caveLightUniformDecl } from './uniforms.ts';

export interface CaveToonOptions {
  color?: number;
  vertexColors?: boolean;
  flatShading?: boolean;
  side?: THREE.Side;
  /** Terrace index for bloom wave and light dimming; -1 = unhooked background. */
  islet?: number;
  windAmp?: number;
  rim?: number;
  glowAttr?: boolean;
  glowStrength?: number;
  crystal?: boolean;
  emissiveStrength?: number;
  dimExempt?: boolean;
  transparent?: boolean;
  opacity?: number;
  depthWrite?: boolean;
  fog?: boolean;
  /** Dissolve where the prop would hide the player. */
  fadeNearFocus?: boolean;
}

export function createCaveToonMaterial(opts: CaveToonOptions = {}): THREE.MeshToonMaterial {
  const mat = new THREE.MeshToonMaterial({
    color: opts.color ?? 0xffffff,
    gradientMap: getGradientMap(),
    vertexColors: opts.vertexColors ?? false,
    side: opts.side ?? THREE.FrontSide,
    transparent: opts.transparent ?? false,
    opacity: opts.opacity ?? 1,
    depthWrite: opts.depthWrite ?? true,
    fog: opts.fog ?? true,
  });
  (mat as THREE.MeshToonMaterial & { flatShading: boolean }).flatShading = opts.flatShading ?? false;
  const islet = opts.islet ?? -1;
  const windAmp = opts.windAmp ?? 0;
  const rim = opts.rim ?? 0.18;
  const glowAttr = opts.glowAttr ?? false;
  const glowStrength = opts.glowStrength ?? 1.7;
  const crystal = opts.crystal ?? false;
  const emissiveStrength = opts.emissiveStrength ?? 1.55;
  const dimExempt = opts.dimExempt ?? false;
  const fade = opts.fadeNearFocus ?? false;

  if (glowAttr) mat.defines = { ...(mat.defines ?? {}), CAVE_AGLOW: 1 };
  if (crystal) mat.defines = { ...(mat.defines ?? {}), CAVE_CRYSTAL: 1 };

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = CAVES_UNIFORMS.uTime;
    shader.uniforms.uCenter = CAVES_UNIFORMS.uCenter;
    shader.uniforms.uIsletRadius = CAVES_UNIFORMS.uIsletRadius;
    shader.uniforms.uBloom = CAVES_UNIFORMS.uBloom;
    shader.uniforms.uFocus = CAVES_UNIFORMS.uFocus;
    shader.uniforms.uLightPos = CAVES_UNIFORMS.uLightPos;
    shader.uniforms.uDark = CAVES_UNIFORMS.uDark;
    shader.uniforms.uLightCount = CAVES_UNIFORMS.uLightCount;
    shader.uniforms.uFirePos = CAVES_UNIFORMS.uFirePos;
    shader.uniforms.uFireCount = CAVES_UNIFORMS.uFireCount;
    shader.uniforms.uIsletIndex = { value: islet };
    shader.uniforms.uWindAmp = { value: windAmp };
    shader.uniforms.uRimStrength = { value: rim };
    shader.uniforms.uGlowStrength = { value: glowStrength };
    shader.uniforms.uEmissiveStrength = { value: emissiveStrength };
    shader.uniforms.uDimExempt = { value: dimExempt ? 1.0 : 0.0 };

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
uniform float uTime;
uniform float uWindAmp;
varying vec3 vWPos;
${
  glowAttr
    ? `attribute float aGlow;
varying float vGlow;`
    : ''
}`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
${glowAttr ? 'vGlow = aGlow;' : ''}
if (uWindAmp > 0.0) {
  float wob = sin(uTime * 1.5 + position.x * 0.9 + position.z * 1.1 + position.y * 0.8)
    + 0.4 * sin(uTime * 2.7 + position.x * 1.9 - position.z * 1.5);
  transformed.x += wob * uWindAmp;
  transformed.z += wob * uWindAmp * 0.5;
  transformed.y += cos(uTime * 2.0 + position.x * 1.2) * uWindAmp * 0.25;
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
}`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
${caveBloomUniformDecl}
${caveLightUniformDecl}
uniform int uIsletIndex;
uniform float uRimStrength;
uniform float uGlowStrength;
uniform float uEmissiveStrength;
uniform float uDimExempt;
varying vec3 vWPos;
${glowAttr ? 'varying float vGlow;' : ''}
${caveFunctions}
${fade ? focusFadeGLSL + focusConeGLSL : ''}`
      )
      .replace('#include <dithering_fragment>', fade ? LATE_CUT_GLSL : '#include <dithering_fragment>')
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
${fade ? 'bool cutAway = focusConeCut(vWPos, gl_FragCoord.xy);' : ''}
{
  float lbc = caveLocalBloom(vWPos.xz, uIsletIndex);
  #ifdef CAVE_CRYSTAL
    diffuseColor.rgb = caveCrystalTint(diffuseColor.rgb, lbc);
  #else
    diffuseColor.rgb = caveTint(diffuseColor.rgb, lbc);
  #endif
}`
      )
      .replace(
        'vec3 outgoingLight = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse + totalEmissiveRadiance;',
        `vec3 outgoingLight = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse + totalEmissiveRadiance;
{
  float lb = caveLocalBloom(vWPos.xz, uIsletIndex);
  float dim = caveDimAt(vWPos.xz, uIsletIndex, lb);
  vec3 vd = normalize(vViewPosition);
  float rimF = 1.0 - clamp(dot(normalize(normal), vd), 0.0, 1.0);
  vec3 rimCol = mix(vec3(0.52, 0.6, 1.0), vec3(0.55, 0.96, 0.93), lb);
  outgoingLight += rimCol * pow(rimF, 3.0) * uRimStrength * (0.28 + diffuseColor.rgb) * mix(0.65, 1.2, lb);
  outgoingLight *= mix(1.0, dim, 1.0 - uDimExempt);
  outgoingLight = max(outgoingLight, diffuseColor.rgb * vec3(0.42, 0.47, 0.82) * 0.36 * dim);
  float flick = 0.72 + 0.28 * sin(uTime * 1.6 + vWPos.x * 0.8 + vWPos.y * 1.4 + vWPos.z * 0.6);
  #ifdef CAVE_CRYSTAL
    outgoingLight += diffuseColor.rgb * lb * uEmissiveStrength * flick * caveGlowAt(vWPos.xz);
  #endif
  #ifdef CAVE_AGLOW
    float gp = 0.65 + 0.35 * sin(uTime * 2.1 + vWPos.x * 1.2 + vWPos.z * 1.5);
    outgoingLight += diffuseColor.rgb * vec3(1.12, 1.16, 1.2) * vGlow * lb * uGlowStrength * gp * caveGlowAt(vWPos.xz);
  #endif
  float fire = caveFireAt(vWPos.xz);
  outgoingLight += diffuseColor.rgb * vec3(1.0, 0.55, 0.22) * fire * 0.55;
}`
      );
  };
  mat.customProgramCacheKey = () =>
    `caves_toon_${islet}_${opts.vertexColors ? 1 : 0}_${opts.flatShading ? 1 : 0}_${windAmp > 0 ? 1 : 0}_${
      glowAttr ? 1 : 0
    }_${crystal ? 1 : 0}_${dimExempt ? 1 : 0}_${opts.side ?? 0}_${opts.transparent ? 1 : 0}_${fade ? 1 : 0}`;
  return mat;
}
