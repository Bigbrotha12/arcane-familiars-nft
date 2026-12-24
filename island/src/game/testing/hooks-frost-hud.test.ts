import { describe, expect, it } from 'vitest';
import { RunFlow } from '../run.ts';
import { createInputFrame } from '../entities.ts';
import { FIXED_DT, HERO_ORDER } from '../tuning.ts';
import {
  createFreshSave,
  createStubAudio,
  createStubStage,
  createStubUi,
  createStubVfx,
  createStubWorld,
} from './stubs.ts';

describe('frost enemy HUD field', () => {
  it('copies the optional frost count from EnemyState into enemies[].frost', async () => {
    const world = createStubWorld();
    const vfx = createStubVfx();
    const audio = createStubAudio();
    const stage = createStubStage();
    const ui = createStubUi();
    const save = createFreshSave();
    const run = new RunFlow({ stage, world, vfx, audio, ui, save, seed: 71, delayScale: 0 });
    run.startRun({ stage: 'meadow', islet: 1, team: [...HERO_ORDER], autopilot: true });
    for (let i = 0; i < 10; i++) await Promise.resolve();
    const game = run.game!;
    expect(game).not.toBeNull();
    run.mode = 'playing';
    game.director.state = 'cleared';
    game.enemies.length = 0;
    const e = game.spawnEnemy('fernhop', game.activeHero().x + 3, game.activeHero().z);
    e.graceT = 0;
    e.frost = 2;
    run.update(createInputFrame(), FIXED_DT, FIXED_DT);
    expect(ui.lastHud?.enemies).toHaveLength(1);
    expect(ui.lastHud?.enemies[0]?.frost).toBe(2);

    e.frost = undefined;
    run.update(createInputFrame(), FIXED_DT, FIXED_DT);
    expect(ui.lastHud?.enemies[0]?.frost).toBeUndefined();
    run.dispose();
  });
});
