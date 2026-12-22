export interface TouchModeCallbacks {
  onChange: (touch: boolean) => void;
  onPortraitPause: () => void;
}

export class TouchModeManager {
  private touch: boolean;
  private portrait = false;
  private lastTouchAt = -1e9;
  private destroy: (() => void) | null = null;
  private readonly root: HTMLElement;
  private readonly callbacks: TouchModeCallbacks;

  constructor(root: HTMLElement, callbacks: TouchModeCallbacks) {
    this.root = root;
    this.callbacks = callbacks;
    this.touch = TouchModeManager.coarseAtStart();
    this.root.classList.toggle('is-touch', this.touch);
    this.updatePortrait(true);
    const onPointerDown = (e: PointerEvent) => {
      if (e.pointerType !== 'touch') return;
      this.lastTouchAt = performance.now();
      this.setTouch(true);
    };
    const onKeyDown = () => {
      this.setTouch(false);
    };
    const moved = (e: MouseEvent): boolean => Math.abs(e.movementX ?? 0) > 0 || Math.abs(e.movementY ?? 0) > 0;
    const onPointerMove = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return;
      if (performance.now() - this.lastTouchAt < 500) return;
      if (!moved(e)) return;
      this.setTouch(false);
    };
    const onMouseMove = (e: MouseEvent) => {
      const caps = (e as MouseEvent & { sourceCapabilities?: { firesTouchEvents?: boolean } }).sourceCapabilities;
      if (caps?.firesTouchEvents) return;
      if (performance.now() - this.lastTouchAt < 500) return;
      if (!moved(e)) return;
      this.setTouch(false);
    };
    const onResize = () => this.updatePortrait(false);
    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('pointermove', onPointerMove, true);
    window.addEventListener('mousemove', onMouseMove, true);
    window.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', onResize);
    if (typeof screen !== 'undefined' && screen.orientation && screen.orientation.addEventListener) {
      screen.orientation.addEventListener('change', onResize);
    }
    this.destroy = () => {
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('pointermove', onPointerMove, true);
      window.removeEventListener('mousemove', onMouseMove, true);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('orientationchange', onResize);
      if (typeof screen !== 'undefined' && screen.orientation && screen.orientation.removeEventListener) {
        screen.orientation.removeEventListener('change', onResize);
      }
    };
  }

  private static coarseAtStart(): boolean {
    try {
      return (
        typeof window !== 'undefined' &&
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(pointer: coarse)').matches
      );
    } catch {
      return false;
    }
  }

  isTouch(): boolean {
    return this.touch;
  }

  isPortraitBlocked(): boolean {
    return this.portrait;
  }

  dispose(): void {
    if (this.destroy) this.destroy();
    this.destroy = null;
  }

  private setTouch(touch: boolean): void {
    if (this.touch === touch) return;
    this.touch = touch;
    this.root.classList.toggle('is-touch', touch);
    this.updatePortrait(false);
    this.callbacks.onChange(touch);
  }

  private updatePortrait(silent: boolean): void {
    const next = this.computePortrait();
    if (next === this.portrait) return;
    this.portrait = next;
    this.root.classList.toggle('is-portrait', next);
    if (next) {
      if (!silent) this.callbacks.onPortraitPause();
    }
  }

  private computePortrait(): boolean {
    if (!this.touch) return false;
    if (typeof window === 'undefined') return false;
    const w = window.innerWidth;
    const h = window.innerHeight;
    return h > w && Math.min(w, h) <= 500;
  }
}
