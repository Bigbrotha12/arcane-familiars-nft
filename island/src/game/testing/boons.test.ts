import { describe, expect, it } from 'vitest';
import { makeGame, addDummyEnemy, hitEnemy, spawnDummyAt, step } from './helpers.ts';
import { BOON_DEFS, BOON_PREFS, TUNING, boonUsefulForTeam } from '../tuning.ts';
import { rollBoonChoices } from '../boons.ts';
import { mulberry32 } from '../util.ts';
import { damageHero } from '../combat.ts';

describe('boon offers', () => {
  it('defines 16 distinct boons with names, descriptions and rarities', () => {
    expect(BOON_DEFS.length).toBe(16);
    const ids = new Set(BOON_DEFS.map((b) => b.id));
    expect(ids.size).toBe(16);
    for (const b of BOON_DEFS) {
      expect(b.name.length).toBeGreaterThan(1);
      expect(b.description.length).toBeGreaterThan(12);
      expect(['common', 'rare', 'epic']).toContain(b.rarity);
    }
    for (const p of BOON_PREFS) expect(ids.has(p)).toBe(true);
  });

  it('offers three distinct weighted boons and never repeats owned or offered ones', () => {
    const rng = mulberry32(42);
    const counts: Record<string, number> = {};
    for (let i = 0; i < 400; i++) {
      const owned = ['wildfire', 'relayRunner'];
      const choices = rollBoonChoices(owned, rng);
      expect(choices.length).toBe(3);
      const ids = choices.map((c) => c.id);
      expect(new Set(ids).size).toBe(3);
      for (const id of ids) {
        expect(owned).not.toContain(id);
        counts[id] = (counts[id] ?? 0) + 1;
      }
    }
    expect(counts.fernhop ?? 0).toBe(0);
    // common boons appear more often than epics
    const common = BOON_DEFS.filter((b) => b.rarity === 'common').reduce((a, b) => a + (counts[b.id] ?? 0), 0);
    const epic = BOON_DEFS.filter((b) => b.rarity === 'epic').reduce((a, b) => a + (counts[b.id] ?? 0), 0);
    expect(common).toBeGreaterThan(epic);
    // eventually every boon can be offered (excluding the permanently owned ones)
    for (const b of BOON_DEFS) {
      if (b.id === 'wildfire' || b.id === 'relayRunner') continue;
      expect(counts[b.id] ?? 0).toBeGreaterThan(0);
    }
  });
});

describe('team-aware boon offers', () => {
  it('never offers starter-kit boons that would do nothing on an all-wild team', () => {
    const rng = mulberry32(99);
    const team = ['fernhop', 'zephyrPip', 'honeyguard'] as const;
    const seen = new Set<string>();
    for (let i = 0; i < 160; i++) {
      const choices = rollBoonChoices([], rng, 3, team);
      expect(choices.length).toBe(3);
      for (const c of choices) {
        expect(boonUsefulForTeam(c.id, team)).toBe(true);
        seen.add(c.id);
      }
    }
    for (const dead of [
      'wildfire',
      'undertow',
      'shootingStars',
      'hearth',
      'cometTail',
      'riptide',
      'steamEngine',
      'supercell',
    ]) {
      expect(seen.has(dead)).toBe(false);
    }
    expect(seen.has('afterimage')).toBe(true);
    expect(seen.has('galeStep')).toBe(true);
    expect(seen.has('relayRunner')).toBe(true);
  });

  it('offers kit boons only when the matching starter is on the team', () => {
    const rng = mulberry32(123);
    const team = ['cinderKit', 'rippleDrake', 'fernhop'] as const;
    const seen = new Set<string>();
    for (let i = 0; i < 240; i++) {
      for (const c of rollBoonChoices([], rng, 3, team)) seen.add(c.id);
    }
    for (const useful of ['wildfire', 'hearth', 'undertow', 'riptide', 'steamEngine', 'afterimage', 'stoneheart']) {
      expect(seen.has(useful)).toBe(true);
    }
    for (const dead of ['supercell', 'shootingStars', 'cometTail']) expect(seen.has(dead)).toBe(false);
  });
});

