import type { PlayableId, StageId, WildId } from '../core/contracts.ts';
import { PLAYABLES, STAGE_WILD_ORDERS, STARTER_ORDER, WILD_ORDER } from './data.ts';

export type TeamSlot = PlayableId | null;
export type TeamSlots = [TeamSlot, TeamSlot, TeamSlot];

export interface TeamSelection {
  slots: TeamSlots;
  /** Slot indices in the order they were filled; index 0 is the oldest. */
  history: number[];
}

export function isStarter(id: PlayableId): boolean {
  return (STARTER_ORDER as PlayableId[]).includes(id);
}

export function isUnlocked(id: PlayableId, unlocked: WildId[]): boolean {
  if (isStarter(id)) return true;
  return (WILD_ORDER as PlayableId[]).includes(id) && unlocked.includes(id as WildId);
}

export function makeSelection(team: PlayableId[], unlocked: WildId[]): TeamSelection {
  const slots: TeamSlots = [null, null, null];
  const history: number[] = [];
  let next = 0;
  for (const id of team) {
    if (!PLAYABLES[id] || !isUnlocked(id, unlocked) || slots.includes(id) || next >= 3) continue;
    slots[next] = id;
    history.push(next);
    next++;
  }
  return { slots, history };
}

export function teamIds(sel: TeamSelection): PlayableId[] {
  return sel.slots.filter((id): id is PlayableId => id !== null);
}

export function canStart(sel: TeamSelection): boolean {
  return sel.slots.every((id) => id !== null);
}

export function toggleFamiliar(sel: TeamSelection, id: PlayableId, unlocked: WildId[]): TeamSelection {
  if (!PLAYABLES[id] || !isUnlocked(id, unlocked)) return sel;
  const slots = [...sel.slots] as TeamSlots;
  let history = [...sel.history];
  const existing = slots.indexOf(id);
  if (existing >= 0) {
    slots[existing] = null;
    history = history.filter((i) => i !== existing);
    return { slots, history };
  }
  const empty = slots.indexOf(null);
  if (empty >= 0) {
    slots[empty] = id;
    history = history.filter((i) => i !== empty);
    history.push(empty);
    return { slots, history };
  }
  const oldest = history.length > 0 ? history.shift()! : 0;
  slots[oldest] = id;
  history = history.filter((i) => i !== oldest);
  history.push(oldest);
  return { slots, history };
}

export function assignSlot(sel: TeamSelection, id: PlayableId, slotIndex: number, unlocked: WildId[]): TeamSelection {
  if (slotIndex < 0 || slotIndex >= 3 || !PLAYABLES[id] || !isUnlocked(id, unlocked)) return sel;
  const slots = [...sel.slots] as TeamSlots;
  let history = [...sel.history];
  if (slots[slotIndex] === id) {
    history = history.filter((i) => i !== slotIndex);
    history.push(slotIndex);
    return { slots, history };
  }
  const oldSlot = slots.indexOf(id);
  if (oldSlot >= 0) slots[oldSlot] = null;
  slots[slotIndex] = id;
  history = history.filter((i) => i !== slotIndex && i !== oldSlot);
  history.push(slotIndex);
  return { slots, history };
}

export function slotOf(sel: TeamSelection, id: PlayableId): number {
  return sel.slots.indexOf(id);
}

/** The slot the next pick lands in: the first empty one, otherwise the one that was filled longest ago. */
export function nextSlot(sel: TeamSelection): number {
  const empty = sel.slots.indexOf(null);
  return empty >= 0 ? empty : (sel.history[0] ?? 0);
}

/** The stage a wild familiar lives in; null for the starters. */
export function homeStage(id: PlayableId): StageId | null {
  for (const stage of Object.keys(STAGE_WILD_ORDERS) as StageId[]) {
    if ((STAGE_WILD_ORDERS[stage] as readonly PlayableId[]).includes(id)) return stage;
  }
  return null;
}

export interface TeamGroup {
  /** Null for the starters. */
  stage: StageId | null;
  ids: PlayableId[];
}

/** Splits a list into runs that share a home, keeping its order. */
export function teamGroups(ids: readonly PlayableId[]): TeamGroup[] {
  const groups: TeamGroup[] = [];
  for (const id of ids) {
    const stage = homeStage(id);
    const last = groups.at(-1);
    if (last && last.stage === stage) last.ids.push(id);
    else groups.push({ stage, ids: [id] });
  }
  return groups;
}

export type FocusDir = 'left' | 'right' | 'up' | 'down';

/**
 * Moves over the card rows as they lie on screen, with Back above them and Start below and to their right.
 * `panel` holds the rows of the detail panel, between the cards and Start.
 * Going back from Start or the panel lands on `home`. Returns the same key at an edge.
 */
export function nextFocus(
  current: string,
  dir: FocusDir,
  rows: readonly (readonly string[])[],
  back: string,
  start: string,
  startEnabled: boolean,
  home: string,
  panel: readonly (readonly string[])[] = []
): string {
  if (current === back) return dir === 'down' || dir === 'right' ? rows[0]![0]! : current;
  if (current === start) {
    if (dir === 'up') return panel.at(-1)?.at(-1) ?? home;
    return dir === 'left' ? home : current;
  }
  const p = panel.findIndex((row) => row.includes(current));
  if (p >= 0) {
    const row = panel[p]!;
    const c = row.indexOf(current);
    if (dir === 'left') return row[c - 1] ?? home;
    if (dir === 'right') return row[c + 1] ?? current;
    const next = panel[dir === 'up' ? p - 1 : p + 1];
    if (!next) return dir === 'down' && startEnabled ? start : current;
    return next[Math.min(next.length - 1, row.length === 1 ? next.length - 1 : c)]!;
  }
  const r = rows.findIndex((row) => row.includes(current));
  if (r < 0) return rows[0]![0]!;
  const row = rows[r]!;
  const c = row.indexOf(current);
  const toStart = startEnabled ? start : current;
  if (dir === 'left') return row[c - 1] ?? current;
  if (dir === 'right') return row[c + 1] ?? (startEnabled ? start : (panel[0]?.[0] ?? current));
  const next = rows[dir === 'up' ? r - 1 : r + 1];
  if (!next) return dir === 'up' ? back : toStart;
  return next[Math.min(c, next.length - 1)]!;
}
