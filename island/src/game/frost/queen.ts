import { Vector3 } from 'three';
import type { TelegraphShape, TelegraphView } from '../../core/contracts.ts';
import type { BossState } from '../entities.ts';
import { makeAnim, setAnim } from '../entities.ts';
import type { Game } from '../sim.ts';
import { TUNING } from '../tuning.ts';
import type { BossDef } from '../stages/types.ts';
import { approachAngle, dist, mulberry32, yawFromDir } from '../util.ts';
import type { Rng } from '../util.ts';
import { cancelEnemyAttack, damageEnemy, damageHero, releaseToken, sfx, showDamageNumber } from '../combat.ts';
import { distToSegment } from '../../world/noise.ts';
import { QUEEN_TUNING } from './tuning-enemies.ts';
import {
  clearSentinels,
  crumbleSentinels,
  clearSigh,
  getFrostRule,
  onQueenStruck,
  onSentinelWake,
  raiseSentinels,
  startSigh,
} from './shared.ts';
import type { BlockView, QueenStruckKind } from './shared.ts';
import { SECOND_QUEEN } from '../second/tuning.ts';
import { FIRE_WARMTH } from '../../world/frost/layout.ts';

export interface WinterSpot {
  x: number;
  z: number;
  r: number;
}

/** Plain Long Winter state for the view: phase 0 off, 1 frosting over, 2 bites falling. */
export interface WinterView {
  t: number;
  dur: number;
  phase: number;
  spots: WinterSpot[];
}

export interface QueenBoss extends BossState {
  crown: number;
  winter: WinterView;
  staff01: number;
  eyes01: number;
}

interface WakeCast {
  active: boolean;
  x: number;
  z: number;
  dir: number;
  t: number;
  dur: number;
  views: (TelegraphView | null)[];
}

export interface QueenAliveState {
  rng: Rng;
  crown: number;
  crownBreakT: number;
  sentinelT: number;
  sighT: number;
  hushT: number;
  winterEveryT: number;
  winterActive: boolean;
  winterT: number;
  winterBitten: number;
  winterRadius: number;
  spotX: number[];
  spotZ: number[];
  summoned: number[];
  views: (TelegraphView | null)[];
  viewCount: number;
  wakeCasts: WakeCast[];
  snowTurn: number;
  lastAttack: string | null;
  staff: number;
  staffTarget: number;
  eyes: number;
  ox: number;
  oz: number;
  /** Second journey: attacks since she last called the storm. */
  sinceCall: number;
  unsubStruck: (() => void) | null;
  unsubWake: (() => void) | null;
  tmpVec: Vector3;
}

const queenStates = new WeakMap<BossState, QueenAliveState>();

function stateOf(b: BossState): QueenAliveState | null {
  return queenStates.get(b) ?? null;
}

export function queenStateOf(b: BossState): QueenAliveState | null {
  return stateOf(b);
}

