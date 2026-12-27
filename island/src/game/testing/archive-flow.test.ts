import { afterEach, describe, expect, it } from 'vitest';
import type { MusicState, StageId, StoryCard } from '../../core/contracts.ts';
import { ARCHIVE_ISLETS } from '../../world/archive/layout.ts';
import type { ReaderBoss } from '../archive/reader.ts';
import { CURIO_PROMPTS } from '../archive/tuning-rule.ts';
import { createInputFrame } from '../entities.ts';
import { BOSS_WORDS_HINT, ENDING_SEEN, PAGE_HINTS, RunFlow, curioDisplayName, stageInSentence } from '../run.ts';
import { SAVE_KEY, STAGES_KEY, STAGE_IDS, loadSave } from '../save.ts';
import { ARCHIVE } from '../stages/archive.ts';
import { stageById } from '../stages/index.ts';
import { HERO_ORDER } from '../tuning.ts';
import {
  createFreshSave,
  createStubAudio,
  createStubStage,
  createStubUi,
  createStubVfx,
  createStubWorld,
} from './stubs.ts';

const DT = 1 / 60;

async function flush(n = 30): Promise<void> {
  for (let i = 0; i < n; i++) await Promise.resolve();
}

function installStorage(): Map<string, string> {
  const data = new Map<string, string>();
  (globalThis as unknown as { localStorage: unknown }).localStorage = {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, String(v)),
  };
  return data;
}

afterEach(() => {
  delete (globalThis as unknown as { localStorage?: unknown }).localStorage;
});

interface EndingCalls {
  shown: number;
  canSkip?: boolean;
  summariesBefore?: number;
  replay: (() => Promise<void>) | null | undefined;
}

function makeRun(options: { islet: number; save?: ReturnType<typeof createFreshSave>; forceStory?: boolean }) {
  const audio = createStubAudio();
  const music: MusicState[] = [];
  const setMusic = audio.setMusic.bind(audio);
  audio.setMusic = (state) => {
    music.push(state);
    setMusic(state);
  };
  const calls: EndingCalls = { shown: 0, replay: undefined };
  const ui = Object.assign(createStubUi(), {
    showEnding: (canSkip?: boolean) => {
      calls.shown++;
      calls.canSkip = canSkip;
      calls.summariesBefore = ui.summaries.length;
      return Promise.resolve();
    },
    setEndingReplay: (play: (() => Promise<void>) | null) => {
      calls.replay = play;
    },
  });
  const save = options.save ?? createFreshSave();
  save.tutorialDone = true;
  const run = new RunFlow({
    stage: createStubStage(),
    world: createStubWorld({ layout: ARCHIVE_ISLETS }),
    vfx: createStubVfx(),
    audio,
    ui,
    save,
    seed: 13,
    delayScale: 0,
    forceStory: options.forceStory,
  });
  run.debugGod = true;
  run.startRun({ stage: 'archive', islet: options.islet, team: [...HERO_ORDER] });
  return { run, ui, save, calls, music };
}

/** Frees the Reader and goes through the summary. */
async function win(t: ReturnType<typeof makeRun>): Promise<void> {
  const frame = createInputFrame();
  for (let i = 0; i < 3000 && t.ui.summaries.length === 0; i++) {
    t.run.update(frame, DT, DT);
    if (i % 20 === 0) {
      if (t.run.mode === 'playing') t.run.game?.killAll();
      await flush(6);
    }
  }
  await flush();
  t.ui.summaryResolve?.('title');
  await flush();
}

describe('Sunken Archive hints and texts', () => {
  it('teaches words, spells and the last word in short lines', async () => {
    for (const line of [...PAGE_HINTS, BOSS_WORDS_HINT, ARCHIVE.startGateText!])
      expect(line.length).toBeLessThanOrEqual(40);
    const { run, ui } = makeRun({ islet: 1 });
    await flush();
    const frame = createInputFrame();
    const until = (text: string): boolean => {
      for (let i = 0; i < 1200; i++) {
        run.update(frame, DT, DT);
        if (ui.hints.at(-1) === text) return true;
      }
      return false;
    };
    expect(until(PAGE_HINTS[0])).toBe(true);
    run.game!.events.push({ type: 'word', x: 0, z: 0, element: 'fire' });
    expect(until(PAGE_HINTS[1])).toBe(true);
    run.game!.events.push({ type: 'spell', x: 0, z: 0, element: 'fire' });
    expect(until(PAGE_HINTS[2])).toBe(true);
    run.game!.events.push({ type: 'spell', x: 0, z: 0, element: 'water' });
    for (let i = 0; i < 240; i++) run.update(frame, DT, DT);
    expect(PAGE_HINTS as readonly string[]).not.toContain(ui.hints.at(-1));
    run.dispose();
  });

  it('points at the words when the Reader reads, and reports them on the HUD', async () => {
    const { run, ui } = makeRun({ islet: 4 });
    await flush(40);
    const frame = createInputFrame();
    let words = 0;
    let hinted = false;
    for (let i = 0; i < 3600 && !(words > 0 && hinted); i++) {
      run.update(frame, DT, DT);
      words = Math.max(words, ui.lastHud?.boss?.reading?.words.length ?? 0);
      hinted ||= ui.hints.includes(BOSS_WORDS_HINT);
    }
    expect(words).toBeGreaterThan(0);
    expect(hinted).toBe(true);
    run.dispose();
  });

  it('names an old chapter while the fight goes on', async () => {
    const { run, ui } = makeRun({ islet: 4 });
    await flush(40);
    const frame = createInputFrame();
    const named = () => ui.banners.some((b) => b.title === 'An Old Chapter');
    for (let i = 0; i < 7200 && !named(); i++) {
      run.update(frame, DT, DT);
      const boss = run.game!.boss;
      if (boss && boss.hp > boss.maxHp * 0.5) boss.hp = boss.maxHp * 0.5;
    }
    expect(named()).toBe(true);
    expect(run.mode).toBe('playing');
    run.dispose();
  });

  it('puts stage names into a sentence', () => {
    const said = STAGE_IDS.map((id) => stageInSentence(stageById(id)));
    expect(said).toEqual([
      'the Skybound Meadow',
      'the Crystal Caves',
      'Ember Hollow',
      'Frostpeak Summit',
      'the Shadow Forest',
      'the Sunken Archive',
    ]);
  });

  it('names every curio of the archive', () => {
    for (const kind of Object.keys(CURIO_PROMPTS)) expect(curioDisplayName(kind), kind).not.toBe('');
  });
});

