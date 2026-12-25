import type { StoryCard } from '../core/contracts.ts';

export const STORY_CROSSFADE_MS = 160;

/** How long presses are ignored. A guardian speaks right after the last blow, while the player still hammers attack. */
export function storyGuardMs(moment: 'opening' | 'speech' | 'line'): number {
  if (moment === 'speech') return 1100;
  return moment === 'opening' ? 350 : 260;
}

const MODIFIER_KEYS = new Set(['Shift', 'Control', 'Alt', 'Meta', 'OS']);
const MOVE_KEYS = new Set(['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright']);
const FUNCTION_KEY = /^F([1-9]|1[0-2])$/;

export interface StoryKeyInfo {
  key: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  shiftKey?: boolean;
}

/** Modifier keys, function keys and browser shortcuts stay with the browser. Movement keys turn no page. */
export function storyKeyIgnored(info: StoryKeyInfo): boolean {
  if (info.ctrlKey || info.metaKey || info.altKey) return true;
  if (info.shiftKey && info.key === 'Tab') return true;
  if (MODIFIER_KEYS.has(info.key)) return true;
  if (MOVE_KEYS.has(info.key.toLowerCase())) return true;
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

export function storyHintText(mode: 'keyboard' | 'touch', last = false): { next: string; skip: string } {
  const goal = last ? 'to go on' : 'for next';
  if (mode === 'touch') return { next: `Tap ${goal}`, skip: 'Skip' };
  return { next: `Space or click ${goal}`, skip: 'Esc to skip' };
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
