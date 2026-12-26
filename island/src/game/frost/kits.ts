import { leaveAttack } from '../attack-chain.ts';
import type { TelegraphView } from '../../core/contracts.ts';
import type { EnemyState, HeroState } from '../entities.ts';
import { setAnim } from '../entities.ts';
import { damageEnemy, healTeam, sfx } from '../combat.ts';
import { heroSeenAt } from '../senses.ts';
import type { Game } from '../sim.ts';
import type { HitInfo } from '../stages/types.ts';
import { angleDiff, clamp, dist, lerp, yawFromDir } from '../util.ts';

const BLIZZARD_COVER = [
  { d: 1.0, lat: 0, r: 1.0 },
  { d: 2.1, lat: 0, r: 1.0 },
  { d: 2.1, lat: 0.85, r: 0.85 },
  { d: 2.1, lat: -0.85, r: 0.85 },
  { d: 4.1, lat: 0, r: 1.8 },
  { d: 4.1, lat: 1.67, r: 1.7 },
  { d: 4.1, lat: -1.67, r: 1.7 },
] as const;

export const FROST_KITS = {
  snowDouble: {
    cooldown: 9,
    usefulRange: 6.5,
    distance: 4.5,
    hareDuration: 2.5,
    lureRange: 7,
    burstRadius: 2.4,
    burstDamage: 20,
    burstKnockback: 1.2,
    crystalFactor: 0.5,
    castAnim: 0.26,
  },
  glitterRun: {
    cooldown: 13,
    usefulRange: 5.5,
    duration: 4,
    speedMul: 1.35,
    trailDuration: 2,
    trailRadius: 0.95,
    dropInterval: 0.08,
    minDropDist: 0.35,
    tickInterval: 0.5,
    damage: 6,
    crystalFactor: 0.5,
    castAnim: 0.3,
  },
  silentDive: {
    cooldown: 9,
    usefulRange: 7,
    range: 7,
    airtime: 0.7,
    height: 2.2,
    radius: 2.2,
    damage: 26,
    knockback: 1.0,
    crystalFactor: 0.5,
    castAnim: 0.3,
  },
  blizzardWings: {
    cooldown: 12,
    usefulRange: 6.4,
    range: 6,
    angle: (80 * Math.PI) / 180,
    damage: 14,
    push: 3.0,
    crystalFactor: 0.5,
    castAnim: 0.3,
  },
  snowball: {
    cooldown: 9,
    usefulRange: 9.5,
    range: 10,
    speed: 8,
    radiusStart: 0.6,
    radiusEnd: 1.2,
    damageStart: 14,
    damageEnd: 30,
    knockback: 0.8,
    crystalFactor: 0.5,
    castAnim: 0.3,
    vfxInterval: 0.12,
  },
  woollyHuddle: {
    cooldown: 15,
    usefulRange: 0,
    duration: 3,
    shield: 20,
    heal: 8,
    castAnim: 0.3,
  },
} as const;

export interface FrostHareState {
  x: number;
  z: number;
  remaining: number;
  duration: number;
  castId: number;
  view: TelegraphView | null;
}

export interface FrostTrailState {
  x: number;
  z: number;
  radius: number;
  remaining: number;
  castId: number;
  view: TelegraphView | null;
}

export interface FrostRollState {
  x: number;
  z: number;
  dirX: number;
  dirZ: number;
  travelled: number;
  maxDist: number;
  radius: number;
  damage: number;
  castId: number;
  hitIds: Set<number>;
  hitCrystalIds: Set<number>;
  vfxT: number;
}

export interface FrostRunState {
  heroIndex: number;
  remaining: number;
  speedMul: number;
  dropT: number;
  lastX: number;
  lastZ: number;
  castId: number;
}

export interface FrostHuddleState {
  heroIndex: number;
  remaining: number;
  shield: number;
  /** The shield at its start. */
  full: number;
  castId: number;
}

/** One-off area hit of a kit, so other systems can react to it within the same step. */
export interface FrostKitStrike {
  /** Game time of the step it lands in; it counts in that step only. */
  at: number;
  x: number;
  z: number;
  radius: number;
  yaw: number;
  /** Half the opening angle of a cone, Math.PI for a full circle. */
  halfAngle: number;
  castId: number;
}

