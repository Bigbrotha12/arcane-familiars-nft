import * as THREE from 'three';
import { BACKDROP_ORDER } from '../drawOrder.ts';
import { NOISE_TEXTURE_UNIFORM } from '../noiseTexture.ts';
import { EMBER_CENTER_X, EMBER_CENTER_Z, EMBER_CURIO, EMBER_ISLET_DEFS, EMBER_SPRINGS } from './layout.ts';
import { EMBER_UNIFORMS, emberBloomUniformDecl, emberFunctions, emberNoiseGLSL, glslHex } from './uniforms.ts';
import { mulberry32 } from '../noise.ts';
import { getGradientMap } from '../toon.ts';

export const EMBER_LAVA_Y = -20;

export interface EmberEnvironmentView {
  root: THREE.Group;
}

function hashf(a: number, b: number): number {
  let h = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function createBackdrop(): { mesh: THREE.Mesh; mat: THREE.ShaderMaterial } {
  const geo = new THREE.PlaneGeometry(540, 195.7, 1, 1);
  const mat = new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    depthWrite: false,
    fog: false,
    uniforms: { uNoiseTex: NOISE_TEXTURE_UNIFORM, uTime: EMBER_UNIFORMS.uTime },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        gl_Position.z = gl_Position.w;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      varying vec2 vUv;
      ${emberNoiseGLSL}
      float rimHeight(float x) {
        float h = 0.9
          + 0.014 * sin(x * 5.1 + 0.7)
          + 0.008 * sin(x * 11.3 + 2.1)
          + 0.004 * sin(x * 24.0 + 0.5);
        float mesa1 = 1.0 - smoothstep(0.05, 0.07, abs(x - 0.29));
        float mesa2 = 1.0 - smoothstep(0.036, 0.055, abs(x - 0.72));
        float flatTop = 0.014 * (0.6 + 0.4 * sin(x * 120.0));
        h += mesa1 * flatTop + mesa2 * flatTop * 0.8;
        float spires = pow(max(0.0, sin(x * 21.0 + 1.1)), 10.0) * 0.04
          + pow(max(0.0, sin(x * 37.0 + 4.0)), 16.0) * 0.03
          + pow(max(0.0, sin(x * 13.0 + 0.2)), 8.0) * 0.024;
        h += spires * (0.45 + 0.55 * emberNoise(vec2(x * 26.0, 1.0)));
        // two stubby basalt towers on the crater lip
        h += 0.042 * (1.0 - smoothstep(0.006, 0.014, abs(x - 0.41)));
        h += 0.034 * (1.0 - smoothstep(0.005, 0.012, abs(x - 0.575)));
        h += 0.012 * (floor(emberNoise(vec2(x * 70.0, 0.7)) * 3.4) - 1.0) * 0.6;
        return h;
      }
      float ridgeHeight(float x, float base, float amp, float seed) {
        return base + amp * (0.5 * sin(x * (9.0 + seed) + seed * 2.0) + 0.28 * sin(x * (23.0 + seed * 3.0) + 1.0) + 0.14 * sin(x * (57.0 + seed) + seed))
          + amp * 0.9 * (emberFbm(vec2(x * 18.0 + seed * 5.0, seed)) - 0.5);
      }
      void main() {
        vec2 uv = vUv;
        float x = uv.x;
        float y = uv.y;
        // ---- wide peach and rose crater sky ----
        vec3 skyLow = ${glslHex(0xffd3a6)};
        vec3 skyPeach = ${glslHex(0xffae90)};
        vec3 skyRose = ${glslHex(0xf58fae)};
        vec3 skyTop = ${glslHex(0xdc78a4)};
        vec3 sky = mix(skyLow, skyPeach, smoothstep(0.86, 0.925, y));
        sky = mix(sky, skyRose, smoothstep(0.92, 0.97, y));
        sky = mix(sky, skyTop, smoothstep(0.965, 1.04, y));
        vec2 sunPos = vec2(0.63, 0.955);
        float sd = length((uv - sunPos) * vec2(1.0, 2.4));
        sky += ${glslHex(0xfff2d2)} * (exp(-sd * sd * 30.0) * 0.45 + exp(-sd * sd * 160.0) * 0.45);
        // drifting soft cloud bands
        vec2 cq = vec2(x * 3.4 + uTime * 0.005, y * 22.0);
        float cl1 = emberFbm(cq + vec2(1.7, 4.0));
        float cl2 = emberFbm(cq * vec2(2.1, 2.4) + vec2(7.0, 1.0) - vec2(uTime * 0.003, 0.0));
        float cl3 = emberFbm(cq * vec2(4.4, 5.4) + vec2(2.0, 6.0));
        float cloud = smoothstep(0.5, 0.78, cl1 * 0.54 + cl2 * 0.32 + cl3 * 0.14);
        vec3 cloudLit = ${glslHex(0xfff2de)};
        vec3 cloudShade = ${glslHex(0xf4a2b2)};
        vec3 cloudCol = mix(cloudShade, cloudLit, smoothstep(0.45, 0.85, cl2 + cl3 * 0.4 + exp(-sd * sd * 12.0) * 0.45));
        sky = mix(sky, cloudCol, cloud * 0.7);

        // ---- crater rim silhouette and sunlit wall ----
        float rim = rimHeight(x);
        float rimAA = 0.0014;
        float shimmer = sin(y * 190.0 + uTime * 1.4 + x * 26.0) * 0.0011 * smoothstep(rim, rim - 0.07, y);
        float wy = y + shimmer;
        float below = smoothstep(rim + rimAA, rim - rimAA, wy);
        float aboveHaze = smoothstep(rim - 0.002, rim + 0.024, wy);
        // upper cliff just under the rim
        float depth1 = clamp((rim - wy) / 0.075, 0.0, 1.0);
        vec3 wallFar = mix(${glslHex(0x824659)}, ${glslHex(0x502b40)}, depth1);
        float fl1 = 0.5 + 0.5 * sin(x * 300.0 + 1.0);
        wallFar *= 0.84 + 0.22 * fl1 * (0.7 + 0.3 * emberNoise(vec2(x * 70.0, wy * 36.0)));
        // second ridge
        float r2 = ridgeHeight(x, 0.862, 0.02, 1.0);
        float layer2 = smoothstep(r2 + 0.0016, r2 - 0.0016, wy);
        float l2Edge = smoothstep(r2 - 0.014, r2, wy) * layer2;
        vec3 midWall = mix(${glslHex(0x6c3b51)}, ${glslHex(0x472639)}, clamp((r2 - wy) / 0.09, 0.0, 1.0));
        float fl2 = 0.5 + 0.5 * sin(x * 220.0 + 2.3);
        midWall *= 0.84 + 0.22 * fl2 * (0.7 + 0.3 * emberNoise(vec2(x * 50.0, 2.0)));
        midWall = mix(midWall, ${glslHex(0xe59c80)}, l2Edge * 0.38);
        // lower wall with rivers
        float r3 = ridgeHeight(x, 0.818, 0.02, 2.2);
        float layer3 = smoothstep(r3 + 0.0018, r3 - 0.0018, wy);
        float l3Edge = smoothstep(r3 - 0.014, r3, wy) * layer3;
        vec3 nearWall = mix(${glslHex(0x502c40)}, ${glslHex(0x301b2b)}, clamp((r3 - wy) / 0.16, 0.0, 1.0));
        nearWall = mix(nearWall, ${glslHex(0xc27c6e)}, l3Edge * 0.28);
        float riv1 = abs(wy - (0.792 + 0.022 * sin(x * 15.0 + 1.2) + 0.008 * sin(x * 37.0 + 0.4)));
        float riv2 = abs(wy - (0.746 + 0.026 * sin(x * 12.0 - 2.0) + 0.008 * sin(x * 31.0)));
        float river1 = 1.0 - smoothstep(0.005, 0.013, riv1);
        float river2 = 1.0 - smoothstep(0.004, 0.01, riv2);
        float flow = emberNoise(vec2(x * 60.0 - uTime * 0.3, wy * 200.0));
        nearWall = mix(nearWall, ${glslHex(0xff8a2c)}, river1 * 0.9);
        nearWall = mix(nearWall, ${glslHex(0xffd66e)}, river1 * smoothstep(0.45, 0.85, flow) * 0.62);
        nearWall = mix(nearWall, ${glslHex(0xff7a28)}, river2 * 0.76);
        nearWall = mix(nearWall, ${glslHex(0xffcf68)}, river2 * smoothstep(0.4, 0.9, flow) * 0.48);
        nearWall += ${glslHex(0xff9a44)} * (1.0 - smoothstep(0.0, 0.055, riv1)) * 0.16;
        nearWall += ${glslHex(0xff9a44)} * (1.0 - smoothstep(0.0, 0.05, riv2)) * 0.12;

        vec3 wall = wallFar;
        wall = mix(wall, midWall, layer2);
        wall = mix(wall, nearWall, layer3);

        // lava falls spilling from the rim into the rivers
        float fallGlow = 0.0;
        for (int k = 0; k < 5; k++) {
          float fx = k == 0 ? 0.24 : (k == 1 ? 0.36 : (k == 2 ? 0.47 : (k == 3 ? 0.6 : 0.77)));
          float fw = (k == 1 || k == 3) ? 0.014 : 0.0075;
          float top = rimHeight(fx) - 0.004;
          float wob = sin(wy * 160.0 + float(k) * 2.1 - uTime * 1.5) * 0.0014;
          float fxD = abs(x - fx + wob);
          float fall = (1.0 - smoothstep(fw * 0.35, fw, fxD)) * smoothstep(top + 0.003, top - 0.006, wy) * smoothstep(0.74, 0.78, wy);
          float core = 1.0 - smoothstep(0.0, fw * 0.45, fxD);
          float streak = 0.72 + 0.28 * sin(wy * 320.0 + uTime * 3.4 + float(k) * 1.7);
          wall = mix(wall, ${glslHex(0xff8a2c)}, fall * 0.9);
          wall = mix(wall, ${glslHex(0xffdc82)}, fall * core * 0.8 * streak);
          fallGlow += fall * 0.32 + (1.0 - smoothstep(0.0, fw * 3.8, fxD)) * 0.11;
        }
        wall += ${glslHex(0xff9a4c)} * fallGlow;

        // deep warm dusk below the rivers
        float deep = smoothstep(0.74, 0.5, wy);
        wall = mix(wall, ${glslHex(0x4e2a3a)}, deep * 0.7);
        wall += ${glslHex(0xd9663f)} * deep * 0.1 * (0.5 + 0.5 * emberNoise(vec2(x * 30.0, wy * 24.0 + uTime * 0.05)));

        vec3 col = mix(sky, wall, below);
        // warm bloom spilling over the rim edge
        col = mix(col, ${glslHex(0xffd6a6)}, aboveHaze * below * 0.5);
        col = mix(col, ${glslHex(0xffe6c6)}, (1.0 - below) * smoothstep(rim + 0.024, rim + 0.002, wy) * 0.3);
        // bottom fade into dark dusk
        col = mix(col, ${glslHex(0x6b3f50)}, smoothstep(0.72, 0.0, y) * 0.85);
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  mat.customProgramCacheKey = () => 'ember_backdrop';
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'ember_backdrop';
  mesh.frustumCulled = false;
  mesh.renderOrder = BACKDROP_ORDER;
  mesh.matrixAutoUpdate = false;
  return { mesh, mat };
}

function buildEnvironmentGeometry(_quality: 'high' | 'low'): {
  bgMesh: THREE.Mesh | null;
  fallsMesh: THREE.Mesh | null;
  fallBases: THREE.Vector3[];
} {
  return { bgMesh: null, fallsMesh: null, fallBases: [] };
}

function createLavaSea(fallBases: THREE.Vector3[]): THREE.Mesh {
  const geo = new THREE.PlaneGeometry(400, 400, 1, 1);
  geo.rotateX(-Math.PI / 2);
  geo.translate(EMBER_CENTER_X, EMBER_LAVA_Y, EMBER_CENTER_Z);
  const bases: THREE.Vector3[] = [];
  for (let k = 0; k < 10; k++) {
    const b = fallBases[k];
    bases.push(b ? new THREE.Vector3(b.x, b.z, 9) : new THREE.Vector3(0, 0, 0));
  }
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uNoiseTex: NOISE_TEXTURE_UNIFORM,
      uTime: EMBER_UNIFORMS.uTime,
      uCenter: EMBER_UNIFORMS.uCenter,
      uIsletRadius: EMBER_UNIFORMS.uIsletRadius,
      uBloom: EMBER_UNIFORMS.uBloom,
      uFallBases: { value: bases },
      uFallCount: { value: Math.min(10, fallBases.length) },
    },
    transparent: true,
    depthWrite: false,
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
      uniform float uTime;
      varying vec3 vWPos;
      uniform vec3 uFallBases[10];
      uniform int uFallCount;
      ${emberNoiseGLSL}
      void main() {
        vec2 p = vWPos.xz;
        float warp = emberFbm(p * 0.016 + vec2(2.1, 5.3));
        float warp2 = emberFbm(emberRot2(p * 0.021) + vec2(7.2, 1.4));
        // two broad slow rivers and one thin tributary winding across the caldera floor
        float r1 = abs(p.y + 6.0 + 30.0 * sin(p.x * 0.013 + 0.4) + 34.0 * (warp - 0.5));
        float r2 = abs(p.y - 34.0 + 26.0 * sin(p.x * 0.017 - 1.4) + 30.0 * (warp2 - 0.5));
        float r3 = abs(p.x + 44.0 + 22.0 * sin(p.y * 0.022 + 1.0) + 22.0 * (warp - 0.5));
        float flowN = emberFbm(vec2(p.x * 0.03 - uTime * 0.04, p.y * 0.09 + uTime * 0.01));
        float flowN2 = emberFbm(vec2(p.x * 0.07 + 4.0 - uTime * 0.06, p.y * 0.16 + 1.0));
        float band = min(r1, min(r2 * 1.12, r3 * 0.96)) + (flowN - 0.5) * 7.0;
        float river = 1.0 - smoothstep(3.2, 9.2, band);
        // dark basalt crust with thin glowing cracks
        float crustN = emberFbm(p * 0.055 + vec2(3.0, 9.0));
        float crustN2 = emberFbm(emberRot2(p * 0.13) + vec2(8.0, 2.0));
        vec3 crust = mix(${glslHex(0x20141f)}, ${glslHex(0x3a2230)}, smoothstep(0.2, 0.8, crustN));
        crust *= 0.8 + 0.26 * crustN2;
        float crackF = abs(emberFbm(emberRot2(p * 0.07) + vec2(1.2, 5.5)) * 2.0 - 1.0);
        float crustCrack = (1.0 - smoothstep(0.008, 0.035, crackF)) * 0.5;
        crust += ${glslHex(0xb23a22)} * crustCrack * 0.5;
        // slow rivers
        vec3 lav = mix(${glslHex(0xb8361c)}, ${glslHex(0xf57c26)}, smoothstep(0.25, 0.74, flowN));
        lav = mix(lav, ${glslHex(0xffce66)}, smoothstep(0.7, 0.94, flowN2) * 0.68);
        float bank = smoothstep(3.2, 5.4, band) * (1.0 - smoothstep(5.4, 9.2, band));
        lav = mix(lav, ${glslHex(0xffb64e)}, bank * 0.5);
        vec3 col = mix(crust, lav, river);
        // glow where the lava falls land
        for (int k = 0; k < 10; k++) {
          if (k >= uFallCount) break;
          float d = distance(p, uFallBases[k].xy);
          float glow = 1.0 - smoothstep(0.0, 16.0, d);
          col += ${glslHex(0xffb04a)} * glow * glow * 0.55;
        }
        // distance fade into warm haze, then dissolve into the painted crater wall
        float dist = distance(cameraPosition.xz, vWPos.xz);
        vec3 hazeCol = ${glslHex(0xe7a78e)};
        float fogF = smoothstep(34.0, 56.0, dist);
        col = mix(col, hazeCol, fogF * 0.82);
        float vis = 1.0 - smoothstep(46.0, 62.0, dist);
        if (vis < 0.01) discard;
        gl_FragColor = vec4(col, vis);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  mat.customProgramCacheKey = () => 'ember_lava_sea';
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'ember_lava_sea';
  mesh.renderOrder = -5;
  return mesh;
}

function createMistSheet(
  y: number,
  colorA: number,
  colorB: number,
  alpha: number,
  scale: number,
  driftSpeed = 0.014,
  seed = 0
): THREE.Mesh {
  const geo = new THREE.PlaneGeometry(520, 520, 1, 1);
  geo.rotateX(-Math.PI / 2);
  geo.translate(EMBER_CENTER_X, y, EMBER_CENTER_Z);
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    fog: false,
    uniforms: {
      uNoiseTex: NOISE_TEXTURE_UNIFORM,
      uTime: EMBER_UNIFORMS.uTime,
      uAlpha: { value: alpha },
      uScale: { value: scale },
      uDrift: { value: driftSpeed },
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
      uniform float uTime;
      uniform float uAlpha;
      uniform float uScale;
      uniform float uDrift;
      uniform float uSeed;
      varying vec3 vWPos;
      ${emberNoiseGLSL}
      const vec3 cA = ${glslHex(colorA)};
      const vec3 cB = ${glslHex(colorB)};
      void main() {
        vec2 p = vWPos.xz * uScale + vec2(uSeed * 3.7, uSeed * 1.9);
        vec2 drift = vec2(uTime * uDrift, uTime * uDrift * 0.52);
        vec2 heat = vec2(sin(p.y * 7.0 + uTime * 1.3), sin(p.x * 6.0 - uTime * 1.1)) * 0.02;
        float n = emberFbm(emberRot2(p + heat) * 1.2 + drift) * 0.6 + emberFbm(p * 2.3 - drift * 1.5) * 0.4;
        float cloud = smoothstep(0.46, 0.82, n);
        float distCam = distance(cameraPosition.xz, vWPos.xz);
        float regionFade = 1.0 - smoothstep(42.0, 60.0, distCam);
        float a = cloud * uAlpha * regionFade;
        if (a < 0.004) discard;
        vec3 col = mix(cA, cB, smoothstep(0.3, 0.8, n));
        gl_FragColor = vec4(col, a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  mat.customProgramCacheKey = () => 'ember_mist';
  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = 1;
  mesh.name = 'ember_mist';
  return mesh;
}

function createAshAndSparks(quality: 'high' | 'low'): { ash: THREE.Points; sparks: THREE.Points } {
  const rnd = mulberry32(6621);
  const ashCount = quality === 'high' ? 520 : 260;
  const aPos = new Float32Array(ashCount * 3);
  const aSeed = new Float32Array(ashCount * 3);
  for (let i = 0; i < ashCount; i++) {
    aPos[i * 3] = EMBER_CENTER_X + (rnd() - 0.5) * 150;
    aPos[i * 3 + 1] = 0;
    aPos[i * 3 + 2] = EMBER_CENTER_Z + (rnd() - 0.5) * 140;
    aSeed[i * 3] = rnd();
    aSeed[i * 3 + 1] = rnd();
    aSeed[i * 3 + 2] = rnd();
  }
  const aGeo = new THREE.BufferGeometry();
  aGeo.setAttribute('position', new THREE.BufferAttribute(aPos, 3));
  aGeo.setAttribute('aSeed', new THREE.BufferAttribute(aSeed, 3));
  const aMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    fog: false,
    uniforms: { uTime: EMBER_UNIFORMS.uTime },
    vertexShader: /* glsl */ `
      uniform float uTime;
      attribute vec3 aSeed;
      varying float vAlpha;
      varying float vSeed;
      void main() {
        float speed = 0.014 + aSeed.x * 0.02;
        float fall = fract(aSeed.y + uTime * speed);
        vec3 p = position;
        p.y = 0.4 + (1.0 - fall) * 27.0;
        p.x += sin(uTime * 0.27 + aSeed.y * 31.0) * 2.6 + fall * 4.5 * (aSeed.z - 0.3);
        p.z += cos(uTime * 0.21 + aSeed.x * 27.0) * 2.2;
        vec4 mv = viewMatrix * vec4(p, 1.0);
        float dist = max(1.0, -mv.z);
        gl_PointSize = clamp((9.0 + aSeed.z * 14.0) * (16.0 / dist), 1.2, 11.0);
        vAlpha = smoothstep(0.0, 0.08, fall) * (1.0 - smoothstep(0.88, 1.0, fall)) * (0.35 + 0.4 * aSeed.z);
        vSeed = aSeed.x;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      varying float vAlpha;
      varying float vSeed;
      void main() {
        vec2 q = gl_PointCoord - 0.5;
        float a = vSeed * 6.2831;
        vec2 r = vec2(q.x * cos(a) - q.y * sin(a), q.x * sin(a) + q.y * cos(a));
        r.x *= 1.5;
        float d = length(r);
        float flake = (1.0 - smoothstep(0.16, 0.36, d)) * (0.55 + 0.45 * (0.5 + 0.5 * sin(r.x * 19.0 + vSeed * 30.0)));
        float alpha = flake * vAlpha;
        if (alpha < 0.01) discard;
        vec3 col = mix(${glslHex(0xfff0e2)}, ${glslHex(0xd8c6d0)}, vSeed);
        gl_FragColor = vec4(col, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  aMat.customProgramCacheKey = () => 'ember_ash_flakes';
  const ash = new THREE.Points(aGeo, aMat);
  ash.frustumCulled = false;
  ash.renderOrder = 6;
  ash.name = 'ember_ash_flakes';

  const sparkCount = quality === 'high' ? 300 : 150;
  const sPos = new Float32Array(sparkCount * 3);
  const sSeed = new Float32Array(sparkCount * 3);
  for (let i = 0; i < sparkCount; i++) {
    const pick = rnd();
    let x: number;
    let z: number;
    if (pick < 0.72) {
      const def = EMBER_ISLET_DEFS[Math.floor(rnd() * EMBER_ISLET_DEFS.length)]!;
      const a = rnd() * Math.PI * 2;
      const rr = Math.sqrt(rnd()) * def.radius * 1.05;
      x = def.x + Math.cos(a) * rr;
      z = def.z + Math.sin(a) * rr;
    } else {
      x = EMBER_CENTER_X + (rnd() - 0.5) * 120;
      z = EMBER_CENTER_Z + (rnd() - 0.5) * 110;
    }
    sPos[i * 3] = x;
    sPos[i * 3 + 1] = 0;
    sPos[i * 3 + 2] = z;
    sSeed[i * 3] = rnd();
    sSeed[i * 3 + 1] = rnd();
    sSeed[i * 3 + 2] = rnd();
  }
  const sGeo = new THREE.BufferGeometry();
  sGeo.setAttribute('position', new THREE.BufferAttribute(sPos, 3));
  sGeo.setAttribute('aSeed', new THREE.BufferAttribute(sSeed, 3));
  const sMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    fog: false,
    uniforms: { uTime: EMBER_UNIFORMS.uTime },
    vertexShader: /* glsl */ `
      uniform float uTime;
      attribute vec3 aSeed;
      varying float vAlpha;
      varying float vSeed;
      void main() {
        float speed = 0.028 + aSeed.x * 0.04;
        float rise = fract(aSeed.y + uTime * speed);
        vec3 p = position;
        p.y = 0.3 + rise * 14.0 * (0.5 + aSeed.z * 0.8);
        p.x += sin(uTime * (0.5 + aSeed.x * 0.8) + aSeed.y * 33.0) * 1.3;
        p.z += cos(uTime * (0.42 + aSeed.z * 0.6) + aSeed.x * 27.0) * 1.1;
        vec4 mv = viewMatrix * vec4(p, 1.0);
        float dist = max(1.0, -mv.z);
        gl_PointSize = clamp((4.5 + aSeed.z * 6.5) * (17.0 / dist), 1.0, 8.0);
        float flick = pow(max(0.0, sin(uTime * (2.2 + aSeed.x * 3.0) + aSeed.y * 24.0)), 2.0);
        vAlpha = smoothstep(0.0, 0.1, rise) * (1.0 - smoothstep(0.72, 1.0, rise)) * (0.25 + 0.75 * flick);
        vSeed = aSeed.z;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      varying float vAlpha;
      varying float vSeed;
      void main() {
        vec2 q = gl_PointCoord - 0.5;
        float d = length(q);
        float core = 1.0 - smoothstep(0.02, 0.16, d);
        float halo = 1.0 - smoothstep(0.08, 0.5, d);
        float a = (core * 0.9 + halo * 0.35) * vAlpha;
        if (a < 0.01) discard;
        vec3 c = mix(${glslHex(0xff8a2a)}, ${glslHex(0xffe08a)}, vSeed);
        gl_FragColor = vec4(c * (0.9 + core * 0.7), a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  sMat.customProgramCacheKey = () => 'ember_sparks';
  const sparks = new THREE.Points(sGeo, sMat);
  sparks.frustumCulled = false;
  sparks.renderOrder = 6;
  sparks.name = 'ember_sparks';

  return { ash, sparks };
}

function createSpringSteam(quality: 'high' | 'low'): THREE.Mesh {
  const centers: { x: number; y: number; z: number; islet: number; r: number; always: number }[] = [];
  for (let i = 0; i < EMBER_SPRINGS.length; i++) {
    for (const s of EMBER_SPRINGS[i]!) {
      centers.push({ x: s.x, y: 0.15, z: s.z, islet: i, r: s.r, always: 0 });
    }
  }
  for (const cur of EMBER_CURIO) {
    if (cur.kind === 'spring') centers.push({ x: cur.x, y: 0.1, z: cur.z, islet: cur.islet, r: 1.15, always: 1 });
  }
  const puffs = quality === 'high' ? 6 : 4;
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
      const seed = hashf(c * 3 + p, 11);
      const qx = [s.x - s.r * 0.3, s.x + s.r * 0.3, s.x + s.r * 0.3, s.x - s.r * 0.3];
      const qz = [s.z - s.r * 0.3, s.z - s.r * 0.3, s.z + s.r * 0.3, s.z + s.r * 0.3];
      const cu = [-1, 1, 1, -1];
      const cv = [-1, -1, 1, 1];
      for (let k = 0; k < 4; k++) {
        pos[v * 3] = qx[k]!;
        pos[v * 3 + 1] = s.y;
        pos[v * 3 + 2] = qz[k]!;
        corner[v * 2] = cu[k]!;
        corner[v * 2 + 1] = cv[k]!;
        meta[v * 4] = s.islet;
        meta[v * 4 + 1] = phase;
        meta[v * 4 + 2] = seed;
        meta[v * 4 + 3] = s.always;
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
    uniforms: { uNoiseTex: NOISE_TEXTURE_UNIFORM, uTime: EMBER_UNIFORMS.uTime },
    vertexShader: /* glsl */ `
      ${emberBloomUniformDecl}
      attribute vec2 aCorner;
      attribute vec4 aMeta;
      varying vec2 vUv;
      varying float vAlpha;
      varying float vSeed;
      ${emberFunctions}
      void main() {
        int idx = int(aMeta.x + 0.5);
        float bloom = aMeta.w > 0.5 ? 1.0 : emberLocalBloom(position.xz, idx);
        float phase = aMeta.y;
        float t = fract(uTime * 0.075 + phase);
        float size = (0.5 + t * 1.4) * (1.15 + aMeta.z * 0.5);
        vec3 center = position + vec3(sin(t * 3.0 + aMeta.z * 9.0) * 0.35, 0.25 + t * 2.3, cos(t * 2.6 + aMeta.z * 7.0) * 0.3);
        vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
        vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
        vec3 wp = center + right * aCorner.x * size + up * aCorner.y * size;
        vUv = aCorner * 0.5 + 0.5;
        vSeed = aMeta.z;
        vAlpha = bloom * smoothstep(0.0, 0.2, t) * (1.0 - smoothstep(0.62, 1.0, t));
        gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      varying vec2 vUv;
      varying float vAlpha;
      varying float vSeed;
      ${emberNoiseGLSL}
      void main() {
        vec2 q = vUv - 0.5;
        float d = length(q * vec2(1.0, 1.15));
        float n = emberFbm(vUv * 3.2 + vec2(vSeed * 5.0, -uTime * 0.22));
        float puff = (1.0 - smoothstep(0.12, 0.5, d)) * smoothstep(0.22, 0.68, n);
        float a = puff * vAlpha * 0.58;
        if (a < 0.008) discard;
        vec3 col = mix(${glslHex(0xcdece4)}, ${glslHex(0xf3e4d6)}, smoothstep(0.3, 0.8, n));
        gl_FragColor = vec4(col, a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  mat.customProgramCacheKey = () => 'ember_spring_steam';
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 5;
  mesh.name = 'ember_spring_steam';
  return mesh;
}

function createDarkIslands(quality: 'high' | 'low'): THREE.Mesh {
  const rnd = mulberry32(8842);
  const pos: number[] = [];
  const cols: number[] = [];
  const cBase = new THREE.Color(0x241d2c);
  const cMid = new THREE.Color(0x392d3b);
  const cTop = new THREE.Color(0x56414a);
  const cWarm = new THREE.Color(0x8a5340);
  const cCool = new THREE.Color(0x40354f);
  const count = quality === 'high' ? 16 : 8;
  const seeds: { x: number; z: number; R: number }[] = [];
  const offsets = [-0.55, 0.55, 0, -1.05, 1.05];
  for (const d of EMBER_ISLET_DEFS) {
    for (let k = 0; k < (quality === 'high' ? 2 : 1); k++) {
      for (let t = 0; t < 6; t++) {
        const ang = -Math.PI / 2 + offsets[(k * 2 + t) % offsets.length]! + (rnd() - 0.5) * 0.18;
        const dist = d.radius + 5 + rnd() * 8;
        const x = d.x + Math.cos(ang) * dist;
        const z = d.z + Math.sin(ang) * dist;
        const R = 1.8 + rnd() * 2.6;
        let ok = true;
        for (const o of EMBER_ISLET_DEFS) {
          if (Math.hypot(x - o.x, z - o.z) < o.radius * 1.02 + R + 1.0) {
            ok = false;
            break;
          }
        }
        if (ok) {
          seeds.push({ x, z, R });
          break;
        }
      }
    }
  }
  for (let i = 0; i < 28 && seeds.length < count; i++) {
    const ang = rnd() * Math.PI * 2;
    const rad = 14 + Math.pow(rnd(), 0.8) * 36;
    const x = EMBER_CENTER_X + Math.cos(ang) * rad;
    const z = EMBER_CENTER_Z + Math.sin(ang) * rad;
    const R = 2.1 + rnd() * 3.2;
    let ok = true;
    for (const d of EMBER_ISLET_DEFS) {
      if (Math.hypot(x - d.x, z - d.z) < d.radius * 1.02 + R + 1.2) {
        ok = false;
        break;
      }
    }
    if (ok) seeds.push({ x, z, R });
  }
  for (const sd of seeds) {
    const x = sd.x;
    const z = sd.z;
    const R = sd.R;
    const h = 0.45 + rnd() * 1.15;
    const sides = 9;
    const seed = rnd() * 9;
    const ringA: [number, number, number][] = [];
    const ringB: [number, number, number][] = [];
    const ringC: [number, number, number][] = [];
    for (let s = 0; s < sides; s++) {
      const a = (s / sides) * Math.PI * 2 + seed;
      const lump = 1 + 0.14 * Math.sin(a * 3 + seed) + 0.08 * Math.sin(a * 5 - seed);
      ringA.push([x + Math.cos(a) * R * lump, EMBER_LAVA_Y - 0.45, z + Math.sin(a) * R * lump]);
      ringB.push([
        x + Math.cos(a + 0.18) * R * 0.78 * lump,
        EMBER_LAVA_Y + h * 0.62,
        z + Math.sin(a + 0.18) * R * 0.78 * lump,
      ]);
      ringC.push([
        x + Math.cos(a + 0.32) * R * 0.42 * lump,
        EMBER_LAVA_Y + h,
        z + Math.sin(a + 0.32) * R * 0.42 * lump,
      ]);
    }
    const peak: [number, number, number] = [
      x + Math.cos(seed) * R * 0.1,
      EMBER_LAVA_Y + h * 1.06,
      z + Math.sin(seed) * R * 0.1,
    ];
    const pushTri = (
      a: [number, number, number],
      b: [number, number, number],
      c: [number, number, number],
      col: THREE.Color
    ): void => {
      const shade = 0.86 + 0.22 * Math.sin(seed + pos.length * 0.07);
      const cc = col.clone().multiplyScalar(shade);
      pos.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
      for (let k = 0; k < 3; k++) cols.push(cc.r, cc.g, cc.b);
    };
    for (let s = 0; s < sides; s++) {
      const s1 = (s + 1) % sides;
      const mid = cBase.clone().lerp(cMid, 0.35 + 0.4 * rnd());
      const top = cMid.clone().lerp(rnd() < 0.25 ? cWarm : cTop, 0.55 + 0.3 * rnd());
      if (rnd() < 0.2) mid.lerp(cCool, 0.45);
      pushTri(ringA[s]!, ringA[s1]!, ringB[s1]!, mid);
      pushTri(ringA[s]!, ringB[s1]!, ringB[s]!, mid);
      pushTri(ringB[s]!, ringB[s1]!, ringC[s1]!, top);
      pushTri(ringB[s]!, ringC[s1]!, ringC[s]!, top);
      pushTri(ringC[s]!, ringC[s1]!, peak, top);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
  geo.computeVertexNormals();
  const mat = new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: getGradientMap() });
  (mat as THREE.MeshToonMaterial & { flatShading: boolean }).flatShading = true;
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'ember_dark_islands';
  mesh.frustumCulled = false;
  return mesh;
}

export function createEmberEnvironment(quality: 'high' | 'low'): EmberEnvironmentView {
  const root = new THREE.Group();
  root.name = 'ember_environment';
  const backdrop = createBackdrop();
  root.add(backdrop.mesh);

  const { fallBases } = buildEnvironmentGeometry(quality);
  const lava = createLavaSea(fallBases);
  root.add(lava);

  const islands = createDarkIslands(quality);
  root.add(islands);

  const mistLow = createMistSheet(EMBER_LAVA_Y + 3.2, 0xf6b29a, 0xffe0bc, 0.2, 0.03, 0.014, 0.4);
  const mistHigh = createMistSheet(-6.5, 0xe9a7b0, 0xffd9c2, 0.08, 0.022, 0.02, 1.1);
  root.add(mistLow, mistHigh);
  if (quality === 'high') {
    const smoke = createMistSheet(EMBER_LAVA_Y + 6.4, 0x705768, 0xe2a48c, 0.15, 0.048, 0.036, 2.3);
    root.add(smoke);
  }

  const { ash, sparks } = createAshAndSparks(quality);
  root.add(ash, sparks);

  const steam = createSpringSteam(quality);
  root.add(steam);

  return { root };
}

const BACK_FWD = new THREE.Vector3(0, -0.766044, -0.642788);
const BACK_UP = new THREE.Vector3(0, 0.642788, -0.766044);
const BACK_RIGHT = new THREE.Vector3(1, 0, 0);
const BACK_BASIS = new THREE.Matrix4().makeBasis(BACK_RIGHT, BACK_UP, BACK_FWD);
const BACK_POS = new THREE.Vector3();

export function updateBackdropPosition(env: EmberEnvironmentView, focus: THREE.Vector3): void {
  const backdrop = env.root.getObjectByName('ember_backdrop');
  if (!backdrop) return;
  BACK_POS.set(focus.x, 18.5, focus.z + 15.5).addScaledVector(BACK_FWD, 320);
  const m = backdrop.matrix;
  m.copy(BACK_BASIS);
  m.setPosition(BACK_POS);
  // quad half-size covers the 34 degree view with a wide margin for any aspect ratio
  backdrop.matrixWorldNeedsUpdate = true;
}
