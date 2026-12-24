import type { PlayableId } from '../core/contracts.ts';
import type { AimProp } from './stages/types.ts';
import { PLAYABLES } from './tuning.ts';
import { ABILITY_DEFS } from './abilities.ts';
import type { AbilitySlot } from './tuning.ts';
import { angleDiff, wrapAngle, yawFromDir } from './util.ts';

export interface AimPoint {
  id: number;
  x: number;
  z: number;
  radius: number;
}

export interface Targetable extends AimPoint {
  state: string;
  graceT: number;
  wavering: boolean;
}

export interface SoftLockOptions {
  heroX: number;
  heroZ: number;
  preferredYaw: number;
  moving: boolean;
  range: number;
  currentId?: number;
  /** Foes failing this are only picked when no other is in range. */
  clearShot?: (e: AimPoint) => boolean;
  /** Stage rule preference added to the score; negative prefers a foe. */
  enemyBias?: (e: Targetable) => number;
}

export function isTargetable(e: Targetable): boolean {
  return e.state !== 'dead' && e.state !== 'purified' && e.state !== 'spawn' && e.graceT <= 0;
}

export function preferredYawOf(heroYaw: number, moveX: number, moveZ: number): { yaw: number; moving: boolean } {
  const l = Math.hypot(moveX, moveZ);
  if (l > 1e-4) return { yaw: yawFromDir(moveX, moveZ), moving: true };
  return { yaw: heroYaw, moving: false };
}

/** Larger than any score within range. */
const BLOCKED_PENALTY = 100;

function scoreTarget(e: AimPoint, o: SoftLockOptions, bias = 0): number {
  const dx = e.x - o.heroX;
  const dz = e.z - o.heroZ;
  const d = Math.hypot(dx, dz);
  const ang = Math.abs(angleDiff(yawFromDir(dx, dz), o.preferredYaw));
  const angleWeight = o.moving ? 2.4 : 0;
  const bonus = o.currentId !== undefined && e.id === o.currentId ? 0.65 : 0;
  return d + angleWeight * ang - bonus + bias;
}

function scoreProp(p: AimProp, o: SoftLockOptions): number {
  const dx = p.x - o.heroX;
  const dz = p.z - o.heroZ;
  const d = Math.hypot(dx, dz);
  const ang = Math.abs(angleDiff(yawFromDir(dx, dz), o.preferredYaw));
  const angleWeight = o.moving ? 2.4 : 0;
  const bonus = o.currentId !== undefined && p.id === o.currentId ? 0.65 : 0;
  return d + p.reluctance + angleWeight * ang - bonus;
}

export function pickSoftLockTarget<T extends Targetable>(
  enemies: readonly T[],
  o: SoftLockOptions,
  props: readonly AimProp[] = []
): T | AimProp | null {
  const inRange = (e: T): boolean => isTargetable(e) && Math.hypot(e.x - o.heroX, e.z - o.heroZ) <= o.range + e.radius;
  let best: T | AimProp | null = null;
  let bestScore = Infinity;
  let foundEnemy = false;
  for (const e of enemies) {
    if (!inRange(e) || e.wavering) continue;
    const bias = o.enemyBias ? o.enemyBias(e) : 0;
    const s = scoreTarget(e, o, bias) + (o.clearShot && !o.clearShot(e) ? BLOCKED_PENALTY : 0);
    if (s < bestScore) {
      bestScore = s;
      best = e;
      foundEnemy = true;
    }
  }
  if (!foundEnemy) {
    for (const e of enemies) {
      if (!inRange(e)) continue;
      const bias = o.enemyBias ? o.enemyBias(e) : 0;
      const s = scoreTarget(e, o, bias);
      if (s < bestScore) {
        bestScore = s;
        best = e;
      }
    }
  }
  if (props.length > 0) {
    for (const p of props) {
      const d = Math.hypot(p.x - o.heroX, p.z - o.heroZ);
      if (d > o.range + p.radius) continue;
      const s = scoreProp(p, o) + (o.clearShot && !o.clearShot(p) ? BLOCKED_PENALTY : 0);
      if (s < bestScore) {
        bestScore = s;
        best = p;
      }
    }
  }
  return best;
}

