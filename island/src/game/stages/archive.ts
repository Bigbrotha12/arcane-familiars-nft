import type { WorldView } from '../../core/contracts.ts';
import { ARCHIVE_ECHO, ARCHIVE_ISLETS } from '../../world/archive/layout.ts';
import { TUNING } from '../tuning.ts';
import type { ArenaDef } from '../tuning.ts';
import { registerArchiveAllies } from '../archive/allies.ts';
import { registerArchiveWilds } from '../archive/enemies.ts';
import { createArchiveRule } from '../archive/rule.ts';
import { READER } from '../archive/reader.ts';
import type { StageDef } from './types.ts';

registerArchiveWilds();
registerArchiveAllies();

const ARCHIVE_ARENAS: Record<1 | 2 | 3, ArenaDef> = {
  1: {
    label: 'The Reading Hall',
    waves: [
      {
        formation: 'arc',
        entries: [
          { wild: 'quillcoil', count: 3, gap: 0.55, delay: 0.8 },
          { wild: 'fernhop', count: 3, gap: 0.55, delay: 1.2 },
        ],
      },
      {
        formation: 'behind',
        entries: [
          { wild: 'quillcoil', count: 3, gap: 0.55, delay: 0.8 },
          { wild: 'fernhop', count: 3, gap: 0.55, delay: 1.2 },
        ],
      },
      {
        formation: 'centerFar',
        entries: [
          { wild: 'quillcoil', count: 3, gap: 0.55, delay: 0.8 },
          { wild: 'fernhop', count: 3, gap: 0.55, delay: 1.2 },
        ],
      },
      {
        formation: 'ring',
        entries: [
          { wild: 'quillcoil', count: 3, gap: 0.55, delay: 0.8 },
          { wild: 'fernhop', count: 3, gap: 0.55, delay: 1.2 },
        ],
      },
      {
        formation: 'pincer',
        entries: [
          { wild: 'quillcoil', count: 3, gap: 0.55, delay: 0.8 },
          { wild: 'fernhop', count: 3, gap: 0.55, delay: 1.2 },
        ],
      },
      {
        formation: 'behind',
        entries: [
          { wild: 'quillcoil', count: 3, gap: 0.55, delay: 0.8 },
          { wild: 'fernhop', count: 3, gap: 0.55, delay: 1.2 },
        ],
      },
    ],
  },
  2: {
    label: 'The Tidal Stacks',
    waves: [
      {
        formation: 'arc',
        entries: [
          { wild: 'foldwing', count: 2, gap: 0.55, delay: 0.8 },
          { wild: 'quillcoil', count: 4, gap: 0.55, delay: 1.2 },
        ],
      },
      {
        formation: 'pincer',
        entries: [
          { wild: 'foldwing', count: 2, gap: 0.55, delay: 0.8 },
          { wild: 'quillcoil', count: 4, gap: 0.55, delay: 1.2 },
        ],
      },
      {
        formation: 'behind',
        entries: [
          { wild: 'foldwing', count: 3, gap: 0.55, delay: 0.8 },
          { wild: 'quillcoil', count: 3, gap: 0.55, delay: 1.2 },
        ],
      },
      {
        formation: 'centerFar',
        entries: [
          { wild: 'foldwing', count: 2, gap: 0.55, delay: 0.8 },
          { wild: 'quillcoil', count: 4, gap: 0.55, delay: 1.2 },
        ],
      },
      {
        formation: 'ring',
        entries: [
          { wild: 'foldwing', count: 3, gap: 0.55, delay: 0.8 },
          { wild: 'quillcoil', count: 3, gap: 0.55, delay: 1.2 },
        ],
      },
      {
        formation: 'random',
        entries: [
          { wild: 'foldwing', count: 3, gap: 0.55, delay: 0.8 },
          { wild: 'quillcoil', count: 3, gap: 0.55, delay: 1.2 },
        ],
      },
    ],
  },
  3: {
    label: 'The Drowned Observatory',
    waves: [
      {
        formation: 'behind',
        entries: [
          { wild: 'quillcoil', count: 3, gap: 0.55, delay: 0.8 },
          { wild: 'foldwing', count: 1, gap: 0.55, delay: 1.2 },
          { wild: 'glyphstone', count: 2, gap: 0.55, delay: 1.6 },
        ],
      },
      {
        formation: 'pincer',
        entries: [
          { wild: 'quillcoil', count: 3, gap: 0.55, delay: 0.8 },
          { wild: 'foldwing', count: 1, gap: 0.55, delay: 1.2 },
          { wild: 'glyphstone', count: 2, gap: 0.55, delay: 1.6 },
        ],
      },
      {
        formation: 'centerFar',
        entries: [
          { wild: 'quillcoil', count: 2, gap: 0.55, delay: 0.8 },
          { wild: 'foldwing', count: 2, gap: 0.55, delay: 1.2 },
          { wild: 'glyphstone', count: 2, gap: 0.55, delay: 1.6 },
        ],
      },
      {
        formation: 'elite',
        entries: [
          { wild: 'quillcoil', count: 1, gap: 0.55, delay: 0.8, elite: true },
          { wild: 'foldwing', count: 1, gap: 0.55, delay: 1.2, elite: true },
          { wild: 'glyphstone', count: 1, gap: 0.55, delay: 1.6, elite: true },
          { wild: 'quillcoil', count: 1, gap: 0.55, delay: 2.0 },
          { wild: 'foldwing', count: 1, gap: 0.55, delay: 2.4 },
          { wild: 'glyphstone', count: 1, gap: 0.55, delay: 2.8 },
        ],
      },
      {
        formation: 'ring',
        entries: [
          { wild: 'quillcoil', count: 3, gap: 0.55, delay: 0.8 },
          { wild: 'foldwing', count: 1, gap: 0.55, delay: 1.2 },
          { wild: 'glyphstone', count: 2, gap: 0.55, delay: 1.6 },
        ],
      },
      {
        formation: 'behind',
        entries: [
          { wild: 'quillcoil', count: 2, gap: 0.55, delay: 0.8 },
          { wild: 'foldwing', count: 2, gap: 0.55, delay: 1.2 },
          { wild: 'glyphstone', count: 2, gap: 0.55, delay: 1.6 },
        ],
      },
      {
        formation: 'elite',
        entries: [
          { wild: 'quillcoil', count: 1, gap: 0.55, delay: 0.8, elite: true },
          { wild: 'foldwing', count: 1, gap: 0.55, delay: 1.2, elite: true },
          { wild: 'glyphstone', count: 1, gap: 0.55, delay: 1.6, elite: true },
          { wild: 'quillcoil', count: 1, gap: 0.55, delay: 2.0 },
          { wild: 'foldwing', count: 1, gap: 0.55, delay: 2.4 },
          { wild: 'glyphstone', count: 1, gap: 0.55, delay: 2.8 },
        ],
      },
    ],
  },
};

