import { Vector3 } from 'three';
import type { Element, SfxName } from '../core/contracts.ts';
import type { Game } from './sim.ts';
import type { EnemyState, HeroState, InputFrame } from './entities.ts';
import { setAnim } from './entities.ts';
import { TUNING } from './tuning.ts';
import type { AbilityId } from './tuning.ts';
import { cancelEnemyAttack, damageEnemy, sfx } from './combat.ts';
import { dirTowardTarget, leapLanding } from './targeting.ts';
import { clamp, dist, elementBurst, lerp, yawFromDir } from './util.ts';
import {
  CAVE_KITS,
  castBurrow,
  castShellSpin,
  castSonar,
  castSwoop,
  castTidalShell,
  isBurrowLocked,
  plantGeode,
  updateBurrow,
  updateShellSpin,
  updateSwoop,
} from './caves/kits.ts';
import { caveKitBotUse } from './caves/bot-kits.ts';

export interface AbilityCastCtx {
  frame: InputFrame;
  aimX: number;
  aimZ: number;
  target: EnemyState | null;
  auto: boolean;
  prefYaw: number;
}

export interface AbilityBotCtx {
  game: Game;
  hero: HeroState;
  target: EnemyState | null;
  d: number;
  bossThreat: boolean;
  many: boolean;
}

export interface AbilityDef {
  id: AbilityId;
  name: string;
  slot: 'q' | 'e';
  cooldown: number;
  /** Useful soft-lock range; 0 means self-centred or aimed without a target lock. */
  usefulRange: number;
  icon: string;
  cast: (game: Game, hero: HeroState, ctx: AbilityCastCtx) => boolean;
  update?: (game: Game, hero: HeroState, dt: number, frame?: InputFrame) => void;
  botUse?: (ctx: AbilityBotCtx) => boolean;
}

function clampToRange(fromX: number, fromZ: number, tx: number, tz: number, range: number): { x: number; z: number } {
  const dx = tx - fromX;
  const dz = tz - fromZ;
  const d = Math.hypot(dx, dz);
  if (d <= range || d < 1e-4) return { x: tx, z: tz };
  return { x: fromX + (dx / d) * range, z: fromZ + (dz / d) * range };
}

function castPoint(
  game: Game,
  hero: HeroState,
  ctx: AbilityCastCtx,
  range: number,
  ahead: number
): { x: number; z: number } {
  let tx: number;
  let tz: number;
  if (ctx.target) {
    tx = ctx.target.x;
    tz = ctx.target.z;
  } else if (!ctx.auto && ctx.frame) {
    const dx = ctx.frame.cursorX - hero.x;
    const dz = ctx.frame.cursorZ - hero.z;
    const d = Math.hypot(dx, dz);
    if (Number.isFinite(d) && d > 0.5) {
      tx = ctx.frame.cursorX;
      tz = ctx.frame.cursorZ;
    } else {
      const step = Math.min(range, ahead);
      tx = hero.x + ctx.aimX * step;
      tz = hero.z + ctx.aimZ * step;
    }
  } else {
    const step = Math.min(range, ahead);
    tx = hero.x + ctx.aimX * step;
    tz = hero.z + ctx.aimZ * step;
  }
  const p = clampToRange(hero.x, hero.z, tx, tz, range);
  game.moveEntity(hero.x, hero.z, p.x - hero.x, p.z - hero.z, hero.radius);
  return { x: game.moveResX, z: game.moveResZ };
}

function nearestEnemy(game: Game, hero: HeroState, maxDist = 99): EnemyState | null {
  let best: EnemyState | null = null;
  let bestD = maxDist;
  for (const e of game.enemies) {
    if (e.state === 'dead' || e.state === 'purified' || e.state === 'spawn' || e.graceT > 0) continue;
    const d = dist(e.x, e.z, hero.x, hero.z);
    if (d < bestD) {
      bestD = d;
      best = e;
    }
  }
  return best;
}

function launchLeap(
  game: Game,
  hero: HeroState,
  ctx: AbilityCastCtx,
  kind: 'cometDive' | 'cloverLeap',
  range: number,
  airtime: number,
  cooldown: number,
  ahead: number,
  castSound: SfxName
): boolean {
  let tx: number;
  let tz: number;
  if (ctx.auto) {
    const land = leapLanding(hero.x, hero.z, range, ctx.target, ctx.prefYaw, ahead);
    tx = land.x;
    tz = land.z;
  } else {
    tx = ctx.frame.cursorX;
    tz = ctx.frame.cursorZ;
    const dx = tx - hero.x;
    const dz = tz - hero.z;
    const d = Math.hypot(dx, dz);
    if (!Number.isFinite(d) || d < 0.01) {
      tx = hero.x + ctx.aimX * range;
      tz = hero.z + ctx.aimZ * range;
    } else {
      const clamped = Math.min(range, d);
      tx = hero.x + (dx / d) * clamped;
      tz = hero.z + (dz / d) * clamped;
    }
  }
  game.moveEntity(hero.x, hero.z, tx - hero.x, tz - hero.z, hero.radius);
  tx = game.moveResX;
  tz = game.moveResZ;
  hero.cooldowns.q = cooldown;
  hero.attacking = false;
  hero.leapKind = kind;
  hero.leapT = 0;
  hero.leapDur = airtime;
  hero.leapStartX = hero.x;
  hero.leapStartZ = hero.z;
  hero.leapTargetX = tx;
  hero.leapTargetZ = tz;
  hero.vx = 0;
  hero.vz = 0;
  setAnim(hero.anim, 'leap', airtime);
  sfx(game, castSound, hero.x, hero.z, 0.85);
  game.vfx.burst(
    elementBurst(hero.element),
    { x: hero.x, y: game.world.heightAt(hero.x, hero.z) + 0.5, z: hero.z } as never,
    { scale: 0.4 }
  );
  return true;
}

