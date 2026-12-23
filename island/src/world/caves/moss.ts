import * as THREE from 'three';
import type { CaveIsletDef } from './layout.ts';
import { heightAtIslet, isMossAt, pathDistanceAt, PATH_WIDTH, CAVES_CRYSTALS } from './layout.ts';
import type { SurfaceField } from '../surfaces.ts';
import {
  CAVES_UNIFORMS,
  CAVE_PUSHERS,
  caveBloomUniformDecl,
  caveFunctions,
  caveLightUniformDecl,
  cavesNoiseGLSL,
} from './uniforms.ts';
import { mulberry32, fbm2 } from '../noise.ts';

export interface MossPusher {
  x: number;
  z: number;
  r: number;
}

export interface MossView {
  root: THREE.Group;
  setPushers(list: readonly MossPusher[]): void;
  bladeCount: number;
}

function makeTuftGeometry(): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry();
  const a = new Float32Array([-0.5, 0, 0, 0.5, 0, 0, 0.34, 0.52, 0.06, -0.34, 0.52, 0.08, 0, 1, 0.22]);
  const b = new Float32Array([0, 0, -0.5, 0, 0, 0.5, 0.06, 0.52, 0.34, 0.08, 0.52, -0.34, 0.22, 1, 0]);
  const pos = new Float32Array(30);
  pos.set(a, 0);
  pos.set(b, 15);
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setIndex([0, 1, 2, 0, 2, 3, 3, 2, 4, 5, 6, 7, 5, 7, 8, 8, 7, 9]);
  return geo;
}

function glslHex(hex: number): string {
  const c = new THREE.Color(hex);
  return `vec3(${c.r.toFixed(4)}, ${c.g.toFixed(4)}, ${c.b.toFixed(4)})`;
}

