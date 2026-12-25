import * as THREE from 'three';
import { NOISE_TEXTURE_UNIFORM } from '../noiseTexture.ts';
import { LATE_CUT_GLSL, focusConeGLSL, focusFadeGLSL, getGradientMap } from '../toon.ts';
import { EMBER_UNIFORMS, emberBloomUniformDecl, emberFunctions, emberNoiseGLSL, glslHex } from './uniforms.ts';

export interface EmberToonOptions {
  color?: number;
  vertexColors?: boolean;
  flatShading?: boolean;
  side?: THREE.Side;
  /** Terrace index for blight/heal tint and glow; -1 = untinted. */
  islet?: number;
  rim?: number;
  glowAttr?: boolean;
  glowStrength?: number;
  ashDust?: number;
  transparent?: boolean;
  opacity?: number;
  depthWrite?: boolean;
  fog?: boolean;
  /** Dissolve where the prop would hide the player. */
  fadeNearFocus?: boolean;
}

export function createEmberToonMaterial(opts: EmberToonOptions = {}): THREE.MeshToonMaterial {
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
  const rim = opts.rim ?? 0.2;
  const glowAttr = opts.glowAttr ?? false;
  const glowStrength = opts.glowStrength ?? 1.5;
  const ashDust = opts.ashDust ?? 0.65;
  const fade = opts.fadeNearFocus ?? false;
  const anyIslet = islet === -2;
  const tint = islet >= 0 || anyIslet;
  const lbExpr = anyIslet ? 'emberLocalBloomAny(vWPos.xz)' : 'emberLocalBloom(vWPos.xz, uIsletIndex)';

  if (glowAttr) mat.defines = { ...(mat.defines ?? {}), EMBER_AGLOW: 1 };

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uNoiseTex = NOISE_TEXTURE_UNIFORM;
    shader.uniforms.uTime = EMBER_UNIFORMS.uTime;
    shader.uniforms.uCenter = EMBER_UNIFORMS.uCenter;
    shader.uniforms.uIsletRadius = EMBER_UNIFORMS.uIsletRadius;
    shader.uniforms.uBloom = EMBER_UNIFORMS.uBloom;
    shader.uniforms.uFocus = EMBER_UNIFORMS.uFocus;
    shader.uniforms.uIsletIndex = { value: islet };
    shader.uniforms.uRimStrength = { value: rim };
    shader.uniforms.uGlowStrength = { value: glowStrength };
    shader.uniforms.uAshDust = { value: ashDust };

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vWPos;
varying vec3 vWNrm;
${glowAttr ? 'attribute float aGlow;\nvarying float vGlow;' : ''}`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
${glowAttr ? 'vGlow = aGlow;' : ''}`
      )
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
{
  vec4 wp = vec4(transformed, 1.0);
  vec3 wn = normal;
  #ifdef USE_INSTANCING
    wp = instanceMatrix * wp;
    wn = mat3(instanceMatrix) * wn;
  #endif
  wp = modelMatrix * wp;
  vWPos = wp.xyz;
  vWNrm = normalize(mat3(modelMatrix) * wn);
}`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
${emberBloomUniformDecl}
uniform int uIsletIndex;
uniform float uRimStrength;
uniform float uGlowStrength;
uniform float uAshDust;
varying vec3 vWPos;
varying vec3 vWNrm;
${glowAttr ? 'varying float vGlow;' : ''}
${emberNoiseGLSL}
${emberFunctions}
${fade ? 'uniform vec3 uFocus;' + focusFadeGLSL + focusConeGLSL : ''}`
      )
      .replace('#include <dithering_fragment>', fade ? LATE_CUT_GLSL : '#include <dithering_fragment>')
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
${fade ? 'bool cutAway = focusConeCut(vWPos, gl_FragCoord.xy);' : ''}
${
  tint
    ? `{
  float lb = ${lbExpr};
  diffuseColor.rgb = emberTint(diffuseColor.rgb, lb);
  float ashAmt = smoothstep(0.2, 0.9, vWNrm.y) * (1.0 - lb);
  ashAmt *= 0.4 + 0.6 * emberFbm(vWPos.xz * 1.15 + vec2(3.0, 7.0));
  diffuseColor.rgb = mix(diffuseColor.rgb, ${glslHex(0x8e869c)}, ashAmt * uAshDust);
}`
    : ''
}`
      )
      .replace(
        'vec3 outgoingLight = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse + totalEmissiveRadiance;',
        `vec3 outgoingLight = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse + totalEmissiveRadiance;
${
  tint
    ? `{
  float lb = ${lbExpr};
  vec3 vd = normalize(vViewPosition);
  float rimF = 1.0 - clamp(dot(normalize(normal), vd), 0.0, 1.0);
  vec3 rimCol = mix(${glslHex(0x9a8cc4)}, ${glslHex(0xffc89a)}, lb);
  outgoingLight += rimCol * pow(rimF, 3.0) * uRimStrength * (0.3 + diffuseColor.rgb) * mix(0.6, 1.05, lb);
  #ifdef EMBER_AGLOW
    float gp = 0.72 + 0.28 * sin(uTime * 2.1 + vWPos.x * 1.2 + vWPos.z * 1.5);
    outgoingLight += (diffuseColor.rgb * 0.5 + vec3(0.42)) * emberGlowColor(lb) * vGlow * uGlowStrength * gp;
  #endif
}`
    : ''
}`
      );
  };
  mat.customProgramCacheKey = () =>
    `ember_toon_${anyIslet ? 'any' : islet}_${opts.vertexColors ? 1 : 0}_${opts.flatShading ? 1 : 0}_${glowAttr ? 1 : 0}_${opts.side ?? 0}_${opts.transparent ? 1 : 0}_${fade ? 1 : 0}`;
  return mat;
}
