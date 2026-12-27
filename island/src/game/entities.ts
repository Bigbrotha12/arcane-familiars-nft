import type { AnimName, BossId, Element, Islet, PlayableId, Rarity, VfxName, WildId } from '../core/contracts.ts';
import type { TelegraphView, ProjectileView } from '../core/contracts.ts';
import type { Game } from './sim.ts';
import type { ChargedAttack } from './tuning.ts';

export interface InputFrame {
  /** When true the sim chooses facing/targets itself; cursor and aim are ignored. */
  autoAim: boolean;
  /** Manual aim: half-angle in radians around the facing in which a strike settles on a foe. 0 = off. */
  facingCone: number;
  moveX: number;
  moveZ: number;
  aimX: number;
  aimZ: number;
  cursorX: number;
  cursorZ: number;
  attackHeld: boolean;
  attackPressed: boolean;
  /** What a held attack does for a familiar with a charged one: charge, chain and charge after the last hit, or only chain. */
  hold: 'charge' | 'repeat' | 'chain';
  dodgePressed: boolean;
  qPressed: boolean;
  ePressed: boolean;
  swapPressed: boolean;
  pickHero: number;
  tameHeld: boolean;
  pausePressed: boolean;
}

export function createInputFrame(): InputFrame {
  return {
    autoAim: false,
    facingCone: 0,
    moveX: 0,
    moveZ: 0,
    aimX: 0,
    aimZ: -1,
    cursorX: 0,
    cursorZ: 0,
    attackHeld: false,
    attackPressed: false,
    hold: 'chain',
    dodgePressed: false,
    qPressed: false,
    ePressed: false,
    swapPressed: false,
    pickHero: -1,
    tameHeld: false,
    pausePressed: false,
  };
}

export function clearInputFrame(f: InputFrame): void {
  f.autoAim = false;
  f.facingCone = 0;
  f.moveX = 0;
  f.moveZ = 0;
  f.aimX = 0;
  f.aimZ = -1;
  f.cursorX = 0;
  f.cursorZ = 0;
  f.attackHeld = false;
  f.attackPressed = false;
  f.hold = 'chain';
  f.dodgePressed = false;
  f.qPressed = false;
  f.ePressed = false;
  f.swapPressed = false;
  f.pickHero = -1;
  f.tameHeld = false;
  f.pausePressed = false;
}

export interface AnimState {
  name: AnimName | null;
  duration: number;
  seq: number;
}

export interface HeroState {
  index: number;
  id: PlayableId;
  name: string;
  element: Element;
  hp: number;
  maxHp: number;
  /** Factor on all damage it suffers. */
  takenMul: number;
  /** Factor on the combos it sets off. */
  comboMul: number;
  /** Factors from its bond points on its attacks and on its abilities. */
  attackMul: number;
  arcaneMul: number;
  speed: number;
  radius: number;
  height: number;
  x: number;
  y: number;
  z: number;
  prevX: number;
  prevY: number;
  prevZ: number;
  vx: number;
  vz: number;
  yaw: number;
  prevYaw: number;
  active: boolean;
  down: boolean;
  cooldowns: { q: number; e: number; swap: number };
  invuln: number;
  hurtTimer: number;
  shieldTimer: number;
  burnFlash: number;
  // dodge
  dodgeCharges: number;
  dodgeCd: number;
  dodgeActive: boolean;
  dodgeT: number;
  dodgeDirX: number;
  dodgeDirZ: number;
  dodgePerfectDone: boolean;
  dodgeTrailT: number;
  // attack
  attacking: boolean;
  attackStep: number;
  attackPhase: 'windup' | 'active' | 'recovery';
  attackTimer: number;
  attackDirX: number;
  attackDirZ: number;
  attackHitDone: boolean;
  attackHits: number;
  /** Latest attack that struck something, and the one that opened the running chain. */
  landedCast: number;
  chainCast: number;
  /** The chain's first shot had something to hit. */
  chainAimed: boolean;
  /** Time left to press on with the chain. */
  chainT: number;
  /** Rest of a finisher's dash. */
  dashLeft: number;
  dashX: number;
  dashZ: number;
  attackCastId: number;
  attackHeavy: boolean;
  charging: boolean;
  chargeT: number;
  /** Ready to be let go. */
  charged: boolean;
  chargeMoteT: number;
  /** Hits taken during this charge. */
  chargeHits: number;
  /** Pause after a charged attack. */
  restT: number;
  volleySeq: number;
  castId: number;
  // ability states
  dashT: number;
  dashDirX: number;
  dashDirZ: number;
  dashKind: 'cinderDash' | 'honeyCharge' | 'shellSpin' | 'swoop' | 'tuskRush' | null;
  dashIgniteT: number;
  dashHits: Set<number>;
  carryIds: Set<number>;
  guardT: number;
  castKind: 'blazeRing' | null;
  castT: number;
  /** The one the player chose of its two charged attacks. */
  chargedAttack: ChargedAttack;
  leapKind: 'cometDive' | 'cloverLeap' | 'burrow' | 'bigHop' | 'charged' | null;
  leapT: number;
  leapDur: number;
  leapStartX: number;
  leapStartZ: number;
  leapTargetX: number;
  leapTargetZ: number;
  /** Height and end of a charged leap. */
  leapHeight: number;
  leapLand: ((game: Game, hero: HeroState) => void) | null;
  // visuals/anim
  anim: AnimState;
  flashSeq: number;
  flashColor: number;
  flashDur: number;
  downAt: number;
  hitAnimT: number;
  stepDist: number;
  targetId: number;
}

