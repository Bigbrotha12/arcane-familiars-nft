import * as THREE from 'three';
import { NOISE_TEXTURE_UNIFORM } from './noiseTexture.ts';
import type { IsletDef } from './layout.ts';
import { heightAtIslet, isGrassAt, pathDistanceAt } from './layout.ts';
import type { SurfaceField } from './surfaces.ts';
import {
  PALETTE,
  BLIGHT_GROUND,
  BLIGHT_TIP,
  WORLD_PUSHERS,
  BLIGHT_UNIFORMS,
  WORLD_UNIFORMS,
  bloomFunctions,
  bloomUniformDecl,
  glslNoise,
  groundBaseFunctions,
  groundPaletteUniformDecl,
} from './toon.ts';
import { mulberry32, fbm2 } from './noise.ts';

export interface GrassPusher {
  x: number;
  z: number;
  r: number;
}

export interface GrassView {
  root: THREE.Group;
  setPushers(list: readonly GrassPusher[]): void;
  bladeCount: number;
}

function makeBladeGeometry(): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry();
  // 5 vertices, 3 triangles, gently curved toward +Z
  const pos = new Float32Array([-0.5, 0, 0, 0.5, 0, 0, 0.34, 0.52, 0.07, -0.34, 0.52, 0.12, 0, 1, 0.34]);
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setIndex([0, 1, 2, 0, 2, 3, 3, 2, 4]);
  return geo;
}

