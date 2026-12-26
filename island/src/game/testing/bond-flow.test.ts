import { describe, expect, it } from 'vitest';
import type { PlayableId } from '../../core/contracts.ts';
import { noPoints } from '../bond.ts';
import { createInputFrame } from '../entities.ts';
import { RunFlow } from '../run.ts';
import { PLAYABLES } from '../tuning.ts';
import {
  createFreshSave,
  createStubAudio,
  createStubStage,
  createStubUi,
  createStubVfx,
  createStubWorld,
} from './stubs.ts';

const TEAM: PlayableId[] = ['cinderKit', 'cometPup', 'rippleDrake'];

async function flush(n = 30): Promise<void> {
  for (let i = 0; i < n; i++) await Promise.resolve();
}

async function makeRun(save = createFreshSave()) {
  save.tutorialDone = true;
  const ui = createStubUi();
  const run = new RunFlow({
    stage: createStubStage(),
    world: createStubWorld(),
    vfx: createStubVfx(),
    audio: createStubAudio(),
    ui,
    save,
    seed: 7,
    delayScale: 0,
  });
  run.initForRun({ islet: 1 });
  await flush();
  const frame = createInputFrame();
  const step = () => run.update(frame, 1 / 60, 1 / 60);
  const clearArena = async (islet: number) => {
    run.game!.events.push({ type: 'arenaCleared', islet });
    step();
    await flush();
  };
  const end = async (won: boolean) => {
    const g = run.game!;
    const shown = ui.summaries.length;
    if (!won) for (const h of g.heroes) Object.assign(h, { hp: 0, down: true });
    g.mode = won ? 'victory' : 'defeat';
    g.events.push({ type: won ? 'bossPurified' : 'defeat' });
    for (let i = 0; i < 400 && ui.summaries.length === shown; i++) {
      step();
      await flush(3);
    }
    return ui.summaries.at(-1)!;
  };
  const xp = () => TEAM.map((id) => save.bonds[id]?.xp ?? 0);
  return { run, ui, save, step, clearArena, end, xp };
}

describe('bond XP from a run', () => {
  it('a win gives the team its XP once, before the summary shows it', async () => {
    const h = await makeRun();
    h.run.game!.events.push({ type: 'bossPurified' });
    const summary = await h.end(true);
    for (let i = 0; i < 30; i++) h.step();
    await flush();
    expect(h.xp()).toEqual([100, 100, 100]);
    expect(Object.keys(h.save.bonds)).toHaveLength(3);
    expect(summary.bonds).toEqual(TEAM.map((id) => ({ id, from: 0, to: 100 })));
  });

  it('a loss counts the arenas cleared in it, each once', async () => {
    const h = await makeRun();
    await h.clearArena(1);
    await h.clearArena(1);
    await h.clearArena(2);
    await h.end(false);
    expect(h.xp()).toEqual([30, 30, 30]);
    const none = await makeRun();
    await none.end(false);
    expect(none.xp()).toEqual([0, 0, 0]);
  });

  it('leaving or starting again gives nothing, and the next run counts from zero', async () => {
    const h = await makeRun();
    await h.clearArena(1);
    h.ui.pauseQueue.push({ action: 'restart', settings: h.save.settings });
    h.run.requestPause();
    await flush();
    expect(h.xp()).toEqual([0, 0, 0]);
    await h.end(false);
    expect(h.xp()).toEqual([0, 0, 0]);
    h.run.startRun({ islet: 1 });
    await flush();
    await h.clearArena(1);
    h.run.enterTitle();
    await flush();
    expect(h.xp()).toEqual([0, 0, 0]);
  });

  it('the points are in the next game, with whoever is on the team', async () => {
    const save = createFreshSave();
    save.tamed = ['fernhop'];
    save.bonds = {
      cinderKit: { xp: 100, points: { ...noPoints(), attack: 1 } },
      fernhop: { xp: 100, points: { ...noPoints(), arcane: 1 } },
    };
    const h = await makeRun(save);
    expect(h.run.game!.heroes.map((x) => x.attackMul)).toEqual([1.02, 1, 1]);
    h.run.startRun({ islet: 1, team: ['cometPup', 'fernhop', 'rippleDrake'] });
    await flush();
    const { game } = h.run;
    const fern = game!.heroes[1]!;
    expect(game!.heroes.map((x) => x.arcaneMul)).toEqual([1, 1.02, 1]);
    game!.beginCast(fern);
    expect(game!.powerOf(fern.castId)).toBe(1.02);
  });
});

describe('the team page and the bond', () => {
  it('opens once a point has been earned, even with nobody tamed, and stores moved points at once', async () => {
    const h = await makeRun();
    await h.end(true);
    h.ui.summaryResolve!('title');
    await flush();
    h.ui.titleResolve!('play');
    await flush();
    expect(h.ui.teamSelectCalls).toBe(1);
    const options = h.ui.teamSelectOptions[0]!;
    expect(options.bonds!.cinderKit!.xp).toBe(100);
    options.onBond!('cinderKit', { xp: 100, points: { ...noPoints(), speed: 1 } });
    expect(h.save.bonds.cinderKit!.points.speed).toBe(1);
    expect(h.save.bonds.cometPup!.points.speed).toBe(0);
    h.ui.teamSelectResolve!([...TEAM]);
    await flush();
    expect(h.run.game!.heroes[0]!.speed).toBeCloseTo(PLAYABLES.cinderKit.speed * 1.02, 9);
  });

  it('plays again at once, also with a new point to place', async () => {
    const h = await makeRun();
    await h.end(true);
    h.ui.summaryResolve!('retry');
    await flush();
    expect(h.ui.teamSelectCalls).toBe(0);
    expect(h.run.mode).not.toBe('summary');
  });

  it('a lost run names no friend from the run before it', async () => {
    const h = await makeRun();
    h.run.game!.addAssist('fernhop');
    expect((await h.end(true)).unlocked).toEqual(['fernhop']);
    h.run.startRun({ islet: 1 });
    await flush();
    expect((await h.end(false)).unlocked).toEqual([]);
  });
});
