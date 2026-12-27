import type { Game } from '../sim.ts';
import type { EnemyState, HeroState } from '../entities.ts';
import { TUNING } from '../tuning.ts';
import { dist } from '../util.ts';
import { SECOND_WARDEN } from '../second/tuning.ts';
import { WARDEN_TUNING } from './tuning-enemies.ts';
import { getCaveRule } from './shared.ts';
import { pingwingRings } from './enemies.ts';

export interface CaveThreatOut {
  time: number;
  dirX: number;
  dirZ: number;
  sub: number;
}

function resetOut(out: CaveThreatOut): void {
  out.time = Infinity;
  out.dirX = 0;
  out.dirZ = 1;
  out.sub = 0;
}

function lineThreat(
  px: number,
  pz: number,
  dir: number,
  len: number,
  width: number,
  hx: number,
  hz: number,
  out: CaveThreatOut,
  baseTime: number,
  speed: number
): boolean {
  const dx = Math.sin(dir);
  const dz = Math.cos(dir);
  const rx = hx - px;
  const rz = hz - pz;
  const along = rx * dx + rz * dz;
  const lateral = Math.abs(rx * dz - rz * dx);
  if (along <= -0.5 || along >= len + 0.8 || lateral > width * 0.5 + 0.55) return false;
  const nx = -dz;
  const nz = dx;
  const side = rx * nx + rz * nz >= 0 ? 1 : -1;
  out.dirX = nx * side;
  out.dirZ = nz * side;
  out.time = baseTime + (speed > 0 ? Math.max(0, along) / speed + 0.01 : 0);
  return true;
}

function circleThreat(
  cx: number,
  cz: number,
  radius: number,
  hx: number,
  hz: number,
  out: CaveThreatOut,
  time: number
): boolean {
  const dx = hx - cx;
  const dz = hz - cz;
  const d = Math.hypot(dx, dz);
  if (d > radius + 0.2) return false;
  if (d > 1e-4) {
    out.dirX = dx / d;
    out.dirZ = dz / d;
  } else {
    out.dirX = 1;
    out.dirZ = 0;
  }
  out.time = time;
  return true;
}

function towardPoint(px: number, pz: number, hx: number, hz: number, out: CaveThreatOut): void {
  const dx = px - hx;
  const dz = pz - hz;
  const d = Math.hypot(dx, dz);
  if (d > 1e-4) {
    out.dirX = dx / d;
    out.dirZ = dz / d;
  } else {
    out.dirX = 1;
    out.dirZ = 0;
  }
}

function spikeOffsets(i: number): number {
  const S = WARDEN_TUNING.spikes;
  return (i - (S.count - 1) / 2) * (S.spread / Math.max(1, S.count - 1));
}

