import * as THREE from 'three';
import { NOISE_TEXTURE_UNIFORM, valueNoiseGLSL } from '../world/noiseTexture.ts';

/**
 * Pools for the Moonlit Forest and its kits. All of them are filled anew every frame:
 * `begin()`, any number of `add…()`, `end()`. What does not fit is left out.
 */

const TAU = Math.PI * 2;
export const NOISE = valueNoiseGLSL('fxNoise', 'fxFbm');

export const OUTPUT = /* glsl */ `
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
`;

export const HASH = /* glsl */ `
float cellHash(ivec2 c) {
  uvec2 q = uvec2(c) * uvec2(1597334677u, 3812015801u);
  uint n = (q.x ^ q.y) * 1597334677u;
  n ^= n >> 15;
  n *= 2246822519u;
  n ^= n >> 13;
  return float(n >> 8) / 16777216.0;
}
`;

export function flatQuad(): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 1, 1, 0, 1, 1, 0, -1, -1, 0, -1], 3));
  geo.setIndex([0, 1, 2, 0, 2, 3]);
  return geo;
}

export function uprightQuad(): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
  geo.setIndex([0, 1, 2, 0, 2, 3]);
  return geo;
}

type Uniforms = Record<string, THREE.IUniform>;

/** One instanced draw whose instances are vec4s written from scratch every frame. */
export class FramePool {
  readonly mesh: THREE.Mesh;
  protected readonly data: Float32Array[] = [];
  protected readonly capacity: number;
  protected count = 0;
  private readonly geo = new THREE.InstancedBufferGeometry();
  private readonly attrs: THREE.InstancedBufferAttribute[] = [];

  constructor(
    base: THREE.BufferGeometry,
    material: THREE.ShaderMaterial,
    vec4s: number,
    capacity: number,
    order: number
  ) {
    this.capacity = capacity;
    if (base.index) this.geo.setIndex(base.index.clone());
    for (const name of Object.keys(base.attributes)) this.geo.setAttribute(name, base.attributes[name]!.clone());
    base.dispose();
    for (let i = 0; i < vec4s; i++) {
      const attr = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4);
      attr.setUsage(THREE.DynamicDrawUsage);
      this.geo.setAttribute(`i${i}`, attr);
      this.attrs.push(attr);
      this.data.push(attr.array as Float32Array);
    }
    this.geo.instanceCount = 0;
    this.mesh = new THREE.Mesh(this.geo, material);
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.renderOrder = order;
    this.mesh.visible = false;
  }

  get active(): number {
    return this.count;
  }

  begin(): void {
    this.count = 0;
  }

  protected set(slot: number, a: number, b: number, c: number, d: number): void {
    const arr = this.data[slot]!;
    const o = this.count * 4;
    arr[o] = a;
    arr[o + 1] = b;
    arr[o + 2] = c;
    arr[o + 3] = d;
  }

  end(): void {
    this.geo.instanceCount = this.count;
    this.mesh.visible = this.count > 0;
    if (this.count === 0) return;
    for (let i = 0; i < this.attrs.length; i++) {
      const attr = this.attrs[i]!;
      attr.clearUpdateRanges();
      attr.addUpdateRange(0, this.count * 4);
      attr.needsUpdate = true;
    }
  }

  clear(): void {
    this.count = 0;
    this.end();
  }

  dispose(): void {
    this.clear();
    this.geo.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}

// ---------------------------------------------------------------- shade

const SHADE_VERT = /* glsl */ `
attribute vec4 i0;
attribute vec4 i1;
attribute vec4 i2;
attribute vec4 i3;
varying vec2 vP;
varying vec2 vWorld;
varying float vR;
varying vec4 vA;
varying vec4 vB;
varying vec4 vC;
void main() {
  vP = position.xz * 1.32;
  vR = i0.w;
  vA = i1;
  vB = i2;
  vC = i3;
  vec3 wp = vec3(i0.x + vP.x * i0.w, i0.y, i0.z + vP.y * i0.w);
  vWorld = wp.xz;
  gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
}
`;

