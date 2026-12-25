import * as THREE from 'three';
import { NOISE_TEXTURE_UNIFORM } from '../noiseTexture.ts';
import { LATE_CUT_GLSL, focusConeGLSL, focusFadeGLSL, getGradientMap } from '../toon.ts';
import { FROST_UNIFORMS, frostBloomUniformDecl, frostFunctions, frostNoiseGLSL, glslHex } from './uniforms.ts';

export interface FrostToonOptions {
  color?: number;
  vertexColors?: boolean;
  flatShading?: boolean;
  side?: THREE.Side;
  /** Terrace index for stopped/awake tint; -1 = untinted, -2 = nearest terrace. */
  islet?: number;
  rim?: number;
  glowAttr?: boolean;
  glowStrength?: number;
  snowDust?: number;
  transparent?: boolean;
  opacity?: number;
  depthWrite?: boolean;
  fog?: boolean;
  fadeNearFocus?: boolean;
  /** Bend with wind in the vertex shader; attribute aWind holds the weight. */
  windAttr?: boolean;
  /** Tint by the sky's dawn/dusk state instead of a terrace. */
  skyTint?: boolean;
  /** Translucent ice body: deep blue-green core, inner cracks and bright fresnel edge. */
  ice?: boolean;
}

export function createFrostToonMaterial(opts: FrostToonOptions = {}): THREE.MeshToonMaterial {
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
  const rim = opts.rim ?? 0.22;
  const glowAttr = opts.glowAttr ?? false;
  const glowStrength = opts.glowStrength ?? 1.5;
  const snowDust = opts.snowDust ?? 0.55;
  const fade = opts.fadeNearFocus ?? false;
  const anyIslet = islet === -2;
  const skyTint = opts.skyTint ?? false;
  const tint = islet >= 0 || anyIslet || skyTint;
  const ice = opts.ice ?? false;
  const lbExpr = skyTint
    ? 'uSkyBloom'
    : anyIslet
      ? 'frostLocalBloomAny(vWPos.xz)'
      : 'frostLocalBloom(vWPos.xz, uIsletIndex)';

  if (glowAttr) mat.defines = { ...(mat.defines ?? {}), FROST_AGLOW: 1 };

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uNoiseTex = NOISE_TEXTURE_UNIFORM;
    shader.uniforms.uTime = FROST_UNIFORMS.uTime;
    shader.uniforms.uClock = FROST_UNIFORMS.uClock;
    shader.uniforms.uCenter = FROST_UNIFORMS.uCenter;
    shader.uniforms.uIsletRadius = FROST_UNIFORMS.uIsletRadius;
    shader.uniforms.uBloom = FROST_UNIFORMS.uBloom;
    shader.uniforms.uFocus = FROST_UNIFORMS.uFocus;
    shader.uniforms.uIsletIndex = { value: islet };
    shader.uniforms.uRimStrength = { value: rim };
    shader.uniforms.uGlowStrength = { value: glowStrength };
    shader.uniforms.uSnowDust = { value: snowDust };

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
${frostBloomUniformDecl}
uniform int uIsletIndex;
uniform float uRimStrength;
uniform float uGlowStrength;
uniform float uSnowDust;
varying vec3 vWPos;
varying vec3 vWNrm;
${glowAttr ? 'varying float vGlow;' : ''}
${frostNoiseGLSL}
${frostFunctions}
${fade ? 'uniform vec3 uFocus;\n' + focusFadeGLSL + focusConeGLSL : ''}`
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
  diffuseColor.rgb = frostTint(diffuseColor.rgb, lb);
  float snowAmt = smoothstep(0.28, 0.92, vWNrm.y) * uSnowDust;
  snowAmt *= 0.35 + 0.65 * frostFbm(vWPos.xz * 1.15 + vec2(3.0, 7.0));
  vec3 capCol = mix(${glslHex(0xc4d0e8)}, ${glslHex(0xf0f5fd)}, lb);
  diffuseColor.rgb = mix(diffuseColor.rgb, capCol, snowAmt);
}`
    : ''
}${
          ice
            ? `{
  float lb = ${lbExpr};
  vec3 vdirIce = normalize(cameraPosition - vWPos);
  vec3 iceN = gl_FrontFacing ? vWNrm : -vWNrm;
  float fres = 1.0 - clamp(dot(normalize(iceN), vdirIce), 0.0, 1.0);
  vec3 deepIce = ${glslHex(0x2f7a96)};
  vec3 midIce = ${glslHex(0x5fb3cf)};
  vec3 paleIce = ${glslHex(0xc8ecfa)};
  float upF = clamp(iceN.y * 0.5 + 0.5, 0.0, 1.0);
  float body = 0.5 + 0.5 * frostFbm(vWPos.xz * 1.3 + vWPos.y * vec2(0.7, 0.5));
  vec3 iceTone = mix(deepIce, midIce, smoothstep(0.2, 0.75, body + upF * 0.35));
  iceTone = mix(iceTone, paleIce, smoothstep(0.72, 1.0, body) * 0.35 + upF * 0.18);
  iceTone = frostTint(iceTone, lb);
  float lum0 = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
  diffuseColor.rgb = mix(diffuseColor.rgb, iceTone * (0.9 + lum0 * 0.8), 0.62);
  vec2 iq = vec2(vWPos.x + vWPos.y * 0.62, vWPos.z - vWPos.y * 0.48) * 1.35;
  float ck = 1.0 - abs(frostFbm(iq) * 2.0 - 1.0);
  float ck2 = 1.0 - abs(frostNoise(iq * 2.7 + 3.1) * 2.0 - 1.0);
  float cracks = smoothstep(0.93, 0.995, ck) + smoothstep(0.95, 0.998, ck2) * 0.55;
  diffuseColor.rgb = mix(diffuseColor.rgb, mix(paleIce, ${glslHex(0xeaf7ff)}, lb), clamp(cracks, 0.0, 1.0) * 0.55);
  diffuseColor.rgb = mix(diffuseColor.rgb, mix(${glslHex(0xb8e0f0)}, ${glslHex(0xfff0e0)}, lb * 0.5), pow(fres, 2.6) * 0.34);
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
  vec3 rimCol = frostRimColor(lb);
  outgoingLight += rimCol * pow(rimF, 3.0) * uRimStrength * (0.25 + diffuseColor.rgb) * mix(0.55, 1.05, lb);
  #ifdef FROST_AGLOW
    float gp = 0.72 + 0.28 * sin(uClock[max(uIsletIndex, 0)] * 2.1 + vWPos.x * 1.2 + vWPos.z * 1.5);
    vec3 glowCol = mix(${glslHex(0xa9b8ff)}, ${glslHex(0xffb060)}, lb);
    outgoingLight += (diffuseColor.rgb * 0.5 + vec3(0.35)) * glowCol * vGlow * uGlowStrength * gp;
  #endif
}`
    : ''
}${
          ice
            ? `{
  float lb = ${lbExpr};
  vec3 vdirIce = normalize(cameraPosition - vWPos);
  vec3 iceN = gl_FrontFacing ? vWNrm : -vWNrm;
  float fres = 1.0 - clamp(dot(normalize(iceN), vdirIce), 0.0, 1.0);
  vec3 thru = mix(${glslHex(0xa6c8e8)}, ${glslHex(0xffe6c8)}, lb * 0.85);
  outgoingLight += thru * (0.01 + 0.03 * pow(fres, 2.0) + 0.018 * smoothstep(0.3, 0.9, iceN.y)) * mix(0.6, 1.0, lb);
}`
            : ''
        }`
      );
  };
  mat.customProgramCacheKey = () =>
    `frost_toon_${skyTint ? 'sky' : anyIslet ? 'any' : islet}_${opts.vertexColors ? 1 : 0}_${opts.flatShading ? 1 : 0}_${glowAttr ? 1 : 0}_${opts.side ?? 0}_${opts.transparent ? 1 : 0}_${fade ? 1 : 0}_${snowDust > 0 ? 1 : 0}_${ice ? 1 : 0}`;
  return mat;
}
