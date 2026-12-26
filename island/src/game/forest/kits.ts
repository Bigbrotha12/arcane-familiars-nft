import type { TelegraphView } from '../../core/contracts.ts';
import type { AbilityCastCtx } from '../abilities.ts';
import { leaveAttack } from '../attack-chain.ts';
import type { DamageOpts } from '../combat.ts';
import { damageEnemy, sfx, staggerEnemy } from '../combat.ts';
import type { EnemyState, HeroState } from '../entities.ts';
import { setAnim } from '../entities.ts';
import { findHero, loseHero } from '../senses.ts';
import type { Game } from '../sim.ts';
import type { HitInfo } from '../stages/types.ts';
import { TUNING } from '../tuning.ts';
import { clamp, dist, lerp, yawFromDir } from '../util.ts';
import { getForestRule, openShade } from './shared.ts';

export const FOREST_KITS = {
  duskPounce: {
    cooldown: 8,
    usefulRange: 6.5,
    range: 6.5,
    ahead: 4.5,
    airtime: 0.32,
    height: 1.5,
    radius: 1.8,
    damage: 24,
    knockback: 1,
    shadeRadius: 1.6,
    shadeTime: 2.5,
    /** Outside the forest: how long wild familiars believe in the spot it left. */
    lostTime: 1,
    crystalFactor: 0.5,
  },
  nineLives: {
    cooldown: 14,
    usefulRange: 0,
    duration: 4,
    radius: 2.6,
    damage: 26,
    knockback: 1.2,
    /** Part of the cooldown that comes back when nothing hit. */
    refund: 0.3,
    crystalFactor: 0.5,
    castAnim: 0.3,
  },
  moonbeam: {
    cooldown: 10,
    usefulRange: 8,
    range: 8,
    ahead: 5,
    /** The light may follow its target this far from the hero. */
    leash: 10,
    radius: 1.5,
    speed: 6,
    duration: 2,
    tick: 0.25,
    damage: 7,
    crystalFactor: 0.5,
    castAnim: 0.35,
  },
  dreamDust: {
    cooldown: 13,
    usefulRange: 6,
    range: 6,
    ahead: 4,
    radius: 2.8,
    sleep: 2.5,
    eliteSleep: 1.2,
    bossSlow: 0.2,
    wakeMul: 1.5,
    castAnim: 0.35,
  },
  brambleRun: {
    cooldown: 9,
    usefulRange: 6.5,
    distance: 6,
    speed: 18,
    radius: 1.3,
    damage: 16,
    knockback: 0.4,
    invuln: 0.15,
    briarTime: 2.5,
    briarRadius: 0.9,
    briarTick: 0.5,
    briarDamage: 6,
    root: 0.4,
    trailInterval: 0.05,
    crystalFactor: 0.5,
  },
  packHowl: { cooldown: 16, usefulRange: 5, radius: 5, flinch: 0.6, duration: 5, damageMul: 1.2, castAnim: 0.5 },
} as const;

/** What stays where Dusk Pounce began, in stages without real shade. */
export interface DuskState {
  x: number;
  z: number;
  radius: number;
  remaining: number;
  view: TelegraphView | null;
}

export interface NineLivesState {
  heroIndex: number;
  remaining: number;
  castId: number;
}

/** A claw-back waiting for the next step, so it never strikes in the middle of an enemy's own move. */
export interface ClawState {
  x: number;
  z: number;
  castId: number;
}

export interface MoonbeamState {
  heroIndex: number;
  x: number;
  z: number;
  radius: number;
  remaining: number;
  tickT: number;
  castId: number;
}

export interface SleeperState {
  enemyId: number;
  remaining: number;
  /** Stagger the enemy was already under, still running below the sleep. */
  stunBefore: number;
}

export interface BriarStripState {
  heroIndex: number;
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  radius: number;
  /** Still growing behind the dash. */
  growing: boolean;
  remaining: number;
  tickT: number;
  castId: number;
  rooted: Set<number>;
  view: TelegraphView | null;
}

export interface ForestKitState {
  dusks: DuskState[];
  lives: NineLivesState[];
  claws: ClawState[];
  beams: MoonbeamState[];
  sleepers: SleeperState[];
  strips: BriarStripState[];
  /** Seconds left of Pack Howl, for the whole team. */
  howlT: number;
}

