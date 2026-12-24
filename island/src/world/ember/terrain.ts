import * as THREE from 'three';
import { GROUND_ORDER } from '../drawOrder.ts';
import { NOISE_TEXTURE_UNIFORM } from '../noiseTexture.ts';
import type { ChannelDef, EmberIsletDef, PathSeg, PoolSpot, SpringSpot } from './layout.ts';
import {
  EMBER_CHANNELS,
  EMBER_CURIO,
  EMBER_ECHO,
  EMBER_FORGE_SPOTS,
  EMBER_HEARTH,
  EMBER_PATHS,
  EMBER_POOLS,
  EMBER_SPRINGS,
  EMBER_STAIR,
  PATH_WIDTH,
  boundaryRadius,
  pathSegmentsFor,
} from './layout.ts';
import type { SurfaceField } from '../surfaces.ts';
import { EMBER_UNIFORMS, emberBloomUniformDecl, emberFunctions, emberNoiseGLSL, glslHex } from './uniforms.ts';
import { createEmberToonMaterial } from './toon.ts';
import { mulberry32 } from '../noise.ts';
import { getGradientMap } from '../toon.ts';

export interface EmberTerrainView {
  ground: THREE.Mesh;
  lip: THREE.Mesh;
  rock: THREE.Mesh;
  surfaceTexture: THREE.DataTexture;
  surfaceData: Uint8Array;
  /** 1 while anything on the islet burns, is burnt or is wet; the shader skips all of it at 0. */
  surfaceLive: THREE.IUniform<number>;
  groundMaterial: THREE.MeshToonMaterial;
}

