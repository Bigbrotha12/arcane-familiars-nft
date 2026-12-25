import * as THREE from 'three';
import { GLSL_NOISE, GLSL_SHAPE_LIB } from './glsl.ts';
import type { RGB } from './colors.ts';

const VERT = /* glsl */ `
attribute vec3 iPos;
attribute vec2 iSize;
attribute float iRot;
attribute vec3 iColA;
attribute vec3 iColB;
attribute vec3 iColC;
attribute vec4 iParams;
attribute vec4 iExtra;
varying vec2 vP;
varying vec3 vColA;
varying vec3 vColB;
varying vec3 vColC;
varying vec4 vParams;
varying vec4 vExtra;
void main() {
  vec2 q = position.xy;
  // Most effects turn the shape inside its upright box; ALIGNED turns the whole box, so long shapes point somewhere.
  bool aligned = iRot > 500.0;
  float rot = aligned ? iRot - 1000.0 : iRot;
  float c = cos(rot);
  float s = sin(rot);
  vec2 k = aligned ? q * iSize : q;
  vec2 r = vec2(k.x * c - k.y * s, k.x * s + k.y * c);
  if (!aligned) r *= iSize;
  vec4 mv = modelViewMatrix * vec4(iPos, 1.0);
  mv.xy += r;
  gl_Position = projectionMatrix * mv;
  vP = q;
  vColA = iColA;
  vColB = iColB;
  vColC = iColC;
  vParams = iParams;
  vExtra = iExtra;
}
`;

const FRAG = /* glsl */ `
precision highp float;
varying vec2 vP;
varying vec3 vColA;
varying vec3 vColB;
varying vec3 vColC;
varying vec4 vParams;
varying vec4 vExtra;
${GLSL_NOISE}
${GLSL_SHAPE_LIB}
void main() {
  vec4 res = shadeShape(int(vParams.x + 0.5), vP, vParams.y, vParams.z, vParams.w, vExtra, vColA, vColB, vColC);
  if (res.a < 0.015) discard;
  gl_FragColor = res;
}
`;

/** Added to a rotation to mark it as aligned; the vertex shader takes it off again. */
const ALIGNED = 1000;

export interface SpawnCfg {
  shape: number;
  x: number;
  y: number;
  z: number;
  vx?: number;
  vy?: number;
  vz?: number;
  ax?: number;
  ay?: number;
  az?: number;
  drag?: number;
  life: number;
  w0: number;
  h0: number;
  w1?: number;
  h1?: number;
  rot?: number;
  /** Turns the sized box and not just the shape inside it, for long shapes that fly along their axis. */
  aligned?: boolean;
  spin?: number;
  a: RGB;
  b: RGB;
  c?: RGB;
  erodeStart?: number;
  erodeMax?: number;
  attack?: number;
  seed?: number;
  sway?: number;
  swayFreq?: number;
  extra?: [number, number, number, number];
  delay?: number;
}

interface Particle {
  active: boolean;
  shape: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  ax: number;
  ay: number;
  az: number;
  drag: number;
  life: number;
  age: number;
  w0: number;
  h0: number;
  w1: number;
  h1: number;
  rot: number;
  spin: number;
  a: RGB;
  b: RGB;
  c: RGB;
  erodeStart: number;
  erodeMax: number;
  attack: number;
  seed: number;
  sway: number;
  swayFreq: number;
  ex0: number;
  ex1: number;
  ex2: number;
  ex3: number;
}

function makeParticle(): Particle {
  return {
    active: false,
    shape: 0,
    x: 0,
    y: 0,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    ax: 0,
    ay: 0,
    az: 0,
    drag: 0,
    life: 1,
    age: 0,
    w0: 1,
    h0: 1,
    w1: 1,
    h1: 1,
    rot: 0,
    spin: 0,
    a: [1, 1, 1],
    b: [1, 1, 1],
    c: [0.1, 0.1, 0.1],
    erodeStart: 0.55,
    erodeMax: 1.25,
    attack: 1,
    seed: 0,
    sway: 0,
    swayFreq: 4,
    ex0: 0,
    ex1: 0,
    ex2: 0,
    ex3: 0,
  };
}

