import { describe, expect, it } from 'vitest';
import type { EnemyState, HeroState } from '../entities.ts';
import type { Game } from '../sim.ts';
import type { CastKind, HitInfo, StageRule } from '../stages/types.ts';
import { FIXED_DT } from '../tuning.ts';
import { spawnDummyAt, step } from './helpers.ts';
import { makeRuleGame } from './hook-game.ts';

class CastRule implements StageRule {
  casts: { hero: string; castId: number; kind: CastKind }[] = [];
  hits: { castId: number; ability: boolean }[] = [];
  reset(): void {}
  update(): void {}
  onHeroCast(_game: Game, hero: HeroState, castId: number, kind: CastKind): void {
    this.casts.push({ hero: hero.id, castId, kind });
  }
  onEnemyHit(_game: Game, _e: EnemyState, hit: HitInfo): void {
    if (hit.heroHit) this.hits.push({ castId: hit.castId, ability: hit.ability });
  }
}

describe('onHeroCast hook', () => {
  it('announces attacks, abilities and swap-ins before their hits, which carry the same castId', () => {
    const rule = new CastRule();
    const h = makeRuleGame(rule);
    const e = spawnDummyAt(h, 'honeyguard', 0, 1.7);
    e.hp = e.maxHp = 9999;
    h.frame.attackHeld = true;
    step(h.game, 0.5);
    h.frame.attackHeld = false;
    step(h.game, 1);
    expect(rule.casts[0]).toMatchObject({ hero: h.game.activeHero().id, kind: 'attack' });
    expect(rule.hits[0]?.castId).toBe(rule.casts[0]!.castId);

    const beforeQ = rule.casts.length;
    h.frame.qPressed = true;
    h.game.stepFixed(FIXED_DT);
    h.frame.qPressed = false;
    expect(rule.casts.slice(beforeQ).map((c) => c.kind)).toEqual(['ability']);
    expect(h.game.activeHero().castId).toBe(rule.casts[beforeQ]!.castId);
    step(h.game, 1.5);

    const beforeSwap = rule.casts.length;
    const leaving = h.game.activeHero().id;
    e.x = h.game.activeHero().x;
    e.z = h.game.activeHero().z + 1;
    h.frame.pickHero = 1;
    h.game.stepFixed(FIXED_DT);
    h.frame.pickHero = -1;
    const swap = rule.casts[beforeSwap]!;
    expect(swap.kind).toBe('swap');
    expect(swap.hero).toBe(h.game.activeHero().id);
    expect(swap.hero).not.toBe(leaving);
    expect(rule.hits.at(-1)?.castId).toBe(swap.castId);
    const ids = rule.casts.map((c) => c.castId);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toEqual([...ids].sort((a, b) => a - b));
  });
});
