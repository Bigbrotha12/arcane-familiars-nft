import { describe, expect, it } from 'vitest';
import { Game } from '../sim.ts';
import { BOSS_CROWN_HINT, RunFlow, curioDisplayName } from '../run.ts';
import { FROST, FROST_HINTS } from '../stages/frost.ts';
import { MEADOW } from '../stages/meadow.ts';
import type { FrostRule } from '../frost/rule.ts';
import { FROST_ECHO, FROST_ISLETS } from '../../world/frost/layout.ts';
import { HERO_ORDER } from '../tuning.ts';
import type { HudState } from '../../core/contracts.ts';
import { createInputFrame } from '../entities.ts';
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

type HintRule = FrostRule & { hintSteps(): readonly { text: string; done: boolean }[] };

function hintRuleOf(): HintRule {
  return (FROST.createRule as () => HintRule)();
}

function frostGame(): { game: Game; rule: HintRule } {
  const rule = hintRuleOf();
  const def = { ...FROST, createRule: () => rule };
  const game = new Game(
    {
      world: createStubWorld({ layout: FROST_ISLETS }),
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

function makeRun(
  stage: 'frost' | 'meadow',
  islet: number
): {
  run: RunFlow;
  ui: ReturnType<typeof createStubUi>;
  audio: ReturnType<typeof createStubAudio>;
  save: ReturnType<typeof createFreshSave>;
} {
  const audio = createStubAudio();
  const ui = createStubUi();
  const save = createFreshSave();
  save.tutorialDone = true;
  save.storySeen = [`${stage}:opening`];
  const run = new RunFlow({
    stage: createStubStage(),
    world: createStubWorld({ layout: stage === 'frost' ? FROST_ISLETS : (MEADOW.layout as never) }),
    vfx: createStubVfx(),
    audio,
    ui,
    save,
    seed: 13,
    delayScale: 0,
  });
  run.debugGod = true;
  run.startRun({ stage, islet, team: [...HERO_ORDER] });
  return { run, ui, audio, save };
}

describe('Frostpeak Summit hints and flow details', () => {
  it('teaches freeze, then slide, then sweep in order with short lines', () => {
    expect(FROST_HINTS).toEqual([
      'Combine two elements: the foe freezes',
      'Finish a combo or cast: the ice slides',
      'Bowl over 3 at once',
    ]);
    for (const line of FROST_HINTS) expect(line.length).toBeLessThanOrEqual(40);
    const { game, rule } = frostGame();
    const before = rule.hintSteps();
    expect(before.map((s) => s.text)).toEqual([...FROST_HINTS]);
    expect(before.every((s) => !s.done)).toBe(true);

    const hero = game.activeHero();
    const e = game.spawnEnemy('fernhop', hero.x + 4, hero.z);
    e.graceT = 0;
    e.state = 'idle';
    expect(rule.freezeEnemy(game, e)).toBe(true);
    rule.update(game, 1 / 60);
    const frozen = rule.hintSteps();
    expect(frozen.map((s) => s.done)).toEqual([true, false, false]);

    // Walking the block around and letting it thaw must not tick the second lesson.
    rule.update(game, 0.1);
    expect(rule.hintSteps().map((s) => s.done)).toEqual([true, false, false]);

    const block = rule.blocks.find((b) => b.kind === 'enemy' && b.enemyId === e.id);
    expect(block).toBeDefined();
    expect(rule.launchBlock(game, block!, 1, 0)).toBe(true);
    rule.update(game, 1 / 60);
    const launched = rule.hintSteps();
    expect(launched.map((s) => s.done)).toEqual([true, true, false]);

    game.events.push({ type: 'sweep', x: block!.x, z: block!.z });
    rule.update(game, 1 / 60);
    expect(rule.hintSteps().map((s) => s.done)).toEqual([true, true, true]);
  });

  it('names the two Frostpeak curios and keeps the prompts short', () => {
    expect(curioDisplayName('fishingHole')).toBe('Fishing Hole');
    expect(curioDisplayName('woolTent')).toBe('Wool Tent');
    expect(curioDisplayName('brazier')).toBe('Old Brazier');
    expect(curioDisplayName('unknown')).toBe('');
    expect(FROST.startGateText).toBe('Slide the snowman into the wall');
    expect(FROST.startGateText!.length).toBeLessThanOrEqual(40);
    expect(FROST.story.echo).toBe('If you can read this, it is spring. If it is not spring, please hold still.');
    expect(FROST.text.victoryTitle).toBe('Frostpeak Wakes!');
    expect(FROST.text.defeatTitle).toBe('The Winter Holds');
  });

  it('shows the crown hint once when the first sentinels rise and reports the crown, not armour plates', async () => {
    expect(BOSS_CROWN_HINT).toBe('Slide her ice into her crown');
    expect(BOSS_CROWN_HINT.length).toBeLessThanOrEqual(40);
    const { run, ui } = makeRun('frost', 4);
    await flush(40);
    const frame = createInputFrame();
    let sawCrown = false;
    for (let i = 0; i < 1800; i++) {
      run.update(frame, 1 / 60, 1 / 60);
      const hud = ui.lastHud as
        (HudState & { boss?: { crown?: { left: number; total: number }; plates?: unknown } }) | null;
      if (hud?.boss?.crown) {
        expect(hud.boss.plates).toBeUndefined();
        expect(hud.boss.crown.total).toBe(3);
        expect(hud.boss.crown.left).toBeGreaterThanOrEqual(0);
        expect(hud.boss.crown.left).toBeLessThanOrEqual(3);
        sawCrown = true;
      }
    }
    expect(sawCrown).toBe(true);
    expect(ui.hints).toContain(BOSS_CROWN_HINT);
    const lastIndex = ui.hints.lastIndexOf(BOSS_CROWN_HINT);
    expect(ui.hints.slice(lastIndex + 1)).not.toContain(BOSS_CROWN_HINT);
    run.dispose();
  });

  it('plays soft snow footsteps in Frostpeak only', async () => {
    const frame = createInputFrame();
    for (const stage of ['frost', 'meadow'] as const) {
      const { run, audio } = makeRun(stage, 0);
      await flush();
      const hero = run.game!.activeHero();
      for (let i = 0; i < 40; i++) {
        hero.x += 0.08;
        hero.prevX = hero.x;
        run.update(frame, 1 / 60, 1 / 60);
      }
      if (stage === 'frost') {
        expect(audio.count('footstep')).toBeGreaterThanOrEqual(2);
        const steps = audio.played.filter((p) => p.name === 'footstep');
        for (const s of steps) expect(s.gain).toBeLessThan(0.33);
      } else {
        expect(audio.count('footstep')).toBe(0);
      }
      run.dispose();
    }
  });

  it('shows the start gate text and the frozen echo line once on the first islet', async () => {
    const { run, ui } = makeRun('frost', 0);
    await flush();
    const g = run.game!;
    const hero = g.activeHero();
    run.update(createInputFrame(), 1 / 60, 1 / 60);
    expect(ui.lastHud?.objective).toBe('Slide the snowman into the wall');
    hero.x = FROST_ECHO.x;
    hero.z = FROST_ECHO.z;
    run.update(createInputFrame(), 1 / 60, 1 / 60);
    await flush();
    const line = `Frozen in the ice: "${FROST.story.echo!}"`;
    expect(ui.hints).toContain(line);
    run.update(createInputFrame(), 1 / 60, 1 / 60);
    run.update(createInputFrame(), 1 / 60, 1 / 60);
    expect(ui.hints.filter((t) => t === line)).toHaveLength(1);
    run.dispose();
  });

  it('reports frost marks and the frozen ring running out on the HUD', async () => {
    const { run, ui } = makeRun('frost', 1);
    await flush();
    const g = run.game!;
    const hero = g.activeHero();
    const e = g.spawnEnemy('fernhop', hero.x + 3, hero.z);
    e.graceT = 0;
    e.state = 'idle';
    e.frost = 2;
    run.update(createInputFrame(), 1 / 60, 1 / 60);
    let slot = ui.lastHud?.enemies.find((en) => en.frost === 2) as { frost?: number; frozen?: number } | undefined;
    expect(slot).toBeDefined();
    expect(slot!.frozen).toBeUndefined();

    const rule = g.rule as FrostRule;
    expect(rule.freezeEnemy(g, e)).toBe(true);
    e.graceT = 0;
    run.update(createInputFrame(), 1 / 60, 1 / 60);
    slot = ui.lastHud?.enemies.find((en) => en.frost === 0) as { frost?: number; frozen?: number } | undefined;
    expect(slot).toBeDefined();
    const first = slot!.frozen;
    expect(typeof first).toBe('number');
    expect(first!).toBeGreaterThan(0.9);
    for (let i = 0; i < 60; i++) run.update(createInputFrame(), 1 / 60, 1 / 60);
    const later = (
      ui.lastHud?.enemies.find((en) => typeof (en as { frozen?: number }).frozen === 'number') as {
        frozen?: number;
      } | null
    )?.frozen;
    expect(typeof later).toBe('number');
    expect(later!).toBeLessThan(first!);
    run.dispose();
  });

  it('flashes softly when a sweep event arrives', async () => {
    const { run, ui } = makeRun('frost', 1);
    await flush();
    let flashes = 0;
    (ui as unknown as { sweepFlash: () => void }).sweepFlash = () => {
      flashes++;
    };
    run.game!.events.push({ type: 'sweep', x: 1, z: 1 });
    run.update(createInputFrame(), 1 / 60, 1 / 60);
    expect(flashes).toBe(1);
    run.dispose();
  });
});
