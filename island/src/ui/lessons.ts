import type { AimMode, Element, TutorialStepId } from '../core/contracts.ts';
import { keysFor } from './keys.ts';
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

export const LESSON_ORDER: TutorialStepId[] = ['move', 'attack', 'abilities', 'dodge', 'react', 'tame'];

export function lessonContent(id: TutorialStepId, mode: AimMode): LessonContent {
  const k = keysFor(mode);
  switch (id) {
    case 'move':
      return {
        id,
        title: 'Move',
        icon: 'feather',
        body: 'Use WASD or the arrow keys to reach the glowing markers. Familiars face where they move.',
        keyGroups: [{ keys: k.move }],
        diagram: false,
      };
    case 'attack':
      return {
        id,
        title: 'Attack',
        icon: 'sword',
        body:
          mode === 'auto'
            ? 'Hold J to chain a three-hit combo. Auto-aim turns your familiar toward the best nearby foe.'
            : 'Hold Left Click or J to chain a three-hit combo. Your attacks go toward the mouse cursor.',
        keyGroups: [{ keys: k.attack }],
        diagram: false,
      };
    case 'abilities':
      return {
        id,
        title: 'Abilities',
        icon: 'bolt',
        body: 'Strong moves. The number counts down until you can use it again. Try both of your familiar’s abilities once.',
        keyGroups: [
          { keys: [k.abilities[0]], label: 'Ability 1' },
          { keys: [k.abilities[1]], label: 'Ability 2' },
        ],
        diagram: false,
      };
    case 'dodge':
      return {
        id,
        title: 'Dodge',
        icon: 'dodge',
        body: 'Pink shapes on the ground show where an attack will land. Press Space to dash through it — you are briefly untouchable.',
        keyGroups: [{ keys: k.dodge }],
        diagram: false,
      };
    case 'react':
      return {
        id,
        title: 'React',
        icon: 'flame',
        body: 'Hits leave an element on the enemy. Swap to a different familiar to set it off. The gem over the bar shows the element left.',
        keyGroups: [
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
        body: 'Weakened familiars waver, with a golden bar. Stay close and hold F. They join you as allies that fight for you, and taming brings back a fallen familiar. Clearing an islet also revives the fallen. Walk near crystals to collect them.',
        keyGroups: [{ keys: k.tame }],
        diagram: false,
      };
  }
}
