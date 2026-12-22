import { describe, expect, it } from 'vitest';
import { makeGame, addDummyEnemy, spawnDummyAt, hitEnemy, step } from './helpers.ts';
import { TUNING } from '../tuning.ts';
import { damageEnemy, damageHero } from '../combat.ts';

describe('element marks and reactions', () => {
  it('marks on a hero hit and refreshes for the same element', () => {
    const h = makeGame();
    const e = addDummyEnemy(h);
    const hpBefore = e.hp;
    hitEnemy(h, e, 'fire', 10);
    expect(e.mark).toBe('fire');
    expect(e.markT).toBeCloseTo(TUNING.markDuration, 1);
    expect(e.hp).toBe(hpBefore - 10);
    expect(h.game.stats.reactions).toBe(0);
    hitEnemy(h, e, 'fire', 10);
    expect(e.mark).toBe('fire');
    expect(h.game.stats.reactions).toBe(0);
  });

  it('fire + water triggers Steam Burst: area damage, slow and miss', () => {
    const h = makeGame();
    const e = addDummyEnemy(h, 'honeyguard', 3, 0);
    const near = addDummyEnemy(h, 'fernhop', 4.5, 0);
    near.stunT = 999; near.graceT = 0; near.state = 'stunned';
    hitEnemy(h, e, 'fire', 5);
    const hpNear = near.hp;
    const hpBefore = e.hp;
    hitEnemy(h, e, 'water', 5);
    expect(h.game.stats.reactions).toBe(1);
    expect(h.game.tutorialFlags.reacted).toBe(true);
    expect(near.hp).toBeLessThan(hpNear);
    expect(e.slowT).toBeGreaterThan(0);
    expect(e.slowFactor).toBeLessThan(1);
    expect(e.missT).toBeGreaterThan(0);
    expect(h.vfx.stats.burstNames.get('steam')).toBeGreaterThan(0);
    expect(e.hp).toBeLessThan(hpBefore - 5);
    expect(e.mark).toBe('water');
  });

  it('water + light triggers Prism Arc chaining to 4 enemies total', () => {
    const h = makeGame();
    const enemies = [];
    for (let i = 0; i < 6; i++) {
      const e = addDummyEnemy(h, 'fernhop', 3 + i * 0.8, 0);
      e.hp = 200; e.maxHp = 200; e.waverUsed = true;
      enemies.push(e);
    }
    hitEnemy(h, enemies[0], 'water', 5);
    hitEnemy(h, enemies[0], 'light', 5);
    expect(h.game.stats.reactions).toBe(1);
    const damaged = enemies.filter((e) => e.hp < 195).length;
    expect(damaged).toBe(4);
    // supercell chains twice more
    const h2 = makeGame();
    h2.game.giveBoon('supercell');
    const enemies2 = [];
    for (let i = 0; i < 8; i++) {
      const e = addDummyEnemy(h2, 'fernhop', 3 + i * 0.75, 0);
      e.hp = 200; e.maxHp = 200; e.waverUsed = true;
      enemies2.push(e);
    }
    hitEnemy(h2, enemies2[0], 'water', 5);
    hitEnemy(h2, enemies2[0], 'light', 5);
    const damaged2 = enemies2.filter((e) => e.hp < 195).length;
    expect(damaged2).toBeGreaterThan(damaged);
    expect(damaged2).toBeGreaterThanOrEqual(6);
  });

  it('fire + light triggers Solar Flare with heavy damage and stagger', () => {
    const h = makeGame();
    const e = addDummyEnemy(h, 'honeyguard', 4, 0);
    e.hp = 300; e.maxHp = 320;
    hitEnemy(h, e, 'fire', 5);
    const hpBefore = e.hp;
    hitEnemy(h, e, 'light', 5);
    expect(h.game.stats.reactions).toBe(1);
    expect(hpBefore - e.hp).toBeGreaterThan(45);
    expect(e.state).toBe('stunned');
    expect(h.vfx.stats.burstNames.get('solarFlare')).toBeGreaterThan(0);
  });

  it('mark expires after 5 seconds', () => {
    const h = makeGame();
    const e = addDummyEnemy(h);
    hitEnemy(h, e, 'fire', 5);
    expect(e.mark).toBe('fire');
    step(h.game, 4.8);
    expect(e.mark).toBe('fire');
    step(h.game, 0.4);
    expect(e.mark).toBeNull();
  });

  it('hitting a marked enemy with a different element consumes the old mark and applies the new one', () => {
    const h = makeGame();
    const e = addDummyEnemy(h, 'honeyguard', 4, 0);
    e.hp = 170;
    hitEnemy(h, e, 'fire', 5);
    hitEnemy(h, e, 'water', 5);
    expect(e.mark).toBe('water');
    expect(h.game.stats.reactions).toBe(1);
  });

  it('fire meeting a puddle turns it to steam and damages nearby enemies', () => {
    const h = makeGame();
    const e = addDummyEnemy(h, 'honeyguard', 4, 0);
    e.hp = 170; e.maxHp = 170; e.x = 2.5; e.z = 0;
    h.game.addPuddle(2, 0, 2);
    expect(h.world.sampleSurface(2, 0).wet).toBeGreaterThan(0);
    h.game.addFire(2, 0, 1.5, 3, 8, 'burn');
    expect(h.world.sampleSurface(2, 0).wet).toBeGreaterThan(0);
    expect(h.game.stats.reactions).toBeGreaterThan(0);
    expect(e.hp).toBeLessThan(170);
  });

  it('light projectiles electrify puddles they pass over', () => {
    const h = makeGame();
    h.game.setActiveHero(1, true, false);
    const hero = h.game.activeHero();
    hero.x = 0; hero.z = 4;
    h.game.addPuddle(0, 1.5, 1.6);
    h.frame.aimX = 0; h.frame.aimZ = -1;
    h.frame.attackPressed = true;
    h.game.stepFixed(1 / 60);
    h.frame.attackPressed = false;
    step(h.game, 0.7);
    expect(h.world.sampleSurface(0, 1.5).charged).toBeGreaterThan(0);
  });
});

