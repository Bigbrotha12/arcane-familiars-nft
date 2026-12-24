import { describe, expect, it } from 'vitest';
import type { Game } from '../sim.ts';
import { Game as GameClass } from '../sim.ts';
import type { EnemyState } from '../entities.ts';
import { createInputFrame } from '../entities.ts';
import { MEADOW } from '../stages/meadow.ts';
import { FIXED_DT, TUNING } from '../tuning.ts';
import { damageEnemy, staggerEnemy, triggerReaction } from '../combat.ts';
import { createStubAudio, createStubStage, createStubVfx, createStubWorld } from './stubs.ts';

function setup() {
  const world = createStubWorld();
  const vfx = createStubVfx();
  const audio = createStubAudio();
  const stage = createStubStage();
  const game = new GameClass({ world, vfx, audio, stage }, 51, undefined, MEADOW);
  game.placeAtIslet(0);
  game.frame = createInputFrame();
  for (const h of game.heroes) {
    h.x = 0;
    h.z = 0;
  }
  return game;
}

function dummy(game: Game, x: number, z: number, hp = 500): EnemyState {
  const e = game.spawnEnemy('fernhop', x, z);
  e.graceT = 0;
  e.state = 'stunned';
  e.stunT = 999;
  e.hp = hp;
  e.maxHp = hp;
  return e;
}

describe("enemy state 'frozen'", () => {
  it('stops AI, locomotion, tokens and holds its animation', () => {
    const game = setup();
    const e = dummy(game, 3, 0);
    e.state = 'frozen';
    e.attackCd = 0;
    e.anim.name = 'stun';
    e.anim.seq = 4;
    e.tokenHeld = true;
    game.tokenHolders.add(e.id);
    for (let i = 0; i < 60; i++) game.stepFixed(FIXED_DT);
    expect(e.x).toBeCloseTo(3, 5);
    expect(e.z).toBeCloseTo(0, 5);
    expect(e.anim.name).toBe('stun');
    expect(e.anim.seq).toBe(4);
    expect(e.tokenHeld).toBe(false);
    expect(game.tokenHolders.has(e.id)).toBe(false);
    expect(game.requestToken(e)).toBe(false);
  });

  it('can be damaged without taking knockback or hurt animation and without being staggered', () => {
    const game = setup();
    const e = dummy(game, 3, 0);
    e.state = 'frozen';
    e.anim.name = 'attack1';
    e.anim.seq = 7;
    const before = e.hp;
    const dealt = damageEnemy(game, e, 12, 'fire', 'test', {
      heroHit: true,
      heavy: true,
      knockback: 5,
      dirX: 1,
      dirZ: 0,
      castId: 4,
    });
    expect(dealt).toBe(12);
    expect(e.hp).toBe(before - 12);
    expect(e.vx).toBe(0);
    expect(e.vz).toBe(0);
    expect(e.anim.name).toBe('attack1');
    expect(e.anim.seq).toBe(7);
    expect(e.state).toBe('frozen');
    staggerEnemy(game, e, 2);
    expect(e.state).toBe('frozen');
    expect(e.anim.name).toBe('attack1');
    expect(e.anim.seq).toBe(7);
    game.stepFixed(FIXED_DT);
    expect(e.x).toBeCloseTo(3, 5);
  });

  it('is not moved by separateEnemies while others go around it', () => {
    const game = setup();
    const frozen = dummy(game, 1, 0);
    frozen.state = 'frozen';
    const other = dummy(game, 1.3, 0);
    const fx = frozen.x;
    const fz = frozen.z;
    const ox = other.x;
    for (let i = 0; i < 30; i++) game.stepFixed(FIXED_DT);
    expect(frozen.x).toBeCloseTo(fx, 5);
    expect(frozen.z).toBeCloseTo(fz, 5);
    expect(Math.hypot(other.x - frozen.x, other.z - frozen.z)).toBeGreaterThan(Math.hypot(ox - fx, 0));
    expect(other.x).toBeGreaterThan(ox);
    expect(TUNING.enemySeparation).toBeGreaterThan(0);
  });

  it('is not pulled by Gale', () => {
    const game = setup();
    const target = dummy(game, 5, 0);
    const frozen = dummy(game, 5.8, 0);
    frozen.state = 'frozen';
    frozen.vx = 0;
    frozen.vz = 0;
    triggerReaction(game, target, 'gale', 'wind', 'fire');
    expect(frozen.vx).toBe(0);
    expect(frozen.vz).toBe(0);
    expect(frozen.state).toBe('frozen');
  });

  it('holds the health one point above the taming threshold; the first hit after the ice starts wavering', () => {
    const game = setup();
    const e = dummy(game, 4, 0);
    e.maxHp = 100;
    e.hp = 33;
    e.state = 'frozen';
    damageEnemy(game, e, 5, 'fire', 'test', { heroHit: true, castId: 1 });
    expect(e.hp).toBeCloseTo(31, 6);
    expect(e.wavering).toBe(false);
    expect(e.state).toBe('frozen');
    e.state = 'circle';
    damageEnemy(game, e, 5, 'fire', 'test', { heroHit: true, castId: 2 });
    expect(e.hp).toBeCloseTo(26, 6);
    expect(e.wavering).toBe(true);
    expect(e.state).toBe('waver');
  });
});
