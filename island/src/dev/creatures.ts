import * as THREE from 'three';
import type { AnimName, CreatureId, CreatureView } from '../core/contracts.ts';
import {
  createCreature,
  ensureCreature,
  ensureCreatures,
  CREATURE_IDS,
  setCreatureFurnace,
  setCreatureLighting,
  setCreaturePlates,
  setQueen,
  setMoonthief,
  setReader,
} from '../creatures/index.ts';
import type { MoonthiefOptions, ReaderOptions } from '../creatures/index.ts';
import { speciesResourceCount } from '../creatures/resources.ts';

const params = new URLSearchParams(location.search);
const allMode = params.get('all') === '1';
const lineupParam = params.get('lineup');
const lineupMode = lineupParam !== null && lineupParam !== '0';
const emberLineup = lineupParam === 'ember' || lineupParam === 'e5' || lineupParam === 'all';
const frostLineup = lineupParam === 'frost' || lineupParam === 'f5';
const forestLineup = lineupParam === 'forest' || lineupParam === 'g5';
const archiveLineup = lineupParam === 'archive' || lineupParam === 'h5';
const keeperPair = lineupParam === 'keepers';
const lordPair = lineupParam === 'lords' || keeperPair;
const pairMode = lineupParam === 'pair' || lordPair;
const portraitMode = params.get('portrait') === '1';
const groundOverride = params.get('ground') ? parseInt(params.get('ground')!, 16) : null;
const LINEUP_IDS: CreatureId[] = pairMode
  ? lordPair
    ? [keeperPair ? 'reader' : 'frostQueen', 'moonthief']
    : ['caveWarden', 'frostQueen']
  : archiveLineup
    ? ['cinderKit', 'duskpaw', 'quillcoil', 'glyphstone', 'foldwing', 'moonthief', 'reader']
    : forestLineup
      ? ['cinderKit', 'duskpaw', 'glinthare', 'lunadust', 'briarfang', 'moonthief', 'frostQueen']
      : frostLineup
        ? ['cometPup', 'foxfire', 'emberTitan', 'glinthare', 'hushowl', 'mammoss', 'frostQueen']
        : emberLineup
          ? ['cinderKit', 'honeyguard', 'caveWarden', 'foxfire', 'basaltusk', 'kettletoad', 'emberTitan']
          : ['cinderKit', 'driftshell', 'geodig', 'pingwing', 'meadowGuardian', 'caveWarden'];
let gameCam = params.get('cam') === 'game';
const idParam = (params.get('id') ?? 'cinderKit') as CreatureId;
const countParam = Math.max(1, Math.min(12, parseInt(params.get('count') ?? '1', 10) || 1));
const yawParam = parseFloat(params.get('yaw') ?? (lineupMode ? '0.12' : allMode ? '0' : gameCam ? '0.55' : '0.5'));
const zoomParam = parseFloat(params.get('zoom') ?? '1');
const gameZoom = parseFloat(params.get('gamezoom') ?? '1');
const animParam = params.get('anim');
const GAME_ELEV = THREE.MathUtils.degToRad(50);

const ANIM_DURATIONS: Record<AnimName, number> = {
  attack1: 0.45,
  attack2: 0.45,
  attack3: 0.65,
  cast: 0.8,
  leap: 0.8,
  dodge: 0.5,
  windup: 0.9,
  charge: 0.9,
  hurt: 0.35,
  stun: 1.4,
  happy: 1.15,
  faint: 1.0,
  sleep: 1.0,
  sit: 1.0,
};

const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.08;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = makeSkyTexture();
scene.fog = new THREE.Fog(0xffd9b8, 28, 85);

function makeSkyTexture(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = 8;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  const g = ctx.createLinearGradient(0, 0, 0, 256);
  g.addColorStop(0.0, '#3563d8');
  g.addColorStop(0.28, '#4F7BE8');
  g.addColorStop(0.44, '#7ea2f2');
  g.addColorStop(0.49, '#FFD9B8');
  g.addColorStop(0.55, '#a9b6f4');
  g.addColorStop(0.64, '#4F7BE8');
  g.addColorStop(1.0, '#3563d8');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 8, 256);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.mapping = THREE.EquirectangularReflectionMapping;
  return tex;
}

function makeEmberSkyTexture(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = 8;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  const g = ctx.createLinearGradient(0, 0, 0, 256);
  g.addColorStop(0.0, '#3a1020');
  g.addColorStop(0.32, '#7a1e22');
  g.addColorStop(0.46, '#d85a24');
  g.addColorStop(0.52, '#ffb44e');
  g.addColorStop(0.58, '#b23a26');
  g.addColorStop(0.72, '#3a1420');
  g.addColorStop(1.0, '#1a0c14');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 8, 256);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.mapping = THREE.EquirectangularReflectionMapping;
  return tex;
}