const SHADE_FRAG = /* glsl */ `
precision highp float;
uniform float uTime;
varying vec2 vP;
varying vec2 vWorld;
varying float vR;
varying vec4 vA; // open, left, alpha, rest
varying vec4 vB; // inside, ripple 0..1, seed, glint
varying vec4 vC; // hero x, z in radii, charge, -
${NOISE}
/** How far in the folding leaves of one layer have come: below it the ground is still bare. */
float leafEdge(float ang, float n, float turn, float reach) {
  float c = abs(fract(ang / 6.28318 * n + turn) - 0.5) * 2.0;
  return reach - 0.5 * (1.0 - c) * (1.0 - c * 0.45);
}
void main() {
  float r = length(vP);
  if (r > 1.32) discard;
  float ang = atan(vP.x, -vP.y);
  float open = vA.x;
  float rest = vA.w;
  float m = (r - 1.0) * vR;

  vec2 q = vWorld * 0.62 + vB.z * 7.0;
  float turn = uTime * 0.09 + r * 0.9;
  vec2 sp = mat2(cos(turn), -sin(turn), sin(turn), cos(turn)) * vP;
  float swirl = fxFbm(sp * 2.1 + vec2(vB.z * 13.0, uTime * 0.05));
  float band = smoothstep(0.46, 0.62, fxFbm(sp * 1.5 + swirl * 1.7 + vB.z * 5.0));
  float edgeN = fxNoise(vP / max(r, 0.01) * 2.6 + vec2(uTime * 0.35, vB.z * 9.0)) * 0.5 + fxNoise(q * 3.0 - uTime * 0.22) * 0.5;

  float reach = mix(1.55, -0.12, open);
  float e1 = leafEdge(ang, 9.0, open * 0.45, reach);
  float e2 = leafEdge(ang, 7.0, -open * 0.35 + 0.3, reach + 0.12);
  float folding = 1.0 - smoothstep(0.86, 1.0, open);
  float layer1 = smoothstep(-0.012, 0.012, r - e1);
  float layer2 = smoothstep(-0.012, 0.012, r - e2);
  float cover = max(layer1 * 0.82, layer2);
  float leafLine = max(1.0 - smoothstep(0.0, 0.05, abs(r - e1)), (1.0 - smoothstep(0.0, 0.05, abs(r - e2))) * 0.6) * folding;

  float body = 1.0 - smoothstep(0.9 + edgeN * 0.06, 1.0, r);
  float mist = (1.0 - smoothstep(0.96, 1.08 + edgeN * 0.24, r)) * edgeN;
  float alpha = max(body * 0.9, mist * 0.5) * cover;
  vec3 deep = vec3(0.007, 0.006, 0.04);
  vec3 high = vec3(0.03, 0.026, 0.15);
  vec3 col = mix(deep, high, band * (0.35 + 0.65 * smoothstep(0.12, 0.8, r)));
  col += vec3(0.012, 0.015, 0.07) * smoothstep(0.62, 1.0, r);
  col = mix(col, high * 1.3, layer1 * (1.0 - layer2) * folding * 0.6);
  // A breath of mist under whoever hides here, so that the dark shape stands out.
  vec2 hp = (vP - vC.xy) * vR;
  float pool = exp(-dot(hp, hp) * 0.55) * vB.x;
  col += vec3(0.03, 0.036, 0.15) * pool;

  float silver = 0.0;
  float a01 = fract(ang / 6.28318);
  float lit = 1.0 - smoothstep(vA.y - 0.004, vA.y + 0.004, a01);
  if (vA.y > 0.995) lit = 1.0;
  float litSoft = vA.y > 0.995 ? 1.0 : lit * smoothstep(0.0, 0.05, a01) * (1.0 - smoothstep(vA.y - 0.05, vA.y, a01));
  float w = 0.034 + 0.012 * vB.x + 0.05 * vB.w;
  float aa = fwidth(m) * 0.8;
  float line = 1.0 - smoothstep(w - aa, w + aa, abs(m));
  float glow = exp(-abs(m) * 9.0) * 0.5;
  float shown = smoothstep(0.1, 0.5, open);
  float bead = 0.0;
  if (vA.y < 0.995 && vA.y > 0.003) {
    float ba = vA.y * 6.28318;
    vec2 bp = vec2(sin(ba), -cos(ba));
    bead = 1.0 - smoothstep(0.05, 0.12, length(vP - bp) * vR);
  }
  float dry = 1.0 - smoothstep(0.25, 0.55, abs(fract(a01 * 42.0) - 0.5) * 2.0 - fxNoise(vWorld * 3.0) * 0.5);
  silver = (line * mix(0.24, 1.0, lit) + glow * litSoft * (1.0 + vB.w * 1.6)) * shown;
  float rests = line * mix(0.3 * dry, 0.55, lit) + glow * litSoft * 0.18;
  silver = mix(silver, rests, rest) + bead * shown;
  silver += leafLine * 0.5 * (1.0 - smoothstep(0.98, 1.03, r));
  if (vB.y > 0.0 && vB.y < 1.0) {
    float rr = 1.0 - vB.y;
    silver += (1.0 - smoothstep(0.0, 0.07, abs(r - rr))) * (1.0 - vB.y) * 0.8;
    silver += (1.0 - smoothstep(0.0, 0.04, abs(r - rr * 0.72))) * (1.0 - vB.y) * 0.45;
  }
  silver = clamp(silver, 0.0, 1.35);
  alpha *= 1.0 - rest * 0.94;

  vec3 moon = vec3(0.74, 0.84, 1.12) * (1.0 + 0.5 * vB.w);
  float sa = min(1.0, silver);
  float outA = sa + alpha * (1.0 - sa);
  if (outA * vA.z < 0.004) discard;
  vec3 outC = (moon * max(1.0, silver) * sa + col * alpha * (1.0 - sa)) / max(outA, 1e-4);
  gl_FragColor = vec4(outC, outA * vA.z);
  ${OUTPUT}
}
`;

/** Patches of shade: lies on the ground below every warning. */
export class ShadeField extends FramePool {
  constructor(capacity: number, time: THREE.IUniform<number>) {
    const material = new THREE.ShaderMaterial({
      uniforms: { uTime: time, uNoiseTex: NOISE_TEXTURE_UNIFORM } as Uniforms,
      vertexShader: SHADE_VERT,
      fragmentShader: SHADE_FRAG,
      transparent: true,
      depthWrite: false,
    });
    super(flatQuad(), material, 4, capacity, 0.6);
    this.mesh.name = 'forest_shade';
  }

  /** `left` is the lit part of the rim, `rest` 1 for a dry ring; ripple runs inwards while it is within 0..1. */
  add(
    x: number,
    y: number,
    z: number,
    radius: number,
    open: number,
    left: number,
    alpha: number,
    rest: number,
    seed: number,
    inside = 0,
    ripple = 0,
    glint = 0,
    heroX = 0,
    heroZ = 0
  ): void {
    if (this.count >= this.capacity || alpha <= 0.004) return;
    this.set(0, x, y, z, radius);
    this.set(1, open, left, alpha, rest);
    this.set(2, inside, ripple, seed, glint);
    this.set(3, (heroX - x) / radius, (heroZ - z) / radius, 0, 0);
    this.count++;
  }
}

// ---------------------------------------------------------------- signs on the ground

export const GROUND = {
  /** Ring of moonlight with turning runes; `p` is how near the briars are. */
  gaze: 0,
  dust: 1,
  ink: 2,
  beam: 3,
  howl: 4,
  /** Soft round light. */
  light: 5,
} as const;

const GROUND_VERT = /* glsl */ `
attribute vec4 i0;
attribute vec4 i1;
attribute vec4 i2;
varying vec2 vP;
varying vec2 vWorld;
varying float vR;
varying vec4 vA;
varying vec4 vCol;
void main() {
  vP = position.xz * 1.2;
  vR = i0.w;
  vA = i1;
  vCol = i2;
  vec3 wp = vec3(i0.x + vP.x * i0.w, i0.y, i0.z + vP.y * i0.w);
  vWorld = wp.xz;
  gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
}
`;

