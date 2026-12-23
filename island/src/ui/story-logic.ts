import type { StoryCard } from '../core/contracts.ts';

export const STORY_INPUT_GUARD_MS = 350;
export const STORY_MIN_LINE_MS = 2600;
export const STORY_MS_PER_LETTER = 70;
export const STORY_CROSSFADE_MS = 160;

export function storyLineDuration(line: string): number {
  return Math.max(STORY_MIN_LINE_MS, line.length * STORY_MS_PER_LETTER);
}

const MODIFIER_KEYS = new Set(['Shift', 'Control', 'Alt', 'Meta', 'OS']);
const FUNCTION_KEY = /^F([1-9]|1[0-2])$/;

export interface StoryKeyInfo {
  key: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  shiftKey?: boolean;
}

/** Modifier keys, function keys and browser shortcuts stay with the browser. */
export function storyKeyIgnored(info: StoryKeyInfo): boolean {
  if (info.ctrlKey || info.metaKey || info.altKey) return true;
  if (info.shiftKey && info.key === 'Tab') return true;
  if (MODIFIER_KEYS.has(info.key)) return true;
  return FUNCTION_KEY.test(info.key);
}

export function storyLines(card: StoryCard): string[] {
  return (card.lines ?? []).filter((line) => typeof line === 'string' && line.length > 0);
}

export function storyPortraitSrc(portrait: string | null, speaker: string): string | null {
  const raw = (portrait ?? '').trim();
  if (raw.length > 0) {
    if (/^(https?:|data:|\/)/i.test(raw)) return raw;
    if (raw.startsWith('./') || raw.includes('/')) return raw;
    const name = raw.replace(/\.webp$/i, '');
    return `/ui/${name}.webp`;
  }
  const fallback = speaker.trim();
  if (fallback.length === 0) return null;
  const slug = fallback
    .replace(/[^A-Za-z0-9]+(.)?/g, (_m, c: string | undefined) => (c ? c.toUpperCase() : ''))
    .replace(/^./, (c) => c.toLowerCase());
  return slug.length > 0 ? `/ui/${slug}.webp` : null;
}

export function storyHintText(mode: 'keyboard' | 'touch'): { next: string; skip: string } {
  if (mode === 'touch') return { next: 'Tap for next', skip: 'Skip' };
  return { next: 'Any key for next', skip: 'Esc to skip' };
}

/** Tracks which line is showing and advances without knowing about timers or DOM. */
export class StoryCursor {
  readonly lines: readonly string[];
  index = 0;

  constructor(lines: readonly string[]) {
    this.lines = lines;
  }

  get current(): string {
    return this.lines[this.index] ?? '';
  }

  get done(): boolean {
    return this.index >= this.lines.length;
  }

  /** Moves to the next line. Returns false when there is no line left. */
  next(): boolean {
    if (this.done) return false;
    this.index++;
    return !this.done;
  }
}