describe('hero combat feel', () => {
  it('perfect dodge grants slow motion and a crit on the next hit', () => {
    const h = makeGame();
    const hero = h.game.activeHero();
    const enemy = addDummyEnemy(h);
    h.frame.moveX = 1;
    h.frame.dodgePressed = true;
    h.game.stepFixed(1 / 60);
    expect(hero.dodgeActive).toBe(true);
    expect(hero.dodgeT).toBeLessThanOrEqual(TUNING.dodge.perfectWindow);
    const res = damageHero(h.game, hero, 20, 'test');
    expect(res).toBe('perfect');
    expect(h.game.slowmoT).toBeGreaterThan(0);
    expect(h.game.nextCrit).toBe(true);
    expect(hero.hp).toBe(hero.maxHp);
    const before = enemy.hp;
    hitEnemy(h, enemy, 'fire', 10);
    expect(before - enemy.hp).toBeGreaterThan(10);
    expect(h.game.nextCrit).toBe(false);
  });

  it('dodge i-frames last 0.22 s and normal dodge does not grant a crit', () => {
    const h = makeGame();
    const hero = h.game.activeHero();
    h.frame.moveX = 1;
    h.frame.dodgePressed = true;
    h.game.stepFixed(1 / 60);
    h.frame.dodgePressed = false;
    // advance to 0.18s into dodge (still inside i-frames, past perfect window)
    step(h.game, 0.17);
    expect(hero.dodgeActive).toBe(true);
    const res = damageHero(h.game, hero, 20, 'test');
    expect(res).toBe('dodged');
    expect(h.game.nextCrit).toBe(false);
    expect(hero.hp).toBe(hero.maxHp);
    step(h.game, 0.2);
    expect(hero.dodgeActive).toBe(false);
    const res2 = damageHero(h.game, hero, 20, 'test');
    expect(res2).toBe('hit');
    expect(hero.hp).toBe(hero.maxHp - 20);
  });

  it('dodge has 2 charges and recharges in 0.7 s each', () => {
    const h = makeGame();
    const hero = h.game.activeHero();
    h.frame.moveX = 1;
    h.frame.dodgePressed = true;
    h.game.stepFixed(1 / 60);
    h.frame.dodgePressed = false;
    expect(hero.dodgeCharges).toBe(1);
    // wait for dodge to end, then second dodge
    step(h.game, 0.35);
    h.frame.dodgePressed = true;
    h.game.stepFixed(1 / 60);
    h.frame.dodgePressed = false;
    expect(hero.dodgeCharges).toBe(0);
    step(h.game, 0.35);
    expect(hero.dodgeCharges).toBe(1);
    step(h.game, 0.75);
    expect(hero.dodgeCharges).toBe(2);
  });

  it('hurt grants 0.6 s mercy invulnerability and resets combo timer after 3 s', () => {
    const h = makeGame();
    const hero = h.game.activeHero();
    const enemy = addDummyEnemy(h);
    expect(damageHero(h.game, hero, 15, 'test')).toBe('hit');
    expect(hero.invuln).toBeCloseTo(0.6, 2);
    expect(damageHero(h.game, hero, 15, 'test')).toBe('immune');
    step(h.game, 0.65);
    hitEnemy(h, enemy, 'fire', 5);
    expect(h.game.combo).toBeGreaterThan(0);
    step(h.game, 2.9);
    expect(h.game.combo).toBeGreaterThan(0);
    step(h.game, 0.2);
    expect(h.game.combo).toBe(0);
  });

  it('attacks lunge toward the nearest enemy within 40 degrees of aim', () => {
    const h = makeGame();
    const hero = h.game.activeHero();
    hero.x = 0; hero.z = 0; hero.prevX = 0; hero.prevZ = 0;
    const enemy = spawnDummyAt(h, 'fernhop', 0, -2.5);
    const startDist = Math.hypot(enemy.x - hero.x, enemy.z - hero.z);
    h.frame.aimX = 0; h.frame.aimZ = -1; h.frame.attackPressed = true;
    h.frame.cursorX = 0; h.frame.cursorZ = -3;
    h.game.stepFixed(1 / 60);
    h.frame.attackPressed = false;
    expect(hero.attacking).toBe(true);
    const newDist = Math.hypot(enemy.x - hero.x, enemy.z - hero.z);
    expect(newDist).toBeLessThan(startDist);
    // strike lands shortly after windup
    step(h.game, 0.36);
    expect(enemy.hp).toBeLessThan(enemy.maxHp);
    expect(enemy.mark).toBe('fire');
  });

  it('does not lunge toward enemies outside the 40 degree cone', () => {
    const h = makeGame();
    const hero = h.game.activeHero();
    hero.x = 0; hero.z = 0;
    const enemy = spawnDummyAt(h, 'fernhop', 2.5, 0);
    h.frame.aimX = 0; h.frame.aimZ = -1; h.frame.attackPressed = true;
    h.game.stepFixed(1 / 60);
    h.frame.attackPressed = false;
    expect(hero.attacking).toBe(true);
    expect(Math.hypot(enemy.x - hero.x, enemy.z - hero.z)).toBeCloseTo(2.5, 1);
    expect(enemy.hp).toBe(enemy.maxHp);
  });

  it('renders attack interpolation data and animation events', () => {
    const h = makeGame();
    const hero = h.game.activeHero();
    h.frame.attackPressed = true;
    h.game.stepFixed(1 / 60);
    expect(hero.anim.seq).toBeGreaterThan(0);
    expect(hero.anim.name).toBe('attack1');
  });

  it('swapping triggers an entry strike, invulnerability and per-familiar cooldown', () => {
    const h = makeGame();
    const enemy = addDummyEnemy(h, 'honeyguard', 4, 0);
    h.game.placeAtIslet(0);
    const startHero = h.game.activeHero();
    const target = h.game.heroes[1];
    // place enemy near hero
    enemy.x = startHero.x + 1.5; enemy.z = startHero.z;
    enemy.graceT = 0; enemy.state = 'stunned'; enemy.stunT = 999; enemy.hp = 170;
    h.frame.pickHero = 1;
    h.game.stepFixed(1 / 60);
    expect(h.game.activeIndex).toBe(1);
    expect(target.active).toBe(true);
    expect(target.invuln).toBeGreaterThan(0.3);
    expect(enemy.hp).toBeLessThan(170);
    expect(enemy.mark).toBe('light');
    expect(startHero.cooldowns.swap).toBeCloseTo(TUNING.swap.cooldown, 1);
    expect(target.cooldowns.swap).toBeCloseTo(TUNING.swap.cooldown, 1);
    // cannot immediately swap back to startHero
    h.frame.pickHero = 0;
    h.game.stepFixed(1 / 60);
    expect(h.game.activeIndex).toBe(1);
  });

  it('melee combo chains when attack is held', () => {
    const h = makeGame();
    const hero = h.game.activeHero();
    h.frame.attackHeld = true;
    h.frame.aimX = 0; h.frame.aimZ = -1;
    let maxStepSeen = 0;
    for (let i = 0; i < 90; i++) {
      h.game.stepFixed(1 / 60);
      if (hero.attacking) maxStepSeen = Math.max(maxStepSeen, hero.attackStep);
    }
    expect(maxStepSeen).toBeGreaterThanOrEqual(2);
  });
});
