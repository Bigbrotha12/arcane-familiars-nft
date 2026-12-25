import { leaveAttack } from '../attack-chain.ts';
import type { ProjectileView, TelegraphView } from '../../core/contracts.ts';
import type { EnemyState, HeroState } from '../entities.ts';
import { setAnim } from '../entities.ts';
import { cancelEnemyAttack, damageEnemy, sfx } from '../combat.ts';
import type { Game } from '../sim.ts';
import { TUNING } from '../tuning.ts';
import { angleDiff, clamp, dist, lerp, yawFromDir } from '../util.ts';

export const EMBER_KITS = {
  foxfireTrio: {
    cooldown: 9,
    usefulRange: 7,
    count: 3,
    damage: 13,
    speed: 15,
    radius: 0.28,
    spread: 0.36,
    turnRate: 5,
    seekRange: 9,
    life: 0.85,
    height: 0.95,
    castAreaRadius: 0.9,
    impactAreaRadius: 0.8,
    castAnim: 0.3,
    botMin: 1.0,
    botMax: 6.8,
  },
  cinderCloak: {
    cooldown: 13,
    usefulRange: 0,
    vanishTime: 2,
    window: 4,
    hitMul: 2,
    burnSeconds: 3,
    burnDps: 8,
    castAreaRadius: 1.2,
    castAnim: 0.3,
    botHpFrac: 0.85,
    botNear: 3.4,
  },
  tuskRush: {
    cooldown: 9,
    usefulRange: 8.5,
    distance: 8,
    speed: 18,
    radius: 1.5,
    damage: 24,
    knockback: 1.4,
    carryStun: 0.9,
    carryPush: 2.0,
    carryStunTick: 0.3,
    invuln: 0.15,
    trailInterval: 0.05,
    trailHeight: 0.35,
    crystalFactor: 0.5,
    botMin: 1.2,
    botMax: 8.0,
  },
  basaltHide: {
    cooldown: 14,
    usefulRange: 0,
    duration: 3,
    damageMul: 0.5,
    radius: 3.5,
    damage: 26,
    knockback: 1.5,
    crystalFactor: 0.5,
    castAnim: 0.3,
    botHpFrac: 0.75,
    botNear: 3.4,
  },
  bigHop: {
    cooldown: 9,
    usefulRange: 6,
    range: 6,
    airtime: 0.3,
    height: 1.8,
    radius: 2.5,
    damage: 24,
    knockback: 1.2,
    puddleRadius: 2,
    crystalFactor: 0.5,
    botMin: 1.2,
    botMax: 6.0,
  },
  boilOver: {
    cooldown: 14,
    usefulRange: 0,
    duration: 4,
    radius: 2.8,
    tickInterval: 0.5,
    damage: 7,
    slow: 0.3,
    slowFactor: 0.7,
    slowDur: 0.6,
    viewRefresh: 0.2,
    castAnim: 0.3,
    botRange: 4.0,
  },
  kettletoad: {
    pullDistance: 1.5,
  },
} as const;

export interface EmberCloakState {
  heroIndex: number;
  vanishLeft: number;
  windowLeft: number;
  /** Where the enemies last saw him. */
  seenX: number;
  seenZ: number;
}

export interface EmberHideState {
  heroIndex: number;
  remaining: number;
  castId: number;
}

export interface EmberWispState {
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
  view: ProjectileView | null;
  castId: number;
}

export interface EmberCloudState {
  x: number;
  z: number;
  elapsed: number;
  nextTick: number;
  view: TelegraphView | null;
  viewT: number;
  castId: number;
}

export interface EmberKitState {
  cloaks: EmberCloakState[];
  hides: EmberHideState[];
  wisps: EmberWispState[];
  clouds: EmberCloudState[];
}

export function createEmberKitState(): EmberKitState {
  return { cloaks: [], hides: [], wisps: [], clouds: [] };
}

