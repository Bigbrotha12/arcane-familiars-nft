import * as THREE from 'three';
import type { Game } from '../game/sim.ts';
import type { CavesRule } from '../game/caves/rule.ts';
import type { StalactiteView } from '../game/caves/hazards.ts';
import { DARK } from '../game/second/tuning.ts';
import { RULE_TUNING } from '../game/caves/tuning-rule.ts';
import { CAVES_ECHO } from '../world/caves/layout.ts';
import { mulberry32 } from '../game/util.ts';
import {
  ColorWriter,
  TAU,
  TriWriter,
  addRockLumpPublic,
  addShardPublic,
  buildCrystalClusterGeometry,
  clamp,
  createPropMaterial,
  disposeRoot,
  hash01,
  makeInstanced,
  quadGeometry,
  smoothstep,
  type StageViews,
  type ViewDeps,
} from './common.ts';
import { MoteField } from './particles.ts';

export type { StageViews } from './common.ts';

const CRYSTAL_CAP = 20;
const STAL_CAP = 12;

const BODY_HEX = [0x2ff0d8, 0x956bff, 0xff7fc8, 0x86ddff];
const GROUND_HEX = [0x4fe8dc, 0x9a80ff, 0x8fd0ff, 0x9fe6ff];

function colorHexFor(islet: number, slot: number, ground: boolean): number {
  if (islet <= 0) return ground ? GROUND_HEX[0]! : BODY_HEX[0]!;
  const shift = (islet - 1) % 4;
  const idx = (slot + shift) % 4;
  return ground ? GROUND_HEX[idx]! : BODY_HEX[idx]!;
}

// --- crystal shaders ---

const CRYSTAL_VERT = /* glsl */ `
attribute float aGrad;
attribute float aFacet;
attribute float aKind;
attribute vec3 iPos;
attribute float iRot;
attribute vec3 iBodyColor;
attribute vec3 iGroundColor;
attribute vec4 iState;
varying vec3 vNormal;
varying vec3 vWorld;
varying float vGrad;
varying float vFacet;
varying float vKind;
varying vec3 vBodyColor;
varying vec3 vGroundColor;
varying vec4 vState;
void main() {
  float c = cos(iRot);
  float s = sin(iRot);
  vec3 p = position;
  p.xz = vec2(p.x * c - p.z * s, p.x * s + p.z * c);
  vec3 n = normal;
  n.xz = vec2(n.x * c - n.z * s, n.x * s + n.z * c);
  p *= 1.0 + iState.y * 0.16;
  vec4 wp = vec4(p + iPos, 1.0);
  vWorld = wp.xyz;
  vNormal = n;
  vGrad = aGrad;
  vFacet = aFacet;
  vKind = aKind;
  vBodyColor = iBodyColor;
  vGroundColor = iGroundColor;
  vState = iState;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const CRYSTAL_FRAG = /* glsl */ `
