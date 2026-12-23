import type { StageId } from '../../core/contracts.ts';
import type { StageDef } from './types.ts';
import { MEADOW } from './meadow.ts';
import { CAVES } from './caves.ts';

const STAGES: Partial<Record<StageId, StageDef>> = {};
const ORDER: StageId[] = [];

export function registerStage(def: StageDef): void {
  STAGES[def.id] = def;
  if (!ORDER.includes(def.id)) ORDER.push(def.id);
}

export function stageById(id: StageId): StageDef {
  const def = STAGES[id];
  if (!def) throw new Error(`Unknown stage: ${String(id)}`);
  return def;
}

/** Registered stages in journey order. */
export function stageOrder(): StageDef[] {
  const out: StageDef[] = [];
  for (const id of ORDER) {
    const def = STAGES[id];
    if (def) out.push(def);
  }
  return out;
}

registerStage(MEADOW);
registerStage(CAVES);
