import * as THREE from 'three';
import type { BridgeDef } from './layout.ts';
import { BRIDGE_DECK_Y } from './layout.ts';
import { EMBER_UNIFORMS, glslHex } from './uniforms.ts';

const RISE_DURATION = 2.5;
const RISE_TILE_DUR = 0.3;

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
  kind: 0 | 1;
  delay: number;
  phase: number;
  lane: number;
  idx: number;
}

interface BridgeState {
  def: BridgeDef;
  mesh0: THREE.InstancedMesh;
  mesh1: THREE.InstancedMesh;
  tiles0: TileDef[];
  tiles1: TileDef[];
  open: boolean;
  progress: number;
  animating: boolean;
  resolvers: (() => void)[];
}

function makeSlabGeometry(): THREE.BufferGeometry {
  const geo = new THREE.CylinderGeometry(0.8, 0.72, 0.22, 6, 1);
  geo.translate(0, 0.11, 0);
  return geo;
}

function makeGearGeometry(): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  const teeth = 8;
  const outer = 0.82;
  const inner = 0.62;
  for (let i = 0; i < teeth * 2; i++) {
    const r = i % 2 === 0 ? outer : inner;
    const a = (i / (teeth * 2)) * Math.PI * 2 + Math.PI * 0.5;
    const x = Math.cos(a) * r;
    const y = Math.sin(a) * r;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  shape.closePath();
  const g = new THREE.ExtrudeGeometry(shape, { depth: 0.14, bevelEnabled: false, curveSegments: 1 });
  g.rotateX(-Math.PI / 2);
  g.translate(0, 0.1, 0);
  g.computeVertexNormals();
  return g;
}

