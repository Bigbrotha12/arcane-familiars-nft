import * as THREE from 'three';
import type { Game } from '../game/sim.ts';
import type { CavesRule } from '../game/caves/rule.ts';
import type { EnemyState, HeroState } from '../game/entities.ts';
import { createCavesViews } from '../view/caves.ts';
import { createKitViews } from '../view/kits.ts';
import { createEmberViews } from '../view/ember.ts';
import { createCrystalStair } from '../view/stair.ts';
import { createVfx, type VfxSystemFull } from '../vfx/index.ts';
import { createCavesWorld, getCavesWorldDev } from '../world/caves/world.ts';
import { createEmberWorld, getEmberWorldDev } from '../world/ember/world.ts';
import { CAVE_ISLET_DEFS, CAVES_CRYSTALS, CAVES_ECHO } from '../world/caves/layout.ts';
import { EMBER_CHANNELS, EMBER_CURIO, EMBER_ECHO, EMBER_ISLET_DEFS, EMBER_POOLS } from '../world/ember/layout.ts';
import { createWorld, getWorldDev } from '../world/index.ts';
import { ISLET_DEFS } from '../world/layout.ts';
import { CAVE_KITS } from '../game/caves/kits.ts';
import type { KitVisual } from '../game/caves/kits.ts';
import { RULE_TUNING } from '../game/caves/tuning-rule.ts';
import { TUNING } from '../game/tuning.ts';
import type { WorldView } from '../core/contracts.ts';
import type { CreatureId, CreatureView } from '../core/contracts.ts';
import { createCreature, ensureCreatures, loadCreatures } from '../creatures/index.ts';

const params = new URLSearchParams(location.search);
const quality: 'high' | 'low' = params.get('quality') === 'low' ? 'low' : 'high';
const emberStage = params.get('stage') === 'ember';
const emberMode = params.get('view') ?? 'overview';
const mode = emberStage ? emberMode : (params.get('view') ?? 'overview');
const usedParam = params.get('used') === '1';
const holdParam = Math.max(0, Math.min(1, Number(params.get('hold') ?? 0) || 0));
const freezeParam = params.get('freeze');
const freezeT = freezeParam !== null && freezeParam !== '' ? Math.max(0, Number(freezeParam) || 0) : null;
const caveMode = !emberStage && mode !== 'kits' && mode !== 'stair';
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
const focus = new THREE.Vector3();
let zoom = 1;
const EMBER_KIT_MODES = ['kits', 'cloak', 'hide', 'tusk', 'hop', 'boil', 'tongue'];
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
if (!caveMode && !emberStage) getWorldDev(world)?.forceBloom(4, 1);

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

const def1 = CAVE_ISLET_DEFS[1]!;
const c1 = { x: def1.x, z: def1.z };

if (emberStage) {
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
  if (cavesViews && stub) cavesViews.sync(stub.game, dt, time);
  if (emberViews && stub) emberViews.sync(stub.game, dt, time);
  if (kitViews && stub) kitViews.sync(stub.game, dt, time);
  if (stair && freezeT === null) stair.update(dt);
  vfx.update(dt, camera);
}

// draw one frame before capturing memory baseline
if (params.get('ui') === '1') document.body.classList.add('ui');
if (emberStage && freezeT !== null) {
  const steps = Math.ceil(freezeT / (1 / 60));
  for (let i = 0; i < steps; i++) simulate(1 / 60);
  emberFrozen = true;
  renderer.render(scene, camera);
} else {
  simulate(0.016);
  renderer.render(scene, camera);
}

const buttons = document.getElementById('modes');
if (buttons) {
  const names = emberStage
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
    const actorVisible = emberActors.map((a) => a.view.root.visible);
    world.root.visible = false;
    vfx.root.visible = false;
    for (const a of emberActors) a.view.root.visible = false;
    renderer.info.reset();
    renderer.render(scene, camera);
    const calls = renderer.info.render.calls;
    const triangles = renderer.info.render.triangles;
    world.root.visible = worldVisible;
    vfx.root.visible = vfxVisible;
    for (let i = 0; i < emberActors.length; i++) emberActors[i]!.view.root.visible = actorVisible[i]!;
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
      const cv = emberStage ? createEmberViews(deps) : createCavesViews(deps);
      if (stub) cv.sync(game, 1 / 60, 10 + i * 0.2);
      renderer.render(scene, camera);
      cv.dispose();
      const kv = createKitViews(deps);
      if (stub) kv.sync(game, 1 / 60, 10 + i * 0.2);
      renderer.render(scene, camera);
      kv.dispose();
      if (!emberStage) {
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
    const wasFrozen = emberFrozen;
    emberFrozen = false;
    const steps = Math.max(1, Math.ceil(step * 60));
    const dt = step / steps;
    for (let i = 0; i < steps; i++) simulate(dt);
    emberFrozen = wasFrozen;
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
  if (!(emberStage && emberFrozen)) simulate(dt);
  renderer.render(scene, camera);
  const hud = document.getElementById('hud');
  if (hud && params.get('hud') === '1') {
    const info = renderer.info.render;
    hud.textContent = `fps ${(1 / Math.max(dt, 0.001)).toFixed(0)} calls ${info.calls} tris ${info.triangles} f${frameCount}`;
  }
}
requestAnimationFrame(frame);
