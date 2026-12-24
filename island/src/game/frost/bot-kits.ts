import type { AbilityBotCtx } from '../abilities.ts';
import type { AbilityId } from '../tuning.ts';
import { TUNING } from '../tuning.ts';
import type { EnemyState, HeroState } from '../entities.ts';
import type { Game } from '../sim.ts';
import { FROST_KITS, frostHuddleActive } from './kits.ts';

export function frostKitBotUse(id: AbilityId, ctx: AbilityBotCtx): boolean {
  const { game, hero, target, d, many, bossThreat } = ctx;
  switch (id) {
    case 'snowDouble': {
      const cfg = FROST_KITS.snowDouble;
      return !!target && d >= 1.2 && d <= cfg.usefulRange;
    }
    case 'glitterRun': {
      const cfg = FROST_KITS.glitterRun;
      return !!target && d <= cfg.usefulRange && (many || d <= 3.6);
    }
    case 'silentDive': {
      const cfg = FROST_KITS.silentDive;
      return !!target && d >= 3.0 && d <= cfg.usefulRange;
    }
    case 'blizzardWings': {
      const cfg = FROST_KITS.blizzardWings;
      return !!target && d <= cfg.usefulRange;
    }
    case 'snowball': {
      const cfg = FROST_KITS.snowball;
      return !!target && d >= 2.5 && d <= cfg.usefulRange;
    }
    case 'woollyHuddle': {
      if (frostHuddleActive(game, hero)) return false;
      if (hero.hp < hero.maxHp * 0.65) return true;
      if (many && d <= 4.2) return true;
      return bossThreat && d <= 4.5;
    }
    default:
      return false;
  }
}

export interface FrostThreatOut {
  time: number;
  dirX: number;
  dirZ: number;
  sub: number;
}

/** Telegraphed attacks of the three frost wild familiars, for the bot's dodge check. */
export function frostThreatForEnemy(game: Game, e: EnemyState, hero: HeroState, out: FrostThreatOut): boolean {
  out.time = Infinity;
  out.dirX = 0;
  out.dirZ = 1;
  out.sub = 0;
  const risingOwl = e.wild === 'hushowl' && e.state === 'charge' && e.attackKind === 'dive';
  if (e.state === 'dead' || e.state === 'purified' || (e.graceT > 0 && !risingOwl)) return false;
  if (e.wild === 'glinthare') {
    const G = TUNING.enemies.glinthare;
    if (e.state === 'telegraph' && e.attackKind === 'bound') {
      const dx = hero.x - e.attackX;
      const dz = hero.z - e.attackZ;
      const d = Math.hypot(dx, dz);
      if (d <= G.boundRadius + hero.radius * 0.5 + 0.1) {
        if (d > 1e-4) {
          out.dirX = dx / d;
          out.dirZ = dz / d;
        } else {
          out.dirX = hero.x - e.x || 1;
          out.dirZ = hero.z - e.z;
          const l = Math.hypot(out.dirX, out.dirZ) || 1;
          out.dirX /= l;
          out.dirZ /= l;
        }
        out.time = Math.max(0, e.attackDur - e.attackT);
        return true;
      }
    }
    return false;
  }
  if (e.wild === 'hushowl') {
    const H = TUNING.enemies.hushowl;
    if (e.state === 'telegraph' && e.attackKind === 'dive') {
      const left = Math.max(0, e.attackDur - e.attackT);
      if (e.attackT < Math.max(0, e.attackDur - H.lockTime)) return false;
      const dx = hero.x - e.attackX;
      const dz = hero.z - e.attackZ;
      const d = Math.hypot(dx, dz);
      if (d > H.diveRadius + hero.radius * 0.5 + 0.1) return false;
      out.dirX = dx || 1;
      out.dirZ = dz;
      const l = Math.hypot(out.dirX, out.dirZ) || 1;
      out.dirX /= l;
      out.dirZ /= l;
      out.time = left;
      return true;
    }
    // In the air the shadow chases, locks 0.5 s before landing and stays where the hero was: run away from the owl.
    if (e.state === 'charge' && e.attackKind === 'dive' && e.graceT > 0) {
      out.dirX = hero.x - e.x || 1;
      out.dirZ = hero.z - e.z;
      const l = Math.hypot(out.dirX, out.dirZ) || 1;
      out.dirX /= l;
      out.dirZ /= l;
      out.time = Math.max(0, e.graceT - 0.05);
      return true;
    }
    return false;
  }
  if (e.wild === 'mammoss') {
    const M = TUNING.enemies.mammoss;
    if (e.attackKind !== 'roll') return false;
    if (e.state !== 'telegraph' && e.state !== 'charge') return false;
    const dirX = Math.sin(e.attackDir);
    const dirZ = Math.cos(e.attackDir);
    const rx = hero.x - e.x;
    const rz = hero.z - e.z;
    const along = rx * dirX + rz * dirZ;
    const lateral = Math.abs(rx * dirZ - rz * dirX);
    if (along < -0.3 || along > M.ballLength + 1 || lateral > (M.ballWidth + hero.radius) * 0.5 + 0.45) {
      return false;
    }
    const nx = -dirZ;
    const nz = dirX;
    const side = rx * nx + rz * nz >= 0 ? 1 : -1;
    out.dirX = nx * side;
    out.dirZ = nz * side;
    if (e.state === 'telegraph') {
      out.time = Math.max(0, e.attackDur - e.attackT) + Math.max(0, along) / M.ballSpeed;
    } else {
      out.time = Math.max(0, along - Math.max(0, e.chargeDist)) / M.ballSpeed;
    }
    out.sub = 1;
    return true;
  }
  void game;
  return false;
}
