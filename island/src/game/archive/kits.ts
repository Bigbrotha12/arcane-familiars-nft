import type { Element, ProjectileView, TelegraphView, VfxName } from '../../core/contracts.ts';
import type { AbilityCastCtx } from '../abilities.ts';
import { leaveAttack } from '../attack-chain.ts';
import type { DamageOpts } from '../combat.ts';
import { damageEnemy, sfx } from '../combat.ts';
import type { EnemyState, HeroState } from '../entities.ts';
import { setAnim } from '../entities.ts';
import type { Game } from '../sim.ts';
import type { HitInfo } from '../stages/types.ts';
import { clamp, dist, yawFromDir } from '../util.ts';

export const ARCHIVE_KITS = {
  flourish: {
    cooldown: 8,
    usefulRange: 6,
    distance: 6,
    duration: 0.5,
    /** How far the S swings out to each side. */
    swing: 1,
    radius: 1.5,
    damage: 14,
    knockback: 0.4,
    invuln: 0.3,
    inkTime: 2.5,
    inkRadius: 1.2,
    inkSpacing: 1.3,
    inkTick: 0.5,
    inkDamage: 5,
    slow: 0.35,
    slowTime: 0.2,
    crystalFactor: 0.5,
  },
  rewrite: { cooldown: 12, usefulRange: 6, power: 0.7 },
  wardStone: {
    cooldown: 13,
    usefulRange: 5,
    range: 5,
    ahead: 2,
    radius: 3,
    duration: 5,
    guard: 0.4,
    burnDps: 5,
    /** Enemies burn on this long after leaving the rune. */
    burnTime: 1,
    /** A rune written in ink cannot burn: it stings this often instead. */
    inkTick: 0.5,
    crystalDamage: 8,
    castAnim: 0.4,
  },
  tabletToss: {
    cooldown: 9,
    usefulRange: 9,
    range: 9,
    ahead: 7,
    /** Half the angle in which an unlocked throw still finds an enemy. */
    aimCone: 0.35,
    speed: 17,
    radius: 0.5,
    damage: 20,
    knockback: 0.6,
    targets: 4,
    leap: 7,
    /** Seconds off the cooldown for each enemy hit beyond the first. */
    refund: 1,
    maxOut: 3,
    maxBack: 2,
    crystalFactor: 0.5,
    castAnim: 0.35,
  },
  thousandCranes: {
    cooldown: 13,
    usefulRange: 3.6,
    radius: 2.6,
    duration: 4,
    cranes: 8,
    damage: 7,
    interval: 0.7,
    crystalFactor: 0.5,
    castAnim: 0.4,
  },
  foldAway: {
    cooldown: 11,
    usefulRange: 0,
    duration: 0.8,
    speedMul: 1.3,
    radius: 3,
    damage: 12,
    push: 3,
    crystalFactor: 0.5,
    castAnim: 0.3,
  },
} as const;

/** The ink a Flourish leaves: overlapping pools along the S. */
export interface InkTrailState {
  heroIndex: number;
  points: { x: number; z: number; view: TelegraphView }[];
  radius: number;
  /** Still growing behind the glide. */
  growing: boolean;
  remaining: number;
  tickT: number;
  castId: number;
}

export interface WardState {
  x: number;
  z: number;
  radius: number;
  remaining: number;
  /** Part of the damage it keeps from heroes inside. */
  guard: number;
  tickT: number;
  castId: number;
  view: TelegraphView;
}

export interface TabletState {
  heroIndex: number;
  x: number;
  z: number;
  /** The enemy it flies to, or -1 on its way to goalX, goalZ. */
  targetId: number;
  goalX: number;
  goalZ: number;
  returning: boolean;
  /** Seconds in the current direction. */
  t: number;
  /** Enemies hit, in order. */
  hits: number[];
  /** Crystals already struck. */
  struck: Set<number>;
  castId: number;
  view: ProjectileView;
}

