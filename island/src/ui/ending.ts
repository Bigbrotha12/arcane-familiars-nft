import type { StageId } from '../core/contracts.ts';
import { CREDITS } from './credits.ts';
import { ENDING_PICTURES, EndingClock } from './ending-logic.ts';
import { createPadListener } from './gamepad.ts';
import { icon } from './icons.ts';
import type { KeyMode } from './keys.ts';
import { storyKeyIgnored } from './story-logic.ts';

const GUARDIANS: readonly StageId[] = ENDING_PICTURES.map((p) => p.stage);
const PORTRAITS: Record<StageId, string> = {
  meadow: 'meadowGuardian',
  caves: 'caveWarden',
  ember: 'emberTitan',
  frost: 'frostQueen',
  forest: 'moonthief',
  archive: 'reader',
};

function padHeld(): boolean {
  if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') return false;
  for (const pad of navigator.getGamepads()) if (pad?.connected && pad.buttons.some((b) => b.pressed)) return true;
  return false;
}

/** The end of the journey: six pictures, then "The End" with the credits. */
export class EndingScreen {
  readonly layer: HTMLElement;
  private frames: HTMLElement[];
  private lineEl: HTMLElement;
  private dots: HTMLElement[];
  private hintEl: HTMLElement;
  private holdEl: HTMLElement;
  private endEl: HTMLElement;
  private button: HTMLButtonElement;
  private clock = new EndingClock(ENDING_PICTURES.length);
  private shown = -1;
  private raf = 0;
  private lastNow = 0;
  private padWas = true;
  private lastHold = -1;
  private stopPad: (() => void) | null = null;
  private stopInput: AbortController | null = null;
  private resolve: (() => void) | null = null;
  private mode: KeyMode = 'auto';
  private canSkip = true;

  constructor() {
    this.layer = document.createElement('section');
    this.layer.className = 'layer ending-layer';
    this.layer.dataset.testid = 'ending';
    this.layer.setAttribute('role', 'dialog');
    this.layer.setAttribute('aria-modal', 'true');
    this.layer.setAttribute('aria-label', 'The end of the story');
    this.layer.tabIndex = -1;
    this.layer.hidden = true;
    this.layer.innerHTML = `
      <div class="ending-frames" aria-hidden="true">
        ${ENDING_PICTURES.map((p, i) => `<div class="ending-frame" data-stage="${p.stage}" data-way="${i % 3}"><img alt="" draggable="false"></div>`).join('')}
      </div>
      <div class="ending-shade" aria-hidden="true"></div>
      <p class="ending-line" data-testid="ending-line" aria-live="polite"></p>
      <div class="ending-foot">
        <span class="ending-dots" aria-hidden="true">${ENDING_PICTURES.map(() => '<i></i>').join('')}</span>
        <span class="ending-hint"><span class="ending-hint-text"></span><span class="ending-hold" aria-hidden="true"><i></i></span></span>
      </div>
      <div class="ending-end" data-testid="ending-end" hidden>
        <div class="ending-friends" aria-hidden="true">
          ${GUARDIANS.map((id, i) => `<span style="--i:${i}"><img src="./ui/${PORTRAITS[id]}.webp" alt="" draggable="false"></span>`).join('')}
        </div>
        <h1 class="ending-title">The End</h1>
        <p class="ending-thanks">Thank you for playing.</p>
        <dl class="ending-credits" data-testid="ending-credits">
          ${CREDITS.map((c) => `<div><dt>${c.role}</dt><dd>${c.text}</dd></div>`).join('')}
        </dl>
        <button type="button" class="btn btn-primary ending-button" data-testid="ending-title">
          <span class="btn-ico">${icon('book')}</span><span>One more page?</span>
        </button>
      </div>`;
    this.frames = Array.from(this.layer.querySelectorAll('.ending-frame')) as HTMLElement[];
    this.dots = Array.from(this.layer.querySelectorAll('.ending-dots i')) as HTMLElement[];
    this.lineEl = this.layer.querySelector('.ending-line') as HTMLElement;
    this.hintEl = this.layer.querySelector('.ending-hint-text') as HTMLElement;
    this.holdEl = this.layer.querySelector('.ending-hold i') as HTMLElement;
    this.endEl = this.layer.querySelector('.ending-end') as HTMLElement;
    this.button = this.layer.querySelector('.ending-button') as HTMLButtonElement;
    this.button.addEventListener('click', () => this.leave());
    this.applyMode();
  }

  setAimMode(mode: KeyMode): void {
    this.mode = mode;
    this.applyMode();
  }

