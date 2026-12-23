import * as THREE from 'three';
import type { BridgeDef } from './layout.ts';
import { BRIDGE_DECK_Y } from './layout.ts';
import { EMBER_UNIFORMS, glslHex } from './uniforms.ts';

const RISE_DURATION = 2.5;
const RISE_TILE_DUR = 0.3;
const SLAB_RADIUS = 0.58;

export interface EmberBridgeView {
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
  tiles: TileDef[];
  open: boolean;
  progress: number;
  animating: boolean;
  resolvers: (() => void)[];
}

function makeSlabGeometry(): THREE.BufferGeometry {
  const sides = 6;
  const height = 0.12;
  const innerR = SLAB_RADIUS * 0.78;
  const topInnerY = height * 0.56;
  const topOuterY = height * 0.3;
  const bottomY = -height * 0.44;
  const pos: number[] = [];
  const nrm: number[] = [];
  const edge: number[] = [];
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
  const bottom = ring(SLAB_RADIUS * 0.94, bottomY);
  const pushTri = (
    a: [number, number, number],
    b: [number, number, number],
    c: [number, number, number],
    n: [number, number, number],
    ea: number,
    eb: number,
    ec: number
  ): void => {
    pos.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
    nrm.push(n[0], n[1], n[2], n[0], n[1], n[2], n[0], n[1], n[2]);
    edge.push(ea, eb, ec);
  };
  const up: [number, number, number] = [0, 1, 0];
  const centerTop: [number, number, number] = [0, topInnerY, 0];
  for (let s = 0; s < sides; s++) {
    const s1 = (s + 1) % sides;
    pushTri(centerTop, topInner[s]!, topInner[s1]!, up, 0, 0, 0);
    pushTri(topInner[s]!, topOuter[s]!, topOuter[s1]!, up, 0, 1, 1);
    pushTri(topInner[s]!, topOuter[s1]!, topInner[s1]!, up, 0, 1, 0);
    const tx = Math.sin(((s + 0.5) / sides) * Math.PI * 2);
    const tz = Math.cos(((s + 0.5) / sides) * Math.PI * 2);
    const sideN: [number, number, number] = [tx, 0.16, tz];
    pushTri(topOuter[s]!, bottom[s]!, bottom[s1]!, sideN, 0.92, 0.16, 0.16);
    pushTri(topOuter[s]!, bottom[s1]!, topOuter[s1]!, sideN, 0.92, 0.16, 0.92);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  geo.setAttribute('aEdge', new THREE.Float32BufferAttribute(edge, 1));
  geo.computeBoundingSphere();
  return geo;
}

function createSlabMaterial(def: BridgeDef): THREE.ShaderMaterial {
  const mat = new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: {
      uTime: EMBER_UNIFORMS.uTime,
      uStart: { value: new THREE.Vector2(def.startX, def.startZ) },
      uDir: { value: new THREE.Vector2(def.dirX, def.dirZ) },
      uLen: { value: def.length },
      uRipple: { value: 0 },
    },
    vertexShader: /* glsl */ `
      attribute float aEdge;
      varying vec3 vWorld;
      varying vec3 vNormalW;
      varying float vEdge;
      void main() {
        vEdge = aEdge;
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
      uniform float uTime;
      uniform vec2 uStart;
      uniform vec2 uDir;
      uniform float uLen;
      uniform float uRipple;
      varying vec3 vWorld;
      varying vec3 vNormalW;
      varying float vEdge;
      float eh(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }
      void main() {
        vec3 N = normalize(vNormalW);
        vec3 lightDir = normalize(vec3(-0.42, 0.74, 0.52));
        float diff = max(dot(N, lightDir), 0.0);
        float topFace = smoothstep(0.35, 0.8, N.y);
        float grain = eh(floor(vWorld.xz * 2.7) + 1.3);
        float slabHue = eh(floor(vWorld.xz * 0.42));
        vec3 coreCol = mix(${glslHex(0x2c2538)}, ${glslHex(0x3d3348)}, slabHue);
        vec3 hiCol = mix(${glslHex(0x4b405a)}, ${glslHex(0x5d5068)}, grain);
        vec3 col = mix(coreCol, hiCol, topFace * (0.35 + 0.3 * grain));
        col *= 0.72 + 0.34 * diff + 0.12;
        float bevel = smoothstep(0.12, 0.5, vEdge) * topFace;
        col = mix(col, ${glslHex(0x6c5a70)}, bevel * 0.28);
        float edgeBand = smoothstep(0.45, 0.95, vEdge);
        vec3 amber = mix(${glslHex(0xff9c3e)}, ${glslHex(0xffd07a)}, 0.35 + 0.35 * grain);
        col = mix(col, amber * (0.7 + 0.35 * diff), edgeBand * 0.82);
        float prog = dot(vWorld.xz - uStart, uDir) / max(uLen, 0.01);
        float wave = 1.0 - smoothstep(0.0, 0.16, abs(prog - uRipple));
        col += ${glslHex(0xffc76a)} * wave * (0.35 + 0.35 * edgeBand);
        float shimmer = 0.5 + 0.5 * sin(uTime * 1.7 + prog * 7.0 + slabHue * 4.0);
        col += amber * edgeBand * shimmer * 0.08;
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  mat.customProgramCacheKey = () => 'ember_bridge_slab';
  return mat;
}

function easeOutBack(t: number): number {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  const x = t - 1;
  return 1 + c3 * x * x * x + c1 * x * x;
}

export function createEmberBridges(defs: readonly BridgeDef[]): EmberBridgeView {
  const root = new THREE.Group();
  root.name = 'ember_bridges';
  const slabGeo = makeSlabGeometry();
  const states: BridgeState[] = [];
  const dummy = new THREE.Object3D();

  for (const def of defs) {
    const tiles: TileDef[] = [];
    const rowStep = 1.27;
    const rows = Math.max(4, Math.round(def.length / rowStep) + 1);
    const lanes = [-1.34, 0, 1.34];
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
          yaw: def.index * 0.37 + jitter * 0.09,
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
    mesh.name = `ember_bridge_slabs_${def.index}`;
    root.add(mesh);
    states.push({ def, mesh, tiles, open: false, progress: 0, animating: false, resolvers: [] });
  }

  const updateBridge = (st: BridgeState, time: number): void => {
    const active = st.open || st.progress > 0;
    st.mesh.visible = active;
    if (!active) return;
    for (const tile of st.tiles) {
      const localT = st.open ? 1 : Math.max(0, Math.min(1, (st.progress - tile.delay) / RISE_TILE_DUR));
      const eased = localT <= 0 ? 0 : easeOutBack(localT);
      const hover = Math.sin(time * 1.45 + tile.phase) * 0.045 * localT;
      const y = localT <= 0 ? -5.6 : -5.2 + (BRIDGE_DECK_Y + 5.2) * eased + hover;
      const scale = localT <= 0 ? 0.001 : (0.6 + 0.4 * eased) * tile.scale;
      dummy.position.set(tile.x, y, tile.z);
      dummy.rotation.set(
        Math.sin(time * 0.9 + tile.phase) * 0.018,
        tile.yaw + Math.sin(time * 0.62 + tile.phase) * 0.045,
        Math.cos(time * 0.8 + tile.phase) * 0.018
      );
      dummy.scale.set(scale, scale, scale);
      dummy.updateMatrix();
      st.mesh.setMatrixAt(tile.idx, dummy.matrix);
    }
    st.mesh.instanceMatrix.needsUpdate = true;
    const mat = st.mesh.material as THREE.ShaderMaterial;
    if (st.open) mat.uniforms.uRipple!.value = ((time * 0.22) % 1.3) - 0.15;
    else mat.uniforms.uRipple!.value = st.progress * 1.15;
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
        updateBridge(st, time);
      }
    },
    setProgressDebug(index: number, progress: number, open: boolean): void {
      const st = states[index];
      if (!st) return;
      st.progress = Math.max(0, Math.min(1, progress));
      st.open = open;
      st.animating = false;
      updateBridge(st, 0);
    },
  };
}