export function clearEmberKitState(game: Game): void {
  const kits = game.emberKits;
  if (!kits) return;
  for (let i = 0; i < kits.clouds.length; i++) {
    kits.clouds[i]!.view?.destroy();
    kits.clouds[i]!.view = null;
  }
  kits.clouds.length = 0;
  for (let i = 0; i < kits.wisps.length; i++) {
    kits.wisps[i]!.view?.destroy(false);
    kits.wisps[i]!.view = null;
  }
  kits.wisps.length = 0;
  if (game.heroes) {
    for (let i = 0; i < kits.hides.length; i++) {
      const hero = game.heroes[kits.hides[i]!.heroIndex];
      if (hero && hero.guardT > 0) hero.guardT = 0;
    }
  }
  kits.hides.length = 0;
  kits.cloaks.length = 0;
  if (game.heroes) {
    for (let i = 0; i < game.heroes.length; i++) {
      const hero = game.heroes[i]!;
      if (hero.dashKind === 'tuskRush') {
        hero.dashKind = null;
        hero.dashT = 0;
        hero.carryIds.clear();
        hero.y = 0;
      }
      if (hero.leapKind === 'bigHop') {
        hero.leapKind = null;
        hero.leapDur = 0;
        hero.leapT = 0;
        hero.y = 0;
      }
    }
  }
}

export function hasActiveCinderCloak(game: Game): boolean {
  const kits = game.emberKits;
  if (!kits) return false;
  for (let i = 0; i < kits.cloaks.length; i++) {
    if (kits.cloaks[i]!.heroIndex === game.activeIndex && kits.cloaks[i]!.windowLeft > 0) return true;
  }
  return false;
}

/** Where wild familiars believe the active hero is: the spot a cloaked Foxfire vanished from. Bosses are not fooled. */
export function heroSeenAt(game: Game): { x: number; z: number } {
  const hero = game.activeHero();
  const cloaks = game.emberKits?.cloaks;
  if (cloaks) {
    for (let i = 0; i < cloaks.length; i++) {
      const c = cloaks[i]!;
      if (c.heroIndex === hero.index && c.vanishLeft > 0) return { x: c.seenX, z: c.seenZ };
    }
  }
  return hero;
}

export function hasActiveBasaltHide(game: Game, hero?: HeroState): boolean {
  const kits = game.emberKits;
  if (!kits) return false;
  for (let i = 0; i < kits.hides.length; i++) {
    const h = kits.hides[i]!;
    if (hero && h.heroIndex !== hero.index) continue;
    if (h.remaining > 0) return true;
  }
  return false;
}

export function activeBoilOverCount(game: Game): number {
  return game.emberKits ? game.emberKits.clouds.length : 0;
}

export function emberOnHeroSwap(game: Game, hero: HeroState): void {
  const kits = game.emberKits;
  if (!kits) return;
  for (let i = kits.cloaks.length - 1; i >= 0; i--) {
    const c = kits.cloaks[i]!;
    if (c.heroIndex !== hero.index) continue;
    if (c.vanishLeft > 0 && hero.invuln > 0 && hero.invuln <= c.vanishLeft + 0.05) hero.invuln = 0;
    kits.cloaks.splice(i, 1);
  }
  for (let i = kits.hides.length - 1; i >= 0; i--) {
    if (kits.hides[i]!.heroIndex === hero.index) {
      kits.hides.splice(i, 1);
      if (hero.guardT > 0) hero.guardT = 0;
    }
  }
}

export function emberConsumeCloakHit(game: Game): boolean {
  const kits = game.emberKits;
  if (!kits) return false;
  for (let i = 0; i < kits.cloaks.length; i++) {
    const c = kits.cloaks[i]!;
    if (c.heroIndex === game.activeIndex && c.windowLeft > 0) {
      c.windowLeft = 0;
      return true;
    }
  }
  return false;
}

export function emberApplyCloakBurn(game: Game, e: EnemyState): void {
  void game;
  if (!e || e.state === 'dead' || e.state === 'purified' || e.hp <= 0) return;
  const cfg = EMBER_KITS.cinderCloak;
  e.burnT = Math.max(e.burnT, cfg.burnSeconds);
  e.burnDps = Math.max(e.burnDps, cfg.burnDps);
  if (e.mark !== 'fire') {
    e.mark = 'fire';
    e.markT = TUNING.markDuration;
  }
}

function isValidTarget(e: EnemyState): boolean {
  return e.state !== 'dead' && e.state !== 'purified' && e.graceT <= 0;
}

function findEnemyById(game: Game, id: number): EnemyState | null {
  if (id < 0) return null;
  for (let i = 0; i < game.enemies.length; i++) {
    const e = game.enemies[i]!;
    if (e.id === id) return e;
  }
  return null;
}

function nearestEnemy(game: Game, x: number, z: number, maxDist: number): EnemyState | null {
  let best: EnemyState | null = null;
  let bestD = maxDist;
  for (let i = 0; i < game.enemies.length; i++) {
    const e = game.enemies[i]!;
    if (!isValidTarget(e)) continue;
    const d = dist(e.x, e.z, x, z);
    if (d < bestD || (d === bestD && best !== null && e.id < best.id)) {
      bestD = d;
      best = e;
    }
  }
  return best;
}

