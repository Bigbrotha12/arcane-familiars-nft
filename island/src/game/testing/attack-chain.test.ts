import { describe, expect, it } from 'vitest';
import type { PlayableId } from '../../core/contracts.ts';
import { FIXED_DT, HEROES, TUNING, dodgeRecharge } from '../tuning.ts';
import { makeGame, spawnDummyAt } from './helpers.ts';

const IDS = Object.keys(HEROES) as PlayableId[];
const TWO_STEPS: readonly PlayableId[] = ['quillcoil', 'glyphstone'];

interface Swing {
  step: number;
  t: number;
  heavy: boolean;
}

/** Holds attack and notes when each attack starts. */
function hold(h: ReturnType<typeof makeGame>, seconds: number, between?: (swings: Swing[]) => void): Swing[] {
  const swings: Swing[] = [];
  let last = 0;
  h.frame.autoAim = true;
  h.frame.attackHeld = true;
  for (let t = 0; t < seconds; t += FIXED_DT) {
    h.game.stepFixed(FIXED_DT);
    const hero = h.game.activeHero();
    if (hero.attackCastId !== last) {
      last = hero.attackCastId;
      swings.push({ step: hero.attackStep, t, heavy: hero.attackHeavy });
    }
    between?.(swings);
  }
  return swings;
}

function withFoe(id: PlayableId, distance: number) {
  const h = makeGame(5, 0, [id]);
  const hero = h.game.activeHero();
  const foe = spawnDummyAt(
    h,
    'fernhop',
    hero.x + Math.sin(hero.yaw) * distance,
    hero.z + Math.cos(hero.yaw) * distance
  );
  return { h, hero, foe };
}

describe('attack chains', () => {
  it('gives every familiar two or three steps that hit harder each time', () => {
    for (const id of IDS) {
      const def = HEROES[id];
      const last = def.combo.length - 1;
      expect(last, id).toBe(TWO_STEPS.includes(id) ? 1 : 2);
      const power = def.combo.map((s) =>
        def.melee ? s.damage : (s.boltMul ?? 1) * (def.darts ? (s.darts ?? def.darts.count) : 1)
      );
      for (let i = 1; i < last; i++) expect(power[i]!, id).toBeGreaterThan(power[i - 1]!);
      expect(power[last]!, id).toBeGreaterThan(power[last - 1]! * (last === 1 ? 1.4 : 1.5));
      expect(def.combo[last]!.chain, id).toBeUndefined();
      for (const s of def.combo.slice(0, last)) expect(s.chain!, id).toBeLessThan(s.recovery / 2);
    }
  });

  it.each(IDS)('%s chains its steps on hits, with the long pause only after the last', (id) => {
    const { h, foe } = withFoe(id, 2);
    const swings = hold(h, 6, () => (foe.hp = foe.maxHp));
    const steps = HEROES[id].combo.length;
    const last = steps - 1;
    expect(swings.slice(0, 7).map((s) => s.step)).toEqual([0, 1, 2, 3, 4, 5, 6].map((i) => i % steps));
    expect(swings.slice(0, steps).map((s) => s.heavy)).toEqual(HEROES[id].combo.map((_, i) => i === last));
    const gap = (i: number): number => swings[i + 1]!.t - swings[i]!.t;
    for (let i = 0; i < last; i++) expect(gap(last)).toBeGreaterThan(gap(i) * 1.5);
  });

  it.each(IDS)('%s never gets past the first step in thin air, and waits the full pause', (id) => {
    const h = makeGame(5, 0, [id]);
    const swings = hold(h, 4);
    expect(swings.length).toBeGreaterThan(3);
    expect(swings.every((s) => s.step === 0)).toBe(true);
    const c = HEROES[id].combo[0]!;
    expect(swings[1]!.t - swings[0]!.t).toBeGreaterThan(c.windup + c.active + c.recovery * 0.75);
  });

  it('starts over when the second hit misses', () => {
    const { h, foe } = withFoe('cinderKit', 1.5);
    const swings = hold(h, 2, (s) => {
      if (s.length === 2) foe.x += 60;
    });
    expect(swings.slice(0, 3).map((s) => s.step)).toEqual([0, 1, 0]);
  });

  it('forgets the chain when the player stops pressing for a while', () => {
    const { h, hero } = withFoe('cinderKit', 1.5);
    hold(h, 0.1);
    h.frame.attackHeld = false;
    for (let t = 0; t < 0.6; t += FIXED_DT) h.game.stepFixed(FIXED_DT);
    expect(hero.attacking).toBe(false);
    expect(hero.attackStep).toBe(1);
    for (let t = 0; t < TUNING.attackChainWindow; t += FIXED_DT) h.game.stepFixed(FIXED_DT);
    expect(hero.attackStep).toBe(0);
  });

  it('runs at the foe on the finisher instead of jumping there', () => {
    const { h, hero, foe } = withFoe('cinderKit', 4);
    hero.attackStep = 2;
    const from = { x: hero.x, z: hero.z };
    let longest = 0;
    let px = hero.x;
    let pz = hero.z;
    hold(h, 0.3, () => {
      longest = Math.max(longest, Math.hypot(hero.x - px, hero.z - pz));
      px = hero.x;
      pz = hero.z;
    });
    expect(Math.hypot(hero.x - from.x, hero.z - from.z)).toBeGreaterThan(2);
    expect(longest).toBeLessThan(0.6);
    expect(foe.hp).toBeLessThan(foe.maxHp);
  });
});

describe('dodge recharge', () => {
  it('follows the speed of the familiar', () => {
    const bySpeed = [...IDS].sort((a, b) => HEROES[a].speed - HEROES[b].speed);
    for (let i = 1; i < bySpeed.length; i++) {
      expect(dodgeRecharge(HEROES[bySpeed[i]!].speed)).toBeLessThanOrEqual(
        dodgeRecharge(HEROES[bySpeed[i - 1]!].speed)
      );
    }
    for (const id of ['mammoss', 'zephyrPip'] as const) {
      const h = makeGame(5, 0, [id]);
      const hero = h.game.activeHero();
      h.frame.dodgePressed = true;
      h.game.stepFixed(FIXED_DT);
      h.frame.dodgePressed = false;
      expect(hero.dodgeCharges).toBe(1);
      let t = 0;
      while (hero.dodgeCharges < 2 && t < 6) {
        h.game.stepFixed(FIXED_DT);
        t += FIXED_DT;
      }
      expect(t).toBeCloseTo(dodgeRecharge(hero.speed), 1);
    }
  });
});

describe('next familiar', () => {
  const press = (h: ReturnType<typeof makeGame>): void => {
    h.frame.swapPressed = true;
    h.game.stepFixed(FIXED_DT);
    h.frame.swapPressed = false;
  };
  const wait = (h: ReturnType<typeof makeGame>, s: number): void => {
    for (let t = 0; t < s; t += FIXED_DT) h.game.stepFixed(FIXED_DT);
  };

  it('swaps once on a double press, and again once the press is deliberate', () => {
    const h = makeGame(5, 0);
    press(h);
    expect(h.game.activeIndex).toBe(1);
    wait(h, 0.15);
    press(h);
    wait(h, 0.5);
    expect(h.game.activeIndex).toBe(1);
    press(h);
    expect(h.game.activeIndex).toBe(2);
  });

  it('still picks a familiar by its number right after a swap', () => {
    const h = makeGame(5, 0);
    press(h);
    wait(h, 0.1);
    h.frame.pickHero = 2;
    h.game.stepFixed(FIXED_DT);
    expect(h.game.activeIndex).toBe(2);
  });
});
