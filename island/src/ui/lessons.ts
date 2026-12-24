import type { Element, TutorialStepId } from '../core/contracts.ts';
import { keysFor, type KeyMode } from './keys.ts';
import type { IconName } from './icons.ts';

export type ReactionId = 'steam' | 'prism' | 'solar' | 'gale' | 'bloom';

export interface ReactionInfo {
  id: ReactionId;
  name: string;
  desc: string;
  /** The two named elements for the classic recipes, or the anchor element for team rules. */
  a?: Element;
  b?: Element;
  rule: string;
}

export const REACTIONS: ReactionInfo[] = [
  {
    id: 'steam',
    name: 'Steam Burst',
    desc: 'Area blast that slows foes and makes them miss.',
    a: 'fire',
    b: 'water',
    rule: 'Fire + Water',
  },
  {
    id: 'prism',
    name: 'Prism Arc',
    desc: 'Chains to four nearby enemies.',
    a: 'water',
    b: 'light',
    rule: 'Water + Light',
  },
  {
    id: 'solar',
    name: 'Solar Flare',
    desc: 'Heavy damage and a stagger.',
    a: 'fire',
    b: 'light',
    rule: 'Fire + Light',
  },
  {
    id: 'gale',
    name: 'Gale',
    desc: 'Pulls enemies together and spreads the other element to them.',
    a: 'wind',
    rule: 'Wind + any other element',
  },
  {
    id: 'bloom',
    name: 'Bloom',
    desc: 'Roots hold enemies in place and heal you a little.',
    a: 'earth',
    rule: 'Earth + Fire, Water or Light',
  },
];

export const BASE_REACTIONS: ReactionInfo[] = REACTIONS.slice(0, 3);

export function reactionBetween(a: Element, b: Element): ReactionId | null {
  if (a === b) return null;
  if (a === 'wind' || b === 'wind') return 'gale';
  const hasEarth = a === 'earth' || b === 'earth';
  const other = a === 'earth' ? b : a;
  if (hasEarth && (other === 'fire' || other === 'water' || other === 'light')) return 'bloom';
  const pair = [a, b].sort().join('+');
  if (pair === 'fire+water') return 'steam';
  if (pair === 'light+water') return 'prism';
  if (pair === 'fire+light') return 'solar';
  return null;
}

export function reactionsForTeam(elements: (Element | null | undefined)[]): ReactionInfo[] {
  const found = new Set<ReactionId>();
  const list = elements.filter((e): e is Element => !!e);
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) {
      const id = reactionBetween(list[i], list[j]);
      if (id) found.add(id);
    }
  }
  return REACTIONS.filter((r) => found.has(r.id));
}

export function reactionFormula(r: ReactionInfo): { elements: (Element | null)[]; labels: string[] } {
  if (r.id === 'gale') return { elements: ['wind', null], labels: ['Wind', 'Any other'] };
  if (r.id === 'bloom') return { elements: ['earth', null], labels: ['Earth', 'Fire / Water / Light'] };
  return {
    elements: [r.a ?? null, r.b ?? null],
    labels: [r.a ? elementLabel(r.a) : '', r.b ? elementLabel(r.b) : ''],
  };
}

function elementLabel(el: Element): string {
  return el.charAt(0).toUpperCase() + el.slice(1);
}

export interface LessonKeyGroup {
  keys: string[];
  label?: string;
}

export interface LessonContent {
  id: TutorialStepId;
  title: string;
  icon: IconName;
  body: string;
  keyGroups: LessonKeyGroup[];
  diagram: boolean;
}

/** One short line per step for touch, where the strip shares the screen with the game. The Field Guide has the full text. */
export const TOUCH_LESSONS: Record<TutorialStepId, string> = {
  move: 'Push the stick to the glowing markers',
  attack: 'Hold Attack for a three-hit combo',
  abilities: 'Tap both skills once',
  swap: 'Tap another familiar. Its dots are its skills: bright means ready',
  dodge: 'Pink ground means danger: tap Dodge to dash through',
  react: 'Hit a foe, then tap another familiar to set it off',
  tame: 'Golden bar: stay close and hold Tame',
};

export const LESSON_ORDER: TutorialStepId[] = ['move', 'attack', 'abilities', 'swap', 'dodge', 'react', 'tame'];

export function lessonContent(id: TutorialStepId, mode: KeyMode): LessonContent {
  const k = keysFor(mode);
  switch (id) {
    case 'move':
      return {
        id,
        title: 'Move',
        icon: 'feather',
        body: k.texts.lessonMove,
        keyGroups: [{ keys: k.move }],
        diagram: false,
      };
    case 'attack':
      return {
        id,
        title: 'Attack',
        icon: 'sword',
        body: k.texts.lessonAttack,
        keyGroups: [{ keys: k.attack }],
        diagram: false,
      };
    case 'abilities':
      return {
        id,
        title: 'Abilities',
        icon: 'bolt',
        body: k.texts.lessonAbilities,
        keyGroups:
          mode === 'touch'
            ? [{ keys: k.abilities }]
            : [
                { keys: [k.abilities[0]], label: 'Ability 1' },
                { keys: [k.abilities[1]], label: 'Ability 2' },
              ],
        diagram: false,
      };
    case 'swap':
      return {
        id,
        title: 'Swap',
        icon: 'paw',
        body: k.texts.lessonSwap,
        keyGroups:
          mode === 'touch'
            ? [{ keys: k.swapNext }]
            : [
                { keys: k.swapNext, label: 'Next' },
                { keys: k.swapPick, label: 'Pick' },
              ],
        diagram: true,
      };
    case 'dodge':
      return {
        id,
        title: 'Dodge',
        icon: 'dodge',
        body: k.texts.lessonDodge,
        keyGroups: [{ keys: k.dodge }],
        diagram: false,
      };
    case 'react':
      return {
        id,
        title: 'React',
        icon: 'flame',
        body: k.texts.lessonReact,
        keyGroups:
          mode === 'touch'
            ? [{ keys: k.swapNext }]
            : [
                { keys: k.swapNext, label: 'Swap' },
                { keys: k.swapPick, label: 'Pick' },
              ],
        diagram: true,
      };
    case 'tame':
    default:
      return {
        id: 'tame',
        title: 'Tame',
        icon: 'heart',
        body: k.texts.lessonTame,
        keyGroups: [{ keys: k.tame }],
        diagram: false,
      };
  }
}