export function createForestKitState(): ForestKitState {
  return { dusks: [], lives: [], claws: [], beams: [], sleepers: [], strips: [], howlT: 0 };
}

export function clearForestKitState(game: Game): void {
  const kits = game.forestKits;
  if (!kits) return;
  for (const d of kits.dusks) d.view?.destroy();
  for (const s of kits.strips) s.view?.destroy();
  kits.dusks.length = 0;
  kits.lives.length = 0;
  kits.claws.length = 0;
  kits.beams.length = 0;
  kits.sleepers.length = 0;
  kits.strips.length = 0;
  kits.howlT = 0;
  if (!game.heroes) return;
  for (const hero of game.heroes) {
    const pouncing = hero.id === 'duskpaw' && hero.leapDur > 0;
    const running = hero.id === 'briarfang' && hero.dashT > 0;
    if (!pouncing && !running) continue;
    hero.leapDur = 0;
    hero.leapT = 0;
    hero.dashT = 0;
    hero.y = 0;
    endAnim(hero, pouncing ? 'leap' : 'charge');
  }
}

/** What follows the hero ends with a swap; briars, sleep and the howl belong to the ground and the team and stay. */
export function forestOnHeroSwap(game: Game, hero: HeroState): void {
  const kits = game.forestKits;
  if (!kits) return;
  if (hero.id === 'duskpaw' && game.senses.cloakHero === hero.index) findHero(game, 'cloak');
  for (let i = kits.lives.length - 1; i >= 0; i--) {
    if (kits.lives[i]!.heroIndex !== hero.index) continue;
    kits.lives.splice(i, 1);
    refundNineLives(hero);
  }
  for (let i = kits.beams.length - 1; i >= 0; i--) {
    if (kits.beams[i]!.heroIndex === hero.index) kits.beams.splice(i, 1);
  }
}

function isValidTarget(e: EnemyState): boolean {
  return e.state !== 'dead' && e.state !== 'purified' && e.graceT <= 0;
}

function findEnemy(game: Game, id: number): EnemyState | null {
  for (let i = 0; i < game.enemies.length; i++) if (game.enemies[i]!.id === id) return game.enemies[i]!;
  return null;
}

function castHit(castId: number, dirX = 0, dirZ = 0): HitInfo {
  return { heroHit: true, heavy: true, ability: true, dirX, dirZ, castId };
}

function begin(game: Game, hero: HeroState, slot: 'q' | 'e', cooldown: number): void {
  game.beginCast(hero);
  hero.cooldowns[slot] = cooldown;
  leaveAttack(hero);
  hero.vx = 0;
  hero.vz = 0;
}

function endAnim(hero: HeroState, name: 'leap' | 'charge'): void {
  if (hero.anim.name !== name) return;
  hero.anim.name = null;
  hero.anim.seq++;
}

function burst(game: Game, name: Parameters<Game['vfx']['burst']>[0], x: number, z: number, y: number, radius: number) {
  game.vfx.burst(name, game.tmpVec.set(x, game.world.heightAt(x, z) + y, z), { radius });
}

function strikeCircle(
  game: Game,
  x: number,
  z: number,
  cfg: { radius: number; damage: number; knockback: number },
  castId: number,
  extra?: Pick<DamageOpts, 'hitHeroHit'>
): void {
  for (let i = game.enemies.length - 1; i >= 0; i--) {
    const e = game.enemies[i];
    if (!e || !isValidTarget(e)) continue;
    const dx = e.x - x;
    const dz = e.z - z;
    const d = Math.hypot(dx, dz);
    if (d > cfg.radius + e.radius) continue;
    damageEnemy(game, e, cfg.damage, 'fire', 'ability', {
      heroHit: true,
      heavy: true,
      ability: true,
      castId,
      knockback: cfg.knockback,
      dirX: dx / (d || 1),
      dirZ: dz / (d || 1),
      ...extra,
    });
  }
}

