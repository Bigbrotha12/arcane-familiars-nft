import { afterEach, describe, expect, it } from 'vitest';
import {
  SAVE_KEY,
  STAGES_KEY,
  addTamed,
  defaultSave,
  discoverCombo,
  isPlayableTeam,
  isStageUnlocked,
  loadSave,
  markStorySeen,
  recordBest,
  starterTeam,
  unlockedWilds,
  validTeamForUnlocked,
  writeSave,
} from '../save.ts';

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

describe('save data', () => {
  it('falls back to defaults when localStorage is unavailable', () => {
    const save = loadSave();
    expect(save.tamed).toEqual([]);
    expect(save.team).toEqual(['cinderKit', 'cometPup', 'rippleDrake']);
    expect(save.bestSeconds).toBeNull();
    expect(save.tutorialDone).toBe(false);
    expect(save.settings.music).toBeGreaterThan(0);
    expect(save.settings.quality).toBe('high');
    expect(save.settings.aim).toBe('auto');
    expect(() => writeSave(save)).not.toThrow();
  });

  it('adds tamed familiars once, tracks best time, and reports new unlocks', () => {
    const save = defaultSave();
    expect(addTamed(save, 'fernhop')).toBe(true);
    expect(addTamed(save, 'fernhop')).toBe(false);
    expect(addTamed(save, 'zephyrPip')).toBe(true);
    expect(save.tamed).toEqual(['fernhop', 'zephyrPip']);
    expect(unlockedWilds(save)).toEqual(['fernhop', 'zephyrPip']);
    expect(recordBest(save, 300)).toBe(true);
    expect(save.bestSeconds).toBe(300);
    expect(recordBest(save, 350)).toBe(false);
    expect(save.bestSeconds).toBe(300);
    expect(recordBest(save, 250)).toBe(true);
    expect(save.bestSeconds).toBe(250);
  });

  it('loads old saves with tutorialDone false, aim auto and starter team, and persists new fields', () => {
    const st = installStorage();
    st.setItem(
      SAVE_KEY,
      JSON.stringify({
        tamed: ['fernhop', 'bogus'],
        bestSeconds: 345,
        settings: { music: 0.4, sfx: 0.6, shake: false, quality: 'low' },
      })
    );
    const old = loadSave();
    expect(old.tamed).toEqual(['fernhop']);
    expect(old.bestSeconds).toBe(345);
    expect(old.tutorialDone).toBe(false);
    expect(old.settings.aim).toBe('auto');
    expect(old.settings.quality).toBe('low');
    expect(old.team).toEqual(['cinderKit', 'cometPup', 'rippleDrake']);
    old.tutorialDone = true;
    old.settings.aim = 'mouse';
    old.team = ['fernhop', 'cometPup', 'rippleDrake'];
    writeSave(old);
    const round = loadSave();
    expect(round.tutorialDone).toBe(true);
    expect(round.settings.aim).toBe('mouse');
    round.settings.aim = 'manual';
    writeSave(round);
    expect(loadSave().settings.aim).toBe('manual');
    expect(round.team).toEqual(['fernhop', 'cometPup', 'rippleDrake']);
    // corrupt data falls back cleanly
    st.setItem(SAVE_KEY, '{broken');
    const broken = loadSave();
    expect(broken.tutorialDone).toBe(false);
    expect(broken.settings.aim).toBe('auto');
    expect(broken.team).toEqual(['cinderKit', 'cometPup', 'rippleDrake']);
  });

  it('validates team shape and unlocked wild familiars', () => {
    expect(isPlayableTeam(['fernhop', 'zephyrPip', 'honeyguard'])).toBe(true);
    expect(isPlayableTeam(['fernhop', 'fernhop', 'honeyguard'])).toBe(false);
    expect(isPlayableTeam(['fernhop', 'zephyrPip'])).toBe(false);
    expect(isPlayableTeam(['fernhop', 'zephyrPip', 'nope'])).toBe(false);
    expect(
      validTeamForUnlocked(['fernhop', 'zephyrPip', 'honeyguard'], ['fernhop', 'zephyrPip', 'honeyguard'])
    ).toEqual(['fernhop', 'zephyrPip', 'honeyguard']);
    // locked wild or malformed team falls back to starters
    expect(validTeamForUnlocked(['fernhop', 'zephyrPip', 'honeyguard'], ['fernhop'])).toEqual(starterTeam());
    expect(validTeamForUnlocked(['cinderKit', 'cinderKit', 'rippleDrake'], ['fernhop'])).toEqual(starterTeam());
    expect(validTeamForUnlocked(undefined, ['fernhop'])).toEqual(starterTeam());
    expect(starterTeam()).toEqual(['cinderKit', 'cometPup', 'rippleDrake']);
  });

  it('falls back to starters if a saved team names a wild not in tamed', () => {
    const st = installStorage();
    st.setItem(SAVE_KEY, JSON.stringify({ tamed: ['fernhop'], team: ['fernhop', 'zephyrPip', 'honeyguard'] }));
    const loaded = loadSave();
    expect(loaded.team).toEqual(['cinderKit', 'cometPup', 'rippleDrake']);
    expect(loaded.tamed).toEqual(['fernhop']);
  });

  it('loads an old save unchanged and unlocks the caves only when the meadow was beaten', () => {
    const st = installStorage();
    st.setItem(
      SAVE_KEY,
      JSON.stringify({
        tamed: ['fernhop'],
        team: ['fernhop', 'cinderKit', 'cometPup'],
        bestSeconds: 412,
        tutorialDone: true,
        settings: { music: 0.5, sfx: 0.7, shake: true, quality: 'high', aim: 'mouse' },
      })
    );
    const save = loadSave();
    expect(save.tamed).toEqual(['fernhop']);
    expect(save.team).toEqual(['fernhop', 'cinderKit', 'cometPup']);
    expect(save.bestSeconds).toBe(412);
    expect(save.tutorialDone).toBe(true);
    expect(save.settings.aim).toBe('mouse');
    expect(save.settings.fixedStick).toBe(false);
    save.settings.fixedStick = true;
    writeSave(save);
    expect(loadSave().settings.fixedStick).toBe(true);
    expect(save.stages).toEqual({});
    expect(save.combos).toEqual([]);
    expect(save.storySeen).toEqual([]);
    expect(save.lastStage).toBe('meadow');
    expect(isStageUnlocked(save, 'meadow')).toBe(true);
    expect(isStageUnlocked(save, 'caves')).toBe(true);

    st.setItem(SAVE_KEY, JSON.stringify({ tamed: [], team: starterTeam(), bestSeconds: null, tutorialDone: false }));
    const freshOld = loadSave();
    expect(isStageUnlocked(freshOld, 'meadow')).toBe(true);
    expect(isStageUnlocked(freshOld, 'caves')).toBe(false);
  });

  it('keeps the old key in its old shape and stores the cave team in the second key', () => {
    const st = installStorage();
    st.setItem(
      SAVE_KEY,
      JSON.stringify({
        tamed: ['fernhop'],
        team: ['fernhop', 'cinderKit', 'cometPup'],
        bestSeconds: 400,
        tutorialDone: true,
        settings: defaultSave().settings,
      })
    );
    const save = loadSave();
    expect(addTamed(save, 'driftshell')).toBe(true);
    expect(save.tamed).toEqual(['fernhop', 'driftshell']);
    save.team = ['driftshell', 'cinderKit', 'fernhop'];
    save.stages.caves = { cleared: false, bestSeconds: null };
    save.lastStage = 'caves';
    writeSave(save);
    const legacy = JSON.parse(st.getItem(SAVE_KEY)!) as Record<string, unknown>;
    expect(Object.keys(legacy).sort()).toEqual(['bestSeconds', 'settings', 'tamed', 'team', 'tutorialDone']);
    expect(legacy.tamed).toEqual(['fernhop']);
    expect(legacy.team).toEqual(['fernhop', 'cinderKit', 'cometPup']);
    expect(legacy.bestSeconds).toBe(400);
    expect(JSON.stringify(legacy)).not.toContain('driftshell');
    const stages = JSON.parse(st.getItem(STAGES_KEY)!) as Record<string, unknown>;
    expect(stages.tamed).toEqual(['driftshell']);
    expect(stages.lastStage).toBe('caves');
    expect(stages.team).toEqual(['driftshell', 'cinderKit', 'fernhop']);

    writeSave({ ...save, team: ['cinderKit', 'cometPup', 'rippleDrake'] });
    expect(JSON.parse(st.getItem(STAGES_KEY)!).team).toBeUndefined();
    const legacy2 = JSON.parse(st.getItem(SAVE_KEY)!) as Record<string, unknown>;
    expect(legacy2.team).toEqual(['cinderKit', 'cometPup', 'rippleDrake']);
  });

  it('keeps second-key progress when old code rewrites the first key', () => {
    const st = installStorage();
    const save = defaultSave();
    save.tamed = ['fernhop', 'geodig'];
    save.team = ['geodig', 'cinderKit', 'cometPup'];
    save.bestSeconds = 320;
    save.stages = {
      meadow: { cleared: true, bestSeconds: 320 },
      caves: { cleared: true, bestSeconds: 480 },
    };
    save.combos = ['steam', 'prism'];
    save.storySeen = ['caves-open'];
    save.lastStage = 'caves';
    writeSave(save);
    // An old build only knows the first key: it loads it, tweaks a setting and writes it back.
    const legacy = JSON.parse(st.getItem(SAVE_KEY)!) as {
      tamed: string[];
      team: string[];
      bestSeconds: number | null;
      tutorialDone: boolean;
      settings: Record<string, unknown>;
    };
    legacy.tutorialDone = true;
    legacy.settings.music = 0.3;
    st.setItem(SAVE_KEY, JSON.stringify(legacy));

    const loaded = loadSave();
    expect(loaded.tamed).toEqual(['fernhop', 'geodig']);
    expect(loaded.team).toEqual(['geodig', 'cinderKit', 'cometPup']);
    expect(loaded.stages).toEqual({
      meadow: { cleared: true, bestSeconds: 320 },
      caves: { cleared: true, bestSeconds: 480 },
    });
    expect(loaded.combos).toEqual(['steam', 'prism']);
    expect(loaded.storySeen).toEqual(['caves-open']);
    expect(loaded.lastStage).toBe('caves');
    expect(loaded.tutorialDone).toBe(true);
    expect(loaded.settings.music).toBe(0.3);
  });

  it('falls back cleanly when either save key holds damaged JSON', () => {
    const st = installStorage();
    st.setItem(SAVE_KEY, JSON.stringify({ tamed: ['fernhop'], bestSeconds: 200 }));
    st.setItem(STAGES_KEY, '{broken');
    const badStages = loadSave();
    expect(badStages.tamed).toEqual(['fernhop']);
    expect(badStages.bestSeconds).toBe(200);
    expect(badStages.stages).toEqual({});
    expect(badStages.combos).toEqual([]);
    expect(badStages.lastStage).toBe('meadow');

    st.setItem(SAVE_KEY, '{broken');
    st.setItem(
      STAGES_KEY,
      JSON.stringify({
        stages: { caves: { cleared: true, bestSeconds: 300 }, bogus: { cleared: true } },
        tamed: ['pingwing', 'fernhop', 'nope'],
        combos: ['steam', 'steam', 7],
        storySeen: ['x', null],
        lastStage: 'caves',
      })
    );
    const badOld = loadSave();
    expect(badOld.tamed).toEqual(['pingwing']);
    expect(badOld.team).toEqual(starterTeam());
    expect(badOld.bestSeconds).toBeNull();
    expect(badOld.tutorialDone).toBe(false);
    expect(badOld.settings.aim).toBe('auto');
    expect(badOld.stages).toEqual({ caves: { cleared: true, bestSeconds: 300 } });
    expect(badOld.combos).toEqual(['steam']);
    expect(badOld.storySeen).toEqual(['x']);
    expect(badOld.lastStage).toBe('caves');
  });

  it('marks stages cleared and bests, keeping meadow time in the old key and cave time separate', () => {
    const st = installStorage();
    const save = defaultSave();
    expect(recordBest(save, 500)).toBe(true);
    expect(save.bestSeconds).toBe(500);
    expect(save.stages.meadow).toEqual({ cleared: true, bestSeconds: 500 });
    expect(recordBest(save, 520)).toBe(false);
    expect(save.stages.meadow?.cleared).toBe(true);
    expect(isStageUnlocked(save, 'caves')).toBe(true);
    expect(recordBest(save, 240, 'caves')).toBe(true);
    expect(save.bestSeconds).toBe(500);
    expect(save.stages.caves).toEqual({ cleared: true, bestSeconds: 240 });
    const legacy = JSON.parse(st.getItem(SAVE_KEY)!) as Record<string, unknown>;
    expect(legacy.bestSeconds).toBe(500);
    const stored = loadSave();
    expect(stored.bestSeconds).toBe(500);
    expect(stored.stages.caves).toEqual({ cleared: true, bestSeconds: 240 });
  });

  it('records first-time combos and story cards once and persists them', () => {
    installStorage();
    const save = defaultSave();
    expect(discoverCombo(save, 'steam')).toBe(true);
    expect(discoverCombo(save, 'steam')).toBe(false);
    expect(discoverCombo(save, 'prism')).toBe(true);
    expect(markStorySeen(save, 'caves-open')).toBe(true);
    expect(markStorySeen(save, 'caves-open')).toBe(false);
    expect(markStorySeen(save, 'warden-freed')).toBe(true);
    const loaded = loadSave();
    expect(loaded.combos).toEqual(['steam', 'prism']);
    expect(loaded.storySeen).toEqual(['caves-open', 'warden-freed']);
  });
});
