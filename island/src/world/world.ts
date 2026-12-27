import * as THREE from 'three';
import type { BlightView, SurfaceSample, WorldLight, WorldView } from '../core/contracts.ts';
import {
  BRIDGES,
  BRIDGE_WIDTH,
  ISLET_DEFS,
  ISLETS,
  boundaryRadius,
  heightAtIslet,
  insideIslet,
  isGrassAt,
} from './layout.ts';
import { SurfaceField, SURFACE_TICK, createSurfaceField } from './surfaces.ts';
import { BLIGHT_UNIFORMS, PALETTE, WORLD_PUSHERS, WORLD_UNIFORMS, getGradientMap } from './toon.ts';
import { setWorldAtmosphere } from './atmosphere.ts';
export { worldAtmosphere } from './atmosphere.ts';
import { createSky } from './sky.ts';
import { createIsletTerrain } from './terrain.ts';
import { createProps } from './props.ts';
import { createGrass } from './grass.ts';
import { createBridges, BRIDGE_DECK_Y } from './bridge.ts';
import { createBarriers } from './barrier.ts';
import { createFire } from './fire.ts';
import { createLife } from './life.ts';
import { clamp } from './noise.ts';

export interface WorldDev {
  setBridgeProgress(index: number, progress: number, open: boolean): void;
  forceBloom(islet: number, amount: number): void;
  flushSurfaces(): void;
  stats(): {
    flames: number;
    grassBlades: number;
    burningCells: number;
    wetCells: number;
    chargedCells: number;
    bloom: number[];
  };
}

const DEV_HOOKS = new WeakMap<WorldView, WorldDev>();
const EMPTY_PUSHERS: readonly { x: number; z: number; r: number }[] = [];

export function getWorldDev(world: WorldView): WorldDev | undefined {
  return DEV_HOOKS.get(world);
}

function resetWorldState(): void {
  WORLD_UNIFORMS.uTime.value = 0;
  WORLD_UNIFORMS.uCenter.value = ISLET_DEFS.map((d) => new THREE.Vector2(d.x, d.z));
  WORLD_UNIFORMS.uIsletRadius.value = ISLET_DEFS.map((d) => d.radius);
  WORLD_UNIFORMS.uBloom.value = ISLET_DEFS.map((_, i) => (i === 0 ? 1 : 0));
  WORLD_UNIFORMS.uSunDir.value = new THREE.Vector3(-0.52, 0.55, -0.65).normalize();
  WORLD_UNIFORMS.uFocus.value = new THREE.Vector3(0, 0, 0);
  WORLD_UNIFORMS.uNight.value = 0;
  BLIGHT_UNIFORMS.uBlightIslet.value = -1;
  BLIGHT_UNIFORMS.uBlightRect.value.w = 0;
  WORLD_PUSHERS.array = Array.from({ length: 12 }, () => new THREE.Vector4(0, 0, 0, 0));
  WORLD_PUSHERS.countUniform.value = 0;
}

function disposeResources(root: THREE.Object3D, sun: THREE.DirectionalLight): void {
  const sharedGradient = getGradientMap();
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  const textures = new Set<THREE.Texture>();

  root.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (mesh.geometry) geometries.add(mesh.geometry);
    if (mesh.material) {
      if (Array.isArray(mesh.material)) {
        for (const material of mesh.material) materials.add(material);
      } else {
        materials.add(mesh.material);
      }
    }
    if ((object as THREE.InstancedMesh).isInstancedMesh) {
      (object as THREE.InstancedMesh).dispose();
    }
  });

  for (const material of materials) {
    for (const value of Object.values(material)) {
      if (value && (value as THREE.Texture).isTexture) textures.add(value as THREE.Texture);
    }
    const uniforms = (material as THREE.ShaderMaterial).uniforms;
    if (uniforms) {
      for (const uniform of Object.values(uniforms)) {
        const value = uniform?.value;
        if (value && (value as THREE.Texture).isTexture) textures.add(value as THREE.Texture);
      }
    }
  }

  for (const texture of textures) {
    if (texture !== sharedGradient) texture.dispose();
  }
  for (const geometry of geometries) geometry.dispose();
  for (const material of materials) material.dispose();

  if (sun.shadow.map) {
    sun.shadow.dispose();
    sun.shadow.map = null;
    sun.shadow.mapPass = null;
  }
  sun.dispose();
}