export function castDuskPounce(game: Game, hero: HeroState, spot: { x: number; z: number }): boolean {
  const cfg = FOREST_KITS.duskPounce;
  begin(game, hero, 'q', cfg.cooldown);
  const { x, z } = hero;
  hero.leapKind = null;
  hero.leapT = 0;
  hero.leapDur = cfg.airtime;
  hero.leapStartX = x;
  hero.leapStartZ = z;
  hero.leapTargetX = spot.x;
  hero.leapTargetZ = spot.z;
  if (dist(x, z, spot.x, spot.z) > 1e-4) hero.yaw = yawFromDir(spot.x - x, spot.z - z);
  setAnim(hero.anim, 'leap', cfg.airtime);
  sfx(game, 'fireCast', x, z, 0.8, 1);
  if (getForestRule(game)) {
    openShade(game, x, z, 'kit', { radius: cfg.shadeRadius, seconds: cfg.shadeTime });
    return true;
  }
  const view = game.vfx.telegraph({ kind: 'circle', x, z, radius: cfg.shadeRadius }, false, 0x3b2f6b);
  view.setProgress(1);
  game.forestKits.dusks.push({ x, z, radius: cfg.shadeRadius, remaining: cfg.shadeTime, view });
  burst(game, 'shadeBurst', x, z, 0.3, cfg.shadeRadius);
  loseHero(game, x, z, cfg.lostTime, 'cloak', false);
  return true;
}

export function updateDuskPounce(game: Game, hero: HeroState, dt: number): void {
  const cfg = FOREST_KITS.duskPounce;
  hero.leapT += dt;
  const k = clamp(hero.leapT / hero.leapDur, 0, 1);
  hero.x = lerp(hero.leapStartX, hero.leapTargetX, k);
  hero.z = lerp(hero.leapStartZ, hero.leapTargetZ, k);
  hero.y = Math.sin(k * Math.PI) * cfg.height;
  if (k < 1) return;
  hero.leapDur = 0;
  hero.leapT = 0;
  hero.y = 0;
  endAnim(hero, 'leap');
  const { x, z, castId } = hero;
  burst(game, 'landing', x, z, 0.1, cfg.radius);
  burst(game, 'fireBurst', x, z, 0.4, cfg.radius);
  sfx(game, 'fireBurst', x, z, 0.75, 1.1);
  game.shake(0.22);
  game.abilityArea(x, z, cfg.radius, 'fire');
  game.rule?.onHeavySlam?.(game, x, z, true);
  game.damageCrystalsAt(x, z, cfg.radius, cfg.damage * cfg.crystalFactor, castHit(castId));
  strikeCircle(game, x, z, cfg, castId);
}

export function castNineLives(game: Game, hero: HeroState): boolean {
  const cfg = FOREST_KITS.nineLives;
  begin(game, hero, 'e', cfg.cooldown);
  setAnim(hero.anim, 'cast', cfg.castAnim);
  game.forestKits.lives.push({ heroIndex: hero.index, remaining: cfg.duration, castId: hero.castId });
  burst(game, 'shadeBurst', hero.x, hero.z, 0.6, 1.1);
  sfx(game, 'fireCast', hero.x, hero.z, 0.7, 1.2);
  game.quietAbilityArea(hero.x, hero.z, 1.1, 'fire', hero.castId);
  return true;
}

export function nineLivesActive(game: Game, hero: HeroState): boolean {
  const lives = game.forestKits.lives;
  for (let i = 0; i < lives.length; i++) if (lives[i]!.heroIndex === hero.index) return true;
  return false;
}

/** A hit is about to hurt this hero; true when one of nine lives lets it miss. */
export function forestNineLives(game: Game, hero: HeroState): boolean {
  const lives = game.forestKits.lives;
  for (let i = 0; i < lives.length; i++) {
    const life = lives[i]!;
    if (life.heroIndex !== hero.index) continue;
    lives.splice(i, 1);
    // As long as after a hit that landed, or the second half of a double blow would hurt after all.
    hero.invuln = Math.max(hero.invuln, TUNING.mercyInvuln);
    game.forestKits.claws.push({ x: hero.x, z: hero.z, castId: life.castId });
    burst(game, 'shadeBurst', hero.x, hero.z, 0.7, 1.6);
    return true;
  }
  return false;
}

function refundNineLives(hero: HeroState): void {
  const cfg = FOREST_KITS.nineLives;
  hero.cooldowns.e = Math.max(0, hero.cooldowns.e - cfg.cooldown * cfg.refund);
}

