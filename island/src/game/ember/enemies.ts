import type { Game } from '../sim.ts';
import type { EnemyState } from '../entities.ts';
import { setAnim } from '../entities.ts';
import { TUNING } from '../tuning.ts';
import type { WildBehaviour } from '../stages/types.ts';
import { dist, mulberry32, yawFromDir } from '../util.ts';
import type { Rng } from '../util.ts';
import { damageHero, releaseToken, sfx } from '../combat.ts';
import { ENEMY_COLORS, registerWild, startEnemyTelegraph } from '../enemies.ts';
import { registerAlly } from '../assist.ts';
import { EMBER_ALLY_BEHAVIOURS } from './allies.ts';
import { burstPool, getEmberRule, poolAt } from './shared.ts';
import type { PoolView } from './shared.ts';
import { frostAimPoint } from '../frost/kits.ts';

const NO_POOLS: readonly PoolView[] = [];

export function emberPools(game: Game): readonly PoolView[] {
  return getEmberRule(game)?.pools ?? NO_POOLS;
}

interface EmberEnemyState {
  rng: Rng;
  kind: 'foxfire' | 'basaltusk' | 'kettletoad' | null;
}

const enemyStates = new WeakMap<EnemyState, EmberEnemyState>();

function stateOf(game: Game, e: EnemyState): EmberEnemyState {
  let s = enemyStates.get(e);
  if (!s) {
    s = {
      rng: mulberry32(((game.seed + e.id * 7919) ^ 0x9e3779b9) >>> 0),
      kind: null,
    };
    enemyStates.set(e, s);
  }
  return s;
}

function cooldownJitter(rng: Rng): number {
  return 0.85 + rng() * 0.35;
}

function faceH(e: EnemyState, tx: number, tz: number, dt: number, rate = 7): void {
  const want = yawFromDir(tx - e.x, tz - e.z);
  let d = want - e.yaw;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  const maxStep = rate * dt;
  e.yaw = Math.abs(d) <= maxStep ? want : wrap(e.yaw + Math.sign(d) * maxStep);
}

