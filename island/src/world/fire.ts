import * as THREE from 'three';
import { NOISE_TEXTURE_UNIFORM } from './noiseTexture.ts';
import type { IsletDef } from './layout.ts';
import { heightAtIslet } from './layout.ts';
import type { SurfaceField } from './surfaces.ts';
import { WORLD_UNIFORMS, glslNoise } from './toon.ts';

export interface FireView {
  mesh: THREE.InstancedMesh;
  refresh(time: number): void;
  reset(): void;
  count(): number;
}

function makeFlameGeometry(): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry();
  const pos = new Float32Array([-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0]);
  const uv = new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]);
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geo.setIndex([0, 1, 2, 0, 2, 3]);
  return geo;
}

export function createFire(
  defs: readonly IsletDef[],
  fields: readonly SurfaceField[],
  quality: 'high' | 'low'
): FireView {
  const maxFlames = quality === 'high' ? 900 : 420;
  const geo = makeFlameGeometry();
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      uNoiseTex: NOISE_TEXTURE_UNIFORM,
      uTime: WORLD_UNIFORMS.uTime,
      uOuter: { value: new THREE.Color(0xff8a2b) },
      uInner: { value: new THREE.Color(0xffd44a) },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vOrigin;
      void main() {
        vec3 origin = (modelMatrix * vec4(instanceMatrix[3].xyz, 1.0)).xyz;
        float width = length(instanceMatrix[0].xyz);
        float height = length(instanceMatrix[1].xyz);
        vec3 toCam = normalize(cameraPosition - origin);
        vec3 right = normalize(cross(vec3(0.0, 1.0, 0.0), toCam));
        vec3 wp = origin + right * (position.x * width) + vec3(0.0, 1.0, 0.0) * (position.y * height);
        vUv = uv;
        vOrigin = origin;
        gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uOuter;
      uniform vec3 uInner;
      varying vec2 vUv;
      varying vec3 vOrigin;
      ${glslNoise}
      void main() {
        float phase = hash21(vOrigin.xz * 2.71) * 6.2831;
        float y = vUv.y;
        float p = vUv.x * 2.0 - 1.0;
        float t = uTime * 4.2 + phase;
        float sway = sin(y * 2.9 - t * 1.7 + phase) * 0.16 * y + sin(t * 2.3) * 0.035 * y;
        float x = p + sway;
        float bottomBulb = sqrt(max(0.0, 1.0 - pow(abs((y - 0.2) / 0.2), 2.0))) * 0.42;
        float body = 0.42 * pow(max(0.0, 1.0 - y), 0.62);
        float w = max(bottomBulb, body) * (0.88 + 0.12 * sin(y * 5.0 - t * 1.5));
        float d = abs(x) / max(w, 0.001);
        float shape = 1.0 - smoothstep(0.8, 1.0, d);
        shape *= 1.0 - smoothstep(0.9, 1.0, y);
        if (shape < 0.04) discard;
        vec3 col = uOuter;
        float inner = 1.0 - smoothstep(0.3, 0.62, d + y * 0.2);
        col = mix(col, uInner, inner);
        float baseFade = mix(0.22, 0.95, smoothstep(0.0, 0.34, y));
        gl_FragColor = vec4(col, shape * baseFade);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const mesh = new THREE.InstancedMesh(geo, mat, maxFlames);
  mesh.count = 0;
  mesh.frustumCulled = false;
  mesh.renderOrder = 7;
  mesh.castShadow = false;
  mesh.name = 'flames';
  const dummy = new THREE.Object3D();

  const refresh = (_time: number): void => {
    let n = 0;
    for (let fi = 0; fi < fields.length && n < maxFlames; fi++) {
      const f = fields[fi]!;
      const def = defs[fi]!;
      const size = f.size;
      for (let j = 0; j < size && n < maxFlames; j++) {
        for (let i = 0; i < size && n < maxFlames; i++) {
          const idx = j * size + i;
          const b = f.burn[idx]!;
          if (b <= 0.1 || !f.grassMask[idx]) continue;
          if ((i * 7 + j * 13) % 5 < 2) continue;
          const h1 = Math.sin(i * 12.9898 + j * 78.233) * 43758.5453;
          const h2 = Math.sin(i * 39.346 + j * 11.135) * 24634.6345;
          const f1 = h1 - Math.floor(h1);
          const f2 = h2 - Math.floor(h2);
          const jx = (f1 - 0.5) * f.cell * 0.7;
          const jz = (f2 - 0.5) * f.cell * 0.7;
          const cx = f.cellX(i) + jx;
          const cz = f.cellZ(j) + jz;
          const gy = heightAtIslet(def.index, cx, cz);
          const bScale = 0.58 + 0.42 * Math.min(1, b + 0.18);
          const hh = Math.min(0.68, (0.32 + 0.36 * f1) * bScale);
          const ww = (0.17 + 0.12 * f2) * (0.72 + 0.28 * bScale);
          dummy.position.set(cx, gy + 0.02, cz);
          dummy.rotation.set(0, 0, 0);
          dummy.scale.set(ww, hh, 1);
          dummy.updateMatrix();
          mesh.setMatrixAt(n, dummy.matrix);
          n++;
        }
      }
    }
    mesh.count = n;
    mesh.instanceMatrix.needsUpdate = true;
  };

  return {
    mesh,
    refresh,
    reset(): void {
      mesh.count = 0;
      mesh.instanceMatrix.needsUpdate = true;
    },
    count(): number {
      return mesh.count;
    },
  };
}