const cinderDash: AbilityDef = {
  id: 'cinderDash',
  name: 'Cinder Dash',
  slot: 'q',
  cooldown: TUNING.abilities.cinderDash.cooldown,
  usefulRange: 6.9,
  icon: 'dash',
  cast(game, hero, ctx) {
    const ab = TUNING.abilities.cinderDash;
    hero.cooldowns.q = ab.cooldown;
    hero.dashKind = 'cinderDash';
    hero.dashT = ab.duration;
    hero.dashDirX = ctx.aimX;
    hero.dashDirZ = ctx.aimZ;
    hero.dashIgniteT = 0;
    hero.dashHits.clear();
    hero.attacking = false;
    hero.vx = 0;
    hero.vz = 0;
    hero.invuln = Math.max(hero.invuln, ab.invuln);
    hero.yaw = yawFromDir(ctx.aimX, ctx.aimZ);
    setAnim(hero.anim, 'charge', ab.duration);
    sfx(game, 'fireCast', hero.x, hero.z, 0.85);
    game.vfx.burst('fireBurst', { x: hero.x, y: game.world.heightAt(hero.x, hero.z) + 0.5, z: hero.z } as never, {
      scale: 0.4,
    });
    return true;
  },
  update: updateCinderDash,
  botUse: ({ d }) => d <= 6.0 && d >= 1.0,
};

function updateCinderDash(game: Game, hero: HeroState, dt: number): void {
  const cfg = TUNING.abilities.cinderDash;
  hero.dashT -= dt;
  game.moveEntity(hero.x, hero.z, hero.dashDirX * cfg.speed * dt, hero.dashDirZ * cfg.speed * dt, hero.radius);
  hero.x = game.moveResX;
  hero.z = game.moveResZ;
  hero.y = 0;
  game.abilityArea(hero.x, hero.z, cfg.radius, 'fire');
  hero.dashIgniteT -= dt;
  if (hero.dashIgniteT <= 0) {
    hero.dashIgniteT = 0.045;
    game.igniteFire(hero.x, hero.z, cfg.fireRadius);
    game.vfx.burst('dashTrail', { x: hero.x, y: game.world.heightAt(hero.x, hero.z) + 0.35, z: hero.z } as never, {
      color: 0xf97316,
    });
  }
  for (const e of game.enemies.slice()) {
    if (e.state === 'dead' || e.graceT > 0 || hero.dashHits.has(e.id)) continue;
    if (dist(e.x, e.z, hero.x, hero.z) <= cfg.radius + e.radius) {
      hero.dashHits.add(e.id);
      const dx = e.x - hero.x;
      const dz = e.z - hero.z;
      const l = Math.hypot(dx, dz) || 1;
      damageEnemy(game, e, cfg.damage, 'fire', 'ability', {
        heroHit: true,
        heavy: true,
        knockback: cfg.knockback,
        dirX: dx / l,
        dirZ: dz / l,
      });
    }
  }
  game.damageCrystalsAt(hero.x, hero.z, cfg.radius + 0.3, cfg.damage * 0.6);
  if (hero.dashT <= 0) {
    hero.dashT = 0;
    hero.dashKind = null;
    if (hero.anim.name === 'charge') {
      hero.anim.name = null;
      hero.anim.seq++;
    }
  }
}

const blazeRing: AbilityDef = {
  id: 'blazeRing',
  name: 'Blaze Ring',
  slot: 'e',
  cooldown: TUNING.abilities.blazeRing.cooldown,
  usefulRange: 5.2,
  icon: 'ring',
  cast(game, hero) {
    const ab = TUNING.abilities.blazeRing;
    hero.cooldowns.e = ab.cooldown;
    hero.attacking = false;
    hero.castKind = 'blazeRing';
    hero.castT = 0;
    hero.vx = 0;
    hero.vz = 0;
    setAnim(hero.anim, 'cast', ab.windup);
    game.beginAbilityTelegraph(
      { kind: 'circle', x: hero.x, z: hero.z, radius: ab.radius },
      false,
      game.elementColor('fire')
    );
    sfx(game, 'fireCast', hero.x, hero.z, 0.8, 0.9);
    return true;
  },
  update: updateBlazeRing,
  botUse: ({ d }) => d <= 5.2,
};

function updateBlazeRing(game: Game, hero: HeroState, dt: number): void {
  const cfg = TUNING.abilities.blazeRing;
  hero.castT += dt;
  game.updateAbilityTelegraph(hero.castT / cfg.windup);
  if (hero.castT >= cfg.windup) {
    hero.castKind = null;
    hero.castT = 0;
    hero.anim.name = null;
    hero.anim.seq++;
    game.endAbilityTelegraph();
    const cx = hero.x;
    const cz = hero.z;
    game.vfx.burst('fireBurst', { x: cx, y: game.world.heightAt(cx, cz) + 0.3, z: cz } as never, {
      radius: cfg.radius,
    });
    sfx(game, 'fireBurst', cx, cz, 0.9);
    game.shake(0.3);
    game.abilityArea(cx, cz, cfg.radius, 'fire');
    game.igniteFire(cx, cz, cfg.radius);
    game.damageCrystalsAt(cx, cz, cfg.radius, cfg.damage);
    const list = game.enemies.slice();
    for (const e of list) {
      if (e.state === 'dead' || e.graceT > 0) continue;
      if (dist(e.x, e.z, cx, cz) <= cfg.radius + e.radius) {
        const dx = e.x - cx;
        const dz = e.z - cz;
        const l = Math.hypot(dx, dz) || 1;
        damageEnemy(game, e, cfg.damage, 'fire', 'ability', {
          heroHit: true,
          heavy: true,
          knockback: cfg.knockback,
          dirX: dx / l,
          dirZ: dz / l,
        });
        if ((e.state as string) !== 'dead') {
          e.burnT = Math.max(e.burnT, cfg.burnDur);
          e.burnDps = Math.max(e.burnDps, cfg.burnDps);
        }
      }
    }
    if (game.boons.has('hearth')) {
      game.boonProc('hearth');
      const outer = TUNING.boons.hearthRingOuter;
      const inner = TUNING.boons.hearthRingInner;
      const mid = (outer + inner) * 0.5;
      const rad = (outer - inner) * 0.5 + 0.9;
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2;
        game.igniteFire(cx + Math.sin(a) * mid, cz + Math.cos(a) * mid, rad);
      }
    }
  }
}

const cometDive: AbilityDef = {
  id: 'cometDive',
  name: 'Comet Dive',
  slot: 'q',
  cooldown: TUNING.abilities.cometDive.cooldown,
  usefulRange: TUNING.abilities.cometDive.range,
  icon: 'dive',
  cast(game, hero, ctx) {
    const ab = TUNING.abilities.cometDive;
    return launchLeap(game, hero, ctx, 'cometDive', ab.range, ab.airtime, ab.cooldown, 4.5, 'lightCast');
  },
  update: updateCometDive,
  botUse: ({ d }) => d <= 8.6 && d >= 1.3,
};

