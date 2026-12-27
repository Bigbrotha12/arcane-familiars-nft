import * as THREE from 'three';
import type { CreatureId, CreatureView, ProjectileView } from '../core/contracts.ts';
import { ELEMENT_COLOR } from '../core/contracts.ts';
import { createCreature, setMoonthief } from '../creatures/index.ts';
import type { CreatureRenderState } from '../creatures/material.ts';
import type { CurioView } from '../game/curios.ts';
import type { EnemyState, HeroState } from '../game/entities.ts';
import { briarGrowth, duskpawSink, forestHazards, markedLength } from '../game/forest/enemies.ts';
import type { MoonthiefBoss } from '../game/forest/moonthief.ts';
import type { ForestRuleLike, Shade } from '../game/forest/shared.ts';
import { getForestRule } from '../game/forest/shared.ts';
import { MOONTHIEF_TUNING } from '../game/forest/tuning-enemies.ts';
import { RULE_TUNING } from '../game/forest/tuning-rule.ts';
import { heroLost, isSearching } from '../game/senses.ts';
import type { Game } from '../game/sim.ts';
import { TUNING } from '../game/tuning.ts';
import { mulberry32 } from '../game/util.ts';
import { EmberPuffField, EmberRingPool } from '../vfx/ember.ts';
import {
  BriarField,
  ConeField,
  EyeField,
  FlowerField,
  GLOW,
  GROUND,
  GlowField,
  GroundField,
  MARK,
  MarkField,
  ShadeField,
  ShaftField,
  easeOutBack,
} from '../vfx/forest.ts';
import { FOREST_CURIO, FOREST_DOOR, FOREST_ECHO } from '../world/forest/layout.ts';
import { createForestHunt } from './forest-hunt.ts';
import type { HuntRuleLike } from './forest-hunt.ts';
import type { StageViews, ViewDeps } from './common.ts';
import { ColorWriter, TAU, clamp, createPropMaterial, disposeRoot, hash01, smoothstep } from './common.ts';
import { MoteField } from './particles.ts';

export type { StageViews } from './common.ts';

type V3 = [number, number, number];

const EYE_PAIRS = 6;
/** Silver-green, so that they are never taken for the amber eyes of an enemy. */
const WATCHER = [0.16, 0.78, 0.44] as const;
const AMBER = [1.0, 0.45, 0.04] as const;
const SILVER = [0.8, 0.88, 1.15] as const;
const SILVER_LINE = new THREE.Color(1.15, 1.28, 1.6);
const FRIGHT_LINE = new THREE.Color(0.75, 0.8, 1.15);

// ---------------------------------------------------------------- wood, stone and glass

