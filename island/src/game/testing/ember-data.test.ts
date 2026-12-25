import { afterEach, describe, expect, it } from 'vitest';
import type { StageRule } from '../stages/types.ts';
import type { CrystalState, EnemyState } from '../entities.ts';
import { createInputFrame } from '../entities.ts';
import { Game } from '../sim.ts';
import { RunFlow } from '../run.ts';
import { damageEnemy } from '../combat.ts';
import { Curios } from '../curios.ts';
import type { CurioView } from '../curios.ts';
import { ALL_TEAMS, HERO_ORDER, HEROES, PLAYABLE_ORDER, TUNING, WILD_NAMES, WILD_PLAYABLE_ORDER } from '../tuning.ts';
import { MEADOW } from '../stages/meadow.ts';
import type { StageDef } from '../stages/types.ts';
import { EMBER } from '../stages/ember.ts';
import {
  SAVE_KEY,
  STAGES_KEY,
  addTamed,
  defaultSave,
  isStageUnlocked,
  loadSave,
  recordBest,
  starterTeam,
  writeSave,
} from '../save.ts';
import { EMBER_WILD_ORDER, FROST_WILD_ORDER, PLAYABLES, WILD_ORDER, visiblePlayableOrder } from '../../ui/data.ts';
import { PROFILES } from '../../creatures/profiles.ts';
import { MOODS } from '../../stage/mood.ts';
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

