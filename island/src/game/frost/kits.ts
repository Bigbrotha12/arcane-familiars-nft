import type { Element } from '../../core/contracts.ts';
import type { HeroState } from '../entities.ts';
import { setAnim } from '../entities.ts';
import type { Game } from '../sim.ts';
import { damageEnemy, sfx } from '../combat.ts';
import { dist } from '../util.ts';

/** Provisional Frostpeak ability numbers until the full kits package lands. */
export const FROST_KITS = {
  snowDouble: {
    cooldown: 11,
    usefulRange: 6.5,
    distance: 4.2,
    radius: 1.8,
    damage: 22,
    knockback: 1.0,
    invuln: 0.15,
  },
  glitterRun: {
    cooldown: 16,
    usefulRange: 5,
    radius: 2.4,
    damage: 14,
    knockback: 0.8,
  },
  silentDive: {
    cooldown: 13,
    usefulRange: 7,
    range: 6,
    radius: 2.2,
    damage: 26,
    knockback: 1.2,
    invuln: 0.2,
  },
  blizzardWings: {
    cooldown: 15,
    usefulRange: 5.5,
    ahead: 1.6,
    radius: 3.4,
    damage: 18,
    knockback: 2.4,
  },
  snowball: {
    cooldown: 12,
    usefulRange: 8,
    range: 6,
    delay: 0.25,
    radius: 2.0,
    damage: 24,
    knockback: 1.2,
  },
  woollyHuddle: {
    cooldown: 18,
    usefulRange: 0,
    duration: 2.5,
    heal: 16,
  },
} as const;

function frostBurst(
  game: Game,
  hero: HeroState,
  x: number,
  z: number,
  radius: number,
  damage: number,
  element: Element,
  knockback: number,
  vfx: 'lightBurst' | 'windBurst' | 'earthBurst'
): void {
  const py = game.world.heightAt(x, z);
  game.vfx.burst(vfx, { x, y: py + 0.4, z } as never, { radius });
  game.abilityArea(x, z, radius, element);
  game.damageCrystalsAt(x, z, radius, damage * 0.5, {
    heroHit: true,
    heavy: true,
    ability: true,
    dirX: 0,
    dirZ: 1,
    castId: hero.castId,
  });
  for (const e of game.enemies.slice()) {
    if (e.state === 'dead' || e.graceT > 0 || e.state === 'purified') continue;
    if (dist(e.x, e.z, x, z) > radius + e.radius) continue;
    const dx = e.x - x;
    const dz = e.z - z;
    const l = Math.hypot(dx, dz) || 1;
    damageEnemy(game, e, damage, element, 'ability', {
      heroHit: true,
      heavy: true,
      ability: true,
      castId: hero.castId,
      knockback,
      dirX: dx / l,
      dirZ: dz / l,
    });
  }
}

export function castSnowDouble(game: Game, hero: HeroState, ctx: { aimX: number; aimZ: number }): boolean {
  const cfg = FROST_KITS.snowDouble;
  game.beginCast(hero);
  hero.cooldowns.q = cfg.cooldown;
  hero.attacking = false;
  hero.vx = 0;
  hero.vz = 0;
  hero.invuln = Math.max(hero.invuln, cfg.invuln);
  game.moveEntity(hero.x, hero.z, ctx.aimX * cfg.distance, ctx.aimZ * cfg.distance, hero.radius);
  hero.x = game.moveResX;
  hero.z = game.moveResZ;
  hero.y = 0;
  hero.yaw = Math.atan2(ctx.aimX, ctx.aimZ);
  setAnim(hero.anim, 'dodge', 0.26);
  sfx(game, 'lightCast', hero.x, hero.z, 0.8);
  frostBurst(game, hero, hero.x, hero.z, cfg.radius, cfg.damage, 'light', cfg.knockback, 'lightBurst');
  return true;
}