function updateCometDive(game: Game, hero: HeroState, dt: number): void {
  const ab = TUNING.abilities.cometDive;
  hero.leapT += dt;
  const k = clamp(hero.leapT / hero.leapDur, 0, 1);
  hero.x = lerp(hero.leapStartX, hero.leapTargetX, k);
  hero.z = lerp(hero.leapStartZ, hero.leapTargetZ, k);
  hero.y = Math.sin(k * Math.PI) * ab.height;
  if (k >= 1) {
    hero.leapDur = 0;
    hero.leapT = 0;
    hero.leapKind = null;
    hero.y = 0;
    hero.x = hero.leapTargetX;
    hero.z = hero.leapTargetZ;
    if (hero.anim.name === 'leap') {
      hero.anim.name = null;
      hero.anim.seq++;
    }
    game.vfx.burst('landing', { x: hero.x, y: game.world.heightAt(hero.x, hero.z) + 0.1, z: hero.z } as never, {
      radius: ab.radius,
    });
    game.vfx.burst('lightBurst', { x: hero.x, y: game.world.heightAt(hero.x, hero.z) + 0.4, z: hero.z } as never, {
      radius: ab.radius,
    });
    sfx(game, 'lightBurst', hero.x, hero.z, 0.9);
    sfx(game, 'earthSlam', hero.x, hero.z, 0.55);
    game.shake(0.3);
    game.abilityArea(hero.x, hero.z, ab.radius, 'light');
    game.rule?.onHeavySlam?.(game, hero.x, hero.z, true);
    const list = game.enemies.slice();
    for (const e of list) {
      if (e.state === 'dead' || e.graceT > 0) continue;
      if (dist(e.x, e.z, hero.x, hero.z) <= ab.radius + e.radius) {
        const dx = e.x - hero.x;
        const dz = e.z - hero.z;
        const l = Math.hypot(dx, dz) || 1;
        damageEnemy(game, e, ab.damage, 'light', 'ability', {
          heroHit: true,
          heavy: true,
          knockback: ab.knockback,
          dirX: dx / l,
          dirZ: dz / l,
        });
      }
    }
    game.electrifyAt(hero.x, hero.z, ab.radius);
    game.damageCrystalsAt(hero.x, hero.z, ab.radius, ab.damage);
    if (game.boons.has('cometTail')) {
      game.boonProc('cometTail');
      for (let i = 0; i < TUNING.boons.cometTailCount; i++) {
        const a = (i / TUNING.boons.cometTailCount) * Math.PI * 2 + 0.4;
        const r = 2.4 + (i % 2) * 1.0;
        game.strikes.push({
          x: hero.x + Math.sin(a) * r,
          z: hero.z + Math.cos(a) * r,
          radius: TUNING.boons.cometTailRadius,
          delay: TUNING.boons.cometTailDelay + i * 0.05,
          t: 0,
          damage: TUNING.boons.cometTailDamage,
          element: 'light',
          source: 'ability',
          knockback: 1.2,
          friendly: true,
          done: false,
          vfx: 'lightBurst',
        });
      }
    }
  }
}

const cloverLeap: AbilityDef = {
  id: 'cloverLeap',
  name: 'Clover Leap',
  slot: 'q',
  cooldown: TUNING.abilities.cloverLeap.cooldown,
  usefulRange: TUNING.abilities.cloverLeap.range,
  icon: 'clover',
  cast(game, hero, ctx) {
    const cfg = TUNING.abilities.cloverLeap;
    return launchLeap(game, hero, ctx, 'cloverLeap', cfg.range, cfg.airtime, cfg.cooldown, 3.8, 'earthSlam');
  },
  update: updateCloverLeap,
  botUse: ({ d }) => d <= TUNING.abilities.cloverLeap.range - 0.3 && d >= 1.0,
};

function updateCloverLeap(game: Game, hero: HeroState, dt: number): void {
  const cfg = TUNING.abilities.cloverLeap;
  hero.leapT += dt;
  const k = clamp(hero.leapT / hero.leapDur, 0, 1);
  hero.x = lerp(hero.leapStartX, hero.leapTargetX, k);
  hero.z = lerp(hero.leapStartZ, hero.leapTargetZ, k);
  hero.y = Math.sin(k * Math.PI) * cfg.height;
  if (k >= 1) {
    hero.leapDur = 0;
    hero.leapT = 0;
    hero.leapKind = null;
    hero.y = 0;
    hero.x = hero.leapTargetX;
    hero.z = hero.leapTargetZ;
    if (hero.anim.name === 'leap') {
      hero.anim.name = null;
      hero.anim.seq++;
    }
    const py = game.world.heightAt(hero.x, hero.z);
    game.vfx.burst('landing', { x: hero.x, y: py + 0.1, z: hero.z } as never, { radius: cfg.radius });
    game.vfx.burst('earthBurst', { x: hero.x, y: py + 0.4, z: hero.z } as never, {
      radius: cfg.radius,
      color: 0x10b981,
    });
    game.vfx.burst('windBurst', { x: hero.x, y: py + 0.4, z: hero.z } as never, {
      radius: cfg.radius * 0.8,
      color: 0x10b981,
    });
    sfx(game, 'earthSlam', hero.x, hero.z, 0.8);
    game.shake(0.25);
    game.abilityArea(hero.x, hero.z, cfg.radius, 'earth');
    game.rule?.onHeavySlam?.(game, hero.x, hero.z, true);
    const list = game.enemies.slice();
    for (const e of list) {
      if (e.state === 'dead' || e.graceT > 0) continue;
      if (dist(e.x, e.z, hero.x, hero.z) <= cfg.radius + e.radius) {
        const dx = e.x - hero.x;
        const dz = e.z - hero.z;
        const l = Math.hypot(dx, dz) || 1;
        damageEnemy(game, e, cfg.damage, 'earth', 'ability', {
          heroHit: true,
          heavy: true,
          knockback: cfg.knockback,
          dirX: dx / l,
          dirZ: dz / l,
          stagger: undefined,
        });
        if ((e.state as string) !== 'dead' && !e.isBoss && !e.rootImmune && e.hp > 0) {
          cancelEnemyAttack(game, e);
          e.state = 'stunned';
          e.stunT = Math.max(e.stunT, cfg.rootTime);
          e.anim.name = 'stun';
          e.anim.duration = cfg.rootTime;
          e.anim.seq++;
        }
      }
    }
    game.damageCrystalsAt(hero.x, hero.z, cfg.radius, cfg.damage);
  }
}

