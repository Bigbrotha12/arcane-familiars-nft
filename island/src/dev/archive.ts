import * as THREE from 'three';
import type { WorldLight, WorldView } from '../core/contracts.ts';
import { createArchiveWorld, getArchiveWorldDev } from '../world/archive/world.ts';
import type { ArchiveWorldView } from '../world/archive/world.ts';
import {
  BRIDGE_WIDTH,
  ARCHIVE_BRIDGES,
  ARCHIVE_CURIO,
  ARCHIVE_DOOR,
  ARCHIVE_ECHO,
  ARCHIVE_ISLET_DEFS,
  ARCHIVE_LANDMARKS,
  ARCHIVE_PATHS,
  ARCHIVE_PLATES,
  ARCHIVE_ROCKS,
  ARCHIVE_LECTERNS,
} from '../world/archive/layout.ts';

const params = new URLSearchParams(location.search);
const quality: 'high' | 'low' = params.get('quality') === 'low' ? 'low' : 'high';
const isletIndex = Math.max(0, Math.min(ARCHIVE_ISLET_DEFS.length - 1, Number(params.get('islet') ?? 0) || 0));

const canvas = document.getElementById('c') as HTMLCanvasElement;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.NoToneMapping;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(34, window.innerWidth / window.innerHeight, 0.1, 900);

const world = createArchiveWorld(quality);
scene.add(world.root);
const devHooks = getArchiveWorldDev(world)!;

const hud = document.getElementById('hud');
if (hud && params.get('hud') === '1') (hud as HTMLElement).style.display = 'block';

const gameFocus = new THREE.Vector3();
function gameFocusPoint(def = ARCHIVE_ISLET_DEFS[isletIndex]!): THREE.Vector3 {
  const shift = Math.min(6.4, Math.max(0, def.radius - 12) + 2.3);
  return new THREE.Vector3(def.x, 0, def.z - shift);
}
const camZoom = isletIndex === 4 ? 1.35 : 1;
function placeGameCamera(): void {
  camera.position.set(gameFocus.x, gameFocus.y + 18.5 * camZoom, gameFocus.z + 15.5 * camZoom);
  camera.lookAt(gameFocus);
}
function setGameFocus(def = ARCHIVE_ISLET_DEFS[isletIndex]!): void {
  const f = gameFocusPoint(def);
  gameFocus.set(f.x, f.y, f.z);
  camera.fov = 34;
  placeGameCamera();
  camera.updateProjectionMatrix();
}
setGameFocus();

let freeCam = false;
const freePos = new THREE.Vector3();
const freeTarget = new THREE.Vector3();
const shadowFocus = new THREE.Vector3();

type VecLike = [number, number, number] | { x: number; y: number; z: number };
function toVec(v: VecLike, out: THREE.Vector3): THREE.Vector3 {
  if (Array.isArray(v)) out.set(v[0], v[1], v[2]);
  else out.set(v.x, v.y, v.z);
  return out;
}

function setFreeCamera(pos?: VecLike | null, target?: VecLike | null, fov?: number): void {
  if (!pos) {
    freeCam = false;
    setGameFocus();
    return;
  }
  freeCam = true;
  toVec(pos, freePos);
  if (target) toVec(target, freeTarget);
  else freeTarget.copy(gameFocus);
  camera.fov = fov ?? 34;
  camera.position.copy(freePos);
  camera.lookAt(freeTarget);
  camera.updateProjectionMatrix();
}

function setFocus(x: number, z: number): void {
  gameFocus.set(x, 0, z);
  if (!freeCam) placeGameCamera();
}

// --- debug overlay for rocks, lecterns, plates, door, curios, echo and paths ---
const debugGroup = new THREE.Group();
debugGroup.name = 'archive_debug_overlay';
debugGroup.visible = params.get('debug') === '1';
scene.add(debugGroup);

