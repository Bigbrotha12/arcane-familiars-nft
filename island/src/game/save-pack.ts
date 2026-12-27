import type { Bonds, StageId } from '../core/contracts.ts';
import { BADGES, FEAT_COUNTS } from './badges.ts';
import { BOND_STATS } from './bond.ts';
import { COMBO_BOOK } from './combo-book.ts';
import { STAGE_IDS, type PortableSave, type StageProgress } from './save.ts';
import { CARD_PICTURES } from './team-card.ts';
import { PLAYABLE_ORDER } from './tuning.ts';

/*
 * A save as few bytes. Things are stored as their place in a list, so every list used here (also those of
 * other files) may only grow at its end. Text that is in no list is stored as it is.
 */

const BADGE_IDS = BADGES.map((b) => b.id);
const COMBO_IDS = COMBO_BOOK.map((c) => c.id) as readonly string[];
export const DONE_IDS: readonly string[] = [
  ...[
    'comboHits',
    'tame3',
    'cleanIsland',
    'cleanBoss',
    'noFaint',
    'sameElement',
    'startersArchive',
    'resonance',
    'sweep',
  ],
  ...['spell:fire', 'spell:water', 'spell:light', 'spell:wind', 'spell:earth'],
];
export const STORY_IDS: readonly string[] = [
  ...STAGE_IDS.flatMap((id) => [`${id}:opening`, `${id}:freed`]),
  ...STAGE_IDS.flatMap((id) => [`second-${id}:opening`, `second-${id}:freed`]),
  ...STAGE_IDS.map((id) => `tip:affinity-${id}`),
  ...['ending', 'tip:ability-dots', 'tip:forest-gaze', 'tip:friend-replaced'],
];
/** Longest text that is kept, and how many. */
const MAX_TEXT = 60;
const MAX_ITEMS = 250;
const POINT_BASE = 8;

class Writer {
  readonly bytes: number[] = [];

  byte(n: number): void {
    this.bytes.push(n & 255);
  }
  /** Whole numbers from 0; seven bits to a byte. */
  num(n: number): void {
    let rest = Number.isFinite(n) ? Math.max(0, Math.round(n)) : 0;
    for (; rest > 127; rest = Math.floor(rest / 128)) this.byte((rest % 128) | 128);
    this.byte(rest);
  }
  /** Which of the list are there. */
  flags(list: readonly string[], has: (id: string) => boolean): void {
    this.num(list.length);
    for (let i = 0; i < list.length; i += 8)
      this.byte(list.slice(i, i + 8).reduce((bits, id, k) => bits | (has(id) ? 1 << k : 0), 0));
  }
  /** Items of the list, in their own order. */
  order(list: readonly string[], items: readonly string[]): void {
    const at = items.map((id) => list.indexOf(id)).filter((i) => i >= 0);
    this.num(at.length);
    for (const i of at) this.num(i);
  }
  texts(items: readonly string[]): void {
    const all = items.map((t) => new TextEncoder().encode(t)).filter((t) => t.length <= MAX_TEXT);
    this.num(Math.min(MAX_ITEMS, all.length));
    for (const t of all.slice(0, MAX_ITEMS)) {
      this.num(t.length);
      this.bytes.push(...t);
    }
  }
  /** Known ones as flags, the others as text. */
  known(list: readonly string[], items: readonly string[]): void {
    this.flags(list, (id) => items.includes(id));
    this.texts(items.filter((id) => !list.includes(id)));
  }
}

class Reader {
  private at = 0;
  private readonly bytes: Uint8Array;
  constructor(bytes: Uint8Array) {
    this.bytes = bytes;
  }

  byte(): number {
    const b = this.bytes[this.at++];
    if (b === undefined) throw new Error('save ends too early');
    return b;
  }
  num(): number {
    let out = 0;
    for (let k = 1; k < 2 ** 49; k *= 128) {
      const b = this.byte();
      out += (b & 127) * k;
      if (b < 128) return out;
    }
    throw new Error('number too long');
  }
  private count(): number {
    const n = this.num();
    if (n > MAX_ITEMS) throw new Error('list too long');
    return n;
  }
  numbers(): number[] {
    return Array.from({ length: this.count() }, () => this.num());
  }
  flags(list: readonly string[]): string[] {
    const n = this.count();
    const out: string[] = [];
    for (let i = 0; i < n; i += 8) {
      const bits = this.byte();
      for (let k = 0; k < 8 && i + k < n; k++) if (bits & (1 << k) && list[i + k]) out.push(list[i + k]!);
    }
    return out;
  }
  order(list: readonly string[]): string[] {
    return this.numbers().flatMap((i) => list[i] ?? []);
  }
  texts(): string[] {
    return Array.from({ length: this.count() }, () => {
      const t = Uint8Array.from({ length: this.count() }, () => this.byte());
      return new TextDecoder().decode(t);
    });
  }
  known(list: readonly string[]): string[] {
    return [...this.flags(list), ...this.texts()];
  }
}

