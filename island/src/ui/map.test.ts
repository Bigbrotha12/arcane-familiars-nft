import { describe, expect, it } from 'vitest';
import type { StageCard, StageId } from '../core/contracts.ts';
import { MAP_SLOT_COUNT, buildMapSlots, initialMapFocus, moveMapFocus } from './map-logic.ts';

const meadow: StageCard = {
  id: 'meadow',
  name: 'Skybound Meadow',
  unlocked: true,
  bestSeconds: 521,
  found: ['fernhop'],
  wilds: ['fernhop', 'zephyrPip', 'honeyguard'],
};
const caves: StageCard = {
  id: 'caves',
  name: 'Crystal Caves',
  unlocked: true,
  bestSeconds: null,
  found: [],
  wilds: ['driftshell', 'geodig', 'pingwing'],
};

describe('stage map slots', () => {
  it('shows five slots and leaves unbuilt stages as unnamed silhouettes', () => {
    const slots = buildMapSlots([meadow, caves], 'meadow');
    expect(slots).toHaveLength(MAP_SLOT_COUNT);
    expect(slots[0].name).toBe('Skybound Meadow');
    expect(slots[1].name).toBe('Crystal Caves');
    for (const slot of slots.slice(2)) {
      expect(slot.kind).toBe('silhouette');
      expect(slot.id).toBeNull();
      expect(slot.name).toBe('');
      expect(slot.lockText).toBe('Not yet awake');
      expect(slot.canChoose).toBe(false);
    }
  });

  it('explains which guardian to free on a locked stage', () => {
    const locked = { ...caves, unlocked: false };
    const slots = buildMapSlots([meadow, locked], 'caves');
    expect(slots[1].unlocked).toBe(false);
    expect(slots[1].canChoose).toBe(false);
    expect(slots[1].lockText).toContain('Meadow Guardian');
    expect((slots[1].lockText ?? '').toLowerCase()).toContain('free');
  });

  it('focuses the current stage when it exists', () => {
    const slots = buildMapSlots([meadow, caves], 'caves');
    expect(initialMapFocus(slots, 'caves')).toBe(1);
    expect(initialMapFocus(slots, 'meadow')).toBe(0);
    expect(initialMapFocus(buildMapSlots([meadow], 'caves'), 'caves')).toBe(0);
  });

  it('moves along the five-stage path in both directions and wraps', () => {
    const slots = buildMapSlots([meadow, caves], 'meadow');
    let focus = initialMapFocus(slots, 'meadow');
    focus = moveMapFocus(focus, 'next', slots.length);
    expect(focus).toBe(1);
    focus = moveMapFocus(focus, 'next', slots.length);
    expect(focus).toBe(2);
    focus = moveMapFocus(focus, 'prev', slots.length);
    expect(focus).toBe(1);
    expect(moveMapFocus(0, 'prev', 5)).toBe(4);
    expect(moveMapFocus(4, 'next', 5)).toBe(0);
    expect(moveMapFocus(0, 'next', 0)).toBe(-1);
  });

  it('only allows choosing unlocked built stages', () => {
    const slots = buildMapSlots([meadow, { ...caves, unlocked: false }], 'meadow' as StageId);
    expect(slots.map((s) => s.canChoose)).toEqual([true, false, false, false, false]);
    expect(slots.map((s) => s.id)).toEqual(['meadow', 'caves', null, null, null]);
  });
});
