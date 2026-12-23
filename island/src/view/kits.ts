import * as THREE from 'three';
import type { Game } from '../game/sim.ts';
import { CAVE_KITS } from '../game/caves/kits.ts';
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
import { EmberPuffField, EmberRingPool } from '../vfx/ember.ts';

const GEODE_CAP = 4;
const MOUND_CAP = 8;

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
  float rim = pow(1.0 - max(dot(N, V), 0.0), 2.6);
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
  float rim = pow(1.0 - max(dot(N, V), 0.0), 2.4);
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
  float fres = pow(1.0 - ndv, 2.3);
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
  float rim = pow(1.0 - abs(dot(N, V)), 2.4);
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
  float inner = exp(-pow(px * 2.4, 2.0)) * smoothstep(0.06, 0.28, py) * (1.0 - smoothstep(0.6, 0.9, py));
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
  float ridge = exp(-pow(across * 2.6, 2.0));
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

  // --- ember kit resources ---
  const emberPuffs = new EmberPuffField(high ? 150 : 64, 0x1c1177);
  root.add(emberPuffs.mesh);
  const emberRings = new EmberRingPool(10);
  root.add(emberRings.mesh);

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

  const reset = (): void => {
    for (let i = 0; i < GEODE_CAP; i++) {
      const e = geodeEntries[i]!;
      e.active = false;
      e.age = 0;
      e.fade = 0;
      e.flash = 0;
    }
    bubbleFade = 0;
    bubble.visible = false;
    mounds.geo.instanceCount = 0;
    mounds.mesh.visible = false;
    geodes.geo.instanceCount = 0;
    geodes.mesh.visible = false;
    if (motes) motes.clear();
    resetEmber();
  };

  const emitSpoutPuff = (x: number, y: number, z: number, dirX: number, dirZ: number, power: number): void => {
    const a = rng() * TAU;
    const sp = 0.15 + rng() * 0.35 * power;
    emberPuffs.spawn(
      x + Math.cos(a) * 0.1,
      y,
      z + Math.sin(a) * 0.1,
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
          shState[o4 + 2] = 1 - clamp(vanish / 1.2, 0, 1);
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

    // --- Kettletoad steam puffs from the spout ---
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
        emitSpoutPuff(
          e.x + dx * 0.42,
          gy + e.y + 0.92,
          e.z + dz * 0.42,
          dx,
          dz,
          swelling ? 1.25 + e.attackT * 0.6 : 0.55
        );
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
        emitSpoutPuff(a.x + dx * 0.4, gy + 0.35 + 0.9, a.z + dz * 0.4, dx, dz, casting ? 1.2 : 0.5);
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
      emitSpoutPuff(hero.x + dx * 0.42, gy + hero.y + 0.98, hero.z + dz * 0.42, dx, dz, casting ? 1.2 : 0.65);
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
            addMound(v.x, v.z, 0.95, v.phase, v.strength);
          } else if (v.kind === 'burrowEnemy') {
            const scale = 0.82 * (v.radius / 0.65);
            addMound(v.x, v.z, clamp(scale, 0.7, 1.3), v.phase, v.strength);
          } else if (v.kind === 'burrowAlly') {
            addMound(v.x, v.z, 0.86 + (1 - clamp(v.remaining, 0, 1)) * 0.26, v.phase, v.strength);
          } else if (v.kind === 'tidalShell') {
            bubbleFound = true;
            bubbleX = v.x;
            bubbleZ = v.z;
          }
        }
      }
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
      disposeRoot(root);
    },
  };
  return views;
}