function addLineLoop(points: [number, number, number][], color: number, y: number): void {
  const pts = points.map(([x, , z]) => new THREE.Vector3(x, y, z));
  const geo = new THREE.BufferGeometry().setFromPoints(pts);
  const mat = new THREE.LineBasicMaterial({ color, depthTest: false, transparent: true, opacity: 0.95 });
  const line = new THREE.LineLoop(geo, mat);
  line.renderOrder = 20;
  debugGroup.add(line);
}
function addLineSegment(ax: number, az: number, bx: number, bz: number, color: number, y: number): void {
  const geo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(ax, y, az), new THREE.Vector3(bx, y, bz)]);
  const mat = new THREE.LineBasicMaterial({ color, depthTest: false, transparent: true, opacity: 0.95 });
  const line = new THREE.Line(geo, mat);
  line.renderOrder = 20;
  debugGroup.add(line);
}
function buildDebugOverlay(): void {
  const y = 0.22;
  const ring = (x: number, z: number, r: number, color: number, steps = 32): void => {
    const pts: [number, number, number][] = [];
    for (let k = 0; k < steps; k++) {
      const a = (k / steps) * Math.PI * 2;
      pts.push([x + Math.cos(a) * r, 0, z + Math.sin(a) * r]);
    }
    addLineLoop(pts, color, y);
  };
  for (const r of ARCHIVE_ROCKS) {
    ring(r.x, r.z, r.r, 0xff7a45);
  }
  for (const s of ARCHIVE_LECTERNS) {
    ring(s.x, s.z, 0.6, 0x5a4ad0, 28);
    ring(s.x, s.z, 3.1, 0xc8d4ff, 28);
  }
  for (const p of ARCHIVE_PLATES) ring(p.x, p.z, 1, 0xffd166, 24);
  const wx = Math.cos(ARCHIVE_DOOR.dir) * ARCHIVE_DOOR.w * 0.5;
  const wz = Math.sin(ARCHIVE_DOOR.dir) * ARCHIVE_DOOR.w * 0.5;
  const px = -Math.sin(ARCHIVE_DOOR.dir) * ARCHIVE_DOOR.w * 0.5;
  const pz = Math.cos(ARCHIVE_DOOR.dir) * ARCHIVE_DOOR.w * 0.5;
  addLineSegment(
    ARCHIVE_DOOR.x + px,
    ARCHIVE_DOOR.z + pz,
    ARCHIVE_DOOR.x - px,
    ARCHIVE_DOOR.z - pz,
    0x7fe6ff,
    y + 0.04
  );
  addLineSegment(ARCHIVE_DOOR.x, ARCHIVE_DOOR.z, ARCHIVE_DOOR.x + wx, ARCHIVE_DOOR.z + wz, 0x7fe6ff, y + 0.05);
  for (const c of ARCHIVE_CURIO) ring(c.x, c.z, 1.0, 0x9dff8a, 20);
  ring(ARCHIVE_ECHO.x, ARCHIVE_ECHO.z, 1.0, 0xd67cff, 20);
  for (let i = 0; i < ARCHIVE_ISLET_DEFS.length; i++) {
    for (const seg of ARCHIVE_PATHS[i] ?? []) addLineSegment(seg.ax, seg.az, seg.bx, seg.bz, 0xfff2b0, y + 0.02);
  }
  for (const b of ARCHIVE_BRIDGES) {
    for (const side of [-1, 1]) {
      addLineSegment(
        b.startX + b.nx * side * BRIDGE_WIDTH * 0.5,
        b.startZ + b.nz * side * BRIDGE_WIDTH * 0.5,
        b.endX + b.nx * side * BRIDGE_WIDTH * 0.5,
        b.endZ + b.nz * side * BRIDGE_WIDTH * 0.5,
        0x7fe6ff,
        y + 0.015
      );
    }
  }
  for (const l of Object.values(ARCHIVE_LANDMARKS)) ring(l.x, l.z, 1.8, 0xffc46a, 20);
}
buildDebugOverlay();

/** Boxes in the colours of what must stand out: serpent, golem, crane, ink and a warning. */
function buildStandInMarkers(): THREE.Group {
  const group = new THREE.Group();
  const f = gameFocusPoint();
  const box = (color: number, dx: number, dz: number, w: number, h: number): void => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, w * 1.3), new THREE.MeshLambertMaterial({ color }));
    m.position.set(f.x + dx, h / 2, f.z + dz);
    m.castShadow = true;
    group.add(m);
  };
  box(0x2f7f80, -4.6, 1.4, 0.7, 0.9);
  box(0xf2e8cf, -1.9, 2.4, 0.7, 0.9);
  box(0xc9824a, 0.9, 1.6, 0.8, 1.0);
  const disc = (color: number, opacity: number, dx: number, dz: number, r: number): void => {
    const m = new THREE.Mesh(
      new THREE.CircleGeometry(r, 48).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false })
    );
    m.position.set(f.x + dx, 0.04, f.z + dz);
    m.renderOrder = 60;
    group.add(m);
  };
  disc(0x22384a, 0.85, 4.6, 2.2, 2.1);
  disc(0xff2f6a, 0.5, -3.2, 5.2, 1.9);
  return group;
}

