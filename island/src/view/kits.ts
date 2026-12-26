import * as THREE from 'three';
import type { Game } from '../game/sim.ts';
import { CAVE_KITS } from '../game/caves/kits.ts';
import { EMBER_KITS } from '../game/ember/kits.ts';
import { mulberry32 } from '../game/util.ts';
import {
  ColorWriter,
  TAU,
  TriWriter,
  addRockLumpPublic,
  buildCrystalClusterGeometry,
  clamp,
  disposeRoot,
  hash01,
  makeInstanced,
  smoothstep,
  type StageViews,
  type ViewDeps,
} from './common.ts';
import { MoteField } from './particles.ts';
import { createArchiveKitFx } from './archive-kits.ts';
import { createChargedKitFx } from './charged-kits.ts';
import { createForestKitFx } from './forest-kits.ts';
import { EmberPuffField, EmberRingPool } from '../vfx/ember.ts';
import { TUNING } from '../game/tuning.ts';
import { mammossBallView } from '../game/frost/enemies.ts';

const GEODE_CAP = 4;
const MOUND_CAP = 28;
/** Earth thrown up behind a digging familiar settles again after this many seconds. */
const DIG_SETTLE = 0.7;
const DIG_STEP = 0.55;
const DIG_CAP = 18;

const MOUND_VERT = /* glsl */ `
uniform float uTime;
attribute vec3 color;
attribute vec3 iPos;
attribute vec4 iMound;
varying vec3 vColor;
varying vec3 vNormalW;
varying vec3 vWorld;
void main() {
  float scale = iMound.x;
  float phase = iMound.y;
  float strength = iMound.z;
  vec3 p = position;
  float spin = (uTime * 0.7 + phase * 2.0) * strength;
  float cs = cos(spin);
  float ss = sin(spin);
  p.xz = vec2(p.x * cs - p.z * ss, p.x * ss + p.z * cs);
  float ang = atan(p.z, p.x);
  float r = length(p.xz);
  float wob = sin(uTime * 7.4 + phase * 3.1 + r * 5.2 + ang * 2.0);
  float wob2 = sin(uTime * 10.2 + phase * 1.7 + p.x * 5.0 + p.z * 3.5);
  p.y *= 1.0 + 0.16 * wob * strength;
  p.y += 0.035 * wob2 * strength * smoothstep(0.1, 0.85, r);
  p.xz *= 1.0 + 0.05 * wob2 * strength;
  p *= scale;
  vec3 n = normal;
  n.xz = vec2(n.x * cs - n.z * ss, n.x * ss + n.z * cs);
  vec4 wp = modelMatrix * vec4(p + iPos, 1.0);
  vWorld = wp.xyz;
  vNormalW = normalize(mat3(modelMatrix) * n);
  vColor = color;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const MOUND_FRAG = /* glsl */ `
precision highp float;
varying vec3 vColor;
varying vec3 vNormalW;
varying vec3 vWorld;
void main() {
  vec3 N = normalize(vNormalW);
  vec3 V = normalize(cameraPosition - vWorld);
  vec3 L = normalize(vec3(-0.42, 0.78, 0.54));
  float ndl = max(dot(N, L), 0.0);
  float toon = 0.44 + 0.36 * smoothstep(0.02, 0.22, ndl) + 0.28 * smoothstep(0.4, 0.64, ndl);
  float rim = pow(max(0.0, 1.0 - max(dot(N, V), 0.0)), 2.6);
  vec3 col = vColor * toon;
  col += vColor * rim * 0.3 + vec3(0.4, 0.46, 0.85) * rim * 0.14;
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

const GEODE_VERT = /* glsl */ `
attribute float aGrad;
attribute float aFacet;
attribute float aKind;
attribute vec3 iPos;
attribute vec4 iState;
varying vec3 vNormal;
varying vec3 vWorld;
varying float vGrad;
varying float vFacet;
varying float vKind;
varying vec4 vState;
void main() {
  vec3 p = position * iState.x;
  vec4 wp = vec4(p + iPos, 1.0);
  vWorld = wp.xyz;
  vNormal = normal;
  vGrad = aGrad;
  vFacet = aFacet;
  vKind = aKind;
  vState = iState;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const GEODE_FRAG = /* glsl */ `
precision highp float;
uniform float uTime;
varying vec3 vNormal;
varying vec3 vWorld;
varying float vGrad;
varying float vFacet;
varying float vKind;
varying vec4 vState;
void main() {
  vec3 N = normalize(vNormal);
  vec3 V = normalize(cameraPosition - vWorld);
  vec3 L = normalize(vec3(-0.45, 0.78, 0.52));
  float ndl = max(dot(N, L), 0.0);
  float rim = pow(max(0.0, 1.0 - max(dot(N, V), 0.0)), 2.4);
  float facet = clamp(vFacet, 0.55, 1.45);
  float phase = vState.y;
  float charge = clamp(vState.z, 0.0, 1.0);
  float flash = clamp(vState.w, 0.0, 1.5);
  vec3 col;
  if (vKind < 0.5) {
    vec3 rockA = vec3(0.07, 0.08, 0.16);
    vec3 rockB = vec3(0.2, 0.22, 0.4);
    vec3 rc = mix(rockA, rockB, clamp(vGrad * 0.7 + ndl * 0.45, 0.0, 1.0));
    rc *= 0.72 + 0.45 * facet;
    col = rc * (0.56 + 0.56 * ndl) + vec3(0.34, 0.36, 0.62) * rim * 0.3;
  } else {
    vec3 hue = vec3(1.0, 0.62, 0.1);
    vec3 deep = hue * 0.22 + vec3(0.025, 0.01, 0.0);
    vec3 mid = mix(hue, vec3(1.0, 0.9, 0.64), 0.18);
    vec3 hot = mix(hue, vec3(1.0, 0.97, 0.86), 0.46);
    col = mix(deep, mid, smoothstep(0.0, 0.58, vGrad));
    col = mix(col, hot, smoothstep(0.7, 1.0, vGrad));
    col *= 0.76 + 0.5 * facet;
    col *= 0.82 + 0.38 * ndl;
    col += hot * rim * 0.46;
    float beat = 0.5 + 0.5 * sin(uTime * (2.4 + charge * 7.0) + phase);
    col *= 1.06 + 0.14 * beat + 0.07 * charge;
    col += hue * (1.0 - smoothstep(0.52, 0.95, vGrad)) * 0.26;
    col += vec3(1.0, 0.94, 0.78) * flash * 0.62;
  }
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

const BUBBLE_VERT = /* glsl */ `
varying vec3 vNormalW;
varying vec3 vWorld;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorld = wp.xyz;
  vNormalW = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const BUBBLE_FRAG = /* glsl */ `
precision highp float;
uniform float uTime;
uniform float uAlpha;
uniform vec3 uColorA;
uniform vec3 uColorB;
varying vec3 vNormalW;
varying vec3 vWorld;
void main() {
  vec3 N = normalize(vNormalW);
  vec3 V = normalize(cameraPosition - vWorld);
  float ndv = abs(dot(N, V));
  float fres = pow(max(0.0, 1.0 - ndv), 2.3);
  float bandA = 0.5 + 0.5 * sin(vWorld.y * 4.4 + vWorld.x * 1.9 + uTime * 1.5);
  float bandB = 0.5 + 0.5 * sin(vWorld.z * 3.8 - vWorld.y * 2.6 - uTime * 1.1);
  float film = smoothstep(0.72, 0.98, bandA * 0.6 + bandB * 0.45) * 0.16;
  float sparkle = pow(max(0.0, sin(vWorld.x * 5.5 + uTime * 1.9) * sin(vWorld.z * 4.8 - uTime * 1.4)), 22.0) * 0.7;
  float glint = pow(max(0.0, dot(N, normalize(vec3(-0.35, 0.82, 0.45)))), 8.0) * 0.22;
  vec3 base = mix(uColorA, uColorB, smoothstep(-0.4, 0.85, N.y * 0.75 + bandB * 0.25));
  vec3 col = base * (0.58 + 0.55 * fres);
  col += mix(uColorB, vec3(1.0, 1.0, 1.0), 0.55) * film;
  col += vec3(0.9, 0.98, 1.0) * (sparkle + glint);
  float alpha = 0.024 + fres * 0.38 + film * (0.45 + fres * 0.4) + sparkle * 0.3 + glint * 0.4;
  alpha *= uAlpha;
  if (alpha < 0.008) discard;
  gl_FragColor = vec4(col, alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

function buildMoundGeometry(): THREE.BufferGeometry {
  const cw = new ColorWriter();
  const soilDark = new THREE.Color(0x4a3028);
  const soilA = new THREE.Color(0x8b5f3f);
  const soilB = new THREE.Color(0xb37a4f);
  const soilC = new THREE.Color(0xd09665);
  const pebbleA = new THREE.Color(0x8b84b8);
  const pebbleB = new THREE.Color(0xb9aa8e);
  const pebbleC = new THREE.Color(0x5a4e8c);
  const segs = 14;
  const rings = [
    { r: 0.95, y: -0.03, col: soilDark, shade: 0.8 },
    { r: 0.86, y: 0.08, col: soilA, shade: 0.92 },
    { r: 0.66, y: 0.26, col: soilB, shade: 1.0 },
    { r: 0.4, y: 0.38, col: soilC, shade: 1.02 },
  ];
  const ref: [number, number, number] = [0, 0.05, 0];
  const pt = (r: number, y: number, a: number, k: number): [number, number, number] => {
    const wob = 1 + 0.06 * Math.sin(a * 4 + k * 1.7) + 0.04 * Math.sin(a * 7 - k);
    return [Math.cos(a) * r * wob, y + 0.022 * Math.sin(a * 5 + k * 2.1), Math.sin(a) * r * wob];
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
      const mixCol = (s + k) % 3 === 0 ? r0.col : (s + k) % 3 === 1 ? r1.col : r0.col;
      const shade = r0.shade * (0.9 + (0.16 * ((s * 13) % 5)) / 5);
      cw.tri(p00, p01, p10, mixCol, shade, 0, ref);
      cw.tri(p00, p10, p11, mixCol, shade * 0.95, 0, ref);
    }
  }
  for (let s = 0; s < segs; s++) {
    const a0 = (s / segs) * TAU;
    const a1 = ((s + 1) / segs) * TAU;
    cw.tri(pt(0.4, 0.38, a0, 3), pt(0.4, 0.38, a1, 3), [0, 0.44, 0], soilC, 0.98, 0, ref);
  }
  const pebble = (x: number, y: number, z: number, r: number, col: THREE.Color, seed: number): void => {
    const c: [number, number, number] = [x, y, z];
    const v: [number, number, number][] = [
      [x + r, y, z],
      [x - r * 0.9, y, z],
      [x, y + r * 0.8, z],
      [x, y - r * 0.65, z],
      [x, y, z + r * 1.05],
      [x, y, z - r * 0.95],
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
      cw.tri(v[f[0]]!, v[f[1]]!, v[f[2]]!, col, 0.82 + (0.3 * ((seed + i) % 3)) / 3, 0, c);
    }
  };
  const pebbleSpots: [number, number, number, number, number][] = [
    [0.62, 0.17, 0.26, 0.13, 0],
    [-0.5, 0.22, 0.48, 0.11, 1],
    [0.18, 0.35, 0.48, 0.1, 0],
    [-0.36, 0.33, -0.38, 0.12, 2],
    [0.58, 0.22, -0.42, 0.1, 1],
    [-0.66, 0.14, 0.08, 0.09, 0],
  ];
  for (let i = 0; i < pebbleSpots.length; i++) {
    const p = pebbleSpots[i]!;
    const col = p[4] === 0 ? pebbleA : p[4] === 1 ? pebbleB : pebbleC;
    pebble(p[0], p[1], p[2], p[3], col, i * 5 + 3);
  }
  return cw.geometry();
}

interface GeodeEntry {
  active: boolean;
  x: number;
  z: number;
  age: number;
  fade: number;
  seen: boolean;
  flash: number;
  phase: number;
  sparkT: number;
  lastSeq: number;
}

// --- ember kit visuals ---

const EMBER_HIDE_RADIUS = 3.5;
const EMBER_HOP_RADIUS = 2.5;
const EMBER_BOIL_RADIUS = 2.8;

function buildShaderQuad(): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute(
    'position',
    new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], 3)
  );
  geo.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
  geo.setIndex([0, 1, 2, 0, 2, 3]);
  return geo;
}

function buildFlatQuad(): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, -1, 1, 0, -1, 1, 0, 1, -1, 0, 1], 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
  geo.setIndex([0, 1, 2, 0, 2, 3]);
  return geo;
}

function buildTongueGeometry(): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry();
  const along = 6;
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i <= along; i++) {
    const t = i / along;
    pos.push(-1, 0, t, 1, 0, t);
    uv.push(0, t, 1, t);
    if (i < along) {
      const a = i * 2;
      idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
    }
  }
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  return geo;
}

function buildPlateGeometry(): THREE.BufferGeometry {
  const w = new TriWriter();
  addRockLumpPublic(w, 0, 0, 0, 0.5, 0.32, 4.2, 0, 0);
  return w.geometry();
}

const PLATE_VERT = /* glsl */ `
attribute vec3 iPos;
attribute vec4 iOrbit;
attribute vec4 iState;
attribute float aGrad;
uniform float uTime;
varying vec3 vNormalW;
varying vec3 vWorld;
varying float vAlpha;
varying float vSeed;
varying float vGrad;
void main() {
  float ang = iOrbit.x;
  float orbitR = iOrbit.y;
  float height = iOrbit.z;
  float scale = iOrbit.w;
  vec3 p = position;
  p.y *= 0.62;
  p *= scale;
  float spin = iState.z;
  float cs = cos(spin);
  float sn = sin(spin);
  p.xy = vec2(p.x * cs - p.y * sn, p.x * sn + p.y * cs);
  float ca = cos(ang);
  float sa = sin(ang);
  vec3 wp = vec3(
    iPos.x + ca * orbitR + p.x * ca - p.z * sa,
    iPos.y + height + p.y + sin(uTime * 2.3 + iState.y * 6.0) * 0.045,
    iPos.z + sa * orbitR + p.x * sa + p.z * ca
  );
  vec3 n = normal;
  n.xy = vec2(n.x * cs - n.y * sn, n.x * sn + n.y * cs);
  vNormalW = normalize(vec3(n.x * ca - n.z * sa, n.y, n.x * sa + n.z * ca));
  vWorld = wp;
  vAlpha = iState.x;
  vSeed = iState.y;
  vGrad = aGrad;
  gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
}
`;

