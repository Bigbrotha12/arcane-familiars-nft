import * as THREE from 'three';
import { mulberry32 } from '../game/util.ts';
import { TAU, clamp, disposeRoot, smoothstep, type ViewDeps } from './common.ts';
import { MoteField } from './particles.ts';

export interface CrystalStair {
  open(x: number, z: number): void;
  update(dt: number): void;
  hide(): void;
  dispose(): void;
}

const OPEN_DURATION = 1.6;
const PIT_SPAN = 4.4;
const PIT_GRID = 13;

const PIT_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const PIT_FRAG = /* glsl */ `
precision highp float;
uniform float uTime;
uniform float uPart;
uniform float uGlow;
varying vec2 vUv;
float h21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
void main() {
  vec2 p = (vUv - 0.5) * 2.0;
  vec2 w = p * 2.2;
  float r = length(w);
  float ang = atan(p.y, p.x);
  float open = smoothstep(0.08, 0.55, uPart);
  float ease = 1.0 - pow(1.0 - open, 3.0);
  float edgeBase = 1.48 * ease;
  float jag = 1.0 + 0.08 * sin(ang * 7.0 + 0.4) + 0.05 * sin(ang * 13.0 - 1.1) + 0.03 * sin(ang * 19.0 + 2.0);
  float edge = edgeBase * jag;
  float ramp = smoothstep(0.03, 0.26, uPart);
  float inside = 1.0 - smoothstep(edge - 0.035, edge + 0.045, r);
  float rimGlow = exp(-pow(abs((r - edge) * 15.0), 2.0)) * step(0.01, edgeBase);
  // Radiating cracks that spread as the ground parts.
  float cAng = ang / 6.28318 * 22.0;
  float idx = floor(cAng);
  float ca = fract(cAng) - 0.5;
  float seed = h21(vec2(idx, 3.0));
  float crackOn = step(0.32, seed);
  float spread = smoothstep(0.0, 0.9, uPart);
  float crackR = edge + 0.08 + (0.3 + 0.4 * seed) * spread;
  float wdt = 0.014 + 0.012 * seed;
  float crackLine = 1.0 - smoothstep(wdt, wdt * 2.6, abs(ca) * max(r, 0.35) * 0.42);
  float crack = crackOn * crackLine * smoothstep(edge - 0.03, edge + 0.06, r) * (1.0 - smoothstep(crackR * 0.72, crackR, r));
  vec3 teal = vec3(0.07, 0.82, 0.78);
  vec3 ice = vec3(0.66, 1.0, 0.96);
  vec3 gold = vec3(1.0, 0.76, 0.34);
  vec3 dark = vec3(0.012, 0.02, 0.075);
  float depth = clamp(r / max(edge, 0.01), 0.0, 1.0);
  // The pit interior: deep indigo swallowing a teal light from below.
  vec3 pit = mix(vec3(0.006, 0.018, 0.06), teal * 0.28, smoothstep(0.95, 0.12, depth) * (0.5 + 0.25 * uGlow));
  pit += teal * exp(-r * r * 0.75) * (0.26 + 0.3 * uGlow);
  pit += ice * exp(-r * r * 3.2) * (0.1 + 0.26 * uGlow);
  float caustic = smoothstep(0.35, 0.95, 0.5 + 0.5 * sin(w.x * 6.5 + uTime * 1.2) * sin(w.y * 6.0 - uTime * 0.95));
  pit += teal * caustic * (1.0 - smoothstep(0.2, 1.0, depth)) * 0.16;
  vec3 rimCol = mix(ice, teal, 0.32) * rimGlow * (1.15 + 0.35 * sin(uTime * 2.0));
  vec3 spillCol = teal * exp(-pow(abs((r - edge) * 2.7), 2.0)) * step(edge, r) * 0.85 * ease;
  vec3 crackCol = mix(gold, ice, 0.35) * crack * 1.75 * ramp * (0.72 + 0.28 * sin(uTime * 2.1 + idx));
  vec3 col;
  float alpha;
  if (r < edge) {
    col = mix(pit, rimCol, rimGlow * 0.75);
    alpha = max(inside, rimGlow * 0.85);
  } else {
    col = rimCol * 0.8 + spillCol + crackCol;
    alpha = max(rimGlow * 0.85, max(crack * ramp * 0.88, length(spillCol) * 0.7));
  }
  float lip = (1.0 - smoothstep(0.035, 0.085, abs(r - edge - 0.055))) * smoothstep(0.02, 0.15, edgeBase);
  col = mix(col, dark, lip * 0.75);
  alpha = max(alpha, lip * 0.8);
  if (alpha < 0.012) discard;
  gl_FragColor = vec4(col, alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

const STEP_VERT = /* glsl */ `
attribute float aOrder;
uniform float uPart;
varying vec3 vNormal;
varying vec3 vWorld;
varying float vAlpha;
varying float vOrder;
void main() {
  float rev = clamp((uPart - 0.5 - aOrder * 0.34) / 0.14, 0.0, 1.0);
  float e = rev * rev * (3.0 - 2.0 * rev);
  vec3 p = position;
  p.y -= (1.0 - e) * 0.62;
  vec4 wp = modelMatrix * vec4(p, 1.0);
  vWorld = wp.xyz;
  vNormal = normalize(mat3(modelMatrix) * normal);
  vAlpha = smoothstep(0.0, 0.12, rev);
  vOrder = aOrder;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const STEP_FRAG = /* glsl */ `
precision highp float;
uniform float uTime;
uniform float uGlow;
varying vec3 vNormal;
varying vec3 vWorld;
varying float vAlpha;
varying float vOrder;
void main() {
  if (vAlpha <= 0.01) discard;
  vec3 N = normalize(vNormal);
  vec3 V = normalize(cameraPosition - vWorld);
  vec3 L = normalize(vec3(-0.35, 0.86, 0.38));
  float ndl = max(dot(N, L), 0.0);
  float fres = pow(max(0.0, 1.0 - max(dot(N, V), 0.0)), 2.1);
  vec3 ice = vec3(0.36, 0.86, 0.86);
  vec3 teal = vec3(0.018, 0.42, 0.48);
  vec3 deep = vec3(0.006, 0.05, 0.14);
  vec3 white = vec3(0.9, 1.0, 0.97);
  float topness = smoothstep(0.45, 0.88, N.y);
  vec3 col = mix(deep, teal, 0.38 + 0.44 * ndl);
  col = mix(col, ice, topness * 0.5 + fres * 0.26);
  col += white * fres * 0.42;
  float vein = smoothstep(0.66, 0.96, 0.5 + 0.5 * sin(vWorld.x * 6.5 + vWorld.z * 5.8 + uTime * 1.15 + vOrder * 9.0));
  col += teal * vein * 0.2;
  col += ice * (uGlow * 0.14 + 0.045 * sin(uTime * 1.8 + vOrder * 6.0));
  col += white * topness * smoothstep(0.82, 0.98, ndl) * 0.16;
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

const RIM_VERT = /* glsl */ `
attribute vec3 color;
attribute vec3 aCenter;
attribute vec3 aPush;
uniform float uPart;
uniform vec3 uOrigin;
varying vec3 vNormal;
varying vec3 vWorld;
varying vec3 vColor;
void main() {
  float e = smoothstep(0.04, 0.46, uPart);
  vec3 center = uOrigin + aCenter - aPush * (1.0 - e);
  vec3 p = position + center;
  vWorld = p;
  vNormal = normalize(normal);
  vColor = color;
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}
`;

const RIM_FRAG = /* glsl */ `
precision highp float;
varying vec3 vNormal;
varying vec3 vWorld;
varying vec3 vColor;
void main() {
  vec3 N = normalize(vNormal);
  vec3 V = normalize(cameraPosition - vWorld);
  vec3 L = normalize(vec3(-0.4, 0.82, 0.42));
  float ndl = max(dot(N, L), 0.0);
  float toon = 0.44 + 0.34 * smoothstep(0.02, 0.22, ndl) + 0.28 * smoothstep(0.4, 0.64, ndl);
  float rim = pow(max(0.0, 1.0 - max(dot(N, V), 0.0)), 2.6);
  vec3 col = vColor * toon;
  col += vColor * rim * 0.28 + vec3(0.45, 0.55, 0.9) * rim * 0.16;
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

const BEAM_VERT = /* glsl */ `
varying vec2 vUv;
varying vec3 vWorld;
void main() {
  vUv = uv;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorld = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const BEAM_FRAG = /* glsl */ `
precision highp float;
uniform float uTime;
uniform float uGlow;
varying vec2 vUv;
varying vec3 vWorld;
void main() {
  float v = vUv.y;
  float fade = smoothstep(0.0, 0.14, v) * (1.0 - smoothstep(0.28, 1.0, v));
  float streak = 0.62 + 0.38 * sin(vUv.x * 28.0 + uTime * 1.35 + sin(v * 7.0 + uTime * 0.8) * 1.6);
  float fine = 0.78 + 0.22 * sin(vUv.x * 47.0 - uTime * 2.1 + v * 9.0);
  vec3 col = mix(vec3(0.1, 0.86, 0.8), vec3(0.74, 1.0, 0.96), fade * 0.7 + 0.2);
  float a = fade * streak * fine * 0.15 * uGlow;
  if (a < 0.004) discard;
  gl_FragColor = vec4(col * (1.12 + 0.3 * fade), a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

interface StepWriter {
  pos: number[];
  nrm: number[];
  order: number[];
}

function pushTri(
  w: StepWriter,
  a: [number, number, number],
  b: [number, number, number],
  c: [number, number, number],
  order: number,
  ref: [number, number, number]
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
  w.pos.push(a[0], a[1], a[2], bb[0], bb[1], bb[2], cc[0], cc[1], cc[2]);
  for (let k = 0; k < 3; k++) {
    w.nrm.push(nx, ny, nz);
    w.order.push(order);
  }
}

function buildStepsGeometry(): THREE.BufferGeometry {
  const w: StepWriter = { pos: [], nrm: [], order: [] };
  const count = 9;
  for (let i = 0; i < count; i++) {
    const order = i / (count - 1);
    const a = 0.35 + i * 0.64;
    const span = 0.5;
    const rOut = 1.36 - order * 0.42;
    const rIn = 0.72 - order * 0.42;
    const yTop = 0.72 - order * 0.56;
    const th = yTop - 0.17;
    const ref: [number, number, number] = [
      Math.cos(a) * ((rIn + rOut) * 0.5),
      (yTop + th) * 0.5,
      Math.sin(a) * ((rIn + rOut) * 0.5),
    ];
    const segs = 3;
    const pt = (r: number, y: number, aa: number): [number, number, number] => [Math.cos(aa) * r, y, Math.sin(aa) * r];
    for (let s = 0; s < segs; s++) {
      const a0 = a - span * 0.5 + (span * s) / segs;
      const a1 = a - span * 0.5 + (span * (s + 1)) / segs;
      const ti0 = pt(rIn, yTop, a0);
      const ti1 = pt(rIn, yTop, a1);
      const to0 = pt(rOut, yTop, a0);
      const to1 = pt(rOut, yTop, a1);
      // Top face.
      pushTri(w, ti0, ti1, to1, order, ref);
      pushTri(w, ti0, to1, to0, order, ref);
      // Outer wall.
      const bo0 = pt(rOut, th, a0);
      const bo1 = pt(rOut, th, a1);
      pushTri(w, to0, to1, bo1, order, ref);
      pushTri(w, to0, bo1, bo0, order, ref);
      // Inner wall.
      const bi0 = pt(rIn, th, a0);
      const bi1 = pt(rIn, th, a1);
      pushTri(w, ti0, ti1, bi1, order, ref);
      pushTri(w, ti0, bi1, bi0, order, ref);
    }
    // End caps.
    const a0 = a - span * 0.5;
    const a1 = a + span * 0.5;
    const e0iT = pt(rIn, yTop, a0);
    const e0oT = pt(rOut, yTop, a0);
    const e0iB = pt(rIn, th, a0);
    const e0oB = pt(rOut, th, a0);
    pushTri(w, e0iT, e0oT, e0oB, order, ref);
    pushTri(w, e0iT, e0oB, e0iB, order, ref);
    const e1iT = pt(rIn, yTop, a1);
    const e1oT = pt(rOut, yTop, a1);
    const e1iB = pt(rIn, th, a1);
    const e1oB = pt(rOut, th, a1);
    pushTri(w, e1iT, e1oT, e1oB, order, ref);
    pushTri(w, e1iT, e1oB, e1iB, order, ref);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(w.pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(w.nrm, 3));
  geo.setAttribute('aOrder', new THREE.Float32BufferAttribute(w.order, 1));
  return geo;
}

interface RimRock {
  cx: number;
  cz: number;
  radius: number;
  height: number;
  finalR: number;
  angle: number;
  color: THREE.Color;
  startVertex: number;
  vertexCount: number;
  dirX: number;
  dirZ: number;
}

function buildRimGeometry(seedBase: number): {
  geo: THREE.BufferGeometry;
  rocks: RimRock[];
  centers: Float32Array;
} {
  const pos: number[] = [];
  const nrm: number[] = [];
  const col: number[] = [];
  const cen: number[] = [];
  const push: number[] = [];
  const rocks: RimRock[] = [];
  const palette = [0x8c87be, 0x7b76b0, 0x9a95ca, 0x746da8, 0x8574a6, 0x6d689c, 0x928dc4, 0x807ab2];
  const ref = new THREE.Color();
  const rockN = 8;
  for (let i = 0; i < rockN; i++) {
    const ang = 0.28 + (i / rockN) * TAU + (seedBase % 7) * 0.03;
    const finalR = 1.72 + 0.14 * Math.sin(i * 2.3);
    const radius = 0.3 + 0.11 * Math.sin(i * 1.7 + 0.4);
    const height = 0.2 + 0.12 * Math.abs(Math.sin(i * 1.1 + 0.7));
    const cx = Math.cos(ang) * finalR;
    const cz = Math.sin(ang) * finalR;
    const dirX = Math.cos(ang);
    const dirZ = Math.sin(ang);
    const pushLen = 0.82 + 0.12 * Math.cos(i * 1.9);
    const baseCol = new THREE.Color(palette[i % palette.length]!);
    const startVertex = pos.length / 3;
    const sides = 6;
    const ring0: [number, number, number][] = [];
    const ring1: [number, number, number][] = [];
    for (let s = 0; s < sides; s++) {
      const a = (s / sides) * TAU + i * 0.7;
      const rj = radius * (0.82 + 0.28 * Math.abs(Math.sin(i * 3.1 + s * 1.9)));
      ring0.push([Math.cos(a) * rj, 0, Math.sin(a) * rj]);
      ring1.push([Math.cos(a + 0.12) * rj * 0.86, height * 0.56, Math.sin(a + 0.12) * rj * 0.86]);
    }
    const tip: [number, number, number] = [
      radius * 0.16 * Math.sin(i * 1.7),
      height,
      radius * 0.14 * Math.cos(i * 1.3),
    ];
    const rockRef: [number, number, number] = [0, height * 0.35, 0];
    const localTri = (
      a: [number, number, number],
      b: [number, number, number],
      c: [number, number, number],
      shade: number
    ): void => {
      const ux = b[0] - a[0];
      const uy = b[1] - a[1];
      const uz = b[2] - a[2];
      const vx = c[0] - a[0];
      const vy = c[1] - a[1];
      const vz = c[2] - a[2];
      let nx = uy * vz - uz * vy;
      let ny = uz * vx - ux * vz;
      let nz = ux * vy - uy * vx;
      const mx = (a[0] + b[0] + c[0]) / 3 - rockRef[0];
      const my = (a[1] + b[1] + c[1]) / 3 - rockRef[1];
      const mz = (a[2] + b[2] + c[2]) / 3 - rockRef[2];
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
      pos.push(a[0], a[1], a[2], bb[0], bb[1], bb[2], cc[0], cc[1], cc[2]);
      for (let k = 0; k < 3; k++) {
        nrm.push(nx, ny, nz);
        ref.copy(baseCol).multiplyScalar(shade);
        col.push(ref.r, ref.g, ref.b);
        cen.push(0, 0, 0);
        push.push(dirX * pushLen, 0, dirZ * pushLen);
      }
    };
    for (let s = 0; s < sides; s++) {
      const s1 = (s + 1) % sides;
      const shade = 0.86 + 0.22 * Math.abs(Math.sin(i * 2.7 + s * 1.3));
      localTri(ring0[s]!, ring0[s1]!, ring1[s1]!, shade);
      localTri(ring0[s]!, ring1[s1]!, ring1[s]!, shade * 0.94);
      localTri(ring1[s]!, ring1[s1]!, tip, shade * 1.04);
    }
    const vertexCount = pos.length / 3 - startVertex;
    rocks.push({
      cx,
      cz,
      radius,
      height,
      finalR,
      angle: ang,
      color: baseCol,
      startVertex,
      vertexCount,
      dirX,
      dirZ,
    });
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  const centers = new Float32Array(cen);
  geo.setAttribute('aCenter', new THREE.BufferAttribute(centers, 3));
  geo.setAttribute('aPush', new THREE.Float32BufferAttribute(push, 3));
  return { geo, rocks, centers };
}

export function createCrystalStair(deps: ViewDeps): CrystalStair {
  const { scene, world, quality } = deps;
  const high = quality === 'high';
  const root = new THREE.Group();
  root.name = 'crystal_stair';
  root.visible = false;
  scene.add(root);
  const rng = mulberry32(0x571a12);

  const uTime = { value: 0 };
  const uPart = { value: 0 };
  const uGlow = { value: 0 };
  const uOrigin = { value: new THREE.Vector3() };

  // --- pit decal ---
  const pitGeo = new THREE.BufferGeometry();
  const pitPositions = new Float32Array(PIT_GRID * PIT_GRID * 3);
  const pitUvs = new Float32Array(PIT_GRID * PIT_GRID * 2);
  const pitIndices: number[] = [];
  for (let row = 0; row < PIT_GRID; row++) {
    for (let col = 0; col < PIT_GRID; col++) {
      const i = row * PIT_GRID + col;
      pitUvs[i * 2] = col / (PIT_GRID - 1);
      pitUvs[i * 2 + 1] = row / (PIT_GRID - 1);
    }
  }
  for (let row = 0; row < PIT_GRID - 1; row++) {
    for (let col = 0; col < PIT_GRID - 1; col++) {
      const a = row * PIT_GRID + col;
      const b = a + 1;
      const c = a + PIT_GRID;
      const d = c + 1;
      pitIndices.push(a, c, b, b, c, d);
    }
  }
  pitGeo.setAttribute('position', new THREE.BufferAttribute(pitPositions, 3));
  pitGeo.setAttribute('uv', new THREE.BufferAttribute(pitUvs, 2));
  pitGeo.setIndex(pitIndices);
  const pitMat = new THREE.ShaderMaterial({
    uniforms: { uTime, uPart, uGlow },
    vertexShader: PIT_VERT,
    fragmentShader: PIT_FRAG,
    transparent: true,
    depthWrite: false,
    depthTest: true,
  });
  const pitMesh = new THREE.Mesh(pitGeo, pitMat);
  pitMesh.frustumCulled = false;
  pitMesh.renderOrder = 2;
  root.add(pitMesh);

  // --- glassy steps ---
  const stepMat = new THREE.ShaderMaterial({
    uniforms: { uTime, uPart, uGlow },
    vertexShader: STEP_VERT,
    fragmentShader: STEP_FRAG,
    transparent: false,
    depthWrite: true,
    depthTest: true,
  });
  const steps = new THREE.Mesh(buildStepsGeometry(), stepMat);
  steps.frustumCulled = false;
  steps.renderOrder = 3;
  root.add(steps);

  // --- rim rocks pushed aside by the opening ground ---
  const rimBuilt = buildRimGeometry(11);
  const rimMat = new THREE.ShaderMaterial({
    uniforms: { uPart, uOrigin },
    vertexShader: RIM_VERT,
    fragmentShader: RIM_FRAG,
  });
  const rim = new THREE.Mesh(rimBuilt.geo, rimMat);
  rim.frustumCulled = false;
  rim.renderOrder = 1;
  root.add(rim);

  // --- light column ---
  const beamMat = new THREE.ShaderMaterial({
    uniforms: { uTime, uGlow },
    vertexShader: BEAM_VERT,
    fragmentShader: BEAM_FRAG,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
  });
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(1.28, 0.98, 2.4, 24, 1, true), beamMat);
  beam.frustumCulled = false;
  beam.renderOrder = 4;
  beam.visible = false;
  root.add(beam);

  // --- rising motes ---
  const motes = high ? new MoteField(48, 0x571a13) : null;
  if (motes) root.add(motes.mesh);

  let visible = false;
  let openT = 0;
  let elapsed = 0;
  let disposed = false;
  let groundY = 0;
  let atX = 0;
  let atZ = 0;
  let moteAcc = 0;

  const refreshGround = (x: number, z: number): void => {
    atX = x;
    atZ = z;
    groundY = world.heightAt(x, z);
    uOrigin.value.set(x, groundY, z);
    const span = PIT_SPAN;
    const half = span * 0.5;
    for (let row = 0; row < PIT_GRID; row++) {
      const vz = row / (PIT_GRID - 1);
      const pz = z - half + span * vz;
      for (let col = 0; col < PIT_GRID; col++) {
        const vx = col / (PIT_GRID - 1);
        const px = x - half + span * vx;
        const i = (row * PIT_GRID + col) * 3;
        pitPositions[i] = px;
        pitPositions[i + 1] = world.heightAt(px, pz) + 0.05;
        pitPositions[i + 2] = pz;
      }
    }
    pitGeo.attributes.position!.needsUpdate = true;
    pitGeo.computeBoundingSphere();
    steps.position.set(x, groundY, z);
    beam.position.set(x, groundY + 1.12, z);
    const centers = rimBuilt.centers;
    for (const r of rimBuilt.rocks) {
      const cy = world.heightAt(x + r.cx, z + r.cz) - groundY;
      for (let v = r.startVertex; v < r.startVertex + r.vertexCount; v++) {
        centers[v * 3] = r.cx;
        centers[v * 3 + 1] = cy - 0.02;
        centers[v * 3 + 2] = r.cz;
      }
    }
    rimBuilt.geo.attributes.aCenter!.needsUpdate = true;
  };

  const api: CrystalStair = {
    open(x: number, z: number): void {
      if (disposed) return;
      refreshGround(x, z);
      visible = true;
      openT = 0;
      elapsed = 0;
      moteAcc = 0;
      uPart.value = 0;
      uGlow.value = 0;
      uTime.value = 0;
      root.visible = true;
      beam.visible = false;
      if (motes) motes.clear();
      rimBuilt.geo.attributes.aCenter!.needsUpdate = true;
    },

    update(dt: number): void {
      if (disposed || !visible) return;
      const step = clamp(Number.isFinite(dt) ? dt : 0, 0, 0.1);
      elapsed += step;
      openT = Math.min(OPEN_DURATION, openT + step);
      const part = openT / OPEN_DURATION;
      uTime.value = elapsed;
      uPart.value = part;
      const glow = smoothstep(0.32, 0.86, part);
      uGlow.value = glow;
      beam.visible = part > 0.4 && part < 1.01;
      beamMat.uniforms.uGlow!.value = smoothstep(0.4, 0.9, part) * (0.9 + 0.1 * Math.sin(elapsed * 1.7));
      if (motes) {
        if (part > 0.42) {
          moteAcc += step * 13;
          while (moteAcc >= 1) {
            moteAcc -= 1;
            const a = rng() * TAU;
            const r = Math.sqrt(rng()) * 1.25;
            const tealMix = rng();
            const cr = 0.08 + tealMix * 0.45;
            const cg = 0.82 + tealMix * 0.17;
            const cb = 0.78 + tealMix * 0.16;
            motes.spawn(
              atX + Math.cos(a) * r,
              groundY + 0.12 + rng() * 0.5,
              atZ + Math.sin(a) * r,
              (rng() - 0.5) * 0.18,
              0.45 + rng() * 0.85,
              (rng() - 0.5) * 0.18,
              1.1 + rng() * 1.1,
              0.09 + rng() * 0.09,
              cr,
              cg,
              cb,
              0.05,
              0.25,
              0.35
            );
          }
        }
        motes.update(step, elapsed);
      }
    },

    hide(): void {
      if (disposed) return;
      visible = false;
      root.visible = false;
      beam.visible = false;
      if (motes) motes.clear();
    },

    dispose(): void {
      if (disposed) return;
      disposed = true;
      visible = false;
      disposeRoot(root);
    },
  };
  return api;
}
