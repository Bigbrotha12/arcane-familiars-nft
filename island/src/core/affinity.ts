import type { Element, StageId } from './contracts.ts';

export interface Affinity {
  /** Familiars of this element hit harder here. */
  readonly strong: Element;
  /** Familiars of this element hit softer here. */
  readonly soft: Element;
}

export const AFFINITY_FACTOR = { strong: 1.25, soft: 0.75 } as const;

/** One rule for everything that lives in a place, its guardian included. The meadow has none. */
export const STAGE_AFFINITY: Readonly<Record<StageId, Affinity | null>> = {
  meadow: null,
  caves: { strong: 'light', soft: 'earth' },
  ember: { strong: 'water', soft: 'fire' },
  frost: { strong: 'fire', soft: 'water' },
  forest: { strong: 'light', soft: 'earth' },
  archive: { strong: 'light', soft: 'water' },
};

export type AffinityHit = 'strong' | 'soft' | null;

export function affinityOf(stage: StageId | null | undefined, element: Element | null): AffinityHit {
  const rule = stage ? STAGE_AFFINITY[stage] : null;
  if (!rule || !element) return null;
  if (element === rule.strong) return 'strong';
  return element === rule.soft ? 'soft' : null;
}
