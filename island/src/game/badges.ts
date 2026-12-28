import type { PlayableId, StageId } from '../core/contracts.ts';
import { HAS_SECOND_JOURNEY } from '../core/edition.ts';
import { MAX_BOND_LEVEL, bondLevel } from './bond.ts';
import { COMBO_BOOK } from './combo-book.ts';
import { PLAYABLES, PLAYABLE_ORDER, HERO_ORDER, WILD_PLAYABLE_ORDER } from './tuning.ts';

/** Visible rewards only: a badge never makes anyone stronger. */
export type BadgeRank = 1 | 2 | 3;
export type BadgeGroup = 'journey' | 'friends' | 'combos' | 'skill' | 'places';

export const BADGE_GROUPS: readonly { id: BadgeGroup; name: string }[] = [
  { id: 'journey', name: 'The journey' },
  { id: 'friends', name: 'Friends' },
  { id: 'combos', name: 'Combos' },
  { id: 'skill', name: 'Skill' },
  { id: 'places', name: 'Tricks of each place' },
];

export type FeatCount = 'dodges' | 'charged' | 'reactions' | 'ambushes' | 'glass';
export const FEAT_COUNTS: readonly FeatCount[] = ['dodges', 'charged', 'reactions', 'ambushes', 'glass'];

/** What the player has done, as far as the rest of the save does not already tell. */
export interface Feats {
  counts: Partial<Record<FeatCount, number>>;
  /** Things done at least once, such as 'noFaint' or 'spell:fire'. */
  done: string[];
  /** Familiars that let go of a charged attack. */
  charged: PlayableId[];
  /** Familiars that were on the team when a guardian was freed. */
  winners: PlayableId[];
  /** Earned badges, oldest first. */
  badges: string[];
  /** Earned badges the player has not looked at yet. */
  fresh: string[];
}

export interface BadgeSource {
  tamed: readonly string[];
  combos: readonly string[];
  stages: Partial<Record<StageId, { cleared: boolean; bestSeconds: number | null }>>;
  second: Partial<Record<StageId, { cleared: boolean }>>;
  bestSeconds: number | null;
  bonds: Partial<Record<PlayableId, { xp: number }>>;
  feats: Feats;
}

export interface BadgeDef {
  id: string;
  name: string;
  text: string;
  icon: string;
  group: BadgeGroup;
  rank: BadgeRank;
  goal: number;
  have: (s: BadgeSource) => number;
  /** A title for the team card. */
  title?: string;
  /** A picture for the team card. */
  picture?: StageId;
  /** The picture of the same place as the second journey shows it. */
  secondPicture?: StageId;
}

export const SPELL_ELEMENTS = ['fire', 'water', 'light', 'wind', 'earth'] as const;
export const SWIFT_SECONDS = 480;
export const BOSS_HITS_ALLOWED = 3;
export const COMBO_GOAL = 200;

const cleared = (s: BadgeSource, id: StageId): boolean =>
  s.stages[id]?.cleared === true || (id === 'meadow' && s.bestSeconds !== null);
const flag = (s: BadgeSource, id: string): number => (s.feats.done.includes(id) ? 1 : 0);
const count = (s: BadgeSource, id: FeatCount): number => s.feats.counts[id] ?? 0;
const highestBond = (s: BadgeSource): number =>
  PLAYABLE_ORDER.reduce((best, id) => Math.max(best, bondLevel(s.bonds[id]?.xp ?? 0)), 1);

const freed = (
  id: StageId,
  name: string,
  guardian: string,
  icon: string,
  rank: BadgeRank,
  title?: string
): BadgeDef => ({
  id: `freed-${id}`,
  name,
  text: `Free the ${guardian}`,
  icon,
  group: 'journey',
  rank,
  goal: 1,
  have: (s) => (cleared(s, id) ? 1 : 0),
  picture: id,
  title,
});