function makeFrostSkyTexture(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = 8;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  const g = ctx.createLinearGradient(0, 0, 0, 256);
  g.addColorStop(0.0, '#5a70d8');
  g.addColorStop(0.34, '#8b9cee');
  g.addColorStop(0.46, '#e2c4e6');
  g.addColorStop(0.5, '#ffd0b8');
  g.addColorStop(0.56, '#c4c6f4');
  g.addColorStop(0.72, '#8a96e0');
  g.addColorStop(1.0, '#5a68c8');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 8, 256);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.mapping = THREE.EquirectangularReflectionMapping;
  return tex;
}

function makeCaveSkyTexture(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = 8;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  const g = ctx.createLinearGradient(0, 0, 0, 256);
  g.addColorStop(0.0, '#0b1020');
  g.addColorStop(0.4, '#16213a');
  g.addColorStop(0.5, '#263a55');
  g.addColorStop(0.62, '#121d33');
  g.addColorStop(1.0, '#080d18');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 8, 256);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.mapping = THREE.EquirectangularReflectionMapping;
  return tex;
}

const camera = new THREE.PerspectiveCamera(34, window.innerWidth / window.innerHeight, 0.05, 200);

// SPEC lights (creatures use their own toon shader; these light the ground and shadows)
const sun = new THREE.DirectionalLight(0xffe2b0, 2.7);
sun.position.set(-7, 11, 8);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.camera.near = 1;
sun.shadow.camera.far = 45;
sun.shadow.bias = -0.0006;
sun.shadow.normalBias = 0.02;
scene.add(sun);
scene.add(sun.target);
const hemi = new THREE.HemisphereLight(0xa9b8ff, 0xffc9a0, 1.15);
scene.add(hemi);

// ground disc
const ground = new THREE.Group();
const grassMat = new THREE.MeshStandardMaterial({ color: 0x7bc950, roughness: 0.95, metalness: 0 });
const rimMat = new THREE.MeshStandardMaterial({ color: 0x2f8f6b, roughness: 0.95, metalness: 0 });
const ringMat = new THREE.MeshStandardMaterial({ color: 0x5ab04a, roughness: 0.95, metalness: 0 });
{
  const top = new THREE.Mesh(new THREE.CircleGeometry(1, 72), grassMat);
  top.rotation.x = -Math.PI / 2;
  top.receiveShadow = true;
  top.name = 'top';
  ground.add(top);
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.78, 1.0, 72), ringMat);
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.002;
  ring.receiveShadow = true;
  ring.name = 'ring';
  ground.add(ring);
  const side = new THREE.Mesh(new THREE.CylinderGeometry(1, 0.82, 0.42, 72, 1, true), rimMat);
  side.position.y = -0.21;
  side.name = 'side';
  side.receiveShadow = true;
  ground.add(side);
  const under = new THREE.Mesh(new THREE.CircleGeometry(0.82, 48), rimMat);
  under.rotation.x = Math.PI / 2;
  under.position.y = -0.42;
  ground.add(under);
}
scene.add(ground);
function setGroundRadius(r: number): void {
  for (const ch of ground.children) {
    if (ch.name === 'top') ch.scale.setScalar(r);
    else if (ch.name === 'ring') ch.scale.setScalar(r);
    else if (ch.name === 'side') ch.scale.set(r, 1, r);
  }
  const shadowCam = sun.shadow.camera as THREE.OrthographicCamera;
  const s = Math.max(3, r * 1.15);
  shadowCam.left = -s;
  shadowCam.right = s;
  shadowCam.top = s;
  shadowCam.bottom = -s;
  shadowCam.updateProjectionMatrix();
  sun.target.position.set(0, 1, 0);
  sun.position.set(-s * 0.75, s * 1.4, s * 0.9);
}

let creatures: CreatureView[] = [];

const state = {
  anim: null as AnimName | null,
  dur: 0.8,
  loco: [0, 0] as [number, number],
  blight: 0,
  moonthief: null as MoonthiefOptions | null,
  reader: null as ReaderOptions | null,
  frozen: false,
  frozenT: 0,
};

let cameraYaw = yawParam;
const zoom = zoomParam;
const camTarget = new THREE.Vector3(0, 0.75, 0);
let camDist = 4.6;
let camHeight = 0.4;
let gameRadius = 0;

