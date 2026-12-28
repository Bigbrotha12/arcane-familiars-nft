import type { WorldView } from '../../core/contracts.ts';
import { DEFAULT_ISLETS } from '../entities.ts';
import { ARENAS, ISLET_NAMES, TUNING } from '../tuning.ts';
import { MEADOW_GUARDIAN } from '../boss.ts';
import type { StageDef } from './types.ts';

export const MEADOW: StageDef = {
  id: 'meadow',
  name: 'Skybound Meadow',
  next: 'caves',
  isletNames: ISLET_NAMES,
  layout: DEFAULT_ISLETS,
  arenas: ARENAS,
  tokens: [TUNING.enemyMaxTokens, TUNING.enemyMaxTokensArena2, TUNING.enemyMaxTokensArena3],
  wilds: ['fernhop', 'zephyrPip', 'honeyguard'],
  enemyHpMul: 1,
  ease: [0.85, 0.75, 0.65],
  boss: MEADOW_GUARDIAN,
  crystals: { kind: 'pickup', perIslet: TUNING.crystals.perIslet },
  lighting: 'day',
  startLit: true,
  startPuddles: true,
  boons: [],
  createRule: null,
  moods: { explore: 'meadow', boss: 'boss' },
  music: 'meadow',
  story: {
    opening: [],
    freed: [
      'Oh. The grass is green again. Was I asleep long?',
      'It climbed up from below, little ones. From the caves under my roots.',
      'The Warden kept lights down there. I watched them go out, one by one. Will you go and see if he is all right?',
    ],
    echo: null,
  },
  text: {
    arenaClear: (isletName) => `${isletName} blooms anew`,
    clearing: 'The meadow blooms...',
    guardianAwaits: 'The Guardian awaits',
    bossObjective: '',
    victoryTitle: 'Meadow Freed!',
    victorySub: 'The Guardian returns to the light',
    defeatTitle: 'The Meadow Sleeps',
    defeatSub: 'The blight takes hold...',
  },
  async loadWorld(): Promise<(quality: 'high' | 'low') => WorldView> {
    const mod = await import('../../world/index.ts');
    return (quality) => mod.createWorld(quality);
  },
};