export interface CranesState {
  heroIndex: number;
  /** Seconds since the cast. */
  t: number;
  beatT: number;
  castId: number;
  /** When each enemy may be struck again, on the clock of `t`. */
  nextHit: Map<number, number>;
}

export interface FoldState {
  heroIndex: number;
  remaining: number;
  castId: number;
}

export interface ArchiveKitState {
  inks: InkTrailState[];
  wards: WardState[];
  tablets: TabletState[];
  cranes: CranesState[];
  folds: FoldState[];
}

export function createArchiveKitState(): ArchiveKitState {
  return { inks: [], wards: [], tablets: [], cranes: [], folds: [] };
}

function destroyInk(ink: InkTrailState): void {
  for (const p of ink.points) p.view.destroy();
}

export function clearArchiveKitState(game: Game): void {
  const kits = game.archiveKits;
  for (const ink of kits.inks) destroyInk(ink);
  for (const w of kits.wards) w.view.destroy();
  for (const t of kits.tablets) t.view.destroy(false);
  for (const f of kits.folds) endFoldGuard(game, f);
  kits.inks.length = 0;
  kits.wards.length = 0;
  kits.tablets.length = 0;
  kits.cranes.length = 0;
  kits.folds.length = 0;
  for (const hero of game.heroes) {
    if (hero.id !== 'quillcoil' || hero.dashKind !== null || hero.dashT <= 0) continue;
    hero.dashT = 0;
    endLeapAnim(hero);
  }
}

/** Cranes and the fold belong to the hero and end with a swap; ink, runes and a thrown tablet stay. */
export function archiveOnHeroSwap(game: Game, hero: HeroState): void {
  const { cranes, folds } = game.archiveKits;
  for (let i = cranes.length - 1; i >= 0; i--) if (cranes[i]!.heroIndex === hero.index) cranes.splice(i, 1);
  for (let i = folds.length - 1; i >= 0; i--) {
    if (folds[i]!.heroIndex !== hero.index) continue;
    endFoldGuard(game, folds[i]!);
    folds.splice(i, 1);
  }
}

/** Only what the fold itself gave; a longer protection from elsewhere stays. */
function endFoldGuard(game: Game, fold: FoldState): void {
  const hero = game.heroes[fold.heroIndex];
  if (hero && hero.invuln <= fold.remaining + 0.05) hero.invuln = 0;
}

/** Factor on the damage a hero takes: the strongest rune it stands in. */
export function archiveGuardFactor(game: Game, hero: HeroState): number {
  let guard = 0;
  for (const w of game.archiveKits.wards) {
    if (w.guard > guard && dist(hero.x, hero.z, w.x, w.z) <= w.radius) guard = w.guard;
  }
  return 1 - guard;
}

export function foldActive(game: Game, hero: HeroState): boolean {
  for (const f of game.archiveKits.folds) if (f.heroIndex === hero.index) return true;
  return false;
}

export function archiveSpeedMul(game: Game, hero: HeroState): number {
  return foldActive(game, hero) ? ARCHIVE_KITS.foldAway.speedMul : 1;
}

function isValidTarget(e: EnemyState): boolean {
  return e.state !== 'dead' && e.state !== 'purified' && e.graceT <= 0;
}

function castHit(castId: number, dirX = 0, dirZ = 0): HitInfo {
  return { heroHit: true, heavy: true, ability: true, dirX, dirZ, castId };
}

function elementOf(game: Game, castId: number, element: Element): Element {
  return game.castElement.get(castId) ?? element;
}

function begin(game: Game, hero: HeroState, slot: 'q' | 'e', cooldown: number): void {
  game.beginCast(hero);
  hero.cooldowns[slot] = cooldown;
  leaveAttack(hero);
  hero.vx = 0;
  hero.vz = 0;
}

function endLeapAnim(hero: HeroState): void {
  if (hero.anim.name !== 'leap') return;
  hero.anim.name = null;
  hero.anim.seq++;
}

