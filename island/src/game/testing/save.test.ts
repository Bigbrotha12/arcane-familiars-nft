import { afterEach, describe, expect, it } from 'vitest';
import { SAVE_KEY, addTamed, defaultSave, loadSave, recordBest, writeSave } from '../save.ts';

interface FakeStorage { data: Map<string, string>; getItem(k: string): string | null; setItem(k: string, v: string): void; }

function installStorage(): FakeStorage {
  const data = new Map<string, string>();
  const st: FakeStorage = {
    data,
    getItem: (k) => (data.has(k) ? data.get(k)! : null),
    setItem: (k, v) => { data.set(k, String(v)); },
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
    expect(save.bestSeconds).toBeNull();
    expect(save.tutorialDone).toBe(false);
    expect(save.settings.music).toBeGreaterThan(0);
    expect(save.settings.quality).toBe('high');
    expect(save.settings.aim).toBe('auto');
    expect(() => writeSave(save)).not.toThrow();
  });

  it('adds tamed familiars without duplicates and tracks best time', () => {
    const save = defaultSave();
    addTamed(save, 'fernhop');
    addTamed(save, 'fernhop');
    addTamed(save, 'zephyrPip');
    expect(save.tamed).toEqual(['fernhop', 'zephyrPip']);
    expect(recordBest(save, 300)).toBe(true);
    expect(save.bestSeconds).toBe(300);
    expect(recordBest(save, 350)).toBe(false);
    expect(save.bestSeconds).toBe(300);
    expect(recordBest(save, 250)).toBe(true);
    expect(save.bestSeconds).toBe(250);
  });

  it('loads old saves with tutorialDone false and aim auto, and persists new fields', () => {
    const st = installStorage();
    st.setItem(SAVE_KEY, JSON.stringify({
      tamed: ['fernhop', 'bogus'],
      bestSeconds: 345,
      settings: { music: 0.4, sfx: 0.6, shake: false, quality: 'low' },
    }));
    const old = loadSave();
    expect(old.tamed).toEqual(['fernhop']);
    expect(old.bestSeconds).toBe(345);
    expect(old.tutorialDone).toBe(false);
    expect(old.settings.aim).toBe('auto');
    expect(old.settings.quality).toBe('low');
    old.tutorialDone = true;
    old.settings.aim = 'mouse';
    writeSave(old);
    const round = loadSave();
    expect(round.tutorialDone).toBe(true);
    expect(round.settings.aim).toBe('mouse');
    // corrupt data falls back cleanly
    st.setItem(SAVE_KEY, '{broken');
    const broken = loadSave();
    expect(broken.tutorialDone).toBe(false);
    expect(broken.settings.aim).toBe('auto');
  });
});
