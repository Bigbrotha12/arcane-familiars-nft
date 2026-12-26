import { describe, expect, it } from 'vitest';
import type { HudState } from '../../core/contracts.ts';
import { createInputFrame } from '../entities.ts';
import type { ShadeHud } from '../run.ts';
import { RunFlow } from '../run.ts';
import { loseHero } from '../senses.ts';
import type { StageRule } from '../stages/types.ts';
import { FIXED_DT, HERO_ORDER } from '../tuning.ts';
import {
  createFreshSave,
  createStubAudio,
  createStubStage,
  createStubUi,
  createStubVfx,
  createStubWorld,
} from './stubs.ts';

const SHADE = { hidden: true, charge: 0.5, left: 0.8, lockout: 0 };

class ShadeRule implements StageRule, ShadeHud {
  reset(): void {}
  update(): void {}
  hud(): HudState['shade'] {
    return SHADE;
  }
}

async function playing() {
  const ui = createStubUi();
  const run = new RunFlow({
    stage: createStubStage(),
    world: createStubWorld(),
    vfx: createStubVfx(),
    audio: createStubAudio(),
    ui,
    save: createFreshSave(),
    seed: 71,
    delayScale: 0,
  });
  run.startRun({ stage: 'meadow', islet: 1, team: [...HERO_ORDER], autopilot: true });
  for (let i = 0; i < 10; i++) await Promise.resolve();
  const game = run.game!;
  run.mode = 'playing';
  game.director.state = 'cleared';
  game.enemies.length = 0;
  const tick = () => run.update(createInputFrame(), FIXED_DT, FIXED_DT);
  return { run, game, ui, tick };
}

describe('shade in the HUD', () => {
  it('is null without a rule that hides, and comes from the rule otherwise', async () => {
    const { run, game, ui, tick } = await playing();
    tick();
    expect(ui.lastHud?.shade).toBeNull();
    game.rule = new ShadeRule();
    tick();
    expect(ui.lastHud?.shade).toEqual(SHADE);
    run.dispose();
  });

  it('marks the wild enemies that quietly lost the hero, not those after a cloak', async () => {
    const { run, game, ui, tick } = await playing();
    const hero = game.activeHero();
    const e = game.spawnEnemy('fernhop', hero.x + 3, hero.z);
    e.graceT = 0;
    tick();
    expect(ui.lastHud?.enemies[0]?.lost).toBe(false);
    loseHero(game, hero.x, hero.z, 5, 'cloak', false);
    tick();
    expect(ui.lastHud?.enemies[0]?.lost).toBe(false);
    loseHero(game, hero.x, hero.z, 5, 'shade', true);
    tick();
    expect(ui.lastHud?.enemies[0]?.lost).toBe(true);
    run.dispose();
  });
});
