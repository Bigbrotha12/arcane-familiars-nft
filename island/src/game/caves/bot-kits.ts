import type { AbilityBotCtx } from '../abilities.ts';
import type { AbilityId } from '../tuning.ts';
import { CAVE_KITS, activeGeodeCount, hasActiveTidalShell, isBurrowLocked } from './kits.ts';

export function caveKitBotUse(id: AbilityId, ctx: AbilityBotCtx): boolean {
  const { game, hero, target, d, many } = ctx;
  switch (id) {
    case 'shellSpin': {
      const cfg = CAVE_KITS.shellSpin;
      return !!target && d >= cfg.botMin && d <= cfg.botMax;
    }
    case 'tidalShell': {
      const cfg = CAVE_KITS.tidalShell;
      if (hasActiveTidalShell(game)) return false;
      if (!many) return false;
      for (const h of game.heroes) {
        if (h.down) continue;
        if (h.hp < h.maxHp * cfg.botLowHpFrac) return true;
      }
      return false;
    }
    case 'burrow': {
      const cfg = CAVE_KITS.burrow;
      if (!target || isBurrowLocked(game, hero)) return false;
      return d >= cfg.botMin && d <= cfg.botMax;
    }
    case 'geode': {
      const cfg = CAVE_KITS.geode;
      if (!target) return false;
      if (activeGeodeCount(game) >= cfg.botMaxActive) return false;
      if (d > cfg.botMax) return false;
      if (target.isBoss) return false;
      return many || hero.hp < hero.maxHp * 0.6;
    }
    case 'swoop': {
      const cfg = CAVE_KITS.swoop;
      return !!target && d >= cfg.botMin && d <= cfg.botMax;
    }
    case 'sonar': {
      const cfg = CAVE_KITS.sonar;
      return !!target && d >= cfg.botMin && d <= cfg.botMax;
    }
    default:
      return false;
  }
}