export interface FrostKitState {
  hares: FrostHareState[];
  trails: FrostTrailState[];
  rolls: FrostRollState[];
  runs: FrostRunState[];
  huddles: FrostHuddleState[];
  trailTick: number;
  strikes?: FrostKitStrike[];
}

export function createFrostKitState(): FrostKitState {
  return {
    hares: [],
    trails: [],
    rolls: [],
    runs: [],
    huddles: [],
    trailTick: FROST_KITS.glitterRun.tickInterval,
    strikes: [],
  };
}

function addStrike(
  game: Game,
  x: number,
  z: number,
  radius: number,
  castId: number,
  yaw = 0,
  halfAngle = Math.PI
): void {
  (game.frostKits.strikes ??= []).push({ at: game.time, x, z, radius, yaw, halfAngle, castId });
}

export function clearFrostKitState(game: Game): void {
  const kits = game.frostKits;
  if (!kits) return;
  for (let i = 0; i < kits.hares.length; i++) {
    kits.hares[i]!.view?.destroy();
    kits.hares[i]!.view = null;
  }
  kits.hares.length = 0;
  for (let i = 0; i < kits.trails.length; i++) {
    kits.trails[i]!.view?.destroy();
    kits.trails[i]!.view = null;
  }
  kits.trails.length = 0;
  kits.rolls.length = 0;
  kits.runs.length = 0;
  kits.huddles.length = 0;
  if (kits.strikes) kits.strikes.length = 0;
  kits.trailTick = FROST_KITS.glitterRun.tickInterval;
  if (!game.heroes) return;
  for (let i = 0; i < game.heroes.length; i++) {
    const hero = game.heroes[i]!;
    if (hero.id === 'hushowl' && hero.leapKind === null && hero.leapDur > 0) {
      hero.leapDur = 0;
      hero.leapT = 0;
      hero.y = 0;
      if (hero.anim.name === 'leap') {
        hero.anim.name = null;
        hero.anim.seq++;
      }
    }
  }
}

export function frostOnHeroSwap(game: Game, hero: HeroState): void {
  const kits = game.frostKits;
  if (!kits) return;
  for (let i = kits.runs.length - 1; i >= 0; i--) {
    if (kits.runs[i]!.heroIndex === hero.index) kits.runs.splice(i, 1);
  }
  for (let i = kits.huddles.length - 1; i >= 0; i--) {
    if (kits.huddles[i]!.heroIndex === hero.index) kits.huddles.splice(i, 1);
  }
}

export function frostSpeedMul(game: Game, hero: HeroState): number {
  const kits = game.frostKits;
  if (!kits) return 1;
  for (let i = 0; i < kits.runs.length; i++) {
    if (kits.runs[i]!.heroIndex === hero.index) return kits.runs[i]!.speedMul;
  }
  return 1;
}

export function frostRunActive(game: Game, hero: HeroState): boolean {
  const kits = game.frostKits;
  if (!kits) return false;
  for (let i = 0; i < kits.runs.length; i++) {
    if (kits.runs[i]!.heroIndex === hero.index) return true;
  }
  return false;
}

export function frostHuddleActive(game: Game, hero: HeroState): boolean {
  const kits = game.frostKits;
  if (!kits) return false;
  for (let i = 0; i < kits.huddles.length; i++) {
    if (kits.huddles[i]!.heroIndex === hero.index) return true;
  }
  return false;
}

export function frostAbsorbHit(game: Game, hero: HeroState, amount: number): number {
  if (amount <= 0 || !game.frostKits) return 0;
  const huddles = game.frostKits.huddles;
  for (let i = 0; i < huddles.length; i++) {
    const h = huddles[i]!;
    if (h.heroIndex !== hero.index || h.shield <= 0) continue;
    const take = Math.min(h.shield, amount);
    h.shield -= take;
    return take;
  }
  return 0;
}

export function activeHareCount(game: Game): number {
  return game.frostKits ? game.frostKits.hares.length : 0;
}

export function activeRollCount(game: Game): number {
  return game.frostKits ? game.frostKits.rolls.length : 0;
}

/** The nearest snow hare that draws enemies near it, or null. */
export function frostLureAt(game: Game, x: number, z: number): FrostHareState | null {
  const kits = game.frostKits;
  if (!kits) return null;
  const reach = FROST_KITS.snowDouble.lureRange;
  let best: FrostHareState | null = null;
  let bestD: number = reach;
  for (let i = 0; i < kits.hares.length; i++) {
    const h = kits.hares[i]!;
    if (h.remaining <= 0) continue;
    const d = dist(x, z, h.x, h.z);
    if (d <= bestD) {
      bestD = d;
      best = h;
    }
  }
  return best;
}

