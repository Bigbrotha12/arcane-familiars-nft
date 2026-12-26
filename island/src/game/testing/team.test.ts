import { describe, expect, it } from 'vitest';
import { RunFlow } from '../run.ts';
import { createInputFrame } from '../entities.ts';
import {
  createStubAudio,
  createStubStage,
  createStubUi,
  createStubVfx,
  createStubWorld,
  createFreshSave,
} from './stubs.ts';

function makeRun(seed = 101) {
  const save = createFreshSave();
  const ui = createStubUi();
  const run = new RunFlow({
    stage: createStubStage(),
    world: createStubWorld(),
    vfx: createStubVfx(),
    audio: createStubAudio(),
    ui,
    save,
    seed,
    delayScale: 0,
  });
  const frame = createInputFrame();
  return { run, ui, save, frame };
}

async function flush(n = 20) {
  for (let i = 0; i < n; i++) await Promise.resolve();
}

describe('team selection flow', () => {
  it('with nothing unlocked Play starts straight away with the starters', async () => {
    const h = makeRun();
    h.run.init();
    expect(h.run.mode).toBe('title');
    h.ui.titleResolve?.('play');
    await flush();
    expect(h.ui.teamSelectCalls).toBe(0);
    expect(h.run.mode).toBe('playing');
    expect(h.run.game?.team).toEqual(['cinderKit', 'cometPup', 'rippleDrake']);
    expect(h.run.game?.heroes.map((x) => x.id)).toEqual(['cinderKit', 'cometPup', 'rippleDrake']);
  });

  it('with an unlocked wild, Play opens the team screen, starts the chosen team, and remembers it', async () => {
    const h = makeRun();
    h.save.tutorialDone = true;
    h.save.tamed = ['fernhop'];
    h.run.init();
    h.ui.titleResolve?.('play');
    await flush();
    expect(h.ui.teamSelectCalls).toBe(1);
    expect(h.ui.teamSelectOptions[0]).toEqual({
      unlocked: ['fernhop'],
      stage: 'meadow',
      team: ['cinderKit', 'cometPup', 'rippleDrake'],
      bonds: {},
      onBond: expect.any(Function),
    });
    expect(h.run.mode).toBe('title'); // waiting on the team screen
    const picked = ['fernhop', 'cinderKit', 'rippleDrake'] as const;
    h.ui.teamSelectResolve?.([...picked]);
    await flush();
    expect(h.run.mode).toBe('playing');
    expect(h.run.team).toEqual([...picked]);
    expect(h.save.team).toEqual([...picked]);
    expect(h.run.game?.heroes.map((x) => x.id)).toEqual([...picked]);
    h.run.update(h.frame, 1 / 60, 1 / 60);
    expect(h.ui.lastHud?.heroes.map((x) => x.id)).toEqual([...picked]);
  });

  it('null from the team screen returns to the title without starting a run', async () => {
    const h = makeRun();
    h.save.tutorialDone = true;
    h.save.tamed = ['zephyrPip'];
    h.run.init();
    h.ui.titleResolve?.('play');
    await flush();
    expect(h.ui.teamSelectCalls).toBe(1);
    h.ui.teamSelectResolve?.(null);
    await flush();
    expect(h.ui.titleCalls).toBe(2);
    expect(h.run.mode).toBe('title');
    expect(h.run.game).toBeNull();
  });

  it('tutorial always uses the starters even when wilds are unlocked and saved on the team', async () => {
    const h = makeRun();
    h.save.tutorialDone = false;
    h.save.tamed = ['fernhop', 'zephyrPip', 'honeyguard'];
    h.save.team = ['fernhop', 'zephyrPip', 'honeyguard'];
    h.run.init();
    h.ui.titleResolve?.('play');
    await flush();
    expect(h.run.mode).toBe('playing');
    expect(h.run.tutorialActive).toBe(true);
    expect(h.run.team).toEqual(['cinderKit', 'cometPup', 'rippleDrake']);
    expect(h.run.game?.heroes.map((x) => x.id)).toEqual(['cinderKit', 'cometPup', 'rippleDrake']);
    expect(h.ui.teamSelectCalls).toBe(0);
  });

  it('tutorial choice from the title also restarts the tutorial with starters', async () => {
    const h = makeRun();
    h.save.tutorialDone = true;
    h.save.tamed = ['fernhop'];
    h.save.team = ['fernhop', 'cometPup', 'rippleDrake'];
    h.run.init();
    h.ui.titleResolve?.('tutorial');
    await flush();
    expect(h.run.tutorialActive).toBe(true);
    expect(h.run.team).toEqual(['cinderKit', 'cometPup', 'rippleDrake']);
    expect(h.ui.teamSelectCalls).toBe(0);
  });

  it('explicit autoplay/skip/URL team starts directly with the three wilds, even before unlock', async () => {
    const h = makeRun();
    await h.run.boot({ skipGate: true, autoplay: true, team: ['fernhop', 'zephyrPip', 'honeyguard'] });
    await flush(4);
    expect(h.ui.teamSelectCalls).toBe(0);
    expect(h.ui.gateCalls).toBe(0);
    expect(h.run.mode).toBe('playing');
    expect(h.run.game?.team).toEqual(['fernhop', 'zephyrPip', 'honeyguard']);
    expect(h.run.game?.heroes.map((x) => x.id)).toEqual(['fernhop', 'zephyrPip', 'honeyguard']);
    expect(h.run.game?.heroes.map((x) => x.element)).toEqual(['earth', 'wind', 'earth']);
  });

  it('summary carries the team and first-time unlocks; Play again offers the team screen only after an unlock', async () => {
    const h = makeRun();
    h.save.tutorialDone = true;
    h.save.tamed = ['fernhop', 'zephyrPip', 'honeyguard'];
    h.save.team = ['fernhop', 'zephyrPip', 'honeyguard'];
    h.run.initForRun({ islet: 1 });
    await flush(20);
    const g = h.run.game!;
    expect(g.team).toEqual(['fernhop', 'zephyrPip', 'honeyguard']);
    // clear the run and tame a new wild via event (first time unlock)
    h.save.tamed = [];
    // restoring unlocks manually is not realistic; mark a new one by removing only from saved list above
    g.addAssist('fernhop');
    g.events.push({ type: 'tamed', wild: 'fernhop', name: 'Fernhop' });
    h.run.update(h.frame, 1 / 60, 1 / 60);
    expect(h.save.tamed).toEqual([]);
    const seen = h.ui.hints.filter((t): t is string => typeof t === 'string');
    expect(seen.some((t) => t.startsWith('Fernhop is a new friend!'))).toBe(true);
    g.events.push({ type: 'bossPurified' });
    g.mode = 'victory';
    for (let i = 0; i < 200; i++) {
      h.run.update(h.frame, 1 / 60, 1 / 60);
      if (h.ui.summaries.length > 0) break;
    }
    expect(h.ui.summaries.length).toBe(1);
    const summary = h.ui.summaries[0]!;
    expect(summary.team).toEqual(['fernhop', 'zephyrPip', 'honeyguard']);
    expect(summary.unlocked).toEqual(['fernhop']);
    // a new unlock is offered at once on Play again
    h.ui.summaryResolve?.('retry');
    await flush(20);
    expect(h.ui.teamSelectCalls).toBe(1);
    h.ui.teamSelectResolve?.(['fernhop', 'cinderKit', 'cometPup']);
    await flush(20);
    expect(h.run.mode).toBe('playing');
    expect(h.run.team).toEqual(['fernhop', 'cinderKit', 'cometPup']);
    // nothing new in the next run: Play again keeps the team and skips the screen
    const g2 = h.run.game!;
    g2.events.push({ type: 'bossPurified' });
    g2.mode = 'victory';
    for (let i = 0; i < 200 && h.ui.summaries.length < 2; i++) {
      h.run.update(h.frame, 1 / 60, 1 / 60);
      await flush(2);
    }
    h.ui.summaryResolve?.('retry');
    await flush(20);
    expect(h.ui.teamSelectCalls).toBe(1);
    expect(h.run.mode).toBe('playing');
    expect(h.run.team).toEqual(['fernhop', 'cinderKit', 'cometPup']);
  });

  it('pause receives the current team and restart from pause keeps it', async () => {
    const h = makeRun();
    h.save.tutorialDone = true;
    h.save.tamed = ['fernhop', 'zephyrPip', 'honeyguard'];
    h.save.team = ['fernhop', 'zephyrPip', 'honeyguard'];
    h.run.initForRun({ islet: 0 });
    const oldGame = h.run.game;
    h.ui.pauseQueue.push({ action: 'restart', settings: h.save.settings });
    h.frame.pausePressed = true;
    h.run.update(h.frame, 1 / 60, 1 / 60);
    h.frame.pausePressed = false;
    await flush(20);
    expect(h.ui.pauseTeams[0]).toEqual(['fernhop', 'zephyrPip', 'honeyguard']);
    expect(h.run.mode).toBe('playing');
    expect(h.run.game).not.toBe(oldGame);
    expect(h.run.team).toEqual(['fernhop', 'zephyrPip', 'honeyguard']);
  });
});
