import type { StageCard, StageId, WildId } from '../core/contracts.ts';
import { guardianBefore, STAGE_SEQUENCE } from './stage-meta.ts';

export const MAP_SLOT_COUNT = STAGE_SEQUENCE.length;

export interface MapSlot {
  index: number;
  kind: 'stage' | 'silhouette';
  id: StageId | null;
  card: StageCard | null;
  name: string;
  unlocked: boolean;
  canChoose: boolean;
  current: boolean;
  bestSeconds: number | null;
  wilds: readonly WildId[];
  found: readonly WildId[];
  lockText: string | null;
}

export function mapSlotCount(cards: readonly StageCard[]): number {
  return Math.max(MAP_SLOT_COUNT, cards.length);
}

export function buildMapSlots(cards: readonly StageCard[], current: StageId): MapSlot[] {
  const total = mapSlotCount(cards);
  const slots: MapSlot[] = [];
  for (let i = 0; i < total; i++) {
    const card = cards[i] ?? null;
    if (!card) {
      const prev = i > 0 ? (cards[i - 1] ?? null) : null;
      const named = !!prev && prev.bestSeconds != null && i < STAGE_SEQUENCE.length;
      slots.push({
        index: i,
        kind: 'silhouette',
        id: null,
        card: null,
        name: named ? STAGE_SEQUENCE[i]!.name : '',
        unlocked: false,
        canChoose: false,
        current: false,
        bestSeconds: null,
        wilds: [],
        found: [],
        lockText: named ? 'Still asleep. More soon.' : 'Not yet awake',
      });
      continue;
    }
    const unlocked = card.unlocked === true;
    const wilds = Array.isArray(card.wilds) ? card.wilds : [];
    const found = Array.isArray(card.found) ? card.found : [];
    slots.push({
      index: i,
      kind: 'stage',
      id: card.id,
      card,
      name: card.name,
      unlocked,
      canChoose: unlocked,
      current: card.id === current,
      bestSeconds: card.bestSeconds,
      wilds,
      found,
      lockText: unlocked ? null : (card.lockText ?? `Free the ${guardianBefore(i)} first`),
    });
  }
  return slots;
}

/** The second journey: the same six places, those that are not built yet still asleep. */
export function buildSecondSlots(cards: readonly StageCard[], current: StageId): MapSlot[] {
  return STAGE_SEQUENCE.map(({ id, name }, index) => {
    const card = cards.find((c) => c.id === id);
    if (card) return { ...buildMapSlots([card], current)[0]!, index };
    return {
      index,
      kind: 'silhouette',
      id: null,
      card: null,
      name,
      unlocked: false,
      canChoose: false,
      current: false,
      bestSeconds: null,
      wilds: [],
      found: [],
      lockText: 'Still asleep. More soon.',
    };
  });
}

/** Last slot the player has travelled to: the current stage or the furthest unlocked one. */
export function mapTravelStop(slots: readonly MapSlot[]): number {
  let stop = -1;
  for (const slot of slots) {
    if (slot.kind !== 'stage') continue;
    if (slot.current || slot.unlocked) stop = Math.max(stop, slot.index);
  }
  return stop;
}

export function initialMapFocus(slots: readonly MapSlot[], current: StageId): number {
  const named = slots.findIndex((s) => s.kind === 'stage' && s.id === current);
  if (named >= 0) return named;
  const ready = slots.findIndex((s) => s.canChoose);
  return ready >= 0 ? ready : 0;
}

export function moveMapFocus(index: number, dir: 'prev' | 'next', count: number): number {
  if (count <= 0) return -1;
  const safe = index < 0 ? 0 : index % count;
  if (dir === 'next') return (safe + 1) % count;
  return (safe - 1 + count) % count;
}

export function mapWildList(card: StageCard | null): { wilds: readonly WildId[]; found: readonly WildId[] } {
  if (!card) return { wilds: [], found: [] };
  return {
    wilds: Array.isArray(card.wilds) ? card.wilds : [],
    found: Array.isArray(card.found) ? card.found : [],
  };
}
