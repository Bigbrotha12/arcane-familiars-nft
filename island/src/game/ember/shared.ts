import type { Game } from '../sim.ts';
import { dist, dist2 } from '../util.ts';
import { distToSegment } from '../../world/noise.ts';

export type PoolState = 'lava' | 'glass' | 'empty';

export interface PoolView {
  x: number;
  z: number;
  r: number;
  islet: number;
  state: PoolState;
  cool: number;
  left: number;
  seq: number;
}

export interface PoolRef extends PoolView {
  readonly index: number;
}

export interface SurgeView {
  ax: number;
  az: number;
  bx: number;
  bz: number;
  w: number;
  state: 'idle' | 'warn' | 'flow';
  t: number;
}

export type BurstListener = (x: number, z: number, index: number) => void;

/** The parts of the Ember rule the boss, the familiars and the bot ask about. Missing methods mean "no". */
export interface EmberRuleLike {
  readonly pools: PoolView[];
  readonly surges: SurgeView[];
  hardenPool(game: Game, index: number): boolean;
  burstPool(game: Game, index: number): boolean;
  startBossSurges(game: Game): void;
  stopBossSurges?(game: Game): void;
  onBurst?(listener: BurstListener): () => void;
}

export function getEmberRule(game: { rule: unknown }): Partial<EmberRuleLike> | null {
  return (game.rule ?? null) as Partial<EmberRuleLike> | null;
}

export function onLava(game: { rule: unknown }, x: number, z: number): boolean {
  const rule = getEmberRule(game);
  if (!rule?.pools) return false;
  for (let i = 0; i < rule.pools.length; i++) {
    const p = rule.pools[i]!;
    if (p.state === 'lava' && dist(x, z, p.x, p.z) <= p.r) return true;
  }
  const surges = rule.surges;
  if (surges) {
    for (let i = 0; i < surges.length; i++) {
      const s = surges[i]!;
      if (s.state !== 'flow') continue;
      if (distToSegment(x, z, s.ax, s.az, s.bx, s.bz).dist <= s.w * 0.5) return true;
    }
  }
  return false;
}

export function onGlass(game: { rule: unknown }, x: number, z: number): boolean {
  const rule = getEmberRule(game);
  if (!rule?.pools) return false;
  for (let i = 0; i < rule.pools.length; i++) {
    const p = rule.pools[i]!;
    if (p.state === 'glass' && dist(x, z, p.x, p.z) <= p.r) return true;
  }
  return false;
}

export function poolAt(game: { rule: unknown }, x: number, z: number): PoolRef | null {
  const rule = getEmberRule(game);
  if (!rule?.pools) return null;
  for (let i = 0; i < rule.pools.length; i++) {
    const p = rule.pools[i]!;
    if (dist2(x, z, p.x, p.z) <= p.r * p.r) return p as PoolRef;
  }
  return null;
}

export function nearestPool(game: { rule: unknown }, x: number, z: number, state?: PoolState): PoolRef | null {
  const rule = getEmberRule(game);
  if (!rule?.pools) return null;
  let best: PoolRef | null = null;
  let bestD = Infinity;
  for (let i = 0; i < rule.pools.length; i++) {
    const p = rule.pools[i]!;
    if (state !== undefined && p.state !== state) continue;
    const d = dist2(x, z, p.x, p.z);
    if (d < bestD) {
      bestD = d;
      best = p as PoolRef;
    }
  }
  return best;
}

export function hardenPool(game: Game, index: number): boolean {
  const rule = getEmberRule(game);
  return rule?.hardenPool?.(game, index) ?? false;
}

export function burstPool(game: Game, index: number): boolean {
  const rule = getEmberRule(game);
  return rule?.burstPool?.(game, index) ?? false;
}

export function startBossSurges(game: Game): void {
  const rule = getEmberRule(game);
  rule?.startBossSurges?.(game);
}

export function stopBossSurges(game: Game): void {
  const rule = getEmberRule(game);
  rule?.stopBossSurges?.(game);
}

export function onBurst(game: Game, listener: BurstListener): () => void {
  const rule = getEmberRule(game);
  if (rule?.onBurst) return rule.onBurst(listener);
  return () => {};
}
