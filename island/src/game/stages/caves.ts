import type { WorldView } from '../../core/contracts.ts';
import { CAVES_ECHO, CAVES_ISLETS } from '../../world/caves/layout.ts';
import type { ArenaDef } from '../tuning.ts';
import { CAVE_WARDEN } from '../caves/warden.ts';
import { createCavesRule } from '../caves/rule.ts';
import type { StageDef } from './types.ts';

const CAVE_ARENAS: Record<1 | 2 | 3, ArenaDef> = {
  1: {
    label: 'Glimmer Landing',
    waves: [
      {
        formation: 'arc',
        entries: [
          { wild: 'geodig', count: 3, gap: 0.7, delay: 0.8 },
          { wild: 'fernhop', count: 2, gap: 0.5, delay: 1.4 },
        ],
      },
      {
        formation: 'behind',
        entries: [
          { wild: 'geodig', count: 4, gap: 0.65, delay: 0.8 },
          { wild: 'fernhop', count: 3, gap: 0.45, delay: 1.4 },
        ],
      },
      {
        formation: 'ring',
        entries: [
          { wild: 'geodig', count: 5, gap: 0.6, delay: 0.8 },
          { wild: 'fernhop', count: 4, gap: 0.4, delay: 1.3 },
        ],
      },
      {
        formation: 'random',
        entries: [
          { wild: 'geodig', count: 5, gap: 0.55, delay: 0.8 },
          { wild: 'fernhop', count: 4, gap: 0.4, delay: 1.1 },
        ],
      },
      {
        formation: 'centerFar',
        entries: [
          { wild: 'geodig', count: 4, gap: 0.6, delay: 0.8 },
          { wild: 'fernhop', count: 4, gap: 0.4, delay: 1.3 },
        ],
      },
    ],
  },
  2: {
    label: 'Echo Terrace',
    waves: [
      {
        formation: 'arc',
        entries: [
          { wild: 'pingwing', count: 3, gap: 0.6, delay: 0.8 },
          { wild: 'geodig', count: 2, gap: 0.6, delay: 1.4 },
        ],
      },
      {
        formation: 'pincer',
        entries: [
          { wild: 'pingwing', count: 3, gap: 0.55, delay: 0.8 },
          { wild: 'geodig', count: 3, gap: 0.6, delay: 1.3 },
        ],
      },
      {
        formation: 'behind',
        entries: [
          { wild: 'geodig', count: 3, gap: 0.6, delay: 0.8 },
          { wild: 'pingwing', count: 4, gap: 0.5, delay: 1.4 },
        ],
      },
      {
        formation: 'ring',
        entries: [
          { wild: 'pingwing', count: 4, gap: 0.5, delay: 0.8 },
          { wild: 'geodig', count: 4, gap: 0.55, delay: 1.2 },
        ],
      },
      {
        formation: 'random',
        entries: [
          { wild: 'pingwing', count: 5, gap: 0.45, delay: 0.8 },
          { wild: 'geodig', count: 4, gap: 0.55, delay: 1.2 },
        ],
      },
    ],
  },
  3: {
    label: 'The Unlit Hall',
    waves: [
      {
        formation: 'random',
        entries: [
          { wild: 'pingwing', count: 3, gap: 0.5, delay: 0.8 },
          { wild: 'geodig', count: 3, gap: 0.55, delay: 1.1 },
          { wild: 'driftshell', count: 1, gap: 0.6, delay: 1.5 },
        ],
      },
      {
        formation: 'pincer',
        entries: [
          { wild: 'driftshell', count: 2, gap: 0.65, delay: 0.8 },
          { wild: 'geodig', count: 3, gap: 0.55, delay: 1.3 },
        ],
      },
      {
        formation: 'ring',
        entries: [
          { wild: 'pingwing', count: 4, gap: 0.45, delay: 0.8 },
          { wild: 'geodig', count: 3, gap: 0.55, delay: 1.15 },
          { wild: 'driftshell', count: 2, gap: 0.6, delay: 1.5 },
        ],
      },
      {
        formation: 'elite',
        entries: [
          { wild: 'driftshell', count: 1, gap: 0.6, delay: 0.8, elite: true },
          { wild: 'geodig', count: 1, gap: 0.6, delay: 1.2, elite: true },
          { wild: 'pingwing', count: 1, gap: 0.6, delay: 1.6, elite: true },
          { wild: 'pingwing', count: 2, gap: 0.5, delay: 2.1 },
          { wild: 'geodig', count: 2, gap: 0.55, delay: 2.5 },
        ],
      },
      {
        formation: 'random',
        entries: [
          { wild: 'driftshell', count: 3, gap: 0.6, delay: 0.8 },
          { wild: 'geodig', count: 4, gap: 0.55, delay: 1.1 },
          { wild: 'pingwing', count: 3, gap: 0.5, delay: 1.4 },
        ],
      },
      {
        formation: 'ring',
        entries: [
          { wild: 'driftshell', count: 2, gap: 0.6, delay: 0.8 },
          { wild: 'geodig', count: 4, gap: 0.5, delay: 1.15 },
          { wild: 'pingwing', count: 4, gap: 0.45, delay: 1.4 },
        ],
      },
    ],
  },
};

