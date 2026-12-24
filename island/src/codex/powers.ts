import type { PlayableId, StageId } from '../core/contracts.ts';
import { BOON_DEFS, BOON_ELEMENTS, BOON_KITS, HEROES } from '../game/tuning.ts';
import { boonIconName } from '../ui/boonMeta.ts';
import { icon } from '../ui/icons.ts';
import type { PowerPage } from './types.ts';

export function powerPages(released: readonly StageId[], roster: readonly PlayableId[]): PowerPage[] {
  return BOON_DEFS.filter((b) => !b.stage || released.includes(b.stage)).map((b) => {
    const elements = BOON_ELEMENTS[b.id];
    const helps = elements ? roster.filter((id) => elements.includes(HEROES[id].element)) : (BOON_KITS[b.id] ?? null);
    return {
      id: b.id,
      name: b.name,
      description: b.description,
      element: b.element,
      rarity: b.rarity,
      icon: icon(boonIconName(b.id)),
      stage: b.stage ?? null,
      helps,
      needs: BOON_KITS[b.id] ?? [],
      needsElements: elements ?? [],
    };
  });
}
