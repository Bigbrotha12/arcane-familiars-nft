import * as THREE from 'three';
import { ISLET_DEFS } from '../world/index.ts';
import { createWorld, createWorldHost } from '../world/index.ts';

export interface SwapRecord {
  swap: number;
  memory: { geometries: number; textures: number };
  programs: number;
}

const params = new URLSearchParams(location.search);
const quality: 'high' | 'low' = params.get('quality') === 'low' ? 'low' : 'high';
const swaps = Math.max(0, Math.floor(Number(params.get('n') ?? 10) || 0));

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
const focus = new THREE.Vector3();
const def = ISLET_DEFS[0]!;
const shift = Math.min(6.4, Math.max(0, def.radius - 12) + 2.3);
focus.set(def.x, 0, def.z - shift);
camera.position.set(focus.x, focus.y + 18.5, focus.z + 15.5);
camera.lookAt(focus);

const host = createWorldHost(scene, createWorld(quality));

function renderFrame(): void {
  host.update(1 / 60, focus);
  renderer.render(scene, camera);
}

renderFrame();

const records: SwapRecord[] = [];
for (let i = 1; i <= swaps; i++) {
  host.swap(createWorld(quality));
  renderFrame();
  const record: SwapRecord = {
    swap: i,
    memory: { geometries: renderer.info.memory.geometries, textures: renderer.info.memory.textures },
    programs: renderer.info.programs?.length ?? 0,
  };
  records.push(record);
  console.log(`swap ${i} memory`, record.memory, 'programs', record.programs);
}

declare global {
  interface Window {
    __swap: SwapRecord[];
    __swapHost: typeof host;
    __swapRenderer: THREE.WebGLRenderer;
  }
}
window.__swap = records;
window.__swapHost = host;
window.__swapRenderer = renderer;

window.addEventListener('resize', () => {
  renderer.setSize(window.innerWidth, window.innerHeight);
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
});

let last = performance.now();
function frame(now: number): void {
  requestAnimationFrame(frame);
  const dt = Math.min((now - last) / 1000, 0.1);
  last = now;
  host.update(dt, focus);
  renderer.render(scene, camera);
}
requestAnimationFrame(frame);