function createMossMaterial(def: CaveIsletDef, field: SurfaceField, texture: THREE.DataTexture): THREE.ShaderMaterial {
  const extent = field.size * field.cell;
  const mat = new THREE.ShaderMaterial({
    fog: true,
    side: THREE.DoubleSide,
    uniforms: {
      ...THREE.UniformsLib.fog,
      uTime: CAVES_UNIFORMS.uTime,
      uCenter: CAVES_UNIFORMS.uCenter,
      uIsletRadius: CAVES_UNIFORMS.uIsletRadius,
      uBloom: CAVES_UNIFORMS.uBloom,
      uFocus: CAVES_UNIFORMS.uFocus,
      uLightPos: CAVES_UNIFORMS.uLightPos,
      uLightCount: CAVES_UNIFORMS.uLightCount,
      uFirePos: CAVES_UNIFORMS.uFirePos,
      uFireCount: CAVES_UNIFORMS.uFireCount,
      uPushers: { value: CAVE_PUSHERS.array },
      uPusherCount: CAVE_PUSHERS.countUniform,
      uIsletIndex: { value: def.index },
      uSurface: { value: texture },
      uSurfMin: { value: new THREE.Vector2(field.minX, field.minZ) },
      uSurfInv: { value: 1 / extent },
    },
    vertexShader: /* glsl */ `
      ${caveBloomUniformDecl}
      ${caveLightUniformDecl}
      uniform int uPusherCount;
      uniform vec4 uPushers[12];
      uniform int uIsletIndex;
      uniform sampler2D uSurface;
      uniform vec2 uSurfMin;
      uniform float uSurfInv;
      varying vec3 vColor;
      varying float vFogDepth;
      ${cavesNoiseGLSL}
      ${caveFunctions}
      void main() {
        vec3 root = (modelMatrix * instanceMatrix[3]).xyz;
        float lb = caveLocalBloom(root.xz, uIsletIndex);
        float widthMul = 1.0 + (1.0 - lb) * 0.35;
        vec4 instPos = instanceMatrix * vec4(position.x * widthMul, position.y, position.z, 1.0);
        vec4 wp = modelMatrix * instPos;
        float hFrac = position.y;
        float seed = caveHash21(instanceMatrix[3].xz * 13.7 + instanceMatrix[3].yw * 7.1);

        vec2 suv = (root.xz - uSurfMin) * uSurfInv;
        vec2 sweater = (vec2(caveNoise(root.xz * 0.9 + 2.0), caveNoise(root.xz * 0.9 + 7.0)) - 0.5) * 0.02;
        vec4 surf = texture2D(uSurface, suv + sweater) * 0.5
          + texture2D(uSurface, suv + sweater + vec2(0.008, 0.008)) * 0.125
          + texture2D(uSurface, suv + sweater + vec2(-0.008, 0.008)) * 0.125
          + texture2D(uSurface, suv + sweater + vec2(0.008, -0.008)) * 0.125
          + texture2D(uSurface, suv + sweater + vec2(-0.008, -0.008)) * 0.125;
        float burning = surf.r;
        float wet = surf.g;
        float charA = surf.a;

        float charFade = smoothstep(0.04, 0.5, charA);
        float heightFactor = mix(1.0, 0.18, charFade);
        wp.y = root.y + (wp.y - root.y) * heightFactor;

        vec2 disp = vec2(0.0);
        float sway = sin(uTime * 1.5 + root.x * 0.9 + root.z * 0.7) * 0.05
          + sin(uTime * 2.6 + root.x * 1.8 - root.z * 1.3) * 0.025;
        float gust = smoothstep(0.45, 0.96, sin(dot(root.xz, vec2(0.31, 0.27)) - uTime * 2.1));
        disp += vec2(0.78, 0.5) * (0.02 + gust * 0.11 + sway * (0.6 + gust));
        for (int i = 0; i < 12; i++) {
          if (i >= uPusherCount) break;
          vec4 p = uPushers[i];
          vec2 d = root.xz - p.xy;
          float dist = length(d);
          float infl = 1.0 - smoothstep(0.0, p.z, dist);
          if (infl > 0.0) {
            vec2 dir = dist > 0.001 ? d / dist : vec2(0.0, 1.0);
            disp += dir * infl * infl * 0.42;
          }
        }
        float hbend = pow(hFrac, 1.55);
        wp.xz += disp * hbend;
        wp.y -= min(0.1, length(disp) * 0.22) * hFrac * hFrac;

        vec3 deadBase = ${glslHex(0x465773)};
        vec3 aliveDeep = ${glslHex(0x146e76)};
        vec3 aliveMid = ${glslHex(0x2dd4bf)};
        vec3 aliveTip = ${glslHex(0x92f2cc)};
        float n = caveNoise(root.xz * 2.3 + 5.0);
        vec3 rootCol = mix(deadBase, mix(aliveDeep, aliveMid, 0.35 + 0.4 * n), lb);
        vec3 tipCol = mix(mix(deadBase, ${glslHex(0x6d7e99)}, 0.4), mix(aliveMid, aliveTip, 0.45 + 0.45 * n), lb);
        float tipAmt = smoothstep(0.2, 1.0, hFrac) * (0.55 + 0.35 * seed) + gust * 0.12 * hFrac;
        vec3 col = mix(rootCol, tipCol, clamp(tipAmt, 0.0, 0.92));
        col *= 0.9 + (seed - 0.5) * 0.16 * smoothstep(0.3, 1.0, hFrac);

        float wetMask = smoothstep(0.22, 0.55, wet);
        col = mix(col, col * vec3(0.62, 0.76, 0.86), wetMask * 0.75);
        float sheen = pow(max(0.0, 1.0 - abs(position.x) * 2.0), 1.6) * wetMask * smoothstep(0.35, 0.9, hFrac);
        col += vec3(0.62, 0.9, 1.0) * sheen * 0.4;

        float glow = burning * (0.45 + 0.55 * hFrac) * (0.62 + 0.38 * sin(uTime * 13.0 + root.x * 5.1 + root.z * 3.7));
        col += vec3(1.0, 0.42, 0.1) * glow * 0.5;
        col = mix(col, vec3(1.0, 0.62, 0.22) * 1.15, clamp(burning * 0.45 * (0.5 + hFrac), 0.0, 0.75));
        vec3 stubble = ${glslHex(0x1c1733)} * (0.8 + 0.4 * caveNoise(root.xz * 7.0));
        col = mix(col, stubble, smoothstep(0.08, 0.55, charA));

        float dim = caveDimAt(root.xz, uIsletIndex, lb);
        col *= dim * (0.72 + 0.34 * hFrac);
        col += tipCol * lb * smoothstep(0.55, 1.0, hFrac) * (0.08 + 0.08 * sin(uTime * 1.9 + seed * 19.0));
        col += col * vec3(1.0, 0.55, 0.25) * caveFireAt(root.xz) * 0.8;

        vColor = col;
        vec4 mv = viewMatrix * wp;
        vFogDepth = -mv.z;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 fogColor;
      uniform float fogNear;
      uniform float fogFar;
      varying vec3 vColor;
      varying float vFogDepth;
      void main() {
        gl_FragColor = vec4(vColor, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        float fogFactor = smoothstep(fogNear, fogFar, vFogDepth);
        gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, fogFactor);
      }
    `,
  });
  return mat;
}

