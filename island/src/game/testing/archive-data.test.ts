import { describe, expect, it } from 'vitest';
import type { WildId } from '../../core/contracts.ts';
import { affinityOf } from '../../core/affinity.ts';
import { SFX_NAMES, fallbackManifest, musicEntryFor } from '../../audio/config.ts';
import { MOODS } from '../../stage/mood.ts';
import { PLAYABLES as SHOWN, STAGE_WILD_ORDERS, WILDS, visiblePlayableOrder } from '../../ui/data.ts';
import { guideMarkup } from '../../ui/guide.ts';
import { nextStageInSequence, stageGuardian, stageSummaryCopy } from '../../ui/stage-meta.ts';
import { ABILITY_DEFS } from '../abilities.ts';
import { damageEnemy } from '../combat.ts';
import { createInputFrame } from '../entities.ts';
import { RunFlow } from '../run.ts';
import { STAGE_IDS, isStageId } from '../save.ts';
import { RELEASED_STAGES, stageById, stageOrder } from '../stages/index.ts';
import type { StageDef } from '../stages/types.ts';
import { ALL_TEAMS, FIXED_DT, HEROES, PLAYABLES, PLAYABLE_ORDER, TUNING, WILD_PLAYABLE_ORDER } from '../tuning.ts';
import {
  createFreshSave,
  createStubAudio,
  createStubStage,
  createStubUi,
  createStubVfx,
  createStubWorld,
} from './stubs.ts';

const ARCHIVE = stageById('archive');
const NEW = ['quillcoil', 'glyphstone', 'foldwing'] as const satisfies readonly WildId[];

const totals = (def: StageDef): number[][] =>
  ([1, 2, 3] as const).map((i) => {
    const { waves } = def.arenas[i];
    return [waves.length, waves.flatMap((w) => w.entries).reduce((n, e) => n + e.count, 0)];
  });

