export class HitStopBudget {
  tokens: number;
  capacity: number;
  refillPerSec: number;
  minGrant: number;

  constructor(capacity = 150, refillPerSec = 200, minGrant = 18) {
    this.capacity = capacity;
    this.refillPerSec = refillPerSec;
    this.minGrant = minGrant;
    this.tokens = capacity;
  }

  reset(): void {
    this.tokens = this.capacity;
  }

  refill(dt: number): void {
    if (!(dt > 0)) return;
    this.tokens = Math.min(this.capacity, this.tokens + this.refillPerSec * Math.min(dt, 0.1));
  }

  consume(ms: number): number {
    if (!(ms > 0)) return 0;
    const granted = Math.min(this.tokens, ms);
    if (granted < this.minGrant) return 0;
    this.tokens -= granted;
    return granted;
  }
}

export interface QueuedImpact {
  dirX: number;
  dirZ: number;
  kick: number;
  shake: number;
  hitStop: number;
}

/** Merges every hit in one simulation step into a single camera/audio impact. */
export class ImpactAccumulator {
  active = false;
  dirX = 0;
  dirZ = 1;
  kick = 0;
  shake = 0;
  hitStop = 0;

  add(dirX: number, dirZ: number, kick: number, shake: number, hitStop: number): void {
    const len = Math.hypot(dirX, dirZ);
    const nx = len > 1e-5 ? dirX / len : 0;
    const nz = len > 1e-5 ? dirZ / len : 1;
    if (!this.active) {
      this.active = true;
      this.dirX = nx;
      this.dirZ = nz;
      this.kick = kick;
      this.shake = shake;
      this.hitStop = hitStop;
      return;
    }
    if (kick > this.kick) {
      this.dirX = nx;
      this.dirZ = nz;
      this.kick = kick;
    }
    if (shake > this.shake) this.shake = shake;
    if (hitStop > this.hitStop) this.hitStop = hitStop;
  }

  take(): QueuedImpact | null {
    if (!this.active) return null;
    const out: QueuedImpact = {
      dirX: this.dirX,
      dirZ: this.dirZ,
      kick: this.kick,
      shake: this.shake,
      hitStop: this.hitStop,
    };
    this.active = false;
    this.kick = 0;
    this.shake = 0;
    this.hitStop = 0;
    return out;
  }
}
