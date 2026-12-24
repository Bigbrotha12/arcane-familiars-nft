import * as THREE from 'three';
import type { WorldLight, WorldView } from '../core/contracts.ts';
import { createFrostWorld, getFrostWorldDev } from '../world/frost/world.ts';
import {
  BRIDGE_WIDTH,
  FROST_BRIDGES,
  FROST_CURIO,
  FROST_ECHO,
  FROST_ISLET_DEFS,
  FROST_LANDMARKS,
  FROST_PATHS,
  FROST_ROCKS,
  FROST_SNOWMAN,
  FROST_WALL,
} from '../world/frost/layout.ts';

const params = new URLSearchParams(location.search);
const quality: 'high' | 'low' = params.get('quality') === 'low' ? 'low' : 'high';
const isletIndex = Math.max(0, Math.min(FROST_ISLET_DEFS.length - 1, Number(params.get('islet') ?? 0) || 0));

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

const world: WorldView = createFrostWorld(quality);
scene.add(world.root);
const devHooks = getFrostWorldDev(world)!;

const hud = document.getElementById('hud');
if (hud && params.get('hud') === '1') (hud as HTMLElement).style.display = 'block';

const gameFocus = new THREE.Vector3();
function gameFocusPoint(def = FROST_ISLET_DEFS[isletIndex]!): THREE.Vector3 {
  const shift = Math.min(6.4, Math.max(0, def.radius - 12) + 2.3);
  return new THREE.Vector3(def.x, 0, def.z - shift);
}
const camZoom = isletIndex === 4 ? 1.35 : 1;
function placeGameCamera(): void {
  camera.position.set(gameFocus.x, gameFocus.y + 18.5 * camZoom, gameFocus.z + 15.5 * camZoom);
  camera.lookAt(gameFocus);
}
function setGameFocus(def = FROST_ISLET_DEFS[isletIndex]!): void {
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

// --- debug overlay for rocks, snowman, wall, curios, echo and paths ---
const debugGroup = new THREE.Group();
debugGroup.name = 'frost_debug_overlay';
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
  for (const r of FROST_ROCKS) {
    ring(r.x, r.z, r.r, 0xff7a45);
  }
  ring(FROST_SNOWMAN.x, FROST_SNOWMAN.z, 0.7, 0xfff2a0, 16);
  const wx = Math.cos(FROST_WALL.dir) * FROST_WALL.w * 0.5;
  const wz = Math.sin(FROST_WALL.dir) * FROST_WALL.w * 0.5;
  const px = -Math.sin(FROST_WALL.dir) * FROST_WALL.w * 0.5;
  const pz = Math.cos(FROST_WALL.dir) * FROST_WALL.w * 0.5;
  addLineSegment(FROST_WALL.x + px, FROST_WALL.z + pz, FROST_WALL.x - px, FROST_WALL.z - pz, 0x7fe6ff, y + 0.04);
  addLineSegment(FROST_WALL.x, FROST_WALL.z, FROST_WALL.x + wx, FROST_WALL.z + wz, 0x7fe6ff, y + 0.05);
  for (const c of FROST_CURIO) ring(c.x, c.z, 1.0, 0x9dff8a, 20);
  ring(FROST_ECHO.x, FROST_ECHO.z, 1.0, 0xd67cff, 20);
  for (let i = 0; i < FROST_ISLET_DEFS.length; i++) {
    for (const seg of FROST_PATHS[i] ?? []) addLineSegment(seg.ax, seg.az, seg.bx, seg.bz, 0xfff2b0, y + 0.02);
  }
  for (const b of FROST_BRIDGES) {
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
  ring(FROST_LANDMARKS.gate.x, FROST_LANDMARKS.gate.z, 1.6, 0xffc46a, 20);
  ring(FROST_LANDMARKS.shrine.x, FROST_LANDMARKS.shrine.z, 1.8, 0xffc46a, 20);
  ring(FROST_LANDMARKS.bells.x, FROST_LANDMARKS.bells.z, 2.2, 0xffc46a, 20);
  ring(FROST_LANDMARKS.waterfall.x, FROST_LANDMARKS.waterfall.z, 2.4, 0xbfe6ff, 20);
  ring(FROST_LANDMARKS.palace.x, FROST_LANDMARKS.palace.z, 3.0, 0xffc46a, 20);
}
buildDebugOverlay();

function buildStandInMarkers(): THREE.Group {
  const group = new THREE.Group();
  group.name = 'frost_markers';
  const f = gameFocusPoint();
  const mat = (color: number): THREE.MeshLambertMaterial => new THREE.MeshLambertMaterial({ color });
  const hare = new THREE.Group();
  const hareWhite = mat(0xf4f7fc);
  const hareShade = mat(0xd9e2f0);
  const body = new THREE.Mesh(new THREE.SphereGeometry(0.4, 12, 10), hareWhite);
  body.scale.set(1.0, 0.95, 1.55);
  body.position.y = 0.42;
  hare.add(body);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.26, 12, 10), hareWhite);
  head.position.set(0, 0.86, 0.34);
  hare.add(head);
  for (const sx of [-1, 1]) {
    const ear = new THREE.Mesh(new THREE.ConeGeometry(0.075, 0.72, 7), sx < 0 ? hareWhite : hareShade);
    ear.position.set(sx * 0.12, 1.38, 0.26);
    ear.rotation.z = -sx * 0.14;
    hare.add(ear);
    const foot = new THREE.Mesh(new THREE.SphereGeometry(0.11, 8, 6), hareWhite);
    foot.scale.set(0.8, 0.7, 1.8);
    foot.position.set(sx * 0.2, 0.12, 0.42);
    hare.add(foot);
  }
  const tail = new THREE.Mesh(new THREE.SphereGeometry(0.14, 8, 6), hareShade);
  tail.position.set(0, 0.5, -0.58);
  hare.add(tail);

  const owl = new THREE.Group();
  const owlDark = mat(0x27345c);
  const owlMid = mat(0x35477a);
  const owlFace = mat(0xb9c6e8);
  const owlBody = new THREE.Mesh(new THREE.SphereGeometry(0.44, 12, 10), owlDark);
  owlBody.scale.set(1.0, 1.28, 0.9);
  owlBody.position.y = 0.62;
  owl.add(owlBody);
  const owlHead = new THREE.Mesh(new THREE.SphereGeometry(0.32, 12, 10), owlDark);
  owlHead.position.set(0, 1.2, 0.08);
  owl.add(owlHead);
  for (const sx of [-1, 1]) {
    const wing = new THREE.Mesh(new THREE.SphereGeometry(0.26, 8, 6), owlMid);
    wing.scale.set(0.42, 1.3, 0.9);
    wing.position.set(sx * 0.42, 0.66, 0.0);
    owl.add(wing);
    const tuft = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.26, 6), owlDark);
    tuft.position.set(sx * 0.2, 1.55, 0.05);
    tuft.rotation.z = -sx * 0.3;
    owl.add(tuft);
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 6), mat(0xffc866));
    eye.position.set(sx * 0.12, 1.26, 0.36);
    owl.add(eye);
  }
  const disc = new THREE.Mesh(new THREE.SphereGeometry(0.2, 10, 8), owlFace);
  disc.scale.set(1.3, 1.0, 0.35);
  disc.position.set(0, 1.18, 0.33);
  owl.add(disc);

  const box = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.85, 1.05), mat(0xbfe8ff));
  box.position.y = 0.43;

  hare.position.set(f.x - 3.1, 0.02, f.z + 2.6);
  owl.position.set(f.x + 0.1, 0.02, f.z + 3.3);
  box.position.x = f.x + 3.2;
  box.position.z = f.z + 2.5;
  for (const m of [hare, owl, box]) {
    m.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (mesh.isMesh) {
        mesh.castShadow = true;
        mesh.receiveShadow = true;
      }
    });
    group.add(m);
  }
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
    for (let i = 0; i < FROST_BRIDGES.length; i++) devHooks.setBridgeProgress(i, 1, true);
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
if (params.get('wind') !== null) {
  const w = Number(params.get('wind'));
  const dir = (params.get('winddir') ?? '1,0.35').split(',').map(Number);
  world.setWind?.(dir[0] ?? 1, dir[1] ?? 0.35, Number.isFinite(w) ? w : 1);
}
if (params.get('fire') === '1') {
  const d = FROST_ISLET_DEFS[isletIndex]!;
  world.ignite(d.x - 4.2, d.z - 1.0, 1.8);
  devHooks.flushSurfaces();
}
if (params.get('puddle') === '1') {
  const d = FROST_ISLET_DEFS[isletIndex]!;
  world.soak(d.x + 2.0, d.z, 2.2);
  if (params.get('charged') === '1') world.electrify(d.x + 2.0, d.z, 2.2);
  devHooks.flushSurfaces();
}