describe('Sunken Archive data', () => {
  it('is the last stage, saved and playable by address, but not released', () => {
    expect(stageOrder().at(-1)).toBe(ARCHIVE);
    expect(STAGE_IDS.at(-1)).toBe('archive');
    expect(isStageId('archive')).toBe(true);
    expect(RELEASED_STAGES).not.toContain('archive');
    expect(stageById('forest').next).toBeNull();
    expect(ARCHIVE.next).toBeNull();
    expect(nextStageInSequence('archive')).toBeNull();
    expect(stageSummaryCopy('archive').moreSoon).toBeNull();
    expect(stageGuardian('archive')).toBe('Reader');
  });

  it('has three arenas that bring all three new familiars', () => {
    for (const [waves, enemies] of totals(ARCHIVE)) {
      expect(waves).toBeGreaterThanOrEqual(6);
      expect(enemies).toBeGreaterThanOrEqual(36);
    }
    expect(ARCHIVE.enemyHpMul).toBe(1.1);
    const met = new Set(
      ([1, 2, 3] as const).flatMap((i) => ARCHIVE.arenas[i].waves.flatMap((w) => w.entries.map((e) => e.wild)))
    );
    for (const id of NEW) expect(met).toContain(id);
  });

  it('gives each new familiar stats, a kit and a page, and leaves the twenty teams alone', () => {
    expect(WILD_PLAYABLE_ORDER.slice(-3)).toEqual([...NEW]);
    expect(PLAYABLE_ORDER).toHaveLength(21);
    expect(STAGE_WILD_ORDERS.archive).toEqual([...NEW]);
    expect(ALL_TEAMS).toHaveLength(20);
    for (const id of NEW) {
      expect(ALL_TEAMS.flat()).not.toContain(id);
      expect(SHOWN[id].q.name).toBe(HEROES[id].q);
      expect(SHOWN[id].e.name).toBe(HEROES[id].e);
      expect(SHOWN[id].portrait).toBe(`./ui/${id}.webp`);
      expect(WILDS[id].name).toBe(SHOWN[id].name);
      expect(ABILITY_DEFS[PLAYABLES[id].qId].slot).toBe('q');
      expect(ABILITY_DEFS[PLAYABLES[id].eId].slot).toBe('e');
    }
    expect(HEROES.quillcoil).toMatchObject({ element: 'water', hp: 116, speed: 6.9, melee: true });
    expect(HEROES.quillcoil.combo.map((s) => s.damage)).toEqual([16, 23]);
    expect(HEROES.glyphstone).toMatchObject({ element: 'fire', hp: 150, speed: 5.8, melee: true });
    expect(HEROES.glyphstone.combo.map((s) => s.damage)).toEqual([19, 27]);
    expect(HEROES.foldwing).toMatchObject({ element: 'wind', hp: 92, speed: 7.3, melee: false });
    expect(HEROES.foldwing.bolt).toMatchObject({ damage: 7, range: 7, returns: true });
    expect(TUNING.enemies.quillcoil).toMatchObject({ hp: 108, splashDamage: 20, inkTime: 2 });
    expect(TUNING.enemies.glyphstone).toMatchObject({ hp: 185, boardTelegraph: 1.1, boardDamage: 30 });
    expect(TUNING.enemies.foldwing).toMatchObject({ hp: 120, returnDelay: 0.8, bladeDamage: 24 });
    expect(TUNING.assist.glyphstone).toMatchObject({ damage: 17, radius: 1.5, cooldown: 2.2, reach: 7 });
  });

  it('favours light and is soft on water', () => {
    expect(affinityOf('archive', 'light')).toBe('strong');
    expect(affinityOf('archive', 'water')).toBe('soft');
  });

  it('stays out of the title, the team page and the guide until it is out', () => {
    for (const id of NEW) expect(visiblePlayableOrder([], [...RELEASED_STAGES])).not.toContain(id);
    expect(visiblePlayableOrder([], ['archive'])).toEqual(expect.arrayContaining([...NEW]));
    expect(visiblePlayableOrder(['quillcoil'])).toContain('foldwing');
    expect(guideMarkup('auto')).not.toContain('Sunken Archive');
  });

  it('has light, sounds and music of its own', () => {
    expect(MOODS).toHaveProperty('archive');
    expect(MOODS).toHaveProperty('archiveBoss');
    const manifest = fallbackManifest();
    expect(SFX_NAMES).toContain('wordWrite');
    expect(manifest.sfx.wordWrite.files).toHaveLength(3);
    expect(musicEntryFor(manifest, 'archive', 'explore')!.files).toEqual(['music/archive_explore.ogg']);
    expect(musicEntryFor(manifest, 'archive', 'ending')).toMatchObject({ files: ['music/ending.ogg'], loop: false });
  });

  it('plays from the first arena to its boss', async () => {
    const run = new RunFlow({
      stage: createStubStage(),
      world: createStubWorld(),
      vfx: createStubVfx(),
      audio: createStubAudio(),
      ui: createStubUi(),
      save: createFreshSave(),
      seed: 5,
      delayScale: 0,
    });
    run.startRun({ stage: 'archive', islet: 1, team: [...NEW], autopilot: true });
    for (let i = 0; i < 20; i++) await Promise.resolve();
    const game = run.game!;
    expect(game.stageDef.id).toBe('archive');
    run.mode = 'playing';
    game.god = true;
    game.director.startArena(game, 1);
    const attacked = new Set<string>();
    for (let i = 0; i < 20 / FIXED_DT; i++) {
      run.update(createInputFrame(), FIXED_DT, FIXED_DT);
      for (const e of game.enemies) if (e.attackSeq > 0) attacked.add(e.wild);
    }
    expect(game.stats.spawned).toBeGreaterThan(4);
    expect(attacked.size).toBeGreaterThan(0);
    for (const e of [...game.enemies]) damageEnemy(game, e, 9999, null, 'melee', { heroHit: true });
    game.placeAtIslet(4);
    game.director.startBoss(game);
    for (let i = 0; i < 3 / FIXED_DT; i++) game.stepFixed(FIXED_DT);
    expect(game.boss).not.toBeNull();
    run.dispose();
  });
});
