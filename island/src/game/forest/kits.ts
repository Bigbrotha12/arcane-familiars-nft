import type { Element, SfxName, VfxName } from '../../core/contracts.ts';
import { leaveAttack } from '../attack-chain.ts';
import { damageEnemy, sfx, staggerEnemy } from '../combat.ts';
import type { HeroState } from '../entities.ts';
import { setAnim } from '../entities.ts';
import type { Game } from '../sim.ts';
import { dist, yawFromDir } from '../util.ts';

/** Provisional numbers: every ability is one strike for now. */
export const FOREST_KITS = {
  duskPounce: { cooldown: 9, usefulRange: 6, distance: 5, radius: 1.8, damage: 24, knockback: 1, invuln: 0.2 },
  nineLives: { cooldown: 14, usefulRange: 0, duration: 4, radius: 2.4, damage: 22, knockback: 1.2 },
  moonbeam: { cooldown: 11, usefulRange: 8, range: 8, radius: 1.6, duration: 2, damage: 30, knockback: 0.4 },
  dreamDust: { cooldown: 14, usefulRange: 7, range: 6, radius: 2.4, damage: 8, sleep: 1.6, wakeMul: 1.5 },
  brambleRun: { cooldown: 10, usefulRange: 7, distance: 6, radius: 1.8, damage: 24, knockback: 1.2, invuln: 0.15 },
  packHowl: { cooldown: 18, usefulRange: 5, radius: 4, damage: 6, flinch: 0.5, duration: 5, damageMul: 1.2 },
} as const;

export interface ForestCastCtx {
  aimX: number;
  aimZ: number;
  target: { x: number; z: number } | null;
}

function begin(game: Game, hero: HeroState, slot: 'q' | 'e', cooldown: number): void {
  game.beginCast(hero);
  hero.cooldowns[slot] = cooldown;
  leaveAttack(hero);
  hero.vx = 0;
  hero.vz = 0;
}

function strike(
  game: Game,
  hero: HeroState,
  x: number,
  z: number,
  hit: { radius: number; damage: number; knockback?: number; stagger?: number },
  element: Element,
  look: VfxName
): void {
  game.vfx.burst(look, game.tmpVec.set(x, game.world.heightAt(x, z) + 0.4, z), { radius: hit.radius });
  game.abilityArea(x, z, hit.radius, element);
  game.damageCrystalsAt(x, z, hit.radius, hit.damage * 0.5, {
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
    if (d > hit.radius + e.radius) continue;
    damageEnemy(game, e, hit.damage, element, 'ability', {
      heroHit: true,
      heavy: true,
      ability: true,
      castId: hero.castId,
      knockback: hit.knockback,
      dirX: (e.x - x) / (d || 1),
      dirZ: (e.z - z) / (d || 1),
    });
    if (hit.stagger && e.hp > 0 && !e.wavering) staggerEnemy(game, e, hit.stagger);
  }
}

function dashStrike(
  game: Game,
  hero: HeroState,
  ctx: ForestCastCtx,
  cfg: { distance: number; radius: number; damage: number; knockback: number; invuln: number },
  element: Element,
  look: VfxName,
  sound: SfxName
): void {
  hero.invuln = Math.max(hero.invuln, cfg.invuln);
  hero.yaw = yawFromDir(ctx.aimX, ctx.aimZ);
  game.moveEntity(hero.x, hero.z, ctx.aimX * cfg.distance, ctx.aimZ * cfg.distance, hero.radius);
  hero.x = game.moveResX;
  hero.z = game.moveResZ;
  setAnim(hero.anim, 'leap', 0.3);
  sfx(game, sound, hero.x, hero.z, 0.8, 1);
  strike(game, hero, hero.x, hero.z, cfg, element, look);
}

function aimedStrike(
  game: Game,
  hero: HeroState,
  ctx: ForestCastCtx,
  cfg: { range: number; radius: number; damage: number; knockback?: number; stagger?: number },
  look: VfxName
): void {
  const far = ctx.target ? Math.min(cfg.range, dist(hero.x, hero.z, ctx.target.x, ctx.target.z)) : cfg.range * 0.7;
  hero.yaw = yawFromDir(ctx.aimX, ctx.aimZ);
  setAnim(hero.anim, 'cast', 0.35);
  sfx(game, 'lightCast', hero.x, hero.z, 0.8, 0.9);
  strike(game, hero, hero.x + ctx.aimX * far, hero.z + ctx.aimZ * far, cfg, 'light', look);
}

export function castDuskPounce(game: Game, hero: HeroState, ctx: ForestCastCtx): boolean {
  begin(game, hero, 'q', FOREST_KITS.duskPounce.cooldown);
  dashStrike(game, hero, ctx, FOREST_KITS.duskPounce, 'fire', 'fireBurst', 'fireCast');
  return true;
}

export function castNineLives(game: Game, hero: HeroState): boolean {
  const cfg = FOREST_KITS.nineLives;
  begin(game, hero, 'e', cfg.cooldown);
  hero.guardT = Math.max(hero.guardT, cfg.duration);
  setAnim(hero.anim, 'cast', 0.3);
  sfx(game, 'fireCast', hero.x, hero.z, 0.8, 1.1);
  strike(game, hero, hero.x, hero.z, cfg, 'fire', 'fireBurst');
  return true;
}

export function castMoonbeam(game: Game, hero: HeroState, ctx: ForestCastCtx): boolean {
  begin(game, hero, 'q', FOREST_KITS.moonbeam.cooldown);
  aimedStrike(game, hero, ctx, FOREST_KITS.moonbeam, 'lightBurst');
  return true;
}

export function castDreamDust(game: Game, hero: HeroState, ctx: ForestCastCtx): boolean {
  const { sleep, ...cfg } = FOREST_KITS.dreamDust;
  begin(game, hero, 'e', cfg.cooldown);
  aimedStrike(game, hero, ctx, { ...cfg, stagger: sleep }, 'moonDust');
  return true;
}

export function castBrambleRun(game: Game, hero: HeroState, ctx: ForestCastCtx): boolean {
  begin(game, hero, 'q', FOREST_KITS.brambleRun.cooldown);
  dashStrike(game, hero, ctx, FOREST_KITS.brambleRun, 'earth', 'earthBurst', 'earthSlam');
  return true;
}

export function castPackHowl(game: Game, hero: HeroState): boolean {
  const { flinch, ...cfg } = FOREST_KITS.packHowl;
  begin(game, hero, 'e', cfg.cooldown);
  setAnim(hero.anim, 'cast', 0.5);
  sfx(game, 'howl', hero.x, hero.z, 0.85, 1);
  strike(game, hero, hero.x, hero.z, { ...cfg, stagger: flinch }, 'earth', 'earthBurst');
  return true;
}
