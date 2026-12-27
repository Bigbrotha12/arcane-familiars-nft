import type { ArchiveThreatOut } from '../archive/bot-archive.ts';
import type { HeroState } from '../entities.ts';
import type { Game } from '../sim.ts';
import { getPenRule, lineAlong, lineSide } from './pen-rule.ts';
import { PEN, SECOND_READER_TUNING } from './tuning.ts';

/** A person sees the page this long before they run. */
const NOTICE = 0.45;

/** The red line that will run through this hero, and the way out of it. */
export function penThreat(game: Game, hero: HeroState, out: ArchiveThreatOut): boolean {
  const rule = getPenRule(game);
  if (!rule) return false;
  const { pen, redPage } = rule;
  if (redPage.active) {
    if (rule.onLane(hero)) return false;
    const way = Math.sign(rule.toLane(hero)) || 1;
    out.time = SECOND_READER_TUNING.page.time - redPage.t;
    out.sub = 1000 + rule.pages;
    out.dirX = Math.cos(redPage.dir) * way;
    out.dirZ = -Math.sin(redPage.dir) * way;
    return true;
  }
  if (pen.state !== 'aim' && pen.state !== 'write') return false;
  const side = lineSide(hero, pen);
  const along = lineAlong(hero, pen);
  if (Math.abs(side) > PEN.width / 2 + hero.radius || along < -hero.radius || along > pen.length) return false;
  const reach = (along / pen.length) * PEN.writeTime;
  out.time = Math.max(0, pen.state === 'aim' ? PEN.aimTime - pen.t + reach : reach - pen.t);
  out.sub = pen.seq;
  const way = side < 0 ? -1 : 1;
  out.dirX = Math.cos(pen.dir) * way;
  out.dirZ = -Math.sin(pen.dir) * way;
  return true;
}

/** Whom to bring out instead: nobody leads with the crossed out one, and the golden line wants the underlined one. */
export function penSwap(game: Game, hero: HeroState, wanted: number): number {
  const rule = getPenRule(game);
  if (!rule) return wanted;
  const crossed = rule.crossedNow(game);
  const ready = (h: HeroState): boolean => !h.down && h !== hero && h.cooldowns.swap <= 0;
  if (rule.redPage.active && hero.element !== rule.underlined && rule.redPage.t > NOTICE) {
    const star = game.heroes.find((h) => ready(h) && h.element === rule.underlined);
    if (star) return star.index;
  }
  if (wanted >= 0 && game.heroes[wanted]!.element !== crossed) return wanted;
  if (hero.element !== crossed) return -1;
  let pick: HeroState | null = null;
  for (const h of game.heroes) {
    if (!ready(h) || h.element === crossed) continue;
    if (!pick || (h.element === rule.underlined && pick.element !== rule.underlined)) pick = h;
  }
  return pick?.index ?? -1;
}

let steerX = 0;
let steerZ = 0;
export const penX = (): number => steerX;
export const penZ = (): number => steerZ;

/** Runs for the golden line. */
export function penSteer(game: Game, hero: HeroState): boolean {
  const rule = getPenRule(game);
  if (!rule?.redPage.active || rule.redPage.t < NOTICE) return false;
  const off = rule.toLane(hero);
  if (Math.abs(off) < SECOND_READER_TUNING.page.lane * 0.3) {
    steerX = steerZ = 0;
    return true;
  }
  const way = Math.sign(off);
  steerX = Math.cos(rule.redPage.dir) * way;
  steerZ = -Math.sin(rule.redPage.dir) * way;
  return true;
}
