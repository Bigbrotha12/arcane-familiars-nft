import * as THREE from 'three';
import { GLSL_NOISE } from './glsl.ts';
import type { RGB } from './colors.ts';
import { PAL, scaleRGB } from './colors.ts';

const VERT = /* glsl */ `
attribute vec3 aColorOuter;
attribute vec3 aColorInner;
attribute vec4 aParam;
attribute vec2 aUv;
varying vec3 vOuter;
varying vec3 vInner;
varying vec4 vParam;
varying vec2 vUv;
void main() {
  vOuter = aColorOuter;
  vInner = aColorInner;
  vParam = aParam;
  vUv = aUv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const FRAG = /* glsl */ `
precision highp float;
uniform float uTime;
uniform vec3 uInk;
varying vec3 vOuter;
varying vec3 vInner;
varying vec4 vParam;
varying vec2 vUv;
${GLSL_NOISE}
void main() {
  float x = abs(vUv.x);
  float kind = vParam.z;
  float age = vParam.y;
  float seed = vParam.x;
  float lifeAlpha = vParam.w;
  vec3 col = uInk;
  float alpha = 1.0;

  if (kind < 0.5) {
    // beam: dashed hard-edged glow
    float pulse = 0.8 + 0.2 * sin(vUv.y * 3.2 - uTime * 10.0 + seed * 6.283);
    float flow = 0.5 + 0.5 * sin(vUv.y * 4.2 - uTime * 12.0 + seed * 11.0);
    vec3 mainCol = vOuter * (1.35 + 0.25 * pulse);
    col = uInk;
    col = mix(col, mainCol, cov(x - 0.82, 0.045));
    col = mix(col, mix(vInner, vOuter, 0.1) * (1.6 + 0.5 * flow), cov(x - 0.2, 0.02));
    alpha = cov(x - 1.0, 0.03);
  } else if (kind < 1.5) {
    // lightning: reveal along length, then crackle and erode
    float reveal = smoothstep(0.0, 0.16, age) * 1.02;
    if (vUv.y > reveal) discard;
    float flick = 0.8 + 0.2 * sin(uTime * 70.0 + seed * 23.0 + vUv.y * 30.0);
    col = uInk;
    col = mix(col, vOuter * (1.05 + 0.15 * flick), cov(x - 0.84, 0.045));
    col = mix(col, vInner * (2.25 + 0.35 * flick), cov(x - 0.22, 0.03));
    float erode = smoothstep(0.45, 1.0, age) * 1.2;
    if (erode > 0.01) {
      float n = fbm(vec2(vUv.y * 14.0 + seed * 9.0, x * 2.0 + seed * 3.0));
      float keep = smoothstep(erode * 1.1 - 0.12, erode * 1.1 + 0.12, n);
      if (keep < 0.5) discard;
    }
    alpha = cov(x - 1.0, 0.03);
  } else {
    // trail: head bright and solid, tail tapered and broken up
    float tail = vUv.y;
    float n = vnoise(vec2(tail * 9.0 - uTime * 5.0, seed * 7.3));
    float erode = smoothstep(0.45, 1.0, tail) * 1.15;
    float keep = smoothstep(erode - 0.08, erode + 0.08, n + 0.25 * (1.0 - tail));
    if (keep < 0.5) discard;
    float pulse = 0.85 + 0.15 * sin(tail * 11.0 - uTime * 14.0 + seed * 8.0);
    col = uInk;
    col = mix(col, vOuter * 1.3 * pulse, cov(x - 0.68, 0.05));
    col = mix(col, vInner * 2.0 * pulse, cov(x - 0.26, 0.03));
    alpha = cov(x - 1.0, 0.03);
  }

  alpha *= lifeAlpha;
  if (alpha < 0.01) discard;
  gl_FragColor = vec4(col, alpha);
}
`;

const K_BEAM = 0;
const K_LIGHTNING = 1;
const K_TRAIL = 2;

interface Stroke {
  pts: Float32Array; // x,y,z per point
  n: number;
  outer: Float32Array; // r,g,b per point
  inner: Float32Array;
  widthMul: number;
  cumulative: Float32Array; // normalized 0..1 along stroke (length n)
}

interface Ribbon {
  active: boolean;
  kind: number;
  age: number;
  life: number;
  seed: number;
  width: number;
  color: RGB;
  innerColor: RGB;
  from: (() => THREE.Vector3) | null;
  to: (() => THREE.Vector3) | null;
  strokes: Stroke[] | null;
  trailPts: number[];
  trailFade: number;
  fade: boolean;
  alpha: number;
}

export interface TrailHandle {
  pushPoint(x: number, y: number, z: number): void;
  end(): void;
}

const MAX_RIBBONS = 48;
const MAX_VERTS = 24000;

function makeStroke(): Stroke {
  return {
    pts: new Float32Array(3 * 64),
    n: 0,
    outer: new Float32Array(3 * 64),
    inner: new Float32Array(3 * 64),
    widthMul: 1,
    cumulative: new Float32Array(64),
  };
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const GOLD_EDGE: RGB = [1.15, 0.18, 0.004];
const CYAN_EDGE: RGB = [0.0, 0.42, 1.25];
const PINK_EDGE: RGB = [1.25, 0.09, 0.34];

/** Bolt edge hue travel: gold -> cyan -> pink. */
function prismEdgeAt(u: number): RGB {
  const f = Math.min(1, Math.max(0, u));
  if (f < 0.5) {
    const t = f * 2;
    return [
      GOLD_EDGE[0] + (CYAN_EDGE[0] - GOLD_EDGE[0]) * t,
      GOLD_EDGE[1] + (CYAN_EDGE[1] - GOLD_EDGE[1]) * t,
      GOLD_EDGE[2] + (CYAN_EDGE[2] - GOLD_EDGE[2]) * t,
    ];
  }
  const t = (f - 0.5) * 2;
  return [
    CYAN_EDGE[0] + (PINK_EDGE[0] - CYAN_EDGE[0]) * t,
    CYAN_EDGE[1] + (PINK_EDGE[1] - CYAN_EDGE[1]) * t,
    CYAN_EDGE[2] + (PINK_EDGE[2] - CYAN_EDGE[2]) * t,
  ];
}

const tmpA = new THREE.Vector3();
const tmpB = new THREE.Vector3();
const tmpDir = new THREE.Vector3();
const tmpView = new THREE.Vector3();
const tmpSide = new THREE.Vector3();
const tmpUp = new THREE.Vector3(0, 1, 0);

export class Ribbons {
  readonly mesh: THREE.Mesh;
  readonly geometry: THREE.BufferGeometry;
  readonly material: THREE.ShaderMaterial;
  private readonly ribbons: Ribbon[] = [];
  private pos: Float32Array;
  private colOuter: Float32Array;
  private colInner: Float32Array;
  private uv: Float32Array;
  private param: Float32Array;
  private cursor = 0;

  constructor(root: THREE.Object3D) {
    this.pos = new Float32Array(MAX_VERTS * 3);
    this.colOuter = new Float32Array(MAX_VERTS * 3);
    this.colInner = new Float32Array(MAX_VERTS * 3);
    this.uv = new Float32Array(MAX_VERTS * 2);
    this.param = new Float32Array(MAX_VERTS * 4);
    const geo = new THREE.BufferGeometry();
    const mk = (arr: Float32Array, size: number) => {
      const attr = new THREE.BufferAttribute(arr, size);
      attr.setUsage(THREE.DynamicDrawUsage);
      return attr;
    };
    geo.setAttribute('position', mk(this.pos, 3));
    geo.setAttribute('aColorOuter', mk(this.colOuter, 3));
    geo.setAttribute('aColorInner', mk(this.colInner, 3));
    geo.setAttribute('aUv', mk(this.uv, 2));
    geo.setAttribute('aParam', mk(this.param, 4));
    geo.setDrawRange(0, 0);
    this.geometry = geo;
    this.material = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: true,
      depthTest: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: {
        uTime: { value: 0 },
        uInk: { value: new THREE.Vector3(PAL.ink[0], PAL.ink[1], PAL.ink[2]) },
      },
    });
    this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 7;
    root.add(this.mesh);

    for (let i = 0; i < MAX_RIBBONS; i++) {
      this.ribbons.push({
        active: false,
        kind: 0,
        age: 0,
        life: 1,
        seed: 0,
        width: 0.1,
        color: PAL.goldLight,
        innerColor: PAL.cream,
        from: null,
        to: null,
        strokes: null,
        trailPts: [],
        trailFade: 0,
        fade: false,
        alpha: 1,
      });
    }
  }

  private acquire(): Ribbon {
    for (let n = 0; n < MAX_RIBBONS; n++) {
      const i = (this.cursor + n) % MAX_RIBBONS;
      const r = this.ribbons[i];
      if (!r.active) {
        this.cursor = (i + 1) % MAX_RIBBONS;
        r.active = true;
        r.strokes = null;
        r.from = null;
        r.to = null;
        r.trailPts.length = 0;
        r.trailFade = 0;
        r.fade = false;
        r.alpha = 1;
        return r;
      }
    }
    const r = this.ribbons[this.cursor];
    this.cursor = (this.cursor + 1) % MAX_RIBBONS;
    r.active = true;
    r.strokes = null;
    r.from = null;
    r.to = null;
    r.trailPts.length = 0;
    return r;
  }

  spawnBeam(from: () => THREE.Vector3, to: () => THREE.Vector3, color: RGB, seconds: number, width = 0.11): void {
    const r = this.acquire();
    r.kind = K_BEAM;
    r.age = 0;
    r.life = Math.max(0.05, seconds);
    r.width = width;
    r.color = color;
    r.innerColor = [1, 1, 1];
    r.from = from;
    r.to = to;
    r.seed = Math.random();
  }

  spawnLightning(
    start: THREE.Vector3,
    end: THREE.Vector3,
    outer: RGB,
    inner: RGB,
    width: number,
    life: number,
    seed: number,
    branches = 2,
    jitter = 0.32
  ): void {
    const r = this.acquire();
    r.kind = K_LIGHTNING;
    r.age = 0;
    r.life = Math.max(0.08, life);
    r.width = width;
    r.color = outer;
    r.innerColor = inner;
    r.seed = (seed % 997) / 997;
    r.fade = false;
    r.alpha = 1;
    const rng = mulberry32((seed * 2654435761) >>> 0);
    const strokes: Stroke[] = [];

    const buildStroke = (
      a: THREE.Vector3,
      b: THREE.Vector3,
      segs: number,
      jit: number,
      wMul: number,
      phase: number
    ): Stroke => {
      const st = makeStroke();
      st.widthMul = wMul;
      const n = segs + 1;
      st.n = n;
      tmpDir.copy(b).sub(a);
      const len = tmpDir.length();
      if (len < 1e-4) {
        tmpDir.set(0, 1, 0);
      } else {
        tmpDir.multiplyScalar(1 / len);
      }
      const p1 = new THREE.Vector3().crossVectors(tmpDir, tmpUp);
      if (p1.lengthSq() < 1e-4) p1.set(1, 0, 0);
      p1.normalize();
      const p2 = new THREE.Vector3().crossVectors(tmpDir, p1).normalize();
      for (let i = 0; i < n; i++) {
        const t = i / n;
        const env = Math.pow(Math.sin(Math.PI * Math.min(1, Math.max(0, t))), 0.7);
        let off1 = (rng() - 0.5) * 2 * jit * env;
        let off2 = (rng() - 0.5) * 2 * jit * env;
        if (i === 0 || i === n - 1) {
          off1 = 0;
          off2 = 0;
        }
        const px = a.x + (b.x - a.x) * t + p1.x * off1 + p2.x * off2;
        const py = a.y + (b.y - a.y) * t + p1.y * off1 + p2.y * off2;
        const pz = a.z + (b.z - a.z) * t + p1.z * off1 + p2.z * off2;
        st.pts[i * 3] = px;
        st.pts[i * 3 + 1] = py;
        st.pts[i * 3 + 2] = pz;
        const c = prismEdgeAt(phase + t * 0.72);
        st.outer[i * 3] = c[0];
        st.outer[i * 3 + 1] = c[1];
        st.outer[i * 3 + 2] = c[2];
        st.inner[i * 3] = inner[0];
        st.inner[i * 3 + 1] = inner[1];
        st.inner[i * 3 + 2] = inner[2];
        st.cumulative[i] = i / (n - 1);
      }
      return st;
    };

    const main = buildStroke(start, end, 14, jitter, 1, 0);
    strokes.push(main);
    for (let b = 0; b < branches; b++) {
      const idx = 3 + Math.floor(rng() * 7);
      const attach = new THREE.Vector3(main.pts[idx * 3], main.pts[idx * 3 + 1], main.pts[idx * 3 + 2]);
      const remaining = tmpA.copy(start).sub(end).length();
      const dir = tmpB.copy(attach).sub(start).normalize();
      const side = new THREE.Vector3().crossVectors(dir, tmpUp);
      if (side.lengthSq() < 1e-4) side.set(1, 0, 0);
      side.normalize();
      const sign = rng() < 0.5 ? -1 : 1;
      const ang = (0.4 + rng() * 0.5) * sign;
      const bd = dir.clone().multiplyScalar(Math.cos(ang)).addScaledVector(side, Math.sin(ang));
      bd.y += 0.18 + rng() * 0.3;
      bd.normalize();
      const blen = remaining * (0.2 + rng() * 0.18);
      const bend = attach.clone().addScaledVector(bd, blen);
      const sub = buildStroke(attach, bend, 8, jitter * 0.72, 0.55, 0.12 + b * 0.16);
      strokes.push(sub);
      if (rng() < 0.7 && blen > 0.5) {
        const j = 2 + Math.floor(rng() * 3);
        const at2 = new THREE.Vector3(sub.pts[j * 3], sub.pts[j * 3 + 1], sub.pts[j * 3 + 2]);
        const side2 = new THREE.Vector3().crossVectors(bd, tmpUp).normalize();
        const bd2 = bd
          .clone()
          .multiplyScalar(0.6)
          .addScaledVector(side2, sign * -0.8)
          .add(new THREE.Vector3(0, 0.2, 0))
          .normalize();
        const end2 = at2.clone().addScaledVector(bd2, blen * 0.45);
        strokes.push(buildStroke(at2, end2, 4, jitter * 0.45, 0.34, 0.25 + b * 0.14));
      }
    }
    r.strokes = strokes;
  }

  spawnTrail(color: RGB, width: number): TrailHandle {
    const r = this.acquire();
    r.kind = K_TRAIL;
    r.age = 0;
    r.life = 1e9;
    r.width = width;
    r.color = color;
    r.innerColor = [1, 1, 1];
    r.seed = Math.random();
    r.trailPts.length = 0;
    r.fade = false;
    r.trailFade = 0;
    const ribbon = r;
    return {
      pushPoint: (x: number, y: number, z: number) => {
        const pts = ribbon.trailPts;
        const n = pts.length;
        const headX = n >= 3 ? x - pts[n - 3] : 0;
        const headY = n >= 3 ? y - pts[n - 2] : 0;
        const headZ = n >= 3 ? z - pts[n - 1] : 0;
        // Only insert when moved a little or first point, keeps spacing even.
        if (n < 3 || headX * headX + headY * headY + headZ * headZ > 0.015) {
          pts.push(x, y, z);
          if (pts.length > 3 * 18) {
            for (let k = 0; k < pts.length - 3; k++) pts[k] = pts[k + 3];
            pts.length -= 3;
          }
        }
      },
      end: () => {
        ribbon.fade = true;
        ribbon.trailFade = 0.16;
        ribbon.life = ribbon.age + 0.16;
      },
    };
  }

  get activeCount(): number {
    let n = 0;
    for (const r of this.ribbons) if (r.active) n++;
    return n;
  }

  update(dt: number, camera: THREE.Camera, time: number): void {
    this.material.uniforms.uTime.value = time;
    for (const r of this.ribbons) {
      if (!r.active) continue;
      r.age += dt;
      if (r.fade) {
        r.alpha = Math.max(0, 1 - r.age / Math.max(1e-4, r.life));
      }
      if (r.age >= r.life) {
        r.active = false;
        r.strokes = null;
        r.trailPts.length = 0;
      }
    }

    const pos = this.pos;
    const co = this.colOuter;
    const ci = this.colInner;
    const uv = this.uv;
    const par = this.param;
    let vc = 0;

    const pushVert = (
      x: number,
      y: number,
      z: number,
      u: number,
      v: number,
      o0: number,
      o1: number,
      o2: number,
      i0: number,
      i1: number,
      i2: number,
      seed: number,
      age01: number,
      kind: number,
      alpha: number
    ) => {
      if (vc >= MAX_VERTS) return;
      const p3 = vc * 3;
      const p2 = vc * 2;
      const p4 = vc * 4;
      pos[p3] = x;
      pos[p3 + 1] = y;
      pos[p3 + 2] = z;
      co[p3] = o0;
      co[p3 + 1] = o1;
      co[p3 + 2] = o2;
      ci[p3] = i0;
      ci[p3 + 1] = i1;
      ci[p3 + 2] = i2;
      uv[p2] = u;
      uv[p2 + 1] = v;
      par[p4] = seed;
      par[p4 + 1] = age01;
      par[p4 + 2] = kind;
      par[p4 + 3] = alpha;
      vc++;
    };

    const camPos = camera.position;

    for (const r of this.ribbons) {
      if (!r.active) continue;
      const age01 = r.fade ? 0.2 : Math.min(1, r.age / r.life);

      if (r.kind === K_BEAM) {
        if (!r.from || !r.to) continue;
        tmpA.copy(r.from());
        tmpB.copy(r.to());
        tmpDir.copy(tmpB).sub(tmpA);
        const len = tmpDir.length();
        if (len < 1e-3) continue;
        tmpDir.multiplyScalar(1 / len);
        tmpView.copy(camPos).sub(tmpA).normalize();
        tmpSide.crossVectors(tmpDir, tmpView);
        if (tmpSide.lengthSq() < 1e-5) tmpSide.set(1, 0, 0);
        tmpSide.normalize().multiplyScalar(r.width);
        const alpha = r.age > r.life - 0.12 ? Math.max(0, (r.life - r.age) / 0.12) : 1;
        const w = tmpSide;
        const o = r.color;
        const inn = r.innerColor;
        const a0x = tmpA.x - w.x,
          a0y = tmpA.y - w.y,
          a0z = tmpA.z - w.z;
        const a1x = tmpA.x + w.x,
          a1y = tmpA.y + w.y,
          a1z = tmpA.z + w.z;
        const b0x = tmpB.x - w.x,
          b0y = tmpB.y - w.y,
          b0z = tmpB.z - w.z;
        const b1x = tmpB.x + w.x,
          b1y = tmpB.y + w.y,
          b1z = tmpB.z + w.z;
        const s = r.seed;
        pushVert(a0x, a0y, a0z, -1, 0, o[0], o[1], o[2], inn[0], inn[1], inn[2], s, age01, 0, alpha);
        pushVert(a1x, a1y, a1z, 1, 0, o[0], o[1], o[2], inn[0], inn[1], inn[2], s, age01, 0, alpha);
        pushVert(b1x, b1y, b1z, 1, len, o[0], o[1], o[2], inn[0], inn[1], inn[2], s, age01, 0, alpha);
        pushVert(a0x, a0y, a0z, -1, 0, o[0], o[1], o[2], inn[0], inn[1], inn[2], s, age01, 0, alpha);
        pushVert(b1x, b1y, b1z, 1, len, o[0], o[1], o[2], inn[0], inn[1], inn[2], s, age01, 0, alpha);
        pushVert(b0x, b0y, b0z, -1, len, o[0], o[1], o[2], inn[0], inn[1], inn[2], s, age01, 0, alpha);
      } else if (r.kind === K_LIGHTNING) {
        if (!r.strokes) continue;
        for (const st of r.strokes) {
          const hw = r.width * st.widthMul;
          for (let i = 0; i < st.n - 1; i++) {
            const i0 = i * 3;
            const i1 = i0 + 3;
            tmpA.set(st.pts[i0], st.pts[i0 + 1], st.pts[i0 + 2]);
            tmpB.set(st.pts[i1], st.pts[i1 + 1], st.pts[i1 + 2]);
            tmpDir.copy(tmpB).sub(tmpA);
            if (tmpDir.lengthSq() < 1e-8) continue;
            tmpDir.normalize();
            tmpView.copy(camPos).sub(tmpA).normalize();
            tmpSide.crossVectors(tmpDir, tmpView);
            if (tmpSide.lengthSq() < 1e-5) tmpSide.set(1, 0, 0);
            tmpSide.normalize();
            const t0 = st.cumulative[i];
            const t1 = st.cumulative[i + 1];
            const w0 = hw * (0.07 + 0.93 * Math.pow(Math.max(0, Math.sin(Math.PI * t0)), 0.55));
            const w1 = hw * (0.07 + 0.93 * Math.pow(Math.max(0, Math.sin(Math.PI * t1)), 0.55));
            const sx = tmpSide.x,
              sy = tmpSide.y,
              sz = tmpSide.z;
            const ax0 = tmpA.x - sx * w0,
              ay0 = tmpA.y - sy * w0,
              az0 = tmpA.z - sz * w0;
            const ax1 = tmpA.x + sx * w0,
              ay1 = tmpA.y + sy * w0,
              az1 = tmpA.z + sz * w0;
            const bx0 = tmpB.x - sx * w1,
              by0 = tmpB.y - sy * w1,
              bz0 = tmpB.z - sz * w1;
            const bx1 = tmpB.x + sx * w1,
              by1 = tmpB.y + sy * w1,
              bz1 = tmpB.z + sz * w1;
            const o00 = st.outer[i0],
              o01 = st.outer[i0 + 1],
              o02 = st.outer[i0 + 2];
            const o10 = st.outer[i1],
              o11 = st.outer[i1 + 1],
              o12 = st.outer[i1 + 2];
            const in00 = st.inner[i0],
              in01 = st.inner[i0 + 1],
              in02 = st.inner[i0 + 2];
            const in10 = st.inner[i1],
              in11 = st.inner[i1 + 1],
              in12 = st.inner[i1 + 2];
            const s = r.seed;
            const al = r.alpha;
            pushVert(ax0, ay0, az0, -1, t0, o00, o01, o02, in00, in01, in02, s, age01, 1, al);
            pushVert(ax1, ay1, az1, 1, t0, o00, o01, o02, in00, in01, in02, s, age01, 1, al);
            pushVert(bx1, by1, bz1, 1, t1, o10, o11, o12, in10, in11, in12, s, age01, 1, al);
            pushVert(ax0, ay0, az0, -1, t0, o00, o01, o02, in00, in01, in02, s, age01, 1, al);
            pushVert(bx1, by1, bz1, 1, t1, o10, o11, o12, in10, in11, in12, s, age01, 1, al);
            pushVert(bx0, by0, bz0, -1, t1, o10, o11, o12, in10, in11, in12, s, age01, 1, al);
          }
        }
      } else {
        // trail ribbon from history (newest at end of array)
        const pts = r.trailPts;
        const count = pts.length / 3;
        if (count < 2) continue;
        const s = r.seed;
        const o = r.color;
        const inn = r.innerColor;
        for (let i = count - 1; i > 0; i--) {
          const tail0 = (count - 1 - i) / (count - 1);
          const tail1 = (count - i) / (count - 1);
          const ia = i * 3;
          const ib = (i - 1) * 3;
          tmpA.set(pts[ia], pts[ia + 1], pts[ia + 2]);
          tmpB.set(pts[ib], pts[ib + 1], pts[ib + 2]);
          tmpDir.copy(tmpB).sub(tmpA);
          if (tmpDir.lengthSq() < 1e-8) continue;
          tmpDir.normalize();
          tmpView.copy(camPos).sub(tmpA).normalize();
          tmpSide.crossVectors(tmpDir, tmpView);
          if (tmpSide.lengthSq() < 1e-5) tmpSide.set(1, 0, 0);
          tmpSide.normalize();
          const w0 = (r.width * Math.pow(1 - tail0, 0.75) + 0.02) * 0.5;
          const w1 = (r.width * Math.pow(1 - tail1, 0.75) + 0.02) * 0.5;
          const sx = tmpSide.x,
            sy = tmpSide.y,
            sz = tmpSide.z;
          const ax0 = tmpA.x - sx * w0,
            ay0 = tmpA.y - sy * w0,
            az0 = tmpA.z - sz * w0;
          const ax1 = tmpA.x + sx * w0,
            ay1 = tmpA.y + sy * w0,
            az1 = tmpA.z + sz * w0;
          const bx0 = tmpB.x - sx * w1,
            by0 = tmpB.y - sy * w1,
            bz0 = tmpB.z - sz * w1;
          const bx1 = tmpB.x + sx * w1,
            by1 = tmpB.y + sy * w1,
            bz1 = tmpB.z + sz * w1;
          pushVert(ax0, ay0, az0, -1, tail0, o[0], o[1], o[2], inn[0], inn[1], inn[2], s, age01, 2, r.alpha);
          pushVert(ax1, ay1, az1, 1, tail0, o[0], o[1], o[2], inn[0], inn[1], inn[2], s, age01, 2, r.alpha);
          pushVert(bx1, by1, bz1, 1, tail1, o[0], o[1], o[2], inn[0], inn[1], inn[2], s, age01, 2, r.alpha);
          pushVert(ax0, ay0, az0, -1, tail0, o[0], o[1], o[2], inn[0], inn[1], inn[2], s, age01, 2, r.alpha);
          pushVert(bx1, by1, bz1, 1, tail1, o[0], o[1], o[2], inn[0], inn[1], inn[2], s, age01, 2, r.alpha);
          pushVert(bx0, by0, bz0, -1, tail1, o[0], o[1], o[2], inn[0], inn[1], inn[2], s, age01, 2, r.alpha);
        }
      }
    }

    const geo = this.geometry;
    geo.setDrawRange(0, vc);
    this.mesh.visible = vc > 0;
    if (vc > 0) {
      const mark = (name: string, arr: Float32Array, size: number) => {
        const attr = geo.getAttribute(name) as THREE.BufferAttribute;
        attr.clearUpdateRanges();
        attr.addUpdateRange(0, vc * size);
        attr.needsUpdate = true;
        void arr;
      };
      mark('position', pos, 3);
      mark('aColorOuter', co, 3);
      mark('aColorInner', ci, 3);
      mark('aUv', uv, 2);
      mark('aParam', par, 4);
    }
  }

  clear(): void {
    for (const r of this.ribbons) {
      r.active = false;
      r.strokes = null;
      r.trailPts.length = 0;
    }
    this.geometry.setDrawRange(0, 0);
    this.mesh.visible = false;
  }

  dispose(): void {
    this.clear();
    this.geometry.dispose();
    this.material.dispose();
  }
}

export { scaleRGB };
