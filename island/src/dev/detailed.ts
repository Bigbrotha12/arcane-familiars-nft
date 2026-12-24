import * as THREE from 'three';
import type { AnimName, CreatureId } from '../core/contracts.ts';
import { createCreature, ensureCreature, ensureDetailedCreature, setCreatureLighting } from '../creatures/index.ts';

/**
 * Contact sheet for the sculpted creatures, lit as in the codex.
 * ?id=foxfire&light=1&yaws=-30,60&zoom=1&at=0.9&anim=attack&t=0.1,0.3&clear=1   (one cell per yaw and time)
 */
const q = new URLSearchParams(location.search);
const id = (q.get('id') ?? 'foxfire') as CreatureId;
const detailed = !q.has('light');
const yaws = (q.get('yaws') ?? '-32,32,90,180').split(',').map(Number);
const times = (q.get('t') ?? '0.4').split(',').map(Number);
const anim = q.get('anim');
const zoom = Number(q.get('zoom') ?? 1);
const at = Number(q.get('at') ?? 0.95);
const side = Number(q.get('side') ?? 0);
const cols = Number(q.get('cols') ?? Math.min(4, Math.max(yaws.length, times.length)));

await (detailed ? ensureDetailedCreature(id) : ensureCreature(id));
setCreatureLighting('day');
const renderer = new THREE.WebGLRenderer({ antialias: false, alpha: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(2);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.08;
renderer.setSize(innerWidth, innerHeight);
renderer.setClearColor(0xebe9f0, q.has('clear') ? 0 : 1);
renderer.autoClear = false;
renderer.setScissorTest(true);
document.body.append(renderer.domElement);

const scene = new THREE.Scene();
const half = 1.12 / zoom;
const cells = yaws.flatMap((yaw) => times.map((t) => ({ yaw, t })));
const rows = Math.ceil(cells.length / cols);
const w = innerWidth / cols;
const h = innerHeight / rows;
const camera = new THREE.OrthographicCamera((-half * w) / h, (half * w) / h, half, -half, 0.1, 40);
const pitch = 0.16;
camera.position.set(side, at + Math.sin(pitch) * 20, Math.cos(pitch) * 20);
camera.lookAt(side, at, 0);
cells.forEach(({ yaw, t }, i) => {
  const view = createCreature(id, detailed);
  view.root.rotation.y = (yaw * Math.PI) / 180;
  scene.add(view.root);
  if (anim === 'walk') view.setLocomotion(0.6, 0);
  else if (anim) view.play(anim as AnimName, 1);
  for (let s = 0; s < t; s += 1 / 60) view.update(1 / 60);
  const x = (i % cols) * w;
  const y = innerHeight - (Math.floor(i / cols) + 1) * h;
  renderer.setViewport(x, y, w, h);
  renderer.setScissor(x, y, w, h);
  renderer.clear();
  renderer.render(scene, camera);
  scene.remove(view.root);
});

// For filming: draws one full-window frame of a turn.
const spinner = createCreature(id, detailed);
Object.assign(window, {
  spin(turn01: number, dt: number) {
    if (!spinner.root.parent) scene.add(spinner.root);
    spinner.root.rotation.y = turn01 * Math.PI * 2 - 0.55;
    spinner.update(dt);
    const wide = (half * innerWidth) / innerHeight;
    Object.assign(camera, { left: -wide, right: wide });
    camera.updateProjectionMatrix();
    renderer.setViewport(0, 0, innerWidth, innerHeight);
    renderer.setScissor(0, 0, innerWidth, innerHeight);
    renderer.clear();
    renderer.render(scene, camera);
    return renderer.domElement.toDataURL('image/jpeg', 0.95);
  },
});
if (q.has('clear')) document.documentElement.style.background = document.body.style.background = 'transparent';
document.title = 'ready';