const starGuard: AbilityDef = {
  id: 'starGuard',
  name: 'Star Guard',
  slot: 'e',
  cooldown: TUNING.abilities.starGuard.cooldown,
  usefulRange: 0,
  icon: 'shield',
  cast(game, hero) {
    if (isBurrowLocked(game, hero)) return false;
    const ab = TUNING.abilities.starGuard;
    hero.cooldowns.e = ab.cooldown;
    game.starGuardT = ab.duration;
    game.starCometT = 0.2;
    for (const h of game.heroes) {
      if (!h.down) h.shieldTimer = Math.max(h.shieldTimer, ab.duration);
    }
    hero.attacking = false;
    hero.vx = 0;
    hero.vz = 0;
    setAnim(hero.anim, 'cast', 0.3);
    sfx(game, 'lightCast', hero.x, hero.z, 0.9);
    game.vfx.burst('lightBurst', { x: hero.x, y: game.world.heightAt(hero.x, hero.z) + 1.0, z: hero.z } as never, {
      radius: 2.5,
    });
    game.vfx.burst('swapIn', { x: hero.x, y: game.world.heightAt(hero.x, hero.z) + 0.9, z: hero.z } as never, {
      color: 0xfff3c4,
    });
    game.abilityArea(hero.x, hero.z, 2.5, 'light');
    return true;
  },
  botUse: ({ hero, bossThreat, many }) => bossThreat || many || hero.hp < hero.maxHp * 0.65,
};

const tideRush: AbilityDef = {
  id: 'tideRush',
  name: 'Tide Rush',
  slot: 'q',
  cooldown: TUNING.abilities.tideRush.cooldown,
  usefulRange: 10,
  icon: 'wave',
  cast(game, hero, ctx) {
    const t = TUNING.abilities.tideRush;
    hero.cooldowns.q = t.cooldown;
    hero.attacking = false;
    hero.vx = 0;
    hero.vz = 0;
    setAnim(hero.anim, 'cast', 0.3);
    game.waves.push({
      x: hero.x,
      z: hero.z,
      ox: hero.x,
      oz: hero.z,
      dirX: ctx.aimX,
      dirZ: ctx.aimZ,
      dist: 0,
      maxDist: t.distance,
      speed: t.speed,
      width: t.width,
      damage: t.damage,
      push: t.push,
      phase: 'push',
      hitIds: new Set(),
      puddleDist: 0,
      dead: false,
      vfxT: 0,
    });
    sfx(game, 'waterCast', hero.x, hero.z, 0.9);
    game.vfx.burst(
      'waterBurst',
      { x: hero.x + ctx.aimX, y: game.world.heightAt(hero.x, hero.z) + 0.4, z: hero.z + ctx.aimZ } as never,
      { scale: 0.55 }
    );
    return true;
  },
  botUse: ({ d }) => d <= 9.6 && d >= 1.5,
};

const healingSpring: AbilityDef = {
  id: 'healingSpring',
  name: 'Healing Spring',
  slot: 'e',
  cooldown: TUNING.abilities.healingSpring.cooldown,
  usefulRange: 0,
  icon: 'spring',
  cast(game, hero) {
    const h = TUNING.abilities.healingSpring;
    hero.cooldowns.e = h.cooldown;
    hero.attacking = false;
    hero.vx = 0;
    hero.vz = 0;
    setAnim(hero.anim, 'cast', 0.35);
    game.addHealPool(hero.x, hero.z, h.radius, h.duration, h.healPerSec);
    game.soak(hero.x, hero.z, h.radius);
    game.abilityArea(hero.x, hero.z, h.radius, 'water');
    sfx(game, 'waterCast', hero.x, hero.z, 0.85);
    sfx(game, 'heal', hero.x, hero.z, 0.45, 1.1);
    game.vfx.burst('heal', { x: hero.x, y: game.world.heightAt(hero.x, hero.z) + 0.7, z: hero.z } as never, {
      radius: h.radius,
    });
    game.vfx.burst('waterBurst', { x: hero.x, y: game.world.heightAt(hero.x, hero.z) + 0.3, z: hero.z } as never, {
      radius: h.radius,
      color: 0x3b9cf6,
    });
    return true;
  },
  botUse: ({ hero }) => hero.hp < hero.maxHp * 0.42,
};

const thornGarden: AbilityDef = {
  id: 'thornGarden',
  name: 'Thorn Garden',
  slot: 'e',
  cooldown: TUNING.abilities.thornGarden.cooldown,
  usefulRange: TUNING.abilities.thornGarden.range,
  icon: 'thorn',
  cast(game, hero, ctx) {
    const cfg = TUNING.abilities.thornGarden;
    const p = castPoint(game, hero, ctx, cfg.range, 4.0);
    hero.cooldowns.e = cfg.cooldown;
    hero.attacking = false;
    hero.vx = 0;
    hero.vz = 0;
    setAnim(hero.anim, 'cast', 0.3);
    const view = game.vfx.telegraph({ kind: 'circle', x: p.x, z: p.z, radius: cfg.radius }, false, 0x10b981);
    view.setProgress(1);
    game.thorns.push({
      id: game.nextId++,
      x: p.x,
      z: p.z,
      radius: cfg.radius,
      t: 0,
      dur: cfg.duration,
      tick: 0,
      tickInterval: cfg.tick,
      damage: cfg.damage,
      slowFactor: cfg.slowFactor,
      slowDur: cfg.slowDur,
      element: 'earth',
      view,
    });
    const py = game.world.heightAt(p.x, p.z);
    game.vfx.burst('earthBurst', { x: p.x, y: py + 0.2, z: p.z } as never, { radius: cfg.radius, color: 0x10b981 });
    game.vfx.burst('windBurst', { x: p.x, y: py + 0.3, z: p.z } as never, {
      radius: cfg.radius * 0.7,
      color: 0x10b981,
    });
    sfx(game, 'earthSlam', p.x, p.z, 0.45, 1.2);
    game.abilityArea(p.x, p.z, cfg.radius, 'earth');
    return true;
  },
  botUse: ({ d }) => d <= TUNING.abilities.thornGarden.range - 0.2 && d >= 1.2,
};

