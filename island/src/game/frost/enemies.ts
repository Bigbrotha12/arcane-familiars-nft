import type { TelegraphView } from '../../core/contracts.ts';
import type { EnemyState } from '../entities.ts';
import { setAnim } from '../entities.ts';
import type { Game } from '../sim.ts';
import { PLAYABLES, TUNING } from '../tuning.ts';
import type { WildBehaviour } from '../stages/types.ts';
import { ENEMY_COLORS, faceTarget, moveEnemy, registerWild, startEnemyTelegraph } from '../enemies.ts';
import { damageHero, releaseToken, sfx } from '../combat.ts';
import { angleDiff, dist, dist2, mulberry32, yawFromDir } from '../util.ts';
import type { Rng } from '../util.ts';
import { freezeEnemy } from './shared.ts';
import { heroSeenAt } from '../senses.ts';
import { frostLureAt } from './kits.ts';
import { registerAlly } from '../assist.ts';
import { FROST_ALLY_BEHAVIOURS } from './allies.ts';

const HUSH_RISE = 3.4;
const HUSH_MAX_UP = 2.2;
const HUSH_REBUILD = 0.06;
const BALL_GROW_FROM = 0.35;
const BALL_MAX = 0.8;
const BALL_START_OFFSET = 0.75;

interface FrostEnemyState {
  rng: Rng;
  kind: 'glinthare' | 'hushowl' | 'mammoss' | null;
  tx: number;
  tz: number;
  // Glinthare
  gx: number[];
  gz: number[];
  gT: number;
  gStage: number;
  gViews: (TelegraphView | null)[];
  gRaw1: (() => void) | null;
  gV1Done: boolean;
  // Hushowl
  hT: number;
  hUpDur: number;
  hLocked: boolean;
  hShadowX: number;
  hShadowZ: number;
  hRebuildT: number;
  // Mammoss
  ballActive: boolean;
  ballX: number;
  ballZ: number;
  ballDir: number;
  ballTravelled: number;
  ballMax: number;
  ballHitHero: boolean;
  ballFxT: number;
  ballFakeId: number;
  /** The ball rolls back at its own Mammoss. */
  ballHome: boolean;
  ballTurned: boolean;
  /** Casts that already turned this ball. */
  ballCasts: Set<number>;
  ballView: MammossBallView;
}

export interface MammossBallView {
  active: boolean;
  /** A hero has turned it: it no longer hurts the heroes. */
  turned?: boolean;
  x: number;
  z: number;
  dir: number;
  travelled: number;
  radius: number;
}

const enemyStates = new WeakMap<EnemyState, FrostEnemyState>();
/** Mammosses with a ball on the way, so it melts even when theirs is the state that no longer updates. */
const rollers = new WeakMap<Game, EnemyState[]>();

function stateOf(game: Game, e: EnemyState): FrostEnemyState {
  let s = enemyStates.get(e);
  if (!s) {
    s = {
      rng: mulberry32(((game.seed + e.id * 7919) ^ 0x51f15e5) >>> 0),
      kind: null,
      tx: 0,
      tz: 0,
      gx: [0, 0, 0],
      gz: [0, 0, 0],
      gT: 0,
      gStage: 0,
      gViews: [null, null, null],
      gRaw1: null,
      gV1Done: false,
      hT: 0,
      hUpDur: 0,
      hLocked: false,
      hShadowX: 0,
      hShadowZ: 0,
      hRebuildT: 0,
      ballActive: false,
      ballX: 0,
      ballZ: 0,
      ballDir: 0,
      ballTravelled: 0,
      ballMax: 0,
      ballHitHero: false,
      ballFxT: 0,
      ballFakeId: -(100000 + e.id),
      ballHome: false,
      ballTurned: false,
      ballCasts: new Set(),
      ballView: { active: false, turned: false, x: 0, z: 0, dir: 0, travelled: 0, radius: 0 },
    };
    enemyStates.set(e, s);
  }
  return s;
}

function cooldownJitter(rng: Rng): number {
  return 0.85 + rng() * 0.35;
}

/** Active hero, the snow hare luring nearby enemies, or the assist an enemy is distracted by. */
function readTarget(game: Game, e: EnemyState, st: FrostEnemyState): void {
  const lure = frostLureAt(game, e.x, e.z);
  if (lure) {
    st.tx = lure.x;
    st.tz = lure.z;
    return;
  }
  if (e.aiT > 0 && game.assists.length > 0) {
    let best = dist(e.x, e.z, game.assists[0]!.x, game.assists[0]!.z);
    let pick = game.assists[0]!;
    for (let i = 1; i < game.assists.length; i++) {
      const a = game.assists[i]!;
      const d = dist(e.x, e.z, a.x, a.z);
      if (d < best) {
        best = d;
        pick = a;
      }
    }
    st.tx = pick.x;
    st.tz = pick.z;
    return;
  }
  const seen = heroSeenAt(game);
  st.tx = seen.x;
  st.tz = seen.z;
}

