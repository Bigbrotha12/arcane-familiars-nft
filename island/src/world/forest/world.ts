import * as THREE from 'three';
import type { SurfaceSample, WorldLight, WorldView } from '../../core/contracts.ts';
import { setWorldAtmosphere } from '../atmosphere.ts';
import { createFrostFire } from '../frost/fire.ts';
import { clamp, smoothstep } from '../noise.ts';
import type { SurfaceField } from '../surfaces.ts';
import { SURFACE_TICK, createSurfaceField } from '../surfaces.ts';
import { createForestBarriers } from './barrier.ts';
import { createForestBridges } from './bridge.ts';
import { createForestEnvironment } from './environment.ts';
import { Foliage } from './foliage.ts';
import { addLandmarks, createPond } from './landmarks.ts';
import {
  BRIDGE_DECK_Y,
  BRIDGE_WIDTH,
  FOREST_BRIDGES,
  FOREST_ISLET_DEFS,
  FOREST_ISLETS,
  FOREST_LANDMARK_COLLIDERS,
  FOREST_ROCKS,
  boundaryRadius,
  insideIslet,
} from './layout.ts';
import { addMushrooms, createForestPlants } from './plants.ts';
import { Sculpt } from './sculpt.ts';
import { createForestTerrain } from './terrain.ts';
import type { ForestTerrainView } from './terrain.ts';
import { createForestMaterial } from './toon.ts';
import type { ForestIsletDef } from './layout.ts';
import type { Glow } from './trees.ts';
import { addFarWood, addTrees } from './trees.ts';
import type { Painted } from './trees.ts';
import { FOREST_COLORS, FOREST_UNIFORMS, MOON_DIR } from './uniforms.ts';

export interface ForestWorldView extends WorldView {
  /** 0 = no moon in the sky, 1 = full moon and silver light over the last clearing. Eased by the world itself. */
  setMoon(amount: number): void;
}

export interface ForestWorldDev {
  setBridgeProgress(index: number, progress: number, open: boolean): void;
  forceBloom(islet: number, amount: number): void;
  forceMoon(amount: number): void;
  flushSurfaces(): void;
  stats(): {
    flames: number;
    flowers: number;
    burningCells: number;
    wetCells: number;
    chargedCells: number;
    bloom: number[];
    clocks: number[];
    moon: number;
  };
}

const DEV_HOOKS = new WeakMap<WorldView, ForestWorldDev>();
const EMPTY_PUSHERS: readonly { x: number; z: number; r: number }[] = [];

export function getForestWorldDev(world: WorldView): ForestWorldDev | undefined {
  return DEV_HOOKS.get(world);
}

/** The warm lights that reach the moss of a clearing. */
function lampsNear(def: ForestIsletDef, glows: readonly Glow[]): THREE.Vector4[] {
  const out: THREE.Vector4[] = [];
  for (const g of glows) {
    if (g.hex === 0xc8dcff || Math.hypot(g.x - def.x, g.z - def.z) > def.radius + 2) continue;
    out.push(new THREE.Vector4(g.x, g.z, 2.6 + g.r * 0.9, g.strength * 1.1));
  }
  return out.slice(0, 12);
}

