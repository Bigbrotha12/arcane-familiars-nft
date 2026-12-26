import type { BossId } from './codex';
import type { Motion } from './Plate';

const walk: Motion = { label: 'Walk', beats: [{ name: 'walk', seconds: 4 }] };
const nap: Motion = { label: 'Nap', beats: [{ name: 'sleep', seconds: 5 }] };

export const GUARDIAN_MOTIONS: Record<BossId, readonly Motion[]> = {
  meadowGuardian: [
    {
      label: 'Charge',
      beats: [
        { name: 'windup', seconds: 0.7 },
        { name: 'charge', seconds: 2 },
      ],
    },
    { label: 'Stomp', beats: [{ name: 'attack3', seconds: 1.3 }] },
    { label: 'Petal storm', beats: [{ name: 'cast', seconds: 1.8 }] },
    walk,
    nap,
  ],
  caveWarden: [
    {
      label: 'Roll',
      beats: [
        { name: 'windup', seconds: 0.7 },
        { name: 'charge', seconds: 2 },
      ],
    },
    { label: 'Tail slam', beats: [{ name: 'attack3', seconds: 1.4 }] },
    { label: 'Crystal spikes', beats: [{ name: 'cast', seconds: 1.8 }] },
    walk,
    nap,
  ],
  emberTitan: [
    { label: 'Double slam', beats: [{ name: 'attack3', seconds: 1.4 }] },
    { label: 'Bellows', beats: [{ name: 'cast', seconds: 2 }] },
    { label: 'Drink', beats: [{ name: 'sit', seconds: 4 }] },
    walk,
    nap,
  ],
  frostQueen: [
    { label: 'Lances', beats: [{ name: 'attack1', seconds: 1.4 }] },
    { label: 'Gown spin', beats: [{ name: 'attack3', seconds: 1.8 }] },
    { label: 'Long winter', beats: [{ name: 'cast', seconds: 2.2 }] },
    walk,
    nap,
  ],
  moonthief: [
    { label: 'Swipe', beats: [{ name: 'attack1', seconds: 1.4 }] },
    { label: 'Call the briars', beats: [{ name: 'attack2', seconds: 1.5 }] },
    { label: 'Search', beats: [{ name: 'cast', seconds: 3 }] },
    walk,
    nap,
  ],
  reader: [
    { label: 'Slam the book', beats: [{ name: 'attack1', seconds: 1.4 }] },
    { label: 'Fan the pages', beats: [{ name: 'attack2', seconds: 1.5 }] },
    { label: 'Read aloud', beats: [{ name: 'cast', seconds: 3 }] },
    walk,
    nap,
  ],
};

/** Metres up to the tip of the antlers, fists or crown, as they move, less the headroom every plate has. */
export const GUARDIAN_REACH: Partial<Record<BossId, number>> = {
  meadowGuardian: 5.9,
};
