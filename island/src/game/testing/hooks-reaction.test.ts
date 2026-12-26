import { describe, expect, it } from 'vitest';
import type { Element } from '../../core/contracts.ts';
import type { EnemyState } from '../entities.ts';
import { createInputFrame } from '../entities.ts';
import type { Game } from '../sim.ts';
import { Game as GameClass } from '../sim.ts';
import type { StageDef, StageRule } from '../stages/types.ts';
import { MEADOW } from '../stages/meadow.ts';
import { damageEnemy, triggerSteamAt } from '../combat.ts';
import { createStubAudio, createStubStage, createStubVfx, createStubWorld } from './stubs.ts';

class ReactionRule implements StageRule {
  events: string[] = [];
  targets: EnemyState[] = [];
  endStates: string[] = [];
  reset(): void {}
  update(): void {}
  infos: unknown[] = [];
  onReaction(
    _game: Game,
    _x: number,
    _z: number,
    _element: string,
    target: EnemyState | null,
    info?: { readonly prev: Element | null; readonly castId: number }
  ): void {
    this.events.push('reaction');
    this.infos.push(info);
    if (target) this.targets.push(target);
  }
  onEnemyHit(_game: Game, _e: EnemyState): void {
    this.events.push('hit');
  }
  onReactionEnd(_game: Game, target: EnemyState): void {
    this.events.push('end');
    this.endStates.push(target.state);
  }
}

function setup(rule: ReactionRule) {
  const world = createStubWorld();
  const vfx = createStubVfx();
  const audio = createStubAudio();
  const stage = createStubStage();
  const def: StageDef = { ...MEADOW, createRule: () => rule };
  const game = new GameClass({ world, vfx, audio, stage }, 81, undefined, def);
  game.placeAtIslet(0);
  game.frame = createInputFrame();
  const e = game.spawnEnemy('fernhop', 5, 0);
  e.graceT = 0;
  e.state = 'stunned';
  e.stunT = 999;
  e.hp = 500;
  e.maxHp = 500;
  return { game, e };
}

describe('reaction hooks', () => {
  it('tells which cast set it off and which mark it met; an ally or the ground is castId 0', () => {
    const rule = new ReactionRule();
    const { game, e } = setup(rule);
    damageEnemy(game, e, 10, 'fire', 'test', { heroHit: true, castId: 11 });
    damageEnemy(game, e, 10, 'light', 'test', { heroHit: true, castId: 12 });
    expect(rule.infos).toEqual([{ prev: 'fire', castId: 12 }]);
    damageEnemy(game, e, 10, 'water', 'test', { heroHit: true });
    expect(rule.infos.at(-1)).toEqual({ prev: 'light', castId: 0 });
    const before = rule.infos.length;
    triggerSteamAt(game, e.x, e.z, 3);
    expect(rule.infos).toHaveLength(before);
  });

  it('passes the target to onReaction and calls onReactionEnd after the reaction damage', () => {
    const rule = new ReactionRule();
    const { game, e } = setup(rule);
    damageEnemy(game, e, 10, 'fire', 'test', { heroHit: true, castId: 1 });
    rule.events.length = 0;
    damageEnemy(game, e, 10, 'light', 'test', { heroHit: true, castId: 2 });
    expect(rule.targets).toContain(e);
    expect(rule.events[0]).toBe('reaction');
    const endIdx = rule.events.indexOf('end');
    const lastReactionHit = rule.events.lastIndexOf('hit', endIdx - 1);
    expect(endIdx).toBeGreaterThan(lastReactionHit);
    expect(rule.events.filter((v) => v === 'end')).toHaveLength(1);
    expect(rule.events.at(-1)).toBe('hit');
  });

  it('still ends the reaction when its damage kills the target', () => {
    const rule = new ReactionRule();
    const { game, e } = setup(rule);
    damageEnemy(game, e, 1, 'fire', 'test', { heroHit: true });
    e.hp = 5;
    damageEnemy(game, e, 1, 'light', 'test', { heroHit: true, castId: 3 });
    expect(e.state).toBe('dead');
    expect(rule.events.at(-1)).toBe('end');
    expect(rule.endStates.at(-1)).toBe('dead');
  });

  it('calls onReactionEnd for steam that lands on the world', () => {
    const rule = new ReactionRule();
    const { game, e } = setup(rule);
    triggerSteamAt(game, e.x, e.z, 2);
    expect(rule.events).toContain('end');
    expect(rule.endStates).toHaveLength(1);
    expect(rule.endStates[0]).toBe('stunned');
  });
});
