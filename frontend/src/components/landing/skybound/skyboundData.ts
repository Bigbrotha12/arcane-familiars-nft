import cinderKitPortrait from '@/assets/landing/familiar-yellowFighter.webp';
import cometPupPortrait from '@/assets/landing/familiar-whiteDog.webp';
import rippleDrakePortrait from '@/assets/landing/familiar-aquaSprite.webp';
import fernhopPortrait from '@/assets/landing/familiar-leafBunny.webp';
import zephyrPipPortrait from '@/assets/landing/familiar-sparkMouse.webp';
import honeyguardPortrait from '@/assets/landing/familiar-honeyBear.webp';
import meadowGuardianPortrait from '@/assets/landing/familiar-meadowGuardian.webp';

export type SkyboundElement = 'fire' | 'water' | 'light' | 'wind' | 'earth';

export interface ElementStyle {
  label: string;
  color: string;
  pale: string;
  dark: string;
}

export const ELEMENT_STYLES: Record<SkyboundElement, ElementStyle> = {
  fire: { label: 'Fire', color: '#F97316', pale: '#FFE7D1', dark: '#C2410C' },
  water: { label: 'Water', color: '#3B9CF6', pale: '#DCEFFF', dark: '#1D4ED8' },
  light: { label: 'Light', color: '#FFD15C', pale: '#FFF4D1', dark: '#B45309' },
  wind: { label: 'Wind', color: '#22D3EE', pale: '#D9FAFF', dark: '#0E7490' },
  earth: { label: 'Earth', color: '#10B981', pale: '#D8F8EC', dark: '#047857' },
};

export const SWAP_ELEMENTS: SkyboundElement[] = ['fire', 'water', 'light', 'wind', 'earth'];

export interface FamiliarAbility {
  key: string;
  name: string;
  description: string;
}

export interface SkyboundFamiliar {
  id: string;
  name: string;
  element: SkyboundElement;
  portrait: string;
  role: string;
  attack: string;
  abilities: [FamiliarAbility, FamiliarAbility];
}

export const STARTERS: SkyboundFamiliar[] = [
  {
    id: 'cinderKit',
    name: 'Cinder Kit',
    element: 'fire',
    portrait: cinderKitPortrait,
    role: 'Melee brawler',
    attack: 'Three-hit claw combo; the last swing lunges hard.',
    abilities: [
      { key: 'K', name: 'Cinder Dash', description: 'Dash through foes, leaving a trail of fire.' },
      {
        key: 'L',
        name: 'Blaze Ring',
        description: 'A ring of fire bursts around you and burns everyone it touches.',
      },
    ],
  },
  {
    id: 'cometPup',
    name: 'Comet Pup',
    element: 'light',
    portrait: cometPupPortrait,
    role: 'Mobile striker',
    attack: 'Three-hit combo that also throws a short-range light shard.',
    abilities: [
      { key: 'K', name: 'Comet Dive', description: 'Leap at your target and slam down. Electrifies puddles.' },
      { key: 'L', name: 'Star Guard', description: 'Shield the whole team for a moment and bounce shots back.' },
    ],
  },
  {
    id: 'rippleDrake',
    name: 'Ripple Drake',
    element: 'water',
    portrait: rippleDrakePortrait,
    role: 'Ranged support',
    attack: 'Long-range water bolts that home toward foes.',
    abilities: [
      { key: 'K', name: 'Tide Rush', description: 'A long wave that shoves foes back and leaves puddles.' },
      { key: 'L', name: 'Healing Spring', description: 'Stand in the spring to heal. Leaves the ground wet.' },
    ],
  },
];