precision highp float;
uniform float uTime;
varying vec3 vNormal;
varying vec3 vWorld;
varying float vGrad;
varying float vFacet;
varying float vKind;
varying vec3 vBodyColor;
varying vec3 vGroundColor;
varying vec4 vState;
void main() {
  vec3 N = normalize(vNormal);
  vec3 V = normalize(cameraPosition - vWorld);
  vec3 L = normalize(vec3(-0.45, 0.78, 0.52));
  float ndl = max(dot(N, L), 0.0);
  float rim = pow(max(0.0, 1.0 - max(dot(N, V), 0.0)), 2.4);
  float lit = clamp(vState.x, 0.0, 1.0);
  float flash = clamp(vState.y, 0.0, 1.5);
  float phase = vState.z;
  float glint = vState.w;
  float facet = clamp(vFacet, 0.55, 1.45);
  vec3 col;
  if (vKind < 0.5) {
    vec3 rockA = vec3(0.07, 0.08, 0.16);
    vec3 rockB = vec3(0.19, 0.21, 0.38);
    vec3 rc = mix(rockA, rockB, clamp(vGrad * 0.7 + ndl * 0.45, 0.0, 1.0));
    rc *= 0.72 + 0.45 * facet;
    col = rc * (0.56 + 0.56 * ndl) + vec3(0.28, 0.33, 0.62) * rim * 0.32;
    col += vGroundColor * lit * 0.24 * (1.0 - vGrad);
  } else {
    vec3 slateLo = vec3(0.11, 0.125, 0.215);
    vec3 slateHi = vec3(0.37, 0.4, 0.56);
    vec3 slate = mix(slateLo, slateHi, smoothstep(0.0, 1.0, vGrad));
    slate *= 0.6 + 0.48 * facet;
    slate *= 0.66 + 0.5 * ndl;
    slate += vec3(0.3, 0.35, 0.52) * rim * 0.32;
    slate += vec3(0.88, 0.96, 1.12) * glint * (0.5 + 0.8 * facet) * smoothstep(0.12, 0.95, vGrad);
    vec3 hue = vBodyColor;
    vec3 deep = hue * 0.16 + vec3(0.0, 0.012, 0.025);
    vec3 mid = hue * 1.06;
    vec3 hot = mix(hue, vec3(1.0, 0.985, 0.96), 0.5);
    vec3 litCol = mix(deep, mid, smoothstep(0.0, 0.55, vGrad));
    litCol = mix(litCol, hot, smoothstep(0.72, 1.0, vGrad));
    litCol *= 0.72 + 0.52 * facet;
    litCol *= 0.82 + 0.38 * ndl;
    litCol += hot * rim * 0.42;
    float vein = 0.5 + 0.5 * sin(vGrad * 9.0 + uTime * 2.5 + phase);
    litCol += hue * vein * (1.0 - smoothstep(0.5, 0.92, vGrad)) * 0.38;
    float breath = 0.86 + 0.14 * sin(uTime * 2.2 + phase);
    litCol *= 1.56 * breath + flash * 0.85;
    float on = smoothstep(0.0, 0.06, lit);
    col = mix(slate, litCol, on);
    col += vec3(1.0, 0.98, 0.94) * flash * 0.45 * on;
  }
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

const HALO_VERT = /* glsl */ `
attribute vec3 iPos;
attribute vec3 iColor;
attribute vec4 iState;
uniform float uTime;
varying vec2 vUv;
varying vec3 vColor;
varying vec4 vState;
void main() {
  vUv = uv;
  vColor = iColor;
  vState = iState;
  float lit = clamp(iState.x, 0.0, 1.0);
  float flash = iState.y;
  float phase = iState.z;
  float glint = iState.w;
  float pulse = 0.86 + 0.14 * sin(uTime * 2.3 + phase);
  float size = mix(0.78 + glint * 0.9, 2.55 * pulse, smoothstep(0.02, 0.25, lit));
  size *= 1.0 + flash * 0.38;
  vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
  vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
  vec3 wp = iPos + right * position.x * size + up * position.y * size;
  gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
}
`;

const HALO_FRAG = /* glsl */ `
precision highp float;
uniform float uTime;
varying vec2 vUv;
varying vec3 vColor;
varying vec4 vState;
void main() {
  vec2 p = (vUv - 0.5) * 2.0;
  float r = length(p);
  float lit = clamp(vState.x, 0.0, 1.0);
  float flash = vState.y;
  float phase = vState.z;
  float glint = vState.w;
  float core = exp(-r * r * 7.0);
  float ring = smoothstep(0.48, 0.68, r) * (1.0 - smoothstep(0.74, 0.95, r)) * 0.34;
  float sx = abs(p.x);
  float sy = abs(p.y);
  float star = pow(max(0.0, 1.0 - sx * 0.92), 4.0) * pow(max(0.0, 1.0 - sy), 1.7)
             + pow(max(0.0, 1.0 - sy * 0.92), 4.0) * pow(max(0.0, 1.0 - sx), 1.7);
  float litPulse = 0.84 + 0.16 * sin(uTime * 2.3 + phase);
  float glowA = (core * 0.82 + ring * 1.15) * lit * litPulse;
  float glintA = star * glint * 0.95;
  float flashA = (core * 1.4 + star * 0.6) * flash * 0.8 * smoothstep(0.0, 0.06, lit);
  vec3 col = vColor * (0.85 + 0.45 * core) + vec3(0.86, 0.95, 1.0) * (glintA * 1.15 + flashA * 0.8);
  float alpha = glowA + glintA + flashA;
  if (alpha < 0.006) discard;
  gl_FragColor = vec4(col, alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

const RING_VERT = /* glsl */ `
attribute vec3 iPos;
attribute vec3 iColor;
attribute vec4 iState;
varying vec2 vUv;
varying vec3 vColor;
varying vec4 vState;
void main() {
  vUv = uv;
  vColor = iColor;
  vState = iState;
  vec3 wp = iPos + vec3(position.x, 0.0, position.z) * 3.6;
  gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
}
`;

const RING_FRAG = /* glsl */ `
precision highp float;
uniform float uTime;
varying vec2 vUv;
varying vec3 vColor;
varying vec4 vState;
void main() {
  vec2 p = (vUv - 0.5) * 2.0;
  float r = length(p);
  float lit = clamp(vState.x, 0.0, 1.0);
  if (lit <= 0.002) discard;
  float flash = vState.y;
  float phase = vState.z;
  float rp = mix(0.2, 0.84, lit);
  float d = abs(r - rp);
  float ring = 1.0 - smoothstep(0.0, 0.035, d);
  float soft = exp(-d * d * 60.0) * 0.2;
  float inner = smoothstep(rp, rp * 0.1, r) * 0.06 * lit;
  float blinkStart = max(vState.w, 0.02);
  float blinkT = 1.0 - smoothstep(blinkStart * 0.78, blinkStart, lit);
  float blink = mix(1.0, 0.48 + 0.52 * (0.5 + 0.5 * sin(uTime * 9.5 + phase)), blinkT);
  float edge = 1.0 - smoothstep(0.9, 1.0, r);
  float a = (ring * 0.9 + soft + inner) * blink * edge;
  a *= 0.82 + flash * 0.6;
  vec3 col = mix(vColor, vec3(1.0), ring * 0.38);
  col *= 1.15 + flash * 0.85;
  gl_FragColor = vec4(col, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

// --- stalactite shaders ---

const ROCK_VERT = /* glsl */ `
attribute float aGrad;
attribute float aFacet;
attribute float aKind;
attribute vec3 iPos;
attribute vec4 iParams;
varying vec3 vNormal;
varying vec3 vWorld;
varying float vGrad;
varying float vFacet;
varying float vAlpha;
void main() {
  float scale = iParams.x;
  float spin = iParams.y;
  float cs = cos(spin);
  float ss = sin(spin);
  vec3 p = position * scale;
  p.xz = vec2(p.x * cs - p.z * ss, p.x * ss + p.z * cs);
  float cs2 = cos(spin * 0.55);
  float ss2 = sin(spin * 0.55);
  p.yz = vec2(p.y * cs2 - p.z * ss2, p.y * ss2 + p.z * cs2);
  vec3 n = normal;
  n.xz = vec2(n.x * cs - n.z * ss, n.x * ss + n.z * cs);
  n.yz = vec2(n.y * cs2 - n.z * ss2, n.y * ss2 + n.z * cs2);
  vec3 wp = p + iPos;
  vWorld = wp;
  vNormal = n;
  vGrad = aGrad;
  vFacet = aFacet;
  vAlpha = iParams.z;
  gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
}
`;

const ROCK_FRAG = /* glsl */ `
precision highp float;
varying vec3 vNormal;
varying vec3 vWorld;
varying float vGrad;
varying float vFacet;
varying float vAlpha;
void main() {
  if (vAlpha < 0.03) discard;
  vec3 N = normalize(vNormal);
  vec3 L = normalize(vec3(-0.4, 0.8, 0.48));
  float ndl = max(dot(N, L), 0.0);
  float facet = clamp(vFacet, 0.55, 1.45);
  vec3 deep = vec3(0.025, 0.028, 0.075);
  vec3 top = vec3(0.15, 0.145, 0.3);
  vec3 col = mix(deep, top, clamp(vGrad * 0.5 + ndl * 0.55, 0.0, 1.0));
  col *= 0.7 + 0.48 * facet;
  col += vec3(0.42, 0.5, 0.86) * pow(max(0.0, 1.0 - abs(N.z)), 3.0) * 0.12;
  gl_FragColor = vec4(col, vAlpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

const SHADOW_VERT = /* glsl */ `
attribute vec3 iPos;
attribute vec4 iShadow;
varying vec2 vUv;
varying vec4 vShadow;
void main() {
  vUv = uv;
  vShadow = iShadow;
  vec2 p = position.xz * (vShadow.z * 2.0);
  vec3 wp = iPos + vec3(p.x, 0.0, p.y);
  gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
}
`;

const SHADOW_FRAG = /* glsl */ `
precision highp float;
varying vec2 vUv;
varying vec4 vShadow;
float h21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
void main() {
  vec2 p = (vUv - 0.5) * 2.0;
  float r = length(p);
  float ang = atan(p.y, p.x);
  float wob = 0.82 + 0.1 * sin(ang * 3.0 + vShadow.w * 6.0) + 0.07 * sin(ang * 7.0 - vShadow.w * 4.0);
  float blob = 1.0 - smoothstep(wob * 0.42, wob, r);
  float n = 0.84 + 0.16 * h21(floor(vUv * 9.0));
  float a = blob * vShadow.y * n;
  if (a < 0.006) discard;
  gl_FragColor = vec4(0.025, 0.018, 0.075, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

// --- echo shaders ---

const ECHO_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const ECHO_FRAG = /* glsl */ `
precision highp float;
uniform sampler2D uMap;
uniform float uTime;
uniform float uGlow;
varying vec2 vUv;
void main() {
  vec4 t = texture2D(uMap, vUv);
  float pulse = 0.9 + 0.1 * sin(uTime * 1.9 + vUv.x * 4.0);
  float g = clamp(uGlow, 0.0, 1.0);
  vec3 col = t.rgb * vec3(0.72, 1.0, 0.96) * (0.34 + g * 1.15) * pulse;
  float alpha = t.a * clamp(0.2 + g * 0.85, 0.0, 1.1);
  if (alpha < 0.008) discard;
  gl_FragColor = vec4(col, alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

// --- pool water shader ---

const WATER_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const WATER_FRAG = /* glsl */ `
precision highp float;
uniform float uTime;
uniform float uDim;
uniform float uHold;
varying vec2 vUv;
float h21w(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float vnw(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21w(i), h21w(i + vec2(1.0, 0.0)), u.x), mix(h21w(i + vec2(0.0, 1.0)), h21w(i + vec2(1.0, 1.0)), u.x), u.y);
}
void main() {
  vec2 p = (vUv - 0.5) * 2.0;
  float r = length(p);
  if (r > 1.0) discard;
  vec2 q = p * 2.3;
  float t = uTime * 0.32;
  float n1 = vnw(q + vec2(t, -t * 0.7));
  float n2 = vnw(q * 1.9 + vec2(-t * 1.25, t * 0.85) + 3.1);
  float n3 = vnw(q * 0.7 + vec2(t * 0.4, t * 0.3) - 2.0);
  float caust = smoothstep(0.6, 0.86, n1 * 0.6 + n2 * 0.52);
  float ripple = 0.5 + 0.5 * sin(r * 13.0 - uTime * 1.9 + n1 * 4.2);
  vec3 deep = vec3(0.01, 0.13, 0.22);
  vec3 mid = vec3(0.035, 0.46, 0.56);
  vec3 bright = vec3(0.34, 0.94, 0.9);
  vec3 foam = vec3(0.82, 1.0, 0.96);
  vec3 col = mix(deep, mid, smoothstep(0.0, 0.85, n3 * 0.55 + 0.25 + ripple * 0.22));
  col = mix(col, bright, caust * 0.5);
  col = mix(col, foam, smoothstep(0.66, 0.96, n2) * caust * 0.42 + smoothstep(0.86, 0.98, ripple) * 0.16);
  col += bright * 0.24 * exp(-r * r * 4.6);
  col *= 1.0 - smoothstep(0.7, 1.0, r) * 0.4;
  col *= (1.1 + 0.3 * uHold) * uDim * (0.93 + 0.07 * sin(uTime * 1.6));
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

// --- nest eyes shader ---

const EYES_VERT = /* glsl */ `
uniform vec3 uPos;
uniform vec2 uSize;
varying vec2 vUv;
void main() {
  vUv = uv;
  vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
  vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
  vec3 wp = uPos + right * position.x * uSize.x + up * position.y * uSize.y;
  gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
}
`;

const EYES_FRAG = /* glsl */ `
precision highp float;
uniform float uTime;
uniform float uAlpha;
varying vec2 vUv;
void main() {
  float side = vUv.x < 0.5 ? 0.0 : 1.0;
  float lx = fract(vUv.x * 2.0) * 2.0 - 1.0;
  float ly = vUv.y * 2.0 - 1.0;
  float blinkPhase = fract(uTime * 0.22 + side * 0.012);
  float blink = smoothstep(0.9, 0.96, blinkPhase) * (1.0 - smoothstep(0.96, 1.0, blinkPhase));
  float open = mix(1.0, 0.1, blink);
  vec2 e = vec2(lx, ly / max(open, 0.1));
  float eyeD = length(e / vec2(0.72, 0.88));
  float sclera = 1.0 - smoothstep(0.86, 1.0, eyeD);
  vec2 pc = e - vec2(0.04, -0.05);
  float irisD = length(pc / vec2(0.62, 0.76));
  float iris = 1.0 - smoothstep(0.84, 1.0, irisD);
  float pupil = 1.0 - smoothstep(0.72, 0.96, length(pc / vec2(0.44, 0.56)));
  vec3 scleraCol = mix(vec3(0.74, 0.94, 0.98), vec3(0.96, 1.0, 1.0), smoothstep(-0.6, 0.7, ly));
  vec3 irisCol = mix(vec3(0.12, 0.6, 0.66), vec3(0.3, 0.82, 0.86), smoothstep(-0.4, 0.4, ly));
  vec3 col = mix(scleraCol, irisCol, iris);
  col = mix(col, vec3(0.045, 0.04, 0.16), pupil);
  float hl = 1.0 - smoothstep(0.06, 0.14, length(e - vec2(-0.2, 0.24)));
  float hl2 = 1.0 - smoothstep(0.03, 0.08, length(e - vec2(0.2, -0.2)));
  col = mix(col, vec3(1.0), max(hl, hl2 * 0.7) * iris);
  float lid = smoothstep(0.36, 0.86, ly + 0.12 * sin(uTime * 1.1 + side * 0.6));
  col = mix(col, vec3(0.08, 0.13, 0.26), lid * 0.86);
  float alpha = sclera * uAlpha;
  if (alpha < 0.02) discard;
  gl_FragColor = vec4(col, alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

// --- lantern ring shader ---

const LANTERN_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const LANTERN_FRAG = /* glsl */ `
precision highp float;
uniform float uTime;
uniform vec3 uColor;
uniform vec3 uColor2;
varying vec2 vUv;
void main() {
  vec2 p = (vUv - 0.5) * 2.0;
  float r = length(p);
  float ang = atan(p.y, p.x);
  float ringR = 0.63 + 0.018 * sin(uTime * 1.4 + ang * 2.0);
  float ring = 1.0 - smoothstep(0.0, 0.035, abs(r - ringR));
  float soft = exp(-pow(abs((r - ringR) * 5.2), 2.0)) * 0.38;
  float inner = smoothstep(ringR, 0.0, r) * 0.18;
  float pulse = 0.84 + 0.16 * sin(uTime * 1.8);
  vec3 col = mix(uColor, uColor2, ring * 0.55) * (1.05 + ring * 0.45);
  float a = (ring * 0.95 + soft + inner) * pulse;
  float orbit = 0.0;
  for (int i = 0; i < 3; i++) {
    float oa = uTime * 0.62 + float(i) * 2.094;
    vec2 mp = vec2(cos(oa), sin(oa)) * 0.44;
    orbit += exp(-dot(p - mp, p - mp) * 130.0);
  }
  col += uColor2 * orbit * 1.3;
  a += orbit * 1.2 * (0.7 + 0.3 * sin(uTime * 4.0 + ang));
  if (a < 0.006) discard;
  gl_FragColor = vec4(col, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

function makeEchoTexture(): THREE.DataTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 160;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, 512, 160);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = '#e6fffb';
  ctx.fillStyle = '#e6fffb';
  ctx.lineWidth = 8;

  const eye = (x: number, y: number, r = 4.2): void => {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TAU);
    ctx.fill();
  };
  const line = (x0: number, y0: number, x1: number, y1: number): void => {
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();
  };

  // 1. Round burrower with a crown of crystals.
  ctx.beginPath();
  ctx.arc(86, 98, 34, 0.16, Math.PI - 0.16);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(86, 88, 10, Math.PI * 0.55, Math.PI * 1.45);
  ctx.stroke();
  line(70, 87, 70, 104);
  line(52, 102, 44, 112);
  line(120, 102, 128, 112);
  ctx.beginPath();
  ctx.arc(56, 92, 12, Math.PI * 1.2, Math.PI * 1.95);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(116, 92, 12, Math.PI * 1.05, Math.PI * 1.8);
  ctx.stroke();
  eye(76, 94);
  eye(96, 94);
  ctx.beginPath();
  ctx.arc(86, 104, 8, 0.2, Math.PI - 0.2);
  ctx.stroke();
  line(64, 68, 56, 46);
  line(86, 64, 86, 38);
  line(108, 68, 116, 46);

  // 2. Shell-backed walker with a domed shell and head.
  ctx.beginPath();
  ctx.arc(262, 96, 38, Math.PI, TAU);
  ctx.stroke();
  line(224, 102, 300, 102);
  line(240, 70, 240, 100);
  line(262, 58, 262, 100);
  line(284, 70, 284, 100);
  ctx.beginPath();
  ctx.arc(314, 102, 16, -0.2, Math.PI * 0.95);
  ctx.stroke();
  eye(316, 97, 3.6);
  line(238, 104, 232, 118);
  line(266, 104, 266, 118);
  line(290, 104, 296, 118);
  ctx.beginPath();
  ctx.arc(222, 104, 8, Math.PI * 0.5, Math.PI * 1.5);
  ctx.stroke();

  // 3. Big-eared flyer with outspread wings.
  ctx.beginPath();
  ctx.arc(420, 96, 22, 0, TAU);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(408, 82);
  ctx.lineTo(398, 54);
  ctx.lineTo(416, 70);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(432, 82);
  ctx.lineTo(442, 54);
  ctx.lineTo(424, 70);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(398, 100);
  ctx.quadraticCurveTo(366, 82, 356, 112);
  ctx.quadraticCurveTo(378, 108, 398, 112);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(442, 100);
  ctx.quadraticCurveTo(474, 82, 484, 112);
  ctx.quadraticCurveTo(462, 108, 442, 112);
  ctx.stroke();
  eye(412, 92, 3.6);
  eye(428, 92, 3.6);
  ctx.beginPath();
  ctx.arc(420, 101, 5, 0.15, Math.PI - 0.15);
  ctx.stroke();

  // Star.
  const star = (cx: number, cy: number, rO: number, rI: number, points: number): void => {
    ctx.beginPath();
    for (let i = 0; i < points * 2; i++) {
      const a = -Math.PI / 2 + (i / (points * 2)) * TAU;
      const r = i % 2 === 0 ? rO : rI;
      const x = cx + Math.cos(a) * r;
      const y = cy + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.stroke();
  };
  star(474, 44, 22, 8, 4);
  star(48, 40, 10, 4, 4);
  // Little drifting marks.
  eye(158, 42, 3.5);
  eye(334, 46, 3.2);
  eye(370, 32, 2.6);
  eye(184, 132, 2.8);

  const src = ctx.getImageData(0, 0, 512, 160).data;
  const rows = 160;
  const data = new Uint8Array(src.length);
  for (let y = 0; y < rows; y++) {
    const dstRow = (rows - 1 - y) * 512 * 4;
    const srcRow = y * 512 * 4;
    data.set(src.subarray(srcRow, srcRow + 512 * 4), dstRow);
  }
  const tex = new THREE.DataTexture(data, 512, rows, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

function buildStalactiteChunkGeometry(): THREE.BufferGeometry {
  const w = new TriWriter();
  addShardPublic(w, 0, -0.9, 0, 0.46, 1.9, 0.08, 0.05, 0.3, 5, 7);
  addShardPublic(w, -0.29, -0.58, 0.1, 0.27, 1.05, -0.55, 0.18, 1.4, 11, 5);
  addShardPublic(w, 0.25, -0.36, -0.08, 0.23, 0.9, 0.48, -0.2, 2.6, 17, 5);
  return w.geometry();
}

function buildRubbleGeometry(): THREE.BufferGeometry {
  const w = new TriWriter();
  addRockLumpPublic(w, -0.44, 0.02, 0.12, 0.42, 0.36, 2.2);
  addRockLumpPublic(w, 0.38, 0.02, 0.24, 0.34, 0.3, 6.4);
  addRockLumpPublic(w, 0.06, 0.02, -0.38, 0.32, 0.26, 10.9);
  addRockLumpPublic(w, -0.62, 0.02, -0.28, 0.2, 0.16, 15.3);
  addRockLumpPublic(w, 0.66, 0.02, -0.16, 0.18, 0.14, 19.6);
  return w.geometry();
}

function buildEchoSlabGeometry(echoX: number, echoZ: number, groundY: number, angle: number): THREE.BufferGeometry {
  const nx = Math.cos(angle);
  const nz = Math.sin(angle);
  const tx = -nz;
  const tz = nx;
  const cw = new ColorWriter();
  const P = (lx: number, ly: number, lz: number): [number, number, number] => [
    echoX + tx * lx + nx * lz,
    groundY + ly,
    echoZ + tz * lx + nz * lz,
  ];
  const frontCol = new THREE.Color(0x55518c);
  const bevelCol = new THREE.Color(0x9d9ad6);
  const wallCol = new THREE.Color(0x3b386e);
  const topCol = new THREE.Color(0xb0ace8);

  const rawOuter: [number, number][] = [
    [-1.44, -0.16],
    [1.34, -0.16],
    [1.46, 0.0],
    [1.45, 0.36],
    [1.38, 0.72],
    [1.3, 1.03],
    [1.04, 1.22],
    [0.4, 1.17],
    [-0.32, 1.24],
    [-1.08, 1.19],
    [-1.38, 1.0],
    [-1.47, 0.62],
    [-1.5, 0.18],
  ];
  const n = rawOuter.length;
  const cx = 0;
  const cy = 0.55;
  const outer = rawOuter;
  const inset: [number, number][] = rawOuter.map((p) => [cx + (p[0] - cx) * 0.86, cy + (p[1] - cy) * 0.82]);
  const outerFrontZ = 0.15;
  const panelZ = 0.27;
  const backZ = -0.26;

  const centerF = P(0, 0.56, 0.0);
  for (let i = 0; i < n; i++) {
    const a = inset[i]!;
    const b = inset[(i + 1) % n]!;
    const shade = 0.9 + (0.16 * ((i * 37) % 5)) / 5;
    cw.tri(P(a[0], a[1], panelZ), P(b[0], b[1], panelZ), P(0, 0.56, panelZ), frontCol, shade, 0, centerF);
  }
  const centerB = P(0, 0.5, -0.1);
  for (let i = 0; i < n; i++) {
    const a0 = inset[i]!;
    const a1 = inset[(i + 1) % n]!;
    const o0 = outer[i]!;
    const o1 = outer[(i + 1) % n]!;
    const topFace = i === 5 || i === 6 || i === 7;
    const col = topFace ? topCol : bevelCol;
    const shade = topFace ? 1.0 : 0.9;
    cw.tri(P(a0[0], a0[1], panelZ), P(a1[0], a1[1], panelZ), P(o1[0], o1[1], outerFrontZ), col, shade, 0, centerB);
    cw.tri(
      P(a0[0], a0[1], panelZ),
      P(o1[0], o1[1], outerFrontZ),
      P(o0[0], o0[1], outerFrontZ),
      col,
      shade * 0.95,
      0,
      centerB
    );
  }
  const centerW = P(0, 0.45, 0.0);
  for (let i = 0; i < n; i++) {
    const o0 = outer[i]!;
    const o1 = outer[(i + 1) % n]!;
    const shade = 0.82 + (0.1 * ((i * 13) % 4)) / 4;
    cw.tri(
      P(o0[0], o0[1], outerFrontZ),
      P(o1[0], o1[1], outerFrontZ),
      P(o1[0], o1[1], backZ),
      wallCol,
      shade,
      0,
      centerW
    );
    cw.tri(
      P(o0[0], o0[1], outerFrontZ),
      P(o1[0], o1[1], backZ),
      P(o0[0], o0[1], backZ),
      wallCol,
      shade * 0.9,
      0,
      centerW
    );
  }
  // Weather-worn boulders and moss seating the slab in the ground.
  const rockA = new THREE.Color(0x7470a8);
  const rockB = new THREE.Color(0x5b588c);
  const moss = new THREE.Color(0x4f9b82);
  const blob = (
    lx: number,
    ly: number,
    lz: number,
    r: number,
    col: THREE.Color,
    seed: number,
    glowVal: number
  ): void => {
    const verts: [number, number, number][] = [
      P(lx + r, ly, lz),
      P(lx - r * 0.92, ly, lz),
      P(lx, ly + r * 0.76, lz),
      P(lx, ly - r * 0.55, lz),
      P(lx, ly, lz + r * 1.05),
      P(lx, ly, lz - r * 0.9),
    ];
    const faces: [number, number, number][] = [
      [0, 2, 4],
      [4, 2, 1],
      [1, 2, 5],
      [5, 2, 0],
      [4, 3, 0],
      [1, 3, 4],
      [5, 3, 1],
      [0, 3, 5],
    ];
    const ref = P(lx, ly - r * 0.3, lz - 0.2);
    for (let i = 0; i < faces.length; i++) {
      const f = faces[i]!;
      cw.tri(verts[f[0]]!, verts[f[1]]!, verts[f[2]]!, col, 0.86 + (0.2 * ((seed + i) % 3)) / 3, glowVal, ref);
    }
  };
  blob(-1.3, 0.1, 0.1, 0.24, rockA, 3, 0);
  blob(-0.66, 0.07, 0.29, 0.18, rockB, 8, 0);
  blob(0.05, 0.09, 0.32, 0.22, rockA, 14, 0);
  blob(0.74, 0.07, 0.28, 0.17, moss, 21, 0.06);
  blob(1.32, 0.1, 0.08, 0.22, rockB, 27, 0);
  blob(-1.42, 0.35, 0.05, 0.2, rockA, 32, 0);
  blob(1.45, 0.14, 0.0, 0.15, moss, 39, 0.06);
  return cw.geometry();
}

function buildEchoQuadGeometry(echoX: number, echoZ: number, groundY: number, angle: number): THREE.BufferGeometry {
  const nx = Math.cos(angle);
  const nz = Math.sin(angle);
  const tx = -nz;
  const tz = nx;
  const lz = 0.292;
  const cy = 0.56;
  const hw = 1.16;
  const hh = 0.36;
  const pos = new Float32Array([
    echoX - tx * hw + nx * lz,
    groundY + cy - hh,
    echoZ - tz * hw + nz * lz,
    echoX + tx * hw + nx * lz,
    groundY + cy - hh,
    echoZ + tz * hw + nz * lz,
    echoX + tx * hw + nx * lz,
    groundY + cy + hh,
    echoZ + tz * hw + nz * lz,
    echoX - tx * hw + nx * lz,
    groundY + cy + hh,
    echoZ - tz * hw + nz * lz,
  ]);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute([1, 0, 0, 0, 0, 1, 1, 1], 2));
  geo.setIndex([0, 1, 2, 0, 2, 3]);
  return geo;
}

function buildPoolBowlGeometry(): THREE.BufferGeometry {
  const cw = new ColorWriter();
  const segs = 20;
  const base = new THREE.Color(0x63619c);
  const lip = new THREE.Color(0xa4a1dc);
  const inner = new THREE.Color(0x42407a);
  const bottom = new THREE.Color(0x2b2958);
  const ringY = (r: number, y: number, a: number, wob: number): [number, number, number] => {
    const rr = r * (1 + 0.035 * Math.sin(a * 3 + wob) + 0.02 * Math.sin(a * 7 - wob * 2));
    return [Math.cos(a) * rr, y + 0.025 * Math.sin(a * 4 + wob * 1.3), Math.sin(a) * rr];
  };
  const ref: [number, number, number] = [0, 0.02, 0];
  const rings = [
    { r: 1.1, y: 0.0, col: base, shade: 0.86, glow: 0 },
    { r: 1.03, y: 0.19, col: base, shade: 0.99, glow: 0.03 },
    { r: 0.86, y: 0.25, col: lip, shade: 1.06, glow: 0.12 },
    { r: 0.67, y: 0.13, col: inner, shade: 0.82, glow: 0.08 },
    { r: 0.42, y: 0.07, col: bottom, shade: 0.78, glow: 0.04 },
  ];
  for (let k = 0; k < rings.length - 1; k++) {
    const r0 = rings[k]!;
    const r1 = rings[k + 1]!;
    for (let s = 0; s < segs; s++) {
      const a0 = (s / segs) * TAU;
      const a1 = ((s + 1) / segs) * TAU;
      const p00 = ringY(r0.r, r0.y, a0, k);
      const p01 = ringY(r0.r, r0.y, a1, k);
      const p10 = ringY(r1.r, r1.y, a1, k);
      const p11 = ringY(r1.r, r1.y, a0, k);
      const shade = r0.shade * (0.92 + (0.12 * ((s * 5) % 3)) / 3);
      cw.tri(p00, p01, p10, r0.col, shade, r0.glow, ref);
      cw.tri(p00, p10, p11, r0.col, shade * 0.95, r0.glow, ref);
    }
  }
  for (let s = 0; s < segs; s++) {
    const a0 = (s / segs) * TAU;
    const a1 = ((s + 1) / segs) * TAU;
    cw.tri(ringY(0.42, 0.07, a0, 2), ringY(0.42, 0.07, a1, 2), [0, 0.06, 0], bottom, 0.8, 0.05, ref);
  }
  const skirt: [number, number, number] = [0, 0.05, 0];
  for (let s = 0; s < segs; s++) {
    const a0 = (s / segs) * TAU;
    const a1 = ((s + 1) / segs) * TAU;
    cw.tri(ringY(1.1, -0.1, a0, 0), ringY(1.1, -0.1, a1, 0), ringY(1.1, 0, a1, 0), base, 0.72, 0, skirt);
    cw.tri(ringY(1.1, -0.1, a0, 0), ringY(1.1, 0, a1, 0), ringY(1.1, 0, a0, 0), base, 0.72, 0, skirt);
  }
  const blob = (
    cx: number,
    cy: number,
    cz: number,
    r: number,
    col: THREE.Color,
    seed: number,
    glowVal: number
  ): void => {
    const c: [number, number, number] = [cx, cy - r * 0.5, cz];
    const v: [number, number, number][] = [
      [cx + r, cy, cz],
      [cx - r, cy, cz],
      [cx, cy + r * 0.76, cz],
      [cx, cy - r * 0.58, cz],
      [cx, cy, cz + r],
      [cx, cy, cz - r],
    ];
    const faces: [number, number, number][] = [
      [0, 2, 4],
      [4, 2, 1],
      [1, 2, 5],
      [5, 2, 0],
      [4, 3, 0],
      [1, 3, 4],
      [5, 3, 1],
      [0, 3, 5],
    ];
    for (let i = 0; i < faces.length; i++) {
      const f = faces[i]!;
      cw.tri(v[f[0]]!, v[f[1]]!, v[f[2]]!, col, 0.86 + (0.18 * ((seed + i) % 3)) / 3, glowVal, c);
    }
  };
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * TAU + 0.35;
    const cx = Math.cos(a) * 1.0;
    const cz = Math.sin(a) * 1.0;
    const r = 0.16 + 0.06 * Math.sin(i * 2.3 + 0.6);
    const cy = 0.2 + 0.03 * Math.cos(i * 1.7);
    blob(cx, cy, cz, r, i % 2 === 0 ? base : lip, i * 3 + 1, 0.03);
  }
  return cw.geometry();
}

function buildNestGeometry(): THREE.BufferGeometry {
  const cw = new ColorWriter();
  const segs = 22;
  const mossDark = new THREE.Color(0x2c6b5c);
  const mossA = new THREE.Color(0x489b78);
  const mossB = new THREE.Color(0x76c98c);
  const mossC = new THREE.Color(0xa5e3a4);
  const twigA = new THREE.Color(0x7a5c42);
  const twigB = new THREE.Color(0x9a7a54);
  const glowMoss = new THREE.Color(0x6fe6cc);
  const pebbleA = new THREE.Color(0x8d88bd);
  const pebbleB = new THREE.Color(0xd7c9b0);
  const rings = [
    { r: 0.9, y: 0.0, kind: 0 },
    { r: 0.84, y: 0.14, kind: 1 },
    { r: 0.68, y: 0.32, kind: 2 },
    { r: 0.46, y: 0.29, kind: 3 },
    { r: 0.28, y: 0.19, kind: 4 },
  ];
  const ref: [number, number, number] = [0, 0.05, 0];
  const pt = (r: number, y: number, a: number, k: number): [number, number, number] => {
    const wob = 1 + 0.06 * Math.sin(a * 5 + k * 1.4) + 0.04 * Math.sin(a * 9 - k);
    const yj = k === 2 ? 0.045 * Math.sin(a * 6 + 0.7) + 0.03 * Math.sin(a * 11) : 0.025 * Math.sin(a * 7 + k);
    return [Math.cos(a) * r * wob, y + yj, Math.sin(a) * r * wob];
  };
  for (let k = 0; k < rings.length - 1; k++) {
    const r0 = rings[k]!;
    const r1 = rings[k + 1]!;
    for (let s = 0; s < segs; s++) {
      const a0 = (s / segs) * TAU;
      const a1 = ((s + 1) / segs) * TAU;
      const p00 = pt(r0.r, r0.y, a0, k);
      const p01 = pt(r0.r, r0.y, a1, k);
      const p10 = pt(r1.r, r1.y, a1, k + 1);
      const p11 = pt(r1.r, r1.y, a0, k + 1);
      const h = hash01(s * 13 + k * 7, 3);
      let col: THREE.Color;
      let glow = 0.02;
      if (r0.kind === 0) col = h < 0.35 ? mossDark : mossA;
      else if (r0.kind === 1) col = h < 0.25 ? twigA : h < 0.65 ? mossA : mossB;
      else if (r0.kind === 2) col = h < 0.42 ? twigB : h < 0.7 ? mossB : mossC;
      else if (r0.kind === 3) col = h < 0.5 ? twigA : mossA;
      else col = h < 0.5 ? glowMoss : mossA;
      if (r0.kind >= 2) glow = r0.kind === 4 ? 0.75 : r0.kind === 3 ? 0.34 : 0.16;
      const shade = 0.86 + 0.22 * h;
      cw.tri(p00, p01, p10, col, shade, glow, ref);
      cw.tri(p00, p10, p11, col, shade * 0.94, glow, ref);
    }
  }
  for (let s = 0; s < segs; s++) {
    const a0 = (s / segs) * TAU;
    const a1 = ((s + 1) / segs) * TAU;
    cw.tri(pt(0.28, 0.19, a0, 4), pt(0.28, 0.19, a1, 4), [0, 0.16, 0], glowMoss, 0.96, 0.95, ref);
  }
  const blob = (cx: number, cy: number, cz: number, r: number, col: THREE.Color, seed: number): void => {
    const c: [number, number, number] = [cx, cy - r * 0.5, cz];
    const v: [number, number, number][] = [
      [cx + r, cy, cz],
      [cx - r * 0.9, cy, cz],
      [cx, cy + r * 0.72, cz],
      [cx, cy - r * 0.6, cz],
      [cx, cy, cz + r * 1.02],
      [cx, cy, cz - r * 0.95],
    ];
    const faces: [number, number, number][] = [
      [0, 2, 4],
      [4, 2, 1],
      [1, 2, 5],
      [5, 2, 0],
      [4, 3, 0],
      [1, 3, 4],
      [5, 3, 1],
      [0, 3, 5],
    ];
    for (let i = 0; i < faces.length; i++) {
      const f = faces[i]!;
      cw.tri(v[f[0]]!, v[f[1]]!, v[f[2]]!, col, 0.86 + (0.2 * ((seed + i) % 3)) / 3, 0, c);
    }
  };
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * TAU + 0.45;
    const r = 0.86 + 0.03 * Math.sin(i * 2.1);
    blob(
      Math.cos(a) * r,
      0.16 + 0.03 * Math.sin(i * 1.3),
      Math.sin(a) * r,
      0.13 + 0.03 * Math.cos(i * 1.7),
      i % 3 === 0 ? pebbleB : pebbleA,
      i * 5 + 2
    );
  }
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * TAU + 0.2 + 0.12 * Math.sin(i * 3.1);
    const r = 0.7 + 0.08 * Math.sin(i * 2.2);
    const rr = 0.16 + 0.06 * Math.sin(i * 1.9 + 0.4);
    const col = i % 3 === 0 ? mossC : i % 3 === 1 ? mossB : mossA;
    blob(Math.cos(a) * r, 0.3 + 0.05 * Math.cos(i * 1.4), Math.sin(a) * r, rr, col, i * 3 + 9);
  }
  return cw.geometry();
}

export function createCavesViews(deps: ViewDeps): StageViews {
  const { scene, world, quality } = deps;
  const high = quality === 'high';
  const root = new THREE.Group();
  root.name = 'caves_views';
  scene.add(root);

  const uTime = { value: 0 };
  const rng = mulberry32(0x0c11a7e5);

  // --- resonance crystals ---
  const crystalMat = new THREE.ShaderMaterial({
    uniforms: { uTime },
    vertexShader: CRYSTAL_VERT,
    fragmentShader: CRYSTAL_FRAG,
  });
  const crystalBase = buildCrystalClusterGeometry('resonance');
  const crystals = makeInstanced(
    crystalBase,
    crystalMat,
    [
      ['iPos', 3],
      ['iRot', 1],
      ['iBodyColor', 3],
      ['iGroundColor', 3],
      ['iState', 4],
    ],
    CRYSTAL_CAP
  );
  crystals.mesh.renderOrder = 2;
  root.add(crystals.mesh);

  const haloMat = new THREE.ShaderMaterial({
    uniforms: { uTime },
    vertexShader: HALO_VERT,
    fragmentShader: HALO_FRAG,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
  });
  const halos = makeInstanced(
    quadGeometry(false),
    haloMat,
    [
      ['iPos', 3],
      ['iColor', 3],
      ['iState', 4],
    ],
    CRYSTAL_CAP
  );
  halos.mesh.renderOrder = 3;
  root.add(halos.mesh);

  const ringMat = new THREE.ShaderMaterial({
    uniforms: { uTime },
    vertexShader: RING_VERT,
    fragmentShader: RING_FRAG,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
  });
  const rings = makeInstanced(
    quadGeometry(true),
    ringMat,
    [
      ['iPos', 3],
      ['iColor', 3],
      ['iState', 4],
    ],
    CRYSTAL_CAP
  );
  rings.mesh.renderOrder = 1;
  root.add(rings.mesh);

  const cPos = crystals.attrs.iPos!.array as Float32Array;
  const cRot = crystals.attrs.iRot!.array as Float32Array;
  const cBody = crystals.attrs.iBodyColor!.array as Float32Array;
  const cGround = crystals.attrs.iGroundColor!.array as Float32Array;
  const cState = crystals.attrs.iState!.array as Float32Array;
  const hPos = halos.attrs.iPos!.array as Float32Array;
  const hCol = halos.attrs.iColor!.array as Float32Array;
  const hState = halos.attrs.iState!.array as Float32Array;
  const rPos = rings.attrs.iPos!.array as Float32Array;
  const rCol = rings.attrs.iColor!.array as Float32Array;
  const rState = rings.attrs.iState!.array as Float32Array;
  const crystalFlashSeq = new Float32Array(CRYSTAL_CAP).fill(-1);
  const crystalFlashT = new Float32Array(CRYSTAL_CAP);
  const crystalPhase = new Float32Array(CRYSTAL_CAP);
  const crystalSlotCount = new Int32Array(8);
  let placedKey = -1;
  let placedCount = 0;

  // --- stalactites ---
  const rockMat = new THREE.ShaderMaterial({
    uniforms: {},
    vertexShader: ROCK_VERT,
    fragmentShader: ROCK_FRAG,
    transparent: true,
    depthWrite: true,
    depthTest: true,
  });
  const rockGeo = buildStalactiteChunkGeometry();
  const fallRocks = makeInstanced(
    rockGeo,
    rockMat,
    [
      ['iPos', 3],
      ['iParams', 4],
    ],
    STAL_CAP
  );
  fallRocks.mesh.renderOrder = 3;
  root.add(fallRocks.mesh);
  const rubbleGeo = buildRubbleGeometry();
  const rubbles = makeInstanced(
    rubbleGeo,
    rockMat,
    [
      ['iPos', 3],
      ['iParams', 4],
    ],
    STAL_CAP
  );
  rubbles.mesh.renderOrder = 2;
  root.add(rubbles.mesh);

  const shadowMat = new THREE.ShaderMaterial({
    uniforms: {},
    vertexShader: SHADOW_VERT,
    fragmentShader: SHADOW_FRAG,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.NormalBlending,
  });
  const shadows = makeInstanced(
    quadGeometry(true),
    shadowMat,
    [
      ['iPos', 3],
      ['iShadow', 4],
    ],
    STAL_CAP
  );
  shadows.mesh.renderOrder = 0;
  root.add(shadows.mesh);

  const shPos = shadows.attrs.iPos!.array as Float32Array;
  const shVal = shadows.attrs.iShadow!.array as Float32Array;
  const frPos = fallRocks.attrs.iPos!.array as Float32Array;
  const frVal = fallRocks.attrs.iParams!.array as Float32Array;
  const rbPos = rubbles.attrs.iPos!.array as Float32Array;
  const rbVal = rubbles.attrs.iParams!.array as Float32Array;
  const stalRefs: (StalactiteView | null)[] = new Array(STAL_CAP).fill(null);
  const stalPrevFallen = new Uint8Array(STAL_CAP);
  const stalSeed = new Float32Array(STAL_CAP);
  const stalDustT = new Float32Array(STAL_CAP);
  const stalUsed = new Uint8Array(STAL_CAP);

  // --- motes ---
  const motes = high ? new MoteField(72, 0x0c11a7e6) : null;
  if (motes) root.add(motes.mesh);

  // --- echo carving ---
  const echoX = CAVES_ECHO.x;
  const echoZ = CAVES_ECHO.z;
  const echoAngle = CAVES_ECHO.angle;
  const echoGround = world.heightAt(echoX, echoZ);
  const echoTex = makeEchoTexture();
  const propMat = createPropMaterial();
  const echoSlabMat = propMat;
  const echoSlab = new THREE.Mesh(buildEchoSlabGeometry(echoX, echoZ, echoGround, echoAngle), echoSlabMat);
  echoSlab.frustumCulled = false;
  root.add(echoSlab);
  const echoMapMat = new THREE.ShaderMaterial({
    uniforms: {
      uMap: { value: echoTex },
      uTime,
      uGlow: { value: 0.5 },
    },
    vertexShader: ECHO_VERT,
    fragmentShader: ECHO_FRAG,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
  });
  const echoMap = new THREE.Mesh(buildEchoQuadGeometry(echoX, echoZ, echoGround, echoAngle), echoMapMat);
  echoMap.frustumCulled = false;
  echoMap.renderOrder = 4;
  root.add(echoMap);

  // --- curios ---
  const curioMat = propMat;
  const poolBowl = new THREE.Mesh(buildPoolBowlGeometry(), curioMat);
  poolBowl.frustumCulled = false;
  root.add(poolBowl);
  const waterMat = new THREE.ShaderMaterial({
    uniforms: { uTime, uDim: { value: 1 }, uHold: { value: 0 } },
    vertexShader: WATER_VERT,
    fragmentShader: WATER_FRAG,
  });
  const poolWater = new THREE.Mesh(new THREE.CircleGeometry(0.85, 28), waterMat);
  poolWater.rotation.x = -Math.PI / 2;
  poolWater.position.y = 0.195;
  poolWater.frustumCulled = false;
  root.add(poolWater);

  const nestBody = new THREE.Mesh(buildNestGeometry(), curioMat);
  nestBody.frustumCulled = false;
  root.add(nestBody);
  const eyesMat = new THREE.ShaderMaterial({
    uniforms: {
      uPos: { value: new THREE.Vector3() },
      uSize: { value: new THREE.Vector2(0.6, 0.34) },
      uTime,
      uAlpha: { value: 0 },
    },
    vertexShader: EYES_VERT,
    fragmentShader: EYES_FRAG,
    transparent: true,
    depthWrite: false,
    depthTest: true,
  });
  const nestEyes = new THREE.Mesh(quadGeometry(false), eyesMat);
  nestEyes.frustumCulled = false;
  nestEyes.renderOrder = 4;
  eyesMat.uniforms.uSize!.value.set(0.66, 0.39);
  root.add(nestEyes);

  // --- lantern heart ring ---
  const lanternMat = new THREE.ShaderMaterial({
    uniforms: {
      uTime,
      uColor: { value: new THREE.Color(0xffc95c) },
      uColor2: { value: new THREE.Color(0xfff1c4) },
    },
    vertexShader: LANTERN_VERT,
    fragmentShader: LANTERN_FRAG,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
  });
  const lantern = new THREE.Mesh(quadGeometry(true), lanternMat);
  lantern.rotation.x = 0;
  lantern.scale.set(3.4, 1, 3.4);
  lantern.frustumCulled = false;
  lantern.renderOrder = 1;
  root.add(lantern);

  let time = 0;
  let disposed = false;

  const resetTransient = (): void => {
    stalRefs.fill(null);
    stalPrevFallen.fill(0);
    stalDustT.fill(0);
    crystalFlashT.fill(0);
    crystalFlashSeq.fill(-1);
    if (motes) motes.clear();
    fallRocks.geo.instanceCount = 0;
    fallRocks.mesh.visible = false;
    rubbles.geo.instanceCount = 0;
    rubbles.mesh.visible = false;
    shadows.geo.instanceCount = 0;
    shadows.mesh.visible = false;
  };

  const views: StageViews = {
    sync(game: Game, realDt: number, _timeNow: number): void {
      if (disposed) return;
      const dt = clamp(Number.isFinite(realDt) ? realDt : 0, 0, 0.1);
      time += dt;
      uTime.value = time;
      root.visible = true;

      const rule = (game.rule ?? null) as CavesRule | null;
      const heroList = game.heroes;
      const activeIndex = Number.isFinite(game.activeIndex) ? game.activeIndex : 0;
      const hero = heroList?.[activeIndex] ?? heroList?.[0] ?? null;
      const isCaveStage = rule !== null && typeof rule === 'object' && Array.isArray(rule.crystals);

      // --- crystals ---
      if (isCaveStage && rule) {
        const list = rule.crystals;
        const count = Math.min(CRYSTAL_CAP, list.length);
        let key = count * 131 + 7;
        for (let i = 0; i < count; i++) {
          const c = list[i]!;
          key = (key * 31 + Math.round(c.x * 10) + Math.round(c.z * 10) + c.islet * 13) | 0;
        }
        if (key !== placedKey) {
          placedKey = key;
          placedCount = count;
          crystalSlotCount.fill(0);
          for (let i = 0; i < count; i++) {
            const c = list[i]!;
            const islet = clamp(c.islet | 0, 0, 7);
            const slot = islet === 0 ? 0 : crystalSlotCount[islet]!++ % 4;
            const gy = world.heightAt(c.x, c.z);
            const phase = (i * 1.913 + ((islet * 0.73) % TAU)) % TAU;
            crystalPhase[i] = phase;
            const o3 = i * 3;
            cPos[o3] = c.x;
            cPos[o3 + 1] = gy;
            cPos[o3 + 2] = c.z;
            cRot[i] = ((i * 2.399) % 1) * TAU;
            const bodyHex = colorHexFor(islet, slot, false);
            const groundHex = colorHexFor(islet, slot, true);
            const bc = new THREE.Color(bodyHex);
            const gc = new THREE.Color(groundHex);
            cBody[o3] = bc.r;
            cBody[o3 + 1] = bc.g;
            cBody[o3 + 2] = bc.b;
            cGround[o3] = gc.r;
            cGround[o3 + 1] = gc.g;
            cGround[o3 + 2] = gc.b;
            hPos[o3] = c.x;
            hPos[o3 + 1] = gy + 0.88;
            hPos[o3 + 2] = c.z;
            hCol[o3] = bc.r;
            hCol[o3 + 1] = bc.g;
            hCol[o3 + 2] = bc.b;
            rPos[o3] = c.x;
            rPos[o3 + 1] = gy + 0.105;
            rPos[o3 + 2] = c.z;
            rCol[o3] = gc.r;
            rCol[o3 + 1] = gc.g;
            rCol[o3 + 2] = gc.b;
            crystalFlashSeq[i] = -1;
          }
          crystals.attrs.iPos!.needsUpdate = true;
          crystals.attrs.iRot!.needsUpdate = true;
          crystals.attrs.iBodyColor!.needsUpdate = true;
          crystals.attrs.iGroundColor!.needsUpdate = true;
          halos.attrs.iPos!.needsUpdate = true;
          halos.attrs.iColor!.needsUpdate = true;
          rings.attrs.iPos!.needsUpdate = true;
          rings.attrs.iColor!.needsUpdate = true;
        }
        const placed = Math.min(CRYSTAL_CAP, placedCount);
        const longEcho = !!game.boons && typeof game.boons.has === 'function' && game.boons.has('longEcho');
        const dark = game.stageDef.second === true;
        const blinkStart = 3 / ((dark ? DARK.burn : 16) * (longEcho ? 2 : 1));
        for (let i = 0; i < placed; i++) {
          const c = list[i]!;
          const lit = clamp(Number.isFinite(c.lit) ? c.lit : 0, 0, 1);
          if (crystalFlashSeq[i] !== c.flashSeq) {
            if (crystalFlashSeq[i] >= 0) crystalFlashT[i] = 1;
            crystalFlashSeq[i] = c.flashSeq;
          }
          const ft = crystalFlashT[i]!;
          if (ft > 0) crystalFlashT[i] = Math.max(0, ft - dt * 3.4);
          const flash = crystalFlashT[i]!;
          let glint = 0;
          if (lit <= 0.001) {
            const period = 3.2 + (i % 4) * 0.35;
            const local = (((time + crystalPhase[i]! * 1.4) % period) + period) % period;
            const g = local / 0.34;
            if (g < 1) glint = Math.sin(g * Math.PI);
            // With the lights out, a crystal that can be woken glimmers all the time and a sleeping one never.
            if (dark)
              glint = c.asleep ? 0 : Math.max(glint * 0.9, 0.5 + 0.16 * Math.sin(time * 2.6 + crystalPhase[i]!));
          }
          const o = i * 4;
          cState[o] = lit;
          cState[o + 1] = flash;
          cState[o + 2] = crystalPhase[i]!;
          cState[o + 3] = glint;
          hState[o] = lit;
          hState[o + 1] = flash;
          hState[o + 2] = crystalPhase[i]!;
          hState[o + 3] = glint;
          rState[o] = lit;
          rState[o + 1] = flash;
          rState[o + 2] = crystalPhase[i]!;
          rState[o + 3] = blinkStart;
        }
        crystals.geo.instanceCount = placed;
        crystals.mesh.visible = placed > 0;
        crystals.attrs.iState!.needsUpdate = true;
        halos.geo.instanceCount = high ? placed : 0;
        halos.mesh.visible = high && placed > 0;
        if (high) halos.attrs.iState!.needsUpdate = true;
        rings.geo.instanceCount = placed;
        rings.mesh.visible = placed > 0;
        rings.attrs.iState!.needsUpdate = true;
      } else {
        crystals.geo.instanceCount = 0;
        crystals.mesh.visible = false;
        halos.geo.instanceCount = 0;
        halos.mesh.visible = false;
        rings.geo.instanceCount = 0;
        rings.mesh.visible = false;
        placedCount = 0;
        placedKey = -1;
      }

      // --- stalactites ---
      const warnTime = RULE_TUNING.stalactite.warnTime;
      const linger = RULE_TUNING.stalactite.lingerTime;
      const stalList = isCaveStage && rule ? rule.stalactites : null;
      stalUsed.fill(0);
      let shadowCount = 0;
      let fallCount = 0;
      let rubbleCount = 0;
      if (stalList && stalList.length > 0) {
        for (let i = 0; i < stalList.length && i < 64; i++) {
          const s = stalList[i]!;
          let slot = -1;
          for (let k = 0; k < STAL_CAP; k++) {
            if (stalRefs[k] === s) {
              slot = k;
              break;
            }
          }
          if (slot < 0) {
            for (let k = 0; k < STAL_CAP; k++) {
              if (!stalRefs[k] && !stalUsed[k]) {
                slot = k;
                stalRefs[k] = s;
                stalPrevFallen[k] = 0;
                stalSeed[k] = rng();
                stalDustT[k] = 0;
                break;
              }
            }
          }
          if (slot < 0) continue;
          stalUsed[slot] = 1;
          const seed = stalSeed[slot]!;
          const gy = world.heightAt(s.x, s.z);
          const t = Number.isFinite(s.t) ? Math.max(0, s.t) : 0;
          if (!s.warn && s.fallen && !stalPrevFallen[slot]) {
            stalPrevFallen[slot] = 1;
            if (motes) {
              for (let n = 0; n < 10; n++) {
                const a = rng() * TAU;
                const sp = 0.7 + rng() * 1.6;
                motes.spawn(
                  s.x + Math.cos(a) * 0.25,
                  gy + 0.2 + rng() * 0.3,
                  s.z + Math.sin(a) * 0.25,
                  Math.cos(a) * sp,
                  0.5 + rng() * 1.4,
                  Math.sin(a) * sp,
                  0.45 + rng() * 0.45,
                  0.16 + rng() * 0.16,
                  0.72,
                  0.74,
                  0.92,
                  -4.5,
                  1.2
                );
              }
            }
          }
          if (s.warn) {
            const p = clamp(t / warnTime, 0, 1);
            const grow = p * p * (3 - 2 * p);
            const radius = 0.5 + 1.65 * grow;
            const o3 = shadowCount * 3;
            const o4 = shadowCount * 4;
            shPos[o3] = s.x;
            shPos[o3 + 1] = gy + 0.075;
            shPos[o3 + 2] = s.z;
            shVal[o4] = p;
            shVal[o4 + 1] = 0.12 + 0.36 * grow;
            shVal[o4 + 2] = radius;
            shVal[o4 + 3] = seed * 7.3;
            shadowCount++;
            // Dust trickle from above while the rock loosens.
            stalDustT[slot] = stalDustT[slot]! - dt;
            if (motes && stalDustT[slot]! <= 0) {
              stalDustT[slot] = 0.07 + rng() * 0.13;
              const a = rng() * TAU;
              const rr = rng() * 0.28;
              motes.spawn(
                s.x + Math.cos(a) * rr,
                gy + 4.6 + rng() * 1.2,
                s.z + Math.sin(a) * rr,
                (rng() - 0.5) * 0.35,
                -2.6 - rng() * 2.2,
                (rng() - 0.5) * 0.35,
                0.55 + rng() * 0.35,
                0.1 + rng() * 0.08,
                0.75,
                0.74,
                0.9,
                -3.5,
                0.5,
                0.25
              );
            }
            const fallStart = warnTime - 0.25;
            if (t >= fallStart) {
              const fp = clamp((t - fallStart) / 0.25, 0, 1);
              const o3f = fallCount * 3;
              const o4f = fallCount * 4;
              frPos[o3f] = s.x;
              frPos[o3f + 1] = gy + 0.55 + 7.4 * (1 - fp * fp);
              frPos[o3f + 2] = s.z;
              frVal[o4f] = 0.92 + fp * 0.14;
              frVal[o4f + 1] = fp * 6.2 + seed * 4.0;
              frVal[o4f + 2] = 1;
              frVal[o4f + 3] = seed;
              fallCount++;
            }
          } else if (s.fallen) {
            const age = Math.max(0, t - warnTime);
            if (age < 0.35) {
              const tau = age / 0.35;
              const o3 = shadowCount * 3;
              const o4 = shadowCount * 4;
              shPos[o3] = s.x;
              shPos[o3 + 1] = gy + 0.075;
              shPos[o3 + 2] = s.z;
              shVal[o4] = 1;
              shVal[o4 + 1] = 0.36 * (1 - tau);
              shVal[o4 + 2] = 2.12;
              shVal[o4 + 3] = seed * 7.3;
              shadowCount++;
            }
            if (age < linger) {
              const sinkT = clamp((age - 0.18) / Math.max(0.05, linger - 0.18), 0, 1);
              const o3r = rubbleCount * 3;
              const o4r = rubbleCount * 4;
              rbPos[o3r] = s.x;
              rbPos[o3r + 1] = gy + 0.12 - sinkT * 0.78;
              rbPos[o3r + 2] = s.z;
              rbVal[o4r] = 1 - sinkT * 0.4;
              rbVal[o4r + 1] = seed * 2.1;
              rbVal[o4r + 2] = 1 - smoothstep(0.78, 1, sinkT) * 0.9;
              rbVal[o4r + 3] = seed;
              rubbleCount++;
            }
          }
        }
      }
      for (let k = 0; k < STAL_CAP; k++) {
        if (!stalUsed[k]) stalRefs[k] = null;
      }
      shadows.geo.instanceCount = shadowCount;
      shadows.mesh.visible = shadowCount > 0;
      if (shadowCount > 0) {
        shadows.attrs.iPos!.needsUpdate = true;
        shadows.attrs.iShadow!.needsUpdate = true;
      }
      fallRocks.geo.instanceCount = fallCount;
      fallRocks.mesh.visible = fallCount > 0;
      if (fallCount > 0) {
        fallRocks.attrs.iPos!.needsUpdate = true;
        fallRocks.attrs.iParams!.needsUpdate = true;
      }
      rubbles.geo.instanceCount = rubbleCount;
      rubbles.mesh.visible = rubbleCount > 0;
      if (rubbleCount > 0) {
        rubbles.attrs.iPos!.needsUpdate = true;
        rubbles.attrs.iParams!.needsUpdate = true;
      }

      // --- echo carving ---
      const showEcho = isCaveStage && game.islet === 0;
      echoSlab.visible = showEcho;
      echoMap.visible = showEcho;
      if (showEcho && hero) {
        const dx = hero.x - echoX;
        const dz = hero.z - echoZ;
        const d = Math.hypot(dx, dz);
        const near = 1 - smoothstep(2.2, 3.5, d);
        echoMapMat.uniforms.uGlow!.value = 0.12 + 0.88 * near;
        if (motes && near > 0.45 && rng() < dt * 4.0) {
          const fx = Math.cos(echoAngle);
          const fz = Math.sin(echoAngle);
          motes.spawn(
            echoX + fx * (0.32 + rng() * 0.25) + (rng() - 0.5) * 1.4,
            echoGround + 0.5 + rng() * 0.5,
            echoZ + fz * (0.32 + rng() * 0.25) + (rng() - 0.5) * 0.6,
            0,
            0.25 + rng() * 0.35,
            0,
            0.9 + rng() * 0.6,
            0.09 + rng() * 0.07,
            0.52,
            0.96,
            0.9,
            0,
            0.2,
            0.3
          );
        }
      } else if (!showEcho) {
        echoMapMat.uniforms.uGlow!.value = 0.4;
      }

      // --- curios ---
      const curio = isCaveStage && rule ? rule.curio : null;
      const showCurio = !!curio && curio.kind !== null && (curio.islet === game.islet || !Number.isFinite(curio.islet));
      const poolOn = showCurio && curio!.kind === 'pool';
      const nestOn = showCurio && curio!.kind === 'nest';
      poolBowl.visible = poolOn;
      poolWater.visible = poolOn;
      nestBody.visible = nestOn;
      nestEyes.visible = nestOn && !curio!.used;
      if (showCurio && curio) {
        const gy = world.heightAt(curio.x, curio.z);
        const used = !!curio.used;
        if (poolOn) {
          poolBowl.position.set(curio.x, gy, curio.z);
          poolWater.position.set(curio.x, gy + 0.195, curio.z);
          curioMat.uniforms.uGlow!.value = used ? 0.35 : 1;
          waterMat.uniforms.uDim!.value = used ? 0.3 : 1;
          waterMat.uniforms.uHold!.value = clamp(curio.progress ?? 0, 0, 1);
          if (motes && !used && rng() < dt * 6.5) {
            const a = rng() * TAU;
            const r = Math.sqrt(rng()) * 0.6;
            motes.spawn(
              curio.x + Math.cos(a) * r,
              gy + 0.26,
              curio.z + Math.sin(a) * r,
              (rng() - 0.5) * 0.25,
              0.38 + rng() * 0.45,
              (rng() - 0.5) * 0.25,
              1.3 + rng() * 0.8,
              0.12 + rng() * 0.12,
              0.45,
              0.96,
              0.86,
              0.1,
              0.35,
              0.55
            );
          }
        } else if (nestOn) {
          nestBody.position.set(curio.x, gy, curio.z);
          curioMat.uniforms.uGlow!.value = used ? 0.28 : 1;
          const bob = Math.sin(time * 1.5) * 0.018;
          (eyesMat.uniforms.uPos!.value as THREE.Vector3).set(curio.x, gy + 0.455 + bob, curio.z + 0.3);
          eyesMat.uniforms.uAlpha!.value = used ? 0 : 1;
          if (motes && !used && rng() < dt * 2.4) {
            const a = rng() * TAU;
            motes.spawn(
              curio.x + Math.cos(a) * 0.34,
              gy + 0.34,
              curio.z + Math.sin(a) * 0.34,
              (rng() - 0.5) * 0.12,
              0.16 + rng() * 0.2,
              (rng() - 0.5) * 0.12,
              1.5 + rng() * 0.7,
              0.1 + rng() * 0.08,
              0.62,
              0.9,
              0.98,
              0,
              0.2,
              0.35
            );
          }
        }
      }

      // --- lantern heart ---
      const lanternOn =
        !!game.boons && typeof game.boons.has === 'function' && game.boons.has('lanternHeart') && !!hero && !hero.down;
      lantern.visible = lanternOn;
      if (lanternOn && hero) {
        const hy = world.heightAt(hero.x, hero.z) + 0.09;
        lantern.position.set(hero.x, hy, hero.z);
      }

      if (motes) motes.update(dt, time);
    },

    clear(): void {
      if (disposed) return;
      root.visible = false;
      resetTransient();
      placedKey = -1;
      placedCount = 0;
      crystals.geo.instanceCount = 0;
      crystals.mesh.visible = false;
      halos.geo.instanceCount = 0;
      halos.mesh.visible = false;
      rings.geo.instanceCount = 0;
      rings.mesh.visible = false;
      if (motes) motes.clear();
    },

    dispose(): void {
      if (disposed) return;
      disposed = true;
      resetTransient();
      disposeRoot(root);
    },
  };
  return views;
}
