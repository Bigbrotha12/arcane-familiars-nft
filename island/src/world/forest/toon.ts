import * as THREE from 'three';
import { LATE_CUT_GLSL, focusConeGLSL, focusFadeGLSL, getGradientMap } from '../toon.ts';
import { forestNoiseGLSL, forestStateGLSL, glslHex, stateUniforms } from './uniforms.ts';

export interface ForestToonOptions {
  /** Clearing whose healing tints the surface; -1 follows the sky, for what stands between clearings. */
  islet: number;
  fadeNearFocus?: boolean;
  /** Rises out of the mist with `uProgress`; `aRise` holds each vertex's turn. Bridges only. */
  rise?: THREE.IUniform<number>;
}

/** The one material for wood, fungus, stone and snow built with `Sculpt`; `aSurf.x` picks what is painted. */
export function createForestMaterial(opts: ForestToonOptions): THREE.MeshToonMaterial {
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
  float t = clamp((uProgress - aRise * 0.7) / 0.3, 0.0, 1.0);
  float back = t - 1.0;
  float eased = 1.0 + 2.4 * back * back * back + 1.4 * back * back;
  vGrow = t;
  transformed.y -= (1.0 - eased) * 6.5;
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
${forestNoiseGLSL}
${forestStateGLSL}
${paintGLSL}
${fade ? `uniform vec3 uFocus;\n${focusFadeGLSL}\n${focusConeGLSL}` : ''}`
      )
      .replace('#include <dithering_fragment>', fade ? LATE_CUT_GLSL : '#include <dithering_fragment>')
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
${fade ? 'bool cutAway = focusConeCut(vWPos, gl_FragCoord.xy);' : ''}
${rise ? 'if (vGrow <= 0.0) discard;' : ''}
float heal = uIsletIndex < 0 ? uSkyBloom : forestBloom(vWPos.xz, uIsletIndex);
diffuseColor.rgb = forestTint(paintSurface(diffuseColor.rgb, heal), heal);`
      )
      .replace(
        'vec3 outgoingLight = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse + totalEmissiveRadiance;',
        `vec3 outgoingLight = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse + totalEmissiveRadiance;
{
  vec3 n = normalize(vWNrm);
  vec3 toCam = normalize(cameraPosition - vWPos);
  float edge = pow(1.0 - clamp(dot(n, toCam), 0.0, 1.0), 3.0);
  // a silver edge towards the moon
  outgoingLight += ${glslHex(0xc4d6f2)} * edge * (1.0 - smoothstep(-0.7, 0.1, n.x)) * (0.1 + 0.34 * heal + 0.2 * uMoon) * (1.0 - 0.75 * uNight) * (0.3 + diffuseColor.rgb);
  float flicker = 0.88 + 0.12 * sin(uTime * 1.7 + vWPos.x * 1.3 + vWPos.z * 1.9);
  outgoingLight += vColor.rgb * vPaint.y * max(heal, uNight) * (1.0 + 0.6 * uNight) * flicker;
  // what stands in the mist fades into it
  float sunk = (1.0 - smoothstep(-21.0, -3.0, vWPos.y));
  outgoingLight = mix(outgoingLight, mix(${glslHex(0x6d827d)}, ${glslHex(0x7f92b4)}, uSkyBloom) * mix(vec3(1.0), vec3(0.2, 0.28, 0.44), uNight), sunk);
}`
      );
  };
  mat.customProgramCacheKey = () => `forest_toon_${fade ? 1 : 0}_${rise ? 1 : 0}`;
  return mat;
}

