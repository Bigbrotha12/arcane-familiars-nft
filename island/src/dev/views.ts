import * as THREE from 'three';
import type { Game } from '../game/sim.ts';
import type { CavesRule } from '../game/caves/rule.ts';
import type { EnemyState, HeroState } from '../game/entities.ts';
import { createCavesViews } from '../view/caves.ts';
import { createKitViews } from '../view/kits.ts';
import { createEmberViews } from '../view/ember.ts';
import { createFrostViews } from '../view/frost.ts';
import { createCrystalStair } from '../view/stair.ts';
import { createVfx, type VfxSystemFull } from '../vfx/index.ts';
import { createCavesWorld, getCavesWorldDev } from '../world/caves/world.ts';
import { createEmberWorld, getEmberWorldDev } from '../world/ember/world.ts';
import { createFrostWorld, getFrostWorldDev } from '../world/frost/world.ts';
import { CAVE_ISLET_DEFS, CAVES_CRYSTALS, CAVES_ECHO } from '../world/caves/layout.ts';
import { EMBER_CHANNELS, EMBER_CURIO, EMBER_ECHO, EMBER_ISLET_DEFS, EMBER_POOLS } from '../world/ember/layout.ts';
import { FROST_CURIO, FROST_ECHO, FROST_ISLET_DEFS, FROST_SNOWMAN, FROST_WALL } from '../world/frost/layout.ts';
import { createWorld, getWorldDev } from '../world/index.ts';
import { ISLET_DEFS } from '../world/layout.ts';
import { CAVE_KITS } from '../game/caves/kits.ts';
import type { KitVisual } from '../game/caves/kits.ts';
import { RULE_TUNING } from '../game/caves/tuning-rule.ts';
import { FROST_KITS } from '../game/frost/kits.ts';
import type { FrostKitState, FrostRollState } from '../game/frost/kits.ts';
import { RULE_TUNING as FROST_RULE_TUNING } from '../game/frost/tuning-rule.ts';
import { PLAYABLES, TUNING } from '../game/tuning.ts';
import type { WorldView } from '../core/contracts.ts';
import type { CreatureId, CreatureView } from '../core/contracts.ts';
import { createCreature, ensureCreatures, loadCreatures, setCreatureLighting } from '../creatures/index.ts';

