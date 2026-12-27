import { nextAttackStep } from '../attack-chain.ts';
import { Vector3 } from 'three';
import { FROST_SNOWMAN, FROST_WALL } from '../../world/frost/layout.ts';
import { damageEnemy, cancelEnemyAttack, releaseToken, sfx, showDamageNumber, staggerEnemy } from '../combat.ts';
import type { EnemyState } from '../entities.ts';
import type { Game } from '../sim.ts';
import type { HitInfo } from '../stages/types.ts';
import { PLAYABLES, TUNING } from '../tuning.ts';
import { clamp, dist, mulberry32, wrapAngle, yawFromDir } from '../util.ts';
import type { Rng } from '../util.ts';
import type { BlockView, LaunchSpot, QueenStruckKind, SnowmanView, WallView } from './shared.ts';
import { RULE_TUNING } from './tuning-rule.ts';

const SNOWMAN_ID = -1000000;
const TAME_FLOOR = TUNING.enemies.tameThreshold;
const DEG = Math.PI / 180;

export interface EnemyFrostMeta {
  immuneUntil: number;
  markCasts: Set<number>;
}

export interface BlockMeta {
  block: BlockView;
  enemy: EnemyState | null;
  thawLeft: number;
  thawTotal: number;
  bornAt: number;
  justFrozen: boolean;
  frozenByCastId: number;
  launchedBy: Set<number>;
  crackedBy: Set<number>;
  dirX: number;
  dirZ: number;
  maxDistance: number;
  stopDist: number;
  isSnowman: boolean;
  touchIds: Set<number>;
  hitEnemies: EnemyState[];
  sweepDone: boolean;
  sighPushed: number;
  wakeAt: number;
  launched: boolean;
  aimProp: {
    id: number;
    x: number;
    z: number;
    radius: number;
    hoverY: number;
    reluctance: number;
  } | null;
}

export function nextHitHeavy(game: Game): boolean {
  const hero = game.activeHero();
  if (!hero || hero.down) return false;
  const def = PLAYABLES[hero.id];
  return nextAttackStep(hero) === def.combo.length - 1;
}

export function manualAimFrame(game: Game): boolean {
  return game.frame ? game.frame.facingCone > 0 : false;
}

function isAirborne(e: EnemyState): boolean {
  if (e.y <= RULE_TUNING.block.airborneY) return false;
  return e.state !== 'stunned' && e.state !== 'waver' && e.state !== 'frozen' && e.state !== 'recovery';
}

function validGround(game: Game, x: number, z: number, radius: number): boolean {
  if (!game.world.isWalkable(x, z)) return false;
  if (game.arenaLocked) return game.withinArena(x, z, radius);
  return true;
}

export class BlockSystem {
  readonly blocks: BlockView[] = [];
  /** Frozen foes stay frozen while this is true. */
  holdFrozen = false;
  readonly wall: WallView = { state: 'whole', t: 0 };
  readonly snowman: SnowmanView = {
    present: true,
    x: FROST_SNOWMAN.x,
    z: FROST_SNOWMAN.z,
    radius: RULE_TUNING.snowman.radius,
    respawnT: 0,
  };
  readonly meta = new Map<number, BlockMeta>();
  readonly launchSpots: LaunchSpot[] = [];
  private readonly spotPool: LaunchSpot[] = [];
  time = 0;
  onQueenStruck: ((game: Game, kind: QueenStruckKind, x: number, z: number) => void) | null = null;
  onSentinelWake: ((game: Game, block: BlockView) => void) | null = null;

  private enemyMeta = new WeakMap<EnemyState, EnemyFrostMeta>();
  private nextPropId = -1;
  private propRng: Rng = mulberry32(0xf2057);
  private syntheticCast = -1000;
  private steamBatchTime = -1;
  private lastStrikeCastId = 0;
  private lastStrikeX = 0;
  private lastStrikeZ = 0;
  private readonly tmpVec = new Vector3();

  constructor() {
    this.spawnSnowman();
  }

  reset(game: Game): void {
    this.blocks.length = 0;
    this.launchSpots.length = 0;
    this.meta.clear();
    this.wall.state = 'whole';
    this.wall.t = 0;
    this.snowman.present = true;
    this.snowman.x = FROST_SNOWMAN.x;
    this.snowman.z = FROST_SNOWMAN.z;
    this.snowman.respawnT = 0;
    this.enemyMeta = new WeakMap();
    this.nextPropId = -1;
    this.propRng = mulberry32(0xf2057);
    this.syntheticCast = -1000;
    this.steamBatchTime = -1;
    this.lastStrikeCastId = 0;
    this.onQueenStruck = null;
    this.onSentinelWake = null;
    this.time = 0;
    this.spawnSnowman();
    void game;
  }

  dispose(): void {
    this.blocks.length = 0;
    this.launchSpots.length = 0;
    this.meta.clear();
    this.onQueenStruck = null;
    this.onSentinelWake = null;
  }

  private enemyMetaOf(e: EnemyState): EnemyFrostMeta {
    let m = this.enemyMeta.get(e);
    if (!m) {
      m = { immuneUntil: -1, markCasts: new Set() };
      this.enemyMeta.set(e, m);
    }
    return m;
  }

  private findEnemyById(game: Game, id: number): EnemyState | null {
    for (let i = 0; i < game.enemies.length; i++) {
      const e = game.enemies[i]!;
      if (e.id === id) return e;
    }
    return null;
  }

  private blockMetaOf(block: BlockView): BlockMeta | null {
    return this.meta.get(block.id) ?? null;
  }

  private canFreeze(game: Game, e: EnemyState): boolean {
    if (game.mode !== 'playing') return false;
    if (!e || e.isBoss) return false;
    if (e.state === 'dead' || e.state === 'purified' || e.state === 'spawn' || e.state === 'frozen') return false;
    if (e.wavering || e.graceT > 0 || e.hp <= 0) return false;
    const m = this.enemyMetaOf(e);
    if (m.immuneUntil > this.time) return false;
    return true;
  }

  private removeBlockById(id: number): void {
    for (let i = this.blocks.length - 1; i >= 0; i--) {
      if (this.blocks[i]!.id === id) {
        this.blocks.splice(i, 1);
        break;
      }
    }
    this.meta.delete(id);
  }

