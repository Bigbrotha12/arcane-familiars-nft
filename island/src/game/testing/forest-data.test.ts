import { describe, expect, it } from 'vitest';
import type { StageId, WildId } from '../../core/contracts.ts';
import { affinityOf } from '../../core/affinity.ts';
import { SFX_NAMES, fallbackManifest, musicEntryFor } from '../../audio/config.ts';
import { MOODS } from '../../stage/mood.ts';
import { PLAYABLES as SHOWN, STAGE_WILD_ORDERS, WILDS, visiblePlayableOrder } from '../../ui/data.ts';
import { guideMarkup } from '../../ui/guide.ts';
import { nextStageInSequence, stageGuardian, stageSummaryCopy } from '../../ui/stage-meta.ts';
import { ABILITY_DEFS } from '../abilities.ts';
import { RunFlow } from '../run.ts';
import { STAGE_IDS, isStageId } from '../save.ts';
import { FROST } from '../stages/frost.ts';
import { RELEASED_STAGES, stageById, stageOrder } from '../stages/index.ts';
import type { StageDef } from '../stages/types.ts';
import { HERO_ORDER, HEROES, PLAYABLES, TUNING, WILD_PLAYABLE_ORDER } from '../tuning.ts';
import { damageEnemy } from '../combat.ts';
import { getForestRule } from '../forest/shared.ts';
import { createInputFrame } from '../entities.ts';
import { FIXED_DT } from '../tuning.ts';
import {
  createFreshSave,
  createStubAudio,
  createStubStage,
  createStubUi,
  createStubVfx,
  createStubWorld,
} from './stubs.ts';

const FOREST = stageById('forest');
const NEW: readonly WildId[] = ['duskpaw', 'lunadust', 'briarfang'];

function totals(def: StageDef): { waves: number; enemies: number }[] {
  return ([1, 2, 3] as const).map((i) => ({
    waves: def.arenas[i].waves.length,
    enemies: def.arenas[i].waves.flatMap((w) => w.entries).reduce((n, e) => n + e.count, 0),
  }));
}

