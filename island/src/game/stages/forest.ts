import type { WorldView } from '../../core/contracts.ts';
import { FROST_ECHO, FROST_ISLETS } from '../../world/frost/layout.ts';
import { TUNING } from '../tuning.ts';
import type { ArenaDef } from '../tuning.ts';
import { registerForestAllies } from '../forest/allies.ts';
import { registerForestWilds } from '../forest/enemies.ts';
import { FROST_QUEEN } from '../frost/queen.ts';
import type { StageDef } from './types.ts';

registerForestWilds();
registerForestAllies();

const FOREST_ARENAS: Record<1 | 2 | 3, ArenaDef> = {
  1: {
    label: 'Firefly Glade',
    waves: [
      {
        formation: 'arc',
        entries: [
          { wild: 'duskpaw', count: 3, gap: 0.55, delay: 0.8 },
          { wild: 'fernhop', count: 2, gap: 0.55, delay: 1.2 },
        ],
      },
      {
        formation: 'behind',
        entries: [
          { wild: 'duskpaw', count: 3, gap: 0.55, delay: 0.8 },
          { wild: 'fernhop', count: 3, gap: 0.55, delay: 1.2 },
        ],
      },
      {
        formation: 'centerFar',
        entries: [
          { wild: 'duskpaw', count: 3, gap: 0.55, delay: 0.8 },
          { wild: 'fernhop', count: 3, gap: 0.55, delay: 1.2 },
        ],
      },
      {
        formation: 'ring',
        entries: [
          { wild: 'duskpaw', count: 3, gap: 0.55, delay: 0.8 },
          { wild: 'fernhop', count: 3, gap: 0.55, delay: 1.2 },
        ],
      },
      {
        formation: 'pincer',
        entries: [
          { wild: 'duskpaw', count: 3, gap: 0.55, delay: 0.8 },
          { wild: 'fernhop', count: 3, gap: 0.55, delay: 1.2 },
        ],
      },
      {
        formation: 'behind',
        entries: [
          { wild: 'duskpaw', count: 3, gap: 0.55, delay: 0.8 },
          { wild: 'fernhop', count: 3, gap: 0.55, delay: 1.2 },
        ],
      },
    ],
  },
  2: {
    label: 'The Watching Wood',
    waves: [
      {
        formation: 'arc',
        entries: [
          { wild: 'lunadust', count: 2, gap: 0.55, delay: 0.8 },
          { wild: 'duskpaw', count: 3, gap: 0.55, delay: 1.2 },
        ],
      },
      {
        formation: 'pincer',
        entries: [
          { wild: 'lunadust', count: 2, gap: 0.55, delay: 0.8 },
          { wild: 'duskpaw', count: 4, gap: 0.55, delay: 1.2 },
        ],
      },
      {
        formation: 'behind',
        entries: [
          { wild: 'lunadust', count: 3, gap: 0.55, delay: 0.8 },
          { wild: 'duskpaw', count: 3, gap: 0.55, delay: 1.2 },
        ],
      },
      {
        formation: 'centerFar',
        entries: [
          { wild: 'lunadust', count: 2, gap: 0.55, delay: 0.8 },
          { wild: 'duskpaw', count: 4, gap: 0.55, delay: 1.2 },
        ],
      },
      {
        formation: 'ring',
        entries: [
          { wild: 'lunadust', count: 3, gap: 0.55, delay: 0.8 },
          { wild: 'duskpaw', count: 3, gap: 0.55, delay: 1.2 },
        ],
      },
      {
        formation: 'random',
        entries: [
          { wild: 'lunadust', count: 3, gap: 0.55, delay: 0.8 },
          { wild: 'duskpaw', count: 3, gap: 0.55, delay: 1.2 },
        ],
      },
    ],
  },
  3: {
    label: 'Moonless Hollow',
    waves: [
      {
        formation: 'behind',
        entries: [
          { wild: 'duskpaw', count: 2, gap: 0.55, delay: 0.8 },
          { wild: 'lunadust', count: 1, gap: 0.55, delay: 1.2 },
          { wild: 'briarfang', count: 2, gap: 0.55, delay: 1.6 },
        ],
      },
      {
        formation: 'pincer',
        entries: [
          { wild: 'duskpaw', count: 2, gap: 0.55, delay: 0.8 },
          { wild: 'lunadust', count: 1, gap: 0.55, delay: 1.2 },
          { wild: 'briarfang', count: 2, gap: 0.55, delay: 1.6 },
        ],
      },
      {
        formation: 'centerFar',
        entries: [
          { wild: 'duskpaw', count: 2, gap: 0.55, delay: 0.8 },
          { wild: 'lunadust', count: 2, gap: 0.55, delay: 1.2 },
          { wild: 'briarfang', count: 1, gap: 0.55, delay: 1.6 },
        ],
      },
      {
        formation: 'elite',
        entries: [
          { wild: 'duskpaw', count: 1, gap: 0.55, delay: 0.8, elite: true },
          { wild: 'lunadust', count: 1, gap: 0.55, delay: 1.2, elite: true },
          { wild: 'briarfang', count: 1, gap: 0.55, delay: 1.6, elite: true },
          { wild: 'duskpaw', count: 1, gap: 0.55, delay: 2.0 },
          { wild: 'lunadust', count: 1, gap: 0.55, delay: 2.4 },
          { wild: 'briarfang', count: 1, gap: 0.55, delay: 2.8 },
        ],
      },
      {
        formation: 'ring',
        entries: [
          { wild: 'duskpaw', count: 2, gap: 0.55, delay: 0.8 },
          { wild: 'lunadust', count: 1, gap: 0.55, delay: 1.2 },
          { wild: 'briarfang', count: 2, gap: 0.55, delay: 1.6 },
        ],
      },
      {
        formation: 'behind',
        entries: [
          { wild: 'duskpaw', count: 2, gap: 0.55, delay: 0.8 },
          { wild: 'lunadust', count: 2, gap: 0.55, delay: 1.2 },
          { wild: 'briarfang', count: 1, gap: 0.55, delay: 1.6 },
        ],
      },
      {
        formation: 'elite',
        entries: [
          { wild: 'duskpaw', count: 1, gap: 0.55, delay: 0.8, elite: true },
          { wild: 'lunadust', count: 1, gap: 0.55, delay: 1.2, elite: true },
          { wild: 'briarfang', count: 1, gap: 0.55, delay: 1.6, elite: true },
          { wild: 'duskpaw', count: 1, gap: 0.55, delay: 2.0 },
          { wild: 'lunadust', count: 1, gap: 0.55, delay: 2.4 },
          { wild: 'briarfang', count: 1, gap: 0.55, delay: 2.8 },
        ],
      },
    ],
  },
};