export const WILD_FAMILIARS: SkyboundFamiliar[] = [
  {
    id: 'fernhop',
    name: 'Fernhop',
    element: 'earth',
    portrait: fernhopPortrait,
    role: 'Fast pouncer',
    attack: 'Three quick kicks; the last one is a hopping slam.',
    abilities: [
      { key: 'K', name: 'Clover Leap', description: 'Hop onto your target and slam, rooting small foes.' },
      { key: 'L', name: 'Thorn Garden', description: 'A patch of thorns that hurts and slows foes inside.' },
    ],
  },
  {
    id: 'zephyrPip',
    name: 'Zephyr Pip',
    element: 'wind',
    portrait: zephyrPipPortrait,
    role: 'Ranged skirmisher',
    attack: 'A short-range fan of three wind darts.',
    abilities: [
      { key: 'K', name: 'Feather Blink', description: 'Blink away and leave a gust that shoves foes back.' },
      { key: 'L', name: 'Whirlwind', description: 'A drifting tornado that pulls foes together.' },
    ],
  },
  {
    id: 'honeyguard',
    name: 'Honeyguard',
    element: 'earth',
    portrait: honeyguardPortrait,
    role: 'Slow tank',
    attack: 'Two heavy paw swings with a wide arc.',
    abilities: [
      { key: 'K', name: 'Honey Charge', description: 'A long charge that carries small foes along.' },
      { key: 'L', name: 'Royal Guard', description: 'Draw nearby foes to you and take half damage for a moment.' },
    ],
  },
];

export const MEADOW_GUARDIAN_PORTRAIT = meadowGuardianPortrait;

export interface Reaction {
  id: 'steam' | 'prism' | 'solar' | 'gale' | 'bloom';
  name: string;
  description: string;
  rule: string;
}

const REACTIONS = {
  steam: {
    id: 'steam',
    name: 'Steam Burst',
    description: 'Area blast that slows foes and makes them miss.',
    rule: 'Fire + Water',
  },
  prism: {
    id: 'prism',
    name: 'Prism Arc',
    description: 'Chains to four nearby enemies.',
    rule: 'Water + Light',
  },
  solar: {
    id: 'solar',
    name: 'Solar Flare',
    description: 'Heavy damage and a stagger.',
    rule: 'Fire + Light',
  },
  gale: {
    id: 'gale',
    name: 'Gale',
    description: 'Pulls enemies together and spreads the other element to them.',
    rule: 'Wind + any other element',
  },
  bloom: {
    id: 'bloom',
    name: 'Bloom',
    description: 'Roots hold enemies in place and heal you a little.',
    rule: 'Earth + Fire, Water or Light',
  },
} as const satisfies Record<string, Reaction>;

/** Mirrors the reaction rules in the game's lesson data. */
export function reactionBetween(a: SkyboundElement, b: SkyboundElement): Reaction | null {
  if (a === b) return null;
  if (a === 'wind' || b === 'wind') return REACTIONS.gale;
  const hasEarth = a === 'earth' || b === 'earth';
  const other = a === 'earth' ? b : a;
  if (hasEarth && (other === 'fire' || other === 'water' || other === 'light')) return REACTIONS.bloom;
  const pair = [a, b].sort().join('+');
  if (pair === 'fire+water') return REACTIONS.steam;
  if (pair === 'light+water') return REACTIONS.prism;
  if (pair === 'fire+light') return REACTIONS.solar;
  return null;
}

export const ISLET_PATH = [
  'Meadow Gate',
  'Fernhop Hollow',
  'Puddle Terrace',
  'Vine Causeway',
  "Guardian's Crown",
] as const;

export const JOURNEY_STEPS = [
  {
    title: 'Meadow Gate',
    body: 'Start on the sunny home islet, where a short tutorial teaches you to move, attack, dodge, swap and tame.',
  },
  {
    title: 'Three blighted islets',
    body: 'Fernhop Hollow, Puddle Terrace and Vine Causeway are overgrown with blight. Clear one and its colour comes back, fallen friends wake up, and you choose a power-up.',
  },
  {
    title: "Guardian's Crown",
    body: 'At the top waits the Meadow Guardian, a blighted stag. Free it, the whole meadow blooms, and a stair opens to the caves below.',
  },
] as const;

export interface ControlRow {
  action: string;
  keys: string[];
  note?: string;
}

export const CONTROLS: ControlRow[] = [
  { action: 'Move', keys: ['W', 'A', 'S', 'D'], note: 'or the arrow keys' },
  { action: 'Attack', keys: ['J'], note: 'hold to chain a combo' },
  { action: 'Abilities', keys: ['K', 'L'] },
  { action: 'Dodge', keys: ['Space'] },
  { action: 'Next familiar', keys: ['I', 'Tab'] },
  { action: 'Pick a familiar', keys: ['1', '2', '3'] },
  { action: 'Tame', keys: ['F'], note: 'hold near a wavering familiar' },
  { action: 'Pause', keys: ['Esc'] },
];
