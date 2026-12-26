import type { AbilityBotCtx } from '../abilities.ts';
import type { Game } from '../sim.ts';
import type { AbilityId } from '../tuning.ts';
import { dist } from '../util.ts';
import { ARCHIVE_KITS } from './kits.ts';

const BLOW_REACH = 5;

/** Somebody close, or the boss anywhere, is about to strike. */
function blowComing(game: Game, x: number, z: number): boolean {
  for (const e of game.enemies) {
    if (e.state !== 'telegraph' && e.state !== 'charge') continue;
    if (e.isBoss || dist(e.x, e.z, x, z) <= BLOW_REACH) return true;
  }
  return false;
}

function foesWithin(game: Game, x: number, z: number, reach: number): number {
  let n = 0;
  for (const e of game.enemies) if (!e.wavering && e.graceT <= 0 && dist(e.x, e.z, x, z) <= reach + e.radius) n++;
  return n;
}

export function archiveKitBotUse(id: AbilityId, ctx: AbilityBotCtx): boolean {
  const { game, hero, target, d, many } = ctx;
  if (!target) return false;
  const worthy = many || target.isBoss || target.elite;
  switch (id) {
    case 'flourish':
      return d >= 1 && d <= ARCHIVE_KITS.flourish.usefulRange;
    case 'tabletToss':
      return !target.wavering && d <= ARCHIVE_KITS.tabletToss.usefulRange;
    case 'wardStone':
      return worthy && d <= ARCHIVE_KITS.wardStone.usefulRange;
    case 'thousandCranes':
      return worthy && foesWithin(game, hero.x, hero.z, ARCHIVE_KITS.thousandCranes.radius) > 0;
    case 'foldAway':
      return blowComing(game, hero.x, hero.z);
    default:
      return false;
  }
}
