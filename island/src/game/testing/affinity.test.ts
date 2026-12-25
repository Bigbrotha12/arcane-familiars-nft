import { describe, expect, it } from 'vitest';
import { AFFINITY_FACTOR, STAGE_AFFINITY, affinityOf } from '../../core/affinity.ts';
import type { StageId } from '../../core/contracts.ts';
import { damageEnemy } from '../combat.ts';
import type { EnemyState } from '../entities.ts';
import { Game } from '../sim.ts';
import { stageById } from '../stages/index.ts';
import { HERO_ORDER } from '../tuning.ts';
import { createStubAudio, createStubStage, createStubVfx, createStubWorld } from './stubs.ts';

function setup(stage: StageId): { game: Game; vfx: ReturnType<typeof createStubVfx>; enemy: EnemyState } {
  const def = stageById(stage);
  const vfx = createStubVfx();
  const world = createStubWorld({ layout: def.layout });
  const game = new Game({ world, vfx, audio: createStubAudio(), stage: createStubStage() }, 7, HERO_ORDER, def);
  game.placeAtIslet(1);
  const hero = game.activeHero();
  const enemy = game.spawnEnemy('fernhop', hero.x + 1, hero.z);
  enemy.graceT = 0;
  enemy.waverUsed = true;
  enemy.hp = enemy.maxHp = 1000;
  return { game, vfx, enemy };
}

describe('elements and places', () => {
  it('leaves the meadow neutral', () => {
    expect(STAGE_AFFINITY.meadow).toBeNull();
    const { game, vfx, enemy } = setup('meadow');
    expect(damageEnemy(game, enemy, 20, 'fire', 'melee', { heroHit: true })).toBe(20);
    expect(vfx.stats.lastNumber).toBe('20');
    expect(game.affinitySeen).toBe(false);
  });

  it.each(['caves', 'ember', 'frost'] as const)('%s has one element that bites and one that does not', (stage) => {
    const rule = STAGE_AFFINITY[stage]!;
    expect(rule.strong).not.toBe(rule.soft);
    const a = setup(stage);
    expect(damageEnemy(a.game, a.enemy, 20, rule.strong, 'melee', { heroHit: true })).toBeCloseTo(
      20 * AFFINITY_FACTOR.strong
    );
    expect(a.vfx.stats.lastNumber).toBe('25^');
    expect(a.vfx.stats.lastNumberStyle).toBe('strong');
    expect(a.game.affinitySeen).toBe(true);
    const b = setup(stage);
    expect(damageEnemy(b.game, b.enemy, 20, rule.soft, 'melee', { heroHit: true })).toBeCloseTo(
      20 * AFFINITY_FACTOR.soft
    );
    expect(b.vfx.stats.lastNumber).toBe('15_');
    expect(b.vfx.stats.lastNumberStyle).toBe('soft');
  });

  it('never touches combos and other hits without an element', () => {
    const { game, vfx, enemy } = setup('ember');
    expect(damageEnemy(game, enemy, 20, null, 'reaction', { reaction: true })).toBe(20);
    expect(damageEnemy(game, enemy, 20, null, 'assist')).toBe(20);
    expect(vfx.stats.lastNumber).toBe('20');
    expect(affinityOf('ember', null)).toBeNull();
    expect(affinityOf('ember', 'wind')).toBeNull();
  });
});
