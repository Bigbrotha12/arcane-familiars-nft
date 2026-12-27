import * as THREE from 'three';
import type { Surface } from '../forest/sculpt.ts';
import { LATE_CUT_GLSL, focusConeGLSL, focusFadeGLSL, getGradientMap } from '../toon.ts';
import { archiveNoiseGLSL, archiveStateGLSL, glslHex, stateUniforms } from './uniforms.ts';

/** What the prop shader paints on a surface built with `Sculpt`. */
export const PAINT = {
  plain: 0,
  marble: 1,
  wood: 2,
  brass: 3,
  coral: 4,
  /** Rows of book spines on a wall: `u` runs along it, `v` up, both in metres. */
  spines: 5,
  sand: 6,
  /** Paper or stone with letters on it. */
  letters: 7,
  cloth: 8,
} as const satisfies Record<string, Surface>;

export const HUES = {
  marble: 0xc9c0aa,
  marbleShade: 0xa39c8c,
  teal: 0x5f9995,
  tealDeep: 0x2f6a72,
  brass: 0xc79a4c,
  wood: 0x8a5a44,
  woodDark: 0x5f3e3a,
  paper: 0xe6dabd,
  sand: 0xc4b088,
} as const;

export interface PropMaterialOptions {
  /** Hall whose healing tints the surface; -1 follows the sea around the player. */
  islet: number;
  fadeNearFocus?: boolean;
  /** Rises out of the deep with `uProgress`; `aRise` holds each vertex's turn. Bridges only. */
  rise?: THREE.IUniform<number>;
}

/** The one material for everything solid; `aSurf.x` picks what is painted. */
export function createPropMaterial(opts: PropMaterialOptions): THREE.MeshToonMaterial {
  const mat = new THREE.MeshToonMaterial({ gradientMap: getGradientMap(), vertexColors: true });
  const fade = opts.fadeNearFocus ?? false;
  const rise = opts.rise;
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, stateUniforms());
    shader.uniforms.uIsletIndex = { value: opts.islet };
    if (rise) shader.uniforms.uProgress = rise;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
