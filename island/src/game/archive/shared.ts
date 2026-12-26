import type { Element, HudState } from '../../core/contracts.ts';
import type { Game } from '../sim.ts';

export type Word = Element;
export type WordSource = 'reaction' | 'lectern' | 'dodge' | 'tide';

export interface PageView {
  /** Up to three words, oldest first. */
  readonly words: readonly Word[];
  /** Seconds since the third word was written; 0 with fewer than three. The spell comes at 0.4. */
  readonly readT: number;
  /** Goes up by one with every word, spell and wipe. */
  readonly seq: number;
}

/** A 'page' falls on one enemy, a 'beam' stands on one enemy, a 'wave' and a 'pull' and 'roots' belong to a place. */
export type SpellKind = 'page' | 'wave' | 'pull' | 'beam' | 'roots';

/** One piece of a spell while it lasts. Pages and beams follow the enemy they are meant for. */
export interface SpellView {
  id: number;
  kind: SpellKind;
  word: Word;
  x: number;
  z: number;
  /** Where the spell was centred; for a wave where it began. */
  fromX: number;
  fromZ: number;
  t: number;
  dur: number;
  /** For a wave the distance its crest has come so far. */
  radius: number;
  /** 1 plus 0.25 per matching earlier word. */
  strength: number;
  /** The start door's spell: only to look at. */
  show: boolean;
}

export interface TideView {
  /** 'warn': the bell has rung and the water rises. */
  state: 'idle' | 'warn' | 'high' | 'ebb';
  /** Seconds in the current state. */
  t: number;
  /** 0 = dry, 1 = ankle-deep. */
  level: number;
}

export interface LecternView {
  readonly x: number;
  readonly z: number;
  readonly islet: number;
  /** 1 right after a word was written on it, 0 when it can be used again. */
  rest: number;
  /** The word that burns on it while it rests. */
  word: Word | null;
}

export interface PlateView {
  readonly x: number;
  readonly z: number;
  lit: Word | null;
  /** 0..1, how long a familiar has stood on it. */
  stand: number;
}

export interface ArchiveDoorView {
  /** 'reading': all three letters burn and the door is about to cast their spell. */
  state: 'closed' | 'reading' | 'open';
  /** Seconds in the current state. */
  t: number;
}

export interface InkView {
  id: number;
  x: number;
  z: number;
  radius: number;
  t: number;
  dur: number;
}

/** Runs once for every word that got onto the page, after it is there. */
export type WordListener = (game: Game, word: Word, source: WordSource) => void;
/** Runs once per spell as it is cast; the second reading of Rhyme is no new spell. `blank`: it came with a Blank Page. */
export type SpellListener = (game: Game, word: Word, strength: number, blank: boolean) => void;

export interface ArchiveRuleLike {
  readonly page: PageView;
  readonly spells: readonly SpellView[];
  readonly tide: TideView;
  readonly lecterns: readonly LecternView[];
  readonly plates: readonly PlateView[];
  readonly door: ArchiveDoorView;
  readonly ink: readonly InkView[];
  writeWord(game: Game, word: Word, source: WordSource, castId: number, x?: number, z?: number): boolean;
  wipeWord(game: Game): boolean;
  clearPage(game: Game): void;
  onWord(listener: WordListener): () => void;
  onSpell(listener: SpellListener): () => void;
  startTide(game: Game): void;
  endTide(game: Game): void;
  setLecternRest(game: Game, seconds: number): void;
  inkSplash(game: Game, x: number, z: number, radius: number, seconds: number): void;
  inkAt(x: number, z: number): boolean;
  castSpell(game: Game, word: Word, strength: number, x: number, z: number, blank: boolean): void;
  archiveHud(): HudState['page'];
}

/** The archive rule of the running stage, or null anywhere else. */
export function getArchiveRule(game: { rule?: unknown } | null | undefined): ArchiveRuleLike | null {
  const rule = game?.rule;
  return rule && typeof rule === 'object' && 'page' in rule && 'lecterns' in rule ? (rule as ArchiveRuleLike) : null;
}

/**
 * Writes a word on the page. False when nothing was written: outside an arena, less than 0.6 s after the last word, or
 * when this cast has written already. A 'reaction' needs the castId of a hero; the others may pass 0.
 */
export function writeWord(game: Game, word: Word, source: WordSource, castId: number): boolean {
  return getArchiveRule(game)?.writeWord(game, word, source, castId) ?? false;
}

/**
 * Wipes the last word, at most every 3 s; false when nothing was wiped. Three words that are being read are safe.
 * Ink attacks call it only when `damageHero` reports 'hit'.
 */
export function wipeWord(game: Game): boolean {
  return getArchiveRule(game)?.wipeWord(game) ?? false;
}

export function clearPage(game: Game): void {
  getArchiveRule(game)?.clearPage(game);
}

/** Tells the listener about every word until the returned function is called or the rule is reset. */
export function onWord(game: Game, listener: WordListener): () => void {
  return getArchiveRule(game)?.onWord(listener) ?? (() => {});
}

/** Tells the listener about every spell until the returned function is called or the rule is reset. */
export function onSpell(game: Game, listener: SpellListener): () => void {
  return getArchiveRule(game)?.onSpell(listener) ?? (() => {});
}

/** Rings the bell: 1.5 s of rising water, 6 s ankle-deep, then it ebbs away by itself. Ignored while one is running. */
export function startTide(game: Game): void {
  getArchiveRule(game)?.startTide(game);
}

/** Lets the water run off now. */
export function endTide(game: Game): void {
  getArchiveRule(game)?.endTide(game);
}

/** 0 = dry, 1 = ankle-deep. */
export function tideLevel(game: Game): number {
  return getArchiveRule(game)?.tide.level ?? 0;
}

/** How long lecterns rest from now on in this hall. Every hall starts with its own value: 12, and 6 in the Reader's. */
export function setLecternRest(game: Game, seconds: number): void {
  getArchiveRule(game)?.setLecternRest(game, seconds);
}

/** Ink on the floor that slows heroes by 35%. It does no damage and wipes nothing by itself. */
export function inkSplash(game: Game, x: number, z: number, radius: number, seconds: number): void {
  getArchiveRule(game)?.inkSplash(game, x, z, radius, seconds);
}

export function inkAt(game: Game, x: number, z: number): boolean {
  return getArchiveRule(game)?.inkAt(x, z) ?? false;
}

/** Casts a spell at once, without a page. `blank` brings the abilities of the team 3 s closer. */
export function castSpell(game: Game, word: Word, strength: number, x: number, z: number, blank: boolean): void {
  getArchiveRule(game)?.castSpell(game, word, strength, x, z, blank);
}

/** The page on the HUD; null outside the archive. */
export function pageHud(game: Game): HudState['page'] {
  return getArchiveRule(game)?.archiveHud() ?? null;
}
