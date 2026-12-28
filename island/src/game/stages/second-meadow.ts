import { BlightRule } from '../second/blight-rule.ts';
import { SECOND_MEADOW_GUARDIAN } from '../boss.ts';
import { ISLET_NAMES } from '../tuning.ts';
import { MEADOW } from './meadow.ts';
import type { StageDef } from './types.ts';

/** The Meadow of the second journey: the same place at night, with the blight on the move. */
export const SECOND_MEADOW: StageDef = {
  ...MEADOW,
  second: true,
  name: 'Meadow at Midnight',
  next: null,
  enemyHpMul: 1.4,
  ease: undefined,
  tokens: [3, 4, 5],
  arenas: {
    1: {
      label: ISLET_NAMES[1],
      waves: [
        {
          formation: 'arc',
          entries: [
            { wild: 'fernhop', count: 6, gap: 0.3, delay: 0.7 },
            { wild: 'zephyrPip', count: 2, gap: 0.4, delay: 1.2 },
          ],
        },
        {
          formation: 'ring',
          entries: [
            { wild: 'fernhop', count: 6, gap: 0.3, delay: 0.7 },
            { wild: 'honeyguard', count: 1, gap: 0.5, delay: 1.4 },
          ],
        },
        {
          formation: 'random',
          entries: [
            { wild: 'fernhop', count: 8, gap: 0.3, delay: 0.7 },
            { wild: 'zephyrPip', count: 4, gap: 0.4, delay: 1.1 },
            { wild: 'fernhop', count: 1, gap: 0.4, delay: 2.2, elite: true },
          ],
        },
      ],
    },
    2: {
      label: ISLET_NAMES[2],
      waves: [
        {
          formation: 'pincer',
          entries: [
            { wild: 'zephyrPip', count: 6, gap: 0.35, delay: 0.7 },
            { wild: 'fernhop', count: 6, gap: 0.3, delay: 1.2 },
          ],
        },
        {
          formation: 'ring',
          entries: [
            { wild: 'honeyguard', count: 3, gap: 0.5, delay: 0.8 },
            { wild: 'zephyrPip', count: 2, gap: 0.4, delay: 1.8, elite: true },
          ],
        },
        {
          formation: 'behind',
          entries: [
            { wild: 'fernhop', count: 12, gap: 0.3, delay: 0.8 },
            { wild: 'zephyrPip', count: 5, gap: 0.38, delay: 1.3 },
            { wild: 'fernhop', count: 2, gap: 0.5, delay: 2.2, elite: true },
          ],
        },
      ],
    },
    3: {
      label: ISLET_NAMES[3],
      waves: [
        {
          formation: 'random',
          entries: [
            { wild: 'fernhop', count: 10, gap: 0.3, delay: 0.7 },
            { wild: 'zephyrPip', count: 6, gap: 0.36, delay: 1.1 },
          ],
        },
        {
          formation: 'pincer',
          entries: [
            { wild: 'honeyguard', count: 3, gap: 0.6, delay: 0.8 },
            { wild: 'fernhop', count: 3, gap: 0.4, delay: 1.6, elite: true },
          ],
        },
        {
          formation: 'elite',
          entries: [
            { wild: 'honeyguard', count: 2, gap: 0.5, delay: 0.7, elite: true },
            { wild: 'zephyrPip', count: 3, gap: 0.5, delay: 1.4, elite: true },
            { wild: 'fernhop', count: 8, gap: 0.3, delay: 2.2 },
          ],
        },
      ],
    },
  },
  boss: SECOND_MEADOW_GUARDIAN,
  createRule: () => new BlightRule(),
  moods: { explore: 'meadowNight', boss: 'meadowNightBoss' },
  story: {
    opening: [
      'A page was stuck to the back of the last one. The same meadow, but at night.',
      'Here the blight does not wait to be found. It walks in from the edges.',
      'But look closely. Wherever two elements meet, it burns.',
    ],
    freed: [
      'You came. Even in the dark, you came.',
      'I dreamed the green had left me again. Then I smelled smoke, and it smelled like you.',
      'There are more pages stuck together back there. The next one is all black. Take a light with you, brave ones.',
    ],
    echo: null,
  },
  text: {
    ...MEADOW.text,
    arenaClear: (isletName) => `${isletName} is green again`,
    clearing: 'The blight burns away...',
    guardianAwaits: 'The Guardian stirs in his sleep',
    bossObjective: 'Combos burn his blight away',
    victoryTitle: 'The Night is Over!',
    victorySub: 'The Guardian sleeps in peace',
    defeatTitle: 'The Blight Closes In',
    defeatSub: 'The meadow waits for morning...',
  },
};
