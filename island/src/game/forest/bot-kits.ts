import type { AbilityBotCtx } from '../abilities.ts';
import type { Game } from '../sim.ts';
import type { AbilityId } from '../tuning.ts';
import { dist } from '../util.ts';
import { FOREST_KITS, enemyAsleep, nineLivesActive } from './kits.ts';

const BLOW_REACH = 5;

/** Somebody close, or the boss anywhere, is about to strike. */
function blowComing(game: Game, x: number, z: number): boolean {
  for (const e of game.enemies) {
    if (e.state !== 'telegraph' && e.state !== 'charge') continue;
    if (e.isBoss || dist(e.x, e.z, x, z) <= BLOW_REACH) return true;
  }
  return false;
}

export function forestKitBotUse(id: AbilityId, ctx: AbilityBotCtx): boolean {
  const { game, hero, target, d, many } = ctx;
  switch (id) {
    case 'duskPounce':
      return !!target && d >= 1.5 && d <= FOREST_KITS.duskPounce.usefulRange;
    case 'brambleRun':
      return !!target && d >= 1 && d <= FOREST_KITS.brambleRun.usefulRange;
    case 'moonbeam':
      return !!target && d <= FOREST_KITS.moonbeam.usefulRange;
    case 'dreamDust':
      if (!target || target.isBoss || target.wavering || enemyAsleep(game, target)) return false;
      return d <= FOREST_KITS.dreamDust.usefulRange && (many || target.elite || hero.hp < hero.maxHp * 0.6);
    case 'nineLives':
      return !nineLivesActive(game, hero) && blowComing(game, hero.x, hero.z);
    case 'packHowl':
      if (!target || game.forestKits.howlT > 0) return false;
      return d <= FOREST_KITS.packHowl.radius && (many || target.isBoss || target.elite);
    default:
      return false;
  }
}
