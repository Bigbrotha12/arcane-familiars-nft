import { icon, type IconName } from './icons.ts';
import { DiscoveryQueue } from './banner-logic.ts';

type Tone = 'arena' | 'clear' | 'victory' | 'boss' | 'tame' | 'combo';

const TONE_ICONS: Record<Tone, IconName> = {
  arena: 'sword',
  clear: 'sparkle',
  victory: 'sparkle',
  boss: 'flame',
  tame: 'heart',
  combo: 'star',
};

const TONE_ICONS_LEFT: Record<Tone, IconName> = {
  arena: 'sparkle',
  clear: 'leaf',
  victory: 'leaf',
  boss: 'flame',
  tame: 'sparkle',
  combo: 'sparkle',
};

const HOLD_MS: Record<Tone, number> = {
  arena: 2000,
  clear: 2000,
  victory: 2000,
  boss: 2000,
  tame: 2000,
  combo: 1960,
};

class BannerSlot {
  readonly layer: HTMLElement;
  private ribbon: HTMLElement;
  private titleEl: HTMLElement;
  private subEl: HTMLElement;
  private iconLeft: HTMLElement;
  private iconRight: HTMLElement;
  private hideTimer = 0;
  private leaveTimer = 0;
  private announce = 0;
  private liveEl: HTMLElement | null = null;

  constructor(testId: string) {
    this.layer = document.createElement('div');
    this.layer.className = 'layer banner-layer';
    this.layer.dataset.testid = testId;
    this.layer.setAttribute('aria-live', 'polite');
    this.layer.setAttribute('aria-atomic', 'true');
    this.layer.innerHTML = `
      <div class="banner-ribbon">
        <svg class="ribbon-tail left" viewBox="0 0 60 60" preserveAspectRatio="none" aria-hidden="true"><path d="M60 0H5L24 30 5 60H60Z" fill="var(--ribbon-bg-dark, #D97706)" stroke="#1E1B4B" stroke-width="3" vector-effect="non-scaling-stroke" stroke-linejoin="round"/></svg>
        <div class="ribbon-main">
          <span class="banner-icon left" aria-hidden="true"></span>
          <div class="banner-text">
            <span class="banner-title"></span>
            <span class="banner-sub"></span>
          </div>
          <span class="banner-icon right" aria-hidden="true"></span>
        </div>
        <svg class="ribbon-tail right" viewBox="0 0 60 60" preserveAspectRatio="none" aria-hidden="true"><path d="M0 0h55L36 30 55 60H0Z" fill="var(--ribbon-bg-dark, #D97706)" stroke="#1E1B4B" stroke-width="3" vector-effect="non-scaling-stroke" stroke-linejoin="round"/></svg>
      </div>`;
    this.ribbon = this.layer.querySelector('.banner-ribbon') as HTMLElement;
    this.titleEl = this.layer.querySelector('.banner-title') as HTMLElement;
    this.subEl = this.layer.querySelector('.banner-sub') as HTMLElement;
    this.iconLeft = this.layer.querySelector('.banner-icon.left') as HTMLElement;
    this.iconRight = this.layer.querySelector('.banner-icon.right') as HTMLElement;
    this.layer.hidden = true;
  }

  show(title: string, subtitle: string, tone: Tone, onDone?: () => void): void {
    window.clearTimeout(this.hideTimer);
    window.clearTimeout(this.leaveTimer);
    this.layer.dataset.tone = tone;
    this.titleEl.textContent = title;
    this.subEl.textContent = subtitle;
    this.subEl.hidden = subtitle.length === 0;
    this.iconLeft.innerHTML = icon(TONE_ICONS_LEFT[tone] ?? 'sparkle');
    this.iconRight.innerHTML = icon(TONE_ICONS[tone] ?? 'sparkle');
    this.layer.hidden = false;
    this.layer.classList.remove('is-showing', 'is-leaving');
    void this.ribbon.getBoundingClientRect();
    this.layer.classList.add('is-showing');
    this.cancelSpeech();
    this.announce = window.setTimeout(() => this.speak(`${title}. ${subtitle}`), 260);
    this.hideTimer = window.setTimeout(() => {
      this.layer.classList.add('is-leaving');
      this.leaveTimer = window.setTimeout(() => {
        this.layer.hidden = true;
        this.layer.classList.remove('is-showing', 'is-leaving');
        onDone?.();
      }, 240);
    }, HOLD_MS[tone] ?? 2000);
  }

  private speak(text: string): void {
    if (!this.liveEl) {
      this.liveEl = document.createElement('div');
      this.liveEl.className = 'sr-only';
      this.liveEl.setAttribute('aria-live', 'polite');
      document.body.appendChild(this.liveEl);
    }
    this.liveEl.textContent = '';
    this.liveEl.textContent = text;
  }

  private cancelSpeech(): void {
    window.clearTimeout(this.announce);
  }
}

export class BannerView {
  readonly layer: HTMLElement;
  readonly comboLayer: HTMLElement;
  private main: BannerSlot;
  private combo: BannerSlot;
  private discoveries = new DiscoveryQueue<{ title: string; subtitle: string }>();

  constructor() {
    this.main = new BannerSlot('banner');
    this.combo = new BannerSlot('banner-combo');
    this.layer = this.main.layer;
    this.comboLayer = this.combo.layer;
  }

  show(title: string, subtitle: string, tone: Tone): void {
    if (tone === 'combo') {
      if (this.discoveries.push({ title, subtitle })) this.showDiscovery(title, subtitle);
      return;
    }
    this.main.show(title, subtitle, tone);
  }

  private showDiscovery(title: string, subtitle: string): void {
    this.combo.show(title, subtitle, 'combo', () => {
      const next = this.discoveries.next();
      if (next) this.showDiscovery(next.title, next.subtitle);
    });
  }
}
