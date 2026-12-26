import type { Boon, Element, HeroId, PlayableId, Rarity, StageId, WildId } from '../core/contracts.ts';
import type { StageDef } from './stages/types.ts';

export const FIXED_DT = 1 / 60;
export const TITLE_ORBIT_SPEED = 0.11;

export const ISLET_NAMES = [
  'Meadow Gate',
  'Fernhop Hollow',
  'Puddle Terrace',
  'Vine Causeway',
  "Guardian's Crown",
] as const;

export const HERO_ORDER: readonly HeroId[] = ['cinderKit', 'cometPup', 'rippleDrake'];
export const WILD_PLAYABLE_ORDER: readonly WildId[] = [
  'fernhop',
  'zephyrPip',
  'honeyguard',
  'driftshell',
  'geodig',
  'pingwing',
  'foxfire',
  'basaltusk',
  'kettletoad',
  'glinthare',
  'hushowl',
  'mammoss',
  'duskpaw',
  'lunadust',
  'briarfang',
  'quillcoil',
  'glyphstone',
  'foldwing',
];
export const PLAYABLE_ORDER: readonly PlayableId[] = [...HERO_ORDER, ...WILD_PLAYABLE_ORDER];
export const ALL_TEAMS: readonly (readonly PlayableId[])[] = [
  ['cinderKit', 'cometPup', 'rippleDrake'],
  ['cinderKit', 'cometPup', 'fernhop'],
  ['cinderKit', 'cometPup', 'zephyrPip'],
  ['cinderKit', 'cometPup', 'honeyguard'],
  ['cinderKit', 'rippleDrake', 'fernhop'],
  ['cinderKit', 'rippleDrake', 'zephyrPip'],
  ['cinderKit', 'rippleDrake', 'honeyguard'],
  ['cinderKit', 'fernhop', 'zephyrPip'],
  ['cinderKit', 'fernhop', 'honeyguard'],
  ['cinderKit', 'zephyrPip', 'honeyguard'],
  ['cometPup', 'rippleDrake', 'fernhop'],
  ['cometPup', 'rippleDrake', 'zephyrPip'],
  ['cometPup', 'rippleDrake', 'honeyguard'],
  ['cometPup', 'fernhop', 'zephyrPip'],
  ['cometPup', 'fernhop', 'honeyguard'],
  ['cometPup', 'zephyrPip', 'honeyguard'],
  ['rippleDrake', 'fernhop', 'zephyrPip'],
  ['rippleDrake', 'fernhop', 'honeyguard'],
  ['rippleDrake', 'zephyrPip', 'honeyguard'],
  ['fernhop', 'zephyrPip', 'honeyguard'],
];

export type AbilityId =
  | 'cinderDash'
  | 'blazeRing'
  | 'cometDive'
  | 'starGuard'
  | 'tideRush'
  | 'healingSpring'
  | 'cloverLeap'
  | 'thornGarden'
  | 'featherBlink'
  | 'whirlwind'
  | 'honeyCharge'
  | 'royalGuard'
  | 'shellSpin'
  | 'tidalShell'
  | 'burrow'
  | 'geode'
  | 'swoop'
  | 'sonar'
  | 'foxfireTrio'
  | 'cinderCloak'
  | 'tuskRush'
  | 'basaltHide'
  | 'bigHop'
  | 'boilOver'
  | 'snowDouble'
  | 'glitterRun'
  | 'silentDive'
  | 'blizzardWings'
  | 'snowball'
  | 'woollyHuddle'
  | 'duskPounce'
  | 'nineLives'
  | 'moonbeam'
  | 'dreamDust'
  | 'brambleRun'
  | 'packHowl'
  | 'flourish'
  | 'rewrite'
  | 'wardStone'
  | 'tabletToss'
  | 'thousandCranes'
  | 'foldAway';

export const HERO_NAMES: Record<HeroId, string> = {
  cinderKit: 'Cinder Kit',
  cometPup: 'Comet Pup',
  rippleDrake: 'Ripple Drake',
};

export const WILD_NAMES: Record<WildId, string> = {
  fernhop: 'Fernhop',
  zephyrPip: 'Zephyr Pip',
  honeyguard: 'Honeyguard',
  driftshell: 'Driftshell',
  geodig: 'Geodig',
  pingwing: 'Pingwing',
  foxfire: 'Foxfire',
  basaltusk: 'Basaltusk',
  kettletoad: 'Kettletoad',
  glinthare: 'Glinthare',
  hushowl: 'Hushowl',
  mammoss: 'Mammoss',
  duskpaw: 'Duskpaw',
  lunadust: 'Lunadust',
  briarfang: 'Briarfang',
  quillcoil: 'Quillcoil',
  glyphstone: 'Glyphstone',
  foldwing: 'Foldwing',
};

export interface ComboStep {
  windup: number;
  active: number;
  /** Pause before the next step once this one has landed. A miss waits out the recovery. */
  chain?: number;
  recovery: number;
  damage: number;
  range: number;
  arc: number;
  lunge: number;
  /** Multiplies the damage of the bolt this step fires. */
  boltMul?: number;
  /** Darts in this step's fan, when not the usual count. */
  darts?: number;
  /** The lunge is run over the windup instead of being there at once. */
  dash?: boolean;
}

export interface DartFan {
  count: number;
  spread: number;
  damage: number;
  speed: number;
  range: number;
  radius: number;
  homing: number;
}

/** What a familiar does when a held attack is let go once it glows. */
export interface ChargedAttack {
  name: string;
  desc: string;
  /** Seconds to hold until it is ready. */
  time: number;
  /** Hits it takes during one charge without losing it. The heavier the familiar, the more. */
  grit: number;
  damage: number;
  /** How far away it picks a target, and how far it gets. */
  reach: number;
  /** Of the circle it lands on, the lane it draws or the fan it sweeps. */
  size: number;
  knockback: number;
}

export interface HeroDef {
  id: PlayableId;
  name: string;
  element: Element;
  hp: number;
  /** Percent taken off all damage it suffers. */
  defense: number;
  /** Strength of the combos it sets off, in percent. */
  arcane: number;
  speed: number;
  radius: number;
  height: number;
  melee: boolean;
  combo: ComboStep[];
  shard?: { damage: number; range: number; speed: number; radius: number };
  bolt?: {
    damage: number;
    speed: number;
    range: number;
    homing: number;
    radius: number;
    /** Turns round at the end of its range, comes back to the hero and may hit everything once more. */
    returns?: boolean;
  };
  darts?: DartFan;
  charged: ChargedAttack;
  q: string;
  e: string;
  qId: AbilityId;
  eId: AbilityId;
  role: string;
  attack: string;
  preferredRange: number;
  viewScale: number;
}

