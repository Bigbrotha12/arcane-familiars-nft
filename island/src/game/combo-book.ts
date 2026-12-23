import type { ComboEntry, Element } from '../core/contracts.ts';

export interface ComboDef {
  id: string;
  name: string;
  elements: readonly [Element, Element];
  description: string;
}

export const COMBO_BOOK: readonly ComboDef[] = [
  {
    id: 'steam',
    name: 'Steam Burst',
    elements: ['fire', 'water'],
    description: 'Fire and water burst in a 4 m cloud that damages, slows and blinds nearby enemies.',
  },
  {
    id: 'prism',
    name: 'Prism Arc',
    elements: ['water', 'light'],
    description: 'Water and light arc through up to four enemies and electrify water within 4.2 m.',
  },
  {
    id: 'solar',
    name: 'Solar Flare',
    elements: ['fire', 'light'],
    description: 'Fire and light flare for heavy damage and a stagger, splashing nearby enemies for less.',
  },
  {
    id: 'gale',
    name: 'Gale',
    elements: ['wind', 'earth'],
    description: 'Wind with any element pulls nearby enemies in, damages them and spreads the other element.',
  },
  {
    id: 'bloom',
    name: 'Bloom',
    elements: ['earth', 'water'],
    description: 'Earth with fire, water or light roots enemies in a 2.9 m ring and heals the active familiar.',
  },
  {
    id: 'firestorm',
    name: 'Firestorm',
    elements: ['fire', 'wind'],
    description: 'Gale, and enemies within 2.5 m of the burst catch fire and burn for 3 s.',
  },
  {
    id: 'maelstrom',
    name: 'Maelstrom',
    elements: ['water', 'wind'],
    description: 'Gale, and a 3 m water puddle is left where the target stood.',
  },
  {
    id: 'aurora',
    name: 'Aurora',
    elements: ['light', 'wind'],
    description: 'Gale, and every familiar recharges abilities 30% faster for 3 s.',
  },
  {
    id: 'magma',
    name: 'Magma Burst',
    elements: ['fire', 'earth'],
    description: 'Bloom, and every enemy rooted by it catches fire and burns for 3 s.',
  },
  {
    id: 'crystalBloom',
    name: 'Crystal Bloom',
    elements: ['light', 'earth'],
    description: 'Bloom, and five light shards fly out to hit other enemies and wake resonance crystals.',
  },
];

const BY_ID = new Map(COMBO_BOOK.map((c) => [c.id, c]));

export function comboDef(id: string): ComboDef | undefined {
  return BY_ID.get(id);
}

export function comboBook(found: readonly string[]): ComboEntry[] {
  const have = new Set(found);
  return COMBO_BOOK.map((c) => ({
    id: c.id,
    name: c.name,
    elements: [c.elements[0], c.elements[1]] as const,
    description: c.description,
    found: have.has(c.id),
  }));
}
