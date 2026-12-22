import { describe, expect, it } from 'vitest';
import { makeGame, addDummyEnemy, hitEnemy, spawnDummyAt, step } from './helpers.ts';
import { TUNING } from '../tuning.ts';

function moveEnemyTo(enemy: import('../entities.ts').EnemyState, x: number, z: number) {
  enemy.x = x;
  enemy.z = z;
  enemy.prevX = x;
  enemy.prevZ = z;
}

describe('taming', () => {
  it('waver triggers once below 30% HP and lasts 5 s', () => {
    const h = makeGame();
    const e = addDummyEnemy(h, 'fernhop');
    // keep it from being stunned by our test setup
    e.state = 'circle';
    e.stunT = 0;
    e.attackCd = 999;
    hitEnemy(h, e, 'fire', 60);
    expect(e.wavering).toBe(false);
    hitEnemy(h, e, 'fire', 6); // hp 24 / 90 = 0.27
    expect(e.wavering).toBe(true);
    expect(e.state).toBe('waver');
    expect(e.waverT).toBeCloseTo(TUNING.enemies.waverDuration, 1);
    expect(h.game.tutorialFlags.tamed).toBe(false);
    // after 5 s it fights on
    step(h.game, 5.1);
    expect(e.wavering).toBe(false);
    // should not waver a second time
    hitEnemy(h, e, 'fire', 3);
    expect(e.wavering).toBe(false);
  });

  it('holding F within 3 m for 1.1 s purifies, heals 12 and grants an assist', () => {
    const h = makeGame();
    const e = addDummyEnemy(h, 'fernhop');
    e.state = 'circle';
    e.stunT = 0;
    e.attackCd = 999;
    hitEnemy(h, e, 'fire', 70);
    expect(e.wavering).toBe(true);
    const hero = h.game.activeHero();
    hero.hp = 50;
    moveEnemyTo(e, hero.x + 1.5, hero.z);
    h.frame.tameHeld = true;
    h.game.stepFixed(1 / 60);
    expect(e.tameProgress).toBeGreaterThan(0);
    expect(h.game.tameTarget).toBe(e);
    step(h.game, 1.2);
    expect(h.game.enemies.includes(e)).toBe(false);
    expect(h.game.assists.length).toBe(1);
    expect(h.game.assists[0].wild).toBe('fernhop');
    expect(h.game.stats.tamed).toEqual(['fernhop']);
    expect(h.game.tutorialFlags.tamed).toBe(true);
    expect(hero.hp).toBe(50 + 12);
    expect(h.game.events.some((ev) => ev.type === 'tamed' && ev.wild === 'fernhop')).toBe(true);
    expect(h.game.gone.some((g) => g.wild === 'fernhop' && g.kind === 'tamed')).toBe(true);
    const before = h.vfx.stats.burstNames.get('tameBurst') ?? 0;
    expect(before).toBeGreaterThan(0);
  });

  it('taming progress resets when F is released or the hero leaves range', () => {
    const h = makeGame();
    const e = addDummyEnemy(h, 'fernhop');
    e.state = 'circle';
    e.stunT = 0;
    e.attackCd = 999;
    hitEnemy(h, e, 'fire', 70);
    const hero = h.game.activeHero();
    moveEnemyTo(e, hero.x + 1.5, hero.z);
    h.frame.tameHeld = true;
    step(h.game, 0.5);
    expect(e.tameProgress).toBeGreaterThan(0.3);
    h.frame.tameHeld = false;
    step(h.game, 0.2);
    expect(e.tameProgress).toBe(0);
    h.frame.tameHeld = true;
    step(h.game, 0.5);
    moveEnemyTo(e, hero.x + 6, hero.z);
    step(h.game, 0.1);
    expect(e.tameProgress).toBe(0);
    expect(h.game.enemies.includes(e)).toBe(true);
  });

  it('newest assist replaces the old one, Kindred keeps two slots', () => {
    const h = makeGame();
    h.game.addAssist('fernhop');
    expect(h.game.assists.map((a) => a.wild)).toEqual(['fernhop']);
    h.game.addAssist('zephyrPip');
    expect(h.game.assists.map((a) => a.wild)).toEqual(['zephyrPip']);
    h.game.giveBoon('kindred');
    h.game.addAssist('honeyguard');
    expect(h.game.assists.map((a) => a.wild)).toEqual(['zephyrPip', 'honeyguard']);
    h.game.addAssist('fernhop');
    expect(h.game.assists.map((a) => a.wild)).toEqual(['honeyguard', 'fernhop']);
  });

  it('without Kindred a second tame of the same kind only levels the ally up', () => {
    const h = makeGame();
    h.game.addAssist('fernhop');
    h.game.addAssist('fernhop');
    expect(h.game.assists.map((a) => a.wild)).toEqual(['fernhop']);
    expect(h.game.assists[0].level).toBe(2);
    expect(h.game.boonProcCount('kindred')).toBe(0);
  });

  it('Kindred adds same-kind allies on free opposite sides and keeps them apart', () => {
    const h = makeGame();
    h.game.giveBoon('kindred');
    const a = h.game.addAssist('fernhop');
    expect(h.game.assists).toHaveLength(1);
    expect(h.game.boonProcCount('kindred')).toBe(0);
    const b = h.game.addAssist('fernhop');
    expect(h.game.assists).toHaveLength(2);
    expect(h.game.assists.map((x) => x.wild)).toEqual(['fernhop', 'fernhop']);
    expect(h.game.assists.map((x) => x.level)).toEqual([1, 1]);
    expect(a).not.toBe(b);
    expect(Math.sign(a.orbit)).toBe(-Math.sign(b.orbit));
    expect(Math.abs(a.orbit)).toBeCloseTo(2.4, 5);
    expect(Math.abs(b.orbit)).toBeCloseTo(2.4, 5);
    expect(h.game.boonProcCount('kindred')).toBe(1);
    a.x = 1;
    a.z = 1;
    b.x = 1;
    b.z = 1;
    step(h.game, 0.05);
    expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThan(1.1);
  });

  it('Kindred with full slots levels the lowest same kind, does nothing at max, and alternates sides on replacement', () => {
    const h = makeGame();
    h.game.giveBoon('kindred');
    h.game.addAssist('fernhop');
    h.game.addAssist('fernhop');
    const lvls = () =>
      h.game.assists
        .map((x) => x.level)
        .sort()
        .join(',');
    h.game.addAssist('fernhop');
    expect(h.game.assists).toHaveLength(2);
    expect(lvls()).toBe('1,2');
    expect(h.game.boonProcCount('kindred')).toBe(1);
    h.game.addAssist('fernhop');
    expect(lvls()).toBe('2,2');
    h.game.addAssist('fernhop');
    expect(lvls()).toBe('2,3');
    h.game.addAssist('fernhop');
    expect(lvls()).toBe('3,3');
    const before = h.game.assists.map((x) => `${x.id}:${x.level}`).join('|');
    h.game.addAssist('fernhop');
    expect(h.game.assists.map((x) => `${x.id}:${x.level}`).join('|')).toBe(before);
    expect(h.game.assists).toHaveLength(2);
    expect(h.game.boonProcCount('kindred')).toBe(1);

    h.game.addAssist('honeyguard');
    expect(h.game.assists.map((x) => x.wild)).toEqual(['fernhop', 'honeyguard']);
    expect(Math.sign(h.game.assists[0].orbit)).toBe(-Math.sign(h.game.assists[1].orbit));
    expect(h.game.boonProcCount('kindred')).toBe(2);
    h.game.addAssist('zephyrPip');
    expect(h.game.assists.map((x) => x.wild)).toEqual(['honeyguard', 'zephyrPip']);
    expect(Math.sign(h.game.assists[0].orbit)).toBe(-Math.sign(h.game.assists[1].orbit));
    expect(h.game.boonProcCount('kindred')).toBe(3);
  });

  it('Kindred still adds a same-kind second ally after moving to the next islet', () => {
    const h = makeGame();
    h.game.giveBoon('kindred');
    h.game.addAssist('fernhop');
    h.game.prepareIsletCombat(2);
    h.game.addAssist('fernhop');
    expect(h.game.assists.map((x) => x.wild)).toEqual(['fernhop', 'fernhop']);
    expect(h.game.assists.map((x) => x.level)).toEqual([1, 1]);
    expect(Math.sign(h.game.assists[0].orbit)).toBe(-Math.sign(h.game.assists[1].orbit));
    expect(h.game.boonProcCount('kindred')).toBe(1);
  });

  it('defeating a wavering familiar gives no assist or tame credit', () => {
    const h = makeGame();
    const e = addDummyEnemy(h, 'fernhop');
    e.state = 'circle';
    e.stunT = 0;
    hitEnemy(h, e, 'fire', 70);
    expect(e.wavering).toBe(true);
    hitEnemy(h, e, 'fire', 100);
    expect(h.game.assists.length).toBe(0);
    expect(h.game.stats.tamed).toEqual([]);
    expect(h.game.stats.defeated).toBe(1);
  });

  it('assists follow and attack nearby enemies', () => {
    const h = makeGame();
    const hero = h.game.activeHero();
    hero.x = 0;
    hero.z = 0;
    const e = spawnDummyAt(h, 'fernhop', 3, 0);
    e.hp = 55;
    e.maxHp = 55;
    e.wavering = false;
    e.waverUsed = true;
    h.game.addAssist('fernhop');
    const assist = h.game.assists[0];
    assist.x = 2.0;
    assist.z = 0;
    step(h.game, 2.0);
    expect(e.hp).toBeLessThan(55);
    expect(assist.x).not.toBe(2.0);
  });

  it('Honeyguard assist taunts and slams', () => {
    const h = makeGame();
    const hero = h.game.activeHero();
    hero.x = 0;
    hero.z = 0;
    const e = spawnDummyAt(h, 'honeyguard', 2.5, 0);
    e.hp = 170;
    e.maxHp = 170;
    e.waverUsed = true;
    e.state = 'circle';
    e.stunT = 0;
    e.attackCd = 999;
    h.game.addAssist('honeyguard');
    const assist = h.game.assists[0];
    assist.x = 1.5;
    assist.z = 0;
    assist.attackCd = 0;
    h.game.stepFixed(1 / 60);
    expect(assist.lungeT).toBeGreaterThan(0);
    expect(e.hp).toBe(170);
    step(h.game, 0.2);
    expect(e.hp).toBeLessThan(170);
    expect(e.aiT).toBeGreaterThan(0);
  });
});
