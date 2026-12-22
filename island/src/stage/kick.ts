/** Ground z projects ~1.34x less to pixels than x at the game camera pitch. */
export const KICK_Z_SCALE = 1.34;

/** Short directional camera shove that springs back in about 0.2 s. */
export class Kick {
  x = 0;
  z = 0;
  vx = 0;
  vz = 0;
  omega = 20;
  static IMPULSE = 25;
  static MAX_SPEED = 32;
  static MAX_OFFSET = 0.62;

  add(dirX: number, dirZ: number, strength: number): void {
    const s = Math.max(0, Math.min(1, Number.isFinite(strength) ? strength : 0));
    if (s <= 0) return;
    const len = Math.hypot(dirX, dirZ);
    if (len < 1e-5) return;
    const imp = Kick.IMPULSE * s;
    this.vx += (dirX / len) * imp;
    this.vz += (dirZ / len) * imp;
    const speed = Math.hypot(this.vx, this.vz);
    if (speed > Kick.MAX_SPEED) {
      this.vx *= Kick.MAX_SPEED / speed;
      this.vz *= Kick.MAX_SPEED / speed;
    }
    const off = Math.hypot(this.x, this.z);
    if (off > Kick.MAX_OFFSET) {
      this.x *= Kick.MAX_OFFSET / off;
      this.z *= Kick.MAX_OFFSET / off;
    }
  }

  clear(): void {
    this.x = 0;
    this.z = 0;
    this.vx = 0;
    this.vz = 0;
  }

  step(dt: number): void {
    if (!(dt > 0)) return;
    let rem = Math.min(dt, 0.05);
    const omega = this.omega;
    while (rem > 0) {
      const h = Math.min(rem, 1 / 120);
      this.vx += (-2 * omega * this.vx - omega * omega * this.x) * h;
      this.vz += (-2 * omega * this.vz - omega * omega * this.z) * h;
      this.x += this.vx * h;
      this.z += this.vz * h;
      rem -= h;
    }
    if (Math.abs(this.x) < 1e-4 && Math.abs(this.z) < 1e-4 && Math.abs(this.vx) < 1e-3 && Math.abs(this.vz) < 1e-3) {
      this.x = 0;
      this.z = 0;
      this.vx = 0;
      this.vz = 0;
    }
  }
}