const GROUND_FRAG = /* glsl */ `
precision highp float;
uniform float uTime;
varying vec2 vP;
varying vec2 vWorld;
varying float vR;
varying vec4 vA; // mode, alpha, p, seed
varying vec4 vCol;
${NOISE}
${HASH}
float seg(vec2 p, vec2 a, vec2 b) {
  vec2 pa = p - a;
  vec2 ba = b - a;
  return length(pa - ba * clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0));
}
/** A small sign made of three strokes, different in every cell. */
float rune(vec2 p, int id) {
  float h1 = cellHash(ivec2(id, 3));
  float h2 = cellHash(ivec2(id, 11));
  float h3 = cellHash(ivec2(id, 23));
  float d = seg(p, vec2(0.0, -0.8), vec2(0.0, 0.8));
  vec2 a = vec2(0.0, h1 * 1.4 - 0.7);
  d = min(d, seg(p, a, vec2(h2 > 0.5 ? 0.55 : -0.55, a.y + 0.5)));
  d = min(d, h3 > 0.5 ? abs(length(p - vec2(0.0, 0.35)) - 0.3) : seg(p, vec2(-0.45, -0.35), vec2(0.45, -0.1)));
  return d;
}
void main() {
  float r = length(vP);
  if (r > 1.2) discard;
  float mode = vA.x;
  float m = (r - 1.0) * vR;
  float aa = fwidth(m) * 0.8;
  float ang = atan(vP.y, vP.x);
  vec3 col = vCol.rgb;
  float a = 0.0;
  if (mode < 0.5) {
    float lock = vA.z;
    float line = 1.0 - smoothstep(0.05 - aa, 0.05 + aa, abs(m));
    float line2 = 1.0 - smoothstep(0.018 - aa, 0.018 + aa, abs(m + 0.52));
    float glow = exp(-abs(m) * 5.0) * 0.4;
    float turn = ang + uTime * mix(0.35, 0.0, lock);
    float cells = 14.0;
    float ca = turn / 6.28318 * cells;
    int id = int(mod(floor(ca), cells));
    vec2 rp = vec2((fract(ca) - 0.5) * 6.28318 / cells * r * vR, m + 0.28) / 0.2;
    float ru = 1.0 - smoothstep(0.12, 0.24, rune(rp, id + int(vA.w * 40.0)));
    float inner = (1.0 - smoothstep(0.0, 1.0, r)) * 0.16 + 0.13;
    float fill = r < 1.0 ? inner * (0.82 + 0.36 * fxFbm(vWorld * 0.9 + uTime * 0.12)) : 0.0;
    a = max(max(line, line2 * 0.7), max(glow, max(ru * 0.95 * (1.0 - lock * 0.5), fill)));
    col *= 0.8 + 0.7 * max(line, ru);
  } else if (mode < 1.5) {
    float rag = fxFbm(vWorld * 1.6 + vA.w * 9.0);
    float body = 1.0 - smoothstep(0.62 + rag * 0.34, 1.0, r);
    vec2 g = vWorld * 3.6;
    ivec2 c = ivec2(floor(g));
    float h = cellHash(c);
    vec2 off = (vec2(cellHash(c + 31), cellHash(c + 67)) - 0.5) * 0.6;
    float tw = max(0.0, sin(uTime * (1.4 + h * 2.6) + h * 40.0));
    vec2 gp = abs(fract(g) - 0.5 - off);
    float star = max(1.0 - smoothstep(0.03, 0.13, gp.x + gp.y), (1.0 - smoothstep(0.0, 0.32, gp.x * 6.0 + gp.y)) + (1.0 - smoothstep(0.0, 0.32, gp.x + gp.y * 6.0)));
    star *= step(0.35, h) * tw * tw;
    float drift = smoothstep(0.42, 0.66, fxFbm(vWorld * 2.3 + rag));
    a = body * (0.36 + 0.26 * drift) + min(1.0, star) * body * 0.95;
    col = mix(col * (0.72 + 0.3 * drift), vec3(1.25, 1.3, 1.5), min(1.0, star));
  } else if (mode < 2.5) {
    float n = fxFbm(vec2(cos(ang), sin(ang)) * 1.6 + vec2(uTime * 0.5, vA.w * 9.0));
    float edge = 0.66 + n * 0.3;
    float body = 1.0 - smoothstep(edge - 0.05, edge + 0.03, r);
    float phase = fract(uTime * 0.75 + vA.w);
    float rip = (1.0 - smoothstep(0.0, 0.05, abs(r - 0.5 - phase * 0.65))) * (1.0 - phase) * 0.55;
    float gleam = smoothstep(0.55, 0.7, fxFbm(vWorld * 2.4 - uTime * 0.4)) * body * 0.4;
    a = max(body * 0.94, rip);
    col = mix(vec3(0.42, 0.45, 0.95), vec3(0.012, 0.01, 0.05) + vec3(0.06, 0.05, 0.22) * gleam, body);
  } else if (mode < 3.5) {
    float line = 1.0 - smoothstep(0.045 - aa, 0.045 + aa, abs(m));
    float fill = r < 1.0 ? 0.32 + 0.3 * (1.0 - r) + 0.18 * smoothstep(0.45, 0.7, fxFbm(vWorld * 2.6 + uTime * 0.6)) : 0.0;
    float ray = pow(abs(cos(ang * 4.0 + uTime * 0.7)), 18.0) * smoothstep(0.35, 0.95, r) * step(r, 1.0) * 0.4;
    a = max(line * 0.95, fill + ray) + exp(-max(m, 0.0) * 7.0) * step(0.0, m) * 0.3;
    col *= 0.9 + 0.6 * line;
  } else if (mode < 4.5) {
    float R = max(vA.z, 0.02);
    float mm = (r - R) * vR;
    float wob = 0.05 * sin(ang * 12.0 + uTime * 9.0);
    a = (1.0 - smoothstep(0.08, 0.13, abs(mm + wob))) + exp(-abs(mm) * 3.2) * 0.4;
    for (int k = 1; k <= 2; k++) {
      float back = mm + 0.42 * float(k) + wob;
      a += (1.0 - smoothstep(0.03, 0.08, abs(back))) * (0.6 / float(k)) * step(0.0, r * vR - 0.4);
    }
    a += smoothstep(-2.4, 0.0, mm) * step(mm, 0.0) * 0.16;
    col *= 1.0 + 0.6 * (1.0 - smoothstep(0.0, 0.1, abs(mm)));
  } else {
    float f = max(0.0, 1.0 - r);
    a = f * f * (3.0 - 2.0 * f);
  }
  a = clamp(a, 0.0, 1.0) * vA.y * vCol.a;
  if (a < 0.004) discard;
  gl_FragColor = vec4(col, a);
  ${OUTPUT}
}
`;