  private spawnSnowman(): void {
    this.snowman.present = true;
    this.snowman.x = FROST_SNOWMAN.x;
    this.snowman.z = FROST_SNOWMAN.z;
    this.snowman.respawnT = 0;
    const radius = RULE_TUNING.snowman.radius;
    const block: BlockView = {
      id: SNOWMAN_ID,
      kind: 'snowman',
      enemyId: 0,
      x: FROST_SNOWMAN.x,
      z: FROST_SNOWMAN.z,
      radius,
      state: 'rest',
      vx: 0,
      vz: 0,
      t: 0,
      left: 1,
      cracks: 0,
      travelled: 0,
      hits: 0,
    };
    this.blocks.push(block);
    this.meta.set(block.id, this.makeMeta(block, null, 1, 0, true));
  }

  private makeMeta(
    block: BlockView,
    enemy: EnemyState | null,
    thawTotal: number,
    wakeAt: number,
    isSnowman: boolean
  ): BlockMeta {
    return {
      block,
      enemy,
      thawLeft: thawTotal,
      thawTotal,
      bornAt: this.time,
      justFrozen: false,
      frozenByCastId: -1,
      launchedBy: new Set(),
      crackedBy: new Set(),
      dirX: 0,
      dirZ: 1,
      maxDistance: RULE_TUNING.block.maxDistance,
      stopDist: 0,
      isSnowman,
      touchIds: new Set(),
      hitEnemies: [],
      sweepDone: false,
      sighPushed: 0,
      wakeAt,
      launched: false,
      aimProp: null,
    };
  }

  freezeEnemy(game: Game, e: EnemyState, seconds?: number, fromReaction = false, castId = -1): boolean {
    if (!this.canFreeze(game, e)) return false;
    const cfg = RULE_TUNING.freeze;
    const boons = game.boons;
    const duration =
      seconds !== undefined
        ? seconds
        : boons.has('deepFreeze')
          ? RULE_TUNING.boon.deepFreezeTime
          : e.elite
            ? cfg.eliteTime
            : cfg.enemyTime;
    cancelEnemyAttack(game, e);
    releaseToken(game, e);
    e.state = 'frozen';
    e.stateT = 0;
    e.stunT = 0;
    e.vx = 0;
    e.vz = 0;
    e.y = 0;
    e.frost = 0;
    const m = this.enemyMetaOf(e);
    m.markCasts.clear();
    const block: BlockView = {
      id: e.id,
      kind: 'enemy',
      enemyId: e.id,
      x: e.x,
      z: e.z,
      radius: e.radius,
      state: 'rest',
      vx: 0,
      vz: 0,
      t: 0,
      left: 1,
      cracks: 0,
      travelled: 0,
      hits: 0,
    };
    const meta = this.makeMeta(block, e, duration, Infinity, false);
    meta.justFrozen = fromReaction;
    meta.frozenByCastId = castId;
    this.blocks.push(block);
    this.meta.set(block.id, meta);
    const py = game.world.heightAt(e.x, e.z);
    this.tmpVec.set(e.x, py + e.height * 0.5, e.z);
    game.vfx.burst('freeze', this.tmpVec, { radius: Math.max(1.2, e.radius * 2.2) });
    sfx(game, 'freeze', e.x, e.z, 0.85);
    game.events.push({ type: 'freeze', x: e.x, z: e.z });
    if (boons.has('deepFreeze')) {
      this.deepFreezeNeighbours(game, e, castId);
      game.boonProc('deepFreeze');
    }
    return true;
  }

  private deepFreezeNeighbours(game: Game, frozen: EnemyState, castId: number): void {
    const cfg = RULE_TUNING.boon;
    const list = game.enemies;
    for (let i = 0; i < list.length; i++) {
      const o = list[i]!;
      if (o === frozen) continue;
      if (o.state === 'dead' || o.state === 'purified' || o.isBoss || o.wavering) continue;
      if (dist(o.x, o.z, frozen.x, frozen.z) > cfg.deepFreezeRadius) continue;
      const wasBlocked = this.meta.has(o.id);
      this.addFrost(game, o, cfg.deepFreezeMarks, --this.syntheticCast);
      if (castId > 0 && !wasBlocked) {
        const m = this.meta.get(o.id);
        if (m && m.block.kind === 'enemy' && m.block.enemyId === o.id && m.justFrozen === false) {
          m.frozenByCastId = castId;
        }
      }
    }
  }

  addFrost(game: Game, e: EnemyState, marks: number, castId: number): number {
    if (game.mode !== 'playing' || !e || e.isBoss || marks <= 0) return e?.frost ?? 0;
    if (e.state === 'dead' || e.state === 'purified' || e.state === 'spawn' || e.state === 'frozen') {
      return e.frost ?? 0;
    }
    if (e.wavering || e.graceT > 0 || e.hp <= 0) return e.frost ?? 0;
    const m = this.enemyMetaOf(e);
    if (castId !== 0) {
      if (m.markCasts.has(castId)) return e.frost ?? 0;
      m.markCasts.add(castId);
    }
    const cap = RULE_TUNING.freeze.marks;
    const cur = e.frost ?? 0;
    const next = Math.min(cap, cur + marks);
    e.frost = next;
    if (next >= cap) {
      if (this.freezeEnemy(game, e, undefined, false, castId)) return 0;
    }
    return next;
  }

  /** Captures the cast id of the hit whose reaction just froze `target`. */
  onReactionEnd(game: Game, target: EnemyState): void {
    if (game.mode !== 'playing' || !target) return;
    if (target.state === 'dead' || target.state === 'purified' || target.state === 'spawn') return;
    if (target.wavering || target.hp <= 0 || target.isBoss) return;
    const steam = target.slowT > 0 && target.missT > 0;
    if (steam) {
      if (this.steamBatchTime === this.time) return;
      this.steamBatchTime = this.time;
    }
    this.freezeEnemy(game, target, undefined, true, -1);
  }