const params = new URLSearchParams(location.search);
const quality: 'high' | 'low' = params.get('quality') === 'low' ? 'low' : 'high';
const stageView = params.get('stage');
const emberStage = stageView === 'ember';
const frostStage = stageView === 'frost';
const emberMode = params.get('view') ?? 'overview';
const mode = emberStage || frostStage ? emberMode : (params.get('view') ?? 'overview');
const usedParam = params.get('used') === '1';
const holdParam = Math.max(0, Math.min(1, Number(params.get('hold') ?? 0) || 0));
const freezeParam = params.get('freeze');
const freezeT = freezeParam !== null && freezeParam !== '' ? Math.max(0, Number(freezeParam) || 0) : null;
const caveMode = !emberStage && !frostStage && mode !== 'kits' && mode !== 'stair';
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
let emberIslet = 2;
let frostIslet = 2;
const focus = new THREE.Vector3();
let zoom = 1;
const EMBER_KIT_MODES = ['kits', 'cloak', 'hide', 'tusk', 'hop', 'boil', 'tongue'];
const FROST_KIT_MODES = ['kits', 'snowDouble', 'glitter', 'dive', 'blizzard', 'snowball', 'huddle'];
const FROST_BOSS_MODES = ['sentinels', 'wake', 'spots', 'queen', 'crown', 'winter', 'winter-bite', 'freed'];
const FROST_CURIO_FISH = FROST_CURIO.find((c) => c.kind === 'fishingHole') ?? FROST_CURIO[0]!;
const FROST_CURIO_TENT = FROST_CURIO.find((c) => c.kind === 'woolTent') ?? FROST_CURIO[1]!;
const FROST_MODES = [
  'overview',
  'blocks',
  'shatter',
  'marks',
  'glinthare',
  'hushowl',
  'mammoss',
  'sigh-warn',
  'sigh-blow',
  'snowman',
  'snowman-pop',
  'wall',
  'sentinels',
  'wake',
  'spots',
  'queen',
  'crown',
  'winter',
  'winter-bite',
  'freed',
  'fishing',
  'fishing-used',
  'tent',
  'tent-used',
  'echo',
  'kits',
  'snowDouble',
  'glitter',
  'dive',
  'blizzard',
  'snowball',
  'huddle',
];
if (emberStage) {
  world = createEmberWorld(quality);
  if (EMBER_KIT_MODES.includes(mode)) {
    emberIslet = 1;
    const def = EMBER_ISLET_DEFS[emberIslet]!;
    focus.set(def.x, 0, def.z);
    zoom = 1.0;
  } else if (mode === 'titan' || mode === 'drink' || mode === 'denied' || mode === 'freed' || mode === 'hot') {
    emberIslet = 4;
    const def = EMBER_ISLET_DEFS[emberIslet]!;
    focus.set(def.x, 0, def.z);
    zoom = 1.35;
  } else if (mode === 'brazier') {
    emberIslet = EMBER_CURIO[0]!.islet;
    const c = EMBER_CURIO[0]!;
    focus.set(c.x, 0, c.z);
    zoom = 0.82;
  } else if (mode === 'spring') {
    emberIslet = EMBER_CURIO[1]!.islet;
    const c = EMBER_CURIO[1]!;
    focus.set(c.x, 0, c.z);
    zoom = 0.82;
  } else if (mode === 'echo') {
    emberIslet = 0;
    focus.set(EMBER_ECHO.x, 0, EMBER_ECHO.z);
    zoom = 0.82;
  } else {
    emberIslet = 2;
    const def = EMBER_ISLET_DEFS[emberIslet]!;
    focus.set(def.x, 0, def.z);
    zoom = 1.0;
  }
} else if (frostStage) {
  world = createFrostWorld(quality);
  if (mode === 'snowman' || mode === 'snowman-pop' || mode === 'wall') {
    frostIslet = 0;
    if (mode === 'wall') {
      focus.set((FROST_SNOWMAN.x + FROST_WALL.x) * 0.5, 0, (FROST_SNOWMAN.z + FROST_WALL.z) * 0.5);
    } else {
      focus.set(FROST_SNOWMAN.x, 0, FROST_SNOWMAN.z);
    }
    zoom = 0.76;
  } else if (mode === 'fishing' || mode === 'fishing-used') {
    frostIslet = FROST_CURIO_FISH.islet;
    focus.set(FROST_CURIO_FISH.x, 0, FROST_CURIO_FISH.z);
    zoom = 0.78;
  } else if (mode === 'tent' || mode === 'tent-used') {
    frostIslet = FROST_CURIO_TENT.islet;
    focus.set(FROST_CURIO_TENT.x, 0, FROST_CURIO_TENT.z);
    zoom = 0.78;
  } else if (mode === 'echo') {
    frostIslet = 0;
    focus.set(FROST_ECHO.x, 0, FROST_ECHO.z);
    zoom = 0.8;
  } else if (FROST_BOSS_MODES.includes(mode)) {
    frostIslet = 4;
    const def = FROST_ISLET_DEFS[4]!;
    focus.set(def.x, 0, def.z + (mode === 'winter' || mode === 'winter-bite' ? 0.6 : 1.2));
    zoom = mode === 'winter' || mode === 'winter-bite' ? 0.82 : 1.05;
  } else if (FROST_KIT_MODES.includes(mode)) {
    frostIslet = 1;
    const def = FROST_ISLET_DEFS[1]!;
    focus.set(def.x, 0, def.z);
    zoom = 0.86;
  } else {
    frostIslet = 2;
    const def = FROST_ISLET_DEFS[2]!;
    focus.set(def.x, 0, def.z);
    zoom = 0.74;
  }
} else if (caveMode) {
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
if (emberStage) {
  const edev = getEmberWorldDev(world);
  if (edev) {
    for (let i = 0; i < EMBER_ISLET_DEFS.length; i++) edev.forceBloom(i, 1);
  }
  const themeColor = 0xd9887c;
  scene.background = new THREE.Color(themeColor);
}
if (frostStage) {
  const fdev = getFrostWorldDev(world);
  if (fdev) {
    for (let i = 0; i < FROST_ISLET_DEFS.length; i++) fdev.forceBloom(i, 1);
  }
}
if (!caveMode && !emberStage && !frostStage) getWorldDev(world)?.forceBloom(4, 1);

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

type EmberPoolStub = {
  x: number;
  z: number;
  r: number;
  islet: number;
  state: 'lava' | 'glass' | 'empty';
  cool: number;
  left: number;
  seq: number;
};

type EmberSurgeStub = {
  ax: number;
  az: number;
  bx: number;
  bz: number;
  w: number;
  state: 'idle' | 'warn' | 'flow';
  t: number;
};

type EmberWispStub = {
  x: number;
  z: number;
  y: number;
  dirX: number;
  dirZ: number;
  speed: number;
  radius: number;
  damage: number;
  life: number;
  targetId: number;
  view: import('../core/contracts.ts').ProjectileView | null;
};

interface DevActor {
  view: CreatureView;
  kind: 'hero' | 'enemy' | 'boss';
  index: number;
  scale: number;
}

let stub: Stub | null = null;
let stair: ReturnType<typeof createCrystalStair> | null = null;
let cavesViews: ReturnType<typeof createCavesViews> | null = null;
let emberViews: ReturnType<typeof createEmberViews> | null = null;
let kitViews: ReturnType<typeof createKitViews> | null = null;
let stairPos = { x: 0, z: 0 };

const emberActors: DevActor[] = [];
let emberReady: Promise<void> = Promise.resolve();
let emberPoolStubs: EmberPoolStub[] = [];
let emberSurgeStubs: EmberSurgeStub[] = [];
let emberKitStubs: {
  cloaks: { heroIndex: number; vanishLeft: number; windowLeft: number }[];
  hides: { heroIndex: number; remaining: number }[];
  wisps: EmberWispStub[];
  clouds: { x: number; z: number; elapsed: number; nextTick: number; view: unknown; viewT: number }[];
} = { cloaks: [], hides: [], wisps: [], clouds: [] };
let emberBossStub: Record<string, unknown> | null = null;
let emberHeroBases: { x: number; z: number }[] = [];
let emberFrozen = false;

function emberHeroState(
  index: number,
  id: string,
  x: number,
  z: number,
  extra: Record<string, unknown> = {}
): HeroState {
  return stubHero(x, z, {
    index,
    id,
    name: id,
    element: id === 'foxfire' ? 'fire' : id === 'basaltusk' ? 'earth' : id === 'kettletoad' ? 'water' : 'fire',
    radius: 0.5,
    height: 1.4,
    anim: { name: null, duration: 0, seq: 0 },
    attacking: false,
    attackPhase: 'recovery',
    attackStep: 0,
    attackDirX: 0,
    attackDirZ: 1,
    attackTimer: 0,
    dashDirX: 0,
    dashDirZ: 0,
    vx: 0,
    vz: 0,
    leapStartX: x,
    leapStartZ: z,
    leapTargetX: x,
    leapTargetZ: z,
    carryIds: new Set<number>(),
    dashHits: new Set<number>(),
    guardT: 0,
    ...extra,
  });
}

function emberEnemyState(
  id: number,
  wild: string,
  x: number,
  z: number,
  extra: Record<string, unknown> = {}
): EnemyState {
  return {
    id,
    wild,
    name: wild,
    hp: 100,
    maxHp: 100,
    radius: 0.65,
    height: 1.3,
    x,
    y: 0,
    z,
    yaw: 0,
    state: 'idle',
    stateT: 0,
    attackKind: null,
    attackDir: 0,
    attackX: x,
    attackZ: z,
    attackDone: false,
    attackT: 0,
    attackDur: 1,
    anim: { name: null, duration: 0, seq: 0 },
    elite: false,
    down: false,
    graceT: 0,
    isBoss: false,
    ...extra,
  } as unknown as EnemyState;
}

function setupEmberStage(): Stub {
  const def = EMBER_ISLET_DEFS[emberIslet]!;
  const realPools = EMBER_POOLS[emberIslet] ?? [];
  const channels = EMBER_CHANNELS[emberIslet] ?? [];
  emberPoolStubs = realPools.map((p, i) => ({
    x: p.x,
    z: p.z,
    r: p.r,
    islet: emberIslet,
    state: 'lava',
    cool: 0,
    left: 0,
    seq: i + 1,
  }));
  emberSurgeStubs = channels.map((c) => ({
    ax: c.ax,
    az: c.az,
    bx: c.bx,
    bz: c.bz,
    w: c.w,
    state: 'idle',
    t: 0,
  }));
  emberKitStubs = { cloaks: [], hides: [], wisps: [], clouds: [] };
  emberBossStub = null;

  let emberCurio: {
    kind: 'brazier' | 'spring' | null;
    x: number;
    z: number;
    islet: number;
    prompt: string;
    progress: number;
    used: boolean;
  } = { kind: null, x: 0, z: 0, islet: -1, prompt: '', progress: 0, used: false };
  let heroes: HeroState[] = [];
  let enemies: EnemyState[] = [];
  let activeIndex = 0;
  const actorJobs: DevActor[] = [];

  // --- pools & surges ---
  if (emberIslet === 2 && emberPoolStubs.length >= 3) {
    if (mode === 'overview') {
      emberPoolStubs[0]!.state = 'lava';
      emberPoolStubs[1]!.state = 'lava';
      emberPoolStubs[1]!.cool = 2 / 3;
      emberPoolStubs[2]!.state = 'glass';
      emberPoolStubs[2]!.left = 0.56;
      emberPoolStubs[2]!.cool = 1;
      if (emberSurgeStubs[0]) {
        emberSurgeStubs[0]!.state = 'warn';
        emberSurgeStubs[0]!.t = 0.8;
      }
      if (emberSurgeStubs[1]) {
        emberSurgeStubs[1]!.state = 'flow';
        emberSurgeStubs[1]!.t = 1.1;
      }
    } else if (mode === 'cool') {
      emberPoolStubs[0]!.cool = 0;
      emberPoolStubs[1]!.cool = 1 / 3;
      emberPoolStubs[2]!.cool = 2 / 3;
    } else if (mode === 'glass') {
      for (let i = 0; i < 3; i++) {
        emberPoolStubs[i]!.state = 'glass';
        emberPoolStubs[i]!.cool = 1;
        emberPoolStubs[i]!.left = i === 0 ? 0.92 : i === 1 ? 0.5 : 0.1;
      }
    } else if (mode === 'empty') {
      for (let i = 0; i < 3; i++) {
        emberPoolStubs[i]!.state = 'empty';
        emberPoolStubs[i]!.left = 0;
        emberPoolStubs[i]!.cool = 0;
      }
    } else if (mode === 'surges') {
      if (emberSurgeStubs[0]) {
        emberSurgeStubs[0]!.state = 'warn';
        emberSurgeStubs[0]!.t = 0.95;
      }
      if (emberSurgeStubs[1]) {
        emberSurgeStubs[1]!.state = 'flow';
        emberSurgeStubs[1]!.t = 1.15;
      }
    } else if (mode === 'surge-drain') {
      if (emberSurgeStubs[0]) {
        emberSurgeStubs[0]!.state = 'flow';
        emberSurgeStubs[0]!.t = 1.9;
      }
      if (emberSurgeStubs[1]) {
        emberSurgeStubs[1]!.state = 'flow';
        emberSurgeStubs[1]!.t = 2.25;
      }
    }
  }

  // --- hero / boss / curio layouts ---
  const kitLike = EMBER_KIT_MODES.includes(mode);
  if (kitLike) {
    const fx = focus.x;
    const fz = focus.z;
    heroes = [
      emberHeroState(0, 'foxfire', fx - 3.1, fz + 0.2, { yaw: 0.9 }),
      emberHeroState(1, 'basaltusk', fx - 0.1, fz + 0.9, { yaw: 0.1 }),
      emberHeroState(2, 'kettletoad', fx + 3.0, fz + 0.3, { yaw: -0.2, attacking: false, attackPhase: 'recovery' }),
    ];
    emberHeroBases = [
      { x: heroes[0]!.x, z: heroes[0]!.z },
      { x: heroes[1]!.x, z: heroes[1]!.z },
      { x: heroes[2]!.x, z: heroes[2]!.z },
    ];
    enemies = [emberEnemyState(501, 'kettletoad', fx + 4.9, fz - 2.3, { yaw: -1.4 })];
    if (mode === 'kits' || mode === 'cloak' || mode === 'wisp') {
      emberKitStubs.cloaks.push({ heroIndex: 0, vanishLeft: 0.8, windowLeft: 3.2 });
      if (mode === 'kits' || mode === 'wisp') {
        for (let i = 0; i < 3; i++) {
          const wx = heroes[0]!.x + Math.cos(i * 2.1) * 1.3;
          const wz = heroes[0]!.z + Math.sin(i * 2.1) * 1.3;
          const view = vfx.projectile('fire', 0.28);
          view.setPosition(wx, world.heightAt(wx, wz) + 0.95, wz);
          emberKitStubs.wisps.push({
            x: wx,
            z: wz,
            y: world.heightAt(wx, wz) + 0.95,
            dirX: Math.cos(i * 2.1),
            dirZ: Math.sin(i * 2.1),
            speed: 4,
            radius: 0.28,
            damage: 13,
            life: 1,
            targetId: -1,
            view,
          });
        }
      }
    }
    if (mode === 'kits' || mode === 'hide') {
      emberKitStubs.hides.push({ heroIndex: 1, remaining: mode === 'hide' ? 2.4 : 1.8 });
    }
    if (mode === 'tusk') {
      const h1 = heroes[1]!;
      h1.dashKind = 'tuskRush';
      h1.dashT = 0.5;
      h1.dashDirX = 1;
      h1.dashDirZ = 0;
    }
    if (mode === 'kits' || mode === 'hop') {
      const h2 = heroes[2]!;
      h2.leapKind = 'bigHop';
      h2.leapDur = 0.85;
      h2.leapT = 0.32;
      h2.leapStartX = emberHeroBases[2]!.x;
      h2.leapStartZ = emberHeroBases[2]!.z;
      h2.leapTargetX = emberHeroBases[2]!.x + 1.1;
      h2.leapTargetZ = emberHeroBases[2]!.z + 1.5;
      h2.y = Math.sin((h2.leapT / h2.leapDur) * Math.PI) * 1.8;
      h2.x = h2.leapStartX + (h2.leapTargetX - h2.leapStartX) * (h2.leapT / h2.leapDur);
      h2.z = h2.leapStartZ + (h2.leapTargetZ - h2.leapStartZ) * (h2.leapT / h2.leapDur);
    }
    if (mode === 'kits' || mode === 'boil') {
      const cx = heroes[2]!.x;
      const cz = heroes[2]!.z;
      const view = vfx.telegraph({ kind: 'circle', x: cx, z: cz, radius: 2.8 }, false, 0x3b9cf6);
      view.setProgress(1);
      emberKitStubs.clouds.push({
        x: cx,
        z: cz,
        elapsed: 1.5,
        nextTick: 2,
        view,
        viewT: 0.2,
      });
    }
    if (mode === 'tongue') {
      const h2 = heroes[2]!;
      h2.attacking = true;
      h2.attackPhase = 'active';
      h2.attackStep = 2;
      h2.attackDirX = 1;
      h2.attackDirZ = 0;
      h2.yaw = Math.PI / 2;
      enemies.push(emberEnemyState(502, 'basaltusk', h2.x + 3.0, h2.z, { yaw: -Math.PI / 2, state: 'idle' }));
    }
    activeIndex =
      mode === 'hide' || mode === 'tusk' ? 1 : mode === 'kits' || mode === 'cloak' || mode === 'wisp' ? 0 : 2;
    actorJobs.push(
      { view: null as unknown as CreatureView, kind: 'hero', index: 0, scale: 1.35 },
      { view: null as unknown as CreatureView, kind: 'hero', index: 1, scale: 1.1 },
      { view: null as unknown as CreatureView, kind: 'hero', index: 2, scale: 1.15 },
      { view: null as unknown as CreatureView, kind: 'enemy', index: 0, scale: 1.25 }
    );
  } else if (mode === 'titan' || mode === 'drink' || mode === 'denied' || mode === 'hot' || mode === 'freed') {
    const bx = def.x - 1.0;
    const bz = def.z + 2.2;
    const targetPool = emberPoolStubs[0]!;
    const boss: Record<string, unknown> = {
      id: 900,
      wild: 'emberTitan',
      name: 'Ember Titan',
      isBoss: true,
      x: bx,
      y: 0,
      z: bz,
      yaw: 0.12,
      radius: 2.2,
      height: 4.4,
      hp: 4200,
      maxHp: 6500,
      state: 'idle',
      stateT: 0,
      phase: 1,
      attackKind: null,
      attackDir: 0.12,
      attackT: 0,
      attackDur: 1,
      heat01: 0.35,
      door01: 0,
      drinkTarget: null,
      anim: { name: null, duration: 0, seq: 0 },
      elite: false,
      down: false,
      graceT: 0,
      telegraph: null,
    };
    if (mode === 'titan') {
      boss.state = 'charge';
      boss.attackKind = 'drinkWalk';
      boss.heat01 = 0.32;
      boss.drinkTarget = { x: targetPool.x, z: targetPool.z, r: targetPool.r, index: 0 };
    } else if (mode === 'drink') {
      boss.state = 'storm';
      boss.attackKind = 'drink';
      boss.heat01 = 0.82;
      boss.drinkTarget = { x: targetPool.x, z: targetPool.z, r: targetPool.r, index: 0 };
    } else if (mode === 'denied') {
      boss.state = 'stunned';
      boss.heat01 = 0;
      boss.door01 = 1;
      targetPool.state = 'glass';
      targetPool.cool = 1;
      targetPool.left = 0.7;
    } else if (mode === 'hot') {
      boss.state = 'idle';
      boss.heat01 = 1;
      boss.door01 = 0;
    } else if (mode === 'freed') {
      boss.state = 'purified';
      boss.heat01 = 0;
      boss.door01 = 0;
    }
    emberBossStub = boss;
    actorJobs.push({ view: null as unknown as CreatureView, kind: 'boss', index: 0, scale: 1.25 });
  } else if (mode === 'brazier') {
    const spot = EMBER_CURIO[0]!;
    emberCurio = {
      kind: 'brazier',
      x: spot.x,
      z: spot.z,
      islet: spot.islet,
      prompt: '',
      progress: usedParam ? 1 : holdParam || 0.65,
      used: usedParam,
    };
    const hx = spot.x + 1.35;
    const hz = spot.z + 0.75;
    heroes = [emberHeroState(0, 'cinderKit', hx, hz, { yaw: Math.atan2(spot.x - hx, spot.z - hz) })];
    emberHeroBases = [{ x: hx, z: hz }];
    actorJobs.push({ view: null as unknown as CreatureView, kind: 'hero', index: 0, scale: 1 });
  } else if (mode === 'spring') {
    const spot = EMBER_CURIO[1]!;
    emberCurio = {
      kind: 'spring',
      x: spot.x,
      z: spot.z,
      islet: spot.islet,
      prompt: '',
      progress: usedParam ? 1 : 0.4,
      used: usedParam,
    };
    const hx = spot.x + 1.5;
    const hz = spot.z + 0.8;
    heroes = [emberHeroState(0, 'cinderKit', hx, hz, { yaw: Math.atan2(spot.x - hx, spot.z - hz) })];
    emberHeroBases = [{ x: hx, z: hz }];
    actorJobs.push({ view: null as unknown as CreatureView, kind: 'hero', index: 0, scale: 1 });
  } else if (mode === 'echo') {
    // echo slab on the start terrace
    const nx = Math.cos(EMBER_ECHO.angle);
    const nz = Math.sin(EMBER_ECHO.angle);
    const hx = EMBER_ECHO.x + nx * 1.75;
    const hz = EMBER_ECHO.z + nz * 1.75;
    heroes = [emberHeroState(0, 'cinderKit', hx, hz, { yaw: Math.atan2(-nx, -nz) })];
    emberHeroBases = [{ x: hx, z: hz }];
    actorJobs.push({ view: null as unknown as CreatureView, kind: 'hero', index: 0, scale: 1 });
  } else if (emberIslet === 2 && emberPoolStubs[0]) {
    heroes = [emberHeroState(0, 'cinderKit', emberPoolStubs[0].x - 1.9, emberPoolStubs[0].z + 0.9)];
    emberHeroBases = [{ x: heroes[0]!.x, z: heroes[0]!.z }];
  }

  const game = {
    mode: 'playing',
    time: 0,
    islet: emberIslet,
    activeIndex,
    heroes,
    enemies,
    assists: [],
    projectiles: [],
    kits: { visuals: [] as KitVisual[] },
    emberKits: emberKitStubs,
    boons: new Set<string>(),
    vfx,
    boss: emberBossStub,
    rule: {
      pools: emberPoolStubs,
      surges: emberSurgeStubs,
      curio: emberCurio,
      crystals: [],
      stalactites: [],
      lights: [],
    },
  } as unknown as Game;

  const stubObj: Stub = {
    game,
    update(dt: number): void {
      const g = game as unknown as { time: number };
      g.time += dt;
      if (mode === 'kits' || mode === 'cloak' || mode === 'wisp') {
        const bx = emberHeroBases[0]?.x ?? 0;
        const bz = emberHeroBases[0]?.z ?? 0;
        for (let i = 0; i < emberKitStubs.wisps.length; i++) {
          const w = emberKitStubs.wisps[i]!;
          const ang = g.time * 2.8 + i * 2.1;
          w.x = bx + Math.cos(ang) * 1.4 + i * 0.25 - 0.3;
          w.z = bz + Math.sin(ang) * 1.4 + 0.2;
          w.y = world.heightAt(w.x, w.z) + 0.95 + Math.sin(g.time * 4 + i) * 0.14;
          w.dirX = -Math.sin(ang);
          w.dirZ = Math.cos(ang);
          w.view?.setPosition(w.x, w.y, w.z);
        }
      }
      if (mode === 'tusk') {
        const h = heroes[1]!;
        const base = emberHeroBases[1]!;
        h.x = base.x + Math.sin(g.time * 2.4) * 2.2;
        h.dashDirX = Math.cos(g.time * 2.4) >= 0 ? 1 : -1;
        h.dashDirZ = 0;
        h.yaw = h.dashDirX > 0 ? Math.PI / 2 : -Math.PI / 2;
        h.dashKind = 'tuskRush';
        h.dashT = 0.5;
      }
      if (mode === 'kits' || mode === 'hop') {
        const h = heroes[2]!;
        const base = emberHeroBases[2]!;
        const cyc = g.time % 1.8;
        if (cyc < 0.85) {
          const k = cyc / 0.85;
          h.leapKind = 'bigHop';
          h.leapDur = 0.85;
          h.leapT = cyc;
          h.leapStartX = base.x;
          h.leapStartZ = base.z;
          h.leapTargetX = base.x + 1.1;
          h.leapTargetZ = base.z + 1.5;
          h.x = base.x + 1.1 * k;
          h.z = base.z + 1.5 * k;
          h.y = Math.sin(k * Math.PI) * 1.8;
        } else {
          h.leapKind = null;
          h.leapDur = 0;
          h.leapT = 0;
          h.x = base.x;
          h.z = base.z;
          h.y = 0;
          if (emberKitStubs.clouds[0]) {
            emberKitStubs.clouds[0]!.x = base.x;
            emberKitStubs.clouds[0]!.z = base.z;
          }
        }
      }
      if (mode === 'boil' || mode === 'kits') {
        const h = heroes[2]!;
        const c = emberKitStubs.clouds[0];
        if (c && mode === 'boil') {
          c.x = h.x;
          c.z = h.z;
          c.elapsed = 1.4 + 0.2 * Math.sin(g.time * 1.7);
        }
      }
      if (mode === 'tongue') {
        const h = heroes[2]!;
        const ph = g.time % 1.0;
        if (ph < 0.12) {
          h.attacking = true;
          h.attackPhase = 'active';
          h.attackStep = 2;
          h.attackTimer = 0.12 - ph;
        } else {
          h.attacking = false;
          h.attackPhase = 'recovery';
          h.attackTimer = 0.4;
        }
      }
      if (mode === 'kits' || mode === 'hop' || mode === 'boil') {
        // keep the swelling kettletoad telegraph animating
        const e = enemies[0];
        if (e) {
          e.state = 'telegraph';
          e.attackKind = 'swell';
          e.attackT = 0.3 + 0.5 * (0.5 + 0.5 * Math.sin(g.time * 2.1));
          e.attackDur = 1.2;
        }
      }
      if (mode === 'echo') {
        const h = heroes[0]!;
        h.x = emberHeroBases[0]!.x + Math.sin(g.time * 0.9) * 0.25;
        h.z = emberHeroBases[0]!.z + Math.cos(g.time * 0.7) * 0.2;
      }
    },
  };

  emberReady = (async () => {
    await loadCreatures();
    const ids = new Set<CreatureId>();
    for (const j of actorJobs) {
      if (j.kind === 'boss') ids.add('emberTitan');
      else if (j.kind === 'hero') {
        const h = heroes[j.index];
        if (h) ids.add(h.id as CreatureId);
      } else {
        const e = enemies[j.index];
        if (e) ids.add(e.wild as CreatureId);
      }
    }
    await ensureCreatures([...ids]);
    for (const j of actorJobs) {
      let id: CreatureId = 'emberTitan';
      if (j.kind === 'hero') id = heroes[j.index]!.id as CreatureId;
      else if (j.kind === 'enemy') id = enemies[j.index]!.wild as CreatureId;
      const view = createCreature(id);
      view.root.scale.setScalar(j.scale);
      scene.add(view.root);
      emberActors.push({ view, kind: j.kind, index: j.index, scale: j.scale });
    }
  })();

  return stubObj;
}

function syncEmberActors(dt: number): void {
  if (!stub || !emberStage) return;
  const game = stub.game;
  for (const a of emberActors) {
    const root = a.view.root;
    if (a.kind === 'hero') {
      const h = game.heroes[a.index];
      if (!h) {
        root.visible = false;
        continue;
      }
      root.visible = h.active;
      root.position.set(h.x, world.heightAt(h.x, h.z) + h.y, h.z);
      root.rotation.y = h.yaw;
    } else if (a.kind === 'boss') {
      const b = game.boss as unknown as { x: number; z: number; yaw: number } | null;
      if (!b) {
        root.visible = false;
        continue;
      }
      root.visible = true;
      root.position.set(b.x, world.heightAt(b.x, b.z), b.z);
      root.rotation.y = b.yaw;
    } else {
      const e = game.enemies[a.index];
      if (!e) {
        root.visible = false;
        continue;
      }
      root.visible = true;
      root.position.set(e.x, world.heightAt(e.x, e.z) + (e.y ?? 0), e.z);
      root.rotation.y = e.yaw;
    }
    a.view.update(dt);
  }
}

function emberTrigger(kind: string, arg = 0): void {
  if (!stub) return;
  if (kind === 'harden') {
    const p = emberPoolStubs[arg];
    if (p && p.state === 'lava') {
      p.state = 'glass';
      p.cool = 1;
      p.left = 1;
      p.seq++;
    }
  } else if (kind === 'burst') {
    const p = emberPoolStubs[arg];
    if (p && p.state === 'glass') {
      p.state = 'empty';
      p.left = 0;
      p.cool = 0;
      p.seq++;
    }
  } else if (kind === 'endHide') {
    emberKitStubs.hides = emberKitStubs.hides.filter((h) => h.heroIndex !== arg);
  } else if (kind === 'refill') {
    const p = emberPoolStubs[arg];
    if (p) {
      p.state = 'lava';
      p.cool = 0;
      p.left = 0;
      p.seq++;
    }
  } else if (kind === 'deny') {
    if (emberBossStub) {
      emberBossStub.state = 'stunned';
      emberBossStub.door01 = 1;
      emberBossStub.heat01 = 0;
      emberBossStub.attackKind = null;
      emberBossStub.drinkTarget = null;
    }
  }
}

// ======================= frost stage dev =======================

interface FrostBlockStub {
  id: number;
  kind: 'enemy' | 'sentinel' | 'snowman';
  enemyId: number;
  x: number;
  z: number;
  radius: number;
  state: 'rest' | 'slide';
  vx: number;
  vz: number;
  t: number;
  left: number;
  cracks: number;
  travelled: number;
  hits: number;
}

function frostHeroState(id: string, x: number, z: number, yaw = 0, extra: Record<string, unknown> = {}): HeroState {
  const element = id === 'glinthare' ? 'light' : id === 'hushowl' ? 'wind' : id === 'mammoss' ? 'earth' : 'fire';
  return {
    index: 0,
    id,
    name: id,
    element,
    hp: 110,
    maxHp: 110,
    speed: 7,
    radius: 0.45,
    height: 1.5,
    x,
    y: 0,
    z,
    prevX: x,
    prevY: 0,
    prevZ: z,
    vx: 0,
    vy: 0,
    vz: 0,
    yaw,
    prevYaw: yaw,
    active: true,
    down: false,
    attacking: false,
    attackStep: 0,
    attackPhase: 'recovery',
    attackTimer: 0,
    attackDirX: Math.sin(yaw),
    attackDirZ: Math.cos(yaw),
    volleySeq: 1,
    targetId: -1,
    castId: 0,
    leapKind: null,
    leapT: 0,
    leapDur: 0,
    leapStartX: x,
    leapStartZ: z,
    leapTargetX: x,
    leapTargetZ: z,
    dashKind: null,
    dashT: 0,
    dashDirX: 0,
    dashDirZ: 0,
    anim: { name: null, duration: 0, seq: 0 },
    carryIds: new Set<number>(),
    dashHits: new Set<number>(),
    guardT: 0,
    ...extra,
  } as unknown as HeroState;
}

function frostEnemyState(
  id: number,
  wild: string,
  x: number,
  z: number,
  extra: Record<string, unknown> = {}
): EnemyState {
  const cfg = TUNING.enemies[wild as keyof typeof TUNING.enemies] as { radius: number; height: number } | undefined;
  const scale = TUNING.visual.enemyScale;
  return {
    id,
    wild,
    name: wild,
    hp: 100,
    maxHp: 100,
    radius: (cfg?.radius ?? 0.5) * scale,
    height: (cfg?.height ?? 1.3) * scale,
    x,
    y: 0,
    z,
    yaw: 0,
    state: 'idle',
    stateT: 0,
    attackKind: null,
    attackDir: 0,
    attackX: x,
    attackZ: z,
    attackDone: false,
    attackT: 0,
    attackDur: 1,
    attackSeq: 0,
    anim: { name: null, duration: 0, seq: 0 },
    elite: false,
    down: false,
    graceT: 0,
    isBoss: false,
    frost: 0,
    wavering: false,
    tameProgress: 0,
    slowT: 0,
    missT: 0,
    attackCd: 0,
    chargeDist: 0,
    ...extra,
  } as unknown as EnemyState;
}

function frostBlock(
  id: number,
  kind: 'enemy' | 'sentinel' | 'snowman',
  enemyId: number,
  x: number,
  z: number,
  extra: Partial<FrostBlockStub> = {}
): FrostBlockStub {
  return {
    id,
    kind,
    enemyId,
    x,
    z,
    radius: kind === 'sentinel' ? FROST_RULE_TUNING.sentinel.radius : 0.5,
    state: 'rest',
    vx: 0,
    vz: 0,
    t: 0,
    left: 1,
    cracks: 0,
    travelled: 0,
    hits: 0,
    ...extra,
  };
}

function makeQueenState(
  x: number,
  z: number,
  yaw: number,
  extra: Record<string, unknown> = {}
): Record<string, unknown> {
  return {
    id: 900,
    wild: 'frostQueen',
    name: 'Queen of Frostpeak',
    isBoss: true,
    x,
    y: 0,
    z,
    yaw,
    radius: 1.7 * TUNING.visual.enemyScale,
    height: 4.6 * TUNING.visual.enemyScale,
    hp: 7350,
    maxHp: 7350,
    state: 'idle',
    stateT: 0,
    phase: 3,
    attackKind: null,
    attackDir: yaw,
    attackT: 0,
    attackDur: 1,
    crown: 3,
    eyes01: 0,
    staff01: 0,
    winter: {
      t: 0,
      dur: 0,
      phase: 0,
      spots: [
        { x: 0, z: 0, r: 0 },
        { x: 0, z: 0, r: 0 },
        { x: 0, z: 0, r: 0 },
      ],
    },
    anim: { name: null, duration: 0, seq: 0 },
    elite: false,
    down: false,
    graceT: 0,
    ...extra,
  };
}

interface DevActor {
  view: CreatureView;
  kind: 'hero' | 'enemy' | 'boss';
  index: number;
  scale: number;
}

const frostActors: DevActor[] = [];
let frostViews: ReturnType<typeof createFrostViews> | null = null;
let frostReady: Promise<void> = Promise.resolve();
let frostFrozen = false;

function syncFrostActors(dt: number): void {
  if (!stub || !frostStage) return;
  const game = stub.game;
  for (const a of frostActors) {
    const root = a.view.root;
    if (a.kind === 'hero') {
      const h = game.heroes[a.index];
      if (!h || h.active === false || h.down) {
        root.visible = false;
        a.view.update(dt);
        continue;
      }
      root.visible = true;
      root.position.set(h.x, world.heightAt(h.x, h.z) + (h.y ?? 0), h.z);
      root.rotation.y = h.yaw;
      a.view.setLocomotion(0, 0);
    } else if (a.kind === 'boss') {
      const b = game.boss as unknown as { x: number; z: number; yaw: number } | null;
      if (!b) {
        root.visible = false;
        a.view.update(dt);
        continue;
      }
      root.visible = true;
      root.position.set(b.x, world.heightAt(b.x, b.z), b.z);
      root.rotation.y = b.yaw;
      a.view.setLocomotion(0, 0);
    } else {
      const e = game.enemies[a.index];
      if (!e || e.state === 'dead' || e.state === 'purified') {
        root.visible = false;
        a.view.update(dt);
        continue;
      }
      root.visible = true;
      root.position.set(e.x, world.heightAt(e.x, e.z) + (e.y ?? 0), e.z);
      root.rotation.y = e.yaw;
      a.view.setLocomotion(0, 0);
      if (e.wild === 'hushowl' && e.state !== 'charge') {
        root.position.y += 0.32 + Math.sin(time * 3 + e.id) * 0.06;
      }
    }
    a.view.update(dt);
  }
}

function setupFrostStage(): Stub {
  const def = FROST_ISLET_DEFS[frostIslet]!;
  const cx = def.x;
  const cz = def.z;
  const arenaR = frostIslet === 4 ? 11 : def.arenaRadius;
  const boons = new Set<string>();
  if (params.get('avalanche') === '1') boons.add('avalanche');
  const blocks: FrostBlockStub[] = [];
  const launchSpots: { x: number; z: number; id: number }[] = [];
  const enemies: EnemyState[] = [];
  const heroes: HeroState[] = [];
  const frostKits: FrostKitState = { hares: [], trails: [], rolls: [], runs: [], huddles: [], trailTick: 1 };
  const sigh = { state: 'idle' as 'idle' | 'warn' | 'blow', t: 0, dirX: 1, dirZ: 0, strength: 0, ice: 0 };
  const wall = { state: 'whole' as 'whole' | 'broken', t: 0 };
  const snowman = {
    present: true,
    x: FROST_SNOWMAN.x,
    z: FROST_SNOWMAN.z,
    radius: FROST_RULE_TUNING.snowman.radius,
    respawnT: 0,
  };
  const curio: {
    kind: 'fishingHole' | 'woolTent' | null;
    x: number;
    z: number;
    islet: number;
    prompt: string;
    progress: number;
    used: boolean;
  } = { kind: null, x: 0, z: 0, islet: -1, prompt: '', progress: 0, used: false };
  let boss: Record<string, unknown> | null = null;
  let activeIndex = 0;
  let nextBlockId = 700;
  let updateFn: (dt: number, t: number) => void = () => {};

  // ---------- per-mode setup ----------
  if (mode === 'overview' || mode === 'blocks') {
    heroes.push(
      // shot=volley: a familiar without a combo, third shot ready; shot=light: the next hit is light
      frostHeroState(
        params.get('shot') === 'volley' ? 'zephyrPip' : 'glinthare',
        cx - 2.9,
        cz + 2.3,
        Math.atan2(5.5, -0.8),
        {
          attackStep: params.get('shot') === 'light' ? 0 : 2,
          volleySeq: 2,
          targetId: 102,
        }
      )
    );
    const eA = frostEnemyState(101, 'glinthare', cx + 0.5, cz - 1.6, { state: 'frozen', yaw: 0.6 });
    const eB = frostEnemyState(102, 'hushowl', cx - 0.7, cz + 0.7, { state: 'frozen', yaw: -0.4 });
    const eC = frostEnemyState(103, 'mammoss', cx + 2.6, cz + 1.5, { state: 'frozen', yaw: 0.2 });
    const eD = frostEnemyState(104, 'glinthare', cx - 4.1, cz + 2.7, { state: 'frozen', yaw: 1.56 });
    enemies.push(eA, eB, eC, eD);
    blocks.push(
      frostBlock(101, 'enemy', 101, eA.x, eA.z, { left: 1, cracks: 0, radius: eA.radius }),
      frostBlock(102, 'enemy', 102, eB.x, eB.z, { left: 0.4, cracks: 0.5, radius: eB.radius }),
      frostBlock(103, 'enemy', 103, eC.x, eC.z, { left: 0.16, cracks: 0.25, radius: eC.radius })
    );
    blocks.push(
      frostBlock(501, 'sentinel', 0, cx + 3.1, cz - 2.4, { left: 0.42, radius: FROST_RULE_TUNING.sentinel.radius })
    );
    const slide = frostBlock(600, 'enemy', 104, cx - 4.2, cz + 3.6, {
      state: 'slide',
      vx: 13,
      vz: 0,
      radius: eD.radius,
      travelled: 0.4,
    });
    blocks.push(slide);
    updateFn = (dt): void => {
      if (slide.state === 'slide') {
        slide.x += slide.vx * dt;
        slide.travelled += slide.vx * dt;
        slide.t += dt;
        if (slide.x > cx + 4.4) {
          slide.id = nextBlockId++;
          slide.x = cx - 4.2;
          slide.travelled = 0;
          slide.hits = 0;
          slide.t = 0;
        }
      }
    };
  } else if (mode === 'shatter') {
    heroes.push(frostHeroState('glinthare', cx - 1.6, cz - 2.4, 0.5));
    const eE = frostEnemyState(111, 'glinthare', cx - 3.8, cz + 0.5, { state: 'frozen', yaw: 1.56 });
    const eF = frostEnemyState(112, 'hushowl', cx + 2.8, cz + 0.9, { state: 'frozen', yaw: -0.5 });
    enemies.push(eE, eF);
    let cyc = 0;
    const resetShatter = (): void => {
      eE.state = 'frozen';
      eE.x = cx - 3.8;
      eE.z = cz + 0.5;
      blocks.length = 0;
      blocks.push(
        frostBlock(nextBlockId++, 'enemy', 111, cx - 3.9, cz + 0.5, {
          state: 'slide',
          vx: 13,
          vz: 0,
          radius: eE.radius,
        }),
        frostBlock(511, 'enemy', 112, eF.x, eF.z, { left: 0.55, cracks: 0.25, radius: eF.radius })
      );
    };
    resetShatter();
    updateFn = (dt): void => {
      cyc += dt;
      const mover = blocks.find((b) => b.state === 'slide');
      if (mover) {
        mover.x += mover.vx * dt;
        mover.travelled += mover.vx * dt;
        mover.t += dt;
        if (mover.x >= cx + 0.3) {
          const gy = world.heightAt(mover.x, mover.z);
          blocks.splice(blocks.indexOf(mover), 1);
          eE.state = 'dead';
          vfx.burst('iceShatter', { x: mover.x, y: gy + 0.5, z: mover.z } as never, { radius: 1.38 });
        }
      }
      if (cyc > 2.5) {
        cyc = 0;
        resetShatter();
      }
    };
  } else if (mode === 'marks') {
    heroes.push(frostHeroState('glinthare', cx - 1.2, cz - 2.3, 0.2));
    const e1 = frostEnemyState(121, 'glinthare', cx - 2.4, cz + 0.6, { frost: 1, yaw: 0.6 });
    const e2 = frostEnemyState(122, 'hushowl', cx + 0.3, cz + 0.2, { frost: 2, yaw: -0.3 });
    const e3 = frostEnemyState(123, 'mammoss', cx + 2.4, cz + 1.5, { frost: 2, yaw: -0.7 });
    enemies.push(e1, e2, e3);
  } else if (mode === 'glinthare') {
    heroes.push(frostHeroState('hushowl', cx + 0.2, cz - 1.9, 0.2));
    const e = frostEnemyState(131, 'glinthare', cx - 1.6, cz + 2.3, { state: 'charge', attackKind: 'bound' });
    enemies.push(e);
    const spots: [number, number][] = [
      [cx + 0.9, cz + 1.5],
      [cx - 0.7, cz + 0.7],
      [cx + 0.4, cz - 0.7],
    ];
    const starts: [number, number] = [cx - 1.6, cz + 2.3];
    let gt = 0;
    let landed = -1;
    const spotDecals: { destroy(): void; setProgress(p: number): void }[] = [];
    const clearSpot = (): void => {
      for (const d of spotDecals) d.destroy();
      spotDecals.length = 0;
    };
    const begin = (): void => {
      clearSpot();
      for (let k = 0; k < 3; k++) {
        const v = vfx.telegraph({ kind: 'circle', x: spots[k]![0], z: spots[k]![1], radius: 1.3 }, true);
        v.setProgress(0);
        spotDecals.push(v);
      }
      e.attackSeq++;
      e.x = starts[0];
      e.z = starts[1];
      e.state = 'charge';
      e.attackKind = 'bound';
      gt = 0;
      landed = -1;
    };
    begin();
    updateFn = (dt): void => {
      gt += dt;
      const t1 = 0.75;
      const gap = 0.32;
      e.yaw = Math.atan2(heroes[0]!.x - e.x, heroes[0]!.z - e.z);
      if (gt >= t1 + gap * 2 + 0.5 && gt > 2.4) {
        begin();
      }
      for (let k = 0; k < 3; k++) {
        const v = spotDecals[k];
        if (!v) continue;
        const st = k === 0 ? 0 : t1 + gap * (k - 1);
        const landT = t1 + gap * k;
        if (gt < landT) {
          v.setProgress(Math.max(0, Math.min(1, (gt - st) / (k === 0 ? t1 : gap))));
        }
      }
      let nowLand = -1;
      if (gt >= t1 + gap * 2) nowLand = 2;
      else if (gt >= t1 + gap) nowLand = 1;
      else if (gt >= t1) nowLand = 0;
      if (nowLand !== landed) {
        landed = nowLand;
        for (let k = 0; k <= landed; k++) {
          const v = spotDecals[k];
          if (v) {
            v.destroy();
            spotDecals[k] = undefined as never;
          }
        }
        if (landed >= 0) {
          e.x = spots[landed]![0];
          e.z = spots[landed]![1];
          const gy = world.heightAt(e.x, e.z);
          vfx.burst('lightBurst', { x: e.x, y: gy + 0.3, z: e.z } as never, { radius: 0.95 });
          vfx.burst('snowPuff', { x: e.x, y: gy + 0.2, z: e.z } as never, { radius: 0.8 });
        }
      }
      if (gt > t1 + gap * 2 + 0.35) {
        e.state = 'recovery';
        e.attackKind = null;
        e.y = 0;
      } else if (landed >= 0) {
        e.state = 'charge';
        e.attackKind = 'bound';
        const hop = gt - (landed === 0 ? t1 : t1 + gap * landed);
        e.y = Math.abs(Math.sin(hop * 9.0)) * 0.18;
      }
    };
  } else if (mode === 'hushowl') {
    const hero = frostHeroState('glinthare', cx + 0.6, cz + 0.4, Math.PI);
    heroes.push(hero);
    const sx = cx - 2.3;
    const sz = cz + 2.0;
    const e = frostEnemyState(141, 'hushowl', sx, sz, { state: 'charge', attackKind: 'dive', attackSeq: 1 });
    e.yaw = Math.atan2(hero.x - sx, hero.z - sz);
    enemies.push(e);
    let ht = 0;
    let started = false;
    let shadowDecal: { destroy(): void; setProgress(p: number): void } | null = null;
    updateFn = (dt): void => {
      if (!started) {
        started = true;
        ht = 0;
        e.attackSeq++;
        e.x = sx;
        e.z = sz;
        shadowDecal = vfx.telegraph({ kind: 'circle', x: hero.x, z: hero.z, radius: 1.8 }, true);
        shadowDecal.setProgress(0);
      }
      ht += dt;
      if (ht < 1.7) {
        e.state = 'charge';
        e.attackKind = 'dive';
        const rise = Math.min(1, ht / 0.25);
        e.y = 0.3 + rise * 3.1;
        e.x = sx;
        e.z = sz;
        shadowDecal?.setProgress(Math.min(1, ht / 1.7));
      } else if (ht < 3.4) {
        e.state = 'recovery';
        e.attackKind = null;
        e.y = 0;
        e.x = hero.x;
        e.z = hero.z - 0.9;
        if (shadowDecal) {
          shadowDecal.destroy();
          shadowDecal = null;
        }
      } else {
        ht = 0;
        e.attackSeq++;
        e.x = sx;
        e.z = sz;
        e.y = 3.4;
        shadowDecal = vfx.telegraph({ kind: 'circle', x: hero.x, z: hero.z, radius: 1.8 }, true);
        shadowDecal.setProgress(0);
      }
    };
  } else if (mode === 'mammoss') {
    heroes.push(frostHeroState('glinthare', cx + 2.4, cz - 2.2, -0.6));
    const ex = cx - 2.9;
    const ez = cz + 0.2;
    const e = frostEnemyState(151, 'mammoss', ex, ez, {
      state: 'charge',
      attackKind: 'roll',
      attackDir: Math.PI / 2,
      chargeDist: 0,
      yaw: Math.PI / 2,
    });
    enemies.push(e);
    let mt = 0;
    let lineDecal: { destroy(): void; setProgress(p: number): void } | null = null;
    updateFn = (dt): void => {
      mt += dt;
      if (!lineDecal) {
        lineDecal = vfx.telegraph({ kind: 'line', x: ex, z: ez, dir: Math.PI / 2, length: 9.2, width: 1.8 }, true);
      }
      const period = 2.6;
      const ph = mt % period;
      e.state = 'charge';
      e.attackKind = 'roll';
      e.attackDir = Math.PI / 2;
      e.chargeDist = Math.min(6.4, Math.max(0, (ph - 0.1) * 6.0));
      lineDecal.setProgress(Math.min(1, ph / 1.2));
      if (mt > period * 1000) mt = 0;
    };
  } else if (mode === 'sigh-warn' || mode === 'sigh-blow') {
    heroes.push(frostHeroState('glinthare', cx - 1.0, cz - 1.4, 0.4));
    const e1 = frostEnemyState(161, 'glinthare', cx + 2.4, cz + 0.6, { state: 'frozen', yaw: 1.2 });
    enemies.push(e1);
    blocks.push(frostBlock(161, 'enemy', 161, e1.x, e1.z, { left: 0.8, cracks: 0.25, radius: e1.radius }));
    blocks.push(
      frostBlock(521, 'sentinel', 0, cx - 2.6, cz + 1.6, { left: 0.45, radius: FROST_RULE_TUNING.sentinel.radius })
    );
    sigh.dirX = 0.85;
    sigh.dirZ = 0.52;
    const dl = Math.hypot(sigh.dirX, sigh.dirZ);
    sigh.dirX /= dl;
    sigh.dirZ /= dl;
    sigh.state = mode === 'sigh-warn' ? 'warn' : 'blow';
    updateFn = (dt): void => {
      if (sigh.state === 'warn') {
        sigh.t += dt;
        if (sigh.t >= FROST_RULE_TUNING.sigh.warnTime) sigh.t = 0;
        world.setWind?.(sigh.dirX, sigh.dirZ, 0);
      } else {
        sigh.t += dt;
        if (sigh.t >= FROST_RULE_TUNING.sigh.blowTime) sigh.t = 0.15;
        world.setWind?.(sigh.dirX, sigh.dirZ, 1);
      }
    };
  } else if (mode === 'snowman' || mode === 'snowman-pop' || mode === 'wall') {
    const dx = FROST_SNOWMAN.x - FROST_WALL.x;
    const dz = FROST_SNOWMAN.z - FROST_WALL.z;
    const dl = Math.hypot(dx, dz) || 1;
    const ux = dx / dl;
    const uz = dz / dl;
    heroes.push(frostHeroState('glinthare', FROST_SNOWMAN.x + 1.8, FROST_SNOWMAN.z - 0.9, Math.atan2(-1.8, 0.9)));
    if (mode === 'snowman') {
      // static portrait of the frozen snowman and ice wall
    } else {
      let wt = mode === 'snowman-pop' ? 3.34 : 0;
      let respawned = false;
      updateFn = (dt): void => {
        if (mode === 'snowman-pop' && wt < 3.34) wt = 3.34;
        wt += dt;
        if (wt < 0.55) {
          snowman.present = true;
          snowman.x = FROST_SNOWMAN.x;
          snowman.z = FROST_SNOWMAN.z;
          wall.state = 'whole';
          wall.t = 0;
          respawned = false;
        } else if (wt < 1.55) {
          const k = (wt - 0.55) / 1.0;
          snowman.x = FROST_SNOWMAN.x - ux * dl * k;
          snowman.z = FROST_SNOWMAN.z - uz * dl * k;
          snowman.present = true;
          wall.state = 'whole';
        } else if (wt < 3.55) {
          if (wall.state !== 'broken') {
            wall.state = 'broken';
            wall.t = 0;
            snowman.present = false;
            snowman.respawnT = 2;
            const gy = world.heightAt(FROST_WALL.x, FROST_WALL.z);
            vfx.burst('iceShatter', { x: FROST_WALL.x, y: gy + 1.1, z: FROST_WALL.z } as never, { radius: 2.4 });
          }
          wall.t += dt;
          snowman.respawnT = Math.max(0, snowman.respawnT - dt);
        } else if (wt < 5.2) {
          if (!respawned) {
            respawned = true;
            snowman.present = true;
            snowman.x = FROST_SNOWMAN.x;
            snowman.z = FROST_SNOWMAN.z;
            snowman.respawnT = 0;
          }
        } else {
          wt = 0;
        }
      };
    }
  } else if (FROST_BOSS_MODES.includes(mode)) {
    const hx = cx - 1.2;
    const hz = cz - 2.0;
    const hero = frostHeroState('cinderKit', hx, hz, 0.1);
    heroes.push(hero);
    const bx = cx + 0.9;
    const bz = cz + 4.4;
    const byaw = Math.atan2(hx - bx, hz - bz);
    boss = makeQueenState(bx, bz, params.get('face') === 'front' ? 0 : byaw);
    if (mode === 'sentinels') {
      blocks.push(
        frostBlock(531, 'sentinel', 0, cx - 3.9, cz - 0.5, { left: 0.66, radius: FROST_RULE_TUNING.sentinel.radius }),
        frostBlock(532, 'sentinel', 0, cx + 3.3, cz - 0.9, { left: 0.34, radius: FROST_RULE_TUNING.sentinel.radius }),
        frostBlock(533, 'sentinel', 0, cx + 3.5, cz + 2.0, { left: 0.08, radius: FROST_RULE_TUNING.sentinel.radius })
      );
    } else if (mode === 'wake') {
      const sx = cx - 0.6;
      const sz = cz + 0.9;
      blocks.push(frostBlock(534, 'sentinel', 0, sx, sz, { left: 0.04, radius: FROST_RULE_TUNING.sentinel.radius }));
      const aim = Math.atan2(hx - sx, hz - sz);
      const lances: { destroy(): void; setProgress(p: number): void }[] = [];
      updateFn = (_dt, t): void => {
        if (lances.length === 0) {
          for (let k = 0; k < 4; k++) {
            const v = vfx.telegraph(
              { kind: 'line', x: sx, z: sz, dir: aim + (k / 4) * Math.PI * 2, length: 6, width: 1.1 },
              true
            );
            lances.push(v);
          }
        }
        const p = (t % 1.2) / 1.2;
        for (const v of lances) v.setProgress(p);
      };
    } else if (mode === 'spots') {
      boss.crown = 2;
      const ids = [541, 542, 543, 544];
      const at: [number, number][] = [
        [cx - 2.6, cz + 3.4],
        [cx + 4.4, cz + 2.8],
        [cx - 1.0, cz + 0.2],
        [cx + 3.6, cz - 1.6],
      ];
      for (let k = 0; k < at.length; k++) {
        const [x, z] = at[k]!;
        blocks.push(
          frostBlock(ids[k]!, 'sentinel', 0, x, z, {
            left: k === 1 ? 0.2 : 0.8,
            radius: FROST_RULE_TUNING.sentinel.radius,
          })
        );
        const d = Math.hypot(x - bx, z - bz);
        launchSpots.push({ id: ids[k]!, x: x + ((x - bx) / d) * 1.6, z: z + ((z - bz) / d) * 1.6 });
      }
      hero.x = launchSpots[0]!.x;
      hero.z = launchSpots[0]!.z;
      hero.yaw = Math.atan2(bx - hero.x, bz - hero.z);
      hero.targetId = ids[0]!;
    } else if (mode === 'queen') {
      boss.crown = Number(params.get('crown') ?? 2);
      blocks.push(
        frostBlock(535, 'sentinel', 0, cx - 3.4, cz - 0.4, { left: 0.5, radius: FROST_RULE_TUNING.sentinel.radius }),
        frostBlock(536, 'sentinel', 0, cx + 2.6, cz - 1.1, { left: 0.22, radius: FROST_RULE_TUNING.sentinel.radius })
      );
    } else if (mode === 'crown') {
      let ct = 0;
      updateFn = (dt): void => {
        ct += dt;
        boss!.crown = ct < 0.75 ? 3 : ct < 1.15 ? 2 : ct < 1.55 ? 1 : ct < 2.6 ? 0 : 3;
        if (ct > 3.2) ct = 0;
      };
    } else if (mode === 'winter' || mode === 'winter-bite') {
      const spots: [number, number][] = [
        [cx - 1.6, cz - 1.2],
        [cx + 3.6, cz + 1.4],
        [cx - 4.0, cz + 3.0],
      ];
      hero.x = cx - 1.5;
      hero.z = cz - 1.3;
      const w = boss.winter as { t: number; dur: number; phase: number; spots: { x: number; z: number; r: number }[] };
      w.dur = 4.2;
      w.t = mode === 'winter' ? 0.2 : 2.86;
      w.spots = spots.map(([x, z]) => ({ x, z, r: 2.6 }));
      boss.state = 'storm';
      updateFn = (dt): void => {
        w.t += dt;
        if (mode === 'winter') {
          if (w.t > 2.98) w.t = 0.15;
        } else if (w.t > 4.12) {
          w.t = 2.86;
        }
        w.phase = w.t < 3.0 ? 1 : 2;
      };
    } else if (mode === 'freed') {
      boss.state = 'purified';
      boss.eyes01 = 1;
      boss.crown = 3;
      updateFn = (): void => {};
    }
  } else if (mode === 'fishing' || mode === 'fishing-used') {
    curio.kind = 'fishingHole';
    curio.x = FROST_CURIO_FISH.x;
    curio.z = FROST_CURIO_FISH.z;
    curio.islet = FROST_CURIO_FISH.islet;
    curio.progress = mode === 'fishing-used' ? 1 : 0.55;
    curio.used = mode === 'fishing-used';
    const hx = curio.x + 1.55;
    const hz = curio.z + 0.95;
    heroes.push(frostHeroState('glinthare', hx, hz, Math.atan2(curio.x - hx, curio.z - hz)));
  } else if (mode === 'tent' || mode === 'tent-used') {
    curio.kind = 'woolTent';
    curio.x = FROST_CURIO_TENT.x;
    curio.z = FROST_CURIO_TENT.z;
    curio.islet = FROST_CURIO_TENT.islet;
    curio.progress = mode === 'tent-used' ? 1 : 0.5;
    curio.used = mode === 'tent-used';
    const hx = curio.x + 1.6;
    const hz = curio.z + 1.1;
    heroes.push(frostHeroState('glinthare', hx, hz, Math.atan2(curio.x - hx, curio.z - hz)));
  } else if (mode === 'echo') {
    const nx = Math.cos(FROST_ECHO.angle);
    const nz = Math.sin(FROST_ECHO.angle);
    const hx = FROST_ECHO.x + nx * 1.95;
    const hz = FROST_ECHO.z + nz * 1.95;
    heroes.push(frostHeroState('glinthare', hx, hz, Math.atan2(-nx, -nz)));
  } else {
    // kit modes
    if (mode === 'snowDouble') {
      heroes.push(frostHeroState('glinthare', cx - 1.6, cz + 0.1, 0.7));
      frostKits.hares.push({ x: cx + 0.7, z: cz + 0.8, remaining: 2.3, duration: 2.5, castId: 1, view: null });
      let at = 0;
      updateFn = (dt): void => {
        at += dt;
        const h = frostKits.hares[0]!;
        const cyc = at % 2.9;
        h.remaining = Math.max(0.08, 2.5 - cyc);
      };
    } else if (mode === 'glitter') {
      const hero = frostHeroState('glinthare', cx - 2.0, cz, 0.2);
      heroes.push(hero);
      frostKits.runs.push({
        heroIndex: 0,
        remaining: 4,
        speedMul: 1.35,
        dropT: 0.08,
        lastX: hero.x,
        lastZ: hero.z,
        castId: 1,
      });
      let gt = 0;
      let dropT = 0;
      updateFn = (dt, t): void => {
        gt += dt;
        const ang = t * 1.25 + 0.4;
        hero.x = cx + Math.cos(ang) * 2.2;
        hero.z = cz + Math.sin(ang) * 2.1;
        const tx = -Math.sin(ang) * 2.2;
        const tz = Math.cos(ang) * 2.1;
        hero.yaw = Math.atan2(tx, tz);
        hero.castId = 1;
        const run = frostKits.runs[0]!;
        run.remaining = Math.max(0.2, 4 - (gt % 4.2));
        dropT += dt;
        if (dropT > 0.42) {
          dropT = 0;
          const view = vfx.telegraph({ kind: 'circle', x: hero.x, z: hero.z, radius: 0.95 }, false, 0xffd15c);
          view.setProgress(1);
          frostKits.trails.push({
            x: hero.x,
            z: hero.z,
            radius: 0.95,
            remaining: 2,
            castId: 1,
            view,
          });
          vfx.burst('dashTrail', { x: hero.x, y: world.heightAt(hero.x, hero.z) + 0.25, z: hero.z } as never, {
            color: 0xffd15c,
          });
        }
        for (let i = frostKits.trails.length - 1; i >= 0; i--) {
          const tr = frostKits.trails[i]!;
          tr.remaining -= dt;
          if (tr.remaining <= 0) {
            tr.view?.destroy();
            frostKits.trails.splice(i, 1);
          }
        }
      };
    } else if (mode === 'dive') {
      const hero = frostHeroState('hushowl', cx - 1.5, cz + 1.6, Math.atan2(3.0, -2.4));
      heroes.push(hero);
      const sx = cx - 1.5;
      const sz = cz + 1.6;
      const tx = cx + 1.5;
      const tz = cz - 0.8;
      let dtT = 0;
      updateFn = (dt): void => {
        dtT += dt;
        const cyc = dtT % 1.75;
        if (cyc < 0.95) {
          const k = Math.min(1, cyc / 0.7);
          hero.leapDur = 0.7;
          hero.leapT = Math.max(0.001, k * 0.7);
          hero.leapKind = null;
          hero.x = sx + (tx - sx) * k;
          hero.z = sz + (tz - sz) * k;
          hero.y = Math.sin(k * Math.PI) * 2.2;
          hero.anim = { name: 'leap', duration: 0.7, seq: 1 };
          if (cyc > 0.72) hero.leapT = 0.7;
        } else {
          hero.leapDur = 0;
          hero.leapT = 0;
          hero.y = 0;
          hero.x = tx;
          hero.z = tz;
          hero.anim = { name: null, duration: 0, seq: 2 };
        }
      };
    } else if (mode === 'blizzard') {
      const yaw = 2.0;
      const hero = frostHeroState('hushowl', cx - 1.9, cz + 0.7, yaw);
      heroes.push(hero);
      let bt = 0;
      let castId = 0;
      let seq = 0;
      const begin = (): void => {
        bt = 0;
        castId++;
        seq++;
        hero.castId = castId;
        hero.anim = { name: 'cast', duration: 0.3, seq };
      };
      begin();
      updateFn = (dt): void => {
        bt += dt;
        if (bt > 1.5) begin();
        if (bt > 0.32 && hero.anim.name === 'cast') {
          hero.anim = { name: null, duration: 0, seq: ++seq };
        }
      };
    } else if (mode === 'snowball') {
      const hero = frostHeroState('mammoss', cx - 2.6, cz + 0.3, Math.PI / 2);
      heroes.push(hero);
      const roll: FrostRollState = {
        x: hero.x,
        z: hero.z,
        dirX: 1,
        dirZ: 0,
        travelled: 0,
        maxDist: FROST_KITS.snowball.range * 0.66,
        radius: FROST_KITS.snowball.radiusStart,
        damage: FROST_KITS.snowball.damageStart,
        castId: 1,
        hitIds: new Set<number>(),
        hitCrystalIds: new Set<number>(),
        vfxT: 0,
      };
      frostKits.rolls.push(roll);
      let vfxT = 0;
      updateFn = (dt): void => {
        roll.travelled += FROST_KITS.snowball.speed * dt;
        if (roll.travelled > roll.maxDist - 0.6) roll.travelled = 0;
        const k = Math.min(1, roll.travelled / roll.maxDist);
        roll.x = hero.x + roll.travelled;
        roll.z = hero.z;
        roll.radius =
          FROST_KITS.snowball.radiusStart + (FROST_KITS.snowball.radiusEnd - FROST_KITS.snowball.radiusStart) * k;
        roll.damage =
          FROST_KITS.snowball.damageStart + (FROST_KITS.snowball.damageEnd - FROST_KITS.snowball.damageStart) * k;
        vfxT -= dt;
        if (vfxT <= 0) {
          vfxT = FROST_KITS.snowball.vfxInterval;
          const py = world.heightAt(roll.x, roll.z);
          vfx.burst('snowPuff', { x: roll.x, y: py + 0.2, z: roll.z } as never, { radius: roll.radius });
        }
      };
    } else if (mode === 'huddle') {
      heroes.push(frostHeroState('mammoss', cx, cz, 0.4));
      frostKits.huddles.push({ heroIndex: 0, remaining: 2.4, shield: 20, full: 20, castId: 1 });
      let ht = 0;
      updateFn = (dt): void => {
        ht += dt;
        const rem = 3 - (ht % 3.45);
        frostKits.huddles[0]!.remaining = rem > 0.05 ? rem : 0.05;
      };
    } else {
      // kits overview
      const h0 = frostHeroState('glinthare', cx - 2.1, cz + 0.4, 0.6);
      const h1 = frostHeroState('hushowl', cx + 0.3, cz - 0.7, 2.0);
      const h2 = frostHeroState('mammoss', cx + 2.1, cz + 0.6, -0.4);
      heroes.push(h0, h1, h2);
      activeIndex = 0;
      frostKits.hares.push({ x: cx - 0.9, z: cz + 1.3, remaining: 2.2, duration: 2.5, castId: 1, view: null });
      frostKits.huddles.push({ heroIndex: 2, remaining: 2.4, shield: 20, full: 20, castId: 1 });
      const roll: FrostRollState = {
        x: h2.x,
        z: h2.z + 0.3,
        dirX: -0.55,
        dirZ: 0.83,
        travelled: 0,
        maxDist: 5,
        radius: 0.75,
        damage: 18,
        castId: 1,
        hitIds: new Set<number>(),
        hitCrystalIds: new Set<number>(),
        vfxT: 0,
      };
      frostKits.rolls.push(roll);
      const view = vfx.telegraph({ kind: 'circle', x: roll.x, z: roll.z, radius: 0.95 }, false, 0xffd15c);
      view.setProgress(1);
      frostKits.trails.push({ x: roll.x - 1.2, z: roll.z - 1.8, radius: 0.95, remaining: 1.6, castId: 1, view });
      let kt = 0;
      updateFn = (dt): void => {
        kt += dt;
        frostKits.hares[0]!.remaining = Math.max(0.08, 2.5 - (kt % 2.9));
        const rem = 3 - (kt % 3.45);
        frostKits.huddles[0]!.remaining = rem > 0.05 ? rem : 0.05;
        const rk = (kt * 1.3) % 1;
        roll.travelled = rk * roll.maxDist;
        roll.x = h2.x + roll.dirX * roll.travelled;
        roll.z = h2.z + roll.dirZ * roll.travelled;
        h1.castId = Math.floor(kt / 1.5) + 1;
        h1.anim = { name: kt % 1.5 < 0.32 ? 'cast' : null, duration: 0.3, seq: Math.floor(kt / 1.5) + 1 };
      };
    }
  }

  // ---------- stub wiring ----------
  const game = {
    mode: 'playing',
    time: 0,
    islet: frostIslet,
    activeIndex,
    heroes,
    enemies,
    assists: [],
    projectiles: [],
    kits: { visuals: [] as KitVisual[] },
    frostKits,
    boons,
    vfx,
    boss,
    arenaCenterX: cx,
    arenaCenterZ: cz,
    arenaRadius: arenaR,
    activeHero(): HeroState | null {
      return heroes[activeIndex] ?? heroes[0] ?? null;
    },
    rule: {
      blocks,
      launchSpots,
      sigh,
      wall,
      snowman,
      curio,
      crystals: [],
      stalactites: [],
      lights: [],
    },
  } as unknown as Game;

  const stubObj: Stub = {
    game,
    update(dt: number): void {
      const g = game as unknown as { time: number };
      g.time += dt;
      updateFn(dt, g.time);
      for (const b of blocks) {
        if (b.kind !== 'enemy') continue;
        for (const e of enemies) {
          if (e.id === b.enemyId && e.state === 'frozen') {
            e.x = b.x;
            e.z = b.z;
          }
        }
      }
    },
  };

  frostReady = (async () => {
    await loadCreatures();
    const ids = new Set<CreatureId>();
    for (const h of heroes) ids.add(h.id as CreatureId);
    for (const e of enemies) ids.add(e.wild as CreatureId);
    if (boss) ids.add('frostQueen');
    if (ids.size > 0) await ensureCreatures([...ids]);
    for (let i = 0; i < heroes.length; i++) {
      const h = heroes[i]!;
      const view = createCreature(h.id as CreatureId);
      const scale = PLAYABLES[h.id as keyof typeof PLAYABLES]?.viewScale ?? 1.0;
      view.root.scale.setScalar(scale);
      scene.add(view.root);
      frostActors.push({ view, kind: 'hero', index: i, scale });
    }
    for (let i = 0; i < enemies.length; i++) {
      const e = enemies[i]!;
      const view = createCreature(e.wild as CreatureId);
      const scale = TUNING.visual.enemyScale * (e.elite ? TUNING.visual.eliteScale : 1);
      view.root.scale.setScalar(scale);
      scene.add(view.root);
      frostActors.push({ view, kind: 'enemy', index: i, scale });
    }
    if (boss) {
      const view = createCreature('frostQueen');
      view.setBlight(mode === 'freed' ? 0 : 1);
      const scale = TUNING.visual.enemyScale;
      view.root.scale.setScalar(scale);
      scene.add(view.root);
      frostActors.push({ view, kind: 'boss', index: 0, scale });
    }
  })();

  return stubObj;
}

const def1 = CAVE_ISLET_DEFS[1]!;
const c1 = { x: def1.x, z: def1.z };

if (frostStage) {
  setCreatureLighting('frost');
  stub = setupFrostStage();
} else if (emberStage) {
  stub = setupEmberStage();
} else if (mode === 'overview' || mode === 'stalactites') {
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
if (emberStage) {
  emberViews = createEmberViews(viewDeps);
  kitViews = createKitViews(viewDeps);
} else if (frostStage) {
  frostViews = createFrostViews(viewDeps);
  kitViews = createKitViews(viewDeps);
} else {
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
}

let time = 0;
let frameCount = 0;
function simulate(dt: number): void {
  time += dt;
  if (stub) stub.update(dt);
  placeCamera();
  world.update(dt, worldFocus);
  if (emberStage) syncEmberActors(dt);
  if (frostStage) syncFrostActors(dt);
  if (cavesViews && stub) cavesViews.sync(stub.game, dt, time);
  if (emberViews && stub) emberViews.sync(stub.game, dt, time);
  if (frostViews && stub) frostViews.sync(stub.game, dt, time);
  if (kitViews && stub) kitViews.sync(stub.game, dt, time);
  if (stair && freezeT === null) stair.update(dt);
  vfx.update(dt, camera);
}

// draw one frame before capturing memory baseline
if (params.get('ui') === '1') document.body.classList.add('ui');
if ((emberStage || frostStage) && freezeT !== null) {
  const steps = Math.ceil(freezeT / (1 / 60));
  for (let i = 0; i < steps; i++) simulate(1 / 60);
  if (emberStage) emberFrozen = true;
  else frostFrozen = true;
  renderer.render(scene, camera);
} else {
  simulate(0.016);
  renderer.render(scene, camera);
}

const buttons = document.getElementById('modes');
if (buttons) {
  const names = frostStage
    ? FROST_MODES
    : emberStage
      ? [
          'overview',
          'cool',
          'glass',
          'empty',
          'surges',
          'surge-drain',
          'titan',
          'drink',
          'denied',
          'hot',
          'freed',
          'kits',
          'cloak',
          'hide',
          'tusk',
          'hop',
          'boil',
          'tongue',
          'brazier',
          'spring',
          'echo',
        ]
      : ['overview', 'stalactites', 'pool', 'nest', 'echo', 'kits', 'stair'];
  for (const name of names) {
    const b = document.createElement('button');
    b.textContent = name;
    b.className = name === mode ? 'on' : '';
    b.addEventListener('click', () => {
      const next = new URLSearchParams(location.search);
      next.set('view', name);
      next.delete('freeze');
      location.search = next.toString();
    });
    buttons.appendChild(b);
  }
}
if (emberStage) document.title = 'Ember Hollow — Stage Views';
if (frostStage) document.title = 'Frostpeak Summit — Stage Views';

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
  whenReady(): Promise<void>;
  advance(seconds: number): void;
  emberTrigger(kind: string, arg?: number): void;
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
    const emberVisible = emberActors.map((a) => a.view.root.visible);
    const frostVisible = frostActors.map((a) => a.view.root.visible);
    world.root.visible = false;
    vfx.root.visible = false;
    for (const a of emberActors) a.view.root.visible = false;
    for (const a of frostActors) a.view.root.visible = false;
    renderer.info.reset();
    renderer.render(scene, camera);
    const calls = renderer.info.render.calls;
    const triangles = renderer.info.render.triangles;
    world.root.visible = worldVisible;
    vfx.root.visible = vfxVisible;
    for (let i = 0; i < emberActors.length; i++) emberActors[i]!.view.root.visible = emberVisible[i]!;
    for (let i = 0; i < frostActors.length; i++) frostActors[i]!.view.root.visible = frostVisible[i]!;
    renderer.info.reset();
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
      const cv = frostStage ? createFrostViews(deps) : emberStage ? createEmberViews(deps) : createCavesViews(deps);
      if (stub) cv.sync(game, 1 / 60, 10 + i * 0.2);
      renderer.render(scene, camera);
      cv.dispose();
      const kv = createKitViews(deps);
      if (stub) kv.sync(game, 1 / 60, 10 + i * 0.2);
      renderer.render(scene, camera);
      kv.dispose();
      if (!emberStage && !frostStage) {
        const st = createCrystalStair(deps);
        st.open(focus.x + 1.6, focus.z + 2.0);
        for (let k = 0; k < 12; k++) st.update(1 / 60);
        renderer.render(scene, camera);
        st.dispose();
      }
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
  whenReady(): Promise<void> {
    if (frostStage) {
      return frostReady.then(() => {
        if (!stub) return;
        syncFrostActors(0);
        if (frostViews) frostViews.sync(stub.game, 0, time);
        renderer.render(scene, camera);
      });
    }
    return emberStage
      ? emberReady.then(() => {
          if (!stub) return;
          syncEmberActors(0);
          if (emberViews) emberViews.sync(stub.game, 0, time);
          renderer.render(scene, camera);
        })
      : Promise.resolve();
  },
  advance(seconds: number): void {
    const step = Math.max(0, Math.min(5, Number.isFinite(seconds) ? seconds : 0));
    const wasEmberFrozen = emberFrozen;
    const wasFrostFrozen = frostFrozen;
    emberFrozen = false;
    frostFrozen = false;
    const steps = Math.max(1, Math.ceil(step * 60));
    const dt = step / steps;
    for (let i = 0; i < steps; i++) simulate(dt);
    emberFrozen = wasEmberFrozen;
    frostFrozen = wasFrostFrozen;
    renderer.render(scene, camera);
  },
  emberTrigger(kind: string, arg = 0): void {
    if (emberStage) emberTrigger(kind, arg);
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
  if (!((emberStage && emberFrozen) || (frostStage && frostFrozen))) simulate(dt);
  renderer.render(scene, camera);
  const hud = document.getElementById('hud');
  if (hud && params.get('hud') === '1') {
    const info = renderer.info.render;
    hud.textContent = `fps ${(1 / Math.max(dt, 0.001)).toFixed(0)} calls ${info.calls} tris ${info.triangles} f${frameCount}`;
  }
}
requestAnimationFrame(frame);
