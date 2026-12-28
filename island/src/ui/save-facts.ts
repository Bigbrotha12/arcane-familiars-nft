import { HAS_SECOND_JOURNEY } from '../core/edition.ts';
import { OPEN_BADGES, openCount } from '../game/badges.ts';
import { bondLevel } from '../game/bond.ts';
import { STAGE_IDS, type SaveData } from '../game/save.ts';
import { WILD_PLAYABLE_ORDER } from '../game/tuning.ts';
import type { IconName } from './icons.ts';

/** What is in a save, in a few lines. */
export function saveFacts(save: SaveData): { icon: IconName; text: string }[] {
  const freed = STAGE_IDS.filter((id) => save.stages[id]?.cleared || (id === 'meadow' && save.bestSeconds !== null));
  const nights = STAGE_IDS.filter((id) => save.second[id]?.cleared).length;
  const best = Math.max(1, ...Object.values(save.bonds).map((b) => bondLevel(b.xp)));
  const facts: { icon: IconName; text: string }[] = [
    { icon: 'star', text: `${freed.length} of ${STAGE_IDS.length} guardians freed` },
    { icon: 'leaf', text: `${save.tamed.length} of ${WILD_PLAYABLE_ORDER.length} wild familiars` },
    { icon: 'trophy', text: `${openCount(save.feats.badges)} of ${OPEN_BADGES.length} badges` },
    { icon: 'heart', text: `Highest bond level: ${best}` },
  ];
  if (HAS_SECOND_JOURNEY && nights > 0)
    facts.push({ icon: 'sparkle', text: `Second Journey: ${nights} of ${STAGE_IDS.length}` });
  return facts;
}
