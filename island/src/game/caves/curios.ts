import type { HeroState } from '../entities.ts';
import type { Game } from '../sim.ts';
import { ALLY_BEHAVIOURS, allyBehaviour } from '../assist.ts';
import type { WildId } from '../../core/contracts.ts';
import { sfx } from '../combat.ts';
import { dist } from '../util.ts';
import { CURIO_PROMPTS, RULE_TUNING } from './tuning-rule.ts';

export type CurioKind = 'pool' | 'nest';

export interface CurioView {
  kind: CurioKind | null;
  x: number;
  z: number;
  islet: number;
  prompt: string;
  progress: number;
  used: boolean;
}

const NEST_ORDER: readonly WildId[] = ['geodig', 'driftshell', 'pingwing'];

export class Curios {
  readonly state: CurioView = {
    kind: null,
    x: 0,
    z: 0,
    islet: -1,
    prompt: '',
    progress: 0,
    used: false,
  };
  private nestHandled = false;
  private poolHandled = false;

  reset(): void {
    const s = this.state;
    s.kind = null;
    s.x = 0;
    s.z = 0;
    s.islet = -1;
    s.prompt = '';
    s.progress = 0;
    s.used = false;
    this.nestHandled = false;
    this.poolHandled = false;
  }

  onArenaCleared(game: Game, islet: number): void {
    if (islet === 1 && !this.nestHandled) {
      this.nestHandled = true;
      if (game.assists.length === 0) this.place(game, 'nest', islet);
    } else if (islet === 2 && !this.poolHandled) {
      this.poolHandled = true;
      this.place(game, 'pool', islet);
    }
  }

  private place(game: Game, kind: CurioKind, islet: number): void {
    const isl = game.isletCenter(islet);
    const angle = islet * 1.7 + 0.8;
    const off = RULE_TUNING.curio.offset;
    let x = isl.x + Math.cos(angle) * off;
    let z = isl.z + Math.sin(angle) * off;
    if (!game.world.isWalkable(x, z)) {
      x = isl.x;
      z = isl.z;
    }
    const s = this.state;
    s.kind = kind;
    s.x = x;
    s.z = z;
    s.islet = islet;
    s.prompt = CURIO_PROMPTS[kind];
    s.progress = 0;
    s.used = false;
  }

  update(game: Game, hero: HeroState, held: boolean, dt: number): void {
    const s = this.state;
    if (s.kind === null) {
      if (s.progress > 0) s.progress = Math.max(0, s.progress - dt * 2.5);
      return;
    }
    if (s.used) return;
    if (hero.down) {
      s.progress = Math.max(0, s.progress - dt * 2.5);
      return;
    }
    const inRange = dist(hero.x, hero.z, s.x, s.z) <= RULE_TUNING.curio.range;
    if (held && inRange) {
      s.progress += dt / RULE_TUNING.curio.holdTime;
      if (s.progress >= 1) {
        s.progress = 1;
        this.complete(game);
      }
    } else {
      s.progress = Math.max(0, s.progress - dt * 2.5);
    }
  }

  private complete(game: Game): void {
    const s = this.state;
    if (s.kind === null || s.used) return;
    s.used = true;
    const py = game.world.heightAt(s.x, s.z);
    game.vfx.burst('tameHearts', { x: s.x, y: py + 0.8, z: s.z } as never);
    game.vfx.burst('tameBurst', { x: s.x, y: py + 0.8, z: s.z } as never);
    sfx(game, 'tameSuccess', s.x, s.z, 0.8, 1);
    if (s.kind === 'nest') {
      const wild: WildId = NEST_ORDER.find((w) => !!ALLY_BEHAVIOURS[w]) ?? 'geodig';
      allyBehaviour(wild);
      game.addAssist(wild);
      return;
    }
    const cfg = RULE_TUNING.curio;
    for (const h of game.heroes) {
      if (h.down) continue;
      h.hp = Math.max(cfg.minHp, h.hp - cfg.poolHp);
    }
    game.events.push({ type: 'curioBoon', choices: cfg.poolChoices });
  }
}
