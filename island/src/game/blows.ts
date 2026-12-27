import type { Element, PlayableId, ProjectileView, TelegraphView, VfxName } from '../core/contracts.ts';
import { cancelEnemyAttack, damageEnemy, sfx, staggerEnemy } from './combat.ts';
import type { EnemyState, HeroState } from './entities.ts';
import { setAnim } from './entities.ts';
import type { Game } from './sim.ts';
import { leapLanding } from './targeting.ts';
import { TUNING } from './tuning.ts';
import type { ChargedAttack } from './tuning.ts';
import { angleDiff, clamp, lerp } from './util.ts';

const C = TUNING.charge;

export type Spot = { x: number; z: number };
export type Target = (Spot & { radius: number }) | null;

/** What a flying blow looks like: a glowing shot, or one of the things `view/charged-kits.ts` draws. */
export type BlowLook = 'shot' | 'boulder' | 'moon' | 'blade' | 'drop';

/** The part of a charged attack that is still to come: it lands after a delay or strikes along its way. */
export interface Blow {
  heroId: PlayableId;
  element: Element;
  castId: number;
  t: number;
  dur: number;
  x: number;
  z: number;
  /** Above the ground. */
  y: number;
  look: BlowLook | null;
  /** Colour of a drop in place of that of its element. */
  tint?: number;
  size: number;
  view: ProjectileView | null;
  /** On the ground where it will land; fills up on the way. */
  mark: TelegraphView | null;
  step?: (blow: Blow, dt: number) => void;
  land?: (blow: Blow) => void;
}

interface Strike {
  x: number;
  z: number;
  castId: number;
  element: Element;
  damage: number;
  knockback: number;
  covers: (dx: number, dz: number, radius: number) => boolean;
  /** Direction of the push; away from the centre without one. */
  push?: Spot;
  /** Metres towards the centre in place of a push, never past it. */
  pull?: number;
  /** Struck already; whoever is struck now joins them. */
  struck?: Set<number>;
  stagger?: number;
  after?: (e: EnemyState) => void;
}

export function strike(game: Game, s: Strike): void {
  for (const e of game.enemies.slice()) {
    if (e.state === 'dead' || e.state === 'purified' || e.graceT > 0 || s.struck?.has(e.id)) continue;
    const dx = e.x - s.x;
    const dz = e.z - s.z;
    if (!s.covers(dx, dz, e.radius)) continue;
    s.struck?.add(e.id);
    const l = Math.hypot(dx, dz) || 1;
    const dir = s.push ?? { x: dx / l, z: dz / l };
    damageEnemy(game, e, s.damage, s.element, 'charged', {
      heroHit: true,
      heavy: true,
      ability: false,
      castId: s.castId,
      knockback: s.pull ? 0 : s.knockback,
      dirX: dir.x,
      dirZ: dir.z,
    });
    if (e.hp <= 0) continue;
    if (s.pull && !e.isBoss && !e.carryImmune && e.state !== 'frozen') {
      const by = Math.min(s.pull, Math.max(0, l - e.radius - 1)) / TUNING.impact.knockbackTau;
      e.vx -= (dx / l) * by;
      e.vz -= (dz / l) * by;
    }
    // Guardians are not thrown off their attack: without a cooldown that would hold them for good.
    if (!e.isBoss && !e.wavering) {
      cancelEnemyAttack(game, e);
      staggerEnemy(game, e, s.stagger ?? C.stagger);
    }
    s.after?.(e);
  }
}

export const circle =
  (r: number) =>
  (dx: number, dz: number, radius: number): boolean =>
    Math.hypot(dx, dz) <= r + radius;

export const lane =
  (dir: Spot, length: number, half: number) =>
  (dx: number, dz: number, r: number): boolean => {
    const along = dx * dir.x + dz * dir.z;
    return along >= -r && along <= length + r && Math.abs(dx * dir.z - dz * dir.x) <= half + r;
  };

export const fan =
  (yaw: number, reach: number, half: number, body: number) =>
  (dx: number, dz: number, r: number): boolean => {
    const d = Math.hypot(dx, dz);
    if (d > reach + r) return false;
    return d <= r + body + 0.3 || Math.abs(angleDiff(yaw, Math.atan2(dx, dz))) <= half;
  };

