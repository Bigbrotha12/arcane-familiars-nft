import type { EnemyState } from './entities.ts';
import type { Game } from './sim.ts';
import { frostLureAt } from './frost/kits.ts';

/** The one place that knows whether wild familiars see the active hero. Bosses are never fooled. */

export type LossCause = 'cloak' | 'shade';

/** The hero is out of sight; enemies believe in the spot x, z. */
export interface LostHero {
  x: number;
  z: number;
  /** Seconds until they see the hero again. */
  left: number;
  /** Seconds since they lost the hero. */
  since: number;
  /** After one strike at the spot they start nothing new and search. */
  quiet: boolean;
  by: LossCause;
}

export interface Senses {
  shade: LostHero;
  cloak: LostHero;
  /** A cloak hides only the hero who wears it; a shade hides whoever is in it. */
  cloakHero: number;
}

/** Strikes at the spot may still begin this long after a quiet loss. */
export const LAST_STRIKE_TIME = 0.8;
/** They need a moment to find the hero again: this long, spread over the enemies. */
export const FOUND_DELAY_MIN = 0.4;
export const FOUND_DELAY_MAX = 1.2;

function noLoss(by: LossCause): LostHero {
  return { x: 0, z: 0, left: 0, since: 0, quiet: false, by };
}

export function createSenses(): Senses {
  return { shade: noLoss('shade'), cloak: noLoss('cloak'), cloakHero: -1 };
}

export function resetSenses(game: Game): void {
  game.senses.shade.left = 0;
  game.senses.cloak.left = 0;
  game.senses.cloakHero = -1;
}

/** Hides the active hero for `seconds`; the enemies keep to x, z. A second call for the same cause starts it anew. */
export function loseHero(game: Game, x: number, z: number, seconds: number, by: LossCause, quiet: boolean): void {
  const lost = game.senses[by];
  lost.x = x;
  lost.z = z;
  lost.left = seconds;
  lost.since = 0;
  lost.quiet = quiet;
  if (by === 'cloak') game.senses.cloakHero = game.activeIndex;
}

/** The hero is seen again; without `by`, whatever hid them. */
export function findHero(game: Game, by?: LossCause): void {
  if (by !== 'cloak') end(game, game.senses.shade);
  if (by !== 'shade') end(game, game.senses.cloak);
}

/** What hides the hero now, or null. The shade wins over the cloak, which counts on meanwhile. */
export function heroLost(game: Game): LostHero | null {
  const { shade, cloak, cloakHero } = game.senses;
  if (shade.left > 0) return shade;
  return cloak.left > 0 && cloakHero === game.activeIndex ? cloak : null;
}

/** Where wild familiars believe the active hero is. */
export function heroSeenAt(game: Game): { readonly x: number; readonly z: number } {
  return heroLost(game) ?? game.activeHero();
}

/** Whether this enemy goes for the hero, and not for a companion or a snow double. */
export function huntsHero(game: Game, e: EnemyState): boolean {
  if (e.heroTauntT > 0) return true;
  if (e.aiT > 0 && game.assists.length > 0) return false;
  return !frostLureAt(game, e.x, e.z);
}

/** True for a wild enemy that searches for a quietly lost hero and may start nothing new. */
export function isSearching(game: Game, e: EnemyState): boolean {
  const lost = heroLost(game);
  return !!lost && lost.quiet && lost.since > LAST_STRIKE_TIME && !e.isBoss && huntsHero(game, e);
}

export function tickSenses(game: Game, dt: number): void {
  tick(game, game.senses.shade, dt);
  tick(game, game.senses.cloak, dt);
}

function tick(game: Game, lost: LostHero, dt: number): void {
  if (lost.left <= 0) return;
  lost.since += dt;
  if (lost.left - dt <= 0) end(game, lost);
  else lost.left -= dt;
}

function end(game: Game, lost: LostHero): void {
  if (lost.left <= 0) return;
  lost.left = 0;
  if (!lost.quiet) return;
  for (let i = 0; i < game.enemies.length; i++) {
    const e = game.enemies[i]!;
    if (e.isBoss || e.state === 'stunned' || e.state === 'dead' || e.state === 'purified') continue;
    const spread = (e.id * 0.618034) % 1;
    e.attackCd = Math.max(e.attackCd, FOUND_DELAY_MIN + (FOUND_DELAY_MAX - FOUND_DELAY_MIN) * spread);
  }
}
