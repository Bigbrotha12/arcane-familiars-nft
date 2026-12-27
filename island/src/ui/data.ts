import type { Bond, Element, HeroId, PlayableId, StageId, WildId } from '../core/contracts.ts';
import { chosenCharged } from '../game/second-charged.ts';
import { PLAYABLES as STATS } from '../game/tuning.ts';

export interface ElementInfo {
  key: Element | 'arcane';
  label: string;
  color: string;
  light: string;
  dark: string;
  pale: string;
  inkOn: string;
}

export const ELEMENTS: Record<Element | 'arcane', ElementInfo> = {
  fire: {
    key: 'fire',
    label: 'Fire',
    color: '#F97316',
    light: '#FDBA74',
    dark: '#C2410C',
    pale: '#FFE7D1',
    inkOn: '#1E1B4B',
  },
  water: {
    key: 'water',
    label: 'Water',
    color: '#3B9CF6',
    light: '#93C5FD',
    dark: '#1D4ED8',
    pale: '#DCEFFF',
    inkOn: '#1E1B4B',
  },
  light: {
    key: 'light',
    label: 'Light',
    color: '#FFD15C',
    light: '#FEF08A',
    dark: '#B45309',
    pale: '#FFF4D1',
    inkOn: '#1E1B4B',
  },
  wind: {
    key: 'wind',
    label: 'Wind',
    color: '#22D3EE',
    light: '#A5F3FC',
    dark: '#0E7490',
    pale: '#D9FAFF',
    inkOn: '#1E1B4B',
  },
  earth: {
    key: 'earth',
    label: 'Earth',
    color: '#10B981',
    light: '#6EE7B7',
    dark: '#047857',
    pale: '#D8F8EC',
    inkOn: '#1E1B4B',
  },
  arcane: {
    key: 'arcane',
    label: 'Arcane',
    color: '#7C5CFC',
    light: '#C4B5FD',
    dark: '#5B3FD6',
    pale: '#EDE7FF',
    inkOn: '#FFF8F0',
  },
};

export function elementInfo(el: Element | null | undefined): ElementInfo {
  return ELEMENTS[el ?? 'arcane'];
}

export type AbilityIcon =
  | 'dash'
  | 'ring'
  | 'dive'
  | 'shield'
  | 'wave'
  | 'spring'
  | 'clover'
  | 'thorn'
  | 'blink'
  | 'whirlwind'
  | 'charge'
  | 'guard'
  | 'shellSpin'
  | 'tidalShell'
  | 'burrow'
  | 'geode'
  | 'swoop'
  | 'sonar'
  | 'quill'
  | 'feather';

export interface AbilityInfo {
  name: string;
  icon: AbilityIcon;
  desc: string;
}

export interface PlayableInfo {
  id: PlayableId;
  name: string;
  shortName: string;
  element: Element;
  portrait: string;
  color: string;
  role: string;
  hp: number;
  speed: number;
  attack: string;
  q: AbilityInfo;
  e: AbilityInfo;
}

export const STARTER_ORDER: HeroId[] = ['cinderKit', 'cometPup', 'rippleDrake'];
export const MEADOW_WILD_ORDER: WildId[] = ['fernhop', 'zephyrPip', 'honeyguard'];
export const CAVE_WILD_ORDER: WildId[] = ['driftshell', 'geodig', 'pingwing'];
export const EMBER_WILD_ORDER: WildId[] = ['foxfire', 'basaltusk', 'kettletoad'];
export const FROST_WILD_ORDER: WildId[] = ['glinthare', 'hushowl', 'mammoss'];
export const FOREST_WILD_ORDER: WildId[] = ['duskpaw', 'lunadust', 'briarfang'];
export const ARCHIVE_WILD_ORDER: WildId[] = ['quillcoil', 'glyphstone', 'foldwing'];
export const STAGE_WILD_ORDERS: Record<StageId, readonly WildId[]> = {
  meadow: MEADOW_WILD_ORDER,
  caves: CAVE_WILD_ORDER,
  ember: EMBER_WILD_ORDER,
  frost: FROST_WILD_ORDER,
  forest: FOREST_WILD_ORDER,
  archive: ARCHIVE_WILD_ORDER,
};
export const WILD_ORDER: WildId[] = Object.values(STAGE_WILD_ORDERS).flat();
export const PLAYABLE_ORDER: PlayableId[] = [...STARTER_ORDER, ...WILD_ORDER];

