import type { AbilityBotCtx } from '../abilities.ts';
import type { AbilityId } from '../tuning.ts';
import { ARCHIVE_KITS } from './kits.ts';

export function archiveKitBotUse(id: AbilityId, ctx: AbilityBotCtx): boolean {
  const { hero, target, d, many, bossThreat } = ctx;
  switch (id) {
    case 'flourish':
      return !!target && d >= 1.2 && d <= ARCHIVE_KITS.flourish.usefulRange;
    case 'tabletToss':
      return !!target && d <= ARCHIVE_KITS.tabletToss.usefulRange;
    case 'rewrite':
      return !!target && d <= ARCHIVE_KITS.rewrite.usefulRange;
    case 'wardStone':
    case 'thousandCranes':
      return !!target && d <= ARCHIVE_KITS[id].usefulRange && (many || target.isBoss || target.elite);
    case 'foldAway':
      return hero.hp < hero.maxHp * 0.5 || (bossThreat && d <= 4.5);
    default:
      return false;
  }
}
