import * as THREE from 'three';
import type { Game } from '../game/sim.ts';
import type { BossState, HeroState } from '../game/entities.ts';
import type { PoolView, SurgeView } from '../game/ember/shared.ts';
import { RULE_TUNING } from '../game/ember/tuning-rule.ts';
import { EMBER_ECHO, EMBER_STONES } from '../world/ember/layout.ts';
import { mulberry32 } from '../game/util.ts';
import { EmberPuffField, EmberRingPool } from '../vfx/ember.ts';
import { TAU, clamp, disposeRoot, makeInstanced, smoothstep, type StageViews, type ViewDeps } from './common.ts';
import { createEmberTide } from './ember-tide.ts';
import type { TideRuleLike } from './ember-tide.ts';
import { MoteField } from './particles.ts';

export type { StageViews } from './common.ts';

const MAX_POOLS = 16;
const MAX_SURGES = 8;
const MAX_SHARDS = 48;
const MAX_GLOW = 8;
const MAX_STREAMS = 4;

interface CurioLike {
  kind: 'brazier' | 'spring' | null;
  x: number;
  z: number;
  islet: number;
  progress?: number;
  used?: boolean;
}

interface RuleLike extends TideRuleLike {
  pools?: readonly PoolView[];
  surges?: readonly SurgeView[];
  curio?: CurioLike;
}

interface TitanLike extends BossState {
  heat01?: number;
  door01?: number;
  drinkTarget?: { x: number; z: number; r: number; index: number } | null;
}

interface CreatureStateLike {
  heat: number;
  door: number;
}

// --- base geometry ---

function unitQuad(): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, -1, 1, 0, -1, 1, 0, 1, -1, 0, 1], 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
  geo.setIndex([0, 2, 1, 0, 3, 2]);
  return geo;
}

function verticalQuad(): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
  geo.setIndex([0, 1, 2, 0, 2, 3]);
  return geo;
}

// --- pool shader ---

const POOL_VERT = /* glsl */ `
attribute vec3 iPos;
attribute vec4 iDims;
attribute vec4 iAnim;
attribute vec4 iWave;
varying vec2 vLocal;
varying vec4 vDims;
varying vec4 vAnim;
varying vec4 vWave;
void main() {
  float span = 1.34;
  vLocal = position.xz * span;
  vec3 wp = iPos + vec3(position.x, 0.0, position.z) * iDims.x * span;
  vDims = iDims;
  vAnim = iAnim;
  vWave = iWave;
  gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
}
`;

