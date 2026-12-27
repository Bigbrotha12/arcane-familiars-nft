import type { HeroState } from '../entities.ts';
import type { Game } from '../sim.ts';
import { getDarkRule } from './dark-rule.ts';

let outX = 0;
let outZ = 0;

/** In a fight without a lit crystal near, the bot walks to one it can wake. */
export function lanternSteer(game: Game, hero: HeroState): boolean {
  const rule = getDarkRule(game);
  if (!rule || game.islet < 1 || game.enemies.length === 0) return false;
  if (rule.litCrystalAt(hero.x, hero.z, 7)) return false;
  const next = rule.unlitCrystalNear(hero.x, hero.z, 12);
  if (!next) return false;
  const dx = next.x - hero.x;
  const dz = next.z - hero.z;
  const d = Math.hypot(dx, dz) || 1;
  outX = dx / d;
  outZ = dz / d;
  return true;
}

export const lanternX = (): number => outX;
export const lanternZ = (): number => outZ;
