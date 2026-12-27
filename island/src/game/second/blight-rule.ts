import { Vector3 } from 'three';
import type { Element } from '../../core/contracts.ts';
import { sfx } from '../combat.ts';
import { absorbHeroDamage } from '../caves/kits.ts';
import type { EnemyState, HeroState } from '../entities.ts';
import type { Game } from '../sim.ts';
import type { StageRule } from '../stages/types.ts';
import { BlightField } from './blight-field.ts';
import { BLIGHT } from './tuning.ts';

/** Ground counts as blighted from here on. */
const BLIGHTED = 0.5;
/** Square metres a combo has to clear to be seen and heard doing it. */
const SEEN_BURN = 2;

export const BLIGHT_HINTS = [
  'Blight creeps in from the edges. Stay on the green',
  'Set off a combo: it burns the blight away',
  'Foes in the blight are tougher. Lure them out or burn it',
] as const;

/** The second Meadow: the blight comes in from the rim, and combos burn it back. */
export class BlightRule implements StageRule {
  /** Null while nobody is fighting. */
  field: BlightField | null = null;
  /** How long the active hero has been standing in it. */
  exposure = 0;
  burns = 0;
  private delay = 0;
  private tickT = 0;
  private bossStunned = false;
  private readonly steps = BLIGHT_HINTS.map((text) => ({ text, done: false }));

  reset(game: Game): void {
    this.clear(game);
    this.burns = 0;
    for (const step of this.steps) step.done = false;
  }

  hintSteps(): readonly { text: string; done: boolean }[] {
    return this.steps;
  }

  update(game: Game, dt: number): void {
    const { state } = game.director;
    if (state !== 'combat' && state !== 'boss') return;
    if (!this.field) {
      const at = game.isletCenter(game.islet);
      this.field = new BlightField(at.x, at.z, at.radius, (game.seed ^ (0x5eed * (game.islet + 1))) >>> 0);
      this.delay = BLIGHT.startDelay;
    }
    if (this.delay > 0) {
      this.delay -= dt;
      return;
    }
    const boss = state === 'boss' ? game.boss : null;
    const n = boss ? boss.phase - 1 : game.islet - 1;
    const side = boss ? 'boss' : 'arenas';
    if (this.field.update(dt, BLIGHT.creep[side][n]!, BLIGHT.hold[side][n]!)) game.world.setBlight?.(this.field);

    if (boss) {
      const stunned = boss.state === 'stunned' && boss.stunnedFromWall;
      if (stunned && !this.bossStunned) this.burn(game, boss.x, boss.z, BLIGHT.wallBurnRadius);
      this.bossStunned = stunned;
    }
    this.touchHero(game, dt);
  }

  private touchHero(game: Game, dt: number): void {
    const hero = game.activeHero();
    if (hero.down || !this.blighted(hero.x, hero.z)) {
      this.exposure = Math.max(0, this.exposure - dt * 2);
      this.tickT = 0;
      return;
    }
    if (hero.dodgeActive) return;
    this.exposure = Math.min(BLIGHT.grace + 1, this.exposure + dt);
    if (this.exposure < BLIGHT.grace) return;
    this.steps[0]!.done = true;
    this.tickT -= dt;
    if (this.tickT > 0) return;
    this.tickT = BLIGHT.tickEvery;
    this.hurt(game, hero);
  }

  /** Not a blow: it neither staggers nor breaks a charge, and gives no moment of safety. */
  private hurt(game: Game, hero: HeroState): void {
    if (game.god || game.noHeroDown) return;
    const amount = BLIGHT.tickDamage * hero.takenMul;
    const taken = Math.min(
      amount - absorbHeroDamage(game, hero, amount),
      Math.max(0, hero.hp - hero.maxHp * BLIGHT.floor)
    );
    if (taken <= 0) return;
    hero.hp -= taken;
    game.stats.damageTakenBySource.blight = (game.stats.damageTakenBySource.blight ?? 0) + taken;
    game.vignette = Math.max(game.vignette, 0.35);
    game.addFxRing(hero.x, hero.z, 0xb983ff, 0.4, 1.1, 0.35);
    sfx(game, 'hurt', hero.x, hero.z, 0.35, 0.8);
  }

  blighted(x: number, z: number): boolean {
    return this.field !== null && this.field.at(x, z) >= BLIGHTED;
  }

  damageFactor(_game: Game, x: number, z: number): number {
    return this.blighted(x, z) ? BLIGHT.foeFactor : 1;
  }

  onReaction(game: Game, x: number, z: number, _element: Element, target: EnemyState | null): void {
    // Two foes hit by one swing set off two combos in nearly the same place; each burns its own hole.
    this.burn(game, x, z, BLIGHT.burnRadius + (target?.isBoss ? 1 : 0));
  }

  burn(game: Game, x: number, z: number, radius: number): void {
    if (!this.field) return;
    const cleared = this.field.burn(x, z, radius);
    if (cleared < SEEN_BURN) return;
    this.burns++;
    this.steps[1]!.done = true;
    if (this.burns >= 4) this.steps[2]!.done = true;
    game.vfx.burst('blightBurn', new Vector3(x, game.world.heightAt(x, z) + 0.3, z), { radius });
    sfx(game, 'blightBurn', x, z, 0.7);
  }

  plant(x: number, z: number, radius: number, seconds: number): void {
    this.field?.plant(x, z, radius, seconds);
  }

  onArenaCleared(game: Game): void {
    this.clear(game);
  }

  onBossFreed(game: Game): void {
    this.clear(game);
  }

  private clear(game: Game): void {
    this.field = null;
    this.exposure = 0;
    this.tickT = 0;
    this.bossStunned = false;
    game.world.setBlight?.(null);
  }
}

export function getBlightRule(game: Game): BlightRule | null {
  return game.rule instanceof BlightRule ? game.rule : null;
}
