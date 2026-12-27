import * as THREE from 'three';
import { Sculpt } from '../forest/sculpt.ts';
import { mulberry32 } from '../noise.ts';
import { focusConeGLSL, focusFadeGLSL } from '../toon.ts';
import { hexColor } from '../forest/sculpt.ts';
import { CORALS, coral } from './furnish.ts';
import type { Glow } from './furnish.ts';
import { ARCHIVE_ISLET_DEFS, ARCHIVE_LANDMARKS } from './layout.ts';
import { HUES, PAINT, createPropMaterial } from './paint.ts';
import { bridgeDistance, clearHeight, freeGround, onRim, rimPoints } from './places.ts';
import { archiveNoiseGLSL, archiveStateGLSL, glslHex, stateUniforms } from './uniforms.ts';

const BED_Y = -24;

interface CardOptions {
  name: string;
  /** Two vec4 per card. */
  a: readonly number[];
  b: readonly number[];
  /** Writes `wp` (world position) from `corner` (-1..1), `iA`, `iB`, `camRight`, `camUp`. */
  vertex: string;
  /** Writes `color` from `vUv` (-1..1), `vA`, `vB`, `vExtra`. For light, `color.a` is how strong it is. */
  fragment: string;
  light?: boolean;
  /** How much of what lies behind the light is covered, as a GLSL float. */
  cover?: string;
  opaque?: boolean;
  order?: number;
}

/** Many small cards moved entirely by the shader. */
function cards(o: CardOptions): THREE.Mesh {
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
    ...(o.light
      ? { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor }
      : { blending: THREE.NormalBlending }),
    uniforms: stateUniforms(),
    vertexShader: /* glsl */ `
      attribute vec4 iA;
      attribute vec4 iB;
      varying vec2 vUv;
      varying vec4 vA;
      varying vec4 vB;
      varying vec4 vExtra;
      varying vec3 vWPos;
      ${archiveStateGLSL}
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
      ${archiveNoiseGLSL}
      ${archiveStateGLSL}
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
        gl_FragColor = ${o.light ? `vec4(gl_FragColor.rgb * color.a, color.a * ${o.cover ?? '0.25'})` : 'vec4(gl_FragColor.rgb, color.a)'};
      }
    `,
  });
  mat.customProgramCacheKey = () => `archive_${o.name}`;
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = `archive_${o.name}`;
  mesh.frustumCulled = false;
  if (o.order !== undefined) mesh.renderOrder = o.order;
  return mesh;
}