export function castFoxfireTrio(game: Game, hero: HeroState, aimX: number, aimZ: number, targetId = -1): boolean {
  const cfg = EMBER_KITS.foxfireTrio;
  game.beginCast(hero);
  let dx = aimX;
  let dz = aimZ;
  const l = Math.hypot(dx, dz);
  if (l < 1e-4) {
    dx = Math.sin(hero.yaw);
    dz = Math.cos(hero.yaw);
  } else {
    dx /= l;
    dz /= l;
  }
  hero.cooldowns.q = cfg.cooldown;
  leaveAttack(hero);
  hero.vx = 0;
  hero.vz = 0;
  setAnim(hero.anim, 'cast', cfg.castAnim);
  const baseYaw = Math.atan2(dx, dz);
  const y = game.world.heightAt(hero.x, hero.z) + cfg.height;
  const kits = game.emberKits;
  for (let i = 0; i < cfg.count; i++) {
    const yaw = baseYaw + (i - (cfg.count - 1) / 2) * cfg.spread;
    const wdx = Math.sin(yaw);
    const wdz = Math.cos(yaw);
    const wx = hero.x + wdx * 0.6;
    const wz = hero.z + wdz * 0.6;
    const view = game.vfx.projectile('fire', cfg.radius);
    view.setPosition(wx, y, wz);
    kits.wisps.push({
      x: wx,
      z: wz,
      y,
      dirX: wdx,
      dirZ: wdz,
      speed: cfg.speed,
      radius: cfg.radius,
      damage: cfg.damage,
      life: cfg.life,
      targetId,
      view,
      castId: hero.castId,
    });
  }
  sfx(game, 'fireCast', hero.x, hero.z, 0.85);
  game.vfx.burst('fireBurst', { x: hero.x, y: y - 0.3, z: hero.z } as never, { radius: 1.2 });
  game.abilityArea(hero.x, hero.z, cfg.castAreaRadius, 'fire');
  return true;
}

export function castCinderCloak(game: Game, hero: HeroState): boolean {
  const cfg = EMBER_KITS.cinderCloak;
  const kits = game.emberKits;
  game.beginCast(hero);
  hero.cooldowns.e = cfg.cooldown;
  leaveAttack(hero);
  hero.vx = 0;
  hero.vz = 0;
  hero.invuln = Math.max(hero.invuln, cfg.vanishTime);
  setAnim(hero.anim, 'cast', cfg.castAnim);
  let rec: EmberCloakState | null = null;
  for (let i = 0; i < kits.cloaks.length; i++) {
    if (kits.cloaks[i]!.heroIndex === hero.index) {
      rec = kits.cloaks[i]!;
      break;
    }
  }
  if (!rec) {
    rec = { heroIndex: hero.index, vanishLeft: 0, windowLeft: 0, seenX: 0, seenZ: 0 };
    kits.cloaks.push(rec);
  }
  rec.vanishLeft = cfg.vanishTime;
  rec.windowLeft = cfg.window;
  rec.seenX = hero.x;
  rec.seenZ = hero.z;
  sfx(game, 'fireCast', hero.x, hero.z, 0.8, 1.1);
  game.vfx.burst('fireBurst', { x: hero.x, y: game.world.heightAt(hero.x, hero.z) + 0.6, z: hero.z } as never, {
    radius: 1.4,
  });
  game.abilityArea(hero.x, hero.z, cfg.castAreaRadius, 'fire');
  return true;
}

function isSmallEnemy(e: EnemyState): boolean {
  return !e.isBoss && !e.carryImmune;
}

export function castTuskRush(game: Game, hero: HeroState, aimX: number, aimZ: number): boolean {
  const cfg = EMBER_KITS.tuskRush;
  let dx = aimX;
  let dz = aimZ;
  const l = Math.hypot(dx, dz);
  if (l < 1e-4) {
    dx = Math.sin(hero.yaw);
    dz = Math.cos(hero.yaw);
  } else {
    dx /= l;
    dz /= l;
  }
  const duration = cfg.distance / cfg.speed;
  game.beginCast(hero);
  hero.cooldowns.q = cfg.cooldown;
  hero.dashKind = 'tuskRush';
  hero.dashT = duration;
  hero.dashDirX = dx;
  hero.dashDirZ = dz;
  hero.dashIgniteT = 0;
  hero.dashHits.clear();
  hero.carryIds.clear();
  leaveAttack(hero);
  hero.vx = 0;
  hero.vz = 0;
  hero.invuln = Math.max(hero.invuln, cfg.invuln);
  hero.yaw = yawFromDir(dx, dz);
  setAnim(hero.anim, 'charge', duration);
  sfx(game, 'earthSlam', hero.x, hero.z, 0.6, 0.85);
  game.vfx.burst('earthBurst', { x: hero.x, y: game.world.heightAt(hero.x, hero.z) + 0.4, z: hero.z } as never, {
    scale: 0.45,
    color: 0xc98a4b,
  });
  return true;
}