export const BADGES: readonly BadgeDef[] = [
  freed('meadow', 'In Full Bloom', 'Meadow Guardian', 'flower', 1),
  freed('caves', 'Lights On', 'Cave Warden', 'sparkle', 1),
  freed('ember', 'Cooling Down', 'Ember Titan', 'flame', 1),
  freed('frost', 'First Thaw', 'Queen of Frostpeak', 'boonDeepFreeze', 2),
  freed('forest', 'Moonrise', 'Moonthief', 'boonLongDusk', 2),
  freed('archive', 'A Happy Ending', 'Reader', 'book', 3, 'Storyteller'),

  {
    id: 'friend-1',
    name: 'New Friend',
    text: 'Bring home your first wild familiar',
    icon: 'paw',
    group: 'friends',
    rank: 1,
    goal: 1,
    have: (s) => s.tamed.length,
    title: 'Friend of the Wild',
  },
  {
    id: 'friend-9',
    name: 'Full House',
    text: 'Bring home 9 wild familiars',
    icon: 'home',
    group: 'friends',
    rank: 2,
    goal: 9,
    have: (s) => s.tamed.length,
    title: 'Familiar Keeper',
  },
  {
    id: 'friend-all',
    name: 'Everyone Is Home',
    text: 'Bring home every wild familiar',
    icon: 'heart',
    group: 'friends',
    rank: 3,
    goal: WILD_PLAYABLE_ORDER.length,
    have: (s) => s.tamed.length,
    title: 'Heart of the Sky',
  },
  {
    id: 'bond-5',
    name: 'Side by Side',
    text: 'Reach bond level 5 with a familiar',
    icon: 'boonKindred',
    group: 'friends',
    rank: 1,
    goal: 5,
    have: highestBond,
    title: 'True Companion',
  },
  {
    id: 'bond-10',
    name: 'Never Apart',
    text: `Reach bond level ${MAX_BOND_LEVEL} with a familiar`,
    icon: 'boonHearth',
    group: 'friends',
    rank: 3,
    goal: MAX_BOND_LEVEL,
    have: highestBond,
    title: 'Best Friend',
  },
  {
    id: 'winners-9',
    name: 'Fresh Faces',
    text: 'Free guardians with 9 different familiars',
    icon: 'boonRelayRunner',
    group: 'friends',
    rank: 2,
    goal: 9,
    have: (s) => s.feats.winners.length,
  },
  {
    id: 'winners-all',
    name: 'Everyone Gets a Turn',
    text: 'Free guardians with every familiar',
    icon: 'trophy',
    group: 'friends',
    rank: 3,
    goal: PLAYABLE_ORDER.length,
    have: (s) => s.feats.winners.length,
    title: 'Team Captain',
  },

  {
    id: 'combo-1',
    name: 'It Goes Bang',
    text: 'Set off your first elemental combo',
    icon: 'boonChainSpark',
    group: 'combos',
    rank: 1,
    goal: 1,
    have: (s) => s.combos.length,
  },
  {
    id: 'combo-all',
    name: 'The Whole Recipe Book',
    text: 'Discover every elemental combo',
    icon: 'boonAuthorsHand',
    group: 'combos',
    rank: 2,
    goal: COMBO_BOOK.length,
    have: (s) => COMBO_BOOK.filter((c) => s.combos.includes(c.id)).length,
    title: 'Combo Cook',
  },
  {
    id: 'reactions',
    name: 'Chain Reaction',
    text: 'Set off 2000 elemental combos',
    icon: 'boonBigBang',
    group: 'combos',
    rank: 3,
    goal: 2000,
    have: (s) => count(s, 'reactions'),
    title: 'Stormbringer',
  },

  {
    id: 'dodge-10',
    name: 'Light on Your Feet',
    text: 'Make 10 perfect dodges',
    icon: 'dodge',
    group: 'skill',
    rank: 1,
    goal: 10,
    have: (s) => count(s, 'dodges'),
  },
  {
    id: 'dodge-100',
    name: "Can't Catch Me",
    text: 'Make 100 perfect dodges',
    icon: 'boonAfterimage',
    group: 'skill',
    rank: 2,
    goal: 100,
    have: (s) => count(s, 'dodges'),
    title: 'Quickpaw',
  },
  {
    id: 'charge-25',
    name: 'Worth the Wait',
    text: 'Let go of 25 charged attacks',
    icon: 'charge',
    group: 'skill',
    rank: 1,
    goal: 25,
    have: (s) => count(s, 'charged'),
  },
  {
    id: 'charge-all',
    name: `${PLAYABLE_ORDER.length} Big Finishes`,
    text: "Use every familiar's charged attack",
    icon: 'boonSupercell',
    group: 'skill',
    rank: 2,
    goal: PLAYABLE_ORDER.length,
    have: (s) => s.feats.charged.length,
    title: 'Heavy Hitter',
  },
  {
    id: 'combo-hits',
    name: 'On a Roll',
    text: `Land ${COMBO_GOAL} hits without letting the count run out`,
    icon: 'bolt',
    group: 'skill',
    rank: 2,
    goal: 1,
    have: (s) => flag(s, 'comboHits'),
  },
  {
    id: 'clean-island',
    name: 'Not a Scratch',
    text: 'Clear an island without being hurt',
    icon: 'feather',
    group: 'skill',
    rank: 2,
    goal: 1,
    have: (s) => flag(s, 'cleanIsland'),
  },
  {
    id: 'no-faint',
    name: 'Nobody Falls',
    text: 'Free a guardian with nobody going down',
    icon: 'shield',
    group: 'skill',
    rank: 2,
    goal: 1,
    have: (s) => flag(s, 'noFaint'),
    title: 'Safe Paws',
  },
  {
    id: 'swift',
    name: 'Quick March',
    text: `Free a guardian in under ${SWIFT_SECONDS / 60} minutes`,
    icon: 'clock',
    group: 'skill',
    rank: 2,
    goal: 1,
    have: (s) =>
      Object.values(s.stages).some((p) => p.cleared && p.bestSeconds !== null && p.bestSeconds < SWIFT_SECONDS) ||
      (s.bestSeconds !== null && s.bestSeconds < SWIFT_SECONDS)
        ? 1
        : 0,
    title: 'Windrunner',
  },
  {
    id: 'same-element',
    name: 'Birds of a Feather',
    text: 'Free a guardian with three familiars of one element',
    icon: 'clover',
    group: 'skill',
    rank: 2,
    goal: 1,
    have: (s) => flag(s, 'sameElement'),
    title: 'One of a Kind',
  },
  {
    id: 'clean-boss',
    name: 'Dance With a Guardian',
    text: `Free a guardian and get hurt at most ${BOSS_HITS_ALLOWED} times in that fight`,
    icon: 'music',
    group: 'skill',
    rank: 3,
    goal: 1,
    have: (s) => flag(s, 'cleanBoss'),
    title: 'Moon Dancer',
  },
  {
    id: 'starters',
    name: 'Where It All Began',
    text: 'Free the Reader with the three starters',
    icon: 'star',
    group: 'skill',
    rank: 3,
    goal: 1,
    have: (s) => flag(s, 'startersArchive'),
    title: 'Old Soul',
  },

  {
    id: 'tame-3',
    name: "Three's Company",
    text: 'Tame three wild familiars in one run',
    icon: 'leaf',
    group: 'places',
    rank: 1,
    goal: 1,
    have: (s) => flag(s, 'tame3'),
  },
  {
    id: 'resonance',
    name: 'Ring the Caves',
    text: 'Crystal Caves: wake every crystal of an island together',
    icon: 'boonEchoChamber',
    group: 'places',
    rank: 1,
    goal: 1,
    have: (s) => flag(s, 'resonance'),
  },
  {
    id: 'glass',
    name: 'Glassmaker',
    text: 'Ember Hollow: turn lava to glass 20 times',
    icon: 'boonGlassblower',
    group: 'places',
    rank: 1,
    goal: 20,
    have: (s) => count(s, 'glass'),
  },
  {
    id: 'sweep',
    name: 'Strike!',
    text: 'Frostpeak Summit: bowl over three with one block of ice',
    icon: 'boonCurlingStone',
    group: 'places',
    rank: 1,
    goal: 1,
    have: (s) => flag(s, 'sweep'),
  },
  {
    id: 'ambush',
    name: 'Boo!',
    text: 'Shadow Forest: ambush from the shade 10 times',
    icon: 'boonNightWalker',
    group: 'places',
    rank: 1,
    goal: 10,
    have: (s) => count(s, 'ambushes'),
  },
  {
    id: 'spells',
    name: 'Well Read',
    text: 'Sunken Archive: cast a spell of every element',
    icon: 'quill',
    group: 'places',
    rank: 1,
    goal: SPELL_ELEMENTS.length,
    have: (s) => SPELL_ELEMENTS.filter((el) => s.feats.done.includes(`spell:${el}`)).length,
    title: 'Spellbinder',
  },
  // Visit links store the place in this list, so new badges go to the end.
  {
    id: 'second-meadow',
    name: 'The Night Gardener',
    text: 'Second Journey: free the Meadow Guardian at midnight',
    icon: 'boonLongDusk',
    group: 'journey',
    rank: 3,
    goal: 1,
    have: (s) => (s.second.meadow?.cleared ? 1 : 0),
    title: 'Night Gardener',
    secondPicture: 'meadow',
  },
  {
    id: 'second-caves',
    name: 'The Lamplighter',
    text: 'Second Journey: free the Cave Warden with the lights out',
    icon: 'boonLanternHeart',
    group: 'journey',
    rank: 3,
    goal: 1,
    have: (s) => (s.second.caves?.cleared ? 1 : 0),
    title: 'Lamplighter',
    secondPicture: 'caves',
  },
  {
    id: 'second-ember',
    name: 'The Tide Walker',
    text: 'Second Journey: free the Ember Titan while the lava rises',
    icon: 'boonSlowGlass',
    group: 'journey',
    rank: 3,
    goal: 1,
    have: (s) => (s.second.ember?.cleared ? 1 : 0),
    title: 'Tide Walker',
    secondPicture: 'ember',
  },
  {
    id: 'second-frost',
    name: 'The Fire Keeper',
    text: 'Second Journey: free the Queen of Frostpeak in the blizzard',
    icon: 'boonColdSnap',
    group: 'journey',
    rank: 3,
    goal: 1,
    have: (s) => (s.second.frost?.cleared ? 1 : 0),
    title: 'Fire Keeper',
    secondPicture: 'frost',
  },
  {
    id: 'second-forest',
    name: 'The Shadow Friend',
    text: 'Second Journey: free the Moonthief on the night without a moon',
    icon: 'boonNightWalker',
    group: 'journey',
    rank: 3,
    goal: 1,
    have: (s) => (s.second.forest?.cleared ? 1 : 0),
    title: 'Shadow Friend',
    secondPicture: 'forest',
  },
  {
    id: 'second-archive',
    name: 'The Last Word',
    text: 'Second Journey: free the Reader from his red pen',
    icon: 'boonRhyme',
    group: 'journey',
    rank: 3,
    goal: 1,
    have: (s) => (s.second.archive?.cleared ? 1 : 0),
    title: 'Last Word',
    secondPicture: 'archive',
  },
];

