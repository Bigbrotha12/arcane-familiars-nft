import type { StageId } from '../core/contracts.ts';

export interface StageMeta {
  id: string;
  name: string;
  guardian: string;
}

/** Canonical journey order, used for map positions and copy. */
export const STAGE_SEQUENCE: readonly StageMeta[] = [
  { id: 'meadow', name: 'Skybound Meadow', guardian: 'Meadow Guardian' },
  { id: 'caves', name: 'Crystal Caves', guardian: 'Cave Warden' },
  { id: 'ember', name: 'Ember Hollow', guardian: 'Ember Titan' },
  { id: 'frost', name: 'Frostpeak Summit', guardian: 'Queen of Frostpeak' },
  { id: 'forest', name: 'Shadow Forest', guardian: 'Moonthief' },
  { id: 'archive', name: 'Sunken Archive', guardian: 'Reader' },
];

export function stageMeta(id: StageId | string): StageMeta | undefined {
  return STAGE_SEQUENCE.find((s) => s.id === id);
}

export function stageDisplayName(id: StageId | string): string {
  const meta = stageMeta(id);
  if (meta) return meta.name;
  const text = String(id ?? '');
  return text.length > 0 ? text.charAt(0).toUpperCase() + text.slice(1) : 'Next Stage';
}

export function stageGuardian(id: StageId | string): string {
  return stageMeta(id)?.guardian ?? `${stageDisplayName(id)} Guardian`;
}

const STAGE_PLACES: Record<string, string> = {
  meadow: 'meadow',
  caves: 'caves',
  ember: 'hollow',
  frost: 'peak',
  frostpeak: 'peak',
  forest: 'forest',
  archive: 'archive',
};

export function stagePlace(id: StageId | string | null | undefined): string {
  return STAGE_PLACES[String(id ?? 'meadow')] ?? 'meadow';
}

export function pauseSubtitle(stage?: StageId | null): string {
  return `Take a breath. The ${stagePlace(stage ?? 'meadow')} will wait.`;
}

export interface StageSummaryCopy {
  kickerWon: string;
  kickerLost: string;
  storyWon: string;
  storyLost: string;
  /** Instead of storyLost when foes hit softer on the next try. */
  storyEasier?: string;
  emblem: 'earth' | 'light' | 'fire' | 'water' | 'wind';
  moreSoon: string | null;
}

