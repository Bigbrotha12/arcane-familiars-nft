import type { AimMode } from '../core/contracts.ts';

export interface KeyLayout {
  mode: AimMode;
  move: string[];
  attack: string[];
  abilities: [string, string];
  swapNext: string[];
  swapPick: string[];
  dodge: string[];
  tame: string[];
  pause: string[];
  skip: string[];
}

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
};

export function keysFor(mode: AimMode): KeyLayout {
  return mode === 'mouse' ? MOUSE : AUTO;
}

export function abilityKeyLabels(mode: AimMode): [string, string] {
  return keysFor(mode).abilities;
}

export function attackKeyLabel(mode: AimMode): string {
  return mode === 'mouse' ? 'Left Click' : 'J';
}
