import { SECOND_READER } from '../archive/reader.ts';
import { PenRule } from '../second/pen-rule.ts';
import { ARCHIVE } from './archive.ts';
import type { StageDef } from './types.ts';

/** The Sunken Archive of the second journey: the same halls at night, where a red pen crosses out and underlines. */
export const SECOND_ARCHIVE: StageDef & { echoSpot: { x: number; z: number } } = {
  ...ARCHIVE,
  second: true,
  name: 'Red Ink',
  next: null,
  enemyHpMul: 1.8,
  benchRegenMul: 0.5,
  tokens: [5, 6, 7],
  arenas: {
    1: {
      label: ARCHIVE.arenas[1].label,
      waves: [
        {
          formation: 'arc',
          entries: [
            { wild: 'quillcoil', count: 4, gap: 0.5, delay: 0.8 },
            { wild: 'fernhop', count: 4, gap: 0.4, delay: 1.3 },
          ],
        },
        {
          formation: 'behind',
          entries: [
            { wild: 'quillcoil', count: 5, gap: 0.45, delay: 0.8 },
            { wild: 'fernhop', count: 4, gap: 0.4, delay: 1.4 },
          ],
        },
        {
          formation: 'ring',
          entries: [
            { wild: 'fernhop', count: 5, gap: 0.4, delay: 0.8 },
            { wild: 'quillcoil', count: 4, gap: 0.45, delay: 1.2 },
            { wild: 'quillcoil', count: 1, gap: 0.5, delay: 2.2, elite: true },
          ],
        },
      ],
    },
    2: {
      label: ARCHIVE.arenas[2].label,
      waves: [
        {
          formation: 'pincer',
          entries: [
            { wild: 'foldwing', count: 3, gap: 0.55, delay: 0.8 },
            { wild: 'quillcoil', count: 5, gap: 0.45, delay: 1.3 },
          ],
        },
        {
          formation: 'ring',
          entries: [
            { wild: 'quillcoil', count: 6, gap: 0.4, delay: 0.8 },
            { wild: 'foldwing', count: 2, gap: 0.5, delay: 1.6, elite: true },
          ],
        },
        {
          formation: 'random',
          entries: [
            { wild: 'foldwing', count: 4, gap: 0.5, delay: 0.8 },
            { wild: 'quillcoil', count: 4, gap: 0.45, delay: 1.3 },
            { wild: 'quillcoil', count: 1, gap: 0.5, delay: 2.2, elite: true },
          ],
        },
      ],
    },
    3: {
      label: ARCHIVE.arenas[3].label,
      waves: [
        {
          formation: 'behind',
          entries: [
            { wild: 'glyphstone', count: 3, gap: 0.55, delay: 0.8 },
            { wild: 'quillcoil', count: 4, gap: 0.45, delay: 1.2 },
            { wild: 'foldwing', count: 2, gap: 0.5, delay: 1.7 },
          ],
        },
        {
          formation: 'pincer',
          entries: [
            { wild: 'quillcoil', count: 4, gap: 0.45, delay: 0.8 },
            { wild: 'glyphstone', count: 3, gap: 0.5, delay: 1.4 },
            { wild: 'foldwing', count: 2, gap: 0.5, delay: 2, elite: true },
          ],
        },
        {
          formation: 'elite',
          entries: [
            { wild: 'glyphstone', count: 2, gap: 0.6, delay: 0.8, elite: true },
            { wild: 'foldwing', count: 2, gap: 0.55, delay: 1.4, elite: true },
            { wild: 'quillcoil', count: 5, gap: 0.45, delay: 2.1 },
          ],
        },
      ],
    },
  },
  boss: SECOND_READER,
  createRule: () => new PenRule(),
  moods: { explore: 'archiveNight', boss: 'archiveNightBoss' },
  story: {
    opening: [
      'The last page of the book is full of red.',
      'The Reader has been up all night correcting. He wants every story to end well, and none of them does it well enough.',
      'Somewhere below, a pen is moving without a hand.',
    ],
    freed: [
      '...Was I correcting again? I only wanted to get it right. You have all been so kind to me.',
      'I crossed out the storms first. Then the dark. Then there was nobody left in it who had been brave.',
      "I have written it all back in. Look, there is one line I never touched: 'and they went out again, together.' It was underlined already.",
    ],
    echo: 'In the margin, in red: too sad. Too loud. Too dark. And under it, smaller: keep.',
  },
  text: {
    ...ARCHIVE.text,
    arenaClear: (isletName) => `The red ink runs out of ${isletName}`,
    clearing: 'The red ink washes away...',
    guardianAwaits: 'The Reader is correcting',
    bossObjective: 'Strike out his words. When he crosses out the page, run to the golden line',
    victoryTitle: 'Nothing Crossed Out!',
    victorySub: 'The Reader puts the red pen down',
    defeatTitle: 'See Me After Class',
    defeatSub: 'The pen writes something in the margin...',
  },
};
