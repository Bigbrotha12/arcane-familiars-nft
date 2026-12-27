import { describe, expect, it } from 'vitest';
import type { StageCard, StageId } from '../core/contracts.ts';
import {
  MAP_SLOT_COUNT,
  buildMapSlots,
  buildSecondSlots,
  initialMapFocus,
  mapTravelStop,
  moveMapFocus,
} from './map-logic.ts';
import { pauseSubtitle } from './stage-meta.ts';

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
  it('shows six slots and leaves unbuilt stages as unnamed silhouettes', () => {
    const slots = buildMapSlots([meadow, caves], 'meadow');
    expect(slots).toHaveLength(6);
    expect(MAP_SLOT_COUNT).toBe(6);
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

  it('names Ember Hollow once the caves have a best time', () => {
    const cleared = buildMapSlots([meadow, { ...caves, bestSeconds: 612 }], 'caves');
    expect(cleared[2].kind).toBe('silhouette');
    expect(cleared[2].name).toBe('Ember Hollow');
    expect(cleared[2].lockText).toBe('Still asleep. More soon.');
    expect(cleared[2].canChoose).toBe(false);
    const uncleared = buildMapSlots([meadow, caves], 'caves');
    expect(uncleared[2].name).toBe('');
    expect(uncleared[2].lockText).toBe('Not yet awake');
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

  it('moves along the six-stage path in both directions and wraps', () => {
    const slots = buildMapSlots([meadow, caves], 'meadow');
    let focus = initialMapFocus(slots, 'meadow');
    focus = moveMapFocus(focus, 'next', slots.length);
    expect(focus).toBe(1);
    focus = moveMapFocus(focus, 'next', slots.length);
    expect(focus).toBe(2);
    focus = moveMapFocus(focus, 'prev', slots.length);
    expect(focus).toBe(1);
    expect(moveMapFocus(0, 'prev', 6)).toBe(5);
    expect(moveMapFocus(5, 'next', 6)).toBe(0);
    expect(moveMapFocus(0, 'next', 0)).toBe(-1);
  });

  it('glows the trail up to the current or furthest unlocked stage', () => {
    const both = buildMapSlots([meadow, caves], 'meadow');
    expect(mapTravelStop(both)).toBe(1);
    expect(mapTravelStop(buildMapSlots([meadow, caves], 'caves'))).toBe(1);
    expect(mapTravelStop(buildMapSlots([meadow, { ...caves, unlocked: false }], 'meadow'))).toBe(0);
    expect(mapTravelStop(buildMapSlots([], 'meadow'))).toBe(-1);
  });

  it('names the stage in the pause subtitle', () => {
    expect(pauseSubtitle()).toBe('Take a breath. The meadow will wait.');
    expect(pauseSubtitle('meadow')).toBe('Take a breath. The meadow will wait.');
    expect(pauseSubtitle('caves')).toBe('Take a breath. The caves will wait.');
  });

  it('only allows choosing unlocked built stages', () => {
    const slots = buildMapSlots([meadow, { ...caves, unlocked: false }], 'meadow' as StageId);
    expect(slots.map((s) => s.canChoose)).toEqual([true, false, false, false, false, false]);
    expect(slots.map((s) => s.id)).toEqual(['meadow', 'caves', null, null, null, null]);
  });
});

describe('the second side of the map', () => {
  it('keeps every place at its spot and shows those not built yet asleep', () => {
    const slots = buildSecondSlots([{ ...caves, name: 'Lights Out' }], 'caves');
    expect(slots.map((s) => s.index)).toEqual([0, 1, 2, 3, 4, 5]);
    expect(slots[1]).toMatchObject({ kind: 'stage', name: 'Lights Out', canChoose: true });
    expect(slots.filter((s) => s.canChoose)).toHaveLength(1);
    expect(slots[0]!.lockText).toBe('Still asleep. More soon.');
  });

  it('says what a locked place needs', () => {
    const slots = buildSecondSlots([{ ...meadow, unlocked: false, lockText: 'Needs 3' }], 'meadow');
    expect(slots[0]).toMatchObject({ canChoose: false, lockText: 'Needs 3' });
  });
});
