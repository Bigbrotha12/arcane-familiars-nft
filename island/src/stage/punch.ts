interface Pulse {
  amount: number;
  t: number;
}

/** Eased zoom punch: ramps in over `inTime`, eases out over `outTime`; pulses superpose up to the pull-in cap. */
export class PunchZoom {
  value = 0;
  inTime = 0.075;
  outTime = 0.22;
  private pulses: Pulse[] = [];

  punch(amount: number): void {
    if (!(amount > 0)) return;
    const queued = this.pulses.reduce((n, p) => n + p.amount, 0);
    const allowed = Math.max(0, 0.5 - queued);
    if (allowed <= 0) return;
    this.pulses.push({ amount: Math.min(amount, allowed), t: 0 });
  }

  clear(): void {
    this.pulses.length = 0;
    this.value = 0;
  }

  step(dt: number): number {
    if (!(dt > 0)) return this.value;
    let total = 0;
    for (let i = this.pulses.length - 1; i >= 0; i--) {
      const p = this.pulses[i]!;
      p.t += dt;
      if (p.t >= this.inTime + this.outTime) {
        this.pulses.splice(i, 1);
        continue;
      }
      total -= p.amount * this.envelope(p.t);
    }
    this.value = Math.max(-0.5, total);
    return this.value;
  }

  private envelope(t: number): number {
    if (t <= 0) return 0;
    if (t < this.inTime) {
      const x = t / this.inTime;
      return x * x * (3 - 2 * x);
    }
    const x = Math.min(1, (t - this.inTime) / this.outTime);
    return 1 - x * x * (3 - 2 * x);
  }
}
