// Landing-page-only presentation data. Familiar names, descriptions, stats and
// affinities come from @arcane-familiars/game-logic; this file only pairs a
// species id with the art imports the landing page needs.

import { AREAS, FAMILIARS } from '@arcane-familiars/game-logic';

import verdantMeadow from '@/assets/landing/area-verdant-meadow.webp';
import verdantMeadowTwo from '@/assets/landing/area-verdant-meadow-2.webp';
import crystalCaves from '@/assets/landing/area-crystal-caves.webp';
import shadowForest from '@/assets/landing/area-shadow-forest.webp';
import emberHollow from '@/assets/landing/area-ember-hollow.webp';
import frostpeakSummit from '@/assets/landing/area-frostpeak-summit.webp';
import sunkenArchive from '@/assets/landing/area-sunken-archive.webp';

const portraitModules = import.meta.glob('../../assets/landing/familiar-*.webp', {
  eager: true,
  import: 'default',
}) as Record<string, string>;

/** Species id -> 256x256 transparent portrait. */
export const FAMILIAR_PORTRAITS: Record<string, string> = Object.fromEntries(
  Object.entries(portraitModules).map(([path, src]) => [path.replace(/^.*familiar-/, '').replace(/\.webp$/, ''), src])
);

export function portraitFor(id: string): string {
  return FAMILIAR_PORTRAITS[id] ?? '';
}

/** Area id -> 640x480 area painting. */
export const AREA_PAINTINGS: Record<string, string> = {
  verdantMeadow,
  crystalCaves,
  shadowForest,
  emberHollow,
  frostpeakSummit,
  sunkenArchive,
};

const HOME_AREA_OVERRIDES: Record<string, string> = {
  petalWisp: 'verdantMeadow',
  honeyBear: 'verdantMeadow',
  thornWolf: 'shadowForest',
};

/** First area in play order that lists the species, with a few hand-tuned homes. */
export function homeAreaOf(id: string): string {
  const override = HOME_AREA_OVERRIDES[id];
  if (override) return override;

  for (const area of Object.values(AREAS)) {
    if (area.encounterPool.includes(id) || area.baseFamiliar === id) return area.id;
  }

  return 'verdantMeadow';
}

const BACKDROP_OVERRIDES: Record<string, string> = {
  leafBunny: verdantMeadowTwo,
  petalWisp: verdantMeadowTwo,
  sparkMouse: frostpeakSummit,
  aquaSprite: sunkenArchive,
  tideTurtle: sunkenArchive,
};

export interface HeroFamiliar {
  /** Species id in FAMILIARS. */
  id: string;
  /** 256x256 transparent portrait. */
  portrait: string;
  /** 640x480 area painting shown behind the portrait. */
  backdrop: string;
}

const AREA_ORDER = Object.keys(AREAS);
const FAMILIAR_ORDER = Object.keys(FAMILIARS);

const rankedPlayable = FAMILIAR_ORDER.filter((id) => !FAMILIARS[id].isBoss)
  .map((id, index) => ({
    id,
    index,
    areaRank: AREA_ORDER.indexOf(homeAreaOf(id)),
  }))
  .sort((a, b) => a.areaRank - b.areaRank || a.index - b.index)
  .map(({ id }) => ({
    id,
    portrait: portraitFor(id),
    backdrop: BACKDROP_OVERRIDES[id] ?? AREA_PAINTINGS[homeAreaOf(id)],
  }));

function withLeadFirst(list: HeroFamiliar[], leadId: string): HeroFamiliar[] {
  const lead = list.find((item) => item.id === leadId);
  if (!lead) return list;
  return [lead, ...list.filter((item) => item.id !== leadId)];
}

/** Every playable familiar, ordered by home area then codex order. */
export const HERO_FAMILIARS: HeroFamiliar[] = withLeadFirst(rankedPlayable, 'whiteDog');
