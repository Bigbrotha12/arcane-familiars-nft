import { describe, expect, it } from 'vitest';
import type { PlayableId } from '../core/contracts.ts';
import { PLAYABLE_ORDER, STAGE_WILD_ORDERS, visiblePlayableOrder } from './data.ts';
import {
  assignSlot,
  canStart,
  isUnlocked,
  makeSelection,
  slotOf,
  teamIds,
  toggleFamiliar,
  nextFocus,
  nextSlot,
  homeStage,
  teamGroups,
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

describe('what the detail panel announces', () => {
  it('names the slot the next pick really fills', () => {
    const picks: PlayableId[] = [
      'fernhop',
      'zephyrPip',
      'cometPup',
      'fernhop',
      'rippleDrake',
      'cinderKit',
      'zephyrPip',
    ];
    let s = makeSelection(['cinderKit'], U);
    for (const id of picks) {
      const announced = nextSlot(s);
      const adds = slotOf(s, id) < 0;
      s = toggleFamiliar(s, id, U);
      if (adds) expect(slotOf(s, id)).toBe(announced);
    }
  });
});

describe('team screen groups', () => {
  it('starts with the starters, then one group per stage, and loses nobody', () => {
    const groups = teamGroups(PLAYABLE_ORDER);
    expect(groups[0]).toEqual({ stage: null, ids: ['cinderKit', 'cometPup', 'rippleDrake'] });
    expect(groups.slice(1).map((g) => g.stage)).toEqual(
      Object.entries(STAGE_WILD_ORDERS)
        .filter(([, ids]) => ids.length > 0)
        .map(([stage]) => stage)
    );
    expect(groups.flatMap((g) => g.ids)).toEqual(PLAYABLE_ORDER);
  });
  it('groups only what is visible and knows where a familiar lives', () => {
    expect(teamGroups(visiblePlayableOrder(['geodig'])).map((g) => g.stage)).toEqual([null, 'meadow', 'caves']);
    expect([homeStage('cinderKit'), homeStage('geodig')]).toEqual([null, 'caves']);
  });
});

describe('team screen focus grid', () => {
  const rows = [
    ['a', 'b', 'c'],
    ['d', 'e', 'f'],
    ['g', 'h'],
  ];
  const go = (from: string, dir: 'left' | 'right' | 'up' | 'down', canStart = true) =>
    nextFocus(from, dir, rows, 'back', 'start', canStart, 'e');
  it('moves by row and column, and stays inside a shorter row', () => {
    expect([go('a', 'down'), go('e', 'up'), go('b', 'right'), go('f', 'left'), go('a', 'left')]).toEqual([
      'd',
      'b',
      'c',
      'e',
      'a',
    ]);
    expect(go('f', 'down')).toBe('h');
  });
  it('reaches the bond panel from the cards or Start, and leaves it on both sides', () => {
    const panel = [['bond'], ['attack:-', 'attack:+'], ['arcane:-', 'arcane:+']];
    const move = (from: string, dir: 'left' | 'right' | 'up' | 'down', canStart = true) =>
      nextFocus(from, dir, rows, 'back', 'start', canStart, 'e', panel);
    expect([move('start', 'up'), move('c', 'right', false), move('c', 'right')]).toEqual(['arcane:+', 'bond', 'start']);
    expect([move('bond', 'down'), move('attack:-', 'down'), move('attack:+', 'up')]).toEqual([
      'attack:+',
      'arcane:-',
      'bond',
    ]);
    expect([move('attack:-', 'right'), move('attack:+', 'left'), move('attack:-', 'left')]).toEqual([
      'attack:+',
      'attack:-',
      'e',
    ]);
    expect([move('arcane:+', 'down'), move('arcane:+', 'down', false), move('bond', 'left')]).toEqual([
      'start',
      'arcane:+',
      'e',
    ]);
  });
  it('reaches Start and Back from the edges, and Start only when it is enabled', () => {
    expect([go('c', 'right'), go('h', 'right'), go('g', 'down'), go('b', 'up')]).toEqual([
      'start',
      'start',
      'start',
      'back',
    ]);
    expect([go('c', 'right', false), go('g', 'down', false)]).toEqual(['c', 'g']);
  });
  it('comes back from Start to the card whose details are shown', () => {
    expect([go('start', 'left'), go('start', 'up'), go('start', 'down'), go('back', 'down')]).toEqual([
      'e',
      'e',
      'start',
      'a',
    ]);
  });
});
