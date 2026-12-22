export const MAX_DPR = 1.5;

/** Caps the renderer pixel ratio to 1.5 while tolerating invalid input. */
export function clampDpr(dpr: number): number {
  if (!Number.isFinite(dpr) || dpr <= 0) return 1;
  return Math.min(Math.max(1, dpr), MAX_DPR);
}

/**
 * Steps internal render scale down (to 0.7) while smoothed frame time stays > 20 ms, and back up
 * after a long smooth stretch. Each recovery that fails doubles the wait before the next try.
 */
export class DynamicResolution {
  readonly minScale: number;
  scale = 1;
  emaMs = 16.6;
  private aboveTime = 0;
  private smoothTime = 0;
  private sinceRaise = Infinity;
  private raiseWait = 8;

  constructor(minScale = 0.7) {
    this.minScale = minScale;
  }

  reset(): void {
    this.scale = 1;
    this.emaMs = 16.6;
    this.aboveTime = 0;
    this.smoothTime = 0;
    this.sinceRaise = Infinity;
    this.raiseWait = 8;
  }

  /** frameDt is real frame time in seconds. Returns the current resolution scale. */
  sample(frameDt: number): number {
    if (!(frameDt > 0) || frameDt > 0.25) return this.scale;
    const ms = frameDt * 1000;
    this.emaMs += (ms - this.emaMs) * 0.06;
    this.sinceRaise += frameDt;
    if (this.emaMs > 20) {
      this.smoothTime = 0;
      this.aboveTime += frameDt;
      if (this.aboveTime >= 0.75 && this.scale > this.minScale) {
        this.scale = Math.max(this.minScale, this.scale - 0.15);
        this.aboveTime = 0;
        if (this.sinceRaise < 10) this.raiseWait = Math.min(120, this.raiseWait * 2);
      }
    } else {
      this.aboveTime = Math.max(0, this.aboveTime - frameDt * 2);
      this.smoothTime = this.emaMs < 17.5 ? this.smoothTime + frameDt : 0;
      if (this.scale < 1 && this.smoothTime >= this.raiseWait) {
        this.scale = Math.min(1, this.scale + 0.15);
        this.smoothTime = 0;
        this.sinceRaise = 0;
      }
    }
    return this.scale;
  }
}
