/** Critically damped scalar spring (exact Unity SmoothDamp-style solution). */
export class Spring {
  value = 0;
  velocity = 0;

  snap(v: number): void {
    this.value = v;
    this.velocity = 0;
  }

  update(target: number, dt: number, smoothTime = 0.22): number {
    if (dt <= 0) return this.value;
    const omega = 2 / Math.max(1e-4, smoothTime);
    const x = omega * dt;
    const exp = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
    const change = this.value - target;
    const temp = (this.velocity + omega * change) * dt;
    this.velocity = (this.velocity - omega * temp) * exp;
    this.value = target + (change + temp) * exp;
    return this.value;
  }
}
