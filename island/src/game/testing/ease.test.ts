import { describe, expect, it } from 'vitest';
import { createInputFrame } from '../entities.ts';
import { createHeroStates } from '../heroes.ts';
import { RunFlow } from '../run.ts';
import { STAGE_IDS, loadSave, packSave, writeSave } from '../save.ts';
import { secondStage, stageById } from '../stages/index.ts';
import type { StageId } from '../../core/contracts.ts';
import {
  createFreshSave,
  createStubAudio,
  createStubStage,
  createStubUi,
  createStubVfx,
  createStubWorld,
} from './stubs.ts';

const flush = async (n = 30): Promise<void> => {
  for (let i = 0; i < n; i++) await Promise.resolve();
};

async function player(save = createFreshSave()) {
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
  const begin = async (opts: { stage?: StageId; second?: boolean } = {}) => {
    run.initForRun({ islet: 1, ...opts });
    await flush();
  };
  /** What the first hero takes, next to the same hero at full strength. */
  const factor = () => {
    const hero = run.game!.heroes[0]!;
    return hero.takenMul / createHeroStates([hero.id], save.bonds)[0]!.takenMul;
  };
  const end = async (won: boolean) => {
    const game = run.game!;
    const shown = ui.summaries.length;
    if (!won) for (const h of game.heroes) Object.assign(h, { hp: 0, down: true });
    game.mode = won ? 'victory' : 'defeat';
    game.events.push({ type: won ? 'bossPurified' : 'defeat' });
    for (let i = 0; i < 400 && ui.summaries.length === shown; i++) {
      run.update(createInputFrame(), 1 / 60, 1 / 60);
      await flush(3);
    }
    return ui.summaries.at(-1)!;
  };
  return { run, save, begin, factor, end };
}

describe('the first stage goes easier on a player who keeps losing', () => {
  it('softens with each defeat, says so, and starts over after a victory', async () => {
    const p = await player();
    const seen: [number, boolean][] = [];
    for (let i = 0; i < 4; i++) {
      await p.begin();
      const factor = p.factor();
      seen.push([Math.round(factor * 100), (await p.end(false)).easier === true]);
    }
    expect(seen).toEqual([
      [85, true],
      [75, true],
      [65, false],
      [65, false],
    ]);
    await p.begin();
    expect((await p.end(true)).easier).toBe(false);
    await p.begin();
    expect(p.factor()).toBeCloseTo(0.85, 9);
  });

  it('is the only stage that does; the challenge version stays as hard as it was', () => {
    for (const id of STAGE_IDS) {
      expect(stageById(id).ease !== undefined).toBe(id === 'meadow');
      expect(secondStage(id)?.ease).toBeUndefined();
    }
  });

  it('does not help in the challenge version after defeats in the regular one', async () => {
    const save = createFreshSave();
    save.losses = { meadow: 5 };
    const p = await player(save);
    await p.begin({ stage: 'meadow', second: true });
    expect(p.run.game!.stageDef.second).toBe(true);
    expect(p.factor()).toBeCloseTo(1, 9);
    expect((await p.end(false)).easier).toBe(false);
    expect(save.losses).toEqual({ meadow: 5 });
  });

  it('remembers defeats on this device only', () => {
    const store = new Map<string, string>();
    const before = globalThis.localStorage;
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) },
    });
    try {
      const save = createFreshSave();
      save.losses = { meadow: 2, caves: -1 };
      writeSave(save);
      expect(loadSave().losses).toEqual({ meadow: 2 });
      expect(packSave(save)).not.toHaveProperty('losses');
    } finally {
      Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: before });
    }
  });
});