/** Where an enemy looks and aims: at a snow double in reach, else where it believes the active hero is. */
export function frostAimPoint(game: Game, e: EnemyState): { readonly x: number; readonly z: number } {
  return (e.heroTauntT > 0 ? null : frostLureAt(game, e.x, e.z)) ?? heroSeenAt(game);
}

function isValidTarget(e: EnemyState): boolean {
  return e.state !== 'dead' && e.state !== 'purified' && e.graceT <= 0;
}

function isLightEnemy(e: EnemyState): boolean {
  return !e.isBoss && !e.elite && !e.carryImmune;
}

function aimDir(hero: HeroState, aimX: number, aimZ: number): { x: number; z: number } {
  const l = Math.hypot(aimX, aimZ);
  if (l < 1e-4) return { x: Math.sin(hero.yaw), z: Math.cos(hero.yaw) };
  return { x: aimX / l, z: aimZ / l };
}

function castHit(castId: number, dirX = 0, dirZ = 0): HitInfo {
  return { heroHit: true, heavy: true, ability: true, dirX, dirZ, castId };
}

function burstHare(game: Game, hare: FrostHareState): void {
  const cfg = FROST_KITS.snowDouble;
  const x = hare.x;
  const z = hare.z;
  if (hare.view) {
    hare.view.destroy();
    hare.view = null;
  }
  const py = game.world.heightAt(x, z);
  game.vfx.burst('snowPuff', { x, y: py + 0.3, z } as never, { radius: cfg.burstRadius * 0.7 });
  game.vfx.burst('lightBurst', { x, y: py + 0.4, z } as never, { radius: cfg.burstRadius });
  sfx(game, 'lightBurst', x, z, 0.85);
  game.shake(0.2);
  game.abilityArea(x, z, cfg.burstRadius, 'light', hare.castId);
  addStrike(game, x, z, cfg.burstRadius, hare.castId);
  game.damageCrystalsAt(x, z, cfg.burstRadius, cfg.burstDamage * cfg.crystalFactor, castHit(hare.castId));
  for (let i = game.enemies.length - 1; i >= 0; i--) {
    const e = game.enemies[i];
    if (!e || !isValidTarget(e)) continue;
    if (dist(e.x, e.z, x, z) > cfg.burstRadius + e.radius) continue;
    const dx = e.x - x;
    const dz = e.z - z;
    const l = Math.hypot(dx, dz) || 1;
    damageEnemy(game, e, cfg.burstDamage, 'light', 'ability', {
      heroHit: true,
      heavy: true,
      ability: true,
      castId: hare.castId,
      knockback: cfg.burstKnockback,
      dirX: dx / l,
      dirZ: dz / l,
    });
  }
}

export function castSnowDouble(game: Game, hero: HeroState, ctx: { aimX: number; aimZ: number }): boolean {
  const cfg = FROST_KITS.snowDouble;
  const kits = game.frostKits;
  const dir = aimDir(hero, ctx.aimX, ctx.aimZ);
  game.beginCast(hero);
  hero.cooldowns.q = cfg.cooldown;
  leaveAttack(hero);
  hero.vx = 0;
  hero.vz = 0;
  const ox = hero.x;
  const oz = hero.z;
  const castId = hero.castId;
  setAnim(hero.anim, 'dodge', cfg.castAnim);
  const view = game.vfx.telegraph(
    { kind: 'circle', x: ox, z: oz, radius: cfg.burstRadius },
    false,
    game.elementColor('light')
  );
  view.setProgress(0);
  kits.hares.push({ x: ox, z: oz, remaining: cfg.hareDuration, duration: cfg.hareDuration, castId, view });
  const oy = game.world.heightAt(ox, oz);
  game.vfx.burst('snowPuff', { x: ox, y: oy + 0.3, z: oz } as never, { radius: 1.0 });
  game.moveEntity(ox, oz, dir.x * cfg.distance, dir.z * cfg.distance, hero.radius);
  hero.x = game.moveResX;
  hero.z = game.moveResZ;
  hero.prevX = hero.x;
  hero.prevZ = hero.z;
  hero.y = 0;
  hero.yaw = yawFromDir(dir.x, dir.z);
  const ny = game.world.heightAt(hero.x, hero.z);
  game.vfx.burst('dashTrail', { x: hero.x, y: ny + 0.35, z: hero.z } as never, {
    color: game.elementColor('light'),
    dir: hero.yaw,
  });
  game.vfx.burst('swapIn', { x: hero.x, y: ny + 0.6, z: hero.z } as never, {
    color: game.elementColor('light'),
    scale: 0.7,
  });
  sfx(game, 'lightCast', ox, oz, 0.8);
  return true;
}