function spotOk(game: Game, x: number, z: number): boolean {
  return game.world.isWalkable(x, z) && game.withinArena(x, z, 0.3);
}

/** Pulls a landing spot towards the anchor until it is on walkable arena ground. */
function placeSpot(game: Game, st: FrostEnemyState, ax: number, az: number, x: number, z: number): void {
  for (let k = 0; k < 4; k++) {
    const f = k === 0 ? 1 : k === 1 ? 0.6 : k === 2 ? 0.3 : 0;
    const px = ax + (x - ax) * f;
    const pz = az + (z - az) * f;
    if (spotOk(game, px, pz)) {
      st.tx = px;
      st.tz = pz;
      return;
    }
  }
  st.tx = ax;
  st.tz = az;
}

// ---------------------------------------------------------------- Glinthare

function clearBoundViews(e: EnemyState, st: FrostEnemyState): void {
  const v1 = st.gViews[0];
  for (let i = 0; i < st.gViews.length; i++) {
    const v = st.gViews[i];
    st.gViews[i] = null;
    if (v) v.destroy();
  }
  st.gRaw1 = null;
  st.gV1Done = true;
  if (e.telegraph && e.telegraph === v1) e.telegraph = null;
}

function startBound(game: Game, e: EnemyState, st: FrostEnemyState, hx: number, hz: number): void {
  const T = TUNING.enemies.glinthare;
  const dx = hx - e.x;
  const dz = hz - e.z;
  const d = Math.hypot(dx, dz) || 1;
  const ux = dx / d;
  const uz = dz / d;
  const nx = -uz;
  const nz = ux;
  const reach = Math.min(3.2, Math.max(0.8, d - 0.4));
  const off = 1.1;
  // Zigzag towards the target: left, right, then the target itself.
  placeSpot(game, st, hx, hz, hx - ux * reach + nx * off, hz - uz * reach + nz * off);
  st.gx[0] = st.tx;
  st.gz[0] = st.tz;
  placeSpot(game, st, hx, hz, hx - ux * reach * 0.5 - nx * off, hz - uz * reach * 0.5 - nz * off);
  st.gx[1] = st.tx;
  st.gz[1] = st.tz;
  placeSpot(game, st, hx, hz, hx, hz);
  st.gx[2] = st.tx;
  st.gz[2] = st.tz;

  const v1 = game.vfx.telegraph({ kind: 'circle', x: st.gx[0]!, z: st.gz[0]!, radius: T.boundRadius }, true);
  v1.setProgress(0);
  const v2 = game.vfx.telegraph({ kind: 'circle', x: st.gx[1]!, z: st.gz[1]!, radius: T.boundRadius }, true);
  v2.setProgress(0);
  const v3 = game.vfx.telegraph({ kind: 'circle', x: st.gx[2]!, z: st.gz[2]!, radius: T.boundRadius }, true);
  v3.setProgress(0);
  st.gViews[0] = v1;
  st.gViews[1] = v2;
  st.gViews[2] = v3;
  st.gV1Done = false;
  // Cancelling the attack destroys e.telegraph; that must take the other two warnings with it.
  const raw1 = v1.destroy.bind(v1);
  st.gRaw1 = raw1;
  v1.destroy = () => {
    if (!st.gV1Done) {
      st.gV1Done = true;
      raw1();
    }
    for (let i = 1; i < st.gViews.length; i++) {
      const v = st.gViews[i];
      if (v) {
        st.gViews[i] = null;
        v.destroy();
      }
    }
    if (e.telegraph === v1) e.telegraph = null;
  };
  e.telegraph = v1;
  e.state = 'charge';
  e.attackKind = 'bound';
  e.attackT = 0;
  e.attackSeq++;
  e.attackDir = yawFromDir(dx, dz);
  e.chargeDist = 0;
  e.chargeMax = T.boundTelegraph + T.boundGap * 2;
  e.chargeHit = false;
  st.gT = 0;
  st.gStage = 0;
  setAnim(e.anim, 'windup', T.boundTelegraph);
  sfx(game, 'warn', e.x, e.z, 0.45);
}

