import type { Bond, PlayableId } from '../core/contracts.ts';
import { hasChoice } from './bond.ts';
import { HEROES } from './tuning.ts';
import type { ChargedAttack } from './tuning.ts';

/** The other charged attack of each familiar, to choose from bond level `BOND.choiceLevel` on. It charges like the first. */
const OTHERS: Record<PlayableId, Omit<ChargedAttack, 'time' | 'grit'>> = {
  cinderKit: {
    name: 'Hearth Breath',
    desc: 'Breathes fire ahead in four bursts while you keep moving. The ground there burns on.',
    damage: 48,
    reach: 4.8,
    size: 0.5,
    knockback: 0.25,
  },
  cometPup: {
    name: 'Falling Stars',
    desc: 'Five little stars drop on the foes around you, the nearest first.',
    damage: 45,
    reach: 7,
    size: 0.9,
    knockback: 0.3,
  },
  rippleDrake: {
    name: 'Geyser',
    desc: 'Water shoots up under one foe, even far away, and leaves it dazed.',
    damage: 44,
    reach: 8,
    size: 1.4,
    knockback: 0.4,
  },
  fernhop: {
    name: 'Clover Bloom',
    desc: 'Clover bursts open all around. Each foe it strikes heals your team a little.',
    damage: 28,
    reach: 3.2,
    size: 3.2,
    knockback: 1,
  },
  zephyrPip: {
    name: 'Backdraft',
    desc: 'One hard gust that throws foes back and carries you the other way.',
    damage: 54,
    reach: 4.2,
    size: 0.8,
    knockback: 3,
  },
  honeyguard: {
    name: 'Honey Pot',
    desc: 'Throws a pot of honey that bursts far away. Foes in it can hardly move.',
    damage: 32,
    reach: 7,
    size: 2.4,
    knockback: 0,
  },
  driftshell: {
    name: 'Great Bubble',
    desc: 'A slow, heavy bubble. Where it bursts, foes stay dazed for a long moment.',
    damage: 32,
    reach: 7,
    size: 2.2,
    knockback: 0,
  },
  geodig: {
    name: 'Crystal Crown',
    desc: 'Crystals burst up in a ring and push everyone away. They electrify wet ground.',
    damage: 33,
    reach: 3.3,
    size: 3.3,
    knockback: 1.8,
  },
  pingwing: {
    name: 'High Note',
    desc: 'One thin, piercing note that carries far and leaves foes dazed.',
    damage: 52,
    reach: 9,
    size: 0.55,
    knockback: 0.4,
  },
  foxfire: {
    name: 'Ring of Wisps',
    desc: 'Three wisps circle you and burn whoever comes close. They stay with you when you swap.',
    damage: 36,
    reach: 2.65,
    size: 0.75,
    knockback: 0.4,
  },
  basaltusk: {
    name: 'Upheaval',
    desc: 'Basalt shoots up in a wide arc right in front and throws foes back.',
    damage: 36,
    reach: 4.2,
    size: 1.15,
    knockback: 2.6,
  },
  kettletoad: {
    name: 'Scalding Spit',
    desc: 'Spits a ball of boiling water far ahead. It soaks the ground where it bursts.',
    damage: 36,
    reach: 8,
    size: 2,
    knockback: 0.8,
  },
  glinthare: {
    name: 'Ice Splinters',
    desc: 'Five splinters fly out in a fan. The closer the foe, the more of them hit.',
    damage: 40,
    reach: 7.5,
    size: 0.25,
    knockback: 0.3,
  },
  hushowl: {
    name: 'Wingbeat',
    desc: 'One great beat of its wings that throws back and slows everyone around it.',
    damage: 36,
    reach: 3.8,
    size: 3.8,
    knockback: 2.8,
  },
  mammoss: {
    name: 'Avalanche',
    desc: 'Snow and stone roll out in a long, wide lane and leave foes dazed.',
    damage: 52,
    reach: 9.5,
    size: 1.7,
    knockback: 1.6,
  },
  duskpaw: {
    name: 'Many Shades',
    desc: 'A shade leaps at each of the five nearest foes at the same time.',
    damage: 32,
    reach: 6.5,
    size: 0.7,
    knockback: 0.3,
  },
  lunadust: {
    name: 'New Moon',
    desc: 'A dark moon rises over a foe, draws everyone in and bursts.',
    damage: 40,
    reach: 8,
    size: 2.4,
    knockback: 0,
  },
  briarfang: {
    name: "Wolf's Bite",
    desc: 'Leaps at one foe and bites hard. Small ones are held by thorns.',
    damage: 52,
    reach: 5.5,
    size: 1.1,
    knockback: 0.2,
  },
  quillcoil: {
    name: 'Long Stroke',
    desc: 'Draws a line of ink far ahead and back again. It strikes both ways and slows.',
    damage: 36,
    reach: 7.5,
    size: 0.8,
    knockback: 0.3,
  },
  glyphstone: {
    name: 'Sunken Seal',
    desc: 'A seal glows under a foe, even far away. After a moment it erupts in fire.',
    damage: 58,
    reach: 7.5,
    size: 2.6,
    knockback: 1,
  },
  foldwing: {
    name: 'Paper Rain',
    desc: 'Eight paper darts, one right after the other, at the foe you aim at.',
    damage: 44,
    reach: 9,
    size: 0.22,
    knockback: 0.2,
  },
};