const featherBlink: AbilityDef = {
  id: 'featherBlink',
  name: 'Feather Blink',
  slot: 'q',
  cooldown: TUNING.abilities.featherBlink.cooldown,
  usefulRange: 0,
  icon: 'blink',
  cast(game, hero, ctx) {
    const cfg = TUNING.abilities.featherBlink;
    const near = ctx.target ?? nearestEnemy(game, hero, 8.5);
    let dx: number;
    let dz: number;
    if (near) {
      dx = hero.x - near.x;
      dz = hero.z - near.z;
    } else {
      dx = -ctx.aimX;
      dz = -ctx.aimZ;
    }
    let l = Math.hypot(dx, dz);
    if (l < 1e-4) {
      dx = -Math.sin(hero.yaw);
      dz = -Math.cos(hero.yaw);
      l = 1;
    }
    dx /= l;
    dz /= l;
    const ox = hero.x;
    const oz = hero.z;
    game.moveEntity(hero.x, hero.z, dx * cfg.distance, dz * cfg.distance, hero.radius);
    hero.x = game.moveResX;
    hero.z = game.moveResZ;
    hero.prevX = hero.x;
    hero.prevZ = hero.z;
    hero.y = 0;
    hero.vx = 0;
    hero.vz = 0;
    hero.attacking = false;
    hero.cooldowns.q = cfg.cooldown;
    hero.invuln = Math.max(hero.invuln, cfg.invuln);
    hero.yaw = yawFromDir(-dx, -dz);
    setAnim(hero.anim, 'dodge', 0.2);
    const py = game.world.heightAt(ox, oz);
    const view = game.vfx.telegraph({ kind: 'ring', x: ox, z: oz, inner: 0.35, outer: cfg.radius }, false, 0x22d3ee);
    view.setProgress(1);
    game.heroGusts.push({
      id: game.nextId++,
      x: ox,
      z: oz,
      r: cfg.radius,
      t: 0,
      dur: cfg.gustDuration,
      pushSpeed: cfg.push,
      view,
    });
    game.vfx.burst('windBurst', { x: ox, y: py + 0.4, z: oz } as never, { radius: cfg.radius, color: 0x22d3ee });
    game.vfx.burst('swapIn', { x: hero.x, y: game.world.heightAt(hero.x, hero.z) + 0.6, z: hero.z } as never, {
      color: 0x22d3ee,
    });
    sfx(game, 'windCast', ox, oz, 0.8);
    game.abilityArea(ox, oz, cfg.radius, 'wind');
    return true;
  },
  botUse: ({ d }) => d > 0.5 && d <= 4.2,
};

const whirlwind: AbilityDef = {
  id: 'whirlwind',
  name: 'Whirlwind',
  slot: 'e',
  cooldown: TUNING.abilities.whirlwind.cooldown,
  usefulRange: TUNING.abilities.whirlwind.range,
  icon: 'whirlwind',
  cast(game, hero, ctx) {
    const cfg = TUNING.abilities.whirlwind;
    const p = castPoint(game, hero, ctx, cfg.range, cfg.castAhead);
    hero.cooldowns.e = cfg.cooldown;
    hero.attacking = false;
    hero.vx = 0;
    hero.vz = 0;
    setAnim(hero.anim, 'cast', 0.3);
    const view = game.vfx.telegraph({ kind: 'circle', x: p.x, z: p.z, radius: cfg.radius }, false, 0x22d3ee);
    view.setProgress(1);
    game.tornadoes.push({
      id: game.nextId++,
      x: p.x,
      z: p.z,
      dirX: ctx.aimX,
      dirZ: ctx.aimZ,
      speed: cfg.speed,
      radius: cfg.radius,
      t: 0,
      dur: cfg.duration,
      tick: 0,
      tickInterval: cfg.tick,
      damage: cfg.damage,
      pull: cfg.pull,
      view,
      viewT: 0,
    });
    const py = game.world.heightAt(p.x, p.z);
    game.vfx.burst('windBurst', { x: p.x, y: py + 0.5, z: p.z } as never, { radius: cfg.radius, color: 0x22d3ee });
    sfx(game, 'windCast', p.x, p.z, 0.85);
    game.abilityArea(p.x, p.z, cfg.radius, 'wind');
    return true;
  },
  botUse: ({ d }) => d <= TUNING.abilities.whirlwind.range - 0.2 && d >= 1.5,
};

const honeyCharge: AbilityDef = {
  id: 'honeyCharge',
  name: 'Honey Charge',
  slot: 'q',
  cooldown: TUNING.abilities.honeyCharge.cooldown,
  usefulRange: 12,
  icon: 'charge',
  cast(game, hero, ctx) {
    const cfg = TUNING.abilities.honeyCharge;
    hero.cooldowns.q = cfg.cooldown;
    hero.dashKind = 'honeyCharge';
    hero.dashT = cfg.duration;
    hero.dashDirX = ctx.aimX;
    hero.dashDirZ = ctx.aimZ;
    hero.dashIgniteT = 0;
    hero.dashHits.clear();
    hero.carryIds.clear();
    hero.attacking = false;
    hero.vx = 0;
    hero.vz = 0;
    hero.invuln = Math.max(hero.invuln, cfg.invuln);
    hero.yaw = yawFromDir(ctx.aimX, ctx.aimZ);
    setAnim(hero.anim, 'charge', cfg.duration);
    sfx(game, 'earthSlam', hero.x, hero.z, 0.55, 0.8);
    game.vfx.burst('earthBurst', { x: hero.x, y: game.world.heightAt(hero.x, hero.z) + 0.4, z: hero.z } as never, {
      scale: 0.45,
      color: 0xf59e0b,
    });
    return true;
  },
  update: updateHoneyCharge,
  botUse: ({ d }) => d >= 1.2 && d <= 11.5,
};

function isSmallEnemy(e: EnemyState): boolean {
  return !e.isBoss && !e.carryImmune;
}

