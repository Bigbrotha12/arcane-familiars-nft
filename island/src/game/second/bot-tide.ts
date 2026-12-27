import { SECOND_TITAN } from './tuning.ts';
import type { HeroState } from '../entities.ts';
import type { Game } from '../sim.ts';
import { getTideRule } from './tide-rule.ts';

let outX = 0;
let outZ = 0;

/** While lava is coming or up, the bot goes to dry ground and stays on it. */
export function tideSteer(game: Game, hero: HeroState, moveX: number, moveZ: number): boolean {
  const rule = getTideRule(game);
  if (!rule) return false;
  const { state, t, dur } = rule.tide;
  if (state === 'low' || state === 'ebb') return false;
  const refuge = rule.refugeNear(hero.x, hero.z);
  if (!refuge) return false;
  const dx = refuge.x - hero.x;
  const dz = refuge.z - hero.z;
  const d = Math.hypot(dx, dz);
  // There is time for a few more blows before it has to run.
  if (state === 'warn' && dur - t > d / hero.speed + 0.5) return false;
  const ahead = Math.hypot(hero.x + moveX * 0.5 - refuge.x, hero.z + moveZ * 0.5 - refuge.z);
  if (d < refuge.r - 0.5 && ahead < refuge.r - 0.4) return false;
  if (d < 0.3) {
    outX = 0;
    outZ = 0;
  } else {
    outX = dx / d;
    outZ = dz / d;
  }
  return true;
}

export const tideX = (): number => outX;
export const tideZ = (): number => outZ;

/** The nearest pool to cool while the Titan calls the lava, or -1. */
export function tideCallPool(game: Game, hero: HeroState): number {
  const rule = getTideRule(game);
  const b = game.boss;
  if (!rule || !b || b.state !== 'telegraph' || b.attackKind !== 'tideCall') return -1;
  // Too late to get there and cast.
  if (b.attackT > SECOND_TITAN.call.telegraph - 0.5) return -1;
  let best = -1;
  let bestD = Infinity;
  rule.pools.forEach((p, i) => {
    if (p.islet !== game.islet || p.state !== 'lava') return;
    const d = Math.hypot(p.x - hero.x, p.z - hero.z);
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  });
  return best;
}
