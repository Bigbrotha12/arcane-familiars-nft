import { createEmberStones, stoneHeightAt } from './stones.ts';
import * as THREE from 'three';
import type { SurfaceSample, WorldLight, WorldView } from '../../core/contracts.ts';
import {
  BRIDGE_DECK_Y,
  BRIDGE_WIDTH,
  EMBER_BRIDGES,
  EMBER_ISLET_DEFS,
  EMBER_ISLETS,
  boundaryRadius,
  insideIslet,
} from './layout.ts';
import type { SurfaceField } from '../surfaces.ts';
import { SURFACE_TICK, createSurfaceField } from '../surfaces.ts';
import { EMBER_COLORS, EMBER_UNIFORMS } from './uniforms.ts';
import { createEmberTerrain } from './terrain.ts';
import type { EmberTerrainView } from './terrain.ts';
import { createEmberProps } from './props.ts';
import { createEmberPlants } from './plants.ts';
import { createEmberFire } from './fire.ts';
import { createEmberBridges } from './bridge.ts';
import { createEmberBarriers } from './barrier.ts';
import { createEmberEnvironment, updateBackdropPosition } from './environment.ts';
import { clamp } from '../noise.ts';
import { setWorldAtmosphere } from '../atmosphere.ts';

export interface EmberWorldDev {
  setBridgeProgress(index: number, progress: number, open: boolean): void;
  forceBloom(islet: number, amount: number): void;
  flushSurfaces(): void;
  stats(): {
    flames: number;
    plantClumps: number;
    burningCells: number;
    wetCells: number;
    chargedCells: number;
    bloom: number[];
    lights: number;
  };
}

const DEV_HOOKS = new WeakMap<WorldView, EmberWorldDev>();
const EMPTY_PUSHERS: readonly { x: number; z: number; r: number }[] = [];

export function getEmberWorldDev(world: WorldView): EmberWorldDev | undefined {
  return DEV_HOOKS.get(world);
}

