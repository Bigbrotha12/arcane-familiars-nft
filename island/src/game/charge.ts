import type { PlayableId } from '../core/contracts.ts';
import { dropCharge, leaveAttack, strikeLanded } from './attack-chain.ts';
import { cancelEnemyAttack, damageEnemy, sfx, staggerEnemy } from './combat.ts';
import type { HeroState, InputFrame } from './entities.ts';
import { setAnim } from './entities.ts';
import type { Game } from './sim.ts';
import { leapLanding } from './targeting.ts';
import { PLAYABLES, TUNING } from './tuning.ts';
import type { ChargedAttack } from './tuning.ts';
import { angleDiff, clamp, lerp, yawFromDir } from './util.ts';

const C = TUNING.charge;

export function chargeMayStart(game: Game, hero: HeroState, frame: InputFrame): boolean {
  if (!frame.attackHeld || hero.hurtTimer > 0 || hero.restT > 0) return false;
  const recovering = hero.attacking && hero.attackPhase === 'recovery';
  // With "hold to repeat" the charge is the fourth beat, after a last hit that struck.
  if (frame.hold === 'repeat') return recovering && hero.attackHeavy && strikeLanded(hero);
  return game.attackHoldT >= C.tap && game.buffers.attack <= 0 && (!hero.attacking || recovering);
}

export function startCharge(game: Game, hero: HeroState): void {
  const def = PLAYABLES[hero.id].charged!;
  leaveAttack(hero);
  hero.charging = true;
  hero.charged = false;
  hero.chargeT = 0;
  hero.chargeMoteT = 0;
  hero.chargeHits = 0;
  setAnim(hero.anim, 'windup', def.time);
  sfx(game, 'chargeUp', hero.x, hero.z, 0.8);
  game.chargeHum = true;
}

/** A hit, a dodge, a swap or an ability may drop the charge anywhere; its sound ends here. */
export function hushCharge(game: Game, active: HeroState): void {
  if (!game.chargeHum || (active.charging && !active.charged)) return;
  game.chargeHum = false;
  if (!active.charged) game.audio.stop('chargeUp');
}

/** Returns true when the attack is let go now. */
export function updateCharge(
  game: Game,
  hero: HeroState,
  def: ChargedAttack,
  dt: number,
  letGo: boolean,
  automatic: boolean
): boolean {
  hero.chargeT += dt;
  const y = game.world.heightAt(hero.x, hero.z);
  const color = game.elementColor(hero.element);
  if (!hero.charged && hero.chargeT >= def.time) {
    hero.charged = true;
    hero.chargeMoteT = 0;
    sfx(game, 'chargeReady', hero.x, hero.z, 0.9);
    game.vfx.burst('chargeReady', { x: hero.x, y: y + 0.8, z: hero.z } as never, { color });
  }
  if (letGo || (automatic && hero.charged)) {
    if (hero.chargeT >= def.time - C.mercy) return true;
    dropCharge(hero);
    return false;
  }
  hero.chargeMoteT -= dt;
  if (hero.chargeMoteT <= 0) {
    hero.chargeMoteT = hero.charged ? C.pulseEvery : C.moteEvery;
    if (hero.charged) {
      hero.flashSeq++;
      hero.flashColor = 0xffffff;
      hero.flashDur = C.pulseEvery * 0.6;
    }
    game.vfx.burst('chargeMotes', { x: hero.x, y: y + 0.6, z: hero.z } as never, { color });
  }
  return false;
}

/** `ahead` is how far off the cursor points; without one a leap with no target goes a set distance. */
export function releaseCharge(
  game: Game,
  hero: HeroState,
  def: ChargedAttack,
  dirX: number,
  dirZ: number,
  target: { x: number; z: number; radius: number } | null,
  ahead: number = C.leapAhead
): void {
  dropCharge(hero);
  hero.attackCastId = game.newCast(hero, 'attack');
  hero.attackHeavy = true;
  hero.attackStep = 0;
  hero.attackDirX = dirX;
  hero.attackDirZ = dirZ;
  hero.yaw = yawFromDir(dirX, dirZ);
  hero.restT = C.rest;
  RELEASES[hero.id]?.(game, hero, def, target, ahead);
}

