import type { AnimName, TelegraphShape, WildId } from '../core/contracts.ts';
import type { Game } from './sim.ts';
import type { BossState, EnemyState } from './entities.ts';
import { makeAnim, setAnim } from './entities.ts';
import { TUNING, WILD_NAMES } from './tuning.ts';
import type { WildBehaviour } from './stages/types.ts';
import { angleDiff, damp, dist, randRange, wrapAngle, yawFromDir } from './util.ts';
import { cancelEnemyAttack, damageEnemy, damageHero, releaseToken, sfx, staggerEnemy } from './combat.ts';

export const ENEMY_COLORS: Record<WildId, number> = {
  fernhop: 0xf7b6c8,
  zephyrPip: 0x9fd8ff,
  honeyguard: 0xd9a45b,
  driftshell: 0x5fd4c4,
  geodig: 0xffd15c,
  pingwing: 0x7c8cf0,
  foxfire: 0xff7a3c,
  basaltusk: 0xc98a4b,
  kettletoad: 0x4fb7c9,
};

export const WILD_BEHAVIOURS: Partial<Record<WildId, WildBehaviour>> = {};

export function registerWild(id: WildId, behaviour: WildBehaviour): void {
  WILD_BEHAVIOURS[id] = behaviour;
}

export function wildBehaviour(id: WildId): WildBehaviour {
  const behaviour = WILD_BEHAVIOURS[id];
  if (!behaviour) throw new Error(`Unknown wild id: ${String(id)}`);
  return behaviour;
}

interface EnemyTraits {
  armorFactor: number;
  frontalDot: number;
  rootImmune: boolean;
  carryImmune: boolean;
}

const ENEMY_TRAITS: Partial<Record<WildId, Partial<EnemyTraits>>> = {
  honeyguard: {
    armorFactor: TUNING.enemies.honeyguard.armorFactor,
    frontalDot: TUNING.enemies.honeyguard.frontalDot,
    rootImmune: true,
    carryImmune: true,
  },
  basaltusk: {
    armorFactor: TUNING.enemies.basaltusk.armorFactor,
    frontalDot: TUNING.enemies.basaltusk.frontalDot,
    rootImmune: true,
    carryImmune: true,
  },
};

export function createEnemyState(id: number, wild: WildId, x: number, z: number, elite = false): EnemyState {
  const cfg = TUNING.enemies[wild];
  if (!cfg) throw new Error(`Unknown wild id: ${String(wild)}`);
  const traits = ENEMY_TRAITS[wild];
  const scale = TUNING.visual.enemyScale * (elite ? TUNING.visual.eliteScale : 1);
  const hp = cfg.hp * (elite ? TUNING.visual.eliteHpMul : 1);
  return {
    id,
    wild,
    name: elite ? `Elite ${WILD_NAMES[wild]}` : WILD_NAMES[wild],
    hp,
    maxHp: hp,
    radius: cfg.radius * scale,
    height: cfg.height * scale,
    speed: cfg.speed,
    armorFactor: traits?.armorFactor ?? 1,
    frontalDot: traits?.frontalDot ?? 0,
    rootImmune: traits?.rootImmune ?? false,
    carryImmune: traits?.carryImmune ?? false,
    x,
    y: 0,
    z,
    prevX: x,
    prevY: 0,
    prevZ: z,
    vx: 0,
    vz: 0,
    yaw: 0,
    prevYaw: 0,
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
    waverUsed: false,
    waverT: 0,
    tameProgress: 0,
    graceT: TUNING.enemies.spawnGrace,
    state: 'spawn',
    stateT: 0,
    attackKind: null,
    attackDir: 0,
    attackX: 0,
    attackZ: 0,
    attackDone: false,
    telegraph: null,
    attackT: 0,
    attackDur: 0,
    attackSeq: 0,
    tokenHeld: false,
    aiT: 0,
    heroTauntT: 0,
    attackCd: 0.8,
    blinkCd: 0,
    hopPhase: 0,
    hopOffset: 0,
    chargeDist: 0,
    chargeHit: false,
    chargeMax: 0,
    applyStaggerT: 0,
    elite,
    pounceLeft: 0,
    anim: makeAnim(),
    flashSeq: 0,
    flashColor: 0xffffff,
    hitSeq: 0,
    hitDirX: 0,
    hitDirZ: 0,
    hitStrength: 0,
    isBoss: false,
  };
}

export function spawnEnemy(game: Game, wild: WildId, x: number, z: number, elite = false): EnemyState {
  const behaviour = wildBehaviour(wild);
  const e = createEnemyState(game.nextId++, wild, x, z, elite);
  const hpMul = game.stageDef.enemyHpMul;
  if (hpMul !== 1) {
    e.hp *= hpMul;
    e.maxHp *= hpMul;
  }
  const cfg = TUNING.enemies[wild];
  e.attackCd = randRange(game.rng, 0.5, 1.3);
  e.aiT = randRange(game.rng, 0, 1);
  e.y = behaviour.hoverY;
  e.prevY = e.y;
  game.enemies.push(e);
  const py = game.world.heightAt(x, z);
  game.vfx.burst('summon', { x, y: py + cfg.height * 0.5, z } as never, {
    color: 0x7a4fb0,
    radius: Math.max(1.2, cfg.radius * 2.4),
  });
  sfx(game, 'warn', x, z, 0.25, 0.7);
  return e;
}