function setupCamera(single: boolean): void {
  if (portraitMode) {
    const lord = creatures[0]?.id === 'moonthief';
    const warden = creatures[0]?.id === 'caveWarden';
    const queen = creatures[0]?.id === 'frostQueen';
    const yaw = parseFloat(params.get('yaw') ?? (queen ? '0.36' : '0.42'));
    const elev = THREE.MathUtils.degToRad(parseFloat(params.get('elev') ?? '10'));
    const dist = parseFloat(params.get('dist') ?? (lord ? '9' : warden ? '7.4' : queen ? '8.2' : '10.2')) * zoom;
    cameraYaw = yaw;
    camTarget.set(
      parseFloat(params.get('tx') ?? '0'),
      parseFloat(params.get('ty') ?? (lord ? '3.25' : warden ? '2.8' : queen ? '2.35' : '2.18')),
      parseFloat(params.get('tz') ?? (warden ? '1.6' : queen ? '0.15' : '-0.3'))
    );
    camDist = dist * Math.cos(elev);
    camHeight = dist * Math.sin(elev);
    gameRadius = 0;
    return;
  }
  if (gameCam && single) {
    const c = creatures[0];
    const h = Math.max(...creatures.map((cr) => cr.height));
    const cols = creatures.length > 1 ? Math.min(creatures.length, 4) : 1;
    const width = creatures.length > 1 ? cols * Math.max(1.6, c.radius * 2.8) : h * 0.8;
    camTarget.set(0, h * 0.47, 0.12);
    // projection height of a vertical object at distance R is H*cos(elev)*f / R
    const elev = GAME_ELEV;
    const f = window.innerHeight / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5)));
    const rFor90 = ((h * Math.cos(elev) * f) / 90) * zoom;
    const rForWidth = ((width * f) / 700) * zoom;
    gameRadius = Math.max(rFor90, rForWidth) * gameZoom;
    camDist = gameRadius;
    camHeight = 0;
    return;
  }
  gameRadius = 0;
  if (single && creatures.length === 1) {
    const c = creatures[0];
    const isStag = c.id === 'meadowGuardian';
    const isWarden = c.id === 'caveWarden';
    const centerY = isStag ? 3.45 : isWarden ? 1.95 : c.height * 0.46;
    camTarget.set(0, centerY, isStag ? 0.45 : isWarden ? -0.15 : 0.15);
    camDist = c.height * (isStag ? 3.55 : isWarden ? 2.9 : 2.75) * zoom;
    camHeight = camDist * Math.tan(THREE.MathUtils.degToRad(18));
  } else if (!allMode && !lineupMode && creatures.length > 1) {
    const c = creatures[0];
    const n = creatures.length;
    const cols = Math.min(n, 4);
    const rows = Math.ceil(n / cols);
    const sx = Math.max(1.7, c.radius * 2.9);
    const sz = Math.max(1.6, c.radius * 2.6);
    camTarget.set(0, c.height * 0.42, (rows - 1) * sz * 0.2);
    camDist = Math.max(4.5, cols * sx * 1.4 + rows * sz * 0.5 + c.height * 1.5) * zoom;
    camHeight = camDist * Math.tan(THREE.MathUtils.degToRad(18));
  } else if (lineupMode) {
    if (forestLineup || archiveLineup) {
      camTarget.set(0, 1.9, 0);
      camDist = 13.4 * zoom;
      camHeight = 7.4 * zoom;
    } else if (pairMode) {
      camTarget.set(0, 2.35, 0.05);
      camDist = 15.2 * zoom;
      camHeight = 17.6 * zoom;
    } else if (frostLineup) {
      camTarget.set(-0.5, 2.05, -0.4);
      camDist = 19.6 * zoom;
      camHeight = 4.3 * zoom;
    } else if (emberLineup) {
      camTarget.set(-0.7, 2.2, -0.3);
      camDist = 18.4 * zoom;
      camHeight = 4.0 * zoom;
    } else {
      camTarget.set(-0.75, 2.25, -0.25);
      camDist = 15.8 * zoom;
      camHeight = 3.5 * zoom;
    }
  } else {
    camTarget.set(-0.7, 1.9, -0.3);
    camDist = 21 * zoom;
    camHeight = 3.3 * zoom;
  }
}

function updateCamera(): void {
  const cy = Math.cos(cameraYaw);
  const sy = Math.sin(cameraYaw);
  if (gameRadius > 0) {
    const el = GAME_ELEV;
    const ce = Math.cos(el),
      se = Math.sin(el);
    camera.position.set(
      camTarget.x + sy * ce * gameRadius,
      camTarget.y + se * gameRadius,
      camTarget.z + cy * ce * gameRadius
    );
  } else {
    camera.position.set(camTarget.x + sy * camDist, camTarget.y + camHeight, camTarget.z + cy * camDist);
  }
  camera.lookAt(camTarget);
}

const hud = document.getElementById('hud')!;

