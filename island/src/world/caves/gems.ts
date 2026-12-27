import * as THREE from 'three';
import { focusConeGLSL, focusFadeGLSL } from '../toon.ts';
import { CAVES_UNIFORMS, caveFunctions, caveLightUniformDecl, caveBloomUniformDecl } from './uniforms.ts';

export interface GemBuf {
  pos: number[];
  hue: number[];
  h: number[];
  facet: number[];
  epos: number[];
  ehue: number[];
  eh: number[];
}

export function newGemBuf(): GemBuf {
  return { pos: [], hue: [], h: [], facet: [], epos: [], ehue: [], eh: [] };
}

const tmpMat = new THREE.Matrix4();
const tmpQuat = new THREE.Quaternion();
const tmpAxis = new THREE.Vector3();
const tmpV = new THREE.Vector3();
const tmpA = new THREE.Vector3();
const tmpB = new THREE.Vector3();
const tmpC = new THREE.Vector3();
const tmpN = new THREE.Vector3();
const SUN_DIR = new THREE.Vector3(-0.48, 0.62, 0.62).normalize();

function hashf(a: number, b: number): number {
  let h = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function makeTiltMatrix(dirX: number, dirZ: number, tilt: number, rotY: number): THREE.Matrix4 {
  tmpAxis.set(dirZ, 0, -dirX);
  if (tmpAxis.lengthSq() < 1e-6) tmpAxis.set(1, 0, 0);
  tmpAxis.normalize();
  tmpQuat.setFromAxisAngle(tmpAxis, tilt);
  const m = new THREE.Matrix4().makeRotationFromQuaternion(tmpQuat);
  const ry = new THREE.Matrix4().makeRotationY(rotY);
  return m.multiply(ry);
}

/** Facet brightness: strong contrast between facets from sun angle and deterministic variation. */
export function gemFacetShade(nx: number, ny: number, nz: number, seed: number): number {
  const sunAmt = Math.max(0, nx * SUN_DIR.x + ny * SUN_DIR.y + nz * SUN_DIR.z);
  const h = hashf(Math.floor(seed * 13) + 3, Math.floor(seed * 29) + 11);
  const raw = 0.28 + 0.9 * Math.pow(sunAmt, 0.7) + 0.34 * h;
  return Math.min(1.48, Math.max(0.28, raw));
}

export function pushGemTri(
  buf: GemBuf,
  p0: THREE.Vector3,
  p1: THREE.Vector3,
  p2: THREE.Vector3,
  hue: THREE.Color,
  h0: number,
  h1: number,
  h2: number,
  facet: number
): void {
  buf.pos.push(p0.x, p0.y, p0.z, p1.x, p1.y, p1.z, p2.x, p2.y, p2.z);
  for (let k = 0; k < 3; k++) buf.hue.push(hue.r, hue.g, hue.b);
  buf.h.push(h0, h1, h2);
  buf.facet.push(facet, facet, facet);
}

export function pushGemEdgeQuad(
  buf: GemBuf,
  p0: THREE.Vector3,
  p1: THREE.Vector3,
  sideways: THREE.Vector3,
  width: number,
  hue: THREE.Color,
  h0: number,
  h1: number
): void {
  const qa = tmpA.copy(p0).addScaledVector(sideways, width);
  const qb = tmpB.copy(p0).addScaledVector(sideways, -width);
  const qc = tmpC.copy(p1).addScaledVector(sideways, width);
  const qd = tmpV.copy(p1).addScaledVector(sideways, -width);
  const ax = qa.x,
    ay = qa.y,
    az = qa.z;
  const bx = qb.x,
    by = qb.y,
    bz = qb.z;
  const cx = qc.x,
    cy = qc.y,
    cz = qc.z;
  const dx = qd.x,
    dy = qd.y,
    dz = qd.z;
  buf.epos.push(ax, ay, az, bx, by, bz, cx, cy, cz, bx, by, bz, dx, dy, dz, cx, cy, cz);
  for (let k = 0; k < 6; k++) buf.ehue.push(hue.r, hue.g, hue.b);
  buf.eh.push(h0, h0, h1, h0, h1, h1);
}

export function appendGemShard(
  buf: GemBuf,
  x: number,
  y: number,
  z: number,
  radius: number,
  height: number,
  dirX: number,
  dirZ: number,
  tilt: number,
  rotY: number,
  hueHex: number,
  seed: number,
  sides = 6
): void {
  const hue = new THREE.Color(hueHex);
  const mat = makeTiltMatrix(dirX, dirZ, tilt, rotY);
  const origin = new THREE.Vector3(x, y, z);
  const baseR: THREE.Vector3[] = [];
  const shR: THREE.Vector3[] = [];
  const upR: THREE.Vector3[] = [];
  const yBase = 0;
  const ySh = height * (0.58 + 0.07 * hashf(seed, 3));
  const yUp = height * 0.84;
  const tipOff = 0.16 + 0.2 * hashf(seed, 5);
  const tip = new THREE.Vector3(tipOff * Math.cos(seed * 1.7 + 2.1), height, tipOff * Math.sin(seed * 1.7 + 2.1))
    .applyMatrix4(mat)
    .add(origin);
  for (let s = 0; s < sides; s++) {
    const a = (s / sides) * Math.PI * 2 + seed * 0.61;
    const rj = 0.86 + 0.2 * hashf(seed, s);
    const make = (rMul: number, yy: number): THREE.Vector3 =>
      new THREE.Vector3(Math.cos(a) * radius * rMul * rj, yy, Math.sin(a) * radius * rMul * rj)
        .applyMatrix4(mat)
        .add(origin);
    baseR.push(make(0.74, yBase));
    shR.push(make(1.0, ySh));
    upR.push(make(0.54, yUp));
  }
  const ridgeOut = new THREE.Vector3();
  const ridgeSide = new THREE.Vector3();
  const pushFace = (
    p0: THREE.Vector3,
    p1: THREE.Vector3,
    p2: THREE.Vector3,
    h0: number,
    h1: number,
    h2: number,
    seedBias: number,
    tipFace: boolean
  ): void => {
    tmpA.subVectors(p1, p0);
    tmpB.subVectors(p2, p0);
    tmpN.crossVectors(tmpA, tmpB).normalize();
    tmpV
      .copy(p0)
      .add(p1)
      .add(p2)
      .multiplyScalar(1 / 3)
      .sub(origin);
    if (tmpN.dot(tmpV) < 0) {
      tmpN.negate();
      const tmp = tmpB.clone();
      tmpB.copy(tmpA);
      tmpA.copy(tmp);
      const tmpP = p1.clone();
      p1 = p2;
      p2 = tmpP;
      const th = h1;
      h1 = h2;
      h2 = th;
    }
    let facet = gemFacetShade(tmpN.x, tmpN.y, tmpN.z, seed + seedBias);
    if (tipFace) facet = Math.min(1.5, facet * 1.12 + 0.12);
    pushGemTri(buf, p0, p1, p2, hue, h0, h1, h2, facet);
  };
  for (let s = 0; s < sides; s++) {
    const s1 = (s + 1) % sides;
    const edgeSeed = seed + s * 7.3;
    // lower prism faces
    pushFace(baseR[s]!, baseR[s1]!, shR[s1]!, 0.02, 0.02, 0.6, edgeSeed, false);
    pushFace(baseR[s]!, shR[s1]!, shR[s]!, 0.02, 0.6, 0.6, edgeSeed, false);
    // pointed tip facets
    pushFace(shR[s]!, shR[s1]!, upR[s1]!, 0.6, 0.6, 0.84, edgeSeed + 3.1, true);
    pushFace(shR[s]!, upR[s1]!, upR[s]!, 0.6, 0.84, 0.84, edgeSeed + 3.1, true);
    pushFace(upR[s]!, upR[s1]!, tip, 0.84, 0.84, 1.0, edgeSeed + 5.7, true);
    // bright edge ribbons along the ridges
    const width = Math.max(0.01, radius * 0.04);
    const ang = (s / sides) * Math.PI * 2 + seed * 0.61;
    ridgeOut.set(Math.cos(ang), 0, Math.sin(ang)).applyMatrix4(tmpMat.identity().extractRotation(mat)).normalize();
    for (const [pa, pb, ha, hb] of [
      [baseR[s]!, shR[s]!, 0.02, 0.6],
      [shR[s]!, upR[s]!, 0.6, 0.84],
      [upR[s]!, tip, 0.84, 1.0],
    ] as const) {
      const off = 0.03 * radius + 0.012;
      const p0 = pa.clone().addScaledVector(ridgeOut, off);
      const p1 = pb.clone().addScaledVector(ridgeOut, off);
      ridgeSide.set(-Math.sin(ang), 0, Math.cos(ang)).applyMatrix4(tmpMat.identity().extractRotation(mat)).normalize();
      pushGemEdgeQuad(buf, p0, p1, ridgeSide, width, hue, ha, hb);
    }
  }
}

export interface GemClusterOpts {
  minShards?: number;
  maxShards?: number;
  groundY?: (x: number, z: number) => number;
  hues?: readonly number[];
  weights?: readonly number[];
  sideCount?: number;
  seed?: number;
  collide?: boolean;
}

function pickWeighted(rnd: () => number, hues: readonly number[], weights?: readonly number[]): number {
  if (!weights || weights.length !== hues.length) return hues[Math.floor(rnd() * hues.length)]!;
  let sum = 0;
  for (const w of weights) sum += w;
  let r = rnd() * sum;
  for (let i = 0; i < hues.length; i++) {
    r -= weights[i]!;
    if (r <= 0) return hues[i]!;
  }
  return hues[hues.length - 1]!;
}

export function appendGemCluster(
  buf: GemBuf,
  cx: number,
  cy: number,
  cz: number,
  mainR: number,
  mainH: number,
  rnd: () => number,
  hues: readonly number[],
  opts: GemClusterOpts = {}
): { hues: number[]; radius: number; maxH: number; base: { x: number; z: number } } {
  const minS = opts.minShards ?? 5;
  const maxS = opts.maxShards ?? 9;
  const count = minS + Math.floor(rnd() * (maxS - minS + 1));
  const sides = opts.sideCount ?? 6;
  const seed0 = opts.seed ?? Math.floor(rnd() * 9973);
  const mainHue = pickWeighted(rnd, hues, opts.weights);
  const tiltLen = mainH * 0.06 * (rnd() - 0.5);
  const tiltAng = rnd() * Math.PI * 2;
  appendGemShard(
    buf,
    cx,
    cy - 0.08,
    cz,
    mainR,
    mainH,
    Math.cos(tiltAng),
    Math.sin(tiltAng),
    Math.abs(tiltLen),
    rnd() * Math.PI * 2,
    mainHue,
    seed0,
    sides
  );
  const usedHues = [mainHue];
  let maxReach = mainR;
  for (let s = 1; s < count; s++) {
    const a = (s / count) * Math.PI * 2 + (rnd() - 0.5) * 0.8;
    const off = mainR * (0.62 + rnd() * 0.95);
    const h = mainH * (s === 1 ? 0.62 + rnd() * 0.22 : 0.3 + rnd() * 0.5);
    const r = mainR * (0.38 + rnd() * 0.34) * (s === 1 ? 1.16 : 1);
    const ox = cx + Math.cos(a) * off;
    const oz = cz + Math.sin(a) * off;
    const xy = opts.groundY ? opts.groundY(ox, oz) : cy;
    const tilt = 0.24 + rnd() * 0.48;
    const hue = rnd() < 0.7 ? mainHue : pickWeighted(rnd, hues, opts.weights);
    usedHues.push(hue);
    appendGemShard(
      buf,
      ox,
      Math.min(xy, cy + 0.25) - 0.08,
      oz,
      r,
      h,
      Math.cos(a),
      Math.sin(a),
      tilt,
      rnd() * Math.PI * 2,
      hue,
      seed0 + s * 97 + 13,
      sides
    );
    maxReach = Math.max(maxReach, off + r);
  }
  return { hues: usedHues, radius: maxReach, maxH: mainH, base: { x: cx, z: cz } };
}

export function appendGemPillar(
  buf: GemBuf,
  x: number,
  y: number,
  z: number,
  radius: number,
  height: number,
  dirX: number,
  dirZ: number,
  tilt: number,
  rotY: number,
  hueHex: number,
  seed: number
): void {
  const hue = new THREE.Color(hueHex);
  const mat = makeTiltMatrix(dirX, dirZ, tilt, rotY);
  const origin = new THREE.Vector3(x, y, z);
  const sides = 6;
  const rings: THREE.Vector3[][] = [[], [], []];
  for (let s = 0; s < sides; s++) {
    const a = (s / sides) * Math.PI * 2 + seed * 0.4;
    const rj = 0.88 + 0.2 * hashf(seed, s);
    for (let k = 0; k < 3; k++) {
      const frac = k === 0 ? 0 : k === 1 ? 0.5 : 0.86 + 0.11 * hashf(seed + 13, s);
      const rMul = k === 0 ? 0.9 : k === 1 ? 1.0 : 0.72 + 0.12 * hashf(seed + 7, s);
      tmpV
        .set(Math.cos(a) * radius * rMul * rj, height * frac, Math.sin(a) * radius * rMul * rj)
        .applyMatrix4(mat)
        .add(origin);
      rings[k]!.push(tmpV.clone());
    }
  }
  const topCenter = new THREE.Vector3(0, height * 0.95, 0).applyMatrix4(mat).add(origin);
  const pushFace = (
    p0: THREE.Vector3,
    p1: THREE.Vector3,
    p2: THREE.Vector3,
    h0: number,
    h1: number,
    h2: number,
    seedBias: number
  ): void => {
    tmpA.subVectors(p1, p0);
    tmpB.subVectors(p2, p0);
    tmpN.crossVectors(tmpA, tmpB).normalize();
    tmpV
      .copy(p0)
      .add(p1)
      .add(p2)
      .multiplyScalar(1 / 3)
      .sub(origin);
    if (tmpN.dot(tmpV) < 0) {
      tmpN.negate();
      const tp = p1.clone();
      p1 = p2;
      p2 = tp;
      const th = h1;
      h1 = h2;
      h2 = th;
    }
    const facet = gemFacetShade(tmpN.x, tmpN.y, tmpN.z, seed + seedBias);
    pushGemTri(buf, p0, p1, p2, hue, h0, h1, h2, facet);
  };
  for (let s = 0; s < sides; s++) {
    const s1 = (s + 1) % sides;
    for (let k = 0; k < 2; k++) {
      const h0 = k === 0 ? 0.02 : 0.5;
      const h1 = k === 0 ? 0.5 : 0.92;
      pushFace(rings[k]![s]!, rings[k]![s1]!, rings[k + 1]![s1]!, h0, h0, h1, s * 5.1 + k);
      pushFace(rings[k]![s]!, rings[k + 1]![s1]!, rings[k + 1]![s]!, h0, h1, h1, s * 5.1 + k);
    }
    pushFace(rings[2]![s]!, rings[2]![s1]!, topCenter, 0.94, 0.94, 0.78, s * 3.3 + 11);
    const width = Math.max(0.02, radius * 0.055);
    const ridgeVec = new THREE.Vector3(
      Math.cos((s / sides) * Math.PI * 2 + seed * 0.4),
      0,
      Math.sin((s / sides) * Math.PI * 2 + seed * 0.4)
    );
    const side = ridgeVec.applyMatrix4(tmpMat.identity().extractRotation(mat)).normalize();
    for (let k = 0; k < 2; k++) {
      const p0 = rings[k]![s]!.clone().addScaledVector(side, radius * 0.04 + 0.015);
      const p1 = rings[k + 1]![s]!.clone().addScaledVector(side, radius * 0.04 + 0.015);
      pushGemEdgeQuad(buf, p0, p1, side, width * 0.8, hue, k === 0 ? 0.02 : 0.5, k === 0 ? 0.5 : 0.94);
    }
  }
}

export function appendGemDiamond(buf: GemBuf, x: number, y: number, z: number, r: number, hueHex: number): void {
  const hue = new THREE.Color(hueHex);
  const top = new THREE.Vector3(x, y + r * 1.35, z);
  const bot = new THREE.Vector3(x, y - r * 1.35, z);
  const ring = [
    new THREE.Vector3(x + r, y, z),
    new THREE.Vector3(x, y, z + r),
    new THREE.Vector3(x - r, y, z),
    new THREE.Vector3(x, y, z - r),
  ];
  for (let k = 0; k < 4; k++) {
    const a = ring[k]!;
    const b = ring[(k + 1) % 4]!;
    const facet = 0.85 + 0.3 * hashf(k, 5);
    pushGemTri(buf, top, b, a, hue, 1, 0.5, 0.5, facet);
    pushGemTri(buf, bot, a, b, hue, 0.1, 0.5, 0.5, facet * 0.8);
    const mid = new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5);
    tmpN.subVectors(mid, new THREE.Vector3(x, y, z)).normalize();
    pushGemEdgeQuad(buf, bot, mid, tmpN, r * 0.08, hue, 0.1, 0.5);
    pushGemEdgeQuad(buf, mid, top, tmpN, r * 0.08, hue, 0.5, 1);
  }
}