export function updateEnemies(game: Game, dt: number): void {
  for (let i = game.enemies.length - 1; i >= 0; i--) {
    const e = game.enemies[i];
    if (!e || (e.state as string) === 'dead') continue;
    updateEnemyTimers(game, e, dt);
    if ((e.state as string) === 'dead') continue;
    if (e.isBoss) game.stageDef.boss.update(game, e as BossState, dt);
    else updateWild(game, e, dt);
  }
  separateEnemies(game);
}

function updateEnemyTimers(game: Game, e: EnemyState, dt: number): void {
  if (e.graceT > 0) {
    e.graceT = Math.max(0, e.graceT - dt);
    if (e.graceT <= 0 && e.state === 'spawn') e.state = 'circle';
  }
  if (e.markT > 0) {
    e.markT -= dt;
    if (e.markT <= 0) e.mark = null;
  }
  if (e.slowT > 0) {
    e.slowT -= dt;
    if (e.slowT <= 0) e.slowFactor = 1;
  }
  if (e.missT > 0) e.missT -= dt;
  if (e.aiT > 0) e.aiT -= dt;
  if (e.heroTauntT > 0) e.heroTauntT -= dt;
  if (e.burnT > 0) {
    e.burnT -= dt;
    e.burnTick -= dt;
    if (e.burnTick <= 0) {
      e.burnTick += TUNING.burnTick;
      const dmg = e.burnDps * TUNING.burnTick;
      damageEnemy(game, e, dmg, null, 'burn', { silentNumber: true, silentSound: true, noImpact: true });
      if (e.state === 'dead') return;
    }
    if (e.burnT <= 0) e.burnDps = 0;
  }
}

export function targetPos(game: Game, e: EnemyState): { x: number; z: number; isHero: boolean } {
  const h = game.activeHero();
  if (e.heroTauntT > 0) return { x: h.x, z: h.z, isHero: true };
  if (e.attackKind && e.attackKind.startsWith('assist')) {
    // handled elsewhere
  }
  if (e.aiT > 0 && game.assists.length > 0) {
    let assist = game.assists[0]!;
    let best = dist(e.x, e.z, assist.x, assist.z);
    for (const a of game.assists) {
      const d = dist(e.x, e.z, a.x, a.z);
      if (d < best) {
        best = d;
        assist = a;
      }
    }
    return { x: assist.x, z: assist.z, isHero: false };
  }
  return { x: h.x, z: h.z, isHero: true };
}

export function moveEnemy(game: Game, e: EnemyState, dx: number, dz: number, dt: number): number {
  const bx = e.vx * dt;
  const bz = e.vz * dt;
  const totalX = dx + bx;
  const totalZ = dz + bz;
  e.vx = damp(e.vx, 0, 0.16, dt);
  e.vz = damp(e.vz, 0, 0.16, dt);
  if (Math.abs(e.vx) < 0.02) e.vx = 0;
  if (Math.abs(e.vz) < 0.02) e.vz = 0;
  if (Math.abs(totalX) < 1e-6 && Math.abs(totalZ) < 1e-6) return 0;
  const ox = e.x;
  const oz = e.z;
  game.moveEntity(e.x, e.z, totalX, totalZ, e.radius);
  e.x = game.moveResX;
  e.z = game.moveResZ;
  return Math.hypot(e.x - ox, e.z - oz);
}

export function faceTarget(e: EnemyState, tx: number, tz: number, dt: number, turnRate: number): void {
  const want = yawFromDir(tx - e.x, tz - e.z);
  const d = wrapAngle(want - e.yaw);
  const maxStep = turnRate * dt;
  e.yaw = Math.abs(d) <= maxStep ? want : wrapAngle(e.yaw + Math.sign(d) * maxStep);
}

export function startEnemyTelegraph(
  game: Game,
  e: EnemyState,
  kind: string,
  dur: number,
  shape: TelegraphShape,
  dir: number = e.yaw,
  animDur: number = dur,
  anim: AnimName = 'windup'
): void {
  e.state = 'telegraph';
  e.attackT = 0;
  e.attackSeq++;
  e.attackDur = dur;
  e.attackKind = kind;
  e.attackDir = dir;
  e.attackDone = false;
  if (e.telegraph) e.telegraph.destroy();
  e.telegraph = game.vfx.telegraph(shape, true);
  e.telegraph.setProgress(0);
  setAnim(e.anim, anim, animDur);
}

export function requestEnemyToken(game: Game, e: EnemyState): boolean {
  return game.requestToken(e);
}

