import type { Rarity } from '../core/contracts.ts';
import type { IconName } from './icons.ts';

export const RARITY_LABEL: Record<Rarity, string> = {
  common: 'Common',
  rare: 'Rare',
  epic: 'Epic',
};

export const BOON_ICONS: Record<string, IconName> = {
  wildfire: 'boonWildfire',
  undertow: 'boonUndertow',
  afterimage: 'boonAfterimage',
  relayRunner: 'boonRelayRunner',
  supercell: 'boonSupercell',
  kindred: 'boonKindred',
  steamEngine: 'boonSteamEngine',
  shootingStars: 'boonShootingStars',
  hearth: 'boonHearth',
  cometTail: 'boonCometTail',
  riptide: 'boonRiptide',
  galeStep: 'boonGaleStep',
  stoneheart: 'boonStoneheart',
  bramblePact: 'boonBramblePact',
  prismHeart: 'boonPrismHeart',
  chainSpark: 'boonChainSpark',
  longEcho: 'boonLongEcho',
  echoChamber: 'boonEchoChamber',
  caveIn: 'boonCaveIn',
  lanternHeart: 'boonLanternHeart',
  slowGlass: 'boonSlowGlass',
  bigBang: 'boonBigBang',
  fireWalker: 'boonFireWalker',
  glassblower: 'boonGlassblower',
  curlingStone: 'boonCurlingStone',
  avalanche: 'boonAvalanche',
  deepFreeze: 'boonDeepFreeze',
  coldSnap: 'boonColdSnap',
  longDusk: 'boonLongDusk',
  mothSwarm: 'boonMothSwarm',
  patientPaws: 'boonPatientPaws',
  nightWalker: 'boonNightWalker',
  boldInk: 'boonBoldInk',
  footnote: 'boonFootnote',
  rhyme: 'boonRhyme',
  authorsHand: 'boonAuthorsHand',
};

export function boonIconName(id: string): IconName {
  return BOON_ICONS[id] ?? 'sparkle';
}