export function createForestWorld(quality: 'high' | 'low'): ForestWorldView {
  const root = new THREE.Group();
  root.name = 'forest_world';

  // --- lights ---
  const sun = new THREE.DirectionalLight(0xffffff, 1.7);
  sun.castShadow = true;
  const shadowSize = quality === 'high' ? 2048 : 1024;
  const shadowHalf = quality === 'high' ? 28 : 24;
  sun.shadow.mapSize.set(shadowSize, shadowSize);
  sun.shadow.camera.near = 2;
  sun.shadow.camera.far = 120;
  sun.shadow.camera.left = -shadowHalf;
  sun.shadow.camera.right = shadowHalf;
  sun.shadow.camera.top = shadowHalf;
  sun.shadow.camera.bottom = -shadowHalf;
  sun.shadow.bias = -0.00025;
  sun.shadow.normalBias = 0.16;
  sun.shadow.radius = 3;
  root.add(sun, sun.target);
  const hemi = new THREE.HemisphereLight(0xffffff, 0x8088a0, 1.45);
  root.add(hemi);

  const sunRight = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), MOON_DIR).normalize();
  const sunUp = new THREE.Vector3().crossVectors(MOON_DIR, sunRight).normalize();
  const texelWorld = (shadowHalf * 2) / shadowSize;
  const snappedFocus = new THREE.Vector3();

  const fog = new THREE.Fog(FOREST_COLORS.fogHealed, 44, 150);
  const bgColor = new THREE.Color(FOREST_COLORS.fogHealed);

  // --- surfaces ---
  let steamHandler: ((x: number, z: number) => void) | null = null;
  const fields: SurfaceField[] = [];
  for (const def of FOREST_ISLET_DEFS) {
    const field = createSurfaceField({
      centerX: def.x,
      centerZ: def.z,
      radius: def.radius,
      cellSize: 0.5,
      isGround: (x, z) => insideIslet(def.index, x, z, 0.06),
      isGrass: (x, z) => insideIslet(def.index, x, z, 0.06),
      maxGenerations: 0,
    });
    field.onSteam = (x, z) => {
      if (steamHandler) steamHandler(x, z);
    };
    fields.push(field);
  }

  // --- wood, ground, plants, air ---
  const painted: Painted = {
    sculpts: FOREST_ISLET_DEFS.map(() => new Sculpt()),
    foliage: FOREST_ISLET_DEFS.map((d) => new Foliage(1200 + d.index)),
    glows: [],
    eyes: [],
  };
  addTrees(painted, quality);
  addLandmarks(painted);
  addMushrooms(painted, quality);
  const terrain: ForestTerrainView[] = [];
  for (const def of FOREST_ISLET_DEFS) {
    const t = createForestTerrain(def, fields[def.index]!, quality, lampsNear(def, painted.glows));
    const wood = new THREE.Mesh(
      painted.sculpts[def.index]!.geometry(),
      createForestMaterial({ islet: def.index, fadeNearFocus: true })
    );
    wood.name = `forest_wood_${def.index}`;
    wood.userData.fadeNearFocus = true;
    wood.castShadow = true;
    wood.receiveShadow = true;
    root.add(t.ground, t.rim, wood, painted.foliage[def.index]!.build(def.index, `forest_leaves_${def.index}`));
    terrain.push(t);
  }
  const farSculpt = new Sculpt();
  const farLeaves = new Foliage(990);
  addFarWood(farSculpt, farLeaves, quality);
  const farWood = new THREE.Mesh(farSculpt.geometry(), createForestMaterial({ islet: -1 }));
  farWood.name = 'forest_far_wood';
  root.add(farWood, farLeaves.build(-1, 'forest_far_leaves'), createPond());

  const plants = createForestPlants(quality);
  root.add(plants.root);
  const fire = createFrostFire(fields, quality);
  const flames = fire.mesh.material as THREE.ShaderMaterial;
  flames.uniforms.uTime = FOREST_UNIFORMS.uTime;
  flames.customProgramCacheKey = () => 'forest_flames';
  fire.mesh.name = 'forest_flames';
  root.add(fire.mesh);
  const bridges = createForestBridges(FOREST_BRIDGES, quality);
  root.add(bridges.root);
  const barriers = createForestBarriers(FOREST_ISLET_DEFS);
  root.add(barriers.root);
  const environment = createForestEnvironment(quality, painted.glows, painted.eyes);
  root.add(environment.root);

  // --- time / bloom state ---
  const bloomCurrent: number[] = FOREST_ISLET_DEFS.map((_, i) => (i === 0 ? 1 : 0));
  const bloomTarget: number[] = FOREST_ISLET_DEFS.map((_, i) => (i === 0 ? 1 : 0));
  const clocks: number[] = FOREST_ISLET_DEFS.map(() => 0);

  let time = 0;
  let skyClock = 0;
  let skyBlend = 1;
  let moon = 0;
  let moonTarget = 0;
  let night = 0;
  let simAccumulator = 0;
  const wasActive = fields.map(() => false);
  let standaloneScene: THREE.Scene | null = null;
  let disposed = false;

  const lightSick = new THREE.Color(0xf2fbf4);
  const lightHealed = new THREE.Color(0xf4f6ff);
  const skySick = new THREE.Color(0xeaf6ee);
  const skyHealed = new THREE.Color(0xe6eeff);
  const lightNight = new THREE.Color(0xb4c6ee);
  const skyNight = new THREE.Color(0x7c97c0);
  const groundNight = new THREE.Color(0x4a4468);
  const groundDay = hemi.groundColor.clone();
  const fogNight = new THREE.Color(0x232f4c);
  const fogSick = new THREE.Color(FOREST_COLORS.fogSick);
  const fogHealed = new THREE.Color(FOREST_COLORS.fogHealed);

  const syncBloomUniform = (): void => {
    const arr = FOREST_UNIFORMS.uBloom.value;
    for (let i = 0; i < arr.length; i++) arr[i] = bloomCurrent[i]!;
  };
  syncBloomUniform();
  FOREST_UNIFORMS.uSkyBloom.value = 1;
  FOREST_UNIFORMS.uSkyTime.value = 0;
  FOREST_UNIFORMS.uClock.value.fill(0);
  FOREST_UNIFORMS.uMoon.value = 0;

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
      f.packTexture(terrain[i]!.surfaceData);
      terrain[i]!.surfaceTexture.needsUpdate = true;
      terrain[i]!.surfaceLive.value = terrain[i]!.surfaceData.some((v) => v > 0) ? 1 : 0;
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
    sun.position.copy(snappedFocus).addScaledVector(MOON_DIR, 58);
    sun.target.position.copy(snappedFocus);
    sun.target.updateMatrixWorld();
  };

  const bridgePoint = (x: number, z: number, pad: number): { y: number; on: boolean } => {
    for (const b of FOREST_BRIDGES) {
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

  const solidColliders = [...FOREST_ROCKS, ...FOREST_LANDMARK_COLLIDERS];

  const insideProp = (x: number, z: number, radius: number): boolean => {
    for (let k = 0; k < solidColliders.length; k++) {
      const col = solidColliders[k]!;
      const dx = x - col.x;
      const dz = z - col.z;
      const lim = col.r - 0.14 + radius;
      if (lim > 0 && dx * dx + dz * dz < lim * lim) return true;
    }
    return false;
  };

  const groundAllowed = (x: number, z: number, radius: number): boolean => {
    const erode = radius * 0.92;
    for (let i = 0; i < FOREST_ISLET_DEFS.length; i++) {
      const d = FOREST_ISLET_DEFS[i]!;
      const dx = x - d.x;
      const dz = z - d.z;
      const dist = Math.hypot(dx, dz);
      if (dist > d.radius * 1.3 + 1) continue;
      const R = boundaryRadius(i, Math.atan2(dz, dx));
      if (dist <= R - erode) return true;
    }
    for (let i = 0; i < FOREST_BRIDGES.length; i++) {
      if (!bridges.isOpen(i)) continue;
      const b = FOREST_BRIDGES[i]!;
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
    for (let i = 0; i < FOREST_ISLET_DEFS.length; i++) {
      const d = FOREST_ISLET_DEFS[i]!;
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
    for (let i = 0; i < FOREST_BRIDGES.length; i++) {
      if (!bridges.isOpen(i)) continue;
      const b = FOREST_BRIDGES[i]!;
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
      for (let k = 0; k < solidColliders.length; k++) {
        const col = solidColliders[k]!;
        const dx = x - col.x;
        const dz = z - col.z;
        const lim = col.r - 0.14 + r;
        if (lim <= 0) continue;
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
    if (sun.shadow.map) {
      sun.shadow.dispose();
      sun.shadow.map = null;
      sun.shadow.mapPass = null;
    }
    sun.dispose();
    hemi.dispose();
    if (root.parent) root.parent.remove(root);
    DEV_HOOKS.delete(api);
  };

  const api: ForestWorldView = {
    stage: 'forest',
    root,
    dispose(): void {
      disposeImpl();
    },
    islets: FOREST_ISLETS,
    heightAt(x: number, z: number): number {
      for (let i = 0; i < FOREST_ISLET_DEFS.length; i++) {
        if (insideIslet(i, x, z)) return 0;
      }
      const bp = bridgePoint(x, z, 0.15);
      if (bp.on) return bp.y;
      return 0;
    },
    isWalkable(x: number, z: number): boolean {
      let onGround = false;
      for (let i = 0; i < FOREST_ISLET_DEFS.length; i++) {
        const d = FOREST_ISLET_DEFS[i]!;
        if (Math.abs(x - d.x) > d.radius * 1.35 || Math.abs(z - d.z) > d.radius * 1.35) continue;
        if (insideIslet(i, x, z, 0.04)) {
          onGround = true;
          break;
        }
      }
      if (!onGround) {
        let onBridge = false;
        for (let i = 0; i < FOREST_BRIDGES.length; i++) {
          if (!bridges.isOpen(i)) continue;
          const b = FOREST_BRIDGES[i]!;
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
        clocks[i] = 0;
      }
      syncBloomUniform();
      FOREST_UNIFORMS.uClock.value.fill(0);
      FOREST_UNIFORMS.uSkyBloom.value = 1;
      FOREST_UNIFORMS.uSkyTime.value = 0;
      FOREST_UNIFORMS.uMoon.value = 0;
      moon = 0;
      moonTarget = 0;
      skyClock = 0;
      skyBlend = 1;
      time = 0;
      simAccumulator = 0;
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
    setMoon(amount: number): void {
      moonTarget = clamp(amount, 0, 1);
    },
    setNight(amount: number): void {
      night = clamp(amount, 0, 1);
    },
    setLights(_lights: readonly WorldLight[]): void {
      // The forest has its own light.
    },
    update(dt: number, focus: THREE.Vector3): void {
      if (disposed) return;
      applyStandaloneAtmosphere();
      const d = Math.min(Math.max(dt, 0), 0.1);
      time += d;
      FOREST_UNIFORMS.uTime.value = time;
      FOREST_UNIFORMS.uFocus.value.copy(focus);

      for (let i = 0; i < bloomCurrent.length; i++) {
        const diff = bloomTarget[i]! - bloomCurrent[i]!;
        if (Math.abs(diff) > 1e-4) {
          const step = d * (0.55 + 0.55 * Math.abs(diff));
          bloomCurrent[i] = bloomCurrent[i]! + Math.sign(diff) * Math.min(Math.abs(diff), step);
        } else {
          bloomCurrent[i] = bloomTarget[i]!;
        }
        if (bloomCurrent[i]! > 0.02) {
          clocks[i] = (clocks[i] ?? 0) + d * smoothstep(0.02, 0.16, bloomCurrent[i]!);
        }
      }
      syncBloomUniform();
      const clockArr = FOREST_UNIFORMS.uClock.value;
      for (let i = 0; i < clockArr.length; i++) clockArr[i] = clocks[i]!;

      moon += clamp(moonTarget - moon, -d * 0.45, d * 0.45);
      FOREST_UNIFORMS.uMoon.value = moon * moon * (3 - 2 * moon);

      // sky follows the clearing around the focus
      let focusIslet = 0;
      let best = Infinity;
      for (let i = 0; i < FOREST_ISLET_DEFS.length; i++) {
        const def = FOREST_ISLET_DEFS[i]!;
        const dd = Math.hypot(focus.x - def.x, focus.z - def.z) - def.radius;
        if (dd < best) {
          best = dd;
          focusIslet = i;
        }
      }
      const skyTarget = bloomCurrent[focusIslet] ?? 0;
      const sdiff = skyTarget - skyBlend;
      if (Math.abs(sdiff) > 1e-4) {
        skyBlend += Math.sign(sdiff) * Math.min(Math.abs(sdiff), d * (1.1 + 0.7 * Math.abs(sdiff)));
      } else {
        skyBlend = skyTarget;
      }
      FOREST_UNIFORMS.uSkyBloom.value = skyBlend;
      if (skyBlend > 0.01) skyClock += d * 0.55 * smoothstep(0.0, 0.7, skyBlend);
      FOREST_UNIFORMS.uSkyTime.value = skyClock;

      sun.color.lerpColors(lightSick, lightHealed, skyBlend);
      hemi.color.lerpColors(skySick, skyHealed, skyBlend);
      fog.color.lerpColors(fogSick, fogHealed, skyBlend);
      // The moon that is set free brings some of its light back.
      const dark = night * (1 - 0.55 * FOREST_UNIFORMS.uMoon.value);
      FOREST_UNIFORMS.uNight.value = dark;
      sun.color.lerp(lightNight, dark);
      sun.intensity = 1.7 * (1 - 0.62 * dark);
      hemi.color.lerp(skyNight, dark);
      hemi.groundColor.lerpColors(groundDay, groundNight, dark);
      hemi.intensity = 1.45 * (1 - 0.36 * dark);
      fog.color.lerp(fogNight, dark);
      bgColor.copy(fog.color);

      simAccumulator += d;
      let guard = 0;
      while (simAccumulator >= SURFACE_TICK && guard < 4) {
        simAccumulator -= SURFACE_TICK;
        stepSurfaces();
        guard++;
      }
      if (simAccumulator > SURFACE_TICK) simAccumulator = 0;

      bridges.update(d);
      barriers.update(d);
      environment.follow(focus);
      updateShadow(focus);
    },
  };

  const dev: ForestWorldDev = {
    setBridgeProgress(index: number, progress: number, open: boolean): void {
      bridges.setProgressDebug(index, progress, open);
    },
    forceBloom(islet: number, amount: number): void {
      if (islet < 0 || islet >= bloomCurrent.length) return;
      const a = clamp(amount, 0, 1);
      bloomCurrent[islet] = a;
      bloomTarget[islet] = a;
      if (a <= 0) clocks[islet] = 0;
      syncBloomUniform();
      const clockArr = FOREST_UNIFORMS.uClock.value;
      for (let i = 0; i < clockArr.length; i++) clockArr[i] = clocks[i]!;
    },
    forceMoon(amount: number): void {
      moon = moonTarget = clamp(amount, 0, 1);
      FOREST_UNIFORMS.uMoon.value = moon;
    },
    flushSurfaces(): void {
      for (let i = 0; i < fields.length; i++) {
        packField(i, true);
        wasActive[i] = fields[i]!.hasActivity;
      }
      fire.refresh(time);
    },
    stats() {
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
        flowers: plants.flowerCount,
        burningCells,
        wetCells,
        chargedCells,
        bloom: bloomCurrent.slice(),
        clocks: clocks.slice(),
        moon,
      };
    },
  };
  DEV_HOOKS.set(api, dev);
  setWorldAtmosphere(api, { fog, background: bgColor });

  syncBloomUniform();
  for (let i = 0; i < fields.length; i++) packField(i, true);
  updateShadow(new THREE.Vector3(0, 0, 0));
  environment.follow(new THREE.Vector3(0, 0, 0));

  return api;
}