/** A burst in the look of the ability, or in ink when it was rewritten. */
function burst(game: Game, castId: number, name: VfxName, x: number, z: number, y: number, radius: number): void {
  const look = game.castElement.has(castId) ? 'inkSplash' : name;
  game.vfx.burst(look, game.tmpVec.set(x, game.world.heightAt(x, z) + y, z), { radius });
}

function strikeEnemy(
  game: Game,
  e: EnemyState,
  fromX: number,
  fromZ: number,
  damage: number,
  element: Element | null,
  castId: number,
  knockback: number,
  extra?: DamageOpts
): void {
  const d = dist(e.x, e.z, fromX, fromZ);
  damageEnemy(game, e, damage, element, 'ability', {
    heroHit: true,
    heavy: true,
    ability: true,
    castId,
    knockback,
    dirX: d > 1e-4 ? (e.x - fromX) / d : 0,
    dirZ: d > 1e-4 ? (e.z - fromZ) / d : 1,
    ...extra,
  });
}

/** Lasting damage: no blow of the player, so it sets off nothing. */
function sting(game: Game, e: EnemyState, damage: number, castId: number): void {
  damageEnemy(game, e, damage, null, 'ability', {
    heroHit: true,
    hitHeroHit: false,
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

/** A body moving through props: it reaches blocks at every step, pickup crystals are hurt once each. */
function sweepProps(
  game: Game,
  x: number,
  z: number,
  radius: number,
  crystalDamage: number,
  hit: HitInfo,
  struck: Set<number>
): void {
  game.damageCrystalsAt(x, z, radius, 0, hit);
  for (const c of game.crystals) {
    if (!c.alive || struck.has(c.id) || dist(c.x, c.z, x, z) > radius + c.radius) continue;
    struck.add(c.id);
    game.damageCrystalsAt(c.x, c.z, c.radius + 0.1, crystalDamage, hit);
  }
}

// ---------------------------------------------------------------- Quillcoil

export function castFlourish(game: Game, hero: HeroState, ctx: AbilityCastCtx): boolean {
  const cfg = ARCHIVE_KITS.flourish;
  begin(game, hero, 'q', cfg.cooldown);
  hero.dashKind = null;
  hero.dashT = cfg.duration;
  hero.dashDirX = ctx.aimX;
  hero.dashDirZ = ctx.aimZ;
  hero.dashHits.clear();
  hero.invuln = Math.max(hero.invuln, cfg.invuln);
  hero.yaw = yawFromDir(ctx.aimX, ctx.aimZ);
  setAnim(hero.anim, 'leap', cfg.duration);
  sfx(game, 'waterCast', hero.x, hero.z, 0.8, 1);
  const ink: InkTrailState = {
    heroIndex: hero.index,
    points: [],
    radius: cfg.inkRadius,
    growing: true,
    remaining: cfg.inkTime,
    tickT: cfg.inkTick,
    castId: hero.castId,
  };
  game.archiveKits.inks.push(ink);
  dropInk(game, ink, hero.x, hero.z);
  game.abilityArea(hero.x, hero.z, cfg.radius, 'water', hero.castId);
  return true;
}

function dropInk(game: Game, ink: InkTrailState, x: number, z: number): void {
  const view = game.vfx.telegraph({ kind: 'circle', x, z, radius: ink.radius }, false, 0x1c4a5c);
  view.setProgress(1);
  ink.points.push({ x, z, view });
  burst(game, ink.castId, 'inkSplash', x, z, 0.15, ink.radius);
}

export function updateFlourish(game: Game, hero: HeroState, dt: number): void {
  const cfg = ARCHIVE_KITS.flourish;
  const from = 1 - hero.dashT / cfg.duration;
  hero.dashT = hero.dashT - dt > 1e-6 ? hero.dashT - dt : 0;
  const to = 1 - hero.dashT / cfg.duration;
  const along = (to - from) * cfg.distance;
  const side = (Math.sin(to * Math.PI * 2) - Math.sin(from * Math.PI * 2)) * cfg.swing;
  const mx = hero.dashDirX * along + hero.dashDirZ * side;
  const mz = hero.dashDirZ * along - hero.dashDirX * side;
  game.moveEntity(hero.x, hero.z, mx, mz, hero.radius);
  hero.x = game.moveResX;
  hero.z = game.moveResZ;
  hero.y = 0;
  hero.yaw = yawFromDir(mx, mz);
  const { x, z, castId } = hero;
  for (const ink of game.archiveKits.inks) {
    if (!ink.growing || ink.heroIndex !== hero.index) continue;
    const last = ink.points[ink.points.length - 1]!;
    if (dist(last.x, last.z, x, z) >= cfg.inkSpacing) dropInk(game, ink, x, z);
  }
  game.abilityArea(x, z, cfg.radius, 'water', castId);
  const l = Math.hypot(mx, mz) || 1;
  sweepProps(game, x, z, cfg.radius, cfg.damage * cfg.crystalFactor, castHit(castId, mx / l, mz / l), hero.dashHits);
  for (let i = game.enemies.length - 1; i >= 0; i--) {
    const e = game.enemies[i];
    if (!e || !isValidTarget(e) || hero.dashHits.has(e.id) || dist(e.x, e.z, x, z) > cfg.radius + e.radius) continue;
    hero.dashHits.add(e.id);
    strikeEnemy(game, e, x, z, cfg.damage, 'water', castId, cfg.knockback);
  }
  if (hero.dashT <= 0) endLeapAnim(hero);
}

function inInk(ink: InkTrailState, e: EnemyState): boolean {
  for (const p of ink.points) if (dist(e.x, e.z, p.x, p.z) <= ink.radius + e.radius) return true;
  return false;
}

function tickInks(game: Game, kits: ArchiveKitState, dt: number): void {
  const cfg = ARCHIVE_KITS.flourish;
  for (let i = kits.inks.length - 1; i >= 0; i--) {
    const ink = kits.inks[i]!;
    if (ink.growing) {
      if (game.heroes[ink.heroIndex]!.dashT > 0) continue;
      ink.growing = false;
    } else {
      ink.remaining -= dt;
      ink.tickT -= dt;
    }
    const tick = ink.tickT <= 1e-9;
    if (tick) ink.tickT += cfg.inkTick;
    for (let j = game.enemies.length - 1; j >= 0; j--) {
      const e = game.enemies[j];
      if (!e || !isValidTarget(e) || !inInk(ink, e)) continue;
      e.slowT = Math.max(e.slowT, cfg.slowTime);
      e.slowFactor = Math.min(e.slowFactor, 1 - cfg.slow);
      if (tick) sting(game, e, cfg.inkDamage, ink.castId);
    }
    if (ink.remaining > 1e-9) {
      const left = clamp(ink.remaining / cfg.inkTime, 0, 1);
      for (const p of ink.points) p.view.setProgress(left);
      continue;
    }
    destroyInk(ink);
    kits.inks.splice(i, 1);
  }
}

// ---------------------------------------------------------------- Glyphstone

export function castWardStone(game: Game, hero: HeroState, ctx: AbilityCastCtx, spot: { x: number; z: number }) {
  const cfg = ARCHIVE_KITS.wardStone;
  begin(game, hero, 'q', cfg.cooldown);
  hero.yaw = yawFromDir(ctx.aimX, ctx.aimZ);
  setAnim(hero.anim, 'cast', cfg.castAnim);
  const { x, z } = spot;
  const { castId } = hero;
  const color = game.elementColor(elementOf(game, castId, 'fire'));
  const view = game.vfx.telegraph({ kind: 'circle', x, z, radius: cfg.radius }, false, color);
  view.setProgress(1);
  game.archiveKits.wards.push({
    x,
    z,
    radius: cfg.radius,
    remaining: cfg.duration,
    guard: cfg.guard * game.powerOf(castId),
    tickT: cfg.inkTick,
    castId,
    view,
  });
  burst(game, castId, 'fireBurst', x, z, 0.3, cfg.radius);
  sfx(game, 'tabletStamp', x, z, 0.85, 0.9);
  game.shake(0.15);
  game.abilityArea(x, z, cfg.radius, 'fire', castId);
  game.damageCrystalsAt(x, z, cfg.radius, cfg.crystalDamage, castHit(castId));
  return true;
}

function tickWards(game: Game, kits: ArchiveKitState, dt: number): void {
  const cfg = ARCHIVE_KITS.wardStone;
  for (let i = kits.wards.length - 1; i >= 0; i--) {
    const w = kits.wards[i]!;
    const ink = game.castElement.has(w.castId);
    w.remaining -= dt;
    w.tickT -= dt;
    const tick = w.tickT <= 1e-9;
    if (tick) w.tickT += cfg.inkTick;
    for (let j = game.enemies.length - 1; j >= 0; j--) {
      const e = game.enemies[j];
      if (!e || !isValidTarget(e) || dist(e.x, e.z, w.x, w.z) > w.radius + e.radius) continue;
      if (ink) {
        if (tick) sting(game, e, cfg.burnDps * cfg.inkTick, w.castId);
      } else {
        e.burnT = Math.max(e.burnT, cfg.burnTime);
        e.burnDps = Math.max(e.burnDps, cfg.burnDps * game.powerOf(w.castId));
      }
    }
    if (w.remaining > 1e-9) {
      w.view.setProgress(clamp(w.remaining / cfg.duration, 0, 1));
      continue;
    }
    w.view.destroy();
    kits.wards.splice(i, 1);
  }
}

function findEnemy(game: Game, id: number): EnemyState | null {
  for (const e of game.enemies) if (e.id === id && isValidTarget(e)) return e;
  return null;
}

/** Flies to the target when it is an enemy, otherwise to the spot. */
export function castTabletToss(game: Game, hero: HeroState, ctx: AbilityCastCtx, spot: { x: number; z: number }) {
  const cfg = ARCHIVE_KITS.tabletToss;
  begin(game, hero, 'e', cfg.cooldown);
  hero.yaw = yawFromDir(ctx.aimX, ctx.aimZ);
  setAnim(hero.anim, 'cast', cfg.castAnim);
  sfx(game, 'tabletStamp', hero.x, hero.z, 0.75, 1.15);
  const { x, z, castId } = hero;
  game.archiveKits.tablets.push({
    heroIndex: hero.index,
    x,
    z,
    targetId: ctx.target && findEnemy(game, ctx.target.id) ? ctx.target.id : -1,
    goalX: spot.x,
    goalZ: spot.z,
    returning: false,
    t: 0,
    hits: [],
    struck: new Set(),
    castId,
    view: game.vfx.projectile(elementOf(game, castId, 'fire'), cfg.radius),
  });
  return true;
}

/** The nearest enemy it has not hit; wavering ones are left for the player to tame. */
function nextLeap(game: Game, tablet: TabletState): EnemyState | null {
  const cfg = ARCHIVE_KITS.tabletToss;
  if (tablet.hits.length >= cfg.targets) return null;
  let best: EnemyState | null = null;
  let bestD = Infinity;
  for (const e of game.enemies) {
    if (!isValidTarget(e) || e.wavering || tablet.hits.includes(e.id)) continue;
    const d = dist(e.x, e.z, tablet.x, tablet.z);
    if (d > cfg.leap || d >= bestD) continue;
    best = e;
    bestD = d;
  }
  return best;
}

function leapOn(game: Game, tablet: TabletState): void {
  const next = nextLeap(game, tablet);
  tablet.targetId = next ? next.id : -1;
  if (next) return;
  tablet.returning = true;
  tablet.t = 0;
}

function catchTablet(game: Game, tablet: TabletState): void {
  const cfg = ARCHIVE_KITS.tabletToss;
  const hero = game.heroes[tablet.heroIndex]!;
  // A rewritten one belongs to another ability than the one cooling down.
  if (hero.down || game.castElement.has(tablet.castId)) return;
  hero.cooldowns.e = Math.max(0, hero.cooldowns.e - cfg.refund * Math.max(0, tablet.hits.length - 1));
}

/** Moves one step; true when it is back. */
function flyTablet(game: Game, tablet: TabletState, dt: number): boolean {
  const cfg = ARCHIVE_KITS.tabletToss;
  tablet.t += dt;
  const step = cfg.speed * dt;
  let reach = 0;
  let target: EnemyState | null = null;
  if (!tablet.returning && tablet.t > cfg.maxOut) {
    tablet.returning = true;
    tablet.t = 0;
  }
  if (!tablet.returning && tablet.targetId >= 0) {
    target = findEnemy(game, tablet.targetId);
    if (!target) leapOn(game, tablet);
    if (tablet.targetId >= 0) target = findEnemy(game, tablet.targetId);
  }
  if (tablet.returning) {
    const hero = game.activeHero();
    tablet.goalX = hero.x;
    tablet.goalZ = hero.z;
    reach = hero.radius;
  } else if (target) {
    tablet.goalX = target.x;
    tablet.goalZ = target.z;
    reach = target.radius;
  }
  const dx = tablet.goalX - tablet.x;
  const dz = tablet.goalZ - tablet.z;
  const d = Math.hypot(dx, dz);
  const move = Math.min(d, step);
  const ux = d > 1e-4 ? dx / d : 0;
  const uz = d > 1e-4 ? dz / d : 1;
  tablet.x += ux * move;
  tablet.z += uz * move;
  const { x, z, castId } = tablet;
  tablet.view.setPosition(x, game.world.heightAt(x, z) + 0.9, z);
  if (tablet.returning) return d - move <= reach || tablet.t > cfg.maxBack;
  game.abilityArea(x, z, cfg.radius, 'fire', castId);
  sweepProps(game, x, z, cfg.radius, cfg.damage * cfg.crystalFactor, castHit(castId, ux, uz), tablet.struck);
  if (d - move > reach) return false;
  if (target) {
    tablet.hits.push(target.id);
    burst(game, castId, 'fireBurst', x, z, 0.8, 0.9);
    strikeEnemy(game, target, x - ux, z - uz, cfg.damage, 'fire', castId, cfg.knockback);
  }
  leapOn(game, tablet);
  return false;
}

function tickTablets(game: Game, kits: ArchiveKitState, dt: number): void {
  for (let i = kits.tablets.length - 1; i >= 0; i--) {
    const tablet = kits.tablets[i];
    if (!tablet || !flyTablet(game, tablet, dt)) continue;
    catchTablet(game, tablet);
    tablet.view.destroy(false);
    kits.tablets.splice(i, 1);
  }
}

// ---------------------------------------------------------------- Foldwing

export function castThousandCranes(game: Game, hero: HeroState): boolean {
  const cfg = ARCHIVE_KITS.thousandCranes;
  begin(game, hero, 'q', cfg.cooldown);
  setAnim(hero.anim, 'cast', cfg.castAnim);
  sfx(game, 'paperFold', hero.x, hero.z, 0.85, 1);
  burst(game, hero.castId, 'pageBurst', hero.x, hero.z, 0.5, cfg.radius);
  game.archiveKits.cranes.push({
    heroIndex: hero.index,
    t: 0,
    beatT: 0,
    castId: hero.castId,
    nextHit: new Map(),
  });
  return true;
}

function tickCranes(game: Game, kits: ArchiveKitState, dt: number): void {
  const cfg = ARCHIVE_KITS.thousandCranes;
  for (let i = kits.cranes.length - 1; i >= 0; i--) {
    const c = kits.cranes[i]!;
    const hero = game.heroes[c.heroIndex]!;
    c.t += dt;
    if (hero.down || c.t > cfg.duration + 1e-9) {
      kits.cranes.splice(i, 1);
      continue;
    }
    const { castId } = c;
    c.beatT -= dt;
    if (c.beatT <= 1e-9) {
      c.beatT += cfg.interval;
      game.abilityArea(hero.x, hero.z, cfg.radius, 'wind', castId);
      game.damageCrystalsAt(hero.x, hero.z, cfg.radius, cfg.damage * cfg.crystalFactor, castHit(castId));
    }
    for (let j = game.enemies.length - 1; j >= 0; j--) {
      const e = game.enemies[j];
      if (!e || !isValidTarget(e) || dist(e.x, e.z, hero.x, hero.z) > cfg.radius + e.radius) continue;
      if (c.t < (c.nextHit.get(e.id) ?? 0) - 1e-9) continue;
      c.nextHit.set(e.id, c.t + cfg.interval);
      burst(game, castId, 'pageBurst', e.x, e.z, 0.7, 0.7);
      sfx(game, 'paperFold', e.x, e.z, 0.3, 1.3);
      strikeEnemy(game, e, hero.x, hero.z, cfg.damage, 'wind', castId, 0, { silentSound: true, noImpact: true });
    }
  }
}

export function castFoldAway(game: Game, hero: HeroState): boolean {
  const cfg = ARCHIVE_KITS.foldAway;
  begin(game, hero, 'e', cfg.cooldown);
  hero.invuln = Math.max(hero.invuln, cfg.duration);
  setAnim(hero.anim, 'dodge', cfg.duration);
  sfx(game, 'paperFold', hero.x, hero.z, 0.8, 1.15);
  game.archiveKits.folds.push({ heroIndex: hero.index, remaining: cfg.duration, castId: hero.castId });
  return true;
}

function unfold(game: Game, hero: HeroState, castId: number): void {
  const cfg = ARCHIVE_KITS.foldAway;
  const { x, z } = hero;
  if (!hero.attacking) setAnim(hero.anim, 'cast', cfg.castAnim);
  burst(game, castId, 'pageBurst', x, z, 0.4, cfg.radius);
  burst(game, castId, 'windBurst', x, z, 0.4, cfg.radius);
  sfx(game, 'windCast', x, z, 0.8, 1.05);
  game.shake(0.15);
  game.abilityArea(x, z, cfg.radius, 'wind', castId);
  game.damageCrystalsAt(x, z, cfg.radius, cfg.damage * cfg.crystalFactor, castHit(castId));
  for (let i = game.enemies.length - 1; i >= 0; i--) {
    const e = game.enemies[i];
    if (!e || !isValidTarget(e) || dist(e.x, e.z, x, z) > cfg.radius + e.radius) continue;
    strikeEnemy(game, e, x, z, cfg.damage, 'wind', castId, cfg.push);
  }
}

function tickFolds(game: Game, kits: ArchiveKitState, dt: number): void {
  for (let i = kits.folds.length - 1; i >= 0; i--) {
    const fold = kits.folds[i]!;
    const hero = game.heroes[fold.heroIndex]!;
    fold.remaining -= dt;
    if (!hero.down && fold.remaining > 1e-9) continue;
    kits.folds.splice(i, 1);
    if (!hero.down) unfold(game, hero, fold.castId);
  }
}

export function archiveKitStep(game: Game, dt: number): void {
  const kits = game.archiveKits;
  tickInks(game, kits, dt);
  tickWards(game, kits, dt);
  tickTablets(game, kits, dt);
  tickCranes(game, kits, dt);
  tickFolds(game, kits, dt);
}