export interface EnemyState {
  id: number;
  wild: WildId | BossId;
  name: string;
  hp: number;
  maxHp: number;
  radius: number;
  height: number;
  speed: number;
  armorFactor: number;
  frontalDot: number;
  rootImmune: boolean;
  carryImmune: boolean;
  x: number;
  y: number;
  z: number;
  prevX: number;
  prevY: number;
  prevZ: number;
  vx: number;
  vz: number; // knockback velocity
  yaw: number;
  prevYaw: number;
  mark: Element | null;
  markT: number;
  burnT: number;
  burnDps: number;
  burnTick: number;
  slowT: number;
  slowFactor: number;
  missT: number;
  stunT: number;
  wavering: boolean;
  waverUsed: boolean;
  waverT: number;
  tameProgress: number;
  graceT: number;
  state: EnemyStateName;
  stateT: number;
  attackKind: string | null;
  attackDir: number;
  attackX: number;
  attackZ: number;
  attackDone: boolean;
  telegraph: TelegraphView | null;
  attackT: number;
  attackDur: number;
  attackSeq: number;
  tokenHeld: boolean;
  aiT: number;
  heroTauntT: number;
  attackCd: number;
  blinkCd: number;
  hopPhase: number;
  hopOffset: number;
  chargeDist: number;
  chargeHit: boolean;
  chargeMax: number;
  sliced?: boolean;
  applyStaggerT: number;
  elite: boolean;
  pounceLeft: number;
  anim: AnimState;
  flashSeq: number;
  flashColor: number;
  hitSeq: number;
  hitDirX: number;
  hitDirZ: number;
  hitStrength: number;
  isBoss: boolean;
  /** Frost marks, 0..3; three freeze. */
  frost?: number;
}

export type EnemyStateName =
  | 'spawn'
  | 'idle'
  | 'circle'
  | 'telegraph'
  | 'recovery'
  | 'charge'
  | 'stunned'
  | 'waver'
  | 'phase'
  | 'storm'
  | 'frozen'
  | 'purified'
  | 'dead';

export interface BossState extends EnemyState {
  wild: BossId;
  isBoss: true;
  phase: 1 | 2 | 3;
  invulnT: number;
  phaseShockDone: boolean;
  doubleLeft: number;
  vineRadius: number;
  vineTarget: number;
  stormT: number;
  stormSpawnT: number;
  stormAngle: number;
  stormHitDone: boolean;
  attackCount: number;
  lastAttack: string | null;
  roots: RootCircle[];
  stunnedFromWall: boolean;
  stunT: number;
  introT: number;
}