export const HEROES: Record<PlayableId, HeroDef> = {
  cinderKit: {
    id: 'cinderKit',
    name: 'Cinder Kit',
    element: 'fire',
    hp: 110,
    defense: 3,
    arcane: 98,
    speed: 7.6,
    radius: 0.45,
    height: 1.5,
    melee: true,
    combo: [
      { windup: 0.08, active: 0.08, chain: 0.08, recovery: 0.42, damage: 13, range: 2.3, arc: 1.05, lunge: 1.7 },
      { windup: 0.08, active: 0.08, chain: 0.08, recovery: 0.42, damage: 15, range: 2.3, arc: 1.1, lunge: 1 },
      { windup: 0.16, active: 0.12, recovery: 0.66, damage: 30, range: 2.6, arc: 1.2, lunge: 3.2, dash: true },
    ],
    charged: {
      name: 'Ember Pounce',
      desc: 'Leaps at a foe and lands in a burst of flame. The ground keeps burning.',
      time: 0.7,
      grit: 1,
      damage: 48,
      reach: 5,
      size: 2.4,
      knockback: 1.5,
    },
    q: 'Cinder Dash',
    e: 'Blaze Ring',
    qId: 'cinderDash',
    eId: 'blazeRing',
    role: 'Melee brawler',
    attack: 'Two quick claws, then a dashing headbutt.',
    preferredRange: 1.9,
    viewScale: 1.35,
  },
  cometPup: {
    id: 'cometPup',
    name: 'Comet Pup',
    element: 'light',
    hp: 109,
    defense: 3,
    arcane: 99,
    speed: 7.0,
    radius: 0.45,
    height: 1.55,
    melee: true,
    combo: [
      { windup: 0.08, active: 0.08, chain: 0.08, recovery: 0.4, damage: 8, range: 2.15, arc: 1, lunge: 1.7 },
      { windup: 0.08, active: 0.08, chain: 0.08, recovery: 0.4, damage: 10, range: 2.15, arc: 1.05, lunge: 0.9 },
      { windup: 0.16, active: 0.12, recovery: 0.62, damage: 22, range: 2.4, arc: 1.15, lunge: 2.8, dash: true },
    ],
    shard: { damage: 3, range: 5.0, speed: 21, radius: 0.28 },
    charged: {
      name: 'Starlight Lance',
      desc: 'A long beam of light through everything in its way. It electrifies wet ground.',
      time: 0.7,
      grit: 1,
      damage: 44,
      reach: 8.5,
      size: 0.75,
      knockback: 1.3,
    },
    q: 'Comet Dive',
    e: 'Star Guard',
    qId: 'cometDive',
    eId: 'starGuard',
    role: 'Mobile striker',
    attack: 'Two swipes and a diving tackle. Each throws a short light shard.',
    preferredRange: 1.9,
    viewScale: 1.35,
  },
  rippleDrake: {
    id: 'rippleDrake',
    name: 'Ripple Drake',
    element: 'water',
    hp: 108,
    defense: 2,
    arcane: 101,
    speed: 6.8,
    radius: 0.45,
    height: 1.5,
    melee: false,
    combo: [
      { windup: 0.12, active: 0.06, chain: 0.1, recovery: 0.46, damage: 0, range: 0, arc: 0, lunge: 0 },
      { windup: 0.12, active: 0.06, chain: 0.1, recovery: 0.46, damage: 0, range: 0, arc: 0, lunge: 0, boltMul: 1.2 },
      { windup: 0.18, active: 0.06, recovery: 0.72, damage: 0, range: 0, arc: 0, lunge: 0, boltMul: 2 },
    ],
    bolt: { damage: 11, speed: 19, range: 11.5, homing: 2.4, radius: 0.32 },
    charged: {
      name: 'Breakwater',
      desc: 'A wide wave right in front that throws foes back and soaks the ground.',
      time: 0.7,
      grit: 1,
      damage: 38,
      reach: 4.6,
      size: 0.95,
      knockback: 3,
    },
    q: 'Tide Rush',
    e: 'Healing Spring',
    qId: 'tideRush',
    eId: 'healingSpring',
    role: 'Ranged support',
    attack: 'Two water bolts, then a heavy one. All of them bend towards foes.',
    preferredRange: 6.4,
    viewScale: 1.35,
  },
  fernhop: {
    id: 'fernhop',
    name: 'Fernhop',
    element: 'earth',
    hp: 89,
    defense: 2,
    arcane: 95,
    speed: 7.6,
    radius: 0.42,
    height: 1.25,
    melee: true,
    combo: [
      { windup: 0.06, active: 0.07, chain: 0.05, recovery: 0.3, damage: 5, range: 1.9, arc: 0.95, lunge: 1.7 },
      { windup: 0.06, active: 0.07, chain: 0.05, recovery: 0.3, damage: 6, range: 1.9, arc: 1, lunge: 0.8 },
      { windup: 0.14, active: 0.12, recovery: 0.5, damage: 13, range: 2.4, arc: 1.15, lunge: 2.6, dash: true },
    ],
    charged: {
      name: 'Sky Hop',
      desc: 'A jump high out of reach, down onto a foe. Small ones are held by roots.',
      time: 0.7,
      grit: 1,
      damage: 40,
      reach: 5.5,
      size: 2.2,
      knockback: 0.4,
    },
    q: 'Clover Leap',
    e: 'Thorn Garden',
    qId: 'cloverLeap',
    eId: 'thornGarden',
    role: 'Fast pouncer',
    attack: 'Two quick kicks, then a hopping slam.',
    preferredRange: 1.9,
    viewScale: 1.25,
  },
  zephyrPip: {
    id: 'zephyrPip',
    name: 'Zephyr Pip',
    element: 'wind',
    hp: 97,
    defense: 1,
    arcane: 102,
    speed: 7.8,
    radius: 0.36,
    height: 1.0,
    melee: false,
    combo: [
      { windup: 0.07, active: 0.06, chain: 0.07, recovery: 0.3, damage: 0, range: 0, arc: 0, lunge: 0 },
      { windup: 0.07, active: 0.06, chain: 0.07, recovery: 0.3, damage: 0, range: 0, arc: 0, lunge: 0, boltMul: 1.15 },
      { windup: 0.13, active: 0.06, recovery: 0.52, damage: 0, range: 0, arc: 0, lunge: 0, boltMul: 1.15, darts: 5 },
    ],
    darts: { count: 3, spread: 0.2, damage: 6, speed: 18, range: 6.5, radius: 0.23, homing: 2.2 },
    charged: {
      name: 'Flock',
      desc: 'Eight feathers fan out wide, then all turn on the foes ahead.',
      time: 0.7,
      grit: 1,
      damage: 72,
      reach: 7,
      size: 1.5,
      knockback: 0.35,
    },
    q: 'Feather Blink',
    e: 'Whirlwind',
    qId: 'featherBlink',
    eId: 'whirlwind',
    role: 'Ranged skirmisher',
    attack: 'Two fans of three wind darts, then a wide fan of five.',
    preferredRange: 4.3,
    viewScale: 1.25,
  },
  honeyguard: {
    id: 'honeyguard',
    name: 'Honeyguard',
    element: 'earth',
    hp: 116,
    defense: 8,
    arcane: 97,
    speed: 6.0,
    radius: 0.62,
    height: 2.1,
    melee: true,
    combo: [
      { windup: 0.15, active: 0.12, chain: 0.12, recovery: 0.52, damage: 11, range: 2.8, arc: 1.45, lunge: 0.9 },
      { windup: 0.16, active: 0.12, chain: 0.12, recovery: 0.52, damage: 14, range: 2.8, arc: 1.5, lunge: 0.9 },
      { windup: 0.24, active: 0.14, recovery: 0.74, damage: 25, range: 3.2, arc: 1.75, lunge: 1.8, dash: true },
    ],
    charged: {
      name: 'Honey Slam',
      desc: 'Both paws come down on the foes in front, and sticky honey slows them.',
      time: 0.8,
      grit: 2,
      damage: 36,
      reach: 4.4,
      size: 2.6,
      knockback: 1.2,
    },
    q: 'Honey Charge',
    e: 'Royal Guard',
    qId: 'honeyCharge',
    eId: 'royalGuard',
    role: 'Slow tank',
    attack: 'Two heavy paw swings, then a slam with everything behind it.',
    preferredRange: 2.4,
    viewScale: 0.875,
  },
  driftshell: {
    id: 'driftshell',
    name: 'Driftshell',
    element: 'water',
    hp: 114,
    defense: 8,
    arcane: 98,
    speed: 6.2,
    radius: 0.6,
    height: 1.4,
    melee: true,
    combo: [
      { windup: 0.15, active: 0.12, chain: 0.12, recovery: 0.52, damage: 10, range: 2.8, arc: 1.45, lunge: 0.9 },
      { windup: 0.16, active: 0.12, chain: 0.12, recovery: 0.52, damage: 13, range: 2.8, arc: 1.5, lunge: 0.9 },
      { windup: 0.24, active: 0.14, recovery: 0.74, damage: 23, range: 3.2, arc: 1.75, lunge: 1.8, dash: true },
    ],
    charged: {
      name: 'Undertow',
      desc: 'A whirl of water that drags foes in close and soaks the ground.',
      time: 0.8,
      grit: 2,
      damage: 33,
      reach: 4.8,
      size: 4.8,
      knockback: 0,
    },
    q: 'Shell Spin',
    e: 'Tidal Shell',
    qId: 'shellSpin',
    eId: 'tidalShell',
    role: 'Rolling tank',
    attack: 'Two heavy shell knocks, then a wide shell slam.',
    preferredRange: 2.4,
    viewScale: 1.1,
  },
  geodig: {
    id: 'geodig',
    name: 'Geodig',
    element: 'light',
    hp: 104,
    defense: 4,
    arcane: 100,
    speed: 6.8,
    radius: 0.5,
    height: 1.35,
    melee: true,
    combo: [
      { windup: 0.08, active: 0.08, chain: 0.08, recovery: 0.4, damage: 8, range: 2.15, arc: 1, lunge: 1.7 },
      { windup: 0.08, active: 0.08, chain: 0.08, recovery: 0.4, damage: 10, range: 2.15, arc: 1.05, lunge: 0.9 },
      { windup: 0.16, active: 0.12, recovery: 0.62, damage: 20, range: 2.4, arc: 1.15, lunge: 2.6, dash: true },
    ],
    charged: {
      name: 'Crystal Row',
      desc: 'Crystals burst out of the ground in a row, one after the other. They electrify wet ground.',
      time: 0.7,
      grit: 1,
      damage: 34,
      reach: 7.5,
      size: 1,
      knockback: 0.8,
    },
    q: 'Burrow',
    e: 'Geode',
    qId: 'burrow',
    eId: 'geode',
    role: 'Ambusher',
    attack: 'Two claw swipes, then a digging lunge.',
    preferredRange: 1.9,
    viewScale: 1.15,
  },
  pingwing: {
    id: 'pingwing',
    name: 'Pingwing',
    element: 'wind',
    hp: 91,
    defense: 1,
    arcane: 102,
    speed: 7.8,
    radius: 0.38,
    height: 1.05,
    melee: false,
    combo: [
      { windup: 0.07, active: 0.06, chain: 0.07, recovery: 0.3, damage: 0, range: 0, arc: 0, lunge: 0 },
      { windup: 0.07, active: 0.06, chain: 0.07, recovery: 0.3, damage: 0, range: 0, arc: 0, lunge: 0, boltMul: 1.15 },
      { windup: 0.13, active: 0.06, recovery: 0.52, damage: 0, range: 0, arc: 0, lunge: 0, boltMul: 1.25, darts: 4 },
    ],
    darts: { count: 2, spread: 0.2, damage: 7, speed: 18, range: 6.5, radius: 0.23, homing: 2.2 },
    charged: {
      name: 'Echo Cry',
      desc: 'A cry ahead of you that comes back as an echo: it strikes twice and slows.',
      time: 0.7,
      grit: 1,
      damage: 56,
      reach: 5.6,
      size: 0.6,
      knockback: 0.5,
    },
    q: 'Swoop',
    e: 'Sonar',
    qId: 'swoop',
    eId: 'sonar',
    role: 'Swift scout',
    attack: 'Two pairs of wind darts, then a fan of four.',
    preferredRange: 4.3,
    viewScale: 1.2,
  },
  foxfire: {
    id: 'foxfire',
    name: 'Foxfire',
    element: 'fire',
    hp: 94,
    defense: 2,
    arcane: 112,
    speed: 7.4,
    radius: 0.42,
    height: 1.3,
    melee: false,
    combo: [
      { windup: 0.12, active: 0.06, chain: 0.1, recovery: 0.46, damage: 0, range: 0, arc: 0, lunge: 0 },
      { windup: 0.12, active: 0.06, chain: 0.1, recovery: 0.46, damage: 0, range: 0, arc: 0, lunge: 0, boltMul: 1.2 },
      { windup: 0.18, active: 0.06, recovery: 0.72, damage: 0, range: 0, arc: 0, lunge: 0, boltMul: 1.8 },
    ],
    bolt: { damage: 12, speed: 19, range: 11.5, homing: 2.4, radius: 0.32 },
    charged: {
      name: 'Wandering Flame',
      desc: 'A great wisp that singes everyone on its way and bursts at its goal.',
      time: 0.7,
      grit: 1,
      damage: 26,
      reach: 8.5,
      size: 2.1,
      knockback: 1,
    },
    q: 'Foxfire Trio',
    e: 'Cinder Cloak',
    qId: 'foxfireTrio',
    eId: 'cinderCloak',
    role: 'Sly mage',
    attack: 'Two fire bolts, then a big one that burns hotter.',
    preferredRange: 6.4,
    viewScale: 1.35,
  },
  basaltusk: {
    id: 'basaltusk',
    name: 'Basaltusk',
    element: 'earth',
    hp: 120,
    defense: 8,
    arcane: 90,
    speed: 6.2,
    radius: 0.6,
    height: 1.4,
    melee: true,
    combo: [
      { windup: 0.15, active: 0.12, chain: 0.12, recovery: 0.52, damage: 10, range: 2.8, arc: 1.45, lunge: 0.9 },
      { windup: 0.16, active: 0.12, chain: 0.12, recovery: 0.52, damage: 12, range: 2.8, arc: 1.5, lunge: 0.9 },
      { windup: 0.24, active: 0.14, recovery: 0.74, damage: 22, range: 3, arc: 1.6, lunge: 1.4, dash: true },
    ],
    charged: {
      name: 'Boulder Toss',
      desc: 'Tears a boulder out of the ground and throws it. It leaves foes dazed.',
      time: 0.8,
      grit: 2,
      damage: 32,
      reach: 7,
      size: 2.2,
      knockback: 1.4,
    },
    q: 'Tusk Rush',
    e: 'Basalt Hide',
    qId: 'tuskRush',
    eId: 'basaltHide',
    role: 'Armoured charger',
    attack: 'Two heavy bites, then a tusk ram.',
    preferredRange: 2.4,
    viewScale: 1.1,
  },
  kettletoad: {
    id: 'kettletoad',
    name: 'Kettletoad',
    element: 'water',
    hp: 114,
    defense: 5,
    arcane: 108,
    speed: 6.5,
    radius: 0.55,
    height: 1.2,
    melee: true,
    combo: [
      { windup: 0.08, active: 0.09, chain: 0.08, recovery: 0.4, damage: 7, range: 3.1, arc: 0.8, lunge: 0.5 },
      { windup: 0.08, active: 0.09, chain: 0.08, recovery: 0.4, damage: 9, range: 3.1, arc: 0.8, lunge: 0.5 },
      { windup: 0.16, active: 0.12, recovery: 0.62, damage: 17, range: 3.4, arc: 0.9, lunge: 1.2, dash: true },
    ],
    charged: {
      name: 'Full Steam',
      desc: 'A blast of hot steam ahead of you. For a while foes in it often miss.',
      time: 0.7,
      grit: 1,
      damage: 30,
      reach: 5,
      size: 0.55,
      knockback: 1,
    },
    q: 'Big Hop',
    e: 'Boil Over',
    qId: 'bigHop',
    eId: 'boilOver',
    role: 'Steamy support',
    attack: 'Two quick tongue lashes, then a long one that pulls in a light foe.',
    preferredRange: 2.4,
    viewScale: 1.15,
  },
  glinthare: {
    id: 'glinthare',
    name: 'Glinthare',
    element: 'light',
    hp: 90,
    defense: 2,
    arcane: 100,
    speed: 7.9,
    radius: 0.4,
    height: 1.3,
    melee: true,
    combo: [
      { windup: 0.06, active: 0.07, chain: 0.05, recovery: 0.3, damage: 6, range: 1.9, arc: 0.95, lunge: 1.7 },
      { windup: 0.06, active: 0.07, chain: 0.05, recovery: 0.3, damage: 7, range: 1.9, arc: 1, lunge: 0.8 },
      { windup: 0.14, active: 0.12, recovery: 0.5, damage: 16, range: 2.4, arc: 1.15, lunge: 2.6, dash: true },
    ],
    charged: {
      name: 'Glint Dash',
      desc: 'Shoots straight through every foe in its way and out the other side.',
      time: 0.7,
      grit: 1,
      damage: 31,
      reach: 6.5,
      size: 0.9,
      knockback: 0.4,
    },
    q: 'Snow Double',
    e: 'Glitter Run',
    qId: 'snowDouble',
    eId: 'glitterRun',
    role: 'Quick trickster',
    attack: 'Two fast kicks, then a flying double kick.',
    preferredRange: 1.9,
    viewScale: 1.25,
  },
  hushowl: {
    id: 'hushowl',
    name: 'Hushowl',
    element: 'wind',
    hp: 96,
    defense: 2,
    arcane: 104,
    speed: 7.1,
    radius: 0.45,
    height: 1.35,
    melee: false,
    combo: [
      { windup: 0.09, active: 0.06, chain: 0.08, recovery: 0.36, damage: 0, range: 0, arc: 0, lunge: 0 },
      { windup: 0.09, active: 0.06, chain: 0.08, recovery: 0.36, damage: 0, range: 0, arc: 0, lunge: 0, boltMul: 1.1 },
      { windup: 0.15, active: 0.06, recovery: 0.58, damage: 0, range: 0, arc: 0, lunge: 0, boltMul: 1.1, darts: 5 },
    ],
    darts: { count: 3, spread: 0.22, damage: 3.6, speed: 18, range: 7.5, radius: 0.24, homing: 2.2 },
    charged: {
      name: 'Great Feathers',
      desc: 'Three great feathers fly out and pass through everyone they meet.',
      time: 0.7,
      grit: 1,
      damage: 38,
      reach: 9.5,
      size: 0.55,
      knockback: 0.8,
    },
    q: 'Silent Dive',
    e: 'Blizzard Wings',
    qId: 'silentDive',
    eId: 'blizzardWings',
    role: 'Silent hunter',
    attack: 'Two fans of three wind feathers, then a wide fan of five.',
    preferredRange: 5.6,
    viewScale: 1.2,
  },
  mammoss: {
    id: 'mammoss',
    name: 'Mammoss',
    element: 'earth',
    hp: 125,
    defense: 9,
    arcane: 96,
    speed: 5.9,
    radius: 0.65,
    height: 1.45,
    melee: true,
    combo: [
      { windup: 0.17, active: 0.13, chain: 0.13, recovery: 0.56, damage: 10, range: 2.9, arc: 1.5, lunge: 0.9 },
      { windup: 0.18, active: 0.13, chain: 0.13, recovery: 0.56, damage: 13, range: 2.9, arc: 1.55, lunge: 0.9 },
      { windup: 0.26, active: 0.15, recovery: 0.78, damage: 23, range: 3.3, arc: 1.8, lunge: 1.6, dash: true },
    ],
    charged: {
      name: 'Mountain Stomp',
      desc: 'One mighty stomp. The shock runs out in a wide ring and throws foes back.',
      time: 1.15,
      grit: 3,
      damage: 52,
      reach: 5.6,
      size: 5.6,
      knockback: 2.6,
    },
    q: 'Snowball',
    e: 'Woolly Huddle',
    qId: 'snowball',
    eId: 'woollyHuddle',
    role: 'Gentle bulwark',
    attack: 'Two slow trunk swings, then a stomp that shakes the ground.',
    preferredRange: 2.4,
    viewScale: 0.95,
  },
  duskpaw: {
    id: 'duskpaw',
    name: 'Duskpaw',
    element: 'fire',
    hp: 95,
    defense: 1,
    arcane: 94,
    speed: 7.8,
    radius: 0.42,
    height: 1.3,
    melee: true,
    combo: [
      { windup: 0.06, active: 0.07, chain: 0.05, recovery: 0.3, damage: 9, range: 1.9, arc: 0.95, lunge: 1.7 },
      { windup: 0.06, active: 0.07, chain: 0.05, recovery: 0.3, damage: 10, range: 1.9, arc: 1, lunge: 0.8 },
      { windup: 0.14, active: 0.12, recovery: 0.5, damage: 17, range: 2.4, arc: 1.15, lunge: 2.6, dash: true },
    ],
    charged: {
      name: 'Shade Step',
      desc: "Slips through the shadows to a foe's back and rakes it from behind.",
      time: 0.7,
      grit: 1,
      damage: 36,
      reach: 6,
      size: 1.3,
      knockback: 0.5,
    },
    q: 'Dusk Pounce',
    e: 'Nine Lives',
    qId: 'duskPounce',
    eId: 'nineLives',
    role: 'Sly shadow',
    attack: 'Two very fast claws, then a pouncing rake.',
    preferredRange: 1.9,
    viewScale: 1.25,
  },
  lunadust: {
    id: 'lunadust',
    name: 'Lunadust',
    element: 'light',
    hp: 93,
    defense: 1,
    arcane: 114,
    speed: 6.9,
    radius: 0.42,
    height: 1.35,
    melee: false,
    combo: [
      { windup: 0.09, active: 0.06, chain: 0.08, recovery: 0.34, damage: 0, range: 0, arc: 0, lunge: 0 },
      { windup: 0.09, active: 0.06, chain: 0.08, recovery: 0.34, damage: 0, range: 0, arc: 0, lunge: 0, boltMul: 1.15 },
      { windup: 0.15, active: 0.06, recovery: 0.56, damage: 0, range: 0, arc: 0, lunge: 0, boltMul: 1.2, darts: 3 },
    ],
    darts: { count: 2, spread: 0.24, damage: 7, speed: 15, range: 8.5, radius: 0.25, homing: 3.6 },
    charged: {
      name: 'Moonfall',
      desc: 'A little moon drops on a foe. Everyone under it is slowed.',
      time: 0.7,
      grit: 1,
      damage: 44,
      reach: 8.5,
      size: 2.6,
      knockback: 0.8,
    },
    q: 'Moonbeam',
    e: 'Dream Dust',
    qId: 'moonbeam',
    eId: 'dreamDust',
    role: 'Dream weaver',
    attack: 'Two pairs of seeking moon motes, then three at once.',
    preferredRange: 6,
    viewScale: 1.2,
  },
  briarfang: {
    id: 'briarfang',
    name: 'Briarfang',
    element: 'earth',
    hp: 121,
    defense: 4,
    arcane: 90,
    speed: 7.0,
    radius: 0.55,
    height: 1.5,
    melee: true,
    combo: [
      { windup: 0.1, active: 0.09, chain: 0.09, recovery: 0.44, damage: 14, range: 2.4, arc: 1.05, lunge: 1.6 },
      { windup: 0.1, active: 0.09, chain: 0.09, recovery: 0.44, damage: 15, range: 2.4, arc: 1.1, lunge: 0.9 },
      { windup: 0.18, active: 0.12, recovery: 0.66, damage: 23, range: 2.7, arc: 1.2, lunge: 2.4, dash: true },
    ],
    charged: {
      name: 'Bramble Rows',
      desc: 'Bites into the ground, and thorns shoot up in three rows that slow foes.',
      time: 0.8,
      grit: 2,
      damage: 46,
      reach: 6,
      size: 1.1,
      knockback: 0.8,
    },
    q: 'Bramble Run',
    e: 'Pack Howl',
    qId: 'brambleRun',
    eId: 'packHowl',
    role: 'Pack leader',
    attack: 'Two strong bites, then a leaping one that shakes.',
    preferredRange: 2.1,
    viewScale: 1.1,
  },
  quillcoil: {
    id: 'quillcoil',
    name: 'Quillcoil',
    element: 'water',
    hp: 113,
    defense: 3,
    arcane: 110,
    speed: 6.9,
    radius: 0.5,
    height: 1.35,
    melee: true,
    combo: [
      { windup: 0.13, active: 0.11, chain: 0.11, recovery: 0.48, damage: 16, range: 2.6, arc: 1.7, lunge: 1.2 },
      { windup: 0.21, active: 0.13, recovery: 0.68, damage: 23, range: 2.6, arc: 1.7, lunge: 1.6, dash: true },
    ],
    charged: {
      name: 'Grand Loop',
      desc: 'Two full turns with a tail full of ink. It strikes all around and slows.',
      time: 0.7,
      grit: 1,
      damage: 34,
      reach: 3.4,
      size: 3.4,
      knockback: 0.7,
    },
    q: 'Flourish',
    e: 'Rewrite',
    qId: 'flourish',
    eId: 'rewrite',
    role: 'Clever scribe',
    attack: 'A wide tail sweep, then a harder one back the other way.',
    preferredRange: 2.2,
    viewScale: 1.15,
  },
  glyphstone: {
    id: 'glyphstone',
    name: 'Glyphstone',
    element: 'fire',
    hp: 131,
    defense: 10,
    arcane: 99,
    speed: 5.8,
    radius: 0.65,
    height: 1.5,
    melee: true,
    combo: [
      { windup: 0.19, active: 0.13, chain: 0.14, recovery: 0.58, damage: 19, range: 2.6, arc: 1.2, lunge: 1 },
      { windup: 0.29, active: 0.15, recovery: 0.8, damage: 27, range: 3, arc: 1.4, lunge: 1.6, dash: true },
    ],
    charged: {
      name: 'Kiln Breaker',
      desc: 'A blow that splits the ground ahead. Fire bursts from the crack and keeps burning.',
      time: 1.15,
      grit: 3,
      damage: 52,
      reach: 7,
      size: 1.7,
      knockback: 1.2,
    },
    q: 'Ward Stone',
    e: 'Tablet Toss',
    qId: 'wardStone',
    eId: 'tabletToss',
    role: 'Kiln guardian',
    attack: 'Two slow fists of fired clay, the second one with its whole weight.',
    preferredRange: 2.3,
    viewScale: 1,
  },
  foldwing: {
    id: 'foldwing',
    name: 'Foldwing',
    element: 'wind',
    hp: 91,
    defense: 1,
    arcane: 103,
    speed: 7.3,
    radius: 0.4,
    height: 1.3,
    melee: false,
    combo: [
      { windup: 0.09, active: 0.06, chain: 0.08, recovery: 0.36, damage: 0, range: 0, arc: 0, lunge: 0 },
      { windup: 0.09, active: 0.06, chain: 0.08, recovery: 0.36, damage: 0, range: 0, arc: 0, lunge: 0, boltMul: 1.15 },
      { windup: 0.15, active: 0.06, recovery: 0.58, damage: 0, range: 0, arc: 0, lunge: 0, boltMul: 1.75 },
    ],
    bolt: { damage: 7, speed: 17, range: 7, homing: 2.2, radius: 0.36, returns: true },
    charged: {
      name: 'Paper Wheel',
      desc: 'A great paper blade circles you once, then flies out. Each part can hit.',
      time: 0.7,
      grit: 1,
      damage: 44,
      reach: 9,
      size: 0.8,
      knockback: 0.5,
    },
    q: 'Thousand Cranes',
    e: 'Fold Away',
    qId: 'thousandCranes',
    eId: 'foldAway',
    role: 'Paper dancer',
    attack: 'Two paper blades that fly out and back, then a bigger one. Each can hit twice.',
    preferredRange: 5,
    viewScale: 1.2,
  },
};

