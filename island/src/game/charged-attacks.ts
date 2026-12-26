import type { Element, PlayableId, ProjectileView, TelegraphView, VfxName } from '../core/contracts.ts';
import { cancelEnemyAttack, damageEnemy, sfx, staggerEnemy } from './combat.ts';
import type { EnemyState, HeroState } from './entities.ts';
import { setAnim } from './entities.ts';
import type { Game } from './sim.ts';
import { leapLanding } from './targeting.ts';
import { CHARGED, PLAYABLES, TUNING } from './tuning.ts';
import type { ChargedAttack } from './tuning.ts';
import { angleDiff, clamp, lerp, yawFromDir } from './util.ts';

const C = TUNING.charge;

export type Spot = { x: number; z: number };
type Target = (Spot & { radius: number }) | null;

/** What a flying blow looks like: a glowing shot, or one of the things `view/charged-kits.ts` draws. */
export type BlowLook = 'shot' | 'boulder' | 'moon' | 'blade';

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

function strike(game: Game, s: Strike): void {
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

const circle =
  (r: number) =>
  (dx: number, dz: number, radius: number): boolean =>
    Math.hypot(dx, dz) <= r + radius;

const lane =
  (dir: Spot, length: number, half: number) =>
  (dx: number, dz: number, r: number): boolean => {
    const along = dx * dir.x + dz * dir.z;
    return along >= -r && along <= length + r && Math.abs(dx * dir.z - dz * dir.x) <= half + r;
  };

const fan =
  (yaw: number, reach: number, half: number, body: number) =>
  (dx: number, dz: number, r: number): boolean => {
    const d = Math.hypot(dx, dz);
    if (d > reach + r) return false;
    return d <= r + body + 0.3 || Math.abs(angleDiff(yaw, Math.atan2(dx, dz))) <= half;
  };

/** Strikes crystals and whatever else the stage has standing around. */
function strikeProps(game: Game, castId: number, x: number, z: number, radius: number, damage: number, dir?: Spot) {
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
function strikeCircle(
  game: Game,
  blow: Pick<Strike, 'x' | 'z' | 'castId' | 'element' | 'damage' | 'knockback'> &
    Partial<Pick<Strike, 'push' | 'struck' | 'stagger' | 'after' | 'pull'>>,
  radius: number
): void {
  strikeProps(game, blow.castId, blow.x, blow.z, radius, blow.damage, blow.push);
  strike(game, { ...blow, covers: circle(radius) });
}

function slow(factor: number, seconds: number): (e: EnemyState) => void {
  return (e) => {
    e.slowFactor = e.slowT > 0 ? Math.min(e.slowFactor, factor) : factor;
    e.slowT = Math.max(e.slowT, seconds);
  };
}

function burst(
  game: Game,
  name: VfxName,
  x: number,
  z: number,
  y: number,
  options: Parameters<Game['vfx']['burst']>[2]
) {
  game.vfx.burst(name, game.tmpVec.set(x, game.world.heightAt(x, z) + y, z), options);
}

const ahead = (hero: Spot & { yaw: number }, away: number, turn = 0): Spot => ({
  x: hero.x + Math.sin(hero.yaw + turn) * away,
  z: hero.z + Math.cos(hero.yaw + turn) * away,
});

// ---------------------------------------------------------------- blows still to come

function addBlow(
  game: Game,
  hero: HeroState,
  at: Spot,
  dur: number,
  rest: Partial<Pick<Blow, 'look' | 'size' | 'y' | 'mark' | 'step' | 'land'>>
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

function showBlow(game: Game, blow: Blow): void {
  blow.view?.setPosition(blow.x, game.world.heightAt(blow.x, blow.z) + blow.y, blow.z);
  blow.mark?.setProgress(blow.dur > 0 ? blow.t / blow.dur : 1);
}

function hideBlow(blow: Blow): void {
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
function lob(
  game: Game,
  hero: HeroState,
  to: Spot,
  cfg: { flight: number; height: number },
  look: BlowLook,
  size: number,
  mark: TelegraphView,
  land: (blow: Blow) => void
): void {
  const from = ahead(hero, 0.6);
  addBlow(game, hero, from, cfg.flight, {
    look,
    size,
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
function landing(game: Game, hero: HeroState, reach: number, target: Target, off: number): Spot {
  const to = leapLanding(hero.x, hero.z, reach, target, hero.yaw, clamp(off, 0.6, reach));
  game.moveEntity(hero.x, hero.z, to.x - hero.x, to.z - hero.z, hero.radius);
  return { x: game.moveResX, z: game.moveResZ };
}

function shadowOf(game: Game, at: Spot, radius: number, element: Element) {
  return game.vfx.telegraph({ kind: 'circle', x: at.x, z: at.z, radius }, false, game.elementColor(element));
}

// ---------------------------------------------------------------- leaps

function leapTo(game: Game, hero: HeroState, to: Spot, seconds: number): void {
  hero.leapKind = 'charged';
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

const LANDINGS: Partial<Record<PlayableId, { height: number; land: (game: Game, hero: HeroState) => void }>> = {
  cinderKit: { height: C.leapHeight, land: landPounce },
  fernhop: { height: CHARGED.fernhop.height, land: landSkyHop },
  glinthare: { height: 0.25, land: landGlint },
};

export function updateChargedLeap(game: Game, hero: HeroState, dt: number): void {
  const leap = LANDINGS[hero.id];
  hero.leapT += dt;
  const k = clamp(hero.leapT / hero.leapDur, 0, 1);
  hero.x = lerp(hero.leapStartX, hero.leapTargetX, k);
  hero.z = lerp(hero.leapStartZ, hero.leapTargetZ, k);
  hero.y = Math.sin(k * Math.PI) * (leap?.height ?? 0);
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
  leap?.land(game, hero);
}

/** The numbers every hit of this familiar's charged attack starts from, at the place it stands. */
function from(hero: HeroState, def: ChargedAttack, at: Spot = hero) {
  return {
    x: at.x,
    z: at.z,
    castId: hero.attackCastId,
    element: hero.element,
    damage: def.damage,
    knockback: def.knockback,
  };
}

const defOf = (hero: HeroState): ChargedAttack => PLAYABLES[hero.id].charged;

// ---------------------------------------------------------------- one for every familiar

type Release = (game: Game, hero: HeroState, def: ChargedAttack, target: Target, off: number) => void;

function emberPounce(game: Game, hero: HeroState, def: ChargedAttack, target: Target, off: number): void {
  leapTo(game, hero, landing(game, hero, def.reach, target, off), C.leapTime);
  sfx(game, 'fireCast', hero.x, hero.z, 0.9, 0.9);
}

function landPounce(game: Game, hero: HeroState): void {
  const def = defOf(hero);
  const { x, z } = hero;
  burst(game, 'landing', x, z, 0.1, { radius: def.size });
  burst(game, 'fireBurst', x, z, 0.3, { radius: def.size });
  sfx(game, 'fireBurst', x, z, 0.85);
  sfx(game, 'earthSlam', x, z, 0.5);
  game.shake(0.3);
  strikeCircle(game, from(hero, def), def.size);
  game.igniteFire(x, z, C.fireRadius, hero.attackCastId);
  game.rule?.onHeavySlam?.(game, x, z, true);
}

function starlightLance(game: Game, hero: HeroState, def: ChargedAttack): void {
  const dir = { x: hero.attackDirX, z: hero.attackDirZ };
  const { x, z } = hero;
  setAnim(hero.anim, 'cast', 0.3);
  strike(game, { ...from(hero, def), covers: lane(dir, def.reach, def.size), push: dir });
  for (let d = 1; d <= def.reach; d += 1.5) {
    const px = x + dir.x * d;
    const pz = z + dir.z * d;
    strikeProps(game, hero.attackCastId, px, pz, def.size, def.damage, dir);
    game.world.electrify(px, pz, def.size + 0.3);
  }
  const y = game.world.heightAt(x, z) + 0.9;
  const ex = x + dir.x * def.reach;
  const ez = z + dir.z * def.reach;
  const at = (px: number, pz: number) => () => ({ x: px, y, z: pz }) as never;
  game.vfx.beam(at(x + dir.x * 0.7, z + dir.z * 0.7), at(ex, ez), game.elementColor('light'), C.beamTime, 0.95);
  game.vfx.burst('lightBurst', { x: x + dir.x, y, z: z + dir.z } as never, { scale: 0.5 });
  game.vfx.burst('lightBurst', { x: ex, y, z: ez } as never, { scale: 0.35 });
  sfx(game, 'lightBurst', x, z, 0.85, 1.1);
  sfx(game, 'lightCast', x, z, 0.6, 0.9);
  game.shake(0.2);
}

function breakwater(game: Game, hero: HeroState, def: ChargedAttack): void {
  const { x, z } = hero;
  const dir = { x: hero.attackDirX, z: hero.attackDirZ };
  setAnim(hero.anim, 'cast', 0.3);
  strike(game, { ...from(hero, def), covers: fan(hero.yaw, def.reach, def.size, hero.radius) });
  strikeProps(game, hero.attackCastId, x + dir.x * 2.4, z + dir.z * 2.4, 2, def.damage, dir);
  for (const [away, turns] of [
    [1.7, [0]],
    [3.5, [-0.6, 0, 0.6]],
  ] as const) {
    for (const turn of turns) {
      const p = ahead(hero, away, turn);
      wet(game, p, 1.3);
      burst(game, 'waterBurst', p.x, p.z, 0.35, { scale: away > 2 ? 0.85 : 0.6 });
    }
  }
  sfx(game, 'waterBurst', x, z, 0.9);
  sfx(game, 'swing3', x, z, 0.5, 0.85);
  game.shake(0.22);
}

/** Wets the ground without the stage hearing of it, or a charged attack would harden lava all day. */
function wet(game: Game, at: Spot, radius: number): void {
  game.world.soak(at.x, at.z, radius);
}

function skyHop(game: Game, hero: HeroState, def: ChargedAttack, target: Target, off: number): void {
  const cfg = CHARGED.fernhop;
  leapTo(game, hero, landing(game, hero, def.reach, target, off), cfg.airtime);
  // Too high up to be hit until it comes down.
  hero.invuln = Math.max(hero.invuln, cfg.airtime);
}

function landSkyHop(game: Game, hero: HeroState): void {
  const def = defOf(hero);
  const { x, z } = hero;
  burst(game, 'landing', x, z, 0.1, { radius: def.size });
  burst(game, 'earthBurst', x, z, 0.2, { radius: def.size, color: 0x10b981 });
  sfx(game, 'earthSlam', x, z, 0.85, 1.1);
  sfx(game, 'briar', x, z, 0.45, 1.15);
  game.shake(0.3);
  strikeCircle(
    game,
    { ...from(hero, def), after: (e) => !e.isBoss && !e.rootImmune && staggerEnemy(game, e, CHARGED.fernhop.root) },
    def.size
  );
  game.rule?.onHeavySlam?.(game, x, z, true);
}

function flock(game: Game, hero: HeroState, def: ChargedAttack): void {
  const cfg = CHARGED.zephyrPip;
  setAnim(hero.anim, 'cast', 0.3);
  for (let i = 0; i < cfg.count; i++) {
    const yaw = hero.yaw + (i / (cfg.count - 1) - 0.5) * 2 * def.size;
    game.spawnProjectile({
      kind: 'heroBolt',
      element: hero.element,
      owner: 'hero',
      source: 'charged',
      x: hero.x + Math.sin(yaw) * 0.5,
      y: game.world.heightAt(hero.x, hero.z) + 0.9,
      z: hero.z + Math.cos(yaw) * 0.5,
      dirX: Math.sin(yaw),
      dirZ: Math.cos(yaw),
      speed: cfg.speed,
      radius: cfg.radius,
      damage: def.damage / cfg.count,
      maxT: cfg.flight,
      homing: cfg.homing,
      heavy: true,
      castId: hero.attackCastId,
    });
  }
  burst(game, 'windBurst', hero.x, hero.z, 0.4, { radius: 1.6 });
  sfx(game, 'windCast', hero.x, hero.z, 0.95, 1.15);
  sfx(game, 'swing2', hero.x, hero.z, 0.5, 1.2);
}

function honeySlam(game: Game, hero: HeroState, def: ChargedAttack): void {
  const cfg = CHARGED.honeyguard;
  const at = ahead(hero, def.reach - def.size);
  setAnim(hero.anim, 'attack3', 0.3);
  burst(game, 'landing', at.x, at.z, 0.1, { radius: def.size, color: 0xffb52e });
  burst(game, 'earthBurst', at.x, at.z, 0.2, { radius: def.size, color: 0xffa51f });
  sfx(game, 'earthSlam', at.x, at.z, 1, 0.9);
  game.shake(0.4);
  strikeCircle(game, { ...from(hero, def, at), after: slow(cfg.slow, cfg.slowTime) }, def.size);
  game.rule?.onHeavySlam?.(game, at.x, at.z, true);
}

function undertow(game: Game, hero: HeroState, def: ChargedAttack): void {
  const { x, z } = hero;
  setAnim(hero.anim, 'cast', 0.35);
  strikeCircle(game, { ...from(hero, def), pull: CHARGED.driftshell.pull }, def.size);
  for (let i = 0; i < 5; i++) {
    const p = ahead(hero, def.size * 0.62, (i / 5) * Math.PI * 2);
    burst(game, 'waterBurst', p.x, p.z, 0.3, { scale: 0.6 });
  }
  wet(game, hero, def.size * 0.6);
  game.addFxRing(x, z, game.elementColor('water'), def.size * 0.7, def.size, 0.35);
  sfx(game, 'waterBurst', x, z, 0.95, 0.8);
  sfx(game, 'waterCast', x, z, 0.7, 0.75);
  game.shake(0.3);
}

/** Eruptions that run away from the familiar in one or more rows; each foe is struck by one of them only. */
function eruptions(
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

function crystalRow(game: Game, hero: HeroState, def: ChargedAttack): void {
  setAnim(hero.anim, 'attack3', 0.3);
  game.shake(0.2);
  eruptions(game, hero, def, CHARGED.geodig, (at, step) => {
    burst(game, 'crystalLight', at.x, at.z, 0.3, { radius: def.size });
    burst(game, 'lightBurst', at.x, at.z, 0.4, { scale: 0.45 });
    sfx(game, 'crystalChime', at.x, at.z, 0.5, 0.85 + step * 0.09);
    if (step === 1) sfx(game, 'earthSlam', at.x, at.z, 0.6, 1.2);
    game.world.electrify(at.x, at.z, def.size);
  });
}

function echoCry(game: Game, hero: HeroState, def: ChargedAttack): void {
  const cfg = CHARGED.pingwing;
  const { yaw } = hero;
  const at = { x: hero.x, z: hero.z };
  const covers = fan(yaw, def.reach, def.size, hero.radius);
  const base = { ...from(hero, def, at), covers, after: slow(cfg.slow, cfg.slowTime) };
  const cry = (damage: number, pitch: number): void => {
    const cone = game.vfx.telegraph(
      { kind: 'cone', ...at, dir: yaw, radius: def.reach, angle: def.size * 2 },
      false,
      game.elementColor('wind')
    );
    addBlow(game, hero, at, 0.2, { mark: cone });
    for (const away of [1.6, 3.4]) {
      const p = { x: at.x + Math.sin(yaw) * away, z: at.z + Math.cos(yaw) * away };
      burst(game, 'windBurst', p.x, p.z, 0.4, { radius: away * 0.5 });
      strikeProps(game, base.castId, p.x, p.z, away * 0.5, damage / 2);
    }
    sfx(game, 'windCast', at.x, at.z, 0.9, pitch);
    strike(game, { ...base, damage });
  };
  setAnim(hero.anim, 'cast', 0.35);
  cry(def.damage / 2, 1.35);
  addBlow(game, hero, at, cfg.echo, { land: () => cry(def.damage / 2, 1.1) });
}

function wanderingFlame(game: Game, hero: HeroState, def: ChargedAttack, target: Target, off: number): void {
  const cfg = CHARGED.foxfire;
  const start = ahead(hero, 0.6);
  const to = landing(game, hero, def.reach, target, target ? off : def.reach);
  const way = Math.hypot(to.x - start.x, to.z - start.z);
  const passed = new Set<number>();
  const base = from(hero, def);
  setAnim(hero.anim, 'cast', 0.3);
  sfx(game, 'fireCast', hero.x, hero.z, 0.95, 0.75);
  addBlow(game, hero, start, Math.max(0.05, way / cfg.speed), {
    look: 'shot',
    size: cfg.radius,
    step: (b) => {
      const k = b.t / b.dur;
      b.x = lerp(start.x, to.x, k);
      b.z = lerp(start.z, to.z, k);
      if (k > 0.98) return;
      strike(game, {
        ...base,
        x: b.x,
        z: b.z,
        damage: cfg.passing,
        knockback: 0.3,
        struck: passed,
        covers: circle(cfg.radius),
      });
    },
    land: (b) => {
      burst(game, 'fireBurst', b.x, b.z, 0.4, { radius: def.size });
      sfx(game, 'fireBurst', b.x, b.z, 0.95);
      game.shake(0.28);
      strikeCircle(game, { ...base, x: b.x, z: b.z }, def.size);
      game.igniteFire(b.x, b.z, C.fireRadius, b.castId);
    },
  });
}

function boulderToss(game: Game, hero: HeroState, def: ChargedAttack, target: Target, off: number): void {
  const to = landing(game, hero, def.reach, target, off);
  const base = from(hero, def, to);
  setAnim(hero.anim, 'attack3', 0.35);
  burst(game, 'earthBurst', hero.x, hero.z, 0.2, { radius: 1.2 });
  sfx(game, 'earthSlam', hero.x, hero.z, 0.6, 1.2);
  const mark = shadowOf(game, to, def.size, hero.element);
  lob(game, hero, to, CHARGED.basaltusk, 'boulder', CHARGED.basaltusk.radius, mark, () => {
    burst(game, 'rockfall', to.x, to.z, 0.1, { radius: def.size });
    sfx(game, 'rockfall', to.x, to.z, 0.85);
    game.shake(0.42);
    strikeCircle(game, { ...base, stagger: CHARGED.basaltusk.stun }, def.size);
    game.rule?.onHeavySlam?.(game, to.x, to.z, true);
  });
}

function fullSteam(game: Game, hero: HeroState, def: ChargedAttack): void {
  const cfg = CHARGED.kettletoad;
  setAnim(hero.anim, 'cast', 0.35);
  for (const away of [1.3, 2.7, 4.1]) {
    const p = ahead(hero, away);
    burst(game, 'steam', p.x, p.z, 0.4, { radius: 0.5 + away * 0.42 });
    strikeProps(game, hero.attackCastId, p.x, p.z, 0.5 + away * 0.3, def.damage / 2);
  }
  sfx(game, 'kettleWhistle', hero.x, hero.z, 0.7);
  sfx(game, 'steam', hero.x, hero.z, 0.9);
  game.shake(0.2);
  strike(game, {
    ...from(hero, def),
    covers: fan(hero.yaw, def.reach, def.size, hero.radius),
    after: (e) => {
      e.missT = Math.max(e.missT, cfg.missTime);
    },
  });
}

function glintDash(game: Game, hero: HeroState, def: ChargedAttack, target: Target): void {
  const cfg = CHARGED.glinthare;
  const far = target
    ? Math.min(def.reach, Math.hypot(target.x - hero.x, target.z - hero.z) + target.radius + cfg.past)
    : def.reach * 0.75;
  leapTo(game, hero, landing(game, hero, def.reach, null, far), cfg.time);
  hero.invuln = Math.max(hero.invuln, cfg.time);
  sfx(game, 'lightCast', hero.x, hero.z, 0.9, 1.35);
}

function landGlint(game: Game, hero: HeroState): void {
  const def = defOf(hero);
  const start = { x: hero.leapStartX, z: hero.leapStartZ };
  const length = Math.hypot(hero.x - start.x, hero.z - start.z);
  const dir = { x: hero.attackDirX, z: hero.attackDirZ };
  for (let d = 0.5; d <= length; d += 1.4) {
    const [px, pz] = [start.x + dir.x * d, start.z + dir.z * d];
    burst(game, 'lightBurst', px, pz, 0.6, { scale: 0.32 });
    strikeProps(game, hero.attackCastId, px, pz, def.size, def.damage, dir);
  }
  burst(game, 'snowPuff', hero.x, hero.z, 0.1, { radius: 1.2 });
  sfx(game, 'lightBurst', hero.x, hero.z, 0.8, 1.3);
  game.shake(0.22);
  strike(game, { ...from(hero, def, start), covers: lane(dir, length, def.size), push: dir });
}

function greatFeathers(game: Game, hero: HeroState, def: ChargedAttack): void {
  const cfg = CHARGED.hushowl;
  const base = from(hero, def);
  const struck = new Set<number>();
  setAnim(hero.anim, 'cast', 0.3);
  sfx(game, 'windCast', hero.x, hero.z, 0.95, 0.85);
  sfx(game, 'owlDive', hero.x, hero.z, 0.5, 1.2);
  burst(game, 'windBurst', hero.x, hero.z, 0.4, { radius: 1.5 });
  for (const turn of [-cfg.spread, 0, cfg.spread]) {
    const start = ahead(hero, 0.5, turn);
    const push = { x: Math.sin(hero.yaw + turn), z: Math.cos(hero.yaw + turn) };
    addBlow(game, hero, start, def.reach / cfg.speed, {
      look: 'shot',
      size: def.size,
      step: (b, dt) => {
        b.x += push.x * cfg.speed * dt;
        b.z += push.z * cfg.speed * dt;
        if (!game.world.isWalkable(b.x, b.z)) b.t = b.dur;
        strikeCircle(game, { ...base, x: b.x, z: b.z, push, struck }, def.size);
      },
    });
  }
}

function mountainStomp(game: Game, hero: HeroState, def: ChargedAttack): void {
  const cfg = CHARGED.mammoss;
  const at = { x: hero.x, z: hero.z };
  const struck = new Set<number>();
  const base = from(hero, def, at);
  setAnim(hero.anim, 'attack3', 0.4);
  burst(game, 'landing', at.x, at.z, 0.1, { radius: def.size * 0.6 });
  sfx(game, 'earthSlam', at.x, at.z, 1, 0.7);
  sfx(game, 'rockfall', at.x, at.z, 0.6, 0.8);
  game.shake(0.65);
  for (let i = 1; i <= cfg.steps; i++) {
    const r = (def.size * i) / cfg.steps;
    addBlow(game, hero, at, cfg.gap * (i - 1), {
      land: () => {
        game.addFxRing(at.x, at.z, 0x8fb35a, r * 0.7, r, 0.25);
        burst(game, 'earthBurst', at.x, at.z, 0.15, { radius: r });
        strikeCircle(game, { ...base, struck, stagger: cfg.stun }, r);
      },
    });
  }
  game.rule?.onHeavySlam?.(game, at.x, at.z, true);
}

function shadeStep(game: Game, hero: HeroState, def: ChargedAttack, target: Target): void {
  const start = { x: hero.x, z: hero.z };
  const far = target
    ? Math.hypot(target.x - start.x, target.z - start.z) + target.radius + hero.radius + 0.35
    : def.reach * 0.6;
  burst(game, 'shadeBurst', start.x, start.z, 0.5, { radius: 1 });
  // Around the foe rather than through the target of `landing`, which stops short of it.
  game.moveEntity(start.x, start.z, hero.attackDirX * far, hero.attackDirZ * far, hero.radius);
  hero.x = hero.prevX = game.moveResX;
  hero.z = hero.prevZ = game.moveResZ;
  hero.vx = 0;
  hero.vz = 0;
  hero.invuln = Math.max(hero.invuln, CHARGED.duskpaw.invuln);
  const to = target ?? ahead(hero, 1.2);
  const [dx, dz] = [to.x - hero.x, to.z - hero.z];
  const l = Math.hypot(dx, dz) || 1;
  const dir = { x: dx / l, z: dz / l };
  hero.yaw = hero.prevYaw = yawFromDir(dir.x, dir.z);
  setAnim(hero.anim, 'attack3', 0.28);
  burst(game, 'shadeBurst', hero.x, hero.z, 0.5, { radius: 0.8 });
  const at = ahead(hero, 1);
  burst(game, 'slash', at.x, at.z, 0.8, { dir: hero.yaw, scale: 1.4, color: game.elementColor('fire') });
  burst(game, 'fireBurst', at.x, at.z, 0.5, { scale: 0.45 });
  sfx(game, 'ambush', hero.x, hero.z, 0.7);
  sfx(game, 'swing3', hero.x, hero.z, 0.7, 1.15);
  game.shake(0.22);
  strikeCircle(game, { ...from(hero, def, at), push: dir }, def.size);
}

function moonfall(game: Game, hero: HeroState, def: ChargedAttack, target: Target, off: number): void {
  const cfg = CHARGED.lunadust;
  const to = landing(game, hero, def.reach, target, off);
  const base = from(hero, def, to);
  const mark = shadowOf(game, to, def.size, hero.element);
  setAnim(hero.anim, 'cast', 0.4);
  sfx(game, 'lightCast', hero.x, hero.z, 0.8, 0.7);
  addBlow(game, hero, to, cfg.fall, {
    look: 'moon',
    size: cfg.radius,
    mark,
    y: cfg.height,
    step: (b) => {
      const k = b.t / b.dur;
      b.y = lerp(cfg.height, 0.5, k * k);
    },
    land: () => {
      burst(game, 'moonDust', to.x, to.z, 0.3, { radius: def.size });
      burst(game, 'lightBurst', to.x, to.z, 0.4, { radius: def.size });
      sfx(game, 'moonFall', to.x, to.z, 0.6, 1.2);
      sfx(game, 'lightBurst', to.x, to.z, 0.7, 0.8);
      game.shake(0.32);
      strikeCircle(game, { ...base, after: slow(cfg.slow, cfg.slowTime) }, def.size);
      game.world.electrify(to.x, to.z, def.size);
    },
  });
}

function brambleRows(game: Game, hero: HeroState, def: ChargedAttack): void {
  const cfg = CHARGED.briarfang;
  setAnim(hero.anim, 'attack3', 0.35);
  sfx(game, 'briar', hero.x, hero.z, 0.95, 0.9);
  game.shake(0.3);
  eruptions(
    game,
    hero,
    def,
    cfg,
    (at) => {
      burst(game, 'briarBurst', at.x, at.z, 0.05, { radius: def.size });
      sfx(game, 'earthSlam', at.x, at.z, 0.35, 1.25);
    },
    { after: slow(cfg.slow, cfg.slowTime) }
  );
}

function grandLoop(game: Game, hero: HeroState, def: ChargedAttack): void {
  const cfg = CHARGED.quillcoil;
  const base = { ...from(hero, def), damage: def.damage / 2, after: slow(cfg.slow, cfg.slowTime) };
  const stroke = (at: Spot, pitch: number): void => {
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + pitch;
      burst(game, 'inkSplash', at.x + Math.sin(a) * def.size * 0.7, at.z + Math.cos(a) * def.size * 0.7, 0.3, {
        radius: 0.9,
      });
    }
    sfx(game, 'swing3', at.x, at.z, 0.8, pitch);
    sfx(game, 'waterBurst', at.x, at.z, 0.55, pitch);
    game.shake(0.2);
  };
  setAnim(hero.anim, 'attack2', 0.3);
  stroke(hero, 0.9);
  strikeCircle(game, base, def.size);
  addBlow(game, hero, hero, cfg.second, {
    land: () => {
      // The second round is drawn wherever the pen has got to.
      const at = game.activeHero().id === 'quillcoil' ? game.activeHero() : hero;
      if (at.down || !at.active) return;
      stroke(at, 1.1);
      strikeCircle(game, { ...base, x: at.x, z: at.z }, def.size);
    },
  });
}

function kilnBreaker(game: Game, hero: HeroState, def: ChargedAttack): void {
  const cfg = CHARGED.glyphstone;
  setAnim(hero.anim, 'attack3', 0.4);
  sfx(game, 'earthSlam', hero.x, hero.z, 1, 0.75);
  sfx(game, 'tabletStamp', hero.x, hero.z, 0.8, 0.8);
  game.shake(0.6);
  game.rule?.onHeavySlam?.(game, hero.x, hero.z, true);
  const { attackCastId } = hero;
  eruptions(
    game,
    hero,
    def,
    cfg,
    (at) => {
      burst(game, 'fireBurst', at.x, at.z, 0.3, { radius: def.size });
      burst(game, 'rockfall', at.x, at.z, 0.1, { radius: def.size * 0.8 });
      sfx(game, 'fireBurst', at.x, at.z, 0.7, 0.8);
      game.igniteFire(at.x, at.z, def.size * 0.8, attackCastId);
    },
    { stagger: cfg.stun }
  );
}

function paperWheel(game: Game, hero: HeroState, def: ChargedAttack): void {
  const cfg = CHARGED.foldwing;
  const { yaw } = hero;
  const dir = { x: hero.attackDirX, z: hero.attackDirZ };
  const base = { ...from(hero, def), damage: def.damage / 2 };
  const circled = new Set<number>();
  const flown = new Set<number>();
  setAnim(hero.anim, 'cast', 0.35);
  sfx(game, 'paperFold', hero.x, hero.z, 0.95, 0.85);
  sfx(game, 'windCast', hero.x, hero.z, 0.6, 1.1);
  const out = (def.reach - cfg.orbit) / cfg.speed;
  let loose = false;
  addBlow(game, hero, ahead(hero, cfg.orbit), cfg.circle + out, {
    look: 'blade',
    size: cfg.blade,
    step: (b, dt) => {
      if (b.t <= cfg.circle) {
        const mid = game.activeHero();
        const a = yaw + (b.t / cfg.circle) * Math.PI * 2;
        b.x = mid.x + Math.sin(a) * cfg.orbit;
        b.z = mid.z + Math.cos(a) * cfg.orbit;
      } else {
        if (!loose) {
          loose = true;
          sfx(game, 'windCast', b.x, b.z, 0.75, 1.3);
        }
        b.x += dir.x * cfg.speed * dt;
        b.z += dir.z * cfg.speed * dt;
        if (!game.world.isWalkable(b.x, b.z)) b.t = b.dur;
      }
      strikeCircle(
        game,
        { ...base, x: b.x, z: b.z, push: loose ? dir : undefined, struck: loose ? flown : circled },
        def.size
      );
    },
    land: (b) => burst(game, 'pageBurst', b.x, b.z, 0.6, { radius: 1 }),
  });
}

export const RELEASES: Record<PlayableId, Release> = {
  cinderKit: emberPounce,
  cometPup: starlightLance,
  rippleDrake: breakwater,
  fernhop: skyHop,
  zephyrPip: flock,
  honeyguard: honeySlam,
  driftshell: undertow,
  geodig: crystalRow,
  pingwing: echoCry,
  foxfire: wanderingFlame,
  basaltusk: boulderToss,
  kettletoad: fullSteam,
  glinthare: glintDash,
  hushowl: greatFeathers,
  mammoss: mountainStomp,
  duskpaw: shadeStep,
  lunadust: moonfall,
  briarfang: brambleRows,
  quillcoil: grandLoop,
  glyphstone: kilnBreaker,
  foldwing: paperWheel,
};
