import { describe, expect, it } from 'vitest';
import type { ComboEntry } from '../core/contracts.ts';
import { CANONICAL_COMBOS, COMBO_TOTAL, buildComboBook, comboCountLabel } from './combo-logic.ts';
import { curioButtonLabel, curioPromptSentence } from './curio-logic.ts';

function entry(id: string, found: boolean): ComboEntry {
  return {
    id,
    name: `Name ${id}`,
    elements: ['fire', 'water'],
    description: `Desc ${id}`,
    found,
  };
}

describe('combo book counts', () => {
  it('has ten slots with all ten element pairs', () => {
    const pairs = new Set(CANONICAL_COMBOS.map((c) => [...c.elements].sort().join('+')));
    expect(CANONICAL_COMBOS).toHaveLength(COMBO_TOTAL);
    expect(pairs.size).toBe(10);
  });

  it('counts found entries and fills missing slots to ten', () => {
    const book = buildComboBook([entry('a', true), entry('b', false), entry('c', true)]);
    expect(book.slots).toHaveLength(10);
    expect(book.found).toBe(2);
    expect(book.total).toBe(10);
    expect(book.slots[0].found).toBe(true);
    expect(book.slots[1].found).toBe(false);
    expect(book.slots[2].found).toBe(true);
    expect(comboCountLabel(book.found)).toBe('2 of 10 found');
  });

  it('keeps the supplied order and caps at ten', () => {
    const many = Array.from({ length: 12 }, (_, i) => entry(`x${i}`, i < 5));
    const book = buildComboBook(many);
    expect(book.slots).toHaveLength(10);
    expect(book.found).toBe(5);
    expect(book.slots[9].id).toBe('x9');
    expect(comboCountLabel(0)).toBe('0 of 10 found');
    expect(comboCountLabel(12)).toBe('10 of 10 found');
  });
});

describe('curio prompt wording', () => {
  const text = 'Hold the tame button: a small familiar joins you for this run.';
  it('names F for keyboard and mouse modes', () => {
    expect(curioPromptSentence(text, 'auto')).toContain('Hold F:');
    expect(curioPromptSentence(text, 'mouse')).toContain('Hold F:');
    expect(curioButtonLabel('auto')).toBe('F');
  });
  it('names the button in touch mode', () => {
    expect(curioPromptSentence(text, 'touch')).toBe('Hold the button: a small familiar joins you for this run.');
    expect(curioButtonLabel('touch')).toBe('the button');
  });
  it('adds the right button when the sentence does not mention one', () => {
    expect(curioPromptSentence('The nest hums softly.', 'auto')).toContain('Hold F');
    expect(curioPromptSentence('The nest hums softly.', 'touch')).toContain('Hold the button');
  });
});
