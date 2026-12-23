import * as THREE from 'three';
import { mulberry32 } from '../game/util.ts';
import { quadGeometry } from './common.ts';

const VERT = /* glsl */ `
attribute vec3 iPos;
attribute vec3 iColor;
attribute vec2 iMote;
varying vec2 vUv;
varying vec3 vColor;
varying float vAlpha;
void main() {
  vec4 mv = viewMatrix * vec4(iPos, 1.0);
  mv.xy += position.xy * iMote.x;
  gl_Position = projectionMatrix * mv;
  vUv = uv;
  vColor = iColor;
  vAlpha = iMote.y;
}
`;

const FRAG = /* glsl */ `
precision highp float;
varying vec2 vUv;
varying vec3 vColor;
varying float vAlpha;
void main() {
  vec2 p = (vUv - 0.5) * 2.0;
  float r = length(p);
  float core = exp(-r * r * 5.0);
  float halo = (1.0 - smoothstep(0.15, 1.0, r)) * 0.5;
  float a = (core * 0.9 + halo) * vAlpha;
  if (a < 0.008) discard;
  gl_FragColor = vec4(vColor * (1.0 + core * 0.7), a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

export class MoteField {
  readonly mesh: THREE.Mesh;
  readonly capacity: number;
  private readonly geo: THREE.InstancedBufferGeometry;
  private readonly mat: THREE.ShaderMaterial;
  private readonly posAttr: THREE.InstancedBufferAttribute;
  private readonly colAttr: THREE.InstancedBufferAttribute;
  private readonly moteAttr: THREE.InstancedBufferAttribute;
  private readonly px: Float32Array;
  private readonly py: Float32Array;
  private readonly pz: Float32Array;
  private readonly vx: Float32Array;
  private readonly vy: Float32Array;
  private readonly vz: Float32Array;
  private readonly life: Float32Array;
  private readonly maxLife: Float32Array;
  private readonly size: Float32Array;
  private readonly cr: Float32Array;
  private readonly cg: Float32Array;
  private readonly cb: Float32Array;
  private readonly grav: Float32Array;
  private readonly drag: Float32Array;
  private readonly sway: Float32Array;
  private readonly phase: Float32Array;
  private readonly active: Uint8Array;
  private readonly rng: () => number;
  private cursor = 0;
  activeCount = 0;

  constructor(capacity = 64, seed = 0x5eed1234) {
    this.capacity = capacity;
    this.rng = mulberry32(seed);
    const px = new Float32Array(capacity);
    const py = new Float32Array(capacity);
    const pz = new Float32Array(capacity);
    const vx = new Float32Array(capacity);
    const vy = new Float32Array(capacity);
    const vz = new Float32Array(capacity);
    const life = new Float32Array(capacity);
    const maxLife = new Float32Array(capacity);
    const size = new Float32Array(capacity);
    const cr = new Float32Array(capacity);
    const cg = new Float32Array(capacity);
    const cb = new Float32Array(capacity);
    const grav = new Float32Array(capacity);
    const drag = new Float32Array(capacity);
    const sway = new Float32Array(capacity);
    const phase = new Float32Array(capacity);
    const active = new Uint8Array(capacity);
    this.px = px;
    this.py = py;
    this.pz = pz;
    this.vx = vx;
    this.vy = vy;
    this.vz = vz;
    this.life = life;
    this.maxLife = maxLife;
    this.size = size;
    this.cr = cr;
    this.cg = cg;
    this.cb = cb;
    this.grav = grav;
    this.drag = drag;
    this.sway = sway;
    this.phase = phase;
    this.active = active;

    const quad = quadGeometry(false);
    const geo = new THREE.InstancedBufferGeometry();
    geo.setAttribute('position', quad.getAttribute('position').clone());
    geo.setAttribute('uv', quad.getAttribute('uv').clone());
    geo.setIndex(quad.getIndex()!.clone());
    quad.dispose();
    const posAttr = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
    const colAttr = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
    const moteAttr = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 2), 2);
    posAttr.setUsage(THREE.DynamicDrawUsage);
    colAttr.setUsage(THREE.DynamicDrawUsage);
    moteAttr.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('iPos', posAttr);
    geo.setAttribute('iColor', colAttr);
    geo.setAttribute('iMote', moteAttr);
    geo.instanceCount = 0;
    const mat = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: THREE.AdditiveBlending,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false;
    mesh.renderOrder = 5;
    this.geo = geo;
    this.mat = mat;
    this.mesh = mesh;
    this.posAttr = posAttr;
    this.colAttr = colAttr;
    this.moteAttr = moteAttr;
  }

  spawn(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    life: number,
    size: number,
    r: number,
    g: number,
    b: number,
    gravity = 0,
    drag = 0,
    sway = 0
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
    this.size[idx] = size;
    this.cr[idx] = r;
    this.cg[idx] = g;
    this.cb[idx] = b;
    this.grav[idx] = gravity;
    this.drag[idx] = drag;
    this.sway[idx] = sway;
    this.phase[idx] = this.rng() * Math.PI * 2;
  }

  update(dt: number, time: number): void {
    const pos = this.posAttr.array as Float32Array;
    const col = this.colAttr.array as Float32Array;
    const mote = this.moteAttr.array as Float32Array;
    let count = 0;
    for (let i = 0; i < this.capacity; i++) {
      if (!this.active[i]) continue;
      const left = this.life[i] - dt;
      if (left <= 0) {
        this.active[i] = 0;
        continue;
      }
      this.life[i] = left;
      const dr = this.drag[i] > 0 ? Math.exp(-this.drag[i] * dt) : 1;
      this.vx[i] *= dr;
      this.vz[i] *= dr;
      this.vy[i] = this.vy[i] * dr + this.grav[i] * dt;
      const sw = this.sway[i];
      const px = this.px[i] + (this.vx[i] + (sw !== 0 ? Math.sin(time * 2.1 + this.phase[i]) * sw : 0)) * dt;
      const py = this.py[i] + this.vy[i] * dt;
      const pz = this.pz[i] + (this.vz[i] + (sw !== 0 ? Math.cos(time * 1.7 + this.phase[i] * 1.3) * sw : 0)) * dt;
      this.px[i] = px;
      this.py[i] = py;
      this.pz[i] = pz;
      const t = 1 - left / this.maxLife[i];
      const fadeIn = Math.min(1, t / 0.14);
      const fadeOut = t > 0.62 ? Math.max(0, 1 - (t - 0.62) / 0.38) : 1;
      const alpha = fadeIn * fadeOut;
      const o3 = count * 3;
      const o2 = count * 2;
      pos[o3] = px;
      pos[o3 + 1] = py;
      pos[o3 + 2] = pz;
      col[o3] = this.cr[i];
      col[o3 + 1] = this.cg[i];
      col[o3 + 2] = this.cb[i];
      const grow = 0.75 + 0.45 * t;
      mote[o2] = this.size[i] * grow;
      mote[o2 + 1] = alpha;
      count++;
    }
    this.activeCount = count;
    this.geo.instanceCount = count;
    this.mesh.visible = count > 0;
    if (count > 0) {
      this.posAttr.needsUpdate = true;
      this.colAttr.needsUpdate = true;
      this.moteAttr.needsUpdate = true;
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