function createGrassMaterial(def: IsletDef, field: SurfaceField, texture: THREE.DataTexture): THREE.ShaderMaterial {
  const extent = field.size * field.cell;
  const uniforms = THREE.UniformsUtils.merge([THREE.UniformsLib.fog]);
  const mat = new THREE.ShaderMaterial({
    fog: true,
    side: THREE.DoubleSide,
    uniforms,
    vertexShader: /* glsl */ `
      ${bloomUniformDecl}
      uniform int uIsletIndex;
      uniform int uPusherCount;
      uniform vec4 uPushers[12];
      uniform sampler2D uSurface;
      uniform vec2 uSurfMin;
      uniform float uSurfInv;
      ${groundPaletteUniformDecl}
      varying vec3 vColor;
      varying float vFogDepth;
      ${glslNoise}
      ${bloomFunctions}
      ${groundBaseFunctions}
      void main() {
        vec3 root = (modelMatrix * instanceMatrix[3]).xyz;
        float bloom = localBloomAt(root.xz, uIsletIndex);
        float widthMul = 1.0 + (1.0 - bloom) * 0.55;
        vec4 instPos = instanceMatrix * vec4(position.x * widthMul, position.y, position.z, 1.0);
        vec4 wp = modelMatrix * instPos;
        float hFrac = position.y;
        float bladeSeed = hash21(instanceMatrix[3].xz * 13.7 + instanceMatrix[3].yw * 7.1);
        vec2 suv = (root.xz - uSurfMin) * uSurfInv;
        vec2 sweater = (vec2(vnoise(root.xz * 0.9 + 2.0), vnoise(root.xz * 0.9 + 7.0)) - 0.5) * 0.02;
        vec4 surf = texture2D(uSurface, suv + sweater) * 0.5
          + texture2D(uSurface, suv + sweater + vec2(0.008, 0.008)) * 0.125
          + texture2D(uSurface, suv + sweater + vec2(-0.008, 0.008)) * 0.125
          + texture2D(uSurface, suv + sweater + vec2(0.008, -0.008)) * 0.125
          + texture2D(uSurface, suv + sweater + vec2(-0.008, -0.008)) * 0.125;
        float burning = surf.r;
        float wet = surf.g;
        float charA = surf.a;

        float charFade = smoothstep(0.04, 0.5, charA);
        float heightFactor = mix(1.0, 0.16, charFade);
        wp.y = root.y + (wp.y - root.y) * heightFactor;

        // wind and travelling gust bands
        vec2 disp = vec2(0.0);
        float waveA = sin(dot(root.xz, vec2(0.34, 0.25)) - uTime * 2.55);
        float waveB = sin(dot(root.xz, vec2(-0.21, 0.38)) - uTime * 1.9 + 1.7);
        float gust = smoothstep(0.42, 0.96, waveA) * (0.65 + 0.35 * waveB);
        float gust2 = smoothstep(0.62, 0.98, waveB) * 0.5;
        float g = clamp(gust + gust2, 0.0, 1.2);
        vec2 windDir = normalize(vec2(0.82, 0.48));
        float sway = sin(uTime * 1.6 + root.x * 0.85 + root.z * 0.65) * 0.045
          + sin(uTime * 2.9 + root.x * 1.9 - root.z * 1.4) * 0.02;
        disp += windDir * (0.022 + g * 0.16 + sway * (0.7 + g));

        for (int i = 0; i < 12; i++) {
          if (i >= uPusherCount) break;
          vec4 p = uPushers[i];
          vec2 d = root.xz - p.xy;
          float dist = length(d);
          float infl = 1.0 - smoothstep(0.0, p.z, dist);
          if (infl > 0.0) {
            vec2 dir = dist > 0.001 ? d / dist : vec2(0.0, 1.0);
            disp += dir * infl * infl * 0.5;
          }
        }
        float hbend = pow(hFrac, 1.55);
        wp.xz += disp * hbend;
        wp.y -= min(0.12, length(disp) * 0.25) * hFrac * hFrac;

        // root colour is identical to the ground beneath it; only tips get lighter
        vec3 rootCol = groundBase(root.xz, uIsletIndex);
        vec3 baseCol = mix(rootCol, rootCol * vec3(0.92, 0.9, 1.02), 0.5);
        vec3 tipLush = mix(uGrassTip, vec3(0.84, 0.94, 0.56), 0.25);
        vec3 tipBlight = mix(rootCol, uBlightTip * 0.8, 0.55);
        vec3 tipCol = mix(tipBlight, tipLush, bloom);
        float tipAmt = smoothstep(0.22, 1.0, hFrac) * (0.55 + 0.35 * bladeSeed) + g * 0.16 * hFrac;
        vec3 col = mix(baseCol, tipCol, clamp(tipAmt * (0.55 + 0.45 * bloom), 0.0, 0.92));
        // tiny brightness variation only along the tip, never at the root
        col *= 1.0 + (bladeSeed - 0.5) * 0.08 * smoothstep(0.35, 1.0, hFrac);

        // wet grass: darker and glossy
        float wetMask = smoothstep(0.22, 0.55, wet);
        col = mix(col, col * vec3(0.6, 0.72, 0.8), wetMask * 0.8);
        float sheen = pow(max(0.0, 1.0 - abs(position.x) * 2.0), 1.6) * wetMask * smoothstep(0.35, 0.9, hFrac);
        col += vec3(0.68, 0.86, 1.0) * sheen * 0.45;

        // burning glow then black stubble
        float glow = burning * (0.45 + 0.55 * hFrac) * (0.62 + 0.38 * sin(uTime * 13.0 + root.x * 5.1 + root.z * 3.7));
        col += vec3(1.0, 0.45, 0.1) * glow * 0.6;
        col = mix(col, vec3(1.0, 0.62, 0.2) * 1.2, clamp(burning * 0.5 * (0.5 + hFrac), 0.0, 0.8));
        vec3 stubble = vec3(0.045, 0.037, 0.068) * (0.8 + 0.4 * vnoise(root.xz * 7.0));
        col = mix(col, stubble, smoothstep(0.08, 0.55, charA));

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
  mat.uniforms.uTime = WORLD_UNIFORMS.uTime;
  mat.uniforms.uNoiseTex = NOISE_TEXTURE_UNIFORM;
  mat.uniforms.uCenter = WORLD_UNIFORMS.uCenter;
  mat.uniforms.uIsletRadius = WORLD_UNIFORMS.uIsletRadius;
  mat.uniforms.uBloom = WORLD_UNIFORMS.uBloom;
  Object.assign(mat.uniforms, BLIGHT_UNIFORMS);
  mat.uniforms.uIsletIndex = { value: def.index };
  mat.uniforms.uPusherCount = WORLD_PUSHERS.countUniform;
  mat.uniforms.uPushers = { value: WORLD_PUSHERS.array };
  mat.uniforms.uSurface = { value: texture };
  mat.uniforms.uSurfMin = { value: new THREE.Vector2(field.minX, field.minZ) };
  mat.uniforms.uSurfInv = { value: 1 / extent };
  mat.uniforms.uGrassLit = { value: new THREE.Color(PALETTE.grassLit) };
  mat.uniforms.uGrassShade = { value: new THREE.Color(PALETTE.grassShade) };
  mat.uniforms.uGrassTip = { value: new THREE.Color(PALETTE.grassTip) };
  mat.uniforms.uBlight = { value: new THREE.Color(PALETTE.blight) };
  mat.uniforms.uBlightGround = { value: new THREE.Color(BLIGHT_GROUND[def.index]) };
  mat.uniforms.uBlightTip = { value: new THREE.Color(BLIGHT_TIP[def.index]) };
  mat.uniforms.uCrack = { value: new THREE.Color(0xf472b6) };
  return mat;
}

export function createGrass(
  defs: readonly IsletDef[],
  fields: readonly SurfaceField[],
  surfaceTextures: readonly THREE.DataTexture[],
  colliders: readonly { x: number; z: number; r: number }[],
  quality: 'high' | 'low'
): GrassView {
  const root = new THREE.Group();
  root.name = 'grass';
  const bladeGeo = makeBladeGeometry();
  const totalTarget = quality === 'high' ? 60000 : 28000;
  const weights = defs.map((d) => d.radius * d.radius);
  const weightSum = weights.reduce((a, b) => a + b, 0);
  const rnd = mulberry32(31337);
  const dummy = new THREE.Object3D();
  let totalBlades = 0;

  for (let i = 0; i < defs.length; i++) {
    const def = defs[i]!;
    const field = fields[i]!;
    const target = Math.round((totalTarget * weights[i]!) / weightSum);
    const mat = createGrassMaterial(def, field, surfaceTextures[i]!);

    const chunkCols = quality === 'high' && def.radius >= 16 ? 3 : 2;
    const chunkRows = 2;
    const chunks: Map<number, THREE.Matrix4[]> = new Map();
    let blades = 0;
    const maxClumps = Math.ceil(target / 7.6) + 800;
    const grassArea = Math.PI * def.radius * def.radius * 0.9;
    const spacing = Math.sqrt(grassArea / maxClumps) * 0.9;
    const half = def.radius * 1.16;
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
    for (let o = 0; o < nClumps && blades < target; o++) {
      const k = order[o]!;
      const cx = pts[k * 2]!;
      const cz = pts[k * 2 + 1]!;
      if (!isGrassAt(i, cx, cz)) continue;
      const lx = cx - def.x;
      const lz = cz - def.z;
      const dC = Math.hypot(lx, lz);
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
      const wob = (fbm2(cx * 0.35, cz * 0.35, 77) - 0.5) * 1.7 + (fbm2(cx * 0.8, cz * 0.8, 19) - 0.5) * 0.5;
      const pathD = pathDistanceAt(i, cx, cz) + wob * 0.12;
      const pathFactor = Math.min(1, Math.max(0, (pathD - 0.8) / 0.85));
      let arenaFactor = 1;
      if (def.arenaRadius > 0) {
        const r0 = def.arenaRadius * 0.48 + wob * 0.45;
        const r1 = def.arenaRadius * 0.96 + wob * 0.7;
        arenaFactor = 0.1 + 0.9 * Math.min(1, Math.max(0, (dC - r0) / Math.max(0.5, r1 - r0)));
      }
      // concentrate blades where the game camera looks: foreground/centre, thinner at the far rim
      const viewFactor = (lz > -def.radius * 0.34 ? 1.32 : 0.64) * (dC > def.radius * 0.93 ? 0.5 : 1.0);
      const accept = pathFactor * pathFactor * arenaFactor * viewFactor;
      if (rnd() > accept) continue;
      const inArena = dC < def.arenaRadius * 0.82;
      const clumpCount = 8 + Math.floor(rnd() * 4);
      for (let b = 0; b < clumpCount && blades < target; b++) {
        const a = rnd() * Math.PI * 2;
        const rr = 0.025 + rnd() * 0.145;
        const bx = cx + Math.cos(a) * rr;
        const bz = cz + Math.sin(a) * rr;
        if (!isGrassAt(i, bx, bz)) continue;
        const by = heightAtIslet(i, bx, bz) - 0.02;
        const height =
          (0.35 + rnd() * 0.15) * (inArena ? 0.72 : 1.0) * (1 - 0.18 * Math.min(1, Math.max(0, 1 - pathD / 1.6)));
        const width = 0.05 + rnd() * 0.015;
        dummy.position.set(bx, by, bz);
        dummy.rotation.set((rnd() - 0.5) * 0.16, rnd() * Math.PI * 2, (rnd() - 0.5) * 0.14);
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
      const mesh = new THREE.InstancedMesh(bladeGeo, mat, count);
      for (let k = 0; k < count; k++) mesh.setMatrixAt(k, arr[k]!);
      mesh.instanceMatrix.needsUpdate = true;
      mesh.computeBoundingSphere();
      if (mesh.boundingSphere) mesh.boundingSphere.radius += 1.0;
      mesh.frustumCulled = true;
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      mesh.name = `grass_${i}`;
      root.add(mesh);
    }
    totalBlades += blades;
  }

  return {
    root,
    bladeCount: totalBlades,
    setPushers(list: readonly GrassPusher[]): void {
      const arr = WORLD_PUSHERS.array;
      const n = Math.min(12, list.length);
      for (let i = 0; i < 12; i++) {
        if (i < n) {
          const p = list[i]!;
          arr[i]!.set(p.x, p.z, Math.max(0.15, p.r), 1);
        } else {
          arr[i]!.set(0, 0, 0, 0);
        }
      }
      WORLD_PUSHERS.countUniform.value = n;
    },
  };
}