export function castGlitterRun(game: Game, hero: HeroState): boolean {
  const cfg = FROST_KITS.glitterRun;
  game.beginCast(hero);
  hero.cooldowns.e = cfg.cooldown;
  hero.attacking = false;
  hero.vx = 0;
  hero.vz = 0;
  setAnim(hero.anim, 'cast', 0.3);
  sfx(game, 'lightCast', hero.x, hero.z, 0.85);
  frostBurst(game, hero, hero.x, hero.z, cfg.radius, cfg.damage, 'light', cfg.knockback, 'lightBurst');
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
    tx = ctx.cursorX;
    tz = ctx.cursorZ;
    if (!Number.isFinite(tx) || !Number.isFinite(tz) || Math.hypot(tx - hero.x, tz - hero.z) < 0.05) {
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
  game.beginCast(hero);
  hero.cooldowns.q = cfg.cooldown;
  hero.attacking = false;
  hero.vx = 0;
  hero.vz = 0;
  hero.invuln = Math.max(hero.invuln, cfg.invuln);
  game.moveEntity(hero.x, hero.z, tx - hero.x, tz - hero.z, hero.radius);
  hero.x = game.moveResX;
  hero.z = game.moveResZ;
  hero.y = 0;
  setAnim(hero.anim, 'cast', 0.3);
  sfx(game, 'windCast', hero.x, hero.z, 0.85);
  frostBurst(game, hero, hero.x, hero.z, cfg.radius, cfg.damage, 'wind', cfg.knockback, 'windBurst');
  return true;
}

export function castBlizzardWings(game: Game, hero: HeroState, ctx: { aimX: number; aimZ: number }): boolean {
  const cfg = FROST_KITS.blizzardWings;
  game.beginCast(hero);
  hero.cooldowns.e = cfg.cooldown;
  hero.attacking = false;
  hero.vx = 0;
  hero.vz = 0;
  setAnim(hero.anim, 'cast', 0.3);
  sfx(game, 'windCast', hero.x, hero.z, 0.85);
  const cx = hero.x + ctx.aimX * cfg.ahead;
  const cz = hero.z + ctx.aimZ * cfg.ahead;
  frostBurst(game, hero, cx, cz, cfg.radius, cfg.damage, 'wind', cfg.knockback, 'windBurst');
  return true;
}

export function castSnowball(game: Game, hero: HeroState, ctx: { aimX: number; aimZ: number }): boolean {
  const cfg = FROST_KITS.snowball;
  game.beginCast(hero);
  hero.cooldowns.q = cfg.cooldown;
  hero.attacking = false;
  hero.vx = 0;
  hero.vz = 0;
  setAnim(hero.anim, 'cast', 0.3);
  game.moveEntity(hero.x, hero.z, ctx.aimX * cfg.range, ctx.aimZ * cfg.range, hero.radius);
  const tx = game.moveResX;
  const tz = game.moveResZ;
  sfx(game, 'earthSlam', hero.x, hero.z, 0.8);
  game.strikes.push({
    x: tx,
    z: tz,
    radius: cfg.radius,
    delay: cfg.delay,
    t: 0,
    damage: cfg.damage,
    element: 'earth',
    source: 'ability',
    knockback: cfg.knockback,
    friendly: true,
    done: false,
    vfx: 'earthBurst',
    castId: hero.castId,
    ability: true,
  });
  return true;
}

export function castWoollyHuddle(game: Game, hero: HeroState): boolean {
  const cfg = FROST_KITS.woollyHuddle;
  game.beginCast(hero);
  hero.cooldowns.e = cfg.cooldown;
  hero.attacking = false;
  hero.vx = 0;
  hero.vz = 0;
  hero.guardT = Math.max(hero.guardT, cfg.duration);
  setAnim(hero.anim, 'cast', 0.3);
  sfx(game, 'heal', hero.x, hero.z, 0.8);
  game.vfx.burst('heal', { x: hero.x, y: game.world.heightAt(hero.x, hero.z) + 0.7, z: hero.z } as never, {
    radius: 2.4,
  });
  game.healTeam(cfg.heal);
  return true;
}
