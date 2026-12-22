import * as THREE from 'three';
import type { Element, ProjectileView } from '../core/contracts.ts';
import { GLSL_NOISE, GLSL_SHAPE_LIB } from './glsl.ts';
import type { RGB } from './colors.ts';
import { PAL } from './colors.ts';
import type { Ribbons, TrailHandle } from './ribbons.ts';

const VERT = /* glsl */ `
attribute vec3 iPos;
attribute float iRadius;
attribute vec3 iOuter;
attribute vec3 iInner;
attribute vec4 iParams;
varying vec2 vP;
varying vec3 vOuter;
varying vec3 vInner;
varying vec4 vParams;
void main() {
  vec2 q = position.xy;
  vec4 mv = modelViewMatrix * vec4(iPos, 1.0);
  mv.xy += q * iRadius * 2.3;
  gl_Position = projectionMatrix * mv;
  vP = q;
  vOuter = iOuter;
  vInner = iInner;
  vParams = iParams;
}
`;

const FRAG = /* glsl */ `
precision highp float;
varying vec2 vP;
varying vec3 vOuter;
varying vec3 vInner;
varying vec4 vParams;
${GLSL_NOISE}
${GLSL_SHAPE_LIB}
vec4 overLayer(vec4 dst, vec4 src) {
  float outA = src.a + dst.a * (1.0 - src.a);
  vec3 outC = (src.rgb * src.a + dst.rgb * dst.a * (1.0 - src.a)) / max(outA, 1e-4);
  return vec4(outC, outA);
}
void main() {
  float element = vParams.x;
  float age = vParams.y;
  float seed = vParams.z;
  float pulse = vParams.w;
  float shapeId = 4.0;
  if (element > 0.5 && element < 1.5) shapeId = 2.0;
  else if (element > 1.5 && element < 2.5) shapeId = 1.0;
  else if (element > 2.5 && element < 3.5) shapeId = 5.0;
  else if (element > 3.5) shapeId = 3.0;

  float aa = max(length(fwidth(vP)) * 0.8, 0.003);
  float rr = length(vP);
  float p = 1.0 + 0.08 * sin(age * 13.0 + pulse);
  vec4 res = vec4(0.0);
  res = overLayer(res, vec4(mix(vOuter, vec3(1.0), 0.35) * 1.3 * p, cov(rr - 0.98, aa) * 0.3));
  res = overLayer(res, vec4(vOuter * 1.75 * p, cov(rr - 0.8, aa) * 0.62));
  vec2 sp = rot2(vP, 0.22 * sin(age * 6.0 + seed * 8.0));
  vec3 shade = mix(vOuter, INK, 0.35);
  vec4 motif = shadeShape(int(shapeId + 0.5), sp * 1.25, age, seed, 0.0, vec4(0.0), vInner, vOuter, shade);
  res = overLayer(res, motif);
  if (res.a < 0.015) discard;
  gl_FragColor = res;
}
`;

const ELEMENT_INDEX: Record<Element, number> = { fire: 0, water: 1, light: 2, wind: 3, earth: 4 };
const ELEMENT_OUTER: Record<Element, RGB> = {
  fire: PAL.fire,
  water: PAL.water,
  light: PAL.goldLight,
  wind: PAL.wind,
  earth: PAL.green,
};
const ELEMENT_INNER: Record<Element, RGB> = {
  fire: PAL.fireCore,
  water: PAL.waterFoam,
  light: PAL.goldPale,
  wind: PAL.white,
  earth: PAL.leafLight,
};

const MAX_PROJECTILES = 24;

interface Proj {
  active: boolean;
  placed: boolean;
  element: Element;
  elIndex: number;
  x: number;
  y: number;
  z: number;
  radius: number;
  age: number;
  seed: number;
  trail: TrailHandle | null;
}

export type ProjectileBurstFn = (element: Element, x: number, y: number, z: number, radius: number) => void;

export class Projectiles {
  readonly mesh: THREE.Mesh;
  readonly geometry: THREE.InstancedBufferGeometry;
  readonly material: THREE.ShaderMaterial;
  private readonly pool: Proj[] = [];
  private readonly aPos: THREE.InstancedBufferAttribute;
  private readonly aRadius: THREE.InstancedBufferAttribute;
  private readonly aOuter: THREE.InstancedBufferAttribute;
  private readonly aInner: THREE.InstancedBufferAttribute;
  private readonly aParams: THREE.InstancedBufferAttribute;
  private cursor = 0;
  private readonly onBurst: ProjectileBurstFn;
  private readonly ribbons: Ribbons;