/** Round signs on the ground, drawn over shade and under every warning. */
export class GroundField extends FramePool {
  constructor(capacity: number, time: THREE.IUniform<number>) {
    const material = new THREE.ShaderMaterial({
      uniforms: { uTime: time, uNoiseTex: NOISE_TEXTURE_UNIFORM } as Uniforms,
      vertexShader: GROUND_VERT,
      fragmentShader: GROUND_FRAG,
      transparent: true,
      depthWrite: false,
    });
    super(flatQuad(), material, 3, capacity, 0.8);
    this.mesh.name = 'forest_ground';
  }

  add(
    mode: number,
    x: number,
    y: number,
    z: number,
    radius: number,
    alpha: number,
    p: number,
    seed: number,
    r: number,
    g: number,
    b: number
  ): void {
    if (this.count >= this.capacity || alpha <= 0.004) return;
    this.set(0, x, y, z, radius);
    this.set(1, mode, alpha, p, seed);
    this.set(2, r, g, b, 1);
    this.count++;
  }
}

// ---------------------------------------------------------------- small upright signs

const SIGN_VERT = /* glsl */ `
attribute vec4 i0;
attribute vec4 i1;
attribute vec4 i2;
varying vec2 vP;
varying vec4 vA;
varying vec4 vCol;
void main() {
  vP = position.xy;
  vA = i1;
  vCol = i2;
  vec4 mv = viewMatrix * vec4(i0.xyz, 1.0);
  float c = cos(i1.z);
  float s = sin(i1.z);
  vec2 q = position.xy * i0.w;
  mv.xy += vec2(q.x * c - q.y * s + i2.w, q.x * s + q.y * c);
  // Towards the eye, so that a sign is not cut in half by the head it belongs to.
  mv.xyz *= 1.0 - max(0.35, i0.w * 0.75) / max(1.0, -mv.z);
  gl_Position = projectionMatrix * mv;
}
`;

const EYE_FRAG = /* glsl */ `
precision highp float;
varying vec2 vP;
varying vec4 vA; // open, side, tilt, alpha
varying vec4 vCol;
void main() {
  float open = clamp(vA.x, 0.0, 1.0);
  vec2 p = vec2(vP.x, vP.y) * 2.1;
  float lid = 1.0 - p.x * p.x;
  float top = 0.86 * lid * open;
  float low = 0.66 * lid * open;
  float d = max(p.y - top, -p.y - low);
  float aa = fwidth(d);
  float eye = (1.0 - smoothstep(-aa, aa, d)) * step(0.02, open);
  float pupil = 1.0 - smoothstep(0.12, 0.2, abs(p.x) + max(0.0, abs(p.y) - 0.3) * 0.5);
  float spark = 1.0 - smoothstep(0.1, 0.17, length(p - vec2(-0.3, 0.3)));
  float glow = exp(-dot(vP, vP) * 7.0) * (1.0 - smoothstep(0.75, 1.0, length(vP))) * 0.75 * open;
  float ink = (1.0 - smoothstep(0.1, 0.22, d)) * step(0.02, open);
  vec3 col = mix(vCol.rgb * 0.9, vec3(0.01, 0.01, 0.05), ink * 0.75);
  col = mix(col, vCol.rgb * mix(1.45, 0.95, clamp(p.y * 0.6 + 0.4, 0.0, 1.0)), eye);
  col = mix(col, vec3(0.012, 0.01, 0.05), eye * pupil);
  col = mix(col, vec3(1.7), eye * spark);
  float a = max(max(eye, ink * 0.8), glow) * vA.w;
  if (a < 0.004) discard;
  gl_FragColor = vec4(col, a);
  ${OUTPUT}
}
`;

/** Glowing eyes that open and close, always turned to the camera. */
export class EyeField extends FramePool {
  constructor(capacity: number) {
    const material = new THREE.ShaderMaterial({
      vertexShader: SIGN_VERT,
      fragmentShader: EYE_FRAG,
      transparent: true,
      depthWrite: false,
    });
    super(uprightQuad(), material, 3, capacity, 4.5);
    this.mesh.name = 'forest_eyes';
  }

  /** `shift` moves it sideways on the screen, in metres. */
  add(
    x: number,
    y: number,
    z: number,
    size: number,
    open: number,
    tilt: number,
    shift: number,
    alpha: number,
    r: number,
    g: number,
    b: number
  ): void {
    if (this.count >= this.capacity || alpha <= 0.004 || open <= 0.01) return;
    this.set(0, x, y, z, size);
    this.set(1, open, 0, tilt, alpha);
    this.set(2, r, g, b, shift);
    this.count++;
  }

  addPair(
    x: number,
    y: number,
    z: number,
    size: number,
    open: number,
    gap: number,
    alpha: number,
    r: number,
    g: number,
    b: number
  ): void {
    this.add(x, y, z, size, open, 0.26, -gap, alpha, r, g, b);
    this.add(x, y, z, size, open, -0.26, gap, alpha, r, g, b);
  }
}

export const MARK = { question: 0, alarm: 1, sleep: 2, wisp: 3 } as const;