/** The badges this edition shows. A save from elsewhere may hold others: they are kept, not counted. */
export const OPEN_BADGES: readonly BadgeDef[] = HAS_SECOND_JOURNEY ? BADGES : BADGES.filter((b) => !b.secondPicture);

export function openCount(badges: readonly string[]): number {
  return OPEN_BADGES.filter((b) => badges.includes(b.id)).length;
}

const BY_ID = new Map(BADGES.map((b) => [b.id, b]));

export function badgeDef(id: string): BadgeDef | undefined {
  return BY_ID.get(id);
}

export function emptyFeats(): Feats {
  return { counts: {}, done: [], charged: [], winners: [], badges: [], fresh: [] };
}

function strings(value: unknown, ok: (id: string) => boolean): string[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.filter((v): v is string => typeof v === 'string' && ok(v)))];
}

const isPlayable = (id: string): id is PlayableId => Object.hasOwn(PLAYABLES, id);

/** Repairs a stored value. */
export function parseFeats(raw: unknown): Feats {
  const out = emptyFeats();
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return out;
  const r = raw as Record<string, unknown>;
  const counts = typeof r.counts === 'object' && r.counts !== null ? (r.counts as Record<string, unknown>) : {};
  for (const id of FEAT_COUNTS) {
    const n = Object.hasOwn(counts, id) ? counts[id] : 0;
    if (typeof n === 'number' && Number.isFinite(n) && n >= 1) out.counts[id] = Math.min(1e6, Math.floor(n));
  }
  out.done = strings(r.done, (id) => id.length < 40);
  out.charged = strings(r.charged, isPlayable) as PlayableId[];
  out.winners = strings(r.winners, isPlayable) as PlayableId[];
  out.badges = strings(r.badges, (id) => BY_ID.has(id));
  out.fresh = strings(r.fresh, (id) => out.badges.includes(id));
  return out;
}

/** Hands out every badge the save now proves and returns the new ones. A badge once earned stays. */
export function awardBadges(save: BadgeSource): BadgeDef[] {
  const { feats } = save;
  const won = BADGES.filter((b) => !feats.badges.includes(b.id) && b.have(save) >= b.goal);
  for (const b of won) {
    feats.badges.push(b.id);
    feats.fresh.push(b.id);
  }
  return won;
}

/** The finest badges first, and among equals the newest. */
export function bestBadges(earned: readonly string[], limit: number): BadgeDef[] {
  return earned
    .map((id, at) => ({ def: BY_ID.get(id), at }))
    .filter((b): b is { def: BadgeDef; at: number } => b.def !== undefined)
    .sort((a, b) => b.def.rank - a.def.rank || b.at - a.at)
    .slice(0, limit)
    .map((b) => b.def);
}

export function isStarterTeam(team: readonly PlayableId[]): boolean {
  return team.length === HERO_ORDER.length && HERO_ORDER.every((id) => team.includes(id));
}

export function isOneElement(team: readonly PlayableId[]): boolean {
  return team.length > 1 && team.every((id) => PLAYABLES[id].element === PLAYABLES[team[0]!].element);
}