function releaseTuskCarry(game: Game, hero: HeroState, push: boolean): void {
  const cfg = EMBER_KITS.tuskRush;
  for (const id of hero.carryIds) {
    const e = findEnemyById(game, id);
    if (e && e.state !== 'dead' && e.state !== 'purified') {
      cancelEnemyAttack(game, e);
      e.state = 'stunned';
      e.stunT = Math.max(e.stunT, cfg.carryStun);
      if (push) {
        e.vx += hero.dashDirX * cfg.carryPush;
        e.vz += hero.dashDirZ * cfg.carryPush;
      }
      e.anim.name = 'stun';
      e.anim.duration = cfg.carryStun;
      e.anim.seq++;
    }
  }
  hero.carryIds.clear();
}

export function updateTuskRush(game: Game, hero: HeroState, dt: number): void {
  const cfg = EMBER_KITS.tuskRush;
  const left = hero.dashT;
  const stepDist = Math.min(cfg.speed * dt, left * cfg.speed);
  hero.dashT = Math.max(0, left - dt);
  const ox = hero.x;
  const oz = hero.z;
  game.moveEntity(ox, oz, hero.dashDirX * stepDist, hero.dashDirZ * stepDist, hero.radius);
  hero.x = game.moveResX;
  hero.z = game.moveResZ;
  hero.y = 0;
  const moved = Math.hypot(hero.x - ox, hero.z - oz);
  game.abilityArea(hero.x, hero.z, cfg.radius, 'earth');
  hero.dashIgniteT -= dt;
  if (hero.dashIgniteT <= 0) {
    hero.dashIgniteT = cfg.trailInterval;
    game.vfx.burst(
      'dashTrail',
      { x: hero.x, y: game.world.heightAt(hero.x, hero.z) + cfg.trailHeight, z: hero.z } as never,
      { color: game.elementColor('earth') }
    );
  }
  for (let i = game.enemies.length - 1; i >= 0; i--) {
    const e = game.enemies[i];
    if (!e) continue;
    if (!isValidTarget(e) || hero.dashHits.has(e.id)) continue;
    if (dist(e.x, e.z, hero.x, hero.z) > cfg.radius + e.radius) continue;
    hero.dashHits.add(e.id);
    const dx = e.x - hero.x;
    const dz = e.z - hero.z;
    const l = Math.hypot(dx, dz) || 1;
    damageEnemy(game, e, cfg.damage, 'earth', 'ability', {
      heroHit: true,
      heavy: true,
      ability: true,
      castId: hero.castId,
      knockback: cfg.knockback,
      dirX: dx / l,
      dirZ: dz / l,
    });
    if (
      (e.state as string) !== 'dead' &&
      (e.state as string) !== 'purified' &&
      e.state !== 'frozen' &&
      isSmallEnemy(e) &&
      !e.wavering
    ) {
      cancelEnemyAttack(game, e);
      hero.carryIds.add(e.id);
      e.state = 'stunned';
      e.stunT = Math.max(e.stunT, cfg.carryStunTick);
      e.anim.name = 'stun';
      e.anim.duration = cfg.carryStunTick;
      e.anim.seq++;
    }
  }
  if (hero.carryIds.size > 0) {
    let slotIdx = 0;
    for (const id of hero.carryIds) {
      const e = findEnemyById(game, id);
      if (!e || e.state === 'dead' || e.state === 'purified' || e.state === 'frozen') {
        hero.carryIds.delete(id);
        continue;
      }
      const perpX = -hero.dashDirZ;
      const perpZ = hero.dashDirX;
      const side = slotIdx % 2 === 0 ? 1 : -1;
      const off = 0.55 + Math.floor(slotIdx / 2) * 0.25;
      const tx = hero.x + hero.dashDirX * 0.15 + perpX * side * off;
      const tz = hero.z + hero.dashDirZ * 0.15 + perpZ * side * off;
      game.moveEntity(e.x, e.z, tx - e.x, tz - e.z, e.radius);
      e.x = game.moveResX;
      e.z = game.moveResZ;
      e.vx = 0;
      e.vz = 0;
      e.y = 0;
      e.state = 'stunned';
      e.stunT = Math.max(e.stunT, cfg.carryStunTick);
      slotIdx++;
    }
  }
  game.damageCrystalsAt(hero.x, hero.z, cfg.radius + 0.2, cfg.damage * cfg.crystalFactor, {
    heroHit: true,
    heavy: true,
    ability: true,
    dirX: hero.dashDirX,
    dirZ: hero.dashDirZ,
    castId: hero.castId,
  });
  if (hero.dashT <= 0 || (stepDist > 1e-5 && moved < stepDist * 0.25)) {
    releaseTuskCarry(game, hero, true);
    hero.dashT = 0;
    hero.dashKind = null;
    hero.y = 0;
    if (hero.anim.name === 'charge') {
      hero.anim.name = null;
      hero.anim.seq++;
    }
  }
}

