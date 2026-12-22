import { describe, expect, it } from 'vitest';
import type { PlayableId } from '../core/contracts.ts';
import {
  assignSlot,
  canStart,
  isUnlocked,
  makeSelection,
  slotOf,
  teamIds,
  toggleFamiliar,
  nextFocus,
} from './team-logic.ts';

const unlocked = ['fernhop', 'zephyrPip'] as const;
const U = [...unlocked];

describe('team selection rules', () => {
  it('starters are always unlocked; wilds only when tamed', () => {
    expect(isUnlocked('cinderKit', [])).toBe(true);
    expect(isUnlocked('fernhop', [])).toBe(false);
    expect(isUnlocked('fernhop', U)).toBe(true);
    expect(isUnlocked('honeyguard', U)).toBe(false);
  });

  it('validates initial teams by unlocking, uniqueness and size', () => {
    const s = makeSelection(
      ['cinderKit', 'fernhop', 'fernhop', 'honeyguard', 'cometPup', 'rippleDrake'] as PlayableId[],
      U
    );
    expect(s.slots).toEqual(['cinderKit', 'fernhop', 'cometPup']);
    expect(canStart(s)).toBe(true);
    const invalid = makeSelection(['honeyguard', 'bogus' as PlayableId], U);
    expect(invalid.slots).toEqual([null, null, null]);
    expect(canStart(invalid)).toBe(false);
  });

  it('toggling adds to the first empty slot and removes when picked again', () => {
    let s = makeSelection([], U);
    s = toggleFamiliar(s, 'cinderKit', U);
    s = toggleFamiliar(s, 'fernhop', U);
    expect(s.slots).toEqual(['cinderKit', 'fernhop', null]);
    expect(canStart(s)).toBe(false);
    s = toggleFamiliar(s, 'cinderKit', U);
    expect(s.slots).toEqual([null, 'fernhop', null]);
    expect(teamIds(s)).toEqual(['fernhop']);
    s = toggleFamiliar(s, 'cinderKit', U);
    expect(s.slots).toEqual(['cinderKit', 'fernhop', null]);
    expect(canStart(s)).toBe(false);
  });

  it('choosing a fourth replaces the slot filled longest ago', () => {
    let s = makeSelection(['cinderKit', 'cometPup', 'rippleDrake'], U);
    expect(s.history).toEqual([0, 1, 2]);
    s = toggleFamiliar(s, 'fernhop', U);
    expect(s.slots).toEqual(['fernhop', 'cometPup', 'rippleDrake']);
    expect(s.history).toEqual([1, 2, 0]);
    s = toggleFamiliar(s, 'zephyrPip', U);
    expect(s.slots).toEqual(['fernhop', 'zephyrPip', 'rippleDrake']);
    expect(s.history).toEqual([2, 0, 1]);
    // oldest is still order-based after removing and re-adding
    s = toggleFamiliar(s, 'rippleDrake', U);
    expect(s.slots).toEqual(['fernhop', 'zephyrPip', null]);
    s = toggleFamiliar(s, 'cinderKit', U);
    expect(s.slots).toEqual(['fernhop', 'zephyrPip', 'cinderKit']);
    s = toggleFamiliar(s, 'cometPup', U);
    expect(s.slots).toEqual(['cometPup', 'zephyrPip', 'cinderKit']);
  });

  it('never adds locked or duplicate familiars', () => {
    let s = makeSelection(['cinderKit', 'cometPup'], U);
    s = toggleFamiliar(s, 'honeyguard', U);
    expect(s.slots).toEqual(['cinderKit', 'cometPup', null]);
    s = toggleFamiliar(s, 'cinderKit', U);
    expect(s.slots.filter((id) => id === 'cinderKit')).toHaveLength(0);
  });

  it('1/2/3 puts the focused familiar in that slot, moving or replacing cleanly', () => {
    let s = makeSelection(['cinderKit', 'cometPup', 'rippleDrake'], U);
    s = assignSlot(s, 'fernhop', 1, U);
    expect(s.slots).toEqual(['cinderKit', 'fernhop', 'rippleDrake']);
    expect(slotOf(s, 'fernhop')).toBe(1);
    // moving a selected familiar to a different slot clears its old slot
    s = assignSlot(s, 'fernhop', 0, U);
    expect(s.slots).toEqual(['fernhop', null, 'rippleDrake']);
    expect(canStart(s)).toBe(false);
    // assigning a new familiar into an occupied slot replaces it
    s = assignSlot(s, 'zephyrPip', 2, U);
    expect(s.slots).toEqual(['fernhop', null, 'zephyrPip']);
    // locked cannot be assigned
    s = assignSlot(s, 'honeyguard', 1, U);
    expect(s.slots).toEqual(['fernhop', null, 'zephyrPip']);
    // refill and check oldest order: slot0 (fernhop) is oldest? history after moves
    s = assignSlot(s, 'cinderKit', 1, U);
    expect(s.slots).toEqual(['fernhop', 'cinderKit', 'zephyrPip']);
    expect(canStart(s)).toBe(true);
    // 4th replaces longest ago: after moves, history should have slot1 newest, slot2 then slot0 oldest
    s = toggleFamiliar(s, 'cometPup', U);
    expect(s.slots).toEqual(['cometPup', 'cinderKit', 'zephyrPip']);
  });
});

describe('team screen focus grid', () => {
  const grid = ['a', 'b', 'c', 'd', 'e', 'f'];
  const go = (from: string, dir: 'left' | 'right' | 'up' | 'down', canStart = true) =>
    nextFocus(from, dir, grid, 'back', 'start', canStart);
  it('moves by row and column', () => {
    expect([go('a', 'down'), go('e', 'up'), go('b', 'right'), go('f', 'left'), go('a', 'left')]).toEqual([
      'd',
      'b',
      'c',
      'e',
      'a',
    ]);
  });
  it('reaches Start and Back from the edges, and Start only when it is enabled', () => {
    expect([go('c', 'right'), go('f', 'right'), go('d', 'down'), go('b', 'up')]).toEqual([
      'start',
      'start',
      'start',
      'back',
    ]);
    expect([go('c', 'right', false), go('d', 'down', false)]).toEqual(['c', 'd']);
    expect([go('start', 'left'), go('start', 'up'), go('back', 'down')]).toEqual(['f', 'c', 'a']);
  });
});