/** Landing spot of the bound at `index` and the seconds until it, or false when that bound is not coming. */
export function glinthareBound(e: EnemyState, index: number, out: { x: number; z: number; time: number }): boolean {
  const st = enemyStates.get(e);
  if (!st || e.wild !== 'glinthare' || e.state !== 'charge' || e.attackKind !== 'bound') return false;
  if (index < st.gStage || index > 2) return false;
  const T = TUNING.enemies.glinthare;
  out.x = st.gx[index]!;
  out.z = st.gz[index]!;
  out.time = Math.max(0, T.boundTelegraph + T.boundGap * index - st.gT);
  return true;
}

function boundLand(game: Game, e: EnemyState, st: FrostEnemyState, index: number): void {
  const T = TUNING.enemies.glinthare;
  const sx = st.gx[index]!;
  const sz = st.gz[index]!;
  e.x = sx;
  e.z = sz;
  const py = game.world.heightAt(sx, sz);
  game.vfx.burst('lightBurst', { x: sx, y: py + 0.3, z: sz } as never, { radius: T.boundRadius * 0.7 });
  game.vfx.burst('snowPuff', { x: sx, y: py + 0.2, z: sz } as never, { radius: T.boundRadius * 0.6 });
  sfx(game, 'lightCast', sx, sz, 0.5, 1.15);
  const h = game.activeHero();
  const miss = e.missT > 0 && st.rng() < TUNING.react.steam.missChance;
  if (!h.down && !miss && dist(h.x, h.z, sx, sz) <= T.boundRadius + h.radius * 0.5) {
    const dx = h.x - sx;
    const dz = h.z - sz;
    const l = Math.hypot(dx, dz) || 1;
    damageHero(game, h, T.boundDamage, 'bound', {
      dirX: dx / l,
      dirZ: dz / l,
      knockback: 1.4,
      attackerId: e.id,
    });
  }
}

function updateGlinthareIdle(game: Game, e: EnemyState, dt: number): void {
  const st = stateOf(game, e);
  st.kind = 'glinthare';
  if (st.gViews[0] || st.gViews[1] || st.gViews[2]) clearBoundViews(e, st);
  readTarget(game, e, st);
  const tx = st.tx;
  const tz = st.tz;
  const dx = tx - e.x;
  const dz = tz - e.z;
  const d = Math.hypot(dx, dz) || 1;
  faceTarget(e, tx, tz, dt, 9);
  e.hopPhase += dt * 9;
  if (e.attackCd <= 0 && d <= 9 && d >= 0.3 && game.requestToken(e)) {
    startBound(game, e, st, tx, tz);
    return;
  }
  const speed = e.speed * (e.slowT > 0 ? e.slowFactor : 1);
  if (d > 2.6) {
    const hop = 0.4 + 0.6 * Math.abs(Math.sin(e.hopPhase));
    moveEnemy(game, e, (dx / d) * speed * hop * dt, (dz / d) * speed * hop * dt, dt);
    e.y = Math.abs(Math.sin(e.hopPhase)) * 0.2;
  } else {
    moveEnemy(game, e, 0, 0, dt);
    e.y = 0;
  }
}

function updateGlinthareCharge(game: Game, e: EnemyState, dt: number): void {
  const T = TUNING.enemies.glinthare;
  const st = stateOf(game, e);
  st.kind = 'glinthare';
  if (e.attackKind !== 'bound' || st.gStage < 0 || st.gStage > 2) {
    clearBoundViews(e, st);
    e.state = 'circle';
    e.attackKind = null;
    releaseToken(game, e);
    e.y = 0;
    return;
  }
  const t1 = T.boundTelegraph;
  const gap = T.boundGap;
  const t2 = t1 + gap;
  const t3 = t1 + gap * 2;
  st.gT += dt;
  const t = st.gT;
  const v = st.gViews;
  if (v[0] && !st.gV1Done) v[0].setProgress(Math.min(1, t / t1));
  if (v[1]) v[1].setProgress(Math.min(1, Math.max(0, (t - t1) / gap)));
  if (v[2]) v[2].setProgress(Math.min(1, Math.max(0, (t - t2) / gap)));

  while (st.gStage < 3) {
    const landT = st.gStage === 0 ? t1 : st.gStage === 1 ? t2 : t3;
    if (t < landT) break;
    const idx = st.gStage;
    if (idx === 0) {
      if (st.gViews[0] && st.gRaw1 && !st.gV1Done) {
        st.gV1Done = true;
        st.gRaw1();
      }
      st.gViews[0] = null;
    } else {
      const vw = st.gViews[idx];
      if (vw) vw.destroy();
      st.gViews[idx] = null;
    }
    boundLand(game, e, st, idx);
    st.gStage++;
    if (st.gStage < 3) setAnim(e.anim, 'leap', gap);
  }
  if (st.gStage >= 3) {
    st.gViews[0] = null;
    st.gViews[1] = null;
    st.gViews[2] = null;
    if (e.telegraph) {
      e.telegraph.destroy();
      e.telegraph = null;
    }
    st.gStage = 0;
    st.gRaw1 = null;
    e.state = 'recovery';
    e.stateT = T.restTime;
    e.attackCd = T.attackCooldown;
    e.attackKind = null;
    e.anim.name = null;
    e.anim.seq++;
    releaseToken(game, e);
  }
}

