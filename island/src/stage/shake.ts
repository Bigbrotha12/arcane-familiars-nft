export interface ShakeOffset {
  x: number;
  y: number;
  z: number;
  roll: number;
}

function hash1(n: number): number {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

function fade(t: number): number {
  return t * t * t * (t * (t * 6 - 15) + 10);
}

/** Smooth 1D gradient noise in [-1, 1]; continuous first derivative. */
export function smoothNoise1(x: number): number {
  const i = Math.floor(x);
  const f = x - i;
  const a = hash1(i) * 2 - 1;
  const b = hash1(i + 1) * 2 - 1;
  const t = fade(f);
  // Cubic Hermite between neighbouring hashes with zero-ish tangents.
  const g0 = (hash1(i + 0.37) * 2 - 1) * 0.5;
  const g1 = (hash1(i + 1.37) * 2 - 1) * 0.5;
  const m0 = (b - a) * 0.5 + g0;
  const m1 = (b - a) * 0.5 + g1;
  const t2 = t * t;
  const t3 = t2 * t;
  return (2 * t3 - 3 * t2 + 1) * a + (t3 - 2 * t2 + t) * m0 + (-2 * t3 + 3 * t2) * b + (t3 - t2) * m1;
}

/** Trauma-based camera shake. Magnitude is trauma squared. */
export class Shake {
  trauma = 0;
  time = 0;
  decay = 1.6;
  frequency = 26;

  add(strength: number): void {
    if (!(strength > 0)) return;
    this.trauma = Math.min(1, this.trauma + strength);
  }

  clear(): void {
    this.trauma = 0;
  }

  get amount(): number {
    return this.trauma * this.trauma;
  }

  step(dt: number): void {
    if (!(dt > 0)) return;
    this.time += dt;
    this.trauma = Math.max(0, this.trauma - this.decay * dt);
  }

  sample(out: ShakeOffset): ShakeOffset {
    const a = this.amount;
    if (a <= 0) {
      out.x = 0;
      out.y = 0;
      out.z = 0;
      out.roll = 0;
      return out;
    }
    const t = this.time * this.frequency;
    out.x = a * 0.62 * smoothNoise1(t + 13.17);
    out.y = a * 0.38 * smoothNoise1(t + 57.91);
    out.z = a * 0.62 * smoothNoise1(t + 101.33);
    out.roll = a * 0.055 * smoothNoise1(t + 149.77);
    return out;
  }
}
