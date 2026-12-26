import type { HeroState } from './entities.ts';
import { PLAYABLES, TUNING } from './tuning.ts';

type Chain = Pick<
  HeroState,
  'id' | 'attackStep' | 'attacking' | 'attackPhase' | 'attackCastId' | 'landedCast' | 'chainCast' | 'chainAimed'
>;

/** Whether the strike under way has earned the next one of the chain. */
export function strikeLanded(hero: Chain): boolean {
  if (hero.attackCastId <= 0) return false;
  if (PLAYABLES[hero.id].melee) return hero.landedCast === hero.attackCastId;
  // Shots need time to arrive: the first one only has to be aimed at something, the finisher needs a hit.
  return hero.landedCast >= hero.chainCast || (hero.attackStep === 0 && hero.chainAimed);
}

/** The step a new attack would start with. A miss, like the finisher, starts the chain over. */
export function nextAttackStep(hero: Chain): number {
  const steps = PLAYABLES[hero.id].combo.length;
  const step = hero.attackStep % steps;
  if (!hero.attacking || hero.attackPhase === 'windup') return step;
  return strikeLanded(hero) ? (step + 1) % steps : 0;
}

/** Drops a charge under way, if any. */
export function dropCharge(hero: HeroState): void {
  if (!hero.charging) return;
  hero.charging = false;
  hero.charged = false;
  hero.chargeT = 0;
  if (hero.anim.name === 'windup') {
    hero.anim.name = null;
    hero.anim.seq++;
  }
}

/** Counts a hit against the charge under way. True while the familiar holds on to it, longer behind a guard. */
export function keepsCharge(hero: HeroState, guarded: boolean): boolean {
  if (!hero.charging) return false;
  hero.chargeHits++;
  const grit = PLAYABLES[hero.id].charged?.grit ?? 0;
  if (hero.chargeHits <= grit + (guarded ? TUNING.charge.guardGrit : 0)) return true;
  dropCharge(hero);
  return false;
}

/** Ends the attack or charge under way, if any, and keeps the place in the chain for a moment. */
export function leaveAttack(hero: HeroState): void {
  dropCharge(hero);
  if (!hero.attacking) return;
  hero.attackStep = nextAttackStep(hero);
  hero.attacking = false;
  hero.dashLeft = 0;
  hero.chainT = TUNING.attackChainWindow;
}
