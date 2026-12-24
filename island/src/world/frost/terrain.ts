import * as THREE from 'three';
import type { FrostIsletDef, PathSeg, RockSpot } from './layout.ts';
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
import { mulberry32 } from '../noise.ts';

export interface FrostTerrainView {
  ground: THREE.Mesh;
  lip: THREE.Mesh;
  rock: THREE.Mesh;
  surfaceTexture: THREE.DataTexture;
  surfaceData: Uint8Array;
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
  const circ = Math.PI * 2 * def.radius;
  const colW = quality === 'high' ? 0.74 : 1.3;
  const nCols = Math.max(28, Math.round(circ / colW));
  const cTopLit = new THREE.Color(0xe3ecf8);
  const cTopMid = new THREE.Color(0xc4d2e8);
  const cTopDark = new THREE.Color(0x9cadd0);
  const cFaceA = new THREE.Color(0x7f91b6);
  const cFaceB = new THREE.Color(0x5f7098);
  const cFaceDeep = new THREE.Color(0x45557c);
  const cSkirtA = new THREE.Color(0x4c5c84);
  const cSkirtB = new THREE.Color(0x36446a);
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
    const topH = 0.01 + r1 * 0.055;
    const shoulder = 1.022 + r2 * 0.03;
    const drop = 0.9 + r3 * 0.65;
    const p = {
      tiL: pt(a0, RL * 0.993, topH),
      tiR: pt(a1, RR * 0.993, topH),
      toL: pt(a0, RL * shoulder, topH - 0.025),
      toR: pt(a1, RR * shoulder, topH - 0.025),
      soL: pt(a0, RL * (shoulder + 0.02), topH - drop * 0.5),
      soR: pt(a1, RR * (shoulder + 0.02), topH - drop * 0.5),
      boL: pt(a0, RM * (shoulder - 0.005), topH - drop),
      boR: pt(a1, RM * (shoulder - 0.005), topH - drop),
    };
    tmp
      .copy(cTopDark)
      .lerp(cTopMid, r2)
      .lerp(cTopLit, Math.max(0, r3 - 0.42) * 1.1);
    const topIn = tmp.clone().multiplyScalar(0.96);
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

