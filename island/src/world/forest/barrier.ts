import * as THREE from 'three';
import type { ForestIsletDef } from './layout.ts';
import { boundaryRadius } from './layout.ts';
import { forestNoiseGLSL, forestStateGLSL, glslHex, stateUniforms } from './uniforms.ts';

export interface ForestBarrierView {
  root: THREE.Group;
  setBarrier(islet: number | null): void;
  update(dt: number): void;
  reset(): void;
}

const HEIGHT = 1.5;

function ring(def: ForestIsletDef): THREE.BufferGeometry {
  const segs = 128;
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  for (let k = 0; k <= segs; k++) {
    const a = (k / segs) * Math.PI * 2;
    const R = boundaryRadius(def.index, a) - 0.26;
    for (const h of [0, 1]) {
      pos.push(def.x + Math.cos(a) * R, h * HEIGHT, def.z + Math.sin(a) * R);
      uv.push((k / segs) * Math.round(Math.PI * 2 * def.radius), h);
    }
    if (k < segs) idx.push(k * 2, k * 2 + 1, k * 2 + 2, k * 2 + 1, k * 2 + 3, k * 2 + 2);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  return geo;
}

/** A ring of glowing briars and drifting light while a fight is on. */
export function createForestBarriers(defs: readonly ForestIsletDef[]): ForestBarrierView {
  const root = new THREE.Group();
  root.name = 'forest_barriers';
  const slots = defs.map((def) => {
    const strength = { value: 0 };
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: { ...stateUniforms(), uStrength: strength },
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
        uniform float uStrength;
        varying vec2 vUv;
        varying vec3 vWPos;
        ${forestNoiseGLSL}
        ${forestStateGLSL}
        float vine(float x, float y, float f, float ph) {
          float c = 0.34 + 0.2 * sin(x * f + ph) + 0.07 * sin(x * f * 2.7 + ph * 3.0);
          float w = 0.05 * uStrength;
          float d = abs(y - c);
          float thorn = 0.09 * pow(max(0.0, sin(x * 9.0 + ph * 5.0)), 14.0);
          return 1.0 - smoothstep(w * 0.5, w + thorn, d);
        }
        void main() {
          float x = vUv.x;
          float y = vUv.y;
          float vines = max(vine(x, y, 1.1, 0.0), max(vine(x, y, 0.9, 2.2), vine(x, y, 1.4, 4.1)));
          float glow = exp(-y * 4.0);
          float shimmer = forestFbm(vec2(x * 0.8 + uTime * 0.25, y * 2.0 - uTime * 0.5));
          vec3 c = mix(${glslHex(0x9fb8f0)}, ${glslHex(0xe6ecff)}, shimmer);
          c = mix(c, ${glslHex(0xc9b4ff)}, vines * 0.6);
          float a = (vines * 0.6 + glow * 0.42 + shimmer * 0.2 * (1.0 - y)) * uStrength * (1.0 - smoothstep(0.7, 1.0, y));
          a *= smoothstep(4.0, 10.0, distance(cameraPosition, vWPos));
          if (a < 0.008) discard;
          gl_FragColor = vec4(c, min(a, 0.85));
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    });
    mat.customProgramCacheKey = () => 'forest_barrier';
    const mesh = new THREE.Mesh(ring(def), mat);
    mesh.visible = false;
    mesh.renderOrder = 5;
    mesh.name = `forest_barrier_${def.index}`;
    root.add(mesh);
    return { mesh, strength, target: 0 };
  });
  return {
    root,
    setBarrier(islet): void {
      slots.forEach((s, i) => (s.target = i === islet ? 1 : 0));
    },
    update(dt): void {
      for (let k = 0; k < slots.length; k++) {
        const s = slots[k]!;
        const d = s.target - s.strength.value;
        s.strength.value += Math.sign(d) * Math.min(Math.abs(d), dt * 5);
        s.mesh.visible = s.strength.value > 0.01;
      }
    },
    reset(): void {
      for (const s of slots) {
        s.target = 0;
        s.strength.value = 0;
        s.mesh.visible = false;
      }
    },
  };
}
