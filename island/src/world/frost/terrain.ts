import * as THREE from 'three';
import { GROUND_ORDER } from '../drawOrder.ts';
import { NOISE_TEXTURE_UNIFORM } from '../noiseTexture.ts';
import type { FrostIsletDef, PathSeg } from './layout.ts';
import {
  FROST_CURIO,
  FROST_ECHO,
  FROST_LANDMARKS,
  FROST_PATHS,
  FROST_ROCKS,
  FROST_SNOWMAN,
  PATH_WIDTH,
  boundaryRadius,
  pathSegmentsFor,
} from './layout.ts';
import type { SurfaceField } from '../surfaces.ts';
import { FROST_UNIFORMS, frostBloomUniformDecl, frostFunctions, frostNoiseGLSL, glslHex } from './uniforms.ts';
import { createFrostToonMaterial } from './toon.ts';
import { getGradientMap } from '../toon.ts';
import { mulberry32, smoothstep } from '../noise.ts';
import { rimPieces } from './rim.ts';

export interface FrostTerrainView {
  ground: THREE.Mesh;
  lip: THREE.Mesh;
  rock: THREE.Mesh;
  surfaceTexture: THREE.DataTexture;
  surfaceData: Uint8Array;
  /** 1 while anything on the islet burns, is burnt or is wet; the shader skips all of it at 0. */
  surfaceLive: THREE.IUniform<number>;
  groundMaterial: THREE.MeshToonMaterial;
}