describe('the freed Reader', () => {
  it('shuts his book after the last line, and a single new friend is saved before he speaks', async () => {
    installStorage();
    const save = createFreshSave();
    save.storySeen.push('archive:opening');
    const t = makeRun({ islet: 4, forceStory: true, save });
    let card = null as StoryCard | null;
    let done = (): void => {};
    t.ui.showStory = (c) => {
      card = c;
      return new Promise<void>((resolve) => (done = resolve));
    };
    await flush(30);
    const frame = createInputFrame();
    const boss = (): ReaderBoss => t.run.game!.boss as ReaderBoss;
    for (let i = 0; i < 3000 && !card; i++) {
      t.run.update(frame, DT, DT);
      if (i % 20 === 0) {
        if (t.run.mode === 'playing' && t.run.game!.boss) {
          if (t.run.game!.assists.length === 0) t.run.game!.addAssist('foldwing');
          t.run.game!.killAll();
        }
        await flush(6);
      }
    }
    expect(loadSave().tamed).toContain('foldwing');
    expect(boss().book01).toBe(0);
    card!.onLine?.(2);
    for (let i = 0; i < 60; i++) t.run.update(frame, DT, DT);
    expect(boss().book01).toBe(0);
    for (let i = 0; i < 120; i++) t.run.update(frame, DT, DT);
    expect(boss().book01).toBe(1);
    done();
    await flush();
    t.run.dispose();
  });
});

describe('the ending', () => {
  it('comes before the summary once, and the save remembers it', async () => {
    installStorage();
    const first = makeRun({ islet: 4, forceStory: true });
    await win(first);
    expect(first.ui.summaries).toHaveLength(1);
    expect(first.calls.shown).toBe(1);
    expect(first.calls.summariesBefore).toBe(0);
    expect(first.calls.canSkip).toBe(false);
    expect(first.music).toContain('ending');
    expect(first.run.mode).toBe('title');
    first.run.dispose();

    const kept = loadSave();
    expect(kept.storySeen).toContain(ENDING_SEEN);
    expect(kept.stages.archive?.cleared).toBe(true);
    const second = makeRun({ islet: 4, forceStory: true, save: kept });
    await win(second);
    expect(second.ui.summaries).toHaveLength(1);
    expect(second.calls.shown).toBe(0);
    second.run.dispose();
  });

  it('stays away from runs that skip the stories', async () => {
    const t = makeRun({ islet: 4 });
    await win(t);
    expect(t.ui.summaries).toHaveLength(1);
    expect(t.calls.shown).toBe(0);
    expect(t.save.storySeen).not.toContain(ENDING_SEEN);
    t.run.dispose();
  });

  it('reads a save from before there was an ending', () => {
    const data = installStorage();
    data.set(
      SAVE_KEY,
      JSON.stringify({ tamed: ['fernhop'], team: [...HERO_ORDER], bestSeconds: 100, tutorialDone: true })
    );
    data.set(
      STAGES_KEY,
      JSON.stringify({ stages: { meadow: { cleared: true, bestSeconds: 100 } }, tamed: ['fernhop'] })
    );
    const save = loadSave();
    expect(save.storySeen).toEqual([]);
    expect(save.tamed).toEqual(['fernhop']);
  });

  it('is offered again on the map once every guardian is free', async () => {
    for (const freed of [STAGE_IDS.slice(0, 5), STAGE_IDS] as (readonly StageId[])[]) {
      const save = createFreshSave();
      for (const id of freed) save.stages[id] = { cleared: true, bestSeconds: 100 };
      const t = makeRun({ islet: 0, save });
      t.run.enterTitle();
      await flush();
      t.ui.titleResolve?.('play');
      await flush();
      expect(t.ui.mapCalls.length).toBeGreaterThan(0);
      if (freed.length < 6) expect(t.calls.replay).toBeNull();
      else {
        await t.calls.replay!();
        expect(t.calls.shown).toBe(1);
        expect(t.music.at(-1)).toBe('title');
      }
      t.run.dispose();
    }
  });
});