export const PLAYABLES: Record<PlayableId, PlayableInfo> = {
  cinderKit: {
    id: 'cinderKit',
    name: 'Cinder Kit',
    shortName: 'Cinder',
    element: 'fire',
    portrait: './ui/cinderKit.webp',
    color: '#F97316',
    role: 'Melee brawler',
    hp: STATS.cinderKit.hp,
    speed: STATS.cinderKit.speed,
    attack: 'Two quick claws, then a dashing headbutt.',
    q: { name: 'Cinder Dash', icon: 'dash', desc: 'Dash through foes, leaving a trail of fire.' },
    e: { name: 'Blaze Ring', icon: 'ring', desc: 'A ring of fire bursts around you and burns everyone it touches.' },
  },
  cometPup: {
    id: 'cometPup',
    name: 'Comet Pup',
    shortName: 'Comet',
    element: 'light',
    portrait: './ui/cometPup.webp',
    color: '#FFD15C',
    role: 'Mobile striker',
    hp: STATS.cometPup.hp,
    speed: STATS.cometPup.speed,
    attack: 'Two swipes and a diving tackle. Each throws a short light shard.',
    q: { name: 'Comet Dive', icon: 'dive', desc: 'Leap at your target and slam down. Electrifies puddles.' },
    e: {
      name: 'Star Guard',
      icon: 'shield',
      desc: 'Bounces shots back and steadies a charged attack, whoever you swap to.',
    },
  },
  rippleDrake: {
    id: 'rippleDrake',
    name: 'Ripple Drake',
    shortName: 'Ripple',
    element: 'water',
    portrait: './ui/rippleDrake.webp',
    color: '#3B9CF6',
    role: 'Ranged support',
    hp: STATS.rippleDrake.hp,
    speed: STATS.rippleDrake.speed,
    attack: 'Two water bolts, then a heavy one. All of them bend towards foes.',
    q: { name: 'Tide Rush', icon: 'wave', desc: 'A long wave that shoves foes back and leaves puddles.' },
    e: { name: 'Healing Spring', icon: 'spring', desc: 'Stand in the spring to heal. Leaves the ground wet.' },
  },
  fernhop: {
    id: 'fernhop',
    name: 'Fernhop',
    shortName: 'Fern',
    element: 'earth',
    portrait: './ui/fernhop.webp',
    color: '#10B981',
    role: 'Fast pouncer',
    hp: STATS.fernhop.hp,
    speed: STATS.fernhop.speed,
    attack: 'Two quick kicks, then a hopping slam.',
    q: { name: 'Clover Leap', icon: 'clover', desc: 'Hop onto your target and slam, rooting small foes.' },
    e: { name: 'Thorn Garden', icon: 'thorn', desc: 'A patch of thorns that hurts and slows foes inside.' },
  },
  zephyrPip: {
    id: 'zephyrPip',
    name: 'Zephyr Pip',
    shortName: 'Zephyr',
    element: 'wind',
    portrait: './ui/zephyrPip.webp',
    color: '#22D3EE',
    role: 'Ranged skirmisher',
    hp: STATS.zephyrPip.hp,
    speed: STATS.zephyrPip.speed,
    attack: 'Two fans of three wind darts, then a wide fan of five.',
    q: { name: 'Feather Blink', icon: 'blink', desc: 'Blink away and leave a gust that shoves foes back.' },
    e: { name: 'Whirlwind', icon: 'whirlwind', desc: 'A drifting tornado that pulls foes together.' },
  },
  honeyguard: {
    id: 'honeyguard',
    name: 'Honeyguard',
    shortName: 'Honey',
    element: 'earth',
    portrait: './ui/honeyguard.webp',
    color: '#10B981',
    role: 'Slow tank',
    hp: STATS.honeyguard.hp,
    speed: STATS.honeyguard.speed,
    attack: 'Two heavy paw swings, then a slam with everything behind it.',
    q: { name: 'Honey Charge', icon: 'charge', desc: 'A long charge that carries small foes along.' },
    e: { name: 'Royal Guard', icon: 'guard', desc: 'Draw nearby foes to you and take half damage for a moment.' },
  },
  driftshell: {
    id: 'driftshell',
    name: 'Driftshell',
    shortName: 'Drift',
    element: 'water',
    portrait: './ui/driftshell.webp',
    color: '#3B9CF6',
    role: 'Rolling tank',
    hp: STATS.driftshell.hp,
    speed: STATS.driftshell.speed,
    attack: 'Two heavy shell knocks, then a wide shell slam.',
    q: {
      name: 'Shell Spin',
      icon: 'shellSpin',
      desc: 'Curl up and spin through foes, bouncing off walls and taking half damage.',
    },
    e: {
      name: 'Tidal Shell',
      icon: 'tidalShell',
      desc: 'Bubble the team to absorb damage, then burst into puddles and shove foes back.',
    },
  },
  geodig: {
    id: 'geodig',
    name: 'Geodig',
    shortName: 'Geodig',
    element: 'light',
    portrait: './ui/geodig.webp',
    color: '#FFD15C',
    role: 'Ambusher',
    hp: STATS.geodig.hp,
    speed: STATS.geodig.speed,
    attack: 'Two claw swipes, then a digging lunge.',
    q: { name: 'Burrow', icon: 'burrow', desc: 'Dive underground untouchable, then erupt in a ring of light.' },
    e: {
      name: 'Geode',
      icon: 'geode',
      desc: 'Plant a crystal at your feet: it heals you, throws shards when you hit foes nearby, then shatters.',
    },
  },
  pingwing: {
    id: 'pingwing',
    name: 'Pingwing',
    shortName: 'Pingwing',
    element: 'wind',
    portrait: './ui/pingwing.webp',
    color: '#22D3EE',
    role: 'Swift scout',
    hp: STATS.pingwing.hp,
    speed: STATS.pingwing.speed,
    attack: 'Two pairs of wind darts, then a fan of four.',
    q: { name: 'Swoop', icon: 'swoop', desc: 'Swoop in a line, striking every foe in your path.' },
    e: { name: 'Sonar', icon: 'sonar', desc: 'Send out a sound ring that slows and marks everything it touches.' },
  },
  foxfire: {
    id: 'foxfire',
    name: 'Foxfire',
    shortName: 'Foxfire',
    element: 'fire',
    portrait: './ui/foxfire.webp',
    color: '#FF7A3C',
    role: 'Sly mage',
    hp: STATS.foxfire.hp,
    speed: STATS.foxfire.speed,
    attack: 'Two fire bolts, then a big one that burns hotter.',
    q: { name: 'Foxfire Trio', icon: 'swoop', desc: 'Three seeking wisps dart out and hunt nearby foes.' },
    e: {
      name: 'Cinder Cloak',
      icon: 'blink',
      desc: 'Vanish for a moment: nothing hurts you and wild foes lose you. Your next hit burns and strikes twice as hard.',
    },
  },
  basaltusk: {
    id: 'basaltusk',
    name: 'Basaltusk',
    shortName: 'Basaltusk',
    element: 'earth',
    portrait: './ui/basaltusk.webp',
    color: '#C98A4B',
    role: 'Armoured charger',
    hp: STATS.basaltusk.hp,
    speed: STATS.basaltusk.speed,
    attack: 'Two heavy bites, then a tusk ram.',
    q: { name: 'Tusk Rush', icon: 'charge', desc: 'Charge forward through small foes, carrying them along.' },
    e: { name: 'Basalt Hide', icon: 'guard', desc: 'Take half damage for a moment, then release a shockwave.' },
  },
  kettletoad: {
    id: 'kettletoad',
    name: 'Kettletoad',
    shortName: 'Kettletoad',
    element: 'water',
    portrait: './ui/kettletoad.webp',
    color: '#4FB7C9',
    role: 'Steamy support',
    hp: STATS.kettletoad.hp,
    speed: STATS.kettletoad.speed,
    attack: 'Two quick tongue lashes, then a long one that pulls in a light foe.',
    q: { name: 'Big Hop', icon: 'clover', desc: 'Leap to a spot and slam down, leaving a puddle behind.' },
    e: { name: 'Boil Over', icon: 'spring', desc: 'A scalding steam cloud follows you and slows foes inside.' },
  },
  glinthare: {
    id: 'glinthare',
    name: 'Glinthare',
    shortName: 'Glinthare',
    element: 'light',
    portrait: './ui/glinthare.webp',
    color: '#FFE08A',
    role: 'Quick trickster',
    hp: STATS.glinthare.hp,
    speed: STATS.glinthare.speed,
    attack: 'Two fast kicks, then a flying double kick.',
    q: {
      name: 'Snow Double',
      icon: 'dash',
      desc: 'Dash out and leave a snow hare that draws foes in before it bursts.',
    },
    e: {
      name: 'Glitter Run',
      icon: 'blink',
      desc: 'Run faster for a moment, and the glittering trail hurts and marks foes.',
    },
  },
  hushowl: {
    id: 'hushowl',
    name: 'Hushowl',
    shortName: 'Hushowl',
    element: 'wind',
    portrait: './ui/hushowl.webp',
    color: '#6F8FE0',
    role: 'Silent hunter',
    hp: STATS.hushowl.hp,
    speed: STATS.hushowl.speed,
    attack: 'Two fans of three wind feathers, then a wide fan of five.',
    q: {
      name: 'Silent Dive',
      icon: 'dive',
      desc: 'Vanish for a moment, then strike the aimed spot from above.',
    },
    e: {
      name: 'Blizzard Wings',
      icon: 'whirlwind',
      desc: 'A cone of wind pushes enemies back and sends frozen blocks sliding.',
    },
  },
  mammoss: {
    id: 'mammoss',
    name: 'Mammoss',
    shortName: 'Mammoss',
    element: 'earth',
    portrait: './ui/mammoss.webp',
    color: '#8FB35A',
    role: 'Gentle bulwark',
    hp: STATS.mammoss.hp,
    speed: STATS.mammoss.speed,
    attack: 'Two slow trunk swings, then a stomp that shakes the ground.',
    q: {
      name: 'Snowball',
      icon: 'shellSpin',
      desc: 'Roll a snowball ahead; it grows and hits harder the further it goes.',
    },
    e: {
      name: 'Woolly Huddle',
      icon: 'guard',
      desc: 'Wrap yourself in warm wool for a shield, then heal the whole team a little.',
    },
  },
  duskpaw: {
    id: 'duskpaw',
    name: 'Duskpaw',
    shortName: 'Duskpaw',
    element: 'fire',
    portrait: './ui/duskpaw.webp',
    color: '#E8743B',
    role: 'Sly shadow',
    hp: STATS.duskpaw.hp,
    speed: STATS.duskpaw.speed,
    attack: 'Two very fast claws, then a pouncing rake.',
    q: {
      name: 'Dusk Pounce',
      icon: 'swoop',
      desc: 'Leap at a foe and leave a small shade where you stood.',
    },
    e: {
      name: 'Nine Lives',
      icon: 'blink',
      desc: 'For a moment the next hit misses you, and you claw back with fire.',
    },
  },
  lunadust: {
    id: 'lunadust',
    name: 'Lunadust',
    shortName: 'Lunadust',
    element: 'light',
    portrait: './ui/lunadust.webp',
    color: '#DFE6FF',
    role: 'Dream weaver',
    hp: STATS.lunadust.hp,
    speed: STATS.lunadust.speed,
    attack: 'Two pairs of seeking moon motes, then three at once.',
    q: {
      name: 'Moonbeam',
      icon: 'dive',
      desc: 'A beam of moonlight follows your aim and burns what it touches.',
    },
    e: {
      name: 'Dream Dust',
      icon: 'whirlwind',
      desc: 'A cloud of dust puts foes to sleep. The first hit on a sleeper hurts more.',
    },
  },
  briarfang: {
    id: 'briarfang',
    name: 'Briarfang',
    shortName: 'Briarfang',
    element: 'earth',
    portrait: './ui/briarfang.webp',
    color: '#6FA04A',
    role: 'Pack leader',
    hp: STATS.briarfang.hp,
    speed: STATS.briarfang.speed,
    attack: 'Two strong bites, then a leaping one that shakes.',
    q: {
      name: 'Bramble Run',
      icon: 'thorn',
      desc: 'Dash through foes and leave thorny briars behind you.',
    },
    e: {
      name: 'Pack Howl',
      icon: 'sonar',
      desc: 'Your team and its allies hit harder for a while, and foes near you flinch.',
    },
  },
  quillcoil: {
    id: 'quillcoil',
    name: 'Quillcoil',
    shortName: 'Quillcoil',
    element: 'water',
    portrait: './ui/quillcoil.webp',
    color: '#2F8F8C',
    role: 'Clever scribe',
    hp: STATS.quillcoil.hp,
    speed: STATS.quillcoil.speed,
    attack: 'A wide tail sweep, then a harder one back the other way.',
    q: {
      name: 'Flourish',
      icon: 'wave',
      desc: 'Glide along an S and leave ink that hurts and slows.',
    },
    e: {
      name: 'Rewrite',
      icon: 'quill',
      desc: 'Repeat the last ability of another familiar on your team, written in ink.',
    },
  },
  glyphstone: {
    id: 'glyphstone',
    name: 'Glyphstone',
    shortName: 'Glyphstone',
    element: 'fire',
    portrait: './ui/glyphstone.webp',
    color: '#D9773A',
    role: 'Kiln guardian',
    hp: STATS.glyphstone.hp,
    speed: STATS.glyphstone.speed,
    attack: 'Two slow fists of fired clay, the second one with its whole weight.',
    q: {
      name: 'Ward Stone',
      icon: 'shield',
      desc: 'Set down a rune: your team is safer inside, and foes there burn.',
    },
    e: {
      name: 'Tablet Toss',
      icon: 'geode',
      desc: 'Throw a tablet that leaps from foe to foe.',
    },
  },
  foldwing: {
    id: 'foldwing',
    name: 'Foldwing',
    shortName: 'Foldwing',
    element: 'wind',
    portrait: './ui/foldwing.webp',
    color: '#F0E2C0',
    role: 'Paper dancer',
    hp: STATS.foldwing.hp,
    speed: STATS.foldwing.speed,
    attack: 'Two paper blades that fly out and back, then a bigger one. Each can hit twice.',
    q: {
      name: 'Thousand Cranes',
      icon: 'feather',
      desc: 'Paper cranes circle you and strike whatever comes near.',
    },
    e: {
      name: 'Fold Away',
      icon: 'blink',
      desc: 'Fold flat for a moment so nothing hits you, then leave with a gust.',
    },
  },
};

