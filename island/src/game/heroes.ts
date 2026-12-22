import type { Element, HeroId, VfxName } from '../core/contracts.ts';
import type { Game } from './sim.ts';
import type { EnemyState, HeroState, InputFrame } from './entities.ts';
import { makeAnim, setAnim } from './entities.ts';
import { HEROES, TUNING } from './tuning.ts';
import {
  angleDiff, clamp, damp, dirFromYaw, dist, elementBurst, elementCast, lerp, wrapAngle, yawFromDir,
} from './util.ts';
import {
  damageEnemy, healHero, healTeam, reviveLongestDown, sfx, startWaver,
} from './combat.ts';
import {
  abilityUsefulRange, attackUsefulRange, autoDodgeDirection, dirTowardTarget, isTargetable, leapLanding,
  pickSoftLockTarget,
} from './targeting.ts';

export function createHeroState(index: number, id: HeroId): HeroState {
  const def = HEROES[id];
  return {
    index, id, name: def.name, element: def.element,
    hp: def.hp, maxHp: def.hp, speed: def.speed, radius: def.radius * TUNING.visual.heroScale, height: def.height,
    x: 0, y: 0, z: 0, prevX: 0, prevY: 0, prevZ: 0, vx: 0, vz: 0, yaw: 0, prevYaw: 0,
    active: index === 0, down: false, downAt: 0,
    cooldowns: { q: 0, e: 0, swap: 0 },
    invuln: 0, hurtTimer: 0, shieldTimer: 0, burnFlash: 0,
    dodgeCharges: TUNING.dodge.charges, dodgeCd: 0, dodgeActive: false, dodgeT: 0,
    dodgeDirX: 0, dodgeDirZ: -1, dodgePerfectDone: false, dodgeTrailT: 0,
    attacking: false, attackStep: 0, attackPhase: 'windup', attackTimer: 0,
    attackDirX: 0, attackDirZ: -1, attackHitDone: false, attackHits: 0,
    dashT: 0, dashDirX: 0, dashDirZ: -1, dashIgniteT: 0, dashHits: new Set(),
    castKind: null, castT: 0,
    leapT: 0, leapDur: 0, leapStartX: 0, leapStartZ: 0, leapTargetX: 0, leapTargetZ: 0,
    anim: makeAnim(), flashSeq: 0, flashColor: 0xffffff, flashDur: 0.16, hitAnimT: 0, stepDist: 0, targetId: -1,
  };
}

export function createHeroStates(): HeroState[] {
  return [
    createHeroState(0, 'cinderKit'),
    createHeroState(1, 'cometPup'),
    createHeroState(2, 'rippleDrake'),
  ];
}

export function placeHeroes(game: Game, x: number, z: number, yaw: number): void {
  for (let i = 0; i < game.heroes.length; i++) {
    const h = game.heroes[i];
    const a = yaw + i * 2.1;
    h.x = x + Math.sin(a) * 0.9;
    h.z = z + Math.cos(a) * 0.9;
    h.prevX = h.x; h.prevZ = h.z; h.prevY = 0; h.y = 0;
    h.vx = 0; h.vz = 0;
    h.yaw = yaw; h.prevYaw = yaw;
  }
  game.setActiveHero(0, true, true);
}

export function tickHeroTimers(game: Game, dt: number): void {
  const cdRate = game.bondedT > 0 ? TUNING.enemies.bondedCooldownRate : 1;
  const cdDt = dt * cdRate;
  for (const h of game.heroes) {
    h.cooldowns.q = Math.max(0, h.cooldowns.q - cdDt);
    h.cooldowns.e = Math.max(0, h.cooldowns.e - cdDt);
    h.cooldowns.swap = Math.max(0, h.cooldowns.swap - cdDt);
    h.invuln = Math.max(0, h.invuln - dt);
    h.hurtTimer = Math.max(0, h.hurtTimer - dt);
    h.shieldTimer = Math.max(0, h.shieldTimer - dt);
    if (h.dodgeCd > 0 && h.dodgeCharges < TUNING.dodge.charges) {
      h.dodgeCd -= dt;
      if (h.dodgeCd <= 0) {
        h.dodgeCharges = Math.min(TUNING.dodge.charges, h.dodgeCharges + 1);
        h.dodgeCd = h.dodgeCharges < TUNING.dodge.charges ? TUNING.dodge.cooldown : 0;
      }
    } else if (h.dodgeCharges >= TUNING.dodge.charges) {
      h.dodgeCd = 0;
    }
    if (!h.active && !h.down) {
      h.hp = Math.min(h.maxHp, h.hp + TUNING.benchedRegen * dt);
    }
  }
}

export interface Buffers {
  attack: number;
  dodge: number;
  q: number;
  e: number;
  swap: number;
  pick: number;
  pickT: number;
}

/** One-shot presses waiting for the next fixed step. */
export interface PressLatch { attack: boolean; dodge: boolean; q: boolean; e: boolean; swap: boolean; pick: number }

export function createLatch(): PressLatch {
  return { attack: false, dodge: false, q: false, e: false, swap: false, pick: -1 };
}

export function clearLatch(l: PressLatch): void {
  l.attack = false; l.dodge = false; l.q = false; l.e = false; l.swap = false; l.pick = -1;
}

export function latchFrame(l: PressLatch, frame: InputFrame): void {
  if (frame.attackPressed) l.attack = true;
  if (frame.dodgePressed) l.dodge = true;
  if (frame.qPressed) l.q = true;
  if (frame.ePressed) l.e = true;
  if (frame.swapPressed) l.swap = true;
  if (frame.pickHero >= 0) l.pick = frame.pickHero;
}

export function createBuffers(): Buffers {
  return { attack: 0, dodge: 0, q: 0, e: 0, swap: 0, pick: -1, pickT: 0 };
}

