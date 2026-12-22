import { icon } from './icons.ts';
import { logoMarkup, placeLogoGems } from './logo.ts';
import { createPadAnyPress } from './gamepad.ts';
import { keysFor, type KeyMode } from './keys.ts';

let gateKeyEvent: Event | null = null;

/** True for the exact keydown that dismissed the gate, if it reaches a newly opened title. */
export function isGateKeyEvent(e: Event): boolean {
  if (e === gateKeyEvent) {
    gateKeyEvent = null;
    return true;
  }
  return false;
}

export class GateScreen {
  readonly layer: HTMLElement;
  private resolve: (() => void) | null = null;
  private stopPad: (() => void) | null = null;
  private hideTimer = 0;
  private logo: HTMLElement;
  private promptText: HTMLElement;
  private subText: HTMLElement;
  private keyMode: KeyMode = 'auto';
  private cleanup: (() => void) | null = null;

  constructor() {
    this.layer = document.createElement('section');
    this.layer.className = 'layer gate-layer';
    this.layer.dataset.testid = 'gate-screen';
    this.layer.setAttribute('role', 'dialog');
    this.layer.setAttribute('aria-modal', 'true');
    this.layer.setAttribute('aria-label', 'Arcane Familiars: Skybound Meadow');
    this.layer.hidden = true;
    this.layer.innerHTML = `
      <div class="gate-vignette" aria-hidden="true"></div>
      <div class="gate-inner">
        <div class="gate-logo-wrap">${logoMarkup('gate')}</div>
        <div class="gate-prompt" data-testid="gate-prompt">
          <span class="gate-prompt-spark left" aria-hidden="true">${icon('sparkle')}</span>
          <span class="gate-prompt-text">Press any key</span>
          <span class="gate-prompt-spark right" aria-hidden="true">${icon('sparkle')}</span>
        </div>
        <p class="gate-sub">or click, tap, or press a gamepad button to wake the meadow</p>
      </div>`;
    this.logo = this.layer.querySelector('.title-logo') as HTMLElement;
    this.promptText = this.layer.querySelector('.gate-prompt-text') as HTMLElement;
    this.subText = this.layer.querySelector('.gate-sub') as HTMLElement;
    this.applyMode();
  }

  setAimMode(mode: KeyMode): void {
    if (mode !== 'auto' && mode !== 'mouse' && mode !== 'touch') return;
    if (this.keyMode === mode) return;
    this.keyMode = mode;
    this.applyMode();
  }

  private applyMode(): void {
    const texts = keysFor(this.keyMode).texts;
    this.promptText.textContent = texts.gatePrompt;
    this.subText.textContent = texts.gateSub;
    this.layer.dataset.mode = this.keyMode;
  }

  show(): Promise<void> {
    if (this.resolve) this.finish();
    window.clearTimeout(this.hideTimer);
    this.layer.hidden = false;
    this.layer.classList.remove('is-leaving');
    void this.layer.offsetWidth;
    this.layer.classList.add('is-open');
    placeLogoGems(this.logo);
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(() => placeLogoGems(this.logo)).catch(() => {});
    }

    const onKey = (e: KeyboardEvent) => {
      if (e.repeat) return;
      gateKeyEvent = e;
      e.preventDefault();
      this.finish();
    };
    const onPointer = (e: PointerEvent) => {
      if (e.pointerType === 'touch') {
        const swallow = (ev: Event) => {
          ev.preventDefault();
          ev.stopPropagation();
        };
        window.addEventListener('click', swallow, true);
        window.setTimeout(() => window.removeEventListener('click', swallow, true), 450);
      }
      this.finish();
    };
    this.cleanup = () => {
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('pointerdown', onPointer, true);
      if (this.stopPad) this.stopPad();
      this.stopPad = null;
    };
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('pointerdown', onPointer, true);
    this.stopPad = createPadAnyPress(() => this.finish());

    return new Promise<void>((resolve) => {
      this.resolve = resolve;
    });
  }

  private finish(): void {
    const resolve = this.resolve;
    if (!resolve) return;
    this.resolve = null;
    if (this.cleanup) this.cleanup();
    this.cleanup = null;
    this.layer.classList.remove('is-open');
    this.layer.classList.add('is-leaving');
    window.clearTimeout(this.hideTimer);
    this.hideTimer = window.setTimeout(() => {
      if (!this.resolve) {
        this.layer.hidden = true;
        this.layer.classList.remove('is-leaving');
      }
    }, 260);
    resolve();
  }
}