// ---------------------------------------------------------------- Hushowl

function hushDropShadow(e: EnemyState, st: FrostEnemyState): void {
  if (e.telegraph) {
    e.telegraph.destroy();
    e.telegraph = null;
  }
  st.hT = 0;
  st.hUpDur = 0;
  st.hLocked = false;
  st.hRebuildT = 0;
}

function startDive(game: Game, e: EnemyState, st: FrostEnemyState, hx: number, hz: number): void {
  const T = TUNING.enemies.hushowl;
  const upDur = Math.min(T.shadowTime + T.lockTime, HUSH_MAX_UP);
  st.hT = 0;
  st.hUpDur = upDur;
  st.hLocked = false;
  st.hRebuildT = 0;
  st.hShadowX = hx;
  st.hShadowZ = hz;
  // Untouchable and untargetable for the whole rise, never past the cap.
  e.graceT = Math.max(e.graceT, upDur + 0.05);
  e.state = 'charge';
  e.attackKind = 'dive';
  e.attackT = 0;
  e.attackSeq++;
  e.attackDir = yawFromDir(hx - e.x, hz - e.z);
  e.chargeDist = 0;
  const view = game.vfx.telegraph({ kind: 'circle', x: hx, z: hz, radius: T.diveRadius }, true);
  view.setProgress(0);
  e.telegraph = view;
  setAnim(e.anim, 'windup', upDur);
  sfx(game, 'windCast', e.x, e.z, 0.35, 1.25);
}

function diveLand(game: Game, e: EnemyState, st: FrostEnemyState): void {
  const T = TUNING.enemies.hushowl;
  if (e.telegraph) {
    e.telegraph.destroy();
    e.telegraph = null;
  }
  hushDropShadow(e, st);
  e.graceT = 0;
  let lx = st.hShadowX;
  let lz = st.hShadowZ;
  if (!spotOk(game, lx, lz)) {
    const seen = heroSeenAt(game);
    lx = seen.x;
    lz = seen.z;
  }
  e.x = lx;
  e.z = lz;
  e.y = 0;
  const py = game.world.heightAt(lx, lz);
  game.vfx.burst('windBurst', { x: lx, y: py + 0.3, z: lz } as never, { radius: T.diveRadius });
  game.vfx.burst('snowPuff', { x: lx, y: py + 0.2, z: lz } as never, { radius: T.diveRadius * 0.7 });
  sfx(game, 'owlDive', lx, lz, 0.6);
  const h = game.activeHero();
  const miss = e.missT > 0 && st.rng() < TUNING.react.steam.missChance;
  if (!h.down && !miss && dist(h.x, h.z, lx, lz) <= T.diveRadius + h.radius * 0.5) {
    const dx = h.x - lx;
    const dz = h.z - lz;
    const l = Math.hypot(dx, dz) || 1;
    damageHero(game, h, T.diveDamage, 'dive', {
      dirX: dx / l,
      dirZ: dz / l,
      knockback: 1.5,
      attackerId: e.id,
    });
  }
  e.state = 'recovery';
  e.stateT = T.dazeTime;
  e.attackCd = T.attackCooldown;
  e.attackKind = null;
  releaseToken(game, e);
  setAnim(e.anim, 'stun', T.dazeTime);
}

function updateHushowlIdle(game: Game, e: EnemyState, dt: number): void {
  const T = TUNING.enemies.hushowl;
  const st = stateOf(game, e);
  st.kind = 'hushowl';
  if (st.hUpDur > 0 || e.telegraph) hushDropShadow(e, st);
  readTarget(game, e, st);
  const tx = st.tx;
  const tz = st.tz;
  const dx = tx - e.x;
  const dz = tz - e.z;
  const d = Math.hypot(dx, dz) || 1;
  faceTarget(e, tx, tz, dt, 6);
  e.y = T.height * 0.25 + Math.sin(game.time * 3 + e.id) * 0.06;
  if (e.attackCd <= 0 && d <= 8.5 && d >= 0.2 && game.requestToken(e)) {
    startDive(game, e, st, tx, tz);
    return;
  }
  const speed = e.speed * (e.slowT > 0 ? e.slowFactor : 1);
  let mx: number;
  let mz: number;
  if (d > 7.5) {
    mx = dx / d;
    mz = dz / d;
  } else if (d < 3.4) {
    mx = -dx / d;
    mz = -dz / d;
  } else {
    const side = e.id % 2 === 0 ? 1 : -1;
    mx = (-dz / d) * side * 0.5;
    mz = (dx / d) * side * 0.5;
  }
  moveEnemy(game, e, mx * speed * dt, mz * speed * dt, dt);
}