  onEnemyHit(game: Game, e: EnemyState, hit: HitInfo): void {
    if (game.mode !== 'playing' || !e) return;
    if (e.state === 'dead' || e.state === 'purified' || e.wavering) return;
    const existing = this.meta.get(e.id);
    if (existing && existing.block.kind === 'enemy') {
      const block = existing.block;
      if (existing.justFrozen) {
        if (existing.frozenByCastId < 0 && hit.castId !== 0) existing.frozenByCastId = hit.castId;
        existing.justFrozen = false;
        return;
      }
      if (block.state === 'slide') return;
      const counts = hit.heroHit && hit.castId !== 0 && hit.castId !== existing.frozenByCastId;
      if (counts) existing.crackedBy.add(hit.castId);
      if (hit.heroHit && (hit.heavy || existing.crackedBy.size >= RULE_TUNING.block.launchHits)) {
        const canCast = hit.castId === 0 || !existing.launchedBy.has(hit.castId);
        if (
          canCast &&
          this.time - existing.bornAt >= RULE_TUNING.block.ageToLaunch - 1e-9 &&
          hit.castId !== existing.frozenByCastId
        ) {
          if (hit.castId !== 0) existing.launchedBy.add(hit.castId);
          this.launchFromHit(game, existing, hit);
          return;
        }
      }
      const step = counts ? 1 / RULE_TUNING.block.launchHits : RULE_TUNING.block.crackStep;
      this.crackBlock(game, block, existing, hit.heroHit, step);
      return;
    }
    if (e.state === 'frozen') return;
    const marks = hit.ability ? RULE_TUNING.freeze.abilityMarks : hit.heavy ? RULE_TUNING.freeze.comboMarks : 0;
    if (!hit.heroHit || marks <= 0) return;
    const before = e.frost ?? 0;
    const after = this.addFrost(game, e, marks, hit.castId);
    void before;
    void after;
  }

  /** Whether the next hit of any kind sends this frozen enemy sliding. */
  nextHitLaunches(e: EnemyState): boolean {
    const meta = this.meta.get(e.id);
    return !!meta && meta.block.kind === 'enemy' && meta.crackedBy.size >= RULE_TUNING.block.launchHits - 1;
  }

  private crackBlock(
    game: Game,
    block: BlockView,
    meta: BlockMeta,
    heroHit: boolean,
    step: number = RULE_TUNING.block.crackStep
  ): void {
    if (block.cracks >= 1) return;
    block.cracks = Math.min(1, block.cracks + step);
    if (heroHit) {
      const py = game.world.heightAt(block.x, block.z);
      this.tmpVec.set(block.x, py + 0.5, block.z);
      game.vfx.burst('snowPuff', this.tmpVec, { radius: Math.max(0.8, block.radius * 1.2) });
      sfx(game, 'iceCrack', block.x, block.z, 0.5);
    }
    void meta;
  }

  /** A hero's hit that did not launch chips a sentinel, once per swing, volley or cast. */
  private chipSentinel(game: Game, block: BlockView, meta: BlockMeta, hit: HitInfo): void {
    if (!hit.heroHit) return;
    if (hit.castId !== 0) {
      if (meta.crackedBy.has(hit.castId)) return;
      meta.crackedBy.add(hit.castId);
    }
    this.crackBlock(game, block, meta, true, 1 / RULE_TUNING.sentinel.crackHits);
    if (block.cracks >= 1 - 1e-6) this.crumble(game, block);
  }

  private crumble(game: Game, block: BlockView): void {
    this.removeBlockById(block.id);
    const py = game.world.heightAt(block.x, block.z);
    this.tmpVec.set(block.x, py + 0.5, block.z);
    game.vfx.burst('iceShatter', this.tmpVec, { radius: 1.2 });
    sfx(game, 'iceShatter', block.x, block.z, RULE_TUNING.sentinel.crumbleGain);
  }

  private bendToward(
    game: Game,
    block: BlockView,
    dx: number,
    dz: number,
    maxDeg: number,
    mode: 'enemy' | 'queen'
  ): {
    x: number;
    z: number;
  } {
    if (maxDeg <= 0) return { x: dx, z: dz };
    let targetX = 0;
    let targetZ = 0;
    let found = false;
    if (mode === 'queen') {
      const boss = this.findQueen(game);
      if (boss) {
        targetX = boss.x;
        targetZ = boss.z;
        found = true;
      }
    } else {
      const scan = RULE_TUNING.block.bendScanDegrees * DEG;
      const yaw = Math.atan2(dx, dz);
      let bestScore = Infinity;
      const range = RULE_TUNING.block.maxDistance + 2;
      for (let i = 0; i < game.enemies.length; i++) {
        const e = game.enemies[i]!;
        if (e.id === block.enemyId || e === game.boss) continue;
        if (e.state === 'dead' || e.state === 'purified' || e.state === 'frozen' || e.state === 'spawn') continue;
        if (e.wavering || e.graceT > 0) continue;
        if (isAirborne(e)) continue;
        const ex = e.x - block.x;
        const ez = e.z - block.z;
        const d = Math.hypot(ex, ez);
        if (d < 1e-4 || d > range + e.radius) continue;
        const diff = wrapAngle(yawFromDir(ex, ez) - yaw);
        if (Math.abs(diff) > scan) continue;
        const score = Math.abs(diff) * 4 + d * 0.05;
        if (score < bestScore) {
          bestScore = score;
          targetX = e.x;
          targetZ = e.z;
          found = true;
        }
      }
    }
    if (!found) return { x: dx, z: dz };
    const yaw = Math.atan2(dx, dz);
    const want = yawFromDir(targetX - block.x, targetZ - block.z);
    const diff = wrapAngle(want - yaw);
    const lim = maxDeg * DEG;
    const bend = clamp(diff, -lim, lim);
    const ny = yaw + bend;
    return { x: Math.sin(ny), z: Math.cos(ny) };
  }

  private findQueen(game: Game): EnemyState | null {
    const b = game.boss;
    if (b && b.state !== 'dead' && b.state !== 'purified') return b;
    for (let i = 0; i < game.enemies.length; i++) {
      const e = game.enemies[i]!;
      if (e.isBoss && e.state !== 'dead' && e.state !== 'purified') return e;
    }
    return null;
  }

