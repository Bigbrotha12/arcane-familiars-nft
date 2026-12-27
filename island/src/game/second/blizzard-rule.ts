import { FIRE_WARMTH, FROST_FIRES } from '../../world/frost/layout.ts';
import { leaveAttack } from '../attack-chain.ts';
import { sfx } from '../combat.ts';
import type { HeroState } from '../entities.ts';
import { frostHuddleActive } from '../frost/kits.ts';
import { FrostRuleImpl } from '../frost/rule.ts';
import type { Game } from '../sim.ts';
import type { HitInfo } from '../stages/types.ts';
import { dist, mulberry32 } from '../util.ts';
import { BLIZZARD } from './tuning.ts';

export const BLIZZARD_HINTS = [
  'In the blizzard, standing still freezes you. Keep moving or stay by a fire',
  'A fire burns down while it warms you. A combo beside it lights it again',
  'Frozen foes stay frozen while the storm blows. Slide them',
] as const;

export interface BlizzardView {
  state: 'calm' | 'warn' | 'blow';
  /** Seconds in this state, and how many it lasts. */
  t: number;
  dur: number;
  islet: number;
  dirX: number;
  dirZ: number;
}

export interface CampFire {
  readonly x: number;
  readonly z: number;
  readonly islet: number;
  lit: boolean;
  /** 0 = burnt down, 1 = blazing. */
  fuel: number;
}

/** The second Frostpeak: blizzards that freeze a hero who stands still, and fires that keep it warm. */
export class BlizzardRule extends FrostRuleImpl {
  readonly blizzard: BlizzardView = { state: 'calm', t: 0, dur: 0, islet: -1, dirX: 1, dirZ: 0 };
  readonly fires: CampFire[] = FROST_FIRES.flatMap((list, islet) =>
    list.map(({ x, z }) => ({ x, z, islet, lit: true, fuel: 1 }))
  );
  /** How cold each hero of the team is: 0 = warm, 1 = frozen. */
  readonly chill: number[] = [0, 0, 0];
  /** Seconds the active hero stays frozen solid; 0 = free. */
  frozenT = 0;
  storms = 0;
  freezes = 0;
  private frozeNow = false;
  private rest = 0;
  private wait = 0;
  private wasFighting = false;
  private hurtSeen = 0;
  private frozenHero = -1;
  private rng = mulberry32(0xb112);
  private readonly steps = BLIZZARD_HINTS.map((text) => ({ text, done: false }));

  constructor() {
    super();
    this.sighSys.auto = false;
  }

  hintSteps(): readonly { text: string; done: boolean }[] {
    return this.steps;
  }

  urgentHint(game: Game): string | null {
    if (this.frozenT > 0) return 'Frozen! Press any button again and again, or swap';
    return game.boss?.attackKind === 'stormCall' ? 'She calls the storm! Slide ice into her' : null;
  }

  override reset(game: Game): void {
    super.reset(game);
    this.set('calm', 0);
    this.blizzard.islet = -1;
    for (const f of this.fires) {
      f.lit = true;
      f.fuel = 1;
    }
    this.chill.fill(0);
    this.frozenT = this.rest = this.wait = this.storms = this.freezes = 0;
    this.frozenHero = -1;
    this.wasFighting = false;
    this.rng = mulberry32(0xb112);
    this.blockSys.holdFrozen = false;
    for (const s of this.steps) s.done = false;
  }

  override dispose(game: Game): void {
    this.breakStorm(game);
    super.dispose(game);
  }

  private set(state: BlizzardView['state'], dur: number): void {
    this.blizzard.state = state;
    this.blizzard.t = 0;
    this.blizzard.dur = dur;
  }

  /** The burning fire that warms this place. */
  fireAt(x: number, z: number): CampFire | null {
    return this.fires.find((f) => f.lit && dist(x, z, f.x, f.z) <= FIRE_WARMTH) ?? null;
  }

  mayCallStorm(): boolean {
    return this.blizzard.state === 'calm' && this.sigh.state === 'idle';
  }

  /** Two winds at once would push a hero out of the only warm place. */
  override startSigh(game: Game, dirX: number, dirZ: number): void {
    if (this.blizzard.state === 'calm') super.startSigh(game, dirX, dirZ);
  }

  warnStorm(game: Game, seconds: number): void {
    const a = this.rng() * Math.PI * 2;
    const b = this.blizzard;
    b.islet = game.islet;
    b.dirX = Math.sin(a);
    b.dirZ = Math.cos(a);
    this.set('warn', seconds);
    sfx(game, 'whiteout', undefined, undefined, 0.9, 1);
  }