export function releaseEnemyToken(game: Game, e: EnemyState): void {
  releaseToken(game, e);
}

export function beginEnemyRecovery(e: EnemyState, seconds: number): void {
  e.state = 'recovery';
  e.stateT = seconds;
  e.anim.name = null;
  e.anim.seq++;
}

export function knockbackEnemy(e: EnemyState, dirX: number, dirZ: number, knockback: number): void {
  const l = Math.hypot(dirX, dirZ);
  if (l < 1e-4) return;
  const speed = knockback / TUNING.impact.knockbackTau;
  e.vx += (dirX / l) * speed;
  e.vz += (dirZ / l) * speed;
}

function updateWild(game: Game, e: EnemyState, dt: number): void {
  const wild = e.wild as WildId;
  const behaviour = wildBehaviour(wild);
  if (e.state === 'spawn') {
    e.y = behaviour.hoverY;
    return;
  }

  if (e.wavering) {
    e.waverT -= dt;
    if (e.waverT <= 0) {
      e.wavering = false;
      e.waverT = 0;
      e.tameProgress = 0;
      if (e.state === 'waver') e.state = 'circle';
      e.anim.name = null;
      e.anim.seq++;
      e.attackCd = Math.max(e.attackCd, 0.6);
    } else {
      e.y = behaviour.hoverY > 0 ? behaviour.hoverY - 0.05 + Math.sin(game.time * 5 + e.id) * 0.05 : 0;
      if (game.tameLoopActive && game.tameTarget !== e) {
        // another enemy is being tamed; nothing
      }
      return;
    }
  }

  if (e.state === 'stunned') {
    e.stunT -= dt;
    e.y = 0;
    const moved = moveEnemy(game, e, 0, 0, dt);
    void moved;
    if (e.stunT <= 0) {
      e.stunT = 0;
      releaseToken(game, e);
      e.state = 'circle';
      e.anim.name = null;
      e.anim.seq++;
      e.attackCd = Math.max(e.attackCd, 0.35);
    }
    return;
  }

  if (e.state === 'recovery') {
    e.stateT -= dt;
    moveEnemy(game, e, 0, 0, dt);
    if (e.stateT <= 0) {
      releaseToken(game, e);
      e.state = 'circle';
      e.attackKind = null;
      e.attackDir = 0;
      e.anim.name = null;
      e.anim.seq++;
    }
    return;
  }

  if (e.attackCd > 0) e.attackCd -= dt;
  if (e.blinkCd > 0) e.blinkCd -= dt;

  if (e.state === 'telegraph') {
    e.attackT += dt;
    const prog = Math.min(1, e.attackT / e.attackDur);
    e.telegraph?.setProgress(prog);
    moveEnemy(game, e, 0, 0, dt);
    if (behaviour.hoverY > 0) e.y = behaviour.hoverY + Math.sin(game.time * 4 + e.id) * 0.07;
    if (e.attackT >= e.attackDur) {
      behaviour.resolveAttack(game, e);
    }
    return;
  }

  if (e.state === 'charge') {
    behaviour.updateCharge?.(game, e, dt);
    return;
  }

  behaviour.updateIdle(game, e, dt);
}

function updateFernhopIdle(game: Game, e: EnemyState, dt: number): void {
  const tgt = targetPos(game, e);
  const tx = tgt.x;
  const tz = tgt.z;
  const dxT = tx - e.x;
  const dzT = tz - e.z;
  const dT = Math.hypot(dxT, dzT) || 1;
  const speed = e.speed * (e.slowT > 0 ? e.slowFactor : 1);
  e.hopPhase += dt * 7.5;
  faceTarget(e, tx, tz, dt, 9);
  let mx: number;
  let mz: number;
  if (dT > 3.4) {
    mx = dxT / dT;
    mz = dzT / dT;
  } else if (dT < 2.0) {
    mx = -dxT / dT;
    mz = -dzT / dT;
  } else {
    const side = e.id % 2 === 0 ? 1 : -1;
    mx = (-dzT / dT) * side * 0.8 + (dxT / dT) * (dT - 2.7) * 0.5;
    mz = (dxT / dT) * side * 0.8 + (dzT / dT) * (dT - 2.7) * 0.5;
  }
  const hop = 0.35 + 0.65 * Math.abs(Math.sin(e.hopPhase));
  const moved = moveEnemy(game, e, mx * speed * hop * dt, mz * speed * hop * dt, dt);
  e.y = moved > 0.0005 ? Math.abs(Math.sin(e.hopPhase)) * 0.28 : 0;
  if (e.attackCd <= 0 && dT < 7.0 && game.requestToken(e)) {
    e.pounceLeft = e.elite ? TUNING.elite.fernhopChain : 1;
    startFernhopPounce(game, e, tx, tz);
  }
}