  constructor(root: THREE.Object3D, ribbons: Ribbons, onBurst: ProjectileBurstFn) {
    this.onBurst = onBurst;
    this.ribbons = ribbons;
    const geo = new THREE.InstancedBufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
    geo.setIndex([0, 1, 2, 0, 2, 3]);
    const alloc = (size: number) => {
      const a = new THREE.InstancedBufferAttribute(new Float32Array(MAX_PROJECTILES * size), size);
      a.setUsage(THREE.DynamicDrawUsage);
      return a;
    };
    this.aPos = alloc(3);
    this.aRadius = alloc(1);
    this.aOuter = alloc(3);
    this.aInner = alloc(3);
    this.aParams = alloc(4);
    geo.setAttribute('iPos', this.aPos);
    geo.setAttribute('iRadius', this.aRadius);
    geo.setAttribute('iOuter', this.aOuter);
    geo.setAttribute('iInner', this.aInner);
    geo.setAttribute('iParams', this.aParams);
    geo.instanceCount = 0;
    this.geometry = geo;
    this.material = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: true,
      depthTest: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 8;
    root.add(this.mesh);
    for (let i = 0; i < MAX_PROJECTILES; i++) {
      this.pool.push({
        active: false,
        placed: false,
        element: 'fire',
        elIndex: 0,
        x: 0,
        y: 0,
        z: 0,
        radius: 0.3,
        age: 0,
        seed: 0,
        trail: null,
      });
    }
  }

  create(element: Element, radius: number): ProjectileView {
    let slot: Proj | null = null;
    for (let n = 0; n < MAX_PROJECTILES; n++) {
      const i = (this.cursor + n) % MAX_PROJECTILES;
      if (!this.pool[i].active) {
        slot = this.pool[i];
        this.cursor = (i + 1) % MAX_PROJECTILES;
        break;
      }
    }
    if (!slot) {
      slot = this.pool[this.cursor];
      this.cursor = (this.cursor + 1) % MAX_PROJECTILES;
      if (slot.trail) slot.trail.end();
    }
    const p = slot;
    p.active = true;
    p.placed = false;
    p.element = element;
    p.elIndex = ELEMENT_INDEX[element];
    p.x = 0;
    p.y = -100;
    p.z = 0;
    p.radius = Math.max(0.08, radius);
    p.age = 0;
    p.seed = Math.random();
    p.trail = this.ribbons.spawnTrail(ELEMENT_OUTER[element], Math.max(0.28, p.radius * 1.5));
    let destroyed = false;
    return {
      setPosition: (x: number, y: number, z: number) => {
        if (destroyed) return;
        p.placed = true;
        p.x = x;
        p.y = y;
        p.z = z;
        p.trail?.pushPoint(x, y, z);
      },
      destroy: (burst: boolean) => {
        if (destroyed) return;
        destroyed = true;
        const wasPlaced = p.placed;
        p.trail?.end();
        p.trail = null;
        p.active = false;
        p.placed = false;
        if (burst && wasPlaced) {
          this.onBurst(p.element, p.x, p.y, p.z, p.radius);
        }
      },
    };
  }

  get activeCount(): number {
    let n = 0;
    for (const p of this.pool) if (p.active) n++;
    return n;
  }

  update(dt: number): void {
    const pos = this.aPos.array as Float32Array;
    const rad = this.aRadius.array as Float32Array;
    const out = this.aOuter.array as Float32Array;
    const inn = this.aInner.array as Float32Array;
    const par = this.aParams.array as Float32Array;
    let count = 0;
    for (const p of this.pool) {
      if (!p.active) continue;
      p.age += dt;
      if (!p.placed) continue;
      const o3 = count * 3;
      const o4 = count * 4;
      pos[o3] = p.x;
      pos[o3 + 1] = p.y;
      pos[o3 + 2] = p.z;
      rad[count] = p.radius;
      const outer = ELEMENT_OUTER[p.element];
      const inner = ELEMENT_INNER[p.element];
      out[o3] = outer[0];
      out[o3 + 1] = outer[1];
      out[o3 + 2] = outer[2];
      inn[o3] = inner[0];
      inn[o3 + 1] = inner[1];
      inn[o3 + 2] = inner[2];
      par[o4] = p.elIndex;
      par[o4 + 1] = p.age;
      par[o4 + 2] = p.seed;
      par[o4 + 3] = p.seed * 10;
      count++;
    }
    this.geometry.instanceCount = count;
    this.mesh.visible = count > 0;
    if (count > 0) {
      this.aPos.needsUpdate = true;
      this.aRadius.needsUpdate = true;
      this.aOuter.needsUpdate = true;
      this.aInner.needsUpdate = true;
      this.aParams.needsUpdate = true;
    }
  }

  clear(): void {
    for (const p of this.pool) {
      if (p.trail) p.trail.end();
      p.trail = null;
      p.active = false;
      p.placed = false;
    }
    this.geometry.instanceCount = 0;
    this.mesh.visible = false;
  }

  dispose(): void {
    this.clear();
    this.geometry.dispose();
    this.material.dispose();
  }
}
