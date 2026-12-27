import * as THREE from 'three';
import type { SurfaceSample, WorldLight, WorldView } from '../../core/contracts.ts';
import {
  BRIDGE_DECK_Y,
  BRIDGE_WIDTH,
  FROST_BRIDGES,
  FROST_ISLET_DEFS,
  FROST_ISLETS,
  FROST_LANDMARK_COLLIDERS,
  FROST_LANDMARKS,
  FROST_ROCKS,
  boundaryRadius,
  insideIslet,
} from './layout.ts';
import type { SurfaceField } from '../surfaces.ts';
import { SURFACE_TICK, createSurfaceField } from '../surfaces.ts';
import { FROST_COLORS, FROST_UNIFORMS } from './uniforms.ts';
import { createFrostTerrain } from './terrain.ts';
import type { FrostTerrainView } from './terrain.ts';
import { createFrostProps } from './props.ts';
import { createFrostPlants } from './plants.ts';
import { createFrostFire } from './fire.ts';
import { createCampFires } from './camp-fires.ts';
import { createFrostBridges } from './bridge.ts';
import { createFrostBarriers } from './barrier.ts';
import { createFrostEnvironment, updateBackdropPosition } from './environment.ts';
import { clamp, smoothstep } from '../noise.ts';
import { setWorldAtmosphere } from '../atmosphere.ts';

export interface FrostWorldDev {
  setBridgeProgress(index: number, progress: number, open: boolean): void;
  forceBloom(islet: number, amount: number): void;
  flushSurfaces(): void;
  stats(): {
    flames: number;
    plantClumps: number;
    flowers: number;
    pines: number;
    burningCells: number;
    wetCells: number;
    chargedCells: number;
    bloom: number[];
    clocks: number[];
    wind: number;
    lights: number;
  };
}

const DEV_HOOKS = new WeakMap<WorldView, FrostWorldDev>();
const EMPTY_PUSHERS: readonly { x: number; z: number; r: number }[] = [];

export function getFrostWorldDev(world: WorldView): FrostWorldDev | undefined {
  return DEV_HOOKS.get(world);
}