export function updateActiveHero(game: Game, frame: InputFrame, dt: number): void {
  const hero = game.activeHero();
  if (hero.down) return;
  const buf = game.buffers;
  const bTime = TUNING.inputBuffer;
  const latch = game.latch;
  const pAttack = frame.attackPressed || latch.attack;
  const pDodge = frame.dodgePressed || latch.dodge;
  const pQ = frame.qPressed || latch.q;
  const pE = frame.ePressed || latch.e;
  const pSwap = frame.swapPressed || latch.swap;
  const pick = frame.pickHero >= 0 ? frame.pickHero : latch.pick;
  clearLatch(latch);

  const press = (key: 'dodge' | 'q' | 'e' | 'swap', flag: boolean) => {
    if (!flag) return;
    if (buf[key] > 0 && game.denyPending[key]) game.denyAction(key);
    buf[key] = bTime;
    game.denyPending[key] = true;
  };
  if (pAttack) buf.attack = bTime;
  press('dodge', pDodge);
  press('q', pQ);
  press('e', pE);
  press('swap', pSwap || pick >= 0);
  if (pick >= 0) {
    buf.pick = pick;
    buf.pickT = bTime;
  }

  buf.attack = Math.max(0, buf.attack - dt);
  buf.dodge = Math.max(0, buf.dodge - dt);
  buf.q = Math.max(0, buf.q - dt);
  buf.e = Math.max(0, buf.e - dt);
  buf.swap = Math.max(0, buf.swap - dt);
  buf.pickT = Math.max(0, buf.pickT - dt);
  if (buf.pickT <= 0) buf.pick = -1;
  for (const key of ['dodge', 'q', 'e', 'swap'] as const) {
    if (buf[key] <= 0 && game.denyPending[key]) {
      buf[key] = 0;
      game.denyPending[key] = false;
      game.denyAction(key);
    }
  }

  const auto = !!frame.autoAim;
  let aimX = frame.aimX;
  let aimZ = frame.aimZ;
  let prefYaw = hero.yaw;
  let moving = false;
  if (auto) {
    if (Math.hypot(frame.moveX, frame.moveZ) > 1e-4) {
      moving = true;
      prefYaw = yawFromDir(frame.moveX, frame.moveZ);
    }
    aimX = Math.sin(prefYaw);
    aimZ = Math.cos(prefYaw);
    const lock = pickSoftLockTarget(game.enemies, {
      heroX: hero.x, heroZ: hero.z, preferredYaw: prefYaw, moving,
      range: attackUsefulRange(hero.id, hero.attackStep), currentId: hero.targetId,
    });
    hero.targetId = lock ? lock.id : -1;
  } else {
    hero.targetId = -1;
    const aimLen = Math.hypot(aimX, aimZ);
    if (aimLen < 1e-4) {
      aimX = Math.sin(hero.yaw);
      aimZ = Math.cos(hero.yaw);
    } else {
      aimX /= aimLen;
      aimZ /= aimLen;
    }
  }
  const wantAttack = frame.attackHeld || buf.attack > 0;

  // 1. ongoing locked states
  if (hero.leapDur > 0) {
    updateLeap(game, hero, dt);
    updateTame(game, hero, frame, dt);
    return;
  }
  if (hero.dashT > 0) {
    updateDash(game, hero, dt);
    updateTame(game, hero, frame, dt);
    return;
  }
  if (hero.dodgeActive) {
    updateDodge(game, hero, dt);
    updateTame(game, hero, frame, dt);
    return;
  }
  if (hero.castKind === 'blazeRing') {
    updateCast(game, hero, dt);
    updateTame(game, hero, frame, dt);
    moveHero(game, hero, frame, dt, 0.25);
    return;
  }

  const canCast = !hero.attacking || hero.attackPhase === 'recovery';

  // 2. swap
  if (buf.swap > 0 || buf.pick >= 0) {
    if (trySwap(game, hero, buf.pick, buf.swap > 0)) {
      buf.swap = 0;
      buf.pick = -1;
      buf.pickT = 0;
      game.denyPending.swap = false;
      updateTame(game, game.activeHero(), frame, dt);
      return;
    }
  }

  // 3. dodge
  if (buf.dodge > 0 && hero.dodgeCharges > 0) {
    buf.dodge = 0;
    game.denyPending.dodge = false;
    startDodge(game, hero, frame, auto);
    updateDodge(game, hero, dt);
    updateTame(game, hero, frame, dt);
    return;
  }

  // 4. abilities
  if (buf.q > 0 && canCast && hero.cooldowns.q <= 0) {
    let qx = aimX;
    let qz = aimZ;
    let qTarget: EnemyState | null = null;
    if (auto) {
      qTarget = pickSoftLockTarget(game.enemies, {
        heroX: hero.x, heroZ: hero.z, preferredYaw: prefYaw, moving,
        range: abilityUsefulRange(hero.id, 'q'), currentId: hero.targetId,
      });
      if (qTarget) hero.targetId = qTarget.id;
      const d = dirTowardTarget(hero.x, hero.z, qTarget, prefYaw);
      qx = d.x; qz = d.z;
    }
    if (castQ(game, hero, frame, qx, qz, auto ? qTarget : null, auto, prefYaw)) {
      buf.q = 0;
      game.denyPending.q = false;
      game.onAbilityUsed?.(hero, 'q');
      updateTame(game, hero, frame, dt);
      return;
    }
  }
  if (buf.e > 0 && canCast && hero.cooldowns.e <= 0) {
    let ex = aimX;
    let ez = aimZ;
    if (auto) {
      const er = abilityUsefulRange(hero.id, 'e');
      if (er > 0) {
        const eTarget = pickSoftLockTarget(game.enemies, {
          heroX: hero.x, heroZ: hero.z, preferredYaw: prefYaw, moving, range: er, currentId: hero.targetId,
        });
        if (eTarget) hero.targetId = eTarget.id;
        const d = dirTowardTarget(hero.x, hero.z, eTarget, prefYaw);
        ex = d.x; ez = d.z;
      } else {
        ex = Math.sin(prefYaw);
        ez = Math.cos(prefYaw);
      }
    }
    if (castE(game, hero, frame, ex, ez)) {
      buf.e = 0;
      game.denyPending.e = false;
      game.onAbilityUsed?.(hero, 'e');
      updateTame(game, hero, frame, dt);
      return;
    }
  }

  // 5. attack state machine
  if (hero.attacking) {
    updateAttack(game, hero, dt, wantAttack, auto, prefYaw, moving, aimX, aimZ);
  } else if (wantAttack && !hero.dodgeActive) {
    let dx = aimX;
    let dz = aimZ;
    if (auto) {
      const d = autoAttackDir(game, hero, hero.attackStep, prefYaw, moving);
      dx = d.x; dz = d.z;
    }
    startAttack(game, hero, dx, dz);
    buf.attack = 0;
  }

  // 6. movement / facing
  if (hero.attacking) {
    const recovering = hero.attackPhase === 'recovery';
    if (auto) {
      hero.yaw = recovering ? (moving ? prefYaw : hero.yaw) : yawFromDir(hero.attackDirX, hero.attackDirZ);
    } else {
      hero.yaw = recovering ? yawFromDir(aimX, aimZ) : yawFromDir(hero.attackDirX, hero.attackDirZ);
    }
    moveHero(game, hero, frame, dt, recovering ? TUNING.attackMoveRecovery : TUNING.attackMoveWindup);
  } else {
    if (auto) {
      if (moving) hero.yaw = prefYaw;
    } else {
      hero.yaw = yawFromDir(aimX, aimZ);
    }
    moveHero(game, hero, frame, dt, 1);
  }

  // 7. taming
  updateTame(game, hero, frame, dt);
}

