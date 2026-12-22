import { describe, expect, it } from 'vitest';
import { DODGE_REFILL_SECONDS, dodgePipFills, formatCooldown, progressRatio } from './format.ts';
import { keysFor, abilityKeyLabels } from './keys.ts';
import { LESSON_ORDER, REACTIONS, lessonContent } from './lessons.ts';
import { guideMarkup } from './guide.ts';
import { ELEMENTS, HEROES, HERO_ORDER, elementInfo } from './data.ts';

describe('formatCooldown', () => {
  it('returns empty when ready and whole seconds at or above 1 s', () => {
    expect(formatCooldown(0)).toBe('');
    expect(formatCooldown(-1)).toBe('');
    expect(formatCooldown(0.001)).toBe('');
    expect(formatCooldown(1)).toBe('1');
    expect(formatCooldown(1.2)).toBe('2');
    expect(formatCooldown(7.8)).toBe('8');
    expect(formatCooldown(24)).toBe('24');
    expect(formatCooldown(Number.NaN)).toBe('');
  });

  it('shows one decimal under 1 s', () => {
    expect(formatCooldown(0.04)).toBe('0.1');
    expect(formatCooldown(0.12)).toBe('0.1');
    expect(formatCooldown(0.4)).toBe('0.4');
    expect(formatCooldown(0.99)).toBe('0.9');
  });
});

describe('dodgePipFills', () => {
  it('fills both pips when full and none when empty', () => {
    expect(dodgePipFills(2, 0)).toEqual([1, 1]);
    expect(dodgePipFills(1, 0)).toEqual([1, 0]);
    expect(dodgePipFills(0, DODGE_REFILL_SECONDS)).toEqual([0, 0]);
  });

  it('shows the refilling pip on the next charge', () => {
    const half = dodgePipFills(1, DODGE_REFILL_SECONDS / 2);
    expect(half[0]).toBe(1);
    expect(half[1]).toBeCloseTo(0.5, 5);
    const none = dodgePipFills(0, DODGE_REFILL_SECONDS * 0.25);
    expect(none[0]).toBeCloseTo(0.75, 5);
    expect(none[1]).toBe(0);
  });

  it('handles fractional legacy charges and clamps', () => {
    expect(dodgePipFills(1.5, 0)).toEqual([1, 0.5]);
    expect(dodgePipFills(5, 0)).toEqual([1, 1]);
    expect(dodgePipFills(-1, 0)).toEqual([0, 0]);
  });
});

describe('progressRatio', () => {
  it('clamps progress to 0..1', () => {
    expect(progressRatio(2, 4)).toBe(0.5);
    expect(progressRatio(9, 4)).toBe(1);
    expect(progressRatio(-1, 4)).toBe(0);
    expect(progressRatio(1, 0)).toBe(0);
  });
});

describe('key layouts', () => {
  it('shows keyboard-only labels for auto aim', () => {
    const k = keysFor('auto');
    expect(k.attack).toEqual(['J']);
    expect(k.abilities).toEqual(['K', 'L']);
    expect(k.swapNext).toEqual(['I', 'Tab']);
    expect(k.dodge).toEqual(['Space']);
    expect(k.tame).toEqual(['F']);
    expect(k.pause).toEqual(['Esc']);
  });

  it('shows mouse labels for mouse aim while keeping shared keys', () => {
    const k = keysFor('mouse');
    expect(k.attack).toEqual(['Left Click', 'J']);
    expect(k.abilities).toEqual(['Q', 'E']);
    expect(k.swapNext).toEqual(['Tab']);
    expect(k.dodge).toEqual(['Space']);
    expect(k.tame).toEqual(['F']);
    expect(abilityKeyLabels('auto')).toEqual(['K', 'L']);
    expect(abilityKeyLabels('mouse')).toEqual(['Q', 'E']);
  });
});

describe('lessons and data', () => {
  it('covers all six tutorial steps with the required teaching copy', () => {
    expect(LESSON_ORDER).toEqual(['move', 'attack', 'abilities', 'dodge', 'react', 'tame']);
    for (const mode of ['auto', 'mouse'] as const) {
      expect(lessonContent('abilities', mode).body).toContain('Strong moves. The number counts down until you can use it again.');
      expect(lessonContent('dodge', mode).body).toContain('Pink shapes on the ground show where an attack will land.');
      const react = lessonContent('react', mode);
      expect(react.body).toContain('Hits leave an element on the enemy. Swap to a different familiar to set it off.');
      expect(react.body).toContain('gem over the bar');
      expect(react.diagram).toBe(true);
      expect(lessonContent('tame', mode).body).toContain('Weakened familiars waver, with a golden bar. Stay close and hold F.');
      expect(lessonContent('tame', mode).body).toContain('allies that fight for you');
      expect(lessonContent('tame', mode).body).toContain('Clearing an islet also revives');
      expect(lessonContent('tame', mode).body).toContain('Walk near crystals');
      expect(lessonContent('tame', mode).diagram).toBe(false);
    }
    expect(lessonContent('abilities', 'auto').keyGroups.map((g) => g.keys)).toEqual([['K'], ['L']]);
    expect(lessonContent('abilities', 'mouse').keyGroups.map((g) => g.keys)).toEqual([['Q'], ['E']]);
    expect(lessonContent('attack', 'mouse').keyGroups[0].keys).toEqual(['Left Click', 'J']);
  });

  it('mentions allies, revives and walk-near crystals in the Field Guide', () => {
    for (const mode of ['auto', 'mouse'] as const) {
      const guide = guideMarkup(mode).toLowerCase();
      expect(guide).toContain('tamed allies fight for you');
      expect(guide).toContain('taming a creature or clearing an islet brings fallen familiars back');
      expect(guide).toContain('walk near crystals to collect them');
    }
  });

  it('lists the three reactions and true hero ability descriptions', () => {
    expect(REACTIONS.map((r) => r.name)).toEqual(['Steam Burst', 'Prism Arc', 'Solar Flare']);
    for (const id of HERO_ORDER) {
      const h = HEROES[id];
      expect(h.attack.length).toBeGreaterThan(10);
      expect(h.q.desc.length).toBeGreaterThan(20);
      expect(h.e.desc.length).toBeGreaterThan(20);
    }
    for (const el of ['fire', 'water', 'light', 'wind', 'earth'] as const) {
      expect(ELEMENTS[el].color).toMatch(/^#[0-9A-F]{6}$/i);
    }
    expect(elementInfo(null).key).toBe('arcane');
  });
});