function dropTrail(game: Game, run: FrostRunState, x: number, z: number): void {
  const cfg = FROST_KITS.glitterRun;
  const kits = game.frostKits;
  const view = game.vfx.telegraph({ kind: 'circle', x, z, radius: cfg.trailRadius }, false, game.elementColor('light'));
  view.setProgress(1);
  kits.trails.push({ x, z, radius: cfg.trailRadius, remaining: cfg.trailDuration, castId: run.castId, view });
  run.lastX = x;
  run.lastZ = z;
  run.dropT = cfg.dropInterval;
  const py = game.world.heightAt(x, z);
  game.vfx.burst('dashTrail', { x, y: py + 0.25, z } as never, { color: game.elementColor('light') });
  game.abilityArea(x, z, cfg.trailRadius, 'light', run.castId);
  // Zero crystal damage: this reports the footprint to blocks (and cave crystals); crystals on the trail are hurt by each tick.
  game.damageCrystalsAt(x, z, cfg.trailRadius, 0, castHit(run.castId));
}

export function castGlitterRun(game: Game, hero: HeroState): boolean {
  const cfg = FROST_KITS.glitterRun;
  const kits = game.frostKits;
  game.beginCast(hero);
  hero.cooldowns.e = cfg.cooldown;
  leaveAttack(hero);
  hero.vx = 0;
  hero.vz = 0;
  setAnim(hero.anim, 'cast', cfg.castAnim);
  for (let i = kits.runs.length - 1; i >= 0; i--) {
    if (kits.runs[i]!.heroIndex === hero.index) kits.runs.splice(i, 1);
  }
  const run: FrostRunState = {
    heroIndex: hero.index,
    remaining: cfg.duration,
    speedMul: cfg.speedMul,
    dropT: cfg.dropInterval,
    lastX: hero.x,
    lastZ: hero.z,
    castId: hero.castId,
  };
  kits.runs.push(run);
  if (kits.trails.length === 0) kits.trailTick = cfg.tickInterval;
  const py = game.world.heightAt(hero.x, hero.z);
  game.vfx.burst('lightBurst', { x: hero.x, y: py + 0.4, z: hero.z } as never, { radius: 1.6 });
  game.vfx.burst('swapIn', { x: hero.x, y: py + 0.7, z: hero.z } as never, { color: game.elementColor('light') });
  sfx(game, 'lightCast', hero.x, hero.z, 0.85);
  dropTrail(game, run, hero.x, hero.z);
  return true;
}

