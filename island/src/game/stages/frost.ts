import type { WorldView } from '../../core/contracts.ts';
import { FROST_ECHO, FROST_ISLETS } from '../../world/frost/layout.ts';
import { TUNING } from '../tuning.ts';
import type { ArenaDef } from '../tuning.ts';
import { FROST_QUEEN } from '../frost/queen.ts';
import { createFrostRule } from '../frost/rule.ts';
import type { FrostRule } from '../frost/rule.ts';
import { registerFrostWilds } from '../frost/enemies.ts';
import { registerFrostAllies } from '../frost/allies.ts';
import '../frost/kits.ts';
import type { StageDef } from './types.ts';

registerFrostWilds();
registerFrostAllies();

export const FROST_HINTS = [
  'Combine two elements: the foe freezes',
  'Finish a combo or cast: the ice slides',
  'Bowl over 3 at once',
] as const;

function createFrostRuleWithHints(): FrostRule {
  const rule = createFrostRule();
  const seen = { froze: false, launched: false, swept: false };
  const step = rule.update;
  rule.update = (game, dt) => {
    step.call(rule, game, dt);
    for (let i = 0; i < game.events.length; i++) {
      const type = game.events[i]!.type;
      if (type === 'freeze') seen.froze = true;
      else if (type === 'blockLaunch') seen.launched = true;
      else if (type === 'sweep') seen.swept = true;
    }
  };
  return Object.assign(rule, {
    hintSteps: () => [
      { text: FROST_HINTS[0], done: seen.froze },
      { text: FROST_HINTS[1], done: seen.launched },
      { text: FROST_HINTS[2], done: seen.swept },
    ],
  });
}

