import { describe, expect, it } from 'vitest';
import { Game } from '../sim.ts';
import { RunFlow, BOSS_DRINK_HINT, curioDisplayName } from '../run.ts';
import { EMBER } from '../stages/ember.ts';
import type { EmberRule } from '../ember/rule.ts';
import { EMBER_ISLETS } from '../../world/ember/layout.ts';
import { HERO_ORDER } from '../tuning.ts';
import type { HudState } from '../../core/contracts.ts';
import { createInputFrame } from '../entities.ts';
import { MEADOW } from '../stages/meadow.ts';
import {
  createFreshSave,
  createStubAudio,
  createStubStage,
  createStubUi,
  createStubVfx,
  createStubWorld,
} from './stubs.ts';

async function flush(n = 30): Promise<void> {
  for (let i = 0; i < n; i++) await Promise.resolve();
}

type HintRule = EmberRule & { hintSteps(): readonly { text: string; done: boolean }[] };

function hintRuleOf(): HintRule {
  return (EMBER.createRule as () => HintRule)();
}

function emberGame(): { game: Game; rule: HintRule } {
  const rule = hintRuleOf();
  const def = { ...EMBER, createRule: () => rule };
  const game = new Game(
    {
      world: createStubWorld({ layout: EMBER_ISLETS }),
      vfx: createStubVfx(),
      audio: createStubAudio(),
      stage: createStubStage(),
    },
    101,
    HERO_ORDER,
    def
  );
  game.placeAtIslet(1);
  game.frame = createInputFrame();
  return { game, rule };
}

describe('Ember Hollow hints and flow details', () => {
  it('teaches the two lava reactions in order and marks each done once', () => {
    const { game, rule } = emberGame();
    const before = rule.hintSteps();
    expect(before.map((s) => s.text)).toEqual([
      'React near lava: it turns to glass',
      'React beside the glass to shatter it',
    ]);
    expect(before.every((s) => !s.done)).toBe(true);
    expect(before.every((s) => s.text.length <= 40)).toBe(true);
    const practice = rule.pools.findIndex((p) => p.islet === 0);
    expect(rule.hardenPool(game, practice)).toBe(true);
    expect(rule.burstPool(game, practice)).toBe(true);
    expect(rule.hintSteps().every((s) => !s.done)).toBe(true);
    const index = rule.pools.findIndex((p) => p.islet === 1);
    expect(index).toBeGreaterThanOrEqual(0);
    expect(rule.hardenPool(game, index)).toBe(true);
    const glassed = rule.hintSteps();
    expect(glassed.map((s) => s.done)).toEqual([true, false]);
    expect(rule.burstPool(game, index)).toBe(true);
    const shattered = rule.hintSteps();
    expect(shattered.map((s) => s.done)).toEqual([true, true]);
  });

  it('names the two Ember Hollow curios and keeps every curio prompt short', () => {
    expect(curioDisplayName('brazier')).toBe('Old Brazier');
    expect(curioDisplayName('spring')).toBe('Hot Spring');
    expect(curioDisplayName('pool')).toBe('Glowing Pool');
    expect(curioDisplayName('nest')).toBe('Familiar Nest');
    expect(curioDisplayName('unknown')).toBe('');
  });

  it('keeps the boss drink hint within the phone limit and shows it once when the Titan walks', async () => {
    expect(BOSS_DRINK_HINT).toBe('Cool the pool before he drinks');
    expect(BOSS_DRINK_HINT.length).toBeLessThanOrEqual(40);
    const world = createStubWorld({ layout: EMBER_ISLETS });
    const audio = createStubAudio();
    const ui = createStubUi();
    const save = createFreshSave();
    save.tutorialDone = true;
    save.storySeen = ['ember:opening'];
    const run = new RunFlow({
      stage: createStubStage(),
      world,
      vfx: createStubVfx(),
      audio,
      ui,
      save,
      seed: 7,
      delayScale: 0,
    });
    run.debugGod = true;
    run.startRun({ stage: 'ember', islet: 4, team: [...HERO_ORDER] });
    await flush(40);
    const frame = createInputFrame();
    let sawHint = 0;
    let thirstSeen = -1;
    for (let i = 0; i < 1400; i++) {
      run.update(frame, 1 / 60, 1 / 60);
      if (ui.hints.includes(BOSS_DRINK_HINT)) sawHint = 1;
      if (thirstSeen < 0) {
        const hud = ui.lastHud as (HudState & { boss?: { thirst?: number | null; plates?: unknown } }) | null;
        if (hud?.boss && typeof hud.boss.thirst === 'number') {
          expect(hud.boss.plates).toBeUndefined();
          thirstSeen = hud.boss.thirst;
        }
      }
    }
    expect(sawHint).toBe(1);
    expect(thirstSeen).toBeGreaterThanOrEqual(0);
    expect(thirstSeen).toBeLessThanOrEqual(1);
    const count = ui.hints.filter((h) => h === BOSS_DRINK_HINT).length;
    expect(count).toBe(1);
    run.dispose();
  });

  it('plays quiet footsteps on basalt in Ember Hollow only', async () => {
    const make = (stage: 'ember' | 'meadow') => {
      const audio = createStubAudio();
      const save = createFreshSave();
      save.tutorialDone = true;
      save.storySeen = [`${stage}:opening`];
      const run = new RunFlow({
        stage: createStubStage(),
        world: createStubWorld({ layout: stage === 'ember' ? EMBER_ISLETS : (MEADOW.layout as never) }),
        vfx: createStubVfx(),
        audio,
        ui: createStubUi(),
        save,
        seed: 9,
        delayScale: 0,
      });
      run.startRun({ stage, islet: 0, team: [...HERO_ORDER] });
      return { run, audio };
    };
    const frame = createInputFrame();
    for (const stage of ['ember', 'meadow'] as const) {
      const { run, audio } = make(stage);
      await flush();
      const hero = run.game!.activeHero();
      for (let i = 0; i < 40; i++) {
        hero.x += 0.08;
        hero.prevX = hero.x;
        run.update(frame, 1 / 60, 1 / 60);
      }
      if (stage === 'ember') expect(audio.count('footstep')).toBeGreaterThanOrEqual(2);
      else expect(audio.count('footstep')).toBe(0);
      run.dispose();
    }
  });
});
