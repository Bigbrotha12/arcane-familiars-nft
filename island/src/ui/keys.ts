import type { AimMode } from '../core/contracts.ts';

export type KeyMode = AimMode | 'touch';

export function isKeyMode(mode: unknown): mode is KeyMode {
  return mode === 'auto' || mode === 'manual' || mode === 'mouse' || mode === 'touch';
}

export interface KeyLayout {
  mode: KeyMode;
  move: string[];
  attack: string[];
  abilities: [string, string];
  swapNext: string[];
  swapPick: string[];
  dodge: string[];
  tame: string[];
  pause: string[];
  skip: string[];
  words: {
    move: string;
    attack: string;
    ability1: string;
    ability2: string;
    dodge: string;
    tame: string;
    swap: string;
    pick: string;
    pause: string;
  };
  texts: {
    gatePrompt: string;
    gateSub: string;
    controlsNote: string;
    tutorialSkip: string;
    aimGuide: string;
    tamePrompt: string;
    lessonMove: string;
    lessonAttack: string;
    lessonAbilities: string;
    lessonSwap: string;
    lessonDodge: string;
    lessonReact: string;
    lessonTame: string;
  };
}

const KEYBOARD_TEXTS = {
  gatePrompt: 'Press any key',
  gateSub: 'or click, tap, or press a gamepad button to wake the meadow',
  tutorialSkip: 'Skip tutorial',
};

const AUTO: KeyLayout = {
  mode: 'auto',
  move: ['W', 'A', 'S', 'D'],
  attack: ['J'],
  abilities: ['K', 'L'],
  swapNext: ['I', 'Tab'],
  swapPick: ['1', '2', '3'],
  dodge: ['Space'],
  tame: ['F'],
  pause: ['Esc'],
  skip: ['T'],
  words: {
    move: 'WASD or the arrow keys',
    attack: 'J',
    ability1: 'K',
    ability2: 'L',
    dodge: 'Space',
    tame: 'F',
    swap: 'I or Tab',
    pick: '1 2 3',
    pause: 'Esc',
  },
  texts: {
    ...KEYBOARD_TEXTS,
    controlsNote: 'Auto-aim: your familiar faces where you move, no mouse needed. Change it in the pause menu.',
    aimGuide: 'Aim is set to Auto: your familiar faces where you move and attacks lock onto the nearest foe.',
    tamePrompt: 'Hold F to tame',
    lessonMove: 'Use WASD or the arrow keys to reach the glowing markers. Familiars face where they move.',
    lessonAttack:
      'Tap J for a three-hit combo. Each hit that lands makes the next one stronger, and the third hits hardest. A miss starts over. Keep holding to charge, and let go once your familiar glows. Auto-aim turns your familiar toward the best nearby foe.',
    lessonAbilities:
      'Strong moves. The number counts down until you can use it again. Try both of your familiar’s abilities once.',
    lessonSwap:
      'Press I or Tab for your next familiar, or 1 2 3 to pick one. The two dots above a portrait are that familiar’s abilities: bright is ready, dark is recharging.',
    lessonDodge:
      'Pink shapes on the ground show where an attack will land. Press Space to dash through it: you are briefly untouchable. Fast familiars get their dodge back sooner.',
    lessonReact:
      'Hits leave an element on the enemy. Swap to a different familiar to set it off. The gem over the bar shows the element left.',
    lessonTame:
      'Weakened familiars waver, with a golden bar. Stay close and hold F. They join you as allies that fight for you, and taming brings back a fallen familiar. Clearing an islet also revives the fallen. Walk near crystals to collect them.',
  },
};

const MANUAL: KeyLayout = {
  ...AUTO,
  mode: 'manual',
  texts: {
    ...AUTO.texts,
    controlsNote: 'Manual aim: attacks go where your familiar faces.',
    aimGuide:
      'Aim is set to Manual: attacks go the way you move or last faced. On a gamepad, the right stick also aims.',
    lessonAttack:
      'Tap J for a three-hit combo. Each hit that lands makes the next one stronger, and the third hits hardest. A miss starts over. Keep holding to charge, and let go once your familiar glows. Your attacks go the way your familiar faces.',
  },
};

