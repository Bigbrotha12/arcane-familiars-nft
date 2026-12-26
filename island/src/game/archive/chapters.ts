import type { BossId, TelegraphShape } from '../../core/contracts.ts';

/** What a story needs to know: where its figure stands, and the hall around it. */
export interface PaperStage {
  readonly chapter: { readonly x: number; readonly z: number; readonly dir: number } | null;
  readonly hall: { readonly x: number; readonly z: number; readonly radius: number };
}

export interface PaperBeat {
  /** Seconds after the figure stands up. */
  at: number;
  /** Seconds of warning; the blow lands at `at + warn`. */
  warn: number;
  /** Asked once, when the warning begins. */
  shape(boss: PaperStage, hero: { readonly x: number; readonly z: number }): TelegraphShape;
  damage: number;
}

export interface PaperChapter {
  figure: BossId;
  /** Where the figure stands up: metres from the hero, and the angle from the way to the Reader or from the hero's back. */
  stand: { dist: number; angle: number; from: 'reader' | 'back' };
  beats: readonly PaperBeat[];
}

const DAMAGE = 20;
const NOWHERE = { x: 0, z: 0, dir: 0 };

const root = (at: number): PaperBeat => ({
  at,
  warn: 1,
  damage: DAMAGE,
  shape: (_boss, hero) => ({ kind: 'circle', x: hero.x, z: hero.z, radius: 2.2 }),
});

const ROLL_WIDTH = 2.6;
/** The Warden turns this far inside the rim. */
const ROLL_MARGIN = 1.3;
const ROLL_BACK = 14;

/** Metres from a point inside the hall to its rim. */
function toRim(hall: PaperStage['hall'], x: number, z: number, dir: number): number {
  const dx = x - hall.x;
  const dz = z - hall.z;
  const r = hall.radius - ROLL_MARGIN;
  const along = dx * Math.sin(dir) + dz * Math.cos(dir);
  const inside = along * along - (dx * dx + dz * dz - r * r);
  return Math.max(1, -along + Math.sqrt(Math.max(0, inside)));
}

function roll(boss: PaperStage, back: boolean): TelegraphShape {
  const { x, z, dir } = boss.chapter ?? NOWHERE;
  const length = toRim(boss.hall, x, z, dir);
  if (!back) return { kind: 'line', x, z, dir, length, width: ROLL_WIDTH };
  const bx = x + Math.sin(dir) * length;
  const bz = z + Math.cos(dir) * length;
  const inward = Math.atan2(boss.hall.x - bx, boss.hall.z - bz);
  // Off the rim like a ball: as far to the other side of the way inwards.
  const away = 2 * inward - (dir + Math.PI);
  return {
    kind: 'line',
    x: bx,
    z: bz,
    dir: away,
    length: Math.min(ROLL_BACK, toRim(boss.hall, bx, bz, away)),
    width: ROLL_WIDTH,
  };
}

const ARMS = 6;

/** The guardians of the older stories, each with the one blow the page remembers. */
export const PAPER_CHAPTERS: readonly PaperChapter[] = [
  {
    figure: 'meadowGuardian',
    stand: { dist: 6, angle: 0.9, from: 'reader' },
    beats: [root(0), root(0.5), root(1)],
  },
  {
    figure: 'caveWarden',
    stand: { dist: 7, angle: 1.1, from: 'reader' },
    beats: [
      { at: 0, warn: 1, damage: DAMAGE, shape: (boss) => roll(boss, false) },
      { at: 0, warn: 1.6, damage: DAMAGE, shape: (boss) => roll(boss, true) },
    ],
  },
  {
    figure: 'emberTitan',
    stand: { dist: 4, angle: 0.7, from: 'reader' },
    beats: [
      {
        at: 0,
        warn: 1,
        damage: DAMAGE,
        shape: ({ chapter }) => ({ kind: 'circle', x: (chapter ?? NOWHERE).x, z: (chapter ?? NOWHERE).z, radius: 5 }),
      },
      {
        at: 0.7,
        warn: 1,
        damage: DAMAGE,
        shape: ({ chapter }) => ({
          kind: 'ring',
          x: (chapter ?? NOWHERE).x,
          z: (chapter ?? NOWHERE).z,
          inner: 5,
          outer: 9,
        }),
      },
    ],
  },
  {
    figure: 'frostQueen',
    stand: { dist: 6, angle: -0.9, from: 'reader' },
    beats: Array.from({ length: ARMS }, (_, i) => ({
      at: 0,
      warn: 1,
      damage: DAMAGE,
      shape: ({ chapter }: PaperStage): TelegraphShape => {
        const { x, z, dir } = chapter ?? NOWHERE;
        return { kind: 'line', x, z, dir: dir + (i / ARMS) * Math.PI * 2, length: 13, width: 1.5 };
      },
    })),
  },
  {
    figure: 'moonthief',
    stand: { dist: 3.5, angle: 0, from: 'back' },
    beats: [
      {
        at: 0,
        warn: 1.1,
        damage: DAMAGE,
        shape: ({ chapter }) => {
          const { x, z, dir } = chapter ?? NOWHERE;
          return { kind: 'cone', x, z, dir, radius: 6.2, angle: (140 * Math.PI) / 180 };
        },
      },
    ],
  },
];
