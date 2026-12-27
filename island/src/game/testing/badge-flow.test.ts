import { describe, expect, it, vi } from 'vitest';
import type { PlayableId } from '../../core/contracts.ts';
import { createInputFrame } from '../entities.ts';
import { RunFlow } from '../run.ts';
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
  return { run, ui, save, step, clearArena, end };
}

describe('badges in a run', () => {
  it('tells one earned in play right away and lists it in the summary', async () => {
    const h = await makeRun();
    h.run.game!.events.push({ type: 'combo', id: 'steam' });
    h.step();
    h.step();
    expect(h.ui.badgeNotes).toEqual(['combo-1']);
    const summary = await h.end(true);
    expect(summary.badges).toEqual(expect.arrayContaining(['combo-1', 'freed-meadow', 'no-faint']));
    expect(h.ui.badgeNotes).toEqual(['combo-1']);
    expect(h.save.feats.winners).toEqual(TEAM);
  });

  it('a lost run frees nobody', async () => {
    const h = await makeRun();
    const summary = await h.end(false);
    expect(summary.badges).toEqual([]);
    expect(h.save.feats.winners).toEqual([]);
  });

  it('the bot earns nothing', async () => {
    const h = await makeRun();
    h.run.initForRun({ islet: 1, autopilot: true });
    await flush();
    await h.end(true);
    expect(h.save.feats.badges).toEqual([]);
  });

  it('the title opens the book, gives a name and forgets what is new', async () => {
    const h = await makeRun();
    h.save.tamed = ['fernhop'];
    h.run.dispose();
    void h.run.boot({ skipGate: true });
    await flush();
    expect(h.ui.titleOptions.at(-1)!.badges).toEqual({ earned: 1, fresh: 1 });
    const shown = h.ui.titleCalls;
    h.ui.titleResolve!('book' as never);
    await flush(60);
    expect(h.ui.books).toHaveLength(1);
    expect(h.save.card).not.toBeNull();
    expect(h.save.feats.fresh).toEqual([]);
    expect(h.ui.titleCalls).toBeGreaterThan(shown);
  });

  it('opens the save page from the title, and puts a save that is brought in to use', async () => {
    const h = await makeRun();
    h.run.enterTitle();
    await flush();
    h.ui.titleResolve!('save' as never);
    await flush(60);
    const book = h.ui.books[0]!;
    expect(book).toMatchObject({ page: 'save', incoming: undefined });
    h.save.settings.music = 0.2;
    vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} });
    const next = createFreshSave();
    Object.assign(next, { tutorialDone: true, tamed: ['fernhop'], bestSeconds: 400 });
    expect(book.onRestore(next)).toBe(true);
    vi.unstubAllGlobals();
    expect(h.save.tamed).toEqual(['fernhop']);
    expect(h.save.settings.music).toBe(0.2);
    expect(h.save.feats.badges).toContain('friend-1');
    expect(h.save.card).not.toBeNull();
    expect(h.ui.titleOptions.at(-1)!.tamed).toEqual([]);
  });

  it('offers a save from a link once, before the first title', async () => {
    const ui = createStubUi();
    const run = new RunFlow({
      stage: createStubStage(),
      world: createStubWorld(),
      vfx: createStubVfx(),
      audio: createStubAudio(),
      ui,
      save: createFreshSave(),
      seed: 7,
      delayScale: 0,
    });
    void run.boot({ skipGate: true, incoming: '#save=AF1x' });
    await flush(80);
    expect(ui.books).toHaveLength(1);
    expect(ui.books[0]).toMatchObject({ page: 'save', incoming: '#save=AF1x' });
    expect(ui.titleCalls).toBe(1);
    run.enterTitle();
    await flush(60);
    expect(ui.books).toHaveLength(1);
  });
});