/** The bottom of the sea: rippled sand, sunken streets, and light that plays over them. */
function createBed(): THREE.Mesh {
  const geo = new THREE.PlaneGeometry(460, 460);
  geo.rotateX(-Math.PI / 2);
  geo.translate(-10, BED_Y, -45);
  const mat = new THREE.ShaderMaterial({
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
      ${archiveNoiseGLSL}
      ${archiveStateGLSL}
      void main() {
        vec2 p = vWPos.xz;
        float wide = forestFbm(p * 0.035 + 3.0);
        float mid = forestFbm(p * 0.13 + 7.0);
        vec3 deep = deepWater();
        vec3 pale = archiveNight(mix(${glslHex(0x6f8b94)}, ${glslHex(0x5cc0bb)}, uSkyBloom));
        vec3 dark = archiveNight(mix(${glslHex(0x3a5260)}, ${glslHex(0x146a80)}, uSkyBloom));
        // red ink spreads through the deep
        float bleed = smoothstep(0.52, 0.8, forestFbm(p * 0.05 + vec2(uTime * 0.008, 3.0 - uTime * 0.005)));
        pale = mix(pale, ${glslHex(0x8c1a34)}, bleed * 0.75 * uNight);
        deep = mix(deep, ${glslHex(0x57122c)}, bleed * 0.7 * uNight);
        vec3 c = mix(deep, pale, smoothstep(0.42, 0.72, wide) * 0.62);
        c = mix(c, dark, (1.0 - smoothstep(0.26, 0.48, wide)) * 0.7);
        float ripple = sin(p.y * 1.5 + 5.0 * forestNoise(p * 0.16) + p.x * 0.35);
        c *= 1.0 + 0.035 * ripple * smoothstep(0.4, 0.6, wide);
        c = mix(c, dark, smoothstep(0.62, 0.7, mid) * 0.3);
        // blocks and lanes of the drowned city
        vec2 q = forestRot(p) / 9.0;
        vec2 id = floor(q);
        vec2 v = abs(fract(q) - 0.5);
        float house = step(max(v.x, v.y), 0.3 + 0.1 * forestHash(id)) * step(0.45, forestHash(id + 5.0));
        c = mix(c, mix(dark, deep, 0.4), house * 0.4);
        c += c * caustics(p * 0.24, uSkyTime * 0.8) * 0.42 * uSkyBloom;
        c = mix(c, c * vec3(1.35, 1.1, 0.8) + vec3(0.05, 0.03, 0.0), uDawn * 0.7);
        // the haze of the far water
        float far = smoothstep(46.0, 110.0, distance(cameraPosition.xz, p));
        c = mix(c, mix(deep, pale, 0.35), far * 0.85);
        gl_FragColor = vec4(c, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        gl_FragColor.rgb += (forestHash(gl_FragCoord.xy * vec2(0.73, 1.31)) - 0.5) * (2.5 / 255.0);
      }
    `,
  });
  mat.customProgramCacheKey = () => 'archive_bed';
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'archive_bed';
  mesh.frustumCulled = false;
  return mesh;
}

/** Drowned towers of shelves around and below the halls, gardens of coral on their roofs. */
function createTowers(quality: 'high' | 'low'): THREE.Mesh {
  const rnd = mulberry32(3307);
  const sc = new Sculpt();
  const placed: { x: number; z: number; r: number }[] = [];
  const want = quality === 'high' ? 58 : 40;
  for (let k = 0; k < 900 && placed.length < want; k++) {
    const x = -84 + rnd() * 136;
    const z = -142 + rnd() * 172;
    const r = 2 + rnd() * 2.6;
    let near = Infinity;
    for (const d of ARCHIVE_ISLET_DEFS) near = Math.min(near, Math.hypot(x - d.x, z - d.z) - d.radius * 1.12);
    if (near < r + 2.4 || near > 30) continue;
    if (bridgeDistance(x, z) < r + 2.4) continue;
    if (placed.some((p) => Math.hypot(p.x - x, p.z - z) < p.r + r + 0.8)) continue;
    placed.push({ x, z, r });
    const top = Math.min(-3.4 - rnd() * 9 - near * 0.12, clearHeight(x, z, r) - 2);
    const round = rnd() < 0.45;
    const segs = round ? 14 : 4;
    const turn = rnd() * 1.5;
    const rr = round ? r : r * 1.3;
    const wall = 0.36 * Math.round((Math.PI * 2 * rr) / 0.36);
    const shell = (
      from: number,
      to: number,
      rad: number,
      hex: number,
      surface: (typeof PAINT)[keyof typeof PAINT],
      moss: number
    ): void => {
      const color = new THREE.Color(hex);
      for (let s = 0; s < segs; s++) {
        const a = turn + (s / segs) * Math.PI * 2;
        const b = turn + ((s + 1) / segs) * Math.PI * 2;
        const m = (a + b) / 2;
        const base = sc.count;
        for (const [q, y] of [
          [a, from],
          [b, from],
          [b, to],
          [a, to],
        ] as const) {
          const n = round ? q : m;
          sc.vertex(
            [x + Math.cos(q) * rad, y, z + Math.sin(q) * rad],
            [Math.cos(n), 0, Math.sin(n)],
            color,
            ((q - turn) / (Math.PI * 2)) * wall + k * 3,
            y + 60,
            { surface, moss }
          );
        }
        sc.quad(base, base + 1, base + 2, base + 3);
      }
    };
    shell(top, BED_Y - 0.5, rr, HUES.wood, PAINT.spines, 0);
    shell(top + 0.7, top, rr * 1.08, HUES.marbleShade, PAINT.marble, 0.3);
    sc.plate([x, top + 0.7, z], rr * 1.08, HUES.marble, {
      surface: PAINT.marble,
      moss: 0.55,
      segs: round ? 14 : 4,
      seed: 0,
    });
    if (!round) {
      // the plate of a square tower must turn with its walls
      const n = sc.count - 5;
      for (let s = 0; s <= 4; s++) {
        const a = turn + (s / 4) * Math.PI * 2;
        sc.pos[(n + s) * 3] = x + Math.cos(a) * rr * 1.08;
        sc.pos[(n + s) * 3 + 2] = z + Math.sin(a) * rr * 1.08;
      }
    }
    const heads = quality === 'high' ? 3 + Math.floor(rnd() * 4) : 2;
    for (let h = 0; h < heads; h++) {
      const a = rnd() * 6.28;
      const q = Math.sqrt(rnd()) * r * 0.72;
      coral(
        sc,
        x + Math.cos(a) * q,
        top + 0.66,
        z + Math.sin(a) * q,
        0.8 + rnd() * 1.1,
        CORALS[Math.floor(rnd() * CORALS.length)]!,
        rnd
      );
    }
  }
  const mesh = new THREE.Mesh(sc.geometry(), createPropMaterial({ islet: -1 }));
  mesh.name = 'archive_towers';
  return mesh;
}

/** Kelp like green bookmarks: long ribbons with a notched end. */
function createKelp(quality: 'high' | 'low'): THREE.Mesh {
  const rnd = mulberry32(88);
  const { throne, orrery } = ARCHIVE_LANDMARKS;
  const spots: number[] = [];
  const looks: number[] = [];
  const grow = (x: number, z: number, foot: number, top: number, islet: number): void => {
    if (top - foot < 1.5) return;
    // nothing grows before the armchair or through the orrery
    if (Math.abs(x - throne.x) < 9.6 && z < throne.z + 5) return;
    if (Math.hypot(x - orrery.x, z - orrery.z + 3.9) < 6.4) return;
    spots.push(x, foot, z, top - foot);
    looks.push(islet, rnd(), rnd(), 0.13 + rnd() * 0.11);
  };
  for (const d of ARCHIVE_ISLET_DEFS) {
    rimPoints(d.index, quality === 'high' ? 1.5 : 2.6, 3.6).forEach((q) => {
      if (rnd() < 0.35 || bridgeDistance(q.x, q.z) < 4.4) return;
      const n = 1 + Math.floor(rnd() * 3);
      for (let k = 0; k < n; k++) {
        const x = q.x + (rnd() - 0.5) * 2 + Math.cos(q.out) * rnd() * 2.5;
        const z = q.z + (rnd() - 0.5) * 2 + Math.sin(q.out) * rnd() * 2.5;
        const free = clearHeight(x, z, 0.9) - 0.5;
        grow(x, z, -13 - rnd() * 5, Math.min(free, -5 + rnd() * 11), d.index);
      }
    });
  }
  const steps = 9;
  const pos: number[] = [];
  const idx: number[] = [];
  for (let k = 0; k <= steps; k++) pos.push(-1, k / steps, 0, 1, k / steps, 0);
  for (let k = 0; k < steps; k++) idx.push(k * 2, k * 2 + 1, k * 2 + 3, k * 2, k * 2 + 3, k * 2 + 2);
  const geo = new THREE.InstancedBufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.setAttribute('iSpot', new THREE.InstancedBufferAttribute(new Float32Array(spots), 4));
  geo.setAttribute('iLook', new THREE.InstancedBufferAttribute(new Float32Array(looks), 4));
  geo.instanceCount = spots.length / 4;
  const mat = new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: stateUniforms(),
    vertexShader: /* glsl */ `
      attribute vec4 iSpot;
      attribute vec4 iLook;
      varying vec2 vAt;
      varying vec3 vWPos;
      varying vec3 vLook;
      varying float vTwist;
      ${archiveStateGLSL}
      void main() {
        int idx = int(iLook.x + 0.5);
        float heal = archiveBloom(iSpot.xz, idx);
        float t = uTime * (0.25 + 0.45 * heal);
        float h = position.y;
        float ph = iLook.y * 6.2831853;
        float twist = ph + h * 2.6 * (iLook.z - 0.3) + 0.5 * sin(t * 0.7 + h * 4.0 + ph);
        vec3 wide = vec3(cos(twist), 0.0, sin(twist) * 0.5);
        vec3 p = vec3(iSpot.x, iSpot.y + h * iSpot.w, iSpot.z);
        float bend = h * h;
        p.x += (sin(t + h * 5.0 + ph) * 0.42 + sin(t * 0.6 + iSpot.x * 0.3) * 0.5) * bend;
        p.z += cos(t * 0.8 + h * 4.0 + ph * 2.0) * 0.3 * bend;
        p += wide * position.x * iLook.w * (1.0 - 0.25 * h) * (1.0 + 0.24 * sin(h * 26.0 + ph));
        vAt = vec2(position.x, h * iSpot.w);
        vLook = vec3(heal, iLook.z, iSpot.w);
        vTwist = sin(twist);
        vWPos = p;
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec2 vAt;
      varying vec3 vWPos;
      varying vec3 vLook;
      varying float vTwist;
      ${archiveNoiseGLSL}
      ${archiveStateGLSL}
      void main() {
        // the notch of a bookmark
        if (vAt.y > vLook.z - 0.3 * (1.0 - abs(vAt.x))) discard;
        vec3 c = mix(${glslHex(0x3f8a6c)}, ${glslHex(0x84ac62)}, vLook.y);
        c *= 0.78 + 0.26 * vTwist + 0.16 * smoothstep(0.0, 0.2, abs(vAt.x)) + 0.12 * sin(vAt.y * 3.0);
        c = archiveTint(c, vLook.x);
        c += c * caustics(vWPos.xz + vWPos.y * 0.4, uTime) * 0.35 * vLook.x;
        gl_FragColor = vec4(sinkInto(archiveNight(c), vWPos.y), 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  mat.customProgramCacheKey = () => 'archive_kelp';
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'archive_kelp';
  mesh.frustumCulled = false;
  return mesh;
}

/** Shoals of small fish that circle the halls; in the ink there are none. */
function createFish(quality: 'high' | 'low'): THREE.Mesh {
  const rnd = mulberry32(4242);
  const a: number[] = [];
  const b: number[] = [];
  for (const d of ARCHIVE_ISLET_DEFS) {
    const shoals = Math.round(d.radius * 0.36);
    for (let s = 0; s < shoals; s++) {
      const n = Math.round((16 + rnd() * 20) * (quality === 'high' ? 1 : 0.55));
      const phase = ((s + rnd() * 0.6) / shoals) * Math.PI * 2;
      const lane = d.radius * 1.14 + 3 + rnd() * 5;
      const y = -2.6 - rnd() * 5;
      const hue = Math.floor(rnd() * 4);
      const speed = (0.045 + rnd() * 0.05) * (rnd() < 0.5 ? -1 : 1);
      for (let k = 0; k < n; k++) {
        const spread = (): number => (rnd() + rnd() - 1) * 1.5;
        a.push(phase + spread() * 0.13, y + spread() * 0.7, lane + spread() * 1.1, 0.17 + rnd() * 0.12);
        b.push(d.index, speed, rnd(), hue);
      }
    }
  }
  return cards({
    name: 'fish',
    a,
    b,
    opaque: true,
    vertex: /* glsl */ `
      int idx = int(iB.x + 0.5);
      float t = uClock[idx];
      float ang = iA.x + t * iB.y + 0.05 * sin(t * 0.5 + iB.z * 6.0);
      float r = iA.z + 0.5 * sin(t * 0.4 + iA.x * 3.0);
      wp = vec3(uCenter[idx].x + cos(ang) * r, iA.y + 0.3 * sin(t * 0.7 + iB.z * 6.3), uCenter[idx].y + sin(ang) * r);
      vec3 dir = vec3(-sin(ang), 0.0, cos(ang)) * sign(iB.y);
      float beat = sin(uTime * 9.0 + iB.z * 30.0);
      vec3 across = normalize(vec3(0.0, 0.75, -0.66) - dir * dot(dir, vec3(0.0, 0.75, -0.66)));
      float heal = archiveBloom(wp.xz, idx);
      float s = iA.w * smoothstep(0.35, 0.95, heal);
      wp += dir * corner.x * s * 1.9 + across * corner.y * s + across * beat * 0.22 * s * (1.0 - corner.x);
    `,
    fragment: /* glsl */ `
      vec2 p = vUv;
      float body = p.x * 0.5 + 0.5;
      float shape = 0.62 * sqrt(max(0.0, sin(clamp((p.x + 0.62) / 1.62, 0.0, 1.0) * 3.14159)));
      float tail = p.x < -0.48 ? 0.16 + (-0.48 - p.x) * 1.35 : 0.0;
      if (abs(p.y) > max(shape, tail) || (p.x < -0.8 && abs(p.y) < (-0.8 - p.x) * 1.6)) discard;
      vec3 base = vB.w < 0.5 ? ${glslHex(0xff9a6a)} : (vB.w < 1.5 ? ${glslHex(0xffd86a)} : (vB.w < 2.5 ? ${glslHex(0xb8e6e0)} : ${glslHex(0x5fb8d8)}));
      vec3 c = mix(base, vec3(1.0), smoothstep(0.1, 0.5, -p.y) * 0.4);
      c = mix(c, base * 0.62, step(abs(p.x - 0.12), 0.09) * 0.8);
      c = mix(c, vec3(0.08, 0.1, 0.16), step(length(p - vec2(0.62, 0.1)), 0.13));
      color = vec4(sinkInto(archiveNight(c), vWPos.y * 0.6), 1.0);
    `,
  });
}

/** A turtle and two rays that glide past once in a while. */
function createGiants(): THREE.Mesh {
  const a: number[] = [];
  const b: number[] = [];
  const add = (
    islet: number,
    phase: number,
    lane: number,
    y: number,
    size: number,
    speed: number,
    kind: number
  ): void => {
    a.push(phase, y, lane, size);
    b.push(islet, speed, phase * 1.7, kind);
  };
  add(0, 3.9, 17.5, -3.6, 1.5, 0.05, 1);
  add(1, 4.9, 23.5, -4.4, 2.6, -0.045, 0);
  add(2, 3.6, 24.5, -4.2, 1.7, 0.04, 1);
  add(3, 5.4, 27.5, -5, 2.9, 0.038, 0);
  add(4, 3.5, 30.5, -4.2, 3.1, -0.036, 0);
  add(4, 5.9, 29, -3.4, 1.8, 0.034, 1);
  return cards({
    name: 'giants',
    a,
    b,
    order: 1,
    vertex: /* glsl */ `
      int idx = int(iB.x + 0.5);
      float ang = iA.x + uClock[idx] * iB.y;
      wp = vec3(uCenter[idx].x + cos(ang) * iA.z, iA.y + 0.5 * sin(uTime * 0.4 + iB.z), uCenter[idx].y + sin(ang) * iA.z);
      vec3 dir = vec3(-sin(ang), 0.0, cos(ang)) * sign(iB.y);
      vec3 side = vec3(dir.z, 0.0, -dir.x);
      vExtra.x = smoothstep(0.4, 1.0, archiveBloom(wp.xz, idx));
      wp += (dir * corner.y + side * corner.x) * iA.w;
      wp.y += sin(uTime * 1.5 + iB.z) * 0.28 * iA.w * corner.x * corner.x;
    `,
    fragment: /* glsl */ `
      vec2 p = vec2(abs(vUv.x), vUv.y);
      vec3 c;
      float m;
      if (vB.w < 0.5) {
        // a ray: broad wings, a thin tail, pale spots
        float front = 0.46 - 0.66 * pow(p.x, 1.5);
        float back = -0.34 + 0.44 * p.x * p.x + 0.12 * p.x;
        m = smoothstep(0.0, 0.03, front - p.y) * smoothstep(0.0, 0.03, p.y - back) * (1.0 - smoothstep(0.93, 0.98, p.x));
        float horn = smoothstep(0.0, 0.02, 0.07 - abs(p.x - 0.13)) * smoothstep(0.0, 0.03, 0.6 - p.y) * step(0.3, p.y);
        float tail = smoothstep(0.0, 0.012, 0.028 * (1.2 + p.y) - p.x) * step(p.y, -0.2) * step(-0.98, p.y);
        m = max(m, max(horn, tail));
        c = mix(${glslHex(0x2f6f96)}, ${glslHex(0x4fa0b8)}, smoothstep(0.0, 0.8, p.x));
        c = mix(c, ${glslHex(0x265a80)}, (1.0 - smoothstep(0.0, 0.16, p.x)) * 0.6);
        vec2 q = p * vec2(7.0, 7.0);
        float spot = 1.0 - smoothstep(0.14, 0.24, length(q - floor(q) - 0.5));
        c = mix(c, ${glslHex(0xd0f0ea)}, spot * step(0.5, forestHash(floor(q))) * 0.7);
      } else {
        // a turtle: a mosaic for a shell
        float shell = length(p * vec2(1.55, 1.2) - vec2(0.0, -0.03)) - 0.62;
        m = 1.0 - smoothstep(-0.01, 0.02, shell);
        float beat = sin(uTime * 1.5 + vB.z) * 0.14;
        vec2 f = p - vec2(0.42, 0.3);
        f = mat2(0.8, 0.6, -0.6, 0.8) * f + vec2(0.0, beat * f.x * 2.0);
        float fin = 1.0 - smoothstep(0.0, 0.03, length(f * vec2(1.0, 3.2) - vec2(0.26, 0.0)) - 0.38);
        float hind = 1.0 - smoothstep(0.0, 0.03, length((p - vec2(0.34, -0.56)) * vec2(1.5, 1.1)) - 0.17);
        float head = 1.0 - smoothstep(0.0, 0.03, length((p - vec2(0.0, 0.66)) * vec2(1.25, 0.9)) - 0.16);
        c = mix(${glslHex(0x9cc47a)}, ${glslHex(0x6fa070)}, forestNoise(vUv * 9.0));
        vec2 mid;
        vec2 id;
        float seam = cushion(vUv * 3.4 + 2.0, 1.0, mid, id);
        vec3 plate = mix(${glslHex(0x3f8a78)}, ${glslHex(0xb88a4a)}, forestHash(id));
        plate = mix(${glslHex(0xe0cf98)}, plate, smoothstep(0.03, 0.08, seam));
        c = mix(c, plate, m);
        c = mix(c, ${glslHex(0x2f6a5c)}, (1.0 - smoothstep(0.0, 0.04, abs(shell + 0.02))) * 0.7);
        m = max(m, max(fin, max(hind, head)));
      }
      color = vec4(sinkInto(archiveNight(c), vWPos.y * 0.7), m * vExtra.x);
    `,
  });
}

/** Shafts of sunlight: wide ones in the open sea, slender ones along the walls. */
function createShafts(quality: 'high' | 'low'): THREE.Mesh {
  const rnd = mulberry32(161);
  const a: number[] = [];
  const b: number[] = [];
  for (const d of ARCHIVE_ISLET_DEFS) {
    const n = Math.round(d.radius * (quality === 'high' ? 0.6 : 0.36));
    for (let k = 0; k < n; k++) {
      const ang = ((k + rnd() * 0.6) / n) * Math.PI * 2;
      const p = onRim(d.index, ang, 5 + rnd() * 9);
      a.push(p.x, -20, p.z, 1.6 + rnd() * 2.4);
      b.push(d.index, rnd(), 21, 0);
    }
  }
  return cards({
    name: 'shafts',
    a,
    b,
    light: true,
    order: 6,
    vertex: /* glsl */ `
      int idx = int(iB.x + 0.5);
      float heal = archiveBloom(iA.xz, idx);
      vExtra.x = smoothstep(0.3, 1.0, heal) * (0.7 + 0.3 * sin(uTime * 0.4 + iB.y * 20.0));
      float up = corner.y * 0.5 + 0.5;
      wp += vec3(-0.42, 0.88, -0.1) * up * iB.z + vec3(1.0, 0.1, 0.25) * corner.x * iA.w * (1.0 - up * 0.35);
      wp.x += 0.5 * sin(uTime * 0.13 + iB.y * 9.0);
    `,
    fragment: /* glsl */ `
      float up = vUv.y * 0.5 + 0.5;
      float side = 1.0 - smoothstep(0.0, 1.0, abs(vUv.x));
      float streaks = 0.35 + 0.65 * smoothstep(0.3, 0.7, forestNoise(vec2(vUv.x * 4.0 + vB.y * 30.0, uTime * 0.16)));
      float ends =
smoothstep(0.0, 0.7, up) * (1.0 - smoothstep(0.72, 1.0, up)) * 0.5;
      vec3 c = mix(${glslHex(0xc8fff0)}, ${glslHex(0xffe2a0)}, uDawn);
      color = vec4(c, side * side * streaks * ends * vExtra.x * (1.0 + uDawn * 0.8) * (1.0 - 0.75 * uNight));
    `,
  });
}

/** Ink that hangs in the water like slow smoke, and thins out and drifts up as a hall heals. */
function createInk(quality: 'high' | 'low'): THREE.Mesh {
  const rnd = mulberry32(612);
  const a: number[] = [];
  const b: number[] = [];
  for (const d of ARCHIVE_ISLET_DEFS) {
    const n = Math.round(d.radius * (quality === 'high' ? 1.7 : 0.9));
    for (let k = 0; k < n; k++) {
      const ang = ((k + rnd()) / n) * Math.PI * 2;
      const p = onRim(d.index, ang, 2.6 + rnd() * 8);
      a.push(p.x, Math.min(clearHeight(p.x, p.z, 2.5) - 3, -1.5 - rnd() * 6), p.z, 2.6 + rnd() * 3);
      b.push(d.index, rnd(), rnd(), 0);
    }
  }
  return cards({
    name: 'ink',
    a,
    b,
    order: 5,
    vertex: /* glsl */ `
      int idx = int(iB.x + 0.5);
      float heal = archiveBloom(iA.xz, idx);
      vExtra.x = max(1.0 - smoothstep(0.1, 0.9, heal), 0.85 * uNight);
      wp.y += heal * 3.0 * (1.0 - uNight);
      wp.x += sin(uTime * 0.09 + iB.y * 9.0) * 1.1;
      wp += (camRight * corner.x * 1.35 + camUp * corner.y) * iA.w * (1.0 + heal * 0.5);
    `,
    fragment: /* glsl */ `
      float r = length(vUv);
      vec2 q = vUv * 1.5 + vB.yz * 20.0;
      vec2 curl = vec2(forestFbm(q + uTime * 0.03), forestFbm(q + 7.0 - uTime * 0.025)) - 0.5;
      float n = forestFbm(q * 1.4 + curl * 3.2);
      float wisp = 1.0 - abs(n * 2.0 - 1.0);
      float soft = (1.0 - smoothstep(0.15, 1.0, r)) * (smoothstep(0.42, 0.7, n) * 0.6 + smoothstep(0.8, 1.0, wisp) * 0.5);
      color = vec4(mix(mix(${glslHex(0x2c4150)}, ${glslHex(0x46505f)}, n), mix(${glslHex(0x6e0f28)}, ${glslHex(0xc02a40)}, n), uNight), soft * 0.6 * vExtra.x);
    `,
  });
}

/** Silver bubbles along the walls and dust that glows in the sun. */
function createBubbles(quality: 'high' | 'low'): THREE.Mesh {
  const rnd = mulberry32(2222);
  const a: number[] = [];
  const b: number[] = [];
  const many = quality === 'high' ? 1 : 0.5;
  for (const d of ARCHIVE_ISLET_DEFS) {
    const strings = Math.round(d.radius * 0.8 * many);
    for (let k = 0; k < strings; k++) {
      const p = onRim(d.index, rnd() * 6.28, 2.8 + rnd() * 3);
      const top = Math.min(6, clearHeight(p.x, p.z, 0.4));
      if (top < 0.5) continue;
      for (let j = 0; j < 7; j++) {
        a.push(p.x + (rnd() - 0.5) * 0.5, -9, p.z + (rnd() - 0.5) * 0.5, 0.05 + rnd() * 0.09);
        b.push(d.index, rnd(), top + 9, 0);
      }
    }
    for (let k = 0; k < d.radius * 3.4 * many; k++) {
      const ang = rnd() * 6.28;
      const r = Math.sqrt(rnd()) * d.radius;
      a.push(d.x + Math.cos(ang) * r, 0.4 + rnd() * 3, d.z + Math.sin(ang) * r, 0.03 + rnd() * 0.025);
      b.push(d.index, rnd(), rnd(), 1);
    }
  }
  return cards({
    name: 'bubbles',
    a,
    b,
    light: true,
    cover: '0.4',
    order: 8,
    vertex: /* glsl */ `
      int idx = int(iB.x + 0.5);
      float heal = archiveBloom(iA.xz, idx);
      float t = uTime;
      if (iB.w < 0.5) {
        float h = fract(iB.y + t * 0.06) * iB.z;
        wp.y += h;
        wp.x += sin(h * 2.0 + iB.y * 20.0) * 0.2;
        vExtra.x = (0.35 + 0.65 * heal) * smoothstep(0.0, 0.6, h) * (1.0 - smoothstep(iB.z - 0.8, iB.z, h));
        wp += (camRight * corner.x + camUp * corner.y) * iA.w;
      } else {
        wp += vec3(sin(t * 0.2 + iB.y * 20.0), 0.4 * sin(t * 0.33 + iB.z * 20.0), cos(t * 0.17 + iB.y * 31.0)) * 0.7;
        vExtra.x = heal * (0.45 + 0.4 * sin(t * 0.8 + iB.z * 30.0));
        wp += (camRight * corner.x + camUp * corner.y) * iA.w * 2.2;
      }
    `,
    fragment: /* glsl */ `
      float r = length(vUv);
      if (vB.w < 0.5) {
        float ring = smoothstep(0.55, 0.85, r) * (1.0 - smoothstep(0.88, 1.0, r));
        float spark = 1.0 - smoothstep(0.12, 0.26, length(vUv - vec2(-0.35, 0.4)));
        color = vec4(${glslHex(0xe0fff8)}, (ring * 0.6 + spark + 0.1 * step(r, 0.95)) * vExtra.x);
      } else {
        color = vec4(mix(${glslHex(0xfff0c4)}, ${glslHex(0xffd080)}, uDawn), pow(max(0.0, 1.0 - r), 1.8) * vExtra.x);
      }
    `,
  });
}

/** Loose pages: a few on the floor, more adrift in the sea. */
function createPages(quality: 'high' | 'low'): THREE.Mesh {
  const rnd = mulberry32(77);
  const a: number[] = [];
  const b: number[] = [];
  for (const d of ARCHIVE_ISLET_DEFS) {
    for (let k = 0; k < d.radius * 1.1; k++) {
      const ang = rnd() * 6.28;
      const r = d.radius * (0.62 + 0.34 * rnd());
      const x = d.x + Math.cos(ang) * r;
      const z = d.z + Math.sin(ang) * r;
      if (!freeGround(d.index, x, z, 0.4)) continue;
      a.push(x, 0.035, z, 0.24 + rnd() * 0.08);
      b.push(d.index, rnd(), rnd(), 0);
    }
    const adrift = Math.round(d.radius * (quality === 'high' ? 1.1 : 0.6));
    for (let k = 0; k < adrift; k++) {
      const p = onRim(d.index, rnd() * 6.28, 3 + rnd() * 8);
      a.push(p.x, -2.5 - rnd() * 6, p.z, 0.3 + rnd() * 0.14);
      b.push(d.index, rnd(), rnd(), 1);
    }
  }
  return cards({
    name: 'pages',
    a,
    b,
    opaque: true,
    vertex: /* glsl */ `
      int idx = int(iB.x + 0.5);
      float t = uTime * 0.4;
      float ph = iB.y * 6.2831853;
      float yaw = ph;
      float roll = 0.0;
      if (iB.w > 0.5) {
        wp.y += sin(t * 0.9 + ph) * 0.8;
        wp.x += sin(t * 0.4 + ph * 2.0) * 1.2;
        yaw += t * 0.5;
        roll = sin(t * 1.3 + ph) * 0.8;
      } else {
        wp.y += uTide[idx] * 0.215;
        yaw += uTide[idx] * sin(uTime * 0.6 + ph) * 0.4;
      }
      vec3 u = vec3(cos(yaw), 0.0, sin(yaw));
      vec3 v = vec3(-sin(yaw) * cos(roll), sin(roll), cos(yaw) * cos(roll));
      wp += u * corner.x * iA.w * 0.74 + v * corner.y * iA.w;
      wp.y += corner.x * corner.x * 0.05 + corner.y * corner.y * 0.03;
      vExtra.x = archiveBloom(iA.xz, idx);
    `,
    fragment: /* glsl */ `
      if (focusConeCut(vWPos, gl_FragCoord.xy)) discard;
      float line = smoothstep(0.5, 0.7, abs(fract(vUv.y * 4.5) - 0.5) * 2.0) * step(abs(vUv.x), 0.7) * step(abs(vUv.y), 0.8);
      line *= step(0.3, forestNoise(vec2(vUv.x * 5.0, floor(vUv.y * 4.5) * 3.0 + vB.z * 40.0)));
      vec3 c = mix(${glslHex(0xddd0b0)}, ${glslHex(0x6a8a8c)}, line * 0.5);
      color = vec4(sinkInto(archiveNight(archiveTint(c, vExtra.x)), vWPos.y), 1.0);
    `,
  });
}

/** Soft light around lamps; in the ink they burn low. */
function createGlows(glows: readonly Glow[]): THREE.Mesh {
  const a: number[] = [];
  const b: number[] = [];
  for (const g of glows) {
    const c = hexColor(g.hex);
    a.push(g.x, g.y, g.z, g.r);
    b.push(c.r, c.g, c.b, g.strength);
  }
  return cards({
    name: 'glows',
    a,
    b,
    light: true,
    order: 6,
    vertex: /* glsl */ `
      float heal = archiveBloom(iA.xz, archiveNearest(iA.xz));
      vExtra.x = (0.24 + 0.76 * heal) * (1.0 + 0.45 * uNight) * iB.w * (0.92 + 0.08 * sin(uTime * 1.9 + iA.x * 11.0 + iA.z * 7.0));
      vec3 toCam = normalize(cameraPosition - wp);
      wp += toCam * 0.5 + (camRight * corner.x + camUp * corner.y) * iA.w;
    `,
    fragment: /* glsl */ `
      float g = pow(max(0.0, 1.0 - length(vUv)), 2.2);
      color = vec4(vB.rgb, min(1.0, g * 1.4 * vExtra.x));
    `,
  });
}

/** The skin of the dome where it meets the water: a soft shimmer behind the walls. */
function createDome(): THREE.Mesh {
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  for (const d of ARCHIVE_ISLET_DEFS) {
    const n = 72;
    for (let k = 0; k < n; k++) {
      const a0 = (k / n) * Math.PI * 2;
      const p0 = onRim(d.index, a0, 3.3);
      const p1 = onRim(d.index, ((k + 1) / n) * Math.PI * 2, 3.3);
      const h = Math.min(9, Math.min(clearHeight(p0.x, p0.z, 0.2), clearHeight(p1.x, p1.z, 0.2)) - 0.2);
      if (h < 0.6 || bridgeDistance((p0.x + p1.x) / 2, (p0.z + p1.z) / 2) < 3) continue;
      const base = pos.length / 3;
      pos.push(p0.x, -0.4, p0.z, p1.x, -0.4, p1.z, p1.x, h, p1.z, p0.x, h, p0.z);
      uv.push(k, 0, k + 1, 0, k + 1, h / 9, k, h / 9);
      idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: stateUniforms(),
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vWPos;
      void main() {
        vUv = uv;
        vWPos = position;
        gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vWPos;
      ${archiveNoiseGLSL}
      ${archiveStateGLSL}
      void main() {
        float heal = archiveBloom(vWPos.xz, archiveNearest(vWPos.xz));
        float slide = forestNoise(vec2(vUv.x * 0.5 + uTime * 0.05, vUv.y * 2.4 - uTime * 0.09));
        float sheen = smoothstep(0.55, 0.85, slide);
        float web = caustics(vec2(vUv.x * 0.9, vWPos.y * 0.8), uTime);
        float a = (0.05 + sheen * 0.13 + web * 0.12 * heal) * (1.0 - smoothstep(0.35, 1.0, vUv.y));
        vec3 c = mix(${glslHex(0x9ab4bc)}, ${glslHex(0xc4fff4)}, heal);
        gl_FragColor = vec4(archiveNight(mix(c, ${glslHex(0xffe6b0)}, uDawn * 0.6)), a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  mat.customProgramCacheKey = () => 'archive_dome';
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'archive_dome';
  mesh.renderOrder = 4;
  mesh.frustumCulled = false;
  return mesh;
}

export function createSea(quality: 'high' | 'low', glows: readonly Glow[]): THREE.Group {
  const root = new THREE.Group();
  root.name = 'archive_sea';
  root.add(
    createBed(),
    createTowers(quality),
    createKelp(quality),
    createFish(quality),
    createGiants(),
    createShafts(quality),
    createInk(quality),
    createBubbles(quality),
    createPages(quality),
    createDome(),
    createGlows(glows)
  );
  return root;
}
