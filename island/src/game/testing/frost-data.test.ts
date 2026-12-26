import { afterEach, describe, expect, it } from 'vitest';
import { createInputFrame } from '../entities.ts';
import { Game } from '../sim.ts';
import { RunFlow } from '../run.ts';
import { ALL_TEAMS, HERO_ORDER, HEROES, PLAYABLE_ORDER, TUNING, WILD_NAMES, WILD_PLAYABLE_ORDER } from '../tuning.ts';
import { FROST } from '../stages/frost.ts';
import { EMBER } from '../stages/ember.ts';
import { FROST_ISLETS } from '../../world/frost/layout.ts';
import { RELEASED_STAGES, stageOrder } from '../stages/index.ts';
import {
  SAVE_KEY,
  STAGES_KEY,
  STAGE_IDS,
  addTamed,
  defaultSave,
  isStageUnlocked,
  isStageId,
  loadSave,
  recordBest,
  writeSave,
} from '../save.ts';
import { FROST_WILD_ORDER, PLAYABLES, WILD_ORDER, WILDS, visiblePlayableOrder } from '../../ui/data.ts';
import { buildMapSlots } from '../../ui/map-logic.ts';
import { pauseSubtitle, stageDisplayName, stageGuardian, stageSummaryCopy } from '../../ui/stage-meta.ts';
import { MOODS } from '../../stage/mood.ts';
import {
  SFX_NAMES,
  SFX_VARIANTS,
  ambientEntryFor,
  fallbackManifest,
  mergeManifest,
  musicEntryFor,
} from '../../audio/config.ts';
import {
  createFreshSave,
  createStubAudio,
  createStubStage,
  createStubUi,
  createStubVfx,
  createStubWorld,
} from './stubs.ts';

interface FakeStorage {
  data: Map<string, string>;
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
}

function installStorage(): FakeStorage {
  const data = new Map<string, string>();
  const st: FakeStorage = {
    data,
    getItem: (k) => (data.has(k) ? data.get(k)! : null),
    setItem: (k, v) => {
      data.set(k, String(v));
    },
  };
  (globalThis as unknown as { localStorage: FakeStorage }).localStorage = st;
  return st;
}

afterEach(() => {
  delete (globalThis as unknown as { localStorage?: FakeStorage }).localStorage;
});

async function flush(n = 24): Promise<void> {
  for (let i = 0; i < n; i++) await Promise.resolve();
}

function totalForArena(arenas: typeof FROST.arenas, index: 1 | 2 | 3): number {
  let n = 0;
  for (const wave of arenas[index].waves) for (const entry of wave.entries) n += entry.count;
  return n;
}

