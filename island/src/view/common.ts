import * as THREE from 'three';
import type { WorldView } from '../core/contracts.ts';
import type { Game } from '../game/sim.ts';

export const TAU = Math.PI * 2;

export interface ViewDeps {
  scene: THREE.Scene;
  world: WorldView;
  quality: 'high' | 'low';
}

export interface StageViews {
  sync(game: Game, realDt: number, time: number): void;
  clear(): void;
  dispose(): void;
}

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export function smoothstep(lo: number, hi: number, v: number): number {
  const t = clamp((v - lo) / (hi - lo || 1e-6), 0, 1);
  return t * t * (3 - 2 * t);
}

export function hash01(a: number, b = 0): number {
  let h = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

type V3 = [number, number, number];

export class TriWriter {
  readonly pos: number[] = [];
  readonly nrm: number[] = [];
  readonly grad: number[] = [];
  readonly facet: number[] = [];
  readonly kind: number[] = [];
  readonly extra: number[] = [];

  tri(
    a: V3,
    b: V3,
    c: V3,
    ga: number,
    gb: number,
    gc: number,
    facetVal: number,
    kindVal: number,
    ref: V3,
    extraVal = 0
  ): void {
    const ux = b[0] - a[0];
    const uy = b[1] - a[1];
    const uz = b[2] - a[2];
    const vx = c[0] - a[0];
    const vy = c[1] - a[1];
    const vz = c[2] - a[2];
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const mx = (a[0] + b[0] + c[0]) / 3 - ref[0];
    const my = (a[1] + b[1] + c[1]) / 3 - ref[1];
    const mz = (a[2] + b[2] + c[2]) / 3 - ref[2];
    let bb = b;
    let cc = c;
    let gbb = gb;
    let gcc = gc;
    if (nx * mx + ny * my + nz * mz < 0) {
      nx = -nx;
      ny = -ny;
      nz = -nz;
      bb = c;
      cc = b;
      gbb = gc;
      gcc = gb;
    }
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l;
    ny /= l;
    nz /= l;
    this.pos.push(a[0], a[1], a[2], bb[0], bb[1], bb[2], cc[0], cc[1], cc[2]);
    for (let k = 0; k < 3; k++) this.nrm.push(nx, ny, nz);
    this.grad.push(ga, gbb, gcc);
    this.facet.push(facetVal, facetVal, facetVal);
    this.kind.push(kindVal, kindVal, kindVal);
    this.extra.push(extraVal, extraVal, extraVal);
  }

  geometry(withExtra = false): THREE.BufferGeometry {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(this.nrm, 3));
    geo.setAttribute('aGrad', new THREE.Float32BufferAttribute(this.grad, 1));
    geo.setAttribute('aFacet', new THREE.Float32BufferAttribute(this.facet, 1));
    geo.setAttribute('aKind', new THREE.Float32BufferAttribute(this.kind, 1));
    if (withExtra) geo.setAttribute('aExtra', new THREE.Float32BufferAttribute(this.extra, 1));
    return geo;
  }
}

