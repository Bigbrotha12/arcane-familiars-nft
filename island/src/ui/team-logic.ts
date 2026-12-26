import type { PlayableId, WildId } from '../core/contracts.ts';
import { PLAYABLES, STARTER_ORDER, WILD_ORDER } from './data.ts';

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

export type FocusDir = 'left' | 'right' | 'up' | 'down';

/** Moves over the card grid of `cols` columns, with Back above it and Start to its right. Returns the same key at an edge. */
export function nextFocus(
  current: string,
  dir: FocusDir,
  grid: readonly string[],
  back: string,
  start: string,
  startEnabled: boolean,
  cols = 3
): string {
  if (current === back) {
    if (dir === 'down' || dir === 'right') return grid[0]!;
    return current;
  }
  if (current === start) {
    if (dir === 'left') return grid[grid.length - 1]!;
    if (dir === 'up') return grid[cols - 1]!;
    return current;
  }
  const i = grid.indexOf(current);
  if (i < 0) return grid[0]!;
  const col = i % cols;
  const toStart = startEnabled ? start : current;
  if (dir === 'left') return col > 0 ? grid[i - 1]! : current;
  if (dir === 'right') return col < cols - 1 && i + 1 < grid.length ? grid[i + 1]! : toStart;
  if (dir === 'up') return i >= cols ? grid[i - cols]! : back;
  return i + cols < grid.length ? grid[i + cols]! : toStart;
}