type Stages = Partial<Record<StageId, StageProgress>>;

function writeStages(w: Writer, stages: Stages): void {
  w.flags(STAGE_IDS, (id) => id in stages);
  w.flags(STAGE_IDS, (id) => stages[id as StageId]?.cleared === true);
  for (const id of STAGE_IDS) if (stages[id]) w.num(stages[id].bestSeconds ?? 0);
}

function readStages(r: Reader): Stages {
  const there = r.flags(STAGE_IDS);
  const cleared = r.flags(STAGE_IDS);
  return Object.fromEntries(there.map((id) => [id, { cleared: cleared.includes(id), bestSeconds: r.num() || null }]));
}

function writeBonds(w: Writer, bonds: Bonds): void {
  const ids = PLAYABLE_ORDER.filter((id) => bonds[id]);
  w.flags(PLAYABLE_ORDER, (id) => (ids as string[]).includes(id));
  w.flags(PLAYABLE_ORDER, (id) => bonds[id as keyof Bonds]?.second === true);
  for (const id of ids) {
    const { xp, points } = bonds[id]!;
    w.num(xp);
    w.num(BOND_STATS.reduce((sum, stat) => sum * POINT_BASE + points[stat], 0));
  }
}

function readBonds(r: Reader): Record<string, unknown> {
  const there = r.flags(PLAYABLE_ORDER);
  const second = r.flags(PLAYABLE_ORDER);
  return Object.fromEntries(
    there.map((id) => {
      const xp = r.num();
      let rest = r.num();
      const points: Record<string, number> = {};
      for (const stat of [...BOND_STATS].reverse()) {
        points[stat] = rest % POINT_BASE;
        rest = Math.floor(rest / POINT_BASE);
      }
      return [id, second.includes(id) ? { xp, points, second: true } : { xp, points }];
    })
  );
}

export function packBytes(save: PortableSave): Uint8Array<ArrayBuffer> {
  const w = new Writer();
  const { feats, card } = save;
  w.byte((save.tutorialDone ? 1 : 0) | (card ? 2 : 0));
  w.order(STAGE_IDS, [save.lastStage]);
  w.num(save.bestSeconds ?? 0);
  w.order(PLAYABLE_ORDER, save.tamed);
  w.order(PLAYABLE_ORDER, save.team);
  writeStages(w, save.stages);
  writeStages(w, save.second);
  w.known(COMBO_IDS, save.combos);
  w.known(STORY_IDS, save.storySeen);
  writeBonds(w, save.bonds);
  w.num(FEAT_COUNTS.length);
  for (const id of FEAT_COUNTS) w.num(feats.counts[id] ?? 0);
  w.known(DONE_IDS, feats.done);
  w.flags(PLAYABLE_ORDER, (id) => (feats.charged as string[]).includes(id));
  w.flags(PLAYABLE_ORDER, (id) => (feats.winners as string[]).includes(id));
  w.order(BADGE_IDS, feats.badges);
  w.order(BADGE_IDS, feats.fresh);
  if (card) {
    w.num(card.first);
    w.num(card.second);
    w.order(BADGE_IDS, card.title ? [card.title] : []);
    w.order(CARD_PICTURES, [card.picture]);
  }
  return Uint8Array.from(w.bytes);
}

/** Plain data, still to be checked like any save from outside. Throws when it is cut short. */
export function unpackBytes(bytes: Uint8Array): Record<string, unknown> {
  const r = new Reader(bytes);
  const head = r.byte();
  const out: Record<string, unknown> = {
    tutorialDone: (head & 1) > 0,
    lastStage: r.order(STAGE_IDS)[0],
    bestSeconds: r.num() || null,
    tamed: r.order(PLAYABLE_ORDER),
    team: r.order(PLAYABLE_ORDER),
    stages: readStages(r),
    second: readStages(r),
    combos: r.known(COMBO_IDS),
    storySeen: r.known(STORY_IDS),
    bonds: readBonds(r),
  };
  const counts = r.numbers();
  out.feats = {
    counts: Object.fromEntries(FEAT_COUNTS.map((id, i) => [id, counts[i] ?? 0])),
    done: r.known(DONE_IDS),
    charged: r.flags(PLAYABLE_ORDER),
    winners: r.flags(PLAYABLE_ORDER),
    badges: r.order(BADGE_IDS),
    fresh: r.order(BADGE_IDS),
  };
  out.card =
    head & 2
      ? { first: r.num(), second: r.num(), title: r.order(BADGE_IDS)[0] ?? null, picture: r.order(CARD_PICTURES)[0] }
      : null;
  return out;
}
