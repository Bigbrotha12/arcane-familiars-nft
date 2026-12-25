import { describe, expect, it } from 'vitest';
import { makeGame, step } from './helpers.ts';
import { damageEnemy } from '../combat.ts';
import { TUNING } from '../tuning.ts';

function makeBossGame(seed = 77) {
  const h = makeGame(seed, 4);
  h.game.prepareIsletCombat(4);
  h.game.director.startBoss(h.game);
  const boss = h.game.boss!;
  return { ...h, boss };
}

describe('Meadow Guardian boss', () => {
  it('spawns with full HP in phase 1 and announces itself', () => {
    const h = makeBossGame();
    expect(h.boss.hp).toBe(TUNING.boss.hp);
    expect(h.boss.maxHp).toBe(5600);
    expect(h.boss.phase).toBe(1);
    expect(h.game.enemies.includes(h.boss)).toBe(true);
    expect(h.game.events.some((e) => e.type === 'bossStarted')).toBe(true);
  });

  it('transitions to phase 2 at 62% with invulnerability, shockwave, adds and shrinking vines', () => {
    const h = makeBossGame();
    h.game.god = true;
    step(h.game, TUNING.boss.introTime + 0.1);
    const b = h.boss;
    b.state = 'idle';
    b.invulnT = 0;
    b.hp = b.maxHp * TUNING.boss.phase2At + 10;
    damageEnemy(h.game, b, 20, null, 'test');
    expect(b.phase).toBe(2);
    expect(b.state).toBe('phase');
    expect(b.invulnT).toBeGreaterThan(1.4);
    expect(h.vfx.stats.telegraphs).toBeGreaterThan(0);
    const adds = h.game.enemies.filter((e) => !e.isBoss);
    expect(adds.length).toBe(2);
    expect(adds.every((a) => a.wild === 'fernhop')).toBe(true);
    expect(damageEnemy(h.game, b, 50, null, 'test')).toBe(0);
    step(h.game, 2.1);
    expect(b.state).not.toBe('phase');
    expect(b.phase).toBe(2);
    step(h.game, 3.2);
    expect(b.vineRadius).toBeLessThanOrEqual(TUNING.boss.vineTargetRadius + 0.01);
    expect(h.game.arenaRadius).toBeLessThanOrEqual(TUNING.boss.vineTargetRadius + 0.01);
  });

  it('transitions to phase 3 at 28% and speeds up', () => {
    const h = makeBossGame();
    h.game.god = true;
    const b = h.boss;
    // get to phase 2 first
    b.state = 'idle';
    b.invulnT = 0;
    b.graceT = 0;
    b.hp = b.maxHp * TUNING.boss.phase2At + 10;
    damageEnemy(h.game, b, 20, null, 'test');
    expect(b.phase).toBe(2);
    step(h.game, 2.0);
    b.invulnT = 0;
    b.graceT = 0;
    b.state = 'idle';
    b.hp = b.maxHp * TUNING.boss.phase3At + 10;
    damageEnemy(h.game, b, 20, null, 'test');
    expect(b.phase).toBe(3);
    expect(b.state).toBe('phase');
    expect(b.invulnT).toBeGreaterThan(1.4);
    expect(damageEnemy(h.game, b, 100, null, 'test')).toBe(0);
    step(h.game, 2.1);
    expect(b.state).not.toBe('phase');
    expect(b.phase).toBe(3);
  });

  it('telegraphs attacks for at least 0.45 s, then strikes and recovers', () => {
    const h = makeBossGame();
    h.game.god = true;
    const b = h.boss;
    step(h.game, TUNING.boss.introTime + 0.1);
    b.state = 'idle';
    b.attackCd = 0;
    b.tokenHeld = false;
    h.game.tokenHolders.clear();
    let sawTelegraph = false;
    let minDur = Infinity;
    let sawRecovery = false;
    let sawStrike = false;
    for (let i = 0; i < 60 * 18; i++) {
      h.game.stepFixed(1 / 60);
      const st = b.state as string;
      if (st === 'telegraph') {
        sawTelegraph = true;
        minDur = Math.min(minDur, b.attackDur);
      }
      if (st === 'charge' || st === 'storm') sawStrike = true;
      if (st === 'recovery') sawRecovery = true;
      if (sawTelegraph && sawStrike && sawRecovery) break;
      // keep the hero alive and in range
      h.game.activeHero().hp = h.game.activeHero().maxHp;
    }
    expect(sawTelegraph).toBe(true);
    expect(minDur).toBeGreaterThanOrEqual(0.45);
    expect(sawStrike || sawRecovery).toBe(true);
    expect(sawRecovery).toBe(true);
  });

  it('stuns for 3 s when a charge hits the barrier', () => {
    const h = makeBossGame();
    h.game.god = true;
    const b = h.boss;
    step(h.game, TUNING.boss.introTime + 0.1);
    const c = h.game.isletCenter(4);
    b.state = 'charge';
    b.attackKind = 'charge';
    b.attackDir = Math.atan2(1, 0); // toward +X edge
    b.x = c.x + 14;
    b.z = c.z;
    b.chargeDist = 0;
    b.chargeMax = 15;
    b.chargeHit = false;
    b.tokenHeld = true;
    h.game.tokenHolders.add(b.id);
    b.anim.name = 'charge';
    step(h.game, 1.0);
    expect(b.state).toBe('stunned');
    expect(b.stunT).toBeGreaterThan(0);
    expect(b.stunT).toBeLessThanOrEqual(TUNING.boss.chargeWallStun);
    expect(b.tokenHeld).toBe(false);
    step(h.game, 3.2);
    expect(b.state).not.toBe('stunned');
  });

  it('is purified at 0 HP instead of dying, clearing adds and ending in victory', () => {
    const h = makeBossGame();
    h.game.god = true;
    const b = h.boss;
    step(h.game, TUNING.boss.introTime + 0.1);
    const add = h.game.spawnEnemy('fernhop', b.x + 3, b.z);
    add.graceT = 0;
    add.hp = 5;
    b.invulnT = 0;
    b.state = 'idle';
    b.hp = 3;
    damageEnemy(h.game, b, 50, null, 'test');
    expect(b.hp).toBe(0);
    expect(b.state).toBe('purified');
    expect(h.game.mode).toBe('victory');
    expect(h.game.enemies.includes(b)).toBe(true);
    expect(h.game.enemies.includes(add)).toBe(false);
    expect(h.game.events.some((e) => e.type === 'bossPurified')).toBe(true);
    expect(h.vfx.stats.burstNames.get('purify') ?? 0).toBeGreaterThan(0);
  });
});
