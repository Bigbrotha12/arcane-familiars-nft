import { describe, expect, it } from 'vitest';
import { clamp, formatTime, parseHintTokens } from './format.ts';
import { ELEMENTS, HEROES, HERO_ORDER, WILDS, WILD_ORDER, elementInfo } from './data.ts';

describe('parseHintTokens', () => {
  it('parses key tokens and surrounding text', () => {
    expect(parseHintTokens('Hold [F] to tame')).toEqual([
      { kind: 'text', text: 'Hold ' },
      { kind: 'key', label: 'F' },
      { kind: 'text', text: ' to tame' },
    ]);
  });

  it('handles adjacent keys and bracket-free text', () => {
    expect(parseHintTokens('[W][A][S][D] move')).toEqual([
      { kind: 'key', label: 'W' },
      { kind: 'key', label: 'A' },
      { kind: 'key', label: 'S' },
      { kind: 'key', label: 'D' },
      { kind: 'text', text: ' move' },
    ]);
    expect(parseHintTokens('Just text')).toEqual([{ kind: 'text', text: 'Just text' }]);
    expect(parseHintTokens('')).toEqual([]);
  });

  it('trims key labels', () => {
    expect(parseHintTokens('press [ Space ]')).toEqual([
      { kind: 'text', text: 'press ' },
      { kind: 'key', label: 'Space' },
    ]);
  });
});

describe('formatTime', () => {
  it('formats seconds as mm:ss', () => {
    expect(formatTime(0)).toBe('00:00');
    expect(formatTime(521)).toBe('08:41');
    expect(formatTime(600)).toBe('10:00');
    expect(formatTime(59.9)).toBe('00:59');
    expect(formatTime(-4)).toBe('00:00');
    expect(formatTime(Number.NaN)).toBe('00:00');
  });
});

describe('clamp', () => {
  it('bounds values', () => {
    expect(clamp(0.5, 0, 1)).toBe(0.5);
    expect(clamp(-2, 0, 1)).toBe(0);
    expect(clamp(9, 0, 1)).toBe(1);
  });
});

describe('data tables', () => {
  it('covers every element, hero and wild familiar', () => {
    for (const el of ['fire', 'water', 'light', 'wind', 'earth'] as const) {
      expect(ELEMENTS[el].color).toMatch(/^#[0-9A-F]{6}$/i);
    }
    expect(elementInfo(null).key).toBe('arcane');
    expect(HERO_ORDER.map((id) => HEROES[id].id)).toEqual(HERO_ORDER);
    for (const id of HERO_ORDER) {
      const h = HEROES[id];
      expect(h.portrait).toMatch(/\.webp$/);
      expect(h.q.name.length).toBeGreaterThan(2);
      expect(h.e.name.length).toBeGreaterThan(2);
    }
    expect(WILD_ORDER.map((id) => WILDS[id].name)).toEqual([
      'Fernhop',
      'Zephyr Pip',
      'Honeyguard',
      'Driftshell',
      'Geodig',
      'Pingwing',
      'Foxfire',
      'Basaltusk',
      'Kettletoad',
      'Glinthare',
      'Hushowl',
      'Mammoss',
      'Duskpaw',
      'Lunadust',
      'Briarfang',
      'Quillcoil',
      'Glyphstone',
      'Foldwing',
    ]);
  });
});
