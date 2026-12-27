import * as THREE from 'three';
import { BACKDROP_ORDER } from '../drawOrder.ts';
import { mulberry32 } from '../noise.ts';
import { focusConeGLSL, focusFadeGLSL } from '../toon.ts';
import { FOREST_ISLET_DEFS, FOREST_LANDMARKS, boundaryRadius } from './layout.ts';
import type { BarkEye, Glow } from './trees.ts';
import { hexColor } from './sculpt.ts';
import { forestNoiseGLSL, forestStateGLSL, glslHex, stateUniforms } from './uniforms.ts';

const MIST_Y = -20;

interface QuadOptions {
  name: string;
  /** Two vec4 per quad. */
  a: readonly number[];
  b: readonly number[];
  uniforms?: Record<string, THREE.IUniform>;
  /** Writes `wp` (world position) from `corner` (-1..1), `iA`, `iB`, `camRight`, `camUp`. */
  vertex: string;
  /** Writes `color` (vec4) from `vUv` (-1..1), `vA`, `vB`, `vExtra`. */
  fragment: string;
  additive?: boolean;
  /** How much of what lies behind the light is covered, as a GLSL float. */
  cover?: string;
  opaque?: boolean;
  order?: number;
}

/** Many small cards moved entirely by the shader. */
function quads(o: QuadOptions): THREE.Mesh {
  const geo = new THREE.InstancedBufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
  geo.setIndex([0, 1, 2, 0, 2, 3]);
  geo.setAttribute('iA', new THREE.InstancedBufferAttribute(new Float32Array(o.a), 4));
  geo.setAttribute('iB', new THREE.InstancedBufferAttribute(new Float32Array(o.b), 4));
  geo.instanceCount = o.a.length / 4;
  const mat = new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    transparent: !o.opaque,
    depthWrite: o.opaque ?? false,
    // light covers what is behind it a little, or amber over wine red would turn into warning red
    ...(o.additive
      ? { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor }
      : { blending: THREE.NormalBlending }),
    uniforms: { ...stateUniforms(), ...o.uniforms },
    vertexShader: /* glsl */ `
      attribute vec4 iA;
      attribute vec4 iB;
      varying vec2 vUv;
      varying vec4 vA;
      varying vec4 vB;
      varying vec4 vExtra;
      varying vec3 vWPos;
      uniform vec3 uFocus;
      ${forestStateGLSL}
      void main() {
        vec2 corner = position.xy;
        vec3 camRight = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
        vec3 camUp = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
        vec3 wp = iA.xyz;
        vExtra = vec4(0.0);
        ${o.vertex}
        vUv = corner;
        vA = iA;
        vB = iB;
        vWPos = wp;
        gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec2 vUv;
      varying vec4 vA;
      varying vec4 vB;
      varying vec4 vExtra;
      varying vec3 vWPos;
      uniform vec3 uFocus;
      ${forestNoiseGLSL}
      ${forestStateGLSL}
      ${focusFadeGLSL}
      ${focusConeGLSL}
      void main() {
        vec4 color = vec4(0.0);
        ${o.fragment}
        if (color.a < 0.006) discard;
        gl_FragColor = vec4(color.rgb, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        // light is weighed after the colour space, or its thin outer parts would end in a hard edge
        gl_FragColor = ${o.additive ? `vec4(gl_FragColor.rgb * color.a, color.a * ${o.cover ?? '0.3'})` : 'vec4(gl_FragColor.rgb, color.a)'};
      }
    `,
  });
  mat.customProgramCacheKey = () => `forest_${o.name}`;
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = `forest_${o.name}`;
  mesh.frustumCulled = false;
  if (o.order !== undefined) mesh.renderOrder = o.order;
  return mesh;
}