  private launchFromHit(game: Game, meta: BlockMeta, hit: HitInfo): void {
    const block = meta.block;
    let dx = hit.dirX;
    let dz = hit.dirZ;
    if (Math.hypot(dx, dz) < 1e-4) {
      if (this.lastStrikeCastId === hit.castId && hit.castId !== 0) {
        dx = block.x - this.lastStrikeX;
        dz = block.z - this.lastStrikeZ;
      } else {
        dx = 0;
        dz = 0;
      }
      if (Math.hypot(dx, dz) < 1e-4) {
        const hero = game.activeHero();
        if (hero) {
          dx = block.x - hero.x;
          dz = block.z - hero.z;
          if (Math.hypot(dx, dz) < 1e-4) {
            dx = Math.sin(hero.yaw);
            dz = Math.cos(hero.yaw);
          }
        } else {
          dx = 0;
          dz = 1;
        }
      }
    }
    const l = Math.hypot(dx, dz) || 1;
    dx /= l;
    dz /= l;
    if (block.kind === 'snowman') {
      this.startSlide(game, meta, dx, dz);
      return;
    }
    let deg: number;
    let mode: 'enemy' | 'queen';
    if (block.kind === 'sentinel') {
      deg = RULE_TUNING.sentinel.bendDegrees;
      mode = 'queen';
    } else {
      deg = manualAimFrame(game) ? RULE_TUNING.block.bendDegreesManual : RULE_TUNING.block.bendDegrees;
      mode = 'enemy';
    }
    const bent = mode === 'queen' || deg > 0 ? this.bendToward(game, block, dx, dz, deg, mode) : { x: dx, z: dz };
    this.startSlide(game, meta, bent.x, bent.z);
  }

  launchBlock(game: Game, block: BlockView, dirX: number, dirZ: number): boolean {
    const meta = this.blockMetaOf(block);
    if (!meta || block.state !== 'rest' || game.mode !== 'playing') return false;
    const l = Math.hypot(dirX, dirZ);
    let dx = l > 1e-4 ? dirX / l : 0;
    let dz = l > 1e-4 ? dirZ / l : 1;
    if (block.kind === 'snowman') {
      this.startSlide(game, meta, dx, dz);
      return true;
    }
    const deg =
      block.kind === 'sentinel'
        ? RULE_TUNING.sentinel.bendDegrees
        : manualAimFrame(game)
          ? RULE_TUNING.block.bendDegreesManual
          : RULE_TUNING.block.bendDegrees;
    if (block.kind === 'sentinel') {
      const b = this.bendToward(game, block, dx, dz, deg, 'queen');
      dx = b.x;
      dz = b.z;
    } else if (deg > 0) {
      const b = this.bendToward(game, block, dx, dz, deg, 'enemy');
      dx = b.x;
      dz = b.z;
    }
    this.startSlide(game, meta, dx, dz);
    return true;
  }

  private startSlide(game: Game, meta: BlockMeta, dirX: number, dirZ: number): void {
    const block = meta.block;
    let dx = dirX;
    let dz = dirZ;
    let isSnowman = false;
    if (block.kind === 'snowman') {
      isSnowman = true;
      const wx = FROST_WALL.x - block.x;
      const wz = FROST_WALL.z - block.z;
      const wd = Math.hypot(wx, wz) || 1;
      dx = wx / wd;
      dz = wz / wd;
      meta.stopDist = wd;
    } else {
      const mul = game.boons.has('curlingStone') ? RULE_TUNING.boon.curlingDistanceMul : 1;
      meta.stopDist = RULE_TUNING.block.maxDistance * mul;
      if (game.boons.has('curlingStone')) game.boonProc('curlingStone');
    }
    meta.isSnowman = isSnowman;
    const l = Math.hypot(dx, dz) || 1;
    dx /= l;
    dz /= l;
    const speed = RULE_TUNING.block.launchSpeed;
    meta.dirX = dx;
    meta.dirZ = dz;
    meta.maxDistance = meta.stopDist;
    meta.launched = true;
    meta.sighPushed = 0;
    meta.touchIds.clear();
    meta.hitEnemies.length = 0;
    meta.sweepDone = false;
    block.state = 'slide';
    block.vx = dx * speed;
    block.vz = dz * speed;
    block.travelled = 0;
    block.hits = 0;
    if (block.kind === 'sentinel') block.left = 0;
    if (block.kind === 'snowman') block.left = 0;
    const py = game.world.heightAt(block.x, block.z);
    this.tmpVec.set(block.x, py + 0.3, block.z);
    game.vfx.burst('snowPuff', this.tmpVec, { radius: Math.max(1.0, block.radius * 1.8) });
    sfx(game, 'iceLaunch', block.x, block.z, 0.8);
    game.events.push({ type: 'blockLaunch', x: block.x, z: block.z });
  }

  private blockDamageMul(game: Game): number {
    return game.boons.has('curlingStone') ? RULE_TUNING.boon.curlingDamageMul : 1;
  }

  private shatterRadius(game: Game): number {
    return game.boons.has('avalanche') ? RULE_TUNING.boon.avalancheRadius : RULE_TUNING.block.shatterRadius;
  }

  private dealBlockDamage(
    game: Game,
    e: EnemyState,
    amount: number,
    source: string,
    pushX: number,
    pushZ: number,
    stagger: number,
    knockback: number
  ): void {
    if (e.state === 'dead' || e.state === 'purified') return;
    damageEnemy(game, e, amount, null, source, {
      heroHit: false,
      heavy: false,
      ability: false,
      castId: 0,
      floorFrac: TAME_FLOOR,
      stagger,
      knockback,
      dirX: pushX,
      dirZ: pushZ,
      silentSound: true,
      suppressBoon: true,
    });
  }

  private registerHit(meta: BlockMeta, e: EnemyState): void {
    for (let i = 0; i < meta.hitEnemies.length; i++) {
      if (meta.hitEnemies[i] === e) return;
    }
    meta.hitEnemies.push(e);
  }

  private maybeSweep(game: Game, meta: BlockMeta): void {
    if (meta.sweepDone) return;
    if (meta.hitEnemies.length < RULE_TUNING.block.sweepCount) return;
    meta.sweepDone = true;
    const block = meta.block;
    const bonus = RULE_TUNING.block.sweepBonusDamage * this.blockDamageMul(game);
    const list = meta.hitEnemies;
    for (let i = 0; i < list.length; i++) {
      const e = list[i]!;
      if (e.state === 'dead' || e.state === 'purified') continue;
      this.dealBlockDamage(game, e, bonus, 'sweep', meta.dirX, meta.dirZ, 0, 0);
    }
    const py = game.world.heightAt(block.x, block.z);
    this.tmpVec.set(block.x, py + 1.6, block.z);
    showDamageNumber(game, this.tmpVec, 'Sweep!', 'reaction');
    sfx(game, 'sweep', block.x, block.z, 0.9);
    game.events.push({ type: 'sweep', x: block.x, z: block.z });
  }

