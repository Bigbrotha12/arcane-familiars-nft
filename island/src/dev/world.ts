import * as THREE from 'three';
import type { WorldView } from '../core/contracts.ts';
import { createWorld, getWorldDev } from '../world/index.ts';
import { ISLET_DEFS } from '../world/index.ts';

const params = new URLSearchParams(location.search);
const quality: 'high' | 'low' = params.get('quality') === 'low' ? 'low' : 'high';
const isletIndex = Math.max(0, Math.min(ISLET_DEFS.length - 1, Number(params.get('islet') ?? 0) || 0));

const canvas = document.getElementById('c') as HTMLCanvasElement;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.NoToneMapping;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(34, window.innerWidth / window.innerHeight, 0.1, 700);

const world: WorldView = createWorld(quality);
scene.add(world.root);
const devHooks = getWorldDev(world)!;

// debug text overlay (hidden unless ?hud=1)
const hud = document.getElementById('hud');
if (hud && params.get('hud') === '1') (hud as HTMLElement).style.display = 'block';

const gameFocus = new THREE.Vector3();
function gameFocusPoint(def = ISLET_DEFS[isletIndex]!): THREE.Vector3 {
  const shift = Math.min(6.4, Math.max(0, def.radius - 12) + 2.3);
  return new THREE.Vector3(def.x, 0, def.z - shift);
}
const camZoom = isletIndex === 4 ? 1.35 : 1;
function placeGameCamera(): void {
  camera.position.set(gameFocus.x, gameFocus.y + 18.5 * camZoom, gameFocus.z + 15.5 * camZoom);
  camera.lookAt(gameFocus);
}
function setGameFocus(def = ISLET_DEFS[isletIndex]!): void {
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

function setFreeCamera(
  pos?: VecLike | null,
  target?: VecLike | null,
  fov?: number,
): void {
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

// query driven setup
if (params.get('bloom') !== null) {
  const b = Number(params.get('bloom'));
  devHooks.forceBloom(isletIndex, b);
}
if (params.get('barrier') === '1') world.setBarrier(isletIndex);
if (params.get('bridge') !== null) {
  const bi = Number(params.get('bridge'));
  if (Number.isFinite(bi)) void world.openBridge(bi);
}
if (params.get('fire') === '1') {
  const d = ISLET_DEFS[isletIndex]!;
  world.ignite(d.x - 1.5, d.z - 1.0, 2.2);
  devHooks.flushSurfaces();
}
if (params.get('puddle') === '1') {
  const d = ISLET_DEFS[isletIndex]!;
  world.soak(d.x + 2.0, d.z, 2.4);
  if (params.get('charged') === '1') world.electrify(d.x + 2.0, d.z, 2.4);
  devHooks.flushSurfaces();
}

// expose controls
declare global {
  interface Window {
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
  }
}
const exposedWorld = world as WorldView & {
  setFreeCamera: typeof setFreeCamera;
  setFocus: typeof setFocus;
  dev: typeof devHooks;
};
exposedWorld.setFreeCamera = setFreeCamera;
exposedWorld.setFocus = setFocus;
exposedWorld.dev = devHooks;
window.__world = exposedWorld;
window.__setFreeCamera = setFreeCamera;
window.__dev = { scene, camera, renderer, world, dev: devHooks };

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
    hud.textContent = `fps ${fps.toFixed(0)} calls ${info.calls} tris ${info.triangles} flames ${st.flames} grass ${st.grassBlades} burning ${st.burningCells} wet ${st.wetCells}`;
  }
}

window.__metrics = () => {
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
    stats: devHooks.stats(),
  };
};

requestAnimationFrame(frame);