export interface RootCircle {
  x: number;
  z: number;
  radius: number;
  offsetX: number;
  offsetZ: number;
  telegraph: TelegraphView | null;
  recreateT: number;
  struck: boolean;
}

export interface AssistState {
  id: number;
  wild: WildId;
  name: string;
  x: number;
  z: number;
  prevX: number;
  prevZ: number;
  yaw: number;
  prevYaw: number;
  attackCd: number;
  orbit: number;
  anim: AnimState;
  flashSeq: number;
  flashColor: number;
  level: number;
  attackSeq: number;
  lungeT: number;
  lungeDur: number;
  lungeDirX: number;
  lungeDirZ: number;
  lungeStartX: number;
  lungeStartZ: number;
  lungeEndX: number;
  lungeEndZ: number;
  lungeHit: boolean;
  lungeKind: 'pounce' | 'slam' | null;
  slamT: number;
}

export interface ProjectileState {
  id: number;
  kind: 'heroBolt' | 'shard' | 'enemyDart' | 'bossPetal' | 'assistBolt' | 'reflected';
  element: Element;
  owner: 'hero' | 'enemy';
  source: string;
  x: number;
  y: number;
  z: number;
  prevX: number;
  prevY: number;
  prevZ: number;
  vx: number;
  vz: number;
  speed: number;
  radius: number;
  damage: number;
  t: number;
  maxT: number;
  homing: number;
  targetId: number;
  hitIds: Set<number>;
  hitRadius: number;
  view: ProjectileView | null;
  dead: boolean;
  surfaceT: number;
  assistWild: WildId | null;
  ignoreHero: boolean;
  ownerId: number | null;
  heavy: boolean;
  castId: number;
  ability: boolean;
  /** Passes through what it hits and comes back to the active hero, striking a second time on the way. */
  returns: boolean;
  returning: boolean;
}

export interface FireZone {
  x: number;
  z: number;
  r: number;
  innerR: number;
  t: number;
  dur: number;
  dps: number;
  tick: number;
  source: string;
}

export interface Puddle {
  x: number;
  z: number;
  r: number;
  t: number;
  dur: number;
  charged: boolean;
  chargeT: number;
  chargeTick: number;
  source: string;
}

export interface HealPool {
  x: number;
  z: number;
  r: number;
  t: number;
  dur: number;
  tick: number;
  healPerSec: number;
}

export interface WaveEffect {
  x: number;
  z: number;
  ox: number;
  oz: number;
  dirX: number;
  dirZ: number;
  dist: number;
  maxDist: number;
  speed: number;
  width: number;
  damage: number;
  push: number;
  phase: 'push' | 'pull';
  hitIds: Set<number>;
  puddleDist: number;
  dead: boolean;
  vfxT: number;
  castId: number;
}

export interface DelayedStrike {
  x: number;
  z: number;
  radius: number;
  delay: number;
  t: number;
  damage: number;
  element: Element;
  source: string;
  knockback: number;
  friendly: boolean;
  done: boolean;
  vfx: VfxName | null;
  castId: number;
  ability: boolean;
}

export interface Decoy {
  x: number;
  z: number;
  t: number;
  delay: number;
  element: Element;
  radius: number;
  damage: number;
  done: boolean;
  castId: number;
  ability: boolean;
}

export interface TutorialFlags {
  moved: boolean;
  attacked: boolean;
  dodged: boolean;
  swapped: boolean;
  reacted: boolean;
  tamed: boolean;
}

export interface GameStats {
  spawned: number;
  defeated: number;
  tamed: WildId[];
  reactions: number;
  damageBySource: Record<string, number>;
  damageBySourceWhileAlly: Record<string, number>;
  damageTakenBySource: Record<string, number>;
  deathsByIslet: Record<number, number>;
  hurtCount: number;
}

export interface CrystalState {
  id: number;
  islet: number;
  x: number;
  z: number;
  hp: number;
  maxHp: number;
  radius: number;
  kind: 'heal' | 'mote';
  alive: boolean;
  phase: number;
  flashSeq: number;
  noted: boolean;
}

