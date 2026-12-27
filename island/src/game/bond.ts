import type { Bond, BondGain, BondPoints, BondStat, Bonds, PlayableId } from '../core/contracts.ts';
import { PLAYABLE_ORDER } from './tuning.ts';

export const BOND = {
  /** XP from each level to the next; the last level needs no more. */
  steps: [100, 100, 150, 150, 200, 200, 250, 250, 300],
  winXp: 100,
  arenaXp: 15,
  lossMaxXp: 45,
  /** Levels that bring a stat point. */
  pointLevels: [2, 4, 6, 8, 10],
  /** From here on the player picks one of two charged attacks. */
  choiceLevel: 5,
  /** Percent per point. */
  pointValue: 2,
  titles: [
    { level: 3, name: 'Friend' },
    { level: 5, name: 'Companion' },
    { level: 7, name: 'Trusted' },
    { level: 9, name: 'Devoted' },
  ],
} as const;

export const MAX_BOND_LEVEL = BOND.steps.length + 1;
export const MAX_BOND_XP = BOND.steps.reduce((sum, step) => sum + step, 0);
export const BOND_STATS: readonly BondStat[] = ['attack', 'defense', 'speed', 'arcane'];

export function noPoints(): BondPoints {
  return { attack: 0, defense: 0, speed: 0, arcane: 0 };
}

export function bondOf(bonds: Bonds, id: PlayableId): Bond {
  return bonds[id] ?? { xp: 0, points: noPoints() };
}

export interface BondProgress {
  level: number;
  /** XP gathered since this level, and what the next one needs; 0 at the highest level. */
  into: number;
  need: number;
}

export function bondProgress(xp: number): BondProgress {
  let into = Math.max(0, xp);
  for (let i = 0; i < BOND.steps.length; i++) {
    const need = BOND.steps[i]!;
    if (into < need) return { level: i + 1, into, need };
    into -= need;
  }
  return { level: MAX_BOND_LEVEL, into: 0, need: 0 };
}

export function bondLevel(xp: number): number {
  return bondProgress(xp).level;
}

export function bondTitle(level: number): string | null {
  return BOND.titles.filter((t) => level >= t.level).at(-1)?.name ?? null;
}

export function pointsEarned(level: number): number {
  return BOND.pointLevels.filter((l) => level >= l).length;
}

export function pointsPlaced(points: BondPoints): number {
  return BOND_STATS.reduce((sum, stat) => sum + points[stat], 0);
}

export function pointsLeft(bond: Bond): number {
  return pointsEarned(bondLevel(bond.xp)) - pointsPlaced(bond.points);
}

/** Puts one point into a stat or takes one out; null when that is not possible. */
export function movePoint(bond: Bond, stat: BondStat, by: 1 | -1): Bond | null {
  if (by > 0 ? pointsLeft(bond) <= 0 : bond.points[stat] <= 0) return null;
  return { ...bond, points: { ...bond.points, [stat]: bond.points[stat] + by } };
}

export function hasChoice(bond: Bond): boolean {
  return bondLevel(bond.xp) >= BOND.choiceLevel;
}

/** The bond with the first or second charged attack; null before the player may choose. */
export function chooseCharged(bond: Bond, second: boolean): Bond | null {
  if (!hasChoice(bond)) return null;
  const { second: _, ...rest } = bond;
  return second ? { ...rest, second } : rest;
}

/** Factor on attack damage, speed or arcane. */
export function pointBoost(points: number): number {
  return 1 + (points * BOND.pointValue) / 100;
}

/** Factor on the damage it takes. */
export function pointGuard(points: number): number {
  return 1 - (points * BOND.pointValue) / 100;
}

export function runXp(won: boolean, arenasCleared: number): number {
  return won ? BOND.winXp : Math.min(BOND.lossMaxXp, arenasCleared * BOND.arenaXp);
}

export function gainXp(bonds: Bonds, team: readonly PlayableId[], xp: number): { bonds: Bonds; gains: BondGain[] } {
  const next = { ...bonds };
  const gains = team.map((id) => {
    const bond = bondOf(bonds, id);
    const to = Math.min(MAX_BOND_XP, bond.xp + xp);
    next[id] = { ...bond, xp: to };
    return { id, from: bond.xp, to };
  });
  return { bonds: next, gains };
}

export function gainedChoice(gain: BondGain): boolean {
  return bondLevel(gain.from) < BOND.choiceLevel && bondLevel(gain.to) >= BOND.choiceLevel;
}

/** True when a familiar went past a level that brings a stat point. */
export function gainedPoint(gain: BondGain): boolean {
  return pointsEarned(bondLevel(gain.to)) > pointsEarned(bondLevel(gain.from));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function wholeNumber(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0;
}

/** Repairs a stored value. Points beyond those earned all go back to be placed again. */
export function parseBonds(raw: unknown): Bonds {
  const out: Bonds = {};
  if (!isRecord(raw)) return out;
  for (const id of PLAYABLE_ORDER) {
    const entry = Object.hasOwn(raw, id) ? raw[id] : null;
    if (!isRecord(entry)) continue;
    const xp = Math.min(MAX_BOND_XP, wholeNumber(entry.xp));
    if (xp === 0) continue;
    const stored = isRecord(entry.points) ? entry.points : {};
    const points = noPoints();
    for (const stat of BOND_STATS) points[stat] = wholeNumber(stored[stat]);
    const bond: Bond = { xp, points };
    if (pointsLeft(bond) < 0) bond.points = noPoints();
    if (entry.second === true && hasChoice(bond)) bond.second = true;
    out[id] = bond;
  }
  return out;
}
