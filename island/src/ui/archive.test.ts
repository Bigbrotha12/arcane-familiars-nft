import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Element } from '../core/contracts.ts';
import { BOON_ICONS, boonIconName } from './boonMeta.ts';
import { CREDITS, CREDITS_LINE, CREDIT_FONTS } from './credits.ts';
import { ENDING_PICTURES, ENDING_TIMING, EndingClock } from './ending-logic.ts';
import { GLYPH_STROKES, SPELL_NAMES, glyphMarkup } from './glyphs.ts';
import { icon, isIconName } from './icons.ts';
import { pageChange } from './page.ts';
import { pauseSubtitle, stageDisplayName, stageSummaryCopy } from './stage-meta.ts';

const ELEMENTS: Element[] = ['fire', 'water', 'wind', 'light', 'earth'];

describe('Sunken Archive interface data', () => {
  it('draws every element with strokes of its own, in the same order each time', () => {
    const drawn = ELEMENTS.map((el) => GLYPH_STROKES[el].join('|'));
    expect(new Set(drawn).size).toBe(5);
    expect(new Set(ELEMENTS.map((el) => SPELL_NAMES[el])).size).toBe(5);
    for (const el of ELEMENTS) {
      expect(glyphMarkup(el)).toContain(`data-el="${el}"`);
      expect(glyphMarkup(el)).not.toContain('is-pen');
      expect(glyphMarkup(el, true)).toContain('is-pen');
    }
  });

  it('gives each archive power-up its own icon', () => {
    const ids = ['boldInk', 'footnote', 'rhyme', 'authorsHand'];
    for (const id of ids) {
      expect(isIconName(boonIconName(id))).toBe(true);
      expect(icon(boonIconName(id))).not.toBe(icon('sparkle'));
    }
    expect(new Set(ids.map((id) => BOON_ICONS[id])).size).toBe(4);
  });

  it('has its own stage name, pause line and summary', () => {
    expect(stageDisplayName('archive')).toBe('Sunken Archive');
    expect(pauseSubtitle('archive')).not.toBe(pauseSubtitle('meadow'));
    expect(stageSummaryCopy('archive').storyWon).not.toBe(stageSummaryCopy('forest').storyWon);
  });
});

describe('the page of words', () => {
  it('tells writing, a spell and wiped words apart', () => {
    expect(pageChange(['fire'], ['fire'], 0)).toEqual({ kind: 'none' });
    expect(pageChange([], ['fire'], 1)).toEqual({ kind: 'write', from: 0 });
    expect(pageChange(['fire'], ['fire', 'water'], 1)).toEqual({ kind: 'write', from: 1 });
    expect(pageChange(['fire', 'water', 'wind'], [], 1)).toEqual({ kind: 'spell', word: 'wind' });
    expect(pageChange(['fire', 'water', 'wind'], ['earth'], 2)).toEqual({ kind: 'spell', word: 'wind' });
    expect(pageChange(['fire', 'water'], ['fire'], 1)).toEqual({ kind: 'wipe', from: 1 });
    expect(pageChange(['fire', 'water'], [], 1)).toEqual({ kind: 'wipe', from: 0 });
  });

  it('keeps still when a word waits behind a full page', () => {
    const full: Element[] = ['fire', 'water', 'wind'];
    expect(pageChange(full, full, 1)).toEqual({ kind: 'none' });
  });
});

describe('the ending', () => {
  it('has one picture and one line for each stage, in journey order', () => {
    expect(ENDING_PICTURES.map((p) => p.stage)).toEqual(['meadow', 'caves', 'ember', 'frost', 'forest', 'archive']);
    expect(new Set(ENDING_PICTURES.map((p) => p.line)).size).toBe(6);
    for (const p of ENDING_PICTURES) expect(existsSync(`public/${p.src.slice(2)}`), p.src).toBe(true);
  });

  it('runs by itself for seven seconds a picture and stops at the last card', () => {
    const clock = new EndingClock(6);
    let seconds = 0;
    while (!clock.atEnd && seconds < 100) {
      clock.update(1 / 60);
      seconds += 1 / 60;
    }
    expect(seconds).toBeCloseTo(6 * ENDING_TIMING.picture, 0);
    expect(clock.canLeave).toBe(false);
    clock.update(ENDING_TIMING.endGuard);
    expect(clock.canLeave).toBe(true);
    clock.update(60);
    expect(clock.index).toBe(6);
  });

  it('turns one picture per press and goes to the last card when held', () => {
    const clock = new EndingClock(6);
    clock.press();
    clock.release();
    expect(clock.index).toBe(0);
    clock.update(0.5);
    clock.press();
    clock.press();
    clock.release();
    expect(clock.index).toBe(1);
    clock.update(0.5);
    clock.press();
    clock.update(ENDING_TIMING.hold / 2);
    expect(clock.index).toBe(2);
    expect(clock.hold01).toBeCloseTo(0.5);
    clock.update(ENDING_TIMING.hold / 2 + 0.01);
    expect(clock.atEnd).toBe(true);
  });

  it('cannot be skipped by a resting thumb the first time', () => {
    const clock = new EndingClock(6, false);
    clock.update(0.5);
    clock.press();
    clock.update(3);
    expect(clock.index).toBe(1);
    expect(clock.hold01).toBe(0);
  });

  it('names the fonts and the engine once, for the title and the last card', () => {
    const all = CREDITS.map((c) => c.text).join(' ');
    for (const font of CREDIT_FONTS) {
      expect(CREDITS_LINE).toContain(font);
      expect(all).toContain(font);
    }
    expect(all).toContain('three.js');
    expect(readFileSync('public/CREDITS.txt', 'utf8')).toContain('FluidR3');
  });
});