export interface CrystalDrop {
  id: number;
  x: number;
  z: number;
  kind: 'heal' | 'mote';
  t: number;
  alive: boolean;
}

export interface GustZone {
  x: number;
  z: number;
  r: number;
  t: number;
  dur: number;
  pushSpeed: number;
  telegraph: TelegraphView | null;
}

export interface RingAttack {
  x: number;
  z: number;
  radius: number;
  innerR: number;
  delay: number;
  t: number;
  damage: number;
  source: string;
  telegraph: TelegraphView | null;
  done: boolean;
}

export interface ThornZone {
  id: number;
  x: number;
  z: number;
  radius: number;
  t: number;
  dur: number;
  tick: number;
  tickInterval: number;
  damage: number;
  slowFactor: number;
  slowDur: number;
  element: Element;
  view: TelegraphView | null;
  castId: number;
}

export interface TornadoZone {
  id: number;
  x: number;
  z: number;
  dirX: number;
  dirZ: number;
  speed: number;
  radius: number;
  t: number;
  dur: number;
  tick: number;
  tickInterval: number;
  damage: number;
  pull: number;
  view: TelegraphView | null;
  viewT: number;
  castId: number;
}

export interface HeroGust {
  id: number;
  x: number;
  z: number;
  r: number;
  t: number;
  dur: number;
  pushSpeed: number;
  view: TelegraphView | null;
}

export interface ReactionFx {
  kind: 'gale' | 'bloom';
  x: number;
  z: number;
  t: number;
  dur: number;
  radius: number;
  element: Element;
  color: number;
  view: TelegraphView | null;
  burstDone: boolean;
}

export interface GoneRecord {
  id: number;
  wild: WildId;
  kind: 'tamed' | 'dead';
  x: number;
  z: number;
  yaw: number;
  t: number;
}

export interface GameEvent {
  type:
    | 'tamed'
    | 'arenaCleared'
    | 'bossPurified'
    | 'defeat'
    | 'arenaStarted'
    | 'bossStarted'
    | 'heroDown'
    | 'revived'
    | 'combo'
    | 'curioBoon'
    | 'lavaHarden'
    | 'glassBurst'
    | 'lavaSurge'
    | 'freeze'
    | 'blockLaunch'
    | 'sweep'
    | 'shadeOpen'
    | 'hide'
    | 'ambush'
    | 'gaze'
    | 'word'
    | 'spell'
    | 'wordWipe'
    | 'tide'
    | 'resonance'
    | 'charged';
  /** Combo id for 'combo'. */
  id?: string;
  /** How many power-ups to choose from, for 'curioBoon'. */
  choices?: number;
  /** Only power-ups this rare, for 'curioBoon'; any when absent. */
  rarity?: Rarity;
  /** The word of 'word', 'spell' and 'wordWipe', and of the water of a 'tide'. */
  element?: Element;
  /** What wrote the word of 'word'. */
  source?: string;
  wild?: WildId;
  name?: string;
  islet?: number;
  heroId?: PlayableId;
  x?: number;
  z?: number;
}

export interface SimDeps {
  world: import('../core/contracts.ts').WorldView;
  vfx: import('../core/contracts.ts').VfxSystem;
  audio: import('../core/contracts.ts').AudioSystem;
  stage: import('../core/contracts.ts').Stage | null;
}

export function makeAnim(): AnimState {
  return { name: null, duration: 0.2, seq: 0 };
}

export function setAnim(anim: AnimState, name: AnimName, duration: number): void {
  anim.name = name;
  anim.duration = duration;
  anim.seq++;
}

export const DEFAULT_ISLETS: readonly [Islet, Islet, Islet, Islet, Islet] = [
  { x: 0, z: 0, radius: 12 },
  { x: 0, z: -38, radius: 16 },
  { x: 34, z: -66, radius: 17 },
  { x: 6, z: -100, radius: 18 },
  { x: -34, z: -134, radius: 23 },
];
