import { describe, expect, it } from 'vitest';
import type { HudState } from '../../core/contracts.ts';
import { createInputFrame } from '../entities.ts';
import type { PageHud } from '../run.ts';
import { RunFlow } from '../run.ts';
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

const PAGE: HudState['page'] = { words: ['fire', 'water'], seq: 2, next: 'fire', strength: 1.25 };

class PageRule implements StageRule, PageHud {
  reset(): void {}
  update(): void {}
  archiveHud(): HudState['page'] {
    return PAGE;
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

describe('the page in the HUD', () => {
  it('is null without a rule that has one, and comes from the rule otherwise', async () => {
    const { run, game, ui, tick } = await playing();
    tick();
    expect(ui.lastHud?.page).toBeNull();
    game.rule = new PageRule();
    tick();
    expect(ui.lastHud?.page).toEqual(PAGE);
    run.dispose();
  });
});