describe('Shadow Forest data', () => {
  it('is the fifth stage, released after the peak', () => {
    expect(stageOrder().map((s) => s.id)).toEqual(['meadow', 'caves', 'ember', 'frost', 'forest', 'archive']);
    expect(STAGE_IDS).toContain('forest');
    expect(isStageId('forest')).toBe(true);
    expect(RELEASED_STAGES.indexOf('forest')).toBe(4);
    expect(FROST.next).toBe('forest');
    expect(FOREST.name).toBe('Shadow Forest');
    expect(FOREST.next).toBe(RELEASED_STAGES.includes('archive') ? 'archive' : null);
  });

  it('has as many waves as the frost arenas and about as many enemies as ember', () => {
    expect(totals(FOREST)).toEqual([
      { waves: 6, enemies: 36 },
      { waves: 6, enemies: 36 },
      { waves: 7, enemies: 42 },
    ]);
    const met = new Set(
      ([1, 2, 3] as const).flatMap((i) => FOREST.arenas[i].waves.flatMap((w) => w.entries)).map((e) => e.wild)
    );
    for (const id of NEW) expect(met).toContain(id);
  });

  it('gives each new familiar stats, a kit and a page', () => {
    expect(WILD_PLAYABLE_ORDER.slice(-6, -3)).toEqual([...NEW]);
    expect(STAGE_WILD_ORDERS.forest).toEqual([...NEW]);
    for (const id of ['duskpaw', 'lunadust', 'briarfang'] as const) {
      expect(HEROES[id].hp).toBeGreaterThan(60);
      expect(HEROES[id].combo).toHaveLength(3);
      expect(ABILITY_DEFS[PLAYABLES[id].qId].cooldown).toBeGreaterThan(3);
      expect(ABILITY_DEFS[PLAYABLES[id].eId].cooldown).toBeGreaterThan(3);
      expect(SHOWN[id].q.name).toBe(HEROES[id].q);
      expect(SHOWN[id].e.name).toBe(HEROES[id].e);
      expect(WILDS[id].name.length).toBeGreaterThan(3);
      expect(TUNING.enemies[id].hp).toBeGreaterThan(60);
    }
    expect(TUNING.enemies.duskpaw).toMatchObject({ hp: 88, speed: 4.9, pounceTelegraph: 0.6, pounceDamage: 34 });
    expect(TUNING.enemies.lunadust).toMatchObject({ hp: 80, keepDistance: 7.5, dustTelegraph: 0.9, dustRadius: 2.2 });
    expect(TUNING.enemies.briarfang).toMatchObject({ hp: 150, lineLength: 9, dashSpeed: 16, biteDamage: 36 });
  });

  it('favours light and is soft on earth', () => {
    expect(affinityOf('forest', 'light')).toBe('strong');
    expect(affinityOf('forest', 'earth')).toBe('soft');
  });

  it('shows on the title, the team page and in the guide', () => {
    expect(visiblePlayableOrder([], [...RELEASED_STAGES])).toEqual(expect.arrayContaining([...NEW]));
    expect(visiblePlayableOrder([], ['forest'])).toEqual(expect.arrayContaining([...NEW]));
    expect(visiblePlayableOrder(['duskpaw'])).toContain('briarfang');
    expect(guideMarkup('auto')).toContain('Shadow Forest');
    expect(guideMarkup('auto')).toContain('Frostpeak Summit');
  });

  it('leads from the peak to the archive on the journey', () => {
    expect(nextStageInSequence('frost')).toBe('Shadow Forest');
    expect(nextStageInSequence('forest')).toBe('Sunken Archive');
    expect(nextStageInSequence('archive')).toBeNull();
    expect(stageGuardian('forest')).toBe('Moonthief');
    expect(stageSummaryCopy('forest').moreSoon).toBe('The Sunken Archive is still asleep. More soon.');
    expect(stageSummaryCopy('frost').moreSoon).toContain('Shadow Forest');
  });

  it('has light, sounds and music of its own', () => {
    expect(MOODS).toHaveProperty('forest');
    expect(MOODS).toHaveProperty('forestBoss');
    const manifest = fallbackManifest();
    for (const name of ['shadeOpen', 'hide', 'eyesOpen', 'ambush', 'gaze', 'briar', 'howl', 'moonFall'] as const) {
      expect(SFX_NAMES).toContain(name);
      expect(manifest.sfx[name].files.length).toBeGreaterThan(0);
    }
    expect(musicEntryFor(manifest, 'forest', 'explore')!.files).toEqual(['music/forest_explore.ogg']);
    expect(musicEntryFor(manifest, 'forest', 'explore')).not.toEqual(musicEntryFor(manifest, 'frost', 'explore'));
  });

  it('plays from the first arena to its boss', async () => {
    const id: StageId = 'forest';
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
    run.startRun({ stage: id, islet: 1, team: [...HERO_ORDER], autopilot: true });
    for (let i = 0; i < 20; i++) await Promise.resolve();
    const game = run.game!;
    expect(game.stageDef.id).toBe('forest');
    expect(getForestRule(game)).not.toBeNull();
    run.mode = 'playing';
    game.god = true;
    game.director.startArena(game, 1);
    let attacks = 0;
    for (let i = 0; i < 20 / FIXED_DT; i++) {
      run.update(createInputFrame(), FIXED_DT, FIXED_DT);
      for (const e of game.enemies) attacks = Math.max(attacks, e.attackSeq);
    }
    expect(game.stats.spawned).toBeGreaterThan(4);
    expect(attacks).toBeGreaterThan(0);
    for (const e of [...game.enemies]) damageEnemy(game, e, 9999, null, 'melee', { heroHit: true });
    game.placeAtIslet(4);
    game.director.startBoss(game);
    for (let i = 0; i < 3 / FIXED_DT; i++) game.stepFixed(FIXED_DT);
    expect(game.boss).not.toBeNull();
    run.dispose();
  });
});