function wrap(a: number): number {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function clearAttackViews(b: BossState, st: QueenAliveState): void {
  for (let i = 0; i < st.views.length; i++) {
    const v = st.views[i];
    if (v) {
      st.views[i] = null;
      v.destroy();
    }
  }
  st.viewCount = 0;
  b.telegraph = null;
}

function clearWakeCasts(st: QueenAliveState): void {
  for (let i = 0; i < st.wakeCasts.length; i++) {
    const c = st.wakeCasts[i]!;
    if (!c.active) continue;
    for (let k = 0; k < c.views.length; k++) {
      const v = c.views[k];
      if (v) {
        c.views[k] = null;
        v.destroy();
      }
    }
    c.active = false;
  }
}

function endWinter(b: QueenBoss, st: QueenAliveState): void {
  st.winterActive = false;
  st.winterT = 0;
  st.winterBitten = 0;
  b.winter.t = 0;
  b.winter.dur = 0;
  b.winter.phase = 0;
  for (let i = 0; i < b.winter.spots.length; i++) {
    b.winter.spots[i]!.r = 0;
  }
  st.staffTarget = 0;
}

function createQueenBossState(game: Game, x: number, z: number): BossState {
  const Q = QUEEN_TUNING;
  const h = game.activeHero();
  const yaw = yawFromDir(h.x - x, h.z - z);
  const scale = TUNING.visual.enemyScale;
  const b: QueenBoss = {
    id: game.nextId++,
    wild: 'frostQueen',
    name: 'Queen of Frostpeak',
    hp: Q.hp,
    maxHp: Q.hp,
    radius: Q.radius * scale,
    height: Q.height * scale,
    speed: Q.speed,
    armorFactor: 1,
    frontalDot: 0,
    rootImmune: true,
    carryImmune: true,
    x,
    y: 0,
    z,
    prevX: x,
    prevY: 0,
    prevZ: z,
    vx: 0,
    vz: 0,
    yaw,
    prevYaw: yaw,
    mark: null,
    markT: 0,
    burnT: 0,
    burnDps: 0,
    burnTick: 0,
    slowT: 0,
    slowFactor: 1,
    missT: 0,
    stunT: 0,
    wavering: false,
    waverUsed: true,
    waverT: 0,
    tameProgress: 0,
    graceT: Q.introTime,
    state: 'spawn',
    stateT: 0,
    attackKind: null,
    attackDir: yaw,
    attackX: x,
    attackZ: z,
    attackDone: false,
    telegraph: null,
    attackT: 0,
    attackDur: 0,
    attackSeq: 0,
    tokenHeld: false,
    aiT: 0,
    heroTauntT: 0,
    attackCd: 1.0,
    blinkCd: 0,
    hopPhase: 0,
    hopOffset: 0,
    chargeDist: 0,
    chargeHit: false,
    chargeMax: 0,
    applyStaggerT: 0,
    elite: false,
    pounceLeft: 0,
    anim: makeAnim(),
    flashSeq: 0,
    flashColor: 0xffffff,
    hitSeq: 0,
    hitDirX: 0,
    hitDirZ: 0,
    hitStrength: 0,
    isBoss: true,
    phase: 1,
    invulnT: Q.introTime,
    phaseShockDone: true,
    doubleLeft: 0,
    vineRadius: game.arenaRadius,
    vineTarget: game.arenaRadius,
    stormT: 0,
    stormSpawnT: 0,
    stormAngle: 0,
    stormHitDone: false,
    attackCount: 0,
    lastAttack: null,
    roots: [],
    stunnedFromWall: false,
    introT: 0,
    crown: Q.crown.plates,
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
    staff01: 0,
    eyes01: 0,
  };
  const wakeCasts: WakeCast[] = [];
  for (let i = 0; i < 6; i++) {
    wakeCasts.push({ active: false, x: 0, z: 0, dir: 0, t: 0, dur: 0, views: [null, null, null, null] });
  }
  const st: QueenAliveState = {
    rng: mulberry32(((game.seed + b.id * 6151) ^ 0x7f9e2a3) >>> 0),
    crown: Q.crown.plates,
    crownBreakT: 0,
    sentinelT: Q.sentinels.interval,
    sighT: 0,
    hushT: 0,
    winterEveryT: 0,
    winterActive: false,
    winterT: 0,
    winterBitten: 0,
    winterRadius: Q.winter.radius,
    spotX: [0, 0, 0],
    spotZ: [0, 0, 0],
    summoned: [],
    views: [null, null, null, null, null, null],
    viewCount: 0,
    wakeCasts,
    snowTurn: 0,
    lastAttack: null,
    staff: 0,
    staffTarget: 0,
    eyes: 0,
    ox: x,
    oz: z,
    sinceCall: 0,
    unsubStruck: null,
    unsubWake: null,
    tmpVec: new Vector3(),
  };
  queenStates.set(b, st);
  st.unsubStruck = onQueenStruck(game, (g: Game, kind: QueenStruckKind, x: number, z: number) => {
    if (g.boss === b) queenStruck(g, kind, x, z);
  });
  st.unsubWake = onSentinelWake(game, (g: Game, block: BlockView) => {
    if (g.boss === b) startWakeCast(g, b, st, block.x, block.z);
  });
  return b;
}

function addView(game: Game, b: BossState, st: QueenAliveState, shape: TelegraphShape): void {
  const i = st.viewCount;
  if (i >= st.views.length) return;
  const v = game.vfx.telegraph(shape, true);
  v.setProgress(0);
  st.views[i] = v;
  st.viewCount++;
  if (i === 0) b.telegraph = v;
}

function addLine(
  game: Game,
  b: BossState,
  st: QueenAliveState,
  ox: number,
  oz: number,
  dir: number,
  length: number,
  width: number
): void {
  addView(game, b, st, { kind: 'line', x: ox, z: oz, dir, length, width });
}

function beginLances(game: Game, b: BossState, st: QueenAliveState, yaw: number): void {
  const L = QUEEN_TUNING.lances;
  st.ox = b.x;
  st.oz = b.z;
  b.attackDir = yaw;
  b.yaw = yaw;
  b.attackKind = 'lances';
  st.staffTarget = 1;
  setAnim(b.anim, 'attack1', L.telegraph);
  for (let i = 0; i < L.count; i++) {
    const dir = yaw + (i - (L.count - 1) / 2) * L.spread;
    addLine(game, b, st, st.ox, st.oz, dir, L.length, L.width);
  }
}

function beginSnowflake(game: Game, b: BossState, st: QueenAliveState): void {
  const S = QUEEN_TUNING.snowflake;
  st.ox = b.x;
  st.oz = b.z;
  st.snowTurn = wrap(st.snowTurn + S.turn);
  b.attackDir = st.snowTurn;
  b.attackKind = 'snowflake';
  st.staffTarget = 1;
  setAnim(b.anim, 'attack2', S.telegraph);
  for (let i = 0; i < S.arms; i++) {
    const dir = st.snowTurn + (i / S.arms) * Math.PI * 2;
    addLine(game, b, st, st.ox, st.oz, dir, S.length, S.width);
  }
}

function beginSpin(game: Game, b: BossState, st: QueenAliveState): void {
  const P = QUEEN_TUNING.spin;
  st.ox = b.x;
  st.oz = b.z;
  b.attackDir = b.yaw;
  b.attackKind = 'spin';
  st.staffTarget = 1;
  setAnim(b.anim, 'attack3', P.telegraph);
  addView(game, b, st, { kind: 'circle', x: st.ox, z: st.oz, radius: P.radius });
}

function chooseAttack(b: BossState, st: QueenAliveState, d: number): string {
  const opts: string[] = ['lances', 'snowflake'];
  if (d <= QUEEN_TUNING.spin.triggerRange) opts.push('spin', 'spin');
  let pick = opts[Math.floor(st.rng() * opts.length) % opts.length]!;
  if (pick === st.lastAttack && opts.length > 1) {
    const alt =
      opts[(opts.indexOf(pick) + 1 + (Math.floor(st.rng() * (opts.length - 1)) % (opts.length - 1))) % opts.length];
    if (alt) pick = alt;
  }
  st.lastAttack = pick;
  return pick;
}

function startQueenAttack(game: Game, b: BossState, st: QueenAliveState, kind: string): void {
  const Q = QUEEN_TUNING;
  const h = game.activeHero();
  const yaw = yawFromDir(h.x - b.x, h.z - b.z);
  clearAttackViews(b, st);
  b.state = 'telegraph';
  b.attackT = 0;
  b.attackDone = false;
  b.attackSeq++;
  b.attackCount++;
  if (kind === 'lances') {
    b.attackDur = Q.lances.telegraph;
    beginLances(game, b, st, yaw);
  } else if (kind === 'snowflake') {
    b.attackDur = Q.snowflake.telegraph;
    beginSnowflake(game, b, st);
  } else {
    b.attackDur = Q.spin.telegraph;
    beginSpin(game, b, st);
  }
  sfx(game, 'warn', b.x, b.z, 0.7);
}

function heroInLine(
  x: number,
  z: number,
  ox: number,
  oz: number,
  dir: number,
  length: number,
  halfWidth: number
): boolean {
  const ex = ox + Math.sin(dir) * length;
  const ez = oz + Math.cos(dir) * length;
  return distToSegment(x, z, ox, oz, ex, ez).dist <= halfWidth;
}

function resolveQueenAttack(game: Game, b: BossState, st: QueenAliveState): void {
  const Q = QUEEN_TUNING;
  const kind = b.attackKind;
  const ox = st.ox;
  const oz = st.oz;
  const dir = b.attackDir;
  clearAttackViews(b, st);
  const h = game.activeHero();
  const hr = h.radius * 0.5;
  let hit = false;
  let damage = 0;
  let knockback = 0;
  let source = 'lances';
  const py = game.world.heightAt(ox, oz);
  if (kind === 'lances') {
    const L = Q.lances;
    damage = L.damage;
    knockback = L.knockback;
    source = 'lances';
    if (!h.down) {
      for (let i = 0; i < L.count; i++) {
        const d2 = dir + (i - (L.count - 1) / 2) * L.spread;
        if (heroInLine(h.x, h.z, ox, oz, d2, L.length, L.width * 0.5 + hr)) {
          hit = true;
          break;
        }
      }
    }
    for (let i = 0; i < L.count; i++) {
      const d2 = dir + (i - (L.count - 1) / 2) * L.spread;
      game.vfx.burst(
        'windBurst',
        {
          x: ox + Math.sin(d2) * L.length * 0.5,
          y: py + 0.7,
          z: oz + Math.cos(d2) * L.length * 0.5,
        } as never,
        { radius: 2.2, color: 0xbfe6ff }
      );
    }
    sfx(game, 'iceLaunch', ox, oz, 0.8, 1.05);
  } else if (kind === 'snowflake') {
    const S = Q.snowflake;
    damage = S.damage;
    knockback = S.knockback;
    source = 'snowflake';
    if (!h.down) {
      for (let i = 0; i < S.arms; i++) {
        const d2 = st.snowTurn + (i / S.arms) * Math.PI * 2;
        if (heroInLine(h.x, h.z, ox, oz, d2, S.length, S.width * 0.5 + hr)) {
          hit = true;
          break;
        }
      }
    }
    for (let i = 0; i < S.arms; i++) {
      const d2 = st.snowTurn + (i / S.arms) * Math.PI * 2;
      game.vfx.burst(
        'windBurst',
        {
          x: ox + Math.sin(d2) * S.length * 0.5,
          y: py + 0.6,
          z: oz + Math.cos(d2) * S.length * 0.5,
        } as never,
        { radius: 2.0, color: 0xd7f0ff }
      );
    }
    sfx(game, 'windCast', ox, oz, 0.85, 1.1);
  } else if (kind === 'spin') {
    const P = Q.spin;
    damage = P.damage;
    knockback = P.knockback;
    source = 'spin';
    if (!h.down && dist(h.x, h.z, ox, oz) <= P.radius + hr) hit = true;
    game.vfx.burst('windBurst', { x: ox, y: py + 0.8, z: oz } as never, { radius: P.radius, color: 0xcfeeff });
    game.vfx.burst('snowPuff', { x: ox, y: py + 0.3, z: oz } as never, { radius: P.radius * 0.9 });
    sfx(game, 'windCast', ox, oz, 0.9, 0.95);
    game.shake(0.25);
  }
  if (hit && !h.down) {
    const dx = h.x - ox;
    const dz = h.z - oz;
    const l = Math.hypot(dx, dz) || 1;
    damageHero(game, h, damage, source, {
      dirX: dx / l,
      dirZ: dz / l,
      knockback,
      attackerId: b.id,
    });
  }
  const rec = kind === 'lances' ? Q.lances.recovery : kind === 'snowflake' ? Q.snowflake.recovery : Q.spin.recovery;
  b.state = 'recovery';
  b.stateT = rec;
  b.attackKind = null;
  b.attackDone = true;
  st.staffTarget = 0;
  b.anim.name = null;
  b.anim.seq++;
}

// ---------------------------------------------------------------- Long Winter

function pickWinterSpots(game: Game, b: BossState, st: QueenAliveState): void {
  const W = QUEEN_TUNING.winter;
  const h = game.activeHero();
  const rng = st.rng;
  const cx = game.arenaCenterX;
  const cz = game.arenaCenterZ;
  const margin = W.radius * 0.55;

  // One warm circle within 8 m of the active hero.
  let x0 = h.x;
  let z0 = h.z;
  for (let i = 0; i < 16; i++) {
    const a = rng() * Math.PI * 2;
    const r = 3.6 + rng() * 2.6;
    const px = h.x + Math.sin(a) * r;
    const pz = h.z + Math.cos(a) * r;
    if (dist(px, pz, h.x, h.z) <= W.heroNearMax && game.world.isWalkable(px, pz) && game.withinArena(px, pz, margin)) {
      x0 = px;
      z0 = pz;
      break;
    }
  }
  st.spotX[0] = x0;
  st.spotZ[0] = z0;

  // The other two anywhere open in the court.
  for (let k = 1; k < W.spots; k++) {
    let px = cx;
    let pz = cz;
    let placed = false;
    for (let i = 0; i < 24 && !placed; i++) {
      const a = rng() * Math.PI * 2;
      const rad = game.arenaRadius * (0.3 + rng() * 0.45);
      const tx = cx + Math.sin(a) * rad;
      const tz = cz + Math.cos(a) * rad;
      if (!game.world.isWalkable(tx, tz) || !game.withinArena(tx, tz, margin)) continue;
      let ok = true;
      for (let j = 0; j < k; j++) {
        if (dist(tx, tz, st.spotX[j]!, st.spotZ[j]!) < W.radius * 1.25) ok = false;
      }
      if (!ok) continue;
      px = tx;
      pz = tz;
      placed = true;
    }
    st.spotX[k] = px;
    st.spotZ[k] = pz;
  }
}

interface StormCaller {
  mayCallStorm(): boolean;
  warnStorm(game: Game, seconds: number): void;
  callStorm(game: Game): void;
  breakStorm(game: Game): void;
  /** The fires, all burning again: the safe places of her Long Winter. */
  winterFires(game: Game): readonly { readonly x: number; readonly z: number }[];
}

/** The rule of the second journey, where she can call a blizzard. */
function stormOf(game: Game): StormCaller | null {
  const rule = game.rule as Partial<StormCaller> | null;
  return rule?.callStorm ? (rule as StormCaller) : null;
}

function startStormCall(game: Game, b: BossState, st: QueenAliveState, storm: StormCaller): void {
  clearAttackViews(b, st);
  b.state = 'telegraph';
  b.attackKind = 'stormCall';
  b.attackT = 0;
  b.attackDur = SECOND_QUEEN.call.telegraph;
  b.attackDone = false;
  b.attackSeq++;
  b.attackCount++;
  st.lastAttack = 'stormCall';
  st.sinceCall = 0;
  st.staffTarget = 1;
  if (!sentinelsStanding(game)) {
    raiseSentinels(game, QUEEN_TUNING.sentinels.phase1, b.x, b.z);
    st.sentinelT = QUEEN_TUNING.sentinels.interval;
  }
  storm.warnStorm(game, b.attackDur);
  setAnim(b.anim, 'cast', b.attackDur);
  sfx(game, 'bossRoar', b.x, b.z, 0.6, 1.3);
}

/** Ice struck her while she called: no storm, and she loses her balance. */
function breakStormCall(game: Game, b: BossState, st: QueenAliveState): void {
  const { brokenStun } = SECOND_QUEEN.call;
  stormOf(game)?.breakStorm(game);
  releaseToken(game, b);
  st.staffTarget = 0;
  b.state = 'stunned';
  b.stunT = brokenStun;
  b.attackKind = null;
  setAnim(b.anim, 'stun', brokenStun);
  st.tmpVec.set(b.x, game.world.heightAt(b.x, b.z) + 4.2, b.z);
  showDamageNumber(game, st.tmpVec, 'STORM BROKEN', 'crit');
}

function startWinter(game: Game, b: BossState, st: QueenAliveState): void {
  const Q = QUEEN_TUNING;
  const W = Q.winter;
  const qb = b as QueenBoss;
  if (b.state === 'telegraph' || b.state === 'recovery') {
    clearAttackViews(b, st);
    cancelEnemyAttack(game, b);
    b.attackKind = null;
    releaseToken(game, b);
  }
  crumbleSentinels(game);
  const fires = stormOf(game)?.winterFires(game);
  if (fires) {
    st.winterRadius = FIRE_WARMTH;
    fires.forEach((f, i) => {
      st.spotX[i] = f.x;
      st.spotZ[i] = f.z;
    });
  } else pickWinterSpots(game, b, st);
  st.winterActive = true;
  st.winterT = 0;
  st.winterBitten = 0;
  qb.winter.t = 0;
  qb.winter.dur = W.dur;
  qb.winter.phase = 1;
  for (let i = 0; i < W.spots; i++) {
    const s = qb.winter.spots[i]!;
    s.x = st.spotX[i]!;
    s.z = st.spotZ[i]!;
    s.r = st.winterRadius;
  }
  b.state = 'storm';
  b.attackKind = 'winter';
  b.attackT = 0;
  b.attackDone = false;
  b.attackSeq++;
  st.staffTarget = 1;
  st.winterEveryT = W.interval;
  setAnim(b.anim, 'cast', W.dur);
  sfx(game, 'windSigh', b.x, b.z, 0.75, 0.9);
  const py = game.world.heightAt(b.x, b.z);
  game.vfx.burst('windBurst', { x: b.x, y: py + 1.2, z: b.z } as never, { radius: 8, color: 0xcfe8ff });
  game.vfx.burst('snowPuff', { x: b.x, y: py + 0.4, z: b.z } as never, { radius: 7 });
  game.shake(0.25);
}

function updateWinter(game: Game, b: BossState, st: QueenAliveState, dt: number): void {
  const W = QUEEN_TUNING.winter;
  const qb = b as QueenBoss;
  st.winterT += dt;
  const t = st.winterT;
  qb.winter.t = Math.min(t, W.dur);
  qb.winter.phase = t < W.warnTime ? 1 : 2;
  const h = game.activeHero();
  const hr = h.radius * 0.5;
  let safe = false;
  for (let i = 0; i < W.spots; i++) {
    if (dist(h.x, h.z, st.spotX[i]!, st.spotZ[i]!) <= st.winterRadius + hr) {
      safe = true;
      break;
    }
  }
  while (st.winterBitten < 2 && t >= W.warnTime + st.winterBitten * W.biteGap) {
    const bite = st.winterBitten;
    st.winterBitten++;
    if (!safe && !h.down) {
      // The mercy invulnerability from our own previous bite ends with this one.
      if (h.invuln > 0 && h.invuln < 1 / 30) h.invuln = 0;
      const dx = h.x - b.x;
      const dz = h.z - b.z;
      const l = Math.hypot(dx, dz) || 1;
      damageHero(game, h, W.biteDamage, 'winterBite', {
        dirX: dx / l,
        dirZ: dz / l,
        knockback: 0.6,
        attackerId: b.id,
      });
    }
    const py = game.world.heightAt(b.x, b.z);
    game.vfx.burst('windBurst', { x: b.x, y: py + 1.0, z: b.z } as never, {
      radius: 6 + bite * 2,
      color: 0xdff2ff,
    });
    sfx(game, 'windSigh', b.x, b.z, 0.45, 1.15);
  }
  if (t >= W.dur) {
    endWinter(qb, st);
    b.state = 'recovery';
    b.stateT = W.recover;
    b.attackKind = null;
    b.anim.name = null;
    b.anim.seq++;
    b.attackCd = 0.4;
  }
}

// ---------------------------------------------------------------- sentinel wake lances

function startWakeCast(game: Game, b: BossState, st: QueenAliveState, x: number, z: number): void {
  const Wk = QUEEN_TUNING.wake;
  let cast: WakeCast | null = null;
  for (let i = 0; i < st.wakeCasts.length; i++) {
    if (!st.wakeCasts[i]!.active) {
      cast = st.wakeCasts[i]!;
      break;
    }
  }
  if (!cast) return;
  const h = game.activeHero();
  const aim = yawFromDir(h.x - x, h.z - z);
  cast.active = true;
  cast.x = x;
  cast.z = z;
  cast.dir = aim;
  cast.t = 0;
  cast.dur = Wk.telegraph;
  for (let k = 0; k < Wk.directions; k++) {
    const dir = aim + (k / Wk.directions) * Math.PI * 2;
    const v = game.vfx.telegraph({ kind: 'line', x, z, dir, length: Wk.length, width: Wk.width }, true);
    v.setProgress(0);
    cast.views[k] = v;
  }
  sfx(game, 'warn', x, z, 0.5, 1.2);
  void b;
}

function updateWakeCasts(game: Game, b: BossState, st: QueenAliveState, dt: number): void {
  const Wk = QUEEN_TUNING.wake;
  for (let i = 0; i < st.wakeCasts.length; i++) {
    const c = st.wakeCasts[i]!;
    if (!c.active) continue;
    c.t += dt;
    const prog = Math.min(1, c.t / c.dur);
    for (let k = 0; k < c.views.length; k++) c.views[k]?.setProgress(prog);
    if (c.t < c.dur) continue;
    c.active = false;
    const h = game.activeHero();
    const hr = h.radius * 0.5;
    let hit = false;
    if (!h.down) {
      for (let k = 0; k < Wk.directions; k++) {
        const dir = c.dir + (k / Wk.directions) * Math.PI * 2;
        if (heroInLine(h.x, h.z, c.x, c.z, dir, Wk.length, Wk.width * 0.5 + hr)) {
          hit = true;
          break;
        }
      }
    }
    const py = game.world.heightAt(c.x, c.z);
    for (let k = 0; k < Wk.directions; k++) {
      const dir = c.dir + (k / Wk.directions) * Math.PI * 2;
      const v = c.views[k];
      c.views[k] = null;
      v?.destroy();
      game.vfx.burst(
        'windBurst',
        {
          x: c.x + Math.sin(dir) * Wk.length * 0.5,
          y: py + 0.6,
          z: c.z + Math.cos(dir) * Wk.length * 0.5,
        } as never,
        { radius: 1.8, color: 0xbfe6ff }
      );
    }
    sfx(game, 'iceLaunch', c.x, c.z, 0.65, 1.15);
    if (hit && !h.down) {
      const dx = h.x - c.x;
      const dz = h.z - c.z;
      const l = Math.hypot(dx, dz) || 1;
      damageHero(game, h, Wk.damage, 'sentinelLance', {
        dirX: dx / l,
        dirZ: dz / l,
        knockback: Wk.knockback,
        attackerId: b.id,
      });
    }
  }
}

// ---------------------------------------------------------------- crown, phases, summons

function sentinelsStanding(game: Game): boolean {
  const rule = getFrostRule(game);
  const blocks = rule?.blocks;
  if (!blocks) return false;
  for (let i = 0; i < blocks.length; i++) {
    if (blocks[i]!.kind === 'sentinel') return true;
  }
  return false;
}

function clearSummoned(game: Game, st: QueenAliveState): void {
  for (let k = 0; k < st.summoned.length; k++) {
    const id = st.summoned[k]!;
    for (let i = game.enemies.length - 1; i >= 0; i--) {
      const e = game.enemies[i]!;
      if (e.id !== id || e.isBoss) continue;
      cancelEnemyAttack(game, e);
      e.state = 'dead';
      game.enemies.splice(i, 1);
    }
  }
  st.summoned.length = 0;
}

function summonedAlive(game: Game, st: QueenAliveState): number {
  let n = 0;
  for (let k = 0; k < st.summoned.length; k++) {
    const id = st.summoned[k]!;
    for (let i = 0; i < game.enemies.length; i++) {
      const e = game.enemies[i]!;
      if (e.id === id && e.state !== 'dead' && e.state !== 'purified') {
        n++;
        break;
      }
    }
  }
  return n;
}

function summonHushowls(game: Game, b: BossState, st: QueenAliveState): void {
  const H = QUEEN_TUNING.hushowls;
  clearSummoned(game, st);
  for (let i = 0; i < H.count; i++) {
    const a = b.yaw + Math.PI + (i === 0 ? -0.6 : 0.6);
    const dx = Math.sin(a) * 6;
    const dz = Math.cos(a) * 6;
    game.moveEntity(b.x, b.z, dx, dz, 0.6);
    let sx = game.moveResX;
    let sz = game.moveResZ;
    if (!game.world.isWalkable(sx, sz)) {
      game.moveEntity(b.x, b.z, -dx, -dz, 0.6);
      sx = game.moveResX;
      sz = game.moveResZ;
    }
    const owl = game.spawnEnemy('hushowl', sx, sz);
    st.summoned.push(owl.id);
  }
  st.hushT = H.resummon;
}

function startQueenPhase(game: Game, b: BossState, nextPhase: 2 | 3): void {
  const Q = QUEEN_TUNING;
  const st = stateOf(b);
  if (!st) return;
  const qb = b as QueenBoss;
  clearAttackViews(b, st);
  cancelEnemyAttack(game, b);
  releaseToken(game, b);
  if (st.winterActive) endWinter(qb, st);
  if (b.attackKind === 'stormCall') stormOf(game)?.breakStorm(game);
  b.phase = nextPhase;
  b.state = 'phase';
  b.stateT = Q.transitionTime;
  b.invulnT = Q.transitionTime + 0.2;
  b.attackT = 0;
  b.attackDur = 0.6;
  b.attackKind = 'phaseChange';
  b.attackSeq++;
  b.attackDone = false;
  st.staffTarget = 0;
  setAnim(b.anim, 'windup', 0.6);
  sfx(game, 'bossPhase', b.x, b.z, 1);
  sfx(game, 'bossRoar', b.x, b.z, 0.8, 1.15);
  game.shake(0.5);
  game.slowmoT = Math.max(game.slowmoT, Q.phaseSlowmo);
  b.flashSeq++;
  b.flashColor = 0xffffff;
  game.stage?.punchZoom(0.2);
  const py = game.world.heightAt(b.x, b.z);
  game.vfx.burst('lightBurst', { x: b.x, y: py + 2.4, z: b.z } as never, { radius: 7, color: 0xdff2ff });
  game.vfx.burst('windBurst', { x: b.x, y: py + 1.5, z: b.z } as never, { radius: 6 });
  game.vfx.burst('snowPuff', { x: b.x, y: py + 0.4, z: b.z } as never, { radius: 5 });
  if (nextPhase === 2) {
    st.sighT = Q.sigh.interval;
    st.hushT = 0;
    summonHushowls(game, b, st);
  } else {
    st.winterEveryT = Q.winter.firstDelay;
  }
}

function breakCrown(game: Game, b: BossState, st: QueenAliveState): void {
  const Q = QUEEN_TUNING;
  const C = Q.crown;
  const qb = b as QueenBoss;
  clearAttackViews(b, st);
  cancelEnemyAttack(game, b);
  releaseToken(game, b);
  if (st.winterActive) {
    endWinter(qb, st);
    st.winterEveryT = Q.winter.interval;
  }
  st.crownBreakT = C.bonusTime;
  b.state = 'stunned';
  b.stunT = C.stun;
  b.stateT = 0;
  b.attackKind = null;
  st.staffTarget = 0;
  setAnim(b.anim, 'stun', C.stun);
  const py = game.world.heightAt(b.x, b.z);
  game.vfx.burst('lightBurst', { x: b.x, y: py + 2.6, z: b.z } as never, { radius: 4, color: 0xe8f6ff });
  game.vfx.burst('iceShatter', { x: b.x, y: py + 2.8, z: b.z } as never, { radius: 2.4 });
  sfx(game, 'iceShatter', b.x, b.z, 0.9);
  sfx(game, 'bossRoar', b.x, b.z, 0.5, 1.45);
  game.shake(0.45);
  game.stage?.punchZoom(0.14);
  st.tmpVec.set(b.x, py + 4.2, b.z);
  showDamageNumber(game, st.tmpVec, 'CROWN BREAK', 'crit');
}

/** Ice breaking on her is the biggest hit of the fight: she reels, the picture stops for a blink and jolts. */
function smashEffects(game: Game, b: BossState, st: QueenAliveState, x: number, z: number): void {
  const l = Math.hypot(b.x - x, b.z - z) || 1;
  const dx = (b.x - x) / l;
  const dz = (b.z - z) / l;
  b.hitSeq++;
  b.hitDirX = dx;
  b.hitDirZ = dz;
  b.hitStrength = 1.7;
  const py = game.world.heightAt(b.x, b.z);
  st.tmpVec.set(b.x - dx * b.radius, py + 1.5, b.z - dz * b.radius);
  game.vfx.burst('hit', st.tmpVec, { scale: 2.2, color: 0x9fe4ff, dir: Math.atan2(dx, dz) });
  game.vfx.burst('iceShatter', st.tmpVec, { radius: 3 });
  st.tmpVec.y = py + 0.3;
  game.vfx.burst('snowPuff', st.tmpVec, { radius: 3.6 });
  sfx(game, 'iceShatter', b.x, b.z, 1, 0.78);
  sfx(game, 'earthSlam', b.x, b.z, 0.9, 0.85);
  sfx(game, 'hitHeavy', b.x, b.z, 1, 0.8);
  game.queueImpact(dx, dz, 1.3, 0.6, 140);
  game.stage?.punchZoom(0.1);
}

/** Called by the frost rule through onQueenStruck when a sliding block reaches her. */
export function queenStruck(game: Game, kind: QueenStruckKind, x?: number, z?: number): void {
  const Q = QUEEN_TUNING;
  let b: BossState | null = null;
  if (game.boss && (game.boss.wild as string) === 'frostQueen') b = game.boss;
  else {
    for (let i = 0; i < game.enemies.length; i++) {
      const e = game.enemies[i]!;
      if (e.isBoss && (e.wild as string) === 'frostQueen') {
        b = e as BossState;
        break;
      }
    }
  }
  if (!b) return;
  const st = stateOf(b);
  if (!st) return;
  if (game.mode !== 'playing') return;
  if (b.state === 'purified' || b.state === 'dead') return;
  if (b.invulnT > 0 || b.state === 'phase') return;
  if (st.crown <= 0) return;
  const calling = b.attackKind === 'stormCall';
  st.crown--;
  (b as QueenBoss).crown = st.crown;
  const dealt = damageEnemy(game, b, Q.crown.blockDamage, null, kind === 'sentinel' ? 'sentinelBlock' : 'slidingBlock');
  if (dealt > 0) smashEffects(game, b, st, x ?? b.x, z ?? b.z);
  if ((b.state as string) === 'purified' || (b.state as string) === 'dead') return;
  if (calling) breakStormCall(game, b, st);
  if (st.crown <= 0) breakCrown(game, b, st);
}

function queenDamageFactor(_game: Game, b: BossState): number {
  const st = stateOf(b);
  return st && st.crownBreakT > 0 ? QUEEN_TUNING.crown.bonusFactor : 1;
}

// ---------------------------------------------------------------- movement and main update

function faceHero(game: Game, b: BossState, dt: number, rate: number): void {
  const h = game.activeHero();
  const want = yawFromDir(h.x - b.x, h.z - b.z);
  b.yaw = approachAngle(b.yaw, want, rate * dt);
}

function driftQueen(game: Game, b: BossState, dt: number, mul: number): void {
  const Q = QUEEN_TUNING;
  const h = game.activeHero();
  const dx = h.x - b.x;
  const dz = h.z - b.z;
  const d = Math.hypot(dx, dz) || 1;
  let mx: number;
  let mz: number;
  if (d > Q.keepMax) {
    mx = dx / d;
    mz = dz / d;
  } else if (d < Q.keepMin) {
    mx = -dx / d;
    mz = -dz / d;
  } else {
    const side = b.id % 2 === 0 ? 1 : -1;
    mx = (-dz / d) * side * 0.55;
    mz = (dx / d) * side * 0.55;
  }
  const step = b.speed * mul * dt;
  const ox = b.x;
  const oz = b.z;
  game.moveEntity(ox, oz, mx * step, mz * step, b.radius);
  b.x = game.moveResX;
  b.z = game.moveResZ;
  if (Math.hypot(b.x - ox, b.z - oz) >= step * 0.3) return;
  // Slide along instead of pressing into an obstacle or the arena ring.
  game.moveEntity(b.x, b.z, -mz * step, mx * step, b.radius);
  if (Math.hypot(game.moveResX - b.x, game.moveResZ - b.z) >= step * 0.3) {
    b.x = game.moveResX;
    b.z = game.moveResZ;
    return;
  }
  game.moveEntity(b.x, b.z, -mx * step, -mz * step, b.radius);
  if (Math.hypot(game.moveResX - b.x, game.moveResZ - b.z) >= step * 0.3) {
    b.x = game.moveResX;
    b.z = game.moveResZ;
    return;
  }
  // Last resort: drift towards the middle of the court.
  const cx = game.arenaCenterX - b.x;
  const cz = game.arenaCenterZ - b.z;
  const cl = Math.hypot(cx, cz) || 1;
  game.moveEntity(b.x, b.z, (cx / cl) * step, (cz / cl) * step, b.radius);
  b.x = game.moveResX;
  b.z = game.moveResZ;
}

function updateQueenBoss(game: Game, b: BossState, dt: number): void {
  const Q = QUEEN_TUNING;
  const st = queenStates.get(b);
  if (!st) return;
  const qb = b as QueenBoss;

  if (b.state === 'purified' || b.state === 'dead') {
    clearAttackViews(b, st);
    clearWakeCasts(st);
    if (st.winterActive) endWinter(qb, st);
    st.staffTarget = 0;
    st.eyes += (1 - st.eyes) * Math.min(1, dt * 3);
    qb.staff01 += (0 - qb.staff01) * Math.min(1, dt * 6);
    qb.eyes01 = Math.max(0, Math.min(1, st.eyes));
    return;
  }

  if (b.invulnT > 0) b.invulnT = Math.max(0, b.invulnT - dt);
  if (st.crownBreakT > 0) {
    st.crownBreakT = Math.max(0, st.crownBreakT - dt);
    if (st.crownBreakT <= 0) {
      st.crown = Q.crown.plates;
      qb.crown = st.crown;
    }
  }

  // View state easing.
  st.staff += (st.staffTarget - st.staff) * Math.min(1, dt * 6);
  qb.staff01 = Math.max(0, Math.min(1, st.staff));
  qb.eyes01 = Math.max(0, Math.min(1, st.eyes));
  qb.crown = st.crown;

  updateWakeCasts(game, b, st, dt);

  if (b.state === 'spawn' || b.state === 'circle') {
    if (b.graceT > 0) {
      faceHero(game, b, dt, 2.2);
      return;
    }
    b.state = 'idle';
    b.anim.name = null;
    b.anim.seq++;
  }

  if (b.state !== 'stunned') {
    if (st.sentinelT > 0) st.sentinelT = Math.max(0, st.sentinelT - dt);
    if (b.phase >= 2) {
      if (st.sighT > 0) st.sighT = Math.max(0, st.sighT - dt);
      if (st.hushT > 0) st.hushT = Math.max(0, st.hushT - dt);
    }
    if (b.phase === 3 && !st.winterActive && st.winterEveryT > 0) {
      st.winterEveryT = Math.max(0, st.winterEveryT - dt);
    }
  }

  if (b.hp > 0 && b.state !== 'phase' && b.state !== 'stunned') {
    const ratio = b.hp / b.maxHp;
    if (b.phase === 1 && ratio <= Q.phase2At) startQueenPhase(game, b, 2);
    else if (b.phase === 2 && ratio <= Q.phase3At) startQueenPhase(game, b, 3);
  }

  if (b.phase >= 2 && st.hushT <= 0 && summonedAlive(game, st) === 0) {
    summonHushowls(game, b, st);
  }

  if (b.phase === 3 && !st.winterActive && st.winterEveryT <= 0) {
    if (b.state === 'idle' || b.state === 'telegraph' || b.state === 'recovery') {
      startWinter(game, b, st);
    }
  }

  if (b.state === 'phase') {
    b.stateT -= dt;
    if (b.stateT <= 0) {
      b.state = 'idle';
      b.attackKind = null;
      b.attackCd = 0.4;
      b.anim.name = null;
      b.anim.seq++;
    }
    return;
  }

  if (b.state === 'stunned') {
    b.stunT -= dt;
    if (b.stunT <= 0) {
      b.stunT = 0;
      releaseToken(game, b);
      b.state = 'idle';
      b.stunnedFromWall = false;
      b.attackKind = null;
      b.attackCd = 0.4;
      b.anim.name = null;
      b.anim.seq++;
    }
    return;
  }

  if (b.state === 'storm') {
    faceHero(game, b, dt, 1.6);
    driftQueen(game, b, dt, 0.45);
    updateWinter(game, b, st, dt);
    return;
  }

  if (b.state === 'telegraph') {
    b.attackT += dt;
    const prog = Math.min(1, b.attackT / b.attackDur);
    for (let i = 0; i < st.viewCount; i++) st.views[i]?.setProgress(prog);
    if (b.attackKind === 'stormCall') {
      if (prog < 1) return;
      stormOf(game)?.callStorm(game);
      game.shake(0.35);
      b.state = 'recovery';
      b.stateT = SECOND_QUEEN.call.recovery;
      b.attackKind = null;
      st.staffTarget = 0;
      b.anim.name = null;
      b.anim.seq++;
      return;
    }
    if (b.attackT >= b.attackDur) resolveQueenAttack(game, b, st);
    return;
  }

  if (b.state === 'recovery') {
    b.stateT -= dt;
    if (b.stateT <= 0) {
      releaseToken(game, b);
      b.state = 'idle';
      b.attackKind = null;
      b.anim.name = null;
      b.anim.seq++;
      const gap = Q.attackCooldown * (b.phase === 3 ? Q.phase3GapFactor : 1);
      b.attackCd = gap;
    }
    return;
  }

  // idle
  const h = game.activeHero();
  const dx = h.x - b.x;
  const dz = h.z - b.z;
  const d = Math.hypot(dx, dz) || 1;
  faceHero(game, b, dt, 2.6);
  driftQueen(game, b, dt, 1);
  if (b.attackCd > 0) b.attackCd -= dt;
  b.vx = 0;
  b.vz = 0;

  if (st.sentinelT <= 0 && !st.winterActive && !sentinelsStanding(game)) {
    const n = b.phase === 1 ? Q.sentinels.phase1 : Q.sentinels.later;
    raiseSentinels(game, n, b.x, b.z);
    st.sentinelT = Q.sentinels.interval;
  }

  if (b.phase >= 2 && st.sighT <= 0 && !st.winterActive) {
    const l = d || 1;
    startSigh(game, dx / l, dz / l);
    st.sighT = Q.sigh.interval;
  }

  if (b.attackCd <= 0 && !st.winterActive) {
    if (!b.tokenHeld) {
      if (!game.requestToken(b)) {
        b.attackCd = 0.12;
        return;
      }
    }
    const storm = stormOf(game);
    if (storm && st.crown > 0 && ++st.sinceCall > SECOND_QUEEN.call.every && storm.mayCallStorm()) {
      startStormCall(game, b, st, storm);
      return;
    }
    const kind = chooseAttack(b, st, d);
    startQueenAttack(game, b, st, kind);
  }
}

// ---------------------------------------------------------------- freed and dispose

function stopQueenLeftovers(game: Game, b: BossState, st: QueenAliveState, removeSummons: boolean): void {
  clearAttackViews(b, st);
  clearWakeCasts(st);
  cancelEnemyAttack(game, b);
  releaseToken(game, b);
  const qb = b as QueenBoss;
  if (st.winterActive) endWinter(qb, st);
  qb.winter.t = 0;
  qb.winter.dur = 0;
  qb.winter.phase = 0;
  for (let i = 0; i < qb.winter.spots.length; i++) qb.winter.spots[i]!.r = 0;
  clearSentinels(game);
  clearSigh(game);
  if (removeSummons) clearSummoned(game, st);
  else st.summoned.length = 0;
  st.staff = 0;
  st.staffTarget = 0;
  qb.staff01 = 0;
}

function onQueenFreed(game: Game, b: BossState): void {
  const st = queenStates.get(b);
  if (!st) return;
  stopQueenLeftovers(game, b, st, true);
  st.sentinelT = QUEEN_TUNING.sentinels.interval;
  st.sighT = 0;
  st.hushT = 0;
  st.winterEveryT = 0;
  st.crownBreakT = 0;
  st.crown = QUEEN_TUNING.crown.plates;
  (b as QueenBoss).crown = st.crown;
  b.stunT = 0;
  if (st.unsubStruck) {
    st.unsubStruck();
    st.unsubStruck = null;
  }
  if (st.unsubWake) {
    st.unsubWake();
    st.unsubWake = null;
  }
}

function disposeQueen(game: Game): void {
  const seen = new Set<BossState>();
  const list: (BossState | null)[] = [game.boss, ...(game.enemies as BossState[])];
  let clearRule = false;
  for (const b of list) {
    if (!b || seen.has(b)) continue;
    seen.add(b);
    if ((b.wild as string) !== 'frostQueen') continue;
    const st = queenStates.get(b);
    if (st) {
      stopQueenLeftovers(game, b, st, true);
      if (st.unsubStruck) {
        st.unsubStruck();
        st.unsubStruck = null;
      }
      if (st.unsubWake) {
        st.unsubWake();
        st.unsubWake = null;
      }
      st.sentinelT = QUEEN_TUNING.sentinels.interval;
      st.crownBreakT = 0;
      st.crown = QUEEN_TUNING.crown.plates;
      (b as QueenBoss).crown = st.crown;
      clearRule = true;
    }
    if (b.telegraph) {
      b.telegraph.destroy();
      b.telegraph = null;
    }
    const qb = b as QueenBoss;
    qb.winter.t = 0;
    qb.winter.dur = 0;
    qb.winter.phase = 0;
    for (let i = 0; i < qb.winter.spots.length; i++) qb.winter.spots[i]!.r = 0;
    qb.staff01 = 0;
  }
  if (clearRule) {
    clearSentinels(game);
    clearSigh(game);
  }
}

export const FROST_QUEEN: BossDef = {
  id: 'frostQueen',
  name: 'Queen of Frostpeak',
  subtitle: 'Free the heart of the peak',
  portrait: './ui/frostQueen.webp',
  steadfast: true,
  create: createQueenBossState,
  update: updateQueenBoss,
  damageFactor: queenDamageFactor,
  plates(boss: BossState): { left: number; total: number } {
    const st = queenStates.get(boss);
    return {
      left: st ? st.crown : ((boss as QueenBoss).crown ?? QUEEN_TUNING.crown.plates),
      total: QUEEN_TUNING.crown.plates,
    };
  },
  startPhase(game: Game, b: BossState, phase: 2 | 3): void {
    if (b.state === 'purified' || b.state === 'dead' || b.state === 'phase') return;
    if (b.phase >= phase) return;
    const ratio = b.hp / b.maxHp;
    const at = phase === 2 ? QUEEN_TUNING.phase2At : QUEEN_TUNING.phase3At;
    if (b.hp > 0 && ratio <= at) startQueenPhase(game, b, phase);
  },
  onFreed(game: Game, b: BossState): void {
    onQueenFreed(game, b);
  },
  dispose(game: Game): void {
    disposeQueen(game);
  },
};

export const SECOND_FROST_QUEEN: BossDef = {
  ...FROST_QUEEN,
  subtitle: 'She calls the storm down on every fire',
  create(game, x, z) {
    const b = createQueenBossState(game, x, z);
    b.maxHp = b.hp = Math.round(b.maxHp * SECOND_QUEEN.hpMul);
    return b;
  },
};