function autoAttackDir(
  game: Game, hero: HeroState, stepIdx: number, prefYaw: number, moving: boolean,
): { x: number; z: number } {
  const target = pickSoftLockTarget(game.enemies, {
    heroX: hero.x, heroZ: hero.z, preferredYaw: prefYaw, moving,
    range: attackUsefulRange(hero.id, stepIdx), currentId: hero.targetId,
  });
  if (target) {
    hero.targetId = target.id;
    return dirTowardTarget(hero.x, hero.z, target, prefYaw);
  }
  return { x: Math.sin(prefYaw), z: Math.cos(prefYaw) };
}

function moveHero(game: Game, hero: HeroState, frame: InputFrame, dt: number, factor: number): void {
  let mx = frame.moveX;
  let mz = frame.moveZ;
  const ml = Math.hypot(mx, mz);
  if (ml > 1e-4) {
    mx /= ml;
    mz /= ml;
  } else {
    mx = 0;
    mz = 0;
  }
  const targetVx = mx * hero.speed * factor;
  const targetVz = mz * hero.speed * factor;
  const accel = factor > 0 ? TUNING.moveAccelTime : 0.05;
  hero.vx = damp(hero.vx, targetVx, accel, dt);
  hero.vz = damp(hero.vz, targetVz, accel, dt);
  if (Math.abs(hero.vx) < 0.01) hero.vx = 0;
  if (Math.abs(hero.vz) < 0.01) hero.vz = 0;
  if (hero.vx !== 0 || hero.vz !== 0) {
    game.moveHeroWalk(hero.x, hero.z, hero.vx * dt, hero.vz * dt, hero.radius, dt);
    const movedX = game.moveResX - hero.x;
    const movedZ = game.moveResZ - hero.z;
    hero.x = game.moveResX;
    hero.z = game.moveResZ;
    hero.stepDist += Math.hypot(movedX, movedZ);
    if (hero.stepDist > 1.3) {
      hero.stepDist = 0;
    }
  }
  hero.y = 0;
}

function startAttack(game: Game, hero: HeroState, aimX: number, aimZ: number): void {
  hero.attackStep = hero.attackStep % HEROES[hero.id].combo.length;
  startAttackWithDir(game, hero, aimX, aimZ);
}

function findLungeTarget(game: Game, x: number, z: number, yaw: number, cone: number, range: number): EnemyState | null {
  let best: EnemyState | null = null;
  let bestD = Infinity;
  for (const e of game.enemies) {
    if (e.state === 'dead' || e.graceT > 0) continue;
    const dx = e.x - x;
    const dz = e.z - z;
    const d = Math.hypot(dx, dz);
    if (d > range + e.radius) continue;
    const ang = Math.abs(angleDiff(yaw, Math.atan2(dx, dz)));
    if (ang <= cone && d < bestD) {
      bestD = d;
      best = e;
    }
  }
  return best;
}

function updateAttack(
  game: Game, hero: HeroState, dt: number, wantAttack: boolean, auto: boolean,
  prefYaw: number, moving: boolean, aimX: number, aimZ: number,
): void {
  const def = HEROES[hero.id];
  const stepIdx = hero.attackStep % def.combo.length;
  const cfg = def.combo[stepIdx];
  hero.attackTimer -= dt;
  if (hero.attackPhase === 'windup') {
    if (hero.attackTimer <= 0) {
      hero.attackPhase = 'active';
      hero.attackTimer = cfg.active;
      hero.attackHitDone = false;
      doAttackHit(game, hero, def.melee, stepIdx, cfg);
    }
  } else if (hero.attackPhase === 'active') {
    if (hero.attackTimer <= 0) {
      hero.attackPhase = 'recovery';
      hero.attackTimer = cfg.recovery;
    }
  } else {
    const remaining = hero.attackTimer;
    const chainNow = wantAttack && remaining <= cfg.recovery * TUNING.attackChainFrac;
    if (chainNow) {
      hero.attackStep = (stepIdx + 1) % def.combo.length;
      game.buffers.attack = 0;
      let dx = aimX;
      let dz = aimZ;
      if (auto) {
        const d = autoAttackDir(game, hero, hero.attackStep, prefYaw, moving);
        dx = d.x; dz = d.z;
      }
      startAttackWithDir(game, hero, dx, dz);
      return;
    }
    if (remaining <= 0) {
      hero.attacking = false;
      hero.attackStep = (stepIdx + 1) % def.combo.length;
      if (hero.anim.name && hero.anim.name.startsWith('attack')) {
        hero.anim.name = null;
        hero.anim.seq++;
      }
    }
  }
}

