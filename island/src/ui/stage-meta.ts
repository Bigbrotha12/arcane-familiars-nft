import type { StageId } from '../core/contracts.ts';

export interface StageMeta {
  id: string;
  name: string;
  guardian: string;
}

/** Canonical journey order, used for map positions and copy. */
export const STAGE_SEQUENCE: readonly StageMeta[] = [
  { id: 'meadow', name: 'Skybound Meadow', guardian: 'Meadow Guardian' },
  { id: 'caves', name: 'Crystal Caves', guardian: 'Cave Warden' },
  { id: 'ember', name: 'Ember Hollow', guardian: 'Ember Titan' },
  { id: 'frostpeak', name: 'Frostpeak Summit', guardian: 'Frostpeak Queen' },
  { id: 'shadow', name: 'Shadow Forest & Sunken Archive', guardian: 'Shadow Keeper' },
];

export function stageMeta(id: StageId | string): StageMeta | undefined {
  return STAGE_SEQUENCE.find((s) => s.id === id);
}

export function stageDisplayName(id: StageId | string): string {
  const meta = stageMeta(id);
  if (meta) return meta.name;
  const text = String(id ?? '');
  return text.length > 0 ? text.charAt(0).toUpperCase() + text.slice(1) : 'Next Stage';
}

export function stageGuardian(id: StageId | string): string {
  return stageMeta(id)?.guardian ?? `${stageDisplayName(id)} Guardian`;
}

export function guardianBefore(slotIndex: number): string {
  if (slotIndex <= 0) return STAGE_SEQUENCE[0].guardian;
  return STAGE_SEQUENCE[Math.min(slotIndex - 1, STAGE_SEQUENCE.length - 1)].guardian;
}
