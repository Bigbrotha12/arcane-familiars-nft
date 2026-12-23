import * as THREE from 'three';
import type { WorldLight, WorldView } from '../core/contracts.ts';
import { createEmberWorld, getEmberWorldDev } from '../world/ember/world.ts';
import { EMBER_LAVA_Y } from '../world/ember/environment.ts';
import {
  EMBER_BRIDGES,
  EMBER_CHANNELS,
  EMBER_CURIO,
  EMBER_ECHO,
  EMBER_FORGE_SPOTS,
  EMBER_ISLET_DEFS,
  EMBER_PATHS,
  EMBER_POOLS,
  EMBER_SPRINGS,
  EMBER_STAIR,
} from '../world/ember/layout.ts';

const params = new URLSearchParams(location.search);
const quality: 'high' | 'low' = params.get('quality') === 'low' ? 'low' : 'high';
const isletIndex = Math.max(0, Math.min(EMBER_ISLET_DEFS.length - 1, Number(params.get('islet') ?? 0) || 0));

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

const world: WorldView = createEmberWorld(quality);
scene.add(world.root);
const devHooks = getEmberWorldDev(world)!;

const hud = document.getElementById('hud');
if (hud && params.get('hud') === '1') (hud as HTMLElement).style.display = 'block';

const gameFocus = new THREE.Vector3();
function gameFocusPoint(def = EMBER_ISLET_DEFS[isletIndex]!): THREE.Vector3 {
  const shift = Math.min(6.4, Math.max(0, def.radius - 12) + 2.3);
  return new THREE.Vector3(def.x, 0, def.z - shift);
}
const camZoom = isletIndex === 4 ? 1.35 : 1;
function placeGameCamera(): void {
  camera.position.set(gameFocus.x, gameFocus.y + 18.5 * camZoom, gameFocus.z + 15.5 * camZoom);
  camera.lookAt(gameFocus);
}
function setGameFocus(def = EMBER_ISLET_DEFS[isletIndex]!): void {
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

// --- debug overlay for pools, channels, paths, curios and springs ---
const debugGroup = new THREE.Group();
debugGroup.name = 'ember_debug_overlay';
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
  for (let i = 0; i < EMBER_ISLET_DEFS.length; i++) {
    for (const p of EMBER_POOLS[i] ?? []) {
      const pts: [number, number, number][] = [];
      for (let k = 0; k < 40; k++) {
        const a = (k / 40) * Math.PI * 2;
        pts.push([p.x + Math.cos(a) * p.r, 0, p.z + Math.sin(a) * p.r]);
      }
      addLineLoop(pts, 0xff5533, y);
    }
    for (const c of EMBER_CHANNELS[i] ?? []) {
      const dx = c.bx - c.ax;
      const dz = c.bz - c.az;
      const len = Math.hypot(dx, dz) || 1;
      const nx = (-dz / len) * (c.w * 0.5);
      const nz = (dx / len) * (c.w * 0.5);
      addLineLoop(
        [
          [c.ax + nx, 0, c.az + nz],
          [c.bx + nx, 0, c.bz + nz],
          [c.bx - nx, 0, c.bz - nz],
          [c.ax - nx, 0, c.az - nz],
        ],
        0x35d6ff,
        y
      );
      addLineSegment(c.ax, c.az, c.bx, c.bz, 0x35d6ff, y + 0.01);
    }
    for (const s of EMBER_SPRINGS[i] ?? []) {
      const pts: [number, number, number][] = [];
      for (let k = 0; k < 24; k++) {
        const a = (k / 24) * Math.PI * 2;
        pts.push([s.x + Math.cos(a) * s.r, 0, s.z + Math.sin(a) * s.r]);
      }
      addLineLoop(pts, 0x55ffe0, y);
    }
    for (const seg of EMBER_PATHS[i] ?? []) addLineSegment(seg.ax, seg.az, seg.bx, seg.bz, 0xfff2b0, y + 0.02);
    for (const f of EMBER_FORGE_SPOTS) {
      if (f.islet !== i) continue;
      const pts: [number, number, number][] = [];
      for (let k = 0; k < 20; k++) {
        const a = (k / 20) * Math.PI * 2;
        pts.push([f.x + Math.cos(a) * f.radius, 0, f.z + Math.sin(a) * f.radius]);
      }
      addLineLoop(pts, 0xffb347, y);
    }
  }
  const marker = (x: number, z: number, r: number, color: number): void => {
    const pts: [number, number, number][] = [];
    for (let k = 0; k < 4; k++) {
      const a = (k / 4) * Math.PI * 2 + Math.PI / 4;
      pts.push([x + Math.cos(a) * r, 0, z + Math.sin(a) * r]);
    }
    addLineLoop(pts, color, y + 0.03);
  };
  marker(EMBER_ECHO.x, EMBER_ECHO.z, 1.2, 0xd67cff);
  marker(EMBER_STAIR.x, EMBER_STAIR.z, 1.6, 0xbfb0ff);
  for (const c of EMBER_CURIO) marker(c.x, c.z, 1.0, 0x7dff6a);
}
buildDebugOverlay();

