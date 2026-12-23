import type { StageId } from '../../core/contracts.ts';
import type { StageDef } from './types.ts';
import { MEADOW } from './meadow.ts';

const STAGES: Partial<Record<StageId, StageDef>> = {};

export function registerStage(def: StageDef): void {
  STAGES[def.id] = def;
}

export function stageById(id: StageId): StageDef {
  const def = STAGES[id];
  if (!def) throw new Error(`Unknown stage: ${String(id)}`);
  return def;
}

registerStage(MEADOW);
