import type { WorldView } from '../../core/contracts.ts';
import { EMBER_ECHO, EMBER_ISLETS } from '../../world/ember/layout.ts';
import { TUNING } from '../tuning.ts';
import type { ArenaDef } from '../tuning.ts';
import { EMBER_TITAN } from '../ember/titan.ts';
import '../ember/enemies.ts';
import { createEmberRule } from '../ember/rule.ts';
import type { EmberRule } from '../ember/rule.ts';
import type { StageDef } from './types.ts';

function createEmberRuleWithHints(): EmberRule {
  const rule = createEmberRule();
  return Object.assign(rule, {
    hintSteps: () => [
      { text: 'React near lava: it turns to glass', done: rule.pools.some((p) => p.seq >= 1) },
      { text: 'React again to shatter it', done: rule.pools.some((p) => p.seq >= 2) },
    ],
  });
}

const EMBER_ARENAS: Record<1 | 2 | 3, ArenaDef> = {
  1: {
    label: 'Cinder Steps',
    waves: [
      {
        formation: 'arc',
        entries: [
          { wild: 'foxfire', count: 3, gap: 0.65, delay: 0.8 },
          { wild: 'fernhop', count: 2, gap: 0.5, delay: 1.3 },
        ],
      },
      {
        formation: 'behind',
        entries: [
          { wild: 'foxfire', count: 3, gap: 0.6, delay: 0.8 },
          { wild: 'fernhop', count: 4, gap: 0.45, delay: 1.3 },
        ],
      },
      {
        formation: 'random',
        entries: [
          { wild: 'foxfire', count: 4, gap: 0.55, delay: 0.8 },
          { wild: 'fernhop', count: 5, gap: 0.4, delay: 1.15 },
        ],
      },
      {
        formation: 'ring',
        entries: [
          { wild: 'foxfire', count: 4, gap: 0.55, delay: 0.8 },
          { wild: 'fernhop', count: 5, gap: 0.4, delay: 1.15 },
        ],
      },
      {
        formation: 'centerFar',
        entries: [
          { wild: 'foxfire', count: 4, gap: 0.55, delay: 0.8 },
          { wild: 'fernhop', count: 4, gap: 0.4, delay: 1.15 },
        ],
      },
    ],
  },
  2: {
    label: 'Kettle Springs',
    waves: [
      {
        formation: 'arc',
        entries: [
          { wild: 'kettletoad', count: 2, gap: 0.7, delay: 0.8 },
          { wild: 'foxfire', count: 3, gap: 0.6, delay: 1.3 },
        ],
      },
      {
        formation: 'pincer',
        entries: [
          { wild: 'kettletoad', count: 2, gap: 0.65, delay: 0.8 },
          { wild: 'foxfire', count: 4, gap: 0.55, delay: 1.3 },
        ],
      },
      {
        formation: 'behind',
        entries: [
          { wild: 'kettletoad', count: 3, gap: 0.6, delay: 0.8 },
          { wild: 'foxfire', count: 4, gap: 0.55, delay: 1.25 },
        ],
      },
      {
        formation: 'ring',
        entries: [
          { wild: 'kettletoad', count: 3, gap: 0.6, delay: 0.8 },
          { wild: 'foxfire', count: 5, gap: 0.5, delay: 1.2 },
        ],
      },
      {
        formation: 'random',
        entries: [
          { wild: 'kettletoad', count: 4, gap: 0.55, delay: 0.8 },
          { wild: 'foxfire', count: 5, gap: 0.5, delay: 1.15 },
        ],
      },
    ],
  },
  3: {
    label: 'The Slag Run',
    waves: [
      {
        formation: 'random',
        entries: [
          { wild: 'foxfire', count: 2, gap: 0.55, delay: 0.8 },
          { wild: 'kettletoad', count: 3, gap: 0.6, delay: 1.1 },
          { wild: 'basaltusk', count: 2, gap: 0.6, delay: 1.5 },
        ],
      },
      {
        formation: 'pincer',
        entries: [
          { wild: 'basaltusk', count: 2, gap: 0.6, delay: 0.8 },
          { wild: 'kettletoad', count: 3, gap: 0.6, delay: 1.2 },
        ],
      },
      {
        formation: 'ring',
        entries: [
          { wild: 'foxfire', count: 3, gap: 0.5, delay: 0.8 },
          { wild: 'kettletoad', count: 3, gap: 0.55, delay: 1.1 },
          { wild: 'basaltusk', count: 2, gap: 0.6, delay: 1.4 },
        ],
      },
      {
        formation: 'elite',
        entries: [
          { wild: 'foxfire', count: 1, gap: 0.6, delay: 0.8, elite: true },
          { wild: 'basaltusk', count: 1, gap: 0.6, delay: 1.2, elite: true },
          { wild: 'kettletoad', count: 1, gap: 0.6, delay: 1.6, elite: true },
          { wild: 'foxfire', count: 2, gap: 0.5, delay: 2.1 },
          { wild: 'kettletoad', count: 2, gap: 0.55, delay: 2.5 },
        ],
      },
      {
        formation: 'ring',
        entries: [
          { wild: 'foxfire', count: 3, gap: 0.5, delay: 0.8 },
          { wild: 'kettletoad', count: 3, gap: 0.55, delay: 1.1 },
          { wild: 'basaltusk', count: 2, gap: 0.6, delay: 1.4 },
        ],
      },
      {
        formation: 'random',
        entries: [
          { wild: 'foxfire', count: 3, gap: 0.5, delay: 0.8 },
          { wild: 'kettletoad', count: 3, gap: 0.55, delay: 1.1 },
          { wild: 'basaltusk', count: 2, gap: 0.6, delay: 1.4 },
        ],
      },
    ],
  },
};

