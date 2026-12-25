import { afterEach, describe, expect, it, vi } from 'vitest';
import type { WildId } from '../../core/contracts.ts';
import { RunFlow } from '../run.ts';
import { createInputFrame } from '../entities.ts';
import { loadSave, setHomeward } from '../save.ts';
import {
  createFreshSave,
  createStubAudio,
  createStubStage,
  createStubUi,
  createStubVfx,
  createStubWorld,
} from './stubs.ts';

async function makeRun() {
  const save = createFreshSave();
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
  const frame = createInputFrame();
  run.initForRun({ islet: 1 });
  await flush();
  const step = () => run.update(frame, 1 / 60, 1 / 60);
  const tame = (wild: WildId) => {
    const g = run.game!;
    g.stats.tamed.push(wild);
    g.addAssist(wild);
    g.events.push({ type: 'tamed', wild, name: wild });
    step();
  };
  const end = async (won: boolean) => {
    const g = run.game!;
    if (won) g.events.push({ type: 'bossPurified' });
    else for (const h of g.heroes) Object.assign(h, { hp: 0, down: true });
    g.mode = won ? 'victory' : 'defeat';
    if (!won) g.events.push({ type: 'defeat' } as never);
    for (let i = 0; i < 400 && ui.summaries.length === 0; i++) {
      step();
      await flush(3);
    }
    expect(ui.summaries.length).toBe(1);
    return ui.summaries[0]!;
  };
  return { run, ui, save, frame, step, tame, end };
}

async function flush(n = 20) {
  for (let i = 0; i < n; i++) await Promise.resolve();
}

describe('which tamed friend comes home', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('only the last new friend joins the collection, and only when the run ends', async () => {
    const h = await makeRun();
    h.tame('fernhop');
    h.tame('zephyrPip');
    expect(h.save.tamed).toEqual([]);
    const s = await h.end(true);
    expect(h.save.tamed).toEqual(['zephyrPip']);
    expect(h.save.homeward).toBeNull();
    expect(s.unlocked).toEqual(['zephyrPip']);
    expect(s.released).toEqual(['fernhop']);
    expect(h.ui.friendChoices).toEqual([]);
  });

  it('a lost run brings the friend home too', async () => {
    const h = await makeRun();
    h.tame('honeyguard');
    const s = await h.end(false);
    expect(s.won).toBe(false);
    expect(h.save.tamed).toEqual(['honeyguard']);
  });

  it('ending with an old friend unlocks nothing', async () => {
    const h = await makeRun();
    h.save.tamed = ['fernhop'];
    h.tame('zephyrPip');
    h.tame('fernhop');
    const s = await h.end(true);
    expect(h.save.tamed).toEqual(['fernhop']);
    expect(s.unlocked).toEqual([]);
    expect(s.released).toEqual(['zephyrPip']);
  });

  it('Kindred with two new friends asks and brings one', async () => {
    const h = await makeRun();
    h.run.game!.boons.add('kindred');
    h.tame('fernhop');
    h.tame('zephyrPip');
    h.ui.friendPick = () => 'fernhop';
    const s = await h.end(true);
    expect(h.ui.friendChoices).toEqual([['zephyrPip', 'fernhop']]);
    expect(h.save.tamed).toEqual(['fernhop']);
    expect(s.released).toEqual(['zephyrPip']);
  });

  it('Kindred does not ask when only one is new or both are the same kind', async () => {
    const h = await makeRun();
    h.save.tamed = ['fernhop'];
    h.run.game!.boons.add('kindred');
    h.tame('zephyrPip');
    h.tame('fernhop');
    await h.end(true);
    expect(h.save.tamed).toEqual(['fernhop', 'zephyrPip']);
    expect(h.ui.friendChoices).toEqual([]);

    const twins = await makeRun();
    twins.run.game!.boons.add('kindred');
    twins.tame('fernhop');
    twins.tame('fernhop');
    await twins.end(true);
    expect(twins.save.tamed).toEqual(['fernhop']);
    expect(twins.ui.friendChoices).toEqual([]);
  });

  it.each(['title', 'restart'] as const)('leaving by %s brings the friend home', async (action) => {
    const h = await makeRun();
    h.tame('fernhop');
    h.ui.pauseQueue.push({ action, settings: h.save.settings });
    h.frame.pausePressed = true;
    h.step();
    h.frame.pausePressed = false;
    await flush();
    expect(h.save.tamed).toEqual(['fernhop']);
    expect(h.save.homeward).toBeNull();
    if (action === 'restart') h.step();
    expect(h.ui.hints.some((t) => t?.includes('came home with you'))).toBe(true);
  });

  it('a page closed in the middle of a run keeps the friend', () => {
    const data = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => void data.set(k, v),
    });
    const save = loadSave();
    setHomeward(save, 'driftshell');
    expect(save.tamed).toEqual([]);
    const loaded = loadSave();
    expect(loaded.tamed).toEqual(['driftshell']);
    expect(loaded.homeward).toBeNull();
  });

  it('the tame prompt names the new friend that would leave, with one tip', async () => {
    const h = await makeRun();
    h.tame('fernhop');
    expect(h.ui.lastHud?.allies?.[0]?.isNew).toBe(true);
    const g = h.run.game!;
    const hero = g.activeHero();
    const meet = (wild: WildId) => {
      const e = g.spawnEnemy(wild, hero.x + 0.8, hero.z);
      Object.assign(e, { state: 'waver', wavering: true, waverUsed: true, waverT: 8, hp: 10, graceT: 0 });
      h.step();
      h.step();
      const prompt = h.ui.lastHud?.tamePrompt;
      g.enemies.splice(g.enemies.indexOf(e), 1);
      h.step();
      return prompt;
    };
    expect(meet('fernhop')?.replaces).toBeNull();
    expect(meet('honeyguard')?.replaces).toBe('Fernhop');
    expect(h.ui.hints.filter((t) => t?.startsWith('Your choice:')).length).toBe(1);
    expect(h.ui.hints.at(-1) ?? '').not.toContain('Your choice:');
    g.boons.add('kindred');
    expect(meet('honeyguard')?.replaces).toBeNull();
  });
});