/** The depth of the wood behind everything: rows of dim trunks in moonlit mist, and the moon itself. */
function createBackdrop(): THREE.Mesh {
  const home = FOREST_ISLET_DEFS[4]!;
  const mat = new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    depthWrite: false,
    uniforms: { ...stateUniforms(), uHome: { value: new THREE.Vector2(home.x, home.z) } },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        gl_Position.z = gl_Position.w;
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec2 vUv;
      uniform vec3 uFocus;
      uniform vec2 uHome;
      ${forestNoiseGLSL}
      ${forestStateGLSL}
      void main() {
        float h = (vUv.y - 0.5) * 2.0;
        float x = (vUv.x - 0.5) * 3.5;
        float b = uSkyBloom;
        vec3 low = mix(${glslHex(0x7d928b)}, ${glslHex(0x93a5c6)}, b);
        vec3 high = mix(${glslHex(0x4e6563)}, ${glslHex(0x3f5288)}, b);
        vec3 c = mix(low, high, smoothstep(0.1, 1.0, h));
        for (int k = 0; k < 4; k++) {
          float fk = float(k);
          float shift = uFocus.x * (0.004 + fk * 0.003);
          // the rows lean together downwards, as tall trunks do from above
          float q = (x * (1.25 - h * 0.22) + shift) * (3.4 - fk * 0.6) + fk * 5.3;
          float id = floor(q);
          float f = fract(q) - 0.5;
          float seed = forestHash(vec2(id, fk));
          float w = 0.06 + 0.13 * seed;
          float d = abs(f - (seed - 0.5) * 0.4 + 0.02 * sin(h * 5.0 + seed * 9.0));
          float trunk = (1.0 - smoothstep(w * 0.9, w, d)) * step(0.3, seed);
          float birch = step(0.62, forestHash(vec2(id, fk + 7.0)));
          vec3 tc = mix(mix(${glslHex(0x3c4c50)}, ${glslHex(0x6d7f7c)}, birch), mix(${glslHex(0x2f3560)}, ${glslHex(0x9fb0d8)}, birch), b);
          float haze = 0.72 - fk * 0.16;
          tc = mix(tc, c, haze + (1.0 - smoothstep(-0.2, 0.7, h)) * 0.25);
          c = mix(c, tc, trunk * 0.9);
          float crowns = forestFbm(vec2(x * 3.0 + shift * 3.0 + fk * 4.0, fk * 3.0 + h * 2.0));
          float leaf = smoothstep(0.55, 0.62, crowns + (h - 0.82 - 0.05 * fk) * 0.9);
          c = mix(c, mix(mix(${glslHex(0x4c4448)}, ${glslHex(0x6a3350)}, b), c, haze * 0.7), leaf * 0.85);
        }
        // the moon hangs over the last clearing
        vec2 m = vec2(x - (uHome.x - uFocus.x) * 0.035, (h - 0.75 + (uFocus.z - uHome.y + 10.0) * 0.012) * 1.02);
        float r = length(m);
        float near = uMoon * (1.0 - smoothstep(34.0, 60.0, distance(uFocus.xz, uHome)));
        c += ${glslHex(0x9db4ee)} * exp(-r * r * 6.0) * near * 0.7;
        float disc = 1.0 - smoothstep(0.21, 0.216, r);
        vec3 face = mix(${glslHex(0xf4f1e2)}, ${glslHex(0xcfd6e6)}, smoothstep(0.45, 0.65, forestFbm(m * 9.0 + 4.0)) * 0.6);
        c = mix(c, face, disc * near);
        float sea = forestFbm(vec2(x * 2.2 + uSkyTime * 0.02, h * 4.0));
        c = mix(c, low * 1.06, (1.0 - smoothstep(0.0, 0.42, h + (sea - 0.5) * 0.3)));
        gl_FragColor = vec4(forestNight(c), 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        gl_FragColor.rgb += (forestHash(gl_FragCoord.xy * vec2(0.73, 1.31)) - 0.5) * (3.0 / 255.0);
      }
    `,
  });
  mat.customProgramCacheKey = () => 'forest_backdrop';
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(560, 203), mat);
  mesh.name = 'forest_backdrop';
  mesh.frustumCulled = false;
  mesh.renderOrder = BACKDROP_ORDER;
  mesh.matrixAutoUpdate = false;
  return mesh;
}

/** Sea of mist: soft billows lit from one side. */
function createMistSea(): THREE.Mesh {
  const geo = new THREE.PlaneGeometry(420, 420);
  geo.rotateX(-Math.PI / 2);
  geo.translate(12, MIST_Y, -45);
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: stateUniforms(),
    vertexShader: /* glsl */ `
      varying vec3 vWPos;
      void main() {
        vWPos = position;
        gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vWPos;
      ${forestNoiseGLSL}
      ${forestStateGLSL}
      float billow(vec2 p) {
        vec2 t = vec2(uSkyTime * 0.012, uSkyTime * 0.005);
        return forestFbm(p * 0.052 + t) * 0.65 + forestFbm(forestRot(p) * 0.13 - t * 1.7 + 4.0) * 0.35;
      }
      void main() {
        vec2 p = vWPos.xz;
        float n = billow(p);
        float slope = (billow(p + vec2(-1.6, 1.7)) - n) * 6.0;
        vec3 shade = mix(${glslHex(0x566c69)}, ${glslHex(0x5a6b9c)}, uSkyBloom);
        vec3 mid = mix(${glslHex(0x71867f)}, ${glslHex(0x8397bf)}, uSkyBloom);
        vec3 lit = mix(${glslHex(0x90a59b)}, ${glslHex(0xc3d2e8)}, uSkyBloom);
        vec3 c = mix(shade, mid, smoothstep(0.3, 0.58, n));
        c = mix(c, lit, clamp(smoothstep(0.5, 0.8, n) * 0.8 - slope * 0.7, 0.0, 1.0) * 0.85);
        c *= 1.0 + uMoon * 0.08;
        float dist = distance(cameraPosition.xz, p);
        float a = 1.0 - smoothstep(40.0, 66.0, dist);
        if (a < 0.01) discard;
        gl_FragColor = vec4(forestNight(c), a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  mat.customProgramCacheKey = () => 'forest_mist_sea';
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'forest_mist_sea';
  mesh.frustumCulled = false;
  mesh.renderOrder = -6;
  return mesh;
}

/** Veils of mist between the rim and the crowns behind it. */
function createVeils(quality: 'high' | 'low'): THREE.Mesh {
  const rnd = mulberry32(612);
  const a: number[] = [];
  const b: number[] = [];
  for (const d of FOREST_ISLET_DEFS) {
    const n = Math.round(d.radius * (quality === 'high' ? 1 : 0.55));
    for (let k = 0; k < n; k++) {
      const ang = ((k + rnd()) / n) * Math.PI * 2;
      const r = boundaryRadius(d.index, ang) + 2.5 + rnd() * 7;
      a.push(d.x + Math.cos(ang) * r, -3.6 - rnd() * 5, d.z + Math.sin(ang) * r, 3.6 + rnd() * 3.4);
      b.push(d.index, rnd(), rnd(), 0);
    }
  }
  return quads({
    name: 'veils',
    a,
    b,
    order: 1,
    vertex: /* glsl */ `
      float t = uClock[int(iB.x + 0.5)];
      wp.x += sin(t * 0.12 + iB.y * 9.0) * 1.2;
      wp += vec3(1.0, 0.0, 0.0) * corner.x * iA.w * 1.7 + vec3(0.0, 0.35, -0.94) * corner.y * iA.w * 0.8;
    `,
    fragment: /* glsl */ `
      float r = length(vUv);
      float n = forestFbm(vUv * 1.8 + vB.yz * 20.0);
      float heal = forestBloom(vWPos.xz, int(vB.x + 0.5));
      float soft = (1.0 - smoothstep(0.1, 1.0, r)) * smoothstep(0.25, 0.7, n);
      color = vec4(forestNight(mix(${glslHex(0x8a9f96)}, ${glslHex(0xb6c8e6)}, heal)), soft * 0.42);
    `,
  });
}

/** Leaves in the air. In a sick wood they hang as if they forgot to fall. */
function createLeaves(quality: 'high' | 'low'): THREE.Mesh {
  const rnd = mulberry32(3141);
  const a: number[] = [];
  const b: number[] = [];
  for (const d of FOREST_ISLET_DEFS) {
    const n = Math.round(((quality === 'high' ? 0.2 : 0.14) * Math.PI * d.radius * d.radius) / 1.4);
    for (let k = 0; k < n; k++) {
      const ang = rnd() * Math.PI * 2;
      const r = Math.sqrt(rnd()) * (d.radius + 3);
      a.push(d.x + Math.cos(ang) * r, rnd() * 9, d.z + Math.sin(ang) * r, 0.1 + rnd() * 0.07);
      b.push(d.index, rnd(), rnd(), rnd());
    }
  }
  return quads({
    name: 'air_leaves',
    a,
    b,
    opaque: true,
    vertex: /* glsl */ `
      int idx = int(iB.x + 0.5);
      float heal = forestBloom(iA.xz, idx);
      float t = uClock[idx] * heal;
      float y = mod(iA.y - t * (0.34 + iB.y * 0.3), 9.0);
      wp.y = y + 0.05;
      float ph = iB.z * 6.2831853;
      wp.x += sin(y * 1.1 + ph) * 0.7;
      wp.z += cos(y * 0.8 + ph * 1.7) * 0.5;
      float yaw = ph + y * 0.9;
      float roll = sin(y * 1.9 + ph) * 0.9;
      vec3 u = vec3(cos(yaw), 0.35 * sin(roll), sin(yaw));
      vec3 v = vec3(-sin(yaw) * cos(roll), sin(roll) * 0.8, cos(yaw) * cos(roll));
      // they rest on the ground a moment before the next one lets go
      float fade = smoothstep(0.0, 0.5, y) * (1.0 - smoothstep(8.2, 9.0, y));
      float s = iA.w * mix(1.0, fade, heal);
      wp += u * corner.x * s * 1.5 + v * corner.y * s;
      vExtra = vec4(heal, roll, 0.0, 0.0);
    `,
    fragment: /* glsl */ `
      float t = vUv.x;
      float w = 0.72 * (1.0 - t * t) * (1.0 - 0.38 * t);
      if (abs(vUv.y + 0.12 * t * t) > w || focusConeCut(vWPos, gl_FragCoord.xy)) discard;
      vec3 c = vB.w < 0.36 ? ${glslHex(0x8e3850)} : (vB.w < 0.72 ? ${glslHex(0xb9653f)} : ${glslHex(0xd9a05a)});
      c *= 0.86 + 0.2 * vExtra.y + 0.2 * (1.0 - smoothstep(0.0, 0.1, abs(vUv.y)));
      color = vec4(forestTint(c, 0.35 + 0.65 * vExtra.x) * (1.0 - 0.45 * uNight), 1.0);
    `,
  });
}

/** Amber clouds of fireflies along the rim, a few strays over the middle. */
function createFireflies(quality: 'high' | 'low'): THREE.Mesh {
  const rnd = mulberry32(2222);
  const a: number[] = [];
  const b: number[] = [];
  const swarm = (islet: number, x: number, y: number, z: number, spread: number, n: number): void => {
    for (let k = 0; k < n; k++) {
      const g = (): number => (rnd() + rnd() + rnd() - 1.5) * spread;
      a.push(x + g(), Math.max(0.35, y + g() * 0.55), z + g(), 0.05 + rnd() * 0.05);
      b.push(islet, rnd(), rnd(), rnd());
    }
  };
  const many = quality === 'high' ? 1 : 0.55;
  for (const d of FOREST_ISLET_DEFS) {
    const clouds = Math.round(d.radius * 0.42);
    for (let k = 0; k < clouds; k++) {
      const ang = ((k + rnd() * 0.7) / clouds) * Math.PI * 2;
      const r = boundaryRadius(d.index, ang) * (0.82 + rnd() * 0.2);
      swarm(d.index, d.x + Math.cos(ang) * r, 1.4 + rnd() * 0.8, d.z + Math.sin(ang) * r, 1.7, Math.round(17 * many));
    }
    swarm(d.index, d.x, 1.8, d.z, d.radius * 0.9, Math.round(d.radius * 1.1 * many));
  }
  const s = FOREST_LANDMARKS.stump;
  swarm(1, s.x, 2.6, s.z, 1.9, Math.round(56 * many));
  return quads({
    name: 'fireflies',
    cover: '0.85',
    a,
    b,
    additive: true,
    order: 8,
    vertex: /* glsl */ `
      int idx = int(iB.x + 0.5);
      float heal = forestBloom(iA.xz, idx);
      float t = uTime * (0.3 + iB.y * 0.35);
      float ph = iB.z * 6.2831853;
      wp += vec3(sin(t + ph) * 0.55 + sin(t * 2.3 + ph * 2.0) * 0.16, sin(t * 1.4 + ph * 3.0) * 0.3 - (1.0 - heal) * 1.2, cos(t * 0.9 + ph) * 0.5);
      float blink = 0.35 + 0.65 * smoothstep(-0.5, 0.7, sin(uTime * (0.9 + iB.w) + ph * 5.0));
      vExtra.x = heal * blink;
      wp += (camRight * corner.x + camUp * corner.y) * iA.w * (4.2 + 1.8 * uNight);
    `,
    fragment: /* glsl */ `
      float r = length(vUv);
      float core = 1.0 - smoothstep(0.11, 0.24, r);
      float halo = pow(max(0.0, 1.0 - r), 2.6);
      vec3 c = mix(${glslHex(0xff9c38)}, ${glslHex(0xffe6a4)}, core);
      color = vec4(c, (core + halo * 0.7) * vExtra.x);
    `,
  });
}

/** Moonlight that falls through the crowns, with the pool of light it leaves on the moss. */
function createBeams(quality: 'high' | 'low'): THREE.Mesh {
  const rnd = mulberry32(161);
  const a: number[] = [];
  const b: number[] = [];
  for (const d of FOREST_ISLET_DEFS) {
    const n = Math.round(d.radius * (quality === 'high' ? 0.42 : 0.28));
    for (let k = 0; k < n; k++) {
      const ang = ((k + rnd() * 0.6) / n) * Math.PI * 2 + 0.4;
      const r = d.radius * (0.42 + rnd() * 0.48);
      const w = 0.7 + rnd() * 1.1;
      a.push(d.x + Math.cos(ang) * r, 0.05, d.z + Math.sin(ang) * r, w);
      b.push(d.index, rnd(), rnd(), 0);
      a.push(d.x + Math.cos(ang) * r, 0.06, d.z + Math.sin(ang) * r, w);
      b.push(d.index, a[a.length - 4]! % 1, rnd(), 1);
    }
  }
  return quads({
    name: 'moonbeams',
    a,
    b,
    additive: true,
    order: 6,
    vertex: /* glsl */ `
      int idx = int(iB.x + 0.5);
      float heal = forestBloom(iA.xz, idx);
      vExtra.x = (1.0 - uNight) * smoothstep(0.35, 1.0, heal) * (0.75 + 0.25 * sin(uTime * 0.35 + iB.y * 20.0)) * (1.0 + (idx == 4 ? uMoon * 0.8 : 0.0));
      if (iB.w > 0.5) {
        wp += vec3(corner.x * iA.w * 1.5, 0.0, corner.y * iA.w * 1.1);
      } else {
        float up = corner.y * 0.5 + 0.5;
        wp += vec3(-0.5, 0.86, -0.1) * up * 11.0 + vec3(1.0, 0.1, 0.25) * corner.x * iA.w * (1.0 + up * 0.7);
      }
    `,
    fragment: /* glsl */ `
      vec3 c = ${glslHex(0xc6d8ff)};
      if (vB.w > 0.5) {
        float r = length(vUv);
        float leaf = 0.55 + 0.45 * smoothstep(0.35, 0.6, forestFbm(vWPos.xz * 1.6 + 5.0));
        color = vec4(c, (1.0 - smoothstep(0.1, 1.0, r)) * 0.26 * leaf * vExtra.x);
      } else {
        float up = vUv.y * 0.5 + 0.5;
        float side = 1.0 - smoothstep(0.0, 1.0, abs(vUv.x));
        float streaks = 0.55 + 0.45 * forestNoise(vec2(vUv.x * 4.0 + vB.y * 30.0, uTime * 0.12));
        color = vec4(c, side * side * streaks * smoothstep(0.0, 0.3, up) * (1.0 - smoothstep(0.3, 0.95, up)) * 0.55 * vExtra.x);
      }
    `,
  });
}

/** Soft light around lanterns, mushrooms and the hollow stump. */
function createGlows(glows: readonly Glow[]): THREE.Mesh {
  const a: number[] = [];
  const b: number[] = [];
  for (const g of glows) {
    const c = hexColor(g.hex);
    a.push(g.x, g.y, g.z, g.r);
    b.push(c.r, c.g, c.b, g.strength);
  }
  return quads({
    name: 'glows',
    a,
    b,
    additive: true,
    order: 6,
    vertex: /* glsl */ `
      float heal = forestBloom(iA.xz, forestNearest(iA.xz));
      // lamps are all the light there is without a moon, also where the wood is still sick
      vExtra.x = max(heal, 0.75 * uNight) * (1.0 + 0.5 * uNight) * iB.w * (0.9 + 0.1 * sin(uTime * 1.9 + iA.x * 11.0 + iA.z * 7.0));
      vec3 toCam = normalize(cameraPosition - wp);
      wp += toCam * 0.5 + (camRight * corner.x + camUp * corner.y) * iA.w;
    `,
    fragment: /* glsl */ `
      float r = length(vUv);
      float g = pow(max(0.0, 1.0 - r), 2.2);
      color = vec4(vB.rgb, min(1.0, g * 1.5 * vExtra.x));
    `,
  });
}

/** Eyes in the bark: the watching trees keep theirs, elsewhere one pair opens now and then while the wood is sick. */
function createEyes(eyes: readonly BarkEye[]): THREE.Mesh {
  const a: number[] = [];
  const b: number[] = [];
  for (const e of eyes) {
    const gap = e.watcher ? 1.28 : 1.45;
    for (const side of [-1, 1]) {
      const x = e.x - Math.sin(e.facing) * side * e.size * gap;
      const z = e.z + Math.cos(e.facing) * side * e.size * gap;
      // the pair follows the round of the trunk
      const back = e.size * e.size * 0.34;
      a.push(x - Math.cos(e.facing) * back, e.y, z - Math.sin(e.facing) * back, e.size);
      b.push(e.islet, e.facing + side * 0.16, e.seed, (e.watcher ? 1 : 0) * 2 + (side > 0 ? 1 : 0));
    }
  }
  return quads({
    name: 'bark_eyes',
    a,
    b,
    order: 3,
    vertex: /* glsl */ `
      vec3 n = vec3(cos(iB.y), 0.12, sin(iB.y));
      vec3 u = vec3(-sin(iB.y), 0.0, cos(iB.y));
      wp += n * (0.1 + iA.w * 0.1) + u * corner.x * iA.w * 1.25 + vec3(0.0, 1.0, 0.0) * corner.y * iA.w;
      vec2 to = uFocus.xz - iA.xz;
      vec2 look = vec2(clamp(dot(normalize(to), u.xz), -1.0, 1.0), 1.0 - smoothstep(4.0, 16.0, length(to)));
      vExtra = vec4(forestBloom(iA.xz, int(iB.x + 0.5)), look, 0.0);
    `,
    fragment: /* glsl */ `
      if (focusConeCut(vWPos, gl_FragCoord.xy)) discard;
      float watcher = step(1.5, vB.w);
      float heal = vExtra.x;
      vec2 p = vec2(vUv.x * 1.25, vUv.y);
      float cyc = fract(uTime / (watcher > 0.5 ? 6.5 : 9.0) + vB.z);
      float blink = 1.0 - smoothstep(0.0, 0.02, 0.03 - abs(cyc - 0.5));
      float open = watcher > 0.5 ? mix(0.62, 0.3, heal) * blink
        : smoothstep(0.3, 0.34, cyc) * (1.0 - smoothstep(0.6, 0.63, cyc)) * blink * 0.8 * (1.0 - smoothstep(0.1, 0.5, heal));
      float along = clamp(p.x / 0.92, -1.0, 1.0);
      float arch = 1.0 - along * along;
      float up = arch * 0.72 * open;
      float down = -arch * 0.34 * min(1.0, open * 1.8);
      float aa = fwidth(p.y) * 1.2 + 0.01;
      float eye = smoothstep(down - aa, down + aa, p.y) * (1.0 - smoothstep(up - aa, up + aa, p.y)) * step(abs(p.x), 0.92);
      vec3 iris = mix(${glslHex(0xe8b65a)}, ${glslHex(0xffd98c)}, heal);
      vec2 ip = p - vec2(vExtra.y * 0.26, 0.1 - 0.06 * vExtra.z);
      float ir = length(ip);
      vec3 c = mix(${glslHex(0xd9cfae)}, iris, 1.0 - smoothstep(0.34, 0.38, ir));
      c = mix(c, ${glslHex(0x9a5f34)}, smoothstep(0.24, 0.36, ir) * (1.0 - smoothstep(0.36, 0.39, ir)) * 0.7);
      c = mix(c, ${glslHex(0x241a30)}, 1.0 - smoothstep(0.13, 0.17, length(ip * vec2(1.5, 1.0))));
      c = mix(c, vec3(1.0), 1.0 - smoothstep(0.05, 0.08, length(ip - vec2(-0.1, 0.12))));
      c *= 0.72 + 0.28 * smoothstep(up, up - 0.24, p.y);
      if (watcher > 0.5) {
        // heavy lids and the rings of an old knot around them
        float knot = length(vec2(p.x / 1.12, p.y / 0.86));
        float rings = 0.5 + 0.5 * sin(knot * 30.0 + forestNoise(p * 3.0) * 3.0);
        vec3 bark = mix(${glslHex(0x3f3040)}, ${glslHex(0x7c626a)}, rings * 0.6 + 0.25 * smoothstep(-0.5, 0.6, p.y));
        float lid = smoothstep(up - 0.02, up + 0.05, p.y) * (1.0 - smoothstep(arch * 0.72, arch * 0.72 + 0.05, p.y));
        bark = mix(bark, ${glslHex(0x9c8288)}, lid * 0.6);
        bark = mix(bark, ${glslHex(0x2a2030)}, (1.0 - smoothstep(0.02, 0.07, abs(p.y - up))) * step(abs(p.x), 0.95) * 0.85);
        vec3 k = mix(forestTint(bark, heal), c, eye);
        color = vec4(k, 1.0 - smoothstep(0.9, 1.0, knot + (forestNoise(p * 4.0 + vB.z * 9.0) - 0.5) * 0.12));
      } else {
        color = vec4(c * 0.95, eye);
      }
    `,
  });
}

/** Loose pages of a book, drifting far below. */
function createPages(): THREE.Mesh {
  const rnd = mulberry32(77);
  const a: number[] = [];
  const b: number[] = [];
  for (let k = 0; k < 26; k++) {
    a.push(-45 + rnd() * 110, -7 - rnd() * 8, -118 + rnd() * 140, 0.34 + rnd() * 0.16);
    b.push(rnd(), rnd(), rnd(), rnd());
  }
  return quads({
    name: 'pages',
    a,
    b,
    opaque: true,
    vertex: /* glsl */ `
      float t = uTime * (0.35 + iB.x * 0.25);
      float ph = iB.y * 6.2831853;
      wp.x = mod(iA.x + 45.0 + t * 1.3, 110.0) - 45.0;
      wp.y += sin(t * 0.9 + ph) * 1.1;
      wp.z += sin(t * 0.5 + ph * 2.0) * 1.8;
      float yaw = ph + t * 0.6;
      float roll = sin(t * 1.7 + ph) * 0.8;
      vec3 u = vec3(cos(yaw), 0.0, sin(yaw));
      vec3 v = vec3(-sin(yaw) * cos(roll), sin(roll), cos(yaw) * cos(roll));
      wp += u * corner.x * iA.w * 0.74 + v * corner.y * iA.w;
      wp.y += corner.x * corner.x * 0.12;
    `,
    fragment: /* glsl */ `
      float line = smoothstep(0.55, 0.7, abs(fract(vUv.y * 4.5) - 0.5) * 2.0) * step(abs(vUv.x), 0.7) * step(abs(vUv.y), 0.8);
      vec3 c = mix(${glslHex(0xe9e2cf)}, ${glslHex(0x9a94a0)}, line * 0.55);
      color = vec4(mix(c * vec3(0.72, 0.8, 0.78), c, uSkyBloom), 1.0);
    `,
  });
}

export interface ForestEnvironmentView {
  root: THREE.Group;
  follow(focus: THREE.Vector3): void;
}

const FORWARD = new THREE.Vector3(0, -0.766044, -0.642788);
const BASIS = new THREE.Matrix4().makeBasis(
  new THREE.Vector3(1, 0, 0),
  new THREE.Vector3(0, 0.642788, -0.766044),
  FORWARD
);

export function createForestEnvironment(
  quality: 'high' | 'low',
  glows: readonly Glow[],
  eyes: readonly BarkEye[]
): ForestEnvironmentView {
  const root = new THREE.Group();
  root.name = 'forest_environment';
  const backdrop = createBackdrop();
  root.add(
    backdrop,
    createMistSea(),
    createVeils(quality),
    createLeaves(quality),
    createFireflies(quality),
    createBeams(quality),
    createGlows(glows),
    createEyes(eyes),
    createPages()
  );
  const at = new THREE.Vector3();
  return {
    root,
    follow(focus): void {
      at.set(focus.x, 18.5, focus.z + 15.5).addScaledVector(FORWARD, 320);
      backdrop.matrix.copy(BASIS).setPosition(at);
      backdrop.matrixWorldNeedsUpdate = true;
    },
  };
}