function clawBack(game: Game, claw: ClawState): void {
  const cfg = FOREST_KITS.nineLives;
  const { x, z, castId } = claw;
  burst(game, 'fireBurst', x, z, 0.4, cfg.radius);
  sfx(game, 'fireBurst', x, z, 0.85, 1.05);
  game.shake(0.22);
  game.abilityArea(x, z, cfg.radius, 'fire');
  // Retaliation: it marks and cracks, but the rules do not take it for the player striking.
  game.damageCrystalsAt(x, z, cfg.radius, cfg.damage * cfg.crystalFactor, { ...castHit(castId), heroHit: false });
  strikeCircle(game, x, z, cfg, castId, { hitHeroHit: false });
}

export function castMoonbeam(game: Game, hero: HeroState, ctx: AbilityCastCtx, spot: { x: number; z: number }) {
  const cfg = FOREST_KITS.moonbeam;
  begin(game, hero, 'q', cfg.cooldown);
  hero.yaw = yawFromDir(ctx.aimX, ctx.aimZ);
  setAnim(hero.anim, 'cast', cfg.castAnim);
  sfx(game, 'lightCast', hero.x, hero.z, 0.85, 0.9);
  game.forestKits.beams.push({
    heroIndex: hero.index,
    x: spot.x,
    z: spot.z,
    radius: cfg.radius,
    remaining: cfg.duration,
    tickT: cfg.tick,
    castId: hero.castId,
  });
  burst(game, 'lightBurst', spot.x, spot.z, 0.4, cfg.radius);
  return true;
}

export function castDreamDust(game: Game, hero: HeroState, ctx: AbilityCastCtx, spot: { x: number; z: number }) {
  const cfg = FOREST_KITS.dreamDust;
  begin(game, hero, 'e', cfg.cooldown);
  hero.yaw = yawFromDir(ctx.aimX, ctx.aimZ);
  setAnim(hero.anim, 'cast', cfg.castAnim);
  const { x, z } = spot;
  burst(game, 'moonDust', x, z, 0.4, cfg.radius);
  sfx(game, 'lightCast', x, z, 0.8, 0.75);
  game.abilityArea(x, z, cfg.radius, 'light', hero.castId);
  // Zero crystal damage: the footprint wakes cave crystals and touches blocks and snowballs.
  game.damageCrystalsAt(x, z, cfg.radius, 0, castHit(hero.castId));
  for (let i = 0; i < game.enemies.length; i++) {
    const e = game.enemies[i]!;
    if (!isValidTarget(e) || dist(e.x, e.z, x, z) > cfg.radius + e.radius) continue;
    if (e.isBoss) {
      e.slowT = Math.max(e.slowT, cfg.sleep);
      e.slowFactor = Math.min(e.slowFactor, 1 - cfg.bossSlow);
    } else if (!e.wavering && e.state !== 'frozen') {
      putToSleep(game, e, e.elite ? cfg.eliteSleep : cfg.sleep);
    }
  }
  return true;
}

function putToSleep(game: Game, e: EnemyState, seconds: number): void {
  const sleepers = game.forestKits.sleepers;
  for (let i = sleepers.length - 1; i >= 0; i--) if (sleepers[i]!.enemyId === e.id) sleepers.splice(i, 1);
  const stunBefore = e.state === 'stunned' ? e.stunT : 0;
  staggerEnemy(game, e, seconds);
  sleepers.push({ enemyId: e.id, remaining: seconds, stunBefore });
}

export function enemyAsleep(game: Game, e: EnemyState): boolean {
  const sleepers = game.forestKits.sleepers;
  for (let i = 0; i < sleepers.length; i++) if (sleepers[i]!.enemyId === e.id) return true;
  return false;
}

/** Lasting damage, retaliation, allies and reactions leave a sleeper asleep. */
function isWakingHit(opts: DamageOpts): boolean {
  return !!opts.heroHit && opts.hitHeroHit !== false && !opts.noImpact;
}

/** Multiplies a hit on this enemy: Pack Howl for the team and its allies, and the blow that wakes a sleeper. */
export function forestHitFactor(game: Game, e: EnemyState, source: string, opts: DamageOpts): number {
  const kits = game.forestKits;
  let factor = 1;
  if (kits.howlT > 0 && (opts.heroHit || source === 'assist')) factor *= FOREST_KITS.packHowl.damageMul;
  if (kits.sleepers.length === 0 || !isWakingHit(opts)) return factor;
  for (let i = 0; i < kits.sleepers.length; i++) {
    const s = kits.sleepers[i]!;
    if (s.enemyId !== e.id) continue;
    kits.sleepers.splice(i, 1);
    if (e.state === 'stunned' && e.stunT <= s.remaining + 1e-3) e.stunT = Math.max(0, s.stunBefore);
    return factor * FOREST_KITS.dreamDust.wakeMul;
  }
  return factor;
}

