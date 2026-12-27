import type { StageId } from '../../core/contracts.ts';
import type { StageDef } from './types.ts';
import { MEADOW } from './meadow.ts';
import { CAVES } from './caves.ts';
import { EMBER } from './ember.ts';
import { FROST } from './frost.ts';
import { FOREST } from './forest.ts';
import { ARCHIVE } from './archive.ts';
import { SECOND_ARCHIVE } from './second-archive.ts';
import { SECOND_CAVES } from './second-caves.ts';
import { SECOND_EMBER } from './second-ember.ts';
import { SECOND_FOREST } from './second-forest.ts';
import { SECOND_FROST } from './second-frost.ts';
import { SECOND_MEADOW } from './second-meadow.ts';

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

/** The stages of the second journey that are built. They are not part of the first one's order. */
const SECOND_STAGES: Partial<Record<StageId, StageDef>> = {
  meadow: SECOND_MEADOW,
  caves: SECOND_CAVES,
  ember: SECOND_EMBER,
  frost: SECOND_FROST,
  forest: SECOND_FOREST,
  archive: SECOND_ARCHIVE,
};

export function secondStage(id: StageId): StageDef | null {
  return SECOND_STAGES[id] ?? null;
}

export const RELEASED_STAGES: readonly StageId[] = ['meadow', 'caves', 'ember', 'frost', 'forest', 'archive'];

export function isStageReleased(id: StageId): boolean {
  for (const released of RELEASED_STAGES) if (released === id) return true;
  return false;
}

export function releasedNextStage(def: StageDef): StageDef | null {
  const next = def.next;
  if (!next || !isStageReleased(next)) return null;
  try {
    return stageById(next);
  } catch {
    return null;
  }
}

registerStage(MEADOW);
registerStage(CAVES);
registerStage(EMBER);
registerStage(FROST);
registerStage(FOREST);
registerStage(ARCHIVE);

if (RELEASED_STAGES.includes('ember')) CAVES.next = 'ember';
if (RELEASED_STAGES.includes('frost')) EMBER.next = 'frost';
if (RELEASED_STAGES.includes('forest')) FROST.next = 'forest';
if (RELEASED_STAGES.includes('archive')) FOREST.next = 'archive';