describe('ember hollow data', () => {
  it('adds the three ember familiars at the end of the orders and keeps the 20 team combinations', () => {
    expect(WILD_NAMES.foxfire).toBe('Foxfire');
    expect(WILD_NAMES.basaltusk).toBe('Basaltusk');
    expect(WILD_NAMES.kettletoad).toBe('Kettletoad');
    expect(WILD_PLAYABLE_ORDER.slice(-6, -3)).toEqual(['foxfire', 'basaltusk', 'kettletoad']);
    expect(PLAYABLE_ORDER).toEqual([...HERO_ORDER, ...WILD_PLAYABLE_ORDER]);
    expect(ALL_TEAMS).toHaveLength(20);
    expect(WILD_ORDER).toEqual([...WILD_ORDER.slice(0, 6), ...EMBER_WILD_ORDER, ...FROST_WILD_ORDER]);
    expect(PLAYABLES.foxfire.role).toBe('Sly mage');
    expect(PLAYABLES.basaltusk.role).toBe('Armoured charger');
    expect(PLAYABLES.kettletoad.role).toBe('Steamy support');
    expect(HEROES.foxfire.hp).toBe(96);
    expect(HEROES.foxfire.bolt!.damage).toBe(12);
    expect(HEROES.foxfire.combo.map((s) => s.boltMul ?? 1)).toEqual([1, 1.2, 1.8]);
    expect(HEROES.basaltusk.hp).toBe(134);
    expect(HEROES.basaltusk.combo.map((s) => s.damage)).toEqual([10, 12, 22]);
    expect(HEROES.kettletoad.hp).toBe(120);
    expect(HEROES.kettletoad.combo.map((s) => s.damage)).toEqual([7, 9, 17]);
    expect(TUNING.enemies.foxfire.keepDistance).toBe(7);
    expect(TUNING.enemies.basaltusk.armorFactor).toBe(TUNING.enemies.honeyguard.armorFactor);
    expect(TUNING.enemies.kettletoad.swellTime).toBe(1.2);
    expect(TUNING.assist.kettletoad.hardenEvery).toBe(12);
    expect(PROFILES.foxfire.id).toBe('foxfire');
    expect(PROFILES.basaltusk.id).toBe('basaltusk');
    expect(PROFILES.kettletoad.id).toBe('kettletoad');
    expect(PROFILES.emberTitan.id).toBe('emberTitan');
    expect(MOODS.ember.bloom).toBe(0.65);
    expect(MOODS.emberBoss.contrast).toBe(1.1);
  });

  it('hides ember familiars until the ember stage is unlocked or one is tamed', () => {
    const hidden = visiblePlayableOrder(['fernhop']);
    expect(hidden).not.toContain('foxfire');
    expect(visiblePlayableOrder(['fernhop', 'foxfire'])).toContain('foxfire');
    expect(visiblePlayableOrder([], ['ember'])).toEqual([...visiblePlayableOrder([], []), ...EMBER_WILD_ORDER]);
  });

  it('keeps ember progress and familiars in the second save key', () => {
    const st = installStorage();
    const save = defaultSave();
    expect(addTamed(save, 'foxfire')).toBe(true);
    expect(addTamed(save, 'geodig')).toBe(true);
    save.team = ['foxfire', 'cinderKit', 'cometPup'];
    recordBest(save, 400, 'ember');
    save.lastStage = 'ember';
    writeSave(save);
    const legacy = JSON.parse(st.getItem(SAVE_KEY)!) as { tamed: string[]; team: string[] };
    expect(legacy.tamed).toEqual([]);
    expect(legacy.team).toEqual(starterTeam());
    const stages = JSON.parse(st.getItem(STAGES_KEY)!) as {
      tamed: string[];
      lastStage: string;
      team: string[];
      stages: Record<string, unknown>;
    };
    expect(stages.tamed).toEqual(['foxfire', 'geodig']);
    expect(stages.lastStage).toBe('ember');
    expect(stages.team).toEqual(['foxfire', 'cinderKit', 'cometPup']);
    expect(stages.stages.ember).toEqual({ cleared: true, bestSeconds: 400 });
    const loaded = loadSave();
    expect(loaded.tamed).toEqual(['foxfire', 'geodig']);
    expect(loaded.team).toEqual(['foxfire', 'cinderKit', 'cometPup']);
    expect(loaded.lastStage).toBe('ember');
    expect(isStageUnlocked(loaded, 'meadow')).toBe(true);
  });

  it('runs the minimal ember stage with its names, waves and stand-in boss', async () => {
    expect(EMBER.name).toBe('Ember Hollow');
    expect(EMBER.isletNames).toEqual([
      'The Warm Stair',
      'Cinder Steps',
      'Kettle Springs',
      'The Slag Run',
      "The Titan's Hearth",
    ]);
    expect(EMBER.story.echo).toBe('Day 40. More fire. Day 41. More fire. Day 42. It likes the fire.');
    const world = createStubWorld();
    const vfx = createStubVfx();
    const audio = createStubAudio();
    const stage = createStubStage();
    const ui = createStubUi();
    const save = createFreshSave();
    save.tutorialDone = true;
    save.storySeen = ['ember:opening'];
    const run = new RunFlow({ stage, world, vfx, audio, ui, save, seed: 5, delayScale: 0 });
    const frame = createInputFrame();
    run.startRun({ stage: 'ember', islet: 1, team: [...HERO_ORDER] });
    await flush();
    expect(run.stageId).toBe('ember');
    expect(run.game?.stageDef.id).toBe('ember');
    expect(run.game?.director.state).toBe('combat');
    expect(run.game?.director.arenaLabel).toBe('Cinder Steps');
    for (let i = 0; i < 30; i++) run.update(frame, 1 / 60, 1 / 60);
    expect(run.mode).toBe('playing');
    run.dispose();
  });

  it('calls the new rule hooks from one place each', () => {
    const calls = { soak: 0, ability: 0 };
    const rule: StageRule = {
      reset() {},
      update() {},
      onSoak(_g, _x, _z, r) {
        calls.soak += r;
      },
      onAbility(_g, _x, _z, r, element) {
        calls.ability += r + (element === 'water' ? 1 : 0);
      },
      knockbackFactor() {
        return 2.5;
      },
      blocksSpawn() {
        return true;
      },
    };
    const def: StageDef = {
      ...MEADOW,
      crystals: { kind: 'pickup', perIslet: [2, 2, 2, 2, 2] },
      createRule: () => rule,
    };
    const world = createStubWorld();
    const game = new Game(
      { world, vfx: createStubVfx(), audio: createStubAudio(), stage: createStubStage() },
      3,
      [...HERO_ORDER],
      def
    );
    game.soak(1, 2, 3);
    game.abilityArea(4, 5, 2, 'water');
    expect(calls.soak).toBe(3);
    expect(calls.ability).toBe(3);
    expect(game.crystals).toHaveLength(0);
    const crystal: CrystalState = {
      id: 99,
      islet: 1,
      x: 1,
      z: 1,
      hp: 1,
      maxHp: 1,
      radius: TUNING.crystals.radius,
      kind: 'heal',
      alive: true,
      phase: 0,
      flashSeq: 0,
      noted: false,
    };
    game.crystals.push(crystal);
    game.damageCrystalsAt(1, 1, 0.5, 5);
    expect(game.drops).toHaveLength(0);
    const h = game.activeHero();
    h.x = 0;
    h.z = 5;
    const e: EnemyState = game.spawnEnemy('fernhop', 4, 5);
    e.graceT = 0;
    e.state = 'stunned';
    e.stunT = 999;
    e.vx = 0;
    e.vz = 0;
    damageEnemy(game, e, 5, null, 'test', { knockback: 1, dirX: 0, dirZ: 1 });
    expect(e.vz).toBeCloseTo(2.5 / TUNING.impact.knockbackTau, 4);
  });

  it('generic curios let a new kind be composed and respect blocksSpawn', () => {
    const def: StageDef = { ...MEADOW, createRule: null };
    const game = new Game(
      { world: createStubWorld(), vfx: createStubVfx(), audio: createStubAudio(), stage: createStubStage() },
      4,
      [...HERO_ORDER],
      def
    );
    let done = 0;
    const kinds = [
      {
        id: 'pool' as const,
        prompt: 'Test pool',
        afterArena: 1,
        place: () => ({ x: 1, z: 1 }),
        complete: () => {
          done++;
        },
      },
    ];
    const curios = new Curios(kinds, { range: 2, holdTime: 0.5 });
    curios.onArenaCleared(game, 1);
    const state: CurioView = curios.state;
    expect(state.kind).toBe('pool');
    const hero = game.activeHero();
    hero.x = 1;
    hero.z = 1;
    curios.update(game, hero, true, 0.1);
    for (let i = 0; i < 10; i++) curios.update(game, hero, true, 0.1);
    expect(done).toBe(1);
    expect(state.used).toBe(true);
  });
});