function updateHoneyCharge(game: Game, hero: HeroState, dt: number): void {
  const cfg = TUNING.abilities.honeyCharge;
  hero.dashT -= dt;
  game.moveEntity(hero.x, hero.z, hero.dashDirX * cfg.speed * dt, hero.dashDirZ * cfg.speed * dt, hero.radius);
  hero.x = game.moveResX;
  hero.z = game.moveResZ;
  hero.y = 0;
  game.abilityArea(hero.x, hero.z, cfg.radius, 'earth');
  hero.dashIgniteT -= dt;
  if (hero.dashIgniteT <= 0) {
    hero.dashIgniteT = 0.06;
    game.vfx.burst('dashTrail', { x: hero.x, y: game.world.heightAt(hero.x, hero.z) + 0.35, z: hero.z } as never, {
      color: 0xf59e0b,
    });
  }
  for (const e of game.enemies.slice()) {
    if (e.state === 'dead' || e.graceT > 0 || hero.dashHits.has(e.id)) continue;
    if (dist(e.x, e.z, hero.x, hero.z) <= cfg.radius + e.radius) {
      hero.dashHits.add(e.id);
      const dx = e.x - hero.x;
      const dz = e.z - hero.z;
      const l = Math.hypot(dx, dz) || 1;
      damageEnemy(game, e, cfg.damage, 'earth', 'ability', {
        heroHit: true,
        heavy: true,
        knockback: 0,
        dirX: dx / l,
        dirZ: dz / l,
        leaveAtOne: e.wavering,
      });
      if ((e.state as string) !== 'dead' && (e.state as string) !== 'purified' && isSmallEnemy(e)) {
        cancelEnemyAttack(game, e);
        hero.carryIds.add(e.id);
        e.state = 'stunned';
        e.stunT = Math.max(e.stunT, 0.3);
        e.anim.name = 'stun';
        e.anim.duration = 0.3;
        e.anim.seq++;
      }
    }
  }
  if (hero.carryIds.size > 0) {
    let slotIdx = 0;
    for (const id of Array.from(hero.carryIds)) {
      const e = game.enemies.find((x) => x.id === id);
      if (!e || e.state === 'dead' || e.state === 'purified') {
        hero.carryIds.delete(id);
        continue;
      }
      const perpX = -hero.dashDirZ;
      const perpZ = hero.dashDirX;
      const side = slotIdx % 2 === 0 ? 1 : -1;
      const off = 0.55 + Math.floor(slotIdx / 2) * 0.25;
      const tx = hero.x + hero.dashDirX * 0.15 + perpX * side * off;
      const tz = hero.z + hero.dashDirZ * 0.15 + perpZ * side * off;
      game.moveEntity(e.x, e.z, tx - e.x, tz - e.z, e.radius);
      e.x = game.moveResX;
      e.z = game.moveResZ;
      e.vx = 0;
      e.vz = 0;
      e.y = 0;
      e.state = 'stunned';
      e.stunT = Math.max(e.stunT, 0.3);
      slotIdx++;
    }
  }
  game.damageCrystalsAt(hero.x, hero.z, cfg.radius + 0.2, cfg.damage * 0.5);
  if (hero.dashT <= 0) {
    hero.dashT = 0;
    hero.dashKind = null;
    if (hero.anim.name === 'charge') {
      hero.anim.name = null;
      hero.anim.seq++;
    }
    for (const id of Array.from(hero.carryIds)) {
      const e = game.enemies.find((x) => x.id === id);
      if (e && e.state !== 'dead' && e.state !== 'purified') {
        cancelEnemyAttack(game, e);
        e.state = 'stunned';
        e.stunT = Math.max(e.stunT, cfg.carryStun);
        e.vx += hero.dashDirX * cfg.push * 1.4;
        e.vz += hero.dashDirZ * cfg.push * 1.4;
        e.anim.name = 'stun';
        e.anim.duration = cfg.carryStun;
        e.anim.seq++;
      }
    }
    hero.carryIds.clear();
  }
}

const royalGuard: AbilityDef = {
  id: 'royalGuard',
  name: 'Royal Guard',
  slot: 'e',
  cooldown: TUNING.abilities.royalGuard.cooldown,
  usefulRange: 0,
  icon: 'guard',
  cast(game, hero) {
    const cfg = TUNING.abilities.royalGuard;
    hero.cooldowns.e = cfg.cooldown;
    hero.attacking = false;
    hero.vx = 0;
    hero.vz = 0;
    hero.guardT = cfg.duration;
    setAnim(hero.anim, 'cast', 0.3);
    let taunted = 0;
    for (const e of game.enemies.slice()) {
      if (e.state === 'dead' || e.state === 'purified' || e.state === 'spawn' || e.graceT > 0) continue;
      if (dist(e.x, e.z, hero.x, hero.z) <= cfg.radius + e.radius) {
        e.heroTauntT = Math.max(e.heroTauntT, cfg.duration);
        e.aiT = 0;
        taunted++;
      }
    }
    const py = game.world.heightAt(hero.x, hero.z);
    game.addFxRing(hero.x, hero.z, 0xffd15c, 0.9, cfg.radius, 0.45);
    game.vfx.burst('lightBurst', { x: hero.x, y: py + 0.5, z: hero.z } as never, {
      radius: cfg.radius * 0.65,
      color: 0xffd15c,
    });
    game.vfx.burst('earthBurst', { x: hero.x, y: py + 0.3, z: hero.z } as never, {
      radius: cfg.radius * 0.55,
      color: 0xf59e0b,
    });
    sfx(game, 'earthSlam', hero.x, hero.z, 0.55, 1.15);
    if (taunted > 0) sfx(game, 'warn', hero.x, hero.z, 0.35, 1.3);
    game.abilityArea(hero.x, hero.z, cfg.radius, 'earth');
    game.rule?.onHeavySlam?.(game, hero.x, hero.z, true);
    return true;
  },
  botUse: ({ hero, d, many }) =>
    d <= TUNING.abilities.royalGuard.radius - 0.4 && (many || hero.hp < hero.maxHp * 0.75 || d <= 3.2),
};

const foxfireTrio: AbilityDef = {
  id: 'foxfireTrio',
  name: 'Foxfire Trio',
  slot: 'q',
  cooldown: 9,
  usefulRange: 7,
  icon: 'swoop',
  cast(game, hero, ctx) {
    hero.cooldowns.q = 9;
    hero.attacking = false;
    hero.vx = 0;
    hero.vz = 0;
    setAnim(hero.anim, 'cast', 0.3);
    const baseYaw = Math.atan2(ctx.aimX, ctx.aimZ);
    const y = game.world.heightAt(hero.x, hero.z) + 0.9;
    for (let i = 0; i < 3; i++) {
      const yaw = baseYaw + (i - 1) * 0.42;
      const dx = Math.sin(yaw);
      const dz = Math.cos(yaw);
      game.spawnProjectile({
        kind: 'heroBolt',
        element: 'fire',
        owner: 'hero',
        source: 'ability',
        x: hero.x + dx * 0.6,
        y,
        z: hero.z + dz * 0.6,
        dirX: dx,
        dirZ: dz,
        speed: 15,
        radius: 0.28,
        damage: 13,
        maxT: 8 / 15,
        homing: 3.2,
      });
    }
    sfx(game, 'fireCast', hero.x, hero.z, 0.85);
    game.vfx.burst('fireBurst', { x: hero.x, y: y - 0.3, z: hero.z } as never, { radius: 1.2 });
    return true;
  },
  botUse: ({ d }) => d > 1.5 && d <= 7,
};

