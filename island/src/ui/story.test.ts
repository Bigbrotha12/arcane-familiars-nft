import { describe, expect, it } from 'vitest';
import type { StoryCard } from '../core/contracts.ts';
import {
  STORY_INPUT_GUARD_MS,
  STORY_MIN_LINE_MS,
  STORY_MS_PER_LETTER,
  StoryCursor,
  storyHintText,
  storyKeyIgnored,
  storyLineDuration,
  storyLines,
  storyPortraitSrc,
} from './story-logic.ts';

describe('story timing and advancing', () => {
  it('keeps short lines for the 2.6 s floor and scales longer lines at 70 ms a letter', () => {
    expect(STORY_MS_PER_LETTER).toBe(70);
    expect(storyLineDuration('Hello.')).toBe(STORY_MIN_LINE_MS);
    const line = 'x'.repeat(60);
    expect(storyLineDuration(line)).toBe(Math.max(STORY_MIN_LINE_MS, 60 * STORY_MS_PER_LETTER));
    expect(storyLineDuration(line)).toBeGreaterThan(STORY_MIN_LINE_MS);
  });

  it('leaves modifier keys, function keys and browser shortcuts to the browser', () => {
    for (const key of ['Shift', 'Control', 'Alt', 'Meta', 'F1', 'F5', 'F12']) {
      expect(storyKeyIgnored({ key })).toBe(true);
    }
    expect(storyKeyIgnored({ key: 'r', ctrlKey: true })).toBe(true);
    expect(storyKeyIgnored({ key: 'r', metaKey: true })).toBe(true);
    expect(storyKeyIgnored({ key: 'ArrowLeft', altKey: true })).toBe(true);
    expect(storyKeyIgnored({ key: 'ArrowLeft' })).toBe(false);
    expect(storyKeyIgnored({ key: 'Enter' })).toBe(false);
    expect(storyKeyIgnored({ key: 'Escape' })).toBe(false);
    expect(storyKeyIgnored({ key: 'Tab', shiftKey: true })).toBe(true);
    expect(storyKeyIgnored({ key: 'a' })).toBe(false);
  });

  it('guards the first 350 ms of input', () => {
    expect(STORY_INPUT_GUARD_MS).toBe(350);
  });

  it('walks lines one at a time and finishes on the last', () => {
    const cursor = new StoryCursor(['One.', 'Two.', 'Three.']);
    expect(cursor.current).toBe('One.');
    expect(cursor.done).toBe(false);
    expect(cursor.next()).toBe(true);
    expect(cursor.current).toBe('Two.');
    expect(cursor.next()).toBe(true);
    expect(cursor.current).toBe('Three.');
    expect(cursor.next()).toBe(false);
    expect(cursor.done).toBe(true);
  });

  it('filters empty lines and handles an empty card as already done', () => {
    const card: StoryCard = { speaker: '', portrait: null, lines: ['', 'Line one.', ''] };
    expect(storyLines(card)).toEqual(['Line one.']);
    expect(new StoryCursor([]).done).toBe(true);
  });

  it('resolves portraits the same way for bare names and paths', () => {
    expect(storyPortraitSrc('meadowGuardian', 'Meadow Guardian')).toBe('/ui/meadowGuardian.webp');
    expect(storyPortraitSrc('caveWarden.webp', 'Cave Warden')).toBe('/ui/caveWarden.webp');
    expect(storyPortraitSrc('./ui/caveWarden.webp', 'Cave Warden')).toBe('./ui/caveWarden.webp');
    expect(storyPortraitSrc(null, 'Meadow Guardian')).toBe('/ui/meadowGuardian.webp');
    expect(storyPortraitSrc(null, '')).toBeNull();
  });

  it('follows keyboard and touch hints', () => {
    expect(storyHintText('keyboard').skip).toContain('Esc');
    expect(storyHintText('keyboard').next).toContain('key');
    expect(storyHintText('touch').next).toContain('Tap');
    expect(storyHintText('touch').skip).toBe('Skip');
  });
});
