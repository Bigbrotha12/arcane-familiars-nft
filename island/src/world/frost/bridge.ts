import * as THREE from 'three';
import { NOISE_TEXTURE_UNIFORM } from '../noiseTexture.ts';
import type { BridgeDef } from './layout.ts';
import { BRIDGE_DECK_Y, BRIDGE_WIDTH } from './layout.ts';
import { FROST_UNIFORMS, frostBloomUniformDecl, frostFunctions, frostNoiseGLSL, glslHex } from './uniforms.ts';
import { focusConeGLSL, focusFadeGLSL } from '../toon.ts';
import { mulberry32 } from '../noise.ts';

const RISE_DURATION = 2.5;
const RISE_TILE_DUR = 0.3;

export interface FrostBridgeView {
  root: THREE.Group;
  openBridge(index: number): Promise<void>;
  isOpen(index: number): boolean;
  reset(): void;
  update(dt: number, time: number): void;
  setProgressDebug(index: number, progress: number, open: boolean): void;
}

interface TileDef {
  x: number;
  z: number;
  yaw: number;
  scaleX: number;
  scaleY: number;
  scaleZ: number;
  delay: number;
  phase: number;
  idx: number;
}

interface BridgeState {
  def: BridgeDef;
  mesh: THREE.InstancedMesh;
  mat: THREE.ShaderMaterial;
  tiles: TileDef[];
  rig: THREE.Mesh;
  rigMat: THREE.ShaderMaterial;
  open: boolean;
  progress: number;
  animating: boolean;
  resolvers: (() => void)[];
}

