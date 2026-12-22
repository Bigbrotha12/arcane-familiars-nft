export type Rng = () => number;

export function mulberry32(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function damp(current: number, target: number, time: number, dt: number): number {
  if (time <= 0) return target;
  return current + (target - current) * (1 - Math.exp(-dt / time));
}

export function wrapAngle(a: number): number {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

export function angleDiff(a: number, b: number): number {
  return wrapAngle(a - b);
}

export function yawFromDir(dx: number, dz: number): number {
  return Math.atan2(dx, dz);
}

export function dirFromYaw(yaw: number): { x: number; z: number } {
  let s = Math.sin(yaw);
  if (Math.abs(s) < 1e-9) s = 0;
  let c = Math.cos(yaw);
  if (Math.abs(c) < 1e-9) c = 0;
  return { x: s, z: c };
}

export function dist2(ax: number, az: number, bx: number, bz: number): number {
  const dx = ax - bx;
  const dz = az - bz;
  return dx * dx + dz * dz;
}

export function dist(ax: number, az: number, bx: number, bz: number): number {
  return Math.sqrt(dist2(ax, az, bx, bz));
}

export function pickWeighted<T>(items: readonly T[], weights: readonly number[], rng: Rng): T {
  let total = 0;
  for (let i = 0; i < items.length; i++) total += weights[i];
  let roll = rng() * total;
  for (let i = 0; i < items.length; i++) {
    roll -= weights[i];
    if (roll <= 0) return items[i];
  }
  return items[items.length - 1];
}

export function randRange(rng: Rng, a: number, b: number): number {
  return a + (b - a) * rng();
}

export function approachAngle(current: number, target: number, maxDelta: number): number {
  const d = wrapAngle(target - current);
  if (Math.abs(d) <= maxDelta) return target;
  return wrapAngle(current + Math.sign(d) * maxDelta);
}

export function elementBurst(el: import('../core/contracts.ts').Element): import('../core/contracts.ts').VfxName {
  switch (el) {
    case 'fire':
      return 'fireBurst';
    case 'water':
      return 'waterBurst';
    case 'light':
      return 'lightBurst';
    case 'wind':
      return 'windBurst';
    default:
      return 'earthBurst';
  }
}

export function elementCast(el: import('../core/contracts.ts').Element): import('../core/contracts.ts').SfxName {
  switch (el) {
    case 'fire':
      return 'fireCast';
    case 'water':
      return 'waterCast';
    case 'light':
      return 'lightCast';
    case 'wind':
      return 'windCast';
    default:
      return 'earthSlam';
  }
}