export function castBrambleRun(game: Game, hero: HeroState, ctx: AbilityCastCtx): boolean {
  const cfg = FOREST_KITS.brambleRun;
  begin(game, hero, 'q', cfg.cooldown);
  hero.dashKind = null;
  hero.dashT = cfg.distance / cfg.speed;
  hero.dashDirX = ctx.aimX;
  hero.dashDirZ = ctx.aimZ;
  hero.dashIgniteT = 0;
  hero.dashHits.clear();
  hero.invuln = Math.max(hero.invuln, cfg.invuln);
  hero.yaw = yawFromDir(ctx.aimX, ctx.aimZ);
  setAnim(hero.anim, 'charge', hero.dashT);
  sfx(game, 'briar', hero.x, hero.z, 0.8, 1);
  game.forestKits.strips.push({
    heroIndex: hero.index,
    x0: hero.x,
    z0: hero.z,
    x1: hero.x,
    z1: hero.z,
    radius: cfg.briarRadius,
    growing: true,
    remaining: cfg.briarTime,
    tickT: cfg.briarTick,
    castId: hero.castId,
    rooted: new Set(),
    view: null,
  });
  return true;
}

export function updateBrambleRun(game: Game, hero: HeroState, dt: number): void {
  const cfg = FOREST_KITS.brambleRun;
  const step = cfg.speed * Math.min(dt, hero.dashT);
  hero.dashT = hero.dashT - dt > 1e-6 ? hero.dashT - dt : 0;
  game.moveEntity(hero.x, hero.z, hero.dashDirX * step, hero.dashDirZ * step, hero.radius);
  hero.x = game.moveResX;
  hero.z = game.moveResZ;
  hero.y = 0;
  const { x, z, castId } = hero;
  for (const s of game.forestKits.strips) {
    if (!s.growing || s.heroIndex !== hero.index) continue;
    s.x1 = x;
    s.z1 = z;
  }
  hero.dashIgniteT -= dt;
  if (hero.dashIgniteT <= 0) {
    hero.dashIgniteT = cfg.trailInterval;
    game.vfx.burst('dashTrail', game.tmpVec.set(x, game.world.heightAt(x, z) + 0.35, z), {
      color: game.elementColor('earth'),
    });
  }
  game.abilityArea(x, z, cfg.radius, 'earth', castId);
  // Zero crystal damage: the footprint reaches blocks and cave crystals; pickup crystals are hurt once each.
  const hit = castHit(castId, hero.dashDirX, hero.dashDirZ);
  game.damageCrystalsAt(x, z, cfg.radius, 0, hit);
  for (const c of game.crystals) {
    if (!c.alive || hero.dashHits.has(c.id) || dist(c.x, c.z, x, z) > cfg.radius + c.radius) continue;
    hero.dashHits.add(c.id);
    game.damageCrystalsAt(c.x, c.z, c.radius + 0.1, cfg.damage * cfg.crystalFactor, hit);
  }
  for (let i = game.enemies.length - 1; i >= 0; i--) {
    const e = game.enemies[i];
    if (!e || !isValidTarget(e) || hero.dashHits.has(e.id)) continue;
    const dx = e.x - x;
    const dz = e.z - z;
    const d = Math.hypot(dx, dz);
    if (d > cfg.radius + e.radius) continue;
    hero.dashHits.add(e.id);
    damageEnemy(game, e, cfg.damage, 'earth', 'ability', {
      heroHit: true,
      heavy: true,
      ability: true,
      castId,
      knockback: cfg.knockback,
      dirX: dx / (d || 1),
      dirZ: dz / (d || 1),
    });
  }
  if (hero.dashT <= 0) endAnim(hero, 'charge');
}