const EMBER_DEF: StageDef = {
  id: 'ember',
  name: 'Ember Hollow',
  next: null,
  isletNames: ['The Warm Stair', 'Cinder Steps', 'Kettle Springs', 'The Slag Run', "The Titan's Hearth"],
  layout: EMBER_ISLETS as unknown as StageDef['layout'],
  arenas: EMBER_ARENAS,
  tokens: [3, 3, 4],
  wilds: ['foxfire', 'basaltusk', 'kettletoad'],
  enemyHpMul: 1,
  boss: EMBER_TITAN,
  crystals: { kind: 'pickup', perIslet: TUNING.crystals.perIslet },
  startGateText: 'Cool the pool',
  lighting: 'ember',
  startLit: true,
  startPuddles: false,
  boons: ['slowGlass', 'bigBang', 'fireWalker', 'glassblower'],
  createRule: createEmberRuleWithHints,
  moods: { explore: 'ember', boss: 'emberBoss' },
  music: 'ember',
  story: {
    opening: [
      'It is warm down here. Too warm.',
      'The forge used to sing. Now it only roars.',
      'Fire feeds what followed you. Cool the ground, and be quick.',
    ],
    freed: [
      '...The roaring stopped. Was that me?',
      'It came looking for light, so I gave it fire. I burned it, and burned it, and it only grew. It was eating.',
      'When my hearth had nothing left it climbed on, up to the snow. The Queen of Frostpeak is patient, but the cold is not a wall. It is only slow. Take my warmth with you.',
    ],
    echo: 'Day 40. More fire. Day 41. More fire. Day 42. It likes the fire.',
  },
  text: {
    arenaClear: (isletName) => `${isletName} cools to amber`,
    clearing: 'The lava calms...',
    guardianAwaits: 'The Titan awaits',
    bossObjective: 'Cool the lava to glass. Shatter it under him.',
    victoryTitle: 'Ember Hollow Freed!',
    victorySub: 'The Titan returns to the light',
    defeatTitle: 'The Fire Rages On',
    defeatSub: 'The blight feeds on the flame...',
  },
  async loadWorld(): Promise<(quality: 'high' | 'low') => WorldView> {
    const mod = await import('../../world/ember/world.ts');
    return (quality) => mod.createEmberWorld(quality);
  },
};

export const EMBER: StageDef & { echoSpot: { x: number; z: number } } = {
  ...EMBER_DEF,
  echoSpot: { x: EMBER_ECHO.x, z: EMBER_ECHO.z },
};
