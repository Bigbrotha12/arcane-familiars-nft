import * as THREE from 'three';
import { BACKDROP_ORDER } from '../drawOrder.ts';
import { NOISE_TEXTURE_UNIFORM } from '../noiseTexture.ts';
import { FROST_ISLET_DEFS, FROST_LANDMARKS } from './layout.ts';
import {
  FROST_COLORS,
  FROST_UNIFORMS,
  frostBloomUniformDecl,
  frostFunctions,
  frostNoiseGLSL,
  glslHex,
} from './uniforms.ts';
import { mulberry32 } from '../noise.ts';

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

const nightGLSL = /* glsl */ `
vec3 frostNight(vec3 c) {
  float l = dot(c, vec3(0.299, 0.587, 0.114));
  return mix(c, mix(vec3(l), c, 0.45) * vec3(0.2, 0.29, 0.6), uNight);
}
`;

function createBackdrop(): { mesh: THREE.Mesh; mat: THREE.ShaderMaterial } {
  const geo = new THREE.PlaneGeometry(560, 203, 1, 1);
  const mat = new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      uNoiseTex: NOISE_TEXTURE_UNIFORM,
      uSkyBloom: FROST_UNIFORMS.uSkyBloom,
      uSkyTime: FROST_UNIFORMS.uSkyTime,
      uNight: FROST_UNIFORMS.uNight,
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        gl_Position.z = gl_Position.w;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uSkyBloom;
      uniform float uSkyTime;
      uniform float uNight;
      varying vec2 vUv;
      ${frostNoiseGLSL}
      ${nightGLSL}
      float ridgeProfile(float x, float seed) {
        float p1 = x * 5.2 + seed * 2.3;
        float p2 = x * 9.1 + seed * 4.1 + 0.8 * sin(x * 4.7 + seed);
        float p3 = x * 17.5 + seed * 1.9 + 0.6 * sin(x * 7.3 + seed * 2.0);
        float p4 = x * 33.0 + seed * 5.3;
        return 0.3 + 0.32 * sin(p1) + 0.22 * pow(max(0.0, sin(p2)), 1.2)
          + 0.1 * pow(max(0.0, sin(p3)), 1.4) + 0.04 * pow(max(0.0, sin(p4)), 1.6);
      }
      float ridgeH(float x, float baseH, float amp, float seed) {
        return baseH + amp * ridgeProfile(x, seed);
      }
      vec3 peaksLayer(
        float x, float y, float baseH, float amp, float seed,
        vec3 litCol, vec3 shadeCol, vec3 snowLit, vec3 snowShade, vec3 hazeCol, float hazeAmt
      ) {
        float h = ridgeH(x, baseH, amp, seed);
        float aa = 0.006;
        if (y > h + aa) return vec3(-1.0);
        float hL = ridgeH(x - 0.006, baseH, amp, seed);
        float hR = ridgeH(x + 0.006, baseH, amp, seed);
        float slope = (hR - hL) / 0.012;
        float lit = clamp(0.5 + slope * 0.3, 0.0, 1.0);
        lit = smoothstep(0.08, 0.92, lit);
        float depth = clamp((h - y) / max(amp, 0.01), 0.0, 1.0);
        float facet = frostFbm(vec2(x * 46.0 + seed * 5.0, y * 30.0 + seed));
        float rockMix = clamp(lit * 0.72 + (facet - 0.5) * 0.46 + (depth - 0.35) * 0.12, 0.0, 1.0);
        vec3 rock = mix(shadeCol, litCol, rockMix);
        rock *= 0.88 + 0.2 * frostNoise(vec2(x * 86.0 + seed * 3.0 + slope * 0.25, y * 62.0 + seed));
        float snowLine = h - amp * (0.12 + 0.09 * frostFbm(vec2(x * 22.0 + seed * 7.0, seed * 2.0))) - amp * 0.018 * lit;
        float snowAA = 0.007;
        float cap = smoothstep(snowLine - snowAA, snowLine + snowAA, y);
        float gullyCoord = x * 68.0 + seed * 11.0 - (h - y) * 16.0;
        float gully = smoothstep(0.52, 0.78, frostFbm(vec2(gullyCoord, seed + 3.0)));
        float gullyMask = smoothstep(snowLine - amp * 0.34, snowLine, y) * (1.0 - cap);
        vec3 snowCol = mix(snowShade, snowLit, clamp(lit * 0.72 + (facet - 0.5) * 0.4 + 0.14, 0.0, 1.0));
        rock = mix(rock, snowCol, clamp(cap + gully * gullyMask * 0.82, 0.0, 1.0));
        float rim = 1.0 - smoothstep(0.0, aa * 2.2 + 0.006, h - y);
        rock = mix(rock, snowLit, rim * 0.42 * (0.35 + 0.65 * lit));
        rock = mix(rock, hazeCol, depth * hazeAmt);
        return rock;
      }
      void main() {
        vec2 uv = vUv;
        float x = uv.x;
        float h = (uv.y - 0.5) * 2.0;
        float ux = (x - 0.5) * 1.75 + 0.5;
        float b = clamp(uSkyBloom, 0.0, 1.0);
        float flow = uSkyTime;

        // ---- smooth sky gradient ----
        vec3 topD = ${glslHex(0x666fa0)};
        vec3 midD = ${glslHex(0x8c91ba)};
        vec3 lowD = ${glslHex(0xb3b0d0)};
        vec3 horD = ${glslHex(0xdcd0dc)};
        vec3 topW = ${glslHex(0x3554a8)};
        vec3 midW = ${glslHex(0x9676b2)};
        vec3 lowW = ${glslHex(0xff9c7c)};
        vec3 horW = ${glslHex(0xffd6a8)};
        vec3 topC = mix(topD, topW, b);
        vec3 midC = mix(midD, midW, b);
        vec3 lowC = mix(lowD, lowW, b);
        vec3 horC = mix(horD, horW, b);
        vec3 sky = mix(horC, lowC, smoothstep(0.15, 0.42, h));
        sky = mix(sky, midC, smoothstep(0.42, 0.68, h));
        sky = mix(sky, topC, smoothstep(0.68, 1.05, h));

        // low sun behind the peaks, left of centre
        vec2 sunPos = vec2(-0.24, 0.24);
        vec2 sunD = vec2((x - 0.5) * 1.75 - sunPos.x, (h - sunPos.y) * 1.4);
        float sd = length(sunD);
        float sunGlow = exp(-sd * sd * 9.0) * 0.4 + exp(-sd * sd * 46.0) * 0.55;
        vec3 sunCol = mix(${glslHex(0xd8c6e4)}, ${glslHex(0xfff0d2)}, b);
        sky += sunCol * sunGlow * mix(0.22, 0.8, b);

        // round twinkling stars high in the dusk
        vec2 sg = uv * vec2(110.0, 64.0);
        vec2 sid = floor(sg);
        vec2 sf = fract(sg) - 0.5;
        float sh = frostHash21(sid + 3.1);
        vec2 so = (vec2(frostHash21(sid + 1.3), frostHash21(sid + 7.7)) - 0.5) * 0.56;
        float starDot = (1.0 - smoothstep(0.0, 0.04 + 0.04 * sh, length(sf - so))) * step(0.86, sh);
        float twinkle = 0.75 + 0.25 * sin(flow * 1.7 + sh * 50.0);
        sky += vec3(0.92, 0.94, 1.0) * starDot * twinkle * smoothstep(0.45, 0.8, h) * mix(0.55, 0.16, b);

        // ---- aurora curtains: still when stopped, flowing when healed ----
        float auroraSum = 0.0;
        vec3 auroraCol = vec3(0.0);
        for (int k = 0; k < 3; k++) {
          float fk = float(k);
          float baseH = 0.58 + fk * 0.1;
          float curve = baseH
            + 0.09 * sin(ux * (7.0 + fk * 1.8) + flow * (0.28 + fk * 0.06) + fk * 2.1 + 0.6)
            + 0.04 * sin(ux * (15.0 + fk * 2.0) - flow * (0.2 + fk * 0.04) + fk * 1.4);
          float thick = 0.34 + 0.1 * sin(ux * 9.0 + flow * 0.22 + fk * 3.0);
          float vc = (h - curve) / thick;
          float inside = smoothstep(-0.03, 0.04, vc) * (1.0 - smoothstep(0.95, 1.05, vc));
          float rayX = ux * (88.0 + fk * 24.0) + flow * (0.42 + fk * 0.14) + sin(h * 12.0 + flow * 0.3 + fk) * 1.1;
          float rays = 0.5 + 0.5 * sin(rayX + 1.8 * sin(rayX * 0.37 + fk * 2.0));
          float rays2 = 0.5 + 0.5 * sin(rayX * 2.4 + 1.3);
          float ray = mix(0.28, 1.0, rays * 0.62 + rays2 * 0.38);
          float hem = exp(-max(vc, 0.0) * 4.2) * 0.92 + 0.24 * (1.0 - clamp(vc, 0.0, 1.0));
          float wisp = smoothstep(0.22, 0.78, frostFbm(vec2(ux * 11.0 + flow * 0.08 + fk * 3.0, h * 4.0)));
          float a = inside * ray * hem * (0.55 + 0.45 * wisp) * (0.46 - 0.07 * fk);
          vec3 lowA = k == 0 ? ${glslHex(0x52f0c2)} : (k == 1 ? ${glslHex(0x66d4ea)} : ${glslHex(0x8a8cff)});
          vec3 highA = k == 0 ? ${glslHex(0x3a9ed6)} : (k == 1 ? ${glslHex(0x7a7cff)} : ${glslHex(0xc27ce0)});
          vec3 ac = mix(lowA, highA, smoothstep(0.0, 0.8, vc));
          auroraCol += ac * a;
          auroraSum += a;
        }
        sky += auroraCol * mix(0.28, 0.82, b);
        sky += vec3(0.02, 0.03, 0.05) * auroraSum;

        // ---- soft sea of clouds drifting slowly when time moves ----
        float drift = flow * 0.03;
        vec2 ccp = vec2(ux * 6.5 + drift, h * 5.2);
        float cf1 = frostFbm(ccp + vec2(2.0, 5.0));
        float cf2 = frostFbm(ccp * vec2(2.3, 2.1) + vec2(8.0, 1.0) - vec2(drift * 1.7, 0.0));
        float cf3 = frostFbm(ccp * vec2(4.6, 3.4) + vec2(1.0, 6.0));
        float billow = cf1 * 0.52 + cf2 * 0.3 + cf3 * 0.18;
        float cloudTop = 0.2 + 0.14 * (billow - 0.5) + 0.035 * sin(ux * 16.0 + cf1 * 5.0);
        float cloudMask = smoothstep(cloudTop + 0.02, cloudTop - 0.04, h);
        vec3 cLit = mix(${glslHex(0xb8bddc)}, ${glslHex(0xffdfc4)}, b);
        vec3 cMid = mix(${glslHex(0x8b93bc)}, ${glslHex(0xd4a6bc)}, b);
        vec3 cShade = mix(${glslHex(0x6a72a1)}, ${glslHex(0x9476b0)}, b);
        vec3 cDeep = mix(${glslHex(0x4f5682)}, ${glslHex(0x615c92)}, b);
        float puff = billow + (cloudTop - h) * 1.35;
        vec3 sea = mix(cShade, cMid, smoothstep(0.38, 0.58, puff));
        sea = mix(sea, cLit, smoothstep(0.58, 0.86, puff));
        sea = mix(sea, cDeep, smoothstep(0.45, 0.2, puff) * 0.55 + smoothstep(0.2, -0.5, h - cloudTop) * 0.45);
        float crest = smoothstep(0.04, 0.0, cloudTop - h) * smoothstep(0.34, 0.72, billow + 0.2);
        sea += cLit * crest * 0.32;

        // ---- crisp layered peaks in three depths ----
        vec3 farLit = mix(${glslHex(0x7482b0)}, ${glslHex(0xd0a2aa)}, b);
        vec3 farShade = mix(${glslHex(0x4b5788)}, ${glslHex(0x78608f)}, b);
        vec3 farSnow = mix(${glslHex(0xc4cbe8)}, ${glslHex(0xffd8bc)}, b);
        vec3 farSnowSh = mix(${glslHex(0x8f99c6)}, ${glslHex(0xc398b8)}, b);
        vec3 midLit = mix(${glslHex(0x5e6c9e)}, ${glslHex(0xb0829c)}, b);
        vec3 midShade = mix(${glslHex(0x3b4779)}, ${glslHex(0x5c5084)}, b);
        vec3 midSnow = mix(${glslHex(0xcfd6ec)}, ${glslHex(0xffc8aa)}, b);
        vec3 midSnowSh = mix(${glslHex(0x8e96c2)}, ${glslHex(0xb48ab0)}, b);
        vec3 nearLit = mix(${glslHex(0x4a5684)}, ${glslHex(0x76608e)}, b);
        vec3 nearShade = mix(${glslHex(0x2b3560)}, ${glslHex(0x3f3a70)}, b);
        vec3 nearSnow = mix(${glslHex(0xaebbd9)}, ${glslHex(0xffb896)}, b);
        vec3 nearSnowSh = mix(${glslHex(0x727ea9)}, ${glslHex(0x91759f)}, b);
        vec3 hazeCol = mix(${glslHex(0xc6c2d8)}, ${glslHex(0xffd8bc)}, b);

        vec3 col = sky;
        vec3 f = peaksLayer(ux + 0.1, h, 0.18, 0.56, 1.3, farLit, farShade, farSnow, farSnowSh, hazeCol, 0.34);
        if (f.r >= 0.0) col = mix(f, col, 0.28);
        vec3 m = peaksLayer(ux * 1.02 - 0.3, h, 0.13, 0.47, 3.7, midLit, midShade, midSnow, midSnowSh, hazeCol, 0.16);
        if (m.r >= 0.0) col = mix(m, col, 0.07);
        float nearMask = smoothstep(0.43, 0.54, abs(x - 0.5) * 1.75) * 0.95;
        vec3 n = peaksLayer(ux * 1.06 + 0.7, h, 0.08, 0.42, 6.2, nearLit, nearShade, nearSnow, nearSnowSh, hazeCol, 0.05);
        if (n.r >= 0.0 && nearMask > 0.02) col = mix(col, n, nearMask);

        col += auroraCol * mix(0.1, 0.2, b) * smoothstep(0.35, 0.8, h);
        if (cloudMask > 0.01) col = mix(col, sea, cloudMask);

        col = frostNight(col);
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        gl_FragColor.rgb += (frostHash21(gl_FragCoord.xy * vec2(0.73, 1.31)) - 0.5) * (3.4 / 255.0);
      }
    `,
  });
  mat.customProgramCacheKey = () => 'frost_backdrop';
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'frost_backdrop';
  mesh.frustumCulled = false;
  mesh.renderOrder = BACKDROP_ORDER;
  mesh.matrixAutoUpdate = false;
  return { mesh, mat };
}

function createCloudSea(_quality: 'high' | 'low'): THREE.Mesh {
  const geo = new THREE.PlaneGeometry(520, 520, 1, 1);
  geo.rotateX(-Math.PI / 2);
  geo.translate(ROUTE_CX, FROST_CLOUD_Y, ROUTE_CZ);
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      uNoiseTex: NOISE_TEXTURE_UNIFORM,
      uSkyBloom: FROST_UNIFORMS.uSkyBloom,
      uSkyTime: FROST_UNIFORMS.uSkyTime,
      uNight: FROST_UNIFORMS.uNight,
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
      uniform float uNight;
      varying vec3 vWPos;
      ${frostNoiseGLSL}
      ${nightGLSL}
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
        gl_FragColor = vec4(frostNight(col), vis);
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
      uNoiseTex: NOISE_TEXTURE_UNIFORM,
      uSkyBloom: FROST_UNIFORMS.uSkyBloom,
      uSkyTime: FROST_UNIFORMS.uSkyTime,
      uNight: FROST_UNIFORMS.uNight,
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
      uniform float uNight;
      uniform float uAlpha;
      uniform float uScale;
      uniform float uDrift;
      uniform float uSeed;
      varying vec3 vWPos;
      ${frostNoiseGLSL}
      ${nightGLSL}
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
        gl_FragColor = vec4(frostNight(col), a);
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

function createSnow(quality: 'high' | 'low'): THREE.Mesh {
  const rnd = mulberry32(7133);
  const H = 9.2;
  const baseY = 0.3;
  const perIsletArr = FROST_ISLET_DEFS.map((d) =>
    Math.round((quality === 'high' ? 300 : 230) * Math.min(2.05, Math.max(0.78, (d.radius * d.radius) / 256)))
  );
  const count = perIsletArr.reduce((a, b2) => a + b2, 0);
  const pos = new Float32Array(count * 4 * 3);
  const corner = new Float32Array(count * 4 * 2);
  const meta = new Float32Array(count * 4 * 4);
  const orbit = new Float32Array(count * 4 * 4);
  const idx = new Uint32Array(count * 6);
  let v = 0;
  let t = 0;
  for (let i = 0; i < FROST_ISLET_DEFS.length; i++) {
    const d = FROST_ISLET_DEFS[i]!;
    const perIslet = perIsletArr[i]!;
    const swirlCount = quality === 'high' ? Math.round(perIslet / 18) : Math.round(perIslet / 20);
    const swirls: { x: number; y: number; z: number; r: number; spin: number; seed: number }[] = [];
    for (let k = 0; k < swirlCount; k++) {
      const a = rnd() * Math.PI * 2;
      const rr = Math.sqrt(rnd()) * d.radius * 0.78;
      swirls.push({
        x: d.x + Math.cos(a) * rr,
        y: 0.95 + rnd() * 3.8,
        z: d.z + Math.sin(a) * rr,
        r: 0.2 + rnd() * 0.38,
        spin: (rnd() < 0.5 ? -1 : 1) * (0.35 + rnd() * 0.55),
        seed: rnd(),
      });
    }
    let made = 0;
    let swirlIdx = 0;
    let swirlFlake = 0;
    let swirlMembers = 5 + Math.floor(rnd() * 3);
    while (made < perIslet) {
      const inSwirl = made >= 20 && swirlIdx < swirlCount;
      let px: number;
      let py: number;
      let pz: number;
      let orbitR = 0;
      let orbitPhase = 0;
      let spin = 0;
      let size = 0.042 + rnd() * 0.038;
      if (inSwirl) {
        const sw = swirls[swirlIdx]!;
        orbitR = sw.r * (0.45 + 0.55 * ((swirlFlake + 0.5) / swirlMembers));
        orbitPhase = sw.seed * Math.PI * 2 + (swirlFlake / swirlMembers) * Math.PI * 1.55;
        spin = sw.spin;
        px = sw.x;
        pz = sw.z;
        py = sw.y + (swirlFlake - swirlMembers * 0.5) * 0.16 + (rnd() - 0.5) * 0.12;
        size = 0.034 + rnd() * 0.03;
        swirlFlake++;
        if (swirlFlake >= swirlMembers) {
          swirlFlake = 0;
          swirlIdx++;
          swirlMembers = 5 + Math.floor(rnd() * 3);
        }
      } else {
        const a = rnd() * Math.PI * 2;
        const rr = Math.sqrt(rnd()) * d.radius * 1.04;
        px = d.x + Math.cos(a) * rr;
        pz = d.z + Math.sin(a) * rr;
        py = baseY + rnd() * H;
      }
      const seed = rnd();
      const kind = rnd() < 0.58 ? 0 : 1;
      const speed = 0.24 + rnd() * 0.34;
      for (let k = 0; k < 4; k++) {
        const cx = k === 0 || k === 3 ? -1 : 1;
        const cy = k < 2 ? -1 : 1;
        pos[v * 3] = px;
        pos[v * 3 + 1] = py;
        pos[v * 3 + 2] = pz;
        corner[v * 2] = cx;
        corner[v * 2 + 1] = cy;
        meta[v * 4] = seed;
        meta[v * 4 + 1] = size;
        meta[v * 4 + 2] = speed;
        meta[v * 4 + 3] = i;
        orbit[v * 4] = orbitR;
        orbit[v * 4 + 1] = orbitPhase;
        orbit[v * 4 + 2] = spin;
        orbit[v * 4 + 3] = kind;
        v++;
      }
      const b = v - 4;
      idx[t++] = b;
      idx[t++] = b + 1;
      idx[t++] = b + 2;
      idx[t++] = b;
      idx[t++] = b + 2;
      idx[t++] = b + 3;
      made++;
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aCorner', new THREE.BufferAttribute(corner, 2));
  geo.setAttribute('aMeta', new THREE.BufferAttribute(meta, 4));
  geo.setAttribute('aOrbit', new THREE.BufferAttribute(orbit, 4));
  geo.setIndex(new THREE.BufferAttribute(idx, 1));
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    fog: false,
    uniforms: {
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
      attribute vec2 aCorner;
      attribute vec4 aMeta;
      attribute vec4 aOrbit;
      varying vec2 vUv;
      varying vec4 vMeta;
      void main() {
        int idx = int(aMeta.w + 0.5);
        float d = distance(position.xz, uCenter[idx]);
        float b = uBloom[idx];
        float waveR = b * (uIsletRadius[idx] * 1.2 + 4.0);
        float lb = (1.0 - smoothstep(waveR - 1.8, waveR + 1.8, d)) * smoothstep(0.0, 0.08, b);
        float lt = uClock[idx] * lb;
        float seed = aMeta.x;
        float kind = aOrbit.w;
        float glint = 0.72 + 0.28 * pow(max(0.0, sin(lt * (1.3 + seed * 2.0) + seed * 40.0)), 6.0);
        vec3 p = position;
        if (aOrbit.x > 0.0) {
          float oa = aOrbit.y + lt * aOrbit.z;
          p.x += cos(oa) * aOrbit.x;
          p.z += sin(oa) * aOrbit.x;
        }
        float H = 9.2;
        float baseY = 0.3;
        float y = baseY + mod((p.y - baseY) - lt * aMeta.z, H);
        p.y = y;
        p.xz += uWindDir * uWindStrength * (0.25 + 0.55 * seed) * (0.6 + 0.4 * sin(lt * 0.9 + seed * 18.0));
        vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
        vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
        float ang = seed * 6.2831 + lt * (0.25 + seed * 0.5) * (aOrbit.x > 0.0 ? sign(aOrbit.z) : 1.0);
        float ca = cos(ang);
        float sa = sin(ang);
        vec2 c = vec2(ca * aCorner.x - sa * aCorner.y, sa * aCorner.x + ca * aCorner.y);
        float size = aMeta.y * (0.94 + 0.12 * glint) * (kind < 0.5 ? 1.12 : 1.0);
        vec3 wp = p + right * c.x * size + up * c.y * size;
        vUv = aCorner;
        vMeta = vec4(seed, kind, glint, 1.0);
        gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec2 vUv;
      varying vec4 vMeta;
      void main() {
        vec2 q = vUv;
        float r = length(q);
        float a = atan(q.y, q.x);
        float arms = pow(max(0.0, abs(cos(3.0 * a))), 18.0);
        float spokes = arms * (1.0 - smoothstep(0.18, 0.94, r));
        float core = exp(-r * r * 15.0);
        float halo = (1.0 - smoothstep(0.22, 0.86, r)) * 0.2;
        float star = clamp(core * 0.9 + spokes * 0.78 + halo, 0.0, 1.0);
        float round = clamp(core * 1.0 + halo * 0.85 + (1.0 - smoothstep(0.2, 0.56, r)) * 0.22, 0.0, 1.0);
        float shape = mix(round, star, step(vMeta.y, 0.5));
        float alpha = clamp(shape * (0.64 + 0.3 * vMeta.z), 0.0, 0.95);
        if (alpha < 0.012) discard;
        vec3 col = mix(${glslHex(0xf2f6ff)}, ${glslHex(0xffffff)}, vMeta.z * 0.8);
        gl_FragColor = vec4(col, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  mat.customProgramCacheKey = () => 'frost_hanging_snow';
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 6;
  mesh.name = 'frost_snowfall';
  return mesh;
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
      uNoiseTex: NOISE_TEXTURE_UNIFORM,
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
      ${nightGLSL}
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
