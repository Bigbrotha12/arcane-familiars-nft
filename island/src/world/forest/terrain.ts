import * as THREE from 'three';
import { GROUND_ORDER } from '../drawOrder.ts';
import { smoothstep, valueNoise2 } from '../noise.ts';
import type { SurfaceField } from '../surfaces.ts';
import { getGradientMap } from '../toon.ts';
import type { ForestIsletDef } from './layout.ts';
import {
  FOREST_ECHO,
  FOREST_LANDMARK_COLLIDERS,
  FOREST_LANDMARKS,
  FOREST_ROCKS,
  PATH_WIDTH,
  boundaryRadius,
  pathSegmentsFor,
} from './layout.ts';
import { SURFACE, Sculpt } from './sculpt.ts';
import { createForestMaterial } from './toon.ts';
import { forestNoiseGLSL, forestStateGLSL, glslHex, stateUniforms } from './uniforms.ts';

export interface ForestTerrainView {
  ground: THREE.Mesh;
  rim: THREE.Mesh;
  surfaceTexture: THREE.DataTexture;
  surfaceData: Uint8Array;
  /** 1 while anything on the clearing burns, is burnt or is wet; the shader skips all of it at 0. */
  surfaceLive: THREE.IUniform<number>;
}

const MAX_SPOTS = 12;

