import type { StoryCard } from '../core/contracts.ts';
import { createPadListener } from './gamepad.ts';
import { prefersReducedMotion } from './format.ts';
import { keysFor, type KeyMode } from './keys.ts';
import {
  STORY_CROSSFADE_MS,
  STORY_INPUT_GUARD_MS,
  StoryCursor,
  storyHintText,
  storyKeyIgnored,
  storyLineDuration,
  storyLines,
  storyPortraitSrc,
} from './story-logic.ts';

export class StoryScreen {
  readonly layer: HTMLElement;
  private cardEl: HTMLElement;
  private portraitWrap: HTMLElement;
  private portraitImg: HTMLImageElement;
  private nameEl: HTMLElement;
  private lineEl: HTMLElement;
  private hintEl: HTMLElement;
  private cursor: StoryCursor | null = null;
  private resolve: (() => void) | null = null;
  private openedAt = 0;
  private dwellTimer = 0;
  private dwellEndsAt = 0;
  private dwellRemaining = 0;
  private dwellPaused = false;
  private swapTimer = 0;
  private swapping = false;
  private keyHandler: ((e: KeyboardEvent) => void) | null = null;
  private pointerHandler: ((e: PointerEvent) => void) | null = null;
  private clickHandler: ((e: MouseEvent) => void) | null = null;
  private visibilityHandler: (() => void) | null = null;
  private stopPad: (() => void) | null = null;
  private mode: KeyMode = 'auto';
  private active = false;

  constructor() {
    this.layer = document.createElement('section');
    this.layer.className = 'layer story-layer';
    this.layer.dataset.testid = 'story-screen';
    this.layer.setAttribute('role', 'dialog');
    this.layer.setAttribute('aria-modal', 'true');
    this.layer.setAttribute('aria-label', 'Story');
    this.layer.tabIndex = -1;
    this.layer.hidden = true;
    this.layer.innerHTML = `
      <div class="story-bars" aria-hidden="true"><span class="story-bar top"></span><span class="story-bar bottom"></span></div>
      <div class="story-card" data-testid="story-card" aria-live="polite" aria-atomic="true">
        <div class="story-portrait-wrap"><img class="story-portrait" alt="" draggable="false"></div>
        <div class="story-text">
          <span class="story-name"></span>
          <p class="story-line"></p>
        </div>
      </div>
      <div class="story-hint" data-testid="story-hint"></div>`;
    this.cardEl = this.layer.querySelector('.story-card') as HTMLElement;
    this.portraitWrap = this.layer.querySelector('.story-portrait-wrap') as HTMLElement;
    this.portraitImg = this.layer.querySelector('.story-portrait') as HTMLImageElement;
    this.nameEl = this.layer.querySelector('.story-name') as HTMLElement;
    this.lineEl = this.layer.querySelector('.story-line') as HTMLElement;
    this.hintEl = this.layer.querySelector('.story-hint') as HTMLElement;
    this.renderHint();
  }

  setAimMode(mode: KeyMode): void {
    if (mode !== 'auto' && mode !== 'mouse' && mode !== 'touch') return;
    if (this.mode === mode) return;
    this.mode = mode;
    this.renderHint();
  }

  private renderHint(): void {
    const touch = this.mode === 'touch';
    const hint = storyHintText(touch ? 'touch' : 'keyboard');
    const key = touch ? keysFor('touch') : keysFor('auto');
    this.hintEl.dataset.mode = touch ? 'touch' : 'keys';
    if (touch) {
      this.hintEl.innerHTML = `<span>${hint.next}</span><span class="story-hint-sep">·</span><button type="button" class="story-skip-btn" data-testid="story-skip" aria-label="${key.texts.tutorialSkip || hint.skip}">${hint.skip}</button>`;
    } else {
      this.hintEl.innerHTML = `<span>${hint.next}</span><span class="story-hint-sep">·</span><span>${hint.skip}</span>`;
    }
  }