function applyStateToCreatures(): void {
  for (const c of creatures) {
    c.setBlight(state.blight);
    c.setLocomotion(state.loco[0], state.loco[1]);
    if (state.moonthief) setMoonthief(c, state.moonthief);
    if (state.reader) setReader(c, state.reader);
    if (state.anim) c.play(state.anim, state.dur);
    else c.stopAnim();
  }
}

function stepSim(t: number): void {
  const dt = 1 / 60;
  let remaining = t;
  while (remaining > 1e-6) {
    const s = Math.min(dt, remaining);
    for (const c of creatures) c.update(s);
    remaining -= s;
  }
}

function resetCreatures(): void {
  for (const c of creatures) c.dispose();
  if (lineupMode) {
    creatures = LINEUP_IDS.map((id) => createCreature(id));
  } else if (allMode) {
    creatures = CREATURE_IDS.map((id) => createCreature(id));
  } else {
    const n = countParam;
    creatures = Array.from({ length: n }, () => createCreature(idParam));
  }
  for (const c of creatures) scene.add(c.root);
}

function layoutCreatures(): void {
  if (creatures.length === 1) {
    creatures[0].root.position.set(0, 0, 0);
    creatures[0].root.rotation.y = 0;
    return;
  }
  if (lineupMode) {
    const spots: Record<string, [number, number, number]> = pairMode
      ? {
          caveWarden: [-2.6, 0, -0.2],
          moonthief: [-2.6, 0, 0],
          frostQueen: [2.5, 0, 0.15],
          reader: [2.6, 0, 0],
        }
      : archiveLineup
        ? {
            cinderKit: [-4.9, 0, 2.2],
            duskpaw: [-2.9, 0, 2.9],
            quillcoil: [-0.9, 0, 3.0],
            glyphstone: [1.4, 0, 3.0],
            foldwing: [4.1, 0, 2.5],
            moonthief: [-2.9, 0, -1.8],
            reader: [2.6, 0, -1.6],
          }
        : forestLineup
          ? {
              cinderKit: [-5.0, 0, 1.9],
              duskpaw: [-3.0, 0, 2.6],
              glinthare: [-1.0, 0, 2.9],
              lunadust: [1.1, 0, 2.9],
              briarfang: [3.2, 0, 2.5],
              moonthief: [2.6, 0, -1.7],
              frostQueen: [-2.7, 0, -1.7],
            }
          : frostLineup
            ? {
                cometPup: [-5.0, 0, 1.5],
                foxfire: [-3.3, 0, 2.2],
                glinthare: [-1.6, 0, 2.7],
                hushowl: [0.1, 0, 2.8],
                mammoss: [2.1, 0, 2.2],
                emberTitan: [3.4, 0, -1.2],
                frostQueen: [-3.0, 0, -1.4],
              }
            : emberLineup
              ? {
                  cinderKit: [-5.4, 0, 2.0],
                  honeyguard: [-3.5, 0, 2.5],
                  foxfire: [-1.6, 0, 2.2],
                  basaltusk: [0.3, 0, 2.7],
                  kettletoad: [2.1, 0, 2.2],
                  caveWarden: [-3.6, 0, -2.4],
                  emberTitan: [1.4, 0, -2.7],
                }
              : {
                  cinderKit: [-4.35, 0, 1.55],
                  driftshell: [-2.45, 0, 1.85],
                  geodig: [-0.4, 0, 1.65],
                  pingwing: [1.45, 0, 1.85],
                  meadowGuardian: [-3.55, 0, -2.45],
                  caveWarden: [2.55, 0, -2.0],
                };
    for (const c of creatures) {
      const p = spots[c.id] ?? [0, 0, 0];
      c.root.position.set(p[0], p[1], p[2]);
      c.root.rotation.y = 0;
    }
    return;
  }
  if (!allMode) {
    const c = creatures[0];
    const n = creatures.length;
    const cols = Math.min(n, 4);
    const rows = Math.ceil(n / cols);
    const sx = Math.max(1.7, c.radius * 2.9);
    const sz = Math.max(1.6, c.radius * 2.6);
    for (let i = 0; i < n; i++) {
      const col = i % cols;
      const row = Math.floor(i / cols);
      creatures[i].root.position.set((col - (cols - 1) / 2) * sx, 0, (row - (rows - 1) / 2) * sz);
      creatures[i].root.rotation.y = 0;
    }
    return;
  }
  const layout: Record<string, [number, number, number]> = {
    cinderKit: [-5.2, 0, -2.0],
    rippleDrake: [-3.1, 0, -2.0],
    meadowGuardian: [-0.2, 0, -2.8],
    honeyguard: [2.8, 0, -1.6],
    cometPup: [-4.4, 0, 2.3],
    fernhop: [-2.1, 0, 2.5],
    zephyrPip: [0.3, 0, 2.4],
    driftshell: [5.2, 0, 0.6],
    geodig: [4.0, 0, 3.1],
    pingwing: [2.0, 0, 4.1],
    caveWarden: [-4.9, 0, 5.6],
    glinthare: [-3.4, 0, 4.2],
    hushowl: [0.6, 0, 5.0],
    mammoss: [3.6, 0, 4.6],
    frostQueen: [5.2, 0, -2.0],
    duskpaw: [-6.6, 0, 0.4],
    lunadust: [-1.4, 0, 6.2],
    briarfang: [6.6, 0, 2.4],
    moonthief: [3.0, 0, -5.4],
    quillcoil: [-6.4, 0, 2.8],
    glyphstone: [6.4, 0, 4.6],
    foldwing: [2.6, 0, 6.4],
    reader: [-3.0, 0, -5.8],
  };
  for (const c of creatures) {
    const p = layout[c.id] ?? [0, 0, 0];
    c.root.position.set(p[0], p[1], p[2]);
    c.root.rotation.y = 0;
  }
}