function createCaveRuleWithHints() {
  const rule = createCavesRule();
  return Object.assign(rule, {
    hintSteps: () => [
      { text: 'Touch a grey crystal to wake it', done: rule.hints.touched },
      { text: 'Reactions near a lit crystal echo', done: rule.hints.echoed },
      { text: 'Light all four at once', done: rule.hints.resonated },
    ],
  });
}

const CAVES_DEF: StageDef = {
  id: 'caves',
  name: 'Crystal Caves',
  next: null,
  isletNames: ['The Last Stair', 'Glimmer Landing', 'Echo Terrace', 'The Unlit Hall', "The Warden's Seat"],
  layout: CAVES_ISLETS as unknown as StageDef['layout'],
  arenas: CAVE_ARENAS,
  tokens: [3, 3, 4],
  wilds: ['driftshell', 'geodig', 'pingwing'],
  enemyHpMul: 1.1,
  boss: CAVE_WARDEN,
  crystals: { kind: 'resonance', perIslet: [1, 4, 4, 4, 4] },
  startGateText: 'Wake the crystal',
  lighting: 'cave',
  startLit: false,
  startPuddles: false,
  boons: ['longEcho', 'echoChamber', 'caveIn', 'lanternHeart'],
  createRule: () => createCaveRuleWithHints(),
  moods: { explore: 'caves', boss: 'cavesBoss' },
  music: 'caves',
  story: {
    opening: [
      'The stair ends. The daylight stays behind.',
      'These caves used to glow like a night sky. Someone turned the stars off.',
      'Wake a crystal, and see who is hiding.',
    ],
    freed: [
      'Who turned my lights on? ...Oh. I had forgotten how pretty they are.',
      'I put them out myself. Something down here hunts by light. I thought, if it was dark enough, it would walk past us.',
      'It did walk past. It went looking for something brighter: the fire in Ember Hollow. Go quickly. And take a little light with you.',
    ],
    echo: 'Lights out. Stay close. Hum, so the small ones can find you.',
  },
  text: {
    arenaClear: (isletName) => `${isletName} lights up`,
    clearing: 'The crystals wake...',
    guardianAwaits: 'The Warden awaits',
    bossObjective: 'Reactions crack his plates. A lit crystal stops his roll.',
    victoryTitle: 'Caves Rekindled!',
    victorySub: 'The Warden returns to the light',
    defeatTitle: 'The Dark Wins, For Now',
    defeatSub: 'The blight spreads in silence...',
  },
  async loadWorld(): Promise<(quality: 'high' | 'low') => WorldView> {
    const mod = await import('../../world/caves/world.ts');
    return (quality) => mod.createCavesWorld(quality);
  },
};

export const CAVES: StageDef & { echoSpot: { x: number; z: number } } = {
  ...CAVES_DEF,
  echoSpot: { x: CAVES_ECHO.x, z: CAVES_ECHO.z },
};