/** What is special about each of them. */
export const SECOND = {
  cinderKit: { beats: 4, every: 0.12, fireAt: 3 },
  cometPup: { stars: 5, every: 0.09, fall: 0.35, height: 7 },
  rippleDrake: { rise: 0.32, stun: 1 },
  fernhop: { heal: 2, most: 3 },
  zephyrPip: { back: 3.2, time: 0.24 },
  honeyguard: { flight: 0.5, height: 2.4, radius: 0.5, slow: 0.35, slowTime: 3 },
  driftshell: { speed: 9, radius: 0.8, stun: 1.5 },
  geodig: { crystals: 8 },
  pingwing: { stun: 1 },
  /** Each wisp burns each foe once. */
  foxfire: { wisps: 3, orbit: 1.9, turn: 1.2, time: 1.8 },
  basaltusk: { rows: [-0.9, -0.45, 0, 0.45, 0.9], steps: 2, gap: 0.08 },
  kettletoad: { flight: 0.45, height: 2, radius: 0.5 },
  glinthare: { count: 5, spread: 0.26, speed: 22 },
  hushowl: { slow: 0.6, slowTime: 1.5 },
  mammoss: { rows: [0], steps: 5, gap: 0.08, stun: 1 },
  duskpaw: { most: 5, every: 0.05 },
  /** `drawing` is the damage as it draws everyone in. */
  lunadust: { rise: 0.55, radius: 0.85, field: 4.2, pull: 3.6, drawing: 8 },
  briarfang: { time: 0.28, height: 1.3, hold: 1.4 },
  quillcoil: { speed: 18, slow: 0.7, slowTime: 1.5 },
  glyphstone: { wait: 0.65, stun: 0.8 },
  foldwing: { count: 8, every: 0.06, speed: 21, homing: 3, sway: 0.1 },
} as const;

export const SECOND_CHARGED = Object.fromEntries(
  Object.entries(OTHERS).map(([id, other]) => {
    const { time, grit } = HEROES[id as PlayableId].charged;
    return [id, { ...other, time, grit }];
  })
) as Record<PlayableId, ChargedAttack>;

/** The charged attack a familiar goes into a run with. */
export function chosenCharged(id: PlayableId, bond?: Bond): ChargedAttack {
  return bond?.second && hasChoice(bond) ? SECOND_CHARGED[id] : HEROES[id].charged;
}