function updateHud(): void {
  if (creatures.length === 0) {
    hud.innerHTML = `<b>${lineupMode ? 'Lineup' : allMode ? 'All creatures' : idParam}</b><br>loading…`;
    return;
  }
  if (lineupMode) {
    hud.innerHTML = `<b>Lineup</b><br>${state.anim ? state.anim : state.loco[0] > 0 ? 'run' : 'idle'}`;
  } else if (allMode) {
    hud.innerHTML = `<b>All creatures</b><br>${state.anim ? state.anim : state.loco[0] > 0 ? 'run' : 'idle'}${state.frozen ? ` · frozen ${state.frozenT.toFixed(2)}s` : ''}`;
  } else {
    const c = creatures[0];
    const suffix = creatures.length > 1 ? ` ×${creatures.length}` : '';
    hud.innerHTML = `<b>${c.id}${suffix}</b><br>${state.anim ? state.anim : state.loco[0] > 0 ? 'run' : 'idle'}${state.frozen ? ` · frozen ${state.frozenT.toFixed(2)}s` : ''}`;
  }
}

function freeze(tSeconds: number): void {
  state.frozen = true;
  state.frozenT = tSeconds;
  resetCreatures();
  layoutCreatures();
  applyStateToCreatures();
  stepSim(tSeconds);
  updateHud();
  renderer.render(scene, camera);
}