const STAGE_SUMMARY: Record<string, StageSummaryCopy> = {
  meadow: {
    kickerWon: 'The meadow blooms',
    kickerLost: 'The blight lingers',
    storyWon:
      'The Guardian blooms with light, the blight melts into wildflowers, and the sky belongs to the familiars once more.',
    storyLost:
      'The familiars rest beneath the violet mist. The meadow remembers your courage and will bloom when you return.',
    storyEasier: 'You have worn the blight down. Everything here will hit softer on your next try.',
    emblem: 'earth',
    moreSoon: null,
  },
  caves: {
    kickerWon: 'The crystals wake',
    kickerLost: 'The dark holds on',
    storyWon:
      'The Cave Warden shines once more, the blight slips back into the dark, and the crystals glow for the familiars again.',
    storyLost:
      'The familiars rest among the dim crystals. The caves remember your courage and will glow when you return.',
    emblem: 'light',
    moreSoon: 'Ember Hollow is still asleep. More soon.',
  },
  ember: {
    kickerWon: 'The lava calms',
    kickerLost: 'The fire holds on',
    storyWon:
      'The Ember Titan cools to soft gold, the blight falls away, and fresh shoots and fire-lilies rise from the ash.',
    storyLost:
      'The familiars rest beside the cooling lava. Ember Hollow remembers your courage and will bloom when you return.',
    emblem: 'fire',
    moreSoon: 'Frostpeak Summit is still asleep. More soon.',
  },
  frost: {
    kickerWon: 'The dawn returns',
    kickerLost: 'The winter holds on',
    storyWon:
      'The Queen of Frostpeak opens her eyes, her gown turns from ice to blossom white, and the sun rises over the peak.',
    storyLost:
      'The familiars rest in the frozen hush. Frostpeak Summit remembers your courage and will wake when you return.',
    emblem: 'water',
    moreSoon: 'The Shadow Forest and the Sunken Archive are still asleep. More soon.',
  },
  forest: {
    kickerWon: 'The moon is home',
    kickerLost: 'The night holds on',
    storyWon:
      'The Moonthief lets the moon go, silver light pours through the branches, and every shadow in the forest is only a shadow again.',
    storyLost:
      'The familiars rest under the dark leaves. The Shadow Forest remembers your courage and will keep a light for you.',
    emblem: 'light',
    moreSoon: 'The Sunken Archive is still asleep. More soon.',
  },
  archive: {
    kickerWon: 'The story ends well',
    kickerLost: 'The lullaby goes on',
    storyWon:
      'The Reader opens his eyes and reads the last line awake. The ink runs out of the water, and the sun comes down to the bottom of the sea.',
    storyLost:
      'The familiars rest between the shelves. The Sunken Archive remembers your courage and will keep your page open.',
    emblem: 'water',
    moreSoon: null,
  },
  'second-meadow': {
    kickerWon: 'The night is over',
    kickerLost: 'The night goes on',
    storyWon:
      'The last of the blight goes up in sparks. The Guardian sleeps on under the stars, and this time his dreams are green.',
    storyLost:
      'The familiars rest by the light of the runes, where the blight never comes. The meadow will wait for you.',
    emblem: 'earth',
    moreSoon: null,
  },
  'second-caves': {
    kickerWon: 'The lights stay on',
    kickerLost: 'The dark goes on',
    storyWon:
      'One crystal after another stays awake, until the whole cavern hums. The Warden counts them twice, just to be sure.',
    storyLost:
      'The familiars rest around the last glimmer on the stair. The caves will wait for you, and so will the light.',
    emblem: 'light',
    moreSoon: null,
  },
  'second-ember': {
    kickerWon: 'The tide goes out',
    kickerLost: 'The lava takes the floor',
    storyWon:
      'The lava sinks back into its pools and stays there. The Titan lowers his arms, one after the other, and sits down on the warm stone.',
    storyLost:
      'The familiars rest on the stair, above the heat. The lava will fall again, and you know where the stones are.',
    emblem: 'fire',
    moreSoon: null,
  },
  'second-frost': {
    kickerWon: 'The storm lies down',
    kickerLost: 'The cold closes in',
    storyWon:
      'The wind drops, and for the first time tonight you can hear the fires crackle. The Queen folds her cloak around the smallest of you and stays until morning.',
    storyLost: 'The familiars huddle on the stair, warm again and close together. The storm will tire before you do.',
    emblem: 'fire',
    moreSoon: null,
  },
  'second-forest': {
    kickerWon: 'The shadows sit down',
    kickerLost: 'The dark keeps walking',
    storyWon:
      'A thin silver line comes up behind the trees. The Moonthief holds his breath until it is a moon again, and every shadow in the wood lies down at the feet of someone it knows.',
    storyLost: 'The familiars rest at the root door, back to back. The shadows wait outside, and so does the morning.',
    emblem: 'light',
    moreSoon: null,
  },
  'second-archive': {
    kickerWon: 'The last page is clean',
    kickerLost: 'The pen writes on',
    storyWon:
      'The red runs out of the sea, and every crossed out word comes back by itself. The Reader reads the whole book once more, slowly, and does not change a thing.',
    storyLost:
      'The familiars rest on the wet stair and read their own names in the margin. Not one of them is misspelled.',
    emblem: 'water',
    moreSoon: null,
  },
};

export function stageSummaryCopy(id: string): StageSummaryCopy {
  const found = STAGE_SUMMARY[id];
  if (found) return found;
  const name = stageDisplayName(id);
  return {
    kickerWon: `${name} is free`,
    kickerLost: `${name} holds on`,
    storyWon: `${name} returns to the light and the blight slips away.`,
    storyLost: `The familiars rest in ${name}. It remembers your courage and will bloom when you return.`,
    emblem: 'earth',
    moreSoon: null,
  };
}

export function nextStageInSequence(id: string): string | null {
  const idx = STAGE_SEQUENCE.findIndex((s) => s.id === id);
  if (idx < 0 || idx + 1 >= STAGE_SEQUENCE.length) return null;
  return STAGE_SEQUENCE[idx + 1].name;
}

export function guardianBefore(slotIndex: number): string {
  if (slotIndex <= 0) return STAGE_SEQUENCE[0].guardian;
  return STAGE_SEQUENCE[Math.min(slotIndex - 1, STAGE_SEQUENCE.length - 1)].guardian;
}