function addShard(
  w: TriWriter,
  bx: number,
  by: number,
  bz: number,
  radius: number,
  height: number,
  tiltX: number,
  tiltZ: number,
  yaw: number,
  seed: number,
  sides = 6
): void {
  const ax = tiltX;
  const ay = 1;
  const az = tiltZ;
  const al = Math.hypot(ax, ay, az) || 1;
  const axis: V3 = [ax / al, ay / al, az / al];
  const refZ = Math.abs(axis[2]) < 0.85 ? 1 : 0;
  const refX = Math.abs(axis[2]) < 0.85 ? 0 : 1;
  // u = normalize(cross(axis, ref))
  let ux = axis[1] * refZ - axis[2] * 0;
  let uy = axis[2] * refX - axis[0] * refZ;
  let uz = axis[0] * 0 - axis[1] * refX;
  const ul = Math.hypot(ux, uy, uz) || 1;
  ux /= ul;
  uy /= ul;
  uz /= ul;
  // v = cross(axis, u)
  const vx = axis[1] * uz - axis[2] * uy;
  const vy = axis[2] * ux - axis[0] * uz;
  const vz = axis[0] * uy - axis[1] * ux;
  const ring0: V3[] = [];
  const ring1: V3[] = [];
  const ys = height * 0.58;
  for (let s = 0; s < sides; s++) {
    const a = yaw + (s / sides) * TAU;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const r0 = radius * 0.78;
    ring0.push([bx + (ux * ca + vx * sa) * r0, by + (uy * ca + vy * sa) * r0, bz + (uz * ca + vz * sa) * r0]);
    ring1.push([
      bx + axis[0] * ys + (ux * ca + vx * sa) * radius,
      by + axis[1] * ys + (uy * ca + vy * sa) * radius,
      bz + axis[2] * ys + (uz * ca + vz * sa) * radius,
    ]);
  }
  const tip: V3 = [
    bx + axis[0] * height + ux * radius * 0.12 * Math.cos(yaw * 1.7),
    by + axis[1] * height,
    bz + axis[2] * height + uz * radius * 0.12 * Math.cos(yaw * 1.7),
  ];
  const ref: V3 = [bx + axis[0] * height * 0.42, by + axis[1] * height * 0.42, bz + axis[2] * height * 0.42];
  for (let s = 0; s < sides; s++) {
    const s1 = (s + 1) % sides;
    const f1 = 0.78 + 0.44 * hash01(seed * 31 + s, 7);
    const f2 = 0.78 + 0.44 * hash01(seed * 17 + s, 13);
    w.tri(ring0[s]!, ring0[s1]!, ring1[s1]!, 0, 0, 0.58, f1, 1, ref);
    w.tri(ring0[s]!, ring1[s1]!, ring1[s]!, 0, 0.58, 0.58, f1, 1, ref);
    w.tri(ring1[s]!, ring1[s1]!, tip, 0.58, 0.58, 1, f2 * 1.1, 1, ref);
  }
}

function addRockLump(
  w: TriWriter,
  bx: number,
  by: number,
  bz: number,
  radius: number,
  height: number,
  seed: number,
  kindVal = 0,
  extraVal = 0
): void {
  const sides = 7;
  const ring0: V3[] = [];
  const ring1: V3[] = [];
  for (let s = 0; s < sides; s++) {
    const a = (s / sides) * TAU + seed * 0.7;
    const rj0 = radius * (0.82 + 0.34 * hash01(seed, s));
    const rj1 = radius * (0.7 + 0.28 * hash01(seed + 5, s));
    const yj = height * (0.48 + 0.14 * hash01(seed + 11, s));
    ring0.push([bx + Math.cos(a) * rj0, by, bz + Math.sin(a) * rj0]);
    ring1.push([bx + Math.cos(a + 0.12) * rj1 * 0.88, by + yj, bz + Math.sin(a + 0.12) * rj1 * 0.88]);
  }
  const tx = bx + radius * 0.18 * Math.cos(seed * 1.3);
  const tz = bz + radius * 0.18 * Math.sin(seed * 1.3);
  const tip: V3 = [tx, by + height, tz];
  const ref: V3 = [bx, by + height * 0.35, bz];
  for (let s = 0; s < sides; s++) {
    const s1 = (s + 1) % sides;
    const f = 0.72 + 0.42 * hash01(seed * 3 + s, 3);
    w.tri(ring0[s]!, ring0[s1]!, ring1[s1]!, 0, 0.5, 0.55, f, kindVal, ref, extraVal);
    w.tri(ring0[s]!, ring1[s1]!, ring1[s]!, 0, 0.55, 0.55, f, kindVal, ref, extraVal);
    w.tri(ring1[s]!, ring1[s1]!, tip, 0.55, 0.55, 1, f * 1.08, kindVal, ref, extraVal);
  }
}