  private blow(game: Game): void {
    const b = this.blizzard;
    this.set('blow', BLIZZARD.blow);
    this.storms++;
    this.frozeNow = false;
    this.blockSys.holdFrozen = true;
    game.world.setWind?.(b.dirX, b.dirZ, 1);
    const { x, z } = game.isletCenter(game.islet);
    sfx(game, 'windSigh', x, z, 0.9, 0.85);
    game.shake(0.2);
  }

  /** The Queen's own storm puts out every fire of her court. */
  callStorm(game: Game): void {
    for (const f of this.fires) {
      if (f.islet !== game.islet) continue;
      this.douse(game, f);
      f.fuel = 0;
    }
    this.blow(game);
  }

  breakStorm(game: Game): void {
    const b = this.blizzard;
    if (b.state === 'calm') return;
    if (b.state === 'blow') game.world.setWind?.(b.dirX, b.dirZ, 0);
    this.blockSys.holdFrozen = false;
    this.set('calm', 0);
    this.wait = BLIZZARD.every[Math.min(3, Math.max(1, game.islet)) - 1]!;
  }

  /** Her Long Winter leaves only the places round the fires warm. */
  winterFires(game: Game): readonly CampFire[] {
    this.breakStorm(game);
    const here = this.fires.filter((f) => f.islet === game.islet);
    for (const f of here) this.light(game, f);
    return here;
  }

  private douse(game: Game, f: CampFire): void {
    if (!f.lit) return;
    f.lit = false;
    game.vfx.burst('snowPuff', { x: f.x, y: 0.4, z: f.z } as never, { radius: 1.6 });
    sfx(game, 'steam', f.x, f.z, 0.6);
  }

  /** Makes a fire blaze. */
  light(game: Game, f: CampFire): boolean {
    const was = f.lit;
    f.lit = true;
    f.fuel = 1;
    if (was) return false;
    game.vfx.burst('fireBurst', { x: f.x, y: 0.4, z: f.z } as never, { radius: 1.8 });
    sfx(game, 'fireCast', f.x, f.z, 0.7);
    return true;
  }

  private stoke(game: Game, x: number, z: number, reach: number): void {
    for (const f of this.fires) {
      if (f.islet !== game.islet || (f.lit && f.fuel > 0.95) || dist(x, z, f.x, f.z) > reach) continue;
      if (this.light(game, f)) this.steps[1]!.done = true;
    }
  }

  onReaction(game: Game, x: number, z: number): void {
    this.stoke(game, x, z, BLIZZARD.comboReach);
  }

  override onStrike(game: Game, x: number, z: number, radius: number, damage: number, hit: HitInfo): boolean {
    if (hit.heroHit && game.activeHero().element === 'fire') this.stoke(game, x, z, radius + BLIZZARD.strikeReach);
    return super.onStrike(game, x, z, radius, damage, hit);
  }

  private runStorm(game: Game, dt: number): void {
    const b = this.blizzard;
    const fighting = game.director.state === 'combat' && game.islet >= 1 && game.islet <= 3;
    if (fighting && !this.wasFighting) this.wait = BLIZZARD.firstAfter;
    if (!fighting && this.wasFighting) this.breakStorm(game);
    this.wasFighting = fighting;
    if (b.state === 'calm') {
      if (!fighting) return;
      this.wait -= dt;
      if (this.wait <= 0) this.warnStorm(game, BLIZZARD.warn);
      return;
    }
    b.t += dt;
    if (b.t < b.dur) return;
    if (b.state === 'blow') {
      if (!this.frozeNow) this.steps[0]!.done = true;
      this.breakStorm(game);
    } else if (fighting) this.blow(game);
    // The Queen lets it loose herself.
    else if (game.boss?.attackKind !== 'stormCall') this.breakStorm(game);
  }

  private runFires(game: Game, dt: number): void {
    const hero = game.activeHero();
    const blowing = this.blizzard.state === 'blow';
    for (const f of this.fires) {
      if (blowing && f.islet === game.islet) {
        if (!f.lit || dist(hero.x, hero.z, f.x, f.z) > FIRE_WARMTH) continue;
        f.fuel = Math.max(0, f.fuel - dt / BLIZZARD.fuel);
        if (f.fuel <= 0) this.douse(game, f);
        continue;
      }
      f.fuel = Math.min(1, f.fuel + dt / BLIZZARD.regrow);
      if (!f.lit && f.fuel >= BLIZZARD.catchAt) f.lit = true;
    }
  }