function updateHushowlCharge(game: Game, e: EnemyState, dt: number): void {
  const T = TUNING.enemies.hushowl;
  const st = stateOf(game, e);
  st.kind = 'hushowl';
  if (e.attackKind !== 'dive' || st.hUpDur <= 0) {
    hushDropShadow(e, st);
    e.graceT = 0;
    e.y = 0;
    e.state = 'circle';
    e.attackKind = null;
    releaseToken(game, e);
    return;
  }
  st.hT += dt;
  const t = st.hT;
  const rise = Math.min(1, t / 0.25);
  e.y = 0.3 + rise * (HUSH_RISE - 0.3);
  const prog = Math.min(1, t / st.hUpDur);
  const h = heroSeenAt(game);
  if (!st.hLocked && t < T.shadowTime) {
    // The shadow chases the hero.
    st.hRebuildT -= dt;
    if (st.hRebuildT <= 0) {
      st.hRebuildT = HUSH_REBUILD;
      if (e.telegraph) e.telegraph.destroy();
      const view = game.vfx.telegraph({ kind: 'circle', x: h.x, z: h.z, radius: T.diveRadius }, true);
      view.setProgress(prog);
      e.telegraph = view;
      st.hShadowX = h.x;
      st.hShadowZ = h.z;
    }
  } else {
    if (!st.hLocked) {
      // Stop exactly under the hero and stay there for the dive.
      st.hLocked = true;
      st.hShadowX = h.x;
      st.hShadowZ = h.z;
      if (e.telegraph) e.telegraph.destroy();
      const view = game.vfx.telegraph({ kind: 'circle', x: st.hShadowX, z: st.hShadowZ, radius: T.diveRadius }, true);
      view.setProgress(prog);
      e.telegraph = view;
    }
    e.telegraph?.setProgress(prog);
  }
  if (t >= st.hUpDur || t >= HUSH_MAX_UP) diveLand(game, e, st);
}

// ---------------------------------------------------------------- Mammoss

function isRolling(e: EnemyState): boolean {
  return e.state === 'charge' && e.attackKind === 'roll';
}

function meltBall(game: Game, e: EnemyState, st: FrostEnemyState, frozenAt: { x: number; z: number } | null): void {
  const T = TUNING.enemies.mammoss;
  const py = game.world.heightAt(st.ballX, st.ballZ);
  game.vfx.burst('snowPuff', { x: st.ballX, y: py + 0.3, z: st.ballZ } as never, { radius: BALL_MAX });
  sfx(game, 'snowRoll', st.ballX, st.ballZ, 0.4, 0.85);
  if (frozenAt) {
    game.vfx.burst(
      'freeze',
      { x: frozenAt.x, y: game.world.heightAt(frozenAt.x, frozenAt.z) + 0.4, z: frozenAt.z } as never,
      {
        radius: 1.4,
      }
    );
  }
  st.ballActive = false;
  if (!isRolling(e)) return;
  e.state = 'recovery';
  e.stateT = 0.45;
  e.attackCd = T.attackCooldown * cooldownJitter(st.rng);
  e.attackKind = null;
  e.chargeDist = 0;
  e.anim.name = null;
  e.anim.seq++;
  releaseToken(game, e);
}

/** Melts the balls whose Mammoss was frozen, staggered, tamed or defeated. */
export function updateMammossBalls(game: Game): void {
  const list = rollers.get(game);
  if (!list) return;
  for (let i = list.length - 1; i >= 0; i--) {
    const e = list[i]!;
    const st = stateOf(game, e);
    if (st.ballActive && isRolling(e)) continue;
    if (st.ballActive) meltBall(game, e, st, null);
    list.splice(i, 1);
  }
}

export function resetMammossBalls(game: Game): void {
  rollers.delete(game);
}