/** What is special about the charged attack of each familiar. */
export const CHARGED = {
  fernhop: { airtime: 0.5, height: 3.4, root: 1.1 },
  zephyrPip: { count: 8, speed: 15, radius: 0.24, homing: 7, flight: 0.8 },
  honeyguard: { slow: 0.55, slowTime: 2 },
  driftshell: { pull: 3.4 },
  geodig: { rows: [0], steps: 5, gap: 0.07 },
  pingwing: { echo: 0.35, slow: 0.65, slowTime: 1.2 },
  /** `passing` is the damage on the way. */
  foxfire: { speed: 11, radius: 0.75, passing: 8 },
  basaltusk: { flight: 0.5, height: 2.6, radius: 0.75, stun: 0.9 },
  kettletoad: { missTime: 3 },
  /** `past` is how far behind the foe it comes to a stop. */
  glinthare: { time: 0.16, past: 1.3 },
  hushowl: { spread: 0.26, speed: 21 },
  mammoss: { steps: 3, gap: 0.09, stun: 1 },
  duskpaw: { invuln: 0.25 },
  lunadust: { fall: 0.5, height: 8, radius: 0.95, slow: 0.6, slowTime: 1.8 },
  briarfang: { rows: [-0.5, 0, 0.5], steps: 4, gap: 0.06, slow: 0.65, slowTime: 1.5 },
  quillcoil: { second: 0.3, slow: 0.7, slowTime: 1.5 },
  glyphstone: { rows: [0], steps: 4, gap: 0.09, stun: 0.9 },
  foldwing: { circle: 0.45, orbit: 1.9, speed: 17, blade: 3 },
} as const;