/** Strikes crystals and whatever else the stage has standing around. */
export function strikeProps(
  game: Game,
  castId: number,
  x: number,
  z: number,
  radius: number,
  damage: number,
  dir?: Spot
) {
  game.damageCrystalsAt(x, z, radius, damage, {
    heroHit: true,
    heavy: true,
    ability: false,
    dirX: dir?.x ?? 0,
    dirZ: dir?.z ?? 0,
    castId,
  });
}

/** A circle that strikes everything in it once, with the props inside. */
export function strikeCircle(
  game: Game,
  blow: Pick<Strike, 'x' | 'z' | 'castId' | 'element' | 'damage' | 'knockback'> &
    Partial<Pick<Strike, 'push' | 'struck' | 'stagger' | 'after' | 'pull'>>,
  radius: number
): void {
  strikeProps(game, blow.castId, blow.x, blow.z, radius, blow.damage, blow.push);
  strike(game, { ...blow, covers: circle(radius) });
}

export function slow(factor: number, seconds: number): (e: EnemyState) => void {
  return (e) => {
    e.slowFactor = e.slowT > 0 ? Math.min(e.slowFactor, factor) : factor;
    e.slowT = Math.max(e.slowT, seconds);
  };
}

export function burst(
  game: Game,
  name: VfxName,
  x: number,
  z: number,
  y: number,
  options: Parameters<Game['vfx']['burst']>[2]
) {
  game.vfx.burst(name, game.tmpVec.set(x, game.world.heightAt(x, z) + y, z), options);
}

export const ahead = (hero: Spot & { yaw: number }, away: number, turn = 0): Spot => ({
  x: hero.x + Math.sin(hero.yaw + turn) * away,
  z: hero.z + Math.cos(hero.yaw + turn) * away,
});

// ---------------------------------------------------------------- blows still to come

export function addBlow(
  game: Game,
  hero: HeroState,
  at: Spot,
  dur: number,
  rest: Partial<Pick<Blow, 'look' | 'tint' | 'size' | 'y' | 'mark' | 'step' | 'land'>>
): Blow {
  const blow: Blow = {
    heroId: hero.id,
    element: hero.element,
    castId: hero.attackCastId,
    t: 0,
    dur,
    x: at.x,
    z: at.z,
    y: 0.9,
    look: null,
    size: 1,
    view: null,
    mark: null,
    ...rest,
  };
  if (blow.look === 'shot') blow.view = game.vfx.projectile(blow.element, blow.size);
  showBlow(game, blow);
  game.blows.push(blow);
  return blow;
}

export function showBlow(game: Game, blow: Blow): void {
  blow.view?.setPosition(blow.x, game.world.heightAt(blow.x, blow.z) + blow.y, blow.z);
  blow.mark?.setProgress(blow.dur > 0 ? blow.t / blow.dur : 1);
}

export function hideBlow(blow: Blow): void {
  blow.view?.destroy(false);
  blow.mark?.destroy();
}

export function updateBlows(game: Game, dt: number): void {
  for (let i = game.blows.length - 1; i >= 0; i--) {
    const blow = game.blows[i]!;
    blow.t = Math.min(blow.dur, blow.t + dt);
    blow.step?.(blow, dt);
    showBlow(game, blow);
    if (blow.t < blow.dur - 1e-9) continue;
    game.blows.splice(i, 1);
    hideBlow(blow);
    blow.land?.(blow);
  }
}

export function clearBlows(game: Game): void {
  for (const blow of game.blows) hideBlow(blow);
  game.blows.length = 0;
}

/** Something thrown in an arc from the familiar to a spot. */
export function lob(
  game: Game,
  hero: HeroState,
  to: Spot,
  cfg: { flight: number; height: number },
  thing: Pick<Blow, 'look' | 'tint' | 'size'>,
  mark: TelegraphView,
  land: (blow: Blow) => void
): void {
  const from = ahead(hero, 0.6);
  addBlow(game, hero, from, cfg.flight, {
    ...thing,
    mark,
    y: 1.2,
    step: (b) => {
      const k = b.t / b.dur;
      b.x = lerp(from.x, to.x, k);
      b.z = lerp(from.z, to.z, k);
      b.y = 1.2 * (1 - k) + 0.4 * k + Math.sin(k * Math.PI) * cfg.height;
    },
    land,
  });
}