function updateMammossIdle(game: Game, e: EnemyState, dt: number): void {
  const T = TUNING.enemies.mammoss;
  const st = stateOf(game, e);
  st.kind = 'mammoss';
  if (st.ballActive) meltBall(game, e, st, null);
  readTarget(game, e, st);
  const tx = st.tx;
  const tz = st.tz;
  const dx = tx - e.x;
  const dz = tz - e.z;
  const d = Math.hypot(dx, dz) || 1;
  faceTarget(e, tx, tz, dt, 4.5);
  e.y = 0;
  if (e.attackCd <= 0 && d <= 10.5 && d >= 0.4 && game.requestToken(e)) {
    const yaw = yawFromDir(dx, dz);
    startEnemyTelegraph(
      game,
      e,
      'roll',
      T.rollTime,
      { kind: 'line', x: e.x, z: e.z, dir: yaw, length: T.ballLength, width: T.ballWidth },
      yaw,
      T.rollTime,
      'windup'
    );
    sfx(game, 'warn', e.x, e.z, 0.45, 0.9);
    return;
  }
  const speed = e.speed * (e.slowT > 0 ? e.slowFactor : 1);
  if (d > 9.5) {
    moveEnemy(game, e, (dx / d) * speed * dt, (dz / d) * speed * dt, dt);
  } else if (d < 3.2) {
    moveEnemy(game, e, (-dx / d) * speed * 0.7 * dt, (-dz / d) * speed * 0.7 * dt, dt);
  } else {
    moveEnemy(game, e, 0, 0, dt);
  }
}

function beginRoll(game: Game, e: EnemyState, st: FrostEnemyState): void {
  const T = TUNING.enemies.mammoss;
  const dir = e.attackDir;
  st.ballActive = true;
  st.ballDir = dir;
  st.ballX = e.x + Math.sin(dir) * BALL_START_OFFSET;
  st.ballZ = e.z + Math.cos(dir) * BALL_START_OFFSET;
  st.ballTravelled = 0;
  st.ballMax = Math.max(0.5, T.ballLength - BALL_START_OFFSET);
  st.ballHitHero = false;
  st.ballFxT = 0;
  st.ballHome = false;
  st.ballTurned = false;
  st.ballCasts.clear();
  let list = rollers.get(game);
  if (!list) rollers.set(game, (list = []));
  if (!list.includes(e)) list.push(e);
  e.state = 'charge';
  e.attackKind = 'roll';
  e.chargeDist = 0;
  e.chargeHit = false;
  e.attackT = 0;
  setAnim(e.anim, 'cast', 0.3);
  sfx(game, 'snowRoll', e.x, e.z, 0.55);
}

function ballRadiusAt(travelled: number): number {
  const f = Math.max(0, Math.min(1, travelled / 10));
  return BALL_GROW_FROM + (BALL_MAX - BALL_GROW_FROM) * f;
}

/** Sends the ball at the nearest enemy in its reach, or back at its Mammoss. One cast turns it once. */
function deflectBall(game: Game, e: EnemyState, st: FrostEnemyState, castId: number): boolean {
  if (castId !== 0) {
    if (st.ballCasts.has(castId)) return false;
    st.ballCasts.add(castId);
  }
  const reach = TUNING.enemies.mammoss.ballLength;
  let best: EnemyState | null = null;
  let bestD = reach * reach;
  for (let i = 0; i < game.enemies.length; i++) {
    const o = game.enemies[i]!;
    if (o === e || o.isBoss) continue;
    if (o.state === 'dead' || o.state === 'purified' || o.state === 'spawn' || o.state === 'frozen') continue;
    if (o.graceT > 0 || o.wavering) continue;
    const d = dist2(st.ballX, st.ballZ, o.x, o.z);
    if (d < bestD) {
      bestD = d;
      best = o;
    }
  }
  st.ballHome = best === null;
  st.ballTurned = true;
  const target = best ?? e;
  const dir = Math.atan2(target.x - st.ballX, target.z - st.ballZ);
  st.ballDir = dir;
  e.attackDir = dir;
  st.ballMax = Math.max(st.ballMax, st.ballTravelled + dist(st.ballX, st.ballZ, target.x, target.z) + 0.5);
  const py = game.world.heightAt(st.ballX, st.ballZ);
  game.vfx.burst('snowPuff', { x: st.ballX, y: py + 0.3, z: st.ballZ } as never, { radius: 1.1 });
  sfx(game, 'iceLaunch', st.ballX, st.ballZ, 0.5, 1.2);
  return true;
}

function zoneDeflects(
  game: Game,
  e: EnemyState,
  st: FrostEnemyState,
  zones: readonly { readonly x: number; readonly z: number; readonly radius: number; readonly castId: number }[],
  br: number
): boolean {
  for (let i = 0; i < zones.length; i++) {
    const zone = zones[i]!;
    if (dist(zone.x, zone.z, st.ballX, st.ballZ) > zone.radius + br) continue;
    if (deflectBall(game, e, st, zone.castId)) return true;
  }
  return false;
}