function startAttackWithDir(game: Game, hero: HeroState, dirX: number, dirZ: number): void {
  // Continue combo from the already incremented step
  const def = HEROES[hero.id];
  const stepIdx = hero.attackStep % def.combo.length;
  const cfg = def.combo[stepIdx];
  hero.attacking = true;
  hero.attackPhase = 'windup';
  hero.attackTimer = cfg.windup;
  hero.attackDirX = dirX;
  hero.attackDirZ = dirZ;
  hero.attackHitDone = false;
  hero.attackHits = 0;
  hero.yaw = yawFromDir(dirX, dirZ);
  if (def.melee) {
    setAnim(hero.anim, `attack${Math.min(3, stepIdx + 1)}` as 'attack1' | 'attack2' | 'attack3', cfg.windup / TUNING.attackAnimImpact);
  } else {
    setAnim(hero.anim, 'cast', cfg.windup / TUNING.castAnimRelease);
  }
  if (def.melee) {
    const yaw = Math.atan2(dirX, dirZ);
    const enemy = findLungeTarget(game, hero.x, hero.z, yaw, TUNING.lungeAngle, TUNING.lungeSearchRange);
    if (enemy && cfg.lunge > 0) {
      const dx = enemy.x - hero.x;
      const dz = enemy.z - hero.z;
      const d = Math.hypot(dx, dz);
      const amount = Math.min(cfg.lunge, Math.max(0, d - (enemy.radius + hero.radius + 0.35)));
      if (amount > 0.05) {
        game.moveEntity(hero.x, hero.z, (dx / d) * amount, (dz / d) * amount, hero.radius);
        hero.x = game.moveResX;
        hero.z = game.moveResZ;
      }
    }
    const swing = stepIdx === 0 ? 'swing1' : stepIdx === 1 ? 'swing2' : 'swing3';
    sfx(game, swing, hero.x, hero.z, 0.55);
  } else {
    sfx(game, 'waterCast', hero.x, hero.z, 0.35, 1.15);
  }
}

function doAttackHit(game: Game, hero: HeroState, melee: boolean, stepIdx: number, cfg: { damage: number; range: number; arc: number }): void {
  if (hero.attackHitDone) return;
  hero.attackHitDone = true;
  const def = HEROES[hero.id];
  if (melee) {
    const yaw = Math.atan2(hero.attackDirX, hero.attackDirZ);
    const hitPos = new Vector3Like(hero.x + hero.attackDirX * 1.1, game.world.heightAt(hero.x, hero.z) + 0.9, hero.z + hero.attackDirZ * 1.1);
    game.vfx.burst('slash', hitPos as never, { dir: yaw, radius: cfg.range, color: game.elementColor(hero.element) });
    game.vfx.burst(elementBurst(hero.element), hitPos as never, { scale: 0.35, color: undefined });
    const list = game.enemies.slice();
    for (const e of list) {
      if (e.state === 'dead' || e.graceT > 0) continue;
      const dx = e.x - hero.x;
      const dz = e.z - hero.z;
      const d = Math.hypot(dx, dz);
      if (d > cfg.range + e.radius * 0.6) continue;
      const ang = Math.abs(angleDiff(yaw, Math.atan2(dx, dz)));
      if (ang > cfg.arc && d > e.radius + hero.radius + 0.3) continue;
      const nx = d > 1e-4 ? dx / d : hero.attackDirX;
      const nz = d > 1e-4 ? dz / d : hero.attackDirZ;
      damageEnemy(game, e, cfg.damage, def.element, 'melee', {
        heroHit: true,
        heavy: stepIdx === 2,
        knockback: stepIdx === 2 ? TUNING.impact.knockbackFinisher : TUNING.impact.knockbackLight,
        dirX: nx, dirZ: nz,
      });
      hero.attackHits++;
      if (e.isBoss) break;
    }
    if (def.shard && hero.attackHits >= 0) {
      spawnHeroShard(game, hero, cfg);
    }
    game.damageCrystalsAt(
      hero.x + hero.attackDirX * cfg.range * 0.5,
      hero.z + hero.attackDirZ * cfg.range * 0.5,
      cfg.range * 0.65 + 0.45,
      cfg.damage,
    );
  } else if (def.bolt) {
    const mods = game.boons.has('riptide');
    const count = 1 + (mods ? TUNING.boons.riptideExtraBolts : 0);
    const dmg = def.bolt.damage * (mods ? TUNING.boons.riptideDamageMul : 1);
    for (let i = 0; i < count; i++) {
      const offset = count === 1 ? 0 : (i - (count - 1) / 2) * TUNING.boons.riptideSpread;
      const ang = Math.atan2(hero.attackDirX, hero.attackDirZ) + offset;
      const dx = Math.sin(ang);
      const dz = Math.cos(ang);
      game.spawnProjectile({
        kind: 'heroBolt', element: 'water', owner: 'hero', source: 'bolt',
        x: hero.x + dx * 0.7, y: game.world.heightAt(hero.x, hero.z) + 0.95, z: hero.z + dz * 0.7,
        dirX: dx, dirZ: dz, speed: def.bolt.speed, radius: def.bolt.radius, damage: dmg,
        maxT: def.bolt.range / def.bolt.speed, homing: def.bolt.homing,
      });
    }
  }
}

class Vector3Like {
  x: number; y: number; z: number;
  constructor(x: number, y: number, z: number) { this.x = x; this.y = y; this.z = z; }
}

function spawnHeroShard(game: Game, hero: HeroState, cfg: { range: number }): void {
  const def = HEROES.cometPup;
  const shard = def.shard!;
  const dx = hero.attackDirX;
  const dz = hero.attackDirZ;
  game.spawnProjectile({
    kind: 'shard', element: 'light', owner: 'hero', source: 'shard',
    x: hero.x + dx * 0.8, y: game.world.heightAt(hero.x, hero.z) + 0.85, z: hero.z + dz * 0.8,
    dirX: dx, dirZ: dz, speed: shard.speed, radius: shard.radius, damage: shard.damage,
    maxT: shard.range / shard.speed, homing: 0,
  });
  void cfg;
}