const POOL_FRAG = /* glsl */ `
precision highp float;
uniform float uTime;
varying vec2 vLocal;
varying vec4 vDims;
varying vec4 vAnim;
varying vec4 vWave;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
vec2 hash22(vec2 p) {
  float n = hash21(p);
  return vec2(n, hash21(p + n * 17.13));
}
float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x), mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x), f.y);
}
float fbm(vec2 p) {
  return vnoise(p) * 0.56 + vnoise(p * 2.03 + 7.1) * 0.3 + vnoise(p * 4.1 + 2.7) * 0.14;
}
// x = nearest distance, y = edge distance (F2 - F1), z = cell hash
vec3 voronoi(vec2 p) {
  vec2 n = floor(p);
  vec2 f = fract(p);
  float d1 = 8.0;
  float d2 = 8.0;
  float ch = 0.0;
  for (int j = -1; j <= 1; j++) {
    for (int i = -1; i <= 1; i++) {
      vec2 g = vec2(float(i), float(j));
      vec2 o = hash22(n + g);
      vec2 r = g + o - f;
      float d = dot(r, r);
      if (d < d1) {
        d2 = d1;
        d1 = d;
        ch = hash21(n + g + 3.7);
      } else if (d < d2) {
        d2 = d;
      }
    }
  }
  d1 = sqrt(d1);
  d2 = sqrt(d2);
  return vec3(d1, d2 - d1, ch);
}

vec3 lavaColor(vec2 p, float seed, float cool, float rr) {
  float t = uTime;
  float rot = 0.12 * t * (0.3 + 0.16 * sin(seed));
  float cs = cos(rot);
  float sn = sin(rot);
  vec2 pr = vec2(p.x * cs - p.y * sn, p.x * sn + p.y * cs);
  vec2 drift = vec2(sin(t * 0.11 + seed * 2.1), cos(t * 0.09 + seed * 1.7)) * 0.055;

  vec2 fp = pr * 1.45 + drift;
  float warp = fbm(fp * 1.3 + vec2(t * 0.06, -t * 0.045) + seed);
  float band = fbm(fp * 2.1 + vec2(warp * 1.35, -warp * 0.9) + vec2(-t * 0.12, t * 0.07));
  vec3 deep = vec3(0.58, 0.05, 0.002);
  vec3 mid = vec3(1.0, 0.15, 0.005);
  vec3 hot = vec3(1.0, 0.4, 0.02);
  vec3 pale = vec3(1.0, 0.76, 0.14);
  float flowB = smoothstep(0.3, 0.62, band + warp * 0.28);
  float veins = smoothstep(0.56, 0.8, fbm(fp * 3.1 + vec2(0.0, -t * 0.18) + warp));
  vec3 col = mix(deep, mid, smoothstep(0.12, 0.55, warp + band * 0.32));
  col = mix(col, hot, flowB * 0.86);
  col = mix(col, pale, veins * 0.55);

  // dark crust plates drifting on the bright flow
  float plateMask = smoothstep(0.42, 0.56, fbm(pr * 1.05 + vec2(t * 0.035, -t * 0.025) + seed * 1.3));
  vec2 cp = pr * vec2(2.45, 2.65) + drift * 2.0 + vec2(0.0, t * 0.02);
  vec3 cv = voronoi(cp);
  float border = 1.0 - smoothstep(0.025, 0.085, cv.y);
  float plate = plateMask * (1.0 - border);
  vec3 crust = mix(vec3(0.012, 0.006, 0.011), vec3(0.038, 0.015, 0.02), cv.z);
  crust *= 0.8 + 0.32 * cv.z;
  crust += vec3(0.05, 0.016, 0.012) * smoothstep(0.78, 0.98, cv.z * 0.7 + cv.x * 0.4);
  crust += vec3(0.42, 0.11, 0.012) * (1.0 - smoothstep(0.0, 0.04, cv.y)) * 0.35;

  // cooling crust grows from the rim inwards; cool is stepped in thirds by the rule
  float coolEdge = 1.0 - clamp(cool, 0.0, 1.0);
  float cooled = smoothstep(coolEdge - 0.018, coolEdge + 0.018, rr);
  if (cool > 0.001) {
    vec2 ccp = pr * 2.75 + vec2(seed * 3.1, -seed * 1.7);
    vec3 gv = voronoi(ccp);
    float cedge = 1.0 - smoothstep(0.035, 0.115, gv.y);
    vec3 ccol = mix(vec3(0.01, 0.007, 0.013), vec3(0.034, 0.017, 0.022), gv.z);
    ccol *= 0.82 + 0.32 * gv.z;
    float seam = cedge * (0.58 + 0.24 * sin(t * 1.4 + gv.z * 6.28));
    vec3 crusted = mix(ccol, vec3(1.0, 0.2, 0.012), seam * 0.9);
    float frontEdge = smoothstep(0.075, 0.0, abs(rr - (coolEdge - 0.02)));
    crusted += vec3(1.0, 0.56, 0.08) * frontEdge * 0.9;
    col = mix(col, crusted, cooled);
    plate *= 1.0 - cooled;
  }
  col = mix(col, crust, clamp(plate, 0.0, 1.0) * 0.95);

  // soft bubbles rising in the flow
  vec2 bp = pr * 2.65 + seed * 3.7;
  vec2 bc = floor(bp);
  vec2 bf = fract(bp) - 0.5;
  float bh = hash21(bc + 3.1);
  vec2 boff = (hash22(bc + 9.2) - 0.5) * 0.34;
  float bphase = fract(t * 0.24 + bh * 3.7);
  float br = 0.07 + 0.11 * smoothstep(0.0, 0.72, bphase);
  float bd = length(bf - boff);
  float bubble = smoothstep(br, br * 0.5, bd) * smoothstep(0.9, 0.62, bphase) * step(0.52, bh);
  float bring = smoothstep(br * 0.35, br, bd) * smoothstep(br * 1.32, br, bd) * step(0.52, bh) * smoothstep(0.88, 0.58, bphase);
  col = mix(col, vec3(1.0, 0.62, 0.11), bubble * 0.5 * (1.0 - cooled) * (1.0 - plate));
  col += vec3(1.0, 0.72, 0.2) * bring * 0.28 * (1.0 - cooled);

  col *= 0.88 + 0.2 * smoothstep(1.0, 0.76, rr);
  return col;
}

vec3 glassColor(vec2 p, float seed, float left, float rr, float blinkStart) {
  float t = uTime;
  vec2 gp = p * 1.6 + vec2(seed * 5.3, seed * 2.1);
  vec3 gv = voronoi(gp);
  float edgeD = gv.y;
  float cid = gv.z;
  float h2 = fract(cid * 17.13 + seed * 3.7);
  vec3 facetCol = mix(vec3(0.34, 0.7, 0.86), vec3(0.68, 0.92, 1.0), cid);
  facetCol = mix(facetCol, vec3(0.9, 0.99, 1.0), smoothstep(0.5, 1.0, h2) * 0.5);
  float facetShade = 0.82 + 0.26 * smoothstep(0.2, 0.85, h2) + 0.08 * sin(atan(p.y, p.x) * 3.0 + cid * 6.0);
  vec3 col = facetCol * facetShade;

  // cracks of light along the facets
  float crack = 1.0 - smoothstep(0.018, 0.06, edgeD);
  col += vec3(0.78, 0.97, 1.0) * crack * 1.15;

  // pale cyan bevel near the rim
  float thickness = smoothstep(0.8, 0.96, rr) * (1.0 - smoothstep(0.96, 1.0, rr));
  col = mix(col, vec3(0.82, 0.98, 1.0), thickness * 0.42);
  col = mix(col, vec3(0.42, 0.86, 1.0), smoothstep(0.95, 1.0, rr) * 0.55);

  // shrinking ring that tracks left, blinking in the last two seconds
  float ringR = mix(0.16, 0.86, clamp(left, 0.0, 1.0));
  float ringD = abs(rr - ringR);
  float ring = 1.0 - smoothstep(0.0, 0.05, ringD);
  float ringSoft = exp(-ringD * ringD * 70.0) * 0.28;
  float blinkT = 1.0 - smoothstep(blinkStart * 0.78, blinkStart, left);
  float blink = mix(1.0, 0.42 + 0.58 * (0.5 + 0.5 * sin(t * 9.5 + seed * 6.0)), blinkT);
  col += vec3(0.85, 0.98, 1.0) * (ring * 1.05 + ringSoft) * blink * (0.76 + 0.24 * sin(t * 2.2 + seed));

  float sweep = pow(max(0.0, sin((p.x + p.y) * 2.0 + t * 0.25 + seed)), 8.0);
  col += vec3(0.62, 0.86, 0.95) * sweep * 0.12;
  return col;
}

vec3 emptyColor(vec2 p, float seed, float burstAge) {
  float t = uTime;
  vec3 v = voronoi(p * 2.4 + seed * 4.0);
  vec3 col = mix(vec3(0.012, 0.009, 0.016), vec3(0.036, 0.022, 0.032), v.z * 0.75);
  float crack = 1.0 - smoothstep(0.02, 0.07, v.y);
  float pulse = 0.5 + 0.5 * sin(t * 1.7 + v.z * 8.0 + seed * 4.0);
  col += vec3(1.0, 0.2, 0.018) * crack * (0.28 + 0.38 * pulse);
  vec2 ec = floor(p * 5.0 + seed * 2.0);
  float eh = hash21(ec + 2.7);
  vec2 ef = fract(p * 5.0 + seed * 2.0) - 0.5;
  float ember = smoothstep(0.11, 0.02, length(ef)) * step(0.7, eh) * (0.35 + 0.55 * (0.5 + 0.5 * sin(t * 2.1 + eh * 20.0)));
  col += vec3(1.0, 0.5, 0.08) * ember * 0.95;
  col += vec3(0.72, 0.92, 1.0) * burstAge * (1.0 - burstAge) * 0.35;
  return col;
}

void main() {
  float rr = length(vLocal);
  float aa = max(fwidth(rr) * 0.9, 0.002);
  float span = 1.34;
  float state = vDims.z;
  float seed = vDims.y;
  float cool = vDims.w;
  float left = vAnim.x;
  float waveAge = clamp(vAnim.z, 0.0, 1.0);
  float blinkStart = max(vAnim.w, 0.02);
  float burstAge = clamp(vWave.z, 0.0, 1.0);
  float fill = clamp(vWave.w, 0.0, 1.0);
  vec2 origin = vWave.xy;

  vec3 surf = vec3(0.0);
  float surfA = 0.0;
  float disc = 1.0 - smoothstep(1.0 - aa * 1.5, 1.0 + aa * 1.5, rr);
  if (disc > 0.002) {
    float lavaCool = state > 0.5 && state < 1.5 && waveAge < 0.999 ? 0.0 : cool;
    vec3 lava = lavaColor(vLocal, seed, lavaCool, rr);
    if (state < 0.5) {
      surf = lava;
      surfA = 1.0;
    } else if (state < 1.5) {
      if (waveAge >= 0.999) {
        surf = glassColor(vLocal, seed, left, rr, blinkStart);
        surfA = 0.86;
      } else {
        vec3 glass = glassColor(vLocal, seed, left, rr, blinkStart);
        float wr = waveAge * 2.45;
        float d = length(vLocal - origin);
        float converted = 1.0 - smoothstep(wr - 0.07, wr + 0.07, d);
        surf = mix(lava, glass, converted);
        float front = exp(-pow(abs((d - wr) * 6.5), 2.0)) * (1.0 - waveAge);
        surf += vec3(0.92, 1.0, 1.0) * front * 0.95;
        surfA = mix(1.0, 0.86, converted);
      }
    } else {
      vec3 empty = emptyColor(vLocal, seed, burstAge);
      if (fill <= 0.001) {
        surf = empty;
        surfA = 0.94;
      } else {
        float fr = fill * 1.12;
        float filled = 1.0 - smoothstep(fr - 0.07, fr + 0.07, rr);
        surf = mix(empty, lava, filled);
        float fillEdge = exp(-pow(abs((rr - fr) * 8.0), 2.0)) * (1.0 - smoothstep(0.92, 1.0, fill));
        surf += vec3(1.0, 0.76, 0.24) * fillEdge * 0.75;
        surfA = mix(0.94, 1.0, filled);
      }
    }
    surfA *= disc;
  }

  // dim warm / cool glow on the rim
  float haloA = 0.0;
  vec3 haloCol = vec3(0.0);
  if (rr > 0.94) {
    float halo = 1.0 - smoothstep(1.0, span, rr);
    float glow = pow(halo, 2.2) * 0.55 + smoothstep(span, 1.0, rr) * 0.12;
    if (state < 0.5) {
      float cooled = smoothstep(1.0 - cool - 0.02, 1.0 - cool + 0.02, rr);
      haloCol = mix(vec3(1.0, 0.24, 0.03), vec3(0.16, 0.08, 0.12), cooled * 0.78);
      glow *= 0.68 * (1.0 - cooled * 0.78);
    } else if (state < 1.5) {
      float blinkT = 1.0 - smoothstep(blinkStart * 0.78, blinkStart, left);
      float blink = mix(1.0, 0.45 + 0.55 * (0.5 + 0.5 * sin(uTime * 9.5 + seed * 6.0)), blinkT);
      haloCol = vec3(0.4, 0.82, 1.0);
      glow *= 0.58 * blink;
    } else {
      haloCol = vec3(0.6, 0.13, 0.03);
      glow *= 0.2;
    }
    haloA = clamp(glow, 0.0, 0.85) * smoothstep(span, span - 0.05, rr);
    haloCol *= 0.9 + 0.25 * sin(uTime * 1.3 + seed * 4.0);
  }

  float outA = surfA + haloA * (1.0 - surfA);
  if (outA < 0.006) discard;
  // approximate premultiplied compositing: halo sits under the surface
  vec3 prem = surf * surfA * disc + haloCol * haloA * (1.0 - surfA * disc);
  if (disc > 0.002) prem = surf * surfA + haloCol * haloA * (1.0 - surfA);
  vec3 outC = prem / max(outA, 1e-4);
  gl_FragColor = vec4(outC, clamp(outA, 0.0, 1.0));
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

// --- surge shader ---

const SURGE_VERT = /* glsl */ `
attribute vec4 iA;
attribute vec4 iB;
varying vec2 vUv;
varying vec4 vB;
void main() {
  float u = position.x * 0.5 + 0.5;
  float across = position.z;
  vec2 a = iA.xy;
  vec2 b = iA.zw;
  vec2 d = b - a;
  float len = length(d);
  vec2 dir = d / max(len, 0.001);
  vec2 perp = vec2(-dir.y, dir.x);
  float pad = 1.16;
  vec2 xz = mix(a, b, u) + perp * across * iB.x * 0.5 * pad;
  vUv = vec2(u, across);
  vB = iB;
  gl_Position = projectionMatrix * viewMatrix * vec4(xz.x, 0.092, xz.y, 1.0);
}
`;

const SURGE_FRAG = /* glsl */ `
precision highp float;
uniform float uTime;
varying vec2 vUv;
varying vec4 vB;
void main() {
  float u = vUv.x;
  float across = abs(vUv.y);
  float mode = vB.y;
  float t = vB.z;
  float seed = vB.w;
  vec3 col = vec3(0.0);
  float a = 0.0;
  if (mode < 0.5) {
    float p = clamp(t, 0.0, 1.0);
    float dEnd = min(u, 1.0 - u) * 2.0;
    float along = clamp((p - dEnd) / 0.42, 0.0, 1.0);
    float lit = along * along * (3.0 - 2.0 * along) * step(dEnd, p + 0.025);
    float front = exp(-pow(abs((dEnd - max(0.0, p - 0.03)) * 18.0), 2.0)) * step(0.02, p);
    float groove = 1.0 - smoothstep(0.58, 0.92, across);
    float side = 1.0 - smoothstep(0.32, 0.86, across);
    float core = pow(max(0.0, 1.0 - smoothstep(0.0, 0.46, across)), 1.6);
    float bands = 0.62 + 0.38 * sin((u * 21.0 - uTime * 6.5) + seed * 5.0);
    vec3 baseC = mix(vec3(0.008, 0.005, 0.008), vec3(0.04, 0.016, 0.014), groove);
    baseC += vec3(0.5, 0.09, 0.008) * groove * (1.0 - smoothstep(0.5, 0.74, across)) * 0.5;
    baseC += vec3(1.0, 0.3, 0.02) * lit * (0.42 + 0.85 * core) * bands * side;
    baseC += vec3(1.0, 0.68, 0.15) * front * (0.95 * core + 0.3) * side;
    col = baseC;
    a = groove * 0.18 * side + max(lit * (core * 0.96 + side * 0.36), front * (core * 0.98 + 0.24));
    a *= 1.0 - smoothstep(0.86, 1.0, across);
  } else {
    float tt = clamp(t, 0.0, 1.0);
    float head = clamp(tt / 0.42, 0.0, 1.0);
    float tail = clamp((tt - 0.68) / 0.32, 0.0, 1.0);
    float body = smoothstep(tail - 0.015, tail + 0.025, u) * (1.0 - smoothstep(head - 0.03, head + 0.005, u));
    float coreWidth = 1.0 - smoothstep(0.55, 0.9, across);
    float soft = 1.0 - smoothstep(0.35, 1.0, across);
    float flow = u * 11.0 - uTime * 3.2 + sin(across * 5.0 + u * 6.0 + seed * 4.0) * 0.35;
    float n = 0.5 + 0.5 * sin(flow) * sin(flow * 0.41 + 1.7);
    vec3 deep = vec3(0.5, 0.06, 0.004);
    vec3 mid = vec3(0.92, 0.16, 0.008);
    vec3 hot = vec3(1.0, 0.4, 0.025);
    vec3 pale = vec3(1.0, 0.74, 0.17);
    vec3 lava = mix(deep, mid, smoothstep(0.18, 0.52, n));
    lava = mix(lava, hot, smoothstep(0.42, 0.78, n) * 0.9);
    lava = mix(lava, pale, smoothstep(0.7, 0.96, n) * 0.7);
    float crust = smoothstep(0.7, 0.88, 0.5 + 0.5 * sin(u * 17.0 - uTime * 1.3 + across * 2.5 + seed * 5.0));
    crust = max(crust, smoothstep(0.78, 0.93, 0.5 + 0.5 * sin(u * 7.0 + uTime * 0.7 + seed * 2.0)));
    lava = mix(lava, vec3(0.035, 0.014, 0.02), crust * 0.78 * (0.55 + 0.45 * sin(across * 6.0 + u * 4.0 + seed)));
    float sideFade = 1.0 - smoothstep(0.56, 0.86, across);
    float headGlow = exp(-pow(abs((u - head) * 11.0), 2.0)) * step(head, 0.999);
    lava += vec3(1.0, 0.78, 0.22) * headGlow * 0.8;
    col = mix(vec3(0.85, 0.16, 0.01), col * 0.0 + lava, coreWidth) * sideFade;
    col += vec3(1.0, 0.28, 0.025) * exp(-pow(abs((across - 0.76) * 5.5), 2.0)) * 0.75;
    a = body * clamp(coreWidth * 0.98 + soft * 0.3, 0.0, 1.0) * (1.0 - smoothstep(0.86, 1.0, across));
  }
  if (a < 0.008) discard;
  gl_FragColor = vec4(col, clamp(a, 0.0, 0.96));
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

// --- glass shard shader ---

const SHARD_VERT = /* glsl */ `
attribute vec3 iPos;
attribute vec3 iAxis;
attribute vec4 iState;
varying vec3 vNormal;
varying vec3 vWorld;
varying vec4 vState;
vec3 rotAxis(vec3 v, vec3 axis, float a) {
  float c = cos(a);
  float s = sin(a);
  return v * c + cross(axis, v) * s + axis * dot(axis, v) * (1.0 - c);
}
void main() {
  vec3 p = rotAxis(position * iState.y, iAxis, iState.x) + iPos;
  vec3 n = rotAxis(normal, iAxis, iState.x);
  vNormal = n;
  vWorld = p;
  vState = iState;
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}
`;

const SHARD_FRAG = /* glsl */ `
precision highp float;
varying vec3 vNormal;
varying vec3 vWorld;
varying vec4 vState;
void main() {
  float alpha = clamp(vState.z, 0.0, 1.0);
  if (alpha < 0.01) discard;
  vec3 N = normalize(vNormal);
  vec3 V = normalize(cameraPosition - vWorld);
  vec3 L = normalize(vec3(-0.42, 0.78, 0.52));
  float ndl = max(dot(N, L), 0.0);
  float rim = pow(max(0.0, 1.0 - abs(dot(N, V))), 2.2);
  vec3 base = mix(vec3(0.52, 0.8, 0.9), vec3(0.93, 1.0, 1.0), smoothstep(0.2, 0.95, ndl));
  float facet = 0.78 + 0.35 * clamp(abs(N.y), 0.0, 1.0);
  vec3 col = base * facet * (0.84 + 0.38 * ndl);
  col += vec3(1.0, 0.99, 0.94) * (pow(ndl, 5.0) * 0.85 + rim * 0.6);
  gl_FragColor = vec4(col, alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

function buildShardGeometry(): THREE.BufferGeometry {
  const top: [number, number, number] = [0, 1.0, 0];
  const bottom: [number, number, number] = [0, -0.72, 0];
  const ring: [number, number, number][] = [
    [0.34, 0.02, 0.02],
    [0.02, 0.06, 0.22],
    [-0.33, 0.0, 0.03],
    [0.02, 0.04, -0.22],
  ];
  const pos: number[] = [];
  const tri = (a: [number, number, number], b: [number, number, number], c: [number, number, number]): void => {
    pos.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
  };
  for (let i = 0; i < 4; i++) {
    const a = ring[i]!;
    const b = ring[(i + 1) % 4]!;
    tri(a, b, top);
    tri(b, a, bottom);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.computeVertexNormals();
  return geo;
}

// --- drink line / lava stream shader ---

const STREAM_VERT = /* glsl */ `
attribute vec4 iA;
attribute vec4 iB;
varying vec2 vUv;
varying vec4 vB;
void main() {
  float u = position.x * 0.5 + 0.5;
  float across = position.z;
  vec2 a = iA.xy;
  vec2 b = iA.zw;
  vec2 d = b - a;
  float len = length(d);
  vec2 dir = d / max(len, 0.001);
  vec2 perp = vec2(-dir.y, dir.x);
  float pad = 1.25;
  vec2 xz = mix(a, b, u) + perp * across * iB.x * 0.5 * pad;
  vUv = vec2(u, across);
  vB = iB;
  gl_Position = projectionMatrix * viewMatrix * vec4(xz.x, 0.094, xz.y, 1.0);
}
`;

const STREAM_FRAG = /* glsl */ `
precision highp float;
uniform float uTime;
varying vec2 vUv;
varying vec4 vB;
void main() {
  float u = vUv.x;
  float across = abs(vUv.y);
  float mode = vB.y;
  float seed = vB.w;
  vec3 col;
  float a;
  if (mode < 0.5) {
    // clear amber drink line with chevrons pointing toward the pool (u -> 1)
    float edge = 1.0 - smoothstep(0.45, 0.86, across);
    float core = 1.0 - smoothstep(0.0, 0.22, across);
    float chev = fract(u * 5.0 - uTime * 1.35);
    float arrow = (1.0 - smoothstep(0.06, 0.16, abs(chev - 0.5))) * edge;
    float border = smoothstep(0.55, 0.8, across) * (1.0 - smoothstep(0.86, 1.0, across));
    col = vec3(0.95, 0.36, 0.05) * (0.42 + 0.4 * edge + 0.5 * arrow);
    col += vec3(1.0, 0.68, 0.16) * core * 0.35;
    a = (edge * 0.42 + border * 0.55 + arrow * 0.55) * vB.z;
    a *= smoothstep(1.0, 0.92, across);
  } else {
    // lava streaming from pool to Titan
    float coreWidth = 1.0 - smoothstep(0.5, 0.9, across);
    float soft = 1.0 - smoothstep(0.3, 1.0, across);
    float flow = u * 10.0 - uTime * 4.2 + sin(across * 5.0 + seed * 4.0) * 0.35;
    float n = 0.5 + 0.5 * sin(flow) * sin(flow * 0.41 + 1.6);
    vec3 lava = mix(vec3(0.9, 0.26, 0.02), vec3(1.0, 0.58, 0.08), smoothstep(0.18, 0.62, n));
    lava = mix(lava, vec3(1.0, 0.87, 0.4), smoothstep(0.62, 0.92, n) * 0.85);
    float crust = smoothstep(0.74, 0.9, 0.5 + 0.5 * sin(u * 15.0 - uTime * 2.1 + across * 3.0 + seed * 4.0));
    lava = mix(lava, vec3(0.2, 0.08, 0.1), crust * 0.4);
    float tip = exp(-pow(abs((u - 0.05) * 10.0), 2.0)) + exp(-pow(abs((u - 0.95) * 10.0), 2.0));
    lava += vec3(1.0, 0.94, 0.65) * tip * 0.5;
    col = mix(vec3(1.0, 0.32, 0.03), lava, coreWidth);
    col += vec3(1.0, 0.5, 0.1) * exp(-pow(abs((across - 0.8) * 5.0), 2.0)) * 0.5;
    a = clamp(coreWidth * 0.94 + soft * 0.22, 0.0, 0.96) * vB.z;
  }
  if (a < 0.008) discard;
  gl_FragColor = vec4(col, clamp(a, 0.0, 0.96));
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

// --- additive golden core / aura billboard ---

const CORE_VERT = /* glsl */ `
uniform vec3 uPos;
uniform float uSize;
varying vec2 vUv;
void main() {
  vUv = uv;
  vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
  vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
  vec3 wp = uPos + right * position.x * uSize * 0.5 + up * position.y * uSize * 0.5;
  gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
}
`;

const CORE_FRAG = /* glsl */ `
precision highp float;
uniform float uTime;
uniform vec3 uColor;
uniform float uAlpha;
uniform float uCore;
varying vec2 vUv;
void main() {
  vec2 p = (vUv - 0.5) * 2.0;
  float r = length(p);
  if (r > 1.0) discard;
  float core = exp(-r * r * 26.0) * (0.8 + 0.5 * uCore);
  float mid = exp(-r * r * 5.2) * 0.55;
  float sx = abs(p.x);
  float sy = abs(p.y);
  float rays = pow(max(0.0, 1.0 - sx), 5.0) * pow(max(0.0, 1.0 - sy), 1.7) + pow(max(0.0, 1.0 - sy), 5.0) * pow(max(0.0, 1.0 - sx), 1.7);
  float pulse = 0.86 + 0.14 * sin(uTime * 6.0);
  float a = (core * 0.95 + mid + rays * (0.28 + 0.35 * uCore)) * uAlpha * pulse;
  vec3 col = uColor * (0.85 + 0.7 * core) + vec3(1.0) * core * uCore * 1.4 * uAlpha;
  if (a < 0.006) discard;
  gl_FragColor = vec4(col, clamp(a, 0.0, 1.0));
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

// --- brazier flame billboard ---

const FLAME_VERT = /* glsl */ `
uniform vec3 uPos;
uniform vec2 uSize;
uniform float uTime;
uniform float uSeed;
varying vec2 vUv;
varying float vT;
void main() {
  vUv = uv;
  vT = uTime;
  vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
  vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
  vec3 wp = uPos + right * position.x * uSize.x * 0.5 + up * position.y * uSize.y * 0.5;
  gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
}
`;

const FLAME_FRAG = /* glsl */ `
precision highp float;
uniform float uTime;
uniform float uGold;
uniform float uIntensity;
varying vec2 vUv;
void main() {
  vec2 q = vec2((vUv.x - 0.5) * 2.0, vUv.y);
  float y = q.y;
  float sway = sin(y * 5.0 - uTime * 6.2) * 0.24 * y + sin(y * 11.0 - uTime * 9.0 + 1.7) * 0.08 * y;
  float w = mix(0.96, 0.16, pow(clamp(y, 0.0, 1.0), 0.78));
  float dx = abs(q.x - sway);
  float shape = 1.0 - smoothstep(w * 0.62, w, dx);
  shape *= smoothstep(0.0, 0.06, y) * (1.0 - smoothstep(0.62, 1.0, y));
  float tongues = 0.62 + 0.38 * sin(y * 12.0 - uTime * 8.0 + q.x * 4.0 + 0.7);
  shape *= smoothstep(0.05, 0.55, tongues + 0.38);
  float xr = clamp(1.0 - dx / max(w, 0.02), 0.0, 1.0);
  vec3 outer = mix(vec3(1.0, 0.3, 0.025), vec3(1.0, 0.54, 0.08), uGold);
  vec3 inner = mix(vec3(1.0, 0.66, 0.15), vec3(1.0, 0.86, 0.4), uGold);
  vec3 core = mix(vec3(1.0, 0.9, 0.52), vec3(1.0, 0.97, 0.76), uGold);
  vec3 col = mix(outer, inner, smoothstep(0.3, 0.82, xr) * (0.55 + 0.45 * (1.0 - y)));
  col = mix(col, core, smoothstep(0.74, 0.98, xr * (1.1 - y * 0.6)) * (1.0 - y * 0.45));
  float a = shape * uIntensity;
  if (a < 0.01) discard;
  gl_FragColor = vec4(col * 1.1, clamp(a, 0.0, 1.0));
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

// --- ground halo glow ---

const GLOW_VERT = /* glsl */ `
attribute vec3 iPos;
attribute vec3 iColor;
attribute vec4 iDims;
varying vec2 vLocal;
varying vec3 vColor;
varying vec4 vDims;
void main() {
  vLocal = position.xz;
  vColor = iColor;
  vDims = iDims;
  float r = iDims.x * 1.05;
  vec3 wp = iPos + vec3(position.x, 0.0, position.z) * r;
  gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
}
`;

const GLOW_FRAG = /* glsl */ `
precision highp float;
uniform float uTime;
varying vec2 vLocal;
varying vec3 vColor;
varying vec4 vDims;
void main() {
  float rr = length(vLocal);
  if (rr > 1.0) discard;
  float glow = exp(-rr * rr * 3.4) * (1.0 - smoothstep(0.78, 1.0, rr));
  float pulse = 0.84 + 0.16 * sin(uTime * 2.1 + vDims.z * 6.28);
  float a = glow * vDims.y * pulse;
  if (a < 0.006) discard;
  gl_FragColor = vec4(vColor * (0.95 + 0.25 * glow), clamp(a, 0.0, 0.9));
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

interface PoolTrack {
  state: number;
  seq: number;
  stateAge: number;
  waveAge: number;
  waveX: number;
  waveZ: number;
  burstAge: number;
  left: number;
  initialized: boolean;
}

function newPoolTrack(): PoolTrack {
  return {
    state: -1,
    seq: -1,
    stateAge: 10,
    waveAge: 1,
    waveX: 0,
    waveZ: 0,
    burstAge: 1,
    left: 1,
    initialized: false,
  };
}

function stateCode(s: PoolView['state']): number {
  return s === 'glass' ? 1 : s === 'empty' ? 2 : 0;
}

export function createEmberViews(deps: ViewDeps): StageViews {
  const { scene, world, quality } = deps;
  const high = quality === 'high';
  const root = new THREE.Group();
  root.name = 'ember_views';
  scene.add(root);

  const uTime = { value: 0 };
  const rng = mulberry32(0x0e11be7);

  // --- pools ---
  const poolMat = new THREE.ShaderMaterial({
    uniforms: { uTime },
    vertexShader: POOL_VERT,
    fragmentShader: POOL_FRAG,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    side: THREE.DoubleSide,
  });
  const poolBase = unitQuad();
  const pools = makeInstanced(
    poolBase,
    poolMat,
    [
      ['iPos', 3],
      ['iDims', 4],
      ['iAnim', 4],
      ['iWave', 4],
    ],
    MAX_POOLS
  );
  pools.mesh.renderOrder = 0;
  root.add(pools.mesh);
  const pPos = pools.attrs.iPos!.array as Float32Array;
  const pDims = pools.attrs.iDims!.array as Float32Array;
  const pAnim = pools.attrs.iAnim!.array as Float32Array;
  const pWave = pools.attrs.iWave!.array as Float32Array;
  const poolTracks: PoolTrack[] = [];
  for (let i = 0; i < MAX_POOLS; i++) poolTracks.push(newPoolTrack());

  const tide = createEmberTide();
  root.add(tide.mesh);

  // --- surges ---
  const surgeMat = new THREE.ShaderMaterial({
    uniforms: { uTime },
    vertexShader: SURGE_VERT,
    fragmentShader: SURGE_FRAG,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    side: THREE.DoubleSide,
  });
  const surgeBase = unitQuad();
  const surges = makeInstanced(
    surgeBase,
    surgeMat,
    [
      ['iA', 4],
      ['iB', 4],
    ],
    MAX_SURGES
  );
  surges.mesh.renderOrder = -1;
  root.add(surges.mesh);
  const sA = surges.attrs.iA!.array as Float32Array;
  const sB = surges.attrs.iB!.array as Float32Array;

  // --- rings (burst white ring, shockwaves) ---
  const rings = new EmberRingPool(14);
  root.add(rings.mesh);

  // --- glass shards ---
  const shardMat = new THREE.ShaderMaterial({
    uniforms: {},
    vertexShader: SHARD_VERT,
    fragmentShader: SHARD_FRAG,
    transparent: true,
    depthWrite: false,
    depthTest: true,
  });
  const shardGeoBase = buildShardGeometry();
  const shards = makeInstanced(
    shardGeoBase,
    shardMat,
    [
      ['iPos', 3],
      ['iAxis', 3],
      ['iState', 4],
    ],
    MAX_SHARDS
  );
  shards.mesh.renderOrder = 5;
  root.add(shards.mesh);
  const shPos = shards.attrs.iPos!.array as Float32Array;
  const shAxis = shards.attrs.iAxis!.array as Float32Array;
  const shState = shards.attrs.iState!.array as Float32Array;
  const shardPx = new Float32Array(MAX_SHARDS);
  const shardPy = new Float32Array(MAX_SHARDS);
  const shardPz = new Float32Array(MAX_SHARDS);
  const shardVx = new Float32Array(MAX_SHARDS);
  const shardVy = new Float32Array(MAX_SHARDS);
  const shardVz = new Float32Array(MAX_SHARDS);
  const shardAng = new Float32Array(MAX_SHARDS);
  const shardSpd = new Float32Array(MAX_SHARDS);
  const shardScale = new Float32Array(MAX_SHARDS);
  const shardLife = new Float32Array(MAX_SHARDS);
  const shardMaxLife = new Float32Array(MAX_SHARDS);
  const shardActive = new Uint8Array(MAX_SHARDS);
  let shardCursor = 0;

  // --- drink line / lava stream ---
  const streamMat = new THREE.ShaderMaterial({
    uniforms: { uTime },
    vertexShader: STREAM_VERT,
    fragmentShader: STREAM_FRAG,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    side: THREE.DoubleSide,
  });
  const streamBase = unitQuad();
  const streams = makeInstanced(
    streamBase,
    streamMat,
    [
      ['iA', 4],
      ['iB', 4],
    ],
    MAX_STREAMS
  );
  streams.mesh.renderOrder = 2;
  root.add(streams.mesh);
  const stA = streams.attrs.iA!.array as Float32Array;
  const stB = streams.attrs.iB!.array as Float32Array;

  // --- titan core glow ---
  const coreMat = new THREE.ShaderMaterial({
    uniforms: {
      uTime,
      uPos: { value: new THREE.Vector3() },
      uSize: { value: 2 },
      uColor: { value: new THREE.Color(1, 0.55, 0.18) },
      uAlpha: { value: 0 },
      uCore: { value: 0 },
    },
    vertexShader: CORE_VERT,
    fragmentShader: CORE_FRAG,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
  });
  const coreMesh = new THREE.Mesh(verticalQuad(), coreMat);
  coreMesh.frustumCulled = false;
  coreMesh.renderOrder = 6;
  coreMesh.visible = false;
  root.add(coreMesh);

  // --- brazier flame ---
  const flameMat = new THREE.ShaderMaterial({
    uniforms: {
      uTime,
      uPos: { value: new THREE.Vector3() },
      uSize: { value: new THREE.Vector2(1.1, 1.5) },
      uGold: { value: 0.3 },
      uIntensity: { value: 0 },
      uSeed: { value: 0 },
    },
    vertexShader: FLAME_VERT,
    fragmentShader: FLAME_FRAG,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    side: THREE.DoubleSide,
  });
  const flameMesh = new THREE.Mesh(verticalQuad(), flameMat);
  flameMesh.frustumCulled = false;
  flameMesh.renderOrder = 5;
  flameMesh.visible = false;
  root.add(flameMesh);

  // --- ground halos (curios, echo, freed titan) ---
  const glowMat = new THREE.ShaderMaterial({
    uniforms: { uTime },
    vertexShader: GLOW_VERT,
    fragmentShader: GLOW_FRAG,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
  });
  const glowBase = unitQuad();
  const glows = makeInstanced(
    glowBase,
    glowMat,
    [
      ['iPos', 3],
      ['iColor', 3],
      ['iDims', 4],
    ],
    MAX_GLOW
  );
  glows.mesh.renderOrder = 0;
  root.add(glows.mesh);
  const gPos = glows.attrs.iPos!.array as Float32Array;
  const gCol = glows.attrs.iColor!.array as Float32Array;
  const gDims = glows.attrs.iDims!.array as Float32Array;

  // --- puffs & motes ---
  const puffs = new EmberPuffField(high ? 160 : 80, 0x0e11be7f);
  root.add(puffs.mesh);
  const motes = new MoteField(high ? 160 : 64, 0x0e11be80);
  root.add(motes.mesh);

  let time = 0;
  let disposed = false;
  let titanRoot: THREE.Object3D | null = null;
  let titanState: CreatureStateLike | null = null;
  let prevDoor = 0;
  let prevFreed = false;
  let smokeAccum = 0;
  let drinkMoteAccum = 0;
  let titanSparkAccum = 0;
  let brazierMoteAccum = 0;
  let springPuffAccum = 0;
  let echoMoteAccum = 0;
  let freedAccum = 0;
  let glowCursor = 0;
  let freedFlameActive = false;
  let freedFlameX = 0;
  let freedFlameY = 0;
  let freedFlameZ = 0;

  const addGlow = (
    x: number,
    z: number,
    radius: number,
    r: number,
    g: number,
    b: number,
    alpha: number,
    seed: number
  ): void => {
    if (glowCursor >= MAX_GLOW) return;
    const o3 = glowCursor * 3;
    const o4 = glowCursor * 4;
    gPos[o3] = x;
    gPos[o3 + 1] = world.heightAt(x, z) + 0.09;
    gPos[o3 + 2] = z;
    gCol[o3] = r;
    gCol[o3 + 1] = g;
    gCol[o3 + 2] = b;
    gDims[o4] = radius;
    gDims[o4 + 1] = alpha;
    gDims[o4 + 2] = seed;
    gDims[o4 + 3] = 0;
    glowCursor++;
  };

  const resetTitanLookup = (): void => {
    titanRoot = null;
    titanState = null;
    prevDoor = 0;
    prevFreed = false;
  };

  const findTitanState = (): void => {
    if (titanRoot && titanRoot.parent) {
      if (titanState) return;
    }
    titanRoot = scene.getObjectByName('creature:emberTitan') ?? null;
    titanState = null;
    if (!titanRoot) return;
    titanRoot.traverse((obj) => {
      if (titanState) return;
      const st = (obj.userData as { creatureState?: CreatureStateLike }).creatureState;
      if (st) titanState = st;
    });
  };

  const spawnShard = (x: number, z: number, gy: number, angle: number, speed: number): void => {
    let idx = -1;
    for (let n = 0; n < MAX_SHARDS; n++) {
      const i = (shardCursor + n) % MAX_SHARDS;
      if (!shardActive[i]) {
        idx = i;
        shardCursor = (i + 1) % MAX_SHARDS;
        break;
      }
    }
    if (idx < 0) {
      idx = shardCursor;
      shardCursor = (shardCursor + 1) % MAX_SHARDS;
    }
    shardActive[idx] = 1;
    const r = Math.sqrt(rng()) * 1.5;
    const a = rng() * TAU;
    shardPx[idx] = x + Math.cos(a) * r;
    shardPz[idx] = z + Math.sin(a) * r;
    shardPy[idx] = 0.45 + rng() * 0.35;
    const out = 0.55 + rng() * 0.6;
    shardVx[idx] = Math.cos(angle) * speed * out + Math.cos(a) * (1.4 + rng() * 1.6);
    shardVz[idx] = Math.sin(angle) * speed * out + Math.sin(a) * (1.4 + rng() * 1.6);
    shardVy[idx] = 4.2 + rng() * 4.2;
    shardAng[idx] = rng() * TAU;
    shardSpd[idx] = (rng() - 0.5) * 16;
    shardScale[idx] = 0.4 + rng() * 0.38;
    shardLife[idx] = 0.72 + rng() * 0.36;
    shardMaxLife[idx] = shardLife[idx]!;
    const ax = rng() - 0.5;
    const ay = rng() - 0.5;
    const az = rng() - 0.5;
    const al = Math.hypot(ax, ay, az) || 1;
    shAxis[idx * 3] = ax / al;
    shAxis[idx * 3 + 1] = ay / al;
    shAxis[idx * 3 + 2] = az / al;
    void gy;
  };

  const spawnSteamRing = (x: number, z: number, gy: number, radius: number, count: number, speed: number): void => {
    if (!high) {
      for (let i = 0; i < Math.ceil(count * 0.45); i++) {
        const a = rng() * TAU;
        const r = radius * (0.25 + rng() * 0.7);
        puffs.spawn(
          x + Math.cos(a) * r,
          gy + 0.18,
          z + Math.sin(a) * r,
          Math.cos(a) * (0.6 + rng() * speed),
          0.8 + rng() * 1.5,
          Math.sin(a) * (0.6 + rng() * speed),
          0.7 + rng() * 0.6,
          0.45,
          1.5 + rng() * 0.6,
          0.86,
          0.93,
          0.96,
          0.28,
          1.1,
          0.35,
          0.2
        );
      }
      return;
    }
    for (let i = 0; i < count; i++) {
      const a = (i / count) * TAU + rng() * 0.5;
      const r = radius * (0.2 + rng() * 0.78);
      puffs.spawn(
        x + Math.cos(a) * r,
        gy + 0.16 + rng() * 0.15,
        z + Math.sin(a) * r,
        Math.cos(a) * (0.7 + rng() * speed),
        0.9 + rng() * 1.7,
        Math.sin(a) * (0.7 + rng() * speed),
        0.65 + rng() * 0.7,
        0.42,
        1.35 + rng() * 0.65,
        0.86,
        0.94,
        0.97,
        0.3,
        1.15,
        0.35,
        0.22
      );
    }
  };

  const spawnBurst = (pool: PoolView, gy: number, burstRadius: number): void => {
    // white ring exactly as wide as the burst radius
    rings.spawn(pool.x, gy + 0.1, pool.z, 0.45, burstRadius, 0.32, 0.42, 0xffffff, 0.96, true);
    rings.spawn(pool.x, gy + 0.097, pool.z, 0.2, pool.r * 1.02, 0.22, 0.3, 0xdffcff, 0.8, false);
    const count = high ? 20 : 12;
    for (let i = 0; i < count; i++) {
      const a = (i / count) * TAU + (rng() - 0.5) * 0.35;
      const speed = 3.4 + rng() * 5.6;
      spawnShard(pool.x, pool.z, gy, a, speed);
    }
    spawnSteamRing(pool.x, pool.z, gy, pool.r * 1.05, high ? 22 : 10, 2.4);
  };

  const resetTransient = (): void => {
    pools.geo.instanceCount = 0;
    pools.mesh.visible = false;
    surges.geo.instanceCount = 0;
    surges.mesh.visible = false;
    tide.hide();
    rings.clear();
    shards.geo.instanceCount = 0;
    shards.mesh.visible = false;
    shardActive.fill(0);
    streams.geo.instanceCount = 0;
    streams.mesh.visible = false;
    coreMesh.visible = false;
    coreMat.uniforms.uAlpha!.value = 0;
    flameMesh.visible = false;
    flameMat.uniforms.uIntensity!.value = 0;
    glows.geo.instanceCount = 0;
    glows.mesh.visible = false;
    puffs.clear();
    motes.clear();
    for (let i = 0; i < MAX_POOLS; i++) {
      const t = poolTracks[i]!;
      t.state = -1;
      t.seq = -1;
      t.stateAge = 10;
      t.waveAge = 1;
      t.waveX = 0;
      t.waveZ = 0;
      t.burstAge = 1;
      t.left = 1;
      t.initialized = false;
    }
    resetTitanLookup();
    smokeAccum = 0;
    drinkMoteAccum = 0;
    titanSparkAccum = 0;
    brazierMoteAccum = 0;
    springPuffAccum = 0;
    echoMoteAccum = 0;
    freedAccum = 0;
    freedFlameActive = false;
  };

  const syncPools = (game: Game, rule: RuleLike | null, dt: number): void => {
    const list = rule && Array.isArray(rule.pools) ? rule.pools : null;
    if (!list || list.length === 0) {
      pools.geo.instanceCount = 0;
      pools.mesh.visible = false;
      return;
    }
    const count = Math.min(MAX_POOLS, list.length);
    const boons = game.boons;
    const glassDur =
      boons && typeof boons.has === 'function' && boons.has('slowGlass')
        ? RULE_TUNING.glass.duration * RULE_TUNING.glass.slowGlassMul
        : RULE_TUNING.glass.duration;
    const blinkStart = 2 / glassDur;
    const burstRadius =
      boons && typeof boons.has === 'function' && boons.has('bigBang')
        ? RULE_TUNING.glass.bigBangRadius
        : RULE_TUNING.glass.burstRadius;
    const heroes = game.heroes ?? [];
    const enemies = game.enemies ?? [];

    for (let i = 0; i < count; i++) {
      const p = list[i]!;
      const tr = poolTracks[i]!;
      const code = stateCode(p.state);
      const gy = world.heightAt(p.x, p.z);
      const seq = Number.isFinite(p.seq) ? p.seq : 0;
      const clockDt = dt > 0 ? dt : 0.016;
      if (!tr.initialized) {
        tr.initialized = true;
        tr.state = code;
        tr.seq = seq;
        tr.stateAge = 0;
        tr.waveAge = code === 1 ? 1 : 0;
        tr.burstAge = 1;
        tr.left = clamp(p.left, 0, 1);
      } else if (code !== tr.state || seq !== tr.seq) {
        const prev = tr.state;
        if (code === 1 && prev !== 1) {
          // fast wave from the point of impact
          let ox: number;
          let oz: number;
          let bx = 0;
          let bz = 0;
          let bestD = Infinity;
          for (let k = 0; k < heroes.length; k++) {
            const h = heroes[k]!;
            if (h.down) continue;
            const d = Math.hypot(h.x - p.x, h.z - p.z);
            if (d < bestD) {
              bestD = d;
              bx = h.x;
              bz = h.z;
            }
          }
          for (let k = 0; k < enemies.length; k++) {
            const e = enemies[k]!;
            if (e.state === 'dead' || e.state === 'purified') continue;
            const d = Math.hypot(e.x - p.x, e.z - p.z);
            if (d < bestD) {
              bestD = d;
              bx = e.x;
              bz = e.z;
            }
          }
          if (Number.isFinite(bestD)) {
            const dx = bx - p.x;
            const dz = bz - p.z;
            const dl = Math.hypot(dx, dz);
            if (dl > 0.15) {
              ox = (dx / dl) * 0.9;
              oz = (dz / dl) * 0.9;
            } else {
              const a = rng() * TAU;
              ox = Math.cos(a) * 0.6;
              oz = Math.sin(a) * 0.6;
            }
          } else {
            ox = 0;
            oz = 0;
          }
          tr.waveX = ox;
          tr.waveZ = oz;
          tr.waveAge = 0;
          tr.stateAge = 0;
          tr.burstAge = 1;
          spawnSteamRing(p.x + ox * p.r, p.z + oz * p.r, gy, p.r * 0.55, high ? 10 : 6, 1.5);
        } else if (code === 2 && prev !== 2) {
          tr.burstAge = 0;
          tr.stateAge = 0;
          tr.waveAge = 1;
          spawnBurst(p, gy, burstRadius);
        } else {
          tr.stateAge = 0;
          if (code === 0) {
            tr.burstAge = 1;
            tr.waveAge = 1;
          }
        }
        tr.state = code;
        tr.seq = seq;
      }

      tr.stateAge += clockDt;
      if (code === 1) {
        const wa = tr.waveAge + clockDt / 0.26;
        tr.waveAge = Math.min(1, wa);
        if (tr.waveAge < 1) {
          // steam chasing the wave front
          const fr = tr.waveAge * 2.45 * p.r;
          const n = high ? 3 : 2;
          for (let k = 0; k < n; k++) {
            const a = rng() * TAU;
            const px = p.x + tr.waveX * p.r + Math.cos(a) * fr * 0.75;
            const pz = p.z + tr.waveZ * p.r + Math.sin(a) * fr * 0.75;
            if (Math.hypot(px - p.x, pz - p.z) > p.r * 1.05) continue;
            puffs.spawn(
              px,
              gy + 0.15,
              pz,
              (rng() - 0.5) * 0.7,
              0.8 + rng() * 1.0,
              (rng() - 0.5) * 0.7,
              0.5 + rng() * 0.4,
              0.32,
              0.95 + rng() * 0.4,
              0.86,
              0.94,
              0.97,
              0.24,
              1.0,
              0.3,
              0.18
            );
          }
        }
      } else {
        tr.waveAge = 1;
      }
      if (code === 2) {
        tr.burstAge = Math.min(1, tr.burstAge + clockDt / 0.5);
      } else {
        tr.burstAge = 1;
      }
      const left = clamp(p.left, 0, 1);
      tr.left = left;
      const c = clamp(p.cool, 0, 1);
      const o3 = i * 3;
      const o4 = i * 4;
      pPos[o3] = p.x;
      pPos[o3 + 1] = gy + 0.09;
      pPos[o3 + 2] = p.z;
      pDims[o4] = p.r;
      pDims[o4 + 1] = (i * 1.913 + p.r * 0.37) % 10;
      pDims[o4 + 2] = code;
      pDims[o4 + 3] = c;
      pAnim[o4] = left;
      pAnim[o4 + 1] = tr.stateAge;
      pAnim[o4 + 2] = tr.waveAge;
      pAnim[o4 + 3] = blinkStart;
      pWave[o4] = tr.waveX;
      pWave[o4 + 1] = tr.waveZ;
      pWave[o4 + 2] = tr.burstAge;
      pWave[o4 + 3] = code === 2 ? clamp((tr.stateAge - 2.3) / 1.5, 0, 1) : 0;
    }
    pools.geo.instanceCount = count;
    pools.mesh.visible = count > 0;
    if (count > 0) {
      pools.attrs.iPos!.needsUpdate = true;
      pools.attrs.iDims!.needsUpdate = true;
      pools.attrs.iAnim!.needsUpdate = true;
      pools.attrs.iWave!.needsUpdate = true;
    }
  };

  const syncSurges = (rule: RuleLike | null): void => {
    const list = rule && Array.isArray(rule.surges) ? rule.surges : null;
    if (!list || list.length === 0) {
      surges.geo.instanceCount = 0;
      surges.mesh.visible = false;
      return;
    }
    const warnTime = RULE_TUNING.surge.warnTime;
    const flowTime = RULE_TUNING.surge.flowTime;
    let count = 0;
    for (let i = 0; i < list.length && count < MAX_SURGES; i++) {
      const s = list[i]!;
      if (s.state === 'idle') continue;
      const o4 = count * 4;
      sA[o4] = s.ax;
      sA[o4 + 1] = s.az;
      sA[o4 + 2] = s.bx;
      sA[o4 + 3] = s.bz;
      sB[o4] = s.w;
      sB[o4 + 1] = s.state === 'flow' ? 1 : 0;
      sB[o4 + 2] = clamp(s.state === 'flow' ? s.t / flowTime : s.t / warnTime, 0, 1);
      sB[o4 + 3] = (i * 1.71 + s.ax * 0.13 + s.bz * 0.17) % 7;
      count++;
    }
    surges.geo.instanceCount = count;
    surges.mesh.visible = count > 0;
    if (count > 0) {
      surges.attrs.iA!.needsUpdate = true;
      surges.attrs.iB!.needsUpdate = true;
    }
  };

  const syncShards = (dt: number): void => {
    let count = 0;
    for (let i = 0; i < MAX_SHARDS; i++) {
      if (!shardActive[i]) continue;
      const left = shardLife[i]! - dt;
      if (left <= 0) {
        shardActive[i] = 0;
        continue;
      }
      shardLife[i] = left;
      shardVy[i] = shardVy[i]! - 15.5 * dt;
      shardPx[i] = shardPx[i]! + shardVx[i]! * dt;
      shardPz[i] = shardPz[i]! + shardVz[i]! * dt;
      let py = shardPy[i]! + shardVy[i]! * dt;
      if (py < 0.1 && shardVy[i]! < 0) {
        py = 0.1;
        shardVy[i] = -shardVy[i]! * 0.32;
        shardVx[i] = shardVx[i]! * 0.55;
        shardVz[i] = shardVz[i]! * 0.55;
        shardSpd[i] = shardSpd[i]! * 0.5;
      }
      shardPy[i] = py;
      shardAng[i] = shardAng[i]! + shardSpd[i]! * dt;
      const t = 1 - left / shardMaxLife[i]!;
      const alpha = t > 0.72 ? Math.max(0, 1 - (t - 0.72) / 0.28) : 1;
      const o3 = count * 3;
      const o4 = count * 4;
      shPos[o3] = shardPx[i]!;
      shPos[o3 + 1] = world.heightAt(shardPx[i]!, shardPz[i]!) + py;
      shPos[o3 + 2] = shardPz[i]!;
      shAxis[o3] = shAxis[i * 3]!;
      shAxis[o3 + 1] = shAxis[i * 3 + 1]!;
      shAxis[o3 + 2] = shAxis[i * 3 + 2]!;
      shState[o4] = shardAng[i]!;
      shState[o4 + 1] = shardScale[i]! * (0.72 + 0.28 * (1 - t * t));
      shState[o4 + 2] = alpha;
      shState[o4 + 3] = i * 1.31;
      count++;
    }
    shards.geo.instanceCount = count;
    shards.mesh.visible = count > 0;
    if (count > 0) {
      shards.attrs.iPos!.needsUpdate = true;
      shards.attrs.iAxis!.needsUpdate = true;
      shards.attrs.iState!.needsUpdate = true;
    }
  };

  const syncTitan = (game: Game, rule: RuleLike | null, dt: number): void => {
    const boss = game.boss as TitanLike | null;
    const active = !!boss && boss.wild === 'emberTitan' && boss.state !== 'dead';
    let streamCount = 0;
    coreMesh.visible = false;
    coreMat.uniforms.uAlpha!.value = 0;
    freedFlameActive = false;

    if (active && boss) {
      const freed = boss.state === 'purified';
      const gy = world.heightAt(boss.x, boss.z);
      const scale = titanRoot && titanRoot.parent ? titanRoot.scale.y : 1.25;
      const yaw = Number.isFinite(boss.yaw) ? boss.yaw : 0;
      const sy = Math.sin(yaw);
      const cy = Math.cos(yaw);
      const bx = boss.x;
      const bz = boss.z;
      const fx = bx + sy * 1.03 * scale;
      const fy = gy + 2.28 * scale;
      const fz = bz + cy * 1.03 * scale;

      const heat = freed ? 0 : clamp(Number.isFinite(boss.heat01) ? boss.heat01! : 0, 0, 1);
      const doorRaw = freed ? 0 : clamp(Number.isFinite(boss.door01) ? boss.door01! : 0, 0, 1);
      findTitanState();
      if (titanState) {
        titanState.heat = heat;
        titanState.door = doorRaw;
      }

      // sparks when the door springs open or while stunned/denied
      const stunned = boss.state === 'stunned';
      const opened = doorRaw > 0.35 || stunned;
      if (opened && prevDoor <= 0.35) {
        for (let i = 0; i < (high ? 26 : 14); i++) {
          const a = rng() * TAU;
          const sp = 1.8 + rng() * 4.2;
          motes.spawn(
            fx,
            fy,
            fz,
            Math.cos(a) * sp,
            1.2 + rng() * 3.6,
            Math.sin(a) * sp,
            0.5 + rng() * 0.6,
            0.12 + rng() * 0.12,
            1.0,
            0.96,
            0.84,
            -4.5,
            0.9,
            0.3
          );
        }
      }
      prevDoor = doorRaw;

      // furnace core glow
      let coreAlpha: number;
      let coreSize: number;
      let coreR: number;
      let coreG: number;
      let coreB: number;
      let coreWhite: number;
      if (freed) {
        coreAlpha = 0.8;
        coreSize = 2.3;
        coreR = 1.0;
        coreG = 0.74;
        coreB = 0.3;
        coreWhite = 0.28;
      } else if (stunned) {
        coreAlpha = 0.94;
        coreSize = 2.05;
        coreR = 1;
        coreG = 0.93;
        coreB = 0.78;
        coreWhite = 0.92;
      } else {
        const w = clamp(heat * 0.52 + doorRaw, 0, 1);
        coreAlpha = 0.14 + 0.52 * w;
        coreSize = 1.25 + 0.9 * w;
        coreR = 1;
        coreG = 0.38 + 0.5 * w;
        coreB = 0.08 + 0.66 * w;
        coreWhite = w * 0.78;
      }
      const pulse = 1 + 0.05 * Math.sin(time * 5.2);
      (coreMat.uniforms.uPos!.value as THREE.Vector3).set(fx, fy, fz);
      coreMat.uniforms.uSize!.value = coreSize * pulse;
      (coreMat.uniforms.uColor!.value as THREE.Color).setRGB(coreR, coreG, coreB);
      coreMat.uniforms.uAlpha!.value = coreAlpha;
      coreMat.uniforms.uCore!.value = coreWhite;
      coreMesh.visible = coreAlpha > 0.02;

      if (freed) {
        const crownZ = 0.36 * scale;
        freedFlameX = bx + crownZ * sy;
        freedFlameY = gy + 4.05 * scale;
        freedFlameZ = bz + crownZ * cy;
        freedFlameActive = true;
        addGlow(bx, bz, 5.2, 1.0, 0.72, 0.3, 0.46, 2.2);
        if (!prevFreed) {
          for (let i = 0; i < (high ? 48 : 24); i++) {
            const a = rng() * TAU;
            const r = rng() * 3.2;
            motes.spawn(
              bx + Math.cos(a) * r,
              gy + 0.4 + rng() * 3.4,
              bz + Math.sin(a) * r,
              Math.cos(a) * 0.35,
              0.6 + rng() * 1.6,
              Math.sin(a) * 0.35,
              1.1 + rng() * 1.1,
              0.12 + rng() * 0.14,
              1.0,
              0.86,
              0.42,
              1.2,
              0.4,
              0.3
            );
          }
          rings.spawn(bx, gy + 0.1, bz, 0.6, 6.8, 0.55, 1.1, 0xffe08a, 0.9, false);
        }
        freedAccum += dt;
        while (freedAccum > 0.055) {
          freedAccum -= 0.055;
          const a = rng() * TAU;
          const r = 0.4 + rng() * 2.1;
          motes.spawn(
            bx + Math.cos(a) * r,
            gy + 0.5 + rng() * 3.1,
            bz + Math.sin(a) * r,
            Math.cos(a) * 0.15,
            0.35 + rng() * 0.8,
            Math.sin(a) * 0.15,
            1.2 + rng() * 0.9,
            0.11 + rng() * 0.12,
            1.0,
            0.86,
            0.46,
            0.2,
            0.4,
            0.2
          );
        }
        // soft gold steam/smoke
        smokeAccum += dt;
        while (smokeAccum > 0.13) {
          smokeAccum -= 0.13;
          const lx = (rng() < 0.5 ? 1 : -1) * 1.04 * scale;
          const wx = bx + lx * cy + -0.5 * scale * sy;
          const wz = bz - lx * sy + -0.5 * scale * cy;
          puffs.spawn(
            wx,
            gy + 4.7 * scale,
            wz,
            (rng() - 0.5) * 0.35,
            0.75 + rng() * 0.6,
            (rng() - 0.5) * 0.35,
            1.6 + rng() * 0.8,
            0.4,
            1.6 + rng() * 0.7,
            1.0,
            0.84,
            0.52,
            0.32,
            0.5,
            0.25,
            0.28
          );
        }
      } else {
        prevFreed = false;
        // smoke from the twin chimneys
        smokeAccum += dt;
        const smokeGap = high ? 0.05 : 0.095;
        while (smokeAccum > smokeGap) {
          smokeAccum -= smokeGap;
          const side = rng() < 0.5 ? 1 : -1;
          const lx = 1.04 * scale * side;
          const lz = -0.5 * scale;
          const wx = bx + lx * cy + lz * sy;
          const wz = bz - lx * sy + lz * cy;
          puffs.spawn(
            wx,
            gy + 4.62 * scale + rng() * 0.16,
            wz,
            (rng() - 0.5) * 0.45 + sy * 0.24,
            0.72 + rng() * 0.68,
            (rng() - 0.5) * 0.45 + cy * 0.24,
            1.9 + rng() * 1.0,
            0.5,
            2.4 + rng() * 0.9,
            0.36,
            0.3,
            0.32,
            0.62,
            0.6,
            0.22,
            0.48
          );
        }
        // white-hot steam from chimney embers when heat is high
        if (heat > 0.55) {
          titanSparkAccum += dt;
          while (titanSparkAccum > 0.06) {
            titanSparkAccum -= 0.06;
            const side = rng() < 0.5 ? 1 : -1;
            const lx = 1.04 * scale * side;
            const lz = -0.5 * scale;
            const wx = bx + lx * cy + lz * sy;
            const wz = bz - lx * sy + lz * cy;
            motes.spawn(
              wx,
              gy + 4.7 * scale,
              wz,
              (rng() - 0.5) * 0.7,
              1.1 + rng() * 1.7,
              (rng() - 0.5) * 0.7,
              0.4 + rng() * 0.45,
              0.1 + rng() * 0.1,
              1.0,
              0.9,
              0.62,
              1.2,
              0.4,
              0.3
            );
          }
        } else {
          titanSparkAccum = 0;
        }
      }

      // drink line / lava stream
      const target = boss.drinkTarget;
      if (target && !freed) {
        const drinking = boss.attackKind === 'drink' || (boss.state as string) === 'storm';
        const dx = target.x - bx;
        const dz = target.z - bz;
        const dl = Math.hypot(dx, dz) || 1;
        const ux = dx / dl;
        const uz = dz / dl;
        // start at the pool rim facing the Titan
        const ax = target.x - ux * (target.r * 0.38);
        const az = target.z - uz * (target.r * 0.38);
        // end just in front of the Titan's belly
        const reach = Math.max(1.2, boss.radius * 0.6);
        const bx2 = bx + ux * reach;
        const bz2 = bz + uz * reach;
        if (streamCount < MAX_STREAMS) {
          const o4 = streamCount * 4;
          stA[o4] = ax;
          stA[o4 + 1] = az;
          stA[o4 + 2] = bx2;
          stA[o4 + 3] = bz2;
          stB[o4] = drinking ? 1.5 : 0.85;
          stB[o4 + 1] = drinking ? 1 : 0;
          stB[o4 + 2] = drinking ? 1 : 0.9;
          stB[o4 + 3] = (bx + bz) * 0.13;
          streamCount++;
        }
        if (drinking) {
          const tipX = bx + ux * (reach * 0.2);
          const tipZ = bz + uz * (reach * 0.2);
          drinkMoteAccum += dt;
          const gap = high ? 0.022 : 0.045;
          while (drinkMoteAccum > gap) {
            drinkMoteAccum -= gap;
            const t0 = rng() * 0.75;
            const sx = ax + (bx2 - ax) * t0 + (rng() - 0.5) * 0.5;
            const sz = az + (bz2 - az) * t0 + (rng() - 0.5) * 0.5;
            motes.spawn(
              sx,
              gy + 0.15 + rng() * 0.3,
              sz,
              (tipX - sx) * 1.25 + (rng() - 0.5) * 0.4,
              0.55 + rng() * 0.75,
              (tipZ - sz) * 1.25 + (rng() - 0.5) * 0.4,
              0.32 + rng() * 0.2,
              0.14 + rng() * 0.1,
              1.0,
              0.56,
              0.1,
              0.45,
              0.15,
              0.25
            );
          }
        } else {
          drinkMoteAccum = 0;
        }
      } else {
        drinkMoteAccum = 0;
      }
      prevFreed = freed;
    } else {
      prevDoor = 0;
      prevFreed = false;
      coreMesh.visible = false;
      coreMat.uniforms.uAlpha!.value = 0;
    }

    streams.geo.instanceCount = streamCount;
    streams.mesh.visible = streamCount > 0;
    if (streamCount > 0) {
      streams.attrs.iA!.needsUpdate = true;
      streams.attrs.iB!.needsUpdate = true;
    }
  };

  const syncCuriosAndEcho = (game: Game, rule: RuleLike | null, dt: number): void => {
    const curio = rule?.curio ?? null;
    const freedFlame = freedFlameActive;
    let flameOn = false;
    if (curio && curio.kind !== null) {
      const gy = world.heightAt(curio.x, curio.z);
      const prog = clamp(Number.isFinite(curio.progress) ? curio.progress! : 0, 0, 1);
      const used = !!curio.used;
      if (curio.kind === 'brazier') {
        const intensity = used ? 1 : 0.1 + prog * 0.86;
        const gold = used ? 1 : 0.15 + prog * 0.55;
        flameOn = true;
        flameMesh.visible = true;
        const fSizeX = 1.65 + 0.45 * intensity;
        const fSizeY = 1.5 + 1.0 * intensity;
        (flameMat.uniforms.uPos!.value as THREE.Vector3).set(curio.x, gy + 1.06 + fSizeY * 0.4, curio.z);
        (flameMat.uniforms.uSize!.value as THREE.Vector2).set(fSizeX, fSizeY);
        flameMat.uniforms.uGold!.value = gold;
        flameMat.uniforms.uIntensity!.value = 0.32 + 0.68 * intensity;
        flameMat.uniforms.uSeed!.value = 1.7;
        addGlow(
          curio.x,
          curio.z,
          1.5 + 1.3 * intensity,
          1.0,
          0.5 + 0.24 * gold,
          0.12 + 0.2 * gold,
          0.12 + 0.36 * intensity,
          1.1
        );
        brazierMoteAccum += dt * (0.3 + intensity * 2.0);
        while (brazierMoteAccum > 0.045) {
          brazierMoteAccum -= 0.045;
          const a = rng() * TAU;
          const r = 0.06 + rng() * 0.24;
          motes.spawn(
            curio.x + Math.cos(a) * r,
            gy + 1.1 + rng() * 0.25,
            curio.z + Math.sin(a) * r,
            (rng() - 0.5) * 0.4,
            0.8 + rng() * 1.2,
            (rng() - 0.5) * 0.4,
            0.6 + rng() * 0.6,
            0.1 + rng() * 0.08,
            1.0,
            0.66 + 0.22 * gold,
            0.18 + 0.32 * gold,
            0.6,
            0.35,
            0.3
          );
        }
        if (intensity > 0.35 && rng() < dt * (3 + 3 * intensity)) {
          puffs.spawn(
            curio.x + (rng() - 0.5) * 0.3,
            gy + 1.55,
            curio.z + (rng() - 0.5) * 0.3,
            (rng() - 0.5) * 0.2,
            0.5 + rng() * 0.35,
            (rng() - 0.5) * 0.2,
            1.2 + rng() * 0.6,
            0.32,
            1.15 + rng() * 0.4,
            0.8,
            0.66 + 0.18 * gold,
            0.5 + 0.28 * gold,
            0.2 + 0.08 * gold,
            0.5,
            0.22,
            0.28
          );
        }
      } else if (curio.kind === 'spring') {
        addGlow(curio.x, curio.z, 2.05, 0.22, 0.9, 0.86, used ? 0.3 : 0.2 + prog * 0.12, 4.1);
        springPuffAccum += dt;
        const gap = used ? 0.2 : 0.14;
        while (springPuffAccum > gap) {
          springPuffAccum -= gap;
          const a = rng() * TAU;
          const r = 0.3 + rng() * 0.8;
          puffs.spawn(
            curio.x + Math.cos(a) * r,
            gy + 0.18 + rng() * 0.1,
            curio.z + Math.sin(a) * r,
            Math.cos(a) * 0.12 + (rng() - 0.5) * 0.2,
            0.5 + rng() * 0.5,
            Math.sin(a) * 0.12 + (rng() - 0.5) * 0.2,
            1.0 + rng() * 0.7,
            0.26,
            0.95 + rng() * 0.45,
            0.86,
            0.98,
            0.96,
            0.2 + prog * 0.08,
            0.7,
            0.24,
            0.24
          );
        }
        if (rng() < dt * (used ? 7 : 4)) {
          const a = rng() * TAU;
          const r = rng() * 0.86;
          motes.spawn(
            curio.x + Math.cos(a) * r,
            gy + 0.12,
            curio.z + Math.sin(a) * r,
            (rng() - 0.5) * 0.18,
            0.35 + rng() * 0.5,
            (rng() - 0.5) * 0.18,
            1.1 + rng() * 0.7,
            0.1 + rng() * 0.09,
            0.45,
            0.96,
            0.9,
            0.05,
            0.25,
            0.35
          );
        }
      }
    }
    if (!flameOn && freedFlame) {
      flameOn = true;
      flameMesh.visible = true;
      (flameMat.uniforms.uPos!.value as THREE.Vector3).set(freedFlameX, freedFlameY + 1.85 * 0.38, freedFlameZ);
      (flameMat.uniforms.uSize!.value as THREE.Vector2).set(1.65, 2.05);
      flameMat.uniforms.uGold!.value = 1;
      flameMat.uniforms.uIntensity!.value = 0.82;
      flameMat.uniforms.uSeed!.value = 2.3;
      if (rng() < dt * 18) {
        motes.spawn(
          freedFlameX + (rng() - 0.5) * 0.5,
          freedFlameY + 0.5 + rng() * 0.7,
          freedFlameZ + (rng() - 0.5) * 0.5,
          (rng() - 0.5) * 0.25,
          0.5 + rng() * 0.8,
          (rng() - 0.5) * 0.25,
          0.9 + rng() * 0.6,
          0.1 + rng() * 0.08,
          1.0,
          0.84,
          0.42,
          0.1,
          0.3,
          0.3
        );
      }
    }
    if (!flameOn) {
      flameMesh.visible = false;
      flameMat.uniforms.uIntensity!.value = 0;
      brazierMoteAccum = 0;
    }

    // echo slab: a warm glow and motes when the hero stands near it
    const heroes = game.heroes ?? [];
    const activeIndex = Number.isFinite(game.activeIndex) ? game.activeIndex : 0;
    const hero = (heroes[activeIndex] ?? heroes[0] ?? null) as HeroState | null;
    if (game.islet === 0 && hero) {
      const d = Math.hypot(hero.x - EMBER_ECHO.x, hero.z - EMBER_ECHO.z);
      const near = 1 - smoothstep(2.2, 3.5, d);
      if (near > 0.01) {
        addGlow(EMBER_ECHO.x, EMBER_ECHO.z, 2.3, 1.0, 0.78, 0.42, near * 0.34, 7.3);
        echoMoteAccum += dt * near * 6.0;
        while (echoMoteAccum > 0.18) {
          echoMoteAccum -= 0.18;
          const nx = Math.cos(EMBER_ECHO.angle);
          const nz = Math.sin(EMBER_ECHO.angle);
          const tx = -nz;
          const tz = nx;
          const along = (rng() - 0.5) * 1.6;
          const off = 0.24 + rng() * 0.35;
          motes.spawn(
            EMBER_ECHO.x + tx * along + nx * off,
            world.heightAt(EMBER_ECHO.x, EMBER_ECHO.z) + 0.5 + rng() * 0.5,
            EMBER_ECHO.z + tz * along + nz * off,
            0,
            0.25 + rng() * 0.3,
            0,
            0.9 + rng() * 0.6,
            0.09 + rng() * 0.07,
            1.0,
            0.82,
            0.48,
            0,
            0.2,
            0.3
          );
        }
      }
    } else {
      echoMoteAccum = 0;
    }
  };

  /** Cool light on everything that stays dry, from the warning until the lava is gone. */
  const syncRefuges = (rule: RuleLike | null): void => {
    const t = rule?.tide;
    if (!t || t.state === 'low' || t.state === 'ebb') return;
    const a = 0.3 + 0.12 * Math.sin(time * 5);
    const spots = [...(EMBER_STONES[t.islet] ?? [])];
    for (const p of rule?.pools ?? []) if (p.islet === t.islet && p.state === 'glass') spots.push(p);
    for (const s of spots) addGlow(s.x, s.z, s.r * 1.25, 0.45, 0.95, 1, a, s.x);
  };

  const flushGlows = (): void => {
    glows.geo.instanceCount = glowCursor;
    glows.mesh.visible = glowCursor > 0;
    if (glowCursor > 0) {
      glows.attrs.iPos!.needsUpdate = true;
      glows.attrs.iColor!.needsUpdate = true;
      glows.attrs.iDims!.needsUpdate = true;
    }
  };

  const views: StageViews = {
    sync(game: Game, realDt: number, _timeNow: number): void {
      if (disposed) return;
      const dt = clamp(Number.isFinite(realDt) ? realDt : 0, 0, 0.1);
      time += dt;
      uTime.value = time;
      root.visible = true;
      const ruleRaw = (game.rule ?? null) as unknown;
      const rule =
        ruleRaw && typeof ruleRaw === 'object' && Array.isArray((ruleRaw as RuleLike).pools)
          ? (ruleRaw as RuleLike)
          : null;
      glowCursor = 0;
      syncPools(game, rule, dt);
      tide.sync(game, rule, time);
      syncSurges(rule);
      syncShards(dt);
      syncTitan(game, rule, dt);
      syncCuriosAndEcho(game, rule, dt);
      syncRefuges(rule);
      flushGlows();
      rings.update(dt, time);
      puffs.update(dt, time);
      motes.update(dt, time);
    },

    clear(): void {
      if (disposed) return;
      root.visible = false;
      resetTransient();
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
