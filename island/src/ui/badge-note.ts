import { badgeDef } from '../game/badges.ts';
import { medalMarkup } from './medal.ts';

const HOLD_MS = 3400;
const GAP_MS = 320;

/** Small notes at the side for badges earned in the middle of a run, one after the other. */
export class BadgeNote {
  readonly layer: HTMLElement;
  private card: HTMLElement;
  private queue: string[] = [];
  private timer = 0;

  constructor() {
    this.layer = document.createElement('div');
    this.layer.className = 'layer badge-note-layer';
    this.layer.setAttribute('aria-live', 'polite');
    this.layer.innerHTML = '<div class="badge-note" data-testid="badge-note"></div>';
    this.card = this.layer.firstElementChild as HTMLElement;
  }

  show(id: string): void {
    this.queue.push(id);
    if (!this.timer) this.next();
  }

  clear(): void {
    window.clearTimeout(this.timer);
    this.timer = 0;
    this.queue.length = 0;
    this.card.classList.remove('is-open');
  }

  private next(): void {
    this.timer = 0;
    const badge = badgeDef(this.queue.shift() ?? '');
    if (!badge) return;
    this.card.innerHTML = `${medalMarkup(badge)}<span><small>New badge</small><strong></strong></span>`;
    (this.card.querySelector('strong') as HTMLElement).textContent = badge.name;
    this.card.classList.add('is-open');
    this.timer = window.setTimeout(() => {
      this.card.classList.remove('is-open');
      this.timer = window.setTimeout(() => this.next(), GAP_MS);
    }, HOLD_MS);
  }
}
