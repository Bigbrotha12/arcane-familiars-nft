import { describe, expect, it } from 'vitest';
import { makeGame, step } from './helpers.ts';

describe('walk-near crystal pickups', () => {
  it('breaks a needed heal crystal within 1.8 m and its drop flies in quickly', () => {
    const h = makeGame();
    const hero = h.game.activeHero();
    const c = h.game.crystals.find((x) => x.kind === 'heal' && x.islet === 0)!;
    for (const hh of h.game.heroes) hh.hp = 40;
    hero.x = c.x + 1.2;
    hero.z = c.z;
    h.game.stepFixed(1 / 60);
    expect(c.alive).toBe(false);
    expect(h.game.drops.length).toBe(1);
    step(h.game, 0.3);
    expect(h.game.drops.length).toBe(0);
    expect(hero.hp).toBeCloseTo(60, 1);
  });

  it('leaves an unneeded crystal alone and shows its label once per approach', () => {
    const h = makeGame();
    const hero = h.game.activeHero();
    const heal = h.game.crystals.find((x) => x.kind === 'heal' && x.islet === 0)!;
    for (const hh of h.game.heroes) hh.hp = hh.maxHp;
    hero.x = heal.x + 1.0;
    hero.z = heal.z;
    h.game.stepFixed(1 / 60);
    expect(heal.alive).toBe(true);
    expect(h.vfx.stats.lastNumber).toBe('Full health');
    const numbers = h.vfx.stats.numbers;
    step(h.game, 0.4);
    expect(h.vfx.stats.numbers).toBe(numbers);
    expect(heal.alive).toBe(true);
    // walking away and approaching again may note it once more
    const far = h.game.crystals.find((x) => x.islet === 0 && x.id !== heal.id)!;
    hero.x = far.x + 8;
    hero.z = far.z + 8;
    h.game.stepFixed(1 / 60);
    hero.x = heal.x + 1.0;
    hero.z = heal.z;
    h.game.stepFixed(1 / 60);
    expect(h.vfx.stats.numbers).toBe(numbers + 1);
    expect(h.vfx.stats.lastNumber).toBe('Full health');
  });

  it('only auto-collects motes while Q or E is cooling down, with its own label when ready', () => {
    const h = makeGame();
    const hero = h.game.activeHero();
    const mote = h.game.crystals.find((x) => x.kind === 'mote' && x.islet === 0)!;
    hero.x = mote.x + 1.0;
    hero.z = mote.z;
    hero.cooldowns.q = 0;
    hero.cooldowns.e = 0;
    h.game.stepFixed(1 / 60);
    expect(mote.alive).toBe(true);
    expect(h.vfx.stats.lastNumber).toBe('Abilities ready');
    const numbers = h.vfx.stats.numbers;
    hero.cooldowns.q = 3;
    h.game.stepFixed(1 / 60);
    expect(mote.alive).toBe(false);
    step(h.game, 0.3);
    expect(h.game.drops.length).toBe(0);
    expect(hero.cooldowns.q).toBeLessThan(0.5);
    expect(hero.cooldowns.q).toBeGreaterThan(0.05);
    expect(h.vfx.stats.numbers).toBe(numbers);
  });

  it('still breaks when hit, keeps flying drops forever instead of timing them out, and collects on arrival', () => {
    const h = makeGame();
    const hero = h.game.activeHero();
    const c = h.game.crystals.find((x) => x.kind === 'heal' && x.islet === 0)!;
    for (const hh of h.game.heroes) hh.hp = hh.maxHp;
    h.game.damageCrystalsAt(c.x, c.z, 0.5, 100);
    expect(c.alive).toBe(false);
    expect(h.game.drops.length).toBe(1);
    hero.x = 1000;
    hero.z = 1000;
    for (let i = 0; i < 80; i++) h.game.updateHazardsAndPickups(0.1);
    expect(h.game.drops.length).toBe(1);
    const d = h.game.drops[0]!;
    hero.x = d.x + 0.2;
    hero.z = d.z;
    h.game.updateHazardsAndPickups(0.1);
    expect(h.game.drops.length).toBe(0);
  });
});
