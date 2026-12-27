import type { HeroState } from '../entities.ts';
import type { ForestThreatOut } from '../forest/bot-forest.ts';
import type { MoonthiefBoss } from '../forest/moonthief.ts';
import type { Game } from '../sim.ts';
import { getHuntRule } from './hunt-rule.ts';
import { HUNT } from './tuning.ts';

/** The bite of a hunting shadow that will reach this hero soonest, and the way out of it. */
export function huntThreat(game: Game, hero: HeroState, out: ForestThreatOut): boolean {
  const rule = getHuntRule(game);
  if (!rule) return false;
  out.time = Infinity;
  for (const h of rule.hunters) {
    if (h.state !== 'rear') continue;
    const dx = hero.x - h.biteX;
    const dz = hero.z - h.biteZ;
    const d = Math.hypot(dx, dz);
    const left = Math.max(0, HUNT.rearTime - h.t);
    if (d > HUNT.biteRadius + hero.radius || left >= out.time) continue;
    out.time = left;
    out.sub = h.id;
    out.dirX = d > 0.15 ? dx / d : Math.cos(h.dir);
    out.dirZ = d > 0.15 ? dz / d : -Math.sin(h.dir);
  }
  return out.time < Infinity;
}

/** Three Moonthieves at once: a player needs a moment to see which one has the moon. */
export function looksForMoon(game: Game): boolean {
  const boss = game.boss as MoonthiefBoss | null;
  return boss?.trick?.state === 'stand' && boss.trick.t < 1.1;
}
