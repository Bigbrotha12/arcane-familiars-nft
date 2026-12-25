import { describe, expect, it } from 'vitest';
import type { StoryCard } from '../core/contracts.ts';
import {
  StoryCursor,
  storyGuardMs,
  storyHintText,
  storyKeyIgnored,
  storyLines,
  storyPortraitSrc,
} from './story-logic.ts';

describe('story timing and advancing', () => {
  it('leaves modifier keys, function keys and browser shortcuts to the browser', () => {
    for (const key of ['Shift', 'Control', 'Alt', 'Meta', 'F1', 'F5', 'F12']) {
      expect(storyKeyIgnored({ key })).toBe(true);
    }
    expect(storyKeyIgnored({ key: 'r', ctrlKey: true })).toBe(true);
    expect(storyKeyIgnored({ key: 'r', metaKey: true })).toBe(true);
    expect(storyKeyIgnored({ key: 'ArrowLeft', altKey: true })).toBe(true);
    expect(storyKeyIgnored({ key: 'ArrowLeft' })).toBe(true);
    expect(storyKeyIgnored({ key: 'Enter' })).toBe(false);
    expect(storyKeyIgnored({ key: 'Escape' })).toBe(false);
    expect(storyKeyIgnored({ key: 'Tab', shiftKey: true })).toBe(true);
    expect(storyKeyIgnored({ key: 'a' })).toBe(true);
    expect(storyKeyIgnored({ key: 'W' })).toBe(true);
    expect(storyKeyIgnored({ key: ' ' })).toBe(false);
    expect(storyKeyIgnored({ key: 'j' })).toBe(false);
  });

  it('ignores presses longest when a guardian speaks right after the fight', () => {
    expect(storyGuardMs('speech')).toBeGreaterThanOrEqual(1000);
    expect(storyGuardMs('opening')).toBeLessThan(storyGuardMs('speech'));
    expect(storyGuardMs('line')).toBeGreaterThan(160);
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
    expect(storyHintText('keyboard').next).toContain('Space');
    expect(storyHintText('touch').next).toContain('Tap');
    expect(storyHintText('touch').skip).toBe('Skip');
  });
});