const FROST_ARENAS: Record<1 | 2 | 3, ArenaDef> = {
  1: {
    label: 'Quiet Slope',
    waves: [
      {
        formation: 'arc',
        entries: [
          { wild: 'glinthare', count: 3, gap: 0.55, delay: 0.8 },
          { wild: 'fernhop', count: 2, gap: 0.55, delay: 1.2 },
        ],
      },
      {
        formation: 'behind',
        entries: [
          { wild: 'glinthare', count: 3, gap: 0.55, delay: 0.8 },
          { wild: 'fernhop', count: 3, gap: 0.55, delay: 1.2 },
        ],
      },
      {
        formation: 'centerFar',
        entries: [
          { wild: 'glinthare', count: 3, gap: 0.55, delay: 0.8 },
          { wild: 'fernhop', count: 3, gap: 0.55, delay: 1.2 },
        ],
      },
      {
        formation: 'ring',
        entries: [
          { wild: 'glinthare', count: 3, gap: 0.55, delay: 0.8 },
          { wild: 'fernhop', count: 3, gap: 0.55, delay: 1.2 },
        ],
      },
      {
        formation: 'pincer',
        entries: [
          { wild: 'glinthare', count: 3, gap: 0.55, delay: 0.8 },
          { wild: 'fernhop', count: 3, gap: 0.55, delay: 1.2 },
        ],
      },
      {
        formation: 'behind',
        entries: [
          { wild: 'glinthare', count: 3, gap: 0.55, delay: 0.8 },
          { wild: 'fernhop', count: 3, gap: 0.55, delay: 1.2 },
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
          { wild: 'hushowl', count: 2, gap: 0.55, delay: 0.8 },
          { wild: 'glinthare', count: 3, gap: 0.55, delay: 1.2 },
        ],
      },
      {
        formation: 'pincer',
        entries: [
          { wild: 'hushowl', count: 2, gap: 0.55, delay: 0.8 },
          { wild: 'glinthare', count: 4, gap: 0.55, delay: 1.2 },
        ],
      },
      {
        formation: 'behind',
        entries: [
          { wild: 'hushowl', count: 3, gap: 0.55, delay: 0.8 },
          { wild: 'glinthare', count: 3, gap: 0.55, delay: 1.2 },
        ],
      },
      {
        formation: 'centerFar',
        entries: [
          { wild: 'hushowl', count: 2, gap: 0.55, delay: 0.8 },
          { wild: 'glinthare', count: 4, gap: 0.55, delay: 1.2 },
        ],
      },
      {
        formation: 'ring',
        entries: [
          { wild: 'hushowl', count: 3, gap: 0.55, delay: 0.8 },
          { wild: 'glinthare', count: 3, gap: 0.55, delay: 1.2 },
        ],
      },
      {
        formation: 'random',
        entries: [
          { wild: 'hushowl', count: 3, gap: 0.55, delay: 0.8 },
          { wild: 'glinthare', count: 3, gap: 0.55, delay: 1.2 },
        ],
      },
    ],
  },
  3: {
    label: 'The Mirror Shelf',
    waves: [
      {
        formation: 'behind',
        entries: [
          { wild: 'glinthare', count: 2, gap: 0.55, delay: 0.8 },
          { wild: 'hushowl', count: 1, gap: 0.55, delay: 1.2 },
          { wild: 'mammoss', count: 2, gap: 0.55, delay: 1.6 },
        ],
      },
      {
        formation: 'pincer',
        entries: [
          { wild: 'glinthare', count: 2, gap: 0.55, delay: 0.8 },
          { wild: 'hushowl', count: 1, gap: 0.55, delay: 1.2 },
          { wild: 'mammoss', count: 2, gap: 0.55, delay: 1.6 },
        ],
      },
      {
        formation: 'centerFar',
        entries: [
          { wild: 'glinthare', count: 2, gap: 0.55, delay: 0.8 },
          { wild: 'hushowl', count: 2, gap: 0.55, delay: 1.2 },
          { wild: 'mammoss', count: 1, gap: 0.55, delay: 1.6 },
        ],
      },
      {
        formation: 'elite',
        entries: [
          { wild: 'glinthare', count: 1, gap: 0.55, delay: 0.8, elite: true },
          { wild: 'hushowl', count: 1, gap: 0.55, delay: 1.2, elite: true },
          { wild: 'mammoss', count: 1, gap: 0.55, delay: 1.6, elite: true },
          { wild: 'glinthare', count: 1, gap: 0.55, delay: 2.0 },
          { wild: 'hushowl', count: 1, gap: 0.55, delay: 2.4 },
          { wild: 'mammoss', count: 1, gap: 0.55, delay: 2.8 },
        ],
      },
      {
        formation: 'ring',
        entries: [
          { wild: 'glinthare', count: 2, gap: 0.55, delay: 0.8 },
          { wild: 'hushowl', count: 1, gap: 0.55, delay: 1.2 },
          { wild: 'mammoss', count: 2, gap: 0.55, delay: 1.6 },
        ],
      },
      {
        formation: 'behind',
        entries: [
          { wild: 'glinthare', count: 2, gap: 0.55, delay: 0.8 },
          { wild: 'hushowl', count: 2, gap: 0.55, delay: 1.2 },
          { wild: 'mammoss', count: 1, gap: 0.55, delay: 1.6 },
        ],
      },
      {
        formation: 'elite',
        entries: [
          { wild: 'glinthare', count: 1, gap: 0.55, delay: 0.8, elite: true },
          { wild: 'hushowl', count: 1, gap: 0.55, delay: 1.2, elite: true },
          { wild: 'mammoss', count: 1, gap: 0.55, delay: 1.6, elite: true },
          { wild: 'glinthare', count: 1, gap: 0.55, delay: 2.0 },
          { wild: 'hushowl', count: 1, gap: 0.55, delay: 2.4 },
          { wild: 'mammoss', count: 1, gap: 0.55, delay: 2.8 },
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
  layout: [FROST_ISLETS[0]!, FROST_ISLETS[1]!, FROST_ISLETS[2]!, FROST_ISLETS[3]!, FROST_ISLETS[4]!],
  arenas: FROST_ARENAS,
  tokens: [4, 4, 5],
  wilds: ['glinthare', 'hushowl', 'mammoss'],
  enemyHpMul: 1,
  boss: FROST_QUEEN,
  crystals: { kind: 'pickup', perIslet: TUNING.crystals.perIslet },
  startGateText: 'Slide the snowman into the wall',
  lighting: 'frost',
  startLit: true,
  startPuddles: false,
  boons: ['curlingStone', 'avalanche', 'deepFreeze', 'coldSnap'],
  createRule: createFrostRuleWithHints,
  moods: { explore: 'frost', boss: 'frostBoss' },
  music: 'frost',
  story: {
    opening: [
      "The Titan's warmth goes with you. You will need it.",
      'Nothing moves up here. Only her breath.',
      'She froze the whole mountain to hold it still. Listen. It whispers even now.',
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
    bossObjective: 'Slide her ice into her crown.',
    victoryTitle: 'Frostpeak Wakes!',
    victorySub: 'The Queen opens her eyes',
    defeatTitle: 'The Winter Holds',
    defeatSub: 'The frost keeps its silence...',
  },
  async loadWorld(): Promise<(quality: 'high' | 'low') => WorldView> {
    const mod = await import('../../world/frost/world.ts');
    return (quality) => mod.createFrostWorld(quality);
  },
};

export const FROST: StageDef & { echoSpot: { x: number; z: number } } = {
  ...FROST_DEF,
  echoSpot: { x: FROST_ECHO.x, z: FROST_ECHO.z },
};