function createTileMaterial(kind: 0 | 1, def: BridgeDef): THREE.ShaderMaterial {
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: EMBER_UNIFORMS.uTime,
      uStart: { value: new THREE.Vector2(def.startX, def.startZ) },
      uDir: { value: new THREE.Vector2(def.dirX, def.dirZ) },
      uLen: { value: def.length },
      uRipple: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorld;
      varying vec3 vNormalW;
      void main() {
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
      float eh(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }
      void main() {
        vec3 N = normalize(vNormalW);
        vec3 V = normalize(cameraPosition - vWorld);
        float fres = pow(1.0 - abs(dot(N, V)), 2.2);
        float topFace = smoothstep(0.3, 0.8, abs(N.y));
        float grain = eh(floor(vWorld.xz * 2.3));
        vec3 edgeCol = ${kind === 0 ? glslHex(0x2a1f29) : glslHex(0x5e3524)};
        vec3 coreCol = ${kind === 0 ? glslHex(0x4b353d) : glslHex(0x9a5c38)};
        vec3 hiCol = ${kind === 0 ? glslHex(0x6e5054) : glslHex(0xc8824e)};
        vec3 glowCol = ${kind === 0 ? glslHex(0xff9c42) : glslHex(0xffcf72)};
        vec3 col = mix(edgeCol, mix(coreCol, hiCol, grain * 0.55), topFace * 0.72 + 0.16);
        col += glowCol * fres * 0.16;
        float prog = dot(vWorld.xz - uStart, uDir) / max(uLen, 0.01);
        float wave = 1.0 - smoothstep(0.0, 0.2, abs(prog - uRipple));
        col += glowCol * wave * 0.3;
        float shimmer = 0.5 + 0.5 * sin(uTime * 2.2 + prog * 9.0 + grain * 3.0);
        col += glowCol * shimmer * 0.04;
        float seam = 1.0 - smoothstep(0.02, 0.06, abs(fract(vWorld.x * 0.7 + vWorld.z * 0.7) - 0.5));
        col += glowCol * seam * 0.06 * topFace;
        gl_FragColor = vec4(col, 0.96);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  mat.customProgramCacheKey = () => `ember_bridge_${kind}`;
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
  const gearGeo = makeGearGeometry();
  const states: BridgeState[] = [];
  const dummy = new THREE.Object3D();

  for (const def of defs) {
    const tiles0: TileDef[] = [];
    const tiles1: TileDef[] = [];
    const rows = Math.max(4, Math.round(def.length / 1.22));
    let c0 = 0;
    let c1 = 0;
    for (let r = 0; r < rows; r++) {
      const t = rows === 1 ? 0.5 : r / (rows - 1);
      for (let lane = -1; lane <= 1; lane++) {
        const lateral = lane * 1.33;
        const x = def.startX + def.dirX * (t * def.length) + def.nx * lateral;
        const z = def.startZ + def.dirZ * (t * def.length) + def.nz * lateral;
        const kind: 0 | 1 = lane === 0 ? (r % 2 === 0 ? 0 : 1) : (r + lane + 3) % 2 === 0 ? 0 : 1;
        const idx = kind === 0 ? c0++ : c1++;
        const delay = t * 0.65 + Math.abs(lane) * 0.045 + (r % 2) * 0.015;
        const tile: TileDef = { x, z, kind, delay, phase: r * 0.7 + lane * 1.3, lane, idx };
        if (kind === 0) tiles0.push(tile);
        else tiles1.push(tile);
      }
    }
    const mat0 = createTileMaterial(0, def);
    const mat1 = createTileMaterial(1, def);
    const mesh0 = new THREE.InstancedMesh(slabGeo, mat0, Math.max(1, c0));
    const mesh1 = new THREE.InstancedMesh(gearGeo, mat1, Math.max(1, c1));
    mesh0.count = c0;
    mesh1.count = c1;
    mesh0.frustumCulled = false;
    mesh1.frustumCulled = false;
    mesh0.visible = false;
    mesh1.visible = false;
    mesh0.renderOrder = 2;
    mesh1.renderOrder = 2;
    mesh0.name = `ember_bridge_slab_${def.index}`;
    mesh1.name = `ember_bridge_gear_${def.index}`;
    root.add(mesh0, mesh1);
    states.push({ def, mesh0, mesh1, tiles0, tiles1, open: false, progress: 0, animating: false, resolvers: [] });
  }

  const updateBridge = (st: BridgeState, time: number): void => {
    const active = st.open || st.progress > 0;
    st.mesh0.visible = active;
    st.mesh1.visible = active;
    if (!active) return;
    for (let kind = 0; kind < 2; kind++) {
      const mesh = kind === 0 ? st.mesh0 : st.mesh1;
      const tiles = kind === 0 ? st.tiles0 : st.tiles1;
      for (const tile of tiles) {
        const localT = st.open ? 1 : Math.max(0, Math.min(1, (st.progress - tile.delay) / RISE_TILE_DUR));
        const eased = localT <= 0 ? 0 : easeOutBack(localT);
        const hover = Math.sin(time * 1.8 + tile.phase) * 0.07;
        const y = localT <= 0 ? -5.4 : -5.0 + (BRIDGE_DECK_Y + 5.0) * eased + hover * localT;
        const scale = localT <= 0 ? 0.001 : 0.55 + 0.45 * eased;
        dummy.position.set(tile.x, y, tile.z);
        dummy.rotation.set(
          Math.sin(time * 1.1 + tile.phase) * 0.03,
          Math.sin(time * 0.7 + tile.phase) * 0.1 + tile.lane * 0.2,
          Math.cos(time * 0.9 + tile.phase) * 0.028
        );
        dummy.scale.set(scale, scale, scale);
        dummy.updateMatrix();
        mesh.setMatrixAt(tile.idx, dummy.matrix);
      }
      mesh.instanceMatrix.needsUpdate = true;
      const mat = mesh.material as THREE.ShaderMaterial;
      if (st.open) mat.uniforms.uRipple!.value = ((time * 0.22) % 1.3) - 0.15;
      else mat.uniforms.uRipple!.value = st.progress * 1.15;
    }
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
        st.mesh0.visible = false;
        st.mesh1.visible = false;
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