export function createFrostWorld(quality: 'high' | 'low'): WorldView {
  const root = new THREE.Group();
  root.name = 'frost_world';

  // --- lights ---
  const sunDir = new THREE.Vector3(-0.42, 0.74, 0.52).normalize();
  const sun = new THREE.DirectionalLight(0xffe8d2, 2.0);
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
  const hemi = new THREE.HemisphereLight(0xc4d0ff, 0x6a6388, 1.28);
  root.add(hemi);
  const dawnFill = new THREE.DirectionalLight(0xffc0a0, 0.22);
  dawnFill.position.set(24, 6, 30);
  root.add(dawnFill);
  root.add(dawnFill.target);

  const sunRight = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), sunDir).normalize();
  const sunUp = new THREE.Vector3().crossVectors(sunDir, sunRight).normalize();
  const texelWorld = (shadowHalf * 2) / shadowSize;
  const snappedFocus = new THREE.Vector3();

  const fog = new THREE.Fog(FROST_COLORS.fogDusk, 32, 150);
  const bgColor = new THREE.Color(FROST_COLORS.bg);

  // --- surfaces ---
  let steamHandler: ((x: number, z: number) => void) | null = null;
  const fields: SurfaceField[] = [];
  for (const def of FROST_ISLET_DEFS) {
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

  // --- props, terrain, plants, fire, bridges, barriers, environment ---
  const props = createFrostProps(quality);
  root.add(props.root);

  const landmarkDrifts: { x: number; z: number; r: number }[][] = FROST_ISLET_DEFS.map(() => []);
  landmarkDrifts[0]!.push({ x: FROST_LANDMARKS.gate.x, z: FROST_LANDMARKS.gate.z, r: 2.4 });
  landmarkDrifts[0]!.push({ x: FROST_LANDMARKS.basalt.x, z: FROST_LANDMARKS.basalt.z, r: 2.3 });
  landmarkDrifts[1]!.push({ x: FROST_LANDMARKS.shrine.x, z: FROST_LANDMARKS.shrine.z, r: 2.4 });
  landmarkDrifts[2]!.push({ x: FROST_LANDMARKS.bells.x, z: FROST_LANDMARKS.bells.z, r: 3.0 });
  landmarkDrifts[3]!.push({ x: FROST_LANDMARKS.waterfall.x, z: FROST_LANDMARKS.waterfall.z, r: 4.2 });
  landmarkDrifts[4]!.push({ x: FROST_LANDMARKS.palace.x, z: FROST_LANDMARKS.palace.z, r: 5.0 });

  const terrain: FrostTerrainView[] = [];
  for (let i = 0; i < FROST_ISLET_DEFS.length; i++) {
    const def = FROST_ISLET_DEFS[i]!;
    const t = createFrostTerrain(def, fields[i]!, quality, landmarkDrifts[i]!);
    root.add(t.ground, t.lip, t.rock);
    terrain.push(t);
  }
  const surfaceTextures = terrain.map((t) => t.surfaceTexture);
  const surfaceDatas = terrain.map((t) => t.surfaceData);

  const plants = createFrostPlants(FROST_ISLET_DEFS, quality, [
    ...FROST_ROCKS,
    ...FROST_LANDMARK_COLLIDERS,
  ] as readonly { x: number; z: number; r: number }[]);
  root.add(plants.root);
  const fire = createFrostFire(fields, quality);
  root.add(fire.mesh);
  const campFires = createCampFires();
  root.add(campFires);
  const bridges = createFrostBridges(FROST_BRIDGES);
  root.add(bridges.root);
  const barriers = createFrostBarriers(FROST_ISLET_DEFS);
  root.add(barriers.root);
  const environment = createFrostEnvironment(quality);
  root.add(environment.root);

  // --- time / bloom state ---
  const bloomCurrent: number[] = FROST_ISLET_DEFS.map((_, i) => (i === 0 ? 1 : 0));
  const bloomTarget: number[] = FROST_ISLET_DEFS.map((_, i) => (i === 0 ? 1 : 0));
  const clocks: number[] = FROST_ISLET_DEFS.map(() => 0);

  let time = 0;
  let skyClock = 0;
  let skyBlend = 1;
  let night = 0;
  let windCur = 0;
  let windTarget = 0;
  let windDirX = 1;
  let windDirZ = 0;
  let simAccumulator = 0;
  const wasActive = fields.map(() => false);
  let standaloneScene: THREE.Scene | null = null;
  let disposed = false;

  const sunDusk = new THREE.Color(0xd9d2ea);
  const sunDawn = new THREE.Color(0xfff0dc);
  const hemiSkyDusk = new THREE.Color(0xb6b6d8);
  const hemiSkyDawn = new THREE.Color(0xc4d0ff);
  const hemiGroundDusk = new THREE.Color(0x7a7fa0);
  const hemiGroundDawn = new THREE.Color(0x8e8fb0);
  const fogDusk = new THREE.Color(FROST_COLORS.fogDusk);
  const sunMoon = new THREE.Color(0xa9c2ff);
  const hemiSkyNight = new THREE.Color(0x7d96e0);
  const hemiGroundNight = new THREE.Color(0x4c5488);
  const fogNight = new THREE.Color(0x3a4678);
  const fogDawn = new THREE.Color(FROST_COLORS.fogDawn);

  const syncBloomUniform = (): void => {
    const arr = FROST_UNIFORMS.uBloom.value;
    for (let i = 0; i < arr.length; i++) arr[i] = bloomCurrent[i]!;
  };
  syncBloomUniform();
  FROST_UNIFORMS.uSkyBloom.value = 1;
  FROST_UNIFORMS.uSkyTime.value = 0;
  FROST_UNIFORMS.uClock.value.fill(0);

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
    dawnFill.position.set(snappedFocus.x + 24, 6, snappedFocus.z + 30);
    dawnFill.target.position.copy(snappedFocus);
    dawnFill.target.updateMatrixWorld();
  };

  const bridgePoint = (x: number, z: number, pad: number): { y: number; on: boolean } => {
    for (const b of FROST_BRIDGES) {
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

  const solidColliders = [...FROST_ROCKS, ...FROST_LANDMARK_COLLIDERS];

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
    for (let i = 0; i < FROST_ISLET_DEFS.length; i++) {
      const d = FROST_ISLET_DEFS[i]!;
      const dx = x - d.x;
      const dz = z - d.z;
      const dist = Math.hypot(dx, dz);
      if (dist > d.radius * 1.3 + 1) continue;
      const R = boundaryRadius(i, Math.atan2(dz, dx));
      if (dist <= R - erode) return true;
    }
    for (let i = 0; i < FROST_BRIDGES.length; i++) {
      if (!bridges.isOpen(i)) continue;
      const b = FROST_BRIDGES[i]!;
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
    for (let i = 0; i < FROST_ISLET_DEFS.length; i++) {
      const d = FROST_ISLET_DEFS[i]!;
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
    for (let i = 0; i < FROST_BRIDGES.length; i++) {
      if (!bridges.isOpen(i)) continue;
      const b = FROST_BRIDGES[i]!;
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
    dawnFill.dispose();
    if (root.parent) root.parent.remove(root);
    DEV_HOOKS.delete(api);
  };

  const api: WorldView = {
    stage: 'frost',
    root,
    dispose(): void {
      disposeImpl();
    },
    islets: FROST_ISLETS,
    heightAt(x: number, z: number): number {
      for (let i = 0; i < FROST_ISLET_DEFS.length; i++) {
        if (insideIslet(i, x, z)) return 0;
      }
      const bp = bridgePoint(x, z, 0.15);
      if (bp.on) return bp.y;
      return 0;
    },
    isWalkable(x: number, z: number): boolean {
      let onGround = false;
      for (let i = 0; i < FROST_ISLET_DEFS.length; i++) {
        const d = FROST_ISLET_DEFS[i]!;
        if (Math.abs(x - d.x) > d.radius * 1.35 || Math.abs(z - d.z) > d.radius * 1.35) continue;
        if (insideIslet(i, x, z, 0.04)) {
          onGround = true;
          break;
        }
      }
      if (!onGround) {
        let onBridge = false;
        for (let i = 0; i < FROST_BRIDGES.length; i++) {
          if (!bridges.isOpen(i)) continue;
          const b = FROST_BRIDGES[i]!;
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
      FROST_UNIFORMS.uClock.value.fill(0);
      FROST_UNIFORMS.uSkyBloom.value = 1;
      FROST_UNIFORMS.uSkyTime.value = 0;
      FROST_UNIFORMS.uWindStrength.value = 0;
      FROST_UNIFORMS.uWindDir.value.set(1, 0);
      windCur = 0;
      windTarget = 0;
      windDirX = 1;
      windDirZ = 0;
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
    setWind(dirX: number, dirZ: number, strength: number): void {
      const len = Math.hypot(dirX, dirZ);
      if (len > 1e-5) {
        windDirX = dirX / len;
        windDirZ = dirZ / len;
      }
      windTarget = clamp(strength, 0, 1);
    },
    setNight(amount: number): void {
      night = clamp(amount, 0, 1);
      campFires.visible = night > 0;
    },
    setLights(_lights: readonly WorldLight[]): void {
      // Frostpeak is lit by its own dawn.
    },
    update(dt: number, focus: THREE.Vector3): void {
      if (disposed) return;
      applyStandaloneAtmosphere();
      const d = Math.min(Math.max(dt, 0), 0.1);
      time += d;
      FROST_UNIFORMS.uTime.value = time;
      FROST_UNIFORMS.uFocus.value.copy(focus);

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
      const clockArr = FROST_UNIFORMS.uClock.value;
      for (let i = 0; i < clockArr.length; i++) clockArr[i] = clocks[i]!;

      // wind eases in quickly and fades out over 0.6 s
      if (windCur < windTarget) {
        windCur = Math.min(windTarget, windCur + d * 4.0);
      } else if (windCur > windTarget) {
        windCur = Math.max(windTarget, windCur - (d / 0.6) * Math.max(windTarget, 1));
      }
      FROST_UNIFORMS.uWindStrength.value = windCur;
      if (windCur > 1e-4 || windTarget > 0) FROST_UNIFORMS.uWindDir.value.set(windDirX, windDirZ);

      // sky follows the terrace around the focus
      let focusIslet = 0;
      let best = Infinity;
      for (let i = 0; i < FROST_ISLET_DEFS.length; i++) {
        const def = FROST_ISLET_DEFS[i]!;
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
      FROST_UNIFORMS.uSkyBloom.value = skyBlend;
      if (skyBlend > 0.01) skyClock += d * 0.55 * smoothstep(0.0, 0.7, skyBlend);
      FROST_UNIFORMS.uSkyTime.value = skyClock;

      sun.color.lerpColors(sunDusk, sunDawn, skyBlend);
      sun.intensity = 1.25 + 0.35 * skyBlend;
      hemi.color.lerpColors(hemiSkyDusk, hemiSkyDawn, skyBlend);
      hemi.groundColor.lerpColors(hemiGroundDusk, hemiGroundDawn, skyBlend);
      hemi.intensity = 0.95 + 0.15 * skyBlend;
      dawnFill.intensity = 0.1 + 0.14 * skyBlend;
      fog.color.lerpColors(fogDusk, fogDawn, skyBlend);
      if (night > 0) {
        sun.color.lerp(sunMoon, night * 0.85);
        sun.intensity *= 1 - 0.38 * night;
        hemi.color.lerp(hemiSkyNight, night);
        hemi.groundColor.lerp(hemiGroundNight, night);
        hemi.intensity *= 1 - 0.3 * night;
        dawnFill.intensity *= 1 - 0.7 * night;
        fog.color.lerp(fogNight, night);
      }
      FROST_UNIFORMS.uNight.value = night;
      bgColor.copy(fog.color);

      simAccumulator += d;
      let guard = 0;
      while (simAccumulator >= SURFACE_TICK && guard < 4) {
        simAccumulator -= SURFACE_TICK;
        stepSurfaces();
        guard++;
      }
      if (simAccumulator > SURFACE_TICK) simAccumulator = 0;

      props.update(time, windCur, windDirX, windDirZ);
      bridges.update(d, time);
      barriers.update(d, time);
      updateBackdropPosition(environment, focus);
      updateShadow(focus);
    },
  };

  const dev: FrostWorldDev = {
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
      const clockArr = FROST_UNIFORMS.uClock.value;
      for (let i = 0; i < clockArr.length; i++) clockArr[i] = clocks[i]!;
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
      flowers: number;
      pines: number;
      burningCells: number;
      wetCells: number;
      chargedCells: number;
      bloom: number[];
      clocks: number[];
      wind: number;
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
        flowers: plants.flowerCount,
        pines: plants.pineCount,
        burningCells,
        wetCells,
        chargedCells,
        bloom: bloomCurrent.slice(),
        clocks: clocks.slice(),
        wind: windCur,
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

void FROST_COLORS;
void FROST_ROCKS;
void FROST_LANDMARKS;