function startFernhopPounce(game: Game, e: EnemyState, tx: number, tz: number): void {
  const F = TUNING.enemies.fernhop;
  let dx = tx - e.x;
  let dz = tz - e.z;
  const d = Math.hypot(dx, dz);
  if (d > 5.5) {
    dx = (dx / d) * 5.5;
    dz = (dz / d) * 5.5;
  }
  let ax = e.x + dx;
  let az = e.z + dz;
  // keep telegraph on walkable ground if possible
  if (!game.world.isWalkable(ax, az)) {
    game.moveEntity(e.x, e.z, dx, dz, e.radius);
    ax = game.moveResX;
    az = game.moveResZ;
  }
  e.attackX = ax;
  e.attackZ = az;
  e.y = 0;
  startEnemyTelegraph(
    game,
    e,
    'pounce',
    F.pounceTelegraph,
    { kind: 'circle', x: ax, z: az, radius: F.pounceRadius },
    yawFromDir(dx, dz)
  );
}

function resolveFernhopAttack(game: Game, e: EnemyState): void {
  const F = TUNING.enemies.fernhop;
  const tgt = targetPos(game, e);
  if (e.telegraph) {
    e.telegraph.destroy();
    e.telegraph = null;
  }
  e.x = e.attackX;
  e.z = e.attackZ;
  e.y = 0;
  const py = game.world.heightAt(e.x, e.z);
  game.vfx.burst('earthBurst', { x: e.x, y: py + 0.2, z: e.z } as never, { radius: F.pounceRadius });
  game.vfx.burst('dust', { x: e.x, y: py + 0.2, z: e.z } as never, { radius: F.pounceRadius });
  sfx(game, 'earthSlam', e.x, e.z, 0.45, 1.25);
  const h = game.activeHero();
  const miss = e.missT > 0 && game.rng() < TUNING.react.steam.missChance;
  if (tgt.isHero && !miss && dist(h.x, h.z, e.x, e.z) <= F.pounceRadius + h.radius * 0.5) {
    const dx = h.x - e.x;
    const dz = h.z - e.z;
    const l = Math.hypot(dx, dz) || 1;
    damageHero(game, h, F.pounceDamage, 'pounce', {
      dirX: dx / l,
      dirZ: dz / l,
      knockback: 2.2,
      attackerId: e.id,
    });
  }
  if (e.elite && e.pounceLeft > 1) {
    e.pounceLeft--;
    startFernhopPounce(game, e, tgt.x, tgt.z);
    return;
  }
  e.pounceLeft = 0;
  e.state = 'recovery';
  e.stateT = F.pounceRecovery;
  e.attackCd = F.attackCooldown * randRange(game.rng, 0.85, 1.2);
  e.anim.name = null;
  e.anim.seq++;
}

function resolveZephyrAttack(game: Game, e: EnemyState): void {
  const Z = TUNING.enemies.zephyrPip;
  const tgt = targetPos(game, e);
  if (e.telegraph) {
    e.telegraph.destroy();
    e.telegraph = null;
  }
  const baseYaw = e.attackDir;
  const miss = e.missT > 0 && game.rng() < TUNING.react.steam.missChance;
  for (let i = 0; i < Z.dartCount; i++) {
    const off = (i - (Z.dartCount - 1) / 2) * Z.dartSpread;
    const yaw = baseYaw + off + (miss ? (game.rng() - 0.5) * 0.5 : 0);
    const dx = Math.sin(yaw);
    const dz = Math.cos(yaw);
    game.spawnProjectile({
      kind: 'enemyDart',
      element: 'wind',
      owner: 'enemy',
      source: 'dart',
      x: e.x + dx * 0.6,
      y: game.world.heightAt(e.x, e.z) + 0.9,
      z: e.z + dz * 0.6,
      dirX: dx,
      dirZ: dz,
      speed: Z.dartSpeed,
      radius: 0.34,
      damage: Z.dartDamage,
      maxT: Z.dartLife,
      homing: 0,
      ignoreHero: !tgt.isHero,
      ownerId: e.id,
    });
  }
  // gusts fan nearby flames
  let fanned = false;
  for (let ring = 1; ring <= 3 && !fanned; ring++) {
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2;
      const s = game.world.sampleSurface(e.x + Math.sin(a) * ring * 2, e.z + Math.cos(a) * ring * 2);
      if (s.burning > 0.1) {
        fanned = true;
        break;
      }
    }
  }
  if (fanned) {
    game.igniteFire(e.x + Math.sin(baseYaw) * 3.0, e.z + Math.cos(baseYaw) * 3.0, 1.8);
  }
  if (e.elite) {
    const h = game.activeHero();
    game.spawnGustZone(h.x, h.z);
  }
  sfx(game, 'windCast', e.x, e.z, 0.7);
  if (e.anim.name) {
    e.anim.name = null;
    e.anim.seq++;
  }
  e.state = 'recovery';
  e.stateT = Z.recovery;
  e.attackCd = Z.attackCooldown * randRange(game.rng, 0.85, 1.2);
}