function wrap(a: number): number {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function moveEnemySimple(game: Game, e: EnemyState, dx: number, dz: number): void {
  if (Math.abs(dx) < 1e-6 && Math.abs(dz) < 1e-6) return;
  game.moveEntity(e.x, e.z, dx, dz, e.radius);
  e.x = game.moveResX;
  e.z = game.moveResZ;
}

/** The overlap circle of a pool, treated as something an ember familiar never rests in. */
function poolOverlap(game: Game, x: number, z: number, radius: number): PoolView | null {
  for (const p of emberPools(game)) {
    if (p.state === 'empty') continue;
    if (dist(x, z, p.x, p.z) < p.r + radius * 0.5) return p;
  }
  return null;
}

function pushOutOfPools(game: Game, e: EnemyState, dt: number, speed: number): void {
  const p = poolOverlap(game, e.x, e.z, e.radius);
  if (!p) return;
  let dx = e.x - p.x;
  let dz = e.z - p.z;
  let l = Math.hypot(dx, dz);
  if (l < 1e-4) {
    dx = Math.sin(e.yaw + Math.PI);
    dz = Math.cos(e.yaw + Math.PI);
    l = 1;
  }
  const step = Math.max(speed, 4) * dt;
  const target = p.r + e.radius * 0.5 + 0.1;
  const move = Math.min(step, Math.max(0.02, target - l + step * 0.5));
  moveEnemySimple(game, e, (dx / l) * move, (dz / l) * move);
}

function segmentHit(ax: number, az: number, bx: number, bz: number, px: number, pz: number, radius: number): boolean {
  const dx = bx - ax;
  const dz = bz - az;
  const len2 = dx * dx + dz * dz;
  let t = 0;
  if (len2 > 1e-9) {
    t = ((px - ax) * dx + (pz - az) * dz) / len2;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
  }
  const cx = ax + dx * t;
  const cz = az + dz * t;
  return dist(cx, cz, px, pz) <= radius;
}

function updateFoxfireIdle(game: Game, e: EnemyState, dt: number): void {
  const F = TUNING.enemies.foxfire;
  const st = stateOf(game, e);
  st.kind = 'foxfire';
  const h = frostAimPoint(game, e);
  const dx = h.x - e.x;
  const dz = h.z - e.z;
  const d = Math.hypot(dx, dz) || 1;
  faceH(e, h.x, h.z, dt, 8);
  e.y = 0.25 + Math.sin(game.time * 4 + e.id) * 0.06;
  if (d < F.blinkRange && e.blinkCd <= 0) {
    const base = Math.atan2(e.x - h.x, e.z - h.z);
    for (let i = 0; i < 8; i++) {
      const a = base + (st.rng() - 0.5) * 2.4;
      const bx = h.x + Math.sin(a) * F.blinkDistance;
      const bz = h.z + Math.cos(a) * F.blinkDistance;
      if (!game.world.isWalkable(bx, bz) || !game.withinArena(bx, bz, e.radius)) continue;
      if (poolOverlap(game, bx, bz, e.radius)) continue;
      game.vfx.burst('fireBurst', { x: e.x, y: game.world.heightAt(e.x, e.z) + 0.7, z: e.z } as never, {
        radius: 1.2,
      });
      e.x = bx;
      e.z = bz;
      game.vfx.burst('swapIn', { x: e.x, y: game.world.heightAt(e.x, e.z) + 0.7, z: e.z } as never, {
        color: 0xff7a3c,
      });
      sfx(game, 'dodge', e.x, e.z, 0.5, 1.2);
      e.blinkCd = F.blinkCooldown;
      break;
    }
  }
  if (e.attackCd <= 0 && d <= 14 && game.requestToken(e)) {
    e.attackX = h.x;
    e.attackZ = h.z;
    const yaw = yawFromDir(dx, dz);
    startEnemyTelegraph(
      game,
      e,
      'lob',
      F.lobTelegraph,
      { kind: 'circle', x: h.x, z: h.z, radius: F.lobRadius },
      yaw,
      F.lobTelegraph,
      'cast'
    );
    return;
  }
  const speed = e.speed * (e.slowT > 0 ? e.slowFactor : 1);
  if (d > F.keepDistance + 1.5) {
    moveEnemySimple(game, e, (dx / d) * speed * dt, (dz / d) * speed * dt);
  } else if (d < F.keepDistance - 1.5) {
    moveEnemySimple(game, e, (-dx / d) * speed * dt, (-dz / d) * speed * dt);
  } else {
    const side = e.id % 2 === 0 ? 1 : -1;
    moveEnemySimple(game, e, (-dz / d) * side * speed * 0.4 * dt, (dx / d) * side * speed * 0.4 * dt);
  }
  pushOutOfPools(game, e, dt, speed);
}

function resolveFoxfireAttack(game: Game, e: EnemyState): void {
  const F = TUNING.enemies.foxfire;
  if (e.telegraph) {
    e.telegraph.destroy();
    e.telegraph = null;
  }
  if (e.attackKind !== 'lob') return;
  const st = stateOf(game, e);
  st.kind = 'foxfire';
  const py = game.world.heightAt(e.attackX, e.attackZ);
  game.vfx.burst('fireBurst', { x: e.attackX, y: py + 0.3, z: e.attackZ } as never, { radius: F.lobRadius });
  sfx(game, 'fireBurst', e.attackX, e.attackZ, 0.6);
  const h = game.activeHero();
  const miss = e.missT > 0 && st.rng() < TUNING.react.steam.missChance;
  if (!h.down && !miss && dist(h.x, h.z, e.attackX, e.attackZ) <= F.lobRadius + h.radius * 0.5) {
    damageHero(game, h, F.lobDamage, 'lob', { attackerId: e.id });
  }
  e.state = 'recovery';
  e.stateT = 0.45;
  e.attackCd = F.attackCooldown * cooldownJitter(st.rng);
  e.anim.name = null;
  e.anim.seq++;
}

function updateBasaltuskIdle(game: Game, e: EnemyState, dt: number): void {
  const B = TUNING.enemies.basaltusk;
  const st = stateOf(game, e);
  st.kind = 'basaltusk';
  const h = frostAimPoint(game, e);
  const dx = h.x - e.x;
  const dz = h.z - e.z;
  const d = Math.hypot(dx, dz) || 1;
  faceH(e, h.x, h.z, dt, 4.5);
  e.y = 0;
  if (e.attackCd <= 0 && d >= 2.5 && d <= B.chargeLength && game.requestToken(e)) {
    const yaw = yawFromDir(dx, dz);
    e.chargeMax = B.chargeLength;
    startEnemyTelegraph(
      game,
      e,
      'charge',
      B.chargeTelegraph,
      { kind: 'line', x: e.x, z: e.z, dir: yaw, length: B.chargeLength, width: B.chargeWidth },
      yaw,
      B.chargeTelegraph,
      'windup'
    );
    return;
  }
  const speed = e.speed * (e.slowT > 0 ? e.slowFactor : 1);
  if (d > 2.5) moveEnemySimple(game, e, (dx / d) * speed * dt, (dz / d) * speed * dt);
  pushOutOfPools(game, e, dt, speed);
}

function resolveBasaltuskAttack(game: Game, e: EnemyState): void {
  if (e.telegraph) {
    e.telegraph.destroy();
    e.telegraph = null;
  }
  if (e.attackKind !== 'charge') return;
  e.state = 'charge';
  e.stateT = 0;
  e.chargeDist = 0;
  e.chargeHit = false;
  setAnim(e.anim, 'charge', 1);
  sfx(game, 'earthSlam', e.x, e.z, 0.4, 0.8);
}

function basaltuskStun(game: Game, e: EnemyState, seconds: number): void {
  e.state = 'stunned';
  e.stunT = Math.max(e.stunT, seconds);
  e.stateT = 0;
  e.attackKind = null;
  e.chargeDist = 0;
  e.chargeHit = false;
  releaseToken(game, e);
  setAnim(e.anim, 'stun', seconds);
  game.vfx.burst('dust', { x: e.x, y: game.world.heightAt(e.x, e.z) + 0.4, z: e.z } as never, { radius: 2 });
}

function updateBasaltuskCharge(game: Game, e: EnemyState, dt: number): void {
  const B = TUNING.enemies.basaltusk;
  const st = stateOf(game, e);
  st.kind = 'basaltusk';
  const step = B.chargeSpeed * dt;
  const dirX = Math.sin(e.attackDir);
  const dirZ = Math.cos(e.attackDir);
  const nx = e.x + dirX * step;
  const nz = e.z + dirZ * step;
  const glass = poolAt(game, nx, nz);
  if (glass && glass.state === 'glass') {
    game.moveEntity(e.x, e.z, dirX * step, dirZ * step, e.radius);
    e.x = game.moveResX;
    e.z = game.moveResZ;
    burstPool(game, glass.index);
    basaltuskStun(game, e, B.glassStun);
    return;
  }
  const walk = game.world.isWalkable(nx, nz) && game.withinArena(nx, nz, e.radius);
  const ox = e.x;
  const oz = e.z;
  game.moveEntity(e.x, e.z, dirX * step, dirZ * step, e.radius);
  const moved = Math.hypot(game.moveResX - e.x, game.moveResZ - e.z);
  e.x = game.moveResX;
  e.z = game.moveResZ;
  e.chargeDist += moved;
  const h = game.activeHero();
  if (!e.chargeHit && !h.down && segmentHit(ox, oz, e.x, e.z, h.x, h.z, B.chargeWidth * 0.5 + h.radius * 0.5)) {
    e.chargeHit = true;
    damageHero(game, h, B.chargeDamage, 'charge', {
      dirX,
      dirZ,
      knockback: 3.2,
      attackerId: e.id,
    });
  }
  if (!walk || moved < step * 0.35) {
    basaltuskStun(game, e, B.glassStun);
    return;
  }
  if (e.chargeDist >= e.chargeMax || e.chargeHit) {
    if (e.anim.name === 'charge') {
      e.anim.name = null;
      e.anim.seq++;
    }
    e.state = 'recovery';
    e.stateT = 0.7;
    e.attackKind = null;
    e.attackCd = B.attackCooldown * cooldownJitter(st.rng);
  }
}

function updateKettletoadIdle(game: Game, e: EnemyState, dt: number): void {
  const K = TUNING.enemies.kettletoad;
  const st = stateOf(game, e);
  st.kind = 'kettletoad';
  const h = frostAimPoint(game, e);
  const dx = h.x - e.x;
  const dz = h.z - e.z;
  const d = Math.hypot(dx, dz) || 1;
  faceH(e, h.x, h.z, dt, 7);
  e.hopPhase += dt * 6;
  const speed = e.speed * (e.slowT > 0 ? e.slowFactor : 1);
  if (e.attackCd <= 0 && d <= K.ringRadius + 2 && game.requestToken(e)) {
    startEnemyTelegraph(
      game,
      e,
      'swell',
      K.swellTime,
      {
        kind: 'ring',
        x: e.x,
        z: e.z,
        inner: Math.max(0, K.ringRadius - K.ringWidth * 0.5),
        outer: K.ringRadius + K.ringWidth * 0.5,
      },
      yawFromDir(dx, dz),
      K.swellTime,
      'windup'
    );
    sfx(game, 'kettleWhistle', e.x, e.z, 0.5);
    return;
  }
  const hop = 0.35 + 0.65 * Math.abs(Math.sin(e.hopPhase));
  if (d > 3.2) {
    const ox = e.x;
    const oz = e.z;
    moveEnemySimple(game, e, (dx / d) * speed * hop * dt, (dz / d) * speed * hop * dt);
    const moved = Math.hypot(e.x - ox, e.z - oz);
    e.y = moved > 0.0005 ? Math.abs(Math.sin(e.hopPhase)) * 0.22 : 0;
  } else {
    moveEnemySimple(game, e, 0, 0);
    e.y = Math.abs(Math.sin(e.hopPhase)) * 0.08;
  }
  pushOutOfPools(game, e, dt, speed);
}

function resolveKettletoadAttack(game: Game, e: EnemyState): void {
  const K = TUNING.enemies.kettletoad;
  if (e.telegraph) {
    e.telegraph.destroy();
    e.telegraph = null;
  }
  if (e.attackKind !== 'swell') return;
  const st = stateOf(game, e);
  st.kind = 'kettletoad';
  const py = game.world.heightAt(e.x, e.z);
  game.vfx.burst('steam', { x: e.x, y: py + 0.4, z: e.z } as never, { radius: K.ringRadius });
  game.vfx.burst('waterBurst', { x: e.x, y: py + 0.3, z: e.z } as never, { radius: K.ringRadius });
  sfx(game, 'steam', e.x, e.z, 0.7);
  const h = game.activeHero();
  const d = Math.hypot(h.x - e.x, h.z - e.z);
  const inner = K.ringRadius - K.ringWidth * 0.5 - h.radius * 0.5;
  const outer = K.ringRadius + K.ringWidth * 0.5 + h.radius * 0.5;
  const miss = e.missT > 0 && st.rng() < TUNING.react.steam.missChance;
  if (!h.down && !miss && d >= Math.max(0, inner) && d <= outer) {
    damageHero(game, h, K.ringDamage, 'ring', { attackerId: e.id });
  }
  e.state = 'recovery';
  e.stateT = 0.55;
  e.attackCd = K.attackCooldown * cooldownJitter(st.rng);
  e.anim.name = null;
  e.anim.seq++;
}

const FOXFIRE_WILD: WildBehaviour = {
  color: ENEMY_COLORS.foxfire,
  hoverY: 0.25,
  updateIdle: updateFoxfireIdle,
  resolveAttack: resolveFoxfireAttack,
};

const BASALTUSK_WILD: WildBehaviour = {
  color: ENEMY_COLORS.basaltusk,
  hoverY: 0,
  updateIdle: updateBasaltuskIdle,
  resolveAttack: resolveBasaltuskAttack,
  updateCharge: updateBasaltuskCharge,
};

const KETTLETOAD_WILD: WildBehaviour = {
  color: ENEMY_COLORS.kettletoad,
  hoverY: 0,
  updateIdle: updateKettletoadIdle,
  resolveAttack: resolveKettletoadAttack,
};

export function registerEmberFamiliars(): void {
  registerWild('foxfire', FOXFIRE_WILD);
  registerWild('basaltusk', BASALTUSK_WILD);
  registerWild('kettletoad', KETTLETOAD_WILD);
  registerAlly('foxfire', EMBER_ALLY_BEHAVIOURS.foxfire);
  registerAlly('basaltusk', EMBER_ALLY_BEHAVIOURS.basaltusk);
  registerAlly('kettletoad', EMBER_ALLY_BEHAVIOURS.kettletoad);
}

/** True when this enemy is one of the three Ember Hollow wild familiars. */
export function isEmberEnemy(e: EnemyState): boolean {
  const w = e.wild as string;
  return w === 'foxfire' || w === 'basaltusk' || w === 'kettletoad';
}

/** Foxfire and Basaltusk ignore lava damage. */
export function isLavaImmune(e: EnemyState): boolean {
  const w = e.wild as string;
  return w === 'foxfire' || w === 'basaltusk';
}

registerEmberFamiliars();
