import * as THREE from 'three';
import type { Game } from '../game/sim.ts';
import type { CavesRule } from '../game/caves/rule.ts';
import type { EnemyState, HeroState } from '../game/entities.ts';
import { createCavesViews } from '../view/caves.ts';
import { createKitViews } from '../view/kits.ts';
import { createCrystalStair } from '../view/stair.ts';
import { createVfx, type VfxSystemFull } from '../vfx/index.ts';
import { createCavesWorld, getCavesWorldDev } from '../world/caves/world.ts';
import { CAVE_ISLET_DEFS, CAVES_CRYSTALS, CAVES_ECHO } from '../world/caves/layout.ts';
import { createWorld, getWorldDev } from '../world/index.ts';
import { ISLET_DEFS } from '../world/layout.ts';
import { CAVE_KITS } from '../game/caves/kits.ts';
import type { KitVisual } from '../game/caves/kits.ts';
import { RULE_TUNING } from '../game/caves/tuning-rule.ts';
import { TUNING } from '../game/tuning.ts';
import type { WorldView } from '../core/contracts.ts';

const params = new URLSearchParams(location.search);
const quality: 'high' | 'low' = params.get('quality') === 'low' ? 'low' : 'high';
const mode = params.get('view') ?? 'overview';
const usedParam = params.get('used') === '1';
const holdParam = Math.max(0, Math.min(1, Number(params.get('hold') ?? 0) || 0));
const freezeParam = params.get('freeze');
const freezeT = freezeParam !== null && freezeParam !== '' ? Math.max(0, Number(freezeParam) || 0) : null;
const caveMode = mode !== 'kits' && mode !== 'stair';
const meadowIslet = 4;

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

// --- world ---
let world: WorldView;
let caveIslet = 0;
const focus = new THREE.Vector3();
let zoom = 1;
if (caveMode) {
  caveIslet = mode === 'echo' ? 0 : 1;
  world = createCavesWorld(quality);
  const def = CAVE_ISLET_DEFS[caveIslet]!;
  if (mode === 'echo') focus.set(CAVES_ECHO.x * 0.45, 0, CAVES_ECHO.z * 0.86);
  else focus.set(def.x, 0, def.z);
  zoom = caveIslet === 4 ? 1.35 : 1;
} else {
  world = createWorld(quality);
  const def = ISLET_DEFS[meadowIslet]!;
  focus.set(def.x, 0, def.z);
  zoom = meadowIslet === 4 ? 1.35 : 1;
}
scene.add(world.root);
const worldDev = caveMode ? getCavesWorldDev(world) : null;
if (worldDev) worldDev.forceBloom(caveIslet, caveIslet === 0 ? 1 : 0.35);
if (!caveMode) getWorldDev(world)?.forceBloom(4, 1);

const vfx: VfxSystemFull = createVfx();
vfx.setGround((x, z) => world.heightAt(x, z));
scene.add(vfx.root);

// --- camera ---
let freeCam = false;
const freePos = new THREE.Vector3();
const freeTarget = new THREE.Vector3();
const camParam = params.get('cam');
if (camParam) {
  const n = camParam.split(',').map(Number);
  if (n.length >= 6 && n.slice(0, 6).every((v) => Number.isFinite(v))) {
    freeCam = true;
    freePos.set(n[0]!, n[1]!, n[2]!);
    freeTarget.set(n[3]!, n[4]!, n[5]!);
    camera.fov = n.length > 6 && Number.isFinite(n[6]) ? n[6]! : 34;
  }
}
const worldFocus = new THREE.Vector3();
function placeCamera(): void {
  if (freeCam) {
    camera.position.copy(freePos);
    camera.lookAt(freeTarget);
    worldFocus.copy(freeTarget);
  } else {
    camera.position.set(focus.x, focus.y + 18.5 * zoom, focus.z + 15.5 * zoom);
    camera.lookAt(focus);
    worldFocus.copy(focus);
  }
  camera.updateProjectionMatrix();
}
placeCamera();

