import * as THREE from 'three';
import type { CaveIsletDef } from './layout.ts';
import { heightAtIslet } from './layout.ts';
import type { SurfaceField } from '../surfaces.ts';
import { CAVES_UNIFORMS, MAX_FIRE_LIGHTS } from './uniforms.ts';

export interface CaveFireView {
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

export function createCaveFire(
  defs: readonly CaveIsletDef[],
  fields: readonly SurfaceField[],
  quality: 'high' | 'low'
): CaveFireView {
  const maxFlames = quality === 'high' ? 800 : 380;
  const geo = makeFlameGeometry();
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: CAVES_UNIFORMS.uTime,
      uOuter: { value: new THREE.Color(0xff8a2b) },
      uInner: { value: new THREE.Color(0xffe072) },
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
      float fireHash(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }
      void main() {
        float phase = fireHash(vOrigin.xz * 2.71) * 6.2831;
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
  mesh.name = 'cave_flames';
  const dummy = new THREE.Object3D();
  const lightPos = CAVES_UNIFORMS.uFirePos.value;
  const accX = new Float32Array(defs.length);
  const accZ = new Float32Array(defs.length);
  const accN = new Float32Array(defs.length);

  const refresh = (_time: number): void => {
    let n = 0;
    accX.fill(0);
    accZ.fill(0);
    accN.fill(0);
    for (let fi = 0; fi < fields.length; fi++) {
      const f = fields[fi]!;
      const def = defs[fi]!;
      const size = f.size;
      for (let j = 0; j < size; j++) {
        for (let i = 0; i < size; i++) {
          const idx = j * size + i;
          const b = f.burn[idx]!;
          if (b <= 0.1 || !f.grassMask[idx]) continue;
          const cx0 = f.cellX(i);
          const cz0 = f.cellZ(j);
          accX[fi]! += cx0;
          accZ[fi]! += cz0;
          accN[fi]! += b;
          if (n >= maxFlames) continue;
          if ((i * 7 + j * 13) % 5 < 1) continue;
          const h1 = Math.sin(i * 12.9898 + j * 78.233) * 43758.5453;
          const h2 = Math.sin(i * 39.346 + j * 11.135) * 24634.6345;
          const f1 = h1 - Math.floor(h1);
          const f2 = h2 - Math.floor(h2);
          const jx = (f1 - 0.5) * f.cell * 0.7;
          const jz = (f2 - 0.5) * f.cell * 0.7;
          const cx = cx0 + jx;
          const cz = cz0 + jz;
          const gy = heightAtIslet(def.index, cx, cz);
          const bScale = 0.58 + 0.42 * Math.min(1, b + 0.18);
          const hh = Math.min(0.95, (0.46 + 0.48 * f1) * bScale);
          const ww = (0.2 + 0.15 * f2) * (0.72 + 0.28 * bScale);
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
    let lc = 0;
    for (let fi = 0; fi < defs.length && lc < MAX_FIRE_LIGHTS; fi++) {
      const w = accN[fi]!;
      if (w <= 0.2) continue;
      lightPos[lc]!.set(accX[fi]! / w, accZ[fi]! / w, Math.min(1, 0.25 + w * 0.035));
      lc++;
    }
    for (let k = lc; k < MAX_FIRE_LIGHTS; k++) lightPos[k]!.set(0, 0, 0);
    CAVES_UNIFORMS.uFireCount.value = lc;
  };

  return {
    mesh,
    refresh,
    reset(): void {
      mesh.count = 0;
      mesh.instanceMatrix.needsUpdate = true;
      for (let k = 0; k < MAX_FIRE_LIGHTS; k++) lightPos[k]!.set(0, 0, 0);
      CAVES_UNIFORMS.uFireCount.value = 0;
    },
    count(): number {
      return mesh.count;
    },
  };
}