function toggleDebug(force?: boolean): boolean {
  debugGroup.visible = force ?? !debugGroup.visible;
  return debugGroup.visible;
}

if (params.get('bloom') !== null) {
  const b = Number(params.get('bloom'));
  devHooks.forceBloom(isletIndex, b);
}
if (params.get('barrier') === '1') world.setBarrier(isletIndex);
if (params.get('bridge') !== null) {
  const bi = Number(params.get('bridge'));
  if (Number.isFinite(bi)) devHooks.setBridgeProgress(bi, 1, true);
}
if (params.get('fire') === '1') {
  const d = EMBER_ISLET_DEFS[isletIndex]!;
  world.ignite(d.x - 4.2, d.z - 1.0, 1.8);
  devHooks.flushSurfaces();
}
if (params.get('puddle') === '1') {
  const d = EMBER_ISLET_DEFS[isletIndex]!;
  world.soak(d.x + 2.0, d.z, 2.2);
  if (params.get('charged') === '1') world.electrify(d.x + 2.0, d.z, 2.2);
  devHooks.flushSurfaces();
}

const emberApi = {
  setBloom(islet: number, amount: number): void {
    devHooks.forceBloom(islet, amount);
  },
  setLights(lights: readonly WorldLight[]): void {
    world.setLights(lights);
  },
  openBridge(index: number): Promise<void> {
    return world.openBridge(index);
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
      lavaY: EMBER_LAVA_Y,
      echo: EMBER_ECHO,
      pools: EMBER_POOLS,
      channels: EMBER_CHANNELS,
      springs: EMBER_SPRINGS,
      curio: EMBER_CURIO,
      bridges: EMBER_BRIDGES.map((b) => ({ index: b.index, length: Number(b.length.toFixed(2)) })),
    };
  },
  leakTest(count: number): {
    before: { geometries: number; textures: number };
    after: { geometries: number; textures: number };
  } {
    const before = { geometries: renderer.info.memory.geometries, textures: renderer.info.memory.textures };
    for (let k = 0; k < count; k++) {
      const w = createEmberWorld(quality);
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

interface EmberDevWindow {
  __world: WorldView & {
    setFreeCamera: typeof setFreeCamera;
    setFocus: typeof setFocus;
    dev: typeof devHooks;
  };
  __setFreeCamera: typeof setFreeCamera;
  __dev: {
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    renderer: THREE.WebGLRenderer;
    world: WorldView;
    dev: typeof devHooks;
  };
  __metrics: () => Record<string, unknown>;
  __ember: typeof emberApi;
  __setBloom: (islet: number, amount: number) => void;
  __setLights: (lights: readonly WorldLight[]) => void;
  __openBridge: (index: number) => Promise<void>;
}
const emberWin = window as unknown as EmberDevWindow;
const exposedWorld = world as WorldView & {
  setFreeCamera: typeof setFreeCamera;
  setFocus: typeof setFocus;
  dev: typeof devHooks;
};
exposedWorld.setFreeCamera = setFreeCamera;
exposedWorld.setFocus = setFocus;
exposedWorld.dev = devHooks;
emberWin.__world = exposedWorld;
emberWin.__setFreeCamera = setFreeCamera;
emberWin.__dev = { scene, camera, renderer, world, dev: devHooks };
emberWin.__ember = emberApi;
emberWin.__setBloom = emberApi.setBloom;
emberWin.__setLights = emberApi.setLights;
emberWin.__openBridge = emberApi.openBridge;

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
    hud.textContent = `fps ${fps.toFixed(0)} calls ${info.calls} tris ${info.triangles} flames ${st.flames} plants ${st.plantClumps} burning ${st.burningCells} wet ${st.wetCells} bloom ${st.bloom[isletIndex]!.toFixed(2)}`;
  }
}

emberWin.__metrics = () => {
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
