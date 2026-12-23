import type { AbilityBotCtx } from '../abilities.ts';
import type { AbilityId } from '../tuning.ts';
import { TUNING } from '../tuning.ts';
import type { Game } from '../sim.ts';
import type { EnemyState, HeroState } from '../entities.ts';
import { EMBER_KITS, activeBoilOverCount, hasActiveBasaltHide, hasActiveCinderCloak } from './kits.ts';

export function emberKitBotUse(id: AbilityId, ctx: AbilityBotCtx): boolean {
  const { game, hero, target, d, bossThreat, many } = ctx;
  switch (id) {
    case 'foxfireTrio': {
      const cfg = EMBER_KITS.foxfireTrio;
      return !!target && d >= cfg.botMin && d <= cfg.botMax;
    }
    case 'cinderCloak': {
      const cfg = EMBER_KITS.cinderCloak;
      if (hasActiveCinderCloak(game)) return false;
      if (hero.hp < hero.maxHp * cfg.botHpFrac) return true;
      if (many && d <= cfg.botNear) return true;
      if (!!target && d <= cfg.botNear) return true;
      return bossThreat && d <= cfg.botNear + 1;
    }
    case 'tuskRush': {
      const cfg = EMBER_KITS.tuskRush;
      if (hero.dashT > 0) return false;
      return !!target && d >= cfg.botMin && d <= cfg.botMax;
    }
    case 'basaltHide': {
      const cfg = EMBER_KITS.basaltHide;
      if (hasActiveBasaltHide(game, hero)) return false;
      if (hero.hp < hero.maxHp * cfg.botHpFrac) return true;
      if (many && d <= cfg.radius + 0.5) return true;
      if (bossThreat && d <= cfg.radius + 0.8) return true;
      return !!target && d <= cfg.radius - 1.7;
    }
    case 'bigHop': {
      const cfg = EMBER_KITS.bigHop;
      if (hero.leapDur > 0) return false;
      return !!target && d >= cfg.botMin && d <= cfg.botMax;
    }
    case 'boilOver': {
      const cfg = EMBER_KITS.boilOver;
      if (activeBoilOverCount(game) > 0) return false;
      return !!target && d <= cfg.botRange;
    }
    default:
      return false;
  }
}

export interface EmberThreatOut {
  time: number;
  dirX: number;
  dirZ: number;
  sub: number;
}

function nrm(x: number, z: number): { x: number; z: number } {
  const l = Math.hypot(x, z) || 1;
  return { x: x / l, z: z / l };
}

/** Telegraph and charge shapes of the three ember wild familiars, for the bot's dodge check. */
export function emberThreatForEnemy(game: Game, e: EnemyState, hero: HeroState, out: EmberThreatOut): boolean {
  out.time = Infinity;
  out.dirX = 0;
  out.dirZ = 1;
  out.sub = 0;
  if (e.graceT > 0 || e.state === 'dead' || e.state === 'purified') return false;
  if (e.state === 'telegraph') {
    const left = Math.max(0, e.attackDur - e.attackT);
    if (e.wild === 'foxfire' && e.attackKind === 'lob') {
      const F = TUNING.enemies.foxfire;
      const dx = hero.x - e.attackX;
      const dz = hero.z - e.attackZ;
      if (Math.hypot(dx, dz) <= F.lobRadius + hero.radius * 0.5 + 0.1) {
        const away = nrm(dx || hero.x - e.x, dz || hero.z - e.z);
        out.time = left;
        out.dirX = away.x;
        out.dirZ = away.z;
        return true;
      }
    } else if (e.wild === 'basaltusk' && e.attackKind === 'charge') {
      const B = TUNING.enemies.basaltusk;
      const dirX = Math.sin(e.attackDir);
      const dirZ = Math.cos(e.attackDir);
      const rx = hero.x - e.x;
      const rz = hero.z - e.z;
      const along = rx * dirX + rz * dirZ;
      const lateral = Math.abs(rx * dirZ - rz * dirX);
      if (along > -0.3 && along < B.chargeLength + 1 && lateral <= B.chargeWidth * 0.5 + hero.radius + 0.45) {
        const nx = -dirZ;
        const nz = dirX;
        const side = rx * nx + rz * nz >= 0 ? 1 : -1;
        out.time = left;
        out.dirX = nx * side;
        out.dirZ = nz * side;
        return true;
      }
    } else if (e.wild === 'kettletoad' && e.attackKind === 'swell') {
      const K = TUNING.enemies.kettletoad;
      const dx = hero.x - e.x;
      const dz = hero.z - e.z;
      const d = Math.hypot(dx, dz);
      const inner = Math.max(0, K.ringRadius - K.ringWidth * 0.5 - hero.radius * 0.5);
      const outer = K.ringRadius + K.ringWidth * 0.5 + hero.radius * 0.5;
      if (d >= inner - 0.15 && d <= outer + 0.15) {
        const inward = d < K.ringRadius;
        const dir = nrm(dx || 1, dz || 0);
        out.time = left;
        out.dirX = inward ? -dir.x : dir.x;
        out.dirZ = inward ? -dir.z : dir.z;
        return true;
      }
    }
    return false;
  }
  if (e.state === 'charge' && e.wild === 'basaltusk') {
    const B = TUNING.enemies.basaltusk;
    const dirX = Math.sin(e.attackDir);
    const dirZ = Math.cos(e.attackDir);
    const rx = hero.x - e.x;
    const rz = hero.z - e.z;
    const along = rx * dirX + rz * dirZ;
    const lateral = Math.abs(rx * dirZ - rz * dirX);
    if (along > -0.5 && along < 11 && lateral <= B.chargeWidth * 0.5 + hero.radius + 0.45) {
      const nx = -dirZ;
      const nz = dirX;
      const side = rx * nx + rz * nz >= 0 ? 1 : -1;
      out.time = Math.max(0, along) / B.chargeSpeed;
      out.dirX = nx * side;
      out.dirZ = nz * side;
      out.sub = 1;
      return true;
    }
  }
  void game;
  return false;
}