attribute vec3 aSurf;
attribute vec2 aPaint;
varying vec3 vSurf;
varying vec2 vPaint;
varying vec3 vWPos;
varying vec3 vWNrm;
${rise ? 'uniform float uProgress;\nattribute float aRise;\nvarying float vGrow;' : ''}`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
vSurf = aSurf;
vPaint = aPaint;
${
  rise
    ? `{
  float t = clamp((uProgress - aRise * 0.74) / 0.26, 0.0, 1.0);
  float back = t - 1.0;
  vGrow = t;
  transformed.y -= (-2.4 * back * back * back - 1.4 * back * back) * 5.0;
}`
    : ''
}`
      )
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
vWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
vWNrm = normalize(mat3(modelMatrix) * normal);`
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform int uIsletIndex;
varying vec3 vSurf;
varying vec2 vPaint;
varying vec3 vWPos;
varying vec3 vWNrm;
${rise ? 'varying float vGrow;' : ''}
${archiveNoiseGLSL}
${archiveStateGLSL}
${paintGLSL}
${fade ? `uniform vec3 uFocus;\n${focusFadeGLSL}\n${focusConeGLSL}` : ''}`
      )
      .replace('#include <dithering_fragment>', fade ? LATE_CUT_GLSL : '#include <dithering_fragment>')
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
${fade ? 'bool cutAway = focusConeCut(vWPos, gl_FragCoord.xy);' : ''}
${rise ? 'if (vGrow <= 0.0) discard;' : ''}
float heal = uIsletIndex < 0 ? uSkyBloom : archiveBloom(vWPos.xz, uIsletIndex);
diffuseColor.rgb = archiveTint(paintSurface(diffuseColor.rgb), heal);`
      )
      .replace(
        'vec3 outgoingLight = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse + totalEmissiveRadiance;',
        `vec3 outgoingLight = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse + totalEmissiveRadiance;
{
  vec3 n = normalize(vWNrm);
  vec3 toCam = normalize(cameraPosition - vWPos);
  float edge = pow(1.0 - clamp(dot(n, toCam), 0.0, 1.0), 3.0);
  outgoingLight += mix(${glslHex(0x9fe0e0)}, ${glslHex(0xffdf9c)}, uDawn) * edge * (0.08 + 0.2 * heal) * (1.0 - 0.7 * uNight) * (0.3 + diffuseColor.rgb);
  if (int(vSurf.x + 0.5) == 3) {
    // polished brass: a band of sky and a warm spark that wander with the eye
    vec3 r = reflect(-toCam, n);
    float sky = smoothstep(0.35, 0.8, r.y) * 0.5 + smoothstep(0.93, 0.99, dot(r, normalize(vec3(-0.42, 0.8, 0.43)))) * 1.2;
    outgoingLight += ${glslHex(0xffe0a0)} * sky * (0.12 + 0.5 * heal);
  }
  // sunlight that came through the waves plays over everything that faces up
  float play = caustics(vWPos.xz * 0.9 + vWPos.y * 0.35, uTime) * heal * smoothstep(-0.1, 0.7, n.y);
  outgoingLight += outgoingLight * play * 0.42 * (1.0 - 0.6 * uNight);
  float flicker = 0.93 + 0.07 * sin(uTime * 1.3 + vWPos.x * 1.3 + vWPos.z * 1.9);
  outgoingLight += vColor.rgb * vPaint.y * (0.22 + 0.78 * heal) * (1.0 + 0.6 * uNight) * flicker;
  outgoingLight = mix(outgoingLight, outgoingLight * vec3(1.22, 1.04, 0.8), uDawn * 0.7);
  outgoingLight = sinkInto(outgoingLight, vWPos.y);
}`
      );
  };
  mat.customProgramCacheKey = () => `archive_prop_${fade ? 1 : 0}_${rise ? 1 : 0}`;
  return mat;
}

/** Spine colours, by a number from 0 to 1. The same ones as in `books.ts`. */
export const spineColorGLSL = /* glsl */ `
vec3 spineColor(float h) {
  if (h < 0.17) return ${glslHex(0x2f7a80)};
  if (h < 0.32) return ${glslHex(0xc4685a)};
  if (h < 0.46) return ${glslHex(0xd8c79c)};
  if (h < 0.58) return ${glslHex(0xc8964a)};
  if (h < 0.7) return ${glslHex(0x3f5a86)};
  if (h < 0.8) return ${glslHex(0x7a4a68)};
  if (h < 0.9) return ${glslHex(0x6aa38a)};
  return ${glslHex(0x8f4a48)};
}
`;

const paintGLSL = /* glsl */ `
${spineColorGLSL}
vec3 paintMarble(vec3 base, vec2 uv) {
  float cloud = forestFbm(uv * 0.55 + vWPos.xz * 0.21);
  float vein = abs(forestFbm(uv * vec2(0.9, 0.6) + vWPos.zx * 0.3 + 5.0) * 2.0 - 1.0);
  vec3 c = base * (0.86 + 0.26 * cloud);
  c = mix(c, base * vec3(0.7, 0.74, 0.76), (1.0 - smoothstep(0.0, 0.07, vein)) * 0.45);
  return c;
}
vec3 paintWood(vec3 base, vec2 uv) {
  float grain = forestNoise(vec2(uv.x * 0.9 + forestNoise(uv * 0.6) * 1.4, uv.y * 7.0));
  vec3 c = base * (0.82 + 0.32 * grain);
  return mix(c, base * 0.6, (1.0 - smoothstep(0.0, 0.16, abs(grain - 0.45))) * 0.3);
}
vec3 paintSpines(vec2 uv) {
  float rowH = 1.15;
  float row = floor(uv.y / rowH);
  float y = uv.y / rowH - row;
  float cell = 0.36;
  float q = uv.x / cell + forestHash(vec2(row, 5.0)) * 9.0;
  float id = floor(q);
  float x = q - id;
  // neighbours trade width, so that no two books are equally thick
  float cut = 0.12 + 0.3 * forestHash(vec2(id, row));
  if (x < cut) {
    id -= 1.0;
    x += 1.0;
  }
  float next = 1.12 + 0.3 * forestHash(vec2(id + 1.0, row));
  float w = (x - cut) / max(0.2, next - cut);
  float h = forestHash(vec2(id * 1.7 + 3.0, row * 2.3 + 1.0));
  float tall = 0.66 + 0.26 * forestHash(vec2(id + 11.0, row + 7.0));
  vec3 c = spineColor(h) * (0.7 + 0.4 * sin(clamp(w, 0.0, 1.0) * 3.14159));
  float band = step(abs(y - 0.24), 0.018) + step(abs(y - tall + 0.12), 0.018);
  c = mix(c, ${glslHex(0xe2c07a)}, min(1.0, band) * 0.75);
  if (y > tall || forestHash(vec2(id, row + 40.0)) > 0.94) c = ${glslHex(0x2c3038)};
  if (y < 0.09) c = ${glslHex(0x7c5344)} * (0.8 + 0.4 * smoothstep(0.02, 0.09, y));
  return c;
}
vec3 paintSurface(vec3 base) {
  int kind = int(vSurf.x + 0.5);
  vec2 uv = vSurf.yz;
  vec3 n = normalize(vWNrm);
  vec3 c = base;
  if (kind == 1) c = paintMarble(base, uv);
  else if (kind == 2) c = paintWood(base, uv);
  else if (kind == 3) c = base * (0.82 + 0.24 * forestNoise(uv * 3.0)) * (0.8 + 0.2 * n.y);
  else if (kind == 4) {
    float pore = forestNoise(uv * 11.0 + vWPos.xz * 5.0);
    c = base * (0.8 + 0.3 * forestFbm(vWPos.xz * 1.4 + vWPos.y)) * (0.86 + 0.26 * pore);
  } else if (kind == 5) c = paintSpines(uv);
  else if (kind == 6) c = base * (0.86 + 0.2 * forestFbm(vWPos.xz * 1.3)) * (0.95 + 0.1 * forestNoise(vWPos.xz * 14.0));
  else if (kind == 7) {
    c = base * (0.92 + 0.14 * forestFbm(uv * 1.2));
    vec2 q = uv / vec2(0.3, 0.44);
    vec2 id = floor(q);
    float ink = glyph(q - id - 0.5, forestHash(id + 2.0), 0.055, 0.04) * step(0.18, forestHash(id + 9.0));
    c = mix(c, ${glslHex(0x2f6a72)}, ink * 0.62);
  } else if (kind == 8) c = base * (0.88 + 0.2 * forestNoise(uv * vec2(16.0, 5.0)));
  if (vPaint.x > 0.001) {
    // sand and green sea dust that settled on what faces up
    float grain = forestFbm(vWPos.xz * 1.3 + vWPos.y);
    float sits = smoothstep(0.5, 0.75, n.y * 0.5 + (grain - 0.5) * 1.2 + vPaint.x * 0.55);
    c = mix(c, mix(${glslHex(0x7fa88e)}, ${glslHex(0xc4b088)}, smoothstep(0.35, 0.65, grain)), sits * min(1.0, vPaint.x * 1.6));
  }
  return c;
}
`;
