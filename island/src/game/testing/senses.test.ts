import { describe, expect, it } from 'vitest';
import type { StageId, WildId } from '../../core/contracts.ts';
import { STAGE_WILD_ORDERS } from '../../ui/data.ts';
import { registerCaveFamiliars } from '../caves/enemies.ts';
import { targetPos } from '../enemies.ts';
import type { EnemyState } from '../entities.ts';
import {
  FOUND_DELAY_MAX,
  FOUND_DELAY_MIN,
  LAST_STRIKE_TIME,
  findHero,
  heroLost,
  heroSeenAt,
  isSearching,
  loseHero,
} from '../senses.ts';
import { stageOrder } from '../stages/index.ts';
import { FIXED_DT, HERO_ORDER } from '../tuning.ts';
import { dist } from '../util.ts';
import type { TestHarness } from './helpers.ts';
import { spawnDummyAt, step } from './helpers.ts';
import { makeRuleGame } from './hook-game.ts';

registerCaveFamiliars();

const WILDS_BY_STAGE = stageOrder().flatMap((def) =>
  STAGE_WILD_ORDERS[def.id].map((wild): [StageId, WildId] => [def.id, wild])
);

function gameOf(id: StageId): TestHarness {
  return makeRuleGame(
    null,
    HERO_ORDER,
    stageOrder().find((s) => s.id === id)!
  );
}

/** An awake enemy that has just spent its attack. */
function awake(h: TestHarness, wild: WildId, x: number, z: number): EnemyState {
  const e = spawnDummyAt(h, wild, x, z);
  e.state = 'circle';
  e.stunT = 0;
  e.attackCd = 0;
  return e;
}

/** Keeps the hero alive and out of reach while the enemies search. */
function hideAt(h: TestHarness, x: number, z: number): void {
  const hero = h.game.activeHero();
  hero.x = x;
  hero.z = z;
  hero.vx = 0;
  hero.vz = 0;
}

describe('the lost hero', () => {
  it('is seen where they stand until something hides them', () => {
    const { game } = makeRuleGame(null);
    expect(heroLost(game)).toBeNull();
    expect(heroSeenAt(game)).toBe(game.activeHero());
    loseHero(game, 3, 4, 1, 'shade', true);
    expect(heroSeenAt(game)).toMatchObject({ x: 3, z: 4 });
    findHero(game);
    expect(heroSeenAt(game)).toBe(game.activeHero());
  });

  it('counts once per step', () => {
    const { game } = makeRuleGame(null);
    loseHero(game, 3, 4, 1, 'shade', true);
    game.stepFixed(FIXED_DT);
    expect(heroLost(game)!.left).toBeCloseTo(1 - FIXED_DT, 6);
    expect(heroLost(game)!.since).toBeCloseTo(FIXED_DT, 6);
    step(game, 0.95);
    expect(heroLost(game)).not.toBeNull();
    step(game, 0.1);
    expect(heroLost(game)).toBeNull();
  });

  it('puts the shade before the cloak, which counts on and comes back', () => {
    const { game } = makeRuleGame(null);
    loseHero(game, 1, 1, 2, 'cloak', false);
    loseHero(game, 5, 5, 1, 'shade', true);
    expect(heroLost(game)).toMatchObject({ x: 5, by: 'shade', quiet: true });
    step(game, 1.05);
    expect(heroLost(game)).toMatchObject({ x: 1, by: 'cloak', quiet: false });
    loseHero(game, 5, 5, 1, 'shade', true);
    findHero(game, 'cloak');
    expect(heroLost(game)?.by).toBe('shade');
    step(game, 1.05);
    expect(heroLost(game)).toBeNull();
  });

  it('forgets everything on a new run', () => {
    const { game } = makeRuleGame(null);
    loseHero(game, 1, 1, 9, 'cloak', false);
    loseHero(game, 1, 1, 9, 'shade', true);
    game.resetRun(3);
    expect(heroLost(game)).toBeNull();
  });
});

