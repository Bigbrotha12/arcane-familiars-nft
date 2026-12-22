import { clearChildren } from './dom.ts';
import { parseHintTokens } from './format.ts';
import { icon } from './icons.ts';

export class HintView {
  readonly layer: HTMLElement;
  private card: HTMLElement;
  private body: HTMLElement;
  private lastText: string | null = null;

  constructor() {
    this.layer = document.createElement('div');
    this.layer.className = 'layer hint-layer';
    this.layer.dataset.testid = 'hint';
    this.layer.setAttribute('role', 'status');
    this.layer.setAttribute('aria-live', 'polite');
    this.layer.innerHTML = `<div class="hint-card"><span class="hint-spark" aria-hidden="true">${icon('sparkle')}</span><span class="hint-body"></span></div>`;
    this.card = this.layer.querySelector('.hint-card') as HTMLElement;
    this.body = this.layer.querySelector('.hint-body') as HTMLElement;
    this.layer.hidden = true;
  }

  show(text: string | null): void {
    if (!text) {
      if (!this.layer.hidden) {
        this.layer.hidden = true;
        this.lastText = null;
      }
      return;
    }
    if (text === this.lastText) return;
    this.lastText = text;
    clearChildren(this.body);
    for (const token of parseHintTokens(text)) {
      if (token.kind === 'key') {
        const kbd = document.createElement('kbd');
        kbd.className = 'hint-key';
        kbd.textContent = token.label;
        this.body.appendChild(kbd);
      } else {
        const trimmed = token.text.replace(/\s+/g, ' ').trim();
        if (!trimmed) continue;
        const span = document.createElement('span');
        span.className = 'hint-text';
        span.textContent = trimmed;
        this.body.appendChild(span);
      }
    }
    this.layer.hidden = false;
    this.card.dataset.len = String(text.length);
  }
}
