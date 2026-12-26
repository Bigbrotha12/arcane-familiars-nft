import type { Element, SfxName, VfxName } from '../../core/contracts.ts';
import { leaveAttack } from '../attack-chain.ts';
import { damageEnemy, sfx, staggerEnemy } from '../combat.ts';
import type { HeroState } from '../entities.ts';
import { setAnim } from '../entities.ts';
import type { Game } from '../sim.ts';
import { dist, yawFromDir } from '../util.ts';

/** Provisional numbers: every ability but Rewrite is one strike for now. */
export const ARCHIVE_KITS = {
  flourish: { cooldown: 9, usefulRange: 6, distance: 6, radius: 1.8, damage: 24, knockback: 0.8, invuln: 0.2 },
  rewrite: { cooldown: 14, usefulRange: 7, power: 0.7 },
  wardStone: { cooldown: 16, usefulRange: 3, radius: 3, damage: 20, duration: 5, guard: 0.4 },
  tabletToss: { cooldown: 10, usefulRange: 9, range: 9, radius: 1.8, damage: 26, knockback: 1, targets: 4 },
  thousandCranes: { cooldown: 13, usefulRange: 3.5, radius: 2.6, damage: 22, duration: 4, cranes: 8, knockback: 0.6 },
  foldAway: { cooldown: 11, usefulRange: 0, radius: 3, damage: 14, duration: 0.8, knockback: 2.6 },
} as const;

export interface ArchiveCastCtx {
  aimX: number;
  aimZ: number;
  target: { x: number; z: number } | null;
}

interface Blow {
  radius: number;
  damage: number;
  knockback?: number;
  stagger?: number;
}

function begin(game: Game, hero: HeroState, slot: 'q' | 'e', cooldown: number): void {
  game.beginCast(hero);
  hero.cooldowns[slot] = cooldown;
  leaveAttack(hero);
  hero.vx = 0;
  hero.vz = 0;
}

function strike(game: Game, hero: HeroState, x: number, z: number, blow: Blow, element: Element, look: VfxName): void {
  game.vfx.burst(look, game.tmpVec.set(x, game.world.heightAt(x, z) + 0.4, z), { radius: blow.radius });
  game.abilityArea(x, z, blow.radius, element);
  game.damageCrystalsAt(x, z, blow.radius, blow.damage * 0.5, {
    heroHit: true,
    heavy: true,
    ability: true,
    dirX: Math.sin(hero.yaw),
    dirZ: Math.cos(hero.yaw),
    castId: hero.castId,
  });
  for (const e of game.enemies.slice()) {
    if (e.state === 'dead' || e.state === 'purified' || e.graceT > 0) continue;
    const d = dist(e.x, e.z, x, z);
    if (d > blow.radius + e.radius) continue;
    damageEnemy(game, e, blow.damage, element, 'ability', {
      heroHit: true,
      heavy: true,
      ability: true,
      castId: hero.castId,
      knockback: blow.knockback,
      dirX: (e.x - x) / (d || 1),
      dirZ: (e.z - z) / (d || 1),
    });
    if (blow.stagger && e.hp > 0 && !e.wavering) staggerEnemy(game, e, blow.stagger);
  }
}

function around(
  game: Game,
  hero: HeroState,
  slot: 'q' | 'e',
  cfg: Blow & { cooldown: number },
  element: Element,
  look: VfxName,
  sound: SfxName
): boolean {
  begin(game, hero, slot, cfg.cooldown);
  setAnim(hero.anim, 'cast', 0.4);
  sfx(game, sound, hero.x, hero.z, 0.8, 1);
  strike(game, hero, hero.x, hero.z, cfg, element, look);
  return true;
}

export function castFlourish(game: Game, hero: HeroState, ctx: ArchiveCastCtx): boolean {
  const cfg = ARCHIVE_KITS.flourish;
  begin(game, hero, 'q', cfg.cooldown);
  hero.invuln = Math.max(hero.invuln, cfg.invuln);
  hero.yaw = yawFromDir(ctx.aimX, ctx.aimZ);
  game.moveEntity(hero.x, hero.z, ctx.aimX * cfg.distance, ctx.aimZ * cfg.distance, hero.radius);
  hero.x = game.moveResX;
  hero.z = game.moveResZ;
  setAnim(hero.anim, 'leap', 0.3);
  sfx(game, 'waterCast', hero.x, hero.z, 0.8, 1);
  strike(game, hero, hero.x, hero.z, cfg, 'water', 'inkSplash');
  return true;
}

export function castWardStone(game: Game, hero: HeroState): boolean {
  return around(game, hero, 'q', ARCHIVE_KITS.wardStone, 'fire', 'fireBurst', 'tabletStamp');
}

export function castTabletToss(game: Game, hero: HeroState, ctx: ArchiveCastCtx): boolean {
  const cfg = ARCHIVE_KITS.tabletToss;
  begin(game, hero, 'e', cfg.cooldown);
  const far = ctx.target ? Math.min(cfg.range, dist(hero.x, hero.z, ctx.target.x, ctx.target.z)) : cfg.range * 0.7;
  hero.yaw = yawFromDir(ctx.aimX, ctx.aimZ);
  setAnim(hero.anim, 'cast', 0.35);
  sfx(game, 'tabletStamp', hero.x, hero.z, 0.8, 1.1);
  strike(game, hero, hero.x + ctx.aimX * far, hero.z + ctx.aimZ * far, cfg, 'fire', 'fireBurst');
  return true;
}

export function castThousandCranes(game: Game, hero: HeroState): boolean {
  return around(game, hero, 'q', ARCHIVE_KITS.thousandCranes, 'wind', 'pageBurst', 'paperFold');
}

export function castFoldAway(game: Game, hero: HeroState): boolean {
  const cfg = ARCHIVE_KITS.foldAway;
  hero.invuln = Math.max(hero.invuln, cfg.duration);
  return around(game, hero, 'e', cfg, 'wind', 'pageBurst', 'paperFold');
}