export function castPackHowl(game: Game, hero: HeroState): boolean {
  const cfg = FOREST_KITS.packHowl;
  begin(game, hero, 'e', cfg.cooldown);
  setAnim(hero.anim, 'cast', cfg.castAnim);
  sfx(game, 'howl', hero.x, hero.z, 0.85, 1);
  const { x, z } = hero;
  game.forestKits.howlT = cfg.duration;
  burst(game, 'earthBurst', x, z, 0.35, 1.8);
  game.addFxRing(x, z, 0x6fa04a, 0.8, cfg.radius, 0.5);
  game.abilityArea(x, z, cfg.radius, 'earth', hero.castId);
  game.damageCrystalsAt(x, z, cfg.radius, 0, castHit(hero.castId));
  for (let i = 0; i < game.enemies.length; i++) {
    const e = game.enemies[i]!;
    if (!isValidTarget(e) || e.wavering || dist(e.x, e.z, x, z) > cfg.radius + e.radius) continue;
    staggerEnemy(game, e, cfg.flinch);
  }
  return true;
}

function tickDusks(kits: ForestKitState, dt: number): void {
  for (let i = kits.dusks.length - 1; i >= 0; i--) {
    const d = kits.dusks[i]!;
    d.remaining -= dt;
    if (d.remaining > 1e-9) {
      d.view?.setProgress(clamp(d.remaining / FOREST_KITS.duskPounce.shadeTime, 0, 1));
      continue;
    }
    d.view?.destroy();
    kits.dusks.splice(i, 1);
  }
}

function tickLives(game: Game, kits: ForestKitState, dt: number): void {
  while (kits.claws.length > 0) clawBack(game, kits.claws.pop()!);
  for (let i = kits.lives.length - 1; i >= 0; i--) {
    const life = kits.lives[i]!;
    const hero = game.heroes[life.heroIndex];
    life.remaining -= dt;
    if (hero && !hero.down && life.remaining > 1e-9) continue;
    kits.lives.splice(i, 1);
    if (hero && !hero.down) refundNineLives(hero);
  }
}

/** Moves the light towards what the hero aims at now. */
function steerBeam(game: Game, beam: MoonbeamState, hero: HeroState, dt: number): void {
  const cfg = FOREST_KITS.moonbeam;
  const frame = game.frame;
  let gx = beam.x;
  let gz = beam.z;
  const target = hero.targetId >= 0 ? findEnemy(game, hero.targetId) : null;
  const cursorD = Math.hypot(frame.cursorX - hero.x, frame.cursorZ - hero.z);
  if (target) {
    gx = target.x;
    gz = target.z;
  } else if (frame.autoAim) {
    let best = Infinity;
    for (let i = 0; i < game.enemies.length; i++) {
      const e = game.enemies[i]!;
      const d = dist(e.x, e.z, beam.x, beam.z);
      if (!isValidTarget(e) || e.wavering || d >= best) continue;
      best = d;
      gx = e.x;
      gz = e.z;
    }
  } else if (frame.facingCone > 0) {
    // Without a cursor the light lies a set distance ahead, like every aimed cast.
    gx = hero.x + Math.sin(hero.yaw) * cfg.ahead;
    gz = hero.z + Math.cos(hero.yaw) * cfg.ahead;
  } else if (Number.isFinite(cursorD) && cursorD > 0.5) {
    gx = frame.cursorX;
    gz = frame.cursorZ;
  }
  const hd = dist(gx, gz, hero.x, hero.z);
  if (hd > cfg.leash) {
    gx = hero.x + ((gx - hero.x) / hd) * cfg.leash;
    gz = hero.z + ((gz - hero.z) / hd) * cfg.leash;
  }
  const d = dist(gx, gz, beam.x, beam.z);
  if (d < 1e-4) return;
  const step = Math.min(d, cfg.speed * dt);
  beam.x += ((gx - beam.x) / d) * step;
  beam.z += ((gz - beam.z) / d) * step;
}

