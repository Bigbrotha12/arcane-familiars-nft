import * as THREE from 'three';
import { mulberry32 } from '../noise.ts';
import { focusConeGLSL, focusFadeGLSL } from '../toon.ts';
import { hexColor } from '../forest/sculpt.ts';
import { SUN_DIR, archiveNoiseGLSL, archiveStateGLSL, glslHex, stateUniforms } from './uniforms.ts';

export const SPINES = [
  0x2f7a80, 0xc4685a, 0xd8c79c, 0xc8964a, 0x3f5a86, 0x7a4a68, 0x6aa38a, 0x8f4a48, 0x3d8f86,
] as const;

export interface BookOptions {
  /** Middle of the foot of the spine. */
  readonly x: number;
  readonly y: number;
  readonly z: number;
  /** Direction the spine faces. */
  readonly facing: number;
  readonly thick: number;
  readonly tall: number;
  readonly deep: number;
  /** Radians it leans to its right; a quarter turn lays it flat. */
  readonly lean?: number;
  readonly hex: number;
}

/** Books by the hundred: one instanced box each, its spine, covers and pages painted by the shader. */
export class Books {
  private readonly place: number[] = [];
  private readonly size: number[] = [];
  private readonly tint: number[] = [];
  readonly rnd: () => number;

  constructor(seed: number) {
    this.rnd = mulberry32(seed);
  }

  get count(): number {
    return this.place.length / 4;
  }

  hex(): number {
    return SPINES[Math.floor(this.rnd() * SPINES.length)]!;
  }

  add(b: BookOptions): void {
    this.place.push(b.x, b.y, b.z, b.facing);
    this.size.push(b.thick, b.tall, b.deep, this.rnd());
    const c = hexColor(b.hex);
    const shade = 0.88 + 0.24 * this.rnd();
    this.tint.push(c.r * shade, c.g * shade, c.b * shade, b.lean ?? 0);
  }

  /** A leaning little tower of books lying flat; returns its height. */
  pile(x: number, y: number, z: number, facing: number, n: number, scale = 1): number {
    let h = 0;
    for (let k = 0; k < n; k++) {
      const thick = (0.13 + 0.11 * this.rnd()) * scale;
      const tall = (0.72 + 0.22 * this.rnd()) * scale;
      const f = facing + (this.rnd() - 0.5) * 0.8;
      const deep = (0.5 + 0.12 * this.rnd()) * scale;
      this.add({
        x: x + Math.cos(f) * deep * 0.5 + Math.sin(f) * tall * -0.5,
        y: y + h + thick * 0.5,
        z: z + Math.sin(f) * deep * 0.5 + Math.cos(f) * tall * 0.5,
        facing: f,
        thick,
        tall,
        deep,
        lean: Math.PI / 2,
        hex: this.hex(),
      });
      h += thick;
    }
    return h;
  }