function triggerBasaltShockwave(game: Game, hero: HeroState, castId: number): void {
  const cfg = EMBER_KITS.basaltHide;
  const x = hero.x;
  const z = hero.z;
  const py = game.world.heightAt(x, z);
  game.vfx.burst('earthBurst', { x, y: py + 0.3, z } as never, { radius: cfg.radius });
  game.vfx.burst('dust', { x, y: py + 0.2, z } as never, { radius: cfg.radius * 0.8 });
  sfx(game, 'earthSlam', x, z, 0.9);
  game.shake(0.3);
  game.abilityArea(x, z, cfg.radius, 'earth');
  game.rule?.onHeavySlam?.(game, x, z, true);
  game.damageCrystalsAt(x, z, cfg.radius, cfg.damage * cfg.crystalFactor, {
    heroHit: true,
    heavy: true,
    ability: true,
    dirX: 0,
    dirZ: 1,
    castId,
  });
  for (let i = game.enemies.length - 1; i >= 0; i--) {
    const e = game.enemies[i];
    if (!e) continue;
    if (!isValidTarget(e)) continue;
    if (dist(e.x, e.z, x, z) > cfg.radius + e.radius) continue;
    const dx = e.x - x;
    const dz = e.z - z;
    const l = Math.hypot(dx, dz) || 1;
    damageEnemy(game, e, cfg.damage, 'earth', 'ability', {
      heroHit: true,
      heavy: true,
      ability: true,
      castId,
      knockback: cfg.knockback,
      dirX: dx / l,
      dirZ: dz / l,
    });
  }
}

export function castBasaltHide(game: Game, hero: HeroState): boolean {
  const cfg = EMBER_KITS.basaltHide;
  const kits = game.emberKits;
  game.beginCast(hero);
  hero.cooldowns.e = cfg.cooldown;
  leaveAttack(hero);
  hero.vx = 0;
  hero.vz = 0;
  hero.guardT = Math.max(hero.guardT, cfg.duration);
  setAnim(hero.anim, 'cast', cfg.castAnim);
  sfx(game, 'earthSlam', hero.x, hero.z, 0.6, 1.1);
  game.vfx.burst('earthBurst', { x: hero.x, y: game.world.heightAt(hero.x, hero.z) + 0.4, z: hero.z } as never, {
    radius: 1.4,
    color: 0xc98a4b,
  });
  let rec: EmberHideState | null = null;
  for (let i = 0; i < kits.hides.length; i++) {
    if (kits.hides[i]!.heroIndex === hero.index) {
      rec = kits.hides[i]!;
      break;
    }
  }
  if (!rec) {
    rec = { heroIndex: hero.index, remaining: 0, castId: 0 };
    kits.hides.push(rec);
  }
  rec.remaining = cfg.duration;
  rec.castId = hero.castId;
  return true;
}

export interface BigHopCastCtx {
  aimX: number;
  aimZ: number;
  auto: boolean;
  target: { x: number; z: number } | null;
  cursorX: number;
  cursorZ: number;
}

