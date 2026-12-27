import { describe, expect, it } from 'vitest';
import type { PlayableId } from '../../core/contracts.ts';
import { damageHero } from '../combat.ts';
import type { EnemyState, InputFrame } from '../entities.ts';
import { CHARGED, FIXED_DT, HEROES, TUNING } from '../tuning.ts';
import { makeGame, spawnDummyAt, step } from './helpers.ts';

const CHARGERS = Object.keys(HEROES) as PlayableId[];
/** Long enough for every part of the slowest one to land. */
const LANDS = 1.2;

function arena(id: PlayableId, distance: number, hold: InputFrame['hold'] = 'charge') {
  const h = makeGame(5, 0, [id, id === 'fernhop' ? 'cinderKit' : 'fernhop']);
  const hero = h.game.activeHero();
  const foe = spawnDummyAt(
    h,
    'honeyguard',
    hero.x + Math.sin(hero.yaw) * distance,
    hero.z + Math.cos(hero.yaw) * distance
  );
  foe.hp = foe.maxHp = 5000;
  foe.armorFactor = 1;
  h.frame.autoAim = true;
  h.frame.hold = hold;
  return { h, hero, foe };
}

/** Presses attack and keeps it down. */
function press(h: ReturnType<typeof makeGame>, seconds: number): void {
  h.frame.attackHeld = true;
  h.frame.attackPressed = true;
  h.game.stepFixed(FIXED_DT);
  h.frame.attackPressed = false;
  step(h.game, seconds);
}

function release(h: ReturnType<typeof makeGame>, seconds = 0.5): void {
  h.frame.attackHeld = false;
  step(h.game, seconds);
}

const charged = (h: ReturnType<typeof makeGame>): number => h.game.stats.damageBySource.charged ?? 0;
const hold = (id: PlayableId): number => HEROES[id].charged.time + 0.6;