const cinderCloak: AbilityDef = {
  id: 'cinderCloak',
  name: 'Cinder Cloak',
  slot: 'e',
  cooldown: 13,
  usefulRange: 0,
  icon: 'blink',
  cast(game, hero) {
    hero.cooldowns.e = 13;
    hero.attacking = false;
    hero.vx = 0;
    hero.vz = 0;
    hero.invuln = Math.max(hero.invuln, 1.2);
    setAnim(hero.anim, 'cast', 0.3);
    sfx(game, 'fireCast', hero.x, hero.z, 0.8, 1.1);
    game.vfx.burst('fireBurst', { x: hero.x, y: game.world.heightAt(hero.x, hero.z) + 0.6, z: hero.z } as never, {
      radius: 1.4,
    });
    return true;
  },
  botUse: ({ hero }) => hero.hp < hero.maxHp * 0.75,
};

const tuskRush: AbilityDef = {
  id: 'tuskRush',
  name: 'Tusk Rush',
  slot: 'q',
  cooldown: 9,
  usefulRange: 8,
  icon: 'charge',
  cast(game, hero, ctx) {
    hero.cooldowns.q = 9;
    hero.dashKind = 'honeyCharge';
    hero.dashT = 8 / 18;
    hero.dashDirX = ctx.aimX;
    hero.dashDirZ = ctx.aimZ;
    hero.dashIgniteT = 0;
    hero.dashHits.clear();
    hero.carryIds.clear();
    hero.attacking = false;
    hero.vx = 0;
    hero.vz = 0;
    hero.invuln = Math.max(hero.invuln, 0.15);
    hero.yaw = yawFromDir(ctx.aimX, ctx.aimZ);
    setAnim(hero.anim, 'charge', hero.dashT);
    sfx(game, 'earthSlam', hero.x, hero.z, 0.6, 0.85);
    game.vfx.burst('earthBurst', { x: hero.x, y: game.world.heightAt(hero.x, hero.z) + 0.4, z: hero.z } as never, {
      scale: 0.45,
      color: 0xc98a4b,
    });
    return true;
  },
  update(game, hero, dt) {
    const cfg = { speed: 18, radius: 1.5, damage: 24, knockback: 1.4 };
    hero.dashT = Math.max(0, hero.dashT - dt);
    game.moveEntity(hero.x, hero.z, hero.dashDirX * cfg.speed * dt, hero.dashDirZ * cfg.speed * dt, hero.radius);
    hero.x = game.moveResX;
    hero.z = game.moveResZ;
    hero.y = 0;
    game.abilityArea(hero.x, hero.z, cfg.radius, 'earth');
    for (const e of game.enemies.slice()) {
      if (e.state === 'dead' || e.graceT > 0 || hero.dashHits.has(e.id)) continue;
      if (dist(e.x, e.z, hero.x, hero.z) > cfg.radius + e.radius) continue;
      hero.dashHits.add(e.id);
      const dx = e.x - hero.x;
      const dz = e.z - hero.z;
      const l = Math.hypot(dx, dz) || 1;
      damageEnemy(game, e, cfg.damage, 'earth', 'ability', {
        heroHit: true,
        heavy: true,
        knockback: cfg.knockback,
        dirX: dx / l,
        dirZ: dz / l,
      });
    }
    game.damageCrystalsAt(hero.x, hero.z, cfg.radius, cfg.damage * 0.5);
    if (hero.dashT <= 0) {
      hero.dashKind = null;
      if (hero.anim.name === 'charge') {
        hero.anim.name = null;
        hero.anim.seq++;
      }
    }
  },
  botUse: ({ d }) => d >= 1.5 && d <= 7.5,
};

const basaltHide: AbilityDef = {
  id: 'basaltHide',
  name: 'Basalt Hide',
  slot: 'e',
  cooldown: 14,
  usefulRange: 0,
  icon: 'guard',
  cast(game, hero) {
    hero.cooldowns.e = 14;
    hero.attacking = false;
    hero.vx = 0;
    hero.vz = 0;
    hero.guardT = Math.max(hero.guardT, 3);
    setAnim(hero.anim, 'cast', 0.3);
    sfx(game, 'earthSlam', hero.x, hero.z, 0.6, 1.1);
    game.vfx.burst('earthBurst', { x: hero.x, y: game.world.heightAt(hero.x, hero.z) + 0.4, z: hero.z } as never, {
      radius: 1.4,
      color: 0xc98a4b,
    });
    game.strikes.push({
      x: hero.x,
      z: hero.z,
      radius: 3.5,
      delay: 3,
      t: 0,
      damage: 26,
      element: 'earth',
      source: 'ability',
      knockback: 1.5,
      friendly: true,
      done: false,
      vfx: 'earthBurst',
    });
    return true;
  },
  botUse: ({ hero, many }) => many || hero.hp < hero.maxHp * 0.7,
};

const bigHop: AbilityDef = {
  id: 'bigHop',
  name: 'Big Hop',
  slot: 'q',
  cooldown: 9,
  usefulRange: 6,
  icon: 'clover',
  cast(game, hero, ctx) {
    const cfg = { range: 6, radius: 2.5, damage: 24, knockback: 1.2, puddleR: 2 };
    hero.cooldowns.q = 9;
    hero.attacking = false;
    let tx: number;
    let tz: number;
    if (ctx.target) {
      tx = ctx.target.x;
      tz = ctx.target.z;
    } else {
      tx = hero.x + ctx.aimX * cfg.range;
      tz = hero.z + ctx.aimZ * cfg.range;
    }
    const dx = tx - hero.x;
    const dz = tz - hero.z;
    const d = Math.hypot(dx, dz);
    if (d > cfg.range && d > 1e-4) {
      tx = hero.x + (dx / d) * cfg.range;
      tz = hero.z + (dz / d) * cfg.range;
    }
    game.moveEntity(hero.x, hero.z, tx - hero.x, tz - hero.z, hero.radius);
    hero.x = game.moveResX;
    hero.z = game.moveResZ;
    hero.prevX = hero.x;
    hero.prevZ = hero.z;
    hero.y = 0;
    hero.vx = 0;
    hero.vz = 0;
    setAnim(hero.anim, 'leap', 0.3);
    sfx(game, 'waterBurst', hero.x, hero.z, 0.8);
    game.vfx.burst('landing', { x: hero.x, y: game.world.heightAt(hero.x, hero.z) + 0.1, z: hero.z } as never, {
      radius: cfg.radius,
    });
    game.vfx.burst('waterBurst', { x: hero.x, y: game.world.heightAt(hero.x, hero.z) + 0.4, z: hero.z } as never, {
      radius: cfg.radius,
    });
    game.abilityArea(hero.x, hero.z, cfg.radius, 'water');
    game.addPuddle(hero.x, hero.z, cfg.puddleR);
    for (const e of game.enemies.slice()) {
      if (e.state === 'dead' || e.graceT > 0) continue;
      if (dist(e.x, e.z, hero.x, hero.z) > cfg.radius + e.radius) continue;
      const ex = e.x - hero.x;
      const ez = e.z - hero.z;
      const l = Math.hypot(ex, ez) || 1;
      damageEnemy(game, e, cfg.damage, 'water', 'ability', {
        heroHit: true,
        heavy: true,
        knockback: cfg.knockback,
        dirX: ex / l,
        dirZ: ez / l,
      });
    }
    game.damageCrystalsAt(hero.x, hero.z, cfg.radius, cfg.damage * 0.5);
    return true;
  },
  botUse: ({ d }) => d >= 1.5 && d <= 5.8,
};