const viewApi = {
  setYaw(rad: number): void {
    cameraYaw = rad;
    updateCamera();
    renderer.render(scene, camera);
  },
  play(anim: AnimName, durationSec?: number): void {
    state.anim = anim;
    state.dur = durationSec ?? ANIM_DURATIONS[anim] ?? 0.8;
    if (state.frozen) {
      state.frozen = false;
      state.frozenT = 0;
      resetCreatures();
      applyStateToCreatures();
      layoutCreatures();
    } else {
      for (const c of creatures) c.play(state.anim, state.dur);
    }
    updateHud();
  },
  setLocomotion(speed: number, turn = 0): void {
    state.loco = [speed, turn];
    for (const c of creatures) c.setLocomotion(speed, turn);
    if (state.frozen) {
      const t = state.frozenT;
      freeze(t);
    }
    updateHud();
  },
  setBlight(amount: number): void {
    state.blight = amount;
    for (const c of creatures) c.setBlight(amount);
    renderer.render(scene, camera);
  },
  setBlightAt(index: number, amount: number): void {
    if (creatures[index]) creatures[index].setBlight(amount);
    renderer.render(scene, camera);
  },
  freeze,
  stopAnim(): void {
    state.anim = null;
    for (const c of creatures) c.stopAnim();
    updateHud();
  },
  setDissolve(amount: number): void {
    for (const c of creatures) c.setDissolve(amount);
    renderer.render(scene, camera);
  },
  setOutline(color: number | null): void {
    for (const c of creatures) c.setOutline(color);
    renderer.render(scene, camera);
  },
  setLighting(mode: 'day' | 'cave' | 'ember' | 'frost' | 'forest' | 'archive'): void {
    applyLighting(mode);
    renderer.render(scene, camera);
  },
  setPlates(lit: number): void {
    for (const c of creatures) setCreaturePlates(c, lit);
    renderer.render(scene, camera);
  },
  setFurnace(heat: number, door: number): void {
    for (const c of creatures) setCreatureFurnace(c, heat, door);
    for (const c of creatures) c.update(0);
    renderer.render(scene, camera);
  },
  setQueen(opts: { crown?: number; eyes01?: number; stillness01?: number }): void {
    for (const c of creatures) setQueen(c, opts);
    for (const c of creatures) c.update(0);
    renderer.render(scene, camera);
  },
  setMoonthief(opts: MoonthiefOptions): void {
    state.moonthief = { ...state.moonthief, ...opts };
    for (const c of creatures) setMoonthief(c, opts);
    for (const c of creatures) c.update(0);
    renderer.render(scene, camera);
  },
  setReader(opts: ReaderOptions): void {
    state.reader = { ...state.reader, ...opts };
    for (const c of creatures) setReader(c, opts);
    for (const c of creatures) c.update(0);
    renderer.render(scene, camera);
  },
  /** Jumps to a moment of an animation, or of standing and running. */
  pose(name: AnimName | 'idle' | 'run', seconds: number): void {
    state.anim = name === 'idle' || name === 'run' ? null : name;
    state.dur = state.anim ? ANIM_DURATIONS[state.anim] : 0.8;
    state.loco = [name === 'run' ? 1 : 0, 0];
    freeze(seconds);
  },
  setGameCamera(on: boolean): void {
    gameCam = on;
    setupCamera(!allMode);
    updateCamera();
    renderer.render(scene, camera);
  },
  step(dt: number): void {
    for (const c of creatures) c.update(dt);
    renderer.render(scene, camera);
  },
  flash(color: number, seconds: number): void {
    for (const c of creatures) c.flash(color, seconds);
  },
  getInfo(): unknown {
    return {
      ids: creatures.map((c) => c.id),
      frozen: state.frozen,
      frozenT: state.frozenT,
      anim: state.anim,
      loco: state.loco,
      camera: gameCam ? 'game' : 'studio',
    };
  },
  stats(): unknown {
    return {
      drawCalls: renderer.info.render.calls,
      triangles: renderer.info.render.triangles,
      geometries: renderer.info.memory.geometries,
      textures: renderer.info.memory.textures,
      speciesResources: speciesResourceCount(),
      creatures: creatures.length,
    };
  },
  measure(): unknown {
    renderer.render(scene, camera);
    const callsWith = renderer.info.render.calls;
    const trisWith = renderer.info.render.triangles;
    const vis = creatures.map((c) => c.root.visible);
    for (const c of creatures) c.root.visible = false;
    renderer.render(scene, camera);
    const callsWithout = renderer.info.render.calls;
    const trisWithout = renderer.info.render.triangles;
    for (let i = 0; i < creatures.length; i++) creatures[i].root.visible = vis[i];
    renderer.render(scene, camera);
    const frames = 30;
    const t0 = performance.now();
    for (let f = 0; f < frames; f++) {
      for (let i = 0; i < creatures.length; i++) creatures[i].update(1 / 60);
    }
    const updateMs = (performance.now() - t0) / frames;
    return {
      creatures: creatures.length,
      creatureDrawCalls: callsWith - callsWithout,
      creatureTriangles: trisWith - trisWithout,
      totalDrawCalls: callsWith,
      updateMsPerFrame: Number(updateMs.toFixed(4)),
      speciesResources: speciesResourceCount(),
    };
  },
  clear(): void {
    for (const c of creatures) c.dispose();
    creatures = [];
    updateHud();
    renderer.render(scene, camera);
  },
  getBoneWorld(name: string, index = 0): [number, number, number] | null {
    const c = creatures[index];
    if (!c) return null;
    let found: [number, number, number] | null = null;
    c.root.updateWorldMatrix(true, true);
    c.root.traverse((o) => {
      if (o.name === name && (o as THREE.Bone).isBone) {
        const v = new THREE.Vector3();
        o.getWorldPosition(v);
        found = [v.x, v.y, v.z];
      }
    });
    return found;
  },
  getMinY(index = 0): number | null {
    const info = this.getLowestInfo(index);
    return info ? info[0] : null;
  },
  getLowestInfo(index = 0): [number, number, number, number, number, number, number] | null {
    const c = creatures[index];
    if (!c) return null;
    c.root.updateMatrixWorld(true);
    let best: [number, number, number, number, number, number, number] | null = null;
    const v = new THREE.Vector3();
    c.root.traverse((o) => {
      const mesh = o as THREE.SkinnedMesh;
      if (!mesh.isSkinnedMesh) return;
      const u = (mesh.material as THREE.ShaderMaterial).uniforms;
      if (!u || !u.uHeight) return;
      mesh.skeleton.update();
      const pos = mesh.geometry.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < pos.count; i++) {
        const bx = pos.getX(i),
          by = pos.getY(i),
          bz = pos.getZ(i);
        v.fromBufferAttribute(pos, i);
        mesh.applyBoneTransform(i, v);
        mesh.localToWorld(v);
        if (!best || v.y < best[0]) best = [v.y, v.x, v.y, v.z, bx, by, bz];
      }
    });
    return best;
  },
};
declare global {
  interface Window {
    __view: typeof viewApi;
  }
}
window.__view = viewApi;

