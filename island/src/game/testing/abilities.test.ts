import { describe, expect, it } from 'vitest';
import { makeGame, spawnDummyAt, step } from './helpers.ts';
import { ABILITY_DEFS } from '../abilities.ts';
import { FIXED_DT, PLAYABLES, HERO_ORDER, TUNING } from '../tuning.ts';
import { createHeroStates } from '../heroes.ts';
import { damageHero } from '../combat.ts';

function cast(h: ReturnType<typeof makeGame>, key: 'qPressed' | 'ePressed'): void {
  h.frame[key] = true;
  h.game.stepFixed(FIXED_DT);
  h.frame[key] = false;
}

describe('playable teams and definitions', () => {
  it('defines all six playable familiars and builds the chosen team order', () => {
    expect(PLAYABLES.fernhop).toMatchObject({
      element: 'earth',
      hp: 94,
      speed: 7.6,
      q: 'Clover Leap',
      e: 'Thorn Garden',
    });
    expect(PLAYABLES.zephyrPip).toMatchObject({
      element: 'wind',
      hp: 98,
      speed: 7.8,
      q: 'Feather Blink',
      e: 'Whirlwind',
    });
    expect(PLAYABLES.honeyguard).toMatchObject({
      element: 'earth',
      hp: 130,
      speed: 6.0,
      q: 'Honey Charge',
      e: 'Royal Guard',
    });
    expect(ABILITY_DEFS[PLAYABLES.zephyrPip.qId].name).toBe('Feather Blink');
    expect(ABILITY_DEFS[PLAYABLES.honeyguard.eId].name).toBe('Royal Guard');
    for (const id of ['cinderKit', 'cometPup', 'rippleDrake', 'fernhop', 'zephyrPip', 'honeyguard'] as const) {
      const def = PLAYABLES[id];
      expect(ABILITY_DEFS[def.qId].cooldown).toBeGreaterThan(0);
      expect(ABILITY_DEFS[def.eId].cooldown).toBeGreaterThan(0);
      expect(ABILITY_DEFS[def.qId].icon.length).toBeGreaterThan(0);
      expect(ABILITY_DEFS[def.eId].icon.length).toBeGreaterThan(0);
    }
    const states = createHeroStates(['honeyguard', 'fernhop', 'zephyrPip']);
    expect(states.map((s) => s.id)).toEqual(['honeyguard', 'fernhop', 'zephyrPip']);
    expect(states.map((s) => s.maxHp)).toEqual([130, 94, 98]);
    expect(HERO_ORDER).toEqual(['cinderKit', 'cometPup', 'rippleDrake']);
  });
});

