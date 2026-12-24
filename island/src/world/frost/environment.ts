import * as THREE from 'three';
import { FROST_ISLET_DEFS, FROST_LANDMARKS, boundaryRadius } from './layout.ts';
import {
  FROST_COLORS,
  FROST_UNIFORMS,
  frostBloomUniformDecl,
  frostFunctions,
  frostNoiseGLSL,
  glslHex,
} from './uniforms.ts';
import { mulberry32 } from '../noise.ts';
import { createFrostToonMaterial } from './toon.ts';

export const FROST_CLOUD_Y = -24;
const ROUTE_CX = 18;
const ROUTE_CZ = -4;

export interface FrostEnvironmentView {
  root: THREE.Group;
}

function hashf(a: number, b: number): number {
  let h = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function createBackdrop(): { mesh: THREE.Mesh; mat: THREE.ShaderMaterial } {
  const geo = new THREE.PlaneGeometry(560, 203, 1, 1);
  const mat = new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    depthWrite: false,
    depthTest: false,
    fog: false,
    uniforms: {
      uSkyBloom: FROST_UNIFORMS.uSkyBloom,
      uSkyTime: FROST_UNIFORMS.uSkyTime,
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uSkyBloom;
      uniform float uSkyTime;
      varying vec2 vUv;
      ${frostNoiseGLSL}
      float ridge(float x, float base, float amp, float seed) {
        float n = frostFbm(vec2(x * 11.0 + seed * 4.1, seed * 1.7));
        float peaks = pow(max(0.0, sin(x * (7.0 + seed * 1.7) + seed * 2.3)), 1.6) * 0.46
          + pow(max(0.0, sin(x * (17.0 + seed * 4.0) + 1.7)), 2.4) * 0.25
          + pow(max(0.0, sin(x * (37.0 + seed * 3.0) + 4.2)), 3.5) * 0.11;
        return base + amp * (peaks + (n - 0.5) * 0.55);
      }
      vec3 peaksLayer(float x, float y, float base, float amp, float seed, vec3 litCol, vec3 shadeCol, vec3 snowCol, vec3 snowShade) {
        float h = ridge(x, base, amp, seed);
        float inside = smoothstep(h + 0.0012, h - 0.0012, y);
        if (inside < 0.5) return vec3(-1.0);
        float dh = ridge(x + 0.006, base, amp, seed) - ridge(x - 0.006, base, amp, seed);
        float lit = smoothstep(-0.006, 0.006, -dh);
        float facet = 0.5 + 0.5 * sin(x * 130.0 + y * 170.0 + seed * 7.0 + frostNoise(vec2(x * 40.0, y * 55.0)) * 4.0);
        vec3 rock = mix(shadeCol, litCol, clamp(lit * 0.75 + facet * 0.3, 0.0, 1.0));
        float depth = clamp((h - y) / max(amp * 1.4, 0.01), 0.0, 1.0);
        rock *= 0.86 + 0.22 * frostNoise(vec2(x * 120.0 + seed * 9.0, y * 160.0));
        float capH = amp * 0.36;
        float capLine = h - capH * (0.78 + 0.36 * frostFbm(vec2(x * 30.0 + seed * 5.0, seed * 2.0)));
        float cap = smoothstep(capLine - 0.012, capLine + 0.016, y);
        vec3 snow = mix(snowShade, snowCol, clamp(lit * 0.8 + facet * 0.25, 0.0, 1.0));
        rock = mix(rock, snow, cap * 0.92);
        // bright rim along the silhouette
        float rim = 1.0 - smoothstep(0.0, 0.02, h - y);
        rock = mix(rock, snowCol, rim * 0.35 * (0.4 + 0.6 * lit));
        rock = mix(rock, shadeCol * 0.86, depth * 0.45);
        return rock;
      }
      void main() {
        vec2 uv = vUv;
        float x = uv.x;
        float y = clamp((uv.y - 0.82) / 0.18, 0.0, 1.0);
        float b = uSkyBloom;

        // ---- sky gradient: cool grey-violet dusk to warm peach dawn ----
        vec3 horizonDusk = ${glslHex(0xaaa6ca)};
        vec3 lowDusk = ${glslHex(0x8285b0)};
        vec3 midDusk = ${glslHex(0x626a98)};
        vec3 topDusk = ${glslHex(0x4a5284)};
        vec3 horizonDawn = ${glslHex(0xffcfa8)};
        vec3 lowDawn = ${glslHex(0xff9e79)};
        vec3 midDawn = ${glslHex(0xc47aa6)};
        vec3 topDawn = ${glslHex(0x3f56a8)};
        vec3 horizon = mix(horizonDusk, horizonDawn, b);
        vec3 low = mix(lowDusk, lowDawn, b);
        vec3 mid = mix(midDusk, midDawn, b);
        vec3 top = mix(topDusk, topDawn, b);
        vec3 sky = mix(horizon, low, smoothstep(0.32, 0.46, y));
        sky = mix(sky, mid, smoothstep(0.46, 0.68, y));
        sky = mix(sky, top, smoothstep(0.68, 0.95, y));

        // stars near the top
        vec2 st = floor(uv * vec2(160.0, 100.0));
        float star = step(0.996, frostHash21(st)) * smoothstep(0.7, 0.9, y);
        sky += vec3(0.9, 0.92, 1.0) * star * mix(0.5, 0.25, b);

        // low sun glow behind the peaks on the left
        vec2 sunPos = vec2(0.3, 0.36);
        float sd = length((uv - sunPos) * vec2(1.0, 2.2));
        float sunGlow = exp(-sd * sd * 22.0) * 0.45 + exp(-sd * sd * 120.0) * 0.55;
        sky += mix(${glslHex(0xa8b4e4)}, ${glslHex(0xffeccc)}, b) * sunGlow * mix(0.2, 0.75, b);

        // a few wispy high clouds
        float cl = frostFbm(vec2(x * 4.2 + uSkyTime * 0.014, y * 12.0 + 1.3));
        float cloud = smoothstep(0.68, 0.9, cl) * smoothstep(0.5, 0.72, y);
        vec3 cloudCol = mix(mix(${glslHex(0x6c76a6)}, ${glslHex(0xe8a8b8)}, b), mix(${glslHex(0xb4bada)}, ${glslHex(0xffe4d0)}, b), smoothstep(0.4, 0.8, cl));
        sky = mix(sky, cloudCol, cloud * 0.1);

        // ---- aurora curtains: still when stopped, flowing when healed ----
        float flow = uSkyTime;
        float skyAurora = 0.0;
        vec3 auroraCol = vec3(0.0);
        for (int k = 0; k < 4; k++) {
          float fk = float(k);
          float bx = 0.1 + fk * 0.21;
          float wave = sin(x * (10.0 + fk * 1.4) + flow * (0.45 + 0.14 * fk) + fk * 1.9)
            + 0.5 * sin(x * 23.0 - flow * (0.6 + 0.2 * fk) + fk * 4.1);
          float band = sin((x - bx) * 7.5 + wave * 1.35 + fk * 2.1) * 0.5 + 0.5;
          float curtain = pow(band, 4.5);
          float vertical = smoothstep(0.54 + fk * 0.04, 0.66 + fk * 0.04, y) * (1.0 - smoothstep(0.95, 1.04, y));
          float streak = 0.5 + 0.5 * sin(x * 110.0 + flow * (0.9 + 0.3 * fk) + sin(y * 26.0 + flow * 0.7) * 2.4 + fk * 5.0);
          float a = curtain * vertical * (0.45 + 0.55 * streak) * (0.36 - 0.04 * fk);
          vec3 ac = k == 0 ? ${glslHex(0x46e2c6)} : (k == 1 ? ${glslHex(0x6fa8ff)} : (k == 2 ? ${glslHex(0x9472ff)} : ${glslHex(0xff7fb2)}));
          skyAurora += a;
          auroraCol += ac * a;
        }
        sky += auroraCol * mix(0.28, 0.55, b);
        sky += vec3(0.02, 0.02, 0.04) * skyAurora;

        // ---- cloud sea and foothills ----
        vec2 ccp = vec2(x * 5.6 + uSkyTime * 0.012, y * 15.0);
        float cf1 = frostFbm(ccp + vec2(2.0, 5.0));
        float cf2 = frostFbm(ccp * vec2(2.3, 2.1) + vec2(8.0, 1.0) - vec2(uSkyTime * 0.008, 0.0));
        float cf3 = frostFbm(ccp * vec2(4.2, 3.4) + vec2(1.0, 6.0));
        float billow = cf1 * 0.52 + cf2 * 0.32 + cf3 * 0.16;
        float cloudTop = 0.22 + 0.11 * (billow - 0.5) + 0.025 * sin(x * 17.0 + cf1 * 5.0);
        float cloudMask = smoothstep(cloudTop + 0.02, cloudTop - 0.045, y);
        vec3 cLit = mix(${glslHex(0xb2b4d0)}, ${glslHex(0xfff1e2)}, b);
        vec3 cShade = mix(${glslHex(0x7379a2)}, ${glslHex(0xc9a8ce)}, b);
        vec3 cDeep = mix(${glslHex(0x5a608a)}, ${glslHex(0x9a88b8)}, b);
        vec3 sea = mix(cShade, cLit, smoothstep(0.36, 0.78, billow));
        sea = mix(sea, cDeep, smoothstep(0.35, 0.05, y) * 0.5);
        sea = mix(sea, horizon, smoothstep(0.26, 0.42, y) * 0.32);
        sea += cLit * smoothstep(0.045, 0.0, abs(y - cloudTop)) * 0.35;

        // ---- distant snow peaks in three ranges ----
        vec3 farLit = mix(${glslHex(0x5c6c9e)}, ${glslHex(0xae90b0)}, b);
        vec3 farShade = mix(${glslHex(0x344272)}, ${glslHex(0x5e5a90)}, b);
        vec3 farSnow = mix(${glslHex(0xc2cde8)}, ${glslHex(0xffd6bc)}, b);
        vec3 farSnowSh = mix(${glslHex(0x8494c0)}, ${glslHex(0xa488b4)}, b);
        vec3 midLit = mix(${glslHex(0x4d5d90)}, ${glslHex(0x947ca8)}, b);
        vec3 midShade = mix(${glslHex(0x2c3a6a)}, ${glslHex(0x4c4a84)}, b);
        vec3 midSnow = mix(${glslHex(0xb8c6e4)}, ${glslHex(0xffc8ac)}, b);
        vec3 midSnowSh = mix(${glslHex(0x7686b6)}, ${glslHex(0x9c7fb0)}, b);
        vec3 nearLit = mix(${glslHex(0x42528a)}, ${glslHex(0x7c6a9c)}, b);
        vec3 nearShade = mix(${glslHex(0x253260)}, ${glslHex(0x3d3d76)}, b);
        vec3 nearSnow = mix(${glslHex(0xa8b8de)}, ${glslHex(0xffbea4)}, b);
        vec3 nearSnowSh = mix(${glslHex(0x6c7cae)}, ${glslHex(0x9074a6)}, b);

        vec3 col = sky;
        vec3 f = peaksLayer(x, y, 0.3, 0.58, 1.3, farLit, farShade, farSnow, farSnowSh);
        if (f.r >= 0.0) col = mix(f, horizon, 0.05);
        vec3 m = peaksLayer(x + 0.06, y, 0.25, 0.5, 3.7, midLit, midShade, midSnow, midSnowSh);
        if (m.r >= 0.0) col = mix(m, horizon, 0.02);
        float nearMask = 1.0 - smoothstep(0.4, 0.64, x) + smoothstep(0.76, 0.92, x);
        vec3 n = peaksLayer(x * 1.0 - 0.12, y, 0.18, 0.46, 6.2, nearLit, nearShade, nearSnow, nearSnowSh);
        if (n.r >= 0.0 && nearMask > 0.02) col = mix(col, n, clamp(nearMask, 0.0, 1.0));

        // aurora glow spills softly over the upper sky and the highest ridges
        col += auroraCol * mix(0.16, 0.38, b) * smoothstep(0.42, 0.8, y);

        if (cloudMask > 0.01) col = mix(col, sea, cloudMask);
        col = mix(col, cDeep, smoothstep(0.16, 0.0, y) * 0.45);

        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  mat.customProgramCacheKey = () => 'frost_backdrop';
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'frost_backdrop';
  mesh.frustumCulled = false;
  mesh.renderOrder = -10;
  mesh.matrixAutoUpdate = false;
  return { mesh, mat };
}

function createCloudSea(quality: 'high' | 'low'): THREE.Mesh {
  const geo = new THREE.PlaneGeometry(520, 520, 1, 1);
  geo.rotateX(-Math.PI / 2);
  geo.translate(ROUTE_CX, FROST_CLOUD_Y, ROUTE_CZ);
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      uSkyBloom: FROST_UNIFORMS.uSkyBloom,
      uSkyTime: FROST_UNIFORMS.uSkyTime,
    },
    fog: false,
    vertexShader: /* glsl */ `
      varying vec3 vWPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uSkyBloom;
      uniform float uSkyTime;
      varying vec3 vWPos;
      ${frostNoiseGLSL}
      void main() {
        vec2 p = vWPos.xz;
        float b = uSkyBloom;
        vec2 drift = vec2(uSkyTime * 0.32, uSkyTime * 0.14);
        float n1 = frostFbm(p * 0.045 + drift * 0.045 + vec2(2.1, 5.3));
        float n2 = frostFbm(frostRot2(p * 0.07) - drift * 0.03 + vec2(7.2, 1.4));
        float n3 = frostNoise(p * 0.16 + drift * 0.08);
        float billow = n1 * 0.58 + n2 * 0.32 + n3 * 0.1;
        vec3 lit = mix(${glslHex(0xb4b5d2)}, ${glslHex(0xfff2e6)}, b);
        vec3 mid = mix(${glslHex(0x8d92b8)}, ${glslHex(0xe6c8da)}, b);
        vec3 shade = mix(${glslHex(0x6c729c)}, ${glslHex(0xa896c8)}, b);
        vec3 col = mix(shade, mid, smoothstep(0.32, 0.62, billow));
        col = mix(col, lit, smoothstep(0.55, 0.82, billow) * (0.7 + 0.3 * n2));
        col *= 0.92 + 0.14 * n3;
        float dist = distance(cameraPosition.xz, vWPos.xz);
        vec3 haze = mix(${glslHex(0x9a9cbe)}, ${glslHex(0xf3d2c4)}, b);
        col = mix(col, haze, smoothstep(28.0, 48.0, dist) * 0.8);
        float vis = 1.0 - smoothstep(44.0, 58.0, dist);
        if (vis < 0.01) discard;
        gl_FragColor = vec4(col, vis);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  mat.customProgramCacheKey = () => 'frost_cloud_sea';
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'frost_cloud_sea';
  mesh.renderOrder = -6;
  mesh.frustumCulled = false;
  return mesh;
}

function createPeaks(quality: 'high' | 'low'): THREE.Mesh {
  const rnd = mulberry32(9241);
  const pos: number[] = [];
  const cols: number[] = [];
  const idx: number[] = [];
  const cRock = new THREE.Color(0x66729c);
  const cRockLit = new THREE.Color(0x8b90bc);
  const cShade = new THREE.Color(0x444f7e);
  const cSnow = new THREE.Color(0xd6e0f2);
  const cSnowWarm = new THREE.Color(0xffe4d2);

  const pushTri = (
    a: [number, number, number],
    b: [number, number, number],
    c: [number, number, number],
    col: THREE.Color
  ): void => {
    const start = pos.length / 3;
    pos.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
    for (let k = 0; k < 3; k++) cols.push(col.r, col.g, col.b);
    idx.push(start, start + 1, start + 2);
  };

  const count = quality === 'high' ? 14 : 8;
  const peaks: { x: number; z: number; R: number; H: number; seed: number }[] = [];
  for (let i = 0; i < 90 && peaks.length < count; i++) {
    const ang = rnd() * Math.PI * 2;
    const ring = i < count ? 76 + rnd() * 26 : 88 + rnd() * 52;
    const x = ROUTE_CX + Math.cos(ang) * ring;
    const z = ROUTE_CZ + Math.sin(ang) * ring * 0.9;
    let ok = true;
    for (const d of FROST_ISLET_DEFS) {
      if (Math.hypot(x - d.x, z - d.z) < d.radius + 22) ok = false;
    }
    if (!ok) continue;
    const R = 13 + rnd() * 16;
    const H = 18 + rnd() * 24;
    peaks.push({ x, z, R, H, seed: rnd() * 9 });
    void boundaryRadius;
  }

  for (const pk of peaks) {
    const sides = 9;
    const rings = 4;
    const baseY = FROST_CLOUD_Y - 2;
    const ringsPts: [number, number, number][][] = [];
    for (let r = 0; r <= rings; r++) {
      const t = r / rings;
      const rr = pk.R * Math.pow(1 - t, 0.72) * (1 + 0.12 * Math.sin(r * 2.1 + pk.seed));
      const yy = baseY + pk.H * Math.pow(t, 1.12);
      const row: [number, number, number][] = [];
      for (let s = 0; s < sides; s++) {
        const a = (s / sides) * Math.PI * 2 + pk.seed;
        const lump = 1 + 0.16 * Math.sin(a * 3 + pk.seed * 2.0 + r) + 0.08 * Math.sin(a * 5 - pk.seed + r * 2.0);
        row.push([
          pk.x + Math.cos(a) * rr * lump,
          yy + (r === rings ? 0 : (rnd() - 0.5) * 1.5),
          pk.z + Math.sin(a) * rr * lump,
        ]);
      }
      ringsPts.push(row);
    }
    const apex: [number, number, number] = [
      pk.x + Math.sin(pk.seed) * 1.2,
      baseY + pk.H * 1.03,
      pk.z + Math.cos(pk.seed) * 1.2,
    ];
    for (let r = 0; r < rings; r++) {
      for (let s = 0; s < sides; s++) {
        const s1 = (s + 1) % sides;
        const t = (r + 0.5) / rings;
        const lit = Math.sin(s * 1.9 + pk.seed) > 0.15;
        const base = (lit ? cRockLit : cRock).clone().lerp(cShade, t * 0.55);
        base.multiplyScalar(0.9 + 0.18 * rnd());
        pushTri(ringsPts[r]![s]!, ringsPts[r]![s1]!, ringsPts[r + 1]![s1]!, base);
        pushTri(ringsPts[r]![s]!, ringsPts[r + 1]![s1]!, ringsPts[r + 1]![s]!, base);
      }
    }
    for (let s = 0; s < sides; s++) {
      const s1 = (s + 1) % sides;
      const snowCol = rnd() < 0.4 ? cSnowWarm : cSnow;
      pushTri(ringsPts[rings]![s]!, ringsPts[rings]![s1]!, apex, snowCol);
    }
    // snow shoulders lower down on the sunlit side
    for (let k = 0; k < 4; k++) {
      const s = Math.floor(rnd() * sides);
      const r = 2 + Math.floor(rnd() * 2);
      const p0 = ringsPts[r]![s]!;
      const p1 = ringsPts[r]![(s + 1) % sides]!;
      const p2 = ringsPts[r - 1]![(s + 1) % sides]!;
      pushTri(
        [p0[0] * 0.985 + apex[0] * 0.015, p0[1] + 0.1, p0[2] * 0.985 + apex[2] * 0.015],
        [p1[0], p1[1] + 0.05, p1[2]],
        [p2[0], p2[1], p2[2]],
        cSnow.clone().multiplyScalar(0.92)
      );
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const mat = createFrostToonMaterial({
    vertexColors: true,
    flatShading: true,
    islet: -1,
    skyTint: true,
    rim: 0.22,
    snowDust: 0.0,
    fog: false,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'frost_distant_peaks';
  mesh.frustumCulled = false;
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  return mesh;
}

function createMistSheet(
  y: number,
  colorA: number,
  colorB: number,
  alpha: number,
  scale: number,
  drift: number,
  seed: number
): THREE.Mesh {
  const geo = new THREE.PlaneGeometry(420, 420, 1, 1);
  geo.rotateX(-Math.PI / 2);
  geo.translate(ROUTE_CX, y, ROUTE_CZ);
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    fog: false,
    uniforms: {
      uSkyBloom: FROST_UNIFORMS.uSkyBloom,
      uSkyTime: FROST_UNIFORMS.uSkyTime,
      uAlpha: { value: alpha },
      uScale: { value: scale },
      uDrift: { value: drift },
      uSeed: { value: seed },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uSkyBloom;
      uniform float uSkyTime;
      uniform float uAlpha;
      uniform float uScale;
      uniform float uDrift;
      uniform float uSeed;
      varying vec3 vWPos;
      ${frostNoiseGLSL}
      void main() {
        vec2 p = vWPos.xz * uScale + vec2(uSeed * 3.7, uSeed * 1.9);
        vec2 dr = vec2(uSkyTime * uDrift, uSkyTime * uDrift * 0.55);
        float n = frostFbm(frostRot2(p + dr) * 1.2) * 0.6 + frostFbm(p * 2.3 - dr * 1.5) * 0.4;
        float cloud = smoothstep(0.46, 0.82, n);
        float distCam = distance(cameraPosition.xz, vWPos.xz);
        float regionFade = 1.0 - smoothstep(36.0, 56.0, distCam);
        float innerFade = smoothstep(10.0, 26.0, distCam);
        float a = cloud * uAlpha * regionFade * innerFade;
        if (a < 0.004) discard;
        vec3 cA = mix(${glslHex(colorA)}, ${glslHex(0xb8a8d4)}, uSkyBloom * 0.5);
        vec3 cB = mix(${glslHex(colorB)}, ${glslHex(0xffead8)}, uSkyBloom);
        vec3 col = mix(cA, cB, smoothstep(0.3, 0.8, n));
        gl_FragColor = vec4(col, a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  mat.customProgramCacheKey = () => `frost_mist_${y}`;
  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = 1;
  mesh.name = 'frost_mist';
  return mesh;
}

function createSnow(quality: 'high' | 'low'): THREE.Points {
  const rnd = mulberry32(7133);
  const perIslet = quality === 'high' ? 230 : 120;
  const count = perIslet * FROST_ISLET_DEFS.length;
  const pos = new Float32Array(count * 3);
  const seed = new Float32Array(count * 3);
  const islet = new Float32Array(count);
  let n = 0;
  for (let i = 0; i < FROST_ISLET_DEFS.length; i++) {
    const d = FROST_ISLET_DEFS[i]!;
    for (let k = 0; k < perIslet; k++) {
      const a = rnd() * Math.PI * 2;
      const rr = Math.sqrt(rnd()) * d.radius * 1.08;
      const x = d.x + Math.cos(a) * rr;
      const z = d.z + Math.sin(a) * rr;
      const y = 0.4 + rnd() * 13.0;
      pos[n * 3] = x;
      pos[n * 3 + 1] = y;
      pos[n * 3 + 2] = z;
      seed[n * 3] = rnd();
      seed[n * 3 + 1] = rnd();
      seed[n * 3 + 2] = rnd();
      islet[n] = i;
      n++;
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 3));
  geo.setAttribute('aIslet', new THREE.BufferAttribute(islet, 1));
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    fog: false,
    uniforms: {
      uTime: FROST_UNIFORMS.uTime,
      uClock: FROST_UNIFORMS.uClock,
      uCenter: FROST_UNIFORMS.uCenter,
      uIsletRadius: FROST_UNIFORMS.uIsletRadius,
      uBloom: FROST_UNIFORMS.uBloom,
      uWindDir: FROST_UNIFORMS.uWindDir,
      uWindStrength: FROST_UNIFORMS.uWindStrength,
    },
    vertexShader: /* glsl */ `
      uniform float uClock[5];
      uniform vec2 uCenter[5];
      uniform float uIsletRadius[5];
      uniform float uBloom[5];
      uniform vec2 uWindDir;
      uniform float uWindStrength;
      attribute vec3 aSeed;
      attribute float aIslet;
      varying float vAlpha;
      varying float vSeed;
      varying float vTwinkle;
      void main() {
        int idx = int(aIslet + 0.5);
        float d = distance(position.xz, uCenter[idx]);
        float b = uBloom[idx];
        float waveR = b * (uIsletRadius[idx] * 1.2 + 4.0);
        float lb = (1.0 - smoothstep(waveR - 1.8, waveR + 1.8, d)) * smoothstep(0.0, 0.08, b);
        float lt = uClock[idx] * lb;
        float H = 13.0;
        float speed = 0.5 + aSeed.x * 0.55;
        float baseY = position.y - 0.4;
        float y = 0.4 + mod(baseY - lt * speed + 130.0, H);
        float f1 = 0.55 + aSeed.y * 0.6;
        float swayX = (sin(lt * f1 + aSeed.z * 31.0) - sin(aSeed.z * 31.0)) * (0.35 + 0.45 * aSeed.x) * 1.0;
        float swayZ = (cos(lt * (0.45 + aSeed.z * 0.5) + aSeed.y * 27.0) - cos(aSeed.y * 27.0)) * (0.3 + 0.35 * aSeed.z);
        vec3 p = position;
        p.y = y;
        p.x += swayX;
        p.z += swayZ;
        float windDrift = uWindStrength * (0.8 + 2.6 * aSeed.z);
        p.x += uWindDir.x * windDrift * sin(lt * 0.4 + aSeed.y * 12.0) * 1.0;
        p.z += uWindDir.y * windDrift * sin(lt * 0.4 + aSeed.y * 12.0) * 1.0;
        vec4 mv = viewMatrix * vec4(p, 1.0);
        float dist = max(1.0, -mv.z);
        gl_PointSize = clamp((4.2 + aSeed.z * 5.0) * (17.0 / dist), 1.3, 9.5);
        vAlpha = smoothstep(0.0, 0.35, y) * (1.0 - smoothstep(H - 1.4, H, y)) * (0.55 + 0.4 * aSeed.x);
        vSeed = aSeed.y;
        vTwinkle = 0.75 + 0.25 * sin(lt * 1.7 + aSeed.x * 40.0);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uSkyTime;
      varying float vAlpha;
      varying float vSeed;
      varying float vTwinkle;
      void main() {
        vec2 q = gl_PointCoord - 0.5;
        float a0 = vSeed * 6.2831;
        vec2 r = vec2(q.x * cos(a0) - q.y * sin(a0), q.x * sin(a0) + q.y * cos(a0));
        float dCore = length(q);
        float dStar = length(r * vec2(1.0, 2.4));
        float flake = (1.0 - smoothstep(0.12, 0.42, dCore)) * 0.85 + (1.0 - smoothstep(0.05, 0.16, dStar)) * 0.35;
        float alpha = clamp(flake, 0.0, 1.0) * vAlpha * vTwinkle;
        if (alpha < 0.012) discard;
        vec3 col = mix(${glslHex(0xf4f8ff)}, ${glslHex(0xd0dcf4)}, vSeed);
        gl_FragColor = vec4(col, alpha * 0.86);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  mat.customProgramCacheKey = () => 'frost_snowfall';
  const pts = new THREE.Points(geo, mat);
  pts.frustumCulled = false;
  pts.renderOrder = 6;
  pts.name = 'frost_snowfall';
  return pts;
}

function createWindStreaks(quality: 'high' | 'low'): THREE.Mesh {
  const rnd = mulberry32(3751);
  const perIslet = quality === 'high' ? 124 : 56;
  const pos: number[] = [];
  const corner: number[] = [];
  const seed: number[] = [];
  const meta: number[] = [];
  const idx: number[] = [];
  let v = 0;
  for (let i = 0; i < FROST_ISLET_DEFS.length; i++) {
    const d = FROST_ISLET_DEFS[i]!;
    for (let k = 0; k < perIslet; k++) {
      const a = rnd() * Math.PI * 2;
      const rr = Math.sqrt(rnd()) * d.radius * 0.94;
      const x = d.x + Math.cos(a) * rr;
      const z = d.z + Math.sin(a) * rr;
      const y = 0.16 + rnd() * 0.8;
      const sd = rnd();
      const len = 0.55 + rnd() * 0.95;
      const width = 0.07 + rnd() * 0.09;
      const cu = [-1, 1, 1, -1];
      const cv = [-1, -1, 1, 1];
      for (let c = 0; c < 4; c++) {
        pos[v * 3] = x;
        pos[v * 3 + 1] = y;
        pos[v * 3 + 2] = z;
        corner[v * 2] = cu[c]!;
        corner[v * 2 + 1] = cv[c]!;
        seed[v * 3] = sd;
        seed[v * 3 + 1] = len;
        seed[v * 3 + 2] = width;
        meta[v] = i;
        v++;
      }
      const b = v - 4;
      idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('aCorner', new THREE.Float32BufferAttribute(corner, 2));
  geo.setAttribute('aSeed', new THREE.Float32BufferAttribute(seed, 3));
  geo.setAttribute('aIslet', new THREE.Float32BufferAttribute(meta, 1));
  geo.setIndex(idx);
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    fog: false,
    uniforms: {
      uTime: FROST_UNIFORMS.uTime,
      uWindDir: FROST_UNIFORMS.uWindDir,
      uWindStrength: FROST_UNIFORMS.uWindStrength,
      uCenter: FROST_UNIFORMS.uCenter,
      uIsletRadius: FROST_UNIFORMS.uIsletRadius,
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform vec2 uWindDir;
      uniform float uWindStrength;
      uniform vec2 uCenter[5];
      uniform float uIsletRadius[5];
      attribute vec2 aCorner;
      attribute vec3 aSeed;
      attribute float aIslet;
      varying vec2 vUv;
      varying float vAlpha;
      varying float vSeed;
      void main() {
        int idx = int(aIslet + 0.5);
        vec2 center = uCenter[idx];
        float R = uIsletRadius[idx] * 1.02;
        vec2 rel = position.xz - center;
        vec2 dir = normalize(uWindDir + vec2(0.00001, 0.0));
        vec2 perp = vec2(-dir.y, dir.x);
        float speed = 7.0 + aSeed.x * 5.5;
        float along = dot(rel, dir);
        float across = dot(rel, perp);
        float span = R * 2.2;
        along = mod(along + R * 1.1 + uTime * speed, span) - R * 1.1;
        float radial = length(vec2(along, across));
        vec3 base = vec3(center.x + dir.x * along + perp.x * across, position.y + 0.16 * sin(uTime * 2.3 + aSeed.x * 18.0), center.y + dir.y * along + perp.y * across);
        float taper = 1.0 - smoothstep(0.72, 1.04, radial / R);
        float len = aSeed.y * (0.7 + 0.5 * uWindStrength);
        float wid = aSeed.z;
        vec3 wp = base + vec3(dir.x, 0.0, dir.y) * aCorner.x * len + vec3(perp.x, 0.0, perp.y) * aCorner.y * wid;
        vUv = aCorner * 0.5 + 0.5;
        vSeed = aSeed.x;
        vAlpha = taper * uWindStrength * smoothstep(0.0, 0.08, uWindStrength);
        gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec2 vUv;
      varying float vAlpha;
      varying float vSeed;
      void main() {
        float across = 1.0 - smoothstep(0.0, 0.5, abs(vUv.y - 0.5) * 2.0);
        float along = smoothstep(0.0, 0.22, vUv.x) * (1.0 - smoothstep(0.66, 1.0, vUv.x));
        float n = 0.65 + 0.35 * sin(vUv.x * 13.0 + vSeed * 30.0 + vUv.y * 5.0);
        float soft = smoothstep(0.02, 0.35, across * along);
        float a = soft * vAlpha * n * 0.45;
        if (a < 0.008) discard;
        vec3 col = mix(vec3(0.8, 0.88, 1.0), vec3(1.0, 0.97, 0.93), vSeed * 0.5);
        gl_FragColor = vec4(col, a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  mat.customProgramCacheKey = () => 'frost_wind_streaks';
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 6;
  mesh.name = 'frost_wind_streaks';
  return mesh;
}

function createSteamPuffs(quality: 'high' | 'low'): THREE.Mesh {
  const centers: { x: number; y: number; z: number; islet: number; r: number; always: number; rise: number }[] = [
    {
      x: FROST_LANDMARKS.footprint.x,
      y: 0.15,
      z: FROST_LANDMARKS.footprint.z,
      islet: 0,
      r: 0.85,
      always: 1,
      rise: 3.0,
    },
    { x: FROST_LANDMARKS.shrine.x, y: 0.2, z: FROST_LANDMARKS.shrine.z, islet: 1, r: 0.7, always: 0, rise: 2.6 },
    {
      x: FROST_LANDMARKS.waterfall.x,
      y: 0.4,
      z: FROST_LANDMARKS.waterfall.z + 2.0,
      islet: 3,
      r: 2.2,
      always: 0,
      rise: 4.2,
    },
  ];
  const puffs = quality === 'high' ? 7 : 4;
  const total = centers.length * puffs;
  const pos = new Float32Array(total * 4 * 3);
  const corner = new Float32Array(total * 4 * 2);
  const meta = new Float32Array(total * 4 * 4);
  const idx: number[] = [];
  let v = 0;
  for (let c = 0; c < centers.length; c++) {
    const s = centers[c]!;
    for (let p = 0; p < puffs; p++) {
      const phase = p / puffs + hashf(c + p * 7, 3) * 0.16;
      const sd = hashf(c * 3 + p, 11);
      const ox = (hashf(c * 5 + p, 23) - 0.5) * s.r * 1.3;
      const oz = (hashf(c * 7 + p, 29) - 0.5) * s.r * 1.3;
      for (let k = 0; k < 4; k++) {
        pos[v * 3] = s.x + ox;
        pos[v * 3 + 1] = s.y;
        pos[v * 3 + 2] = s.z + oz;
        corner[v * 2] = k === 0 || k === 3 ? -1 : 1;
        corner[v * 2 + 1] = k < 2 ? -1 : 1;
        meta[v * 4] = s.islet;
        meta[v * 4 + 1] = phase;
        meta[v * 4 + 2] = sd;
        meta[v * 4 + 3] = s.always * 100 + s.rise;
        v++;
      }
      const b = v - 4;
      idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('aCorner', new THREE.Float32BufferAttribute(corner, 2));
  geo.setAttribute('aMeta', new THREE.Float32BufferAttribute(meta, 4));
  geo.setIndex(idx);
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    fog: false,
    uniforms: {
      uTime: FROST_UNIFORMS.uTime,
      uClock: FROST_UNIFORMS.uClock,
      uCenter: FROST_UNIFORMS.uCenter,
      uIsletRadius: FROST_UNIFORMS.uIsletRadius,
      uBloom: FROST_UNIFORMS.uBloom,
    },
    vertexShader: /* glsl */ `
      uniform float uClock[5];
      uniform vec2 uCenter[5];
      uniform float uIsletRadius[5];
      uniform float uBloom[5];
      attribute vec2 aCorner;
      attribute vec4 aMeta;
      varying vec2 vUv;
      varying float vAlpha;
      varying float vSeed;
      varying float vWarm;
      void main() {
        int idx = int(aMeta.x + 0.5);
        float isAlways = step(50.0, aMeta.w);
        float riseDist = aMeta.w - isAlways * 100.0;
        float d = distance(position.xz, uCenter[idx]);
        float b = uBloom[idx];
        float waveR = b * (uIsletRadius[idx] * 1.2 + 4.0);
        float lb = isAlways > 0.5 ? 1.0 : (1.0 - smoothstep(waveR - 1.8, waveR + 1.8, d)) * smoothstep(0.0, 0.08, b);
        float lt = uClock[idx] * (isAlways > 0.5 ? 1.0 : lb);
        float phase = aMeta.y;
        float t = fract(lt * 0.13 + phase);
        float size = (0.5 + t * 1.35) * (1.05 + aMeta.z * 0.45);
        vec3 center = position + vec3(sin(t * 3.0 + aMeta.z * 9.0) * 0.45, 0.25 + t * riseDist, cos(t * 2.4 + aMeta.z * 7.0) * 0.4);
        vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
        vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
        vec3 wp = center + right * aCorner.x * size + up * aCorner.y * size;
        vUv = aCorner * 0.5 + 0.5;
        vSeed = aMeta.z;
        vWarm = isAlways;
        vAlpha = (isAlways > 0.5 ? 1.0 : lb) * smoothstep(0.0, 0.2, t) * (1.0 - smoothstep(0.62, 1.0, t));
        gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      varying vec2 vUv;
      varying float vAlpha;
      varying float vSeed;
      varying float vWarm;
      ${frostNoiseGLSL}
      void main() {
        vec2 q = vUv - 0.5;
        float d = length(q * vec2(1.0, 1.15));
        float n = frostFbm(vUv * 3.2 + vec2(vSeed * 5.0, -vSeed * 2.0));
        float puff = (1.0 - smoothstep(0.12, 0.5, d)) * smoothstep(0.22, 0.68, n);
        float a = puff * vAlpha * 0.52;
        if (a < 0.008) discard;
        vec3 col = mix(${glslHex(0xd8e6f2)}, ${glslHex(0xffe8d2)}, smoothstep(0.3, 0.8, n));
        col = mix(col, ${glslHex(0xffd2a2)}, vWarm * 0.45);
        gl_FragColor = vec4(col, a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  mat.customProgramCacheKey = () => 'frost_steam_puffs';
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 5;
  mesh.name = 'frost_steam_puffs';
  return mesh;
}

export function createFrostEnvironment(quality: 'high' | 'low'): FrostEnvironmentView {
  const root = new THREE.Group();
  root.name = 'frost_environment';
  const backdrop = createBackdrop();
  root.add(backdrop.mesh);
  root.add(createCloudSea(quality));
  root.add(createMistSheet(FROST_CLOUD_Y + 5.5, 0xf2d8d4, 0xfff0e2, 0.2, 0.032, 0.02, 0.4));
  if (quality === 'high') {
    root.add(createMistSheet(FROST_CLOUD_Y + 10.5, 0xd8cfe8, 0xffe6d8, 0.1, 0.024, 0.03, 1.6));
  }
  root.add(createSnow(quality));
  root.add(createWindStreaks(quality));
  root.add(createSteamPuffs(quality));
  return { root };
}

const BACK_FWD = new THREE.Vector3(0, -0.766044, -0.642788);
const BACK_UP = new THREE.Vector3(0, 0.642788, -0.766044);
const BACK_RIGHT = new THREE.Vector3(1, 0, 0);
const BACK_BASIS = new THREE.Matrix4().makeBasis(BACK_RIGHT, BACK_UP, BACK_FWD);
const BACK_POS = new THREE.Vector3();

export function updateBackdropPosition(env: FrostEnvironmentView, focus: THREE.Vector3): void {
  const backdrop = env.root.getObjectByName('frost_backdrop');
  if (!backdrop) return;
  BACK_POS.set(focus.x, 18.5, focus.z + 15.5).addScaledVector(BACK_FWD, 320);
  const m = backdrop.matrix;
  m.copy(BACK_BASIS);
  m.setPosition(BACK_POS);
  backdrop.matrixWorldNeedsUpdate = true;
}

void FROST_COLORS;
void frostBloomUniformDecl;
void frostFunctions;