describe('charged attacks', () => {
  it.each(CHARGERS)('%s strikes at once, charges while held and lets go once ready', (id) => {
    const { h, hero } = arena(id, 1.8);
    press(h, 0.15);
    expect(hero.attacking).toBe(true);
    expect(hero.charging).toBe(false);
    step(h.game, hold(id));
    expect(hero.charged).toBe(true);
    expect(charged(h)).toBe(0);
    release(h, LANDS);
    expect(hero.charging).toBe(false);
    const { damage } = HEROES[id].charged;
    const dealt = charged(h);
    if (id === 'zephyrPip') {
      // The outermost feathers may miss.
      expect(dealt).toBeGreaterThanOrEqual(damage / 2);
      expect(dealt).toBeLessThanOrEqual(damage);
    } else {
      expect(dealt).toBeCloseTo(damage + (id === 'foxfire' ? CHARGED.foxfire.passing : 0), 5);
    }
    step(h.game, 2);
    expect(charged(h)).toBe(dealt);
    expect(h.game.blows).toHaveLength(0);
    // The badges count these.
    expect(h.game.events.filter((e) => e.type === 'charged')).toEqual([{ type: 'charged', heroId: id }]);
  });

  it.each(CHARGERS)('%s gets nothing for letting go early', (id) => {
    const { h, hero } = arena(id, 1.8);
    press(h, 0.5);
    expect(hero.charging).toBe(true);
    release(h);
    expect(hero.charging).toBe(false);
    expect(charged(h)).toBe(0);
  });

  it('never starts from tapping', () => {
    const { h, hero } = arena('cinderKit', 1.5);
    for (let i = 0; i < 12; i++) {
      press(h, 0.1);
      h.frame.attackHeld = false;
      for (let t = 0; t < 0.12; t += FIXED_DT) {
        h.game.stepFixed(FIXED_DT);
        expect(hero.charging).toBe(false);
      }
    }
  });

  it.each(CHARGERS)('%s keeps its charge through as many hits as it has grit, and no more', (id) => {
    const { h, hero } = arena(id, 1.8);
    const hit = (): void => {
      hero.invuln = 0;
      expect(damageHero(h.game, hero, 5, 'test')).toBe('hit');
      h.game.stepFixed(FIXED_DT);
    };
    for (let round = 0; round < 2; round++) {
      press(h, 0.5);
      for (let i = 0; i < HEROES[id].charged.grit; i++) {
        hit();
        expect(hero.charging).toBe(true);
        expect(hero.anim.name).toBe('windup');
      }
      if (round === 0) {
        step(h.game, HEROES[id].charged.time);
        release(h, 1);
        expect(charged(h)).toBeGreaterThan(0);
      } else {
        hit();
        expect(hero.charging).toBe(false);
      }
    }
  });

  describe('behind a guard', () => {
    const hit = (h: ReturnType<typeof makeGame>): void => {
      const hero = h.game.activeHero();
      hero.invuln = 0;
      damageHero(h.game, hero, 5, 'test');
      h.game.stepFixed(FIXED_DT);
    };
    const swapped = (guard: boolean) => {
      const h = makeGame(5, 0, ['cometPup', 'cinderKit']);
      h.frame.autoAim = true;
      spawnDummyAt(h, 'honeyguard', h.game.activeHero().x, h.game.activeHero().z + 3).armorFactor = 1;
      h.frame.hold = 'charge';
      if (guard) {
        h.frame.ePressed = true;
        h.game.stepFixed(FIXED_DT);
        h.frame.ePressed = false;
        step(h.game, 0.35);
      }
      h.frame.swapPressed = true;
      h.game.stepFixed(FIXED_DT);
      h.frame.swapPressed = false;
      expect(h.game.activeHero().id).toBe('cinderKit');
      return h;
    };

    it('takes one more hit after Star Guard and a swap', () => {
      for (const guard of [false, true]) {
        const h = swapped(guard);
        press(h, 0.6);
        hit(h);
        hit(h);
        expect(h.game.activeHero().charging).toBe(guard);
        if (!guard) continue;
        step(h.game, 0.5);
        release(h, 1);
        expect(charged(h)).toBeGreaterThan(0);
      }
    });

    it('breaks at the hit after that, and at the usual one once the guard is gone', () => {
      const h = swapped(true);
      press(h, 0.6);
      for (let i = 0; i < 3; i++) hit(h);
      expect(h.game.activeHero().charging).toBe(false);

      const late = swapped(true);
      press(late, 0.6);
      hit(late);
      step(late.game, TUNING.abilities.starGuard.duration);
      expect(late.game.activeHero().charging).toBe(true);
      hit(late);
      expect(late.game.activeHero().charging).toBe(false);
    });

    it('holds for a guard of its own and on a ward stone', () => {
      const guards: ((h: ReturnType<typeof makeGame>) => void)[] = [
        (h) => (h.game.activeHero().guardT = 3),
        (h) => {
          const { x, z } = h.game.activeHero();
          h.game.archiveKits.wards.push({ x, z, radius: 3, guard: 0.4, remaining: 5 } as never);
        },
      ];
      for (const raise of guards) {
        const { h, hero } = arena('cometPup', 2);
        press(h, 0.6);
        raise(h);
        hero.invuln = 0;
        damageHero(h.game, hero, 5, 'test');
        hero.invuln = 0;
        damageHero(h.game, hero, 5, 'test');
        expect(hero.charging).toBe(true);
      }
    });
  });

  it('is dropped by the dodge, a swap and an ability', () => {
    const breaks: ((a: ReturnType<typeof arena>) => void)[] = [
      ({ h }) => (h.frame.dodgePressed = true),
      ({ h }) => (h.frame.swapPressed = true),
      ({ h }) => (h.frame.qPressed = true),
    ];
    for (const spoil of breaks) {
      const a = arena('cometPup', 2);
      press(a.h, 1.4);
      expect(a.hero.charged).toBe(true);
      spoil(a);
      a.h.game.stepFixed(FIXED_DT);
      expect(a.hero.charging).toBe(false);
      release(a.h, 1);
      expect(charged(a.h)).toBe(0);
    }
  });

  it('survives a hit a shield takes in full', () => {
    const { h, hero } = arena('cometPup', 2);
    press(h, 0.8);
    hero.invuln = 1;
    damageHero(h.game, hero, 5, 'test');
    expect(hero.charging).toBe(true);
  });

  it('chains and charges by itself with hold to repeat', () => {
    for (const id of CHARGERS) {
      const { h, hero } = arena(id, 1.8, 'repeat');
      press(h, 0.6);
      expect(hero.charging, id).toBe(false);
      step(h.game, 4);
      expect(charged(h), id).toBeGreaterThan(0);
      expect(h.game.stats.damageBySource[HEROES[id].melee ? 'melee' : 'bolt'], id).toBeGreaterThan(0);
    }
  });

  it('staggers ordinary foes and never a guardian', () => {
    const { h, foe } = arena('cometPup', 2);
    foe.stunT = 0;
    foe.state = 'telegraph' as EnemyState['state'];
    foe.isBoss = false;
    press(h, 1.4);
    foe.state = 'telegraph' as EnemyState['state'];
    foe.isBoss = true;
    release(h, FIXED_DT);
    expect(charged(h)).toBeGreaterThan(0);
    expect(foe.state).not.toBe('stunned');
    foe.isBoss = false;
    step(h.game, 0.5);
    press(h, 1.4);
    release(h, FIXED_DT);
    expect(foe.state).toBe('stunned');
  });

  it('takes more hits the heavier the familiar', () => {
    const grit = (n: number) => CHARGERS.filter((id) => HEROES[id].charged.grit === n).sort();
    expect(grit(2)).toEqual(['basaltusk', 'briarfang', 'driftshell', 'honeyguard']);
    expect(grit(3)).toEqual(['glyphstone', 'mammoss']);
    expect(grit(1)).toHaveLength(CHARGERS.length - 6);
  });

  it.each(CHARGERS)('%s goes off with nobody near, and leaves nothing behind', (id) => {
    const { h, hero } = arena(id, 5);
    h.game.enemies.length = 0;
    press(h, hold(id));
    h.frame.attackHeld = false;
    step(h.game, FIXED_DT);
    expect(hero.charging).toBe(false);
    step(h.game, 2);
    expect(h.game.blows).toHaveLength(0);
    expect(h.vfx.stats.activeTelegraphs).toBe(0);
    expect(hero.y).toBe(0);
    expect(hero.leapDur).toBe(0);
  });

  /** Lets one attack go and gives back what it did to the foe `after` seconds. */
  const strikeWith = (id: PlayableId, distance: number, after = 1) => {
    const a = arena(id, distance);
    a.foe.carryImmune = false;
    press(a.h, hold(id));
    const from = { x: a.foe.x, z: a.foe.z, hero: { x: a.hero.x, z: a.hero.z } };
    release(a.h, after);
    const gap = Math.hypot(a.foe.x - from.hero.x, a.foe.z - from.hero.z);
    return { ...a, gap, before: Math.hypot(from.x - from.hero.x, from.z - from.hero.z) };
  };

  it('drags in, throws back, or goes round to the other side', () => {
    const tow = strikeWith('driftshell', 4.2);
    expect(tow.gap).toBeLessThan(tow.before - 1.5);
    expect(tow.gap).toBeGreaterThan(0.9);
    const stomp = strikeWith('mammoss', 2.5);
    expect(stomp.gap).toBeGreaterThan(stomp.before + 1);
    for (const id of ['duskpaw', 'glinthare'] as const) {
      const { h, hero, foe } = arena(id, 4);
      const start = { x: hero.x, z: hero.z };
      press(h, hold(id));
      Object.assign(start, { x: hero.x, z: hero.z });
      release(h, 0.4);
      const along = (hero.x - foe.x) * (foe.x - start.x) + (hero.z - foe.z) * (foe.z - start.z);
      expect(along, id).toBeGreaterThan(0);
      expect(charged(h), id).toBeGreaterThan(0);
    }
  });

  it('slows, blinds or holds the foes it says it does', () => {
    for (const id of ['honeyguard', 'pingwing', 'lunadust', 'briarfang', 'quillcoil'] as const) {
      const { foe } = strikeWith(id, 2, 0.75);
      expect(foe.slowT, id).toBeGreaterThan(0);
      expect(foe.slowFactor, id).toBeLessThan(1);
    }
    expect(strikeWith('kettletoad', 2, 0.2).foe.missT).toBeGreaterThan(2);
    const held = arena('fernhop', 3);
    press(held.h, hold('fernhop'));
    held.foe.stunT = 0;
    held.foe.rootImmune = false;
    release(held.h, CHARGED.fernhop.airtime + 0.1);
    expect(held.foe.stunT).toBeGreaterThan(TUNING.charge.stagger);
  });

  it('is cleared away with the run', () => {
    const { h } = arena('foldwing', 3);
    press(h, hold('foldwing'));
    release(h, 0.1);
    expect(h.game.blows.length).toBeGreaterThan(0);
    h.game.resetRun(3);
    expect(h.game.blows).toHaveLength(0);
  });

  it('reaches as far as it says', () => {
    const at = (id: PlayableId, distance: number): number => {
      const { h } = arena(id, distance);
      press(h, 1.4);
      release(h);
      return charged(h);
    };
    expect(at('cometPup', 8)).toBeGreaterThan(0);
    expect(at('cometPup', 12)).toBe(0);
    expect(at('rippleDrake', 4.5)).toBeGreaterThan(0);
    expect(at('rippleDrake', 8)).toBe(0);
    expect(at('cinderKit', 6)).toBeGreaterThan(0);
  });

  it('leaves fire, or water, but no word to the stage of water landing', () => {
    const fire = arena('cinderKit', 3);
    press(fire.h, 1.4);
    release(fire.h);
    expect(fire.h.game.world.sampleSurface(fire.hero.x, fire.hero.z).burning).toBeGreaterThan(0);

    const wave = arena('rippleDrake', 3);
    let told = 0;
    wave.h.game.rule = { reset() {}, update() {}, onSoak: () => void told++ };
    press(wave.h, 1.4);
    release(wave.h);
    expect(told).toBe(0);
  });

  it('is not simply better than tapping against one foe', () => {
    for (const id of CHARGERS) {
      const dps = (charge: boolean): number => {
        const { h, foe } = arena(id, 1.8, charge ? 'charge' : 'chain');
        const from = foe.hp;
        const spot = { x: foe.x, z: foe.z };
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
        }
        return (from - foe.hp) / 20;
      };
      const [tap, hold] = [dps(false), dps(true)];
      // The heavy ones charge for longer and risk more; they get more for it.
      const most = [1.3, 1.45, 1.7][HEROES[id].charged.grit - 1]!;
      expect(hold / tap, `${id} ${hold.toFixed(1)} vs ${tap.toFixed(1)}`).toBeLessThan(most);
      expect(hold / tap, `${id} ${hold.toFixed(1)} vs ${tap.toFixed(1)}`).toBeGreaterThan(0.7);
    }
  });
});