/** Where a throw or a leap comes down: on the target, or as far ahead as the cursor points. */
export function landing(game: Game, hero: HeroState, reach: number, target: Target, off: number): Spot {
  const to = leapLanding(hero.x, hero.z, reach, target, hero.yaw, clamp(off, 0.6, reach));
  game.moveEntity(hero.x, hero.z, to.x - hero.x, to.z - hero.z, hero.radius);
  return { x: game.moveResX, z: game.moveResZ };
}

export function shadowOf(game: Game, at: Spot, radius: number, element: Element) {
  return game.vfx.telegraph({ kind: 'circle', x: at.x, z: at.z, radius }, false, game.elementColor(element));
}

// ---------------------------------------------------------------- leaps

export function leapTo(
  game: Game,
  hero: HeroState,
  to: Spot,
  seconds: number,
  height: number,
  land: (game: Game, hero: HeroState) => void
): void {
  hero.leapKind = 'charged';
  hero.leapHeight = height;
  hero.leapLand = land;
  hero.leapT = 0;
  hero.leapDur = seconds;
  hero.leapStartX = hero.x;
  hero.leapStartZ = hero.z;
  hero.leapTargetX = to.x;
  hero.leapTargetZ = to.z;
  hero.vx = 0;
  hero.vz = 0;
  setAnim(hero.anim, 'leap', seconds);
  sfx(game, 'swing3', hero.x, hero.z, 0.6);
  burst(game, 'dust', hero.x, hero.z, 0.15, { radius: 1.1 });
}

export function updateChargedLeap(game: Game, hero: HeroState, dt: number): void {
  hero.leapT += dt;
  const k = clamp(hero.leapT / hero.leapDur, 0, 1);
  hero.x = lerp(hero.leapStartX, hero.leapTargetX, k);
  hero.z = lerp(hero.leapStartZ, hero.leapTargetZ, k);
  hero.y = Math.sin(k * Math.PI) * hero.leapHeight;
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
  hero.leapLand?.(game, hero);
  hero.leapLand = null;
}

/** The numbers every hit of this familiar's charged attack starts from, at the place it stands. */
export function from(hero: HeroState, def: ChargedAttack, at: Spot = hero) {
  return {
    x: at.x,
    z: at.z,
    castId: hero.attackCastId,
    element: hero.element,
    damage: def.damage,
    knockback: def.knockback,
  };
}

/** Wets the ground without the stage hearing of it, or a charged attack would harden lava all day. */
export function wet(game: Game, at: Spot, radius: number): void {
  game.world.soak(at.x, at.z, radius);
}

// ---------------------------------------------------------------- rows

/** Eruptions that run away from the familiar in one or more rows; each foe is struck by one of them only. */
export function eruptions(
  game: Game,
  hero: HeroState,
  def: ChargedAttack,
  cfg: { rows: readonly number[]; steps: number; gap: number },
  erupt: (at: Spot, step: number) => void,
  more: Partial<Pick<Strike, 'after' | 'stagger'>> = {}
): void {
  const struck = new Set<number>();
  const base = from(hero, def);
  const stride = (def.reach - def.size) / cfg.steps;
  for (let i = 1; i <= cfg.steps; i++) {
    for (const row of i === 1 ? [0] : cfg.rows) {
      const at = ahead(hero, stride * i, row);
      const push = { x: Math.sin(hero.yaw + row), z: Math.cos(hero.yaw + row) };
      addBlow(game, hero, at, i === 1 ? 0 : cfg.gap * (i - 1), {
        land: () => {
          if (!game.world.isWalkable(at.x, at.z)) return;
          erupt(at, i);
          strikeCircle(game, { ...base, ...at, push, struck, ...more }, def.size);
        },
      });
    }
  }
}

/** What a charged attack does when it is let go. `off` is how far away the cursor points. */
export type Release = (game: Game, hero: HeroState, def: ChargedAttack, target: Target, off: number) => void;
