import { describe, expect, it } from 'vitest';
import type { StageDef } from '../stages/types.ts';
import type { WildId } from '../../core/contracts.ts';
import { MEADOW } from '../stages/meadow.ts';
import { registerStage, stageById } from '../stages/index.ts';
import { RunFlow } from '../run.ts';
import { damageEnemy } from '../combat.ts';
import { createInputFrame } from '../entities.ts';
import {
  createFreshSave,
  createStubAudio,
  createStubStage,
  createStubUi,
  createStubVfx,
  createStubWorld,
} from './stubs.ts';

const FLUSH = 24;

async function flush(n = FLUSH): Promise<void> {
  for (let i = 0; i < n; i++) await Promise.resolve();
}

function makeFakeStage(): StageDef {
  return {
    ...MEADOW,
    id: 'caves',
    name: 'Test Hollows',
    next: 'meadow',
    isletNames: ['Test Start', 'Test Arena', 'Test Terrace', 'Test Hall', 'Test Seat'],
    layout: [
      { x: 0, z: 0, radius: 12 },
      { x: 0, z: -32, radius: 14 },
      { x: 24, z: -52, radius: 14 },
      { x: 0, z: -76, radius: 15 },
      { x: -26, z: -100, radius: 18 },
    ],
    arenas: {
      1: {
        label: 'Trial Floor',
        waves: [{ formation: 'arc', entries: [{ wild: 'fernhop', count: 1, gap: 0, delay: 0 }] }],
      },
      2: {
        label: 'Trial Deep',
        waves: [{ formation: 'arc', entries: [{ wild: 'zephyrPip', count: 1, gap: 0, delay: 0 }] }],
      },
      3: {
        label: 'Trial End',
        waves: [{ formation: 'arc', entries: [{ wild: 'honeyguard', count: 1, gap: 0, delay: 0 }] }],
      },
    },
    boss: {
      ...MEADOW.boss,
      id: 'caveWarden',
      name: 'Test Warden',
      subtitle: 'Wake the test',
      portrait: './ui/meadowGuardian.webp',
      damageFactor: () => 0.5,
      plates: () => ({ left: 2, total: 3 }),
    },
    text: {
      arenaClear: (isletName) => `${isletName} shines`,
      clearing: 'Testing...',
      guardianAwaits: 'The Warden waits',
      bossObjective: 'Break the test',
      victoryTitle: 'Test Cleared!',
      victorySub: 'The test ends',
      defeatTitle: 'Test Dark',
      defeatSub: 'The test sleeps',
    },
    moods: { explore: 'caves', boss: 'cavesBoss' },
    music: 'caves',
  };
}

function makeFlow(stage: StageDef) {
  const world = createStubWorld({ layout: stage.layout });
  const vfx = createStubVfx();
  const audio = createStubAudio();
  const stageView = createStubStage();
  const ui = createStubUi();
  const save = createFreshSave();
  const run = new RunFlow({ stage: stageView, world, vfx, audio, ui, save, seed: 77, delayScale: 0 });
  const frame = createInputFrame();
  return { run, world, vfx, audio, stageView, ui, save, frame };
}

describe('stage definitions and registries', () => {
  it('throws for an unknown wild id and an unknown stage id', () => {
    const h = makeFlow(MEADOW);
    h.run.initForRun({ islet: 0 });
    expect(() => h.run.game!.spawnEnemy('notAFamiliar' as WildId, 0, 0)).toThrow();
    expect(() => h.run.game!.addAssist('notAFamiliar' as WildId)).toThrow();
    expect(() => stageById('notAStage' as never)).toThrow();
  });

  it('runs a made-up stage with its own names, texts, arenas and boss', async () => {
    const fake = makeFakeStage();
    registerStage(fake);
    expect(stageById('caves')).toBe(fake);

    const start = makeFlow(fake);
    start.run.initForRun({ islet: 1, stage: 'caves' });
    await flush();
    expect(start.run.stageId).toBe('caves');
    expect(start.run.game?.stageDef).toBe(fake);
    expect(start.run.game?.director.waveTotal).toBe(1);
    expect(start.ui.banners.some((b) => b.title === 'Trial Floor')).toBe(true);

    start.run.update(start.frame, 1 / 60, 1 / 60);
    expect(start.ui.lastHud?.arena?.label).toBe('Trial Floor');
    const g = start.run.game!;
    g.events.push({ type: 'arenaCleared', islet: 1 });
    start.run.update(start.frame, 1 / 60, 1 / 60);
    expect(start.ui.banners.some((b) => b.title === 'Arena Clear!' && b.subtitle === 'Test Arena shines')).toBe(true);

    const bossRun = makeFlow(fake);
    bossRun.run.initForRun({ islet: 4, stage: 'caves' });
    await flush();
    expect(bossRun.ui.banners.some((b) => b.title === 'Test Warden' && b.subtitle === 'Wake the test')).toBe(true);
    bossRun.run.update(bossRun.frame, 1 / 60, 1 / 60);
    expect(bossRun.ui.lastHud?.boss?.name).toBe('Test Warden');
    expect(bossRun.ui.lastHud?.boss?.portrait).toBe('./ui/meadowGuardian.webp');
    expect(bossRun.ui.lastHud?.boss?.plates).toEqual({ left: 2, total: 3 });
    expect(bossRun.ui.lastHud?.objective).toBe('Break the test');
    const b = bossRun.run.game!.boss!;
    b.invulnT = 0;
    b.graceT = 0;
    b.state = 'idle';
    expect(damageEnemy(bossRun.run.game!, b, 100, null, 'test')).toBe(50);

    bossRun.run.game!.events.push({ type: 'bossPurified' });
    bossRun.run.update(bossRun.frame, 1 / 60, 1 / 60);
    expect(bossRun.ui.banners.some((b2) => b2.title === 'Test Cleared!' && b2.subtitle === 'The test ends')).toBe(true);
    for (let i = 0; i < 220 && bossRun.ui.summaries.length === 0; i++) {
      bossRun.run.update(bossRun.frame, 1 / 60, 1 / 60);
      await flush(4);
    }
    expect(bossRun.ui.summaries[0]?.stage).toBe('caves');
    expect(bossRun.ui.summaries[0]?.nextStage).toBe('meadow');

    const defeatRun = makeFlow(fake);
    defeatRun.run.initForRun({ islet: 0, stage: 'caves' });
    await flush();
    defeatRun.run.update(defeatRun.frame, 1 / 60, 1 / 60);
    expect(defeatRun.ui.lastHud?.objective).toBe('Cross the bridge to Test Arena');
    defeatRun.run.game!.events.push({ type: 'defeat' });
    defeatRun.run.update(defeatRun.frame, 1 / 60, 1 / 60);
    expect(defeatRun.ui.banners.some((b) => b.title === 'Test Dark' && b.subtitle === 'The test sleeps')).toBe(true);
  });
});