/** Seconds until a spent dodge is back. Fast familiars get it back sooner. */
export function dodgeRecharge(speed: number): number {
  const d = TUNING.dodge;
  return Math.max(0.8, d.recharge - (speed - 7) * d.perSpeed);
}

export const PLAYABLES: Record<PlayableId, HeroDef> = HEROES;

export const TUNING = {
  moveAccelTime: 0.08,
  inputBuffer: 0.25,
  /** How long the next step of a chain stays open without a press. */
  attackChainWindow: 0.6,
  /** A held attack chains once this fraction of the recovery is left. */
  attackChainFrac: 0.2,
  /** Swing animations hit at 40% (casts release at 45%), so they are sized from the windup. */
  attackAnimImpact: 0.4,
  castAnimRelease: 0.45,
  charge: {
    /** A press shorter than this is a tap and never starts a charge. */
    tap: 0.22,
    /** Charge time the rising sound is made for. */
    hum: 0.7,
    /** Letting go this much too early still counts. */
    mercy: 0.08,
    move: 0.4,
    /** Pause after the release before the next attack. */
    rest: 0.28,
    stagger: 0.5,
    /** Hits a charge can take on top of the familiar's own while a guard is up. */
    guardGrit: 1,
    moteEvery: 0.07,
    /** Beat of the glow once it is ready. */
    pulseEvery: 0.28,
    leapTime: 0.3,
    leapHeight: 1.7,
    leapAhead: 3,
    fireRadius: 1.7,
    beamTime: 0.3,
  },
  attackMoveWindup: 0.35,
  attackMoveRecovery: 0.6,
  reactionLabelGap: 0.6,
  lungeAngle: (40 * Math.PI) / 180,
  lungeSearchRange: 4.2,
  dodge: {
    duration: 0.28,
    distance: 5,
    invuln: 0.22,
    /** Seconds for one charge at walking speed 7; every 1 m/s more or less takes `perSpeed` off or adds it. */
    recharge: 2.1,
    perSpeed: 0.6,
    charges: 2,
    perfectWindow: 0.15,
    perfectSlowmo: 0.35,
    perfectSlowFactor: 0.3,
    perfectSlowReturn: 0.32,
    perfectPunch: 0.05,
    trailInterval: 0.05,
    punch: 0.04,
  },
  swap: {
    cooldown: 4,
    /** A second press of "next familiar" this soon after a swap is taken for a slip. */
    doublePress: 0.45,
    invuln: 0.4,
    radius: 3,
    damage: 8,
    knockback: 1.3,
  },
  benchedRegen: 1.5,
  mercyInvuln: 0.6,
  comboResetTime: 3,
  critMultiplier: 1.65,
  markDuration: 5,
  hitStop: 0.045,
  hitStopBig: 0.09,
  hurtStagger: 0.32,
  react: {
    steam: { radius: 4, damage: 26, slow: 0.45, slowDur: 4, missDur: 4, missChance: 0.35 },
    prism: { chains: 4, chainRange: 6, damage: 26, supercellExtraChains: 2, supercellPerChain: 2, supercellDamage: 16 },
    solar: { radius: 3.6, damage: 46, stagger: 1.2 },
    gale: { radius: 5.3, damage: 27, pullSpeed: 9.0, bossPullMul: 0.25 },
    bloom: { radius: 2.9, damage: 9, hold: 1.2, heal: 2 },
  },
  abilities: {
    cinderDash: {
      duration: 0.22,
      speed: 24,
      radius: 1.35,
      damage: 24,
      cooldown: 13,
      fireRadius: 1.0,
      fireDur: 3.2,
      invuln: 0.12,
      knockback: 1.2,
    },
    blazeRing: {
      windup: 0.35,
      radius: 5,
      damage: 38,
      burnDps: 8,
      burnDur: 3,
      cooldown: 24,
      fireDps: 9,
      knockback: 1.3,
    },
    cometDive: {
      range: 9,
      airtime: 0.36,
      radius: 3.5,
      damage: 40,
      cooldown: 16,
      height: 2.1,
      electrifyDur: 3.5,
      knockback: 1.8,
    },
    starGuard: { duration: 2.5, cooldown: 26, reflectDamage: 16 },
    tideRush: {
      distance: 10,
      speed: 15,
      width: 3.2,
      damage: 26,
      push: 2.2,
      cooldown: 16,
      puddleR: 1.75,
      puddleDur: 8,
      pullDamage: 16,
      pullPush: 1.7,
    },
    healingSpring: { radius: 3.5, duration: 5, healPerSec: 9, cooldown: 22, puddleDur: 8 },
    cloverLeap: {
      range: 6.0,
      radius: 2.6,
      damage: 19,
      cooldown: 14,
      airtime: 0.34,
      height: 1.8,
      rootTime: 1.0,
      knockback: 0.8,
    },
    thornGarden: {
      range: 6.0,
      radius: 2.7,
      duration: 4.0,
      tick: 0.6,
      damage: 5,
      slowFactor: 0.65,
      slowDur: 0.8,
      cooldown: 16,
    },
    featherBlink: { distance: 5.5, radius: 3.4, push: 3.6, gustDuration: 1.1, cooldown: 7, invuln: 0.3 },
    whirlwind: {
      range: 7.0,
      radius: 3.4,
      speed: 3.0,
      duration: 3.2,
      pull: 8.0,
      tick: 0.4,
      damage: 11,
      cooldown: 11,
      castAhead: 4.0,
    },
    honeyCharge: {
      duration: 0.6,
      speed: 18,
      radius: 1.4,
      damage: 16,
      cooldown: 16,
      push: 2.0,
      carryStun: 0.7,
      invuln: 0.15,
    },
    royalGuard: { radius: 4.8, duration: 3.0, damageMul: 0.5, cooldown: 30 },
  },
  enemies: {
    spawnGrace: 0.6,
    tameThreshold: 0.3,
    waverDuration: 5,
    tameRange: 3,
    tameTime: 1.1,
    tameHeal: 12,
    tameInvuln: 0.5,
    bondedDuration: 6,
    bondedDamageMul: 1.25,
    bondedCooldownRate: 1.3,
    breathingGap: 10,
    fernhop: {
      hp: 90,
      speed: 4.3,
      radius: 0.62,
      height: 1.3,
      pounceRadius: 1.6,
      pounceTelegraph: 0.5,
      pounceDamage: 12,
      pounceRecovery: 0.65,
      attackCooldown: 1.15,
    },
    zephyrPip: {
      hp: 70,
      speed: 3.9,
      radius: 0.52,
      height: 1.0,
      keepDistance: 8,
      dartTelegraph: 0.55,
      dartCount: 3,
      dartSpread: 0.22,
      dartDamage: 7,
      dartSpeed: 12,
      dartLife: 2.2,
      attackCooldown: 1.5,
      blinkRadius: 3.2,
      blinkDistance: 8.2,
      blinkCooldown: 2.8,
      recovery: 0.45,
    },
    honeyguard: {
      hp: 320,
      speed: 2.15,
      radius: 0.95,
      height: 2.4,
      frontalDot: 0.3,
      armorFactor: 0.5,
      slamRange: 3.4,
      slamAngle: (110 * Math.PI) / 180,
      slamTelegraph: 0.65,
      slamDamage: 22,
      slamRecovery: 0.85,
      chargeRange: 11,
      chargeWidth: 2.2,
      chargeTelegraph: 0.6,
      chargeSpeed: 17,
      chargeDamage: 26,
      chargeStun: 2.0,
      chargeRecovery: 0.7,
      attackCooldown: 1.7,
      chargeMinDist: 4.2,
    },
    driftshell: {
      hp: 150,
      speed: 3.0,
      radius: 0.75,
      height: 1.2,
      attackCooldown: 1.6,
      spinTelegraph: 0.65,
      spinSpeed: 14,
      spinDamage: 16,
      spinWidth: 1.7,
      spinBounces: 2,
      dizzyTime: 2.5,
    },
    geodig: {
      hp: 105,
      speed: 3.8,
      radius: 0.65,
      height: 1.3,
      attackCooldown: 1.5,
      burrowTime: 1.6,
      eruptTelegraph: 0.6,
      eruptRadius: 1.8,
      eruptDamage: 15,
      shardCount: 4,
      shardDamage: 7,
      shardSpeed: 11,
    },
    pingwing: {
      hp: 75,
      speed: 4.4,
      radius: 0.5,
      height: 1.1,
      attackCooldown: 1.6,
      keepDistance: 6.5,
      ringTelegraph: 0.6,
      ringSpeed: 9,
      ringRadius: 7,
      ringWidth: 0.9,
      ringDamage: 10,
      swoopTelegraph: 0.55,
      swoopSpeed: 18,
      swoopLength: 9,
      swoopWidth: 1.6,
      swoopDamage: 12,
    },
    foxfire: {
      hp: 80,
      speed: 4.6,
      radius: 0.5,
      height: 1.2,
      attackCooldown: 1.7,
      keepDistance: 7,
      lobTelegraph: 0.8,
      lobRadius: 1.7,
      lobDamage: 13,
      blinkRange: 2.6,
      blinkDistance: 6,
      blinkCooldown: 4,
    },
    basaltusk: {
      hp: 155,
      speed: 3.2,
      radius: 0.75,
      height: 1.35,
      attackCooldown: 1.7,
      chargeTelegraph: 0.7,
      chargeSpeed: 15,
      chargeLength: 11,
      chargeWidth: 1.8,
      chargeDamage: 17,
      frontalDot: 0.3,
      armorFactor: 0.5,
      glassStun: 2.5,
    },
    kettletoad: {
      hp: 110,
      speed: 3.6,
      radius: 0.65,
      height: 1.15,
      attackCooldown: 1.6,
      swellTime: 1.2,
      ringSpeed: 8,
      ringRadius: 6,
      ringWidth: 1,
      ringDamage: 12,
    },
    glinthare: {
      hp: 84,
      speed: 4.8,
      radius: 0.48,
      height: 1.25,
      attackCooldown: 1.3,
      boundTelegraph: 0.75,
      boundRadius: 1.3,
      boundDamage: 14,
      boundGap: 0.32,
      restTime: 1.4,
    },
    hushowl: {
      hp: 92,
      speed: 4.2,
      radius: 0.5,
      height: 1.3,
      attackCooldown: 1.5,
      shadowTime: 1.2,
      lockTime: 0.5,
      diveRadius: 1.8,
      diveDamage: 18,
      dazeTime: 1.6,
    },
    mammoss: {
      hp: 165,
      speed: 2.9,
      radius: 0.75,
      height: 1.45,
      attackCooldown: 1.5,
      rollTime: 1.2,
      ballSpeed: 8,
      ballLength: 13,
      ballWidth: 1.6,
      ballDamage: 17,
    },
    duskpaw: {
      hp: 88,
      speed: 4.9,
      radius: 0.48,
      height: 1.25,
      attackCooldown: 0.4,
      sinkTime: 1.4,
      sinkSpeed: 7.5,
      pounceTelegraph: 0.6,
      pounceLength: 5,
      pounceWidth: 1.4,
      pounceDamage: 34,
      restTime: 0.6,
    },
    lunadust: {
      hp: 80,
      speed: 3.9,
      radius: 0.48,
      height: 1.3,
      keepDistance: 7.5,
      attackCooldown: 0.6,
      dustTelegraph: 0.9,
      dustRadius: 2.2,
      dustDamage: 26,
      dustTime: 3,
      dustSlow: 0.35,
      recovery: 0.4,
    },
    briarfang: {
      hp: 150,
      speed: 4.2,
      radius: 0.65,
      height: 1.5,
      attackCooldown: 0.5,
      lineTelegraph: 0.8,
      lineLength: 9,
      lineWidth: 1.5,
      dashSpeed: 16,
      biteDamage: 36,
      briarTime: 2,
      briarDamage: 15,
      restTime: 0.6,
    },
    quillcoil: {
      hp: 108,
      speed: 3.6,
      radius: 0.55,
      height: 1.3,
      attackCooldown: 0.8,
      splashTelegraph: 0.75,
      splashGap: 0.3,
      splashRadius: 1.5,
      splashDamage: 20,
      inkTime: 2,
      inkSlow: 0.35,
      restTime: 0.7,
    },
    glyphstone: {
      hp: 185,
      speed: 2.6,
      radius: 0.75,
      height: 1.5,
      attackCooldown: 0.8,
      boardTelegraph: 1.1,
      cell: 1.9,
      boardDamage: 30,
      restTime: 0.6,
    },
    foldwing: {
      hp: 120,
      speed: 4.3,
      radius: 0.45,
      height: 1.3,
      keepDistance: 7,
      attackCooldown: 0.8,
      bladeTelegraph: 0.7,
      bladeLength: 9,
      bladeWidth: 1.1,
      bladeSpeed: 15,
      returnDelay: 0.8,
      bladeDamage: 24,
      spread: 0.5,
      recovery: 0.5,
    },
  },
  boss: {
    hp: 5600,
    radius: 1.9,
    height: 5,
    speed: 3.2,
    introTime: 1.6,
    phaseSlowmo: 0.3,
    phase2At: 0.62,
    phase3At: 0.28,
    transitionTime: 1.8,
    transitionShockRadius: 7.5,
    transitionShockDamage: 20,
    chargeTelegraph: 0.62,
    chargeSpeed: 19,
    chargeDistance: 15,
    chargeWidth: 2.9,
    chargeDamage: 40,
    chargeRecovery: 0.8,
    chargeWallStun: 3,
    stompTelegraph: 0.65,
    stompRadius: 6.5,
    stompDamage: 30,
    stompRecovery: 0.7,
    rootsTelegraph: 0.9,
    rootsCount: 4,
    rootsRadius: 1.9,
    rootsDamage: 26,
    rootsRecovery: 0.75,
    rootsChaseTime: 0.55,
    rootsChaseSpeed: 5.5,
    rootsOffset: 2.6,
    doubleChargeGap: 0.5,
    doubleChargeMaxDist: 12,
    stormTelegraph: 0.5,
    stormDuration: 4.2,
    stormSpawnInterval: 0.1,
    stormSpeed: 8.5,
    stormDamage: 11,
    stormLife: 6,
    stormSpin: 0.27,
    vineTargetRadius: 15,
    vineShrinkTime: 3.0,
    vineDamage: 0,
    phase3SpeedFactor: 1.3,
    phase3TimeFactor: 0.72,
    recoveryPhase3: 0.75,
    attackCooldown: { 1: 0.6, 2: 0.4, 3: 0.3 },
  },
  assist: {
    followDist: 2.4,
    speed: 6.2,
    attackRange: 7,
    lungeTime: 0.2,
    lungeContact: 0.62,
    maxLevel: 3,
    levelDamageScale: 1.25,
    levelVisualStep: 0.18,
    fernhop: { damage: 16, radius: 1.6, cooldown: 1.25, lunge: 2.8, reach: 4.2 },
    zephyrPip: { damage: 9, speed: 15, range: 11, cooldown: 0.95, reach: 10.5 },
    honeyguard: { damage: 18, radius: 3.0, cooldown: 2.2, tauntRange: 6.5, tauntTime: 1.6, reach: 6.5 },
    driftshell: { damage: 15, radius: 1.4, cooldown: 1.9, lunge: 5, reach: 6 },
    geodig: { damage: 19, radius: 1.7, cooldown: 1.8, reach: 6 },
    pingwing: { damage: 8, radius: 4, cooldown: 2.0, reach: 7 },
    foxfire: { damage: 15, radius: 1.5, cooldown: 1.8, reach: 7 },
    basaltusk: { damage: 18, radius: 1.4, cooldown: 2.0, lunge: 5, reach: 6 },
    kettletoad: { damage: 8, radius: 3, cooldown: 2.0, reach: 6, hardenEvery: 12 },
    glinthare: { damage: 12, radius: 1.2, cooldown: 1.7, reach: 7 },
    hushowl: { damage: 15, radius: 1.5, cooldown: 2.0, reach: 8 },
    mammoss: { damage: 14, radius: 1.2, cooldown: 2.2, reach: 7, slow: 0.3, slowTime: 1.5 },
    duskpaw: { damage: 12, radius: 1.2, cooldown: 1.7, reach: 7 },
    lunadust: { damage: 8, radius: 1.8, cooldown: 2.1, reach: 8, slow: 0.35, slowTime: 2 },
    briarfang: { damage: 15, radius: 1.2, cooldown: 2.0, reach: 7, root: 0.6 },
    quillcoil: { damage: 11, radius: 1.4, cooldown: 1.8, reach: 7, slow: 0.3, slowTime: 1.5 },
    glyphstone: { damage: 17, radius: 1.5, cooldown: 2.2, reach: 7 },
    foldwing: { damage: 12, radius: 1.1, cooldown: 1.8, reach: 8 },
  },
  boons: {
    rarityWeight: { common: 6, rare: 3, epic: 1.5 } as Record<Rarity, number>,
    offerCount: 3,
    relayRunnerCooldownMul: 0.6,
    brambleCooldownMul: 0.65,
    brambleHealBonus: 8,
    steamEngineHeal: 10,
    shootingStarsInterval: 0.55,
    shootingStarsDelay: 0.28,
    shootingStarsDamage: 10,
    shootingStarsRadius: 1.8,
    cometTailCount: 4,
    cometTailDelay: 0.45,
    cometTailDamage: 10,
    cometTailRadius: 1.8,
    wildfireRadius: 3.5,
    wildfireDuration: 3.5,
    afterimageDelay: 0.55,
    afterimageRadius: 3.6,
    afterimageDamage: 35,
    galeRadius: 3.5,
    galeDamage: 12,
    stoneheartInvuln: 1.5,
    stoneheartRadius: 4,
    stoneheartDamage: 25,
    prismHeartChains: 2,
    prismHeartDamage: 16,
    riptideExtraBolts: 2,
    riptideSpread: 0.24,
    riptideDamageMul: 0.72,
    hearthRingDuration: 3,
    hearthRingInner: 2.4,
    hearthRingOuter: 5,
    hearthRingDps: 8,
    chainSparkRefund: 0.5,
  },
  /** Manual aim: how far off the pressed direction a foe may be. Keys only point in eight directions. */
  manualCone: { keys: (24 * Math.PI) / 180, stick: (12 * Math.PI) / 180 },
  manualCastAhead: 5,
  camera: {
    lead: 1.0,
    leadFullDist: 8,
    bossZoom: 1.1,
    bossIntroZoom: 1.08,
    defaultZoom: 0.72,
    titleZoom: 0.9,
    height: 1.05,
  },
  pocketAssist: {
    blockedFrac: 0.2,
    releaseFrac: 0.85,
    minNet: 0.08,
    sideProbe: 3.0,
    probeStep: 0.15,
    forwardProbe: 0.6,
    minProgress: 0.35,
    probeInterval: 0.1,
    hold: 0.2,
    angles: [1.57, -1.57] as readonly number[],
  },
  impact: {
    kickLight: 0.31,
    kickHeavy: 0.72,
    kickReaction: 1.0,
    kickKillPop: 0.6,
    shakeLight: 0.16,
    shakeHeavy: 0.3,
    shakeReaction: 0.45,
    hitStopLight: 55,
    hitStopHeavy: 110,
    hitStopReaction: 120,
    hitStopBudgetCap: 150,
    hitStopRefillPerSec: 200,
    hitStopMinGrant: 18,
    squashDur: 0.18,
    squashLight: 0.16,
    squashHeavy: 0.28,
    knockbackLight: 0.65,
    knockbackFinisher: 1.7,
    knockbackBossMul: 0.14,
    knockbackTau: 0.16,
    sfxDeniedInterval: 0.12,
    readyRingDur: 0.36,
  },
  tutorial: {
    doneHold: 0.9,
    /** The last lessons have more to read. */
    doneHoldLong: 1.6,
    swapWait: 0.5,
    /** Pause before the second foe of the tame lesson. */
    nextFoe: 1.1,
    moveGoal: 2,
    markerRadius: 1.25,
    markerReach: 1.15,
    dodgeTelegraph: 1.5,
    dodgeWindowBefore: 0.6,
    dodgeWindowAfter: 0.2,
    dodgePause: 0.3,
  },
  cameraAuto: {
    moveLead: 1.05,
    targetLead: 0.75,
    maxLead: 2.0,
  },
  arenaRadiusMargin: 1.6,
  waveGap: 0.7,
  interWaveHeal: 0.25,
  enemyMaxTokens: 2,
  enemyMaxTokensArena2: 2,
  enemyMaxTokensArena3: 3,
  maxAlive: 7,
  waveAdvanceThreshold: 1,
  waveAdvanceDelay: 1.6,
  finalClearDelay: 0.4,
  bloomPerArena: 0.6,
  hintNagTime: 12,
  lastStandingThreshold: 0.5,
  lastStandingDamageMul: 0.75,
  reviveOnTame: 0.35,
  reviveOnClear: 0.4,
  enemySeparation: 0.55,
  burnTick: 0.4,
  surface: {
    tick: 0.25,
    fireDps: 6,
    chargedDps: 14,
    burningThreshold: 0.15,
    chargedThreshold: 0.2,
    steamRadius: 3.2,
    steamThrottle: 0.25,
  },
  visual: {
    heroScale: 1.35,
    enemyScale: 1.25,
    eliteScale: 1.35,
    eliteHpMul: 1.35,
    eliteOutline: 0xfbbf24,
    tameOutline: 0x2dd4bf,
    bondedOutline: 0x2dd4bf,
  },
  elite: {
    fernhopChain: 3,
    gustRadius: 2.4,
    gustDuration: 2.5,
    gustPushSpeed: 6.5,
    shockRadius: 6.2,
    shockInner: 4.6,
    shockDelay: 0.45,
    shockDamage: 16,
  },
  crystals: {
    perIslet: [3, 5, 5, 5, 5] as readonly number[],
    hp: 24,
    radius: 0.48,
    autoRadius: 1.8,
    healDrop: 20,
    moteCooldown: 2.5,
    dropSpeed: 16,
    dropPickupRadius: 0.7,
    dropTimeout: 6,
  },
  bot: {
    reactionBase: 0.28,
    reactionVar: 0.08,
    aimErrorDeg: 8,
    aimErrorRefresh: [0.28, 0.5] as readonly [number, number],
    dodgeChance: 0.6,
    dodgeLead: 0.13,
    swapInterval: 2.5,
    boonReadTime: 1.5,
    tameChance: 0.11,
  },
  heroRadius: 0.45,
  bossArenaRadiusScale: 1,
  victoryPause: 2.4,
  defeatPause: 1.5,
} as const;