const MOUSE: KeyLayout = {
  mode: 'mouse',
  move: ['W', 'A', 'S', 'D'],
  attack: ['Left Click', 'J'],
  abilities: ['Q', 'E'],
  swapNext: ['Tab'],
  swapPick: ['1', '2', '3'],
  dodge: ['Space'],
  tame: ['F'],
  pause: ['Esc'],
  skip: ['T'],
  words: {
    move: 'WASD or the arrow keys',
    attack: 'Left Click or J',
    ability1: 'Q',
    ability2: 'E',
    dodge: 'Space',
    tame: 'F',
    swap: 'Tab',
    pick: '1 2 3',
    pause: 'Esc',
  },
  texts: {
    ...KEYBOARD_TEXTS,
    controlsNote: 'Mouse aim: attacks follow the cursor. J still works.',
    aimGuide: 'Aim is set to Mouse: your familiar attacks toward the cursor. J still attacks toward the cursor.',
    tamePrompt: 'Hold F to tame',
    lessonMove: 'Use WASD or the arrow keys to reach the glowing markers. Familiars face where they move.',
    lessonAttack:
      'Left Click or J strikes: three hits make a combo. Each hit that lands makes the next one stronger, and the third hits hardest. A miss starts over. Keep holding to charge, and let go once your familiar glows. Your attacks go toward the mouse cursor.',
    lessonAbilities:
      'Strong moves. The number counts down until you can use it again. Try both of your familiar’s abilities once.',
    lessonSwap:
      'Press Tab for your next familiar, or 1 2 3 to pick one. The two dots above a portrait are that familiar’s abilities: bright is ready, dark is recharging.',
    lessonDodge:
      'Pink shapes on the ground show where an attack will land. Press Space to dash through it: you are briefly untouchable. Fast familiars get their dodge back sooner.',
    lessonReact:
      'Hits leave an element on the enemy. Swap to a different familiar to set it off. The gem over the bar shows the element left.',
    lessonTame:
      'Weakened familiars waver, with a golden bar. Stay close and hold F. They join you as allies that fight for you, and taming brings back a fallen familiar. Clearing an islet also revives the fallen. Walk near crystals to collect them.',
  },
};

const TOUCH: KeyLayout = {
  mode: 'touch',
  move: ['Stick'],
  attack: ['Attack'],
  abilities: ['Skill 1', 'Skill 2'],
  swapNext: ['Tap familiar'],
  swapPick: ['Tap familiar'],
  dodge: ['Dodge'],
  tame: ['Hold Tame'],
  pause: ['Pause'],
  skip: [],
  words: {
    move: 'the left thumb stick',
    attack: 'Attack',
    ability1: 'Skill 1',
    ability2: 'Skill 2',
    dodge: 'Dodge',
    tame: 'Tame',
    swap: 'tap another familiar',
    pick: 'tap a familiar',
    pause: 'Pause',
  },
  texts: {
    gatePrompt: 'Tap to start',
    gateSub: 'Tap anywhere to wake the meadow',
    controlsNote: 'Auto-aim: your familiar faces where you move.',
    tutorialSkip: 'Skip',
    aimGuide:
      'With Auto aim, attacks lock onto the nearest foe. With Manual aim, they go where you face, or drag the Attack button to aim. Change it in the pause menu.',
    tamePrompt: 'Hold to tame',
    lessonMove: 'Push the left thumb stick to reach the glowing markers. Familiars face where they move.',
    lessonAttack:
      'Tap Attack for a three-hit combo. Each hit that lands makes the next one stronger, and the third hits hardest. A miss starts over. Keep holding to charge, and let go once your familiar glows. Auto-aim turns your familiar toward the best nearby foe.',
    lessonAbilities:
      'Strong moves. The number counts down until you can use it again. Tap both of your familiar’s skill buttons once.',
    lessonSwap:
      'Tap a portrait to swap to that familiar. The two dots above a portrait are that familiar’s abilities: bright is ready, dark is recharging.',
    lessonDodge:
      'Pink shapes on the ground show where an attack will land. Tap Dodge to dash through it: you are briefly untouchable. Fast familiars get their dodge back sooner.',
    lessonReact:
      'Hits leave an element on the enemy. Tap a different familiar to set it off. The gem over the bar shows the element left.',
    lessonTame:
      'Weakened familiars waver, with a golden bar. Stay close and hold Tame. They join you as allies that fight for you, and taming brings back a fallen familiar. Clearing an islet also revives the fallen. Walk near crystals to collect them.',
  },
};

export function keysFor(mode: KeyMode): KeyLayout {
  if (mode === 'touch') return TOUCH;
  if (mode === 'manual') return MANUAL;
  return mode === 'mouse' ? MOUSE : AUTO;
}

export function abilityKeyLabels(mode: KeyMode): [string, string] {
  return keysFor(mode).abilities;
}

export function attackKeyLabel(mode: KeyMode): string {
  if (mode === 'touch') return 'Attack';
  return mode === 'mouse' ? 'Left Click' : 'J';
}

export function boonPickAria(mode: KeyMode, n: number): string {
  return mode === 'touch' ? 'Tap to choose.' : `Press ${n} to choose.`;
}