export class Particles {
  readonly mesh: THREE.Mesh;
  readonly geometry: THREE.InstancedBufferGeometry;
  readonly material: THREE.ShaderMaterial;
  readonly capacity: number;
  readonly items: Particle[];
  private aPos: THREE.InstancedBufferAttribute;
  private aSize: THREE.InstancedBufferAttribute;
  private aRot: THREE.InstancedBufferAttribute;
  private aColA: THREE.InstancedBufferAttribute;
  private aColB: THREE.InstancedBufferAttribute;
  private aColC: THREE.InstancedBufferAttribute;
  private aParams: THREE.InstancedBufferAttribute;
  private aExtra: THREE.InstancedBufferAttribute;
  private cursor = 0;
  private overwrite = 0;
  activeCount = 0;
  private rngState = 1234567;

  constructor(root: THREE.Object3D, capacity = 1400) {
    this.capacity = capacity;
    this.items = [];
    for (let i = 0; i < capacity; i++) this.items.push(makeParticle());

    const geo = new THREE.InstancedBufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
    geo.setIndex([0, 1, 2, 0, 2, 3]);
    const alloc = (size: number) => {
      const attr = new THREE.InstancedBufferAttribute(new Float32Array(capacity * size), size);
      attr.setUsage(THREE.DynamicDrawUsage);
      return attr;
    };
    this.aPos = alloc(3);
    this.aSize = alloc(2);
    this.aRot = alloc(1);
    this.aColA = alloc(3);
    this.aColB = alloc(3);
    this.aColC = alloc(3);
    this.aParams = alloc(4);
    this.aExtra = alloc(4);
    geo.setAttribute('iPos', this.aPos);
    geo.setAttribute('iSize', this.aSize);
    geo.setAttribute('iRot', this.aRot);
    geo.setAttribute('iColA', this.aColA);
    geo.setAttribute('iColB', this.aColB);
    geo.setAttribute('iColC', this.aColC);
    geo.setAttribute('iParams', this.aParams);
    geo.setAttribute('iExtra', this.aExtra);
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
    this.mesh.renderOrder = 5;
    root.add(this.mesh);
  }

  private nextSeed(): number {
    this.rngState = (this.rngState * 1664525 + 1013904223) >>> 0;
    return (this.rngState & 0xffffff) / 0xffffff;
  }

  spawn(cfg: SpawnCfg): void {
    let idx = -1;
    for (let n = 0; n < this.capacity; n++) {
      const i = (this.cursor + n) % this.capacity;
      if (!this.items[i].active) {
        idx = i;
        this.cursor = (i + 1) % this.capacity;
        break;
      }
    }
    if (idx < 0) {
      idx = this.overwrite;
      this.overwrite = (this.overwrite + 1) % this.capacity;
    }
    const p = this.items[idx];
    p.active = true;
    p.shape = cfg.shape;
    p.x = cfg.x;
    p.y = cfg.y;
    p.z = cfg.z;
    p.vx = cfg.vx ?? 0;
    p.vy = cfg.vy ?? 0;
    p.vz = cfg.vz ?? 0;
    p.ax = cfg.ax ?? 0;
    p.ay = cfg.ay ?? 0;
    p.az = cfg.az ?? 0;
    p.drag = cfg.drag ?? 0;
    p.life = Math.max(0.02, cfg.life);
    p.age = -(cfg.delay ?? 0);
    p.w0 = cfg.w0;
    p.h0 = cfg.h0;
    p.w1 = cfg.w1 ?? cfg.w0;
    p.h1 = cfg.h1 ?? cfg.h0;
    p.rot = (cfg.rot ?? 0) + (cfg.aligned ? ALIGNED : 0);
    p.spin = cfg.spin ?? 0;
    p.a = cfg.a;
    p.b = cfg.b;
    p.c = cfg.c ?? [cfg.b[0] * 0.55, cfg.b[1] * 0.55, cfg.b[2] * 0.55];
    p.erodeStart = cfg.erodeStart ?? 0.55;
    p.erodeMax = cfg.erodeMax ?? 1.25;
    p.attack = cfg.attack ?? 1;
    p.seed = cfg.seed ?? this.nextSeed();
    p.sway = cfg.sway ?? 0;
    p.swayFreq = cfg.swayFreq ?? 4;
    p.ex0 = cfg.extra?.[0] ?? 0;
    p.ex1 = cfg.extra?.[1] ?? 0;
    p.ex2 = cfg.extra?.[2] ?? 0;
    p.ex3 = cfg.extra?.[3] ?? 0;
  }