export function createEmberWorld(quality: 'high' | 'low'): WorldView {
  const root = new THREE.Group();
  root.name = 'ember_world';

  // --- lights ---
  const sunDir = new THREE.Vector3(-0.42, 0.74, 0.52).normalize();
  const sun = new THREE.DirectionalLight(0xfff0e2, 2.05);
  sun.castShadow = true;
  const shadowSize = quality === 'high' ? 2048 : 1024;
  sun.shadow.mapSize.set(shadowSize, shadowSize);
  sun.shadow.camera.near = 2;
  sun.shadow.camera.far = 150;
  const shadowHalf = quality === 'high' ? 28 : 24;
  sun.shadow.camera.left = -shadowHalf;
  sun.shadow.camera.right = shadowHalf;
  sun.shadow.camera.top = shadowHalf;
  sun.shadow.camera.bottom = -shadowHalf;
  sun.shadow.bias = -0.00025;
  sun.shadow.normalBias = 0.16;
  sun.shadow.radius = 3.0;
  root.add(sun);
  root.add(sun.target);
  const hemi = new THREE.HemisphereLight(0xffd9c6, 0x7a4a62, 1.25);
  root.add(hemi);
  const emberFill = new THREE.DirectionalLight(0xff9a6a, 0.42);
  emberFill.position.set(24, 5, 34);
  root.add(emberFill);
  root.add(emberFill.target);

  const sunRight = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), sunDir).normalize();
  const sunUp = new THREE.Vector3().crossVectors(sunDir, sunRight).normalize();
  const texelWorld = (shadowHalf * 2) / shadowSize;
  const snappedFocus = new THREE.Vector3();

  const fog = new THREE.Fog(0xe0a08e, 23, 90);
  const bgColor = new THREE.Color(EMBER_COLORS.fog);

  // --- surfaces ---
  let steamHandler: ((x: number, z: number) => void) | null = null;
  const fields: SurfaceField[] = [];
  for (const def of EMBER_ISLET_DEFS) {
    const field = createSurfaceField({
      centerX: def.x,
      centerZ: def.z,
      radius: def.radius,
      cellSize: 0.5,
      isGround: (x, z) => insideIslet(def.index, x, z, 0.08),
      isGrass: (x, z) => insideIslet(def.index, x, z, 0.08),
      maxGenerations: 0,
    });
    field.onSteam = (x, z) => {
      if (steamHandler) steamHandler(x, z);
    };
    fields.push(field);
  }

  // --- props, terrain, plants, fire, bridges, barriers, environment ---
  const props = createEmberProps(EMBER_ISLET_DEFS, quality);
  root.add(props.root);
  const stones = createEmberStones();
  root.add(stones);

  const terrain: EmberTerrainView[] = [];
  for (let i = 0; i < EMBER_ISLET_DEFS.length; i++) {
    const def = EMBER_ISLET_DEFS[i]!;
    const t = createEmberTerrain(def, fields[i]!, quality);
    root.add(t.ground, t.lip, t.rock);
    terrain.push(t);
  }
  const surfaceTextures = terrain.map((t) => t.surfaceTexture);
  const surfaceDatas = terrain.map((t) => t.surfaceData);

  const plants = createEmberPlants(EMBER_ISLET_DEFS, quality, props.colliders);
  root.add(plants.root);
  const fire = createEmberFire(fields, quality);
  root.add(fire.mesh);
  const bridges = createEmberBridges(EMBER_BRIDGES);
  root.add(bridges.root);
  const barriers = createEmberBarriers(EMBER_ISLET_DEFS);
  root.add(barriers.root);
  const environment = createEmberEnvironment(quality);
  root.add(environment.root);

  // --- bloom state ---
  const bloomCurrent: number[] = EMBER_ISLET_DEFS.map((_, i) => (i === 0 ? 1 : 0));
  const bloomTarget: number[] = EMBER_ISLET_DEFS.map((_, i) => (i === 0 ? 1 : 0));

  let time = 0;
  let simAccumulator = 0;
  const wasActive = fields.map(() => false);
  let standaloneScene: THREE.Scene | null = null;
  let disposed = false;

  const syncBloomUniform = (): void => {
    const arr = EMBER_UNIFORMS.uBloom.value;
    for (let i = 0; i < arr.length; i++) arr[i] = bloomCurrent[i]!;
  };
  syncBloomUniform();

  const applyStandaloneAtmosphere = (): void => {
    if (standaloneScene) return;
    let top: THREE.Object3D = root;
    while (top.parent) top = top.parent;
    if (!(top as THREE.Scene).isScene) return;
    for (let node = root.parent; node && node !== top; node = node.parent) {
      if (node.userData.worldHost) return;
    }
    const scene = top as THREE.Scene;
    scene.fog = fog;
    if (!scene.background) scene.background = bgColor;
    standaloneScene = scene;
  };

  const packField = (i: number, forceUpload: boolean): void => {
    const f = fields[i]!;
    const active = f.hasActivity;
    if (active || wasActive[i] || forceUpload) {
      f.packTexture(surfaceDatas[i]!);
      surfaceTextures[i]!.needsUpdate = true;
      terrain[i]!.surfaceLive.value = surfaceDatas[i]!.some((v) => v > 0) ? 1 : 0;
    }
    wasActive[i] = active;
  };

  const stepSurfaces = (): void => {
    let any = false;
    for (let i = 0; i < fields.length; i++) {
      const f = fields[i]!;
      if (f.hasActivity) {
        f.step(SURFACE_TICK);
        any = true;
      }
      packField(i, false);
    }
    if (any) fire.refresh(time);
    else if (fire.count() > 0) fire.reset();
  };

  const updateShadow = (focus: THREE.Vector3): void => {
    const pr = focus.dot(sunRight);
    const pu = focus.dot(sunUp);
    const sr = Math.round(pr / texelWorld) * texelWorld;
    const su = Math.round(pu / texelWorld) * texelWorld;
    snappedFocus
      .copy(focus)
      .addScaledVector(sunRight, sr - pr)
      .addScaledVector(sunUp, su - pu);
    sun.position.copy(snappedFocus).addScaledVector(sunDir, 58);
    sun.target.position.copy(snappedFocus);
    sun.target.updateMatrixWorld();
    emberFill.position.set(snappedFocus.x + 24, 5, snappedFocus.z + 34);
    emberFill.target.position.copy(snappedFocus);
    emberFill.target.updateMatrixWorld();
  };

  const bridgePoint = (x: number, z: number, pad: number): { y: number; on: boolean } => {
    for (const b of EMBER_BRIDGES) {
      const dx = x - b.startX;
      const dz = z - b.startZ;
      const t = dx * b.dirX + dz * b.dirZ;
      const lat = dx * b.nx + dz * b.nz;
      if (t >= -pad && t <= b.length + pad && Math.abs(lat) <= BRIDGE_WIDTH * 0.5 + pad) {
        return { y: BRIDGE_DECK_Y, on: true };
      }
    }
    return { y: 0, on: false };
  };

  const insideProp = (x: number, z: number, radius: number): boolean => {
    for (let k = 0; k < props.colliders.length; k++) {
      const col = props.colliders[k]!;
      const dx = x - col.x;
      const dz = z - col.z;
      const lim = col.r + radius;
      if (dx * dx + dz * dz < lim * lim) return true;
    }
    return false;
  };

  const groundAllowed = (x: number, z: number, radius: number): boolean => {
    const erode = radius * 0.92;
    for (let i = 0; i < EMBER_ISLET_DEFS.length; i++) {
      const d = EMBER_ISLET_DEFS[i]!;
      const dx = x - d.x;
      const dz = z - d.z;
      const dist = Math.hypot(dx, dz);
      if (dist > d.radius * 1.3 + 1) continue;
      const R = boundaryRadius(i, Math.atan2(dz, dx));
      if (dist <= R - erode) return true;
    }
    for (let i = 0; i < EMBER_BRIDGES.length; i++) {
      if (!bridges.isOpen(i)) continue;
      const b = EMBER_BRIDGES[i]!;
      const dx = x - b.colStartX;
      const dz = z - b.colStartZ;
      const t = dx * b.dirX + dz * b.dirZ;
      const lat = dx * b.nx + dz * b.nz;
      const half = BRIDGE_WIDTH * 0.5 - erode;
      if (half <= 0.05) continue;
      if (t >= 0 && t <= b.colLength && Math.abs(lat) <= half) return true;
    }
    return false;
  };

  const clampGround = (x: number, z: number, radius: number, out: { x: number; z: number }): void => {
    if (groundAllowed(x, z, radius)) {
      out.x = x;
      out.z = z;
      return;
    }
    const erode = radius * 0.92;
    let bx = x;
    let bz = z;
    let best = Infinity;
    for (let i = 0; i < EMBER_ISLET_DEFS.length; i++) {
      const d = EMBER_ISLET_DEFS[i]!;
      let dx = x - d.x;
      let dz = z - d.z;
      let dist = Math.hypot(dx, dz);
      if (dist < 1e-5) {
        dx = 1;
        dz = 0;
        dist = 1;
      }
      const ang = Math.atan2(dz, dx);
      const lim = boundaryRadius(i, ang) - erode;
      if (lim <= 0.05) continue;
      const cl = Math.min(dist, lim);
      const cx = d.x + (dx / dist) * cl;
      const cz = d.z + (dz / dist) * cl;
      const dd = (cx - x) * (cx - x) + (cz - z) * (cz - z);
      if (dd < best) {
        best = dd;
        bx = cx;
        bz = cz;
      }
    }
    for (let i = 0; i < EMBER_BRIDGES.length; i++) {
      if (!bridges.isOpen(i)) continue;
      const b = EMBER_BRIDGES[i]!;
      const half = BRIDGE_WIDTH * 0.5 - erode;
      if (half <= 0.05) continue;
      const dx = x - b.colStartX;
      const dz = z - b.colStartZ;
      const t = clamp(dx * b.dirX + dz * b.dirZ, 0, b.colLength);
      const lat = clamp(dx * b.nx + dz * b.nz, -half, half);
      const cx = b.colStartX + b.dirX * t + b.nx * lat;
      const cz = b.colStartZ + b.dirZ * t + b.nz * lat;
      const dd = (cx - x) * (cx - x) + (cz - z) * (cz - z);
      if (dd < best) {
        best = dd;
        bx = cx;
        bz = cz;
      }
    }
    out.x = bx;
    out.z = bz;
  };

  const tmpA = { x: 0, z: 0 };
  const tmpB = { x: 0, z: 0 };

  const resolveMoveImpl = (from: THREE.Vector3, to: THREE.Vector3, radius: number): THREE.Vector3 => {
    void from;
    let x = to.x;
    let z = to.z;
    const r = Math.max(0.05, radius);
    clampGround(x, z, r, tmpA);
    x = tmpA.x;
    z = tmpA.z;
    for (let iter = 0; iter < 4; iter++) {
      let pushed = false;
      for (let k = 0; k < props.colliders.length; k++) {
        const col = props.colliders[k]!;
        const dx = x - col.x;
        const dz = z - col.z;
        const lim = col.r + r;
        const d2 = dx * dx + dz * dz;
        if (d2 < lim * lim) {
          pushed = true;
          const dist = Math.sqrt(d2);
          let nx: number;
          let nz: number;
          if (dist > 1e-4) {
            nx = dx / dist;
            nz = dz / dist;
          } else {
            nx = 1;
            nz = 0;
          }
          x = col.x + nx * (lim + 0.001);
          z = col.z + nz * (lim + 0.001);
        }
      }
      if (!pushed) break;
      clampGround(x, z, r, tmpB);
      x = tmpB.x;
      z = tmpB.z;
    }
    to.x = x;
    to.z = z;
    return to;
  };

  const disposeImpl = (): void => {
    if (disposed) return;
    disposed = true;
    if (standaloneScene) {
      if (standaloneScene.fog === fog) standaloneScene.fog = null;
      if (standaloneScene.background === bgColor) standaloneScene.background = null;
      standaloneScene = null;
    }
    root.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (mesh.geometry) mesh.geometry.dispose();
      const mat = mesh.material as THREE.Material | THREE.Material[] | undefined;
      if (Array.isArray(mat)) {
        for (const m of mat) m.dispose();
      } else if (mat) {
        mat.dispose();
      }
      if ((obj as THREE.InstancedMesh).isInstancedMesh) (obj as THREE.InstancedMesh).dispose();
    });
    for (const t of terrain) t.surfaceTexture.dispose();
    for (const b of bridges.root.children) {
      const castMesh = b as THREE.InstancedMesh;
      void castMesh;
    }
    if (sun.shadow.map) {
      sun.shadow.dispose();
      sun.shadow.map = null;
      sun.shadow.mapPass = null;
    }
    sun.dispose();
    hemi.dispose();
    emberFill.dispose();
    if (root.parent) root.parent.remove(root);
    DEV_HOOKS.delete(api);
  };

  const api: WorldView = {
    stage: 'ember',
    root,
    dispose(): void {
      disposeImpl();
    },
    islets: EMBER_ISLETS,
    heightAt(x: number, z: number): number {
      for (let i = 0; i < EMBER_ISLET_DEFS.length; i++) {
        if (insideIslet(i, x, z)) return stones.visible ? stoneHeightAt(x, z) : 0;
      }
      const bp = bridgePoint(x, z, 0.15);
      if (bp.on) return bp.y;
      return 0;
    },
    isWalkable(x: number, z: number): boolean {
      let onGround = false;
      for (let i = 0; i < EMBER_ISLET_DEFS.length; i++) {
        const d = EMBER_ISLET_DEFS[i]!;
        if (Math.abs(x - d.x) > d.radius * 1.35 || Math.abs(z - d.z) > d.radius * 1.35) continue;
        if (insideIslet(i, x, z, 0.04)) {
          onGround = true;
          break;
        }
      }
      if (!onGround) {
        let onBridge = false;
        for (let i = 0; i < EMBER_BRIDGES.length; i++) {
          if (!bridges.isOpen(i)) continue;
          const b = EMBER_BRIDGES[i]!;
          const dx = x - b.startX;
          const dz = z - b.startZ;
          const t = dx * b.dirX + dz * b.dirZ;
          const lat = dx * b.nx + dz * b.nz;
          if (t >= -0.2 && t <= b.length + 0.2 && Math.abs(lat) <= BRIDGE_WIDTH * 0.5 - 0.05) {
            onBridge = true;
            break;
          }
        }
        if (!onBridge) return false;
      }
      if (insideProp(x, z, 0)) return false;
      return true;
    },
    resolveMove(from: THREE.Vector3, to: THREE.Vector3, radius: number): THREE.Vector3 {
      return resolveMoveImpl(from, to, radius);
    },
    openBridge(i: number): Promise<void> {
      return bridges.openBridge(i);
    },
    isBridgeOpen(i: number): boolean {
      return bridges.isOpen(i);
    },
    setBarrier(islet: number | null): void {
      barriers.setBarrier(islet);
    },
    reset(): void {
      for (const f of fields) f.reset();
      for (let i = 0; i < fields.length; i++) {
        packField(i, true);
        wasActive[i] = false;
        bloomCurrent[i] = i === 0 ? 1 : 0;
        bloomTarget[i] = i === 0 ? 1 : 0;
      }
      syncBloomUniform();
      fire.reset();
      bridges.reset();
      barriers.reset();
      plants.setPushers(EMPTY_PUSHERS);
    },
    ignite(x: number, z: number, radius: number): void {
      for (let i = 0; i < fields.length; i++) {
        const f = fields[i]!;
        if (f.containsCircle(x, z, radius)) f.ignite(x, z, radius);
      }
      fire.refresh(time);
    },
    soak(x: number, z: number, radius: number): void {
      for (let i = 0; i < fields.length; i++) {
        const f = fields[i]!;
        if (f.containsCircle(x, z, radius)) f.soak(x, z, radius);
      }
      fire.refresh(time);
    },
    electrify(x: number, z: number, radius: number): boolean {
      let any = false;
      for (let i = 0; i < fields.length; i++) {
        const f = fields[i]!;
        if (f.containsCircle(x, z, radius)) {
          if (f.electrify(x, z, radius)) any = true;
        }
      }
      return any;
    },
    sampleSurface(x: number, z: number): SurfaceSample {
      for (let i = 0; i < fields.length; i++) {
        const f = fields[i]!;
        const dx = x - f.centerX;
        const dz = z - f.centerZ;
        if (Math.abs(dx) <= f.radius + 1 && Math.abs(dz) <= f.radius + 1) {
          const s = f.sample(x, z);
          if (s.burning > 0 || s.wet > 0 || s.charged > 0) return s;
        }
      }
      return { burning: 0, wet: 0, charged: 0 };
    },
    get onSteam(): ((x: number, z: number) => void) | null {
      return steamHandler;
    },
    set onSteam(fn: ((x: number, z: number) => void) | null) {
      steamHandler = fn;
    },
    setGrassPushers(list: readonly { x: number; z: number; r: number }[]): void {
      plants.setPushers(list);
    },
    setIsletBloom(islet: number, amount: number): void {
      if (islet < 0 || islet >= bloomTarget.length) return;
      bloomTarget[islet] = clamp(amount, 0, 1);
    },
    setNight(amount: number): void {
      stones.visible = amount > 0;
    },
    setLights(_lights: readonly WorldLight[]): void {
      // Ember Hollow is lit by its own lava and sky.
    },
    update(dt: number, focus: THREE.Vector3): void {
      if (disposed) return;
      applyStandaloneAtmosphere();
      const d = Math.min(Math.max(dt, 0), 0.1);
      time += d;
      EMBER_UNIFORMS.uTime.value = time;
      EMBER_UNIFORMS.uFocus.value.copy(focus);

      for (let i = 0; i < bloomCurrent.length; i++) {
        const diff = bloomTarget[i]! - bloomCurrent[i]!;
        if (Math.abs(diff) > 1e-4) {
          const step = d * (0.55 + 0.55 * Math.abs(diff));
          bloomCurrent[i] = bloomCurrent[i]! + Math.sign(diff) * Math.min(Math.abs(diff), step);
        } else {
          bloomCurrent[i] = bloomTarget[i]!;
        }
      }
      syncBloomUniform();

      simAccumulator += d;
      let guard = 0;
      while (simAccumulator >= SURFACE_TICK && guard < 4) {
        simAccumulator -= SURFACE_TICK;
        stepSurfaces();
        guard++;
      }
      if (simAccumulator > SURFACE_TICK) simAccumulator = 0;

      bridges.update(d, time);
      barriers.update(d, time);
      updateBackdropPosition(environment, focus);
      updateShadow(focus);
    },
  };

  const dev: EmberWorldDev = {
    setBridgeProgress(index: number, progress: number, open: boolean): void {
      bridges.setProgressDebug(index, progress, open);
    },
    forceBloom(islet: number, amount: number): void {
      if (islet < 0 || islet >= bloomCurrent.length) return;
      const a = clamp(amount, 0, 1);
      bloomCurrent[islet] = a;
      bloomTarget[islet] = a;
      syncBloomUniform();
    },
    flushSurfaces(): void {
      for (let i = 0; i < fields.length; i++) {
        packField(i, true);
        wasActive[i] = fields[i]!.hasActivity;
      }
      fire.refresh(time);
    },
    stats(): {
      flames: number;
      plantClumps: number;
      burningCells: number;
      wetCells: number;
      chargedCells: number;
      bloom: number[];
      lights: number;
    } {
      let burningCells = 0;
      let wetCells = 0;
      let chargedCells = 0;
      for (const f of fields) {
        for (let k = 0; k < f.burn.length; k++) {
          if (f.burn[k]! > 0.02) burningCells++;
          if (f.wet[k]! > 0.28) wetCells++;
          if (f.charged[k]! > 0.05) chargedCells++;
        }
      }
      return {
        flames: fire.count(),
        plantClumps: plants.clumpCount,
        burningCells,
        wetCells,
        chargedCells,
        bloom: bloomCurrent.slice(),
        lights: 0,
      };
    },
  };
  DEV_HOOKS.set(api, dev);
  setWorldAtmosphere(api, { fog, background: bgColor });

  syncBloomUniform();
  for (let i = 0; i < fields.length; i++) packField(i, true);
  updateShadow(new THREE.Vector3(0, 0, 0));
  updateBackdropPosition(environment, new THREE.Vector3(0, 0, 0));

  return api;
}