function startDodge(game: Game, hero: HeroState, frame: InputFrame, auto = false): void {
  let dx = frame.moveX;
  let dz = frame.moveZ;
  const l = Math.hypot(dx, dz);
  if (auto) {
    let target: EnemyState | null = null;
    if (l <= 1e-4) {
      target = pickSoftLockTarget(game.enemies, {
        heroX: hero.x, heroZ: hero.z, preferredYaw: hero.yaw, moving: false,
        range: attackUsefulRange(hero.id, hero.attackStep), currentId: hero.targetId,
      });
    }
    const dir = autoDodgeDirection(hero.x, hero.z, target, hero.yaw, frame.moveX, frame.moveZ);
    dx = dir.x; dz = dir.z;
  } else if (l > 1e-3) {
    dx /= l;
    dz /= l;
  } else {
    dx = hero.attacking ? hero.attackDirX : frame.aimX;
    dz = hero.attacking ? hero.attackDirZ : frame.aimZ;
    const al = Math.hypot(dx, dz) || 1;
    dx /= al;
    dz /= al;
  }
  hero.attacking = false;
  hero.castKind = null;
  hero.dodgeActive = true;
  hero.dodgeT = 0;
  hero.dodgeDirX = dx;
  hero.dodgeDirZ = dz;
  hero.dodgePerfectDone = false;
  hero.dodgeTrailT = TUNING.dodge.trailInterval;
  hero.dodgeCharges = Math.max(0, hero.dodgeCharges - 1);
  if (hero.dodgeCd <= 0) hero.dodgeCd = TUNING.dodge.cooldown;
  hero.yaw = yawFromDir(dx, dz);
  hero.vx = 0;
  hero.vz = 0;
  setAnim(hero.anim, 'dodge', TUNING.dodge.duration);
  game.tutorialFlags.dodged = true;
  sfx(game, 'dodge', hero.x, hero.z, 0.55);
  const groundY = game.world.heightAt(hero.x, hero.z);
  const tint = game.elementColor(hero.element);
  game.vfx.burst('dashTrail', { x: hero.x, y: groundY + 0.3, z: hero.z } as never, { color: tint, dir: yawFromDir(dx, dz) });
  game.vfx.burst('dust', { x: hero.x, y: groundY + 0.15, z: hero.z } as never, { radius: 1.1 });
  game.vfx.burst('swapIn', { x: hero.x, y: groundY + 0.7, z: hero.z } as never, { color: tint, scale: 0.6 });
  hero.flashSeq++;
  hero.flashColor = tint;
  hero.flashDur = 0.16;
  game.stage?.punchZoom(TUNING.dodge.punch);
  if (game.boons.has('afterimage')) {
    game.decoys.push({
      x: hero.x, z: hero.z, t: 0, delay: TUNING.boons.afterimageDelay, element: hero.element,
      radius: TUNING.boons.afterimageRadius, damage: TUNING.boons.afterimageDamage, done: false,
    });
    game.vfx.burst('swapIn', { x: hero.x, y: game.world.heightAt(hero.x, hero.z) + 0.7, z: hero.z } as never, { color: game.elementColor(hero.element) });
  }
}

function updateDodge(game: Game, hero: HeroState, dt: number): void {
  hero.dodgeT += dt;
  const speed = TUNING.dodge.distance / TUNING.dodge.duration;
  game.moveEntity(hero.x, hero.z, hero.dodgeDirX * speed * dt, hero.dodgeDirZ * speed * dt, hero.radius);
  hero.x = game.moveResX;
  hero.z = game.moveResZ;
  hero.y = 0;
  hero.dodgeTrailT -= dt;
  if (hero.dodgeTrailT <= 0) {
    hero.dodgeTrailT += TUNING.dodge.trailInterval;
    game.vfx.burst('dashTrail', { x: hero.x, y: game.world.heightAt(hero.x, hero.z) + 0.35, z: hero.z } as never, {
      color: game.elementColor(hero.element), dir: yawFromDir(hero.dodgeDirX, hero.dodgeDirZ),
    });
  }
  if (hero.dodgeT >= TUNING.dodge.duration) {
    hero.dodgeActive = false;
    hero.vx = hero.dodgeDirX * hero.speed * 0.3;
    hero.vz = hero.dodgeDirZ * hero.speed * 0.3;
    if (hero.anim.name === 'dodge') {
      hero.anim.name = null;
      hero.anim.seq++;
    }
  }
}

function castQ(
  game: Game, hero: HeroState, frame: InputFrame, aimX: number, aimZ: number,
  autoTarget: EnemyState | null = null, auto = false, prefYaw = 0,
): boolean {
  const ab = TUNING.abilities;
  if (hero.id === 'cinderKit') {
    hero.cooldowns.q = ab.cinderDash.cooldown;
    hero.dashT = ab.cinderDash.duration;
    hero.dashDirX = aimX;
    hero.dashDirZ = aimZ;
    hero.dashIgniteT = 0;
    hero.dashHits.clear();
    hero.attacking = false;
    hero.vx = 0;
    hero.vz = 0;
    hero.invuln = Math.max(hero.invuln, ab.cinderDash.invuln);
    hero.yaw = yawFromDir(aimX, aimZ);
    setAnim(hero.anim, 'charge', ab.cinderDash.duration);
    sfx(game, 'fireCast', hero.x, hero.z, 0.85);
    game.vfx.burst('fireBurst', { x: hero.x, y: game.world.heightAt(hero.x, hero.z) + 0.5, z: hero.z } as never, { scale: 0.4 });
    return true;
  }
  if (hero.id === 'cometPup') {
    const range = ab.cometDive.range;
    let tx: number;
    let tz: number;
    if (auto) {
      const land = leapLanding(hero.x, hero.z, range, autoTarget, prefYaw, 4.5);
      tx = land.x;
      tz = land.z;
    } else {
      tx = frame.cursorX;
      tz = frame.cursorZ;
      const dx = tx - hero.x;
      const dz = tz - hero.z;
      const d = Math.hypot(dx, dz);
      if (!Number.isFinite(d) || d < 0.01) {
        tx = hero.x + aimX * range;
        tz = hero.z + aimZ * range;
      } else {
        const clamped = Math.min(range, d);
        tx = hero.x + (dx / d) * clamped;
        tz = hero.z + (dz / d) * clamped;
      }
    }
    // Clamp target to walkable ground along the path
    game.moveEntity(hero.x, hero.z, tx - hero.x, tz - hero.z, hero.radius);
    tx = game.moveResX;
    tz = game.moveResZ;
    hero.cooldowns.q = ab.cometDive.cooldown;
    hero.attacking = false;
    hero.leapT = 0;
    hero.leapDur = ab.cometDive.airtime;
    hero.leapStartX = hero.x;
    hero.leapStartZ = hero.z;
    hero.leapTargetX = tx;
    hero.leapTargetZ = tz;
    hero.vx = 0;
    hero.vz = 0;
    setAnim(hero.anim, 'leap', ab.cometDive.airtime);
    sfx(game, 'lightCast', hero.x, hero.z, 0.85);
    game.vfx.burst('lightBurst', { x: hero.x, y: game.world.heightAt(hero.x, hero.z) + 0.5, z: hero.z } as never, { scale: 0.4 });
    return true;
  }
  if (hero.id === 'rippleDrake') {
    const t = ab.tideRush;
    hero.cooldowns.q = t.cooldown;
    hero.attacking = false;
    hero.vx = 0; hero.vz = 0;
    setAnim(hero.anim, 'cast', 0.3);
    game.waves.push({
      x: hero.x, z: hero.z, ox: hero.x, oz: hero.z, dirX: aimX, dirZ: aimZ,
      dist: 0, maxDist: t.distance, speed: t.speed, width: t.width, damage: t.damage, push: t.push,
      phase: 'push', hitIds: new Set(), puddleDist: 0, dead: false, vfxT: 0,
    });
    sfx(game, 'waterCast', hero.x, hero.z, 0.9);
    game.vfx.burst('waterBurst', { x: hero.x + aimX, y: game.world.heightAt(hero.x, hero.z) + 0.4, z: hero.z + aimZ } as never, { scale: 0.55 });
    return true;
  }
  return false;
}

