import type { EnemyState } from '../entities.ts';
import type { Game } from '../sim.ts';
import { dist } from '../util.ts';

export type BlockKind = 'enemy' | 'sentinel' | 'snowman';
export type BlockState = 'rest' | 'slide';

/** Plain state of one ice block, read by the view, the bot and the boss. */
export interface BlockView {
  id: number;
  kind: BlockKind;
  /** Enemy id inside a frozen block; 0 for sentinels and the snowman. */
  enemyId: number;
  x: number;
  z: number;
  radius: number;
  state: BlockState;
  vx: number;
  vz: number;
  /** Age of the block in seconds. */
  t: number;
  /** 0..1 of the time left until it thaws (enemy) or wakes (sentinel). */
  left: number;
  /** 0..1 damage cracks from light hits. */
  cracks: number;
  /** Metres travelled in the current slide. */
  travelled: number;
  /** Enemies hit by the current launch. */
  hits: number;
}

/** Where a hero has to stand to hit a sentinel into the Queen. */
export interface LaunchSpot {
  /** Id of the sentinel's block. */
  id: number;
  x: number;
  z: number;
}

export interface SighView {
  state: 'idle' | 'warn' | 'blow';
  t: number;
  dirX: number;
  dirZ: number;
  strength: number;
  /** 0..1 how much of the arena is iced over. */
  ice: number;
}

export interface WallView {
  state: 'whole' | 'broken';
  t: number;
}

export interface SnowmanView {
  present: boolean;
  x: number;
  z: number;
  radius: number;
  respawnT: number;
}

export type QueenStruckKind = 'sentinel' | 'enemy' | 'snowman';
export type QueenStruckListener = (game: Game, kind: QueenStruckKind, x: number, z: number) => void;
export type SentinelWakeListener = (game: Game, block: BlockView) => void;

/** The parts of the Frost rule the boss, the familiars, the view and the bot ask about. Missing methods mean "no". */
export interface FrostRuleLike {
  readonly blocks: BlockView[];
  readonly sigh: SighView;
  readonly wall: WallView;
  readonly snowman: SnowmanView;
  /** One per resting sentinel while there is a boss. The array and its objects are reused. */
  readonly launchSpots?: readonly LaunchSpot[];
  freezeEnemy(game: Game, e: EnemyState, seconds?: number): boolean;
  addFrost(game: Game, e: EnemyState, marks: number, castId: number): number;
  blockAt(x: number, z: number, r: number): BlockView | null;
  launchBlock(game: Game, block: BlockView, dirX: number, dirZ: number): boolean;
  raiseSentinels(game: Game, n: number, cx: number, cz: number): BlockView[];
  startSigh(game: Game, dirX: number, dirZ: number): void;
  clearSentinels(game: Game): void;
  /** Resting sentinels fall apart where they stand, without waking. */
  crumbleSentinels?(game: Game): void;
  clearSigh(game: Game): void;
  onQueenStruck(listener: QueenStruckListener): () => void;
  onSentinelWake(listener: SentinelWakeListener): () => void;
  aimBias?(game: Game, e: EnemyState, ability?: boolean): number;
}

export function getFrostRule(game: { rule?: unknown } | null | undefined): Partial<FrostRuleLike> | null {
  const rule = game?.rule;
  if (!rule || typeof rule !== 'object') return null;
  return rule as Partial<FrostRuleLike>;
}

export function freezeEnemy(game: Game, e: EnemyState, seconds?: number): boolean {
  const rule = getFrostRule(game);
  return rule?.freezeEnemy ? rule.freezeEnemy(game, e, seconds) : false;
}

export function addFrost(game: Game, e: EnemyState, marks: number, castId: number): number {
  const rule = getFrostRule(game);
  return rule?.addFrost ? rule.addFrost(game, e, marks, castId) : 0;
}

export function blockAt(game: Game, x: number, z: number, r: number): BlockView | null {
  const rule = getFrostRule(game);
  if (!rule?.blocks) return null;
  let best: BlockView | null = null;
  let bestD = Infinity;
  for (let i = 0; i < rule.blocks.length; i++) {
    const b = rule.blocks[i]!;
    const d = dist(x, z, b.x, b.z);
    if (d <= b.radius + r && d < bestD) {
      bestD = d;
      best = b;
    }
  }
  return best;
}

export function launchBlock(game: Game, block: BlockView, dirX: number, dirZ: number): boolean {
  const rule = getFrostRule(game);
  return rule?.launchBlock ? rule.launchBlock(game, block, dirX, dirZ) : false;
}

export function raiseSentinels(game: Game, n: number, cx: number, cz: number): BlockView[] {
  const rule = getFrostRule(game);
  return rule?.raiseSentinels ? rule.raiseSentinels(game, n, cx, cz) : [];
}

export function startSigh(game: Game, dirX: number, dirZ: number): void {
  const rule = getFrostRule(game);
  rule?.startSigh?.(game, dirX, dirZ);
}

export function clearSentinels(game: Game): void {
  const rule = getFrostRule(game);
  rule?.clearSentinels?.(game);
}

export function crumbleSentinels(game: Game): void {
  getFrostRule(game)?.crumbleSentinels?.(game);
}

export function clearSigh(game: Game): void {
  const rule = getFrostRule(game);
  rule?.clearSigh?.(game);
}

export function onQueenStruck(game: Game, listener: QueenStruckListener): () => void {
  const rule = getFrostRule(game);
  if (rule?.onQueenStruck) return rule.onQueenStruck(listener);
  return () => {};
}

export function onSentinelWake(game: Game, listener: SentinelWakeListener): () => void {
  const rule = getFrostRule(game);
  if (rule?.onSentinelWake) return rule.onSentinelWake(listener);
  return () => {};
}
