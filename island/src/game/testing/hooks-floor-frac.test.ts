import { describe, expect, it } from 'vitest';
import type { Game } from '../sim.ts';
import { Game as GameClass } from '../sim.ts';
import type { EnemyState } from '../entities.ts';
import { createInputFrame } from '../entities.ts';
import { MEADOW } from '../stages/meadow.ts';
import { TUNING } from '../tuning.ts';
import { damageEnemy } from '../combat.ts';
import { createStubAudio, createStubStage, createStubVfx, createStubWorld } from './stubs.ts';

function setup() {
  const world = createStubWorld();
  const vfx = createStubVfx();
  const audio = createStubAudio();
  const stage = createStubStage();
  const game = new GameClass({ world, vfx, audio, stage }, 61, undefined, MEADOW);
  game.placeAtIslet(0);
  game.frame = createInputFrame();
  return game;
}

function dummy(game: Game, hp: number, maxHp = hp): EnemyState {
  const e = game.spawnEnemy('fernhop', 4, 0);
  e.graceT = 0;
  e.state = 'stunned';
  e.stunT = 999;
  e.hp = hp;
  e.maxHp = maxHp;
  return e;
}

describe('damageEnemy floorFrac', () => {
  it('keeps hp at or above max(floorFrac, tameThreshold) * maxHp + 1 and never starts wavering', () => {
    const game = setup();
    const e = dummy(game, 200);
    const floor = Math.max(0.5, TUNING.enemies.tameThreshold) * 200 + 1;
    const dealt = damageEnemy(game, e, 9999, null, 'test', {
      heroHit: true,
      floorFrac: 0.5,
      castId: 1,
    });
    expect(e.hp).toBe(floor);
    expect(dealt).toBe(200 - floor);
    expect(e.hp).toBeGreaterThanOrEqual(TUNING.enemies.tameThreshold * e.maxHp + 1);
    expect(e.wavering).toBe(false);
    expect(e.state).not.toBe('waver');

    const low = dummy(game, 200);
    damageEnemy(game, low, 9999, null, 'test', { heroHit: true, floorFrac: 0.05, castId: 2 });
    expect(low.hp).toBe(Math.max(0.05, TUNING.enemies.tameThreshold) * 200 + 1);
    expect(low.wavering).toBe(false);
  });

  it('does not lower an enemy already below the floor and never waver with it', () => {
    const game = setup();
    const e = dummy(game, 20, 100);
    e.waverUsed = false;
    const dealt = damageEnemy(game, e, 5, null, 'test', {
      heroHit: true,
      floorFrac: 0.3,
      castId: 3,
    });
    expect(dealt).toBe(0);
    expect(e.hp).toBe(20);
    expect(e.wavering).toBe(false);
    expect(e.state).toBe('stunned');
  });

  it('still starts wavering without floorFrac', () => {
    const game = setup();
    const e = dummy(game, 40, 100);
    damageEnemy(game, e, 15, null, 'test', { heroHit: true, castId: 4 });
    expect(e.hp).toBe(25);
    expect(e.wavering).toBe(true);
    expect(e.state).toBe('waver');
  });
});