export function gemBodyGeometry(buf: GemBuf): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(buf.pos, 3));
  geo.setAttribute('aHue', new THREE.Float32BufferAttribute(buf.hue, 3));
  geo.setAttribute('aH', new THREE.Float32BufferAttribute(buf.h, 1));
  geo.setAttribute('aFacet', new THREE.Float32BufferAttribute(buf.facet, 1));
  geo.computeVertexNormals();
  return geo;
}

export function gemEdgeGeometry(buf: GemBuf): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(buf.epos, 3));
  geo.setAttribute('aHue', new THREE.Float32BufferAttribute(buf.ehue, 3));
  geo.setAttribute('aH', new THREE.Float32BufferAttribute(buf.eh, 1));
  return geo;
}

export interface GemMaterialOptions {
  islet: number;
  opacity?: number;
  depthWrite?: boolean;
  dimExempt?: boolean;
  fog?: boolean;
  emissive?: number;
  edgeOpacity?: number;
  edgeEmissive?: number;
  tipWhite?: number;
}

function gemBodyFragment(): string {
  return /* glsl */ `
    ${caveBloomUniformDecl}
    ${caveLightUniformDecl}
    uniform int uIsletIndex;
    uniform float uEmissive;
    uniform float uDimExempt;
    uniform float uOpacity;
    uniform float uTipWhite;
    uniform vec3 fogColor;
    uniform float fogNear;
    uniform float fogFar;
    varying vec3 vWPos;
    varying vec3 vNormalW;
    varying vec3 vHue;
    varying float vH;
    varying float vFacet;
    varying float vFogDepth;
    ${caveFunctions}
    ${focusFadeGLSL}
    ${focusConeGLSL}
    void main() {
      if (uIsletIndex >= 0 && focusConeCut(vWPos, gl_FragCoord.xy)) discard;
      float lb = uIsletIndex < 0 ? 1.0 : caveLocalBloom(vWPos.xz, uIsletIndex);
      vec3 N = normalize(vNormalW);
      vec3 V = normalize(cameraPosition - vWPos);
      float fres = pow(max(0.0, 1.0 - abs(dot(N, V))), 2.4);
      float facing = abs(dot(N, V));
      vec3 hue = vHue;
      vec3 deep = hue * 0.16 + vec3(0.0, 0.008, 0.02);
      vec3 mid = hue * 0.56;
      vec3 tip = mix(hue, vec3(1.0, 0.97, 0.95), uTipWhite);
      vec3 grad = mix(deep, mid, smoothstep(0.0, 0.45, vH));
      grad = mix(grad, tip, smoothstep(0.76, 1.0, vH));
      float facet = clamp(vFacet, 0.2, 1.45);
      float inner = 0.7 + 0.32 * smoothstep(0.05, 0.92, vH) + 0.06 * sin(vH * 11.0 - uTime * 1.1 + vWPos.x * 1.3 + vWPos.z * 0.9);
      float flick = 0.9 + 0.1 * sin(uTime * 1.5 + vWPos.x * 0.9 + vWPos.z * 0.7);
      vec3 litCol = grad * facet * inner;
      litCol += mix(hue, vec3(1.0), 0.4) * fres * 0.1;
      litCol += tip * pow(fres, 2.0) * 0.08;
      litCol += hue * smoothstep(0.65, 0.0, vH) * 0.05;
      litCol *= uEmissive * flick;
      vec3 greyGrad = mix(vec3(0.13, 0.17, 0.28), vec3(0.6, 0.68, 0.86), smoothstep(0.0, 1.0, vH));
      vec3 deadCol = greyGrad * facet * (0.62 + 0.42 * facing);
      deadCol += vec3(0.78, 0.86, 1.0) * fres * 0.15;
      deadCol *= 0.58;
      float dim = caveDimAt(vWPos.xz, uIsletIndex, lb);
      float dimMul = mix(1.0, dim, 1.0 - uDimExempt);
      vec3 col = mix(deadCol * dimMul, litCol * caveGlowAt(vWPos.xz), lb);
      col += col * vec3(1.0, 0.5, 0.2) * caveFireAt(vWPos.xz) * 0.35;
      gl_FragColor = vec4(col, uOpacity);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      float fogF = smoothstep(fogNear, fogFar, vFogDepth);
      gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, fogF);
    }
  `;
}

