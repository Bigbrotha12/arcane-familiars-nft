import { EMBER_ISLET_DEFS, EMBER_STONES, TIDE_REACH, TIDE_SHORE, boundaryRadius } from '../../world/ember/layout.ts';
import { damageEnemy, sfx } from '../combat.ts';
import { EmberRuleImpl } from '../ember/rule.ts';
import type { Game } from '../sim.ts';
import { TUNING } from '../tuning.ts';
import { dist } from '../util.ts';
import { LAVA_TIDE } from './tuning.ts';

export const TIDE_HINTS = [
  'The lava rises. Get on a raised stone or on glass',
  'Glass stays whole while the lava is up. Make your own island',
  'A pool that is glass feeds no flood. Cool them all to keep it away',
] as const;

export interface LavaTideView {
  state: 'low' | 'warn' | 'rise' | 'high' | 'ebb';
  /** Seconds in this state, and how many it lasts. */
  t: number;
  dur: number;
  /** 0 = in its pools, 1 = as far out as it goes. */
  level: number;
  islet: number;
  /** How much of a flood each pool feeds: 1 as lava, 0 once it is glass. */
  feed: number[];
}

/** The second Ember Hollow: lava comes out of the pools and in from the shore, and runs off again. */
export class TideRule extends EmberRuleImpl {
  readonly tide: LavaTideView = { state: 'low', t: 0, dur: 0, level: 0, islet: -1, feed: [] };
  /** Tides that rose, and tides the hero stood out on dry ground. */
  tides = 0;
  protected override readonly heroFloor: number = LAVA_TIDE.floor;
  private wait = 0;
  private wasFighting = false;
  private foeT = 0;
  private wet = false;
  private readonly steps = TIDE_HINTS.map((text) => ({ text, done: false }));

  hintSteps(): readonly { text: string; done: boolean }[] {
    return this.steps;
  }

  override reset(game: Game): void {
    super.reset(game);
    this.tide.feed = this.pools.map(() => 1);
    this.set('low', 0);
    this.tide.level = 0;
    this.tide.islet = -1;
    this.tides = 0;
    this.wait = 0;
    this.wasFighting = false;
    this.foeT = 0;
    this.wet = false;
    for (const step of this.steps) step.done = false;
  }

  private set(state: LavaTideView['state'], dur: number): void {
    this.tide.state = state;
    this.tide.t = 0;
    this.tide.dur = dur;
  }

  protected override glassHolds(): boolean {
    return this.tide.state !== 'low';
  }

  /** Raised stones and glass, on the island of the fight. */
  dryAt(x: number, z: number): boolean {
    const { islet } = this.tide;
    if (EMBER_STONES[islet]?.some((s) => dist(x, z, s.x, s.z) <= s.r)) return true;
    return this.pools.some((p) => p.islet === islet && p.state === 'glass' && dist(x, z, p.x, p.z) <= p.r);
  }

  /** Whether a tide of this level covers a place. The view draws the same shape. */
  floodedAt(x: number, z: number, level = this.tide.level): boolean {
    const { islet, feed } = this.tide;
    if (level <= 0 || islet < 1) return false;
    const def = EMBER_ISLET_DEFS[islet]!;
    const d = dist(x, z, def.x, def.z);
    const shore = boundaryRadius(islet, Math.atan2(z - def.z, x - def.x)) - d;
    if (shore < 0 || this.dryAt(x, z)) return false;
    if (shore < level * TIDE_SHORE * def.radius) return true;
    return this.pools.some(
      (p, i) =>
        p.islet === islet && feed[i]! > 0.02 && dist(x, z, p.x, p.z) - p.r < level * TIDE_REACH[islet]! * feed[i]!
    );
  }

  protected override pointOnLava(x: number, z: number): boolean {
    return super.pointOnLava(x, z) || this.floodedAt(x, z);
  }

  /** The nearest ground that stays dry. */
  refugeNear(x: number, z: number): { x: number; z: number; r: number } | null {
    const { islet } = this.tide;
    let best: { x: number; z: number; r: number } | null = null;
    let bestD = Infinity;
    const look = (s: { x: number; z: number; r: number }): void => {
      const d = dist(x, z, s.x, s.z);
      if (d >= bestD) return;
      bestD = d;
      best = s;
    };
    for (const s of EMBER_STONES[islet] ?? []) look(s);
    for (const p of this.pools) if (p.islet === islet && p.state === 'glass') look(p);
    return best;
  }

  mayCallTide(game: Game): boolean {
    return this.tide.state === 'low' && this.pools.some((p) => p.islet === game.islet && p.state === 'lava');
  }

