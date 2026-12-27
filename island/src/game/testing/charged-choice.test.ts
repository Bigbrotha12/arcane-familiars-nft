import { describe, expect, it } from 'vitest';
import type { PlayableId } from '../../core/contracts.ts';
import { BOND, bondLevel, chooseCharged, gainedChoice, hasChoice, movePoint, noPoints, parseBonds } from '../bond.ts';
import type { EnemyState, InputFrame } from '../entities.ts';
import { createHeroStates } from '../heroes.ts';
import { SECOND, SECOND_CHARGED, chosenCharged } from '../second-charged.ts';
import { FIXED_DT, HEROES, TUNING } from '../tuning.ts';
import { makeGame, spawnDummyAt, step } from './helpers.ts';

const CHARGERS = Object.keys(HEROES) as PlayableId[];
const LEVEL_5 = 500;
/** Long enough for every part of the slowest one to land. */
const LANDS = 1.9;

type Harness = ReturnType<typeof makeGame>;

function foeAt(h: Harness, x: number, z: number): EnemyState {
  const foe = spawnDummyAt(h, 'honeyguard', x, z);
  foe.hp = foe.maxHp = 5000;
  foe.armorFactor = 1;
  return foe;
}

function arena(id: PlayableId, distance: number, hold: InputFrame['hold'] = 'charge') {
  const h = makeGame(5, 0, [id, id === 'fernhop' ? 'cinderKit' : 'fernhop']);
  const hero = h.game.activeHero();
  hero.chargedAttack = SECOND_CHARGED[id];
  const foe = foeAt(h, hero.x + Math.sin(hero.yaw) * distance, hero.z + Math.cos(hero.yaw) * distance);
  h.frame.autoAim = true;
  h.frame.hold = hold;
  return { h, hero, foe };
}

function press(h: Harness, seconds: number): void {
  h.frame.attackHeld = true;
  h.frame.attackPressed = true;
  h.game.stepFixed(FIXED_DT);
  h.frame.attackPressed = false;
  step(h.game, seconds);
}

function release(h: Harness, seconds: number): void {
  h.frame.attackHeld = false;
  step(h.game, seconds);
}

const charged = (h: Harness): number => h.game.stats.damageBySource.charged ?? 0;
const hold = (id: PlayableId): number => HEROES[id].charged.time + 0.6;

