import { describe, expect, it } from 'vitest';
import { makeGame, addDummyEnemy, spawnDummyAt, hitEnemy } from './helpers.ts';
import { TUNING } from '../tuning.ts';
import { createBot } from '../bot.ts';
import { damageHero } from '../combat.ts';

function tickGame(h: ReturnType<typeof makeGame>, seconds: number): void {
  const n = Math.round(seconds * 60);
  for (let i = 0; i < n; i++) {
    h.game.stepFixed(1 / 60);
    h.world.update(1 / 60, h.game.tmpVec.set(0, 0, 0));
  }
}

describe('pass 2 balance numbers', () => {
  it('uses the requested player damage and enemy HP values', () => {
    expect(TUNING.enemies.fernhop.pounceDamage).toBe(12);
    expect(TUNING.enemies.zephyrPip.dartDamage).toBe(7);
    expect(TUNING.enemies.honeyguard.slamDamage).toBe(22);
    expect(TUNING.enemies.honeyguard.chargeDamage).toBe(26);
    // The stag's health was raised to keep the v3 allies and revives in the win-rate band.
    expect(TUNING.boss.chargeDamage).toBe(40);
    expect(TUNING.boss.stompDamage).toBe(30);
    expect(TUNING.boss.rootsDamage).toBe(26);
    expect(TUNING.boss.stormDamage).toBe(11);
    expect(TUNING.boss.transitionShockDamage).toBe(20);
    expect(TUNING.enemies.fernhop.hp).toBe(90);
    expect(TUNING.enemies.zephyrPip.hp).toBe(70);
    expect(TUNING.enemies.honeyguard.hp).toBe(320);
    expect(TUNING.boss.hp).toBe(5600);
    expect(TUNING.lastStandingThreshold).toBe(0.5);
    expect(TUNING.lastStandingDamageMul).toBe(0.75);
  });

  it('reduces hits by 25% below half HP on the last standing hero', () => {
    const h = makeGame();
    const hero = h.game.activeHero();
    h.game.heroes[1].down = true;
    h.game.heroes[2].down = true;
    hero.hp = 40;
    hero.invuln = 0;
    const res = damageHero(h.game, hero, 20, 'test');
    expect(res).toBe('hit');
    expect(hero.hp).toBe(25); // 20 * 0.75 = 15
    expect(h.game.stats.damageTakenBySource.test).toBe(15);
    hero.invuln = 0;
    hero.hp = 60;
    hero.hp = 60;
    damageHero(h.game, hero, 20, 'test');
    expect(hero.hp).toBe(40);
  });

  it('surface truth: burning and charged ground hurt through the world sample', () => {
    const h = makeGame();
    h.game.crystals.length = 0;
    const hero = h.game.activeHero();
    hero.x = -6;
    hero.z = 0;
    const e = spawnDummyAt(h, 'fernhop', 3, 0);
    e.hp = 90;
    e.maxHp = 90;
    e.graceT = 0;
    e.state = 'stunned';
    e.stunT = 999;
    h.world.ignite(3, 0, 1.5);
    tickGame(h, 0.35);
    expect(h.game.stats.damageBySource.fire ?? 0).toBeGreaterThan(0);
    expect(e.hp).toBeLessThan(90);
    // charged puddle
    const e2 = spawnDummyAt(h, 'honeyguard', -3, 0);
    e2.hp = 320;
    e2.maxHp = 320;
    e2.waverUsed = true;
    e2.graceT = 0;
    e2.state = 'stunned';
    e2.stunT = 999;
    h.game.addPuddle(-3, 0, 2);
    h.world.electrify(-3, 0, 2);
    expect(h.world.sampleSurface(-3, 0).charged).toBeGreaterThan(0.2);
    tickGame(h, 0.35);
    expect(h.game.stats.damageBySource.electrify ?? 0).toBeGreaterThan(0);
    expect(e2.hp).toBeLessThan(320);
    // hero takes a third of surface fire
    h.world.ignite(hero.x, hero.z, 1.5);
    const hp0 = hero.hp;
    tickGame(h, 0.35);
    expect(hero.hp).toBeLessThan(hp0);
    expect(h.game.stats.damageTakenBySource.fire ?? 0).toBeGreaterThan(0);
    expect('fires' in h.game).toBe(false);
    expect('puddles' in h.game).toBe(false);
  });
});

