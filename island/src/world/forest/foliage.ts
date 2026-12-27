import * as THREE from 'three';
import { mulberry32 } from '../noise.ts';
import { focusConeGLSL, focusFadeGLSL } from '../toon.ts';
import { hexColor } from './sculpt.ts';
import { MOON_DIR, forestNoiseGLSL, forestStateGLSL, glslHex, stateUniforms } from './uniforms.ts';

const WINE = [0x7c2f48, 0x93394a, 0x642a44, 0x86344f];
const COPPER = [0xb2603f, 0xc7784a, 0x9a4a40, 0xd2945a];

/** Clumps of leaf sprays: every spray is one card with a handful of leaves cut out in the shader. */
export class Foliage {
  private readonly spot: number[] = [];
  private readonly facing: number[] = [];
  private readonly tint: number[] = [];
  private readonly rnd: () => number;

  constructor(seed: number) {
    this.rnd = mulberry32(seed);
  }

  get count(): number {
    return this.spot.length / 4;
  }

  /** `warmth` 0 = wine red, 1 = copper. Sprays face outwards and leave the underside bare. */
  clump(
    x: number,
    y: number,
    z: number,
    r: number,
    squash: number,
    warmth: number,
    sprays: number,
    size: number
  ): void {
    const { rnd } = this;
    for (let k = 0; k < sprays; k++) {
      const ny = 1 - 1.35 * ((k + rnd()) / sprays);
      const s = Math.sqrt(Math.max(0, 1 - ny * ny));
      const a = k * 2.39996 + rnd() * 0.6;
      const nx = Math.cos(a) * s;
      const nz = Math.sin(a) * s;
      const depth = 0.86 + rnd() * 0.24;
      this.spot.push(x + nx * r * depth, y + ny * r * squash * depth, z + nz * r * depth, size * (0.75 + rnd() * 0.5));
      this.facing.push(nx, ny * 0.9 + 0.35, nz, rnd());
      const set = rnd() < warmth * 0.85 ? COPPER : WINE;
      const c = hexColor(set[Math.floor(rnd() * set.length)]!);
      const shade = 0.72 + 0.42 * Math.max(0, ny * 0.7 + 0.35) + (rnd() - 0.5) * 0.14;
      this.tint.push(c.r * shade, c.g * shade, c.b * shade);
    }
  }

  build(islet: number, name: string): THREE.Mesh {
    const geo = new THREE.InstancedBufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    geo.setIndex([0, 1, 2, 0, 2, 3]);
    geo.setAttribute('iSpot', new THREE.InstancedBufferAttribute(new Float32Array(this.spot), 4));
    geo.setAttribute('iFacing', new THREE.InstancedBufferAttribute(new Float32Array(this.facing), 4));
    geo.setAttribute('iTint', new THREE.InstancedBufferAttribute(new Float32Array(this.tint), 3));
    geo.instanceCount = this.count;
    const box = new THREE.Box3();
    const p = new THREE.Vector3();
    for (let i = 0; i < this.spot.length; i += 4) box.expandByPoint(p.fromArray(this.spot, i));
    geo.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
    geo.boundingSphere.radius += 2;
    const mesh = new THREE.Mesh(geo, createFoliageMaterial(islet));
    mesh.name = name;
    mesh.userData.fadeNearFocus = true;
    return mesh;
  }
}

function createFoliageMaterial(islet: number): THREE.ShaderMaterial {
  const mat = new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: { ...stateUniforms(), uIslet: { value: islet }, uMoonDir: { value: MOON_DIR } },
    vertexShader: /* glsl */ `
      attribute vec4 iSpot;
      attribute vec4 iFacing;
      attribute vec3 iTint;
      uniform float uTime;
      uniform int uIslet;
      varying vec2 vUv;
      varying vec3 vTint;
      varying vec3 vNrm;
      varying vec3 vWPos;
      varying float vSeed;
      void main() {
        vec3 n = normalize(iFacing.xyz);
        vec3 t = normalize(cross(abs(n.y) > 0.95 ? vec3(1.0, 0.0, 0.0) : vec3(0.0, 1.0, 0.0), n));
        vec3 b = cross(n, t);
        float spin = iFacing.w * 6.2831853;
        vec2 q = vec2(cos(spin) * position.x - sin(spin) * position.y, sin(spin) * position.x + cos(spin) * position.y);
        // sprays droop at their tips, so a clump never shows flat cards
        vec3 p = iSpot.xyz + (t * q.x + b * q.y) * iSpot.w - n * dot(q, q) * 0.16 * iSpot.w;
        float sway = sin(uTime * 0.8 + iSpot.x * 0.5 + iSpot.z * 0.4) * 0.05;
        p += vec3(sway, sway * 0.4, -sway * 0.6);
        vUv = position.xy;
        vTint = iTint;
        vNrm = n;
        vWPos = p;
        vSeed = iFacing.w;
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uFocus;
      uniform vec3 uMoonDir;
      uniform int uIslet;
      varying vec2 vUv;
      varying vec3 vTint;
      varying vec3 vNrm;
      varying vec3 vWPos;
      varying float vSeed;
      ${forestNoiseGLSL}
      ${forestStateGLSL}
      ${focusFadeGLSL}
      ${focusConeGLSL}
      void main() {
        float hit = 0.0;
        float shade = 1.0;
        float rib = 0.0;
        for (int k = 0; k < 7; k++) {
          float fk = float(k);
          float a = fk * 0.8976 + vSeed * 9.0 + 0.3 * sin(fk * 2.7 + vSeed * 20.0);
          vec2 dir = vec2(cos(a), sin(a));
          vec2 v = vec2(dot(vUv, dir) - 0.5, dot(vUv, vec2(-dir.y, dir.x)));
          float len = 0.44 + 0.06 * sin(fk * 5.0 + vSeed * 11.0);
          float t = clamp(v.x / len, -1.0, 1.0);
          float w = 0.23 * (1.0 - t * t) * (1.0 - 0.4 * t);
          if (abs(v.x) < len && abs(v.y) < w) {
            hit = 1.0;
            shade = 0.84 + 0.1 * mod(fk, 3.0) + 0.14 * smoothstep(-0.2, 0.2, v.y);
            rib = 1.0 - smoothstep(0.0, 0.035, abs(v.y));
          }
        }
        if (hit < 0.5 || focusConeCut(vWPos, gl_FragCoord.xy)) discard;
        float heal = uIslet < 0 ? uSkyBloom : forestBloom(vWPos.xz, uIslet);
        vec3 c = vTint * shade * (1.0 + rib * 0.22);
        c = forestTint(c, 0.25 + 0.75 * heal);
        float lit = clamp(dot(normalize(vNrm), uMoonDir) * 0.6 + 0.45, 0.0, 1.0);
        vec3 light = mix(vec3(0.46, 0.5, 0.62), mix(vec3(1.05, 1.1, 1.06), vec3(1.28, 1.22, 1.2), heal), lit);
        c *= light;
        c += ${glslHex(0xa8bce0)} * smoothstep(0.72, 1.0, lit) * (0.02 + 0.05 * heal + 0.05 * uMoon);
        float sunk = (1.0 - smoothstep(-19.0, -2.5, vWPos.y));
        c = mix(c, mix(${glslHex(0x6d827d)}, ${glslHex(0x7f92b4)}, uSkyBloom), sunk * 0.92);
        gl_FragColor = vec4(forestNight(c), 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  mat.customProgramCacheKey = () => 'forest_foliage';
  return mat;
}