export function castBigHop(game: Game, hero: HeroState, ctx: BigHopCastCtx): boolean {
  const cfg = EMBER_KITS.bigHop;
  let tx: number;
  let tz: number;
  if (ctx.auto) {
    if (ctx.target) {
      tx = ctx.target.x;
      tz = ctx.target.z;
    } else {
      tx = hero.x + ctx.aimX * cfg.range;
      tz = hero.z + ctx.aimZ * cfg.range;
    }
  } else {
    const cdx = ctx.cursorX - hero.x;
    const cdz = ctx.cursorZ - hero.z;
    const cd = Math.hypot(cdx, cdz);
    if (!Number.isFinite(cd) || cd < 0.05) {
      tx = hero.x + ctx.aimX * cfg.range;
      tz = hero.z + ctx.aimZ * cfg.range;
    } else {
      const step = Math.min(cfg.range, cd);
      tx = hero.x + (cdx / cd) * step;
      tz = hero.z + (cdz / cd) * step;
    }
  }
  const dx = tx - hero.x;
  const dz = tz - hero.z;
  const d = Math.hypot(dx, dz);
  if (d > cfg.range && d > 1e-4) {
    tx = hero.x + (dx / d) * cfg.range;
    tz = hero.z + (dz / d) * cfg.range;
  }
  game.moveEntity(hero.x, hero.z, tx - hero.x, tz - hero.z, hero.radius);
  tx = game.moveResX;
  tz = game.moveResZ;
  game.beginCast(hero);
  hero.cooldowns.q = cfg.cooldown;
  leaveAttack(hero);
  hero.vx = 0;
  hero.vz = 0;
  hero.leapKind = 'bigHop';
  hero.leapT = 0;
  hero.leapDur = cfg.airtime;
  hero.leapStartX = hero.x;
  hero.leapStartZ = hero.z;
  hero.leapTargetX = tx;
  hero.leapTargetZ = tz;
  const lx = tx - hero.x;
  const lz = tz - hero.z;
  if (Math.hypot(lx, lz) > 1e-4) hero.yaw = yawFromDir(lx, lz);
  setAnim(hero.anim, 'leap', cfg.airtime);
  sfx(game, 'waterCast', hero.x, hero.z, 0.8);
  game.vfx.burst('waterBurst', { x: hero.x, y: game.world.heightAt(hero.x, hero.z) + 0.4, z: hero.z } as never, {
    radius: cfg.radius * 0.5,
  });
  return true;
}

export function updateBigHop(game: Game, hero: HeroState, dt: number): void {
  const cfg = EMBER_KITS.bigHop;
  hero.leapT += dt;
  const k = clamp(hero.leapT / hero.leapDur, 0, 1);
  hero.x = lerp(hero.leapStartX, hero.leapTargetX, k);
  hero.z = lerp(hero.leapStartZ, hero.leapTargetZ, k);
  hero.y = Math.sin(k * Math.PI) * cfg.height;
  if (k < 1) return;
  hero.leapDur = 0;
  hero.leapT = 0;
  hero.leapKind = null;
  hero.y = 0;
  hero.x = hero.leapTargetX;
  hero.z = hero.leapTargetZ;
  if (hero.anim.name === 'leap') {
    hero.anim.name = null;
    hero.anim.seq++;
  }
  const x = hero.x;
  const z = hero.z;
  const py = game.world.heightAt(x, z);
  game.vfx.burst('landing', { x, y: py + 0.1, z } as never, { radius: cfg.radius });
  game.vfx.burst('waterBurst', { x, y: py + 0.4, z } as never, { radius: cfg.radius });
  sfx(game, 'waterBurst', x, z, 0.85);
  sfx(game, 'earthSlam', x, z, 0.5);
  game.shake(0.25);
  game.abilityArea(x, z, cfg.radius, 'water');
  game.rule?.onHeavySlam?.(game, x, z, true);
  game.addPuddle(x, z, cfg.puddleRadius);
  game.damageCrystalsAt(x, z, cfg.radius, cfg.damage * cfg.crystalFactor, {
    heroHit: true,
    heavy: true,
    ability: true,
    dirX: 0,
    dirZ: 1,
    castId: hero.castId,
  });
  for (let i = game.enemies.length - 1; i >= 0; i--) {
    const e = game.enemies[i];
    if (!e) continue;
    if (!isValidTarget(e)) continue;
    if (dist(e.x, e.z, x, z) > cfg.radius + e.radius) continue;
    const dx = e.x - x;
    const dz = e.z - z;
    const l = Math.hypot(dx, dz) || 1;
    damageEnemy(game, e, cfg.damage, 'water', 'ability', {
      heroHit: true,
      heavy: true,
      ability: true,
      castId: hero.castId,
      knockback: cfg.knockback,
      dirX: dx / l,
      dirZ: dz / l,
    });
  }
}

function makeCloudView(game: Game, x: number, z: number): TelegraphView {
  const cfg = EMBER_KITS.boilOver;
  const view = game.vfx.telegraph({ kind: 'circle', x, z, radius: cfg.radius }, false, game.elementColor('water'));
  view.setProgress(1);
  return view;
}