/** How many enemies may commit to an attack at once: gentle in the first arena, rising after. */
export function tokensForStage(def: StageDef, islet: number): number {
  if (islet === 1 || islet === 2 || islet === 3) return def.tokens[islet - 1];
  return TUNING.enemyMaxTokens;
}

export function tokensForIslet(islet: number): number {
  if (islet === 2) return TUNING.enemyMaxTokensArena2;
  if (islet === 3) return TUNING.enemyMaxTokensArena3;
  return TUNING.enemyMaxTokens;
}

export type ReactionKind = 'steam' | 'prism' | 'solar' | 'gale' | 'bloom';

export type ComboId =
  'steam' | 'prism' | 'solar' | 'gale' | 'bloom' | 'firestorm' | 'maelstrom' | 'aurora' | 'magma' | 'crystalBloom';

export const REACTION_NAMES: Record<ReactionKind, string> = {
  steam: 'Steam Burst!',
  prism: 'Prism Arc!',
  solar: 'Solar Flare!',
  gale: 'Gale!',
  bloom: 'Bloom!',
};

/** What the five named wind and earth combos add on top of Gale and Bloom. */
export const COMBO_EXTRAS = {
  burnSeconds: 3,
  burnDps: 5,
  firestormRadius: 2.5,
  auroraSeconds: 3,
  shardDamage: 6,
} as const;

