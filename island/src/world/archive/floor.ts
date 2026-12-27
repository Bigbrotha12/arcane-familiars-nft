import * as THREE from 'three';
import { Sculpt } from '../forest/sculpt.ts';
import { GROUND_ORDER } from '../drawOrder.ts';
import type { SurfaceField } from '../surfaces.ts';
import { getGradientMap } from '../toon.ts';
import type { ArchiveIsletDef } from './layout.ts';
import { ARCHIVE_SOLIDS, PATH_WIDTH, boundaryRadius, pathSegmentsFor } from './layout.ts';
import type { PathSeg } from './layout.ts';
import { HUES, PAINT, createPropMaterial } from './paint.ts';
import { onRim } from './places.ts';
import { archiveNoiseGLSL, archiveStateGLSL, glslHex, stateUniforms } from './uniforms.ts';

export interface ArchiveFloorView {
  ground: THREE.Mesh;
  rim: THREE.Mesh;
  surfaceTexture: THREE.DataTexture;
  surfaceData: Uint8Array;
  /** 1 while anything in the hall burns, is burnt or is wet; the shader skips all of it at 0. */
  surfaceLive: THREE.IUniform<number>;
}

const MAX_SPOTS = 14;

/** Rings out from the middle; `aRim` holds the metres to the wall and the metres along it. */
export function hallGeometry(def: ArchiveIsletDef, segs: number, rings: number, inset = 0): THREE.BufferGeometry {
  const pos: number[] = [0, 0, 0];
  const nrm: number[] = [0, 1, 0];
  const rim: number[] = [def.radius, 0];
  const idx: number[] = [];
  const along = [0];
  const edge = (s: number): { x: number; z: number; r: number } => {
    const a = (s / segs) * Math.PI * 2;
    const r = boundaryRadius(def.index, a) - inset;
    return { x: Math.cos(a) * r, z: Math.sin(a) * r, r };
  };
  for (let s = 1; s <= segs; s++)
    along.push(along[s - 1]! + Math.hypot(edge(s).x - edge(s - 1).x, edge(s).z - edge(s - 1).z));
  for (let r = 1; r <= rings; r++) {
    // most rings where the wall bends
    const t = 1 - Math.pow(1 - r / rings, 1.5);
    for (let s = 0; s <= segs; s++) {
      const e = edge(s);
      pos.push(e.x * t, 0, e.z * t);
      nrm.push(0, 1, 0);
      rim.push(e.r * (1 - t) + inset, along[s]!);
    }
  }
  const row = segs + 1;
  for (let s = 0; s < segs; s++) idx.push(0, 2 + s, 1 + s);
  for (let r = 1; r < rings; r++) {
    for (let s = 0; s < segs; s++) {
      const a = 1 + (r - 1) * row + s;
      idx.push(a, a + 1, a + row, a + 1, a + row + 1, a + row);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  geo.setAttribute('aRim', new THREE.Float32BufferAttribute(rim, 2));
  geo.setIndex(idx);
  return geo;
}

/** The low marble curb with its brass line, a cornice, and the drum of drowned shelves the hall stands on. */
function buildRim(def: ArchiveIsletDef, quality: 'high' | 'low'): THREE.BufferGeometry {
  const sc = new Sculpt();
  const segs = quality === 'high' ? 160 : 88;
  const rows = [
    { out: -0.02, y: 0, n: [-1, 0.1], hex: HUES.marble, p: PAINT.marble },
    { out: 0, y: 0.17, n: [-0.7, 0.7], hex: HUES.marble, p: PAINT.marble },
    { out: 0.06, y: 0.22, n: [0, 1], hex: HUES.marble, p: PAINT.marble },
    { out: 0.2, y: 0.22, n: [0, 1], hex: HUES.brass, p: PAINT.brass },
    { out: 0.34, y: 0.22, n: [0, 1], hex: HUES.brass, p: PAINT.brass },
    { out: 0.36, y: 0.22, n: [0, 1], hex: HUES.marble, p: PAINT.marble },
    { out: 1.25, y: 0.2, n: [0.1, 1], hex: HUES.marble, p: PAINT.marble },
    { out: 1.42, y: 0.08, n: [0.8, 0.5], hex: HUES.marble, p: PAINT.marble },
    { out: 1.42, y: -0.35, n: [1, 0], hex: HUES.marbleShade, p: PAINT.marble },
    { out: 1.05, y: -0.7, n: [0.7, -0.6], hex: HUES.marbleShade, p: PAINT.marble },
    { out: 0.95, y: -0.95, n: [0.9, -0.2], hex: HUES.tealDeep, p: PAINT.marble },
    { out: 0.7, y: -1.15, n: [1, 0], hex: HUES.marbleShade, p: PAINT.spines },
    { out: 0.7, y: -7.6, n: [1, 0], hex: HUES.marbleShade, p: PAINT.spines },
    { out: 1.1, y: -7.7, n: [0.5, 0.8], hex: HUES.marble, p: PAINT.marble },
    { out: 1.1, y: -8.3, n: [1, 0], hex: HUES.marbleShade, p: PAINT.marble },
    { out: 0.6, y: -8.5, n: [1, 0], hex: HUES.marbleShade, p: PAINT.spines },
    { out: 0.5, y: -26, n: [1, 0], hex: HUES.marbleShade, p: PAINT.spines },
  ] as const;
  const color = new THREE.Color();
  for (let s = 0; s <= segs; s++) {
    const a = ((s % segs) / segs) * Math.PI * 2;
    const p = onRim(def.index, a, 0);
    const c = Math.cos(p.out);
    const n = Math.sin(p.out);
    for (const r of rows) {
      const len = Math.hypot(r.n[0], r.n[1]);
      sc.vertex(
        [p.x - def.x + c * r.out, r.y, p.z - def.z + n * r.out],
        [(c * r.n[0]) / len, r.n[1] / len, (n * r.n[0]) / len],
        color.set(r.hex),
        (s / segs) * Math.round((Math.PI * 2 * def.radius) / 0.36) * 0.36,
        r.y + 40,
        { surface: r.p, moss: r.y < -0.3 || r.out > 0.5 ? 0.3 : 0 }
      );
    }
  }
  const n = rows.length;
  for (let s = 0; s < segs; s++) {
    for (let r = 0; r < n - 1; r++) sc.quad(s * n + r, (s + 1) * n + r, (s + 1) * n + r + 1, s * n + r + 1);
  }
  return sc.geometry();
}

/** The runner is laid in soft bends: every corner of its path is cut twice. */
function roundedPath(path: readonly PathSeg[]): PathSeg[] {
  let segs = path.slice();
  for (let pass = 0; pass < 2; pass++) {
    const out: PathSeg[] = [];
    segs.forEach((s, k) => {
      const joins = (o: PathSeg | undefined, x: number, z: number, end: 'a' | 'b'): boolean =>
        o !== undefined && Math.hypot((end === 'a' ? o.ax : o.bx) - x, (end === 'a' ? o.az : o.bz) - z) < 0.01;
      const cut = Math.min(0.3, 1.6 / Math.hypot(s.bx - s.ax, s.bz - s.az));
      const next = segs[k + 1];
      const from = joins(segs[k - 1], s.ax, s.az, 'b') ? cut : 0;
      const to = joins(next, s.bx, s.bz, 'a') ? cut : 0;
      const at = (t: number): [number, number] => [s.ax + (s.bx - s.ax) * t, s.az + (s.bz - s.az) * t];
      const [ax, az] = at(from);
      const [bx, bz] = at(1 - to);
      out.push({ ax, az, bx, bz });
      if (to > 0 && next) {
        const t = Math.min(0.3, 1.6 / Math.hypot(next.bx - next.ax, next.bz - next.az));
        out.push({ ax: bx, az: bz, bx: next.ax + (next.bx - next.ax) * t, bz: next.az + (next.bz - next.az) * t });
      }
    });
    segs = out;
  }
  return segs;
}

function createGroundMaterial(
  def: ArchiveIsletDef,
  field: SurfaceField,
  texture: THREE.DataTexture,
  surfaceLive: THREE.IUniform<number>,
  lamps: readonly THREE.Vector4[]
): THREE.MeshToonMaterial {
  const segs = roundedPath(pathSegmentsFor(def.index));
  const spots = ARCHIVE_SOLIDS.filter((c) => c.islet === def.index)
    .slice(0, MAX_SPOTS)
    .map((c) => new THREE.Vector3(c.x, c.z, c.r));
  const mat = new THREE.MeshToonMaterial({ gradientMap: getGradientMap() });
  mat.defines = {
    ...(mat.defines ?? {}),
    HALL: def.index,
    PATH_COUNT: segs.length,
    SPOT_COUNT: spots.length,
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
    uSpots: { value: spots },
    uLamp: { value: lamps.length ? lamps : [new THREE.Vector4(0, 0, 0.01, 0)] },
  };
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 aRim;\nvarying vec2 vRim;\nvarying vec3 vWPos;')
      .replace(
        '#include <project_vertex>',
        '#include <project_vertex>\nvRim = aRim;\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;'
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec2 vRim;
varying vec3 vWPos;
vec3 groundGlow = vec3(0.0);
${archiveNoiseGLSL}
${archiveStateGLSL}
${groundGLSL}`
      )
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb = archiveGround(vWPos.xz);')
      .replace(
        'vec3 outgoingLight = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse + totalEmissiveRadiance;',
        `vec3 outgoingLight = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse + totalEmissiveRadiance;
outgoingLight += groundGlow;`
      );
  };
  mat.customProgramCacheKey = () => `archive_ground_${def.index}`;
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
uniform vec4 uLamp[LAMP_COUNT];

const float TAU = 6.2831853;

/** Distance to the runner's middle line, and the metres along it. */
vec2 pathAt(vec2 p) {
  vec2 best = vec2(1e6, 0.0);
  float along = 0.0;
  for (int k = 0; k < PATH_COUNT; k++) {
    vec2 a = uPath[k].xy;
    vec2 ba = uPath[k].zw - a;
    float len = length(ba);
    float h = clamp(dot(p - a, ba) / (len * len), 0.0, 1.0);
    float d = length(p - a - ba * h);
    if (d < best.x) best = vec2(d, along + h * len);
    along += len;
  }
  return best;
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

float lineAt(float d, float w, float aa) {
  return 1.0 - smoothstep(w, w + aa, abs(d));
}
float fill(float d, float aa) {
  return 1.0 - smoothstep(-aa, aa, d);
}

/** A star of \`n\` rays; x is the distance to its edge, y tells the two halves of each ray apart. */
vec2 rays(vec2 v, float n, float outer, float inner, float turn) {
  float a = atan(v.y, v.x) + turn;
  float s = TAU / n;
  float m = mod(a + s * 0.5, s) - s * 0.5;
  vec2 q = length(v) * vec2(cos(m), abs(sin(m)));
  vec2 tip = vec2(outer, 0.0);
  vec2 dent = inner * vec2(cos(s * 0.5), sin(s * 0.5));
  vec2 e = dent - tip;
  vec2 nrm = normalize(vec2(-e.y, e.x));
  if (dot(nrm, -tip) > 0.0) nrm = -nrm;
  return vec2(dot(q - tip, nrm), m);
}

/** What each hall is known by. x: how teal, y: how light or dark, z: brass. */
vec3 motif(vec2 v, float aa) {
  float r = length(v);
  float soft = aa + 0.02;
  #if HALL == 0
    // the eight-pointed star of a book clasp
    vec2 st = rays(v, 8.0, 3.0, 1.75, 0.3927);
    float star = fill(st.x, soft) * (1.0 - fill(r - 1.0, soft));
    vec2 st2 = rays(v, 8.0, 0.86, 0.4, 0.0);
    return vec3(max(star, fill(st2.x, soft)), star * (st.y > 0.0 ? 0.1 : -0.06), max(lineAt(st.x, 0.02, soft), lineAt(r - 1.0, 0.025, soft)));
  #elif HALL == 1
    // a compass rose, each ray half light, half dark
    vec2 big = rays(v, 4.0, 4.7, 1.0, 0.0);
    vec2 mid = rays(v, 4.0, 3.5, 1.15, 0.7854);
    vec2 low = rays(v, 8.0, 2.5, 1.5, 0.3927);
    float a = fill(big.x, soft);
    float b = fill(mid.x, soft) * (1.0 - a);
    float c = fill(low.x, soft) * (1.0 - a) * (1.0 - b);
    float hub = fill(r - 0.62, soft);
    float teal = a * (big.y > 0.0 ? 1.0 : 0.32) + b * (mid.y > 0.0 ? 0.85 : 0.2) + c * 0.55;
    float brass = max(lineAt(big.x, 0.022, soft), max(lineAt(mid.x, 0.018, soft) * (1.0 - a), lineAt(r - 0.62, 0.03, soft)));
    return vec3(mix(teal, 0.0, hub), (a + b) * 0.06, brass * (1.0 - hub * 0.6));
  #elif HALL == 2
    // long swells roll through the whole hall
    float y = v.y + 0.62 * sin(v.x * 0.46 + 0.6) + 0.12 * sin(v.x * 1.3);
    float band = abs(fract(y / 4.6) - 0.5) * 4.6;
    float swell = fill(band - 0.92, soft);
    float crest = lineAt(band - 0.92, 0.02, soft);
    float inner = lineAt(band - 0.62, 0.05, soft);
    return vec3(swell * 0.82, inner * 0.16, crest * 0.8);
  #elif HALL == 3
    // the paths of the planets, and a sun in the middle
    float brass = 0.0;
    float teal = 0.0;
    float light = 0.0;
    for (int k = 0; k < 4; k++) {
      float fk = float(k);
      float orbit = 2.3 + fk * 2.6;
      brass = max(brass, lineAt(r - orbit, 0.022, soft));
      float pa = 0.9 + fk * 2.15;
      vec2 c = vec2(cos(pa), sin(pa)) * orbit;
      float size = 0.42 + 0.2 * mod(fk * 1.7, 1.5);
      float d = length(v - c);
      float disc = fill(d - size, soft);
      teal = max(teal * (1.0 - fill(d - size - 0.16, soft)), disc);
      light += disc * (length(v - c - vec2(-0.12, 0.12)) < size * 0.7 ? 0.16 : -0.08);
      brass = max(brass * (1.0 - fill(d - size - 0.02, soft)), lineAt(d - size, 0.03, soft));
    }
    vec2 sun = rays(v, 12.0, 1.55, 0.82, 0.0);
    teal = max(teal, fill(sun.x, soft) * 0.75);
    float core = fill(r - 0.6, soft);
    // sky between the second and the third path
    float sky = fill(abs(r - 6.2) - 1.24, soft);
    teal = max(teal, sky * 0.7);
    return vec3(mix(teal, 0.0, core), light, max(brass, lineAt(r - 0.6, 0.03, soft)));
  #else
    // an open book as wide as the hall, its lines unwritten towards the end
    vec2 q = vec2(abs(v.x), v.y - 0.5);
    float curl = 0.55 * sin(clamp(q.x / 7.4, 0.0, 1.0) * 3.14159) * (1.0 - 0.25 * q.x / 7.4);
    float page = max(max(q.x - 7.4, -q.x), abs(q.y + curl) - 4.5);
    float inside = fill(page, soft);
    float frame = lineAt(page, 0.03, soft);
    float gutter = lineAt(q.x, 0.05, soft) * inside;
    float ly = (q.y + curl) / 0.82;
    float row = floor(ly);
    float text = lineAt(ly - row - 0.5, 0.07, soft) * step(1.0, q.x) * step(q.x, 6.6) * step(abs(q.y + curl), 3.7);
    text *= step(0.35, forestNoise(vec2(v.x * 1.4 + row * 7.0, row)));
    // the right page breaks off
    text *= v.x > 0.0 && row > -1.0 ? 0.0 : 1.0;
    float ring = fill(abs(r - 10.2) - 0.62, soft);
    return vec3(max(ring * 0.85, (1.0 - inside) * fill(r - 9.6, soft) * 0.55) + text * 0.42, inside * 0.07, max(max(frame, gutter * 0.7), lineAt(abs(r - 10.2) - 0.62, 0.022, soft)));
  #endif
}

vec3 archiveGround(vec2 p) {
  vec2 lp = p - uCenter[HALL];
  float dc = length(lp);
  float rim = vRim.x;
  float aa = clamp((length(dFdx(p)) + length(dFdy(p))) * 0.5, 0.004, 0.12);
  float lbRaw = archiveBloom(p, HALL);
  float wide = forestFbm(p * 0.17 + vec2(3.1, 1.7));
  float mid = forestFbm(forestRot(p) * 0.5 + vec2(7.7, 2.2));
  float fine = forestNoise(p * 8.0);
  float lb = smoothstep(0.05, 0.95, lbRaw * 1.1 + (mid - 0.5) * 0.4 * (1.0 - abs(lbRaw * 2.0 - 1.0)));
  // 0 where one fights, 1 along the wall
  float wild = 1.0 - smoothstep(1.4, uIsletRadius[HALL] * 0.42, rim + (wide - 0.5) * 2.0);

  // ---- the pattern: cream marble, teal mosaic, brass between them ----
  vec3 m = motif(lp, aa);
  float teal = m.x;
  float tone = m.y;
  float brass = m.z;

  // the ring one fights in, with letters between two lines of brass
  float ringW = 0.36 + uArenaR * 0.02;
  float ring = abs(dc - uArenaR);
  float inRing = fill(ring - ringW, aa);
  teal = mix(teal, 0.0, inRing);
  tone = mix(tone, 0.03, inRing);
  brass = max(brass * (1.0 - inRing), lineAt(ring - ringW, 0.028, aa));
  float count = floor(uArenaR * TAU / 0.9);
  float la = atan(lp.y, lp.x) / TAU * count;
  float li = floor(la);
  vec2 lv = vec2((la - li - 0.5) * 0.9, dc - uArenaR) / (ringW * 2.0 + 0.16);
  float letter = glyph(lv, forestHash(vec2(li, 4.0)), 0.05, aa * 1.4) * step(0.16, forestHash(vec2(li, 9.0)));

  // a border of running waves along the wall
  float border = fill(abs(rim - 1.75) - 0.72, aa);
  float bx = vRim.y / 1.5;
  vec2 bv = vec2(fract(bx) - 0.5, (1.75 - rim) / 1.44);
  float spiral = length(bv - vec2(0.08, 0.02));
  float curlA = atan(bv.y - 0.02, bv.x - 0.08);
  float crest = 0.5 + 0.5 * sin(spiral * 17.0 + curlA);
  float waveTop = -0.16 + 0.24 * sin(bx * TAU);
  float wave = max(step(bv.y, waveTop) * 0.0, smoothstep(0.42, 0.58, crest) * (1.0 - smoothstep(0.3, 0.42, spiral)));
  wave = max(wave, fill(bv.y + 0.34, 0.03));
  teal = mix(teal, 1.0 - wave * 0.86, border);
  tone = mix(tone, 0.0, border);
  brass = max(brass * (1.0 - border), lineAt(abs(rim - 1.75) - 0.72, 0.03, aa));
  brass *= 1.0 - fill(rim - 0.2, aa);

  vec3 cream = mix(${glslHex(0xc3b49f)}, ${glslHex(0xd5c8b2)}, smoothstep(0.25, 0.75, wide));
  float vein = abs(forestFbm(p * 0.62 + vec2(4.0, 9.0)) * 2.0 - 1.0);
  cream = mix(cream, ${glslHex(0xa09383)}, (1.0 - smoothstep(0.0, 0.07, vein)) * 0.3);
  cream = mix(cream, ${glslHex(0xc9a688)}, smoothstep(0.56, 0.8, mid) * 0.2);
  vec3 sea = mix(${glslHex(0x4f8d8d)}, ${glslHex(0x64a098)}, smoothstep(0.3, 0.7, mid));

  // large quiet slabs in the marble
  #if HALL == 2
    vec2 sq = vec2(lp.x / 2.6 + 0.5 * mod(floor(lp.y / 2.3), 2.0), lp.y / 2.3);
    vec2 sm = abs(fract(sq) - 0.5) * vec2(2.6, 2.3);
    float joint = min(1.3 - sm.x, 1.15 - sm.y);
    vec2 slab = floor(sq);
  #elif HALL == 0
    vec2 sq = forestRot(forestRot(lp)) / 2.4;
    vec2 sm = abs(fract(sq) - 0.5) * 2.4;
    float joint = 1.2 - max(sm.x, sm.y);
    vec2 slab = floor(sq);
  #else
    float rr = dc / 2.35;
    float rk = floor(rr);
    float n = max(6.0, floor(rk * 1.05 + 1.5) * 6.0);
    float sa = (atan(lp.y, lp.x) / TAU + 0.5) * n + rk * 0.5;
    float joint = min(0.5 - abs(fract(rr) - 0.5), (0.5 - abs(fract(sa) - 0.5)) * TAU * dc / n / 2.35) * 2.35;
    vec2 slab = vec2(rk, floor(sa));
  #endif
  float sh = forestHash(slab + 3.0);
  cream *= 0.955 + 0.09 * sh;
  float jointLine = 1.0 - smoothstep(0.012, 0.03 + aa, joint);
  cream *= 1.0 - jointLine * 0.2;
  cream *= 1.0 + (smoothstep(0.03, 0.07, joint) - smoothstep(0.08, 0.2, joint)) * 0.05;

  // little stones of the mosaic, each its own shade
  vec2 tq = p / 0.27;
  vec2 tid = floor(tq);
  vec2 tv = abs(tq - tid - 0.5);
  float th = forestHash(tid + 21.0);
  float grout = smoothstep(0.38, 0.47, max(tv.x, tv.y)) * (1.0 - smoothstep(0.03, 0.08, aa));
  vec3 stones = sea * (0.87 + 0.24 * th);
  stones = mix(stones, ${glslHex(0x8fbcae)}, step(0.86, th) * 0.6);
  stones = mix(stones, ${glslHex(0x4d8488)}, (1.0 - step(0.1, th)) * 0.5);
  stones *= 1.0 - grout * 0.16;

  vec3 col = mix(cream, stones, clamp(teal, 0.0, 1.0));
  col *= 1.0 + tone;

  // the letters settle into the ring when the ink is gone
  col = mix(col, mix(${glslHex(0x9a9486)}, ${glslHex(0x3f7f80)}, lb), letter * inRing * mix(0.35, 0.8, lb));

  // ---- stones that came loose, with sand in the gaps ----
  float loose = forestFbm((tid + 0.5) * 0.27 * 0.42 + 17.0) + (th - 0.5) * 0.09;
  float gone = smoothstep(0.655, 0.665, loose + wild * 0.1 - 0.085);
  float sandy = smoothstep(0.6, 0.74, loose + wild * 0.14 - 0.07 + (fine - 0.5) * 0.06);
  vec3 sand = mix(${glslHex(0xb6a888)}, ${glslHex(0xcabd9f)}, forestNoise(p * vec2(1.6, 3.4) + wide * 6.0));
  sand *= 0.95 + 0.1 * forestNoise(p * 24.0);
  col = mix(col, sand, sandy * 0.32);
  col = mix(col, sand * (0.95 + 0.05 * (1.0 - smoothstep(0.2, 0.42, max(tv.x, tv.y)))), gone * 0.9);
  brass *= 1.0 - gone;

  // ---- brass ----
  float worn = 0.62 + 0.38 * smoothstep(0.3, 0.6, forestFbm(p * 1.1 + 4.0));
  vec3 metal = mix(${glslHex(0x9a8156)}, ${glslHex(0xc89c4e)}, lb) * (0.85 + 0.3 * fine);
  col = mix(col, metal, brass * worn);
  float glint = pow(max(0.0, sin(p.x * 0.7 + p.y * 1.1 - uTime * 0.7 + mid * 5.0)), 24.0);
  groundGlow += ${glslHex(0xffd98a)} * brass * worn * lb * (0.05 + 0.4 * glint);

  // ---- the runner: faded coral, two cream lines, threadbare in places ----
  vec2 pa = pathAt(p);
  float fray = (forestNoise(p * 9.0) - 0.5) * 0.05;
  float rug = fill(pa.x - ${(PATH_WIDTH * 0.5).toFixed(2)} + fray, aa);
  if (rug > 0.001) {
    float weave = 0.93 + 0.1 * sin(pa.y * 34.0) * (1.0 - smoothstep(0.03, 0.07, aa));
    vec3 cloth = mix(${glslHex(0xad7264)}, ${glslHex(0xbd8170)}, forestFbm(p * 0.9)) * weave;
    float dia = abs(fract(pa.y / 1.3) - 0.5) * 1.3 + pa.x * 0.9;
    cloth = mix(cloth, ${glslHex(0x9a6460)}, fill(dia - 0.34, aa + 0.02) * 0.55);
    cloth = mix(cloth, ${glslHex(0xd2bd98)}, lineAt(pa.x - 0.76, 0.03, aa) * 0.85);
    cloth = mix(cloth, ${glslHex(0x6f8f88)}, lineAt(pa.x - 0.86, 0.045, aa) * 0.7);
    float bare = smoothstep(0.6, 0.72, forestFbm(p * 0.8 + 31.0));
    col = mix(col, mix(cloth, col, bare * 0.55), rug);
  }
  col *= 1.0 - (1.0 - smoothstep(0.0, 0.16, abs(pa.x - ${(PATH_WIDTH * 0.5 + 0.06).toFixed(2)}))) * 0.09;

  // ---- shade where things stand, and under the wall ----
  float damp = 0.0;
  for (int k = 0; k < SPOT_COUNT; k++) {
    damp = max(damp, 1.0 - smoothstep(uSpots[k].z * 0.8, uSpots[k].z + 0.6, distance(p, uSpots[k].xy)));
  }
  col *= 1.0 - damp * 0.24;
  col *= 1.0 - (1.0 - smoothstep(0.0, 0.9, rim)) * 0.2;

  // ---- fire, puddles, sparks ----
  vec4 surf = uSurfaceLive > 0.5 ? surfaceState(p) : vec4(0.0);
  if (surf.r > 0.2 || surf.g > 0.2 || surf.a > 0.015) {
    float charMask = smoothstep(0.12, 0.5, surf.a + (mid - 0.5) * 0.18);
    col = mix(col, ${glslHex(0x3c3438)} * (0.75 + 0.45 * fine), charMask * 0.55);
    float heat = smoothstep(0.35, 0.85, surf.r);
    vec2 fq = forestRot(p) + 0.5 * vec2(sin(p.y * 1.7 + uTime * 1.3), sin(p.x * 1.9 - uTime * 1.1));
    float vein2 = 1.0 - abs(forestNoise(fq * 1.3 + vec2(0.0, -uTime * 0.35)) * 2.0 - 1.0);
    float ember = smoothstep(0.78, 0.97, vein2);
    col = mix(col, ${glslHex(0x3a2028)}, heat * 0.6);
    groundGlow += ${glslHex(0xe0662e)} * ember * heat * 0.7;

    float puddle = smoothstep(0.25, 0.32, surf.g + (forestNoise(p * 1.4) - 0.5) * 0.08);
    if (puddle > 0.001) {
      float ripple = smoothstep(0.86, 0.97, 0.5 + 0.5 * sin(dc * 4.6 + forestNoise(p * 0.9) * 5.6 - uTime * 1.9));
      vec3 water = mix(${glslHex(0x1f5d80)}, ${glslHex(0x3a93b8)}, 0.4 + 0.4 * forestNoise(p * 1.7 + uTime * 0.12));
      water = mix(water, ${glslHex(0xcfeef2)}, ripple * 0.36);
      if (surf.b > 0.03) {
        float t = floor(uTime * 10.0);
        float ridge = 1.0 - abs(forestNoise(p * 3.6 + vec2(t * 0.73, t * 0.41)) * 2.0 - 1.0);
        float arc = smoothstep(0.94, 0.99, ridge) * surf.b * (0.6 + 0.4 * sin(uTime * 22.0 + p.x * 3.0));
        water = mix(water, ${glslHex(0xfff0c0)}, clamp(arc, 0.0, 1.0));
        groundGlow += ${glslHex(0xffd166)} * clamp(arc, 0.0, 1.0) * 0.85;
      }
      groundGlow += water * puddle * 0.1;
      col = mix(col, water, puddle * 0.88);
    }
  }

  // ---- sick: ink stains, and lines of writing that crawl like ants ----
  vec3 sick = archiveTint(col, 0.0) * 1.16;
  if (lb < 0.995) {
    float stain = smoothstep(0.5, 0.74, forestFbm(p * 0.24 + vec2(uTime * 0.012, 6.0)));
    sick *= 1.0 - stain * 0.13;
    vec2 flow = vec2(p.x * 0.97 + p.y * 0.24, p.y * 0.97 - p.x * 0.24) * 1.25;
    flow.y += 0.7 * sin(flow.x * 0.22 + 1.0) + 0.5 * sin(flow.x * 0.09);
    float ink = handwriting(flow, uTime * 0.16, aa * 1.2);
    ink *= smoothstep(0.42, 0.56, forestFbm(p * 0.19 + vec2(3.0, uTime * 0.01)));
    sick = mix(sick, ${glslHex(0x2f5058)}, ink * 0.46 * (1.0 - lb));
  }

  // ---- healed: sun and water dance over everything ----
  float sun = caustics(p * 0.82, uTime);
  float pools = smoothstep(0.34, 0.7, forestFbm(p * 0.13 + vec2(uTime * 0.012, 2.0)));
  vec3 healed = col * mix(vec3(0.88, 0.96, 1.0), vec3(1.09, 1.07, 1.02), pools);
  healed *= 1.0 + sun * (0.1 + 0.2 * pools) * (0.6 + 0.4 * wild) * (1.0 - 0.5 * uNight);
  healed = mix(healed, healed * vec3(0.78, 0.95, 1.02), (1.0 - smoothstep(0.5, 5.0, rim)) * 0.7);
  #if HALL == 4
  {
    // the great round window lies on the floor as light
    vec2 wv = (lp - vec2(1.2, -5.0)) * vec2(1.0, 0.86);
    wv.x += wv.y * 0.18;
    float wr = length(wv);
    float bars = min(abs(wv.x), abs(wv.y));
    bars = min(bars, abs(wr - 3.4));
    float pane = (1.0 - smoothstep(6.5, 7.1, wr)) * smoothstep(0.08, 0.3, bars);
    healed *= 1.0 + pane * mix(vec3(0.05, 0.1, 0.11), vec3(0.44, 0.28, 0.06), uDawn);
  }
  #endif
  healed = mix(healed, healed * vec3(1.17, 1.05, 0.87), uDawn * 0.85);
  if (uNight > 0.01) {
    // corrections in red, all over the floor
    vec2 flow = vec2(p.x * 0.99 + p.y * 0.12, p.y * 0.99 - p.x * 0.12) * 0.92;
    flow.y += 0.4 * sin(flow.x * 0.2 + 1.0);
    float ink = handwriting(flow, 0.0, aa * 1.2) * smoothstep(0.56, 0.66, forestFbm(p * 0.2 + 3.0));
    // here and there a whole line is struck through
    float row = floor(flow.y);
    float cut = lineAt(flow.y - row - 0.46 + 0.03 * sin(flow.x * 2.0), 0.03, aa) * step(0.8, forestNoise(vec2(flow.x * 0.16, row * 5.0)));
    healed = mix(healed, ${glslHex(0xb01a38)}, max(ink * 0.5, cut * 0.6) * uNight);
    groundGlow += ${glslHex(0xc01830)} * max(ink * 0.04, cut * 0.08) * uNight;
  }
  for (int k = 0; k < LAMP_COUNT; k++) {
    float reach = 1.0 - smoothstep(0.0, uLamp[k].z, distance(p, uLamp[k].xy));
    float lit = reach * reach * uLamp[k].w;
    healed += col * vec3(0.62, 0.4, 0.1) * lit * (1.0 + 3.2 * uNight);
    sick += col * vec3(0.26, 0.2, 0.1) * lit;
  }
  // the healing wave runs outwards with a bright edge
  float front = lbRaw * (1.0 - lbRaw) * 4.0;
  groundGlow += ${glslHex(0x9fe6e0)} * front * 0.1;
  return mix(sick, healed, lb);
}
`;

export function createArchiveFloor(
  def: ArchiveIsletDef,
  field: SurfaceField,
  quality: 'high' | 'low',
  /** Warm lights by the ground: x, z, reach, strength. */
  lamps: readonly THREE.Vector4[]
): ArchiveFloorView {
  const surfaceData = new Uint8Array(field.size * field.size * 4);
  const surfaceTexture = new THREE.DataTexture(surfaceData, field.size, field.size, THREE.RGBAFormat);
  surfaceTexture.minFilter = THREE.LinearFilter;
  surfaceTexture.magFilter = THREE.LinearFilter;
  surfaceTexture.needsUpdate = true;
  const surfaceLive = { value: 0 };

  const ground = new THREE.Mesh(
    hallGeometry(def, quality === 'high' ? 144 : 88, quality === 'high' ? 8 : 5),
    createGroundMaterial(def, field, surfaceTexture, surfaceLive, lamps)
  );
  ground.position.set(def.x, 0, def.z);
  ground.receiveShadow = true;
  ground.renderOrder = GROUND_ORDER;
  ground.name = `archive_ground_${def.index}`;

  const rim = new THREE.Mesh(buildRim(def, quality), createPropMaterial({ islet: def.index }));
  rim.position.set(def.x, 0, def.z);
  rim.receiveShadow = true;
  rim.name = `archive_rim_${def.index}`;
  return { ground, rim, surfaceTexture, surfaceData, surfaceLive };
}