// --- stub game ---
interface Stub {
  game: Game;
  update(dt: number): void;
}

function stubHero(x: number, z: number, extra: Record<string, unknown> = {}): HeroState {
  return {
    index: 0,
    id: 'cinderKit',
    name: 'Cinder Kit',
    element: 'fire',
    hp: 110,
    maxHp: 110,
    speed: 7,
    radius: 0.45,
    height: 1.5,
    x,
    y: 0,
    z,
    yaw: 0,
    active: true,
    down: false,
    leapKind: null,
    leapT: 0,
    leapDur: 0,
    dashKind: null,
    dashT: 0,
    ...extra,
  } as unknown as HeroState;
}

function stubGame(
  islet: number,
  crystals: { x: number; z: number; islet: number; lit: number; flashSeq: number }[],
  stalactites: { x: number; z: number; t: number; warn: boolean; fallen: boolean }[],
  curio: {
    kind: 'pool' | 'nest' | null;
    x: number;
    z: number;
    islet: number;
    prompt: string;
    progress: number;
    used: boolean;
  },
  heroes: HeroState[],
  enemies: EnemyState[],
  boons: string[],
  activeIndex = 0
): Stub {
  const game = {
    mode: 'playing',
    time: 0,
    islet,
    activeIndex,
    heroes,
    enemies,
    assists: [],
    projectiles: [],
    kits: { visuals: [] as KitVisual[] },
    boons: new Set(boons),
    vfx,
    rule: {
      crystals,
      stalactites,
      lights: [],
      curio,
      litCrystalAt: () => false,
      snuffAll: () => {},
      rain: () => {},
      unlitCrystalNear: () => null,
      onReaction: () => {},
      onPerfectDodge: () => {},
      onHeavySlam: () => {},
      onArenaCleared: () => {},
      reset: () => {},
      update: () => {},
      curioInteraction: () => {},
      damageCrystalsAt: () => {},
    } as unknown as CavesRule,
  } as unknown as Game;
  const crystalList = crystals;
  let flashT = 0;
  return {
    game,
    update(dt: number): void {
      (game as unknown as { time: number }).time += dt;
      const projectiles = (game as unknown as { projectiles: { t: number; dead: boolean }[] }).projectiles;
      if (projectiles) {
        for (const p of projectiles) {
          p.t += dt;
          if (p.t > 0.35) p.dead = true;
        }
      }
      flashT += dt;
      if (mode === 'overview' && crystalList.length > 1 && flashT > 2.6) {
        flashT = 0;
        crystalList[1]!.flashSeq++;
      }
    },
  };
}

function friendlyDecal(x: number, z: number, radius: number, color: number, progress = 1): void {
  const t = vfx.telegraph({ kind: 'circle', x, z, radius }, false, color);
  t.setProgress(progress);
}
function hostileDecal(x: number, z: number, radius: number, progress: number): void {
  const t = vfx.telegraph({ kind: 'circle', x, z, radius }, true);
  t.setProgress(progress);
}

let stub: Stub | null = null;
let stair: ReturnType<typeof createCrystalStair> | null = null;
let cavesViews: ReturnType<typeof createCavesViews> | null = null;
let kitViews: ReturnType<typeof createKitViews> | null = null;
let stairPos = { x: 0, z: 0 };

const def1 = CAVE_ISLET_DEFS[1]!;
const c1 = { x: def1.x, z: def1.z };

