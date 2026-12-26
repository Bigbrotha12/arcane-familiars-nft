import { describe, expect, it } from 'vitest';
import type { PlayableId } from '../../core/contracts.ts';
import { damageHero, triggerReaction } from '../combat.ts';
import { createHeroStates } from '../heroes.ts';
import { HEROES, TUNING } from '../tuning.ts';
import { makeGame, spawnDummyAt, type TestHarness } from './helpers.ts';

/** A game whose heroes keep their own defense and arcane. */
function withStats(team: readonly PlayableId[]): TestHarness {
  const h = makeGame(7, 0, team);
  createHeroStates(team).forEach((own, i) => {
    h.game.heroes[i]!.takenMul = own.takenMul;
    h.game.heroes[i]!.comboMul = own.comboMul;
  });
  return h;
}

function steamDamage(team: readonly PlayableId[], castId: (h: TestHarness) => number): number {
  const h = withStats(team);
  const e = spawnDummyAt(h, 'honeyguard', 3, 0);
  e.hp = e.maxHp = 10000;
  e.armorFactor = 1;
  triggerReaction(h.game, e, 'steam', null, null, castId(h));
  return 10000 - e.hp;
}

describe('defense and arcane', () => {
  it('every familiar has sensible stats', () => {
    for (const def of Object.values(HEROES)) {
      expect(def.defense, def.id).toBeGreaterThan(0);
      expect(def.defense, def.id).toBeLessThanOrEqual(20);
      expect(def.arcane, def.id).toBeGreaterThanOrEqual(85);
      expect(def.arcane, def.id).toBeLessThanOrEqual(115);
    }
  });

  it('defense takes its percentage off a hit', () => {
    const { game } = withStats(['glyphstone', 'cometPup', 'rippleDrake']);
    const hero = game.activeHero();
    const before = hero.hp;
    damageHero(game, hero, 50, 'test');
    expect(before - hero.hp).toBeCloseTo(50 * (1 - HEROES.glyphstone.defense / 100), 6);
  });

  it('arcane decides how hard the combos of a familiar land', () => {
    const team: PlayableId[] = ['lunadust', 'briarfang', 'rippleDrake'];
    const by = (index: number) => steamDamage(team, ({ game }) => game.newCast(game.heroes[index]!, 'attack'));
    expect(by(0)).toBeCloseTo((TUNING.react.steam.damage * HEROES.lunadust.arcane) / 100, 6);
    expect(by(1)).toBeCloseTo((TUNING.react.steam.damage * HEROES.briarfang.arcane) / 100, 6);
  });

  it('a combo nobody cast has its plain strength', () => {
    expect(steamDamage(['lunadust', 'briarfang', 'rippleDrake'], () => 0)).toBeCloseTo(TUNING.react.steam.damage, 6);
  });
});