const MARK_FRAG = /* glsl */ `
precision highp float;
varying vec2 vP;
varying vec4 vA; // kind, clock, tilt, alpha
varying vec4 vCol;
float seg(vec2 p, vec2 a, vec2 b) {
  vec2 pa = p - a;
  vec2 ba = b - a;
  return length(pa - ba * clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0));
}
void main() {
  vec2 p = vP * 1.15;
  float d;
  if (vA.x < 0.5) {
    vec2 q = p - vec2(0.0, 0.36);
    float hook = q.x < 0.0 && q.y < 0.0 ? length(q - vec2(-0.36, 0.0)) : abs(length(q) - 0.36);
    hook = min(hook, seg(p, vec2(0.0, 0.0), vec2(0.0, -0.2)));
    d = min(hook - 0.135, length(p - vec2(0.0, -0.62)) - 0.17);
  } else if (vA.x < 1.5) {
    float w = mix(0.09, 0.2, clamp((p.y + 0.2) / 0.95, 0.0, 1.0));
    float bar = max(abs(p.x) - w, abs(p.y - 0.28) - 0.48) - 0.04;
    d = min(bar, length(p - vec2(0.0, -0.62)) - 0.18);
  } else if (vA.x > 2.5) {
    // A small moonlight with a tail that streams out behind it, along +x.
    float t = clamp((p.x + 0.35) / 1.4, 0.0, 1.0);
    float bend = 0.16 * sin(p.x * 5.0 - vA.y * 9.0) * t;
    float r = 0.36 * (1.0 - t) * (1.0 - t * 0.35);
    float tail = max(abs(p.y - bend) - r, -(p.x + 0.35));
    d = min(length(p + vec2(0.42, 0.0)) - 0.38, max(tail * 0.8, p.x - 1.05));
    float aw = fwidth(d);
    float body = 1.0 - smoothstep(-aw, aw, d);
    vec2 e = vec2(p.x + 0.55, abs(p.y) - 0.13);
    float eye = 1.0 - smoothstep(0.05, 0.08, length(e * vec2(0.6, 1.0)));
    float core = 1.0 - smoothstep(0.0, 0.42, length(p + vec2(0.42, 0.0)));
    vec3 c = mix(vCol.rgb * 0.8, vec3(1.15), core) * (1.0 - 0.35 * t);
    c = mix(c, vec3(0.04, 0.04, 0.16), eye);
    float halo = exp(-max(d, 0.0) * 6.0) * 0.4 * (1.0 - smoothstep(0.8, 1.1, length(vP)));
    float al = max(body * (1.0 - 0.6 * t), halo) * vA.w;
    if (al < 0.01) discard;
    gl_FragColor = vec4(mix(vCol.rgb, c, body), al);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    return;
  } else {
    d = min(seg(p, vec2(-0.42, 0.45), vec2(0.42, 0.45)), seg(p, vec2(0.42, 0.45), vec2(-0.42, -0.45)));
    d = min(d, seg(p, vec2(-0.42, -0.45), vec2(0.42, -0.45))) - 0.14;
  }
  float aa = fwidth(d);
  float fill = 1.0 - smoothstep(-aa, aa, d);
  float ink = 1.0 - smoothstep(0.12 - aa, 0.12 + aa, d);
  vec3 col = mix(vec3(0.014, 0.011, 0.065), vCol.rgb * (1.0 + 0.25 * p.y), fill);
  float a = ink * vA.w;
  if (a < 0.01) discard;
  gl_FragColor = vec4(col, a);
  ${OUTPUT}
}
`;

/** "?", "!" and "z" over a head, and the little lights of the Moonthief. */
export class MarkField extends FramePool {
  constructor(capacity: number) {
    const material = new THREE.ShaderMaterial({
      vertexShader: SIGN_VERT,
      fragmentShader: MARK_FRAG,
      transparent: true,
      depthWrite: false,
      depthTest: false,
    });
    super(uprightQuad(), material, 3, capacity, 9);
    this.mesh.name = 'forest_marks';
  }

  add(
    kind: number,
    x: number,
    y: number,
    z: number,
    size: number,
    tilt: number,
    alpha: number,
    r: number,
    g: number,
    b: number,
    clock = 0
  ): void {
    if (this.count >= this.capacity || alpha <= 0.01) return;
    this.set(0, x, y, z, size);
    this.set(1, kind, clock, tilt, alpha);
    this.set(2, r, g, b, 0);
    this.count++;
  }
}

export const GLOW = { dot: 0, flame: 1, star: 2 } as const;

const GLOW_FRAG = /* glsl */ `
precision highp float;
uniform float uTime;
varying vec2 vP;
varying vec4 vA; // kind, seed, tilt, alpha
varying vec4 vCol;
void main() {
  float r = length(vP);
  if (r > 1.0) discard;
  float edge = 1.0 - smoothstep(0.7, 1.0, r);
  float core;
  float heart = 0.0;
  float glow = exp(-r * r * 6.0) * 0.5;
  if (vA.x < 0.5) {
    core = 1.0 - smoothstep(0.12, 0.2, r);
  } else if (vA.x < 1.5) {
    vec2 q = vP * 1.5 + vec2(0.0, 0.25);
    q.x += 0.13 * sin(q.y * 4.0 - uTime * 11.0 + vA.y * 20.0) * smoothstep(-0.2, 0.9, q.y);
    float w = 0.36 * sqrt(max(0.0, 1.0 - q.y * q.y)) * (q.y > 0.0 ? 1.0 - q.y * 0.85 : 1.0);
    core = (1.0 - smoothstep(w * 0.75, w + 0.03, abs(q.x))) * step(abs(q.y), 1.0);
    float hw = w * 0.5;
    heart = (1.0 - smoothstep(hw * 0.7, hw + 0.03, abs(q.x))) * (1.0 - smoothstep(0.1, 0.4, q.y)) * core;
    core *= 0.62;
  } else {
    vec2 q = abs(vP);
    core = (1.0 - smoothstep(0.0, 0.16, q.x * q.y * 9.0 + max(q.x, q.y) * 0.13)) * (1.0 - smoothstep(0.5, 0.9, r));
  }
  float white = vA.x > 0.5 && vA.x < 1.5 ? 0.0 : 0.22;
  vec3 col = vCol.rgb * glow + mix(vCol.rgb * 1.3, vec3(1.3), white) * core + vec3(0.5, 0.42, 0.16) * heart;
  gl_FragColor = vec4(col * edge * vA.w, 1.0);
  ${OUTPUT}
}
`;