export const COMBO_NAMES: Record<ComboId, string> = {
  steam: 'Steam Burst!',
  prism: 'Prism Arc!',
  solar: 'Solar Flare!',
  gale: 'Gale!',
  bloom: 'Bloom!',
  firestorm: 'Firestorm!',
  maelstrom: 'Maelstrom!',
  aurora: 'Aurora!',
  magma: 'Magma Burst!',
  crystalBloom: 'Crystal Bloom!',
};

export function reactionKind(a: Element, b: Element): ReactionKind | null {
  if (a === b) return null;
  if (a === 'wind' || b === 'wind') return 'gale';
  if (
    (a === 'earth' && (b === 'fire' || b === 'water' || b === 'light')) ||
    (b === 'earth' && (a === 'fire' || a === 'water' || a === 'light'))
  )
    return 'bloom';
  if ((a === 'fire' && b === 'water') || (a === 'water' && b === 'fire')) return 'steam';
  if ((a === 'water' && b === 'light') || (a === 'light' && b === 'water')) return 'prism';
  if ((a === 'fire' && b === 'light') || (a === 'light' && b === 'fire')) return 'solar';
  return null;
}

export function comboId(a: Element, b: Element): ComboId | null {
  if (a === b) return null;
  if (a === 'wind' || b === 'wind') {
    const other = a === 'wind' ? b : a;
    if (other === 'fire') return 'firestorm';
    if (other === 'water') return 'maelstrom';
    if (other === 'light') return 'aurora';
    return 'gale';
  }
  if (a === 'earth' || b === 'earth') {
    const other = a === 'earth' ? b : a;
    if (other === 'fire') return 'magma';
    if (other === 'light') return 'crystalBloom';
    return 'bloom';
  }
  if ((a === 'fire' && b === 'water') || (a === 'water' && b === 'fire')) return 'steam';
  if ((a === 'water' && b === 'light') || (a === 'light' && b === 'water')) return 'prism';
  if ((a === 'fire' && b === 'light') || (a === 'light' && b === 'fire')) return 'solar';
  return null;
}

