import { sfx } from '../combat.ts';
import type { EnemyState, HeroState } from '../entities.ts';
import type { Game } from '../sim.ts';
import { TUNING } from '../tuning.ts';
import type { TideView } from './shared.ts';
import { RULE_TUNING } from './tuning-rule.ts';

const T = RULE_TUNING.tide;
const FIRE_GRID = 1;
/** Places looked at per step while the water stands, so a new fire goes out within a second. */
const FIRE_SAMPLES = 32;

export class TideSystem {
  private readonly state: { -readonly [K in keyof TideView]: TideView[K] } = { state: 'idle', t: 0, level: 0 };
  readonly view: TideView = this.state;
  private islet = -1;
  /** Seconds since this arena began, and since its last tide began. */
  private arenaT = 0;
  private sinceT = 0;
  private secondDone = false;
  private cursor = 0;

  get high(): boolean {
    return this.state.state === 'high';
  }

  /** Dry at once: the hall is over. The world lets its water run off by itself. */
  clear(game: Game): void {
    if (this.state.state !== 'idle') game.world.setTide?.(this.islet, 0);
    this.set('idle');
    this.state.level = 0;
    this.arenaT = 0;
    this.sinceT = 0;
    this.islet = -1;
  }

  private set(state: TideView['state']): void {
    this.state.state = state;
    this.state.t = 0;
  }

  start(game: Game): void {
    const s = this.state;
    if (s.state === 'warn' || s.state === 'high') return;
    this.islet = game.islet;
    this.set('warn');
    s.t = s.level * T.riseTime;
    this.sinceT = 0;
    const { x, z } = game.isletCenter(game.islet);
    game.world.setTide?.(game.islet, 1);
    sfx(game, 'tideBell', undefined, undefined, 0.8, 1);
    sfx(game, 'tideRise', undefined, undefined, 0.6, 1);
    game.events.push({ type: 'tide', element: 'water', x, z });
  }

  end(game: Game): void {
    const s = this.state;
    if (s.state !== 'warn' && s.state !== 'high') return;
    game.world.setTide?.(this.islet, 0);
    this.set('ebb');
    s.t = (1 - s.level) * T.riseTime;
  }

  update(game: Game, dt: number, inHall: boolean): void {
    if (inHall && game.director.state === 'combat') this.runClock(game, dt);
    const s = this.state;
    if (s.state === 'idle') return;
    s.t += dt;
    if (s.state === 'warn') {
      s.level = Math.min(1, s.t / T.riseTime);
      if (s.t < T.riseTime - 1e-6) return;
      this.set('high');
      s.level = 1;
      this.secondDone = false;
      this.wet(game);
      this.putOut(game, Infinity);
    } else if (s.state === 'high') {
      if (!this.secondDone && s.t >= T.secondWave - 1e-6) {
        this.secondDone = true;
        this.wet(game);
      }
      this.putOut(game, FIRE_SAMPLES);
      if (s.t >= T.duration - 1e-6) this.end(game);
    } else {
      s.level = Math.max(0, 1 - s.t / T.riseTime);
      if (s.t < T.riseTime - 1e-6) return;
      this.set('idle');
      s.level = 0;
    }
  }

  private runClock(game: Game, dt: number): void {
    this.arenaT += dt;
    this.sinceT += dt;
    const interval = game.islet === 2 ? T.arena2Interval : game.islet === 3 ? T.arena3Interval : Infinity;
    if (this.sinceT < interval - 1e-6 || this.arenaT < T.quietStart || this.nearlyOver(game)) return;
    this.start(game);
  }

  /** The last wave is out and what is left of it will not last. */
  private nearlyOver(game: Game): boolean {
    const d = game.director;
    if (!d.allSpawned || d.waveIndex < d.waveTotal - 1) return false;
    let left = 0;
    for (let i = 0; i < game.enemies.length; i++) left += game.enemies[i]!.hp;
    return left <= T.quietEnd * T.quickDps;
  }

  /** Water on everybody, straight onto the mark, so that it never sets off a reaction itself. */
  private wet(game: Game): void {
    for (let i = 0; i < game.enemies.length; i++) {
      const e: EnemyState = game.enemies[i]!;
      if (e.state === 'dead' || e.state === 'purified' || e.graceT > 0) continue;
      if (e.mark && e.markT > TUNING.markDuration - T.keepMark) continue;
      e.mark = 'water';
      e.markT = TUNING.markDuration;
    }
  }

  private putOut(game: Game, samples: number): void {
    const hall = game.isletCenter(this.islet);
    const side = Math.ceil((hall.radius * 2) / FIRE_GRID) + 1;
    const n = Math.min(samples, side * side);
    for (let i = 0; i < n; i++) {
      this.cursor = (this.cursor + 1) % (side * side);
      const x = hall.x - hall.radius + (this.cursor % side) * FIRE_GRID;
      const z = hall.z - hall.radius + Math.floor(this.cursor / side) * FIRE_GRID;
      if (game.world.sampleSurface(x, z).burning > 0) this.quietSoak(game, x, z);
    }
  }

  /** The hall just goes out: steam from every flame at once would be a weapon. */
  private quietSoak(game: Game, x: number, z: number): void {
    const { world } = game;
    const onSteam = world.onSteam;
    world.onSteam = null;
    world.soak(x, z, FIRE_GRID);
    world.onSteam = onSteam;
  }

  /** What the water leaves of a hero's speed. */
  heroSpeed(hero: HeroState): number {
    return this.high && hero.element !== 'water' && hero.element !== 'wind' ? 1 - T.heroSlow : 1;
  }
}