function makeSlabGeometry(): THREE.BufferGeometry {
  const sides = 9;
  const topY = 0.16;
  const midY = 0.12;
  const edgeY = 0.02;
  const botY = -0.26;
  const pos: number[] = [];
  const nrm: number[] = [];
  const edge: number[] = [];
  const top: number[] = [];
  const local: number[] = [];

  const outline = (r: number, jitter: number): [number, number, number][] => {
    const out: [number, number, number][] = [];
    for (let s = 0; s < sides; s++) {
      const a = (s / sides) * Math.PI * 2;
      const wob =
        1 + jitter * (0.16 * Math.sin(s * 2.3 + 0.7) + 0.1 * Math.sin(s * 4.1 + 1.9) + 0.07 * Math.cos(s * 5.7));
      out.push([Math.sin(a) * r * wob, 0, Math.cos(a) * r * wob]);
    }
    return out;
  };
  const outer = outline(0.78, 1);
  const inner = outline(0.78 * 0.68, 1);
  const under = outline(0.78 * 0.92, 1);
  const deep = outline(0.78 * 0.5, 0.6);

  const pushTri = (
    a: [number, number, number],
    b: [number, number, number],
    c: [number, number, number],
    n: [number, number, number],
    ea: number,
    eb: number,
    ec: number,
    ta: number,
    tb: number,
    tc: number
  ): void => {
    pos.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
    nrm.push(n[0], n[1], n[2], n[0], n[1], n[2], n[0], n[1], n[2]);
    edge.push(ea, eb, ec);
    top.push(ta, tb, tc);
    local.push(a[0], a[2], b[0], b[2], c[0], c[2]);
  };
  const up: [number, number, number] = [0, 1, 0];
  const centerTop: [number, number, number] = [0, topY, 0];
  const centerBot: [number, number, number] = [0, botY - 0.12, 0];
  const topInner = inner.map(([x, , z]) => [x, topY - 0.02, z] as [number, number, number]);
  const topEdge = outer.map(([x, , z]) => [x, edgeY, z] as [number, number, number]);
  const topMid = inner.map(([x, , z]) => [x, midY, z] as [number, number, number]);
  const bottom = under.map(([x, , z]) => [x, botY, z] as [number, number, number]);
  const bottomDeep = deep.map(([x, , z]) => [x, botY - 0.06, z] as [number, number, number]);
  for (let s = 0; s < sides; s++) {
    const s1 = (s + 1) % sides;
    pushTri(centerTop, topInner[s]!, topInner[s1]!, up, 0, 0.55, 0.55, 1, 1, 1);
    pushTri(topInner[s]!, topMid[s]!, topMid[s1]!, up, 0.55, 0.8, 0.8, 1, 1, 1);
    pushTri(topInner[s]!, topMid[s1]!, topInner[s1]!, up, 0.55, 0.8, 0.55, 1, 1, 1);
    pushTri(topMid[s]!, topEdge[s]!, topEdge[s1]!, up, 0.8, 1, 1, 1, 1, 1);
    pushTri(topMid[s]!, topEdge[s1]!, topMid[s1]!, up, 0.8, 1, 0.8, 1, 1, 1);
    const aCenter = ((s + 0.5) / sides) * Math.PI * 2;
    const sn: [number, number, number] = [Math.sin(aCenter), 0.25, Math.cos(aCenter)];
    pushTri(topEdge[s]!, bottom[s]!, bottom[s1]!, sn, 1, 0.3, 0.3, 0, 0, 0);
    pushTri(topEdge[s]!, bottom[s1]!, topEdge[s1]!, sn, 1, 0.3, 1, 0, 0, 0);
    pushTri(bottom[s]!, bottomDeep[s]!, bottomDeep[s1]!, [sn[0], -0.6, sn[2]], 0.3, 0.1, 0.1, 0, 0, 0);
    pushTri(bottom[s]!, bottomDeep[s1]!, bottom[s1]!, [sn[0], -0.6, sn[2]], 0.3, 0.1, 0.3, 0, 0, 0);
    pushTri(bottomDeep[s]!, centerBot, bottomDeep[s1]!, [0, -1, 0], 0.1, 0.1, 0.1, 0, 0, 0);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  geo.setAttribute('aEdge', new THREE.Float32BufferAttribute(edge, 1));
  geo.setAttribute('aTop', new THREE.Float32BufferAttribute(top, 1));
  geo.setAttribute('aLocal', new THREE.Float32BufferAttribute(local, 2));
  geo.computeBoundingSphere();
  return geo;
}

function createSlabMaterial(def: BridgeDef): THREE.ShaderMaterial {
  const mat = new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: {
      uNoiseTex: NOISE_TEXTURE_UNIFORM,
      ...frostUniformsShared(),
      uStart: { value: new THREE.Vector2(def.startX, def.startZ) },
      uDir: { value: new THREE.Vector2(def.dirX, def.dirZ) },
      uLen: { value: def.length },
      uRipple: { value: 0 },
      uLocalTime: { value: 0 },
    },
    vertexShader: /* glsl */ `
      attribute float aEdge;
      attribute float aTop;
      attribute vec2 aLocal;
      varying vec3 vWorld;
      varying vec3 vNormalW;
      varying float vEdge;
      varying float vTop;
      varying vec2 vLocal;
      void main() {
        vEdge = aEdge;
        vTop = aTop;
        vLocal = aLocal;
        vec4 lp = vec4(position, 1.0);
        vec3 ln = normal;
        #ifdef USE_INSTANCING
          lp = instanceMatrix * lp;
          ln = mat3(instanceMatrix) * ln;
        #endif
        vec4 wp = modelMatrix * lp;
        vWorld = wp.xyz;
        vNormalW = normalize(mat3(modelMatrix) * ln);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uRipple;
      uniform float uLocalTime;
      uniform vec2 uStart;
      uniform vec2 uDir;
      uniform float uLen;
      varying vec3 vWorld;
      varying vec3 vNormalW;
      varying float vEdge;
      varying float vTop;
      varying vec2 vLocal;
      float eh(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }
      ${frostNoiseGLSL}
      ${frostBloomUniformDecl}
      ${frostFunctions}
      void main() {
        vec3 N = normalize(vNormalW);
        if (!gl_FrontFacing) N = -N;
        vec3 lightDir = normalize(vec3(-0.42, 0.74, 0.52));
        float diff = max(dot(N, lightDir), 0.0);
        float topFace = smoothstep(0.3, 0.72, N.y);
        int li = frostNearestIslet(vWorld.xz);
        float lb = frostLocalBloom(vWorld.xz, li);
        float slabHue = eh(floor(vWorld.xz * 0.47) + 3.7);
        float grain = frostNoise(vLocal * 6.0 + slabHue * 9.0);
        vec3 deep = ${glslHex(0x2f7898)};
        vec3 mid = ${glslHex(0x62aecb)};
        vec3 light = ${glslHex(0xb4e0f0)};
        vec3 pale = ${glslHex(0xeaf7ff)};
        vec3 col = mix(deep, mid, 0.35 + 0.45 * slabHue);
        col = mix(col, light, topFace * (0.28 + 0.28 * grain));
        // soft streaks across the top
        vec2 sd = normalize(uDir);
        vec2 sp = vec2(-sd.y, sd.x);
        float band = frostFbm(vec2(dot(vWorld.xz, sp) * 2.4 + slabHue * 4.0, dot(vWorld.xz, sd) * 0.3) + vec2(3.0, 7.0));
        col = mix(col, pale, smoothstep(0.54, 0.86, band) * topFace * 0.32);
        // inner cracks
        vec2 cq = vLocal * 3.1 + slabHue * 5.0;
        cq += vec2(frostFbm(cq * 1.4 + 2.0), frostFbm(cq * 1.4 + 7.0)) * 0.6;
        float ck = 1.0 - smoothstep(0.0, 0.07, abs(frostFbm(cq * 2.0) * 2.0 - 1.0));
        col = mix(col, pale, ck * topFace * 0.38);
        // rounded bevel rim, bright cyan on edges
        float edge = smoothstep(0.55, 0.98, vEdge);
        col = mix(col, pale, edge * (0.28 + 0.34 * topFace));
        col *= 0.72 + 0.42 * diff + 0.14;
        // translucent sides fading to deep blue underneath
        col = mix(col, deep * (0.86 + 0.25 * diff), (1.0 - topFace) * 0.52);
        // snow lying on top, with a soft cool shadow side
        vec2 sp2 = vWorld.xz * 1.9 + vec2(slabHue * 11.0, 2.0);
        float sn = frostFbm(sp2) * 0.65 + frostFbm(sp2 * 2.3 + 4.0) * 0.35;
        float snowMask = smoothstep(0.5, 0.66, sn + (slabHue - 0.5) * 0.34 + (1.0 - vEdge) * 0.06);
        float snowShade = smoothstep(0.62, 0.92, frostFbm(sp2 + vec2(-0.12, 0.09)) - sn + 0.5);
        vec3 snowCol = mix(mix(${glslHex(0x9fb2d6)}, ${glslHex(0xc0d0ea)}, lb), mix(${glslHex(0xe8f0fb)}, ${glslHex(0xf8fbff)}, lb), snowShade * 0.8);
        col = mix(col, snowCol, snowMask * topFace * 0.9);
        // opening ripple and healed shimmer
        float prog = dot(vWorld.xz - uStart, uDir) / max(uLen, 0.01);
        float wave = 1.0 - smoothstep(0.0, 0.16, abs(prog - uRipple));
        col += ${glslHex(0xd8ecff)} * wave * (0.24 + 0.4 * edge);
        float shimmer = 0.5 + 0.5 * sin(uLocalTime * 1.2 + prog * 6.0 + slabHue * 4.0);
        col += ${glslHex(0xffe2c2)} * edge * shimmer * 0.07 * lb;
        col = mix(col * vec3(0.82, 0.84, 0.97), col * vec3(1.03, 1.0, 0.98), 0.3 + 0.7 * lb);
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  mat.customProgramCacheKey = () => 'frost_bridge_slab';
  return mat;
}

function frostUniformsShared(): Record<string, THREE.IUniform> {
  return {
    uTime: FROST_UNIFORMS.uTime,
    uClock: FROST_UNIFORMS.uClock,
    uCenter: FROST_UNIFORMS.uCenter,
    uIsletRadius: FROST_UNIFORMS.uIsletRadius,
    uBloom: FROST_UNIFORMS.uBloom,
    uSkyBloom: FROST_UNIFORMS.uSkyBloom,
    uSkyTime: FROST_UNIFORMS.uSkyTime,
    uWindDir: FROST_UNIFORMS.uWindDir,
    uWindStrength: FROST_UNIFORMS.uWindStrength,
  };
}

// ---- old rope posts, sagging ropes and flags along the bridge sides ----
interface RigBuf {
  pos: number[];
  nrm: number[];
  col: number[];
  wind: number[];
  t: number[];
  v: number[];
  seed: number[];
  idx: number[];
}

function newRigBuf(): RigBuf {
  return { pos: [], nrm: [], col: [], wind: [], t: [], v: [], seed: [], idx: [] };
}

function rigVert(
  b: RigBuf,
  p: [number, number, number],
  n: [number, number, number],
  c: THREE.Color,
  wind: number,
  t: number,
  v: number,
  seed: number
): number {
  const i = b.pos.length / 3;
  b.pos.push(p[0], p[1], p[2]);
  b.nrm.push(n[0], n[1], n[2]);
  b.col.push(c.r, c.g, c.b);
  b.wind.push(wind);
  b.t.push(t);
  b.v.push(v);
  b.seed.push(seed);
  return i;
}

function rigTri(
  b: RigBuf,
  p: [number, number, number][],
  n: [number, number, number],
  c: THREE.Color,
  wind: number,
  ts: number[],
  vs: number[],
  seed: number
): void {
  const i0 = rigVert(b, p[0]!, n, c, wind, ts[0]!, vs[0]!, seed);
  const i1 = rigVert(b, p[1]!, n, c, wind, ts[1]!, vs[1]!, seed);
  const i2 = rigVert(b, p[2]!, n, c, wind, ts[2]!, vs[2]!, seed);
  b.idx.push(i0, i1, i2);
}

function rigPost(
  b: RigBuf,
  bx: number,
  bz: number,
  dirX: number,
  dirZ: number,
  lat: number,
  height: number,
  lean: number,
  seed: number,
  tNorm: number
): { x: number; y: number; z: number } {
  const nx = -dirZ;
  const nz = dirX;
  const sides = 6;
  const r0 = 0.13;
  const r1 = 0.1;
  const topX = bx + nx * lat + nx * Math.sign(lat) * lean;
  const topZ = bz + nz * lat + nz * Math.sign(lat) * lean;
  const woodA = new THREE.Color(0x6b5648);
  const woodB = new THREE.Color(0x8a6e58);
  const snowA = new THREE.Color(0xe6effb);
  const snowB = new THREE.Color(0xf6faff);
  const rings: [number, number, number][][] = [];
  for (let k = 0; k <= 2; k++) {
    const tt = k / 2;
    const cx = bx + nx * lat + (topX - (bx + nx * lat)) * tt;
    const cz = bz + nz * lat + (topZ - (bz + nz * lat)) * tt;
    const y = -0.1 + (height + 0.1) * tt;
    const rr = r0 + (r1 - r0) * tt;
    const ring: [number, number, number][] = [];
    for (let s = 0; s < sides; s++) {
      const a = (s / sides) * Math.PI * 2 + seed;
      const rad = rr * (1 + 0.08 * Math.sin(s * 2.1 + k + seed));
      ring.push([cx + Math.cos(a) * rad, y, cz + Math.sin(a) * rad]);
    }
    rings.push(ring);
  }
  for (let k = 0; k < 2; k++) {
    for (let s = 0; s < sides; s++) {
      const s1 = (s + 1) % sides;
      const a = ((s + 0.5) / sides) * Math.PI * 2;
      const n: [number, number, number] = [Math.cos(a), 0.1, Math.sin(a)];
      const c = woodA.clone().lerp(woodB, 0.4 + 0.3 * Math.sin(s * 1.9 + k));
      const p0 = rings[k]![s]!;
      const p1 = rings[k]![s1]!;
      const p2 = rings[k + 1]![s1]!;
      const p3 = rings[k + 1]![s]!;
      rigTri(b, [p0, p1, p2], n, c, -1, [tNorm, tNorm, tNorm], [0, 0, 0], seed);
      rigTri(b, [p0, p2, p3], n, c, -1, [tNorm, tNorm, tNorm], [0, 0, 0], seed);
    }
  }
  const topC: [number, number, number] = [topX, height + 0.18, topZ];
  for (let s = 0; s < sides; s++) {
    const s1 = (s + 1) % sides;
    const p0 = rings[2]![s]!;
    const p1 = rings[2]![s1]!;
    const c = snowA.clone().lerp(snowB, 0.5 + 0.4 * Math.sin(s * 2.3 + seed));
    rigTri(b, [p0, p1, topC], [0, 1, 0], c, -1, [tNorm, tNorm, tNorm], [0, 0, 0], seed);
  }
  return { x: topX, y: height - 0.08, z: topZ };
}

function rigRope(
  b: RigBuf,
  a: { x: number; y: number; z: number },
  c: { x: number; y: number; z: number },
  sag: number,
  t0: number,
  t1: number,
  seed: number
): void {
  const segs = 9;
  const sides = 4;
  const ropeC = new THREE.Color(0x9c8262);
  const ropeDark = new THREE.Color(0x7a644c);
  const pts: [number, number, number][] = [];
  for (let k = 0; k <= segs; k++) {
    const tt = k / segs;
    pts.push([a.x + (c.x - a.x) * tt, a.y + (c.y - a.y) * tt - Math.sin(tt * Math.PI) * sag, a.z + (c.z - a.z) * tt]);
  }
  for (let k = 0; k < segs; k++) {
    const p0 = pts[k]!;
    const p1 = pts[k + 1]!;
    const tNorm0 = t0 + (t1 - t0) * (k / segs);
    const tNorm1 = t0 + (t1 - t0) * ((k + 1) / segs);
    for (let s = 0; s < sides; s++) {
      const a0 = (s / sides) * Math.PI * 2;
      const a1 = ((s + 1) / sides) * Math.PI * 2;
      const r = 0.034;
      const q0: [number, number, number] = [p0[0], p0[1] + Math.sin(a0) * r, p0[2] + Math.cos(a0) * r];
      const q1: [number, number, number] = [p0[0], p0[1] + Math.sin(a1) * r, p0[2] + Math.cos(a1) * r];
      const q2: [number, number, number] = [p1[0], p1[1] + Math.sin(a1) * r, p1[2] + Math.cos(a1) * r];
      const q3: [number, number, number] = [p1[0], p1[1] + Math.sin(a0) * r, p1[2] + Math.cos(a0) * r];
      const n: [number, number, number] = [0, Math.sin((a0 + a1) * 0.5), Math.cos((a0 + a1) * 0.5)];
      const col = ropeC.clone().lerp(ropeDark, 0.4 * Math.sin(k + s * 1.7 + seed));
      rigTri(b, [q0, q1, q2], n, col, -1, [tNorm0, tNorm0, tNorm1], [0, 0, 0], seed);
      rigTri(b, [q0, q2, q3], n, col, -1, [tNorm0, tNorm1, tNorm1], [0, 0, 0], seed);
    }
  }
}

const FLAG_PALETTE = [0xb85a3e, 0xd99a52, 0xe6d4b4, 0x4f9a98, 0xe2b45e];

function rigFlags(
  b: RigBuf,
  a: { x: number; y: number; z: number },
  c: { x: number; y: number; z: number },
  dirX: number,
  dirZ: number,
  sag: number,
  t0: number,
  t1: number,
  seed: number,
  count: number
): void {
  const nx = -dirZ;
  const nz = dirX;
  for (let k = 0; k < count; k++) {
    const tt = (k + 0.5) / count;
    const tNorm = t0 + (t1 - t0) * tt;
    const px = a.x + (c.x - a.x) * tt;
    const pz = a.z + (c.z - a.z) * tt;
    const py = a.y + (c.y - a.y) * tt - Math.sin(tt * Math.PI) * sag;
    const hw = 0.15;
    const fh = 0.36 + 0.05 * Math.sin(k * 2.3 + seed);
    const hex = FLAG_PALETTE[(k + Math.round(seed * 7)) % FLAG_PALETTE.length]!;
    const col = new THREE.Color(hex);
    const flip = (k % 2 === 0 ? 1 : -1) * 0.2;
    const aL: [number, number, number] = [px - dirX * hw, py, pz - dirZ * hw];
    const bR: [number, number, number] = [px + dirX * hw, py - 0.03, pz + dirZ * hw];
    const bL: [number, number, number] = [px - dirX * hw + nx * flip, py - fh, pz - dirZ * hw + nz * flip];
    const bR2: [number, number, number] = [px + dirX * hw + nx * flip, py - fh - 0.03, pz + dirZ * hw + nz * flip];
    const n: [number, number, number] = [nx, 0, nz];
    const shade = col.clone().multiplyScalar(0.9 + 0.14 * Math.sin(k * 1.7));
    const ts = [tNorm, tNorm, tNorm, tNorm];
    const vs = [0, 0, 1, 1];
    rigTri(b, [aL, bR, bR2], n, shade, 1, ts, [vs[0]!, vs[1]!, vs[3]!], seed + k * 0.13);
    rigTri(b, [aL, bR2, bL], n, shade, 1, ts, [vs[0]!, vs[3]!, vs[2]!], seed + k * 0.13);
  }
}

function createBridgeRig(def: BridgeDef, seedOffset: number): { mesh: THREE.Mesh; mat: THREE.ShaderMaterial } {
  const b = newRigBuf();
  const rnd = mulberry32(5000 + def.index * 191 + seedOffset * 0);
  const spans = Math.max(2, Math.round(def.length / 3.1));
  const sideLat = BRIDGE_WIDTH * 0.5 + 0.3;
  for (const side of [-1, 1]) {
    const posts: { x: number; y: number; z: number }[] = [];
    for (let i = 0; i <= spans; i++) {
      const t = i / spans;
      const bx = def.startX + def.dirX * (t * def.length);
      const bz = def.startZ + def.dirZ * (t * def.length);
      const h = 1.28 + rnd() * 0.16;
      const lean = 0.05 + rnd() * 0.11;
      posts.push(rigPost(b, bx, bz, def.dirX, def.dirZ, side * sideLat, h, lean * side, rnd() * 9, t));
    }
    for (let i = 0; i < spans; i++) {
      const t0 = i / spans;
      const t1 = (i + 1) / spans;
      const spanLen = def.length / spans;
      rigRope(b, posts[i]!, posts[i + 1]!, 0.2, t0, t1, 1.3 + i * 0.7 + def.index);
      rigFlags(
        b,
        posts[i]!,
        posts[i + 1]!,
        def.dirX,
        def.dirZ,
        0.2,
        t0,
        t1,
        3.1 + i * 1.9 + def.index * 0.7,
        Math.max(2, Math.round(spanLen / 0.62))
      );
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(b.nrm, 3));
  geo.setAttribute('aColor', new THREE.Float32BufferAttribute(b.col, 3));
  geo.setAttribute('aWind', new THREE.Float32BufferAttribute(b.wind, 1));
  geo.setAttribute('aT', new THREE.Float32BufferAttribute(b.t, 1));
  geo.setAttribute('aV', new THREE.Float32BufferAttribute(b.v, 1));
  geo.setAttribute('aSeed', new THREE.Float32BufferAttribute(b.seed, 1));
  geo.setIndex(b.idx);
  geo.computeBoundingSphere();
  const mat = new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: {
      uClock: FROST_UNIFORMS.uClock,
      uCenter: FROST_UNIFORMS.uCenter,
      uIsletRadius: FROST_UNIFORMS.uIsletRadius,
      uBloom: FROST_UNIFORMS.uBloom,
      uWindDir: FROST_UNIFORMS.uWindDir,
      uWindStrength: FROST_UNIFORMS.uWindStrength,
      uFocus: FROST_UNIFORMS.uFocus,
      uProg: { value: 0 },
      uFrom: { value: def.from },
    },
    vertexShader: /* glsl */ `
      uniform float uClock[5];
      uniform vec2 uCenter[5];
      uniform float uIsletRadius[5];
      uniform float uBloom[5];
      uniform vec2 uWindDir;
      uniform float uWindStrength;
      uniform float uProg;
      uniform float uFrom;
      attribute float aWind;
      attribute float aT;
      attribute float aV;
      attribute float aSeed;
      attribute vec3 aColor;
      varying vec3 vCol;
      varying vec3 vNrm;
      varying vec3 vWPos;
      varying float vLb;
      float backOut(float t) {
        float c1 = 1.70158;
        float c3 = c1 + 1.0;
        float x = t - 1.0;
        return 1.0 + c3 * x * x * x + c1 * x * x;
      }
      void main() {
        vec3 p = position;
        vec3 n = normal;
        int idx = int(uFrom + 0.5);
        float d = distance(p.xz, uCenter[idx]);
        float b = uBloom[idx];
        float waveR = b * (uIsletRadius[idx] * 1.2 + 4.0);
        float lb = (1.0 - smoothstep(waveR - 1.8, waveR + 1.8, d)) * smoothstep(0.0, 0.08, b);
        float lt = uClock[idx] * lb;
        vec2 wd = normalize(uWindDir + vec2(0.00001, 0.0));
        if (aWind > 0.5) {
          float sw = sin(aSeed * 23.0 + aV * 2.2) * 0.06 + sin(aSeed * 11.0 + aV * 1.3) * 0.03;
          float lw = sin(lt * 3.2 + aSeed * 11.0 + aV * 2.0) * 0.16 + sin(lt * 6.1 + aSeed * 17.0 - aV * 1.2) * 0.05;
          p += n * (sw + lw) * aV;
          p.xz += wd * uWindStrength * (0.28 + 0.18 * sin(lt * 4.0 + aSeed * 7.0)) * aV;
          p.y += uWindStrength * 0.05 * aV;
        } else if (aWind < -0.5) {
          p.xz += wd * uWindStrength * 0.05 * sin(aSeed * 13.0 + lt * 1.7);
        }
        float localT = clamp((uProg - aT * 0.62) / 0.3, 0.0, 1.0);
        float rise = localT <= 0.0 ? 0.0 : backOut(localT);
        p.y += -(1.0 - rise) * 5.8;
        vCol = aColor;
        vNrm = normalize(n);
        vWPos = p;
        vLb = lb;
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uFocus;
      ${focusFadeGLSL}
      ${focusConeGLSL}
      varying vec3 vCol;
      varying vec3 vNrm;
      varying vec3 vWPos;
      varying float vLb;
      void main() {
        if (focusConeCut(vWPos, gl_FragCoord.xy)) discard;
        vec3 N = normalize(vNrm);
        if (!gl_FrontFacing) N = -N;
        vec3 L = normalize(vec3(-0.42, 0.74, 0.52));
        float diff = abs(dot(N, L));
        float lb = smoothstep(0.05, 0.9, vLb);
        vec3 dusk = vCol * vec3(0.84, 0.84, 0.96);
        vec3 dawn = vCol * vec3(1.08, 1.03, 0.95);
        vec3 base = mix(dusk, dawn, lb);
        vec3 col = base * (0.74 + 0.36 * diff + 0.08 * lb);
        col += vec3(1.0, 0.88, 0.7) * 0.07 * (0.35 + lb);
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  mat.customProgramCacheKey = () => 'frost_bridge_rig';
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = `frost_bridge_rig_${def.index}`;
  mesh.frustumCulled = false;
  mesh.visible = false;
  mesh.renderOrder = 2;
  mesh.userData.fadeNearFocus = true;
  return { mesh, mat };
}

function easeOutBack(t: number): number {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  const x = t - 1;
  return 1 + c3 * x * x * x + c1 * x * x;
}

export function createFrostBridges(defs: readonly BridgeDef[]): FrostBridgeView {
  const root = new THREE.Group();
  root.name = 'frost_bridges';
  const slabGeo = makeSlabGeometry();
  const states: BridgeState[] = [];
  const dummy = new THREE.Object3D();

  for (const def of defs) {
    const tiles: TileDef[] = [];
    const rnd = mulberry32(8300 + def.index * 233);
    const rowStep = 1.52;
    const rows = Math.max(4, Math.round(def.length / rowStep) + 1);
    const lanes = [-1.26, 0.02, 1.3];
    let idx = 0;
    for (let r = 0; r < rows; r++) {
      const t = rows === 1 ? 0.5 : r / (rows - 1);
      for (let li = 0; li < lanes.length; li++) {
        if ((r + li + def.index) % 7 === 0 && r > 0 && r < rows - 1) rnd();
        const lane = lanes[li]! + (rnd() - 0.5) * 0.26;
        const along = t * def.length + (rnd() - 0.5) * 0.34;
        const x = def.startX + def.dirX * along + def.nx * lane;
        const z = def.startZ + def.dirZ * along + def.nz * lane;
        const delay = Math.max(0, Math.min(0.62, t * 0.62 - 0.06)) + Math.abs(lane) * 0.025 + rnd() * 0.02;
        const sxz = 1.22 + rnd() * 0.3;
        tiles.push({
          x,
          z,
          yaw: def.index * 0.37 + rnd() * Math.PI * 2,
          scaleX: sxz,
          scaleY: 0.9 + rnd() * 0.35,
          scaleZ: sxz * (0.86 + rnd() * 0.26),
          delay,
          phase: r * 0.73 + li * 1.57 + def.index * 0.6 + rnd() * 0.6,
          idx: idx++,
        });
      }
    }
    const mat = createSlabMaterial(def);
    const mesh = new THREE.InstancedMesh(slabGeo, mat, tiles.length);
    mesh.count = tiles.length;
    mesh.frustumCulled = false;
    mesh.visible = false;
    mesh.renderOrder = 2;
    mesh.name = `frost_bridge_slabs_${def.index}`;
    root.add(mesh);
    const rig = createBridgeRig(def, 0);
    root.add(rig.mesh);
    states.push({
      def,
      mesh,
      mat,
      tiles,
      rig: rig.mesh,
      rigMat: rig.mat,
      open: false,
      progress: 0,
      animating: false,
      resolvers: [],
    });
  }

  const updateBridge = (st: BridgeState, localTime: number): void => {
    const active = st.open || st.progress > 0;
    st.mesh.visible = active;
    st.rig.visible = active;
    if (!active) return;
    for (const tile of st.tiles) {
      const localT = st.open ? 1 : Math.max(0, Math.min(1, (st.progress - tile.delay) / RISE_TILE_DUR));
      const eased = localT <= 0 ? 0 : easeOutBack(localT);
      const hover = Math.sin(localTime * 1.25 + tile.phase) * 0.045 * localT;
      const y = localT <= 0 ? -5.8 : -5.4 + (BRIDGE_DECK_Y + 5.4) * eased + hover;
      const scale = localT <= 0 ? 0.001 : 0.6 + 0.4 * eased;
      dummy.position.set(tile.x, y, tile.z);
      dummy.rotation.set(
        Math.sin(localTime * 0.85 + tile.phase) * 0.022,
        tile.yaw + Math.sin(localTime * 0.6 + tile.phase) * 0.05,
        Math.cos(localTime * 0.78 + tile.phase) * 0.022
      );
      dummy.scale.set(tile.scaleX * scale, tile.scaleY * scale, tile.scaleZ * scale);
      dummy.updateMatrix();
      st.mesh.setMatrixAt(tile.idx, dummy.matrix);
    }
    st.mesh.instanceMatrix.needsUpdate = true;
    st.mat.uniforms.uRipple!.value = st.open ? ((localTime * 0.22) % 1.3) - 0.15 : st.progress * 1.15;
    st.mat.uniforms.uLocalTime!.value = localTime;
    st.rigMat.uniforms.uProg!.value = st.open ? 1 : st.progress;
  };

  return {
    root,
    openBridge(index: number): Promise<void> {
      const st = states[index];
      if (!st) return Promise.resolve();
      if (st.open) return Promise.resolve();
      if (st.animating) {
        return new Promise((resolve) => {
          st.resolvers.push(resolve);
        });
      }
      st.animating = true;
      st.progress = 0;
      return new Promise((resolve) => {
        st.resolvers.push(resolve);
        updateBridge(st, 0);
      });
    },
    isOpen(index: number): boolean {
      return states[index]?.open ?? false;
    },
    reset(): void {
      for (const st of states) {
        st.open = false;
        st.progress = 0;
        st.animating = false;
        st.mesh.visible = false;
        st.rig.visible = false;
        const rs = st.resolvers.splice(0);
        for (const r of rs) r();
      }
    },
    update(dt: number, time: number): void {
      for (const st of states) {
        if (st.animating) {
          st.progress = Math.min(1, st.progress + dt / RISE_DURATION);
          if (st.progress >= 1) {
            st.animating = false;
            st.open = true;
            const rs = st.resolvers.splice(0);
            for (const r of rs) r();
          }
        }
        const clock = FROST_UNIFORMS.uClock.value[st.def.from] ?? 0;
        const localTime = st.open ? clock : time;
        updateBridge(st, localTime);
      }
    },
    setProgressDebug(index: number, progress: number, open: boolean): void {
      const st = states[index];
      if (!st) return;
      st.progress = Math.max(0, Math.min(1, progress));
      st.open = open;
      st.animating = false;
      const clock = FROST_UNIFORMS.uClock.value[st.def.from] ?? 0;
      updateBridge(st, open ? clock : 0);
    },
  };
}