function strikeDeflects(game: Game, e: EnemyState, st: FrostEnemyState, br: number): boolean {
  const strikes = game.frostKits.strikes;
  if (!strikes) return false;
  for (let i = 0; i < strikes.length; i++) {
    const s = strikes[i]!;
    if (s.at !== game.time) continue;
    const dx = st.ballX - s.x;
    const dz = st.ballZ - s.z;
    const d = Math.hypot(dx, dz);
    if (d > s.radius + br) continue;
    // Point blank the cone has no sides, the same as for enemies.
    if (d > br + TUNING.heroRadius + 0.35 && Math.abs(angleDiff(s.yaw, Math.atan2(dx, dz))) > s.halfAngle) continue;
    if (deflectBall(game, e, st, s.castId)) return true;
  }
  return false;
}

function heroBallHit(game: Game, e: EnemyState, st: FrostEnemyState, dt: number, br: number): boolean {
  if (strikeDeflects(game, e, st, br)) return true;
  const h = game.activeHero();
  if (h.down) return false;
  // A dashing or leaping hero bowls through the ball as well.
  if (
    (h.dashT > 0 || (h.leapKind !== null && h.leapT > 0)) &&
    dist(h.x, h.z, st.ballX, st.ballZ) <= 1.2 + br &&
    deflectBall(game, e, st, h.castId)
  ) {
    return true;
  }
  const def = PLAYABLES[h.id];
  if (h.attacking && h.attackPhase === 'active' && def.melee) {
    const cfg = def.combo[h.attackStep] ?? def.combo[def.combo.length - 1]!;
    const dx = st.ballX - h.x;
    const dz = st.ballZ - h.z;
    const d = Math.hypot(dx, dz);
    if (d <= cfg.range + br * 0.6) {
      const yaw = Math.atan2(h.attackDirX, h.attackDirZ);
      const ang = Math.abs(angleDiff(yaw, Math.atan2(dx, dz)));
      if ((ang <= cfg.arc || d <= br + h.radius + 0.3) && deflectBall(game, e, st, h.attackCastId)) return true;
    }
  }
  for (let i = 0; i < game.projectiles.length; i++) {
    const p = game.projectiles[i]!;
    if (p.dead || p.owner !== 'hero') continue;
    if (p.hitIds.has(st.ballFakeId)) continue;
    if (dist(p.x, p.z, st.ballX, st.ballZ) <= p.radius + br) {
      p.hitIds.add(st.ballFakeId);
      if (deflectBall(game, e, st, p.castId)) return true;
    }
  }
  for (let i = 0; i < game.strikes.length; i++) {
    const s = game.strikes[i]!;
    if (s.done || !s.friendly) continue;
    if (s.t + dt < s.delay) continue;
    if (dist(s.x, s.z, st.ballX, st.ballZ) <= s.radius + br && deflectBall(game, e, st, s.castId)) return true;
  }
  for (let i = 0; i < game.waves.length; i++) {
    const w = game.waves[i]!;
    if (w.dead || w.phase !== 'push') continue;
    if (dist(w.x, w.z, st.ballX, st.ballZ) <= w.width * 0.5 + br && deflectBall(game, e, st, w.castId)) return true;
  }
  return (
    zoneDeflects(game, e, st, game.thorns, br) ||
    zoneDeflects(game, e, st, game.tornadoes, br) ||
    zoneDeflects(game, e, st, game.frostKits.trails, br)
  );
}