  build(islet: number, name: string): THREE.Mesh {
    const geo = new THREE.InstancedBufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(BOX.pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(BOX.nrm, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(BOX.uv, 2));
    geo.setIndex(BOX.idx);
    geo.setAttribute('iPlace', new THREE.InstancedBufferAttribute(new Float32Array(this.place), 4));
    geo.setAttribute('iSize', new THREE.InstancedBufferAttribute(new Float32Array(this.size), 4));
    geo.setAttribute('iTint', new THREE.InstancedBufferAttribute(new Float32Array(this.tint), 4));
    geo.instanceCount = this.count;
    const box = new THREE.Box3();
    const p = new THREE.Vector3();
    for (let i = 0; i < this.place.length; i += 4) box.expandByPoint(p.fromArray(this.place, i));
    geo.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
    geo.boundingSphere.radius += 4;
    const mesh = new THREE.Mesh(geo, createBookMaterial(islet));
    mesh.name = name;
    mesh.userData.fadeNearFocus = true;
    return mesh;
  }
}

/** Faces of a unit book: spine at z = 0, pages behind it, x across the spine, y up. `uv` runs over each face. */
const BOX = (() => {
  const pos: number[] = [];
  const nrm: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const face = (n: readonly number[], corners: readonly (readonly number[])[]): void => {
    const base = pos.length / 3;
    corners.forEach((c, k) => {
      pos.push(...c);
      nrm.push(...n);
      uv.push(k === 1 || k === 2 ? 1 : 0, k > 1 ? 1 : 0);
    });
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  };
  face(
    [0, 0, 1],
    [
      [-0.5, 0, 0],
      [0.5, 0, 0],
      [0.5, 1, 0],
      [-0.5, 1, 0],
    ]
  );
  face(
    [0, 1, 0],
    [
      [-0.5, 1, 0],
      [0.5, 1, 0],
      [0.5, 1, -1],
      [-0.5, 1, -1],
    ]
  );
  face(
    [0, -1, 0],
    [
      [-0.5, 0, -1],
      [0.5, 0, -1],
      [0.5, 0, 0],
      [-0.5, 0, 0],
    ]
  );
  face(
    [1, 0, 0],
    [
      [0.5, 0, 0],
      [0.5, 0, -1],
      [0.5, 1, -1],
      [0.5, 1, 0],
    ]
  );
  face(
    [-1, 0, 0],
    [
      [-0.5, 0, -1],
      [-0.5, 0, 0],
      [-0.5, 1, 0],
      [-0.5, 1, -1],
    ]
  );
  return { pos, nrm, uv, idx };
})();

function createBookMaterial(islet: number): THREE.ShaderMaterial {
  const mat = new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: { ...stateUniforms(), uIslet: { value: islet }, uSunDir: { value: SUN_DIR } },
    vertexShader: /* glsl */ `
      attribute vec4 iPlace;
      attribute vec4 iSize;
      attribute vec4 iTint;
      varying vec2 vUv;
      varying vec3 vTint;
      varying vec3 vNrm;
      varying vec3 vFace;
      varying vec3 vWPos;
      varying vec4 vSize;
      vec3 place(vec3 q) {
        float c = cos(iTint.a);
        float s = sin(iTint.a);
        q = vec3(c * q.x + s * q.y, c * q.y - s * q.x, q.z);
        vec3 f = vec3(cos(iPlace.w), 0.0, sin(iPlace.w));
        vec3 r = vec3(f.z, 0.0, -f.x);
        return r * q.x + vec3(0.0, q.y, 0.0) + f * q.z;
      }
      void main() {
        vUv = uv;
        vTint = iTint.rgb;
        vFace = normal;
        vNrm = place(normal);
        vSize = iSize;
        vWPos = iPlace.xyz + place(position * iSize.xyz);
        gl_Position = projectionMatrix * viewMatrix * vec4(vWPos, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uFocus;
      uniform vec3 uSunDir;
      uniform int uIslet;
      varying vec2 vUv;
      varying vec3 vTint;
      varying vec3 vNrm;
      varying vec3 vFace;
      varying vec3 vWPos;
      varying vec4 vSize;
      ${archiveNoiseGLSL}
      ${archiveStateGLSL}
      ${focusFadeGLSL}
      ${focusConeGLSL}
      void main() {
        if (focusConeCut(vWPos, gl_FragCoord.xy)) discard;
        float heal = uIslet < 0 ? uSkyBloom : archiveBloom(vWPos.xz, uIslet);
        vec3 c = vTint;
        float gilt = 0.0;
        if (vFace.z > 0.5) {
          float h = vUv.y;
          c *= 0.66 + 0.46 * sin(vUv.x * 3.14159);
          float aa = fwidth(h) + 0.004;
          float bands = 1.0 - smoothstep(0.012, 0.012 + aa, abs(abs(h - 0.5) - 0.33));
          bands = max(bands, 1.0 - smoothstep(0.008, 0.008 + aa, abs(abs(h - 0.5) - 0.39)));
          // half of them have a title plate
          float plate = step(0.5, vSize.w) * step(abs(h - 0.64), 0.1) * step(abs(vUv.x - 0.5), 0.34);
          c = mix(c, vec3(dot(c, vec3(0.33))) * vec3(0.4, 0.42, 0.5), plate * 0.6);
          gilt = max(bands, plate * step(0.5, fract(h * 24.0)) * 0.6);
        } else if (abs(vFace.y) > 0.5) {
          // the pages, inside their covers
          float edge = step(abs(vUv.x - 0.5), 0.5 - 0.1 / max(1.0, vSize.x * 5.0));
          vec3 page = ${glslHex(0xe4d8ba)} * (0.84 + 0.2 * forestNoise(vec2(vUv.x * vSize.x * 60.0, 2.0)));
          c = mix(c * 0.8, page, edge);
        } else {
          vec2 m = min(vUv, 1.0 - vUv) * vec2(vSize.z, vSize.y);
          gilt = (1.0 - smoothstep(0.015, 0.03, abs(min(m.x, m.y) - 0.08))) * 0.7;
          c *= 0.92 + 0.14 * forestNoise(vWPos.xz * 6.0);
        }
        c = mix(c, ${glslHex(0xd9b264)}, gilt * 0.8);
        c = archiveTint(c, heal);
        vec3 n = normalize(vNrm);
        float lit = clamp(dot(n, uSunDir) * 0.62 + 0.45, 0.0, 1.0);
        vec3 light = mix(vec3(0.62, 0.7, 0.8), mix(vec3(1.02, 1.1, 1.14), vec3(1.2, 1.18, 1.1), heal), lit);
        light = mix(light, light * vec3(1.22, 1.04, 0.8), uDawn * 0.7);
        c *= light;
        c += ${glslHex(0xffe2a0)} * gilt * heal * 0.12;
        c += c * caustics(vWPos.xz * 0.9 + vWPos.y * 0.5, uTime) * heal * 0.4 * smoothstep(-0.4, 0.8, n.y);
        gl_FragColor = vec4(sinkInto(archiveNight(c), vWPos.y), 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  mat.customProgramCacheKey = () => 'archive_books';
  return mat;
}