export function castBoilOver(game: Game, hero: HeroState): boolean {
  const cfg = EMBER_KITS.boilOver;
  const kits = game.emberKits;
  game.beginCast(hero);
  hero.cooldowns.e = cfg.cooldown;
  leaveAttack(hero);
  hero.vx = 0;
  hero.vz = 0;
  setAnim(hero.anim, 'cast', cfg.castAnim);
  const x = hero.x;
  const z = hero.z;
  const view = makeCloudView(game, x, z);
  kits.clouds.push({
    x,
    z,
    elapsed: 0,
    nextTick: cfg.tickInterval,
    view,
    viewT: cfg.viewRefresh,
    castId: hero.castId,
  });
  game.abilityArea(x, z, cfg.radius, 'water');
  sfx(game, 'waterCast', x, z, 0.8);
  game.vfx.burst('steam', { x, y: game.world.heightAt(x, z) + 0.5, z } as never, { radius: cfg.radius });
  return true;
}

export function emberTonguePull(game: Game, hero: HeroState, e: EnemyState): void {
  if (!e || e.state === 'dead' || e.state === 'purified' || e.state === 'frozen' || e.graceT > 0 || e.hp <= 0) return;
  if (e.isBoss || e.carryImmune) return;
  const dx = hero.x - e.x;
  const dz = hero.z - e.z;
  const d = Math.hypot(dx, dz);
  if (d < 1e-4) return;
  const pull = Math.min(EMBER_KITS.kettletoad.pullDistance, d);
  game.moveEntity(e.x, e.z, (dx / d) * pull, (dz / d) * pull, e.radius);
  e.x = game.moveResX;
  e.z = game.moveResZ;
  e.vx = 0;
  e.vz = 0;
}

function tickCloaks(game: Game, kits: EmberKitState, dt: number): void {
  for (let i = kits.cloaks.length - 1; i >= 0; i--) {
    const c = kits.cloaks[i]!;
    const hero = game.heroes[c.heroIndex];
    if (!hero || hero.down) {
      kits.cloaks.splice(i, 1);
      continue;
    }
    if (c.vanishLeft > 0) c.vanishLeft = Math.max(0, c.vanishLeft - dt);
    c.windowLeft = Math.max(0, c.windowLeft - dt);
    if (c.windowLeft <= 0) kits.cloaks.splice(i, 1);
  }
}

function tickHides(game: Game, kits: EmberKitState, dt: number): void {
  for (let i = kits.hides.length - 1; i >= 0; i--) {
    const h = kits.hides[i]!;
    const hero = game.heroes[h.heroIndex];
    if (!hero || hero.down) {
      if (hero && hero.guardT > 0) hero.guardT = 0;
      kits.hides.splice(i, 1);
      continue;
    }
    h.remaining -= dt;
    if (h.remaining > 0) {
      hero.guardT = Math.max(hero.guardT, h.remaining);
      continue;
    }
    kits.hides.splice(i, 1);
    triggerBasaltShockwave(game, hero, h.castId);
  }
}

function applyCloudTick(game: Game, x: number, z: number, castId: number): void {
  const cfg = EMBER_KITS.boilOver;
  for (let i = game.enemies.length - 1; i >= 0; i--) {
    const e = game.enemies[i];
    if (!e) continue;
    if (!isValidTarget(e)) continue;
    if (dist(e.x, e.z, x, z) > cfg.radius + e.radius) continue;
    damageEnemy(game, e, cfg.damage, 'water', 'ability', {
      heroHit: true,
      hitHeavy: true,
      ability: true,
      castId,
      knockback: 0,
      dirX: 0,
      dirZ: 1,
      noImpact: true,
    });
    if ((e.state as string) !== 'dead' && (e.state as string) !== 'purified') {
      e.slowT = Math.max(e.slowT, cfg.slowDur);
      e.slowFactor = Math.min(e.slowFactor, cfg.slowFactor);
    }
  }
}

