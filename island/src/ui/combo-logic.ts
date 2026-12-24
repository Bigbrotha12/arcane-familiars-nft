import type { ComboEntry, Element } from '../core/contracts.ts';

export const COMBO_TOTAL = 10;

export const CANONICAL_COMBOS: readonly ComboEntry[] = [
  {
    id: 'steam',
    name: 'Steam Burst',
    elements: ['fire', 'water'],
    description: 'Fire meets water: a burst of steam that shoves and slows nearby foes.',
    found: false,
  },
  {
    id: 'prism',
    name: 'Prism Arc',
    elements: ['water', 'light'],
    description: 'Light bends through water and chains to more enemies.',
    found: false,
  },
  {
    id: 'solar',
    name: 'Solar Flare',
    elements: ['fire', 'light'],
    description: 'A heavy, staggering burst of light and flame.',
    found: false,
  },
  {
    id: 'gale',
    name: 'Gale',
    elements: ['wind', 'earth'],
    description: 'Wind and earth answer: pulls nearby enemies in and spreads marks.',
    found: false,
  },
  {
    id: 'bloom',
    name: 'Bloom',
    elements: ['earth', 'water'],
    description: 'Roots burst up, hold enemies and heal the active familiar.',
    found: false,
  },
  {
    id: 'firestorm',
    name: 'Firestorm',
    elements: ['fire', 'wind'],
    description: 'Gale, and burns the enemies in the middle.',
    found: false,
  },
  {
    id: 'maelstrom',
    name: 'Maelstrom',
    elements: ['water', 'wind'],
    description: 'Gale, and leaves a wide pool of water behind.',
    found: false,
  },
  {
    id: 'aurora',
    name: 'Aurora',
    elements: ['light', 'wind'],
    description: 'Gale, and abilities recharge faster for a moment.',
    found: false,
  },
  {
    id: 'magma',
    name: 'Magma Burst',
    elements: ['fire', 'earth'],
    description: 'Bloom, and the rooted enemies burn.',
    found: false,
  },
  {
    id: 'crystalBloom',
    name: 'Crystal Bloom',
    elements: ['light', 'earth'],
    description: 'Bloom, and light shards strike other enemies and wake crystals.',
    found: false,
  },
] as const;

export interface ComboBook {
  slots: ComboEntry[];
  found: number;
  total: number;
}

function copyEntry(entry: ComboEntry): ComboEntry {
  const elements: readonly [Element, Element] = [entry.elements[0], entry.elements[1]];
  return {
    id: entry.id,
    name: entry.name,
    elements,
    description: entry.description,
    found: entry.found === true,
  };
}

/** Fills a book to ten slots, keeping the supplied entries and order when present. */
export function buildComboBook(combos: readonly ComboEntry[]): ComboBook {
  const supplied = combos.slice(0, COMBO_TOTAL).map(copyEntry);
  const slots = supplied.slice();
  const seen = new Set(slots.map((s) => s.id));
  for (const canonical of CANONICAL_COMBOS) {
    if (slots.length >= COMBO_TOTAL) break;
    if (seen.has(canonical.id)) continue;
    slots.push(copyEntry(canonical));
    seen.add(canonical.id);
  }
  while (slots.length < COMBO_TOTAL) slots.push(copyEntry(CANONICAL_COMBOS[slots.length] ?? CANONICAL_COMBOS[0]));
  return {
    slots,
    found: slots.filter((s) => s.found).length,
    total: COMBO_TOTAL,
  };
}

export function comboCountLabel(found: number, total = COMBO_TOTAL): string {
  return `${Math.max(0, Math.min(total, Math.floor(found)))} of ${total} found`;
}
