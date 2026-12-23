import { icon } from './icons.ts';

const FADE_MS = 350;
const LOADING_DELAY_MS = 700;

export class FadeScreen {
  readonly layer: HTMLElement;
  private loadingEl: HTMLElement;
  private covered = false;
  private resolve: (() => void) | null = null;
  private transitionTimer = 0;
  private loadingTimer = 0;

  constructor() {
    this.layer = document.createElement('div');
    this.layer.className = 'fade-layer';
    this.layer.dataset.testid = 'fade-layer';
    this.layer.hidden = true;
    this.layer.innerHTML = `
      <div class="fade-loading" data-testid="fade-loading" role="status" aria-live="polite" hidden>
        <span class="fade-loading-gem" aria-hidden="true">${icon('sparkle')}</span>
        <span>Loading</span>
      </div>`;
    this.loadingEl = this.layer.querySelector('.fade-loading') as HTMLElement;
  }

  show(covered: boolean): Promise<void> {
    const pending = this.resolve;
    if (pending) {
      this.resolve = null;
      window.clearTimeout(this.transitionTimer);
      pending();
    }
    if (covered === this.covered && (covered ? !this.layer.hidden : this.layer.hidden)) {
      return Promise.resolve();
    }
    window.clearTimeout(this.transitionTimer);
    window.clearTimeout(this.loadingTimer);
    this.covered = covered;
    this.hideLoading();

    if (covered) {
      this.layer.hidden = false;
      this.layer.classList.remove('is-covered');
      void this.layer.offsetWidth;
      this.layer.classList.add('is-covered');
      this.loadingTimer = window.setTimeout(() => {
        if (this.covered) this.showLoading();
      }, LOADING_DELAY_MS);
      return new Promise<void>((resolve) => {
        this.resolve = resolve;
        this.transitionTimer = window.setTimeout(() => {
          if (this.resolve === resolve) {
            this.resolve = null;
            resolve();
          }
        }, FADE_MS);
      });
    }

    this.layer.classList.remove('is-covered');
    return new Promise<void>((resolve) => {
      this.resolve = resolve;
      this.transitionTimer = window.setTimeout(() => {
        if (this.covered) return;
        this.layer.hidden = true;
        if (this.resolve === resolve) {
          this.resolve = null;
          resolve();
        }
      }, FADE_MS);
    });
  }

  cancel(): void {
    const pending = this.resolve;
    if (!pending) return;
    this.resolve = null;
    window.clearTimeout(this.transitionTimer);
    window.clearTimeout(this.loadingTimer);
    this.hideLoading();
    pending();
  }

  private showLoading(): void {
    this.loadingEl.hidden = false;
  }

  private hideLoading(): void {
    if (!this.loadingEl.hidden) this.loadingEl.hidden = true;
  }
}
