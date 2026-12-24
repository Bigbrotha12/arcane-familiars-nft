import * as THREE from 'three';
import type { BridgeDef } from './layout.ts';
import { BRIDGE_DECK_Y } from './layout.ts';
import { FROST_UNIFORMS, frostBloomUniformDecl, frostFunctions, glslHex } from './uniforms.ts';

const RISE_DURATION = 2.5;
const RISE_TILE_DUR = 0.3;
const SLAB_RADIUS = 0.58;

export interface FrostBridgeView {
  root: THREE.Group;
  openBridge(index: number): Promise<void>;
  isOpen(index: number): boolean;
  reset(): void;
  update(dt: number, time: number): void;
  setProgressDebug(index: number, progress: number, open: boolean): void;
}

interface TileDef {
  x: number;
  z: number;
  yaw: number;
  scale: number;
  delay: number;
  phase: number;
  idx: number;
}

interface BridgeState {
  def: BridgeDef;
  mesh: THREE.InstancedMesh;
  mat: THREE.ShaderMaterial;
  tiles: TileDef[];
  open: boolean;
  progress: number;
  animating: boolean;
  resolvers: (() => void)[];
}

function makeSlabGeometry(): THREE.BufferGeometry {
  const sides = 6;
  const height = 0.16;
  const innerR = SLAB_RADIUS * 0.74;
  const topInnerY = height * 0.62;
  const topOuterY = height * 0.32;
  const bottomY = -height * 0.42;
  const pos: number[] = [];
  const nrm: number[] = [];
  const edge: number[] = [];
  const top: number[] = [];
  const ring = (r: number, y: number): [number, number, number][] => {
    const out: [number, number, number][] = [];
    for (let s = 0; s < sides; s++) {
      const a = (s / sides) * Math.PI * 2;
      out.push([Math.sin(a) * r, y, Math.cos(a) * r]);
    }
    return out;
  };
  const topOuter = ring(SLAB_RADIUS, topOuterY);
  const topInner = ring(innerR, topInnerY);
  const bottom = ring(SLAB_RADIUS * 0.92, bottomY);
  const pushTri = (
    a: [number, number, number],
    b: [number, number, number],
    c: [number, number, number],
    n: [number, number, number],
    ea: number,
    eb: number,
    ec: number,
    ta: number,
    tb: number,
    tc: number
  ): void => {
    pos.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
    nrm.push(n[0], n[1], n[2], n[0], n[1], n[2], n[0], n[1], n[2]);
    edge.push(ea, eb, ec);
    top.push(ta, tb, tc);
  };
  const up: [number, number, number] = [0, 1, 0];
  const centerTop: [number, number, number] = [0, topInnerY, 0];
  for (let s = 0; s < sides; s++) {
    const s1 = (s + 1) % sides;
    pushTri(centerTop, topInner[s]!, topInner[s1]!, up, 0, 0, 0, 1, 1, 1);
    pushTri(topInner[s]!, topOuter[s]!, topOuter[s1]!, up, 0, 1, 1, 1, 1, 1);
    pushTri(topInner[s]!, topOuter[s1]!, topInner[s1]!, up, 0, 1, 0, 1, 1, 1);
    const tx = Math.sin(((s + 0.5) / sides) * Math.PI * 2);
    const tz = Math.cos(((s + 0.5) / sides) * Math.PI * 2);
    const sideN: [number, number, number] = [tx, 0.16, tz];
    pushTri(topOuter[s]!, bottom[s]!, bottom[s1]!, sideN, 0.94, 0.14, 0.14, 0, 0, 0);
    pushTri(topOuter[s]!, bottom[s1]!, topOuter[s1]!, sideN, 0.94, 0.14, 0.94, 0, 0, 0);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  geo.setAttribute('aEdge', new THREE.Float32BufferAttribute(edge, 1));
  geo.setAttribute('aTop', new THREE.Float32BufferAttribute(top, 1));
  geo.computeBoundingSphere();
  return geo;
}

function createSlabMaterial(def: BridgeDef): THREE.ShaderMaterial {
  const mat = new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: {
      ...frostUniformsShared(),
      uStart: { value: new THREE.Vector2(def.startX, def.startZ) },
      uDir: { value: new THREE.Vector2(def.dirX, def.dirZ) },
      uLen: { value: def.length },
      uRipple: { value: 0 },
      uLocalTime: { value: 0 },
    },
    vertexShader: /* glsl */ `
      attribute float aEdge;
      attribute float aTop;
      varying vec3 vWorld;
      varying vec3 vNormalW;
      varying float vEdge;
      varying float vTop;
      void main() {
        vEdge = aEdge;
        vTop = aTop;
        vec4 lp = vec4(position, 1.0);
        vec3 ln = normal;
        #ifdef USE_INSTANCING
          lp = instanceMatrix * lp;
          ln = mat3(instanceMatrix) * ln;
        #endif
        vec4 wp = modelMatrix * lp;
        vWorld = wp.xyz;
        vNormalW = normalize(mat3(modelMatrix) * ln);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uRipple;
      uniform float uLocalTime;
      uniform vec2 uStart;
      uniform vec2 uDir;
      uniform float uLen;
      varying vec3 vWorld;
      varying vec3 vNormalW;
      varying float vEdge;
      varying float vTop;
      float eh(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }
      ${frostNoiseGLSL()}
      ${frostBloomUniformDecl}
      ${frostFunctions}
      void main() {
        vec3 N = normalize(vNormalW);
        vec3 lightDir = normalize(vec3(-0.42, 0.74, 0.52));
        float diff = max(dot(N, lightDir), 0.0);
        float topFace = smoothstep(0.32, 0.8, N.y);
        int li = frostNearestIslet(vWorld.xz);
        float lb = frostLocalBloom(vWorld.xz, li);
        float grain = eh(floor(vWorld.xz * 3.1) + 1.3);
        float slabHue = eh(floor(vWorld.xz * 0.48) + 3.7);
        vec3 deep = ${glslHex(0x5b7bb4)};
        vec3 mid = ${glslHex(0x84a2d2)};
        vec3 light = ${glslHex(0xb2ccec)};
        vec3 col = mix(deep, mid, slabHue);
        col = mix(col, light, topFace * (0.28 + 0.3 * grain));
        // soft streaked reflection running across the slab top
        float band = frostFbm(vec2((vWorld.x + vWorld.z) * 2.2, (vWorld.x - vWorld.z) * 0.35) + vec2(3.0, 7.0));
        float streak = smoothstep(0.5, 0.82, band);
        col = mix(col, light, streak * topFace * 0.42);
        col *= 0.74 + 0.38 * diff + 0.1;
        // pale bevels and snow at the outer edge
        float bevel = smoothstep(0.12, 0.52, vEdge) * topFace;
        col = mix(col, ${glslHex(0xd7e5f6)}, bevel * 0.34);
        float rim = smoothstep(0.46, 0.92, vEdge);
        vec3 rimCol = mix(${glslHex(0xc8dcf2)}, ${glslHex(0xe4f0fc)}, 0.4 + 0.3 * grain);
        col = mix(col, rimCol * (0.78 + 0.25 * diff), rim * (0.35 + 0.5 * topFace));
        // icy underside
        col = mix(col, ${glslHex(0x4c6da2)} * (0.72 + 0.3 * diff), (1.0 - topFace) * 0.6);
        // snow cap flecks
        float snow = smoothstep(0.78, 0.95, frostFbm(vWorld.xz * 1.4 + vec2(9.0, 2.0))) * topFace;
        col = mix(col, mix(${glslHex(0xd0dcee)}, ${glslHex(0xf0f6fe)}, lb), snow * 0.55);
        // opening ripple and healed shimmer
        float prog = dot(vWorld.xz - uStart, uDir) / max(uLen, 0.01);
        float wave = 1.0 - smoothstep(0.0, 0.16, abs(prog - uRipple));
        col += ${glslHex(0xd8ecff)} * wave * (0.28 + 0.42 * rim);
        float shimmer = 0.5 + 0.5 * sin(uLocalTime * 1.2 + prog * 6.0 + slabHue * 4.0);
        col += ${glslHex(0xffe2c2)} * rim * shimmer * 0.07 * lb;
        col = mix(col * vec3(0.74, 0.78, 0.95), col * vec3(1.03, 1.0, 0.98), 0.35 + 0.65 * lb);
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  mat.customProgramCacheKey = () => 'frost_bridge_slab';
  return mat;
}

function frostUniformsShared(): Record<string, THREE.IUniform> {
  return {
    uTime: FROST_UNIFORMS.uTime,
    uClock: FROST_UNIFORMS.uClock,
    uCenter: FROST_UNIFORMS.uCenter,
    uIsletRadius: FROST_UNIFORMS.uIsletRadius,
    uBloom: FROST_UNIFORMS.uBloom,
    uSkyBloom: FROST_UNIFORMS.uSkyBloom,
    uSkyTime: FROST_UNIFORMS.uSkyTime,
    uWindDir: FROST_UNIFORMS.uWindDir,
    uWindStrength: FROST_UNIFORMS.uWindStrength,
  };
}

function frostNoiseGLSL(): string {
  return /* glsl */ `
float frostHash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float frostNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  float a = frostHash21(i);
  float b = frostHash21(i + vec2(1.0, 0.0));
  float c = frostHash21(i + vec2(0.0, 1.0));
  float d = frostHash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
float frostFbm(vec2 p) {
  float s = 0.0;
  float a = 0.5;
  for (int i = 0; i < 3; i++) {
    s += a * frostNoise(p);
    p = p * 2.03 + vec2(17.3, 9.1);
    a *= 0.5;
  }
  return s / 0.875;
}
`;
}

function easeOutBack(t: number): number {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  const x = t - 1;
  return 1 + c3 * x * x * x + c1 * x * x;
}

export function createFrostBridges(defs: readonly BridgeDef[]): FrostBridgeView {
  const root = new THREE.Group();
  root.name = 'frost_bridges';
  const slabGeo = makeSlabGeometry();
  const states: BridgeState[] = [];
  const dummy = new THREE.Object3D();

  for (const def of defs) {
    const tiles: TileDef[] = [];
    const rowStep = 1.3;
    const rows = Math.max(4, Math.round(def.length / rowStep) + 1);
    const lanes = [-1.36, 0, 1.36];
    let idx = 0;
    for (let r = 0; r < rows; r++) {
      const t = rows === 1 ? 0.5 : r / (rows - 1);
      for (let li = 0; li < lanes.length; li++) {
        const lane = lanes[li]!;
        const jitter = Math.sin(r * 2.17 + li * 4.13 + def.index * 1.7);
        const x = def.startX + def.dirX * (t * def.length) + def.nx * lane;
        const z = def.startZ + def.dirZ * (t * def.length) + def.nz * lane;
        const delay = t * 0.62 + Math.abs(lane) * 0.04 + ((r + li) % 2) * 0.012;
        tiles.push({
          x,
          z,
          yaw: def.index * 0.37 + jitter * 0.1,
          scale: 0.94 + jitter * 0.035,
          delay,
          phase: r * 0.73 + li * 1.57 + def.index * 0.6,
          idx: idx++,
        });
      }
    }
    const mat = createSlabMaterial(def);
    const mesh = new THREE.InstancedMesh(slabGeo, mat, tiles.length);
    mesh.count = tiles.length;
    mesh.frustumCulled = false;
    mesh.visible = false;
    mesh.renderOrder = 2;
    mesh.name = `frost_bridge_slabs_${def.index}`;
    root.add(mesh);
    states.push({ def, mesh, mat, tiles, open: false, progress: 0, animating: false, resolvers: [] });
  }

  const updateBridge = (st: BridgeState, localTime: number): void => {
    const active = st.open || st.progress > 0;
    st.mesh.visible = active;
    if (!active) return;
    for (const tile of st.tiles) {
      const localT = st.open ? 1 : Math.max(0, Math.min(1, (st.progress - tile.delay) / RISE_TILE_DUR));
      const eased = localT <= 0 ? 0 : easeOutBack(localT);
      const hover = Math.sin(localTime * 1.25 + tile.phase) * 0.045 * localT;
      const y = localT <= 0 ? -5.8 : -5.4 + (BRIDGE_DECK_Y + 5.4) * eased + hover;
      const scale = localT <= 0 ? 0.001 : (0.6 + 0.4 * eased) * tile.scale;
      dummy.position.set(tile.x, y, tile.z);
      dummy.rotation.set(
        Math.sin(localTime * 0.85 + tile.phase) * 0.02,
        tile.yaw + Math.sin(localTime * 0.6 + tile.phase) * 0.05,
        Math.cos(localTime * 0.78 + tile.phase) * 0.02
      );
      dummy.scale.set(scale, scale, scale);
      dummy.updateMatrix();
      st.mesh.setMatrixAt(tile.idx, dummy.matrix);
    }
    st.mesh.instanceMatrix.needsUpdate = true;
    st.mat.uniforms.uRipple!.value = st.open ? ((localTime * 0.22) % 1.3) - 0.15 : st.progress * 1.15;
    st.mat.uniforms.uLocalTime!.value = localTime;
  };

  return {
    root,
    openBridge(index: number): Promise<void> {
      const st = states[index];
      if (!st) return Promise.resolve();
      if (st.open) return Promise.resolve();
      if (st.animating) {
        return new Promise((resolve) => {
          st.resolvers.push(resolve);
        });
      }
      st.animating = true;
      st.progress = 0;
      return new Promise((resolve) => {
        st.resolvers.push(resolve);
        updateBridge(st, 0);
      });
    },
    isOpen(index: number): boolean {
      return states[index]?.open ?? false;
    },
    reset(): void {
      for (const st of states) {
        st.open = false;
        st.progress = 0;
        st.animating = false;
        st.mesh.visible = false;
        const rs = st.resolvers.splice(0);
        for (const r of rs) r();
      }
    },
    update(dt: number, time: number): void {
      for (const st of states) {
        if (st.animating) {
          st.progress = Math.min(1, st.progress + dt / RISE_DURATION);
          if (st.progress >= 1) {
            st.animating = false;
            st.open = true;
            const rs = st.resolvers.splice(0);
            for (const r of rs) r();
          }
        }
        const clock = FROST_UNIFORMS.uClock.value[st.def.from] ?? 0;
        const localTime = st.open ? clock : time;
        updateBridge(st, localTime);
      }
    },
    setProgressDebug(index: number, progress: number, open: boolean): void {
      const st = states[index];
      if (!st) return;
      st.progress = Math.max(0, Math.min(1, progress));
      st.open = open;
      st.animating = false;
      const clock = FROST_UNIFORMS.uClock.value[st.def.from] ?? 0;
      updateBridge(st, open ? clock : 0);
    },
  };
}