function buildGroundGeometry(def: EmberIsletDef, quality: 'high' | 'low'): THREE.BufferGeometry {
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

function buildLipGeometry(def: EmberIsletDef, quality: 'high' | 'low'): THREE.BufferGeometry {
  const pos: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  const rnd = mulberry32(4100 + def.index * 97);
  const circ = Math.PI * 2 * def.radius;
  const colW = quality === 'high' ? 0.78 : 1.35;
  const nCols = Math.max(28, Math.round(circ / colW));
  const cTopLit = new THREE.Color(0x8a6d78);
  const cTopMid = new THREE.Color(0x6b5564);
  const cTopDark = new THREE.Color(0x514152);
  const cFaceA = new THREE.Color(0x4a3b4c);
  const cFaceB = new THREE.Color(0x372d3f);
  const cFaceDeep = new THREE.Color(0x292134);
  const cSkirtA = new THREE.Color(0x332941);
  const cSkirtB = new THREE.Color(0x231c30);
  const tmp = new THREE.Color();

  const pushQuad = (
    a: [number, number, number],
    b: [number, number, number],
    c: [number, number, number],
    d: [number, number, number],
    ca: THREE.Color,
    cb: THREE.Color,
    cc: THREE.Color,
    cd: THREE.Color
  ): void => {
    const base = pos.length / 3;
    pos.push(
      a[0],
      a[1],
      a[2],
      b[0],
      b[1],
      b[2],
      c[0],
      c[1],
      c[2],
      a[0],
      a[1],
      a[2],
      c[0],
      c[1],
      c[2],
      d[0],
      d[1],
      d[2]
    );
    col.push(
      ca.r,
      ca.g,
      ca.b,
      cb.r,
      cb.g,
      cb.b,
      cc.r,
      cc.g,
      cc.b,
      ca.r,
      ca.g,
      ca.b,
      cc.r,
      cc.g,
      cc.b,
      cd.r,
      cd.g,
      cd.b
    );
    idx.push(base, base + 1, base + 2, base + 3, base + 4, base + 5);
  };
  const pt = (ang: number, rad: number, y: number): [number, number, number] => [
    Math.cos(ang) * rad,
    y,
    Math.sin(ang) * rad,
  ];

  for (let k = 0; k < nCols; k++) {
    const a0 = (k / nCols) * Math.PI * 2;
    const a1 = ((k + 1) / nCols) * Math.PI * 2;
    const ac = (a0 + a1) * 0.5;
    const r1 = rnd();
    const r2 = rnd();
    const r3 = rnd();
    const RL = boundaryRadius(def.index, a0);
    const RR = boundaryRadius(def.index, a1);
    const RM = boundaryRadius(def.index, ac);
    const topH = 0.015 + r1 * 0.075;
    const shoulder = 1.028 + r2 * 0.04;
    const drop = 0.7 + r3 * 0.5;
    const p = {
      tiL: pt(a0, RL * 0.992, topH),
      tiR: pt(a1, RR * 0.992, topH),
      toL: pt(a0, RL * shoulder, topH - 0.035),
      toR: pt(a1, RR * shoulder, topH - 0.035),
      soL: pt(a0, RL * (shoulder + 0.035), topH - drop * 0.5),
      soR: pt(a1, RR * (shoulder + 0.035), topH - drop * 0.5),
      boL: pt(a0, RM * (shoulder + 0.016), topH - drop),
      boR: pt(a1, RM * (shoulder + 0.016), topH - drop),
    };
    tmp
      .copy(cTopDark)
      .lerp(cTopMid, r2)
      .lerp(cTopLit, Math.max(0, r3 - 0.5) * 0.9);
    const topIn = tmp.clone().multiplyScalar(0.88);
    const topOut = tmp.clone().multiplyScalar(1.03);
    const faceTop = cFaceA
      .clone()
      .lerp(cFaceB, r1)
      .multiplyScalar(0.9 + 0.22 * r2);
    const faceMid = cFaceB.clone().lerp(cFaceDeep, r3 * 0.7);
    const faceBot = cFaceDeep.clone().multiplyScalar(0.85 + 0.25 * r1);
    pushQuad(p.tiL, p.toL, p.toR, p.tiR, topIn, topOut, topOut, topIn);
    pushQuad(p.toL, p.soL, p.soR, p.toR, topOut, faceTop, faceTop, topOut);
    pushQuad(p.soL, p.boL, p.boR, p.soR, faceMid, faceBot, faceBot, faceMid);
  }

  // inward-tapering under-skirt joining the faceted rim wall to the hanging rock
  const skirtRows: [number, number, number][] = [
    [1.036, -0.95, 0],
    [1.0, -1.75, 1],
    [0.94, -2.5, 2],
    [0.84, -3.15, 3],
  ];
  const segs = quality === 'high' ? 72 : 40;
  const skirtCols = [cFaceDeep, cSkirtA, cSkirtB, cSkirtB];
  for (let r = 0; r < skirtRows.length - 1; r++) {
    const [m0, y0] = skirtRows[r]!;
    const [m1, y1] = skirtRows[r + 1]!;
    for (let s = 0; s < segs; s++) {
      const a0 = (s / segs) * Math.PI * 2;
      const a1 = ((s + 1) / segs) * Math.PI * 2;
      const R0 = boundaryRadius(def.index, a0);
      const R1 = boundaryRadius(def.index, a1);
      const wob0 = 1 + 0.035 * Math.sin(a0 * 7 + def.phase * 2);
      const wob1 = 1 + 0.035 * Math.sin(a1 * 7 + def.phase * 2);
      const p0: [number, number, number] = [Math.cos(a0) * R0 * m0 * wob0, y0, Math.sin(a0) * R0 * m0 * wob0];
      const p1: [number, number, number] = [Math.cos(a1) * R1 * m0 * wob1, y0, Math.sin(a1) * R1 * m0 * wob1];
      const p2: [number, number, number] = [Math.cos(a0) * R0 * m1 * wob0, y1, Math.sin(a0) * R0 * m1 * wob0];
      const p3: [number, number, number] = [Math.cos(a1) * R1 * m1 * wob1, y1, Math.sin(a1) * R1 * m1 * wob1];
      const ca = skirtCols[r]!.clone().multiplyScalar(0.9 + 0.18 * Math.sin(a0 * 3 + def.phase));
      const cb = skirtCols[r]!.clone().multiplyScalar(0.9 + 0.18 * Math.sin(a1 * 3 + def.phase));
      const cc = skirtCols[r + 1]!.clone();
      const cd = skirtCols[r + 1]!.clone();
      const base = pos.length / 3;
      pos.push(p0[0], p0[1], p0[2], p1[0], p1[1], p1[2], p2[0], p2[1], p2[2], p3[0], p3[1], p3[2]);
      col.push(ca.r, ca.g, ca.b, cb.r, cb.g, cb.b, cc.r, cc.g, cc.b, cd.r, cd.g, cd.b);
      idx.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

function buildRockGeometry(def: EmberIsletDef, quality: 'high' | 'low'): THREE.BufferGeometry {
  const segs = quality === 'high' ? 44 : 26;
  const layers = quality === 'high' ? 9 : 6;
  const verts: number[] = [];
  const cols: number[] = [];
  const indices: number[] = [];
  const cTop = new THREE.Color(0x6a4756);
  const cMid = new THREE.Color(0x4f3444);
  const cDeep = new THREE.Color(0x342434);
  const cGlint = new THREE.Color(0x8a5a5c);
  const rowCount = layers * 2;
  for (let r = 0; r < rowCount; r++) {
    const layer = Math.floor(r / 2);
    const isBottom = r % 2 === 1;
    const t = isBottom ? Math.min(0.992, (layer + 0.82) / layers) : layer / layers;
    const y = -2.3 - t * def.depth;
    const tierMul = 0.9 + 0.18 * Math.abs(Math.sin(layer * 2.31 + def.phase));
    const taper = Math.pow(1 - t, 0.66);
    const shelf = isBottom ? 0.76 : 1.04;
    for (let s = 0; s < segs; s++) {
      const ang = (s / segs) * Math.PI * 2;
      const R = boundaryRadius(def.index, ang);
      const rockNoise =
        1 +
        0.08 * Math.sin(ang * 4 + layer * 1.7 + def.phase) +
        0.05 * Math.sin(ang * 7 - layer * 2.3) +
        0.03 * Math.sin(ang * 11 + layer * 0.9);
      const driftX = Math.sin(layer * 1.3 + def.phase) * 0.11 * t * t * def.radius;
      const driftZ = Math.cos(layer * 1.1 + def.phase) * 0.08 * t * t * def.radius;
      const rr = Math.max(0.02, R * taper * shelf * tierMul * rockNoise);
      verts.push(Math.cos(ang) * rr + driftX, y + (isBottom ? -0.2 : 0.0), Math.sin(ang) * rr + driftZ);
      const c = cTop.clone().lerp(cMid, Math.min(1, t * 1.15));
      c.lerp(cDeep, Math.max(0, t - 0.5) * 1.1);
      if (layer % 2 === 1) c.multiplyScalar(0.8);
      else c.multiplyScalar(1.06);
      c.multiplyScalar(0.9 + 0.16 * Math.abs(Math.sin(ang * 2.5 + layer + def.phase)));
      const facet = Math.sin(ang * 3.0 + layer * 4.1 + def.phase);
      if (!isBottom && facet > 0.68) c.lerp(cGlint, 0.32);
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
  verts.push(Math.sin(def.phase) * 0.8, -2.3 - def.depth - 1.3, Math.cos(def.phase * 1.4) * 0.8);
  cols.push(cDeep.r, cDeep.g, cDeep.b);
  const last = (rowCount - 1) * segs;
  for (let s = 0; s < segs; s++) {
    const s1 = (s + 1) % segs;
    indices.push(last + s, last + s1, tip);
  }

  // hanging basalt fangs (chunky downward columns)
  const rnd = mulberry32(730 + def.index * 53);
  const fangCount = quality === 'high' ? 7 : 4;
  for (let f = 0; f < fangCount; f++) {
    const ang = rnd() * Math.PI * 2;
    const rr = boundaryRadius(def.index, ang) * (0.3 + rnd() * 0.34);
    const fx = Math.cos(ang) * rr;
    const fz = Math.sin(ang) * rr;
    const topY = -2.9 - rnd() * 1.6;
    const len = 1.8 + rnd() * 2.6;
    const rad = 0.55 + rnd() * 0.6;
    const sides = 6;
    const base = verts.length / 3;
    const rings = 3;
    for (let k = 0; k <= rings; k++) {
      const tt = k / rings;
      const y = topY - len * tt;
      const r2 = rad * (1 - tt * 0.74) * (1 + 0.08 * Math.sin(k * 2 + f));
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
    for (let s = 0; s < sides; s++) {
      indices.push(lastRing + s, lastRing + ((s + 1) % sides), tipI);
    }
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
  def: EmberIsletDef,
  field: SurfaceField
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
  const pools: THREE.Vector3[] = [];
  for (let k = 0; k < 3; k++) {
    const p: PoolSpot | undefined = EMBER_POOLS[def.index]?.[k];
    pools.push(p ? new THREE.Vector3(p.x, p.z, p.r) : new THREE.Vector3(0, 0, 0));
  }
  const channels: THREE.Vector4[] = [];
  for (let k = 0; k < 3; k++) {
    const c: ChannelDef | undefined = EMBER_CHANNELS[def.index]?.[k];
    channels.push(c ? new THREE.Vector4(c.ax, c.az, c.bx, c.bz) : new THREE.Vector4(0, 0, 0, 0));
  }
  const springs: THREE.Vector3[] = [];
  for (let k = 0; k < 3; k++) {
    const s: SpringSpot | undefined = EMBER_SPRINGS[def.index]?.[k];
    springs.push(s ? new THREE.Vector3(s.x, s.z, s.r) : new THREE.Vector3(0, 0, 0));
  }
  const driftSpots: { x: number; z: number; r: number }[] = [];
  for (const f of EMBER_FORGE_SPOTS) if (f.islet === def.index) driftSpots.push({ x: f.x, z: f.z, r: f.radius });
  for (const c of EMBER_CURIO) if (c.islet === def.index) driftSpots.push({ x: c.x, z: c.z, r: 1.5 });
  if (def.index === 0) {
    driftSpots.push({ x: EMBER_ECHO.x, z: EMBER_ECHO.z, r: 1.5 });
    driftSpots.push({ x: EMBER_STAIR.x, z: EMBER_STAIR.z, r: 2.0 });
  }
  if (def.index === 4) driftSpots.push({ x: EMBER_HEARTH.x, z: EMBER_HEARTH.z, r: 5.0 });
  const drifts: THREE.Vector3[] = [];
  for (let k = 0; k < 10; k++) {
    const d = driftSpots[k];
    drifts.push(d ? new THREE.Vector3(d.x, d.z, d.r) : new THREE.Vector3(0, 0, 0));
  }

  const surfaceLive = { value: 0 };
  const mat = new THREE.MeshToonMaterial({ color: 0xffffff, gradientMap: getGradientMap() });
  const uniforms: Record<string, THREE.IUniform> = {
    uTime: EMBER_UNIFORMS.uTime,
    uCenter: EMBER_UNIFORMS.uCenter,
    uIsletRadius: EMBER_UNIFORMS.uIsletRadius,
    uBloom: EMBER_UNIFORMS.uBloom,
    uIsletIndex: { value: def.index },
    uSurface: { value: texture },
    uSurfaceLive: surfaceLive,
    uSurfMin: { value: new THREE.Vector2(field.minX, field.minZ) },
    uSurfInv: { value: 1 / extent },
    uSurfTexel: { value: 1 / field.size },
    uArenaR: { value: def.arenaRadius },
    uClearR: { value: def.clearRadius },
    uIsBoss: { value: def.index === 4 ? 1 : 0 },
    uPathSegs: { value: pathVecs },
    uPathCount: { value: segs.length },
    uPathWidth: { value: PATH_WIDTH },
    uPools: { value: pools },
    uPoolCount: { value: EMBER_POOLS[def.index]?.length ?? 0 },
    uChannels: { value: channels },
    uChannelCount: { value: EMBER_CHANNELS[def.index]?.length ?? 0 },
    uSprings: { value: springs },
    uSpringCount: { value: EMBER_SPRINGS[def.index]?.length ?? 0 },
    uDrifts: { value: drifts },
  };

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uNoiseTex = NOISE_TEXTURE_UNIFORM;
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vWPos;
${emberNoiseGLSL}
float emberGroundLift(vec2 p) {
  vec2 hq = emberRot2(p) * 0.62 + vec2(0.37, 0.11);
  vec2 hs = vec2(1.0, 1.7320508);
  vec2 ha = mod(hq, hs) - hs * 0.5;
  vec2 hb = mod(hq - vec2(0.5, 0.8660254), hs) - hs * 0.5;
  vec2 gv = dot(ha, ha) < dot(hb, hb) ? ha : hb;
  vec2 hcell = floor(hq - gv + 0.5);
  float r1 = emberHash21(hcell + 2.3);
  float r2 = emberHash21(hcell + 8.1);
  float lift = (r1 - 0.5) * 0.055;
  lift += smoothstep(0.76, 0.92, r2) * 0.032;
  lift -= smoothstep(0.76, 0.92, 1.0 - r2) * 0.028;
  return lift;
}`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
{
  vec2 gp = (modelMatrix * vec4(transformed, 1.0)).xz;
  transformed.y += emberGroundLift(gp);
}`
      )
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
{
  vec4 wp = vec4(transformed, 1.0);
  wp = modelMatrix * wp;
  vWPos = wp.xyz;
}`
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
${emberBloomUniformDecl}
uniform int uIsletIndex;
uniform sampler2D uSurface;
uniform float uSurfaceLive;
uniform vec2 uSurfMin;
uniform float uSurfInv;
uniform float uSurfTexel;
uniform float uArenaR;
uniform float uClearR;
uniform float uIsBoss;
uniform vec4 uPathSegs[7];
uniform int uPathCount;
uniform float uPathWidth;
uniform vec3 uPools[3];
uniform int uPoolCount;
uniform vec4 uChannels[3];
uniform int uChannelCount;
uniform vec3 uSprings[3];
uniform int uSpringCount;
uniform vec3 uDrifts[10];
varying vec3 vWPos;
vec3 emberGroundGlow = vec3(0.0);
${emberNoiseGLSL}
${emberFunctions}
${groundFunctions()}
`
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
diffuseColor.rgb = emberGround(vWPos.xz, emberGroundGlow);`
      )
      .replace(
        'vec3 outgoingLight = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse + totalEmissiveRadiance;',
        `vec3 outgoingLight = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse + totalEmissiveRadiance;
outgoingLight += emberGroundGlow;`
      );
  };
  mat.customProgramCacheKey = () => `ember_ground_${def.index}`;
  return { mat, texture, data, surfaceLive };
}

function groundFunctions(): string {
  return /* glsl */ `
float sdRoundBox(vec2 p, vec2 b, float r) {
  vec2 q = abs(p) - b + r;
  return min(max(q.x, q.y), 0.0) + length(max(q, 0.0)) - r;
}

float emberPathSegInfo(vec2 p, out float along, out float lat) {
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

vec4 emberSurface(vec2 p) {
  vec2 suv = (p - uSurfMin) * uSurfInv;
  vec2 warp = vec2(emberNoise(emberRot2(p) * 0.75 + vec2(2.3, 5.1)), emberNoise(emberRot2(p) * 0.75 + vec2(8.7, 1.9))) - 0.5;
  suv += warp * uSurfTexel * 2.2;
  float o = uSurfTexel * 0.85;
  vec4 s = texture2D(uSurface, suv) * 4.0;
  s += (texture2D(uSurface, suv + vec2(o, 0.0)) + texture2D(uSurface, suv - vec2(o, 0.0))
      + texture2D(uSurface, suv + vec2(0.0, o)) + texture2D(uSurface, suv - vec2(0.0, o))) * 2.0;
  s += texture2D(uSurface, suv + vec2(o, o)) + texture2D(uSurface, suv + vec2(-o, o))
     + texture2D(uSurface, suv + vec2(o, -o)) + texture2D(uSurface, suv + vec2(-o, -o));
  return s / 16.0;
}

vec3 emberGround(vec2 p, out vec3 glow) {
  int ii = uIsletIndex;
  float lbRaw = emberLocalBloom(p, ii);
  vec2 lp = p - uCenter[ii];
  float dc = length(lp);
  glow = vec3(0.0);
  // Pixel size in world units. Derivatives are taken here because they are undefined inside branches.
  float foot = (length(dFdx(p)) + length(dFdy(p))) * 0.64;

  float n1 = emberFbm(emberRot2(p * 0.155) + vec2(3.1, 1.7));
  float n2 = emberFbm(p * 0.36 + vec2(7.7, 2.2));
  float n3 = emberNoise(p * 1.35 + vec2(11.0, 4.0));
  float spreadN = emberFbm(emberRot2(p * 0.42) + vec2(4.0, 9.0)) - 0.5;
  float lb = smoothstep(0.06, 0.94, lbRaw * 1.08 + spreadN * 0.24);
  float calm = smoothstep(uClearR * 0.42, uClearR * 1.1, dc);

  const vec3 cAshDark = ${glslHex(0x373346)};
  const vec3 cAshMid = ${glslHex(0x4a455c)};
  const vec3 cAshLight = ${glslHex(0x635e78)};
  const vec3 cAshEdge = ${glslHex(0x938ba4)};
  const vec3 cAshShadow = ${glslHex(0x292637)};
  const vec3 cHealDark = ${glslHex(0x252034)};
  const vec3 cHealMid = ${glslHex(0x322b3f)};
  const vec3 cHealLight = ${glslHex(0x443a4f)};
  const vec3 cHealEdge = ${glslHex(0x77616f)};
  const vec3 cHealPlum = ${glslHex(0x2b213a)};
  const vec3 cJointB = ${glslHex(0x272333)};
  const vec3 cJointH = ${glslHex(0x15111c)};
  const vec3 cSeamMaroon = ${glslHex(0x5c2e49)};
  const vec3 cSeamMaroonGlow = ${glslHex(0x894268)};
  const vec3 cSeamAmber = ${glslHex(0xffb04a)};
  const vec3 cSeamGold = ${glslHex(0xffd27a)};
  const vec3 cMossDark = ${glslHex(0x2e5943)};
  const vec3 cMossLight = ${glslHex(0x79b163)};

  // ---- hexagonal basalt columns ----
  vec2 hq = emberRot2(p) * 0.62 + vec2(0.37, 0.11);
  vec2 hs = vec2(1.0, 1.7320508);
  vec2 ha = mod(hq, hs) - hs * 0.5;
  vec2 hb = mod(hq - vec2(0.5, 0.8660254), hs) - hs * 0.5;
  vec2 gv = dot(ha, ha) < dot(hb, hb) ? ha : hb;
  vec2 hcell = floor(hq - gv + 0.5);
  float hrand = emberHash21(hcell + 2.3);
  float hrand2 = emberHash21(hcell + 8.1);
  float hrand3 = emberHash21(hcell + 17.5);
  float hd = max(abs(gv.x), abs(gv.x) * 0.5 + abs(gv.y) * 0.8660254);
  float edge = 0.5 - hd;
  float fw = fwidth(edge);
  vec2 sun2 = vec2(-0.628, 0.778);
  vec2 edgeDir = normalize(gv + vec2(1e-5, 0.0));
  float litSide = clamp(0.5 + dot(edgeDir, sun2) * 0.95, 0.0, 1.0);
  float facet = clamp(0.5 + dot(gv, sun2) * 1.45, 0.0, 1.0);
  float bevel = smoothstep(0.0, 0.06, edge);
  float bevelBand = smoothstep(0.025, 0.07, edge) * (1.0 - smoothstep(0.07, 0.14, edge));
  float innerShade = (1.0 - smoothstep(0.0, 0.05, edge)) * 0.42;
  float liftTone = (smoothstep(0.62, 0.86, hrand2) - smoothstep(0.62, 0.86, 1.0 - hrand2)) * 0.13;

  vec3 healCol = mix(cHealDark, cHealMid, smoothstep(0.05, 0.85, hrand));
  healCol = mix(healCol, cHealLight, smoothstep(0.5, 0.95, hrand3) * 0.58);
  healCol = mix(healCol, cHealPlum, smoothstep(0.5, 0.95, hrand2) * 0.36);
  healCol *= 0.84 + 0.26 * hrand3 + liftTone;
  healCol *= 0.8 + 0.32 * facet;
  healCol = mix(healCol, cHealDark * 0.68, innerShade);
  healCol = mix(healCol, cHealEdge, bevelBand * (0.2 + 0.5 * litSide) * (0.55 + 0.45 * hrand2));
  healCol *= 0.95 + 0.1 * bevel;

  vec3 ashCol = mix(cAshDark, cAshMid, smoothstep(0.05, 0.85, hrand));
  ashCol = mix(ashCol, cAshLight, smoothstep(0.5, 0.95, hrand3) * 0.56);
  ashCol = mix(ashCol, cAshShadow, smoothstep(0.55, 0.95, 1.0 - hrand2) * 0.35);
  ashCol *= 0.85 + 0.25 * hrand3 + liftTone;
  ashCol *= 0.8 + 0.34 * facet;
  ashCol = mix(ashCol, cAshShadow * 0.8, innerShade);
  ashCol = mix(ashCol, cAshEdge, bevelBand * (0.2 + 0.5 * litSide) * (0.55 + 0.45 * hrand2));
  ashCol *= 0.95 + 0.1 * bevel;

  // soft ash drifts in the lee of props
  float driftMask = 0.0;
  vec2 leeDir = vec2(0.628, -0.778);
  vec2 leePerp = vec2(0.778, 0.628);
  for (int k = 0; k < 10; k++) {
    vec3 dr = uDrifts[k];
    if (dr.z <= 0.01) continue;
    vec2 rel = p - dr.xy;
    float al = dot(rel, leeDir);
    float pe = dot(rel, leePerp);
    vec2 el = vec2(al / (dr.z * 1.65 + 0.9), pe / (dr.z * 0.95 + 0.55));
    float dd = length(el);
    float dn = 0.72 + 0.52 * n3;
    driftMask = max(driftMask, 1.0 - smoothstep(0.25, 1.15, dd / dn));
  }
  driftMask *= 0.5 + 0.5 * emberNoise(p * 1.7 + vec2(1.3, 4.2));
  vec3 driftBl = mix(${glslHex(0x716b85)}, ${glslHex(0x9892a8)}, smoothstep(0.25, 0.82, n3 * 0.45 + n2 * 0.55));
  vec3 driftHl = mix(${glslHex(0x746470)}, ${glslHex(0xa69097)}, smoothstep(0.25, 0.82, n3 * 0.45 + n2 * 0.55));
  float ashDrift = smoothstep(0.42, 0.76, n1 * 0.62 + n2 * 0.38);
  ashCol = mix(ashCol, driftBl, max(ashDrift * 0.5, driftMask * 0.72));
  healCol = mix(healCol, driftHl, driftMask * 0.58);

  vec3 col = mix(ashCol, healCol, lb);

  // ---- dark joints and connected glowing seam runs ----
  float seam = 1.0 - smoothstep(0.0, 0.022 + fw * 0.85, edge);
  col = mix(col, mix(cJointB, cJointH, lb), seam * 0.9);

  float nearPool = 0.0;
  for (int k = 0; k < 3; k++) {
    if (k >= uPoolCount) break;
    vec3 pl = uPools[k];
    float d = distance(p, pl.xy);
    nearPool = max(nearPool, 1.0 - smoothstep(pl.z + 0.3, pl.z + 2.9, d));
  }
  float nearChannel = 0.0;
  for (int k = 0; k < 3; k++) {
    if (k >= uChannelCount) break;
    vec4 ch = uChannels[k];
    vec2 ba = ch.zw - ch.xy;
    float h = clamp(dot(p - ch.xy, ba) / max(dot(ba, ba), 0.0001), 0.0, 1.0);
    float dist = length(p - (ch.xy + ba * h));
    nearChannel = max(nearChannel, 1.0 - smoothstep(1.05, 2.4, dist));
  }
  float rimZone = smoothstep(0.58, 0.94, dc / max(uIsletRadius[ii], 1.0));
  float springZone = 0.0;
  for (int k = 0; k < 3; k++) {
    if (k >= uSpringCount) break;
    vec3 sp = uSprings[k];
    springZone = max(springZone, 1.0 - smoothstep(sp.z, sp.z + 2.1, distance(p, sp.xy)));
  }
  float clusterF = emberFbm(emberRot2(p * 0.33) + vec2(6.1, 2.7));
  float node = nearPool * 1.35 + nearChannel * 0.7 + rimZone * 0.95 + (clusterF - 0.5) * 0.58 - 0.62;
  float cellLit = smoothstep(0.02, 0.2, node + (hrand2 - 0.5) * 0.18);
  float glowLine = 1.0 - smoothstep(0.0, 0.014 + fw * 0.7, edge);
  float glowHalo = 1.0 - smoothstep(0.0, 0.075 + fw * 0.5, edge);
  float litMask = cellLit * mix(0.86, 1.0, hrand3);
  float pulseB = 0.68 + 0.32 * sin(uTime * 0.85 + p.x * 0.31 + p.y * 0.27 + clusterF * 5.0);
  float pulseH = 0.74 + 0.26 * sin(uTime * 1.35 + p.x * 0.42 + p.y * 0.23 + clusterF * 4.0);

  col = mix(col, cSeamMaroon * 0.72, glowHalo * litMask * (1.0 - lb) * 0.2);
  col = mix(col, cSeamMaroon, glowLine * litMask * (1.0 - lb) * 0.86);
  glow += cSeamMaroonGlow * glowLine * litMask * (1.0 - lb) * pulseB * 0.24;

  col = mix(col, ${glslHex(0x8a5636)} * 0.72, glowHalo * litMask * lb * 0.17);
  col = mix(col, mix(cSeamAmber, cSeamGold, smoothstep(0.55, 0.95, hrand2)), glowLine * litMask * lb * 0.86);
  col = mix(col, cSeamGold, glowLine * litMask * lb * smoothstep(0.6, 0.9, hrand3) * 0.32);
  glow += cSeamAmber * (glowLine * 0.85 + glowHalo * 0.12) * litMask * lb * pulseH * 0.42;

  // moss creeping along healed joints near the rim and springs
  float mossN = emberFbm(emberRot2(p * 0.52) + vec2(11.0, 3.0));
  float mossMask = smoothstep(0.43, 0.7, mossN * 0.62 + rimZone * 0.5 + springZone * 0.5) * smoothstep(0.22, 0.75, lb);
  float mossEdge = 1.0 - smoothstep(0.0, 0.11 + fw, edge);
  if (mossMask > 0.002) {
    vec3 mossCol = mix(cMossDark, cMossLight, smoothstep(0.3, 0.85, emberNoise(p * 2.7)));
    col = mix(col, mossCol, mossMask * max(mossEdge, 0.0) * 0.86);
    col = mix(col, mossCol * 0.78, mossMask * smoothstep(0.72, 0.88, mossN) * 0.32);
  }

  // tiny mica flecks and warm sparks
  vec2 fg = emberRot2(p) * 2.75;
  vec2 fid = floor(fg);
  vec2 ff = fract(fg) - 0.5;
  float fh = emberHash21(fid + 4.3);
  vec2 fpos = (vec2(emberHash21(fid + 1.1), emberHash21(fid + 9.2)) - 0.5) * 0.6;
  float fd = length(ff - fpos);
  float fAA = fwidth(fd) * 1.1 + 0.01;
  float fleck = (1.0 - smoothstep(0.022, 0.055 + fAA, fd)) * step(0.92, fh);
  col = mix(col, mix(${glslHex(0xa39bb4)}, ${glslHex(0xffd28a)}, lb), fleck * 0.4);
  glow += ${glslHex(0xffb85a)} * fleck * lb * 0.28;

  // ---- worn stone path ----
  float pAlong;
  float pLat;
  float pd = emberPathSegInfo(p, pAlong, pLat);
  float pAA = min(fwidth(pd), 0.2) * 1.15 + 0.02;
  if (pd < uPathWidth * 0.5 + 0.8) {
    float wob = (emberFbm(emberRot2(p * 1.2) * 0.9 + vec2(3.0, 1.0)) - 0.5) * 0.42 + (emberNoise(p * 2.5) - 0.5) * 0.1;
    float edgeD = pd + wob;
    float halfW = uPathWidth * 0.5;
    float pm = 1.0 - smoothstep(halfW - 0.12 - pAA, halfW + 0.12 + pAA, edgeD);
    float rowW = 0.66;
    float stoneL = 0.92;
    float rowIdx = floor(pLat / rowW);
    float rowOff = mod(rowIdx, 2.0) * 0.5 * stoneL;
    vec2 sc = vec2(pAlong + rowOff, pLat);
    vec2 cell = vec2(floor(sc.x / stoneL), rowIdx);
    vec2 cc = vec2((fract(sc.x / stoneL) - 0.5) * stoneL, (fract(pLat / rowW) - 0.5) * rowW);
    cc += (vec2(emberHash21(cell + 2.1), emberHash21(cell + 9.3)) - 0.5) * 0.06;
    float stoneH = emberHash21(cell + 4.7);
    float stoneD = sdRoundBox(cc, vec2(stoneL * 0.5 - 0.055, rowW * 0.5 - 0.055), 0.14);
    float stoneAA = min(foot, 0.08) * 1.15 + 0.012;
    float stone = 1.0 - smoothstep(-0.025, 0.035 + stoneAA, stoneD);
    float innerBevel = smoothstep(-0.13, -0.025, stoneD);
    vec3 stoneB = mix(${glslHex(0x6e667c)}, ${glslHex(0x9a91a6)}, stoneH);
    stoneB = mix(stoneB, ${glslHex(0xbdb3c2)}, innerBevel * 0.3);
    stoneB *= 0.94 + 0.1 * emberNoise(p * 3.1 + stoneH * 7.0);
    vec3 stoneHv = mix(${glslHex(0x3f3448)}, ${glslHex(0x5c4c60)}, stoneH);
    stoneHv = mix(stoneHv, ${glslHex(0x8a6f7c)}, innerBevel * 0.42);
    vec3 stoneCol = mix(stoneB, stoneHv, lb);
    vec3 jointCol = mix(${glslHex(0x3e394c)}, ${glslHex(0x231b25)}, lb);
    float border = smoothstep(halfW - 0.24, halfW - 0.04, edgeD);
    vec3 pathCol = mix(jointCol, stoneCol, stone);
    pathCol = mix(pathCol, mix(${glslHex(0x514959)}, ${glslHex(0x3c2c33)}, lb), border * 0.7);
    float dash = (1.0 - smoothstep(0.018, 0.05 + pAA, abs(pLat))) * step(0.5, fract(pAlong * 1.15));
    pathCol = mix(pathCol, ${glslHex(0x9a6a48)}, dash * lb * 0.5);
    glow += ${glslHex(0xffa441)} * dash * pm * lb * 0.16;
    col = mix(col, pathCol, pm * 0.97);
  }

  // ---- arena sigil / boss forge wheel ----
  float ang = atan(lp.y, lp.x);
  float ringAA = fwidth(dc) * 1.0 + 0.012;
  float sigil = 0.0;
  float sigilStrong = 0.0;
  if (uIsBoss > 0.5) {
    float r1 = 10.5;
    float r2 = 7.9;
    float r3 = 5.2;
    float r4 = 2.5;
    float o1 = 1.0 - smoothstep(0.055, 0.14 + ringAA, abs(dc - r1));
    float o2 = 1.0 - smoothstep(0.035, 0.085 + ringAA, abs(dc - r2));
    float o3 = 1.0 - smoothstep(0.035, 0.08 + ringAA, abs(dc - r3));
    float o4 = 1.0 - smoothstep(0.035, 0.08 + ringAA, abs(dc - r4));
    float sp = abs(fract((ang / 6.2831853 + 0.5) * 16.0) - 0.5);
    float spoke = (1.0 - smoothstep(0.022, 0.055, sp)) * smoothstep(r3, r3 + 0.2, dc) * (1.0 - smoothstep(r1 - 0.2, r1, dc));
    float sp2 = abs(fract((ang / 6.2831853 + 0.5) * 8.0 + 0.5) - 0.5);
    float spoke2 = (1.0 - smoothstep(0.028, 0.065, sp2)) * smoothstep(r4, r4 + 0.2, dc) * (1.0 - smoothstep(r3 - 0.2, r3, dc));
    float wed = abs(fract((ang / 6.2831853 + 0.5) * 8.0 + 0.5) - 0.5);
    float wedge = smoothstep(r2 + 0.22, r2 + 0.55, dc) * (1.0 - smoothstep(r1 - 0.5, r1 - 0.22, dc)) * (1.0 - smoothstep(0.2, 0.27, wed));
    float hub = 1.0 - smoothstep(r4 - 0.35, r4 - 0.2, dc);
    float teeth = abs(fract((ang / 6.2831853 + 0.5) * 32.0) - 0.5);
    float tooth = (1.0 - smoothstep(0.13, 0.2, teeth)) * smoothstep(r1 - 0.45, r1 - 0.2, dc) * (1.0 - smoothstep(r1 + 0.22, r1 + 0.42, dc));
    sigil = max(max(max(o1, o2 * 0.9), max(o3 * 0.85, o4 * 0.85)), max(max(spoke * 0.8, spoke2 * 0.72), max(wedge * 0.36, max(hub * 0.28, tooth * 0.5))));
    sigilStrong = max(max(o1, o2 * 0.8), max(spoke * 0.55, o3 * 0.6));
  } else {
    float rO = uArenaR * 0.97;
    float rI = uArenaR * 0.64;
    float ringO = 1.0 - smoothstep(0.035, 0.07 + ringAA, abs(dc - rO));
    float ringI = 1.0 - smoothstep(0.022, 0.05 + ringAA, abs(dc - rI));
    float sector = (ang / 6.2831853 + 0.5) * 12.0;
    float sfac = fract(sector) - 0.5;
    float tick = (1.0 - smoothstep(0.05, 0.1, abs(sfac)))
      * smoothstep(rI - 0.03, rI + 0.03, dc) * (1.0 - smoothstep(rO - 0.03, rO + 0.03, dc));
    float innerDot = 1.0 - smoothstep(0.1, 0.17, abs(dc - uArenaR * 0.26));
    sigil = max(max(ringO, ringI * 0.85), max(tick * 0.7, innerDot * 0.38));
    sigilStrong = max(ringO, ringI * 0.7);
  }
  vec3 inlayCol = mix(${glslHex(0x484054)}, ${glslHex(0x5c4430)}, lb);
  vec3 inlayHi = mix(${glslHex(0x685f78)}, ${glslHex(0x9e7450)}, lb);
  float pulse = 0.72 + 0.28 * sin(uTime * 1.7 + ang * 2.0);
  col = mix(col, inlayCol, sigil * 0.5);
  col = mix(col, inlayHi, sigilStrong * 0.45);
  glow += mix(${glslHex(0x8c2a20)}, ${glslHex(0xffab4a)}, lb) * sigilStrong * mix(0.05, 0.11, lb) * pulse;

  // ---- pool basins, rims, channel grooves ----
  float groove = 0.0;
  float channelEdge = 0.0;
  for (int k = 0; k < 3; k++) {
    if (k >= uChannelCount) break;
    vec4 ch = uChannels[k];
    vec2 ba = ch.zw - ch.xy;
    float h = clamp(dot(p - ch.xy, ba) / max(dot(ba, ba), 0.0001), 0.0, 1.0);
    float dist = length(p - (ch.xy + ba * h));
    float hw = 1.0;
    groove = max(groove, 1.0 - smoothstep(hw - 0.08, hw + 0.06, dist));
    float lineD = abs(dist - hw);
    channelEdge = max(channelEdge, 1.0 - smoothstep(0.025, 0.08 + fwidth(dist) * 0.8, lineD));
  }
  float poolIn = 0.0;
  float poolRim = 0.0;
  float poolRimOuter = 0.0;
  float poolEdgeLine = 0.0;
  for (int k = 0; k < 3; k++) {
    if (k >= uPoolCount) break;
    vec3 pl = uPools[k];
    float d = distance(p, pl.xy);
    float r = pl.z;
    poolIn = max(poolIn, 1.0 - smoothstep(r - 0.1, r + 0.02, d));
    poolEdgeLine = max(poolEdgeLine, 1.0 - smoothstep(0.035, 0.085 + fwidth(d), abs(d - r)));
    poolRim = max(poolRim, smoothstep(r + 0.74, r + 0.34, d) * smoothstep(r - 0.02, r + 0.08, d));
    poolRimOuter = max(poolRimOuter, 1.0 - smoothstep(0.04, 0.1 + fwidth(d), abs(d - (r + 0.74))));
  }
  float basinN = emberFbm(emberRot2(p * 1.7) + vec2(2.0, 5.0));
  vec3 basin = mix(${glslHex(0x1b1422)}, ${glslHex(0x302231)}, basinN);
  basin *= 0.88 + 0.2 * emberNoise(p * 3.1);
  vec3 rimCol = mix(${glslHex(0x473a4e)}, ${glslHex(0x42323c)}, lb);
  rimCol *= 0.82 + 0.3 * emberFbm(emberRot2(p * 2.4) + vec2(6.0, 2.0));
  col = mix(col, rimCol, poolRim * 0.9);
  col = mix(col, mix(${glslHex(0x5b4c62)}, ${glslHex(0x60474a)}, lb), poolRimOuter * 0.45);
  col = mix(col, basin, groove * 0.93);
  col = mix(col, mix(${glslHex(0x51465c)}, ${glslHex(0x5c4140)}, lb), channelEdge * 0.4);
  col = mix(col, basin, poolIn);
  col = mix(col, mix(${glslHex(0x71637f)}, ${glslHex(0x8a6250)}, lb), poolEdgeLine * 0.65);
  glow *= 1.0 - max(poolIn, groove);

  // ---- hot springs at the edges ----
  float springCover = 0.0;
  float springSheen = 0.0;
  for (int k = 0; k < 3; k++) {
    if (k >= uSpringCount) break;
    vec3 sp = uSprings[k];
    float d = distance(p, sp.xy);
    float r = sp.z;
    float disc = 1.0 - smoothstep(r - 0.08, r + 0.04, d);
    float ring = smoothstep(r + 0.46, r + 0.12, d) * smoothstep(r - 0.04, r + 0.06, d);
    vec3 crust = mix(${glslHex(0x6a6276)}, ${glslHex(0xd9c2a0)}, lb);
    crust *= 0.86 + 0.24 * emberNoise(p * 4.0);
    col = mix(col, crust, ring * 0.85);
    vec3 dry = mix(${glslHex(0x393144)}, ${glslHex(0x584c5f)}, basinN);
    vec3 water = mix(${glslHex(0x1a7680)}, ${glslHex(0x2bb8ae)}, smoothstep(0.25, 0.8, emberNoise(p * 1.9 + vec2(uTime * 0.08, 0.0))));
    float ripple = 0.5 + 0.5 * sin(d * 7.5 - uTime * 1.5 + basinN * 4.0);
    water = mix(water, ${glslHex(0x9deee0)}, smoothstep(0.84, 0.98, ripple) * 0.42);
    float shore = smoothstep(r - 0.42, r - 0.08, d);
    water = mix(water, ${glslHex(0xdcfff5)}, shore * 0.5);
    col = mix(col, mix(dry, water, lb), disc);
    springCover = max(springCover, disc);
    springSheen += smoothstep(0.88, 0.99, ripple) * disc * 0.3;
  }
  glow *= 1.0 - springCover;
  glow += ${glslHex(0x46cfc2)} * springCover * lb * 0.05;
  glow += ${glslHex(0xfff0d0)} * springSheen * lb * 0.07;

  // ---- fire, wet puddles and charged water from the surface field ----
  // Most ground is neither burnt, burning nor wet.
  vec4 surf = uSurfaceLive > 0.5 ? emberSurface(p) : vec4(0.0);
  if (surf.r > 0.3 || surf.g > 0.2 || surf.a > 0.015) {
    float burning = surf.r;
    float wet = surf.g;
    float charged = surf.b;
    float charA = surf.a;
    float charWob = (emberFbm(emberRot2(p * 1.15) + vec2(5.0, 2.0)) - 0.5) * 0.18;
    float charMask = smoothstep(0.12 + charWob, 0.5 + charWob, charA);
    vec3 scorch = mix(col, ${glslHex(0x261f2e)} * (0.7 + 0.5 * emberNoise(p * 2.6)), 0.72);
    col = mix(col, scorch, charMask * 0.8);

    float heat = smoothstep(0.42, 0.85, burning);
    vec2 fq = emberRot2(p) * 0.95;
    fq += 0.55 * vec2(sin(fq.y * 1.7 + uTime * 1.3), sin(fq.x * 1.9 - uTime * 1.1));
    fq += 0.28 * vec2(sin(fq.y * 3.7 - uTime * 1.9), cos(fq.x * 3.3 + uTime * 1.6));
    float fireVein = 1.0 - abs(emberNoise(fq + vec2(0.0, -uTime * 0.35)) * 2.0 - 1.0);
    float rimFlick = 0.72 + 0.28 * sin(uTime * 7.2 + p.x * 3.1 + p.y * 2.7 + emberFbm(emberRot2(p)) * 5.0);
    float hotRim = smoothstep(0.34, 0.5, burning) * (1.0 - smoothstep(0.5, 0.68, burning)) * smoothstep(0.5, 0.92, fireVein);
    col = mix(col, ${glslHex(0xc8402e)}, hotRim * rimFlick * 0.7);
    glow += ${glslHex(0xd8503a)} * hotRim * rimFlick * 0.4;

    // Hero fire is charred ground with thin embers: only pools and surges may be solid orange.
    float ember = smoothstep(0.84, 0.97, fireVein);
    col = mix(col, ${glslHex(0x2a1420)}, heat * 0.72);
    col = mix(col, ${glslHex(0xd84a34)}, ember * heat * 0.8);
    glow += ${glslHex(0xd84a34)} * ember * heat * 0.5;

    float wetWob = wet + (emberNoise(emberRot2(p * 1.4) + vec2(3.0, 7.0)) - 0.5) * 0.08;
    float puddle = smoothstep(0.25, 0.33, wetWob);
    if (puddle > 0.001) {
      float ripPhase = dc * 2.3 + emberNoise(emberRot2(p * 0.9) + vec2(4.0, 1.0)) * 2.8;
      float ripple = 0.5 + 0.5 * sin(ripPhase * 2.0 - uTime * 1.9);
      float ripLine = smoothstep(0.87, 0.97, ripple);
      vec3 water = mix(${glslHex(0x154258)}, ${glslHex(0x2696a8)}, 0.45 + 0.32 * emberNoise(emberRot2(p) * 1.7 + vec2(uTime * 0.12, 3.0)));
      water = mix(water, ${glslHex(0xa6ece6)}, ripLine * 0.36);
      vec2 gg = emberRot2(p) * 4.0 + vec2(uTime * 0.22, 0.0);
      vec2 gid = floor(gg);
      vec2 gf = fract(gg) - 0.5;
      float gh = emberHash21(gid + 2.2);
      float twinkle = pow(max(0.0, sin(uTime * (1.5 + gh * 2.1) + gh * 24.0)), 7.0);
      vec2 gp = (vec2(emberHash21(gid + 1.1), emberHash21(gid + 5.3)) - 0.5) * 0.5;
      float glint = (1.0 - smoothstep(0.025, 0.07, length(gf - gp))) * step(0.72, gh) * twinkle;
      water += ${glslHex(0xfff1dc)} * glint * 0.75;
      float outerRim = smoothstep(0.25, 0.295, wetWob) * (1.0 - smoothstep(0.295, 0.34, wetWob));
      float shore = smoothstep(0.33, 0.38, wetWob) * (1.0 - smoothstep(0.38, 0.52, wetWob));
      water = mix(water, water * vec3(0.55, 0.72, 0.84), shore * 0.55);
      water = mix(water, ${glslHex(0xb9f2e8)}, outerRim * 0.4);
      if (charged > 0.03) {
        float tStep = floor(uTime * 10.0);
        float ridge = 1.0 - abs(emberNoise(p * 3.6 + vec2(tStep * 0.73, tStep * 0.41)) * 2.0 - 1.0);
        float ridge2 = 1.0 - abs(emberNoise(p * 8.4 + vec2(tStep * 0.37, 1.7)) * 2.0 - 1.0);
        float bolt = smoothstep(0.955, 0.992, ridge) + smoothstep(0.962, 0.996, ridge * 0.5 + ridge2 * 0.5) * 0.6;
        float flick = 0.55 + 0.45 * sin(uTime * 22.0 + emberHash21(floor(p * 3.1)) * 19.0);
        float arc = clamp(bolt * charged * flick, 0.0, 1.0);
        water = mix(water, mix(${glslHex(0xffd166)}, ${glslHex(0xfff8f0)}, 0.5) * 1.35, arc * 0.92);
        glow += ${glslHex(0xffd166)} * arc * 0.9;
      }
      glow += water * puddle * 0.14;
      col = mix(col, water, puddle * 0.94);
    }
  }

  float basinSpill = nearPool * (1.0 - max(poolIn, groove));
  col = mix(col, col * 1.08 + ${glslHex(0xffbd86)} * 0.1, basinSpill * 0.55);
  glow += ${glslHex(0xffa45c)} * nearPool * nearPool * 0.03 * (1.0 - max(poolIn, groove));
  float coolShade = smoothstep(0.3, 0.75, emberFbm(emberRot2(p * 0.21) + vec2(2.4, 9.3)));
  col = mix(col, col * vec3(0.86, 0.84, 1.08), coolShade * 0.35);
  float edgeAO = smoothstep(0.8, 1.02, dc / max(uIsletRadius[ii], 1.0)) * 0.24;
  col *= 1.0 - edgeAO * (0.7 + 0.3 * n1);
  return col;
}
`;
}

export function createEmberTerrain(def: EmberIsletDef, field: SurfaceField, quality: 'high' | 'low'): EmberTerrainView {
  const groundGeo = buildGroundGeometry(def, quality);
  const gm = createGroundMaterial(def, field);
  const ground = new THREE.Mesh(groundGeo, gm.mat);
  ground.position.set(def.x, 0, def.z);
  ground.receiveShadow = true;
  ground.renderOrder = GROUND_ORDER;
  ground.name = `ember_ground_${def.index}`;

  const lipGeo = buildLipGeometry(def, quality);
  const lipMat = createEmberToonMaterial({
    vertexColors: true,
    flatShading: true,
    islet: def.index,
    rim: 0.14,
    ashDust: 0.35,
  });
  const lip = new THREE.Mesh(lipGeo, lipMat);
  lip.position.set(def.x, 0, def.z);
  lip.castShadow = true;
  lip.receiveShadow = false;
  lip.name = `ember_lip_${def.index}`;

  const rockGeo = buildRockGeometry(def, quality);
  const rockMat = createEmberToonMaterial({
    vertexColors: true,
    flatShading: true,
    islet: def.index,
    rim: 0.08,
    ashDust: 0.1,
  });
  const rock = new THREE.Mesh(rockGeo, rockMat);
  rock.position.set(def.x, 0, def.z);
  rock.castShadow = false;
  rock.receiveShadow = false;
  rock.name = `ember_rock_${def.index}`;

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

void EMBER_PATHS;
