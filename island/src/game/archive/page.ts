import type { HudState } from '../../core/contracts.ts';
import type { PageView, Word } from './shared.ts';
import { RULE_TUNING } from './tuning-rule.ts';

const P = RULE_TUNING.page;

interface Mark {
  word: Word;
  castId: number;
  x: number;
  z: number;
  /** Written under a lectern's light. */
  lit: boolean;
}

/** A page that has just been read. */
export interface Reading {
  readonly words: readonly Word[];
  readonly word: Word;
  readonly strength: number;
  readonly blank: boolean;
}

/** 1 plus 0.25 for each of the first `earlier` words that is the same as the last. */
export function spellStrength(words: readonly Word[], last: Word, earlier: number): number {
  let strength = 1;
  for (let i = 0; i < earlier; i++) if (words[i] === last) strength += P.echoBonus;
  return strength;
}

export class PageSystem {
  private readonly words: Word[] = [];
  private readonly state = { words: this.words as readonly Word[], readT: 0, seq: 0 };
  readonly view: PageView = this.state;
  private marks: Mark[] = [];
  /** Words written while the page is being read: they begin the next one. */
  private queue: Mark[] = [];
  private readonly written = new Set<number>();
  private readonly hudState = {
    words: this.words as readonly Word[],
    seq: 0,
    next: null as Word | null,
    strength: 1,
  };
  private time = 0;
  private wordAt = -Infinity;
  private wipeAt = -Infinity;

  /** A clean page; `seq` goes on so that nobody mistakes it for the old one. */
  clear(): void {
    if (this.marks.length + this.queue.length > 0) this.state.seq++;
    this.marks.length = 0;
    this.queue.length = 0;
    this.written.clear();
    this.wordAt = -Infinity;
    this.wipeAt = -Infinity;
    this.state.readT = 0;
    this.sync();
  }

  reset(): void {
    this.clear();
    this.time = 0;
    this.state.seq = 0;
  }

  private sync(): void {
    this.words.length = 0;
    for (const m of this.marks) this.words.push(m.word);
  }

  get full(): boolean {
    return this.marks.length >= P.words;
  }

  /** Where the last word of a full page was written. */
  get last(): { readonly x: number; readonly z: number } | null {
    return this.marks[this.marks.length - 1] ?? null;
  }

  /** The place of the word on its page, 0 to 2, or -1 when it was refused. */
  write(word: Word, castId: number, x: number, z: number, lit: boolean): number {
    if (this.time - this.wordAt < P.wordGap - 1e-6) return -1;
    if (castId > 0 && this.written.has(castId)) return -1;
    // A full page that nobody is there to hear takes nothing more.
    if (this.full && this.state.readT >= P.readDelay - 1e-6) return -1;
    const list = this.full ? this.queue : this.marks;
    list.push({ word, castId, x, z, lit });
    if (castId > 0) this.written.add(castId);
    this.wordAt = this.time;
    this.state.seq++;
    this.sync();
    return list.length - 1;
  }

  /** The cast that wrote the last word touched a lectern as well: the word counts as written there. */
  light(castId: number): boolean {
    const list = this.queue.length > 0 ? this.queue : this.marks;
    const last = list[list.length - 1];
    if (!last || last.lit || last.castId !== castId) return false;
    last.lit = true;
    return true;
  }

  wipe(): Word | null {
    if (this.time - this.wipeAt < RULE_TUNING.ink.wipeGap - 1e-6) return null;
    const list = this.full ? this.queue : this.marks;
    const gone = list.pop();
    if (!gone) return null;
    this.wipeAt = this.time;
    this.state.seq++;
    this.sync();
    return gone.word;
  }

  /** True once three words have been read aloud and wait for their spell. */
  update(dt: number): boolean {
    this.time += dt;
    if (!this.full) return false;
    this.state.readT += dt;
    return this.state.readT >= P.readDelay - 1e-6;
  }

  /** Turns the full page over. */
  take(keepLast: boolean): Reading {
    const last = this.marks[this.marks.length - 1]!;
    const words = this.words.slice();
    const reading: Reading = {
      words,
      word: last.word,
      strength: spellStrength(words, last.word, words.length - 1),
      blank: last.lit,
    };
    this.marks = keepLast ? [{ ...last, lit: false }, ...this.queue] : this.queue;
    this.queue = [];
    this.state.readT = 0;
    this.state.seq++;
    this.sync();
    return reading;
  }

  hud(active: Word): NonNullable<HudState['page']> {
    const h = this.hudState;
    const n = this.words.length;
    h.seq = this.state.seq;
    h.next = n < P.words - 1 ? null : this.full ? this.words[n - 1]! : active;
    h.strength = h.next ? spellStrength(this.words, h.next, P.words - 1) : 1;
    return h;
  }
}