  const skirtRows: [number, number, number][] = [
    [1.02, -1.0, 0],
    [1.0, -1.9, 1],
    [0.95, -2.75, 2],
    [0.86, -3.5, 3],
  ];
  const segs = quality === 'high' ? 64 : 36;
  const skirtCols = [cFaceDeep, cSkirtA, cSkirtB, cSkirtB];
  for (let r = 0; r < skirtRows.length - 1; r++) {
    const [m0, y0] = skirtRows[r]!;
    const [m1, y1] = skirtRows[r + 1]!;
    for (let s = 0; s < segs; s++) {
      const a0 = (s / segs) * Math.PI * 2;
      const a1 = ((s + 1) / segs) * Math.PI * 2;
      const R0 = boundaryRadius(def.index, a0);
      const R1 = boundaryRadius(def.index, a1);
      const wob0 = 1 + 0.03 * Math.sin(a0 * 7 + def.phase * 2);
      const wob1 = 1 + 0.03 * Math.sin(a1 * 7 + def.phase * 2);
      const p0: [number, number, number] = [Math.cos(a0) * R0 * m0 * wob0, y0, Math.sin(a0) * R0 * m0 * wob0];
      const p1: [number, number, number] = [Math.cos(a1) * R1 * m0 * wob1, y0, Math.sin(a1) * R1 * m0 * wob1];
      const p2: [number, number, number] = [Math.cos(a0) * R0 * m1 * wob0, y1, Math.sin(a0) * R0 * m1 * wob0];
      const p3: [number, number, number] = [Math.cos(a1) * R1 * m1 * wob1, y1, Math.sin(a1) * R1 * m1 * wob1];
      const ca = skirtCols[r]!.clone().multiplyScalar(0.9 + 0.16 * Math.sin(a0 * 3 + def.phase));
      const cb = skirtCols[r]!.clone().multiplyScalar(0.9 + 0.16 * Math.sin(a1 * 3 + def.phase));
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
  const cTop = new THREE.Color(0x64769e);
  const cMid = new THREE.Color(0x4a5b84);
  const cDeep = new THREE.Color(0x2e3c60);
  const cGlint = new THREE.Color(0x8fa8cf);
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
  return { mat, texture, data };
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

float frostFish(vec2 p, vec2 c, float ang, float len, float wid) {
  vec2 d = p - c;
  float ca = cos(ang), sa = sin(ang);
  vec2 q = vec2(ca * d.x + sa * d.y, -sa * d.x + ca * d.y);
  float body = 1.0 - smoothstep(0.72, 1.0, length(q / vec2(len, wid)));
  vec2 tq = vec2(q.x + len * 1.45, q.y);
  float tail = step(q.x, -len * 0.55) * (1.0 - smoothstep(0.0, len * 0.62, length(tq / vec2(len * 0.62, wid * 1.5))));
  float fin = 1.0 - smoothstep(0.0, 1.0, length((q - vec2(-len * 0.1, 0.0)) / vec2(len * 0.34, wid * 2.1)));
  return max(max(body, tail * 0.9), fin * 0.8);
}

vec3 frostGround(vec2 p, out vec3 glow) {
  int ii = uIsletIndex;
  float lbRaw = frostLocalBloom(p, ii);
  vec2 lp = p - uCenter[ii];
  float dc = length(lp);
  float R = max(uIsletRadius[ii], 1.0);
  float lt = uClock[ii] * lbRaw;
  glow = vec3(0.0);

  float n1 = frostFbm(frostRot2(p * 0.14) + vec2(3.1, 1.7));
  float n2 = frostFbm(p * 0.33 + vec2(7.7, 2.2));
  float n3 = frostNoise(p * 1.35 + vec2(11.0, 4.0));
  float spreadN = frostFbm(frostRot2(p * 0.4) + vec2(4.0, 9.0)) - 0.5;
  float lb = smoothstep(0.06, 0.94, lbRaw * 1.08 + spreadN * 0.22);
  float calm = smoothstep(uClearR * 0.42, uClearR * 1.1, dc);

  const vec3 cIceDeep = ${glslHex(0x4c69a8)};
  const vec3 cIceMid = ${glslHex(0x7490c7)};
  const vec3 cIceLight = ${glslHex(0x9eb8e2)};
  const vec3 cIcePale = ${glslHex(0xbacbe8)};
  const vec3 cSnowMid = ${glslHex(0x98acd4)};
  const vec3 cSnowLight = ${glslHex(0xb6c6e6)};
  const vec3 cSnowDrift = ${glslHex(0xd0ddf1)};
  const vec3 cSnowHi = ${glslHex(0xecf3fd)};
  const vec3 cCrackDark = ${glslHex(0x455a88)};
  const vec3 cCrackLight = ${glslHex(0xc6d6ee)};

  // ---- polished ice and packed snow base ----
  float iceField = frostFbm(frostRot2(p * 0.31) + vec2(5.2, 2.8));
  float iceThreshold = mix(0.5, 0.2, uIsLake);
  float iceMask = smoothstep(iceThreshold - 0.055, iceThreshold + 0.055, iceField);
  if (uIsLake > 0.5) iceMask = max(iceMask, 0.86);
  float lakeEdge = uIsLake > 0.5 ? smoothstep(0.78, 0.98, dc / R) : 0.0;
  iceMask *= 1.0 - lakeEdge * 0.7;

  // ice body: deep blue under current, pale streaks
  vec3 iceCol = mix(cIceDeep, cIceMid, smoothstep(0.22, 0.7, n1 * 0.5 + n2 * 0.5));
  iceCol = mix(iceCol, cIceLight, smoothstep(0.48, 0.9, frostFbm(frostRot2(p * 0.52) + vec2(8.0, 1.0))) * 0.55);
  float grainIce = frostNoise(frostRot2(p * 2.6) + vec2(1.0, 3.0));
  iceCol *= 0.91 + 0.16 * grainIce;
  // soft streaked reflections drawn in the shader
  vec2 rdir = vec2(0.72, 0.69);
  vec2 rperp = vec2(-0.69, 0.72);
  float rcoord = dot(p, rperp);
  float rAlong = dot(p, rdir);
  float rw = rcoord + (frostFbm(p * 0.23 + vec2(5.0, 1.0)) - 0.5) * 3.5;
  float band1 = frostFbm(vec2(rw * 1.9 + rAlong * 0.07, rAlong * 0.07) + vec2(2.2, 7.4));
  float band2 = frostFbm(vec2(rw * 4.2 - rAlong * 0.05, rAlong * 0.1) + vec2(9.1, 3.3));
  float streak = smoothstep(0.56, 0.75, band1) * 0.36 + smoothstep(0.64, 0.83, band2) * 0.22;
  float gloss = smoothstep(0.38, 0.82, band1) * (0.4 + 0.6 * frostNoise(vec2(rcoord * 0.8, rAlong * 0.08) + 4.0));
  vec3 reflCol = mix(${glslHex(0x93a8d4)}, ${glslHex(0xc2d4ee)}, lb);
  iceCol = mix(iceCol, reflCol, streak * (0.34 + 0.18 * lb));
  iceCol += ${glslHex(0xf6e6d8)} * gloss * streak * (0.05 + 0.08 * lb) * uSkyBloom;
  float wipe = sin(rcoord * 1.6 + frostNoise(p * 0.4) * 2.0) * 0.5 + 0.5;
  iceCol = mix(iceCol, iceCol * 1.1 + ${glslHex(0xb9c8e8)} * 0.06, wipe * 0.2);
  float microGlint = smoothstep(0.9, 0.985, frostNoise(p * 7.0 + vec2(3.0, 1.0)));
  iceCol += ${glslHex(0xeaf2ff)} * microGlint * 0.12 * iceMask;

  // hairline cracks on the ice
  vec2 cp = frostRot2(p * 0.44) + vec2(2.0, 5.0);
  cp += vec2(frostFbm(cp * 1.3 + 3.0), frostFbm(cp * 1.3 + 9.0)) * 0.65;
  float c1 = abs(frostFbm(cp * 2.3) * 2.0 - 1.0);
  float c2 = abs(frostNoise(frostRot2(p * 1.15) + vec2(6.0, 1.0)) * 2.0 - 1.0);
  float crack1 = 1.0 - smoothstep(0.0, 0.032, c1);
  float crack2 = 1.0 - smoothstep(0.0, 0.02, c2);
  float crackRegion = smoothstep(0.3, 0.74, frostFbm(frostRot2(p * 0.27) + vec2(1.3, 6.2)));
  float crack = clamp((crack1 * 0.85 + crack2 * 0.6) * crackRegion, 0.0, 1.0) * iceMask;
  iceCol = mix(iceCol, cCrackDark, crack * 0.62);
  iceCol = mix(iceCol, cCrackLight, smoothstep(0.035, 0.075, c1) * crackRegion * iceMask * 0.2);

  // packed snow patches
  vec3 snowCol = mix(cSnowMid, cSnowLight, smoothstep(0.25, 0.8, n1 * 0.55 + n2 * 0.45));
  float snowGrain = frostNoise(frostRot2(p * 3.1) + vec2(2.0, 8.0));
  float snowSpeck = frostNoise(p * 7.5 + vec2(1.0, 2.0));
  snowCol *= 0.92 + 0.14 * snowGrain;
  snowCol += ${glslHex(0xdbe8f8)} * smoothstep(0.86, 0.98, snowSpeck) * 0.11;
  snowCol = mix(snowCol, cIcePale, smoothstep(0.56, 0.84, n2) * 0.26);
  float snowWob = (frostFbm(p * 0.85 + vec2(4.2, 1.1)) - 0.5) * 0.18;
  float iceMix = smoothstep(-0.045, 0.045, iceMask + snowWob - 0.1);
  vec3 col = mix(snowCol, iceCol, iceMix);
  // gentle darkening toward the calm middle of an arena
  col = mix(col, col * vec3(0.95, 0.96, 1.0), calm * 0.35);

  // ---- frozen lake shelf: fish glimmering under the ice ----
  if (uIsLake > 0.5) {
    vec3 lakeCol = mix(cIceDeep, cIceMid, smoothstep(0.2, 0.8, frostFbm(frostRot2(p * 0.18) + vec2(3.0, 6.0))));
    lakeCol = mix(lakeCol, cIceLight, smoothstep(0.45, 0.85, frostFbm(vec2(rcoord * 1.4, rAlong * 0.1) + vec2(5.0, 2.0))) * 0.45);
    lakeCol *= 0.9 + 0.18 * frostNoise(p * 1.6 + vec2(2.0, 4.0));
    col = mix(col, lakeCol, smoothstep(0.7, 0.92, 1.0 - lakeEdge) * 0.78);
    float lmask = smoothstep(0.94, 0.72, dc / R) * smoothstep(0.0, 0.05, lbRaw);
    float fishSum = 0.0;
    float glintSum = 0.0;
    float edgeSum = 0.0;
    for (int k = 0; k < 6; k++) {
      float fk = float(k);
      float ph = fk * 1.73 + 0.4;
      vec2 c = vec2(sin(lt * 0.16 + ph) * (3.0 + fk * 0.85) + (fk - 2.5) * 1.9,
                    cos(lt * 0.13 + ph * 1.4) * (4.6 - fk * 0.25) + (fk - 2.5) * -1.3);
      vec2 vel = vec2(cos(lt * 0.16 + ph) * (3.0 + fk * 0.85) * 0.16, -sin(lt * 0.13 + ph * 1.4) * (4.6 - fk * 0.25) * 0.13);
      float ang = atan(vel.y, vel.x);
      float f0 = frostFish(lp, c, ang, 0.86 + 0.12 * mod(fk, 2.0), 0.3 + 0.05 * mod(fk, 3.0));
      float f1 = frostFish(lp, c + vec2(0.07, 0.04), ang, 0.82 + 0.12 * mod(fk, 2.0), 0.27 + 0.05 * mod(fk, 3.0));
      fishSum += f0;
      edgeSum += clamp(f0 - f1, 0.0, 1.0);
      float gl = sin(lt * 1.3 + fk * 2.1 + p.x * 0.8 + p.y * 0.6) * 0.5 + 0.5;
      glintSum += f0 * smoothstep(0.72, 0.98, gl);
    }
    fishSum = clamp(fishSum, 0.0, 1.0);
    edgeSum = clamp(edgeSum, 0.0, 1.0);
    glintSum = clamp(glintSum, 0.0, 1.0);
    vec3 fishCol = mix(${glslHex(0x35588e)}, ${glslHex(0x6488bc)}, smoothstep(0.25, 0.8, n3));
    col = mix(col, fishCol, fishSum * lmask * 0.72);
    col = mix(col, ${glslHex(0xa9c2e2)}, edgeSum * lmask * 0.5);
    col = mix(col, mix(${glslHex(0x9fb6da)}, ${glslHex(0xffc07a)}, lb), glintSum * lmask * 0.6);
    glow += ${glslHex(0xffbe6a)} * glintSum * lmask * (0.04 + 0.1 * lb);
    float mirror = smoothstep(0.36, 0.72, frostFbm(vec2(dot(lp, rperp) * 0.6, dot(lp, rdir) * 0.12) + vec2(3.0, 8.0)));
    col = mix(col, mix(${glslHex(0x9db2d8)}, ${glslHex(0xe0d2d8)}, lb * uSkyBloom), mirror * 0.3 * (1.0 - fishSum * 0.55));
  }

  // ---- snow drifts in the lee of props and at the rim ----
  float driftMask = 0.0;
  vec2 leeDir = vec2(0.55, -0.835);
  vec2 leePerp = vec2(0.835, 0.55);
  for (int k = 0; k < 12; k++) {
    vec3 dr = uDrifts[k];
    if (dr.z <= 0.01) continue;
    vec2 rel = p - dr.xy;
    float al = dot(rel, leeDir);
    float pe = dot(rel, leePerp);
    vec2 el = vec2(al / (dr.z * 1.75 + 0.9), pe / (dr.z * 0.92 + 0.5));
    float dd = length(el);
    float dn = 0.7 + 0.55 * n3;
    driftMask = max(driftMask, 1.0 - smoothstep(0.25, 1.15, dd / dn));
  }
  driftMask *= 0.45 + 0.55 * frostNoise(p * 1.8 + vec2(1.3, 4.2));
  float rimN = frostFbm(p * 0.55 + vec2(8.1, 3.4));
  float rimBand = smoothstep(0.82, 0.995, dc / R);
  float rimDrift = rimBand * smoothstep(0.28, 0.74, rimN * 0.6 + n2 * 0.4);
  float snowBank = max(driftMask * 0.62, rimDrift * 0.7);
  vec3 driftCol = mix(cSnowDrift, cSnowHi, smoothstep(0.3, 0.85, n2 * 0.5 + n3 * 0.5));
  col = mix(col, driftCol, snowBank * (0.5 + 0.32 * lb));
  // snow thins where the path and wind scrape it

  // ---- frozen rills at the edges; they run when time moves ----
  float ang = atan(lp.y, lp.x);
  float rillSeed = frostFbm(vec2(ang * 2.3 + uClock[ii] * 0.0, 1.5));
  float rillBand = smoothstep(0.58, 0.72, dc / (R * 1.02)) * (1.0 - smoothstep(0.96, 1.02, dc / R));
  float rillWob = frostFbm(p * 1.7 + vec2(4.0, 2.0)) * 0.4;
  float rillA = abs(fract(ang * 7.2 / 6.2831853 + rillWob * 0.24) - 0.5);
  float rillB = abs(fract(ang * 11.5 / 6.2831853 + 0.37 - rillWob * 0.18) - 0.5);
  float rillLine = (1.0 - smoothstep(0.012, 0.04, rillA)) * (1.0 - smoothstep(0.01, 0.035, rillB) * 0.65);
  float rill = clamp(rillLine, 0.0, 1.0) * rillBand * smoothstep(0.22, 0.44, rillSeed + n2 * 0.3);
  float rillFlow = sin(dc * 4.2 - lt * 3.4 + ang * 7.0) * 0.5 + 0.5;
  vec3 iceRill = mix(${glslHex(0x8ea6d2)}, ${glslHex(0xb6c8e6)}, 0.5);
  vec3 waterRill = mix(${glslHex(0x3f86a8)}, ${glslHex(0x6fc4d8)}, smoothstep(0.35, 0.9, rillFlow));
  waterRill = mix(waterRill, ${glslHex(0xdcf1f8)}, smoothstep(0.82, 0.99, rillFlow) * 0.45);
  col = mix(col, mix(iceRill, waterRill, lb), rill * 0.72);
  glow += ${glslHex(0x8fd8e6)} * rill * lb * smoothstep(0.72, 0.98, rillFlow) * 0.055;

  // ---- orange lichen accents near the rim and rocks ----
  float lichenN = frostFbm(frostRot2(p * 0.85) + vec2(3.4, 7.9));
  float lichenMask = smoothstep(0.66, 0.8, lichenN) * smoothstep(0.55, 0.9, dc / R);
  float lichenSpot = smoothstep(0.55, 0.7, frostNoise(p * 3.1 + vec2(2.0, 1.0)));
  col = mix(col, mix(${glslHex(0xb8744e)}, ${glslHex(0xe99a46)}, lb), lichenMask * lichenSpot * 0.72);
  glow += ${glslHex(0xff9a4c)} * lichenMask * lichenSpot * lb * 0.035;

  // ---- trodden path: compacted blue snow with stepping marks ----
  float pAlong;
  float pLat;
  float pd = frostPathSegInfo(p, pAlong, pLat);
  float wob = (frostFbm(frostRot2(p * 1.2) * 0.9 + vec2(3.0, 1.0)) - 0.5) * 0.42 + (frostNoise(p * 2.5) - 0.5) * 0.1;
  float edgeD = pd + wob;
  float halfW = uPathWidth * 0.5;
  float pAA = min(fwidth(pd), 0.2) * 1.15 + 0.02;
  float pm = 1.0 - smoothstep(halfW - 0.14 - pAA, halfW + 0.14 + pAA, edgeD);
  float rowW = 0.56;
  float rowIdx = floor(pLat / rowW);
  float stepA = mod(rowIdx, 2.0) * 0.35;
  vec2 sc = vec2(pAlong + stepA, pLat);
  vec2 cell = vec2(floor(sc.x / 0.92), rowIdx);
  vec2 cc = vec2((fract(sc.x / 0.92) - 0.5) * 0.92, (fract(pLat / rowW) - 0.5) * rowW);
  float stoneH = frostHash21(cell + 4.7);
  float stoneD = sdRoundBox(cc, vec2(0.4, rowW * 0.5 - 0.1), 0.15);
  float stoneAA = min(fwidth(stoneD), 0.08) * 1.15 + 0.012;
  float stone = 1.0 - smoothstep(-0.025, 0.04 + stoneAA, stoneD);
  float footprint = 1.0 - smoothstep(0.02, 0.09, length((cc - vec2((stoneH - 0.5) * 0.3, (frostHash21(cell + 9.1) - 0.5) * 0.18)) / vec2(0.15, 0.2)));
  vec3 pathBase = mix(${glslHex(0x8c9cc0)}, ${glslHex(0xa9b8d8)}, stoneH);
  pathBase = mix(pathBase, ${glslHex(0x7384ac)}, footprint * 0.55);
  pathBase = mix(pathBase, ${glslHex(0xbac8e2)}, stone * 0.25);
  pathBase *= 0.94 + 0.1 * frostNoise(p * 3.1 + stoneH * 7.0);
  vec3 pathEdge = mix(${glslHex(0x7f90b8)}, ${glslHex(0x93a4c8)}, lb);
  float border = smoothstep(halfW - 0.3, halfW - 0.06, edgeD);
  vec3 pathCol = mix(pathEdge, pathBase, mix(0.55, 1.0, stone) * (1.0 - border * 0.65));
  col = mix(col, mix(col, pathCol, mix(0.78, 1.0, lb)), pm * 0.94);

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
  vec3 inlayCol = mix(${glslHex(0x6d80aa)}, ${glslHex(0x8c7a82)}, lb);
  vec3 inlayHi = mix(${glslHex(0x93a3c4)}, ${glslHex(0xd9b28c)}, lb);
  col = mix(col, inlayCol, sigil * 0.42);
  col = mix(col, inlayHi, sigilStrong * 0.4);
  glow += mix(${glslHex(0x8a9cff)}, ${glslHex(0xffb878)}, lb) * sigilStrong * mix(0.03, 0.07, lb);

  // ---- last warm basalt patch and Titan footprint on the start terrace ----
  if (uHasBasalt > 0.5) {
    vec2 bp = p - uBasalt.xy;
    float br = length(bp) / uBasalt.z;
    float bwob = 1.0 + 0.22 * (frostFbm(bp * 0.9 + vec2(2.0, 5.0)) - 0.5);
    float bmask = 1.0 - smoothstep(0.82, 1.04, br / bwob);
    float bmaskEdge = smoothstep(0.7, 0.92, br / bwob) * (1.0 - smoothstep(0.92, 1.12, br / bwob));
    // hex-ish basalt plates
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
    // melted rim of snow around the warm stone
    col = mix(col, ${glslHex(0x8294bc)}, bmaskEdge * 0.65);
    col = mix(col, basCol, bmask * 0.97);
    col = mix(col, col * 0.8, bmask * (1.0 - smoothstep(0.55, 0.95, frostNoise(bp * 2.0))) * 0.25);

    // the Titan's footprint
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
  vec4 surf = frostSurface(p);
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
    vec2 gid = floor(gg);
    vec2 gf = fract(gg) - 0.5;
    float gh = frostHash21(gid + 2.2);
    float twinkle = pow(max(0.0, sin(uTime * (1.5 + gh * 2.1) + gh * 24.0)), 7.0);
    vec2 gp = (vec2(frostHash21(gid + 1.1), frostHash21(gid + 5.3)) - 0.5) * 0.5;
    float glint = (1.0 - smoothstep(0.025, 0.07, length(gf - gp))) * step(0.72, gh) * twinkle;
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

  // ---- stopped dusk / healed dawn tint, edge shading ----
  float edgeAO = smoothstep(0.84, 1.02, dc / R) * 0.2;
  col *= 1.0 - edgeAO * (0.7 + 0.3 * n1);
  vec3 duskTint = mix(col * vec3(0.9, 0.92, 1.04), ${glslHex(0x6e7598)}, 0.22);
  vec3 dawnTint = col * vec3(1.88, 1.82, 1.7) + ${glslHex(0xffd8bc)} * 0.035 * calm;
  col = mix(duskTint, dawnTint, smoothstep(0.2, 0.85, lbRaw * 0.6 + lb * 0.4));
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
  ground.name = `frost_ground_${def.index}`;

  const lipGeo = buildLipGeometry(def, quality);
  const lipMat = createFrostToonMaterial({
    vertexColors: true,
    flatShading: true,
    islet: def.index,
    rim: 0.16,
    snowDust: 0.3,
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
    groundMaterial: gm.mat,
  };
}

void FROST_PATHS;
void pathSegmentsFor;
