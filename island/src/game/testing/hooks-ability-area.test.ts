import { describe, expect, it } from 'vitest';
import type { Element, PlayableId } from '../../core/contracts.ts';
import type { Game } from '../sim.ts';
import type { HitInfo, StageRule } from '../stages/types.ts';
import { stageById } from '../stages/index.ts';
import { FIXED_DT, PLAYABLE_ORDER, PLAYABLES } from '../tuning.ts';
import { spawnDummyAt, step } from './helpers.ts';
import { makeRuleGame } from './hook-game.ts';

interface Area {
  x: number;
  z: number;
  radius: number;
  element: Element;
}

class Recorder implements StageRule {
  areas: Area[] = [];
  strikes: { castId: number; ability: boolean }[] = [];
  reset(): void {}
  update(): void {}
  onAbility(_game: Game, x: number, z: number, radius: number, element: Element): void {
    this.areas.push({ x, z, radius, element });
  }
  onStrike(_game: Game, _x: number, _z: number, _radius: number, _damage: number, hit: HitInfo): boolean {
    this.strikes.push({ castId: hit.castId, ability: hit.ability });
    return false;
  }
}

const CASTS = PLAYABLE_ORDER.flatMap((id) => [
  { id, key: 'qPressed' as const, ability: PLAYABLES[id].qId },
  { id, key: 'ePressed' as const, ability: PLAYABLES[id].eId },
]);

function cast(id: PlayableId, key: 'qPressed' | 'ePressed', stage: 'meadow' | 'ember' = 'meadow') {
  const rule = new Recorder();
  const h = makeRuleGame(rule, [id], stageById(stage));
  h.frame.cursorX = 0;
  h.frame.cursorZ = 3;
  h.frame[key] = true;
  h.game.stepFixed(FIXED_DT);
  h.frame[key] = false;
  step(h.game, 4);
  return { rule, hero: h.game.activeHero(), h };
}

describe('the area of an ability', () => {
  it.each(CASTS)('$ability of $id reports it, in its own element, even with nobody near', ({ id, key }) => {
    const { rule, hero } = cast(id, key);
    expect(rule.areas.length).toBeGreaterThan(0);
    for (const a of rule.areas) {
      expect(a.element).toBe(hero.element);
      expect(a.radius).toBeGreaterThan(0.3);
      expect(Number.isFinite(a.x + a.z)).toBe(true);
    }
  });

  it('leaves the lava of Ember Hollow alone where it always did', () => {
    expect(cast('mammoss', 'ePressed', 'ember').rule.areas).toEqual([]);
    expect(cast('duskpaw', 'ePressed', 'ember').rule.areas).toEqual([]);
    expect(cast('mammoss', 'qPressed', 'ember').rule.areas.length).toBeGreaterThan(0);
  });
});

describe('the reach of an attack', () => {
  it.each(PLAYABLE_ORDER)('%s reports every swing or shot under one castId', (id) => {
    const rule = new Recorder();
    const h = makeRuleGame(rule, [id]);
    h.frame.attackHeld = true;
    h.game.stepFixed(FIXED_DT);
    h.frame.attackHeld = false;
    const { attackCastId } = h.game.activeHero();
    step(h.game, 1);
    expect(rule.strikes.length).toBeGreaterThan(0);
    for (const s of rule.strikes) expect(s).toEqual({ castId: attackCastId, ability: false });
  });
});

describe('the blade that comes back', () => {
  it('hits on its way out and again on its way back, then is gone', () => {
    const h = makeRuleGame(null, ['foldwing']);
    const foe = spawnDummyAt(h, 'fernhop', 0, 4);
    foe.hp = foe.maxHp = 9999;
    const bolt = PLAYABLES.foldwing.bolt!;
    h.frame.attackHeld = true;
    h.game.stepFixed(FIXED_DT);
    h.frame.attackHeld = false;
    const losses: number[] = [];
    let before = foe.hp;
    let farthest = 0;
    for (let t = 0; t < 2; t += FIXED_DT) {
      h.game.stepFixed(FIXED_DT);
      for (const p of h.game.projectiles) farthest = Math.max(farthest, p.z);
      if (foe.hp < before) losses.push(before - foe.hp);
      before = foe.hp;
    }
    expect(losses).toHaveLength(2);
    expect(losses[0]).toBeCloseTo(losses[1]!);
    expect(losses[0]).toBeCloseTo(bolt.damage);
    expect(farthest).toBeGreaterThan(bolt.range - 0.5);
    expect(farthest).toBeLessThan(bolt.range + 1.2);
    expect(h.game.projectiles).toHaveLength(0);
    expect(h.vfx.stats.destroyedProjectiles).toBe(h.vfx.stats.projectiles);
  });

  it('is lost when its familiar leaves the fight', () => {
    const h = makeRuleGame(null, ['foldwing']);
    h.frame.attackHeld = true;
    step(h.game, 0.3);
    h.frame.attackHeld = false;
    step(h.game, 0.1);
    for (const p of h.game.projectiles) p.t = p.maxT;
    h.game.activeHero().down = true;
    h.game.updateProjectiles(FIXED_DT);
    expect(h.game.projectiles).toHaveLength(0);
  });
});