export type AbilitySlot = 'q' | 'e';

export interface WaveEntry {
  wild: WildId;
  count: number;
  gap: number;
  delay: number;
  elite?: boolean;
}

export type Formation = 'arc' | 'behind' | 'pincer' | 'ring' | 'elite' | 'centerFar' | 'random';

export interface WaveDef {
  formation: Formation;
  entries: WaveEntry[];
}

export interface ArenaDef {
  label: string;
  waves: WaveDef[];
}

export const ARENAS: Record<1 | 2 | 3, ArenaDef> = {
  1: {
    label: ISLET_NAMES[1],
    waves: [
      { formation: 'arc', entries: [{ wild: 'fernhop', count: 2, gap: 0.55, delay: 0.7 }] },
      { formation: 'arc', entries: [{ wild: 'fernhop', count: 4, gap: 0.45, delay: 0.6 }] },
      {
        formation: 'behind',
        entries: [
          { wild: 'fernhop', count: 3, gap: 0.4, delay: 0.8 },
          { wild: 'zephyrPip', count: 2, gap: 0.5, delay: 1.3 },
        ],
      },
      {
        formation: 'random',
        entries: [
          { wild: 'fernhop', count: 12, gap: 0.32, delay: 0.7 },
          { wild: 'zephyrPip', count: 5, gap: 0.4, delay: 1.1 },
        ],
      },
    ],
  },
  2: {
    label: ISLET_NAMES[2],
    waves: [
      {
        formation: 'arc',
        entries: [
          { wild: 'fernhop', count: 16, gap: 0.3, delay: 0.7 },
          { wild: 'zephyrPip', count: 6, gap: 0.38, delay: 1.2 },
        ],
      },
      { formation: 'centerFar', entries: [{ wild: 'honeyguard', count: 1, gap: 0.5, delay: 0.8 }] },
      {
        formation: 'behind',
        entries: [
          { wild: 'fernhop', count: 16, gap: 0.3, delay: 0.8 },
          { wild: 'zephyrPip', count: 6, gap: 0.38, delay: 1.35 },
        ],
      },
      {
        formation: 'ring',
        entries: [
          { wild: 'fernhop', count: 8, gap: 0.3, delay: 0.7 },
          { wild: 'zephyrPip', count: 3, gap: 0.38, delay: 1.1 },
          { wild: 'honeyguard', count: 3, gap: 0.6, delay: 1.8 },
        ],
      },
    ],
  },
  3: {
    label: ISLET_NAMES[3],
    waves: [
      {
        formation: 'random',
        entries: [
          { wild: 'fernhop', count: 14, gap: 0.3, delay: 0.7 },
          { wild: 'zephyrPip', count: 6, gap: 0.36, delay: 1.1 },
        ],
      },
      {
        formation: 'pincer',
        entries: [
          { wild: 'honeyguard', count: 2, gap: 0.6, delay: 0.8 },
          { wild: 'fernhop', count: 3, gap: 0.4, delay: 1.4 },
        ],
      },
      { formation: 'ring', entries: [{ wild: 'zephyrPip', count: 6, gap: 0.36, delay: 0.7 }] },
      {
        formation: 'elite',
        entries: [
          { wild: 'fernhop', count: 2, gap: 0.5, delay: 0.7, elite: true },
          { wild: 'zephyrPip', count: 2, gap: 0.5, delay: 1.2, elite: true },
          { wild: 'honeyguard', count: 1, gap: 0.5, delay: 1.7, elite: true },
        ],
      },
      {
        formation: 'ring',
        entries: [
          { wild: 'honeyguard', count: 3, gap: 0.6, delay: 0.8 },
          { wild: 'fernhop', count: 13, gap: 0.3, delay: 0.9 },
          { wild: 'zephyrPip', count: 5, gap: 0.38, delay: 1.3 },
        ],
      },
    ],
  },
};

