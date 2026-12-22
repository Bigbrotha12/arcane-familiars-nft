import { describe, expect, it } from 'vitest';
import { makeGame, step } from './helpers.ts';
import { damageEnemy, releaseToken } from '../combat.ts';
import { TUNING } from '../tuning.ts';

describe('director waves and attack tokens', () => {
  it('arena 1 plays its four waves in order, never exceeds 7 alive, and clears', () => {
    const h = makeGame(5, 1);
    h.game.prepareIsletCombat(1);
    h.game.god = true;
    h.game.director.startArena(h.game, 1);
    expect(h.game.director.waveTotal).toBe(4);
    const spawns: Record<string, number>[] = [{}, {}, {}, {}];
    const seen = new Set<number>();
    let maxAlive = 0;
    let cleared = false;
    for (let i = 0; i < 60 * 60 && !cleared; i++) {
      h.game.stepFixed(1 / 60);
      h.world.update(1 / 60, h.game.tmpVec.set(0, 0, 0));
      maxAlive = Math.max(maxAlive, h.game.enemies.length);
      for (const e of h.game.enemies) {
        if (!seen.has(e.id)) {
          seen.add(e.id);
          const w = h.game.director.waveIndex;
          spawns[w][e.wild as string] = (spawns[w][e.wild as string] ?? 0) + 1;
        }
      }
      if (h.game.enemies.length > 0) h.game.killAll();
      if (h.game.director.state === 'cleared') cleared = true;
    }
    expect(cleared).toBe(true);
    expect(maxAlive).toBeLessThanOrEqual(7);
    expect(spawns[0]).toEqual({ fernhop: 2 });
    expect(spawns[1]).toEqual({ fernhop: 4 });
    expect(spawns[2]).toEqual({ fernhop: 3, zephyrPip: 2 });
    expect(spawns[3]).toEqual({ fernhop: 12, zephyrPip: 5 });
    expect(h.game.stats.defeated).toBe(28);
    expect(h.game.events.some((e) => e.type === 'arenaCleared' && e.islet === 1)).toBe(true);
  });

  it('starts the next wave while at most one enemy remains', () => {
    const h = makeGame(14, 1);
    h.game.prepareIsletCombat(1);
    h.game.god = true;
    h.game.director.startArena(h.game, 1);
    for (let i = 0; i < 180; i++) {
      h.game.stepFixed(1 / 60);
      if (h.game.enemies.length >= 2) break;
    }
    expect(h.game.enemies.length).toBe(2);
    const a = h.game.enemies[0];
    const b = h.game.enemies[1];
    a.graceT = 0;
    b.graceT = 0;
    damageEnemy(h.game, a, 999, null, 'test', { silentNumber: true, silentSound: true });
    expect(h.game.enemies.length).toBe(1);
    for (let i = 0; i < Math.ceil((TUNING.waveAdvanceDelay + 0.5) * 60); i++) {
      h.game.stepFixed(1 / 60);
      if (h.game.director.waveIndex === 1) break;
    }
    expect(h.game.director.waveIndex).toBe(1);
    expect(h.game.enemies.includes(b)).toBe(true);
  });

  it('arena 2 refills the central puddle at the start of every wave', () => {
    const h = makeGame(5, 2);
    h.game.prepareIsletCombat(2);
    h.game.god = true;
    const before = h.world.soakCount;
    h.game.director.startArena(h.game, 2);
    const c = h.game.isletCenter(2);
    expect(h.world.soakCount).toBe(before + 1);
    expect(h.world.sampleSurface(c.x, c.z).wet).toBeGreaterThan(0.2);
    h.game.onWaveStarted(2, 1);
    expect(h.world.soakCount).toBe(before + 2);
    expect(h.game.director.waveTotal).toBe(4);
  });

  it('arena 3 has five waves, elites, 3 attack tokens and a two-Honeyguard pincer', () => {
    const h = makeGame(9, 3);
    h.game.prepareIsletCombat(3);
    h.game.god = true;
    h.game.director.startArena(h.game, 3);
    expect(h.game.director.waveTotal).toBe(5);
    expect(h.game.maxTokens).toBe(TUNING.enemyMaxTokensArena3);
    const spawned: string[] = [];
    const elites: string[] = [];
    const seenIds = new Set<number>();
    let maxAlive = 0;
    let cleared = false;
    for (let i = 0; i < 60 * 120 && !cleared; i++) {
      h.game.stepFixed(1 / 60);
      h.world.update(1 / 60, h.game.tmpVec.set(0, 0, 0));
      maxAlive = Math.max(maxAlive, h.game.enemies.length);
      for (const e of h.game.enemies) {
        if (!seenIds.has(e.id)) {
          seenIds.add(e.id);
          spawned.push(e.wild as string);
          if (e.elite) elites.push(e.wild as string);
        }
      }
      if (h.game.enemies.length > 0) h.game.killAll();
      if (h.game.director.state === 'cleared') cleared = true;
    }
    expect(cleared).toBe(true);
    expect(maxAlive).toBeLessThanOrEqual(7);
    expect(spawned.filter((w) => w === 'honeyguard').length).toBe(6);
    expect(elites.length).toBe(5);
    expect(elites.filter((w) => w === 'fernhop').length).toBe(2);
    expect(elites.filter((w) => w === 'zephyrPip').length).toBe(2);
    expect(elites.filter((w) => w === 'honeyguard').length).toBe(1);
    expect(spawned.length).toBe(57);
  });

  it('at most two enemies may commit to an attack at once, rising to three in arena 3', () => {
    const h = makeGame(3, 1);
    h.game.prepareIsletCombat(1);
    const e1 = h.game.spawnEnemy('fernhop', 0, -35);
    const e2 = h.game.spawnEnemy('fernhop', 1, -35);
    const e3 = h.game.spawnEnemy('fernhop', -1, -35);
    expect(h.game.requestToken(e1)).toBe(true);
    expect(h.game.requestToken(e2)).toBe(true);
    expect(h.game.requestToken(e3)).toBe(false);
    expect(h.game.tokenHolders.size).toBe(2);
    releaseToken(h.game, e1);
    expect(h.game.requestToken(e3)).toBe(true);
    expect(h.game.tokenHolders.size).toBe(2);

    const h3 = makeGame(4, 3);
    h3.game.prepareIsletCombat(3);
    expect(h3.game.maxTokens).toBe(3);
    const enemies = [0, 1, 2, 3].map((i) => h3.game.spawnEnemy('fernhop', i, -95));
    expect(h3.game.requestToken(enemies[0])).toBe(true);
    expect(h3.game.requestToken(enemies[1])).toBe(true);
    expect(h3.game.requestToken(enemies[2])).toBe(true);
    expect(h3.game.requestToken(enemies[3])).toBe(false);
  });

  it('spawns enemies with a 0.6 s spawn grace during which they cannot be damaged', () => {
    const h = makeGame(11, 1);
    h.game.prepareIsletCombat(1);
    const e = h.game.spawnEnemy('fernhop', 0, -35);
    expect(e.graceT).toBeCloseTo(TUNING.enemies.spawnGrace, 2);
    expect(h.vfx.stats.burstNames.get('summon') ?? 0).toBeGreaterThan(0);
    step(h.game, 0.65);
    expect(e.graceT).toBe(0);
  });

  it('enemy attacks are telegraphed for at least 0.45 s', () => {
    const h = makeGame(21, 1);
    h.game.prepareIsletCombat(1);
    h.game.god = true;
    const hero = h.game.activeHero();
    hero.x = 0;
    hero.z = -38;
    const e = h.game.spawnEnemy('honeyguard', 0, -34);
    e.graceT = 0;
    e.state = 'circle';
    e.attackCd = 0;
    h.game.tokenHolders.clear();
    let sawTelegraph = false;
    let minDur = Infinity;
    for (let i = 0; i < 60 * 8; i++) {
      h.game.stepFixed(1 / 60);
      const st = e.state as string;
      if (st === 'telegraph') {
        sawTelegraph = true;
        minDur = Math.min(minDur, e.attackDur);
      }
      if (sawTelegraph && st !== 'telegraph') break;
    }
    expect(sawTelegraph).toBe(true);
    expect(minDur).toBeGreaterThanOrEqual(0.45);
  });

  it('elite traits: gust zones push, shock rings burst, sizes and HP scale', () => {
    const h = makeGame(31, 1);
    h.game.prepareIsletCombat(1);
    h.game.god = false;
    const hero = h.game.activeHero();
    hero.x = 0;
    hero.z = -38;
    const normal = h.game.spawnEnemy('fernhop', 0, -33);
    const elite = h.game.spawnEnemy('fernhop', 2, -33, true);
    expect(elite.elite).toBe(true);
    expect(elite.radius).toBeGreaterThan(normal.radius * 1.3);
    expect(elite.maxHp).toBeCloseTo(TUNING.enemies.fernhop.hp * TUNING.visual.eliteHpMul, 1);
    // gust zone pushes the hero outward
    h.game.spawnGustZone(hero.x, hero.z);
    expect(h.game.gustZones.length).toBe(1);
    const x0 = hero.x,
      z0 = hero.z;
    step(h.game, 0.25);
    expect(Math.hypot(hero.x - x0, hero.z - z0)).toBeGreaterThan(0.3);
    // elite Fernhop chains exactly three pounces, not forever
    const h2 = makeGame(32, 1);
    h2.game.prepareIsletCombat(1);
    h2.game.god = true;
    const hero2 = h2.game.activeHero();
    hero2.x = 0;
    hero2.z = -38;
    const ef = h2.game.spawnEnemy('fernhop', 0, -35, true);
    ef.graceT = 0;
    ef.state = 'circle';
    ef.attackCd = 0;
    h2.game.tokenHolders.clear();
    let pounces = 0;
    let lastSeq = ef.attackSeq;
    for (let i = 0; i < 120; i++) {
      h2.game.stepFixed(1 / 60);
      if (ef.attackSeq > lastSeq) {
        pounces += ef.attackSeq - lastSeq;
        lastSeq = ef.attackSeq;
      }
    }
    expect(pounces).toBe(3);
    // shock ring telegraph then damages the hero inside the ring band
    h.game.spawnShockRing(hero.x, hero.z);
    expect(h.game.ringAttacks.length).toBe(1);
    const hpBefore = hero.hp;
    // move hero to the ring radius
    hero.x = 0;
    hero.z = -38 + TUNING.elite.shockRadius - 0.3;
    hero.invuln = 0;
    step(h.game, TUNING.elite.shockDelay + 0.05);
    expect(hero.hp).toBeLessThan(hpBefore);
  });
});