function tickBeams(game: Game, kits: ForestKitState, dt: number): void {
  const cfg = FOREST_KITS.moonbeam;
  for (let i = kits.beams.length - 1; i >= 0; i--) {
    const beam = kits.beams[i]!;
    const hero = game.heroes[beam.heroIndex];
    if (!hero || hero.down) {
      kits.beams.splice(i, 1);
      continue;
    }
    steerBeam(game, beam, hero, dt);
    beam.remaining -= dt;
    beam.tickT -= dt;
    if (beam.tickT <= 1e-9) {
      beam.tickT += cfg.tick;
      const { x, z, castId } = beam;
      burst(game, 'lightBurst', x, z, 0.3, cfg.radius * 0.8);
      sfx(game, 'lightBurst', x, z, 0.25, 1.3);
      game.abilityArea(x, z, cfg.radius, 'light', castId);
      game.damageCrystalsAt(x, z, cfg.radius, cfg.damage * cfg.crystalFactor, castHit(castId));
      for (let j = game.enemies.length - 1; j >= 0; j--) {
        const e = game.enemies[j];
        if (!e || !isValidTarget(e) || dist(e.x, e.z, x, z) > cfg.radius + e.radius) continue;
        damageEnemy(game, e, cfg.damage, 'light', 'ability', {
          heroHit: true,
          hitHeavy: true,
          ability: true,
          castId,
          knockback: 0,
          dirX: 0,
          dirZ: 1,
          silentSound: true,
          noImpact: true,
        });
      }
    }
    if (beam.remaining <= 1e-9) kits.beams.splice(i, 1);
  }
}

function tickSleepers(game: Game, kits: ForestKitState, dt: number): void {
  for (let i = kits.sleepers.length - 1; i >= 0; i--) {
    const s = kits.sleepers[i]!;
    s.remaining -= dt;
    s.stunBefore -= dt;
    const e = findEnemy(game, s.enemyId);
    if (s.remaining <= 1e-9 || !e || e.state !== 'stunned') kits.sleepers.splice(i, 1);
  }
}

function distToStrip(s: BriarStripState, x: number, z: number): number {
  const dx = s.x1 - s.x0;
  const dz = s.z1 - s.z0;
  const l2 = dx * dx + dz * dz;
  const k = l2 > 1e-8 ? clamp(((x - s.x0) * dx + (z - s.z0) * dz) / l2, 0, 1) : 0;
  return dist(x, z, s.x0 + dx * k, s.z0 + dz * k);
}

function tickStrips(game: Game, kits: ForestKitState, dt: number): void {
  const cfg = FOREST_KITS.brambleRun;
  for (let i = kits.strips.length - 1; i >= 0; i--) {
    const s = kits.strips[i]!;
    if (s.growing) {
      if (game.heroes[s.heroIndex]!.dashT > 0) continue;
      s.growing = false;
      const length = dist(s.x0, s.z0, s.x1, s.z1);
      const dir = yawFromDir(s.x1 - s.x0, s.z1 - s.z0);
      s.view = game.vfx.telegraph(
        { kind: 'line', x: s.x0, z: s.z0, dir, length, width: s.radius * 2 },
        false,
        game.elementColor('earth')
      );
      s.view.setProgress(1);
      for (let k = 0; k <= 2; k++) {
        burst(game, 'briarBurst', lerp(s.x0, s.x1, k / 2), lerp(s.z0, s.z1, k / 2), 0.1, s.radius);
      }
    } else {
      s.remaining -= dt;
      s.tickT -= dt;
    }
    const tick = s.tickT <= 1e-9;
    if (tick) s.tickT += cfg.briarTick;
    for (let j = game.enemies.length - 1; j >= 0; j--) {
      const e = game.enemies[j];
      if (!e || !isValidTarget(e) || distToStrip(s, e.x, e.z) > s.radius + e.radius) continue;
      if (!s.rooted.has(e.id) && !e.isBoss && !e.rootImmune && !e.wavering && e.state !== 'frozen') {
        s.rooted.add(e.id);
        staggerEnemy(game, e, cfg.root);
      }
      if (!tick) continue;
      damageEnemy(game, e, cfg.briarDamage, null, 'ability', {
        heroHit: true,
        hitHeroHit: false,
        hitHeavy: true,
        ability: true,
        castId: s.castId,
        knockback: 0,
        dirX: 0,
        dirZ: 1,
        silentSound: true,
        noImpact: true,
      });
    }
    if (s.remaining > 1e-9) continue;
    s.view?.destroy();
    kits.strips.splice(i, 1);
  }
}

export function forestKitStep(game: Game, dt: number): void {
  const kits = game.forestKits;
  if (kits.howlT > 0) kits.howlT = kits.howlT - dt > 1e-9 ? kits.howlT - dt : 0;
  tickDusks(kits, dt);
  tickLives(game, kits, dt);
  tickSleepers(game, kits, dt);
  tickBeams(game, kits, dt);
  tickStrips(game, kits, dt);
}