export interface BoonDef extends Boon {
  description: string;
  /** Set for power-ups only offered when the active stage lists them. */
  stage?: StageId;
}

export const BOON_DEFS: BoonDef[] = [
  {
    id: 'wildfire',
    name: 'Wildfire',
    element: 'fire',
    rarity: 'rare',
    description: 'Blighted familiars defeated while burning burst into flame and ignite their surroundings.',
  },
  {
    id: 'undertow',
    name: 'Undertow',
    element: 'water',
    rarity: 'rare',
    description: 'Tide Rush surges back after reaching its end, pulling enemies with it.',
  },
  {
    id: 'afterimage',
    name: 'Afterimage',
    element: 'light',
    rarity: 'rare',
    description: 'Dodging leaves a glowing decoy that explodes in your element.',
  },
  {
    id: 'relayRunner',
    name: 'Relay Runner',
    element: null,
    rarity: 'common',
    description: 'Swap cooldown is 40% shorter and swapping restores both dodge charges.',
  },
  {
    id: 'supercell',
    name: 'Supercell',
    element: 'light',
    rarity: 'epic',
    description: 'Prism Arc chains twice more after its first arc.',
  },
  {
    id: 'kindred',
    name: 'Kindred',
    element: null,
    rarity: 'epic',
    description:
      'Two tamed allies at your side instead of one, even of the same kind. If both are new, pick who comes home.',
  },
  {
    id: 'steamEngine',
    name: 'Steam Engine',
    element: 'water',
    rarity: 'rare',
    description: 'Steam Burst heals the whole team for 10 HP.',
  },
  {
    id: 'shootingStars',
    name: 'Shooting Stars',
    element: 'light',
    rarity: 'rare',
    description: 'Star Guard calls down comets on nearby enemies while it holds.',
  },
  {
    id: 'hearth',
    name: 'Hearth',
    element: 'fire',
    rarity: 'common',
    description: 'Blaze Ring leaves a roaring ring of fire burning where it detonates.',
  },
  {
    id: 'cometTail',
    name: 'Comet Tail',
    element: 'light',
    rarity: 'common',
    description: 'Comet Dive scatters delayed star bursts around its landing point.',
  },
  {
    id: 'riptide',
    name: 'Riptide',
    element: 'water',
    rarity: 'common',
    description: 'Water bolts split into a three-bolt fan.',
  },
  {
    id: 'galeStep',
    name: 'Gale Step',
    element: 'wind',
    rarity: 'common',
    description: 'A perfect dodge releases a wind shockwave that damages and knocks back enemies.',
  },
  {
    id: 'stoneheart',
    name: 'Stoneheart',
    element: 'earth',
    rarity: 'rare',
    description: 'Once per arena, fatal damage leaves you at 1 HP and blasts enemies away.',
  },
  {
    id: 'bramblePact',
    name: 'Bramble Pact',
    element: 'earth',
    rarity: 'common',
    description: 'Tamed familiars attack 35% faster and taming heals 8 more HP.',
  },
  {
    id: 'prismHeart',
    name: 'Prism Heart',
    element: 'light',
    rarity: 'rare',
    description: 'Every reaction arcs a small prism bolt into two nearby enemies.',
  },
  {
    id: 'chainSpark',
    name: 'Chain Spark',
    element: null,
    rarity: 'common',
    description: 'Triggering a reaction refunds half of your remaining ability cooldowns.',
  },
  {
    id: 'longEcho',
    name: 'Long Echo',
    element: 'light',
    rarity: 'common',
    stage: 'caves',
    description: 'Resonance crystals stay lit twice as long.',
  },
  {
    id: 'echoChamber',
    name: 'Echo Chamber',
    element: 'light',
    rarity: 'rare',
    stage: 'caves',
    description: 'Echo beams strike four nearby enemies instead of two.',
  },
  {
    id: 'caveIn',
    name: 'Cave-In',
    element: 'earth',
    rarity: 'rare',
    stage: 'caves',
    description: 'A perfect dodge drops a stalactite on the attacker.',
  },
  {
    id: 'lanternHeart',
    name: 'Lantern Heart',
    element: 'light',
    rarity: 'epic',
    stage: 'caves',
    description: 'You count as a lit crystal: reactions near you echo through the dark.',
  },
  {
    id: 'slowGlass',
    name: 'Slow Glass',
    element: 'water',
    rarity: 'common',
    stage: 'ember',
    description: 'Glass lasts twice as long before it sinks or shatters.',
  },
  {
    id: 'bigBang',
    name: 'Big Bang',
    element: 'fire',
    rarity: 'rare',
    stage: 'ember',
    description: 'Shattering glass reaches 7 m instead of 5 m.',
  },
  {
    id: 'fireWalker',
    name: 'Fire Walker',
    element: 'fire',
    rarity: 'rare',
    stage: 'ember',
    description: 'Dodging through lava turns it to glass.',
  },
  {
    id: 'glassblower',
    name: 'Glassblower',
    element: 'water',
    rarity: 'epic',
    stage: 'ember',
    description: 'Perfect dodges harden the nearest pool within 8 m and mark enemies near it with water.',
  },
  {
    id: 'curlingStone',
    name: 'Curling Stone',
    element: 'earth',
    rarity: 'common',
    stage: 'frost',
    description: 'Blocks slide 50% farther and hit 40% harder.',
  },
  {
    id: 'avalanche',
    name: 'Avalanche',
    element: 'earth',
    rarity: 'rare',
    stage: 'frost',
    description: 'Shattering blocks reach 4.5 m instead of 2.5 m.',
  },
  {
    id: 'deepFreeze',
    name: 'Deep Freeze',
    element: 'water',
    rarity: 'rare',
    stage: 'frost',
    description: 'Enemies stay frozen 6 s, and freezing one adds two frost marks to its neighbours within 3 m.',
  },
  {
    id: 'coldSnap',
    name: 'Cold Snap',
    element: 'water',
    rarity: 'epic',
    stage: 'frost',
    description: 'A perfect dodge freezes the attacker.',
  },
  {
    id: 'longDusk',
    name: 'Long Dusk',
    element: 'earth',
    rarity: 'common',
    stage: 'forest',
    description: 'Shade lies twice as long and is half as wide again.',
  },
  {
    id: 'mothSwarm',
    name: 'Moth Swarm',
    element: 'wind',
    rarity: 'rare',
    stage: 'forest',
    description: 'An ambush sends moths at four more enemies, 20 damage each.',
  },
  {
    id: 'patientPaws',
    name: 'Patient Paws',
    element: 'light',
    rarity: 'rare',
    stage: 'forest',
    description: 'The eyes in the shade open twice as fast.',
  },
  {
    id: 'nightWalker',
    name: 'Night Walker',
    element: 'light',
    rarity: 'epic',
    stage: 'forest',
    description: 'An ambush at full strength gives back a dodge and 25% of both ability cooldowns.',
  },
  {
    id: 'boldInk',
    name: 'Bold Ink',
    element: 'earth',
    rarity: 'common',
    stage: 'archive',
    description: 'Spells do 40% more.',
  },
  {
    id: 'footnote',
    name: 'Footnote',
    element: 'wind',
    rarity: 'rare',
    stage: 'archive',
    description: 'A perfect dodge writes a word.',
  },
  {
    id: 'rhyme',
    name: 'Rhyme',
    element: 'water',
    rarity: 'rare',
    stage: 'archive',
    description: 'Three of the same word are read twice, the second time at 60%.',
  },
  {
    id: 'authorsHand',
    name: "Author's Hand",
    element: 'light',
    rarity: 'epic',
    stage: 'archive',
    description: 'After a spell the last word stays on the page.',
  },
];

export const BOON_BY_ID: Record<string, BoonDef> = Object.fromEntries(BOON_DEFS.map((b) => [b.id, b]));

/** Boons that only work through one familiar's own moves. */
export const BOON_KITS: Readonly<Record<string, readonly PlayableId[]>> = {
  hearth: ['cinderKit'],
  shootingStars: ['cometPup'],
  cometTail: ['cometPup'],
  undertow: ['rippleDrake'],
  riptide: ['rippleDrake'],
};

/** Boons that need familiars of certain elements, whichever they are. */
export const BOON_ELEMENTS: Readonly<Record<string, readonly Element[]>> = {
  wildfire: ['fire'],
  steamEngine: ['fire', 'water'],
  supercell: ['water', 'light'],
};

/** Boons are only offered to a team that can set them off. */
export function boonUsefulForTeam(id: string, team: readonly PlayableId[]): boolean {
  return (
    (BOON_KITS[id] ?? []).every((kit) => team.includes(kit)) &&
    (BOON_ELEMENTS[id] ?? []).every((element) => team.some((member) => HEROES[member].element === element))
  );
}

export const BOON_PREFS = [
  'relayRunner',
  'supercell',
  'steamEngine',
  'wildfire',
  'shootingStars',
  'hearth',
  'undertow',
  'afterimage',
  'riptide',
  'galeStep',
  'kindred',
  'cometTail',
  'bramblePact',
  'prismHeart',
  'chainSpark',
  'stoneheart',
  'longEcho',
  'echoChamber',
  'caveIn',
  'lanternHeart',
  'slowGlass',
  'bigBang',
  'fireWalker',
  'glassblower',
  'curlingStone',
  'avalanche',
  'deepFreeze',
  'coldSnap',
  'longDusk',
  'mothSwarm',
  'patientPaws',
  'nightWalker',
  'boldInk',
  'footnote',
  'rhyme',
  'authorsHand',
];