if (mode === 'overview' || mode === 'stalactites') {
  const crystals = CAVES_CRYSTALS[1]!.map((s, i) => ({
    x: s.x,
    z: s.z,
    islet: 1,
    lit: i === 0 ? 0 : i === 1 ? 0.84 : i === 2 ? 0.44 : 0.12,
    flashSeq: 1,
  }));
  const stal =
    mode === 'overview'
      ? [
          { x: c1.x - 1.9, z: c1.z - 1.2, t: 0.34, warn: true, fallen: false },
          { x: c1.x + 0.2, z: c1.z + 2.6, t: 0.99, warn: true, fallen: false },
          { x: c1.x + 2.2, z: c1.z + 0.4, t: 1.31, warn: false, fallen: true },
        ]
      : [
          { x: c1.x - 2.4, z: c1.z + 0.2, t: 0.3, warn: true, fallen: false },
          { x: c1.x, z: c1.z + 2.2, t: 0.98, warn: true, fallen: false },
          { x: c1.x + 2.5, z: c1.z + 0.1, t: 1.32, warn: false, fallen: true },
          { x: c1.x - 1.5, z: c1.z - 2.3, t: 1.52, warn: false, fallen: true },
        ];
  for (const s of stal) {
    if (s.warn) hostileDecal(s.x, s.z, RULE_TUNING.stalactite.radius, s.t / RULE_TUNING.stalactite.warnTime);
  }
  const hero = stubHero(c1.x - 0.2, c1.z + 0.5);
  stub = stubGame(
    1,
    crystals,
    stal,
    {
      kind: 'pool',
      x: c1.x + 1.7,
      z: c1.z - 3.7,
      islet: 1,
      prompt: '',
      progress: 0,
      used: false,
    },
    [hero],
    [],
    mode === 'overview' ? ['lanternHeart'] : []
  );
} else if (mode === 'pool' || mode === 'nest') {
  const hero = stubHero(c1.x - 1.8, c1.z + 1.8);
  stub = stubGame(
    1,
    [],
    [],
    {
      kind: mode,
      x: c1.x,
      z: c1.z,
      islet: 1,
      prompt: '',
      progress: holdParam,
      used: usedParam,
    },
    [hero],
    [],
    []
  );
} else if (mode === 'echo') {
  const nx = Math.cos(CAVES_ECHO.angle);
  const nz = Math.sin(CAVES_ECHO.angle);
  const far = params.get('far') === '1';
  const hx = far ? CAVES_ECHO.x - nx * 7.5 : CAVES_ECHO.x + nx * 1.9;
  const hz = far ? CAVES_ECHO.z - nz * 7.5 : CAVES_ECHO.z + nz * 1.9;
  const hero = stubHero(hx, hz);
  stub = stubGame(
    0,
    [{ x: CAVES_CRYSTALS[0]![0]!.x, z: CAVES_CRYSTALS[0]![0]!.z, islet: 0, lit: 0.8, flashSeq: 1 }],
    [],
    { kind: null, x: 0, z: 0, islet: -1, prompt: '', progress: 0, used: false },
    [hero],
    [],
    []
  );
} else if (mode === 'kits') {
  const f = focus;
  const h0 = stubHero(f.x - 1.2, f.z + 0.2);
  const h1 = stubHero(f.x + 2.0, f.z - 2.2, { index: 1, leapKind: 'burrow', leapT: 0.4, leapDur: 0.9 });
  const enemy = {
    id: 501,
    wild: 'geodig',
    name: 'Geodig',
    x: f.x - 3.6,
    z: f.z - 1.8,
    y: 0,
    radius: 0.65,
    height: 1.3,
    hp: 100,
    maxHp: 105,
    state: 'charge',
    attackKind: 'burrow',
    graceT: 1,
    down: false,
    elite: false,
  } as unknown as EnemyState;
  const heroZ = f.z + 0.2;
  const heroX = f.x - 1.2;
  friendlyDecal(heroX, heroZ, CAVE_KITS.tidalShell.bubbleRadius, 0x3b9cf6);
  hostileDecal(heroX + 0.2, heroZ - 0.1, 1.9, 0.48);
  hostileDecal(f.x + 3.3, f.z + 0.6, 1.9, 0.35);
  friendlyDecal(f.x + 1.6, f.z + 1.6, CAVE_KITS.geode.visualRadius, 0xffd15c);
  friendlyDecal(f.x - 2.8, f.z + 1.4, TUNING.assist.geodig.radius, 0xffd15c, 0.72);
  stub = stubGame(
    4,
    [],
    [],
    { kind: null, x: 0, z: 0, islet: -1, prompt: '', progress: 0, used: false },
    [h0, h1],
    [enemy],
    []
  );
  (stub.game.projectiles as unknown[]).push({
    id: 1,
    kind: 'shard',
    dead: false,
    x: f.x + 1.6,
    y: 1,
    z: f.z + 1.6,
    t: 0.02,
  });
  const allyX = f.x - 2.8;
  const allyZ = f.z + 1.4;
  const kitList = (stub.game as unknown as { kits: { visuals: KitVisual[] } }).kits.visuals;
  kitList.push(
    {
      kind: 'geode',
      x: f.x + 1.6,
      z: f.z + 1.6,
      radius: CAVE_KITS.geode.visualRadius,
      remaining: 0.75,
      hits: 0,
      strength: 0,
      flashSeq: 0,
      phase: 0,
    },
    {
      kind: 'tidalShell',
      x: heroX,
      z: heroZ,
      radius: CAVE_KITS.tidalShell.bubbleRadius,
      remaining: 1,
      hits: 0,
      strength: 1,
      flashSeq: 0,
      phase: 0,
    },
    {
      kind: 'burrowHero',
      x: h1.x,
      z: h1.z,
      radius: CAVE_KITS.burrow.radius,
      remaining: 1 - 0.4 / 0.9,
      hits: 0,
      strength: 1.0,
      flashSeq: 0,
      phase: 1 * 2.17 + 0.5,
    },
    {
      kind: 'burrowEnemy',
      x: enemy.x,
      z: enemy.z,
      radius: enemy.radius,
      remaining: 1,
      hits: 0,
      strength: 1.05,
      flashSeq: 0,
      phase: enemy.id * 1.37,
    },
    {
      kind: 'burrowAlly',
      x: allyX,
      z: allyZ,
      radius: TUNING.assist.geodig.radius,
      remaining: 0.28,
      hits: 0,
      strength: 1.35,
      flashSeq: 0,
      phase: Math.floor((allyX + allyZ) * 0.5) * 0.7,
    }
  );
} else {
  // stair
  stairPos = { x: focus.x + 1.6, z: focus.z + 2.0 };
  stub = stubGame(
    4,
    [],
    [],
    { kind: null, x: 0, z: 0, islet: -1, prompt: '', progress: 0, used: false },
    [stubHero(focus.x, focus.z)],
    [],
    []
  );
}

