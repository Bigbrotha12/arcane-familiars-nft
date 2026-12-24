import type { WorldView } from '../../core/contracts.ts';
import { EMBER_ECHO, EMBER_ISLETS } from '../../world/ember/layout.ts';
import { TUNING } from '../tuning.ts';
import type { ArenaDef } from '../tuning.ts';
import { EMBER_TITAN } from '../ember/titan.ts';
import { registerFrostWilds } from '../frost/enemies.ts';
import { registerFrostAllies } from '../frost/allies.ts';
import '../frost/kits.ts';
import type { StageDef } from './types.ts';

registerFrostWilds();
registerFrostAllies();

const FROST_ARENAS: Record<1 | 2 | 3, ArenaDef> = {
  1: {
    label: 'Quiet Slope',
    waves: [
      {
        formation: 'arc',
        entries: [
          { wild: 'glinthare', count: 3, gap: 0.6, delay: 0.8 },
          { wild: 'fernhop', count: 2, gap: 0.5, delay: 1.3 },
        ],
      },
      {
        formation: 'behind',
        entries: [
          { wild: 'glinthare', count: 3, gap: 0.55, delay: 0.8 },
          { wild: 'fernhop', count: 4, gap: 0.45, delay: 1.3 },
        ],
      },
      {
        formation: 'random',
        entries: [
          { wild: 'glinthare', count: 4, gap: 0.55, delay: 0.8 },
          { wild: 'fernhop', count: 5, gap: 0.4, delay: 1.15 },
        ],
      },
      {
        formation: 'ring',
        entries: [
          { wild: 'glinthare', count: 4, gap: 0.55, delay: 0.8 },
          { wild: 'fernhop', count: 5, gap: 0.4, delay: 1.15 },
        ],
      },
      {
        formation: 'centerFar',
        entries: [
          { wild: 'glinthare', count: 4, gap: 0.55, delay: 0.8 },
          { wild: 'fernhop', count: 4, gap: 0.4, delay: 1.15 },
        ],
      },
    ],
  },
  2: {
    label: 'Bellwind Pass',
    waves: [
      {
        formation: 'arc',
        entries: [
          { wild: 'hushowl', count: 2, gap: 0.7, delay: 0.8 },
          { wild: 'glinthare', count: 3, gap: 0.6, delay: 1.3 },
        ],
      },
      {
        formation: 'pincer',
        entries: [
          { wild: 'hushowl', count: 3, gap: 0.65, delay: 0.8 },
          { wild: 'glinthare', count: 3, gap: 0.6, delay: 1.3 },
        ],
      },
      {
        formation: 'behind',
        entries: [
          { wild: 'hushowl', count: 3, gap: 0.6, delay: 0.8 },
          { wild: 'glinthare', count: 4, gap: 0.55, delay: 1.25 },
        ],
      },
      {
        formation: 'ring',
        entries: [
          { wild: 'hushowl', count: 4, gap: 0.6, delay: 0.8 },
          { wild: 'glinthare', count: 4, gap: 0.55, delay: 1.2 },
        ],
      },
      {
        formation: 'random',
        entries: [
          { wild: 'hushowl', count: 4, gap: 0.55, delay: 0.8 },
          { wild: 'glinthare', count: 5, gap: 0.5, delay: 1.15 },
        ],
      },
    ],
  },
  3: {
    label: 'The Mirror Shelf',
    waves: [
      {
        formation: 'random',
        entries: [
          { wild: 'glinthare', count: 3, gap: 0.55, delay: 0.8 },
          { wild: 'hushowl', count: 3, gap: 0.55, delay: 1.1 },
          { wild: 'mammoss', count: 1, gap: 0.6, delay: 1.5 },
        ],
      },
      {
        formation: 'pincer',
        entries: [
          { wild: 'glinthare', count: 2, gap: 0.55, delay: 0.8 },
          { wild: 'hushowl', count: 2, gap: 0.55, delay: 1.15 },
          { wild: 'mammoss', count: 1, gap: 0.6, delay: 1.5 },
        ],
      },
      {
        formation: 'ring',
        entries: [
          { wild: 'glinthare', count: 3, gap: 0.5, delay: 0.8 },
          { wild: 'hushowl', count: 3, gap: 0.55, delay: 1.1 },
          { wild: 'mammoss', count: 2, gap: 0.6, delay: 1.45 },
        ],
      },
      {
        formation: 'random',
        entries: [
          { wild: 'glinthare', count: 2, gap: 0.5, delay: 0.8 },
          { wild: 'hushowl', count: 3, gap: 0.55, delay: 1.1 },
          { wild: 'mammoss', count: 2, gap: 0.6, delay: 1.45 },
        ],
      },
      {
        formation: 'ring',
        entries: [
          { wild: 'glinthare', count: 3, gap: 0.5, delay: 0.8 },
          { wild: 'hushowl', count: 3, gap: 0.55, delay: 1.1 },
          { wild: 'mammoss', count: 2, gap: 0.6, delay: 1.45 },
        ],
      },
      {
        formation: 'elite',
        entries: [
          { wild: 'glinthare', count: 1, gap: 0.6, delay: 0.8, elite: true },
          { wild: 'hushowl', count: 1, gap: 0.6, delay: 1.2, elite: true },
          { wild: 'mammoss', count: 1, gap: 0.6, delay: 1.6, elite: true },
          { wild: 'glinthare', count: 2, gap: 0.5, delay: 2.1 },
          { wild: 'hushowl', count: 2, gap: 0.5, delay: 2.4 },
          { wild: 'mammoss', count: 1, gap: 0.6, delay: 2.8 },
        ],
      },
    ],
  },
};