  private touchEnemy(game: Game, meta: BlockMeta, e: EnemyState): void {
    const block = meta.block;
    meta.touchIds.add(e.id);
    block.hits = meta.hitEnemies.length + 1;
    let ex = e.x - block.x;
    let ez = e.z - block.z;
    const l = Math.hypot(ex, ez);
    if (l < 1e-4) {
      ex = meta.dirX;
      ez = meta.dirZ;
    } else {
      ex /= l;
      ez /= l;
    }
    let px = -meta.dirZ;
    let pz = meta.dirX;
    if (ex * px + ez * pz < 0) {
      px = -px;
      pz = -pz;
    }
    const pushX = px * 0.85 + meta.dirX * 0.35;
    const pushZ = pz * 0.85 + meta.dirZ * 0.35;
    const pl = Math.hypot(pushX, pushZ) || 1;
    this.registerHit(meta, e);
    block.hits = meta.hitEnemies.length;
    const dmg = RULE_TUNING.block.bowlDamage * this.blockDamageMul(game);
    this.dealBlockDamage(
      game,
      e,
      dmg,
      'iceBlock',
      pushX / pl,
      pushZ / pl,
      RULE_TUNING.block.bowlStagger,
      RULE_TUNING.block.bowlPush
    );
    const I = TUNING.impact;
    game.queueImpact(meta.dirX, meta.dirZ, I.kickHeavy, I.shakeHeavy, I.hitStopHeavy);
    this.maybeSweep(game, meta);
  }

  private shatter(game: Game, meta: BlockMeta, ignoreInside = false): void {
    const block = meta.block;
    const x = block.x;
    const z = block.z;
    const inside = meta.enemy;
    this.removeBlockById(block.id);
    const mul = this.blockDamageMul(game);
    const radius = this.shatterRadius(game);
    if (game.boons.has('avalanche')) game.boonProc('avalanche');
    if (inside && !ignoreInside) {
      this.unfreezeEnemy(game, inside, true);
      if (inside.state !== 'dead' && inside.state !== 'purified') {
        this.registerHit(meta, inside);
        this.dealBlockDamage(
          game,
          inside,
          RULE_TUNING.block.shatterInsideDamage * mul,
          'iceShatter',
          meta.dirX,
          meta.dirZ,
          RULE_TUNING.block.shatterStagger,
          0
        );
      }
    }
    for (let i = 0; i < game.enemies.length; i++) {
      const e = game.enemies[i]!;
      if (e === inside) continue;
      if (e.isBoss) continue;
      if (e.state === 'dead' || e.state === 'purified' || e.state === 'spawn' || e.state === 'frozen') continue;
      if (e.wavering || e.graceT > 0) continue;
      if (isAirborne(e)) continue;
      if (dist(e.x, e.z, x, z) > radius) continue;
      let ex = e.x - x;
      let ez = e.z - z;
      const l = Math.hypot(ex, ez);
      if (l < 1e-4) {
        ex = meta.dirX;
        ez = meta.dirZ;
      } else {
        ex /= l;
        ez /= l;
      }
      this.registerHit(meta, e);
      this.dealBlockDamage(
        game,
        e,
        RULE_TUNING.block.shatterNearDamage * mul,
        'iceShatter',
        ex,
        ez,
        RULE_TUNING.block.shatterStagger,
        RULE_TUNING.block.shatterPush
      );
    }
    this.maybeSweep(game, meta);
    const py = game.world.heightAt(x, z);
    this.tmpVec.set(x, py + 0.5, z);
    game.vfx.burst('iceShatter', this.tmpVec, { radius: Math.max(1.2, radius * 0.55) });
    sfx(game, 'iceShatter', x, z, 0.85);
  }

  private unfreezeEnemy(game: Game, e: EnemyState, immune: boolean): void {
    if (e.state === 'frozen') {
      e.state = 'circle';
      e.stateT = 0;
      e.anim.name = null;
      e.anim.duration = 0;
      e.anim.seq++;
    }
    e.vx = 0;
    e.vz = 0;
    e.frost = 0;
    if (!e.wavering) {
      const m = this.enemyMetaOf(e);
      m.markCasts.clear();
      if (immune) m.immuneUntil = this.time + RULE_TUNING.freeze.immunityTime;
    }
    if (game.mode === 'playing' && e.state !== 'dead' && e.state !== 'purified' && !e.wavering) {
      staggerEnemy(game, e, RULE_TUNING.block.shatterStagger);
    }
  }

  private thawEnemy(game: Game, meta: BlockMeta): void {
    const e = meta.enemy;
    this.removeBlockById(meta.block.id);
    if (!e) return;
    if (e.state === 'frozen') {
      e.state = 'circle';
      e.stateT = 0;
      e.anim.name = null;
      e.anim.duration = 0;
      e.anim.seq++;
      e.attackCd = Math.max(e.attackCd, 0.35);
    }
    e.vx = 0;
    e.vz = 0;
    e.frost = 0;
    if (!e.wavering) {
      const m = this.enemyMetaOf(e);
      m.markCasts.clear();
      m.immuneUntil = this.time + RULE_TUNING.freeze.immunityTime;
    }
    void game;
  }

  private breakWall(game: Game, block: BlockView): void {
    this.wall.state = 'broken';
    this.wall.t = 0;
    const py = game.world.heightAt(FROST_WALL.x, FROST_WALL.z);
    this.tmpVec.set(FROST_WALL.x, py + 1.1, FROST_WALL.z);
    game.vfx.burst('iceShatter', this.tmpVec, { radius: 2.4 });
    sfx(game, 'iceShatter', FROST_WALL.x, FROST_WALL.z, 0.95);
    void block;
  }

  private removeSnowman(meta: BlockMeta): void {
    this.removeBlockById(meta.block.id);
    this.snowman.present = false;
    this.snowman.respawnT = RULE_TUNING.snowman.respawnTime;
  }

  pushResting(game: Game, dirX: number, dirZ: number, step: number): void {
    if (step <= 0) return;
    for (let i = 0; i < this.blocks.length; i++) {
      const block = this.blocks[i]!;
      if (block.state !== 'rest') continue;
      const meta = this.meta.get(block.id);
      if (!meta) continue;
      const remaining = RULE_TUNING.sigh.blockSlide - meta.sighPushed;
      if (remaining <= 1e-4) continue;
      const amount = Math.min(step, remaining);
      const ox = block.x;
      const oz = block.z;
      game.moveEntity(ox, oz, dirX * amount, dirZ * amount, block.radius);
      const nx = game.moveResX;
      const nz = game.moveResZ;
      const moved = (nx - ox) * dirX + (nz - oz) * dirZ;
      if (moved <= 1e-4 || !validGround(game, nx, nz, block.radius)) {
        meta.sighPushed = RULE_TUNING.sigh.blockSlide;
        continue;
      }
      block.x = nx;
      block.z = nz;
      meta.sighPushed += moved;
      if (meta.enemy) {
        meta.enemy.x = nx;
        meta.enemy.z = nz;
      }
    }
  }

