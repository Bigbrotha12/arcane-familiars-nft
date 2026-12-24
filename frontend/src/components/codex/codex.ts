import codex from 'virtual:codex';
import type { Element, FamiliarPage, PlayableId, Unit } from '../../../../island/src/codex/types.ts';

export { codex };
export type * from '../../../../island/src/codex/types.ts';

const byId = new Map(codex.familiars.map((f) => [f.id, f]));

export function familiar(id: PlayableId): FamiliarPage {
  const found = byId.get(id);
  if (!found) throw new Error(`No page for ${id}`);
  return found;
}

export const ELEMENTS: readonly Element[] = ['fire', 'light', 'wind', 'earth', 'water'];

/** The size every plate compares with. */
export const KNOWN_HEIGHT = familiar('cinderKit').height;

export const familiarPath = (f: FamiliarPage): string => `/codex/familiars/${f.slug}`;

export const comboPath = (pair: readonly [Element, Element]): string => `/codex/combos?pair=${pair.join('-')}`;

export interface BookPage {
  path: string;
  title: string;
}

/** The whole book in reading order, so turning pages runs on from one chapter into the next. */
export const PAGES: readonly BookPage[] = [
  ...codex.familiars.map((f) => ({ path: familiarPath(f), title: f.name })),
  { path: '/codex/combos', title: 'Combos' },
  { path: '/codex/powers', title: 'Power-ups' },
  ...codex.places.map((p) => ({ path: `/codex/places/${p.slug}`, title: p.name })),
];

const SUFFIX: Record<Unit, string> = {
  damage: '',
  health: '',
  count: '',
  s: ' s',
  m: ' m',
  'm/s': ' m/s',
  '%': '%',
  deg: '°',
  x: '×',
};

export function amount(value: number, unit: Unit = 'count'): string {
  const digits = Math.abs(value) < 1 || unit === 'm' || unit === 's' ? 2 : 1;
  return `${Number(value.toFixed(digits))}${SUFFIX[unit]}`;
}

export const percentMore = (factor: number): number => Math.round((factor - 1) * 100);