/** Frost's ground and boss stand in until the forest's own are there. */
export const FOREST: StageDef & { echoSpot: { x: number; z: number } } = {
  id: 'forest',
  name: 'Shadow Forest',
  next: null,
  isletNames: ['The Root Door', 'Firefly Glade', 'The Watching Wood', 'Moonless Hollow', 'Under the Stolen Moon'],
  layout: [FROST_ISLETS[0]!, FROST_ISLETS[1]!, FROST_ISLETS[2]!, FROST_ISLETS[3]!, FROST_ISLETS[4]!],
  arenas: FOREST_ARENAS,
  tokens: [4, 4, 5],
  wilds: ['duskpaw', 'lunadust', 'briarfang'],
  enemyHpMul: 1,
  boss: FROST_QUEEN,
  crystals: { kind: 'pickup', perIslet: TUNING.crystals.perIslet },
  startGateText: 'Hide in the shade until the eye falls shut',
  lighting: 'forest',
  startLit: true,
  startPuddles: false,
  boons: [],
  createRule: null,
  moods: { explore: 'forest', boss: 'forestBoss' },
  music: 'forest',
  story: {
    opening: [
      'Below the snow, the trees begin. They are older than the islands.',
      'Someone took the moon out of this sky.',
      'Do not knock. Let the wood think nobody came.',
    ],
    freed: [
      '...You walked in my shade and I did not hear you. Then perhaps the one below did not hear you either.',
      'There is a door under these roots. I took the moon so he could not read by it, and grew the wood over him. But shadows listen, and mine learned the words by heart.',
      'He is not wicked, the one who reads. He is asleep. Someone has to wake him. Take my moon, little ones. It is dark down there.',
    ],
    echo: 'He read to us when the storms were bad. We asked for one more page. We always asked for one more page.',
  },
  text: {
    arenaClear: (isletName) => `${isletName} wakes`,
    clearing: 'The moonlight comes back...',
    guardianAwaits: 'The Moonthief awaits',
    bossObjective: 'Strike from the dark while he searches.',
    victoryTitle: 'The Moon Is Home!',
    victorySub: 'The Moonthief lets it go',
    defeatTitle: 'The Wood Keeps Quiet',
    defeatSub: 'The leaves hang still...',
  },
  async loadWorld(): Promise<(quality: 'high' | 'low') => WorldView> {
    const mod = await import('../../world/frost/world.ts');
    return (quality) => mod.createFrostWorld(quality);
  },
  echoSpot: { x: FROST_ECHO.x, z: FROST_ECHO.z },
};