describe('the second charged attacks', () => {
  it.each(CHARGERS)('%s deals what it says to a foe up close, once', (id) => {
    const { h, hero } = arena(id, 1.8);
    press(h, hold(id));
    expect(hero.charged).toBe(true);
    expect(charged(h)).toBe(0);
    release(h, LANDS);
    expect(charged(h)).toBeCloseTo(SECOND_CHARGED[id].damage, 5);
    step(h.game, 2);
    expect(charged(h)).toBeCloseTo(SECOND_CHARGED[id].damage, 5);
    expect(h.game.blows).toHaveLength(0);
    expect(h.game.events.filter((e) => e.type === 'charged')).toEqual([{ type: 'charged', heroId: id }]);
  });

  it.each(CHARGERS)('%s goes off with nobody near, and leaves nothing behind', (id) => {
    const { h, hero } = arena(id, 5);
    h.game.enemies.length = 0;
    press(h, hold(id));
    release(h, 2.1);
    expect(h.game.blows).toHaveLength(0);
    expect(h.vfx.stats.activeTelegraphs).toBe(0);
    expect(hero.y).toBe(0);
    expect(hero.leapDur).toBe(0);
  });

  it.each(CHARGERS)('%s survives a swap, a fall and a new run on the way', (id) => {
    for (const spoil of ['swap', 'fall', 'run'] as const) {
      const { h, hero } = arena(id, 2.5);
      press(h, hold(id));
      release(h, FIXED_DT);
      if (spoil === 'swap') {
        h.frame.swapPressed = true;
        h.game.stepFixed(FIXED_DT);
        h.frame.swapPressed = false;
      } else if (spoil === 'fall') {
        hero.hp = 0;
        hero.down = true;
      } else h.game.resetRun(3);
      step(h.game, 2.2);
      expect(h.game.blows, spoil).toHaveLength(0);
      expect(charged(h), spoil).toBeLessThanOrEqual(SECOND_CHARGED[id].damage + 1e-6);
    }
  });

  it.each(CHARGERS)('%s is as strong against one foe as it should be', (id) => {
    const dps = (charge: boolean): number => {
      const { h, hero, foe } = arena(id, 1.8, charge ? 'charge' : 'chain');
      const spot = { x: foe.x, z: foe.z };
      const stand = { x: hero.x, z: hero.z };
      for (let t = 0; t < 20;) {
        if (charge) {
          const span = TUNING.charge.tap + HEROES[id].charged.time + 0.08;
          press(h, span);
          release(h, 0.45);
          t += span + 0.45;
        } else {
          press(h, 1);
          t += 1;
        }
        foe.vx = foe.vz = 0;
        Object.assign(foe, spot);
        Object.assign(hero, stand);
      }
      return (5000 - foe.hp) / 20;
    };
    const [tap, slow] = [dps(false), dps(true)];
    const most = [1.3, 1.45, 1.7][HEROES[id].charged.grit - 1]!;
    expect(slow / tap, `${id} ${slow.toFixed(1)} vs ${tap.toFixed(1)}`).toBeLessThan(most);
    expect(slow / tap, `${id} ${slow.toFixed(1)} vs ${tap.toFixed(1)}`).toBeGreaterThan(0.7);
  });

  it('are ready as fast and take as many hits as the first ones, under a name of their own', () => {
    const names = CHARGERS.flatMap((id) => {
      const { charged: first, q, e } = HEROES[id];
      expect(SECOND_CHARGED[id]).toMatchObject({ time: first.time, grit: first.grit });
      return [first.name, SECOND_CHARGED[id].name, q, e];
    });
    expect(new Set(names).size).toBe(names.length);
  });

  /** Lets one go at foes that can be moved and held. */
  const at = (id: PlayableId, distance: number, seconds = LANDS) => {
    const a = arena(id, distance);
    a.foe.carryImmune = false;
    a.foe.rootImmune = false;
    press(a.h, hold(id));
    a.foe.stunT = 0;
    const start = { x: a.hero.x, z: a.hero.z };
    const gap = (): number => Math.hypot(a.foe.x - start.x, a.foe.z - start.z);
    const before = gap();
    release(a.h, seconds);
    return { ...a, start, moved: gap() - before };
  };

  it('throw foes back', () => {
    for (const id of ['zephyrPip', 'geodig', 'basaltusk', 'hushowl', 'mammoss'] as const) {
      expect(at(id, 2, 0.6).moved, id).toBeGreaterThan(0.6);
    }
  });

  it('carry Zephyr Pip the other way', () => {
    const { hero, start, foe } = at('zephyrPip', 2);
    const back = (hero.x - start.x) * (foe.x - start.x) + (hero.z - start.z) * (foe.z - start.z);
    expect(back).toBeLessThan(0);
    expect(Math.hypot(hero.x - start.x, hero.z - start.z)).toBeGreaterThan(2);
  });

  it('slow or daze the foes they say they do', () => {
    for (const id of ['honeyguard', 'hushowl', 'quillcoil'] as const) {
      const { foe } = at(id, 2, 1);
      expect(foe.slowT, id).toBeGreaterThan(0);
      expect(foe.slowFactor, id).toBeLessThan(1);
    }
    for (const [id, seconds] of [
      ['pingwing', 0.2],
      ['driftshell', 0.35],
      ['rippleDrake', 0.45],
      ['briarfang', 0.4],
    ] as const) {
      expect(at(id, 2, seconds).foe.stunT, id).toBeGreaterThan(TUNING.charge.stagger);
    }
  });

  it('reach foes far away', () => {
    for (const [id, distance] of [
      ['cometPup', 6.5],
      ['rippleDrake', 7.5],
      ['pingwing', 8.5],
      ['kettletoad', 7.5],
      ['mammoss', 8.5],
      ['glyphstone', 7],
      ['duskpaw', 6],
      ['quillcoil', 7],
    ] as const) {
      expect(charged(at(id, distance).h), id).toBeGreaterThan(0);
    }
  });

  it('draw foes in under the new moon', () => {
    const a = arena('lunadust', 5);
    const other = foeAt(a.h, a.foe.x + 3.6, a.foe.z);
    other.carryImmune = false;
    press(a.h, hold('lunadust'));
    other.hp = 5000;
    release(a.h, 0.7);
    expect(Math.abs(other.x - a.foe.x)).toBeLessThan(2.6);
    expect(5000 - other.hp).toBeCloseTo(SECOND_CHARGED.lunadust.damage, 5);
  });

  it('strike the five nearest once, or only one', () => {
    const struck = (id: PlayableId): number => {
      const a = arena(id, 2.4);
      const foes = [a.foe];
      for (let i = 1; i < 7; i++) {
        foes.push(foeAt(a.h, a.hero.x + Math.sin(i * 0.9) * 2.8, a.hero.z + Math.cos(i * 0.9) * 2.8));
      }
      press(a.h, hold(id));
      for (const f of foes) f.hp = 5000;
      release(a.h, 1);
      const hurt = foes.filter((f) => f.hp < 5000);
      for (const f of hurt) expect(5000 - f.hp).toBeLessThanOrEqual(SECOND_CHARGED[id].damage + 1e-6);
      return hurt.length;
    };
    expect(struck('duskpaw')).toBeGreaterThanOrEqual(SECOND.duskpaw.most);
    expect(struck('briarfang')).toBe(1);
  });

  it('heal the team a little, and not without a foe', () => {
    for (const near of [true, false]) {
      const { h } = arena('fernhop', near ? 2 : 9);
      for (const f of h.game.heroes) f.hp = 40;
      const { benchedRegen } = TUNING;
      press(h, hold('fernhop'));
      const before = h.game.activeHero().hp;
      release(h, 0.2);
      expect(benchedRegen).toBeGreaterThan(0);
      expect(h.game.activeHero().hp - before).toBeCloseTo(near ? SECOND.fernhop.heal : 0, 5);
    }
  });

  it('keep the wisps with the player after a swap', () => {
    const { h, foe } = arena('foxfire', 2);
    press(h, hold('foxfire'));
    release(h, FIXED_DT);
    h.frame.swapPressed = true;
    h.game.stepFixed(FIXED_DT);
    h.frame.swapPressed = false;
    expect(h.game.activeHero().id).toBe('fernhop');
    const hp = foe.hp;
    step(h.game, 1.4);
    expect(foe.hp).toBeLessThan(hp);
  });
});