  warnTide(game: Game, seconds: number): void {
    this.tide.islet = game.islet;
    this.set('warn', seconds);
    sfx(game, 'lavaTide', undefined, undefined, 0.9, 1);
  }

  callTide(game: Game): void {
    this.tide.islet = game.islet;
    this.set('rise', LAVA_TIDE.rise);
    this.tides++;
    this.wet = false;
    const { x, z } = game.isletCenter(game.islet);
    sfx(game, 'lavaSurge', x, z, 1, 0.8);
    game.shake(0.2);
  }

  /** It never comes, or runs off at once from where it is. */
  breakTide(_game: Game): void {
    const { state, level } = this.tide;
    if (state === 'low' || state === 'ebb') return;
    this.set('ebb', LAVA_TIDE.ebb);
    this.tide.t = (1 - level) * LAVA_TIDE.ebb;
  }

  private runTide(game: Game, dt: number): void {
    const { tide } = this;
    const fighting = game.director.state === 'combat' && game.islet >= 1 && game.islet <= 3;
    if (fighting && !this.wasFighting) this.wait = LAVA_TIDE.firstAfter;
    if (!fighting && this.wasFighting) this.breakTide(game);
    this.wasFighting = fighting;
    if (tide.state === 'low') {
      if (!fighting) return;
      this.wait -= dt;
      if (this.wait <= 0) this.warnTide(game, LAVA_TIDE.warn);
      return;
    }
    tide.t += dt;
    if (tide.state === 'rise') tide.level = Math.min(1, tide.t / tide.dur);
    else if (tide.state === 'ebb') tide.level = Math.max(0, 1 - tide.t / tide.dur);
    if (tide.t < tide.dur) return;
    if (tide.state === 'warn') {
      // The Titan lets it rise himself.
      if (fighting) this.callTide(game);
      else if (!game.boss || game.boss.attackKind !== 'tideCall') this.breakTide(game);
    } else if (tide.state === 'rise') this.set('high', LAVA_TIDE.high);
    else if (tide.state === 'high') {
      this.set('ebb', LAVA_TIDE.ebb);
      if (!this.wet) this.steps[0]!.done = true;
    } else {
      this.set('low', 0);
      this.wait = LAVA_TIDE.every[Math.min(3, Math.max(1, game.islet)) - 1]!;
    }
  }

  override hardenPool(game: Game, index: number): boolean {
    const done = super.hardenPool(game, index);
    if (done && this.pools[index]!.islet > 0) {
      if (this.steps[0]!.done) this.steps[1]!.done = true;
      const here = this.pools.filter((p) => p.islet === this.pools[index]!.islet);
      if (here.every((p) => p.state === 'glass')) this.steps[2]!.done = true;
    }
    return done;
  }

  /** Foes that do not live in lava burn in the flood, but never give out from it. */
  private burnFoes(game: Game, dt: number): void {
    this.foeT -= dt;
    if (this.foeT > 0) return;
    this.foeT = LAVA_TIDE.foeTick;
    for (const e of game.enemies.slice()) {
      if (e.isBoss || e.wavering || e.graceT > 0 || e.state === 'dead' || e.state === 'purified') continue;
      if (this.isImmune(e) || !this.floodedAt(e.x, e.z)) continue;
      const amount = Math.min(LAVA_TIDE.foeDamage, e.hp - e.maxHp * TUNING.enemies.tameThreshold);
      if (amount <= 0) continue;
      damageEnemy(game, e, amount, null, 'lava', {
        silentNumber: true,
        silentSound: true,
        silentDeath: true,
        suppressBoon: true,
      });
    }
  }

  override update(game: Game, dt: number): void {
    this.runTide(game, dt);
    const { tide } = this;
    for (let i = 0; i < this.pools.length; i++) {
      const target = this.pools[i]!.state === 'lava' ? 1 : 0;
      const step = LAVA_TIDE.settle * dt;
      tide.feed[i] = tide.feed[i]! + Math.max(-step, Math.min(step, target - tide.feed[i]!));
    }
    super.update(game, dt);
    if (tide.level > 0) {
      const hero = game.activeHero();
      if (this.floodedAt(hero.x, hero.z)) this.wet = true;
      this.burnFoes(game, dt);
    }
  }

  override onBossFreed(game: Game): void {
    super.onBossFreed(game);
    this.breakTide(game);
  }
}

export function getTideRule(game: { rule: unknown }): TideRule | null {
  return game.rule instanceof TideRule ? game.rule : null;
}
