import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { STAGE_IDS } from '../save.ts';
import {
  createFreshSave,
  createStubAudio,
  createStubStage,
  createStubUi,
  createStubVfx,
  createStubWorld,
} from './stubs.ts';

const flush = async (): Promise<void> => {
  for (let i = 0; i < 40; i++) await Promise.resolve();
};

async function openMap() {
  const { RunFlow } = await import('../run.ts');
  const save = createFreshSave();
  save.tutorialDone = true;
  for (const id of STAGE_IDS) save.stages[id] = { cleared: true, bestSeconds: 400 };
  const ui = createStubUi();
  ui.mapResult = 'meadow';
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
  run.init();
  ui.titleResolve?.('play');
  await flush();
  run.dispose();
  return ui.mapCalls[0]!;
}

describe('the edition for itch.io', () => {
  beforeEach(() => {
    vi.resetModules();
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('has only the first journey', async () => {
    vi.stubEnv('VITE_EDITION', 'itch');
    expect((await openMap()).second).toBeUndefined();
    const { BADGES, OPEN_BADGES, openCount } = await import('../badges.ts');
    expect(OPEN_BADGES).toHaveLength(BADGES.length - 6);
    expect(openCount(BADGES.map((b) => b.id))).toBe(OPEN_BADGES.length);
  });

  it('sends friends to the site instead of the frame it runs in', async () => {
    vi.stubEnv('VITE_EDITION', 'itch');
    vi.stubGlobal('location', new URL('https://html-classic.itch.zone/html/1/index.html'));
    const { GAME_TITLE, gameAddress, printedAddress } = await import('../../core/edition.ts');
    expect(GAME_TITLE).toBe('Arcane Familiars: First Journey');
    expect(gameAddress()).toBe('https://arcane-familiars.pages.dev/skybound/');
    expect(printedAddress()).toBe('arcane-familiars.pages.dev');
  });

  it('changes nothing on the site', async () => {
    expect((await openMap()).second?.stages).toHaveLength(6);
    const { BADGES, OPEN_BADGES } = await import('../badges.ts');
    expect(OPEN_BADGES).toBe(BADGES);
    vi.stubGlobal('location', new URL('https://example.org/skybound/index.html?x=1'));
    const { GAME_TITLE, gameAddress, printedAddress } = await import('../../core/edition.ts');
    expect(GAME_TITLE).toBe('Arcane Familiars: Skybound Meadow');
    expect(gameAddress()).toBe('https://example.org/skybound/');
    expect(printedAddress()).toBe('example.org');
  });
});