function lerp3(a: V3, b: V3, t: number): V3 {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

function onPath(pts: readonly V3[], t: number): V3 {
  const f = clamp(t, 0, 1) * (pts.length - 1);
  const i = Math.min(pts.length - 2, Math.floor(f));
  const u = f - i;
  const a = pts[Math.max(0, i - 1)]!;
  const b = pts[i]!;
  const c = pts[i + 1]!;
  const d = pts[Math.min(pts.length - 1, i + 2)]!;
  const out: V3 = [0, 0, 0];
  for (let k = 0; k < 3; k++) {
    const m0 = (c[k]! - a[k]!) / 2;
    const m1 = (d[k]! - b[k]!) / 2;
    const u2 = u * u;
    const u3 = u2 * u;
    out[k] = (2 * u3 - 3 * u2 + 1) * b[k]! + (u3 - 2 * u2 + u) * m0 + (3 * u2 - 2 * u3) * c[k]! + (u3 - u2) * m1;
  }
  return out;
}

/** A round limb along a smooth path, painted lighter where it faces up. */
function limb(
  w: ColorWriter,
  pts: readonly V3[],
  r0: number,
  r1: number,
  color: THREE.Color,
  segs = 12,
  sides = 7,
  moss: THREE.Color | null = null
): void {
  const rings: V3[][] = [];
  const mids: V3[] = [];
  const up = new THREE.Vector3(0.13, 0.2, 1).normalize();
  const dir = new THREE.Vector3();
  const u = new THREE.Vector3();
  const v = new THREE.Vector3();
  for (let s = 0; s <= segs; s++) {
    const t = s / segs;
    const p = onPath(pts, t);
    const a = onPath(pts, t - 0.02);
    const b = onPath(pts, t + 0.02);
    dir.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize();
    u.crossVectors(dir, up).normalize();
    v.crossVectors(dir, u);
    const r = (r0 + (r1 - r0) * t) * (1 + 0.09 * Math.sin(s * 2.3 + r0 * 40));
    const ring: V3[] = [];
    for (let k = 0; k < sides; k++) {
      const an = (k / sides) * TAU;
      const c = Math.cos(an) * r;
      const d = Math.sin(an) * r;
      ring.push([p[0] + u.x * c + v.x * d, p[1] + u.y * c + v.y * d, p[2] + u.z * c + v.z * d]);
    }
    rings.push(ring);
    mids.push(p);
  }
  for (let s = 0; s < segs; s++) {
    const ref = lerp3(mids[s]!, mids[s + 1]!, 0.5);
    for (let k = 0; k < sides; k++) {
      const k1 = (k + 1) % sides;
      const a = rings[s]![k]!;
      const b = rings[s]![k1]!;
      const c = rings[s + 1]![k]!;
      const d = rings[s + 1]![k1]!;
      const topSide = (a[1] + d[1]) / 2 > ref[1] + r0 * 0.25;
      const col = moss && topSide && hash01(s, k) > 0.35 ? moss : color;
      const shade = 0.86 + 0.26 * hash01(s * 7 + k, 3);
      w.tri(a, b, d, col, shade, 0, ref);
      w.tri(a, d, c, col, shade, 0, ref);
    }
  }
  const tip = mids[segs]!;
  for (let k = 0; k < sides; k++) {
    w.tri(rings[segs]![k]!, rings[segs]![(k + 1) % sides]!, tip, color, 0.9, 0, mids[segs - 1]!);
  }
}

function lump(
  w: ColorWriter,
  c: V3,
  size: V3,
  color: THREE.Color,
  seed: number,
  moss: THREE.Color | null = null,
  glow = 0
): void {
  const n = 9;
  const m = 6;
  const at = (i: number, j: number): V3 => {
    const a = ((i % n) / n) * TAU;
    const b = (j / m) * Math.PI;
    const wob = j === 0 || j === m ? 1 : 0.9 + 0.2 * hash01((i % n) + seed * 17, j);
    const rr = Math.sin(b) * wob;
    return [c[0] + Math.cos(a) * rr * size[0], c[1] + Math.cos(b) * wob * size[1], c[2] + Math.sin(a) * rr * size[2]];
  };
  for (let j = 0; j < m; j++) {
    for (let i = 0; i < n; i++) {
      const col = moss && j < 2 ? moss : color;
      const shade = 0.88 + 0.2 * hash01(i * 3 + j, seed);
      if (j > 0) w.tri(at(i, j), at(i + 1, j), at(i + 1, j + 1), col, shade, glow, c);
      if (j < m - 1) w.tri(at(i, j), at(i + 1, j + 1), at(i, j + 1), col, shade, glow, c);
      else if (j > 0) w.tri(at(i, j), at(i + 1, j), at(i, m), col, shade, glow, c);
    }
  }
}

const ROOT = new THREE.Color(0x6b5560);
const ROOT_DARK = new THREE.Color(0x4c3d4c);
const MOSS = new THREE.Color(0x4f8070);
const STONE = new THREE.Color(0x7c809c);
const LEAF_GLOW = new THREE.Color(0x8fd8e8);

const DOOR_HEIGHT = 3.7;

/** One half of the root door; its foot is at the origin and it reaches towards -side. */
function doorHalf(side: number): THREE.BufferGeometry {
  const w = new ColorWriter();
  const W = FOREST_DOOR.w;
  const h = W / 2;
  limb(
    w,
    [
      [side * 0.3, -0.3, 0],
      [side * 0.12, 1.2, 0.1],
      [side * 0.05, 2.6, -0.05],
      [-side * h * 0.45, DOOR_HEIGHT, 0.05],
      [-side * (h + 0.35), DOOR_HEIGHT + 0.12, 0.16 * side],
    ],
    0.46,
    0.17,
    ROOT,
    16,
    9,
    MOSS
  );
  for (let i = 0; i < 9; i++) {
    const y = 0.15 + i * 0.4;
    const z = (i % 2 === 0 ? 0.24 : -0.2) * side;
    const swing = 0.32 * Math.sin(i * 1.9 + side);
    limb(
      w,
      [
        [side * 0.2, y * 0.7 - 0.1, z * 0.4],
        [-side * h * 0.3, y + swing, z],
        [-side * h * 0.65, y - swing * 0.9 + 0.1, -z],
        [-side * (h + 0.15), y + swing * 0.7, z],
        [-side * (h + 0.75 + 0.3 * hash01(i, side + 5)), y - 0.35 + 0.5 * hash01(i, 7), -z * 0.6],
      ],
      0.33 - i * 0.012,
      0.1,
      i % 3 === 1 ? ROOT_DARK : ROOT,
      16,
      8,
      i > 5 ? MOSS : null
    );
  }
  for (let i = 0; i < 4; i++) {
    const x = -side * (0.45 + i * 0.62);
    const s = i % 2 === 0 ? 1 : -1;
    limb(
      w,
      [
        [x + 0.3 * s, -0.3, 0.3],
        [x - 0.3 * s, 0.9, -0.24],
        [x + 0.42 * s, 2.0, 0.3],
        [x - 0.15 * s, 3.0, -0.1],
        [x + 0.4 * s, DOOR_HEIGHT, 0.1],
      ],
      0.22,
      0.1,
      i % 2 === 0 ? ROOT_DARK : ROOT,
      14,
      7
    );
  }
  for (let i = 0; i < 6; i++) {
    const x = -side * (0.1 + i * 0.48);
    lump(w, [x, DOOR_HEIGHT + 0.12 + 0.12 * hash01(i, 9), 0.1], [0.3, 0.17, 0.26], MOSS, i + 3);
    lump(w, [x + 0.12, DOOR_HEIGHT - 0.3 - 0.3 * hash01(i, 2), 0.3], [0.05, 0.08, 0.05], LEAF_GLOW, i + 20, null, 0.9);
  }
  return w.geometry();
}

function eyeSocket(): THREE.BufferGeometry {
  const w = new ColorWriter();
  const n = 9;
  for (let i = 0; i < n; i++) {
    const a0 = (i / n) * TAU;
    const a1 = a0 + (TAU / n) * 1.5;
    const pts: V3[] = [];
    for (let k = 0; k < 4; k++) {
      const a = a0 + ((a1 - a0) * k) / 3;
      const r = 0.82 + 0.1 * Math.sin(k * 2 + i);
      pts.push([Math.cos(a) * r * 1.08, Math.sin(a) * r * 0.94, 0.02 + 0.12 * Math.sin((k / 3) * Math.PI)]);
    }
    limb(w, pts, 0.18, 0.1, i % 2 === 0 ? ROOT : ROOT_DARK, 7, 6, i > 1 && i < 4 ? MOSS : null);
  }
  return w.geometry();
}

const DOOR_EYE_VERT = /* glsl */ `
varying vec3 vL;
varying vec3 vN;
void main() {
  vL = position;
  vN = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const DOOR_EYE_FRAG = /* glsl */ `
precision highp float;
uniform vec2 uLook;
uniform float uOpen;
uniform float uTime;
varying vec3 vL;
varying vec3 vN;
void main() {
  vec2 p = vL.xy;
  float r2 = p.x * p.x;
  float top = mix(-0.34, 0.74, uOpen) - r2 * mix(-0.16, 0.42, uOpen);
  float low = -0.4 - r2 * -0.24 - 0.16 * uOpen;
  float lit = 0.62 + 0.4 * max(0.0, dot(normalize(vN), normalize(vec3(-0.46, 0.74, 0.49))));
  vec3 lid = vec3(0.23, 0.165, 0.205) * (0.85 + 0.2 * sin(p.y * 26.0 + sin(p.x * 5.0) * 2.0));
  vec3 col = lid * lit;
  float d = max(p.y - top, low - p.y);
  float aa = fwidth(d);
  vec2 q = p - uLook * 0.36;
  float r = length(q);
  vec3 ball = vec3(0.93, 0.9, 0.78) * (0.8 + 0.3 * smoothstep(-0.6, 0.5, -p.y));
  float a = atan(q.y, q.x);
  vec3 iris = mix(vec3(0.95, 0.62, 0.16), vec3(0.42, 0.62, 0.22), smoothstep(0.2, 0.46, r));
  iris *= 0.86 + 0.18 * sin(a * 22.0) * smoothstep(0.18, 0.4, r) + 0.45 * smoothstep(0.1, -0.5, q.y);
  ball = mix(ball, vec3(0.1, 0.07, 0.09), 1.0 - smoothstep(0.47, 0.5, r));
  ball = mix(ball, iris, 1.0 - smoothstep(0.42, 0.45, r));
  ball = mix(ball, vec3(0.02, 0.015, 0.05), 1.0 - smoothstep(0.2, 0.225, r));
  ball = mix(ball, vec3(1.5), 1.0 - smoothstep(0.09, 0.11, length(q - vec2(-0.13, 0.16))));
  ball = mix(ball, vec3(1.2), 1.0 - smoothstep(0.04, 0.055, length(q - vec2(0.14, -0.13))));
  ball *= 1.0 - 0.45 * (1.0 - smoothstep(0.0, 0.2, top - p.y));
  col = mix(ball * 1.05, col, smoothstep(-aa, aa, d));
  col = mix(vec3(0.05, 0.03, 0.055), col, smoothstep(0.025, 0.05, abs(d)));
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

const GLASS_VERT = /* glsl */ `
varying vec3 vN;
varying vec3 vW;
varying float vY;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vW = wp.xyz;
  vY = position.y;
  vN = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const GLASS_FRAG = /* glsl */ `
precision highp float;
uniform float uGlow;
varying vec3 vN;
varying vec3 vW;
varying float vY;
void main() {
  vec3 V = normalize(cameraPosition - vW);
  vec3 N = normalize(vN);
  float f = 1.0 - abs(dot(N, V));
  float rim = smoothstep(0.45, 0.95, f);
  float shine = smoothstep(0.93, 0.97, dot(N, normalize(vec3(-0.5, 0.55, 0.65))));
  vec3 col = mix(vec3(0.55, 0.8, 0.95), vec3(1.0, 0.86, 0.45), uGlow * 0.6);
  float a = 0.12 + 0.16 * uGlow * (1.0 - f) + rim * 0.62 + shine * 0.85;
  gl_FragColor = vec4(col * (0.75 + rim * 0.5) + shine, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

function jarGlass(): THREE.BufferGeometry {
  const pts = [
    [0.02, -0.66],
    [0.4, -0.65],
    [0.56, -0.52],
    [0.6, -0.2],
    [0.58, 0.18],
    [0.44, 0.42],
    [0.34, 0.5],
    [0.35, 0.62],
  ].map(([x, y]) => new THREE.Vector2(x, y));
  return new THREE.LatheGeometry(pts, 26);
}

function jarBranch(): THREE.BufferGeometry {
  const w = new ColorWriter();
  limb(
    w,
    [
      [-1.55, -0.3, -0.5],
      [-1.75, 1.2, -0.45],
      [-1.35, 2.6, -0.3],
      [-0.5, 3.35, -0.1],
      [0.25, 3.15, 0.0],
      [0.55, 2.85, 0.1],
    ],
    0.27,
    0.06,
    ROOT,
    18,
    8,
    MOSS
  );
  limb(
    w,
    [
      [-1.35, 2.5, -0.32],
      [-1.0, 3.2, -0.6],
      [-1.1, 3.8, -0.75],
    ],
    0.12,
    0.04,
    ROOT_DARK,
    6,
    6
  );
  limb(
    w,
    [
      [-1.7, 0.7, -0.45],
      [-2.1, 1.3, -0.2],
      [-2.15, 1.75, 0.0],
    ],
    0.1,
    0.035,
    ROOT_DARK,
    6,
    6
  );
  const rope = new THREE.Color(0xb99a6a);
  limb(
    w,
    [
      [0.0, 3.2, 0.0],
      [0.03, 2.9, 0.0],
      [0.0, 2.55, 0.0],
    ],
    0.035,
    0.035,
    rope,
    4,
    5
  );
  for (let i = 0; i < 9; i++) {
    const a = i * 2.1;
    const t = i / 8;
    const p: V3 = [-1.25 + t * 1.5, 2.95 + 0.45 * Math.sin(t * Math.PI), -0.25 + 0.2 * Math.sin(a)];
    lump(w, p, [0.24, 0.08, 0.16], MOSS, i + 40);
  }
  return w.geometry();
}

function jarLid(): THREE.BufferGeometry {
  const w = new ColorWriter();
  const cork = new THREE.Color(0xc79a62);
  lump(w, [0, 0, 0], [0.4, 0.12, 0.4], cork, 5);
  lump(w, [0, 0.13, 0], [0.16, 0.08, 0.16], new THREE.Color(0x9a7046), 6);
  return w.geometry();
}

const WELL_WATER_Y = 0.46;

function wellStones(): THREE.BufferGeometry {
  const w = new ColorWriter();
  for (let ring = 0; ring < 2; ring++) {
    const n = 11;
    for (let i = 0; i < n; i++) {
      const a = ((i + ring * 0.5) / n) * TAU;
      const r = 1.2 - ring * 0.04;
      const s = 0.36 + 0.06 * hash01(i, ring + 2);
      const c: V3 = [Math.cos(a) * r, 0.16 + ring * 0.36, Math.sin(a) * r];
      lump(w, c, [s, 0.25, s * 0.9], STONE, i + ring * 20, ring === 1 && hash01(i, 8) > 0.3 ? MOSS : null);
    }
  }
  const dark = new THREE.Color(0x15183a);
  for (let i = 0; i < 20; i++) {
    const a = (i / 20) * TAU;
    const b = ((i + 1) / 20) * TAU;
    w.tri(
      [Math.cos(a) * 1.05, 0.3, Math.sin(a) * 1.05],
      [Math.cos(b) * 1.05, 0.3, Math.sin(b) * 1.05],
      [0, 0.3, 0],
      dark,
      1,
      0,
      [0, -1, 0]
    );
  }
  for (let i = 0; i < 5; i++) {
    const a = 0.7 + i * 1.3;
    const c: V3 = [Math.cos(a) * 1.5, 0.12, Math.sin(a) * 1.5];
    lump(w, c, [0.26, 0.16, 0.22], MOSS, i + 60);
    lump(w, [c[0], 0.34, c[2]], [0.07, 0.07, 0.07], LEAF_GLOW, i + 70, null, 0.8);
  }
  return w.geometry();
}

const WELL_FRAG = /* glsl */ `
precision highp float;
uniform float uTime;
uniform float uMoon;
uniform float uBreak;
varying vec2 vP;
void main() {
  float r = length(vP);
  if (r > 1.0) discard;
  float wob = 0.018 * sin(vP.y * 24.0 + uTime * 1.9) + 0.012 * sin(vP.y * 41.0 - uTime * 2.7);
  vec2 q = vP + vec2(wob * (1.0 + uBreak * 9.0), 0.0) - vec2(0.06, -0.04);
  float m = length(q);
  vec3 col = mix(vec3(0.03, 0.05, 0.17), vec3(0.05, 0.13, 0.27), smoothstep(0.3, 1.0, r));
  float disc = 1.0 - smoothstep(0.43, 0.46, m);
  float crater = 0.0;
  crater = max(crater, 1.0 - smoothstep(0.08, 0.1, length(q - vec2(0.12, -0.1))));
  crater = max(crater, 1.0 - smoothstep(0.055, 0.07, length(q - vec2(-0.16, 0.08))));
  crater = max(crater, 1.0 - smoothstep(0.04, 0.05, length(q - vec2(-0.02, -0.25))));
  vec3 moon = mix(vec3(0.6, 0.68, 0.86), vec3(0.26, 0.34, 0.58), crater);
  float bands = mix(1.0, step(0.35, fract(q.y * 9.0 - uTime * 1.4)), smoothstep(0.0, 0.4, uBreak));
  col = mix(col, moon, disc * uMoon * bands);
  col += vec3(0.4, 0.52, 0.85) * exp(-m * m * 5.0) * (0.55 - 0.4 * disc) * uMoon;
  float ring = fract(uTime * 0.22);
  col += vec3(0.4, 0.5, 0.75) * (1.0 - smoothstep(0.0, 0.03, abs(r - ring))) * (1.0 - ring) * 0.6;
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

const MOON_VERT = /* glsl */ `
varying vec3 vL;
varying vec3 vN;
varying vec3 vV;
void main() {
  vL = position;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vN = normalize(normalMatrix * normal);
  vV = normalize(-mv.xyz);
  gl_Position = projectionMatrix * mv;
}
`;

const MOON_FRAG = /* glsl */ `
precision highp float;
uniform float uPower;
varying vec3 vL;
varying vec3 vN;
varying vec3 vV;
float crater(vec3 n, vec3 c, float s) {
  return 1.0 - smoothstep(s * 0.8, s, distance(n, normalize(c)));
}
void main() {
  vec3 n = normalize(vL);
  float c = crater(n, vec3(0.3, 0.4, 0.85), 0.36);
  c = max(c, crater(n, vec3(-0.6, -0.1, 0.8), 0.26));
  c = max(c, crater(n, vec3(0.7, -0.5, 0.3), 0.3));
  c = max(c, crater(n, vec3(-0.3, 0.8, -0.4), 0.38));
  c = max(c, crater(n, vec3(0.1, -0.7, -0.7), 0.4));
  c = max(c, crater(n, vec3(-0.85, 0.3, -0.2), 0.24));
  float rim = 1.0 - max(0.0, dot(normalize(vN), normalize(vV)));
  vec3 col = mix(vec3(0.5, 0.57, 0.74), vec3(0.17, 0.23, 0.44), c * 0.85);
  col += vec3(0.5, 0.62, 0.95) * rim * rim * 0.7;
  gl_FragColor = vec4(col * uPower, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

/** The line somebody cut into the bark, with letters a little uneven, as a knife leaves them. */
function echoTexture(): THREE.Texture {
  if (typeof document === 'undefined') return new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
  const W = 640;
  const H = 560;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#e9e4da';
  ctx.beginPath();
  const n = 26;
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * TAU;
    const k = 0.95 + 0.05 * hash01(i % n, 5);
    const sq = Math.pow(Math.pow(Math.abs(Math.cos(a)), 7) + Math.pow(Math.abs(Math.sin(a)), 7), -1 / 7);
    ctx.lineTo(W / 2 + Math.cos(a) * sq * k * (W / 2 - 4), H / 2 + Math.sin(a) * sq * k * (H / 2 - 4));
  }
  ctx.fill();
  ctx.globalCompositeOperation = 'source-atop';
  for (let i = 0; i < 26; i++) {
    ctx.fillStyle = i % 3 === 0 ? 'rgba(84,72,84,0.5)' : 'rgba(150,140,146,0.35)';
    const y = hash01(i, 21) * H;
    const x = hash01(i, 22) * W;
    ctx.fillRect(x, y, 30 + hash01(i, 23) * 90, 4 + hash01(i, 24) * 5);
  }
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const lines = ['One more page.', 'We always asked', 'for one more page.'];
  for (let i = 0; i < lines.length; i++) {
    const chars = Array.from(lines[i]!);
    ctx.font = '700 72px Fredoka, "DM Sans", system-ui, sans-serif';
    let total = 0;
    for (const ch of chars) total += ctx.measureText(ch).width;
    const fit = Math.min(1, (W - 84) / total);
    ctx.font = `700 ${72 * fit}px Fredoka, "DM Sans", system-ui, sans-serif`;
    let x = W / 2 - (total * fit) / 2;
    for (let k = 0; k < chars.length; k++) {
      const cw = ctx.measureText(chars[k]!).width;
      ctx.save();
      ctx.translate(x + cw / 2, 130 + i * 128 + (hash01(k, i) - 0.5) * 9);
      ctx.rotate((hash01(k, i + 9) - 0.5) * 0.12);
      ctx.fillStyle = 'rgba(255,255,255,0.9)';
      ctx.fillText(chars[k]!, 2.5, 3.5);
      ctx.fillStyle = '#3b2c3d';
      ctx.fillText(chars[k]!, 0, 0);
      ctx.restore();
      x += cw;
    }
  }
  ctx.strokeStyle = '#3b2c3d';
  ctx.lineWidth = 7;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(W / 2, 520);
  ctx.quadraticCurveTo(W / 2 - 34, 492, W / 2 - 74, 506);
  ctx.lineTo(W / 2 - 74, 468);
  ctx.quadraticCurveTo(W / 2 - 34, 456, W / 2, 482);
  ctx.quadraticCurveTo(W / 2 + 34, 456, W / 2 + 74, 468);
  ctx.lineTo(W / 2 + 74, 506);
  ctx.quadraticCurveTo(W / 2 + 34, 492, W / 2, 520);
  ctx.lineTo(W / 2, 482);
  ctx.stroke();
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

const ECHO_FRAG = /* glsl */ `
precision highp float;
uniform sampler2D uMap;
uniform float uNear;
uniform float uTime;
varying vec2 vUv;
void main() {
  vec4 t = texture2D(uMap, vUv);
  if (t.a < 0.5) discard;
  float carved = 1.0 - smoothstep(0.08, 0.3, dot(t.rgb, vec3(0.333)));
  vec3 bark = t.rgb * vec3(0.66, 0.72, 0.8);
  vec3 light = vec3(0.55, 0.9, 1.25) * (0.9 + 0.2 * sin(uTime * 1.7 + vUv.x * 5.0));
  vec3 col = mix(bark, mix(vec3(0.06, 0.04, 0.09), light, uNear), carved);
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

const UV_VERT = /* glsl */ `
varying vec2 vUv;
varying vec2 vP;
void main() {
  vUv = uv;
  vP = uv * 2.0 - 1.0;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

// ---------------------------------------------------------------- creatures

/** What the view knows about the drawn body of one familiar. */
interface Body {
  root: THREE.Object3D;
  state: CreatureRenderState | null;
  head: THREE.Object3D | null;
  /** Middle of each eye, measured from the head bone. */
  eyeL: THREE.Vector3 | null;
  eyeR: THREE.Vector3 | null;
  /** The head as the animation left it, and as this view turned it. */
  rest: THREE.Quaternion;
  turned: THREE.Quaternion;
  wasTurned: boolean;
}

function readBody(root: THREE.Object3D): Body {
  let state: CreatureRenderState | null = null;
  let head: THREE.Object3D | null = null;
  let face: THREE.SkinnedMesh | null = null;
  root.traverse((obj) => {
    state ??= (obj.userData as { creatureState?: CreatureRenderState }).creatureState ?? null;
    if (obj.name === 'head' && (obj as THREE.Bone).isBone) head = obj;
    const mesh = obj as THREE.SkinnedMesh;
    if (mesh.isSkinnedMesh && mesh.geometry.getAttribute('aEyeC')) face = mesh;
  });
  const body: Body = {
    root,
    state,
    head,
    eyeL: null,
    eyeR: null,
    rest: new THREE.Quaternion(),
    turned: new THREE.Quaternion(),
    wasTurned: false,
  };
  const mesh = face as THREE.SkinnedMesh | null;
  if (!mesh || !head) return body;
  const kind = mesh.geometry.getAttribute('aEye');
  const middle = mesh.geometry.getAttribute('aEyeC');
  const pos = mesh.geometry.getAttribute('position');
  const sums = [new THREE.Vector4(), new THREE.Vector4()];
  let front = -Infinity;
  for (let i = 0; i < middle.count; i++) {
    if (kind.getX(i) < 0.5 || kind.getX(i) > 1.5) continue;
    const s = sums[middle.getX(i) >= 0 ? 0 : 1]!;
    s.x += middle.getX(i);
    s.y += middle.getY(i);
    s.z += middle.getZ(i);
    s.w += 1;
    front = Math.max(front, pos.getZ(i));
  }
  const bone = mesh.skeleton.bones.indexOf(head as unknown as THREE.Bone);
  if (bone < 0 || sums[0]!.w === 0 || sums[1]!.w === 0) return body;
  const toHead = mesh.skeleton.boneInverses[bone]!;
  const eye = (s: THREE.Vector4): THREE.Vector3 =>
    new THREE.Vector3(s.x / s.w, s.y / s.w, (s.z / s.w) * 0.4 + front * 0.6).applyMatrix4(toHead);
  body.eyeL = eye(sums[0]!);
  body.eyeR = eye(sums[1]!);
  return body;
}

const Y_AXIS = new THREE.Vector3(0, 1, 0);

/** Turns a head on top of its animation, also in frames in which the animation did not run. */
function turnHead(body: Body, yaw: number, tmp: THREE.Quaternion): void {
  const { head } = body;
  if (!head) return;
  if (!body.wasTurned || !head.quaternion.equals(body.turned)) body.rest.copy(head.quaternion);
  tmp.setFromAxisAngle(Y_AXIS, yaw);
  head.quaternion.copy(body.rest).multiply(tmp);
  body.turned.copy(head.quaternion);
  body.wasTurned = true;
}

/** Pale after-image of a hero: a second body, blended with a constant alpha. */
interface Ghost {
  view: CreatureView;
  body: Body;
  materials: THREE.ShaderMaterial[];
}

function makeGhost(id: CreatureId): Ghost {
  const view = createCreature(id);
  view.root.name = `ghost:${id}`;
  const copies = new Map<THREE.Material, THREE.ShaderMaterial>();
  view.root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.castShadow = false;
    const own = mesh.material as THREE.ShaderMaterial;
    if (!own.isShaderMaterial || own.blending === THREE.AdditiveBlending) {
      mesh.visible = false;
      return;
    }
    let copy = copies.get(own);
    if (!copy) {
      copy = own.clone();
      const mat = copy;
      mat.uniforms = own.uniforms;
      mat.transparent = true;
      mat.blending = THREE.CustomBlending;
      mat.blendSrc = THREE.ConstantAlphaFactor;
      mat.blendDst = THREE.OneMinusConstantAlphaFactor;
      mat.onBeforeRender = (...args): void => {
        own.onBeforeRender(...args);
        mat.uniformsNeedUpdate = true;
      };
      copies.set(own, mat);
    }
    mesh.material = copy;
    mesh.renderOrder = 3.5;
  });
  return { view, body: readBody(view.root), materials: Array.from(copies.values()) };
}

function dropGhost(ghost: Ghost): void {
  ghost.view.root.removeFromParent();
  ghost.view.dispose();
  for (const m of ghost.materials) m.dispose();
}

// ---------------------------------------------------------------- the views

interface ShadeMemory {
  /** How it looked when it began to go. */
  left: number;
  ripple: number;
  wasOpen: boolean;
}

interface EnemyMemory {
  body: Body | null;
  seen: number;
  lost: number;
  fear: number;
  fearT: number;
  stunned: boolean;
  sunk: number;
}

type MoonPhase = 'horns' | 'falling' | 'lying' | 'returning' | 'leaving' | 'gone';

type RuleWithCurio = ForestRuleLike & { readonly curio?: CurioView };

const FEAR_TIME = 1;

export function createForestViews(deps: ViewDeps): StageViews {
  const { scene, world, quality } = deps;
  const high = quality === 'high';
  const root = new THREE.Group();
  root.name = 'forest_views';
  scene.add(root);
  const uTime = { value: 0 };
  const rng = mulberry32(0x0f0e57);

  const shadeField = new ShadeField(16, uTime);
  const ground = new GroundField(28, uTime);
  const cones = new ConeField(4, uTime);
  const eyes = new EyeField(48);
  const marks = new MarkField(24);
  const glows = new GlowField(high ? 220 : 120, uTime);
  const shafts = new ShaftField(8, uTime);
  const briars = new BriarField(high ? 220 : 120);
  const flowers = new FlowerField(high ? 90 : 45, uTime);
  const hunt = createForestHunt(uTime, eyes, marks);
  const pools = [shadeField, ground, cones, eyes, marks, glows, shafts, briars, flowers, hunt.pool];
  const motes = new MoteField(high ? 320 : 130, 0x0f0e58);
  const puffs = new EmberPuffField(high ? 90 : 40, 0x0f0e59);
  const rings = new EmberRingPool(12);
  for (const p of pools) root.add(p.mesh);
  root.add(motes.mesh, puffs.mesh, rings.mesh, hunt.root);

  const propMat = createPropMaterial();

  // --- the root door ---
  const door = new THREE.Group();
  door.name = 'forest_door';
  const doorYaw = Math.atan2(-Math.cos(FOREST_DOOR.dir), -Math.sin(FOREST_DOOR.dir));
  door.position.set(FOREST_DOOR.x, world.heightAt(FOREST_DOOR.x, FOREST_DOOR.z), FOREST_DOOR.z);
  door.rotation.y = doorYaw;
  const doorSides = [-1, 1].map((side) => {
    const g = new THREE.Group();
    g.position.x = (side * FOREST_DOOR.w) / 2;
    const mesh = new THREE.Mesh(doorHalf(side), propMat);
    mesh.castShadow = true;
    g.add(mesh);
    door.add(g);
    return g;
  });
  const eyeUniforms = { uLook: { value: new THREE.Vector2() }, uOpen: { value: 1 }, uTime };
  const doorEye = new THREE.Group();
  const eyeBall = new THREE.Mesh(
    new THREE.SphereGeometry(1, 32, 22),
    new THREE.ShaderMaterial({ uniforms: eyeUniforms, vertexShader: DOOR_EYE_VERT, fragmentShader: DOOR_EYE_FRAG })
  );
  eyeBall.scale.set(0.86, 0.76, 0.42);
  doorEye.add(eyeBall, new THREE.Mesh(eyeSocket(), propMat));
  doorEye.position.set(0, 2.0, 0.42);
  door.add(doorEye);
  root.add(door);

  // --- the curios ---
  const glassUniforms = { uGlow: { value: 1 } };
  const jar = new THREE.Group();
  jar.name = 'forest_jar';
  const jarBody = new THREE.Group();
  const glass = new THREE.Mesh(
    jarGlass(),
    new THREE.ShaderMaterial({
      uniforms: glassUniforms,
      vertexShader: GLASS_VERT,
      fragmentShader: GLASS_FRAG,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    })
  );
  glass.renderOrder = 6;
  const lid = new THREE.Mesh(jarLid(), propMat);
  jarBody.add(glass, lid);
  jarBody.position.set(0, 1.86, 0);
  const branch = new THREE.Mesh(jarBranch(), propMat);
  branch.castShadow = true;
  jar.add(branch, jarBody);
  jar.visible = false;
  root.add(jar);

  const waterUniforms = { uTime, uMoon: { value: 1 }, uBreak: { value: 0 } };
  const well = new THREE.Group();
  well.name = 'forest_well';
  const water = new THREE.Mesh(
    new THREE.PlaneGeometry(2.1, 2.1),
    new THREE.ShaderMaterial({ uniforms: waterUniforms, vertexShader: UV_VERT, fragmentShader: WELL_FRAG })
  );
  water.rotation.x = -Math.PI / 2;
  water.position.y = WELL_WATER_Y;
  const stones = new THREE.Mesh(wellStones(), propMat);
  stones.castShadow = true;
  well.add(stones, water);
  well.visible = false;
  root.add(well);

  // --- the carved line ---
  const echoUniforms = { uMap: { value: echoTexture() }, uNear: { value: 0 }, uTime };
  const echo = new THREE.Mesh(
    new THREE.PlaneGeometry(1.24, 1.06),
    new THREE.ShaderMaterial({ uniforms: echoUniforms, vertexShader: UV_VERT, fragmentShader: ECHO_FRAG })
  );
  echo.name = 'forest_echo';
  {
    const c = Math.cos(FOREST_ECHO.angle);
    const s = Math.sin(FOREST_ECHO.angle);
    const y = 0.78;
    const front = 0.225;
    echo.position.set(
      FOREST_ECHO.x + c * front,
      world.heightAt(FOREST_ECHO.x, FOREST_ECHO.z) + y,
      FOREST_ECHO.z + s * front
    );
    echo.rotation.set(-0.31, Math.PI / 2 - FOREST_ECHO.angle, 0, 'YXZ');
  }
  root.add(echo);

  // --- the stolen moon ---
  const moonUniforms = { uPower: { value: 1 } };
  const moon = new THREE.Mesh(
    new THREE.SphereGeometry(1, 28, 20),
    new THREE.ShaderMaterial({ uniforms: moonUniforms, vertexShader: MOON_VERT, fragmentShader: MOON_FRAG })
  );
  moon.name = 'forest_moon';
  moon.visible = false;
  root.add(moon);

  // --- memory ---
  const shadeMemory = new Map<number, ShadeMemory>();
  const enemyMemory = new Map<number, EnemyMemory>();
  const ghosts = new Map<CreatureId, Ghost>();
  const heroBodies = new Map<string, Body>();
  const wisps = new WeakSet<ProjectileView>();
  const tmpV = new THREE.Vector3();
  const tmpV2 = new THREE.Vector3();
  const tmpQ = new THREE.Quaternion();
  const tmpC = new THREE.Color();
  const look = eyeUniforms.uLook.value;
  let disposed = false;
  let time = 0;
  let frame = 0;
  let dark = 0;
  let veiled: CreatureRenderState | null = null;
  let ghostA = 0;
  let full = 0;
  let wasCharge = 0;
  let doorOpen = 0;
  let doorLid = 1;
  let gazeA = 0;
  let gazeX = 0;
  let gazeZ = 0;
  let gazeLock = 0;
  let jarUsed = 0;
  let wellUsed = 0;
  let carry = 0;

  let bossRoot: THREE.Object3D | null = null;
  let bossState: CreatureRenderState | null = null;
  let bossMoon: THREE.Mesh | null = null;
  let double: CreatureView | null = null;
  let doubleOut = 1;
  let doubleSeen = false;
  let gaze01 = 0;
  let flowers01 = 0;
  let coneA = 0;
  let moonPhase: MoonPhase = 'horns';
  const moonAt = new THREE.Vector3();
  const moonFrom = new THREE.Vector3();
  const moonV = new THREE.Vector3();
  let moonR = 0.5;
  let bounced = false;
  let freedT = -1;
  let freedX = 0;
  let freedZ = 0;
  let freedR = 11;

  const heightAt = (x: number, z: number): number => world.heightAt(x, z);

  const mote = (
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    life: number,
    size: number,
    c: readonly [number, number, number],
    k = 1,
    gravity = 0,
    sway = 0.3
  ): void => motes.spawn(x, y, z, vx, vy, vz, life, size, c[0] * k, c[1] * k, c[2] * k, gravity, 0.6, sway);

  // ---------------------------------------------------------------- finding bodies

  const nearestRoot = (name: string, x: number, z: number, reach: number): THREE.Object3D | null => {
    let best: THREE.Object3D | null = null;
    let bestD = reach;
    for (let i = 0; i < scene.children.length; i++) {
      const c = scene.children[i]!;
      if (c.name !== name) continue;
      const d = Math.hypot(c.position.x - x, c.position.z - z);
      if (d < bestD) {
        best = c;
        bestD = d;
      }
    }
    return best;
  };

  const bodyAt = (known: Body | null | undefined, name: string, x: number, z: number): Body | null => {
    if (
      known &&
      known.root.parent === scene &&
      Math.hypot(known.root.position.x - x, known.root.position.z - z) < 2.5
    ) {
      return known;
    }
    const found = nearestRoot(name, x, z, 2.5);
    return found ? (known?.root === found ? known : readBody(found)) : null;
  };

  const heroBody = (hero: HeroState): Body | null => {
    const known = heroBodies.get(hero.id);
    const body = bodyAt(known, `creature:${hero.id}`, hero.x, hero.z);
    if (body && body !== known) heroBodies.set(hero.id, body);
    return body;
  };

  // ---------------------------------------------------------------- shade

  const fireflies = (s: Shade, alpha: number, count: number): void => {
    const gy = heightAt(s.x, s.z);
    for (let k = 0; k < count; k++) {
      const h = hash01(s.id, k);
      const a = time * (0.42 + 0.16 * h) * (k % 2 === 0 ? 1 : -0.8) + k * (TAU / count) + h * 4;
      const r = s.radius * (1.04 + 0.13 * Math.sin(time * 0.9 + k * 2));
      const y = gy + 0.42 + 0.24 * Math.sin(time * 1.7 + k * 2.6 + h * 6);
      const blink = 0.55 + 0.45 * Math.sin(time * 2.9 + k * 1.9 + h * 9);
      glows.add(GLOW.dot, s.x + Math.sin(a) * r, y, s.z + Math.cos(a) * r, 0.24, alpha * blink, h, 1.0, 0.68, 0.14);
    }
  };

  const syncShades = (game: Game, rule: ForestRuleLike, dt: number): void => {
    const { hide } = rule;
    const hero = game.activeHero();
    const hidden = hide.state === 'hidden';
    for (let i = 0; i < rule.shades.length; i++) {
      const s = rule.shades[i]!;
      let m = shadeMemory.get(s.id);
      if (!m) {
        m = { left: 1, ripple: 1, wasOpen: false };
        shadeMemory.set(s.id, m);
      }
      const gy = heightAt(s.x, s.z) + 0.028 + (s.id % 5) * 0.0015;
      let open = 1;
      let alpha = 1;
      let radius = s.radius;
      let rest = 0;
      let left = s.kind === 'old' || s.kind === 'search' ? 1 : s.left;
      if (s.state === 'opening') {
        open = smoothstep(0, 1, s.t / RULE_TUNING.shade.openDelay) * 0.94;
      } else if (s.state === 'open') {
        // One that opens at once still folds in, a little faster.
        open = m.wasOpen || s.t > 0.24 ? 1 : 0.94 + 0.06 * smoothstep(0, 0.12, s.t);
        if (s.kind === 'old' || s.kind === 'search' || s.kind === 'kit') open = smoothstep(-0.05, 0.3, s.t);
        if (s.t > 0.3) m.wasOpen = true;
        m.left = left;
      } else if (s.state === 'sinking') {
        const p = clamp(s.t / RULE_TUNING.shade.sinkTime, 0, 1);
        alpha = 1 - smoothstep(0.1, 1, p);
        radius *= 1 - 0.1 * p;
        left = m.left;
      } else if (s.state === 'burst') {
        const p = clamp(s.t / 0.26, 0, 1);
        open = 1 - 0.55 * p;
        alpha = 1 - smoothstep(0.2, 1, p);
        radius *= 1 + 0.14 * p;
        left = 1;
      } else {
        rest = 1;
        alpha = smoothstep(0, 0.6, s.t);
        left = s.left;
      }
      const mine = s.id === hide.shadeId;
      const inside = mine && s.state === 'open' && (hidden || hide.state === 'entering') ? 1 : 0;
      if (mine && hide.state === 'entering' && hide.t < 0.05) m.ripple = 0;
      if (m.ripple < 1) m.ripple = Math.min(1, m.ripple + dt / 0.42);
      shadeField.add(
        s.x,
        gy,
        s.z,
        radius,
        open,
        left,
        alpha,
        rest,
        hash01(s.id, 77),
        inside,
        Math.max(0.001, m.ripple),
        inside * full,
        hero.x,
        hero.z
      );
      if (s.state !== 'burst') fireflies(s, alpha * smoothstep(0.4, 1, open) * (rest ? 0.4 : 1), rest ? 1 : 4);
      if (s.kind === 'old') oldRoots(s);
      if (inside && dt > 0 && rng() < dt * 7) {
        const a = rng() * TAU;
        const r = s.radius * Math.sqrt(rng()) * 0.9;
        mote(s.x + Math.sin(a) * r, gy + 0.1, s.z + Math.cos(a) * r, 0, 0.5 + rng() * 0.6, 0, 1.1, 0.09, SILVER, 0.55);
      }
    }
    if (shadeMemory.size > 40) {
      for (const id of shadeMemory.keys()) if (!rule.shades.some((s) => s.id === id)) shadeMemory.delete(id);
    }
  };

  /** Small roots lie around the shades that belong to the wood, also while they rest. */
  const oldRoots = (s: Shade): void => {
    const n = high ? 14 : 9;
    const gy = heightAt(s.x, s.z);
    for (let k = 0; k < n; k++) {
      const h = hash01(s.id * 13 + k, 5);
      const a = ((k + h * 0.7) / n) * TAU;
      const r = s.radius * 1.05 + 0.1;
      const sway = 0.03 * Math.sin(time * 0.8 + k);
      briars.add(
        s.x + Math.sin(a) * r,
        gy - 0.02,
        s.z + Math.cos(a) * r,
        a + Math.PI / 2 + (h - 0.5),
        0.34 + 0.16 * h,
        1,
        0,
        0.5,
        0.62,
        0.78,
        0.95 + sway,
        1.5
      );
    }
  };

  const syncHiding = (game: Game, rule: ForestRuleLike, dt: number): void => {
    const { hide } = rule;
    const hero = game.activeHero();
    const hidden = hide.state === 'hidden';
    const into = hidden ? 1 : hide.state === 'entering' ? clamp(hide.t / RULE_TUNING.hide.enterTime, 0, 1) * 0.6 : 0;
    dark += (into - dark) * Math.min(1, dt * (into > dark ? 18 : 11));
    if (dark < 0.01 && into === 0) dark = 0;
    if (hidden && hide.charge >= 1 && wasCharge < 1) {
      full = 1;
      const shade = findShade(rule, hide.shadeId);
      if (shade)
        rings.spawn(
          shade.x,
          heightAt(shade.x, shade.z) + 0.045,
          shade.z,
          shade.radius,
          shade.radius * 1.12,
          0.05,
          0.35,
          0xe8eeff,
          0.9
        );
    }
    wasCharge = hidden ? hide.charge : 0;
    full = Math.max(0, full - dt / 0.45);

    unveil();
    if (dark > 0 && !hero.down) silhouette(hero, dark);
    watchers(rule);
    ghostOf(game, rule, dt);
  };

  const findShade = (rule: ForestRuleLike, id: number): Shade | null => {
    for (let i = 0; i < rule.shades.length; i++) if (rule.shades[i]!.id === id) return rule.shades[i]!;
    return null;
  };

  /** Nobody else sets `double` on a hero, so whoever was dark in the last frame gets their colours back here. */
  const unveil = (): void => {
    if (veiled) veiled.double = 0;
    veiled = null;
  };

  const silhouette = (hero: HeroState, k: number): void => {
    const body = heroBody(hero);
    if (!body || !body.root.visible) return;
    const st = body.state;
    if (st) {
      st.double = k;
      veiled = st;
      st.outlineColor.lerp(SILVER_LINE, k);
    }
    if (!body.head || !body.eyeL || !body.eyeR || k < 0.4) return;
    body.root.updateWorldMatrix(true, true);
    tmpV.copy(body.eyeL).applyMatrix4(body.head.matrixWorld);
    tmpV2.copy(body.eyeR).applyMatrix4(body.head.matrixWorld);
    const size = clamp(tmpV.distanceTo(tmpV2) * 0.85, 0.26, 0.42);
    const blink = Math.sin(time * 1.3) > 0.992 ? 0.1 : 1;
    tmpC.setHex(ELEMENT_COLOR[hero.element]);
    const a = smoothstep(0.4, 0.9, k);
    const lift = 0.06;
    const r = tmpC.r + lift;
    const g = tmpC.g + lift;
    const b = tmpC.b + lift;
    eyes.add(tmpV.x, tmpV.y, tmpV.z, size, blink, 0, 0, a, r, g, b);
    eyes.add(tmpV2.x, tmpV2.y, tmpV2.z, size, blink, 0, 0, a, r, g, b);
  };

  /** Six pairs of eyes around the rim open one after another while the hero waits. */
  const watchers = (rule: ForestRuleLike): void => {
    const { hide } = rule;
    const fading = hide.state === 'grace' ? 1 - smoothstep(0.5, 1, hide.t / RULE_TUNING.hide.grace) : 1;
    if ((hide.state !== 'hidden' && hide.state !== 'grace') || hide.charge <= 0) return;
    const shade = findShade(rule, hide.shadeId);
    if (!shade || shade.state !== 'open') return;
    const gy = heightAt(shade.x, shade.z);
    for (let k = 0; k < EYE_PAIRS; k++) {
      const u = hide.charge * EYE_PAIRS - k;
      if (u <= 0) break;
      const a = ((k * 2) % EYE_PAIRS) * (TAU / EYE_PAIRS) + (k >= EYE_PAIRS / 2 ? TAU / EYE_PAIRS : 0) + 0.52;
      const r = shade.radius * 1.02;
      const open = easeOutBack(u * 1.6);
      const blink = Math.sin(time * 1.1 + k * 2.4) > 0.985 ? 0.12 : 1;
      const size = 0.4 * (1 + 0.45 * full);
      eyes.addPair(
        shade.x + Math.sin(a) * r,
        gy + 0.3 + 0.03 * Math.sin(time * 1.6 + k),
        shade.z + Math.cos(a) * r,
        size,
        clamp(open, 0, 1.15) * blink,
        0.21,
        fading,
        WATCHER[0] + full * 0.5,
        WATCHER[1] + full * 0.4,
        WATCHER[2] + full * 0.6
      );
    }
  };

  /** The pale after-image stands where the enemies believe the hero is. */
  const ghostOf = (game: Game, rule: ForestRuleLike, dt: number): void => {
    const { hide } = rule;
    const hero = game.activeHero();
    const away = Math.hypot(hero.x - hide.x, hero.z - hide.z);
    const want = hide.state === 'hidden' && !hero.down ? 0.2 + 0.32 * smoothstep(0.3, 1.1, away) : 0;
    ghostA += (want - ghostA) * Math.min(1, dt * 9);
    for (const [id, g] of ghosts) if (id !== hero.id || ghostA < 0.02) g.view.root.visible = false;
    if (ghostA < 0.02) return;
    const src = heroBody(hero);
    let ghost = ghosts.get(hero.id as CreatureId);
    if (!ghost) {
      // A creature that stands in the scene is loaded.
      if (!src) return;
      ghost = makeGhost(hero.id as CreatureId);
      ghosts.set(hero.id as CreatureId, ghost);
      root.add(ghost.view.root);
    }
    const r = ghost.view.root;
    if (!r.visible || want === 0.2) r.rotation.y = hero.yaw;
    r.visible = true;
    r.scale.copy(src ? src.root.scale : r.scale);
    ghost.view.setLocomotion(0, 0);
    r.position.set(0, 0, 0);
    ghost.view.update(dt);
    const gy = heightAt(hide.x, hide.z);
    r.position.set(hide.x, gy + 0.04 * Math.sin(time * 2.2), hide.z);
    const st = ghost.body.state;
    if (st) {
      st.flash = 0.8;
      st.flashColor.setRGB(0.34, 0.42, 0.62);
      st.outlineColor.copy(SILVER_LINE);
    }
    const alpha = ghostA * (0.9 + 0.1 * Math.sin(time * 5));
    for (const m of ghost.materials) m.blendAlpha = alpha;
    if (dt > 0 && rng() < dt * 12) {
      const a = rng() * TAU;
      mote(
        hide.x + Math.sin(a) * 0.45,
        gy + 0.2 + rng() * 0.8,
        hide.z + Math.cos(a) * 0.45,
        0,
        0.35,
        0,
        0.9,
        0.08,
        SILVER,
        0.6
      );
    }
  };

  // ---------------------------------------------------------------- enemies

  const syncEnemies = (game: Game, rule: ForestRuleLike, dt: number): void => {
    let struck = false;
    for (let i = 0; i < rule.shades.length; i++) {
      const s = rule.shades[i]!;
      if (s.state === 'burst' && s.t < 0.15) struck = true;
    }
    const lost = heroLost(game);
    for (let i = 0; i < game.enemies.length; i++) {
      const e = game.enemies[i]!;
      let m = enemyMemory.get(e.id);
      if (!m) {
        m = { body: null, seen: 0, lost: 0, fear: 0, fearT: 0, stunned: false, sunk: 0 };
        enemyMemory.set(e.id, m);
      }
      m.seen = frame;
      if (e.isBoss) continue;
      const stunned = e.state === 'stunned';
      if (stunned && !m.stunned && struck) {
        m.fear = Math.max(0.5, Math.min(FEAR_TIME, e.stunT || FEAR_TIME));
        m.fearT = 0;
      }
      m.stunned = stunned;
      if (!stunned) m.fear = 0;
      const gy = heightAt(e.x, e.z);
      const top = gy + Math.max(0, e.y) + e.height * 1.3;
      if (m.fear > 0) {
        m.fear -= dt;
        m.fearT += dt;
        frightened(e, m, top);
      }
      const searches = !stunned && !!lost && lost.quiet && lost.since > 0.15 && e.state !== 'dead' && !e.wavering;
      if (searches && (isSearching(game, e) || e.state === 'idle')) m.lost += dt;
      else m.lost = 0;
      if (m.lost > 0) searching(e, m, top);
      if (e.wild === 'duskpaw') sunkDuskpaw(e, m, gy, dt);
      else if (e.wild === 'lunadust' && e.state === 'telegraph' && dt > 0) sprinkle(e);
      else if (e.wild === 'briarfang') {
        const p = briarGrowth(e);
        if (p >= 0)
          briarRow(e.x, e.z, e.attackDir, markedLength(e), TUNING.enemies.briarfang.lineWidth, e.id, p, 0.2, 0);
      }
    }
    if (enemyMemory.size > 24) for (const [id, m] of enemyMemory) if (m.seen !== frame) enemyMemory.delete(id);
  };

  const enemyBody = (e: EnemyState, m: EnemyMemory): Body | null => {
    m.body = bodyAt(m.body, `creature:${e.wild}`, e.x, e.z);
    return m.body;
  };

  const searching = (e: EnemyState, m: EnemyMemory, top: number): void => {
    const pop = easeOutBack(m.lost * 4);
    const hop = Math.abs(Math.sin(m.lost * 5.2 + e.id)) * 0.16;
    const tilt = 0.2 * Math.sin(m.lost * 2.6 + e.id);
    marks.add(MARK.question, e.x, top + 0.4 + hop, e.z, 0.46 * pop, tilt, 1, 0.86, 0.9, 1.1);
    const body = enemyBody(e, m);
    // Looks one way, waits, looks the other way.
    const s = Math.sin(m.lost * 2.7 + e.id * 1.3);
    if (body) turnHead(body, 0.72 * Math.sign(s) * smoothstep(0, 0.55, Math.abs(s)) * smoothstep(0, 0.3, m.lost), tmpQ);
  };

  const frightened = (e: EnemyState, m: EnemyMemory, top: number): void => {
    const pop = easeOutBack(m.fearT * 7) * smoothstep(0, 0.15, m.fear);
    const shake = Math.sin(m.fearT * 70);
    marks.add(MARK.alarm, e.x, top + 0.4, e.z, 0.5 * pop, shake * 0.09, 1, 1.15, 1.0, 0.55);
    const body = enemyBody(e, m);
    if (!body) return;
    const k = smoothstep(0, 0.2, m.fear);
    body.root.position.x += shake * 0.055 * k;
    body.root.position.z += Math.sin(m.fearT * 61 + 1) * 0.03 * k;
    body.root.scale.x *= 1 + 0.12 * k;
    body.root.scale.z *= 1 + 0.12 * k;
    body.root.scale.y *= 1 + (0.05 + 0.02 * shake) * k;
    body.state?.outlineColor.lerp(FRIGHT_LINE, k);
    // Hair on end: short bristles all along the back.
    for (let i = 0; i < 7; i++) {
      const a = (i / 6 - 0.5) * 2.2;
      const out = e.radius * 0.95;
      glows.add(
        GLOW.star,
        e.x + Math.sin(a) * out,
        top - e.height * 0.3 + Math.cos(a) * e.height * 0.45,
        e.z,
        0.13,
        0.5 * k,
        i,
        0.7,
        0.78,
        1.1,
        a
      );
    }
  };

  const inkEyes = (
    x: number,
    z: number,
    t: number,
    radius: number,
    size: number,
    alpha: number,
    seed: number
  ): void => {
    const gy = heightAt(x, z);
    ground.add(GROUND.ink, x, gy + 0.04, z, radius, alpha, 0, seed, 1, 1, 1);
    const blink = Math.sin(time * 1.9 + seed * 9) > 0.975 ? 0.1 : 1;
    const y = gy + size * 0.55 + 0.02 * Math.sin(time * 3 + seed);
    eyes.addPair(x, y, z, size, easeOutBack(t * 4) * blink, size * 0.55, alpha, AMBER[0], AMBER[1], AMBER[2]);
  };

  const sunkDuskpaw = (e: EnemyState, m: EnemyMemory, gy: number, dt: number): void => {
    const sink = duskpawSink(e);
    if (!sink && e.y > -e.height * 0.35) {
      m.sunk = 0;
      return;
    }
    m.sunk = sink ? sink.t : m.sunk + dt;
    inkEyes(e.x, e.z, m.sunk, 0.95 * easeOutBack(m.sunk * 5), 0.42, 1, hash01(e.id, 4));
    if (dt > 0 && rng() < dt * 10) {
      const a = rng() * TAU;
      mote(e.x + Math.sin(a) * 0.6, gy + 0.08, e.z + Math.cos(a) * 0.6, 0, 0.6, 0, 0.6, 0.08, [0.45, 0.42, 1], 0.7);
    }
  };

  const sprinkle = (e: EnemyState): void => {
    const R = TUNING.enemies.lunadust.dustRadius;
    for (let k = 0; k < (high ? 2 : 1); k++) {
      const a = rng() * TAU;
      const r = R * Math.sqrt(rng());
      const x = e.attackX + Math.sin(a) * r;
      const z = e.attackZ + Math.cos(a) * r;
      mote(x, heightAt(x, z) + 1.6 + rng() * 1.6, z, 0, -1.6, 0, 1.0, 0.1, SILVER, 0.9, -0.8);
    }
  };

  /** Briars along a line: tips push up to `p` of its length, or stand full height behind `grow`. */
  const briarRow = (
    x: number,
    z: number,
    dir: number,
    length: number,
    width: number,
    seed: number,
    p: number,
    grow: number,
    wither: number
  ): void => {
    const step = high ? 0.25 : 0.45;
    const n = Math.floor(length / step);
    const ux = Math.sin(dir);
    const uz = Math.cos(dir);
    for (let k = 0; k < n; k++) {
      const h = hash01(seed * 31 + k, 7);
      const h2 = hash01(seed * 17 + k, 11);
      const at = (k + 0.3 + h * 0.6) * step;
      const u = clamp((p * length * 1.08 - at) / 0.9, 0, 1);
      if (u <= 0) break;
      const side = (((k % 3) - 1) * 0.36 + (h2 - 0.5) * 0.3) * width;
      const px = x + ux * at + uz * side;
      const pz = z + uz * at - ux * side;
      const tall = 0.72 + 0.5 * h2;
      briars.add(
        px,
        heightAt(px, pz) - 0.02,
        pz,
        h * TAU,
        tall,
        easeOutBack(u) * grow,
        wither * (0.75 + 0.5 * h),
        1.1,
        0.3,
        0.5,
        0,
        1.4
      );
    }
  };

  const syncHazards = (game: Game, dt: number): void => {
    const hz = forestHazards(game);
    for (let i = 0; i < hz.dust.length; i++) {
      const d = hz.dust[i]!;
      if (!d.active) continue;
      const a = smoothstep(0, 0.3, d.t) * (1 - smoothstep(d.dur - 0.7, d.dur, d.t));
      const gy = heightAt(d.x, d.z);
      ground.add(GROUND.dust, d.x, gy + 0.036, d.z, d.radius, a, 0, hash01(i, 3), 0.62, 0.68, 0.92);
      if (dt > 0 && rng() < dt * (high ? 16 : 7) * a) {
        const an = rng() * TAU;
        const r = d.radius * Math.sqrt(rng()) * 0.9;
        mote(
          d.x + Math.sin(an) * r,
          gy + 0.9 + rng() * 0.9,
          d.z + Math.cos(an) * r,
          0,
          -0.45,
          0,
          1.5,
          0.085,
          SILVER,
          0.8
        );
      }
    }
    for (let i = 0; i < hz.briars.length; i++) {
      const b = hz.briars[i]!;
      if (!b.active) continue;
      const p = clamp(0.1 + b.t / 0.28, 0, 1);
      briarRow(b.x, b.z, b.dir, b.length, b.width, b.ownerId, p, 1, smoothstep(b.dur - 0.6, b.dur, b.t));
    }
  };

  // ---------------------------------------------------------------- the gaze

  const syncGaze = (rule: ForestRuleLike, dt: number): void => {
    const { gaze } = rule;
    const on = gaze.state !== 'idle';
    if (on) {
      gazeX = gaze.x;
      gazeZ = gaze.z;
    }
    const lock = gaze.state === 'lock' ? smoothstep(0, 0.25, gaze.t) : 0;
    gazeLock = on ? lock : gazeLock;
    gazeA += ((on ? 1 : 0) - gazeA) * Math.min(1, dt * (on ? 5 : 9));
    if (gazeA > 0.01) {
      const R = RULE_TUNING.gaze.radius;
      const gy = heightAt(gazeX, gazeZ);
      const a = gazeA * (1 - 0.4 * gazeLock);
      ground.add(GROUND.gaze, gazeX, gy + 0.042, gazeZ, R, a, gazeLock, 0.37, 0.86, 0.93, 1.12);
      shafts.add(gazeX, gy, gazeZ, R * 0.95, 11, 0.2 * a, 0.2, 0.62, 0.74, 1.0);
      shafts.add(gazeX, gy, gazeZ, R * 0.5, 11, 0.16 * a, 0.7, 0.75, 0.84, 1.0);
      if (dt > 0 && rng() < dt * 14 * a) {
        const an = rng() * TAU;
        const r = R * Math.sqrt(rng());
        mote(
          gazeX + Math.sin(an) * r,
          gy + 0.6 + rng() * 2.4,
          gazeZ + Math.cos(an) * r,
          0,
          -0.35,
          0,
          1.6,
          0.08,
          SILVER,
          0.7
        );
      }
    }
    for (let i = 0; i < rule.briars.length; i++) {
      const b = rule.briars[i]!;
      const n = Math.min(high ? 34 : 18, Math.round(6 + b.radius * (high ? 11 : 6)));
      const warn = b.state === 'warn';
      const p = b.warn > 0 ? clamp(b.t / b.warn, 0, 1) : 1;
      const wither = warn ? 0 : smoothstep(0.5, RULE_TUNING.gaze.witherTime, b.t);
      for (let k = 0; k < n; k++) {
        const h = hash01(b.id * 29 + k, 13);
        const a = k * 2.39996 + b.id;
        const r = b.radius * Math.sqrt((k + 0.6) / n) * 0.95;
        const x = b.x + Math.sin(a) * r;
        const z = b.z + Math.cos(a) * r;
        // The tips tremble while they wait below the ground.
        const grow = warn
          ? smoothstep(h * 0.4, h * 0.4 + 0.3, p) * (0.2 + 0.06 * Math.sin(time * 26 + k * 2))
          : 0.24 + 0.76 * easeOutBack(b.t / 0.13 - h * 0.35);
        briars.add(x, heightAt(x, z) - 0.02, z, h * TAU, 0.75 + 0.6 * h, grow, wither, 1.1, 0.3, 0.5, 0, 1.4);
      }
    }
  };

  // ---------------------------------------------------------------- the door and what lies about

  const syncDoor = (game: Game, rule: ForestRuleLike, dt: number): void => {
    const d = rule.door;
    const hero = game.activeHero();
    const dx = hero.x - door.position.x;
    const dz = hero.z - door.position.z;
    const far = Math.hypot(dx, dz);
    door.visible = far < 46;
    const lidWant =
      d.state === 'awake'
        ? 1
        : d.state === 'dozing'
          ? 0.36 + 0.08 * Math.sin(time * 3) - 0.24 * smoothstep(0.2, 0.9, d.t)
          : 0;
    doorLid += (lidWant - doorLid) * Math.min(1, dt * 5);
    // The eye falls shut first, then the roots let go.
    const partWant = d.state === 'open' ? smoothstep(0.35, 1.7, d.t) : 0;
    doorOpen = d.state === 'open' ? Math.max(doorOpen, partWant) : 0;
    if (!door.visible) return;
    const blink = d.state === 'awake' && Math.sin(time * 0.9) > 0.985 ? 0.1 : 1;
    eyeUniforms.uOpen.value = doorLid * blink;
    const c = Math.cos(doorYaw);
    const s = Math.sin(doorYaw);
    const lx = dx * c - dz * s;
    const lz = dx * s + dz * c;
    const hidden = rule.hide.state === 'hidden';
    const wantX = hidden ? 0.5 * Math.sin(time * 1.1) : clamp(lx / Math.max(3, lz), -1, 1);
    const wantY = hidden ? -0.1 : clamp(-0.2 - 2.4 / Math.max(3, far), -0.7, 0);
    const k = Math.min(1, dt * 5);
    look.x += (wantX - look.x) * k;
    look.y += (wantY - look.y) * k;
    const settle = Math.sin(doorOpen * Math.PI) * 0.06 * Math.sin(time * 40);
    for (let i = 0; i < 2; i++) {
      const side = i === 0 ? -1 : 1;
      const g = doorSides[i]!;
      g.rotation.z = -side * (0.85 * doorOpen + settle);
      g.position.y = -4.4 * doorOpen * doorOpen;
      g.visible = doorOpen < 0.995;
      g.position.x = side * (FOREST_DOOR.w / 2 + 0.7 * doorOpen);
    }
    doorEye.position.y = 2.0 - 2.9 * smoothstep(0.1, 0.8, doorOpen);
    doorEye.visible = doorOpen < 0.8;
    if (dt > 0 && doorOpen > 0.02 && doorOpen < 0.95 && rng() < dt * 40) {
      const x = (rng() - 0.5) * FOREST_DOOR.w;
      const px = door.position.x + x * c;
      const pz = door.position.z - x * s;
      puffs.spawn(
        px,
        door.position.y + 0.2,
        pz,
        (rng() - 0.5) * 1.4,
        0.8,
        (rng() - 0.5) * 1.4,
        0.8,
        0.4,
        1.2,
        0.36,
        0.44,
        0.42,
        0.4
      );
      mote(px, door.position.y + rng() * 3, pz, (rng() - 0.5) * 2, 0.6, (rng() - 0.5) * 2, 1.4, 0.12, WATCHER, 0.8);
    }
  };

  const syncCurio = (rule: RuleWithCurio, hero: HeroState, dt: number): void => {
    const curio = rule.curio;
    const isJar = curio?.kind === 'fireflyJar';
    const isWell = curio?.kind === 'moonWell';
    jar.visible = isJar;
    well.visible = isWell;
    if (!curio || (!isJar && !isWell)) {
      jarUsed = 0;
      wellUsed = 0;
      return;
    }
    const gy = heightAt(curio.x, curio.z);
    const hold = curio.progress;
    if (isJar) {
      const spot = FOREST_CURIO[0]!;
      jar.position.set(spot.x, gy, spot.z);
      jarUsed = curio.used ? jarUsed + dt : 0;
      const swing = (0.05 + hold * 0.12) * Math.sin(time * (1.7 + hold * 9));
      jarBody.rotation.z = swing;
      lid.position.set(
        0.55 * smoothstep(0, 0.3, jarUsed),
        0.7 + 0.5 * Math.sin(clamp(jarUsed / 0.5, 0, 1) * Math.PI),
        0
      );
      lid.position.y -= 1.9 * smoothstep(0.25, 0.6, jarUsed);
      lid.rotation.z = -2.4 * smoothstep(0, 0.6, jarUsed);
      glassUniforms.uGlow.value = 1 - 0.9 * smoothstep(0, 1.2, jarUsed);
      const n = high ? 26 : 16;
      for (let k = 0; k < n; k++) {
        const h = hash01(k, 91);
        const sp = 1.2 + h * 1.6 + hold * 3;
        const a = time * sp + k * 2.4;
        const r = 0.36 * (0.35 + 0.65 * hash01(k, 92));
        let x = curio.x + Math.sin(a) * r;
        let y = gy + 1.78 + 0.4 * Math.sin(time * sp * 0.7 + k * 1.7);
        let z = curio.z + Math.cos(a) * r;
        const u = clamp((jarUsed - h * 0.9) / 1.6, 0, 1);
        if (u > 0) {
          // Out of the neck, once around, then home to the hero, where they stay a while.
          const ha = time * (0.9 + h) + k;
          const hr = 1.1 + 0.8 * hash01(k, 93);
          const tx = hero.x + Math.sin(ha) * hr;
          const ty = gy + 0.8 + 0.6 * Math.sin(time * 1.3 + k);
          const tz = hero.z + Math.cos(ha) * hr;
          const e = u * u * (3 - 2 * u);
          x += (tx - x) * e;
          z += (tz - z) * e;
          y += (ty - y) * e + Math.sin(e * Math.PI) * (2.2 + h);
        }
        const fade = 1 - smoothstep(8, 11, jarUsed + h);
        const blink = 0.6 + 0.4 * Math.sin(time * (3 + h * 3) + k * 4);
        glows.add(GLOW.dot, x, y, z, 0.24 + 0.1 * h, blink * fade, h, 1.0, 0.66, 0.12);
      }
      ground.add(GROUND.light, curio.x, gy + 0.03, curio.z, 2.6, 0.3 * glassUniforms.uGlow.value, 0, 0, 1, 0.75, 0.3);
      return;
    }
    const spot = FOREST_CURIO[1]!;
    well.position.set(spot.x, gy, spot.z);
    wellUsed = curio.used ? wellUsed + dt : 0;
    waterUniforms.uBreak.value = hold * 0.35 + smoothstep(0, 0.3, wellUsed);
    waterUniforms.uMoon.value = 1 + hold * 0.3 - 0.94 * smoothstep(0.2, 1.8, wellUsed);
    const light = waterUniforms.uMoon.value;
    shafts.add(curio.x, gy + WELL_WATER_Y, curio.z, 0.8, 3.4, 0.4 * light, 0.4, 0.6, 0.76, 1.0, 1.3);
    if (dt > 0 && rng() < dt * (4 + hold * 26 + (wellUsed > 0 && wellUsed < 1 ? 60 : 0))) {
      const a = rng() * TAU;
      const r = 0.8 * Math.sqrt(rng());
      mote(
        curio.x + Math.sin(a) * r,
        gy + 0.5,
        curio.z + Math.cos(a) * r,
        0,
        0.7 + rng() * (1 + hold * 2),
        0,
        1.3,
        0.1,
        SILVER,
        0.9
      );
    }
  };

  const syncEcho = (hero: HeroState, dt: number): void => {
    const d = Math.hypot(hero.x - FOREST_ECHO.x, hero.z - FOREST_ECHO.z);
    echo.visible = d < 40;
    const want = 1 - smoothstep(2.2, 5, d);
    echoUniforms.uNear.value += (want - echoUniforms.uNear.value) * Math.min(1, dt * 4);
  };

  // ---------------------------------------------------------------- the Moonthief

  const findBoss = (b: MoonthiefBoss): boolean => {
    if (bossRoot && bossRoot.parent === scene && bossState) return true;
    bossRoot = nearestRoot('creature:moonthief', b.x, b.z, 6);
    bossState = null;
    bossMoon = null;
    if (!bossRoot) return false;
    bossRoot.traverse((obj) => {
      bossState ??= (obj.userData as { creatureState?: CreatureRenderState }).creatureState ?? null;
      const mat = (obj as THREE.Mesh).material as THREE.ShaderMaterial | undefined;
      if (mat?.uniforms?.uMoon && mat.uniforms.uGaze && (obj as THREE.Mesh).geometry.type === 'SphereGeometry') {
        bossMoon ??= obj as THREE.Mesh;
      }
    });
    return !!bossState;
  };

  /** Where the moon hangs between his horns, also while it is gone. */
  const moonAnchorOf = (b: MoonthiefBoss, out: THREE.Vector3): void => {
    if (!bossMoon) {
      out.set(b.x, heightAt(b.x, b.z) + b.height * 0.95 + b.y, b.z);
      return;
    }
    bossMoon.updateWorldMatrix(true, false);
    out.setFromMatrixPosition(bossMoon.matrixWorld);
  };

  const cone = (
    x: number,
    z: number,
    dir: number,
    half: number,
    range: number,
    alpha: number,
    apex: THREE.Vector3
  ): void => {
    const gy = heightAt(x, z);
    cones.add(x, gy + 0.02, z, dir, half, range, alpha);
    cones.add(x, gy + 0.06, z, dir, half * 0.96, range * 0.97, alpha, Math.max(0.5, apex.y - gy), apex.x, apex.z);
  };

  const syncBoss = (game: Game, dt: number): void => {
    const boss = game.boss as MoonthiefBoss | null;
    if (!boss || !boss.search || !boss.dive) {
      if (moonPhase !== 'leaving') moon.visible = false;
      if (double) double.root.visible = false;
      return;
    }
    const drawn = findBoss(boss);
    const freed = boss.state === 'purified';
    const { search, shadow, dive } = boss;
    const searches = search.state !== 'none';

    gaze01 += ((searches ? 1 : 0) - gaze01) * Math.min(1, dt * 4);
    flowers01 += ((freed ? 1 : boss.state === 'stunned' ? 0.35 : 0) - flowers01) * Math.min(1, dt * 1.6);
    moonAnchorOf(boss, tmpV);
    if (bossMoon) {
      const geo = bossMoon.geometry;
      if (!geo.boundingSphere) geo.computeBoundingSphere();
      moonR = geo.boundingSphere!.radius * bossRoot!.scale.x;
    }

    const lift = search.state === 'lift' ? 0.3 * smoothstep(0.35, 1, search.t / MOONTHIEF_TUNING.search.liftTime) : 1;
    coneA = searches ? lift : Math.max(0, coneA - dt * 5);
    if (coneA > 0.01) {
      cone(boss.x, boss.z, search.dir, search.half, search.range, coneA, tmpV);
      if (search.state === 'sweep' && dt > 0) {
        for (let k = 0; k < (high ? 2 : 1); k++) {
          const a = search.dir + (rng() * 2 - 1) * search.half;
          const r = 2 + Math.sqrt(rng()) * (search.range - 2);
          const x = boss.x + Math.sin(a) * r;
          const z = boss.z + Math.cos(a) * r;
          mote(x, 0.3 + rng() * 2, z, 0.3, -0.15, 0.2, 1.1, 0.08, SILVER, 0.7);
        }
      }
    }
    syncDouble(boss, shadow, dt);
    if (dive.state !== 'none') syncDive(boss, dt);
    if (boss.state === 'telegraph' && boss.attackKind === 'briarLine') {
      const L = MOONTHIEF_TUNING.briarLine;
      briarRow(
        boss.x,
        boss.z,
        boss.attackDir,
        L.length,
        L.width,
        boss.attackSeq,
        clamp(boss.attackT / boss.attackDur, 0, 1),
        0.2,
        0
      );
    }
    if (freed && freedT < 0) startFreedom(game, boss);
    syncMoon(boss, dt, freed);
    if (drawn && bossState) {
      bossState.gaze = gaze01;
      bossState.flowers = flowers01;
      bossState.moon = moonPhase === 'horns' ? 1 : 0;
    }
  };

  const syncDouble = (boss: MoonthiefBoss, shadow: MoonthiefBoss['shadow'], dt: number): void => {
    if (shadow.alive) doubleSeen = true;
    doubleOut = shadow.alive ? Math.max(0, 1 - shadow.t / 0.5) : Math.min(1, doubleOut + dt / 0.45);
    if (!doubleSeen || (!shadow.alive && doubleOut >= 1)) {
      if (double) double.root.visible = false;
      return;
    }
    if (!double) {
      if (!bossRoot) return;
      double = createCreature('moonthief');
      double.root.name = 'moon_shadow';
      setMoonthief(double, { double01: 1, moon01: 1, gaze01: 1, flowers01: 0 });
      root.add(double.root);
    }
    const r = double.root;
    r.visible = true;
    const scale = (bossRoot?.scale.x ?? TUNING.visual.enemyScale) * 0.9;
    double.setLocomotion(0, 0);
    double.setDissolve(doubleOut);
    r.position.set(0, 0, 0);
    r.rotation.y = 0;
    r.scale.setScalar(1);
    r.updateMatrixWorld(true);
    double.update(dt);
    const gy = heightAt(shadow.x, shadow.z);
    r.position.set(shadow.x, gy, shadow.z);
    r.rotation.y = shadow.dir;
    r.scale.setScalar(scale);
    ground.add(GROUND.ink, shadow.x, gy + 0.034, shadow.z, 2.2, 1 - doubleOut, 0, 0.6, 1, 1, 1);
    if (boss.search.state === 'none' || !shadow.alive) return;
    tmpV2.set(shadow.x, gy + boss.height * 0.9, shadow.z);
    cone(shadow.x, shadow.z, shadow.dir, boss.search.half, boss.search.range, coneA * (1 - doubleOut), tmpV2);
  };

  const syncDive = (boss: MoonthiefBoss, dt: number): void => {
    const d = boss.dive;
    if (d.state === 'sink') {
      const p = clamp(d.t / MOONTHIEF_TUNING.sink.sinkTime, 0, 1);
      ground.add(
        GROUND.ink,
        boss.x,
        heightAt(boss.x, boss.z) + 0.036,
        boss.z,
        3.1 * easeOutBack(p * 2.4),
        1 - smoothstep(0.85, 1, p) * 0.4,
        0,
        0.3,
        1,
        1,
        1
      );
    } else {
      inkEyes(d.x, d.z, d.t, d.radius * 0.82 * easeOutBack(d.t * 4), 0.95, 1, 0.83);
    }
    if (dt > 0 && rng() < dt * 30) {
      const a = rng() * TAU;
      const x = (d.state === 'sink' ? boss.x : d.x) + Math.sin(a) * 2;
      const z = (d.state === 'sink' ? boss.z : d.z) + Math.cos(a) * 2;
      puffs.spawn(x, heightAt(x, z) + 0.15, z, -Math.sin(a), 0.7, -Math.cos(a), 0.7, 0.5, 1.1, 0.07, 0.06, 0.2, 0.55);
    }
  };

  /** The moon by itself: knocked off the horns, on the ground, on its way back, or going home. */
  const syncMoon = (boss: MoonthiefBoss, dt: number, freed: boolean): void => {
    if (freed) return;
    if (moonPhase === 'horns' && boss.moon01 < 0.5) {
      moonPhase = 'falling';
      moonAt.copy(tmpV);
      const a = boss.yaw + 0.9;
      moonV.set(Math.sin(a) * 2.6, 2.4, Math.cos(a) * 2.6);
      bounced = false;
    }
    if (moonPhase === 'horns') {
      moon.visible = false;
      return;
    }
    const floor = heightAt(moonAt.x, moonAt.z) + moonR;
    if (moonPhase === 'falling' || moonPhase === 'lying') {
      if (boss.moon01 > 0) {
        moonPhase = 'returning';
        moonFrom.copy(moonAt);
      } else {
        moonV.y -= 17 * dt;
        moonAt.addScaledVector(moonV, dt);
        if (moonAt.y <= floor) {
          moonAt.y = floor;
          if (!bounced) {
            bounced = true;
            moonV.y = Math.abs(moonV.y) * 0.42;
            landMoon();
          } else {
            if (moonPhase === 'falling') moonPhase = 'lying';
            moonV.y = 0;
            const k = Math.exp(-1.5 * dt);
            moonV.x *= k;
            moonV.z *= k;
          }
        }
        moon.rotation.z -= (moonV.x / moonR) * dt;
        moon.rotation.x += (moonV.z / moonR) * dt;
      }
    }
    if (moonPhase === 'returning') {
      const p = clamp(boss.moon01, 0, 1);
      const e = p * p * (3 - 2 * p);
      moonAt.lerpVectors(moonFrom, tmpV, e);
      moonAt.y += Math.sin(e * Math.PI) * 0.7;
      if (p >= 1) {
        moonPhase = 'horns';
        moon.visible = false;
        rings.spawn(boss.x, heightAt(boss.x, boss.z) + 0.05, boss.z, 0.6, 3.4, 0.08, 0.4, 0xdfe8ff, 0.8);
        return;
      }
    }
    showMoon(1);
    const gy = heightAt(moonAt.x, moonAt.z);
    ground.add(GROUND.light, moonAt.x, gy + 0.04, moonAt.z, 3.4, 0.62, 0, 0, 0.72, 0.84, 1.15);
    if (dt > 0 && rng() < dt * 24) {
      const a = rng() * TAU;
      mote(
        moonAt.x + Math.sin(a) * moonR,
        moonAt.y,
        moonAt.z + Math.cos(a) * moonR,
        Math.sin(a) * 0.6,
        0.5,
        Math.cos(a) * 0.6,
        0.9,
        0.12,
        SILVER,
        0.9
      );
    }
  };

  const showMoon = (power: number): void => {
    moon.visible = true;
    moon.position.copy(moonAt);
    moon.scale.setScalar(moonR);
    moonUniforms.uPower.value = power;
    glows.add(GLOW.dot, moonAt.x, moonAt.y, moonAt.z, moonR * 3, 0.16 * power, 0, 0.42, 0.52, 0.85);
  };

  const landMoon = (): void => {
    const gy = heightAt(moonAt.x, moonAt.z) + 0.05;
    rings.spawn(moonAt.x, gy, moonAt.z, 0.4, 3.2, 0.14, 0.5, 0xeef3ff, 1);
    for (let i = 0; i < (high ? 22 : 10); i++) {
      const a = rng() * TAU;
      const s = 2 + rng() * 3;
      mote(moonAt.x, gy + 0.1, moonAt.z, Math.sin(a) * s, 1.5 + rng() * 2.5, Math.cos(a) * s, 0.8, 0.13, SILVER, 1, -5);
    }
  };

  // ---------------------------------------------------------------- free

  const startFreedom = (game: Game, boss: MoonthiefBoss): void => {
    freedT = 0;
    freedX = boss.x;
    freedZ = boss.z;
    freedR = Number.isFinite(game.arenaRadius) ? game.arenaRadius : 11;
    if (moonPhase === 'horns' || moonPhase === 'gone') moonAt.copy(tmpV);
    moonFrom.copy(moonAt);
    moonPhase = 'leaving';
  };

  const syncFreedom = (dt: number): void => {
    if (freedT < 0) return;
    const before = freedT;
    freedT += dt;
    if (moonPhase === 'leaving') {
      const t = Math.max(0, freedT - 0.4);
      moonAt.set(
        moonFrom.x - 0.5 * t * t,
        moonFrom.y + 0.35 * Math.sin(Math.min(1, t) * 3) + 1.6 * t * t,
        moonFrom.z - 0.4 * t * t
      );
      showMoon(1 + 0.25 * smoothstep(0, 1, t));
      const gy = heightAt(freedX, freedZ);
      shafts.add(
        moonAt.x,
        gy,
        moonAt.z,
        2.2,
        Math.min(16, moonAt.y - gy + 3),
        0.35 * (1 - smoothstep(2.5, 4, t)),
        0.3,
        0.6,
        0.74,
        1,
        0.9
      );
      if (dt > 0)
        for (let k = 0; k < 2; k++)
          mote(
            moonAt.x + (rng() - 0.5),
            moonAt.y - moonR,
            moonAt.z + (rng() - 0.5),
            0,
            -0.6,
            0,
            1.6,
            0.13,
            SILVER,
            0.9
          );
      if (t > 4.2) {
        moonPhase = 'gone';
        moon.visible = false;
      }
    }
    const rise = 1.5;
    if (before < rise && freedT >= rise) {
      (world as { setMoon?: (amount: number) => void }).setMoon?.(1);
      const gy = heightAt(freedX, freedZ) + 0.06;
      rings.spawn(freedX, gy, freedZ, 0.5, freedR * 1.9, 0.045, 2.6, 0xe8f0ff, 1);
      rings.spawn(freedX, gy, freedZ, 0.2, freedR * 1.6, 0.03, 2.9, 0xaec6ff, 0.8);
    }
    const wave = freedT < rise ? 0 : freedR * 1.9 * (1 - (1 - clamp((freedT - rise) / 2.6, 0, 1)) ** 2);
    const n = high ? 90 : 45;
    for (let k = 0; k < n; k++) {
      const a = k * 2.39996;
      const r = 2.6 + (freedR * 1.25 - 2.6) * Math.sqrt((k + 0.5) / n) + (hash01(k, 51) - 0.5) * 1.2;
      const x = freedX + Math.sin(a) * r;
      const z = freedZ + Math.cos(a) * r;
      const since = (wave - r) / 5;
      if (since <= 0 || !world.isWalkable(x, z)) continue;
      flowers.add(
        x,
        heightAt(x, z),
        z,
        hash01(k, 52) * TAU,
        (1.1 + 0.8 * hash01(k, 53)) * easeOutBack(since * 1.3),
        smoothstep(0.3, 1.3, since)
      );
    }
    if (dt > 0 && wave > 0 && freedT < rise + 6 && rng() < dt * 50) {
      const a = rng() * TAU;
      const r = freedR * 1.2 * Math.sqrt(rng());
      mote(freedX + Math.sin(a) * r, 0.3 + rng() * 2, freedZ + Math.cos(a) * r, 0, 0.35, 0, 2, 0.11, SILVER, 0.9);
    }
  };

  /** A wisp is no bolt of light: its drawn handle is swapped for one that leaves the drawing to this view. */
  const wispHandle = (): ProjectileView => {
    let x = 0;
    let y = 0;
    let z = 0;
    let gone = false;
    return {
      setPosition(px, py, pz): void {
        x = px;
        y = py;
        z = pz;
      },
      destroy(burst): void {
        if (gone) return;
        gone = true;
        if (!burst || disposed) return;
        rings.spawn(x, heightAt(x, z) + 0.05, z, 0.2, 1.1, 0.1, 0.3, 0xdfe8ff, 0.9);
        for (let i = 0; i < 12; i++) {
          const a = rng() * TAU;
          const s = 1 + rng() * 2.6;
          mote(x, y, z, Math.sin(a) * s, 0.6 + rng() * 2, Math.cos(a) * s, 0.6, 0.13, SILVER, 1, -2);
        }
      },
    };
  };

  const syncWisps = (game: Game, dt: number): void => {
    for (let i = 0; i < game.projectiles.length; i++) {
      const p = game.projectiles[i]!;
      if (p.source !== 'wisp' || p.dead) continue;
      if (p.view && !wisps.has(p.view)) {
        p.view.destroy(false);
        p.view = wispHandle();
        wisps.add(p.view);
      }
      const l = Math.hypot(p.vx, p.vz) || 1;
      const y = heightAt(p.x, p.z) + (p.y > 0.05 ? p.y : 0.9) + 0.08 * Math.sin(time * 5 + p.id);
      // Seen from the tilted camera, away from it is up.
      const tilt = Math.atan2(p.vz * 0.766, -p.vx);
      marks.add(MARK.wisp, p.x, y, p.z, p.radius * 2.2, tilt, 1, 0.62, 0.74, 1.12, time + p.id);
      ground.add(GROUND.light, p.x, y - 0.86, p.z, p.radius * 3, 0.5, 0, 0, 0.6, 0.72, 1.1);
      if (dt > 0 && rng() < dt * 22) {
        const back = 0.6 + rng() * 0.6;
        mote(p.x - (p.vx / l) * back, y, p.z - (p.vz / l) * back, 0, 0.3, 0, 0.8, 0.1, SILVER, 0.8);
      }
    }
  };

  // ---------------------------------------------------------------- life cycle

  const reset = (): void => {
    unveil();
    for (const p of pools) p.clear();
    motes.clear();
    puffs.clear();
    rings.clear();
    shadeMemory.clear();
    enemyMemory.clear();
    heroBodies.clear();
    for (const g of ghosts.values()) g.view.root.visible = false;
    if (double) double.root.visible = false;
    hunt.hide();
    moon.visible = false;
    jar.visible = false;
    well.visible = false;
    bossRoot = null;
    bossState = null;
    bossMoon = null;
    dark = 0;
    ghostA = 0;
    full = 0;
    wasCharge = 0;
    doorOpen = 0;
    doorLid = 1;
    gazeA = 0;
    gazeLock = 0;
    jarUsed = 0;
    wellUsed = 0;
    gaze01 = 0;
    flowers01 = 0;
    coneA = 0;
    doubleOut = 1;
    doubleSeen = false;
    moonPhase = 'horns';
    freedT = -1;
    carry = 0;
  };

  return {
    sync(game: Game, realDt: number, _now: number): void {
      if (disposed) return;
      const rule = getForestRule(game) as RuleWithCurio | null;
      if (!rule) {
        root.visible = false;
        return;
      }
      root.visible = true;
      // Long frames would throw the moon through the ground.
      const dt = clamp(realDt, 0, 0.05);
      carry += dt;
      time = carry;
      frame++;
      uTime.value = time;
      propMat.uniforms.uTime!.value = time;
      for (const p of pools) p.begin();
      const hero = game.activeHero();
      syncShades(game, rule, dt);
      syncHiding(game, rule, dt);
      syncEnemies(game, rule, dt);
      syncHazards(game, dt);
      syncGaze(rule, dt);
      syncDoor(game, rule, dt);
      syncCurio(rule, hero, dt);
      syncEcho(hero, dt);
      syncBoss(game, dt);
      const thief = game.boss as MoonthiefBoss | null;
      hunt.sync(
        rule as HuntRuleLike,
        thief?.trick ?? null,
        bossRoot?.scale.x ?? TUNING.visual.enemyScale,
        dt,
        time,
        heightAt
      );
      syncFreedom(dt);
      syncWisps(game, dt);
      for (const p of pools) p.end();
      motes.update(dt, time);
      puffs.update(dt, time);
      rings.update(dt, time);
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
      for (const g of ghosts.values()) dropGhost(g);
      ghosts.clear();
      if (double) {
        double.root.removeFromParent();
        double.dispose();
        double = null;
      }
      hunt.dispose();
      for (const p of pools) {
        p.mesh.removeFromParent();
        p.dispose();
      }
      disposeRoot(root);
    },
  };
}
