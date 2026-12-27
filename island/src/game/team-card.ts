import type { PlayableId, StageId } from '../core/contracts.ts';
import { BADGES, badgeDef, type BadgeDef } from './badges.ts';
import { MAX_BOND_LEVEL, bondLevel } from './bond.ts';
import type { SaveData } from './save.ts';
import { PLAYABLE_ORDER } from './tuning.ts';

/**
 * Names are made of two listed words, so nobody can write to anybody. Links store the place of a word
 * in its list: only ever add words at the end.
 */
export const NAME_FIRST = [
  'Mossy',
  'Sleepy',
  'Sunny',
  'Brave',
  'Fluffy',
  'Misty',
  'Golden',
  'Tiny',
  'Merry',
  'Wandering',
  'Cloudy',
  'Velvet',
  'Curious',
  'Frosty',
  'Glowing',
  'Honey',
  'Gentle',
  'Starry',
  'Breezy',
  'Copper',
  'Silver',
  'Dancing',
  'Quiet',
  'Rosy',
  'Lucky',
  'Dreamy',
  'Bouncy',
  'Hidden',
  'Amber',
  'Cozy',
  'Twinkling',
  'Plucky',
  'Minty',
  'Rainy',
  'Speedy',
  'Humming',
] as const;
export const NAME_SECOND = [
  'Lantern',
  'Acorn',
  'Feather',
  'Pebble',
  'Comet',
  'Teapot',
  'Willow',
  'Biscuit',
  'Moonbeam',
  'Clover',
  'Puddle',
  'Compass',
  'Ember',
  'Thistle',
  'Whisker',
  'Meadow',
  'Button',
  'Kettle',
  'Snowflake',
  'Harbor',
  'Mushroom',
  'Bramble',
  'Pancake',
  'Firefly',
  'Ribbon',
  'Cloud',
  'Marble',
  'Sparrow',
  'Blossom',
  'Cricket',
  'Pinecone',
  'Mitten',
  'Dumpling',
  'Bell',
  'Star',
  'Quill',
] as const;

export type CardPicture = 'sky' | StageId | `second-${StageId}`;
/** The stages in journey order; each picture comes with the badge for its guardian. */
const STAGES: readonly StageId[] = BADGES.flatMap((b) => b.picture ?? []);
const pictureOf = (b: BadgeDef): CardPicture[] =>
  b.picture ? [b.picture] : b.secondPicture ? [`second-${b.secondPicture}`] : [];
export const CARD_PICTURES: readonly CardPicture[] = ['sky', ...BADGES.flatMap(pictureOf)];

/** What the player picks for the card. */
export interface CardChoice {
  first: number;
  second: number;
  /** The badge whose title is worn. */
  title: string | null;
  picture: CardPicture;
}

/** Everything the card shows. */
export interface TeamCard extends CardChoice {
  team: PlayableId[];
  levels: number[];
  badges: string[];
  freed: StageId[];
  best: { stage: StageId; seconds: number } | null;
}

/** What a visit link carries. */
export interface Visitor {
  name: string;
  title: string | null;
  team: PlayableId[];
  levels: number[];
  badges: number;
  freed: number;
}

export function randomName(rand: () => number = Math.random): { first: number; second: number } {
  const pick = (n: number): number => Math.min(n - 1, Math.floor(rand() * n));
  return { first: pick(NAME_FIRST.length), second: pick(NAME_SECOND.length) };
}

export function cardName(card: Pick<CardChoice, 'first' | 'second'>): string {
  return `${NAME_FIRST[card.first] ?? NAME_FIRST[0]} ${NAME_SECOND[card.second] ?? NAME_SECOND[0]}`;
}

export function titleText(badge: string | null): string | null {
  return (badge && badgeDef(badge)?.title) || null;
}

/** Badges whose titles can be worn, in the order of the badge book. */
export function earnedTitles(badges: readonly string[]): string[] {
  return BADGES.filter((b) => b.title && badges.includes(b.id)).map((b) => b.id);
}

export function earnedPictures(badges: readonly string[]): CardPicture[] {
  const own = BADGES.filter((b) => badges.includes(b.id)).flatMap(pictureOf);
  return CARD_PICTURES.filter((p) => p === 'sky' || own.includes(p));
}

function index(value: unknown, length: number): number | null {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value < length ? value : null;
}

/** Repairs a stored choice; null when the player has no name yet. */
export function parseCardChoice(raw: unknown): CardChoice | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const r = raw as Record<string, unknown>;
  const first = index(r.first, NAME_FIRST.length);
  const second = index(r.second, NAME_SECOND.length);
  if (first === null || second === null) return null;
  return {
    first,
    second,
    title: typeof r.title === 'string' && badgeDef(r.title)?.title ? r.title : null,
    picture: CARD_PICTURES.includes(r.picture as CardPicture) ? (r.picture as CardPicture) : 'sky',
  };
}

export function buildCard(save: SaveData, choice: CardChoice): TeamCard {
  const { badges } = save.feats;
  const freed = STAGES.filter((id) => save.stages[id]?.cleared || (id === 'meadow' && save.bestSeconds !== null));
  let best: TeamCard['best'] = null;
  for (const stage of freed) {
    const seconds = save.stages[stage]?.bestSeconds ?? (stage === 'meadow' ? save.bestSeconds : null);
    if (seconds !== null && (!best || seconds < best.seconds)) best = { stage, seconds };
  }
  return {
    ...choice,
    title: earnedTitles(badges).includes(choice.title ?? '') ? choice.title : null,
    picture: earnedPictures(badges).includes(choice.picture) ? choice.picture : 'sky',
    team: save.team.slice(),
    levels: save.team.map((id) => bondLevel(save.bonds[id]?.xp ?? 0)),
    badges: badges.slice(),
    freed,
    best,
  };
}

const VERSION = '1';
const FIELD = 2;
const FIELDS = 11;

/** Letters and digits only. Every field is a place in a list or a small number, never text. */
export function visitCode(card: TeamCard): string {
  const title = BADGES.findIndex((b) => b.id === card.title) + 1;
  const fields = [
    card.first,
    card.second,
    title,
    ...card.team.map((id) => PLAYABLE_ORDER.indexOf(id)),
    ...card.levels,
    card.badges.length,
    card.freed.length,
  ];
  return VERSION + fields.map((n) => n.toString(36).padStart(FIELD, '0')).join('');
}

/** Null for anything that is not a complete, valid code. */
export function parseVisit(code: string | null | undefined): Visitor | null {
  if (!code || code.length !== 1 + FIELD * FIELDS || code[0] !== VERSION || !/^[0-9a-z]+$/.test(code)) return null;
  const n = Array.from({ length: FIELDS }, (_, i) => parseInt(code.slice(1 + i * FIELD, 1 + (i + 1) * FIELD), 36));
  const [first, second, title] = n as [number, number, number];
  const team = n.slice(3, 6).flatMap((i) => PLAYABLE_ORDER[i] ?? []);
  const levels = n.slice(6, 9);
  const [badges, freed] = n.slice(9) as [number, number];
  if (first >= NAME_FIRST.length || second >= NAME_SECOND.length) return null;
  if (new Set(team).size !== 3) return null;
  if (title > BADGES.length || badges > BADGES.length || freed > STAGES.length) return null;
  if (levels.some((l) => l < 1 || l > MAX_BOND_LEVEL)) return null;
  return {
    name: cardName({ first, second }),
    title: title > 0 ? (BADGES[title - 1]!.title ?? null) : null,
    team,
    levels,
    badges,
    freed,
  };
}
