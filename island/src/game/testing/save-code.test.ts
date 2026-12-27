import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BADGES } from '../badges.ts';
import { MAX_BOND_XP } from '../bond.ts';
import { COMBO_BOOK } from '../combo-book.ts';
import { readSaveCode, saveCode } from '../save-code.ts';
import {
  BEFORE_KEY,
  STAGE_IDS,
  defaultSave,
  defaultSettings,
  hasProgress,
  loadBefore,
  loadSave,
  packSave,
  replaceSave,
  writeSave,
  type SaveData,
} from '../save.ts';
import { PLAYABLE_ORDER, WILD_PLAYABLE_ORDER } from '../tuning.ts';

/** Everything there is to have. */
function fullSave(): SaveData {
  const save = defaultSave();
  save.tamed = [...WILD_PLAYABLE_ORDER];
  save.team = ['fernhop', 'mammoss', 'foldwing'];
  save.bestSeconds = 311;
  save.tutorialDone = true;
  save.lastStage = 'archive';
  save.combos = COMBO_BOOK.map((c) => c.id);
  for (const [i, id] of STAGE_IDS.entries()) {
    save.stages[id] = { cleared: true, bestSeconds: 311 + i * 37 };
    save.second[id] = { cleared: true, bestSeconds: 511 + i * 41 };
    save.storySeen.push(`${id}:opening`, `${id}:freed`, `second-${id}:opening`, `second-${id}:freed`);
  }
  for (const [i, id] of PLAYABLE_ORDER.entries())
    save.bonds[id] = { xp: MAX_BOND_XP - i * 31, points: { attack: i % 3, defense: 1, speed: 1, arcane: 0 } };
  save.feats.badges = BADGES.map((b) => b.id);
  save.feats.charged = [...PLAYABLE_ORDER];
  save.feats.winners = [...PLAYABLE_ORDER];
  save.card = { first: 3, second: 7, title: 'freed-archive', picture: 'archive' };
  return save;
}

function stubStorage(): Map<string, string> {
  const map = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
  });
  return map;
}

afterEach(() => vi.unstubAllGlobals());

describe('the code of a save', () => {
  it('brings back everything, but keeps the settings of the device', async () => {
    const save = fullSave();
    save.settings.music = 0.1;
    const code = await saveCode(save);
    expect(code).toMatch(/^AF1[0-9A-Za-z]+$/);
    expect(code.length).toBeLessThan(2000);
    const here = { ...defaultSettings(), music: 0.9 };
    const back = (await readSaveCode(code, here))!;
    expect(packSave(back)).toEqual(packSave(save));
    expect(back.settings).toEqual(here);
  });

  it('works for a player who has just begun', async () => {
    const back = await readSaveCode(await saveCode(defaultSave()), defaultSettings());
    expect(back).toEqual(defaultSave());
  });

  it('reads a link, and a code that was broken into lines', async () => {
    const code = await saveCode(fullSave());
    const lines = `\n ${code.match(/.{1,60}/g)!.join('\r\n')} `;
    for (const text of [lines, `https://example.org/skybound/#save=${code}`, `Here it is: https://a.b/#save=${code}\n`])
      expect((await readSaveCode(text, defaultSettings()))?.tamed).toHaveLength(WILD_PLAYABLE_ORDER.length);
  });

  it('refuses a code with a letter lost, changed or swapped', async () => {
    const code = await saveCode(fullSave());
    const settings = defaultSettings();
    for (let i = 0; i < code.length; i += 41) {
      expect(await readSaveCode(code.slice(0, i) + code.slice(i + 1), settings)).toBeNull();
      const other = code[i] === 'x' ? 'y' : 'x';
      expect(await readSaveCode(code.slice(0, i) + other + code.slice(i + 1), settings)).toBeNull();
    }
    for (const text of ['', 'AF1', 'hello', 'AF10', 'AF1' + 'z'.repeat(30_000), `${code}!`, '#save='])
      expect(await readSaveCode(text, settings)).toBeNull();
  });

  it('works without compression in the browser that makes it', async () => {
    vi.stubGlobal('CompressionStream', undefined);
    const code = await saveCode(fullSave());
    vi.unstubAllGlobals();
    expect(packSave((await readSaveCode(code, defaultSettings()))!)).toEqual(packSave(fullSave()));
  });

  it('cleans what somebody wrote by hand', async () => {
    const save = fullSave();
    Object.assign(save, {
      tamed: ['fernhop', 'dragon', 'fernhop'],
      team: ['mammoss', 'fernhop', 'cinderKit'],
      bestSeconds: -4,
      combos: ['steam', 5, 'x'.repeat(500)],
      lastStage: 'moon',
    });
    const back = (await readSaveCode(await saveCode(save), defaultSettings()))!;
    expect(back.tamed).toEqual(['fernhop']);
    expect(back.team).toEqual(['cinderKit', 'cometPup', 'rippleDrake']);
    expect(back.bestSeconds).toBeNull();
    expect(back.combos).toEqual(['steam']);
    expect(back.lastStage).toBe('meadow');
  });
});

describe('bringing a save in', () => {
  let map: Map<string, string>;
  beforeEach(() => (map = stubStorage()));

  it('replaces what is here, survives a reload, and can be undone', () => {
    const save = defaultSave();
    Object.assign(save, { tutorialDone: true, tamed: ['fernhop'] });
    save.settings.music = 0.3;
    writeSave(save);
    expect(replaceSave(save, fullSave())).toBe(true);
    expect(packSave(save)).toEqual(packSave(fullSave()));
    expect(packSave(loadSave())).toEqual(packSave(fullSave()));
    expect(loadSave().settings.music).toBe(0.3);
    const before = loadBefore(save.settings)!;
    expect(before.tamed).toEqual(['fernhop']);
    replaceSave(save, before);
    expect(save.tamed).toEqual(['fernhop']);
    expect(loadBefore(save.settings)!.tamed).toHaveLength(WILD_PLAYABLE_ORDER.length);
  });

  it('keeps nothing of a player who has not begun', () => {
    const save = defaultSave();
    expect(hasProgress(save)).toBe(false);
    replaceSave(save, fullSave());
    expect(map.has(BEFORE_KEY)).toBe(false);
    expect(loadBefore(save.settings)).toBeNull();
  });

  it('changes nothing when the old one cannot be kept', () => {
    const save = defaultSave();
    save.tutorialDone = true;
    vi.stubGlobal('localStorage', {
      getItem: () => null,
      setItem: () => {
        throw new Error('full');
      },
      removeItem: () => {},
    });
    expect(replaceSave(save, fullSave())).toBe(false);
    expect(save.tamed).toEqual([]);
  });
});