function buildGroundGeometry(def: FrostIsletDef, quality: 'high' | 'low'): THREE.BufferGeometry {
  const spacing = quality === 'high' ? 0.72 : 1.24;
  const segs = Math.min(240, Math.max(44, Math.ceil((Math.PI * 2 * def.radius) / spacing)));
  const rings = Math.min(52, Math.max(8, Math.ceil((def.radius * 1.14) / spacing)));
  const verts: number[] = [0, 0, 0];
  const indices: number[] = [];
  for (let r = 1; r <= rings; r++) {
    const rf = r / rings;
    for (let s = 0; s < segs; s++) {
      const ang = (s / segs) * Math.PI * 2;
      const R = boundaryRadius(def.index, ang);
      const rr = R * rf;
      verts.push(Math.cos(ang) * rr, 0, Math.sin(ang) * rr);
    }
  }
  for (let s = 0; s < segs; s++) {
    const a = 1 + s;
    const b = 1 + ((s + 1) % segs);
    indices.push(0, b, a);
  }
  for (let r = 1; r < rings; r++) {
    const base0 = 1 + (r - 1) * segs;
    const base1 = 1 + r * segs;
    for (let s = 0; s < segs; s++) {
      const s1 = (s + 1) % segs;
      const a = base0 + s;
      const b = base0 + s1;
      const c = base1 + s;
      const d = base1 + s1;
      indices.push(a, b, c, b, d, c);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function buildLipGeometry(def: FrostIsletDef, quality: 'high' | 'low'): THREE.BufferGeometry {
  const pos: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  const rnd = mulberry32(5100 + def.index * 89);
  const spacing = quality === 'high' ? 0.52 : 0.92;
  const tmp = new THREE.Color();
  const rowCols = [0xe9f1fb, 0xf4f8ff, 0xdae6f6, 0xc6d6ee, 0x8ea3d0, 0x7489bc, 0x5d71a6, 0x4b5d90].map(
    (h) => new THREE.Color(h)
  );
  const rowRMul = [0.99, 1.0, 1.008, 1.012, 1.008, 1.0, 0.985, 0.955];
  const rowY = [0.026, 0.07, 0.058, 0.008, -0.11, -0.27, -0.46, -0.62];
  const rowReach = [0, 0.35, 0.8, 1.0, 0.9, 0.45, 0, 0];

  const pushColumn = (ang: number, reach: number, taper: number, bump: number, rows: number[]): void => {
    const R = boundaryRadius(def.index, ang);
    for (let r = 0; r < rowRMul.length; r++) {
      const rr = R * rowRMul[r]! + reach * rowReach[r]! * taper;
      const yy = rowY[r]! + bump * (r < 4 ? 1 : 0.4) - (r >= 6 ? 0.08 * bump : 0);
      pos.push(Math.cos(ang) * rr, yy, Math.sin(ang) * rr);
      tmp.copy(rowCols[r]!).multiplyScalar(0.94 + 0.1 * rnd());
      col.push(tmp.r, tmp.g, tmp.b);
    }
    void rows;
  };

  for (const piece of rimPieces(def)) {
    if (piece.kind !== 0) continue;
    const Rm = boundaryRadius(def.index, piece.mid);
    const arc = (piece.a1 - piece.a0) * Rm;
    const cols = Math.max(4, Math.ceil(arc / spacing));
    const rows = rowRMul.length;
    const base = pos.length / 3;
    for (let i = 0; i <= cols; i++) {
      const s = i / cols;
      const ang = piece.a0 + (piece.a1 - piece.a0) * s;
      const taper = Math.min(1, smoothstep(0.0, 0.14, s)) * Math.min(1, smoothstep(0.0, 0.14, 1 - s));
      const lump =
        0.82 +
        0.18 * Math.sin(ang * 11 + def.phase) * Math.sin(ang * 4.3 + piece.seed * 9) +
        0.08 * Math.sin(ang * 23 + piece.seed * 5);
      const reach = piece.reach * lump;
      const bump = 0.022 * lump;
      pushColumn(ang, reach, taper, bump, rowY);
    }
    for (let i = 0; i < cols; i++) {
      for (let r = 0; r < rows - 1; r++) {
        const a = base + i * rows + r;
        const b = base + (i + 1) * rows + r;
        const c = base + i * rows + r + 1;
        const d = base + (i + 1) * rows + r + 1;
        idx.push(a, b, c, b, d, c);
      }
    }
  }

  // dark slate skirt under the lip down to the rock body
  const segs = quality === 'high' ? 64 : 36;
  const skirtRows: [number, number][] = [
    [1.0, -0.55],
    [1.018, -1.05],
    [1.03, -1.75],
    [1.005, -2.55],
    [0.94, -3.2],
    [0.86, -3.75],
  ];
  const skirtCols = [0x4d5688, 0x434b7c, 0x3a4270, 0x333a64, 0x2d335c, 0x272c50].map((h) => new THREE.Color(h));
  const skirtBase = pos.length / 3;
  for (let r = 0; r < skirtRows.length; r++) {
    const [mul, y] = skirtRows[r]!;
    for (let s2 = 0; s2 < segs; s2++) {
      const a0 = (s2 / segs) * Math.PI * 2;
      const R0 = boundaryRadius(def.index, a0);
      const wob = 1 + 0.03 * Math.sin(a0 * 7 + def.phase * 2);
      pos.push(Math.cos(a0) * R0 * mul * wob, y, Math.sin(a0) * R0 * mul * wob);
      tmp
        .copy(skirtCols[Math.min(r, skirtCols.length - 1)]!)
        .multiplyScalar(0.92 + 0.14 * Math.sin(a0 * 3 + def.phase));
      col.push(tmp.r, tmp.g, tmp.b);
    }
  }
  for (let r = 0; r < skirtRows.length - 1; r++) {
    for (let s2 = 0; s2 < segs; s2++) {
      const s1 = (s2 + 1) % segs;
      const a = skirtBase + r * segs + s2;
      const b = skirtBase + r * segs + s1;
      const c = skirtBase + (r + 1) * segs + s2;
      const d = skirtBase + (r + 1) * segs + s1;
      idx.push(a, b, c, b, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

function buildIcicle(
  buf: { pos: number[]; col: number[]; idx: number[] },
  x: number,
  y: number,
  z: number,
  len: number,
  rad: number,
  cTop: THREE.Color,
  cTip: THREE.Color,
  seed: number
): void {
  const sides = 5;
  const rings = 3;
  const base = buf.pos.length / 3;
  for (let k = 0; k <= rings; k++) {
    const t = k / rings;
    const rr = rad * Math.pow(1 - t, 0.72) * (1 + 0.08 * Math.sin(k * 2 + seed));
    const yy = y - len * t;
    for (let s = 0; s < sides; s++) {
      const a = (s / sides) * Math.PI * 2 + seed;
      buf.pos.push(x + Math.cos(a) * rr, yy, z + Math.sin(a) * rr);
      const c = cTop
        .clone()
        .lerp(cTip, t)
        .multiplyScalar(0.86 + 0.16 * Math.sin(a * 2 + seed));
      buf.col.push(c.r, c.g, c.b);
    }
  }
  for (let k = 0; k < rings; k++) {
    for (let s = 0; s < sides; s++) {
      const s1 = (s + 1) % sides;
      const a = base + k * sides + s;
      const b = base + k * sides + s1;
      const c = base + (k + 1) * sides + s;
      const d = base + (k + 1) * sides + s1;
      buf.idx.push(a, b, c, b, d, c);
    }
  }
  const tipI = buf.pos.length / 3;
  buf.pos.push(x, y - len - 0.22, z);
  buf.col.push(cTip.r, cTip.g, cTip.b);
  const last = base + rings * sides;
  for (let s = 0; s < sides; s++) buf.idx.push(last + s, last + ((s + 1) % sides), tipI);
}

function buildRockGeometry(def: FrostIsletDef, quality: 'high' | 'low'): THREE.BufferGeometry {
  const segs = quality === 'high' ? 44 : 26;
  const layers = quality === 'high' ? 9 : 6;
  const verts: number[] = [];
  const cols: number[] = [];
  const indices: number[] = [];
  const cTop = new THREE.Color(0x5a5488);
  const cMid = new THREE.Color(0x433d70);
  const cDeep = new THREE.Color(0x2c2854);
  const cGlint = new THREE.Color(0x7f76b0);
  const rowCount = layers * 2;
  for (let r = 0; r < rowCount; r++) {
    const layer = Math.floor(r / 2);
    const isBottom = r % 2 === 1;
    const t = isBottom ? Math.min(0.992, (layer + 0.82) / layers) : layer / layers;
    const y = -3.5 - t * def.depth;
    const tierMul = 0.9 + 0.17 * Math.abs(Math.sin(layer * 2.31 + def.phase));
    const taper = Math.pow(1 - t, 0.64);
    const shelf = isBottom ? 0.77 : 1.03;
    for (let s = 0; s < segs; s++) {
      const ang = (s / segs) * Math.PI * 2;
      const R = boundaryRadius(def.index, ang);
      const rockNoise =
        1 +
        0.085 * Math.sin(ang * 4 + layer * 1.7 + def.phase) +
        0.05 * Math.sin(ang * 7 - layer * 2.3) +
        0.03 * Math.sin(ang * 11 + layer * 0.9);
      const driftX = Math.sin(layer * 1.3 + def.phase) * 0.1 * t * t * def.radius;
      const driftZ = Math.cos(layer * 1.1 + def.phase) * 0.08 * t * t * def.radius;
      const rr = Math.max(0.02, R * 1.02 * taper * shelf * tierMul * rockNoise);
      verts.push(Math.cos(ang) * rr + driftX, y + (isBottom ? -0.22 : 0), Math.sin(ang) * rr + driftZ);
      const c = cTop.clone().lerp(cMid, Math.min(1, t * 1.12));
      c.lerp(cDeep, Math.max(0, t - 0.45) * 1.12);
      if (layer % 2 === 1) c.multiplyScalar(0.82);
      else c.multiplyScalar(1.05);
      c.multiplyScalar(0.9 + 0.16 * Math.abs(Math.sin(ang * 2.5 + layer + def.phase)));
      const facet = Math.sin(ang * 3.0 + layer * 4.1 + def.phase);
      if (!isBottom && facet > 0.66) c.lerp(cGlint, 0.34);
      cols.push(c.r, c.g, c.b);
    }
  }
  for (let r = 0; r < rowCount - 1; r++) {
    for (let s = 0; s < segs; s++) {
      const s1 = (s + 1) % segs;
      const a = r * segs + s;
      const b = r * segs + s1;
      const c = (r + 1) * segs + s;
      const d = (r + 1) * segs + s1;
      indices.push(a, b, c, b, d, c);
    }
  }
  const tip = verts.length / 3;
  verts.push(Math.sin(def.phase) * 0.8, -3.5 - def.depth - 1.4, Math.cos(def.phase * 1.4) * 0.8);
  cols.push(cDeep.r, cDeep.g, cDeep.b);
  const last = (rowCount - 1) * segs;
  for (let s = 0; s < segs; s++) {
    const s1 = (s + 1) % segs;
    indices.push(last + s, last + s1, tip);
  }

  const rnd = mulberry32(910 + def.index * 61);
  const fangCount = quality === 'high' ? 8 : 4;
  for (let f = 0; f < fangCount; f++) {
    const ang = rnd() * Math.PI * 2;
    const rr = boundaryRadius(def.index, ang) * (0.28 + rnd() * 0.36);
    const fx = Math.cos(ang) * rr;
    const fz = Math.sin(ang) * rr;
    const topY = -3.7 - rnd() * 1.7;
    const len = 2.0 + rnd() * 3.0;
    const rad = 0.55 + rnd() * 0.6;
    const sides = 6;
    const base = verts.length / 3;
    const rings = 3;
    for (let k = 0; k <= rings; k++) {
      const tt = k / rings;
      const y = topY - len * tt;
      const r2 = rad * (1 - tt * 0.76) * (1 + 0.08 * Math.sin(k * 2 + f));
      for (let s = 0; s < sides; s++) {
        const a = (s / sides) * Math.PI * 2 + f;
        verts.push(fx + Math.cos(a) * r2, y, fz + Math.sin(a) * r2);
        const cc = cMid
          .clone()
          .lerp(cDeep, tt)
          .multiplyScalar(0.86 + 0.14 * Math.sin(a * 2 + f));
        cols.push(cc.r, cc.g, cc.b);
      }
    }
    for (let k = 0; k < rings; k++) {
      for (let s = 0; s < sides; s++) {
        const s1 = (s + 1) % sides;
        const a = base + k * sides + s;
        const b = base + k * sides + s1;
        const c = base + (k + 1) * sides + s;
        const d = base + (k + 1) * sides + s1;
        indices.push(a, b, c, b, d, c);
      }
    }
    const tipI = verts.length / 3;
    verts.push(fx, topY - len - 0.25, fz);
    cols.push(cDeep.r, cDeep.g, cDeep.b);
    const lastRing = base + rings * sides;
    for (let s = 0; s < sides; s++) indices.push(lastRing + s, lastRing + ((s + 1) % sides), tipI);
  }

  // Icicles under the front lip, kept below the walkable deck.
  const ic = { pos: verts, col: cols, idx: indices };
  const icicleCount = quality === 'high' ? 18 : 9;
  const cIcTop = new THREE.Color(0xb6cce8);
  const cIcTip = new THREE.Color(0x7e9ccd);
  for (let k = 0; k < icicleCount; k++) {
    const ang = -Math.PI * 0.15 + (k / (icicleCount - 1)) * (Math.PI * 1.3) + (rnd() - 0.5) * 0.08;
    const R = boundaryRadius(def.index, ang) * 1.012;
    const x = Math.cos(ang) * R;
    const z = Math.sin(ang) * R;
    buildIcicle(ic, x, -1.15, z, 0.9 + rnd() * 1.5, 0.22 + rnd() * 0.2, cIcTop, cIcTip, k * 1.7 + def.phase);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function segVec4(items: readonly PathSeg[]): THREE.Vector4[] {
  const out: THREE.Vector4[] = [];
  for (let i = 0; i < 7; i++) {
    const s = items[i];
    out.push(s ? new THREE.Vector4(s.ax, s.az, s.bx, s.bz) : new THREE.Vector4(0, 0, 0, 0));
  }
  return out;
}

function createGroundMaterial(
  def: FrostIsletDef,
  field: SurfaceField,
  driftSpots: readonly { x: number; z: number; r: number }[]
): {
  mat: THREE.MeshToonMaterial;
  texture: THREE.DataTexture;
  data: Uint8Array;
  surfaceLive: THREE.IUniform<number>;
} {
  const data = new Uint8Array(field.size * field.size * 4);
  const texture = new THREE.DataTexture(data, field.size, field.size, THREE.RGBAFormat);
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;

  const extent = field.size * field.cell;
  const segs = pathSegmentsFor(def.index).slice(0, 7);
  const pathVecs = segVec4(segs);
  const drifts: THREE.Vector3[] = [];
  for (let k = 0; k < 12; k++) {
    const d = driftSpots[k];
    drifts.push(d ? new THREE.Vector3(d.x, d.z, d.r) : new THREE.Vector3(0, 0, 0));
  }
  const isBasalt = def.index === 0;

  const surfaceLive = { value: 0 };
  const mat = new THREE.MeshToonMaterial({ color: 0xffffff, gradientMap: getGradientMap() });
  const uniforms: Record<string, THREE.IUniform> = {
    uTime: FROST_UNIFORMS.uTime,
    uClock: FROST_UNIFORMS.uClock,
    uCenter: FROST_UNIFORMS.uCenter,
    uIsletRadius: FROST_UNIFORMS.uIsletRadius,
    uBloom: FROST_UNIFORMS.uBloom,
    uSkyBloom: FROST_UNIFORMS.uSkyBloom,
    uSkyTime: FROST_UNIFORMS.uSkyTime,
    uWindDir: FROST_UNIFORMS.uWindDir,
    uWindStrength: FROST_UNIFORMS.uWindStrength,
    uIsletIndex: { value: def.index },
    uSurface: { value: texture },
    uSurfaceLive: surfaceLive,
    uSurfMin: { value: new THREE.Vector2(field.minX, field.minZ) },
    uSurfInv: { value: 1 / extent },
    uSurfTexel: { value: 1 / field.size },
    uArenaR: { value: def.arenaRadius },
    uClearR: { value: def.clearRadius },
    uIsBoss: { value: def.index === 4 ? 1 : 0 },
    uIsLake: { value: def.index === 3 ? 1 : 0 },
    uPathSegs: { value: pathVecs },
    uPathCount: { value: segs.length },
    uPathWidth: { value: PATH_WIDTH },
    uDrifts: { value: drifts },
    uBasalt: { value: new THREE.Vector3(FROST_LANDMARKS.basalt.x, FROST_LANDMARKS.basalt.z, FROST_LANDMARKS.basalt.r) },
    uFootprint: {
      value: new THREE.Vector3(
        FROST_LANDMARKS.footprint.x,
        FROST_LANDMARKS.footprint.z,
        FROST_LANDMARKS.footprint.angle
      ),
    },
    uHasBasalt: { value: isBasalt ? 1 : 0 },
  };

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uNoiseTex = NOISE_TEXTURE_UNIFORM;
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vWPos;
${frostNoiseGLSL}
float frostGroundLift(vec2 p) {
  float n = frostFbm(frostRot2(p) * 0.42 + vec2(0.37, 0.11));
  float grain = frostNoise(p * 1.7 + vec2(4.1, 2.3));
  return (n - 0.5) * 0.05 + (grain - 0.5) * 0.014;
}`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
{
  vec2 gp = (modelMatrix * vec4(transformed, 1.0)).xz;
  transformed.y += frostGroundLift(gp);
}`
      )
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
{
  vec4 wp = modelMatrix * vec4(transformed, 1.0);
  vWPos = wp.xyz;
}`
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
${frostBloomUniformDecl}
uniform int uIsletIndex;
uniform sampler2D uSurface;
uniform float uSurfaceLive;
uniform vec2 uSurfMin;
uniform float uSurfInv;
uniform float uSurfTexel;
uniform float uArenaR;
uniform float uClearR;
uniform float uIsBoss;
uniform float uIsLake;
uniform vec4 uPathSegs[7];
uniform int uPathCount;
uniform float uPathWidth;
uniform vec3 uDrifts[12];
uniform vec3 uBasalt;
uniform vec3 uFootprint;
uniform float uHasBasalt;
varying vec3 vWPos;
vec3 frostGroundGlow = vec3(0.0);
${frostNoiseGLSL}
${frostFunctions}
${groundFunctions()}
`
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
diffuseColor.rgb = frostGround(vWPos.xz, frostGroundGlow);`
      )
      .replace(
        'vec3 outgoingLight = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse + totalEmissiveRadiance;',
        `vec3 outgoingLight = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse + totalEmissiveRadiance;
outgoingLight += frostGroundGlow;`
      );
  };
  mat.customProgramCacheKey = () => `frost_ground_${def.index}`;
  return { mat, texture, data, surfaceLive };
}

function groundFunctions(): string {
  return /* glsl */ `
float sdRoundBox(vec2 p, vec2 b, float r) {
  vec2 q = abs(p) - b + r;
  return min(max(q.x, q.y), 0.0) + length(max(q, 0.0)) - r;
}

float frostPathSegInfo(vec2 p, out float along, out float lat) {
  float best = 100.0;
  along = 0.0;
  lat = 0.0;
  for (int k = 0; k < 7; k++) {
    if (k >= uPathCount) break;
    vec2 a = uPathSegs[k].xy;
    vec2 b = uPathSegs[k].zw;
    vec2 ba = b - a;
    float h = clamp(dot(p - a, ba) / max(dot(ba, ba), 0.0001), 0.0, 1.0);
    vec2 closest = a + ba * h;
    float d = length(p - closest);
    if (d < best) {
      best = d;
      vec2 T = normalize(ba + vec2(0.00001, 0.0));
      vec2 N = vec2(-T.y, T.x);
      along = h * length(ba);
      lat = dot(p - closest, N);
    }
  }
  return best;
}

vec4 frostSurface(vec2 p) {
  vec2 suv = (p - uSurfMin) * uSurfInv;
  vec2 warp = vec2(frostNoise(frostRot2(p) * 0.75 + vec2(2.3, 5.1)), frostNoise(frostRot2(p) * 0.75 + vec2(8.7, 1.9))) - 0.5;
  suv += warp * uSurfTexel * 2.2;
  float o = uSurfTexel * 0.85;
  vec4 s = texture2D(uSurface, suv) * 4.0;
  s += (texture2D(uSurface, suv + vec2(o, 0.0)) + texture2D(uSurface, suv - vec2(o, 0.0))
      + texture2D(uSurface, suv + vec2(0.0, o)) + texture2D(uSurface, suv - vec2(0.0, o))) * 2.0;
  s += texture2D(uSurface, suv + vec2(o, o)) + texture2D(uSurface, suv + vec2(-o, o))
     + texture2D(uSurface, suv + vec2(o, -o)) + texture2D(uSurface, suv + vec2(-o, -o));
  return s / 16.0;
}

const vec2 FROST_WIND = vec2(0.82, 0.57);
const vec2 FROST_LIGHT = vec2(-0.628, 0.778);

float frostPlate(vec2 p, out vec2 cellId, out vec2 toCenter) {
  vec2 q = p / 3.15;
  vec2 ip = floor(q);
  vec2 fp = fract(q);
  float f1 = 9.0;
  float f2 = 9.0;
  vec2 bestId = vec2(0.0);
  vec2 bestC = vec2(0.0);
  for (int j = -1; j <= 1; j++) {
    for (int i = -1; i <= 1; i++) {
      vec2 g = vec2(float(i), float(j));
      vec2 o = vec2(frostHash21(ip + g + 17.3), frostHash21(ip + g + 41.7));
      vec2 c = g + o * 0.84 + 0.08;
      vec2 dd = fp - c;
      float dist = dot(dd, dd);
      if (dist < f1) {
        f2 = f1;
        f1 = dist;
        bestId = ip + g;
        bestC = c;
      } else if (dist < f2) {
        f2 = dist;
      }
    }
  }
  cellId = bestId;
  toCenter = bestC - fp;
  return (sqrt(f2) - sqrt(f1)) * 3.15;
}

float frostSnowField(vec2 p, float dc, float R, float edgeD, float halfW) {
  float d = dc / R;
  vec2 w = vec2(dot(p, FROST_WIND), dot(p, vec2(-FROST_WIND.y, FROST_WIND.x)));
  float drift = frostFbm(vec2(w.x * 0.17 + 3.1, w.y * 0.62 + 1.7));
  drift += 0.42 * frostFbm(vec2(w.x * 0.42 + 8.2, w.y * 1.55 + 4.4));
  drift /= 1.42;
  float outer = smoothstep(0.60, 0.86, d + (frostFbm(p * 0.24 + vec2(7.0, 3.0)) - 0.5) * 0.2);
  float rim = smoothstep(0.86, 1.0, d);
  float field = outer * 0.86 + rim * 0.3 + (drift - 0.5) * (0.74 + outer * 0.5) + 0.08;
  float wisp = smoothstep(0.64, 0.84, drift + rim * 0.35) * (1.0 - outer) * 0.5;
  field = max(field, wisp);
  field -= (1.0 - smoothstep(halfW - 0.1, halfW + 0.55, edgeD)) * 0.8;
  return field;
}

float frostSnowHeight(vec2 p, float dc, float R, float edgeD, float halfW) {
  float f = frostSnowField(p, dc, R, edgeD, halfW);
  return smoothstep(0.16, 0.46, f) * (0.74 + 0.26 * smoothstep(0.46, 1.0, f));
}

void frostFish(vec2 p, vec2 c, float ang, float s, out float body, out float tail, out float fins, out float pat) {
  vec2 d = p - c;
  float ca = cos(ang);
  float sa = sin(ang);
  vec2 q = vec2(ca * d.x + sa * d.y, -sa * d.x + ca * d.y) / s;
  float taper = mix(0.42, 1.0, smoothstep(-0.62, 0.25, q.x));
  body = 1.0 - smoothstep(0.84, 1.0, length(vec2(q.x / 0.62, q.y / (0.13 * taper))));
  vec2 tq = q - vec2(-0.6, 0.0);
  float tf = clamp((-tq.x) / 0.36, 0.0, 1.0);
  float tailW = 0.015 + 0.215 * tf * tf + 0.04 * tf;
  tail = step(tq.x, 0.03) * step(-0.38, tq.x) * (1.0 - smoothstep(tailW * 0.5, tailW, abs(tq.y + 0.03 * sin(tf * 2.4))))
    * (1.0 - smoothstep(0.92, 1.0, tf)) * 0.85;
  float fUp = 1.0 - smoothstep(0.78, 1.0, length((q - vec2(0.1, 0.13)) / vec2(0.15, 0.085)));
  float fDn = 1.0 - smoothstep(0.78, 1.0, length((q - vec2(0.1, -0.13)) / vec2(0.15, 0.085)));
  float dorsal = 1.0 - smoothstep(0.78, 1.0, length((q - vec2(-0.1, 0.0)) / vec2(0.18, 0.075)));
  fins = max(max(fUp, fDn), dorsal * 0.72) * 0.85;
  pat = smoothstep(0.42, 0.78, frostNoise(q * 4.6 + c * 1.7 + ang * 2.0));
}

vec3 frostGround(vec2 p, out vec3 glow) {
  int ii = uIsletIndex;
  float lbRaw = frostLocalBloom(p, ii);
  vec2 lp = p - uCenter[ii];
  float dc = length(lp);
  float R = max(uIsletRadius[ii], 1.0);
  float lt = uClock[ii] * lbRaw;
  float fidx = float(ii);
  glow = vec3(0.0);
  // Pixel size in world units. Derivatives are taken here because they are undefined inside branches.
  float foot = (length(dFdx(p)) + length(dFdy(p))) * 0.64;

  float d = dc / R;
  float ang = atan(lp.y, lp.x);
  float n1 = frostFbm(frostRot2(p * 0.14) + vec2(3.1, 1.7));
  float n2 = frostFbm(p * 0.33 + vec2(7.7, 2.2));
  float n3 = frostNoise(p * 1.35 + vec2(11.0, 4.0));
  float spreadN = frostFbm(frostRot2(p * 0.4) + vec2(4.0, 9.0)) - 0.5;
  float lb = smoothstep(0.06, 0.94, lbRaw * 1.08 + spreadN * 0.22);
  float calm = smoothstep(uClearR * 0.5, uClearR * 1.25, dc);

  // path spine
  float pAlong;
  float pLat;
  float pd = frostPathSegInfo(p, pAlong, pLat);
  float wob = (frostFbm(frostRot2(p * 1.2) * 0.9 + vec2(3.0, 1.0)) - 0.5) * 0.42 + (frostNoise(p * 2.5) - 0.5) * 0.1;
  float edgeD = pd + wob;
  float halfW = uPathWidth * 0.5;
  float pAA = min(fwidth(pd), 0.2) * 1.15 + 0.02;
  float pm = 1.0 - smoothstep(halfW - 0.14 - pAA, halfW + 0.14 + pAA, edgeD);

  // ---- snow drifts sifted by wind; rounded edges, lit top lip, blue shade ----
  float h0 = frostSnowHeight(p, dc, R, edgeD, halfW);
  float eS = 0.13;
  float hx = frostSnowHeight(p + vec2(eS, 0.0), dc, R, edgeD, halfW);
  float hz = frostSnowHeight(p + vec2(0.0, eS), dc, R, edgeD, halfW);
  vec2 grad = vec2(hx - h0, hz - h0) / eS;
  float snowM = smoothstep(0.14, 0.4, h0);

  float meltNoise = frostFbm(frostRot2(p * 0.42) + vec2(5.5, 2.1));
  float pathNear = 1.0 - smoothstep(halfW + 0.2, halfW + 2.3, edgeD);
  float melt = lb * clamp(pathNear * 0.8 + (meltNoise - 0.4) * 1.7 * smoothstep(0.45, 0.9, d), 0.0, 1.0);
  snowM *= 1.0 - smoothstep(0.32, 0.7, melt);

  vec3 iceCol = vec3(0.0);
  if (snowM < 0.998) {
    // ---- polished ice plates ----
    const vec3 cIceDeep = ${glslHex(0x4a6a9e)};
    const vec3 cIceMid = ${glslHex(0x7393c2)};
    const vec3 cIceLight = ${glslHex(0x99b8dc)};
    const vec3 cIcePale = ${glslHex(0xc2d6ee)};
    const vec3 cIceTeal = ${glslHex(0x6aa2bd)};

    vec2 pw = p + (vec2(frostFbm(p * 0.36 + vec2(1.7, 5.2)), frostFbm(p * 0.36 + vec2(8.1, 2.6))) - 0.5) * 0.85;
    vec2 cellId;
    vec2 toCenter;
    float edgeM = frostPlate(pw, cellId, toCenter);
    float plateH = frostHash21(cellId + 7.13);
    float plateH2 = frostHash21(cellId + 23.7);
    float jointCore = 1.0 - smoothstep(0.0, 0.03, edgeM);
    float jointSoft = 1.0 - smoothstep(0.02, 0.1, edgeM);
    float bevel = 1.0 - smoothstep(0.04, 0.28, edgeM);
    vec2 inward = normalize(toCenter + vec2(0.0001, 0.0));
    float bevelShade = -dot(inward, FROST_LIGHT);

    iceCol = mix(cIceDeep, cIceMid, plateH);
    iceCol = mix(iceCol, cIceTeal, smoothstep(0.52, 0.95, plateH2) * 0.42);
    iceCol = mix(iceCol, cIceLight, smoothstep(0.12, 0.95, edgeM) * 0.32);
    iceCol += cIcePale * 0.08 * smoothstep(0.3, 1.4, edgeM) * (0.45 + 0.55 * n2);
    iceCol *= 0.94 + 0.12 * frostNoise(p * 3.4 + cellId);

    // soft streaked reflections, oriented per plate
    float pAng = (plateH - 0.5) * 0.9 + 0.35;
    vec2 sdir = vec2(cos(pAng), sin(pAng));
    vec2 sperp = vec2(-sdir.y, sdir.x);
    float sc = dot(p, sperp) + plateH * 7.0;
    float sa = dot(p, sdir);
    float band1 = frostFbm(vec2(sc * 1.35 + sa * 0.05, sa * 0.09) + cellId * 0.37);
    float band2 = frostFbm(vec2(sc * 3.1 - sa * 0.04, sa * 0.16) + cellId * 1.11);
    float streak = smoothstep(0.52, 0.86, band1) * 0.3 + smoothstep(0.62, 0.92, band2) * 0.14;
    float gloss = smoothstep(0.42, 0.9, band1);
    iceCol = mix(iceCol, mix(cIcePale, vec3(0.94, 0.96, 1.0), lb), streak * (0.34 + 0.1 * lb));
    iceCol += mix(${glslHex(0x9aa8d8)}, ${glslHex(0xffe0c4)}, lb) * gloss * streak * (0.05 + 0.08 * lb);

    // hairline inner cracks on some plates
    float crackSel = smoothstep(0.55, 0.82, plateH2);
    vec2 cp = frostRot2(p * 0.9) + cellId * 3.1;
    cp += vec2(frostFbm(cp * 1.3 + 3.0), frostFbm(cp * 1.3 + 9.0)) * 0.5;
    float c1 = abs(frostFbm(cp * 2.1) * 2.0 - 1.0);
    float crack = (1.0 - smoothstep(0.0, 0.04, c1)) * crackSel * smoothstep(0.08, 0.24, edgeM);
    iceCol = mix(iceCol, mix(cIceDeep * 0.8, cIcePale, 0.5), crack * 0.5);
    iceCol += vec3(0.92, 0.96, 1.0) * smoothstep(0.935, 0.99, frostNoise(p * 6.5 + vec2(3.0, 1.0))) * 0.16;

    // bevel and bright hairline joints
    iceCol *= 1.0 + bevel * bevelShade * 0.2;
    iceCol = mix(iceCol, mix(${glslHex(0x6c84b2)}, ${glslHex(0xa4bcdc)}, 0.6), bevel * 0.1);
    iceCol *= 1.0 - jointSoft * 0.16;
    iceCol = mix(iceCol, mix(${glslHex(0xb6cce6)}, ${glslHex(0xeaf3ff)}, lb), jointCore * 0.82);

    // fern frost growing from the joints on a few plates
    float fernSel = smoothstep(0.66, 0.69, plateH);
    vec2 rel = -toCenter;
    float rr = length(rel);
    float ra = atan(rel.y, rel.x);
    float spoke = abs(fract(ra * 5.0 / 6.2831853) - 0.5);
    float barbs = abs(fract(rr * 26.0 + spoke * 5.0) - 0.5);
    float fern = fernSel * smoothstep(0.24, 0.46, rr) * (0.55 + 0.45 * smoothstep(0.2, 0.5, frostNoise(p * 2.1 + cellId)))
      * (1.0 - smoothstep(0.015, 0.075, spoke)) * (1.0 - smoothstep(0.04, 0.24, barbs));
    fern = clamp(fern, 0.0, 1.0);
    iceCol = mix(iceCol, ${glslHex(0xeaf4ff)}, fern * 0.46);

    // ---- frozen lake shelf and koi beneath the ice ----
    if (uIsLake > 0.5) {
      float lakeMask = smoothstep(0.72, 0.94, 1.0 - d);
      vec3 lakeCol = mix(${glslHex(0x3f6a9c)}, ${glslHex(0x6a94c0)}, smoothstep(0.2, 0.8, frostFbm(frostRot2(p * 0.18) + vec2(3.0, 6.0))));
      lakeCol = mix(lakeCol, ${glslHex(0x8fb7d8)}, smoothstep(0.45, 0.85, frostFbm(vec2(sc * 1.4, sa * 0.1) + vec2(5.0, 2.0))) * 0.45);
      lakeCol *= 0.92 + 0.16 * frostNoise(p * 1.6 + vec2(2.0, 4.0));
      float mirror = smoothstep(0.36, 0.72, frostFbm(vec2(dot(lp, vec2(-sdir.y, sdir.x)) * 0.6, dot(lp, sdir) * 0.12) + vec2(3.0, 8.0)));
      lakeCol = mix(lakeCol, mix(${glslHex(0x9db2d8)}, ${glslHex(0xe6d6d8)}, lb), mirror * 0.32);
      iceCol = mix(iceCol, lakeCol, lakeMask * 0.8);

      float fishSum = 0.0;
      float fishTail = 0.0;
      float fishFins = 0.0;
      float fishPatch = 0.0;
      float glintSum = 0.0;
      for (int k = 0; k < 6; k++) {
        float fk = float(k);
        float ph = fk * 1.73 + 0.4;
        vec2 c = vec2(sin(lt * 0.24 + ph) * (3.0 + fk * 0.85) + (fk - 2.5) * 1.9,
                      cos(lt * 0.19 + ph * 1.4) * (4.6 - fk * 0.25) + (fk - 2.5) * -1.3);
        vec2 vel = vec2(cos(lt * 0.24 + ph) * (3.0 + fk * 0.85) * 0.24, -sin(lt * 0.19 + ph * 1.4) * (4.6 - fk * 0.25) * 0.19);
        float fang = atan(vel.y, vel.x);
        float body;
        float tail;
        float fins;
        float pat;
        frostFish(lp, c, fang, 0.56 + 0.05 * mod(fk, 2.0), body, tail, fins, pat);
        float m = max(body, max(tail * 0.92, fins * 0.85));
        fishSum += m;
        fishTail += tail;
        fishFins += fins;
        fishPatch += m * pat;
        float gl = sin(lt * 1.3 + fk * 2.1 + p.x * 0.8 + p.y * 0.6) * 0.5 + 0.5;
        glintSum += m * smoothstep(0.74, 0.98, gl);
      }
      fishSum = clamp(fishSum, 0.0, 1.0);
      fishTail = clamp(fishTail, 0.0, 1.0);
      fishFins = clamp(fishFins, 0.0, 1.0);
      fishPatch = clamp(fishPatch / max(fishSum, 0.001), 0.0, 1.0);
      glintSum = clamp(glintSum, 0.0, 1.0);
      float fMask = lakeMask * smoothstep(0.55, 0.8, 1.0 - d);
      vec3 koiOrange = mix(${glslHex(0xe8895a)}, ${glslHex(0xffb47c)}, 0.5 + 0.5 * fishPatch);
      vec3 koiWhite = ${glslHex(0xf6f1ea)};
      vec3 fishCol = mix(koiOrange, koiWhite, smoothstep(0.45, 0.8, fishPatch) * 0.85);
      fishCol = mix(fishCol, ${glslHex(0xd07a66)}, fishFins * 0.35);
      fishCol = mix(fishCol, ${glslHex(0xffe0c4)}, fishTail * 0.22);
      // seen through the ice: softened, cooled and partly veiled
      vec3 under = mix(iceCol, fishCol, 0.58);
      iceCol = mix(iceCol, under, fishSum * fMask);
      iceCol = mix(iceCol, ${glslHex(0xb8d4ec)}, glintSum * fMask * 0.42);
      glow += ${glslHex(0xffc07a)} * glintSum * fMask * (0.05 + 0.08 * lb);
    }
  }

  vec2 nrm = -grad / max(length(grad), 0.001);
  float litFace = dot(nrm, FROST_LIGHT);
  float edgeBand = 4.0 * snowM * (1.0 - snowM);
  vec3 snowBase = mix(${glslHex(0xaabfe0)}, ${glslHex(0xd8e4f5)}, smoothstep(0.32, 0.85, n2 * 0.6 + n3 * 0.4));
  snowBase *= 0.95 + 0.1 * frostNoise(p * 5.2 + vec2(1.0, 4.0));
  snowBase += vec3(0.95, 0.97, 1.0) * smoothstep(0.9, 0.985, frostNoise(p * 8.0 + vec2(2.0, 6.0))) * 0.14;
  snowBase *= 1.0 + clamp(dot(grad, FROST_LIGHT), -0.5, 0.5) * 0.1;
  snowBase = mix(snowBase, mix(${glslHex(0xf2f7ff)}, ${glslHex(0xffffff)}, lb), smoothstep(0.1, 0.9, litFace) * edgeBand * 0.6);
  snowBase = mix(snowBase, mix(${glslHex(0x7489b8)}, ${glslHex(0x869dcb)}, lb), smoothstep(0.05, 0.85, -litFace) * edgeBand * 0.55);

  float snowBorder = smoothstep(0.015, 0.14, h0) * (1.0 - smoothstep(0.14, 0.32, h0));
  vec3 col = mix(iceCol, snowBase, snowM);
  col *= 1.0 - snowBorder * (1.0 - snowM) * (0.45 + 0.55 * smoothstep(0.0, 0.6, -litFace)) * 0.24;

  // ---- fresh moss-green turf where snow has melted ----
  float turfNoise = frostFbm(frostRot2(p * 0.62) + vec2(2.8, 8.4));
  float pathBand = 1.0 - smoothstep(halfW + 0.05, halfW + 1.5, edgeD);
  float turfZone = max(pathBand, smoothstep(0.48, 0.88, d) * smoothstep(0.44, 0.62, turfNoise));
  float turf = (1.0 - snowM) * turfZone * smoothstep(0.02, 0.38, lb);
  if (turf > 0.002) {
    vec3 turfCol = mix(${glslHex(0x4f8f58)}, ${glslHex(0x8cc46e)}, frostNoise(p * 2.2 + vec2(3.0, 1.0)));
    turfCol = mix(turfCol, ${glslHex(0xb2da7e)}, smoothstep(0.6, 0.95, frostFbm(p * 1.3 + vec2(4.0, 1.0))) * 0.42);
    turfCol *= 0.86 + 0.24 * frostNoise(p * 5.5);
    col = mix(col, turfCol, turf * 0.9);
  }

  // ---- frozen rills at the edges; they run with sparkle when time moves ----
  float rillBand = smoothstep(0.56, 0.72, d) * (1.0 - smoothstep(0.95, 1.0, d));
  if (rillBand > 0.002) {
    float rillWob = frostFbm(p * 1.5 + vec2(4.0, 2.0)) * 0.42;
    float rillA = abs(fract(ang * 6.0 / 6.2831853 + rillWob * 0.22 + fidx * 0.19) - 0.5);
    float rillB = abs(fract(ang * 10.0 / 6.2831853 + 0.37 - rillWob * 0.16 + fidx * 0.31) - 0.5);
    float rillLine = max(1.0 - smoothstep(0.006, 0.036, rillA), (1.0 - smoothstep(0.005, 0.03, rillB)) * 0.72);
    float rillMask = smoothstep(0.26, 0.48, frostFbm(vec2(ang * 3.1 + fidx * 1.3, 2.0)) + n2 * 0.26);
    float rill = clamp(rillLine, 0.0, 1.0) * rillBand * rillMask * (1.0 - snowM * 0.55);
    float rillFlow = sin(dc * 3.4 - lt * 4.2 + ang * 6.0 + fidx) * 0.5 + 0.5;
    vec3 iceRill = mix(${glslHex(0x7d99c4)}, ${glslHex(0xb4cae8)}, 0.5 + 0.5 * sin(dc * 5.0 + ang * 9.0));
    vec3 waterRill = mix(${glslHex(0x3f86a8)}, ${glslHex(0x82d2e0)}, smoothstep(0.3, 0.85, rillFlow));
    waterRill = mix(waterRill, ${glslHex(0xe8f9fc)}, smoothstep(0.8, 0.98, rillFlow) * 0.55);
    col = mix(col, mix(iceRill, waterRill, smoothstep(0.05, 0.5, lb)), rill * 0.8);
    vec2 sg = vec2(ang * 42.0 + fidx * 3.0, dc * 2.4);
    vec2 gid = floor(sg);
    vec2 gf = fract(sg) - 0.5;
    float gh = frostHash21(gid + fidx);
    float tw = pow(max(0.0, sin(lt * (2.6 + gh * 3.0) + gh * 40.0)), 6.0);
    vec2 gpos = (vec2(frostHash21(gid + 1.7), frostHash21(gid + 3.3)) - 0.5) * 0.5;
    float spark = (1.0 - smoothstep(0.05, 0.17, length(gf - gpos))) * step(0.55, gh) * tw;
    col = mix(col, vec3(1.0), rill * spark * smoothstep(0.12, 0.6, lb) * 0.92);
    glow += ${glslHex(0xbfe9ff)} * rill * (lb * (0.04 + 0.09 * smoothstep(0.5, 0.9, rillFlow)) + spark * 0.24);
  }

  // ---- lichen rosettes near the rim and rocks ----
  vec2 lq = p * 0.62 + vec2(fidx * 7.3, 1.7);
  vec2 lid = floor(lq);
  vec2 lf = fract(lq) - 0.5;
  float lh = frostHash21(lid + 4.2);
  float lpres = step(0.64, lh) * smoothstep(0.5, 0.78, d + (frostNoise(lid * 1.7) - 0.5) * 0.32);
  vec2 lo = (vec2(frostHash21(lid + 2.1), frostHash21(lid + 6.7)) - 0.5) * 0.42;
  vec2 lv = lf - lo;
  float lr = length(lv) * (1.15 + lh * 0.55);
  float la = atan(lv.y, lv.x);
  float petal = 0.55 + 0.45 * cos(la * 8.0 + lh * 12.0);
  float lshape = (1.0 - smoothstep(0.18, 0.34, lr)) * smoothstep(0.02, 0.12, lr) * (0.55 + 0.45 * petal);
  float lcore = 1.0 - smoothstep(0.03, 0.09, lr);
  vec3 lcol = mix(mix(${glslHex(0xc79a54)}, ${glslHex(0xe6cb8a)}, petal), ${glslHex(0xf0e2b2)}, lcore * 0.7);
  col = mix(col, mix(lcol * 0.84, lcol, lb), clamp(lshape + lcore, 0.0, 1.0) * lpres * 0.78);

  // ---- trodden path: compacted blue snow with stepping stones ----
  if (pm > 0.002) {
    float rowW = 0.56;
    float rowIdx = floor(pLat / rowW);
    float stepA = mod(rowIdx, 2.0) * 0.35;
    vec2 sc2 = vec2(pAlong + stepA, pLat);
    vec2 cell = vec2(floor(sc2.x / 0.92), rowIdx);
    vec2 cc = vec2((fract(sc2.x / 0.92) - 0.5) * 0.92, (fract(pLat / rowW) - 0.5) * rowW);
    float stoneH = frostHash21(cell + 4.7);
    float stoneD = sdRoundBox(cc, vec2(0.4, rowW * 0.5 - 0.1), 0.15);
    float stoneAA = min(foot, 0.08) * 1.15 + 0.012;
    float stone = 1.0 - smoothstep(-0.025, 0.04 + stoneAA, stoneD);
    vec3 pathBase = mix(${glslHex(0x8393bc)}, ${glslHex(0xa6b5d8)}, stoneH);
    pathBase = mix(pathBase, ${glslHex(0x6f80aa)}, stone * 0.18);
    pathBase *= 0.94 + 0.1 * frostNoise(p * 3.1 + stoneH * 7.0);
    vec3 pathEdge = mix(${glslHex(0x7c8db6)}, ${glslHex(0x9aa8c8)}, smoothstep(0.0, 0.5, lb));
    float border = smoothstep(halfW - 0.3, halfW - 0.06, edgeD);
    vec3 pathCol = mix(pathEdge, pathBase, mix(0.5, 1.0, stone) * (1.0 - border * 0.65));
    col = mix(col, pathCol, pm * 0.93);
  }

  // ---- arena sigil: snowflake wheel and the Winter Court ----
  float ringAA = fwidth(dc) * 1.0 + 0.012;
  float sigil = 0.0;
  float sigilStrong = 0.0;
  if (uIsBoss > 0.5) {
    float r1 = 10.6;
    float r2 = 8.1;
    float r3 = 5.4;
    float r4 = 2.4;
    float o1 = 1.0 - smoothstep(0.06, 0.15 + ringAA, abs(dc - r1));
    float o2 = 1.0 - smoothstep(0.035, 0.09 + ringAA, abs(dc - r2));
    float o3 = 1.0 - smoothstep(0.035, 0.085 + ringAA, abs(dc - r3));
    float o4 = 1.0 - smoothstep(0.03, 0.08 + ringAA, abs(dc - r4));
    float sp = abs(fract((ang / 6.2831853 + 0.5) * 12.0 + 0.5) - 0.5);
    float spoke = (1.0 - smoothstep(0.02, 0.055, sp)) * smoothstep(r3, r3 + 0.2, dc) * (1.0 - smoothstep(r1 - 0.2, r1, dc));
    float sp2 = abs(fract((ang / 6.2831853 + 0.5) * 6.0 + 0.5) - 0.5);
    float spoke2 = (1.0 - smoothstep(0.028, 0.07, sp2)) * smoothstep(r4, r4 + 0.2, dc) * (1.0 - smoothstep(r3 - 0.2, r3, dc));
    float petal = abs(fract((ang / 6.2831853 + 0.5) * 12.0) - 0.5);
    float diamond = (1.0 - smoothstep(0.0, 0.18, abs(dc - (r2 + 0.9)))) * (1.0 - smoothstep(0.05, 0.11, petal));
    float hub = 1.0 - smoothstep(r4 - 0.4, r4 - 0.22, dc);
    sigil = max(max(max(o1, o2 * 0.9), max(o3 * 0.85, o4 * 0.85)), max(max(spoke * 0.8, spoke2 * 0.7), max(diamond * 0.6, hub * 0.32)));
    sigilStrong = max(max(o1, o2 * 0.8), max(spoke * 0.55, o3 * 0.6));
  } else {
    float rO = uArenaR * 0.97;
    float rI = uArenaR * 0.64;
    float ringO = 1.0 - smoothstep(0.035, 0.07 + ringAA, abs(dc - rO));
    float ringI = 1.0 - smoothstep(0.022, 0.05 + ringAA, abs(dc - rI));
    float arm = abs(fract((ang / 6.2831853 + 0.5) * 8.0) - 0.5);
    float snowArm = (1.0 - smoothstep(0.03, 0.07, arm)) * smoothstep(rI * 0.3, rI * 0.45, dc) * (1.0 - smoothstep(rI - 0.02, rI + 0.02, dc));
    float innerDot = 1.0 - smoothstep(0.1, 0.17, abs(dc - uArenaR * 0.26));
    sigil = max(max(ringO, ringI * 0.85), max(snowArm * 0.55, innerDot * 0.35));
    sigilStrong = max(ringO, ringI * 0.7);
  }
  vec3 inlayCol = mix(${glslHex(0x6d80aa)}, ${glslHex(0xa98f86)}, lb);
  vec3 inlayHi = mix(${glslHex(0x9aa8c8)}, ${glslHex(0xf0cf9c)}, lb);
  col = mix(col, inlayCol, sigil * 0.4);
  col = mix(col, inlayHi, sigilStrong * 0.42);
  glow += mix(${glslHex(0x8a9cff)}, ${glslHex(0xffb878)}, lb) * sigilStrong * mix(0.03, 0.08, lb);

  // ---- last warm basalt pat and Titan footprint on the start terrace ----
  if (uHasBasalt > 0.5) {
    vec2 bp = p - uBasalt.xy;
    float br = length(bp) / uBasalt.z;
    float bwob = 1.0 + 0.22 * (frostFbm(bp * 0.9 + vec2(2.0, 5.0)) - 0.5);
    float bmask = 1.0 - smoothstep(0.82, 1.04, br / bwob);
    float bmaskEdge = smoothstep(0.7, 0.92, br / bwob) * (1.0 - smoothstep(0.92, 1.12, br / bwob));
    vec2 hq = frostRot2(bp) * 1.35 + vec2(0.31, 0.17);
    vec2 hs = vec2(1.0, 1.7320508);
    vec2 ha = mod(hq, hs) - hs * 0.5;
    vec2 hb = mod(hq - vec2(0.5, 0.8660254), hs) - hs * 0.5;
    vec2 gv = dot(ha, ha) < dot(hb, hb) ? ha : hb;
    float bh = frostHash21(floor(hq - gv + 0.5) + 3.1);
    float edgeH = 0.5 - max(abs(gv.x), abs(gv.x) * 0.5 + abs(gv.y) * 0.8660254);
    float seam = 1.0 - smoothstep(0.0, 0.045 + fwidth(edgeH) * 0.8, edgeH);
    vec3 basCol = mix(${glslHex(0x3d3442)}, ${glslHex(0x554452)}, bh);
    basCol = mix(basCol, ${glslHex(0x6f5458)}, smoothstep(0.55, 0.95, bh) * 0.5);
    float seamGlow = 0.65 + 0.35 * sin(lt * 1.4 + bh * 9.0 + bp.x * 0.8);
    vec3 seamCol = mix(${glslHex(0xd8702e)}, ${glslHex(0xffc066)}, smoothstep(0.4, 0.9, bh));
    basCol = mix(basCol, seamCol, seam * 0.72);
    glow += seamCol * seam * 0.34 * seamGlow * bmask;
    col = mix(col, ${glslHex(0x8294bc)}, bmaskEdge * 0.6);
    col = mix(col, basCol, bmask * 0.97);
    col = mix(col, col * 0.8, bmask * (1.0 - smoothstep(0.55, 0.95, frostNoise(bp * 2.0))) * 0.25);

    vec2 fp = p - uFootprint.xy;
    float fca = cos(uFootprint.z), fsa = sin(uFootprint.z);
    vec2 fl = vec2(fca * fp.x + fsa * fp.y, -fsa * fp.x + fca * fp.y);
    float sole = 1.0 - smoothstep(0.78, 1.0, length((fl - vec2(0.0, 0.18)) / vec2(0.52, 0.92)));
    float heel = 1.0 - smoothstep(0.78, 1.0, length((fl - vec2(0.0, -0.74)) / vec2(0.4, 0.4)));
    float toes = 0.0;
    for (int k = 0; k < 5; k++) {
      float fk = float(k);
      vec2 tc = vec2(-0.5 + fk * 0.25, 1.02 + sin(fk * 1.1 + 0.4) * 0.22 - abs(fk - 1.5) * 0.04);
      float tr = 0.15 + 0.03 * (2.0 - abs(fk - 2.0));
      toes = max(toes, 1.0 - smoothstep(0.72, 1.0, length((fl - tc) / vec2(tr, tr * 1.15))));
    }
    float foot = max(max(sole, heel * 0.95), toes);
    float footHalo = 1.0 - smoothstep(0.75, 1.45, length((fl - vec2(0.0, 0.15)) / vec2(0.86, 1.42)));
    vec3 footCol = mix(${glslHex(0x2b2433)}, ${glslHex(0x5a3a36)}, smoothstep(0.0, 1.0, foot));
    col = mix(col, ${glslHex(0x7c4a3c)}, footHalo * bmask * 0.35);
    col = mix(col, footCol, foot * 0.92);
    float footGlow = smoothstep(0.45, 0.95, foot) * (0.55 + 0.45 * smoothstep(0.1, 0.6, footHalo));
    col = mix(col, ${glslHex(0xff8f3c)}, foot * smoothstep(0.62, 0.92, foot) * 0.62 * (0.8 + 0.2 * seamGlow));
    glow += ${glslHex(0xff8a36)} * footGlow * 0.38 * seamGlow;
    glow += ${glslHex(0xffc46a)} * toes * 0.3 * seamGlow;
  }

  // ---- surfaces from the field: burning melt, puddles, charged water ----
  // Most ground is neither burnt, burning nor wet.
  vec4 surf = uSurfaceLive > 0.5 ? frostSurface(p) : vec4(0.0);
  if (surf.r > 0.3 || surf.g > 0.2 || surf.a > 0.015) {
    float burning = surf.r;
    float wet = surf.g;
    float charged = surf.b;
    float charA = surf.a;
    float charWob = (frostFbm(frostRot2(p * 1.15) + vec2(5.0, 2.0)) - 0.5) * 0.18;
    float charMask = smoothstep(0.12 + charWob, 0.5 + charWob, charA);
    vec3 scorch = mix(col, ${glslHex(0x3a3448)} * (0.72 + 0.45 * frostNoise(p * 2.6)), 0.7);
    col = mix(col, scorch, charMask * 0.78);

    float heat = smoothstep(0.42, 0.85, burning);
    vec2 fq = frostRot2(p) * 0.95;
    fq += 0.55 * vec2(sin(fq.y * 1.7 + uTime * 1.3), sin(fq.x * 1.9 - uTime * 1.1));
    fq += 0.28 * vec2(sin(fq.y * 3.7 - uTime * 1.9), cos(fq.x * 3.3 + uTime * 1.6));
    float fireVein = 1.0 - abs(frostNoise(fq + vec2(0.0, -uTime * 0.35)) * 2.0 - 1.0);
    float rimFlick = 0.72 + 0.28 * sin(uTime * 7.2 + p.x * 3.1 + p.y * 2.7 + frostFbm(frostRot2(p)) * 5.0);
    float hotRim = smoothstep(0.34, 0.5, burning) * (1.0 - smoothstep(0.5, 0.68, burning)) * smoothstep(0.5, 0.92, fireVein);
    col = mix(col, ${glslHex(0xc8502e)}, hotRim * rimFlick * 0.66);
    glow += ${glslHex(0xd8603a)} * hotRim * rimFlick * 0.34;
    float ember = smoothstep(0.84, 0.97, fireVein);
    col = mix(col, ${glslHex(0x2e1c2a)}, heat * 0.7);
    col = mix(col, ${glslHex(0xd85834)}, ember * heat * 0.78);
    glow += ${glslHex(0xd85834)} * ember * heat * 0.48;

    float wetWob = wet + (frostNoise(frostRot2(p * 1.4) + vec2(3.0, 7.0)) - 0.5) * 0.08;
    float puddle = smoothstep(0.25, 0.33, wetWob);
    if (puddle > 0.001) {
      float ripPhase = dc * 2.3 + frostNoise(frostRot2(p * 0.9) + vec2(4.0, 1.0)) * 2.8;
      float ripple = 0.5 + 0.5 * sin(ripPhase * 2.0 - uTime * 1.9);
      float ripLine = smoothstep(0.87, 0.97, ripple);
      vec3 water = mix(${glslHex(0x245c86)}, ${glslHex(0x3ba5c0)}, 0.42 + 0.32 * frostNoise(frostRot2(p) * 1.7 + vec2(uTime * 0.12, 3.0)));
      water = mix(water, ${glslHex(0xc8f4f0)}, ripLine * 0.38);
      vec2 gg = frostRot2(p) * 4.0 + vec2(uTime * 0.22, 0.0);
      vec2 gid2 = floor(gg);
      vec2 gf2 = fract(gg) - 0.5;
      float gh2 = frostHash21(gid2 + 2.2);
      float twinkle = pow(max(0.0, sin(uTime * (1.5 + gh2 * 2.1) + gh2 * 24.0)), 7.0);
      vec2 gp = (vec2(frostHash21(gid2 + 1.1), frostHash21(gid2 + 5.3)) - 0.5) * 0.5;
      float glint = (1.0 - smoothstep(0.025, 0.07, length(gf2 - gp))) * step(0.72, gh2) * twinkle;
      water += ${glslHex(0xfff4e2)} * glint * 0.75;
      float outerRim = smoothstep(0.25, 0.295, wetWob) * (1.0 - smoothstep(0.295, 0.34, wetWob));
      water = mix(water, ${glslHex(0xbfe8f6)}, outerRim * 0.4);
      if (charged > 0.03) {
        float tStep = floor(uTime * 10.0);
        float ridge = 1.0 - abs(frostNoise(p * 3.6 + vec2(tStep * 0.73, tStep * 0.41)) * 2.0 - 1.0);
        float ridge2 = 1.0 - abs(frostNoise(p * 8.4 + vec2(tStep * 0.37, 1.7)) * 2.0 - 1.0);
        float bolt = smoothstep(0.955, 0.992, ridge) + smoothstep(0.962, 0.996, ridge * 0.5 + ridge2 * 0.5) * 0.6;
        float flick = 0.55 + 0.45 * sin(uTime * 22.0 + frostHash21(floor(p * 3.1)) * 19.0);
        float arc = clamp(bolt * charged * flick, 0.0, 1.0);
        water = mix(water, mix(${glslHex(0xffd166)}, ${glslHex(0xfff8f0)}, 0.5) * 1.35, arc * 0.92);
        glow += ${glslHex(0xffd166)} * arc * 0.85;
      }
      glow += water * puddle * 0.12;
      col = mix(col, water, puddle * 0.93);
    }
  }

  // ---- stopped dusk / healed dawn tint, edge shading ----
  float edgeAO = smoothstep(0.84, 1.02, d) * 0.18;
  col *= 1.0 - edgeAO * (0.7 + 0.3 * n1);
  float lum = dot(col, vec3(0.299, 0.587, 0.114));
  vec3 duskCol = mix(col * vec3(1.64, 1.62, 1.68), vec3(lum) * vec3(1.26, 1.32, 1.56), 0.34);
  duskCol += vec3(0.05, 0.055, 0.078) * (0.5 + 0.5 * lbRaw + calm * 0.5);
  vec3 dawnCol = col * vec3(1.62, 1.57, 1.45) + vec3(0.03, 0.015, 0.004) * calm;
  col = mix(duskCol, dawnCol, smoothstep(0.2, 0.85, lbRaw * 0.6 + lb * 0.4));
  return col;
}
`;
}

export function createFrostTerrain(
  def: FrostIsletDef,
  field: SurfaceField,
  quality: 'high' | 'low',
  extraDrifts: readonly { x: number; z: number; r: number }[] = []
): FrostTerrainView {
  const driftSpots: { x: number; z: number; r: number }[] = [];
  for (const r of FROST_ROCKS) {
    if (r.islet === def.index) driftSpots.push({ x: r.x, z: r.z, r: r.r });
  }
  for (const c of FROST_CURIO) {
    if (c.islet === def.index) driftSpots.push({ x: c.x, z: c.z, r: 1.3 });
  }
  if (def.index === 0) {
    driftSpots.push({ x: FROST_ECHO.x, z: FROST_ECHO.z, r: 1.2 });
    driftSpots.push({ x: FROST_SNOWMAN.x, z: FROST_SNOWMAN.z, r: 1.1 });
  }
  for (const e of extraDrifts) driftSpots.push(e);

  const groundGeo = buildGroundGeometry(def, quality);
  const gm = createGroundMaterial(def, field, driftSpots.slice(0, 12));
  const ground = new THREE.Mesh(groundGeo, gm.mat);
  ground.position.set(def.x, 0, def.z);
  ground.receiveShadow = true;
  ground.renderOrder = GROUND_ORDER;
  ground.name = `frost_ground_${def.index}`;

  const lipGeo = buildLipGeometry(def, quality);
  const lipMat = createFrostToonMaterial({
    vertexColors: true,
    flatShading: false,
    islet: def.index,
    rim: 0.14,
    snowDust: 0.0,
  });
  const lip = new THREE.Mesh(lipGeo, lipMat);
  lip.position.set(def.x, 0, def.z);
  lip.castShadow = true;
  lip.receiveShadow = false;
  lip.name = `frost_lip_${def.index}`;

  const rockGeo = buildRockGeometry(def, quality);
  const rockMat = createFrostToonMaterial({
    vertexColors: true,
    flatShading: true,
    islet: def.index,
    rim: 0.08,
    snowDust: 0.08,
  });
  const rock = new THREE.Mesh(rockGeo, rockMat);
  rock.position.set(def.x, 0, def.z);
  rock.castShadow = false;
  rock.receiveShadow = false;
  rock.name = `frost_rock_${def.index}`;

  return {
    ground,
    lip,
    rock,
    surfaceTexture: gm.texture,
    surfaceData: gm.data,
    surfaceLive: gm.surfaceLive,
    groundMaterial: gm.mat,
  };
}

void FROST_PATHS;
void pathSegmentsFor;
