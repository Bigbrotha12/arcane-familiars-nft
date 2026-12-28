import { clearBlows, updateBlows } from './blows.ts';
import type { Blow } from './blows.ts';
import { Vector3 } from 'three';
import { ELEMENT_COLOR } from '../core/contracts.ts';
import type { Bonds, DeniedCounts } from '../core/contracts.ts';
import type {
  Element,
  Islet,
  ProjectileView,
  TelegraphShape,
  TelegraphView,
  VfxName,
  WildId,
} from '../core/contracts.ts';
import type {
  AssistState,
  BossState,
  CrystalDrop,
  CrystalState,
  Decoy,
  DelayedStrike,
  EnemyState,
  GameEvent,
  GameStats,
  GoneRecord,
  GustZone,
  HealPool,
  HeroState,
  InputFrame,
  ProjectileState,
  RingAttack,
  SimDeps,
  WaveEffect,
} from './entities.ts';
import { clearInputFrame, createInputFrame } from './entities.ts';
import { BOON_BY_ID, FIXED_DT, TUNING, tokensForStage } from './tuning.ts';
import { clamp, dist, elementBurst, mulberry32, wrapAngle, yawFromDir } from './util.ts';
import type { Rng } from './util.ts';
import {
  cancelEnemyAttack,
  damageEnemy,
  damageHero,
  downHero,
  healHero,
  healTeam,
  sfx,
  showDamageNumber,
  triggerSteamAt as triggerSteamImpl,
} from './combat.ts';
import {
  createBuffers,
  createHeroStates,
  createLatch,
  clearLatch,
  latchFrame,
  placeHeroes,
  tickHeroTimers,
  updateActiveHero,
  healHeroById,
} from './heroes.ts';
import { spawnEnemy, updateEnemies } from './enemies.ts';
import { addAssist, updateAssists, allyDamageStyle } from './assist.ts';
import { disposeCaveAllies } from './caves/allies.ts';
import { absorbHeroDamage, clearKitState, createKitState, kitStepPost, kitStepPre } from './caves/kits.ts';
import type { KitState } from './caves/kits.ts';
import { clearEmberKitState, createEmberKitState, emberKitStep } from './ember/kits.ts';
import type { EmberKitState } from './ember/kits.ts';
import { clearFrostKitState, createFrostKitState, frostKitStep } from './frost/kits.ts';
import type { FrostKitState } from './frost/kits.ts';
import { clearForestKitState, createForestKitState, forestKitStep } from './forest/kits.ts';
import type { ForestKitState } from './forest/kits.ts';
import { archiveGuardFactor, archiveKitStep, clearArchiveKitState, createArchiveKitState } from './archive/kits.ts';
import type { ArchiveKitState } from './archive/kits.ts';
import { createSenses, resetSenses, tickSenses } from './senses.ts';
import type { Senses } from './senses.ts';
import { MEADOW } from './stages/meadow.ts';
import type { AimProp, CastKind, HitInfo, StageDef, StageRule } from './stages/types.ts';
import { Director } from './director.ts';
import { HitStopBudget, ImpactAccumulator } from './impact.ts';
import type { Tutorial } from './tutorial.ts';
import type { Buffers, PressLatch } from './heroes.ts';
import { REACTION_NAMES } from './tuning.ts';
import type { AbilityId, ComboId, ReactionKind } from './tuning.ts';

export interface SpawnProjectileParams {
  kind: ProjectileState['kind'];
  element: Element;
  owner: 'hero' | 'enemy';
  source: string;
  x: number;
  y: number;
  z: number;
  dirX: number;
  dirZ: number;
  speed: number;
  radius: number;
  damage: number;
  maxT: number;
  homing: number;
  assistWild?: import('../core/contracts.ts').WildId;
  ignoreHero?: boolean;
  ownerId?: number | null;
  heavy?: boolean;
  castId?: number;
  ability?: boolean;
  returns?: boolean;
}

/** Seconds a returning shot has to reach the hero again. */
const RETURN_TIME = 1.5;

export class Game {
  seed: number;
  rng: Rng;
  world: SimDeps['world'];
  vfx: SimDeps['vfx'];
  audio: SimDeps['audio'];
  stage: SimDeps['stage'];
  stageDef: StageDef;
  rule: StageRule | null;

  mode: 'playing' | 'victory' | 'defeat' = 'playing';
  time = 0;
  realTime = 0;
  finishT = 0;
  accumulator = 0;
  alpha = 0;

  islet = 0;
  arenaCenterX = 0;
  arenaCenterZ = 0;
  arenaRadius = 12;
  arenaBaseRadius = 12;
  arenaLocked = false;

  heroes: HeroState[];
  activeIndex = 0;
  assists: AssistState[] = [];
  enemies: EnemyState[] = [];
  boss: BossState | null = null;
  projectiles: ProjectileState[] = [];
  pools: HealPool[] = [];
  waves: WaveEffect[] = [];
  strikes: DelayedStrike[] = [];
  decoys: Decoy[] = [];
  thorns: import('./entities.ts').ThornZone[] = [];
  tornadoes: import('./entities.ts').TornadoZone[] = [];
  heroGusts: import('./entities.ts').HeroGust[] = [];
  reactionFx: import('./entities.ts').ReactionFx[] = [];
  gone: GoneRecord[] = [];
  events: GameEvent[] = [];
  tokenHolders = new Set<number>();
  maxTokens: number = TUNING.enemyMaxTokens;
  crystals: CrystalState[] = [];
  drops: CrystalDrop[] = [];
  gustZones: GustZone[] = [];
  ringAttacks: RingAttack[] = [];
  bondedT = 0;
  /** While it runs, "next familiar" is ignored, so an accidental double press swaps once. */
  swapLockT = 0;
  auroraT = 0;
  paused = false;
  surfaceTick = 0;
  impact = new ImpactAccumulator();
  hitStopBudget = new HitStopBudget(
    TUNING.impact.hitStopBudgetCap,
    TUNING.impact.hitStopRefillPerSec,
    TUNING.impact.hitStopMinGrant
  );
  denied: DeniedCounts = { q: 0, e: 0, dodge: 0, swap: 0 };
  denyPending = { q: false, e: false, dodge: false, swap: false };
  lastDeniedT = -99;
  fxRings: { view: TelegraphView; t: number; dur: number; x: number; z: number; follow: boolean }[] = [];
  trainingEnemy: EnemyState | null = null;
  trainingAllowWaver = false;
  noHeroDown = false;
  tutorial: Tutorial | null = null;
  onHeroHitEnemy: ((e: EnemyState, amount: number, heavy: boolean, source: string) => void) | null = null;
  onAbilityUsed: ((hero: HeroState, slot: 'q' | 'e') => void) | null = null;
  onTame: ((e: EnemyState) => void) | null = null;
  onReaction: ((e: EnemyState, combo: ComboId) => void) | null = null;
  private lastSteamX = 0;
  private lastSteamZ = 0;
  private lastSteamT = -99;
  private steamHandler: (x: number, z: number) => void;

  director = new Director();
  boons = new Set<string>();
  boonOrder: string[] = [];
  boonProcs: Record<string, number> = {};
  stats: GameStats = {
    spawned: 0,
    defeated: 0,
    tamed: [],
    reactions: 0,
    damageBySource: {},
    damageBySourceWhileAlly: {},
    damageTakenBySource: {},
    deathsByIslet: {},
    hurtCount: 0,
  };
  tutorialFlags = { moved: false, attacked: false, dodged: false, swapped: false, reacted: false, tamed: false };
  combo = 0;
  comboTimer = 0;
  bestCombo = 0;
  /** A hit landed harder or softer because of the place. */
  affinitySeen = false;
  nextCrit = false;
  slowmoT = 0;
  slowmoFactor = 1;
  slowmoReturn = 0;
  vignette = 0;
  god = false;
  shakeEnabled = true;
  stoneheartUsed = false;
  starGuardT = 0;
  starCometT = 0;
  perfectDodges = 0;
  healSfxCd = 0;
  castSeq = 0;
  /** The last ability a hero used; what Quillcoil casts is left out, since its Rewrite repeats the others. */
  lastAbility: { heroIndex: number; id: AbilityId } | null = null;
  /** Strength of single casts by castId; a cast that is not in here has full strength. */
  /** How long the attack button has been down. */
  attackHoldT = 0;
  chargeHum = false;
  /** Parts of charged attacks still on their way. */
  blows: Blow[] = [];
  readonly castPower = new Map<number, number>();
  /** Strength of the combos a cast sets off, by castId; full strength for a cast that is not in here. */
  private readonly castCombo = new Map<number, number>();
  /** Casts whose hits, marks and areas carry another element than their ability's own. */
  readonly castElement = new Map<number, Element>();
  starGuardCastId = 0;
  /** Refilled for every hero shot each step; rules must copy what they keep. */
  private readonly shotHit: HitInfo = {
    heroHit: false,
    heavy: false,
    ability: false,
    dirX: 0,
    dirZ: 0,
    castId: 0,
  };
  tameTarget: EnemyState | null = null;
  tameLoopActive = false;
  buffers: Buffers;
  latch: PressLatch = createLatch();
  private reactionLabelT: Record<ReactionKind, number> = { steam: -99, prism: -99, solar: -99, gale: -99, bloom: -99 };
  frame: InputFrame = createInputFrame();
  nextId = 1;

  abilityTelegraph: TelegraphView | null = null;
  vineTelegraph: TelegraphView | null = null;
  tmpVec = new Vector3();
  private moveFrom = new Vector3();
  private moveTo = new Vector3();
  moveResX = 0;
  moveResZ = 0;
  private pocketProbeT = 0;
  private pocketHoldT = 0;
  private pocketDirX = 0;
  private pocketDirZ = 0;
  private movedInit = false;
  private disposed = false;

  team: import('../core/contracts.ts').PlayableId[] = ['cinderKit', 'cometPup', 'rippleDrake'];
  kits: KitState;
  emberKits: EmberKitState;
  frostKits: FrostKitState;
  forestKits: ForestKitState;
  archiveKits: ArchiveKitState;
  readonly senses: Senses = createSenses();
  private readonly bonds: Bonds;

  /** Factor on the damage the heroes take. */
  private readonly ease: number;

