export interface CaveCrystalPoint {
  x: number;
  z: number;
}

/** The parts of the Caves rule the Warden and the bot ask about. Missing methods mean "no". */
export interface CaveRule {
  readonly crystals: readonly { x: number; z: number; lit: number }[];
  litCrystalAt(x: number, z: number, r: number): boolean;
  snuffAll(): void;
  rain(count: number, seconds: number): void;
  unlitCrystalNear?(x: number, z: number, maxDist?: number): CaveCrystalPoint | null;
}

export function getCaveRule(game: { rule: unknown }): Partial<CaveRule> | null {
  return (game.rule ?? null) as Partial<CaveRule> | null;
}

export function caveLitCrystalAt(game: { rule: unknown }, x: number, z: number, r: number): boolean {
  const rule = getCaveRule(game);
  return !!rule?.litCrystalAt?.(x, z, r);
}

export { breakPlates } from './warden.ts';