function buildGround(def: ForestIsletDef, quality: 'high' | 'low'): THREE.BufferGeometry {
  const segs = quality === 'high' ? 144 : 84;
  const rings = quality === 'high' ? 14 : 8;
  const verts: number[] = [0, 0, 0];
  const idx: number[] = [];
  for (let r = 1; r <= rings; r++) {
    for (let s = 0; s < segs; s++) {
      const a = (s / segs) * Math.PI * 2;
      const rr = (boundaryRadius(def.index, a) * r) / rings;
      verts.push(Math.cos(a) * rr, 0, Math.sin(a) * rr);
    }
  }
  for (let s = 0; s < segs; s++) idx.push(0, 1 + ((s + 1) % segs), 1 + s);
  for (let r = 1; r < rings; r++) {
    for (let s = 0; s < segs; s++) {
      const a = 1 + (r - 1) * segs + s;
      const b = 1 + (r - 1) * segs + ((s + 1) % segs);
      const c = a + segs;
      const d = b + segs;
      idx.push(a, b, c, b, d, c);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  geo.setAttribute(
    'normal',
    new THREE.Float32BufferAttribute(
      verts.map((_, i) => (i % 3 === 1 ? 1 : 0)),
      3
    )
  );
  geo.setIndex(idx);
  return geo;
}

/** The moss lip that rolls over the edge, and the bark of the sawn-off giant below it. */
function buildRim(def: ForestIsletDef, quality: 'high' | 'low'): THREE.BufferGeometry {
  const sc = new Sculpt();
  const segs = quality === 'high' ? 168 : 90;
  const moss = new THREE.Color(0x769a86);
  const mossDark = new THREE.Color(0x3f5f5a);
  const bark = new THREE.Color(0x6a5058);
  const barkDeep = new THREE.Color(0x4a3a4c);
  const color = new THREE.Color();
  const n = new THREE.Vector3();
  const lip = [
    { out: -0.62, y: 0.008, up: 1, t: 0.25 },
    { out: -0.3, y: 0.1, up: 0.96, t: 0 },
    { out: 0.08, y: 0.11, up: 0.85, t: 0 },
    { out: 0.36, y: -0.03, up: 0.5, t: 0.12 },
    { out: 0.48, y: -0.3, up: 0.05, t: 0.5 },
    { out: 0.36, y: -0.72, up: -0.3, t: 0.85 },
    { out: 0.06, y: -1.05, up: -0.6, t: 1 },
  ];
  const wall = [0, 0.05, 0.14, 0.27, 0.42, 0.6, 0.8, 1];
  const o = { surface: SURFACE.moss, moss: 0 };
  const w = { surface: SURFACE.oak, moss: 0.2 };
  const lipBase = sc.count;
  for (let s = 0; s <= segs; s++) {
    const a = ((s % segs) / segs) * Math.PI * 2;
    const R = boundaryRadius(def.index, a);
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const lump = valueNoise2(ca * def.radius * 0.95 + def.phase * 3, sa * def.radius * 0.95, 3);
    const drip = Math.pow(valueNoise2(ca * def.radius * 1.6 + def.phase, sa * def.radius * 1.6 + 4, 11), 2);
    for (const row of lip) {
      const swell = 0.1 + 1.7 * lump;
      const rr = R + row.out * (row.out > 0 ? swell : 1);
      const y = row.y > 0 ? row.y * (0.2 + 1.5 * lump) : row.y * (0.45 + 2.6 * drip);
      n.set(ca, 0, sa)
        .multiplyScalar(1 - Math.abs(row.up))
        .setY(row.up)
        .normalize();
      color.copy(moss).lerp(mossDark, row.t);
      sc.vertex([ca * rr, y, sa * rr], [n.x, n.y, n.z], color, a * R, y, o, 0.84 + 0.3 * lump);
    }
  }
  const wallBase = sc.count;
  for (let s = 0; s <= segs; s++) {
    const a = ((s % segs) / segs) * Math.PI * 2;
    const R = boundaryRadius(def.index, a);
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const buttress = 0.5 + 0.5 * Math.sin(a * 9 + def.phase + 1.4 * Math.sin(a * 2 + def.phase));
    const tilt = Math.cos(a * 9 + def.phase + 1.4 * Math.sin(a * 2 + def.phase));
    for (const t of wall) {
      const taper = 1 - 0.3 * Math.pow(t, 0.7) + 0.02 * Math.sin(t * 9 + a * 3);
      const rr = R * taper * (0.985 + 0.05 * buttress * smoothstep(0, 0.2, t));
      const y = -0.45 - t * (def.depth + 14);
      n.set(ca - sa * -tilt * 0.45, 0.12, sa + ca * -tilt * 0.45).normalize();
      color.copy(bark).lerp(barkDeep, t);
      sc.vertex([ca * rr, y, sa * rr], [n.x, n.y, n.z], color, a * R * 0.8, y, w, 0.72 + 0.36 * buttress);
    }
  }
  for (let s = 0; s < segs; s++) {
    for (const [base, rows] of [
      [lipBase, lip.length],
      [wallBase, wall.length],
    ] as const) {
      for (let r = 0; r < rows - 1; r++) {
        const a = base + s * rows + r;
        sc.quad(a, a + rows, a + rows + 1, a + 1);
      }
    }
  }
  return sc.geometry();
}

/** Places that catch leaves: x, z, radius. */
function leafSpots(def: ForestIsletDef): THREE.Vector3[] {
  const spots: THREE.Vector3[] = [];
  for (const c of [...FOREST_ROCKS, ...FOREST_LANDMARK_COLLIDERS]) {
    if (c.islet === def.index && spots.length < MAX_SPOTS) spots.push(new THREE.Vector3(c.x, c.z, c.r));
  }
  return spots;
}

function createGroundMaterial(
  def: ForestIsletDef,
  field: SurfaceField,
  texture: THREE.DataTexture,
  surfaceLive: THREE.IUniform<number>,
  lamps: readonly THREE.Vector4[]
): THREE.MeshToonMaterial {
  const segs = pathSegmentsFor(def.index);
  const spots = leafSpots(def);
  const spotCount = spots.length;
  while (spots.length < MAX_SPOTS) spots.push(new THREE.Vector3());
  const stair = FOREST_LANDMARKS.stair;
  const mat = new THREE.MeshToonMaterial({ gradientMap: getGradientMap() });
  mat.defines = {
    ...(mat.defines ?? {}),
    ISLET: def.index,
    PATH_COUNT: segs.length,
    SPOT_COUNT: Math.max(1, spotCount),
    LAMP_COUNT: Math.max(1, lamps.length),
  };
  const uniforms: Record<string, THREE.IUniform> = {
    ...stateUniforms(),
    uSurface: { value: texture },
    uSurfaceLive: surfaceLive,
    uSurfMin: { value: new THREE.Vector2(field.minX, field.minZ) },
    uSurfInv: { value: 1 / (field.size * field.cell) },
    uSurfTexel: { value: 1 / field.size },
    uArenaR: { value: def.arenaRadius },
    uPath: { value: segs.map((s) => new THREE.Vector4(s.ax, s.az, s.bx, s.bz)) },
    uSpots: { value: spots.slice(0, Math.max(1, spotCount)) },
    uLamp: { value: lamps.length ? lamps : [new THREE.Vector4(0, 0, 0.01, 0)] },
    uSnow: { value: new THREE.Vector2(stair.x, stair.z) },
    uEcho: { value: new THREE.Vector2(FOREST_ECHO.x, FOREST_ECHO.z) },
  };
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;')
      .replace(
        '#include <project_vertex>',
        '#include <project_vertex>\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;'
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vWPos;
vec3 groundGlow = vec3(0.0);
${forestNoiseGLSL}
${forestStateGLSL}
${groundGLSL}`
      )
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb = forestGround(vWPos.xz);')
      .replace(
        'vec3 outgoingLight = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse + totalEmissiveRadiance;',
        `vec3 outgoingLight = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse + totalEmissiveRadiance;
outgoingLight += groundGlow;`
      );
  };
  mat.customProgramCacheKey = () => `forest_ground_${def.index}`;
  return mat;
}

const groundGLSL = /* glsl */ `
uniform sampler2D uSurface;
uniform float uSurfaceLive;
uniform vec2 uSurfMin;
uniform float uSurfInv;
uniform float uSurfTexel;
uniform float uArenaR;
uniform vec4 uPath[PATH_COUNT];
uniform vec3 uSpots[SPOT_COUNT];
uniform vec2 uSnow;
uniform vec2 uEcho;
uniform vec4 uLamp[LAMP_COUNT];

const vec2 LIGHT = vec2(-0.684, 0.729);

float pathDistance(vec2 p) {
  float best = 1e6;
  for (int k = 0; k < PATH_COUNT; k++) {
    vec2 a = uPath[k].xy;
    vec2 ba = uPath[k].zw - a;
    float h = clamp(dot(p - a, ba) / dot(ba, ba), 0.0, 1.0);
    best = min(best, length(p - a - ba * h));
  }
  return best;
}

/** How thick the leaves lie: in the lee of roots and along the rim, with single ones anywhere. */
float leafDensity(vec2 c) {
  float d = distance(c, uCenter[ISLET]) / uIsletRadius[ISLET];
  float drift = forestFbm(c * 0.3 + vec2(5.0, 2.0));
  float dens = smoothstep(0.62, 0.98, d) * smoothstep(0.53, 0.68, drift) * 0.95;
  for (int k = 0; k < SPOT_COUNT; k++) {
    vec2 rel = c - uSpots[k].xy - vec2(0.45, 0.5);
    dens = max(dens, 0.9 * (1.0 - smoothstep(uSpots[k].z * 0.8, uSpots[k].z + 1.1, length(rel))));
  }
  return max(dens, 0.008 + 0.03 * smoothstep(0.5, 0.9, d));
}

float leafShape(vec2 v, float len, float wid, float aa) {
  float t = clamp(v.x / len, -1.0, 1.0);
  float w = wid * (1.0 - t * t) * (1.0 - 0.35 * t);
  return (1.0 - smoothstep(w - aa, w + aa, abs(v.y))) * (1.0 - step(len, abs(v.x)));
}

void leafLayer(vec2 world, float turns, float cell, float seed, float aa, inout vec3 col, float strength) {
  float ta = turns * 0.6435;
  mat2 frame = mat2(cos(ta), -sin(ta), sin(ta), cos(ta));
  vec2 p = world * frame;
  vec2 q = p / cell + seed * 13.7;
  vec2 id = floor(q);
  float h = forestHash(id + seed);
  float dens = leafDensity(frame * ((id + 0.5 - seed * 13.7) * cell));
  if (h > dens) return;
  vec2 r2 = forestHash2(id + seed + 9.5);
  vec2 v = (q - id - 0.5 - (r2 - 0.5) * 0.42) * cell;
  float a = r2.x * 40.0 + r2.y * 17.0;
  mat2 turn = mat2(cos(a), sin(a), -sin(a), cos(a));
  float len = cell * (0.27 + 0.1 * r2.y);
  float wid = len * (0.42 + 0.16 * r2.x);
  float under = leafShape(turn * (v - vec2(0.035, -0.03)), len * 1.04, wid * 1.08, aa + 0.02);
  col *= 1.0 - under * 0.34 * strength;
  vec2 lv = turn * v;
  lv.y += 0.12 * lv.x * lv.x / len;
  float m = leafShape(lv, len, wid, aa);
  float pick = forestHash(id + seed + 33.0);
  vec3 lc = pick < 0.34 ? ${glslHex(0x84324a)} : (pick < 0.6 ? ${glslHex(0x64283f)} : (pick < 0.88 ? ${glslHex(0xb8663e)} : ${glslHex(0xdca050)}));
  lc *= 0.86 + 0.3 * smoothstep(-wid, wid, lv.y);
  float rib = 1.0 - smoothstep(0.004, 0.006 + aa, abs(lv.y));
  lc = mix(lc, lc * 1.5 + 0.02, rib * 0.45);
  col = mix(col, lc, m * strength);
}

vec4 surfaceState(vec2 p) {
  vec2 suv = (p - uSurfMin) * uSurfInv;
  suv += (vec2(forestNoise(p * 0.75 + 2.3), forestNoise(p * 0.75 + 8.7)) - 0.5) * uSurfTexel * 2.2;
  float o = uSurfTexel * 0.85;
  vec4 s = texture2D(uSurface, suv) * 2.0;
  s += texture2D(uSurface, suv + vec2(o, o)) + texture2D(uSurface, suv + vec2(-o, o));
  s += texture2D(uSurface, suv + vec2(o, -o)) + texture2D(uSurface, suv + vec2(-o, -o));
  return s / 6.0;
}

/** One of eight moons, from new to full and back, as a pale disc in the moss. */
float moonPhase(vec2 v, float phase, float r, float aa) {
  float disc = 1.0 - smoothstep(r - aa, r + aa, length(v));
  float lit = cos(phase * 6.2831853);
  float x = sqrt(max(0.0, r * r - v.y * v.y)) * lit;
  float side = phase < 0.5 ? v.x : -v.x;
  float shine = smoothstep(x - aa, x + aa, side);
  float hoop = 1.0 - smoothstep(0.012, 0.012 + aa * 1.6, abs(length(v) - r));
  return max(disc * shine, hoop * 0.8);
}

vec3 forestGround(vec2 p) {
  vec2 lp = p - uCenter[ISLET];
  float dc = length(lp);
  float d = dc / uIsletRadius[ISLET];
  float aa = clamp((length(dFdx(p)) + length(dFdy(p))) * 0.5, 0.004, 0.12);
  float lbRaw = forestBloom(p, ISLET);
  float wide = forestFbm(p * 0.16 + vec2(3.1, 1.7));
  float mid = forestFbm(forestRot(p) * 0.42 + vec2(7.7, 2.2));
  float fine = forestNoise(p * 7.0);
  float lb = smoothstep(0.05, 0.95, lbRaw * 1.1 + (mid - 0.5) * 0.4 * (1.0 - abs(lbRaw * 2.0 - 1.0)));
  // 0 where one fights, 1 where the wood begins
  float wild = smoothstep(0.5, 0.86, d + (wide - 0.5) * 0.18);

  // ---- moss: a broad wash of colour, then cushions that swell towards the rim ----
  vec3 col = mix(${glslHex(0x64887f)}, ${glslHex(0x7c9c8a)}, smoothstep(0.28, 0.72, wide));
  col = mix(col, ${glslHex(0x8ea88a)}, smoothstep(0.52, 0.82, mid) * 0.42);
  col = mix(col, ${glslHex(0x587d7c)}, (1.0 - smoothstep(0.2, 0.5, mid)) * 0.35);

  vec2 warp = (vec2(forestFbm(p * 0.8 + 1.7), forestFbm(p * 0.8 + 8.1)) - 0.5) * 0.9;
  vec2 fromMid;
  vec2 cid;
  float crease = cushion(p + warp, 1.9, fromMid, cid);
  float dome = smoothstep(0.0, 0.62, crease);
  float lean = dot(normalize(fromMid + 0.0001), LIGHT) * (1.0 - smoothstep(0.1, 0.75, crease));
  // the creases run out in places, or the floor would look paved
  float swell = mix(0.42, 1.0, wild) * mix(0.25, 1.0, smoothstep(0.36, 0.62, forestFbm(p * 0.33 + 31.0)));
  // strokes of moss that hang over the crease like a brush fringe
  vec2 strokeDir = normalize(fromMid + 0.0001);
  float stroke = forestNoise(vec2(atan(strokeDir.y, strokeDir.x) * 9.0 + cid.x * 3.0, length(fromMid) * 2.2 + cid.y));
  float fringe = 1.0 - smoothstep(0.02, 0.13, crease + (stroke - 0.5) * 0.2);
  col *= 0.94 + 0.12 * forestHash(cid + 5.0) * swell;
  col *= 1.0 + lean * 0.27 * swell;
  col = mix(col, col * vec3(0.62, 0.72, 0.8), fringe * 0.8 * swell);
  col = mix(col, ${glslHex(0xa3bd9c)}, smoothstep(0.55, 0.95, dome) * smoothstep(0.35, 0.75, mid) * 0.42 * swell);
  // nap of the moss: short strokes that follow one slow flow over the clearing
  float flow = wide * 5.0;
  vec2 fd = vec2(cos(flow), sin(flow));
  vec2 np = vec2(dot(p, fd) * 3.4, dot(p, vec2(-fd.y, fd.x)) * 13.0);
  float nap = forestNoise(np) * 0.65 + fine * 0.35;
  col *= 1.0 + (nap - 0.5) * mix(0.14, 0.3, wild);
  col = mix(col, ${glslHex(0xb4c9a6)}, smoothstep(0.8, 0.96, nap) * mix(0.1, 0.34, wild));

  // ---- the old ring of moons, worn into the moss ----
  float ringR = uArenaR;
  float ang = atan(lp.y, lp.x);
  float ringWear = 0.45 + 0.55 * smoothstep(0.3, 0.62, forestFbm(p * 0.9 + 4.0));
  float moonR = uArenaR * 0.05 + 0.13;
  float sect = ang / 6.2831853 * 8.0;
  float si = floor(sect + 0.5);
  float sa = si / 8.0 * 6.2831853;
  vec2 mc = lp - vec2(cos(sa), sin(sa)) * ringR;
  float gapM = smoothstep(moonR + 0.08, moonR + 0.2, length(mc));
  float hoop = (1.0 - smoothstep(0.03, 0.05 + aa, abs(dc - ringR))) * gapM;
  float hoop2 = 1.0 - smoothstep(0.015, 0.03 + aa, abs(dc - ringR * 0.86));
  float moons = moonPhase(vec2(mc.x, mc.y), mod(si + 8.0, 8.0) / 8.0, moonR, aa);
  float sigil = max(max(hoop, hoop2 * 0.55), moons) * ringWear;
  col = mix(col, mix(${glslHex(0x9db39c)}, ${glslHex(0xc4d6cc)}, lb), sigil * 0.42);
  groundGlow += ${glslHex(0xa8c4e8)} * sigil * lb * 0.045;

  // ---- worn path of pale earth, the moss biting into its edges ----
  float pd = pathDistance(p);
  float bite = (forestFbm(p * 1.5 + 3.0) - 0.5) * 0.75 + (nap - 0.5) * 0.3;
  float edge = pd - ${(PATH_WIDTH * 0.5).toFixed(2)} + bite;
  float trod = 1.0 - smoothstep(-0.05 - aa, 0.05 + aa, edge);
  if (trod > 0.001) {
    vec3 earth = mix(${glslHex(0xa39680)}, ${glslHex(0xbcae94)}, smoothstep(0.3, 0.7, forestFbm(p * 0.9 + 6.0)));
    earth *= 0.94 + 0.12 * fine;
    vec2 sm;
    vec2 sid;
    float gapS = cushion(p * 1.0 + 40.0, 0.62, sm, sid);
    float has = step(0.8, forestHash(sid + 2.0));
    float pebble = smoothstep(0.0, 0.05 + aa, 0.15 - length(sm) * 0.62) * has;
    earth = mix(earth, mix(${glslHex(0x8e8a86)}, ${glslHex(0xc6bfb0)}, 0.5 + 0.5 * dot(normalize(sm + 0.001), LIGHT)), pebble * 0.55);
    earth = mix(earth, earth * vec3(0.66, 0.66, 0.68), smoothstep(-0.34, -0.02, edge) * 0.6);
    col = mix(col, earth, trod * 0.94);
  }
  col *= 1.0 - (1.0 - smoothstep(0.0, 0.22, abs(edge - 0.1))) * 0.1;

  // ---- clover stars and tiny pale blossoms away from the fight ----
  vec2 bq = p / 0.55;
  vec2 bid = floor(bq);
  float bh = forestHash(bid + 6.0);
  vec2 bv = (bq - bid - 0.5 - (forestHash2(bid + 3.0) - 0.5) * 0.5) * 0.55;
  float patchy = smoothstep(0.5, 0.66, forestFbm(p * 0.45 + 12.0));
  if (bh > 0.72 && patchy * wild > 0.3) {
    float ba = atan(bv.y, bv.x) + bh * 9.0;
    float br = length(bv) / (0.05 + 0.025 * bh);
    float star = (1.0 - smoothstep(0.75, 1.0, br / (0.7 + 0.3 * cos(ba * 5.0)))) * (1.0 - trod);
    col = mix(col, mix(${glslHex(0x9fb0a4)}, ${glslHex(0xe4eaf4)}, lb), star * 0.85);
    col = mix(col, ${glslHex(0xe8c070)}, (1.0 - smoothstep(0.2, 0.34, br)) * star * 0.8);
  }

  // ---- dark damp ground where roots, stones and stumps sit ----
  float damp = 0.0;
  for (int k = 0; k < SPOT_COUNT; k++) {
    damp = max(damp, 1.0 - smoothstep(uSpots[k].z * 0.75, uSpots[k].z + 0.55, distance(p, uSpots[k].xy)));
  }
  col *= 1.0 - damp * 0.3;

  // ---- fallen leaves in three sizes ----
  leafLayer(p, 0.0, 0.62, 1.0, aa, col, 0.95);
  leafLayer(p, 1.0, 0.5, 2.0, aa, col, 0.95);
  if (wild > 0.02 || damp > 0.0) leafLayer(p, 2.0, 0.41, 3.0, aa, col, 0.95);

  #if ISLET == 0
  {
    // the last snow of Frostpeak, melting off the roots
    float sd = distance(p, uSnow);
    float field = 1.0 - smoothstep(1.6, 5.2, sd) + (forestFbm(p * 0.75 + 2.0) - 0.5) * 1.1;
    float field2 = 1.0 - smoothstep(1.6, 5.2, distance(p + vec2(0.1, -0.1), uSnow)) + (forestFbm((p + vec2(0.1, -0.1)) * 0.75 + 2.0) - 0.5) * 1.1;
    float snow = smoothstep(0.5, 0.56, field);
    col *= 1.0 - smoothstep(0.38, 0.52, field) * (1.0 - snow) * 0.32;
    vec3 sc = mix(${glslHex(0xb6c6de)}, ${glslHex(0xe4ecf6)}, smoothstep(0.5, 0.85, field + (mid - 0.5) * 0.4));
    sc *= 1.0 + clamp((field - field2) * 3.0, -0.18, 0.12);
    col = mix(col, sc, snow);
  }
  #endif

  // ---- fire, puddles, sparks ----
  vec4 surf = uSurfaceLive > 0.5 ? surfaceState(p) : vec4(0.0);
  if (surf.r > 0.2 || surf.g > 0.2 || surf.a > 0.015) {
    float charMask = smoothstep(0.12, 0.5, surf.a + (mid - 0.5) * 0.18);
    col = mix(col, ${glslHex(0x3c3438)} * (0.75 + 0.45 * fine), charMask * 0.55);
    float heat = smoothstep(0.35, 0.85, surf.r);
    vec2 fq = forestRot(p) + 0.5 * vec2(sin(p.y * 1.7 + uTime * 1.3), sin(p.x * 1.9 - uTime * 1.1));
    float vein = 1.0 - abs(forestNoise(fq * 1.3 + vec2(0.0, -uTime * 0.35)) * 2.0 - 1.0);
    float ember = smoothstep(0.78, 0.97, vein);
    col = mix(col, ${glslHex(0x3a2028)}, heat * 0.6);
    groundGlow += ${glslHex(0xe0662e)} * ember * heat * 0.7;

    float puddle = smoothstep(0.25, 0.32, surf.g + (forestNoise(p * 1.4) - 0.5) * 0.08);
    if (puddle > 0.001) {
      float ripple = smoothstep(0.86, 0.97, 0.5 + 0.5 * sin(dc * 4.6 + forestNoise(p * 0.9) * 5.6 - uTime * 1.9));
      vec3 water = mix(${glslHex(0x2c6078)}, ${glslHex(0x4aa0b4)}, 0.4 + 0.4 * forestNoise(p * 1.7 + uTime * 0.12));
      water = mix(water, ${glslHex(0xcfeef2)}, ripple * 0.36);
      if (surf.b > 0.03) {
        float t = floor(uTime * 10.0);
        float ridge = 1.0 - abs(forestNoise(p * 3.6 + vec2(t * 0.73, t * 0.41)) * 2.0 - 1.0);
        float arc = smoothstep(0.94, 0.99, ridge) * surf.b * (0.6 + 0.4 * sin(uTime * 22.0 + p.x * 3.0));
        water = mix(water, ${glslHex(0xfff0c0)}, clamp(arc, 0.0, 1.0));
        groundGlow += ${glslHex(0xffd166)} * clamp(arc, 0.0, 1.0) * 0.85;
      }
      groundGlow += water * puddle * 0.1;
      col = mix(col, water, puddle * 0.9);
    }
  }

  // ---- light: still mist while sick; moonlight through the crowns when healed ----
  col *= 1.0 - smoothstep(0.88, 1.03, d) * 0.16;
  float mist = smoothstep(0.42, 0.75, forestFbm(p * 0.22 + vec2(1.0, 4.0))) * smoothstep(0.45, 1.0, d);
  vec3 sick = forestTint(col, 0.0) * 1.12;
  sick = mix(sick, ${glslHex(0x7d948c)}, mist * 0.32);
  float sway = 0.35 * sin(uClock[ISLET] * 0.35);
  float dapple = smoothstep(0.46, 0.7, forestFbm(p * 0.34 + vec2(sway * 0.12, 20.0)));
  vec3 healed = col * mix(vec3(0.9, 0.95, 1.03), vec3(1.13, 1.12, 1.08), dapple);
  healed = max(vec3(0.0), mix(vec3(dot(healed, vec3(0.299, 0.587, 0.114))), healed, 1.18));
  #if ISLET == 4
    healed *= 1.0 + uMoon * 0.13 * (1.0 - smoothstep(0.4, 0.95, d));
    healed = mix(healed, healed * vec3(0.95, 1.0, 1.1) + 0.01, uMoon);
  #endif
  // the wood closes in blue around the rim, so the lamps have something to shine into
  healed *= mix(vec3(1.0), vec3(0.74, 0.8, 0.98), smoothstep(0.66, 1.0, d) * 0.85);
  for (int k = 0; k < LAMP_COUNT; k++) {
    float reach = 1.0 - smoothstep(0.0, uLamp[k].z, distance(p, uLamp[k].xy) + (nap - 0.5) * 0.5);
    healed += col * vec3(1.15, 0.62, 0.16) * reach * reach * uLamp[k].w;
  }
  #if ISLET == 4
  {
    // the full moon lays its first crescent on the moss
    vec2 mv = forestRot(lp) / (uArenaR * 0.62);
    float rag = (forestFbm(p * 0.7 + 9.0) - 0.5) * 0.16;
    float crescent = (1.0 - smoothstep(0.93, 1.03, length(mv) + rag)) * smoothstep(0.9, 1.04, length(mv - vec2(0.42, -0.1)) + rag);
    healed = mix(healed, healed * vec3(1.2, 1.28, 1.42) + vec3(0.03, 0.045, 0.07), crescent * uMoon * (0.8 + 0.2 * dapple));
  }
  #endif
  // the healing wave runs outwards with a silver edge
  float front = lbRaw * (1.0 - lbRaw) * 4.0;
  groundGlow += ${glslHex(0xb8d0f0)} * front * 0.09;
  return mix(sick, healed, lb);
}
`;

export function createForestTerrain(
  def: ForestIsletDef,
  field: SurfaceField,
  quality: 'high' | 'low',
  /** Warm lights by the ground: x, z, reach, strength. */
  lamps: readonly THREE.Vector4[]
): ForestTerrainView {
  const surfaceData = new Uint8Array(field.size * field.size * 4);
  const surfaceTexture = new THREE.DataTexture(surfaceData, field.size, field.size, THREE.RGBAFormat);
  surfaceTexture.minFilter = THREE.LinearFilter;
  surfaceTexture.magFilter = THREE.LinearFilter;
  surfaceTexture.needsUpdate = true;
  const surfaceLive = { value: 0 };

  const ground = new THREE.Mesh(
    buildGround(def, quality),
    createGroundMaterial(def, field, surfaceTexture, surfaceLive, lamps)
  );
  ground.position.set(def.x, 0, def.z);
  ground.receiveShadow = true;
  ground.renderOrder = GROUND_ORDER;
  ground.name = `forest_ground_${def.index}`;

  const rim = new THREE.Mesh(buildRim(def, quality), createForestMaterial({ islet: def.index }));
  rim.position.set(def.x, 0, def.z);
  rim.receiveShadow = true;
  rim.name = `forest_rim_${def.index}`;

  return { ground, rim, surfaceTexture, surfaceData, surfaceLive };
}