  constructor(
    deps: SimDeps,
    seed: number,
    team: readonly import('../core/contracts.ts').PlayableId[] = ['cinderKit', 'cometPup', 'rippleDrake'],
    stageDef: StageDef = MEADOW,
    bonds: Bonds = {},
    ease = 1
  ) {
    this.ease = ease;
    this.world = deps.world;
    this.vfx = deps.vfx;
    this.audio = deps.audio;
    this.stage = deps.stage;
    this.stageDef = stageDef;
    this.rule = stageDef.createRule ? stageDef.createRule() : null;
    this.seed = seed;
    this.rng = mulberry32(seed);
    this.team = team.slice(0, 3);
    this.bonds = bonds;
    this.buffers = createBuffers();
    this.heroes = this.freshHeroes();
    this.steamHandler = (x: number, z: number) => this.onWorldSteam(x, z);
    this.world.onSteam = this.steamHandler;
    this.kits = createKitState();
    this.emberKits = createEmberKitState();
    this.frostKits = createFrostKitState();
    this.forestKits = createForestKitState();
    this.archiveKits = createArchiveKitState();
    this.resetRun(seed);
  }

  private freshHeroes(): HeroState[] {
    const heroes = createHeroStates(this.team, this.bonds);
    for (const hero of heroes) hero.takenMul *= this.ease;
    return heroes;
  }

  private onWorldSteam(x: number, z: number): void {
    if (this.mode !== 'playing' || this.paused) return;
    if (
      this.time - this.lastSteamT < TUNING.surface.steamThrottle &&
      dist(x, z, this.lastSteamX, this.lastSteamZ) < 3.5
    )
      return;
    this.lastSteamT = this.time;
    this.lastSteamX = x;
    this.lastSteamZ = z;
    this.triggerSteam(x, z, TUNING.surface.steamRadius);
  }

  resetRun(seed: number): void {
    this.seed = seed;
    this.rng = mulberry32(seed);
    this.mode = 'playing';
    this.time = 0;
    this.realTime = 0;
    this.finishT = 0;
    this.accumulator = 0;
    this.alpha = 0;
    this.islet = 0;
    this.arenaLocked = false;
    this.heroes = this.freshHeroes();
    clearKitState(this);
    clearEmberKitState(this);
    clearFrostKitState(this);
    clearForestKitState(this);
    clearArchiveKitState(this);
    clearBlows(this);
    resetSenses(this);
    this.activeIndex = 0;
    this.assists = [];
    this.enemies = [];
    this.boss = null;
    this.projectiles = [];
    this.pools = [];
    this.waves = [];
    this.strikes = [];
    this.decoys = [];
    this.thorns = [];
    this.tornadoes = [];
    this.heroGusts = [];
    this.reactionFx = [];
    this.gone = [];
    this.events = [];
    this.tokenHolders.clear();
    this.maxTokens = TUNING.enemyMaxTokens;
    this.crystals = [];
    this.drops = [];
    this.gustZones = [];
    this.ringAttacks = [];
    this.bondedT = 0;
    this.swapLockT = 0;
    this.auroraT = 0;
    this.paused = false;
    this.surfaceTick = 0;
    this.impact = new ImpactAccumulator();
    this.hitStopBudget.reset();
    this.denied = { q: 0, e: 0, dodge: 0, swap: 0 };
    this.denyPending = { q: false, e: false, dodge: false, swap: false };
    this.lastDeniedT = -99;
    this.fxRings = [];
    this.trainingEnemy = null;
    this.trainingAllowWaver = false;
    this.noHeroDown = false;
    this.tutorial = null;
    this.onHeroHitEnemy = null;
    this.onAbilityUsed = null;
    this.onTame = null;
    this.onReaction = null;
    this.lastSteamT = -99;
    this.director.reset();
    this.boons.clear();
    this.boonOrder = [];
    this.boonProcs = {};
    this.stats = {
      spawned: 0,
      defeated: 0,
      tamed: [],
      reactions: 0,
      damageBySource: {},
      damageBySourceWhileAlly: {},
      damageTakenBySource: {},
      deathsByIslet: {},
      hurtCount: 0,
    };
    this.tutorialFlags = { moved: false, attacked: false, dodged: false, swapped: false, reacted: false, tamed: false };
    this.combo = 0;
    this.comboTimer = 0;
    this.bestCombo = 0;
    this.nextCrit = false;
    this.slowmoT = 0;
    this.slowmoFactor = 1;
    this.slowmoReturn = 0;
    this.vignette = 0;
    this.god = false;
    this.stoneheartUsed = false;
    this.starGuardT = 0;
    this.starCometT = 0;
    this.perfectDodges = 0;
    this.healSfxCd = 0;
    this.castSeq = 0;
    this.lastAbility = null;
    this.castPower.clear();
    this.castCombo.clear();
    this.castElement.clear();
    this.starGuardCastId = 0;
    this.tameTarget = null;
    if (this.tameLoopActive) {
      this.audio.stop('tameLoop');
      this.tameLoopActive = false;
    }
    this.buffers = createBuffers();
    clearLatch(this.latch);
    this.reactionLabelT = { steam: -99, prism: -99, solar: -99, gale: -99, bloom: -99 };
    clearInputFrame(this.frame);
    this.nextId = 1;
    this.endAbilityTelegraph();
    this.setIsletGeometry(0);
    this.initCrystals();
    this.rule?.reset(this);
  }