describe('choosing a charged attack', () => {
  const bond = (xp: number) => ({ xp, points: noPoints() });

  it('opens at level 5 and stays with the bond', () => {
    expect(bondLevel(LEVEL_5)).toBe(BOND.choiceLevel);
    expect(hasChoice(bond(LEVEL_5 - 1))).toBe(false);
    expect(chooseCharged(bond(LEVEL_5 - 1), true)).toBeNull();
    const second = chooseCharged(bond(LEVEL_5), true)!;
    expect(second.second).toBe(true);
    expect(movePoint(second, 'speed', 1)!.second).toBe(true);
    expect(chooseCharged(second, false)).toEqual(bond(LEVEL_5));
  });

  it('decides what the familiar goes into the run with', () => {
    const heroes = createHeroStates(['cinderKit', 'cometPup', 'fernhop'], {
      cinderKit: { ...bond(LEVEL_5), second: true },
      cometPup: bond(LEVEL_5),
      fernhop: { ...bond(LEVEL_5 - 1), second: true },
    });
    expect(heroes.map((h) => h.chargedAttack.name)).toEqual([
      SECOND_CHARGED.cinderKit.name,
      HEROES.cometPup.charged.name,
      HEROES.fernhop.charged.name,
    ]);
    expect(chosenCharged('cinderKit')).toBe(HEROES.cinderKit.charged);
  });

  it('is read back from a save, and dropped below the level', () => {
    const points = noPoints();
    expect(
      parseBonds({
        cinderKit: { xp: LEVEL_5, points, second: true },
        cometPup: { xp: LEVEL_5 - 1, points, second: true },
        fernhop: { xp: LEVEL_5, points, second: 'yes' },
      })
    ).toEqual({
      cinderKit: { xp: LEVEL_5, points, second: true },
      cometPup: { xp: LEVEL_5 - 1, points },
      fernhop: { xp: LEVEL_5, points },
    });
  });

  it('is announced once', () => {
    const gain = (from: number, to: number) => gainedChoice({ id: 'cinderKit', from, to });
    expect([gain(400, 500), gain(499, 499), gain(500, 600), gain(300, 400)]).toEqual([true, false, false, false]);
  });
});