export function createWorld(quality: 'high' | 'low'): WorldView {
  resetWorldState();
  const root = new THREE.Group();
  root.name = 'world';

  // --- lights ---
  const sunDir = WORLD_UNIFORMS.uSunDir.value;
  const sun = new THREE.DirectionalLight(PALETTE.sun, 2.15);
  sun.castShadow = true;
  const shadowSize = quality === 'high' ? 2048 : 1024;
  sun.shadow.mapSize.set(shadowSize, shadowSize);
  sun.shadow.camera.near = 2;
  sun.shadow.camera.far = 130;
  const shadowHalf = quality === 'high' ? 27 : 24;
  sun.shadow.camera.left = -shadowHalf;
  sun.shadow.camera.right = shadowHalf;
  sun.shadow.camera.top = shadowHalf;
  sun.shadow.camera.bottom = -shadowHalf;
  sun.shadow.bias = -0.00025;
  sun.shadow.normalBias = 0.16;
  sun.shadow.radius = 3.0;
  root.add(sun);
  root.add(sun.target);
  const hemi = new THREE.HemisphereLight(PALETTE.skyFill, PALETTE.bounce, 1.5);
  root.add(hemi);

  // shadow snapping basis
  const sunRight = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), sunDir).normalize();
  const sunUp = new THREE.Vector3().crossVectors(sunDir, sunRight).normalize();
  const texelWorld = (shadowHalf * 2) / shadowSize;
  const snappedFocus = new THREE.Vector3();

  const fog = new THREE.Fog(PALETTE.horizon, 58, 205);
  const bgColor = new THREE.Color(PALETTE.horizon);

  // --- surfaces ---
  let steamHandler: ((x: number, z: number) => void) | null = null;
  const fields: SurfaceField[] = [];
  for (const def of ISLET_DEFS) {
    const field = createSurfaceField({
      centerX: def.x,
      centerZ: def.z,
      radius: def.radius,
      cellSize: 0.5,
      isGround: (x, z) => insideIslet(def.index, x, z, 0.08),
      isGrass: (x, z) => isGrassAt(def.index, x, z),
    });
    field.onSteam = (x, z) => {
      if (steamHandler) steamHandler(x, z);
    };
    fields.push(field);
  }

  // --- props ---
  const props = createProps(ISLET_DEFS, quality);
  root.add(props.root);

  // --- terrain (uses prop footprint for contact rings) ---
  const terrain = ISLET_DEFS.map((def, i) => {
    const t = createIsletTerrain(def, fields[i]!, quality, props.collidersByIslet[i] ?? []);
    root.add(t.ground, t.lip, t.rock, t.vines);
    if (t.waterfall) root.add(t.waterfall);
    return t;
  });
  const surfaceTextures = terrain.map((t) => t.surfaceTexture);
  const surfaceDatas = terrain.map((t) => t.surfaceData);

  // --- grass ---
  const grass = createGrass(ISLET_DEFS, fields, surfaceTextures, props.colliders, quality);
  root.add(grass.root);

  // --- sky, bridges, barriers, fire ---
  const sky = createSky(quality);
  root.add(sky.root);
  const bridges = createBridges(BRIDGES);
  root.add(bridges.root);
  const barriers = createBarriers(ISLET_DEFS);
  root.add(barriers.root);
  const fire = createFire(ISLET_DEFS, fields, quality);
  root.add(fire.mesh);
  const life = createLife(quality);
  root.add(life.root);

  // --- bloom state ---
  const bloomCurrent: number[] = ISLET_DEFS.map((_, i) => (i === 0 ? 1 : 0));
  const bloomTarget: number[] = ISLET_DEFS.map((_, i) => (i === 0 ? 1 : 0));

  // --- blight on the move, and the night ---
  let blightTex: THREE.DataTexture | null = null;
  let blightShown = false;
  let nightTarget = 0;
  let night = 0;
  const day = {
    sun: sun.color.clone(),
    hemi: hemi.color.clone(),
    ground: hemi.groundColor.clone(),
    fog: fog.color.clone(),
  };
  const dark = {
    sun: new THREE.Color(0xbfd0ff),
    hemi: new THREE.Color(0x8ba0ff),
    ground: new THREE.Color(0x6a78c8),
    fog: new THREE.Color(0x232a63),
  };

  const showNight = (amount: number): void => {
    night = amount;
    WORLD_UNIFORMS.uNight.value = amount;
    sun.color.lerpColors(day.sun, dark.sun, amount);
    sun.intensity = 2.15 - 0.75 * amount;
    hemi.color.lerpColors(day.hemi, dark.hemi, amount);
    hemi.groundColor.lerpColors(day.ground, dark.ground, amount);
    hemi.intensity = 1.5 - 0.5 * amount;
    fog.color.lerpColors(day.fog, dark.fog, amount);
    bgColor.copy(fog.color);
  };

  const fadeBlight = (d: number): void => {
    const rect = BLIGHT_UNIFORMS.uBlightRect.value;
    rect.w = blightShown ? 1 : Math.max(0, rect.w - d * 1.4);
    if (rect.w === 0) BLIGHT_UNIFORMS.uBlightIslet.value = -1;
  };

  let time = 0;
  let simAccumulator = 0;
  const wasActive = fields.map(() => false);
  let standaloneScene: THREE.Scene | null = null;
  let disposed = false;

  const syncBloomUniform = (): void => {
    const arr = WORLD_UNIFORMS.uBloom.value;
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
    sun.position.copy(snappedFocus).addScaledVector(sunDir, 55);
    sun.target.position.copy(snappedFocus);
    sun.target.updateMatrixWorld();
  };

  const bridgePoint = (x: number, z: number, pad: number): { y: number; on: boolean } => {
    for (const b of BRIDGES) {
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
    for (let i = 0; i < ISLET_DEFS.length; i++) {
      const d = ISLET_DEFS[i]!;
      const dx = x - d.x;
      const dz = z - d.z;
      const dist = Math.hypot(dx, dz);
      if (dist > d.radius * 1.28 + 1) continue;
      const R = boundaryRadius(i, Math.atan2(dz, dx));
      if (dist <= R - erode) return true;
    }
    for (let i = 0; i < BRIDGES.length; i++) {
      if (!bridges.isOpen(i)) continue;
      const b = BRIDGES[i]!;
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
    for (let i = 0; i < ISLET_DEFS.length; i++) {
      const d = ISLET_DEFS[i]!;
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
    for (let i = 0; i < BRIDGES.length; i++) {
      if (!bridges.isOpen(i)) continue;
      const b = BRIDGES[i]!;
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
    bridges.dispose();
    for (const field of fields) field.onSteam = null;
    if (standaloneScene) {
      if (standaloneScene.fog === fog) standaloneScene.fog = null;
      if (standaloneScene.background === bgColor) standaloneScene.background = null;
      standaloneScene = null;
    }
    blightTex?.dispose();
    disposeResources(root, sun);
    root.removeFromParent();
    DEV_HOOKS.delete(api);
  };

  const api: WorldView = {
    stage: 'meadow',
    root,
    dispose: disposeImpl,
    setLights(_lights: readonly WorldLight[]): void {},
    islets: ISLETS,
    heightAt(x: number, z: number): number {
      for (let i = 0; i < ISLET_DEFS.length; i++) {
        if (insideIslet(i, x, z)) return heightAtIslet(i, x, z);
      }
      const bp = bridgePoint(x, z, 0.15);
      if (bp.on) return bp.y;
      return 0;
    },
    isWalkable(x: number, z: number): boolean {
      let onGround = false;
      for (let i = 0; i < ISLET_DEFS.length; i++) {
        const d = ISLET_DEFS[i]!;
        if (Math.abs(x - d.x) > d.radius * 1.35 || Math.abs(z - d.z) > d.radius * 1.35) continue;
        if (insideIslet(i, x, z, 0.04)) {
          onGround = true;
          break;
        }
      }
      if (!onGround) {
        let onBridge = false;
        for (let i = 0; i < BRIDGES.length; i++) {
          if (!bridges.isOpen(i)) continue;
          const b = BRIDGES[i]!;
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
      blightShown = false;
      fadeBlight(1);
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
      grass.setPushers(EMPTY_PUSHERS);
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
      grass.setPushers(list);
    },
    setIsletBloom(islet: number, amount: number): void {
      if (islet < 0 || islet >= bloomTarget.length) return;
      bloomTarget[islet] = clamp(amount, 0, 1);
    },
    setBlight(field: BlightView | null): void {
      blightShown = field !== null;
      if (!field) return;
      const size = Math.sqrt(field.data.length);
      if (!blightTex) {
        blightTex = new THREE.DataTexture(new Uint8Array(field.data.length), size, size, THREE.RedFormat);
        blightTex.minFilter = THREE.LinearFilter;
        blightTex.magFilter = THREE.LinearFilter;
        BLIGHT_UNIFORMS.uBlightMap.value = blightTex;
      }
      (blightTex.image.data as Uint8Array).set(field.data);
      blightTex.needsUpdate = true;
      BLIGHT_UNIFORMS.uBlightRect.value.set(field.x, field.z, 1 / field.span, 1);
      BLIGHT_UNIFORMS.uBlightIslet.value = ISLET_DEFS.findIndex((d) => Math.hypot(d.x - field.x, d.z - field.z) < 1);
    },
    setNight(amount: number): void {
      nightTarget = clamp(amount, 0, 1);
    },
    update(dt: number, focus: THREE.Vector3): void {
      if (disposed) return;
      applyStandaloneAtmosphere();
      const d = Math.min(Math.max(dt, 0), 0.1);
      time += d;
      WORLD_UNIFORMS.uTime.value = time;
      WORLD_UNIFORMS.uFocus.value.copy(focus);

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
      fadeBlight(d);
      if (night !== nightTarget) {
        const left = nightTarget - night;
        showNight(night + Math.sign(left) * Math.min(Math.abs(left), d * 1.2));
      }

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
      props.update(time);
      sky.update(d, time, focus);
      updateShadow(focus);
    },
  };

  const dev: WorldDev = {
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
      grassBlades: number;
      burningCells: number;
      wetCells: number;
      chargedCells: number;
      bloom: number[];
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
        grassBlades: grass.bladeCount,
        burningCells,
        wetCells,
        chargedCells,
        bloom: bloomCurrent.slice(),
      };
    },
  };
  DEV_HOOKS.set(api, dev);
  setWorldAtmosphere(api, { fog, background: bgColor });

  // ensure initial uniforms and textures start clean
  syncBloomUniform();
  for (let i = 0; i < fields.length; i++) packField(i, true);
  updateShadow(new THREE.Vector3(0, 0, 0));

  return api;
}