const frostApi = {
  setBloom(islet: number, amount: number): void {
    devHooks.forceBloom(islet, amount);
  },
  setBloomAll(amount: number): void {
    for (let i = 0; i < FROST_ISLET_DEFS.length; i++) devHooks.forceBloom(i, amount);
  },
  setWind(dirX: number, dirZ: number, strength: number): void {
    world.setWind?.(dirX, dirZ, strength);
  },
  setLights(lights: readonly WorldLight[]): void {
    world.setLights(lights);
  },
  openBridge(index: number): Promise<void> {
    return world.openBridge(index);
  },
  setBridgesOpen(open: boolean): void {
    for (let i = 0; i < FROST_BRIDGES.length; i++) devHooks.setBridgeProgress(i, open ? 1 : 0, open);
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
      echo: FROST_ECHO,
      snowman: FROST_SNOWMAN,
      wall: FROST_WALL,
      rocks: FROST_ROCKS,
      curio: FROST_CURIO,
      landmarks: FROST_LANDMARKS,
      bridges: FROST_BRIDGES.map((b) => ({ index: b.index, length: Number(b.length.toFixed(2)) })),
    };
  },
  leakTest(count: number): {
    before: { geometries: number; textures: number };
    after: { geometries: number; textures: number };
  } {
    const before = { geometries: renderer.info.memory.geometries, textures: renderer.info.memory.textures };
    for (let k = 0; k < count; k++) {
      const w = createFrostWorld(quality);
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

interface FrostDevWindow {
  __world: WorldView & {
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
  __frost: typeof frostApi;
  __setBloom: (islet: number, amount: number) => void;
  __setWind: (dirX: number, dirZ: number, strength: number) => void;
  __setLights: (lights: readonly WorldLight[]) => void;
  __openBridge: (index: number) => Promise<void>;
}
const frostWin = window as unknown as FrostDevWindow;
const exposedWorld = world as WorldView & {
  setFreeCamera: typeof setFreeCamera;
  setFocus: typeof setFocus;
  dev: typeof devHooks;
};
exposedWorld.setFreeCamera = setFreeCamera;
exposedWorld.setFocus = setFocus;
exposedWorld.dev = devHooks;
frostWin.__world = exposedWorld;
frostWin.__setFreeCamera = setFreeCamera;
frostWin.__setFocus = setFocus;
frostWin.__dev = { scene, camera, renderer, world, dev: devHooks };
frostWin.__frost = frostApi;
frostWin.__setBloom = frostApi.setBloom;
frostWin.__setWind = frostApi.setWind;
frostWin.__setLights = frostApi.setLights;
frostWin.__openBridge = frostApi.openBridge;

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
    hud.textContent = `fps ${fps.toFixed(0)} calls ${info.calls} tris ${info.triangles} bloom ${st.bloom[isletIndex]!.toFixed(2)} wind ${st.wind.toFixed(2)} clock ${st.clocks[isletIndex]!.toFixed(1)}`;
  }
}

frostWin.__metrics = () => {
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