export function buildCrystalClusterGeometry(variant: 'resonance' | 'geode' = 'resonance'): THREE.BufferGeometry {
  const w = new TriWriter();
  if (variant === 'resonance') {
    addShard(w, 0, 0.04, 0, 0.31, 1.56, 0.1, -0.06, 0.4, 11);
    addShard(w, -0.29, 0.04, 0.12, 0.2, 1.02, -0.38, 0.12, 1.2, 23);
    addShard(w, 0.3, 0.04, -0.08, 0.21, 1.12, 0.34, -0.18, 2.1, 37);
    addShard(w, 0.05, 0.04, -0.32, 0.18, 0.88, 0.12, -0.42, 2.8, 41);
    addShard(w, -0.1, 0.04, 0.32, 0.16, 0.72, -0.12, 0.44, 3.4, 53);
    addRockLump(w, 0.31, 0.02, 0.14, 0.36, 0.29, 4.1);
    addRockLump(w, -0.24, 0.02, -0.19, 0.32, 0.26, 9.3);
    addRockLump(w, -0.02, 0.02, 0.36, 0.29, 0.23, 14.7);
  } else {
    addShard(w, 0, 0.04, 0, 0.4, 1.16, 0.08, -0.05, 0.2, 61, 6);
    addShard(w, -0.3, 0.04, 0.12, 0.24, 0.76, -0.55, 0.14, 1.4, 67);
    addShard(w, 0.32, 0.04, -0.03, 0.23, 0.82, 0.48, -0.22, 2.2, 71);
    addShard(w, 0.03, 0.04, -0.32, 0.19, 0.64, 0.05, -0.58, 2.9, 79);
    addShard(w, 0.02, 0.04, 0.32, 0.18, 0.6, 0.02, 0.55, 3.6, 83);
    addRockLump(w, 0.3, 0.02, 0.14, 0.32, 0.25, 5.2);
    addRockLump(w, -0.24, 0.02, -0.13, 0.3, 0.22, 8.8);
    addRockLump(w, -0.02, 0.02, 0.32, 0.26, 0.19, 13.4);
  }
  return w.geometry();
}

export function makeInstanced(
  base: THREE.BufferGeometry,
  material: THREE.Material,
  specs: readonly (readonly [string, number])[],
  capacity: number
): {
  mesh: THREE.Mesh;
  geo: THREE.InstancedBufferGeometry;
  attrs: Record<string, THREE.InstancedBufferAttribute>;
} {
  const geo = new THREE.InstancedBufferGeometry();
  const idx = base.index;
  if (idx) geo.setIndex(idx.clone());
  for (const name of Object.keys(base.attributes)) {
    const a = base.attributes[name];
    if (a) geo.setAttribute(name, a.clone());
  }
  const attrs: Record<string, THREE.InstancedBufferAttribute> = {};
  for (const spec of specs) {
    const attr = new THREE.InstancedBufferAttribute(new Float32Array(capacity * spec[1]), spec[1]);
    attr.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute(spec[0], attr);
    attrs[spec[0]] = attr;
  }
  geo.instanceCount = 0;
  const mesh = new THREE.Mesh(geo, material) as THREE.Mesh;
  mesh.frustumCulled = false;
  mesh.matrixAutoUpdate = false;
  mesh.visible = false;
  base.dispose();
  return { mesh, geo, attrs };
}

export function quadGeometry(horizontal: boolean): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry();
  const pos = horizontal
    ? [-0.5, 0, 0.5, 0.5, 0, 0.5, 0.5, 0, -0.5, -0.5, 0, -0.5]
    : [-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0];
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
  geo.setIndex([0, 1, 2, 0, 2, 3]);
  return geo;
}

export function disposeRoot(root: THREE.Object3D): void {
  const geos = new Set<THREE.BufferGeometry>();
  const mats = new Set<THREE.Material>();
  const texs = new Set<THREE.Texture>();
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.geometry) geos.add(mesh.geometry);
    const mat = mesh.material as THREE.Material | THREE.Material[] | undefined;
    if (Array.isArray(mat)) {
      for (const m of mat) mats.add(m);
    } else if (mat) {
      mats.add(mat);
    }
  });
  for (const m of mats) {
    const anyMat = m as unknown as Record<string, unknown>;
    for (const key of Object.keys(anyMat)) {
      const value = anyMat[key];
      if (value && (value as THREE.Texture).isTexture) texs.add(value as THREE.Texture);
    }
    const uniforms = (m as THREE.ShaderMaterial).uniforms;
    if (uniforms) {
      for (const key of Object.keys(uniforms)) {
        const value = uniforms[key]?.value;
        if (value && (value as THREE.Texture).isTexture) texs.add(value as THREE.Texture);
      }
    }
    m.dispose();
  }
  for (const g of geos) g.dispose();
  for (const t of texs) t.dispose();
  root.clear();
  if (root.parent) root.parent.remove(root);
}

