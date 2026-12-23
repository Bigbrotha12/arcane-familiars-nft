import * as THREE from 'three';
import type { EmberIsletDef } from './layout.ts';
import { boundaryRadius } from './layout.ts';
import { EMBER_UNIFORMS } from './uniforms.ts';

export interface EmberBarrierView {
  root: THREE.Group;
  setBarrier(islet: number | null): void;
  update(dt: number, time: number): void;
  reset(): void;
}

interface BarrierSlot {
  mesh: THREE.Mesh;
  mat: THREE.ShaderMaterial;
  strength: number;
  target: number;
}

function buildRingGeometry(def: EmberIsletDef): THREE.BufferGeometry {
  const segs = 128;
  const height = 1.35;
  const verts: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const circum = Math.PI * 2 * def.radius;
  for (let k = 0; k <= segs; k++) {
    const ang = (k / segs) * Math.PI * 2;
    const R = boundaryRadius(def.index, ang) - 0.24;
    const x = def.x + Math.cos(ang) * R;
    const z = def.z + Math.sin(ang) * R;
    verts.push(x, -0.02, z);
    uvs.push((k / segs) * circum, 0);
    verts.push(x, height, z);
    uvs.push((k / segs) * circum, height);
  }
  for (let k = 0; k < segs; k++) {
    const a = k * 2;
    const b = a + 1;
    const c = a + 2;
    const d = a + 3;
    indices.push(a, b, c, b, d, c);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
}

export function createEmberBarriers(defs: readonly EmberIsletDef[]): EmberBarrierView {
  const root = new THREE.Group();
  root.name = 'ember_barriers';
  const slots: BarrierSlot[] = [];
  for (const def of defs) {
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: {
        uTime: EMBER_UNIFORMS.uTime,
        uStrength: { value: 0 },
        uHeight: { value: 1.35 },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        varying vec3 vWPos;
        void main() {
          vUv = uv;
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform float uStrength;
        uniform float uHeight;
        varying vec2 vUv;
        varying vec3 vWPos;
        float bh(vec2 p) {
          p = fract(p * vec2(123.34, 456.21));
          p += dot(p, p + 45.32);
          return fract(p.x * p.y);
        }
        void main() {
          float h = clamp(vUv.y / uHeight, 0.0, 1.0);
          vec2 hp = vec2(vUv.x * 2.1, h * 3.4);
          vec2 s = vec2(1.0, 1.7320508);
          vec2 a = mod(hp, s) - s * 0.5;
          vec2 b = mod(hp - s * 0.5, s) - s * 0.5;
          vec2 gv = dot(a, a) < dot(b, b) ? a : b;
          float edge = max(abs(gv.x), abs(gv.y) * 0.8660254 + abs(gv.x) * 0.5);
          float hexLine = smoothstep(0.37, 0.48, edge);
          vec2 cell = floor(hp + 0.5);
          float ch = bh(cell + floor(vUv.y * 2.0));
          float shimmer = 0.55 + 0.45 * sin(uTime * 2.4 + ch * 12.0 + vUv.x * 1.6);
          float sweep = 0.5 + 0.5 * sin(vUv.x * 0.9 - uTime * 1.8 + h * 2.0);
          float band = 0.5 + 0.5 * sin(vUv.x * 0.35 + uTime * 1.1 - h * 5.0);
          vec3 amber = vec3(1.0, 0.56, 0.2);
          vec3 rose = vec3(0.95, 0.32, 0.42);
          vec3 gold = vec3(1.0, 0.86, 0.62);
          vec3 col = mix(rose, amber, 0.2 + 0.45 * sweep);
          col = mix(col, amber * 1.15, band * 0.35);
          col = mix(col, gold, hexLine * (0.32 + 0.26 * shimmer));
          col += rose * 0.3 * sweep;
          float fadeUp = pow(1.0 - h, 1.6);
          float bottomGlow = exp(-h * 3.6);
          float alpha = (0.2 + hexLine * (0.46 * shimmer + 0.2) + sweep * 0.1) * (0.22 + 0.78 * fadeUp);
          alpha += bottomGlow * 0.42;
          alpha += smoothstep(0.88, 1.0, h) * 0.12;
          col = mix(col, mix(amber, gold, 0.4), bottomGlow * 0.5);
          alpha = clamp(alpha, 0.0, 0.9) * uStrength;
          float camDist = distance(cameraPosition, vWPos);
          alpha *= smoothstep(4.0, 10.0, camDist);
          if (alpha < 0.008) discard;
          gl_FragColor = vec4(col, alpha);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    });
    mat.customProgramCacheKey = () => `ember_barrier_ring_${def.index}`;
    const mesh = new THREE.Mesh(buildRingGeometry(def), mat);
    mesh.visible = false;
    mesh.renderOrder = 5;
    mesh.frustumCulled = false;
    mesh.name = `ember_barrier_${def.index}`;
    root.add(mesh);
    slots.push({ mesh, mat, strength: 0, target: 0 });
  }
  return {
    root,
    setBarrier(islet: number | null): void {
      for (let i = 0; i < slots.length; i++) slots[i]!.target = islet === i ? 1 : 0;
    },
    update(dt: number, _time: number): void {
      for (const s of slots) {
        const rate = s.target > s.strength ? 4.5 : 6.0;
        const d = s.target - s.strength;
        if (Math.abs(d) > 0.001) {
          s.strength += Math.sign(d) * Math.min(Math.abs(d), dt * rate);
        } else {
          s.strength = s.target;
        }
        s.mat.uniforms.uStrength!.value = s.strength;
        s.mesh.visible = s.strength > 0.01;
      }
    },
    reset(): void {
      for (const s of slots) {
        s.strength = 0;
        s.target = 0;
        s.mat.uniforms.uStrength!.value = 0;
        s.mesh.visible = false;
      }
    },
  };
}