type Release = (
  game: Game,
  hero: HeroState,
  def: ChargedAttack,
  target: { x: number; z: number; radius: number } | null,
  ahead: number
) => void;

const RELEASES: Partial<Record<PlayableId, Release>> = {
  cinderKit: emberPounce,
  cometPup: starlightLance,
  rippleDrake: breakwater,
};

/** Hits every enemy `covers` says yes to, pushing it along the given direction or away from the centre. */
function strikeAll(
  game: Game,
  hero: HeroState,
  def: ChargedAttack,
  covers: (dx: number, dz: number, radius: number) => boolean,
  push?: { x: number; z: number }
): void {
  for (const e of game.enemies.slice()) {
    if (e.state === 'dead' || e.graceT > 0) continue;
    const dx = e.x - hero.x;
    const dz = e.z - hero.z;
    if (!covers(dx, dz, e.radius)) continue;
    const l = Math.hypot(dx, dz) || 1;
    damageEnemy(game, e, def.damage, hero.element, 'charged', {
      heroHit: true,
      heavy: true,
      ability: false,
      castId: hero.attackCastId,
      knockback: def.knockback,
      dirX: push ? push.x : dx / l,
      dirZ: push ? push.z : dz / l,
    });
    // Guardians are not thrown off their attack: without a cooldown that would hold them for good.
    if (!e.isBoss && !e.wavering && e.hp > 0) {
      cancelEnemyAttack(game, e);
      staggerEnemy(game, e, C.stagger);
    }
  }
}

function strikeProps(game: Game, hero: HeroState, x: number, z: number, radius: number, damage: number): void {
  game.damageCrystalsAt(x, z, radius, damage, {
    heroHit: true,
    heavy: true,
    ability: false,
    dirX: hero.attackDirX,
    dirZ: hero.attackDirZ,
    castId: hero.attackCastId,
  });
}

function emberPounce(
  game: Game,
  hero: HeroState,
  def: ChargedAttack,
  target: { x: number; z: number; radius: number } | null,
  ahead: number
): void {
  const land = leapLanding(hero.x, hero.z, def.reach, target, hero.yaw, clamp(ahead, 0.6, def.reach));
  game.moveEntity(hero.x, hero.z, land.x - hero.x, land.z - hero.z, hero.radius);
  hero.leapKind = 'charged';
  hero.leapT = 0;
  hero.leapDur = C.leapTime;
  hero.leapStartX = hero.x;
  hero.leapStartZ = hero.z;
  hero.leapTargetX = game.moveResX;
  hero.leapTargetZ = game.moveResZ;
  hero.vx = 0;
  hero.vz = 0;
  setAnim(hero.anim, 'leap', C.leapTime);
  sfx(game, 'fireCast', hero.x, hero.z, 0.9, 0.9);
  sfx(game, 'swing3', hero.x, hero.z, 0.6);
  game.vfx.burst('dust', { x: hero.x, y: game.world.heightAt(hero.x, hero.z) + 0.15, z: hero.z } as never, {
    radius: 1.1,
  });
}