  show(card: StoryCard): Promise<void> {
    if (this.resolve) this.finish();
    const lines = storyLines(card);
    if (lines.length === 0) return Promise.resolve();
    const speaker = (card.speaker ?? '').trim();
    const narration = speaker.length === 0;
    const portraitSrc = narration ? null : storyPortraitSrc(card.portrait, speaker);
    this.layer.classList.toggle('is-narration', narration);
    this.nameEl.textContent = speaker;
    this.nameEl.hidden = narration;
    if (portraitSrc) {
      this.portraitImg.src = portraitSrc;
      this.portraitImg.alt = '';
      this.portraitWrap.hidden = false;
      this.portraitWrap.classList.remove('is-missing');
    } else {
      this.portraitImg.removeAttribute('src');
      this.portraitWrap.hidden = true;
    }
    this.portraitImg.onerror = () => {
      this.portraitWrap.hidden = true;
    };
    this.cursor = new StoryCursor(lines);
    this.openedAt = Date.now();
    this.swapping = false;
    window.clearTimeout(this.dwellTimer);
    window.clearTimeout(this.swapTimer);
    this.dwellTimer = 0;
    this.dwellRemaining = 0;
    this.dwellPaused = false;
    this.lineEl.textContent = this.cursor.current;
    this.cardEl.classList.remove('is-fading');
    this.layer.hidden = false;
    this.layer.classList.remove('is-open');
    void this.layer.offsetWidth;
    this.layer.classList.add('is-open');
    this.layer.focus({ preventScroll: true });
    this.scheduleDwell();
    this.active = true;

    this.keyHandler = (e: KeyboardEvent) => {
      if (!this.active) return;
      if (storyKeyIgnored(e)) return;
      e.preventDefault();
      e.stopPropagation();
      if (e.repeat) return;
      if (this.guarded()) return;
      if (e.key === 'Escape') {
        this.finish();
        return;
      }
      this.advance();
    };
    this.visibilityHandler = () => {
      if (document.hidden) this.pauseDwell();
      else this.resumeDwell();
    };
    document.addEventListener('visibilitychange', this.visibilityHandler);
    this.pointerHandler = (e: PointerEvent) => {
      if (!this.active) return;
      e.preventDefault();
      e.stopPropagation();
      if (this.guarded()) return;
      const target = e.target instanceof Element ? e.target : null;
      if (target?.closest('.story-skip-btn')) {
        this.finish();
        return;
      }
      if (e.button !== undefined && e.pointerType === 'mouse' && e.button !== 0) return;
      this.advance();
    };
    this.clickHandler = (e: MouseEvent) => {
      if (!this.active) return;
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener('keydown', this.keyHandler, true);
    window.addEventListener('pointerdown', this.pointerHandler, true);
    window.addEventListener('click', this.clickHandler, true);
    this.stopPad = createPadListener(() => {
      if (!this.active || this.guarded()) return;
      this.advance();
    });

    return new Promise<void>((resolve) => {
      this.resolve = resolve;
    });
  }

  /** Lets another screen replace an active story without leaving it pending. */
  cancel(): void {
    if (this.resolve) this.finish();
  }

  private guarded(): boolean {
    return Date.now() - this.openedAt < STORY_INPUT_GUARD_MS;
  }

  private scheduleDwell(): void {
    window.clearTimeout(this.dwellTimer);
    this.dwellTimer = 0;
    if (!this.cursor || this.cursor.done) {
      this.dwellRemaining = 0;
      this.dwellPaused = false;
      return;
    }
    this.dwellRemaining = storyLineDuration(this.cursor.current);
    this.dwellPaused = document.hidden;
    if (!this.dwellPaused) this.armDwell();
  }

  private armDwell(): void {
    if (this.dwellRemaining <= 0) {
      this.dwellTimer = 0;
      this.dwellPaused = false;
      if (this.resolve && !this.swapping) this.advance();
      return;
    }
    this.dwellEndsAt = Date.now() + this.dwellRemaining;
    this.dwellTimer = window.setTimeout(() => {
      this.dwellTimer = 0;
      this.dwellRemaining = 0;
      this.dwellPaused = false;
      if (!this.resolve || this.swapping) return;
      this.advance();
    }, this.dwellRemaining);
  }

  private pauseDwell(): void {
    if (!this.dwellTimer) return;
    window.clearTimeout(this.dwellTimer);
    this.dwellTimer = 0;
    this.dwellRemaining = Math.max(0, this.dwellEndsAt - Date.now());
    this.dwellPaused = true;
  }

  private resumeDwell(): void {
    if (!this.dwellPaused || !this.resolve || !this.cursor || this.swapping) return;
    this.dwellPaused = false;
    this.armDwell();
  }

  private advance(): void {
    if (!this.resolve || !this.cursor || this.swapping) return;
    window.clearTimeout(this.dwellTimer);
    this.dwellTimer = 0;
    this.dwellRemaining = 0;
    this.dwellPaused = false;
    const hasNext = this.cursor.next();
    if (!hasNext) {
      this.finish();
      return;
    }
    const nextLine = this.cursor.current;
    if (prefersReducedMotion()) {
      this.lineEl.textContent = nextLine;
      this.scheduleDwell();
      return;
    }
    this.swapping = true;
    this.cardEl.classList.add('is-fading');
    window.clearTimeout(this.swapTimer);
    this.swapTimer = window.setTimeout(() => {
      if (!this.resolve || !this.cursor) return;
      this.lineEl.textContent = nextLine;
      this.cardEl.classList.remove('is-fading');
      this.swapping = false;
      this.scheduleDwell();
    }, STORY_CROSSFADE_MS);
  }

  private finish(): void {
    const resolve = this.resolve;
    if (!resolve) return;
    this.resolve = null;
    this.active = false;
    this.swapping = false;
    window.clearTimeout(this.dwellTimer);
    window.clearTimeout(this.swapTimer);
    this.dwellTimer = 0;
    this.dwellRemaining = 0;
    this.dwellPaused = false;
    if (this.keyHandler) window.removeEventListener('keydown', this.keyHandler, true);
    this.keyHandler = null;
    if (this.visibilityHandler) document.removeEventListener('visibilitychange', this.visibilityHandler);
    this.visibilityHandler = null;
    if (this.pointerHandler) window.removeEventListener('pointerdown', this.pointerHandler, true);
    this.pointerHandler = null;
    if (this.clickHandler) window.removeEventListener('click', this.clickHandler, true);
    this.clickHandler = null;
    if (this.stopPad) this.stopPad();
    this.stopPad = null;
    this.layer.classList.remove('is-open');
    this.layer.hidden = true;
    this.cardEl.classList.remove('is-fading');
    this.cursor = null;
    resolve();
  }
}