export function createGemBodyMaterial(opts: GemMaterialOptions): THREE.ShaderMaterial {
  const transparent = (opts.opacity ?? 1) < 0.999;
  const mat = new THREE.ShaderMaterial({
    fog: opts.fog ?? true,
    transparent,
    depthWrite: opts.depthWrite ?? true,
    uniforms: {
      ...THREE.UniformsLib.fog,
      uTime: CAVES_UNIFORMS.uTime,
      uCenter: CAVES_UNIFORMS.uCenter,
      uIsletRadius: CAVES_UNIFORMS.uIsletRadius,
      uBloom: CAVES_UNIFORMS.uBloom,
      uFocus: CAVES_UNIFORMS.uFocus,
      uLightPos: CAVES_UNIFORMS.uLightPos,
      uDark: CAVES_UNIFORMS.uDark,
      uLightCount: CAVES_UNIFORMS.uLightCount,
      uFirePos: CAVES_UNIFORMS.uFirePos,
      uFireCount: CAVES_UNIFORMS.uFireCount,
      uIsletIndex: { value: opts.islet },
      uEmissive: { value: opts.emissive ?? 1.05 },
      uDimExempt: { value: opts.dimExempt ? 1 : 0 },
      uOpacity: { value: opts.opacity ?? 1 },
      uTipWhite: { value: opts.tipWhite ?? 0.78 },
    },
    vertexShader: /* glsl */ `
      attribute vec3 aHue;
      attribute float aH;
      attribute float aFacet;
      varying vec3 vWPos;
      varying vec3 vNormalW;
      varying vec3 vHue;
      varying float vH;
      varying float vFacet;
      varying float vFogDepth;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWPos = wp.xyz;
        vNormalW = normalize(mat3(modelMatrix) * normal);
        vHue = aHue;
        vH = aH;
        vFacet = aFacet;
        vec4 mv = viewMatrix * wp;
        vFogDepth = -mv.z;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: gemBodyFragment(),
  });
  mat.customProgramCacheKey = () => 'caves_gem_body';
  return mat;
}

export function createGemEdgeMaterial(opts: GemMaterialOptions): THREE.ShaderMaterial {
  const mat = new THREE.ShaderMaterial({
    fog: opts.fog ?? true,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      ...THREE.UniformsLib.fog,
      uTime: CAVES_UNIFORMS.uTime,
      uCenter: CAVES_UNIFORMS.uCenter,
      uIsletRadius: CAVES_UNIFORMS.uIsletRadius,
      uBloom: CAVES_UNIFORMS.uBloom,
      uFocus: CAVES_UNIFORMS.uFocus,
      uLightPos: CAVES_UNIFORMS.uLightPos,
      uDark: CAVES_UNIFORMS.uDark,
      uLightCount: CAVES_UNIFORMS.uLightCount,
      uFirePos: CAVES_UNIFORMS.uFirePos,
      uFireCount: CAVES_UNIFORMS.uFireCount,
      uIsletIndex: { value: opts.islet },
      uEmissive: { value: opts.edgeEmissive ?? opts.emissive ?? 1.05 },
      uDimExempt: { value: opts.dimExempt ? 1 : 0 },
      uOpacity: { value: opts.edgeOpacity ?? 0.56 },
    },
    vertexShader: /* glsl */ `
      attribute vec3 aHue;
      attribute float aH;
      varying vec3 vWPos;
      varying vec3 vHue;
      varying float vH;
      varying float vFogDepth;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWPos = wp.xyz;
        vHue = aHue;
        vH = aH;
        vec4 mv = viewMatrix * wp;
        vFogDepth = -mv.z;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      ${caveBloomUniformDecl}
      ${caveLightUniformDecl}
      uniform int uIsletIndex;
      uniform float uEmissive;
      uniform float uDimExempt;
      uniform float uOpacity;
      uniform vec3 fogColor;
      uniform float fogNear;
      uniform float fogFar;
      varying vec3 vWPos;
      varying vec3 vHue;
      varying float vH;
      varying float vFogDepth;
      ${caveFunctions}
      ${focusFadeGLSL}
      ${focusConeGLSL}
      void main() {
        if (uIsletIndex >= 0 && focusConeCut(vWPos, gl_FragCoord.xy)) discard;
        float lb = uIsletIndex < 0 ? 1.0 : caveLocalBloom(vWPos.xz, uIsletIndex);
        float flick = 0.84 + 0.16 * sin(uTime * 1.7 + vWPos.x * 1.3 + vWPos.z * 1.1);
        vec3 live = mix(vHue, vec3(1.0, 0.98, 0.96), 0.35) * (0.42 + 0.3 * vH) * uEmissive * flick;
        vec3 dead = vec3(0.5, 0.58, 0.76) * (0.26 + 0.26 * vH);
        float dim = caveDimAt(vWPos.xz, uIsletIndex, lb);
        float dimMul = mix(1.0, dim, 1.0 - uDimExempt);
        vec3 col = mix(dead * dimMul, live * caveGlowAt(vWPos.xz), lb);
        float fogF = smoothstep(fogNear, fogFar, vFogDepth);
        col *= 1.0 - fogF * 0.85;
        gl_FragColor = vec4(col, uOpacity * (1.0 - fogF * 0.5));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  mat.customProgramCacheKey = () => 'caves_gem_edge';
  return mat;
}

export function createGemMeshes(
  buf: GemBuf,
  islet: number,
  nameBody: string,
  nameEdge: string,
  opts: GemMaterialOptions = { islet }
): { body: THREE.Mesh; edge: THREE.Mesh } | null {
  if (buf.pos.length === 0) return null;
  const body = new THREE.Mesh(gemBodyGeometry(buf), createGemBodyMaterial(opts));
  body.name = nameBody;
  body.castShadow = false;
  body.receiveShadow = false;
  const edge = new THREE.Mesh(gemEdgeGeometry(buf), createGemEdgeMaterial(opts));
  edge.name = nameEdge;
  edge.renderOrder = 3;
  return { body, edge };
}