if (params.get('markers') === '1') scene.add(buildStandInMarkers());

function toggleDebug(force?: boolean): boolean {
  debugGroup.visible = force ?? !debugGroup.visible;
  return debugGroup.visible;
}

if (params.get('bloom') !== null) {
  const b = Number(params.get('bloom'));
  devHooks.forceBloom(isletIndex, Number.isFinite(b) ? b : 1);
}
if (params.get('barrier') === '1') world.setBarrier(isletIndex);
const openParam = params.get('bridges') ?? params.get('open');
if (openParam !== null) {
  if (openParam === 'all' || openParam === '1') {
    for (let i = 0; i < ARCHIVE_BRIDGES.length; i++) devHooks.setBridgeProgress(i, 1, true);
  } else {
    for (const part of openParam.split(',')) {
      const bi = Number(part);
      if (Number.isFinite(bi)) devHooks.setBridgeProgress(bi, 1, true);
    }
  }
}
if (params.get('bridge') !== null) {
  const bi = Number(params.get('bridge'));
  if (Number.isFinite(bi)) devHooks.setBridgeProgress(bi, 1, true);
}
if (params.get('tide') !== null) devHooks.forceTide(isletIndex, Number(params.get('tide')) || 0);
if (params.get('dawn') !== null) devHooks.forceDawn(Number(params.get('dawn')) || 0);
if (params.get('fire') === '1') {
  const d = ARCHIVE_ISLET_DEFS[isletIndex]!;
  world.ignite(d.x - 4.2, d.z - 1.0, 1.8);
  devHooks.flushSurfaces();
}
if (params.get('puddle') === '1') {
  const d = ARCHIVE_ISLET_DEFS[isletIndex]!;
  world.soak(d.x + 2.0, d.z, 2.2);
  if (params.get('charged') === '1') world.electrify(d.x + 2.0, d.z, 2.2);
  devHooks.flushSurfaces();
}

const archiveApi = {
  setBloom(islet: number, amount: number): void {
    devHooks.forceBloom(islet, amount);
  },
  setBloomAll(amount: number): void {
    for (let i = 0; i < ARCHIVE_ISLET_DEFS.length; i++) devHooks.forceBloom(i, amount);
  },
  setTide(islet: number, level: number): void {
    world.setTide(islet, level);
  },
  forceTide(islet: number, level: number): void {
    devHooks.forceTide(islet, level);
  },
  setDawn(amount: number): void {
    world.setDawn(amount);
  },
  forceDawn(amount: number): void {
    devHooks.forceDawn(amount);
  },
  setLights(lights: readonly WorldLight[]): void {
    world.setLights(lights);
  },
  openBridge(index: number): Promise<void> {
    return world.openBridge(index);
  },
  setBridgesOpen(open: boolean): void {
    for (let i = 0; i < ARCHIVE_BRIDGES.length; i++) devHooks.setBridgeProgress(i, open ? 1 : 0, open);
  },
  setBridgeProgress(index: number, progress: number, open: boolean): void {
    devHooks.setBridgeProgress(index, progress, open);
  },
  reset(): void {
    world.reset();
  },
  flushSurfaces(): void {
    devHooks.flushSurfaces();
  },
  ignite(x: number, z: number, r: number): void {
    world.ignite(x, z, r);
    devHooks.flushSurfaces();
  },
  soak(x: number, z: number, r: number): void {
    world.soak(x, z, r);
    devHooks.flushSurfaces();
  },
  electrify(x: number, z: number, r: number): boolean {
    const ok = world.electrify(x, z, r);
    devHooks.flushSurfaces();
    return ok;
  },
  toggleDebug,
  stats: () => devHooks.stats(),
  info(): Record<string, unknown> {
    return {
      islet: isletIndex,
      quality,
      echo: ARCHIVE_ECHO,
      lecterns: ARCHIVE_LECTERNS,
      plates: ARCHIVE_PLATES,
      door: ARCHIVE_DOOR,
      rocks: ARCHIVE_ROCKS,
      curio: ARCHIVE_CURIO,
      landmarks: ARCHIVE_LANDMARKS,
      bridges: ARCHIVE_BRIDGES.map((b) => ({ index: b.index, length: Number(b.length.toFixed(2)) })),
    };
  },
  leakTest(count: number): {
    before: { geometries: number; textures: number };
    after: { geometries: number; textures: number };
  } {
    const before = { geometries: renderer.info.memory.geometries, textures: renderer.info.memory.textures };
    for (let k = 0; k < count; k++) {
      const w = createArchiveWorld(quality);
      scene.add(w.root);
      w.update(0.016, shadowFocus);
      renderer.render(scene, camera);
      scene.remove(w.root);
      w.dispose();
    }
    renderer.render(scene, camera);
    return {
      before,
      after: { geometries: renderer.info.memory.geometries, textures: renderer.info.memory.textures },
    };
  },
};

