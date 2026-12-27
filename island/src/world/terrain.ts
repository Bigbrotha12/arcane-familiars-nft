import * as THREE from 'three';
import { GROUND_ORDER } from './drawOrder.ts';
import { NOISE_TEXTURE_UNIFORM } from './noiseTexture.ts';
import type { IsletDef } from './layout.ts';
import {
  boundaryRadius,
  heightAtIslet,
  pathSegmentsFor,
  PATH_WIDTH,
  SHRINE_OFFSET_X,
  SHRINE_OFFSET_Z,
} from './layout.ts';
import type { SurfaceField } from './surfaces.ts';
import {
  PALETTE,
  WORLD_PUSHERS,
  BLIGHT_UNIFORMS,
  WORLD_UNIFORMS,
  bloomFunctions,
  bloomUniformDecl,
  createToonMaterial,
  getGradientMap,
  glslNoise,
  groundBaseFunctions,
  groundPaletteUniformDecl,
  BLIGHT_GROUND,
  BLIGHT_TIP,
} from './toon.ts';
import { mulberry32 } from './noise.ts';

export interface TerrainView {
  ground: THREE.Mesh;
  lip: THREE.Mesh;
  rock: THREE.Mesh;
  vines: THREE.Mesh;
  waterfall: THREE.Mesh | null;
  surfaceTexture: THREE.DataTexture;
  surfaceData: Uint8Array;
  /** 1 while anything on the islet burns, is burnt or is wet; the shader skips all of it at 0. */
  surfaceLive: THREE.IUniform<number>;
  groundMaterial: THREE.MeshToonMaterial;
}