const viewDeps = { scene, world, quality };
if (caveMode) cavesViews = createCavesViews(viewDeps);
if (mode === 'kits') kitViews = createKitViews(viewDeps);
if (mode === 'stair') {
  stair = createCrystalStair(viewDeps);
  stair.open(stairPos.x, stairPos.z);
  if (freezeT !== null) {
    const steps = Math.ceil(freezeT / (1 / 60));
    for (let i = 0; i < steps; i++) stair.update(1 / 60);
  }
}

let time = 0;
let frameCount = 0;
function simulate(dt: number): void {
  time += dt;
  if (stub) stub.update(dt);
  placeCamera();
  world.update(dt, worldFocus);
  if (cavesViews && stub) cavesViews.sync(stub.game, dt, time);
  if (kitViews && stub) kitViews.sync(stub.game, dt, time);
  if (stair && freezeT === null) stair.update(dt);
  vfx.update(dt, camera);
}

// draw one frame before capturing memory baseline
if (params.get('ui') === '1') document.body.classList.add('ui');
simulate(0.016);
renderer.render(scene, camera);

const buttons = document.getElementById('modes');
if (buttons) {
  const names = ['overview', 'stalactites', 'pool', 'nest', 'echo', 'kits', 'stair'];
  for (const name of names) {
    const b = document.createElement('button');
    b.textContent = name;
    b.className = name === mode ? 'on' : '';
    b.addEventListener('click', () => {
      const next = new URLSearchParams(location.search);
      next.set('view', name);
      location.search = next.toString();
    });
    buttons.appendChild(b);
  }
}

