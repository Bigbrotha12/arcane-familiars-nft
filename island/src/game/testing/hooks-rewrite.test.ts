import { describe, expect, it } from 'vitest';
import type { Element, PlayableId } from '../../core/contracts.ts';
import type { AbilityCastCtx } from '../abilities.ts';
import { ABILITY_DEFS, repeatAbility } from '../abilities.ts';
import { damageEnemy, downHero } from '../combat.ts';
import type { EnemyState } from '../entities.ts';
import type { Game } from '../sim.ts';
import type { StageRule } from '../stages/types.ts';
import type { AbilityId } from '../tuning.ts';
import { FIXED_DT, PLAYABLES, TUNING } from '../tuning.ts';
import type { TestHarness } from './helpers.ts';
import { spawnDummyAt, step } from './helpers.ts';
import { makeRuleGame } from './hook-game.ts';

const TEAM: readonly PlayableId[] = ['quillcoil', 'cinderKit', 'cometPup'];
const POWER = 0.7;
const REWRITABLE = (Object.keys(ABILITY_DEFS) as AbilityId[]).filter((id) => ABILITY_DEFS[id].rewritable);

class Areas implements StageRule {
  words: Element[] = [];
  reset(): void {}
  update(): void {}
  onAbility(_game: Game, _x: number, _z: number, _radius: number, element: Element): void {
    this.words.push(element);
  }
}

function setup(): { h: TestHarness; rule: Areas; foe: EnemyState } {
  const rule = new Areas();
  const h = makeRuleGame(rule, TEAM);
  // Broken pickup crystals would shorten the cooldowns that are checked here.
  h.game.crystals.length = 0;
  const foe = spawnDummyAt(h, 'honeyguard', 0, 1.6);
  foe.hp = foe.maxHp = 9999;
  h.frame.cursorX = 0;
  h.frame.cursorZ = 1.6;
  return { h, rule, foe };
}

function aimAt(h: TestHarness, foe: EnemyState): AbilityCastCtx {
  return { frame: h.frame, aimX: 0, aimZ: 1, target: foe, auto: true, prefYaw: 0 };
}

/** Everything an ability can leave on the ground, on the team or in the air. */
function leftovers(game: Game): Record<string, number> {
  const count: Record<string, number> = {
    projectiles: game.projectiles.length,
    pools: game.pools.length,
    waves: game.waves.length,
    strikes: game.strikes.length,
    thorns: game.thorns.length,
    tornadoes: game.tornadoes.length,
    gusts: game.heroGusts.length,
    starGuard: game.starGuardT,
    howl: game.forestKits.howlT,
    abilityTelegraph: game.abilityTelegraph ? 1 : 0,
  };
  for (const kits of [game.kits, game.emberKits, game.frostKits, game.forestKits]) {
    for (const [name, value] of Object.entries(kits)) {
      // Drawing records, kept to be used again.
      if (name === 'burrowHeroVisuals') continue;
      if (Array.isArray(value) && value.some((v) => typeof v === 'object')) count[name] = value.length;
    }
  }
  for (const hero of game.heroes) {
    count[hero.id] =
      hero.dashT +
      hero.leapDur +
      hero.y +
      hero.guardT +
      hero.shieldTimer +
      hero.carryIds.size +
      (hero.castKind ? 1 : 0);
  }
  return Object.fromEntries(Object.entries(count).filter(([, n]) => n !== 0));
}

describe('abilities another familiar can rewrite', () => {
  it('leaves out those that hang on their own familiar', () => {
    expect(REWRITABLE.length).toBeGreaterThan(20);
    for (const id of [
      'silentDive',
      'duskPounce',
      'brambleRun',
      'nineLives',
      'swoop',
      'cinderCloak',
      'rewrite',
    ] as const)
      expect(REWRITABLE).not.toContain(id);
  });

  it.each(REWRITABLE)('Quillcoil casts %s in ink, with its own cooldowns untouched and nothing left over', (id) => {
    const { h, rule, foe } = setup();
    const { game } = h;
    const hero = game.activeHero();
    hero.cooldowns.q = 20;
    hero.cooldowns.e = 0.25;
    expect(repeatAbility(game, hero, ABILITY_DEFS[id], aimAt(h, foe), POWER)).toBe(true);
    expect([hero.cooldowns.q, hero.cooldowns.e]).toEqual([20, 0.25]);
    expect(game.powerOf(hero.castId)).toBe(POWER);
    const marks = new Set<Element>();
    for (let t = 0; t < 4; t += FIXED_DT) {
      game.stepFixed(FIXED_DT);
      if (foe.mark) marks.add(foe.mark);
    }
    expect(hero.id).toBe('quillcoil');
    expect(hero.cooldowns.e).toBe(0);
    expect(hero.cooldowns.q).toBeCloseTo(16, 1);

    h.frame.pickHero = 1;
    game.stepFixed(FIXED_DT);
    h.frame.pickHero = -1;
    expect(game.activeHero().id).toBe('cinderKit');
    step(game, 12);
    expect(leftovers(game)).toEqual({});
    expect(h.vfx.stats.activeTelegraphs).toBe(0);
    expect(rule.words.length).toBeGreaterThan(0);
    expect(new Set(rule.words)).toEqual(new Set(['water']));
    for (const mark of marks) expect(mark).toBe('water');
  });

  it.each(REWRITABLE)('leaves nothing of %s behind after a defeat or a new run', (id) => {
    const { h, foe } = setup();
    const { game } = h;
    const hero = game.activeHero();
    repeatAbility(game, hero, ABILITY_DEFS[id], aimAt(h, foe), POWER);
    step(game, 0.1);
    hero.hp = 0;
    downHero(game, hero);
    step(game, 12);
    expect(game.activeHero().id).not.toBe('quillcoil');
    expect(leftovers(game)).toEqual({});

    game.resetRun(7);
    const again = game.activeHero();
    repeatAbility(game, again, ABILITY_DEFS[id], aimAt(h, foe), POWER);
    step(game, 0.1);
    game.resetRun(8);
    expect(leftovers(game)).toEqual({});
    expect(game.castPower.size + game.castElement.size).toBe(0);
    expect(game.lastAbility).toBeNull();
  });
});

