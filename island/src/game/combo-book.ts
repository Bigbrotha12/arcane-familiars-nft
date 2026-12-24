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
    description: 'A cloud of steam that hurts, slows and blinds everyone in it.',
  },
  {
    id: 'prism',
    name: 'Prism Arc',
    elements: ['water', 'light'],
    description: 'Light jumps between up to four enemies and electrifies water nearby.',
  },
  {
    id: 'solar',
    name: 'Solar Flare',
    elements: ['fire', 'light'],
    description: 'One heavy, staggering blast that splashes everyone close by.',
  },
  {
    id: 'gale',
    name: 'Gale',
    elements: ['wind', 'earth'],
    description: 'A whirl that pulls enemies together and spreads the other element to them.',
  },
  {
    id: 'bloom',
    name: 'Bloom',
    elements: ['earth', 'water'],
    description: 'Roots hold enemies in place, and your familiar heals a little.',
  },
  {
    id: 'firestorm',
    name: 'Firestorm',
    elements: ['fire', 'wind'],
    description: 'A whirl that pulls enemies together and sets the ones in the middle on fire.',
  },
  {
    id: 'maelstrom',
    name: 'Maelstrom',
    elements: ['water', 'wind'],
    description: 'A whirl that pulls enemies together and leaves deep water behind.',
  },
  {
    id: 'aurora',
    name: 'Aurora',
    elements: ['light', 'wind'],
    description: 'A whirl that pulls enemies together and makes abilities recharge faster for a moment.',
  },
  {
    id: 'magma',
    name: 'Magma Burst',
    elements: ['fire', 'earth'],
    description: 'Burning roots hold enemies in place, and your familiar heals a little.',
  },
  {
    id: 'crystalBloom',
    name: 'Crystal Bloom',
    elements: ['light', 'earth'],
    description: 'Roots that heal you, and five shards that strike others and wake cave crystals.',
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
