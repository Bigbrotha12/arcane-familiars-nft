import type { HeroState } from '../entities.ts';
import type { Game } from '../sim.ts';
import { ALLY_BEHAVIOURS, allyBehaviour } from '../assist.ts';
import type { WildId } from '../../core/contracts.ts';
import { sfx } from '../combat.ts';
import { dist } from '../util.ts';
import { CAVES_BRIDGES, CAVES_CRYSTALS, insideIslet, pathDistanceAt, PATH_WIDTH } from '../../world/caves/layout.ts';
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
  private heldPrev = false;
  private holdArmed = false;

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
    this.heldPrev = false;
    this.holdArmed = false;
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
    const b = CAVES_BRIDGES[islet];
    const cfg = RULE_TUNING.curio;
    const tries: [number, number][] = [
      [cfg.bridgeLateral, cfg.bridgeInset],
      [cfg.bridgeLateral, cfg.bridgeFallbackInset[0]],
      [cfg.bridgeLateral, cfg.bridgeFallbackInset[1]],
      [cfg.bridgeLateral, cfg.bridgeFallbackInset[2]],
      [cfg.bridgeLateral, cfg.bridgeFallbackInset[3]],
      [cfg.bridgeFallbackLateral[1], cfg.bridgeInset],
      [cfg.bridgeFallbackLateral[2], cfg.bridgeInset],
      [cfg.bridgeFallbackLateral[3], cfg.bridgeInset],
    ];
    let x = b ? b.startX - b.dirX * cfg.bridgeInset : game.isletCenter(islet).x;
    let z = b ? b.startZ - b.dirZ * cfg.bridgeInset : game.isletCenter(islet).z;
    if (b) {
      let found = false;
      for (const side of [1, -1]) {
        for (const [lat, inset] of tries) {
          const cx = b.startX - b.dirX * inset + b.nx * lat * side;
          const cz = b.startZ - b.dirZ * inset + b.nz * lat * side;
          if (!insideIslet(islet, cx, cz, 1.0)) continue;
          if (!game.world.isWalkable(cx, cz)) continue;
          if (pathDistanceAt(islet, cx, cz) < PATH_WIDTH * 0.5 + 0.9) continue;
          let nearCrystal = false;
          for (const c of CAVES_CRYSTALS[islet] ?? []) {
            if (dist(cx, cz, c.x, c.z) < 2.2) nearCrystal = true;
          }
          if (nearCrystal) continue;
          x = cx;
          z = cz;
          found = true;
          break;
        }
        if (found) break;
      }
    }
    const s = this.state;
    s.kind = kind;
    s.x = x;
    s.z = z;
    s.islet = islet;
    s.prompt = CURIO_PROMPTS[kind];
    s.progress = 0;
    s.used = false;
    this.holdArmed = false;
  }

  update(game: Game, hero: HeroState, held: boolean, dt: number): void {
    const s = this.state;
    const active = s.kind !== null && !s.used;
    if (!held) {
      this.heldPrev = false;
      this.holdArmed = false;
    } else {
      if (!this.heldPrev) {
        this.holdArmed = active && !hero.down && dist(hero.x, hero.z, s.x, s.z) <= RULE_TUNING.curio.range;
      }
      this.heldPrev = true;
    }
    if (!active || hero.down) {
      this.holdArmed = false;
      if (!s.used && s.progress > 0) s.progress = Math.max(0, s.progress - dt * 2.5);
      return;
    }
    const inRange = dist(hero.x, hero.z, s.x, s.z) <= RULE_TUNING.curio.range;
    if (held && this.holdArmed && inRange) {
      s.progress += dt / RULE_TUNING.curio.holdTime;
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
