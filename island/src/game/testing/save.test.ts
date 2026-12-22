import { afterEach, describe, expect, it } from 'vitest';
import {
  SAVE_KEY,
  addTamed,
  defaultSave,
  isPlayableTeam,
  loadSave,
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
});