window.addEventListener('resize', () => {
  renderer.setSize(window.innerWidth, window.innerHeight);
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
});

interface ViewsHooks {
  mode: string;
  quality: 'high' | 'low';
  metrics(): Record<string, unknown>;
  ourMetrics(): Record<string, unknown>;
  leakTest(count?: number): Record<string, unknown>;
  flashCrystal(index: number): void;
  render(): void;
  simulate(dt: number): void;
  game: Game | null;
  world: WorldView;
  vfx: VfxSystemFull;
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
}
const hooks: ViewsHooks = {
  mode,
  quality,
  metrics(): Record<string, unknown> {
    const info = renderer.info;
    return {
      mode,
      quality,
      time: Number(time.toFixed(2)),
      drawCalls: info.render.calls,
      triangles: info.render.triangles,
      geometries: info.memory.geometries,
      textures: info.memory.textures,
      sceneChildren: scene.children.length,
    };
  },
  ourMetrics(): Record<string, unknown> {
    const worldVisible = world.root.visible;
    const vfxVisible = vfx.root.visible;
    world.root.visible = false;
    vfx.root.visible = false;
    renderer.render(scene, camera);
    const calls = renderer.info.render.calls;
    const triangles = renderer.info.render.triangles;
    world.root.visible = worldVisible;
    vfx.root.visible = vfxVisible;
    renderer.render(scene, camera);
    return { mode, quality, drawCalls: calls, triangles };
  },
  leakTest(count = 10): Record<string, unknown> {
    renderer.render(scene, camera);
    const before = {
      geometries: renderer.info.memory.geometries,
      textures: renderer.info.memory.textures,
      children: scene.children.length,
    };
    const deps = { scene, world, quality };
    const game = stub ? stub.game : (null as unknown as Game);
    for (let i = 0; i < count; i++) {
      const cv = createCavesViews(deps);
      if (stub) cv.sync(game, 1 / 60, 10 + i * 0.2);
      renderer.render(scene, camera);
      cv.dispose();
      const kv = createKitViews(deps);
      if (stub) kv.sync(game, 1 / 60, 10 + i * 0.2);
      renderer.render(scene, camera);
      kv.dispose();
      const st = createCrystalStair(deps);
      st.open(focus.x + 1.6, focus.z + 2.0);
      for (let k = 0; k < 12; k++) st.update(1 / 60);
      renderer.render(scene, camera);
      st.dispose();
    }
    renderer.render(scene, camera);
    const after = {
      geometries: renderer.info.memory.geometries,
      textures: renderer.info.memory.textures,
      children: scene.children.length,
    };
    return {
      count,
      before,
      after,
      ok:
        before.geometries === after.geometries &&
        before.textures === after.textures &&
        before.children === after.children,
    };
  },
  flashCrystal(index: number): void {
    const rule = stub?.game.rule as CavesRule | null | undefined;
    const c = rule?.crystals?.[index];
    if (c) c.flashSeq++;
  },
  render(): void {
    renderer.render(scene, camera);
  },
  simulate(dt: number): void {
    simulate(dt);
  },
  game: stub?.game ?? null,
  world,
  vfx,
  renderer,
  scene,
  camera,
};
(window as unknown as { __views: ViewsHooks }).__views = hooks;

let last = performance.now();
function frame(now: number): void {
  requestAnimationFrame(frame);
  const rawDt = (now - last) / 1000;
  last = now;
  const dt = Math.min(Math.max(rawDt, 0), 0.05);
  frameCount++;
  simulate(dt);
  renderer.render(scene, camera);
  const hud = document.getElementById('hud');
  if (hud && params.get('hud') === '1') {
    const info = renderer.info.render;
    hud.textContent = `fps ${(1 / Math.max(dt, 0.001)).toFixed(0)} calls ${info.calls} tris ${info.triangles} f${frameCount}`;
  }
}
requestAnimationFrame(frame);
