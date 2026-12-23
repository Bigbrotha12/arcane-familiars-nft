import type { HeroState } from './entities.ts';
import type { Game } from './sim.ts';
import { dist } from './util.ts';

export interface CurioView<K extends string = string> {
  kind: K | null;
  x: number;
  z: number;
  islet: number;
  prompt: string;
  progress: number;
  used: boolean;
}

export interface CurioSpot {
  x: number;
  z: number;
}

export interface CurioKindDef<K extends string = string> {
  id: K;
  prompt: string;
  /** Arena after which this curio is offered. */
  afterArena: number;
  /** The curio is only placed when this returns true. */
  available?: (game: Game) => boolean;
  /** Where it appears; null skips it. */
  place: (game: Game, islet: number) => CurioSpot | null;
  complete: (game: Game, spot: CurioSpot) => void;
}

export interface CurioOptions {
  range: number;
  holdTime: number;
}

export class Curios<K extends string = string> {
  readonly state: CurioView<K> = {
    kind: null,
    x: 0,
    z: 0,
    islet: -1,
    prompt: '',
    progress: 0,
    used: false,
  };
  private readonly kinds: readonly CurioKindDef<K>[];
  private readonly opts: CurioOptions;
  private handled = new Set<K>();
  private heldPrev = false;
  private holdArmed = false;

  constructor(kinds: readonly CurioKindDef<K>[], opts: CurioOptions) {
    this.kinds = kinds;
    this.opts = opts;
  }

  reset(): void {
    const s = this.state;
    s.kind = null;
    s.x = 0;
    s.z = 0;
    s.islet = -1;
    s.prompt = '';
    s.progress = 0;
    s.used = false;
    this.handled.clear();
    this.heldPrev = false;
    this.holdArmed = false;
  }

  onArenaCleared(game: Game, islet: number): void {
    for (const def of this.kinds) {
      if (def.afterArena !== islet || this.handled.has(def.id)) continue;
      this.handled.add(def.id);
      if (def.available && !def.available(game)) continue;
      const spot = def.place(game, islet);
      if (!spot) continue;
      if (game.rule?.blocksSpawn?.(spot.x, spot.z, 1.0)) continue;
      const s = this.state;
      s.kind = def.id;
      s.x = spot.x;
      s.z = spot.z;
      s.islet = islet;
      s.prompt = def.prompt;
      s.progress = 0;
      s.used = false;
      this.holdArmed = false;
      return;
    }
  }

  update(game: Game, hero: HeroState, held: boolean, dt: number): void {
    const s = this.state;
    const active = s.kind !== null && !s.used;
    if (!held) {
      this.heldPrev = false;
      this.holdArmed = false;
    } else {
      if (!this.heldPrev) {
        this.holdArmed = active && !hero.down && dist(hero.x, hero.z, s.x, s.z) <= this.opts.range;
      }
      this.heldPrev = true;
    }
    if (!active || hero.down) {
      this.holdArmed = false;
      if (!s.used && s.progress > 0) s.progress = Math.max(0, s.progress - dt * 2.5);
      return;
    }
    const inRange = dist(hero.x, hero.z, s.x, s.z) <= this.opts.range;
    if (held && this.holdArmed && inRange) {
      s.progress += dt / this.opts.holdTime;
      if (s.progress >= 1) {
        s.progress = 1;
        this.complete(game);
      }
    } else {
      if (!inRange) this.holdArmed = false;
      s.progress = Math.max(0, s.progress - dt * 2.5);
    }
  }

  private complete(game: Game): void {
    const s = this.state;
    if (s.kind === null || s.used) return;
    s.used = true;
    const def = this.kinds.find((k) => k.id === s.kind);
    def?.complete(game, { x: s.x, z: s.z });
  }
}
