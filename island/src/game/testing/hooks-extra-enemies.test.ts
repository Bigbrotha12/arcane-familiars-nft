import { describe, expect, it } from 'vitest';
import type { Game } from '../sim.ts';
import { Game as GameClass } from '../sim.ts';
import type { StageDef, StageRule } from '../stages/types.ts';
import type { ArenaDef } from '../tuning.ts';
import { MEADOW } from '../stages/meadow.ts';
import { FIXED_DT } from '../tuning.ts';
import { createStubAudio, createStubStage, createStubVfx, createStubWorld } from './stubs.ts';

class ExtraRule implements StageRule {
  extra = 2;
  calls: number[] = [];
  reset(): void {}
  update(): void {}
  extraEnemies(_game: Game, islet: number): number {
    this.calls.push(islet);
    return islet === 1 ? this.extra : 0;
  }
}

const ARENAS: Record<1 | 2 | 3, ArenaDef> = {
  1: {
    label: 'Test Last Wave',
    waves: [
      {
        formation: 'arc',
        entries: [
          { wild: 'fernhop', count: 2, gap: 0.5, delay: 0.5 },
          { wild: 'fernhop', count: 1, gap: 0.5, delay: 1.0, elite: true },
        ],
      },
    ],
  },
  2: {
    label: 'Empty 2',
    waves: [{ formation: 'arc', entries: [{ wild: 'fernhop', count: 1, gap: 0.5, delay: 0.5 }] }],
  },
  3: {
    label: 'Empty 3',
    waves: [{ formation: 'arc', entries: [{ wild: 'fernhop', count: 1, gap: 0.5, delay: 0.5 }] }],
  },
};

function setup(rule: ExtraRule | null) {
  const world = createStubWorld();
  const vfx = createStubVfx();
  const audio = createStubAudio();
  const stage = createStubStage();
  const def: StageDef = {
    ...MEADOW,
    arenas: ARENAS,
    createRule: rule ? () => rule : null,
  };
  const game = new GameClass({ world, vfx, audio, stage }, 33, undefined, def);
  game.placeAtIslet(1);
  game.prepareIsletCombat(1);
  return { game, world };
}

describe('extraEnemies hook', () => {
  it('reads the count once for the arena, adds it to the last wave, and adds nothing without the hook', () => {
    const rule = new ExtraRule();
    const { game } = setup(rule);
    game.director.startArena(game, 1);
    expect(rule.calls).toEqual([1]);
    expect(game.director.queue).toHaveLength(5);
    const elite = game.director.queue.find((q) => q.elite)!;
    const beforeElite = game.director.queue.filter((q) => q.t < elite.t);
    expect(beforeElite.length).toBeGreaterThanOrEqual(2);
    expect(beforeElite.every((q) => !q.elite)).toBe(true);
    rule.extra = 0;
    for (let i = 0; i < 240; i++) game.stepFixed(FIXED_DT);
    expect(game.stats.spawned).toBe(5);

    const plain = setup(null);
    plain.game.director.startArena(plain.game, 1);
    expect(plain.game.director.queue).toHaveLength(3);
  });
});
