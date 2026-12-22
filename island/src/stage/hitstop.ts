export class HitStop {
  private remaining = 0;
  private scale = 1;

  get active(): boolean {
    return this.remaining > 0;
  }

  get remainingSec(): number {
    return this.remaining;
  }

  trigger(ms: number, scale = 0.05): void {
    if (!(ms > 0)) return;
    const clampedScale = Math.min(1, Math.max(0, Number.isFinite(scale) ? scale : 0.05));
    const dur = ms / 1000;
    if (dur >= this.remaining) {
      this.remaining = dur;
      this.scale = clampedScale;
    }
  }

  clear(): void {
    this.remaining = 0;
    this.scale = 1;
  }

  /** Consumes real time and returns the game dt for the frame. */
  step(realDt: number): number {
    if (!(realDt > 0)) return 0;
    if (this.remaining <= 0) return realDt;
    const frozen = Math.min(realDt, this.remaining);
    const free = realDt - frozen;
    this.remaining -= frozen;
    if (this.remaining <= 1e-9) {
      this.remaining = 0;
    }
    return frozen * this.scale + free;
  }
}