function applyGroundOverride(): void {
  if (groundOverride === null) return;
  const c = new THREE.Color(groundOverride);
  const rim = c.clone().multiplyScalar(0.72);
  const ring = c.clone().multiplyScalar(0.9);
  grassMat.color.copy(c);
  rimMat.color.copy(rim);
  ringMat.color.copy(ring);
}

function applyLighting(mode: 'day' | 'cave' | 'ember' | 'frost' | 'forest' | 'archive'): void {
  setCreatureLighting(mode);
  const fog = scene.fog as THREE.Fog;
  if (mode === 'archive') {
    scene.background = new THREE.Color(0x3f9fa4);
    fog.color.setHex(0x7fc8c6);
    fog.near = 28;
    fog.far = 85;
    grassMat.color.setHex(0xa9ab98);
    rimMat.color.setHex(0x5f8a86);
    ringMat.color.setHex(0x9ba594);
    grassMat.emissive.setHex(0x000000);
    sun.color.setHex(0xfff0cf);
    sun.intensity = 2.5;
    hemi.color.setHex(0x9fe4e0);
    hemi.groundColor.setHex(0xffe6bc);
    hemi.intensity = 1.0;
    applyGroundOverride();
    return;
  }
  if (mode === 'forest') {
    scene.background = new THREE.Color(0x4f7178);
    fog.color.setHex(0x86a8a4);
    fog.near = 28;
    fog.far = 85;
    grassMat.color.setHex(0x6d8c80);
    rimMat.color.setHex(0x43605c);
    ringMat.color.setHex(0x64837a);
    grassMat.emissive.setHex(0x000000);
    sun.color.setHex(0xeef3fa);
    sun.intensity = 2.2;
    hemi.color.setHex(0x9cc4bf);
    hemi.groundColor.setHex(0xf0a860);
    hemi.intensity = 0.95;
    applyGroundOverride();
    return;
  }
  if (mode === 'frost') {
    scene.background = makeFrostSkyTexture();
    fog.color.setHex(0xc4c0e4);
    fog.near = 28;
    fog.far = 85;
    grassMat.color.setHex(0x9cadd0);
    rimMat.color.setHex(0x7c8db8);
    ringMat.color.setHex(0x8fa2c8);
    grassMat.emissive.setHex(0x000000);
    sun.color.setHex(0xffd0a4);
    sun.intensity = 2.3;
    hemi.color.setHex(0xaebcff);
    hemi.groundColor.setHex(0x9fa4ec);
    hemi.intensity = 1.0;
    applyGroundOverride();
    return;
  }
  if (mode === 'cave') {
    scene.background = makeCaveSkyTexture();
    fog.color.setHex(0x101a2c);
    fog.near = 28;
    fog.far = 85;
    grassMat.color.setHex(0x2f4a4e);
    rimMat.color.setHex(0x1c2f36);
    ringMat.color.setHex(0x28414a);
    grassMat.emissive.setHex(0x000000);
    sun.color.setHex(0xa9c2f2);
    sun.intensity = 1.5;
    hemi.color.setHex(0x46d6cf);
    hemi.groundColor.setHex(0x7b62ff);
    hemi.intensity = 0.8;
  } else if (mode === 'ember') {
    scene.background = makeEmberSkyTexture();
    fog.color.setHex(0x2a151a);
    fog.near = 26;
    fog.far = 80;
    grassMat.color.setHex(0x3b3038);
    rimMat.color.setHex(0x211923);
    ringMat.color.setHex(0x4d3a37);
    grassMat.emissive.setHex(0x0d0709);
    sun.color.setHex(0xffc39a);
    sun.intensity = 2.2;
    hemi.color.setHex(0x9a6ee0);
    hemi.groundColor.setHex(0xc47a9e);
    hemi.intensity = 0.95;
  } else {
    scene.background = makeSkyTexture();
    fog.color.setHex(0xffd9b8);
    fog.near = 28;
    fog.far = 85;
    grassMat.color.setHex(0x7bc950);
    rimMat.color.setHex(0x2f8f6b);
    ringMat.color.setHex(0x5ab04a);
    grassMat.emissive.setHex(0x000000);
    sun.color.setHex(0xffe2b0);
    sun.intensity = 2.7;
    hemi.color.setHex(0xa9b8ff);
    hemi.groundColor.setHex(0xffc9a0);
    hemi.intensity = 1.15;
  }
  applyGroundOverride();
}

