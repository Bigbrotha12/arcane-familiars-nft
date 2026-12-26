import { describe, expect, it } from 'vitest';
import { makeGame, addDummyEnemy, hitEnemy, spawnDummyAt, step } from './helpers.ts';
import { BOON_DEFS, BOON_PREFS, TUNING, boonUsefulForTeam } from '../tuning.ts';
import { rollBoonChoices } from '../boons.ts';
import { mulberry32 } from '../util.ts';
import { damageHero } from '../combat.ts';

describe('boon offers', () => {
  it('defines 36 distinct boons with names, descriptions and rarities', () => {
    expect(BOON_DEFS.length).toBe(36);
    const ids = new Set(BOON_DEFS.map((b) => b.id));
    expect(ids.size).toBe(36);
    const cave = BOON_DEFS.filter((b) => b.stage === 'caves');
    expect(cave.map((b) => b.id)).toEqual(['longEcho', 'echoChamber', 'caveIn', 'lanternHeart']);
    expect(cave.map((b) => b.rarity)).toEqual(['common', 'rare', 'rare', 'epic']);
    const ember = BOON_DEFS.filter((b) => b.stage === 'ember');
    expect(ember.map((b) => b.id)).toEqual(['slowGlass', 'bigBang', 'fireWalker', 'glassblower']);
    expect(ember.map((b) => b.rarity)).toEqual(['common', 'rare', 'rare', 'epic']);
    const frost = BOON_DEFS.filter((b) => b.stage === 'frost');
    expect(frost.map((b) => b.id)).toEqual(['curlingStone', 'avalanche', 'deepFreeze', 'coldSnap']);
    expect(frost.map((b) => b.rarity)).toEqual(['common', 'rare', 'rare', 'epic']);
    const forest = BOON_DEFS.filter((b) => b.stage === 'forest');
    expect(forest.map((b) => b.id)).toEqual(['longDusk', 'mothSwarm', 'patientPaws', 'nightWalker']);
    expect(forest.map((b) => b.rarity)).toEqual(['common', 'rare', 'rare', 'epic']);
    const archive = BOON_DEFS.filter((b) => b.stage === 'archive');
    expect(archive.map((b) => b.id)).toEqual(['boldInk', 'footnote', 'rhyme', 'authorsHand']);
    expect(archive.map((b) => b.rarity)).toEqual(['common', 'rare', 'rare', 'epic']);
    for (const b of BOON_DEFS) {
      expect(b.name.length).toBeGreaterThan(1);
      expect(b.description.length).toBeGreaterThan(12);
      expect(['common', 'rare', 'epic']).toContain(b.rarity);
    }
    for (const p of BOON_PREFS) expect(ids.has(p)).toBe(true);
    for (const b of [...cave, ...ember, ...frost, ...forest]) {
      expect(boonUsefulForTeam(b.id, ['cinderKit', 'cometPup', 'rippleDrake'])).toBe(true);
      expect(boonUsefulForTeam(b.id, ['fernhop', 'zephyrPip', 'honeyguard'])).toBe(true);
    }
  });

  it('offers stage power-ups only when the stage lists them', () => {
    const rng = mulberry32(7);
    const stageBoons = BOON_DEFS.filter((b) => b.stage !== undefined).map((b) => b.id);
    const seen = new Set<string>();
    for (let i = 0; i < 1600; i++) {
      const plain = rollBoonChoices([], rng);
      for (const c of plain) expect(stageBoons).not.toContain(c.id);
      for (const c of rollBoonChoices([], rng, 3, undefined, stageBoons)) {
        seen.add(c.id);
        if (stageBoons.includes(c.id)) expect(c.description.length).toBeGreaterThan(12);
      }
    }
    for (const id of stageBoons) expect(seen.has(id)).toBe(true);
  });

  it('offers three distinct weighted boons and never repeats owned or offered ones', () => {
    const rng = mulberry32(42);
    const counts: Record<string, number> = {};
    const stageBoons = BOON_DEFS.filter((b) => b.stage !== undefined).map((b) => b.id);
    for (let i = 0; i < 600; i++) {
      const owned = ['wildfire', 'relayRunner'];
      const choices = rollBoonChoices(owned, rng, 3, undefined, stageBoons);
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

  it('offers element boons to any familiars of those elements', () => {
    expect(boonUsefulForTeam('wildfire', ['foxfire', 'fernhop', 'zephyrPip'])).toBe(true);
    expect(boonUsefulForTeam('steamEngine', ['foxfire', 'kettletoad', 'fernhop'])).toBe(true);
    expect(boonUsefulForTeam('steamEngine', ['foxfire', 'geodig', 'fernhop'])).toBe(false);
    expect(boonUsefulForTeam('supercell', ['driftshell', 'glinthare', 'fernhop'])).toBe(true);
    expect(boonUsefulForTeam('hearth', ['foxfire', 'kettletoad', 'fernhop'])).toBe(false);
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

describe('every boon works in a real run, survives the next islet and counts its procs', () => {
  it('Wildfire ignites and burns nearby enemies, also on the next islet', () => {
    const off = makeGame();
    off.game.prepareIsletCombat(1);
    const a0 = spawnDummyAt(off, 'fernhop', 3, 0);
    a0.hp = 120;
    a0.maxHp = 120;
    a0.burnT = 2;
    a0.burnDps = 6;
    const b0 = spawnDummyAt(off, 'fernhop', 5.5, 0);
    b0.hp = 90;
    b0.maxHp = 90;
    b0.waverUsed = true;
    const ig0 = off.world.igniteCount;
    hitEnemy(off, a0, 'fire', 1000);
    expect(off.world.igniteCount - ig0).toBe(0);
    expect(b0.burnT).toBe(0);

    const h = makeGame();
    h.game.prepareIsletCombat(1);
    h.game.giveBoon('wildfire');
    const run = (islet: number) => {
      h.game.prepareIsletCombat(islet);
      h.game.enemies.length = 0;
      const x = h.game.arenaCenterX;
      const z = h.game.arenaCenterZ;
      const a = spawnDummyAt(h, 'fernhop', x + 3, z);
      a.hp = 120;
      a.maxHp = 120;
      a.burnT = 2;
      a.burnDps = 6;
      const b = spawnDummyAt(h, 'fernhop', x + 5.5, z);
      b.hp = 90;
      b.maxHp = 90;
      b.waverUsed = true;
      const ig = h.world.igniteCount;
      hitEnemy(h, a, 'fire', 1000);
      expect(a.state).toBe('dead');
      expect(h.world.igniteCount - ig).toBeGreaterThan(0);
      expect(b.burnT).toBeGreaterThan(0);
      return h.game.boonProcCount('wildfire');
    };
    const p1 = run(1);
    expect(p1).toBeGreaterThan(0);
    const p2 = run(2);
    expect(p2).toBeGreaterThan(p1);
  });

  it('Undertow makes Tide Rush pull on the way back, also on the next islet', () => {
    const off = makeGame();
    off.game.setActiveHero(2, true, false);
    const castWave = (h: ReturnType<typeof makeGame>) => {
      const hero = h.game.activeHero();
      hero.x = h.game.arenaCenterX;
      hero.z = h.game.arenaCenterZ;
      hero.cooldowns.q = 0;
      h.game.waves.length = 0;
      h.frame.aimX = 0;
      h.frame.aimZ = -1;
      h.frame.qPressed = true;
      h.game.stepFixed(1 / 60);
      h.frame.qPressed = false;
      let sawPull = false;
      for (let i = 0; i < 120; i++) {
        h.game.stepFixed(1 / 60);
        if (h.game.waves[0]?.phase === 'pull') sawPull = true;
      }
      return sawPull;
    };
    off.game.prepareIsletCombat(1);
    expect(castWave(off)).toBe(false);
    expect(off.game.boonProcCount('undertow')).toBe(0);

    const h = makeGame();
    h.game.prepareIsletCombat(1);
    h.game.setActiveHero(2, true, false);
    h.game.giveBoon('undertow');
    expect(castWave(h)).toBe(true);
    const p1 = h.game.boonProcCount('undertow');
    expect(p1).toBeGreaterThan(0);
    h.game.prepareIsletCombat(2);
    expect(castWave(h)).toBe(true);
    expect(h.game.boonProcCount('undertow')).toBeGreaterThan(p1);
  });

  it('Afterimage leaves an exploding decoy on every dodge, also on the next islet', () => {
    const dodge = (h: ReturnType<typeof makeGame>, islet: number) => {
      h.game.prepareIsletCombat(islet);
      h.game.enemies.length = 0;
      h.game.decoys.length = 0;
      const hero = h.game.activeHero();
      hero.x = h.game.arenaCenterX;
      hero.z = h.game.arenaCenterZ;
      hero.dodgeActive = false;
      hero.dodgeT = 0;
      hero.dodgeCharges = 2;
      hero.dodgeCd = 0;
      const e = spawnDummyAt(h, 'honeyguard', hero.x + 2.2, hero.z);
      e.hp = 170;
      e.maxHp = 170;
      e.waverUsed = true;
      h.frame.moveX = 1;
      h.frame.moveZ = 0;
      h.frame.dodgePressed = true;
      h.game.stepFixed(1 / 60);
      h.frame.dodgePressed = false;
      const decoys = h.game.decoys.length;
      step(h.game, 0.6);
      return { decoys, hpLoss: 170 - e.hp, proc: h.game.boonProcCount('afterimage') };
    };
    const off = makeGame();
    expect(dodge(off, 1)).toEqual({ decoys: 0, hpLoss: 0, proc: 0 });
    const h = makeGame();
    h.game.giveBoon('afterimage');
    const first = dodge(h, 1);
    expect(first.decoys).toBe(1);
    expect(first.hpLoss).toBeGreaterThan(0);
    expect(first.proc).toBe(1);
    const second = dodge(h, 2);
    expect(second.decoys).toBe(1);
    expect(second.hpLoss).toBeGreaterThan(0);
    expect(second.proc).toBe(2);
  });

  it('Relay Runner shortens swaps and refills dodge charges, also on the next islet', () => {
    const swap = (h: ReturnType<typeof makeGame>, from: number, to: number, islet: number) => {
      h.game.prepareIsletCombat(islet);
      h.game.setActiveHero(from, true, false);
      const a = h.game.heroes[from];
      const b = h.game.heroes[to];
      a.cooldowns.swap = 0;
      b.cooldowns.swap = 0;
      b.dodgeCharges = 0;
      b.dodgeCd = 0.5;
      h.frame.pickHero = to;
      h.game.stepFixed(1 / 60);
      h.frame.pickHero = -1;
      return { active: h.game.activeIndex, swapCd: b.cooldowns.swap, dodge: b.dodgeCharges };
    };
    const off = makeGame();
    const base = swap(off, 0, 1, 1);
    expect(base.active).toBe(1);
    expect(base.swapCd).toBeCloseTo(TUNING.swap.cooldown, 2);
    expect(base.dodge).toBe(0);
    expect(off.game.boonProcCount('relayRunner')).toBe(0);

    const h = makeGame();
    h.game.giveBoon('relayRunner');
    const first = swap(h, 0, 1, 1);
    expect(first.swapCd).toBeCloseTo(TUNING.swap.cooldown * 0.6, 2);
    expect(first.dodge).toBe(2);
    expect(h.game.boonProcCount('relayRunner')).toBe(1);
    const second = swap(h, 1, 0, 2);
    expect(second.swapCd).toBeCloseTo(TUNING.swap.cooldown * 0.6, 2);
    expect(second.dodge).toBe(2);
    expect(h.game.boonProcCount('relayRunner')).toBe(2);
  });

  it('Supercell adds extra Prism Arc chains, also on the next islet', () => {
    const prism = (h: ReturnType<typeof makeGame>, islet: number) => {
      h.game.prepareIsletCombat(islet);
      h.game.enemies.length = 0;
      const cx = h.game.arenaCenterX + 3;
      const cz = h.game.arenaCenterZ;
      const list = [];
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        const rad = i === 0 ? 0 : 1.1;
        const e = spawnDummyAt(h, 'honeyguard', cx + Math.cos(a) * rad, cz + Math.sin(a) * rad);
        e.hp = 200;
        e.maxHp = 200;
        e.waverUsed = true;
        list.push(e);
      }
      hitEnemy(h, list[0]!, 'water', 5);
      hitEnemy(h, list[0]!, 'light', 5);
      return { damaged: list.filter((e) => e.hp < 200).length, proc: h.game.boonProcCount('supercell') };
    };
    const off = makeGame();
    expect(prism(off, 1).damaged).toBe(4);
    expect(off.game.boonProcCount('supercell')).toBe(0);

    const h = makeGame();
    h.game.giveBoon('supercell');
    const first = prism(h, 1);
    expect(first.damaged).toBeGreaterThan(4);
    expect(first.proc).toBeGreaterThan(0);
    const second = prism(h, 2);
    expect(second.damaged).toBeGreaterThan(4);
    expect(second.proc).toBeGreaterThan(first.proc);
  });

  it('Kindred keeps a second ally, including the same kind, and still does so after moving islets', () => {
    const off = makeGame();
    off.game.addAssist('fernhop');
    off.game.addAssist('fernhop');
    expect(off.game.assists).toHaveLength(1);
    expect(off.game.assists[0].level).toBe(2);

    const h = makeGame();
    h.game.prepareIsletCombat(1);
    h.game.giveBoon('kindred');
    h.game.addAssist('fernhop');
    h.game.prepareIsletCombat(2);
    h.game.addAssist('fernhop');
    expect(h.game.assists).toHaveLength(2);
    expect(h.game.assists.map((a) => a.wild)).toEqual(['fernhop', 'fernhop']);
    expect(h.game.assists.map((a) => a.level)).toEqual([1, 1]);
    expect(h.game.boonProcCount('kindred')).toBe(1);
    h.game.prepareIsletCombat(3);
    h.game.addAssist('honeyguard');
    expect(h.game.assists).toHaveLength(2);
    expect(h.game.boonProcCount('kindred')).toBe(2);
  });

  it('Steam Engine heals 10 on Steam Burst, also on the next islet', () => {
    const steam = (h: ReturnType<typeof makeGame>, islet: number) => {
      h.game.prepareIsletCombat(islet);
      h.game.enemies.length = 0;
      for (const hero of h.game.heroes) hero.hp = 50;
      const e = spawnDummyAt(h, 'honeyguard', h.game.arenaCenterX + 3, h.game.arenaCenterZ);
      e.hp = 170;
      e.maxHp = 170;
      hitEnemy(h, e, 'fire', 5);
      hitEnemy(h, e, 'water', 5);
      return h.game.heroes.map((hero) => hero.hp - 50);
    };
    const off = makeGame();
    expect(steam(off, 1)).toEqual([0, 0, 0]);

    const h = makeGame();
    h.game.giveBoon('steamEngine');
    expect(steam(h, 1)).toEqual([10, 10, 10]);
    expect(h.game.boonProcCount('steamEngine')).toBe(1);
    expect(steam(h, 2)).toEqual([10, 10, 10]);
    expect(h.game.boonProcCount('steamEngine')).toBe(2);
  });

  it('Shooting Stars calls comets while Star Guard holds, also on the next islet', () => {
    const guard = (h: ReturnType<typeof makeGame>, islet: number) => {
      h.game.prepareIsletCombat(islet);
      h.game.enemies.length = 0;
      h.game.strikes.length = 0;
      h.game.starGuardT = 0;
      h.game.starCometT = 0;
      h.game.setActiveHero(1, true, false);
      const hero = h.game.activeHero();
      hero.x = h.game.arenaCenterX;
      hero.z = h.game.arenaCenterZ;
      hero.cooldowns.e = 0;
      const e = spawnDummyAt(h, 'honeyguard', hero.x + 3, hero.z);
      e.hp = 400;
      e.maxHp = 400;
      e.waverUsed = true;
      h.frame.ePressed = true;
      h.game.stepFixed(1 / 60);
      h.frame.ePressed = false;
      step(h.game, 1.0);
      return { hpLoss: 400 - e.hp, proc: h.game.boonProcCount('shootingStars') };
    };
    const off = makeGame();
    expect(guard(off, 1).proc).toBe(0);
    expect(off.game.boonProcCount('shootingStars')).toBe(0);

    const h = makeGame();
    h.game.giveBoon('shootingStars');
    const first = guard(h, 1);
    expect(first.proc).toBeGreaterThan(0);
    expect(first.hpLoss).toBeGreaterThan(0);
    const second = guard(h, 2);
    expect(second.proc).toBeGreaterThan(first.proc);
    expect(second.hpLoss).toBeGreaterThan(0);
  });

  it('Hearth leaves a burning ring on detonation, also on the next islet', () => {
    const ring = (h: ReturnType<typeof makeGame>, islet: number) => {
      h.game.prepareIsletCombat(islet);
      h.game.enemies.length = 0;
      h.game.setActiveHero(0, true, false);
      const hero = h.game.activeHero();
      hero.x = h.game.arenaCenterX;
      hero.z = h.game.arenaCenterZ;
      hero.cooldowns.e = 0;
      const before = h.world.igniteCount;
      h.frame.ePressed = true;
      h.game.stepFixed(1 / 60);
      h.frame.ePressed = false;
      step(h.game, 0.5);
      return { ignited: h.world.igniteCount - before, proc: h.game.boonProcCount('hearth') };
    };
    const off = makeGame();
    const plain = ring(off, 1);
    expect(off.game.boonProcCount('hearth')).toBe(0);

    const h = makeGame();
    h.game.giveBoon('hearth');
    const first = ring(h, 1);
    expect(first.ignited).toBeGreaterThan(plain.ignited + 5);
    expect(first.ignited).toBeGreaterThanOrEqual(10);
    expect(first.proc).toBe(1);
    const second = ring(h, 2);
    expect(second.ignited).toBeGreaterThanOrEqual(10);
    expect(second.proc).toBe(2);
  });

  it('Comet Tail adds delayed star bursts, also on the next islet', () => {
    const dive = (h: ReturnType<typeof makeGame>, islet: number) => {
      h.game.prepareIsletCombat(islet);
      h.game.enemies.length = 0;
      h.game.strikes.length = 0;
      h.game.setActiveHero(1, true, false);
      const hero = h.game.activeHero();
      hero.x = h.game.arenaCenterX;
      hero.z = h.game.arenaCenterZ;
      hero.y = 0;
      hero.leapDur = 0;
      hero.leapT = 0;
      hero.castKind = null;
      hero.cooldowns.q = 0;
      h.frame.aimX = 0;
      h.frame.aimZ = -1;
      h.frame.cursorX = 0;
      h.frame.cursorZ = 0;
      h.frame.qPressed = true;
      h.game.stepFixed(1 / 60);
      h.frame.qPressed = false;
      step(h.game, 0.42);
      return { bursts: h.game.strikes.length, proc: h.game.boonProcCount('cometTail') };
    };
    const off = makeGame();
    expect(dive(off, 1).bursts).toBe(0);
    expect(off.game.boonProcCount('cometTail')).toBe(0);

    const h = makeGame();
    h.game.giveBoon('cometTail');
    const first = dive(h, 1);
    expect(first.bursts).toBeGreaterThanOrEqual(2);
    expect(first.proc).toBe(1);
    const second = dive(h, 2);
    expect(second.bursts).toBeGreaterThanOrEqual(2);
    expect(second.proc).toBe(2);
  });

  it('Riptide fires a three-bolt fan, also on the next islet', () => {
    const fan = (h: ReturnType<typeof makeGame>, islet: number) => {
      h.game.prepareIsletCombat(islet);
      h.game.enemies.length = 0;
      h.game.projectiles.length = 0;
      h.game.setActiveHero(2, true, false);
      const hero = h.game.activeHero();
      hero.x = h.game.arenaCenterX;
      hero.z = h.game.arenaCenterZ;
      hero.attacking = false;
      hero.attackStep = 0;
      hero.cooldowns.q = 0;
      hero.cooldowns.e = 0;
      h.frame.aimX = 0;
      h.frame.aimZ = -1;
      h.frame.attackPressed = true;
      h.game.stepFixed(1 / 60);
      h.frame.attackPressed = false;
      h.frame.attackHeld = false;
      step(h.game, 0.44);
      return {
        bolts: h.game.projectiles.filter((p) => p.kind === 'heroBolt').length,
        proc: h.game.boonProcCount('riptide'),
      };
    };
    const off = makeGame();
    expect(fan(off, 1).bolts).toBe(1);
    expect(off.game.boonProcCount('riptide')).toBe(0);

    const h = makeGame();
    h.game.giveBoon('riptide');
    const first = fan(h, 1);
    expect(first.bolts).toBe(3);
    expect(first.proc).toBe(1);
    const second = fan(h, 2);
    expect(second.bolts).toBe(3);
    expect(second.proc).toBe(2);
  });

  it('Gale Step damages and knocks back on a perfect dodge, also on the next islet', () => {
    const perfect = (h: ReturnType<typeof makeGame>, islet: number) => {
      h.game.prepareIsletCombat(islet);
      h.game.enemies.length = 0;
      const hero = h.game.activeHero();
      hero.x = h.game.arenaCenterX;
      hero.z = h.game.arenaCenterZ;
      hero.hp = hero.maxHp;
      hero.down = false;
      hero.invuln = 0;
      hero.dodgeActive = false;
      hero.dodgeT = 0;
      hero.dodgePerfectDone = false;
      hero.dodgeCharges = 2;
      hero.dodgeCd = 0;
      const e = spawnDummyAt(h, 'honeyguard', hero.x + 2.5, hero.z);
      e.hp = 170;
      e.maxHp = 170;
      e.waverUsed = true;
      h.frame.moveX = 1;
      h.frame.moveZ = 0;
      h.frame.dodgePressed = true;
      h.game.stepFixed(1 / 60);
      h.frame.dodgePressed = false;
      const res = damageHero(h.game, hero, 10, 'test');
      return { res, hpLoss: 170 - e.hp, proc: h.game.boonProcCount('galeStep') };
    };
    const off = makeGame();
    expect(perfect(off, 1)).toEqual({ res: 'perfect', hpLoss: 0, proc: 0 });

    const h = makeGame();
    h.game.giveBoon('galeStep');
    const first = perfect(h, 1);
    expect(first.res).toBe('perfect');
    expect(first.hpLoss).toBeGreaterThan(0);
    expect(first.proc).toBe(1);
    const second = perfect(h, 2);
    expect(second.res).toBe('perfect');
    expect(second.hpLoss).toBeGreaterThan(0);
    expect(second.proc).toBe(2);
  });

  it('Stoneheart saves from one lethal hit per arena, also on the next islet', () => {
    const hit = (h: ReturnType<typeof makeGame>, islet: number) => {
      h.game.prepareIsletCombat(islet);
      h.game.enemies.length = 0;
      const hero = h.game.activeHero();
      hero.x = h.game.arenaCenterX;
      hero.z = h.game.arenaCenterZ;
      hero.hp = 10;
      hero.down = false;
      hero.invuln = 0;
      const e = spawnDummyAt(h, 'honeyguard', hero.x + 2, hero.z);
      e.hp = 170;
      e.maxHp = 170;
      e.waverUsed = true;
      const res = damageHero(h.game, hero, 500, 'test');
      return { res, hp: hero.hp, down: hero.down, hpLoss: 170 - e.hp, proc: h.game.boonProcCount('stoneheart') };
    };
    const off = makeGame();
    const dead = hit(off, 1);
    expect(dead.res).toBe('down');
    expect(dead.hp).toBe(0);
    expect(dead.down).toBe(true);
    expect(dead.hpLoss).toBe(0);
    expect(dead.proc).toBe(0);

    const h = makeGame();
    h.game.giveBoon('stoneheart');
    const first = hit(h, 1);
    expect(first.res).toBe('stoneheart');
    expect(first.hp).toBe(1);
    expect(first.down).toBe(false);
    expect(first.hpLoss).toBeGreaterThan(0);
    expect(first.proc).toBe(1);
    const second = hit(h, 2);
    expect(second.res).toBe('stoneheart');
    expect(second.hp).toBe(1);
    expect(second.hpLoss).toBeGreaterThan(0);
    expect(second.proc).toBe(2);
  });

  it('Bramble Pact speeds allies by 35% and adds 8 tame healing, also on the next islet', () => {
    const tameAndAttack = (h: ReturnType<typeof makeGame>, islet: number) => {
      h.game.prepareIsletCombat(islet);
      h.game.enemies.length = 0;
      h.game.assists.length = 0;
      const hero = h.game.activeHero();
      hero.x = h.game.arenaCenterX;
      hero.z = h.game.arenaCenterZ;
      hero.hp = 50;
      const e = spawnDummyAt(h, 'fernhop', hero.x + 1.5, hero.z);
      e.hp = 90;
      e.maxHp = 90;
      e.state = 'circle';
      e.stunT = 0;
      e.attackCd = 999;
      e.graceT = 0;
      hitEnemy(h, e, 'fire', 70);
      e.x = hero.x + 1.5;
      e.z = hero.z;
      h.frame.tameHeld = true;
      h.game.stepFixed(1 / 60);
      step(h.game, 1.2);
      h.frame.tameHeld = false;
      const healed = hero.hp - 50;
      const ally = h.game.assists[0]!;
      ally.x = hero.x;
      ally.z = hero.z;
      ally.attackCd = 0;
      const target = spawnDummyAt(h, 'fernhop', hero.x + 1.8, hero.z);
      target.hp = 55;
      target.maxHp = 55;
      target.waverUsed = true;
      h.game.stepFixed(1 / 60);
      return { healed, cd: ally.attackCd, proc: h.game.boonProcCount('bramblePact') };
    };
    const off = makeGame();
    const plain = tameAndAttack(off, 1);
    expect(plain.healed).toBe(TUNING.enemies.tameHeal);
    expect(plain.cd).toBeCloseTo(TUNING.assist.fernhop.cooldown, 2);
    expect(plain.proc).toBe(0);

    const h = makeGame();
    h.game.giveBoon('bramblePact');
    const first = tameAndAttack(h, 1);
    expect(first.healed).toBe(TUNING.enemies.tameHeal + TUNING.boons.brambleHealBonus);
    expect(first.cd).toBeCloseTo(TUNING.assist.fernhop.cooldown * TUNING.boons.brambleCooldownMul, 2);
    expect(first.proc).toBeGreaterThanOrEqual(2);
    const second = tameAndAttack(h, 2);
    expect(second.healed).toBe(TUNING.enemies.tameHeal + TUNING.boons.brambleHealBonus);
    expect(second.cd).toBeCloseTo(TUNING.assist.fernhop.cooldown * TUNING.boons.brambleCooldownMul, 2);
    expect(second.proc).toBeGreaterThan(first.proc);
  });

  it('Prism Heart arcs into nearby enemies on every reaction, also on the next islet', () => {
    const arc = (h: ReturnType<typeof makeGame>, islet: number) => {
      h.game.prepareIsletCombat(islet);
      h.game.enemies.length = 0;
      const cx = h.game.arenaCenterX;
      const cz = h.game.arenaCenterZ;
      const a = spawnDummyAt(h, 'honeyguard', cx + 3, cz);
      a.hp = 170;
      a.maxHp = 170;
      a.waverUsed = true;
      const b = spawnDummyAt(h, 'honeyguard', a.x + 5.6, cz);
      b.hp = 170;
      b.maxHp = 170;
      b.waverUsed = true;
      hitEnemy(h, a, 'fire', 5);
      hitEnemy(h, a, 'water', 5);
      return { bHp: b.hp, proc: h.game.boonProcCount('prismHeart') };
    };
    const off = makeGame();
    expect(arc(off, 1).bHp).toBe(170);
    expect(off.game.boonProcCount('prismHeart')).toBe(0);

    const h = makeGame();
    h.game.giveBoon('prismHeart');
    const first = arc(h, 1);
    expect(first.bHp).toBeLessThan(170);
    expect(first.proc).toBe(1);
    const second = arc(h, 2);
    expect(second.bHp).toBeLessThan(170);
    expect(second.proc).toBe(2);
  });

  it('Chain Spark refunds half of remaining cooldowns on every reaction, also on the next islet', () => {
    const spark = (h: ReturnType<typeof makeGame>, islet: number) => {
      h.game.prepareIsletCombat(islet);
      h.game.enemies.length = 0;
      const hero = h.game.activeHero();
      hero.cooldowns.q = 3;
      hero.cooldowns.e = 6;
      const e = spawnDummyAt(h, 'honeyguard', h.game.arenaCenterX + 3, h.game.arenaCenterZ);
      e.hp = 170;
      e.maxHp = 170;
      e.waverUsed = true;
      hitEnemy(h, e, 'fire', 5);
      hitEnemy(h, e, 'light', 5);
      return { q: hero.cooldowns.q, e: hero.cooldowns.e, proc: h.game.boonProcCount('chainSpark') };
    };
    const off = makeGame();
    if (off.game.activeHero().cooldowns.q > 0) off.game.activeHero().cooldowns.q = 0;
    const plain = spark(off, 1);
    expect(plain.q).toBeCloseTo(3, 5);
    expect(plain.e).toBeCloseTo(6, 5);
    expect(plain.proc).toBe(0);

    const h = makeGame();
    h.game.giveBoon('chainSpark');
    const first = spark(h, 1);
    expect(first.q).toBeCloseTo(1.5, 1);
    expect(first.e).toBeCloseTo(3, 1);
    expect(first.proc).toBe(1);
    const second = spark(h, 2);
    expect(second.q).toBeCloseTo(1.5, 1);
    expect(second.e).toBeCloseTo(3, 1);
    expect(second.proc).toBe(2);
  });
});