  private updateSlide(game: Game, meta: BlockMeta, dt: number): void {
    const block = meta.block;
    const cfg = RULE_TUNING.block;
    let remaining = cfg.launchSpeed * dt;
    const speed = cfg.launchSpeed;
    block.vx = meta.dirX * speed;
    block.vz = meta.dirZ * speed;
    let guard = 0;
    while (remaining > 1e-9 && block.state === 'slide' && guard++ < 512) {
      if (!this.meta.has(block.id)) return;
      const step = Math.min(cfg.step, remaining);
      const left = meta.stopDist - block.travelled;
      if (left <= 1e-6) {
        this.shatter(game, meta);
        return;
      }
      const use = Math.min(step, left);
      if (meta.isSnowman) {
        const nx = block.x + meta.dirX * use;
        const nz = block.z + meta.dirZ * use;
        block.x = nx;
        block.z = nz;
        this.snowman.x = nx;
        this.snowman.z = nz;
        block.travelled += use;
        remaining -= use;
        if (block.travelled >= meta.stopDist - 1e-5) {
          const wasWhole = this.wall.state === 'whole';
          if (wasWhole) this.breakWall(game, block);
          block.x = FROST_WALL.x;
          block.z = FROST_WALL.z;
          this.removeSnowman(meta);
          const py = game.world.heightAt(block.x, block.z);
          this.tmpVec.set(block.x, py + 0.5, block.z);
          game.vfx.burst('iceShatter', this.tmpVec, { radius: 1.4 });
          if (!wasWhole) sfx(game, 'iceShatter', block.x, block.z, 0.8);
          this.shatter(game, meta, true);
          return;
        }
        continue;
      }
      const tx = block.x + meta.dirX * use;
      const tz = block.z + meta.dirZ * use;
      const ringRadius = game.arenaLocked ? game.arenaRadius : game.arenaBaseRadius;
      const lim = Math.max(0.5, ringRadius - block.radius);
      {
        const cx = tx - game.arenaCenterX;
        const cz = tz - game.arenaCenterZ;
        if (Math.hypot(cx, cz) > lim + 1e-4) {
          this.shatter(game, meta);
          return;
        }
      }
      game.moveEntity(block.x, block.z, meta.dirX * use, meta.dirZ * use, block.radius);
      const nx = game.moveResX;
      const nz = game.moveResZ;
      const deviated = Math.hypot(nx - tx, nz - tz) > cfg.settleEpsilon;
      const moved = (nx - block.x) * meta.dirX + (nz - block.z) * meta.dirZ;
      const blocked =
        deviated ||
        moved < use - cfg.settleEpsilon ||
        !game.world.isWalkable(nx, nz) ||
        !validGround(game, nx, nz, block.radius);
      if (blocked) {
        this.shatter(game, meta);
        return;
      }
      block.x = nx;
      block.z = nz;
      block.travelled += moved;
      remaining -= use;
      if (meta.enemy) {
        meta.enemy.x = nx;
        meta.enemy.z = nz;
      }
      if (this.hitBlocks(game, meta)) return;
      this.hitEnemies(game, meta);
      if (!this.meta.has(block.id)) return;
      if (block.travelled >= meta.stopDist - 1e-5) {
        this.shatter(game, meta);
        return;
      }
    }
  }

  private hitBlocks(game: Game, meta: BlockMeta): boolean {
    const block = meta.block;
    for (let i = 0; i < this.blocks.length; i++) {
      const other = this.blocks[i]!;
      if (other === block) continue;
      if (other.kind === 'enemy' && meta.enemy && other.enemyId === block.enemyId) continue;
      if (dist(block.x, block.z, other.x, other.z) > block.radius + other.radius) continue;
      if (other.state !== 'rest') continue;
      const otherMeta = this.meta.get(other.id);
      const dx = meta.dirX;
      const dz = meta.dirZ;
      this.shatter(game, meta);
      if (otherMeta && this.meta.has(other.id)) {
        this.chainLaunch(game, otherMeta, dx, dz);
      }
      return true;
    }
    return false;
  }

  private chainLaunch(game: Game, meta: BlockMeta, dx: number, dz: number): void {
    const block = meta.block;
    if (block.kind === 'snowman') {
      this.startSlide(game, meta, dx, dz);
      return;
    }
    let deg: number;
    let mode: 'enemy' | 'queen';
    if (block.kind === 'sentinel') {
      deg = RULE_TUNING.sentinel.bendDegrees;
      mode = 'queen';
    } else {
      deg = manualAimFrame(game) ? RULE_TUNING.block.bendDegreesManual : RULE_TUNING.block.bendDegrees;
      mode = 'enemy';
    }
    const bent = this.bendToward(game, block, dx, dz, deg, mode);
    this.startSlide(game, meta, bent.x, bent.z);
  }

  private hitEnemies(game: Game, meta: BlockMeta): void {
    const block = meta.block;
    const boss = this.findQueen(game);
    if (boss && block.kind !== 'snowman') {
      if (!meta.touchIds.has(boss.id) && dist(block.x, block.z, boss.x, boss.z) <= block.radius + boss.radius) {
        meta.touchIds.add(boss.id);
        this.onQueenStruck?.(game, block.kind, block.x, block.z);
        // Freeing her clears every block.
        if (this.meta.has(block.id)) this.shatter(game, meta);
        return;
      }
    }
    for (let i = 0; i < game.enemies.length; i++) {
      const e = game.enemies[i]!;
      if (e === meta.enemy) continue;
      if (e.isBoss) continue;
      if (e.state === 'dead' || e.state === 'purified' || e.state === 'spawn' || e.state === 'frozen') continue;
      if (e.wavering || e.graceT > 0) continue;
      if (isAirborne(e)) continue;
      if (meta.touchIds.has(e.id)) continue;
      if (dist(block.x, block.z, e.x, e.z) > block.radius + e.radius) continue;
      this.touchEnemy(game, meta, e);
      if (!this.meta.has(block.id)) return;
    }
  }