async function boot(): Promise<void> {
  if (!lineupMode && !allMode && !CREATURE_IDS.includes(idParam)) {
    hud.textContent = `Unknown creature id: ${idParam}`;
    return;
  }
  if (lineupMode) {
    await ensureCreatures(LINEUP_IDS);
    setGroundRadius(
      pairMode ? 9.2 : forestLineup || archiveLineup ? 16 : frostLineup ? 10.6 : emberLineup ? 10.2 : 8.4
    );
  } else if (allMode) {
    await ensureCreatures(CREATURE_IDS);
    setGroundRadius(7.6);
  } else {
    await ensureCreature(idParam);
  }
  resetCreatures();
  layoutCreatures();
  if (params.get('silhouette') === '1') {
    const grey = new THREE.MeshBasicMaterial({ color: 0x9aa4b4 });
    for (const c of creatures) {
      c.root.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).material = grey;
      });
    }
  }
  if (!allMode && !forestLineup && !archiveLineup && !lordPair) {
    const c = creatures[0];
    const isStag = c.id === 'meadowGuardian';
    const spread =
      creatures.length > 1
        ? Math.max(1.7, c.radius * 2.9) * Math.ceil(creatures.length / Math.min(creatures.length, 4)) * 0.62
        : 0;
    setGroundRadius(Math.max(isStag ? 5.8 : Math.max(2.8, c.height * 1.9), spread + c.radius * 2));
  }
  setupCamera(!allMode);
  updateCamera();
  if (animParam) {
    if (animParam === 'run') {
      state.loco = [1, 0];
    } else if (animParam === 'idle') {
      state.loco = [0, 0];
    } else if (animParam in ANIM_DURATIONS) {
      state.anim = animParam as AnimName;
      state.dur = ANIM_DURATIONS[state.anim];
    }
  }
  applyStateToCreatures();
  if (params.has('blight')) state.blight = parseFloat(params.get('blight')!);
  applyStateToCreatures();
  const lightingParam = params.get('lighting');
  if (
    lightingParam === 'cave' ||
    lightingParam === 'ember' ||
    lightingParam === 'frost' ||
    lightingParam === 'forest' ||
    lightingParam === 'archive'
  )
    applyLighting(lightingParam);
  else applyGroundOverride();
  if (params.has('plates')) {
    const v = parseFloat(params.get('plates')!);
    for (const c of creatures) setCreaturePlates(c, v);
  }
  if (params.has('furnace')) {
    const [heat, door] = params.get('furnace')!.split(',').map(Number);
    for (const c of creatures)
      setCreatureFurnace(c, Number.isFinite(heat) ? heat : 0.5, Number.isFinite(door) ? door : 0);
  }
  if (params.has('queen')) {
    const [crown, eyes01, stillness01] = params.get('queen')!.split(',').map(Number);
    for (const c of creatures)
      setQueen(c, {
        crown: Number.isFinite(crown) ? crown : 3,
        eyes01: Number.isFinite(eyes01) ? eyes01 : 0,
        stillness01: Number.isFinite(stillness01) ? stillness01 : 0.7,
      });
  }
  if (params.has('reader')) {
    const [eyes01, book01, ink01, words] = params.get('reader')!.split(',').map(Number);
    state.reader = { eyes01, book01, ink01, words };
    for (const c of creatures) setReader(c, state.reader);
  }
  if (params.has('moonthief')) {
    const [moon01, gaze01, flowers01, double01] = params.get('moonthief')!.split(',').map(Number);
    state.moonthief = {
      moon01: Number.isFinite(moon01) ? moon01 : 1,
      gaze01: Number.isFinite(gaze01) ? gaze01 : 0,
      flowers01: Number.isFinite(flowers01) ? flowers01 : 0,
      double01: Number.isFinite(double01) ? double01 : 0,
    };
    for (const c of creatures) setMoonthief(c, state.moonthief);
  }
  if (portraitMode) {
    hud.style.display = 'none';
    ground.visible = false;
    scene.background = null;
    scene.fog = null;
    renderer.setClearColor(0x000000, 0);
    renderer.shadowMap.enabled = false;
    sun.castShadow = false;
    document.documentElement.style.background = 'transparent';
    document.body.style.background = 'transparent';
  }
  updateHud();

  // initial settling step so first frame is posed
  stepSim(0.016);

  const clock = new THREE.Clock();
  function frame(): void {
    requestAnimationFrame(frame);
    const dt = Math.min(clock.getDelta(), 0.05);
    if (!state.frozen) {
      for (const c of creatures) c.update(dt);
      updateHud();
    }
    renderer.render(scene, camera);
  }
  frame();
}

window.addEventListener('resize', () => {
  renderer.setSize(window.innerWidth, window.innerHeight);
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  if (creatures.length > 0) {
    setupCamera(!allMode);
    updateCamera();
  }
});

boot().catch((err) => {
  console.error(err);
  hud.textContent = String(err);
});
