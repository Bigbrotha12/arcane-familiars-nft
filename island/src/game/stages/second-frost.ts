import { SECOND_FROST_QUEEN } from '../frost/queen.ts';
import { BlizzardRule } from '../second/blizzard-rule.ts';
import { FROST } from './frost.ts';
import type { StageDef } from './types.ts';

/** The Frostpeak of the second journey: the same place while blizzards come over the ridge. */
export const SECOND_FROST: StageDef & { echoSpot: { x: number; z: number } } = {
  ...FROST,
  second: true,
  name: 'Whiteout',
  next: null,
  enemyHpMul: 1.9,
  benchRegenMul: 0.5,
  tokens: [5, 6, 7],
  arenas: {
    1: {
      label: FROST.arenas[1].label,
      waves: [
        {
          formation: 'arc',
          entries: [
            { wild: 'glinthare', count: 4, gap: 0.5, delay: 0.8 },
            { wild: 'fernhop', count: 4, gap: 0.4, delay: 1.3 },
          ],
        },
        {
          formation: 'pincer',
          entries: [
            { wild: 'fernhop', count: 5, gap: 0.4, delay: 0.8 },
            { wild: 'glinthare', count: 4, gap: 0.5, delay: 1.4 },
          ],
        },
        {
          formation: 'ring',
          entries: [
            { wild: 'glinthare', count: 5, gap: 0.45, delay: 0.8 },
            { wild: 'fernhop', count: 4, gap: 0.4, delay: 1.2 },
            { wild: 'glinthare', count: 1, gap: 0.5, delay: 2.2, elite: true },
          ],
        },
      ],
    },
    2: {
      label: FROST.arenas[2].label,
      waves: [
        {
          formation: 'behind',
          entries: [
            { wild: 'hushowl', count: 3, gap: 0.55, delay: 0.8 },
            { wild: 'glinthare', count: 5, gap: 0.45, delay: 1.3 },
          ],
        },
        {
          formation: 'ring',
          entries: [
            { wild: 'hushowl', count: 5, gap: 0.5, delay: 0.8 },
            { wild: 'glinthare', count: 2, gap: 0.5, delay: 1.6, elite: true },
          ],
        },
        {
          formation: 'random',
          entries: [
            { wild: 'glinthare', count: 5, gap: 0.45, delay: 0.8 },
            { wild: 'hushowl', count: 4, gap: 0.5, delay: 1.3 },
            { wild: 'hushowl', count: 1, gap: 0.5, delay: 2.2, elite: true },
          ],
        },
      ],
    },
    3: {
      label: FROST.arenas[3].label,
      waves: [
        {
          formation: 'random',
          entries: [
            { wild: 'mammoss', count: 3, gap: 0.55, delay: 0.8 },
            { wild: 'glinthare', count: 4, gap: 0.45, delay: 1.2 },
            { wild: 'hushowl', count: 2, gap: 0.5, delay: 1.7 },
          ],
        },
        {
          formation: 'pincer',
          entries: [
            { wild: 'hushowl', count: 4, gap: 0.5, delay: 0.8 },
            { wild: 'mammoss', count: 3, gap: 0.5, delay: 1.4 },
            { wild: 'glinthare', count: 2, gap: 0.5, delay: 2, elite: true },
          ],
        },
        {
          formation: 'elite',
          entries: [
            { wild: 'mammoss', count: 2, gap: 0.6, delay: 0.8, elite: true },
            { wild: 'hushowl', count: 2, gap: 0.55, delay: 1.4, elite: true },
            { wild: 'glinthare', count: 5, gap: 0.45, delay: 2.1 },
          ],
        },
      ],
    },
  },
  boss: SECOND_FROST_QUEEN,
  createRule: () => new BlizzardRule(),
  moods: { explore: 'frostNight', boss: 'frostNightBoss' },
  story: {
    opening: [
      'This page is stiff with cold. It crackles when you turn it.',
      'The same summit, on the night the wind came over the ridge and did not stop.',
      'Someone has left fires burning. Stay near them, or stay on your feet.',
    ],
    freed: [
      'I called the storm so that nobody would come up here. And then I listened for footsteps, all night.',
      'You lit my fires again. Every one I blew out.',
      'Leave one burning when you go. I think I would like to sit by it.',
    ],
    echo: 'Day 61. I left fires on the way up. If you are cold, that is what they are for.',
  },
  text: {
    ...FROST.text,
    arenaClear: (isletName) => `The wind drops over ${isletName}`,
    clearing: 'The storm moves on...',
    guardianAwaits: 'The Queen calls the storm',
    bossObjective: 'She calls the storm? Slide ice into her and it never comes',
    victoryTitle: 'The Storm Lies Down!',
    victorySub: 'The Queen sits by the fire',
    defeatTitle: 'The Cold Closes In',
    defeatSub: 'The fires are still burning...',
  },
};