  /*** deps dispose ***/
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    clearKitState(this);
    clearEmberKitState(this);
    clearFrostKitState(this);
    clearForestKitState(this);
    clearArchiveKitState(this);
    clearBlows(this);
    resetSenses(this);
    if (this.abilityTelegraph) {
      this.abilityTelegraph.destroy();
      this.abilityTelegraph = null;
    }
    if (this.vineTelegraph) {
      this.vineTelegraph.destroy();
      this.vineTelegraph = null;
    }
    for (const g of this.gustZones) {
      if (g.telegraph) {
        g.telegraph.destroy();
        g.telegraph = null;
      }
    }
    for (const r of this.ringAttacks) {
      if (r.telegraph) {
        r.telegraph.destroy();
        r.telegraph = null;
      }
    }
    if (this.world.onSteam === this.steamHandler) this.world.onSteam = null;
    for (const r of this.thorns) r.view?.destroy();
    for (const r of this.tornadoes) r.view?.destroy();
    for (const r of this.heroGusts) r.view?.destroy();
    for (const r of this.reactionFx) r.view?.destroy();
    for (const r of this.fxRings) r.view.destroy();
    this.fxRings.length = 0;
    for (const e of this.enemies) {
      cancelEnemyAttack(this, e);
    }
    this.stageDef.boss.dispose?.(this);
    this.rule?.dispose?.(this);
    disposeCaveAllies(this);
    for (const p of this.projectiles) {
      p.view?.destroy(false);
      p.view = null;
    }
    if (this.tameLoopActive) {
      this.audio.stop('tameLoop');
      this.tameLoopActive = false;
    }
  }

  activeHero(): HeroState {
    return this.heroes[this.activeIndex];
  }

  beginCast(hero: HeroState): number {
    hero.castId = this.newCast(hero, 'ability');
    return hero.castId;
  }

  /** The number of a new attack, ability or swap-in strike; all its hits carry it. */
  newCast(hero: HeroState, kind: CastKind): number {
    const castId = ++this.castSeq;
    if (hero.comboMul !== 1) this.castCombo.set(castId, hero.comboMul);
    const power = kind === 'attack' ? hero.attackMul : kind === 'ability' ? hero.arcaneMul : 1;
    if (power !== 1) this.castPower.set(castId, this.powerOf(castId) * power);
    this.rule?.onHeroCast?.(this, hero, castId, kind);
    return castId;
  }

  setActiveHero(index: number, quiet: boolean, auto: boolean): void {
    this.activeIndex = index;
    for (const h of this.heroes) {
      h.active = h.index === index && !h.down;
    }
    const h = this.heroes[index];
    if (!h.down) {
      h.active = true;
      if (!quiet && !auto) {
        // manual entry
      }
    }
  }

  /** Every camera shake goes through here so the setting is honoured. */
  shake(strength: number): void {
    if (this.shakeEnabled) this.stage?.shake(strength);
  }

  /** Floating reaction name, at most one per kind every reactionLabelGap seconds so stacks stay readable. */
  reactionLabel(kind: ReactionKind, position: Vector3): void {
    if (this.realTime - this.reactionLabelT[kind] < TUNING.reactionLabelGap) return;
    this.reactionLabelT[kind] = this.realTime;
    this.vfx.damageNumber(position, REACTION_NAMES[kind], 'reaction');
  }

  elementColor(el: Element): number {
    return ELEMENT_COLOR[el];
  }

  islets(): readonly Islet[] {
    return this.world.islets.length >= 5 ? this.world.islets : this.stageDef.layout;
  }

  isletCenter(i: number): Islet {
    const list = this.islets();
    return list[i] ?? list[list.length - 1];
  }

  setIsletGeometry(i: number): void {
    this.islet = i;
    const isl = this.isletCenter(i);
    this.arenaCenterX = isl.x;
    this.arenaCenterZ = isl.z;
    const margin = TUNING.arenaRadiusMargin;
    this.arenaBaseRadius = Math.max(4, isl.radius - margin);
    this.arenaRadius = this.arenaBaseRadius;
  }

  withinArena(x: number, z: number, radius: number): boolean {
    if (!this.arenaLocked) return true;
    const dx = x - this.arenaCenterX;
    const dz = z - this.arenaCenterZ;
    return dx * dx + dz * dz <= Math.max(0.5, this.arenaRadius - radius) ** 2;
  }

  moveEntity(x: number, z: number, dx: number, dz: number, radius: number): void {
    this.moveFrom.set(x, this.world.heightAt(x, z), z);
    this.moveTo.set(x + dx, this.world.heightAt(x + dx, z + dz), z + dz);
    this.world.resolveMove(this.moveFrom, this.moveTo, radius);
    let rx = this.moveTo.x;
    let rz = this.moveTo.z;
    if (this.arenaLocked) {
      const lim = Math.max(0.5, this.arenaRadius - radius);
      const cx = rx - this.arenaCenterX;
      const cz = rz - this.arenaCenterZ;
      const d = Math.hypot(cx, cz);
      if (d > lim && d > 1e-4) {
        rx = this.arenaCenterX + (cx / d) * lim;
        rz = this.arenaCenterZ + (cz / d) * lim;
      }
    }
    this.moveResX = rx;
    this.moveResZ = rz;
  }

  /**
   * Walking move for the hero. When the push is blocked outright (a concave pocket such as the corner between an
   * islet rim and a bridge gate), probes sideways for a way round and steers along it, so holding a direction
   * never leaves the hero stuck beside an opening.
   */
  moveHeroWalk(x: number, z: number, dx: number, dz: number, radius: number, dt: number = FIXED_DT): void {
    this.moveEntity(x, z, dx, dz, radius);
    const want = Math.hypot(dx, dz);
    if (want < 1e-5) return;
    const rx = this.moveResX;
    const rz = this.moveResZ;
    const cfg = TUNING.pocketAssist;
    const ux = dx / want;
    const uz = dz / want;
    // Blocked means little ground gained along the held direction; sliding back round a pillar does not count.
    // While steering round, only a nearly clear path releases: sliding down a pillar back into the pocket does not.
    const fwd = (rx - x) * ux + (rz - z) * uz;
    if (fwd >= want * (this.pocketHoldT > 0 ? cfg.releaseFrac : cfg.blockedFrac)) {
      this.pocketHoldT = 0;
      return;
    }
    // The probe is throttled; between probes the last answer keeps steering.
    this.pocketProbeT -= dt;
    if (this.pocketProbeT <= 0) {
      this.pocketProbeT = cfg.probeInterval;
      let best: number = cfg.minNet;
      let bx = 0;
      let bz = 0;
      const steps = Math.ceil(cfg.sideProbe / cfg.probeStep);
      // A side already being followed is checked first and kept if it still leads somewhere, so the hero
      // does not turn back halfway round a pillar.
      const sticky = this.pocketHoldT > 0;
      const sideSign = this.pocketDirX * -uz + this.pocketDirZ * ux >= 0 ? 1 : -1;
      for (let i = 0; i < cfg.angles.length; i++) {
        if (sticky && i > 0 && (bx !== 0 || bz !== 0)) break;
        const ang = sticky ? Math.abs(cfg.angles[i]) * (i === 0 ? sideSign : -sideSign) : cfg.angles[i];
        const c = Math.cos(ang);
        const sn = Math.sin(ang);
        const cx = ux * c - uz * sn;
        const cz = ux * sn + uz * c;
        let px = x;
        let pz = z;
        for (let k = 0; k < steps; k++) {
          this.moveEntity(px, pz, cx * cfg.probeStep, cz * cfg.probeStep, radius);
          px = this.moveResX;
          pz = this.moveResZ;
          this.moveEntity(px, pz, ux * cfg.forwardProbe, uz * cfg.forwardProbe, radius);
          // Forward gain from the probe point, since rounding a pillar first costs ground.
          const progress = (this.moveResX - px) * ux + (this.moveResZ - pz) * uz;
          // Net ground from the start must also be positive, or sliding back down the rim would pass.
          const net = (this.moveResX - x) * ux + (this.moveResZ - z) * uz;
          if (progress > cfg.minProgress && net > best) {
            best = net;
            bx = cx;
            bz = cz;
            break;
          }
        }
      }
      this.pocketDirX = bx;
      this.pocketDirZ = bz;
      this.pocketHoldT = bx !== 0 || bz !== 0 ? cfg.hold : 0;
    }
    if (this.pocketHoldT > 0) {
      this.pocketHoldT -= dt;
      this.moveEntity(x, z, this.pocketDirX * want, this.pocketDirZ * want, radius);
    } else {
      this.moveResX = rx;
      this.moveResZ = rz;
    }
  }

  requestToken(e: EnemyState): boolean {
    return this.director.requestToken(this, e);
  }

  placeAtIslet(islet: number): void {
    this.setIsletGeometry(islet);
    const isl = this.isletCenter(islet);
    const dirZ = 1;
    const z = isl.z + isl.radius * 0.42;
    const x = isl.x;
    const yaw = yawFromDir(0, -dirZ);
    placeHeroes(this, x, z, yaw);
    // face toward arena centre
    for (const h of this.heroes) h.yaw = yaw;
    this.arenaLocked = false;
    this.arenaRadius = this.arenaBaseRadius;
    const h = this.activeHero();
    this._startX = h.x;
    this._startZ = h.z;
  }

  /*** spawning ***/
  spawnEnemy(wild: WildId, x: number, z: number, elite = false): EnemyState {
    this.stats.spawned++;
    return spawnEnemy(this, wild, x, z, elite);
  }

  spawnEnemyAt(wild: WildId, islet: number): EnemyState {
    const isl = this.isletCenter(islet);
    const h = this.activeHero();
    const radius = TUNING.enemies[wild].radius;
    for (let tries = 0; tries < 64; tries++) {
      const ang = this.rng() * Math.PI * 2;
      const rr = isl.radius * (0.42 + this.rng() * 0.3);
      const x = isl.x + Math.sin(ang) * rr;
      const z = isl.z + Math.cos(ang) * rr;
      if (!this.world.isWalkable(x, z)) continue;
      if (!this.withinArena(x, z, 1.0)) continue;
      if (dist(x, z, h.x, h.z) < 4.5) continue;
      if (this.rule?.blocksSpawn?.(x, z, radius)) continue;
      return this.spawnEnemy(wild, x, z);
    }
    return this.spawnEnemy(wild, isl.x, isl.z);
  }

  spawnBoss(): BossState {
    this.setIsletGeometry(4);
    const isl = this.isletCenter(4);
    const h = this.activeHero();
    let dx = isl.x - h.x;
    let dz = isl.z - h.z;
    const l = Math.hypot(dx, dz) || 1;
    dx /= l;
    dz /= l;
    let bx = isl.x + dx * 5;
    let bz = isl.z + dz * 5;
    this.moveEntity(isl.x, isl.z, bx - isl.x, bz - isl.z, TUNING.boss.radius * TUNING.visual.enemyScale);
    bx = this.moveResX;
    bz = this.moveResZ;
    const b = this.stageDef.boss.create(this, bx, bz);
    b.name = this.stageDef.boss.name;
    b.wild = this.stageDef.boss.id;
    this.boss = b;
    this.enemies.push(b);
    this.arenaLocked = true;
    const py = this.world.heightAt(bx, bz);
    this.vfx.burst('summon', { x: bx, y: py + 2.5, z: bz } as never, { color: 0x7a4fb0, radius: 5 });
    sfx(this, 'barrier', bx, bz, 0.7);
    return b;
  }

  startBossPhase(b: BossState, phase: 2 | 3): void {
    if (!b.isBoss) return;
    this.stageDef.boss.startPhase?.(this, b, phase);
  }

  clearVineTelegraph(): void {
    if (this.vineTelegraph) {
      this.vineTelegraph.destroy();
      this.vineTelegraph = null;
    }
  }

  addFire(x: number, z: number, r: number, _dur = 0, _dps = 0, _source = 'burn', _innerR = 0): void {
    this.igniteFire(x, z, r);
  }

  /** A cast written in ink wets the ground its ability would have set on fire. */
  igniteFire(x: number, z: number, r: number, castId = 0): void {
    if (this.castElement.get(castId) === 'water') this.soak(x, z, r);
    else this.world.ignite(x, z, r);
  }

  triggerSteam(x: number, z: number, radius: number, quiet = false): void {
    triggerSteamImpl(this, x, z, radius, quiet);
  }

  soak(x: number, z: number, r: number): void {
    this.world.soak(x, z, r);
    this.rule?.onSoak?.(this, x, z, r);
  }

  /** Strength of a cast: 1 unless something set another. */
  powerOf(castId: number): number {
    return this.castPower.get(castId) ?? 1;
  }

  comboPowerOf(castId: number): number {
    return this.castCombo.get(castId) ?? 1;
  }

  abilityArea(x: number, z: number, radius: number, element: Element, castId = 0): void {
    this.rule?.onAbility?.(this, x, z, radius, this.castElement.get(castId) ?? element);
  }

  /** The area of an ability that strikes nothing when cast. Ember's lava never answered to these and still does not. */
  quietAbilityArea(x: number, z: number, radius: number, element: Element, castId = 0): void {
    if (this.stageDef.id !== 'ember') this.abilityArea(x, z, radius, element, castId);
  }

  addPuddle(x: number, z: number, r: number, _dur = 0, _source = 'water'): void {
    this.soak(x, z, r);
  }

  addHealPool(x: number, z: number, r: number, dur: number, healPerSec: number, castId = 0): void {
    this.pools.push({ x, z, r, t: 0, dur, tick: 0, healPerSec: healPerSec * this.powerOf(castId) });
  }

  electrifyAt(x: number, z: number, r: number, _dur = 3, castId = 0): boolean {
    if (this.castElement.has(castId)) return false;
    const any = this.world.electrify(x, z, r);
    if (any) {
      this.vfx.burst('lightBurst', { x, y: this.world.heightAt(x, z) + 0.3, z } as never, {
        radius: r * 0.5,
        color: 0x7dd3fc,
      });
      sfx(this, 'lightCast', x, z, 0.55, 1.15);
    }
    return any;
  }

  spawnGustZone(x: number, z: number): void {
    const cfg = TUNING.elite;
    const telegraph = this.vfx.telegraph({ kind: 'circle', x, z, radius: cfg.gustRadius }, false, 0x22d3ee);
    telegraph.setProgress(1);
    this.gustZones.push({
      x,
      z,
      r: cfg.gustRadius,
      t: 0,
      dur: cfg.gustDuration,
      pushSpeed: cfg.gustPushSpeed,
      telegraph,
    });
    this.vfx.burst('windBurst', { x, y: this.world.heightAt(x, z) + 0.4, z } as never, {
      radius: cfg.gustRadius,
      color: 0x22d3ee,
    });
    sfx(this, 'windCast', x, z, 0.45, 0.85);
  }

  spawnShockRing(x: number, z: number): void {
    const cfg = TUNING.elite;
    const telegraph = this.vfx.telegraph({ kind: 'ring', x, z, inner: cfg.shockInner, outer: cfg.shockRadius }, true);
    telegraph.setProgress(0);
    this.ringAttacks.push({
      x,
      z,
      radius: cfg.shockRadius,
      innerR: cfg.shockInner,
      delay: cfg.shockDelay,
      t: 0,
      damage: cfg.shockDamage,
      source: 'shock',
      telegraph,
      done: false,
    });
  }

  onWaveStarted(islet: number, _waveIndex: number): void {
    if (this.stageDef.startPuddles && islet === 2) {
      const c = this.isletCenter(2);
      this.soak(c.x, c.z, 4.5);
      this.vfx.burst('waterBurst', { x: c.x, y: this.world.heightAt(c.x, c.z) + 0.3, z: c.z } as never, {
        radius: 4.5,
        color: 0x3b9cf6,
      });
    }
  }

  findSpawnPos(preferX: number, preferZ: number, minHeroDist = 3.4, radius = 0.75): { x: number; z: number } {
    const isl = this.isletCenter(this.islet);
    const hero = this.activeHero();
    const maxR = Math.max(3, this.arenaBaseRadius - 1.2);
    const ok = (x: number, z: number): boolean => {
      if (!this.world.isWalkable(x, z)) return false;
      if (Math.hypot(x - isl.x, z - isl.z) > maxR) return false;
      if (Math.hypot(x - hero.x, z - hero.z) < minHeroDist) return false;
      if (this.rule?.blocksSpawn?.(x, z, radius)) return false;
      return true;
    };
    if (ok(preferX, preferZ)) return { x: preferX, z: preferZ };
    // search around the preferred point, then around the arena ring
    for (let ring = 1; ring <= 6; ring++) {
      const rad = ring * 1.3;
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * Math.PI * 2 + ring * 0.4;
        const x = preferX + Math.sin(a) * rad;
        const z = preferZ + Math.cos(a) * rad;
        if (ok(x, z)) return { x, z };
      }
    }
    for (let t = 0; t < 16; t++) {
      const a = (t / 16) * Math.PI * 2 + this.rng() * 0.3;
      const r = maxR * (0.55 + (t % 3) * 0.12);
      const x = isl.x + Math.sin(a) * r;
      const z = isl.z + Math.cos(a) * r;
      if (ok(x, z)) return { x, z };
    }
    return { x: isl.x, z: isl.z };
  }

  initCrystals(): void {
    if (this.stageDef.crystals.kind !== 'pickup') return;
    const counts = this.stageDef.crystals.perIslet;
    for (let islIdx = 0; islIdx < 5; islIdx++) {
      const count = counts[islIdx] ?? 4;
      const isl = this.isletCenter(islIdx);
      const baseAngle = this.rng() * Math.PI * 2;
      let placed = 0;
      for (let k = 0; k < count * 3 && placed < count; k++) {
        const ang = baseAngle + (k / count) * Math.PI * 2 + (this.rng() - 0.5) * 0.5;
        const rr = (isl.radius - TUNING.arenaRadiusMargin) * (0.58 + this.rng() * 0.22);
        const x = isl.x + Math.sin(ang) * rr;
        const z = isl.z + Math.cos(ang) * rr;
        if (!this.world.isWalkable(x, z)) continue;
        if (this.rule?.blocksSpawn?.(x, z, TUNING.crystals.radius)) continue;
        if (this.crystals.some((c) => dist(c.x, c.z, x, z) < 2.2)) continue;
        const kind: CrystalState['kind'] = placed % 2 === 0 ? 'heal' : 'mote';
        this.crystals.push({
          id: this.nextId++,
          islet: islIdx,
          x,
          z,
          hp: TUNING.crystals.hp,
          maxHp: TUNING.crystals.hp,
          radius: TUNING.crystals.radius,
          kind,
          alive: true,
          phase: this.rng() * Math.PI * 2,
          flashSeq: 0,
          noted: false,
        });
        placed++;
      }
    }
  }

  /** Marks a familiar's own attack as landed, which keeps its chain going. */
  noteStrike(castId: number): void {
    for (const h of this.heroes) {
      if (h.chainCast > 0 && castId >= h.chainCast && castId <= h.attackCastId) {
        h.landedCast = Math.max(h.landedCast, castId);
      }
    }
  }

  /** Returns whether there was anything to strike. */
  damageCrystalsAt(x: number, z: number, r: number, damage: number, hit?: HitInfo): boolean {
    let struck = false;
    for (const c of this.crystals) {
      if (!c.alive) continue;
      if (dist(c.x, c.z, x, z) > r + c.radius) continue;
      struck = true;
      c.hp -= damage;
      c.flashSeq++;
      if (c.hp <= 0) this.breakCrystal(c);
    }
    if (!this.rule?.onStrike) return struck;
    const rule = this.rule.onStrike(
      this,
      x,
      z,
      r,
      damage,
      hit ?? { heroHit: false, heavy: false, ability: false, dirX: 0, dirZ: 0, castId: 0 }
    );
    return rule || struck;
  }

  updateCurio(hero: HeroState, held: boolean, dt: number): void {
    const rule = this.rule as
      (StageRule & { curioInteraction?: (game: Game, hero: HeroState, held: boolean, dt: number) => void }) | null;
    rule?.curioInteraction?.(this, hero, held, dt);
  }

  private breakCrystal(c: CrystalState): void {
    if (!c.alive) return;
    c.alive = false;
    const color = c.kind === 'heal' ? 0x2dd4bf : 0xfbbf24;
    const py = this.world.heightAt(c.x, c.z);
    this.vfx.burst('lightBurst', { x: c.x, y: py + 0.6, z: c.z } as never, { radius: 1.2, color });
    this.vfx.burst('purify', { x: c.x, y: py + 0.5, z: c.z } as never, { radius: 1.0 });
    sfx(this, 'lightBurst', c.x, c.z, 0.55, c.kind === 'heal' ? 1.1 : 1.35);
    if (this.rule?.blocksSpawn?.(c.x, c.z, 0.35)) return;
    this.drops.push({ id: this.nextId++, x: c.x, z: c.z, kind: c.kind, t: 0, alive: true });
  }

  spawnProjectile(p: SpawnProjectileParams): ProjectileState {
    const state: ProjectileState = {
      id: this.nextId++,
      kind: p.kind,
      element: this.castElement.get(p.castId ?? 0) ?? p.element,
      owner: p.owner,
      source: p.source,
      x: p.x,
      y: p.y,
      z: p.z,
      prevX: p.x,
      prevY: p.y,
      prevZ: p.z,
      vx: p.dirX * p.speed,
      vz: p.dirZ * p.speed,
      speed: p.speed,
      radius: p.radius,
      damage: p.damage,
      t: 0,
      maxT: p.maxT,
      homing: p.homing,
      targetId: -1,
      hitIds: new Set(),
      hitRadius: p.radius + 0.2,
      view: null,
      dead: false,
      surfaceT: 0,
      assistWild: p.assistWild ?? null,
      ignoreHero: !!p.ignoreHero,
      ownerId: p.ownerId ?? null,
      heavy: p.heavy ?? false,
      castId: p.castId ?? 0,
      ability: p.ability ?? false,
      returns: p.returns ?? false,
      returning: false,
    };
    const view: ProjectileView = this.vfx.projectile(state.element, p.radius);
    view.setPosition(p.x, p.y, p.z);
    state.view = view;
    this.projectiles.push(state);
    return state;
  }

  addAssist(wild: WildId): AssistState {
    return addAssist(this, wild);
  }

  healTeam(amount: number): void {
    healTeam(this, amount);
  }

  healHero(hero: HeroState, amount: number): number {
    return healHero(hero, amount);
  }

  healHeroById(id: HeroState['id'], amount: number): void {
    healHeroById(this, id, amount);
  }

  beginAbilityTelegraph(shape: TelegraphShape, hostile: boolean, color?: number): void {
    if (this.abilityTelegraph) {
      this.abilityTelegraph.destroy();
      this.abilityTelegraph = null;
    }
    this.abilityTelegraph = this.vfx.telegraph(shape, hostile, color);
    this.abilityTelegraph.setProgress(0);
  }

  updateAbilityTelegraph(p: number): void {
    this.abilityTelegraph?.setProgress(clamp(p, 0, 1));
  }

  endAbilityTelegraph(): void {
    if (this.abilityTelegraph) {
      this.abilityTelegraph.destroy();
      this.abilityTelegraph = null;
    }
  }

  giveBoon(id: string): boolean {
    if (this.boons.has(id)) return false;
    const def = BOON_BY_ID[id];
    if (!def) return false;
    this.boons.add(id);
    this.boonOrder.push(id);
    return true;
  }

  boonProc(id: string): void {
    this.boonProcs[id] = (this.boonProcs[id] ?? 0) + 1;
  }

  boonProcCount(id: string): number {
    return this.boonProcs[id] ?? 0;
  }

  killAll(): void {
    if (this.mode !== 'playing') return;
    const list = this.enemies.slice();
    for (const e of list) {
      if (e.state === 'dead' || e.state === 'purified') continue;
      if (e.isBoss) {
        const b = e as BossState;
        b.invulnT = 0;
        damageEnemy(this, b, b.hp + 100, null, 'ability', { silentNumber: true, silentSound: true });
      } else {
        e.graceT = 0;
        damageEnemy(this, e, e.hp + 100, null, 'ability', { silentNumber: true, silentSound: true });
      }
    }
  }

  setGod(on: boolean): void {
    this.god = on;
  }

  queueImpact(dirX: number, dirZ: number, kick: number, shake: number, hitStop: number): void {
    this.impact.add(dirX, dirZ, kick, shake, hitStop);
  }

  flushImpact(): void {
    const p = this.impact.take();
    if (!p) return;
    if (this.stage) {
      if (this.shakeEnabled) {
        if (p.kick > 0) this.stage.kick(p.dirX, p.dirZ, p.kick);
        if (p.shake > 0) this.stage.shake(p.shake);
      }
      if (p.hitStop > 0) {
        const granted = this.hitStopBudget.consume(p.hitStop);
        if (granted > 0) this.stage.hitStop(granted);
      }
    }
  }

  denyAction(action: 'q' | 'e' | 'dodge' | 'swap'): void {
    this.denied[action]++;
    if (this.time - this.lastDeniedT >= TUNING.impact.sfxDeniedInterval) {
      this.lastDeniedT = this.time;
      const h = this.activeHero();
      sfx(this, 'denied', h.x, h.z, 0.5, 1);
    }
  }

  abilityReady(hero: HeroState, slot: 'q' | 'e'): void {
    sfx(this, 'abilityReady', hero.x, hero.z, 0.55, slot === 'q' ? 1 : 1.12);
    this.addFxRing(hero.x, hero.z, ELEMENT_COLOR[hero.element], 0.72, 1.35, TUNING.impact.readyRingDur);
  }

  addFxRing(x: number, z: number, color: number, inner: number, outer: number, dur: number): void {
    const view = this.vfx.telegraph({ kind: 'ring', x, z, inner, outer }, false, color);
    view.setProgress(1);
    this.fxRings.push({ view, t: 0, dur, x, z, follow: true });
  }

  private updateFxRings(dt: number): void {
    for (let i = this.fxRings.length - 1; i >= 0; i--) {
      const ring = this.fxRings[i];
      ring.t += dt;
      if (ring.t >= ring.dur) {
        ring.view.destroy();
        this.fxRings.splice(i, 1);
      } else {
        ring.view.setProgress(1 - ring.t / ring.dur);
      }
    }
  }

  /*** fixed step ***/
  advance(dt: number, realDt: number = dt): void {
    if (this.mode === 'playing') {
      if (this.slowmoT > 0) {
        this.slowmoT = Math.max(0, this.slowmoT - realDt);
        this.slowmoFactor = TUNING.dodge.perfectSlowFactor;
        this.slowmoReturn = 0;
      } else if (this.slowmoFactor < 1) {
        // Ease back to full speed so neither the simulation nor the camera snaps.
        this.slowmoReturn += realDt;
        const p = Math.min(1, this.slowmoReturn / TUNING.dodge.perfectSlowReturn);
        const s = p * p * (3 - 2 * p);
        this.slowmoFactor = TUNING.dodge.perfectSlowFactor + (1 - TUNING.dodge.perfectSlowFactor) * s;
        if (p >= 1) {
          this.slowmoFactor = 1;
          this.slowmoReturn = 0;
        }
      }
      const scale = this.slowmoFactor;
      this.realTime += realDt;
      latchFrame(this.latch, this.frame);
      this.frame.attackPressed = false;
      this.frame.dodgePressed = false;
      this.frame.qPressed = false;
      this.frame.ePressed = false;
      this.frame.swapPressed = false;
      this.frame.pickHero = -1;
      this.accumulator += dt * scale;
      let steps = 0;
      while (this.accumulator >= FIXED_DT && steps < 5) {
        this.accumulator -= FIXED_DT;
        if (this.mode === 'playing') this.stepFixed(FIXED_DT);
        steps++;
      }
      if (steps >= 5) this.accumulator = 0;
      this.alpha = clamp(this.accumulator / FIXED_DT, 0, 1);
    } else {
      this.finishT += realDt;
      this.realTime += realDt;
      this.alpha = 1;
    }
  }

  stepFixed(dt: number): void {
    if (this.mode !== 'playing') {
      clearKitState(this);
      clearEmberKitState(this);
      clearFrostKitState(this);
      clearForestKitState(this);
      clearArchiveKitState(this);
      clearBlows(this);
      this.endAbilityTelegraph();
      resetSenses(this);
      return;
    }
    kitStepPre(this, dt);
    // capture previous transform for render interpolation
    for (const h of this.heroes) {
      h.prevX = h.x;
      h.prevY = h.y;
      h.prevZ = h.z;
      h.prevYaw = h.yaw;
    }
    for (const e of this.enemies) {
      e.prevX = e.x;
      e.prevY = e.y;
      e.prevZ = e.z;
      e.prevYaw = e.yaw;
    }
    for (const a of this.assists) {
      a.prevX = a.x;
      a.prevZ = a.z;
      a.prevYaw = a.yaw;
    }
    for (const p of this.projectiles) {
      p.prevX = p.x;
      p.prevY = p.y;
      p.prevZ = p.z;
    }

    this.time += dt;
    if (this.comboTimer > 0) {
      this.comboTimer -= dt;
      if (this.comboTimer <= 0) {
        this.comboTimer = 0;
        this.combo = 0;
      }
    }
    if (this.vignette > 0) this.vignette = Math.max(0, this.vignette - dt * 1.6);
    if (this.healSfxCd > 0) this.healSfxCd -= dt;
    for (let i = this.gone.length - 1; i >= 0; i--) {
      this.gone[i].t -= dt;
      if (this.gone[i].t <= 0) this.gone.splice(i, 1);
    }

    this.hitStopBudget.refill(dt);
    this.updateFxRings(dt);
    this.tutorial?.beforeStep(dt);
    const prevActive = this.activeHero();
    const prevQ = prevActive.cooldowns.q;
    const prevE = prevActive.cooldowns.e;
    tickHeroTimers(this, dt);
    if (this.auroraT > 0) {
      this.auroraT = Math.max(0, this.auroraT - dt);
      const bonus = dt * 0.3;
      for (const h of this.heroes) {
        if (h.cooldowns.q > 0) h.cooldowns.q = Math.max(0, h.cooldowns.q - bonus);
        if (h.cooldowns.e > 0) h.cooldowns.e = Math.max(0, h.cooldowns.e - bonus);
      }
    }
    if (prevQ > 0 && prevActive.cooldowns.q <= 0) this.abilityReady(prevActive, 'q');
    if (prevE > 0 && prevActive.cooldowns.e <= 0) this.abilityReady(prevActive, 'e');
    this.tameTarget = null;
    updateActiveHero(this, this.frame, dt);
    emberKitStep(this, dt);
    tickSenses(this, dt);
    frostKitStep(this, dt);
    forestKitStep(this, dt);
    archiveKitStep(this, dt);
    updateBlows(this, dt);
    this.director.update(this, dt);
    updateEnemies(this, dt);
    updateAssists(this, dt);
    this.updateProjectiles(dt);
    this.updateZones(dt);
    this.updateHazardsAndPickups(dt);
    this.updateWaves(dt);
    this.updateStrikes(dt);
    this.updateDecoys(dt);
    this.updateHeroAbilityZones(dt);
    this.updateReactionFx(dt);
    this.updateStarGuard(dt);
    this.rule?.update(this, dt);

    // tutorial flags feed the arena hints
    if (!this.tutorialFlags.moved) {
      const h = this.activeHero();
      if (Math.hypot(h.x - this._startX, h.z - this._startZ) > 1.2) this.tutorialFlags.moved = true;
    }
    if (!this.tutorialFlags.attacked && this.activeHero().attacking) this.tutorialFlags.attacked = true;
    this.tutorial?.afterStep(dt);
    this.flushImpact();
    if (this.mode !== 'playing') {
      clearKitState(this);
      clearEmberKitState(this);
      clearFrostKitState(this);
      clearForestKitState(this);
      clearArchiveKitState(this);
      clearBlows(this);
      this.endAbilityTelegraph();
      resetSenses(this);
      return;
    }
    kitStepPost(this, dt);
  }

  private _startX = 0;
  private _startZ = 0;

  resetStepStart(): void {
    const h = this.activeHero();
    this._startX = h.x;
    this._startZ = h.z;
  }

  updateProjectiles(dt: number): void {
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      if (p.dead) {
        if (p.view) {
          p.view.destroy(false);
          p.view = null;
        }
        this.projectiles.splice(i, 1);
        continue;
      }
      p.t += dt;
      if (p.t >= p.maxT && !this.turnBack(p)) {
        this.removeProjectile(p, i, false);
        continue;
      }
      if (p.returning && !this.steerBack(p)) {
        this.removeProjectile(p, i, false);
        continue;
      }
      // homing
      if (p.homing > 0) {
        let bestX = 0;
        let bestZ = 0;
        let bestD = Infinity;
        let found = false;
        if (p.owner === 'hero') {
          for (const e of this.enemies) {
            if (e.state === 'dead' || e.graceT > 0 || e.state === 'purified') continue;
            const d = dist(e.x, e.z, p.x, p.z);
            if (d < bestD && d < 9) {
              const ang = Math.abs(wrapAngle(yawFromDir(e.x - p.x, e.z - p.z) - yawFromDir(p.vx, p.vz)));
              if (ang < 1.4 || d < 2.5) {
                bestD = d;
                bestX = e.x;
                bestZ = e.z;
                found = true;
              }
            }
          }
          const props: readonly AimProp[] | undefined = this.rule?.aimProps?.(this);
          if (props) {
            for (const prop of props) {
              const d = dist(prop.x, prop.z, p.x, p.z);
              if (d >= 9 || d + prop.reluctance >= bestD) continue;
              const ang = Math.abs(wrapAngle(yawFromDir(prop.x - p.x, prop.z - p.z) - yawFromDir(p.vx, p.vz)));
              if (ang < 1.4 || d < 2.5) {
                bestD = d + prop.reluctance;
                bestX = prop.x;
                bestZ = prop.z;
                found = true;
              }
            }
          }
        }
        if (found) {
          const wantYaw = yawFromDir(bestX - p.x, bestZ - p.z);
          const curYaw = yawFromDir(p.vx, p.vz);
          const diff = wrapAngle(wantYaw - curYaw);
          const maxTurn = p.homing * dt;
          const ny = curYaw + clamp(diff, -maxTurn, maxTurn);
          p.vx = Math.sin(ny) * p.speed;
          p.vz = Math.cos(ny) * p.speed;
        }
      }
      p.x += p.vx * dt;
      p.z += p.vz * dt;
      p.y = this.world.heightAt(p.x, p.z) + (p.kind === 'bossPetal' ? 1.1 : 0.9);
      if (!this.world.isWalkable(p.x, p.z) || (this.arenaLocked && !this.withinArena(p.x, p.z, 0.1))) {
        if (p.returns) {
          p.x = p.prevX;
          p.z = p.prevZ;
        }
        if (!this.turnBack(p)) this.removeProjectile(p, i, false);
        continue;
      }
      if (p.owner === 'hero' && p.element === 'light') {
        p.surfaceT -= dt;
        if (p.surfaceT <= 0) {
          p.surfaceT = 0.12;
          const surf = this.world.sampleSurface(p.x, p.z);
          if (surf.wet > 0.12 && this.world.electrify(p.x, p.z, 1.2)) {
            this.vfx.burst('lightBurst', { x: p.x, y: p.y, z: p.z } as never, { radius: 1.2, color: 0x7dd3fc });
            sfx(this, 'lightCast', p.x, p.z, 0.35, 1.2);
          }
        }
      }
      p.view?.setPosition(p.x, p.y, p.z);

      if (p.owner === 'hero') {
        let hit = false;
        let crystalHit = false;
        const isAssist = p.source === 'assist';
        // Shards are the result of a combo; marking would let one combo set off the next.
        const isComboShard = p.source === 'crystalBloom';
        const isRetaliation = p.source === 'starGuard';
        const pHeroHit = !isAssist && !isComboShard && !isRetaliation;
        const pdx = p.vx / (p.speed || 1);
        const pdz = p.vz / (p.speed || 1);
        const pHit = this.shotHit;
        pHit.heroHit = pHeroHit;
        pHit.heavy = p.heavy;
        pHit.ability = p.ability;
        pHit.dirX = pdx;
        pHit.dirZ = pdz;
        pHit.castId = p.castId;
        for (const c of this.crystals) {
          if (!c.alive) continue;
          if (dist(c.x, c.z, p.x, p.z) <= p.radius + c.radius) {
            this.damageCrystalsAt(p.x, p.z, p.radius + 0.2, p.damage, pHit);
            crystalHit = true;
            break;
          }
        }
        if (crystalHit) {
          if (!p.ability) this.noteStrike(p.castId);
          this.removeProjectile(p, i, true);
          continue;
        }
        if (this.rule?.onStrike?.(this, p.x, p.z, p.radius + 0.15, p.damage, pHit)) {
          if (!p.ability) this.noteStrike(p.castId);
          this.removeProjectile(p, i, true);
          continue;
        }
        for (const e of this.enemies) {
          if (e.state === 'dead' || e.graceT > 0 || e.state === 'purified') continue;
          if (p.hitIds.has(e.id)) continue;
          if (dist(e.x, e.z, p.x, p.z) <= p.radius + e.radius) {
            p.hitIds.add(e.id);
            if (
              isAssist &&
              e.wavering &&
              this.enemies.some(
                (o) =>
                  o !== e &&
                  o.state !== 'dead' &&
                  o.state !== 'purified' &&
                  o.state !== 'spawn' &&
                  o.graceT <= 0 &&
                  !o.wavering
              )
            )
              continue;
            const dx = pdx;
            const dz = pdz;
            const dealt = damageEnemy(this, e, p.damage, isAssist || isComboShard ? null : p.element, p.source, {
              heroHit: !isAssist && !isComboShard,
              hitHeroHit: pHeroHit,
              hitHeavy: p.heavy,
              ability: p.ability,
              castId: p.castId,
              knockback: isAssist ? 0.3 : 0.35,
              dirX: dx,
              dirZ: dz,
              silentNumber: isAssist,
              noImpact: isAssist,
              leaveAtOne: isAssist && e.wavering,
            });
            if (isAssist && dealt > 0) {
              const wild = p.assistWild ?? 'zephyrPip';
              const style = allyDamageStyle(wild);
              showDamageNumber(this, new Vector3(e.x, e.y + e.height + 0.35, e.z), `${Math.round(dealt)}`, style);
            }
            if (p.returns) continue;
            hit = true;
            break;
          }
        }
        if (hit) {
          this.vfx.burst(
            p.kind === 'shard' ? 'lightBurst' : p.kind === 'assistBolt' ? 'windBurst' : 'waterBurst',
            { x: p.x, y: p.y, z: p.z } as never,
            { scale: 0.55, color: this.elementColor(p.element) }
          );
          this.removeProjectile(p, i, true);
        }
      } else {
        const h = this.activeHero();
        if (h.down) continue;
        if (p.ignoreHero) continue;
        if (dist(h.x, h.z, p.x, p.z) <= p.radius + h.radius + 0.1) {
          if (h.shieldTimer > 0) {
            // Star Guard reflects projectiles
            p.owner = 'hero';
            p.source = 'starGuard';
            p.element = this.castElement.get(this.starGuardCastId) ?? 'light';
            p.damage =
              p.kind === 'bossPetal'
                ? TUNING.abilities.starGuard.reflectDamage * 0.7
                : TUNING.abilities.starGuard.reflectDamage;
            p.homing = 2.5;
            p.maxT = p.t + 1.8;
            p.hitIds.clear();
            p.castId = this.starGuardCastId;
            p.ability = true;
            p.heavy = true;
            let target: EnemyState | null = null;
            let bestD = Infinity;
            for (const e of this.enemies) {
              if (e.state === 'dead' || e.graceT > 0 || e.state === 'purified') continue;
              const d = dist(e.x, e.z, p.x, p.z);
              if (d < bestD) {
                bestD = d;
                target = e;
              }
            }
            if (target) {
              const y = yawFromDir(target.x - p.x, target.z - p.z);
              p.vx = Math.sin(y) * p.speed * 1.25;
              p.vz = Math.cos(y) * p.speed * 1.25;
              p.speed *= 1.25;
            } else {
              p.vx = -p.vx;
              p.vz = -p.vz;
            }
            this.vfx.burst('lightBurst', { x: p.x, y: p.y, z: p.z } as never, { color: 0xfff3c4 });
            sfx(this, 'lightCast', p.x, p.z, 0.55);
          } else {
            const l = Math.hypot(p.vx, p.vz) || 1;
            damageHero(this, h, p.damage, 'projectile', {
              dirX: p.vx / l,
              dirZ: p.vz / l,
              knockback: 1.4,
              attackerId: p.ownerId,
            });
            this.removeProjectile(p, i, true);
          }
        }
      }
    }
  }

  /** Sends a returning shot home at the end of its way out; false when it does not return or already is. */
  private turnBack(p: ProjectileState): boolean {
    if (!p.returns || p.returning) return false;
    p.returning = true;
    p.t = 0;
    p.maxT = RETURN_TIME;
    p.homing = 0;
    p.hitIds.clear();
    return this.steerBack(p);
  }

  private steerBack(p: ProjectileState): boolean {
    const h = this.activeHero();
    const dx = h.x - p.x;
    const dz = h.z - p.z;
    const d = Math.hypot(dx, dz);
    if (h.down || d <= h.radius + p.radius) return false;
    p.vx = (dx / d) * p.speed;
    p.vz = (dz / d) * p.speed;
    return true;
  }

  private removeProjectile(p: ProjectileState, index: number, burst: boolean): void {
    p.dead = true;
    if (p.view) {
      p.view.destroy(burst);
      p.view = null;
    }
    if (this.projectiles[index] === p) this.projectiles.splice(index, 1);
  }

  updateZones(dt: number): void {
    // healing springs
    for (let i = this.pools.length - 1; i >= 0; i--) {
      const pool = this.pools[i];
      pool.t += dt;
      if (pool.t >= pool.dur) {
        this.pools.splice(i, 1);
        this.addPuddle(pool.x, pool.z, pool.r, TUNING.abilities.healingSpring.puddleDur, 'spring');
        continue;
      }
      const h = this.activeHero();
      if (!h.down && dist(h.x, h.z, pool.x, pool.z) <= pool.r) {
        healHero(h, pool.healPerSec * dt);
      }
      pool.tick -= dt;
      if (pool.tick <= 0) {
        pool.tick += 0.6;
        this.vfx.burst('heal', { x: pool.x, y: this.world.heightAt(pool.x, pool.z) + 0.5, z: pool.z } as never, {
          radius: pool.r * 0.5,
        });
        sfx(this, 'heal', pool.x, pool.z, 0.25, 1.2);
      }
    }
  }

  updateHazardsAndPickups(dt: number): void {
    if (this.bondedT > 0) this.bondedT = Math.max(0, this.bondedT - dt);
    const hero = this.activeHero();
    // Walking near a crystal breaks it, unless its kind would be wasted.
    const healNeeded = this.heroes.some((h) => !h.down && h.hp < h.maxHp - 0.01);
    const moteNeeded = hero.cooldowns.q > 0 || hero.cooldowns.e > 0;
    for (const c of this.crystals) {
      if (!c.alive) continue;
      const near = !hero.down && dist(hero.x, hero.z, c.x, c.z) <= TUNING.crystals.autoRadius;
      if (near) {
        const needed = c.kind === 'heal' ? healNeeded : moteNeeded;
        if (needed) {
          this.breakCrystal(c);
          c.noted = false;
        } else if (!c.noted) {
          c.noted = true;
          const py = this.world.heightAt(c.x, c.z);
          showDamageNumber(
            this,
            new Vector3(c.x, py + 1.35, c.z),
            c.kind === 'heal' ? 'Full health' : 'Abilities ready',
            'note'
          );
        }
      } else if (c.noted) {
        c.noted = false;
      }
    }
    // drops from broken crystals
    for (let i = this.drops.length - 1; i >= 0; i--) {
      const d = this.drops[i];
      d.t += dt;
      if (!d.alive) {
        this.drops.splice(i, 1);
        continue;
      }
      const dx = hero.x - d.x;
      const dz = hero.z - d.z;
      const dd = Math.hypot(dx, dz);
      if (hero.down) continue;
      if (dd <= TUNING.crystals.dropPickupRadius) {
        d.alive = false;
        const py = this.world.heightAt(hero.x, hero.z);
        if (d.kind === 'heal') {
          healTeam(this, TUNING.crystals.healDrop, false);
          this.vfx.burst('heal', { x: hero.x, y: py + 0.8, z: hero.z } as never);
          this.vfx.damageNumber({ x: hero.x, y: py + 1.7, z: hero.z } as never, `+${TUNING.crystals.healDrop}`, 'heal');
          sfx(this, 'heal', hero.x, hero.z, 0.55, 1.15);
        } else {
          hero.cooldowns.q = Math.max(0, hero.cooldowns.q - TUNING.crystals.moteCooldown);
          hero.cooldowns.e = Math.max(0, hero.cooldowns.e - TUNING.crystals.moteCooldown);
          this.vfx.burst('lightBurst', { x: hero.x, y: py + 0.8, z: hero.z } as never, {
            color: 0xfbbf24,
            radius: 1.2,
          });
          sfx(this, 'uiPick', hero.x, hero.z, 0.5, 1.25);
        }
        this.drops.splice(i, 1);
        continue;
      }
      const step = TUNING.crystals.dropSpeed * dt;
      if (dd > 1e-4) {
        d.x += (dx / dd) * Math.min(step, dd);
        d.z += (dz / dd) * Math.min(step, dd);
      }
    }
    // elite Zephyr gust zones
    for (let i = this.gustZones.length - 1; i >= 0; i--) {
      const g = this.gustZones[i];
      g.t += dt;
      if (g.t >= g.dur) {
        if (g.telegraph) {
          g.telegraph.destroy();
          g.telegraph = null;
        }
        this.gustZones.splice(i, 1);
        continue;
      }
      const h = this.activeHero();
      if (!h.down) {
        const dx = h.x - g.x;
        const dz = h.z - g.z;
        const d = Math.hypot(dx, dz);
        if (d < g.r) {
          let nx: number;
          let nz: number;
          if (d > 0.05) {
            nx = dx / d;
            nz = dz / d;
          } else {
            nx = Math.sin(this.time * 2.1 + i);
            nz = Math.cos(this.time * 2.1 + i);
          }
          const push = g.pushSpeed * dt * (0.55 + 0.45 * (1 - d / g.r));
          this.moveEntity(h.x, h.z, nx * push, nz * push, h.radius);
          h.x = this.moveResX;
          h.z = this.moveResZ;
        }
      }
    }
    // elite Honeyguard shock rings
    for (let i = this.ringAttacks.length - 1; i >= 0; i--) {
      const r = this.ringAttacks[i];
      r.t += dt;
      r.telegraph?.setProgress(Math.min(1, r.t / r.delay));
      if (r.t >= r.delay && !r.done) {
        r.done = true;
        if (r.telegraph) {
          r.telegraph.destroy();
          r.telegraph = null;
        }
        const h = this.activeHero();
        if (!h.down) {
          const dx = h.x - r.x;
          const dz = h.z - r.z;
          const d = Math.hypot(dx, dz);
          if (d >= r.innerR - h.radius * 0.5 && d <= r.radius + h.radius * 0.5) {
            const l = d || 1;
            damageHero(this, h, r.damage, r.source, { dirX: dx / l, dirZ: dz / l, knockback: 2.4 });
          }
        }
        const py = this.world.heightAt(r.x, r.z);
        this.vfx.burst('earthBurst', { x: r.x, y: py + 0.3, z: r.z } as never, { radius: r.radius });
        this.vfx.burst('windBurst', { x: r.x, y: py + 0.6, z: r.z } as never, { radius: r.radius, color: 0xfbbf24 });
        sfx(this, 'earthSlam', r.x, r.z, 0.75);
        this.shake(0.25);
      }
      if (r.done) {
        if (r.telegraph) {
          r.telegraph.destroy();
          r.telegraph = null;
        }
        this.ringAttacks.splice(i, 1);
      }
    }
    // surface truth: burning and charged cells hurt whoever stands in them
    this.surfaceTick -= dt;
    if (this.surfaceTick <= 0) {
      this.surfaceTick = TUNING.surface.tick;
      this.applySurfaceTick();
    }
  }

  private applySurfaceTick(): void {
    const tick = TUNING.surface.tick;
    const fireHit = TUNING.surface.fireDps * tick;
    const chargedHit = TUNING.surface.chargedDps * tick;
    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const e = this.enemies[i];
      if (!e || e.state === 'dead' || e.state === 'purified' || e.graceT > 0) continue;
      const surf = this.world.sampleSurface(e.x, e.z);
      if (surf.burning > TUNING.surface.burningThreshold) {
        damageEnemy(this, e, fireHit, null, 'fire', { silentNumber: true, silentSound: true, noImpact: true });
      }
      const st = e.state as string;
      if (st !== 'dead' && st !== 'purified' && surf.charged > TUNING.surface.chargedThreshold) {
        damageEnemy(this, e, chargedHit, null, 'electrify', { silentNumber: true, silentSound: true, noImpact: true });
      }
    }
    const h = this.activeHero();
    if (!h.down && !this.god && !this.noHeroDown) {
      const surf = this.world.sampleSurface(h.x, h.z);
      if (surf.burning > TUNING.surface.burningThreshold) {
        const dmg = (fireHit / 3) * h.takenMul * archiveGuardFactor(this, h);
        const absorbed = absorbHeroDamage(this, h, dmg);
        const taken = dmg - absorbed;
        h.hp -= taken;
        this.stats.damageTakenBySource.fire = (this.stats.damageTakenBySource.fire ?? 0) + dmg;
        if (taken > 0) this.vignette = Math.max(this.vignette, 0.12);
        if (h.hp <= 0) {
          if (this.noHeroDown) {
            h.hp = 1;
          } else {
            h.hp = 0;
            downHero(this, h);
          }
        }
      }
    }
  }

  updateWaves(dt: number): void {
    for (let i = this.waves.length - 1; i >= 0; i--) {
      const w = this.waves[i];
      if (w.dead) {
        this.waves.splice(i, 1);
        continue;
      }
      const step = w.speed * dt;
      w.x += w.dirX * step;
      w.z += w.dirZ * step;
      w.dist += step;
      w.vfxT -= dt;
      if (w.vfxT <= 0) {
        w.vfxT = 0.07;
        this.vfx.burst('waterBurst', { x: w.x, y: this.world.heightAt(w.x, w.z) + 0.3, z: w.z } as never, {
          scale: 0.5,
          color: 0x3b9cf6,
        });
      }
      if (w.phase === 'push') {
        w.puddleDist += step;
        if (w.puddleDist >= 1.7) {
          w.puddleDist = 0;
          this.addPuddle(w.x, w.z, TUNING.abilities.tideRush.puddleR, TUNING.abilities.tideRush.puddleDur, 'tide');
        }
      }
      const halfW = w.width * 0.5;
      this.abilityArea(w.x, w.z, halfW, 'water', w.castId);
      if (w.phase === 'push') {
        for (const c of this.crystals) {
          if (c.alive && dist(c.x, c.z, w.x, w.z) <= halfW + c.radius) {
            this.damageCrystalsAt(w.x, w.z, halfW + 0.4, w.damage * 0.5, {
              heroHit: true,
              heavy: true,
              ability: true,
              dirX: w.dirX,
              dirZ: w.dirZ,
              castId: w.castId,
            });
          }
        }
      }
      for (const e of this.enemies.slice()) {
        if (e.state === 'dead' || e.graceT > 0 || e.state === 'purified') continue;
        if (w.hitIds.has(e.id)) continue;
        if (dist(e.x, e.z, w.x, w.z) <= halfW + e.radius) {
          w.hitIds.add(e.id);
          damageEnemy(this, e, w.damage, 'water', 'ability', {
            heroHit: true,
            heavy: true,
            ability: true,
            castId: w.castId,
            knockback: w.push,
            dirX: w.dirX,
            dirZ: w.dirZ,
          });
        }
      }
      let switched = false;
      const toPull = () => {
        if (switched) return;
        switched = true;
        w.phase = 'pull';
        w.dirX = -w.dirX;
        w.dirZ = -w.dirZ;
        w.maxDist = dist(w.x, w.z, w.ox, w.oz);
        w.dist = 0;
        w.speed = TUNING.abilities.tideRush.speed * 1.1;
        w.damage = TUNING.abilities.tideRush.pullDamage;
        w.push = TUNING.abilities.tideRush.pullPush;
        w.hitIds.clear();
        w.vfxT = 0;
        sfx(this, 'waterBurst', w.x, w.z, 0.6);
      };
      const blocked = !this.world.isWalkable(w.x, w.z) || (this.arenaLocked && !this.withinArena(w.x, w.z, 0.2));
      if (w.dist >= w.maxDist || blocked) {
        if (w.phase === 'push' && this.boons.has('undertow') && w.maxDist > 0.5) {
          toPull();
          this.boonProc('undertow');
        } else {
          w.dead = true;
        }
      }
    }
  }

  updateStrikes(dt: number): void {
    for (let i = this.strikes.length - 1; i >= 0; i--) {
      const s = this.strikes[i];
      if (s.done) {
        this.strikes.splice(i, 1);
        continue;
      }
      s.t += dt;
      if (s.t < s.delay) continue;
      s.done = true;
      const py = this.world.heightAt(s.x, s.z);
      this.vfx.burst(s.vfx ?? 'lightBurst', { x: s.x, y: py + 0.4, z: s.z } as never, {
        radius: s.radius,
        color: this.elementColor(s.element),
      });
      sfx(
        this,
        s.element === 'light'
          ? 'lightBurst'
          : s.element === 'fire'
            ? 'fireBurst'
            : s.element === 'water'
              ? 'waterBurst'
              : 'earthSlam',
        s.x,
        s.z,
        0.55
      );
      if (s.friendly) {
        this.abilityArea(s.x, s.z, s.radius, s.element, s.castId);
        const sHit: HitInfo = {
          heroHit: true,
          heavy: true,
          ability: s.ability,
          dirX: 0,
          dirZ: 0,
          castId: s.castId,
        };
        this.damageCrystalsAt(s.x, s.z, s.radius, s.damage, sHit);
        for (const e of this.enemies.slice()) {
          if (e.state === 'dead' || e.graceT > 0 || e.state === 'purified') continue;
          if (dist(e.x, e.z, s.x, s.z) <= s.radius + e.radius) {
            const dx = e.x - s.x;
            const dz = e.z - s.z;
            const l = Math.hypot(dx, dz) || 1;
            damageEnemy(this, e, s.damage, s.element, s.source, {
              heroHit: true,
              heavy: true,
              ability: s.ability,
              castId: s.castId,
              knockback: s.knockback,
              dirX: dx / l,
              dirZ: dz / l,
            });
          }
        }
      }
    }
  }

  updateDecoys(dt: number): void {
    for (let i = this.decoys.length - 1; i >= 0; i--) {
      const d = this.decoys[i];
      d.t += dt;
      if (d.t < d.delay) continue;
      d.done = true;
      this.decoys.splice(i, 1);
      const py = this.world.heightAt(d.x, d.z);
      const burst: VfxName = d.element === 'fire' ? 'fireBurst' : d.element === 'water' ? 'waterBurst' : 'lightBurst';
      this.vfx.burst(burst, { x: d.x, y: py + 0.5, z: d.z } as never, {
        radius: d.radius,
        color: this.elementColor(d.element),
      });
      sfx(
        this,
        d.element === 'fire' ? 'fireBurst' : d.element === 'water' ? 'waterBurst' : 'lightBurst',
        d.x,
        d.z,
        0.7
      );
      this.shake(0.2);
      this.abilityArea(d.x, d.z, d.radius, d.element, d.castId);
      const dHit: HitInfo = {
        heroHit: true,
        heavy: true,
        ability: d.ability,
        dirX: 0,
        dirZ: 0,
        castId: d.castId,
      };
      this.damageCrystalsAt(d.x, d.z, d.radius, d.damage, dHit);
      for (const e of this.enemies.slice()) {
        if (e.state === 'dead' || e.graceT > 0 || e.state === 'purified') continue;
        if (dist(e.x, e.z, d.x, d.z) <= d.radius + e.radius) {
          const dx = e.x - d.x;
          const dz = e.z - d.z;
          const l = Math.hypot(dx, dz) || 1;
          damageEnemy(this, e, d.damage, d.element, 'ability', {
            heroHit: true,
            heavy: true,
            ability: d.ability,
            castId: d.castId,
            knockback: 1.2,
            dirX: dx / l,
            dirZ: dz / l,
          });
        }
      }
    }
  }

  updateHeroAbilityZones(dt: number): void {
    // Thorn patches
    for (let i = this.thorns.length - 1; i >= 0; i--) {
      const z = this.thorns[i]!;
      z.t += dt;
      z.tick += dt;
      if (z.tick >= z.tickInterval) {
        z.tick -= z.tickInterval;
        const py = this.world.heightAt(z.x, z.z);
        this.vfx.burst('earthBurst', { x: z.x, y: py + 0.2, z: z.z } as never, {
          radius: z.radius * 0.55,
          color: 0x10b981,
        });
        for (const e of this.enemies.slice()) {
          if (e.state === 'dead' || e.graceT > 0 || e.state === 'purified') continue;
          if (dist(e.x, e.z, z.x, z.z) <= z.radius + e.radius) {
            damageEnemy(this, e, z.damage, z.element, 'ability', {
              heroHit: true,
              hitHeroHit: false,
              hitHeavy: true,
              ability: true,
              castId: z.castId,
              knockback: 0,
              silentSound: true,
              noImpact: true,
              dirX: 0,
              dirZ: 1,
            });
            if ((e.state as string) !== 'dead' && (e.state as string) !== 'purified') {
              e.slowT = Math.max(e.slowT, z.slowDur);
              e.slowFactor = Math.min(e.slowFactor, z.slowFactor);
            }
          }
        }
      }
      if (z.t >= z.dur) {
        z.view?.destroy();
        this.thorns.splice(i, 1);
      }
    }
    // Whirlwinds pull enemies together and tick damage
    for (let i = this.tornadoes.length - 1; i >= 0; i--) {
      const t = this.tornadoes[i]!;
      t.t += dt;
      t.tick += dt;
      this.moveEntity(t.x, t.z, t.dirX * t.speed * dt, t.dirZ * t.speed * dt, 0.6);
      t.x = this.moveResX;
      t.z = this.moveResZ;
      t.viewT -= dt;
      if (t.viewT <= 0) {
        t.viewT = 0.28;
        t.view?.destroy();
        const view = this.vfx.telegraph(
          { kind: 'ring', x: t.x, z: t.z, inner: t.radius * 0.35, outer: t.radius },
          false,
          0x22d3ee
        );
        view.setProgress(1);
        t.view = view;
        const py = this.world.heightAt(t.x, t.z);
        this.vfx.burst('windBurst', { x: t.x, y: py + 0.45, z: t.z } as never, { radius: t.radius, color: 0x22d3ee });
        sfx(this, 'windCast', t.x, t.z, 0.3, 1.15);
        this.abilityArea(t.x, t.z, t.radius, 'wind', t.castId);
      }
      for (const e of this.enemies.slice()) {
        if (e.state === 'dead' || e.graceT > 0 || e.state === 'purified') continue;
        const dx = t.x - e.x;
        const dz = t.z - e.z;
        const d = Math.hypot(dx, dz);
        if (d <= t.radius + e.radius) {
          if (d > 0.1 && e.state !== 'frozen') {
            const pull = Math.min(d, t.pull * dt * (e.isBoss ? 0.25 : 1));
            this.moveEntity(e.x, e.z, (dx / d) * pull, (dz / d) * pull, e.radius);
            e.x = this.moveResX;
            e.z = this.moveResZ;
          }
          if (t.tick >= t.tickInterval) {
            damageEnemy(this, e, t.damage, 'wind', 'ability', {
              heroHit: true,
              hitHeavy: true,
              ability: true,
              castId: t.castId,
              knockback: 0,
              silentNumber: true,
              silentSound: true,
              noImpact: true,
              dirX: dx,
              dirZ: dz,
            });
          }
        }
      }
      if (t.tick >= t.tickInterval) t.tick -= t.tickInterval;
      if (t.t >= t.dur) {
        t.view?.destroy();
        this.tornadoes.splice(i, 1);
      }
    }
    // Feather Blink gusts shove enemies away from the departure point
    for (let i = this.heroGusts.length - 1; i >= 0; i--) {
      const g = this.heroGusts[i]!;
      g.t += dt;
      for (const e of this.enemies.slice()) {
        if (e.state === 'dead' || e.graceT > 0 || e.state === 'purified') continue;
        const dx = e.x - g.x;
        const dz = e.z - g.z;
        const d = Math.hypot(dx, dz);
        if (d <= g.r + e.radius && e.state !== 'frozen') {
          const l = d || 1;
          const push = g.pushSpeed * dt * (e.isBoss ? 0.2 : 1);
          this.moveEntity(e.x, e.z, (dx / l) * push, (dz / l) * push, e.radius);
          e.x = this.moveResX;
          e.z = this.moveResZ;
          if (!e.isBoss) {
            e.vx += (dx / l) * 1.2;
            e.vz += (dz / l) * 1.2;
          }
        }
      }
      if (g.t >= g.dur) {
        g.view?.destroy();
        this.heroGusts.splice(i, 1);
      } else {
        g.view?.setProgress(Math.max(0, 1 - g.t / g.dur));
      }
    }
  }

  updateReactionFx(dt: number): void {
    for (let i = this.reactionFx.length - 1; i >= 0; i--) {
      const fx = this.reactionFx[i]!;
      fx.t += dt;
      const p = Math.min(1, fx.t / fx.dur);
      const py = this.world.heightAt(fx.x, fx.z);
      if (fx.kind === 'gale') {
        fx.view?.setProgress(Math.max(0, 1 - p));
        if (!fx.burstDone && p >= 0.48) {
          fx.burstDone = true;
          this.vfx.burst(elementBurst(fx.element), { x: fx.x, y: py + 0.5, z: fx.z } as never, {
            radius: fx.radius * 0.8,
            color: fx.color,
          });
          this.vfx.burst('windBurst', { x: fx.x, y: py + 0.4, z: fx.z } as never, {
            radius: fx.radius * 0.65,
            color: fx.color,
          });
        }
      } else {
        fx.view?.setProgress(Math.max(0, 1 - p));
        if (!fx.burstDone && p >= 0.25) {
          fx.burstDone = true;
          for (let k = 0; k < 5; k++) {
            const a = (k / 5) * Math.PI * 2 + 0.3;
            const rr = fx.radius * 0.55;
            const gx = fx.x + Math.sin(a) * rr;
            const gz = fx.z + Math.cos(a) * rr;
            const gy = this.world.heightAt(gx, gz);
            this.vfx.beam(
              () => new Vector3(gx, gy, gz),
              () => new Vector3(gx + Math.sin(a) * 0.25, gy + 1.3 + (k % 2) * 0.35, gz + Math.cos(a) * 0.25),
              0x10b981,
              0.35
            );
          }
          this.vfx.burst('bloomPetals', { x: fx.x, y: py + 0.5, z: fx.z } as never, { radius: fx.radius });
        }
      }
      if (fx.t >= fx.dur) {
        fx.view?.destroy();
        this.reactionFx.splice(i, 1);
      }
    }
  }

  updateStarGuard(dt: number): void {
    if (this.starGuardT <= 0) return;
    this.starGuardT = Math.max(0, this.starGuardT - dt);
    if (this.starGuardT <= 0) return;
    if (!this.boons.has('shootingStars')) return;
    this.starCometT -= dt;
    if (this.starCometT <= 0) {
      this.starCometT = TUNING.boons.shootingStarsInterval;
      const h = this.activeHero();
      let best: EnemyState | null = null;
      let bestD = 13;
      for (const e of this.enemies) {
        if (e.state === 'dead' || e.graceT > 0 || e.state === 'purified') continue;
        const d = dist(e.x, e.z, h.x, h.z);
        if (d < bestD) {
          bestD = d;
          best = e;
        }
      }
      if (best) {
        this.strikes.push({
          x: best.x + (this.rng() - 0.5) * 0.8,
          z: best.z + (this.rng() - 0.5) * 0.8,
          radius: TUNING.boons.shootingStarsRadius,
          delay: TUNING.boons.shootingStarsDelay,
          t: 0,
          damage: TUNING.boons.shootingStarsDamage,
          element: 'light',
          source: 'ability',
          knockback: 0.8,
          friendly: true,
          done: false,
          vfx: 'lightBurst',
          castId: this.starGuardCastId,
          ability: true,
        });
        this.boonProc('shootingStars');
        this.vfx.burst('lightBurst', { x: best.x, y: this.world.heightAt(best.x, best.z) + 3.5, z: best.z } as never, {
          scale: 0.35,
          color: 0xfff3c4,
        });
      }
    }
  }

  prepareIsletCombat(islet: number): void {
    this.setIsletGeometry(islet);
    this.arenaLocked = true;
    this.arenaRadius = this.arenaBaseRadius;
    this.stoneheartUsed = false;
    this.maxTokens = tokensForStage(this.stageDef, islet);
    this.tokenHolders.clear();
  }

  tickStartOfRun(): void {
    // called by flow after placing heroes
    const h = this.activeHero();
    this._startX = h.x;
    this._startZ = h.z;
  }
}
