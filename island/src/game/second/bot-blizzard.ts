import type { HeroState, InputFrame } from '../entities.ts';
import type { Game } from '../sim.ts';
import { getBlizzardRule } from './blizzard-rule.ts';

let outX = 0;
let outZ = 0;

/** In a blizzard the bot keeps a fire's warmth if one burns close by, and circles its foe otherwise. */
export function blizzardSteer(game: Game, hero: HeroState, moveX: number, moveZ: number, turn: number): boolean {
  const rule = getBlizzardRule(game);
  if (!rule || rule.blizzard.state !== 'blow' || rule.fireAt(hero.x, hero.z)) return false;
  const cold = rule.chill[hero.index]!;
  if (cold > 0.6) {
    const fire = rule.fires.find((f) => f.lit && f.islet === game.islet && Math.hypot(f.x - hero.x, f.z - hero.z) < 7);
    if (fire) {
      const d = Math.hypot(fire.x - hero.x, fire.z - hero.z) || 1;
      outX = (fire.x - hero.x) / d;
      outZ = (fire.z - hero.z) / d;
      return true;
    }
  }
  if (Math.hypot(moveX, moveZ) > 0.3 || cold < 0.2) return false;
  let near = null;
  let nearD = Infinity;
  for (const e of game.enemies) {
    const d = Math.hypot(e.x - hero.x, e.z - hero.z);
    if (d < nearD) {
      nearD = d;
      near = e;
    }
  }
  const dx = (near ? near.x : game.arenaCenterX) - hero.x;
  const dz = (near ? near.z : game.arenaCenterZ) - hero.z;
  const l = Math.hypot(dx, dz) || 1;
  outX = (-dz / l) * turn;
  outZ = (dx / l) * turn;
  return true;
}

export const blizzardX = (): number => outX;
export const blizzardZ = (): number => outZ;

/** Frozen solid, it shakes the ice off about as fast as a player does. */
export function shakeOffIce(game: Game, frame: InputFrame): void {
  const rule = getBlizzardRule(game);
  if (rule && rule.frozenT > 0 && Math.floor(game.time * 60) % 12 === 0) frame.attackPressed = true;
}