function castE(game: Game, hero: HeroState, _frame: InputFrame, _aimX: number, _aimZ: number): boolean {
  const ab = TUNING.abilities;
  if (hero.id === 'cinderKit') {
    hero.cooldowns.e = ab.blazeRing.cooldown;
    hero.attacking = false;
    hero.castKind = 'blazeRing';
    hero.castT = 0;
    hero.vx = 0; hero.vz = 0;
    setAnim(hero.anim, 'cast', ab.blazeRing.windup);
    game.beginAbilityTelegraph({
      kind: 'circle', x: hero.x, z: hero.z, radius: ab.blazeRing.radius,
    }, false, game.elementColor('fire'));
    sfx(game, 'fireCast', hero.x, hero.z, 0.8, 0.9);
    return true;
  }
  if (hero.id === 'cometPup') {
    hero.cooldowns.e = ab.starGuard.cooldown;
    game.starGuardT = ab.starGuard.duration;
    game.starCometT = 0.2;
    for (const h of game.heroes) {
      if (!h.down) h.shieldTimer = Math.max(h.shieldTimer, ab.starGuard.duration);
    }
    hero.attacking = false;
    hero.vx = 0; hero.vz = 0;
    setAnim(hero.anim, 'cast', 0.3);
    sfx(game, 'lightCast', hero.x, hero.z, 0.9);
    game.vfx.burst('lightBurst', { x: hero.x, y: game.world.heightAt(hero.x, hero.z) + 1.0, z: hero.z } as never, { radius: 2.5 });
    game.vfx.burst('swapIn', { x: hero.x, y: game.world.heightAt(hero.x, hero.z) + 0.9, z: hero.z } as never, { color: 0xfff3c4 });
    return true;
  }
  if (hero.id === 'rippleDrake') {
    const h = ab.healingSpring;
    hero.cooldowns.e = h.cooldown;
    hero.attacking = false;
    hero.vx = 0; hero.vz = 0;
    setAnim(hero.anim, 'cast', 0.35);
    game.addHealPool(hero.x, hero.z, h.radius, h.duration, h.healPerSec);
    game.world.soak(hero.x, hero.z, h.radius);
    sfx(game, 'waterCast', hero.x, hero.z, 0.85);
    sfx(game, 'heal', hero.x, hero.z, 0.45, 1.1);
    game.vfx.burst('heal', { x: hero.x, y: game.world.heightAt(hero.x, hero.z) + 0.7, z: hero.z } as never, { radius: h.radius });
    game.vfx.burst('waterBurst', { x: hero.x, y: game.world.heightAt(hero.x, hero.z) + 0.3, z: hero.z } as never, { radius: h.radius, color: 0x3b9cf6 });
    return true;
  }
  return false;
}

function updateDash(game: Game, hero: HeroState, dt: number): void {
  const cfg = TUNING.abilities.cinderDash;
  hero.dashT -= dt;
  const speed = cfg.speed;
  game.moveEntity(hero.x, hero.z, hero.dashDirX * speed * dt, hero.dashDirZ * speed * dt, hero.radius);
  hero.x = game.moveResX;
  hero.z = game.moveResZ;
  hero.y = 0;
  hero.dashIgniteT -= dt;
  if (hero.dashIgniteT <= 0) {
    hero.dashIgniteT = 0.045;
    game.igniteFire(hero.x, hero.z, cfg.fireRadius);
    game.vfx.burst('dashTrail', { x: hero.x, y: game.world.heightAt(hero.x, hero.z) + 0.35, z: hero.z } as never, { color: game.elementColor('fire') });
  }
  for (const e of game.enemies.slice()) {
    if (e.state === 'dead' || e.graceT > 0 || hero.dashHits.has(e.id)) continue;
    if (dist(e.x, e.z, hero.x, hero.z) <= cfg.radius + e.radius) {
      hero.dashHits.add(e.id);
      const dx = e.x - hero.x;
      const dz = e.z - hero.z;
      const l = Math.hypot(dx, dz) || 1;
      damageEnemy(game, e, cfg.damage, 'fire', 'ability', {
        heroHit: true, heavy: true, knockback: cfg.knockback, dirX: dx / l, dirZ: dz / l,
      });
    }
  }
  game.damageCrystalsAt(hero.x, hero.z, cfg.radius + 0.3, cfg.damage * 0.6);
  if (hero.dashT <= 0) {
    hero.dashT = 0;
    if (hero.anim.name === 'charge') {
      hero.anim.name = null;
      hero.anim.seq++;
    }
  }
}