const boilOver: AbilityDef = {
  id: 'boilOver',
  name: 'Boil Over',
  slot: 'e',
  cooldown: 14,
  usefulRange: 0,
  icon: 'spring',
  cast(game, hero) {
    const cfg = { radius: 2.8, duration: 4, tick: 0.5, damage: 7, slowFactor: 0.7, slowDur: 0.6 };
    hero.cooldowns.e = 14;
    hero.attacking = false;
    hero.vx = 0;
    hero.vz = 0;
    setAnim(hero.anim, 'cast', 0.3);
    const view = game.vfx.telegraph({ kind: 'circle', x: hero.x, z: hero.z, radius: cfg.radius }, false, 0x4fb7c9);
    view.setProgress(1);
    game.thorns.push({
      id: game.nextId++,
      x: hero.x,
      z: hero.z,
      radius: cfg.radius,
      t: 0,
      dur: cfg.duration,
      tick: 0,
      tickInterval: cfg.tick,
      damage: cfg.damage,
      slowFactor: cfg.slowFactor,
      slowDur: cfg.slowDur,
      element: 'water',
      view,
    });
    game.abilityArea(hero.x, hero.z, cfg.radius, 'water');
    sfx(game, 'waterCast', hero.x, hero.z, 0.8);
    game.vfx.burst('steam', { x: hero.x, y: game.world.heightAt(hero.x, hero.z) + 0.5, z: hero.z } as never, {
      radius: cfg.radius,
    });
    return true;
  },
  botUse: ({ d }) => d <= 3.2,
};

const shellSpin: AbilityDef = {
  id: 'shellSpin',
  name: 'Shell Spin',
  slot: 'q',
  cooldown: CAVE_KITS.shellSpin.cooldown,
  usefulRange: CAVE_KITS.shellSpin.usefulRange,
  icon: 'shellSpin',
  cast(game, hero, ctx) {
    return castShellSpin(game, hero, ctx.aimX, ctx.aimZ);
  },
  update: updateShellSpin,
  botUse: (ctx) => caveKitBotUse('shellSpin', ctx),
};

const tidalShell: AbilityDef = {
  id: 'tidalShell',
  name: 'Tidal Shell',
  slot: 'e',
  cooldown: CAVE_KITS.tidalShell.cooldown,
  usefulRange: CAVE_KITS.tidalShell.usefulRange,
  icon: 'tidalShell',
  cast(game, hero) {
    return castTidalShell(game, hero);
  },
  botUse: (ctx) => caveKitBotUse('tidalShell', ctx),
};

const burrow: AbilityDef = {
  id: 'burrow',
  name: 'Burrow',
  slot: 'q',
  cooldown: CAVE_KITS.burrow.cooldown,
  usefulRange: CAVE_KITS.burrow.usefulRange,
  icon: 'burrow',
  cast(game, hero) {
    return castBurrow(game, hero);
  },
  update(game, hero, dt, frame) {
    updateBurrow(game, hero, dt, frame);
  },
  botUse: (ctx) => caveKitBotUse('burrow', ctx),
};

const geode: AbilityDef = {
  id: 'geode',
  name: 'Geode',
  slot: 'e',
  cooldown: CAVE_KITS.geode.cooldown,
  usefulRange: CAVE_KITS.geode.usefulRange,
  icon: 'geode',
  cast(game, hero, ctx) {
    const cfg = CAVE_KITS.geode;
    const p = castPoint(game, hero, ctx, cfg.range, cfg.castAhead);
    return plantGeode(game, hero, p.x, p.z);
  },
  botUse: (ctx) => caveKitBotUse('geode', ctx),
};

const swoop: AbilityDef = {
  id: 'swoop',
  name: 'Swoop',
  slot: 'q',
  cooldown: CAVE_KITS.swoop.cooldown,
  usefulRange: CAVE_KITS.swoop.usefulRange,
  icon: 'swoop',
  cast(game, hero, ctx) {
    return castSwoop(game, hero, ctx.aimX, ctx.aimZ);
  },
  update: updateSwoop,
  botUse: (ctx) => caveKitBotUse('swoop', ctx),
};

const sonar: AbilityDef = {
  id: 'sonar',
  name: 'Sonar',
  slot: 'e',
  cooldown: CAVE_KITS.sonar.cooldown,
  usefulRange: CAVE_KITS.sonar.usefulRange,
  icon: 'sonar',
  cast(game, hero) {
    return castSonar(game, hero);
  },
  botUse: (ctx) => caveKitBotUse('sonar', ctx),
};

export const ABILITY_DEFS: Record<AbilityId, AbilityDef> = {
  cinderDash,
  blazeRing,
  cometDive,
  starGuard,
  tideRush,
  healingSpring,
  cloverLeap,
  thornGarden,
  featherBlink,
  whirlwind,
  honeyCharge,
  royalGuard,
  shellSpin,
  tidalShell,
  burrow,
  geode,
  swoop,
  sonar,
  foxfireTrio,
  cinderCloak,
  tuskRush,
  basaltHide,
  bigHop,
  boilOver,
};

export function abilityDef(id: AbilityId): AbilityDef {
  return ABILITY_DEFS[id];
}

export function attackElement(hero: HeroState): Element {
  return hero.element;
}

export function dirFromHeroToTarget(
  hero: HeroState,
  target: EnemyState | null,
  fallbackYaw: number
): { x: number; z: number } {
  const d = dirTowardTarget(hero.x, hero.z, target, fallbackYaw);
  return d;
}

export { Vector3 };
