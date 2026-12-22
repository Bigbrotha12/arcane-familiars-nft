import type { Element, HeroId, WildId } from '../core/contracts.ts';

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
  fire: { key: 'fire', label: 'Fire', color: '#F97316', light: '#FDBA74', dark: '#C2410C', pale: '#FFE7D1', inkOn: '#1E1B4B' },
  water: { key: 'water', label: 'Water', color: '#3B9CF6', light: '#93C5FD', dark: '#1D4ED8', pale: '#DCEFFF', inkOn: '#1E1B4B' },
  light: { key: 'light', label: 'Light', color: '#FFD15C', light: '#FEF08A', dark: '#B45309', pale: '#FFF4D1', inkOn: '#1E1B4B' },
  wind: { key: 'wind', label: 'Wind', color: '#22D3EE', light: '#A5F3FC', dark: '#0E7490', pale: '#D9FAFF', inkOn: '#1E1B4B' },
  earth: { key: 'earth', label: 'Earth', color: '#10B981', light: '#6EE7B7', dark: '#047857', pale: '#D8F8EC', inkOn: '#1E1B4B' },
  arcane: { key: 'arcane', label: 'Arcane', color: '#7C5CFC', light: '#C4B5FD', dark: '#5B3FD6', pale: '#EDE7FF', inkOn: '#FFF8F0' },
};

export function elementInfo(el: Element | null | undefined): ElementInfo {
  return ELEMENTS[el ?? 'arcane'];
}

export interface AbilityInfo {
  name: string;
  icon: 'dash' | 'ring' | 'dive' | 'shield' | 'wave' | 'spring';
  desc: string;
}

export interface HeroInfo {
  id: HeroId;
  name: string;
  shortName: string;
  element: Element;
  portrait: string;
  color: string;
  attack: string;
  q: AbilityInfo;
  e: AbilityInfo;
}

export const HERO_ORDER: HeroId[] = ['cinderKit', 'cometPup', 'rippleDrake'];

export const HEROES: Record<HeroId, HeroInfo> = {
  cinderKit: {
    id: 'cinderKit', name: 'Cinder Kit', shortName: 'Cinder', element: 'fire',
    portrait: './ui/cinderKit.webp', color: '#F97316',
    attack: 'Melee three-hit claw combo; the last slash lunges forward.',
    q: { name: 'Cinder Dash', icon: 'dash', desc: 'Flame dash that damages foes on contact, ignites grass in your path and briefly makes you invulnerable.' },
    e: { name: 'Blaze Ring', icon: 'ring', desc: 'Short windup, then a ring of fire bursts around you, damaging and burning nearby enemies.' },
  },
  cometPup: {
    id: 'cometPup', name: 'Comet Pup', shortName: 'Comet', element: 'light',
    portrait: './ui/cometPup.webp', color: '#FFD15C',
    attack: 'Melee bites that also throw a short star shard.',
    q: { name: 'Comet Dive', icon: 'dive', desc: 'Leap up to 9 m and slam down in a 3.5 m circle; electrifies any puddle you land on.' },
    e: { name: 'Star Guard', icon: 'shield', desc: 'Shield the whole team for 2.5 s; the shield reflects enemy projectiles.' },
  },
  rippleDrake: {
    id: 'rippleDrake', name: 'Ripple Drake', shortName: 'Ripple', element: 'water',
    portrait: './ui/rippleDrake.webp', color: '#3B9CF6',
    attack: 'Ranged water bolts with light homing.',
    q: { name: 'Tide Rush', icon: 'wave', desc: 'Send a 10 m wave that damages and shoves enemies back, leaving puddles in its wake.' },
    e: { name: 'Healing Spring', icon: 'spring', desc: 'A spring for 5 s: stand inside to heal 7 HP per second, and the ground stays wet.' },
  },
};

export interface WildInfo {
  id: WildId;
  name: string;
  element: Element;
  portrait: string;
  color: string;
}

export const WILD_ORDER: WildId[] = ['fernhop', 'zephyrPip', 'honeyguard'];

export const WILDS: Record<WildId, WildInfo> = {
  fernhop: { id: 'fernhop', name: 'Fernhop', element: 'earth', portrait: './ui/fernhop.webp', color: '#10B981' },
  zephyrPip: { id: 'zephyrPip', name: 'Zephyr Pip', element: 'wind', portrait: './ui/zephyrPip.webp', color: '#22D3EE' },
  honeyguard: { id: 'honeyguard', name: 'Honeyguard', element: 'earth', portrait: './ui/honeyguard.webp', color: '#F59E0B' },
};

export const elementColorVar = (el: Element | null | undefined): string => elementInfo(el).color;
