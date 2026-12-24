import { KNOWN_HEIGHT } from './codex';

/** Share of the plate below the ground line. */
export const GROUND = 0.15;

/** Metres from the bottom to the top of a plate, with room for flames and for the comparison mark. */
export function metresAcross(height: number): number {
  return (Math.max(height, KNOWN_HEIGHT) * 1.32) / (1 - GROUND);
}
