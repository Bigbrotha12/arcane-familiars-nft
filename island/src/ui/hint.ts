import { clearChildren } from './dom.ts';
import { parseHintTokens } from './format.ts';
import { icon } from './icons.ts';

export class HintView {
  readonly layer: HTMLElement;
  private card: HTMLElement;
  private body: HTMLElement;
  private lastText: string | null = null;
  private touchMode = false;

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

  setTouchMode(touch: boolean): void {
    if (this.touchMode === touch) return;
    this.touchMode = touch;
    if (this.lastText !== null) {
      const text = this.lastText;
      this.lastText = null;
      this.show(text);
    }
  }

  private touchKeyLabel(label: string): string {
    const l = label.trim().toLowerCase();
    if (l === 'j' || l.includes('click')) return 'Attack';
    if (l === 'k' || l === 'q') return 'Skill 1';
    if (l === 'l' || l === 'e') return 'Skill 2';
    if (l === 'f') return 'Tame';
    if (l === 'space') return 'Dodge';
    if (l === 'i' || l === 'tab') return 'tap a familiar';
    if (l === '1' || l === '2' || l === '3') return 'tap a familiar';
    if (l === 't') return 'Skip';
    return label;
  }

  private touchText(text: string): string {
    let out = text;
    out = out.replace(
      /Hold \[F\] near a wavering familiar to tame it/g,
      'It is wavering! Stay close and hold the tame button'
    );
    out = out.replace(/Weaken a familiar, then hold \[F\] to tame it/g, 'Weaken a familiar, then hold the tame button');
    out = out.replace(
      /Attack with \[[^\]]+\] or cast \[[^\]]+\] \/ \[[^\]]+\], then swap with \[[^\]]+\] or \[1\] \[2\] \[3\] to react/g,
      'Hit a foe, then tap another familiar to set off a reaction'
    );
    return out;
  }

  show(text: string | null): void {
    if (text && this.touchMode) text = this.touchText(text);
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
        if (this.touchMode) {
          const span = document.createElement('span');
          span.className = 'hint-text hint-touch-key';
          span.textContent = this.touchKeyLabel(token.label);
          this.body.appendChild(span);
        } else {
          const kbd = document.createElement('kbd');
          kbd.className = 'hint-key';
          kbd.textContent = token.label;
          this.body.appendChild(kbd);
        }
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
