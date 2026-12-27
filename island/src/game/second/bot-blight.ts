import type { HeroState } from '../entities.ts';
import type { Game } from '../sim.ts';
import { getBlightRule } from './blight-rule.ts';

const LOOK = 1.5;
const TURNS = 12;
let outX = 0;
let outZ = 0;

/** Turns the bot's steps away from the blight. True when it had to. */
export function blightSteer(game: Game, hero: HeroState, moveX: number, moveZ: number): boolean {
  const rule = getBlightRule(game);
  if (!rule?.field) return false;
  const inside = rule.blighted(hero.x, hero.z);
  // A quick step into it to land a blow is fine.
  if (inside ? rule.exposure < 0.35 : !rule.blighted(hero.x + moveX * LOOK, hero.z + moveZ * LOOK)) return false;
  if (!inside && moveX === 0 && moveZ === 0) return false;
  let best = Infinity;
  const { x: cx, z: cz } = rule.field;
  for (let i = 0; i < TURNS; i++) {
    const a = (i / TURNS) * Math.PI * 2;
    const dx = Math.sin(a);
    const dz = Math.cos(a);
    for (let d = 1; d <= 8; d++) {
      const x = hero.x + dx * d;
      const z = hero.z + dz * d;
      if (rule.blighted(x, z)) continue;
      // The nearest green, and among equals the one that leads where the bot wants to go or to the middle.
      const score = d - (dx * moveX + dz * moveZ) * 0.8 + Math.hypot(x - cx, z - cz) * 0.06;
      if (score < best) {
        best = score;
        outX = dx;
        outZ = dz;
      }
      break;
    }
  }
  return best < Infinity;
}

export const blightSteeredX = (): number => outX;
export const blightSteeredZ = (): number => outZ;