const paintGLSL = /* glsl */ `
vec3 paintBirch(vec3 base, vec2 uv) {
  float soft = forestFbm(vec2(uv.x * 0.9, uv.y * 0.35) + 3.0);
  vec3 c = base * (0.8 + 0.3 * soft);
  // pale peeled bands, dark breathing slits lying across the trunk, a few big scars
  float band = forestNoise(vec2(uv.x * 0.22 + 7.0, uv.y * 1.15));
  c = mix(c, base * vec3(1.05, 0.95, 0.88), smoothstep(0.55, 0.8, band) * 0.45);
  float row = floor(uv.y * 3.2 + 0.7 * forestNoise(vec2(uv.x * 0.5, uv.y * 0.4)));
  float inRow = fract(uv.y * 3.2 + 0.7 * forestNoise(vec2(uv.x * 0.5, uv.y * 0.4)));
  float slit = forestNoise(vec2(uv.x * 1.3 + row * 5.3, row * 2.7));
  float dash = smoothstep(0.68, 0.8, slit) * smoothstep(0.1, 0.3, inRow) * (1.0 - smoothstep(0.5, 0.72, inRow));
  c = mix(c, ${glslHex(0x3c3444)}, dash * 0.72);
  float scar = smoothstep(0.74, 0.84, forestFbm(vec2(uv.x * 0.42 + 11.0, uv.y * 0.55)));
  return mix(c, ${glslHex(0x453a48)}, scar * 0.7);
}
vec3 paintOak(vec3 base, vec2 uv) {
  float bend = forestNoise(uv * vec2(0.5, 0.25)) * 1.2;
  float ridge = abs(forestNoise(vec2(uv.x * 2.1 + bend, uv.y * 0.13)) * 2.0 - 1.0);
  float fine = abs(forestNoise(vec2(uv.x * 5.2 + bend * 2.0, uv.y * 0.34 + 4.0)) * 2.0 - 1.0);
  vec3 c = base * (0.84 + 0.3 * forestFbm(uv * vec2(0.7, 0.3)));
  c = mix(c, base * 0.52, 1.0 - smoothstep(0.02, 0.2, ridge));
  c = mix(c, base * 0.7, (1.0 - smoothstep(0.02, 0.16, fine)) * 0.5);
  return mix(c, base * vec3(1.35, 1.28, 1.25), smoothstep(0.55, 0.95, ridge) * 0.4);
}
vec3 paintCut(vec3 base, vec2 uv) {
  float a = atan(uv.y, uv.x);
  float r = length(uv) * (1.0 + 0.05 * sin(a * 3.0 + 1.0) + 0.03 * sin(a * 7.0));
  float ring = abs(fract(r * 5.2 + 0.4 * forestNoise(uv * 1.3)) - 0.5) * 2.0;
  vec3 c = base * (0.86 + 0.24 * forestFbm(uv * 1.4));
  c = mix(c, base * 0.66, (1.0 - smoothstep(0.1, 0.42, ring)) * 0.55);
  float crack = abs(fract(a * 1.1 + 0.3 * forestNoise(vec2(r * 2.0, 3.0))) - 0.5);
  return mix(c, base * 0.45, (1.0 - smoothstep(0.004, 0.03, crack)) * smoothstep(0.2, 0.8, r) * 0.6);
}
vec3 paintFungus(vec3 base, vec2 uv) {
  float ring = 0.5 + 0.5 * sin(uv.y * 26.0 + 2.2 * forestNoise(uv * 3.0));
  vec3 c = base * (0.8 + 0.28 * ring);
  return mix(c, ${glslHex(0xf2dfc0)}, smoothstep(0.55, 0.9, ring) * 0.22);
}
/** A thatch of leaves: two layers of overlapping blades, each with its own tone and a shadow below. */
vec3 paintLeaves(vec3 base, vec2 p, vec3 n) {
  vec3 c = base * 0.5;
  for (int layer = 0; layer < 2; layer++) {
    float fl = float(layer);
    vec2 q = (layer == 0 ? p : forestRot(p) + 3.3) * 2.1;
    vec2 ip = floor(q);
    for (int j = -1; j <= 1; j++) {
      for (int i = -1; i <= 1; i++) {
        vec2 id = ip + vec2(float(i), float(j));
        vec2 h = forestHash2(id + fl * 31.0);
        vec2 v = q - id - 0.5 - (h - 0.5) * 0.7;
        float a = h.x * 19.0 + h.y * 7.0;
        v = vec2(cos(a) * v.x + sin(a) * v.y, cos(a) * v.y - sin(a) * v.x);
        float t = clamp(v.x / 0.82, -1.0, 1.0);
        float w = 0.4 * (1.0 - t * t) * (1.0 - 0.35 * t);
        float under = 1.0 - smoothstep(w, w + 0.12, abs(v.y + 0.05));
        c = mix(c, c * 0.72, under);
        if (abs(v.y) < w) {
          vec3 leaf = base * (0.74 + 0.4 * h.x + 0.16 * fl) * (0.9 + 0.2 * smoothstep(-0.2, 0.2, v.y));
          c = mix(leaf, leaf * 1.3, 1.0 - smoothstep(0.02, 0.06, abs(v.y)));
        }
      }
    }
  }
  return c * (0.62 + 0.45 * smoothstep(-0.2, 0.9, n.y));
}
vec3 paintSurface(vec3 base, float heal) {
  int kind = int(vSurf.x + 0.5);
  vec2 uv = vSurf.yz;
  vec3 n = normalize(vWNrm);
  vec3 c = base;
  if (kind == 1) c = paintBirch(base, uv);
  else if (kind == 2) c = paintOak(base, uv);
  else if (kind == 3) c = paintCut(base, uv);
  else if (kind == 4) c = paintFungus(base, uv);
  else if (kind == 5) c = base * (0.92 + 0.12 * forestFbm(vWPos.xz * 1.7 + vWPos.y));
  else if (kind == 6) c = base * (0.78 + 0.4 * forestFbm(vWPos.xz * 1.1 + vWPos.yy * vec2(0.9, 0.4)));
  else if (kind == 7) {
    // the floor's cushions, unrolled over the edge
    vec2 p = vWPos.xz - n.xz * vWPos.y * 1.1;
    vec2 warp = (vec2(forestFbm(p * 0.8 + 1.7), forestFbm(p * 0.8 + 8.1)) - 0.5) * 0.9;
    vec2 mid;
    vec2 id;
    float crease = cushion(p + warp, 1.15, mid, id);
    float strokes = forestNoise(vec2(uv.x * 6.0, vWPos.y * 2.2 + uv.x * 0.7));
    float nap = forestNoise(p * 7.0);
    c = base * (0.8 + 0.3 * forestFbm(p * 0.5)) * (0.9 + 0.2 * forestHash(id)) * (0.9 + 0.2 * nap);
    c *= 1.0 + 0.24 * dot(normalize(mid + 0.0001), vec2(-0.684, 0.729)) * (1.0 - smoothstep(0.05, 0.45, crease));
    c = mix(c, base * vec3(0.5, 0.6, 0.68), (1.0 - smoothstep(0.0, 0.12, crease + (strokes - 0.5) * 0.12)) * 0.75);
    c *= mix(vec3(1.0), vec3(0.72, 0.8, 0.95), heal);
    // strands that hang down where it turns over
    float hang = 1.0 - smoothstep(-0.25, 0.45, n.y);
    c *= 1.0 + (strokes - 0.55) * 0.75 * hang;
    c = mix(c, base * 1.3, smoothstep(0.66, 0.9, nap) * 0.3 * (1.0 - hang));
  } else if (kind == 8) c = paintLeaves(base, vec2(vWPos.x, vWPos.z - vWPos.y * 0.9), n);
  if (vPaint.x > 0.001) {
    float grain = forestFbm(vWPos.xz * 1.6 + vWPos.y * vec2(0.9, 1.1));
    float tuft = forestNoise(vWPos.xz * 8.0 + vWPos.y * vec2(5.0, 6.0));
    float sits = smoothstep(0.38, 0.62, n.y * 0.55 + (grain - 0.5) * 1.3 + vPaint.x * 0.6 - 0.12 + (tuft - 0.5) * 0.16);
    vec3 moss = mix(${glslHex(0x48706c)}, ${glslHex(0x799b8d)}, smoothstep(0.25, 0.8, grain + n.y * 0.25));
    moss *= 0.9 + 0.22 * tuft;
    c = mix(c, moss, sits * min(1.0, vPaint.x * 1.8));
  }
  return c;
}
`;