describe('boon rules', () => {
  it('Relay Runner shortens swap cooldown by 40% and resets dodge charges on swap', () => {
    const h = makeGame();
    h.game.giveBoon('relayRunner');
    const hero = h.game.activeHero();
    const target = h.game.heroes[1];
    hero.dodgeCharges = 0;
    // spend a dodge first to be sure swap resets
    target.dodgeCharges = 0;
    target.dodgeCd = 0.5;
    h.frame.pickHero = 1;
    h.game.stepFixed(1 / 60);
    expect(h.game.activeIndex).toBe(1);
    expect(target.cooldowns.swap).toBeCloseTo(TUNING.swap.cooldown * 0.6, 1);
    expect(target.dodgeCharges).toBe(2);
    expect(target.dodgeCd).toBe(0);
  });

  it('Steam Engine heals the team on Steam Burst', () => {
    const h = makeGame();
    h.game.giveBoon('steamEngine');
    for (const hero of h.game.heroes) hero.hp = 50;
    const e = addDummyEnemy(h, 'honeyguard', 3, 0);
    hitEnemy(h, e, 'fire', 5);
    hitEnemy(h, e, 'water', 5);
    for (const hero of h.game.heroes) expect(hero.hp).toBe(60);
  });

  it('Wildfire ignites ground and nearby enemies when a burning enemy is defeated', () => {
    const h = makeGame();
    h.game.giveBoon('wildfire');
    const a = addDummyEnemy(h, 'fernhop', 3, 0);
    const b = spawnDummyAt(h, 'fernhop', a.x + 2.5, a.z);
    a.burnT = 2;
    a.burnDps = 6;
    const ignitesBefore = h.world.igniteCount;
    hitEnemy(h, a, 'fire', 100);
    expect(a.state).toBe('dead');
    expect(h.world.igniteCount).toBeGreaterThan(ignitesBefore);
    expect(b.burnT).toBeGreaterThan(0);
  });

  it('Undertow makes Tide Rush surge back', () => {
    const h = makeGame();
    h.game.setActiveHero(2, true, false);
    h.game.giveBoon('undertow');
    const hero = h.game.activeHero();
    hero.x = 0;
    hero.z = 4;
    h.frame.aimX = 0;
    h.frame.aimZ = -1;
    h.frame.qPressed = true;
    h.game.stepFixed(1 / 60);
    h.frame.qPressed = false;
    expect(h.game.waves.length).toBe(1);
    expect(h.game.waves[0].phase).toBe('push');
    let sawPull = false;
    for (let i = 0; i < 90; i++) {
      h.game.stepFixed(1 / 60);
      if (h.game.waves[0]?.phase === 'pull') sawPull = true;
    }
    expect(sawPull).toBe(true);
  });

  it('Afterimage leaves an exploding decoy after a dodge', () => {
    const h = makeGame();
    h.game.giveBoon('afterimage');
    const hero = h.game.activeHero();
    hero.x = 0;
    hero.z = 0;
    const e = spawnDummyAt(h, 'honeyguard', 2.2, 0);
    e.hp = 170;
    e.maxHp = 170;
    e.waverUsed = true;
    h.frame.moveX = 1;
    h.frame.dodgePressed = true;
    h.game.stepFixed(1 / 60);
    h.frame.dodgePressed = false;
    expect(h.game.decoys.length).toBe(1);
    const hpBefore = e.hp;
    step(h.game, 0.6);
    expect(e.hp).toBeLessThan(hpBefore);
  });

  it('Shooting Stars drops comets while Star Guard holds', () => {
    const h = makeGame();
    h.game.setActiveHero(1, true, false);
    h.game.giveBoon('shootingStars');
    const hero = h.game.activeHero();
    hero.x = 0;
    hero.z = 4;
    const e = spawnDummyAt(h, 'honeyguard', 3, 4);
    e.hp = 400;
    e.maxHp = 400;
    e.waverUsed = true;
    h.frame.ePressed = true;
    h.game.stepFixed(1 / 60);
    h.frame.ePressed = false;
    expect(h.game.starGuardT).toBeGreaterThan(2);
    const hpBefore = e.hp;
    step(h.game, 1.0);
    expect(e.hp).toBeLessThan(hpBefore);
    expect(h.vfx.stats.burstNames.get('lightBurst') ?? 0).toBeGreaterThan(0);
  });

  it('Hearth leaves a burning ring after Blaze Ring detonates', () => {
    const h = makeGame();
    h.game.giveBoon('hearth');
    h.frame.ePressed = true;
    h.game.stepFixed(1 / 60);
    h.frame.ePressed = false;
    expect(h.game.activeHero().castKind).toBe('blazeRing');
    const before = h.world.igniteCount;
    step(h.game, 0.5);
    expect(h.world.igniteCount - before).toBeGreaterThanOrEqual(10);
  });

  it('Comet Tail scatters delayed star bursts after Comet Dive', () => {
    const h = makeGame();
    h.game.setActiveHero(1, true, false);
    h.game.giveBoon('cometTail');
    const hero = h.game.activeHero();
    hero.x = 0;
    hero.z = 4;
    h.frame.aimX = 0;
    h.frame.aimZ = -1;
    h.frame.cursorX = 0;
    h.frame.cursorZ = 0;
    h.frame.qPressed = true;
    h.game.stepFixed(1 / 60);
    h.frame.qPressed = false;
    expect(hero.leapDur).toBeGreaterThan(0);
    step(h.game, 0.42);
    expect(h.game.strikes.length).toBeGreaterThanOrEqual(2);
  });

  it('Riptide fires a three-bolt fan', () => {
    const h = makeGame();
    h.game.setActiveHero(2, true, false);
    h.game.giveBoon('riptide');
    const hero = h.game.activeHero();
    hero.x = 0;
    hero.z = 4;
    h.frame.aimX = 0;
    h.frame.aimZ = -1;
    h.frame.attackPressed = true;
    h.game.stepFixed(1 / 60);
    h.frame.attackPressed = false;
    h.frame.attackHeld = false;
    step(h.game, 0.44);
    const bolts = h.game.projectiles.filter((p) => p.kind === 'heroBolt');
    expect(bolts.length).toBe(3);
  });

  it('Gale Step releases a wind shockwave on a perfect dodge', () => {
    const h = makeGame();
    h.game.giveBoon('galeStep');
    const hero = h.game.activeHero();
    hero.x = 0;
    hero.z = 0;
    const e = spawnDummyAt(h, 'honeyguard', 2.5, 0);
    e.hp = 170;
    e.maxHp = 170;
    e.waverUsed = true;
    h.frame.moveX = 1;
    h.frame.dodgePressed = true;
    h.game.stepFixed(1 / 60);
    h.frame.dodgePressed = false;
    const res = damageHero(h.game, hero, 10, 'test');
    expect(res).toBe('perfect');
    expect(e.hp).toBeLessThan(170);
  });

  it('Stoneheart survives one lethal hit per arena', () => {
    const h = makeGame();
    h.game.giveBoon('stoneheart');
    h.game.prepareIsletCombat(1);
    const hero = h.game.activeHero();
    const e = spawnDummyAt(h, 'honeyguard', hero.x + 2, hero.z);
    e.hp = 170;
    e.maxHp = 170;
    e.waverUsed = true;
    hero.hp = 10;
    const res = damageHero(h.game, hero, 500, 'test');
    expect(res).toBe('stoneheart');
    expect(hero.hp).toBe(1);
    expect(hero.invuln).toBeGreaterThan(1);
    expect(e.hp).toBeLessThan(170);
    hero.invuln = 0;
    const res2 = damageHero(h.game, hero, 500, 'test');
    expect(res2).not.toBe('stoneheart');
    expect(hero.down).toBe(true);
    // resets next arena
    h.game.prepareIsletCombat(2);
    expect(h.game.stoneheartUsed).toBe(false);
  });

  it('Bramble Pact speeds up assists and increases tame healing', () => {
    const h = makeGame();
    h.game.giveBoon('bramblePact');
    gameSetupTame(h);
    const hero = h.game.activeHero();
    hero.hp = 50;
    const e = addDummyEnemy(h, 'fernhop');
    e.state = 'circle';
    e.stunT = 0;
    e.attackCd = 999;
    hitEnemy(h, e, 'fire', 70);
    e.x = hero.x + 1.5;
    e.z = hero.z;
    h.frame.tameHeld = true;
    step(h.game, 1.2);
    expect(hero.hp).toBe(50 + TUNING.enemies.tameHeal + TUNING.boons.brambleHealBonus);
    const assist = h.game.assists[0];
    assist.attackCd = 0;
    const t = spawnDummyAt(h, 'fernhop', assist.x + 1.5, assist.z);
    t.hp = 55;
    t.maxHp = 55;
    t.waverUsed = true;
    h.game.stepFixed(1 / 60);
    expect(assist.attackCd).toBeCloseTo(TUNING.assist.fernhop.cooldown * TUNING.boons.brambleCooldownMul, 2);
  });

  it('Prism Heart arcs from every reaction into nearby enemies', () => {
    const h = makeGame();
    h.game.giveBoon('prismHeart');
    const hero = h.game.activeHero();
    hero.x = 0;
    hero.z = 0;
    const a = spawnDummyAt(h, 'honeyguard', 3, 0);
    a.hp = 170;
    a.maxHp = 170;
    a.waverUsed = true;
    const b = spawnDummyAt(h, 'honeyguard', 8.6, 0);
    b.hp = 170;
    b.maxHp = 170;
    b.waverUsed = true;
    hitEnemy(h, a, 'fire', 5);
    hitEnemy(h, a, 'water', 5);
    // b is outside Steam Burst radius 4 from a but within Prism Arc range 6
    expect(b.hp).toBeLessThan(170);
  });

  it('Chain Spark refunds half of remaining ability cooldowns on a reaction', () => {
    const h = makeGame();
    h.game.giveBoon('chainSpark');
    const hero = h.game.activeHero();
    hero.cooldowns.q = 3;
    hero.cooldowns.e = 6;
    const e = addDummyEnemy(h, 'honeyguard', 4, 0);
    e.hp = 170;
    e.maxHp = 170;
    hitEnemy(h, e, 'fire', 5);
    hitEnemy(h, e, 'light', 5);
    expect(hero.cooldowns.q).toBeLessThan(1.6);
    expect(hero.cooldowns.q).toBeGreaterThan(1.3);
    expect(hero.cooldowns.e).toBeLessThan(3.1);
    expect(hero.cooldowns.e).toBeGreaterThan(2.7);
  });
});

function gameSetupTame(h: ReturnType<typeof makeGame>) {
  h.game.prepareIsletCombat(1);
}