function updateMammossCharge(game: Game, e: EnemyState, dt: number): void {
  const T = TUNING.enemies.mammoss;
  const st = stateOf(game, e);
  st.kind = 'mammoss';
  if (!st.ballActive || e.attackKind !== 'roll') {
    if (st.ballActive) meltBall(game, e, st, null);
    e.state = 'circle';
    e.attackKind = null;
    releaseToken(game, e);
    return;
  }
  const br = ballRadiusAt(st.ballTravelled);
  heroBallHit(game, e, st, dt, br);
  if (st.ballHome) st.ballDir = Math.atan2(e.x - st.ballX, e.z - st.ballZ);
  const step = T.ballSpeed * dt;
  const dir = st.ballDir;
  const ux = Math.sin(dir);
  const uz = Math.cos(dir);
  const ox = st.ballX;
  const oz = st.ballZ;
  game.moveEntity(ox, oz, ux * step, uz * step, br * 0.6);
  let nx = game.moveResX;
  let nz = game.moveResZ;
  let moved = Math.hypot(nx - ox, nz - oz);
  if (moved < step * 0.35) {
    meltBall(game, e, st, null);
    return;
  }
  const left = st.ballMax - st.ballTravelled;
  if (moved > left) {
    const k = left / moved;
    nx = ox + (nx - ox) * k;
    nz = oz + (nz - oz) * k;
    moved = left;
  }
  st.ballX = nx;
  st.ballZ = nz;
  st.ballTravelled += moved;
  e.chargeDist = st.ballTravelled;
  st.ballFxT -= dt;
  if (st.ballFxT <= 0) {
    st.ballFxT = 0.08;
    game.vfx.burst('snowPuff', { x: nx, y: game.world.heightAt(nx, nz) + 0.2, z: nz } as never, {
      radius: br * 0.8,
    });
  }
  const h = game.activeHero();
  if (!st.ballTurned && !st.ballHitHero && !h.down && dist(h.x, h.z, nx, nz) <= br + h.radius * 0.5) {
    st.ballHitHero = true;
    damageHero(game, h, T.ballDamage, 'ball', {
      dirX: ux,
      dirZ: uz,
      knockback: 2.0,
      attackerId: e.id,
    });
  }
  for (let i = 0; i < game.enemies.length; i++) {
    const o = game.enemies[i]!;
    if (o === e || o.isBoss) continue;
    if (o.state === 'dead' || o.state === 'purified' || o.state === 'spawn' || o.state === 'frozen') continue;
    if (o.graceT > 0 || o.wavering) continue;
    if (dist(o.x, o.z, nx, nz) > br + o.radius) continue;
    freezeEnemy(game, o);
    if ((o.state as string) === 'frozen') {
      meltBall(game, e, st, { x: o.x, z: o.z });
      return;
    }
  }
  if (st.ballHome && dist(e.x, e.z, nx, nz) <= br + e.radius) {
    meltBall(game, e, st, freezeEnemy(game, e) ? { x: e.x, z: e.z } : null);
    return;
  }
  if (st.ballTravelled >= st.ballMax - 1e-4) meltBall(game, e, st, null);
}

/** Current Mammoss snowball, for the view and tests. The same object every call. */
export function mammossBallView(e: EnemyState): MammossBallView | null {
  const st = enemyStates.get(e);
  if (!st || st.kind !== 'mammoss') return null;
  const v = st.ballView;
  v.active = st.ballActive && isRolling(e);
  v.turned = st.ballTurned;
  v.x = st.ballX;
  v.z = st.ballZ;
  v.dir = st.ballDir;
  v.travelled = st.ballTravelled;
  v.radius = ballRadiusAt(st.ballTravelled);
  return v;
}

// ---------------------------------------------------------------- registry

const GLINTHARE_WILD: WildBehaviour = {
  color: ENEMY_COLORS.glinthare,
  hoverY: 0,
  updateIdle: updateGlinthareIdle,
  resolveAttack: (game, e) => {
    if (e.telegraph) {
      e.telegraph.destroy();
      e.telegraph = null;
    }
    e.attackKind = null;
    e.anim.name = null;
    e.anim.seq++;
    e.state = 'circle';
    releaseToken(game, e);
  },
  updateCharge: updateGlinthareCharge,
};

const HUSHOWL_WILD: WildBehaviour = {
  color: ENEMY_COLORS.hushowl,
  hoverY: 0.3,
  updateIdle: updateHushowlIdle,
  resolveAttack: (game, e) => {
    if (e.attackKind === 'dive') updateHushowlCharge(game, e, 0);
    else {
      if (e.telegraph) {
        e.telegraph.destroy();
        e.telegraph = null;
      }
      e.attackKind = null;
      releaseToken(game, e);
    }
  },
  updateCharge: updateHushowlCharge,
};

const MAMMOSS_WILD: WildBehaviour = {
  color: ENEMY_COLORS.mammoss,
  hoverY: 0,
  updateIdle: updateMammossIdle,
  resolveAttack: (game, e) => {
    if (e.attackKind !== 'roll') return;
    beginRoll(game, e, stateOf(game, e));
  },
  updateCharge: updateMammossCharge,
};

export function registerFrostWilds(): void {
  registerWild('glinthare', GLINTHARE_WILD);
  registerWild('hushowl', HUSHOWL_WILD);
  registerWild('mammoss', MAMMOSS_WILD);
  registerAlly('glinthare', FROST_ALLY_BEHAVIOURS.glinthare);
  registerAlly('hushowl', FROST_ALLY_BEHAVIOURS.hushowl);
  registerAlly('mammoss', FROST_ALLY_BEHAVIOURS.mammoss);
}

registerFrostWilds();