describe('strength of a single cast', () => {
  it('scales the hits and heals that carry its castId, and no others', () => {
    const { h, foe } = setup();
    const { game } = h;
    game.castPower.set(77, 0.5);
    const hit = { heroHit: true, silentNumber: true };
    expect(damageEnemy(game, foe, 40, null, 'ability', { ...hit, castId: 77 })).toBeCloseTo(20);
    expect(damageEnemy(game, foe, 40, null, 'ability', { ...hit, castId: 78 })).toBeCloseTo(40);
    expect(damageEnemy(game, foe, 40, null, 'ability', hit)).toBeCloseTo(40);
  });

  it('heals and strikes at the strength Rewrite gives it', () => {
    const full = setup();
    const weak = setup();
    for (const { h, foe } of [full, weak]) {
      const hero = h.game.activeHero();
      hero.hp = 10;
      const power = h === full.h ? 1 : POWER;
      repeatAbility(h.game, hero, ABILITY_DEFS.healingSpring, aimAt(h, foe), power);
      step(h.game, 1);
      repeatAbility(h.game, hero, ABILITY_DEFS.cometDive, aimAt(h, foe), power);
      step(h.game, 1);
    }
    const healed = (s: typeof full) => s.h.game.activeHero().hp - 10;
    expect(healed(weak)).toBeGreaterThan(0);
    expect(healed(weak)).toBeLessThan(healed(full));
    expect(9999 - weak.foe.hp).toBeCloseTo((9999 - full.foe.hp) * POWER, 3);
  });
});

describe('Rewrite', () => {
  function press(h: TestHarness, key: 'qPressed' | 'ePressed'): void {
    h.frame[key] = true;
    h.game.stepFixed(FIXED_DT);
    h.frame[key] = false;
  }

  function swapTo(h: TestHarness, index: number): void {
    step(h.game, TUNING.swap.cooldown + 0.1);
    h.frame.pickHero = index;
    h.game.stepFixed(FIXED_DT);
    h.frame.pickHero = -1;
    expect(h.game.activeIndex).toBe(index);
  }

  it('repeats the last ability of another familiar and is not remembered itself', () => {
    const { h, rule } = setup();
    const { game } = h;
    expect(game.lastAbility).toBeNull();
    swapTo(h, 1);
    press(h, 'ePressed');
    expect(game.lastAbility).toEqual({ heroIndex: 1, id: PLAYABLES.cinderKit.eId });
    step(game, 2);
    expect(new Set(rule.words)).toEqual(new Set(['fire']));
    rule.words.length = 0;
    swapTo(h, 0);
    press(h, 'ePressed');
    const hero = game.activeHero();
    expect(hero.castKind).toBe('blazeRing');
    expect(hero.cooldowns.e).toBe(ABILITY_DEFS.rewrite.cooldown);
    expect(hero.cooldowns.q).toBe(0);
    step(game, 2);
    expect(new Set(rule.words)).toEqual(new Set(['water']));
    expect(game.lastAbility).toEqual({ heroIndex: 1, id: PLAYABLES.cinderKit.eId });
  });

  it('writes a Flourish of its own when there is nothing to repeat', () => {
    const { h, rule } = setup();
    press(h, 'ePressed');
    expect(rule.words.length).toBeGreaterThan(0);
    expect(h.game.activeHero().cooldowns.q).toBe(0);
    expect(h.game.lastAbility).toBeNull();
  });
});