const FROST_DEF: StageDef = {
  id: 'frost',
  name: 'Frostpeak Summit',
  next: null,
  isletNames: ['The Still Gate', 'Quiet Slope', 'Bellwind Pass', 'The Mirror Shelf', 'The Winter Court'],
  layout: [EMBER_ISLETS[0]!, EMBER_ISLETS[1]!, EMBER_ISLETS[2]!, EMBER_ISLETS[3]!, EMBER_ISLETS[4]!],
  arenas: FROST_ARENAS,
  tokens: [3, 3, 4],
  wilds: ['glinthare', 'hushowl', 'mammoss'],
  enemyHpMul: 1,
  boss: EMBER_TITAN,
  crystals: { kind: 'pickup', perIslet: TUNING.crystals.perIslet },
  lighting: 'frost',
  startLit: true,
  startPuddles: false,
  boons: [],
  createRule: null,
  moods: { explore: 'frost', boss: 'frostBoss' },
  music: 'frost',
  story: {
    opening: [
      "The Titan's warmth goes with you. You will need it.",
      'Nothing moves up here. Only her breath.',
      'She froze the whole mountain to hold it still. Listen. It is still whispering.',
    ],
    freed: [
      '...Who let the morning in? I had stopped it so carefully.',
      'Fire fed it, so I gave it winter. My snow, my birds, myself. And in all that quiet I could hear it. Page after page, like an old book.',
      'It is no beast, little ones. It is a voice, reading. Follow it down, below the tree line. And knock softly.',
    ],
    echo: 'If you can read this, it is spring. If it is not spring, please hold still.',
  },
  text: {
    arenaClear: (isletName) => `${isletName} wakes`,
    clearing: 'The frost loosens...',
    guardianAwaits: 'The Queen awaits',
    bossObjective: 'Freeze her court and send it sliding, then crack her crown.',
    victoryTitle: 'Frostpeak Wakes!',
    victorySub: 'The Queen opens her eyes',
    defeatTitle: 'The Winter Holds',
    defeatSub: 'The frost keeps its silence...',
  },
  async loadWorld(): Promise<(quality: 'high' | 'low') => WorldView> {
    const mod = await import('../../world/ember/world.ts');
    return (quality) => mod.createEmberWorld(quality);
  },
};

export const FROST: StageDef & { echoSpot: { x: number; z: number } } = {
  ...FROST_DEF,
  echoSpot: { x: EMBER_ECHO.x, z: EMBER_ECHO.z },
};