  update(dt: number): void {
    const pos = this.aPos.array as Float32Array;
    const size = this.aSize.array as Float32Array;
    const rot = this.aRot.array as Float32Array;
    const ca = this.aColA.array as Float32Array;
    const cb = this.aColB.array as Float32Array;
    const cc = this.aColC.array as Float32Array;
    const par = this.aParams.array as Float32Array;
    const ext = this.aExtra.array as Float32Array;
    let count = 0;
    const n = this.capacity;
    const items = this.items;

    for (let i = 0; i < n; i++) {
      const p = items[i];
      if (!p.active) continue;
      p.age += dt;
      if (p.age >= p.life) {
        p.active = false;
        continue;
      }
      if (p.age < 0) continue;

      if (dt > 0) {
        if (p.sway !== 0) {
          const ph = p.age * p.swayFreq + p.seed * 11;
          p.vx += Math.sin(ph) * p.sway * dt;
          p.vz += Math.cos(ph * 0.83) * p.sway * dt;
        }
        p.vx += p.ax * dt;
        p.vy += p.ay * dt;
        p.vz += p.az * dt;
        if (p.drag > 0) {
          const k = Math.exp(-p.drag * dt);
          p.vx *= k;
          p.vy *= k;
          p.vz *= k;
        }
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.z += p.vz * dt;
      }

      const t = p.age / p.life;
      const ta = p.attack >= 1 ? t : Math.min(1, t / Math.max(0.01, p.attack));
      const te = ta * (2 - ta);
      const w = p.w0 + (p.w1 - p.w0) * te;
      const h = p.h0 + (p.h1 - p.h0) * te;
      let erode = 0;
      if (t > p.erodeStart) {
        erode = ((t - p.erodeStart) / (1 - p.erodeStart)) * p.erodeMax;
      }
      const o3 = count * 3;
      const o2 = count * 2;
      const o4 = count * 4;
      pos[o3] = p.x;
      pos[o3 + 1] = p.y;
      pos[o3 + 2] = p.z;
      size[o2] = w;
      size[o2 + 1] = h;
      rot[count] = p.rot + p.spin * p.age;
      ca[o3] = p.a[0];
      ca[o3 + 1] = p.a[1];
      ca[o3 + 2] = p.a[2];
      cb[o3] = p.b[0];
      cb[o3 + 1] = p.b[1];
      cb[o3 + 2] = p.b[2];
      cc[o3] = p.c[0];
      cc[o3 + 1] = p.c[1];
      cc[o3 + 2] = p.c[2];
      par[o4] = p.shape;
      par[o4 + 1] = t;
      par[o4 + 2] = p.seed;
      par[o4 + 3] = erode;
      ext[o4] = p.ex0;
      ext[o4 + 1] = p.ex1;
      ext[o4 + 2] = p.ex2;
      ext[o4 + 3] = p.ex3;
      count++;
    }

    this.activeCount = count;
    this.geometry.instanceCount = count;
    if (count > 0) {
      for (const attr of [
        this.aPos,
        this.aSize,
        this.aRot,
        this.aColA,
        this.aColB,
        this.aColC,
        this.aParams,
        this.aExtra,
      ]) {
        attr.clearUpdateRanges();
        attr.addUpdateRange(0, count * attr.itemSize);
        attr.needsUpdate = true;
      }
    }
  }

  clear(): void {
    for (let i = 0; i < this.capacity; i++) this.items[i].active = false;
    this.activeCount = 0;
    this.geometry.instanceCount = 0;
  }

  dispose(): void {
    this.clear();
    this.geometry.dispose();
    this.material.dispose();
  }
}
