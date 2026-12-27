import { SECOND_EMBER_TITAN } from '../ember/titan.ts';
import { TideRule } from '../second/tide-rule.ts';
import { EMBER } from './ember.ts';
import type { StageDef } from './types.ts';

/** The Hollow of the second journey: the same place while its lava rises and falls. */
export const SECOND_EMBER: StageDef & { echoSpot: { x: number; z: number } } = {
  ...EMBER,
  second: true,
  name: 'High Tide',
  next: null,
  enemyHpMul: 1.5,
  benchRegenMul: 0.5,
  tokens: [4, 5, 6],
  arenas: {
    1: {
      label: EMBER.arenas[1].label,
      waves: [
        {
          formation: 'arc',
          entries: [
            { wild: 'foxfire', count: 4, gap: 0.55, delay: 0.8 },
            { wild: 'fernhop', count: 4, gap: 0.4, delay: 1.3 },
          ],
        },
        {
          formation: 'behind',
          entries: [
            { wild: 'fernhop', count: 6, gap: 0.35, delay: 0.8 },
            { wild: 'foxfire', count: 3, gap: 0.5, delay: 1.4 },
          ],
        },
        {
          formation: 'ring',
          entries: [
            { wild: 'foxfire', count: 4, gap: 0.5, delay: 0.8 },
            { wild: 'fernhop', count: 5, gap: 0.4, delay: 1.2 },
            { wild: 'foxfire', count: 1, gap: 0.5, delay: 2.2, elite: true },
          ],
        },
      ],
    },
    2: {
      label: EMBER.arenas[2].label,
      waves: [
        {
          formation: 'pincer',
          entries: [
            { wild: 'kettletoad', count: 3, gap: 0.55, delay: 0.8 },
            { wild: 'foxfire', count: 5, gap: 0.45, delay: 1.3 },
          ],
        },
        {
          formation: 'ring',
          entries: [
            { wild: 'kettletoad', count: 5, gap: 0.5, delay: 0.8 },
            { wild: 'foxfire', count: 2, gap: 0.5, delay: 1.6, elite: true },
          ],
        },
        {
          formation: 'random',
          entries: [
            { wild: 'kettletoad', count: 4, gap: 0.5, delay: 0.8 },
            { wild: 'foxfire', count: 5, gap: 0.45, delay: 1.2 },
            { wild: 'kettletoad', count: 1, gap: 0.5, delay: 2.2, elite: true },
          ],
        },
      ],
    },
    3: {
      label: EMBER.arenas[3].label,
      waves: [
        {
          formation: 'random',
          entries: [
            { wild: 'basaltusk', count: 3, gap: 0.55, delay: 0.8 },
            { wild: 'foxfire', count: 4, gap: 0.45, delay: 1.2 },
            { wild: 'kettletoad', count: 3, gap: 0.5, delay: 1.7 },
          ],
        },
        {
          formation: 'pincer',
          entries: [
            { wild: 'kettletoad', count: 4, gap: 0.5, delay: 0.8 },
            { wild: 'basaltusk', count: 3, gap: 0.5, delay: 1.4 },
            { wild: 'foxfire', count: 2, gap: 0.5, delay: 2, elite: true },
          ],
        },
        {
          formation: 'elite',
          entries: [
            { wild: 'basaltusk', count: 2, gap: 0.6, delay: 0.8, elite: true },
            { wild: 'kettletoad', count: 2, gap: 0.55, delay: 1.4, elite: true },
            { wild: 'foxfire', count: 5, gap: 0.45, delay: 2.1 },
          ],
        },
      ],
    },
  },
  boss: SECOND_EMBER_TITAN,
  createRule: () => new TideRule(),
  moods: { explore: 'emberTide', boss: 'emberTideBoss' },
  story: {
    opening: [
      'This page is warm to the touch, and its edges are singed.',
      'The same hollow, on a night when the lava will not stay in its pools.',
      'It breathes in, and it breathes out. When you hear the deep horn, find a stone to stand on.',
    ],
    freed: [
      'I called it up every night. I thought, if the floor burns, nothing can come for us.',
      'You stood on a piece of glass in the middle of it all and waited for me to be done.',
      'It is going out now. Mind the edges, they stay hot until morning.',
    ],
    echo: 'Day 43. The floor is fire too now. I sit very still on my stone.',
  },
  text: {
    ...EMBER.text,
    arenaClear: (isletName) => `The lava leaves ${isletName}`,
    clearing: 'The lava runs off...',
    guardianAwaits: 'The Titan calls the tide',
    bossObjective: 'He calls the lava? Turn a pool to glass and it stays down',
    victoryTitle: 'The Tide Goes Out!',
    victorySub: 'The Titan lets the lava sleep',
    defeatTitle: 'The Lava Takes the Floor',
    defeatSub: 'It will fall again...',
  },
};
