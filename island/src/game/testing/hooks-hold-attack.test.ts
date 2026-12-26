import { describe, expect, it } from 'vitest';
import type { HeroState } from '../entities.ts';
import type { Game } from '../sim.ts';
import type { CastKind, StageRule } from '../stages/types.ts';
import { FIXED_DT } from '../tuning.ts';
import { step } from './helpers.ts';
import { makeRuleGame } from './hook-game.ts';

class HoldRule implements StageRule {
  hold = true;
  attacks = 0;
  reset(): void {}
  update(): void {}
  holdAttack(): boolean {
    return this.hold;
  }
  onHeroCast(_game: Game, _hero: HeroState, _castId: number, kind: CastKind): void {
    if (kind === 'attack') this.attacks++;
  }
}

describe('holdAttack hook', () => {
  it('lets a held button wait, and starts again when the rule lets go', () => {
    const rule = new HoldRule();
    const h = makeRuleGame(rule);
    h.frame.attackHeld = true;
    step(h.game, 1);
    expect(rule.attacks).toBe(0);
    rule.hold = false;
    h.game.stepFixed(FIXED_DT);
    expect(rule.attacks).toBe(1);
  });

  it('always obeys a fresh press, once', () => {
    const rule = new HoldRule();
    const h = makeRuleGame(rule);
    h.frame.attackHeld = true;
    h.frame.attackPressed = true;
    h.game.stepFixed(FIXED_DT);
    h.frame.attackPressed = false;
    expect(rule.attacks).toBe(1);
    step(h.game, 1.5);
    expect(rule.attacks).toBe(1);
  });
});