/** Compatibility views over PLAYABLES for starter and wild subsets. */
export const HERO_ORDER: HeroId[] = STARTER_ORDER;
export const HEROES: Record<HeroId, PlayableInfo> = {
  cinderKit: PLAYABLES.cinderKit,
  cometPup: PLAYABLES.cometPup,
  rippleDrake: PLAYABLES.rippleDrake,
};

export interface WildInfo {
  id: WildId;
  name: string;
  element: Element;
  portrait: string;
  color: string;
}

export const WILDS: Record<WildId, WildInfo> = {
  fernhop: {
    id: 'fernhop',
    name: PLAYABLES.fernhop.name,
    element: PLAYABLES.fernhop.element,
    portrait: PLAYABLES.fernhop.portrait,
    color: PLAYABLES.fernhop.color,
  },
  zephyrPip: {
    id: 'zephyrPip',
    name: PLAYABLES.zephyrPip.name,
    element: PLAYABLES.zephyrPip.element,
    portrait: PLAYABLES.zephyrPip.portrait,
    color: PLAYABLES.zephyrPip.color,
  },
  honeyguard: {
    id: 'honeyguard',
    name: PLAYABLES.honeyguard.name,
    element: PLAYABLES.honeyguard.element,
    portrait: PLAYABLES.honeyguard.portrait,
    color: PLAYABLES.honeyguard.color,
  },
  driftshell: {
    id: 'driftshell',
    name: PLAYABLES.driftshell.name,
    element: PLAYABLES.driftshell.element,
    portrait: PLAYABLES.driftshell.portrait,
    color: PLAYABLES.driftshell.color,
  },
  geodig: {
    id: 'geodig',
    name: PLAYABLES.geodig.name,
    element: PLAYABLES.geodig.element,
    portrait: PLAYABLES.geodig.portrait,
    color: PLAYABLES.geodig.color,
  },
  pingwing: {
    id: 'pingwing',
    name: PLAYABLES.pingwing.name,
    element: PLAYABLES.pingwing.element,
    portrait: PLAYABLES.pingwing.portrait,
    color: PLAYABLES.pingwing.color,
  },
  foxfire: {
    id: 'foxfire',
    name: PLAYABLES.foxfire.name,
    element: PLAYABLES.foxfire.element,
    portrait: PLAYABLES.foxfire.portrait,
    color: PLAYABLES.foxfire.color,
  },
  basaltusk: {
    id: 'basaltusk',
    name: PLAYABLES.basaltusk.name,
    element: PLAYABLES.basaltusk.element,
    portrait: PLAYABLES.basaltusk.portrait,
    color: PLAYABLES.basaltusk.color,
  },
  kettletoad: {
    id: 'kettletoad',
    name: PLAYABLES.kettletoad.name,
    element: PLAYABLES.kettletoad.element,
    portrait: PLAYABLES.kettletoad.portrait,
    color: PLAYABLES.kettletoad.color,
  },
  glinthare: {
    id: 'glinthare',
    name: PLAYABLES.glinthare.name,
    element: PLAYABLES.glinthare.element,
    portrait: PLAYABLES.glinthare.portrait,
    color: PLAYABLES.glinthare.color,
  },
  hushowl: {
    id: 'hushowl',
    name: PLAYABLES.hushowl.name,
    element: PLAYABLES.hushowl.element,
    portrait: PLAYABLES.hushowl.portrait,
    color: PLAYABLES.hushowl.color,
  },
  mammoss: {
    id: 'mammoss',
    name: PLAYABLES.mammoss.name,
    element: PLAYABLES.mammoss.element,
    portrait: PLAYABLES.mammoss.portrait,
    color: PLAYABLES.mammoss.color,
  },
  duskpaw: {
    id: 'duskpaw',
    name: PLAYABLES.duskpaw.name,
    element: PLAYABLES.duskpaw.element,
    portrait: PLAYABLES.duskpaw.portrait,
    color: PLAYABLES.duskpaw.color,
  },
  lunadust: {
    id: 'lunadust',
    name: PLAYABLES.lunadust.name,
    element: PLAYABLES.lunadust.element,
    portrait: PLAYABLES.lunadust.portrait,
    color: PLAYABLES.lunadust.color,
  },
  briarfang: {
    id: 'briarfang',
    name: PLAYABLES.briarfang.name,
    element: PLAYABLES.briarfang.element,
    portrait: PLAYABLES.briarfang.portrait,
    color: PLAYABLES.briarfang.color,
  },
  quillcoil: {
    id: 'quillcoil',
    name: PLAYABLES.quillcoil.name,
    element: PLAYABLES.quillcoil.element,
    portrait: PLAYABLES.quillcoil.portrait,
    color: PLAYABLES.quillcoil.color,
  },
  glyphstone: {
    id: 'glyphstone',
    name: PLAYABLES.glyphstone.name,
    element: PLAYABLES.glyphstone.element,
    portrait: PLAYABLES.glyphstone.portrait,
    color: PLAYABLES.glyphstone.color,
  },
  foldwing: {
    id: 'foldwing',
    name: PLAYABLES.foldwing.name,
    element: PLAYABLES.foldwing.element,
    portrait: PLAYABLES.foldwing.portrait,
    color: PLAYABLES.foldwing.color,
  },
};

export const elementColorVar = (el: Element | null | undefined): string => elementInfo(el).color;

export function wildVisible(id: WildId, unlocked: readonly WildId[], unlockedStages: readonly StageId[] = []): boolean {
  for (const stage of Object.keys(STAGE_WILD_ORDERS) as StageId[]) {
    if (stage === 'meadow') continue;
    if (!STAGE_WILD_ORDERS[stage].includes(id)) continue;
    if (unlockedStages.includes(stage)) return true;
    return STAGE_WILD_ORDERS[stage].some((w) => unlocked.includes(w));
  }
  return true;
}

export function visiblePlayableOrder(
  unlocked: readonly WildId[],
  unlockedStages: readonly StageId[] = []
): PlayableId[] {
  return PLAYABLE_ORDER.filter((id) => {
    if ((MEADOW_WILD_ORDER as readonly PlayableId[]).includes(id)) return true;
    return wildVisible(id as WildId, unlocked, unlockedStages);
  });
}

/** The attack in a sentence or two, with the name of the charged one. */
export function attackText(id: PlayableId, bond?: Bond): string {
  return `${PLAYABLES[id].attack} Charged: ${chosenCharged(id, bond).name}.`;
}