export function updateChargedLeap(game: Game, hero: HeroState, dt: number): void {
  const def = PLAYABLES[hero.id].charged!;
  hero.leapT += dt;
  const k = clamp(hero.leapT / hero.leapDur, 0, 1);
  hero.x = lerp(hero.leapStartX, hero.leapTargetX, k);
  hero.z = lerp(hero.leapStartZ, hero.leapTargetZ, k);
  hero.y = Math.sin(k * Math.PI) * C.leapHeight;
  if (k < 1) return;
  hero.leapDur = 0;
  hero.leapT = 0;
  hero.leapKind = null;
  hero.y = 0;
  hero.restT = C.rest;
  if (hero.anim.name === 'leap') {
    hero.anim.name = null;
    hero.anim.seq++;
  }
  const y = game.world.heightAt(hero.x, hero.z);
  game.vfx.burst('landing', { x: hero.x, y: y + 0.1, z: hero.z } as never, { radius: def.size });
  game.vfx.burst('fireBurst', { x: hero.x, y: y + 0.3, z: hero.z } as never, { radius: def.size });
  sfx(game, 'fireBurst', hero.x, hero.z, 0.85);
  sfx(game, 'earthSlam', hero.x, hero.z, 0.5);
  game.shake(0.3);
  strikeAll(game, hero, def, (dx, dz, r) => Math.hypot(dx, dz) <= def.size + r);
  strikeProps(game, hero, hero.x, hero.z, def.size, def.damage);
  game.igniteFire(hero.x, hero.z, C.fireRadius, hero.attackCastId);
  game.rule?.onHeavySlam?.(game, hero.x, hero.z, true);
}

function starlightLance(game: Game, hero: HeroState, def: ChargedAttack): void {
  const dir = { x: hero.attackDirX, z: hero.attackDirZ };
  const { x, z } = hero;
  setAnim(hero.anim, 'cast', 0.3);
  strikeAll(
    game,
    hero,
    def,
    (dx, dz, r) => {
      const along = dx * dir.x + dz * dir.z;
      const across = Math.abs(dx * dir.z - dz * dir.x);
      return along >= -r && along <= def.reach + r && across <= def.size + r;
    },
    dir
  );
  for (let d = 1; d <= def.reach; d += 1.5) {
    const px = x + dir.x * d;
    const pz = z + dir.z * d;
    strikeProps(game, hero, px, pz, def.size, def.damage);
    game.world.electrify(px, pz, def.size + 0.3);
  }
  const from = game.world.heightAt(x, z) + 0.9;
  const ex = x + dir.x * def.reach;
  const ez = z + dir.z * def.reach;
  const color = game.elementColor('light');
  const at = (px: number, py: number, pz: number) => () => ({ x: px, y: py, z: pz }) as never;
  game.vfx.beam(at(x + dir.x * 0.7, from, z + dir.z * 0.7), at(ex, from, ez), color, C.beamTime, 0.95);
  game.vfx.burst('lightBurst', { x: x + dir.x, y: from, z: z + dir.z } as never, { scale: 0.5 });
  game.vfx.burst('lightBurst', { x: ex, y: from, z: ez } as never, { scale: 0.35 });
  sfx(game, 'lightBurst', x, z, 0.85, 1.1);
  sfx(game, 'lightCast', x, z, 0.6, 0.9);
  game.shake(0.2);
}

function breakwater(game: Game, hero: HeroState, def: ChargedAttack): void {
  const { x, z } = hero;
  setAnim(hero.anim, 'cast', 0.3);
  strikeAll(game, hero, def, (dx, dz, r) => {
    const d = Math.hypot(dx, dz);
    if (d > def.reach + r) return false;
    return d <= r + hero.radius + 0.3 || Math.abs(angleDiff(hero.yaw, Math.atan2(dx, dz))) <= def.size;
  });
  strikeProps(game, hero, x + hero.attackDirX * 2.4, z + hero.attackDirZ * 2.4, 2, def.damage);
  for (const [away, turns] of [
    [1.7, [0]],
    [3.5, [-0.6, 0, 0.6]],
  ] as const) {
    for (const turn of turns) {
      const px = x + Math.sin(hero.yaw + turn) * away;
      const pz = z + Math.cos(hero.yaw + turn) * away;
      // Wets the ground without the stage hearing of it, or the wave would harden lava all day.
      game.world.soak(px, pz, 1.3);
      game.vfx.burst('waterBurst', { x: px, y: game.world.heightAt(px, pz) + 0.35, z: pz } as never, {
        scale: away > 2 ? 0.85 : 0.6,
      });
    }
  }
  sfx(game, 'waterBurst', x, z, 0.9);
  sfx(game, 'swing3', x, z, 0.5, 0.85);
  game.shake(0.22);
}