interface ArchiveDevWindow {
  __world: ArchiveWorldView & {
    setFreeCamera: typeof setFreeCamera;
    setFocus: typeof setFocus;
    dev: typeof devHooks;
  };
  __setFreeCamera: typeof setFreeCamera;
  __setFocus: typeof setFocus;
  __dev: {
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    renderer: THREE.WebGLRenderer;
    world: WorldView;
    dev: typeof devHooks;
  };
  __metrics: () => Record<string, unknown>;
  __archive: typeof archiveApi;
  __setBloom: (islet: number, amount: number) => void;
  __setTide: (islet: number, level: number) => void;
  __setDawn: (amount: number) => void;
  __setLights: (lights: readonly WorldLight[]) => void;
  __openBridge: (index: number) => Promise<void>;
}
const archiveWin = window as unknown as ArchiveDevWindow;
const exposedWorld = world as ArchiveWorldView & {
  setFreeCamera: typeof setFreeCamera;
  setFocus: typeof setFocus;
  dev: typeof devHooks;
};
exposedWorld.setFreeCamera = setFreeCamera;
exposedWorld.setFocus = setFocus;
exposedWorld.dev = devHooks;
archiveWin.__world = exposedWorld;
archiveWin.__setFreeCamera = setFreeCamera;
archiveWin.__setFocus = setFocus;
archiveWin.__dev = { scene, camera, renderer, world, dev: devHooks };
archiveWin.__archive = archiveApi;
archiveWin.__setBloom = archiveApi.setBloom;
archiveWin.__setTide = archiveApi.setTide;
archiveWin.__setDawn = archiveApi.setDawn;
archiveWin.__setLights = archiveApi.setLights;
archiveWin.__openBridge = archiveApi.openBridge;

window.addEventListener('resize', () => {
  renderer.setSize(window.innerWidth, window.innerHeight);
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
});

let last = performance.now();
let frames = 0;
let fpsAccum = 0;
let fps = 0;
let avgFrameMs = 0;

function frame(now: number): void {
  requestAnimationFrame(frame);
  const rawDt = (now - last) / 1000;
  last = now;
  const dt = Math.min(rawDt, 0.1);
  frames++;
  avgFrameMs += (rawDt * 1000 - avgFrameMs) * 0.05;
  fpsAccum += dt;
  if (fpsAccum >= 0.5) {
    fps = frames / fpsAccum;
    frames = 0;
    fpsAccum = 0;
  }
  if (freeCam) {
    camera.position.copy(freePos);
    camera.lookAt(freeTarget);
    shadowFocus.set(freeTarget.x, 0, freeTarget.z);
  } else {
    placeGameCamera();
    shadowFocus.copy(gameFocus);
  }
  world.update(dt, shadowFocus);
  renderer.render(scene, camera);
  if (hud && params.get('hud') === '1') {
    const info = renderer.info.render;
    const st = devHooks.stats();
    hud.textContent = `fps ${fps.toFixed(0)} calls ${info.calls} tris ${info.triangles} bloom ${st.bloom[isletIndex]!.toFixed(2)} tide ${st.tide[isletIndex]!.toFixed(2)} dawn ${st.dawn.toFixed(2)} clock ${st.clocks[isletIndex]!.toFixed(1)}`;
  }
}

archiveWin.__metrics = () => {
  const info = renderer.info;
  return {
    fps: Number(fps.toFixed(1)),
    avgFrameMs: Number(avgFrameMs.toFixed(2)),
    drawCalls: info.render.calls,
    triangles: info.render.triangles,
    points: info.render.points,
    geometries: info.memory.geometries,
    textures: info.memory.textures,
    programs: info.programs?.length ?? 0,
    size: [renderer.domElement.width, renderer.domElement.height],
    debug: debugGroup.visible,
    stats: devHooks.stats(),
  };
};

requestAnimationFrame(frame);
