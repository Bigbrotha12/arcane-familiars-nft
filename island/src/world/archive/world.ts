import * as THREE from 'three';
import type { SurfaceSample, WorldLight, WorldView } from '../../core/contracts.ts';
import { setWorldAtmosphere } from '../atmosphere.ts';
import { createFrostFire } from '../frost/fire.ts';
import { clamp, smoothstep } from '../noise.ts';
import type { SurfaceField } from '../surfaces.ts';
import { SURFACE_TICK, createSurfaceField } from '../surfaces.ts';
import { Sculpt } from '../forest/sculpt.ts';
import { createArchiveBarriers } from './barrier.ts';
import { Books } from './books.ts';
import { createArchiveBridges } from './bridge.ts';
import { createArchiveFloor } from './floor.ts';
import type { ArchiveFloorView } from './floor.ts';
import { addFurniture } from './furnish.ts';
import type { Furniture, Glow } from './furnish.ts';
import { addLandmarks, createBoats, createOrrery, createWindow } from './landmarks.ts';
import { ARCHIVE_BRIDGES, ARCHIVE_ISLET_DEFS, ARCHIVE_ISLETS, insideIslet } from './layout.ts';
import type { ArchiveIsletDef } from './layout.ts';
import { createPropMaterial } from './paint.ts';
import { createSea } from './sea.ts';
import { TIDE_DEPTH, createTides } from './tide.ts';
import { ARCHIVE_COLORS, ARCHIVE_UNIFORMS, SUN_DIR } from './uniforms.ts';
import { createWalk } from './walk.ts';

const TIDE_SPEED = 1 / 1.5;

export interface ArchiveWorldView extends WorldView {
  /** Water over a hall's floor: 0 = dry, 1 = ankle-deep. It takes a second and a half to come in. */
  setTide(islet: number, level: number): void;
  /** The sun reaches the bottom of the sea. Eased by the world itself. */
  setDawn(amount: number): void;
}

export interface ArchiveWorldDev {
  setBridgeProgress(index: number, progress: number, open: boolean): void;
  forceBloom(islet: number, amount: number): void;
  forceTide(islet: number, level: number): void;
  forceDawn(amount: number): void;
  flushSurfaces(): void;
  stats(): {
    flames: number;
    books: number;
    burningCells: number;
    wetCells: number;
    chargedCells: number;
    bloom: number[];
    clocks: number[];
    tide: number[];
    dawn: number;
  };
}

const DEV_HOOKS = new WeakMap<WorldView, ArchiveWorldDev>();
const EMPTY_PUSHERS: readonly { x: number; z: number; r: number }[] = [];

export function getArchiveWorldDev(world: WorldView): ArchiveWorldDev | undefined {
  return DEV_HOOKS.get(world);
}

/** The lamps that light the floor of a hall. */
function lampsNear(def: ArchiveIsletDef, glows: readonly Glow[]): THREE.Vector4[] {
  const out: THREE.Vector4[] = [];
  for (const g of glows) {
    if (!g.floor || Math.hypot(g.x - def.x, g.z - def.z) > def.radius * 1.2) continue;
    out.push(new THREE.Vector4(g.x, g.z, 2.4 + g.r * 0.9, g.strength * 1.1));
  }
  return out.slice(0, 14);
}

function setPushers(list: readonly { x: number; z: number; r: number }[]): void {
  const n = Math.min(12, list.length);
  for (let k = 0; k < n; k++) {
    const p = list[k]!;
    ARCHIVE_UNIFORMS.uPushers.value[k]!.set(p.x, p.z, Math.max(0.15, p.r), 1);
  }
  ARCHIVE_UNIFORMS.uPusherCount.value = n;
}