function updateLeap(game: Game, hero: HeroState, dt: number): void {
  const ab = TUNING.abilities.cometDive;
  hero.leapT += dt;
  const k = clamp(hero.leapT / hero.leapDur, 0, 1);
  hero.x = lerp(hero.leapStartX, hero.leapTargetX, k);
  hero.z = lerp(hero.leapStartZ, hero.leapTargetZ, k);
  hero.y = Math.sin(k * Math.PI) * ab.height;
  if (k >= 1) {
    hero.leapDur = 0;
    hero.leapT = 0;
    hero.y = 0;
    hero.x = hero.leapTargetX;
    hero.z = hero.leapTargetZ;
    if (hero.anim.name === 'leap') {
      hero.anim.name = null;
      hero.anim.seq++;
    }
    game.vfx.burst('landing', { x: hero.x, y: game.world.heightAt(hero.x, hero.z) + 0.1, z: hero.z } as never, { radius: ab.radius });
    game.vfx.burst('lightBurst', { x: hero.x, y: game.world.heightAt(hero.x, hero.z) + 0.4, z: hero.z } as never, { radius: ab.radius });
    sfx(game, 'lightBurst', hero.x, hero.z, 0.9);
    sfx(game, 'earthSlam', hero.x, hero.z, 0.55);
    game.shake(0.3);
    const list = game.enemies.slice();
    for (const e of list) {
      if (e.state === 'dead' || e.graceT > 0) continue;
      if (dist(e.x, e.z, hero.x, hero.z) <= ab.radius + e.radius) {
        const dx = e.x - hero.x;
        const dz = e.z - hero.z;
        const l = Math.hypot(dx, dz) || 1;
        damageEnemy(game, e, ab.damage, 'light', 'ability', {
          heroHit: true, heavy: true, knockback: ab.knockback, dirX: dx / l, dirZ: dz / l,
        });
      }
    }
    game.electrifyAt(hero.x, hero.z, ab.radius);
    game.damageCrystalsAt(hero.x, hero.z, ab.radius, ab.damage);
    if (game.boons.has('cometTail')) {
      for (let i = 0; i < TUNING.boons.cometTailCount; i++) {
        const a = (i / TUNING.boons.cometTailCount) * Math.PI * 2 + 0.4;
        const r = 2.4 + (i % 2) * 1.0;
        game.strikes.push({
          x: hero.x + Math.sin(a) * r, z: hero.z + Math.cos(a) * r,
          radius: TUNING.boons.cometTailRadius, delay: TUNING.boons.cometTailDelay + i * 0.05,
          t: 0, damage: TUNING.boons.cometTailDamage, element: 'light', source: 'ability',
          knockback: 1.2, friendly: true, done: false, vfx: 'lightBurst',
        });
      }
    }
  }
}

function updateCast(game: Game, hero: HeroState, dt: number): void {
  const cfg = TUNING.abilities.blazeRing;
  hero.castT += dt;
  game.updateAbilityTelegraph(hero.castT / cfg.windup);
  if (hero.castT >= cfg.windup) {
    hero.castKind = null;
    hero.castT = 0;
    hero.anim.name = null;
    hero.anim.seq++;
    game.endAbilityTelegraph();
    // release centered on hero
    const cx = hero.x;
    const cz = hero.z;
    game.vfx.burst('fireBurst', { x: cx, y: game.world.heightAt(cx, cz) + 0.3, z: cz } as never, { radius: cfg.radius });
    sfx(game, 'fireBurst', cx, cz, 0.9);
    game.shake(0.3);
    game.igniteFire(cx, cz, cfg.radius);
    game.damageCrystalsAt(cx, cz, cfg.radius, cfg.damage);
    const list = game.enemies.slice();
    for (const e of list) {
      if (e.state === 'dead' || e.graceT > 0) continue;
      if (dist(e.x, e.z, cx, cz) <= cfg.radius + e.radius) {
        const dx = e.x - cx;
        const dz = e.z - cz;
        const l = Math.hypot(dx, dz) || 1;
        damageEnemy(game, e, cfg.damage, 'fire', 'ability', {
          heroHit: true, heavy: true, knockback: cfg.knockback, dirX: dx / l, dirZ: dz / l,
        });
        if ((e.state as string) !== 'dead') {
          e.burnT = Math.max(e.burnT, cfg.burnDur);
          e.burnDps = Math.max(e.burnDps, cfg.burnDps);
        }
      }
    }
    if (game.boons.has('hearth')) {
      const outer = TUNING.boons.hearthRingOuter;
      const inner = TUNING.boons.hearthRingInner;
      const mid = (outer + inner) * 0.5;
      const rad = (outer - inner) * 0.5 + 0.9;
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2;
        game.igniteFire(cx + Math.sin(a) * mid, cz + Math.cos(a) * mid, rad);
      }
    }
  }
}