const PLATE_FRAG = /* glsl */ `
precision highp float;
uniform float uTime;
varying vec3 vNormalW;
varying vec3 vWorld;
varying float vAlpha;
varying float vSeed;
varying float vGrad;
void main() {
  if (vAlpha < 0.02) discard;
  vec3 N = normalize(vNormalW);
  vec3 V = normalize(cameraPosition - vWorld);
  vec3 L = normalize(vec3(-0.45, 0.78, 0.52));
  float ndl = max(dot(N, L), 0.0);
  float rim = pow(max(0.0, 1.0 - abs(dot(N, V))), 2.4);
  vec3 base = mix(vec3(0.032, 0.027, 0.038), vec3(0.15, 0.12, 0.135), smoothstep(0.05, 0.85, ndl * 0.62 + vGrad * 0.42));
  float crack = smoothstep(0.48, 0.9, sin(vSeed * 13.0 + vGrad * 9.0 + vWorld.y * 7.0 + vWorld.x * 5.0 + uTime * 1.2));
  base += vec3(1.0, 0.32, 0.03) * crack * (0.66 + 0.22 * sin(uTime * 4.0 + vSeed * 9.0));
  base += vec3(1.0, 0.62, 0.28) * rim * 0.55;
  gl_FragColor = vec4(base * (0.8 + 0.42 * ndl), clamp(vAlpha * 0.97, 0.0, 1.0));
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

const SHIMMER_VERT = /* glsl */ `
attribute vec3 iPos;
attribute vec4 iState;
uniform float uTime;
varying vec2 vUv;
varying vec4 vState;
void main() {
  vUv = uv;
  vState = iState;
  float pulse = 1.0 + 0.045 * sin(uTime * 6.0 + iState.y * 6.0);
  vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
  vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
  vec3 wp = iPos + right * position.x * 1.55 * pulse + up * (position.y + 0.5) * 2.0 * pulse;
  gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
}
`;

const SHIMMER_FRAG = /* glsl */ `
precision highp float;
uniform float uTime;
varying vec2 vUv;
varying vec4 vState;
void main() {
  float px = (vUv.x - 0.5) * 2.0;
  float py = vUv.y;
  float seed = vState.y;
  float sway = sin(py * 6.0 - uTime * 5.0 + seed * 5.0) * 0.08;
  float head = 1.0 - smoothstep(0.18, 0.44, length(vec2((px - sway * 0.5) * 1.05, (py - 0.72) * 1.15)));
  float w = mix(0.56, 0.2, pow(clamp((py - 0.05) / 0.68, 0.0, 1.0), 0.8));
  float body = 1.0 - smoothstep(w * 0.55, w, abs(px - sway));
  body *= smoothstep(0.02, 0.13, py) * (1.0 - smoothstep(0.82, 1.0, py));
  float flicker = 0.64 + 0.36 * sin(py * 14.0 - uTime * 7.5 + px * 4.0 + seed * 5.0);
  float shape = clamp(max(head, body * smoothstep(0.05, 0.72, flicker + 0.36)), 0.0, 1.0);
  float inner = exp(-pow(abs(px * 2.4), 2.0)) * smoothstep(0.06, 0.28, py) * (1.0 - smoothstep(0.6, 0.9, py));
  float alpha = clamp((shape * 0.7 + inner * 0.26) * vState.x, 0.0, 0.9);
  if (alpha < 0.01) discard;
  vec3 col = mix(vec3(0.95, 0.42, 0.1), vec3(1.0, 0.82, 0.42), inner * 0.72 + shape * 0.24);
  col += vec3(1.0, 0.94, 0.7) * pow(inner, 2.0) * 0.45;
  gl_FragColor = vec4(col, alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

const CLOUD_VERT = /* glsl */ `
attribute vec3 iPos;
attribute vec4 iParams;
varying vec2 vLocal;
varying vec4 vParams;
void main() {
  vLocal = position.xz;
  vParams = iParams;
  float r = iParams.w * 1.02;
  vec3 wp = iPos + vec3(position.x, 0.0, position.z) * r;
  gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
}
`;

const CLOUD_FRAG = /* glsl */ `
precision highp float;
uniform float uTime;
varying vec2 vLocal;
varying vec4 vParams;
float h21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float vn(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2(1.0, 0.0)), f.x), mix(h21(i + vec2(0.0, 1.0)), h21(i + vec2(1.0, 1.0)), f.x), f.y);
}
void main() {
  float rr = length(vLocal);
  if (rr > 1.0) discard;
  float ang = atan(vLocal.y, vLocal.x);
  vec2 q = vLocal * 2.2 + vec2(vParams.z * 5.0, -uTime * 0.18);
  float n = vn(q + vec2(uTime * 0.25, 0.0)) * 0.6 + vn(q * 1.9 - vec2(0.0, uTime * 0.3)) * 0.4;
  float swirl = 0.5 + 0.5 * sin(ang * 3.0 + rr * 6.5 - uTime * 1.2 + n * 4.0);
  float body = 1.0 - smoothstep(0.42 + 0.24 * n, 0.98, rr);
  float a = body * (0.5 + 0.5 * n) * vParams.y;
  a *= smoothstep(1.0, 0.78, rr);
  if (a < 0.008) discard;
  vec3 col = mix(vec3(0.7, 0.9, 0.97), vec3(0.96, 0.99, 1.0), n * 0.8 + swirl * 0.2);
  gl_FragColor = vec4(col, clamp(a, 0.0, 0.34));
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

const TONGUE_VERT = /* glsl */ `
uniform vec3 uStart;
uniform vec2 uDir;
uniform float uLen;
uniform float uTime;
uniform float uPhase;
varying vec2 vUv;
varying float vAlong;
void main() {
  float along = position.z;
  float across = position.x;
  vec2 dir = normalize(uDir);
  vec2 perp = vec2(-dir.y, dir.x);
  float arch = 0.12 * sin(along * 3.14159) - 0.12 * along * along;
  float wobble = sin(along * 7.0 - uTime * 22.0 + uPhase) * 0.1 * along;
  float width = mix(0.035, 0.115, sin(along * 3.14159)) * (1.0 - 0.5 * along);
  vec3 base = vec3(
    uStart.x + dir.x * uLen * along + perp.x * wobble,
    uStart.y + arch,
    uStart.z + dir.y * uLen * along + perp.y * wobble
  );
  vec3 wp = base + vec3(perp.x * across * width, 0.035 * sin(along * 9.0 - uTime * 20.0), perp.y * across * width);
  vUv = vec2(across * 0.5 + 0.5, along);
  vAlong = along;
  gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
}
`;

const TONGUE_FRAG = /* glsl */ `
precision highp float;
uniform float uTime;
uniform float uAlpha;
varying vec2 vUv;
varying float vAlong;
void main() {
  float across = vUv.x * 2.0 - 1.0;
  float along = vUv.y;
  float edge = 1.0 - smoothstep(0.6, 1.0, abs(across));
  float ridge = exp(-pow(abs(across * 2.6), 2.0));
  float tipFade = 1.0 - smoothstep(0.85, 1.0, along) * 0.6;
  float a = edge * tipFade * uAlpha;
  if (a < 0.02) discard;
  vec3 base = mix(vec3(0.78, 0.3, 0.36), vec3(0.98, 0.58, 0.62), ridge);
  base = mix(base, vec3(1.0, 0.84, 0.86), smoothstep(0.8, 0.99, ridge) * 0.7);
  base += vec3(0.24, 0.08, 0.1) * sin(along * 18.0 - uTime * 10.0) * 0.18;
  gl_FragColor = vec4(base, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

// --- frost kit visuals ---

const HARE_CAP = 4;
const ROLL_CAP = 8;
const WOOL_CAP = 3;
const FEATHER_CAP = 36;
const GOLDMARK_CAP = 8;
const BLOB_CAP = 8;

const KIT_HARE_VERT = /* glsl */ `
attribute vec3 color;
attribute float aGlow;
attribute vec3 iPos;
attribute vec4 iMisc;
uniform float uTime;
varying vec3 vNormalW;
varying vec3 vWorld;
varying vec3 vColor;
varying float vGlow;
varying float vAlpha;
void main() {
  float yaw = iMisc.x;
  float sc = iMisc.y;
  float cs = cos(yaw);
  float sn = sin(yaw);
  vec3 p = position * sc;
  float bob = sin(uTime * 3.2 + iMisc.w) * 0.04;
  vec3 wp = vec3(p.x * cs + p.z * sn + iPos.x, p.y + iPos.y + bob + 0.02, -p.x * sn + p.z * cs + iPos.z);
  vec3 n = vec3(normal.x * cs + normal.z * sn, normal.y, -normal.x * sn + normal.z * cs);
  vNormalW = n;
  vWorld = wp;
  vColor = color;
  vGlow = aGlow;
  vAlpha = iMisc.z;
  gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
}
`;

const KIT_HARE_FRAG = /* glsl */ `
precision highp float;
uniform float uTime;
varying vec3 vNormalW;
varying vec3 vWorld;
varying vec3 vColor;
varying float vGlow;
varying float vAlpha;
void main() {
  if (vAlpha < 0.01) discard;
  vec3 N = normalize(vNormalW);
  vec3 V = normalize(cameraPosition - vWorld);
  vec3 L = normalize(vec3(-0.42, 0.78, 0.52));
  float ndl = max(dot(N, L), 0.0);
  float toon = 0.54 + 0.34 * smoothstep(0.05, 0.25, ndl) + 0.24 * smoothstep(0.4, 0.68, ndl);
  float rim = pow(max(0.0, 1.0 - max(dot(N, V), 0.0)), 2.4);
  vec3 col = vColor * toon;
  col += vec3(0.44, 0.58, 0.95) * rim * 0.22;
  float pulse = 0.76 + 0.24 * sin(uTime * 5.0 + vWorld.x * 1.7);
  col += vec3(1.0, 0.86, 0.45) * vGlow * 1.4 * pulse;
  gl_FragColor = vec4(col, vAlpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

const KIT_ROLL_VERT = /* glsl */ `
attribute vec3 iPos;
attribute vec4 iAxis;
attribute vec4 iMeta;
varying vec3 vNormalW;
varying vec3 vWorld;
varying vec3 vLocal;
varying vec4 vMeta;
vec3 rotAxis(vec3 v, vec3 axis, float a) {
  float c = cos(a);
  float s = sin(a);
  return v * c + cross(axis, v) * s + axis * dot(axis, v) * (1.0 - c);
}
void main() {
  float radius = iMeta.x;
  vec3 p = rotAxis(position * radius, iAxis.xyz, iAxis.w) + iPos;
  vec3 n = rotAxis(normal, iAxis.xyz, iAxis.w);
  vNormalW = n;
  vWorld = p;
  vLocal = position;
  vMeta = iMeta;
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}
`;

const KIT_ROLL_FRAG = /* glsl */ `
precision highp float;
uniform float uTime;
varying vec3 vNormalW;
varying vec3 vWorld;
varying vec3 vLocal;
varying vec4 vMeta;
float h21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float vn(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2(1.0, 0.0)), f.x), mix(h21(i + vec2(0.0, 1.0)), h21(i + vec2(1.0, 1.0)), f.x), f.y);
}
void main() {
  if (vMeta.w < 0.01) discard;
  vec3 N = normalize(vNormalW);
  vec3 V = normalize(cameraPosition - vWorld);
  float ndl = dot(N, normalize(vec3(-0.42, 0.78, 0.52)));
  float tint = vMeta.y;
  float seed = vMeta.z;
  vec2 sp = vLocal.xz * 2.4 + vLocal.y * 1.6 + seed * 5.0;
  float n = vn(sp + vec2(uTime * 0.25, -uTime * 0.2)) * 0.6 + vn(sp * 2.2 + 3.7) * 0.4;
  float swirl = 0.5 + 0.5 * sin(sp.y * 2.8 + n * 5.2 + sp.x * 1.4);
  vec3 lightC = mix(vec3(0.78, 0.9, 1.0), vec3(1.0, 0.95, 0.8), tint);
  vec3 midC = mix(vec3(0.36, 0.6, 0.96), vec3(1.0, 0.8, 0.44), tint);
  vec3 deepC = mix(vec3(0.12, 0.32, 0.82), vec3(0.76, 0.52, 0.22), tint);
  vec3 col = mix(midC, lightC, smoothstep(0.25, 0.8, swirl * 0.65 + n * 0.5));
  col = mix(col, deepC, smoothstep(0.5, 0.92, (1.0 - swirl) * n + 0.28) * 0.8);
  if (tint < 0.5) {
    // cold icy cracks on the wild snowball
    float crack = 1.0 - smoothstep(0.0, 0.06, abs(n - 0.52));
    col = mix(col, vec3(0.16, 0.38, 0.82), crack * 0.55);
  } else {
    // warm moss flecks on the hero snowball
    float moss = smoothstep(0.68, 0.8, vn(sp * 1.7 + 9.1));
    col = mix(col, vec3(0.4, 0.66, 0.32), moss * 0.62);
  }
  float toon = 0.5 + 0.36 * smoothstep(0.02, 0.28, ndl) + 0.26 * smoothstep(0.42, 0.72, ndl);
  col = col * toon + vec3(0.9, 0.96, 1.0) * smoothstep(0.62, 0.95, ndl) * mix(0.34, 0.24, tint);
  float rim = pow(max(0.0, 1.0 - max(dot(N, V), 0.0)), 2.6);
  col += mix(vec3(0.56, 0.78, 1.0), vec3(1.0, 0.86, 0.56), tint) * rim * 0.55;
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

const KIT_WOOL_VERT = /* glsl */ `
attribute vec3 iPos;
attribute vec4 iParams;
varying vec2 vUv;
varying vec4 vParams;
void main() {
  vUv = uv;
  vParams = iParams;
  float radius = iParams.y;
  vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
  vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
  vec3 center = iPos + vec3(0.0, radius * 0.98, 0.0);
  vec3 wp = center + right * position.x * radius * 3.1 + up * position.y * radius * 3.15;
  gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
}
`;

const KIT_WOOL_FRAG = /* glsl */ `
precision highp float;
uniform float uTime;
varying vec2 vUv;
varying vec4 vParams;
float h21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float vn(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2(1.0, 0.0)), f.x), mix(h21(i + vec2(0.0, 1.0)), h21(i + vec2(1.0, 1.0)), f.x), f.y);
}
void main() {
  float alpha = vParams.x;
  if (alpha < 0.008) discard;
  vec2 p = (vUv - 0.5) * 2.5;
  float r = length(p);
  if (r > 1.2) discard;
  float seed = vParams.z;
  float fluff = vn(p * 3.1 + vec2(uTime * 0.5, seed * 4.0)) * 0.6 + vn(p * 6.3 - vec2(seed * 3.0, uTime * 0.4)) * 0.4;
  float halo = exp(-r * r * 2.1) * (1.0 - smoothstep(0.86, 1.12, r + (fluff - 0.5) * 0.22));
  float rot = uTime * 1.0 + seed * 5.0;
  float tufts = 0.0;
  for (int i = 0; i < 6; i++) {
    float fa = rot + float(i) * 1.0472;
    vec2 c = vec2(cos(fa), sin(fa) * 0.84) * 0.74;
    float d = length(p - c);
    float puff = 1.0 - smoothstep(0.17, 0.32, d + (fluff - 0.5) * 0.08);
    tufts = max(tufts, puff);
  }
  // warm bed of wool under the hero
  float bed = exp(-pow(abs(p.x * 1.9), 2.0) - pow(abs((p.y + 0.55) * 2.4), 2.0)) * 0.7;
  vec3 col = mix(vec3(1.0, 0.52, 0.12), vec3(1.0, 0.84, 0.46), clamp(halo * 0.95 + fluff * 0.2, 0.0, 1.0));
  col = mix(col, vec3(1.0, 0.96, 0.82), clamp(tufts * 1.15, 0.0, 1.0));
  float a = clamp(halo * 0.72 + tufts * 0.92 + bed * 0.62, 0.0, 1.0) * alpha;
  if (a < 0.008) discard;
  gl_FragColor = vec4(col * 1.12, a);
}
`;

const KIT_FEATHER_VERT = /* glsl */ `
attribute vec3 iPos;
attribute vec4 iState;
attribute vec3 iColor;
varying vec2 vUv;
varying vec3 vColor;
varying float vAlpha;
void main() {
  vUv = uv;
  vColor = iColor;
  vAlpha = iState.z;
  float rot = iState.x;
  float sc = iState.y;
  vec2 q = position.xy * vec2(0.62, 1.0);
  float c = cos(rot);
  float s = sin(rot);
  vec2 r = vec2(q.x * c - q.y * s, q.x * s + q.y * c) * sc;
  vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
  vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
  vec3 wp = iPos + right * r.x + up * r.y;
  gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
}
`;

const KIT_FEATHER_FRAG = /* glsl */ `
precision highp float;
varying vec2 vUv;
varying vec3 vColor;
varying float vAlpha;
void main() {
  if (vAlpha < 0.01) discard;
  vec2 p = (vUv - 0.5) * 2.0;
  float y = clamp(p.y, -1.0, 1.0);
  float w = 0.5 * (1.0 - y * y * 0.82) * (0.72 + 0.28 * smoothstep(-0.9, 0.5, y));
  float body = 1.0 - smoothstep(w * 0.72, w, abs(p.x + y * 0.08));
  float notch = length(vec2(p.x + 0.05, p.y - 0.86)) - 0.16;
  body *= smoothstep(0.0, 0.06, notch);
  body *= 1.0 - smoothstep(0.86, 1.0, abs(p.y));
  float quill = 1.0 - smoothstep(0.035, 0.075, abs(p.x + y * 0.08));
  float a = max(body, quill * 0.85) * vAlpha;
  if (a < 0.01) discard;
  vec3 col = mix(vColor * 0.78, vColor * 1.16, smoothstep(-0.5, 0.6, p.y + p.x * 0.4));
  col = mix(col, vec3(1.0, 1.0, 1.0), quill * 0.45 + smoothstep(0.1, 0.8, p.y) * 0.25);
  gl_FragColor = vec4(col, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

const KIT_GOLDMARK_VERT = /* glsl */ `
attribute vec3 iPos;
attribute vec4 iParams;
varying vec2 vLocal;
varying vec4 vParams;
void main() {
  vLocal = position.xz;
  vParams = iParams;
  vec3 wp = iPos + vec3(position.x, 0.0, position.z) * iParams.y;
  gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
}
`;

const KIT_GOLDMARK_FRAG = /* glsl */ `
precision highp float;
uniform float uTime;
varying vec2 vLocal;
varying vec4 vParams;
void main() {
  float age = vParams.x;
  float alpha = vParams.w;
  if (alpha < 0.008) discard;
  float rr = length(vLocal);
  if (rr > 1.35) discard;
  float ang = atan(vLocal.y, vLocal.x);
  float ring = 1.0 - smoothstep(0.0, 0.055, abs(rr - 0.92));
  float ring2 = 1.0 - smoothstep(0.0, 0.03, abs(rr - 0.66));
  float star = pow(abs(cos(ang * 2.0 + vParams.z * 3.0)), 6.0) * (1.0 - smoothstep(0.1, 0.7, rr));
  float glow = exp(-rr * rr * 2.6) * 0.55;
  float breathe = 0.82 + 0.18 * sin(uTime * 4.0 + vParams.z * 6.0);
  float a = clamp((ring * 0.85 + ring2 * 0.35 + star * 0.7 + glow * 0.45) * alpha * breathe, 0.0, 0.92);
  if (a < 0.008) discard;
  vec3 col = mix(vec3(1.0, 0.74, 0.26), vec3(1.0, 0.95, 0.68), clamp(ring + star, 0.0, 1.0));
  gl_FragColor = vec4(col, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

const KIT_BLOB_VERT = /* glsl */ `
attribute vec3 iPos;
attribute vec4 iDims;
varying vec2 vLocal;
varying float vAlpha;
void main() {
  vLocal = position.xz;
  vAlpha = iDims.z;
  vec2 p = position.xz * iDims.xy;
  vec3 wp = iPos + vec3(p.x, 0.0, p.y);
  gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
}
`;

const KIT_BLOB_FRAG = /* glsl */ `
precision highp float;
varying vec2 vLocal;
varying float vAlpha;
void main() {
  float rr = length(vLocal);
  float a = (1.0 - smoothstep(0.12, 1.0, rr)) * vAlpha;
  if (a < 0.006) discard;
  gl_FragColor = vec4(0.05, 0.09, 0.27, clamp(a, 0.0, 0.62));
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

function kwSphere(
  cw: ColorWriter,
  cx: number,
  cy: number,
  cz: number,
  rx: number,
  ry: number,
  rz: number,
  col: THREE.Color,
  hi = 1.06,
  lo = 0.74,
  glow = 0,
  segs = 8,
  rings = 5
): void {
  const ref: [number, number, number] = [cx, cy, cz];
  const pt = (lat: number, lon: number): [number, number, number] => [
    cx + Math.cos(lat) * Math.cos(lon) * rx,
    cy + Math.sin(lat) * ry,
    cz + Math.cos(lat) * Math.sin(lon) * rz,
  ];
  for (let r = 0; r < rings; r++) {
    const lat0 = -Math.PI / 2 + (r / rings) * Math.PI;
    const lat1 = -Math.PI / 2 + ((r + 1) / rings) * Math.PI;
    for (let s = 0; s < segs; s++) {
      const lon0 = (s / segs) * TAU;
      const lon1 = ((s + 1) / segs) * TAU;
      const a = pt(lat0, lon0);
      const b = pt(lat0, lon1);
      const c = pt(lat1, lon1);
      const d = pt(lat1, lon0);
      const tmid = (r + 0.5) / rings;
      const sh = (lo + (hi - lo) * tmid) * (0.94 + 0.1 * Math.cos(lon0 + 0.7));
      if (r === 0) cw.tri(a, d, c, col, sh, glow, ref);
      else if (r === rings - 1) cw.tri(a, b, d, col, sh, glow, ref);
      else {
        cw.tri(a, b, c, col, sh, glow, ref);
        cw.tri(a, c, d, col, sh * 0.96, glow, ref);
      }
    }
  }
}

function kwPrism(
  cw: ColorWriter,
  a: [number, number, number],
  b: [number, number, number],
  r0: number,
  r1: number,
  sides: number,
  col: THREE.Color,
  shadeA = 1,
  shadeB = 1,
  glow = 0,
  capA = false,
  capB = false
): void {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const dz = b[2] - a[2];
  const len = Math.hypot(dx, dy, dz) || 1;
  const ax: [number, number, number] = [dx / len, dy / len, dz / len];
  const refUp: [number, number, number] = Math.abs(ax[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  let ux = ax[1] * refUp[2] - ax[2] * refUp[1];
  let uy = ax[2] * refUp[0] - ax[0] * refUp[2];
  let uz = ax[0] * refUp[1] - ax[1] * refUp[0];
  const ul = Math.hypot(ux, uy, uz) || 1;
  ux /= ul;
  uy /= ul;
  uz /= ul;
  const vx = ax[1] * uz - ax[2] * uy;
  const vy = ax[2] * ux - ax[0] * uz;
  const vz = ax[0] * uy - ax[1] * ux;
  const r0p: [number, number, number][] = [];
  const r1p: [number, number, number][] = [];
  for (let i = 0; i < sides; i++) {
    const ang = (i / sides) * TAU;
    const ca = Math.cos(ang);
    const sa = Math.sin(ang);
    const ox = ux * ca + vx * sa;
    const oy = uy * ca + vy * sa;
    const oz = uz * ca + vz * sa;
    r0p.push([a[0] + ox * r0, a[1] + oy * r0, a[2] + oz * r0]);
    r1p.push([b[0] + ox * r1, b[1] + oy * r1, b[2] + oz * r1]);
  }
  const mid: [number, number, number] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
  for (let i = 0; i < sides; i++) {
    const i1 = (i + 1) % sides;
    const sh = 0.92 + 0.12 * Math.cos((i / sides) * TAU + 0.6);
    cw.tri(r0p[i]!, r0p[i1]!, r1p[i1]!, col, (shadeA + shadeB) * 0.5 * sh, glow, mid);
    cw.tri(r0p[i]!, r1p[i1]!, r1p[i]!, col, (shadeA + shadeB) * 0.5 * sh * 0.96, glow, mid);
  }
  if (capA && r0 > 0.01) {
    for (let i = 0; i < sides; i++) cw.tri(r0p[(i + 1) % sides]!, r0p[i]!, a, col, shadeA * 0.82, glow, mid);
  }
  if (capB && r1 > 0.01) {
    for (let i = 0; i < sides; i++) cw.tri(r1p[i]!, r1p[(i + 1) % sides]!, b, col, shadeB * 1.04, glow, mid);
  }
}

function buildHareGeometry(): THREE.BufferGeometry {
  const cw = new ColorWriter();
  const white = new THREE.Color(0xf7faff);
  const belly = new THREE.Color(0xb9cbe8);
  const earBlue = new THREE.Color(0x9fd0f2);
  const gold = new THREE.Color(0xffd15c);
  const eye = new THREE.Color(0x1d2a5c);
  const pink = new THREE.Color(0xff9ab8);
  kwSphere(cw, 0, 0.42, 0, 0.35, 0.37, 0.33, white, 1.08, 0.7, 0, 9, 6);
  kwSphere(cw, 0, 0.32, 0.1, 0.25, 0.26, 0.25, white, 1.04, 0.72, 0, 8, 5);
  kwSphere(cw, 0, 0.82, 0.14, 0.235, 0.215, 0.23, white, 1.08, 0.74, 0, 9, 6);
  kwPrism(cw, [-0.1, 0.98, 0.08], [-0.17, 1.48, 0.02], 0.08, 0.03, 6, white, 1.05, 0.98, 0, true, true);
  kwPrism(cw, [0.1, 0.98, 0.08], [0.16, 1.44, 0.04], 0.08, 0.03, 6, white, 1.05, 0.98, 0, true, true);
  kwPrism(cw, [-0.1, 1.02, 0.14], [-0.15, 1.38, 0.08], 0.04, 0.018, 5, earBlue, 1.0, 0.95, 0.05);
  kwPrism(cw, [0.1, 1.02, 0.14], [0.14, 1.35, 0.09], 0.04, 0.018, 5, earBlue, 1.0, 0.95, 0.05);
  kwSphere(cw, -0.175, 1.5, 0.01, 0.05, 0.055, 0.05, gold, 1.1, 0.9, 0.95, 5, 4);
  kwSphere(cw, 0.165, 1.46, 0.03, 0.05, 0.055, 0.05, gold, 1.1, 0.9, 0.95, 5, 4);
  kwSphere(cw, 0.14, 0.62, 0.25, 0.042, 0.048, 0.036, gold, 1.1, 0.9, 0.85, 5, 4);
  kwSphere(cw, -0.14, 0.62, 0.25, 0.042, 0.048, 0.036, gold, 1.1, 0.9, 0.85, 5, 4);
  kwSphere(cw, 0, 0.4, -0.33, 0.13, 0.13, 0.13, white, 1.08, 0.85, 0.04, 7, 4);
  for (const sx of [-1, 1]) kwSphere(cw, sx * 0.115, 0.87, 0.3, 0.042, 0.055, 0.035, eye, 1, 0.8, 0, 5, 4);
  kwSphere(cw, 0, 0.79, 0.37, 0.042, 0.034, 0.032, pink, 1.05, 0.9, 0.05, 5, 4);
  kwSphere(cw, -0.13, 0.12, 0.25, 0.095, 0.075, 0.14, white, 1.05, 0.82, 0, 6, 4);
  kwSphere(cw, 0.13, 0.12, 0.25, 0.095, 0.075, 0.14, white, 1.05, 0.82, 0, 6, 4);
  kwSphere(cw, 0, 0.3, 0.2, 0.17, 0.15, 0.13, belly, 0.98, 0.86, 0, 6, 4);
  return cw.geometry();
}

export function createKitViews(deps: ViewDeps): StageViews {
  const { scene, world, quality } = deps;
  const high = quality === 'high';
  const root = new THREE.Group();
  root.name = 'kit_views';
  scene.add(root);
  const uTime = { value: 0 };
  const rng = mulberry32(0x1c1175);

  const geodeDuration = CAVE_KITS.geode.duration;
  const bubbleRadius = CAVE_KITS.tidalShell.bubbleRadius;

  // --- burrow mounds ---
  const moundMat = new THREE.ShaderMaterial({
    uniforms: { uTime },
    vertexShader: MOUND_VERT,
    fragmentShader: MOUND_FRAG,
  });
  const moundBase = buildMoundGeometry();
  const mounds = makeInstanced(
    moundBase,
    moundMat,
    [
      ['iPos', 3],
      ['iMound', 4],
    ],
    MOUND_CAP
  );
  mounds.mesh.renderOrder = 1;
  root.add(mounds.mesh);
  const mPos = mounds.attrs.iPos!.array as Float32Array;
  const mVal = mounds.attrs.iMound!.array as Float32Array;

  // --- geode crystals ---
  const geodeMat = new THREE.ShaderMaterial({
    uniforms: { uTime },
    vertexShader: GEODE_VERT,
    fragmentShader: GEODE_FRAG,
  });
  const geodeBase = buildCrystalClusterGeometry('geode');
  const geodes = makeInstanced(
    geodeBase,
    geodeMat,
    [
      ['iPos', 3],
      ['iState', 4],
    ],
    GEODE_CAP
  );
  geodes.mesh.renderOrder = 2;
  root.add(geodes.mesh);
  const gPos = geodes.attrs.iPos!.array as Float32Array;
  const gState = geodes.attrs.iState!.array as Float32Array;

  // --- tidal bubble ---
  const bubbleMat = new THREE.ShaderMaterial({
    uniforms: {
      uTime,
      uAlpha: { value: 0 },
      uColorA: { value: new THREE.Color(0x3b9cf6) },
      uColorB: { value: new THREE.Color(0x8fe9ff) },
    },
    vertexShader: BUBBLE_VERT,
    fragmentShader: BUBBLE_FRAG,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    side: THREE.FrontSide,
  });
  const bubble = new THREE.Mesh(new THREE.SphereGeometry(1, 28, 18), bubbleMat);
  bubble.frustumCulled = false;
  bubble.renderOrder = 3;
  bubble.visible = false;
  root.add(bubble);

  // --- motes ---
  const motes = high ? new MoteField(160, 0x1c1176) : null;
  if (motes) root.add(motes.mesh);

  const forestKits = createForestKitFx(deps, root, uTime);
  const archiveKits = createArchiveKitFx(deps, root, uTime);
  const chargedKits = createChargedKitFx(deps, root, uTime);

  // --- ember kit resources ---
  const emberPuffs = new EmberPuffField(high ? 150 : 64, 0x1c1177);
  root.add(emberPuffs.mesh);
  const emberRings = new EmberRingPool(10);
  root.add(emberRings.mesh);
  const frostRings = new EmberRingPool(10);
  frostRings.mesh.renderOrder = 2.3;
  root.add(frostRings.mesh);

  const plateMat = new THREE.ShaderMaterial({
    uniforms: { uTime },
    vertexShader: PLATE_VERT,
    fragmentShader: PLATE_FRAG,
    transparent: true,
    depthWrite: true,
    depthTest: true,
  });
  const plates = makeInstanced(
    buildPlateGeometry(),
    plateMat,
    [
      ['iPos', 3],
      ['iOrbit', 4],
      ['iState', 4],
    ],
    15
  );
  plates.mesh.renderOrder = 3;
  root.add(plates.mesh);
  const plPos = plates.attrs.iPos!.array as Float32Array;
  const plOrbit = plates.attrs.iOrbit!.array as Float32Array;
  const plState = plates.attrs.iState!.array as Float32Array;

  const shimmerMat = new THREE.ShaderMaterial({
    uniforms: { uTime },
    vertexShader: SHIMMER_VERT,
    fragmentShader: SHIMMER_FRAG,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    side: THREE.DoubleSide,
    blending: THREE.NormalBlending,
  });
  const shimmers = makeInstanced(
    buildShaderQuad(),
    shimmerMat,
    [
      ['iPos', 3],
      ['iState', 4],
    ],
    3
  );
  shimmers.mesh.renderOrder = 5;
  root.add(shimmers.mesh);
  const shPos = shimmers.attrs.iPos!.array as Float32Array;
  const shState = shimmers.attrs.iState!.array as Float32Array;

  const cloudMat = new THREE.ShaderMaterial({
    uniforms: { uTime },
    vertexShader: CLOUD_VERT,
    fragmentShader: CLOUD_FRAG,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    side: THREE.DoubleSide,
  });
  const clouds = makeInstanced(
    buildFlatQuad(),
    cloudMat,
    [
      ['iPos', 3],
      ['iParams', 4],
    ],
    3
  );
  clouds.mesh.renderOrder = 1.15;
  root.add(clouds.mesh);
  const clPos = clouds.attrs.iPos!.array as Float32Array;
  const clParams = clouds.attrs.iParams!.array as Float32Array;

  const tongueMat = new THREE.ShaderMaterial({
    uniforms: {
      uTime,
      uStart: { value: new THREE.Vector3() },
      uDir: { value: new THREE.Vector2(0, 1) },
      uLen: { value: 0 },
      uPhase: { value: 0 },
      uAlpha: { value: 0 },
    },
    vertexShader: TONGUE_VERT,
    fragmentShader: TONGUE_FRAG,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    side: THREE.DoubleSide,
  });
  const tongueMesh = new THREE.Mesh(buildTongueGeometry(), tongueMat);
  tongueMesh.frustumCulled = false;
  tongueMesh.renderOrder = 5;
  tongueMesh.visible = false;
  root.add(tongueMesh);

  const hideAlpha = new Float32Array(3);
  const hideWas = new Uint8Array(3);
  const hideWave = new Uint8Array(3);
  const cloakWasHidden = new Uint8Array(3);
  const cloakRoot: (THREE.Object3D | null)[] = [null, null, null];
  const tuskAccum = new Float32Array(3);
  const hopWas = new Uint8Array(3);
  let tongueT = 0;
  let tongueWasActive = false;
  let tongueX = 0;
  let tongueY = 0;
  let tongueZ = 0;
  let tongueDX = 0;
  let tongueDZ = 1;
  let tonguePhase = 0;

  const resetEmber = (): void => {
    emberPuffs.clear();
    emberRings.clear();
    plates.geo.instanceCount = 0;
    plates.mesh.visible = false;
    shimmers.geo.instanceCount = 0;
    shimmers.mesh.visible = false;
    clouds.geo.instanceCount = 0;
    clouds.mesh.visible = false;
    tongueMesh.visible = false;
    tongueMat.uniforms.uAlpha!.value = 0;
    tongueT = 0;
    tongueWasActive = false;
    hideAlpha.fill(0);
    hideWas.fill(0);
    hideWave.fill(0);
    cloakWasHidden.fill(0);
    for (let i = 0; i < 3; i++) cloakRoot[i] = null;
    tuskAccum.fill(0);
    hopWas.fill(0);
  };

  const geodeEntries: GeodeEntry[] = [];
  for (let i = 0; i < GEODE_CAP; i++) {
    geodeEntries.push({
      active: false,
      x: 0,
      z: 0,
      age: 0,
      fade: 0,
      seen: false,
      flash: 0,
      phase: 0,
      sparkT: 0,
      lastSeq: 0,
    });
  }
  let bubbleFade = 0;
  let time = 0;
  let disposed = false;
  let moundCount = 0;

  const addMound = (x: number, z: number, scale: number, phase: number, strength: number): void => {
    if (moundCount >= MOUND_CAP) return;
    const gy = world.heightAt(x, z);
    const o3 = moundCount * 3;
    const o4 = moundCount * 4;
    mPos[o3] = x;
    mPos[o3 + 1] = gy;
    mPos[o3 + 2] = z;
    mVal[o4] = scale;
    mVal[o4 + 1] = phase;
    mVal[o4 + 2] = strength;
    mVal[o4 + 3] = 0;
    moundCount++;
    if (motes && rng() < 0.14) {
      const a = rng() * TAU;
      motes.spawn(
        x + Math.cos(a) * 0.55 * scale,
        gy + 0.26 + rng() * 0.2,
        z + Math.sin(a) * 0.55 * scale,
        Math.cos(a) * (0.3 + rng() * 0.5),
        0.35 + rng() * 0.45,
        Math.sin(a) * (0.3 + rng() * 0.5),
        0.5 + rng() * 0.45,
        0.11 + rng() * 0.08,
        0.56,
        0.42,
        0.3,
        -1.5,
        0.9,
        0.3
      );
    }
  };

  const digX = new Float32Array(DIG_CAP);
  const digZ = new Float32Array(DIG_CAP);
  const digLeft = new Float32Array(DIG_CAP);
  let digNext = 0;

  /** The mound a familiar digs under, plus a row of settling earth behind it. */
  const addDig = (x: number, z: number, scale: number, phase: number, strength: number): void => {
    addMound(x, z, scale, phase, strength);
    for (let i = 0; i < DIG_CAP; i++) {
      if (digLeft[i]! > DIG_SETTLE * 0.4 && Math.hypot(digX[i]! - x, digZ[i]! - z) < DIG_STEP) return;
    }
    digX[digNext] = x;
    digZ[digNext] = z;
    digLeft[digNext] = DIG_SETTLE;
    digNext = (digNext + 1) % DIG_CAP;
  };

  const updateDigs = (dt: number): void => {
    for (let i = 0; i < DIG_CAP; i++) {
      if (digLeft[i]! <= 0) continue;
      digLeft[i] = Math.max(0, digLeft[i]! - dt);
      addMound(digX[i]!, digZ[i]!, 0.62 * smoothstep(0, DIG_SETTLE, digLeft[i]!), i * 1.9, 0.15);
    }
  };

  // --- frost kit resources ---
  const hareMat = new THREE.ShaderMaterial({
    uniforms: { uTime },
    vertexShader: KIT_HARE_VERT,
    fragmentShader: KIT_HARE_FRAG,
    transparent: true,
    depthWrite: false,
    depthTest: true,
  });
  const haresInst = makeInstanced(
    buildHareGeometry(),
    hareMat,
    [
      ['iPos', 3],
      ['iMisc', 4],
    ],
    HARE_CAP
  );
  haresInst.mesh.name = 'kit_frost_hare';
  haresInst.mesh.renderOrder = 3.2;
  root.add(haresInst.mesh);
  const harePos = haresInst.attrs.iPos!.array as Float32Array;
  const hareMisc = haresInst.attrs.iMisc!.array as Float32Array;

  const rollMat = new THREE.ShaderMaterial({
    uniforms: { uTime },
    vertexShader: KIT_ROLL_VERT,
    fragmentShader: KIT_ROLL_FRAG,
  });
  const rollInst = makeInstanced(
    new THREE.SphereGeometry(1, 18, 12),
    rollMat,
    [
      ['iPos', 3],
      ['iAxis', 4],
      ['iMeta', 4],
    ],
    ROLL_CAP
  );
  rollInst.mesh.name = 'kit_frost_snowball';
  rollInst.mesh.renderOrder = 3.4;
  root.add(rollInst.mesh);
  const rollPos = rollInst.attrs.iPos!.array as Float32Array;
  const rollAxis = rollInst.attrs.iAxis!.array as Float32Array;
  const rollMeta = rollInst.attrs.iMeta!.array as Float32Array;

  const woolMat = new THREE.ShaderMaterial({
    uniforms: { uTime },
    vertexShader: KIT_WOOL_VERT,
    fragmentShader: KIT_WOOL_FRAG,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
  const woolInst = makeInstanced(
    buildShaderQuad(),
    woolMat,
    [
      ['iPos', 3],
      ['iParams', 4],
    ],
    WOOL_CAP
  );
  woolInst.mesh.name = 'kit_frost_wool_glow';
  woolInst.mesh.renderOrder = 4.3;
  root.add(woolInst.mesh);
  const woolPos = woolInst.attrs.iPos!.array as Float32Array;
  const woolPar = woolInst.attrs.iParams!.array as Float32Array;

  const featherMat = new THREE.ShaderMaterial({
    uniforms: {},
    vertexShader: KIT_FEATHER_VERT,
    fragmentShader: KIT_FEATHER_FRAG,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    side: THREE.DoubleSide,
  });
  const featherInst = makeInstanced(
    buildShaderQuad(),
    featherMat,
    [
      ['iPos', 3],
      ['iState', 4],
      ['iColor', 3],
    ],
    FEATHER_CAP
  );
  featherInst.mesh.name = 'kit_frost_feathers';
  featherInst.mesh.renderOrder = 4.4;
  root.add(featherInst.mesh);
  const fePos = featherInst.attrs.iPos!.array as Float32Array;
  const feState = featherInst.attrs.iState!.array as Float32Array;
  const feCol = featherInst.attrs.iColor!.array as Float32Array;
  const feActive = new Uint8Array(FEATHER_CAP);
  const fePx = new Float32Array(FEATHER_CAP);
  const fePy = new Float32Array(FEATHER_CAP);
  const fePz = new Float32Array(FEATHER_CAP);
  const feVx = new Float32Array(FEATHER_CAP);
  const feVy = new Float32Array(FEATHER_CAP);
  const feVz = new Float32Array(FEATHER_CAP);
  const feRot = new Float32Array(FEATHER_CAP);
  const feSpin = new Float32Array(FEATHER_CAP);
  const feAge = new Float32Array(FEATHER_CAP);
  const feLife = new Float32Array(FEATHER_CAP);
  const feSize = new Float32Array(FEATHER_CAP);
  const feCr = new Float32Array(FEATHER_CAP);
  const feCg = new Float32Array(FEATHER_CAP);
  const feCb = new Float32Array(FEATHER_CAP);
  const fePhase = new Float32Array(FEATHER_CAP);
  let feCursor = 0;

  const goldMat = new THREE.ShaderMaterial({
    uniforms: { uTime },
    vertexShader: KIT_GOLDMARK_VERT,
    fragmentShader: KIT_GOLDMARK_FRAG,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    side: THREE.DoubleSide,
  });
  const goldInst = makeInstanced(
    buildFlatQuad(),
    goldMat,
    [
      ['iPos', 3],
      ['iParams', 4],
    ],
    GOLDMARK_CAP
  );
  goldInst.mesh.name = 'kit_frost_gold_marks';
  goldInst.mesh.renderOrder = 0.86;
  root.add(goldInst.mesh);
  const gmPos = goldInst.attrs.iPos!.array as Float32Array;
  const gmPar = goldInst.attrs.iParams!.array as Float32Array;
  const gmActive = new Uint8Array(GOLDMARK_CAP);
  const gmX = new Float32Array(GOLDMARK_CAP);
  const gmZ = new Float32Array(GOLDMARK_CAP);
  const gmAge = new Float32Array(GOLDMARK_CAP);
  const gmLife = new Float32Array(GOLDMARK_CAP);
  const gmSize = new Float32Array(GOLDMARK_CAP);
  const gmSeed = new Float32Array(GOLDMARK_CAP);
  let gmCursor = 0;

  const blobMat = new THREE.ShaderMaterial({
    uniforms: {},
    vertexShader: KIT_BLOB_VERT,
    fragmentShader: KIT_BLOB_FRAG,
    transparent: true,
    depthWrite: false,
    depthTest: true,
  });
  const blobInst = makeInstanced(
    buildFlatQuad(),
    blobMat,
    [
      ['iPos', 3],
      ['iDims', 4],
    ],
    BLOB_CAP
  );
  blobInst.mesh.name = 'kit_frost_shadows';
  blobInst.mesh.renderOrder = 1.08;
  root.add(blobInst.mesh);
  const blPos = blobInst.attrs.iPos!.array as Float32Array;
  const blDims = blobInst.attrs.iDims!.array as Float32Array;
  let blobCursor = 0;

  const heroFrost = [0, 1, 2].map(() => ({
    lastAnimSeq: -1,
    lastCastId: -1,
    blizzardT: 0,
    bx: 0,
    bz: 0,
    dx: 0,
    dz: 1,
    dyaw: 0,
  }));
  const glintTracks = new Map<number, { x: number; z: number; seq: number; acc: number }>();
  const hushTracks = new Map<
    number,
    { seq: number; t: number; x: number; z: number; locked: boolean; acc: number; wasDiving: boolean }
  >();

  const resetFrostKits = (): void => {
    haresInst.geo.instanceCount = 0;
    haresInst.mesh.visible = false;
    rollInst.geo.instanceCount = 0;
    rollInst.mesh.visible = false;
    woolInst.geo.instanceCount = 0;
    woolInst.mesh.visible = false;
    feActive.fill(0);
    featherInst.geo.instanceCount = 0;
    featherInst.mesh.visible = false;
    feCursor = 0;
    gmActive.fill(0);
    goldInst.geo.instanceCount = 0;
    goldInst.mesh.visible = false;
    gmCursor = 0;
    blobCursor = 0;
    blobInst.geo.instanceCount = 0;
    blobInst.mesh.visible = false;
    frostRings.clear();
    glintTracks.clear();
    hushTracks.clear();
    for (let i = 0; i < 3; i++) {
      const hf = heroFrost[i]!;
      hf.lastAnimSeq = -1;
      hf.lastCastId = -1;
      hf.blizzardT = 0;
    }
  };

  const reset = (): void => {
    for (let i = 0; i < GEODE_CAP; i++) {
      const e = geodeEntries[i]!;
      e.active = false;
      e.age = 0;
      e.fade = 0;
      e.flash = 0;
    }
    digLeft.fill(0);
    bubbleFade = 0;
    bubble.visible = false;
    mounds.geo.instanceCount = 0;
    mounds.mesh.visible = false;
    geodes.geo.instanceCount = 0;
    geodes.mesh.visible = false;
    if (motes) motes.clear();
    resetEmber();
    resetFrostKits();
    forestKits.reset();
    archiveKits.reset();
    chargedKits.reset();
  };

  const emitLidPuff = (x: number, y: number, z: number, dirX: number, dirZ: number, power: number): void => {
    const a = rng() * TAU;
    const sp = 0.15 + rng() * 0.35 * power;
    emberPuffs.spawn(
      x + Math.cos(a) * 0.27,
      y,
      z + Math.sin(a) * 0.27,
      dirX * (0.35 + rng() * 0.5) * power + Math.cos(a) * sp,
      0.75 + rng() * 0.75 * power,
      dirZ * (0.35 + rng() * 0.5) * power + Math.sin(a) * sp,
      0.55 + rng() * 0.55,
      0.22 + rng() * 0.12,
      0.85 + rng() * 0.55,
      0.9,
      0.96,
      1.0,
      0.26 + rng() * 0.08,
      0.85,
      0.25,
      0.28
    );
  };

  const spawnGroundDust = (
    x: number,
    z: number,
    vx: number,
    vz: number,
    count: number,
    radius: number,
    up: number
  ): void => {
    const gy = world.heightAt(x, z);
    const n = high ? count : Math.max(1, Math.ceil(count * 0.5));
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU + rng() * 0.5;
      const r = radius * (0.2 + rng() * 0.8);
      emberPuffs.spawn(
        x + Math.cos(a) * r,
        gy + 0.14 + rng() * 0.12,
        z + Math.sin(a) * r,
        vx * (0.5 + rng() * 0.6) + Math.cos(a) * 0.55,
        0.45 + rng() * up,
        vz * (0.5 + rng() * 0.6) + Math.sin(a) * 0.55,
        0.5 + rng() * 0.55,
        0.26 + rng() * 0.14,
        0.9 + rng() * 0.55,
        0.66,
        0.55,
        0.4,
        0.3 + rng() * 0.1,
        1.1,
        0.2,
        0.25
      );
    }
  };

  const spawnFeather = (
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    size: number,
    life: number,
    cr: number,
    cg: number,
    cb: number
  ): void => {
    let idx = -1;
    for (let n = 0; n < FEATHER_CAP; n++) {
      const i = (feCursor + n) % FEATHER_CAP;
      if (!feActive[i]) {
        idx = i;
        feCursor = (i + 1) % FEATHER_CAP;
        break;
      }
    }
    if (idx < 0) {
      idx = feCursor;
      feCursor = (feCursor + 1) % FEATHER_CAP;
    }
    feActive[idx] = 1;
    fePx[idx] = x;
    fePy[idx] = y;
    fePz[idx] = z;
    feVx[idx] = vx;
    feVy[idx] = vy;
    feVz[idx] = vz;
    feRot[idx] = rng() * TAU;
    feSpin[idx] = (rng() - 0.5) * 5.5;
    feAge[idx] = 0;
    feLife[idx] = life;
    feSize[idx] = size;
    feCr[idx] = cr;
    feCg[idx] = cg;
    feCb[idx] = cb;
    fePhase[idx] = rng() * TAU;
  };

  const updateFeathers = (dt: number): void => {
    let count = 0;
    for (let i = 0; i < FEATHER_CAP; i++) {
      if (!feActive[i]) continue;
      feAge[i] = feAge[i]! + dt;
      const life = feLife[i]!;
      if (feAge[i]! >= life) {
        feActive[i] = 0;
        continue;
      }
      const t = feAge[i]! / life;
      const ph = fePhase[i]!;
      const drag = Math.exp(-1.5 * dt);
      feVx[i] = feVx[i]! * drag + Math.sin(time * 2.6 + ph) * 0.55 * dt;
      feVz[i] = feVz[i]! * drag + Math.cos(time * 2.1 + ph * 1.3) * 0.55 * dt;
      feVy[i] = feVy[i]! * drag - 0.55 * dt;
      fePx[i] = fePx[i]! + feVx[i]! * dt;
      fePy[i] = fePy[i]! + feVy[i]! * dt + Math.sin(time * 3.1 + ph) * 0.16 * dt;
      fePz[i] = fePz[i]! + feVz[i]! * dt;
      feRot[i] = feRot[i]! + feSpin[i]! * dt + Math.sin(time * 2.2 + ph) * 0.4 * dt;
      const fadeIn = Math.min(1, t / 0.1);
      const fadeOut = t > 0.7 ? Math.max(0, 1 - (t - 0.7) / 0.3) : 1;
      const sc = feSize[i]! * (0.8 + 0.3 * Math.sin(Math.min(1, t * 1.2) * Math.PI * 0.5));
      const o3 = count * 3;
      const o4 = count * 4;
      fePos[o3] = fePx[i]!;
      fePos[o3 + 1] = fePy[i]!;
      fePos[o3 + 2] = fePz[i]!;
      feState[o4] = feRot[i]!;
      feState[o4 + 1] = sc;
      feState[o4 + 2] = fadeIn * fadeOut * 0.95;
      feState[o4 + 3] = 0;
      feCol[o3] = feCr[i]!;
      feCol[o3 + 1] = feCg[i]!;
      feCol[o3 + 2] = feCb[i]!;
      count++;
    }
    featherInst.geo.instanceCount = count;
    featherInst.mesh.visible = count > 0;
    if (count > 0) {
      featherInst.attrs.iPos!.needsUpdate = true;
      featherInst.attrs.iState!.needsUpdate = true;
      featherInst.attrs.iColor!.needsUpdate = true;
    }
  };

  const addGoldMark = (x: number, z: number, size: number): void => {
    let idx = -1;
    for (let n = 0; n < GOLDMARK_CAP; n++) {
      const i = (gmCursor + n) % GOLDMARK_CAP;
      if (!gmActive[i]) {
        idx = i;
        gmCursor = (i + 1) % GOLDMARK_CAP;
        break;
      }
    }
    if (idx < 0) {
      idx = gmCursor;
      gmCursor = (gmCursor + 1) % GOLDMARK_CAP;
    }
    gmActive[idx] = 1;
    gmX[idx] = x;
    gmZ[idx] = z;
    gmAge[idx] = 0;
    gmLife[idx] = 1.8;
    gmSize[idx] = size;
    gmSeed[idx] = rng() * 5;
  };

  const updateGoldMarks = (dt: number): void => {
    let count = 0;
    for (let i = 0; i < GOLDMARK_CAP; i++) {
      if (!gmActive[i]) continue;
      gmAge[i] = gmAge[i]! + dt;
      if (gmAge[i]! >= gmLife[i]!) {
        gmActive[i] = 0;
        continue;
      }
      const t = gmAge[i]! / gmLife[i]!;
      const alpha = Math.min(1, t / 0.06) * (1 - smoothstep(0.62, 1.0, t));
      const o3 = count * 3;
      const o4 = count * 4;
      gmPos[o3] = gmX[i]!;
      gmPos[o3 + 1] = world.heightAt(gmX[i]!, gmZ[i]!) + 0.064 + i * 0.0011;
      gmPos[o3 + 2] = gmZ[i]!;
      gmPar[o4] = t;
      gmPar[o4 + 1] = gmSize[i]! * (0.82 + 0.18 * Math.min(1, t * 4));
      gmPar[o4 + 2] = gmSeed[i]!;
      gmPar[o4 + 3] = alpha;
      count++;
    }
    goldInst.geo.instanceCount = count;
    goldInst.mesh.visible = count > 0;
    if (count > 0) {
      goldInst.attrs.iPos!.needsUpdate = true;
      goldInst.attrs.iParams!.needsUpdate = true;
    }
  };

  const addBlob = (x: number, z: number, rx: number, rz: number, alpha: number): void => {
    if (blobCursor >= BLOB_CAP || alpha <= 0.004) return;
    const o3 = blobCursor * 3;
    const o4 = blobCursor * 4;
    blPos[o3] = x;
    blPos[o3 + 1] = world.heightAt(x, z) + 0.06;
    blPos[o3 + 2] = z;
    blDims[o4] = rx;
    blDims[o4 + 1] = rz;
    blDims[o4 + 2] = alpha;
    blDims[o4 + 3] = 0;
    blobCursor++;
  };

  const flushBlobs = (): void => {
    blobInst.geo.instanceCount = blobCursor;
    blobInst.mesh.visible = blobCursor > 0;
    if (blobCursor > 0) {
      blobInst.attrs.iPos!.needsUpdate = true;
      blobInst.attrs.iDims!.needsUpdate = true;
    }
  };

  let rollCount = 0;
  const addFrostRoll = (
    x: number,
    z: number,
    axisX: number,
    axisZ: number,
    radius: number,
    travelled: number,
    tint: number,
    seed: number
  ): void => {
    if (rollCount >= ROLL_CAP) return;
    const gy = world.heightAt(x, z);
    const o3 = rollCount * 3;
    const o4 = rollCount * 4;
    rollPos[o3] = x;
    rollPos[o3 + 1] = gy + radius * 0.92;
    rollPos[o3 + 2] = z;
    rollAxis[o4] = axisX;
    rollAxis[o4 + 1] = 0;
    rollAxis[o4 + 2] = axisZ;
    rollAxis[o4 + 3] = travelled / Math.max(0.22, radius);
    rollMeta[o4] = radius;
    rollMeta[o4 + 1] = tint;
    rollMeta[o4 + 2] = seed;
    rollMeta[o4 + 3] = 1;
    rollCount++;
  };

  const syncFrostKitFx = (game: Game, dt: number): void => {
    blobCursor = 0;
    let hareCount = 0;
    rollCount = 0;
    let woolCount = 0;
    const fk = game.frostKits;
    const heroes = game.heroes ?? [];

    if (fk) {
      // --- Snow Double hares ---
      for (let i = 0; i < fk.hares.length && hareCount < HARE_CAP; i++) {
        const h = fk.hares[i]!;
        if (h.remaining <= 0) continue;
        const elapsed = h.duration - h.remaining;
        const alpha = Math.min(smoothstep(0, 0.14, elapsed), smoothstep(0, 0.22, h.remaining));
        const gy = world.heightAt(h.x, h.z);
        const pop = 0.7 + 0.3 * smoothstep(0, 0.14, elapsed);
        const o3 = hareCount * 3;
        const o4 = hareCount * 4;
        harePos[o3] = h.x;
        harePos[o3 + 1] = gy + 0.02;
        harePos[o3 + 2] = h.z;
        hareMisc[o4] = Math.sin(time * 0.8 + i * 1.7) * 0.55 + 0.2;
        hareMisc[o4 + 1] = 0.98 * pop;
        hareMisc[o4 + 2] = alpha;
        hareMisc[o4 + 3] = i * 1.9 + 0.5;
        hareCount++;
        if (motes && rng() < dt * 8) {
          const a = rng() * TAU;
          const rr = 0.25 + rng() * 0.35;
          motes.spawn(
            h.x + Math.cos(a) * rr,
            gy + 0.35 + rng() * 0.85,
            h.z + Math.sin(a) * rr,
            Math.cos(a) * 0.25,
            0.5 + rng() * 0.7,
            Math.sin(a) * 0.25,
            0.55 + rng() * 0.45,
            0.1 + rng() * 0.07,
            1.0,
            0.86,
            0.46,
            0.25,
            0.5,
            0.25
          );
        }
      }

      // --- Glitter Run trails and runners ---
      for (let i = 0; i < fk.trails.length; i++) {
        const tr = fk.trails[i]!;
        if (tr.remaining <= 0) continue;
        const fade = smoothstep(0, 0.35, tr.remaining);
        if (motes && rng() < dt * 24 * fade) {
          const a = rng() * TAU;
          const rr = Math.sqrt(rng()) * tr.radius * 0.92;
          const px = tr.x + Math.cos(a) * rr;
          const pz = tr.z + Math.sin(a) * rr;
          motes.spawn(
            px,
            world.heightAt(px, pz) + 0.12 + rng() * 0.35,
            pz,
            (rng() - 0.5) * 0.3,
            0.55 + rng() * 0.85,
            (rng() - 0.5) * 0.3,
            0.5 + rng() * 0.4,
            0.09 + rng() * 0.07,
            1.0,
            0.84 + rng() * 0.14,
            0.4 + rng() * 0.4,
            0.8,
            0.5,
            0.3
          );
        }
        if (rng() < dt * 3.5 * fade) {
          frostRings.spawn(
            tr.x,
            world.heightAt(tr.x, tr.z) + 0.09,
            tr.z,
            tr.radius * 0.72,
            tr.radius * 0.98,
            0.07,
            0.5,
            0xffd15c,
            0.42,
            false
          );
        }
      }
      for (let i = 0; i < fk.runs.length; i++) {
        const run = fk.runs[i]!;
        const hero = heroes[run.heroIndex];
        if (!hero || hero.down || hero.active === false) continue;
        if (motes && rng() < dt * 34) {
          const side = (rng() - 0.5) * 0.6;
          const back = 0.15 + rng() * 0.45;
          const px = hero.x - Math.sin(hero.yaw) * back - Math.cos(hero.yaw) * side;
          const pz = hero.z - Math.cos(hero.yaw) * back + Math.sin(hero.yaw) * side;
          motes.spawn(
            px,
            world.heightAt(px, pz) + 0.18 + rng() * 0.55,
            pz,
            (rng() - 0.5) * 0.35,
            0.4 + rng() * 0.7,
            (rng() - 0.5) * 0.35,
            0.45 + rng() * 0.35,
            0.09 + rng() * 0.06,
            1.0,
            0.88,
            0.52,
            0.25,
            0.5,
            0.3
          );
        }
      }

      // --- Woolly Huddle ---
      for (let i = 0; i < fk.huddles.length && woolCount < WOOL_CAP; i++) {
        const h = fk.huddles[i]!;
        const hero = heroes[h.heroIndex];
        if (!hero || hero.down || hero.active === false || h.remaining <= 0) continue;
        const elapsed = 3 - h.remaining;
        const alpha = Math.min(smoothstep(0, 0.22, elapsed), smoothstep(0, 0.3, h.remaining));
        const radius = Math.max(hero.radius * 2.1, 0.92);
        const gy = world.heightAt(hero.x, hero.z);
        const o3 = woolCount * 3;
        const o4 = woolCount * 4;
        woolPos[o3] = hero.x;
        woolPos[o3 + 1] = gy + (hero.y ?? 0) * 0.3;
        woolPos[o3 + 2] = hero.z;
        woolPar[o4] = alpha;
        woolPar[o4 + 1] = radius;
        woolPar[o4 + 2] = h.heroIndex * 1.7 + 0.4;
        woolPar[o4 + 3] = clamp(h.shield / h.full, 0, 1);
        woolCount++;
        if (rng() < dt * 54 * alpha) {
          const a = rng() * TAU;
          const rr = radius * (0.75 + rng() * 0.55);
          emberPuffs.spawn(
            hero.x + Math.cos(a) * rr,
            gy + 0.25 + rng() * 1.35,
            hero.z + Math.sin(a) * rr,
            -Math.sin(a) * 0.55 + (rng() - 0.5) * 0.25,
            0.3 + rng() * 0.45,
            Math.cos(a) * 0.55 + (rng() - 0.5) * 0.25,
            0.75 + rng() * 0.55,
            0.34 + rng() * 0.2,
            1.0 + rng() * 0.45,
            1.0,
            0.88 + rng() * 0.08,
            0.56 + rng() * 0.14,
            0.62,
            0.7,
            0.3,
            0.25
          );
        }
        if (rng() < dt * 2.1 * alpha) {
          frostRings.spawn(hero.x, gy + 0.1, hero.z, radius * 0.6, radius * 1.15, 0.15, 0.8, 0xffd27a, 0.78, false);
        }
        if (motes && rng() < dt * 10 * alpha) {
          const a = rng() * TAU;
          const rr = radius * (0.3 + rng() * 0.6);
          motes.spawn(
            hero.x + Math.cos(a) * rr,
            gy + 0.35 + rng() * 1.1,
            hero.z + Math.sin(a) * rr,
            Math.cos(a) * 0.2,
            0.4 + rng() * 0.6,
            Math.sin(a) * 0.2,
            0.6 + rng() * 0.45,
            0.09 + rng() * 0.06,
            1.0,
            0.8,
            0.4,
            0.25,
            0.4,
            0.3
          );
        }
      }

      // --- Hero Mammoss snowballs (warm cream tint) ---
      for (let i = 0; i < fk.rolls.length; i++) {
        const roll = fk.rolls[i]!;
        if (roll.radius <= 0.01) continue;
        const before = rollCount;
        addFrostRoll(roll.x, roll.z, roll.dirZ, -roll.dirX, roll.radius, roll.travelled, 1, i * 1.31 + 0.4);
        if (rollCount > before && rng() < dt * 16) {
          const gy = world.heightAt(roll.x, roll.z);
          emberPuffs.spawn(
            roll.x - roll.dirX * roll.radius * 0.5 + (rng() - 0.5) * roll.radius * 0.7,
            gy + 0.14 + rng() * 0.14,
            roll.z - roll.dirZ * roll.radius * 0.5 + (rng() - 0.5) * roll.radius * 0.7,
            -roll.dirX * (0.7 + rng() * 0.8) + (rng() - 0.5) * 0.5,
            0.5 + rng() * 0.7,
            -roll.dirZ * (0.7 + rng() * 0.8) + (rng() - 0.5) * 0.5,
            0.36 + rng() * 0.3,
            0.24,
            0.6 + rng() * 0.35,
            1.0,
            0.95,
            0.84,
            0.42,
            1.1,
            0.08,
            0.1
          );
        }
      }
    }

    // --- Enemies: Glinthare, Hushowl, Mammoss ---
    const enemies = game.enemies ?? [];
    for (let i = 0; i < enemies.length; i++) {
      const e = enemies[i]!;
      if (e.state === 'dead' || e.state === 'purified' || e.state === 'spawn') continue;
      if ((e.wild as string) === 'glinthare') {
        let gt = glintTracks.get(e.id);
        if (!gt) {
          gt = { x: e.x, z: e.z, seq: e.attackSeq ?? 0, acc: 0 };
          glintTracks.set(e.id, gt);
        }
        const charging = e.state === 'charge' && e.attackKind === 'bound';
        const moved = Math.hypot(e.x - gt.x, e.z - gt.z);
        if (charging) {
          if (moved > 0.45) {
            const gy = world.heightAt(e.x, e.z);
            addGoldMark(e.x, e.z, 1.15);
            frostRings.spawn(e.x, gy + 0.105, e.z, 0.2, 1.16, 0.2, 0.42, 0xffd15c, 0.9, false);
            const n = high ? 8 : 4;
            for (let k = 0; k < n; k++) {
              const f = (k + 0.5) / n;
              const px = gt.x + (e.x - gt.x) * f;
              const pz = gt.z + (e.z - gt.z) * f;
              if (motes) {
                motes.spawn(
                  px,
                  world.heightAt(px, pz) + 0.3 + Math.sin(f * Math.PI) * 0.55,
                  pz,
                  (rng() - 0.5) * 0.4,
                  0.35 + rng() * 0.5,
                  (rng() - 0.5) * 0.4,
                  0.4 + rng() * 0.3,
                  0.1 + rng() * 0.06,
                  1.0,
                  0.86 + rng() * 0.12,
                  0.46,
                  0.2,
                  0.5,
                  0.2
                );
              }
            }
            emberPuffs.spawn(e.x, gy + 0.18, e.z, 0, 0.5, 0, 0.45, 0.26, 0.75, 1.0, 0.95, 0.86, 0.42, 1.2, 0.08, 0.1);
          }
          gt.acc += dt;
          const step = high ? 0.045 : 0.1;
          while (gt.acc > step) {
            gt.acc -= step;
            if (motes) {
              motes.spawn(
                e.x + (rng() - 0.5) * 0.36,
                world.heightAt(e.x, e.z) + (e.y ?? 0) + 0.5 + rng() * 0.45,
                e.z + (rng() - 0.5) * 0.36,
                (rng() - 0.5) * 0.3,
                0.2 + rng() * 0.45,
                (rng() - 0.5) * 0.3,
                0.34 + rng() * 0.26,
                0.09 + rng() * 0.06,
                1.0,
                0.84 + rng() * 0.14,
                0.45,
                0.2,
                0.4,
                0.2
              );
            }
          }
        } else {
          gt.acc = 0;
        }
        if (moved > 0.02) {
          gt.x = e.x;
          gt.z = e.z;
        }
        gt.seq = e.attackSeq ?? 0;
      } else if ((e.wild as string) === 'hushowl') {
        let ht = hushTracks.get(e.id);
        if (!ht) {
          ht = { seq: e.attackSeq ?? 0, t: 0, x: e.x, z: e.z, locked: false, acc: 0, wasDiving: false };
          hushTracks.set(e.id, ht);
        }
        if ((e.attackSeq ?? 0) !== ht.seq) {
          ht.seq = e.attackSeq ?? 0;
          ht.t = 0;
          ht.locked = false;
          ht.acc = 0;
        }
        const diving = e.state === 'charge' && e.attackKind === 'dive';
        const H = TUNING.enemies.hushowl;
        const gy = world.heightAt(e.x, e.z);
        const hero = game.activeHero ? game.activeHero() : heroes[0];
        if (diving) {
          ht.t += dt;
          if (ht.t < H.shadowTime) {
            if (hero && !hero.down) {
              ht.x += (hero.x - ht.x) * Math.min(1, dt * 5.5);
              ht.z += (hero.z - ht.z) * Math.min(1, dt * 5.5);
            }
            addBlob(ht.x, ht.z, H.diveRadius * 0.82, H.diveRadius * 0.62, 0.26 * smoothstep(0, 0.22, ht.t));
          } else {
            if (!ht.locked) {
              ht.locked = true;
              if (hero && !hero.down) {
                ht.x = hero.x;
                ht.z = hero.z;
              }
            }
            const lockK = clamp((ht.t - H.shadowTime) / Math.max(0.05, H.lockTime), 0, 1);
            addBlob(ht.x, ht.z, H.diveRadius * 0.8, H.diveRadius * 0.62, 0.24 + 0.16 * lockK);
            addBlob(ht.x, ht.z, H.diveRadius * 0.5, H.diveRadius * 0.38, 0.12 + 0.1 * lockK);
          }
          ht.acc += dt;
          while (ht.acc > 0.09) {
            ht.acc -= 0.09;
            spawnFeather(
              e.x + (rng() - 0.5) * 0.55,
              gy + (e.y ?? 0) + 0.45 + rng() * 0.5,
              e.z + (rng() - 0.5) * 0.55,
              (rng() - 0.5) * 0.5,
              -0.15 + rng() * 0.25,
              (rng() - 0.5) * 0.5,
              0.17 + rng() * 0.09,
              1.2 + rng() * 0.7,
              0.92,
              0.96,
              1.0
            );
          }
          ht.wasDiving = true;
        } else {
          if (ht.wasDiving) {
            ht.wasDiving = false;
            ht.acc = 0;
            frostRings.spawn(e.x, gy + 0.1, e.z, 0.3, H.diveRadius, 0.15, 0.4, 0xdff4ff, 0.8, false);
            for (let k = 0; k < (high ? 8 : 4); k++) {
              const a = rng() * TAU;
              spawnFeather(
                e.x + Math.cos(a) * 0.5,
                gy + 0.25 + rng() * 0.4,
                e.z + Math.sin(a) * 0.5,
                Math.cos(a) * (1.2 + rng() * 1.8),
                0.5 + rng() * 1.2,
                Math.sin(a) * (1.2 + rng() * 1.8),
                0.17 + rng() * 0.09,
                1.1 + rng() * 0.6,
                0.92,
                0.96,
                1.0
              );
            }
            emberPuffs.spawn(e.x, gy + 0.18, e.z, 0, 0.6, 0, 0.55, 0.5, 1.3, 0.92, 0.96, 1.0, 0.55, 1.4, 0.06, 0.1);
          }
          addBlob(e.x, e.z, 0.52, 0.38, 0.24);
          if (rng() < dt * 2.0) {
            spawnFeather(
              e.x + (rng() - 0.5) * 0.4,
              gy + (e.y ?? 0) + 0.55 + rng() * 0.3,
              e.z + (rng() - 0.5) * 0.4,
              (rng() - 0.5) * 0.3,
              -0.1 + rng() * 0.15,
              (rng() - 0.5) * 0.3,
              0.15 + rng() * 0.08,
              1.4 + rng() * 0.8,
              0.92,
              0.96,
              1.0
            );
          }
        }
      } else if ((e.wild as string) === 'mammoss' && e.state === 'charge' && e.attackKind === 'roll') {
        let bv = mammossBallView(e);
        if (!bv) {
          const dir = e.attackDir ?? 0;
          const tr = e.chargeDist ?? 0;
          bv = {
            active: true,
            x: e.x + Math.sin(dir) * (0.75 + tr),
            z: e.z + Math.cos(dir) * (0.75 + tr),
            dir,
            travelled: tr,
            radius: 0.3 + 0.5 * Math.min(1, tr / 10),
          };
        }
        if (bv.active && bv.radius > 0.01) {
          const before = rollCount;
          addFrostRoll(bv.x, bv.z, Math.cos(bv.dir), -Math.sin(bv.dir), bv.radius, bv.travelled, 0, e.id * 0.73 + 1.1);
          if (rollCount > before && rng() < dt * 15) {
            const gy = world.heightAt(bv.x, bv.z);
            emberPuffs.spawn(
              bv.x - Math.sin(bv.dir) * bv.radius * 0.5 + (rng() - 0.5) * bv.radius * 0.6,
              gy + 0.13 + rng() * 0.12,
              bv.z - Math.cos(bv.dir) * bv.radius * 0.5 + (rng() - 0.5) * bv.radius * 0.6,
              -Math.sin(bv.dir) * (0.7 + rng() * 0.8) + (rng() - 0.5) * 0.5,
              0.5 + rng() * 0.6,
              -Math.cos(bv.dir) * (0.7 + rng() * 0.8) + (rng() - 0.5) * 0.5,
              0.34 + rng() * 0.28,
              0.24,
              0.6 + rng() * 0.35,
              0.86,
              0.94,
              1.0,
              0.42,
              1.1,
              0.08,
              0.1
            );
          }
        }
      }
    }
    if (glintTracks.size > 48) {
      for (const id of Array.from(glintTracks.keys())) {
        if (!enemies.some((e) => e.id === id && (e.wild as string) === 'glinthare')) glintTracks.delete(id);
      }
    }
    if (hushTracks.size > 48) {
      for (const id of Array.from(hushTracks.keys())) {
        if (!enemies.some((e) => e.id === id && (e.wild as string) === 'hushowl')) hushTracks.delete(id);
      }
    }

    // --- Hero Hushowl: Silent Dive and Blizzard Wings ---
    for (let hi = 0; hi < 3; hi++) {
      const hero = heroes[hi];
      const hf = heroFrost[hi]!;
      if (!hero || hero.active === false || hero.down || hero.id !== 'hushowl') {
        hf.blizzardT = 0;
        if (hero) {
          hf.lastAnimSeq = hero.anim?.seq ?? 0;
          hf.lastCastId = hero.castId ?? 0;
        }
        continue;
      }
      const gy = world.heightAt(hero.x, hero.z);
      const animSeq = hero.anim?.seq ?? 0;
      const animName = hero.anim?.name ?? null;
      const castId = hero.castId ?? 0;
      const isNewCast = animName === 'cast' && (animSeq !== hf.lastAnimSeq || castId !== hf.lastCastId);
      hf.lastAnimSeq = animSeq;
      hf.lastCastId = castId;
      const diving = (hero.leapDur ?? 0) > 0 && (hero.leapT ?? 0) > 0 && animName === 'leap';
      if (diving) {
        const h = Math.max(0, hero.y ?? 0);
        const shrink = 1 - 0.45 * clamp(h / 2.2, 0, 1);
        addBlob(hero.x, hero.z, 0.62 * shrink + 0.12, 0.44 * shrink + 0.1, 0.32);
        if (rng() < dt * 48) {
          spawnFeather(
            hero.x + (rng() - 0.5) * 0.5,
            gy + h + 0.45 + rng() * 0.4,
            hero.z + (rng() - 0.5) * 0.5,
            -(hero.vx ?? 0) * 0.12 + (rng() - 0.5) * 0.35,
            0.1 + rng() * 0.3,
            -(hero.vz ?? 0) * 0.12 + (rng() - 0.5) * 0.35,
            0.18 + rng() * 0.1,
            1.15 + rng() * 0.55,
            0.88,
            0.96,
            1.0
          );
        }
        if (motes && rng() < dt * 30) {
          motes.spawn(
            hero.x + (rng() - 0.5) * 0.5,
            gy + h + 0.3 + rng() * 0.5,
            hero.z + (rng() - 0.5) * 0.5,
            (rng() - 0.5) * 0.4,
            0.25 + rng() * 0.4,
            (rng() - 0.5) * 0.4,
            0.35 + rng() * 0.3,
            0.09 + rng() * 0.06,
            0.68,
            0.94,
            1.0,
            0.1,
            0.5,
            0.2
          );
        }
      }
      if (isNewCast) {
        hf.blizzardT = 0.72;
        hf.bx = hero.x;
        hf.bz = hero.z;
        hf.dyaw = hero.yaw ?? 0;
        hf.dx = Math.sin(hf.dyaw);
        hf.dz = Math.cos(hf.dyaw);
        frostRings.spawn(hero.x, gy + 0.1, hero.z, 0.3, 2.2, 0.16, 0.42, 0xd8f4ff, 0.85, false);
        for (let k = 0; k < (high ? 18 : 8); k++) {
          const off = (rng() - 0.5) * 1.5;
          const ca = Math.cos(off);
          const sa = Math.sin(off);
          const dx = hf.dx * ca - hf.dz * sa;
          const dz = hf.dz * ca + hf.dx * sa;
          const dist = 0.5 + rng() * 4.6;
          const px = hf.bx + dx * dist;
          const pz = hf.bz + dz * dist;
          const gy3 = world.heightAt(px, pz);
          if (k % 2 === 0) {
            spawnFeather(
              px,
              gy3 + 0.35 + rng() * 1.0,
              pz,
              dx * (3.0 + rng() * 3.2),
              0.35 + rng() * 0.6,
              dz * (3.0 + rng() * 3.2),
              0.19 + rng() * 0.1,
              0.95 + rng() * 0.55,
              0.92,
              0.97,
              1.0
            );
          } else {
            emberPuffs.spawn(
              px,
              gy3 + 0.3 + rng() * 0.8,
              pz,
              dx * (4.0 + rng() * 3.2),
              0.2 + rng() * 0.45,
              dz * (3.6 + rng() * 3.0),
              0.5 + rng() * 0.35,
              0.5,
              1.45 + rng() * 0.55,
              0.84,
              0.96,
              1.0,
              0.64 + rng() * 0.16,
              1.6,
              0.08,
              0.12
            );
          }
        }
      }
      // visible blizzard cone
      if (hf.blizzardT > 0) {
        hf.blizzardT = Math.max(0, hf.blizzardT - dt);
        const k = clamp(hf.blizzardT / 0.72, 0, 1);
        let acc = dt * (high ? 130 : 54) * (0.45 + 0.55 * k);
        while (acc > 1) {
          acc -= 1;
          const off = (rng() - 0.5) * 1.5;
          const ca = Math.cos(off);
          const sa = Math.sin(off);
          const dx = hf.dx * ca - hf.dz * sa;
          const dz = hf.dz * ca + hf.dx * sa;
          const dist = 0.4 + rng() * 3.6;
          const px = hf.bx + dx * dist;
          const pz = hf.bz + dz * dist;
          const gy3 = world.heightAt(px, pz);
          if (rng() < 0.4) {
            spawnFeather(
              px,
              gy3 + 0.35 + rng() * 1.0,
              pz,
              dx * (2.6 + rng() * 3.4),
              0.35 + rng() * 0.6,
              dz * (2.6 + rng() * 3.4),
              0.21 + rng() * 0.11,
              0.95 + rng() * 0.6,
              0.9,
              0.97,
              1.0
            );
          } else {
            emberPuffs.spawn(
              px,
              gy3 + 0.3 + rng() * 0.8,
              pz,
              dx * (3.2 + rng() * 3.0),
              0.2 + rng() * 0.45,
              dz * (3.2 + rng() * 3.0),
              0.5 + rng() * 0.35,
              0.48,
              1.35 + rng() * 0.55,
              0.84,
              0.94,
              1.0,
              0.62 + rng() * 0.18,
              1.6,
              0.08,
              0.12
            );
          }
          if (motes && rng() < 0.6) {
            motes.spawn(
              px,
              gy3 + 0.3 + rng() * 0.9,
              pz,
              dx * (4.2 + rng() * 3.8),
              0.2 + rng() * 0.5,
              dz * (4.2 + rng() * 3.8),
              0.32 + rng() * 0.25,
              0.14 + rng() * 0.08,
              0.76,
              0.96,
              1.0,
              0.05,
              0.4,
              0.15
            );
          }
        }
      }
    }
    updateFeathers(dt);
    updateGoldMarks(dt);
    flushBlobs();
    frostRings.update(dt, time);

    haresInst.geo.instanceCount = hareCount;
    haresInst.mesh.visible = hareCount > 0;
    if (hareCount > 0) {
      haresInst.attrs.iPos!.needsUpdate = true;
      haresInst.attrs.iMisc!.needsUpdate = true;
    }
    rollInst.geo.instanceCount = rollCount;
    rollInst.mesh.visible = rollCount > 0;
    if (rollCount > 0) {
      rollInst.attrs.iPos!.needsUpdate = true;
      rollInst.attrs.iAxis!.needsUpdate = true;
      rollInst.attrs.iMeta!.needsUpdate = true;
    }
    woolInst.geo.instanceCount = woolCount;
    woolInst.mesh.visible = woolCount > 0;
    if (woolCount > 0) {
      woolInst.attrs.iPos!.needsUpdate = true;
      woolInst.attrs.iParams!.needsUpdate = true;
    }
  };

  const syncEmberKitFx = (game: Game, dt: number): void => {
    const ek = game.emberKits;
    const heroes = game.heroes ?? [];
    let plateCount = 0;
    let shimmerCount = 0;
    let cloudCount = 0;

    // --- Basalt Hide: stone plates orbit the hero, then a shockwave ---
    for (let hi = 0; hi < 3; hi++) {
      const hero = heroes[hi];
      const heroOk = !!hero && hero.active && !hero.down;
      let remaining = 0;
      let found = false;
      if (ek && ek.hides) {
        for (let i = 0; i < ek.hides.length; i++) {
          const hd = ek.hides[i]!;
          if (hd.heroIndex === hi) {
            remaining = hd.remaining;
            found = true;
            break;
          }
        }
      }
      const active = found && remaining > 0 && heroOk;
      if (active) {
        if (!hideWas[hi]) {
          hideWas[hi] = 1;
          hideWave[hi] = 0;
          hideAlpha[hi] = 0;
        }
        hideAlpha[hi] = Math.min(1, hideAlpha[hi]! + dt / 0.15);
      } else {
        if (hideWas[hi]) {
          hideWas[hi] = 0;
          if (!hideWave[hi] && hero) {
            hideWave[hi] = 1;
            const gy = world.heightAt(hero.x, hero.z);
            emberRings.spawn(hero.x, gy + 0.1, hero.z, 0.5, EMBER_HIDE_RADIUS, 0.34, 0.46, 0xffb24c, 0.96, false);
            spawnGroundDust(hero.x, hero.z, 0, 0, 14, 1.7, 1.1);
          }
        }
        hideAlpha[hi] = Math.max(0, hideAlpha[hi]! - dt / 0.18);
        if (hideAlpha[hi] <= 0.001) hideWave[hi] = 0;
      }
      const alpha = hideAlpha[hi]!;
      if (alpha > 0.01 && hero && !hero.down && plateCount + 5 <= 15) {
        const gy = world.heightAt(hero.x, hero.z);
        for (let k = 0; k < 5; k++) {
          const lower = k < 3;
          const ang = time * (lower ? 1.55 : -1.15) + (k / 5) * TAU + hi * 1.9;
          const orbitR = lower ? 1.16 : 0.9;
          const height = (lower ? 0.72 : 1.36) + Math.sin(time * 2.4 + k * 1.3 + hi) * 0.05;
          const scale = lower ? 1.22 : 1.05;
          const o3 = plateCount * 3;
          const o4 = plateCount * 4;
          plPos[o3] = hero.x;
          plPos[o3 + 1] = gy;
          plPos[o3 + 2] = hero.z;
          plOrbit[o4] = ang;
          plOrbit[o4 + 1] = orbitR;
          plOrbit[o4 + 2] = height;
          plOrbit[o4 + 3] = scale;
          plState[o4] = alpha;
          plState[o4 + 1] = k * 1.73 + hi * 3.1;
          plState[o4 + 2] = 0.35 + k * 0.7;
          plState[o4 + 3] = 0;
          plateCount++;
        }
        if (motes && rng() < dt * 10) {
          motes.spawn(
            hero.x + (rng() - 0.5) * 1.7,
            gy + 0.35 + rng() * 1.1,
            hero.z + (rng() - 0.5) * 1.7,
            (rng() - 0.5) * 0.2,
            0.35 + rng() * 0.45,
            (rng() - 0.5) * 0.2,
            0.5 + rng() * 0.4,
            0.1 + rng() * 0.07,
            1.0,
            0.68,
            0.3,
            0.5,
            0.4,
            0.2
          );
        }
      }
    }
    plates.geo.instanceCount = plateCount;
    plates.mesh.visible = plateCount > 0;
    if (plateCount > 0) {
      plates.attrs.iPos!.needsUpdate = true;
      plates.attrs.iOrbit!.needsUpdate = true;
      plates.attrs.iState!.needsUpdate = true;
    }

    // --- Cinder Cloak: the hero becomes a shimmer with sparks, never invisible ---
    for (let hi = 0; hi < 3; hi++) {
      const hero = heroes[hi];
      const heroOk = !!hero && hero.active && !hero.down;
      let vanish = 0;
      let windowLeft = 0;
      if (ek && ek.cloaks) {
        for (let i = 0; i < ek.cloaks.length; i++) {
          const c = ek.cloaks[i]!;
          if (c.heroIndex === hi) {
            if (c.vanishLeft > vanish) vanish = c.vanishLeft;
            if (c.windowLeft > windowLeft) windowLeft = c.windowLeft;
          }
        }
      }
      const hiding = heroOk && vanish > 0;
      let root: THREE.Object3D | null = cloakRoot[hi] ?? null;
      if (hiding && hero && (!root || !root.parent)) {
        const name = `creature:${hero.id}`;
        let best: THREE.Object3D | null = null;
        let bestD = 1.6;
        for (let i = 0; i < scene.children.length; i++) {
          const o = scene.children[i]!;
          if (o.name !== name) continue;
          const d = Math.hypot(o.position.x - hero.x, o.position.z - hero.z);
          if (d < bestD) {
            bestD = d;
            best = o;
          }
        }
        if (best) {
          root = best;
          cloakRoot[hi] = best;
        }
      }
      if (hiding && hero) {
        if (root) {
          root.visible = false;
          cloakWasHidden[hi] = 1;
        }
        const gy = world.heightAt(hero.x, hero.z);
        if (shimmerCount < 3) {
          const o3 = shimmerCount * 3;
          const o4 = shimmerCount * 4;
          shPos[o3] = hero.x;
          shPos[o3 + 1] = gy + hero.y;
          shPos[o3 + 2] = hero.z;
          shState[o4] = 1;
          shState[o4 + 1] = hi * 1.9 + 0.7;
          shState[o4 + 2] = 1 - clamp(vanish / EMBER_KITS.cinderCloak.vanishTime, 0, 1);
          shState[o4 + 3] = 0;
          shimmerCount++;
        }
        if (rng() < Math.min(0.95, dt * 34)) {
          const a = rng() * TAU;
          const r = rng() * 0.45;
          for (let k = 0; k < 2; k++) {
            if (motes) {
              motes.spawn(
                hero.x + Math.cos(a) * r,
                gy + 0.25 + rng() * 1.25,
                hero.z + Math.sin(a) * r,
                (rng() - 0.5) * 0.5,
                0.7 + rng() * 1.3,
                (rng() - 0.5) * 0.5,
                0.45 + rng() * 0.45,
                0.1 + rng() * 0.08,
                1.0,
                0.62 + rng() * 0.16,
                0.18,
                0.4,
                0.5,
                0.25
              );
            }
          }
        }
      } else if (cloakWasHidden[hi]) {
        if (root && heroOk && root.parent) root.visible = true;
        cloakWasHidden[hi] = 0;
      } else if (heroOk && windowLeft > 0 && hero && rng() < dt * 6) {
        // the held burning hit still flickers around the hero
        const gy = world.heightAt(hero.x, hero.z);
        if (motes) {
          motes.spawn(
            hero.x + (rng() - 0.5) * 0.6,
            gy + 0.25 + rng() * 1.2,
            hero.z + (rng() - 0.5) * 0.6,
            (rng() - 0.5) * 0.3,
            0.5 + rng() * 0.8,
            (rng() - 0.5) * 0.3,
            0.4 + rng() * 0.35,
            0.09 + rng() * 0.06,
            1.0,
            0.66,
            0.2,
            0.3,
            0.45,
            0.25
          );
        }
      }
    }
    shimmers.geo.instanceCount = shimmerCount;
    shimmers.mesh.visible = shimmerCount > 0;
    if (shimmerCount > 0) {
      shimmers.attrs.iPos!.needsUpdate = true;
      shimmers.attrs.iState!.needsUpdate = true;
    }

    // --- Tusk Rush, Big Hop, tongue ---
    for (let hi = 0; hi < 3; hi++) {
      const hero = heroes[hi];
      if (!hero || !hero.active || hero.down) {
        tuskAccum[hi] = 0;
        hopWas[hi] = 0;
        continue;
      }
      const dashing = hero.dashKind === 'tuskRush' && hero.dashT > 0;
      if (dashing) {
        tuskAccum[hi] = tuskAccum[hi]! + dt;
        const step = high ? 0.028 : 0.05;
        while (tuskAccum[hi]! > step) {
          tuskAccum[hi] = tuskAccum[hi]! - step;
          const gy = world.heightAt(hero.x, hero.z);
          for (let puff = 0; puff < (high ? 2 : 1); puff++) {
            const side = (rng() - 0.5) * 1.0;
            const px = hero.x - hero.dashDirX * (0.25 + rng() * 0.5) - hero.dashDirZ * side;
            const pz = hero.z - hero.dashDirZ * (0.25 + rng() * 0.5) + hero.dashDirX * side;
            emberPuffs.spawn(
              px,
              gy + 0.16 + rng() * 0.1,
              pz,
              -hero.dashDirX * (1.1 + rng() * 1.8) + (rng() - 0.5) * 0.7,
              0.55 + rng() * 0.85,
              -hero.dashDirZ * (1.1 + rng() * 1.8) + (rng() - 0.5) * 0.7,
              0.5 + rng() * 0.45,
              0.38,
              1.25 + rng() * 0.55,
              0.48,
              0.34,
              0.2,
              0.4,
              1.35,
              0.16,
              0.2
            );
          }
          if (motes && rng() < 0.75) {
            const side = (rng() - 0.5) * 0.8;
            const px = hero.x - hero.dashDirX * 0.35 - hero.dashDirZ * side;
            const pz = hero.z - hero.dashDirZ * 0.35 + hero.dashDirX * side;
            const gy = world.heightAt(hero.x, hero.z);
            motes.spawn(
              px,
              gy + 0.22,
              pz,
              -hero.dashDirX * (1.6 + rng() * 1.4),
              0.45 + rng() * 0.75,
              -hero.dashDirZ * (1.6 + rng() * 1.4),
              0.38 + rng() * 0.3,
              0.11 + rng() * 0.07,
              1.0,
              0.58,
              0.24,
              -3.8,
              0.8,
              0.2
            );
          }
        }
      } else {
        tuskAccum[hi] = 0;
      }

      const hopping = hero.leapKind === 'bigHop' && hero.leapDur > 0;
      if (hopping && !hopWas[hi]) {
        hopWas[hi] = 1;
        const ty = world.heightAt(hero.leapTargetX, hero.leapTargetZ);
        emberRings.spawn(
          hero.leapTargetX,
          ty + 0.1,
          hero.leapTargetZ,
          1.9,
          EMBER_HOP_RADIUS,
          0.22,
          0.34,
          0x9be8ff,
          0.7,
          false
        );
      }
      if (hopping) {
        const gy = world.heightAt(hero.x, hero.z);
        if (motes && rng() < dt * 45) {
          motes.spawn(
            hero.x + (rng() - 0.5) * 0.4,
            gy + hero.y + 0.2 + rng() * 0.5,
            hero.z + (rng() - 0.5) * 0.4,
            -hero.vx * 0.15,
            0.1 + rng() * 0.3,
            -hero.vz * 0.15,
            0.35 + rng() * 0.25,
            0.1 + rng() * 0.07,
            0.62,
            0.92,
            1.0,
            -1.0,
            1.2,
            0.15
          );
        }
      } else if (hopWas[hi]) {
        hopWas[hi] = 0;
        const gx = hero.x;
        const gz = hero.z;
        const gy = world.heightAt(gx, gz);
        emberRings.spawn(gx, gy + 0.1, gz, 0.35, EMBER_HOP_RADIUS, 0.3, 0.46, 0xc8f2ff, 0.95, false);
        emberRings.spawn(gx, gy + 0.098, gz, 0.45, 1.9, 0.18, 0.72, 0x63d8ff, 0.62, false);
        spawnGroundDust(gx, gz, 0, 0, 10, 1.5, 0.8);
        if (motes) {
          for (let k = 0; k < (high ? 9 : 4); k++) {
            const a = (k / 9) * TAU + rng() * 0.4;
            const sp = 1.2 + rng() * 1.8;
            motes.spawn(
              gx + Math.cos(a) * 0.5,
              gy + 0.25,
              gz + Math.sin(a) * 0.5,
              Math.cos(a) * sp,
              0.8 + rng() * 1.2,
              Math.sin(a) * sp,
              0.45 + rng() * 0.3,
              0.11 + rng() * 0.08,
              0.7,
              0.95,
              1.0,
              -4.0,
              1.4,
              0.1
            );
          }
        }
      }

      if (hero.id === 'kettletoad' && hero.attacking && hero.attackPhase === 'active' && hero.attackStep === 2) {
        if (!tongueWasActive) tongueT = 0.17;
        tongueWasActive = true;
        tongueX = hero.x + hero.attackDirX * 0.35;
        tongueY = world.heightAt(hero.x, hero.z) + 0.86 + hero.y;
        tongueZ = hero.z + hero.attackDirZ * 0.35;
        tongueDX = hero.attackDirX;
        tongueDZ = hero.attackDirZ;
        tonguePhase = hero.x * 0.7 + hero.z * 1.3;
      } else if (hi === 2 || hero.id === 'kettletoad') {
        tongueWasActive = false;
      }
    }

    if (tongueT > 0) tongueT -= dt;
    if (tongueT > 0) {
      const t = clamp(1 - tongueT / 0.17, 0, 1);
      let ext: number;
      if (t < 0.24) ext = smoothstep(0, 0.24, t);
      else if (t < 0.62) ext = 1;
      else ext = 1 - smoothstep(0.62, 1, t);
      tongueMesh.visible = true;
      (tongueMat.uniforms.uStart!.value as THREE.Vector3).set(tongueX, tongueY, tongueZ);
      (tongueMat.uniforms.uDir!.value as THREE.Vector2).set(tongueDX, tongueDZ);
      tongueMat.uniforms.uLen!.value = 3.25 * Math.max(0.05, ext);
      tongueMat.uniforms.uPhase!.value = tonguePhase;
      tongueMat.uniforms.uAlpha!.value = 1 - smoothstep(0.78, 1, t) * 0.7;
    } else {
      tongueMesh.visible = false;
      tongueMat.uniforms.uAlpha!.value = 0;
    }

    // --- Boil Over steam cloud: soft, see-through, drawn under warnings ---
    if (ek && ek.clouds) {
      for (let i = 0; i < ek.clouds.length && cloudCount < 3; i++) {
        const c = ek.clouds[i]!;
        const el = c.elapsed;
        const fadeIn = Math.min(1, el / 0.35);
        const fadeOut = el > 3.3 ? Math.max(0, 1 - (el - 3.3) / 0.7) : 1;
        const ky = world.heightAt(c.x, c.z);
        const o3 = cloudCount * 3;
        const o4 = cloudCount * 4;
        clPos[o3] = c.x;
        clPos[o3 + 1] = ky + 0.07;
        clPos[o3 + 2] = c.z;
        clParams[o4] = el;
        clParams[o4 + 1] = 0.62 * fadeIn * fadeOut;
        clParams[o4 + 2] = (c.x * 0.37 + c.z * 0.53) % 5;
        clParams[o4 + 3] = EMBER_BOIL_RADIUS;
        cloudCount++;
        if (rng() < Math.min(0.95, dt * 26 * fadeOut)) {
          const a = rng() * TAU;
          const r = Math.sqrt(rng()) * EMBER_BOIL_RADIUS * 0.88;
          emberPuffs.spawn(
            c.x + Math.cos(a) * r,
            ky + 0.14 + rng() * 0.25,
            c.z + Math.sin(a) * r,
            (rng() - 0.5) * 0.24,
            0.42 + rng() * 0.55,
            (rng() - 0.5) * 0.24,
            0.9 + rng() * 0.75,
            0.38,
            1.4 + rng() * 0.55,
            0.86,
            0.96,
            1.0,
            0.2 + rng() * 0.06,
            0.8,
            0.18,
            0.25
          );
        }
        if (motes && rng() < dt * 7 * fadeOut) {
          const a = rng() * TAU;
          const r = Math.sqrt(rng()) * EMBER_BOIL_RADIUS * 0.8;
          motes.spawn(
            c.x + Math.cos(a) * r,
            ky + 0.2 + rng() * 0.3,
            c.z + Math.sin(a) * r,
            0,
            0.35 + rng() * 0.45,
            0,
            0.8 + rng() * 0.6,
            0.1 + rng() * 0.06,
            0.66,
            0.94,
            0.98,
            0.05,
            0.2,
            0.25
          );
        }
      }
    }
    clouds.geo.instanceCount = cloudCount;
    clouds.mesh.visible = cloudCount > 0;
    if (cloudCount > 0) {
      clouds.attrs.iPos!.needsUpdate = true;
      clouds.attrs.iParams!.needsUpdate = true;
    }

    // --- Foxfire trio: trailing embers on the three wisps ---
    if (ek && ek.wisps) {
      for (let i = 0; i < ek.wisps.length; i++) {
        const w = ek.wisps[i]!;
        if (motes) {
          const tries = high ? 2 : 1;
          for (let k = 0; k < tries; k++) {
            if (rng() > Math.min(0.95, dt * 48)) continue;
            motes.spawn(
              w.x + (rng() - 0.5) * 0.22,
              w.y + (rng() - 0.5) * 0.22,
              w.z + (rng() - 0.5) * 0.22,
              -w.dirX * (0.8 + rng() * 1.1) + (rng() - 0.5) * 0.5,
              0.25 + rng() * 0.55,
              -w.dirZ * (0.8 + rng() * 1.1) + (rng() - 0.5) * 0.5,
              0.35 + rng() * 0.35,
              0.1 + rng() * 0.07,
              1.0,
              0.58 + rng() * 0.2,
              0.14,
              0.35,
              0.7,
              0.2
            );
          }
        }
      }
    }

    // --- Kettletoad steam puffs from under the lid ---
    if (game.enemies) {
      for (let i = 0; i < game.enemies.length; i++) {
        const e = game.enemies[i]!;
        if ((e.wild as string) !== 'kettletoad' || e.state === 'dead' || e.state === 'purified') continue;
        const swelling = e.state === 'telegraph' && e.attackKind === 'swell';
        const rate = swelling ? 18 : 1.4;
        if (rng() > Math.min(0.95, dt * rate)) continue;
        const yaw = Number.isFinite(e.yaw) ? e.yaw : 0;
        const dx = Math.sin(yaw);
        const dz = Math.cos(yaw);
        const gy = world.heightAt(e.x, e.z);
        emitLidPuff(e.x, gy + e.y + 1.22, e.z, -dx * 0.5, -dz * 0.5, swelling ? 1.25 + e.attackT * 0.6 : 0.55);
      }
    }
    if (game.assists) {
      for (let i = 0; i < game.assists.length; i++) {
        const a = game.assists[i]!;
        if ((a.wild as string) !== 'kettletoad') continue;
        const casting = a.anim.name === 'cast';
        const rate = casting ? 16 : 1.0;
        if (rng() > Math.min(0.95, dt * rate)) continue;
        const yaw = Number.isFinite(a.yaw) ? a.yaw : 0;
        const dx = Math.sin(yaw);
        const dz = Math.cos(yaw);
        const gy = world.heightAt(a.x, a.z);
        emitLidPuff(a.x, gy + 1.22, a.z, -dx * 0.5, -dz * 0.5, casting ? 1.2 : 0.5);
      }
    }
    for (let hi = 0; hi < 3; hi++) {
      const hero = heroes[hi];
      if (!hero || !hero.active || hero.id !== 'kettletoad' || hero.down) continue;
      const casting = hero.anim.name === 'cast';
      const lashing = hero.attacking && hero.attackPhase === 'active' && hero.attackStep === 2;
      const rate = casting ? 15 : lashing ? 9 : 0.7;
      if (rng() > Math.min(0.95, dt * rate)) continue;
      const dx = hero.attackDirX || Math.sin(hero.yaw);
      const dz = hero.attackDirZ || Math.cos(hero.yaw);
      const gy = world.heightAt(hero.x, hero.z);
      emitLidPuff(hero.x, gy + hero.y + 1.22, hero.z, -dx * 0.5, -dz * 0.5, casting ? 1.2 : 0.65);
    }

    emberRings.update(dt, time);
    emberPuffs.update(dt, time);
  };

  const views: StageViews = {
    sync(game: Game, realDt: number, timeNow: number): void {
      if (disposed) return;
      const dt = clamp(Number.isFinite(realDt) ? realDt : 0, 0, 0.1);
      time = Number.isFinite(timeNow) ? timeNow : time + dt;
      uTime.value = time;
      root.visible = true;

      // --- kit state visuals ---
      let geodeCount = 0;
      let bubbleFound = false;
      let bubbleX = 0;
      let bubbleZ = 0;
      moundCount = 0;
      const kitVisuals = game.kits?.visuals;
      if (kitVisuals) {
        for (let i = 0; i < kitVisuals.length; i++) {
          const v = kitVisuals[i]!;
          if (v.kind === 'burrowHero') {
            addDig(v.x, v.z, 1.12, v.phase, v.strength);
          } else if (v.kind === 'burrowEnemy') {
            const scale = 0.82 * (v.radius / 0.65);
            addDig(v.x, v.z, clamp(scale, 0.7, 1.3), v.phase, v.strength);
          } else if (v.kind === 'burrowAlly') {
            addMound(v.x, v.z, 0.86 + (1 - clamp(v.remaining, 0, 1)) * 0.26, v.phase, v.strength);
          } else if (v.kind === 'tidalShell') {
            bubbleFound = true;
            bubbleX = v.x;
            bubbleZ = v.z;
          }
        }
      }
      updateDigs(dt);
      mounds.geo.instanceCount = moundCount;
      mounds.mesh.visible = moundCount > 0;
      if (moundCount > 0) {
        mounds.attrs.iPos!.needsUpdate = true;
        mounds.attrs.iMound!.needsUpdate = true;
      }

      // --- geode entries ---
      for (let i = 0; i < GEODE_CAP; i++) {
        const e = geodeEntries[i]!;
        if (e.active) {
          e.age += dt;
          e.seen = false;
          e.flash = Math.max(0, e.flash - dt * 5.5);
        }
      }
      if (kitVisuals) {
        for (let i = 0; i < kitVisuals.length; i++) {
          const v = kitVisuals[i]!;
          if (v.kind !== 'geode') continue;
          if (geodeCount >= GEODE_CAP) break;
          const x = v.x;
          const z = v.z;
          const ordinal = geodeCount;
          geodeCount++;
          let entry: GeodeEntry | null = null;
          for (let k = 0; k < GEODE_CAP; k++) {
            const e = geodeEntries[k]!;
            if (e.active && !e.seen && Math.hypot(e.x - x, e.z - z) < 0.4) {
              entry = e;
              if (v.flashSeq !== e.lastSeq) e.flash = Math.max(e.flash, 1);
              break;
            }
          }
          if (!entry) {
            for (let k = 0; k < GEODE_CAP; k++) {
              const e = geodeEntries[k]!;
              if (!e.active) {
                entry = e;
                entry.active = true;
                entry.x = x;
                entry.z = z;
                entry.age = 0;
                entry.fade = 1;
                entry.flash = 1;
                entry.phase = hash01(ordinal + 3, 17) * TAU;
                entry.sparkT = 0;
                break;
              }
            }
          }
          if (entry) {
            entry.x = x;
            entry.z = z;
            entry.seen = true;
            entry.fade = 1;
            entry.lastSeq = v.flashSeq;
          }
        }
      }
      let gCount = 0;
      for (let i = 0; i < GEODE_CAP; i++) {
        const e = geodeEntries[i]!;
        if (!e.active) continue;
        if (!e.seen) {
          e.fade -= dt / 0.16;
          if (e.fade <= 0) {
            e.active = false;
            continue;
          }
        }
        const gy = world.heightAt(e.x, e.z);
        const grow = smoothstep(0, 0.24, e.age);
        const charge = e.age > geodeDuration - 0.9 ? clamp((e.age - (geodeDuration - 0.9)) / 0.9, 0, 1) : 0;
        const scale = grow * clamp(e.fade, 0, 1) * (1.0 + e.flash * 0.1);
        const o3 = gCount * 3;
        const o4 = gCount * 4;
        gPos[o3] = e.x;
        gPos[o3 + 1] = gy;
        gPos[o3 + 2] = e.z;
        gState[o4] = scale;
        gState[o4 + 1] = e.phase;
        gState[o4 + 2] = charge;
        gState[o4 + 3] = e.flash;
        gCount++;
        if (motes) {
          e.sparkT -= dt;
          if (e.sparkT <= 0) {
            e.sparkT = 0.14 + rng() * 0.2;
            const a = rng() * TAU;
            const r = rng() * 0.34;
            motes.spawn(
              e.x + Math.cos(a) * r,
              gy + 0.35 + rng() * 0.6,
              e.z + Math.sin(a) * r,
              (rng() - 0.5) * 0.25,
              0.45 + rng() * 0.45,
              (rng() - 0.5) * 0.25,
              0.65 + rng() * 0.5,
              0.1 + rng() * 0.07,
              1.0,
              0.86,
              0.46,
              0,
              0.4,
              0.25
            );
          }
        }
      }
      geodes.geo.instanceCount = gCount;
      geodes.mesh.visible = gCount > 0;
      if (gCount > 0) {
        geodes.attrs.iPos!.needsUpdate = true;
        geodes.attrs.iState!.needsUpdate = true;
      }

      // --- tidal bubble ---
      bubbleFade = clamp(bubbleFade + (bubbleFound ? dt : -dt) / 0.14, 0, 1);
      if (bubbleFade > 0.001) {
        const bx = bubbleX;
        const bz = bubbleZ;
        const gy = world.heightAt(bx, bz);
        const breathe = 1 + 0.012 * Math.sin(time * 2.1);
        bubble.position.set(bx, gy + 0.72, bz);
        bubble.scale.set(bubbleRadius * breathe, bubbleRadius * 0.78 * breathe, bubbleRadius * breathe);
        bubbleMat.uniforms.uAlpha!.value = clamp(bubbleFade, 0, 1);
        bubble.visible = true;
        if (motes && rng() < dt * 3.2) {
          const a = rng() * TAU;
          motes.spawn(
            bx + Math.cos(a) * bubbleRadius * 0.55,
            gy + 0.25 + rng() * 0.5,
            bz + Math.sin(a) * bubbleRadius * 0.55,
            0,
            0.25 + rng() * 0.3,
            0,
            0.8 + rng() * 0.6,
            0.1 + rng() * 0.07,
            0.62,
            0.86,
            1.0,
            0,
            0.2,
            0.3
          );
        }
      } else {
        bubble.visible = false;
        bubbleMat.uniforms.uAlpha!.value = 0;
      }

      syncEmberKitFx(game, dt);
      syncFrostKitFx(game, dt);
      forestKits.sync(game, dt, time);
      archiveKits.sync(game, dt, time);
      chargedKits.sync(game, time);
      if (motes) motes.update(dt, time);
    },

    clear(): void {
      if (disposed) return;
      root.visible = false;
      reset();
    },

    dispose(): void {
      if (disposed) return;
      disposed = true;
      reset();
      forestKits.dispose();
      archiveKits.dispose();
      chargedKits.dispose();
      disposeRoot(root);
    },
  };
  return views;
}