/** The foe the player is pointing at, or null. Never returns one outside the cone. */
export function pickFacingTarget<T extends Targetable>(
  enemies: readonly T[],
  heroX: number,
  heroZ: number,
  yaw: number,
  cone: number,
  range: number,
  props: readonly AimProp[] = [],
  bias?: (e: Targetable) => number
): T | AimProp | null {
  let best: T | AimProp | null = null;
  let bestScore = Infinity;
  for (const e of enemies) {
    if (!isTargetable(e)) continue;
    const dx = e.x - heroX;
    const dz = e.z - heroZ;
    const d = Math.hypot(dx, dz);
    if (d > range + e.radius) continue;
    const ang = Math.abs(angleDiff(yawFromDir(dx, dz), yaw));
    if (ang > cone + Math.atan2(e.radius, Math.max(d, 0.01))) continue;
    const score = d + 6 * ang + (bias ? bias(e) : 0);
    if (score < bestScore) {
      bestScore = score;
      best = e;
    }
  }
  for (const p of props) {
    const dx = p.x - heroX;
    const dz = p.z - heroZ;
    const d = Math.hypot(dx, dz);
    if (d > range + p.radius) continue;
    const ang = Math.abs(angleDiff(yawFromDir(dx, dz), yaw));
    if (ang > cone + Math.atan2(p.radius, Math.max(d, 0.01))) continue;
    const score = d + 6 * ang + p.reluctance;
    if (score < bestScore) {
      bestScore = score;
      best = p;
    }
  }
  return best;
}

export function attackUsefulRange(heroId: PlayableId, step: number): number {
  const def = PLAYABLES[heroId];
  if (def.bolt) return def.bolt.range;
  if (def.darts) return def.darts.range + 0.9;
  const combo = def.combo;
  const cfg = combo[((step % combo.length) + combo.length) % combo.length]!;
  return cfg.range + cfg.lunge + 0.9;
}

export function abilityUsefulRange(heroId: PlayableId, slot: AbilitySlot): number {
  const def = PLAYABLES[heroId];
  return ABILITY_DEFS[slot === 'q' ? def.qId : def.eId].usefulRange;
}

export function pickAutoAimTarget<T extends Targetable>(
  enemies: readonly T[],
  heroX: number,
  heroZ: number,
  heroYaw: number,
  moveX: number,
  moveZ: number,
  range: number,
  currentId = -1
): { target: T | AimProp | null; preferredYaw: number; moving: boolean } {
  const pref = preferredYawOf(heroYaw, moveX, moveZ);
  const target = pickSoftLockTarget(enemies, {
    heroX,
    heroZ,
    preferredYaw: pref.yaw,
    moving: pref.moving,
    range,
    currentId,
  });
  return { target, preferredYaw: pref.yaw, moving: pref.moving };
}

export interface Dir2 {
  x: number;
  z: number;
}

export function dirTowardTarget(
  heroX: number,
  heroZ: number,
  target: { x: number; z: number } | null,
  preferredYaw: number
): Dir2 {
  if (target) {
    const dx = target.x - heroX;
    const dz = target.z - heroZ;
    const l = Math.hypot(dx, dz);
    if (l > 1e-4) return { x: dx / l, z: dz / l };
  }
  return { x: Math.sin(preferredYaw), z: Math.cos(preferredYaw) };
}

export function leapLanding(
  heroX: number,
  heroZ: number,
  maxRange: number,
  target: { x: number; z: number } | null,
  preferredYaw: number,
  ahead = 4.5
): Dir2 {
  if (target) {
    const dx = target.x - heroX;
    const dz = target.z - heroZ;
    const d = Math.hypot(dx, dz);
    if (d > 1e-4) {
      const step = Math.min(maxRange, d);
      return { x: heroX + (dx / d) * step, z: heroZ + (dz / d) * step };
    }
  }
  const step = Math.max(0.5, Math.min(ahead, maxRange));
  return { x: heroX + Math.sin(preferredYaw) * step, z: heroZ + Math.cos(preferredYaw) * step };
}

export function autoDodgeDirection(
  heroX: number,
  heroZ: number,
  target: { x: number; z: number } | null,
  facingYaw: number,
  moveX: number,
  moveZ: number
): Dir2 {
  const l = Math.hypot(moveX, moveZ);
  if (l > 1e-4) return { x: moveX / l, z: moveZ / l };
  if (target) {
    const dx = heroX - target.x;
    const dz = heroZ - target.z;
    const d = Math.hypot(dx, dz);
    if (d > 1e-4) return { x: dx / d, z: dz / d };
  }
  return { x: Math.sin(facingYaw), z: Math.cos(facingYaw) };
}

export function facingYaw(current: number, moveX: number, moveZ: number): number {
  return Math.hypot(moveX, moveZ) > 1e-4 ? wrapAngle(yawFromDir(moveX, moveZ)) : current;
}