/** Small lights: fireflies, flames, sparkles. */
export class GlowField extends FramePool {
  constructor(capacity: number, time: THREE.IUniform<number>) {
    const material = new THREE.ShaderMaterial({
      uniforms: { uTime: time } as Uniforms,
      vertexShader: SIGN_VERT,
      fragmentShader: GLOW_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    super(uprightQuad(), material, 3, capacity, 5.2);
    this.mesh.name = 'forest_glow';
  }

  add(
    kind: number,
    x: number,
    y: number,
    z: number,
    size: number,
    alpha: number,
    seed: number,
    r: number,
    g: number,
    b: number,
    tilt = 0
  ): void {
    if (this.count >= this.capacity || alpha <= 0.004) return;
    this.set(0, x, y, z, size);
    this.set(1, kind, seed, tilt, alpha);
    this.set(2, r, g, b, 0);
    this.count++;
  }
}

// ---------------------------------------------------------------- light from above

const SHAFT_VERT = /* glsl */ `
attribute vec4 i0;
attribute vec4 i1;
attribute vec4 i2;
varying vec2 vP;
varying vec4 vA;
varying vec3 vCol;
void main() {
  vP = position.xy;
  vA = i1;
  vCol = i2.rgb;
  float up = position.y * 0.5 + 0.5;
  vec3 right = vec3(viewMatrix[0][0], 0.0, viewMatrix[2][0]);
  vec3 wp = i0.xyz + right * position.x * i0.w * mix(1.0, i2.w, up) + vec3(-0.24, 0.95, 0.0) * up * i1.x;
  gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
}
`;

const SHAFT_FRAG = /* glsl */ `
precision highp float;
uniform float uTime;
varying vec2 vP;
varying vec4 vA; // height, alpha, seed, -
varying vec3 vCol;
${NOISE}
void main() {
  float up = vP.y * 0.5 + 0.5;
  float side = 1.0 - vP.x * vP.x;
  float streak = 0.55 + 0.65 * fxNoise(vec2(vP.x * 3.6 + vA.z * 9.0 + uTime * 0.16, vA.z * 5.0));
  float a = side * side * streak * smoothstep(0.0, 0.3, up) * (1.0 - up) * (1.0 - up) * vA.y;
  if (a < 0.003) discard;
  gl_FragColor = vec4(vCol * a, 1.0);
  ${OUTPUT}
}
`;

/** Slanting shafts of moonlight that end on a spot of ground. */
export class ShaftField extends FramePool {
  constructor(capacity: number, time: THREE.IUniform<number>) {
    const material = new THREE.ShaderMaterial({
      uniforms: { uTime: time, uNoiseTex: NOISE_TEXTURE_UNIFORM } as Uniforms,
      vertexShader: SHAFT_VERT,
      fragmentShader: SHAFT_FRAG,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });
    super(uprightQuad(), material, 3, capacity, 4.2);
    this.mesh.name = 'forest_shafts';
  }

  add(
    x: number,
    y: number,
    z: number,
    halfWidth: number,
    height: number,
    alpha: number,
    seed: number,
    r: number,
    g: number,
    b: number,
    topScale = 0.55
  ): void {
    if (this.count >= this.capacity || alpha <= 0.004) return;
    this.set(0, x, y, z, halfWidth);
    this.set(1, height, alpha, seed, 0);
    this.set(2, r, g, b, topScale);
    this.count++;
  }
}

// ---------------------------------------------------------------- briars

/** One thorny stem, one metre tall, curling over at the tip. */
function briarStem(): THREE.BufferGeometry {
  const pos: number[] = [];
  const nrm: number[] = [];
  const at: number[] = [];
  const idx: number[] = [];
  const segs = 7;
  const sides = 5;
  const midX = (t: number): number => 0.3 * Math.sin(t * 2.5) - 0.12 * t;
  const midZ = (t: number): number => 0.16 * Math.sin(t * 4.1 + 0.6) - 0.09;
  const midY = (t: number): number => Math.sin(Math.min(1, t) * 1.75) / Math.sin(1.5);
  for (let s = 0; s <= segs; s++) {
    const t = s / segs;
    const r = 0.085 * (1 - t * 0.9);
    for (let k = 0; k < sides; k++) {
      const a = (k / sides) * TAU;
      pos.push(midX(t) + Math.cos(a) * r, midY(t), midZ(t) + Math.sin(a) * r);
      nrm.push(Math.cos(a), 0.15, Math.sin(a));
      at.push(t, 0);
    }
  }
  for (let s = 0; s < segs; s++) {
    for (let k = 0; k < sides; k++) {
      const a = s * sides + k;
      const b = s * sides + ((k + 1) % sides);
      idx.push(a, a + sides, b, b, a + sides, b + sides);
    }
  }
  for (let i = 0; i < 7; i++) {
    const t = 0.14 + i * 0.115;
    const a = i * 2.4;
    const dx = Math.cos(a);
    const dz = Math.sin(a);
    const x = midX(t);
    const y = midY(t);
    const z = midZ(t);
    const r = 0.085 * (1 - t * 0.9);
    const first = pos.length / 3;
    const len = 0.17 * (1 - t * 0.35);
    pos.push(x + dx * r * 0.6, y + 0.05, z + dz * r * 0.6);
    pos.push(x + dx * r * 0.6 - dz * 0.04, y - 0.045, z + dz * r * 0.6 + dx * 0.04);
    pos.push(x + dx * r * 0.6 + dz * 0.04, y - 0.045, z + dz * r * 0.6 - dx * 0.04);
    pos.push(x + dx * (r + len), y + 0.07, z + dz * (r + len));
    for (let k = 0; k < 4; k++) {
      nrm.push(dx, k === 0 ? 0.8 : 0.1, dz);
      at.push(t, k === 3 ? 1 : 0.25);
    }
    idx.push(first, first + 1, first + 3, first + 1, first + 2, first + 3, first + 2, first, first + 3);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  geo.setAttribute('aStem', new THREE.Float32BufferAttribute(at, 2));
  geo.setIndex(idx);
  return geo;
}

const BRIAR_VERT = /* glsl */ `
attribute vec2 aStem;
attribute vec4 i0;
attribute vec4 i1;
attribute vec4 i2;
varying vec3 vN;
varying vec2 vStem;
varying vec4 vA;
varying vec3 vTint;
varying float vSeed;
void main() {
  float grow = i1.y;
  float wither = i1.z;
  float a = i0.w + (1.0 - grow) * aStem.x * 2.6;
  float c = cos(a);
  float s = sin(a);
  vec3 p = position;
  // Grows out of the ground tip first: what has not come up yet stays below.
  p.y = (p.y - (1.0 - grow) * 1.02) * i1.x * (1.0 - 0.35 * wither);
  p.xz *= i1.x * i1.w * (1.0 - 0.3 * wither * aStem.x);
  p.x += i2.w * max(0.0, p.y) ;
  vec3 wp = vec3(i0.x + p.x * c + p.z * s, i0.y + p.y, i0.z - p.x * s + p.z * c);
  vN = vec3(normal.x * c + normal.z * s, normal.y, -normal.x * s + normal.z * c);
  vStem = aStem;
  vA = i1;
  vTint = i2.rgb;
  vSeed = fract(i0.x * 3.7 + i0.z * 5.3);
  gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
}
`;

const BRIAR_FRAG = /* glsl */ `
precision highp float;
varying vec3 vN;
varying vec2 vStem;
varying vec4 vA;
varying vec3 vTint;
varying float vSeed;
${HASH}
void main() {
  float wither = vA.z;
  if (wither > 0.02) {
    float h = cellHash(ivec2(gl_FragCoord.xy * 0.5));
    if (h < (wither - 0.35) * 1.6) discard;
  }
  vec3 n = normalize(vN);
  float l = dot(n, normalize(vec3(-0.46, 0.74, 0.49)));
  float toon = 0.5 + 0.35 * smoothstep(-0.1, 0.05, l) + 0.35 * smoothstep(0.45, 0.6, l);
  vec3 col = mix(vec3(0.014, 0.036, 0.034), vec3(0.04, 0.15, 0.075), vStem.x) * 1.3;
  col = mix(col, vTint, smoothstep(0.2, 0.9, vStem.y));
  col = mix(col, vec3(0.12, 0.09, 0.1), wither * 0.85);
  gl_FragColor = vec4(col * toon, 1.0);
  ${OUTPUT}
}
`;

/** Thorny stems that shoot up, stand and wither. */
export class BriarField extends FramePool {
  constructor(capacity: number) {
    const material = new THREE.ShaderMaterial({
      vertexShader: BRIAR_VERT,
      fragmentShader: BRIAR_FRAG,
      side: THREE.DoubleSide,
    });
    super(briarStem(), material, 3, capacity, 0);
    this.mesh.name = 'forest_briars';
  }

  /** `grow` 0..1 rises from the ground, `wither` 0..1 crumbles it, `lean` tips it along its own x. */
  add(
    x: number,
    y: number,
    z: number,
    yaw: number,
    height: number,
    grow: number,
    wither: number,
    r = 0.95,
    g = 0.45,
    b = 0.68,
    lean = 0,
    girth = 1
  ): void {
    if (this.count >= this.capacity || grow <= 0.01 || wither >= 1) return;
    this.set(0, x, y, z, yaw);
    this.set(1, height, grow, wither, girth);
    this.set(2, r, g, b, lean);
    this.count++;
  }
}

/** Overshoots a little before it settles. */
export function easeOutBack(t: number): number {
  const u = Math.min(1, Math.max(0, t)) - 1;
  return 1 + 2.2 * u * u * u + 1.2 * u * u;
}

// ---------------------------------------------------------------- moonflowers

function moonflower(): THREE.BufferGeometry {
  const pos: number[] = [];
  const part: number[] = [];
  const tri = (a: number[], b: number[], c: number[], pa: number, pb: number, pc: number): void => {
    pos.push(...a, ...b, ...c);
    part.push(pa, pb, pc);
  };
  tri([-0.02, 0, 0], [0.02, 0, 0], [0, 0.55, 0], 0, 0, 0);
  tri([0, 0, -0.02], [0, 0, 0.02], [0, 0.55, 0], 0, 0, 0);
  for (const s of [-1, 1]) tri([0, 0.04, 0], [s * 0.2, 0.2, 0.05], [s * 0.09, 0.05, 0.09], 0, 0.3, 0);
  const n = 6;
  for (let i = 0; i < n; i++) {
    const at = (r: number, y: number, a: number): number[] => [Math.cos(a) * r, 0.55 + y, Math.sin(a) * r + 0.02];
    const a = (i / n) * TAU;
    const heart = [0, 0.55, 0.02];
    const left = at(0.19, 0.09, a - 0.5);
    const right = at(0.19, 0.09, a + 0.5);
    const tip = at(0.3, 0.13, a);
    tri(heart, left, right, 1, 1.5, 1.5);
    tri(left, tip, right, 1.5, 2, 1.5);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('aPart', new THREE.Float32BufferAttribute(part, 1));
  return geo;
}

const FLOWER_VERT = /* glsl */ `
attribute float aPart;
attribute vec4 i0;
attribute vec4 i1;
uniform float uTime;
varying float vPart;
varying float vOpen;
void main() {
  float open = i1.y;
  vec3 p = position;
  float petal = step(0.95, aPart);
  p.xz *= mix(1.0, mix(0.25, 1.0, open), petal);
  p.y += petal * (1.0 - open) * (aPart - 1.0) * 0.22;
  p *= i1.x;
  p.x += sin(uTime * 1.3 + i0.x * 1.7) * 0.05 * p.y;
  float c = cos(i0.w);
  float s = sin(i0.w);
  vec3 wp = vec3(i0.x + p.x * c + p.z * s, i0.y + p.y, i0.z - p.x * s + p.z * c);
  vPart = aPart;
  vOpen = open;
  gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
}
`;

const FLOWER_FRAG = /* glsl */ `
precision highp float;
varying float vPart;
varying float vOpen;
void main() {
  vec3 leaf = mix(vec3(0.07, 0.2, 0.17), vec3(0.14, 0.38, 0.3), vPart * 3.0);
  vec3 petal = mix(vec3(1.15, 1.0, 0.62), vec3(0.62, 0.74, 1.12), smoothstep(1.05, 1.45, vPart));
  petal = mix(petal, vec3(0.92, 0.97, 1.2), smoothstep(1.6, 2.0, vPart));
  gl_FragColor = vec4(vPart < 0.95 ? leaf : petal * (0.8 + 0.25 * vOpen), 1.0);
  ${OUTPUT}
}
`;

/** Moonflowers that open where the light has passed. */
export class FlowerField extends FramePool {
  constructor(capacity: number, time: THREE.IUniform<number>) {
    const material = new THREE.ShaderMaterial({
      uniforms: { uTime: time } as Uniforms,
      vertexShader: FLOWER_VERT,
      fragmentShader: FLOWER_FRAG,
      side: THREE.DoubleSide,
    });
    super(moonflower(), material, 2, capacity, 0);
    this.mesh.name = 'forest_flowers';
  }

  add(x: number, y: number, z: number, yaw: number, size: number, open: number): void {
    if (this.count >= this.capacity || size <= 0.01) return;
    this.set(0, x, y, z, yaw);
    this.set(1, size, open, 0, 0);
    this.count++;
  }
}

// ---------------------------------------------------------------- the searching light

const CONE_VERT = /* glsl */ `
attribute vec4 i0;
attribute vec4 i1;
attribute vec4 i2;
varying vec2 vCone;
varying vec2 vWorld;
varying vec4 vA;
varying float vVolume;
void main() {
  // One instance lies on the ground, one hangs from the moon down to its far edge.
  float volume = step(0.01, i0.w);
  float half_ = i1.y + (1.0 - volume) * 0.03;
  float a = i1.x + position.x * half_;
  float r = position.z * (i1.z + (1.0 - volume) * 0.3);
  vCone = vec2(position.x * half_, r);
  vA = i1;
  vVolume = volume;
  vec3 ground = vec3(i0.x + sin(a) * r, i0.y, i0.z + cos(a) * r);
  vec3 wp = mix(ground, mix(vec3(i2.x, i0.y + i0.w, i2.y), ground, position.z), volume);
  vWorld = wp.xz;
  gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
}
`;

const CONE_FRAG = /* glsl */ `
precision highp float;
uniform float uTime;
varying vec2 vCone;
varying vec2 vWorld;
varying vec4 vA; // dir, half, range, alpha
varying float vVolume;
${NOISE}
${HASH}
void main() {
  float r = vCone.y;
  float side = (vA.y - abs(vCone.x)) * r;
  float end = vA.z - r;
  vec3 moon = vec3(0.86, 0.93, 1.16);
  if (vVolume > 0.5) {
    float t = r / vA.z;
    float s = 1.0 - abs(vCone.x) / vA.y;
    float a = smoothstep(0.0, 0.3, s) * (1.0 - t) * (0.6 + 0.6 * fxNoise(vec2(vCone.x * 16.0, uTime * 0.25)));
    gl_FragColor = vec4(moon, a * 0.36 * vA.w);
  } else {
    float d = min(side, end);
    float aa = fwidth(d) * 0.8;
    float inside = smoothstep(-aa, aa, d);
    float line = 1.0 - smoothstep(0.055 - aa, 0.055 + aa, abs(d));
    float soft = exp(-max(d, 0.0) * 2.2) * inside;
    float dust = smoothstep(0.42, 0.72, fxFbm(vWorld * 0.55 + vec2(uTime * 0.16, -uTime * 0.11)));
    vec2 g = vWorld * 2.2 + vec2(uTime * 0.35, uTime * 0.2);
    ivec2 c = ivec2(floor(g));
    float h = cellHash(c);
    vec2 q = fract(g) - 0.5 - (vec2(cellHash(c + 13), cellHash(c + 29)) - 0.5) * 0.6;
    float mote = (1.0 - smoothstep(0.02, 0.09, length(q))) * step(0.66, h) * max(0.0, sin(uTime * 1.6 + h * 50.0));
    float a = inside * (0.27 + 0.13 * dust + 0.12 * exp(-r * 0.35)) + soft * 0.2 + mote * inside * 0.7;
    a = max(a, line * 0.95) * smoothstep(0.0, 0.8, r);
    gl_FragColor = vec4(moon * (0.86 + 0.5 * line), clamp(a, 0.0, 1.0) * vA.w);
  }
  if (gl_FragColor.a < 0.004) discard;
  ${OUTPUT}
}
`;

function fan(): THREE.BufferGeometry {
  const pos: number[] = [];
  const idx: number[] = [];
  const n = 28;
  const rings = [0, 0.33, 0.66, 1];
  for (let j = 0; j < rings.length; j++) for (let i = 0; i <= n; i++) pos.push((i / n) * 2 - 1, 0, rings[j]!);
  for (let j = 0; j + 1 < rings.length; j++) {
    for (let i = 0; i < n; i++) {
      const a = j * (n + 1) + i;
      idx.push(a, a + n + 1, a + 1, a + 1, a + n + 1, a + n + 2);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  return geo;
}

/** Cones of moonlight. Their bright edge is exactly the edge of the light that finds the hero. */
export class ConeField extends FramePool {
  constructor(capacity: number, time: THREE.IUniform<number>) {
    const material = new THREE.ShaderMaterial({
      uniforms: { uTime: time, uNoiseTex: NOISE_TEXTURE_UNIFORM } as Uniforms,
      vertexShader: CONE_VERT,
      fragmentShader: CONE_FRAG,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    super(fan(), material, 3, capacity, 0.5);
    this.mesh.name = 'forest_cones';
  }

  /** `apexHeight` 0 lies on the ground; above it the light hangs down from apexX, apexZ. */
  add(
    x: number,
    y: number,
    z: number,
    dir: number,
    half: number,
    range: number,
    alpha: number,
    apexHeight = 0,
    apexX = 0,
    apexZ = 0
  ): void {
    if (this.count >= this.capacity || alpha <= 0.004) return;
    this.set(0, x, y, z, apexHeight);
    this.set(1, dir, half, range, alpha);
    this.set(2, apexX, apexZ, 0, 0);
    this.count++;
  }
}