describe('pass 2 taming, crystals and bot', () => {
  it('taming grants invulnerability, heal, Bonded buff and levels up the same assist to 3', () => {
    const h = makeGame();
    const e = addDummyEnemy(h, 'fernhop');
    e.state = 'circle';
    e.stunT = 0;
    e.attackCd = 999;
    hitEnemy(h, e, 'fire', 70);
    expect(e.wavering).toBe(true);
    const hero = h.game.activeHero();
    hero.hp = 50;
    e.x = hero.x + 1.5;
    e.z = hero.z;
    h.frame.tameHeld = true;
    tickGame(h, 1.15);
    expect(h.game.enemies.includes(e)).toBe(false);
    expect(hero.hp).toBe(62);
    expect(hero.invuln).toBeGreaterThan(0.4);
    for (const hh of h.game.heroes) expect(hh.invuln).toBeGreaterThan(0.4);
    expect(h.game.bondedT).toBeGreaterThan(5.5);
    // bonded +25% damage
    const dummy = spawnDummyAt(h, 'fernhop', 5, 5);
    dummy.hp = 200;
    dummy.maxHp = 200;
    dummy.waverUsed = true;
    const before = dummy.hp;
    hitEnemy(h, dummy, 'fire', 20);
    expect(before - dummy.hp).toBeCloseTo(25, 2);
    // bonded cooldowns tick 30% faster
    hero.cooldowns.q = 10;
    h.frame.tameHeld = false;
    tickGame(h, 0.5);
    expect(hero.cooldowns.q).toBeLessThan(9.4);
    expect(hero.cooldowns.q).toBeGreaterThan(9.2);
    // same species assist levels up to 3
    const a1 = h.game.addAssist('zephyrPip');
    expect(a1.level).toBe(1);
    h.game.addAssist('zephyrPip');
    expect(h.game.assists[0].level).toBe(2);
    h.game.addAssist('zephyrPip');
    expect(h.game.assists[0].level).toBe(3);
    h.game.addAssist('zephyrPip');
    expect(h.game.assists[0].level).toBe(3);
    expect(h.game.assists.length).toBe(1);
  });

  it('places 3-5 breakable crystals per islet; heal and mote drops collect', () => {
    const h = makeGame();
    for (let i = 0; i < 5; i++) {
      const list = h.game.crystals.filter((c) => c.islet === i);
      expect(list.length).toBeGreaterThanOrEqual(3);
      expect(list.length).toBeLessThanOrEqual(5);
      expect(list.every((c) => c.alive)).toBe(true);
    }
    const healC = h.game.crystals.find((c) => c.kind === 'heal')!;
    const hero = h.game.activeHero();
    for (const hh of h.game.heroes) hh.hp = 40;
    hero.x = healC.x + 0.2;
    hero.z = healC.z;
    h.game.damageCrystalsAt(healC.x, healC.z, 1, 100);
    expect(healC.alive).toBe(false);
    expect(h.game.drops.length).toBe(1);
    tickGame(h, 0.25);
    expect(h.game.drops.length).toBe(0);
    expect(hero.hp).toBeCloseTo(60, 1);
    for (const hh of h.game.heroes) expect(hh.hp).toBeGreaterThanOrEqual(60);
    for (const hh of h.game.heroes) expect(hh.hp).toBeLessThan(61);
    const moteC = h.game.crystals.find((c) => c.kind === 'mote' && c.alive)!;
    hero.x = moteC.x + 0.2;
    hero.z = moteC.z;
    hero.cooldowns.q = 10;
    hero.cooldowns.e = 10;
    h.game.damageCrystalsAt(moteC.x, moteC.z, 1, 100);
    tickGame(h, 0.25);
    expect(hero.cooldowns.q).toBeLessThan(8.3);
    expect(hero.cooldowns.e).toBeLessThan(8.3);
  });

  it('bot uses human-like reaction, aim error, 60% dodges and 2.5s swap pacing', () => {
    expect(TUNING.bot.aimErrorDeg).toBe(8);
    expect(TUNING.bot.dodgeChance).toBe(0.6);
    expect(TUNING.bot.swapInterval).toBe(2.5);
    expect(TUNING.bot.boonReadTime).toBe(1.5);
    for (let seed = 1; seed <= 30; seed++) {
      const b = createBot(seed);
      expect(b.reactionTime).toBeGreaterThanOrEqual(0.2);
      expect(b.reactionTime).toBeLessThanOrEqual(0.36);
      expect(Math.abs(b.aimError)).toBeLessThanOrEqual((8 * Math.PI) / 180 + 1e-9);
      expect(b.dodgeChance).toBe(0.6);
    }
  });
});
