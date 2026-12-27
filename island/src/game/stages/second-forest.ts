import { SECOND_MOONTHIEF } from '../forest/moonthief.ts';
import { HuntRule } from '../second/hunt-rule.ts';
import { FOREST } from './forest.ts';
import type { StageDef } from './types.ts';

/** The Shadow Forest of the second journey: the same place without a moon, where shadows hunt. */
export const SECOND_FOREST: StageDef & { echoSpot: { x: number; z: number } } = {
  ...FOREST,
  second: true,
  name: 'New Moon',
  next: null,
  enemyHpMul: 1.75,
  benchRegenMul: 0.5,
  tokens: [5, 6, 7],
  arenas: {
    1: {
      label: FOREST.arenas[1].label,
      waves: [
        {
          formation: 'arc',
          entries: [
            { wild: 'duskpaw', count: 4, gap: 0.5, delay: 0.8 },
            { wild: 'fernhop', count: 4, gap: 0.4, delay: 1.3 },
          ],
        },
        {
          formation: 'behind',
          entries: [
            { wild: 'duskpaw', count: 5, gap: 0.45, delay: 0.8 },
            { wild: 'fernhop', count: 4, gap: 0.4, delay: 1.4 },
          ],
        },
        {
          formation: 'ring',
          entries: [
            { wild: 'fernhop', count: 5, gap: 0.4, delay: 0.8 },
            { wild: 'duskpaw', count: 4, gap: 0.45, delay: 1.2 },
            { wild: 'duskpaw', count: 1, gap: 0.5, delay: 2.2, elite: true },
          ],
        },
      ],
    },
    2: {
      label: FOREST.arenas[2].label,
      waves: [
        {
          formation: 'pincer',
          entries: [
            { wild: 'lunadust', count: 3, gap: 0.55, delay: 0.8 },
            { wild: 'duskpaw', count: 5, gap: 0.45, delay: 1.3 },
          ],
        },
        {
          formation: 'ring',
          entries: [
            { wild: 'duskpaw', count: 6, gap: 0.4, delay: 0.8 },
            { wild: 'lunadust', count: 2, gap: 0.5, delay: 1.6, elite: true },
          ],
        },
        {
          formation: 'random',
          entries: [
            { wild: 'lunadust', count: 4, gap: 0.5, delay: 0.8 },
            { wild: 'duskpaw', count: 4, gap: 0.45, delay: 1.3 },
            { wild: 'duskpaw', count: 1, gap: 0.5, delay: 2.2, elite: true },
          ],
        },
      ],
    },
    3: {
      label: FOREST.arenas[3].label,
      waves: [
        {
          formation: 'behind',
          entries: [
            { wild: 'briarfang', count: 3, gap: 0.55, delay: 0.8 },
            { wild: 'duskpaw', count: 4, gap: 0.45, delay: 1.2 },
            { wild: 'lunadust', count: 2, gap: 0.5, delay: 1.7 },
          ],
        },
        {
          formation: 'pincer',
          entries: [
            { wild: 'duskpaw', count: 4, gap: 0.45, delay: 0.8 },
            { wild: 'briarfang', count: 3, gap: 0.5, delay: 1.4 },
            { wild: 'lunadust', count: 2, gap: 0.5, delay: 2, elite: true },
          ],
        },
        {
          formation: 'elite',
          entries: [
            { wild: 'briarfang', count: 2, gap: 0.6, delay: 0.8, elite: true },
            { wild: 'lunadust', count: 2, gap: 0.55, delay: 1.4, elite: true },
            { wild: 'duskpaw', count: 5, gap: 0.45, delay: 2.1 },
          ],
        },
      ],
    },
  },
  boss: SECOND_MOONTHIEF,
  createRule: () => new HuntRule(),
  moods: { explore: 'forestNight', boss: 'forestNightBoss' },
  story: {
    opening: [
      'This page is black from edge to edge. Hold it to the light and the trees come out.',
      'The same wood, on the one night the moon does not rise.',
      'The shadows have nobody to belong to tonight. They will want to belong to you.',
    ],
    freed: [
      'You looked at three of me and knew which one was afraid. Nobody ever looked that long.',
      'The moon goes away once in every month. I only wanted to know where. I never thought to wait for it.',
      'Let the shadows walk you to the edge of the wood. They will not bite. They only ever wanted company.',
    ],
    echo: 'Night 28. No moon. I told the shadows a story so that they would sit still. They asked for one more page.',
  },
  text: {
    ...FOREST.text,
    arenaClear: (isletName) => `The shadows leave ${isletName}`,
    clearing: 'The shadows let go...',
    guardianAwaits: 'The Moonthief waits in the dark',
    bossObjective: 'Three of him? Strike the one that carries the moon',
    victoryTitle: 'The Moon Comes Back!',
    victorySub: 'The Moonthief waits up for it',
    defeatTitle: 'The Night Has No Moon',
    defeatSub: 'The shadows sit down beside you...',
  },
};