export function createArchiveWorld(quality: 'high' | 'low'): ArchiveWorldView {
  const root = new THREE.Group();
  root.name = 'archive_world';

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

  const sunRight = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), SUN_DIR).normalize();
  const sunUp = new THREE.Vector3().crossVectors(SUN_DIR, sunRight).normalize();
  const texelWorld = (shadowHalf * 2) / shadowSize;
  const snappedFocus = new THREE.Vector3();

  const fog = new THREE.Fog(ARCHIVE_COLORS.fogHealed, 44, 150);
  const bgColor = new THREE.Color(ARCHIVE_COLORS.fogHealed);

  // --- surfaces ---
  let steamHandler: ((x: number, z: number) => void) | null = null;
  const fields: SurfaceField[] = [];
  for (const def of ARCHIVE_ISLET_DEFS) {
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

  // --- halls, furniture, sea ---
  const furniture: Furniture = {
    sculpts: ARCHIVE_ISLET_DEFS.map(() => new Sculpt()),
    walls: ARCHIVE_ISLET_DEFS.map(() => new Sculpt()),
    books: ARCHIVE_ISLET_DEFS.map((d) => new Books(1200 + d.index)),
    glows: [],
  };
  addLandmarks(furniture);
  addFurniture(furniture, quality);
  const terrain: ArchiveFloorView[] = [];
  for (const def of ARCHIVE_ISLET_DEFS) {
    const t = createArchiveFloor(def, fields[def.index]!, quality, lampsNear(def, furniture.glows));
    const material = createPropMaterial({ islet: def.index, fadeNearFocus: true });
    const add = (sc: Sculpt, name: string, shadow: boolean): void => {
      const mesh = new THREE.Mesh(sc.geometry(), material);
      mesh.name = `${name}_${def.index}`;
      mesh.userData.fadeNearFocus = true;
      mesh.castShadow = shadow;
      mesh.receiveShadow = true;
      root.add(mesh);
    };
    add(furniture.sculpts[def.index]!, 'archive_props', true);
    add(furniture.walls[def.index]!, 'archive_walls', false);
    root.add(t.ground, t.rim, furniture.books[def.index]!.build(def.index, `archive_books_${def.index}`));
    terrain.push(t);
  }
  const orrery = createOrrery();
  const boats = createBoats();
  const tides = createTides(quality);
  root.add(orrery.root, boats, createWindow(), tides.root, createSea(quality, furniture.glows));

  const fire = createFrostFire(fields, quality);
  const flames = fire.mesh.material as THREE.ShaderMaterial;
  flames.uniforms.uTime = ARCHIVE_UNIFORMS.uTime;
  flames.customProgramCacheKey = () => 'archive_flames';
  fire.mesh.name = 'archive_flames';
  root.add(fire.mesh);
  const bridges = createArchiveBridges(ARCHIVE_BRIDGES);
  root.add(bridges.root);
  const barriers = createArchiveBarriers(ARCHIVE_ISLET_DEFS);
  root.add(barriers.root);

  // --- time / bloom state ---
  const bloomCurrent: number[] = ARCHIVE_ISLET_DEFS.map((_, i) => (i === 0 ? 1 : 0));
  const bloomTarget: number[] = ARCHIVE_ISLET_DEFS.map((_, i) => (i === 0 ? 1 : 0));
  const clocks: number[] = ARCHIVE_ISLET_DEFS.map(() => 0);

  let time = 0;
  let skyClock = 0;
  let skyBlend = 1;
  let dawn = 0;
  let dawnTarget = 0;
  let night = 0;
  const tide: number[] = ARCHIVE_ISLET_DEFS.map(() => 0);
  const tideTarget: number[] = ARCHIVE_ISLET_DEFS.map(() => 0);
  let simAccumulator = 0;
  const wasActive = fields.map(() => false);
  let standaloneScene: THREE.Scene | null = null;
  let disposed = false;

  const lightSick = new THREE.Color(0xe6f2fa);
  const lightHealed = new THREE.Color(0xfffaf0);
  const skySick = new THREE.Color(0xe4eef6);
  const skyHealed = new THREE.Color(0xeefcfa);
  const fogSick = new THREE.Color(ARCHIVE_COLORS.fogSick);
  const fogHealed = new THREE.Color(ARCHIVE_COLORS.fogHealed);
  const fogDawn = new THREE.Color(ARCHIVE_COLORS.fogDawn);
  const lightDawn = new THREE.Color(0xffecce);
  const lightNight = new THREE.Color(0x9cb4f4);
  const skyNight = new THREE.Color(0x6e8cd2);
  const groundNight = new THREE.Color(0x4a3a70);
  const groundDay = hemi.groundColor.clone();
  const fogNight = new THREE.Color(0x1d2b4c);

  const syncBloomUniform = (): void => {
    const arr = ARCHIVE_UNIFORMS.uBloom.value;
    for (let i = 0; i < arr.length; i++) arr[i] = bloomCurrent[i]!;
  };
  syncBloomUniform();
  ARCHIVE_UNIFORMS.uSkyBloom.value = 1;
  ARCHIVE_UNIFORMS.uSkyTime.value = 0;
  ARCHIVE_UNIFORMS.uClock.value.fill(0);
  ARCHIVE_UNIFORMS.uDawn.value = 0;
  ARCHIVE_UNIFORMS.uTide.value.fill(0);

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
    sun.position.copy(snappedFocus).addScaledVector(SUN_DIR, 58);
    sun.target.position.copy(snappedFocus);
    sun.target.updateMatrixWorld();
  };

  const walk = createWalk(bridges.isOpen);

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

  const api: ArchiveWorldView = {
    stage: 'archive',
    root,
    dispose(): void {
      disposeImpl();
    },
    islets: ARCHIVE_ISLETS,
    heightAt: walk.heightAt,
    isWalkable: walk.isWalkable,
    resolveMove(_from: THREE.Vector3, to: THREE.Vector3, radius: number): THREE.Vector3 {
      return walk.resolveMove(to, radius);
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
      ARCHIVE_UNIFORMS.uClock.value.fill(0);
      ARCHIVE_UNIFORMS.uSkyBloom.value = 1;
      ARCHIVE_UNIFORMS.uSkyTime.value = 0;
      ARCHIVE_UNIFORMS.uDawn.value = 0;
      ARCHIVE_UNIFORMS.uTide.value.fill(0);
      dawn = 0;
      dawnTarget = 0;
      tide.fill(0);
      tideTarget.fill(0);
      for (let i = 0; i < tide.length; i++) tides.show(i, 0);
      skyClock = 0;
      skyBlend = 1;
      time = 0;
      simAccumulator = 0;
      fire.reset();
      bridges.reset();
      barriers.reset();
      setPushers(EMPTY_PUSHERS);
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
      setPushers(list);
    },
    setIsletBloom(islet: number, amount: number): void {
      if (islet < 0 || islet >= bloomTarget.length) return;
      bloomTarget[islet] = clamp(amount, 0, 1);
    },
    setTide(islet: number, level: number): void {
      if (islet < 0 || islet >= tideTarget.length) return;
      tideTarget[islet] = clamp(level, 0, 1);
    },
    setDawn(amount: number): void {
      dawnTarget = clamp(amount, 0, 1);
    },
    setNight(amount: number): void {
      night = clamp(amount, 0, 1);
    },
    setLights(_lights: readonly WorldLight[]): void {
      // The archive has its own light.
    },
    update(dt: number, focus: THREE.Vector3): void {
      if (disposed) return;
      applyStandaloneAtmosphere();
      const d = Math.min(Math.max(dt, 0), 0.1);
      time += d;
      ARCHIVE_UNIFORMS.uTime.value = time;
      ARCHIVE_UNIFORMS.uFocus.value.copy(focus);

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
      const clockArr = ARCHIVE_UNIFORMS.uClock.value;
      for (let i = 0; i < clockArr.length; i++) clockArr[i] = clocks[i]!;

      dawn += clamp(dawnTarget - dawn, -d * 0.3, d * 0.3);
      ARCHIVE_UNIFORMS.uDawn.value = smoothstep(0, 1, dawn);
      for (let i = 0; i < tide.length; i++) {
        tide[i] = tide[i]! + clamp(tideTarget[i]! - tide[i]!, -d * TIDE_SPEED, d * TIDE_SPEED);
        ARCHIVE_UNIFORMS.uTide.value[i] = tide[i]!;
        tides.show(i, tide[i]!);
      }
      for (let k = 0; k < boats.children.length; k++) {
        const boat = boats.children[k]!;
        boat.position.y = tide[2]! * (TIDE_DEPTH - 0.09 + 0.03 * Math.sin(time * 1.7 + k * 2));
        boat.rotation.z = tide[2]! * 0.09 * Math.sin(time * 1.3 + k);
      }
      orrery.update();

      // sky follows the hall around the focus
      let focusIslet = 0;
      let best = Infinity;
      for (let i = 0; i < ARCHIVE_ISLET_DEFS.length; i++) {
        const def = ARCHIVE_ISLET_DEFS[i]!;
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
      ARCHIVE_UNIFORMS.uSkyBloom.value = skyBlend;
      if (skyBlend > 0.01) skyClock += d * 0.55 * smoothstep(0.0, 0.7, skyBlend);
      ARCHIVE_UNIFORMS.uSkyTime.value = skyClock;

      sun.color.lerpColors(lightSick, lightHealed, skyBlend);
      hemi.color.lerpColors(skySick, skyHealed, skyBlend);
      sun.color.lerp(lightDawn, ARCHIVE_UNIFORMS.uDawn.value);
      fog.color.lerpColors(fogSick, fogHealed, skyBlend).lerp(fogDawn, ARCHIVE_UNIFORMS.uDawn.value * 0.8);
      // The morning after the last line ends the night.
      const dark = night * (1 - 0.7 * ARCHIVE_UNIFORMS.uDawn.value);
      ARCHIVE_UNIFORMS.uNight.value = dark;
      sun.color.lerp(lightNight, dark);
      sun.intensity = 1.7 * (1 - 0.58 * dark);
      hemi.color.lerp(skyNight, dark);
      hemi.groundColor.lerpColors(groundDay, groundNight, dark);
      hemi.intensity = 1.45 * (1 - 0.34 * dark);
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
      updateShadow(focus);
    },
  };

  const dev: ArchiveWorldDev = {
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
      const clockArr = ARCHIVE_UNIFORMS.uClock.value;
      for (let i = 0; i < clockArr.length; i++) clockArr[i] = clocks[i]!;
    },
    forceTide(islet: number, level: number): void {
      tide[islet] = tideTarget[islet] = clamp(level, 0, 1);
      ARCHIVE_UNIFORMS.uTide.value[islet] = tide[islet]!;
      tides.show(islet, tide[islet]!);
    },
    forceDawn(amount: number): void {
      dawn = dawnTarget = clamp(amount, 0, 1);
      ARCHIVE_UNIFORMS.uDawn.value = dawn;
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
        books: furniture.books.reduce((n, b) => n + b.count, 0),
        burningCells,
        wetCells,
        chargedCells,
        bloom: bloomCurrent.slice(),
        clocks: clocks.slice(),
        tide: tide.slice(),
        dawn,
      };
    },
  };
  DEV_HOOKS.set(api, dev);
  setWorldAtmosphere(api, { fog, background: bgColor });

  syncBloomUniform();
  for (let i = 0; i < fields.length; i++) packField(i, true);
  updateShadow(new THREE.Vector3(0, 0, 0));

  return api;
}