export function castSilentDive(
  game: Game,
  hero: HeroState,
  ctx: {
    aimX: number;
    aimZ: number;
    auto: boolean;
    target: { x: number; z: number } | null;
    cursorX: number;
    cursorZ: number;
  }
): boolean {
  const cfg = FROST_KITS.silentDive;
  let tx: number;
  let tz: number;
  if (ctx.auto && ctx.target) {
    tx = ctx.target.x;
    tz = ctx.target.z;
  } else if (!ctx.auto) {
    const cdx = ctx.cursorX - hero.x;
    const cdz = ctx.cursorZ - hero.z;
    const cd = Math.hypot(cdx, cdz);
    if (Number.isFinite(cd) && cd >= 0.05) {
      const step = Math.min(cfg.range, cd);
      tx = hero.x + (cdx / cd) * step;
      tz = hero.z + (cdz / cd) * step;
    } else {
      tx = hero.x + ctx.aimX * cfg.range;
      tz = hero.z + ctx.aimZ * cfg.range;
    }
  } else {
    tx = hero.x + ctx.aimX * cfg.range;
    tz = hero.z + ctx.aimZ * cfg.range;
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
  hero.leapKind = null;
  hero.leapT = 0;
  hero.leapDur = cfg.airtime;
  hero.leapStartX = hero.x;
  hero.leapStartZ = hero.z;
  hero.leapTargetX = tx;
  hero.leapTargetZ = tz;
  hero.invuln = Math.max(hero.invuln, cfg.airtime);
  if (Math.hypot(tx - hero.x, tz - hero.z) > 1e-4) hero.yaw = yawFromDir(tx - hero.x, tz - hero.z);
  setAnim(hero.anim, 'leap', cfg.airtime);
  sfx(game, 'owlDive', hero.x, hero.z, 0.85);
  const py = game.world.heightAt(hero.x, hero.z);
  game.vfx.burst('snowPuff', { x: hero.x, y: py + 0.2, z: hero.z } as never, { radius: 1.1 });
  return true;
}

export function updateSilentDive(game: Game, hero: HeroState, dt: number): void {
  const cfg = FROST_KITS.silentDive;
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
  const castId = hero.castId;
  const py = game.world.heightAt(x, z);
  game.vfx.burst('landing', { x, y: py + 0.1, z } as never, { radius: cfg.radius });
  game.vfx.burst('snowPuff', { x, y: py + 0.25, z } as never, { radius: cfg.radius * 0.85 });
  game.vfx.burst('windBurst', { x, y: py + 0.4, z } as never, { radius: cfg.radius });
  sfx(game, 'windCast', x, z, 0.75);
  game.shake(0.28);
  game.abilityArea(x, z, cfg.radius, 'wind');
  addStrike(game, x, z, cfg.radius, castId);
  game.rule?.onHeavySlam?.(game, x, z, true);
  game.damageCrystalsAt(x, z, cfg.radius, cfg.damage * cfg.crystalFactor, castHit(castId));
  for (let i = game.enemies.length - 1; i >= 0; i--) {
    const e = game.enemies[i];
    if (!e || !isValidTarget(e)) continue;
    if (dist(e.x, e.z, x, z) > cfg.radius + e.radius) continue;
    const ex = e.x - x;
    const ez = e.z - z;
    const l = Math.hypot(ex, ez) || 1;
    damageEnemy(game, e, cfg.damage, 'wind', 'ability', {
      heroHit: true,
      heavy: true,
      ability: true,
      castId,
      knockback: cfg.knockback,
      dirX: ex / l,
      dirZ: ez / l,
    });
  }
}

export function castBlizzardWings(game: Game, hero: HeroState, ctx: { aimX: number; aimZ: number }): boolean {
  const cfg = FROST_KITS.blizzardWings;
  const dir = aimDir(hero, ctx.aimX, ctx.aimZ);
  const aimYaw = yawFromDir(dir.x, dir.z);
  game.beginCast(hero);
  hero.cooldowns.e = cfg.cooldown;
  leaveAttack(hero);
  hero.vx = 0;
  hero.vz = 0;
  setAnim(hero.anim, 'cast', cfg.castAnim);
  const castId = hero.castId;
  const ox = hero.x;
  const oz = hero.z;
  const py = game.world.heightAt(ox, oz);
  game.vfx.burst(
    'windBurst',
    { x: ox + dir.x * cfg.range * 0.45, y: py + 0.5, z: oz + dir.z * cfg.range * 0.45 } as never,
    {
      radius: cfg.range * 0.6,
    }
  );
  game.vfx.burst('snowPuff', { x: ox + dir.x * 1.6, y: py + 0.25, z: oz + dir.z * 1.6 } as never, {
    radius: 2.2,
  });
  sfx(game, 'windCast', ox, oz, 0.88);
  game.shake(0.18);
  const half = cfg.angle * 0.5;
  addStrike(game, ox, oz, cfg.range, castId, aimYaw, half);
  for (let i = game.enemies.length - 1; i >= 0; i--) {
    const e = game.enemies[i];
    if (!e || !isValidTarget(e)) continue;
    const ex = e.x - ox;
    const ez = e.z - oz;
    const d = Math.hypot(ex, ez);
    if (d > cfg.range + e.radius) continue;
    if (d > e.radius + hero.radius + 0.35) {
      const ang = Math.abs(angleDiff(yawFromDir(ex, ez), aimYaw));
      if (ang > half) continue;
    }
    const nx = d > 1e-4 ? ex / d : dir.x;
    const nz = d > 1e-4 ? ez / d : dir.z;
    const light = isLightEnemy(e);
    damageEnemy(game, e, cfg.damage, 'wind', 'ability', {
      heroHit: true,
      heavy: true,
      ability: true,
      castId,
      knockback: light ? cfg.push : 0,
      dirX: nx,
      dirZ: nz,
    });
  }
  const crystalHit = castHit(castId, dir.x, dir.z);
  const hasCrystals = game.crystals.length > 0;
  for (let i = 0; i < BLIZZARD_COVER.length; i++) {
    const c = BLIZZARD_COVER[i]!;
    const cx = ox + dir.x * c.d - dir.z * c.lat;
    const cz = oz + dir.z * c.d + dir.x * c.lat;
    game.abilityArea(cx, cz, c.r, 'wind', castId);
    // Pickup crystals are hurt once each below; the cover circles report the cone to blocks and cave crystals.
    game.damageCrystalsAt(cx, cz, c.r, hasCrystals ? 0 : cfg.damage * cfg.crystalFactor, crystalHit);
  }
  if (hasCrystals) {
    const crystalDamage = cfg.damage * cfg.crystalFactor;
    for (let i = 0; i < game.crystals.length; i++) {
      const c = game.crystals[i]!;
      if (!c.alive) continue;
      const ex = c.x - ox;
      const ez = c.z - oz;
      const d = Math.hypot(ex, ez);
      if (d > cfg.range + c.radius) continue;
      if (d > c.radius + hero.radius + 0.35 && Math.abs(angleDiff(yawFromDir(ex, ez), aimYaw)) > half) continue;
      game.damageCrystalsAt(c.x, c.z, c.radius + 0.1, crystalDamage, crystalHit);
    }
  }
  return true;
}

export function castSnowball(game: Game, hero: HeroState, ctx: { aimX: number; aimZ: number }): boolean {
  const cfg = FROST_KITS.snowball;
  const dir = aimDir(hero, ctx.aimX, ctx.aimZ);
  const kits = game.frostKits;
  game.beginCast(hero);
  hero.cooldowns.q = cfg.cooldown;
  leaveAttack(hero);
  hero.vx = 0;
  hero.vz = 0;
  setAnim(hero.anim, 'cast', cfg.castAnim);
  kits.rolls.push({
    x: hero.x,
    z: hero.z,
    dirX: dir.x,
    dirZ: dir.z,
    travelled: 0,
    maxDist: cfg.range,
    radius: cfg.radiusStart,
    damage: cfg.damageStart,
    castId: hero.castId,
    hitIds: new Set(),
    hitCrystalIds: new Set(),
    vfxT: 0,
  });
  const py = game.world.heightAt(hero.x, hero.z);
  game.vfx.burst('snowPuff', { x: hero.x, y: py + 0.25, z: hero.z } as never, { radius: 1.2 });
  game.vfx.burst('earthBurst', { x: hero.x, y: py + 0.3, z: hero.z } as never, { radius: cfg.radiusStart });
  sfx(game, 'snowRoll', hero.x, hero.z, 0.85);
  game.abilityArea(hero.x, hero.z, cfg.radiusStart, 'earth', hero.castId);
  return true;
}

export function castWoollyHuddle(game: Game, hero: HeroState): boolean {
  const cfg = FROST_KITS.woollyHuddle;
  const kits = game.frostKits;
  game.beginCast(hero);
  hero.cooldowns.e = cfg.cooldown;
  leaveAttack(hero);
  hero.vx = 0;
  hero.vz = 0;
  setAnim(hero.anim, 'cast', cfg.castAnim);
  let rec: FrostHuddleState | null = null;
  for (let i = 0; i < kits.huddles.length; i++) {
    if (kits.huddles[i]!.heroIndex === hero.index) {
      rec = kits.huddles[i]!;
      break;
    }
  }
  if (!rec) {
    rec = { heroIndex: hero.index, remaining: 0, shield: 0, full: 0, castId: hero.castId };
    kits.huddles.push(rec);
  }
  rec.remaining = cfg.duration;
  rec.full = cfg.shield * hero.arcaneMul;
  rec.shield = rec.full;
  rec.castId = hero.castId;
  const py = game.world.heightAt(hero.x, hero.z);
  game.vfx.burst('earthBurst', { x: hero.x, y: py + 0.35, z: hero.z } as never, { radius: 1.6, color: 0x8fb35a });
  game.addFxRing(hero.x, hero.z, 0x8fb35a, 0.8, 2.2, 0.5);
  sfx(game, 'earthSlam', hero.x, hero.z, 0.55, 1.25);
  game.quietAbilityArea(hero.x, hero.z, 2.2, 'earth', hero.castId);
  return true;
}

function tickHares(game: Game, kits: FrostKitState, dt: number): void {
  for (let i = kits.hares.length - 1; i >= 0; i--) {
    const hare = kits.hares[i]!;
    hare.remaining -= dt;
    if (hare.remaining > 0) {
      hare.view?.setProgress(clamp(1 - hare.remaining / hare.duration, 0, 1));
      continue;
    }
    kits.hares.splice(i, 1);
    burstHare(game, hare);
  }
}

function tickRuns(game: Game, kits: FrostKitState, dt: number): void {
  const cfg = FROST_KITS.glitterRun;
  for (let i = kits.runs.length - 1; i >= 0; i--) {
    const run = kits.runs[i]!;
    const hero = game.heroes[run.heroIndex];
    if (!hero || hero.down) {
      kits.runs.splice(i, 1);
      continue;
    }
    run.remaining -= dt;
    if (run.remaining <= 0) {
      kits.runs.splice(i, 1);
      continue;
    }
    run.dropT -= dt;
    if (run.dropT > 0) continue;
    if (dist(hero.x, hero.z, run.lastX, run.lastZ) >= cfg.minDropDist) {
      dropTrail(game, run, hero.x, hero.z);
    } else {
      run.dropT = cfg.dropInterval;
    }
  }
}

function tickTrails(game: Game, kits: FrostKitState, dt: number): void {
  const cfg = FROST_KITS.glitterRun;
  if (kits.trails.length > 0) {
    kits.trailTick -= dt;
    if (kits.trailTick <= 1e-9) {
      kits.trailTick += cfg.tickInterval;
      for (let i = game.enemies.length - 1; i >= 0; i--) {
        const e = game.enemies[i];
        if (!e || !isValidTarget(e)) continue;
        let onCast = 0;
        for (let j = 0; j < kits.trails.length; j++) {
          const p = kits.trails[j]!;
          if (dist(e.x, e.z, p.x, p.z) <= p.radius + e.radius * 0.5) {
            onCast = p.castId;
            break;
          }
        }
        if (!onCast) continue;
        damageEnemy(game, e, cfg.damage, 'light', 'ability', {
          heroHit: true,
          heavy: true,
          ability: true,
          castId: onCast,
          knockback: 0,
          dirX: 0,
          dirZ: 1,
        });
      }
      for (let i = 0; i < game.crystals.length; i++) {
        const c = game.crystals[i]!;
        if (!c.alive) continue;
        let onCast = 0;
        for (let j = 0; j < kits.trails.length; j++) {
          const p = kits.trails[j]!;
          if (dist(c.x, c.z, p.x, p.z) <= p.radius + c.radius) {
            onCast = p.castId;
            break;
          }
        }
        if (!onCast) continue;
        game.damageCrystalsAt(c.x, c.z, c.radius + 0.1, cfg.damage * cfg.crystalFactor, castHit(onCast));
      }
    }
  } else {
    kits.trailTick = cfg.tickInterval;
  }
  for (let i = kits.trails.length - 1; i >= 0; i--) {
    const p = kits.trails[i]!;
    p.remaining -= dt;
    if (p.remaining <= 1e-9) {
      p.view?.destroy();
      p.view = null;
      kits.trails.splice(i, 1);
    }
  }
  if (kits.trails.length === 0) kits.trailTick = cfg.tickInterval;
}

function tickRolls(game: Game, kits: FrostKitState, dt: number): void {
  const cfg = FROST_KITS.snowball;
  for (let i = kits.rolls.length - 1; i >= 0; i--) {
    const roll = kits.rolls[i]!;
    const remaining = roll.maxDist - roll.travelled;
    if (remaining <= 1e-6) {
      kits.rolls.splice(i, 1);
      continue;
    }
    const step = Math.min(cfg.speed * dt, remaining);
    const ox = roll.x;
    const oz = roll.z;
    game.moveEntity(ox, oz, roll.dirX * step, roll.dirZ * step, roll.radius * 0.7);
    const nx = game.moveResX;
    const nz = game.moveResZ;
    const moved = Math.hypot(nx - ox, nz - oz);
    roll.x = nx;
    roll.z = nz;
    roll.travelled += moved;
    const k = clamp(roll.travelled / roll.maxDist, 0, 1);
    roll.radius = lerp(cfg.radiusStart, cfg.radiusEnd, k);
    roll.damage = lerp(cfg.damageStart, cfg.damageEnd, k);
    roll.vfxT -= dt;
    if (roll.vfxT <= 0) {
      roll.vfxT = cfg.vfxInterval;
      const py = game.world.heightAt(roll.x, roll.z);
      game.vfx.burst('snowPuff', { x: roll.x, y: py + 0.2, z: roll.z } as never, { radius: roll.radius });
      game.vfx.burst('dashTrail', { x: roll.x, y: py + 0.3, z: roll.z } as never, {
        color: game.elementColor('earth'),
        dir: yawFromDir(roll.dirX, roll.dirZ),
      });
    }
    game.abilityArea(roll.x, roll.z, roll.radius, 'earth', roll.castId);
    const castId = roll.castId;
    let stop = false;
    for (let j = game.enemies.length - 1; j >= 0; j--) {
      const e = game.enemies[j];
      if (!e || !isValidTarget(e) || roll.hitIds.has(e.id)) continue;
      if (dist(e.x, e.z, roll.x, roll.z) > roll.radius + e.radius) continue;
      roll.hitIds.add(e.id);
      const light = isLightEnemy(e);
      const ex = e.x - roll.x;
      const ez = e.z - roll.z;
      const el = Math.hypot(ex, ez) || 1;
      damageEnemy(game, e, roll.damage, 'earth', 'ability', {
        heroHit: true,
        heavy: true,
        ability: true,
        castId,
        knockback: light ? cfg.knockback : 0,
        dirX: light ? ex / el : roll.dirX,
        dirZ: light ? ez / el : roll.dirZ,
      });
      if (!light) {
        stop = true;
        break;
      }
    }
    // Zero crystal damage: the footprint cracks or launches blocks and wakes cave crystals; pickup crystals are hurt once each.
    game.damageCrystalsAt(roll.x, roll.z, roll.radius, 0, castHit(castId, roll.dirX, roll.dirZ));
    for (let j = 0; j < game.crystals.length; j++) {
      const c = game.crystals[j]!;
      if (!c.alive || roll.hitCrystalIds.has(c.id)) continue;
      if (dist(c.x, c.z, roll.x, roll.z) > roll.radius + c.radius) continue;
      roll.hitCrystalIds.add(c.id);
      game.damageCrystalsAt(
        c.x,
        c.z,
        c.radius + 0.1,
        roll.damage * cfg.crystalFactor,
        castHit(castId, roll.dirX, roll.dirZ)
      );
    }
    if (!stop && moved < step * 0.5) stop = true;
    if (!stop && roll.travelled >= roll.maxDist - 1e-6) stop = true;
    if (stop) {
      const py = game.world.heightAt(roll.x, roll.z);
      game.vfx.burst('snowPuff', { x: roll.x, y: py + 0.25, z: roll.z } as never, { radius: roll.radius * 1.4 });
      kits.rolls.splice(i, 1);
    }
  }
}

function tickHuddles(game: Game, kits: FrostKitState, dt: number): void {
  const cfg = FROST_KITS.woollyHuddle;
  for (let i = kits.huddles.length - 1; i >= 0; i--) {
    const h = kits.huddles[i]!;
    const hero = game.heroes[h.heroIndex];
    if (!hero || hero.down) {
      kits.huddles.splice(i, 1);
      continue;
    }
    h.remaining -= dt;
    if (h.remaining > 0) continue;
    kits.huddles.splice(i, 1);
    healTeam(game, cfg.heal * game.powerOf(h.castId));
  }
}

export function frostKitStep(game: Game, dt: number): void {
  const kits = game.frostKits;
  if (!kits) return;
  const strikes = kits.strikes;
  if (strikes) {
    for (let i = strikes.length - 1; i >= 0; i--) if (strikes[i]!.at !== game.time) strikes.splice(i, 1);
  }
  tickHares(game, kits, dt);
  tickRuns(game, kits, dt);
  tickTrails(game, kits, dt);
  tickRolls(game, kits, dt);
  tickHuddles(game, kits, dt);
}