function buildGroundGeometry(def: IsletDef, quality: 'high' | 'low'): THREE.BufferGeometry {
  const segs = quality === 'high' ? 96 : 64;
  const rings = quality === 'high' ? 14 : 9;
  const verts: number[] = [];
  const indices: number[] = [];
  verts.push(0, heightAtIslet(def.index, def.x, def.z), 0);
  for (let r = 1; r <= rings; r++) {
    const rf = r / rings;
    for (let s = 0; s < segs; s++) {
      const ang = (s / segs) * Math.PI * 2;
      const R = boundaryRadius(def.index, ang);
      const rr = rf === 1 ? R : R * Math.pow(rf, 0.94);
      const lx = Math.cos(ang) * rr;
      const lz = Math.sin(ang) * rr;
      const y = rf === 1 ? 0 : heightAtIslet(def.index, def.x + lx, def.z + lz);
      verts.push(lx, y, lz);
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

function buildLipGeometry(def: IsletDef, quality: 'high' | 'low'): THREE.BufferGeometry {
  const segs = quality === 'high' ? 96 : 64;
  const rows = [
    { rMul: 0.982, y: 0.045, c: new THREE.Color(0xd0ec6a), scallop: 0.0 },
    { rMul: 1.022, y: -0.045, c: new THREE.Color(0x93d35b), scallop: 0.018 },
    { rMul: 1.048, y: -0.17, c: new THREE.Color(0x5aac5d), scallop: 0.032 },
    { rMul: 1.055, y: -0.27, c: new THREE.Color(0xd0905c), scallop: 0.03 },
    { rMul: 1.046, y: -0.42, c: new THREE.Color(0xa46843), scallop: 0.022 },
    { rMul: 1.016, y: -0.56, c: new THREE.Color(0x7c6bae), scallop: 0.008 },
    { rMul: 0.975, y: -0.76, c: new THREE.Color(0x5d4d9a), scallop: 0.0 },
  ];
  const verts: number[] = [];
  const cols: number[] = [];
  const indices: number[] = [];
  for (let r = 0; r < rows.length; r++) {
    const row = rows[r]!;
    for (let s = 0; s < segs; s++) {
      const ang = (s / segs) * Math.PI * 2;
      const R = boundaryRadius(def.index, ang);
      const scallopW = 0.045 * Math.sin(ang * 13 + def.phase * 2.0) + 0.022 * Math.sin(ang * 21 - def.phase);
      const rr = R * (row.rMul + row.scallop * scallopW * 2.6);
      const yy = row.y + (row.scallop > 0 ? 0.022 * Math.sin(ang * 13 + def.phase * 2.0) : 0);
      verts.push(Math.cos(ang) * rr, yy, Math.sin(ang) * rr);
      const shade = 0.92 + 0.1 * (0.5 + 0.5 * Math.sin(ang * 13 + def.phase * 2.0));
      cols.push(row.c.r * shade, row.c.g * shade, row.c.b * shade);
    }
  }
  for (let r = 0; r < rows.length - 1; r++) {
    for (let s = 0; s < segs; s++) {
      const s1 = (s + 1) % segs;
      const a = r * segs + s;
      const b = r * segs + s1;
      const c = (r + 1) * segs + s;
      const d = (r + 1) * segs + s1;
      indices.push(a, b, c, b, d, c);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
  geo.setIndex(indices);
  const nonIndexed = geo.toNonIndexed();
  geo.dispose();
  nonIndexed.computeVertexNormals();
  return nonIndexed;
}

function buildRockGeometry(def: IsletDef, quality: 'high' | 'low'): THREE.BufferGeometry {
  const segs = quality === 'high' ? 44 : 26;
  const layers = 10;
  const verts: number[] = [];
  const cols: number[] = [];
  const indices: number[] = [];
  const top = new THREE.Color(0x7d75d2);
  const under = new THREE.Color(0x5b50aa);
  const deep = new THREE.Color(0x44398c);
  const moss = new THREE.Color(0x5f9e66);
  const glint = new THREE.Color(0xb1a7f2);
  const rowCount = layers * 2;
  for (let r = 0; r < rowCount; r++) {
    const layer = Math.floor(r / 2);
    const isBottom = r % 2 === 1;
    const tTop = layer / layers;
    const tBot = (layer + 0.82) / layers;
    const t = isBottom ? Math.min(0.992, tBot) : tTop;
    const y = -0.56 - t * def.depth;
    const tierMul = 0.9 + 0.18 * Math.abs(Math.sin(layer * 2.31 + def.phase));
    const taper = Math.pow(1 - t, 0.66);
    const shelf = isBottom ? 0.76 : 1.06;
    for (let sIdx = 0; sIdx < segs; sIdx++) {
      const ang = (sIdx / segs) * Math.PI * 2;
      const R = boundaryRadius(def.index, ang);
      const rockNoise =
        1 +
        0.09 * Math.sin(ang * 4 + layer * 1.7 + def.phase) +
        0.05 * Math.sin(ang * 7 - layer * 2.3) +
        0.03 * Math.sin(ang * 11 + layer * 0.9);
      const driftX = Math.sin(layer * 1.3 + def.phase) * 0.14 * t * t * def.radius;
      const driftZ = Math.cos(layer * 1.1 + def.phase) * 0.1 * t * t * def.radius;
      const rr = Math.max(0.02, R * taper * shelf * tierMul * rockNoise);
      verts.push(Math.cos(ang) * rr + driftX, y + (isBottom ? -0.22 : 0.0), Math.sin(ang) * rr + driftZ);
      const c = top.clone().lerp(under, Math.min(1, t * 1.15));
      c.lerp(deep, Math.max(0, t - 0.52) * 1.25);
      if (layer % 2 === 1) c.multiplyScalar(0.82);
      else c.multiplyScalar(1.08);
      c.multiplyScalar(0.92 + 0.14 * Math.abs(Math.sin(ang * 2.5 + layer + def.phase)));
      const facet = Math.sin(ang * 3.0 + layer * 4.1 + def.phase);
      if (!isBottom && facet > 0.72) c.lerp(glint, 0.45);
      if (layer <= 1) {
        const mossPatch = Math.sin(ang * 5 + def.phase * 2.0 + layer) > 0.35 ? 0.65 : 0.1;
        c.lerp(moss, mossPatch * (isBottom ? 0.2 : 0.5));
      }
      cols.push(c.r, c.g, c.b);
    }
  }
  for (let r = 0; r < rowCount - 1; r++) {
    for (let sIdx = 0; sIdx < segs; sIdx++) {
      const s1 = (sIdx + 1) % segs;
      const a = r * segs + sIdx;
      const b = r * segs + s1;
      const c = (r + 1) * segs + sIdx;
      const d = (r + 1) * segs + s1;
      indices.push(a, b, c, b, d, c);
    }
  }
  const tipIndex = verts.length / 3;
  verts.push(Math.sin(def.phase) * 0.9, -def.depth - 1.3, Math.cos(def.phase * 1.4) * 0.9);
  cols.push(deep.r, deep.g, deep.b);
  const lastBase = (rowCount - 1) * segs;
  for (let sIdx = 0; sIdx < segs; sIdx++) {
    const s1 = (sIdx + 1) % segs;
    indices.push(lastBase + sIdx, lastBase + s1, tipIndex);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
  geo.setIndex(indices);
  const non = geo.toNonIndexed();
  geo.dispose();
  non.computeVertexNormals();
  const pAttr = non.attributes.position;
  const nAttr = non.attributes.normal;
  const cAttr = non.attributes.color;
  const tmp = new THREE.Color();
  const shadowViolet = new THREE.Color(0x2e286a);
  for (let tIdx = 0; tIdx < pAttr.count; tIdx += 3) {
    const ny = (nAttr.getY(tIdx) + nAttr.getY(tIdx + 1) + nAttr.getY(tIdx + 2)) / 3;
    const nx = (nAttr.getX(tIdx) + nAttr.getX(tIdx + 1) + nAttr.getX(tIdx + 2)) / 3;
    if (ny < -0.08) {
      for (let q = 0; q < 3; q++) {
        const k = tIdx + q;
        tmp.setRGB(cAttr.getX(k), cAttr.getY(k), cAttr.getZ(k));
        tmp.lerp(shadowViolet, 0.55).multiplyScalar(0.72 + 0.18 * Math.max(0, nx));
        cAttr.setXYZ(k, tmp.r, tmp.g, tmp.b);
      }
    } else if (ny > 0.4) {
      for (let q = 0; q < 3; q++) {
        const k = tIdx + q;
        tmp.setRGB(cAttr.getX(k), cAttr.getY(k), cAttr.getZ(k));
        tmp.multiplyScalar(1.06);
        cAttr.setXYZ(k, tmp.r, tmp.g, tmp.b);
      }
    }
  }
  cAttr.needsUpdate = true;
  return non;
}

function addTube(
  verts: number[],
  cols: number[],
  indices: number[],
  pts: THREE.Vector3[],
  r0: number,
  r1: number,
  sides: number,
  color: THREE.Color
): void {
  const base = verts.length / 3;
  for (let k = 0; k < pts.length; k++) {
    const p = pts[k]!;
    const t = k / (pts.length - 1);
    const rad = r0 + (r1 - r0) * t;
    const next = pts[Math.min(pts.length - 1, k + 1)]!;
    const prev = pts[Math.max(0, k - 1)]!;
    const tangent = next.clone().sub(prev).normalize();
    const sideA = new THREE.Vector3(0, 0, 1).cross(tangent);
    if (sideA.lengthSq() < 0.01) sideA.set(1, 0, 0).cross(tangent);
    sideA.normalize();
    const sideB = tangent.clone().cross(sideA).normalize();
    for (let s = 0; s < sides; s++) {
      const a = (s / sides) * Math.PI * 2;
      const off = sideA
        .clone()
        .multiplyScalar(Math.cos(a) * rad)
        .add(sideB.clone().multiplyScalar(Math.sin(a) * rad));
      verts.push(p.x + off.x, p.y + off.y, p.z + off.z);
      cols.push(color.r, color.g, color.b);
    }
  }
  for (let k = 0; k < pts.length - 1; k++) {
    for (let s = 0; s < sides; s++) {
      const s1 = (s + 1) % sides;
      const a = base + k * sides + s;
      const b = base + k * sides + s1;
      const c = base + (k + 1) * sides + s;
      const d = base + (k + 1) * sides + s1;
      indices.push(a, b, c, b, d, c);
    }
  }
}

function buildVinesGeometry(def: IsletDef, quality: 'high' | 'low'): THREE.BufferGeometry {
  const rnd = mulberry32(500 + def.index * 37);
  const verts: number[] = [];
  const cols: number[] = [];
  const indices: number[] = [];
  const vineCols = [
    new THREE.Color(0x3d9663),
    new THREE.Color(0x5ab55b),
    new THREE.Color(0x2f7f5c),
    new THREE.Color(0x76bf4c),
  ];
  const rootCols = [new THREE.Color(0x43356b), new THREE.Color(0x5a4880), new THREE.Color(0x352a5a)];
  const vineCount = quality === 'high' ? 26 : 14;
  const rootCount = quality === 'high' ? 16 : 9;
  for (let i = 0; i < vineCount; i++) {
    const ang = rnd() * Math.PI * 2;
    const R = boundaryRadius(def.index, ang) * (0.995 + rnd() * 0.035);
    const len = 2.0 + rnd() * 2.6;
    const pts: THREE.Vector3[] = [];
    const segCount = 4;
    const sway = (rnd() - 0.5) * 0.9;
    for (let k = 0; k <= segCount; k++) {
      const t = k / segCount;
      const y = -0.2 - t * len;
      const rad = R * (0.995 - t * 0.02);
      const wob = Math.sin(t * 2.6 + i) * 0.28;
      pts.push(
        new THREE.Vector3(
          def.x + Math.cos(ang) * rad + Math.cos(ang + 1.57) * (sway * t + wob),
          y,
          def.z + Math.sin(ang) * rad + Math.sin(ang + 1.57) * (sway * t + wob)
        )
      );
    }
    addTube(verts, cols, indices, pts, 0.09 + rnd() * 0.05, 0.025, 4, vineCols[Math.floor(rnd() * vineCols.length)]!);
    const leaves = quality === 'high' ? 2 : 1;
    for (let l = 0; l < leaves; l++) {
      const p = pts[1 + Math.floor(rnd() * (segCount - 1))]!;
      const leafGeo = new THREE.IcosahedronGeometry(0.2 + rnd() * 0.13, 0);
      leafGeo.scale(1.5, 0.4, 0.9);
      leafGeo.rotateY(rnd() * 6.28);
      leafGeo.translate(p.x + (rnd() - 0.5) * 0.3, p.y + 0.15, p.z + (rnd() - 0.5) * 0.3);
      const lp = leafGeo.attributes.position;
      const base = verts.length / 3;
      for (let v = 0; v < lp.count; v++) {
        verts.push(lp.getX(v), lp.getY(v), lp.getZ(v));
        const c = vineCols[Math.floor(rnd() * vineCols.length)]!;
        cols.push(c.r, c.g, c.b);
      }
      if (leafGeo.index) {
        for (let q = 0; q < leafGeo.index.count; q++) indices.push(base + leafGeo.index.getX(q));
      } else {
        for (let v = 0; v + 2 < lp.count; v += 3) indices.push(base + v, base + v + 1, base + v + 2);
      }
      leafGeo.dispose();
    }
  }
  for (let i = 0; i < rootCount; i++) {
    const ang = rnd() * Math.PI * 2;
    const R = boundaryRadius(def.index, ang) * (0.5 + rnd() * 0.42);
    const t = 0.12 + rnd() * 0.4;
    const yTop = -0.6 - t * def.depth;
    const rr = R * Math.pow(1 - t, 0.62) * 1.02;
    const sx = def.x + Math.cos(ang) * rr;
    const sz = def.z + Math.sin(ang) * rr;
    const len = 2.0 + rnd() * 3.0;
    const pts: THREE.Vector3[] = [];
    for (let k = 0; k <= 4; k++) {
      const tt = k / 4;
      pts.push(
        new THREE.Vector3(
          sx + Math.cos(ang) * Math.sin(tt * 2.0) * 0.35,
          yTop - tt * len,
          sz + Math.sin(ang) * Math.sin(tt * 1.7) * 0.3
        )
      );
    }
    addTube(verts, cols, indices, pts, 0.12 + rnd() * 0.07, 0.03, 4, rootCols[Math.floor(rnd() * rootCols.length)]!);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function buildWaterfall(def: IsletDef): THREE.BufferGeometry {
  const ang = def.waterfallAngle;
  const R = boundaryRadius(def.index, ang);
  const dirX = Math.cos(ang);
  const dirZ = Math.sin(ang);
  const sideX = -dirZ;
  const sideZ = dirX;
  const sx = def.x + dirX * R * 0.96;
  const sz = def.z + dirZ * R * 0.96;
  const widthTop = 3.0;
  const widthBot = 4.5;
  const seg = 12;
  const verts: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  for (let k = 0; k <= seg; k++) {
    const t = k / seg;
    const reach = Math.pow(Math.min(1, t * 3.2), 0.7) * 1.8;
    const y = 0.1 - Math.pow(t, 1.15) * 17.3;
    const w = (widthTop + (widthBot - widthTop) * t) * 0.5;
    const cx = sx + dirX * reach;
    const cz = sz + dirZ * reach;
    verts.push(cx - sideX * w, y, cz - sideZ * w);
    uvs.push(0, t);
    verts.push(cx + sideX * w, y, cz + sideZ * w);
    uvs.push(1, t);
  }
  for (let k = 0; k < seg; k++) {
    const a = k * 2;
    const b = a + 1;
    const c = a + 2;
    const d = a + 3;
    indices.push(a, b, c, b, d, c);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
}

function createGroundMaterial(
  def: IsletDef,
  field: SurfaceField,
  colliders: readonly { x: number; z: number; r: number }[]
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
  const segs = pathSegmentsFor(def.index);
  const pathVecs: THREE.Vector4[] = [];
  for (let k = 0; k < 4; k++) {
    const s = segs[k];
    pathVecs.push(s ? new THREE.Vector4(s.ax, s.az, s.bx, s.bz) : new THREE.Vector4(0, 0, 0, 0));
  }
  const maxColliders = 28;
  const colliderVecs: THREE.Vector3[] = [];
  for (let k = 0; k < maxColliders; k++) {
    const col = colliders[k];
    colliderVecs.push(col ? new THREE.Vector3(col.x, col.z, col.r) : new THREE.Vector3(0, 0, 0));
  }
  const surfaceLive = { value: 0 };
  const mat = new THREE.MeshToonMaterial({
    color: 0xffffff,
    gradientMap: getGradientMap(),
  });
  const c = (hex: number): THREE.Color => new THREE.Color(hex);
  const uniforms: Record<string, THREE.IUniform> = {
    uTime: WORLD_UNIFORMS.uTime,
    uCenter: WORLD_UNIFORMS.uCenter,
    uIsletRadius: WORLD_UNIFORMS.uIsletRadius,
    uBloom: WORLD_UNIFORMS.uBloom,
    ...BLIGHT_UNIFORMS,
    uIsletIndex: { value: def.index },
    uSurface: { value: texture },
    uSurfaceLive: surfaceLive,
    uSurfMin: { value: new THREE.Vector2(field.minX, field.minZ) },
    uSurfInv: { value: 1 / extent },
    uSurfTexel: { value: 1 / field.size },
    uArenaR: { value: def.arenaRadius },
    uRuneCenter: {
      value: new THREE.Vector2(
        def.x + (def.index === 0 ? SHRINE_OFFSET_X : 0),
        def.z + (def.index === 0 ? SHRINE_OFFSET_Z : 0)
      ),
    },
    uPathSegs: { value: pathVecs },
    uPathCount: { value: segs.length },
    uPathWidth: { value: PATH_WIDTH },
    uColliders: { value: colliderVecs },
    uColliderCount: { value: Math.min(maxColliders, colliders.length) },
    uGrassLit: { value: c(PALETTE.grassLit) },
    uGrassShade: { value: c(PALETTE.grassShade) },
    uGrassTip: { value: c(PALETTE.grassTip) },
    uDirt: { value: c(PALETTE.dirt) },
    uDirtLight: { value: c(0xe3ad78) },
    uDirtDark: { value: c(0xb17550) },
    uBlight: { value: c(PALETTE.blight) },
    uBlightGround: { value: c(BLIGHT_GROUND[def.index]) },
    uBlightTip: { value: c(BLIGHT_TIP[def.index]) },
    uCrack: { value: c(0xf472b6) },
    uPlum: { value: c(0x6b4a5e) },
    uPushers: { value: WORLD_PUSHERS.array },
    uPusherCount: WORLD_PUSHERS.countUniform,
    uWater: { value: c(PALETTE.water) },
    uSkyTop: { value: c(PALETTE.skyTop) },
    uHorizon: { value: c(PALETTE.horizon) },
    uRuneA: { value: c(PALETTE.violet) },
    uRuneB: { value: c(PALETTE.gold) },
    uFlowerPink: { value: c(PALETTE.pink) },
    uFlowerCream: { value: c(PALETTE.cream) },
  };
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uNoiseTex = NOISE_TEXTURE_UNIFORM;
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vWPos;`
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
${bloomUniformDecl}
uniform int uIsletIndex;
uniform sampler2D uSurface;
uniform float uSurfaceLive;
uniform vec2 uSurfMin;
uniform float uSurfInv;
uniform float uSurfTexel;
uniform float uArenaR;
uniform vec2 uRuneCenter;
uniform vec4 uPathSegs[4];
uniform int uPathCount;
uniform float uPathWidth;
uniform vec3 uColliders[28];
uniform int uColliderCount;
${groundPaletteUniformDecl}
uniform vec3 uDirt;
uniform vec3 uDirtLight;
uniform vec3 uDirtDark;
uniform vec3 uWater;
uniform vec3 uSkyTop;
uniform vec3 uHorizon;
uniform vec3 uRuneA;
uniform vec3 uRuneB;
uniform vec3 uFlowerPink;
uniform vec3 uFlowerCream;
uniform vec3 uPlum;
uniform vec4 uPushers[12];
uniform int uPusherCount;
varying vec3 vWPos;
${glslNoise}
${bloomFunctions}
${groundBaseFunctions}

float segDist(vec2 p, vec4 s) {
  vec2 v = s.zw - s.xy;
  float t = clamp(dot(p - s.xy, v) / max(dot(v, v), 0.0001), 0.0, 1.0);
  return length(p - (s.xy + v * t));
}

vec4 surfaceSmooth(vec2 p) {
  vec2 suv = (p - uSurfMin) * uSurfInv;
  vec2 warp = vec2(vnoise(rot2(p) * 0.75 + vec2(2.3, 5.1)), vnoise(rot2(p) * 0.75 + vec2(8.7, 1.9))) - 0.5;
  suv += warp * uSurfTexel * 2.4;
  float o = uSurfTexel * 0.8;
  vec4 s = texture2D(uSurface, suv) * 4.0;
  s += (texture2D(uSurface, suv + vec2(o, 0.0)) + texture2D(uSurface, suv - vec2(o, 0.0))
      + texture2D(uSurface, suv + vec2(0.0, o)) + texture2D(uSurface, suv - vec2(0.0, o))) * 2.0;
  s += texture2D(uSurface, suv + vec2(o, o)) + texture2D(uSurface, suv + vec2(-o, o))
     + texture2D(uSurface, suv + vec2(o, -o)) + texture2D(uSurface, suv + vec2(-o, -o));
  return s / 16.0;
}

vec3 groundColor(vec2 p) {
  int ii = uIsletIndex;
  vec2 center = uCenter[ii];
  vec2 lp = p - center;
  float bloom = localBloomAt(p, ii);
  // Pixel size in world units. Derivatives are taken here because they are undefined inside branches.
  float foot = (length(dFdx(p)) + length(dFdy(p))) * 0.64;
  vec3 c = groundBase(p, ii);

  // sparse flower and clover specks
  vec2 cg = p / 1.05;
  vec2 cid = floor(cg);
  vec2 cf = fract(cg);
  float ch = hash21(cid + 1.7);
  vec2 cpos = vec2(0.3) + 0.4 * vec2(hash21(cid + 4.1), hash21(cid + 9.3));
  float cd = length(cf - cpos);
  float cAA = fwidth(cd) * 1.1 + 0.01;
  if (ch > 0.87) {
    float pop = smoothstep(0.28 + ch * 0.15, 0.55 + ch * 0.25, bloom);
    float dotS = 1.0 - smoothstep(0.06 + cAA, 0.095 + cAA, cd);
    float centerDot = 1.0 - smoothstep(0.018, 0.032 + cAA, cd);
    float kind = hash21(cid + 6.6);
    vec3 fcol = kind < 0.4 ? uFlowerCream * 0.86 : (kind < 0.72 ? uFlowerPink * 0.85 : uRuneB * 0.88);
    c = mix(c, fcol, dotS * pop * 0.7);
    c = mix(c, uRuneB * 0.78, centerDot * pop * 0.6);
  } else if (ch > 0.74) {
    float clover = 1.0 - smoothstep(0.05 + cAA, 0.095 + cAA, cd);
    c = mix(c, uGrassShade * 0.78, clover * bloom * 0.4);
  }

  // dirt paths: smooth wobbled edge, soft grass-side outline, pebbles
  float pd = 100.0;
  for (int k = 0; k < 4; k++) {
    if (k >= uPathCount) break;
    pd = min(pd, segDist(p, uPathSegs[k]));
  }
  float pAA = fwidth(pd) * 1.3 + 0.018;
  if (pd < uPathWidth * 0.5 + 1.0) {
    float pwob = (fbm(rot2(p) * 1.55 + 3.0) - 0.5) * 0.62 + (vnoise(rot2(p) * 3.6) - 0.5) * 0.1;
    float edgeD = pd + pwob;
    float halfW = uPathWidth * 0.5;
    float pm = 1.0 - smoothstep(halfW - 0.13 - pAA, halfW + 0.15 + pAA, edgeD);
    float outline = (1.0 - smoothstep(halfW + 0.14, halfW + 0.32, edgeD)) * smoothstep(halfW + 0.04, halfW + 0.14, edgeD);
    c = mix(c, c * vec3(0.72, 0.79, 0.79), outline * 0.78);
    float dirtN = fbm(rot2(p * 0.72) + vec2(2.0, 5.0)) * 0.72 + fbm(rot2(p * 1.35) + vec2(7.0, 2.0)) * 0.28;
    vec3 dirtCol = mix(uDirtDark, uDirt, smoothstep(0.3, 0.68, dirtN));
    dirtCol = mix(dirtCol, uDirtLight, smoothstep(0.52, 0.82, fbm(rot2(p * 1.4) + vec2(9.0, 3.0))) * 0.4);
    dirtCol *= 0.96 + 0.07 * fbm(rot2(p * 2.6) + vec2(1.0, 6.0));
    float innerEdge = smoothstep(halfW - 0.4, halfW - 0.12, edgeD);
    dirtCol = mix(dirtCol, dirtCol * vec3(0.82, 0.76, 0.76), innerEdge * 0.45);
    vec3 blightDirt = mix(uBlightGround * 0.86, uBlightGround * 1.08, dirtN);
    blightDirt = mix(blightDirt, uBlightGround * 0.62, smoothstep(0.5, 0.8, fbm(p * 0.8)) * 0.3);
    dirtCol = mix(blightDirt, dirtCol, bloom);
    c = mix(c, dirtCol, pm * 0.94);

    // pebbles on the path
    vec2 pg = rot2(p) * 3.6;
    vec2 pid = floor(pg);
    vec2 pf = fract(pg) - 0.5;
    float ph = hash21(pid + 3.7);
    vec2 poff = (vec2(hash21(pid + 1.1), hash21(pid + 9.4)) - 0.5) * 0.5;
    float pdist = length((pf - poff) * vec2(1.0, 1.25));
    float pebAA = foot * 3.6 * 1.2 + 0.02;
    float peb = (1.0 - smoothstep(0.07 - pebAA, 0.105 + pebAA, pdist)) * step(0.62, ph) * pm;
    vec3 pebCol = mix(vec3(0.5, 0.47, 0.63), vec3(0.74, 0.7, 0.86), hash21(pid + 5.3));
    c = mix(c, pebCol, peb * 0.82);
  }

  // worn arena centre with crisp irregular edge
  vec2 rlp = p - uRuneCenter;
  float dRune = length(rlp);
  float dRunePx = fwidth(dRune);
  if (dRune < uArenaR * 0.78 + 1.6) {
    float wob = (fbm(rot2(p * 0.4) + vec2(2.0, 6.0)) - 0.5) * 1.5 + (vnoise(rot2(p * 1.2) + 1.0) - 0.5) * 0.28;
    float wornR = uArenaR * 0.78 + wob;
    float aAA = dRunePx * 1.4 + 0.02;
    float worn = 1.0 - smoothstep(wornR - 0.18 - aAA, wornR + 0.18 + aAA, dRune);
    float aOut = (1.0 - smoothstep(wornR + 0.2, wornR + 0.42, dRune)) * smoothstep(wornR + 0.08, wornR + 0.2, dRune);
    c = mix(c, c * vec3(0.72, 0.79, 0.79), aOut * 0.62);
    float wn1 = fbm(rot2(p * 0.5) + vec2(4.0, 2.0)) * 0.7 + fbm(rot2(p * 1.1) + vec2(8.0, 1.0)) * 0.3;
    float wn2 = fbm(rot2(p * 0.78) + vec2(3.0, 8.0));
    float wn3 = fbm(rot2(p * 0.38) + vec2(13.0, 6.0));
    vec3 wornCol = mix(uDirtDark * 0.98, uDirt, 0.42 + 0.34 * wn1);
    wornCol = mix(wornCol, uDirtLight * 0.94, smoothstep(0.46, 0.82, wn2) * 0.36);
    wornCol = mix(wornCol, uGrassLit * 0.96, (0.5 + smoothstep(0.45, 0.8, wn3) * 0.3) * bloom);
    wornCol *= 0.97 + 0.05 * vnoise(rot2(p * 2.4));
    vec3 blightWorn = mix(uBlightGround * 0.88, uBlightGround * 1.12, wn1);
    blightWorn = mix(blightWorn, uBlightGround * 0.6, smoothstep(0.46, 0.82, wn2) * 0.24);
    wornCol = mix(blightWorn, wornCol, bloom);
    c = mix(c, wornCol, worn * 0.84);

    // rune circle
    float ang = atan(rlp.y, rlp.x);
    float outerR = uArenaR * 0.7;
    float innerR = uArenaR * 0.54;
    float runeAA = dRunePx * 1.1 + 0.012;
    float ringO = 1.0 - smoothstep(0.032, 0.062 + runeAA, abs(dRune - outerR));
    float ringI = 1.0 - smoothstep(0.02, 0.044 + runeAA, abs(dRune - innerR));
    float sector = (ang / 6.2831853 + 0.5) * 16.0;
    float sf = fract(sector) - 0.5;
    float tick = (1.0 - smoothstep(0.03, 0.07, abs(sf)))
      * smoothstep(innerR - 0.04, innerR + 0.05, dRune) * (1.0 - smoothstep(outerR - 0.09, outerR + 0.01, dRune));
    float dash = step(0.24, fract(ang * 12.0 / 6.2831853 + uTime * 0.05));
    float rune = max(ringO, max(ringI * dash, tick * 0.82));
    rune *= 1.0 - smoothstep(0.94, 1.0, dRune / max(outerR, 0.01));
    vec3 runeCol = mix(mix(uCrack, uRuneA * 1.35, 0.35), mix(uRuneA, uRuneB, 0.55) * 1.08, bloom);
    float runePulse = 0.5 + 0.12 * sin(uTime * 1.7 + ang * 3.0);
    c = mix(c, runeCol, rune * runePulse);
  }

  // contact occlusion rings beneath props
  float ao = 0.0;
  for (int k = 0; k < 28; k++) {
    if (k >= uColliderCount) break;
    vec3 col = uColliders[k];
    float dd = distance(p, col.xy);
    ao = max(ao, 1.0 - smoothstep(col.z * 0.88, col.z * 2.15, dd));
  }
  c = mix(c, c * vec3(0.66, 0.65, 0.84), ao * 0.52);
  vec3 unburnt = c;

  // surface simulation: smooth organic burnt ground, embers, puddles, ripples
  // Most ground is neither burnt, burning nor wet.
  vec4 surf = uSurfaceLive > 0.5 ? surfaceSmooth(p) : vec4(0.0);
  if (surf.r > 0.3 || surf.g > 0.2 || surf.a > 0.015) {
    float burning = surf.r;
    float wet = surf.g;
    float charged = surf.b;
    float charA = surf.a;
    float charWob = (fbm(rot2(p * 1.15) + vec2(5.0, 2.0)) - 0.5) * 0.2;
    float charMask = smoothstep(0.12 + charWob, 0.46 + charWob, charA);
    float unburntLum = dot(unburnt, vec3(0.2126, 0.7152, 0.114));
    vec3 plumVar = uPlum * (0.78 + 0.55 * smoothstep(0.12, 0.5, unburntLum));
    plumVar = mix(plumVar, plumVar * vec3(1.08, 0.93, 1.02), fbm(rot2(p * 0.6) + vec2(2.0, 7.0)));
    vec3 burnt = mix(unburnt, plumVar, 0.6);
    float burntLum = dot(burnt, vec3(0.2126, 0.7152, 0.114));
    float minBurntLum = unburntLum * 0.45;
    if (burntLum < minBurntLum) burnt *= minBurntLum / max(burntLum, 0.001);
    c = mix(c, burnt, charMask);

    // thin glowing ember rim while hot: a narrow band at the burning front
    float rimFlicker = 0.72 + 0.28 * sin(uTime * 7.5 + p.x * 3.1 + p.y * 2.7 + fbm(rot2(p)) * 5.0);
    float hotRim = smoothstep(0.36, 0.5, burning) * (1.0 - smoothstep(0.5, 0.66, burning));
    c = mix(c, vec3(1.0, 0.62, 0.16), hotRim * rimFlicker * 0.9);
    c += vec3(0.28, 0.1, 0.02) * hotRim * rimFlicker;

    // the burning area itself glows: rolling molten bands under the flames
    float heat = smoothstep(0.42, 0.85, burning);
    vec2 fq = rot2(p) * 0.95;
    fq += 0.55 * vec2(sin(fq.y * 1.7 + uTime * 1.3), sin(fq.x * 1.9 - uTime * 1.1));
    fq += 0.28 * vec2(sin(fq.y * 3.7 - uTime * 1.9), cos(fq.x * 3.3 + uTime * 1.6));
    float vein = 1.0 - abs(vnoise(fq + vec2(0.0, -uTime * 0.35)) * 2.0 - 1.0);
    vec3 molten = mix(vec3(0.72, 0.17, 0.07), vec3(0.95, 0.36, 0.09), smoothstep(0.35, 0.7, vein));
    molten = mix(molten, vec3(1.12, 0.7, 0.2), smoothstep(0.86, 0.95, vein) * 0.85);
    c = mix(c, molten, heat * 0.72);

    // ash specks
    vec2 ag = rot2(p) * 3.4;
    vec2 aid = floor(ag);
    vec2 af = fract(ag) - 0.5;
    float ah = hash21(aid + 2.3);
    vec2 apos = (vec2(hash21(aid + 4.1), hash21(aid + 8.7)) - 0.5) * 0.7;
    float aDist = length(af - apos);
    float ashAA = foot * 3.4 * 1.1 + 0.012;
    float ashDot = (1.0 - smoothstep(0.04 + ashAA, 0.08 + ashAA, aDist)) * step(0.72, ah);
    vec3 ashCol = mix(vec3(0.4, 0.35, 0.45), vec3(0.7, 0.64, 0.72), hash21(aid + 6.1));
    c = mix(c, ashCol, ashDot * charMask * (1.0 - heat) * 0.28);

    // small sprouts pushing up through the ash
    vec2 sg = rot2(p) * 1.15;
    vec2 sid = floor(sg);
    vec2 spF = fract(sg) - 0.5;
    float sh = hash21(sid + 7.1);
    vec2 spos = (vec2(hash21(sid + 1.3), hash21(sid + 9.1)) - 0.5) * 0.5;
    vec2 sdr = spF - spos;
    float sa = hash21(sid + 3.3) * 6.2831;
    vec2 sl = vec2(sdr.x * cos(sa) - sdr.y * sin(sa), sdr.x * sin(sa) + sdr.y * cos(sa));
    float leafA = 1.0 - smoothstep(0.045, 0.085, length(vec2(sl.x * 0.8 + 0.055, sl.y)));
    float leafB = 1.0 - smoothstep(0.04, 0.08, length(vec2(sl.x * 0.8 - 0.055, sl.y)));
    float sprout = max(leafA, leafB) * step(0.84, sh) * charMask;
    vec3 sproutCol = mix(mix(uBlightGround, uBlightTip, 0.55), mix(uGrassLit, uGrassTip, 0.35), bloom);
    c = mix(c, sproutCol, clamp(sprout, 0.0, 1.0) * 0.92);

    float wetWob = wet + (vnoise(rot2(p) * 1.5 + 3.0) - 0.5) * 0.07;
    float puddle = smoothstep(0.25, 0.33, wetWob);
    if (puddle > 0.001) {
      float ripPhase = length(lp) * 2.3 + vnoise(rot2(p) * 0.9 + 4.0) * 2.8;
      float ripple = 0.5 + 0.5 * sin(ripPhase * 2.0 - uTime * 2.0);
      float ripLine = smoothstep(0.86, 0.97, ripple);
      vec3 skyRef = mix(uSkyTop * 0.8, uHorizon * 0.72, 0.32 + 0.22 * sin(p.x * 0.35 + p.y * 0.27));
      vec3 water = mix(uWater * 1.3, skyRef, 0.24);
      water = mix(water, uWater * 0.88, smoothstep(0.45, 0.75, vnoise(rot2(p) * 1.7 + 3.0)) * 0.3);
      water = mix(water, uSkyTop * 0.95 + uWater * 0.35, smoothstep(0.62, 0.85, vnoise(rot2(p) * 1.1 + 12.0)) * 0.28);
      water += vec3(0.86, 0.97, 1.0) * ripLine * 0.2;
      // thin bright rim (40% of the old border) with a darker inner shoreline
      float outerRim = smoothstep(0.25, 0.295, wetWob) * (1.0 - smoothstep(0.295, 0.34, wetWob));
      float shore = smoothstep(0.33, 0.375, wetWob) * (1.0 - smoothstep(0.375, 0.52, wetWob));
      water = mix(water, water * vec3(0.55, 0.7, 0.82), shore * 0.55);
      water = mix(water, vec3(1.0, 0.99, 0.95) * 1.08, outerRim * 0.48);
      // sun glints
      vec2 gg = rot2(p) * 4.0 + vec2(uTime * 0.2, 0.0);
      vec2 gid = floor(gg);
      vec2 gf = fract(gg) - 0.5;
      float gh = hash21(gid + 2.2);
      float twinkle = pow(max(0.0, sin(uTime * (1.4 + gh * 2.2) + gh * 25.0)), 8.0);
      vec2 gp = (vec2(hash21(gid + 1.1), hash21(gid + 5.3)) - 0.5) * 0.5;
      float glint = (1.0 - smoothstep(0.025, 0.07, length(gf - gp))) * step(0.74, gh) * twinkle;
      water += vec3(1.0, 0.96, 0.82) * glint * 0.95;
      // expanding ripple rings around grass pushers (moving bodies)
      float bodyRings = 0.0;
      for (int k = 0; k < 12; k++) {
        if (k >= uPusherCount) break;
        vec4 pp = uPushers[k];
        float rd = distance(p, pp.xy);
        if (rd > pp.z * 1.9) continue;
        float phase = fract(uTime * 0.8 + float(k) * 0.27);
        float radius = 0.22 + phase * max(0.45, pp.z * 1.25);
        float ring = (1.0 - smoothstep(0.0, 0.085, abs(rd - radius))) * (1.0 - phase);
        bodyRings += ring;
      }
      water += vec3(0.78, 0.95, 1.0) * clamp(bodyRings, 0.0, 1.2) * 0.55;
      if (charged > 0.03) {
        float tStep = floor(uTime * 10.0);
        float ridge = 1.0 - abs(vnoise(p * 3.6 + vec2(tStep * 0.73, tStep * 0.41)) * 2.0 - 1.0);
        float ridge2 = 1.0 - abs(vnoise(p * 8.4 + vec2(tStep * 0.37, 1.7)) * 2.0 - 1.0);
        float bolt = smoothstep(0.955, 0.99, ridge) + smoothstep(0.962, 0.995, ridge * 0.5 + ridge2 * 0.5) * 0.6;
        float flick = 0.55 + 0.45 * sin(uTime * 22.0 + hash21(floor(p * 3.1)) * 19.0);
        float arc = clamp(bolt * charged * flick, 0.0, 1.0);
        water = mix(water, uRuneB * 1.4 + vec3(0.22, 0.16, 0.04), arc * 0.95);
        water += uRuneB * arc * 0.45;
      }
      c = mix(c, water, puddle * 0.95);
    }
  }

  // sliding cloud shadows
  float cs = fbm(p * 0.03 + vec2(uTime * 0.03, uTime * 0.016));
  float shadow = smoothstep(0.44, 0.7, cs);
  c = mix(c, c * vec3(0.86, 0.86, 1.0), shadow * 0.34);

  // the front of moving blight glows, so its edge is never in doubt
  float mb = movingBlight(p, ii);
  if (mb > 0.05) {
    float rim = smoothstep(0.12, 0.45, mb) * (1.0 - smoothstep(0.5, 0.92, mb));
    float beat = 0.8 + 0.2 * sin(uTime * 3.0 + p.x * 0.8 + p.y * 0.6);
    c = mix(c, vec3(1.0, 0.36, 0.86) * beat, rim * 0.85);
  }
  return c;
}
`
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
diffuseColor.rgb = groundColor(vWPos.xz);`
      )
      .replace(
        'vec3 outgoingLight = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse + totalEmissiveRadiance;',
        `vec3 outgoingLight = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse + totalEmissiveRadiance;
{
  outgoingLight = max(outgoingLight, diffuseColor.rgb * vec3(0.64, 0.63, 0.88) * 0.86);
}`
      );
  };
  mat.customProgramCacheKey = () => `ground3_${def.index}`;
  return { mat, texture, data, surfaceLive };
}

export function createIsletTerrain(
  def: IsletDef,
  field: SurfaceField,
  quality: 'high' | 'low',
  colliders: readonly { x: number; z: number; r: number }[] = []
): TerrainView {
  const groundGeo = buildGroundGeometry(def, quality);
  const gm = createGroundMaterial(def, field, colliders);
  const ground = new THREE.Mesh(groundGeo, gm.mat);
  ground.position.set(def.x, 0, def.z);
  ground.receiveShadow = true;
  ground.renderOrder = GROUND_ORDER;
  ground.name = `ground_${def.index}`;

  const lipGeo = buildLipGeometry(def, quality);
  const lipMat = createToonMaterial({ vertexColors: true, islet: def.index, rim: 0.1, shadowFloor: true });
  const lip = new THREE.Mesh(lipGeo, lipMat);
  lip.position.set(def.x, 0, def.z);
  lip.receiveShadow = true;
  lip.castShadow = true;
  lip.name = `lip_${def.index}`;

  const rockGeo = buildRockGeometry(def, quality);
  const rockMat = createToonMaterial({
    vertexColors: true,
    flatShading: true,
    islet: def.index,
    rim: 0.08,
    shadowFloor: true,
  });
  const rock = new THREE.Mesh(rockGeo, rockMat);
  rock.position.set(def.x, 0, def.z);
  rock.castShadow = true;
  rock.receiveShadow = true;
  rock.name = `rock_${def.index}`;

  const vineGeo = buildVinesGeometry(def, quality);
  const vinesMat = createToonMaterial({
    vertexColors: true,
    islet: def.index,
    windAmp: 0.025,
    rim: 0.12,
    shadowFloor: true,
  });
  const vines = new THREE.Mesh(vineGeo, vinesMat);
  vines.castShadow = false;
  vines.name = `vines_${def.index}`;

  let waterfall: THREE.Mesh | null = null;
  if (def.waterfall) {
    const wfMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: {
        uNoiseTex: NOISE_TEXTURE_UNIFORM,
        uTime: WORLD_UNIFORMS.uTime,
        uWater: { value: new THREE.Color(0x3bc9db) },
        uLight: { value: new THREE.Color(0x9ceef5) },
        uFoam: { value: new THREE.Color(0xfff8f0) },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        varying vec3 vWPos;
        void main() {
          vUv = uv;
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform vec3 uWater;
        uniform vec3 uLight;
        uniform vec3 uFoam;
        varying vec2 vUv;
        varying vec3 vWPos;
        ${glslNoise}
        void main() {
          float fall = vUv.y;
          float u = vUv.x;
          float wob = sin(vUv.y * 7.0 + uTime * 1.4) * 0.02;
          float n = vnoise(vec2((u + wob) * 7.0, vUv.y * 4.0 - uTime * 2.3));
          float n2 = vnoise(vec2((u - wob) * 14.0 + 3.0, vUv.y * 7.0 - uTime * 3.8));
          float streak = smoothstep(0.45, 0.62, n * 0.65 + n2 * 0.35);
          float foam = smoothstep(0.68, 0.8, n2 + smoothstep(0.0, 0.09, 1.0 - fall) * 0.2);
          vec3 col = mix(uWater * 0.86, uLight, streak * 0.75);
          col = mix(col, uFoam, foam * 0.85);
          float edge = smoothstep(0.0, 0.12, u) * (1.0 - smoothstep(0.88, 1.0, u));
          float fadeEnd = 1.0 - smoothstep(0.82, 1.0, fall);
          float a = (0.72 + streak * 0.2) * edge * fadeEnd;
          if (a < 0.01) discard;
          gl_FragColor = vec4(col, a);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    });
    const wfGeo = buildWaterfall(def);
    waterfall = new THREE.Mesh(wfGeo, wfMat);
    waterfall.renderOrder = 4;
    waterfall.name = `waterfall_${def.index}`;
  }

  return {
    ground,
    lip,
    rock,
    vines,
    waterfall,
    surfaceTexture: gm.texture,
    surfaceData: gm.data,
    surfaceLive: gm.surfaceLive,
    groundMaterial: gm.mat,
  };
}