const STEAM_ENGINE = 0.2;

export const ARCHIVE: StageDef & { echoSpot: { x: number; z: number } } = {
  id: 'archive',
  name: 'Sunken Archive',
  next: null,
  isletNames: [
    'The Stair of Pages',
    'The Reading Hall',
    'The Tidal Stacks',
    'The Drowned Observatory',
    'The Unfinished Chapter',
  ],
  layout: [ARCHIVE_ISLETS[0]!, ARCHIVE_ISLETS[1]!, ARCHIVE_ISLETS[2]!, ARCHIVE_ISLETS[3]!, ARCHIVE_ISLETS[4]!],
  arenas: ARCHIVE_ARENAS,
  tokens: [6, 6, 6],
  wilds: ['quillcoil', 'glyphstone', 'foldwing'],
  enemyHpMul: 1.1,
  // Every word is a swap here: with the healing of the other stages nobody could lose.
  benchRegenMul: 0.2,
  steamEngineMul: STEAM_ENGINE,
  boonTexts: {
    steamEngine: `Steam Burst heals the whole team for ${TUNING.boons.steamEngineHeal * STEAM_ENGINE} HP.`,
  },
  boss: READER,
  crystals: { kind: 'pickup', perIslet: [3, 4, 3, 3, 0] },
  startGateText: 'Light the three runes',
  lighting: 'archive',
  startLit: true,
  startPuddles: false,
  boons: ['boldInk', 'footnote', 'rhyme', 'authorsHand'],
  createRule: createArchiveRule,
  moods: { explore: 'archive', boss: 'archiveBoss' },
  music: 'archive',
  story: {
    opening: [
      'The stair is wet, and every step has a word on it.',
      'The Moonthief was wrong about the dark. Every lamp is still lit.',
      'Listen. He is still reading.',
    ],
    freed: [
      '...Oh. Is it morning? I was only resting my eyes.',
      'The storms were so loud, and the little ones could not sleep. So I read. But a lullaby without a last line cannot stop. It went up looking for anyone still awake: every light, every fire.',
      "Here it is. I had my thumb on it. '...and the storm went out to sea, and everyone slept well. The end.'",
    ],
    echo: 'Borrowed by: everyone. Due back: when the storm is over.',
  },
  text: {
    arenaClear: (isletName) => `${isletName} wakes`,
    clearing: 'The ink washes out of the water...',
    guardianAwaits: 'The Reader awaits',
    bossObjective: 'Write words to strike out his: lecterns help',
    victoryTitle: 'The Last Line!',
    victorySub: 'The Reader opens his eyes',
    defeatTitle: 'He Reads On',
    defeatSub: 'The next page turns by itself...',
  },
  async loadWorld(): Promise<(quality: 'high' | 'low') => WorldView> {
    const mod = await import('../../world/archive/world.ts');
    return (quality) => mod.createArchiveWorld(quality);
  },
  echoSpot: { x: ARCHIVE_ECHO.x, z: ARCHIVE_ECHO.z },
};
