import type { AimMode, Element, TutorialStepId } from '../core/contracts.ts';
import { keysFor } from './keys.ts';
import type { IconName } from './icons.ts';

export interface ReactionInfo {
  a: Element;
  b: Element;
  name: string;
  desc: string;
}

export const REACTIONS: ReactionInfo[] = [
  { a: 'fire', b: 'water', name: 'Steam Burst', desc: 'Area blast that slows foes and makes them miss.' },
  { a: 'water', b: 'light', name: 'Prism Arc', desc: 'Chains to four nearby enemies.' },
  { a: 'fire', b: 'light', name: 'Solar Flare', desc: 'Heavy damage and a stagger.' },
];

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
        id, title: 'Move', icon: 'feather',
        body: 'Use WASD or the arrow keys to reach the glowing markers. Familiars face where they move.',
        keyGroups: [{ keys: k.move }],
        diagram: false,
      };
    case 'attack':
      return {
        id, title: 'Attack', icon: 'sword',
        body: mode === 'auto'
          ? 'Hold J to chain a three-hit combo. Auto-aim turns your familiar toward the best nearby foe.'
          : 'Hold Left Click or J to chain a three-hit combo. Your attacks go toward the mouse cursor.',
        keyGroups: [{ keys: k.attack }],
        diagram: false,
      };
    case 'abilities':
      return {
        id, title: 'Abilities', icon: 'bolt',
        body: 'Strong moves. The number counts down until you can use it again. Try both of your familiar’s abilities once.',
        keyGroups: [{ keys: [k.abilities[0]], label: 'Ability 1' }, { keys: [k.abilities[1]], label: 'Ability 2' }],
        diagram: false,
      };
    case 'dodge':
      return {
        id, title: 'Dodge', icon: 'dodge',
        body: 'Pink shapes on the ground show where an attack will land. Press Space to dash through it — you are briefly untouchable.',
        keyGroups: [{ keys: k.dodge }],
        diagram: false,
      };
    case 'react':
      return {
        id, title: 'React', icon: 'flame',
        body: 'Hits leave an element on the enemy. Swap to a different familiar to set it off. The gem over the bar shows the element left.',
        keyGroups: [{ keys: k.swapNext, label: 'Swap' }, { keys: k.swapPick, label: 'Pick' }],
        diagram: true,
      };
    case 'tame':
    default:
      return {
        id: 'tame', title: 'Tame', icon: 'heart',
        body: 'Weakened familiars waver, with a golden bar. Stay close and hold F. They join you as allies that fight for you, and taming brings back a fallen familiar. Clearing an islet also revives the fallen. Walk near crystals to collect them.',
        keyGroups: [{ keys: k.tame }],
        diagram: false,
      };
  }
}