  /** What the cold does to the active hero this moment, per second. */
  private chillRate(game: Game, hero: HeroState): number {
    if (this.blizzard.state !== 'blow') return -1 / BLIZZARD.thawCalm;
    if (this.fireAt(hero.x, hero.z) || frostHuddleActive(game, hero)) return -1 / BLIZZARD.thawWarm;
    const leaping = hero.dodgeActive || hero.dashT > 0 || hero.leapDur > 0;
    const pace = Math.hypot(hero.vx, hero.vz) / hero.speed;
    if (leaping || pace > BLIZZARD.warmPace) return -1 / BLIZZARD.thawMoving;
    if (this.rest > 0 || game.tameLoopActive) return 0;
    return ((1 - pace / BLIZZARD.warmPace) * (hero.charging ? BLIZZARD.chargeFactor : 1)) / BLIZZARD.freezeAfter;
  }

  private freezeHero(game: Game, hero: HeroState): void {
    this.frozenT = BLIZZARD.frozenTime;
    this.frozenHero = hero.index;
    this.freezes++;
    this.frozeNow = true;
    this.hurtSeen = game.stats.hurtCount;
    leaveAttack(hero);
    const bite = Math.min(hero.maxHp * BLIZZARD.bite, hero.hp - hero.maxHp * BLIZZARD.floor);
    if (bite > 0 && !game.god && !game.noHeroDown) {
      hero.hp -= bite;
      const taken = game.stats.damageTakenBySource;
      taken.blizzard = (taken.blizzard ?? 0) + bite;
    }
    hero.anim.name = 'hurt';
    hero.anim.duration = 0.28;
    hero.anim.seq++;
    game.vfx.burst('freeze', { x: hero.x, y: 0.7, z: hero.z } as never, { radius: 1.6 });
    sfx(game, 'freeze', hero.x, hero.z, 1, 0.9);
    game.shake(0.25);
  }

  private breakIce(game: Game): void {
    const hero = game.heroes[this.frozenHero];
    this.frozenT = 0;
    this.frozenHero = -1;
    this.rest = BLIZZARD.frozenRest;
    if (!hero) return;
    this.chill[hero.index] = 0;
    game.vfx.burst('iceShatter', { x: hero.x, y: 0.7, z: hero.z } as never, { radius: 1.6 });
    sfx(game, 'iceShatter', hero.x, hero.z, 0.8, 1.15);
  }

  strikeFactor(): number {
    return BLIZZARD.strike;
  }

  holdHero(_game: Game, hero: HeroState, pressed: boolean): boolean {
    if (this.frozenT <= 0 || hero.index !== this.frozenHero) return false;
    if (pressed) this.frozenT -= BLIZZARD.pressBreaks;
    return true;
  }

  private runCold(game: Game, dt: number): void {
    const hero = game.activeHero();
    this.rest = Math.max(0, this.rest - dt);
    if (this.frozenHero >= 0) {
      this.frozenT -= dt;
      // A swap, a blow and the end of the storm break the ice as well.
      const free =
        this.frozenT <= 0 ||
        this.blizzard.state !== 'blow' ||
        hero.index !== this.frozenHero ||
        hero.down ||
        game.stats.hurtCount !== this.hurtSeen ||
        this.fireAt(hero.x, hero.z) !== null;
      if (free) this.breakIce(game);
    }
    for (const h of game.heroes) {
      const rate = h.index === hero.index && !h.down ? this.chillRate(game, h) : -1 / BLIZZARD.thawCalm;
      if (h.index === this.frozenHero) continue;
      this.chill[h.index] = Math.min(1, Math.max(0, (this.chill[h.index] ?? 0) + rate * dt));
    }
    if (this.frozenHero < 0 && this.chill[hero.index]! >= 1 && !hero.down) this.freezeHero(game, hero);
  }

  override update(game: Game, dt: number): void {
    if (game.mode === 'playing') {
      this.runStorm(game, dt);
      this.runFires(game, dt);
      this.runCold(game, dt);
      if (this.blizzard.state === 'blow') {
        for (const e of game.events) if (e.type === 'blockLaunch') this.steps[2]!.done = true;
      }
    }
    super.update(game, dt);
  }

  override onBossFreed(game: Game): void {
    super.onBossFreed(game);
    this.breakStorm(game);
    for (const f of this.fires) if (f.islet === game.islet) this.light(game, f);
  }
}

export function getBlizzardRule(game: { rule: unknown }): BlizzardRule | null {
  return game.rule instanceof BlizzardRule ? game.rule : null;
}
