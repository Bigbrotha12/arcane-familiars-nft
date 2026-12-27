import { SECOND_CAVE_WARDEN } from '../caves/warden.ts';
import { DarkRule } from '../second/dark-rule.ts';
import { CAVES } from './caves.ts';
import type { StageDef } from './types.ts';

/** The Caves of the second journey: the same place without any light but what the heroes wake. */
export const SECOND_CAVES: StageDef & { echoSpot: { x: number; z: number } } = {
  ...CAVES,
  second: true,
  name: 'Lights Out',
  next: null,
  enemyHpMul: 1.55,
  benchRegenMul: 0.5,
  tokens: [4, 5, 6],
  arenas: {
    1: {
      label: CAVES.arenas[1].label,
      waves: [
        {
          formation: 'arc',
          entries: [
            { wild: 'geodig', count: 5, gap: 0.45, delay: 0.8 },
            { wild: 'fernhop', count: 5, gap: 0.4, delay: 1.3 },
          ],
        },
        {
          formation: 'ring',
          entries: [
            { wild: 'geodig', count: 5, gap: 0.5, delay: 0.8 },
            { wild: 'pingwing', count: 2, gap: 0.5, delay: 1.4 },
          ],
        },
        {
          formation: 'random',
          entries: [
            { wild: 'geodig', count: 5, gap: 0.5, delay: 0.8 },
            { wild: 'fernhop', count: 6, gap: 0.35, delay: 1.2 },
            { wild: 'geodig', count: 1, gap: 0.5, delay: 2.2, elite: true },
          ],
        },
      ],
    },
    2: {
      label: CAVES.arenas[2].label,
      waves: [
        {
          formation: 'pincer',
          entries: [
            { wild: 'pingwing', count: 5, gap: 0.45, delay: 0.8 },
            { wild: 'geodig', count: 4, gap: 0.5, delay: 1.3 },
          ],
        },
        {
          formation: 'ring',
          entries: [
            { wild: 'driftshell', count: 3, gap: 0.5, delay: 0.8 },
            { wild: 'pingwing', count: 3, gap: 0.5, delay: 1.6, elite: true },
          ],
        },
        {
          formation: 'behind',
          entries: [
            { wild: 'geodig', count: 6, gap: 0.45, delay: 0.8 },
            { wild: 'pingwing', count: 5, gap: 0.45, delay: 1.3 },
            { wild: 'geodig', count: 1, gap: 0.5, delay: 2.2, elite: true },
          ],
        },
      ],
    },
    3: {
      label: CAVES.arenas[3].label,
      waves: [
        {
          formation: 'random',
          entries: [
            { wild: 'pingwing', count: 6, gap: 0.4, delay: 0.8 },
            { wild: 'geodig', count: 6, gap: 0.45, delay: 1.2 },
            { wild: 'driftshell', count: 2, gap: 0.6, delay: 1.8 },
          ],
        },
        {
          formation: 'pincer',
          entries: [
            { wild: 'driftshell', count: 4, gap: 0.5, delay: 0.8 },
            { wild: 'pingwing', count: 4, gap: 0.45, delay: 1.5, elite: true },
          ],
        },
        {
          formation: 'elite',
          entries: [
            { wild: 'driftshell', count: 2, gap: 0.6, delay: 0.8, elite: true },
            { wild: 'geodig', count: 2, gap: 0.55, delay: 1.4, elite: true },
            { wild: 'pingwing', count: 5, gap: 0.45, delay: 2.1 },
          ],
        },
      ],
    },
  },
  boss: SECOND_CAVE_WARDEN,
  createRule: () => new DarkRule(),
  moods: { explore: 'cavesDark', boss: 'cavesDarkBoss' },
  story: {
    opening: [
      'The next page is black from edge to edge. You have to hold it against a lamp to read it.',
      'The same caves, on a night when the crystals are too tired to shine for long.',
      'Something hums in the dark. Stay where the light is, and never let the last one go out.',
    ],
    freed: [
      'I put them out so nothing would find us. And then I could not find anyone either.',
      'You carried the light from stone to stone. All that way, just to say hello.',
      'Leave one burning when you go, please. The small ones like it. And so do I.',
    ],
    echo: 'I counted the lights again. Four, three, two. I do not like this game.',
  },
  text: {
    ...CAVES.text,
    arenaClear: (isletName) => `${isletName} keeps its light`,
    guardianAwaits: 'The Warden sits in the dark',
    bossObjective: 'Rings on the crystals? A combo on him keeps the lights on',
    victoryTitle: 'The Lights Stay On!',
    victorySub: 'The Warden is not afraid of the dark any more',
    defeatTitle: 'The Last Light Goes Out',
    defeatSub: 'The crystals hum in their sleep...',
  },
};