function resolveHoneyguardAttack(game: Game, e: EnemyState): void {
  const H = TUNING.enemies.honeyguard;
  if (e.attackKind === 'slam') {
    if (e.telegraph) {
      e.telegraph.destroy();
      e.telegraph = null;
    }
    const py = game.world.heightAt(e.x, e.z);
    game.vfx.burst('earthBurst', { x: e.x, y: py + 0.25, z: e.z } as never, { radius: H.slamRange });
    game.vfx.burst('dust', { x: e.x, y: py + 0.2, z: e.z } as never, { radius: H.slamRange });
    sfx(game, 'earthSlam', e.x, e.z, 0.9);
    game.shake(0.35);
    game.rule?.onHeavySlam?.(game, e.x, e.z, false);
    if (e.elite) game.spawnShockRing(e.x, e.z);
    const h = game.activeHero();
    const dx = h.x - e.x;
    const dz = h.z - e.z;
    const d = Math.hypot(dx, dz) || 1;
    const miss = e.missT > 0 && game.rng() < TUNING.react.steam.missChance;
    const tgt = targetPos(game, e);
    if (tgt.isHero && !miss) {
      const ang = Math.abs(angleDiff(yawFromDir(dx, dz), e.attackDir));
      if (d <= H.slamRange + h.radius * 0.5 && ang <= H.slamAngle / 2 + 0.08) {
        damageHero(game, h, H.slamDamage, 'slam', {
          dirX: dx / d,
          dirZ: dz / d,
          knockback: 3.2,
          attackerId: e.id,
        });
      }
    }
    e.state = 'recovery';
    e.stateT = H.slamRecovery;
    e.attackCd = H.attackCooldown * randRange(game.rng, 0.85, 1.2);
    e.attackKind = null;
    e.anim.name = null;
    e.anim.seq++;
    return;
  }
  if (e.attackKind === 'charge') {
    if (e.telegraph) {
      e.telegraph.destroy();
      e.telegraph = null;
    }
    e.state = 'charge';
    e.stateT = 0;
    e.chargeDist = 0;
    e.chargeHit = false;
    e.chargeMax = H.chargeRange;
    if (e.anim.name !== 'charge') setAnim(e.anim, 'charge', 1);
    sfx(game, 'earthSlam', e.x, e.z, 0.4, 0.8);
  }
}

function updateHoneyCharge(game: Game, e: EnemyState, dt: number): void {
  const H = TUNING.enemies.honeyguard;
  const speed = H.chargeSpeed;
  const step = speed * dt;
  const nx = e.x + Math.sin(e.attackDir) * step;
  const nz = e.z + Math.cos(e.attackDir) * step;
  const walk = game.world.isWalkable(nx, nz);
  game.moveEntity(e.x, e.z, Math.sin(e.attackDir) * step, Math.cos(e.attackDir) * step, e.radius);
  const moved = Math.hypot(game.moveResX - e.x, game.moveResZ - e.z);
  e.x = game.moveResX;
  e.z = game.moveResZ;
  e.chargeDist += moved;
  const h = game.activeHero();
  if (e.aiT > 0 && game.assists.length > 0) {
    let a = game.assists[0]!;
    for (const cand of game.assists) {
      if (dist(cand.x, cand.z, e.x, e.z) < dist(a.x, a.z, e.x, e.z)) a = cand;
    }
    if (!e.chargeHit && dist(a.x, a.z, e.x, e.z) <= e.radius + 0.75) e.chargeHit = true;
  } else if (!e.chargeHit && dist(h.x, h.z, e.x, e.z) <= e.radius + h.radius + 0.55) {
    e.chargeHit = true;
    const dx = h.x - e.x;
    const dz = h.z - e.z;
    const l = Math.hypot(dx, dz) || 1;
    damageHero(game, h, H.chargeDamage, 'charge', {
      dirX: dx / l,
      dirZ: dz / l,
      knockback: 3.6,
      attackerId: e.id,
    });
  }
  if (!walk || moved < step * 0.35) {
    // slammed into an edge or barrier: stun
    if (e.anim.name) {
      e.anim.name = null;
      e.anim.seq++;
    }
    e.state = 'stunned';
    e.stunT = H.chargeStun;
    e.stateT = 0;
    e.attackKind = null;
    releaseToken(game, e);
    setAnim(e.anim, 'stun', H.chargeStun);
    game.vfx.burst('dust', { x: e.x, y: game.world.heightAt(e.x, e.z) + 0.4, z: e.z } as never, { radius: 2 });
    sfx(game, 'critHit', e.x, e.z, 0.7, 0.8);
    game.shake(0.35);
    return;
  }
  if (e.chargeDist >= e.chargeMax || e.chargeHit) {
    if (e.anim.name === 'charge') {
      e.anim.name = null;
      e.anim.seq++;
    }
    e.state = 'recovery';
    e.stateT = H.chargeRecovery;
    e.attackKind = null;
    e.attackCd = H.attackCooldown * randRange(game.rng, 0.85, 1.2);
  }
}

