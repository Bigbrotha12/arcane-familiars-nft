import { dropCharge, leaveAttack, strikeLanded } from './attack-chain.ts';
import { RELEASES } from './charged-attacks.ts';
import { SECOND_RELEASES } from './second-attacks.ts';
import { SECOND_CHARGED } from './second-charged.ts';
import { sfx } from './combat.ts';
import type { HeroState, InputFrame } from './entities.ts';
import { setAnim } from './entities.ts';
import type { Game } from './sim.ts';
import { TUNING } from './tuning.ts';
import type { ChargedAttack } from './tuning.ts';
import { yawFromDir } from './util.ts';

const C = TUNING.charge;

export function chargeMayStart(game: Game, hero: HeroState, frame: InputFrame): boolean {
  if (!frame.attackHeld || hero.hurtTimer > 0 || hero.restT > 0) return false;
  const recovering = hero.attacking && hero.attackPhase === 'recovery';
  // With "hold to repeat" the charge is the fourth beat, after a last hit that struck.
  if (frame.hold === 'repeat') return recovering && hero.attackHeavy && strikeLanded(hero);
  return game.attackHoldT >= C.tap && game.buffers.attack <= 0 && (!hero.attacking || recovering);
}

export function startCharge(game: Game, hero: HeroState): void {
  const def = hero.chargedAttack;
  leaveAttack(hero);
  hero.charging = true;
  hero.charged = false;
  hero.chargeT = 0;
  hero.chargeMoteT = 0;
  hero.chargeHits = 0;
  setAnim(hero.anim, 'windup', def.time);
  // The sound is as long as the shortest charge; a slower one rises lower and longer.
  sfx(game, 'chargeUp', hero.x, hero.z, 0.8, C.hum / def.time);
  game.chargeHum = true;
}

/** A hit, a dodge, a swap or an ability may drop the charge anywhere; its sound ends here. */
export function hushCharge(game: Game, active: HeroState): void {
  if (!game.chargeHum || (active.charging && !active.charged)) return;
  game.chargeHum = false;
  if (!active.charged) game.audio.stop('chargeUp');
}

/** Returns true when the attack is let go now. */
export function updateCharge(
  game: Game,
  hero: HeroState,
  def: ChargedAttack,
  dt: number,
  letGo: boolean,
  automatic: boolean
): boolean {
  hero.chargeT += dt;
  const y = game.world.heightAt(hero.x, hero.z);
  const color = game.elementColor(hero.element);
  if (!hero.charged && hero.chargeT >= def.time) {
    hero.charged = true;
    hero.chargeMoteT = 0;
    sfx(game, 'chargeReady', hero.x, hero.z, 0.9);
    game.vfx.burst('chargeReady', { x: hero.x, y: y + 0.8, z: hero.z } as never, { color });
  }
  if (letGo || (automatic && hero.charged)) {
    if (hero.chargeT >= def.time - C.mercy) return true;
    dropCharge(hero);
    return false;
  }
  hero.chargeMoteT -= dt;
  if (hero.chargeMoteT <= 0) {
    hero.chargeMoteT = hero.charged ? C.pulseEvery : C.moteEvery;
    if (hero.charged) {
      hero.flashSeq++;
      hero.flashColor = 0xffffff;
      hero.flashDur = C.pulseEvery * 0.6;
    }
    game.vfx.burst('chargeMotes', { x: hero.x, y: y + 0.6, z: hero.z } as never, { color });
  }
  return false;
}

/** `ahead` is how far off the cursor points; without one a leap with no target goes a set distance. */
export function releaseCharge(
  game: Game,
  hero: HeroState,
  def: ChargedAttack,
  dirX: number,
  dirZ: number,
  target: { x: number; z: number; radius: number } | null,
  ahead: number = C.leapAhead
): void {
  dropCharge(hero);
  hero.attackCastId = game.newCast(hero, 'attack');
  hero.attackHeavy = true;
  hero.attackStep = 0;
  hero.attackDirX = dirX;
  hero.attackDirZ = dirZ;
  hero.yaw = yawFromDir(dirX, dirZ);
  hero.restT = C.rest;
  game.events.push({ type: 'charged', heroId: hero.id });
  (def === SECOND_CHARGED[hero.id] ? SECOND_RELEASES : RELEASES)[hero.id](game, hero, def, target, ahead);
}