export function trySwap(game: Game, hero: HeroState, pick: number, swapEdge: boolean): boolean {
  if (hero.dodgeActive || hero.leapDur > 0 || hero.dashT > 0 || hero.castKind !== null) return false;
  let target: HeroState | null = null;
  if (pick >= 0 && pick < game.heroes.length) {
    const cand = game.heroes[pick];
    if (cand !== hero && !cand.down && cand.cooldowns.swap <= 0) target = cand;
    else return false;
  } else if (swapEdge) {
    for (let i = 1; i < game.heroes.length; i++) {
      const cand = game.heroes[(hero.index + i) % game.heroes.length];
      if (cand !== hero && !cand.down && cand.cooldowns.swap <= 0) {
        target = cand;
        break;
      }
    }
  }
  if (!target) return false;
  const swapCd = TUNING.swap.cooldown * (game.boons.has('relayRunner') ? TUNING.boons.relayRunnerCooldownMul : 1);
  hero.attacking = false;
  hero.castKind = null;
  if (hero.anim.name) {
    hero.anim.name = null;
    hero.anim.seq++;
  }
  hero.cooldowns.swap = swapCd;
  target.cooldowns.swap = swapCd;
  target.attacking = false;
  target.dashT = 0;
  target.leapDur = 0;
  target.dodgeActive = false;
  target.castKind = null;
  target.y = 0;
  target.vx = 0;
  target.vz = 0;
  target.x = hero.x;
  target.z = hero.z;
  target.prevX = hero.x;
  target.prevZ = hero.z;
  target.prevY = 0;
  target.yaw = hero.yaw;
  target.prevYaw = hero.yaw;
  game.setActiveHero(target.index, true, false);
  target.targetId = -1;
  target.invuln = Math.max(target.invuln, TUNING.swap.invuln);
  target.yaw = yawFromDir(hero.attackDirX, hero.attackDirZ);
  if (game.boons.has('relayRunner')) {
    target.dodgeCharges = TUNING.dodge.charges;
    target.dodgeCd = 0;
  }
  game.tutorialFlags.swapped = true;
  const cheb = { x: target.x, y: game.world.heightAt(target.x, target.z) + 0.8, z: target.z };
  game.vfx.burst('swapIn', cheb as never, { color: game.elementColor(target.element) });
  game.vfx.burst(elementBurst(target.element), { x: target.x, y: game.world.heightAt(target.x, target.z) + 0.4, z: target.z } as never, { radius: TUNING.swap.radius, color: game.elementColor(target.element) });
  sfx(game, 'swap', target.x, target.z, 0.75);
  game.shake(0.15);
  const list = game.enemies.slice();
  for (const e of list) {
    if (e.state === 'dead' || e.graceT > 0) continue;
    if (dist(e.x, e.z, target.x, target.z) <= TUNING.swap.radius + e.radius) {
      const dx = e.x - target.x;
      const dz = e.z - target.z;
      const l = Math.hypot(dx, dz) || 1;
      damageEnemy(game, e, TUNING.swap.damage, target.element, 'swap', {
        heroHit: true, knockback: TUNING.swap.knockback, dirX: dx / l, dirZ: dz / l,
      });
    }
  }
  return true;
}

function updateTame(game: Game, hero: HeroState, frame: InputFrame, dt: number): void {
  const t = TUNING.enemies;
  let best: EnemyState | null = null;
  let bestD = Infinity;
  for (const e of game.enemies) {
    if (!e.wavering || e.state === 'dead' || e.state === 'purified') continue;
    const d = dist(e.x, e.z, hero.x, hero.z);
    if (d <= t.tameRange + e.radius * 0.25 && d < bestD) {
      bestD = d;
      best = e;
    }
  }
  game.tameTarget = best;
  if (best && frame.tameHeld && !hero.down) {
    best.tameProgress += dt / t.tameTime;
    if (!game.tameLoopActive) {
      game.tameLoopActive = true;
      game.audio.play('tameLoop', { x: best.x, z: best.z, gain: 0.5 });
    }
    if (best.tameProgress >= 1) {
      purifyEnemy(game, best);
    }
  } else if (best) {
    best.tameProgress = Math.max(0, best.tameProgress - dt * 2.5);
    if (game.tameLoopActive) {
      game.audio.stop('tameLoop');
      game.tameLoopActive = false;
    }
  } else if (game.tameLoopActive) {
    game.audio.stop('tameLoop');
    game.tameLoopActive = false;
  }
  // reset progress on non-target wavering enemies (and when out of range)
  for (const e of game.enemies) {
    if (e.wavering && e !== best && e.tameProgress > 0) e.tameProgress = 0;
  }
}

export function purifyEnemy(game: Game, e: EnemyState): void {
  if (e.state === 'dead' || e.state === 'purified') return;
  const idx = game.enemies.indexOf(e);
  if (idx < 0) return;
  cancelEnemyAttackHelper(game, e);
  e.state = 'dead';
  e.wavering = false;
  e.tameProgress = 0;
  game.enemies.splice(idx, 1);
  const wild = e.wild as import('../core/contracts.ts').WildId;
  game.gone.push({ id: e.id, wild, kind: 'tamed', x: e.x, z: e.z, yaw: e.yaw, t: 1.8 });
  const pos = { x: e.x, y: game.world.heightAt(e.x, e.z) + 0.8, z: e.z };
  game.vfx.burst('purify', pos as never, { radius: 2.2 });
  game.vfx.burst('tameHearts', pos as never);
  game.vfx.burst('tameBurst', pos as never);
  sfx(game, 'tameSuccess', e.x, e.z, 0.9);
  const heal = TUNING.enemies.tameHeal + (game.boons.has('bramblePact') ? TUNING.boons.brambleHealBonus : 0);
  healTeam(game, heal, true);
  for (const h of game.heroes) {
    if (!h.down) h.invuln = Math.max(h.invuln, TUNING.enemies.tameInvuln);
  }
  game.bondedT = TUNING.enemies.bondedDuration;
  game.vfx.burst('levelUp', pos as never, { radius: 2.4 });
  game.stats.tamed.push(wild);
  game.tutorialFlags.tamed = true;
  game.events.push({ type: 'tamed', wild, name: e.name });
  if (game.tameLoopActive) {
    game.audio.stop('tameLoop');
    game.tameLoopActive = false;
  }
  if (game.tameTarget === e) game.tameTarget = null;
  game.addAssist(wild);
  reviveLongestDown(game, TUNING.reviveOnTame, 'tame');
  game.onTame?.(e);
  if (game.trainingEnemy === e) game.trainingEnemy = null;
  game.shake(0.15);
}

function cancelEnemyAttackHelper(game: Game, e: EnemyState): void {
  if (e.telegraph) {
    e.telegraph.destroy();
    e.telegraph = null;
  }
  if (e.tokenHeld) {
    e.tokenHeld = false;
    game.tokenHolders.delete(e.id);
  }
  e.attackKind = null;
}

export function healHeroById(game: Game, id: HeroId, amount: number): void {
  const h = game.heroes.find((x) => x.id === id);
  if (h) healHero(h, amount);
}

export { startWaver };