describe('Frostpeak Summit data', () => {
  it('names the three frost familiars and adds them after the ember ones', () => {
    expect(WILD_NAMES.glinthare).toBe('Glinthare');
    expect(WILD_NAMES.hushowl).toBe('Hushowl');
    expect(WILD_NAMES.mammoss).toBe('Mammoss');
    expect(WILD_PLAYABLE_ORDER.slice(9, 12)).toEqual(['glinthare', 'hushowl', 'mammoss']);
    expect(PLAYABLE_ORDER).toEqual([...HERO_ORDER, ...WILD_PLAYABLE_ORDER]);
    expect(ALL_TEAMS).toHaveLength(20);
    expect(WILD_ORDER.slice(9, 12)).toEqual(FROST_WILD_ORDER);
  });

  it('sets the hero stats, combos and abilities of each frost familiar', () => {
    expect(HEROES.glinthare.element).toBe('light');
    expect([HEROES.glinthare.hp, HEROES.glinthare.speed, HEROES.glinthare.radius, HEROES.glinthare.height]).toEqual([
      92, 7.9, 0.4, 1.3,
    ]);
    expect(HEROES.glinthare.combo.map((s) => s.damage)).toEqual([6, 7, 16]);
    expect(HEROES.glinthare.q).toBe('Snow Double');
    expect(HEROES.glinthare.qId).toBe('snowDouble');
    expect(HEROES.glinthare.e).toBe('Glitter Run');
    expect(HEROES.glinthare.eId).toBe('glitterRun');
    expect(HEROES.glinthare.role).toBe('Quick trickster');

    expect(HEROES.hushowl.element).toBe('wind');
    expect([HEROES.hushowl.hp, HEROES.hushowl.speed, HEROES.hushowl.radius, HEROES.hushowl.height]).toEqual([
      98, 7.1, 0.45, 1.35,
    ]);
    expect(HEROES.hushowl.melee).toBe(false);
    expect(HEROES.hushowl.darts?.count).toBe(3);
    expect(HEROES.hushowl.darts?.damage).toBe(3.6);
    expect(HEROES.hushowl.q).toBe('Silent Dive');
    expect(HEROES.hushowl.qId).toBe('silentDive');
    expect(HEROES.hushowl.e).toBe('Blizzard Wings');
    expect(HEROES.hushowl.eId).toBe('blizzardWings');
    expect(HEROES.hushowl.role).toBe('Silent hunter');

    expect(HEROES.mammoss.element).toBe('earth');
    expect([HEROES.mammoss.hp, HEROES.mammoss.speed, HEROES.mammoss.radius, HEROES.mammoss.height]).toEqual([
      142, 5.9, 0.65, 1.45,
    ]);
    expect(HEROES.mammoss.combo.map((s) => s.damage)).toEqual([10, 13, 23]);
    expect(HEROES.mammoss.q).toBe('Snowball');
    expect(HEROES.mammoss.qId).toBe('snowball');
    expect(HEROES.mammoss.e).toBe('Woolly Huddle');
    expect(HEROES.mammoss.eId).toBe('woollyHuddle');
    expect(HEROES.mammoss.role).toBe('Gentle bulwark');

    for (const id of FROST_WILD_ORDER) {
      expect(PLAYABLES[id].portrait).toBe(`./ui/${id}.webp`);
      expect(WILDS[id].name).toBe(PLAYABLES[id].name);
      expect(PLAYABLES[id].q.desc.endsWith('.')).toBe(true);
      expect(PLAYABLES[id].e.desc.endsWith('.')).toBe(true);
    }
    expect(PLAYABLES.glinthare.color).toBe('#FFE08A');
    expect(PLAYABLES.hushowl.color).toBe('#6F8FE0');
    expect(PLAYABLES.mammoss.color).toBe('#8FB35A');
  });

  it('sets the enemy and ally tuning of the frost familiars', () => {
    expect(TUNING.enemies.glinthare).toMatchObject({
      hp: 84,
      speed: 4.8,
      radius: 0.48,
      height: 1.25,
      attackCooldown: 1.3,
      boundTelegraph: 0.75,
      boundRadius: 1.3,
      boundDamage: 14,
      boundGap: 0.32,
      restTime: 1.4,
    });
    expect(TUNING.enemies.hushowl).toMatchObject({
      hp: 92,
      speed: 4.2,
      radius: 0.5,
      height: 1.3,
      attackCooldown: 1.5,
      shadowTime: 1.2,
      lockTime: 0.5,
      diveRadius: 1.8,
      diveDamage: 18,
      dazeTime: 1.6,
    });
    expect(TUNING.enemies.mammoss).toMatchObject({
      hp: 165,
      speed: 2.9,
      radius: 0.75,
      height: 1.45,
      attackCooldown: 1.5,
      rollTime: 1.2,
      ballSpeed: 8,
      ballLength: 13,
      ballWidth: 1.6,
      ballDamage: 17,
    });
    expect(TUNING.assist.glinthare).toEqual({ damage: 12, radius: 1.2, cooldown: 1.7, reach: 7 });
    expect(TUNING.assist.hushowl).toEqual({ damage: 15, radius: 1.5, cooldown: 2.0, reach: 8 });
    expect(TUNING.assist.mammoss).toEqual({
      damage: 14,
      radius: 1.2,
      cooldown: 2.2,
      reach: 7,
      slow: 0.3,
      slowTime: 1.5,
    });
  });

  it('shows frost familiars only once the stage is unlocked or one is tamed', () => {
    expect(visiblePlayableOrder([], [])).not.toContain('glinthare');
    expect(visiblePlayableOrder([], ['frost'])).toEqual([...visiblePlayableOrder([], []), ...FROST_WILD_ORDER]);
    expect(visiblePlayableOrder(['glinthare'])).toContain('mammoss');
    expect(visiblePlayableOrder(['glinthare'])).not.toContain('foxfire');
  });

  it('sets the frost moods, stage meta, map and save data', () => {
    expect(MOODS.frost.exposure).toBe(1.0);
    expect(MOODS.frost.contrast).toBe(1.05);
    expect(MOODS.frost.saturation).toBe(1.05);
    expect(MOODS.frost.bloom).toBe(0.5);
    expect(MOODS.frost.vignette).toBe(0.24);
    expect(MOODS.frost.grain).toBe(0.012);
    expect(MOODS.frostBoss.contrast).toBe(1.1);
    expect(MOODS.frostBoss.saturation).toBe(1.08);
    expect(MOODS.frostBoss.vignette).toBe(0.34);

    expect(STAGE_IDS).toContain('frost');
    expect(isStageId('frost')).toBe(true);
    expect(stageDisplayName('frost')).toBe('Frostpeak Summit');
    expect(stageGuardian('frost')).toBe('Queen of Frostpeak');
    expect(pauseSubtitle('frost')).toBe('Take a breath. The peak will wait.');
    const copy = stageSummaryCopy('frost');
    expect(copy.kickerWon.length).toBeGreaterThan(4);
    expect(copy.storyWon).toContain('Queen');
    const slots = buildMapSlots(
      [
        { id: 'meadow', name: 'Skybound Meadow', unlocked: true, bestSeconds: 500, found: [], wilds: [] },
        {
          id: 'frost',
          name: 'Frostpeak Summit',
          unlocked: true,
          bestSeconds: null,
          found: [],
          wilds: [...FROST_WILD_ORDER],
        },
      ],
      'frost'
    );
    expect(slots.find((s) => s.id === 'frost')?.name).toBe('Frostpeak Summit');
  });

  it('stores frost progress and familiars in the second save key', () => {
    const st = installStorage();
    const save = defaultSave();
    expect(addTamed(save, 'hushowl')).toBe(true);
    save.team = ['hushowl', 'cinderKit', 'cometPup'];
    recordBest(save, 420, 'frost');
    save.lastStage = 'frost';
    writeSave(save);
    const legacy = JSON.parse(st.getItem(SAVE_KEY)!) as { tamed: string[]; team: string[] };
    expect(legacy.tamed).toEqual([]);
    expect(legacy.team).toEqual(['cinderKit', 'cometPup', 'rippleDrake']);
    const stages = JSON.parse(st.getItem(STAGES_KEY)!) as {
      tamed: string[];
      lastStage: string;
      team: string[];
      stages: Record<string, unknown>;
    };
    expect(stages.tamed).toEqual(['hushowl']);
    expect(stages.lastStage).toBe('frost');
    expect(stages.team).toEqual(['hushowl', 'cinderKit', 'cometPup']);
    expect(stages.stages.frost).toEqual({ cleared: true, bestSeconds: 420 });
    const loaded = loadSave();
    expect(loaded.tamed).toEqual(['hushowl']);
    expect(loaded.team).toEqual(['hushowl', 'cinderKit', 'cometPup']);
    expect(loaded.lastStage).toBe('frost');
    expect(stages.stages.frost).toEqual({ cleared: true, bestSeconds: 420 });
  });

  it('releases the frost stage after ember', () => {
    expect(RELEASED_STAGES.slice(0, 4)).toEqual(['meadow', 'caves', 'ember', 'frost']);
    expect(
      stageOrder()
        .map((s) => s.id)
        .slice(0, 4)
    ).toEqual(['meadow', 'caves', 'ember', 'frost']);
    expect(EMBER.next).toBe('frost');
    expect(FROST.id).toBe('frost');
    expect(FROST.name).toBe('Frostpeak Summit');
    expect(FROST.next).toBe('forest');
    expect(FROST.createRule).not.toBeNull();
    expect(FROST.startGateText).toBe('Slide the snowman into the wall');
    expect(FROST.isletNames).toEqual([
      'The Still Gate',
      'Quiet Slope',
      'Bellwind Pass',
      'The Mirror Shelf',
      'The Winter Court',
    ]);
    expect(FROST.arenas[1].label).toBe('Quiet Slope');
    expect(FROST.arenas[2].label).toBe('Bellwind Pass');
    expect(FROST.arenas[3].label).toBe('The Mirror Shelf');
    expect(FROST.lighting).toBe('frost');
    expect(FROST.music).toBe('frost');
    expect(FROST.moods).toEqual({ explore: 'frost', boss: 'frostBoss' });
    expect(FROST.layout).toEqual(FROST_ISLETS);
    expect(FROST.boss.id).toBe('frostQueen');
    expect(FROST.wilds).toEqual(FROST_WILD_ORDER);
    const save = createFreshSave();
    expect(isStageUnlocked(save, 'frost')).toBe(false);
  });

  it('has three arenas with enemy totals within 15% of ember and waves of at most six', () => {
    for (const i of [1, 2, 3] as const) {
      const ember = totalForArena(EMBER.arenas, i);
      expect(Math.abs(totalForArena(FROST.arenas, i) - ember)).toBeLessThanOrEqual(ember * 0.15);
      for (const wave of FROST.arenas[i].waves) {
        expect(wave.entries.reduce((n, entry) => n + entry.count, 0)).toBeLessThanOrEqual(6);
        if (i !== 3) expect(wave.entries.some((entry) => entry.elite)).toBe(false);
      }
    }
  });

  it('carries the frost opening, freed and echo lines', () => {
    expect(FROST.story.opening).toEqual([
      "The Titan's warmth goes with you. You will need it.",
      'Nothing moves up here. Only her breath.',
      'She froze the whole mountain to hold it still. Listen. It whispers even now.',
    ]);
    expect(FROST.story.freed).toHaveLength(3);
    expect(FROST.story.freed[0]).toContain('Who let the morning in?');
    expect(FROST.story.freed[2]).toContain('below the tree line');
    expect(FROST.story.echo).toBe('If you can read this, it is spring. If it is not spring, please hold still.');
  });

  it('runs the frost stage with its waves and boss', async () => {
    const world = createStubWorld();
    const vfx = createStubVfx();
    const audio = createStubAudio();
    const stage = createStubStage();
    const ui = createStubUi();
    const save = createFreshSave();
    save.tutorialDone = true;
    save.storySeen = ['frost:opening'];
    const run = new RunFlow({ stage, world, vfx, audio, ui, save, seed: 5, delayScale: 0 });
    const frame = createInputFrame();
    run.startRun({ stage: 'frost', islet: 1, team: [...HERO_ORDER] });
    await flush();
    expect(run.stageId).toBe('frost');
    expect(run.game?.stageDef.id).toBe('frost');
    expect(run.game?.director.state).toBe('combat');
    expect(run.game?.director.arenaLabel).toBe('Quiet Slope');
    for (let i = 0; i < 30; i++) run.update(frame, 1 / 60, 1 / 60);
    expect(run.mode).toBe('playing');
    const game: Game | null = run.game;
    expect(game).not.toBeNull();
    run.dispose();
  });

  it('gives the frost sounds and music set their own real files in the manifest fallbacks', () => {
    const newNames = [
      'freeze',
      'iceCrack',
      'iceLaunch',
      'iceShatter',
      'sweep',
      'windSigh',
      'owlDive',
      'snowRoll',
    ] as const;
    for (const name of newNames) {
      expect(SFX_NAMES).toContain(name);
      expect(SFX_VARIANTS[name]).toBeGreaterThan(0);
    }
    const fallback = fallbackManifest();
    for (const name of newNames) {
      const files = Array.from({ length: SFX_VARIANTS[name] }, (_, i) => `sfx/${name}_${i + 1}.ogg`);
      expect(fallback.sfx[name].files).toEqual(files);
    }
    expect(fallback.sets.frost).not.toEqual(fallback.sets.ember);
    expect(musicEntryFor(fallback, 'frost', 'explore')?.files).toEqual(['music/frost_explore.ogg']);
    expect(musicEntryFor(fallback, 'frost', 'boss')?.files).toEqual([
      'music/frost_boss_base.ogg',
      'music/frost_boss_intensity.ogg',
    ]);
    expect(ambientEntryFor(fallback, 'frost')?.files).toEqual(['ambient/frost.ogg']);
    const bare = mergeManifest({});
    expect(musicEntryFor(bare, 'frost', 'battle')?.files).toEqual([
      'music/frost_battle_base.ogg',
      'music/frost_battle_intensity.ogg',
    ]);
    const withFrost = mergeManifest({
      sets: { frost: { explore: { files: ['music/frost_explore.ogg'] } } },
    });
    expect(musicEntryFor(withFrost, 'frost', 'explore')?.files).toEqual(['music/frost_explore.ogg']);
    expect(musicEntryFor(withFrost, 'frost', 'boss')?.files).toEqual(musicEntryFor(fallback, 'frost', 'boss')?.files);
  });
});