function updateZephyrIdle(game: Game, e: EnemyState, dt: number): void {
  const Z = TUNING.enemies.zephyrPip;
  const tgt = targetPos(game, e);
  const tx = tgt.x;
  const tz = tgt.z;
  const dxT = tx - e.x;
  const dzT = tz - e.z;
  const dT = Math.hypot(dxT, dzT) || 1;
  const speed = e.speed * (e.slowT > 0 ? e.slowFactor : 1);
  faceTarget(e, tx, tz, dt, 10);
  e.y = 0.35 + Math.sin(game.time * 4 + e.id) * 0.07;
  if (dT < Z.blinkRadius && e.blinkCd <= 0) {
    // blink away from the target
    const base = Math.atan2(e.x - tx, e.z - tz);
    let placed = false;
    for (let i = 0; i < 7; i++) {
      const a = base + (game.rng() - 0.5) * 2.2;
      const bx = tx + Math.sin(a) * (Z.keepDistance + 0.6);
      const bz = tz + Math.cos(a) * (Z.keepDistance + 0.6);
      if (game.world.isWalkable(bx, bz) && game.withinArena(bx, bz, e.radius)) {
        game.vfx.burst('windBurst', { x: e.x, y: game.world.heightAt(e.x, e.z) + 0.7, z: e.z } as never, {
          radius: 1.2,
        });
        e.x = bx;
        e.z = bz;
        e.y = 0.35;
        game.vfx.burst('swapIn', { x: e.x, y: game.world.heightAt(e.x, e.z) + 0.7, z: e.z } as never, {
          color: 0x9fd8ff,
        });
        sfx(game, 'dodge', e.x, e.z, 0.5, 1.3);
        e.blinkCd = Z.blinkCooldown;
        placed = true;
        break;
      }
    }
    if (placed) return;
  }
  if (e.attackCd <= 0 && dT <= 14 && game.requestToken(e)) {
    const yaw = yawFromDir(dxT, dzT);
    startEnemyTelegraph(
      game,
      e,
      'darts',
      Z.dartTelegraph,
      {
        kind: 'line',
        x: e.x,
        z: e.z,
        dir: yaw,
        length: 9,
        width: 1.5,
      },
      yaw
    );
    return;
  }
  let mx: number;
  let mz: number;
  if (dT < Z.keepDistance - 1.8) {
    mx = -dxT / dT;
    mz = -dzT / dT;
  } else if (dT > Z.keepDistance + 1.8) {
    mx = dxT / dT;
    mz = dzT / dT;
  } else {
    const side = e.id % 2 === 0 ? 1 : -1;
    mx = (-dzT / dT) * side;
    mz = (dxT / dT) * side;
  }
  moveEnemy(game, e, mx * speed * dt, mz * speed * dt, dt);
}

function updateHoneyguardIdle(game: Game, e: EnemyState, dt: number): void {
  const H = TUNING.enemies.honeyguard;
  const tgt = targetPos(game, e);
  const tx = tgt.x;
  const tz = tgt.z;
  const dxT = tx - e.x;
  const dzT = tz - e.z;
  const dT = Math.hypot(dxT, dzT) || 1;
  const speed = e.speed * (e.slowT > 0 ? e.slowFactor : 1);
  faceTarget(e, tx, tz, dt, 4.5);
  e.y = 0;
  if (e.attackCd <= 0 && game.requestToken(e)) {
    const yaw = yawFromDir(dxT, dzT);
    if (dT > H.chargeMinDist && dT <= 12.5) {
      startEnemyTelegraph(
        game,
        e,
        'charge',
        H.chargeTelegraph,
        {
          kind: 'line',
          x: e.x,
          z: e.z,
          dir: yaw,
          length: H.chargeRange,
          width: H.chargeWidth,
        },
        yaw
      );
      return;
    }
    if (dT <= H.slamRange + 0.5) {
      startEnemyTelegraph(
        game,
        e,
        'slam',
        H.slamTelegraph,
        {
          kind: 'cone',
          x: e.x,
          z: e.z,
          dir: yaw,
          radius: H.slamRange,
          angle: H.slamAngle,
        },
        yaw
      );
      return;
    }
    releaseToken(game, e);
  }
  if (dT > 2.8) {
    moveEnemy(game, e, (dxT / dT) * speed * dt, (dzT / dT) * speed * dt, dt);
  }
}

