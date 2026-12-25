import * as THREE from 'three';

const tmpColor = new THREE.Color();

function instancedQuad(): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute(
    'position',
    new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], 3)
  );
  geo.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
  geo.setIndex([0, 1, 2, 0, 2, 3]);
  return geo;
}

const PUFF_VERT = /* glsl */ `
attribute vec3 iPos;
attribute vec3 iColor;
attribute vec4 iPuff;
varying vec2 vUv;
varying vec3 vColor;
varying vec4 vPuff;
void main() {
  vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
  vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
  vec3 wp = iPos + right * position.x * iPuff.x + up * position.y * iPuff.x;
  vUv = uv;
  vColor = iColor;
  vPuff = iPuff;
  gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
}
`;

const PUFF_FRAG = /* glsl */ `
precision highp float;
uniform float uTime;
varying vec2 vUv;
varying vec3 vColor;
varying vec4 vPuff;
float h21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float vn(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2(1.0, 0.0)), f.x), mix(h21(i + vec2(0.0, 1.0)), h21(i + vec2(1.0, 1.0)), f.x), f.y);
}
void main() {
  vec2 q = vUv - 0.5;
  float d = length(q);
  if (d > 0.5) discard;
  float ang = atan(q.y, q.x);
  float seed = vPuff.z;
  float n1 = vn(vec2(ang * 1.7 + seed * 3.1, d * 4.2 - uTime * 0.45 + seed * 5.0));
  float n2 = vn(vUv * 3.6 + vec2(seed * 9.0, -uTime * 0.28));
  float n = n1 * 0.62 + n2 * 0.38;
  float soft = 1.0 - smoothstep(0.14, 0.5, d + (n - 0.5) * 0.2);
  float a = soft * vPuff.y * smoothstep(0.2, 0.68, n + 0.22);
  if (a < 0.006) discard;
  vec3 col = vColor * (0.86 + 0.28 * n);
  gl_FragColor = vec4(col, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

/** Soft, alpha-blended puff billboards for steam, smoke and dust. */
export class EmberPuffField {
  readonly mesh: THREE.Mesh;
  readonly capacity: number;
  private readonly geo: THREE.InstancedBufferGeometry;
  private readonly mat: THREE.ShaderMaterial;
  private readonly uTime = { value: 0 };
  private readonly posAttr: THREE.InstancedBufferAttribute;
  private readonly colAttr: THREE.InstancedBufferAttribute;
  private readonly puffAttr: THREE.InstancedBufferAttribute;
  private readonly px: Float32Array;
  private readonly py: Float32Array;
  private readonly pz: Float32Array;
  private readonly vx: Float32Array;
  private readonly vy: Float32Array;
  private readonly vz: Float32Array;
  private readonly life: Float32Array;
  private readonly maxLife: Float32Array;
  private readonly s0: Float32Array;
  private readonly s1: Float32Array;
  private readonly cr: Float32Array;
  private readonly cg: Float32Array;
  private readonly cb: Float32Array;
  private readonly alpha: Float32Array;
  private readonly drag: Float32Array;
  private readonly rise: Float32Array;
  private readonly swirl: Float32Array;
  private readonly seed: Float32Array;
  private readonly active: Uint8Array;
  private cursor = 0;
  activeCount = 0;

  constructor(capacity = 128, seed = 0x51f15e) {
    this.capacity = capacity;
    const f = (): Float32Array => new Float32Array(capacity);
    this.px = f();
    this.py = f();
    this.pz = f();
    this.vx = f();
    this.vy = f();
    this.vz = f();
    this.life = f();
    this.maxLife = f();
    this.s0 = f();
    this.s1 = f();
    this.cr = f();
    this.cg = f();
    this.cb = f();
    this.alpha = f();
    this.drag = f();
    this.rise = f();
    this.swirl = f();
    this.seed = f();
    this.active = new Uint8Array(capacity);
    for (let i = 0; i < capacity; i++) {
      let h = Math.imul((i + 1) ^ seed, 374761393);
      h = Math.imul(h ^ (h >>> 13), 1274126177);
      this.seed[i] = ((h ^ (h >>> 16)) >>> 0) / 4294967296;
    }

    const base = instancedQuad();
    const geo = new THREE.InstancedBufferGeometry();
    geo.setIndex(base.getIndex()!.clone());
    geo.setAttribute('position', base.getAttribute('position').clone());
    geo.setAttribute('uv', base.getAttribute('uv').clone());
    base.dispose();
    this.posAttr = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
    this.colAttr = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
    this.puffAttr = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4);
    this.posAttr.setUsage(THREE.DynamicDrawUsage);
    this.colAttr.setUsage(THREE.DynamicDrawUsage);
    this.puffAttr.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('iPos', this.posAttr);
    geo.setAttribute('iColor', this.colAttr);
    geo.setAttribute('iPuff', this.puffAttr);
    geo.instanceCount = 0;
    this.geo = geo;
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uTime: this.uTime },
      vertexShader: PUFF_VERT,
      fragmentShader: PUFF_FRAG,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: THREE.NormalBlending,
    });
    this.mesh = new THREE.Mesh(geo, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 4;
    this.mesh.visible = false;
  }

  spawn(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    life: number,
    size0: number,
    size1: number,
    r: number,
    g: number,
    b: number,
    alpha: number,
    drag = 0.8,
    rise = 0.2,
    swirl = 0
  ): void {
    let idx = -1;
    for (let n = 0; n < this.capacity; n++) {
      const i = (this.cursor + n) % this.capacity;
      if (!this.active[i]) {
        idx = i;
        this.cursor = (i + 1) % this.capacity;
        break;
      }
    }
    if (idx < 0) return;
    this.active[idx] = 1;
    this.px[idx] = x;
    this.py[idx] = y;
    this.pz[idx] = z;
    this.vx[idx] = vx;
    this.vy[idx] = vy;
    this.vz[idx] = vz;
    this.life[idx] = life;
    this.maxLife[idx] = life;
    this.s0[idx] = size0;
    this.s1[idx] = size1;
    this.cr[idx] = r;
    this.cg[idx] = g;
    this.cb[idx] = b;
    this.alpha[idx] = alpha;
    this.drag[idx] = drag;
    this.rise[idx] = rise;
    this.swirl[idx] = swirl;
  }

  update(dt: number, time: number): void {
    this.uTime.value = time;
    const pos = this.posAttr.array as Float32Array;
    const col = this.colAttr.array as Float32Array;
    const puff = this.puffAttr.array as Float32Array;
    let count = 0;
    for (let i = 0; i < this.capacity; i++) {
      if (!this.active[i]) continue;
      const left = this.life[i]! - dt;
      if (left <= 0) {
        this.active[i] = 0;
        continue;
      }
      this.life[i] = left;
      const dr = Math.exp(-this.drag[i]! * dt);
      this.vx[i] = this.vx[i]! * dr;
      this.vz[i] = this.vz[i]! * dr;
      this.vy[i] = this.vy[i]! * dr + this.rise[i]! * dt;
      const sw = this.swirl[i]!;
      const sd = this.seed[i]! * 6.2831;
      const sx = sw !== 0 ? Math.sin(time * 1.7 + sd + left * 2.0) * sw : 0;
      const sz = sw !== 0 ? Math.cos(time * 1.4 + sd * 1.3) * sw : 0;
      this.px[i] = this.px[i]! + (this.vx[i]! + sx) * dt;
      this.py[i] = this.py[i]! + this.vy[i]! * dt;
      this.pz[i] = this.pz[i]! + (this.vz[i]! + sz) * dt;
      const t = 1 - left / this.maxLife[i]!;
      const fadeIn = Math.min(1, t / 0.12);
      const fadeOut = t > 0.55 ? Math.max(0, 1 - (t - 0.55) / 0.45) : 1;
      const o3 = count * 3;
      const o4 = count * 4;
      pos[o3] = this.px[i]!;
      pos[o3 + 1] = this.py[i]!;
      pos[o3 + 2] = this.pz[i]!;
      col[o3] = this.cr[i]!;
      col[o3 + 1] = this.cg[i]!;
      col[o3 + 2] = this.cb[i]!;
      puff[o4] = this.s0[i]! + (this.s1[i]! - this.s0[i]!) * t;
      puff[o4 + 1] = this.alpha[i]! * fadeIn * fadeOut;
      puff[o4 + 2] = this.seed[i]!;
      puff[o4 + 3] = t;
      count++;
    }
    this.activeCount = count;
    this.geo.instanceCount = count;
    this.mesh.visible = count > 0;
    if (count > 0) {
      this.posAttr.needsUpdate = true;
      this.colAttr.needsUpdate = true;
      this.puffAttr.needsUpdate = true;
    }
  }

  clear(): void {
    this.active.fill(0);
    this.activeCount = 0;
    this.geo.instanceCount = 0;
    this.mesh.visible = false;
  }

  dispose(): void {
    this.clear();
    this.geo.dispose();
    this.mat.dispose();
  }
}

const RING_VERT = /* glsl */ `
attribute vec3 iPos;
attribute vec3 iColor;
attribute vec4 iDims;
varying vec2 vP;
varying vec3 vColor;
varying vec4 vDims;
void main() {
  vec2 local = position.xz * 1.15;
  vP = local;
  vColor = iColor;
  vDims = iDims;
  vec3 wp = iPos + vec3(position.x, 0.0, position.z) * iDims.x * 1.15;
  gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
}
`;

const RING_FRAG = /* glsl */ `
precision highp float;
uniform float uTime;
varying vec2 vP;
varying vec3 vColor;
varying vec4 vDims;
void main() {
  float rr = length(vP);
  float alpha = vDims.z;
  if (alpha < 0.004) discard;
  float w = max(vDims.y, 0.008);
  float d = abs(rr - 1.0);
  float ring = 1.0 - smoothstep(w * 0.55, w, d);
  // Gone before the edge of the quad, or its square would show.
  float soft = exp(-d * d * 16.0) * 0.24 * (1.0 - smoothstep(1.02, 1.14, rr));
  float inner = smoothstep(1.0, 0.2, rr) * 0.05;
  float pulse = 0.86 + 0.14 * sin(uTime * 18.0 + vDims.w * 9.0);
  float a = (ring * 0.95 + soft * (1.0 - ring * 0.5) + inner) * alpha * pulse;
  vec3 col = mix(vColor, vec3(1.0), ring * 0.42);
  if (a < 0.006) discard;
  gl_FragColor = vec4(col * (1.05 + ring * 0.5), a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

/** Flat expanding ground rings: shockwaves, burst boundaries and landing ripples. */
export class EmberRingPool {
  readonly mesh: THREE.Mesh;
  readonly capacity: number;
  private readonly geo: THREE.InstancedBufferGeometry;
  private readonly mat: THREE.ShaderMaterial;
  private readonly uTime = { value: 0 };
  private readonly posAttr: THREE.InstancedBufferAttribute;
  private readonly colAttr: THREE.InstancedBufferAttribute;
  private readonly dimsAttr: THREE.InstancedBufferAttribute;
  private readonly active: Uint8Array;
  private readonly age: Float32Array;
  private readonly dur: Float32Array;
  private readonly r0: Float32Array;
  private readonly r1: Float32Array;
  private readonly width: Float32Array;
  private readonly alpha: Float32Array;
  private readonly hold: Uint8Array;
  private readonly x: Float32Array;
  private readonly y: Float32Array;
  private readonly z: Float32Array;
  private readonly cr: Float32Array;
  private readonly cg: Float32Array;
  private readonly cb: Float32Array;
  private readonly seed: Float32Array;
  private cursor = 0;

  constructor(capacity = 12) {
    this.capacity = capacity;
    const f = (): Float32Array => new Float32Array(capacity);
    this.age = f();
    this.dur = f();
    this.r0 = f();
    this.r1 = f();
    this.width = f();
    this.alpha = f();
    this.hold = new Uint8Array(capacity);
    this.x = f();
    this.y = f();
    this.z = f();
    this.cr = f();
    this.cg = f();
    this.cb = f();
    this.seed = f();
    this.active = new Uint8Array(capacity);

    const geo = new THREE.InstancedBufferGeometry();
    const quad = new THREE.BufferGeometry();
    quad.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, -1, 1, 0, -1, 1, 0, 1, -1, 0, 1], 3));
    quad.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
    quad.setIndex([0, 1, 2, 0, 2, 3]);
    geo.setAttribute('position', quad.getAttribute('position').clone());
    geo.setAttribute('uv', quad.getAttribute('uv').clone());
    geo.setIndex(quad.getIndex()!.clone());
    quad.dispose();
    this.posAttr = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
    this.colAttr = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
    this.dimsAttr = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4);
    this.posAttr.setUsage(THREE.DynamicDrawUsage);
    this.colAttr.setUsage(THREE.DynamicDrawUsage);
    this.dimsAttr.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('iPos', this.posAttr);
    geo.setAttribute('iColor', this.colAttr);
    geo.setAttribute('iDims', this.dimsAttr);
    geo.instanceCount = 0;
    this.geo = geo;
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uTime: this.uTime },
      vertexShader: RING_VERT,
      fragmentShader: RING_FRAG,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      side: THREE.DoubleSide, // the quads face down
      blending: THREE.NormalBlending,
    });
    this.mesh = new THREE.Mesh(geo, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;
    this.mesh.visible = false;
  }

  spawn(
    x: number,
    y: number,
    z: number,
    r0: number,
    r1: number,
    width: number,
    duration: number,
    colorHex: number,
    alpha = 1,
    hold = false
  ): void {
    let idx = -1;
    for (let n = 0; n < this.capacity; n++) {
      const i = (this.cursor + n) % this.capacity;
      if (!this.active[i]) {
        idx = i;
        this.cursor = (i + 1) % this.capacity;
        break;
      }
    }
    if (idx < 0) {
      idx = this.cursor;
      this.cursor = (this.cursor + 1) % this.capacity;
    }
    this.active[idx] = 1;
    this.age[idx] = 0;
    this.dur[idx] = Math.max(0.05, duration);
    this.r0[idx] = r0;
    this.r1[idx] = r1;
    this.width[idx] = Math.max(0.05, width);
    this.alpha[idx] = alpha;
    this.hold[idx] = hold ? 1 : 0;
    this.x[idx] = x;
    this.y[idx] = y;
    this.z[idx] = z;
    tmpColor.setHex(colorHex);
    this.cr[idx] = tmpColor.r;
    this.cg[idx] = tmpColor.g;
    this.cb[idx] = tmpColor.b;
    let h = Math.imul((idx + 1) * 97 + Math.round(x * 31 + z * 17), 374761393);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    this.seed[idx] = ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }

  update(dt: number, time: number): void {
    this.uTime.value = time;
    const pos = this.posAttr.array as Float32Array;
    const col = this.colAttr.array as Float32Array;
    const dims = this.dimsAttr.array as Float32Array;
    let count = 0;
    for (let i = 0; i < this.capacity; i++) {
      if (!this.active[i]) continue;
      const age = this.age[i]! + dt;
      const dur = this.dur[i]!;
      if (age >= dur) {
        this.active[i] = 0;
        continue;
      }
      this.age[i] = age;
      const t = age / dur;
      const e = 1 - (1 - t) * (1 - t) * (1 - t);
      const radius = this.r0[i]! + (this.r1[i]! - this.r0[i]!) * e;
      const fadeIn = Math.min(1, t / 0.08);
      const fadeOut = this.hold[i] ? 1 - Math.max(0, Math.min(1, (t - 0.55) / 0.45)) : 1 - t * t;
      const o3 = count * 3;
      const o4 = count * 4;
      pos[o3] = this.x[i]!;
      pos[o3 + 1] = this.y[i]!;
      pos[o3 + 2] = this.z[i]!;
      col[o3] = this.cr[i]!;
      col[o3 + 1] = this.cg[i]!;
      col[o3 + 2] = this.cb[i]!;
      dims[o4] = Math.max(0.05, radius);
      dims[o4 + 1] = Math.max(0.01, Math.min(0.42, this.width[i]! / Math.max(radius, 0.08)));
      dims[o4 + 2] = this.alpha[i]! * fadeIn * Math.max(0, fadeOut);
      dims[o4 + 3] = this.seed[i]!;
      count++;
    }
    this.geo.instanceCount = count;
    this.mesh.visible = count > 0;
    if (count > 0) {
      this.posAttr.needsUpdate = true;
      this.colAttr.needsUpdate = true;
      this.dimsAttr.needsUpdate = true;
    }
  }

  /** Largest current ring radius, or 0 when idle. */
  maxRadius(): number {
    const dims = this.dimsAttr.array as Float32Array;
    const n = this.geo.instanceCount;
    let best = 0;
    for (let i = 0; i < n; i++) {
      const r = dims[i * 4]!;
      if (r > best) best = r;
    }
    return best;
  }

  clear(): void {
    this.active.fill(0);
    this.geo.instanceCount = 0;
    this.mesh.visible = false;
  }

  dispose(): void {
    this.clear();
    this.geo.dispose();
    this.mat.dispose();
  }
}
