export const MAX_DPR = 1.5;

/** Caps the renderer pixel ratio to 1.5 while tolerating invalid input. */
export function clampDpr(dpr: number): number {
  if (!Number.isFinite(dpr) || dpr <= 0) return 1;
  return Math.min(Math.max(1, dpr), MAX_DPR);
}

/**
 * Steps the render scale down (to 0.7) while frames miss 60 fps, and back up after a long smooth stretch.
 * Each recovery that fails doubles the wait before the next try.
 */
export class DynamicResolution {
  readonly minScale: number;
  scale = 1;
  emaMs = 16.6;
  private slowTime = 0;
  private smoothTime = 0;
  private sinceRaise = Infinity;
  private raiseWait = 6;
  private hold = 0;

  constructor(minScale = 0.7) {
    this.minScale = minScale;
  }

  /** frameDt is real frame time in seconds. Returns the current resolution scale. */
  sample(frameDt: number): number {
    if (!(frameDt > 0)) return this.scale;
    // Loading and tab switches say nothing about drawing speed, nor do the frames right after them.
    if (frameDt > 0.1) {
      this.hold = 1;
      return this.scale;
    }
    if (this.hold > 0) {
      this.hold -= frameDt;
      this.emaMs = 16.6;
      return this.scale;
    }
    this.emaMs += (frameDt * 1000 - this.emaMs) * 0.06;
    this.sinceRaise += frameDt;
    if (this.emaMs > 18) {
      this.smoothTime = 0;
      this.slowTime += frameDt;
      if (this.slowTime >= 0.5 && this.scale > this.minScale) {
        const step = this.emaMs > 25 ? 0.2 : 0.1;
        this.scale = Math.max(this.minScale, Math.round((this.scale - step) * 10) / 10);
        this.slowTime = 0;
        if (this.sinceRaise < 8) this.raiseWait = Math.min(60, this.raiseWait * 2);
      }
    } else {
      this.slowTime = Math.max(0, this.slowTime - frameDt * 2);
      this.smoothTime = this.emaMs < 17.4 ? this.smoothTime + frameDt : 0;
      if (this.scale < 1 && this.smoothTime >= this.raiseWait) {
        this.scale = Math.min(1, Math.round((this.scale + 0.1) * 10) / 10);
        this.smoothTime = 0;
        this.sinceRaise = 0;
      }
    }
    return this.scale;
  }
}

/**
 * Display refreshes sooner than this after the last drawn one are skipped, to spare batteries. A 120 Hz
 * screen then shows an even 60 fps; 60 and 90 Hz screens show every refresh. Only whole refreshes are
 * skipped, since anything else would stutter, so a 144 Hz screen lands on 72.
 */
const MIN_FRAME_MS = 10;

export function frameIsDue(now: number, last: number): boolean {
  return now < last || now - last >= MIN_FRAME_MS;
}