export function createCaveMoss(
  defs: readonly CaveIsletDef[],
  fields: readonly SurfaceField[],
  surfaceTextures: readonly THREE.DataTexture[],
  colliders: readonly { x: number; z: number; r: number }[],
  quality: 'high' | 'low'
): MossView {
  const root = new THREE.Group();
  root.name = 'cave_moss';
  const tuftGeo = makeTuftGeometry();
  const totalTarget = quality === 'high' ? 13500 : 6200;
  const weights = defs.map((d) => d.radius * d.radius);
  const weightSum = weights.reduce((a, b) => a + b, 0);
  const rnd = mulberry32(9173);
  const dummy = new THREE.Object3D();
  let totalBlades = 0;

  for (let i = 0; i < defs.length; i++) {
    const def = defs[i]!;
    const field = fields[i]!;
    const target = Math.round((totalTarget * weights[i]!) / weightSum);
    const mat = createMossMaterial(def, field, surfaceTextures[i]!);
    const chunkCols = 2;
    const chunkRows = 2;
    const chunks: Map<number, THREE.Matrix4[]> = new Map();
    let blades = 0;
    const half = def.radius * 1.16;
    const grassArea = Math.PI * def.radius * def.radius * 0.9;
    const maxClumps = Math.ceil(target / 5.2) + 500;
    const spacing = Math.sqrt(grassArea / maxClumps) * 0.9;
    const cols = Math.ceil((half * 2) / spacing) + 1;
    const rows = Math.ceil((half * 2) / spacing) + 1;
    const pts: number[] = [];
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        pts.push(
          def.x - half + (c + 0.5) * spacing + (rnd() - 0.5) * spacing * 0.95,
          def.z - half + (r + 0.5) * spacing + (rnd() - 0.5) * spacing * 0.95
        );
      }
    }
    const nClumps = pts.length / 2;
    const order = new Int32Array(nClumps);
    for (let k = 0; k < nClumps; k++) order[k] = k;
    for (let k = nClumps - 1; k > 0; k--) {
      const j = Math.floor(rnd() * (k + 1));
      const t = order[k]!;
      order[k] = order[j]!;
      order[j] = t;
    }
    const spots = CAVES_CRYSTALS[i]!;
    for (let o = 0; o < nClumps && blades < target; o++) {
      const k = order[o]!;
      const cx = pts[k * 2]!;
      const cz = pts[k * 2 + 1]!;
      if (!isMossAt(i, cx, cz)) continue;
      let blocked = false;
      for (let c = 0; c < colliders.length; c++) {
        const cl = colliders[c]!;
        const dx = cx - cl.x;
        const dz = cz - cl.z;
        const lim = cl.r * 0.95;
        if (dx * dx + dz * dz < lim * lim) {
          blocked = true;
          break;
        }
      }
      if (blocked) continue;
      for (let s = 0; s < spots.length; s++) {
        const sp = spots[s]!;
        const dsx = cx - sp.x;
        const dsz = cz - sp.z;
        if (dsx * dsx + dsz * dsz < 1.6 * 1.6) {
          blocked = true;
          break;
        }
      }
      if (blocked) continue;
      const lx = cx - def.x;
      const lz = cz - def.z;
      const dC = Math.hypot(lx, lz);
      const wob = (fbm2(cx * 0.35, cz * 0.35, 77) - 0.5) * 1.6 + (fbm2(cx * 0.8, cz * 0.8, 19) - 0.5) * 0.5;
      const pathD = pathDistanceAt(i, cx, cz) + wob * 0.12;
      const pathFactor = Math.min(1, Math.max(0, (pathD - 0.9) / 0.8));
      let arenaFactor = 1;
      if (def.arenaRadius > 0) {
        const r0 = def.clearRadius * 0.55 + wob * 0.35;
        const r1 = def.clearRadius * 1.0 + wob * 0.6;
        arenaFactor = 0.18 + 0.82 * Math.min(1, Math.max(0, (dC - r0) / Math.max(0.5, r1 - r0)));
      }
      const viewFactor = (lz > -def.radius * 0.34 ? 1.3 : 0.68) * (dC > def.radius * 0.93 ? 0.5 : 1.0);
      const accept = pathFactor * pathFactor * arenaFactor * viewFactor;
      if (rnd() > accept) continue;
      const inArena = dC < def.clearRadius;
      const clumpCount = 5 + Math.floor(rnd() * 3);
      for (let b = 0; b < clumpCount && blades < target; b++) {
        const a = rnd() * Math.PI * 2;
        const rr = 0.02 + rnd() * 0.13;
        const bx = cx + Math.cos(a) * rr;
        const bz = cz + Math.sin(a) * rr;
        if (!isMossAt(i, bx, bz)) continue;
        const by = heightAtIslet(i, bx, bz) - 0.02;
        const height =
          (0.23 + rnd() * 0.16) * (inArena ? 0.6 : 1.0) * (1 - 0.15 * Math.min(1, Math.max(0, 1 - pathD / 1.6)));
        const width = 0.1 + rnd() * 0.04;
        dummy.position.set(bx, by, bz);
        dummy.rotation.set((rnd() - 0.5) * 0.2, rnd() * Math.PI * 2, (rnd() - 0.5) * 0.18);
        dummy.scale.set(width, height, width);
        dummy.updateMatrix();
        const clx = bx - def.x + half;
        const clz = bz - def.z + half;
        const ci = Math.min(chunkCols - 1, Math.floor((clx / (half * 2)) * chunkCols));
        const ri = Math.min(chunkRows - 1, Math.floor((clz / (half * 2)) * chunkRows));
        const key = ri * chunkCols + ci;
        let arr = chunks.get(key);
        if (!arr) {
          arr = [];
          chunks.set(key, arr);
        }
        arr.push(dummy.matrix.clone());
        blades++;
      }
    }
    for (const arr of chunks.values()) {
      const count = arr.length;
      if (count === 0) continue;
      const mesh = new THREE.InstancedMesh(tuftGeo, mat, count);
      for (let k = 0; k < count; k++) mesh.setMatrixAt(k, arr[k]!);
      mesh.instanceMatrix.needsUpdate = true;
      mesh.computeBoundingSphere();
      if (mesh.boundingSphere) mesh.boundingSphere.radius += 1.0;
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      mesh.name = `cave_moss_${i}`;
      root.add(mesh);
    }
    totalBlades += blades;
  }

  return {
    root,
    bladeCount: totalBlades,
    setPushers(list: readonly MossPusher[]): void {
      const arr = CAVE_PUSHERS.array;
      const n = Math.min(12, list.length);
      for (let i = 0; i < 12; i++) {
        if (i < n) {
          const p = list[i]!;
          arr[i]!.set(p.x, p.z, Math.max(0.15, p.r), 1);
        } else {
          arr[i]!.set(0, 0, 0, 0);
        }
      }
      CAVE_PUSHERS.countUniform.value = n;
    },
  };
}

void PATH_WIDTH;