describe('a quiet loss', () => {
  it('allows one strike at the spot, then no new one, except against a companion', () => {
    const h = makeRuleGame(null);
    const { game } = h;
    const a = awake(h, 'fernhop', 2, 0);
    loseHero(game, 0, 0, 9, 'shade', true);
    expect(game.requestToken(a)).toBe(true);
    game.director.releaseToken(game, a);
    hideAt(h, 0, 30);
    heroLost(game)!.since = LAST_STRIKE_TIME + 0.01;
    expect(isSearching(game, a)).toBe(true);
    expect(game.requestToken(a)).toBe(false);
    game.assists.push({ x: 1, z: 1 } as never);
    a.aiT = 2;
    expect(game.requestToken(a)).toBe(true);
    game.director.releaseToken(game, a);
    a.heroTauntT = 2;
    expect(game.requestToken(a)).toBe(false);
  });

  it('leaves a cloak as it was: they keep striking at the spot', () => {
    const h = makeRuleGame(null);
    const a = awake(h, 'fernhop', 2, 0);
    loseHero(h.game, 0, 0, 9, 'cloak', false);
    heroLost(h.game)!.since = 5;
    expect(h.game.requestToken(a)).toBe(true);
  });

  it('makes them hesitate when it ends, by id and without game.rng', () => {
    const h = makeRuleGame(null);
    const { game } = h;
    const list = [0, 1, 2, 3].map((i) => awake(h, 'fernhop', 2 + i, 0));
    const stunned = spawnDummyAt(h, 'fernhop', -3, 0);
    stunned.attackCd = 0;
    loseHero(game, 0, 0, 3, 'shade', true);
    let rolls = 0;
    const rng = game.rng;
    game.rng = () => (rolls++, rng());
    findHero(game, 'shade');
    expect(rolls).toBe(0);
    for (const e of list) {
      expect(e.attackCd).toBeGreaterThanOrEqual(FOUND_DELAY_MIN);
      expect(e.attackCd).toBeLessThanOrEqual(FOUND_DELAY_MAX);
    }
    expect(new Set(list.map((e) => e.attackCd)).size).toBe(list.length);
    expect(stunned.attackCd).toBe(0);
    list[0]!.attackCd = 5;
    loseHero(game, 0, 0, 3, 'shade', true);
    findHero(game);
    expect(list[0]!.attackCd).toBe(5);
  });
});

describe.each(WILDS_BY_STAGE)('%s: %s loses the hero', (stage, wild) => {
  it('goes for the spot, not for the hidden hero', () => {
    const h = gameOf(stage);
    const e = awake(h, wild, 3, 0);
    loseHero(h.game, 0, 0, 9, 'shade', true);
    hideAt(h, 6, 9);
    expect(targetPos(h.game, e)).toMatchObject({ x: 0, z: 0, isHero: true });
  });

  it('spends its last strike on the spot', () => {
    const h = gameOf(stage);
    const { game } = h;
    const spot = game.isletCenter(0);
    const e = awake(h, wild, spot.x + 3, spot.z);
    loseHero(game, spot.x, spot.z, 60, 'shade', true);
    let nearest = Infinity;
    for (let i = 0; i < 9 / FIXED_DT; i++) {
      hideAt(h, spot.x, spot.z + 9);
      game.stepFixed(FIXED_DT);
      nearest = Math.min(nearest, dist(e.x, e.z, spot.x, spot.z + 9));
    }
    expect(nearest).toBeGreaterThan(3);
    expect(game.tokenHolders.size).toBe(0);
  });

  it('begins nothing new after the last strike and never comes for the hero', () => {
    const h = gameOf(stage);
    const { game } = h;
    const spot = game.isletCenter(0);
    const e = awake(h, wild, spot.x + 3, spot.z);
    e.attackCd = 1;
    loseHero(game, spot.x, spot.z, 60, 'shade', true);
    heroLost(game)!.since = LAST_STRIKE_TIME + 0.01;
    const hp = game.activeHero().hp;
    const seq = e.attackSeq;
    for (let i = 0; i < 8 / FIXED_DT; i++) {
      hideAt(h, spot.x, spot.z + 9);
      game.stepFixed(FIXED_DT);
      expect(e.tokenHeld).toBe(false);
    }
    expect(e.attackSeq).toBe(seq);
    expect(game.activeHero().hp).toBe(hp);
    expect(dist(e.x, e.z, spot.x, spot.z)).toBeGreaterThan(1.2);
    expect([e.x, e.z].every(Number.isFinite)).toBe(true);
  });
});

describe('searching', () => {
  it('sniffs around the spot, 1.5 to 3 m from it, and keeps moving', () => {
    const h = makeRuleGame(null);
    const { game } = h;
    const e = awake(h, 'fernhop', 2.5, 0);
    loseHero(game, 0, 0, 60, 'shade', true);
    heroLost(game)!.since = LAST_STRIKE_TIME + 0.01;
    let travelled = 0;
    for (let i = 0; i < 6 / FIXED_DT; i++) {
      hideAt(h, 0, 9);
      const [x, z] = [e.x, e.z];
      game.stepFixed(FIXED_DT);
      travelled += dist(x, z, e.x, e.z);
      const d = dist(e.x, e.z, 0, 0);
      expect(d).toBeGreaterThan(1.4);
      expect(d).toBeLessThan(3.1);
    }
    expect(travelled).toBeGreaterThan(4);
  });
});