export class ColorWriter {
  readonly pos: number[] = [];
  readonly nrm: number[] = [];
  readonly col: number[] = [];
  readonly glow: number[] = [];

  tri(a: V3, b: V3, c: V3, color: THREE.Color, shade: number, glowVal: number, ref: V3): void {
    const ux = b[0] - a[0];
    const uy = b[1] - a[1];
    const uz = b[2] - a[2];
    const vx = c[0] - a[0];
    const vy = c[1] - a[1];
    const vz = c[2] - a[2];
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const mx = (a[0] + b[0] + c[0]) / 3 - ref[0];
    const my = (a[1] + b[1] + c[1]) / 3 - ref[1];
    const mz = (a[2] + b[2] + c[2]) / 3 - ref[2];
    let bb = b;
    let cc = c;
    if (nx * mx + ny * my + nz * mz < 0) {
      nx = -nx;
      ny = -ny;
      nz = -nz;
      bb = c;
      cc = b;
    }
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l;
    ny /= l;
    nz /= l;
    this.pos.push(a[0], a[1], a[2], bb[0], bb[1], bb[2], cc[0], cc[1], cc[2]);
    for (let k = 0; k < 3; k++) this.nrm.push(nx, ny, nz);
    const r = color.r * shade;
    const g = color.g * shade;
    const bl = color.b * shade;
    for (let k = 0; k < 3; k++) this.col.push(r, g, bl);
    this.glow.push(glowVal, glowVal, glowVal);
  }

  geometry(): THREE.BufferGeometry {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(this.nrm, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    geo.setAttribute('aGlow', new THREE.Float32BufferAttribute(this.glow, 1));
    return geo;
  }
}

export function createPropMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uGlow: { value: 1 },
    },
    vertexShader: /* glsl */ `
      attribute vec3 color;
      attribute float aGlow;
      varying vec3 vNormalW;
      varying vec3 vWorld;
      varying vec3 vColor;
      varying float vGlow;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorld = wp.xyz;
        vNormalW = normalize(mat3(modelMatrix) * normal);
        vColor = color;
        vGlow = aGlow;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      uniform float uTime;
      uniform float uGlow;
      varying vec3 vNormalW;
      varying vec3 vWorld;
      varying vec3 vColor;
      varying float vGlow;
      void main() {
        vec3 N = normalize(vNormalW);
        vec3 V = normalize(cameraPosition - vWorld);
        vec3 L = normalize(vec3(-0.45, 0.78, 0.52));
        float ndl = max(dot(N, L), 0.0);
        float toon = 0.46 + 0.34 * smoothstep(0.02, 0.2, ndl) + 0.28 * smoothstep(0.38, 0.62, ndl);
        float rim = pow(max(0.0, 1.0 - max(dot(N, V), 0.0)), 2.6);
        vec3 col = vColor * toon;
        col += vColor * rim * 0.28 + vec3(0.42, 0.5, 0.86) * rim * 0.16;
        float pulse = 0.78 + 0.22 * sin(uTime * 1.8 - vWorld.x * 0.8 + vWorld.z * 0.6);
        col += vColor * vGlow * uGlow * 1.15 * pulse;
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

export function addRockLumpPublic(
  w: TriWriter,
  bx: number,
  by: number,
  bz: number,
  radius: number,
  height: number,
  seed: number,
  kindVal = 0,
  extraVal = 0
): void {
  addRockLump(w, bx, by, bz, radius, height, seed, kindVal, extraVal);
}

export function addShardPublic(
  w: TriWriter,
  bx: number,
  by: number,
  bz: number,
  radius: number,
  height: number,
  tiltX: number,
  tiltZ: number,
  yaw: number,
  seed: number,
  sides = 6
): void {
  addShard(w, bx, by, bz, radius, height, tiltX, tiltZ, yaw, seed, sides);
}

export const NOOP_STAGE_VIEWS: StageViews = {
  sync(): void {},
  clear(): void {},
  dispose(): void {},
};
