/** Reader tuning. Wild familiars use TUNING.enemies. */
export const READER_TUNING = {
  hp: 8000,
  radius: 1.8,
  height: 5,
  phase2At: 0.6,
  phase3At: 0.28,
  reading: {
    interval: 20,
    phase3Interval: 16,
    words: 3,
    phase3Words: 4,
    /** From the words appearing to the first one coming true, and from each to the next. */
    wordTime: 3,
  },
  lost: { stun: 4, bonusTime: 6, bonusFactor: 1.3, spellFrac: 0.02 },
  oldChapter: { at: 13 },
  answer: { damageFrac: 0.03, floorFrac: 0.05 },
  foldwings: { count: 2 },
} as const;