  update(game: Game, dt: number): void {
    if (this.wall.state === 'broken') this.wall.t += dt;
    if (!this.snowman.present) {
      this.snowman.respawnT -= dt;
      if (this.snowman.respawnT <= 0) this.spawnSnowman();
    }
    for (let i = this.blocks.length - 1; i >= 0; i--) {
      const block = this.blocks[i];
      if (!block) continue;
      const meta = this.meta.get(block.id);
      if (!meta) {
        this.blocks.splice(i, 1);
        continue;
      }
      block.t += dt;
      if (block.kind === 'enemy') {
        const e = meta.enemy;
        if (!e || e.state !== 'frozen' || e.wavering) {
          this.removeBlockById(block.id);
          if (e && e.wavering) e.frost = 0;
          continue;
        }
        if (block.state !== 'slide' && !this.holdFrozen) meta.thawLeft -= dt;
        if (meta.thawLeft <= 1e-9) {
          this.thawEnemy(game, meta);
          continue;
        }
        block.left = clamp(meta.thawLeft / Math.max(1e-6, meta.thawTotal), 0, 1);
        if (block.state === 'rest') {
          block.vx = 0;
          block.vz = 0;
        }
      } else if (block.kind === 'sentinel') {
        if (block.state === 'rest') {
          const left = meta.wakeAt - this.time;
          if (left <= 1e-9) {
            block.left = 0;
            this.removeBlockById(block.id);
            this.onSentinelWake?.(game, block);
            continue;
          }
          block.left = clamp(left / RULE_TUNING.sentinel.wakeTime, 0, 1);
        }
      } else if (block.kind === 'snowman') {
        this.snowman.x = block.x;
        this.snowman.z = block.z;
        this.snowman.radius = block.radius;
        if (block.state === 'rest') {
          block.vx = 0;
          block.vz = 0;
        }
      }
      if (block.state === 'slide') {
        this.updateSlide(game, meta, dt);
      } else {
        block.vx = 0;
        block.vz = 0;
      }
    }
    for (let i = 0; i < this.blocks.length; i++) {
      const m = this.meta.get(this.blocks[i]!.id);
      if (m && m.justFrozen) m.justFrozen = false;
    }
    this.updateLaunchSpots(game);
  }

  private updateLaunchSpots(game: Game): void {
    let n = 0;
    const queen = this.findQueen(game);
    if (queen) {
      for (let i = 0; i < this.blocks.length; i++) {
        const block = this.blocks[i]!;
        if (block.kind !== 'sentinel' || block.state !== 'rest') continue;
        const dx = block.x - queen.x;
        const dz = block.z - queen.z;
        const d = Math.hypot(dx, dz);
        if (d < 1e-4) continue;
        const spot = (this.spotPool[n] ??= { id: 0, x: 0, z: 0 });
        spot.id = block.id;
        spot.x = block.x + (dx / d) * RULE_TUNING.sentinel.launchSpotDist;
        spot.z = block.z + (dz / d) * RULE_TUNING.sentinel.launchSpotDist;
        this.launchSpots[n++] = spot;
      }
    }
    this.launchSpots.length = n;
  }

  onStrike(game: Game, x: number, z: number, r: number, damage: number, hit: HitInfo): boolean {
    void damage;
    if (game.mode !== 'playing') return false;
    if (hit.dirX === 0 && hit.dirZ === 0) {
      this.lastStrikeCastId = hit.castId;
      this.lastStrikeX = x;
      this.lastStrikeZ = z;
    }
    let struck = false;
    for (let i = this.blocks.length - 1; i >= 0; i--) {
      const block = this.blocks[i]!;
      if (block.kind === 'enemy') continue;
      if (dist(x, z, block.x, block.z) > r + block.radius) continue;
      const meta = this.meta.get(block.id);
      if (!meta) continue;
      if (block.state !== 'rest') continue;
      const cfg = RULE_TUNING.block;
      if (block.kind === 'snowman') {
        if (hit.heroHit) {
          const hero = game.activeHero();
          let dx = 0;
          let dz = 1;
          if (hero) {
            dx = Math.sin(hero.yaw);
            dz = Math.cos(hero.yaw);
          }
          this.startSlide(game, meta, dx, dz);
          struck = true;
        } else {
          this.crackBlock(game, block, meta, false);
          struck = true;
        }
        continue;
      }
      const canCast = hit.castId === 0 || !meta.launchedBy.has(hit.castId);
      const oldEnough = this.time - meta.bornAt >= cfg.ageToLaunch - 1e-9;
      if (hit.heroHit && hit.heavy && canCast && oldEnough) {
        if (hit.castId !== 0) meta.launchedBy.add(hit.castId);
        this.launchFromHit(game, meta, hit);
        struck = true;
      } else {
        this.chipSentinel(game, block, meta, hit);
        struck = true;
      }
    }
    return struck;
  }

