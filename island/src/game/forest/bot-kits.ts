import type { AbilityBotCtx } from '../abilities.ts';
import type { AbilityId } from '../tuning.ts';
import { FOREST_KITS } from './kits.ts';

export function forestKitBotUse(id: AbilityId, ctx: AbilityBotCtx): boolean {
  const { hero, target, d, many, bossThreat } = ctx;
  switch (id) {
    case 'duskPounce':
    case 'brambleRun':
      return !!target && d >= 1.2 && d <= FOREST_KITS[id].usefulRange;
    case 'moonbeam':
    case 'dreamDust':
      return !!target && d <= FOREST_KITS[id].usefulRange;
    case 'nineLives':
      return hero.hp < hero.maxHp * 0.7 || (bossThreat && d <= 4.5);
    case 'packHowl':
      return !!target && d <= FOREST_KITS.packHowl.radius && (many || target.isBoss);
    default:
      return false;
  }
}
