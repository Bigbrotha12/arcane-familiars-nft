import * as THREE from 'three';
import type { ArchiveIsletDef } from './layout.ts';
import { onRim } from './places.ts';
import { archiveNoiseGLSL, archiveStateGLSL, glslHex, stateUniforms } from './uniforms.ts';

const HEIGHT = 1.1;

export interface ArchiveBarrierView {
  root: THREE.Group;
  setBarrier(islet: number | null): void;
  update(dt: number): void;
  reset(): void;
}

function ring(def: ArchiveIsletDef): THREE.BufferGeometry {
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const segs = 120;
  const turns = Math.round((Math.PI * 2 * def.radius) / 0.8);
  for (let k = 0; k <= segs; k++) {
    const p = onRim(def.index, ((k % segs) / segs) * Math.PI * 2, -0.12);
    for (const h of [0, 1]) {
      pos.push(p.x, h * HEIGHT, p.z);
      uv.push((k / segs) * turns, h);
    }
    if (k < segs) idx.push(k * 2, k * 2 + 1, k * 2 + 2, k * 2 + 1, k * 2 + 3, k * 2 + 2);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  return geo;
}

/** While a fight is on, a line of glowing letters runs around the hall. */
export function createArchiveBarriers(defs: readonly ArchiveIsletDef[]): ArchiveBarrierView {
  const root = new THREE.Group();
  root.name = 'archive_barriers';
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
        ${archiveNoiseGLSL}
        ${archiveStateGLSL}
        void main() {
          float x = vUv.x + uTime * 0.35;
          float id = floor(x);
          float bob = 0.05 * sin(uTime * 1.6 + id);
          float letter = glyph(vec2(x - id - 0.5, (vUv.y - 0.45 + bob) * 1.35), forestHash(vec2(id, 6.0)), 0.05, 0.035) * step(0.15, forestHash(vec2(id, 12.0)));
          float glow = exp(-vUv.y * 5.0);
          float line = 1.0 - smoothstep(0.0, 0.03, abs(vUv.y - 0.86));
          vec3 c = mix(${glslHex(0x9ff0e4)}, ${glslHex(0xfff0c0)}, letter);
          float a = (letter * 0.85 + glow * 0.4 + line * 0.3) * uStrength;
          a *= smoothstep(4.0, 10.0, distance(cameraPosition, vWPos));
          if (a < 0.008) discard;
          gl_FragColor = vec4(c, min(a, 0.9));
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    });
    mat.customProgramCacheKey = () => 'archive_barrier';
    const mesh = new THREE.Mesh(ring(def), mat);
    mesh.visible = false;
    mesh.renderOrder = 7;
    mesh.name = `archive_barrier_${def.index}`;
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
