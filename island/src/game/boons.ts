import type { Boon, Element, PlayableId, Rarity } from '../core/contracts.ts';
import { BOON_BY_ID, BOON_DEFS, HERO_ORDER, TUNING, boonUsefulForTeam } from './tuning.ts';
import type { BoonDef } from './tuning.ts';
import { pickWeighted } from './util.ts';
import type { Rng } from './util.ts';

export const ALL_BOONS: readonly BoonDef[] = BOON_DEFS;

export function boonById(id: string): BoonDef | undefined {
  return BOON_BY_ID[id];
}

/** `texts`: what the stage says instead, StageDef.boonTexts. */
export function publicBoon(def: BoonDef, texts?: Readonly<Record<string, string>>): Boon {
  const description = texts?.[def.id] ?? def.description;
  return { id: def.id, name: def.name, description, element: def.element, rarity: def.rarity };
}

export function rollBoonChoices(
  owned: readonly string[],
  rng: Rng,
  count = TUNING.boons.offerCount,
  team: readonly PlayableId[] = HERO_ORDER,
  stageBoons: readonly string[] = [],
  /** Offers only these while there are any left. */
  rarity?: Rarity,
  texts?: Readonly<Record<string, string>>
): Boon[] {
  const taken = new Set(owned);
  const result: Boon[] = [];
  const rarities: Rarity[] = ['common', 'rare', 'epic'];
  while (result.length < count) {
    const pool = BOON_DEFS.filter(
      (b) => !taken.has(b.id) && boonUsefulForTeam(b.id, team) && (!b.stage || stageBoons.includes(b.id))
    );
    if (pool.length === 0) break;
    const lists = rarities.map((r) => pool.filter((b) => b.rarity === r)).filter((list) => list.length > 0);
    const wanted = rarity ? lists.filter((list) => list[0]!.rarity === rarity) : lists;
    const byRarity = wanted.length > 0 ? wanted : lists;
    if (byRarity.length === 0) break;
    const weights = byRarity.map((list) => TUNING.boons.rarityWeight[list[0].rarity]);
    const chosenRarity = pickWeighted(byRarity, weights, rng);
    const def = chosenRarity[Math.floor(rng() * chosenRarity.length) % chosenRarity.length];
    taken.add(def.id);
    result.push(publicBoon(def, texts));
  }
  return result;
}

export type BoonFlag =
  | 'wildfire'
  | 'undertow'
  | 'afterimage'
  | 'relayRunner'
  | 'supercell'
  | 'kindred'
  | 'steamEngine'
  | 'shootingStars'
  | 'hearth'
  | 'cometTail'
  | 'riptide'
  | 'galeStep'
  | 'stoneheart'
  | 'bramblePact'
  | 'prismHeart'
  | 'chainSpark'
  | 'longEcho'
  | 'echoChamber'
  | 'caveIn'
  | 'lanternHeart'
  | 'slowGlass'
  | 'bigBang'
  | 'fireWalker'
  | 'glassblower'
  | 'curlingStone'
  | 'avalanche'
  | 'deepFreeze'
  | 'coldSnap'
  | 'longDusk'
  | 'mothSwarm'
  | 'patientPaws'
  | 'nightWalker'
  | 'boldInk'
  | 'footnote'
  | 'rhyme'
  | 'authorsHand';

export function hasBoon(boons: ReadonlySet<string>, id: BoonFlag): boolean {
  return boons.has(id);
}

export function boonElementColor(element: Element | null): number {
  switch (element) {
    case 'fire':
      return 0xf97316;
    case 'water':
      return 0x3b9cf6;
    case 'light':
      return 0xffd15c;
    case 'wind':
      return 0x22d3ee;
    case 'earth':
      return 0x10b981;
    default:
      return 0x7c5cfc;
  }
}