  raiseSentinels(game: Game, n: number, cx: number, cz: number): BlockView[] {
    const out: BlockView[] = [];
    const cfg = RULE_TUNING.sentinel;
    const count = Math.max(0, Math.floor(n));
    if (count === 0 || game.mode !== 'playing') return out;
    const hero = game.activeHero();
    const radius = cfg.radius;
    const placed: { x: number; z: number }[] = [];
    const ok = (x: number, z: number, checkLine: boolean): boolean => {
      if (!validGround(game, x, z, radius)) return false;
      const dHero = Math.hypot(x - hero.x, z - hero.z);
      if (dHero < cfg.minHeroDist) return false;
      for (let i = 0; i < placed.length; i++) {
        const p = placed[i]!;
        const d = Math.hypot(x - p.x, z - p.z);
        if (d < cfg.minSpacing) return false;
        if (checkLine) {
          const a1 = Math.atan2(p.x - cx, p.z - cz);
          const a2 = Math.atan2(x - cx, z - cz);
          if (Math.abs(wrapAngle(a1 - a2)) < cfg.minAngleGapDeg * DEG) return false;
          const pdx = p.x - hero.x;
          const pdz = p.z - hero.z;
          const cdx = x - hero.x;
          const cdz = z - hero.z;
          const pl = Math.hypot(pdx, pdz);
          const cl = Math.hypot(cdx, cdz);
          if (pl > 1e-3 && cl > 1e-3) {
            const dot = (pdx * cdx + pdz * cdz) / (pl * cl);
            if (dot > 0.2) {
              const cross = Math.abs(pdx * cdz - pdz * cdx) / pl;
              if (cross < radius * 2) return false;
            }
          }
        }
      }
      for (let i = 0; i < this.blocks.length; i++) {
        const b = this.blocks[i]!;
        if (b.kind === 'snowman') continue;
        if (Math.hypot(x - b.x, z - b.z) < radius + b.radius + 0.6) return false;
      }
      return true;
    };
    const tryPlace = (x: number, z: number, checkLine: boolean): boolean => {
      if (!ok(x, z, checkLine)) return false;
      placed.push({ x, z });
      return true;
    };
    const base = this.propRng() * Math.PI * 2;
    for (let k = 0; k < count; k++) {
      let spot: { x: number; z: number } | null = null;
      for (let attempt = 0; attempt < 160 && !spot; attempt++) {
        const ang =
          attempt < 48 ? base + (k / count) * Math.PI * 2 + (this.propRng() - 0.5) * 0.5 : this.propRng() * Math.PI * 2;
        const rr = cfg.minCentreDist + this.propRng() * (cfg.maxCentreDist - cfg.minCentreDist);
        const x = cx + Math.sin(ang) * rr;
        const z = cz + Math.cos(ang) * rr;
        if (tryPlace(x, z, true)) spot = { x, z };
      }
      if (!spot) {
        for (let attempt = 0; attempt < 96 && !spot; attempt++) {
          const ang = base + (k / count) * Math.PI * 2 + (attempt / 96) * Math.PI * 2;
          const rr = cfg.minCentreDist + this.propRng() * (cfg.maxCentreDist - cfg.minCentreDist);
          const x = cx + Math.sin(ang) * rr;
          const z = cz + Math.cos(ang) * rr;
          if (tryPlace(x, z, false)) spot = { x, z };
        }
      }
    }
    for (let i = 0; i < placed.length; i++) {
      const p = placed[i]!;
      const block: BlockView = {
        id: this.nextPropId--,
        kind: 'sentinel',
        enemyId: 0,
        x: p.x,
        z: p.z,
        radius,
        state: 'rest',
        vx: 0,
        vz: 0,
        t: 0,
        left: 1,
        cracks: 0,
        travelled: 0,
        hits: 0,
      };
      const meta = this.makeMeta(block, null, 0, this.time + cfg.wakeTime, false);
      this.blocks.push(block);
      this.meta.set(block.id, meta);
      out.push(block);
    }
    return out;
  }

  clearSentinels(game: Game): void {
    void game;
    for (let i = this.blocks.length - 1; i >= 0; i--) {
      const b = this.blocks[i]!;
      if (b.kind !== 'sentinel') continue;
      this.meta.delete(b.id);
      this.blocks.splice(i, 1);
    }
  }

  crumbleSentinels(game: Game): void {
    for (let i = this.blocks.length - 1; i >= 0; i--) {
      const b = this.blocks[i]!;
      if (b.kind === 'sentinel' && b.state === 'rest') this.crumble(game, b);
    }
  }

  clearAll(): void {
    this.blocks.length = 0;
    this.launchSpots.length = 0;
    this.meta.clear();
    this.snowman.present = false;
    this.snowman.respawnT = 0;
  }

  /** Returns the aim props for the snowman and the sentinels, reusing the same objects. */
  fillAimProps(
    game: Game,
    out: Array<{ id: number; x: number; z: number; radius: number; hoverY: number; reluctance: number }>,
    ability = false
  ): void {
    const hero = game.activeHero();
    const heavy = ability || nextHitHeavy(game);
    const queen = this.findQueen(game);
    for (let i = 0; i < this.blocks.length; i++) {
      const block = this.blocks[i]!;
      if (block.kind === 'enemy' || block.state !== 'rest') continue;
      if (block.kind === 'snowman') {
        if (!this.snowman.present) continue;
        const meta = this.meta.get(block.id);
        const prop = meta?.aimProp ?? {
          id: block.id,
          x: block.x,
          z: block.z,
          radius: block.radius,
          hoverY: RULE_TUNING.snowman.hoverY,
          reluctance: 0,
        };
        prop.x = block.x;
        prop.z = block.z;
        prop.radius = block.radius;
        prop.reluctance = 0;
        if (meta && !meta.aimProp) meta.aimProp = prop;
        out.push(prop);
        continue;
      }
      if (block.kind === 'sentinel') {
        const meta = this.meta.get(block.id);
        let reluctance = Infinity;
        if (queen && hero && !hero.down) {
          const sx = block.x - hero.x;
          const sz = block.z - hero.z;
          const sd = Math.hypot(sx, sz);
          const qx = queen.x - hero.x;
          const qz = queen.z - hero.z;
          const qd = Math.hypot(qx, qz);
          if (sd > 1e-3 && qd > sd) {
            const ang = Math.abs(wrapAngle(yawFromDir(qx, qz) - yawFromDir(sx, sz)));
            const sentToQueen = dist(block.x, block.z, queen.x, queen.z);
            if (
              ang <= RULE_TUNING.sentinel.autoDetectDegrees * DEG &&
              sentToQueen <= RULE_TUNING.sentinel.autoDetectRange
            ) {
              reluctance = heavy ? RULE_TUNING.sentinel.heavyReluctance : RULE_TUNING.sentinel.lightReluctance;
            }
          }
        }
        const prop = meta?.aimProp ?? {
          id: block.id,
          x: block.x,
          z: block.z,
          radius: block.radius,
          hoverY: RULE_TUNING.sentinel.hoverY,
          reluctance,
        };
        prop.x = block.x;
        prop.z = block.z;
        prop.radius = block.radius;
        prop.reluctance = reluctance;
        if (meta && !meta.aimProp) meta.aimProp = prop;
        out.push(prop);
      }
    }
  }

  blocksSpawn(x: number, z: number, radius: number): boolean {
    for (let i = 0; i < this.blocks.length; i++) {
      const b = this.blocks[i]!;
      if (b.state === 'slide') continue;
      if (dist(x, z, b.x, b.z) <= b.radius + radius + 0.25) return true;
    }
    return false;
  }

  enemyById(game: Game, id: number): EnemyState | null {
    return this.findEnemyById(game, id);
  }
}