function tickClouds(game: Game, kits: EmberKitState, dt: number): void {
  const cfg = EMBER_KITS.boilOver;
  const anchor = game.activeHero();
  for (let i = kits.clouds.length - 1; i >= 0; i--) {
    const c = kits.clouds[i]!;
    c.elapsed += dt;
    if (anchor) {
      c.x = anchor.x;
      c.z = anchor.z;
    }
    c.viewT -= dt;
    if (c.viewT <= 0) {
      c.viewT = cfg.viewRefresh;
      c.view?.destroy();
      c.view = makeCloudView(game, c.x, c.z);
    }
    game.abilityArea(c.x, c.z, cfg.radius, 'water');
    while (c.nextTick <= c.elapsed + 1e-9 && c.nextTick <= cfg.duration + 1e-9) {
      const py = game.world.heightAt(c.x, c.z);
      game.vfx.burst('steam', { x: c.x, y: py + 0.4, z: c.z } as never, { radius: cfg.radius * 0.75 });
      sfx(game, 'steam', c.x, c.z, 0.35);
      applyCloudTick(game, c.x, c.z, c.castId);
      c.nextTick += cfg.tickInterval;
    }
    if (c.elapsed >= cfg.duration - 1e-9) {
      c.view?.destroy();
      c.view = null;
      kits.clouds.splice(i, 1);
    }
  }
}

function tickWisps(game: Game, kits: EmberKitState, dt: number): void {
  const cfg = EMBER_KITS.foxfireTrio;
  for (let i = kits.wisps.length - 1; i >= 0; i--) {
    const w = kits.wisps[i]!;
    w.life -= dt;
    let dead = w.life <= 0;
    let hit = false;
    if (!dead) {
      let target = findEnemyById(game, w.targetId);
      if (!target || !isValidTarget(target) || dist(w.x, w.z, target.x, target.z) > cfg.seekRange) {
        target = nearestEnemy(game, w.x, w.z, cfg.seekRange);
        w.targetId = target ? target.id : -1;
      }
      if (target) {
        const want = yawFromDir(target.x - w.x, target.z - w.z);
        const cur = yawFromDir(w.dirX, w.dirZ);
        const diff = angleDiff(want, cur);
        const maxTurn = cfg.turnRate * dt;
        const ny = Math.abs(diff) <= maxTurn ? want : cur + Math.sign(diff) * maxTurn;
        w.dirX = Math.sin(ny);
        w.dirZ = Math.cos(ny);
      }
      const step = w.speed * dt;
      const nx = w.x + w.dirX * step;
      const nz = w.z + w.dirZ * step;
      if (!game.world.isWalkable(nx, nz) || (game.arenaLocked && !game.withinArena(nx, nz, 0.1))) {
        dead = true;
      } else {
        w.x = nx;
        w.z = nz;
        w.y = game.world.heightAt(w.x, w.z) + cfg.height;
        w.view?.setPosition(w.x, w.y, w.z);
        for (let j = game.enemies.length - 1; j >= 0; j--) {
          const e = game.enemies[j];
          if (!e || !isValidTarget(e)) continue;
          if (dist(e.x, e.z, w.x, w.z) > w.radius + e.radius) continue;
          damageEnemy(game, e, w.damage, 'fire', 'ability', {
            heroHit: true,
            hitHeavy: true,
            ability: true,
            castId: w.castId,
            knockback: 0.35,
            dirX: w.dirX,
            dirZ: w.dirZ,
          });
          game.abilityArea(w.x, w.z, cfg.impactAreaRadius, 'fire');
          game.damageCrystalsAt(w.x, w.z, w.radius + 0.3, w.damage * 0.5, {
            heroHit: true,
            heavy: true,
            ability: true,
            dirX: w.dirX,
            dirZ: w.dirZ,
            castId: w.castId,
          });
          game.vfx.burst('fireBurst', { x: w.x, y: w.y, z: w.z } as never, { scale: 0.45 });
          sfx(game, 'fireBurst', w.x, w.z, 0.35);
          dead = true;
          hit = true;
          break;
        }
      }
    }
    if (dead) {
      w.view?.destroy(hit);
      w.view = null;
      kits.wisps.splice(i, 1);
    }
  }
}

function releaseStrandedTusk(game: Game): void {
  for (let i = 0; i < game.heroes.length; i++) {
    const hero = game.heroes[i]!;
    if (hero.carryIds.size === 0) continue;
    if (hero.dashKind === 'honeyCharge') continue;
    if (hero.dashKind === 'tuskRush' && hero.dashT > 0) continue;
    if (hero.id !== 'basaltusk') continue;
    releaseTuskCarry(game, hero, false);
  }
}

export function emberKitStep(game: Game, dt: number): void {
  const kits = game.emberKits;
  if (!kits) return;
  tickCloaks(game, kits, dt);
  tickHides(game, kits, dt);
  tickClouds(game, kits, dt);
  tickWisps(game, kits, dt);
  releaseStrandedTusk(game);
}