function updateFoxfireIdle(game: Game, e: EnemyState, dt: number): void {
  const F = TUNING.enemies.foxfire;
  const h = game.activeHero();
  const dx = h.x - e.x;
  const dz = h.z - e.z;
  const d = Math.hypot(dx, dz) || 1;
  faceTarget(e, h.x, h.z, dt, 8);
  e.y = 0.25 + Math.sin(game.time * 4 + e.id) * 0.06;
  if (d < F.blinkRange && e.blinkCd <= 0) {
    const base = Math.atan2(e.x - h.x, e.z - h.z);
    for (let i = 0; i < 7; i++) {
      const a = base + (game.rng() - 0.5) * 2.2;
      const bx = h.x + Math.sin(a) * F.blinkDistance;
      const bz = h.z + Math.cos(a) * F.blinkDistance;
      if (game.world.isWalkable(bx, bz) && game.withinArena(bx, bz, e.radius)) {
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
    moveEnemy(game, e, (dx / d) * speed * dt, (dz / d) * speed * dt, dt);
  } else if (d < F.keepDistance - 1.5) {
    moveEnemy(game, e, (-dx / d) * speed * dt, (-dz / d) * speed * dt, dt);
  } else {
    const side = e.id % 2 === 0 ? 1 : -1;
    moveEnemy(game, e, (-dz / d) * side * speed * 0.4 * dt, (dx / d) * side * speed * 0.4 * dt, dt);
  }
}

function resolveFoxfireAttack(game: Game, e: EnemyState): void {
  const F = TUNING.enemies.foxfire;
  if (e.telegraph) {
    e.telegraph.destroy();
    e.telegraph = null;
  }
  if (e.attackKind !== 'lob') return;
  const py = game.world.heightAt(e.attackX, e.attackZ);
  game.vfx.burst('fireBurst', { x: e.attackX, y: py + 0.3, z: e.attackZ } as never, { radius: F.lobRadius });
  sfx(game, 'fireBurst', e.attackX, e.attackZ, 0.6);
  const h = game.activeHero();
  if (!h.down && dist(h.x, h.z, e.attackX, e.attackZ) <= F.lobRadius + h.radius * 0.5) {
    damageHero(game, h, F.lobDamage, 'lob', { attackerId: e.id });
  }
  e.state = 'recovery';
  e.stateT = 0.45;
  e.attackCd = F.attackCooldown * randRange(game.rng, 0.85, 1.2);
  e.anim.name = null;
  e.anim.seq++;
}

function updateBasaltuskIdle(game: Game, e: EnemyState, dt: number): void {
  const B = TUNING.enemies.basaltusk;
  const h = game.activeHero();
  const dx = h.x - e.x;
  const dz = h.z - e.z;
  const d = Math.hypot(dx, dz) || 1;
  faceTarget(e, h.x, h.z, dt, 4.5);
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
  if (d > 2.5) moveEnemy(game, e, (dx / d) * speed * dt, (dz / d) * speed * dt, dt);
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

function updateBasaltuskCharge(game: Game, e: EnemyState, dt: number): void {
  const B = TUNING.enemies.basaltusk;
  const step = B.chargeSpeed * dt;
  const nx = e.x + Math.sin(e.attackDir) * step;
  const nz = e.z + Math.cos(e.attackDir) * step;
  const walk = game.world.isWalkable(nx, nz);
  game.moveEntity(e.x, e.z, Math.sin(e.attackDir) * step, Math.cos(e.attackDir) * step, e.radius);
  const moved = Math.hypot(game.moveResX - e.x, game.moveResZ - e.z);
  e.x = game.moveResX;
  e.z = game.moveResZ;
  e.chargeDist += moved;
  const h = game.activeHero();
  if (!e.chargeHit && !h.down && dist(h.x, h.z, e.x, e.z) <= e.radius + h.radius + 0.5) {
    e.chargeHit = true;
    const dx = h.x - e.x;
    const dz = h.z - e.z;
    const l = Math.hypot(dx, dz) || 1;
    damageHero(game, h, B.chargeDamage, 'charge', {
      dirX: dx / l,
      dirZ: dz / l,
      knockback: 3.2,
      attackerId: e.id,
    });
  }
  if (!walk || moved < step * 0.35) {
    e.state = 'stunned';
    e.stunT = B.glassStun;
    e.stateT = 0;
    e.attackKind = null;
    releaseToken(game, e);
    setAnim(e.anim, 'stun', B.glassStun);
    game.vfx.burst('dust', { x: e.x, y: game.world.heightAt(e.x, e.z) + 0.4, z: e.z } as never, { radius: 2 });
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
    e.attackCd = B.attackCooldown * randRange(game.rng, 0.85, 1.2);
  }
}

function updateKettletoadIdle(game: Game, e: EnemyState, dt: number): void {
  const K = TUNING.enemies.kettletoad;
  const h = game.activeHero();
  const dx = h.x - e.x;
  const dz = h.z - e.z;
  const d = Math.hypot(dx, dz) || 1;
  faceTarget(e, h.x, h.z, dt, 7);
  e.hopPhase += dt * 6;
  const speed = e.speed * (e.slowT > 0 ? e.slowFactor : 1);
  if (e.attackCd <= 0 && d <= K.ringRadius + 2 && game.requestToken(e)) {
    startEnemyTelegraph(
      game,
      e,
      'swell',
      K.swellTime,
      { kind: 'ring', x: e.x, z: e.z, inner: K.ringRadius - K.ringWidth, outer: K.ringRadius + K.ringWidth },
      yawFromDir(dx, dz),
      K.swellTime,
      'windup'
    );
    sfx(game, 'kettleWhistle', e.x, e.z, 0.5);
    return;
  }
  const hop = 0.35 + 0.65 * Math.abs(Math.sin(e.hopPhase));
  if (d > 3.2) {
    const moved = moveEnemy(game, e, (dx / d) * speed * hop * dt, (dz / d) * speed * hop * dt, dt);
    e.y = moved > 0.0005 ? Math.abs(Math.sin(e.hopPhase)) * 0.22 : 0;
  } else {
    moveEnemy(game, e, 0, 0, dt);
    e.y = Math.abs(Math.sin(e.hopPhase)) * 0.08;
  }
}

function resolveKettletoadAttack(game: Game, e: EnemyState): void {
  const K = TUNING.enemies.kettletoad;
  if (e.telegraph) {
    e.telegraph.destroy();
    e.telegraph = null;
  }
  if (e.attackKind !== 'swell') return;
  const py = game.world.heightAt(e.x, e.z);
  game.vfx.burst('steam', { x: e.x, y: py + 0.4, z: e.z } as never, { radius: K.ringRadius });
  game.vfx.burst('waterBurst', { x: e.x, y: py + 0.3, z: e.z } as never, { radius: K.ringRadius });
  sfx(game, 'steam', e.x, e.z, 0.7);
  const h = game.activeHero();
  const d = Math.hypot(h.x - e.x, h.z - e.z);
  const inner = K.ringRadius - K.ringWidth * 0.5 - h.radius * 0.5;
  const outer = K.ringRadius + K.ringWidth * 0.5 + h.radius * 0.5;
  if (!h.down && d >= Math.max(0, inner) && d <= outer) {
    damageHero(game, h, K.ringDamage, 'ring', { attackerId: e.id });
  }
  e.state = 'recovery';
  e.stateT = 0.55;
  e.attackCd = K.attackCooldown * randRange(game.rng, 0.85, 1.2);
  e.anim.name = null;
  e.anim.seq++;
}

registerWild('fernhop', {
  color: ENEMY_COLORS.fernhop,
  hoverY: 0,
  updateIdle: updateFernhopIdle,
  resolveAttack: resolveFernhopAttack,
});

registerWild('zephyrPip', {
  color: ENEMY_COLORS.zephyrPip,
  hoverY: 0.35,
  updateIdle: updateZephyrIdle,
  resolveAttack: resolveZephyrAttack,
});

registerWild('honeyguard', {
  color: ENEMY_COLORS.honeyguard,
  hoverY: 0,
  updateIdle: updateHoneyguardIdle,
  resolveAttack: resolveHoneyguardAttack,
  updateCharge: updateHoneyCharge,
});

registerWild('foxfire', {
  color: ENEMY_COLORS.foxfire,
  hoverY: 0.25,
  updateIdle: updateFoxfireIdle,
  resolveAttack: resolveFoxfireAttack,
});

registerWild('basaltusk', {
  color: ENEMY_COLORS.basaltusk,
  hoverY: 0,
  updateIdle: updateBasaltuskIdle,
  resolveAttack: resolveBasaltuskAttack,
  updateCharge: updateBasaltuskCharge,
});

registerWild('kettletoad', {
  color: ENEMY_COLORS.kettletoad,
  hoverY: 0,
  updateIdle: updateKettletoadIdle,
  resolveAttack: resolveKettletoadAttack,
});

function separateEnemies(game: Game): void {
  const list = game.enemies;
  for (let i = 0; i < list.length; i++) {
    const a = list[i];
    if (a.state === 'dead' || a.graceT > 0 || a.state === 'charge') continue;
    for (let j = i + 1; j < list.length; j++) {
      const b = list[j];
      if (b.state === 'dead' || b.graceT > 0 || b.state === 'charge') continue;
      if (a.isBoss || b.isBoss) continue;
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const minD = (a.radius + b.radius) * 0.92;
      const d = Math.hypot(dx, dz);
      if (d > 1e-4 && d < minD) {
        const push = (minD - d) * (TUNING.enemySeparation * 0.5);
        const nx = dx / d;
        const nz = dz / d;
        game.moveEntity(a.x, a.z, -nx * push, -nz * push, a.radius);
        a.x = game.moveResX;
        a.z = game.moveResZ;
        game.moveEntity(b.x, b.z, nx * push, nz * push, b.radius);
        b.x = game.moveResX;
        b.z = game.moveResZ;
      }
    }
  }
}

export function enemyTelegraphCancel(game: Game, e: EnemyState): void {
  cancelEnemyAttack(game, e);
}

export function applyEnemyStagger(game: Game, e: EnemyState, seconds: number): void {
  staggerEnemy(game, e, seconds);
}
