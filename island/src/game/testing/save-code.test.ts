import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { saveMatrix } from '../../ui/save-art.ts';
import { BADGES, FEAT_COUNTS } from '../badges.ts';
import { MAX_BOND_XP } from '../bond.ts';
import { COMBO_BOOK } from '../combo-book.ts';
import { SAVE_HASH, readSaveCode, saveCode } from '../save-code.ts';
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
import { DONE_IDS, STORY_IDS } from '../save-pack.ts';
import { CARD_PICTURES } from '../team-card.ts';
import { mulberry32 } from '../util.ts';
import { PLAYABLE_ORDER, WILD_PLAYABLE_ORDER } from '../tuning.ts';

/** Everything there is to have. */
function fullSave(): SaveData {
  const save = defaultSave();
  save.tamed = [...WILD_PLAYABLE_ORDER];
  save.team = ['fernhop', 'mammoss', 'foldwing'];
  save.bestSeconds = 311;
  save.storySeen = [...STORY_IDS];
  save.tutorialDone = true;
  save.lastStage = 'archive';
  save.combos = COMBO_BOOK.map((c) => c.id);
  for (const [i, id] of STAGE_IDS.entries()) {
    save.stages[id] = { cleared: true, bestSeconds: 311 + i * 37 };
    save.second[id] = { cleared: true, bestSeconds: 511 + i * 41 };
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
    expect(code).toMatch(/^AF2[0-9A-Za-z]+$/);
    expect(code.length).toBeLessThan(300);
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

  it('makes a QR code that phones can read, even for a finished game', () => {
    const cells = saveMatrix(`https://arcane-familiars.pages.dev/skybound/${SAVE_HASH}${saveCode(fullSave())}`);
    expect(cells.length).toBeLessThanOrEqual(73);
  });

  it('refuses a code with a letter lost, changed or swapped', async () => {
    const code = await saveCode(fullSave());
    const settings = defaultSettings();
    for (let i = 0; i < code.length; i += 41) {
      expect(await readSaveCode(code.slice(0, i) + code.slice(i + 1), settings)).toBeNull();
      const other = code[i] === 'x' ? 'y' : 'x';
      expect(await readSaveCode(code.slice(0, i) + other + code.slice(i + 1), settings)).toBeNull();
    }
    for (const text of ['', 'AF2', 'hello', 'AF20', 'AF2' + 'z'.repeat(30_000), `${code}!`, '#save='])
      expect(await readSaveCode(text, settings)).toBeNull();
  });

  it('still reads the first kind of code', async () => {
    const back = await readSaveCode(
      'AF1H8JnjkvuiqqX7JkSnkPvxkbnnqm0EOP4doHhZXEaaAB8m0MoHykjAF7XdnPY4VLlu5xFB9Heg6OU083qn4ikZOblVSdffvtdkDGhjAsonPY25E1sYzMoX6T6MmI3oM9cvYTYHuElUch43iPVSMKfYI0J0p2uIPCxPDa1YlvYMdrf4pczbh8Ct2K6fMlxDwntXcE4m1ovmnM9x23Mls5kXC3P1neKvD71XMlY8adFdK6GFpSAGmOvQDEw1b5bDGWpdTrXlpJTe',
      defaultSettings()
    );
    expect(back).toMatchObject({
      tutorialDone: true,
      bestSeconds: 333,
      tamed: ['fernhop', 'mammoss'],
      team: ['mammoss', 'fernhop', 'cinderKit'],
      storySeen: ['meadow:opening'],
    });
  });

  it('keeps every step on the way, not only the first and the last', async () => {
    const rand = mulberry32(5);
    const some = <T>(list: readonly T[]): T[] => list.filter(() => rand() < 0.5);
    for (let i = 0; i < 60; i++) {
      const save = defaultSave();
      save.tamed = some(WILD_PLAYABLE_ORDER);
      save.combos = some(COMBO_BOOK.map((c) => c.id));
      save.storySeen = [...some(STORY_IDS), 'something new'];
      for (const id of some(STAGE_IDS)) save.stages[id] = { cleared: rand() < 0.7, bestSeconds: null };
      for (const id of some(PLAYABLE_ORDER)) {
        const xp = 500 + Math.floor(rand() * 1000);
        save.bonds[id] = {
          xp,
          points: { attack: 2, defense: 0, speed: 0, arcane: 0 },
          ...(rand() < 0.5 && { second: true }),
        };
      }
      save.feats.done = [...some(DONE_IDS), 'später'];
      save.feats.badges = some(BADGES.map((b) => b.id)).reverse();
      save.feats.fresh = some(save.feats.badges);
      save.feats.counts = { dodges: Math.floor(rand() * 5000), glass: 3 };
      if (save.feats.counts.dodges === 0) delete save.feats.counts.dodges;
      const back = await readSaveCode(saveCode(save), defaultSettings());
      expect(packSave(back!)).toEqual(packSave(save));
    }
  });

  it('knows every line of the story and everything a badge asks for', () => {
    const source = ['run.ts', 'badges.ts', 'feat-tracker.ts'].map((f) => readFileSync(`src/game/${f}`, 'utf8')).join();
    for (const [, tip] of source.matchAll(/'(tip:[a-z-]+[a-z])'/g)) expect(STORY_IDS).toContain(tip);
    for (const [, id] of source.matchAll(/(?:flag\(s, |this\.mark\()'([^']+)'/g)) expect(DONE_IDS).toContain(id);
  });

  it('never puts a new thing before an old one, or older codes would change their meaning', () => {
    const lists = [
      PLAYABLE_ORDER,
      STAGE_IDS,
      BADGES.map((b) => b.id),
      COMBO_BOOK.map((c) => c.id),
      DONE_IDS,
      STORY_IDS,
      CARD_PICTURES,
      FEAT_COUNTS,
    ];
    expect(lists.map((l) => l.join(' '))).toMatchSnapshot();
  });

  it('cleans what somebody wrote by hand', async () => {
    const save = fullSave();
    Object.assign(save, {
      tamed: ['fernhop', 'dragon', 'fernhop'],
      team: ['mammoss', 'fernhop', 'cinderKit'],
      bestSeconds: -4,
      combos: ['steam', 'x'.repeat(500)],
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