  private applyMode(): void {
    const next = this.mode === 'touch' ? 'Tap for the next picture' : 'Any key for the next picture';
    this.hintEl.textContent = this.canSkip ? `${next} · hold to skip` : next;
  }

  show(canSkip = true): Promise<void> {
    this.cancel();
    this.canSkip = canSkip;
    this.applyMode();
    this.clock = new EndingClock(ENDING_PICTURES.length, canSkip);
    this.shown = -1;
    this.lastHold = -1;
    // Whatever is still held from the screen before must be let go first.
    this.padWas = true;
    ENDING_PICTURES.forEach((p, i) => {
      const img = this.frames[i]!.querySelector('img')!;
      if (!img.src) img.src = p.src;
      this.frames[i]!.classList.remove('is-on', 'is-past');
    });
    this.endEl.hidden = true;
    this.layer.classList.remove('is-end');
    this.layer.hidden = false;
    void this.layer.offsetWidth;
    this.layer.classList.add('is-open');
    this.layer.focus({ preventScroll: true });
    this.listen();
    this.sync();
    this.lastNow = performance.now();
    this.raf = requestAnimationFrame(this.tick);
    return new Promise<void>((resolve) => {
      this.resolve = resolve;
    });
  }

  cancel(): void {
    this.finish();
  }

  private tick = (now: number): void => {
    // A tab that slept does not run through its pictures at once.
    const dt = Math.min(0.1, Math.max(0, (now - this.lastNow) / 1000));
    this.lastNow = now;
    const pad = padHeld();
    if (pad && !this.padWas) this.clock.press();
    else if (!pad && this.padWas) this.clock.release();
    this.padWas = pad;
    this.clock.update(dt);
    this.sync();
    this.raf = requestAnimationFrame(this.tick);
  };

  private sync(): void {
    const hold = Math.round(this.clock.hold01 * 50);
    if (hold !== this.lastHold) {
      this.lastHold = hold;
      this.holdEl.style.transform = `scaleX(${hold / 50})`;
    }
    if (this.clock.index === this.shown) return;
    const before = this.shown;
    this.shown = this.clock.index;
    this.frames.forEach((frame, i) => {
      frame.classList.toggle('is-on', i === this.shown);
      frame.classList.toggle('is-past', i === before);
    });
    this.dots.forEach((dot, i) => dot.classList.toggle('is-on', i <= this.shown));
    const picture = ENDING_PICTURES[this.shown];
    this.lineEl.textContent = picture?.line ?? '';
    if (picture) {
      this.lineEl.classList.remove('is-in');
      void this.lineEl.offsetWidth;
      this.lineEl.classList.add('is-in');
      return;
    }
    this.layer.classList.add('is-end');
    this.endEl.hidden = false;
    this.button.focus({ preventScroll: true });
    this.stopPad = createPadListener((action) => {
      if (action === 'select' || action === 'start') this.leave();
    });
  }

  private listen(): void {
    this.stopInput = new AbortController();
    const { signal } = this.stopInput;
    window.addEventListener(
      'keydown',
      (e) => {
        if (storyKeyIgnored(e) && !/^(arrow|[wasd]$)/i.test(e.key)) return;
        e.preventDefault();
        e.stopPropagation();
        if (e.repeat) return;
        if (!this.clock.atEnd) this.clock.press();
        else if (/^(enter| |j|escape)$/i.test(e.key)) this.leave();
      },
      { capture: true, signal }
    );
    window.addEventListener('keyup', () => this.clock.release(), { capture: true, signal });
    window.addEventListener('blur', () => this.clock.release(), { signal });
    this.layer.addEventListener(
      'pointerdown',
      (e) => {
        if (e.isPrimary && !this.clock.atEnd) this.clock.press();
      },
      { signal }
    );
    window.addEventListener('pointerup', () => this.clock.release(), { signal });
    window.addEventListener('pointercancel', () => this.clock.release(), { signal });
    this.layer.addEventListener('contextmenu', (e) => e.preventDefault(), { signal });
  }

  private leave(): void {
    if (this.clock.canLeave) this.finish();
  }

  private finish(): void {
    const { resolve } = this;
    if (!resolve) return;
    this.resolve = null;
    cancelAnimationFrame(this.raf);
    this.stopInput?.abort();
    this.stopInput = null;
    this.stopPad?.();
    this.stopPad = null;
    this.layer.classList.remove('is-open');
    this.layer.hidden = true;
    resolve();
  }
}