describe('new playable abilities', () => {
  it('Clover Leap hops to the target, slams, and roots small enemies but not heavy ones', () => {
    const h = makeGame(11, 0, ['fernhop', 'zephyrPip', 'honeyguard']);
    const hero = h.game.activeHero();
    hero.x = 0;
    hero.z = 0;
    const small = spawnDummyAt(h, 'fernhop', 3.0, 0);
    small.hp = 200;
    small.maxHp = 200;
    small.waverUsed = true;
    small.state = 'circle';
    small.stunT = 0;
    small.attackCd = 999;
    const heavy = spawnDummyAt(h, 'honeyguard', 3.2, 0.8);
    heavy.hp = 400;
    heavy.maxHp = 400;
    heavy.waverUsed = true;
    heavy.state = 'circle';
    heavy.stunT = 0;
    heavy.attackCd = 999;
    h.frame.aimX = 1;
    h.frame.aimZ = 0;
    h.frame.cursorX = 3;
    h.frame.cursorZ = 0;
    cast(h, 'qPressed');
    expect(hero.cooldowns.q).toBeCloseTo(TUNING.abilities.cloverLeap.cooldown, 3);
    expect(hero.leapDur).toBeGreaterThan(0);
    expect(hero.leapKind).toBe('cloverLeap');
    step(h.game, TUNING.abilities.cloverLeap.airtime + 0.05);
    expect(hero.leapDur).toBe(0);
    expect(hero.y).toBe(0);
    expect(Math.hypot(hero.x - 3, hero.z)).toBeLessThan(0.8);
    expect(small.hp).toBeLessThan(200);
    expect(small.state).toBe('stunned');
    expect(small.stunT).toBeGreaterThan(0.7);
    expect(heavy.hp).toBeLessThan(400);
    expect(heavy.state).not.toBe('stunned');
  });

  it('Thorn Garden damages and slows enemies inside it, then expires', () => {
    const h = makeGame(12, 0, ['fernhop', 'zephyrPip', 'honeyguard']);
    const hero = h.game.activeHero();
    hero.x = 0;
    hero.z = 0;
    const e = spawnDummyAt(h, 'honeyguard', 3.0, 0);
    e.hp = 400;
    e.maxHp = 400;
    e.waverUsed = true;
    e.state = 'stunned';
    e.stunT = 999;
    h.frame.aimX = 1;
    h.frame.aimZ = 0;
    h.frame.cursorX = 3;
    h.frame.cursorZ = 0;
    cast(h, 'ePressed');
    expect(hero.cooldowns.e).toBeCloseTo(TUNING.abilities.thornGarden.cooldown, 3);
    expect(h.game.thorns.length).toBe(1);
    expect(h.vfx.stats.telegraphs).toBeGreaterThan(0);
    step(h.game, TUNING.abilities.thornGarden.tick + 0.05);
    expect(e.hp).toBeLessThan(400);
    expect(e.slowT).toBeGreaterThan(0);
    expect(e.slowFactor).toBeLessThanOrEqual(TUNING.abilities.thornGarden.slowFactor);
    step(h.game, TUNING.abilities.thornGarden.duration + 0.1);
    expect(h.game.thorns.length).toBe(0);
  });

  it('Feather Blink escapes away from danger and leaves a gust that shoves enemies', () => {
    const h = makeGame(13, 0, ['zephyrPip', 'fernhop', 'honeyguard']);
    const hero = h.game.activeHero();
    hero.x = 0;
    hero.z = 0;
    const e = spawnDummyAt(h, 'honeyguard', 2.0, 0);
    e.hp = 400;
    e.maxHp = 400;
    e.waverUsed = true;
    e.state = 'stunned';
    e.stunT = 999;
    cast(h, 'qPressed');
    expect(hero.cooldowns.q).toBeCloseTo(TUNING.abilities.featherBlink.cooldown, 3);
    expect(hero.x).toBeLessThan(-3);
    expect(hero.invuln).toBeGreaterThan(0);
    expect(h.game.heroGusts.length).toBe(1);
    const bx = e.x;
    step(h.game, 0.3);
    expect(e.x).toBeGreaterThan(bx);
    step(h.game, TUNING.abilities.featherBlink.gustDuration + 0.1);
    expect(h.game.heroGusts.length).toBe(0);
  });

  it('Whirlwind moves slowly, pulls enemies toward its eye and ticks damage', () => {
    const h = makeGame(14, 0, ['zephyrPip', 'fernhop', 'honeyguard']);
    const hero = h.game.activeHero();
    hero.x = 0;
    hero.z = 0;
    const a = spawnDummyAt(h, 'honeyguard', 3.0, 2.4);
    const b = spawnDummyAt(h, 'honeyguard', 3.0, -2.4);
    for (const e of [a, b]) {
      e.hp = 400;
      e.maxHp = 400;
      e.waverUsed = true;
      e.state = 'stunned';
      e.stunT = 999;
    }
    h.frame.aimX = 1;
    h.frame.aimZ = 0;
    h.frame.cursorX = 3;
    h.frame.cursorZ = 0;
    cast(h, 'ePressed');
    expect(hero.cooldowns.e).toBeCloseTo(TUNING.abilities.whirlwind.cooldown, 3);
    expect(h.game.tornadoes.length).toBe(1);
    const t = h.game.tornadoes[0]!;
    const da = Math.hypot(a.x - t.x, a.z - t.z);
    const db = Math.hypot(b.x - t.x, b.z - t.z);
    step(h.game, 0.6);
    expect(Math.hypot(a.x - t.x, a.z - t.z)).toBeLessThan(da);
    expect(Math.hypot(b.x - t.x, b.z - t.z)).toBeLessThan(db);
    expect(a.hp).toBeLessThan(400);
    expect(b.hp).toBeLessThan(400);
    expect(t.x).toBeGreaterThan(3.0);
    step(h.game, TUNING.abilities.whirlwind.duration + 0.2);
    expect(h.game.tornadoes.length).toBe(0);
  });

  it('Honey Charge carries small enemies along and releases them stunned', () => {
    const h = makeGame(15, 0, ['honeyguard', 'fernhop', 'zephyrPip']);
    const hero = h.game.activeHero();
    hero.x = -3;
    hero.z = 0;
    const small = spawnDummyAt(h, 'fernhop', -1, 0);
    small.hp = 200;
    small.maxHp = 200;
    small.waverUsed = true;
    small.state = 'circle';
    small.stunT = 0;
    small.attackCd = 999;
    const heavy = spawnDummyAt(h, 'honeyguard', 1, 0);
    heavy.hp = 500;
    heavy.maxHp = 500;
    heavy.waverUsed = true;
    heavy.state = 'circle';
    heavy.stunT = 0;
    heavy.attackCd = 999;
    h.frame.aimX = 1;
    h.frame.aimZ = 0;
    cast(h, 'qPressed');
    expect(hero.cooldowns.q).toBeCloseTo(TUNING.abilities.honeyCharge.cooldown, 3);
    expect(hero.dashT).toBeGreaterThan(0);
    expect(hero.dashKind).toBe('honeyCharge');
    step(h.game, 0.15);
    expect(hero.carryIds.has(small.id)).toBe(true);
    expect(hero.carryIds.has(heavy.id)).toBe(false);
    expect(Math.hypot(small.x - hero.x, small.z - hero.z)).toBeLessThan(2);
    expect(small.hp).toBeLessThan(200);
    expect(heavy.hp).toBeLessThan(500);
    step(h.game, TUNING.abilities.honeyCharge.duration);
    expect(hero.dashT).toBe(0);
    expect(hero.dashKind).toBeNull();
    expect(hero.carryIds.size).toBe(0);
    expect(small.state).toBe('stunned');
    expect(small.stunT).toBeGreaterThan(0);
    expect(hero.x).toBeGreaterThan(5);
  });

  it('Royal Guard taunts nearby enemies and halves damage taken for 3 seconds', () => {
    const h = makeGame(16, 0, ['honeyguard', 'fernhop', 'zephyrPip']);
    const hero = h.game.activeHero();
    hero.x = 0;
    hero.z = 0;
    const near = spawnDummyAt(h, 'fernhop', 2.0, 0);
    near.hp = 200;
    near.maxHp = 200;
    near.waverUsed = true;
    near.state = 'stunned';
    near.stunT = 999;
    const far = spawnDummyAt(h, 'fernhop', 8.0, 0);
    far.hp = 200;
    far.maxHp = 200;
    far.waverUsed = true;
    far.state = 'stunned';
    far.stunT = 999;
    near.aiT = 2;
    cast(h, 'ePressed');
    expect(hero.cooldowns.e).toBeCloseTo(TUNING.abilities.royalGuard.cooldown, 3);
    expect(hero.guardT).toBeCloseTo(TUNING.abilities.royalGuard.duration, 2);
    expect(near.heroTauntT).toBeGreaterThan(2);
    expect(near.aiT).toBe(0);
    expect(far.heroTauntT).toBe(0);
    const hp0 = hero.hp;
    hero.invuln = 0;
    expect(damageHero(h.game, hero, 20, 'test')).toBe('hit');
    expect(hp0 - hero.hp).toBeCloseTo(10, 3);
    step(h.game, TUNING.abilities.royalGuard.duration + 0.2);
    expect(hero.guardT).toBe(0);
    hero.invuln = 0;
    const hp1 = hero.hp;
    damageHero(h.game, hero, 20, 'test');
    expect(hp1 - hero.hp).toBeCloseTo(20, 3);
  });
});
