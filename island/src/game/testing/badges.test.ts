import { existsSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { PlayableId, StageId } from '../../core/contracts.ts';
import { stageGuardian } from '../../ui/stage-meta.ts';
import { isIconName } from '../../ui/icons.ts';
import {
  BADGES,
  BADGE_GROUPS,
  COMBO_GOAL,
  awardBadges,
  badgeDef,
  bestBadges,
  emptyFeats,
  parseFeats,
} from '../badges.ts';
import { MAX_BOND_XP } from '../bond.ts';
import { COMBO_BOOK } from '../combo-book.ts';
import { FeatTracker, type FeatGame } from '../feat-tracker.ts';
import { secondStage } from '../stages/index.ts';
import { STAGES_KEY, STAGE_IDS, defaultSave, loadSave, writeSave, type SaveData } from '../save.ts';
import {
  CARD_PICTURES,
  NAME_FIRST,
  NAME_SECOND,
  buildCard,
  cardName,
  earnedPictures,
  parseCardChoice,
  parseVisit,
  randomName,
  visitCode,
  type CardChoice,
} from '../team-card.ts';
import { HERO_ORDER, PLAYABLE_ORDER, WILD_PLAYABLE_ORDER } from '../tuning.ts';

const STARTERS = [...HERO_ORDER] as PlayableId[];

function fullSave(): SaveData {
  const save = defaultSave();
  save.tamed = [...WILD_PLAYABLE_ORDER];
  save.combos = COMBO_BOOK.map((c) => c.id);
  save.bestSeconds = 300;
  for (const id of STAGE_IDS) save.stages[id] = { cleared: true, bestSeconds: 300 };
  for (const id of STAGE_IDS.filter(secondStage)) save.second[id] = { cleared: true, bestSeconds: 300 };
  for (const id of PLAYABLE_ORDER)
    save.bonds[id] = { xp: MAX_BOND_XP, points: { attack: 0, defense: 0, speed: 0, arcane: 0 } };
  save.feats = {
    ...emptyFeats(),
    counts: { dodges: 9999, charged: 9999, reactions: 9999, ambushes: 9999, glass: 9999 },
    done: [
      ...['comboHits', 'cleanIsland', 'noFaint', 'sameElement', 'cleanBoss', 'startersArchive', 'tame3'],
      ...['resonance', 'sweep', 'spell:fire', 'spell:water', 'spell:light', 'spell:wind', 'spell:earth'],
    ],
    charged: [...PLAYABLE_ORDER],
    winners: [...PLAYABLE_ORDER],
  };
  return save;
}

function fakeGame(): FeatGame {
  return { stats: { hurtCount: 0, reactions: 0, tamed: [] }, perfectDodges: 0, bestCombo: 0 };
}

describe('the list of badges', () => {
  it('has unique ids, names and titles, known groups and real icons', () => {
    const unique = (list: unknown[]) => expect(new Set(list).size).toBe(list.length);
    unique(BADGES.map((b) => b.id));
    unique(BADGES.map((b) => b.name));
    unique(BADGES.flatMap((b) => b.title ?? []));
    for (const b of BADGES) {
      expect(BADGE_GROUPS.some((g) => g.id === b.group)).toBe(true);
      expect(isIconName(b.icon), b.icon).toBe(true);
    }
  });

  it('names the guardian of each stage and gives its picture', () => {
    for (const id of STAGE_IDS) {
      const badge = badgeDef(`freed-${id}`)!;
      expect(badge.text).toContain(stageGuardian(id));
      expect(badge.picture).toBe(id);
    }
    const second = STAGE_IDS.filter(secondStage).map((id) => `second-${id}`);
    expect(CARD_PICTURES).toEqual(['sky', ...STAGE_IDS, ...second]);
    for (const p of CARD_PICTURES.slice(1)) expect(existsSync(`public/ui/ending/${p}.webp`), p).toBe(true);
  });

  it('a new player has none, and every one can be earned', () => {
    expect(awardBadges(defaultSave())).toEqual([]);
    const save = fullSave();
    awardBadges(save);
    expect(save.feats.badges).toHaveLength(BADGES.length);
  });

  it('gives what an older save already proves, once', () => {
    const save = defaultSave();
    save.bestSeconds = 600;
    save.tamed = ['fernhop'];
    expect(awardBadges(save).map((b) => b.id)).toEqual(['freed-meadow', 'friend-1']);
    expect(save.feats.fresh).toEqual(['freed-meadow', 'friend-1']);
    expect(awardBadges(save)).toEqual([]);
  });

  it('shows the finest first, then the newest', () => {
    const ids = bestBadges(['freed-meadow', 'friend-1', 'freed-archive', 'nonsense'], 2).map((b) => b.id);
    expect(ids).toEqual(['freed-archive', 'friend-1']);
  });
});

describe('watching a run', () => {
  const setup = () => {
    const save = defaultSave();
    return { feats: save.feats, tracker: new FeatTracker(save.feats), game: fakeGame() };
  };

  it('adds up only what is new', () => {
    const { feats, tracker, game } = setup();
    expect(tracker.watch(game)).toBe(false);
    game.perfectDodges = 2;
    game.stats.reactions = 5;
    expect(tracker.watch(game)).toBe(true);
    expect(tracker.watch(game)).toBe(false);
    game.perfectDodges = 3;
    tracker.watch(game);
    expect(feats.counts).toEqual({ dodges: 3, reactions: 5 });
    game.bestCombo = COMBO_GOAL;
    tracker.watch(game);
    expect(feats.done).toEqual(['comboHits']);
  });

  it('an island counts as clean only without a hit since its fight began', () => {
    const { feats, tracker, game } = setup();
    game.stats.hurtCount = 4;
    tracker.onEvent({ type: 'arenaCleared', islet: 1 }, game);
    expect(feats.done).toEqual([]);
    tracker.onEvent({ type: 'arenaStarted', islet: 1 }, game);
    game.stats.hurtCount = 5;
    tracker.onEvent({ type: 'arenaCleared', islet: 1 }, game);
    expect(feats.done).toEqual([]);
    tracker.onEvent({ type: 'arenaStarted', islet: 2 }, game);
    tracker.onEvent({ type: 'arenaCleared', islet: 2 }, game);
    expect(feats.done).toEqual(['cleanIsland']);
  });

  it('a guardian may land three hits, not four', () => {
    for (const [hits, clean] of [
      [3, true],
      [4, false],
    ] as const) {
      const { feats, tracker, game } = setup();
      tracker.onEvent({ type: 'bossStarted' }, game);
      game.stats.hurtCount = hits;
      tracker.onEvent({ type: 'bossPurified' }, game);
      expect(feats.done.includes('cleanBoss')).toBe(clean);
    }
  });

  it('a win remembers the team, and what kind of team it was', () => {
    const one = setup();
    one.tracker.onWin(STARTERS, 'archive');
    expect(one.feats.winners).toEqual(STARTERS);
    expect(one.feats.done).toEqual(['noFaint', 'startersArchive']);
    const two = setup();
    two.tracker.onEvent({ type: 'heroDown' }, two.game);
    two.tracker.onWin(['cinderKit', 'foxfire', 'kettletoad'], 'ember');
    expect(two.feats.done).not.toContain('noFaint');
  });

  it('collects charged attacks, spells and the tricks of the places', () => {
    const { feats, tracker, game } = setup();
    for (const heroId of ['cinderKit', 'cinderKit', 'mammoss'] as const)
      tracker.onEvent({ type: 'charged', heroId }, game);
    tracker.onEvent({ type: 'spell', element: 'fire' }, game);
    tracker.onEvent({ type: 'sweep' }, game);
    tracker.onEvent({ type: 'resonance' }, game);
    tracker.onEvent({ type: 'lavaHarden' }, game);
    tracker.onEvent({ type: 'ambush' }, game);
    expect(feats.charged).toEqual(['cinderKit', 'mammoss']);
    expect(feats.counts).toEqual({ charged: 3, glass: 1, ambushes: 1 });
    expect(feats.done).toEqual(['spell:fire', 'sweep', 'resonance']);
  });
});

describe('the team card', () => {
  const choice: CardChoice = { first: 3, second: 7, title: 'friend-1', picture: 'caves' };

  it('wears only what has been earned', () => {
    const save = defaultSave();
    expect(buildCard(save, choice)).toMatchObject({ title: null, picture: 'sky', freed: [], best: null });
    save.tamed = ['fernhop'];
    save.stages = { meadow: { cleared: true, bestSeconds: 500 }, caves: { cleared: true, bestSeconds: 420 } };
    awardBadges(save);
    expect(earnedPictures(save.feats.badges)).toEqual(['sky', 'meadow', 'caves']);
    expect(buildCard(save, choice)).toMatchObject({
      title: 'friend-1',
      picture: 'caves',
      freed: ['meadow', 'caves'],
      best: { stage: 'caves', seconds: 420 },
    });
  });

  it('a random name is always in the lists', () => {
    expect(randomName(() => 0)).toEqual({ first: 0, second: 0 });
    expect(randomName(() => 1)).toEqual({ first: NAME_FIRST.length - 1, second: NAME_SECOND.length - 1 });
    expect(new Set(NAME_FIRST).size).toBe(NAME_FIRST.length);
    expect(new Set(NAME_SECOND).size).toBe(NAME_SECOND.length);
  });

  it('a visit link brings the team to the other side', () => {
    const save = fullSave();
    awardBadges(save);
    save.team = ['foldwing', 'mammoss', 'cometPup'];
    const card = buildCard(save, { ...choice, title: 'freed-archive' });
    const code = visitCode(card);
    expect(code).toMatch(/^[0-9a-z]+$/);
    expect(parseVisit(code)).toEqual({
      name: cardName(choice),
      title: 'Storyteller',
      team: save.team,
      levels: [10, 10, 10],
      badges: BADGES.length,
      freed: 6,
    });
  });

  it('refuses every link that is not whole', () => {
    const code = visitCode(buildCard(fullSave(), choice));
    const put = (field: number, value: string) => code.slice(0, 1 + field * 2) + value + code.slice(3 + field * 2);
    expect(parseVisit(code)).not.toBeNull();
    const bad = [
      null,
      '',
      '1',
      code.slice(1),
      `${code}0`,
      `2${code.slice(1)}`,
      code.replace(/.$/, '<'),
      code.toUpperCase(),
    ];
    for (const text of bad) if (text !== code) expect(parseVisit(text), String(text)).toBeNull();
    // Beyond the lists: both words, title, a familiar, a level, badges and guardians.
    for (const field of [0, 1, 2, 3, 6, 9, 10]) expect(parseVisit(put(field, 'zz')), `field ${field}`).toBeNull();
    // The same familiar twice, and level 0.
    expect(parseVisit(put(4, code.slice(7, 9)))).toBeNull();
    expect(parseVisit(put(6, '00'))).toBeNull();
  });
});

describe('keeping it', () => {
  const real = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const store = new Map<string, string>();
  beforeEach(() => {
    store.clear();
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => void store.set(k, v),
      },
    });
  });
  afterEach(() => {
    if (real) Object.defineProperty(globalThis, 'localStorage', real);
    else delete (globalThis as { localStorage?: unknown }).localStorage;
  });

  it('survives a save and a load', () => {
    const save = fullSave();
    awardBadges(save);
    save.card = { first: 1, second: 2, title: 'swift', picture: 'frost' };
    writeSave(save);
    const back = loadSave();
    expect(back.feats).toEqual(save.feats);
    expect(back.card).toEqual(save.card);
  });

  it('repairs what is broken and starts empty for older saves', () => {
    store.set(STAGES_KEY, JSON.stringify({ lastStage: 'caves' }));
    expect(loadSave()).toMatchObject({ feats: emptyFeats(), card: null });
    const raw = {
      counts: { dodges: -4, charged: 'many', glass: 2.7, other: 5 },
      done: ['sweep', 'sweep', 3],
      charged: ['cinderKit', 'toString'],
      winners: 'all',
      badges: ['swift', 'made-up'],
      fresh: ['made-up', 'swift', 'dodge-10'],
    };
    expect(parseFeats(raw)).toEqual({
      counts: { glass: 2 },
      done: ['sweep'],
      charged: ['cinderKit'],
      winners: [],
      badges: ['swift'],
      fresh: ['swift'],
    });
    expect(parseCardChoice({ first: 999, second: 0 })).toBeNull();
    expect(parseCardChoice({ first: 0, second: 0, title: 'dodge-10', picture: 'moon' as StageId })).toEqual({
      first: 0,
      second: 0,
      title: null,
      picture: 'sky',
    });
  });
});
