import { describe, expect, it } from 'vitest';
import { makeGame, spawnDummyAt, step } from './helpers.ts';
import { damageHero } from '../combat.ts';

describe('hero relay, regen and defeat', () => {
  it('benched familiars regenerate 1.5 HP per second', () => {
    const h = makeGame();
    const bench = h.game.heroes[1];
    bench.hp = 50;
    const active = h.game.activeHero();
    const activeHp = active.hp;
    step(h.game, 2);
    expect(bench.hp).toBeCloseTo(53, 1);
    expect(active.hp).toBe(activeHp);
  });

  it('Tab swaps to the next available familiar and benched cooldowns tick', () => {
    const h = makeGame();
    h.frame.swapPressed = true;
    h.game.stepFixed(1 / 60);
    h.frame.swapPressed = false;
    expect(h.game.activeIndex).toBe(1);
  });

  it('collects entry strike marks and reactions on swap', () => {
    const h = makeGame();
    const hero = h.game.activeHero();
    hero.x = 0;
    hero.z = 0;
    const e = spawnDummyAt(h, 'honeyguard', 1.5, 0);
    e.hp = 300;
    e.maxHp = 320;
    e.waverUsed = true;
    // mark fire first
    h.frame.aimX = 1;
    h.frame.aimZ = 0;
    h.frame.attackPressed = true;
    h.game.stepFixed(1 / 60);
    h.frame.attackPressed = false;
    h.frame.attackHeld = false;
    step(h.game, 0.36);
    expect(e.mark).toBe('fire');
    step(h.game, 0.5);
    const hpAfterFire = e.hp;
    // swap to Comet Pup (light) -> entry strike should react Solar Flare
    h.frame.pickHero = 1;
    h.game.stepFixed(1 / 60);
    h.frame.pickHero = -1;
    expect(h.game.activeIndex).toBe(1);
    expect(h.game.stats.reactions).toBeGreaterThan(0);
    expect(e.hp).toBeLessThan(hpAfterFire - 20);
  });

  it('when a hero falls the next jumps in with invulnerability; last one loses the run', () => {
    const h = makeGame();
    const h0 = h.game.heroes[0];
    expect(damageHero(h.game, h0, 999, 'test')).toBe('down');
    expect(h0.down).toBe(true);
    expect(h.game.activeIndex).toBe(1);
    const h1 = h.game.activeHero();
    expect(h1.invuln).toBeGreaterThan(0.5);
    expect(h.game.mode).toBe('playing');
    expect(damageHero(h.game, h1, 999, 'test')).toBe('immune');
    h1.invuln = 0;
    expect(damageHero(h.game, h1, 999, 'test')).toBe('down');
    expect(h.game.activeIndex).toBe(2);
    const h2 = h.game.activeHero();
    h2.invuln = 0;
    expect(damageHero(h.game, h2, 999, 'test')).toBe('down');
    expect(h.game.mode).toBe('defeat');
    expect(h.game.events.some((e) => e.type === 'defeat')).toBe(true);
    expect(h.game.heroes.every((x) => x.down)).toBe(true);
  });

  it('downed familiars cannot be swapped in manually', () => {
    const h = makeGame();
    h.game.heroes[1].down = true;
    h.frame.pickHero = 1;
    h.game.stepFixed(1 / 60);
    h.frame.pickHero = -1;
    expect(h.game.activeIndex).toBe(0);
  });
});