export function caveThreatForEnemy(game: Game, e: EnemyState, hero: HeroState, out: CaveThreatOut): boolean {
  resetOut(out);
  if (e.state === 'dead' || e.state === 'purified') return false;
  const wild = e.wild as string;
  if (wild === 'driftshell') {
    const D = TUNING.enemies.driftshell;
    if (e.state === 'telegraph' && e.attackKind === 'spin') {
      const left = Math.max(0, e.attackDur - e.attackT);
      const len = e.chargeMax > 0 ? e.chargeMax : 12;
      if (lineThreat(e.x, e.z, e.attackDir, len, D.spinWidth, hero.x, hero.z, out, left, 0)) return true;
    } else if (e.state === 'charge' && e.attackKind === 'spin') {
      const len = Math.max(1, e.chargeMax - e.chargeDist + 0.8);
      if (lineThreat(e.x, e.z, e.attackDir, len, D.spinWidth, hero.x, hero.z, out, 0, D.spinSpeed)) {
        return true;
      }
    }
    return false;
  }
  if (wild === 'geodig') {
    const G = TUNING.enemies.geodig;
    if (e.state === 'telegraph' && e.attackKind === 'erupt') {
      const left = Math.max(0, e.attackDur - e.attackT);
      if (circleThreat(e.attackX, e.attackZ, G.eruptRadius, hero.x, hero.z, out, left)) return true;
    }
    return false;
  }
  if (wild === 'pingwing') {
    const G = TUNING.enemies.pingwing;
    if (e.state === 'telegraph' && e.attackKind === 'ring') {
      const d = dist(hero.x, hero.z, e.x, e.z);
      if (d <= G.ringRadius + 0.5) {
        const left = Math.max(0, e.attackDur - e.attackT);
        out.time = left + Math.max(0, (d - G.ringWidth * 0.5) / G.ringSpeed);
        out.sub = 1;
        towardPoint(e.x, e.z, hero.x, hero.z, out);
        return true;
      }
    } else if (e.state === 'charge' && e.attackKind === 'ring') {
      const rings = pingwingRings(e);
      if (rings) {
        let bestTime = Infinity;
        let bestSub = 0;
        let bestX = e.x;
        let bestZ = e.z;
        for (let i = 0; i < rings.length; i++) {
          const s = rings[i]!;
          if (!s.alive || s.touched) continue;
          const d = dist(hero.x, hero.z, s.x, s.z);
          if (d > G.ringRadius + 0.5) continue;
          if (s.r > d + G.ringWidth * 0.5 + 0.5) continue;
          let time: number;
          if (s.delay > 0) {
            time = s.delay + Math.max(0, (d - G.ringWidth * 0.5) / G.ringSpeed);
          } else {
            time = Math.max(0, (d - G.ringWidth * 0.5 - s.r) / G.ringSpeed);
          }
          if (time < bestTime) {
            bestTime = time;
            bestSub = i + 1;
            bestX = s.x;
            bestZ = s.z;
          }
        }
        if (bestTime < Infinity) {
          out.time = bestTime;
          out.sub = bestSub;
          towardPoint(bestX, bestZ, hero.x, hero.z, out);
          return true;
        }
      }
    } else if (e.state === 'telegraph' && e.attackKind === 'swoop') {
      const left = Math.max(0, e.attackDur - e.attackT);
      const len = e.chargeMax > 0 ? e.chargeMax : G.swoopLength;
      if (lineThreat(e.x, e.z, e.attackDir, len, G.swoopWidth, hero.x, hero.z, out, left, 0)) return true;
    } else if (e.state === 'charge' && e.attackKind === 'swoop') {
      const len = Math.max(1, (e.chargeMax > 0 ? e.chargeMax : G.swoopLength) - e.chargeDist + 0.8);
      if (lineThreat(e.x, e.z, e.attackDir, len, G.swoopWidth, hero.x, hero.z, out, 0, G.swoopSpeed)) {
        return true;
      }
    }
    return false;
  }
  if (wild === 'caveWarden') {
    const W = WARDEN_TUNING;
    if (e.state === 'phase' && e.isBoss && !(e as import('../entities.ts').BossState).phaseShockDone) {
      const left = Math.max(0, e.attackDur - e.attackT);
      if (circleThreat(e.x, e.z, W.transitionShockRadius, hero.x, hero.z, out, left)) return true;
      return false;
    }
    if (e.state === 'telegraph') {
      if (e.attackKind === 'roll') {
        const left = Math.max(0, e.attackDur - e.attackT);
        const len = e.chargeMax > 0 ? e.chargeMax : 16;
        if (lineThreat(e.x, e.z, e.attackDir, len, W.roll.width, hero.x, hero.z, out, left, 0)) return true;
      } else if (e.attackKind === 'tailSlam') {
        const left = Math.max(0, e.attackDur - e.attackT);
        if (circleThreat(e.x, e.z, W.tailSlam.radius, hero.x, hero.z, out, left)) return true;
      } else if (e.attackKind === 'snuff') {
        const left = Math.max(0, e.attackDur - e.attackT);
        for (const c of getCaveRule(game)?.crystals ?? []) {
          if (c.lit <= 0) continue;
          if (circleThreat(c.x, c.z, SECOND_WARDEN.snuff.radius, hero.x, hero.z, out, left)) return true;
        }
      } else if (e.attackKind === 'spikes') {
        const S = W.spikes;
        const rx = hero.x - e.x;
        const rz = hero.z - e.z;
        for (let i = 0; i < S.count; i++) {
          const dir = e.attackDir + spikeOffsets(i);
          const dx = Math.sin(dir);
          const dz = Math.cos(dir);
          const along = rx * dx + rz * dz;
          const lateral = Math.abs(rx * dz - rz * dx);
          if (along > -0.2 && along <= S.length + 0.5 && lateral <= S.width * 0.5 + 0.55) {
            const nx = -dz;
            const nz = dx;
            const side = rx * nx + rz * nz >= 0 ? 1 : -1;
            out.dirX = nx * side;
            out.dirZ = nz * side;
            out.time = Math.max(0, e.attackDur - e.attackT);
            return true;
          }
        }
      }
      return false;
    }
    if (e.state === 'charge' && e.attackKind === 'roll') {
      const speed = W.roll.speed * ((e as import('../entities.ts').BossState).phase === 3 ? W.phase3SpeedFactor : 1);
      const len = Math.max(1, (e.chargeMax > 0 ? e.chargeMax : 20) - e.chargeDist + 1);
      if (lineThreat(e.x, e.z, e.attackDir, len, W.roll.width, hero.x, hero.z, out, 0, speed)) return true;
    }
    return false;
  }
  return false;
}

export interface CrystalTargetOut {
  x: number;
  z: number;
}

export function caveCrystalTarget(game: Game, hero: HeroState, radius: number, out: CrystalTargetOut): boolean {
  const rule = getCaveRule(game);
  const fn = rule?.unlitCrystalNear;
  if (!fn) return false;
  const res: unknown = fn.call(rule, hero.x, hero.z, radius);
  if (!res) return false;
  if (Array.isArray(res)) {
    for (const item of res) {
      if (item && typeof item === 'object') {
        const p = item as { x?: unknown; z?: unknown };
        if (typeof p.x === 'number' && typeof p.z === 'number') {
          out.x = p.x;
          out.z = p.z;
          return true;
        }
      }
    }
    return false;
  }
  if (typeof res === 'object') {
    const p = res as { x?: unknown; z?: unknown };
    if (typeof p.x === 'number' && typeof p.z === 'number') {
      out.x = p.x;
      out.z = p.z;
      return true;
    }
  }
  return false;
}
